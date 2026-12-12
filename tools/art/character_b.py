"""
Path B one-day EXPERIMENT (길 B (실험 단계)): Tripo image-to-3D otters photographed in OUR photo studio.

Questions: (1) shot at game size with the studio camera / sun / resolution, do the face and the cuteness survive?
(2) does light react like real light? Nothing here touches the game (src/, public/, pack.py, manifest60.ts, atlas);
sprites go to tools/art/build/character-b/ (gitignored), comparison sheets to tools/art/review/character-b/.

Steps
  1. measure the baked otterA's height (studio, idle pose) -> the target height of both Tripo models
  2. ingest_tex.py: texture-keeping intake (normalise like ingest.py, face-safe decimation, textures kept)
  3. photograph each model like a unit: portrait camera 32 deg, the studio sun, 128 ppt; right = yaw +38, left =
     yaw -38 (the MODEL is turned, never the picture mirrored, so the light always comes from the studio sun)
     develop ⓐ = the studio develop as is (develop.develop_colour) with the texture colour as albedo
     develop ⓑ = "figure" develop (studio/figure.py, config.FIGURE_DEVELOP)
  4. baseline sprites: the bpy otterA (bake.bake_job, unchanged) and a Path A sample (E6 pose 1 keyed off magenta
     with PR #43's cutout key, left = mirrored, as Path A would do)
  5. light reaction: config.LIGHT_SCENES photographed per light (each light alone) for one model
  6. turntable: both models raw (their own glTF material, no develop), front / side / back / three-quarter
  7. review sheets: compare_zoom.webp, light_reaction.webp, model_turntable.webp

    tools/art/.venv/bin/python tools/art/character_b.py                 # everything (≈ 1.5 min on 4 CPU cores)
    tools/art/.venv/bin/python tools/art/character_b.py --light-model single
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import os
import sys
import tempfile
import time

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import ingest_tex  # noqa: E402
from bake import COLOUR_MARGIN, _develop_passes, _to_u8, asset_points, bake_job  # noqa: E402
from studio import config  # noqa: E402
from studio.blender_studio import Studio, _load_exr  # noqa: E402
from studio.compose import Scene, SpriteBank, _seg_dist, dirt_ground, finish  # noqa: E402
from studio.develop import box_down, develop_colour, develop_shadow  # noqa: E402
from studio.figure import develop_figure, ground_light, point_norm, sun_norm  # noqa: E402
from studio.geo import rot_z  # noqa: E402
from studio.oblique import frame_from_points, resample, shadow_points, snap_frame, sun_vector  # noqa: E402
from studio.palette import rgb  # noqa: E402
from studio.registry import _unit_job  # noqa: E402

ASSETS_IN = os.path.join(HERE, 'assets_in')
BIBLE = os.path.join(ASSETS_IN, 'gemini', 'otter_bible')
OUT = os.path.join(HERE, 'build', 'character-b')
BANK = os.path.join(OUT, 'bank')
REVIEW = os.path.join(HERE, 'review', 'character-b')

MODELS = {
    # 무료 플랜·비상업 실험 전용(게임 아틀라스 투입 금지): Tripo free plan output (public, non-commercial) — comparison only
    'single': {'glb': 'otter_tripo_h35_single_n5.glb', 'name': 'otterTripoSingle', 'label': '사진 1장 모형'},
    'multi': {'glb': 'otter_tripo_h35_multiview.glb', 'name': 'otterTripoMulti', 'label': '사진 4장 모형'},
}
SIDES = {'r': 1, 'l': -1}
#: Point-light power in W (any value: point_norm() turns the pass into the scene's term).
LAMP_POWER = 10.0
#: The game's ground contact darkening (glRendererConfig ground.contactDarken; compose.shade_ground uses it too).
CONTACT_DARKEN = 0.38
DPR = 2  # the WebGL renderer caps the drawing buffer at DPR 2 (src/data/glRendererConfig.ts dprCap)
FONT_KO = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'


def log(*a) -> None:
    print(time.strftime('%H:%M:%S'), *a, flush=True)


# ---------------------------------------------------------------------------------------------------------------
# 1-2. height + intake
# ---------------------------------------------------------------------------------------------------------------


def find_glbs() -> dict[str, str]:
    """The two Tripo exports; if renamed, any *.glb under assets_in/ (single first by name)."""
    found = {}
    for key, m in MODELS.items():
        p = os.path.join(ASSETS_IN, 'img3d', m['glb'])
        if os.path.exists(p):
            found[key] = p
    if len(found) < len(MODELS):
        rest = sorted(p for p in glob.glob(os.path.join(ASSETS_IN, '**', '*.glb'), recursive=True)
                      if p not in found.values())
        for key in MODELS:
            if key not in found and rest:
                found[key] = rest.pop(0)
    if not found:
        raise SystemExit('no .glb under tools/art/assets_in/ — stop (the experiment needs the Tripo exports)')
    return found


def mesh_points(objs) -> np.ndarray:
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in objs:
        eo = o.evaluated_get(dg)
        me = eo.to_mesh()
        if len(me.vertices):
            co = np.empty(len(me.vertices) * 3)
            me.vertices.foreach_get('co', co)
            M = np.array(eo.matrix_world)
            pts.append(co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])
        eo.to_mesh_clear()
    return np.concatenate(pts)


def otter_a_height() -> float:
    from studio.assets import critter
    with tempfile.TemporaryDirectory(prefix='chb_h_') as tmp:  # removed on exit (no /tmp build-up across runs)
        st = Studio(tmp, config.UNIT_PORTRAIT_ELEVATION_DEG)
        critter.build(st, critter.OTTER_A, 'idle', 0, 1, config.UNIT_PORTRAIT_ELEVATION_DEG)
        return float(mesh_points(st.collection.objects)[:, 2].max())


# ---------------------------------------------------------------------------------------------------------------
# 3. the textured unit in the studio
# ---------------------------------------------------------------------------------------------------------------


def enable_gloss_pass(st: Studio) -> None:
    """Adds the glossy-direct pass to the studio's EXR output (the studio's own passes are untouched)."""
    st.scene.view_layers[0].use_pass_glossy_direct = True
    tree = st.scene.node_tree
    rl = next(n for n in tree.nodes if n.bl_idname == 'CompositorNodeRLayers')
    st.file_out.file_slots.new('GlossDir')
    tree.links.new(rl.outputs['GlossDir'], st.file_out.inputs['GlossDir'])


def load_gloss(st: Studio) -> np.ndarray:
    return _load_exr(os.path.join(st.tmp_dir, 'render', f'GlossDir{st.scene.frame_current:04d}.exr'))


def image_median(img, channel: int) -> float:
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return float(np.median(px.reshape(-1, 4)[:, channel]))


def textured_material(st: Studio, obj, fig: dict) -> tuple[object, float]:
    """
    The studio material for a textured mesh: diffuse BSDF on the base-colour texture (read as data: the studio keeps
    albedo as sRGB numbers, Raw view) + the tangent normal map, plus a white GGX gloss lobe (passes: GlossDir) whose
    roughness is the map's relative roughness (config.FIGURE_DEVELOP); AOV own = 1, AOV mask = the rm texel RGB.
    Returns (material, median map roughness).
    """
    # images resolved through the loaded source material (names can be suffixed .001 when two files share one)
    roles = ingest_tex._image_roles(obj.data.materials[0] if obj.data.materials else None)
    base = bpy.data.images[roles['base']]
    base.colorspace_settings.name = 'Non-Color'
    rm = bpy.data.images[roles['rm']] if 'rm' in roles else None
    nrm = bpy.data.images[roles['normal']] if 'normal' in roles else None
    med = image_median(rm, 1) if rm is not None else 0.5
    mat = bpy.data.materials.new(f'tex_{obj.name}')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tb = nt.nodes.new('ShaderNodeTexImage')
    tb.image = base
    diff = nt.nodes.new('ShaderNodeBsdfDiffuse')
    nt.links.new(tb.outputs['Color'], diff.inputs['Color'])
    gl = nt.nodes.new('ShaderNodeBsdfGlossy')
    gl.distribution = 'GGX'
    gl.inputs['Color'].default_value = (1.0, 1.0, 1.0, 1.0)
    if nrm is not None:
        tn = nt.nodes.new('ShaderNodeTexImage')
        tn.image = nrm
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.space = 'TANGENT'
        nm.uv_map = obj.data.uv_layers.active.name
        nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], diff.inputs['Normal'])
        nt.links.new(nm.outputs['Normal'], gl.inputs['Normal'])
    aov_mask = nt.nodes.new('ShaderNodeOutputAOV')
    aov_mask.aov_name = 'mask'
    if rm is not None:
        tr_ = nt.nodes.new('ShaderNodeTexImage')
        tr_.image = rm
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(tr_.outputs['Color'], sep.inputs['Color'])
        rel = nt.nodes.new('ShaderNodeMath')
        rel.operation = 'DIVIDE'
        rel.inputs[1].default_value = max(med, 1e-4)
        nt.links.new(sep.outputs['Green'], rel.inputs[0])
        pw = nt.nodes.new('ShaderNodeMath')
        pw.operation = 'POWER'
        pw.inputs[1].default_value = fig['glossRoughPow']
        nt.links.new(rel.outputs[0], pw.inputs[0])
        mul = nt.nodes.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = fig['glossRoughBase']
        nt.links.new(pw.outputs[0], mul.inputs[0])
        mx = nt.nodes.new('ShaderNodeMath')
        mx.operation = 'MAXIMUM'
        mx.inputs[1].default_value = fig['glossRoughMin']
        nt.links.new(mul.outputs[0], mx.inputs[0])
        mn = nt.nodes.new('ShaderNodeMath')
        mn.operation = 'MINIMUM'
        mn.inputs[1].default_value = 1.0
        nt.links.new(mx.outputs[0], mn.inputs[0])
        nt.links.new(mn.outputs[0], gl.inputs['Roughness'])
        nt.links.new(tr_.outputs['Color'], aov_mask.inputs['Color'])
    else:
        gl.inputs['Roughness'].default_value = fig['glossRoughBase']
        aov_mask.inputs['Color'].default_value = (1.0, 0.5, 0.0, 1.0)
    add = nt.nodes.new('ShaderNodeAddShader')
    nt.links.new(diff.outputs[0], add.inputs[0])
    nt.links.new(gl.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], out.inputs['Surface'])
    aov_own = nt.nodes.new('ShaderNodeOutputAOV')
    aov_own.aov_name = 'own'
    aov_own.inputs['Value'].default_value = 1.0
    return mat, med


class Models:
    """Ingested Tripo meshes loaded once into the studio (objects are re-created per shot; meshes are kept)."""

    def __init__(self, st: Studio, blends: dict[str, str]) -> None:
        self.st = st
        self.mesh: dict = {}
        self.median: dict[str, float] = {}
        for key, path in blends.items():
            with bpy.data.libraries.load(path, link=False) as (src, dst):
                dst.objects = list(src.objects)
            obj = dst.objects[0]
            mat, med = textured_material(st, obj, config.FIGURE_DEVELOP)
            obj.data.materials.clear()
            obj.data.materials.append(mat)
            self.mesh[key] = obj.data
            self.median[key] = med
            bpy.data.objects.remove(obj, do_unlink=True)

    def place(self, key: str, side: int) -> None:
        self.st.clear()
        obj = bpy.data.objects.new(f'{key}_{side}', self.mesh[key])
        self.st.collection.objects.link(obj)
        obj.matrix_world = Matrix.Identity(4) @ rot_z(config.UNIT_YAW_DEG * side)


def set_light(st: Studio, L: dict | None) -> tuple[float, float]:
    """Only light L on (None = the studio sun as configured). Returns (unit term normaliser, ground normaliser)."""
    sun = bpy.data.objects['studioSun']
    lamp = bpy.data.objects.get('studioLamp')
    if lamp is None:
        ld = bpy.data.lights.new('studioLamp', 'POINT')
        lamp = bpy.data.objects.new('studioLamp', ld)
        st.scene.collection.objects.link(lamp)
        if hasattr(ld, 'use_soft_falloff'):
            ld.use_soft_falloff = False
    if L is None:
        L = {'kind': 'sun', 'azimuth': config.SUN_AZIMUTH_DEG, 'elevation': config.SUN_ELEVATION_DEG}
    if L['kind'] == 'sun':
        sun.hide_render = False
        lamp.hide_render = True
        sun.rotation_euler = Vector(sun_vector(L['azimuth'], L['elevation'])).to_track_quat('Z', 'Y').to_euler()
        sun.data.energy = config.SUN_ENERGY
        n = sun_norm(config.SUN_ENERGY)
        return n, n / math.sin(math.radians(L['elevation']))
    sun.hide_render = True
    lamp.hide_render = False
    lamp.location = Vector(L['pos'])
    lamp.data.energy = LAMP_POWER
    lamp.data.shadow_soft_size = L['radius']
    n = point_norm(LAMP_POWER, L['refTiles'])
    return n, n


def shoot_unit(st: Studio, models: Models, key: str, side: int) -> dict:
    """Colour passes (+ gloss) and the ground shadow of one model / facing, as bake.bake_job does for units."""
    cam = config.UNIT_PORTRAIT_ELEVATION_DEG
    theta = float(config.ANGLES[0])
    models.place(key, side)
    own_pts = asset_points(st)
    frame = frame_from_points('ortho', cam, own_pts, config.PPT, COLOUR_MARGIN['unit'])
    st.set_theta(cam)
    passes, setup = st.render('ortho', frame, config.SS)
    passes['GlossDir'] = load_gloss(st)
    st.set_theta(theta)
    dev = _develop_passes(passes, setup, frame)
    ao = config.AO_DISTANCE * 1.15
    ground = [(x + dx, y + dy, 0.0) for (x, y, _z) in own_pts for dx in (-ao, ao) for dy in (-ao, ao)]
    sframe = frame_from_points('oblique', theta, own_pts + shadow_points(own_pts, config.TO_SUN) + ground,
                               config.PPT, 0.02)
    spasses, ssetup = st.render('oblique', sframe, config.SS, shadow=True)
    shadow = develop_shadow(_develop_passes(spasses, ssetup, sframe))
    return {'dev': dev, 'frame': frame, 'shadow': shadow, 'sframe': sframe}


def noon_lights(dev: dict) -> list[dict]:
    L = config.LIGHT_SCENES['noon']['lights'][0]
    n = sun_norm(config.SUN_ENERGY)
    return [{'diff': dev['DiffDir'], 'gloss': dev['GlossDir'], 'norm': n, 'colour': L['colour'], 'spec': L['spec']}]


def write_sprite(bank_meta: dict, sid: str, rgba: np.ndarray, frame, shadow: np.ndarray, sframe,
                 extra: dict | None = None, bank_dir: str | None = None) -> None:
    base = os.path.join(bank_dir or BANK, 'sprites', sid)  # bank_dir: another tool's bank (character_b2)
    os.makedirs(os.path.dirname(base), exist_ok=True)
    Image.fromarray(_to_u8(rgba), 'RGBA').save(base + '.color.png', optimize=True)
    sh = np.zeros(shadow.shape[:2] + (3,), dtype=np.float32)
    sh[..., :2] = shadow
    Image.fromarray(_to_u8(sh), 'RGB').save(base + '.shadow.png', optimize=True)
    anchor_s = list(sframe.anchor_px) if hasattr(sframe, 'anchor_px') else list(sframe)
    bank_meta[sid] = {
        'id': sid, 'category': 'unit', 'mode': 'ortho', 'theta': config.ANGLES[0],
        'camera': config.UNIT_PORTRAIT_ELEVATION_DEG, 'ppt': config.PPT,
        'color': {'w': rgba.shape[1], 'h': rgba.shape[0], 'anchor': list(frame.anchor_px) if hasattr(
            frame, 'anchor_px') else list(frame)},
        'shadow': {'w': shadow.shape[1], 'h': shadow.shape[0], 'anchor': anchor_s},
        'fx': None, 'sockets': {}, 'outline': 'display', **(extra or {}),
    }


# ---------------------------------------------------------------------------------------------------------------
# 4. Path A sample: E6 pose 1 off magenta (PR #43 cutout.py key_sheet, unchanged maths)
# ---------------------------------------------------------------------------------------------------------------

KEY_RGB = (1.0, 0.0, 1.0)
#: PR #43 (claude/adoring-sagan-9j3gcm) tools/art/cutout.py CUTOUT key values.
KEY = {'bgDist': 30 / 255, 'coreDist': 150 / 255, 'spillMax': 4 / 255, 'edgeReachPx': 4, 'edgeDepthPx': 2,
       'trimPx': 1, 'specklePx': 24, 'footBand': 0.05}
#: Path A sample ground shadow: cardboard silhouette laid away from the sun, softened (tiles).
PATH_A_SHADOW_SOFT = 0.012


def key_sheet(img: np.ndarray, cfg: dict = KEY) -> tuple[np.ndarray, np.ndarray]:
    """PR #43 key_sheet: magenta key with colour un-mixing, spill handling and a 1 px trim -> (straight RGB, alpha)."""
    K = np.asarray(KEY_RGB, dtype=np.float32)
    d = np.linalg.norm(img - K, axis=-1)
    spill = np.minimum(img[..., 0], img[..., 2]) - img[..., 1]
    fgish = d > cfg['coreDist']
    cand = fgish & (spill < cfg['spillMax'])
    reach = cfg['edgeReachPx']
    despill = img - np.maximum(spill, 0.0)[..., None] * np.array([1.0, 0.0, 1.0], dtype=np.float32)
    dist_f, (fy, fx) = ndimage.distance_transform_edt(~fgish, return_indices=True)
    F = despill[fy, fx]
    core = fgish.copy()
    if cand.any():
        dist_c, (cy, cx) = ndimage.distance_transform_edt(~cand, return_indices=True)
        near_c = dist_c <= reach
        F = np.where(near_c[..., None], img[cy, cx], F)
        core = cand | (fgish & ~near_c)
        deep = cand & (ndimage.distance_transform_edt(fgish) > cfg['edgeDepthPx'])
        if deep.any():
            dist_d, (dy, dx) = ndimage.distance_transform_edt(~deep, return_indices=True)
            use_deep = dist_d <= cfg['edgeDepthPx'] + reach
            F = np.where(use_deep[..., None], img[dy, dx], F)
            core = deep | (core & ~use_deep)
    fk = F - K
    a = np.clip(np.sum((img - K) * fk, axis=-1) / np.maximum(np.sum(fk * fk, axis=-1), 1e-6), 0.0, 1.0)
    a[(d < cfg['bgDist']) | (dist_f > reach)] = 0.0
    a[core & cand] = 1.0
    t = int(cfg['trimPx'])
    if t > 0:
        a = ndimage.grey_erosion(a, size=(2 * t + 1, 2 * t + 1))
    out = np.where((core & cand)[..., None], img, F)
    return out.astype(np.float32), a.astype(np.float32)


