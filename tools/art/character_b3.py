"""
Path B, 3rd EXPERIMENT (길 B (실험 단계)): two gaits + the shouldered aim with recoil, on the A-pose Tripo otter.
  - run (A' = 뛰기): the in-place Tripo swagger of the 2nd experiment, arms rebuilt (elbows bent 70~90°, swinging
    against the legs, close to the body, shoulders nearly still), more forward lean and bounce, the tail swinging
  - walk (B = 걷기): the 2nd experiment's penguin waddle, unchanged (config.WADDLE)
  - stride per cycle of both gaits (how far one 4-picture cycle carries the body if the planted foot never slides)
  - the Tripo rifle (rifle_tripo_h35.glb) through the texture-keeping intake, reduced to a game-size face count
  - shouldered aim (aim0) + recoil (aim1) + a recovery frame (reference only): both hands on the rifle (cartoon arm
    stretch), helmet / ear bones for the recoil bounce
Nothing here touches the game (src/, public/, pack.py, manifest60.ts, atlas): sprites go to build/character-b3/
(gitignored; the game-format set in build/character-b3/game_set/), review sheets to review/character-b3/.

    tools/art/.venv/bin/python tools/art/character_b3.py                 # everything (≈ 6 min on 4 CPU cores)
    tools/art/.venv/bin/python tools/art/character_b3.py --review-only   # sheets only, from the last full run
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

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
from mathutils import Matrix, Quaternion, Vector  # noqa: E402

import character_b as chb  # noqa: E402
import character_b2 as chb2  # noqa: E402
import ingest_tex  # noqa: E402
from bake import _to_u8  # noqa: E402
from studio import config, motion  # noqa: E402
from studio.blender_studio import Studio  # noqa: E402
from studio.compose import SpriteBank  # noqa: E402
from studio.develop import smoothstep  # noqa: E402
from studio.geo import rot_z  # noqa: E402

IMG3D = os.path.join(HERE, 'assets_in', 'img3d')
BIBLE = os.path.join(HERE, 'assets_in', 'gemini', 'otter_bible')
OUT = os.path.join(HERE, 'build', 'character-b3')
BANK = os.path.join(OUT, 'bank')
GAME = os.path.join(OUT, 'game_set')
REVIEW = os.path.join(HERE, 'review', 'character-b3')
B = chb2.B
RIG_NAME = chb2.NAMES['rig']
RIFLE_NAME = 'rifleTripo'
SIDES = chb.SIDES
#: Pictures per gait cycle: the game's 4 (phases 0, 1/4, 1/2, 3/4) and the 8-picture samples they are taken from.
GAME_FRAMES = 4
PREVIEW_FRAMES = 8
#: Samples per cycle for the stride measurement (mesh only, no render).
STRIDE_SAMPLES = 32
#: Bones whose own scale must not follow the parent's (the arm stretch scales Arm and ForeArm along their length).
NO_INHERIT_SCALE = ('ForeArm', 'Hand')
#: Run grounding: phase step that tells the planted foot (moving back), toe clearance of the swing foot (tiles) and
#: the toe-lift search (degrees). Tripo's swagger dips the swing toes ~0.09 below the floor.
RUN_PLANT_DT = 1.0 / 64.0
RUN_TOE_CLEAR = 0.004
RUN_TOE_STEP_DEG = 2.0
RUN_TOE_MAX_DEG = 60.0
log = chb.log
X, Y, Z = (1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0)


# ---------------------------------------------------------------------------------------------------------------
# 1. rig (the 2nd experiment's rig + helmet / ear bones) and the rifle intake
# ---------------------------------------------------------------------------------------------------------------


def vertex_share(n_verts: int, faces: list[list[int]], face_in: np.ndarray) -> np.ndarray:
    """Per vertex: the share (0..1) of its faces that are in the selection `face_in` (soft part borders)."""
    hit = np.zeros(n_verts)
    cnt = np.zeros(n_verts)
    for f, sel in zip(faces, face_in):
        for v in f:
            cnt[v] += 1.0
            if sel:
                hit[v] += 1.0
    return hit / np.maximum(cnt, 1.0)


def add_head_bones(arm, mesh_obj, cfg: dict) -> dict:
    """Bones 'helmet', 'earL', 'earR' under Head; their weights = the share of a vertex's faces in those parts (the
    part label map of the 2nd experiment), taken out of the vertex's other weights."""
    me = mesh_obj.data
    part = np.empty(len(me.polygons), dtype=np.float32)
    me.attributes['part'].data.foreach_get('value', part)
    part = np.rint(part).astype(int)
    faces = [list(p.vertices) for p in me.polygons]
    co = chb2.world_co(mesh_obj)
    Minv = np.array(arm.matrix_world.inverted())
    groups = {'helmet': np.isin(part, cfg['helmet'])}
    for k in cfg['ears']:
        sel = part == k
        cx = float(np.mean([co[f].mean(0)[0] for f, s in zip(faces, sel) if s]))
        groups['earL' if cx > 0 else 'earR'] = sel
    shares, pivots = {}, {}
    for name, sel in groups.items():
        w = vertex_share(len(co), faces, sel)
        pts = co[w > 0.99]
        shares[name] = w
        if name == 'helmet':  # pivot: the back of the helmet rim -> a pitch back lifts the brim
            pivots[name] = (np.array([pts[:, 0].mean(), pts[:, 1].max(), pts[:, 2].min()]),
                            np.array([0.0, 0.0, 0.06]))
        else:  # pivot: the ear's base (the point nearest the head's centre line), pointing to the ear's centre
            base = pts[np.argmin(np.abs(pts[:, 0]))]
            pivots[name] = (base, pts.mean(0) - base)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.data.edit_bones
    for name, (head, vec) in pivots.items():
        b = eb.new(name)
        b.head = Vector((Minv[:3, :3] @ head + Minv[:3, 3]))
        b.tail = Vector((Minv[:3, :3] @ (head + vec) + Minv[:3, 3]))
        b.roll = 0.0
        b.parent = eb[B + 'Head']
        b.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for name, w in shares.items():
        grp = mesh_obj.vertex_groups.new(name=name)
        for i in np.nonzero(w > 1e-4)[0]:
            v = me.vertices[int(i)]
            keep = 1.0 - float(w[i])
            for g in v.groups:
                g.weight *= keep
            grp.add([int(i)], float(w[i]), 'REPLACE')
    return {k: {'verts': int((w > 0.5).sum()), 'pivot': np.round(pivots[k][0], 4).tolist()} for k, w in shares.items()}


