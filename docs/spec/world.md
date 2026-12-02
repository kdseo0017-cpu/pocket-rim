# `WLD` — 월드 틱 · 시드 PRNG · 정착민 이동 · 작업 예약 · 운반 · 세이브 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `WLD` |
| 상태 | **초안 (1주차, 2026-11-30)** — `[T]` 초기값은 Claude 제안, 디렉터 확정 대기 · 코드 구현 완료(Draft PR 대기) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 6-1 (Command/Event), 6-3 (10 TPS·배속), 6-4 (단일 월드 상태·예약 잠금표·4방향 A*·버전 저장·디버그 패널), 6-5 (1주차), 2-1 (7대 스킬), 2-5 (작업 11종 순서·1~4 우선순위), 1 (쉘터 해치 내장 창고) |
| 코드 | `src/sim/rng/` (`types.ts`, `rng.test.ts` (17개)), `src/sim/world/` (`types.ts`, `world.test.ts` (43개), `scenario.test.ts` (4개, `it` 호출부 3개)), 설정 `src/data/worldConfig.ts`, `src/data/workConfig.ts` (+ `map.md`의 설정 3종, `healthConfig.ts`) |
| 관련 미결 질문 | 결정 완료: [`OQ-104`](OPEN_QUESTIONS.md#oq-104)(시작 스킬 스트림), [`OQ-105`](OPEN_QUESTIONS.md#oq-105), [`OQ-109`](OPEN_QUESTIONS.md#oq-109), [`OQ-111`](OPEN_QUESTIONS.md#oq-111)(`firefighting` 자리 예약) |

---

## 1. 범위

- **포함:** 결정론적 시드 PRNG와 도메인 스트림 5종, 10 TPS 고정 틱 `stepWorld`와 6단계 파이프라인, 직렬화 가능한 `SimCommand`·원인 키 `SimEvent`, 정착민 3명 생성·정규화 테이블·단일 생성/제거 헬퍼, 연속 좌표 이동, 예약 잠금표와 1주차 작업 루프(채굴·벌목·폐허 해체·철거·운반·자원 투입·건설), 쉘터 내장 창고, 출혈 진행과 쓰러짐·사망 시 예약 해제, Plain JSON 세이브 스키마 v1과 마이그레이션 골격.
- **제외:** 욕구·무드·일과표·온도·전력·식량(2주차), XP 획득과 감쇠(`OQ-104`, 2주차), 전투·징집(3주차), 작업 우선순위 UI 명령·자동 최적화(2주차), 렌더 보간(`src/render`).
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
| [`ARCH-13`](../ARCHITECTURE.md) | `WLD-80~83` |
| [`ARCH-17`](../ARCHITECTURE.md) | 이벤트·거부 사유는 키만, 표시 문자열 없음 |
| [`ARCH-18`](../ARCHITECTURE.md) | 작업 종류↔스킬↔작업 열은 `workConfig` 표로만 연결 |

## 3. 최소 상태 계약

> 정식 정의: `src/sim/rng/types.ts`, `src/sim/world/types.ts`.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `RngState.s` | Mulberry32 내부 상태 | uint32 | 저장 |
| `WorldState.tick` | 지금까지 진행한 틱 수 | 틱 | 저장 |
| `WorldState.paused` / `speed` | 일시정지 / 호스트용 배속(1·3·6·12) | — | 저장 |
| `WorldState.rng` | 스트림 5종 상태 | — | 저장 |
| `WorldState.map` | `MapState` ([`map.md`](map.md)) | — | 저장 |
| `WorldState.nav` | 이동 그래프 캐시(통과·진입 비용·연결 영역) | — | 파생(세이브 v2에서 제외, 로드 시 재계산 — `WLD-81/82`) |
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
  - 출처: `GDD §6-3`, `§4-3`, UX v2 개정(2026-12-01, [`UX_V1.md`](../UX_V1.md) `UX-06`) · 상태: 구현 (`applyCommands`; `worldConfig.speedOptions` `[1,3,6,12]` 코드 동기화는 `P0-02` PR에서 반영)

### 4-3. 월드 생성 · 엔티티

- **`WLD-20` 월드 생성** — `createWorld(seed, config)`: 스트림 생성(`WLD-03`) → `generateMap(rng.mapGen)`(`MAP-04`) → 같은 `mapGen` 스트림으로 정착민 `worldConfig.colonistCount` `[F 3]`명 생성: `c1, c2, c3` 순, 각자 `SKILL_IDS` 순서로 레벨 `[R workConfig.startingSkillLevel 3~6 · 정수 균등 · mapGen · 생성 시 1회]`. 위치 = 해치 타일 중심, 건강 = 최대, 우선순위 = 모든 작업 열 `workConfig.defaultPriority` `[T 3]`, 창고 = `worldConfig.startingStorage` `[T]`. 생성 직후 방·이동 그래프를 계산해 둔다(`gridDirty = false`).
  - 출처: 사용자 지시(정착민 3명), `OQ-104`(시작 스킬 `mapGen`), `GDD §1`(초기 내장 창고), `해석(이 PR)`(스킬 범위·초기 창고량) · 상태: 구현 (`createWorld`)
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

- **`WLD-80` 평면 상태** — `WorldState` 전체는 `JSON.parse(JSON.stringify(state))`로 손실 없이 복원된다: `undefined`·`Map`·`Set`·`class`·함수·`NaN`·`Infinity` 금지(빈 값은 `null`).
  - 출처: `ARCH-13` · 상태: 구현 (`WorldState` 전체 — 평면 구조 유지)
- **`WLD-81` 세이브 파일 v2 (파생 캐시 제외)** — `serializeWorld(world) = { schemaVersion: 2, world: SavedWorld }`. `SavedWorld` = `WorldState`에서 **파생 캐시 3종**(`nav`, `map.roomIdByTile`, `map.rooms`)을 뺀 것이며, 나머지 필드(`map.gridDirty` 포함)는 값 그대로다. `CURRENT_SCHEMA_VERSION = 2`. 128×128 맵(`MAP-01`)에서 v1(월드 전체) 세이브가 약 664KB로 디렉터 예산 **500KB**를 넘어 파생 캐시를 뺀다(`nav`만 빼면 약 516KB로 여전히 초과 → 방 캐시도 함께 제외). 실측값은 PR-B 본문 표.
  - 출처: `ARCH-13`, `GDD §6-4`(버전 번호 포함 스냅샷), 디렉터 지시(PR-B: 500KB 초과 시 `nav` 제외), `해석(PR-B)`(방 캐시 동반 제외) · 상태: 구현 (`serializeWorld`)
- **`WLD-82` 마이그레이션 · 캐시 복원** — `migrateSave(raw)`: 객체가 아니거나 `schemaVersion`이 1 이상의 정수가 아니면 `Error('invalidSave')`, 현재보다 크면 `Error('unsupportedSchemaVersion')`, 작으면 버전별 변환을 차례로 적용한다. 각 변환은 `N → N+1` 한 단계이며 결과의 `schemaVersion`은 `N+1`(현재 버전 상수가 아님)이다. 변환을 마친 뒤 `world` 또는 `world.map`이 평범한 객체(배열·`null` 아님)가 아니면 `Error('invalidSave')`. 등록된 변환:
  - **v1 → v2** = ① `world.nav`·`world.map.roomIdByTile`·`world.map.rooms` 삭제. ② **`ruinClusterByTile` 백필:** `world.map.ruinClusterByTile`이 평범한 객체가 아니면(1주차 세이브에는 없음) `map.objects[i] === 'ruin'`인 타일을 **8방향(체비셰프 거리 1) 연결 성분**으로 묶고, 성분의 가장 작은 타일 인덱스 오름차순으로 id `0, 1, 2, …`를 붙여 성분의 모든 타일에 `ruinClusterByTile["<i>"] = id`를 기록한다(`MAP-08` 불변식 "키 = 폐허 타일 전체" 유지). 평범한 객체로 이미 있으면 그대로 둔다. 백필할 때 `map.width`·`map.height`가 1 이상의 정수가 아니거나 `map.objects`가 길이 `width × height`인 배열이 아니면 `Error('invalidSave')`.
  - `deserializeSave(raw, config)` = `migrateSave` 후 저장된 맵에서 파생 캐시를 다시 만든 월드: `map = { ...저장 map, ...computeRooms(저장 map) }`(`gridDirty`는 저장값 유지), `nav = buildNav(map, config)`. 실패는 `migrateSave`와 같은 `Error`로 던진다.
  - 출처: `ARCH-13`, `해석(PR-B)`(config 주입 — `nav`·방 판정이 설정에 의존), PR #11 Antigravity 독립 검수(1주차 v1 세이브 `ruinClusterByTile` 백필 · 손상 맵 `invalidSave` · 변환 결과 버전 `N+1`), `해석(PR-B 검수 반영)`(8방향 성분 · 최소 타일 인덱스 순 id) · 상태: 구현 (`migrateSave`, `deserializeSave`)
- **`WLD-83` 왕복 결정론** — 임의 틱의 월드를 직렬화 → JSON 왕복 → 역직렬화한 뒤 같은 명령으로 진행하면 원본 진행과 상태·이벤트가 100% 같다. `WLD-70` 6단계 재생성으로 `stepWorld`가 만든 월드는 틱 경계에서 캐시가 항상 최신이므로, 캐시를 다시 만든 복원 월드는 원본과 **깊은 동등**(`toEqual`)이다 — 맵 변경 직후 틱에 저장해도 같다.
  - 출처: `ARCH-13`, 사용자 지시 · 상태: 구현 (`serializeWorld`, `deserializeSave`)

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
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 비고 |
|---|---|---|---|---|---|
| 1게임시간 | `[F]` | 375 | 틱 | `worldConfig.ticksPerGameHour` | `ARCH-04` |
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

## 7. 난수 사용처 (`ARCH-05`)

| 사용처 | 범위 | 분포 | 스트림 | 추첨 시점 | 근거 |
|---|---|---|---|---|---|
| 맵 생성 전체 | [`map.md`](map.md) §7 | | `mapGen` | 월드 생성 시 | `MAP-04` |
| 시작 정착민 스킬 | 3~6 | 정수 균등 | `mapGen` | 월드 생성 시 정착민·스킬 순 1회씩 | `WLD-20` |

- 1주차 틱 진행(이동·작업·운반)은 난수를 쓰지 않는다. `combat`·`storyteller`·`wildlife`·`social` 스트림은 생성만 하고 소비하지 않는다.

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
| `WLD-20` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 initial state` | ✅ 커버 |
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
| `WLD-80` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-80/82 JSON round trip restores an identical world` | ✅ 커버 |
| `WLD-81` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-81 serializeWorld v2 drops exactly the derived caches` | ✅ 커버 |
| `WLD-81` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-81 save JSON stays within the 500KB budget` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-82 migrateSave rejects invalid and future saves` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-82 a v1 save (caches included) migrates to v2 and loads identically` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-80/82 JSON round trip restores an identical world` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-82 a real week-1 v1 save (no ruinClusterByTile) migrates with one cluster id per 8-connected ruin component` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-82 a loaded week-1 v1 save supports getRuinClusterTiles and completeHarvest (tree, ruin)` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-82 a loaded week-1 v1 save keeps simulating until its pending chop and deconstruct complete` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~83 save schema v2` › `WLD-82 corrupted saves (no map object, unusable v1 map for the backfill) throw invalidSave` | ✅ 커버 |
| `WLD-83` | `scenario.test.ts` › `week-1 integration scenario` › `WLD-83 save -> JSON -> load mid-scenario reproduces the following ticks exactly` | ✅ 커버 |
| `WLD-83` | `scenario.test.ts` › `week-1 integration scenario` › `WLD-83 saving on the tick a structure completes still reproduces the next ticks (incl. a move command)` | ✅ 커버 |
| `WLD-90` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 initial state` (시작 창고), `WLD-12 debug commands: add resource (clamped at 0), unknown colonist rejected` (0 클램프) | ⚠ 간접 커버 |

**설정·아키텍처 테스트**

| 근거 | 테스트 | 상태 |
|---|---|---|
| `[F]` | `world.test.ts` › `config spec values` › `[F] world & work values` | ✅ 커버 |
| `[T]` | `world.test.ts` › `config spec values` › `[T] initial values (Claude proposal, 2026-11-30)` | ✅ 커버 |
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
| 작업 우선순위 변경 명령 | 1주차는 기본값 고정, 2주차 `AI` 명세에서 `SetWorkPriority`·자동 최적화 | `WLD-42` |
