import type { Catalog } from '../types';

/**
 * Korean target-sheet, items, zones, stove, food policy, and needs catalog entries (ARCH-17).
 */
export const KO_SHEETS: Pick<
  Catalog,
  | 'buildingSheet'
  | 'roomSheet'
  | 'roomStatus'
  | 'objectSheet'
  | 'colonistSheet'
  | 'items'
  | 'itemCategories'
  | 'stockpilePriorities'
  | 'stockpilePresets'
  | 'recipes'
  | 'billModes'
  | 'stoveHygiene'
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
  roomStatus: {
    ok: '쾌적',
    warn: '주의',
    danger: '위험',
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
    simpleMeal: '간편식',
    fineMeal: '일반식',
    preservedMeal: '보존식',
    emergencySmoke: '비상 연막',
  },
  itemCategories: {
    material: '자재',
    rawFood: '식재료',
    cookedMeal: '조리식',
    preservedFood: '보존식',
    equipment: '휴대품',
  },
  stockpilePriorities: {
    low: '낮음',
    normal: '보통',
    high: '높음',
  },
  stockpilePresets: {
    all: { label: '전체', tip: '모든 물자를 받아요' },
    freezer: { label: '냉동고', tip: '식재료·조리식을 높은 우선순위로 받아요' },
    yard: { label: '야적장', tip: '자재만 받아요' },
    kitchen: { label: '주방', tip: '식재료·조리식을 받아요' },
  },
  recipes: {
    simpleMeal: '간편식',
    fineMeal: '일반식',
    preservedMeal: '보존식',
  },
  billModes: {
    doX: '개수만큼',
    doUntilX: '재고 유지',
    forever: '계속',
  },
  stoveHygiene: {
    normal: '깨끗함',
    dirty: '불결함',
  },
  foodPolicies: {
    feast: { label: '특식', tip: '배고프기 전에 조리식만 먹어요 — 포만 버프' },
    standard: { label: '정량', tip: '배가 고프면 조리식을 먹어요' },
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
    ventOpen: '열림',
    ventClosed: '닫힘',
    noFuel: '연료 없음',
    generating: '발전 중',
    idle: '대기',
    storing: '저장 중',
    shed: '차단됨',
    powered: '전력 공급',
    unpowered: '전력 없음',
  },
  needsFoodSheet: {
    stockpileZone: '창고 구역',
    growingZone: '재배 구역',
    priority: '우선순위',
    preset: '프리셋',
    customPreset: '사용자 설정',
    categories: '분류',
    items: '품목',
    tiles: '칸',
    usedTiles: '사용 중',
    deleteZone: '구역 삭제',
    crop: '작물',
    fallow: '휴경',
    planted: '심음',
    mature: '다 자람',
    growth: '성장',
    frost: '냉해',
    hygiene: '위생',
    bills: '조리 지시',
    addBill: '지시 추가',
    removeBill: '지시 삭제',
    billTarget: '목표',
    stock: '재고',
    done: '완료',
    needs: '욕구',
    hunger: '허기',
    rest: '휴식',
    recreation: '오락',
    malnutrition: '영양실조',
    exhaustion: '탈진',
    wellFed: '포만',
    hoursLeft: '남은 시간',
    foodPolicy: '식사 방침',
    overridden: '배급령 적용 중',
  },
  moodFactors: {
    wellRested: { label: '푹 잤음', tip: '침대에서 개운하게 잤어요' },
    sleptOnFloor: { label: '바닥잠', tip: '바닥에서 잤어요' },
    tired: { label: '피곤함', tip: '휴식이 부족해요' },
    exhausted: { label: '탈진', tip: '휴식이 바닥났어요' },
    wellFed: { label: '든든함', tip: '배불리 먹었어요' },
    ateFineMeal: { label: '특식', tip: '맛있는 특식을 먹었어요' },
    ateRawFood: { label: '날것', tip: '익히지 않은 음식을 먹었어요' },
    ateWithoutTable: { label: '식탁없음', tip: '식탁 없이 먹었어요' },
    hungry: { label: '배고픔', tip: '배가 고파요' },
    starving: { label: '굶주림', tip: '먹을 것이 바닥났어요' },
    malnourished: { label: '영양실조', tip: '영양이 부족해 몸이 약해졌어요' },
    cold: { label: '추움', tip: '쾌적 범위보다 추워요' },
    hot: { label: '더움', tip: '쾌적 범위보다 더워요' },
    pain: { label: '통증', tip: '다친 곳이 아파요' },
    workPassion: { label: '열정', tip: '좋아하는 일을 하고 있어요' },
    workGenius: { label: '천재', tip: '타고난 재능을 쓰고 있어요' },
  },
  moodBands: {
    good: '좋음',
    warn: '주의',
    critical: '위험',
  },
  moodBlock: {
    mood: '무드',
    target: '목표',
    nothingSpecial: '특별한 일 없음',
    critical: '기분이 위험해요',
    hoursLeft: '{h}시간 남음',
  },
};