def seg_dist(p: np.ndarray, a, b) -> np.ndarray:
    """Distance of each point to the segment a-b."""
    a = np.asarray(a, dtype=np.float64)
    ab = np.asarray(b, dtype=np.float64) - a
    t = np.clip(((p - a) @ ab) / max(float(ab @ ab), 1e-12), 0.0, 1.0)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)


def mark_side_faces(mesh_obj) -> int:
    """Face attribute 'sideFace' = the faces chb2.stretch_report measures (arm + body weights), taken from the
    weights BEFORE tidy_weights: the 3rd experiment measures the same skin as the 2nd."""
    names = {g.index: g.name for g in mesh_obj.vertex_groups}
    n = len(mesh_obj.data.vertices)
    arm_v = np.zeros(n, bool)
    body_v = np.zeros(n, bool)
    for v in mesh_obj.data.vertices:
        for g in v.groups:
            nm = names[g.group]
            if g.weight > 0.15 and ('Arm' in nm and 'Fore' not in nm):
                arm_v[v.index] = True
            if g.weight > 0.15 and ('Spine' in nm or 'Shoulder' in nm):
                body_v[v.index] = True
    flag = np.array([int(arm_v[list(p.vertices)].any() and body_v[list(p.vertices)].any())
                     for p in mesh_obj.data.polygons], dtype=np.int32)
    attr = mesh_obj.data.attributes.new('sideFace', 'INT', 'FACE')
    attr.data.foreach_set('value', flag)
    return int(flag.sum())


def tidy_weights(arm, mesh_obj, cfg: dict) -> dict:
    """Fade the weights of the bones in cfg['bones'] (both sides, in that order) on skin far from the bone: Tripo's
    auto weights let the upper arm / shoulder pull skin at the back of the waist (0.1 ~ 0.3 tiles away), which tears
    when the arm swings. weight *= 1 - smoothstep(keep, fade, distance to the bone); what is taken goes to the bone's
    parent (Arm -> Shoulder -> Spine2: far skin follows the next bone up the chain)."""
    co = chb2.world_co(mesh_obj)
    M = arm.matrix_world
    vg = mesh_obj.vertex_groups
    moved = {}
    for side in ('Left', 'Right'):
        for n in cfg['bones']:
            name = B + side + n
            bone = arm.data.bones[name]
            keep = 1.0 - smoothstep(cfg['keepDist'], cfg['fadeDist'],
                                    seg_dist(co, M @ bone.head_local, M @ bone.tail_local))
            gi, parent = vg[name].index, vg[bone.parent.name]
            total = 0.0
            for i in np.nonzero(keep < 1.0)[0]:
                v = mesh_obj.data.vertices[int(i)]
                for g in v.groups:
                    if g.group == gi and g.weight > 0.0:
                        take = g.weight * (1.0 - float(keep[i]))
                        g.weight -= take
                        parent.add([int(i)], take, 'ADD')
                        total += take
            moved[name] = round(total, 2)
    return moved


