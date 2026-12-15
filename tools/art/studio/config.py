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


# --- 방벽 · 성문 (메시지 Z, 2026-12-14): studio/assets/rampart.py ---------------------------------------------
#: Rampart (방벽) = a 2-tile-thick ring of full-tile deck blocks + a toothed parapet on the OUTER edge only, as
#: separate overlay pieces (the outer side is chosen at build time, so one body shape can carry its teeth on any
#: side). Gate (성문) = one 2x2 picture. Lengths in tiles. OQ-336 추가 결정 D: 높이 = 수달 키 1개(≈1.06타일).
RAMPART = {
    'tiers': ('Wood', 'Stone', 'Concrete', 'Alloy'),  # ① 나무 ② 석재 + 나무 ③ 철근 콘크리트 ④ 초합금(2막)
    'deckHeight': 1.06,      # 발판(걸을 수 있는 윗면) 높이 = 수달 키 1개. 수달은 이 높이에 서서 쏜다
    'parapetDepth': 0.26,    # 흉벽 두께(바깥 가장자리에서 안쪽으로): 기준_R6의 흉벽 띠 ≈ 0.25칸
    'sillHeight': 0.24,      # 흉벽 아랫단(톱니 사이 낮은 턱) 높이: 발판 위로 — 게임 배율에서도 띠로 읽히게
    'merlonHeight': 0.5,     # 톱니(솟은 부분) 높이: 발판 위로 — 수달 키의 절반(G10 · 기준_R6 흉벽 +0.5). 화면에서는 x cot60 = 0.29칸
    'merlonWidth': 0.34,     # 톱니 하나의 길이(가장자리 방향): 톱니 0.34 · 홈 0.16 (G10처럼 넓은 톱니 + 좁은 홈)
    'merlonCentres': (-0.25, 0.25),  # 한 칸에 톱니 2개(칸 안에만 — 칸 경계에 걸치지 않아 끝 처리가 쉽다)
    'gate': {
        'pillarWidth': 0.3,  # 성문 양옆 기둥 두께: 지나가는 길 폭 = 2 - 2 x 0.3 = 1.4칸
        'pillarRise': 0.3,   # 기둥이 발판보다 솟는 높이(흉벽 아랫단보다 높아 옆 방벽 흉벽 받침 끝을 덮는다)
        'doorHeight': 0.96,  # 문짝 · 셔터 높이
        'doorDepth': 0.26,   # 문짝 · 셔터 두께: 동서 방향 성문은 위에서 이 두께의 띠로만 보인다(윗면을 어둡게 해 '막힘'으로 읽히게)
        'floorRise': 0.02,   # 지나가는 길 바닥판 높이(열렸을 때 '길'이 보이게)
    },
}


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


# --- 길 B 3차 실험 (실험 단계): run A' · shouldered aim + recoil · Tripo rifle (character_b3.py) -------------------
# Angles about armature axes (studio/motion.py conventions: the otter faces -y, its LEFT is +x, +z up).
# Lengths in TILES unless a value says otherwise (the rig is normalised to the otterA height, ≈ 1.06 tiles).

