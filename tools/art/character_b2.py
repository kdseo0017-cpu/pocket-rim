"""
Path B, 2nd EXPERIMENT (길 B (실험 단계)): the A-pose Tripo otter — photographed, rigged (Tripo's Mixamo skeleton +
3 tail bones), walked two ways, posed (idle / aim with the otterA carbine), recoloured by part, and night-fixed.
Nothing here touches the game (src/, public/, pack.py, manifest60.ts, atlas): sprites go to build/character-b2/
(gitignored), review sheets to review/character-b2/.

Steps
  0. otterA height (character_b.otter_a_height) = the target height of every model
  1. intake: otter_tripo_h35_apose.glb (and the 1st multiview model, for the comparison) through ingest_tex
     (texture-keeping, face-safe decimation)
  2. rig: otter_tripo_h35_apose_swagger.glb = the same surface + Tripo's auto-rig (Mixamo, 65 bones) + the swagger
     clip. Decimated like step 1; part label per face (studio/partmap.py, from ..._parts.glb); 3 tail bones with
     automatic (bone-heat) weights blended into the tail only; swagger put in place (studio/motion.py); the penguin
     waddle keyed procedurally (config.WADDLE)
  3. studio: every shot is the posed mesh frozen into a static mesh (armature evaluated), turned by the unit yaw (the
     MODEL turns, the picture is never mirrored) and developed with the figure develop ⓑ at noon
  4. light: config.LIGHT_SCENES now (night fixes) vs the PR #45 values (LIGHT_SCENES_V1), on the idle pose
  5. review sheets (+ the walk GIFs); raw turntables and the parts check last (they reset Blender)

    tools/art/.venv/bin/python tools/art/character_b2.py                 # everything (≈ 7 min on 4 CPU cores)
    tools/art/.venv/bin/python tools/art/character_b2.py --review-only   # sheets only, from the last full run
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import pickle
import shutil
import sys
import tempfile
import time

import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
from mathutils import Matrix, Quaternion, Vector  # noqa: E402

import character_b as chb  # noqa: E402
import ingest_tex  # noqa: E402
from bake import COLOUR_MARGIN, _develop_passes, _to_u8, asset_points  # noqa: E402
from studio import config, motion, partmap  # noqa: E402
from studio.assets import critter  # noqa: E402
from studio.blender_studio import Studio  # noqa: E402
from studio.compose import Scene, SpriteBank, dirt_ground, finish  # noqa: E402
from studio.develop import develop_shadow, smoothstep  # noqa: E402
from studio.figure import develop_figure  # noqa: E402
from studio.geo import Builder, rot_z  # noqa: E402
from studio.oblique import frame_from_points, project, shadow_points  # noqa: E402

IMG3D = os.path.join(HERE, 'assets_in', 'img3d')
OUT = os.path.join(HERE, 'build', 'character-b2')
BANK = os.path.join(OUT, 'bank')
REVIEW = os.path.join(HERE, 'review', 'character-b2')
GLB = {
    'apose': 'otter_tripo_h35_apose.glb',          # Tripo Pro, private multiview (A-pose photos)
    'rig': 'otter_tripo_h35_apose_swagger.glb',    # same surface + auto-rig + swagger clip
    'parts': 'otter_tripo_h35_apose_parts.glb',    # same surface cut into 18 untextured parts
    'multi': 'otter_tripo_h35_multiview.glb',      # 1st experiment's model (comparison)
}
NAMES = {'apose': 'otterTripoApose', 'multi': 'otterTripoMulti', 'rig': 'otterTripoRig'}
B = 'mixamorig:'
FOOT_BONES = tuple(B + n for n in ('LeftFoot', 'LeftToeBase', 'LeftToe_End', 'RightFoot', 'RightToeBase',
                                   'RightToe_End'))
#: Keyframes per waddle cycle (the 8- and 4-frame samples land on keys).
WADDLE_KEYS = 16
#: Walk samples: 8 for the preview GIF; the game's 4 frames are every other one (phases 0, 1/4, 1/2, 3/4).
WALK_PREVIEW_FRAMES = 8
WALK_GAME_FRAMES = 4
#: Tail check of the waddle (review only): the model turned to show its back to the game camera.
TAIL_CHECK_YAW_DEG = 180.0
#: The PR #45 night / rim scenes as they were (the "before" column of night_fix.webp; config now holds the fix).
LIGHT_SCENES_V1 = {
    'nightLamp': {
        'ambient': (0.13, 0.17, 0.32), 'groundAmbient': (0.10, 0.14, 0.27), 'rim': (0.30, 0.42, 0.72),
        'catch': (1.0, 0.82, 0.60),
        'lights': [
            {'kind': 'sun', 'azimuth': 22.0, 'elevation': 56.0, 'colour': (0.08, 0.10, 0.19),
             'spec': (0.30, 0.38, 0.60), 'ground': (0.06, 0.08, 0.14)},
            {'kind': 'point', 'pos': (-0.85, -0.30, 0.50), 'refTiles': 0.85, 'radius': 0.04,
             'colour': (1.05, 0.66, 0.34), 'spec': (1.0, 0.76, 0.46), 'ground': (1.0, 0.62, 0.30)},
        ],
    },
    'rimOnly': {
        'ambient': (0.11, 0.11, 0.16), 'groundAmbient': (0.04, 0.04, 0.06), 'rim': (0.95, 1.35, 2.1),
        'catch': (0.60, 0.80, 1.0),
        'lights': [
            {'kind': 'sun', 'azimuth': 140.0, 'elevation': 18.0, 'colour': (0.70, 0.88, 1.20),
             'spec': (0.75, 0.88, 1.0), 'ground': (0.05, 0.06, 0.09)},
            {'kind': 'sun', 'azimuth': 40.0, 'elevation': 18.0, 'colour': (0.70, 0.88, 1.20),
             'spec': (0.75, 0.88, 1.0), 'ground': (0.05, 0.06, 0.09)},
        ],
    },
}
log = chb.log


# ---------------------------------------------------------------------------------------------------------------
# 2. rig preparation (own Blender session; saved to a .blend the studio session loads)
# ---------------------------------------------------------------------------------------------------------------


def world_co(obj) -> np.ndarray:
    me = obj.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    M = np.array(obj.matrix_world)
    return co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]


def evaluated_co(obj) -> np.ndarray:
    dg = bpy.context.evaluated_depsgraph_get()
    eo = obj.evaluated_get(dg)
    me = eo.to_mesh()
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    eo.to_mesh_clear()
    M = np.array(obj.matrix_world)
    return co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]


def dominant_groups(obj) -> list[str | None]:
    names = {g.index: g.name for g in obj.vertex_groups}
    out = []
    for v in obj.data.vertices:
        best = max(v.groups, key=lambda g: g.weight, default=None)
        out.append(names[best.group] if best is not None and best.weight > 0 else None)
    return out


def tail_chain(co: np.ndarray, cfg: dict) -> np.ndarray:
    """Tail centre line from slices along +y (behind the body) -> bones + 1 points, root inset into the body."""
    sel = (co[:, 1] > cfg['startY']) & (co[:, 2] < cfg['maxZ'])
    t = co[sel]
    ys = np.arange(cfg['startY'], t[:, 1].max(), cfg['sliceStep'])
    cen = []
    for y0 in ys:
        s = t[(t[:, 1] >= y0) & (t[:, 1] < y0 + cfg['sliceStep'])]
        if len(s) >= 8:
            cen.append([(s[:, 0].min() + s[:, 0].max()) / 2, y0 + cfg['sliceStep'] / 2,
                        (s[:, 2].min() + s[:, 2].max()) / 2])
    cen = np.array(cen)
    tip = t[np.argmax(t[:, 1])]
    root = np.array([cen[0, 0], cfg['startY'] - cfg['rootInset'], cen[0, 2] + 0.01])
    path = np.vstack([root, cen, [cen[-1, 0], tip[1] - cfg['tipInset'], cen[-1, 2]]])
    seg = np.linalg.norm(np.diff(path, axis=0), axis=1)
    arc = np.r_[0.0, np.cumsum(seg)]
    target = np.linspace(0.0, arc[-1], cfg['bones'] + 1)
    return np.column_stack([np.interp(target, arc, path[:, k]) for k in range(3)])


def segment_distance(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ab = b - a
    t = np.clip(((p - a) @ ab) / max(float(ab @ ab), 1e-12), 0.0, 1.0)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)


def add_tail(arm, mesh_obj, cfg: dict) -> dict:
    """3 tail bones under Hips + their weights in the tail region (bone heat; distance fall-off if heat fails)."""
    co = world_co(mesh_obj)
    chain = tail_chain(co, cfg)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.data.edit_bones
    parent = eb[B + 'Hips']
    names = []
    for i in range(cfg['bones']):
        b = eb.new(f'tail{i}')
        b.head = Vector(chain[i])
        b.tail = Vector(chain[i + 1])
        b.roll = 0.0
        b.parent = parent
        b.use_connect = i > 0
        parent = b
        names.append(b.name)
    bpy.ops.object.mode_set(mode='OBJECT')

    # bone heat on a copy: temp armature with the tail and its neighbours only, so the tail competes with the body
    tmp_arm = arm.copy()
    tmp_arm.data = arm.data.copy()
    tmp_arm.animation_data_clear()
    bpy.context.scene.collection.objects.link(tmp_arm)
    keep = {B + 'Hips', B + 'Spine', B + 'LeftUpLeg', B + 'RightUpLeg', *names}
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = tmp_arm
    bpy.ops.object.mode_set(mode='EDIT')
    for b in list(tmp_arm.data.edit_bones):
        if b.name not in keep:
            tmp_arm.data.edit_bones.remove(b)
    bpy.ops.object.mode_set(mode='OBJECT')
    dup = mesh_obj.copy()
    dup.data = mesh_obj.data.copy()
    dup.parent = None
    dup.matrix_world = mesh_obj.matrix_world.copy()
    dup.modifiers.clear()
    dup.vertex_groups.clear()
    bpy.context.scene.collection.objects.link(dup)
    # bone heat needs a closed surface: Tripo meshes are not watertight, so heat runs on a voxel-remeshed proxy and
    # the weights come back by inverse-distance from the proxy's nearest vertices
    rm = dup.modifiers.new('proxy', 'REMESH')
    rm.mode = 'VOXEL'
    rm.voxel_size = cfg['proxyVoxel']
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = dup
    dup.select_set(True)
    bpy.ops.object.modifier_apply(modifier=rm.name)
    bpy.ops.object.select_all(action='DESELECT')
    dup.select_set(True)
    tmp_arm.select_set(True)
    bpy.context.view_layer.objects.active = tmp_arm
    method = 'boneHeat'
    try:
        bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    except RuntimeError:
        method = 'distance'
    pco = world_co(dup)
    pw = np.zeros((len(pco), cfg['bones']))
    gidx = {g.name: g.index for g in dup.vertex_groups}
    for v in dup.data.vertices:
        for g in v.groups:
            for k, nm in enumerate(names):
                if gidx.get(nm) == g.group:
                    pw[v.index, k] = g.weight
    dist, near = cKDTree(pco).query(co, k=4)
    iw = 1.0 / np.maximum(dist, 1e-6)
    wt = np.einsum('nk,nkb->nb', iw, pw[near]) / iw.sum(1, keepdims=True)
    region = smoothstep(cfg['startY'] - cfg['blend'], cfg['startY'] + cfg['blend'] / 2, co[:, 1]) * (
        co[:, 2] < cfg['maxZ'])
    heat_share = float(wt[region > 0.99].sum(1).mean())
    if method == 'boneHeat' and heat_share < 0.5:
        method = 'distance'  # heat found no solution for the tail: fall back to a smooth distance fall-off
    if method == 'distance':
        d = np.stack([segment_distance(co, chain[k], chain[k + 1]) for k in range(cfg['bones'])], 1)
        w = np.exp(-(d / 0.04) ** 2)
        wt = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
    for o in (dup, tmp_arm):
        data = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if isinstance(data, bpy.types.Mesh):
            bpy.data.meshes.remove(data)
        else:
            bpy.data.armatures.remove(data)

    share = wt * region[:, None]
    T = share.sum(1)
    groups = [mesh_obj.vertex_groups.new(name=nm) for nm in names]
    idx = np.nonzero(T > 1e-4)[0]
    me = mesh_obj.data
    for i in idx:
        v = me.vertices[i]
        keepf = 1.0 - float(T[i])
        for g in v.groups:
            g.weight *= keepf
        for k, grp in enumerate(groups):
            if share[i, k] > 1e-4:
                grp.add([int(i)], float(share[i, k]), 'REPLACE')
    return {'tailWeights': method, 'tailHeatShare': round(heat_share, 3), 'tailVerts': int((region > 0.5).sum()),
            'chain': np.round(chain, 4).tolist()}


def part_labels(mesh_obj, parts_glb: str) -> dict:
    """Face attribute 'part' (= tripo_part index of the nearest part point), majority-smoothed."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=parts_glb)
    new = [o for o in bpy.data.objects if o not in before]
    pts, labs = [], []
    for o in new:
        if o.type != 'MESH':
            continue
        k = int(o.name.rsplit('_', 1)[-1].split('.')[0])
        co = world_co(o)
        fc = np.array([np.mean(co[list(p.vertices)], axis=0) for p in o.data.polygons])
        pts += [co, fc]
        labs += [np.full(len(co), k), np.full(len(fc), k)]
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
    co = world_co(mesh_obj)
    faces = [list(p.vertices) for p in mesh_obj.data.polygons]
    cent = np.array([co[f].mean(0) for f in faces])
    lab, dist = partmap.label_points(cent, np.concatenate(pts), np.concatenate(labs))
    raw = lab.copy()
    lab = partmap.smooth_labels(lab, partmap.face_adjacency(faces), config.PART_SMOOTH_ITER, n_labels=18)
    attr = mesh_obj.data.attributes.new('part', 'FLOAT', 'FACE')
    attr.data.foreach_set('value', lab.astype(np.float32))
    counts = np.bincount(lab, minlength=18)
    return {'partDistMedian': round(float(np.median(dist)), 5), 'partDistP99': round(float(np.percentile(dist, 99)), 5),
            'partSmoothed': int((raw != lab).sum()), 'partFaces': counts.tolist()}


