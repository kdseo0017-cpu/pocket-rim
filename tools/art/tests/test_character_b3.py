"""
길 B 3차 실험 (실험 단계) tests — run A' · walk B · shouldered aim + recoil (character_b3.py):
  - run A' arm rules (config.RUN, studio/motion.py run_overlay / arm_dirs): elbows bent 70~90°, arms swinging against
    the legs and against each other, shoulders nearly still, bounce on the contacts, every value with a Korean comment
  - two-bone arm IK with the cartoon stretch (motion.arm_ik)
  - stride per cycle (motion.stride_per_cycle) and the picture time that keeps the planted foot still (frame_ms)
  - the previews follow the game's rules (walkFrameMs, recoilMs, recoilTiles, carbine cycle, base speed in src/data)
  - bpy (art venv only): the speed-preview plan, GIF steps, rifle size + placement, the rifle intake twice, the B3
    rig twice (head bones, weight tidy) and the poses on it (run arms, stride, both hands on the rifle, deterministic).
Run:
    tools/art/.venv/bin/python -m unittest discover -s tools/art/tests
"""

from __future__ import annotations

import json
import math
import os
import re
import sys
import tempfile
import unittest

import numpy as np

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

from studio import config, motion  # noqa: E402


def need_bpy():
    try:
        import bpy  # noqa: F401
    except ImportError:
        raise unittest.SkipTest('bpy not available (run with tools/art/.venv/bin/python)')


def angle(a, b) -> float:
    a, b = np.asarray(a, float), np.asarray(b, float)
    return math.degrees(math.acos(np.clip(a @ b / np.linalg.norm(a) / np.linalg.norm(b), -1.0, 1.0)))


def config_block(name: str) -> list[str]:
    """Source lines `'key': value,  # comment` of a top-level dict in studio/config.py (nested dicts included)."""
    src = open(os.path.join(HERE, 'studio', 'config.py'), encoding='utf-8').read()
    block = src[src.index(f'\n{name} = {{') + 1:]
    block = block[:block.index('\n}')]
    return [ln for ln in block.splitlines()[1:] if re.match(r"\s+'\w+':", ln)]


def ts_number(path: str, key: str) -> float:
    """The first `key: <number>` in a src/data TypeScript file."""
    src = open(os.path.join(ROOT, path), encoding='utf-8').read()
    return float(re.search(rf'\b{key}:\s*([0-9.]+)', src).group(1))


# ---------------------------------------------------------------------------------------------------------------
# run A' arm rules
# ---------------------------------------------------------------------------------------------------------------


