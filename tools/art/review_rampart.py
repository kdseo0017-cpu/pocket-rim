"""
메시지 Z review sheets: the rampart / gate art as the game atlas holds it (public/art/atlas60 + manifest60.ts), composed
with the same rules as studio/compose.py (ground -> shadows -> sprites by row, then layer -> fx), next to otters,
raiders and house walls taken from the same atlas. Nothing here is drawn by hand: every structure / unit is an atlas
sprite. The game itself is not connected (S3).

    tools/art/.venv/bin/python tools/art/review_rampart.py [--only 01 02 ...]
        -> tools/art/review/rampart-z/<nn>_<name>.webp

Placement rule = kit_layout.rampart_overlays / ring_outward / rampart_masks (the table S3 connects to, README).
Reference pictures (06) are read from the PR #55 branch with `git show` and never written into the atlas.
"""

from __future__ import annotations

import argparse
import math
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

import pack  # noqa: E402
from studio import config  # noqa: E402
from studio.compose import Scene, SpriteBank, dirt_ground, finish, floor_tiles, srgb_u8  # noqa: E402
from studio.kit_layout import kit_masks, rampart_masks, rampart_overlays, ring_outward  # noqa: E402

OUT = os.path.join(HERE, 'review', 'rampart-z')
FONT_KO = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'
THETA = 60.0
H = config.RAMPART['deckHeight']
TIERS = config.RAMPART['tiers']
TIER_KO = {'Wood': '① 나무', 'Stone': '② 돌 + 나무', 'Concrete': '③ 철근콘크리트', 'Alloy': '④ 초합금 (2막)'}
#: Game view (src/data/viewConfig.ts): landscape phone 852 x 393 CSS, presets base 20 / tactical 32 CSS px per tile.
CSS_W, CSS_H, DPR = 852, 393, 3
ZOOM = {'base': 20, 'tactical': 32}
#: PR #55 branch holding the director's reference pictures (read only, never baked or packed).
REF_BRANCH = 'origin/claude/exciting-maxwell-kprqn6'
REF_DIR = 'tools/art/assets_in/gemini/siege/'


# ---------------------------------------------------------------------------------------------------------------------
# atlas bank: SpriteBank interface over the packed WebP pages
# ---------------------------------------------------------------------------------------------------------------------


class AtlasBank(SpriteBank):
    """Sprites cut from the committed atlas pages (what the game loads). Shadows / fx are stored at half resolution:
    they are scaled back to the colour resolution (anchors x2) as the runtime does with shadowPpt / fxPpt."""

    def __init__(self, manifest: str = pack.OUT_MANIFEST, assets: str = pack.OUT_ASSETS) -> None:
        with open(manifest) as f:
            parsed = pack.read_manifest(f.read())
        self.pages = parsed['pages']
        self.assets = assets
        self.entries = {sid: e for sid, (e, _line) in parsed['sprites'].items()}
        self.meta = {}
        for sid, e in self.entries.items():
            m = {'category': e['cat'], 'color': {'anchor': e['c'][5:7]},
                 'shadow': {'anchor': [e['s'][5] * 2, e['s'][6] * 2]}}
            if 'f' in e:
                m['fx'] = {'scale': 2.0}
            if 'sockets' in e:
                m['sockets'] = e['sockets']
            self.meta[sid] = m
        self._cache = {}
        self._page_cache: dict = {}

    def _page(self, layer: str, i: int) -> np.ndarray:
        key = (layer, i)
        if key not in self._page_cache:
            path = os.path.join(self.assets, os.path.basename(self.pages[layer][i]['file']))
            self._page_cache[key] = np.asarray(Image.open(path)).astype(np.float32) / 255.0
        return self._page_cache[key]

    def _crop(self, layer: str, rect) -> np.ndarray:
        page, x, y, w, h = rect[:5]
        return self._page(layer, page)[y:y + h, x:x + w]

    def colour(self, sid: str) -> np.ndarray:
        key = ('c', sid)
        if key not in self._cache:
            raw = self._crop('color', self.entries[sid]['c'])
            self._cache[key] = np.concatenate([raw[..., :3] * raw[..., 3:], raw[..., 3:]], -1)
        return self._cache[key]

    @staticmethod
    def _up2(a: np.ndarray) -> np.ndarray:
        h, w = a.shape[:2]
        chans = [np.asarray(Image.fromarray(a[..., k]).resize((w * 2, h * 2), Image.BILINEAR)) for k in range(a.shape[2])]
        return np.stack(chans, -1)

    def shadow(self, sid: str) -> np.ndarray:
        key = ('s', sid)
        if key not in self._cache:
            self._cache[key] = self._up2(self._crop('shadow', self.entries[sid]['s'])[..., :2])
        return self._cache[key]

    def fx(self, sid: str) -> np.ndarray | None:
        e = self.entries[sid]
        if 'f' not in e:
            return None
        key = ('f', sid)
        if key not in self._cache:
            self._cache[key] = self._up2(self._crop('fx', e['f'])[..., :3]) * 2.0
        return self._cache[key]