def first_pose(alpha: np.ndarray, cfg: dict = KEY) -> np.ndarray:
    """Alpha of the left-most pose on a sheet (islands join the nearest pose; specks dropped)."""
    solid = alpha > 0.5
    lab, n = ndimage.label(solid)
    sizes = ndimage.sum(solid, lab, index=np.arange(1, n + 1))
    big = [i + 1 for i in range(n) if sizes[i] >= 0.25 * sizes.max()]
    xs = {c: ndimage.center_of_mass(lab == c)[1] for c in big}
    first = min(big, key=lambda c: xs[c])
    seed = np.zeros(n + 1, dtype=np.int32)
    for c in big:
        seed[c] = c
    keep = np.zeros(n + 1, dtype=bool)
    keep[1:] = sizes >= cfg['specklePx']
    a = np.where((lab > 0) & ~keep[lab], 0.0, alpha)
    _, (iy, ix) = ndimage.distance_transform_edt(seed[lab] == 0, return_indices=True)
    owner = seed[lab][iy, ix]
    return np.where(owner == first, a, 0.0).astype(np.float32)


def silhouette_rows(alpha: np.ndarray) -> tuple[int, int]:
    ys = np.nonzero((alpha > 0.5).any(axis=1))[0]
    return int(ys.min()), int(ys.max()) + 1


