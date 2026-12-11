"""
Connected structure kits (structure sheet 2026-12-10, re-photographed on the SQUARE oblique grid — the sheet's
diamond base plates are presentation only and are not modelled).

Every kit piece is one tile, built from a centre part + one ARM per connected side (masks N=1 E=2 S=4 W=8, the same
bits as src/render/renderer.ts). Each connected side also gets a CONTEXT STUB: the neighbour tile built as a straight
piece with AOV own = 0. Stubs are photographed (light, AO, outline continuity) and removed by the develop step, so
tiles meet without seams or double outlines.

Repeating details (sandbags, posts, brackets) are placed at fixed tile-local positions with a 1/3 or 1/2 period, and
any detail that straddles a tile edge is owned by the E / S arm only — so the neighbour's stub reproduces it exactly.
Jitter is hashed from tile-local positions for the same reason.
"""

from __future__ import annotations

import math

from mathutils import Matrix, Vector

from ..blender_studio import Studio
from ..geo import Builder, rot_y, rot_z, tr

N, E, S, W = 1, 2, 4, 8
DIR_BITS = (N, E, S, W)
DIR_VEC = {N: (0, 1), E: (1, 0), S: (0, -1), W: (-1, 0)}       # world (y = north)
DIR_ROT = {E: 0.0, N: 90.0, W: 180.0, S: -90.0}                 # rot_z taking arm-local +x onto the side
OPP = {N: S, S: N, E: W, W: E}
DIR_NAME = {N: 'N', E: 'E', S: 'S', W: 'W'}

KIT_KINDS = ('wall', 'sandbag', 'barricade', 'firingPlatform')
#: Top heights (tiles). firingPlatform = stand height (units on it are lifted by this * cot(theta)).
KIT_HEIGHT = {'wall': 0.85, 'sandbag': 0.42, 'barricade': 0.6, 'firingPlatform': 0.16}


def arms_of(mask: int) -> list[int]:
    """Drawn arms. An isolated piece (mask 0) defaults to a straight E-W run."""
    if mask == 0:
        return [E, W]
    return [b for b in DIR_BITS if mask & b]


def _hash01(*vals: float) -> float:
    h = 2166136261
    for v in vals:
        h ^= int(round(v * 997)) & 0xFFFFFFFF
        h = (h * 16777619) & 0xFFFFFFFF
    h ^= h >> 15
    h = (h * 2246822519) & 0xFFFFFFFF
    h ^= h >> 13
    return (h & 0xFFFF) / 65536.0


def _arm(tile: Builder, bit: int) -> Builder:
    return tile.child(rot_z(DIR_ROT[bit]))


def _tile_local(bit: int, p: tuple[float, float, float]) -> tuple[float, float, float]:
    v = rot_z(DIR_ROT[bit]) @ Vector(p)
    return (round(v.x, 3), round(v.y, 3), round(v.z, 3))


# ---------------------------------------------------------------------------------------------------------------
# wall — light concrete, flared base, metal cap rail with bolted brackets
# ---------------------------------------------------------------------------------------------------------------

WALL_T = 0.34


