"""
.glb intake (future AI / outsourced meshes -> the same photo studio).

A raw mesh never reaches the bake as-is. ingest normalises it so 40~60 assets from different sources still look like
one game:
  1. import the .glb, apply transforms, join every mesh into one object
  2. normalise: origin = bottom centre (foot point), +z up, scaled to a target height or footprint in TILES
  3. decimate to a face budget (silhouettes stay chunky; the develop step draws the detail lines)
  4. palette quantise: each face's base colour (material colour or texture sampled at the face UV centroid) snaps to
     the nearest studio palette token and is written to the `Col` corner attribute; source materials are dropped
  5. save tools/art/assets_in/<name>.blend, loaded by studio/assets/ingested.py with the ONE studio material
     (vertex colour -> develop toon light), so lighting / lines / outline are identical to procedural assets

    tools/art/.venv/bin/python tools/art/ingest.py model.glb --name boarHeavy --height 1.15
    tools/art/.venv/bin/python tools/art/ingest.py --selftest      # glb round trip of a procedural otter
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402  (must precede addon_utils, which bpy puts on the path)
import addon_utils  # noqa: E402
from mathutils import Vector  # noqa: E402

from studio.palette import PALETTE, hex_to_rgb  # noqa: E402

ASSETS_IN = os.path.join(HERE, 'assets_in')
#: Tokens a mesh may be quantised onto (develop / sheet / fx colours excluded).
EXCLUDED = {'lineWarm', 'shadowGround', 'sheetBg', 'sheetBgDark', 'tracer', 'muzzle', 'empRing', 'eyeHighlight'}


def _srgb_to_lin(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _lin_to_srgb(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 0), 1 / 2.4) - 0.055)


def _to_lab(srgb: np.ndarray) -> np.ndarray:
    lin = _srgb_to_lin(np.clip(srgb, 0, 1))
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = lin @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def palette_tokens(only: list[str] | None = None) -> tuple[list[str], np.ndarray]:
    names = [k for k in PALETTE if k not in EXCLUDED and (not only or k in only)]
    cols = np.array([hex_to_rgb(PALETTE[k]) for k in names], dtype=np.float64)
    return names, cols


def quantise(srgb: np.ndarray, names: list[str], cols: np.ndarray) -> list[int]:
    """Nearest palette token per colour (CIE Lab distance)."""
    lab = _to_lab(np.asarray(srgb, dtype=np.float64))
    plab = _to_lab(cols)
    d = np.linalg.norm(lab[:, None, :] - plab[None, :, :], axis=-1)
    return list(np.argmin(d, axis=1))


# ---------------------------------------------------------------------------------------------------------------


def _material_colour_sampler(mat):
    """Returns f(uv) -> sRGB colour for a source material (Principled base colour or its image texture)."""
    if mat is None or not mat.use_nodes:
        c = mat.diffuse_color[:3] if mat is not None else (0.8, 0.8, 0.8)
        lin = np.asarray(c, dtype=np.float64)
        col = _lin_to_srgb(lin)
        return lambda uv: col
    bsdf = next((n for n in mat.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'), None)
    if bsdf is None:
        col = _lin_to_srgb(np.asarray(mat.diffuse_color[:3], dtype=np.float64))
        return lambda uv: col
    sock = bsdf.inputs['Base Color']
    if sock.is_linked:
        node = sock.links[0].from_node
        while node.bl_idname not in ('ShaderNodeTexImage',) and node.inputs and any(i.is_linked for i in node.inputs):
            nxt = next(i for i in node.inputs if i.is_linked)
            node = nxt.links[0].from_node
        if node.bl_idname == 'ShaderNodeTexImage' and node.image is not None:
            img = node.image
            w, h = img.size
            px = np.empty(w * h * 4, dtype=np.float32)
            img.pixels.foreach_get(px)
            px = px.reshape(h, w, 4)
            is_lin = img.colorspace_settings.name not in ('sRGB',)

            def sample(uv, px=px, w=w, h=h, is_lin=is_lin):
                x = int((uv[0] % 1.0) * (w - 1))
                y = int((uv[1] % 1.0) * (h - 1))
                c = px[y, x, :3].astype(np.float64)
                return _lin_to_srgb(c) if is_lin else c

            return sample
    lin = np.asarray(sock.default_value[:3], dtype=np.float64)
    col = _lin_to_srgb(lin)
    return lambda uv: col


def ingest(glb: str, name: str, height: float | None = None, footprint: float | None = None,
           max_faces: int = 6000, tokens: list[str] | None = None, out_dir: str = ASSETS_IN) -> dict:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('io_scene_gltf2', default_set=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if not meshes:
        raise SystemExit(f'no mesh in {glb}')
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        if o.data.users > 1:  # glTF instancing shares meshes; transforms can only be applied to single users
            o.data = o.data.copy()
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    for o in list(bpy.context.scene.objects):
        if o is not obj:
            bpy.data.objects.remove(o, do_unlink=True)
    me = obj.data

    # --- normalise: foot point origin, tiles
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    lo, hi = co.min(0), co.max(0)
    ext = hi - lo
    s = 1.0
    if height:
        s = height / max(ext[2], 1e-9)
    elif footprint:
        s = footprint / max(ext[0], ext[1], 1e-9)
    centre = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    co = (co - centre) * s
    me.vertices.foreach_set('co', co.ravel())
    me.update()

    # --- decimate to the face budget
    faces_in = len(me.polygons)
    if faces_in > max_faces:
        mod = obj.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = max_faces / faces_in
        bpy.ops.object.modifier_apply(modifier=mod.name)
    me = obj.data

    # --- palette quantise per face
    names, cols = palette_tokens(tokens)
    samplers = [_material_colour_sampler(m) for m in me.materials] or [_material_colour_sampler(None)]
    uv_layer = me.uv_layers.active
    face_cols = []
    for poly in me.polygons:
        uv = (0.0, 0.0)
        if uv_layer is not None:
            us = [uv_layer.data[li].uv for li in poly.loop_indices]
            uv = (sum(u[0] for u in us) / len(us), sum(u[1] for u in us) / len(us))
        face_cols.append(samplers[min(poly.material_index, len(samplers) - 1)](uv))
    idx = quantise(np.array(face_cols), names, cols)
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    used: dict[str, int] = {}
    for poly, k in zip(me.polygons, idx):
        c = cols[k]
        used[names[k]] = used.get(names[k], 0) + 1
        for li in poly.loop_indices:
            attr.data[li].color = (float(c[0]), float(c[1]), float(c[2]), 1.0)
    me.materials.clear()
    for poly in me.polygons:
        poly.use_smooth = True
    obj.name = name
    me.name = name

    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f'{name}.blend')
    bpy.data.libraries.write(path, {obj}, fake_user=True, compress=True)
    report = {'name': name, 'source': os.path.basename(glb), 'facesIn': faces_in, 'facesOut': len(me.polygons),
              'extentTiles': [round(float(e * s), 3) for e in ext], 'tokens': used, 'path': path}
    with open(os.path.join(out_dir, f'{name}.json'), 'w') as f:
        json.dump(report, f, indent=1)
    return report


def selftest() -> int:
    """Export a procedural otter to .glb, ingest it back and check the normalisation + quantisation."""
    from studio.assets import critter
    from studio.blender_studio import Studio

    tmp = tempfile.mkdtemp(prefix='ingest_')
    st = Studio(tmp, 32.0)
    critter.build(st, critter.OTTER_A, 'idle', 0, 1, 32.0)
    # studio materials -> Principled (glTF base colour is linear; studio albedo is stored as sRGB numbers)
    converted = {}
    for o in list(st.collection.objects):
        src = o.material_slots[0].material if o.material_slots else None
        if src is None or src.name in converted:
            continue
        diff = next(n for n in src.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfDiffuse')
        srgb = np.asarray(diff.inputs['Color'].default_value[:3], dtype=np.float64)
        m = bpy.data.materials.new(src.name + '_pbr')
        m.use_nodes = True
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*_srgb_to_lin(srgb), 1.0)
        converted[src.name] = m
    dg = bpy.context.evaluated_depsgraph_get()
    for o in list(st.collection.objects):
        mat = o.material_slots[0].material if o.material_slots else None
        if o.type == 'CURVE':
            me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
            no = bpy.data.objects.new(o.name + '_m', me)
            st.collection.objects.link(no)
            no.matrix_world = o.matrix_world
            bpy.data.objects.remove(o, do_unlink=True)
            o = no
            o.data.materials.clear()
            o.data.materials.append(converted.get(mat.name) if mat else None)
            continue
        if mat is not None:
            o.material_slots[0].material = converted[mat.name]
    glb = os.path.join(tmp, 'otter.glb')
    addon_utils.enable('io_scene_gltf2', default_set=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in st.collection.objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=True)
    rep = ingest(glb, 'selftestOtter', height=1.0, out_dir=tmp)
    print(json.dumps(rep, indent=1))
    ok = (abs(rep['extentTiles'][2] - 1.0) < 1e-3 and max(rep['extentTiles'][:2]) < 1.5
          and rep['facesOut'] <= 6000 and len(rep['tokens']) >= 4)
    print('SELFTEST', 'OK' if ok else 'FAILED')
    return 0 if ok else 1


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('glb', nargs='?')
    ap.add_argument('--name')
    ap.add_argument('--height', type=float, help='target height in tiles (units, props)')
    ap.add_argument('--footprint', type=float, help='target max(x, y) extent in tiles (buildings)')
    ap.add_argument('--max-faces', type=int, default=6000)
    ap.add_argument('--tokens', nargs='*', help='restrict quantisation to these palette tokens')
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.glb or not a.name:
        ap.error('glb and --name are required')
    print(json.dumps(ingest(a.glb, a.name, a.height, a.footprint, a.max_faces, a.tokens), indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