def to_frame(prem: np.ndarray, anchor: tuple[float, float], s: float) -> tuple[np.ndarray, tuple[int, int]]:
    """PR #43 to_frame (step 1): area-resample so the anchor lands on an integer pixel."""
    h, w = prem.shape[:2]
    ax, ay = anchor
    A, B = math.ceil(ax * s), math.ceil(ay * s)
    out_w, out_h = A + math.ceil((w - ax) * s), B + math.ceil((h - ay) * s)
    inv = 1.0 / s
    return resample(prem.astype(np.float32), out_w, out_h, inv, inv, ax - A * inv, ay - B * inv), (A, B)


def cardboard_shadow(alpha: np.ndarray, anchor: tuple[int, int], contact: dict) -> tuple[np.ndarray, tuple[int, int]]:
    """A flat standing silhouette's sun shadow on the ground + a contact ellipse (Path A sample only)."""
    e = math.radians(config.UNIT_PORTRAIT_ELEVATION_DEG)
    sx, sy, sz = config.TO_SUN
    ppt = config.PPT
    jj, ii = np.nonzero(alpha > 0.02)
    z = np.maximum((anchor[1] - (jj + 0.5)) / ppt / math.cos(e), 0.0)
    gx = (ii + 0.5 - anchor[0]) / ppt - sx / sz * z
    gy = -sy / sz * z
    pad = 0.1 + 3 * max(contact['sx'], contact['sy'])
    u0 = math.floor((min(gx.min(), 0) - pad) * ppt) / ppt
    u1 = math.ceil((max(gx.max(), 0) + pad) * ppt) / ppt
    v0 = math.floor((min(gy.min(), 0) - pad) * ppt) / ppt
    v1 = math.ceil((max(gy.max(), 0) + pad) * ppt) / ppt
    w, h = int(round((u1 - u0) * ppt)), int(round((v1 - v0) * ppt))
    sun = np.zeros((h, w), dtype=np.float32)
    c = np.clip(np.floor((gx - u0) * ppt).astype(int), 0, w - 1)
    r = np.clip(np.floor((v1 - gy) * ppt).astype(int), 0, h - 1)
    np.maximum.at(sun, (r, c), alpha[jj, ii])
    sun = ndimage.gaussian_filter(ndimage.grey_closing(sun, size=(3, 3)), PATH_A_SHADOW_SOFT * ppt)
    yy, xx = np.mgrid[0:h, 0:w]
    ox, oy = -u0 * ppt, v1 * ppt
    con = contact['peak'] * np.exp(-0.5 * (((xx + 0.5 - ox) / (contact['sx'] * ppt)) ** 2
                                          + ((yy + 0.5 - oy) / (contact['sy'] * ppt)) ** 2))
    return np.stack([np.clip(sun, 0, 1), con.astype(np.float32)], -1), (int(round(ox)), int(round(oy)))


