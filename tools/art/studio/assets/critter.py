"""
2-head-tall critter rig (character sheet 2026-12-10): ONE body rig shared by every species — species differ only by
proportions, head / ear / tail / marking parts and palette, so 40~60 future units keep one silhouette language.

Local frame: origin = foot point, +z up, the critter faces -y (the camera) at yaw 0; `side` = +1 when it faces screen
right (east), -1 when it faces left. Poses: idle (1), walk (4), aim (2: steady, recoil).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field, replace

from mathutils import Matrix, Vector

from .. import config
from ..blender_studio import Studio
from ..geo import Builder, align_z, rot_x, rot_y, rot_z, tr

# ---------------------------------------------------------------------------------------------------------------
# species / individuals
# ---------------------------------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Species:
    key: str
    scale: float = 1.0
    hip_z: float = 0.12
    belly_c: tuple = (0.0, 0.0, 0.09)
    belly_r: tuple = (0.205, 0.175, 0.15)
    chest_c: tuple = (0.0, 0.0, 0.23)
    chest_r: tuple = (0.18, 0.155, 0.17)
    front_c: tuple = (0.0, -0.075, 0.13)
    front_r: tuple = (0.15, 0.115, 0.17)
    head_c: tuple = (0.0, -0.01, 0.50)
    head_r: tuple = (0.215, 0.19, 0.185)
    shoulder: tuple = (0.17, -0.01, 0.27)
    arm_r: float = 0.052
    hand_r: float = 0.043
    leg_x: float = 0.095
    thigh_r: tuple = (0.07, 0.075, 0.075)
    foot_r: tuple = (0.065, 0.085, 0.032)
    lean: float = 0.0
    fur: str = 'otterFurMid'
    fur_dark: str = 'otterFurDark'
    cream: str = 'otterCream'
    ears: str = 'round'
    ear_r: tuple = (0.055, 0.035, 0.05)
    ear_pos: tuple = (0.16, 0.02, 0.13)
    snout: str = 'otter'
    eye_r: float = 0.038
    eye_pos: tuple = (0.085, -0.158, 0.045)
    tail: str = 'otter'
    markings: str = ''
    legs_colour: str = ''


OTTER = Species('otter')
WEASEL = Species(
    'weasel', scale=1.0, hip_z=0.12, belly_c=(0, 0.0, 0.10), belly_r=(0.16, 0.145, 0.15), chest_c=(0, 0.0, 0.26),
    chest_r=(0.15, 0.135, 0.19), front_c=(0, -0.07, 0.17), front_r=(0.115, 0.1, 0.2), head_c=(0, -0.02, 0.54),
    head_r=(0.17, 0.165, 0.15), shoulder=(0.14, -0.01, 0.30), arm_r=0.045, hand_r=0.038, leg_x=0.08,
    thigh_r=(0.06, 0.065, 0.07), foot_r=(0.055, 0.08, 0.03), fur='weaselFur', fur_dark='leatherDark',
    cream='weaselBelly', ears='round', ear_r=(0.045, 0.03, 0.042), ear_pos=(0.12, 0.03, 0.11), snout='weasel',
    eye_r=0.032, eye_pos=(0.07, -0.135, 0.035), tail='weasel',
)
RACCOON = Species(
    'raccoon', scale=1.06, hip_z=0.13, belly_r=(0.2, 0.18, 0.15), chest_r=(0.185, 0.165, 0.17),
    front_r=(0.13, 0.1, 0.15), head_c=(0, -0.01, 0.52), head_r=(0.215, 0.19, 0.18), fur='raccoonFur',
    fur_dark='raccoonDark', cream='raccoonLight', ears='pointy', ear_r=(0.06, 0.03, 0.075), ear_pos=(0.13, 0.02, 0.15),
    snout='raccoon', eye_r=0.034, eye_pos=(0.082, -0.16, 0.035), tail='raccoon', markings='raccoonMask',
    legs_colour='raiderPants',
)
HYENA = Species(
    'hyena', scale=1.1, hip_z=0.17, belly_c=(0, 0.02, 0.10), belly_r=(0.205, 0.19, 0.15), chest_c=(0, -0.01, 0.25),
    chest_r=(0.225, 0.19, 0.18), front_c=(0, -0.07, 0.15), front_r=(0.15, 0.12, 0.15), head_c=(0, -0.07, 0.50),
    head_r=(0.185, 0.185, 0.165), shoulder=(0.2, -0.02, 0.30), arm_r=0.058, hand_r=0.046, leg_x=0.105,
    thigh_r=(0.068, 0.07, 0.1), foot_r=(0.06, 0.085, 0.032), lean=16.0, fur='hyenaFur', fur_dark='hyenaDark',
    cream='hyenaFur', ears='bigRound', ear_r=(0.075, 0.03, 0.08), ear_pos=(0.13, 0.03, 0.14), snout='hyena',
    eye_r=0.027, eye_pos=(0.075, -0.15, 0.05), tail='hyena', markings='hyenaSpots',
)

SPECIES = {s.key: s for s in (OTTER, WEASEL, RACCOON, HYENA)}


@dataclass(frozen=True)
class Individual:
    """One character identity: species + personal features + kit."""

    key: str
    species: Species
    fur: str | None = None
    whiskers: str = 'long'          # long / short / none
    eyes: str = 'round'             # round / sparkle / stern / sleepy / angry
    mouth: str = 'smile'            # smile / flat / snarl / none
    head_scale: float = 1.0
    helmet: str = ''                # '' / 'helmet'
    goggles: str = ''               # '' / 'clear' / 'amber'
    headset: bool = False
    vest: str = ''                  # palette token or ''
    pack: str = ''                  # '' / 'antenna' / 'supply'
    weapon: str = 'carbine'         # carbine / smg / pistol / ''
    raider: bool = False
    straps: bool = False

    def with_kit(self, **kw) -> 'Individual':
        return replace(self, **kw)


# Colonists (director 2026-12-10: one species — otters, individual faces + helmet / goggles / gear decoration).
# Combat kit follows WLD-140 (carbine, lightArmor, lightHelmet).
OTTER_A = Individual('otterA', OTTER, fur='otterFurMid', whiskers='long', eyes='round', mouth='smile',
                     helmet='helmet', goggles='clear', vest='olive')
OTTER_B = Individual('otterB', OTTER, fur='otterFurLight', whiskers='short', eyes='sparkle', mouth='smile',
                     head_scale=1.03, helmet='helmet', headset=True, vest='olive')
OTTER_C = Individual('otterC', OTTER, fur='otterFurDark', whiskers='short', eyes='stern', mouth='flat',
                     helmet='helmet', goggles='amber', vest='oliveSlate')
OTTER_D = Individual('otterD', OTTER, fur='otterFurMid', whiskers='none', eyes='sparkle', mouth='smile',
                     head_scale=1.05, helmet='helmet', vest='oliveLight')
# Off-duty looks (base scene): personal headgear, no armour / weapon.
OTTER_B_CASUAL = OTTER_B.with_kit(key='otterBcasual', helmet='', headset=True, vest='', weapon='')
OTTER_A_CASUAL = OTTER_A.with_kit(key='otterAcasual', helmet='', goggles='', vest='', weapon='')

# Act-1 raiders (director 2026-12-10): weasel / raccoon = nimble shooter & commander, hyena = assault,
# boar / bison = heavy (act-1 late roster, not in the WLD-140 wave -> next batch).
WEASEL_SHOOTER = Individual('weaselShooter', WEASEL, whiskers='short', eyes='stern', mouth='flat', vest='raiderBlack',
                            weapon='carbine', raider=True)
RACCOON_COMMANDER = Individual('raccoonCommander', RACCOON, whiskers='short', eyes='stern', mouth='flat',
                               vest='oliveSlate', pack='antenna', weapon='pistol', raider=True)
RACCOON_SUPPORT = Individual('raccoonSupport', RACCOON, whiskers='short', eyes='round', mouth='flat',
                             vest='oliveSlate', pack='supply', weapon='pistol', raider=True)
HYENA_ASSAULT = Individual('hyenaAssault', HYENA, whiskers='none', eyes='angry', mouth='snarl', vest='',
                           weapon='smg', raider=True, straps=True)

INDIVIDUALS = {i.key: i for i in (
    OTTER_A, OTTER_B, OTTER_C, OTTER_D, OTTER_B_CASUAL, OTTER_A_CASUAL,
    WEASEL_SHOOTER, RACCOON_COMMANDER, RACCOON_SUPPORT, HYENA_ASSAULT,
)}

ACTIONS = {'idle': 1, 'walk': 4, 'aim': 2}

# ---------------------------------------------------------------------------------------------------------------
# weapons (local +x = barrel, +z = up, origin = rear grip)
# ---------------------------------------------------------------------------------------------------------------


def _weapon(b: Builder, st: Studio, kind: str) -> tuple[Vector, Vector, Vector]:
    """Builds the weapon; returns (rear hand, front hand, muzzle) in weapon-local coordinates."""
    metal = st.pmat('gunMetal')
    dark = st.pmat('gunDark')
    light = st.pmat('gunLight')
    if kind == 'carbine':
        b.box((0.05, 0, 0.0), (0.17, 0.045, 0.058), metal, bevel=0.008)
        b.box((0.19, 0, -0.002), (0.13, 0.042, 0.046), dark, bevel=0.008)
        b.cylinder((0.29, 0, 0.0), 0.012, 0.09, dark, rot=rot_y(90), seg=12)
        b.cylinder((0.345, 0, 0.0), 0.018, 0.035, metal, rot=rot_y(90), seg=12)
        b.box((0.06, 0, -0.06), (0.035, 0.032, 0.075), dark, rot=rot_y(-12), bevel=0.006)
        b.box((-0.005, 0, -0.045), (0.03, 0.03, 0.06), dark, rot=rot_y(15), bevel=0.006)
        b.box((-0.1, 0, -0.01), (0.12, 0.035, 0.048), metal, bevel=0.01)
        b.box((0.06, 0, 0.045), (0.07, 0.03, 0.03), light, bevel=0.006)
        return Vector((-0.0, 0, -0.03)), Vector((0.19, 0, -0.025)), Vector((0.37, 0, 0.0))
    if kind == 'smg':
        b.box((0.04, 0, 0.0), (0.15, 0.05, 0.065), metal, bevel=0.009)
        b.cylinder((0.15, 0, 0.005), 0.016, 0.08, dark, rot=rot_y(90), seg=12)
        b.box((0.06, 0, -0.065), (0.03, 0.03, 0.09), dark, bevel=0.006)
        b.box((-0.005, 0, -0.045), (0.03, 0.03, 0.06), dark, rot=rot_y(15), bevel=0.006)
        b.box((-0.07, 0, 0.0), (0.06, 0.02, 0.03), dark, bevel=0.005)
        return Vector((0.0, 0, -0.03)), Vector((0.1, 0, -0.035)), Vector((0.2, 0, 0.005))
    if kind == 'pistol':
        b.box((0.04, 0, 0.0), (0.12, 0.035, 0.045), metal, bevel=0.008)
        b.box((0.0, 0, -0.045), (0.035, 0.03, 0.065), dark, rot=rot_y(14), bevel=0.006)
        b.box((0.075, 0, 0.026), (0.03, 0.02, 0.008), st.pmat('beacon', emit=(1.0, 0.55, 0.2), emit_strength=1.0))
        return Vector((0.0, 0, -0.03)), Vector((0.02, 0, -0.04)), Vector((0.105, 0, 0.0))
    return Vector((0, 0, 0)), Vector((0, 0, 0)), Vector((0, 0, 0))


# ---------------------------------------------------------------------------------------------------------------
# build
# ---------------------------------------------------------------------------------------------------------------


@dataclass
class Built:
    sockets: dict = field(default_factory=dict)


def _hash01(*vals: float) -> float:
    h = 2166136261
    for v in vals:
        h ^= int(round(v * 1000)) & 0xFFFFFFFF
        h = (h * 16777619) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 1274126177) & 0xFFFFFFFF
    return (h & 0xFFFF) / 65536.0


def build(st: Studio, ind: Individual, action: str, frame: int, side: int, theta_deg: float) -> Built:
    sp = ind.species
    S = sp.scale * config.UNIT_SCALE
    out = Built()
    fur = st.pmat(ind.fur or sp.fur)
    fur_dark = st.pmat(sp.fur_dark)
    cream = st.pmat(sp.cream)
    dark = st.pmat('nose')
    eye = st.pmat('eye')
    hi = st.pmat('eyeHighlight')

    # ---- pose ---------------------------------------------------------------------------------------------
    yaw = (config.UNIT_AIM_YAW_DEG if action == 'aim' else config.UNIT_YAW_DEG) * side
    bob = 0.0
    swing = 0.0
    lean = sp.lean
    tail_sway = 0.0
    recoil = 0.0
    if action == 'walk':
        ph = 2 * math.pi * frame / 4
        amp = 30.0 if ind.raider and sp.key == 'hyena' else 24.0
        swing = math.sin(ph) * amp
        bob = abs(math.cos(ph)) * 0.018
        tail_sway = math.sin(ph) * 10.0
        lean += 5.0 if ind.raider else 2.0
    elif action == 'aim':
        lean += -1.0
        if frame == 1:
            recoil = 1.0
            lean -= 3.0
    elif action == 'idle':
        bob = 0.0

    root = Matrix.Identity(4) @ rot_z(yaw) @ Matrix.Diagonal((S, S, S, 1.0))
    rb = Builder(st, root, prefix=ind.key)
    hips = root @ tr(0, 0, sp.hip_z + bob)
    torso = hips @ rot_x(lean)
    tb = Builder(st, torso, prefix=ind.key)

    # ---- legs ---------------------------------------------------------------------------------------------
    leg_mat = st.pmat(sp.legs_colour) if sp.legs_colour else fur
    for s, sw in ((-1, swing), (1, -swing)):
        lb = Builder(st, hips @ tr(s * sp.leg_x, 0, 0) @ rot_x(sw), prefix=ind.key)
        lb.ellipsoid((0, -0.005, -sp.hip_z * 0.42), (sp.thigh_r[0], sp.thigh_r[1], sp.hip_z * 0.55 + 0.02), leg_mat)
        lb.ellipsoid((0, -0.045, -sp.hip_z + sp.foot_r[2] * 0.9), sp.foot_r, fur_dark)

    # ---- body ---------------------------------------------------------------------------------------------
    tb.ellipsoid(sp.belly_c, sp.belly_r, fur)
    tb.ellipsoid(sp.chest_c, sp.chest_r, fur)
    if sp.key != 'hyena':
        tb.ellipsoid(sp.front_c, sp.front_r, cream)
    if sp.markings == 'hyenaSpots':
        spot = st.pmat('hyenaSpot')
        for k in range(16):
            a = _hash01(k, 1.3) * 2 * math.pi
            zz = 0.02 + _hash01(k, 7.1) * 0.34
            rr = (sp.chest_r if zz > 0.17 else sp.belly_r)
            cx = math.cos(a) * rr[0] * 0.97
            cy = math.sin(a) * rr[1] * 0.97
            c = (sp.chest_c if zz > 0.17 else sp.belly_c)
            n = Vector((math.cos(a), math.sin(a), 0.0))
            tb.ellipsoid((c[0] + cx, c[1] + cy, zz), (0.03, 0.03, 0.012), spot, rot=align_z(n))

    # ---- tail ---------------------------------------------------------------------------------------------
    tail_pts: list[tuple[float, float, float]]
    tail_r: list[float]
    tail_mats: list
    if sp.tail == 'otter':
        tail_pts = [(0, 0.13, 0.1), (-0.07, 0.26, 0.04), (-0.19, 0.32, 0.03), (-0.31, 0.32, 0.03), (-0.41, 0.29, 0.03)]
        tail_r = [0.085, 0.075, 0.06, 0.045, 0.03]
        tail_mats = [fur] * 5
    elif sp.tail == 'weasel':
        tail_pts = [(0, 0.12, 0.1), (-0.08, 0.24, 0.14), (-0.2, 0.3, 0.22), (-0.3, 0.3, 0.31), (-0.37, 0.27, 0.38)]
        tail_r = [0.05, 0.045, 0.04, 0.036, 0.034]
        tail_mats = [fur, fur, fur, fur_dark, fur_dark]
    elif sp.tail == 'raccoon':
        tail_pts = [(0, 0.15, 0.1), (-0.06, 0.27, 0.08), (-0.16, 0.36, 0.1), (-0.27, 0.4, 0.14), (-0.37, 0.41, 0.2),
                    (-0.44, 0.39, 0.27)]
        tail_r = [0.07, 0.08, 0.082, 0.078, 0.07, 0.055]
        tail_mats = [fur, st.pmat('raccoonDark'), fur, st.pmat('raccoonDark'), fur, st.pmat('raccoonDark')]
    else:  # hyena
        tail_pts = [(0, 0.15, 0.16), (-0.05, 0.25, 0.13), (-0.1, 0.33, 0.08), (-0.14, 0.38, 0.05)]
        tail_r = [0.04, 0.035, 0.04, 0.05]
        tail_mats = [fur, fur, fur_dark, fur_dark]
    sway = rot_z(tail_sway)
    tail_b = Builder(st, hips @ sway, prefix=ind.key)
    pts = [Vector((x * side, y, z - sp.hip_z * 0.4)) for x, y, z in tail_pts]
    for i in range(len(pts) - 1):
        tail_b.limb(pts[i], pts[i + 1], tail_r[i], tail_mats[i], r_end=tail_r[i + 1])

    # ---- vest / straps / pack -----------------------------------------------------------------------------
    if ind.vest:
        vest = st.pmat(ind.vest)
        vest_dark = st.pmat(ind.vest, 0.82)
        cc = sp.chest_c
        cr = sp.chest_r
        tb.ellipsoid((cc[0], cc[1] - 0.005, cc[2] + 0.015), (cr[0] * 1.09, cr[1] * 1.1, cr[2] * 0.78), vest)
        for k, dx in enumerate((-0.075, 0.0, 0.075)):
            tb.box((dx * cr[0] / 0.18, cc[1] - cr[1] * 1.08, cc[2] - 0.075), (0.06, 0.04, 0.062), vest_dark,
                   rot=rot_x(-8), bevel=0.012)
    if ind.straps:
        leather = st.pmat('leather')
        cc = sp.chest_c
        cr = sp.chest_r
        tb.tube([(-cr[0] * 0.9, cc[1] - cr[1] * 0.75, cc[2] + 0.12), (0, cc[1] - cr[1] * 1.02, cc[2] + 0.01),
                 (cr[0] * 0.85, cc[1] - cr[1] * 0.72, cc[2] - 0.1)], 0.018, leather)
        tb.torus((0, 0, sp.belly_c[2] + 0.03), sp.belly_r[0] * 1.0, 0.02, st.pmat('leatherDark'),
                 rot=Matrix.Diagonal((1.0, sp.belly_r[1] / sp.belly_r[0], 1.0, 1.0)))
    if ind.pack:
        packm = st.pmat('oliveDark' if ind.pack == 'antenna' else 'leather')
        pc = (0, sp.chest_c[1] + sp.chest_r[1] + 0.035, sp.chest_c[2] + 0.02)
        tb.box(pc, (0.22, 0.11, 0.22), packm, bevel=0.03)
        if ind.pack == 'antenna':
            top = Vector((0.07, pc[1] + 0.02, pc[2] + 0.4))
            tb.tube([(0.07, pc[1] + 0.02, pc[2] + 0.1), tuple(top)], 0.008, st.pmat('gunDark'))
            tb.ellipsoid(tuple(top), (0.026, 0.026, 0.026), st.pmat('beacon', emit=(1.0, 0.6, 0.25), emit_strength=2.5))
            out.sockets['beacon'] = tb.socket('beacon', tuple(top))
        else:
            tb.box((0, pc[1] + 0.02, pc[2] + 0.15), (0.2, 0.09, 0.08), st.pmat('oliveDark'), bevel=0.02)

    # ---- head ---------------------------------------------------------------------------------------------
    tilt = config.head_tilt_deg(theta_deg)
    hs = ind.head_scale
    head_m = torso @ tr(*sp.head_c) @ rot_x(-tilt - lean * 0.6) @ Matrix.Diagonal((hs, hs, hs, 1.0))
    hb = Builder(st, head_m, prefix=ind.key)
    hr = sp.head_r
    hb.ellipsoid((0, 0, 0), hr, fur)

    # ears
    ex, ey, ez = sp.ear_pos
    for s in (-1, 1):
        if sp.ears == 'pointy':
            hb.cone((s * ex, ey, ez + 0.02), sp.ear_r[0], sp.ear_r[2] * 1.6, fur, rot=rot_y(-s * 18) @ rot_x(-8), seg=12)
            hb.cone((s * ex, ey - 0.012, ez + 0.012), sp.ear_r[0] * 0.6, sp.ear_r[2] * 1.2, st.pmat('raccoonLight'),
                    rot=rot_y(-s * 18) @ rot_x(-8), seg=12)
        else:
            hb.ellipsoid((s * ex, ey, ez), sp.ear_r, fur if sp.ears != 'bigRound' else fur, rot=rot_y(-s * 20))
            inner = (sp.ear_r[0] * 0.62, sp.ear_r[1] * 0.5, sp.ear_r[2] * 0.62)
            hb.ellipsoid((s * ex, ey - sp.ear_r[1] * 0.55, ez - 0.004), inner,
                         st.pmat('hyenaDark') if sp.ears == 'bigRound' else dark, rot=rot_y(-s * 20))

    # face / snout
    if sp.snout in ('otter', 'weasel'):
        k = 0.82 if sp.snout == 'weasel' else 1.0
        hb.ellipsoid((0, -0.10 * k, -0.10 * k), (0.13 * k, 0.09 * k, 0.07 * k), cream)
        for s in (-1, 1):
            hb.ellipsoid((s * 0.075 * k, -0.12 * k, -0.05 * k), (0.085 * k, 0.07 * k, 0.065 * k), cream)
        hb.ellipsoid((0, -0.14 * k, -0.06 * k), (0.115 * k, 0.085 * k, 0.07 * k), cream)
        nose_c = (0, -0.215 * k, -0.02 * k)
        hb.ellipsoid(nose_c, (0.042 * k, 0.03 * k, 0.028 * k), dark)
        mouth_y = -0.205 * k
        mouth_z = -0.075 * k
    elif sp.snout == 'raccoon':
        light = st.pmat('raccoonLight')
        hb.ellipsoid((0, -0.15, 0.025), (0.2, 0.07, 0.058), st.pmat('raccoonDark'))
        for s in (-1, 1):
            hb.ellipsoid((s * 0.07, -0.16, 0.098), (0.042, 0.024, 0.016), light, rot=rot_y(s * 12))
        hb.ellipsoid((0, -0.14, -0.075), (0.12, 0.085, 0.07), light)
        hb.ellipsoid((0, -0.2, -0.04), (0.06, 0.05, 0.04), light)
        nose_c = (0, -0.235, -0.02)
        hb.ellipsoid(nose_c, (0.036, 0.026, 0.025), dark)
        mouth_y = -0.215
        mouth_z = -0.08
    else:  # hyena
        hb.ellipsoid((0, -0.15, -0.05), (0.105, 0.13, 0.085), fur)
        hb.ellipsoid((0, -0.255, -0.035), (0.064, 0.05, 0.05), st.pmat('hyenaDark'))
        nose_c = (0, -0.29, -0.0)
        hb.ellipsoid(nose_c, (0.034, 0.025, 0.024), dark)
        # mane
        mane = st.pmat('hyenaDark')
        for k, (yy, zz) in enumerate(((0.02, 0.17), (0.09, 0.15), (0.15, 0.1), (0.19, 0.03))):
            hb.cone((0, yy, zz), 0.045, 0.11, mane, rot=align_z((0, 0.3 + yy, 1.0)), seg=10)
        mouth_y = -0.24
        mouth_z = -0.1

    # eyes
    exx, eyy, ezz = sp.eye_pos
    er = sp.eye_r * (1.15 if ind.eyes == 'sparkle' else 0.9 if ind.eyes in ('stern', 'angry') else 1.0)
    for s in (-1, 1):
        c = Vector((s * exx, eyy, ezz))
        hb.ellipsoid(tuple(c), (er, er * 0.8, er * 1.08), eye)
        hb.ellipsoid(tuple(c + Vector((0.012, -er * 0.8, er * 0.42))), (er * 0.34,) * 3, hi)
        if ind.eyes == 'sparkle':
            hb.ellipsoid(tuple(c + Vector((-0.012, -er * 0.82, -er * 0.35))), (er * 0.17,) * 3, hi)
        if ind.eyes in ('stern', 'angry'):
            brow = st.pmat('brow') if sp.key != 'raccoon' else st.pmat('raccoonLight')
            drop = 0.035 if ind.eyes == 'angry' else 0.018
            hb.tube([(s * (exx - 0.045), eyy - 0.03, ezz + er + 0.012 - drop),
                     (s * (exx + 0.045), eyy - 0.02, ezz + er + 0.03)], 0.011, brow)
        if ind.eyes == 'sleepy':
            hb.ellipsoid(tuple(c + Vector((0, -0.004, er * 0.35))), (er * 1.1, er * 0.86, er * 0.7), fur)

    # mouth
    mouth = st.pmat('mouth')
    if ind.mouth == 'smile':
        hb.tube([(-0.04, mouth_y + 0.004, mouth_z + 0.01), (-0.018, mouth_y - 0.006, mouth_z - 0.006),
                 (0, mouth_y - 0.004, mouth_z + 0.006), (0.018, mouth_y - 0.006, mouth_z - 0.006),
                 (0.04, mouth_y + 0.004, mouth_z + 0.01)], 0.0065, mouth)
    elif ind.mouth == 'flat':
        hb.tube([(-0.03, mouth_y, mouth_z), (0.03, mouth_y, mouth_z - 0.002)], 0.0065, mouth)
    elif ind.mouth == 'snarl':
        hb.ellipsoid((0, mouth_y + 0.02, mouth_z), (0.07, 0.055, 0.032), st.pmat('mouthInside'))
        tooth = st.pmat('tooth')
        for k, dx in enumerate((-0.045, -0.016, 0.016, 0.045)):
            hb.cone((dx, mouth_y - 0.022, mouth_z + 0.018), 0.011, 0.03, tooth, rot=rot_x(180), seg=8)

    # whiskers
    if ind.whiskers != 'none':
        wl = 0.24 if ind.whiskers == 'long' else 0.12
        wm = st.pmat('whisker')
        base_y = (nose_c[1] + 0.03)
        for s in (-1, 1):
            for k, dz in enumerate((0.03, 0.0, -0.03)):
                p0 = Vector((s * 0.06, base_y, nose_c[2] - 0.03 + dz * 0.5))
                d = Vector((s * 1.0, -0.22, dz * 2.2)).normalized()
                p1 = p0 + d * wl * 0.55 + Vector((0, 0, -0.01))
                p2 = p0 + d * wl + Vector((0, 0.01, -0.035))
                hb.tube([tuple(p0), tuple(p1), tuple(p2)], 0.0085, wm, taper_end=0.5)

    # headgear
    if ind.helmet:
        shell = st.pmat(ind.vest or 'olive', 0.95) if ind.vest else st.pmat('olive')
        rim = st.pmat('oliveDark')
        cap_m = Matrix(head_m) @ tr(0, 0.012, 0.03) @ rot_x(-12)
        cb = Builder(st, cap_m, prefix=ind.key)
        rx, ry, rz = hr[0] * 1.1, hr[1] * 1.12, hr[2] * 1.08
        zc = 0.18
        mesh_key = ('cap', zc)

        def build_cap(bm):
            import bmesh as _bm
            _bm.ops.create_uvsphere(bm, u_segments=32, v_segments=18, radius=1.0)
            _bm.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < zc - 1e-6], context='VERTS')

        mesh = st.cached_mesh(mesh_key, build_cap)
        if not mesh.polygons[0].use_smooth:
            mesh.shade_smooth()
        cb._obj(mesh, Matrix.Diagonal((rx, ry, rz, 1.0)), shell)
        ring = math.sqrt(1 - zc * zc)
        cb.torus((0, 0, zc * rz), ring, 0.06, rim, rot=Matrix.Diagonal((rx, ry, 1.0, 1.0)) @ Matrix.Diagonal((1, 1, rz, 1)))
        # helmet top seam + side bolt
        for s in (-1, 1):
            cb.ellipsoid((s * rx * 0.93, -0.02, zc * rz + 0.035), (0.018, 0.022, 0.022), rim)
        if ind.goggles:
            lens = st.pmat('lensAmber' if ind.goggles == 'amber' else 'lensClear')
            strap = st.pmat('strap')
            zg = 0.5
            rg = math.sqrt(1 - zg * zg)
            cb.torus((0, 0, zg * rz), rg, 0.07, strap, rot=Matrix.Diagonal((rx * 1.01, ry * 1.01, 1.0, 1.0)) @
                     Matrix.Diagonal((1, 1, rz, 1)))
            for s in (-1, 1):
                a = math.radians(24)
                p = Vector((s * rx * rg * math.sin(a) * 1.02, -ry * rg * math.cos(a) * 1.02, zg * rz))
                n = Vector((s * math.sin(a), -math.cos(a), 0.45)).normalized()
                cb.cylinder(tuple(p + n * 0.012), 0.05, 0.035, strap, rot=align_z(n), seg=20)
                cb.cylinder(tuple(p + n * 0.03), 0.04, 0.01, lens, rot=align_z(n), seg=20)
                cb.ellipsoid(tuple(p + n * 0.036 + Vector((0.012, 0, 0.012))), (0.009, 0.009, 0.009), hi)
    if ind.headset:
        cup = st.pmat('headsetCup')
        band = st.pmat('strap')
        rx, ry, rz = hr[0] * (1.12 if ind.helmet else 1.04), hr[1], hr[2] * (1.12 if ind.helmet else 1.04)
        arc = [(math.cos(a) * rx * 1.02, 0.0, math.sin(a) * rz * 1.03 + 0.01) for a in
               [math.radians(x) for x in range(0, 181, 15)]]
        if not ind.helmet:
            hb.tube(arc, 0.014, band)
        for s in (-1, 1):
            hb.cylinder((s * rx * 1.0, 0.0, -0.005), 0.058, 0.05, cup, rot=rot_y(90), seg=20)
        hb.tube([(rx * 1.0, -0.03, -0.03), (rx * 0.85, -0.12, -0.08), (0.08, -0.2, -0.085)], 0.007, band)
    if ind.raider:
        rag = st.pmat('raiderRag')
        tb.torus((0, sp.chest_c[1] - 0.01, sp.chest_c[2] + sp.chest_r[2] * 0.72), sp.chest_r[0] * 0.7, 0.035, rag,
                 rot=rot_x(-8))

    out.sockets['head'] = hb.socket('head', (0, 0, hr[2] + 0.02))

    # ---- weapon + arms ------------------------------------------------------------------------------------
    sh = Vector(sp.shoulder)
    arm_mat = st.pmat(ind.vest) if ind.vest and sp.key != 'otter' else fur
    hand_mat = fur_dark
    if ind.weapon:
        t_inv_yaw = math.radians(-yaw)
        if action == 'aim':
            world_dir = Vector((side * 1.0, -0.05, 0.0))
            grip = Vector((side * 0.05, -0.2, sp.shoulder[2] + 0.04))
        else:
            world_dir = Vector((side * 0.9, -0.35, -0.22))
            grip = Vector((-side * 0.05, -0.19, sp.shoulder[2] - 0.08))
        # weapon direction in torso-local axes (undo yaw and lean)
        d_local = (rot_x(-lean) @ rot_z(math.degrees(t_inv_yaw))).to_3x3() @ world_dir
        if action != 'aim':
            d_local = Vector((side * 0.95, -0.25, -0.28))
        yaw_w = math.degrees(math.atan2(d_local.y, d_local.x))
        pitch_w = math.degrees(math.asin(max(-1.0, min(1.0, d_local.normalized().z))))
        wm = torso @ tr(*grip) @ rot_z(yaw_w) @ rot_y(-pitch_w) @ tr(-0.03 * recoil, 0, 0)
        wb = Builder(st, wm, prefix=ind.key)
        rear, front, muzzle = _weapon(wb, st, ind.weapon)
        out.sockets['muzzle'] = wb.socket('muzzle', tuple(muzzle))
        rear_t = torso.inverted() @ (wm @ rear)
        front_t = torso.inverted() @ (wm @ front)
        # the shoulder on the muzzle side holds the front grip
        for s in (-1, 1):
            hand = front_t if s == side else rear_t
            if ind.weapon == 'pistol' and s != side:
                hand = front_t + Vector((-side * 0.03, 0.01, -0.01))
            shp = Vector((s * sh.x, sh.y, sh.z))
            tb.limb(shp, hand, sp.arm_r, arm_mat)
            tb.ellipsoid(tuple(hand), (sp.hand_r,) * 3, hand_mat)
    else:
        for s in (-1, 1):
            shp = Vector((s * sh.x, sh.y, sh.z))
            hand = Vector((s * (sh.x + 0.03), sh.y - 0.03, sh.z - 0.16))
            if action == 'walk':
                hand += Vector((0, math.sin(2 * math.pi * frame / 4) * 0.05 * s, 0))
            tb.limb(shp, hand, sp.arm_r, fur)
            tb.ellipsoid(tuple(hand), (sp.hand_r,) * 3, hand_mat)
    if ind.raider and sp.key == 'hyena':
        # rag armband on the rear arm
        s = -side
        shp = Vector((s * sh.x, sh.y, sh.z))
        tb.torus(tuple(shp + Vector((0, -0.03, -0.06))), 0.06, 0.018, st.pmat('raiderRag'), rot=rot_x(70))
    out.sockets['foot'] = Vector((0, 0, 0))
    return out
