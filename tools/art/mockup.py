"""
In-game-size mockups (DPR 3 iPhone landscape 852 x 393 CSS = 2556 x 1179 device px), 60 deg vs 45 deg.

  A  canyon-mouth defence line, exact WLD-140 geometry (src/data/raidPresetConfig.ts offsets): sandbags at
     (-4, -5..-3) and (-4, 3..5), barricades (-4, +-2), firing platforms (-5, +-2) with otters ON them, formation
     slots (-5, +-4) behind the sandbags, the 3-tile gap at dy -1..+1. Act-1 raid wave (CMB-30 roster mapped to
     weasel shooters / raccoon commander + support / hyena assault), a weak CMB-50 EMP pulse (radius 3), tracers,
     blood drops, enemy HP bars (commander = gold rim).
  B  base room: concrete walls (16-mask kit), floor plates, three batteries (1x2, two rotations, fill levels).

    tools/art/.venv/bin/python tools/art/mockup.py      ->  tools/art/preview/mockup_*.png, compare_*.png
"""

from __future__ import annotations

import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from studio import config  # noqa: E402
from studio.kit_layout import kit_masks  # noqa: E402
from studio.compose import (Scene, SpriteBank, dirt_ground, finish, floor_tiles, paint_blood, paint_emp,  # noqa: E402
                            paint_flash, paint_hp, paint_line, srgb_u8)
from studio.palette import rgb  # noqa: E402

BUILD = os.path.join(HERE, 'build')
PREVIEW = os.path.join(HERE, 'preview')
CSS_W, CSS_H, DPR = 852, 393, 3
ZOOM = {'tactical': 32, 'base': 20}
PLATFORM_LIFT = 0.16  # kit.KIT_HEIGHT['firingPlatform']
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
FONT_B = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def _font(size: int, bold: bool = False):
    try:
        return ImageFont.truetype(FONT_B if bold else FONT, size)
    except OSError:
        return ImageFont.load_default()


def window(zoom: str, cx: float, cy: float, theta: float) -> tuple[float, float, float, float]:
    """Visible tile window (u0, v1, width, height) for a CSS zoom centred on game (cx, cy)."""
    wt = CSS_W / ZOOM[zoom]
    ht = CSS_H / ZOOM[zoom]
    return cx - wt / 2, -cy + ht / 2, wt, ht


# ---------------------------------------------------------------------------------------------------------------
# scene A — defence line
# ---------------------------------------------------------------------------------------------------------------

DEFENCE = {
    'sandbag': [(-4, -5), (-4, -4), (-4, -3), (-4, 3), (-4, 4), (-4, 5)],
    'barricade': [(-4, -2), (-4, 2)],
    'firingPlatform': [(-5, -2), (-5, 2)],
}
FAMILY = {'sandbag': 'defence', 'barricade': 'defence', 'firingPlatform': 'platform', 'wall': 'wall'}


def kit_sprite(kind: str, mask: int, neighbours: dict[int, str]) -> str:
    cross = {b: k for b, k in neighbours.items() if k != kind}
    if not cross:
        return f'kit/{kind}/m{mask:02d}'
    names = {1: 'N', 2: 'E', 4: 'S', 8: 'W'}
    return f'kit/{kind}/m{mask:02d}_' + '_'.join(f'{names[b]}{k}' for b, k in sorted(cross.items()))


def place_kits(scene: Scene, pieces: dict[str, list[tuple[int, int]]]) -> None:
    for (x, y), (kind, mask, nb) in kit_masks(pieces, FAMILY).items():
        scene.add(kit_sprite(kind, mask, nb), x, y)


