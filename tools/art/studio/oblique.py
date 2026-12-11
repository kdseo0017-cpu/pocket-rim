"""
Oblique / ortho sprite framing math (pure Python + numpy, no bpy) — the 4-A "square-grid oblique bake".

World (Blender): x = east, y = north, z = up, 1 tile = 1.0 unit.
Game tile space: x = east, y = SOUTH (game_y = -world_y). The game Projection stays the top-down square grid.

Two sprite views share one orthographic Blender camera with elevation `theta` (angle between the view ray and the ground):

- 'oblique' (environment + every ground shadow): the render is squeezed so the GROUND stays a square grid.
    final u = x, final v = y + z * cot(theta)            (v points north / screen-up)
  An ortho camera gives cam_v = y*sin(theta) + z*cos(theta) = sin(theta) * v, so we render square pixels at
  S = ss * P / sin(theta) px per camera unit and box-resample the width by sin(theta) / ss and the height by 1 / ss.
  Ground features keep exactly P px per tile on both axes; a height h rises h * cot(theta) tiles on screen.

- 'ortho' (units): a plain ortho view (no squeeze) so round heads stay round; anchored at the foot point.
    final u = x, final v = y*sin(theta) + z*cos(theta)

Frame = [u0, u1] x [v0, v1] in final units (tiles), snapped outward to the 1/P pixel grid so the anchor (world
origin) lands on an integer pixel and adjacent kit tiles meet without sub-pixel seams.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Iterable, Sequence

import numpy as np

VIEW_MODES = ('oblique', 'ortho')


def vscale(mode: str, theta_deg: float) -> float:
    """cam_v = vscale * v (oblique: sin(theta); ortho: 1)."""
    if mode == 'oblique':
        return math.sin(math.radians(theta_deg))
    if mode == 'ortho':
        return 1.0
    raise ValueError(mode)


def project(mode: str, theta_deg: float, x: float, y: float, z: float) -> tuple[float, float]:
    """World point -> final sprite-space (u, v) in tiles (v up)."""
    t = math.radians(theta_deg)
    if mode == 'oblique':
        return x, y + z / math.tan(t)
    if mode == 'ortho':
        return x, y * math.sin(t) + z * math.cos(t)
    raise ValueError(mode)


@dataclass(frozen=True)
class Frame:
    """Final sprite frame in tiles (v up) + pixels per tile."""

    u0: float
    u1: float
    v0: float
    v1: float
    ppt: int

    @property
    def width_px(self) -> int:
        return int(round((self.u1 - self.u0) * self.ppt))

    @property
    def height_px(self) -> int:
        return int(round((self.v1 - self.v0) * self.ppt))

    @property
    def anchor_px(self) -> tuple[int, int]:
        """Pixel (column, row from the top) of the world origin projection (0, 0)."""
        return int(round(-self.u0 * self.ppt)), int(round(self.v1 * self.ppt))


def frame_from_points(
    mode: str,
    theta_deg: float,
    points: Iterable[Sequence[float]],
    ppt: int,
    margin: float = 0.0,
) -> Frame:
    """Smallest pixel-snapped frame holding the projections of `points` (+ margin tiles on every side)."""
    us: list[float] = []
    vs: list[float] = []
    for p in points:
        u, v = project(mode, theta_deg, p[0], p[1], p[2])
        us.append(u)
        vs.append(v)
    if not us:
        raise ValueError('no points')
    return snap_frame(min(us) - margin, max(us) + margin, min(vs) - margin, max(vs) + margin, ppt)


def snap_frame(u0: float, u1: float, v0: float, v1: float, ppt: int) -> Frame:
    return Frame(
        math.floor(u0 * ppt) / ppt,
        math.ceil(u1 * ppt) / ppt,
        math.floor(v0 * ppt) / ppt,
        math.ceil(v1 * ppt) / ppt,
        ppt,
    )


def box_points(x0: float, x1: float, y0: float, y1: float, z0: float, z1: float) -> list[tuple[float, float, float]]:
    return [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]


def shadow_points(
    points: Iterable[Sequence[float]], to_sun: Sequence[float]
) -> list[tuple[float, float, float]]:
    """Ground (z = 0) landing points of sun rays through `points` (to_sun = unit vector toward the sun)."""
    sx, sy, sz = to_sun
    out = []
    for x, y, z in points:
        k = z / sz
        out.append((x - sx * k, y - sy * k, 0.0))
    return out


@dataclass(frozen=True)
class RenderSetup:
    """Blender render parameters for one frame."""

    res_x: int
    res_y: int
    ortho_scale: float
    #: camera-plane centre (cam_u, cam_v)
    center_u: float
    center_v: float
    #: render px per camera unit (square pixels)
    px_per_cam: float


def render_setup(mode: str, theta_deg: float, frame: Frame, ss: int) -> RenderSetup:
    """Square-pixel render covering `frame` with its left / top edges exactly on u0 / v1."""
    k = vscale(mode, theta_deg)
    s = ss * frame.ppt / k
    res_y = int(round((frame.v1 - frame.v0) * frame.ppt * ss))
    res_x = int(math.ceil((frame.u1 - frame.u0) * s - 1e-9))
    cam_w = res_x / s
    cam_h = res_y / s
    center_u = frame.u0 + cam_w / 2
    center_v = frame.v1 * k - cam_h / 2
    return RenderSetup(res_x, res_y, max(cam_w, cam_h), center_u, center_v, s)


def area_weights(n_out: int, n_in: int, scale: float, offset: float = 0.0) -> np.ndarray:
    """
    (n_out, n_in) box-filter matrix: output pixel i covers input interval [offset + i*scale, offset + (i+1)*scale]
    (input pixel j covers [j, j+1]); rows sum to the covered fraction (1 inside the input).
    """
    w = np.zeros((n_out, n_in), dtype=np.float64)
    for i in range(n_out):
        a = offset + i * scale
        b = a + scale
        j0 = max(int(math.floor(a)), 0)
        j1 = min(int(math.ceil(b)), n_in)
        for j in range(j0, j1):
            ov = min(b, j + 1) - max(a, j)
            if ov > 0:
                w[i, j] = ov / scale
    return w


def resample(img: np.ndarray, out_w: int, out_h: int, sx: float, sy: float, ox: float = 0.0, oy: float = 0.0) -> np.ndarray:
    """
    Area-resample an (H, W, C) float image: output pixel (i, j) covers input x in [ox + i*sx, ox + (i+1)*sx] and
    y in [oy + j*sy, ...]. Colour channels must already be premultiplied by alpha when alpha matters.
    """
    h, w = img.shape[:2]
    wx = area_weights(out_w, w, sx, ox).astype(np.float32)
    wy = area_weights(out_h, h, sy, oy).astype(np.float32)
    flat = img.reshape(h, w, -1)
    tmp = np.einsum('jy,yxc->jxc', wy, flat, optimize=True)
    out = np.einsum('ix,jxc->jic', wx, tmp, optimize=True)
    return out.reshape(out_h, out_w, *img.shape[2:])


def render_to_develop(img: np.ndarray, setup: RenderSetup, frame: Frame, ss: int, dev_scale: int) -> np.ndarray:
    """Render-resolution pass -> develop resolution (dev_scale * ppt px per tile, square pixels, frame-exact)."""
    out_w = frame.width_px * dev_scale
    out_h = frame.height_px * dev_scale
    # one develop px = 1 / (dev_scale * ppt) tiles; one render px = 1 / px_per_cam cam units (cam_u = u).
    sx = setup.px_per_cam / (dev_scale * frame.ppt)
    sy = ss / dev_scale
    return resample(img, out_w, out_h, sx, sy)


def sun_vector(azimuth_deg: float, elevation_deg: float) -> tuple[float, float, float]:
    """Unit vector toward the sun; azimuth measured from east (+x) counter-clockwise toward north (+y)."""
    a = math.radians(azimuth_deg)
    e = math.radians(elevation_deg)
    return (math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e))