def contact_ellipse(meta: dict, shadow: np.ndarray) -> dict:
    """PR #43 contact_ellipse: weighted spread of a baked contact channel (G), in tiles."""
    g = shadow[..., 1].astype(np.float64)
    ax, ay = meta['shadow']['anchor']
    ys, xs = np.mgrid[0:g.shape[0], 0:g.shape[1]]
    w = g.sum()
    cx = (xs * g).sum() / w + 0.5 - ax
    cy = (ys * g).sum() / w + 0.5 - ay
    sx = math.sqrt(((xs + 0.5 - ax - cx) ** 2 * g).sum() / w)
    sy = math.sqrt(((ys + 0.5 - ay - cy) ** 2 * g).sum() / w)
    return {'sx': sx / config.PPT, 'sy': sy / config.PPT, 'peak': float(g.max())}


def path_a_sprites(meta: dict, ref_sid: str, contact: dict) -> dict:
    """E6 pose 1 keyed, kept as drawn (no colour grade, no relight), scaled to the reference sprite's screen height,
    anchored at the feet; left = mirrored (what Path A does)."""
    src = np.asarray(Image.open(os.path.join(BIBLE, 'E6_game_poses_fromjpg.png')).convert('RGB'),
                     dtype=np.float32) / 255.0
    col, a = key_sheet(src)
    a = first_pose(a)
    ys, xs = np.nonzero(a > 0)
    sl = (slice(max(ys.min() - 4, 0), ys.max() + 5), slice(max(xs.min() - 4, 0), xs.max() + 5))
    col, a = col[sl], a[sl]
    ref = np.asarray(Image.open(os.path.join(BANK, 'sprites', ref_sid + '.color.png'))).astype(np.float32) / 255
    rt, rb = silhouette_rows(ref[..., 3])
    ref_h = rb - rt
    toe_below = rb - meta[ref_sid]['color']['anchor'][1]
    top, bottom = silhouette_rows(a)
    s = ref_h / (bottom - top)
    band = max(int(round((bottom - top) * KEY['footBand'])), 2)
    wts = a[bottom - band:bottom].sum(0)
    ax = float(((np.arange(a.shape[1]) + 0.5) * wts).sum() / max(wts.sum(), 1e-9))
    ay = bottom - toe_below / s
    prem = np.concatenate([col * a[..., None], a[..., None]], -1)
    out = {}
    for side in ('r', 'l'):
        p, anc = prem, (ax, ay)
        if side == 'l':
            p, anc = prem[:, ::-1].copy(), (prem.shape[1] - ax, ay)
        img, A = to_frame(p, anc, s)
        am = np.clip(img[..., 3], 0, 1)
        rgba = np.concatenate([np.clip(img[..., :3] / np.maximum(am, 1e-4)[..., None], 0, 1), am[..., None]], -1)
        sh, sanc = cardboard_shadow(am, A, contact)
        write_sprite(meta, f'unit/pathA/idle0_{side}', rgba, A, sh, sanc)
        out[side] = {'scale': s}
    return {'pxPerSheetPx': s, 'refHeightPx': ref_h}


# ---------------------------------------------------------------------------------------------------------------
# 5. light reaction scenes
# ---------------------------------------------------------------------------------------------------------------

#: Light panel window (tiles, otter foot point at the origin): u0, v1 (top), width, height.
LIGHT_WINDOW = (-1.05, 1.2, 1.75, 1.75)
#: The light panels are shown at develop resolution (2 x master = "zoom 128": light only, not game size) with a
#: game-size inset (zoom 32).
LIGHT_INSET_ZOOM = 32


def scene_figure(scene: dict) -> dict | None:
    """FIGURE_DEVELOP with the scene's own overrides (scene['figure'], 길 B 2차 night fixes) or None = unchanged."""
    over = scene.get('figure')
    return {**config.FIGURE_DEVELOP, **over} if over else None