def prepare_rig(height: float, report: dict) -> str:
    """The 2nd experiment's rig (chb2.prepare_rig: tail bones, in-place swagger, waddle) + the head bones + the
    tidied arm / shoulder weights (the 2nd experiment's measured skin kept as face attribute 'sideFace')."""
    chb2.prepare_rig(height, report, out_dir=OUT)
    arm = bpy.data.objects[RIG_NAME + 'Rig']
    mesh_obj = bpy.data.objects[RIG_NAME]
    report['headBones'] = add_head_bones(arm, mesh_obj, config.HEAD_BONES)
    report['sideFaces'] = mark_side_faces(mesh_obj)
    report['tidyWeights'] = tidy_weights(arm, mesh_obj, config.WEIGHT_TIDY)
    path = os.path.join(OUT, RIG_NAME + 'B3.blend')
    acts = {bpy.data.actions['swaggerInPlace'], bpy.data.actions['waddle']}
    bpy.data.libraries.write(path, {arm, mesh_obj, *acts}, fake_user=True, compress=True)
    return path


def rifle_scale(src_extent, otter_height: float, cfg: dict) -> float:
    """Rifle scale (tiles per glb unit) so length x height matches the sheet's (geometric mean of both ratios): the
    Tripo rifle is stubbier than the sheet's drawing, so matching only the length would make it too tall."""
    length = float(max(src_extent[0], src_extent[1]))
    tall = float(src_extent[2])
    want = otter_height * math.sqrt(cfg['sheetLengthRatio'] * cfg['sheetHeightRatio'])
    return want / math.sqrt(length * tall)


def ingest_rifle(otter_height: float, faces: int, report: dict | None = None, name: str = RIFLE_NAME) -> dict:
    """Texture-keeping intake of the Tripo rifle at the sheet's size, decimated to `faces` (no face-safe floor: the
    rifle's texture is a plain dark metal, measured in rifle_check)."""
    cfg = config.RIFLE
    glb = os.path.join(IMG3D, cfg['glb'])
    probe = ingest_tex.ingest_textured(glb, name, 1.0, mode='bbox', max_faces=10 ** 9, out_dir=OUT)
    ext = probe['sourceExtent']
    s = rifle_scale(ext, otter_height, cfg)
    rep = ingest_tex.ingest_textured(glb, name, float(ext[2]) * s, mode='bbox', max_faces=faces, out_dir=OUT,
                                     floor=faces)
    rep['tilesPerUnit'] = round(s, 6)
    rep['lengthTiles'] = round(float(max(ext[0], ext[1])) * s, 4)
    rep['heightTiles'] = round(float(ext[2]) * s, 4)
    if report is not None:
        report.setdefault('rifle', {})[str(faces)] = {k: rep[k] for k in (
            'facesIn', 'facesOut', 'decimateRatio', 'tilesPerUnit', 'lengthTiles', 'heightTiles', 'extentTiles')}
    return rep


def rifle_point(rep: dict, src) -> np.ndarray:
    """A glb-space point of the rifle in the ingested mesh's space (tiles; foot point = the bbox bottom centre)."""
    return (np.asarray(src, dtype=np.float64) - np.asarray(rep['footSource'])) * rep['scale']


# ---------------------------------------------------------------------------------------------------------------
# 2. the rig in the studio
# ---------------------------------------------------------------------------------------------------------------