class RunArms(unittest.TestCase):
    cfg = config.RUN
    phases = np.linspace(0.0, 1.0, 33)[:-1]

    def test_elbows_bent_70_to_90(self):
        for ph in self.phases:
            for bend in motion.run_overlay(ph, self.cfg)['elbow']:
                self.assertGreaterEqual(bend, 70.0)
                self.assertLessEqual(bend, 90.0)

    def test_arms_swing_against_the_legs_and_each_other(self):
        # phase 0 = the left foot planted in front -> the left arm back (+), the right arm forward; reversed at 1/2
        a0 = motion.run_overlay(0.0, self.cfg)['armPitch']
        a5 = motion.run_overlay(0.5, self.cfg)['armPitch']
        self.assertGreater(a0[0], 0.0)
        self.assertLess(a0[1], 0.0)
        self.assertLess(a5[0], 0.0)
        self.assertGreater(a5[1], 0.0)
        for ph in self.phases:
            l, r = motion.run_overlay(ph, self.cfg)['armPitch']
            self.assertAlmostEqual(l + r, -2.0 * self.cfg['armForwardDeg'], places=9)

    def test_forward_arm_bends_more(self):
        o = motion.run_overlay(0.0, self.cfg)  # the right arm is fully forward
        self.assertGreater(o['elbow'][1], o['elbow'][0])

    def test_shoulders_nearly_still_and_lean_forward(self):
        o = motion.run_overlay(0.3, self.cfg)
        self.assertLessEqual(o['shoulderKeep'], 0.15)
        self.assertGreater(o['lean'], 0.0)
        self.assertLess(o['headCounter'], 0.0)  # the head lifts back against the lean (the face stays visible)
        self.assertLess(abs(o['headCounter']), o['lean'])

    def test_bounce_lands_on_each_contact(self):
        b = [motion.run_overlay(ph, self.cfg)['bob'] for ph in (0.0, 0.25, 0.5, 0.75)]
        self.assertAlmostEqual(b[0], 0.0, places=12)
        self.assertAlmostEqual(b[2], 0.0, places=12)
        self.assertAlmostEqual(b[1], self.cfg['bobHeight'], places=12)
        self.assertAlmostEqual(b[3], self.cfg['bobHeight'], places=12)

    def test_tail_swings_and_lags(self):
        ys = np.array([motion.run_overlay(ph, self.cfg)['tailYaw'] for ph in self.phases])
        self.assertTrue(np.all(np.abs(ys[:, 0]) <= np.abs(ys[:, -1]) + 1e-12))  # root -> tip grows
        k = int(np.argmax(ys[:, -1]))
        self.assertGreater(self.phases[k], 0.25)  # the peak comes after a quarter cycle (lag)

    def test_every_value_has_a_korean_comment(self):
        for name, cfg in (('RUN', config.RUN), ('AIM_B3', config.AIM_B3), ('RIFLE', config.RIFLE),
                          ('GAIT_PREVIEW', config.GAIT_PREVIEW), ('AIM_PREVIEW', config.AIM_PREVIEW),
                          ('WEIGHT_TIDY', config.WEIGHT_TIDY), ('HEAD_BONES', config.HEAD_BONES)):
            lines = config_block(name)
            n = len(cfg) + sum(len(v) for v in cfg.values() if isinstance(v, dict))
            self.assertEqual(len(lines), n, name)
            for ln in lines:  # a nested dict's opening line carries its own comment too
                self.assertRegex(ln.split('#', 1)[1] if '#' in ln else '', '[가-힣]', f'{name}: {ln}')


class ArmDirections(unittest.TestCase):
    def test_angles_are_what_they_say(self):
        for side in (1.0, -1.0):
            up, fore = motion.arm_dirs(24.0, 0.0, 80.0, 0.0, side)
            self.assertAlmostEqual(float(np.linalg.norm(up)), 1.0, places=12)
            self.assertAlmostEqual(float(np.linalg.norm(fore)), 1.0, places=12)
            self.assertAlmostEqual(angle(up, (0, 0, -1)), 24.0, places=9)     # out from hanging straight down
            self.assertGreater(up[0] * side, 0.0)                             # toward its own side
            self.assertAlmostEqual(angle(up, fore), 80.0, places=9)           # the elbow bend
            self.assertLess(fore[1], 0.0)                                     # the forearm bends to the front

    def test_swing_back_and_hand_in(self):
        up, _ = motion.arm_dirs(20.0, 30.0, 80.0, 0.0, 1.0)
        self.assertGreater(up[1], 0.0)  # positive pitch = back (+y)
        _, f0 = motion.arm_dirs(20.0, 0.0, 80.0, 0.0, 1.0)
        _, f1 = motion.arm_dirs(20.0, 0.0, 80.0, 12.0, 1.0)
        self.assertLess(f1[0], f0[0])  # turned toward the midline
        self.assertAlmostEqual(angle(f0, f1), 12.0, places=9)

    def test_left_right_mirror(self):
        ul, fl = motion.arm_dirs(18.0, -20.0, 85.0, 10.0, 1.0)
        ur, fr = motion.arm_dirs(18.0, -20.0, 85.0, 10.0, -1.0)
        np.testing.assert_allclose(ul * [-1, 1, 1], ur, atol=1e-12)
        np.testing.assert_allclose(fl * [-1, 1, 1], fr, atol=1e-12)


