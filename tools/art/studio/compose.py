"""
Scene compositor for previews (contact sheet layouts + in-game-size mockups). Pure numpy / PIL / scipy.

It mirrors the runtime plan of 4-A, so the mockup shows what the game would draw:
  ground (seamless splat) -> ground shadows (MAX buffer: overlapping shadows never double-darken) -> ground decals
  -> sprites in depth order (game row, then layer) -> additive fx (emission bloom, tracers, EMP) -> UI marks.
World / game coordinates: x east, game_y SOUTH (tiles). Screen: u = x, v = -game_y (+ z * cot(theta) for lifted
anchors). The composite is built at master PPT and downscaled once to device pixels.
"""

from __future__ import annotations

import json
import math
import os
from dataclasses import dataclass, field

import numpy as np
from PIL import Image
from scipy import ndimage

from . import config
from .palette import rgb


def srgb_u8(img: np.ndarray) -> np.ndarray:
    return np.clip(np.round(img * 255.0), 0, 255).astype(np.uint8)


# ---------------------------------------------------------------------------------------------------------------
# sprite bank
# ---------------------------------------------------------------------------------------------------------------


class SpriteBank:
    def __init__(self, angle_dir: str) -> None:
        self.dir = angle_dir
        with open(os.path.join(angle_dir, 'sprites.json')) as f:
            self.meta: dict = json.load(f)
        self._cache: dict = {}

    def _load(self, path: str) -> np.ndarray:
        img = self._cache.get(path)
        if img is None:
            img = np.asarray(Image.open(path)).astype(np.float32) / 255.0
            self._cache[path] = img
        return img

    def colour(self, sid: str) -> np.ndarray:
        """Premultiplied RGBA float."""
        key = ('c', sid)
        img = self._cache.get(key)
        if img is None:
            raw = self._load(os.path.join(self.dir, 'sprites', sid + '.color.png'))
            img = np.concatenate([raw[..., :3] * raw[..., 3:], raw[..., 3:]], -1)
            self._cache[key] = img
        return img

    def outlined(self, sid: str, width_px: float) -> np.ndarray:
        """Colour sprite with the display-time unit outline (constant screen width) under it."""
        key = ('o', sid, round(width_px, 2))
        img = self._cache.get(key)
        if img is None:
            c = self.colour(sid)
            pad = int(math.ceil(width_px)) + 2
            c = np.pad(c, ((pad, pad), (pad, pad), (0, 0)))
            solid = c[..., 3] > 0.5
            dist = ndimage.distance_transform_edt(~solid)
            oa = np.clip(width_px - dist + 0.5, 0.0, 1.0) * (1.0 - c[..., 3])
            lw = np.asarray(rgb('lineWarm'), dtype=np.float32)
            img = c.copy()
            img[..., :3] += lw * oa[..., None]
            img[..., 3] += oa
            self._cache[key] = (img, pad)
            return img, pad
        return img

    def fx(self, sid: str) -> np.ndarray | None:
        m = self.meta[sid]
        if not m.get('fx'):
            return None
        return self._load(os.path.join(self.dir, 'sprites', sid + '.fx.png'))[..., :3] * m['fx']['scale']

    def shadow(self, sid: str) -> np.ndarray:
        return self._load(os.path.join(self.dir, 'sprites', sid + '.shadow.png'))[..., :2]


# ---------------------------------------------------------------------------------------------------------------
# procedural ground
# ---------------------------------------------------------------------------------------------------------------


def _fbm(h: int, w: int, rng: np.random.Generator, cell: float, octaves: int = 4) -> np.ndarray:
    out = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    total = 0.0
    c = cell
    for _ in range(octaves):
        gh = int(math.ceil(h / c)) + 3
        gw = int(math.ceil(w / c)) + 3
        grid = rng.random((gh, gw)).astype(np.float32)
        up = ndimage.zoom(grid, c, order=3, mode='nearest')[:h, :w]
        out += amp * up
        total += amp
        amp *= 0.5
        c = max(c / 2.0, 2.0)
    return out / total