def shoot_scene(st: Studio, models: Models, key: str, scene: dict) -> dict:
    """One light scene: every light alone -> unit passes + ground light; returns both resolutions' sprites/terms."""
    cam = config.UNIT_PORTRAIT_ELEVATION_DEG
    theta = float(config.ANGLES[0])
    k = config.DEV_SCALE
    u0, v1, w, h = LIGHT_WINDOW
    pframe = snap_frame(u0, u0 + w, v1 - h, v1, config.PPT)
    models.place(key, SIDES['r'])
    frame = frame_from_points('ortho', cam, asset_points(st), config.PPT, COLOUR_MARGIN['unit'])
    lights, ground_dev, base, contact_dev, probes = [], [], None, None, []
    for L in scene['lights']:
        n, gn = set_light(st, L)
        st.set_theta(cam)
        passes, setup = st.render('ortho', frame, config.SS)
        passes['GlossDir'] = load_gloss(st)
        st.set_theta(theta)
        dev = _develop_passes(passes, setup, frame)
        if base is None:
            base = dev
        lights.append({'diff': dev['DiffDir'], 'gloss': dev['GlossDir'], 'norm': n, 'colour': L['colour'],
                       'spec': L['spec']})
        sp, ss = st.render('oblique', pframe, config.SS, shadow=True)
        sdev = _develop_passes(sp, ss, pframe)
        e = sdev['DiffDir'][..., 0] * gn
        ground_dev.append((e, L['ground']))
        if contact_dev is None:
            contact_dev = np.clip(1.0 - sdev['AO'][..., 0], 0, 1)
        if L['kind'] == 'point':
            # check of point_norm: the ground right under the lamp should read (refTiles / lift)^2
            px = int((L['pos'][0] - pframe.u0) * config.PPT * k)
            py = int((pframe.v1 - L['pos'][1]) * config.PPT * k)
            probes.append({'expected': (L['refTiles'] / L['pos'][2]) ** 2,
                           'measured': float(e[py - 4:py + 5, px - 4:px + 5].mean())})
    set_light(st, None)
    kw = dict(ambient=scene['ambient'], rim_colour=scene['rim'], catch_colour=scene['catch'],
              rough_median=models.median[key], fig=scene_figure(scene), fill=scene.get('fill'))
    ax, ay = frame.anchor_px
    return {
        'dev': {'rgba': develop_figure(base, lights, downsample=False, **kw)['rgba'], 'anchor': (ax * k, ay * k),
                'ground': ground_dev, 'contact': contact_dev, 'ppt': config.PPT * k},
        'master': {'rgba': develop_figure(base, lights, **kw)['rgba'], 'anchor': (ax, ay),
                   'ground': [(box_down(e, k), c) for e, c in ground_dev], 'contact': box_down(contact_dev, k),
                   'ppt': config.PPT},
        'pframe': pframe, 'probes': probes,
    }


def blit_over(canvas: np.ndarray, img: np.ndarray, x: int, y: int) -> None:
    """Premultiplied 'over' at integer (x, y) (compose.Scene.over without a scene)."""
    r = Scene._blit_region(canvas.shape[0], canvas.shape[1], x, y, img.shape[0], img.shape[1])
    if r is None:
        return
    (dy, dx), (sy, sx) = r
    src = img[sy, sx]
    canvas[dy, dx] = canvas[dy, dx] * (1.0 - src[..., 3:]) + src[..., :3]


def light_panel(part: dict, pframe, scene: dict, zoom: float, seed: int = 4) -> np.ndarray:
    """Composite one light scene at part['ppt'] px / tile: lit ground, the unit with the display outline (0.9 CSS px
    at `zoom`), the lamp post + bulb glow, bloom."""
    ppt = part['ppt']
    s = ppt / pframe.ppt
    h, w = int(round(pframe.height_px * s)), int(round(pframe.width_px * s))
    dirt = dirt_ground(h, w, ppt, seed=seed)
    canvas = ground_light(dirt, part['contact'], part['ground'], scene['groundAmbient'], CONTACT_DARKEN)
    rgba = part['rgba']
    prem = np.concatenate([rgba[..., :3] * rgba[..., 3:], rgba[..., 3:]], -1)
    width_px = config.UNIT_OUTLINE_CSS_PX * ppt / zoom
    pad = int(math.ceil(width_px)) + 2
    prem = np.pad(prem, ((pad, pad), (pad, pad), (0, 0)))
    dist = ndimage.distance_transform_edt(~(prem[..., 3] > 0.5))
    oa = np.clip(width_px - dist + 0.5, 0.0, 1.0) * (1.0 - prem[..., 3])
    prem[..., :3] += np.asarray(rgb('lineWarm'), dtype=np.float32) * oa[..., None]
    prem[..., 3] += oa
    ax, ay = part['anchor']
    x = int(round(-pframe.u0 * ppt - ax)) - pad
    y = int(round(pframe.v1 * ppt - ay)) - pad
    blit_over(canvas, prem, x, y)
    fx = np.zeros_like(canvas)
    cot = 1.0 / math.tan(math.radians(config.ANGLES[0]))
    for L in scene['lights']:
        if L['kind'] != 'point':
            continue
        lx, ly, lz = L['pos']
        g = ((lx - pframe.u0) * ppt, (pframe.v1 - ly) * ppt)
        b = (g[0], (pframe.v1 - (ly + lz * cot)) * ppt)
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        post = np.clip(ppt * 0.014 - _seg_dist(xx, yy, g, b) + 0.5, 0, 1)
        canvas = canvas * (1 - post[..., None]) + np.asarray((0.20, 0.17, 0.15), dtype=np.float32) * post[..., None]
        bulb = np.exp(-(np.hypot(xx - b[0], yy - b[1]) / (ppt * 0.04)) ** 2)
        col = np.asarray(L['spec'], dtype=np.float32)
        canvas = canvas + col * bulb[..., None] * 1.2
        fx += col * bulb[..., None] * 1.5
    return finish(canvas, fx, ppt)


def light_panels(shot: dict, scene: dict) -> tuple[np.ndarray, np.ndarray]:
    """(close-up at develop resolution, game-size inset at LIGHT_INSET_ZOOM, DPR 2)."""
    close = light_panel(shot['dev'], shot['pframe'], scene, zoom=shot['dev']['ppt'] / DPR)
    game = light_panel(shot['master'], shot['pframe'], scene, zoom=LIGHT_INSET_ZOOM)
    im = Image.fromarray(_to_u8(game), 'RGB')
    s = LIGHT_INSET_ZOOM * DPR / config.PPT
    im = im.resize((int(round(im.width * s)), int(round(im.height * s))), Image.BOX)
    return close, np.asarray(im).astype(np.float32) / 255.0


# ---------------------------------------------------------------------------------------------------------------
# 6. turntable (raw models, their own glTF material, no develop)
# ---------------------------------------------------------------------------------------------------------------

TURN_VIEWS = (('front', 0.0, '정면'), ('side', 90.0, '옆 (오른쪽 몸)'), ('back', 180.0, '뒤'),
              ('threeQuarter', 38.0, '비스듬히 (게임 오른쪽 보기 각도)'))
TURN_PX = 440