def _wall(st: Studio, tile: Builder, mask: int) -> None:
    """Centre block [-t, t]^2 + arms from t to the tile edge: no two parts share a coplanar face (Cycles would
    self-shadow / z-fight them)."""
    h = KIT_HEIGHT['wall']
    conc = st.pmat('concrete')
    conc_d = st.pmat('concreteDark')
    cap = st.pmat('capMetal')
    brk = st.pmat('bracket')
    rivet = st.pmat('rivet')
    t = WALL_T / 2
    body = h - 0.06  # the body stops under the cap rail
    fl = 0.06        # base flare overhang
    cw = WALL_T + 0.05
    base = [(-t - fl, 0.0), (t + fl, 0.0), (t + 0.012, 0.13), (-t - 0.012, 0.13)]
    # centre block + junction cap plate (a hair proud of the arm caps)
    tile.box((0, 0, body / 2), (WALL_T, WALL_T, body), conc)
    tile.prism(base, -t - fl, t + fl, 'x', conc_d)
    tile.prism(base, -t - fl, t + fl, 'y', conc_d)
    tile.box((0, 0, h - 0.031), (cw + 0.012, cw + 0.012, 0.07), cap, bevel=0.012)
    arms = arms_of(mask)
    for bit in arms:
        a = _arm(tile, bit)
        a.box(((t + 0.5) / 2, 0, body / 2), (0.5 - t, WALL_T, body), conc)
        a.prism(base, t + fl, 0.5, 'x', conc_d)
        a.box(((cw / 2 + 0.006 + 0.5) / 2, 0, h - 0.035), (0.5 - cw / 2 - 0.006, cw, 0.07), cap)
        # bolted bracket pairs at t = 0.34 (inside the arm) on both faces
        for s in (-1, 1):
            a.box((0.34, s * (t + 0.035), h - 0.085), (0.08, 0.02, 0.11), brk, bevel=0.006)
            for dz in (-0.025, 0.025):
                a.cylinder((0.34, s * (t + 0.047), h - 0.085 + dz), 0.011, 0.012, rivet,
                           rot=Matrix.Rotation(math.radians(90), 4, 'X'), seg=10)
        # vertical panel seam at t = 0.5 (owned by E / S arms)
        if bit in (E, S):
            for s in (-1, 1):
                a.box((0.5, s * (t + 0.003), body * 0.5), (0.014, 0.01, body * 0.72), conc_d)


# ---------------------------------------------------------------------------------------------------------------
# sandbags — 4 layers, 2 rows deep, stretcher bond with period 1/3
# ---------------------------------------------------------------------------------------------------------------

BAG_L = 1 / 3
BAG_W = 0.2
BAG_H = 0.105
SANDBAG_LAYERS = 4


def _bag(st: Studio, b: Builder, bit: int, t: float, row: float, layer: int, length: float = BAG_L,
         lift: float = 0.0) -> None:
    z = BAG_H * (layer + 0.5) - 0.006 * layer + lift
    tl = _tile_local(bit, (t, row, z))
    j = _hash01(*tl)
    j2 = _hash01(tl[0] + 3.1, tl[1] - 1.7, tl[2])
    token = 'sandbagAlt' if j > 0.62 else 'sandbag'
    mat = st.pmat(token, 0.95 + 0.07 * j2)
    yaw = (j - 0.5) * 7.0
    shrink = 0.012 + 0.012 * j2
    # per-bag height jitter (also keeps overlapping bags of one layer from sharing a coplanar top)
    c = (t, row + (j2 - 0.5) * 0.016, z + (j - 0.5) * 0.008)
    b.box(c, (length - shrink, BAG_W - 0.012, BAG_H + 0.018), mat, rot=rot_z(yaw), bevel=0.048, segs=3)


def _sandbag(st: Studio, tile: Builder, mask: int) -> None:
    arms = arms_of(mask)
    has_x = any(b in (E, W) for b in arms)
    has_y = any(b in (N, S) for b in arms)
    rows = (-BAG_W / 2, BAG_W / 2)
    centre_bit = E if has_x else N
    centre = _arm(tile, centre_bit)
    for layer in range(SANDBAG_LAYERS):
        if layer % 2 == 0:
            # layer A: centre bag at t = 0 (along x when the piece has an E / W arm)
            for r in rows:
                _bag(st, centre, centre_bit, 0.0, r, layer)
        elif has_x and has_y:
            # layer B at a corner / tee / cross: a square centre bag fills the bond gap, a hair higher than the arm
            # bags it overlaps (equal-height overlapping tops are coplanar and self-shadow black in Cycles)
            for r in rows:
                _bag(st, centre, centre_bit, 0.0, r, layer, length=0.4, lift=0.012)
    for bit in arms:
        a = _arm(tile, bit)
        for layer in range(SANDBAG_LAYERS):
            if layer % 2 == 0:
                for r in rows:
                    _bag(st, a, bit, 1 / 3, r, layer)
            else:
                for r in rows:
                    _bag(st, a, bit, 1 / 6, r, layer)
                    if bit in (E, S):
                        _bag(st, a, bit, 1 / 2, r, layer)
    if len(arms) == 1:
        a = _arm(tile, OPP[arms[0]])
        for layer in range(1, SANDBAG_LAYERS, 2):
            for r in rows:
                _bag(st, a, OPP[arms[0]], 1 / 6, r, layer)


