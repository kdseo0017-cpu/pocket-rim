"""
Texture-keeping .glb intake — Path B EXPERIMENT ([실험, 머지 안 함]). ingest.py is unchanged and stays the default.

Why a second path: ingest.py samples ONE texture colour per face, snaps it to a palette token and decimates hard. The
image-to-3D characters (Tripo) paint their face — eyes, eye sparkle, blush — into the texture, so that path erases the
face. This path keeps the UV textures instead:
  1. import the .glb, apply transforms, join every mesh into one object (as ingest.py)
  2. normalise with ingest.py's rules: +z up (Blender's glTF importer already turns glTF +Y-up / metres into Blender
     +Z-up), scaled to a target height in TILES, origin = the foot point. Foot point modes:
       'bbox'  ingest.py's rule — bottom centre of the bounding box
       'feet'  centroid of the largest ground-contact cluster (a tail resting on the ground drags the bounding-box
               centre behind the feet; the studio turns units about the foot point and anchors them there)
  3. decimate only down to a face floor that keeps the textured face intact (collapse decimation smears texels across
     UV-island borders below it; see FACE_SAFE_MIN_FACES)
  4. keep the source material's images (base colour, roughness / metal, normal) packed in the .blend and record their
     roles on the object, so the studio can build its textured material (character_b.py) from them

    tools/art/.venv/bin/python tools/art/ingest_tex.py model.glb --name otterTripo --height 1.06
    -> tools/art/build/character-b/<name>.blend + <name>.json (gitignored: experiment products stay local)

The pure normalisation math (foot_point, normalise_points) has no bpy dependency (tests/test_character_b.py).
"""

from __future__ import annotations

import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

OUT_DIR = os.path.join(HERE, 'build', 'character-b')

#: Ground-contact band (fraction of the model height) used to find the feet.
FOOT_BAND = 0.015
#: Two contact vertices further apart than this (fraction of the height, along +y) belong to different clusters
#: (feet vs a resting tail).
FOOT_GAP = 0.05
#: Decimation never goes below this many faces. Measured 2026-12-12 on both Tripo otters (≈ 99k faces), texture
#: colour of a 512 px front face close-up vs the full mesh: 50k p99 |diff| 3.7/255 (identical to the eye), 25k 7.5
#: (faint UV-seam cracks begin), 12k 18~23 (visible cracks across the cheeks).
FACE_SAFE_MIN_FACES = 50000
#: Texture roles recorded on the object (custom property -> image name).
ROLES = ('base', 'rm', 'normal')


# ---------------------------------------------------------------------------------------------------------------
# pure math (no bpy)
# ---------------------------------------------------------------------------------------------------------------


def foot_point(co: np.ndarray, mode: str = 'feet', band: float = FOOT_BAND, gap: float = FOOT_GAP) -> np.ndarray:
    """Foot point (x, y, z_min) of an (N, 3) +z-up point cloud. See the module docstring for the modes."""
    co = np.asarray(co, dtype=np.float64)
    lo, hi = co.min(0), co.max(0)
    if mode == 'bbox':
        return np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    if mode != 'feet':
        raise ValueError(mode)
    h = max(hi[2] - lo[2], 1e-9)
    low = co[co[:, 2] <= lo[2] + band * h]
    order = np.argsort(low[:, 1], kind='stable')
    ys = low[order, 1]
    cuts = np.nonzero(np.diff(ys) > gap * h)[0] + 1
    clusters = np.split(order, cuts)
    best = max(clusters, key=len)  # ties: the first (front-most, lowest y) cluster
    c = low[best]
    return np.array([float(c[:, 0].mean()), float(c[:, 1].mean()), lo[2]])


def normalise_points(co: np.ndarray, height: float, mode: str = 'feet') -> tuple[np.ndarray, dict]:
    """Translate the foot point to the origin and scale uniformly so the top sits at z = height. Returns (new points,
    {'scale', 'foot'}) — the input array is not modified."""
    co = np.asarray(co, dtype=np.float64)
    foot = foot_point(co, mode)
    ext_z = co[:, 2].max() - co[:, 2].min()
    s = height / max(ext_z, 1e-9)
    return (co - foot) * s, {'scale': float(s), 'foot': [float(v) for v in foot]}


