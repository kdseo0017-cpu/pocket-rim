"""
The photo studio itself (bpy): one Cycles scene, one ortho camera rig, one sun, one ground plane, one material
recipe and one pass list. Assets only add geometry; this module decides how everything is photographed.

Passes per colour render (Raw view transform — every pass is DATA, nothing is colour-managed):
  Alpha, DiffCol (albedo, sRGB numbers), DiffDir (sun only, includes self shadow), AO (contact / cavity),
  Normal (world), Emit, Depth (view z), AOV `own` (1 = this piece, 0 = neighbour context stub), AOV `mask` (tint slots).
Shadow render: the ground plane is shown, the asset is hidden from the camera but still casts sun shadow / AO.
"""

from __future__ import annotations

import math
import os
import shutil
from dataclasses import dataclass, field

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

from . import config
from .oblique import Frame, RenderSetup, render_setup
from .palette import rgb

PASS_SLOTS = ('Alpha', 'DiffCol', 'DiffDir', 'AO', 'Normal', 'Emit', 'Depth', 'own', 'mask')
SHADOW_SLOTS = ('Alpha', 'DiffDir', 'AO')


def _load_exr(path: str) -> np.ndarray:
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    buf = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    bpy.data.images.remove(img)
    return buf.reshape(h, w, 4)[::-1].copy()


