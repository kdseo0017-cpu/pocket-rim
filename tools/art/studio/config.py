"""
Photo-studio constants (the "style bible as code"). Changing a value here re-styles every asset on the next bake /
develop — never tune a single asset by hand.
"""

from __future__ import annotations

from .oblique import sun_vector

#: Camera elevation. Day 1 compared 60 / 45; the director confirmed 60 (2026-12-11, PR #41 review) — single pipeline.
ANGLES: tuple[int, ...] = (60,)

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
#: seen from above, pawns from the front). Independent of the environment angle.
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


# --- Path B experiment ([실험, 머지 안 함]): textured image-to-3D unit + "figure" develop ---------------------------
# Used only by character_b.py / studio/figure.py. Nothing above changes; the game atlas is not baked from these.

#: "Figure" develop (develop ⓑ): the soft two-step toon light of DEVELOP, plus small gloss highlights placed by the
#: model's PBR roughness map, a camera-facing rim and an eye sparkle. Gloss = Cycles glossy-direct pass of a white
#: GGX lobe. Roughness is read RELATIVE to the model's own median texel roughness (rel = map / median): the two Tripo
#: otters' maps differ in absolute level (median 0.47 vs 0.28) but agree on the order (eyes / nose / goggles smoothest).
FIGURE_DEVELOP = {
    # toon: same bands as DEVELOP, softer step edges (a moulded figure, not a cel drawing)
    'band1': 0.10,
    'band2': 0.42,
    'bandSoft': 0.12,
    'midLevel': 0.58,
    'shadowMul': (0.62, 0.61, 0.73),
    'litMul': (1.06, 1.01, 0.95),
    'aoStrength': 0.45,
    # Cycles GGX roughness of the gloss lobe = clamp(glossRoughBase * rel ** glossRoughPow, glossRoughMin, 1)
    'glossRoughBase': 0.34,
    'glossRoughPow': 1.5,
    'glossRoughMin': 0.05,
    # toon highlight: smoothstep(specLo, specHi) of the normalised gloss term (sun-normalised like DiffDir) x strength
    'specLo': 0.75,
    'specHi': 1.35,
    'specStrength': 0.42,
    # gloss mask on rel roughness: rel >= specMaskHi -> no highlight, rel <= specMaskLo -> full
    'specMaskLo': 0.85,
    'specMaskHi': 1.12,
    # rim: smoothstep(rimLo, rimHi) of (1 - n . view), only on surfaces not facing down, x strength x scene rim colour
    'rimLo': 0.62,
    'rimHi': 0.92,
    'rimStrength': 0.30,
    # eye sparkle: highlights on near-mirror texels (rel <= sparkleRel) are dilated to sparkleTiles so they survive
    # the downsample to game size, x sparkleGain
    'sparkleRel': 0.45,
    'sparkleTiles': 0.012,
    'sparkleGain': 1.0,
    # catch light in the same near-mirror texels: smoothstep(catchLo, catchHi) of n . catch direction (the camera
    # direction turned catchUpDeg up / catchRightDeg right) x catchStrength x the scene's catch colour
    'catchUpDeg': 30.0,
    'catchRightDeg': 25.0,
    'catchLo': 0.80,
    'catchHi': 0.93,
    'catchStrength': 0.75,
    'catchMaxLum': 0.18,
    # inner crease lines (develop px): fainter than DEVELOP (a figure has no ink lines)
    'lineCreaseDeg': 50.0,
    'lineDepthTiles': 0.06,
    'lineDarken': 0.12,
}

#: Light-reaction scenes (develop ⓑ). Each light is photographed ALONE (its own DiffDir / GlossDir term), then:
#:   unit   light = (ambient + sum colour_i * toonband(term_i)) * AO + sum spec_i * highlight_i + rim * rimterm
#:   ground light = groundAmbient * (1 - contact) + sum ground_i * E_i     (E = 1 on open ground for a sun)
#: noon reproduces the baked look (ambient = shadowMul, colour = litMul - shadowMul; ground = compose.shade_ground).
#: catch = colour of the eye / nose catch light (FIGURE_DEVELOP catch*).
#: Suns: azimuth from east counter-clockwise (22 = the game sun, east-north-east; negative = south of east, the
#: camera side), elevation in degrees.
#: Point lamp: position in tiles from the unit's foot point (x east, y north, z up); refTiles = the distance at which
#: its term reaches 1 (the lamp's lift matches glRendererConfig lights.lamp.liftTiles = 0.5).
LIGHT_SCENES = {
    'noon': {
        'ambient': (0.62, 0.61, 0.73), 'groundAmbient': (0.61, 0.53, 0.59), 'rim': (1.0, 0.95, 0.86),
        'catch': (1.0, 1.0, 1.0),
        'lights': [
            {'kind': 'sun', 'azimuth': 22.0, 'elevation': 56.0, 'colour': (0.44, 0.40, 0.22),
             'spec': (1.0, 0.97, 0.90), 'ground': (0.39, 0.47, 0.41)},
        ],
    },
    'sunset': {
        'ambient': (0.40, 0.34, 0.50), 'groundAmbient': (0.44, 0.36, 0.44), 'rim': (1.0, 0.64, 0.36),
        'catch': (1.0, 0.84, 0.66),
        'lights': [
            {'kind': 'sun', 'azimuth': -25.0, 'elevation': 14.0, 'colour': (0.82, 0.50, 0.24),
             'spec': (1.0, 0.74, 0.44), 'ground': (0.50, 0.33, 0.20)},
        ],
    },
    'nightLamp': {
        'ambient': (0.13, 0.17, 0.32), 'groundAmbient': (0.10, 0.14, 0.27), 'rim': (0.30, 0.42, 0.72),
        'catch': (1.0, 0.82, 0.60),
        'lights': [
            {'kind': 'sun', 'azimuth': 22.0, 'elevation': 56.0, 'colour': (0.08, 0.10, 0.19),
             'spec': (0.30, 0.38, 0.60), 'ground': (0.06, 0.08, 0.14)},
            {'kind': 'point', 'pos': (-0.85, -0.30, 0.50), 'refTiles': 0.85, 'radius': 0.04,
             'colour': (1.05, 0.66, 0.34), 'spec': (1.0, 0.76, 0.46), 'ground': (1.0, 0.62, 0.30)},
        ],
    },
    'rimOnly': {  # two cool back lights, behind-left and behind-right: the silhouette's both sides catch them
        'ambient': (0.11, 0.11, 0.16), 'groundAmbient': (0.04, 0.04, 0.06), 'rim': (0.95, 1.35, 2.1),
        'catch': (0.60, 0.80, 1.0),
        'lights': [
            {'kind': 'sun', 'azimuth': 140.0, 'elevation': 18.0, 'colour': (0.70, 0.88, 1.20),
             'spec': (0.75, 0.88, 1.0), 'ground': (0.05, 0.06, 0.09)},
            {'kind': 'sun', 'azimuth': 40.0, 'elevation': 18.0, 'colour': (0.70, 0.88, 1.20),
             'spec': (0.75, 0.88, 1.0), 'ground': (0.05, 0.06, 0.09)},
        ],
    },
}
