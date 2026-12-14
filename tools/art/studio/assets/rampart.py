"""
Rampart (방벽) and gate (성문) in four material tiers (메시지 Z, OQ-336 결정 9 · 추가 결정 D, 2026-12-14).

Pieces (studio/registry.py ids, all oblique kit sprites with the own / stub partition of the connected kits):

  kit/rampart<Tier>/m<mask>       BODY: one full-tile deck block (deck height = 1 otter, config.RAMPART) for each
                                  connection mask N=1 E=2 S=4 W=8 (the same bits as the wall kits). The deck is the
                                  walkable top; the south face is the only side the camera sees.
  kit/rampart<Tier>/crenel_<e>    PARAPET STRIP on one outer edge e of a tile (sill + two merlons), drawn OVER the
                                  body. Which edges are outer is chosen at build time, so the same body shape carries
                                  its teeth on any side.
  kit/rampart<Tier>/corner_<c>    CONVEX CORNER: both strips of a tile whose two adjacent edges are outer, joined by
                                  one L-shaped corner merlon (replaces the two strips on that tile).
  kit/rampart<Tier>/notch_<c>     CONCAVE CORNER fill: the sill square at corner c of a tile where the parapet turns
                                  around an inside corner (the two strips meeting there belong to the neighbours).
  kit/gate<Tier>/<state>_<orient> GATE: 2 x 2 tiles, open top (a roofed passage would hide the way through from the
                                  60 deg camera when it runs east-west), two pillars + doors (wood, stone) or a
                                  shutter (concrete, alloy). ns = the passage runs north-south.

Merlons sit INSIDE a tile (config merlonCentres), only the low sill crosses tile edges: a strip that ends (wall end,
gate) never cuts a merlon in half, and the selection table (kit_layout.rampart_overlays) stays per tile.
Coplanar overlapping faces are avoided as in kit.py (corner merlon = two abutting boxes, never overlapping).
"""

from __future__ import annotations

from mathutils import Matrix, Vector

from .. import config
from ..blender_studio import Studio
from ..geo import Builder, rot_y, rot_z, tr
from .kit import DIR_BITS, DIR_VEC, E, N, OPP, S, W, _hash01

R = config.RAMPART
H = R['deckHeight']
PD = R['parapetDepth']
SILL = R['sillHeight']
MER = R['merlonHeight']
MW = R['merlonWidth']
TIERS: tuple[str, ...] = R['tiers']

EDGE_BIT = {'n': N, 'e': E, 's': S, 'w': W}
BIT_EDGE = {b: e for e, b in EDGE_BIT.items()}
#: rot_z (deg) taking strip-local axes onto an edge: local +y = the edge's outward normal, local x runs along it.
EDGE_ROT = {N: 0.0, W: 90.0, S: 180.0, E: -90.0}
#: corner name -> (north / south edge, east / west edge)
CORNERS = {'ne': (N, E), 'nw': (N, W), 'se': (S, E), 'sw': (S, W)}
OVERLAYS: tuple[str, ...] = (tuple(f'crenel_{e}' for e in 'nesw') + tuple(f'corner_{c}' for c in CORNERS)
                             + tuple(f'notch_{c}' for c in CORNERS))
GATE_STATES = ('closed', 'open')
GATE_ORIENTS = ('ns', 'ew')


# ---------------------------------------------------------------------------------------------------------------
# small helpers
# ---------------------------------------------------------------------------------------------------------------


def _box(b: Builder, x0: float, x1: float, y0: float, y1: float, z0: float, z1: float, mat, bevel: float = 0.0):
    return b.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), mat, bevel=bevel)


def _rbox(b: Builder, x0: float, x1: float, y0: float, y1: float, z0: float, z1: float, mat):
    """Box as a real-size mesh (object coordinates = builder-local tiles): for grid / stripe materials."""
    return b.prism([(y0, z0), (y1, z0), (y1, z1), (y0, z1)], x0, x1, 'x', mat)


def _srgb(token: str) -> tuple[float, float, float]:
    from ..palette import rgb
    return rgb(token)