@dataclass
class Studio:
    tmp_dir: str
    theta_deg: float = 60.0
    scene: bpy.types.Scene = field(init=False)
    camera: bpy.types.Object = field(init=False)
    ground: bpy.types.Object = field(init=False)
    collection: bpy.types.Collection = field(init=False)
    file_out: bpy.types.Node = field(init=False)
    _materials: dict = field(default_factory=dict)
    _meshes: dict = field(default_factory=dict)
    _sprite_data: list = field(default_factory=list)

    # ------------------------------------------------------------------ setup
    def __post_init__(self) -> None:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        sc = bpy.context.scene
        self.scene = sc
        sc.render.engine = 'CYCLES'
        sc.cycles.device = 'CPU'
        sc.cycles.use_adaptive_sampling = False
        sc.cycles.use_denoising = False
        sc.cycles.max_bounces = 0
        sc.cycles.transparent_max_bounces = 4
        sc.cycles.seed = config.SEED
        # Determinism (PR #41 review G4, 2026-12-11): non-emissive sprites re-bake bit-exact; emissive parts (battery)
        # flip +-1 LSB on a handful of pixels run to run, even single-threaded / without the light tree / with a fixed
        # PYTHONHASHSEED (Cycles-internal). Visually identical; tracked as an open item.
        sc.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
        sc.cycles.filter_width = 1.5
        sc.render.film_transparent = True
        sc.render.resolution_percentage = 100
        sc.view_settings.view_transform = 'Raw'
        sc.view_settings.look = 'None'
        sc.frame_set(1)

        world = bpy.data.worlds.new('studioWorld')
        sc.world = world
        world.use_nodes = True
        world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.0
        world.light_settings.distance = config.AO_DISTANCE

        sun = bpy.data.lights.new('studioSun', 'SUN')
        sun.energy = config.SUN_ENERGY
        sun.angle = math.radians(config.SUN_ANGLE_DEG)
        sun_obj = bpy.data.objects.new('studioSun', sun)
        sc.collection.objects.link(sun_obj)
        sun_obj.rotation_euler = Vector(config.TO_SUN).to_track_quat('Z', 'Y').to_euler()

        cam = bpy.data.cameras.new('studioCam')
        cam.type = 'ORTHO'
        cam.clip_start = 0.1
        cam.clip_end = 200.0
        self.camera = bpy.data.objects.new('studioCam', cam)
        sc.collection.objects.link(self.camera)
        sc.camera = self.camera

        mesh = bpy.data.meshes.new('studioGround')
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30.0)
        bm.to_mesh(mesh)
        bm.free()
        self.ground = bpy.data.objects.new('studioGround', mesh)
        sc.collection.objects.link(self.ground)
        mesh.materials.append(self.material('groundWhite', (1.0, 1.0, 1.0)))
        self.ground.visible_camera = False

        self.collection = bpy.data.collections.new('asset')
        sc.collection.children.link(self.collection)

        vl = sc.view_layers[0]
        vl.use_pass_diffuse_color = True
        vl.use_pass_diffuse_direct = True
        vl.use_pass_ambient_occlusion = True
        vl.use_pass_normal = True
        vl.use_pass_emit = True
        vl.use_pass_z = True
        own = vl.aovs.add()
        own.name = 'own'
        own.type = 'VALUE'
        mask = vl.aovs.add()
        mask.name = 'mask'
        mask.type = 'COLOR'

        sc.use_nodes = True
        tree = sc.node_tree
        tree.nodes.clear()
        rl = tree.nodes.new('CompositorNodeRLayers')
        comp = tree.nodes.new('CompositorNodeComposite')
        tree.links.new(rl.outputs['Image'], comp.inputs['Image'])
        fo = tree.nodes.new('CompositorNodeOutputFile')
        fo.format.file_format = 'OPEN_EXR'
        fo.format.color_depth = '32'
        fo.format.exr_codec = 'ZIP'
        fo.file_slots.clear()
        for name in PASS_SLOTS:
            fo.file_slots.new(name)
            tree.links.new(rl.outputs[name], fo.inputs[name])
        self.file_out = fo
        self.set_theta(self.theta_deg)

    def set_theta(self, theta_deg: float) -> None:
        self.theta_deg = theta_deg
        self.camera.rotation_euler = (math.pi / 2 - math.radians(theta_deg), 0.0, 0.0)

    # ------------------------------------------------------------------ materials
    def material(
        self,
        key: str,
        albedo: tuple[float, float, float],
        emit: tuple[float, float, float] | None = None,
        emit_strength: float = 0.0,
        mask: tuple[float, float, float] = (0.0, 0.0, 0.0),
        own: float = 1.0,
        grid: tuple[float, float, tuple[float, float, float]] | None = None,
        vertex_colour: bool = False,
        stripes: tuple[float, float, tuple[float, float, float], tuple[float, float, float]] | None = None,
    ) -> bpy.types.Material:
        """
        The ONE studio material recipe: diffuse albedo (+ optional emission) + AOVs. `grid` = (cells per tile,
        bar width 0..0.5, bar colour) paints a procedural grating; `stripes` = (frequency, duty, stripe colour,
        direction) paints hazard stripes along dot(object coords, direction); `vertex_colour` reads the `Col`
        attribute (ingest).
        """
        full_key = (key, albedo, emit, emit_strength, mask, own, grid, vertex_colour, stripes)
        found = self._materials.get(full_key)
        if found is not None:
            return found
        mat = bpy.data.materials.new(f'm_{key}_{len(self._materials)}')
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        diff = nt.nodes.new('ShaderNodeBsdfDiffuse')
        diff.inputs['Color'].default_value = (*albedo, 1.0)
        colour_socket = diff.inputs['Color']
        if vertex_colour:
            attr = nt.nodes.new('ShaderNodeAttribute')
            attr.attribute_name = 'Col'
            nt.links.new(attr.outputs['Color'], colour_socket)
        elif grid is not None:
            cells, width, bar = grid
            tc = nt.nodes.new('ShaderNodeTexCoord')
            sep = nt.nodes.new('ShaderNodeSeparateXYZ')
            nt.links.new(tc.outputs['Object'], sep.inputs[0])
            bars = []
            for axis in ('X', 'Y'):
                mul = nt.nodes.new('ShaderNodeMath')
                mul.operation = 'MULTIPLY'
                mul.inputs[1].default_value = cells
                nt.links.new(sep.outputs[axis], mul.inputs[0])
                fr = nt.nodes.new('ShaderNodeMath')
                fr.operation = 'FRACT'
                nt.links.new(mul.outputs[0], fr.inputs[0])
                lt = nt.nodes.new('ShaderNodeMath')
                lt.operation = 'LESS_THAN'
                lt.inputs[1].default_value = width
                nt.links.new(fr.outputs[0], lt.inputs[0])
                bars.append(lt)
            mx = nt.nodes.new('ShaderNodeMath')
            mx.operation = 'MAXIMUM'
            nt.links.new(bars[0].outputs[0], mx.inputs[0])
            nt.links.new(bars[1].outputs[0], mx.inputs[1])
            mix = nt.nodes.new('ShaderNodeMix')
            mix.data_type = 'RGBA'
            mix.inputs['A'].default_value = (*albedo, 1.0)
            mix.inputs['B'].default_value = (*bar, 1.0)
            nt.links.new(mx.outputs[0], mix.inputs['Factor'])
            nt.links.new(mix.outputs['Result'], colour_socket)
        elif stripes is not None:
            freq, duty, stripe_col, direction = stripes
            tc = nt.nodes.new('ShaderNodeTexCoord')
            dot = nt.nodes.new('ShaderNodeVectorMath')
            dot.operation = 'DOT_PRODUCT'
            dot.inputs[1].default_value = direction
            nt.links.new(tc.outputs['Object'], dot.inputs[0])
            mul = nt.nodes.new('ShaderNodeMath')
            mul.operation = 'MULTIPLY'
            mul.inputs[1].default_value = freq
            nt.links.new(dot.outputs['Value'], mul.inputs[0])
            fr = nt.nodes.new('ShaderNodeMath')
            fr.operation = 'FRACT'
            nt.links.new(mul.outputs[0], fr.inputs[0])
            lt = nt.nodes.new('ShaderNodeMath')
            lt.operation = 'LESS_THAN'
            lt.inputs[1].default_value = duty
            nt.links.new(fr.outputs[0], lt.inputs[0])
            mix = nt.nodes.new('ShaderNodeMix')
            mix.data_type = 'RGBA'
            mix.inputs['A'].default_value = (*albedo, 1.0)
            mix.inputs['B'].default_value = (*stripe_col, 1.0)
            nt.links.new(lt.outputs[0], mix.inputs['Factor'])
            nt.links.new(mix.outputs['Result'], colour_socket)
        shader = diff.outputs[0]
        if emit is not None and emit_strength > 0:
            em = nt.nodes.new('ShaderNodeEmission')
            em.inputs['Color'].default_value = (*emit, 1.0)
            em.inputs['Strength'].default_value = emit_strength
            add = nt.nodes.new('ShaderNodeAddShader')
            nt.links.new(diff.outputs[0], add.inputs[0])
            nt.links.new(em.outputs[0], add.inputs[1])
            shader = add.outputs[0]
        nt.links.new(shader, out.inputs['Surface'])
        aov_own = nt.nodes.new('ShaderNodeOutputAOV')
        aov_own.aov_name = 'own'
        aov_own.inputs['Value'].default_value = own
        aov_mask = nt.nodes.new('ShaderNodeOutputAOV')
        aov_mask.aov_name = 'mask'
        aov_mask.inputs['Color'].default_value = (*mask, 1.0)
        self._materials[full_key] = mat
        return mat

    def pmat(self, token: str, k: float = 1.0, **kw) -> bpy.types.Material:
        """Palette-token material (k scales the colour)."""
        r, g, b = rgb(token)
        col = (min(r * k, 1.0), min(g * k, 1.0), min(b * k, 1.0))
        return self.material(f'{token}{k:.3f}', col, **kw)

    def stub_material(self, mat: bpy.types.Material) -> bpy.types.Material:
        """Copy of `mat` flagged as neighbour context (AOV own = 0)."""
        key = ('stub', mat.name)
        found = self._materials.get(key)
        if found is not None:
            return found
        copy = mat.copy()
        for node in copy.node_tree.nodes:
            if node.bl_idname == 'ShaderNodeOutputAOV' and node.aov_name == 'own':
                node.inputs['Value'].default_value = 0.0
        self._materials[key] = copy
        return copy

    # ------------------------------------------------------------------ geometry registry
    def cached_mesh(self, key, build) -> bpy.types.Mesh:
        mesh = self._meshes.get(key)
        if mesh is None:
            mesh = bpy.data.meshes.new(f'mesh_{len(self._meshes)}')
            bm = bmesh.new()
            build(bm)
            bm.to_mesh(mesh)
            bm.free()
            mesh.materials.append(None)
            self._meshes[key] = mesh
        return mesh

    def new_mesh(self, build, smooth: bool = False) -> bpy.types.Mesh:
        """A per-sprite mesh (freed by clear())."""
        mesh = bpy.data.meshes.new('spriteMesh')
        bm = bmesh.new()
        build(bm)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(None)
        if smooth:
            mesh.shade_smooth()
        self._sprite_data.append(mesh)
        return mesh

    def add_object(self, name: str, data, matrix: Matrix, mat: bpy.types.Material | None) -> bpy.types.Object:
        obj = bpy.data.objects.new(name, data)
        self.collection.objects.link(obj)
        obj.matrix_world = matrix
        if mat is not None and isinstance(data, bpy.types.Mesh):
            slot = obj.material_slots[0]
            slot.link = 'OBJECT'
            slot.material = mat
        elif mat is not None:
            data.materials.append(mat)
        return obj

    def clear(self) -> None:
        for obj in list(self.collection.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        for data in self._sprite_data:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Curve):
                bpy.data.curves.remove(data)
        self._sprite_data.clear()

    def track(self, data) -> None:
        self._sprite_data.append(data)

    # ------------------------------------------------------------------ render
    def _place_camera(self, setup: RenderSetup) -> None:
        sc = self.scene
        sc.render.resolution_x = setup.res_x
        sc.render.resolution_y = setup.res_y
        self.camera.data.ortho_scale = setup.ortho_scale
        t = math.radians(self.theta_deg)
        # ground point whose projection is the camera-plane centre (cam_u = x, cam_v = y * sin(theta) at z = 0)
        target = Vector((setup.center_u, setup.center_v / math.sin(t), 0.0))
        view = Vector((0.0, math.cos(t), -math.sin(t)))
        self.camera.location = target - view * 60.0

    def render(self, mode: str, frame: Frame, ss: int, shadow: bool = False) -> tuple[dict[str, np.ndarray], RenderSetup]:
        """Photograph the current asset collection. Returns render-resolution passes (top row first)."""
        setup = render_setup(mode, self.theta_deg, frame, ss)
        self._place_camera(setup)
        sc = self.scene
        sc.cycles.samples = config.SAMPLES_SHADOW if shadow else config.SAMPLES_COLOR
        objs = list(self.collection.objects)
        saved = [(o, o.visible_camera, o.hide_render) for o in objs]
        if shadow:
            for o in objs:
                if o.get('stub'):
                    o.hide_render = True
                else:
                    o.visible_camera = False
            self.ground.visible_camera = True
        out_dir = os.path.join(self.tmp_dir, 'render')
        shutil.rmtree(out_dir, ignore_errors=True)
        os.makedirs(out_dir)
        self.file_out.base_path = out_dir
        try:
            bpy.ops.render.render(write_still=False)
        finally:
            for o, vis, hide in saved:
                o.visible_camera = vis
                o.hide_render = hide
            self.ground.visible_camera = False
        passes: dict[str, np.ndarray] = {}
        for name in SHADOW_SLOTS if shadow else PASS_SLOTS:
            path = os.path.join(out_dir, f'{name}{sc.frame_current:04d}.exr')
            passes[name] = _load_exr(path)
        return passes, setup
