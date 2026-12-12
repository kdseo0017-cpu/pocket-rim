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


# --- 길 B (실험 단계) / Path B experiment: textured image-to-3D unit + "figure" develop -------------------------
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
        # 길 B 2차 밤 보정: ambient 0.13/0.17/0.32 -> 약간 올림 + 'fill'(유닛만 받는 카메라 쪽 약한 채움빛, 땅은 그대로)
        'ambient': (0.14, 0.18, 0.33), 'groundAmbient': (0.10, 0.14, 0.27), 'rim': (0.30, 0.42, 0.72),
        'catch': (1.0, 0.82, 0.60),
        'fill': {'colour': (0.62, 0.48, 0.36),  # 채움빛 색: 전등과 같은 따뜻한 색, 세기는 전등의 약 60%
                 'upDeg': -5.0,      # 카메라 방향에서 살짝 아래로(헬멧 윗면보다 얼굴 앞면에 닿게)
                 'rightDeg': 20.0,   # 카메라 방향에서 오른쪽으로: 전등 반대쪽(오른쪽을 보는 얼굴 앞면)에 닿게
                 'lo': 0.15, 'hi': 0.8},  # 채움빛을 향한 면만(smoothstep): 얼굴 정면은 밝게, 옆면은 그대로 어둡게
        'lights': [
            {'kind': 'sun', 'azimuth': 22.0, 'elevation': 56.0, 'colour': (0.08, 0.10, 0.19),
             'spec': (0.30, 0.38, 0.60), 'ground': (0.06, 0.08, 0.14)},
            {'kind': 'point', 'pos': (-0.85, -0.30, 0.50), 'refTiles': 0.85, 'radius': 0.04,
             'colour': (1.05, 0.66, 0.34), 'spec': (1.0, 0.76, 0.46), 'ground': (1.0, 0.62, 0.30)},
        ],
    },
    'rimOnly': {  # two cool back lights, behind-left and behind-right: the silhouette's both sides catch them
        # 길 B 2차 밤 보정(E7에 가깝게): 뒤쪽 빛을 낮추고(18 -> 8도) 약하게, 테두리 빛(rim)을 강하게,
        # 앞면은 차가운 약한 채움빛으로 얼굴만 읽히게. 1차 값은 character_b2.LIGHT_SCENES_V1에 보관
        'ambient': (0.12, 0.13, 0.19), 'groundAmbient': (0.04, 0.04, 0.06), 'rim': (0.95, 1.35, 2.1),
        'catch': (0.60, 0.80, 1.0),
        'lights': [
            {'kind': 'sun', 'azimuth': 140.0, 'elevation': 8.0, 'colour': (0.22, 0.28, 0.40),
             'spec': (0.30, 0.36, 0.46), 'ground': (0.05, 0.06, 0.09)},
            {'kind': 'sun', 'azimuth': 40.0, 'elevation': 8.0, 'colour': (0.22, 0.28, 0.40),
             'spec': (0.30, 0.36, 0.46), 'ground': (0.05, 0.06, 0.09)},
        ],
        'figure': {'rimStrength': 1.0,  # 테두리 빛 세기(기본 0.30): 몸 가장자리가 E7처럼 빛나게
                   'rimLo': 0.70},      # 테두리 빛 시작(기본 0.62): 올려서 가장자리 얇은 띠에만
        'fill': {'colour': (0.30, 0.33, 0.44),  # 차가운 약한 채움빛: 얼굴 정면이 어둠 속에서 읽히는 정도
                 'upDeg': -5.0, 'rightDeg': 15.0, 'lo': 0.15, 'hi': 0.8},
    },
}


# --- 길 B 2차 실험 (실험 단계): rigged A-pose otter (character_b2.py) --------------------------------------------
# Model units below = the Tripo export's own scale (height 1.0) unless a value says tiles.

#: Penguin waddle (뒤뚱 걸음) on the Tripo / Mixamo skeleton: procedural keyframes (studio/motion.waddle_pose).
#: One cycle = left step + right step; the game plays 4 frames of it (walkFrameMs 110).
WADDLE = {
    'swayDeg': 8.0,          # 좌우 기울기(뒤뚱): 디딘 발 쪽으로 엉덩이(Hips)째 몸이 옆으로 기우는 최대 각도
    'bobHeight': 0.014,      # 위아래 튐(통통): 걸음마다 몸이 땅에서 살짝 뜨는 높이(키 1.0 기준, 한 주기에 두 번)
    'strideDeg': 13.0,       # 보폭(종종): 허벅지(UpLeg)가 앞뒤로 흔들리는 최대 각도 — 작게 해서 짧은 종종걸음
    'kneeLiftDeg': 12.0,     # 발 들기: 앞으로 나가는 다리의 무릎(Leg)을 굽히는 최대 각도(발이 땅에 끌리지 않게)
    'armRestOpenDeg': 4.0,   # 팔 기본 벌림: 걷는 내내 위팔(Arm)을 옆으로 살짝 벌려 두는 각도(옆구리와 닿지 않게)
    'armFlapDeg': 10.0,      # 팔 파닥임: 위팔이 옆으로 더 벌어졌다 오므리는 각도(디딜 때마다, 한 주기에 두 번)
    'armSwingDeg': 7.0,      # 팔 앞뒤 흔들기: 다리와 반대로 위팔이 앞뒤로 흔들리는 최대 각도
    'tailWagDeg': 12.0,      # 꼬리 살랑: 꼬리가 좌우로 휘는 최대 각도(몸이 기우는 반대쪽으로)
    'tailBoneShare': (0.5, 0.8, 1.0),  # 꼬리 뼈 3개에 나눠 줄 휨 비율(뿌리→끝으로 갈수록 크게 = 채찍처럼)
    'tailLagFrac': 0.08,     # 꼬리가 몸보다 늦게 따라오는 정도(주기의 8%)
    'tailLiftDeg': 3.0,      # 꼬리를 늘 살짝 들어 두는 각도(몸이 기울 때 꼬리 끝이 땅을 파고들지 않게)
    'headCounterFrac': 0.6,  # 머리 반대 기울임: 몸 기울기의 60%만큼 머리를 반대로 기울여 시선을 수평으로
    'spineCounterFrac': 0.25,  # 가슴(Spine1) 반대 기울임: 몸 기울기의 25%(허리가 살짝 받쳐 주는 느낌)
    'shoulderDeg': 0.0,      # 어깨(Shoulder) 뼈: 고정. Tripo walk에서 어깨가 튀어나와 보인 원인이라 움직이지 않는다
}