class Rig(chb2.Rig):
    """chb2.Rig + per-foot vertex sets (stride), arm stretch bones that keep their own scale, the head bones."""

    def __init__(self, st: Studio, path: str) -> None:
        super().__init__(st, path)
        groups = chb2.dominant_groups(self.mesh)
        self.feet = {side: np.array([i for i, g in enumerate(groups) if g in tuple(
            B + side + n for n in ('Foot', 'ToeBase', 'Toe_End'))]) for side in ('Left', 'Right')}
        attr = self.mesh.data.attributes.get('sideFace')
        if attr is not None:  # chb2.stretch_report measures the skin marked before tidy_weights (same as the 2nd)
            flag = np.empty(len(self.mesh.data.polygons), dtype=np.int32)
            attr.data.foreach_get('value', flag)
            self._side_faces = np.array([list(p.vertices)[:3] for p, f in zip(self.mesh.data.polygons, flag) if f])
        for side in ('Left', 'Right'):
            for n in NO_INHERIT_SCALE:
                self.arm.data.bones[B + side + n].inherit_scale = 'NONE'
        self.mw = self.arm.matrix_world.copy()
        self.mw_inv = self.mw.inverted()

    def q(self, bone: str, axis, deg: float) -> Quaternion:
        return chb2.bone_axis_quat(self.arm, bone, axis, deg)

    def update(self) -> None:
        bpy.context.view_layer.update()

    def sample(self, action: str, t: float) -> dict:
        """Every bone's local rotation / location of `action` at time t (then the action is detached)."""
        self.at(action, t)
        self.update()
        vals = {pb.name: (pb.rotation_quaternion.copy(), pb.location.copy()) for pb in self.arm.pose.bones}
        self.clear()
        return vals

    def apply(self, vals: dict) -> None:
        for name, (q, loc) in vals.items():
            pb = self.arm.pose.bones[name]
            pb.rotation_quaternion = q
            pb.location = loc

    def frozen_at(self, ground: bool, lift: float = 0.0) -> tuple[bpy.types.Mesh, dict]:
        """rig.frozen(ground) + an extra lift of the whole body (tiles, the run's bounce)."""
        me, info = self.frozen(ground=ground)
        if lift:
            me.transform(Matrix.Translation((0.0, 0.0, lift)))
            info['head'] = info['head'] + np.array([0.0, 0.0, lift])
            info['dz'] += lift
        return me, info

    def point_bone(self, name: str, target_world, stretch: float = 1.0) -> None:
        """Turn bone `name` (minimal rotation from its parent-carried rest direction) so it points at a world point,
        scaled along its length by `stretch` (the cartoon arm)."""
        pb = self.arm.pose.bones[name]
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
        self.update()
        M = pb.matrix.copy()
        head = M.translation.copy()
        want = (self.mw_inv @ Vector(target_world)) - head
        R = M.col[1].xyz.normalized().rotation_difference(want.normalized()).to_matrix().to_4x4()
        pb.matrix = Matrix.Translation(head) @ R @ M.to_3x3().to_4x4() @ Matrix.Diagonal((1.0, stretch, 1.0, 1.0))
        self.update()

    def chest_rotation(self) -> np.ndarray:
        """How the chest (Spine2) is turned from rest, in model space (3x3): the run's arm angles are about the
        chest, so the lean and the swagger's sway carry the arms."""
        pb = self.arm.pose.bones[B + 'Spine2']
        R = (self.mw @ pb.matrix @ pb.bone.matrix_local.inverted() @ self.mw_inv).to_3x3().normalized()
        return np.array(R)

    def arm_lengths(self, side: str) -> tuple[float, float]:
        s = self.mw.to_scale()[0]
        return (self.arm.data.bones[B + side + 'Arm'].length * s, self.arm.data.bones[B + side + 'ForeArm'].length * s)


def mirror_side(side: int) -> tuple[str, str]:
    """(gun-hand side, support-hand side) bone prefixes: the right view holds the rifle right-handed (the right side
    faces the camera), the left view mirrors it."""
    return ('Right', 'Left') if side > 0 else ('Left', 'Right')


# ---------------------------------------------------------------------------------------------------------------
# 3. gaits
# ---------------------------------------------------------------------------------------------------------------


def swagger_time(rig: Rig, phase: float) -> float:
    return float(rig.arm['swagger_t0']) + float(rig.arm['swagger_period']) * phase


def pose_swagger(rig: Rig, phase: float) -> None:
    """The 2nd experiment's in-place swagger as is (the A' source)."""
    rig.apply(rig.sample('swaggerInPlace', swagger_time(rig, phase)))