def scene_a(bank: SpriteBank, theta: float, zoom: str, seed: int = 3):
    u0, v1, wt, ht = window(zoom, 1.6, 0.25, theta)
    sc = Scene(bank, theta, u0, v1, wt, ht)
    sc.ground = dirt_ground(sc.h, sc.w, sc.ppt, seed=seed)
    place_kits(sc, DEFENCE)
    rocks = [(3, -6, 0), (11, 5, 1), (-9, 6, 0), (13, -5, 1), (-12, -6, 1), (17, 1, 0), (-15, 3, 0), (7, 8, 0),
             (-3, -9, 1), (2, 9, 1), (20, -7, 0), (-19, -2, 1)]
    for x, y, v in rocks:
        sc.add(f'prop/rocks/v{v}', x, y)
    otters = {
        'A': sc.add('unit/otterA/aim1_r', -5, -2, lift=PLATFORM_LIFT, layer=1),
        'B': sc.add('unit/otterB/aim0_r', -5, 2, lift=PLATFORM_LIFT, layer=1),
        'C': sc.add('unit/otterC/aim0_r', -5, -4, layer=1),
        'D': sc.add('unit/otterD/aim1_r', -5, 4, layer=1),
    }
    raiders = {
        'hy1': sc.add('unit/hyenaAssault/walk1_l', 0.15, -0.55, layer=1),
        'hy2': sc.add('unit/hyenaAssault/walk3_l', 1.35, 0.9, layer=1),
        'we1': sc.add('unit/weaselShooter/aim0_l', 5.4, -3.3, layer=1),
        'we2': sc.add('unit/weaselShooter/aim0_l', 6.3, 3.6, layer=1),
        'rc': sc.add('unit/raccoonCommander/idle0_l', 8.6, 0.55, layer=1),
        'rs': sc.add('unit/raccoonSupport/walk2_l', 9.4, -1.9, layer=1),
    }
    rng = np.random.default_rng(seed)
    ppt = sc.ppt
    # decals: blood drops (kept — director 2026-12-10)
    for key, n in (('hy1', 7), ('we1', 4), ('hy2', 3)):
        it = raiders[key]
        px, py = sc.to_px(it.x - 0.1, it.y + 0.15)
        paint_blood(sc.ground, (px, py), ppt, rng, n=n)
    emp_c = sc.to_px(0.75, 0.15)
    hy_t = [sc.socket_px(raiders[k], 'head') for k in ('hy1', 'hy2')]
    sc.splat_shadows()
    canvas = sc.shade_ground()
    paint_emp(sc.light, canvas, emp_c, 3.0, ppt, rng, targets=hy_t)
    sc.draw_items(canvas, outline_px=config.UNIT_OUTLINE_CSS_PX * DPR * ppt / (ZOOM[zoom] * DPR))
    # tracers + muzzle flashes
    tracer = np.asarray(rgb('tracer'), dtype=np.float32)
    shots = (('A', 'we1'), ('B', 'hy2'), ('C', 'hy1'), ('D', 'we2'))
    for o, r in shots:
        m = sc.socket_px(otters[o], 'muzzle')
        t = sc.socket_px(raiders[r], 'head')
        t = (t[0] + rng.uniform(-6, 6), t[1] + ppt * 0.25)
        a = (m[0] + (t[0] - m[0]) * 0.25, m[1] + (t[1] - m[1]) * 0.25)
        b = (m[0] + (t[0] - m[0]) * 0.72, m[1] + (t[1] - m[1]) * 0.72)
        paint_line(sc.light, a, b, tracer, ppt * 0.011, ppt * 0.03, 0.9)
        paint_flash(sc.light, m, ppt * 0.07, rgb('muzzle'), 1.2)
    m = sc.socket_px(raiders['we1'], 'muzzle')
    t = sc.socket_px(otters['A'], 'head')
    paint_line(sc.light, (m[0] + (t[0] - m[0]) * 0.2, m[1] + (t[1] - m[1]) * 0.2),
               (m[0] + (t[0] - m[0]) * 0.6, m[1] + (t[1] - m[1]) * 0.6), (1.0, 0.5, 0.28), ppt * 0.01, ppt * 0.03, 0.8)
    paint_flash(sc.light, m, ppt * 0.06, (1.0, 0.7, 0.4), 1.0)
    out = finish(canvas, sc.fx, ppt, sc.light)
    for key, frac in (('hy1', 0.35), ('hy2', 0.6), ('we1', 0.55), ('we2', 1.0), ('rc', 1.0), ('rs', 0.8)):
        hx, hy = sc.socket_px(raiders[key], 'head')
        paint_hp(out, (hx, hy - ppt * 0.36), ppt, frac, gold=(key == 'rc'))
    return out, sc


# ---------------------------------------------------------------------------------------------------------------
# scene B — base room
# ---------------------------------------------------------------------------------------------------------------

ROOM = (-6, 6, -4, 4)       # wall ring x0..x1, y0..y1
DOOR = (6, 0)


