import type { Catalog } from '../types';

/**
 * Korean world-domain catalog entries: objects, buildings, status/weather, rejections, and events (ARCH-17).
 */
export const KO_WORLD: Pick<
  Catalog,
  | 'objects'
  | 'buildings'
  | 'climateWarnings'
  | 'weather'
  | 'powerLensStates'
  | 'buildingRejected'
  | 'lifeStates'
  | 'activities'
  | 'severeInjuries'
  | 'healthLine'
  | 'commandRejected'
  | 'placementRejected'
  | 'designationRejected'
  | 'events'
> = {
  objects: {
    rockHill: { label: '바위', tip: '캐내면 석재를 얻어요' },
    steelVein: { label: '강철광맥', tip: '캐내면 강철을 얻어요' },
    ruin: { label: '폐허', tip: '해체하면 강철과 부품을 얻어요' },
    tree: { label: '나무', tip: '베면 목재를 얻어요' },
    berryBush: { label: '덤불', tip: '열매가 열리는 덤불이에요' },
    orbitalBeamNode: { label: '궤도 송전 지점', tip: '궤도에서 내려오는 전력 빔이 닿는 2×2 자리예요' },
    shelterHatch: { label: '해치', tip: '쉘터로 들어가는 입구예요' },
    bedrock: { label: '기반암', tip: '캐거나 부술 수 없는 단단한 암반이에요' },
    debris: { label: '잔해', tip: '전투로 무너진 잔해예요. 습격이 끝난 뒤 해체 지정으로 치울 수 있어요(환급 없음)' },
  },
  buildings: {
    powerPanel: { label: '배전반', tip: '전력망의 기준점이에요. 부하 차단 순서를 정해요' },
    woodGenerator: { label: '발전기', tip: '목재를 태워 전력을 만들어요' },
    solarPanel: { label: '태양광', tip: '낮에만 전력을 만들어요' },
    battery: { label: '배터리', tip: '남는 전력을 저장해요. 가만히 둬도 조금씩 누전돼요' },
    hvac: { label: '공조기', tip: '실내 바닥에 설치해 기후 노출을 막아요' },
    electricStove: { label: '조리대', tip: '전기로 요리해요' },
    researchBench: { label: '연구대', tip: '연구를 진행해요' },
    bed: { label: '침대', tip: '잠을 자는 곳이에요' },
    medicalBed: { label: '병원침대', tip: '구출된 환자와 요양 중인 정착민이 쉬어요' },
    combatLocker: { label: '사물함', tip: '전투 대형 소집 때 여기서 전투복으로 갈아입어요' },
    alarmRadar: { label: '레이더', tip: '전력이 들어오면 습격을 몇 시간 앞서 알려줘요' },
  },
  climateWarnings: { discomfort: '불쾌', hot: '더위', cold: '추위' },
  weather: {
    clear: '맑음',
    rain: '비',
    heatwave: '폭염',
    coldSnap: '한파',
  },
  powerLensStates: {
    producing: '발전',
    consuming: '소비',
    shed: '차단',
    broken: '고장',
    off: '꺼짐',
    idle: '대기',
    battery: '배터리',
  },
  buildingRejected: {
    invalidRotation: '이 방향으로는 놓을 수 없어요',
    outOfBounds: '지도 밖이에요',
    naturalObject: '자연물이 있어요',
    layerOccupied: '이미 무언가 있어요',
    blueprintExists: '이미 청사진이 있어요',
    maxPerBase: '더 지을 수 없어요',
    requiresIndoorFloor: '실내 바닥에 설치하세요',
    researchLocked: '연구가 필요해요',
  },
  lifeStates: {
    active: '활동',
    incapacitated: '행동불능',
  },
  activities: {
    idle: '대기',
    moving: '이동',
    working: '작업',
    hauling: '운반',
  },
  severeInjuries: {
    leg: '다리 골절',
    arm: '팔 골절',
    rib: '늑골 골절',
    vision: '시야 손상',
    concussion: '뇌진탕',
    deepBurn: '심부 화상',
  },
  healthLine: {
    hp: 'HP {hp}',
    bleeding: '출혈 중',
    downBleeding: '행동불능 · 출혈 악화 중',
    downRecovering: '행동불능 · 회복 중 {pct}%',
  },
  commandRejected: {
    unknownColonist: '정착민을 찾을 수 없어요',
    colonistUnavailable: '움직일 수 없는 정착민이에요',
    outOfBounds: '맵 밖이에요',
    impassable: '갈 수 없는 칸이에요',
    unreachable: '닿을 수 없는 곳이에요',
    invalidSpeed: '지원하지 않는 배속이에요',
    invalidTicks: '잘못된 시간이에요',
    unknownBuilding: '설비를 찾을 수 없어요',
    notApplicable: '이 설비에는 쓸 수 없어요',
    notBroken: '고장 나지 않았어요',
    hvacCooldown: '공조기 재가동 대기 중이에요',
    invalidWeather: '알 수 없는 날씨예요',
    invalidFoodPolicy: '알 수 없는 식사 방침이에요',
    invalidActivityPolicy: '알 수 없는 활동 방침이에요',
    invalidWorkType: '알 수 없는 작업 종류예요',
    invalidPriority: '잘못된 우선순위예요',
    unknownResearch: '알 수 없는 연구예요',
    alreadyResearched: '이미 완료한 연구예요',
    lockedByMilestone: '아직 열리지 않은 연구예요',
    prerequisitesMissing: '먼저 선행 연구를 마쳐야 해요',
    // PR-W3-2A (WLD-133~135) — placeholder copy until the PR-W3-3 combat UI pass.
    invalidTile: '지정할 수 없는 칸이에요',
    invalidOutfit: '정착민이 쓸 수 없는 장비예요',
    researchLocked: '먼저 연구해야 해요',
    invalidAmmo: '알 수 없는 탄종이에요',
    ammoOutOfStock: '그 탄약이 다 떨어졌어요',
    coolingDown: '아직 다시 쓸 수 없어요',
    insufficientEnergy: '축전기 비축이 모자라요',
    invalidAmount: '잘못된 양이에요',
    // Overhaul R3 (FOOD-51 / PWR-60 / FOOD-56)
    invalidCrop: '심을 수 없는 작물이에요',
    notField: '밭이 아니에요',
    notToggleable: '켜고 끌 수 없는 설비예요',
    invalidMeal: '알 수 없는 식사예요',
    invalidTarget: '잘못된 목표 수예요',
    // 개편 R5 (WLD-200 / 206 / 207, MAP-123 / 125)
    noCombatLocker: '전투 사물함을 먼저 지어야 해요',
    noPowerPanel: '배전반을 먼저 지어야 해요',
    lockerTierLocked: '사물함을 업그레이드해야 입을 수 있어요',
    invalidSlot: '없는 제작 칸이에요',
    invalidRecipe: '알 수 없는 제작법이에요',
    invalidCount: '잘못된 개수예요',
    notRelocatable: '옮길 수 없는 설비예요',
    hubBusy: '이미 공사 중이에요',
    invalidRotation: '이 방향으로는 놓을 수 없어요',
    overlapsSource: '지금 자리와 겹치지 않게 놓으세요',
    naturalObject: '자연물이 있어요',
    layerOccupied: '이미 무언가 있어요',
    blueprintExists: '이미 청사진이 있어요',
    requiresIndoorFloor: '실내 바닥에 설치하세요',
    notUpgradable: '업그레이드할 수 없는 설비예요',
    tierMax: '지금 올릴 수 있는 최고 단계예요',
    requiresPowerPanel: '배전반을 먼저 지어야 해요',
    // 개편 R6 CMB-80~95
    noPoweredFortification: '전력이 연결된 방벽·성문이 없어요',
    invalidAim: '조준 결과가 올바르지 않아요',
    notOnRampart: '방벽 위에서만 엄폐할 수 있어요',
    notBleeding: '출혈 중이 아니에요',
  },
  placementRejected: {
    outOfBounds: '맵 밖이에요',
    naturalObject: '자연 지형 위에는 지을 수 없어요',
    fieldSiteInvalid: '밭은 흙·풀 위에만 놓을 수 있어요',
    layerOccupied: '이미 지어져 있어요',
    blueprintExists: '이미 청사진이 있어요',
    // PR-S S2 MAP-78 upgrade rejections
    notUpgradable: '더 높은 단계로 올릴 방벽·성문이 아니에요',
    alreadyDesignated: '이미 다른 지시가 있어요',
    // PR-R MAP-73 — placeholder copy (the reject-reason UI belongs to messages Q / T). '6칸' = buildConfig
    // roofSupport.rangeTiles [T 6]: update this copy together when the range is tuned.
    roofUnsupported: '벽·문·바위에서 6칸 안에만 지붕을 올릴 수 있어요',
  },
  designationRejected: {
    outOfBounds: '맵 밖이에요',
    relocateOnly: '철거할 수 없는 설비예요 — [이설]로 옮기세요',
    invalidTarget: '대상이 없어요',
    alreadyDesignated: '이미 지정했어요',
    regrowing: '열매가 아직 다시 열리지 않았어요',
  },
  events: {
    commandRejected: '명령이 거부됐어요',
    blueprintPlaced: '청사진을 놓았어요',
    blueprintRejected: '청사진을 놓을 수 없어요',
    buildingRejected: '설비를 놓을 수 없어요',
    blueprintCancelled: '청사진을 취소했어요',
    designationRejected: '작업을 지정할 수 없어요',
    harvestCompleted: '수확을 마쳤어요',
    structureCompleted: '건축을 마쳤어요',
    // PR-R WLD-152 — placeholder copy.
    roofCollapsed: '받칠 벽이 없어진 지붕이 무너졌어요',
    combatPowerSwitched: '배전반 레버를 당겼어요',
    hubRelocated: '설비를 옮겼어요',
    hubUpgraded: '사물함을 업그레이드했어요',
    itemsStored: '자원을 보관했어요',
    colonistIncapacitated: '정착민이 행동불능이 됐어요',
    colonyDefeated: '전원 행동불능 — 패배',
    buildingCompleted: '설비를 완성했어요',
    roomFormed: '새 방이 생겼어요',
    buildingRepaired: '설비를 고쳤어요',
    shelterBatteryLow: '쉘터 배터리가 얼마 남지 않았어요',
    shelterBatteryDepleted: '쉘터 배터리가 다 닳았어요',
    powerShed: '전력이 부족해 설비가 꺼졌어요',
    powerRestored: '설비에 전력이 다시 들어왔어요',
    generatorOutOfFuel: '발전기 연료가 떨어졌어요',
    generatorOverheatWarning: '발전기가 과열되고 있어요',
    generatorOverheated: '발전기가 과열로 멈췄어요',
    batteryLow: '배터리가 얼마 남지 않았어요',
    weatherForecast: '이상 기후가 예보됐어요',
    weatherChanged: '날씨가 바뀌었어요',

    mealEaten: '식사를 마쳤어요',
    mealCooked: '요리를 마쳤어요',
    foodSpoiled: '음식이 상해 버렸어요',
    researchCompleted: '연구를 완료했어요',
    moodCritical: '정착민의 사기가 낮아요',
    overworkWarning: '무리 근무 · 탈진 주의',
    // PR-W3-2A (WLD-131 / 136 / 138) — placeholder copy until the PR-W3-3 combat UI pass.
    raidWarning: '습격이 다가오고 있어요',
    enemyKilled: '적을 쓰러뜨렸어요',
    enemyEscaped: '적이 달아났어요',
    raidStarted: '습격이 시작됐어요',
    raidEnded: '습격이 끝났어요',
    commanderKilled: '적 지휘관을 쓰러뜨렸어요',
    baseSupportUsed: '기지 지원을 썼어요',
    // PR-R CMB-70 / WLD-138 · WLD-150 — placeholder copy.
    structureAttacked: '적이 구조물을 공격하고 있어요',
    structureDestroyed: '적이 구조물을 부쉈어요',
    shotResolved: '사격',
    repairBlockedByCombat: '교전 중이라 아직 수리할 수 없어요',
  },
};