def pose_run(rig: Rig, phase: float) -> float:
    """Run A' at `phase`: the in-place swagger's body / hips / legs, the arms rebuilt (config.RUN), more lean, the
    tail swinging. Returns the extra bounce (tiles) to add after grounding."""
    cfg = config.RUN
    vals = rig.sample('swaggerInPlace', swagger_time(rig, phase))
    rig.apply(vals)
    ov = motion.run_overlay(phase, cfg)
    P = rig.arm.pose.bones
    ident = Quaternion()
    for bone, share in zip(('Spine', 'Spine1', 'Spine2'), cfg['leanShare']):
        P[B + bone].rotation_quaternion = rig.q(B + bone, X, ov['lean'] * share) @ vals[B + bone][0]
    P[B + 'Head'].rotation_quaternion = rig.q(B + 'Head', X, ov['headCounter']) @ vals[B + 'Head'][0]
    for side in ('Left', 'Right'):
        sgn = 1.0 if side == 'Left' else -1.0
        P[B + side + 'Shoulder'].rotation_quaternion = rig.q(B + side + 'Shoulder', Y, sgn * cfg['shoulderDropDeg']) @ \
            ident.slerp(vals[B + side + 'Shoulder'][0], ov['shoulderKeep'])
    rig.update()
    chest = rig.chest_rotation()
    for i, side in enumerate(('Left', 'Right')):
        up, fore = motion.arm_dirs(ov['armOut'], ov['armPitch'][i], ov['elbow'][i], ov['handIn'],
                                   1.0 if side == 'Left' else -1.0)
        l1, l2 = rig.arm_lengths(side)
        elbow = rig.bone_world(B + side + 'Arm') + chest @ up * l1
        rig.point_bone(B + side + 'Arm', elbow)
        rig.point_bone(B + side + 'ForeArm', elbow + chest @ fore * l2)
        P[B + side + 'Hand'].rotation_quaternion = ident
    for k, yaw in enumerate(ov['tailYaw']):
        q = rig.q(f'tail{k}', Z, yaw)
        if k == 0:
            q = q @ rig.q('tail0', X, ov['tailPitch'])
        P[f'tail{k}'].rotation_quaternion = q
    return ov['bob']


def planted_side(rig: Rig, phase: float) -> str:
    """Which foot carries the in-place swagger at `phase`: the one moving BACK (an in-place cycle drags the planted
    foot backward; the swing foot moves forward). Heights cannot tell: Tripo's swing toes dip below the floor."""
    ys = []
    for ph in (phase, phase + RUN_PLANT_DT):
        rig.at('swaggerInPlace', swagger_time(rig, ph % 1.0 if ph >= 1.0 else ph))
        rig.update()
        ys.append({sd: float(rig.bone_world(B + sd + 'Foot')[1]) for sd in ('Left', 'Right')})
    rig.clear()
    return max(('Left', 'Right'), key=lambda sd: ys[1][sd] - ys[0][sd])  # +y = backward


def ground_run(rig: Rig, planted: str) -> dict:
    """Ground the posed run on its planted foot (lowest vertex of THAT foot at z = 0), then lift the swing foot's toes
    (Foot bone about +x, toes up) until they clear the floor. Returns {'dz', 'toeLiftDeg'}."""
    swing = 'Right' if planted == 'Left' else 'Left'
    rig.update()
    co = chb2.evaluated_co(rig.mesh)
    dz = -float(co[rig.feet[planted], 2].min())
    pb = rig.arm.pose.bones[B + swing + 'Foot']
    base = pb.rotation_quaternion.copy()
    lift = 0.0
    while float(co[rig.feet[swing], 2].min()) + dz < RUN_TOE_CLEAR and lift < RUN_TOE_MAX_DEG:
        lift += RUN_TOE_STEP_DEG
        pb.rotation_quaternion = rig.q(B + swing + 'Foot', X, -lift) @ base
        rig.update()
        co = chb2.evaluated_co(rig.mesh)
    return {'dz': dz, 'toeLiftDeg': lift}


def pose_walk(rig: Rig, phase: float) -> None:
    """Walk B = the 2nd experiment's waddle keys, unchanged."""
    rig.at('waddle', phase * chb2.WADDLE_KEYS)


def gait_mesh(rig: Rig, gait: str, phase: float) -> tuple[bpy.types.Mesh, dict]:
    """Posed + frozen mesh of a gait at `phase` ('swagger' = A' source as in the 2nd experiment, 'run' = A',
    'walk' = B). info['ground'] = the run's grounding (planted foot, toe lift)."""
    if gait == 'run':
        planted = planted_side(rig, phase)
        bob = pose_run(rig, phase)
        g = ground_run(rig, planted)
        me, info = rig.frozen_at(ground=False, lift=g['dz'] + bob)
        info['ground'] = {'planted': planted, 'toeLiftDeg': g['toeLiftDeg'], 'bob': round(bob, 4)}
        return me, info
    if gait == 'swagger':
        pose_swagger(rig, phase)
        return rig.frozen_at(ground=True)
    pose_walk(rig, phase)
    return rig.frozen_at(ground=False)