# ---------------------------------------------------------------------------------------------------------------------
# placing a rampart layout
# ---------------------------------------------------------------------------------------------------------------------


def ring(x0: int, y0: int, w: int, h: int, thick: int = 2) -> set[tuple[int, int]]:
    """Closed ring of wall tiles, outer size w x h tiles, top-left (north-west) tile (x0, y0), game y south."""
    return {(x, y) for x in range(x0, x0 + w) for y in range(y0, y0 + h)
            if not (x0 + thick <= x < x0 + w - thick and y0 + thick <= y < y0 + h - thick)}


def gate_tiles(x: int, y: int) -> set[tuple[int, int]]:
    return {(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)}


def place_rampart(sc: Scene, tier: str, walls: set[tuple[int, int]], gates: dict[tuple[int, int], tuple[str, str]],
                  outward: dict | None = None) -> dict[tuple[int, int], list[str]]:
    """Add the bodies, parapet overlays and gates of one layout. gates: {north-west tile: (state, orient)}."""
    gate_set = set().union(*(gate_tiles(*g) for g in gates)) if gates else set()
    walls = set(walls) - gate_set
    masks = rampart_masks(walls, gate_set)
    outward = ring_outward(walls, gate_set) if outward is None else outward
    overlays = rampart_overlays(outward)
    for (x, y), mask in masks.items():
        sc.add(f'kit/rampart{tier}/m{mask:02d}', x, y)
        for part in overlays.get((x, y), []):
            # same draw key as its own body (row, structure layer): the stable sort keeps it right after the body and
            # before the units of the row (an otter on the walkway stands in front of the parapet behind it)
            sc.add(f'kit/rampart{tier}/{part}', x, y)
    for (x, y), (state, orient) in gates.items():
        sc.add(f'kit/gate{tier}/{state}_{orient}', x, y, sort_y=y + 1)
    return overlays


def place_house(sc: Scene, x0: int, y0: int, x1: int, y1: int, door: tuple[int, int]) -> None:
    fl, cov = floor_tiles(sc.h, sc.w, sc.ppt, sc.u0, sc.v1, (x0, x1, y0, y1), clip=(x0, x1, y0, y1))
    sc.ground = sc.ground * (1 - cov[..., None]) + fl * cov[..., None]
    walls = [(x, y) for x in range(x0, x1 + 1) for y in (y0, y1)] + \
            [(x, y) for y in range(y0 + 1, y1) for x in (x0, x1)]
    for (x, y), (kind, mask, _nb) in kit_masks({'wall': [p for p in walls if p != door]}, {}).items():
        sc.add(f'kit/{kind}/m{mask:02d}', x, y)


def render(sc: Scene, px_per_tile: float, css_zoom: float | None = None) -> Image.Image:
    """Shadows -> ground -> sprites -> fx at master PPT, then one downscale to `px_per_tile` device px."""
    sc.splat_shadows()
    canvas = sc.shade_ground()
    zoom_px = px_per_tile if css_zoom is None else css_zoom * DPR
    sc.draw_items(canvas, outline_px=config.UNIT_OUTLINE_CSS_PX * DPR * sc.ppt / zoom_px)
    img = finish(canvas, sc.fx, sc.ppt)
    im = Image.fromarray(srgb_u8(img), 'RGB')
    w = int(round(sc.w * px_per_tile / sc.ppt))
    h = int(round(sc.h * px_per_tile / sc.ppt))
    return im.resize((w, h), Image.LANCZOS)