class ArmIK(unittest.TestCase):
    joint = np.array([0.24, 0.06, 0.41])
    l1, l2 = 0.087, 0.065
    pole = np.array([0.6, 0.25, -1.0])

    def solve(self, target, max_stretch=1.0, min_bend=0.0):
        t = np.asarray(target, float)
        t0 = t.copy()
        ik = motion.arm_ik(self.joint, t, self.l1, self.l2, self.pole, max_stretch, min_bend)
        np.testing.assert_array_equal(t, t0)  # inputs untouched
        return ik

    def test_reachable(self):
        tgt = self.joint + np.array([0.02, -0.11, -0.03])
        ik = self.solve(tgt)
        np.testing.assert_allclose(ik['wrist'], tgt, atol=1e-9)
        self.assertAlmostEqual(float(np.linalg.norm(ik['elbow'] - self.joint)), self.l1, places=9)
        self.assertAlmostEqual(float(np.linalg.norm(ik['wrist'] - ik['elbow'])), self.l2, places=9)
        self.assertEqual(ik['stretch'], 1.0)
        self.assertAlmostEqual(ik['gap'], 0.0, places=9)
        self.assertGreater(float((ik['elbow'] - (self.joint + tgt) / 2) @ self.pole), 0.0)

    def test_cartoon_stretch_then_stop_short(self):
        d = np.array([0.3, -0.8, 0.1]) / np.linalg.norm([0.3, -0.8, 0.1])
        reach = math.sqrt(self.l1 ** 2 + self.l2 ** 2 + 2 * self.l1 * self.l2 * math.cos(math.radians(22.0)))
        ik = self.solve(self.joint + d * reach * 1.2, 1.32, 22.0)
        self.assertAlmostEqual(ik['stretch'], 1.2, places=6)
        self.assertAlmostEqual(ik['gap'], 0.0, places=9)
        self.assertAlmostEqual(float(np.linalg.norm(ik['elbow'] - self.joint)), self.l1 * 1.2, places=9)
        self.assertGreaterEqual(ik['bendDeg'], 22.0 - 1e-6)
        far = self.solve(self.joint + d * reach * 1.5, 1.32, 22.0)
        self.assertEqual(far['stretch'], 1.32)
        self.assertAlmostEqual(far['gap'], reach * (1.5 - 1.32), places=9)


# ---------------------------------------------------------------------------------------------------------------
# stride + picture time
# ---------------------------------------------------------------------------------------------------------------


def in_place_gait(n: int = 32, stride: float = 0.2) -> np.ndarray:
    """Two feet of an in-place cycle: the planted foot slides back at a constant speed for half a cycle, the swing
    foot returns faster (forward), half a cycle apart. Body-relative forward coordinate, (n, 2)."""
    t = np.arange(n) / n
    half = stride / 2.0

    def foot(ph):
        p = ph % 1.0
        return np.where(p < 0.5, half / 2 - half * (p / 0.5), -half / 2 + half * ((p - 0.5) / 0.5))
    return np.column_stack([foot(t), foot(t + 0.5)])


class Stride(unittest.TestCase):
    def test_in_place_cycle(self):
        r = motion.stride_per_cycle(in_place_gait(32, 0.2))
        self.assertAlmostEqual(r['stride'], 0.2, places=9)
        self.assertAlmostEqual(r['backSlip'], 0.0, places=12)
        self.assertEqual(r['switches'], 2)

    def test_sliding_planted_foot_is_reported(self):
        f = in_place_gait(32, 0.2)
        f[5:9, :] = f[5][None, :] + np.arange(4)[:, None] * 0.002  # both feet creep forward for a moment
        r = motion.stride_per_cycle(f)
        self.assertGreater(r['backSlip'], 0.0)

    def test_frame_ms(self):
        self.assertAlmostEqual(motion.frame_ms(0.1, 2.5, 4), 10.0, places=9)
        self.assertAlmostEqual(motion.frame_ms(0.22, 2.0, 4), 27.5, places=9)


