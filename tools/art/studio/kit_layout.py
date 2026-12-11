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
