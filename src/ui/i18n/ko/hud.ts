import type { Catalog } from '../types';

/**
 * Korean HUD, navigation, system, save, debug, template, and app texts (ARCH-17).
 */
export const KO_HUD: Pick<
  Catalog,
  | 'tools'
  | 'modes'
  | 'hudButtons'
  | 'zoomPresets'
  | 'resources'
  | 'status'
  | 'roster'
  | 'hub'
  | 'facilityCategories'
  | 'lenses'
  | 'templates'
  | 'debug'
  | 'save'
  | 'settings'
  | 'saveErrors'
  | 'app'
> = {
  tools: {
    rampart: { label: '방벽', tip: '드래그해서 2칸 두께 나무 방벽을 둘러요 · 바깥 줄이 사격 자리예요' },
    gate: { label: '성문', tip: '방벽에 2×2 성문을 놓아요 · 정착민만 드나들어요' },
    fortUpgrade: { label: '보강', tip: '다 지은 방벽·성문에 다음 재료를 덧대요 (나무 → 석재 → 강철)' },
    wall: { label: '벽', tip: '드래그해서 벽 테두리를 그려요' },
    riceField: { label: '벼밭', tip: '흙·풀 위에 드래그하면 바로 밭이 생겨요 · 탭해서 고구마로 바꿔요' },
    sweetPotatoField: { label: '고구마밭', tip: '흙·풀 위에 드래그하면 바로 밭이 생겨요 · 탭해서 벼로 바꿔요' },
    storageRack: { label: '창고 랙', tip: '자재·보존식을 해치보다 먼저 모아요' },
    freezerRack: { label: '냉동 랙', tip: '전기로 식재료·조리식을 상하지 않게 지켜요' },
    mushroomRack: { label: '버섯 랙', tip: '전기로 버섯을 길러요 · 탭해서 끌 수 있어요' },
    door: { label: '문', tip: '벽 사이에 문을 놓아요' },
    floor: { label: '바닥', tip: '드래그해서 바닥을 깔아요' },
    roof: { label: '지붕', tip: '드래그해서 지붕을 덮어요' },
    wire: { label: '전선', tip: '전력망을 잇는 전선을 깔아요' },
    mine: { label: '채굴', tip: '바위를 지정해 돌을 캐내요' },
    chop: { label: '벌목', tip: '나무를 지정해 목재를 얻어요' },
    deconstruct: { label: '해체', tip: '폐허를 분해해 자원을 얻어요' },
    demolish: { label: '철거', tip: '지은 구조물을 허물어요' },
    forage: { label: '채집', tip: '산딸기 덤불에서 열매를 따요 (3일 뒤 다시 열려요)' },
    cancel: { label: '취소', tip: '청사진과 지정을 지워요' },
  },
  modes: {
    select: { label: '보기', tip: '대상을 눌러 고르고 끌어서 둘러봐요' },
    build: { label: '건설', tip: '벽과 문 같은 구조물을 지어요' },
    designate: { label: '명령', tip: '채굴·벌목·해체·철거를 지시해요' },
  },
  hudButtons: {
    modeBuild: { label: '건설', tip: '건설 도구 모음을 열어요' },
    modeDesignate: { label: '명령', tip: '명령 도구 모음을 열어요' },
    baseReturn: { label: '복귀', tip: '기지 중심으로 돌아가요' },
    pause: { label: '정지', tip: '시간을 멈추거나 다시 흘려요' },
    speed: { label: '배속', tip: '1·3·6·12배를 차례로 바꿔요' },
    lens: { label: '렌즈', tip: '줌 단계를 골라요' },
    hub: { label: '관리', tip: '관리 메뉴를 열어요 (시간이 멈춰요)' },
    undo: { label: '되돌림', tip: '마지막 청사진을 되돌려요' },
    confirm: { label: '확정', tip: '고른 칸을 확정해요' },
    clear: { label: '비우기', tip: '고른 칸을 비워요' },
    statusTemp: { label: '기온', tip: '날씨와 기온 · 누르면 보호 구역 표시' },
    statusPower: { label: '전력', tip: '전력 사용/총 — 누르면 전력 렌즈' },
    lensPower: { label: '전력', tip: '전력망 렌즈: 발전·소비·차단' },
    lensTemp: { label: '온도', tip: '공조 보호 구역과 비보호 실내' },
    facility: { label: '설비', tip: '설비 카탈로그를 열어요' },
    rotate: { label: '회전', tip: '배치할 설비를 돌려요 (90°)' },
    statusFood: { label: '식량', tip: '남은 식량으로 버틸 날 수 — 누르면 허브 물자 › 재고' },
    placeClear: { label: '비우기', tip: '배치 그림을 치워요' },
    lineSelect: { label: '줄 선택', tip: '마지막에 누른 칸이 있는 일직선 줄을 골라요 · 한 번 더 누르면 방향 전환' },
    lineRemove: { label: '제거', tip: '고른 줄의 선택·청사진을 지우고 지어진 것은 철거를 지시해요' },
    fortTools: { label: '방어', tip: '방벽·성문·보강 도구를 열어요' },
    outward: { label: '바깥', tip: '방벽의 바깥(톱니) 방향: 자동 → 북 → 동 → 남 → 서 · 닫힌 고리면 자동이 바깥을 골라요' },
  },
  zoomPresets: {
    tactical: { label: '전술', tip: '방어선과 적 사수까지 가까이 봐요' },
    base: { label: '기지', tip: '기지와 정문 앞을 한눈에 봐요' },
    strategic: { label: '전략', tip: '맵 전체를 넓게 내려다봐요' },
  },
  resources: {
    wood: { label: '목재', tip: '나무에서 얻어 건축에 써요' },
    stone: { label: '석재', tip: '바위에서 얻어 건축에 써요' },
    steel: { label: '강철', tip: '광맥에서 얻어 건축에 써요' },
    parts: { label: '부품', tip: '폐허에서 얻어 건축에 써요' },
    textile: { label: '직물', tip: '폐허와 비상 키트에서 얻어 토낭에 써요' },
  },
  status: {
    dayTime: { label: '일시', tip: '정착 일차와 오늘의 시각이에요' },
    outdoorTemp: { label: '기온', tip: '실외 기온과 날씨' },
    indoorTemp: { label: '실내', tip: '실내 공조 보호 구역' },
    power: { label: '전력', tip: '전력 사용 / 총 발전' },
    food: { label: '식량', tip: '남은 식량으로 버틸 날 수' },
  },
  roster: { label: '정착민', tip: '탭 선택 · 두 번 탭 따라가기' },
  hub: {
    tabs: {
      colonists: { label: '정착민', tip: '정착민의 개인 정보 · 작업 · 정책' },
      research: { label: '연구', tip: '연구를 고르고 진행도를 봐요' },
      production: { label: '생산', tip: '생산 설비의 지시를 한곳에서 관리해요' },
      stock: { label: '물자', tip: '창고와 바닥의 물자를 한눈에 봐요' },
      system: { label: '시스템', tip: '저장과 개발 도구를 모아뒀어요' },
    },
    colonistsPages: {
      personal: { label: '개인', tip: '직업 · 나이 · 욕구 · 스킬을 봐요' },
      work: { label: '작업', tip: '칸을 눌러 작업 우선순위를 바꿔요' },
      schedule: { label: '정책', tip: '식량과 활동을 개인별 또는 전체로 정해요' },
    },
    stockPages: {
      inventory: { label: '재고', tip: '품목별 총량과 신선도' },
    },
    researchPages: {
      researchTree: { label: '연구', tip: '연구 목록과 해금 안내' },
    },
    productionPages: {
      productionBills: { label: '지시', tip: '조리 지시의 순서 · 모드 · 목표' },
    },
    systemPages: {
      save: { label: '저장', tip: '슬롯에 저장하고 불러와요' },
      settings: { label: '설정', tip: '효과음 등 이 기기의 설정' },
      developer: { label: '개발자', tip: '테스트 도구를 모아뒀어요' },
    },
  },
  facilityCategories: {
    power: { label: '전력', tip: '발전기·배터리·배전반' },
    livingTemp: { label: '생활', tip: '생활·온도 설비' },
    production: { label: '생산', tip: '생산·저장 설비' },
    defense: { label: '방어', tip: '경보·방어 설비' },
    special: { label: '특수', tip: '특수·엔딩 설비' },
  },
  lenses: {
    power: { label: '전력', tip: '전력망 렌즈' },
    temp: { label: '온도', tip: '온도 렌즈' },
  },
  templates: {
    speedTip: '현재 {current}× · 누르면 {next}×',
    colonistName: '정착민 {n}',
    powerTip: '사용 {used}/총 {total} · 저장 {stored}/{capacity} · 쉘터 {hours}시간',
    tempTip: '실외 {outdoor}°C · 흰 테두리는 보호 구역',
    tileCount: '{n}칸',
    celsius: '{t}°C',
    dayClock: 'Day {day} · {clock}',
  },
  debug: {
    seed: '시드',
    currentSeed: '현재 시드',
    newMap: '새 맵 생성',
    randomMap: '무작위 새 맵',
    timeSkip: '시간 건너뛰기',
    addResource: '자원 추가',
    damage: '부상 테스트',
    colonist: '정착민',
    damageAmount: '피해량',
    physicalDamage: '물리',
    thermalDamage: '열',
    fps: '초당 프레임',
    tick: '틱',
    reservations: '예약',
    rooms: '방',
    indoorRooms: '실내 방',
    hourUnit: '시간',
    dayUnit: '일',
    completeResearch: '연구 완료',
  },
  save: {
    autoSlot: '자동',
    manualSlot: '수동',
    empty: '비어 있음',
    corrupt: '손상됨',
    save: '저장',
    load: '불러오기',
    remove: '삭제',
    exportJson: 'JSON 내보내기',
    importFile: '파일 가져오기',
    importText: '텍스트 붙여넣기',
    importApply: '가져오기',
    saved: '저장했어요',
    loaded: '불러왔어요',
    persistHint: '홈 화면에 추가하면 저장이 더 오래 보존돼요',
    newGame: '새 게임',
    newGameHint: '정착민을 고르는 동안 지금 게임은 그대로예요',
    // PR-S S2 WLD-98 (wording fixed in docs/spec/world.md)
    versionDialogTitle: '새 버전 — 새 게임',
    versionDialogBody: '저장한 게임이 예전 버전이라 열 수 없어요. 새 게임을 시작할게요.',
    versionDialogNewGame: '새 게임 시작',
    versionDialogCancel: '취소',
  },
  settings: {
    sound: '효과음',
    soundOn: '켜짐',
    soundOff: '꺼짐',
    soundHint: '전투 효과음을 켜고 꺼요 · 이 기기에 기억돼요',
  },
  saveErrors: {
    invalidSave: '깨진 저장 파일이에요',
    legacySaveReset: '예전 버전 저장 파일이에요',
    slotEmpty: '빈 슬롯이에요',
    storageUnavailable: '저장소를 쓸 수 없어요',
  },
  app: {
    title: 'Pocket Rim',
    rotateDevice: '가로로 돌려주세요',
    close: '닫기',
  },
};