def _edge(b: Builder, bit: int) -> Builder:
    return b.child(rot_z(EDGE_ROT[bit]))


def _corner_t(edge_bit: int, sx: int, sy: int) -> float:
    """Strip-local x of the tile corner (sx * 0.5, sy * 0.5) on the strip of `edge_bit` (+-0.5)."""
    v = rot_z(EDGE_ROT[edge_bit]).inverted() @ Vector((sx * 0.5, sy * 0.5, 0.0))
    return 0.5 if v.x > 0 else -0.5


def _corner_signs(name: str) -> tuple[int, int]:
    ns, ew = CORNERS[name]
    return (1 if ew == E else -1), (1 if ns == N else -1)


# ---------------------------------------------------------------------------------------------------------------
# body (deck block)
# ---------------------------------------------------------------------------------------------------------------


def _deck(st: Studio, b: Builder, tier: str) -> float:
    """Walkable top of one tile, z up to H. Returns the z the core block stops at."""
    if tier == 'Wood':
        th, n, gap, ch = 0.05, 6, 0.014, 0.012
        pitch = 1.0 / n
        for k in range(n):
            yc = -0.5 + pitch * (k + 0.5)
            mat = st.pmat('timberLight', 0.92 + 0.12 * _hash01(yc, 1.3))
            y0, y1 = yc - pitch / 2 + gap / 2, yc + pitch / 2 - gap / 2
            b.prism([(y0, H - th), (y1, H - th), (y1, H - ch), (y1 - ch, H), (y0 + ch, H), (y0, H - ch)],
                    -0.5, 0.5, 'x', mat)
        return H - th
    if tier == 'Stone':
        th, j = 0.05, 0.012
        for ix in (-1, 1):
            for iy in (-1, 1):
                cx, cy = ix * 0.25, iy * 0.25
                mat = st.pmat('stoneFlag', 0.9 + 0.14 * _hash01(cx, cy, 2.1))
                _box(b, cx - 0.25 + j, cx + 0.25 - j, cy - 0.25 + j, cy + 0.25 - j, H - th, H, mat, bevel=0.016)
        return H - th
    # concrete / alloy: a frame round a recessed steel grating panel (the inner walkway grating of the sheets)
    th, g = 0.06, 0.70
    if tier == 'Concrete':
        frame = st.pmat('concreteLight')
        grate = st.material('rampGrateC', _srgb('grateDark'), grid=(10.0, 0.36, _srgb('grate')))
    else:
        frame = st.pmat('alloyLight')
        grate = st.material('rampGrateA', _srgb('alloyTrim'), grid=(10.0, 0.36, _srgb('alloyDark')))
    h = g / 2
    _box(b, -0.5, 0.5, h, 0.5, H - th, H, frame)
    _box(b, -0.5, 0.5, -0.5, -h, H - th, H, frame)
    _box(b, -0.5, -h, -h, h, H - th, H, frame)
    _box(b, h, 0.5, -h, h, H - th, H, frame)
    _rbox(b, -h, h, -h, h, H - th, H - 0.022, grate)
    return H - th