def scene_b(bank: SpriteBank, theta: float, zoom: str, seed: int = 8):
    u0, v1, wt, ht = window(zoom, 0.5, 0.0, theta)
    sc = Scene(bank, theta, u0, v1, wt, ht)
    sc.ground = dirt_ground(sc.h, sc.w, sc.ppt, seed=seed)
    x0, x1, y0, y1 = ROOM
    fl, cov = floor_tiles(sc.h, sc.w, sc.ppt, sc.u0, sc.v1, (x0, x1, y0, y1), clip=(x0, x1, y0, y1))
    sc.ground = sc.ground * (1 - cov[..., None]) + fl * cov[..., None]
    walls = [(x, y) for x in range(x0, x1 + 1) for y in (y0, y1)] + \
            [(x, y) for y in range(y0 + 1, y1) for x in (x0, x1)]
    walls = [p for p in walls if p != DOOR]
    place_kits(sc, {'wall': walls})
    # batteries (anchor = top-left tile; 1x2 at rotation 0 / 2x1 at rotation 1); depth = southern-most row
    sc.add('building/battery/r0_f100', -4, -3, sort_y=-2)
    sc.add('building/battery/r0_f025', -3, -3, sort_y=-2)
    sc.add('building/battery/r1_f100', 2, -3, sort_y=-3)
    sc.add('unit/otterBcasual/walk1_r', -0.6, 0.4, layer=1)
    sc.add('unit/otterAcasual/idle0_l', 2.2, 1.6, layer=1)
    sc.add('unit/otterC/idle0_r', 4.1, -1.2, layer=1)
    sc.add('unit/otterD/walk2_l', -3.2, 2.1, layer=1)
    for x, y, v in ((9, -5, 0), (-10, 4, 1), (11, 3, 1), (-9, -6, 0), (14, -2, 0), (-14, 1, 1)):
        sc.add(f'prop/rocks/v{v}', x, y)
    sc.splat_shadows()
    canvas = sc.shade_ground()
    sc.draw_items(canvas, outline_px=config.UNIT_OUTLINE_CSS_PX * DPR * sc.ppt / (ZOOM[zoom] * DPR))
    return finish(canvas, sc.fx, sc.ppt), sc


# ---------------------------------------------------------------------------------------------------------------


def to_device(img: np.ndarray, zoom: str) -> Image.Image:
    im = Image.fromarray(srgb_u8(img), 'RGB')
    return im.resize((CSS_W * DPR, CSS_H * DPR), Image.LANCZOS)


def label(im: Image.Image, text: str, sub: str = '') -> Image.Image:
    d = ImageDraw.Draw(im, 'RGBA')
    f = _font(34, True)
    fs = _font(24)
    w = max(d.textlength(text, font=f), d.textlength(sub, font=fs)) + 36
    d.rounded_rectangle((18, 18, 18 + w, 18 + (98 if sub else 62)), 14, fill=(20, 16, 14, 190))
    d.text((36, 28), text, font=f, fill=(255, 240, 220, 255))
    if sub:
        d.text((36, 74), sub, font=fs, fill=(220, 210, 195, 255))
    return im


def compare(images: list[Image.Image], titles: list[str], path: str, scale: float = 0.5) -> None:
    ims = [i.resize((int(i.width * scale), int(i.height * scale)), Image.LANCZOS) for i in images]
    pad = 16
    head = 56
    W = sum(i.width for i in ims) + pad * (len(ims) + 1)
    H = max(i.height for i in ims) + head + pad
    sheet = Image.new('RGB', (W, H), tuple(int(c * 255) for c in rgb('sheetBgDark')))
    d = ImageDraw.Draw(sheet)
    x = pad
    for im, t in zip(ims, titles):
        sheet.paste(im, (x, head))
        d.text((x + 4, 12), t, font=_font(28, True), fill=(240, 232, 220))
        x += im.width + pad
    sheet.save(path, optimize=True)


def main() -> int:
    os.makedirs(PREVIEW, exist_ok=True)
    made: dict = {}
    for theta in config.ANGLES:
        bank = SpriteBank(os.path.join(BUILD, str(theta)))
        for name, fn, zoom in (('A_tactical', scene_a, 'tactical'), ('A_base', scene_a, 'base'),
                               ('B_tactical', scene_b, 'tactical')):
            img, _ = fn(bank, float(theta), zoom)
            im = to_device(img, zoom)
            sub = (f'{CSS_W}x{CSS_H} CSS @DPR{DPR} = {CSS_W * DPR}x{CSS_H * DPR}  |  {zoom} zoom {ZOOM[zoom]} CSS px/tile'
                   f'  |  units: portrait {config.UNIT_PORTRAIT_ELEVATION_DEG:.0f} deg')
            label(im, f'4-A oblique square grid  theta = {theta} deg', sub)
            path = os.path.join(PREVIEW, f'mockup_{name}_{theta}.png')
            im.save(path, optimize=True)
            made[(name, theta)] = im
            print('wrote', path, os.path.getsize(path) // 1024, 'KiB', flush=True)
    for name in ('A_tactical', 'A_base', 'B_tactical'):
        path = os.path.join(PREVIEW, f'compare_{name}.png')
        compare([made[(name, a)] for a in config.ANGLES], [f'theta = {a} deg' for a in config.ANGLES], path)
        print('wrote', path, os.path.getsize(path) // 1024, 'KiB', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