def dirt_ground(h: int, w: int, ppt: int, seed: int = 11) -> np.ndarray:
    """Seamless warm red-brown dirt (no tile grid): low-frequency patches, fine grain, pebbles, sparse dry grass."""
    rng = np.random.default_rng(seed)
    base = np.asarray(rgb('dirt'), dtype=np.float32)
    dark = np.asarray(rgb('dirtDark'), dtype=np.float32)
    light = np.asarray(rgb('dirtLight'), dtype=np.float32)
    big = _fbm(h, w, rng, ppt * 3.0, 2)
    mid = _fbm(h, w, rng, ppt * 0.6, 3)
    fine = _fbm(h, w, rng, ppt * 0.12, 2)
    t = np.clip((big - 0.5) * 1.1 + (mid - 0.5) * 1.3 + (fine - 0.5) * 0.7, -1.0, 1.0)
    g = base + np.where(t[..., None] < 0, -t[..., None] * (dark - base), t[..., None] * (light - base))
    grain = (rng.random((h, w)).astype(np.float32) - 0.5) * 0.018
    g = g + ndimage.uniform_filter(grain, 2)[..., None]
    # pebbles
    n = int(h * w / (ppt * ppt) * 5)
    peb = np.asarray(rgb('dirtPebble'), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    stamp = np.zeros((h, w), dtype=np.float32)
    hl = np.zeros((h, w), dtype=np.float32)
    for _ in range(n):
        cy, cx = rng.integers(0, h), rng.integers(0, w)
        r = ppt * (0.018 + 0.03 * rng.random())
        y0, y1 = max(cy - int(r) - 2, 0), min(cy + int(r) + 3, h)
        x0, x1 = max(cx - int(r) - 2, 0), min(cx + int(r) + 3, w)
        d = np.hypot((yy[y0:y1, x0:x1] - cy) / 0.75, xx[y0:y1, x0:x1] - cx)
        stamp[y0:y1, x0:x1] = np.maximum(stamp[y0:y1, x0:x1], np.clip(r - d + 0.5, 0, 1))
        dh = np.hypot((yy[y0:y1, x0:x1] - cy + r * 0.35) / 0.75, xx[y0:y1, x0:x1] - cx - r * 0.2)
        hl[y0:y1, x0:x1] = np.maximum(hl[y0:y1, x0:x1], np.clip(r * 0.45 - dh + 0.5, 0, 1))
    g = g * (1 - stamp[..., None] * 0.85) + peb * stamp[..., None] * 0.85
    g = g + hl[..., None] * 0.06
    # pebble contact shade (down-left, like the sun shadows)
    sh = ndimage.shift(stamp, (ppt * 0.02, -ppt * 0.02), order=1)
    g = g * (1 - 0.25 * np.clip(sh - stamp, 0, 1))[..., None]
    # dry grass tufts
    grass = np.asarray(rgb('dirtGrass'), dtype=np.float32)
    tuft = np.zeros((h, w), dtype=np.float32)
    for _ in range(int(h * w / (ppt * ppt) * 0.6)):
        cy, cx = rng.integers(0, h), rng.integers(0, w)
        for k in range(5):
            a = math.radians(-90 + rng.uniform(-50, 50))
            L = ppt * rng.uniform(0.05, 0.1)
            for s in np.linspace(0, 1, 12):
                py = int(cy + math.sin(a) * L * s)
                px = int(cx + math.cos(a) * L * s)
                if 0 <= py < h and 0 <= px < w:
                    tuft[py, px] = 1.0
    tuft = np.clip(ndimage.uniform_filter(tuft, 2) * 2.5, 0, 1)
    g = g * (1 - tuft[..., None] * 0.7) + grass * tuft[..., None] * 0.7
    return np.clip(g, 0, 1)


def floor_tiles(h: int, w: int, ppt: int, u0: float, v1: float, rect: tuple[int, int, int, int], seed: int = 5,
                clip: tuple[float, float, float, float] | None = None) -> tuple[np.ndarray, np.ndarray]:
    """Concrete floor plates for game tiles x0..x1, y0..y1 (inclusive), optionally clipped to the continuous game
    rectangle `clip` = (x0, x1, y0, y1) (e.g. wall centre lines). Returns (rgb, coverage)."""
    x0, x1, y0, y1 = rect
    rng = np.random.default_rng(seed)
    col = np.zeros((h, w, 3), dtype=np.float32)
    cov = np.zeros((h, w), dtype=np.float32)
    base = np.asarray(rgb('floorTile'), dtype=np.float32)
    dark = np.asarray(rgb('floorTileDark'), dtype=np.float32)
    for gy in range(y0, y1 + 1):
        for gx in range(x0, x1 + 1):
            px0 = int(round((gx - 0.5 - u0) * ppt))
            py0 = int(round((v1 - (-gy + 0.5)) * ppt))
            a, b = max(px0, 0), min(px0 + ppt, w)
            c, d = max(py0, 0), min(py0 + ppt, h)
            if a >= b or c >= d:
                continue
            k = 0.96 + 0.06 * rng.random()
            col[c:d, a:b] = base * k
            cov[c:d, a:b] = 1.0
            # grout + bevel
            g = max(2, ppt // 40)
            col[c:d, a:min(a + g, b)] = dark * 0.92
            col[c:min(c + g, d), a:b] = dark * 0.92
            col[c:d, max(b - 1, a):b] = base * 1.04
    grain = (rng.random((h, w)).astype(np.float32) - 0.5) * 0.02
    col = col + ndimage.uniform_filter(grain, 3)[..., None]
    if clip is not None:
        cx0, cx1, cy0, cy1 = clip
        xs = (np.arange(w) + 0.5) / ppt + u0
        ys = -(v1 - (np.arange(h) + 0.5) / ppt)  # game y of each row (v = -y)
        inside = ((xs >= cx0) & (xs <= cx1))[None, :] & ((ys >= cy0) & (ys <= cy1))[:, None]
        cov = cov * inside
    return np.clip(col, 0, 1), cov


# ---------------------------------------------------------------------------------------------------------------
# scene
# ---------------------------------------------------------------------------------------------------------------


@dataclass
class Item:
    sid: str
    x: float
    y: float               # game y (south)
    lift: float = 0.0      # anchor z (e.g. standing on a firing platform)
    layer: int = 0         # 0 structure, 1 unit
    sort_y: float | None = None
    shadow: bool = True
    tag: str = ''


@dataclass
class Scene:
    bank: SpriteBank
    theta: float
    u0: float
    v1: float
    width_tiles: float
    height_tiles: float
    ppt: int = config.PPT
    items: list = field(default_factory=list)

    def __post_init__(self) -> None:
        self.w = int(round(self.width_tiles * self.ppt))
        self.h = int(round(self.height_tiles * self.ppt))
        self.cot = 1.0 / math.tan(math.radians(self.theta))
        self.ground = np.zeros((self.h, self.w, 3), dtype=np.float32)
        self.sun_sh = np.zeros((self.h, self.w), dtype=np.float32)
        self.contact = np.zeros((self.h, self.w), dtype=np.float32)
        self.fx = np.zeros((self.h, self.w, 3), dtype=np.float32)      # sprite emission (bloom source only)
        self.light = np.zeros((self.h, self.w, 3), dtype=np.float32)   # painted light: tracers, EMP (direct + bloom)

    # coordinates
    def to_px(self, x: float, y: float, z: float = 0.0) -> tuple[float, float]:
        u = x
        v = -y + z * self.cot
        return (u - self.u0) * self.ppt, (self.v1 - v) * self.ppt

    def add(self, sid: str, x: float, y: float, **kw) -> Item:
        if sid not in self.bank.meta:
            raise KeyError(sid)
        it = Item(sid, x, y, **kw)
        self.items.append(it)
        return it

    # low-level blits
    @staticmethod
    def _blit_region(dst_h: int, dst_w: int, x: int, y: int, h: int, w: int):
        x0, y0 = max(x, 0), max(y, 0)
        x1, y1 = min(x + w, dst_w), min(y + h, dst_h)
        if x0 >= x1 or y0 >= y1:
            return None
        return (slice(y0, y1), slice(x0, x1)), (slice(y0 - y, y1 - y), slice(x0 - x, x1 - x))

    def over(self, canvas: np.ndarray, img: np.ndarray, x: int, y: int) -> None:
        r = self._blit_region(canvas.shape[0], canvas.shape[1], x, y, img.shape[0], img.shape[1])
        if r is None:
            return
        (dy, dx), (sy, sx) = r
        src = img[sy, sx]
        canvas[dy, dx] = canvas[dy, dx] * (1.0 - src[..., 3:]) + src[..., :3]

    def add_fx(self, img: np.ndarray, x: int, y: int) -> None:
        r = self._blit_region(self.h, self.w, x, y, img.shape[0], img.shape[1])
        if r is None:
            return
        (dy, dx), (sy, sx) = r
        self.fx[dy, dx] += img[sy, sx]

    # passes
    def splat_shadows(self) -> None:
        for it in self.items:
            if not it.shadow:
                continue
            m = self.bank.meta[it.sid]['shadow']
            px, py = self.to_px(it.x, it.y, 0.0)
            x = int(round(px - m['anchor'][0]))
            y = int(round(py - m['anchor'][1]))
            sh = self.bank.shadow(it.sid)
            r = self._blit_region(self.h, self.w, x, y, sh.shape[0], sh.shape[1])
            if r is None:
                continue
            (dy, dx), (sy, sx) = r
            self.sun_sh[dy, dx] = np.maximum(self.sun_sh[dy, dx], sh[sy, sx, 0])
            self.contact[dy, dx] = np.maximum(self.contact[dy, dx], sh[sy, sx, 1])

    def shade_ground(self, strength: float = 0.88) -> np.ndarray:
        tint = np.asarray((0.56, 0.47, 0.53), dtype=np.float32)
        k = 1.0 - (1.0 - tint) * (self.sun_sh * strength)[..., None]
        k = k * (1.0 - 0.38 * self.contact)[..., None]
        return self.ground * k

    def draw_items(self, canvas: np.ndarray, outline_px: float) -> None:
        def key(it: Item):
            return (it.sort_y if it.sort_y is not None else it.y, it.layer, it.x)

        for it in sorted(self.items, key=key):
            meta = self.bank.meta[it.sid]
            px, py = self.to_px(it.x, it.y, it.lift)
            ax, ay = meta['color']['anchor']
            if meta['category'] == 'unit':
                img, pad = self.bank.outlined(it.sid, outline_px)
            else:
                img, pad = self.bank.colour(it.sid), 0
            x = int(round(px - ax)) - pad
            y = int(round(py - ay)) - pad
            self.over(canvas, img, x, y)
            fx = self.bank.fx(it.sid)
            if fx is not None:
                self.add_fx(fx, x + pad, y + pad)

    def socket_px(self, it: Item, name: str) -> tuple[float, float]:
        meta = self.bank.meta[it.sid]
        px, py = self.to_px(it.x, it.y, it.lift)
        ax, ay = meta['color']['anchor']
        sx, sy = meta['sockets'][name]
        return px - ax + sx, py - ay + sy


# ---------------------------------------------------------------------------------------------------------------
# overlay painters (additive light / UI marks) — all in master px
# ---------------------------------------------------------------------------------------------------------------


def _seg_dist(xx, yy, p0, p1):
    (x0, y0), (x1, y1) = p0, p1
    dx, dy = x1 - x0, y1 - y0
    L2 = max(dx * dx + dy * dy, 1e-6)
    t = np.clip(((xx - x0) * dx + (yy - y0) * dy) / L2, 0.0, 1.0)
    return np.hypot(xx - (x0 + t * dx), yy - (y0 + t * dy))


def paint_line(fx: np.ndarray, p0, p1, colour, width: float, glow: float, gain: float = 1.0, fade: bool = True
               ) -> None:
    h, w = fx.shape[:2]
    pad = int(glow * 3 + width + 2)
    x0 = int(max(min(p0[0], p1[0]) - pad, 0))
    x1 = int(min(max(p0[0], p1[0]) + pad, w))
    y0 = int(max(min(p0[1], p1[1]) - pad, 0))
    y1 = int(min(max(p0[1], p1[1]) + pad, h))
    if x0 >= x1 or y0 >= y1:
        return
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    d = _seg_dist(xx, yy, p0, p1)
    core = np.clip(width - d + 0.5, 0, 1)
    halo = np.exp(-(d / max(glow, 1e-3)) ** 2) * 0.45
    a = (core + halo)
    if fade:
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        L2 = max(dx * dx + dy * dy, 1e-6)
        t = np.clip(((xx - p0[0]) * dx + (yy - p0[1]) * dy) / L2, 0.0, 1.0)
        a = a * (0.25 + 0.75 * t)
    fx[y0:y1, x0:x1] += np.asarray(colour, dtype=np.float32) * (a * gain)[..., None]


def paint_flash(fx: np.ndarray, c, r: float, colour, gain: float = 1.6) -> None:
    h, w = fx.shape[:2]
    x0, x1 = int(max(c[0] - r * 3, 0)), int(min(c[0] + r * 3, w))
    y0, y1 = int(max(c[1] - r * 3, 0)), int(min(c[1] + r * 3, h))
    if x0 >= x1 or y0 >= y1:
        return
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    dx, dy = xx - c[0], yy - c[1]
    d = np.hypot(dx, dy)
    ang = np.arctan2(dy, dx)
    star = np.exp(-(d / (r * (0.45 + 0.55 * np.abs(np.cos(ang * 2.0)) ** 6))) ** 2)
    fx[y0:y1, x0:x1] += np.asarray(colour, dtype=np.float32) * (star * gain)[..., None]


def paint_emp(light: np.ndarray, base: np.ndarray, c, radius: float, ppt: int, rng: np.random.Generator,
              targets: list | None = None) -> None:
    """CMB-50 EMP pulse on the ground plane (a circle stays a circle on the square oblique grid): a saturated cyan
    ring blended OVER the ground (additive light alone turns white on warm dirt), a faint inner wash, a soft halo
    and crackle arcs (light layer, so they also play over the stunned units)."""
    h, w = light.shape[:2]
    cyan = np.asarray((0.42, 0.9, 1.0), dtype=np.float32)
    R = radius * ppt
    pad = R + ppt * 0.6
    x0, x1 = int(max(c[0] - pad, 0)), int(min(c[0] + pad, w))
    y0, y1 = int(max(c[1] - pad, 0)), int(min(c[1] + pad, h))
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    d = np.hypot(xx - c[0], yy - c[1])
    core = np.exp(-((d - R) / (ppt * 0.028)) ** 2) * 0.9
    wash = np.clip(d / R, 0, 1) ** 4 * 0.16 * (d < R)
    a = np.clip(core + wash, 0, 1)[..., None]
    base[y0:y1, x0:x1] = base[y0:y1, x0:x1] * (1 - a) + cyan * a
    halo = np.exp(-((d - R) / (ppt * 0.13)) ** 2) * 0.1
    light[y0:y1, x0:x1] += cyan * halo[..., None]

    def bolt(p, q, jag, steps):
        pts = [np.asarray(p, dtype=np.float32)]
        for i in range(1, steps):
            t = i / steps
            base = np.asarray(p) * (1 - t) + np.asarray(q) * t
            nrm = np.asarray((-(q[1] - p[1]), q[0] - p[0]), dtype=np.float32)
            nrm /= max(np.linalg.norm(nrm), 1e-6)
            pts.append(base + nrm * rng.uniform(-jag, jag))
        pts.append(np.asarray(q, dtype=np.float32))
        for a, b in zip(pts[:-1], pts[1:]):
            paint_line(light, tuple(a), tuple(b), (0.35, 0.82, 1.0), ppt * 0.008, ppt * 0.03, 0.6, fade=False)

    for k in range(7):
        a0 = rng.uniform(0, 2 * math.pi)
        a1 = a0 + rng.uniform(0.25, 0.6)
        p = (c[0] + math.cos(a0) * R, c[1] + math.sin(a0) * R)
        q = (c[0] + math.cos(a1) * R * rng.uniform(0.82, 1.05), c[1] + math.sin(a1) * R * rng.uniform(0.82, 1.05))
        bolt(p, q, ppt * 0.1, 6)
    for t in targets or []:
        for k in range(2):
            a0 = rng.uniform(0, 2 * math.pi)
            p = (t[0] + math.cos(a0) * ppt * 0.45, t[1] + math.sin(a0) * ppt * 0.3)
            q = (t[0] + math.cos(a0 + 2.2) * ppt * 0.4, t[1] + math.sin(a0 + 2.2) * ppt * 0.35)
            bolt(p, q, ppt * 0.08, 5)


def paint_blood(ground: np.ndarray, c, ppt: int, rng: np.random.Generator, n: int = 6, spread: float = 0.35) -> None:
    h, w = ground.shape[:2]
    blood = np.asarray(rgb('blood'), dtype=np.float32)
    dark = np.asarray(rgb('bloodDark'), dtype=np.float32)
    for i in range(n):
        cx = c[0] + rng.normal(0, spread * ppt)
        cy = c[1] + rng.normal(0, spread * ppt * 0.7)
        r = ppt * (0.025 + 0.05 * rng.random()) * (1.6 if i == 0 else 1.0)
        x0, x1 = int(max(cx - r * 2, 0)), int(min(cx + r * 2, w))
        y0, y1 = int(max(cy - r * 2, 0)), int(min(cy + r * 2, h))
        if x0 >= x1 or y0 >= y1:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        e = np.hypot((xx - cx) / 1.0, (yy - cy) / 0.8)
        a = np.clip(r - e + 0.5, 0, 1) * 0.92
        rim = np.clip(r * 0.7 - e + 0.5, 0, 1)
        col = dark * (1 - rim[..., None]) + blood * rim[..., None]
        ground[y0:y1, x0:x1] = ground[y0:y1, x0:x1] * (1 - a[..., None]) + col * a[..., None]
        hl = np.clip(r * 0.2 - np.hypot(xx - cx - r * 0.3, yy - cy + r * 0.3) + 0.5, 0, 1) * 0.12
        ground[y0:y1, x0:x1] += hl[..., None]


def paint_hp(canvas: np.ndarray, c, ppt: int, frac: float, gold: bool = False) -> None:
    w_, h_ = ppt * 0.46, ppt * 0.065
    x0, y0 = int(c[0] - w_ / 2), int(c[1] - h_ / 2)
    x1, y1 = int(c[0] + w_ / 2), int(c[1] + h_ / 2)
    b = max(2, int(ppt * 0.014))
    rim = np.asarray(rgb('gold') if gold else (0.1, 0.08, 0.07), dtype=np.float32)
    canvas[y0 - b:y1 + b, x0 - b:x1 + b] = rim
    canvas[y0:y1, x0:x1] = (0.16, 0.12, 0.11)
    xf = x0 + int((x1 - x0) * frac)
    canvas[y0:y1, x0:xf] = (0.86, 0.22, 0.17)
    canvas[y0:y0 + max(1, (y1 - y0) // 3), x0:xf] = (0.97, 0.45, 0.38)


def bloom(src: np.ndarray, ppt: int) -> np.ndarray:
    b1 = ndimage.gaussian_filter(src, (ppt * 0.04, ppt * 0.04, 0))
    b2 = ndimage.gaussian_filter(src, (ppt * 0.16, ppt * 0.16, 0))
    return b1 * 0.32 + b2 * 0.3


def finish(canvas: np.ndarray, fx: np.ndarray, ppt: int, light: np.ndarray | None = None) -> np.ndarray:
    """Sprite emission is already in the colour sprites: it only feeds the bloom. Painted light (tracers, EMP) is
    added directly and blooms too. Then a soft highlight roll-off instead of a hard clip."""
    x = canvas + bloom(fx, ppt)
    if light is not None:
        x = x + light + bloom(light, ppt) * 0.8
    knee = 0.85
    y = np.where(x < knee, x, knee + (1 - knee) * (1 - np.exp(-(x - knee) / (1 - knee))))
    return np.clip(y, 0, 1)