def _south_face(st: Studio, b: Builder, tier: str, top: float) -> float:
    """Dressing of an open south face (the side the camera sees). Returns how far the core block is set back."""
    if tier == 'Wood':
        n = 6
        r = top / (2 * n)
        for k in range(n):
            z = r + 2 * r * k
            mat = st.pmat('timber', 0.9 + 0.14 * _hash01(z, 4.2))
            b.cylinder((0.0, -0.5 + r, z), r, 1.0, mat, rot=rot_y(90), seg=14)
        # binding post at the tile centre (no detail straddles a tile edge)
        _box(b, -0.045, 0.045, -0.53, -0.47, 0.0, top + 0.01, st.pmat('timberDark'), bevel=0.01)
        return r
    if tier == 'Stone':
        beam0 = top - 0.12
        courses = 3
        ch = beam0 / courses
        j = 0.012
        for c in range(courses):
            z0, z1 = c * ch, (c + 1) * ch
            cuts = (-0.5, -1 / 6, 1 / 6, 0.5) if c % 2 == 0 else (-0.5, -1 / 3, 0.0, 1 / 3, 0.5)
            for x0, x1 in zip(cuts[:-1], cuts[1:]):
                h = _hash01(x0, z0, 7.7)
                tok = 'stoneBlockLight' if h > 0.66 else ('stoneBlockDark' if h < 0.25 else 'stoneBlock')
                _box(b, x0 + j, x1 - j, -0.52, -0.44, z0 + j, z1 - j, st.pmat(tok, 0.96 + 0.06 * h), bevel=0.02)
        # the wood structure on the stone base: a timber beam under the deck
        _box(b, -0.5, 0.5, -0.525, -0.42, beam0, top, st.pmat('timber'), bevel=0.01)
        return 0.06
    if tier == 'Concrete':
        _box(b, -0.5, 0.5, -0.53, -0.46, 0.0, 0.12, st.pmat('concreteDark'), bevel=0.01)       # footing
        _box(b, -0.08, 0.08, -0.545, -0.47, 0.12, top - 0.02, st.pmat('concreteLight'), bevel=0.012)  # pilaster
        _box(b, -0.5, 0.5, -0.515, -0.49, top - 0.2, top - 0.13, st.pmat('steelDark'))        # steel band
        return 0.0
    # Alloy: reinforced-concrete footing + alloy plating + steel ribs
    _box(b, -0.5, 0.5, -0.515, -0.46, 0.0, 0.14, st.pmat('concreteDark'), bevel=0.01)
    _box(b, -0.5, 0.5, -0.53, -0.47, 0.14, top - 0.03, st.pmat('alloy'))
    _box(b, -0.055, 0.055, -0.56, -0.5, 0.1, top - 0.01, st.pmat('steelDark'), bevel=0.012)
    _box(b, -0.5, 0.5, -0.545, -0.52, top - 0.17, top - 0.11, st.pmat('alloyTrim'))
    for z in (0.3, 0.62):
        b.cylinder((0.0, -0.565, z), 0.018, 0.02, st.pmat('rivet'), rot=Matrix.Rotation(1.5708, 4, 'X'), seg=10)
    return 0.0


CORE = {'Wood': 'timberDark', 'Stone': 'stoneBlockDark', 'Concrete': 'concrete', 'Alloy': 'concrete'}


def body(st: Studio, b: Builder, tier: str, mask: int) -> None:
    top = _deck(st, b, tier)
    back = _south_face(st, b, tier, top) if not mask & S else 0.0
    _box(b, -0.5, 0.5, -0.5 + back, 0.5, 0.0, top, st.pmat(CORE[tier]))


# ---------------------------------------------------------------------------------------------------------------
# parapet (strip-local: the strip runs along x, band y in [0.5 - PD, 0.5], outward = +y)
# ---------------------------------------------------------------------------------------------------------------


def sill(st: Studio, b: Builder, tier: str, t0: float, t1: float) -> None:
    y0 = 0.5 - PD
    if tier == 'Wood':
        _box(b, t0, t1, y0, 0.5, H, H + SILL - 0.05, st.pmat('timberDark'))
        b.cylinder(((t0 + t1) / 2, 0.5 - PD / 2, H + SILL - 0.05), 0.05, t1 - t0, st.pmat('timber'),
                   rot=rot_y(90), seg=12)
    elif tier == 'Stone':
        _box(b, t0, t1, y0, 0.5, H, H + SILL, st.pmat('stoneBlock'))
    elif tier == 'Concrete':
        _box(b, t0, t1, y0, 0.5, H, H + SILL, st.pmat('concrete'))
    else:
        _box(b, t0, t1, y0, 0.5, H, H + SILL, st.pmat('alloy'))