def pose_features(arm) -> np.ndarray:
    return np.concatenate([np.asarray(pb.rotation_quaternion, dtype=np.float64) for pb in arm.pose.bones
                           if not pb.name.startswith('tail')])


def make_in_place(arm, action, report: dict) -> None:
    """Swagger in place: the Hips' straight-line travel removed over the chosen cycle (sway kept)."""
    sc = bpy.context.scene
    arm.animation_data.action = action
    f0, f1 = (int(v) for v in action.frame_range)
    frames = np.arange(f0, f1 + 1)
    hips, lf, rf, feats = [], [], [], []
    for fr in frames:
        sc.frame_set(int(fr))
        P = arm.pose.bones
        hips.append(np.array(arm.matrix_world @ P[B + 'Hips'].head))
        lf.append(np.array(arm.matrix_world @ P[B + 'LeftFoot'].head))
        rf.append(np.array(arm.matrix_world @ P[B + 'RightFoot'].head))
        feats.append(pose_features(arm))
    hips, lf, rf = np.array(hips), np.array(lf), np.array(rf)
    period, cost = motion.gait_period(np.array(feats), 20, 40)
    stride = rf[:, 1] - lf[:, 1]  # forward = -y: left foot forwardness minus right foot forwardness
    t0 = motion.left_contact_frame(stride, period)
    fit = (frames == t0) | (frames == t0 + period)  # line through the cycle's two ends: the loop closes exactly
    rest_xy = np.array(arm.matrix_world @ arm.data.bones[B + 'Hips'].head_local)[:2]
    corr = motion.remove_horizontal_drift(hips, frames.astype(float), rest_xy=rest_xy, fit=fit)
    ml = np.array(arm.data.bones[B + 'Hips'].matrix_local.to_3x3())
    local = np.column_stack([corr, np.zeros(len(corr))]) @ ml  # world delta -> bone rest frame (ml orthonormal)
    for fc in action.fcurves:
        if fc.data_path == f'pose.bones["{B}Hips"].location':
            for kp in fc.keyframe_points:
                i = int(round(kp.co[0])) - f0
                d = float(local[i, fc.array_index])
                kp.co[1] += d
                kp.handle_left[1] += d
                kp.handle_right[1] += d
            fc.update()
    after = []
    for fr in (t0, t0 + period):
        sc.frame_set(int(fr))
        after.append(np.array(arm.matrix_world @ arm.pose.bones[B + 'Hips'].head))
    action.name = 'swaggerInPlace'
    arm['swagger_t0'] = int(t0)
    arm['swagger_period'] = int(period)
    report['swagger'] = {
        'frames': [f0, f1], 'cycleStart': int(t0), 'period': int(period), 'loopPoseCost': round(cost, 5),
        'hipsTravelBefore': round(float(np.linalg.norm(hips[-1, :2] - hips[0, :2])), 4),
        'cycleDriftBefore': round(float(np.linalg.norm(hips[t0 - f0 + period, :2] - hips[t0 - f0, :2])), 4),
        'cycleDriftAfter': round(float(np.linalg.norm(after[1][:2] - after[0][:2])), 5),
    }


def bone_axis_quat(arm, bone: str, axis, deg: float) -> Quaternion:
    """Rotation by `deg` about an ARMATURE-space axis, expressed in the bone's rest frame (pose rotation)."""
    ml = arm.data.bones[bone].matrix_local.to_3x3()
    ax = (ml.inverted() @ Vector(axis)).normalized()
    return Quaternion(ax, math.radians(deg))


def reset_pose(arm) -> None:
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def foot_min_z(mesh_obj, foot_idx: np.ndarray) -> float:
    return float(evaluated_co(mesh_obj)[foot_idx, 2].min())


def apply_waddle(arm, w: dict, hips_z_world: float) -> None:
    P = arm.pose.bones
    X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
    P[B + 'Hips'].rotation_quaternion = bone_axis_quat(arm, B + 'Hips', Y, w['hipsRoll'])
    P[B + 'Spine1'].rotation_quaternion = bone_axis_quat(arm, B + 'Spine1', Y, w['spineRoll'])
    P[B + 'Head'].rotation_quaternion = bone_axis_quat(arm, B + 'Head', Y, w['headRoll'])
    for i, side in enumerate(('Left', 'Right')):
        P[B + side + 'UpLeg'].rotation_quaternion = bone_axis_quat(arm, B + side + 'UpLeg', X, w['thigh'][i])
        P[B + side + 'Leg'].rotation_quaternion = bone_axis_quat(arm, B + side + 'Leg', X, w['knee'][i])
        sgn = 1.0 if side == 'Left' else -1.0
        q = bone_axis_quat(arm, B + side + 'Arm', X, w['armPitch'][i]) @ bone_axis_quat(
            arm, B + side + 'Arm', Y, sgn * w['armAbduct'])
        P[B + side + 'Arm'].rotation_quaternion = q
        P[B + side + 'Shoulder'].rotation_quaternion = bone_axis_quat(arm, B + side + 'Shoulder', Y, w['shoulder'])
    for k, yaw in enumerate(w['tailYaw']):
        q = bone_axis_quat(arm, f'tail{k}', Z, yaw)
        if k == 0:
            q = q @ bone_axis_quat(arm, 'tail0', X, -w['tailLift'])
        P[f'tail{k}'].rotation_quaternion = q
    # Hips location: world (model units) offset -> bone rest frame (the armature object is unscaled here)
    ml = arm.data.bones[B + 'Hips'].matrix_local.to_3x3()
    P[B + 'Hips'].location = ml.inverted() @ Vector((0.0, 0.0, hips_z_world))


def key_waddle(arm, mesh_obj, foot_idx: np.ndarray, tail_idx: np.ndarray, report: dict):
    """Procedural keyframes of the penguin waddle (config.WADDLE): WADDLE_KEYS + 1 keys per cycle (frame = key index).
    Hips height per key = ground contact (lowest foot sole on z = 0, measured on the deformed mesh) + bob."""
    act = bpy.data.actions.new('waddle')
    arm.animation_data.action = act
    tail_min, sway_tail = [], []
    for k in range(WADDLE_KEYS + 1):
        w = motion.waddle_pose(k / WADDLE_KEYS, config.WADDLE)
        reset_pose(arm)
        apply_waddle(arm, w, 0.0)
        bpy.context.view_layer.update()
        z = -foot_min_z(mesh_obj, foot_idx) + w['bob']
        apply_waddle(arm, w, z)
        bpy.context.view_layer.update()
        co = evaluated_co(mesh_obj)
        tail_min.append(float(co[tail_idx, 2].min()))
        hx = float(np.array(arm.matrix_world @ arm.pose.bones[B + 'Head'].head)[0])
        sway_tail.append((hx, float(co[tail_idx[np.argmax(co[tail_idx, 1])], 0])))
        for pb in arm.pose.bones:
            pb.keyframe_insert('rotation_quaternion', frame=k)
        arm.pose.bones[B + 'Hips'].keyframe_insert('location', frame=k)
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'LINEAR'
    report['waddle'] = {'keys': WADDLE_KEYS, 'tailMinZ': round(min(tail_min), 4),
                        'headX_tailTipX': [[round(a, 3), round(b, 3)] for a, b in sway_tail[::4]]}
    return act


