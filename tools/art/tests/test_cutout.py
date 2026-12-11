"""
Tests for the character cutout experiment (tools/art/cutout.py) on synthetic sheets: key / trim / clean-up, outline
check, pose split, placement, shading direction (mirror first, then shade), ground shadows, palette, determinism.
Run:  tools/art/.venv/bin/python -m unittest discover -s tools/art/tests
"""

from __future__ import annotations

import hashlib
import math
import os
import sys
import tempfile
import unittest

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import cutout as C  # noqa: E402
from studio import config  # noqa: E402
from studio.palette import rgb as pal  # noqa: E402

try:
    import ingest  # noqa: F401  (imports bpy: the palette tests need the art venv)
    HAVE_INGEST = True
except Exception:  # pragma: no cover - outside the art venv
    HAVE_INGEST = False

MAGENTA = np.array(C.KEY_RGB, dtype=np.float32)
FUR = np.array(pal('otterFurMid'), dtype=np.float32)


def disc(h: int, w: int, cy: float, cx: float, r: float) -> np.ndarray:
    """Anti-aliased disc coverage (0..1)."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return np.clip(r - np.hypot(yy + 0.5 - cy, xx + 0.5 - cx) + 0.5, 0.0, 1.0)


def sheet(cov: np.ndarray, colour, seed: int = 0, noise: float = 6 / 255) -> np.ndarray:
    """Magenta sheet with JPG-like background noise and `colour` mixed in by coverage."""
    rng = np.random.default_rng(seed)
    bg = MAGENTA + rng.uniform(-noise, noise, cov.shape + (3,)).astype(np.float32)
    col = np.broadcast_to(np.asarray(colour, dtype=np.float32), cov.shape + (3,))
    return np.clip(bg * (1 - cov[..., None]) + col * cov[..., None], 0, 1)


def spill(rgb: np.ndarray) -> np.ndarray:
    return np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]


class Key(unittest.TestCase):
    def setUp(self):
        self.cov = disc(80, 80, 40, 40, 20)
        self.img = sheet(self.cov, FUR)

    def test_background_transparent_core_opaque_soft_edge(self):
        rgb, a = C.key_sheet(self.img)
        far = disc(80, 80, 40, 40, 26) == 0
        self.assertEqual(float(a[far].max()), 0.0)
        self.assertTrue(np.all(a[disc(80, 80, 40, 40, 16) == 1] == 1.0))
        self.assertTrue(((a > 0.05) & (a < 0.95)).any())

    def test_no_magenta_survives(self):
        rgb, a = C.key_sheet(self.img)
        self.assertLessEqual(float(spill(rgb)[a > 0].max()), C.CUTOUT['spillMax'] + 1e-6)

    def test_jpg_chroma_bleed_inside_the_edge_is_cleaned(self):
        # JPG 4:2:0 chroma: a pink tint 1-2 px inside the boundary, luma intact
        img = self.img.copy()
        ring = (disc(80, 80, 40, 40, 20) == 1) & (disc(80, 80, 40, 40, 18) < 1)
        img[ring] = np.clip(img[ring] + np.array([0.03, -0.04, 0.17]), 0, 1)
        self.assertGreater(float(spill(img)[ring].max()), C.CUTOUT['spillMax'])
        rgb, a = C.key_sheet(img)
        np.testing.assert_allclose(rgb[ring & (a > 0)], np.broadcast_to(FUR, rgb[ring & (a > 0)].shape), atol=1e-6)

    def test_edge_trimmed_by_one_pixel(self):
        _, a0 = C.key_sheet(self.img, dict(C.CUTOUT, trimPx=0))
        _, a1 = C.key_sheet(self.img)
        r0 = math.sqrt((a0 > 0.5).sum() / math.pi)
        r1 = math.sqrt((a1 > 0.5).sum() / math.pi)
        self.assertAlmostEqual(r0 - r1, 1.0, delta=0.35)


class Outline(unittest.TestCase):
    def test_detects_and_strips_a_drawn_outline(self):
        cov = disc(90, 90, 45, 45, 30)
        img = sheet(cov, FUR)
        rgb, a = C.key_sheet(img)
        self.assertEqual(C.dark_rim_px(rgb, a), 0)
        dark = (disc(90, 90, 45, 45, 30) > 0) & (disc(90, 90, 45, 45, 27) < 1)
        img2 = img.copy()
        img2[dark] = img2[dark] * 0.0 + np.array([0.08, 0.05, 0.04]) * cov[dark][:, None] + \
            MAGENTA * (1 - cov[dark][:, None])
        rgb2, a2 = C.key_sheet(img2)
        w = C.dark_rim_px(rgb2, a2)
        self.assertGreaterEqual(w, 1)
        stripped = C.strip_rim(a2, w)
        self.assertLess((stripped > 0.5).sum(), (a2 > 0.5).sum())


class Split(unittest.TestCase):
    def test_poses_overlapping_in_x_split_by_components(self):
        h, w = 120, 200
        stand = disc(h, w, 45, 60, 30)                 # x 30..90
        lie = np.maximum(disc(h, w, 95, 110, 22), disc(h, w, 95, 140, 22))   # x 88..162 (overlaps stand on x)
        whisker = disc(h, w, 70, 167, 4)               # loose island next to the lying pose
        speck = disc(h, w, 10, 190, 1.2)               # JPG speck
        cov = np.clip(stand + lie + whisker + speck, 0, 1)
        _, a = C.key_sheet(sheet(cov, FUR))
        poses = C.split_poses(a, 2)
        self.assertEqual(len(poses), 2)
        core_s = disc(h, w, 45, 60, 28) == 1                               # inside the 1 px trim
        core_l = np.maximum(disc(h, w, 95, 110, 20), disc(h, w, 95, 140, 20)) == 1
        self.assertTrue(np.all(poses[0][core_s] == 1.0))                   # left = standing
        self.assertEqual(float(poses[0][lie > 0].max()), 0.0)
        self.assertTrue(np.all(poses[1][core_l] == 1.0))
        self.assertEqual(float(poses[1][stand > 0].max()), 0.0)
        self.assertGreater(float(poses[1][whisker > 0.99].max()), 0.99)   # island joined the nearest pose
        self.assertEqual(float(max(p[speck > 0.5].max() for p in poses)), 0.0)


def standing_alpha(h: int = 220, w: int = 160) -> np.ndarray:
    """A head + body + tail-to-the-left blob (the otter's layout)."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    head = np.hypot((yy - 55) / 38, (xx - 95) / 40) < 1
    body = np.hypot((yy - 130) / 60, (xx - 90) / 42) < 1
    tail = (np.abs(yy - 165 + (xx - 20) * 0.25) < 10) & (xx > 15) & (xx < 90)
    feet = np.hypot((yy - 190) / 12, (np.abs(xx - 90) - 18) / 16) < 1
    return (head | body | tail | feet).astype(np.float32)


class Placement(unittest.TestCase):
    def test_height_matches_the_baked_otter_and_toes_sit_below_the_anchor(self):
        a = standing_alpha()
        top, bottom = C.silhouette_extent(a)
        target, toe = 133, 12
        s = target / (bottom - top)
        anchor = C.foot_anchor(a, toe / s)
        prem = np.concatenate([np.ones(a.shape + (3,), np.float32) * a[..., None], a[..., None]], -1)
        out, (ax, ay) = C.to_frame(prem, anchor, s * config.DEV_SCALE, config.DEV_SCALE)
        self.assertEqual(ax % config.DEV_SCALE, 0)
        self.assertEqual(ay % config.DEV_SCALE, 0)
        m = C.box_down(out, config.DEV_SCALE)
        t, b = C.silhouette_extent(m[..., 3])
        self.assertLessEqual(abs((b - t) - target), 1)
        self.assertLessEqual(abs((b - ay // config.DEV_SCALE) - toe), 1)
        self.assertAlmostEqual(anchor[0], 90.0, delta=1.0)  # centre of the two feet

    def test_mirror_moves_the_anchor(self):
        img = np.zeros((10, 30), np.float32)
        _, (ax, ay) = C.mirror(img, (7.0, 9.0))
        self.assertEqual((ax, ay), (23.0, 9.0))


class Shading(unittest.TestCase):
    @staticmethod
    def sides(sun: np.ndarray, a: np.ndarray) -> tuple[float, float]:
        ys, xs = np.nonzero(a > 0.5)
        cx = xs.mean()
        return float(sun[ys[xs > cx], xs[xs > cx]].mean()), float(sun[ys[xs < cx], xs[xs < cx]].mean())

    def test_inflate_gives_a_round_cross_section(self):
        m = np.zeros((40, 200), bool)
        m[10:30, 20:180] = True                       # strip 20 px wide
        h = C.inflate(m)
        self.assertAlmostEqual(float(h[20, 100]), 10.0, delta=0.8)
        self.assertEqual(float(h[~m].max()), 0.0)

    def test_light_from_the_right_for_both_facings_when_mirrored_first(self):
        a = standing_alpha()
        for facing in ('r', 'l'):
            alpha = a if facing == 'r' else C.mirror(a, (0.0, 0.0))[0]
            sun = C.sun_term(C.relief_normals(alpha, None))
            right, left = self.sides(sun, alpha)
            self.assertGreater(right, left, facing)
        # control: mirroring an already shaded sprite would light it from the LEFT (the back-light this rule avoids)
        shaded = C.sun_term(C.relief_normals(a, None))
        right, left = self.sides(shaded[:, ::-1], a[:, ::-1])
        self.assertLess(right, left)

    def test_top_is_lit_bottom_is_dark(self):
        a = disc(120, 120, 60, 60, 40)
        sun = C.sun_term(C.relief_normals(a, None))
        self.assertGreater(float(sun[25, 60]), float(sun[95, 60]))

    def test_flat_relit_goes_through_the_studio_develop(self):
        a = disc(128, 128, 64, 64, 44)
        alb = np.broadcast_to(FUR, a.shape + (3,)).astype(np.float32)
        rgba = C.develop_relit(alb, a, C.relief_normals(a, None))
        self.assertEqual(rgba.shape[:2], (64, 64))     # develop -> master box downsample
        d = config.DEVELOP
        inner = rgba[..., 3] > 0.99
        px = rgba[inner][:, :3]
        lo = FUR * np.asarray(d['shadowMul'], np.float32)
        hi = FUR * np.asarray(d['litMul'], np.float32) + d['rimStrength'] * np.asarray(d['litMul'], np.float32)
        self.assertTrue(np.all(px >= lo - 0.02) and np.all(px <= hi + 0.02))   # cel light x albedo + rim only
        lit, far = rgba[20, 44, :3], rgba[44, 22, :3]   # upper right vs lower left
        self.assertGreater(lit.mean(), far.mean())
        self.assertGreater(lit[0] / lit[2], far[0] / far[2])   # warm light, cool shadow

    def test_sun_overlay_zero_is_identity_and_mid_band_is_kept(self):
        a = disc(100, 100, 50, 50, 35)
        base = np.broadcast_to(FUR, a.shape + (3,)).astype(np.float32)
        n = C.relief_normals(a, None)
        np.testing.assert_allclose(C.sun_overlay(base, n, 0.0), base, atol=1e-6)
        mid = np.zeros_like(n)
        mid[...] = (0.0, -math.cos(math.radians(config.UNIT_PORTRAIT_ELEVATION_DEG)),
                    math.sin(math.radians(config.UNIT_PORTRAIT_ELEVATION_DEG)))   # facing the camera: mid band
        s = float(C.sun_term(mid)[0, 0])
        self.assertTrue(config.DEVELOP['band1'] + config.DEVELOP['bandSoft'] < s
                        < config.DEVELOP['band2'] - config.DEVELOP['bandSoft'])
        np.testing.assert_allclose(C.sun_overlay(base, mid, 0.75), base, atol=0.02)


class Shadows(unittest.TestCase):
    ELLIPSE = {'sx': 0.29, 'sy': 0.22, 'peak': 1.0}

    def test_standing_shadow_falls_left_down_and_contact_sits_at_the_feet(self):
        a = standing_alpha(150, 110)
        anchor = (60, 140)
        sh, (ox, oy) = C.standing_shadow(a, anchor, self.ELLIPSE)
        sun = sh[..., 0]
        ys, xs = np.nonzero(sun > 0.2)
        w = sun[ys, xs]
        self.assertLess(float((xs * w).sum() / w.sum()) - ox, -10)      # west = screen left
        self.assertGreater(float((ys * w).sum() / w.sum()) - oy, 0)     # south = screen down
        cy, cx = np.unravel_index(np.argmax(sh[..., 1]), sh[..., 1].shape)
        self.assertLessEqual(abs(cx - ox), 1)
        self.assertLessEqual(abs(cy - oy), 1)

    def test_taller_casts_longer(self):
        lengths = []
        for hgt in (60, 120):
            a = np.zeros((hgt + 10, 40), np.float32)
            a[5:hgt + 5, 15:25] = 1.0
            sh, (ox, _) = C.standing_shadow(a, (20, hgt + 5), self.ELLIPSE)
            xs = np.nonzero(sh[..., 0].max(axis=0) > 0.2)[0]
            lengths.append(ox - xs.min())
        self.assertGreater(lengths[1], lengths[0] * 1.6)

    def test_lying_shadow_is_short_and_hugs_the_body(self):
        a = np.zeros((60, 180), np.float32)
        a[:] = np.hypot((np.mgrid[0:60, 0:180][0] - 35) / 22, (np.mgrid[0:60, 0:180][1] - 90) / 80) < 1
        sh, (ox, oy) = C.lying_shadow(a, (90, 57))
        ys, xs = np.nonzero(sh[..., 0] > 0.2)
        self.assertLess(xs.min() - ox, -80)                    # starts at the tail end...
        self.assertGreater(xs.min() - ox, -80 - 0.45 * config.PPT)   # ...and peeks out only a little
        self.assertLess(ys.max() - oy, 0.3 * config.PPT)
        self.assertGreater(float(sh[..., 1].max()), 0.9)


@unittest.skipUnless(HAVE_INGEST, 'needs the art venv (ingest.py imports bpy)')
class Palette(unittest.TestCase):
    def test_quantise_cleans_jpg_noise_and_grade_keeps_shading(self):
        rng = np.random.default_rng(3)
        h, w = 40, 60
        rgb = np.zeros((h, w, 3), np.float32)
        rgb[:, :30] = pal('olive')
        rgb[:, 30:] = pal('otterCream')
        rgb += rng.normal(0, 4 / 255, rgb.shape).astype(np.float32)
        a = np.ones((h, w), np.float32)
        lab, names, cols, den = C.palette_labels(np.clip(rgb, 0, 1), a)
        self.assertTrue(np.all(lab[:, :28] == names.index('olive')))
        self.assertTrue(np.all(lab[:, 32:] == names.index('otterCream')))
        # a shaded fur ramp + one constant offset tint: the grade lands the median on the token, ratios survive
        ramp = np.linspace(0.7, 1.1, w, dtype=np.float32)[None, :, None]
        src = np.clip(np.asarray((0.62, 0.37, 0.24), np.float32) * ramp * np.ones((h, w, 1), np.float32), 0, 1)
        lab = np.full((h, w), names.index('otterFurMid'), np.int16)
        out = C.grade_to_palette(src, a, lab, cols, dict(C.CUTOUT, gradeBlurPx=0))
        lin = ingest._srgb_to_lin
        med = np.median(lin(out.reshape(-1, 3).astype(np.float64)), axis=0)
        np.testing.assert_allclose(med, lin(np.asarray(pal('otterFurMid'))), rtol=0.02)
        r_src = lin(src[0, -1].astype(np.float64)) / lin(src[0, 0].astype(np.float64))
        r_out = lin(out[0, -1].astype(np.float64)) / lin(out[0, 0].astype(np.float64))
        np.testing.assert_allclose(r_out, r_src, rtol=0.02)

    def test_pipeline_is_deterministic_and_reads_only(self):
        tmp = tempfile.mkdtemp(prefix='cutout_test_')
        h, w = 150, 300
        stand = standing_alpha(130, 120)
        cov = np.zeros((h, w), np.float32)
        cov[10:140, 20:140] = stand
        lie = disc(h, w, 110, 220, 26) * 0 + (np.hypot((np.mgrid[0:h, 0:w][0] - 110) / 24,
                                                       (np.mgrid[0:h, 0:w][1] - 220) / 70) < 1)
        cov = np.clip(cov + lie, 0, 1)
        helmet = np.zeros((h, w), bool)
        helmet[10:50] = True
        col = np.where(helmet[..., None], np.asarray(pal('olive')), FUR).astype(np.float32)
        for name, k in (('flat.png', 1.0), ('neutral.png', 0.95)):
            img = sheet(cov, 0, seed=1) * (1 - cov[..., None]) + np.clip(col * k, 0, 1) * cov[..., None]
            Image.fromarray(C._u8(img), 'RGB').save(os.path.join(tmp, name))
        before = {n: hashlib.sha256(open(os.path.join(tmp, n), 'rb').read()).hexdigest()
                  for n in ('flat.png', 'neutral.png')}
        base_meta = {'color': {'anchor': [50, 100]}, 'shadow': {'anchor': [20, 20]}, 'ppt': config.PPT}
        base_alpha = np.zeros((112, 100), np.float32)
        base_alpha[0:112, 30:70] = 1.0                 # 112 px tall, toes 12 px below the anchor
        base_shadow = np.zeros((40, 40, 3), np.float32)
        base_shadow[..., 1] = disc(40, 40, 20, 20, 10)
        runs = [C.build_candidates(base_meta, base_alpha, base_shadow, tmp, trials=(0.5,))[0] for _ in range(2)]
        self.assertEqual(sorted(runs[0]), sorted(runs[1]))
        expect = {f'unit/otterA_{c}/{p}' for c in ('neutral', 'neutralSun50', 'flatRelit')
                  for p in ('idle0_r', 'idle0_l', 'sleep0_r')}
        self.assertEqual(set(runs[0]), expect)
        for sid in runs[0]:
            for key in ('rgba', 'shadow'):
                np.testing.assert_array_equal(runs[0][sid][key], runs[1][sid][key], err_msg=f'{sid} {key}')
            self.assertEqual(runs[0][sid]['anchor'], runs[1][sid]['anchor'])
        for sid in ('unit/otterA_neutral/idle0_r', 'unit/otterA_flatRelit/idle0_l'):
            t, b = C.silhouette_extent(runs[0][sid]['rgba'][..., 3])
            self.assertLessEqual(abs((b - t) - 112), 1, sid)
        after = {n: hashlib.sha256(open(os.path.join(tmp, n), 'rb').read()).hexdigest() for n in before}
        self.assertEqual(before, after)


if __name__ == '__main__':
    unittest.main()
