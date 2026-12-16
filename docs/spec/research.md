# `RES` — 기초 연구 · 관리 허브 연구/생산 탭 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `RES` ([`README.md`](README.md) §3 등록 — "자원·건설·제작·연구" 중 **연구**와 허브 **생산** 탭을 이 문서에서 다룬다. 자원·제작 세부는 해당 주차에 이 문서를 확장한다) |
| 상태 | **2단계 구현 (2026-12-06)** — 연구 도메인(`src/sim/research`)·월드 연동(`researchWorld.ts`·연구 작업·`researchLocked` 가드)·허브 `[연구]`/`[생산]` 탭·카탈로그 잠금·작업 그리드 `연구` 열 구현, §7 수용 테스트 통과(엣지 3건은 간접 커버 표기) / **`1B` 보정 (2026-12-05)** — 1A 검수 반영: `OQ-127` 확정(`RES-41` 지시 명령 2종), `RES-22` 조명 판정 개정(같은 공간 + 유클리드 반경 `light.radius [T 5]` — "같은 방이면 크기 무관 밝음" 폐기, 디렉터 확정) / **초안 (2주차 W2-4 `1A`, 2026-12-05)** — 디렉터 W2-4 확정 사양(연구 12노드 RP·속도 공식·명령 앞단 해금 가드·허브 마감)을 GDD §3-6 연구 트리·현행 코드(`src/data/buildConfig.ts`·`src/sim/world/`·`src/ui/`)와 대조해 정식 명세로 옮겼다. GDD에 없는 세부는 `해석(W2-4 1A)`로 표시했다. 계약·설정·테스트는 `1B`, 구현은 2단계 |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 3-6(연구 시스템 코어·0티어·1막 기초 연구 트리), Block 3-3(트랙 3 연구 · 작업대 지시), Block 2-1(연구 스킬), Block 2-5(작업 11종 — 연구 = 무한 반복 작업 후순위), Block 5-10(관리 메뉴 `정착민 · 연구 · 생산 · 물자`) |
| 코드 | 신규 `src/sim/research/` (계약 `types.ts`, 테스트 `research.test.ts` — 노드 상태·선택 검증·속도 공식·진척/완료 순수 함수), 설정 신규 `src/data/researchConfig.ts` + `src/data/workConfig.ts`(`research` 작업 연결), 월드 연동 `src/sim/world/`(`commandMap.ts` 배치 앞단 가드 · `commandOps.ts` 연구 명령 · `jobCandidates.ts` 연구 작업 후보 · `actionWorkLabor.ts` 연구 진척 · 신규 `researchWorld.ts` 조명/위생/온도 판정 · `saveCodec.ts`·`saveMigrations.ts` Save v9), UI `src/ui/colonyHub.ts`·`src/ui/types/hub.ts`·`src/ui/hub/`·`src/ui/i18n/{types,ko}/` |
| 관련 미결 질문 | 결정 완료: [`OQ-112`](OPEN_QUESTIONS.md#oq-112)(12노드 구성), [`OQ-125`](OPEN_QUESTIONS.md#oq-125)(풍력 4주차 잠금 · 축전기 = 태양광 동반 해금), [`OQ-123`](OPEN_QUESTIONS.md#oq-123)(바닥재 위생 — 불결 판정 재사용), [`OQ-105`](OPEN_QUESTIONS.md#oq-105)(작업 속도 13칸), **[`OQ-127`](OPEN_QUESTIONS.md#oq-127)(생산 탭 지시 명령 `setBillMode`·`moveBill` 추가 — `RES-41`, W2-4 `1B` 디렉터 확정)** / 새 미결 없음 |

---

## 1. 범위

- **포함 (`W2-4`):**
  - 기초 연구 12노드 레지스트리(비용·선행·마일스톤 잠금·표시용 후속 해금, `RES-01`~`05`), 연구 상태(완료 목록·노드별 누적 RP·활성 연구)와 노드 상태 판정(`RES-10`·`11`).
  - 활성 연구 선택·전환·해제 명령 `setActiveResearch`와 디버그 즉시 완료 `debugCompleteResearch`(`RES-12`·`13`).
  - 설비 해금 판정(`RES-14`)과 **월드 명령 앞단** 배치 가드 `researchLocked`(`WLD-115`, `ARCH-01` — `src/sim/map`은 연구를 모른다).
  - 연구 속도 공식 `RP/h = 12.5 × 작업 속도 × 불결 × 어둠 × 온도이탈`과 세 판정(`RES-20`~`23`), 진척 적립·완료(`RES-24`), 연구 스킬 XP(`RES-25`, `AI-33` 확장).
  - 연구 작업 후보·진척·세션 종료(월드 `WLD-114`), 작업 그리드 `연구` 열 활성화(`RES-31`).
  - 관리 허브 `P1a-05` 마감: `[연구]` 탭(`RES-30`), `[생산]` 탭(`RES-40`·`41`), 건설 카탈로그 잠금 표시(`RES-32`).
  - 세이브 v9의 `research` 필드([`world.md`](world.md) `WLD-89`).
- **제외:**
  - 3주차 대비 5노드(`baseDefense`·`warningRadar`·`t2LightArms`·`t2BasicArmor`·`medicineRefining`)와 `basicCrafting`·`componentCrafting`이 **해금하는 설비·제작품 자체**(기초 제작대·전투 사물함·방호벽·레이더·카빈·방어구·정제설비 등 — 3주차 `CMB`·제작 PR). `W2-4`는 노드를 연구·완료할 수만 있고, 해금 목록은 **표시 전용 키**로만 보여 준다(`RES-05`).
  - 풍력 발전 노드의 연구·풍력 터빈·"태양광 **또는** 풍력 먼저 연구한 쪽이 축전기 해금" OR 규칙(4주차 — `OQ-125`, `RES-03`).
  - 1막 기초 트리 나머지 5노드(화학연료 정제·화학연료 발전·철갑탄·T3 중량 무장·의수/의족 제작), 1막 관문(통신 중계기), 2막 첨단 연구 모듈·첨단 트리(4주차 이후 — `OQ-112`).
  - 방 청결 가속(GDD "+10~15%")·첨단 연구 모듈 가속(GDD "+40~50%")·몰입(Flow) "초집중" 연구 속도 +25%(4주차 — [`mood.md`](mood.md) `MOOD-30`).
  - 연구 완료 토스트·연대기 카드(기록장 마일스톤 `WLD-19`로만 남긴다, 연대기는 `P1c-02`).
- **경계 입력/출력:**
  - `src/sim/research`: 입력 = `ResearchState` + 노드 ID + 설정 / 속도 판정 입력(작업 속도·불결·어둠·온도이탈 불리언) / 추가 RP. 출력 = 노드 상태 코드, 선택 거부 사유, RP/h, 새 `ResearchState` + 완료된 노드 ID.
  - 월드(`src/sim/world`)가 하는 것: 작업 속도(`WLD-46`), 불결(`FOOD-35` 재사용), 어둠·온도이탈 판정(`researchWorld.ts`), 연구 작업 상태 전이·예약·XP, 설비 배치 가드, 이벤트 발행.

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/research/*`는 **자기 모듈(`./…`)만** import한다 — `../world`·`../map`·`../power`·`../food`·`../temp`를 import하지 않는다(필요한 판정은 월드가 불리언으로 넘긴다). 역으로 **`src/sim/map/*`는 `../research`를 절대 import하지 않는다** — 설비의 `requiredResearch`는 `MAP-50` 레지스트리 메타데이터(`string \| null`)로만 남고, 잠금 검사는 `src/sim/world/commandMap.ts` 앞단에서 한다(`WLD-115`, [`map.md`](map.md) `MAP-53` W2-4 주석). `1B`에서 `src/arch.test.ts`에 규칙 2개를 추가한다: ① `src/sim/research`는 `./x`만 import ② `src/sim/map`은 `research` 경로를 import하지 않는다 |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 속도 공식은 `{ workSpeed, dirty, dark, temperatureOutOfRange }` 4필드만 받는다. 노드 판정은 `ResearchState`만 받는다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 입력 불변, 같은 값이면 같은 객체. RP·속도 배율·세션 길이는 `researchConfig` 주입 |
| [`ARCH-04`](../ARCHITECTURE.md) 시간 | 연구 진척 = `work` 단계 틱마다 `RP/h ÷ ticksPerGameHour`(375) — 매시 버킷이 아니라 작업 틱 단위(조리·건설과 같음) |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | ① 명령(`setActiveResearch`·`debugCompleteResearch`·`placeBuilding` 가드) → ③ 연구 작업 할당(`WLD-114`) → ④ 연구 진척·완료(`RES-24`) → ⑥ 이벤트 |
| [`ARCH-08`](../ARCHITECTURE.md) 예약 잠금표 | 연구대 1대에 1명: `bench:<buildingId>` 예약(`WLD-40` 확장). 활성 연구 해제·완료·연구대 철거 시 `cancelJob`으로 즉시 해제 |
| [`ARCH-11`](../ARCHITECTURE.md) 파생 | 노드 상태·해금 설비 목록·RP/h는 파생(저장 금지). 저장은 완료 목록·누적 RP·활성 ID뿐 |
| [`ARCH-12`](../ARCHITECTURE.md) 명령·이벤트 | `setActiveResearch`·`debugCompleteResearch` 평면 JSON 명령, `researchCompleted` 이벤트, 거부는 `commandRejected`(사유 키) / `buildingRejected`(`researchLocked`) |
| [`ARCH-13`](../ARCHITECTURE.md) 세이브 | 세이브 v1(`WLD-160`): `research` 평면 JSON. 옛 세이브는 변환하지 않는다(`WLD-161` — ~~`fillSaveDefaults`(`WLD-84`)~~ 개편 R0로 삭제) |
| [`ARCH-15`](../ARCHITECTURE.md) 모바일 UI | 허브 탭 라벨 `연구`·`생산`(4자 이하), 행·버튼 44px 터치 판정, 상태는 배지·아이콘·숫자 |
| [`ARCH-17`](../ARCHITECTURE.md) 문자열 분리 | 시뮬레이션은 노드 **ID**·상태 **코드**·후속 해금 **키**만, 한글 이름·설명은 `src/ui/i18n/ko/hub.ts` |
| [`ARCH-18`](../ARCHITECTURE.md) 데이터 주도 | 노드 표(비용·선행·잠금·후속 키)·속도 배율·연구대 종류·조명 설비 종류는 `researchConfig`, 해금 설비는 `buildConfig.buildings.<id>.requiredResearch` **한 곳**에서만 읽는다(`RES-04`) |

## 3. 최소 상태 계약

> 정식 정의는 `1B`의 `src/sim/research/types.ts`·`src/sim/world/types/`다. 여기에는 게임 의미와 단위만 적는다.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `ResearchNodeId` | 12종: `electricCooking` · `woodFiredPower` · `basicCrafting` · `climateControl` · `componentCrafting` · `solarPower` · `windPower` · `baseDefense` · `warningRadar` · `t2LightArms` · `t2BasicArmor` · `medicineRefining` (`RESEARCH_NODE_IDS`, 이 순서가 표시·순회 순서) | 12종 | — |
| `ResearchNodeStatus` | `'completed' \| 'active' \| 'available' \| 'prerequisitesMissing' \| 'lockedByMilestone'` (완료 · 진행중 · 연구가능 · 선행미달 · 4주차잠금) | 5종 | 파생 |
| `ResearchState.completed` | 완료한 노드 ID 목록 — **완료한 순서대로** 덧붙인다(중복 없음) | `ResearchNodeId[]` | 저장 (v9~) |
| `ResearchState.progressById` | 노드별 누적 RP. **희소**: 한 번도 진척이 없거나 완료된 노드는 항목 없음(= 0). 전환해도 유지 | `Record<ResearchNodeId, number>`, `0 ≤ RP < cost` | 저장 (v9~) |
| `ResearchState.activeId` | 현재 활성 연구, 없으면 `null` | `ResearchNodeId \| null` | 저장 (v9~) |
| `WorldState.research` | 위 `ResearchState` 1개(기지 공용) | — | 저장 (v9~) |
| `ResearchJob` | `{ kind: 'research', reservedKey: 'bench:<id>', benchId, stage: 'travel' \| 'work', sessionTicks }` — `sessionTicks` = 이번 세션에 `work` 단계로 진행한 틱 수(`WLD-114`) | 틱 | 저장 (v9~) |
| `ResearchRateInput` | `{ workSpeed, dirty, dark, temperatureOutOfRange }` | 배·불리언 | 파생 (월드가 매 작업 틱 구성) |

## 4. 규칙

### 4-1. 노드 레지스트리 (`RES-01`~`05`)

- **`RES-01` 기초 연구 12노드 · 비용** — `researchConfig.nodes.<id>.cost` `[F]` RP:

  | 순서 | 노드 ID | 한글 이름(`ko`) | 그룹 | 비용 | GDD 대조 |
  |---|---|---|---|---|---|
  | 1 | `electricCooking` | 전기 조리 | 입문 | **60** | 입문 ② 60 — 일치 |
  | 2 | `woodFiredPower` | 목재 화력 발전 | 입문 | **70** | 입문 ① 70 — 일치 |
  | 3 | `basicCrafting` | 기초 제작 | 입문 | **70** | 입문 ④ 70 — 일치 |
  | 4 | `climateControl` | 냉·난방 공조 | 입문 | **80** | 입문 ③ 80 — 일치 |
  | 5 | `componentCrafting` | 부품 제작 | 입문 | **100** | 입문 ⑤ 100 — 일치 |
  | 6 | `solarPower` | 태양광 발전 | 전력 | **150** | 전력 분기 150 — 일치 |
  | 7 | `windPower` | 풍력 발전 | 전력 | **150** (4주차 잠금) | 전력 분기 150 — 일치 |
  | 8 | `baseDefense` | 기지 방어 | 3주차 대비 | **140** | 방어 분기 140 — 일치 |
  | 9 | `warningRadar` | 경보 레이더 | 3주차 대비 | **180** | 방어 분기 180 — 일치 |
  | 10 | `t2LightArms` | T2 경량 무장 | 3주차 대비 | **180** | 무장 분기 **200** → 디렉터 W2-4 확정 **180** (방어구 분리 `OQ-112`) |
  | 11 | `t2BasicArmor` | T2 기초 방어구 | 3주차 대비 | **160** | GDD 노드 없음 — `OQ-112`에서 T2 경량 무장의 "경량 방어구/헬멧"을 분리, 비용은 디렉터 W2-4 확정 |
  | 12 | `medicineRefining` | 의약품 정제 | 3주차 대비 | **180** | 의료 분기 180 — 일치 |

  - 그룹(`researchConfig.nodes.<id>.group`: `intro` · `power` · `week3Prep`)은 허브 표시 묶음이다(`OQ-112` "입문 5 + 태양광/풍력 2 + 3주차 대비 5").
  - 합계: 12노드 1,520 RP, 2주차에 연구 가능한 11노드 1,370 RP(5레벨 연구원 1명·보정 없음 = 109.6 게임시간).
  - 출처: 디렉터 W2-4 확정(비용 `[F]`), `GDD §3-6-2`(노드·그룹), `OQ-112` · 상태: 구현 (W2-4 2단계)
- **`RES-02` 선행 그래프** — `researchConfig.nodes.<id>.prerequisites`(전부 완료해야 선택 가능, `AND`). 순환 없음(설정 테스트로 고정).

  | 노드 | 선행 | 근거 |
  |---|---|---|
  | `electricCooking` · `woodFiredPower` · `basicCrafting` · `climateControl` | 없음 | `GDD §3-6-2` 입문 ①~④ |
  | `componentCrafting` | `basicCrafting` | `GDD` 입문 ⑤ |
  | `solarPower` · `windPower` | `woodFiredPower` | `GDD` 전력 분기 |
  | `baseDefense` | `basicCrafting` | `GDD` 방어 분기 |
  | `warningRadar` · `t2LightArms` · `medicineRefining` | `componentCrafting` | `GDD` 방어·무장·의료 분기 |
  | `t2BasicArmor` | `componentCrafting` | `해석(W2-4 1A)` — 분리 원본인 T2 경량 무장과 같은 선행 |

  - 출처: `GDD §3-6-2`, `해석(W2-4 1A)`(`t2BasicArmor` 선행) · 상태: 구현 (W2-4 2단계)
- **`RES-03` 마일스톤 잠금 (풍력)** — `researchConfig.nodes.windPower.milestoneLocked` `[F true]`. 잠긴 노드는 목록에 보이지만 상태가 `lockedByMilestone`이고 선택·완료할 수 없다(`RES-12`·`13`). 4주차 PR이 `false`로 바꾸고 풍력 터빈·축전기 OR 해금을 함께 넣는다(현재 `buildConfig.buildings.battery.requiredResearch = 'solarPower'` 단일 값 — OR 규칙은 그때 `MAP-50` 계약을 확장).
  - 출처: `OQ-125`(2026-12-02), 디렉터 W2-4 확정 · 상태: 구현 (W2-4 2단계)
- **`RES-04` 0티어와 해금 설비 (단일 원천)** — 설비의 해금 노드는 **`buildConfig.buildings.<kind>.requiredResearch`에서만** 읽는다(`researchConfig`에 설비 목록을 중복 기록하지 않는다). 노드의 "해금 설비" = `BUILDING_KINDS` 순으로 `requiredResearch === 노드 ID`인 종류(파생). 현행 값(유지): 0티어(`null`) = `powerPanel` · `researchBench` · `lamp` · `bed` · `table` / `woodFiredPower` → `woodGenerator` / `solarPower` → `solarPanel`·`battery` / `climateControl` → `cooler`·`heater`·`vent` / `electricCooking` → `electricStove`. 구조물(벽·문·바닥·지붕·전선)은 전부 0티어(`GDD §3-6-2`). **데이터 불변식**(설정 테스트): `null`이 아닌 모든 `requiredResearch`는 `RESEARCH_NODE_IDS`에 있다.
  - 출처: `GDD §3-6-2`(0티어 목록), `OQ-125`(축전기), 디렉터 W2-4 지시(0티어 5종 유지), `ARCH-18` · 상태: 데이터 구현(W2-0) / 판정 미구현
- **`RES-05` 표시 전용 후속 해금 키** — 아직 레지스트리에 없는 해금 대상(3주차 설비·장비 등)은 `researchConfig.nodes.<id>.upcomingUnlockKeys`(i18n 키 배열)로만 둔다. 시뮬레이션은 읽지 않고 허브만 "3주차 예정"으로 보여 준다(`RES-30`). 해당 콘텐츠를 넣는 PR이 그 키를 지우고 `requiredResearch`를 단다.

  | 노드 | `upcomingUnlockKeys` (표시 문구 근거 `GDD §3-6-2`) |
  |---|---|
  | `basicCrafting` | 기초 제작대 · 전투 사물함 · 작업복(T1) · 호신용 권총(T1) · 일반탄 · 공구 · 장비 수리 |
  | `componentCrafting` | 부품 가공(기초 제작대) |
  | `windPower` | 풍력 터빈 · 축전기(공통 해금) — 4주차 |
  | `baseDefense` | 철조망 · 강화 방호벽 · ~~사격 단상/거치대~~ (`PR-S` S2: 사격 단상 삭제 — [`map.md`](map.md) `MAP-56`, 표시 키 `firingPlatform` 제거) |
  | `warningRadar` | 경보 레이더 |
  | `t2LightArms` | 표준 카빈 · 수렵용 소총 · 온도팩 |
  | `t2BasicArmor` | 경량 방어구(방탄복) · 헬멧 |
  | `medicineRefining` | 정제설비 · 의약품 · 지혈팩 · 무균 타일 |
  | 그 외 | 없음 (`[]`) |

  - 출처: `GDD §3-6-2`, `해석(W2-4 1A)`(키 배열·표시 전용) · 상태: 구현 (W2-4 2단계)

### 4-2. 연구 상태 · 명령 (`RES-10`~`14`)

- **`RES-10` 초기 상태** — `createResearchState()` = `{ completed: [], progressById: {}, activeId: null }`(완료 0개로 시작). 월드 생성(`WLD-20`)과 v8 → v9 마이그레이션(`WLD-89`)에서 쓴다.
  - 출처: 디렉터 W2-4 확정 · 상태: 구현 (W2-4 2단계)
- **`RES-11` 노드 상태 판정** — `getResearchNodeStatus(state, id, config)`(첫 일치): `completed`에 있음 → `completed` / `activeId === id` → `active` / `milestoneLocked` → `lockedByMilestone` / 선행 중 하나라도 미완료 → `prerequisitesMissing` / 그 외 → `available`. 진척 RP는 상태와 무관하게 `progressById[id] ?? 0`(완료 노드는 `cost`로 표시).
  - 출처: 디렉터 W2-4 지시(5상태), `해석(W2-4 1A)`(판정 순서) · 상태: 구현 (W2-4 2단계)
- **`RES-12` 활성 연구 선택·전환·해제 (`setActiveResearch`)** — `{ type: 'setActiveResearch', nodeId: ResearchNodeId | null }`.
  - `nodeId = null`: 활성 연구 해제. 진행 중인 모든 연구 작업을 `cancelJob`(`WLD-51`)한다. 이미 `null`이면 같은 월드 객체.
  - `nodeId ≠ null` 거부 순서(`commandRejected` 사유 키): `unknownResearch`(`RESEARCH_NODE_IDS`에 없음) → `alreadyResearched`(완료) → `lockedByMilestone` → `prerequisitesMissing`. 통과하면 `activeId = nodeId`. 이미 그 노드면 같은 월드 객체.
  - **전환해도 RP는 노드별로 유지된다**(`progressById` 불변). 진행 중인 연구 작업은 취소하지 않고, 다음 진척 틱부터 새 활성 노드에 적립한다(작업은 노드를 저장하지 않는다).
  - 출처: 디렉터 W2-4 확정(전환 시 RP 유지), `해석(W2-4 1A)`(거부 순서 · 해제 시 작업 취소 · 전환 시 작업 유지) · 상태: 구현 (W2-4 2단계)
- **`RES-13` 디버그 즉시 완료 (`debugCompleteResearch`)** — `{ type: 'debugCompleteResearch', nodeId }`. 거부 순서는 `RES-12`와 같다(`unknownResearch` → `alreadyResearched` → `lockedByMilestone` → `prerequisitesMissing`). 통과하면 `RES-24` 완료 처리와 같은 결과(완료 목록 끝에 추가 · 진척 항목 삭제 · 그 노드가 활성이었으면 해제 + 연구 작업 취소 · `researchCompleted` 이벤트). 개발자 패널(`≡ › 시스템 › 개발자`)과 브라우저 감사 전용(`GDD §6-4` 디버그 패널).
  - 출처: `GDD §6-4`(디버그 패널), `해석(W2-4 1A)`(명령 신설 · 같은 검증) · 상태: 구현 (W2-4 2단계)
- **`RES-14` 설비 해금 판정** — `isBuildingUnlocked(state, requiredResearch: string | null)` = `requiredResearch === null` OR `state.completed`에 그 ID가 있음. 월드 명령 앞단(`WLD-115`)과 UI 카탈로그(`RES-32`)가 같은 함수를 쓴다. **기존 청사진·완공 설비는 소급 잠금하지 않는다**(구 세이브의 잠긴 종류 설비·청사진은 그대로 짓고 쓴다 — 새 배치만 막는다).
  - 출처: 디렉터 W2-4 지시(`researchLocked` 가드), `해석(W2-4 1A)`(소급 없음) · 상태: 구현 (W2-4 2단계)

### 4-3. 연구 속도 · 진척 (`RES-20`~`25`)

- **`RES-20` 연구 속도 공식** — 연구 작업 `work` 단계 1틱마다:

  ```
  RP/h  = baseRpPerHour [F 12.5] × workSpeed
          × (dirty ? dirtyMultiplier [F 0.85] : 1)
          × (dark ? darkMultiplier [F 0.85] : 1)
          × (temperatureOutOfRange ? temperatureMultiplier [F 0.90] : 1)
  RP/틱 = RP/h ÷ ticksPerGameHour (375)
  ```

  - `workSpeed` = `WLD-46` `getWorkSpeed`의 **연구 스킬**(`SkillId 'research'`) 값 — 13칸 표(`0.20 + 0.16 × 레벨`) × 영양실조 % × 조작 × 의식, 하한 `minWorkSpeed`. 디렉터 지시의 "`intellectual` 스킬"은 현행 7대 스킬의 **`research`(연구)**와 같다(새 스킬 ID를 만들지 않는다).
  - 기준: 5레벨(속도 1.00)·보정 없음 = 12.5 RP/h = 8시간 100 RP(`GDD §3-6-1` "연구 스킬 5 · 조명 100% · 쾌적 온도 · 일반 위생 · 일일 실질 작업 8시간 = 100 RP/일"과 일치).
  - 세 배율은 **곱연산**이며 동시에 적용된다(최악 `0.85 × 0.85 × 0.90 = 0.65025`).
  - 출처: 디렉터 W2-4 확정(`[F]` 공식·배율), `GDD §3-6-1`(기준치), `해석(W2-4 1A)`(`intellectual` = `research` 스킬 · 틱 환산) · 상태: 구현 (W2-4 2단계)
- **`RES-21` 불결 판정 (`dirty`)** — `OQ-123` 바닥재 기반 경량 위생을 **그대로 재사용**한다: 연구대 건물에 `FOOD-35` `getStoveHygiene`(실외 = 점유 타일, 실내 방 = 방의 모든 타일, 바닥 구조물 없는 `dirtyTerrains [F soil]` 칸이 하나라도 있으면 `dirty`)을 적용한 결과가 `dirty`이면 참. 판정 함수는 건물 종류와 무관하게 발자국·방만 읽으므로 새 규칙을 만들지 않는다(`1B`에서 이름만 일반화할지는 계약 판단 — 동작 불변).
  - 출처: 디렉터 W2-4 확정(`OQ-123` 재사용), `FOOD-35` · 상태: 구현 (W2-4 2단계)
- ~~**`RES-22` 어둠 판정 (`dark`)**~~ **[개편 R0로 삭제]** — 연구대 **기준 타일**(anchor, `MAP-51`)이 밝으면 `dark = false`. 밝음(`isTileLit`, 월드 `researchWorld.ts`, 파생):
  1. **동작 중 조명** = 완공 설비 중 종류가 `researchConfig.light.sourceKinds [F ['lamp']]`에 있고 `enabled` AND 고장 아님 AND `powered`(`PWR-05` 슬롯 — 조리대 `WLD-109`의 "전력 공급 AND 고장 아님 AND 활성"과 같은 판정)인 것. 조명은 `1×1` 바닥 스탠드 전등(`lamp`, `buildConfig` 불변 — 벽 조명은 3~4주차 확장 후보).
  2. **반경** = 연구대 기준 타일 `(bx, by)`와 조명 기준 타일 `(lx, ly)` 사이 **유클리드 원형 반경** `dx² + dy² ≤ researchConfig.light.radius² [T 5 (3~8)]`(`dx = lx − bx`, `dy = ly − by`, 경계 포함).
  3. 기준 타일이 **실내 방**(`MAP-40` `indoor`)에 속하면: **같은 방**(`roomIdByTile` 동일 — 벽이 공간을 가른다)에 기준 타일이 있고 반경 안인 동작 중 조명이 1개 이상이면 밝음, 아니면 어둠(지붕 75% 이상 실내는 햇빛이 들지 않는다). **같은 방이라도 반경 밖이면 어둠**(큰 방 한쪽 끝 전등이 반대쪽 연구대를 밝히지 않는다).
  4. 그 외(**실외** = 실내 방이 아닌 칸 — 방 없음 또는 `indoor = false` 방): **낮**(`powerConfig.solarPanels.solarPanel.sunriseHour [T 6] ≤ 달력 시 < sunsetHour [T 18]` — `PWR-13` 태양광 낮 구간을 그대로 재사용, `WLD-16` 시; `1B` 경로 정정)이면 밝음. 밤에는 **실외 칸**(실내 방이 아닌 칸)에 기준 타일이 있고 반경 안인 동작 중 조명이 1개 이상이면 밝음, 아니면 어둠. 실내 방 안의 전등은 실외 연구대를 밝히지 않는다(벽 차단).
  - 조명 설비가 없는 1막 초반 실내 연구는 항상 `× 0.85`다(0티어 `lamp ⚡1`이 해법 — `GDD Block 1` "기본 전등: 작업대·실내 조명용").
  - 어둠은 연구 속도에만 쓴다 — **무드 페널티 0**([`mood.md`](mood.md) `MOOD-16`, `GDD §2-3` "조명 무드 페널티 제외, 작업대 능률로 연동").
  - 출처: 디렉터 W2-4 확정(어둠 0.85 · 무드 0), **디렉터 W2-4 `1B` 확정(같은 공간(벽 차단) + 유클리드 반경 `[T 5 (3~8)]` — 1A의 "같은 방이면 크기 무관 밝음"·실외 체비셰프 1 인접 폐기)**, `GDD Block 1`·`§2-3`, `해석(W2-4 1A)`(낮 구간 재사용 · 기준 타일) · 상태: 구현 (W2-4 2단계)
- **`RES-23` 온도이탈 판정 (`temperatureOutOfRange`)** — 연구대 기준 타일 온도 `T = temperatureAt(map, anchor, roomTemps, outdoorTemperature(tick))`(`TMP-25` — 실내 방이면 방 온도, 아니면 실외 온도)가 `tempConfig.comfort` 쾌적 범위 `[F 10 ~ 30] °C`를 벗어나면(`T < min` 또는 `T > max`, 경계 포함 = 쾌적) 참.
  - 출처: 디렉터 W2-4 확정(`tempConfig` 참조), `TMP-25`·`TMP-30`(같은 쾌적 범위), `해석(W2-4 1A)`(기준 타일 · 경계 포함) · 상태: 구현 (W2-4 2단계)
- **`RES-24` 진척 적립 · 완료** — `addResearchProgress(state, rp, config)`: `activeId === null`이면 같은 상태. 아니면 `p = (progressById[activeId] ?? 0) + rp`; `p ≥ cost`이면 **완료** — `completed` 끝에 `activeId` 추가, `progressById`에서 그 항목 삭제(넘친 RP는 버린다), `activeId = null`, 결과에 `completedNodeId` 반환. 아니면 `progressById[activeId] = p`. 월드는 완료 시 `researchCompleted { nodeId }` 이벤트(원인 `labor`, 마일스톤 — `WLD-19` 제외 목록에 넣지 않음)를 내고 **모든** 연구 작업을 끝낸다(같은 틱 뒤 순번 정착민은 진척 없이 작업 종료, 앞 순번은 이미 적립 — `WLD-114`).
  - 출처: 디렉터 W2-4 확정(완료 시 이벤트 + 활성 해제), `해석(W2-4 1A)`(넘침 버림 · 완료 항목 삭제 · 원인 키 `labor`) · 상태: 구현 (W2-4 2단계)
- **`RES-25` 연구 스킬 XP** — 연구 작업의 `work` 단계 진척 1회마다 `AI-33`과 같은 식으로 `research` 스킬에 XP를 적립하고 `workedSkillsById`에 넣는다(`AI-33` 대상 작업 표에 `research` → `research` 추가, 감쇠 면제 `AI-34` 동일).
  - 출처: 디렉터 W2-4 확정(`AI-33` 동일) · 상태: 구현 (W2-4 2단계)

### 4-4. 관리 허브 · 작업 그리드 · 카탈로그 (`P1a-05` 마감 · `RES-30`~`41`)

> UI 계약은 `src/ui/types/hub.ts`·`src/ui/colonyHub.ts`(W2-3 `AI-40`~`44` 구조)를 확장한다. 라벨·문구는 `src/ui/i18n/ko/hub.ts`, 키는 `src/ui/i18n/types/{keys,catalog}.ts`.

- **`RES-30` 허브 `[연구]` 탭** — `UX-13` 순서대로 최상위 탭을 **`정착민 · 연구 · 생산 · 물자 · 시스템`** 5개로 늘린다(`HubTabId` += `research` · `production`, 연대기는 `P1c`). `[연구]`는 서브페이지 1개(`researchTree`, 서브 탭 행 숨김).
  - **머리 줄:** 활성 연구 이름 + 진행 바 + `현재 / 필요` RP(정수 내림) + `[중단]`(= `setActiveResearch(null)`). 활성 연구가 없으면 "연구를 골라 주세요" 안내. 완공 연구대가 0대면 경고 배지 "연구대 없음", 연구 열 우선순위 > 0인 생존 정착민이 0명이면 "연구 담당 없음"(둘 다 표시 전용).
  - **노드 목록:** 그룹(`입문` · `전력` · `3주차 대비`)별로 `RESEARCH_NODE_IDS` 순. 행 = 이름 + 상태 배지 5종(`완료` ✓ · `진행중` · `연구가능` · `선행미달` 🔒 · `4주차` 🔒) + RP `현재 / 필요`(완료 = `필요 / 필요`) + 해금 안내(해금 설비 아이콘 = `RES-04` 파생, 후속 해금 = `RES-05` 키 + "3주차 예정"/"4주차 예정" 꼬리표) + 선행미달이면 미완료 선행 이름.
  - **조작:** `연구가능` 행 탭 = `setActiveResearch(id)`(진행 중 노드가 있으면 전환 — RP 유지 안내 툴팁). `진행중` 행 탭 = 무반응(중단은 머리 줄). `완료`·`선행미달`·`4주차` 행 탭 = 툴팁만(길게 누르기와 같음). 행 터치 판정 44px.
  - 출처: `UX-13`, `P1a-05`, 디렉터 W2-4 확정(5상태 · RP 진행도 · 해금 안내 · 선택/전환), `해석(W2-4 1A)`(머리 줄 · 경고 배지 · 탭 동작) · 상태: 구현 (W2-4 2단계)
- **`RES-31` 작업 그리드 `연구` 열 활성** — `workConfig.research = { workType: 'research', skill: 'research' }`를 더한다(`ARCH-18`). `AI-41` 활성 열 파생식에 `research.workType`이 들어가 **W2-4 활성 열 = 조리 · 건설 · 원예 · 운반 · 연구 5열**, 잠금 열 = 환자 · 치료 · 사냥 · 제작 · 청소 5열. 연구 작업의 욕구 활동은 `research`(`needsConfig.activityTier.research = 'light'` 기존 값).
  - 출처: 디렉터 W2-4 확정(연구 열 해금), `AI-41`, `NDS-04` · 상태: 구현 (W2-4 2단계)
- **`RES-32` 건설 카탈로그 잠금 표시** — `[설비 ▸]` 카탈로그 반시트(`P1a-03`)에서 `isBuildingUnlocked`가 거짓인 종류는 흐림 + 자물쇠 + 필요 노드 이름을 보이고, 탭하면 배치 도구를 켜지 않고 툴팁만 보인다. 월드 가드(`WLD-115`)는 그대로 최종 방어선이다.
  - 출처: `UX-07`, `해석(W2-4 1A)`(잠금 표시 · 이중 방어) · 상태: 구현 (W2-4 2단계)
- **`RES-40` 허브 `[생산]` 탭** — 서브페이지 1개(`productionBills`). 완공 생산 설비 = `food.stoves`에 있는 종류(`W2-4` = `electricStove`)를 `BUILDING_KINDS` 순 → 건물 id 오름차순으로 카드 나열. 카드 = W2-2 조리대 시트 모델(`StoveSheetModel`: 전원·위생·지시 목록·`canAddBill`)을 **그대로 재사용** + 지시 행마다 순번(`1, 2, 3…` — 목록 순서 = 조리 우선순위, `WLD-109` "목록에서 활성인 첫 지시"). 카드 탭 = 그 설비로 카메라 이동 없이 허브 안에서 조작. 생산 설비가 0대면 빈 상태 "생산 설비가 없어요"(+ `electricCooking` 미완료면 "전기 조리 연구 필요").
  - 출처: `UX-13`, `P1a-05`, 디렉터 W2-4 확정(허브 한 화면 조회 · 기존 bill 체계 재사용), `해석(W2-4 1A)`(카드 순서 · 순번 표시 · 빈 상태) · 상태: 구현 (W2-4 2단계)
- **`RES-41` 생산 탭 지시 조작 (`OQ-127` 확정)** — 추가 = `[+지시]`(레시피 × 모드 × 목표 선택 → `addBill`), 삭제 = `removeBill`, 목표치 = `setBillTarget`(`FOOD-32` 유효 범위), **모드 변경 = `setBillMode`, 순서(우선순위) 조정 = `moveBill`** — 조리대 시트와 **같은 명령·같은 거부 사유**만 쓴다(허브 `[생산]` 탭과 조리대 시트 공통, Save 영향 없음 — v9 스키마 불변).
  - `setBillMode { type: 'setBillMode', buildingId, billId, mode, target }`: 모드와 목표를 **함께** 바꾸고 **기존 진척 `done`을 유지**한다. 유효성은 `FOOD-32` `isValidBill`(그 설비 종류·지시 레시피·새 모드·새 목표) 재사용. 같은 모드·목표면 같은 월드 객체. 조리 중인 작업은 취소하지 않는다(다음 할당부터 새 모드로 활성 판정).
  - `moveBill { type: 'moveBill', buildingId, billId, toIndex }`: 같은 설비 지시 목록 안에서 그 지시를 꺼내 `toIndex` 자리에 넣는다(다른 지시의 상대 순서 유지). `toIndex`가 범위 밖이면 `0 .. length − 1`로 클램프. 결과 순서가 같으면(같은 자리) 같은 월드 객체. 조리 중인 작업은 취소하지 않는다.
  - 거부 사유 순서(둘 다, `commandRejected`): `unknownBuilding` → `unknownBill` → `invalidBill`(`setBillTarget`과 같음). `moveBill`의 `invalidBill` = `toIndex`가 정수가 아님(`해석(W2-4 1B)` — 평면 JSON 방어, 정수면 클램프만).
  - 출처: 디렉터 W2-4 확정(기존 bill 체계 재사용), **디렉터 `OQ-127` 확정(W2-4 `1B`, 명령 2종 · `done` 유지 · 클램프 · 거부 순서 · Save 불변)**, `해석(W2-4 1B)`(비정수 `toIndex` 거부 · 같은 값 같은 객체 · 조리 작업 유지) · 상태: 구현 (W2-4 2단계)
### 4-5. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 (월드 측 호출) | 단계 | 주기 |
|---|---|---|
| `setActiveResearch` · `debugCompleteResearch` 적용 (`RES-12`·`13`) | ① | 명령 시 |
| `placeBuilding` 앞단 `isBuildingUnlocked` 가드 (`RES-14`, `WLD-115`) | ① | 명령 시 |
| 연구 작업 후보·할당 (`WLD-114`) | ③ | 매 틱 (작업 없는 정착민) |
| `isTileLit`·`getStoveHygiene`·`temperatureAt` → `getResearchRatePerHour` → `addResearchProgress` · XP (`RES-20`~`25`) | ④ 작업 진척 | `work` 단계 틱마다 |
| `researchCompleted` 번호 매기기·기록장 | ⑥ | 이벤트 |

### 4-6. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 두 정착민이 같은 연구대를 원함 | `colonistIds` 앞 정착민이 `bench:<id>` 예약, 뒤 정착민은 다른 연구대 또는 다음 후보 | `WLD-43`, `WLD-114` |
| 같은 틱에 연구원 2명이 진척하다 앞 정착민이 완료 | 앞 정착민 적립으로 완료(넘침 버림) → 뒤 정착민은 그 틱 진척 없이 작업 종료 | `RES-24` |
| 같은 틱 ①에 `setActiveResearch(B)` + ④ 진척 | ①이 먼저 — 그 틱 진척은 B에 적립 | `ARCH-06` |
| 같은 틱 ①에 `setActiveResearch(null)` | 연구 작업 전부 `cancelJob`, ③에서 다른 일 배정 가능 | `RES-12` |
| `debugCompleteResearch(활성 노드)` | 완료 처리 + 활성 해제 + 연구 작업 취소 | `RES-13` |
| 잠긴 설비 배치 + 다른 배치 사유(겹침 등) 동시 | `researchLocked`가 먼저(맵 검증 전에 거부) | `WLD-115` |
| 연구 작업 중 욕구 소프트 선점 | 연구는 보호 단계가 아니다 — `AI-23` 보호 6종에 없음, 즉시 선점 가능 | `AI-23` |

### 4-6. 개편 R0 (2026-12-15)

- **`RES-22` 삭제** — 전등(`lamp`) 건물이 없어지므로 월드의 어둠 판정과 설정 `research.light`, 연구 도메인 계약 `ResearchRateInput.dark`·어둠 배율 설정(`×0.85`)을 **모두 지웠다**(개편 R0 구현 그대로 — 연구 속도 = 기본 × 온도 배율만. 개편 R1 문구 정리: 옛 "R4에서 정리" 문구가 코드와 달랐음). 근거: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q9-3 · Q10-3("`dark ×0.85` 개별 페널티 삭제"). 전용 연구실 +25%·야간 어둠 −15% 전역 규칙은 R2·R4.

## 5. 수식

```
RP/h        = 12.5 × workSpeed(research) × (dirty ? 0.85 : 1) × (dark ? 0.85 : 1) × (tempOut ? 0.90 : 1)
RP/tick     = RP/h / ticksPerGameHour                        (ticksPerGameHour = 375)
workSpeed   = max(minWorkSpeed, skillSpeedByLevel[L] × (1 + Σpct) × manipulation × consciousness)   (WLD-46)
completed   ⇔ progress + RP/tick ≥ cost                       (넘침 버림)
기준 시간     = cost / 12.5   (5레벨·보정 없음 1인: 60 RP 4.8h · 100 RP 8h · 150 RP 12h · 180 RP 14.4h)
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 근거 |
|---|---|---|---|---|---|
| 노드 비용 12종 | `[F]` | 60 / 70 / 70 / 80 / 100 / 150 / 150 / 140 / 180 / 180 / 160 / 180 (`RES-01` 표 순) | RP | `research.nodes.<id>.cost` | 디렉터 W2-4 |
| 선행 그래프 | `[F]` | `RES-02` 표 | — | `research.nodes.<id>.prerequisites` | `GDD §3-6-2` (+ `t2BasicArmor` 해석) |
| 풍력 마일스톤 잠금 | `[F]` | `true` | — | `research.nodes.windPower.milestoneLocked` | `OQ-125` |
| 기본 RP | `[F]` | 12.5 | RP/게임시간 | `research.speed.baseRpPerHour` | 디렉터 W2-4, `GDD §3-6-1` |
| 불결 / 어둠 / 온도이탈 배율 | `[F]` | ×0.85 / ×0.85 / ×0.90 | 배 | `research.speed.{dirty,dark,temperature}Multiplier` | 디렉터 W2-4 |
| 연구대 종류 | `[F]` | `['researchBench']` | — | `research.benchKinds` | `GDD §3-6-1`(기초 연구대 단독) |
| 조명 설비 종류 | `[F]` | `['lamp']` | — | `research.light.sourceKinds` | `GDD Block 1`(기본 전등) |
| 조명 반경 (실내 같은 방 · 실외 밤) | `[T]` | 5 (3~8), 유클리드 `dx² + dy² ≤ r²` (경계 포함) | 타일 | `research.light.radius` | 디렉터 W2-4 `1B` 확정 (1A 체비셰프 1·같은 방 무제한 폐기) |
| 낮 구간 | `[T]` 재사용 | 06:00 ≤ 시 < 18:00 | 게임시간 | `power.solarPanels.solarPanel.sunriseHour`·`sunsetHour` | `PWR-13` 값 재사용 (새 수치 없음) |
| 쾌적 범위 | `[F]` 재사용 | 10~30 | °C | `temp.comfort` | `TMP` §6 |
| 연구 세션 길이 | `[T 2 (1~4)]` | 2 (= 750틱) | 게임시간 | `research.job.sessionHours` | `해석(W2-4 1A)` — Claude 제안 (`WLD-114`) |

## 7. 난수 사용처 (`ARCH-05`)

- 이 도메인은 난수를 사용하지 않는다 (모든 함수 결정론적). 불결 판정은 조리 실패(`FOOD-36`)와 달리 **확률이 아니라 배율**이므로 `food` 스트림을 소비하지 않는다.

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 활성 연구가 있지만 완공 연구대 0대 | 연구 작업 후보 없음, 허브 "연구대 없음" 배지 | `WLD-114`, `RES-30` | △ 부분 커버 — "연구대 없음" 배지 ✅ `researchMood.test.ts` › `RES-30 warning badges: 연구대 없음 …`; 작업 후보 없음은 전용 테스트 없음(후보 생성이 완공 연구대만 순회) |
| 연구 중 연구대가 철거됨 | 그 연구 작업 `cancelJob` (대상 소멸) + `work` 틱 진입 시 `buildingsById[benchId]` 없음 가드 | `WLD-114` | ✅ `jobs.test.ts` › `WLD-114 work-tick guard (1B)` |
| 연구 열 우선순위 0으로 변경 | `AI-10` — 현재 연구 작업 즉시 `cancelJob` | `AI-10` | △ 간접 — `AI-10` 일반 규칙(우선순위 0 작업 취소)에 의존, 연구 전용 테스트 없음 |
| `setActiveResearch(windPower)` | `commandRejected(lockedByMilestone)` | `RES-12` | ✅ `research.test.ts`·`commands.test.ts` › `RES-12 rejection order …` |
| 선행 미완료 노드 선택 | `commandRejected(prerequisitesMissing)` | `RES-12` | ✅ `research.test.ts`·`commands.test.ts` › `RES-12 rejection order …` |
| 완료 노드 재선택 | `commandRejected(alreadyResearched)` | `RES-12` | ✅ `research.test.ts`·`commands.test.ts` › `RES-12 rejection order …` |
| 같은 노드 재선택 / `null` 재해제 | 같은 월드 객체 | `RES-12` | ✅ `commands.test.ts` › `RES-12 selects an available node; the same node again = the same research object …` · `research.test.ts` › `RES-12 switching keeps every node RP …` |
| A 50 RP 진행 → B 전환 → A 복귀 | A의 50 RP 그대로 | `RES-12` | ✅ `research.test.ts` › `RES-12 A 50 RP -> switch to B -> back to A keeps the 50 RP` |
| 마지막 틱 적립이 비용을 넘음 | 완료, 넘친 RP 버림, 진척 항목 삭제 | `RES-24` | ✅ `research.test.ts` › `reaching the cost completes: … (overflow dropped) …` |
| 실내 방에 전등 있음 · 전력 차단(`shed`)·꺼짐·고장 | 어둠 (`powered`·`enabled`·미고장 모두 필요) | `RES-22` | ✅ `researchWorld.test.ts` › `RES-22 working source = completed lamp AND enabled AND powered AND not broken` |
| 실외 연구대 · 밤 · 반경 안 실외 전등 동작 | 밝음 | `RES-22` | ✅ `researchWorld.test.ts` › `RES-22 outdoor at night: an outdoor working lamp …` |
| 실외 연구대 · 밤 · 전등이 실내 방 안(반경 안) | 어둠 (벽 차단) | `RES-22` | ✅ `researchWorld.test.ts` › `RES-22 outdoor at night: a lamp inside an indoor room never lights …` |
| 큰 실내 방 · 같은 방 전등이 반경 밖 (`dx² + dy² > r²`) | 어둠 | `RES-22` | ✅ `researchWorld.test.ts` › `RES-22 indoor, big room: a lamp OUTSIDE the radius …` |
| 같은 방 전등이 정확히 반경 경계 (`dx = 5, dy = 0`) | 밝음 (경계 포함) | `RES-22` | ✅ `researchWorld.test.ts` › `RES-22 indoor, big room: … ON the radius boundary = lit` · `(3, 4, 5) Euclidean boundary` |
| 벽 너머 인접 실내 방의 전등 (반경 안) | 어둠 (다른 방) | `RES-22` | ✅ `researchWorld.test.ts` › `RES-22 indoor: a lamp in the ADJACENT room through the wall = dark …` |
| 실내 연구대 · 낮 · 전등 없음 | 어둠 (실내는 햇빛 없음) | `RES-22` | ✅ `researchWorld.test.ts` › `RES-22 indoor: no daylight indoors …` |
| 기준 타일 온도 정확히 10 °C / 30 °C | 쾌적 (경계 포함) | `RES-23` | ✅ `researchWorld.test.ts` › `RES-23 temperatureOutOfRange: comfort bounds are comfortable …` |
| 흙바닥 방의 연구대 | 불결 ×0.85 (조리 실패 추첨 없음) | `RES-21` | ✅ `researchWorld.test.ts` › `RES-21 dirty = FOOD-35 getStoveHygiene(bench) === dirty (soil floor in the room)` |
| 구 세이브에 이미 잠긴 종류의 완공 설비·청사진 | 그대로 유지·건설·사용 (새 배치만 거부) | `RES-14` | ✅ `commands.test.ts` › `RES-14 no retroactive check: a locked-kind building / blueprint that already exists stays …` |
| 연구 2시간 세션 종료 시 더 높은 우선순위 일 있음 | 세션 종료 → 다음 할당에서 그 일 선택 | `WLD-114` | △ 부분 커버 — 세션 종료·예약 해제·재할당 ✅ `jobs.test.ts` › `WLD-114 the session ends after sessionHours × tph work ticks …`; 고우선 작업 선택은 일반 할당 규칙(`AI-11`) |

## 9. 수용 테스트 목록

> `1B`에서 작성, 2단계 구현 후 전부 통과(2026-12-06, `npm test` 1,134건). 테스트 이름 앞에 규칙 ID를 붙인다.

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `RES-01`~`05` | `research.test.ts` › `RES config spec (fixed values live only here)` › 노드 12종 순서·비용·선행·풍력 잠금·후속 키 / `requiredResearch` 데이터 불변식 · 순환 없음 | ✅ 커버 (W2-4 2단계) |
| `RES-10`·`11` | `research.test.ts` › `RES-11 node status` | ✅ 커버 (W2-4 2단계) |
| `RES-12`·`13` | `research.test.ts` › `RES-12 select validation` + `commands.test.ts` › `RES-12/13 setActiveResearch · debugCompleteResearch` | ✅ 커버 (W2-4 2단계) |
| `RES-14` | `research.test.ts` › `RES-14 isBuildingUnlocked` + `commands.test.ts` › `WLD-115 researchLocked guard` | ✅ 커버 (W2-4 2단계) |
| `RES-20` | `research.test.ts` › `RES-20 rate formula` (12.5 × 속도 × 배율 3종, config 유도) | ✅ 커버 (W2-4 2단계) |
| `RES-21`~`23` | 신규 `researchWorld.test.ts` › `RES-21/22/23 bench conditions` | ✅ 커버 (`researchWorld.test.ts` › `RES-21~23 getResearchBenchConditions` · `RES-22 isTileLit`) |
| `RES-24`·`25` | `research.test.ts` › `RES-24 progress and completion` + `jobs.test.ts` › `WLD-114 research job` (XP·세션·완료 이벤트) | ✅ 커버 (W2-4 2단계) |
| `RES-30`~`32`·`40`·`41` | `colonyHub.test.ts` › `RES-30 research tab model` · `RES-40 production tab model` / `hub.test.ts` › 탭 5개 · 라벨 4자 / `catalog.test.ts` › `RES-32 locked catalog entries` | ✅ 커버 (`researchMood.test.ts` › `RES-30 연구 tab model` · `RES-32 facility catalog locks` · `RES-40 / RES-41 생산 tab` / `colonyHub.test.ts` › `RES-31` / `hub.test.ts` › 탭 5개 / `catalog.test.ts` › `W2-4 catalog` · 브라우저 `viewport-audit` 4조합) |
| `RES-41` (`OQ-127`) | `commands.test.ts` › `OQ-127 setBillMode · moveBill` (거부 순서 · `done` 유지 · 클램프 · 같은 객체 · 조리 작업 유지) | ✅ 커버 (W2-4 2단계) |
| `ARCH-01` | `arch.test.ts` › `ARCH-01 (RES, W2-4): src/sim/research imports only its own modules` · `src/sim/map never imports research` | ✅ 커버 (W2-4 2단계) |

## 10. 미결 사항

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| ~~[`OQ-127`](OPEN_QUESTIONS.md#oq-127)~~ | ✅ 결정(W2-4 `1B`) — 지시 명령 2종 `setBillMode`·`moveBill` 추가, Save v9 불변 | `RES-41` |
| 4주차 이월 | 풍력 잠금 해제·풍력 터빈·축전기 OR 해금(`MAP-50` `requiredResearch` 다중 값 확장), 나머지 1막 5노드·통신 중계기·첨단 모듈, 방 청결 가속 | `RES-03`, `RES-05` |
