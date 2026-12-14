"""
Studio palette (sRGB hex). Every colour the photo studio paints comes from here, so 40~60 assets share one palette
(the bake enforces style; AI meshes are re-quantised onto these tokens by ingest.py).

Reference (director 2026-12-10): combat composition (warm red-brown dirt, olive tactical gear, cyan battery glow),
character sheet (brown / cream otters, weasel / raccoon / hyena / boar raiders), structure sheet (concrete, steel,
sandbags, grating, glowing capacitor).
"""

from __future__ import annotations

PALETTE: dict[str, str] = {
    # --- otters (colonists) ---
    'otterFurMid': '#8b5a3a',
    'otterFurLight': '#a9784e',
    'otterFurDark': '#5d3c2a',
    'otterCream': '#ecd2a6',
    'otterCreamWarm': '#dcb88a',
    'nose': '#2a1c17',
    'eye': '#1b1412',
    'eyeHighlight': '#ffffff',
    'whisker': '#f3ead9',
    'brow': '#3a2619',
    'mouth': '#3b221a',
    'mouthInside': '#7a2a26',
    'tooth': '#f4efe2',
    # --- colonist gear ---
    'olive': '#5e6a3b',
    'oliveDark': '#47512c',
    'oliveLight': '#78844d',
    'oliveSlate': '#4d5a46',
    'strap': '#3b3a31',
    'lensClear': '#9fb6bb',
    'lensAmber': '#e0a13c',
    'gunMetal': '#4c5157',
    'gunDark': '#30343a',
    'gunLight': '#6d737a',
    'headsetCup': '#3f4a33',
    # --- raiders ---
    'weaselFur': '#a8612e',
    'weaselBelly': '#efd6aa',
    'raccoonFur': '#8d8a85',
    'raccoonDark': '#2d2b2a',
    'raccoonLight': '#ddd9cf',
    'hyenaFur': '#bb925a',
    'hyenaSpot': '#5a3f25',
    'hyenaDark': '#3a2a1d',
    'boarFur': '#5b3a28',
    'leather': '#6b4a31',
    'leatherDark': '#4a3322',
    'raiderBlack': '#302e2b',
    'raiderRag': '#a63c2a',
    'raiderPants': '#4b4a3a',
    'beacon': '#ff9a3c',
    'gold': '#d8b24a',
    # --- structures ---
    'concrete': '#bdb9b0',
    'concreteDark': '#9d998f',
    'concreteLight': '#cfccc4',
    'capMetal': '#8e959c',
    'bracket': '#6c737a',
    'steel': '#808890',
    'steelDark': '#5c6369',
    'steelLight': '#9aa2a9',
    'hazard': '#dc8530',
    'rivet': '#aab0b6',
    'sandbag': '#cfba8a',
    'sandbagAlt': '#c3ab79',
    'sandbagTie': '#9d8558',
    'grate': '#6e757c',
    'grateDark': '#3d4247',
    'battFrame': '#4f555b',
    'battFrameDark': '#33383c',
    'copper': '#a9653a',
    'glassOff': '#4b5f66',
    'coilOff': '#66737a',
    'glowCyan': '#52e4ff',
    'glowCore': '#b4f6ff',
    'ledRed': '#ff4a3a',
    'ledAmber': '#ffb02e',
    # --- rampart / gate tiers (메시지 Z, 2026-12-14): ① wood ② stone + wood ③ reinforced concrete ④ alloy ---
    # wood: yellow-brown (kept apart from the red-brown dirt), stone: neutral grey, alloy: blue-grey
    'timber': '#a8784a',
    'timberDark': '#7a5432',
    'timberLight': '#c69a60',
    'stake': '#9a6c40',
    'stakeTip': '#d6b07a',
    'ironBand': '#3e3b38',
    'stoneBlock': '#a7a299',
    'stoneBlockLight': '#bcb7ad',
    'stoneBlockDark': '#8b867d',
    'stoneFlag': '#b3aea4',
    'alloy': '#8197ae',
    'alloyLight': '#a4b6c9',
    'alloyDark': '#5d6e84',
    'alloyTrim': '#48525f',
    # --- rocks (bedrock clusters) ---
    'rock': '#5b4c46',
    'rockDark': '#3c3330',
    'rockLight': '#7a675d',
    # --- ground / decals (mockup + future splat) ---
    'dirt': '#a8694b',
    'dirtDark': '#8e553f',
    'dirtLight': '#bd7c59',
    'dirtPebble': '#6f4a3a',
    'dirtGrass': '#8f7f4e',
    'rockFloor': '#977a66',
    'rockFloorDark': '#7d6555',
    'floorTile': '#bcb9b1',
    'floorTileDark': '#a5a29a',
    'blood': '#8a1d1b',
    'bloodDark': '#5e1210',
    # --- develop (shading / lines) ---
    'lineWarm': '#2b1d19',
    'shadowGround': '#5a3f46',
    'sheetBg': '#5f646b',
    'sheetBgDark': '#3a3e44',
    'tracer': '#ffd27a',
    'muzzle': '#fff0b8',
    'empRing': '#7fe8ff',
}


def hex_to_rgb(hex_colour: str) -> tuple[float, float, float]:
    h = hex_colour.lstrip('#')
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def rgb(name: str) -> tuple[float, float, float]:
    """Palette token -> sRGB floats (used as DATA by the studio: the bake never colour-manages albedo)."""
    return hex_to_rgb(PALETTE[name])


def shade(name: str, k: float) -> tuple[float, float, float]:
    r, g, b = rgb(name)
    return (min(r * k, 1.0), min(g * k, 1.0), min(b * k, 1.0))
