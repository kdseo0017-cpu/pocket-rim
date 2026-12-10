"""
Contact sheets per camera angle (master resolution, 128 px per tile):
  contact_units_<a>.png  every unit sprite (idle / walk 4 / aim, both facings) on dirt with its oblique shadow and the
                         display-time outline at tactical width
  contact_env_<a>.png    the four connected kits laid out on the 16-mask showcase (every mask 0..15 appears; tiles meet
                         without seams thanks to the context-stub bake), batteries (fill 0 -> 100 %, rotations), rocks
  passes.png             pass breakdown strips (albedo, sun, toon light, AO, normal, lines, emission, own/stub, final,
                         shadow R = sun / G = contact) for one unit, one kit piece and the battery, both angles

    tools/art/.venv/bin/python tools/art/contact_sheet.py
"""

from __future__ import annotations

import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from studio import config  # noqa: E402
from studio.compose import Scene, SpriteBank, finish, floor_tiles, srgb_u8  # noqa: E402
from studio.kit_layout import kit_masks, showcase_tiles  # noqa: E402
from studio.palette import rgb  # noqa: E402
from studio.registry import (CASUALS, COLONISTS, RAIDERS, UNIT_ACTIONS_CASUAL, UNIT_ACTIONS_COLONIST,  # noqa: E402
                             UNIT_ACTIONS_RAIDER)

BUILD = os.path.join(HERE, 'build')
PREVIEW = os.path.join(HERE, 'preview')
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
FONT_B = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
TACTICAL_OUTLINE = config.UNIT_OUTLINE_CSS_PX * config.PPT / 32.0
BG = tuple(int(c * 255) for c in rgb('sheetBg'))
INK = (238, 232, 222)


def font(size: int, bold: bool = False):
    try:
        return ImageFont.truetype(FONT_B if bold else FONT, size)
    except OSError:
        return ImageFont.load_default()


def flat_dirt(sc: Scene) -> None:
    sc.ground[:] = np.asarray(rgb('dirt'), dtype=np.float32)


def render_scene(sc: Scene, outline: float = TACTICAL_OUTLINE) -> Image.Image:
    sc.splat_shadows()
    canvas = sc.shade_ground()
    sc.draw_items(canvas, outline)
    return Image.fromarray(srgb_u8(finish(canvas, sc.fx, sc.ppt)), 'RGB')


def stack(blocks: list[tuple[str, Image.Image]], title: str, pad: int = 24) -> Image.Image:
    head = 90
    W = max(b.width for _, b in blocks) + pad * 2
    H = head + sum(b.height + 52 + pad for _, b in blocks) + pad
    sheet = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(sheet)
    d.text((pad, 22), title, font=font(44, True), fill=INK)
    y = head
    for name, b in blocks:
        d.text((pad, y + 8), name, font=font(30, True), fill=INK)
        sheet.paste(b, (pad, y + 52))
        y += b.height + 52 + pad
    return sheet


# ---------------------------------------------------------------------------------------------------------------


def unit_rows(bank: SpriteBank, theta: float) -> list[tuple[str, Image.Image]]:
    rows = []
    spacing = 1.55
    groups = [(k, UNIT_ACTIONS_COLONIST) for k in COLONISTS] + [(k, UNIT_ACTIONS_CASUAL) for k in CASUALS] + \
             [(k, UNIT_ACTIONS_RAIDER) for k in RAIDERS]
    for key, actions in groups:
        ids = [f'unit/{key}/{a}{f}_{s}' for s in ('r', 'l') for a, n in actions for f in range(n)]
        sc = Scene(bank, theta, -0.8, 1.5, spacing * len(ids) + 0.1, 2.15)
        flat_dirt(sc)
        for i, sid in enumerate(ids):
            sc.add(sid, i * spacing, 0.0, layer=1)
        im = render_scene(sc)
        d = ImageDraw.Draw(im)
        for i, sid in enumerate(ids):
            px, _ = sc.to_px(i * spacing, 0)
            d.text((px - 60, im.height - 34), sid.split('/')[-1], font=font(22), fill=(60, 30, 20))
        rows.append((f'{key}', im))
    return rows