def foot_tracks(rig: Rig, me, yaw_deg: float) -> tuple[np.ndarray, np.ndarray]:
    """(forward along the otter's own facing, forward along the screen's x in the right view) of the left and right
    foot of a frozen mesh: the centre of the whole foot (a single lowest vertex jumps between heel and toe)."""
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    c, s = math.cos(math.radians(yaw_deg)), math.sin(math.radians(yaw_deg))
    own, scr = [], []
    for side in ('Left', 'Right'):
        p = co[rig.feet[side]]
        own.append(-p[:, 1].mean())                                # the otter faces -y
        scr.append((p[:, 0] * c - p[:, 1] * s).mean())             # right view: the model turned by +yaw about z
    return np.array(own), np.array(scr)


def measure_stride(rig: Rig, gait: str) -> dict:
    """Stride per cycle of a gait (motion.stride_per_cycle) from STRIDE_SAMPLES frozen poses: along the otter's own
    facing and along the screen's x in the game's right view (what a sideways-moving unit shows on screen)."""
    own, scr = [], []
    for k in range(STRIDE_SAMPLES):
        ph = k / STRIDE_SAMPLES
        if gait == 'run':
            pose_run(rig, ph)
            me, _ = rig.frozen_at(ground=False)
        else:
            me, _ = gait_mesh(rig, gait, ph)
        o, s_ = foot_tracks(rig, me, config.UNIT_YAW_DEG)
        own.append(o)
        scr.append(s_)
        bpy.data.meshes.remove(me)
    a = motion.stride_per_cycle(np.array(own))
    b = motion.stride_per_cycle(np.array(scr))
    return {'strideOwn': round(a['stride'], 4), 'strideScreen': round(b['stride'], 4),
            'backSlipOwn': round(a['backSlip'], 4), 'switches': a['switches'], 'samples': STRIDE_SAMPLES}


# ---------------------------------------------------------------------------------------------------------------
# 4. shouldered aim + recoil
# ---------------------------------------------------------------------------------------------------------------


def gun_matrix(rp: dict, butt_world, direction, pitch_deg: float) -> Matrix:
    """Rifle placement (model space): the butt plate centre at `butt_world`, the barrel along `direction` (horizontal
    unit vector) raised by `pitch_deg`, the rifle upright. rp: the rifle's anchor points (ingested mesh space)."""
    d = np.asarray(direction, dtype=np.float64)
    p = math.radians(pitch_deg)
    f = np.array([d[0] * math.cos(p), d[1] * math.cos(p), math.sin(p)])
    f /= np.linalg.norm(f)
    right = np.cross(f, [0.0, 0.0, 1.0])
    right /= np.linalg.norm(right)
    up = np.cross(right, f)
    # rifle local: -y = toward the muzzle, +z = up, +x = (-y) x (+z) mapped consistently
    R = np.column_stack([np.cross(-f, up), -f, up])
    M = np.eye(4)
    M[:3, :3] = R
    M[:3, 3] = np.asarray(butt_world) - R @ rp['butt']
    return Matrix(M.tolist())


def fore_point(rp: dict, G: Matrix, joint) -> np.ndarray:
    """The support hand's hold: the point of the fore segment (under the handguard) nearest the support shoulder."""
    a = np.array(G @ Vector(rp['foreFrom']))
    b = np.array(G @ Vector(rp['foreTo']))
    ab = b - a
    t = float(np.clip(((np.asarray(joint) - a) @ ab) / max(float(ab @ ab), 1e-12), 0.0, 1.0))
    return a + t * ab