#: Tail bones added to the Tripo skeleton (it has none). Measured on otter_tripo_h35_apose (2026-12-12): the body's
#: back wall ends at y ~ 0.09, the tail runs to y ~ 0.39, z 0.05~0.24.
TAIL_RIG = {
    'bones': 3,
    'startY': 0.09,          # where the tail leaves the body (model units, +y = behind)
    'rootInset': 0.04,       # the first bone starts this far inside the body (bends from the root, not the skin)
    'tipInset': 0.03,        # the last bone ends this far inside the tail tip (a bone poking out breaks auto weights)
    'maxZ': 0.30,            # tail vertices lie below this height
    'blend': 0.05,           # tail weights fade in over [startY - blend, startY + blend / 2] (no crease at the root)
    'sliceStep': 0.02,       # centre-line slices along y
    'proxyVoxel': 0.012,     # automatic (bone-heat) weights run on a watertight voxel copy of this cell size
                             # (measured: the raw Tripo mesh and a 0.006 copy make the heat solver fail)
}

#: Still poses on the same skeleton (angles about armature axes, see studio/motion.py conventions).
POSES_B2 = {
    'idle': {
        'armDownDeg': 22.0,  # 팔 내리기: A-포즈에서 위팔을 몸 쪽으로 내리는 각도(옆구리에 붙지 않을 만큼)
        'armForwardDeg': 6.0,  # 팔을 살짝 앞으로
        'elbowDeg': 10.0,    # 팔꿈치 살짝 굽힘
    },
    'aim': {
        'armForwardDeg': 75.0,   # 총 든 오른팔 앞으로 들기: 위팔을 앞으로 올리는 각도(어깨 뼈는 고정)
        'leftForwardDeg': 50.0,  # 왼팔 앞으로 들기: 팔이 짧아 총에 닿지 않으므로 총 쪽으로 낮게 뻗기만
        'armInDeg': 22.0,        # 팔 모으기: 앞으로 든 팔을 몸 가운데 쪽으로 모으는 각도
        'elbowDeg': 18.0,        # 팔꿈치 굽힘
        'spineTwistDeg': 8.0,    # 상체 비틀기: 왼어깨가 살짝 앞으로(머리는 반대로 돌려 얼굴은 정면 유지)
        'gripOffset': (0.0, -0.01, -0.035),  # 총 뒤 손잡이 = 오른손 손목에서 이만큼(타일, 모형 공간)
        'gunYawDeg': 10.0,       # 총구 방향: 모형 정면에서 바라보는 쪽 바깥으로 튼 각도(오른쪽 보기 = +x)
        'recoilLeanDeg': -4.0,   # 반동 장면: 몸이 뒤로 젖는 각도
        'recoilClimbDeg': 6.0,   # 반동 장면: 팔(=총구)이 위로 튀는 각도
    },
}

#: Parts of otter_tripo_h35_apose_parts.glb (tripo_part_<n>) grouped into the labels a colour variant can recolour.
PART_GROUPS = {
    'helmet': (1, 11),            # brim, dome
    'goggles': (4, 8, 15),        # goggles + strap, lens, bridge
    'strap': (10, 16, 17),        # chin straps
    'face': (2,),                 # face mask (the helmet hides no head behind it)
    'ears': (13, 14),
    'headBand': (12,),            # band round the back of the head
    'scarf': (3,),
    'shell': (9,),
    'arms': (5, 6),
    'vest': (7,),                 # right half of the vest (the left half is fused into the body piece)
    'body': (0,),                 # lower body, legs, tail
}
#: Colour variants (luminance-keeping recolour of the texture inside a label: target = the region's new mean colour).
COLOR_VARIANTS = {
    'scarf': (('green', '초록 (원래색 계열)', (0.33, 0.47, 0.22)), ('blue', '파랑', (0.22, 0.42, 0.78)),
              ('yellow', '노랑', (0.92, 0.72, 0.18))),
    'helmet': (('olive', '올리브 (원래색 계열)', (0.40, 0.44, 0.22)), ('sand', '모래색', (0.78, 0.66, 0.44)),
               ('slate', '남회색', (0.30, 0.36, 0.46))),
}
#: Label smoothing passes (majority filter over neighbouring faces) and the part-distance report threshold.
PART_SMOOTH_ITER = 2
