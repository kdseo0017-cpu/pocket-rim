"""
Battery (1x2, rotatable — buildConfig.battery size {w: 1, h: 2}, MAP-51 rotation 0 = facing north).

Structure sheet: a dark metal cage around a glass capacitor cell with a coil, top cap disc, copper brackets and side
coil radiators; off = grey glass / dark coil, on = cyan glow. On the square oblique grid the cell stands on the FRONT
tile and a low control console with a 4-cell charge gauge (readable from any rotation) sits on the other tile.

Fill: the cell's glowing liquid column rises with the stored-energy ratio and the coil / gauge brighten with it, so
the charge level reads at a glance (CMB-50 EMP pulses spend battery energy).
"""

from __future__ import annotations

import math

from mathutils import Matrix, Vector

from ..blender_studio import Studio
from ..geo import Builder, rot_x, rot_y, rot_z, tr

FILLS = (0.0, 0.25, 0.5, 0.75, 1.0)
GAUGE_CELLS = 4


def footprint(rotation: int) -> tuple[int, int]:
    return (1, 2) if rotation % 2 == 0 else (2, 1)


def _glow(st: Studio, token: str, strength: float):
    """Emissive part: a DARK albedo + emission, so the developed sprite stays saturated cyan instead of clipping
    to white (emission is added after the toon light)."""
    from ..palette import rgb
    if strength <= 0:
        return st.pmat('coilOff')
    r, g, b = rgb(token)
    return st.material(f'glow_{token}_{strength:.2f}', (r * 0.3, g * 0.3, b * 0.3), emit=(r, g, b),
                       emit_strength=strength)


def build(st: Studio, rotation: int, fill: float) -> dict:
    """Anchor = centre of the footprint's top-left (min x, min game-y) tile at the world origin."""
    w, h = footprint(rotation)
    # footprint centre relative to the anchor tile centre (world, y = north)
    centre = Vector(((w - 1) / 2, -(h - 1) / 2, 0.0))
    M = tr(*centre) @ rot_z(-90.0 * rotation)
    b = Builder(st, M, prefix='battery')
    frame = st.pmat('battFrame')
    frame_d = st.pmat('battFrameDark')
    copper = st.pmat('copper')
    steel_l = st.pmat('steelLight')
    on = fill > 0

    # ------------------------------------------------------------------ capacitor cell (front tile: local +y)
    cy = 0.5
    b.box((0, cy, 0.04), (0.78, 0.78, 0.08), frame_d, bevel=0.02)
    b.cylinder((0, cy, 0.11), 0.34, 0.07, frame, seg=32)
    cell_r = 0.235
    z0, z1 = 0.15, 0.73
    # glass shell: lower part glows (liquid column), upper part is "empty" glass
    level = z0 + (z1 - z0) * fill
    if fill > 0:
        glow = st.material(f'cellLiquid{fill:.2f}', (0.05, 0.24, 0.3), emit=(0.32, 0.89, 1.0),
                           emit_strength=0.55 + 0.6 * fill)
        b.cylinder((0, cy, (z0 + level) / 2), cell_r, level - z0, glow, seg=32)
    if level < z1 - 1e-3:
        b.cylinder((0, cy, (level + z1) / 2), cell_r, z1 - level, st.pmat('glassOff'), seg=32)
    # coil: a helix wound on the cell
    coil_mat = _glow(st, 'glowCore', 0.9 + 0.6 * fill) if on else st.pmat('coilOff')
    pts = []
    turns = 5.0
    for i in range(0, 161):
        a = 2 * math.pi * turns * i / 160
        z = z0 + 0.05 + (z1 - z0 - 0.1) * i / 160
        pts.append((math.cos(a) * (cell_r + 0.012), cy + math.sin(a) * (cell_r + 0.012), z))
    b.tube(pts, 0.014, coil_mat)
    # collars + cap disc
    b.cylinder((0, cy, z0 + 0.015), cell_r + 0.035, 0.05, frame_d, seg=32)
    b.cylinder((0, cy, z1 - 0.01), cell_r + 0.04, 0.05, frame_d, seg=32)
    b.cylinder((0, cy, z1 + 0.05), 0.31, 0.06, frame, seg=32)
    b.cylinder((0, cy, z1 + 0.095), 0.15, 0.04, steel_l, seg=24)
    b.cylinder((0, cy, z1 + 0.13), 0.05, 0.05, _glow(st, 'glowCyan', 0.6 + 0.8 * fill) if on else frame_d, seg=16)
    # cage posts with copper brackets
    for k in range(4):
        a = math.radians(45 + 90 * k)
        px, py = math.cos(a) * 0.31, cy + math.sin(a) * 0.31
        b.box((px, py, (0.1 + z1 + 0.06) / 2), (0.055, 0.055, z1 - 0.04), frame_d, bevel=0.01)
        for zz in (z0 + 0.08, z1 - 0.08):
            b.box((px * 0.93, cy + (py - cy) * 0.93, zz), (0.07, 0.07, 0.04), copper, rot=rot_z(45 + 90 * k),
                  bevel=0.008)
    # side coil radiators (left / right of the cell)
    for s in (-1, 1):
        for k in range(5):
            zz = 0.22 + 0.075 * k
            b.cylinder((s * 0.37, cy, zz), 0.05, 0.03, copper, seg=16)
        b.box((s * 0.37, cy, 0.4), (0.024, 0.024, 0.42), frame_d)

    # ------------------------------------------------------------------ control console (back tile: local -y)
    by = -0.5
    b.box((0, by, 0.17), (0.72, 0.6, 0.34), frame, bevel=0.035)
    b.box((0, by, 0.02), (0.78, 0.66, 0.04), frame_d, bevel=0.01)
    # top panel with the charge gauge
    b.box((0, by, 0.345), (0.62, 0.46, 0.02), frame_d, bevel=0.006)
    lit = int(round(fill * GAUGE_CELLS))
    for k in range(GAUGE_CELLS):
        x = -0.21 + 0.14 * k
        if k < lit:
            m = _glow(st, 'glowCyan', 1.25)
        else:
            m = st.pmat('glassOff', 0.8)
        b.box((x, by + 0.04, 0.36), (0.1, 0.22, 0.02), m, bevel=0.006)
    # status LED: amber when charging / red when empty
    led = st.material('ledAmber', (1.0, 0.69, 0.18), emit=(1.0, 0.69, 0.18), emit_strength=2.0) if on else \
        st.material('ledRed', (1.0, 0.29, 0.23), emit=(1.0, 0.29, 0.23), emit_strength=2.0)
    b.ellipsoid((0.24, by - 0.14, 0.36), (0.03, 0.03, 0.02), led)
    # front vent slats (camera side when rotation 0) + side slats
    for k in range(4):
        b.box((-0.1 + 0.07 * k, by - 0.305, 0.17), (0.04, 0.02, 0.2), frame_d)
    # cables console -> cell
    for s in (-1, 1):
        b.tube([(s * 0.18, by + 0.28, 0.2), (s * 0.2, by + 0.46, 0.12), (s * 0.2, cy - 0.38, 0.1),
                (s * 0.16, cy - 0.3, 0.12)], 0.028, st.pmat('gunDark'))
    return {'kind': 'battery', 'rotation': rotation, 'fill': fill, 'footprint': list(footprint(rotation))}