class GameRules(unittest.TestCase):
    """The previews must show what the game does (src/data), not numbers of their own."""

    def test_walk_and_recoil_timing(self):
        self.assertEqual(config.GAIT_PREVIEW['fixedFrameMs'], ts_number('src/data/glRendererConfig.ts', 'walkFrameMs'))
        self.assertEqual(config.AIM_PREVIEW['recoilMs'], ts_number('src/data/glRendererConfig.ts', 'recoilMs'))
        self.assertEqual(config.AIM_PREVIEW['recoilTiles'], ts_number('src/data/glRendererConfig.ts', 'recoilTiles'))

    def test_carbine_tempo_and_base_speed(self):
        src = open(os.path.join(ROOT, 'src/data/combatConfig.ts'), encoding='utf-8').read()
        carbine = src[src.index('carbine: {'):]
        ticks = float(re.search(r'cycleTicks:\s*([0-9]+)', carbine).group(1))
        tps = ts_number('src/data/worldConfig.ts', 'ticksPerRealSecond1x')
        self.assertEqual(config.AIM_PREVIEW['cycleMs'], ticks * 1000.0 / tps)
        base = ts_number('src/data/movementConfig.ts', 'baseTilesPerTick') * tps
        self.assertAlmostEqual(config.GAIT_PREVIEW['baseTilesPerSec'], base, places=9)
        work = [ln for ln in config.GAIT_PREVIEW['lanes'] if ln[0] == 'work'][0]
        self.assertEqual(work[3], 1.0)  # 'work' = today's game speed; the other multipliers are OQ-335 assumptions
        # OQ-335 (director, 2026-12-12): rest 0.8 / normal 1.0 / run 1.3 (temporary), 1.25 vs 1.3 side by side
        runs = sorted(ln[3] for ln in config.GAIT_PREVIEW['lanes'] if ln[2] == 'run')
        self.assertEqual(runs, [1.25, 1.3])


# ---------------------------------------------------------------------------------------------------------------
# bpy: character_b3 helpers, the rifle, the rig and the poses
# ---------------------------------------------------------------------------------------------------------------


class B3Helpers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        need_bpy()
        import character_b3
        cls.b3 = character_b3

    def test_gif_steps_never_shorter_than_a_tick(self):
        self.assertEqual(self.b3.tick_ages(90, 20), [(0, 20), (20, 20), (40, 20), (60, 30)])
        self.assertEqual(self.b3.tick_ages(60, 20), [(0, 20), (20, 20), (40, 20)])
        for total in (50, 90, 2110):
            steps = self.b3.tick_ages(total, 20)
            self.assertEqual(sum(d for _, d in steps), total)
            self.assertTrue(all(d >= 20 for _, d in steps))

    def test_lane_plan_and_items(self):
        rep = {'stride': {'walk': {'strideScreen': 0.06}, 'run': {'strideScreen': 0.15}}}
        plan = self.b3.lane_plan(rep)
        cfg = config.GAIT_PREVIEW
        for ln in plan:
            need = motion.frame_ms(ln['strideScreen'], ln['speed'], 4)
            self.assertAlmostEqual(ln['needMs'], round(need, 2))
            self.assertEqual(ln['matchedMs'], max(need, cfg['tickMs']))
            self.assertAlmostEqual(ln['slipFixed'], round(cfg['fixedFrameMs'] / need, 2))
        for ln, lane in zip(plan, cfg['lanes']):
            self.assertAlmostEqual(ln['speed'], cfg['baseTilesPerSec'] * lane[3])
        i_run = [ln['gait'] for ln in plan].index('run')
        run = plan[i_run]
        it = self.b3.lane_items(plan, 0.0, 1, None)
        self.assertEqual([x for _, x, _ in it], [0.0] * len(plan))
        self.assertTrue(all(sid.endswith('0_r') for sid, _, _ in it))
        t = 2.5 * run['matchedMs']  # the third picture of the run lane
        sid, x, y = self.b3.lane_items(plan, t, 1, None)[i_run]
        self.assertEqual(sid, 'unit/otterB3/run2_r')
        self.assertAlmostEqual(x, run['speed'] * t / 1000.0)
        self.assertAlmostEqual(y, i_run * cfg['laneGap'])
        sid, x, _ = self.b3.lane_items(plan, 1e6, -1, 110)[0]  # long after the finish: standing, left view
        self.assertEqual((sid, x), ('unit/otterB3/idle0_l', 0.0))
        sid, _, _ = self.b3.lane_items(plan, 230.0, 1, 110)[1]  # game's fixed 110 ms: 230 ms -> picture 2
        self.assertEqual(sid, 'unit/otterB3/walk2_r')

    def test_rifle_size_is_the_geometric_mean_of_the_sheet(self):
        cfg = config.RIFLE
        ext = (0.124, 1.0, 0.546)  # Tripo glb: length along y, height z
        s = self.b3.rifle_scale(ext, 1.06, cfg)
        length, tall = 1.0 * s, 0.546 * s
        self.assertAlmostEqual(length * tall, 1.06 ** 2 * cfg['sheetLengthRatio'] * cfg['sheetHeightRatio'], places=9)
        self.assertAlmostEqual(length / tall, 1.0 / 0.546, places=9)  # the model's own proportions kept
        self.assertLess(length / 1.06, cfg['sheetLengthRatio'])          # stubbier than the drawing: shorter ...
        self.assertGreater(tall / 1.06, cfg['sheetHeightRatio'])         # ... and taller than the sheet's ratios

    def test_gun_matrix(self):
        rp = {'butt': np.array([0.0, 0.35, 0.18]), 'muzzle': np.array([0.0, -0.35, 0.27])}
        butt = np.array([-0.2, -0.03, 0.5])
        d = np.array([math.sin(math.radians(70)), -math.cos(math.radians(70)), 0.0])
        G = np.array(self.b3.gun_matrix(rp, butt, d, 12.0))  # a Blender Matrix: single precision
        R = G[:3, :3]
        np.testing.assert_allclose(R.T @ R, np.eye(3), atol=1e-6)
        self.assertAlmostEqual(float(np.linalg.det(R)), 1.0, places=6)
        np.testing.assert_allclose(R @ rp['butt'] + G[:3, 3], butt, atol=1e-6)
        barrel = R @ np.array([0.0, -1.0, 0.0])  # rifle-local -y = toward the muzzle
        self.assertAlmostEqual(math.degrees(math.asin(barrel[2])), 12.0, places=4)
        np.testing.assert_allclose(barrel[:2] / np.linalg.norm(barrel[:2]), d[:2], atol=1e-6)
        self.assertGreater((R @ np.array([0.0, 0.0, 1.0]))[2], 0.9)  # upright

    def test_vertex_share_and_segment_distance(self):
        faces = [[0, 1, 2], [1, 2, 3], [2, 3, 4]]
        w = self.b3.vertex_share(5, faces, np.array([True, False, False]))
        np.testing.assert_allclose(w, [1.0, 0.5, 1 / 3, 0.0, 0.0])
        p = np.array([[0.0, 1.0, 0.0], [2.0, 0.0, 0.0], [-1.0, 0.0, 0.0]])
        np.testing.assert_allclose(self.b3.seg_dist(p, (0, 0, 0), (1, 0, 0)), [1.0, 1.0, 1.0])


