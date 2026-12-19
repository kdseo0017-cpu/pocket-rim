# `PWR` — 전력 (발전기 · 축전기 · 전력망 · 차단 순서) 구현 명세

> **개편 R2** 전력·공조·노출·날씨·조명·기능실 및 연동 규칙은 [실시간 명세](realtime.md)가 우선한다.

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `PWR` (README §3 표에 등록된 코드) |
| 상태 | 초안 (2주차 W2-1, 2026-12-03) · **개정 `PR-W3-0.5` 1단계 (2026-12-07 디렉터 확정)** — 축전기 효율 `[T 0.80]`·자연 방전(누전) `[T 1.5%/h]`(`PWR-16`·`20`), 전투 `[기지 지원]` 고정 🔋 방전(`PWR-35` 신설). 계약·설정·테스트 반영(RED) → **`PR-W3-0.5` 2단계 구현 (2026-12-08)** — `PWR-16`·`20` c/d/f·`35` 구현, `power.test.ts` 41/41 GREEN, 1층 전력 스윕(`BALANCE_BENCH` `BNC-10`~`14`) 실측으로 `[T]` 값 유지 확인 |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 1 (전력 · 발전 · 축전 · 전력망 · 차단) |
| 코드 | `src/sim/power/` (계약 `types.ts`, 구현 `grid.ts`·`slots.ts`·`balance.ts`, 테스트 `power.test.ts`), 설정 `src/data/powerConfig.ts` (+ 참조 `src/data/buildConfig.ts` 전력 등록, `src/data/weatherConfig.ts` 강수 전력 효과) |
| 관련 미결 질문 | [`OQ-108`](OPEN_QUESTIONS.md#oq-108), [`OQ-110`](OPEN_QUESTIONS.md#oq-110), [`OQ-120`](OPEN_QUESTIONS.md#oq-120), [`OQ-121`](OPEN_QUESTIONS.md#oq-121), [`OQ-320`](OPEN_QUESTIONS.md#oq-320)(`[기지 지원]` 🔋 단일 축) |
| 밸런스 벤치 | [`../BALANCE_BENCH.md`](../BALANCE_BENCH.md) 1층 전력 스트레스 스윕(`BNC-10`~`14`) — 효율 × 자연 방전 × 태양광 최대 3축 + 축전기 1→2→4대 |

> **에너지 단위 표기 (2026-12-07 디렉터 확정):** 순간 출력 = `⚡`, 축적·지원 에너지 = `🔋`, **`1 🔋 = 1 ⚡·게임시간`**. 이 명세의 '⚡·게임시간'은 모두 `🔋`와 같은 단위다.

---

## 1. 범위

- **포함:** 타일 전도 판정, 전도 타일의 연결 성분(전력망) 계산, 설비 역할 판정(연료 발전기·태양광·축전기·소비자), 설비별 전력 슬롯(연료·과출력·충전량·내구도·고장·차단 상태), 매시 전력 수지(발전 → 수요 → 자연 방전 → 차단 → 충방전 순서), 축전기 충전 효율·자연 방전(누전), 부하 차단 순서와 재가동 쿨타임, 빗물 합선, 수리, HUD 전력 요약, **전투 `[기지 지원]`의 축전기 고정 🔋 방전 계약(`PWR-35` — 호출 시점·펄스 종류·효과는 `CMB` 소관)**.
- **제외 (다른 도메인 소관):** 누가 언제 급유·수리하는가(작업 할당·예약·운반 경로) → `WLD` ([`world.md`](world.md) `WLD-55`·`WLD-56`). 방 온도·날씨 **계산** → `TMP` ([`temp.md`](temp.md)). 방 판정· dirty 깃발 → `MAP` ([`map.md`](map.md)).
- **경계 입력:** `MapState`(설비·구조물·지붕·해치), `PowerGrid`, 시뮬레이션 틱, 달력 시간, 강수 여부.
- **경계 출력:** 바뀐 설비의 슬롯(`map.buildingsById` 부분 갱신) + 이번 시간 `SimEvent` 초안, `PowerSummary` 파생 요약.

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/power/*`는 `./types`·`./slots`·`../map`(발자국·좌표 조회)·`../map/types` 외 import 없음. DOM·타이머·저장소 API 없음 |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 월드 전체가 아니라 `PowerHourInput`(지도·전력망·틱·달력 시간·강수 여부)만 받는다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 입력 불변. 바뀐 설비만 새 객체(`writePowerSlots`), 바뀌지 않으면 같은 참조. 모든 수치는 config 주입 |
| [`ARCH-05`](../ARCHITECTURE.md) 시드 PRNG | 난수를 쓰지 않는다 (모든 함수 결정론적 — §7) |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | 2단계 매시 버킷 — §4-2 |
| [`ARCH-09`](../ARCHITECTURE.md) 4방향 고정 순서 | 전력망 BFS 이웃 순서 `상(y-1) → 좌(x-1) → 우(x+1) → 하(y+1)` 고정 |
| [`ARCH-10`](../ARCHITECTURE.md) Flood Fill | 전력망 판정·차단 순서는 row-major + 4방향 고정 순서로 결정론적 타이브레이크 |
| [`ARCH-11`](../ARCHITECTURE.md) 파생 스냅샷 | `PowerSummary`는 저장하지 않고 마지막 수지에서 매번 계산 |
| [`ARCH-12`](../ARCHITECTURE.md) 원인 키 이벤트 | 매시 전력 이벤트는 식별자 키만, 원인 키 `power` |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | `PowerSlots`는 건물 `state`의 평면 필드. `PowerGrid`는 파생 캐시(저장 금지, Dirty 시 재계산) |
| [`ARCH-17`](../ARCHITECTURE.md) 키 전용 | 이벤트·거부 사유는 표시 문자열 없이 키만 |
| [`ARCH-18`](../ARCHITECTURE.md) 데이터 주도 | 역할·전도는 설비 ID 분기가 아니라 `powerConfig`·`buildConfig` 표로만 판정 |

## 3. 최소 상태 계약

> 정식 정의는 `src/sim/power/types.ts`다. 여기에는 **필드의 게임 의미와 단위**만 요약한다 (타입 정의를 복사하지 않는다).

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `PowerSlots.fuel` | 연료 발전기 탱크의 연료량 | 연료 단위, `≥ 0` | 저장 (설비 `state`, 기본값 0) |
| `PowerSlots.overdrive` | 연료 발전기 비상 과출력 켜짐 여부 | 불리언 | 저장 (설비 `state`, 기본값 `false`) |
| `PowerSlots.autoRefuel` | 연료 발전기 자동 급유 켜짐 여부 | 불리언 | 저장 (설비 `state`, 기본값 `config.autoRefuelDefault`) |
| `PowerSlots.heat` | 연료 발전기 열 스트레스 | 비율 `0~1` | 저장 (설비 `state`, 기본값 0) |
| `PowerSlots.stored` | 축전기에 저장된 에너지 | 🔋(= ⚡·게임시간), `[0, capacity]` | 저장 (설비 `state`, 기본값 0) |
| `PowerSlots.durability` | 설비 내구도 (빗물 합선으로 감소, 수리로 복구) | 비율 `0~1` | 저장 (설비 `state`, 기본값 1) |
| `PowerSlots.broken` | 보호 차단 고장 (과열·합선 — 수리 필요) | 불리언 | 저장 (설비 `state`, 기본값 `false`) |
| `PowerSlots.repairRequested` | 수리 지정됨 여부 | 불리언 | 저장 (설비 `state`, 기본값 `false`) |
| `PowerSlots.powered` | 소비자가 마지막 매시 수지에서 전력을 받음 | 불리언 | 저장 (설비 `state`, 기본값 `false`) |
| `PowerSlots.shed` | 소비자가 마지막 매시 수지에서 차단됨 | 불리언 | 저장 (설비 `state`, 기본값 `false`) |
| `PowerSlots.restartTick` | 차단된 소비자가 다시 켜질 수 있는 가장 이른 틱 | 틱 | 저장 (설비 `state`, 기본값 0) |
| `PowerSlots.output` | 생산자가 마지막 매시 수지에서 낸 출력 | ⚡ | 저장 (설비 `state`, 기본값 0) |
| `PowerGrid.netByTile[i]` | 타일의 전력망 id, 전도하지 않으면 −1 | 정수, 길이 `W × H` | 파생 (`ARCH-13`, 저장 금지) |
| `PowerGrid.nets` | 전력망 목록 (id 오름차순) | — | 파생 (저장 금지) |
| `PowerNet.tileCount` | 그물에 속한 전도 타일 수 | 타일 수 | 파생 |
| `PowerNet.firstTile` | 그물의 시작 타일 = 최소 타일 인덱스 | 타일 인덱스 | 파생 |
| `PowerNet.buildingIds` | 앵커 타일이 그물 안에 있는 완공 전도 설비 id | id 오름차순 | 파생 |
| `PowerNet.hasHatch` | 쉘터 해치 타일이 이 그물에 있음 | 불리언 | 파생 |
| `PowerNet.referenceTile` | 부하 차단 기준 타일 (`PWR-22`) | 타일 인덱스 | 파생 |
| `PowerSummary` | 공급·수요·저장량·차단/고장 수·쉘터 잔여 시간 | §4 `PWR-40` | 파생 (`ARCH-11`, 저장 금지) |

## 4. 규칙

### 4-1. 규칙 목록

각 규칙: **ID · 한 줄 요약 · 출처 · 상태(구현/미구현/⚠ 미결)**. 출처 표기는 README §3을 따른다.

- **`PWR-01` 전도 판정** — 타일 `i`는 다음 중 하나이면 전도한다: `building` 레이어 구조물·`floor` 레이어 구조물·`wire` 레이어 구조물 중 하나라도 `buildConfig.structures[kind].conductsPower === true`이거나, 그 타일을 덮은 완공 설비(`map.buildingIdByTile[i] >= 0`)의 `buildConfig.buildings[kind].conductsPower === true`이거나, `map.hatchIndex`이다. 지붕은 `conductsPower`가 `false`이므로 지붕만으로는 전도하지 않는다. 격자 밖 인덱스 → `false`.
  - 출처: `OQ-120`(2026-12-02 결정: 벽·바닥·문·전선 전도, 지붕 미전도), `해석(W2-1)`(해치·완공 설비 타일 전도) · 상태: 구현 (`conductsAt`)
  - **`PR-S` S2 메모 (2026-12-14, `OQ-336` 결정 9):** 방벽 · 성문 6종은 `conductsPower: true`(나무 단계부터 — [`map.md`](map.md) `MAP-75`)라 이 규칙 그대로 전도한다(로직 변경 없음 — 속성만). '켜짐' 개념은 없고, 축전기가 있는 전력망에 이어진 방벽 칸이 S3 스펠 자리다. 닫힌 고리 조건은 없다.
- **`PWR-02` 전력망 (Dirty 시에만 재계산, 파생, 저장 금지)** — 전도 타일의 4방향 연결 성분이다. 타일을 row-major 순으로 훑으며 처음 만나는 미방문 전도 타일부터 새 그물(id `0, 1, 2, …`)을 시작하고 이웃 순서 상 → 좌 → 우 → 하로 BFS한다. `netByTile` = 새 `Int32Array`, 비전도 타일 −1. `PowerNet` = `tileCount`, `firstTile`(= 시작 타일 = 최소 인덱스), `buildingIds`(전도 설비 중 앵커 타일이 그물 안인 완공 설비, id 오름차순), `hasHatch`, `referenceTile`(`PWR-22`).
  - 출처: `OQ-120`(2026-12-02 결정), `해석(W2-1)`(스캔·BFS 순서 — `ARCH-09`·`ARCH-10`) · 상태: 구현 (`computePowerGrid`)
- **`PWR-04` 역할 (`ARCH-18`)** — `config.fuelGenerators[kind]`가 있으면 `fuelGenerator`, 아니면 `config.solarPanels[kind]`가 있으면 `solar`, 아니면 `config.batteries[kind]`가 있으면 `battery`, 아니면 `buildConfig.buildings[kind].powerDelta < 0`이면 `consumer`, 아니면 `none`.
  - 출처: `ARCH-18`, `해석(W2-1)` · 상태: 구현 (`getPowerRole`)
- **`PWR-05` 슬롯** — `BuildingInstance.state`의 키는 `fuel`·`overdrive`·`autoRefuel`·`heat`·`stored`·`durability`·`broken`·`repairRequested`·`powered`·`shed`·`restartTick`·`output`이다(기본값은 §3 표). 값의 JS 타입이 올바르지 않으면(수 자리 불리언 등) 기본값으로 읽는다. `writePowerSlots(b, patch)`는 고칠 키가 전부 이미 같은 값(`===`)이면 `b` 자신을, 아니면 `{ ...b, state: { ...b.state, ...patch } }`를 반환한다.
  - 출처: `해석(W2-1)` · 상태: 구현 (`readPowerSlots`, `writePowerSlots`)
- **`PWR-10` 쉘터 배터리팩 (`OQ-121`)** — `hoursLeft(tick) = max(0, durationHours − ⌊tick / tph⌋)`(tph = `ticksPerGameHour`). `hoursLeft > 0`일 때만 `shelterBattery.output`을 `hasHatch` 그물에 공급한다. 고정 타이머이며 재충전하지 않는다. 매시 수지에서: `hoursLeft`가 `warnHoursLeft` 안에 들면 `shelterBatteryLow { hoursLeft }`, `⌊tick / tph⌋ === durationHours`이면 `shelterBatteryDepleted {}`(정확히 1회).
  - 출처: `OQ-121`(2026-12-02 결정) · 상태: 구현 (`shelterBatteryHoursLeft`, `runPowerHour`)
- **`PWR-12` 연료 발전기** — 켜져 있고 고장이 아닐 때: `need = fuelPerHour × (overdrive ? overdrive.fuelMultiplier : 1)`, `burned = min(fuel, need)`, `frac = need > 0 ? burned / need : 0`, `output = powerDelta × (overdrive ? overdrive.outputMultiplier : 1) × frac`, `fuel −= burned`(`fuel`이 0보다 크다가 0이 되면 `generatorOutOfFuel`). 그 외(꺼짐·고장): 출력 0, 연료 불변.
  - 출처: 디렉터 W2-1 지시 → `해석(W2-1)` · 상태: 구현 (`runPowerHour`)
- **`PWR-14` 과출력 열** — 이번 시간 과출력으로 가동했으면(켜짐·미고장·`overdrive`·`burned > 0`): `heat = min(1, heat + overdrive.heatPerHour)`, 아니면 `heat = max(0, heat − heatRecoveryPerHour)`. 그 다음: `heat ≥ 1`(그리고 가동 중이었음)이면 `broken = true` + `generatorOverheated`(보호 차단, 수리 필요 — 이번 시간 출력은 유효), 아니면 `heat ≥ heatWarnRatio`이고 이전 `heat < heatWarnRatio`이면 `generatorOverheatWarning { heat }`(갱신 후 `heat` 값).
  - 출처: 디렉터 W2-1 지시 → `해석(W2-1)` · 상태: 구현 (`runPowerHour`)
- **`PWR-13` 태양광** — `solarFactor(h) = sin(π × (h − sunriseHour) / (sunsetHour − sunriseHour))`(`sunriseHour ≤ h ≤ sunsetHour`), 그 외 0(`h` = 달력 시간, 정수). 켜져 있고 고장이 아닐 때 출력 = `powerDelta × solarFactor(h) × (비가 오면 rain.solarMultiplier, 아니면 1)`, 그 외 0.
  - 출처: 디렉터 W2-1 지시 → `해석(W2-1)` · 상태: 구현 (`solarFactor`, `runPowerHour`)
- **`PWR-16` 축전기 (`OQ-108`, 2026-12-07 개정)** — 동작 = 켜져 있고 고장 아님. 단위 🔋(= ⚡·게임시간). 해체하면 저장 에너지가 소멸한다(설비 슬롯에 살아 있음).
  - **충전 효율 `η`(`efficiency`) `[T 0.80]`:** 충전 `stored += 입력 × η`, 상한 `capacity`(`PWR-20` e 워터필링 공식 그대로). **방전은 무손실.**
  - **자연 방전(누전) `k`(`selfDischargePerHour`) `[T 0.015]`:** 매시 수지마다 **충·방전 직전**(`PWR-20` c)에 **그 그물의 모든 축전기(켜짐·꺼짐·고장 무관)**에 `stored ← snapToBounds(stored × (1 − k), 0, capacity, ε)`. 빈 축전기는 손실 0이며, 값이 바뀌지 않으면 쓰지 않는다(설비 객체 유지 — `PWR-20` 4).
  - **자연 평형 천장:** 매시 일정한 잉여 `S` ⚡가 들어오면 `stored`는 `E_eq = η × S / k`로 수렴한다(빈 상태에서 `n`시간 뒤 `η·S·(1 − (1 − k)^n) / k`). 손실이 저장량에 비례하므로 빈 축전기는 유지비가 없고 **만충 도배에만 유지비가 집중**된다.
  - 출처: `OQ-108`(2026-11-30 결정 → **2026-12-07 디렉터 개정**: 효율 1.0 → `[T 0.80]`, 자연 방전 없음 → `[T 0.015]`/h), `해석(PR-W3-0.5)`(적용 시점 = 충·방전 직전 — 디렉터 수식 `E_eq = ηS/k`와 정확히 일치하는 순서 / 꺼짐·고장 축전기도 누전 — 끄고 보관하는 우회 차단) · 상태: **구현 (`PR-W3-0.5` 2단계 — `runPowerHour` c단계)**
- **`PWR-20` 매시 수지 (`power` 버킷, 오프셋 0, 375틱마다)** — `runPowerHour(input, config)`:
  1. 쉘터 이벤트 (`PWR-10`).
  2. 빗물 합선 (`PWR-30`), 축전기 id 오름차순.
  3. 그물을 id 순으로 돌며:
     a. 발전량 `G`: 쉘터 출력(`hasHatch`이고 잔여 시간 > 0) + 그물 안 생산자(id 오름차순 — 연료 발전기 `PWR-12`·`14`(그 순서대로 이벤트), 태양광 `PWR-13`). 각 생산자의 `output`을 기록한다.
     b. 소비자(역할 `consumer`) 중: 꺼져 있으면 `powered false`, `shed false`(`restartTick` 유지). 켜져 있고 `shed === true`이면서 `restartTick > tick`이면 잠금 — 계속 `shed`, `powered false`, 후보에서 제외. 나머지 켜진 소비자가 후보. `D` = 후보의 (−`powerDelta`) 합.
     c. 축전지: 그물 안 동작(켜짐·미고장) 축전지의 **자연 방전 전** `stored` 합 `E₀`, `capacity` 합 `C`. 그 다음 **자연 방전(`PWR-16`)**을 그물 안 **모든** 축전기(id 오름차순, 켜짐·꺼짐·고장 무관)에 적용하고, `E` = 동작 축전지의 **자연 방전 후** `stored` 합.
     d. (`E`는 자연 방전 후 값) `D > G + E`이면 `getShedOrder(후보, net.referenceTile)` 순으로 `D' ≤ G + E`가 될 때까지 1기씩 차단한다. 차단된 후보는 `powered false`, `shed true`이며, 이전에 차단되지 않았으면 `restartTick = tick + restartCooldownHours × tph` + `powerShed` 이벤트(차단 순서대로). 남은 후보는 `powered true`, `shed false`이며, 이전에 차단됐던 설비는 `powerRestored`(id 오름차순, 차단 이벤트 다음에 배출).
     e. `delta = G − D'`. `delta > 0`: 동작 축전지를 워터필링으로 충전 — (자연 방전 후) 빈자리(`capacity − stored`) 오름차순(동률 id 오름차순)으로 `k`번째(0부터, 총 `n`기)는 `입력 = min(빈자리 / efficiency, 남은량 / (n − k))`, `stored += 입력 × efficiency`. `delta < 0`: `|delta|`를 워터필링으로 방전 — `stored` 오름차순(동률 id 오름차순)으로 `k`번째는 `min(stored, 남은량 / (n − k))`를 뺀다. `stored`를 `[0, capacity]`로 클램프한다.
     f. `C > 0`이고 **`E₀ / C > lowWarnRatio`**(자연 방전 **전**)인데 `E' / C ≤ lowWarnRatio`(충·방전 후)이면 `batteryLow { buildingId: 동작 축전지 중 id 최소, x, y, stored: E', capacity: C }` — **누전만으로 문턱을 넘어도 1회 경보**한다.
  4. 바뀐 설비가 없으면 `buildingsById`는 같은 객체를, 바뀌지 않은 설비는 같은 객체를 반환한다. 이벤트의 `x, y` = 설비 앵커 타일 좌표.
  - 출처: 디렉터 W2-1 지시 → `해석(W2-1)`, c·f 개정 = 디렉터 2026-12-07 지시(적용 시점·경보 교차 순서 명시) → `해석(PR-W3-0.5)` · 상태: 구현 (`runPowerHour`) — **c 자연 방전·d 누전 후 `E`·f `E₀` 기준 구현 (`PR-W3-0.5` 2단계)**
- **`PWR-22` 부하 차단 순서 (`OQ-120`)** — `referenceTile`에서 설비 앵커 타일까지의 맨해튼 거리 내림차순으로 정렬한다. 동률은 `loadShed.protectedKinds`에 없는 종류 먼저(냉·난방기 나중), 그 다음 앵커 타일 인덱스가 큰 것 먼저(row-major 역순: `y`가 크면 먼저, `y`가 같으면 `x`가 큰 것). `referenceTile` = 그물의 `powerPanel` 앵커(여러 기면 id 최소 — `maxPerBase` 1이라 보통 1기), 없으면 그물에 해치가 있을 때 해치 타일, 아니면 그물 `firstTile`.
  - 출처: `OQ-120`(2026-12-02 결정) · 상태: 구현 (`getShedOrder`)
- **`PWR-23` 재가동 쿨타임 (`OQ-108`)** — 틱 `t`에 차단된 소비자는 `t + restartCooldownHours × tph` 전에는 복전하지 않는다(깜빡임 방지).
  - 출처: `OQ-108`(2026-11-30 결정) · 상태: 구현 (`runPowerHour`)
- **`PWR-30` 빗물 합선 (`OQ-110` ①)** — 비가 오는 동안, 발자국 타일 중 지붕 없는 칸(`map.structures.roof[i] === null`)이 1칸 이상인 미고장 축전지는 `stored` 0, `durability = max(0, durability − rain.batteryShortDamage)`, `broken true`, `batteryShorted`. 고장 축전지는 다시 합선하지 않는다. 화재 없음.
  - 출처: `OQ-110`(2026-11-30 결정) · 상태: 구현 (`runPowerHour`)
- **`PWR-31` 수리** — (월드) `designateRepair` 명령이 `repairRequested`를 켠다. 정착민 수리 작업이 쉘터 창고에서 `repair.cost`를 쓰고 `repair.workTicks` 건설 작업을 마치면 `broken false`, `repairRequested false`, `durability 1`, `heat 0`으로 되돌리고 `buildingRepaired`를 낸다.
  - 출처: 디렉터 W2-1 지시 → `해석(W2-1)` · 상태: 구현 (`runPowerHour` 슬롯 복구 — 작업 자체는 `WLD-56`)
- **`PWR-35` 전투 `[기지 지원]` 고정 🔋 방전 (`OQ-320` 개정, 2026-12-07)** — 순수 함수 2개. 모든 `[기지 지원]`은 축전기 비축량 🔋 **단일 축**에서 고정 에너지 단위로 소비한다(펄스 종류·양·효과·쿨타임은 `CMB` 소관 — `OQ-320`).
  - **가용량** `getSupportAvailableEnergy(map, config, buildConfig)` = **맵 전체**(그물 무관)의 동작(켜짐·미고장, 역할 `battery`) 축전기에 대해 `max(0, Σ stored − Σ capacity × supportReserveRatio)` 🔋. 예약 하한 `supportReserveRatio` `[F 0.20]` = 기지 비상 예약(축전기 1기 만충 기준 최대 `96 🔋`).
  - **방전** `dischargeBatteriesForSupport(map, amount, config, buildConfig)`:
    1. `amount`가 유한수가 아니거나 `≤ 0`이면 `{ ok: false, reason: 'invalidAmount', buildingsById: map.buildingsById, available }`.
    2. `amount > 가용량`이면 `{ ok: false, reason: 'insufficientEnergy', buildingsById: map.buildingsById, available }` — **부분 방전 금지**(`buildingsById` 동일 객체).
    3. 그 외: 동작 축전기마다 **줄 수 있는 양** `g = max(0, stored − capacity × supportReserveRatio)`를 상한으로 워터필링 — `g` 오름차순(동률 id 오름차순)으로 `k`번째(0부터, 총 `n`기)는 `min(g, 남은량 / (n − k))`를 뺀다(`PWR-20` e 방전 규약과 같은 형태, 상한만 `stored` → `g`). `stored`는 `snapToBounds(…, 0, capacity, ε)`. 결과 `{ ok: true, buildingsById, spent: amount, remainingAvailable }`(`remainingAvailable` = 방전 후 맵의 가용량). 바뀌지 않은 설비는 같은 객체.
    4. 입력 불변·결정론(`ARCH-03`·`05`). 꺼짐·고장 축전기는 쓰지 않는다.
  - 출처: 디렉터 2026-12-07 지시(가용량 공식·거부·부분 방전 금지·결정론·입력 불변) → `해석(PR-W3-0.5)`(**축전기별 예약 하한** — 각 축전기가 자기 용량의 20% 아래로 내려가지 않음. 합계 하한도 자동 보장 / **맵 전체** 대상 / `invalidAmount` 거부 키 / 실패 결과에도 `buildingsById`·`available` 동봉) · 상태: **구현 (`PR-W3-0.5` 2단계 — `src/sim/power/support.ts`; 호출하는 전투 Command는 `PR-W3-1`)**
- **`PWR-40` HUD 요약** — 공급 = 쉘터 출력(잔여 시간 > 0) + 모든 설비 `output` 합, 수요 = `powered` 소비자의 (−`powerDelta`) 합, 저장량·용량 = 동작 축전지의 `stored`·`capacity` 합, 차단 수 = `shed` 소비자 수, 고장 수 = `broken` 설비 수, 쉘터 잔여 시간 = `PWR-10`.
  - 출처: `해석(W2-1)` · 상태: 구현 (`getPowerSummary`)

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 (1~6) | 주기 (매 틱 / 375틱 / Dirty / Command 시) |
|---|---|---|
| `computePowerGrid` | 2 · 6 | `dirtyFlags.power`일 때만 (`WLD-70`) |
| `runPowerHour` | 2 | 375틱마다 `power` 버킷 (`hourlyOffsets.power` = 0) |
| `getShedOrder` · `shelterBatteryHoursLeft` · `solarFactor` | — | 위 두 함수 안 조회 |
| `getPowerSummary` | — | 조회 (HUD, 저장 안 함) |
| `getSupportAvailableEnergy` | — | 조회 (전투 HUD 🔋 바·발동 가능 판정 — `PR-W3-1`) |
| `dischargeBatteriesForSupport` | 1 | Command 시 (전투 `[기지 지원]` 발동 — `PR-W3-1`에서 월드 Command가 호출) |

### 4-3. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 같은 시간 충전과 방전 | `delta` 부호로 하나만 수행 | `PWR-20` e |
| 같은 시간 차단과 복전 | 차단(`powerShed`)을 먼저 배출하고 남은 후보에 `powerRestored` | `PWR-20` d |
| 꺼진 소비자 vs 차단 잠금 | 꺼진 소비자는 `powered false`·`shed false`(`restartTick` 유지), 후보 제외 | `PWR-20` b |
| 고장 생산자·축전지 | 생산 출력 0, 축전지는 동작 제외(충방전·합선 대상 아님) | `PWR-12`·`13`·`16`·`30` |
| 비 오는 시간 합선 vs 수지 | 합선(축전기 id 순) 먼저, 그 다음 그물 수지 | `PWR-20` 2 → 3 |
| 과열 차단 시간의 출력 | 그 시간 출력은 유효, 다음 시간부터 0 | `PWR-14` |
| 쉘터 출력 + 발전기 출력 | 합산(`G`) | `PWR-20` c |
| 자연 방전 vs 충·방전 (`PR-W3-0.5`) | 자연 방전 먼저(충·방전 직전) — 평형 천장이 정확히 `η·S/k` | `PWR-16`·`PWR-20` c |
| 자연 방전 vs 부하 차단 판정 | 차단 판정의 `E`는 자연 방전 **후** 값 | `PWR-20` c·d |
| 자연 방전 vs `batteryLow` | 경보 기준 이전 값은 자연 방전 **전** `E₀` — 누전만으로 문턱을 넘어도 1회 경보 | `PWR-20` f |
| 꺼진·고장 축전기 | 충·방전·차단 판정·`[기지 지원]` 제외, **자연 방전은 적용** | `PWR-16`·`PWR-35` |
| `[기지 지원]` 요청 > 가용량 | 거부, 아무것도 방전하지 않음 | `PWR-35` |

- **W2-4.5 ⑥ IEEE 754 경계 스냅** — 누적·감소 한 단계 뒤 값 `v`가 보호 경계 `b`와 `|v − b| ≤ ε`(`ε = boundarySnapEpsilon [F 1e-9]`, 공용 상수 `src/data/numericConfig.ts` `BOUNDARY_SNAP_EPSILON`)이면 `b`로 쓴다(잔차 `1.39e-16`·`0.9999999999999999`가 `=== 0`·`>= 1`·`>= 100`·`<= 0` 판정을 1틱·1시간 밀지 않게). ε 밖의 값은 그대로(범위 안 반올림 없음). 배터리 `stored`(경계 0·`capacity`)·발전기 `fuel`(경계 0) — 시간당 갱신(`PWR-12`·`PWR-20`) 결과가 `PowerConfig.boundarySnapEpsilon` 이내로 경계에 닿으면 경계값으로 쓴다(예: 연료 1에서 0.1씩 10시간 → 정확히 0, `generatorOutOfFuel`은 10시간째). 테스트: `power.test.ts` › `W2-4.5 ⑥ PWR boundary snap (fuel 0, battery stored 0)`.
  - 출처: 디렉터 W2-4.5 핫픽스 지시, `해석(W2-4.5)`(ε 값의 설정 위치 = 도메인 설정마다 같은 공용 상수 사본) · 상태: 구현 (W2-4.5 2단계, `runPowerHour`)

### 4-4. 개편 R5 — 배전반 「전투 전력 전환」 게이트 · 사물함 동적 부하 (2026-12-18)

> 근거 원문: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) 대원칙 8 · Q3-2 · Q7-1 · Q7-2 · Q9-3, [`pocket_rim_v2_architecture_blueprint.md`](../pocket_rim_v2_architecture_blueprint.md) §3-3 · §4-3 `PR-R5` ②③. [`realtime.md`](realtime.md) `PWR-41`의 "(향후) 사물함" 두 줄과 "전투 즉시 소등 입력만 예약(R5)"을 이 절이 채운다. 레버를 누가 어떻게 당기는지는 [`world.md`](world.md) `WLD-202`.

- **`PWR-70` 전투 전력 전환 상태** — 저장 상태 `world.combat.combatPowerMode: boolean`(새 월드 `false`). 월드는 `dispatchPower` 입력 `combatPowerMode`에 이 값을 그대로 넣는다(지금까지의 고정 `false`를 대체 — R2가 남긴 실내등 즉시 소등 입력 연결). `true`인 동안 방 자동 실내등(5순위)은 켜지지 않는다(`PWR-41` 기존 분기).
  - 원문: SSOT Q3-2 "레버 작동 그 틱에 즉시 실내 조명 블룸 OFF", Q9-3 "배전반 전투 전력 전환 시 즉시 일괄 소등".
- **`PWR-71` 4순위 일괄 정지** — `combatPowerMode = true`면 그 순위가 `loadShed.priority` 4인 소비 설비(`electricStove` · `researchBench` · 평시 제작 모드 사물함)는 **차단이 아니라 정지**한다: 수요 0, `powered = false`, `shed = false`, `restartTick`을 걸지 않는다. `false`로 돌아오면 다음 평가에서 평소대로 후보가 된다.
  - 원문: 대원칙 8 "`4순위` (전투 전력 전환 시 일괄 차단)", SSOT Q3-2 "일괄 차단 (작업·조명 설비)".
- **`PWR-72` 사물함 동적 부하** — `combatLocker` 스펙에 `dynamicLoad: 'combatLocker'`(소비자 역할). 수요·순위 = `getCombatLockerLoad(tier, combatPowerMode, crafting, powerConfig)`:
  - `combatPowerMode = true` → 수요 `lockerLoad.combat[tier]`(T1 `0` · T2 `25` `[T]` · T3 `45` `[T]`), 순위 `loadShed.priority.combatLockerCombat`(0).
  - 아니고 `crafting = true` → 수요 `lockerLoad.craft[tier]`(T1 `0` · T2 `20` `[F]` · T3 `30` `[F]`), 순위 `combatLockerCraft`(4).
  - 그 밖 → 수요 `0`, 순위 4.
  - `crafting` = 그 사물함의 제작 슬롯을 예약한 정착민이 1명 이상(월드가 평면 입력 `craftingLockerIds`로 넘김 — `WLD-206`).
  - 수요 0인 사물함은 차단 후보가 아니고 `powered = false` · `shed = false`가 된다(`restartTick`은 그대로). **1B 개정** — 1A 문장 "`powered`를 바꾸지 않는다"는 평시 T2 사물함에 지난 전투의 `powered = true`가 남아 `isCombatLockerPowered`가 거짓 양성이 되므로 고쳤다.
  - 원문: SSOT Q7-1 T1/T2/T3 줄, 대원칙 8 "`0순위` (최후 보호)" · DAG ②(`combatLocker` 0순위 vs 4순위 동적 모드 전환).
- **`PWR-73` 전환 그 틱 즉시 재평가** — `combatPowerMode`가 바뀐 틱에 `dispatchOnly` 평가를 1회 한다(`WLD-180` 설비 조작과 같은 경로). 적분은 하지 않는다.
  - 원문: SSOT 대원칙 3 "배전반/설비 조작 그 틱 즉시 1회 강제 평가".
- **`PWR-74` 사물함 전력 조회 `isCombatLockerPowered(building)`** — T2 이상 사물함이 지금 전력을 받는지 = 최근 평가의 `powered` 슬롯. 환복 가능 판정(`WLD-203`)과 제작 진행(`WLD-206`)이 읽는다. T1은 이 조회와 무관하게 항상 가능하다(전력 0).
  - 귀결: 망 전체가 `0⚡ / 0🔋`이면 T2 이상 사물함은 0순위여도 `powered = false` → 출격 불가(SSOT Q7-2 "전력 파산 페널티").

**해석(R5) — 전력:** ① 원문 범위값은 가운데를 골랐다(T2 전투 `20~30 → 25`, T3 `40~50 → 45`). ② 4순위 정지는 "차단(shed)"이 아니라서 재점등 쿨다운을 걸지 않는다 — 소집 해제 직후 화로·연구대가 바로 돌아온다. ③ `crafting`은 제작 슬롯 예약 여부로 본다(재료 운반 중 포함) — 도착 전에 수요가 잡혀 첫 작업 틱의 무전력 공백을 줄인다.

**해석(R5 1B) — 전력 계약:** ④ `getPowerRole`은 `dynamicLoad: 'combatLocker'`도 소비자로 본다(`powerDelta 0`). ⑤ 계약은 `CombatLockerPowerApi`(`src/sim/power/types.ts`), 구현 파일은 `src/sim/power/lockerLoad.ts`, 디스패치 연결은 `balance.ts`. ⑥ 월드는 `dispatchPower` 입력에 `combatPowerMode`와 `craftingLockerIds`(제작 슬롯 예약 키 `craftSlot:<id>:<slot>`가 잡힌 사물함 id)를 넣는다. ⑦ 렌더 `facilityLook`: 사물함(`dynamicLoad: 'combatLocker'`)은 `powered = !shed`로 그린다 — 수요 0(T1 · 평시 T2)이라 `powered = false`여도 '꺼짐'으로 그리지 않고, 차단(`shed`)됐을 때만 꺼짐이다. 전력 렌즈는 기존 규칙(차단 아니고 전력 없음 = `idle`) 그대로다.

## 5. 수식

```
hoursLeft(tick)   = max(0, durationHours − ⌊tick / tph⌋)        (게임시간)
solarFactor(h)    = sin(π × (h − sunriseHour) / (sunsetHour − sunriseHour))   (sunriseHour ≤ h ≤ sunsetHour, 아니면 0)
need              = fuelPerHour × (overdrive ? fuelMultiplier : 1)            (연료 단위/게임시간)
burned            = min(fuel, need)
frac              = need > 0 ? burned / need : 0
output            = powerDelta × (overdrive ? outputMultiplier : 1) × frac   (⚡)
heat'             = min(1, heat + overdrive.heatPerHour)   (과출력 가동 시)
heat'             = max(0, heat − heatRecoveryPerHour)     (그 외)
stored'           = snapToBounds(stored × (1 − k), 0, capacity, ε)          (🔋, 매시 충·방전 직전, 모든 축전기)
E_eq              = η × S / k        (일정 잉여 S ⚡에서의 자연 평형 천장, 🔋)
stored_n          = η·S·(1 − (1 − k)^n) / k                                  (빈 상태에서 n시간 뒤, 클램프 전)
delta             = G − D'                                                   (⚡)
charge_k          = min(headroom_k / efficiency, remaining / (n − k))        (⚡·게임시간 입력, 저장은 × efficiency)
discharge_k       = min(stored_k, remaining / (n − k))                        (🔋)
available         = max(0, Σ stored − Σ capacity × supportReserveRatio)      (🔋, 동작 축전기, PWR-35)
give_k            = min(g_k, remaining / (n − k)),  g_k = max(0, stored_k − capacity_k × supportReserveRatio)  (🔋, PWR-35)
supply            = shelter(잔여 > 0) + Σ output                              (⚡)
demand            = Σ (−powerDelta) (powered 소비자)                          (⚡)
```

- 각 기호의 출처(`config.<path>`)와 단위를 적는다.
- 클램프·반올림 위치를 명시한다.

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | GDD 원문 / 비고 |
|---|---|---|---|---|---|
| 쉘터 배터리 출력 | `[F]` | 10 | ⚡ | `powerConfig.shelterBattery.output` | `OQ-121` 쉘터 내장 배터리 |
| 쉘터 배터리 지속 | `[F]` | 360 | 게임시간 (15일 = 135,000틱) | `powerConfig.shelterBattery.durationHours` | `OQ-121` 15일 고정·재충전 불가 |
| 쉘터 배터리 경고 잔여 | `[T 72, 24]` | 72 / 24 | 게임시간 | `powerConfig.shelterBattery.warnHoursLeft` | 해석(W2-1, 3일·1일 전) |
| 연료 (목재 화력) | `[F]` | `wood` | 품목 | `powerConfig.fuelGenerators.woodGenerator.fuelItem` | 디렉터 W2-1 지시 |
| 연료 탱크 용량 | `[T 30]` | 30 | 연료 단위 | `powerConfig.fuelGenerators.woodGenerator.fuelCapacity` | 해석(W2-1, 하루 24 소모) |
| 시간당 연료 소모 | `[T 1]` | 1 | 연료 단위/게임시간 | `powerConfig.fuelGenerators.woodGenerator.fuelPerHour` | 해석(W2-1) |
| 자동 급유 기준 | `[T 0.5]` | 0.5 | 비율 (미만이면 급유) | `powerConfig.fuelGenerators.woodGenerator.refuelBelowRatio` | 해석(W2-1, `PWR-15`/`WLD-55`) |
| 과출력 배율 | `[T 1.4]` | 1.4 | 배 (⚡10 → ⚡14, +40%) | `powerConfig.fuelGenerators.woodGenerator.overdrive.outputMultiplier` | 디렉터 W2-1 지시 |
| 과출력 연료 배율 | `[T 2]` | 2 | 배 | `powerConfig.fuelGenerators.woodGenerator.overdrive.fuelMultiplier` | 디렉터 W2-1 지시 |
| 과출력 시간당 열 | `[T 0.1]` | 0.1 | 열/게임시간 (8시간 경고, 10시간 차단) | `powerConfig.fuelGenerators.woodGenerator.overdrive.heatPerHour` | 해석(W2-1) |
| 시간당 열 회복 | `[T 0.05]` | 0.05 | 열/게임시간 | `powerConfig.fuelGenerators.woodGenerator.heatRecoveryPerHour` | 해석(W2-1) |
| 과열 경고 비율 | `[T 0.8]` | 0.8 | 비율 (이상 경고, 1 = 차단) | `powerConfig.fuelGenerators.woodGenerator.heatWarnRatio` | 디렉터 W2-1 지시 |
| 태양광 낮 시작·끝 | `[T 6]` / `[T 18]` | 6 / 18 | 달력 시간 | `powerConfig.solarPanels.solarPanel.sunriseHour/sunsetHour` | 해석(W2-1, 정오 최대) |
| 축전기 용량 | `[T 120]` | 120 | 🔋 (⚡·게임시간) | `powerConfig.batteries.battery.capacity` | `OQ-108` |
| 축전기 충전 효율 `η` | `[T 0.80]` | 0.8 | 비율 (방전 무손실) | `powerConfig.batteries.battery.efficiency` | `OQ-108` 2026-12-07 개정 (1.0 → 0.80) |
| 축전기 자연 방전 `k` | `[T 0.015]` | 0.015 | 비율/게임시간 (`stored × (1 − k)`) | `powerConfig.batteries.battery.selfDischargePerHour` | `OQ-108` 2026-12-07 신설 (누전 — 평형 천장 `η·S/k`) |
| 축전기 `[기지 지원]` 예약 하한 | `[F 0.20]` | 0.2 | 비율 (1기 최대 전투 가용 96 🔋) | `powerConfig.batteries.battery.supportReserveRatio` | `OQ-320` 2026-12-07 개정 (`PWR-35`) |
| 축전기 건설비 | `[T 3~4]` | 강철 30 · 부품 **3** | 개 | `buildConfig.buildings.battery.cost` (참조 — SSOT는 `MAP-50`) | 2026-12-07 디렉터 (부품 2 → 3, 1막 도배 1차 경제 브레이크) |
| 축전기 저수위 경고 비율 | `[T 0.2]` | 0.2 | 비율 (하향 통과 시 1회) | `powerConfig.batteries.battery.lowWarnRatio` | `OQ-108` 축전기 20% 경고 |
| 차단 재가동 쿨타임 | `[T 1]` | 1 | 게임시간 | `powerConfig.loadShed.restartCooldownHours` | `OQ-108` 깜빡임 완화 |
| 차단 보호 종류 | 디렉터 확정 | `cooler`, `heater` | 설비 종류 | `powerConfig.loadShed.protectedKinds` | `OQ-120` 냉·난방기 마지막 |
| 차단 기준 종류 | `[F]` | `powerPanel` | 설비 종류 | `powerConfig.loadShed.referenceKinds` | `OQ-120`, `ARCH-18` |
| 수리 비용 | `[T]` | 목재·석재·강철 0, 부품 1 | 개 | `powerConfig.repair.cost` | 해석(W2-1) |
| 수리 작업량 | `[T]` | 150 | 작업량(틱@1.0) | `powerConfig.repair.workTicks` | 해석(W2-1) |
| 신규 발전기 자동 급유 기본값 | `[T]` | `true` | 불리언 | `powerConfig.autoRefuelDefault` | 해석(W2-1) |
| 빗물 태양광 배율 | `[T 0.8]` | 0.8 | 배 | `weatherConfig.rain.solarMultiplier` (`RainPowerEffects`) | `OQ-110` ③ 낮 발전 −20% |
| 빗물 합선 내구도 피해 | `[T 0.3]` | 0.3 | 비율 | `weatherConfig.rain.batteryShortDamage` (`RainPowerEffects`) | `OQ-110` ① |
| 설비 출력 (발전기 / 태양광 낮 최대 / 냉·난방기 / 조리대 / 전등 / 그 외) | GDD 잠정 | +10 / +16 / −3 / −3 / −1 / 0 | ⚡ | `buildConfig.buildings.<id>.powerDelta` (참조 — SSOT는 `MAP-50`) | GDD Block 1 전력 소비표 |
| 전도 (벽·문·바닥·전선 / 지붕) | 디렉터 확정 | `true` / `false` | — | `buildConfig.structures.<id>.conductsPower` (참조 — SSOT는 `MAP-20`) | `OQ-120` |
| 전도 설비 (배전반·발전기·태양광·축전기·냉·난방기·환풍기·조리대·연구대·전등 / 침대·식탁) | 디렉터 확정 | 전도 / 미전도 | — | `buildConfig.buildings.<id>.conductsPower` (참조 — SSOT는 `MAP-50`) | `OQ-120` |

## 7. 난수 사용처 (`ARCH-05`)

| 사용처 | 범위 | 분포 | 스트림 | 추첨 시점 | 근거 |
|---|---|---|---|---|---|

- 이 도메인은 난수를 사용하지 않는다 (모든 함수 결정론적).

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 격자 밖 타일 전도 판정 | `false` | `PWR-01` | ✅ `PWR-01` 전도 테스트 |
| 지붕만 있는 타일 | 전도하지 않음 | `PWR-01` | ✅ `PWR-01` 전도 테스트 |
| 그물 안에 `powerPanel`이 없음 | 해치 타일(그물에 있을 때), 아니면 `firstTile`이 기준 | `PWR-22` | ✅ `PWR-02` 지붕·해치 테스트 |
| 꺼진 소비자의 `restartTick` | 그대로 둔다(차단 아님) | `PWR-20` b | ✅ `WLD-12` 설비 명령 테스트 |
| 바뀌지 않은 매시 수지 | 같은 `buildingsById` 객체 반환 | `PWR-20` 4 | ✅ `PWR-20` 순수성 테스트 |
| 과열 차단 시간의 출력 | 이번 시간 출력은 유효, 다음 시간 0 | `PWR-14` | ✅ `PWR-20` 과열 테스트 |
| 고장 축전지에 비가 옴 | 다시 합선하지 않음 | `PWR-30` | `PWR-20` 빗물 합선 테스트 |
| 설비 해체 | 저장 에너지 소멸(슬롯째 사라짐) | `PWR-16` | ❌ 미커버 |
| 지붕 없는 발자국 칸이 1칸이라도 있음 | 합선 대상 (`해석(W2-1)`: 전부 지붕 아래여야 안전) | `PWR-30` | ✅ `PWR-20` 빗물 합선 테스트 |
| 태양광에는 지붕 검사 없음 | 비가 와도 합선하지 않고 ×0.8만 적용 (`해석(W2-1)`) | `PWR-13`·`30` | ✅ `PWR-20` 태양광 테스트 |
| 연료는 쉘터 창고에서만 보충 | 바닥 목재는 운반으로 창고에 들어가야 급유 가능 (`해석(W2-1)`) | `WLD-55` | ✅ `PWR-15`/`WLD-55` 급유 테스트 |
| 급유 = 운반 일, 수리 = 건설 일 | 역할·스킬은 `WorkConfig` 표 (`해석(W2-1)`) | `WLD-55`·`56` | ✅ 급유·수리 테스트 |
| 수리 비용은 배정 시점에 필요, 완료 시점에 소모 (없으면 작업 취소) | `해석(W2-1)` | `WLD-56` | ✅ `PWR-31`/`WLD-56` 수리 테스트 |
| 과출력 아니면 열 회복 (꺼짐·고장 포함) | `해석(W2-1)` | `PWR-14` | ✅ `PWR-20` 부분 연료 테스트 |
| `batteryLow` 비율 기준 | 동작 축전지 중 id 최소 설비의 `lowWarnRatio` (`해석(W2-1)`) | `PWR-20` f | ✅ `PWR-20` 저수위 테스트 |
| 빈 축전기의 자연 방전 | 손실 0, 슬롯을 쓰지 않아 설비 객체 유지 (`해석(PR-W3-0.5)`) | `PWR-16` | ✅ `PWR-16` 누전 테스트 |
| 꺼진·고장 축전기 | 자연 방전은 적용 (끄고 보관하는 우회 차단 — `해석(PR-W3-0.5)`) | `PWR-16` | ✅ `PWR-16` 누전 테스트 |
| 누전만으로 20% 문턱 통과 | `batteryLow` 1회 (`E₀` 기준) | `PWR-20` f | ✅ `PWR-16` 경보 테스트 |
| 누전 전에는 충분, 누전 후에는 부족 | 차단 (`E`는 누전 후) | `PWR-20` c·d | ✅ `PWR-16` 차단 테스트 |
| 예약 하한 아래에 있는 축전기 | `[기지 지원]`이 건드리지 않음 (같은 객체) | `PWR-35` | ✅ `PWR-35` 하한 테스트 |
| `[기지 지원]` 요청이 0·음수·`NaN`·`Infinity` | `invalidAmount` 거부 (`해석(PR-W3-0.5)`) | `PWR-35` | ✅ `PWR-35` 거부 테스트 |
| 바람·무드·전투 영향은 4주차 | W2-1 비 효과는 합선·태양광 ×0.8·실외 이동 ×0.9만 (`해석(W2-1)`) | `OQ-110` | ✅ 빗물·이동 테스트 |

## 9. 수용 테스트 목록

> 검수관(`REV-02`)이 `[F]` 항목과 규칙 ID의 코드·테스트 반영 여부를 이 표로 대조한다.

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `PWR` §6 | `power.test.ts` › `PWR config spec (fixed values live only here)` › `PWR [F] values: shelter battery, outputs, overdrive, battery, shedding, rain` | ✅ 커버 |
| `PWR-01` | `power.test.ts` › `PWR-01 conduction` › `walls, doors, floors, wires, conducting buildings and the hatch conduct; roofs, bare tiles and beds do not` | ✅ 커버 |
| `PWR-02` | `power.test.ts` › `PWR-02 power grid` › `numbers nets by smallest tile, joins 4-neighbours only, lists buildings and picks the reference tile` | ✅ 커버 |
| `PWR-02` | `power.test.ts` › `PWR-02 power grid` › `roofs do not conduct and the hatch is the reference without a panel; pure` | ✅ 커버 |
| `PWR-02` | `power.test.ts` › `PWR-02 power grid` › `the reference kind comes from loadShed.referenceKinds, never from the kind id (ARCH-18)` | ✅ 커버 |
| `PWR-04`·`05` | `power.test.ts` › `PWR-04/05 roles and slots` › `roles come from the registries` | ✅ 커버 |
| `PWR-05` | `power.test.ts` › `PWR-04/05 roles and slots` › `missing or wrongly typed slots read as defaults; writes merge and keep identity when unchanged` | ✅ 커버 |
| `PWR-10` | `power.test.ts` › `PWR-10 shelter battery pack (OQ-121)` › `counts down from 360 h by elapsed whole hours and never recharges` | ✅ 커버 |
| `PWR-10` | `power.test.ts` › `PWR-10 shelter battery pack (OQ-121)` › `warns at 72 h and 24 h left and reports depletion exactly at hour 360` | ✅ 커버 |
| `PWR-13` | `power.test.ts` › `PWR-13 solar daylight curve` › `is a half sine between sunrise and sunset and 0 at night` | ✅ 커버 |
| `PWR-22` | `power.test.ts` › `PWR-22 load-shedding order (OQ-120)` › `farthest first; equal distance: unprotected before cooler / heater, then larger tile index first` | ✅ 커버 |
| `PWR-20` | `power.test.ts` › `PWR-20 hourly balance` › `with no supply every consumer is shed in shedding order` | ✅ 커버 |
| `PWR-20` | `power.test.ts` › `PWR-20 hourly balance` › `sheds only until the remaining demand fits; the rest is powered` | ✅ 커버 |
| `PWR-20` | `power.test.ts` › `PWR-20 hourly balance` › `a shed consumer stays off until restartTick, then is restored when the power fits` | ✅ 커버 |
| `PWR-20` | `power.test.ts` › `PWR-20 hourly balance` › `surplus charges working batteries equally (water-filling), deficit discharges them equally` | ✅ 커버 |
| `PWR-20` | `power.test.ts` › `PWR-20 hourly balance` › `batteryLow fires once when the net ratio crosses the low threshold` | ✅ 커버 |
| `PWR-12`·`14` | `power.test.ts` › `PWR-20 hourly balance` › `a fuel generator burns fuel for its output; overdrive gives +40% for double fuel and heat` | ✅ 커버 |
| `PWR-12`·`14` | `power.test.ts` › `PWR-20 hourly balance` › `partial fuel gives proportional output and reports running out; heat recovers when not in overdrive` | ✅ 커버 |
| `PWR-14` | `power.test.ts` › `PWR-20 hourly balance` › `overdrive heat warns on crossing 80% and shuts the generator down at 100% until repaired` | ✅ 커버 |
| `PWR-13` | `power.test.ts` › `PWR-20 hourly balance` › `solar output follows the daylight curve, x0.8 in rain, 0 at night or when switched off` | ✅ 커버 |
| `PWR-30` | `power.test.ts` › `PWR-20 hourly balance` › `rain shorts a battery with an unroofed footprint tile: stored 0, durability -30%, broken (OQ-110 ①)` | ✅ 커버 |
| `PWR-20` | `power.test.ts` › `PWR-20 hourly balance` › `is pure: inputs untouched, nothing to change keeps the same buildingsById object` | ✅ 커버 |
| `PWR` §6 | `power.test.ts` › `PWR config spec (fixed values live only here)` › `PR-W3-0.5 battery physics (director 2026-12-07, OQ-108 revised): η 0.80, self-discharge 1.5%/h, support reserve 20%` | ✅ 커버 |
| `MAP-50` | `generate.test.ts` › `[T] PR-W3-0.5 (director 2026-12-07): the battery costs steel 30 + parts 3 (range 3~4, act-1 battery-spam brake)` | ✅ 커버 |
| `PWR-16` | `power.test.ts` › `PWR-16 battery physics (PR-W3-0.5) …` › `η: an empty battery charged for one hour stores exactly η × S` · `k is applied before the charge …` · `converges to the natural ceiling E_eq = η × S / k …` · `uses only config values …` · `every battery leaks — on, off or broken …` | ✅ 커버 (`PR-W3-0.5` 2단계 구현) |
| `PWR-20` c·d·f | `power.test.ts` › `PWR-16 battery physics (PR-W3-0.5) …` › `batteryLow compares the stored energy before the leak …` · `load shedding sees the stored energy after the leak (PWR-20 c before d)` (+ 기존 `PWR-20` 충방전·저수위·합선 테스트를 효율·누전 유도식으로 갱신) | ✅ 커버 (`PR-W3-0.5` 2단계 구현) |
| `PWR-35` | `power.test.ts` › `PWR-35 base support discharge (PR-W3-0.5) …` › `available = …` · `spends exactly the amount by water-filling …` · `never takes a battery below its own reserve …` · `rejects with nothing discharged …` · `snaps stored to its 0 / capacity boundaries` | ✅ 커버 (`PR-W3-0.5` 2단계 구현) |
| `PWR-40` | `power.test.ts` › `PWR-40 HUD summary` › `sums the last balance: supply, demand, storage, shed / broken counts, shelter hours` | ✅ 커버 |
| `PWR-40` | `power.test.ts` › `PWR-40 HUD summary` › `uses only config values (a custom config changes the result)` | ✅ 커버 |

## 10. 미결 사항

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| [`OQ-108`](OPEN_QUESTIONS.md#oq-108) | 쿨타임 `[T 1]`h · **2026-12-07 개정: 효율 `[T 0.80]` · 자연 방전 `[T 0.015]`/h · 건설비 부품 `[T 3]`** — `PR-W3-0.5` 2단계 1층 전력 스윕(`BALANCE_BENCH` `BNC-10`~`14`) 실측 완료(2026-12-08): 기준 셀 야간 정전 0 · 새벽 최저 31.9 🔋 · 최약 셀 정전 8.3% · ⚡16에서 2→4대 +3.8 🔋 천장 수렴 — `[T]` 값 유지 (`BALANCE_BENCH` §3-3) | `PWR-16`·`PWR-20`·`PWR-23` |
| [`OQ-320`](OPEN_QUESTIONS.md#oq-320) | 2026-12-07 개정: `[기지 지원]` = 🔋 단일 축 고정 에너지(약 `[T 25 🔋]` / 강 `[T 70 🔋]`), 예약 하한 `[F 20%]` — 방전 계약 `PWR-35`, 펄스·효과·쿨타임은 `CMB`(`PR-W3-1`) | `PWR-35` |
| [`OQ-110`](OPEN_QUESTIONS.md#oq-110) | 비 ② 풍력·⑤ 무드·⑥ 전투 영향은 4주차로 이관 (W2-1은 ①③④만) | `PWR-13`·`PWR-30` |
| [`OQ-120`](OPEN_QUESTIONS.md#oq-120) | 전도·차단 순서 결정 완료 (2026-12-02) | `PWR-01`·`PWR-02`·`PWR-22` |
| [`OQ-121`](OPEN_QUESTIONS.md#oq-121) | 쉘터 배터리 15일 고정·재충전 불가 결정 완료 (2026-12-02) | `PWR-10` |

---

## 11. 개편 R6 — 전력망 연결 방벽·성문 캐시 (2026-12-18)

> 근거: SSOT Q8-2, blueprint `PR-R6` ②③. 1막 3종 `[기지 지원]` 스펠의 발사 플랫폼은 전력망에 연결된 방벽·성문이다(펄스 발생기 삭제).

- **`PWR-80` 전력망 연결 성채 타일** — `building` 레이어 완공 구조물 중 `BuildConfig.structures[kind].fortification`이 `'rampart'` 또는 `'gate'`이고, 그 타일의 전력망(`PowerGrid.netByTile[tile] >= 0`)이 **축전기를 1기 이상 품은 망**(`PowerNet.hasBattery`)인 타일. 전력망 연결 성채 타일이 0개이면 3종 스펠은 모두 `noPoweredFortification`으로 거부된다(월드 Command 전단).
  - **개정 2026-12-18 (독립 검수 B-1):** 모든 방벽·성문은 `conductsPower: true`라 홀로 선 방벽 1칸도 자기만의 망을 이룬다. 그래서 `netByTile >= 0`만 보면 모든 방벽이 "전력 연결"이 되는 항진명제였다. SSOT Q8-1 "전력망(축전기)에 연결된 방벽/성문"에 맞춰 망 안에 축전기 역할 건물(`PowerConfig.batteries`에 있는 종류, 켜짐·고장 여부 무관)이 있어야 인정한다. 해치만 있는 망은 축전기가 아니므로 인정하지 않는다. 적이 전선·방벽을 부숴 `debris`(비전도)로 망이 끊기면 축전기 쪽에 남은 구간만 인정된다.
  - **`PowerNet.hasBattery`** — `computePowerGrid`가 망마다 채운다(망의 `buildingIds` 중 축전기 역할 종류가 있으면 `true`).
- **`PWR-81` `computePoweredFortCache(map, grid, buildConfig, maxRangeTiles)` / `nearestPoweredRampartByTile`** — 전력망 연결 성채 타일을 모두 시드로 4방향(상→좌→우→다) 멀티소스 BFS를 `maxRangeTiles`(12)까지 돌려, 모든 타일에서 가장 가까운 연결 성채 타일(`nearestTileByTile`, 없으면 `-1`)과 거리(`distanceByTile`, 없으면 `-1`)를 구한다. 동률은 BFS 이웃 순서·row-major 시드 순서로 결정된다. 파생 캐시이며 세이브하지 않는다.
- **`PWR-82` `getConnectedFortSegment(map, grid, buildConfig, startTile, maxLength, includeGates)`** — `startTile`이 자격 있는 연결 성채 타일(`PWR-80`, 축전기 망)이면, 같은 `netId`의 4연결 성채 타일을 BFS(상→좌→우→다)로 최대 `maxLength`칸 모아 **오름차순 타일 인덱스**로 반환한다. `includeGates=false`면 방벽만, `true`면 성문 포함. 자격 없으면 `[]`.

---

## 12. 개편 R7 — 구시대 중계기 전력 (2026-12-18)

> 근거: SSOT Q10-1 "가동 래치 & 전력(`⚡100`) … 배전반 전투 전력 전환 시 상시 유지 설비(`1순위`)", 글로벌 대원칙 8.

- **`PWR-90` 중계기 부하** — `oldWorldRelay`는 일반 소비자(`powerDelta −100`)다. 꺼져 있으면(`enabled: false` — 가동 전) 소비 0. 부하 차단 우선순위는 기존 `loadShed.priority.oldWorldRelay` **`[F 1]`** — 전투 전력 전환(`PWR-71`, 4순위 일괄 차단)에도 켜져 있다. 새 소비자 계열·동적 부하는 없다.
- **`PWR-91` "전력 정상 공급"** — 중계기 진행도(`WLD-243`)가 쌓이는 조건은 그 설비의 전력 슬롯 `powered === true`(켜짐 · 미고장 · 차단 안 됨 · 공급 충족)다. 슬롯은 25틱 실시간 평가(`PWR-20`)가 쓴다 — 정전·부하 차단으로 `powered`가 꺼지는 25틱 구간만큼 진행이 멈춘다(역행 없음).
