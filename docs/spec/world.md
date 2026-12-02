# `WLD` — 월드 틱 · 시드 PRNG · 정착민 이동 · 작업 예약 · 운반 · 세이브 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `WLD` |
| 상태 | **개정 (1.5주차 PR-D, 2026-12-02)** — 세이브 v3(RLE·희소 구조물·`seed`·기본값 채우기 표준화)·게임 달력의 시뮬레이션 이동은 디렉터 확정, 1주차 `[T]` 초기값은 Claude 제안(디렉터 확정 대기) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 6-1 (Command/Event), 6-3 (10 TPS·배속), 6-4 (단일 월드 상태·예약 잠금표·4방향 A*·버전 저장·디버그 패널), 6-5 (1주차), 2-1 (7대 스킬), 2-5 (작업 11종 순서·1~4 우선순위), 1 (쉘터 해치 내장 창고) |
| 코드 | `src/sim/rng/` (`types.ts`, `rng.test.ts` (17개)), `src/sim/world/` (`types.ts`, `world.test.ts` (69개), `scenario.test.ts` (4개, `it` 호출부 3개), 실세이브 픽스처 `fixtures/week1-v1-save.json`(v1)·`fixtures/week1_5-v2-save.json`(v2), 달력 `calendar.ts`), 호스트 달력 `src/host/calendar.ts`(재사용), 설정 `src/data/worldConfig.ts`, `src/data/workConfig.ts` (+ `map.md`의 설정 3종, `healthConfig.ts`) |
| 관련 미결 질문 | 결정 완료: [`OQ-104`](OPEN_QUESTIONS.md#oq-104)(시작 스킬 스트림), [`OQ-105`](OPEN_QUESTIONS.md#oq-105), [`OQ-109`](OPEN_QUESTIONS.md#oq-109), [`OQ-111`](OPEN_QUESTIONS.md#oq-111)(`firefighting` 자리 예약) |

---

## 1. 범위

- **포함:** 결정론적 시드 PRNG와 도메인 스트림 5종, 10 TPS 고정 틱 `stepWorld`와 6단계 파이프라인, 게임 달력(`WLD-16`), 직렬화 가능한 `SimCommand`·원인 키 `SimEvent`, 정착민 3명 생성·정규화 테이블·단일 생성/제거 헬퍼, 연속 좌표 이동, 예약 잠금표와 1주차 작업 루프(채굴·벌목·폐허 해체·철거·운반·자원 투입·건설), 쉘터 내장 창고, 출혈 진행과 쓰러짐·사망 시 예약 해제, Plain JSON 세이브 스키마 v3(RLE 지형·오브젝트, 희소 구조물, 월드 `seed`)와 `v1 → v2 → v3` 마이그레이션·기본값 채우기 표준.
- **제외:** 욕구·무드·일과표·온도·전력·식량(2주차), XP 획득과 감쇠(`OQ-104`, 2주차), 전투·징집(3주차), 작업 우선순위 UI 명령(2주차)·자동 최적화(4주차 — 2026-12-02 2주차 절단선), 렌더 보간(`src/render`).
- **경계 입력:** `SimCommand[]`, 설정 묶음 `SimConfig`.
- **경계 출력:** 새 `WorldState` + 이번 틱 `SimEvent[]`, `SaveFile`.

## 2. 적용 아키텍처 패턴

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) | `src/sim/world`는 `../map`, `../pathfinding`, `../rng`, `../health`만 import. DOM·타이머·저장소 API 없음 |
| [`ARCH-02`](../ARCHITECTURE.md) | 정착민은 통합 엔티티가 아니라 `positionById`·`healthById`·`skillsById`·`jobById` 등 정규화 테이블. 생성·제거는 `spawnColonist`/`removeColonist` 단일 헬퍼 |
| [`ARCH-03`](../ARCHITECTURE.md) | 입력 불변. 바뀐 테이블·엔티티만 새 객체, 맵 배열은 `MAP-29`대로 공유 |
| [`ARCH-04`](../ARCHITECTURE.md) | `stepWorld` 1회 = 정확히 1틱. 배속은 호스트가 초당 호출 수로만 바꾼다 |
| [`ARCH-05`](../ARCHITECTURE.md) | `WLD-01~04` |
| [`ARCH-06`](../ARCHITECTURE.md) | `WLD-11` 6단계 |
| [`ARCH-08`](../ARCHITECTURE.md) | `WLD-40~52` 예약 잠금표 + 우선순위 작업 선택 |
| [`ARCH-09`](../ARCHITECTURE.md) | 이동 그래프 캐시(`nav`)는 `gridDirty`일 때만 재생성(`WLD-70`) |
| [`ARCH-11`](../ARCHITECTURE.md) | 작업 속도·이동 속도는 파생값(저장 안 함): 기본값 → 합연산 % → 곱연산 → 클램프 |
| [`ARCH-12`](../ARCHITECTURE.md) | `WLD-12`, `WLD-13` |
| [`ARCH-13`](../ARCHITECTURE.md) | `WLD-80~84` |
| [`ARCH-17`](../ARCHITECTURE.md) | 이벤트·거부 사유는 키만, 표시 문자열 없음 |
| [`ARCH-18`](../ARCHITECTURE.md) | 작업 종류↔스킬↔작업 열은 `workConfig` 표로만 연결 |

## 3. 최소 상태 계약

> 정식 정의: `src/sim/rng/types.ts`, `src/sim/world/types.ts`.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `RngState.s` | Mulberry32 내부 상태 | uint32 | 저장 |
| `WorldState.seed` | 월드 시드(`createWorld` 인자의 `>>> 0`). `createRngStreams(seed)` = 시작 스트림 | uint32 | 저장 (v3~, 구 세이브는 로드 시 복원 — `WLD-82`) |
| `WorldState.tick` | 지금까지 진행한 틱 수 | 틱 | 저장 |
| `WorldState.paused` / `speed` | 일시정지 / 호스트용 배속(1·3·6·12) | — | 저장 |
| `WorldState.rng` | 스트림 5종 상태 | — | 저장 |
| `WorldState.map` | `MapState` ([`map.md`](map.md)) | — | 저장 |
| `WorldState.nav` | 이동 그래프 캐시(통과·진입 비용·연결 영역) | — | 파생(세이브 v2부터 제외, 로드 시 재계산 — `WLD-81/82`). 저장하지 않으므로 향후 TypedArray 허용(`WLD-80`) |
| `WorldState.colonistIds` | 생성 순서(모든 순회 기준) | `c1, c2, …` | 저장 |
| `positionById[id]` | 연속 좌표 `(x, y)` | 타일 | 저장 |
| `healthById` / `lifeById` | `HealthState` / 마지막 평가 상태 `active`·`incapacitated`·`dead` | — | 저장 |
| `skillsById` / `workPrioritiesById` | 7대 스킬 레벨 0~10 / 작업 열별 우선순위 0~4 (0 = 안 함) | — | 저장 |
| `movementById[id].path` | 남은 웨이포인트(타일 인덱스) | — | 저장 |
| `jobById[id]` | 현재 작업(판별 유니온) 또는 `null` | — | 저장 |
| `carryById[id]` | 들고 있는 자원 묶음 또는 `null` | 개 | 저장 |
| `items` | 바닥 아이템 묶음(자원·개수·타일·일련번호) | 개 | 저장 |
| `storage` | 쉘터 내장 창고 자원 | 개 | 저장 |
| `reservations[key]` | 예약 잠금표 `TargetKey → ColonistId` | — | 저장 |

## 4. 규칙

### 4-1. 시드 PRNG (`src/sim/rng/`)

- **`WLD-01` Mulberry32 상태 PRNG** — 상태는 `{ s: uint32 }` 평면 객체. `createRng(seed) = { s: seed >>> 0 }`. 한 번 뽑기: `a = (s + 0x6D2B79F5) >>> 0`, `t = imul(a ^ (a >>> 15), a | 1)`, `t ^= t + imul(t ^ (t >>> 7), t | 61)`, 값 `= ((t ^ (t >>> 14)) >>> 0) / 2^32` ∈ `[0, 1)`, 새 상태 `{ s: a }`. 함수는 `{ value, rng }`를 반환하고 입력 상태를 바꾸지 않는다.
  - 출처: `ARCH-05`, `해석(이 PR)`(알고리즘 선택) · 상태: 구현 (`createRng`, `nextFloat`)