# ---------------------------------------------------------------------------------------------------------------
# barricade — sloped steel barrier (reads from above on the oblique grid), posts, brace feet, hazard chevrons
# ---------------------------------------------------------------------------------------------------------------

BAR_BASE = 0.21
BAR_TOP = 0.055


def _barricade_run(st: Studio, a: Builder, t0: float, t1: float, posts: list[float]) -> None:
    h = KIT_HEIGHT['barricade']
    steel = st.pmat('steel')
    steel_d = st.pmat('steelDark')
    steel_l = st.pmat('steelLight')
    rivet = st.pmat('rivet')
    hz = st.material('hazardStripe', _srgb('gunDark'), stripes=(9.0, 0.5, _srgb('hazard'), (1.0, 0.0, 1.0)))
    prof = [(-BAR_BASE, 0.0), (BAR_BASE, 0.0), (BAR_TOP, h - 0.03), (-BAR_TOP, h - 0.03)]
    a.prism(prof, t0, t1, 'x', steel)
    # hazard band on both slopes
    z0, z1 = 0.25, 0.4

    def at(z: float) -> float:
        return BAR_BASE + (BAR_TOP - BAR_BASE) * (z / (h - 0.03))

    for s in (-1, 1):
        band = [(s * (at(z0) + 0.004), z0), (s * (at(z0) + 0.016), z0), (s * (at(z1) + 0.016), z1),
                (s * (at(z1) + 0.004), z1)]
        if s < 0:
            band = list(reversed(band))
        a.prism(band, t0, t1, 'x', hz)
    # top rail
    a.cylinder(((t0 + t1) / 2, 0, h - 0.03), 0.04, (t1 - t0), steel_l, rot=rot_y(90), seg=14)
    # foot skid plates
    for s in (-1, 1):
        a.box(((t0 + t1) / 2, s * (BAR_BASE - 0.01), 0.012), (t1 - t0, 0.06, 0.024), steel_d)
    for tp in posts:
        prof_post = [(-BAR_BASE - 0.02, 0.0), (BAR_BASE + 0.02, 0.0), (BAR_TOP + 0.02, h), (-BAR_TOP - 0.02, h)]
        a.prism(prof_post, tp - 0.028, tp + 0.028, 'x', steel_d)
        for s in (-1, 1):
            # diagonal brace foot
            p0 = Vector((tp, s * (BAR_BASE * 0.55), h * 0.45))
            p1 = Vector((tp, s * (BAR_BASE + 0.15), 0.02))
            a.limb(tuple(p0), tuple(p1), 0.022, steel_d)
            a.box((tp, s * (BAR_BASE + 0.15), 0.012), (0.09, 0.08, 0.024), steel_d, bevel=0.008)
            for zz in (0.12, 0.5):
                pz = h * zz
                a.ellipsoid((tp, s * (at(pz) + 0.03), pz), (0.012, 0.012, 0.012), rivet)


def _srgb(token: str) -> tuple[float, float, float]:
    from ..palette import rgb
    return rgb(token)