#: Run (A' = 뛰기): the in-place Tripo swagger (body / hips / legs kept) with the arms rebuilt and the hurry pushed.
RUN = {
    'armOutDeg': 30.0,       # 위팔 벌림: 똑바로 내린 팔에서 바깥으로 벌린 각도(몸 가까이 — 배가 통통해 0이면 파고듦;
                             # 24면 위에서 보는 카메라에 팔이 몸에 거의 가려져 줌 32에서 안 보임 -> 30)
    'armForwardDeg': 6.0,    # 팔 흔들기의 가운데를 살짝 앞으로(뛸 때 팔이 몸 앞쪽에서 흔들리게)
    'armSwingDeg': 46.0,     # 팔 앞뒤 흔들기: 다리와 반대로 위팔이 앞뒤로 흔들리는 최대 각도(급한 느낌, 줌 32에서 보이게;
                             # 40은 위에서 내려다보면 앞뒤 흔들림이 짧아 보여 46으로 키움)
    'elbowDeg': 72.0,        # 팔꿈치 기본 굽힘(0 = 쭉 폄, 70~90° 범위의 아래쪽 — 손 모으기가 몇 도 더 굽혀 보이게 함)
    'elbowSwingDeg': 12.0,   # 팔이 앞으로 갈 때 더 굽히는 양(72 -> 84°): 앞으로 휘두르는 주먹이 올라가게
    'handInDeg': 10.0,       # 아래팔을 몸 가운데 쪽으로 살짝 모으기(바깥으로 벌어지거나 비틀리지 않게)
    'shoulderKeep': 0.10,    # 어깨(Shoulder) 뼈: Tripo 동작의 어깨 움직임 중 남기는 몫(0 = 고정, 거의 고정)
    'shoulderDropDeg': 20.0,  # 어깨 뼈를 늘 같은 만큼 내려 두기(움직이지 않는 고정값): 팔을 내린 몫을 어깨가 나눠 져 겨드랑이 살이 덜 늘어남
    'leanDeg': 18.0,         # 앞으로 숙임 추가: Tripo 으스대기는 가슴을 뒤로 젖힘 -> 앞으로 숙여 '급하게'
    'leanShare': (0.30, 0.35, 0.35),  # 숙임을 가슴뼈 3마디(Spine, Spine1, Spine2)에 나눠 주는 비율
    'headCounterFrac': 0.80,  # 머리 반대 기울임: 숙인 만큼의 80%를 머리는 들어 얼굴이 카메라에 보이게(헬멧이 눈을 덮지 않게)
    'bobHeight': 0.05,       # 통통 튐(타일): 발 디딤 사이마다 몸이 땅에서 뜨는 높이(한 주기에 두 번) — 줌 32에서 약 1.5px
    'tailWagDeg': 14.0,      # 꼬리 좌우 흔들기 최대 각도(몸이 기우는 반대쪽으로)
    'tailBoneShare': (0.5, 0.8, 1.0),  # 꼬리 뼈 3개에 나눠 줄 휨 비율(뿌리 -> 끝으로 갈수록 크게)
    'tailLagFrac': 0.08,     # 꼬리가 몸보다 늦게 따라오는 정도(주기의 8%)
    'tailLiftDeg': 8.0,      # 꼬리를 뒤로 들어 두는 기본 각도(뛸 때 꼬리가 뒤로 뻗게)
    'tailBounceDeg': 10.0,   # 몸 반동에 맞춘 꼬리 위아래: 몸이 뜰 때 처지고 내려앉을 때 튀어 오름
}

#: Shouldered aim (견착 조준 aim0) and the recoil frame (aim1). The left view MIRRORS the pose (the gun on the
#: camera-side shoulder in both views); the model turns, the picture is never mirrored.
AIM_B3 = {
    'bodyYawDeg': 20.0,      # 조준 때 몸 방향: 카메라 정면(0°)에서 바라보는 쪽으로 돌린 각(얼굴·총이 다 보이게)
    'gunYawDeg': 70.0,       # 총 방향: 몸 정면에서 받침손 쪽으로 튼 각(몸 20 + 총 70 = 화면 옆쪽 90°, 총이 가슴 앞을 가로지름)
    'gunPitchDeg': 1.0,      # 총구 높이 각(조준 때 아주 살짝 위로)
    'buttFromShoulder': (0.02, -0.03, 0.09),  # 개머리판 끝 = 총 쥔 쪽 어깨 관절에서 (몸 안쪽, 앞, 위)로 이만큼(타일)
    'shoulderForwardDeg': 26.0,  # 어깨(Shoulder 뼈) 앞으로 내밀기: 총을 끌어안듯(짧은 팔이 총에 닿게)
    'shoulderUpDeg': 0.0,    # 어깨 올리기(0 = 안 올림: 올리면 옆구리 살이 크게 늘어남)
    'leanDeg': 5.0,          # 몸 앞으로 숙임(설계도 1번처럼 총 쪽으로 살짝 — 더 숙이면 위에서 보는 카메라에 헬멧이 눈을 덮음)
    'leanShare': (0.30, 0.35, 0.35),  # 숙임을 가슴뼈 3마디(Spine, Spine1, Spine2)에 나눠 주는 비율
    'headTurnDeg': 24.0,     # 머리를 총이 향한 쪽으로 돌리기(얼굴은 3/4로 보이게 남김)
    'headTiltDeg': 12.0,     # 머리를 개머리판 쪽으로 기울이기(볼을 총에 대는 느낌)
    'headNodDeg': -3.0,      # 머리 끄덕임(+ = 숙임): 살짝 들어 얼굴이 보이게(숙이면 헬멧 챙이 눈을 덮음)
    'maxStretch': 1.32,      # 만화식 속임수: 조준할 때만 팔 뼈를 길이 방향으로 늘리는 최대 배율
    'minBendDeg': 22.0,      # 팔을 늘릴 때도 팔꿈치를 이만큼은 굽혀 둠(쭉 편 막대 팔이 되지 않게)
    'palmOffset': 0.018,     # 손목 -> 손바닥 가운데 거리(타일): 손바닥이 손잡이에 오도록 손목을 이만큼 앞에서 멈춤
    'tailLiftDeg': 16.0,     # 꼬리를 뒤로 들어 균형 잡기
    'tailYawDeg': 10.0,      # 꼬리를 총 반대쪽으로 살짝 돌리기(균형)
    'recoil': {              # 반동 aim1(발사 직후 90ms): 설계도 2번(총구 약 11°)보다 크게, 게임 크기에서 보이게
        'leanBackDeg': 12.0,     # 상체 뒤로 젖힘
        'climbDeg': 18.0,        # 총구가 위로 튀는 각도
        'climbPivot': 0.75,       # 총구가 튈 때 도는 중심: 개머리판(0) ~ 받침손(1) 사이(받침손이 총에서 떨어지지 않게)
        'pushBack': 0.03,        # 총이 어깨 쪽으로 밀려 들어오는 거리(타일)
        'headNodDeg': -10.0,     # 머리 까딱(뒤로 젖힘)
        'helmetPitchDeg': -9.0,  # 헬멧이 뒤로 들썩이는 각도
        'helmetLift': 0.012,     # 헬멧이 위로 들리는 높이(타일)
        'earFlickDeg': 22.0,     # 귀가 뒤로 젖혀지는 각도
        'tailTwitchDeg': 18.0,   # 꼬리 움찔(위로 튀는 각도)
    },
    'recoverFrac': 0.35,     # 참고용 3번째 장면(회복): 반동 자세를 이 비율만큼만 남긴 중간 자세
}