class RifleIntake(unittest.TestCase):
    """The Tripo rifle through the texture-keeping intake, twice: same faces, same size, textures kept."""

    @classmethod
    def setUpClass(cls):
        need_bpy()

    def test_intake_twice(self):
        import character_b3 as b3
        runs = []
        for _ in range(2):
            with tempfile.TemporaryDirectory(prefix='chb3_test_') as tmp:
                rep = b3.ingest_rifle(1.06, config.RIFLE['faces'], None, 'probeRifle', out_dir=tmp)
            runs.append(json.dumps({k: rep[k] for k in ('facesIn', 'facesOut', 'tilesPerUnit', 'extentTiles')},
                                   sort_keys=True, default=float))
            self.assertGreater(rep['facesIn'], 90000)
            self.assertLessEqual(abs(rep['facesOut'] - config.RIFLE['faces']), 0.02 * config.RIFLE['faces'])
            self.assertEqual(set(rep['textures']), {'base', 'rm', 'normal'})
            want = 1.06 ** 2 * config.RIFLE['sheetLengthRatio'] * config.RIFLE['sheetHeightRatio']
            self.assertAlmostEqual(rep['lengthTiles'] * rep['heightTiles'], want, delta=want * 0.01)
        self.assertEqual(runs[0], runs[1])