def reach_arm(rig: Rig, side: str, target, cfg: dict) -> dict:
    """IK the arm of `side` so the palm sits on `target` (motion.arm_ik with the cartoon stretch), then pose it."""
    joint = rig.bone_world(B + side + 'Arm')
    l1, l2 = rig.arm_lengths(side)
    t = np.asarray(target, dtype=np.float64)
    u = (t - joint) / max(float(np.linalg.norm(t - joint)), 1e-9)
    wrist_target = t - u * cfg['palmOffset']
    sx = -1.0 if side == 'Right' else 1.0
    pole = np.array([sx * 0.6, 0.25, -1.0])  # elbow down, a little out and back
    ik = motion.arm_ik(joint, wrist_target, l1, l2, pole, cfg['maxStretch'], cfg['minBendDeg'])
    rig.point_bone(B + side + 'Arm', ik['elbow'], ik['stretch'])
    rig.point_bone(B + side + 'ForeArm', ik['wrist'], ik['stretch'])
    rig.arm.pose.bones[B + side + 'Hand'].rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
    return {'stretch': round(ik['stretch'], 3), 'gap': round(ik['gap'], 4), 'bendDeg': round(ik['bendDeg'], 1)}


def pose_aim_b3(rig: Rig, rp: dict, side: int, k: float) -> tuple[Matrix, dict]:
    """
    Shouldered aim (config.AIM_B3), k = recoil amount (0 = aim0, 1 = the recoil frame aim1, recoverFrac = the
    reference recovery frame). side +1 = the right view (rifle on the right shoulder, pointing to the otter's left
    front = screen right), -1 = mirrored. Returns (rifle matrix in model space, info).
    """
    cfg = config.AIM_B3
    rc = cfg['recoil']
    gs, ss = mirror_side(side)
    rig.clear()
    P = rig.arm.pose.bones
    lean = cfg['leanDeg'] - k * rc['leanBackDeg']
    for bone, share in zip(('Spine', 'Spine1', 'Spine2'), cfg['leanShare']):
        P[B + bone].rotation_quaternion = rig.q(B + bone, X, lean * share)
    for sname in ('Left', 'Right'):
        sgn = 1.0 if sname == 'Left' else -1.0
        P[B + sname + 'Shoulder'].rotation_quaternion = rig.q(B + sname + 'Shoulder', Z, -sgn * cfg['shoulderForwardDeg']) @ rig.q(
            B + sname + 'Shoulder', Y, -sgn * cfg['shoulderUpDeg'])
    nod = cfg['headNodDeg'] + k * rc['headNodDeg']
    head_q = rig.q(B + 'Head', Z, side * cfg['headTurnDeg']) @ rig.q(B + 'Head', Y, -side * cfg['headTiltDeg']) @ rig.q(
        B + 'Head', X, nod)
    P[B + 'Head'].rotation_quaternion = head_q
    P['helmet'].rotation_quaternion = rig.q('helmet', X, k * rc['helmetPitchDeg'])
    P['helmet'].location = rig.arm.data.bones['helmet'].matrix_local.to_3x3().inverted() @ Vector(
        (0.0, 0.0, k * rc['helmetLift'] / rig.mw.to_scale()[0]))
    for ear in ('earL', 'earR'):
        P[ear].rotation_quaternion = rig.q(ear, X, -k * rc['earFlickDeg'])  # negative about +x = back
    tail_up = cfg['tailLiftDeg'] + k * rc['tailTwitchDeg']
    P['tail0'].rotation_quaternion = rig.q('tail0', Z, -side * cfg['tailYawDeg']) @ rig.q('tail0', X, tail_up)
    P['tail1'].rotation_quaternion = rig.q('tail1', X, k * rc['tailTwitchDeg'] * 0.6)
    rig.update()

    joint = rig.bone_world(B + gs + 'Arm')
    sj = rig.bone_world(B + ss + 'Arm')
    bx, by, bz = cfg['buttFromShoulder']
    gy = math.radians(cfg['gunYawDeg'])
    d = np.array([side * math.sin(gy), -math.cos(gy), 0.0])
    butt = joint + np.array([side * bx, by, bz]) - d * (k * rc['pushBack'])
    G = gun_matrix(rp, butt, d, cfg['gunPitchDeg'])
    if k:  # the muzzle climbs about a point between the butt (0) and the support hand's hold (1)
        pivot = butt + rc['climbPivot'] * (fore_point(rp, G, sj) - butt)
        axis = Vector(np.cross(d, [0.0, 0.0, 1.0]).tolist()).normalized()
        G = Matrix.Translation(Vector(pivot.tolist())) @ Matrix.Rotation(math.radians(k * rc['climbDeg']), 4, axis) @ \
            Matrix.Translation(Vector((-pivot).tolist())) @ G
    grip = np.array(G @ Vector(rp['grip']))
    reach = {'gun': reach_arm(rig, gs, grip, cfg)}
    reach['support'] = reach_arm(rig, ss, fore_point(rp, G, sj), cfg)
    rig.update()
    return G, {'muzzle': np.array(G @ Vector(rp['muzzle'])), 'reach': reach,
               'boreHeight': round(float(np.array(G @ Vector(rp['muzzle']))[2]), 4)}