#: Weight tidy of the 3rd experiment's rig: Tripo's auto weights let the upper arm pull skin at the back of the waist
#: (0.1 ~ 0.3 tiles from the arm); far from the bone the weight fades to the bone's parent (Arm -> Shoulder).
WEIGHT_TIDY = {
    'bones': ('Arm',),       # 정리할 뼈: 위팔(먼 살의 몫은 어깨 뼈로). 어깨 뼈까지 정리하면 윗몸 살 대부분이 바뀌어 제외
    'keepDist': 0.07,        # 뼈에서 이 거리(타일)까지는 그대로(팔 두께 ≈ 0.05)
    'fadeDist': 0.12,        # 이 거리(타일)부터는 그 뼈의 영향 0(허리 뒤쪽 살이 팔을 따라 찢어지지 않게)
}

#: Helmet / ear bones added under Head for the recoil bounce (weights from the part label map, studio/partmap.py).
HEAD_BONES = {
    'helmet': (1, 11, 4, 8, 15),  # 헬멧 뼈가 움직일 부품: 챙·돔 + 고글(렌즈·끈·연결부) — 턱끈·머리띠는 머리에 남김
    'ears': (13, 14),        # 귀 뼈 2개(왼쪽·오른쪽은 위치로 정함)
}

#: The Tripo rifle (rifle_tripo_h35.glb, Tripo Pro, private) through the texture-keeping intake.
RIFLE = {
    'glb': 'rifle_tripo_h35.glb',  # 입력: Tripo H3.5로 만든 소총(Tripo Pro 구독 후 비공개 생성)
    'sheetLengthRatio': 0.71,   # 설계도(aim_pose_sheet 1번)에서 잰 총 길이 ÷ 수달 키
    'sheetHeightRatio': 0.325,  # 설계도 1번에서 잰 총 높이(조준경 위 ~ 탄창 아래) ÷ 수달 키
    'faces': 6000,           # 면 수 줄이기 목표(게임 크기에서 형태가 무너지지 않는 선, rifle_check.webp에서 잼)
    'faceCandidates': (99804, 24000, 12000, 6000, 3000, 1500),  # 비교한 면 수(원본 99,804면부터)
    # 기준점(원본 glb 좌표, 길이 방향 = -y 총구 쪽, 위 = +z): 총구 · 개머리판 끝 · 손잡이 · 받침손 구간(앞 ~ 뒤)
    'muzzle': (0.0, -0.50, 0.395),   # 총구 가운데
    'butt': (0.0, 0.50, 0.262),      # 개머리판 끝(어깨에 닿는 면) 가운데
    'grip': (0.0, 0.28, 0.15),       # 손잡이(총 쥔 손) 가운데
    'foreFrom': (0.0, -0.30, 0.285), # 받침손이 잡을 수 있는 구간 앞끝(총열 덮개 아래)
    'foreTo': (0.0, -0.04, 0.285),   # 받침손 구간 뒤끝(탄창 앞) — 어깨에서 가장 가까운 점을 잡음
    'relRoughMin': 0.75,     # 총 광택: 수달 기준 상대 거칠기 하한(이보다 매끈하면 눈 반짝임이 생기므로 막음)
    'relRoughMax': 1.40,     # 총 광택: 상대 거칠기 상한(거친 부분은 광택 없음)
}