def prepare_rig(height: float, report: dict, out_dir: str | None = None) -> str:
    """out_dir: where the rig .blend goes (default OUT; character_b3 builds its rig into its own folder)."""
    import addon_utils
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('io_scene_gltf2', default_set=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(IMG3D, GLB['rig']))
    arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    skinned = [o for o in meshes if any(m.type == 'ARMATURE' for m in o.modifiers)]
    if len(skinned) != 1:
        raise SystemExit(f'expected one skinned mesh, got {[o.name for o in skinned]}')
    mesh_obj = skinned[0]
    stray = [o.name for o in meshes if o is not mesh_obj]
    for o in meshes:
        if o is not mesh_obj:
            bpy.data.objects.remove(o, do_unlink=True)  # Tripo adds an unskinned unit icosphere: not the otter
    swagger = arm.animation_data.action
    arm.animation_data.action = None
    reset_pose(arm)
    bpy.context.view_layer.update()

    # tail bones + weights on the full mesh (decimation below carries the weights along)
    tail_rep = add_tail(arm, mesh_obj, config.TAIL_RIG)
    # decimate like ingest_tex (face-safe floor), first in the stack (before the armature modifier)
    faces_in = len(mesh_obj.data.polygons)
    ratio = ingest_tex.decimate_ratio(faces_in, ingest_tex.FACE_SAFE_MIN_FACES)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = mesh_obj
    mesh_obj.select_set(True)
    if ratio < 1.0:
        mod = mesh_obj.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = ratio
        bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    rep = {'source': GLB['rig'], 'strayMeshes': stray, 'facesIn': faces_in, 'facesOut': len(mesh_obj.data.polygons),
           'bones': len(arm.data.bones)}
    rep.update(part_labels(mesh_obj, os.path.join(IMG3D, GLB['parts'])))
    rep.update(tail_rep)
    groups = dominant_groups(mesh_obj)
    co_rest = world_co(mesh_obj)
    foot_idx = np.array([i for i, g in enumerate(groups) if g in FOOT_BONES])
    tail_idx = np.array([i for i, g in enumerate(groups) if g and g.startswith('tail')])
    make_in_place(arm, swagger, rep)
    arm.animation_data.action = None
    waddle = key_waddle(arm, mesh_obj, foot_idx, tail_idx, rep)
    arm.animation_data.action = None
    reset_pose(arm)

    # normalise on the armature object (skin + clips keep their own units): feet foot point -> origin, top -> height
    foot = ingest_tex.foot_point(co_rest, 'feet')
    s = height / float(co_rest[:, 2].max() - co_rest[:, 2].min())
    arm.matrix_world = Matrix.Translation(Vector(-foot * s)) @ Matrix.Scale(s, 4)
    rep.update({'scale': round(s, 6), 'footSource': np.round(foot, 4).tolist()})
    mesh_obj.name = NAMES['rig']
    arm.name = NAMES['rig'] + 'Rig'
    arm['foot_idx'] = foot_idx.tolist()
    for im in bpy.data.images:
        if im.size[0] and im.packed_file is None:
            im.pack()
    swagger.use_fake_user = True
    waddle.use_fake_user = True
    out = out_dir or OUT
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, NAMES['rig'] + '.blend')
    bpy.data.libraries.write(path, {arm, mesh_obj, swagger, waddle}, fake_user=True, compress=True)
    report['rig'] = rep
    return path


# ---------------------------------------------------------------------------------------------------------------
# 3. studio
# ---------------------------------------------------------------------------------------------------------------


