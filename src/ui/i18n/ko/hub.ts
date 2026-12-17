import type { Catalog } from '../types';

/**
 * Korean colony-hub catalog entries: work types, schedules, skills, talents, occupations, and hub UI (ARCH-17).
 */
export const KO_HUB: Pick<
  Catalog,
  | 'workTypes'
  | 'schedulePresets'
  | 'scheduleSlots'
  | 'skills'
  | 'talents'
  | 'occupations'
  | 'colonyHub'
  | 'researchNodes'
  | 'researchGroups'
  | 'researchStatuses'
  | 'researchUnlocks'
  | 'researchTab'
  | 'productionTab'
> = {
  workTypes: {
    doctor: { label: '치료', tip: '다친 정착민을 돌봐요' },
    cooking: { label: '조리', tip: '조리대에서 식사를 만들어요' },
    construction: { label: '건설', tip: '건설 · 채굴 · 수리' },
    growing: { label: '원예', tip: '벌목 · 채집 · 파종 · 수확' },
    crafting: { label: '제작', tip: '작업대에서 물건을 만들어요' },
    hauling: { label: '운반', tip: '물자를 창고와 적치 구역으로 옮겨요' },
    research: { label: '연구', tip: '연구대에서 기술을 연구해요' },
  },
  schedulePresets: {
    standard: { label: '표준', tip: '낮에 일하고 밤에 자요' },
    nightShift: { label: '야간', tip: '밤에 일하고 낮에 자요' },
    conserve: { label: '휴양', tip: '덜 일하고 더 쉬어요' },
  },
  scheduleSlots: {
    sleep: '수면',
    anything: '자유',
    work: '작업',
    recreation: '오락',
  },
  skills: {
    shooting: '사격',
    construction: '건설',
    crafting: '제작',
    plants: '원예',
    cooking: '요리',
    medicine: '의학',
    research: '연구',
  },
  talents: {
    none: '일반',
    passion: '열정',
    genius: '천재',
  },
  occupations: {
    siteForeman: '현장 반장',
    carpenter: '목수',
    shipWelder: '선박 용접공',
    facilityRepairer: '시설 보수공',
    mechanic: '기계 수리공',
    precisionTechnician: '정밀 기술자',
    gearModder: '장비 개조가',
    ironworksMaster: '철공소 장인',
    ecologySurveyor: '생태 조사원',
    fieldResearcher: '현장 연구원',
    geologist: '지질학자',
    soilAnalyst: '토양 분석가',
    fieldMedic: '야전 의무병',
    rescuer: '구조 대원',
    countryDoctor: '시골 의사',
    erNurse: '응급 간호사',
    hunter: '사냥꾼',
    forestRanger: '산림 순찰대',
    poachingWarden: '밀렵 감시원',
    campKeeper: '캠프 관리인',
    headChef: '식당 주방장',
    cafeteriaCook: '급식 조리사',
    baker: '제빵사',
    lodgeKeeper: '산장 관리인',
    farmhand: '농장 일꾼',
    lumberjack: '벌목꾼',
    greenhouseKeeper: '온실 관리원',
    orchardKeeper: '과수원지기',
    autodidact: '독학자',
    unknownApprentice: '무명 도제',
    wanderingTrainee: '유랑 견습생',
    frontierMigrant: '변방 이주민',
  },
  colonyHub: {
    occupation: '직업',
    age: '나이',
    unknown: '—',
    skills: '스킬',
    max: 'MAX',
    flawPending: '단점 예고',
    flawTip: '특성이 도입되면 공개돼요',
    locked: '아직 없는 작업이에요',
    priorityOff: '—',
    now: '지금',
    total: '총량',
    storage: '창고',
    ground: '바닥',
    freshness: '신선도',
  },
  researchNodes: {
    electricCooking: '전기 조리',
    woodFiredPower: '목재 화력 발전',
    oldWorldRelay: '구시대 중계기',
    climateControl: '기초 공조',
    componentCrafting: '부품 가공',
    solarPower: '태양광 발전',
    windPower: '풍력 발전',
    baseDefense: '기지 방어',
    warningRadar: '경보 레이더',
    t2LightArms: '2티어 경화기',
    t2BasicArmor: '2티어 기초 방호',
    medicineRefining: '의약 정제',
  },
  researchGroups: {
    intro: '입문',
    power: '전력',
    week3Prep: '3주차 대비',
  },
  researchStatuses: {
    completed: { label: '완료', tip: '이미 마친 연구예요' },
    active: { label: '진행중', tip: '지금 연구하고 있어요 — 중단은 위쪽 버튼' },
    available: { label: '연구가능', tip: '눌러서 이 연구를 시작해요' },
    prerequisitesMissing: { label: '선행미달', tip: '먼저 선행 연구를 마쳐야 해요' },
    lockedByMilestone: { label: '4주차', tip: '4주차에 열리는 연구예요' },
  },
  researchUnlocks: {
    partsMachining: '부품 가공대',
    windTurbine: '풍력 터빈',
    barbedWire: '철조망',
    reinforcedBarricade: '보강 바리케이드',
    warningRadar: '경보 레이더',
    standardCarbine: '표준 카빈',
    huntingRifle: '사냥 소총',
    thermalPack: '보온 팩',
    lightBodyArmor: '경량 방탄복',
    helmet: '헬멧',
    sterileTile: '멸균 타일',
    medicine: '구급킷',
    hemostaticPack: '지혈 팩',
  },
  researchTab: {
    chooseResearch: '연구를 골라 주세요',
    stop: '중단',
    noBench: '연구대 없음',
    noResearcher: '연구 담당 없음',
    switchKeepsProgress: '바꿔도 연구마다 진행도가 남아요',
    unlocks: '해금',
    weekPlanned: '{week}주차 예정',
    prerequisites: '선행 연구',
    needsResearch: '{node} 연구 필요',
  },
  productionTab: {
    noFacility: '생산 설비가 없어요',
    targets: '조리 목표',
    targetsHint: '재고와 조리 중인 수가 목표보다 적으면 위에서부터 요리해요',
    stockTarget: '{stock} / {target}',
    cooking: '조리 중',
    kitchenOnly: '전용 주방 화로에서만',
  },
};
