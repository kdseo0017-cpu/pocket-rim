"""
Photo-studio constants (the "style bible as code"). Changing a value here re-styles every asset on the next bake /
develop — never tune a single asset by hand.
"""

from __future__ import annotations

from .oblique import sun_vector

#: Camera elevations compared on day 1 (director 2026-12-10: build both and judge).
ANGLES: tuple[int, ...] = (60, 45)

#: Master pixels per tile of a developed sprite (tactical zoom 32 CSS px x DPR 3 = 96 device px; max zoom 64 x 2 = 128).
PPT = 128
#: Render supersampling (vertical, exact) — the horizontal squeeze of the oblique view adds more.
SS = 2
#: Develop resolution = DEV_SCALE x PPT (lines / outlines are drawn there, then box-downsampled -> anti-aliased).
DEV_SCALE = 2

#: Cycles
SAMPLES_COLOR = 48
SAMPLES_SHADOW = 32
SEED = 7
#: Ambient-occlusion distance in tiles (contact darkening scale).
AO_DISTANCE = 0.45

#: Sun from the east-north-east, high: raiders come from the east, shadows fall left-down (reference composition).
SUN_AZIMUTH_DEG = 22.0
SUN_ELEVATION_DEG = 56.0
SUN_ANGLE_DEG = 1.2
TO_SUN = sun_vector(SUN_AZIMUTH_DEG, SUN_ELEVATION_DEG)
SUN_ENERGY = 1.0
#: Cycles: a sun of strength E on a white diffuse surface facing it gives E / pi in the DiffDir pass.
SUN_NORM = 3.141592653589793 / SUN_ENERGY

#: Units are photographed by a separate low "portrait" camera so faces stay readable (RimWorld-style: the map is
#: seen from above, pawns from the front). Same for every environment angle, so the 60 / 45 comparison is about the map.
UNIT_PORTRAIT_ELEVATION_DEG = 32.0
#: Global unit scale (1 tile = 1 unit): 2-head critters read at ~1.2 tiles tall like the combat reference.
UNIT_SCALE = 1.25

#: Unit yaw (degrees, 0 = facing the camera / south) for the 'right' facing; 'left' mirrors it.
UNIT_YAW_DEG = 38.0
UNIT_AIM_YAW_DEG = 62.0


def head_tilt_deg(theta_deg: float) -> float:
    """Camera-compensating chin-up tilt of unit heads (steeper camera -> lift the face more)."""
    return max(0.0, min(16.0, (theta_deg - 32.0) * 0.55))


# --- develop (numpy toon shading) -----------------------------------------------------------------------------

DEVELOP = {
    # two soft cel steps on the normalised sun term (shadow -> mid -> lit)
    'band1': 0.10,
    'band2': 0.42,
    'bandSoft': 0.06,
    'midLevel': 0.58,
    # light multipliers (painted cool shadow / warm light)
    'shadowMul': (0.62, 0.61, 0.73),
    'litMul': (1.06, 1.01, 0.95),
    # ambient occlusion strength
    'aoStrength': 0.55,
    # rim light (normal-based, toward the sun side and up), added
    'rimStrength': 0.10,
    # emission added on the day-lit colour sprite
    'emitGain': 0.7,
    # lines (in develop px): creases from normal / depth breaks, silhouette outline width for environment pieces
    'lineCreaseDeg': 38.0,
    'lineDepthTiles': 0.06,
    'lineDarken': 0.34,
    'envOutlinePx': 4.0,
    'innerLinePx': 1.6,
}

#: Display-time unit outline (CSS px; x DPR in the mockup). Units are the only art outlined at display time so the
#: line keeps a constant screen width at every zoom (dual outline: thin baked environment lines, display unit lines).
UNIT_OUTLINE_CSS_PX = 0.9