def turntable(blends: dict[str, str]) -> dict[str, list[np.ndarray]]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 64
    sc.cycles.seed = config.SEED
    sc.cycles.use_denoising = False
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    world = bpy.data.worlds.new('turnWorld')
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.8, 0.8, 0.8, 1.0)
    bg.inputs['Strength'].default_value = 0.55
    sun = bpy.data.objects.new('key', bpy.data.lights.new('key', 'SUN'))
    sun.data.energy = 2.2
    sun.data.angle = math.radians(8)
    sc.collection.objects.link(sun)
    sun.rotation_euler = Vector(sun_vector(-120.0, 50.0)).to_track_quat('Z', 'Y').to_euler()
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.resolution_x = TURN_PX
    sc.render.resolution_y = TURN_PX
    with tempfile.TemporaryDirectory(prefix='chb_turn_') as tmp:  # removed on exit
        return _turntable_shots(blends, sc, cam, tmp)


def _turntable_shots(blends: dict[str, str], sc, cam, tmp: str) -> dict[str, list[np.ndarray]]:
    out: dict[str, list[np.ndarray]] = {}
    objs = {}
    for key, path in blends.items():
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            dst.objects = list(src.objects)
        objs[key] = dst.objects[0]
    tops, rads = [], []
    for obj in objs.values():
        sc.collection.objects.link(obj)
        co = mesh_points([obj])
        tops.append(float(co[:, 2].max()))
        rads.append(float(np.hypot(co[:, 0], co[:, 1]).max()))
        sc.collection.objects.unlink(obj)
    top, rad = max(tops), max(rads)
    e = math.radians(12.0)
    cam.data.ortho_scale = max(top * 1.12, 2 * rad * 1.05)  # one scale for both models: sizes stay comparable
    for key, obj in objs.items():
        sc.collection.objects.link(obj)
        target = Vector((0.0, 0.0, top * 0.5))
        view = Vector((0.0, math.cos(e), -math.sin(e)))
        cam.location = target - view * 10.0
        cam.rotation_euler = (math.pi / 2 - e, 0.0, 0.0)
        imgs = []
        for name, yaw, _ in TURN_VIEWS:
            obj.matrix_world = Matrix.Identity(4) @ rot_z(yaw)
            p = os.path.join(tmp, f'{key}_{name}.png')
            sc.render.filepath = p
            bpy.ops.render.render(write_still=True)
            imgs.append(np.asarray(Image.open(p).convert('RGB')))
        out[key] = imgs
        bpy.data.objects.remove(obj, do_unlink=True)
    return out


# ---------------------------------------------------------------------------------------------------------------
# 7. review sheets
# ---------------------------------------------------------------------------------------------------------------

BG = (34, 30, 28)
INK = (255, 240, 220)
INK2 = (225, 212, 196)
INK3 = (190, 180, 168)


def font(size: int):
    try:
        return ImageFont.truetype(FONT_KO, size)
    except OSError:
        return ImageFont.load_default()


def badge(d: ImageDraw.ImageDraw, x: int, y: int, n: str, text: str, size: int = 34, sub: str = '') -> int:
    """Big number + plain one-line description (+ optional second line). Returns the bottom y."""
    f, ft, fs = font(size), font(int(size * 0.56)), font(int(size * 0.42))
    r = int(size * 0.62)
    d.ellipse((x, y, x + 2 * r, y + 2 * r), fill=(244, 186, 92))
    tw = d.textlength(n, font=f)
    d.text((x + r - tw / 2, y + r - size * 0.6), n, font=f, fill=(30, 22, 16))
    d.text((x + 2 * r + 10, y + r - size * 0.42), text, font=ft, fill=INK)
    yb = y + 2 * r
    if sub:
        d.text((x + 2 * r + 10, y + r + size * 0.3), sub, font=fs, fill=INK3)
        yb = max(yb, int(y + r + size * 0.3 + size * 0.5))
    return yb


def tag(im: Image.Image, text: str, size: int = 14) -> None:
    d = ImageDraw.Draw(im, 'RGBA')
    f = font(size)
    w = d.textlength(text, font=f)
    d.rounded_rectangle((4, 4, 4 + w + 12, 4 + size + 10), 5, fill=(18, 14, 12, 190))
    d.text((10, 7), text, font=f, fill=INK)


ZOOMS = {
    64: {'win': (-1.65, 1.3, 3.3, 1.95), 'name': '줌 64 · 가장 가까이'},
    32: {'win': (-2.0, 1.6, 4.0, 2.5), 'name': '줌 32 · 휴대폰 기본'},
    10: {'win': (-4.0, 2.9, 8.0, 5.0), 'name': '줌 10 · 멀리'},
}
SPOTS = {'idle0_r': (-0.68, 0.0), 'idle0_l': (0.68, 0.0)}


def zoom_panel(bank: SpriteBank, prefix: str, zoom: int) -> Image.Image:
    u0, v1, w, h = ZOOMS[zoom]['win']
    sc = Scene(bank, float(config.ANGLES[0]), u0, v1, w, h)
    sc.ground = dirt_ground(sc.h, sc.w, sc.ppt, seed=4)
    for pose, (x, y) in SPOTS.items():
        sc.add(f'{prefix}/{pose}', x, y, layer=1)
    sc.splat_shadows()
    canvas = sc.shade_ground()
    sc.draw_items(canvas, outline_px=config.UNIT_OUTLINE_CSS_PX * sc.ppt / zoom)
    im = Image.fromarray(_to_u8(finish(canvas, sc.fx, sc.ppt)), 'RGB')
    s = zoom * DPR / sc.ppt
    if abs(s - 1) > 1e-6:
        # area filter ~ the GPU's mipmapped minification
        im = im.resize((int(round(im.width * s)), int(round(im.height * s))), Image.BOX)
    return im


CANDIDATES = (
    ('unit/otterA', '옛 수달 (지금 게임)', 'Blender 코드로 직접 만든 수달을 찍은 것'),
    ('unit/pathA', '길 A 견본', 'E6 1번 그림을 오려 그대로 붙임 · 왼쪽은 좌우 뒤집기'),
    ('unit/singleA', '길 B · 사진 1장 모형 · ⓐ 지금 현상', '우리 사진관 현상 그대로, 색만 모형의 색'),
    ('unit/singleB', '길 B · 사진 1장 모형 · ⓑ 피규어 현상', '+ 작은 광택 · 가장자리 빛 · 눈 반짝임'),
    ('unit/multiA', '길 B · 사진 4장 모형 · ⓐ 지금 현상', '우리 사진관 현상 그대로, 색만 모형의 색'),
    ('unit/multiB', '길 B · 사진 4장 모형 · ⓑ 피규어 현상', '+ 작은 광택 · 가장자리 빛 · 눈 반짝임'),
)
CHECKS = (
    '줌 32에서 맨 위 기준 그림(00_master)과 같은 캐릭터로 보이나요?',
    '큰 머리 · 큰 눈과 반짝임 · 볼터치 · 매끈한 꼬리가 보이나요?',
    '왼쪽을 보는 수달도 빛이 오른쪽 위에서 오나요? (②는 뒤집어서 빛도 뒤집힘)',
    '땅에 서 있나요, 스티커처럼 떠 보이나요?',
)