# ---------------------------------------------------------------------------------------------------------------
# 5. studio shots
# ---------------------------------------------------------------------------------------------------------------


def rifle_material(st: Studio, obj, otter_median: float):
    """The studio textured material for the rifle, its 'mask' AOV re-expressed against the OTTER's median roughness
    (one develop for both): rel = clamp(rifle rel, relRoughMin, relRoughMax) — smooth metal parts shine a little, no
    texel reaches the eye-sparkle range."""
    cfg = config.RIFLE
    mat, med = chb.textured_material(st, obj, config.FIGURE_DEVELOP)
    nt = mat.node_tree
    aov = next(n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputAOV' and n.aov_name == 'mask')
    src = aov.inputs['Color'].links[0].from_node if aov.inputs['Color'].links else None
    if src is None:
        aov.inputs['Color'].default_value = (0.0, otter_median, 0.0, 1.0)
        return mat
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(src.outputs['Color'], sep.inputs['Color'])
    rel = nt.nodes.new('ShaderNodeMath')
    rel.operation = 'DIVIDE'
    rel.inputs[1].default_value = max(med, 1e-4)
    nt.links.new(sep.outputs['Green'], rel.inputs[0])
    clamp = nt.nodes.new('ShaderNodeClamp')
    clamp.inputs['Min'].default_value = cfg['relRoughMin']
    clamp.inputs['Max'].default_value = cfg['relRoughMax']
    nt.links.new(rel.outputs[0], clamp.inputs['Value'])
    mul = nt.nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = otter_median
    nt.links.new(clamp.outputs[0], mul.inputs[0])
    comb = nt.nodes.new('ShaderNodeCombineColor')
    nt.links.new(mul.outputs[0], comb.inputs['Green'])
    nt.links.new(comb.outputs['Color'], aov.inputs['Color'])
    return mat


class Rifle:
    """The ingested rifle mesh in the studio (objects re-created per shot) + its anchor points."""

    def __init__(self, st: Studio, rep: dict, otter_median: float) -> None:
        with bpy.data.libraries.load(rep['path'], link=False) as (src, dst):
            dst.objects = list(src.objects)
        obj = dst.objects[0]
        mat = rifle_material(st, obj, otter_median)
        obj.data.materials.clear()
        obj.data.materials.append(mat)
        self.mesh = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        cfg = config.RIFLE
        self.points = {k: rifle_point(rep, cfg[k]) for k in ('muzzle', 'butt', 'grip', 'foreFrom', 'foreTo')}
        self.faces = len(self.mesh.polygons)


def place_unit(st: Studio, me, yaw_deg: float, rifle: Rifle | None = None, G: Matrix | None = None,
               carbine: Matrix | None = None) -> None:
    """The frozen otter turned by yaw (+ the Tripo rifle at G, or the PR #46 otterA carbine at `carbine`)."""
    chb2.place_frozen(st, me, yaw_deg, carbine)
    if rifle is not None and G is not None:
        obj = bpy.data.objects.new('rifleB3', rifle.mesh)
        st.collection.objects.link(obj)
        obj.matrix_world = rot_z(yaw_deg) @ G


def shoot_write(st: Studio, meta: dict, sids: list[str], info: dict, yaw_deg: float, median: float,
                muzzle=None, bank: str = BANK) -> dict:
    """Photograph what place_unit put in the studio, develop ⓑ at noon, write it under every id in `sids`."""
    shot = chb2.shoot(st)
    res = chb2.noon_develop(shot['dev'], median)
    Rz = np.array(rot_z(yaw_deg))[:3, :3]
    sockets = {'foot': chb2.socket_px(shot['frame'], (0.0, 0.0, 0.0)),
               'head': chb2.socket_px(shot['frame'], Rz @ info['head'])}
    if muzzle is not None:
        sockets['muzzle'] = chb2.socket_px(shot['frame'], Rz @ muzzle)
    for sid in sids:
        chb.write_sprite(meta, sid, res['rgba'], shot['frame'], shot['shadow'], shot['sframe'], {'sockets': sockets},
                         bank_dir=bank)
    shot['rgba'] = res['rgba']
    shot['sockets'] = sockets
    return shot