_BANK: AtlasBank | None = None


def bank() -> AtlasBank:
    global _BANK
    if _BANK is None:
        _BANK = AtlasBank()
    return _BANK


def scene(cx: float, cy: float, wt: float, ht: float, seed: int = 11) -> Scene:
    """Scene window of wt x ht tiles centred on game (cx, cy) (screen centre, ground level)."""
    sc = Scene(bank(), THETA, cx - wt / 2, -cy + ht / 2, wt, ht)
    sc.ground = dirt_ground(sc.h, sc.w, sc.ppt, seed=seed)
    return sc


def tile_px(sc: Scene, x: float, y: float, z: float, px_per_tile: float) -> tuple[float, float]:
    px, py = sc.to_px(x, y, z)
    k = px_per_tile / sc.ppt
    return px * k, py * k


# ---------------------------------------------------------------------------------------------------------------------
# sheet framing: Korean title + "눈으로 확인할 것"
# ---------------------------------------------------------------------------------------------------------------------


def font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_KO, size)


def sheet(body: Image.Image, title: str, checks: list[str], sub: str = '') -> Image.Image:
    W = max(body.width, 1600)
    tf, cf, sf = font(46), font(30), font(24)
    lines = ['눈으로 확인할 것'] + [f'  {i + 1}. {c}' for i, c in enumerate(checks)]
    head = 40 + 60 + (40 if sub else 0) + 22 + 42 * len(lines) + 24
    out = Image.new('RGB', (W, head + body.height), (28, 24, 22))
    d = ImageDraw.Draw(out)
    d.text((36, 30), title, font=tf, fill=(255, 238, 214))
    y = 100
    if sub:
        d.text((38, y), sub, font=sf, fill=(200, 190, 176))
        y += 40
    y += 22
    for i, ln in enumerate(lines):
        d.text((38, y), ln, font=cf if i else font(32), fill=(255, 214, 140) if i == 0 else (236, 228, 216))
        y += 42
    out.paste(body, ((W - body.width) // 2, head))
    return out


def label(im: Image.Image, xy: tuple[float, float], text: str, size: int = 28, anchor: str = 'mm',
          fill=(255, 244, 228), bg=(20, 16, 14, 200)) -> None:
    d = ImageDraw.Draw(im, 'RGBA')
    f = font(size)
    l, t, r, b = d.textbbox(xy, text, font=f, anchor=anchor)
    d.rounded_rectangle((l - 10, t - 6, r + 10, b + 6), 8, fill=bg)
    d.text(xy, text, font=f, fill=fill, anchor=anchor)


def save(im: Image.Image, name: str) -> str:
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + '.webp')
    im.save(path, 'WEBP', quality=90, method=6)
    print('wrote', os.path.relpath(path, REPO), im.size, os.path.getsize(path) // 1024, 'KiB', flush=True)
    return path


# ---------------------------------------------------------------------------------------------------------------------
# the sheets
# ---------------------------------------------------------------------------------------------------------------------

PPT_SHEET = 72      # device px per tile of the close-up sheets (between the base 60 and tactical 96 device px)


def sheet_01_tiers() -> Image.Image:
    size, gap = 6, 4
    xs = [k * (size + gap) for k in range(len(TIERS))]
    wt = xs[-1] + size + 3.0
    sc = scene(wt / 2 - 1.5, 3.2, wt, 11.5, seed=21)
    for tier, x0 in zip(TIERS, xs):
        place_rampart(sc, tier, ring(x0, 0, size, size), {})
        # one otter on the walkway of the south wall, one on the ground at the south face (height comparison)
        sc.add('unit/otterRed/idle0_r', x0 + 2, 5, lift=H, layer=1)
        sc.add('unit/otterBlue/aim0_r', x0 + 4, 4, lift=H, layer=1)
        sc.add('unit/otterYellow/idle0_l', x0 + size + 0.6, 5.2, layer=1)
    im = render(sc, PPT_SHEET)
    for tier, x0 in zip(TIERS, xs):
        px, py = tile_px(sc, x0 + size / 2 - 0.5, size + 0.9, 0.0, PPT_SHEET)
        label(im, (px, py), TIER_KO[tier], 34)
    return sheet(im, '01 재료 4단계 나란히 — 같은 닫힌 고리 4개 (6 x 6칸, 두께 2칸)', [
        '네 단계가 한눈에 구별되는가: 나무 갈색 → 돌 회색 + 나무 → 콘크리트 + 쇠창살 → 청회색 합금',
        '톱니(총안)가 고리 바깥쪽에만 있고 안쪽 통로 줄에는 없는가',
        '방벽 높이가 수달 키 정도인가 (고리 오른쪽 아래, 땅에 선 수달과 남쪽 벽면 비교)',
        '④ 초합금은 2막 재료 (지금 미리 구움)',
    ], f'게임 아틀라스에서 꺼낸 그림 그대로 합성 · 한 칸 {PPT_SHEET}px (게임 기본 60px, 전술 96px 사이)')


def _ring_scene(tier: str, zoom: str, cx: float, cy: float, gate_state: str, seed: int) -> tuple[Scene, float]:
    ppt_dev = ZOOM[zoom] * DPR
    sc = scene(cx, cy, CSS_W / ZOOM[zoom], CSS_H / ZOOM[zoom], seed=seed)
    # the ring + a short 2-thick spur running south from the south wall (a T joint and a free wall end)
    walls = ring(-9, -6, 18, 12) | {(x, y) for x in (4, 5) for y in (6, 7, 8)}
    place_house(sc, -6, -3, -1, 1, (-1, -1))
    place_rampart(sc, tier, walls, {(7, -1): (gate_state, 'ew')})
    # four colonists on the rampart: two at the east firing row, one on the north wall, one on the south wall
    sc.add('unit/otterRed/aim0_r', 8, -4, lift=H, layer=1)
    sc.add('unit/otterBlue/aim1_r', 8, 3, lift=H, layer=1)
    sc.add('unit/otterYellow/idle0_r', 1, -6, lift=H, layer=1)
    sc.add('unit/otterTeal/walk1_l', -3, 4, lift=H, layer=1)
    # one colonist in the yard, raiders outside the east wall, rocks
    sc.add('unit/otterPink/walk2_r', 3.2, 0.6, layer=1)
    sc.add('unit/hyenaAssault/walk1_l', 12.6, -2.6, layer=1)
    sc.add('unit/weaselShooter/aim0_l', 15.2, 1.4, layer=1)
    sc.add('unit/raccoonCommander/idle0_l', 17.4, -0.6, layer=1)
    sc.add('unit/raccoonSupport/walk2_l', 13.8, 4.2, layer=1)
    for x, y, v in ((13, -6, 0), (19, 3, 1), (-13, 4, 1), (-14, -6, 0), (11, 8, 0), (-6, 9, 1)):
        sc.add(f'prop/rocks/v{v}', x, y)
    return sc, ppt_dev


def sheet_02_ring_game_zoom() -> list[tuple[str, Image.Image]]:
    out = []
    sc, ppt_dev = _ring_scene('Wood', 'base', 2.0, -0.6, 'closed', 31)
    im = render(sc, ppt_dev, ZOOM['base'])
    out.append(('02_ring_game_zoom', sheet(im, '02 휴대폰 실제 크기 (게임 기본 배율) — ① 나무 방벽 고리 + 동쪽 성문', [
        '집 벽(높이 0.85)보다 방벽(1.06)이 조금 높아 보이는가',
        '방벽 위 수달 4마리가 위에 서 있는 것으로 보이고 가려지지 않는가',
        '모서리 · 성문 옆 · 남쪽으로 뻗은 짧은 벽(T자 이음 · 벽 끝)의 이음매와 톱니가 끊기지 않는가',
        '크기 · 높이 느낌이 기준 그림 R6과 비슷한가 (두께 2칸, 낮은 벽)',
    ], f'가로 {CSS_W} x 세로 {CSS_H} CSS · 기기 배율 {DPR} = {im.width} x {im.height} · 기본 배율 한 칸 {ZOOM["base"]} CSS px'
       ' · 방벽 · 수달 · 적 · 집 벽 모두 게임 아틀라스 그림')))
    sc, ppt_dev = _ring_scene('Concrete', 'tactical', 5.0, -0.6, 'open', 32)
    im = render(sc, ppt_dev, ZOOM['tactical'])
    out.append(('02b_ring_tactical_zoom', sheet(im, '02b 같은 장면을 전술 배율로 — ③ 철근콘크리트, 성문 열림', [
        '가까이 봐도 너무 잘거나 어둡지 않은가',
        '성문이 열려 통로(동서 방향)가 보이는가',
    ], f'전술 배율 한 칸 {ZOOM["tactical"]} CSS px · 기기 배율 {DPR}')))
    return out


def sheet_03_outward() -> Image.Image:
    a = ring(0, 0, 10, 10)
    b = ring(10, 3, 10, 10)
    sc = scene(9.5, 6.6, 24.0, 17.5, seed=41)
    place_rampart(sc, 'Stone', a | b, {})
    sc.add('unit/otterRed/aim0_r', 9, 1, lift=H, layer=1)
    sc.add('unit/otterBlue/aim0_l', 10, 11, lift=H, layer=1)
    sc.add('unit/otterYellow/idle0_r', 9, 6, lift=H, layer=1)
    im = render(sc, PPT_SHEET)
    # labels on open ground only (never over a wall)
    for text, (x, y) in (('← A의 동쪽 벽: 안쪽이 왼쪽 → 톱니는 오른쪽(동)', (15.4, 0.9)),
                         ('B의 서쪽 벽: 안쪽이 오른쪽 → 톱니는 왼쪽(서) →', (4.6, 12.0)),
                         ('가운데 맞붙은 벽(A 동쪽 + B 서쪽): 양쪽 모두 안쪽 → 톱니 없음', (9.5, 14.5))):
        label(im, tile_px(sc, x, y, 0.0, PPT_SHEET), text, 26)
    for text, (x, y) in (('A', (4.5, 4.7)), ('B', (14.5, 7.7))):
        label(im, tile_px(sc, x, y, 0.0, PPT_SHEET), text, 56)
    return sheet(im, '03 바깥 방향이 다른 두 고리 (② 돌 + 나무)', [
        '같은 모양의 벽 칸인데 고리마다 자기 바깥쪽에만 톱니가 붙는가 (A는 동쪽, B는 서쪽)',
        '두 고리가 맞붙은 곳 · 안쪽으로 꺾이는 모서리(두 곳)에서 이음매가 끊기지 않는가',
    ], '바깥 방향은 짓는 순간 정해진다(OQ-336). 이 그림은 "바깥 = 어느 고리 안에도 들지 않은 땅" 규칙으로 놓음')


def _gate_cell(tier: str, state: str, orient: str) -> Image.Image:
    # the ew layout runs north-south (walls y -2..3): a taller window, centred a bit further north
    sc = scene(0.5, 0.6 if orient == 'ns' else 0.3, 7.0, 8.6, seed=51)
    if orient == 'ns':
        walls = {(x, y) for x in (-2, -1, 2, 3) for y in (0, 1)}
        outward = {t: ({'n'} if t[1] == 0 else set()) for t in walls}
    else:
        walls = {(x, y) for x in (0, 1) for y in (-2, -1, 2, 3)}
        outward = {t: ({'e'} if t[0] == 1 else set()) for t in walls}
    place_rampart(sc, tier, walls, {(0, 0): (state, orient)}, outward)
    if state == 'open':
        # a colonist walking through the passage, drawn after the gate (sort_y just past the gate's south row)
        if orient == 'ns':
            sc.add('unit/otterRed/walk1_r', 0.5, 0.9, layer=1, sort_y=1.01)
        else:
            sc.add('unit/otterRed/walk1_r', 0.5, 0.15, layer=1, sort_y=1.01)
    return render(sc, 64)


def sheet_04_gate() -> Image.Image:
    combos = [('closed', 'ns'), ('open', 'ns'), ('closed', 'ew'), ('open', 'ew')]
    heads = {'closed_ns': '닫힘 · 남북 통로', 'open_ns': '열림 · 남북 통로', 'closed_ew': '닫힘 · 동서 통로',
             'open_ew': '열림 · 동서 통로'}
    cells = [[_gate_cell(t, s, o) for s, o in combos] for t in TIERS]
    cw, ch = cells[0][0].size
    lw, top, pad = 300, 70, 12
    out = Image.new('RGB', (lw + 4 * (cw + pad), top + 4 * (ch + pad)), (28, 24, 22))
    d = ImageDraw.Draw(out)
    for j, (s, o) in enumerate(combos):
        d.text((lw + j * (cw + pad) + cw // 2, top // 2), heads[f'{s}_{o}'], font=font(32), fill=(255, 238, 214),
               anchor='mm')
    for i, t in enumerate(TIERS):
        d.text((lw // 2, top + i * (ch + pad) + ch // 2), TIER_KO[t], font=font(32), fill=(255, 238, 214), anchor='mm')
        for j in range(4):
            out.paste(cells[i][j], (lw + j * (cw + pad), top + i * (ch + pad)))
    return sheet(out, '04 성문 닫힘 · 열림 × 남북 · 동서 × 4단계 (2칸 너비 · 2칸 두께)', [
        '문 너비가 2칸으로 보이는가 (기둥 사이 통로 1.4칸 + 기둥)',
        '열렸을 때 통로가 보이는가 (수달이 지나가는 자리)',
        '기둥 높이 · 재료가 양옆 방벽과 이어지는가 (같은 단계 재료, 기둥은 톱니 받침보다 높음)',
    ], '나무 · 돌은 여닫이 문(열면 기둥 쪽으로 접힘), 콘크리트 · 합금은 옆으로 들어가는 셔터(열면 통로가 비어 보임)')


def sheet_05_masks() -> Image.Image:
    from studio.kit_layout import SHOWCASE, showcase_tiles
    tiles = showcase_tiles()
    masks = kit_masks({'rampart': tiles}, {})
    cols, rows = len(SHOWCASE[0]), len(SHOWCASE)
    panels = []
    for tier in TIERS:
        sc = scene((cols - 1) / 2, (rows - 1) / 2 - 0.35, cols + 1.6, rows + 2.4, seed=61)
        for (x, y), (_k, mask, _nb) in masks.items():
            sc.add(f'kit/rampart{tier}/m{mask:02d}', x, y)
        im = render(sc, 64)
        for (x, y), (_k, mask, _nb) in masks.items():
            label(im, tile_px(sc, x, y + 0.42, 0.0, 64), f'm{mask:02d}', 15, bg=(20, 16, 14, 150))
        panels.append(im)
    pw, ph = panels[0].size
    top, pad = 60, 16
    out = Image.new('RGB', (2 * pw + pad, 2 * (ph + top) + pad), (28, 24, 22))
    d = ImageDraw.Draw(out)
    for k, (tier, im) in enumerate(zip(TIERS, panels)):
        x = (k % 2) * (pw + pad)
        y = (k // 2) * (ph + top + pad)
        d.text((x + pw // 2, y + top // 2), TIER_KO[tier], font=font(32), fill=(255, 238, 214), anchor='mm')
        out.paste(im, (x, y + top))
    return sheet(out, '05 연결 마스크 16개 전시 (기존 kit 전시 배치 그대로) × 4단계 — 몸통만', [
        '이웃 칸과 맞닿는 곳에 틈 · 어긋남 · 겹친 선이 없는가',
        '남쪽 벽면은 남쪽이 열린 칸에만 보이는가 (카메라는 윗면과 남쪽 면만 봄)',
        '번호 = 연결 마스크 (북 1 · 동 2 · 남 4 · 서 8 의 합), 16개 모두 등장',
    ], '톱니 띠(윗벽 조각)는 이 전시에 없음 — 고리 그림 01 · 02 · 03에서 확인')


def _ref(name_part: str) -> Image.Image:
    import io
    files = subprocess.run(['git', '-c', 'core.quotepath=off', 'ls-tree', '--name-only', REF_BRANCH, REF_DIR],
                           cwd=REPO, check=True, capture_output=True, text=True).stdout.split('\n')
    path = next(f for f in files if name_part in f)
    data = subprocess.run(['git', 'show', f'{REF_BRANCH}:{path}'], cwd=REPO, check=True, capture_output=True).stdout
    return Image.open(io.BytesIO(data)).convert('RGB')


def _fit(im: Image.Image, w: int, h: int) -> Image.Image:
    k = min(w / im.width, h / im.height)
    return im.resize((int(im.width * k), int(im.height * k)), Image.LANCZOS)


def sheet_06_compare(made: dict[str, Image.Image]) -> Image.Image:
    # ours: the four tiers in G1's 2 x 2 order, one 6 x 6 ring each, close-up scale
    size = 6
    sc = scene(6.5, 6.3, 16.0, 15.0, seed=71)
    for k, tier in enumerate(TIERS):
        x0, y0 = (k % 2) * 8, (k // 2) * 7
        place_rampart(sc, tier, ring(x0, y0, size, size), {})
        sc.add('unit/otterRed/aim0_r', x0 + 2, y0 + 5, lift=H, layer=1)
    tiers = render(sc, PPT_SHEET)
    # the ns cells of sheet 04, cropped to the gate band (the 04 window is tall enough for the ew layout)
    band = (0, 80, 448, 440)
    bw, bh = band[2] - band[0], band[3] - band[1]
    gates = Image.new('RGB', (2 * bw + 12, 2 * bh + 12), (28, 24, 22))
    for k, (tier, state) in enumerate((('Wood', 'closed'), ('Stone', 'open'), ('Concrete', 'closed'),
                                       ('Alloy', 'open'))):
        gates.paste(_gate_cell(tier, state, 'ns').crop(band), ((k % 2) * (bw + 12), (k // 2) * (bh + 12)))
    rows = [
        ('G1 재료 단계', _ref('G1_rampart'), tiers),
        ('R6 휴대폰 실제 크기', _ref('R6'), made['02_ring_game_zoom_body']),
        ('G3 성문', _ref('G3_gate'), gates),
    ]
    cw, chh, pad, lh = 1200, 700, 16, 56
    out = Image.new('RGB', (2 * cw + 3 * pad, len(rows) * (chh + lh + pad) + pad), (28, 24, 22))
    d = ImageDraw.Draw(out)
    for i, (name, ref, ours) in enumerate(rows):
        y = pad + i * (chh + lh + pad)
        for j, (cap, im) in enumerate(((f'참고 그림 · {name} (방향만 참고, 굽지 않음)', ref),
                                       ('구운 그림 (게임 아틀라스)', ours))):
            x = pad + j * (cw + pad)
            d.text((x + 8, y + 8), cap, font=font(30), fill=(255, 214, 140) if j == 0 else (200, 236, 200))
            f = _fit(im, cw, chh)
            out.paste(f, (x + (cw - f.width) // 2, y + lh + (chh - f.height) // 2))
    return sheet(out, '06 참고 그림 대 구운 그림', [
        '색조 · 비율이 참고 그림과 비슷한가 (나무 갈색, 돌 회색 + 나무 갓, 콘크리트 + 쇠창살, 청회색 합금)',
        '참고 그림보다 지나치게 잘거나 어둡지 않은가 (게임 배율에서도 재료가 읽히는가)',
        '참고 그림의 마름모 각도는 무시 — 게임은 60도 정사각 격자',
    ], '참고 그림은 PR #55 가지에서 읽어 이 비교에만 씀. 아틀라스 · 굽기에는 넣지 않음')


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', nargs='*', default=None, help='sheet numbers, e.g. 01 04')
    args = ap.parse_args()
    want = set(args.only) if args.only else {'01', '02', '03', '04', '05', '06'}
    made: dict[str, Image.Image] = {}
    if '01' in want:
        save(sheet_01_tiers(), '01_tiers')
    if want & {'02', '06'}:
        for name, im in sheet_02_ring_game_zoom():
            if name == '02_ring_game_zoom':
                made['02_ring_game_zoom_body'] = im.crop((0, im.height - CSS_H * DPR, im.width, im.height))
            if '02' in want:
                save(im, name)
    if '03' in want:
        save(sheet_03_outward(), '03_outward')
    if '04' in want:
        save(sheet_04_gate(), '04_gate')
    if '05' in want:
        save(sheet_05_masks(), '05_masks')
    if '06' in want:
        save(sheet_06_compare(made), '06_compare_ref')
    return 0


if __name__ == '__main__':
    sys.exit(main())
