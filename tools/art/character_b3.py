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


def prepare_rig(height: float, report: dict, out_dir: str = OUT) -> str:
    """The 2nd experiment's rig (chb2.prepare_rig: tail bones, in-place swagger, waddle) + the head bones + the
    tidied upper-arm weights (the 2nd experiment's measured skin kept as face attribute 'sideFace')."""
    chb2.prepare_rig(height, report, out_dir=out_dir)
    arm = bpy.data.objects[RIG_NAME + 'Rig']
    mesh_obj = bpy.data.objects[RIG_NAME]
    report['headBones'] = add_head_bones(arm, mesh_obj, config.HEAD_BONES)
    report['sideFaces'] = mark_side_faces(mesh_obj)
    report['tidyWeights'] = tidy_weights(arm, mesh_obj, config.WEIGHT_TIDY)
    path = os.path.join(out_dir, RIG_NAME + 'B3.blend')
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


def ingest_rifle(otter_height: float, faces: int, report: dict | None = None, name: str = RIFLE_NAME,
                 out_dir: str = OUT) -> dict:
    """Texture-keeping intake of the Tripo rifle at the sheet's size, decimated to `faces` (no face-safe floor: the
    rifle's texture is a plain dark metal, measured in rifle_check)."""
    cfg = config.RIFLE
    glb = os.path.join(IMG3D, cfg['glb'])
    probe = ingest_tex.ingest_textured(glb, name, 1.0, mode='bbox', max_faces=10 ** 9, out_dir=out_dir)
    ext = probe['sourceExtent']
    s = rifle_scale(ext, otter_height, cfg)
    rep = ingest_tex.ingest_textured(glb, name, float(ext[2]) * s, mode='bbox', max_faces=faces, out_dir=out_dir,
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


def arm_metrics(rig: Rig) -> dict:
    """Per arm of the current pose: elbow bend (degrees, 0 = straight) and the shoulder joint in the chest's frame
    (tiles; how far the shoulder travels over a cycle = how still the Shoulder bone is)."""
    R = rig.chest_rotation()
    c0 = rig.bone_world(B + 'Spine2')
    out = {}
    for side in ('Left', 'Right'):
        sh = rig.bone_world(B + side + 'Arm')
        el = rig.bone_world(B + side + 'ForeArm')
        wr = rig.bone_world(B + side + 'Hand')
        u, f = el - sh, wr - el
        cos = float(u @ f) / max(float(np.linalg.norm(u) * np.linalg.norm(f)), 1e-12)
        out[side] = {'bendDeg': math.degrees(math.acos(min(1.0, max(-1.0, cos)))), 'joint': R.T @ (sh - c0)}
    return out


def gait_summary(frames: list[dict]) -> dict:
    """Bend range and shoulder travel (max distance between the joint's chest-frame positions) over a cycle."""
    bends = [m[s]['bendDeg'] for m in frames for s in ('Left', 'Right')]
    travel = 0.0
    for s in ('Left', 'Right'):
        pts = [m[s]['joint'] for m in frames]
        travel = max(travel, max(float(np.linalg.norm(a - b)) for a in pts for b in pts))
    return {'bendDeg': [round(min(bends), 1), round(max(bends), 1)], 'shoulderTravel': round(travel, 4)}


def screen_px(shot: dict, close: np.ndarray, yaw_deg: float, p_model) -> tuple[float, float]:
    """A model-space point on a close-up (develop resolution) of `shot`."""
    Rz = np.array(rot_z(yaw_deg))[:3, :3]
    u, v = chb2.socket_px(shot['frame'], Rz @ np.asarray(p_model))
    k = close.shape[1] / shot['rgba'].shape[1]
    return u * k, v * k


def place_rifle_alone(st: Studio, rifle: Rifle) -> None:
    """The rifle by itself, barrel to screen right, lying level with its lowest point on the floor."""
    st.clear()
    rp = rifle.points
    butt = np.array([-0.5 * float(np.linalg.norm(rp['butt'] - rp['muzzle'])), 0.0, float(rp['butt'][2])])
    obj = bpy.data.objects.new('rifleAlone', rifle.mesh)
    st.collection.objects.link(obj)
    obj.matrix_world = gun_matrix(rp, butt, (1.0, 0.0, 0.0), 0.0)


def studio_session(tmp: str, rig_path: str, rifles: dict, report: dict) -> dict:
    """Every shot of the 3rd experiment into BANK: idle, the gaits (walk B, run A', the swagger source), the
    shouldered aim / recoil / recovery, the 2nd experiment's aim (comparison), the rifle at each face count."""
    st = Studio(tmp, float(config.ANGLES[0]))
    chb.enable_gloss_pass(st)
    meta: dict = {}
    out: dict = {'closeups': {}, 'holds': {}, 'anchors': {}}
    rig = Rig(st, rig_path)
    report['roughMedian'] = round(rig.median, 4)
    stretch: dict = {}

    def shot_unit(sid: str, me, info, yaw: float, rifle=None, G=None, muzzle=None, carbine=None) -> dict:
        place_unit(st, me, yaw, rifle, G, carbine)
        return shoot_write(st, meta, [sid], info, yaw, rig.median, muzzle)

    # A. idle (the 2nd experiment's idle pose)
    chb2.pose_idle(rig)
    me, info = rig.frozen()
    stretch['idle'] = chb2.stretch_report(rig, me)
    for side, s in SIDES.items():
        shot_unit(f'unit/otterB3/idle0_{side}', me, info, config.UNIT_YAW_DEG * s)
    bpy.data.meshes.remove(me)
    log('A: idle shot')

    # B. gaits: 4 game pictures each (phases 0, 1/4, 1/2, 3/4), both views
    report['stride'] = {g: measure_stride(rig, g) for g in ('walk', 'run', 'swagger')}
    arms: dict = {}
    grounds = []
    for gait, sid in (('walk', 'unit/otterB3/walk'), ('run', 'unit/otterB3/run'), ('swagger', 'unit/swagger/walk')):
        frames = []
        for k in range(GAME_FRAMES):
            me, info = gait_mesh(rig, gait, k / GAME_FRAMES)
            frames.append(arm_metrics(rig))
            stretch[f'{gait}{k}'] = chb2.stretch_report(rig, me)
            if gait == 'run':
                grounds.append(info['ground'])
            for side, s in SIDES.items():
                shot = shot_unit(f'{sid}{k}_{side}', me, info, config.UNIT_YAW_DEG * s)
                if side == 'r':
                    close = chb2.close_develop(shot, rig.median)
                    out['closeups'][f'{gait}{k}'] = close
                    out['anchors'][f'{gait}{k}'] = screen_px(shot, close, config.UNIT_YAW_DEG, (0.0, 0.0, 0.0))
                    out['closePpt'] = config.PPT * close.shape[1] / shot['rgba'].shape[1]
            bpy.data.meshes.remove(me)
        arms[gait] = gait_summary(frames)
        log('B: gait', gait, arms[gait])
    report['arms'] = arms
    report['runGround'] = grounds

    # C. shouldered aim (aim0), recoil (aim1), recovery (reference), the Tripo rifle at the chosen face count
    rifle = Rifle(st, rifles[config.RIFLE['faces']], rig.median)
    aim_keys = (('aim0', 0.0), ('aim1', 1.0), ('aimR', config.AIM_B3['recoverFrac']))
    aim_rep = {}
    for side, s in SIDES.items():
        for key, k in aim_keys:
            G, ai = pose_aim_b3(rig, rifle.points, s, k)
            hands = {n: rig.bone_world(B + n + 'Hand', tail=True) for n in ('Left', 'Right')}
            me, info = rig.frozen()
            stretch[f'{key}_{side}'] = chb2.stretch_report(rig, me)
            yaw = config.AIM_B3['bodyYawDeg'] * s
            shot = shot_unit(f'unit/otterB3/{key}_{side}', me, info, yaw, rifle, G, ai['muzzle'])
            aim_rep[f'{key}_{side}'] = {'reach': ai['reach'], 'boreHeight': ai['boreHeight'],
                                        'headHeight': round(float(info['head'][2]), 4)}
            if side == 'r' or key == 'aim0':
                close = chb2.close_develop(shot, rig.median)
                out['closeups'][f'{key}_{side}'] = close
                gs, ss = mirror_side(s)
                sj = rig.bone_world(B + ss + 'Arm')
                out['holds'][f'{key}_{side}'] = {
                    'grip': screen_px(shot, close, yaw, np.array(G @ Vector(rifle.points['grip']))),
                    'fore': screen_px(shot, close, yaw, fore_point(rifle.points, G, sj)),
                    'gunHand': screen_px(shot, close, yaw, hands[gs]),
                    'supportHand': screen_px(shot, close, yaw, hands[ss])}
            bpy.data.meshes.remove(me)
    log('C: shouldered aim shot')

    # D. the 2nd experiment's aim as it was (chb2.pose_aim + the otterA carbine), for the comparison
    gun = chb2.gun_points(st)
    for side, s in SIDES.items():
        for k, recoil in enumerate((False, True)):
            G, ai = chb2.pose_aim(rig, gun, s, recoil)
            me, info = rig.frozen()
            stretch[f'aimB2_{k}_{side}'] = chb2.stretch_report(rig, me)
            shot = shot_unit(f'unit/aimB2/aim{k}_{side}', me, info, config.UNIT_AIM_YAW_DEG * s, carbine=G,
                             muzzle=ai['muzzle'])
            aim_rep[f'aimB2_{k}_{side}'] = {'leftHandToFrontGrip': ai['leftHandToFrontGrip'],
                                            'boreHeight': round(float(ai['muzzle'][2]), 4)}
            if side == 'r':
                out['closeups'][f'aimB2_{k}'] = chb2.close_develop(shot, rig.median)
            bpy.data.meshes.remove(me)
    report['aim'] = aim_rep
    report['stretch'] = stretch
    log('D: 2nd experiment aim shot')

    # E. the rifle alone at each face count (game size + close-up)
    for faces in config.RIFLE['faceCandidates']:
        rf = rifle if faces == config.RIFLE['faces'] else Rifle(st, rifles[faces], rig.median)
        place_rifle_alone(st, rf)
        shot = chb2.shoot(st)
        res = chb2.noon_develop(shot['dev'], rig.median)
        chb.write_sprite(meta, f'rifle/f{faces}', res['rgba'], shot['frame'], shot['shadow'], shot['sframe'],
                         bank_dir=BANK)
        shot['rgba'] = res['rgba']
        out['closeups'][f'rifle{faces}'] = chb2.close_develop(shot, rig.median)
    log('E: rifle face counts shot')
    with open(os.path.join(BANK, 'sprites.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
    return out


# ---------------------------------------------------------------------------------------------------------------
# 6. review sheets and GIFs (Korean, for the director)
# ---------------------------------------------------------------------------------------------------------------

BG, INK, INK2, INK3 = chb.BG, chb.INK, chb.INK2, chb.INK3
font, badge, tag = chb.font, chb.badge, chb.tag
hstack, sheet, save_webp, solo = chb2.hstack, chb2.sheet, chb2.save_webp, chb2.solo
WARN = (255, 214, 160)
_GROUNDS: dict[tuple[int, int, int], np.ndarray] = {}


def panel(bank: SpriteBank, items: list[tuple[str, float, float]], zoom: int, win) -> tuple[Image.Image, 'chb2.Scene']:
    """chb2.panel with the dirt ground made once per canvas size: dirt_ground depends only on the size and its seed
    (never changed by a scene: shade_ground returns a new array) and takes about 3/4 of a panel's time. The same
    pixels as chb2.panel, about 4x faster for the speed preview's hundreds of frames."""
    u0, v1, w, h = win
    sc = chb2.Scene(bank, float(config.ANGLES[0]), u0, v1, w, h)
    key = (sc.h, sc.w, sc.ppt)
    if key not in _GROUNDS:
        _GROUNDS[key] = chb2.dirt_ground(sc.h, sc.w, sc.ppt, seed=4)
    sc.ground = _GROUNDS[key]
    for sid, x, y in items:
        sc.add(sid, x, y, layer=1)
    sc.splat_shadows()
    canvas = sc.shade_ground()
    sc.draw_items(canvas, outline_px=config.UNIT_OUTLINE_CSS_PX * sc.ppt / zoom)
    im = Image.fromarray(_to_u8(chb2.finish(canvas, sc.fx, sc.ppt)), 'RGB')
    s = zoom * chb.DPR / sc.ppt
    if abs(s - 1) > 1e-6:
        im = im.resize((int(round(im.width * s)), int(round(im.height * s))), Image.BOX)
    return im, sc
#: Gaits on the sheets: (key, badge, title, sprite prefix (+ k + _side)).
GAIT_ROWS = (('swagger', '(a)', "원본 — Tripo '으스대며 걷기' 제자리판 (PR #46 그대로)", 'unit/swagger/walk'),
             ('run', '(b)', "고친 뛰기 A' — 팔만 다시 만듦 + 숙임 · 튐 · 꼬리", 'unit/otterB3/run'),
             ('walk', '(c)', '걷기 B — 펭귄식 뒤뚱 걸음 (PR #46 값 그대로, 비교용)', 'unit/otterB3/walk'))
#: Arm close-up box around the foot point (tiles: left, top, right, bottom; screen up = negative).
ARM_BOX = (-0.5, -0.62, 0.5, -0.1)
PAIR_X = 0.68


def vstack(ims: list[Image.Image], gap: int = 8, bg=BG) -> Image.Image:
    W = max(i.width for i in ims)
    out = Image.new('RGB', (W, sum(i.height for i in ims) + gap * (len(ims) - 1)), bg)
    y = 0
    for i in ims:
        out.paste(i, (0, y))
        y += i.height + gap
    return out


def text_block(lines: list[tuple[str, int, tuple]], width: int, pad: int = 6) -> Image.Image:
    h = pad * 2 + sum(sz + 8 for _, sz, _ in lines)
    im = Image.new('RGB', (width, h), BG)
    d = ImageDraw.Draw(im)
    y = pad
    for txt, sz, col in lines:
        d.text((pad, y), txt, font=font(sz), fill=col)
        y += sz + 8
    return im


def arm_crop(shots: dict, key: str, height: int) -> Image.Image:
    """The arm region of a close-up (aligned on the foot point, the same box for every picture), scaled."""
    close = chb2.rgba_on_bg(shots['closeups'][key])
    ax, ay = shots['anchors'][key]
    ppt = shots['closePpt']
    box = (ax + ARM_BOX[0] * ppt, ay + ARM_BOX[1] * ppt, ax + ARM_BOX[2] * ppt, ay + ARM_BOX[3] * ppt)
    c = Image.new('RGB', (int(box[2] - box[0]), int(box[3] - box[1])), (46, 40, 36))
    c.paste(close, (int(-box[0]), int(-box[1])))
    return c.resize((int(round(c.width * height / c.height)), height), Image.LANCZOS)


def pair_panel(bank: SpriteBank, prefix: str, zoom: int, push: float = 0.0) -> Image.Image:
    """Right view (left spot) and left view (right spot) at game size; push = recoil shove (tiles, backward)."""
    return panel(bank, [(f'{prefix}_r', -PAIR_X - push, 0.0), (f'{prefix}_l', PAIR_X + push, 0.0)], zoom,
                 chb.ZOOMS[zoom]['win'])[0]


def strip(bank: SpriteBank, prefix: str, side: str, zoom: int, frames: int) -> Image.Image:
    return hstack([solo(bank, f'{prefix}{k}_{side}', zoom) for k in range(frames)], 4)


def review_run(bank: SpriteBank, shots: dict, report: dict, path: str) -> str:
    margin, gap = 22, 16
    arms, st_ = report['arms'], report['stretch']

    def p99(g):
        return max(st_[f'{g}{k}']['p99'] for k in range(GAME_FRAMES))
    rows = []
    for key, n, title, prefix in GAIT_ROWS:
        r64 = hstack([strip(bank, prefix, 'r', 64, GAME_FRAMES), strip(bank, prefix, 'l', 64, GAME_FRAMES)], 18)
        r32 = hstack([strip(bank, prefix, 'r', 32, GAME_FRAMES), strip(bank, prefix, 'l', 32, GAME_FRAMES)], 18)
        crops = hstack([arm_crop(shots, f'{key}{k}', 150) for k in range(GAME_FRAMES)], 4)
        a = arms[key]
        info = (f'팔꿈치 굽힘 {a["bendDeg"][0]:.0f}~{a["bendDeg"][1]:.0f}° · 어깨 이동 {a["shoulderTravel"]:.3f}타일 · '
                f'옆구리 늘어남 최대 {p99(key):.2f}배(p99)')
        rows.append((n, title, info, r64, r32, crops))
    W = margin * 2 + max(r[3].width + gap + r[5].width for r in rows)
    sw, rn = arms['swagger'], arms['run']
    checks = [f"(b) 팔꿈치가 자연스럽게 굽고({rn['bendDeg'][0]:.0f}~{rn['bendDeg'][1]:.0f}°) 다리와 반대로 앞뒤로 "
              "흔들리나요? (a)처럼 팔이 바깥으로 꺾이거나 비틀리지 않나요? (오른쪽 = 팔 2배 확대)",
              f"어깨가 들썩이지 않나요? 어깨 이동: (a) {sw['shoulderTravel']:.3f} → (b) {rn['shoulderTravel']:.3f}타일",
              '줌 32에서 (b) 뛰기와 (c) 걷기가 확실히 다르게 보이나요? 움직이는 비교는 run_preview.gif',
              f"옆구리가 늘어나 보이지 않나요? 늘어남 p99: (a) {p99('swagger'):.2f} → (b) {p99('run'):.2f}배 "
              f"(목표 1.6배 이하 — 미달, 표 참고) · (c) {p99('walk'):.2f}배"]
    head_h = 54 + 26 + 22 * len(checks) + 12
    row_h = [66 + 22 + r[3].height + 30 + r[4].height + gap for r in rows]
    H = head_h + sum(row_h) + margin
    im, d = sheet(W, H)
    y = chb2.header(d, margin, "뛰기 비교 — (a) 원본 swagger vs (b) 고친 뛰기 A' (+ (c) 걷기 B) · 게임 4장 × 오른쪽/왼쪽",
                    checks)
    for (n, title, info, r64, r32, crops), h in zip(rows, row_h):
        badge(d, margin, y, n, title, 34, info)
        yy = y + 66
        d.text((margin, yy), '줌 64 · 오른쪽 보기 1~4장   |   왼쪽 보기 1~4장', font=font(14), fill=INK3)
        im.paste(r64, (margin, yy + 22))
        x = margin + r64.width + gap
        d.text((x, yy), '팔 2배 확대 (오른쪽 보기 1~4장)', font=font(14), fill=INK3)
        im.paste(crops, (x, yy + 22))
        yy += 22 + r64.height + 8
        d.text((margin, yy), '줌 32 (휴대폰 기본)', font=font(14), fill=INK3)
        im.paste(r32, (margin, yy + 22))
        y += h
    return save_webp(im, path)


def gif_title(frame: Image.Image, title: str, sub: str = '', warn: str = '') -> Image.Image:
    lines = 1 + bool(sub) + bool(warn)
    top = 12 + 28 * lines
    canvas = Image.new('RGB', (frame.width + 24, frame.height + top + 10), BG)
    d = ImageDraw.Draw(canvas)
    y = 8
    d.text((12, y), title, font=font(18), fill=INK)
    if sub:
        y += 28
        d.text((12, y), sub, font=font(15), fill=INK2)
    if warn:
        y += 28
        d.text((12, y), warn, font=font(15), fill=WARN)
    canvas.paste(frame, (12, top))
    return canvas


def save_gif_var(frames: list[Image.Image], durations: list[int], path: str, sample: int = 24) -> str:
    """GIF with per-frame durations (ms); one palette (255 colours, the 256th left free) from at most `sample` evenly
    picked frames. optimize: each frame stores only the box that changed, unchanged pixels inside it written as the
    free (transparent) index over the kept previous frame (disposal 1) -- the same pictures, a fraction of the bytes
    (the ground never changes)."""
    pick = frames[::max(1, len(frames) // sample)]
    pal = hstack(pick, 0).quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]
    q[0].save(path, save_all=True, append_images=q[1:], duration=durations, loop=0, optimize=True, disposal=1)
    return path


def run_preview_frames(bank: SpriteBank, shots: dict) -> list[Image.Image]:
    out = []
    for k in range(GAME_FRAMES):
        cols = []
        for key, n, title, prefix in GAIT_ROWS:
            p64 = pair_panel(bank, f'{prefix}{k}', 64)
            p32 = pair_panel(bank, f'{prefix}{k}', 32)
            tag(p64, '줌 64', 13)
            tag(p32, '줌 32', 13)
            crop = arm_crop(shots, f'{key}{k}', 170)
            label = {'swagger': '(a) 원본 swagger', 'run': "(b) 고친 뛰기 A'", 'walk': '(c) 걷기 B'}[key]
            head = text_block([(label, 20, INK)], p64.width)
            body = vstack([head, p64, p32, crop], 6)
            cols.append(body)
        out.append(gif_title(hstack(cols, 16), f'뛰기 미리보기 — 게임처럼 4장을 0.11초씩 · 프레임 {k + 1}/{GAME_FRAMES}',
                             '아래 칸: 팔 2배 확대(오른쪽 보기) · 같은 0.11초로 돌려 동작 모양만 비교(속도 비교는 gait_speed.gif)'))
    return out


def num1(v: float) -> str:
    """A number with at least one decimal and no trailing zeros (1.0, 0.8, 1.25, 3.125)."""
    s = f'{v:.3f}'.rstrip('0')
    return s + '0' if s.endswith('.') else s


def lane_plan(report: dict) -> list[dict]:
    """Per lane of the speed preview: stride on screen, the picture time that keeps the planted foot still, the time
    a GIF can show (>= tickMs) and how many times faster the ground then moves than the feet (1 = no slide)."""
    cfg = config.GAIT_PREVIEW
    plan = []
    for key, label, gait, mult in cfg['lanes']:
        speed = cfg['baseTilesPerSec'] * mult
        stride = report['stride'][gait]['strideScreen']
        need = motion.frame_ms(stride, speed, GAME_FRAMES)
        plan.append({'key': key, 'label': label, 'gait': gait, 'mult': mult, 'speed': speed, 'strideScreen': stride,
                     'needMs': round(need, 2), 'matchedMs': max(need, cfg['tickMs']),
                     'slipMatched': round(max(need, cfg['tickMs']) / need, 2),
                     'slipFixed': round(cfg['fixedFrameMs'] / need, 2)})
    return plan


def lane_items(plan: list[dict], t_ms: float, direction: int, fixed_ms: float | None) -> list[tuple[str, float, float]]:
    """Sprites of the lanes at time t: each otter moves at its speed until the finish line, picture index
    from its own picture time (the game counts walk pictures the same way), then stands (idle)."""
    cfg = config.GAIT_PREVIEW
    side = 'r' if direction > 0 else 'l'
    x0 = 0.0 if direction > 0 else cfg['laneTiles']
    items = []
    for i, ln in enumerate(plan):
        dist = min(ln['speed'] * t_ms / 1000.0, cfg['laneTiles'])
        if dist < cfg['laneTiles']:
            ms = fixed_ms or ln['matchedMs']
            sid = f'unit/otterB3/{ln["gait"]}{int(t_ms // ms) % GAME_FRAMES}_{side}'
        else:
            sid = f'unit/otterB3/idle0_{side}'
        items.append((sid, x0 + direction * dist, i * cfg['laneGap']))
    return items


def gait_speed_frames(bank: SpriteBank, plan: list[dict], fixed_ms: float | None,
                      directions: tuple[int, ...] = (1, -1)) -> tuple[list[Image.Image], list[int]]:
    """The lanes racing over the same dirt at zoom 32, one scene per direction (+1 right, -1 left), a frame
    every tickMs, the last frame of each scene held holdMs."""
    cfg = config.GAIT_PREVIEW
    L, gap, tick = cfg['laneTiles'], cfg['laneGap'], cfg['tickMs']
    win = (-0.9, 1.45, L + 1.8, 1.45 + gap * (len(plan) - 1) + 0.5)
    zoom = 32
    s_px = zoom * chb.DPR
    frames, durations = [], []
    t_end = max(L / ln['speed'] for ln in plan) * 1000.0
    n = int(math.ceil(t_end / tick)) + 1
    mode = ('그림 넘김 = 지금 게임 그대로(0.11초 고정) — 참고용' if fixed_ms else
            '그림 넘김 = 보폭에 맞춤(단, GIF는 한 장 20ms보다 빨리 못 넘김)')
    label_w = 330
    for direction in directions:
        scene = '오른쪽으로 이동' if direction > 0 else '왼쪽으로 이동'
        for i in range(n):
            t = i * tick
            im = panel(bank, lane_items(plan, t, direction, fixed_ms), zoom, win)[0]
            d = ImageDraw.Draw(im, 'RGBA')
            for xl in (0.0, L):  # start / finish lines on the ground, behind lane 1 to in front of lane 3
                xp = (xl - win[0]) * s_px
                d.line([(xp, (win[1] - 0.3) * s_px), (xp, (win[1] + gap * (len(plan) - 1) + 0.3) * s_px)],
                       fill=(255, 255, 255, 90), width=2)
            col = Image.new('RGB', (label_w, im.height), BG)
            dc = ImageDraw.Draw(col)
            for k, ln in enumerate(plan):
                yk = (win[1] + k * gap) * s_px - 52
                ms = fixed_ms or ln['matchedMs']
                slip = ln['slipFixed'] if fixed_ms else ln['slipMatched']
                dc.text((8, yk), f'{ln["label"]} ×{num1(ln["mult"])} · {num1(ln["speed"])}타일/초', font=font(17), fill=INK)
                gait_name = '걷기 B' if ln['gait'] == 'walk' else "뛰기 A'"
                dc.text((8, yk + 24), f'{gait_name}  그림 1장 {ms:.0f}ms',
                        font=font(14), fill=INK2)
                dc.text((8, yk + 44), f'안 미끄러지려면 {ln["needMs"]:.1f}ms · 발 미끄러짐 {slip:.1f}배',
                        font=font(14), fill=WARN if slip > 1.05 else INK2)
            fr = hstack([col, im], 0)
            frames.append(gif_title(fr, f'속도 체감 — 같은 흙바닥 · 줌 32 · {scene} · {t / 1000:.2f}초', mode,
                                    '※ 속도 숫자는 가정값 — 게임 규칙 미확정 (OQ-335 임시 배율 0.8 · 1.0 · 1.3 / '
                                    '뛰기 1.25 vs 1.3 비교)'))
            durations.append(tick)
        durations[-1] = cfg['holdMs']
    return frames, durations


def review_aim(bank: SpriteBank, shots: dict, report: dict, path: str) -> str:
    margin, gap = 22, 16
    st_, aim = report['stretch'], report['aim']
    old = hstack([pair_panel(bank, 'unit/aimB2/aim0', 64), pair_panel(bank, 'unit/aimB2/aim1', 64)], 10)
    old32 = hstack([pair_panel(bank, 'unit/aimB2/aim0', 32), pair_panel(bank, 'unit/aimB2/aim1', 32)], 10)
    new = hstack([pair_panel(bank, 'unit/otterB3/aim0', 64), pair_panel(bank, 'unit/otterB3/aim1', 64)], 10)
    new32 = hstack([pair_panel(bank, 'unit/otterB3/aim0', 32), pair_panel(bank, 'unit/otterB3/aim1', 32)], 10)
    rec = hstack([pair_panel(bank, 'unit/otterB3/aimR', 32)], 10)

    def close(key, h=300):
        c = chb2.rgba_on_bg(shots['closeups'][key])
        return c.resize((int(c.width * h / c.height), h), Image.LANCZOS)
    old_c = hstack([close('aimB2_0'), close('aimB2_1')], 6)
    new_c = hstack([close('aim0_r'), close('aim1_r'), close('aim0_l')], 6)
    r0, r1 = aim['aim0_r']['reach'], aim['aim1_r']['reach']
    l0 = aim['aim0_l']['reach']
    stretch_max = max(v['stretch'] for key in ('aim0_r', 'aim1_r', 'aim0_l', 'aim1_l')
                      for v in aim[key]['reach'].values())
    gaps = max(v['gap'] for key in ('aim0_r', 'aim1_r', 'aim0_l', 'aim1_l') for v in aim[key]['reach'].values())
    checks = ['(b) 총이 볼 · 어깨 높이에 붙어 "견착하고 쏘는" 모습으로 보이나요? ((a)는 배 높이 = 들고 있기)',
              f'두 손이 모두 총에 닿아 있나요? (손바닥 ~ 잡는 곳 최대 틈 {gaps:.3f}타일 = 줌 32에서 {gaps * 32:.1f}px)'
              ' — 확대는 rifle_check.webp',
              '왼쪽 보기도 총이 볼 높이에 있고 몸에 가려지지 않나요? (왼쪽 보기는 자세를 거울처럼 뒤집음: 왼손잡이)',
              f'팔 늘리기 속임수(최대 {config.AIM_B3["maxStretch"]}배, 실제 최대 {stretch_max:.2f}배)가 티 나나요?']
    info_a = (f'PR #46 조준 그대로 · 총구 높이 {aim["aimB2_0_r"]["boreHeight"]:.2f}타일 · 받침손 ~ 총 앞손잡이 '
              f'{aim["aimB2_0_r"]["leftHandToFrontGrip"]:.2f}타일 떨어짐 · 옆구리 p99 {st_["aimB2_0_r"]["p99"]:.2f}배')
    info_b = (f'총구 높이 {aim["aim0_r"]["boreHeight"]:.2f}타일(머리 꼭대기 {aim["aim0_r"]["headHeight"]:.2f}) · '
              f'팔 늘림 총손 {r0["gun"]["stretch"]:.2f} / 받침손 {r0["support"]["stretch"]:.2f}배 '
              f'(왼쪽 {l0["gun"]["stretch"]:.2f} / {l0["support"]["stretch"]:.2f}) · '
              f'옆구리 p99 aim0 {st_["aim0_r"]["p99"]:.2f} / aim1 {st_["aim1_r"]["p99"]:.2f}배')
    blocks = [('(a)', '이전 조준 (PR #46) — 총이 배 높이: "들고 있기"', info_a, old, old32, old_c),
              ('(b)', '새 견착 조준 — aim0 견착 · aim1 반동', info_b, new, new32, new_c)]
    W = margin * 2 + max(b[3].width + gap + b[5].width for b in blocks)
    head_h = 54 + 26 + 22 * len(checks) + 12
    rows_h = [66 + 22 + b[3].height + 30 + b[4].height + gap for b in blocks]
    H = head_h + sum(rows_h) + 66 + rec.height + 40 + margin
    im, d = sheet(W, H)
    y = chb2.header(d, margin, '조준 비교 — PR #46 "들고 있기" vs 새 견착 조준 · 게임 크기 + 2배 확대', checks)
    for (n, title, info, p64, p32, cl), h in zip(blocks, rows_h):
        badge(d, margin, y, n, title, 34, info)
        yy = y + 66
        d.text((margin, yy), '줌 64 · aim0(견착 유지) 오른쪽/왼쪽   |   aim1(반동) 오른쪽/왼쪽', font=font(14), fill=INK3)
        im.paste(p64, (margin, yy + 22))
        x = margin + p64.width + gap
        d.text((x, yy), '2배 확대 — ' + ('aim0 · aim1 (오른쪽)' if n == '(a)' else 'aim0 · aim1 (오른쪽) · aim0 (왼쪽)'),
               font=font(14), fill=INK3)
        im.paste(cl, (x, yy + 22))
        yy += 22 + p64.height + 8
        d.text((margin, yy), '줌 32 (휴대폰 기본)', font=font(14), fill=INK3)
        im.paste(p32, (margin, yy + 22))
        y += h
    badge(d, margin, y, '※', '참고용 3번째 장면 — 회복 자세(반동의 35%만 남김) · 게임 미반영 · 줌 32', 34,
          'aim_recoil3.gif에서 aim0 → aim1 → 회복 → aim0 순서로 볼 수 있음')
    im.paste(rec, (margin, y + 66))
    return save_webp(im, path)


def tick_ages(total_ms: int, tick_ms: int) -> list[tuple[int, int]]:
    """(age, duration) GIF steps covering total_ms: every step at least tick_ms long (browsers show delays of 10 ms or
    less as 100 ms), a short remainder added to the last step. 90 / 20 -> (0, 20) (20, 20) (40, 20) (60, 30)."""
    steps = [[a, tick_ms] for a in range(0, total_ms, tick_ms)]
    rem = total_ms - steps[-1][0]
    if rem < tick_ms and len(steps) > 1:
        steps.pop()
        steps[-1][1] += rem
    else:
        steps[-1][1] = rem
    return [(a, d) for a, d in steps]


def aim_recoil_frames(bank: SpriteBank, with_recover: bool) -> tuple[list[Image.Image], list[int]]:
    """The game's way: aim0 held; a shot shows aim1 for recoilMs with the body shoved back recoilTiles (decaying
    linearly to 0, drawList.ts), then aim0 again; one shot per carbine cycle. with_recover: the reference 3rd
    picture (aimR) for recoverMs after aim1 (not in the game)."""
    cfg = config.AIM_PREVIEW
    frames, durations = [], []
    title = '조준 미리보기 — 게임과 같은 방식' if not with_recover else '조준 미리보기 (참고용 · 게임 미반영) — 회복 장면 추가'
    sub = (f'aim0 유지 → 발사: aim1 {cfg["recoilMs"]}ms + 몸이 {cfg["recoilTiles"]}타일 뒤로 밀렸다 돌아옴 → aim0 · '
           f'카빈 연사 템포 {cfg["cycleMs"] / 1000:.1f}초마다 1번(3발 동시)')
    if with_recover:
        sub = f'aim0 → aim1 {cfg["recoilMs"]}ms → 회복 {cfg["recoverMs"]}ms → aim0 · 나머지는 게임과 같음'

    def frame(key: str, push: float, label: str) -> Image.Image:
        p64 = pair_panel(bank, f'unit/otterB3/{key}', 64, push)
        p32 = pair_panel(bank, f'unit/otterB3/{key}', 32, push)
        tag(p64, '줌 64', 13)
        tag(p32, '줌 32', 13)
        return gif_title(hstack([p64, p32], 12), title, sub, label)
    frames.append(frame('aim0', 0.0, 'aim0 · 견착 유지'))
    durations.append(600)
    for c in range(cfg['cycles']):
        for age, dur in tick_ages(cfg['recoilMs'], cfg['tickMs']):
            push = cfg['recoilTiles'] * (1.0 - age / cfg['recoilMs'])
            frames.append(frame('aim1', push, f'발사 {c + 1}/{cfg["cycles"]} · aim1 반동 · 밀림 {push:.3f}타일'))
            durations.append(dur)
        rest = cfg['cycleMs'] - cfg['recoilMs']
        if with_recover:
            frames.append(frame('aimR', 0.0, '회복 자세 (참고용)'))
            durations.append(cfg['recoverMs'])
            rest -= cfg['recoverMs']
        frames.append(frame('aim0', 0.0, 'aim0 · 견착 유지 (다음 발사까지)'))
        durations.append(rest)
    return frames, durations


def ring(d: ImageDraw.ImageDraw, p, r: float, col, width: int = 3, fill=None) -> None:
    d.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), outline=col, width=width, fill=fill)


def review_rifle(bank: SpriteBank, shots: dict, report: dict, path: str) -> str:
    """The rifle at each face count (game size + close-up, difference from the original), its size against the
    sheet, and where the otter's hands are on it."""
    margin, gap = 22, 14
    cfg = config.RIFLE
    win = (-0.55, 0.62, 1.1, 0.7)
    base = None
    cells = []
    diffs = {}
    for faces in cfg['faceCandidates']:
        p64 = panel(bank, [(f'rifle/f{faces}', 0.0, 0.0)], 64, win)[0]
        p32 = panel(bank, [(f'rifle/f{faces}', 0.0, 0.0)], 32, win)[0]
        a = np.asarray(p64, dtype=np.float32)
        if base is None:
            base = a
        diffs[faces] = round(float(np.abs(a - base).mean()), 2)
        c = chb2.rgba_on_bg(shots['closeups'][f'rifle{faces}'])
        c = c.resize((p64.width, int(c.height * p64.width / c.width)), Image.LANCZOS)
        rep = report['rifle'][str(faces)]
        chosen = faces == cfg['faces']
        head = text_block([(f'{rep["facesOut"]:,}면' + ('  ← 선택' if chosen else ''), 18, WARN if chosen else INK),
                           (f'원본과 차이 {diffs[faces]:.2f}', 14, INK2)], p64.width)
        cells.append(vstack([head, c, p64, p32], 4))
    report['rifleDiff'] = diffs
    rifles = hstack(cells, gap)
    # size against the sheet's pose 1 + the hands on the rifle (aim0 close-ups, both views)
    src = Image.open(os.path.join(BIBLE, 'aim_pose_sheet.png')).convert('RGB')
    w, h = src.size
    pose1 = src.crop((int(w * 0.0), int(h * 0.15), int(w * 0.29), int(h * 0.75)))
    hand_ims = []
    for key in ('aim0_r', 'aim0_l'):
        c = chb2.rgba_on_bg(shots['closeups'][key])
        d = ImageDraw.Draw(c)
        hp = shots['holds'][key]
        r = max(8.0, c.width / 40)
        ring(d, hp['grip'], r, (255, 80, 70))
        ring(d, hp['gunHand'], r / 3, (255, 80, 70), fill=(255, 80, 70))
        ring(d, hp['fore'], r, (90, 170, 255))
        ring(d, hp['supportHand'], r / 3, (90, 170, 255), fill=(90, 170, 255))
        hand_ims.append(c)
    hh = 360
    pose1 = pose1.resize((int(pose1.width * hh / pose1.height), hh), Image.LANCZOS)
    hand_ims = [i.resize((int(i.width * hh / i.height), hh), Image.LANCZOS) for i in hand_ims]
    bottom = hstack([pose1] + hand_ims, gap)
    rr = report['rifle'][str(cfg['faces'])]
    ratio_len = rr['lengthTiles'] / report['otterHeightTiles']
    ratio_h = rr['heightTiles'] / report['otterHeightTiles']
    checks = [f'게임 크기(줌 64 · 32)에서 {cfg["faces"]:,}면 총이 원본(99,804면)과 같은 모양으로 보이나요? 더 줄이면 어디부터 무너지나요?',
              f'총 크기: 설계도 1번은 길이 {cfg["sheetLengthRatio"]:.2f} · 높이 {cfg["sheetHeightRatio"]:.3f} (수달 키 대비) → '
              f'만든 총 {ratio_len:.2f} · {ratio_h:.3f} (Tripo 총이 더 뭉툭해 두 비율의 중간으로 맞춤)',
              '빨강 고리 = 총 손잡이 · 빨강 점 = 총 쥔 손 / 파랑 고리 = 받침손 잡는 곳 · 파랑 점 = 받침손 — 점이 고리 안에 있나요?',
              '총의 쇠 질감(텍스처)이 살아 있고, 눈처럼 반짝이는 점이 생기지 않았나요?']
    W = margin * 2 + max(rifles.width, bottom.width)
    head_h = 54 + 26 + 22 * len(checks) + 12
    H = head_h + 66 + rifles.height + gap + 66 + bottom.height + margin
    im, d = sheet(W, H)
    y = chb2.header(d, margin, '소총 확인 — Tripo 총(텍스처 보존 입고) · 면 수 줄이기 · 크기 · 손 위치', checks)
    badge(d, margin, y, '①', '면 수 줄이기 — 2배 확대 / 줌 64 / 줌 32 (왼쪽이 원본)', 34,
          f'원본 {report["rifle"][str(cfg["faceCandidates"][0])]["facesIn"]:,}면 · 텍스처 3장(색 · 거칠기/금속 · 노멀) 그대로 · '
          '차이 = 줌 64 그림에서 원본과의 평균 색 차이(0~255, 작을수록 같음)')
    im.paste(rifles, (margin, y + 66))
    y += 66 + rifles.height + gap
    badge(d, margin, y, '②', '설계도 1번(왼쪽) vs 새 견착 aim0 오른쪽 / 왼쪽 보기 — 손 위치 표시', 34,
          f'개머리판 = 총 쥔 쪽 어깨 관절에서 {config.AIM_B3["buttFromShoulder"]} 타일(안쪽, 앞, 위)')
    im.paste(bottom, (margin, y + 66))
    return save_webp(im, path)


GAME_IDS = ['idle0'] + [f'walk{k}' for k in range(GAME_FRAMES)] + [f'run{k}' for k in range(GAME_FRAMES)] + \
    ['aim0', 'aim1']


def review_game_set(bank: SpriteBank, report: dict, path: str) -> str:
    margin, gap = 22, 14
    rows = []
    for side, name in (('r', '오른쪽 보기'), ('l', '왼쪽 보기')):
        cells = []
        for gid in GAME_IDS:
            c = solo(bank, f'unit/otterB3/{gid}_{side}', 64, sockets=True)
            cells.append(vstack([text_block([(gid, 15, INK)], c.width, 2), c], 2))
        rows.append((name, hstack(cells, 6)))
    r32 = hstack([solo(bank, f'unit/otterB3/{gid}_r', 32) for gid in GAME_IDS], 6)
    checks = ['이름 규칙: unit/otterB3/<동작><번호>_<r|l> — idle 1 · walk(걷기 B) 4 · run(뛰기 A\') 4 · aim 2(견착 · 반동)',
              '소켓 점: 초록 = 발(그림자 · 위치 기준) · 파랑 = 머리(말풍선 · 표시) · 빨강 = 총구(조준 그림에만, 총알이 나가는 곳)',
              'run0~3은 이름만 붙였습니다 — 게임 코드는 아직 뛰기를 모름(어떤 상황에 뛰는지는 기획 안건)',
              f'tools/art/build/character-b3/game_set/ 에만 있음 — public/art · 게임 코드는 그대로 (스프라이트 {len(GAME_IDS) * 2}장)']
    W = margin * 2 + max(r[1].width for r in rows)
    head_h = 54 + 26 + 22 * len(checks) + 12
    H = head_h + sum(66 + r[1].height + gap for r in rows) + 66 + r32.height + margin
    im, d = sheet(W, H)
    y = chb2.header(d, margin, '게임 규격 1벌 — 수달 B3 (실험 폴더에만, 게임 미반영) · 줌 64 + 소켓', checks)
    for n, (name, row) in zip(('①', '②'), rows):
        badge(d, margin, y, n, name, 34, '')
        im.paste(row, (margin, y + 66))
        y += 66 + row.height + gap
    badge(d, margin, y, '③', '줌 32 · 오른쪽 보기 (휴대폰 기본 크기)', 34, '')
    im.paste(r32, (margin, y + 66))
    return save_webp(im, path)


# ---------------------------------------------------------------------------------------------------------------
# 7. the game-format set (build/character-b3/game_set: sprites + sprites.json with sockets; nothing in public/)
# ---------------------------------------------------------------------------------------------------------------


def export_game_set(bank: SpriteBank) -> list[str]:
    shutil.rmtree(GAME, ignore_errors=True)
    meta = {}
    files = []
    for gid in GAME_IDS:
        for side in SIDES:
            sid = f'unit/otterB3/{gid}_{side}'
            meta[sid] = bank.meta[sid]
            for ext in ('.color.png', '.shadow.png'):
                src = os.path.join(BANK, 'sprites', sid + ext)
                dst = os.path.join(GAME, 'sprites', sid + ext)
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copyfile(src, dst)
                files.append(dst)
    path = os.path.join(GAME, 'sprites.json')
    with open(path, 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
    return files + [path]


# ---------------------------------------------------------------------------------------------------------------
# 8. main
# ---------------------------------------------------------------------------------------------------------------


def digest(paths: list[str]) -> dict[str, str]:
    return {os.path.relpath(p, HERE): hashlib.sha256(open(p, 'rb').read()).hexdigest()[:16] for p in sorted(paths)}


def shoot_all() -> tuple[dict, dict]:
    """Every Blender step: the rig (2nd experiment's + head bones + weight tidy), the rifle at each face count, the
    studio shots (a fresh bank)."""
    shutil.rmtree(os.path.join(BANK, 'sprites'), ignore_errors=True)
    os.makedirs(BANK, exist_ok=True)
    report: dict = {}
    height = chb.otter_a_height()
    report['otterHeightTiles'] = round(height, 4)
    rig_path = prepare_rig(height, report)
    log('rig ready', report['headBones'], report['tidyWeights'])
    rifles = {f: ingest_rifle(height, f, report, name=f'{RIFLE_NAME}{f}') for f in config.RIFLE['faceCandidates']}
    log('rifles ingested', {f: r['facesOut'] for f, r in rifles.items()})
    with tempfile.TemporaryDirectory(prefix='chb3_') as tmp:
        shots = studio_session(tmp, rig_path, rifles, report)
    return report, shots


def main(argv: list[str]) -> int:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--review-only', action='store_true',
                    help='rebuild only the review sheets from the last full run (build/character-b3/review_inputs.pkl)')
    a = ap.parse_args(argv)
    t0 = time.time()
    os.makedirs(REVIEW, exist_ok=True)
    inputs = os.path.join(OUT, 'review_inputs.pkl')
    if a.review_only:
        with open(inputs, 'rb') as f:
            report, shots = pickle.load(f)
    else:
        report, shots = shoot_all()
        with open(inputs, 'wb') as f:
            pickle.dump((report, shots), f, protocol=pickle.HIGHEST_PROTOCOL)
    bank = SpriteBank(BANK)
    plan = lane_plan(report)
    report['gaitPreview'] = plan
    paths = [review_run(bank, shots, report, os.path.join(REVIEW, 'run_compare.webp')),
             save_gif_var(run_preview_frames(bank, shots), [config.GAIT_PREVIEW['fixedFrameMs']] * GAME_FRAMES,
                          os.path.join(REVIEW, 'run_preview.gif'))]
    log('run sheets')
    paths.append(save_gif_var(*gait_speed_frames(bank, plan, None), os.path.join(REVIEW, 'gait_speed.gif')))
    paths.append(save_gif_var(*gait_speed_frames(bank, plan, config.GAIT_PREVIEW['fixedFrameMs'], (1,)),
                              os.path.join(REVIEW, 'gait_speed_110ms.gif')))  # reference: the right scene only
    log('gait speed GIFs')
    paths += [review_aim(bank, shots, report, os.path.join(REVIEW, 'aim_compare.webp')),
              save_gif_var(*aim_recoil_frames(bank, False), os.path.join(REVIEW, 'aim_recoil.gif')),
              save_gif_var(*aim_recoil_frames(bank, True), os.path.join(REVIEW, 'aim_recoil3.gif')),
              review_rifle(bank, shots, report, os.path.join(REVIEW, 'rifle_check.webp')),
              review_game_set(bank, report, os.path.join(REVIEW, 'game_set.webp'))]
    game_files = export_game_set(bank)
    sprite_files = [os.path.join(dp, f) for dp, _, fs in os.walk(os.path.join(BANK, 'sprites')) for f in fs]
    report['digest'] = digest(paths + sprite_files + game_files + [os.path.join(BANK, 'sprites.json')])
    report['seconds'] = round(time.time() - t0, 1)
    with open(os.path.join(OUT, 'report.json'), 'w') as f:
        json.dump(report, f, indent=1, default=float, sort_keys=True)
    for p in paths:
        log('wrote', p, os.path.getsize(p) // 1024, 'KiB')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