def _barricade(st: Studio, tile: Builder, mask: int) -> None:
    """Arms from the centre node to the edge; posts at t = 0.25 (every arm) and t = 0.5 (E / S arms own the edge)."""
    h = KIT_HEIGHT['barricade']
    arms = arms_of(mask)
    node = BAR_BASE + 0.012
    for bit in arms:
        a = _arm(tile, bit)
        posts = [0.27] + ([0.5] if bit in (E, S) else [])
        _barricade_run(st, a, 0.0, 0.5, posts)
    # centre node: a square frustum a hair larger than the arm profile (joins corners / tees cleanly)

    def frustum(bm):
        import bmesh as _bm
        lo = [bm.verts.new((x * node, y * node, 0.0)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        top = BAR_TOP + 0.012
        hi = [bm.verts.new((x * top, y * top, h - 0.02)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
        bm.faces.new(list(reversed(lo)))
        bm.faces.new(hi)
        _bm.ops.recalc_face_normals(bm, faces=list(bm.faces))

    tile._obj(st.new_mesh(frustum), Matrix.Identity(4), st.pmat('steelDark'))
    tile.cylinder((0, 0, h - 0.005), 0.05, 0.03, st.pmat('rivet'), seg=12)
    if len(arms) == 1:
        # closing end plate on the open side
        a = _arm(tile, OPP[arms[0]])
        prof_end = [(-BAR_BASE - 0.02, 0.0), (BAR_BASE + 0.02, 0.0), (BAR_TOP + 0.02, h), (-BAR_TOP - 0.02, h)]
        a.prism(prof_end, node - 0.004, node + 0.03, 'x', st.pmat('steelDark'))


# ---------------------------------------------------------------------------------------------------------------
# firing platform — metal grating deck on a low steel frame (structure sheet; config cost is wood -> see README)
# ---------------------------------------------------------------------------------------------------------------


def _platform(st: Studio, tile: Builder, mask: int) -> None:
    h = KIT_HEIGHT['firingPlatform']
    grate = st.material('grating', _srgb('grateDark'), grid=(11.0, 0.42, _srgb('grate')))
    frame = st.pmat('steelDark')
    frame_l = st.pmat('steel')
    real = mask  # the platform is not forced E-W when isolated
    x0 = -0.5 if real & W else -0.45
    x1 = 0.5 if real & E else 0.45
    y0 = -0.5 if real & S else -0.45
    y1 = 0.5 if real & N else 0.45
    d = 0.035
    tile.prism([(y0, h - d), (y1, h - d), (y1, h), (y0, h)], x0, x1, 'x', grate)
    # edge beams on open sides, cross beams under the deck
    for bit in DIR_BITS:
        if real & bit:
            continue
        a = _arm(tile, bit)
        a.box((0.45 - 0.025, 0, h - 0.04), (0.05, 0.92, 0.07), frame_l, bevel=0.006)
        a.box((0.45 - 0.025, 0, h + 0.014), (0.05, 0.92, 0.03), frame, bevel=0.005)
    tile.box((0, 0, h - 0.06), (0.9, 0.05, 0.04), frame)
    tile.box((0, 0, h - 0.06), (0.05, 0.9, 0.04), frame)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx = sx * 0.4
            cy = sy * 0.4
            tile.box((cx, cy, (h - 0.04) / 2), (0.06, 0.06, h - 0.04), frame, bevel=0.008)
            tile.box((cx, cy, 0.01), (0.1, 0.1, 0.02), frame_l, bevel=0.006)


KITS = {'wall': _wall, 'sandbag': _sandbag, 'barricade': _barricade, 'firingPlatform': _platform}


def build(st: Studio, kind: str, mask: int, neighbours: dict[int, str] | None = None) -> dict:
    """Build the piece at the origin + a context stub per connected side. Returns the sprite meta extras."""
    tile = Builder(st, Matrix.Identity(4), prefix=kind)
    KITS[kind](st, tile, mask)
    for bit in DIR_BITS:
        if not mask & bit:
            continue
        nk = (neighbours or {}).get(bit, kind)
        dx, dy = DIR_VEC[bit]
        stub = Builder(st, tr(dx, dy, 0), stub=True, prefix=f'{kind}Stub')
        KITS[nk](st, stub, bit | OPP[bit])
    return {'kind': kind, 'mask': mask, 'height': KIT_HEIGHT[kind],
            'neighbours': {DIR_NAME[b]: k for b, k in (neighbours or {}).items()}}