#: Speed preview (gait_speed.gif). Speeds are ASSUMED values: the game rule (which gait at which speed) is an open
#: design question (Antigravity OQ); the game's base speed today is 2.5 tiles/s (WLD-30, movementConfig 0.25 x 10 ticks).
GAIT_PREVIEW = {
    'baseTilesPerSec': 2.5,  # 보통 걸음 속도(타일/초) = 지금 게임 movementConfig baseTilesPerTick 0.25 x 초당 10틱
    #: 줄마다 (키, 이름, 걸음 그림, 보통 걸음 대비 배율). 배율은 OQ-335 디렉터 결정 안 ①(쉬는 0.8 / 보통 1.0 /
    #: 뛰기 1.3 임시값)을 따른 가정값이고, 뛰기는 1.25와 1.3을 나란히 보여 준다(OQ-335: 이 GIF로 비교해 확정).
    'lanes': (('rest', '쉬는 걸음', 'walk', 0.8),     # 쉬는 걸음: 걷기 B를 느리게 · 2.0타일/초
              ('work', '보통(작업) 걸음', 'walk', 1.0),  # 보통 걸음: 걷기 B · 2.5타일/초 = 지금 게임 기본 속도
              ('run125', '뛰기', 'run', 1.25),       # 뛰기 후보 1: A' · 3.125타일/초
              ('run130', '뛰기', 'run', 1.3)),       # 뛰기 후보 2: A' · 3.25타일/초 (OQ-335 임시값)
    'laneTiles': 7.0,        # 달리는 거리(타일): 출발선 -> 도착선
    'tickMs': 20,            # GIF 한 장 시간(ms): 브라우저가 지키는 가장 짧은 값
    'holdMs': 700,           # 도착 후 멈춰 보여 주는 시간(ms)
    'fixedFrameMs': 110,     # 참고 GIF: 지금 게임의 걷기 그림 넘김(glRendererConfig walkFrameMs)
    'laneGap': 1.25,         # 줄 사이 간격(타일): 위 줄 수달 발과 아래 줄 수달 머리가 겹치지 않게(4줄이라 1.5 -> 1.25)
}

#: Aim preview (aim_recoil.gif): the game's rules copied from src/data (checked by test_character_b3).
AIM_PREVIEW = {
    'recoilMs': 90,          # 발사 후 반동 그림(aim1)을 보여 주는 시간 = glRendererConfig units.recoilMs
    'recoilTiles': 0.05,     # 발사 순간 몸이 뒤로 밀리는 거리(타일, 90ms 동안 0으로 줄어듦) = units.recoilTiles
    'cycleMs': 2200,         # 연사 템포: 카빈 한 사이클 22틱 x 100ms(combatConfig carbine cycleTicks, 3발이 같은 틱)
    'cycles': 3,             # GIF에 넣는 발사 횟수
    'tickMs': 20,            # GIF 한 장 시간(ms): 밀림이 줄어드는 모습을 20ms마다
    'recoverMs': 60,         # 참고용 3번째 장면(회복 자세)을 반동 뒤에 보여 주는 시간(게임 미반영)
}


# --- W2 시험 (가속, 디렉터 2026-12-13): 길 B 수달을 게임에 — 스카프 색 = 정착민 구분 (otter_w2.py) --------------------
#: The W2 game set: the path-B otter (PR #48 game format: idle 1 · walk B 4 · run A' 4 · aim 2 × r/l) baked once per
#: scarf colour. The roster lists them in this order (colonist i -> entry i mod n), so the first colonists get the
#: most different colours. Only the scarf is recoloured (chb2.recolour_material, luminance kept); the helmet keeps
#: its texture, so every colonist wears the same helmet (= one faction). Colours: the scarf region's new mean RGB.
OTTER_W2 = {
    'scarves': (
        ('otterRed', '빨강', (0.84, 0.16, 0.14)),      # 1번 정착민: 빨강
        ('otterBlue', '파랑', (0.16, 0.38, 0.92)),     # 2번: 파랑
        ('otterYellow', '노랑', (0.98, 0.80, 0.12)),   # 3번: 노랑 (시작 3명 = 빨강·파랑·노랑, 가장 멀리 떨어진 세 색)
        ('otterWhite', '흰색', (0.94, 0.94, 0.90)),    # 4번: 흰색
        ('otterPurple', '보라', (0.58, 0.26, 0.82)),   # 5번: 보라
        ('otterTeal', '청록', (0.08, 0.74, 0.74)),     # 6번: 청록
        ('otterPink', '분홍', (0.98, 0.42, 0.72)),     # 7번: 분홍
        ('otterLime', '연두', (0.48, 0.86, 0.16)),     # 8번: 연두 (헬멧 올리브보다 밝고 선명하게)
    ),
    'rifleFaces': 6000,      # 조준 그림의 소총 면 수 = 3차 실험 확정값(RIFLE['faces'])
}