def merlon(st: Studio, b: Builder, tier: str, t0: float, t1: float, drop: float = 0.0) -> None:
    """One merlon over [t0, t1] (strip-local), standing on the sill. `drop` lowers the top a hair (abutting parts)."""
    y0 = 0.5 - PD
    top = H + MER - drop
    if tier == 'Wood':
        # a palisade tooth: two rows of pointed stakes filling the parapet depth (one row reads as dots at game scale)
        n = max(2, int(round((t1 - t0) / 0.11)))
        r = 0.058
        z0 = H + SILL - 0.06
        for row, yc in enumerate((0.5 - PD / 4, 0.5 - 3 * PD / 4)):
            for k in range(n):
                x = t0 + r + (t1 - t0 - 2 * r) * (k / (n - 1))
                j = _hash01(x, 5.5 + row)
                h = top - 0.09 + 0.05 * j - 0.03 * row
                b.cylinder((x, yc, (z0 + h) / 2), r, h - z0, st.pmat('stake', 0.92 + 0.12 * j), seg=10)
                b.cone((x, yc, h + 0.05), r, 0.1, st.pmat('stakeTip'), seg=10)
        _box(b, t0 + 0.012, t1 - 0.012, y0 + 0.004, 0.496, top - 0.26, top - 0.225, st.pmat('ironBand'))
    elif tier == 'Stone':
        _box(b, t0, t1, y0, 0.5, H + SILL, top - 0.045, st.pmat('stoneBlockLight'), bevel=0.02)
        _box(b, t0, t1, y0, 0.5, top - 0.045, top, st.pmat('timber'), bevel=0.008)
    elif tier == 'Concrete':
        _box(b, t0, t1, y0, 0.5, H + SILL, top, st.pmat('concreteLight'), bevel=0.02)
    else:
        _box(b, t0, t1, y0, 0.5, H + SILL, top - 0.035, st.pmat('alloy'), bevel=0.012)
        _box(b, t0, t1, y0, 0.5, top - 0.035, top, st.pmat('alloyLight'), bevel=0.006)


def strip(st: Studio, tile: Builder, tier: str, bit: int) -> None:
    a = _edge(tile, bit)
    sill(st, a, tier, -0.5, 0.5)
    for c in R['merlonCentres']:
        merlon(st, a, tier, c - MW / 2, c + MW / 2)


def corner(st: Studio, tile: Builder, tier: str, name: str) -> None:
    """L-shaped parapet: arm A (north / south edge) owns the corner square, arm B stops at A's inner face."""
    sx, sy = _corner_signs(name)
    ea, eb = CORNERS[name]
    for k, bit in enumerate((ea, eb)):
        a = _edge(tile, bit)
        tc = _corner_t(bit, sx, sy)
        sgn = 1.0 if tc > 0 else -1.0
        end = 0.5 if k == 0 else 0.5 - PD
        lo, hi = (-0.5, end) if sgn > 0 else (-end, 0.5)
        sill(st, a, tier, lo, hi)
        far = -sgn * abs(R['merlonCentres'][0])
        merlon(st, a, tier, far - MW / 2, far + MW / 2)
        near0 = abs(R['merlonCentres'][0]) - MW / 2
        p0, p1 = sorted((sgn * near0, sgn * end))
        merlon(st, a, tier, p0, p1, drop=0.0 if k == 0 else 0.003)


def notch(st: Studio, tile: Builder, tier: str, name: str) -> None:
    sx, sy = _corner_signs(name)
    ea, _eb = CORNERS[name]
    a = _edge(tile, ea)
    tc = _corner_t(ea, sx, sy)
    lo, hi = (tc - PD, tc) if tc > 0 else (tc, tc + PD)
    sill(st, a, tier, lo, hi)


# ---------------------------------------------------------------------------------------------------------------
# gate (gate-local: centre of the 2 x 2 footprint at the origin, the passage runs along local y)
# ---------------------------------------------------------------------------------------------------------------

G = R['gate']