class RigAndPoses(unittest.TestCase):
    """The B3 rig built twice (same head bones, same weight tidy), then on it: the run's arms, the strides, both
    hands on the rifle, the side stretch improved over the swagger, the same mesh for the same pose."""

    @classmethod
    def setUpClass(cls):
        need_bpy()
        import character_b as chb
        import character_b3 as b3
        cls.b3 = b3
        cls.tmp = tempfile.TemporaryDirectory(prefix='chb3_rig_')
        cls.height = chb.otter_a_height()
        cls.reports = []
        for k in range(2):
            rep = {}
            out = os.path.join(cls.tmp.name, str(k))
            os.makedirs(out)
            cls.path = b3.prepare_rig(cls.height, rep, out_dir=out)
            cls.reports.append(rep)
        rifle = b3.ingest_rifle(cls.height, config.RIFLE['faces'], None, 'probeRifle', out_dir=cls.tmp.name)
        cls.rp = {k: b3.rifle_point(rifle, config.RIFLE[k]) for k in ('muzzle', 'butt', 'grip', 'foreFrom', 'foreTo')}

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def studio_rig(self, tmp):
        from studio.blender_studio import Studio
        st = Studio(tmp, float(config.ANGLES[0]))
        return st, self.b3.Rig(st, self.path)

    def test_rig_twice(self):
        a, b = self.reports
        for key in ('headBones', 'sideFaces', 'tidyWeights'):
            self.assertEqual(json.dumps(a[key], sort_keys=True), json.dumps(b[key], sort_keys=True), key)
        self.assertEqual(set(a['headBones']), {'helmet', 'earL', 'earR'})
        self.assertGreater(a['sideFaces'], 1000)
        self.assertTrue(all(v > 0 for v in a['tidyWeights'].values()))

    def test_poses(self):
        import bpy
        import character_b2 as chb2
        b3 = self.b3
        with tempfile.TemporaryDirectory(prefix='chb3_pose_') as tmp:
            st, rig = self.studio_rig(tmp)
            # run A': elbows 70~92° measured on the rig (hand-in adds a little), shoulders far stiller than the swagger
            frames = {g: [] for g in ('run', 'swagger')}
            p99 = {g: [] for g in ('run', 'swagger')}
            for g in frames:
                for k in range(4):
                    me, _info = b3.gait_mesh(rig, g, k / 4)
                    frames[g].append(b3.arm_metrics(rig))
                    p99[g].append(chb2.stretch_report(rig, me)['p99'])
                    bpy.data.meshes.remove(me)
            run, sw = b3.gait_summary(frames['run']), b3.gait_summary(frames['swagger'])
            self.assertGreaterEqual(run['bendDeg'][0], 70.0)
            self.assertLessEqual(run['bendDeg'][1], 92.0)
            self.assertLess(run['shoulderTravel'], 0.5 * sw['shoulderTravel'])
            self.assertLess(max(p99['run']), max(p99['swagger']))
            # arms against the legs on the real rig: phase 0 = left foot forward -> left hand behind the right hand
            b3.pose_run(rig, 0.0)
            rig.update()
            lh, rh = (rig.bone_world(b3.B + s + 'Hand') for s in ('Left', 'Right'))
            lf, rf = (rig.bone_world(b3.B + s + 'Foot') for s in ('Left', 'Right'))
            self.assertLess(lf[1], rf[1])   # the left foot in front (-y)
            self.assertGreater(lh[1], rh[1])  # the left hand behind
            # strides: the run covers more than twice the walk, no backward slip
            walk, runs = b3.measure_stride(rig, 'walk'), b3.measure_stride(rig, 'run')
            self.assertGreater(runs['strideOwn'], 2.0 * walk['strideOwn'])
            self.assertEqual(walk['backSlipOwn'], 0.0)
            self.assertEqual(runs['backSlipOwn'], 0.0)
            # shouldered aim: both palms on the rifle, the stretch within the cap, the muzzle at the cheek, recoil up
            rp = self.rp
            for side in (1, -1):
                G0, a0 = b3.pose_aim_b3(rig, rp, side, 0.0)
                for hand in a0['reach'].values():
                    self.assertLessEqual(hand['stretch'], config.AIM_B3['maxStretch'] + 1e-9)
                    self.assertLess(hand['gap'], 0.02)
                head = rig.bone_world(b3.B + 'HeadTop_End')[2]
                self.assertGreater(a0['boreHeight'], 0.5)
                self.assertLess(a0['boreHeight'], head)
                _G1, a1 = b3.pose_aim_b3(rig, rp, side, 1.0)
                self.assertGreater(a1['boreHeight'], a0['boreHeight'] + 0.05)
            # deterministic: the same pose twice gives the same mesh
            cos = []
            for _ in range(2):
                b3.pose_run(rig, 0.25)
                me, _ = rig.frozen_at(ground=False)
                co = np.empty(len(me.vertices) * 3)
                me.vertices.foreach_get('co', co)
                cos.append(co)
                bpy.data.meshes.remove(me)
            np.testing.assert_array_equal(cos[0], cos[1])


if __name__ == '__main__':
    unittest.main()