def cell(bank: SpriteBank, prefix: str) -> Image.Image:
    p64, p32, p10 = (zoom_panel(bank, prefix, z) for z in (64, 32, 10))
    for im, z in ((p64, 64), (p32, 32), (p10, 10)):
        tag(im, ZOOMS[z]['name'], 13)
    gap = 6
    W = max(p64.width, p32.width + gap + p10.width)
    H = p64.height + gap + max(p32.height, p10.height)
    out = Image.new('RGB', (W, H), BG)
    out.paste(p64, (0, 0))
    out.paste(p32, (0, p64.height + gap))
    out.paste(p10, (W - p10.width, p64.height + gap))
    return out


def review_zoom(bank: SpriteBank, path: str) -> str:
    cells = [cell(bank, c[0]) for c in CANDIDATES]
    cw, ch = cells[0].size
    margin, gap, label_h = 22, 16, 64
    W = margin * 2 + cw * 4 + gap * 3
    head = 118
    H = head + (label_h + ch) * 2 + gap * 2 + margin
    sheet = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(sheet, 'RGBA')
    d.text((margin, 14), '수달 확대 비교 — 게임 크기 그대로 (휴대폰 화면 2배 밀도), 흙바닥 위, 낮', font=font(28), fill=INK)
    d.text((margin, 56), '각 칸: 큰 그림 = 줌 64(가장 가까이) · 아래 왼쪽 = 줌 32(기본) · 아래 오른쪽 = 줌 10(멀리). '
           '칸마다 왼쪽 수달은 오른쪽을, 오른쪽 수달은 왼쪽을 봅니다.', font=font(16), fill=INK2)
    d.text((margin, 82), '해는 화면 오른쪽 위에 있습니다. 그림자는 왼쪽 아래로 눕습니다.  ⓐ = 지금 사진관 현상  '
           'ⓑ = 피규어 현상(광택 · 가장자리 빛 · 눈 반짝임 추가)', font=font(14), fill=INK3)
    y = head
    for i, (prefix, title, sub) in enumerate(CANDIDATES[:2]):
        x = margin + i * (cw + gap)
        badge(d, x, y, '①②'[i], title, 34, sub)
        sheet.paste(cells[i], (x, y + label_h))
    # the empty half of the top row: the reference + what to check
    x = margin + 2 * (cw + gap)
    ref = Image.open(os.path.join(BIBLE, '00_master.png')).convert('RGB')
    rh = ch - 150
    ref = ref.resize((int(ref.width * rh / ref.height), rh), Image.LANCZOS)
    d.text((x, y + 6), '기준 그림 00_master (목표 디자인)', font=font(19), fill=INK)
    sheet.paste(ref, (x, y + label_h - 20))
    yy = y + label_h - 20 + rh + 14
    d.text((x, yy), '눈으로 확인할 4가지', font=font(18), fill=(255, 236, 210))
    for k, q in enumerate(CHECKS):
        d.text((x, yy + 28 + k * 24), f'{k + 1}. {q}', font=font(15), fill=INK2)
    y += label_h + ch + gap
    for i, (prefix, title, sub) in enumerate(CANDIDATES[2:]):
        x = margin + i * (cw + gap)
        badge(d, x, y, '③④⑤⑥'[i], title, 34, sub)
        sheet.paste(cells[i + 2], (x, y + label_h))
    sheet.save(path, 'WEBP', quality=90, method=6)
    return path


SCENE_TEXT = (
    ('noon', '정오', '높은 햇빛 (지금 게임과 같은 해)'),
    ('sunset', '해질녘', '낮고 붉은 해가 오른쪽 앞에서 · 그림자가 길게 뒤로'),
    ('nightLamp', '밤 + 왼쪽 전등', '어두운 달빛 + 왼쪽의 주황 전등 하나'),
    ('rimOnly', '림라이트만', '뒤 양옆에서 비추는 푸른 빛 둘 · 가장자리만 빛남'),
)


def e7_panels() -> list[Image.Image]:
    """The four panels of E7 (cream separators detected column-wise)."""
    im = Image.open(os.path.join(BIBLE, 'E7_light_tests_fromjpg.png')).convert('RGB')
    a = np.asarray(im).astype(np.float32)
    cream = np.asarray((232, 224, 208), dtype=np.float32)
    sep = (np.abs(a - cream).max(-1) < 22).mean(0) > 0.9
    cols, inside, start = [], False, 0
    for x, s in enumerate(sep):
        if not s and not inside:
            inside, start = True, x
        elif s and inside:
            inside = False
            if x - start > 50:
                cols.append((start, x))
    if inside and len(sep) - start > 50:
        cols.append((start, len(sep)))
    rows = (np.abs(a - cream).max(-1) < 22).mean(1) > 0.9
    ys = np.nonzero(~rows)[0]
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    return [im.crop((c0, y0, c1, y1)) for c0, c1 in cols[:4]]