class Rig:
    """The rigged otter in the studio scene (not in the asset collection: shots use frozen copies)."""

    def __init__(self, st: Studio, path: str) -> None:
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            dst.objects = list(src.objects)
            dst.actions = list(src.actions)
        self.st = st
        self.arm = next(o for o in dst.objects if o.type == 'ARMATURE')
        self.mesh = next(o for o in dst.objects if o.type == 'MESH')
        for o in (self.arm, self.mesh):
            st.scene.collection.objects.link(o)
            o.hide_render = True
        self.actions = {a.name: a for a in dst.actions}
        self.foot_idx = np.array(self.arm['foot_idx'], dtype=np.int64)
        self.mat, self.median = chb.textured_material(st, self.mesh, config.FIGURE_DEVELOP)
        self.mesh.data.materials.clear()
        self.mesh.data.materials.append(self.mat)
        self.targets: dict = {}
        if self.arm.animation_data is None:
            self.arm.animation_data_create()
        reset_pose(self.arm)
        self.arm.data.pose_position = 'POSE'
        bpy.context.view_layer.update()
        self.rest_co = evaluated_co(self.mesh)

    def bone_world(self, name: str, tail: bool = False) -> np.ndarray:
        pb = self.arm.pose.bones[name]
        return np.array(self.arm.matrix_world @ (pb.tail if tail else pb.head))

    def clear(self) -> None:
        self.arm.animation_data.action = None
        for pb in self.arm.pose.bones:
            for c in list(pb.constraints):
                pb.constraints.remove(c)
        reset_pose(self.arm)

    def at(self, action: str, t: float) -> None:
        self.clear()
        self.arm.animation_data.action = self.actions[action]
        f = math.floor(t)
        self.st.scene.frame_set(int(f), subframe=float(t - f))

    def empty(self, name: str, pos) -> bpy.types.Object:
        e = self.targets.get(name)
        if e is None:
            e = bpy.data.objects.new(name, None)
            self.st.scene.collection.objects.link(e)
            self.targets[name] = e
        e.location = Vector(pos)
        return e

    def frozen(self, ground: bool = False) -> tuple[bpy.types.Mesh, dict]:
        """The current pose as a static mesh in model space (tiles; foot point at the origin, unturned).
        ground=True drops / lifts it so the lowest foot sole touches z = 0 (baked clips: in-place swagger)."""
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(self.mesh.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        me.transform(self.mesh.matrix_world)
        dz = 0.0
        if ground:
            co = np.empty(len(me.vertices) * 3)
            me.vertices.foreach_get('co', co)
            dz = -float(co.reshape(-1, 3)[self.foot_idx, 2].min())
            me.transform(Matrix.Translation((0.0, 0.0, dz)))
        info = {'head': self.bone_world(B + 'HeadTop_End') + np.array([0, 0, dz]), 'dz': dz}
        return me, info


def pose_idle(rig: Rig) -> None:
    cfg = config.POSES_B2['idle']
    rig.clear()
    a = rig.arm
    P = a.pose.bones
    for side, sgn in (('Left', 1.0), ('Right', -1.0)):
        q = bone_axis_quat(a, B + side + 'Arm', (1, 0, 0), -cfg['armForwardDeg']) @ bone_axis_quat(
            a, B + side + 'Arm', (0, 1, 0), sgn * cfg['armDownDeg'])
        P[B + side + 'Arm'].rotation_quaternion = q
        P[B + side + 'ForeArm'].rotation_quaternion = bone_axis_quat(a, B + side + 'ForeArm', (1, 0, 0),
                                                                     -cfg['elbowDeg'])


def gun_points(st: Studio) -> dict:
    """The otterA carbine's grip / muzzle points (weapon-local units) — a dry build, removed again."""
    st.clear()
    rear, front, muzzle = critter._weapon(Builder(st, Matrix.Identity(4)), st, 'carbine')
    st.clear()
    return {'rear': np.array(rear), 'front': np.array(front), 'muzzle': np.array(muzzle)}


class _RoughGunMats:
    """The carbine's studio materials with the 'mask' AOV at roughness 1 (no figure gloss / eye sparkle on it)."""

    def __init__(self, st: Studio) -> None:
        self.st = st

    def pmat(self, token: str, k: float = 1.0, **kw):
        return self.st.pmat(token, k, mask=(0.0, 1.0, 0.0), **kw)


def pose_aim(rig: Rig, gun: dict, side: int, recoil: bool) -> tuple[Matrix, dict]:
    """
    Aim: both upper arms raised forward (Shoulder bones still), elbows slightly bent, the otterA carbine held in the
    RIGHT hand — attached to the posed RightHand bone (rear grip at the hand, barrel level, turned gunYawDeg toward the
    outside of the facing). Recoil frame: the body leans back and the arms climb, the gun follows the hand.
    The arms are too short (~0.15 tile) for a two-hand grip in front of the chest: the left hand is raised forward
    beside the gun, not on it (IK onto the front grip pulled the arms through the body).
    Returns (gun matrix in model space, info).
    """
    cfg = config.POSES_B2['aim']
    rig.clear()
    a = rig.arm
    P = a.pose.bones
    X, Z = (1, 0, 0), (0, 0, 1)
    tw = -cfg['spineTwistDeg'] / 2
    for b in ('Spine1', 'Spine2'):
        P[B + b].rotation_quaternion = bone_axis_quat(a, B + b, Z, tw)
    P[B + 'Head'].rotation_quaternion = bone_axis_quat(a, B + 'Head', Z, -2 * tw)  # the face stays on the target
    if recoil:
        P[B + 'Spine'].rotation_quaternion = bone_axis_quat(a, B + 'Spine', X, cfg['recoilLeanDeg'])
    climb = cfg['recoilClimbDeg'] if recoil else 0.0
    for hand, sgn, fwd in (('Right', -1.0, cfg['armForwardDeg']), ('Left', 1.0, cfg['leftForwardDeg'])):
        q = bone_axis_quat(a, B + hand + 'Arm', Z, sgn * cfg['armInDeg']) @ bone_axis_quat(
            a, B + hand + 'Arm', X, -(fwd + climb))
        P[B + hand + 'Arm'].rotation_quaternion = q
        P[B + hand + 'ForeArm'].rotation_quaternion = bone_axis_quat(a, B + hand + 'ForeArm', X, -cfg['elbowDeg'])
    bpy.context.view_layer.update()
    H = rig.arm.matrix_world @ P[B + 'RightHand'].matrix
    if not recoil:
        # attach on the steady frame: rear grip at the hand (a little below the wrist), barrel level and turned
        S = config.UNIT_SCALE
        yaw = math.radians(cfg['gunYawDeg'] * side)
        d = (math.sin(yaw), -math.cos(yaw))
        grip = np.array(H.translation) + np.array(cfg['gripOffset'])
        G = (Matrix.Translation(Vector(grip)) @ Matrix.Rotation(math.atan2(d[1], d[0]), 4, 'Z')
             @ Matrix.Scale(S, 4) @ Matrix.Translation(Vector(-gun['rear'])))
        rig.gun_offset = H.inverted() @ G
    Gh = H @ rig.gun_offset
    lh = np.array(rig.arm.matrix_world @ P[B + 'LeftHand'].head)
    front = np.array(Gh @ Vector(gun['front']))
    return Gh, {'muzzle': np.array(Gh @ Vector(gun['muzzle'])),
                'leftHandToFrontGrip': round(float(np.linalg.norm(lh - front)), 3)}


def place_frozen(st: Studio, me, yaw_deg: float, gun_matrix: Matrix | None = None) -> None:
    st.clear()
    obj = bpy.data.objects.new('unitB2', me)
    st.collection.objects.link(obj)
    obj.matrix_world = rot_z(yaw_deg)
    if gun_matrix is not None:
        critter._weapon(Builder(st, rot_z(yaw_deg) @ gun_matrix), _RoughGunMats(st), 'carbine')


def shoot(st: Studio) -> dict:
    """chb.shoot_unit for whatever is in the asset collection (colour + gloss passes, ground shadow)."""
    cam = config.UNIT_PORTRAIT_ELEVATION_DEG
    theta = float(config.ANGLES[0])
    own_pts = asset_points(st)
    frame = frame_from_points('ortho', cam, own_pts, config.PPT, COLOUR_MARGIN['unit'])
    st.set_theta(cam)
    passes, setup = st.render('ortho', frame, config.SS)
    passes['GlossDir'] = chb.load_gloss(st)
    st.set_theta(theta)
    dev = _develop_passes(passes, setup, frame)
    ao = config.AO_DISTANCE * 1.15
    ground = [(x + dx, y + dy, 0.0) for (x, y, _z) in own_pts for dx in (-ao, ao) for dy in (-ao, ao)]
    sframe = frame_from_points('oblique', theta, own_pts + shadow_points(own_pts, config.TO_SUN) + ground,
                               config.PPT, 0.02)
    spasses, ssetup = st.render('oblique', sframe, config.SS, shadow=True)
    shadow = develop_shadow(_develop_passes(spasses, ssetup, sframe))
    return {'dev': dev, 'frame': frame, 'shadow': shadow, 'sframe': sframe}


def socket_px(frame, p_world) -> list[float]:
    cam = config.UNIT_PORTRAIT_ELEVATION_DEG
    u, v = project('ortho', cam, float(p_world[0]), float(p_world[1]), float(p_world[2]))
    return [round((u - frame.u0) * frame.ppt, 2), round((frame.v1 - v) * frame.ppt, 2)]


def noon_develop(dev: dict, median: float) -> dict:
    noon = config.LIGHT_SCENES['noon']
    return develop_figure(dev, chb.noon_lights(dev), ambient=noon['ambient'], rim_colour=noon['rim'],
                          catch_colour=noon['catch'], rough_median=median)


def shoot_frozen(st: Studio, meta: dict, sids: list[str], me, info: dict, side: int, yaw_deg: float, median: float,
                 gun: Matrix | None = None, muzzle=None) -> dict:
    """Photograph a frozen pose (+ carbine), develop ⓑ at noon, write it under every id in `sids`."""
    place_frozen(st, me, yaw_deg * side, gun)
    shot = shoot(st)
    res = noon_develop(shot['dev'], median)
    Rz = np.array(rot_z(yaw_deg * side))[:3, :3]
    sockets = {'foot': socket_px(shot['frame'], (0.0, 0.0, 0.0)), 'head': socket_px(shot['frame'], Rz @ info['head'])}
    if muzzle is not None:
        sockets['muzzle'] = socket_px(shot['frame'], Rz @ muzzle)
    for sid in sids:
        chb.write_sprite(meta, sid, res['rgba'], shot['frame'], shot['shadow'], shot['sframe'],
                         {'sockets': sockets}, bank_dir=BANK)
    shot['rgba'] = res['rgba']
    return shot


def stretch_report(rig: Rig, me) -> dict:
    """How much the skin between arm and body stretches: area ratio (posed / rest) of faces that mix arm and
    spine/shoulder weights (the armpit / side). p99 and max."""
    if not hasattr(rig, '_side_faces'):
        names = {g.index: g.name for g in rig.mesh.vertex_groups}
        arm_v = np.zeros(len(rig.mesh.data.vertices), bool)
        body_v = np.zeros_like(arm_v)
        for v in rig.mesh.data.vertices:
            for g in v.groups:
                n = names[g.group]
                if g.weight > 0.15 and ('Arm' in n and 'Fore' not in n):
                    arm_v[v.index] = True
                if g.weight > 0.15 and ('Spine' in n or 'Shoulder' in n):
                    body_v[v.index] = True
        tri = []
        for p in rig.mesh.data.polygons:
            vs = list(p.vertices)
            if arm_v[vs].any() and body_v[vs].any():
                tri.append(vs[:3])
        rig._side_faces = np.array(tri)
    t = rig._side_faces

    def area(co):
        return 0.5 * np.linalg.norm(np.cross(co[t[:, 1]] - co[t[:, 0]], co[t[:, 2]] - co[t[:, 0]]), axis=1)

    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    r = area(co.reshape(-1, 3)) / np.maximum(area(rig.rest_co), 1e-12)
    return {'p99': round(float(np.percentile(r, 99)), 3), 'max': round(float(r.max()), 3), 'faces': int(len(t))}


# ---------------------------------------------------------------------------------------------------------------
# colour variants
# ---------------------------------------------------------------------------------------------------------------


def base_image(mat):
    """The base-colour image of a studio textured material (the texture node feeding the diffuse colour)."""
    diff = next(n for n in mat.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfDiffuse')
    return diff.inputs['Color'].links[0].from_node.image


def region_luminance(rig: Rig) -> dict[str, float]:
    """Mean base-texture luminance of each part group (texels sampled at the face corners' UVs)."""
    img = base_image(rig.mat)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    me = rig.mesh.data
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    part = np.empty(len(me.polygons), dtype=np.float32)
    me.attributes['part'].data.foreach_get('value', part)
    loop_face = np.repeat(np.arange(len(me.polygons)), [p.loop_total for p in me.polygons])
    xi = np.clip((uv[:, 0] * w).astype(int), 0, w - 1)
    yi = np.clip((uv[:, 1] * h).astype(int), 0, h - 1)
    rgb = px[yi, xi, :3]
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
    out = {}
    for g, idx in config.PART_GROUPS.items():
        m = np.isin(np.rint(part[loop_face]).astype(int), idx)
        out[g] = round(float(lum[m].mean()), 4) if m.any() else 0.0
    return out


def recolour_material(base, rules: list[tuple[tuple[int, ...], tuple, float]], name: str):
    """Copy of the studio material: inside each rule's parts the base texture becomes target x lum / ref_lum
    (partmap.colorize). Parts come from the face attribute 'part'; the texture / UVs / rm / normal are untouched."""
    mat = base.copy()
    mat.name = name
    nt = mat.node_tree
    diff = next(n for n in nt.nodes if n.bl_idname == 'ShaderNodeBsdfDiffuse')
    src = diff.inputs['Color'].links[0].from_socket
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_type = 'GEOMETRY'
    attr.attribute_name = 'part'
    lum = nt.nodes.new('ShaderNodeVectorMath')
    lum.operation = 'DOT_PRODUCT'
    lum.inputs[1].default_value = (0.2126, 0.7152, 0.0722)
    nt.links.new(src, lum.inputs[0])
    cur = src
    for parts, target, ref in rules:
        fac = None
        for p in parts:
            cmp_ = nt.nodes.new('ShaderNodeMath')
            cmp_.operation = 'COMPARE'
            cmp_.inputs[1].default_value = float(p)
            cmp_.inputs[2].default_value = 0.5
            nt.links.new(attr.outputs['Fac'], cmp_.inputs[0])
            if fac is None:
                fac = cmp_.outputs[0]
            else:
                add = nt.nodes.new('ShaderNodeMath')
                add.operation = 'ADD'
                add.use_clamp = True
                nt.links.new(fac, add.inputs[0])
                nt.links.new(cmp_.outputs[0], add.inputs[1])
                fac = add.outputs[0]
        k = nt.nodes.new('ShaderNodeMath')
        k.operation = 'DIVIDE'
        k.inputs[1].default_value = max(ref, 1e-6)
        nt.links.new(lum.outputs['Value'], k.inputs[0])
        col = nt.nodes.new('ShaderNodeVectorMath')
        col.operation = 'SCALE'
        col.inputs[0].default_value = target
        nt.links.new(k.outputs[0], col.inputs['Scale'])
        sep = nt.nodes.new('ShaderNodeSeparateXYZ')
        comb = nt.nodes.new('ShaderNodeCombineXYZ')
        nt.links.new(col.outputs['Vector'], sep.inputs[0])
        for ax in 'XYZ':
            c = nt.nodes.new('ShaderNodeClamp')
            nt.links.new(sep.outputs[ax], c.inputs['Value'])
            nt.links.new(c.outputs[0], comb.inputs[ax])
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        nt.links.new(fac, mix.inputs['Factor'])
        nt.links.new(cur, mix.inputs['A'])
        nt.links.new(comb.outputs[0], mix.inputs['B'])
        cur = mix.outputs['Result']
    nt.links.new(cur, diff.inputs['Color'])
    return mat


# ---------------------------------------------------------------------------------------------------------------
# 4. light scenes on a frozen pose
# ---------------------------------------------------------------------------------------------------------------


class FrozenModels:
    """chb.shoot_scene's model interface (place / median) for frozen poses."""

    def __init__(self, st: Studio, meshes: dict, median: float) -> None:
        self.st = st
        self.meshes = meshes
        self.median = {k: median for k in meshes}

    def place(self, key: str, side: int) -> None:
        place_frozen(self.st, self.meshes[key], config.UNIT_YAW_DEG * side)


# ---------------------------------------------------------------------------------------------------------------
# studio session: every shot
# ---------------------------------------------------------------------------------------------------------------


def studio_session(tmp: str, blends: dict[str, str], rig_path: str, report: dict) -> dict:
    st = Studio(tmp, float(config.ANGLES[0]))
    chb.enable_gloss_pass(st)
    meta: dict = {}
    out: dict = {'closeups': {}}

    # A. the A-pose model as photographed (static, ingest_tex) next to the 1st multiview model
    models = chb.Models(st, blends)
    report['roughMedian'] = {k: round(v, 4) for k, v in models.median.items()}
    for key, tag in (('multi', 'multiB'), ('apose', 'aposeB')):
        for side, s in chb.SIDES.items():
            shot = chb.shoot_unit(st, models, key, s)
            res = noon_develop(shot['dev'], models.median[key])
            chb.write_sprite(meta, f'unit/{tag}/idle0_{side}', res['rgba'], shot['frame'], shot['shadow'],
                             shot['sframe'], bank_dir=BANK)
    log('A: static models shot')

    rig = Rig(st, rig_path)
    report['roughMedian']['rig'] = round(rig.median, 4)
    gun = gun_points(st)
    stretch: dict = {}

    # C. still poses
    pose_idle(rig)
    me_idle, info_idle = rig.frozen()
    stretch['idle'] = stretch_report(rig, me_idle)
    for side, s in chb.SIDES.items():
        shot = shoot_frozen(st, meta, [f'unit/rig/idle0_{side}'], me_idle, info_idle, s, config.UNIT_YAW_DEG,
                            rig.median)
    aim_rep = {}
    for side, s in chb.SIDES.items():
        for k, recoil in enumerate((False, True)):
            G, ainfo = pose_aim(rig, gun, s, recoil)
            me, info = rig.frozen()
            stretch[f'aim{k}_{side}'] = stretch_report(rig, me)
            shot = shoot_frozen(st, meta, [f'unit/rig/aim{k}_{side}'], me, info, s, config.UNIT_AIM_YAW_DEG,
                                rig.median, gun=G, muzzle=ainfo['muzzle'])
            aim_rep[f'aim{k}_{side}'] = {'leftHandToFrontGrip': ainfo['leftHandToFrontGrip']}
            if k == 0 and side == 'r':
                out['closeups']['aim'] = close_develop(shot, rig.median)
            bpy.data.meshes.remove(me)
    report['aim'] = aim_rep
    log('C: idle + aim shot')

    # B. walks: 8 phases each (game = phases 0, 2, 4, 6)
    t_sw = motion.cycle_times(float(rig.arm['swagger_t0']), float(rig.arm['swagger_period']), WALK_PREVIEW_FRAMES)
    for variant in ('swagger', 'waddle'):
        worst = (-1.0, None)
        for k in range(WALK_PREVIEW_FRAMES):
            if variant == 'swagger':
                rig.at('swaggerInPlace', t_sw[k])
                me, info = rig.frozen(ground=True)
            else:
                rig.at('waddle', k * WADDLE_KEYS / WALK_PREVIEW_FRAMES)
                me, info = rig.frozen()
            stretch[f'{variant}{k}'] = stretch_report(rig, me)
            for side, s in chb.SIDES.items():
                sids = [f'unit/{variant}/walk8f{k}_{side}']
                if k % (WALK_PREVIEW_FRAMES // WALK_GAME_FRAMES) == 0:
                    sids.append(f'unit/{variant}/walk{k // (WALK_PREVIEW_FRAMES // WALK_GAME_FRAMES)}_{side}')
                shot = shoot_frozen(st, meta, sids, me, info, s, config.UNIT_YAW_DEG, rig.median)
                if side == 'r' and stretch[f'{variant}{k}']['p99'] > worst[0]:
                    worst = (stretch[f'{variant}{k}']['p99'], close_develop(shot, rig.median), k)
            if variant == 'waddle' and k % (WALK_PREVIEW_FRAMES // WALK_GAME_FRAMES) == 0:
                # tail check (not a game frame): the same pose with its back to the camera, the tail in front
                place_frozen(st, me, TAIL_CHECK_YAW_DEG)
                out.setdefault('tailBack', []).append(close_develop(shoot(st), rig.median))
            bpy.data.meshes.remove(me)
        out['closeups'][variant] = worst[1:]
        log('B: walk', variant)
    report['stretch'] = stretch

    # D. colour variants (idle pose, facing right)
    lum = region_luminance(rig)
    report['regionLuminance'] = lum
    for hk, _hl, hcol in config.COLOR_VARIANTS['helmet']:
        for sk, _sl, scol in config.COLOR_VARIANTS['scarf']:
            mat = recolour_material(rig.mat, [(config.PART_GROUPS['scarf'], scol, lum['scarf']),
                                              (config.PART_GROUPS['helmet'], hcol, lum['helmet'])], f'var_{hk}_{sk}')
            me_idle.materials.clear()
            me_idle.materials.append(mat)
            shot = shoot_frozen(st, meta, [f'unit/var_{hk}_{sk}/idle0_r'], me_idle, info_idle, 1,
                                config.UNIT_YAW_DEG, rig.median)
            if (hk, sk) in (('sand', 'blue'), ('slate', 'yellow')):
                out['closeups'][f'var_{hk}_{sk}'] = close_develop(shot, rig.median)
    me_idle.materials.clear()
    me_idle.materials.append(rig.mat)
    log('D: colour variants shot')

    # E. night readability: PR #45 scenes vs config now, on the idle pose
    fm = FrozenModels(st, {'idle': me_idle}, rig.median)
    panels = {}
    for name in ('noon', 'nightLamp', 'rimOnly'):
        now = config.LIGHT_SCENES[name]
        before = LIGHT_SCENES_V1.get(name, now)
        shot = chb.shoot_scene(st, fm, 'idle', now)
        panels[(name, 'after')] = chb.light_panels(shot, now)
        if before is now:
            panels[(name, 'before')] = panels[(name, 'after')]
        else:  # shoot_scene develops with the scene's own ambient / fill / figure: the 'before' needs its own shot
            panels[(name, 'before')] = chb.light_panels(chb.shoot_scene(st, fm, 'idle', before), before)
            if before != now and np.array_equal(panels[(name, 'before')][0], panels[(name, 'after')][0]):
                raise RuntimeError(f'{name}: the night fix changed the scene but not the picture')
    out['panels'] = panels
    log('E: light scenes shot')
    with open(os.path.join(BANK, 'sprites.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
    return out


def close_develop(shot: dict, median: float) -> np.ndarray:
    """The same shot developed at develop resolution (2 x master = a 2x close-up, not game size)."""
    return develop_figure(shot['dev'], chb.noon_lights(shot['dev']), ambient=config.LIGHT_SCENES['noon']['ambient'],
                          rim_colour=config.LIGHT_SCENES['noon']['rim'], catch_colour=config.LIGHT_SCENES['noon']['catch'],
                          rough_median=median, downsample=False)['rgba']


# ---------------------------------------------------------------------------------------------------------------
# parts check renders (own Blender session)
# ---------------------------------------------------------------------------------------------------------------

PARTS_PX = 360
HELMET_PARTS = tuple(config.PART_GROUPS['helmet'] + config.PART_GROUPS['goggles'] + config.PART_GROUPS['strap'])


def part_colour(i: int) -> tuple[float, float, float]:
    import colorsys
    return colorsys.hsv_to_rgb((i * 0.618) % 1.0, 0.70, 0.92)


def simple_scene() -> tuple:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 32
    sc.cycles.seed = config.SEED
    sc.cycles.use_denoising = False
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x = sc.render.resolution_y = PARTS_PX
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.8, 0.8, 0.8, 1.0)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
    sun = bpy.data.objects.new('key', bpy.data.lights.new('key', 'SUN'))
    sun.data.energy = 2.4
    sc.collection.objects.link(sun)
    sun.rotation_euler = Vector(chb.sun_vector(-120.0, 50.0)).to_track_quat('Z', 'Y').to_euler()
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    sc.collection.objects.link(cam)
    sc.camera = cam
    return sc, cam


def view(sc, cam, tmp: str, name: str, yaw: float, elev: float, centre, scale: float) -> np.ndarray:
    a, e = math.radians(yaw), math.radians(elev)
    d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    cam.location = Vector(centre) + d * 6.0
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam.data.ortho_scale = scale
    p = os.path.join(tmp, name + '.png')
    sc.render.filepath = p
    bpy.ops.render.render(write_still=True)
    return np.asarray(Image.open(p).convert('RGB'))


def parts_check_renders(rig_path: str) -> dict:
    import addon_utils
    out: dict = {}
    with tempfile.TemporaryDirectory(prefix='chb2_parts_') as tmp:
        sc, cam = simple_scene()
        addon_utils.enable('io_scene_gltf2', default_set=True)
        bpy.ops.import_scene.gltf(filepath=os.path.join(IMG3D, GLB['parts']))
        parts = [o for o in sc.objects if o.type == 'MESH']
        for o in parts:
            i = int(o.name.rsplit('_', 1)[-1].split('.')[0])
            m = bpy.data.materials.new(f'p{i}')
            m.use_nodes = True
            m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*part_colour(i), 1.0)
            o.data.materials.clear()
            o.data.materials.append(m)
            o['part'] = i
        out['all'] = [view(sc, cam, tmp, 'all_front', 0, 10, (0, 0, 0.5), 1.12),
                      view(sc, cam, tmp, 'all_tq', 38, 24, (0, 0, 0.5), 1.12)]
        for o in parts:
            o.hide_render = o['part'] in HELMET_PARTS
        out['noHelmet'] = [view(sc, cam, tmp, 'nh_front_top', 15, 48, (0, -0.05, 0.55), 1.0),
                           view(sc, cam, tmp, 'nh_back_top', 200, 55, (0, -0.05, 0.55), 1.0),
                           view(sc, cam, tmp, 'nh_side', 90, 28, (0, -0.05, 0.55), 1.0)]
        # the label map on the textured rig mesh (rest pose): texture mixed with the label colour
        for o in list(sc.objects):
            if o.type == 'MESH':
                bpy.data.objects.remove(o, do_unlink=True)
        with bpy.data.libraries.load(rig_path, link=False) as (src, dst):
            dst.objects = list(src.objects)
        for o in dst.objects:
            sc.collection.objects.link(o)
        arm = next(o for o in dst.objects if o.type == 'ARMATURE')
        mesh = next(o for o in dst.objects if o.type == 'MESH')
        arm.data.pose_position = 'REST'
        src_mat = mesh.data.materials[0]
        img = next(n.image for n in src_mat.node_tree.nodes if n.bl_idname == 'ShaderNodeTexImage'
                   and n.image and n.image.name.endswith('basecolor'))
        m = bpy.data.materials.new('labelOverlay')
        m.use_nodes = True
        nt = m.node_tree
        bsdf = nt.nodes['Principled BSDF']
        bsdf.inputs['Roughness'].default_value = 0.8
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        attr = nt.nodes.new('ShaderNodeAttribute')
        attr.attribute_name = 'part'
        mul = nt.nodes.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = 0.618
        fr = nt.nodes.new('ShaderNodeMath')
        fr.operation = 'FRACT'
        hsv = nt.nodes.new('ShaderNodeCombineColor')
        hsv.mode = 'HSV'
        hsv.inputs[1].default_value = 0.70
        hsv.inputs[2].default_value = 0.92
        nt.links.new(attr.outputs['Fac'], mul.inputs[0])
        nt.links.new(mul.outputs[0], fr.inputs[0])
        nt.links.new(fr.outputs[0], hsv.inputs[0])
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.inputs['Factor'].default_value = 0.6
        nt.links.new(tex.outputs['Color'], mix.inputs['A'])
        nt.links.new(hsv.outputs['Color'], mix.inputs['B'])
        nt.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
        mesh.data.materials.clear()
        mesh.data.materials.append(m)
        top = float(world_co(mesh)[:, 2].max())
        c = (0, 0, top / 2)
        out['labels'] = [view(sc, cam, tmp, 'lab_front', 0, 10, c, top * 1.12),
                         view(sc, cam, tmp, 'lab_tq', 38, 24, c, top * 1.12),
                         view(sc, cam, tmp, 'lab_back', 180, 18, c, top * 1.12)]
    return out


# ---------------------------------------------------------------------------------------------------------------
# 5. review sheets
# ---------------------------------------------------------------------------------------------------------------

BG, INK, INK2, INK3 = chb.BG, chb.INK, chb.INK2, chb.INK3
font, badge, tag = chb.font, chb.badge, chb.tag
SOCKET_COLOURS = {'foot': (90, 220, 120), 'head': (90, 170, 255), 'muzzle': (255, 80, 70)}
#: Single-otter window (tiles: u0, v1, width, height) for frame strips.
SOLO_WIN = (-0.78, 1.38, 1.56, 1.62)


def panel(bank: SpriteBank, items: list[tuple[str, float, float]], zoom: int, win) -> tuple[Image.Image, Scene]:
    """Game-size composite (DPR 2) of sprites on the dirt ground at noon, display outline at `zoom`."""
    u0, v1, w, h = win
    sc = Scene(bank, float(config.ANGLES[0]), u0, v1, w, h)
    sc.ground = dirt_ground(sc.h, sc.w, sc.ppt, seed=4)
    for sid, x, y in items:
        sc.add(sid, x, y, layer=1)
    sc.splat_shadows()
    canvas = sc.shade_ground()
    sc.draw_items(canvas, outline_px=config.UNIT_OUTLINE_CSS_PX * sc.ppt / zoom)
    im = Image.fromarray(_to_u8(finish(canvas, sc.fx, sc.ppt)), 'RGB')
    s = zoom * chb.DPR / sc.ppt
    if abs(s - 1) > 1e-6:
        im = im.resize((int(round(im.width * s)), int(round(im.height * s))), Image.BOX)
    return im, sc


def pair(bank: SpriteBank, prefix: str, action: str, zoom: int) -> Image.Image:
    return panel(bank, [(f'{prefix}/{action}_r', -0.68, 0.0), (f'{prefix}/{action}_l', 0.68, 0.0)], zoom,
                 chb.ZOOMS[zoom]['win'])[0]


def solo(bank: SpriteBank, sid: str, zoom: int, sockets: bool = False) -> Image.Image:
    im, sc = panel(bank, [(sid, 0.0, 0.0)], zoom, SOLO_WIN)
    if sockets:
        m = bank.meta[sid]
        ax, ay = m['color']['anchor']
        fx, fy = sc.to_px(0.0, 0.0)
        s = zoom * chb.DPR / sc.ppt
        d = ImageDraw.Draw(im)
        for name, (px, py) in m['sockets'].items():
            x, y = (fx + px - ax) * s, (fy + py - ay) * s
            r = max(3, int(zoom / 12))
            d.ellipse((x - r, y - r, x + r, y + r), outline=(0, 0, 0), fill=SOCKET_COLOURS[name], width=1)
    return im


def rgba_on_bg(rgba: np.ndarray, bg=(46, 40, 36)) -> Image.Image:
    a = rgba[..., 3:]
    rgb = rgba[..., :3] * a + np.asarray(bg, dtype=np.float32) / 255.0 * (1 - a)
    return Image.fromarray(_to_u8(rgb), 'RGB')


def header(d: ImageDraw.ImageDraw, margin: int, title: str, checks: list[str], sub: str = '') -> int:
    d.text((margin, 14), title, font=font(28), fill=INK)
    y = 54
    if sub:
        d.text((margin, y), sub, font=font(15), fill=INK2)
        y += 26
    d.text((margin, y), '눈으로 확인할 것', font=font(17), fill=(255, 214, 160))
    y += 26
    for i, c in enumerate(checks):
        d.text((margin + 8, y), f'{i + 1}. {c}', font=font(15), fill=INK2)
        y += 22
    return y + 12


def sheet(W: int, H: int) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new('RGB', (W, H), BG)
    return im, ImageDraw.Draw(im, 'RGBA')


def hstack(ims: list[Image.Image], gap: int = 8, bg=BG) -> Image.Image:
    W = sum(i.width for i in ims) + gap * (len(ims) - 1)
    H = max(i.height for i in ims)
    out = Image.new('RGB', (W, H), bg)
    x = 0
    for i in ims:
        out.paste(i, (x, 0))
        x += i.width + gap
    return out


def save_webp(im: Image.Image, path: str) -> str:
    im.save(path, 'WEBP', quality=88, method=6)
    return path


def review_apose(bank: SpriteBank, turn: dict, path: str) -> str:
    cells = [chb.cell(bank, 'unit/multiB'), chb.cell(bank, 'unit/aposeB')]
    margin, gap, label_h = 22, 18, 66
    cw, ch = cells[0].size
    tsz = (cw - 2 * 6) // 3
    trows = []
    for key in ('multi', 'apose'):
        ims = [Image.fromarray(turn[key][i]).resize((tsz, tsz), Image.LANCZOS) for i in (0, 3, 1)]
        trows.append(hstack(ims, 6))
    W = margin * 2 + cw * 2 + gap
    checks = ['② A-포즈 모형은 팔과 옆구리 사이에 틈이 보이나요? (① 1차 모형은 팔이 붙어 있음)',
              '얼굴 · 눈 반짝임 · 헬멧 광택이 1차 모형만큼 살아 있나요?',
              '줌 10(멀리)에서는 두 모형이 같은 캐릭터로 보이나요?',
              '아래 줄: 현상 없이 찍은 모형 원본(정면 · 비스듬히 · 옆)에서 겨드랑이 틈을 확인하세요.']
    head_h = 54 + 26 + 26 + 22 * len(checks) + 12
    H = head_h + label_h + ch + gap + 40 + trows[0].height + margin
    im, d = sheet(W, H)
    y = header(d, margin, 'A-포즈 수달 비교 — 1차 모형 vs 팔 벌린 모형', checks,
               '게임 크기 · 흙바닥 · 낮 · 피규어 현상 ⓑ · 줌 64 / 32 / 10')
    titles = (('①', '1차 · 사진 4장 모형 (팔 붙음)', 'otter_tripo_h35_multiview.glb'),
              ('②', '2차 · A-포즈 모형 (팔 벌림)', 'otter_tripo_h35_apose.glb · 같은 사진관 · 같은 현상'))
    for i, (n, t, sub) in enumerate(titles):
        x = margin + i * (cw + gap)
        badge(d, x, y, n, t, 34, sub)
        im.paste(cells[i], (x, y + label_h))
    y += label_h + ch + gap
    for i, key in enumerate(('multi', 'apose')):
        x = margin + i * (cw + gap)
        d.text((x, y + 8), f'{"①②"[i]} 모형 원본 — 정면 · 비스듬히 · 옆', font=font(17), fill=(255, 236, 210))
        im.paste(trows[i], (x, y + 40))
    return save_webp(im, path)


def walk_strip(bank: SpriteBank, variant: str, side: str, zoom: int, frames: int, key: str = 'walk') -> Image.Image:
    return hstack([solo(bank, f'unit/{variant}/{key}{k}_{side}', zoom) for k in range(frames)], 4)


def review_walk(bank: SpriteBank, closeups: dict, report: dict, path: str, shots_tail=None) -> str:
    margin, gap = 22, 14
    rows = []
    for variant, n, title, sub in (
            ('swagger', '(a)', 'Tripo "으스대며 걷기" → 제자리로 바꿈',
             f'Hips 앞으로 미끄러짐 제거 · 한 주기 {report["rig"]["swagger"]["period"]}프레임에서 4장'),
            ('waddle', '(b)', '직접 만든 펭귄식 뒤뚱 걸음',
             '뒤뚱(좌우 기울기) · 통통(위아래) · 종종(짧은 보폭) · 팔 파닥 · 꼬리 살랑 · 머리 반대 기울임')):
        r64 = hstack([walk_strip(bank, variant, 'r', 64, WALK_GAME_FRAMES),
                      walk_strip(bank, variant, 'l', 64, WALK_GAME_FRAMES)], 18)
        r32 = hstack([walk_strip(bank, variant, 'r', 32, WALK_GAME_FRAMES),
                      walk_strip(bank, variant, 'l', 32, WALK_GAME_FRAMES)], 18)
        cu = closeups[variant]
        close = rgba_on_bg(cu[0])
        close = close.resize((int(close.width * 0.8), int(close.height * 0.8)), Image.LANCZOS)
        rows.append((variant, n, title, sub, r64, r32, close, cu[1]))
    tails = [rgba_on_bg(t) for t in shots_tail] if shots_tail else []
    tails = [t.resize((int(t.width * 0.62), int(t.height * 0.62)), Image.LANCZOS) for t in tails]
    tail_strip = hstack(tails, 8) if tails else None
    W = margin * 2 + max(r[4].width + gap + r[6].width for r in rows)
    checks = ['게임은 4장을 0.11초씩 돌립니다 — 움직이는 비교는 walk_preview.gif. 어느 쪽이 "귀여운 수달 걸음"인가요?',
              '어깨가 위로 튀어나와 보이지 않나요? (Tripo 걷기의 문제점, (b)는 어깨 뼈 고정)',
              '(b) 꼬리가 몸이 기우는 반대쪽으로 살랑이나요? (게임 각도에선 꼬리가 몸 뒤에 숨음 → 맨 아래 "꼬리 확인" 줄)',
              '팔을 흔들 때 옆구리가 늘어나거나 찢어지지 않나요? (오른쪽 2배 확대 = 가장 많이 벌어진 장면)']
    head_h = 54 + 26 + 22 * len(checks) + 12
    row_h = [66 + 24 + r[4].height + 30 + r[5].height + gap for r in rows]
    tail_h = (66 + tail_strip.height + gap) if tail_strip else 0
    H = head_h + sum(max(h, 66 + r[6].height + 30) for h, r in zip(row_h, rows)) + tail_h + margin
    im, d = sheet(W, H)
    y = header(d, margin, '걷기 비교 — (a) Tripo 걷기(제자리) vs (b) 펭귄식 뒤뚱 걸음 · 게임 4장 × 왼쪽/오른쪽', checks)
    for (variant, n, title, sub, r64, r32, close, kf), h in zip(rows, row_h):
        badge(d, margin, y, n, title, 34, sub)
        yy = y + 66
        d.text((margin, yy), '줌 64 · 오른쪽 보기 1~4장   |   왼쪽 보기 1~4장', font=font(14), fill=INK3)
        im.paste(r64, (margin, yy + 22))
        yy += 22 + r64.height + 8
        d.text((margin, yy), '줌 32 (휴대폰 기본)', font=font(14), fill=INK3)
        im.paste(r32, (margin, yy + 22))
        x = margin + r64.width + gap
        st_ = report['stretch'][f'{variant}{kf}']
        d.multiline_text((x, y + 66 - 18), f'2배 확대 · {kf + 1}/8 장면\n옆구리 면적 최대 {st_["p99"]:.2f}배 (p99)',
                         font=font(14), fill=INK3, spacing=2)
        im.paste(close, (x, y + 66 + 22))
        y += max(h, 66 + close.height + 30)
    if tail_strip:
        badge(d, margin, y, '※', '(b) 꼬리 확인 — 같은 4장을 뒤에서 본 모습 (게임에는 없는 각도, 확인용 · 2배 확대)', 34,
              '몸(엉덩이)이 기우는 쪽과 꼬리 끝이 반대쪽으로 가야 함 · 2장과 4장에서 좌우가 바뀜(가장 많이 기운 장면)')
        im.paste(tail_strip, (margin, y + 66))
    return save_webp(im, path)


def gif_frames(bank: SpriteBank, frames: int, key: str) -> list[Image.Image]:
    out = []
    for k in range(frames):
        cols = []
        for variant, label in (('swagger', '(a) Tripo 걷기 → 제자리'), ('waddle', '(b) 펭귄식 뒤뚱 걸음')):
            p64 = panel(bank, [(f'unit/{variant}/{key}{k}_r', -0.68, 0.0), (f'unit/{variant}/{key}{k}_l', 0.68, 0.0)],
                        64, chb.ZOOMS[64]['win'])[0]
            p32 = panel(bank, [(f'unit/{variant}/{key}{k}_r', -0.68, 0.0), (f'unit/{variant}/{key}{k}_l', 0.68, 0.0)],
                        32, chb.ZOOMS[32]['win'])[0]
            tag(p64, '줌 64', 13)
            tag(p32, '줌 32', 13)
            col = Image.new('RGB', (p64.width, 34 + p64.height + 6 + p32.height), BG)
            dd = ImageDraw.Draw(col)
            dd.text((4, 6), label, font=font(20), fill=INK)
            col.paste(p64, (0, 34))
            col.paste(p32, ((p64.width - p32.width) // 2, 34 + p64.height + 6))
            cols.append(col)
        fr = hstack(cols, 16)
        canvas = Image.new('RGB', (fr.width + 24, fr.height + 52), BG)
        dd = ImageDraw.Draw(canvas)
        dd.text((12, 8), f'걷기 비교 (움직임) — {frames}장 반복 · 프레임 {k + 1}/{frames}', font=font(18), fill=INK2)
        canvas.paste(fr, (12, 40))
        out.append(canvas)
    return out


def save_gif(frames: list[Image.Image], path: str, ms: int) -> str:
    mosaic = hstack(frames, 0)
    pal = mosaic.quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]
    q[0].save(path, save_all=True, append_images=q[1:], duration=ms, loop=0, optimize=False, disposal=1)
    return path


def review_poses(bank: SpriteBank, closeups: dict, report: dict, path: str) -> str:
    sids = [f'unit/rig/{a}_{s}' for a in ('idle0', 'aim0', 'aim1') for s in ('r', 'l')]
    names = ['대기 · 오른쪽', '대기 · 왼쪽', '조준 · 오른쪽', '조준 · 왼쪽', '반동 · 오른쪽', '반동 · 왼쪽']
    r64 = [solo(bank, s, 64, sockets=True) for s in sids]
    r32 = [solo(bank, s, 32, sockets=True) for s in sids]
    close = rgba_on_bg(closeups['aim'])
    margin, gap = 22, 10
    W = margin * 2 + max(sum(i.width for i in r64) + gap * 5, close.width + 420)
    checks = ['대기: 팔이 자연스럽게 내려왔나요? 옆구리에 붙거나 파고들지 않았나요?',
              '조준: 양팔이 앞으로 나오고 오른손이 총을 잡았나요? (총 = 지금 게임 otterA의 소총 모형, 오른손 뼈에 붙임)',
              '점: 초록 = 발(foot) · 파랑 = 머리(head) · 빨강 = 총구(muzzle). 총구 점이 총 끝에 있나요?',
              '왼쪽을 볼 때도 총이 몸에 가려지지 않고 보이나요?']
    head_h = 54 + 26 + 22 * len(checks) + 12
    H = head_h + 30 + r64[0].height + 40 + r32[0].height + 40 + close.height + margin
    im, d = sheet(W, H)
    y = header(d, margin, '자세 — 대기 1장 · 조준 2장(반동 포함) × 왼쪽/오른쪽, 소켓 표시 (게임 크기)', checks)
    x = margin
    for i, p in enumerate(r64):
        d.text((x, y), names[i], font=font(15), fill=INK)
        im.paste(p, (x, y + 24))
        x += p.width + gap
    y += 24 + r64[0].height + 10
    d.text((margin, y), '줌 32', font=font(14), fill=INK3)
    x = margin
    for p in r32:
        im.paste(p, (x, y + 22))
        x += p.width + gap
    y += 22 + r32[0].height + 18
    d.text((margin, y), '2배 확대 · 조준 오른쪽 (오른손과 총 손잡이)', font=font(15), fill=INK)
    im.paste(close, (margin, y + 24))
    tx = margin + close.width + 24
    lines = ['한계: 수달 팔 길이가 약 0.15타일로 짧아 왼손은 총 앞 손잡이에 닿지 않습니다.',
             '(두 손으로 잡게 하면 팔이 몸을 뚫고 옆구리 가죽이 크게 늘어남 → 왼손은 총 옆으로 뻗기만)',
             '왼손 ~ 총 앞 손잡이 거리 (타일, 수달 키 ≈ 1.06타일):']
    for k, v in report['aim'].items():
        lines.append(f'  {k}: {v["leftHandToFrontGrip"]:.3f}')
    lines.append('옆구리 면적 늘어남 (p99, 1.0 = 그대로):')
    for k in ('idle', 'aim0_r', 'aim1_r'):
        lines.append(f'  {k}: {report["stretch"][k]["p99"]:.2f}배')
    for i, t in enumerate(lines):
        d.text((tx, y + 30 + i * 22), t, font=font(14), fill=INK2)
    return save_webp(im, path)


def review_colours(bank: SpriteBank, closeups: dict, path: str) -> str:
    H_ = config.COLOR_VARIANTS['helmet']
    S_ = config.COLOR_VARIANTS['scarf']
    cells = {}
    for hk, _, _ in H_:
        for sk, _, _ in S_:
            sid = f'unit/var_{hk}_{sk}/idle0_r'
            big = solo(bank, sid, 64)
            small = solo(bank, sid, 32)
            cell = Image.new('RGB', (big.width + 4 + small.width, big.height), BG)
            cell.paste(big, (0, 0))
            cell.paste(small, (big.width + 4, big.height - small.height))
            ImageDraw.Draw(cell).text((big.width + 8, 4), '줌 64 | 줌 32', font=font(12), fill=INK3)
            cells[(hk, sk)] = cell
    cw, ch = next(iter(cells.values())).size
    margin, gap, lab_w, lab_h = 22, 12, 130, 46
    closes = [rgba_on_bg(closeups[k]) for k in ('var_sand_blue', 'var_slate_yellow')]
    closes = [c.resize((int(c.width * 0.75), int(c.height * 0.75)), Image.LANCZOS) for c in closes]
    W = max(margin * 2 + lab_w + 3 * cw + 2 * gap, margin * 2 + sum(c.width for c in closes) + 20)
    checks = ['줌 32(각 칸 오른쪽 작은 그림)에서 스카프 색만으로 정착민을 구분할 수 있나요?',
              '헬멧 색으로 편(진영)이 구분되나요? 고글 · 끈 · 얼굴은 그대로인가요?',
              '색이 바뀐 경계(스카프↔털 · 헬멧↔고글/얼굴)가 깔끔한가요? (맨 아래 2배 확대)',
              '원래 무늬(주름 · 광택)는 남아 있나요? (색만 바꾸고 텍스처 원본은 그대로)']
    head_h = 54 + 26 + 26 + 22 * len(checks) + 12
    H = head_h + lab_h + 3 * (ch + gap) + 40 + max(c.height for c in closes) + margin
    im, d = sheet(W, H)
    y = header(d, margin, '색 바꾸기 — 스카프 3색 × 헬멧 3색', checks,
               '스카프 = 정착민 구분 · 헬멧 = 진영 구분 · 부품 지도로 칠함 · 텍스처 원본은 그대로')
    for j, (sk, sl, _) in enumerate(S_):
        d.multiline_text((margin + lab_w + j * (cw + gap), y + 2), '스카프\n' + sl, font=font(15), fill=INK, spacing=2)
    y += lab_h
    for i, (hk, hl, _) in enumerate(H_):
        d.multiline_text((margin, y + ch // 2 - 20), '헬멧\n' + hl.replace(' (', '\n('), font=font(15), fill=INK,
                         spacing=2)
        for j, (sk, _, _) in enumerate(S_):
            im.paste(cells[(hk, sk)], (margin + lab_w + j * (cw + gap), y))
        y += ch + gap
    d.text((margin, y + 8), '2배 확대 — 경계 확인 (왼쪽: 모래색 헬멧 + 파랑 스카프 · 오른쪽: 남회색 헬멧 + 노랑 스카프)',
           font=font(15), fill=INK)
    im.paste(hstack(closes, 20), (margin, y + 36))
    return save_webp(im, path)


def review_parts(imgs: dict, report: dict, path: str) -> str:
    rows = [('모든 부품 (18조각, 부품마다 다른 색)', imgs['all']),
            ('헬멧 · 고글 · 끈을 뺀 모습 — 위에서 · 뒤 위에서 · 옆', imgs['noHelmet']),
            ('색 바꾸기용 부위 지도 — 텍스처 모형 위에 부위 색을 반투명으로 (정면 · 비스듬히 · 뒤)', imgs['labels'])]
    margin, gap = 22, 10
    W = margin * 2 + 3 * PARTS_PX + 2 * gap
    checks = ['둘째 줄: 헬멧을 빼면 머리 위가 그릇처럼 뚫려 있나요? (헬멧 속 머리가 없음 → 벗기기 · 바꿔 끼우기 불가)',
              '얼굴(연두)이 가면처럼 앞면만 있나요?',
              '셋째 줄: 부위 지도가 헬멧 · 스카프 · 털 경계를 잘 따라가나요?']
    rp = report['rig']
    sub = (f'부품-모형 거리 중앙값 {rp["partDistMedian"]:.4f} · p99 {rp["partDistP99"]:.4f} (키 1.0 기준) · '
           f'이웃 다수결로 고친 면 {rp["partSmoothed"]}개 / {rp["facesOut"]}면')
    head_h = 54 + 26 + 26 + 22 * len(checks) + 12
    H = head_h + 3 * (30 + PARTS_PX + gap) + margin
    im, d = sheet(W, H)
    y = header(d, margin, '부품 확인 — Tripo 부분별 생성 18조각 · 헬멧 속 머리 없음 · 색 바꾸기 부위 지도', checks, sub)
    for title, ims in rows:
        d.text((margin, y + 4), title, font=font(16), fill=(255, 236, 210))
        y += 30
        for i, a in enumerate(ims[:3]):
            im.paste(Image.fromarray(a), (margin + i * (PARTS_PX + gap), y))
        y += PARTS_PX + gap
    return save_webp(im, path)


#: Unit crops of the light panels (fractions of the panel: x0, y0, x1, y1): the otter, not the lamp-lit ground.
NIGHT_CLOSE_CROP = (0.36, 0.10, 0.84, 0.64)
NIGHT_GAME_CROP = (0.36, 0.10, 0.84, 0.64)
NIGHT_CLOSE_SCALE = 1.5
NIGHT_PIXEL_MAG = 3


def crop_frac(a: np.ndarray, box) -> Image.Image:
    im = Image.fromarray(_to_u8(a), 'RGB')
    w, h = im.size
    return im.crop((int(w * box[0]), int(h * box[1]), int(w * box[2]), int(h * box[3])))


def night_cell(close: np.ndarray, game: np.ndarray) -> Image.Image:
    """2x close-up crop of the otter | below it: game size (zoom 32, DPR 2) as is + the same pixels x3."""
    c = crop_frac(close, NIGHT_CLOSE_CROP)
    c = c.resize((int(c.width * NIGHT_CLOSE_SCALE), int(c.height * NIGHT_CLOSE_SCALE)), Image.LANCZOS)
    g = crop_frac(game, NIGHT_GAME_CROP)
    gm = g.resize((g.width * NIGHT_PIXEL_MAG, g.height * NIGHT_PIXEL_MAG), Image.NEAREST)
    cell = Image.new('RGB', (c.width, c.height + 8 + 20 + gm.height), BG)
    cell.paste(c, (0, 0))
    d = ImageDraw.Draw(cell)
    y = c.height + 8
    d.text((0, y), '게임 크기(줌 32)  →  같은 그림 3배', font=font(13), fill=INK3)
    cell.paste(g, (0, y + 20 + gm.height - g.height))
    cell.paste(gm, (g.width + 12, y + 20))
    return cell


def review_night(panels: dict, path: str) -> str:
    targets = chb.e7_panels()
    tmap = {'noon': targets[0], 'nightLamp': targets[2], 'rimOnly': targets[3]}
    rows = (('noon', '정오', '보정 대상 아님 — 보정 전/후 픽셀이 같아야 함'),
            ('nightLamp', '밤 + 왼쪽 전등', '보정: 유닛만 받는 카메라 쪽 약한 채움빛(따뜻한 색) · 땅은 그대로'),
            ('rimOnly', '림라이트만', '보정: 뒤쪽 빛을 낮추고 약하게 · 테두리 빛을 강하게 · 앞면은 차가운 약한 채움빛'))
    cells = {k: night_cell(*v) for k, v in panels.items()}
    cw, ch = cells[('noon', 'after')].size
    ths = {k: t.resize((int(t.width * ch / t.height), ch), Image.LANCZOS) for k, t in tmap.items()}
    tw = max(t.width for t in ths.values())
    margin, gap, label_h = 22, 16, 64
    W = margin * 2 + cw * 2 + tw + gap * 2
    checks = ['② 밤 + 전등: 보정 후, 게임 크기(작은 그림)에서 눈 · 코 · 입이 보이나요?',
              '③ 림라이트: 몸 테두리가 E7처럼 빛나고, 헬멧 윗면은 덜 밝나요? 얼굴은 어둠 속에서 읽히나요?',
              '① 정오: 보정 전과 후가 똑같나요? (제목 옆 숫자 = 다른 픽셀 수, 0이어야 함)']
    head_h = 54 + 26 + 26 + 22 * len(checks) + 12
    H = head_h + 34 + 3 * (label_h + ch + gap) + margin
    im, d = sheet(W, H)
    y = header(d, margin, '밤 가독성 보정 — 보정 전 / 보정 후 / 목표 E7', checks,
               'A-포즈 수달 · 대기 자세 · 위 = 2배 확대(얼굴 부분), 아래 = 게임 크기 그대로와 그 픽셀 3배')
    for j, t in enumerate(('보정 전 (1차 설정)', '보정 후 (이번 설정)', '목표 E7')):
        d.text((margin + j * (cw + gap), y + 6), t, font=font(18), fill=INK)
    y += 34
    for n, (name, title, sub) in enumerate(rows):
        b = np.asarray(panels[(name, 'before')][0])
        a = np.asarray(panels[(name, 'after')][0])
        bg_, ag_ = np.asarray(panels[(name, 'before')][1]), np.asarray(panels[(name, 'after')][1])
        diff = int((np.abs(b - a).max(-1) > 0).sum() + (np.abs(bg_ - ag_).max(-1) > 0).sum())
        badge(d, margin, y, '①②③'[n], title + (f'  · 다른 픽셀 {diff}개' if name == 'noon' else ''), 30, sub)
        y += label_h
        im.paste(cells[(name, 'before')], (margin, y))
        im.paste(cells[(name, 'after')], (margin + cw + gap, y))
        im.paste(ths[name], (margin + 2 * (cw + gap), y))
        y += ch + gap
    return save_webp(im, path)


# ---------------------------------------------------------------------------------------------------------------


def digest(paths: list[str]) -> dict[str, str]:
    return {os.path.relpath(p, HERE): hashlib.sha256(open(p, 'rb').read()).hexdigest()[:16] for p in sorted(paths)}


def shoot_all() -> tuple[dict, dict, dict, dict]:
    """Every Blender session: intake, rig, studio shots (sprites into a fresh bank), turntable, parts check."""
    shutil.rmtree(os.path.join(BANK, 'sprites'), ignore_errors=True)  # no stale sprites from an older run
    os.makedirs(BANK, exist_ok=True)
    report: dict = {}
    height = chb.otter_a_height()
    report['otterAHeightTiles'] = round(height, 4)
    blends = {}
    for key in ('multi', 'apose'):
        rep = ingest_tex.ingest_textured(os.path.join(IMG3D, GLB[key]), NAMES[key], height, out_dir=OUT)
        report[f'ingest_{key}'] = {k: rep[k] for k in ('source', 'facesIn', 'facesOut', 'extentTiles',
                                                       'bboxFootOffsetTiles')}
        blends[key] = rep['path']
    log('ingested', {k: report[f'ingest_{k}']['extentTiles'] for k in blends})
    rig_path = prepare_rig(height, report)
    log('rig ready', json.dumps({k: v for k, v in report['rig'].items() if k not in ('partFaces', 'chain')}))
    with tempfile.TemporaryDirectory(prefix='chb2_') as tmp:
        shots = studio_session(tmp, blends, rig_path, report)
    turn = chb.turntable(blends)
    parts_imgs = parts_check_renders(rig_path)
    return report, shots, turn, parts_imgs


def main(argv: list[str]) -> int:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--review-only', action='store_true',
                    help='rebuild only the review sheets from the last full run (build/character-b2/review_inputs.pkl)')
    a = ap.parse_args(argv)
    t0 = time.time()
    if config.LIGHT_SCENES['noon'] != chb_noon_v1():
        raise SystemExit('LIGHT_SCENES["noon"] changed: the noon look must stay pixel-identical (night fixes only)')
    os.makedirs(REVIEW, exist_ok=True)
    inputs = os.path.join(OUT, 'review_inputs.pkl')
    if a.review_only:
        with open(inputs, 'rb') as f:
            report, shots, turn, parts_imgs = pickle.load(f)
    else:
        report, shots, turn, parts_imgs = shoot_all()
        with open(inputs, 'wb') as f:
            pickle.dump((report, shots, turn, parts_imgs), f, protocol=pickle.HIGHEST_PROTOCOL)
    bank = SpriteBank(BANK)
    paths = [
        review_apose(bank, turn, os.path.join(REVIEW, 'apose_compare.webp')),
        review_walk(bank, shots['closeups'], report, os.path.join(REVIEW, 'walk_compare.webp'),
                    shots.get('tailBack')),
        save_gif(gif_frames(bank, WALK_GAME_FRAMES, 'walk'), os.path.join(REVIEW, 'walk_preview.gif'), 110),
        save_gif(gif_frames(bank, WALK_PREVIEW_FRAMES, 'walk8f'), os.path.join(REVIEW, 'walk_preview8.gif'), 60),
        review_poses(bank, shots['closeups'], report, os.path.join(REVIEW, 'poses.webp')),
        review_colours(bank, shots['closeups'], os.path.join(REVIEW, 'color_variants.webp')),
        review_parts(parts_imgs, report, os.path.join(REVIEW, 'parts_check.webp')),
        review_night(shots['panels'], os.path.join(REVIEW, 'night_fix.webp')),
    ]
    sprite_files = [os.path.join(dp, f) for dp, _, fs in os.walk(os.path.join(BANK, 'sprites')) for f in fs]
    report['digest'] = digest(paths + sprite_files + [os.path.join(BANK, 'sprites.json')])
    report['seconds'] = round(time.time() - t0, 1)
    with open(os.path.join(OUT, 'report.json'), 'w') as f:
        json.dump(report, f, indent=1, default=float, sort_keys=True)
    for p in paths:
        log('wrote', p, os.path.getsize(p) // 1024, 'KiB')
    return 0


def chb_noon_v1() -> dict:
    """The PR #45 noon scene (must equal config.LIGHT_SCENES['noon'])."""
    return {
        'ambient': (0.62, 0.61, 0.73), 'groundAmbient': (0.61, 0.53, 0.59), 'rim': (1.0, 0.95, 0.86),
        'catch': (1.0, 1.0, 1.0),
        'lights': [
            {'kind': 'sun', 'azimuth': 22.0, 'elevation': 56.0, 'colour': (0.44, 0.40, 0.22),
             'spec': (1.0, 0.97, 0.90), 'ground': (0.39, 0.47, 0.41)},
        ],
    }


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