def _pillar(st: Studio, b: Builder, tier: str, s: int) -> None:
    pw = G['pillarWidth']
    top = H + G['pillarRise']
    x0, x1 = sorted((s * (1.0 - pw), s * 1.0))
    if tier == 'Wood':
        plank = st.material('gatePlankW', _srgb('timber'), stripes=(9.0, 0.18, _srgb('timberDark'), (0.0, 0.0, 1.0)))
        _rbox(b, x0 + 0.03, x1 - 0.03, -0.97, 0.97, 0.0, top - 0.06, plank)
        for px in (x0 + 0.075, x1 - 0.075):
            for py in (-0.925, 0.925):
                b.cylinder((px, py, (top + 0.02) / 2), 0.075, top + 0.02, st.pmat('stake'), seg=12)
                b.cone((px, py, top + 0.075), 0.075, 0.11, st.pmat('stakeTip'), seg=12)
        _box(b, x0 + 0.02, x1 - 0.02, -0.9, 0.9, top - 0.06, top, st.pmat('timberDark'), bevel=0.01)
    elif tier == 'Stone':
        course = st.material('gateStoneS', _srgb('stoneBlock'), stripes=(4.0, 0.06, _srgb('stoneBlockDark'),
                                                                         (0.0, 0.0, 1.0)))
        _rbox(b, x0, x1, -1.0, 1.0, 0.0, top - 0.06, course)
        _box(b, x0 - 0.01, x1 + 0.01, -1.0, 1.0, top - 0.06, top, st.pmat('timber'), bevel=0.01)
    elif tier == 'Concrete':
        _box(b, x0, x1, -1.0, 1.0, 0.0, top - 0.05, st.pmat('concreteLight'), bevel=0.02)
        _box(b, x0, x1, -1.0, 1.0, top - 0.05, top, st.pmat('capMetal'), bevel=0.01)
        _box(b, x0 - 0.012, x1 + 0.012, -1.0, 1.0, 0.0, 0.12, st.pmat('concreteDark'))
    else:
        _box(b, x0, x1, -1.0, 1.0, 0.0, top - 0.05, st.pmat('alloy'), bevel=0.014)
        _box(b, x0, x1, -1.0, 1.0, top - 0.05, top, st.pmat('alloyTrim'), bevel=0.008)
        for z in (0.32, 0.72):
            _box(b, x0 - 0.012, x1 + 0.012, -1.0, 1.0, z, z + 0.06, st.pmat('steelDark'))
        _box(b, x0 - 0.012, x1 + 0.012, -1.0, 1.0, 0.0, 0.12, st.pmat('concreteDark'))
    if tier in ('Concrete', 'Alloy'):
        # the shutter track on the passage side (both states: shows where the shutter runs)
        inner = x0 if s > 0 else x1
        d = 0.04 if s > 0 else -0.04
        dt = G['doorDepth']
        _box(b, *sorted((inner, inner - d)), -dt / 2 - 0.03, dt / 2 + 0.03, 0.0, G['doorHeight'] + 0.06,
             st.pmat('steelDark'))


def _leaf(st: Studio, b: Builder, tier: str, length: float) -> None:
    """One door leaf / shutter half in leaf-local coordinates: along +x from the hinge, centred on y = 0."""
    dh = G['doorHeight']
    dt = G['doorDepth']
    z0 = G['floorRise'] + 0.01
    if tier in ('Wood', 'Stone'):
        n = 4
        w = length / n
        tok = 'timberDark' if tier == 'Wood' else 'timber'
        for k in range(n):
            j = _hash01(k, 3.3, 1 if tier == 'Wood' else 2)
            _box(b, k * w + 0.006, (k + 1) * w - 0.006, -dt / 2, dt / 2, z0, dh, st.pmat(tok, 0.93 + 0.12 * j),
                 bevel=0.008)
        bands = (0.25, 0.72) if tier == 'Wood' else (0.18, 0.5, 0.82)
        for f in bands:
            z = z0 + (dh - z0) * f
            _box(b, 0.0, length, -dt / 2 - 0.014, dt / 2 + 0.014, z - 0.03, z + 0.03, st.pmat('ironBand'))
        # iron cap along the top: seen from above, a closed east-west gate is only this dark bar across the passage
        _box(b, 0.0, length, -dt / 2 - 0.01, dt / 2 + 0.01, dh, dh + 0.04, st.pmat('ironBand'))
    else:
        base, line = (('steel', 'steelDark') if tier == 'Concrete' else ('alloyLight', 'alloyDark'))
        slats = st.material(f'shutter{tier}', _srgb(base), stripes=(14.0, 0.28, _srgb(line), (0.0, 0.0, 1.0)))
        _rbox(b, 0.0, length, -dt / 2, dt / 2, z0 + 0.06, dh, slats)
        _box(b, 0.0, length, -dt / 2 - 0.01, dt / 2 + 0.01, z0, z0 + 0.06, st.pmat('alloyTrim' if tier == 'Alloy'
                                                                                    else 'steelDark'))
        # top rail (dark steel; hazard-striped on the alloy gate): the closed east-west gate reads as this bar from above
        if tier == 'Alloy':
            rail = st.material('gateHazard', _srgb('alloyTrim'), stripes=(7.0, 0.5, _srgb('hazard'), (1.0, 0.0, 1.0)))
        else:
            rail = st.pmat('steelDark')
        _rbox(b, 0.0, length, -dt / 2 - 0.01, dt / 2 + 0.01, dh, dh + 0.06, rail)