- **`WLD-02` 파생 추첨** — `nextInt(rng, min, max)` = `min + ⌊f × (max − min + 1)⌋`(양끝 포함, 정수 `min ≤ max`, 아니면 `RangeError`), `nextChance(rng, p)` = `f < p`. 모두 정확히 1회 뽑기를 소비한다.
  - 출처: `해석(이 PR)` · 상태: 구현 (`nextInt`, `nextChance`)
- **`WLD-03` 도메인 스트림 5종** — `RNG_STREAM_IDS = [mapGen, combat, storyteller, wildlife, social]`. 스트림 `k`(위 배열 인덱스)의 시드 = `(worldSeed ^ imul(k + 1, 0x9E3779B9)) >>> 0`. 한 스트림 소비는 다른 스트림 상태를 바꾸지 않는다.
  - 출처: `ARCH-05`, `OQ-104`(시작 스킬 `mapGen`), `해석(이 PR)`(시드 파생식) · 상태: 구현 (`createRngStreams`)
- **`WLD-04` 비결정 요소 금지** — `src/sim/**`에서 `Math.random`, `Date.now`, `performance.now` 호출 금지(테스트로 소스 검사).
  - 출처: `ARCH-05` · 상태: 구현 (별도 함수 없음 — `src/sim/**`에 `Math.random`·`Date.now`·`performance.now` 호출 없음)

### 4-2. 틱 · 명령 · 이벤트

- **`WLD-10` 고정 틱** — `stepWorld(world, commands, config)` 1회 = 정확히 1틱(1× 실시간 0.1초, 게임 9.6초). 정상 진행 시 `tick + 1`. `speed`는 호스트(렌더 루프)가 초당 호출 수를 정하는 데만 쓰며 계산 결과에 영향이 없다. 일시정지 판정은 1단계(명령) **적용 후** 값으로 한다: `paused`면 2~5단계를 건너뛰고 6단계(이벤트)만 실행하며 `tick`은 그대로다(멈추는 명령이 든 스텝은 진행하지 않고, 푸는 명령이 든 스텝은 진행한다).
  - 출처: `GDD §6-3`, `ARCH-04` · 상태: 구현 (`stepWorld`)
- **`WLD-11` 6단계 파이프라인** — ① 명령을 배열 순서대로 적용 → ② `gridDirty`면 방 판정·이동 그래프 재생성(`WLD-70`) → ③ 작업 할당(`WLD-43`) → ④ 정착민별(`colonistIds` 순) 이동 → 도착 처리 또는 작업 진척, 그 다음 전원 출혈 진행(`WLD-60`) → ⑤ 건강 평가와 쓰러짐·사망 처리(`WLD-61`) → ⑥ `gridDirty`면 파생 캐시 재생성(`WLD-70`, 이번 틱 ④의 완공·수확 반영) 후 이벤트 반환.
  - 출처: `ARCH-06`, `해석(1주차 PR)`(같은 단계 안 순서), `해석(PR-B, 2026-12-01)`(⑥ 재생성 — 틱 경계 캐시 최신 보장, `WLD-83`) · 상태: 구현 (`stepWorld` 6단계)
- **`WLD-12` 명령(`SimCommand`)** — `moveColonist` · `placeBlueprints` · `cancelBlueprints` · `undoLastPlacement` · `designateHarvest` · `cancelDesignations` · `setSpeed` · `togglePause` · `debugAddResource` · `debugSkipTicks` · `debugDamageColonist`. 모두 평면 JSON. 처리할 수 없는 명령은 상태를 바꾸지 않고 `commandRejected`(사유 키) 이벤트를 낸다. 타일 단위 거부(`MAP-21`·`MAP-24`)는 각각 `blueprintRejected`·`designationRejected`로 보고한다.
  - 출처: `GDD §6-1`, `§6-4`(디버그 패널), `ARCH-12` · 상태: 구현 (`applyCommands`)
- **`WLD-13` 이벤트(`SimEvent`)** — `{ tick, kind, causeKey, payload }`. `tick`은 그 이벤트를 낸 스텝이 시뮬레이션한 틱 번호(증가 전 값). `causeKey ∈ { power, temp, food, injury, mood, combat, labor, system }`: 건설·수확·운반 = `labor`, 쓰러짐·사망 = `injury`, 명령 거부 = `system`. 이벤트 순서 = 발생 순서.
  - 출처: `ARCH-12`, `해석(이 PR)`(`labor`·`system` 원인 키 추가) · 상태: 구현 (`stepWorld` 6단계)
- **`WLD-14` 디버그 시간 스킵** — `debugSkipTicks { ticks: n }`(정수 ≥ 1, 아니면 거부)는 이번 스텝의 정규 틱(일시정지면 생략) 뒤에 **명령 없는 틱 n회**를 일시정지 여부와 무관하게 추가로 시뮬레이션한다. 모든 이벤트를 이어 붙여 반환한다.
  - 출처: `GDD §6-4`(날짜 스킵), `해석(이 PR)` · 상태: 구현 (`stepWorld`)