def review_light(panels: list[tuple[np.ndarray, np.ndarray]], model_label: str, path: str) -> str:
    """2 x 2 pairs: our scene (close-up + game-size inset) | the matching E7 target panel at the same height."""
    targets = e7_panels()
    ims = []
    for close, game in panels:
        im = Image.fromarray(_to_u8(close), 'RGB')
        g = Image.fromarray(_to_u8(game), 'RGB')
        d = ImageDraw.Draw(im, 'RGBA')
        x0, y0 = im.width - g.width - 8, im.height - g.height - 8
        d.rectangle((x0 - 3, y0 - 22, x0 + g.width + 2, y0 + g.height + 2), fill=(18, 14, 12, 210))
        d.text((x0, y0 - 20), '게임 기본 크기', font=font(13), fill=INK)
        im.paste(g, (x0, y0))
        tag(im, '2배 크게 (빛만 보기 위한 확대)', 13)
        ims.append(im)
    pw, ph = ims[0].size
    targets = [t.resize((int(t.width * ph / t.height), ph), Image.LANCZOS) for t in targets]
    tw = max(t.width for t in targets)
    margin, gap, inner, label_h = 22, 26, 8, 70
    pair_w = pw + inner + tw
    W = margin * 2 + pair_w * 2 + gap
    head = 118
    H = head + (label_h + ph + 26) * 2 + margin
    sheet = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(sheet, 'RGBA')
    d.text((margin, 14), f'빛 반응 — 3D 수달({model_label}, 피규어 현상), 우리 사진관에서 빛만 바꿔 찍음', font=font(26),
           fill=INK)
    d.text((margin, 54), '각 번호: 왼쪽 = 우리 결과 (오른쪽 아래 작은 창 = 게임 기본 크기) · 오른쪽 = 목표 그림 E7의 같은 장면.',
           font=font(16), fill=INK2)
    d.text((margin, 82), '핵심은 ③: 전등이 있는 왼쪽 몸이 실제로 밝아지고, 땅에도 전등 빛 웅덩이와 반대쪽(오른쪽) 그림자가 생기는지.',
           font=font(15), fill=(255, 214, 160))
    for i, (key, title, sub) in enumerate(SCENE_TEXT):
        x = margin + (i % 2) * (pair_w + gap)
        y = head + (i // 2) * (label_h + ph + 26)
        badge(d, x, y, '①②③④'[i], title, 34, sub)
        sheet.paste(ims[i], (x, y + label_h))
        t = targets[i]
        sheet.paste(t, (x + pw + inner, y + label_h))
        d.rounded_rectangle((x + pw + inner + 4, y + label_h + 4, x + pw + inner + 64, y + label_h + 26), 5,
                            fill=(18, 14, 12, 200))
        d.text((x + pw + inner + 10, y + label_h + 6), '목표 E7', font=font(13), fill=INK)
    sheet.save(path, 'WEBP', quality=90, method=6)
    return path


def review_turntable(turn: dict[str, list[np.ndarray]], path: str) -> str:
    margin, gap, label_h = 22, 12, 64
    keys = list(turn)
    pw = TURN_PX
    W = margin * 2 + pw * 4 + gap * 3
    head = 100
    row_h = 46 + label_h + pw
    H = head + row_h * len(keys) + margin
    sheet = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(sheet, 'RGBA')
    d.text((margin, 14), '3D 모형 그대로 돌려보기 — 현상 없이, 변환 품질 확인용', font=font(26), fill=INK)
    d.text((margin, 52), '보통 조명으로 찍은 모형 원본입니다. 팔다리가 몸에 붙었는지 · 꼬리가 끊겼는지 · 뒷면이 깨졌는지 · 무늬가 번졌는지 보세요.',
           font=font(15), fill=INK2)
    n = 0
    y = head
    for key in keys:
        d.text((margin, y + 8), f'{MODELS[key]["label"]} ({MODELS[key]["glb"]})', font=font(20), fill=(255, 236, 210))
        y += 46
        for i, (name, yaw, label) in enumerate(TURN_VIEWS):
            n += 1
            x = margin + i * (pw + gap)
            badge(d, x, y, str(n), label, 30)
            sheet.paste(Image.fromarray(turn[key][i]), (x, y + label_h))
        y += label_h + pw
    sheet.save(path, 'WEBP', quality=90, method=6)
    return path


# ---------------------------------------------------------------------------------------------------------------


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--light-model', choices=tuple(MODELS), default='multi',
                    help='the model photographed for light_reaction.webp')
    a = ap.parse_args(argv)
    t0 = time.time()
    os.makedirs(BANK, exist_ok=True)
    os.makedirs(REVIEW, exist_ok=True)
    report: dict = {}

    glbs = find_glbs()
    height = otter_a_height()
    report['otterAHeightTiles'] = round(height, 4)
    log('otterA height', height, 'glbs', glbs)
    blends = {}
    for key, glb in glbs.items():
        rep = ingest_tex.ingest_textured(glb, MODELS[key]['name'], height)
        report[f'ingest_{key}'] = rep
        blends[key] = rep['path']
        log('ingested', key, rep['facesIn'], '->', rep['facesOut'], 'bbox foot offset', rep['bboxFootOffsetTiles'])

    tmp_dir = tempfile.TemporaryDirectory(prefix='chb_')  # removed in the finally below (no /tmp build-up)
    try:
        return _shoot_all(a, t0, report, blends, tmp_dir.name)
    finally:
        tmp_dir.cleanup()


def _shoot_all(a, t0: float, report: dict, blends: dict[str, str], tmp: str) -> int:
    st = Studio(tmp, float(config.ANGLES[0]))
    enable_gloss_pass(st)
    meta: dict = {}
    for side in ('r', 'l'):
        job = _unit_job('otterA', 'idle', 0, side)
        meta[job.id] = bake_job(st, job, config.ANGLES[0], BANK)
    log('baked bpy otterA')
    models = Models(st, blends)
    report['roughMedian'] = {k: round(v, 4) for k, v in models.median.items()}
    stats = {}
    for key in models.mesh:
        tag_ = 'single' if key == 'single' else 'multi'
        for side, s in SIDES.items():
            shot = shoot_unit(st, models, key, s)
            dev = shot['dev']
            res_a = develop_colour(dev, outline=False, partition=False)
            write_sprite(meta, f'unit/{tag_}A/idle0_{side}', res_a['rgba'], shot['frame'], shot['shadow'],
                         shot['sframe'])
            noon = config.LIGHT_SCENES['noon']
            res_b = develop_figure(dev, noon_lights(dev), ambient=noon['ambient'], rim_colour=noon['rim'],
                                   catch_colour=noon['catch'], rough_median=models.median[key])
            write_sprite(meta, f'unit/{tag_}B/idle0_{side}', res_b['rgba'], shot['frame'], shot['shadow'],
                         shot['sframe'])
            a_ = np.clip(dev['Alpha'][..., 0], 0, 1)
            g = dev['GlossDir'][..., 0] / np.maximum(a_, 1e-4) * sun_norm(config.SUN_ENERGY)
            stats[f'{key}_{side}'] = {
                'glossP99': round(float(np.percentile(g[a_ > 0.5], 99)), 3),
                'highlightCoverage': round(float((res_b['debug']['highlight'] > 0.5).mean()), 5),
                'spritePx': list(res_a['rgba'].shape[:2]),
            }
            log('shot', key, side)
    report['shots'] = stats
    ref_sid = 'unit/multiA/idle0_r'
    ce = contact_ellipse(meta['unit/otterA/idle0_r'], np.asarray(Image.open(
        os.path.join(BANK, 'sprites', 'unit/otterA/idle0_r.shadow.png'))).astype(np.float32)[..., :2] / 255.0)
    report['pathA'] = path_a_sprites(meta, ref_sid, ce)
    with open(os.path.join(BANK, 'sprites.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)

    panels, probes = [], {}
    for key, _, _ in SCENE_TEXT:
        sc = config.LIGHT_SCENES[key]
        shot = shoot_scene(st, models, a.light_model, sc)
        panels.append(light_panels(shot, sc))
        if shot['probes']:
            probes[key] = shot['probes']
        log('light scene', key)
    report['lampProbe'] = probes

    bank = SpriteBank(BANK)
    paths = [review_zoom(bank, os.path.join(REVIEW, 'compare_zoom.webp')),
             review_light(panels, MODELS[a.light_model]['label'], os.path.join(REVIEW, 'light_reaction.webp'))]
    turn = turntable(blends)
    paths.append(review_turntable(turn, os.path.join(REVIEW, 'model_turntable.webp')))
    report['seconds'] = round(time.time() - t0, 1)
    with open(os.path.join(OUT, 'report.json'), 'w') as f:
        json.dump(report, f, indent=1, default=float)
    for p in paths:
        log('wrote', p, os.path.getsize(p) // 1024, 'KiB')
    log('report', json.dumps({k: v for k, v in report.items() if not k.startswith('ingest_')}, default=float))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