def gate(st: Studio, b: Builder, tier: str, state: str) -> None:
    pw = G['pillarWidth']
    w = 1.0 - pw
    fr = G['floorRise']
    floor_mat = {
        'Wood': st.material('gateFloorW', _srgb('timberLight'), stripes=(6.0, 0.08, _srgb('timberDark'),
                                                                         (0.0, 1.0, 0.0))),
        'Stone': st.material('gateFloorS', _srgb('stoneFlag'), grid=(3.0, 0.05, _srgb('stoneBlockDark'))),
        'Concrete': st.material('gateFloorC', _srgb('concreteDark'), grid=(2.0, 0.025, _srgb('concrete'))),
        'Alloy': st.material('gateFloorA', _srgb('alloyDark'), grid=(8.0, 0.3, _srgb('alloyTrim'))),
    }[tier]
    _rbox(b, -w, w, -1.0, 1.0, 0.0, fr, floor_mat)
    _box(b, -w, w, -0.07, 0.07, fr, fr + 0.025, st.pmat('ironBand' if tier in ('Wood', 'Stone') else 'steelDark'))
    for s in (-1, 1):
        _pillar(st, b, tier, s)
    swing = tier in ('Wood', 'Stone')
    if state == 'closed':
        for s in (-1, 1):
            # hinge at the pillar face, the leaf reaches the middle of the passage
            _leaf(st, b.child(tr(s * w, 0.0, 0.0) @ rot_z(180.0 if s > 0 else 0.0)), tier, w)
    elif swing:
        dt = G['doorDepth']
        for s in (-1, 1):
            # swung 90 deg to lie along the pillar on the +y side (north for ns, west for ew)
            _leaf(st, b.child(tr(s * (w - dt / 2), 0.0, 0.0) @ rot_z(90.0)), tier, w)
    # concrete / alloy open: the shutter halves are drawn back into the pillars (nothing across the passage)


# ---------------------------------------------------------------------------------------------------------------
# builds (piece at the origin + context stubs)
# ---------------------------------------------------------------------------------------------------------------


def _neighbour_mask(mask: int, bit: int) -> int:
    """Mask guessed for the stub neighbour on side `bit`: a straight continuation keeping our cross connections."""
    along = bit | OPP[bit]
    return (mask & ~along) | along


def _stub(st: Studio, x: int, y: int, prefix: str) -> Builder:
    return Builder(st, tr(x, y, 0), stub=True, prefix=prefix)


def build_body(st: Studio, tier: str, mask: int) -> dict:
    kind = f'rampart{tier}'
    tile = Builder(st, Matrix.Identity(4), prefix=kind)
    body(st, tile, tier, mask)
    for bit in DIR_BITS:
        if mask & bit:
            dx, dy = DIR_VEC[bit]
            body(st, _stub(st, dx, dy, kind + 'Stub'), tier, _neighbour_mask(mask, bit))
    return {'kind': kind, 'mask': mask, 'height': H}