def kit_blocks(bank: SpriteBank, theta: float) -> list[tuple[str, Image.Image]]:
    blocks = []
    tiles = showcase_tiles()
    for kind in ('wall', 'sandbag', 'barricade', 'firingPlatform'):
        sc = Scene(bank, theta, -1.0, 1.6, 11.0, 7.4)
        flat_dirt(sc)
        for (x, y), (k, mask, nb) in kit_masks({kind: tiles}, {}).items():
            sc.add(f'kit/{kind}/m{mask:02d}', x, y)
        im = render_scene(sc)
        d = ImageDraw.Draw(im)
        for (x, y), (k, mask, nb) in kit_masks({kind: tiles}, {}).items():
            px, py = sc.to_px(x, y)
            d.text((px - 14, py + 36), f'{mask}', font=font(20, True), fill=(255, 245, 210))
        blocks.append((f'kit: {kind}  (16-mask showcase, numbers = mask N1 E2 S4 W8)', im))
    # defence-family junction (WLD-140 column)
    sc = Scene(bank, theta, -1.0, 6.4, 3.0, 13.4)
    flat_dirt(sc)
    line = {'sandbag': [(0, -5), (0, -4), (0, -3), (0, 3), (0, 4), (0, 5)], 'barricade': [(0, -2), (0, 2)]}
    fam = {'sandbag': 'defence', 'barricade': 'defence'}
    from mockup import kit_sprite
    for (x, y), (k, mask, nb) in kit_masks(line, fam).items():
        sc.add(kit_sprite(k, mask, nb), x, y)
    junction = render_scene(sc)
    # batteries + rocks
    variants = ((0, 0, 0.0), (0, 25, 1.6), (0, 50, 3.2), (0, 75, 4.8), (0, 100, 6.4), (1, 100, 8.0), (2, 100, 10.6),
                (3, 100, 12.0))
    sc = Scene(bank, theta, -0.8, 1.9, 17.4, 4.2)
    flat_dirt(sc)
    fl, cov = floor_tiles(sc.h, sc.w, sc.ppt, sc.u0, sc.v1, (0, 13, -1, 1))
    sc.ground = sc.ground * (1 - cov[..., None]) + fl * cov[..., None]
    for rot, fill, x in variants:
        sc.add(f'building/battery/r{rot}_f{fill:03d}', x, 0, sort_y=1)
    sc.add('prop/rocks/v0', 14.6, 0)
    sc.add('prop/rocks/v1', 15.8, 0.4)
    bat = render_scene(sc)
    d = ImageDraw.Draw(bat)
    for rot, fill, x in variants:
        px, py = sc.to_px(x, 0)
        d.text((px - 40, bat.height - 36), f'r{rot} {fill}%', font=font(22, True), fill=(40, 30, 25))
    # put the junction column beside the batteries
    combo = Image.new('RGB', (bat.width + junction.width + 40, max(bat.height, junction.height)), BG)
    combo.paste(bat, (0, 0))
    combo.paste(junction, (bat.width + 40, 0))
    blocks.append(('buildings: battery 1x2 (fill 0/25/50/75/100 %, rotations 0-3) + rocks  |  right: WLD-140 defence '
                   'column (sandbag <-> barricade junction sprites)', combo))
    return blocks


def passes_sheet() -> Image.Image:
    blocks = []
    cols = 'albedo | sun (DiffDir) | toon light | AO | normal | lines | emission | own/stub | final | shadow'
    for a in config.ANGLES:
        bd = os.path.join(BUILD, str(a), 'breakdown')
        if not os.path.isdir(bd):
            continue
        for f in sorted(os.listdir(bd)):
            im = Image.open(os.path.join(bd, f)).convert('RGBA')
            bg = Image.new('RGBA', im.size, BG + (255,))
            bg.alpha_composite(im)
            blocks.append((f'{a} deg  {f[:-4].replace("__", "/")}', bg.convert('RGB')))
    return stack(blocks, f'Pass breakdown  ({cols})')


def save_sheet(sheet: Image.Image, path: str) -> None:
    """Overview sheets are committed as 256-colour dithered PNGs (~5x smaller, visually equal at sheet scale).
    The in-game-size mockups (mockup.py) stay lossless: they are the angle-decision material."""
    sheet.convert('RGB').quantize(colors=256, method=Image.Quantize.FASTOCTREE,
                                  dither=Image.Dither.FLOYDSTEINBERG).save(path, optimize=True)


def main() -> int:
    os.makedirs(PREVIEW, exist_ok=True)
    for a in config.ANGLES:
        bank = SpriteBank(os.path.join(BUILD, str(a)))
        cam = config.UNIT_PORTRAIT_ELEVATION_DEG
        sheet = stack(unit_rows(bank, float(a)),
                      f'Units  (env theta = {a} deg, unit portrait camera {cam:.0f} deg, {config.PPT} px/tile, '
                      f'display outline {config.UNIT_OUTLINE_CSS_PX} CSS px)')
        p = os.path.join(PREVIEW, f'contact_units_{a}.png')
        save_sheet(sheet, p)
        print('wrote', p, sheet.size, os.path.getsize(p) // 1024, 'KiB', flush=True)
        sheet = stack(kit_blocks(bank, float(a)), f'Environment  (oblique square grid, theta = {a} deg, '
                                                    f'{config.PPT} px/tile, baked outline)')
        p = os.path.join(PREVIEW, f'contact_env_{a}.png')
        save_sheet(sheet, p)
        print('wrote', p, sheet.size, os.path.getsize(p) // 1024, 'KiB', flush=True)
    sheet = passes_sheet()
    p = os.path.join(PREVIEW, 'passes.png')
    save_sheet(sheet, p)
    print('wrote', p, sheet.size, os.path.getsize(p) // 1024, 'KiB', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
