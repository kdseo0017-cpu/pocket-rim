"""
Kit mask resolution for preview layouts (pure Python). Same bits as src/render/renderer.ts (N=1 E=2 S=4 W=8, game
y south). Pieces of one FAMILY connect: sandbag <-> barricade form one defence line (day-2 renderer change, see
README); a piece whose neighbour is another kit of the family uses the matching cross-kit junction sprite.
"""

from __future__ import annotations

GAME_DIRS = ((1, 0, -1), (2, 1, 0), (4, 0, 1), (8, -1, 0))  # bit, dx, dy (game y south)

#: The 16-mask showcase layout (every mask 0..15 appears once or more): a 5x5 window frame (corners, tees, cross,
#: straights), a 3-tile vertical run (ends N / S), a 2-tile horizontal run (ends E / W) and an isolated piece.
SHOWCASE = (
    'XXXXX.X.X',
    'X.X.X.X..',
    'XXXXX.X..',
    'X.X.X....',
    'XXXXX.XX.',
)


def kit_masks(pieces: dict[str, list[tuple[int, int]]], family: dict[str, str]
              ) -> dict[tuple[int, int], tuple[str, int, dict[int, str]]]:
    at: dict[tuple[int, int], str] = {}
    for kind, tiles in pieces.items():
        for t in tiles:
            at[t] = kind
    out = {}
    for (x, y), kind in at.items():
        mask = 0
        nb: dict[int, str] = {}
        for bit, dx, dy in GAME_DIRS:
            other = at.get((x + dx, y + dy))
            if other is not None and family.get(other, other) == family.get(kind, kind):
                mask |= bit
                nb[bit] = other
        out[(x, y)] = (kind, mask, nb)
    return out


def showcase_tiles() -> list[tuple[int, int]]:
    return [(x, y) for y, row in enumerate(SHOWCASE) for x, ch in enumerate(row) if ch == 'X']


# ---------------------------------------------------------------------------------------------------------------------
# rampart (메시지 Z): which parapet overlay pieces a tile carries. The reference rule S3 connects the game to (README).
# ---------------------------------------------------------------------------------------------------------------------

#: Edge letter of the rampart overlay ids -> game (dx, dy) of the neighbour across that edge (game y south).
EDGE_VEC = {'n': (0, -1), 'e': (1, 0), 's': (0, 1), 'w': (-1, 0)}
#: Corner pieces in selection order: name -> (north / south edge, east / west edge).
CORNER_EDGES = (('ne', ('n', 'e')), ('nw', ('n', 'w')), ('se', ('s', 'e')), ('sw', ('s', 'w')))


def rampart_overlays(outward: dict[tuple[int, int], set[str] | frozenset[str]]) -> dict[tuple[int, int], list[str]]:
    """Overlay pieces per rampart tile, drawn over its body (kit/rampart<Tier>/m<mask>) in this order.

    `outward` maps EVERY rampart tile (game x, y) to its outer edges ('n' 'e' 's' 'w', chosen at build time; an empty
    set for walkway / inner tiles). Rule:
      1. corner_<c> for each corner c (order ne, nw, se, sw) whose two edges are both outer and not yet used;
      2. crenel_<e> for every outer edge e left over;
      3. notch_<c> where the parapet turns round an INSIDE corner c of the tile: the east / west neighbour on c's side
         has c's north / south edge outer, the north / south neighbour on c's side has c's east / west edge outer, and
         the tile itself has neither edge outer.
    Gate tiles are not rampart tiles (no key): a gate carries no parapet.
    """
    out: dict[tuple[int, int], list[str]] = {}
    for (x, y), edges in outward.items():
        left = set(edges)
        parts: list[str] = []
        for name, (a, b) in CORNER_EDGES:
            if a in left and b in left:
                parts.append(f'corner_{name}')
                left -= {a, b}
        parts += [f'crenel_{e}' for e in 'nesw' if e in left]
        for name, (a, b) in CORNER_EDGES:
            if a in edges or b in edges:
                continue
            p = outward.get((x + EDGE_VEC[b][0], y + EDGE_VEC[b][1]))
            q = outward.get((x + EDGE_VEC[a][0], y + EDGE_VEC[a][1]))
            if p is not None and q is not None and a in p and b in q:
                parts.append(f'notch_{name}')
        out[(x, y)] = parts
    return out


def ring_outward(walls: set[tuple[int, int]], gates: set[tuple[int, int]] = frozenset()
                 ) -> dict[tuple[int, int], set[str]]:
    """Preview helper (the game decides outer edges at build time): an edge of a wall tile is outer when the tile across
    it is open ground OUTSIDE every enclosure (reachable from beyond the layout's bounding box without crossing a wall
    or gate tile). Walls between two rings, and faces toward an enclosed yard, get no parapet."""
    solid = set(walls) | set(gates)
    xs = [x for x, _ in solid]
    ys = [y for _, y in solid]
    x0, x1, y0, y1 = min(xs) - 1, max(xs) + 1, min(ys) - 1, max(ys) + 1
    outside = {(x0, y0)}
    todo = [(x0, y0)]
    while todo:
        x, y = todo.pop()
        for dx, dy in EDGE_VEC.values():
            n = (x + dx, y + dy)
            if x0 <= n[0] <= x1 and y0 <= n[1] <= y1 and n not in solid and n not in outside:
                outside.add(n)
                todo.append(n)
    return {(x, y): {e for e, (dx, dy) in EDGE_VEC.items() if (x + dx, y + dy) in outside} for x, y in walls}


def rampart_masks(walls: set[tuple[int, int]], gates: set[tuple[int, int]] = frozenset()) -> dict[tuple[int, int], int]:
    """Connection mask of each wall tile: a gate tile counts as connected (the wall runs into the gate pillars)."""
    pieces = {'rampart': sorted(walls), 'gate': sorted(gates)}
    return {t: mask for t, (kind, mask, _nb) in kit_masks(pieces, {'gate': 'rampart'}).items() if kind == 'rampart'}