def _with_strip(st: Studio, tier: str, x: int, y: int, bits: tuple[int, ...], kind: str) -> None:
    """Context stub: a neighbour tile body + its strips on `bits` (outer edges)."""
    b = _stub(st, x, y, kind + 'Stub')
    body(st, b, tier, 15 & ~sum(bits))
    for bit in bits:
        strip(st, b, tier, bit)


def build_overlay(st: Studio, tier: str, part: str) -> dict:
    kind = f'rampart{tier}'
    tile = Builder(st, Matrix.Identity(4), prefix=kind)
    shape, name = part.split('_')
    if shape == 'crenel':
        bit = EDGE_BIT[name]
        strip(st, tile, tier, bit)
        body(st, _stub(st, 0, 0, kind + 'Under'), tier, 15 & ~bit)
        # the strip continues along the edge on both sides
        for side in DIR_BITS:
            if side in (bit, OPP[bit]):
                continue
            dx, dy = DIR_VEC[side]
            _with_strip(st, tier, dx, dy, (bit,), kind)
    elif shape == 'corner':
        ea, eb = CORNERS[name]
        corner(st, tile, tier, name)
        body(st, _stub(st, 0, 0, kind + 'Under'), tier, 15 & ~(ea | eb))
        # each arm continues away from the corner: the north / south arm toward OPP of the east / west edge
        dx, dy = DIR_VEC[OPP[eb]]
        _with_strip(st, tier, dx, dy, (ea,), kind)
        dx, dy = DIR_VEC[OPP[ea]]
        _with_strip(st, tier, dx, dy, (eb,), kind)
    elif shape == 'notch':
        ea, eb = CORNERS[name]
        notch(st, tile, tier, name)
        body(st, _stub(st, 0, 0, kind + 'Under'), tier, 15)
        # P = the east / west neighbour carries the north / south strip, Q = the north / south one the east / west
        dx, dy = DIR_VEC[eb]
        _with_strip(st, tier, dx, dy, (ea,), kind)
        dx, dy = DIR_VEC[ea]
        _with_strip(st, tier, dx, dy, (eb,), kind)
    else:
        raise ValueError(part)
    return {'kind': kind}


#: Gate footprint (game convention: anchor = centre of the top-left (north-west) tile = the world origin).
GATE_CENTRE = (0.5, -0.5)


def gate_stub_tiles(orient: str) -> dict[tuple[int, int], int]:
    """World tile centre -> mask of the rampart bodies continuing the wall on both sides of the gate."""
    gate_tiles = {(0, 0), (1, 0), (0, -1), (1, -1)}
    if orient == 'ns':      # the wall runs east-west
        stubs = {(-1, 0), (-1, -1), (2, 0), (2, -1)}
        beyond = {(-2, 0), (-2, -1), (3, 0), (3, -1)}
    elif orient == 'ew':    # the wall runs north-south
        stubs = {(0, 1), (1, 1), (0, -2), (1, -2)}
        beyond = {(0, 2), (1, 2), (0, -3), (1, -3)}
    else:
        raise ValueError(orient)
    occ = gate_tiles | stubs | beyond
    out = {}
    for x, y in stubs:
        m = 0
        for bit in DIR_BITS:
            dx, dy = DIR_VEC[bit]
            if (x + dx, y + dy) in occ:
                m |= bit
        out[(x, y)] = m
    return out


def build_gate(st: Studio, tier: str, state: str, orient: str) -> dict:
    kind = f'gate{tier}'
    M = tr(GATE_CENTRE[0], GATE_CENTRE[1], 0.0) @ (rot_z(90.0) if orient == 'ew' else Matrix.Identity(4))
    gate(st, Builder(st, M, prefix=kind), tier, state)
    for (x, y), m in sorted(gate_stub_tiles(orient).items()):
        body(st, _stub(st, x, y, kind + 'Stub'), tier, m)
    return {'kind': kind, 'footprint': [2, 2]}
