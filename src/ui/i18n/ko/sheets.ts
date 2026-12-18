import type { Catalog } from '../types';

/**
 * Korean target-sheet, items, stove, food policy, and needs catalog entries (ARCH-17; overhaul R0: zone strings deleted).
 */
export const KO_SHEETS: Pick<
  Catalog,
  | 'buildingSheet'
  | 'roomSheet'
  | 'objectSheet'
  | 'colonistSheet'
  | 'items'
  | 'itemCategories'
  | 'recipes'
  | 'tileSheet'
  | 'foodPolicies'
  | 'malnutritionStages'
  | 'rosterBadges'
  | 'buildingHeaderStatus'
  | 'needsFoodSheet'
  | 'moodFactors'
  | 'moodBands'
  | 'moodBlock'
> = {
  buildingSheet: {
    output: '출력',
    consumption: '소비',
    fuel: '연료',
    heat: '과열',
    stored: '저장',
    target: '목표',
    powered: '전력 공급 중',
    unpowered: '전력 없음',
    shed: '부하 차단됨',
    broken: '고장',
    repairRequested: '수리 대기',
    overdrive: '과출력',
    autoRefuel: '자동급유',
    power: '전원',
    repair: '수리',
    on: '켜짐',
    off: '꺼짐',
    open: '열림',
    closed: '닫힘',
    // 개편 R5 WLD-213 hub block
    hubTier: '{tier}단계 사물함',
    hubUpgrade: '업그레이드',
    hubUpgradeBusy: '공사 중이에요',
    hubUpgradeTierMax: '지금 올릴 수 있는 최고 단계예요',
    hubUpgradeNeedsPanel: '배전반을 먼저 지어야 해요',
    hubRelocate: '이설',
    hubRelocating: '이설 공사 중',
    hubUpgrading: '업그레이드 공사 중',
    combatPower: '전투 전력 전환',
    combatPowerOn: '전투 전력',
    combatPowerOff: '평시 전력',
    combatPowerPending: '레버를 당기러 가는 중',
    craftSlots: '제작',
    craftEmpty: '비어 있음',
    craftCount: '남은 {n}개',
    craftPaused: '전투 중 일시정지',
    recipeParts: '부품',
    recipeEmpAmmo: 'EMP 탄',
    recipeFirstAidKit: '구급킷',
  },
  roomSheet: {
    title: '방',
    temperature: '온도',
    size: '크기',
    insulation: '단열',
    exposed: '홑벽',
    insulated: '겹벽',
    doors: '문',
  },

  objectSheet: {
    designated: '지정됨',
    cancel: '지정 취소',
    clusterAll: '군락 전체 해체',
    yield: '얻는 자원',
    clusterPieces: '군락 조각',
    expand: '자세히',
    collapse: '접기',
  },
  colonistSheet: {
    health: '부위 체력',
    following: '따라가는 중',
  },
  items: {
    wood: '목재',
    stone: '석재',
    steel: '강철',
    parts: '부품',
    textile: '직물',
    rice: '벼',
    sweetPotato: '고구마',
    wildBerry: '야생 베리',
    mushroom: '버섯',
    simpleMeal: '간편식',
    fineMeal: '일반식',
    luxuryMeal: '호화식',
    preservedMeal: '보존식',
    emergencySmoke: '비상 연막',
    firstAidKit: '구급킷',
  },
  itemCategories: {
    material: '자재',
    rawFood: '식재료',
    cookedMeal: '조리식',
    preservedFood: '보존식',
    equipment: '휴대품',
  },
  recipes: {
    luxuryMeal: '호화식',
    simpleMeal: '간편식',
    fineMeal: '일반식',
    preservedMeal: '보존식',
  },
  tileSheet: {
    crop: '작물',
    growth: '{pct}% 자람',
    empty: '비어 있음 — 심을 차례',
    switchCrop: '작물 바꾸기 (다른 작물이면 자란 정도가 0이 돼요)',
    power: '전원',
    on: '켜기',
    off: '끄기',
    manualOff: '꺼 둠',
    cooling: '냉기 {pct}%',
  },
  foodPolicies: {
    luxury: { label: '호화', tip: '호화식 효과가 없으면 호화식을 일찍 먹어요' },
    standard: { label: '일반', tip: '배가 고프면 조리식을 먹어요' },
    ration: { label: '절식', tip: '하루 한 번꼴로, 보존식·베리도 먹어요' },
  },
  malnutritionStages: {
    none: '없음',
    mild: '경미',
    severe: '중증',
    critical: '위중',
  },
  rosterBadges: {
    hunger: '배고파요',
    rest: '졸려요',
  },
  buildingHeaderStatus: {
    broken: '고장',
    off: '꺼짐',

    noFuel: '연료 없음',
    generating: '발전 중',
    idle: '대기',
    storing: '저장 중',
    shed: '차단됨',
    powered: '전력 공급',
    unpowered: '전력 없음',
  },
  needsFoodSheet: {
    kitchen: '주방',
    kitchenOn: '전용 주방 — 빨리 만들고 호화식도 돼요',
    kitchenOff: '전용 주방 아님',
    targetsHint: '무엇을 몇 개 만들지는 ≡ › 생산에서 정해요',
    stock: '재고',
    needs: '욕구',
    hunger: '허기',
    rest: '휴식',
    malnutrition: '영양실조',
    exhaustion: '탈진',
    hoursLeft: '남은 시간',
    foodPolicy: '식사 방침',
    overridden: '배급령 적용 중',
  },
  moodFactors: {
    wellRested: { label: '푹 잤음', tip: '침대에서 개운하게 잤어요' },
    sleptOnFloor: { label: '바닥잠', tip: '바닥에서 잤어요' },
    tired: { label: '피곤함', tip: '휴식이 부족해요' },
    exhausted: { label: '탈진', tip: '휴식이 바닥났어요' },
    privateBedroom: { label: '개인침실', tip: '개인 침실에서 푹 잤어요' },
    infirmary: { label: '의무실', tip: '전용 의무실에서 회복 중이에요' },
    concussion: { label: '뇌진탕', tip: '머리를 다쳤어요' },
    deepBurn: { label: '심부화상', tip: '심한 화상을 입었어요' },
    heat: { label: '전투열기', tip: '적을 쓰러뜨렸어요' },
    commander: { label: '지휘관', tip: '적 지휘관을 쓰러뜨렸어요' },
    victory: { label: '방어승리', tip: '습격을 막았어요' },
    downedAllies: { label: '동료다운', tip: '쓰러진 동료가 있어요' },
    ateLuxuryMeal: { label: '호화식', tip: '전용 주방에서 만든 호화식을 먹었어요' },
    ateFineMeal: { label: '일반식', tip: '일반식을 먹었어요' },
    ateRawFood: { label: '날것', tip: '익히지 않은 음식을 먹었어요' },
    hungry: { label: '배고픔', tip: '배가 고파요' },
    starving: { label: '굶주림', tip: '먹을 것이 바닥났어요' },
    malnourished: { label: '영양실조', tip: '영양이 부족해 몸이 약해졌어요' },
    climateDiscomfort: { label: '불쾌', tip: '기후에 오래 노출됐어요' },
    climateDisaster: { label: '기후재난', tip: '폭염이나 한파에 노출됐어요' },
    pain: { label: '통증', tip: '다친 곳이 아파요' },
    workPassion: { label: '열정', tip: '좋아하는 일을 하고 있어요' },
    workGenius: { label: '천재', tip: '타고난 재능을 쓰고 있어요' },
  },
  moodBands: {
    excited: '신남', good: '활기', calm: '평온', warn: '침울', critical: '무기력',
  },
  moodBlock: {
    mood: '사기',
    target: '목표',
    nothingSpecial: '특별한 일 없음',
    critical: '기분이 위험해요',
    hoursLeft: '{h}시간 남음',
  },
};