- **`WLD-15` 배속·일시정지 명령** — `setSpeed { speed }`는 `worldConfig.speedOptions` `[F 1, 3, 6, 12]` 중 하나만 허용(2026-12-01 디렉터 v2 개정: 10× → 12× 수동 4단계), `togglePause`는 `paused`를 뒤집는다.
  - 출처: `GDD §6-3`, `§4-3`, UX v2 개정(2026-12-01, [`UX_V1.md`](../UX_V1.md) `UX-06`) · 상태: 구현 (`applyCommands`; `worldConfig.speedOptions` `[1,3,6,12]` 코드 동기화 완료 — `P0-02` #13)
- **`WLD-16` 게임 달력 (시뮬레이션 소관)** — 달력은 시뮬레이션 순수 함수이며 호스트(일차·시각 표시, 자동 저장 주기)는 이를 재사용만 한다(중복 공식 금지). `D = ticksPerGameDay = hoursPerGameDay [F 24] × ticksPerGameHour [F 375]`, 1일차 00:00부터의 틱 `t = tick + startHour [T 6] × ticksPerGameHour`. `getGameTime(tick) = { day: ⌊t / D⌋ + 1, hour: ⌊(t mod D) / ticksPerGameHour⌋, minute: ⌊((t mod D) mod ticksPerGameHour) × 60 / ticksPerGameHour⌋ }`. 틱 0 = **1일차 06:00(아침 시작)**, 날짜는 00:00에 바뀐다(1일차는 18시간). 호스트 자동 저장(`autosaveEveryGameDays = N`)은 `⌊(day(이번 틱) − 1) / N⌋ > ⌊(day(이전 틱) − 1) / N⌋`일 때 1회(달력 날짜 경계 = 자정). 최소 계약 `CalendarConfig = { ticksPerGameHour, hoursPerGameDay, startHour }` — 호스트 설정은 같은 값을 `WORLD_CONFIG`에서 복사한다.
  - 출처: 디렉터 지시(PR-D 2026-12-02 /grill-me `🔴5 A`: `hoursPerGameDay`를 `worldConfig`로 이동 `[F 24]`, `startHour [T 6]`), `ARCH-04`(1h = 375틱), `해석(PR-D)`(1일차 = 00:00 기준 날짜 · 자동 저장 = 달력 자정 경계) · 상태: 구현 (`getGameTime`, `ticksPerGameDay`; 호스트 `src/host/calendar.ts` 재사용)

### 4-3. 월드 생성 · 엔티티

- **`WLD-20` 월드 생성** — `createWorld(seed, config)`: `world.seed = seed >>> 0`(uint32 정규화 — 스트림 파생식의 `ToInt32`와 같은 값이라 `createRngStreams(world.seed) = createRngStreams(seed)`) 저장 → 스트림 생성(`WLD-03`) → `generateMap(rng.mapGen)`(`MAP-04`) → 같은 `mapGen` 스트림으로 정착민 `worldConfig.colonistCount` `[F 3]`명 생성: `c1, c2, c3` 순, 각자 `SKILL_IDS` 순서로 레벨 `[R workConfig.startingSkillLevel 3~6 · 정수 균등 · mapGen · 생성 시 1회]`. 위치 = 해치 타일 중심, 건강 = 최대, 우선순위 = 모든 작업 열 `workConfig.defaultPriority` `[T 3]`, 창고 = `worldConfig.startingStorage` `[T]`. 생성 직후 방·이동 그래프를 계산해 둔다(`gridDirty = false`).
  - 출처: 사용자 지시(정착민 3명), `OQ-104`(시작 스킬 `mapGen`), `GDD §1`(초기 내장 창고), `해석(이 PR)`(스킬 범위·초기 창고량), 디렉터 지시(PR-D: 월드 `seed` 보관), `해석(PR-D)`(uint32 정규화) · 상태: 구현 (`createWorld`)
- **`WLD-21` 정규화 테이블 · 단일 헬퍼** — `spawnColonist`는 모든 정착민 테이블(`positionById`, `healthById`, `lifeById`, `skillsById`, `workPrioritiesById`, `movementById`, `jobById`, `carryById`)에 한 번에 추가하고 `colonistIds` 끝에 붙인다(id = `"c" + 일련번호`). `removeColonist`는 예약 해제(`WLD-51`) 후 모든 테이블과 `colonistIds`에서 지운다 — 어느 테이블에도 유령 키가 남지 않는다.
  - 출처: `ARCH-02` · 상태: 구현 (`spawnColonist`, `removeColonist`)
- **`WLD-22` 좌표** — 정착민 위치는 연속 실수 `(x, y)`, 현재 타일 = `(⌊x⌋, ⌊y⌋)`. 생성 위치는 타일 중심.
  - 출처: `ARCH-16`, `MAP-01` · 상태: 구현 (`createWorld`, `centerOfTile`, `tileIndexAt`)

### 4-4. 이동

- **`WLD-30` 이동 속도** — `v = baseTilesPerTick × (1 − painPenalty.moveSpeed) × capacities.moving × tileSpeed(다음 웨이포인트)` (타일/틱). `baseTilesPerTick` `[T 0.25]` = 2.5 타일/실시간초(1×). `painPenalty`·`moving`은 그 틱 `evaluateHealth`·`getCapacities` 결과.
  - 출처: `OQ-109`(2026-11-30), `HLT-25`, `MAP-31` · 상태: 구현 (`getMoveSpeed`)
- **`WLD-31` 경로 추종** — 틱 시작 시 `v`를 한 번 계산해 이번 틱 이동 예산으로 쓴다. 다음 웨이포인트 중심까지 직선 거리 `d ≤ 남은 예산`이면 중심으로 이동하고 웨이포인트를 꺼낸 뒤 남은 예산으로 계속, 아니면 그 방향으로 예산만큼 이동하고 끝낸다.
  - 출처: `해석(이 PR)` · 상태: 구현 (`runColonistActions`)
- **`WLD-32` 막힌 경로** — 다음 웨이포인트로 향하기 전에 그 타일이 통과 불가(`MAP-30`, 현재 맵 기준)면 현재 타일에서 작업 목표 집합까지 다시 탐색한다(`findPathToAny`, `nav` 기준). 경로가 없고 이미 목표에 있지도 않으면 작업을 취소한다(`WLD-51`).
  - 출처: `ARCH-09`, `해석(이 PR)` · 상태: 구현 (`runColonistActions`)
- **`WLD-33` 완공 밀어내기** — 통과 불가 구조물(`passable: false`)이 타일 `t`에 완공되면, `t`에 있는 정착민은 작업 취소(`WLD-51`) 후 `t`의 4방향 고정 순서 첫 통과 가능 이웃 타일 중심으로, `t`의 바닥 아이템은 같은 타일로 옮긴다(그 아이템을 예약한 작업도 취소). 이웃이 없으면 그대로 둔다.
  - 출처: `해석(이 PR)` · 상태: 구현 (`runColonistActions` 4단계, 밀어내기 내부 `displace`)

### 4-5. 예약 잠금표와 작업 루프

- **`WLD-40` 예약 키** — `designation:<i>`, `blueprint:<layer>:<i>`, `item:<itemId>`. 한 키에는 정착민 1명만. 작업이 예약을 가지면 `job.reservedKey`에 그 키를 적고 `reservations[key] === 그 정착민`이어야 한다.
  - 출처: `ARCH-08` · 상태: 구현 (`assignJobs`, `cancelJob`)
- **`WLD-41` 작업 후보** — 이미 예약된 키는 제외. 모든 후보는 목표 타일 중 하나가 정착민 현재 타일과 같은 연결 영역(`PTH-06`)이어야 한다.
  | 후보 | 작업 열 · 스킬 (`workConfig`) | 조건 | 목표 타일 |
  |---|---|---|---|
  | 수확 `harvest` | `designationWork[kind]` (채굴·해체·철거 = 건설/건설, 벌목 = 원예/원예) | 지정 존재 | 대상의 4방향 통과 가능 이웃 |
  | 자원 투입 `deliver` | `construction` | 청사진에 모자란 자원 중 `창고 − 진행 중 투입 예약량 ≥ 1`인 것이 있음 | ① 해치 ② 대상의 4방향 이웃 |
  | 건설 `build` | `construction` | 모든 비용 투입 완료 + 건설 스킬 `≥ skillHurdle` | 대상의 4방향 이웃 |
  | 운반 `haul` | `hauling` | 바닥 아이템 | ① 아이템 타일 ② 해치 |
  - 출처: `GDD §2-1`(채굴 = 건설, 벌목 = 원예), `GDD §2-5`, `ARCH-08`, `해석(이 PR)` · 상태: 구현 (`assignJobs`)
- **`WLD-42` 결정론적 선택 순서** — 우선순위(1이 먼저, 0은 제외) → `workConfig.workTypeOrder` 순서(GDD 11종: 소방 → 환자 → 치료 → 조리 → 사냥 → 건설 → 원예 → 제작 → 운반 → 청소 → 연구) → 정착민 타일과 대상 타일의 맨해튼 거리 → 대상 타일 인덱스 → 후보 종류(`harvest → deliver → build → haul`) → 레이어(`building → floor → roof`) → 아이템 일련번호. `Object.keys` 순서에 의존하지 않는다.
  - 출처: `ARCH-08`, `GDD §2-5`, `OQ-111`(소방 자리 유지) · 상태: 구현 (`assignJobs`)
- **`WLD-43` 할당** — 3단계에서 `colonistIds` 순으로, 생존·비행동불능이고 작업이 없는 정착민에게 최우선 후보 1개를 주고 즉시 예약한다(다음 정착민은 그 예약을 본다). 경로는 `findPathToAny`로 계산한다.
  - 출처: `ARCH-08` · 상태: 구현 (`assignJobs`, `stepWorld` 3단계)
- **`WLD-44` 운반량** — 운반: `min(아이템 개수, carryCapacity [T 75])`, 남은 개수는 같은 아이템에 남는다. 투입: `RESOURCE_IDS` 순으로 모자란 첫 자원 `r`에 대해 `min(모자란 양, carryCapacity, 창고[r] − 진행 중 투입 예약량[r])`. 진행 중 투입 예약량 = 해치로 가는 중인 투입 작업들의 `amount` 합.
  - 출처: `해석(이 PR)` · 상태: 구현 (`assignJobs`, `runColonistActions`)
- **`WLD-45` 한 틱에 이동 또는 작업** — 4단계에서 정착민마다 ① 경로가 남아 있으면 이동(`WLD-31`)하고, 이동으로 경로가 비면 같은 틱에 도착 처리 ② 틱 시작부터 경로가 비어 있고 이동형 단계(`travel`·`toStorage`·`toSite`·`toItem`·`move`)면 곧바로 도착 처리(할당 시 이미 목적지에 있던 경우) ③ 틱 시작부터 경로가 비어 있고 `work` 단계면 작업 진척 1회(`workDone += 작업 속도`), `workDone ≥ 필요 작업량`(`MAP-25`)이면 완료. 도착 처리: `travel → work` 전환(진척은 다음 틱부터), 운반·투입은 집기/넣기와 다음 구간 경로 계산(`WLD-48`, `WLD-49`), `move`는 작업 종료. 도착 처리한 틱에는 더 움직이지 않는다.
  - 출처: `ARCH-06`(4단계), `해석(이 PR)` · 상태: 구현 (`runColonistActions`, `stepWorld` 4단계)
- **`WLD-46` 작업 속도** — `max(minWorkSpeed [T 0.1], skillSpeedByLevel[레벨] × (1 + Σ% 보정) × capacities.manipulation × capacities.consciousness)`. `skillSpeedByLevel` `[T]` 11칸 = `0.20 + 0.16 × 레벨`(0레벨 0.20 → 5레벨 1.00 → 10레벨 1.80). 1주차 `Σ% 보정 = 0`.
  - 출처: `OQ-105`(2026-11-30), `ARCH-11` · 상태: 구현 (`getWorkSpeed`)
- **`WLD-47` 수확 완료** — `completeHarvest`(`MAP-26`) 산출을 `RESOURCE_IDS` 순으로 대상 타일에 자원별 바닥 아이템 1묶음씩(개수 > 0만) 떨어뜨린다. 예약 해제, 작업 종료, `harvestCompleted` 이벤트.
  - 출처: `GDD §1`, `해석(이 PR)` · 상태: 구현 (`runColonistActions`)
- **`WLD-48` 운반** — 아이템 타일 도착 → 집기(아이템 예약 해제, `reservedKey = null`) → 해치로 경로 → 도착 시 창고에 넣기, 작업 종료, `itemsStored` 이벤트.
  - 출처: 사용자 지시(바닥 드롭 → 쉘터 내장 창고) · 상태: 구현 (`runColonistActions`)
- **`WLD-49` 자원 투입** — 해치 도착 → 창고에서 `min(예약량, 창고 잔량)` 꺼내 들기(0이면 작업 취소) → 대상 이웃으로 경로 → 도착 시 `blueprint.delivered`에 더하기, 예약 해제, 작업 종료.
  - 출처: `해석(이 PR)` · 상태: 구현 (`runColonistActions`)
- **`WLD-50` 건설 완료** — `completeBlueprint`(`MAP-27`), 밀어내기(`WLD-33`), 예약 해제, 작업 종료, `structureCompleted` 이벤트.
  - 출처: `해석(이 PR)` · 상태: 구현 (`runColonistActions`, `completeBlueprint`)
- **`WLD-51` 예약 해제 불변식** — 다음 경우 그 정착민의 **모든 예약을 즉시 해제**하고 `job = null`, 경로 비우기, 들고 있던 자원은 현재 타일에 바닥 아이템으로 떨어뜨린다: 쓰러짐·사망(5단계), 이동 명령, 대상 소멸(청사진·지정 취소·Undo, 아이템 밀어내기), 경로 막힘(`WLD-32`), 밀어내기(`WLD-33`), 제거(`removeColonist`). **매 틱 끝 불변식:** 예약표의 모든 정착민은 생존·비행동불능이고 그 작업의 `reservedKey`가 그 키다.
  - 출처: `ARCH-08` · 상태: 구현 (`cancelJob`)
- **`WLD-52` 이동 명령** — `moveColonist { colonistId, x, y }`: 대상 타일이 격자 안·통과 가능·같은 연결 영역이어야 한다(아니면 `commandRejected`). 기존 작업 취소(`WLD-51`) 후 `move` 작업으로 경로를 따라가고, 도착하면 작업 종료(다음 틱부터 자동 작업 복귀).
  - 출처: 사용자 지시, `ARCH-08` · 상태: 구현 (`applyCommands`)

### 4-6. 건강 연동

- **`WLD-60` 출혈 진행** — 4단계 끝에 생존 정착민마다 `advanceHealth(hours = 1 / ticksPerGameHour)`. 출혈 속도 0이고 혈액 손실 0이면 건너뛰어 같은 객체를 유지한다(`ARCH-03`).
  - 출처: `HLT-09~12`, `ARCH-04` · 상태: 구현 (`stepWorld` 4단계)
- **`WLD-61` 쓰러짐·사망 처리** — 5단계에서 `evaluateHealth(context = { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null })`. 이전 `lifeById`와 비교해 `incapacitated`로 바뀌면 `colonistIncapacitated`, `dead`로 바뀌면 `colonistDied`(원인 목록 포함), 그리고 `WLD-51` 해제. 3·4단계는 그 시점 평가가 생존·비행동불능인 정착민만 처리한다.
  - 출처: `HLT-15~18`, `ARCH-08` · 상태: 구현 (`stepWorld` 5단계)
- **`WLD-62` 디버그 피해** — `debugDamageColonist { colonistId, part, amount }` → `applyDamage(…, traits = [])`.
  - 출처: `GDD §6-4`(디버그 패널) · 상태: 구현 (`applyCommands`)

### 4-7. 맵 연동 · 창고

- **`WLD-70` Dirty 재계산** — 시뮬레이션되는 틱마다 2단계와 6단계에서 `map.gridDirty`면 `computeRooms`(`MAP-40`)와 `nav`(`passable` = `MAP-30`, `moveCost` = `1 / tileSpeed`, `regionByTile` = `PTH-06`)를 다시 만들고 `gridDirty = false`. 6단계 재생성 덕분에 1틱 이상 진행한 `stepWorld`의 반환 월드는 **항상 `gridDirty = false`**(틱 경계의 파생 캐시는 언제나 현재 맵과 일치)이고, 2단계는 명령이나 외부 구성으로 더러워진 채 들어온 월드만 처리한다. 재계산 횟수는 맵 변경 1회당 1회로 이전과 같다(시점만 다음 틱 2단계 → 같은 틱 6단계).
  - 출처: `ARCH-09`, `MAP-41`, `해석(PR-B)`(6단계 재생성 — 세이브에서 캐시를 빼도 `WLD-83` 100% 유지) · 상태: 구현 (`stepWorld` 2·6단계, `buildNav`)
- **`WLD-71` 청사진 취소 환급** — 취소된 청사진의 `delivered`는 `RESOURCE_IDS` 순으로 청사진 타일에 바닥 아이템으로 떨어뜨린다. 그 청사진을 예약한 작업은 취소(`WLD-51`).
  - 출처: `해석(이 PR)` · 상태: 구현 (`applyCommands`)
- **`WLD-90` 쉘터 내장 창고** — 자원 `wood`·`stone`·`steel`·`parts`. 시작량 `[T]`(`worldConfig.startingStorage`). `debugAddResource { resource, amount }`는 `max(0, 현재 + amount)`.
  - 출처: `GDD §1`(초기 내장 창고), `GDD §3-1`, `해석(이 PR)`(1주차 자원 4종·시작량) · 상태: 구현 (`createWorld`, `applyCommands`)

### 4-8. 세이브 (`ARCH-13`)

- **`WLD-80` 평면 상태 (저장 상태 기준)** — 평면 JSON 규칙은 **저장 상태**(`SaveFile` = `serializeWorld` 결과)에 적용된다: `JSON.parse(JSON.stringify(save))`로 손실 없이 복원되고 `undefined`·`Map`·`Set`·`class`·함수·`NaN`·`Infinity`를 쓰지 않는다(빈 값은 `null`). **저장하지 않는 파생 캐시**(`nav`, `map.roomIdByTile`, `map.rooms` — 로드 시 저장 상태에서 결정론적으로 재생성)는 이 규칙의 대상이 아니며 성능상 필요하면 향후 TypedArray(`Uint8Array`·`Int32Array` 등)를 허용한다(현재 구현은 일반 배열). 저장 필드는 계속 평면 JSON만 쓴다.
  - 출처: `ARCH-13`, 디렉터 지시(PR-D 2026-12-02 `🔴4 A` 1단계: 평면 JSON = 저장 상태, 파생 캐시 TypedArray 허용) · 상태: 구현 (`WorldState` 저장 필드 전체 — 평면 구조 유지)
- **`WLD-81` 세이브 파일 v3 (파생 캐시 제외 + 맵 레이어 압축 + `seed`)** — `serializeWorld(world) = { schemaVersion: 3, world: SavedWorld }`. `SavedWorld` = `WorldState`에서 **파생 캐시 3종**(`nav`, `map.roomIdByTile`, `map.rooms`)을 빼고, `map.terrain`·`map.objects`는 **RLE**, `map.structures.{building,floor,roof}`는 **희소 Record**로 바꾼 것이다. 나머지 필드(`seed`, `map.gridDirty` 포함)는 값 그대로다. `CURRENT_SCHEMA_VERSION = 3`.
  - **RLE(`RleLayer`)** = `{ values, runs }`: row-major 순서로 `values[k]`를 `runs[k]`번 반복. 정규형: `values.length = runs.length`, 모든 run은 정수 `≥ 1`, 인접 값은 항상 다르다(`!==` — `null` 연속도 1 run), run 합 = `width × height`. `encodeRle([]) = { values: [], runs: [] }`.
  - **희소 레이어(`SparseLayer`)** = `{ "<타일 인덱스>": 구조물 ID }`를 `null`이 아닌 칸만, 타일 인덱스 오름차순으로 기록한다.
  - **예산:** 160×120 맵(`MAP-01`) 세이브 JSON **150KB 이하** — 후반 기지 기준(해치 주변 50×50: 6칸 격자 벽·문 + 바닥 + 지붕 전면, 정착민 8명, 바닥 아이템 60묶음). 실측(PR-D 본문 표): 새 맵 약 48KB, 후반 기지 약 110KB. v2 형식이었다면 160×120 새 맵만으로 약 554KB(500KB 초과)라 레이어를 압축한다.
  - 출처: `ARCH-13`, `GDD §6-4`(버전 번호 포함 스냅샷), 디렉터 지시(PR-B: 500KB 초과 시 `nav` 제외 → PR-D `🔴1 A`: `terrain`·`objects` RLE, `structures` 희소 Record, `seed` 저장, 예산 150KB), `해석(PR-B)`(방 캐시 동반 제외), `해석(PR-D)`(RLE `{ values, runs }` 두 배열 형식 · 정규형 · 후반 기지 예산 시나리오) · 상태: 구현 (`serializeWorld`, `encodeRle`)
- **`WLD-82` 마이그레이션 · 디코딩 · 캐시 복원** — `migrateSave(raw)`: 객체가 아니거나 `schemaVersion`이 1 이상의 정수가 아니면 `Error('invalidSave')`, 현재보다 크면 `Error('unsupportedSchemaVersion')`, 작으면 버전별 변환을 차례로 적용한다. 각 변환은 `N → N+1` 한 단계이며 결과의 `schemaVersion`은 `N+1`(현재 버전 상수가 아님)이다. 변환을 마친 뒤 `world` 또는 `world.map`이 평범한 객체(배열·`null` 아님)가 아니면 `Error('invalidSave')`. 등록된 변환:
  - **v1 → v2** = ① `world.nav`·`world.map.roomIdByTile`·`world.map.rooms` 삭제. ② **`ruinClusterByTile` 백필:** `world.map.ruinClusterByTile`이 평범한 객체가 아니면(1주차 세이브에는 없음) `map.objects[i] === 'ruin'`인 타일을 **8방향(체비셰프 거리 1) 연결 성분**으로 묶고, 성분의 가장 작은 타일 인덱스 오름차순으로 id `0, 1, 2, …`를 붙여 성분의 모든 타일에 `ruinClusterByTile["<i>"] = id`를 기록한다(`MAP-08` 불변식 "키 = 폐허 타일 전체" 유지). 평범한 객체로 이미 있으면 그대로 둔다. 백필할 때 `map.width`·`map.height`가 1 이상의 정수가 아니거나 `map.objects`가 길이 `width × height`인 배열이 아니면 `Error('invalidSave')`.
  - **v2 → v3** = ① `world`·`world.map`(평범한 객체), `map.width`·`map.height`(1 이상 정수), `map.terrain`·`map.objects`·`map.structures.{building,floor,roof}`(길이 `width × height` 배열, `map.structures`는 평범한 객체)를 검사해 하나라도 어긋나면 `invalidSave`. ② `terrain`·`objects`를 RLE로, 구조물 3레이어를 희소 Record로 바꾼다(`WLD-81`). ③ **`seed` 백필(`WLD-84` 도우미):** `world.seed`가 없을 때만 원래 월드 시드를 **정확히 복원**한다 — v1·v2 시점에는 `combat` 스트림(`WLD-03` k = 1)을 한 번도 소비하지 않으므로(§7) `seed = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0`. 이때 `rng.combat.s`가 `[0, 2³²)` 정수가 아니면 `invalidSave`. 이미 있는 `seed`는 그대로 둔다.
  - **체인 이후 공통 정규화(`WLD-84`)** = `world.seed`가 `[0, 2³²)` 정수가 아니거나 `world.rng`가 평범한 객체가 아니면 `invalidSave`. `RNG_STREAM_IDS` 중 `world.rng`에 없는 스트림은 `createRngStreams(world.seed)`의 같은 스트림(처음 상태)으로 채운다.
  - `deserializeSave(raw, config)` = `migrateSave` 후 **디코딩**: `terrain`·`objects` = `decodeRle(레이어, width × height)` — 평범한 객체·`values`/`runs` 같은 길이 배열·모든 run 정수 `≥ 1`·run 합 = 칸 수가 아니면 `invalidSave`(인접 같은 값은 허용). 구조물 3레이어 = 길이 `width × height`의 `null` 배열에 희소 키를 채운 것 — `map.structures` 또는 레이어가 평범한 객체가 아니거나 키가 `[0, width × height)` 타일 인덱스의 10진 문자열이 아니면 `invalidSave`. 그다음 파생 캐시 재생성: `map = { ...디코딩 map, ...computeRooms(디코딩 map) }`(`gridDirty`는 저장값 유지), `nav = buildNav(map, config)`. 실패는 `migrateSave`·`decodeRle`와 같은 `Error`로 던진다.
  - 출처: `ARCH-13`, `해석(PR-B)`(config 주입 — `nav`·방 판정이 설정에 의존), PR #11 Antigravity 독립 검수(1주차 v1 세이브 `ruinClusterByTile` 백필 · 손상 맵 `invalidSave` · 변환 결과 버전 `N+1`), `해석(PR-B 검수 반영)`(8방향 성분 · 최소 타일 인덱스 순 id), 디렉터 지시(PR-D `🔴1 A`: `v1 → v2 → v3` 체인 유지 · 실세이브 회귀), `해석(PR-D)`(`combat` 스트림으로 시드 복원 · 디코딩 시점 검증 · 비정규 RLE 허용) · 상태: 구현 (`migrateSave`, `decodeRle`, `deserializeSave`)
- **`WLD-83` 왕복 결정론** — 임의 틱의 월드를 직렬화 → JSON 왕복 → 역직렬화한 뒤 같은 명령으로 진행하면 원본 진행과 상태·이벤트가 100% 같다. `WLD-70` 6단계 재생성으로 `stepWorld`가 만든 월드는 틱 경계에서 캐시가 항상 최신이므로, 캐시를 다시 만든 복원 월드는 원본과 **깊은 동등**(`toEqual`)이다 — 맵 변경 직후 틱에 저장해도 같다. 구 버전(v1·v2) 실세이브도 v3로 올린 뒤 다시 저장·불러오기해 같은 진행을 보장한다.
  - 출처: `ARCH-13`, 사용자 지시, 디렉터 지시(PR-D: 1주차 v1 + 1.5주차 v2 실세이브 왕복·마이그레이션·틱 진행 회귀) · 상태: 구현 (`serializeWorld`, `deserializeSave`)
- **`WLD-84` 구 세이브 기본값 채우기 표준 · 새 난수 스트림 파생** — 구 세이브에 없는 필드는 마이그레이션마다 임의 코드로 채우지 않고 **표준 도우미** `fillSaveDefaults(value, defaults)`로 채운다: `value`의 얕은 복사본에서 `defaults`의 키 중 `value`에 없거나 값이 `undefined`인 키만 기본값을 넣는다(`null`·`0`·`false`·객체 등 기존 값 유지, 깊은 병합 없음, 입력 불변). **새 난수 스트림 규칙:** 앞으로 `RNG_STREAM_IDS`에 스트림이 추가되면, 그 스트림이 없는 구 세이브는 로드 시 저장된 `world.seed`에서 `createRngStreams(seed)[id]`(소비 전 처음 상태)로 결정론적으로 파생한다(`WLD-82` 체인 이후 공통 정규화). 이미 있는 스트림(소비된 `mapGen` 등)은 절대 다시 만들지 않는다.
  - 출처: 디렉터 지시(PR-D `🔴1 A`: 기본값 채우기 마이그레이션 도우미 표준화 · 새 스트림 `seed` 파생), `해석(PR-D)`(얕은 채우기 · `undefined` = 없음 취급 · 처음 상태로 파생) · 상태: 구현 (`fillSaveDefaults`, `migrateSave`)

### 4-9. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 두 정착민이 같은 대상을 원함 | `colonistIds` 앞 정착민이 예약, 뒤 정착민은 다음 후보 | `WLD-43` |
| 같은 틱에 피해 명령으로 쓰러짐 + 작업 진행 | 3·4단계에서 제외, 5단계에서 예약 해제 | `WLD-61` |
| 같은 틱에 이동 도착 + 작업 | 도착 처리만, 작업 진척은 다음 틱 | `WLD-45` |
| 일시정지 + 디버그 스킵 | 정규 틱 생략, 스킵 틱 n회는 진행 | `WLD-14` |
| 사망과 행동불능 동시 | 사망(`colonistDied`)만 | `HLT-18` |

## 5. 수식

```
v(tick)       = baseTilesPerTick × (1 − painPenalty.moveSpeed) × moving × tileSpeed(path[0])   (타일/틱)
workSpeed     = max(minWorkSpeed, skillSpeedByLevel[level] × (1 + Σpct) × manipulation × consciousness)
skillSpeed(L) = 0.20 + 0.16 × L                     (L = 0..10, config 표로 저장)
bleedHours    = 1 / ticksPerGameHour                (게임시간/틱)
deliverAmount = min(cost[r] − delivered[r], carryCapacity, storage[r] − claimed[r])
streamSeed(k) = (worldSeed ^ imul(k + 1, 0x9E3779B9)) >>> 0
seed (v2 → v3 복원) = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0       (combat = k 1, v1·v2에서 미소비)
t (달력)       = tick + startHour × ticksPerGameHour,   D = hoursPerGameDay × ticksPerGameHour
day / hour / minute = ⌊t / D⌋ + 1 / ⌊(t mod D) / ticksPerGameHour⌋ / ⌊((t mod D) mod ticksPerGameHour) × 60 / ticksPerGameHour⌋
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 비고 |
|---|---|---|---|---|---|
| 1게임시간 | `[F]` | 375 | 틱 | `worldConfig.ticksPerGameHour` | `ARCH-04` |
| 1게임일 | `[F]` | 24 | 게임시간 | `worldConfig.hoursPerGameDay` | `WLD-16`, 디렉터 확정(PR-D, `hostConfig`에서 이동) |
| 1일차 시작 시각 | 디렉터 확정 `[T 6]` | 6 | 시(0~23) | `worldConfig.startHour` | `WLD-16`(06:00 아침 시작) |
| 1× 실시간초 | `[F]` | 10 | 틱 | `worldConfig.ticksPerRealSecond1x` | `ARCH-04` |
| 배속 | `[F]` | 1, 3, 6, 12 | 배 | `worldConfig.speedOptions` | `GDD §6-3`, 2026-12-01 개정(`10× → 12×`) |
| 시작 정착민 | `[F]` | 3 | 명 | `worldConfig.colonistCount` | 사용자 지시 |
| 시작 창고 (목재/석재/강철/부품) | `[T 20 / 20 / 20 / 4]` | | 개 | `worldConfig.startingStorage` | 해석 |
| 기본 이동 속도 | `[T 2.5]` | 0.25 | 타일/틱 | `movementConfig.baseTilesPerTick` | `OQ-109` |
| 작업 속도 표 | `[T]` | 0.20 + 0.16 × L | 배 | `workConfig.skillSpeedByLevel` | `OQ-105` |
| 작업 속도 하한 | `[T 0.1]` | 0.1 | 배 | `workConfig.minWorkSpeed` | `OQ-105` |
| 운반 용량 | `[T 75]` | 75 | 개 | `workConfig.carryCapacity` | 해석 |
| 기본 우선순위 | `[T 3]` | 3 | 1~4 | `workConfig.defaultPriority` | 해석 |
| 시작 스킬 레벨 | `[T 3~6]` | | 레벨 | `workConfig.startingSkillLevel` | 해석(`OQ-104` 스트림) |
| 작업 열 순서 | `[F]` | 11종 | — | `workConfig.workTypeOrder` | `GDD §2-5` |
| 세이브 크기 예산 | 디렉터 확정 | 150 | KB (JSON) | — (테스트 상수) | `WLD-81`, 후반 기지 기준(PR-D) |

## 7. 난수 사용처 (`ARCH-05`)

| 사용처 | 범위 | 분포 | 스트림 | 추첨 시점 | 근거 |
|---|---|---|---|---|---|
| 맵 생성 전체 | [`map.md`](map.md) §7 | | `mapGen` | 월드 생성 시 | `MAP-04` |
| 시작 정착민 스킬 | 3~6 | 정수 균등 | `mapGen` | 월드 생성 시 정착민·스킬 순 1회씩 | `WLD-20` |

- 1주차 틱 진행(이동·작업·운반)은 난수를 쓰지 않는다. `combat`·`storyteller`·`wildlife`·`social` 스트림은 생성만 하고 소비하지 않는다(그래서 v2 → v3 마이그레이션이 `combat` 상태에서 월드 시드를 정확히 복원한다 — `WLD-82`). 이 중 하나를 처음 소비하는 PR은 `WLD-82` 시드 복원식의 전제(“v1·v2 세이브 = 미소비”)가 바뀌지 않는지 확인한다(이미 저장된 v1·v2 파일만 대상이므로 영향 없음).
- 구 세이브에 없는 새 스트림은 로드 시 `createRngStreams(world.seed)`의 처음 상태로 파생한다(`WLD-84`).

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 |
|---|---|---|
| 도달 불가 대상(바위 언덕 안쪽 타일) | 후보에서 제외 — 바깥쪽부터 채굴되면 후보가 된다 | `WLD-41` |
| 창고 자원이 디버그로 줄어 투입 예약량보다 적음 | 있는 만큼만 꺼냄, 0이면 작업 취소 | `WLD-49` |
| 지붕(비용 없음) 청사진 | 투입 단계 없이 곧바로 건설 후보 | `WLD-41`, `MAP-20` |
| 아이템 개수 > 운반 용량 | 용량만큼 옮기고 나머지는 남김 | `WLD-44` |
| 쓰러진 정착민이 자원을 들고 있음 | 그 타일에 떨어뜨림(다른 정착민이 운반) | `WLD-51` |
| 투입 1구간(해치행) 중 청사진이 벽으로 봉쇄됨 | 해치 도착 시 2구간 경로가 없고 이미 대상 이웃에 있지도 않으면 창고에서 꺼내지 않고 작업 취소 — 벽 너머 원격 투입 없음 | `WLD-32`, `WLD-49`, `WLD-51` |
| 운반 1구간(아이템행) 중 해치가 벽으로 봉쇄됨 | 아이템 도착 시 해치까지 경로가 없고 이미 해치 위도 아니면 집지 않고 작업 취소 — 바닥 아이템 유지, 원격 입고 없음 | `WLD-32`, `WLD-48`, `WLD-51` |
| 이동 명령 좌표가 정수가 아님(NaN 포함) | 격자 타일이 아니므로 `outOfBounds` 거부 | `WLD-52` |
| 이동 명령 시점 `nav`가 낡아 정착민 타일이 연결 영역 없음(-1) | 같은 연결 영역이 아니므로 `unreachable` 거부. 단 `stepWorld`가 만든 월드는 틱 경계에서 `nav`가 항상 최신(`WLD-70` 6단계)이라 이 경우는 외부에서 더러운 월드를 넣었을 때만 생긴다 | `WLD-52`, `WLD-70` |
| 맵 변경(완공·수확) 직후 틱에 저장 | 같은 틱 6단계에서 캐시가 재생성된 뒤 저장되므로 복원 월드 = 원본, 다음 틱 명령도 같은 `nav`로 판정 | `WLD-70`, `WLD-83` |
| v1 세이브(캐시 포함) 불러오기 | v1 → v2 변환으로 캐시 삭제 후 현재 맵에서 재계산 | `WLD-82` |
| 1주차 v1 세이브(`ruinClusterByTile` 없음, 56×56) 불러오기 | 폐허 타일의 8방향 연결 성분마다 군락 id를 백필 → 군락 조회(`MAP-15`)·수확 완료(`MAP-26`)·틱 진행이 정상 동작. 1주차 폐허 조각은 서로 떨어져 놓였으므로 보통 조각 1개 = 군락 1개(1주차 픽스처: 폐허 25칸 → 군락 10개) | `WLD-82`, `MAP-08` |
| `world` 또는 `world.map`이 객체가 아닌 손상 세이브 | 캐시 재계산 전에 `invalidSave` — 원시 `TypeError`로 새지 않음 | `WLD-82` |
| 1.5주차 v2 실세이브(128×128, `seed` 없음) 불러오기 | v2 → v3: 레이어 압축 + `combat` 스트림에서 시드 복원(픽스처 = 시드 1). 맵 크기는 저장값(128×128) 그대로 — 현재 설정(160×120)으로 다시 만들지 않는다 | `WLD-82`, `WLD-84` |
| 스트림이 일부 빠진 세이브 | 빠진 스트림만 `createRngStreams(seed)` 처음 상태로 채우고 나머지는 저장값 유지 | `WLD-84` |
| RLE run 합이 칸 수와 다르거나 희소 키가 범위 밖인 v3 세이브 | `migrateSave`는 통과(디코딩 전), `deserializeSave`가 `invalidSave` | `WLD-82` |
| 틱 0 표시 | 1일차 06:00. 1일차는 18시간 뒤 자정에 끝나고 첫 자동 저장도 그때 | `WLD-16` |

## 9. 수용 테스트 목록

> 검수관(`REV-02`)이 이 표로 규칙 ID ↔ 테스트를 대조한다.

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 createRng normalizes the seed to uint32` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 known-answer values for seed 12345 (pins the algorithm)` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 known-answer value for seed 0` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 is pure: same input state gives the same draw, input not mutated` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 values stay in [0, 1)` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 state survives a JSON round trip` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextInt = min + floor(f * (max - min + 1)) and consumes exactly one draw` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextInt covers both inclusive ends` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextInt with min === max returns min` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextInt throws RangeError on invalid ranges` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextChance = f < p and consumes exactly one draw` | ✅ 커버 |
| `WLD-03` | `rng.test.ts` › `WLD-03 domain streams` › `WLD-03 has exactly the five streams in order` | ✅ 커버 |
| `WLD-03` | `rng.test.ts` › `WLD-03 domain streams` › `WLD-03 stream seeds = (seed ^ imul(k + 1, 0x9E3779B9)) >>> 0 (known answers for seed 42)` | ✅ 커버 |
| `WLD-03` | `rng.test.ts` › `WLD-03 domain streams` › `WLD-03 streams are distinct and deterministic` | ✅ 커버 |
| `WLD-03` | `rng.test.ts` › `WLD-03 domain streams` › `WLD-03 drawing from one stream does not change another` | ✅ 커버 |
| `WLD-04` | `rng.test.ts` › `WLD-04 no nondeterministic calls in src/sim` › `WLD-04 no Math.random / Date.now / performance.now calls in simulation sources` | ✅ 커버 |
| `WLD-10` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-10/13 one step = one tick; events carry the simulated tick and a cause key` | ✅ 커버 |
| `WLD-10` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-10 pause: commands still apply, simulation and tick do not advance` | ✅ 커버 |
| `WLD-11` | — | ❌ 미커버 (사유: 6단계 순서의 전용 테스트 없음 — 전 틱 테스트가 순서를 전제) |
| `WLD-12` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-12 debug commands: add resource (clamped at 0), unknown colonist rejected` | ✅ 커버 |
| `WLD-13` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-10/13 one step = one tick; events carry the simulated tick and a cause key` | ✅ 커버 |
| `WLD-14` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-14 debugSkipTicks simulates n extra ticks (also while paused)` | ✅ 커버 |
| `WLD-15` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-15 setSpeed accepts only speedOptions and never changes simulation results` | ✅ 커버 |
| `WLD-16` | `world.test.ts` › `WLD-16 game calendar` › `WLD-16 one game day = hoursPerGameDay x ticksPerGameHour` | ✅ 커버 |
| `WLD-16` | `world.test.ts` › `WLD-16 game calendar` › `WLD-16 tick 0 is day 1 at startHour:00; the day rolls over at 00:00` | ✅ 커버 |
| `WLD-16` | `world.test.ts` › `WLD-16 game calendar` › `WLD-16 startHour 0 starts at midnight; the formula only shifts by startHour hours` | ✅ 커버 |
| `WLD-16` | `clock.test.ts` › `game calendar & autosave boundary (reuses the WLD-16 simulation calendar)` › `getGameTime is the simulation calendar: day 1 starts at startHour, days roll over at 00:00` | ✅ 커버 |
| `WLD-16` | `clock.test.ts` › `game calendar & autosave boundary (reuses the WLD-16 simulation calendar)` › `autosaveDue when a frame crosses a calendar-day boundary that is a multiple of the autosave period` | ✅ 커버 |
| `WLD-16` | `runtime.test.ts` › `ARCH-04/12 game runtime (rAF loop)` › `onAutosave fires once when a frame crosses a game-day boundary` | ✅ 커버 |
| `WLD-20` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 initial state` | ✅ 커버 |
| `WLD-20` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 the seed is stored uint32-normalized and recreates every unconsumed stream` | ✅ 커버 |
| `WLD-20` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 map, then colonist skills (colonist order x SKILL_IDS order) come from the mapGen stream` | ✅ 커버 |
| `WLD-20` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 deterministic per seed, plain JSON` | ✅ 커버 |
| `WLD-21` | `world.test.ts` › `WLD-21/22 entity helpers` › `WLD-21 spawnColonist adds one id to every table` | ✅ 커버 |
| `WLD-21` | `world.test.ts` › `WLD-21/22 entity helpers` › `WLD-21 removeColonist leaves no ghost data and releases its reservation` | ✅ 커버 |
| `WLD-22` | `world.test.ts` › `WLD-21/22 entity helpers` › `WLD-22 colonist tile = floor of the continuous position` | ✅ 커버 |
| `WLD-30` | `world.test.ts` › `WLD-30/46 derived speeds (ARCH-11)` › `WLD-30 move speed = base x (1 - pain) x moving x tile speed` | ✅ 커버 |
| `WLD-30` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-30/31 walks 6 tiles at 0.25 tiles/tick and arrives on tick 24` | ✅ 커버 |
| `WLD-31` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-30/31 walks 6 tiles at 0.25 tiles/tick and arrives on tick 24` | ✅ 커버 |
| `WLD-32` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-32 re-paths around a wall completed on its route` | ✅ 커버 |
| `WLD-32` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `deliver: blueprint sealed off during the trip to the hatch -> no remote delivery, storage kept, job cancelled` | ✅ 커버 |
| `WLD-32` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `haul: hatch sealed off during the trip to the item -> no remote storing, item kept, job cancelled` | ✅ 커버 |
| `WLD-33` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-33 completing a wall pushes colonists and items off its tile` | ✅ 커버 |
| `WLD-40` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-43/45 one target -> only c1 reserves it; already at storage -> withdraws the same tick` (키 `blueprint:building:<i>` 검증) | ⚠ 간접 커버 |
| `WLD-41` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-41/44 delivery uses the first missing resource that storage can supply (regression)` | ✅ 커버 |
| `WLD-41` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-41 a roof (no cost) goes straight to building` | ✅ 커버 |
| `WLD-41` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-41 skill hurdle: colonists below it never build` | ✅ 커버 |
| `WLD-42` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-42/43 three targets: colonistIds order, nearest first, one each` | ✅ 커버 |
| `WLD-42` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-42 work type order: construction beats growing even when the tree is nearer` | ✅ 커버 |
| `WLD-42` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-42 priorities: 1 before 3, and 0 disables the work type` | ✅ 커버 |
| `WLD-43` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-43/45 one target -> only c1 reserves it; already at storage -> withdraws the same tick` | ✅ 커버 |
| `WLD-43` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-42/43 three targets: colonistIds order, nearest first, one each` | ✅ 커버 |
| `WLD-44` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-44 delivery amount is limited by available storage` | ✅ 커버 |
| `WLD-44` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-41/44 delivery uses the first missing resource that storage can supply (regression)` | ✅ 커버 |
| `WLD-44` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-44 hauling takes at most carryCapacity and leaves the rest` | ✅ 커버 |
| `WLD-45` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-43/45 one target -> only c1 reserves it; already at storage -> withdraws the same tick` | ✅ 커버 |
| `WLD-45` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-45/47/48 chop -> work ticks per OQ-105 -> wood dropped -> hauled into storage` | ✅ 커버 |
| `WLD-46` | `world.test.ts` › `WLD-30/46 derived speeds (ARCH-11)` › `WLD-46 work speed = max(min, table[level] x manipulation x consciousness)` | ✅ 커버 |
| `WLD-47` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-45/47/48 chop -> work ticks per OQ-105 -> wood dropped -> hauled into storage` | ✅ 커버 |
| `WLD-48` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-45/47/48 chop -> work ticks per OQ-105 -> wood dropped -> hauled into storage` | ✅ 커버 |
| `WLD-48` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `haul: hatch sealed off during the trip to the item -> no remote storing, item kept, job cancelled` | ✅ 커버 |
| `WLD-48` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `haul: an item on the hatch tile is still stored without moving` | ✅ 커버 |
| `WLD-49` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-49/50/70 deliver -> build -> structure completed -> nav rebuilt next tick` | ✅ 커버 |
| `WLD-49` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `deliver: blueprint sealed off during the trip to the hatch -> no remote delivery, storage kept, job cancelled` | ✅ 커버 |
| `WLD-49` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `deliver: a blueprint next to the hatch is still delivered from the hatch without moving` | ✅ 커버 |
| `WLD-50` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-49/50/70 deliver -> build -> structure completed -> nav rebuilt next tick` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 incapacitation releases reservations and drops the carried stack` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 death releases reservations` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/52 a move order cancels the job and drops what it carries` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/71 cancelBlueprints and undo cancel jobs that reserve them` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51 cancelDesignations cancels the harvest job` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `deliver: blueprint sealed off during the trip to the hatch -> no remote delivery, storage kept, job cancelled` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `haul: hatch sealed off during the trip to the item -> no remote storing, item kept, job cancelled` | ✅ 커버 |
| `WLD-52` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/52 a move order cancels the job and drops what it carries` | ✅ 커버 |
| `WLD-52` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-52 moveColonist rejections` | ✅ 커버 |
| `WLD-60` | `world.test.ts` › `WLD-60 bleeding` › `WLD-60 untended torso wound bleeds weight x lost HP per game hour (375 ticks)` | ✅ 커버 |
| `WLD-61` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 incapacitation releases reservations and drops the carried stack` | ✅ 커버 |
| `WLD-61` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 death releases reservations` | ✅ 커버 |
| `WLD-62` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 incapacitation releases reservations and drops the carried stack` (다리 피해 → 행동불능), `WLD-12 debug commands: add resource (clamped at 0), unknown colonist rejected` | ⚠ 간접 커버 |
| `WLD-70` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-49/50/70 deliver -> build -> structure completed -> caches rebuilt at the end of the same tick` | ✅ 커버 |
| `WLD-70` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-70 a world that enters a tick dirty is rebuilt in stage 2` | ✅ 커버 |
| `WLD-71` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/71 cancelBlueprints and undo cancel jobs that reserve them` | ✅ 커버 |
| `WLD-71` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-71 cancelling a blueprint drops its delivered resources on its tile` | ✅ 커버 |
| `WLD-80` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-80/82 JSON round trip restores an identical world` | ✅ 커버 |
| `WLD-81` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-81 serializeWorld v3: caches dropped, terrain / objects run-length encoded, structures sparse, the rest unchanged` | ✅ 커버 |
| `WLD-81` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-81 encodeRle is canonical; WLD-82 decodeRle inverts it and accepts non-canonical runs` | ✅ 커버 |
| `WLD-81` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-81 160x120 save JSON stays within the 150KB budget (fresh map and a late-game base)` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 decodeRle rejects malformed layers with invalidSave` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 migrateSave rejects invalid and future saves` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 v1 and v2 saves (no seed) migrate along v1 -> v2 -> v3, recover the seed and load identically` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 v2 -> v3 recovers seed = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0 for any seed; an existing seed is kept` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-80/82 JSON round trip restores an identical world` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 caches are rebuilt from the saved map with the given config (gridDirty kept)` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82/84 invalid seeds, rng tables and v3 layers throw invalidSave` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 a real week-1 v1 save (no ruinClusterByTile) migrates with one cluster id per 8-connected ruin component` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 a loaded week-1 v1 save supports getRuinClusterTiles and completeHarvest (tree, ruin)` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 a loaded week-1 v1 save keeps simulating until its pending chop and deconstruct complete` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 corrupted saves (no map object, unusable v1 / v2 map) throw invalidSave` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82 a real week-1.5 v2 save (128x128, no seed) migrates to v3: seed recovered, layers compacted, the rest kept` | ✅ 커버 |
| `WLD-83` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82/83 the loaded week-1.5 v2 save round-trips through v3 and keeps simulating identically` | ✅ 커버 |
| `WLD-83` | `scenario.test.ts` › `week-1 integration scenario` › `WLD-83 save -> JSON -> load mid-scenario reproduces the following ticks exactly` | ✅ 커버 |
| `WLD-83` | `scenario.test.ts` › `week-1 integration scenario` › `WLD-83 saving on the tick a structure completes still reproduces the next ticks (incl. a move command)` | ✅ 커버 |
| `WLD-84` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-84 fillSaveDefaults fills only absent / undefined keys, shallowly, without mutating` | ✅ 커버 |
| `WLD-84` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-84 RNG streams missing from a save are derived from the seed; present streams are kept` | ✅ 커버 |
| `WLD-84` | `world.test.ts` › `WLD-80~84 save schema v3` › `WLD-82/84 invalid seeds, rng tables and v3 layers throw invalidSave` | ✅ 커버 |
| `WLD-90` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 initial state` (시작 창고), `WLD-12 debug commands: add resource (clamped at 0), unknown colonist rejected` (0 클램프) | ⚠ 간접 커버 |

**설정·아키텍처 테스트**

| 근거 | 테스트 | 상태 |
|---|---|---|
| `[F]` | `world.test.ts` › `config spec values` › `[F] world & work values` | ✅ 커버 |
| `[T]` | `world.test.ts` › `config spec values` › `[T] initial values (Claude proposal, 2026-11-30)` | ✅ 커버 |
| 디렉터 확정 | `world.test.ts` › `config spec values` › `WLD-16 calendar (director decision PR-D, 2026-12-02): [F] 24 game hours per day, [T] day 1 starts at 06:00` | ✅ 커버 |
| `OQ-105` | `world.test.ts` › `config spec values` › `OQ-105 work speed table = 0.20 + 0.16 x level (11 entries)` | ✅ 커버 |
| `ARCH-03` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `ARCH-03 an idle tick keeps unchanged tables by reference` | ✅ 커버 |
| `계약` | `world.test.ts` › `world module surface` › `implements the WorldApi contract` | ✅ 커버 |
| `계약` | `rng.test.ts` › `rng module surface` › `implements the RngApi contract` | ✅ 커버 |
| `ARCH-04/05` | `scenario.test.ts` › `week-1 integration scenario` › `ARCH-04/05 same seed + same commands -> identical worlds and events` | ✅ 커버 |
| `GDD §6-5` | `scenario.test.ts` › `week-1 integration scenario` › `seed 20261130: 3 colonists gather, haul and build one indoor room on their own` | ✅ 커버 |
| `GDD §6-5` | `scenario.test.ts` › `week-1 integration scenario` › `seed 7: 3 colonists gather, haul and build one indoor room on their own` | ✅ 커버 |

## 10. 미결 사항

| 항목 | 요약 | 영향 규칙 |
|---|---|---|
| `[T]` 초기값 | 시작 창고량·운반 용량·시작 스킬 범위·기본 우선순위 — 디렉터 확정 대기 | `WLD-20`, `WLD-44`, `WLD-90` |
| 작업 우선순위 변경 명령 | 1주차는 기본값 고정, 2주차 `AI` 명세에서 `SetWorkPriority`. 작업 자동 최적화는 4주차로 이관(2026-12-02 2주차 절단선) | `WLD-42` |