def decimate_ratio(faces: int, max_faces: int, floor: int | None = None) -> float:
    """Collapse ratio for a face budget, never below the face-safe floor (1.0 = keep every face)."""
    target = max(max_faces, FACE_SAFE_MIN_FACES if floor is None else floor)
    return 1.0 if faces <= target else target / faces


# ---------------------------------------------------------------------------------------------------------------
# bpy
# ---------------------------------------------------------------------------------------------------------------


def _image_roles(mat) -> dict[str, str]:
    """Image name per role, read from the glTF importer's node graph (Principled BSDF inputs)."""
    roles: dict[str, str] = {}
    if mat is None or not mat.use_nodes:
        return roles
    bsdf = next((n for n in mat.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'), None)
    if bsdf is None:
        return roles

    def upstream_image(sock):
        seen = set()
        stack = [l.from_node for l in sock.links]
        while stack:
            n = stack.pop()
            if n.name in seen:
                continue
            seen.add(n.name)
            if n.bl_idname == 'ShaderNodeTexImage' and n.image is not None:
                return n.image.name
            stack.extend(l.from_node for i in n.inputs for l in i.links)
        return None

    for role, sock in (('base', 'Base Color'), ('rm', 'Roughness'), ('normal', 'Normal')):
        name = upstream_image(bsdf.inputs[sock])
        if name:
            roles[role] = name
    return roles


def ingest_textured(glb: str, name: str, height: float, mode: str = 'feet', max_faces: int = FACE_SAFE_MIN_FACES,
                    out_dir: str = OUT_DIR, floor: int | None = None) -> dict:
    import addon_utils
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('io_scene_gltf2', default_set=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if not meshes:
        raise SystemExit(f'no mesh in {glb}')
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        if o.data.users > 1:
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

    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    ext_src = co.max(0) - co.min(0)
    bbox_foot = foot_point(co, 'bbox')
    new, info = normalise_points(co, height, mode)
    me.vertices.foreach_set('co', new.ravel())
    me.update()

    faces_in = len(me.polygons)
    ratio = decimate_ratio(faces_in, max_faces, floor)
    if ratio < 1.0:
        mod = obj.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=mod.name)
    me = obj.data

    roles = _image_roles(me.materials[0] if me.materials else None)
    missing = [r for r in ROLES if r not in roles]
    if 'base' in missing:
        raise SystemExit(f'{glb}: no base colour texture (this path needs a textured mesh)')
    for role, img in list(roles.items()):
        im = bpy.data.images[img]
        if im.packed_file is None:
            im.pack()
        im.name = f'{name}_{role}'  # Tripo names every export's images alike: keep models apart in one session
        roles[role] = im.name
        obj[f'tex_{role}'] = im.name
    obj.name = name
    me.name = name

    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f'{name}.blend')
    bpy.data.libraries.write(path, {obj}, fake_user=True, compress=True)
    co2 = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get('co', co2)
    co2 = co2.reshape(-1, 3)
    report = {
        'name': name, 'source': os.path.basename(glb), 'footMode': mode,
        'facesIn': faces_in, 'facesOut': len(me.polygons), 'decimateRatio': round(ratio, 4),
        'sourceExtent': [round(float(e), 4) for e in ext_src], 'scale': round(info['scale'], 6),
        'footSource': [round(v, 4) for v in info['foot']],
        'bboxFootOffsetTiles': [round(float((bbox_foot[i] - info['foot'][i]) * info['scale']), 4) for i in (0, 1)],
        'extentTiles': [round(float(e), 4) for e in (co2.max(0) - co2.min(0))],
        'minTiles': [round(float(e), 4) for e in co2.min(0)], 'maxTiles': [round(float(e), 4) for e in co2.max(0)],
        'textures': roles, 'missingTextures': missing, 'path': path,
    }
    with open(os.path.join(out_dir, f'{name}.json'), 'w') as f:
        json.dump(report, f, indent=1)
    return report


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('glb')
    ap.add_argument('--name', required=True)
    ap.add_argument('--height', type=float, required=True, help='target height in tiles')
    ap.add_argument('--foot', choices=('feet', 'bbox'), default='feet')
    ap.add_argument('--max-faces', type=int, default=FACE_SAFE_MIN_FACES,
                    help=f'face budget (never below the face-safe floor {FACE_SAFE_MIN_FACES})')
    ap.add_argument('--out', default=OUT_DIR)
    a = ap.parse_args(argv)
    print(json.dumps(ingest_textured(a.glb, a.name, a.height, a.foot, a.max_faces, a.out), indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
