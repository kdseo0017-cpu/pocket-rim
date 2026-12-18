# `STY` — 스토리텔러 3주차 1차 (습격 스케줄 · 예고 · 기지 자산 · 웨이브 예산·구성) 구현 명세

> **개편 R2** 전력·공조·노출·날씨·조명·기능실 및 연동 규칙은 [실시간 명세](realtime.md)가 우선한다.

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `STY` ([`README.md`](README.md) §3) |
| 상태 | **✅ `PR-W3-2A` 2단계 구현 완료 (2026-12-09)** — `STY-01`~`50` 구현, 월드 연결 [`world.md`](world.md) `WLD-136`(5단계 끝 시간 버킷 · 예고 레이더→탐지기 · 도착 개시). `[T]` 후보는 [`OQ-334`](OPEN_QUESTIONS.md#oq-334) 실측 보고 / **초안 (`PR-W3-2A` `1A`, 2026-12-08)** — 3주차 스톱 게이트 결정 [`OQ-303`](OPEN_QUESTIONS.md#oq-303)(예산 · 기지 자산에서 방어 구조물·무기 제외) · [`OQ-304`](OPEN_QUESTIONS.md#oq-304)(MTB 균등 분포) · [`OQ-307`](OPEN_QUESTIONS.md#oq-307)(경보 레이더 ⚡) · [`OQ-308`](OPEN_QUESTIONS.md#oq-308)(감지기 1× 실시간 30~60초) · [`OQ-330`](OPEN_QUESTIONS.md#oq-330)(지원 변형 지휘병 일부 웨이브)을 규칙 ID로 옮겼다. 계약·설정·RED 테스트는 같은 1단계(`1B`), 구현은 Antigravity 선행 검수 뒤 2단계(워커) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 0(3트랙 스토리텔러 · 첫 습격 2~3일차), 4-3(습격 예산 공식 · 웨이브 비율 · 경보 레이더 6~8시간 · 근거리 감지기 30~60초), 1(전력 소비표 — 경보 레이더 ⚡2) |
| 코드 | `src/sim/storyteller/` (계약 `types.ts`, 진입 `index.ts`, 구현 `schedule.ts`·`budget.ts`·`compose.ts`, 테스트 `storyteller.test.ts`), 설정 `src/data/storytellerConfig.ts` / 월드 연결은 [`world.md`](world.md) `WLD-130`~`139` |
| 범위 밖 (후속 PR) | 트랙 A(기후 이벤트 — 현행 `TMP-06` 날씨는 유지) · 트랙 C(합류·상단, [`OQ-403`](OPEN_QUESTIONS.md#oq-403)) · 2막 막 보정 `×1.25`·공성 비율 · 엔딩 러시 · 적응 계수 · 위협 예보 4단계([`OQ-329`](OPEN_QUESTIONS.md#oq-329), 4주차) · 프롤로그([`OQ-324`](OPEN_QUESTIONS.md#oq-324), 4주차) · 야생동물 사냥(`PR-W3-2B`) |
| 관련 미결 질문 | 결정: 위 OQ 목록 / 신규: [`OQ-334`](OPEN_QUESTIONS.md#oq-334)(`STY` 1B 초기값 후보 일괄 확인) |

---

## 1. 범위

- **포함 (순수 함수, `world`를 모름):**
  - 습격 시각 스케줄 — 첫 습격(2~3일차) · 이후 트랙 B MTB 균등 분포(`STY-10`·`11`).
  - 예고 시각 — 쉘터 근거리 감지기(1× 실시간 30~60초) · 경보 레이더(6~8게임시간)(`STY-20`·`21`).
  - 기지 자산(방어 구조물·무기 제외) · 최근 3일 전력 공급 표본 · 습격 예산(`STY-30`~`32`).
  - 웨이브 구성 — 첫 습격 부랑 약탈자 1~2명 · 이후 사격/돌격/지원 3계열 비율 · 일부 웨이브 지원 변형 지휘병(`STY-40`~`42`).
  - 습격 1건의 확정 계획 `PlannedRaid`(웨이브 구성 + 예고 시각)과 스토리텔러 상태 전이(`STY-01`·`12`·`50`).
- **제외 (다른 도메인·월드):**
  - 적 생성·이동·사격·사기·퇴각·습격 종료 판정 — `world`(`WLD-131`·`132`) + `CMB`.
  - 경보 레이더의 건설 등록·전력 소비 — `MAP-58`·`PWR`(기존 소비자 규칙). 이 도메인은 "예고 시각에 레이더가 동작했는가"를 입력으로만 받는다.
  - 예고 화면 표시(칩·배너·자동 일시정지) — UI(`PR-W3-3`).
- **경계 입력:** 틱, 달력 설정, `storyteller` 스트림 `RngState`, 생존 정착민 수, 지도(`MapState` — 기지 자산), 건설 설정(`BuildConfig` — 방어 플래그·비용), 전력 공급 표본, `CombatConfig`(적 기준 eHP), 습격 종료 틱.
- **경계 출력:** 새 `StorytellerState`, `PlannedRaid`(습격 id · 도착 틱 · 예고 틱 2종 · 적 종류 목록), 새 `RngState`.

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/storyteller/*`는 자기 모듈과 `map`·`combat`·`rng`의 **`types`만** import한다(`../map/types`·`../combat/types`·`../rng/types`). 난수 함수는 `../rng` 진입점 import를 허용한다(`../rng`). `world`·`render`·`ui` 등은 import하지 않는다 — `src/arch.test.ts` `STY` 규칙 |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 월드 전체가 아니라 `RaidBudgetInput`(정착민 수 · 경과 일수 · 기지 자산 · 평균 공급)·`StorytellerState`만 받는다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 입력 불변, 모든 수치는 `storytellerConfig` 주입 |
| [`ARCH-04`](../ARCHITECTURE.md) 주기 | 스케줄·조성·전력 표본은 `storyteller` 매시 버킷(`WLD-17` 오프셋 300), 예고·도착 판정은 매 틱(정수 비교만) |
| [`ARCH-05`](../ARCHITECTURE.md) 시드 PRNG | **`storyteller` 스트림만** 쓴다(트랙 A 날씨 `TMP-06`와 공유 — GDD 3트랙 스토리텔러). 추첨 시점·순서는 §7 |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | 5단계 끝(건강·욕구·무드 뒤) — §4-2 |
| [`ARCH-12`](../ARCHITECTURE.md) 이벤트 | 예고·개시·종료는 `world`가 `SimEvent`(`causeKey: 'combat'`)로 낸다(`WLD-136`) |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | `StorytellerState`·`PlannedRaid`는 정수·배열·평면 객체만 — 세이브 v11(`WLD-96`) |
| [`ARCH-18`](../ARCHITECTURE.md) 데이터 주도 | 계열 → 적 종류, 방어 구조물 판정은 설정 표(`lineKinds` · 건설 레지스트리 `defense` 플래그)만 읽는다(적·구조물 id 분기 금지) |

## 3. 최소 상태 계약

> 정식 정의는 `src/sim/storyteller/types.ts`다.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `StorytellerState.nextRaidTick` | 다음 습격 도착 틱(시각만 정해진 상태), 없으면 `null` | 틱 | 저장 |
| `StorytellerState.plannedRaid` | 조성까지 끝난 다음 습격(`PlannedRaid`), 없으면 `null` | — | 저장 |
| `StorytellerState.raidsLaunched` | 지금까지 도착(개시)한 습격 수 = 다음 습격 id − 1 | 정수 `≥ 0` | 저장 |
| `StorytellerState.lastRaidEndedTick` | 마지막 습격이 끝난 틱, 없으면 `null` | 틱 | 저장 |
| `StorytellerState.supplySamples` | 최근 `powerWindowHours`개의 매시 전력 공급 표본(오래된 것부터) | ⚡ | 저장 |
| `PlannedRaid` | `raidId` · `arrivalTick` · `detectorWarningTick` · `radarWarningTick` · `enemyKinds`(웨이브 순서) · `budget`(첫 습격은 `null`) | 틱 · eHP | 저장 |
| `RaidBudgetInput` | 생존 정착민 수 · 경과 일수 · 기지 자산 · 평균 공급 | — | 파생 |

## 4. 규칙

### 4-1. 규칙 목록

#### 상태 · 활성 (`STY-01`~`03`)

- **`STY-01` 초기 상태** — `createStorytellerState()` = `{ nextRaidTick: null, plannedRaid: null, raidsLaunched: 0, lastRaidEndedTick: null, supplySamples: [] }`. 새 월드(`WLD-20`)와 v10 → v11 이관(`WLD-96`) 모두 이 값으로 시작한다.
  - 출처: `해석(PR-W3-2A 1A)`(필드 구성) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`STY-02` 습격 활성 플래그** — `storytellerConfig.raids.enabled [F true]`이 `false`면 `STY-10`~`12`·`50`을 전부 건너뛴다(상태 불변, 난수 소비 0). 전력 표본(`STY-31`)은 플래그와 무관하게 쌓는다. **1층 벤치(`sim:15d`)는 이 플래그를 끈 설정으로 돈다**([`BALANCE_BENCH.md`](../BALANCE_BENCH.md) `BNC-04` — 두 층 분리).
  - 출처: [`BALANCE_BENCH.md`](../BALANCE_BENCH.md) §1 ①(두 층을 하나의 거대 시뮬로 합치지 않는다), `해석(PR-W3-2A 1A)`(설정 플래그 · 표본은 계속) · 상태: 계약
- **`STY-03` 매시 처리 순서** — `storyteller` 버킷(`WLD-17` 오프셋 `300`) 틱의 5단계 끝에서 `runStorytellerHour`가 순서대로: ① 전력 공급 표본 추가(`STY-31`) ② 첫 습격 시각 예약(`STY-10`, 조건 성립 시) ③ 조성(`STY-12`, 조건 성립 시). 습격 종료 뒤 간격 추첨(`STY-11`)은 버킷이 아니라 **습격이 끝난 틱**에 1회 한다.
  - 출처: `ARCH-04`·`06`, `WLD-17`, `해석(PR-W3-2A 1A)` · 상태: 계약

#### 습격 시각 (`STY-10`~`12`)

- **`STY-10` 첫 습격 시각** **[개편 R5 개정 → `STY-61`·`62`: 자연 시각 식은 `STY-61`이 그대로 쓰고, 실제 첫 습격은 사물함 게이트로 정한다]** — `raidsLaunched = 0`, `nextRaidTick = null`, `plannedRaid = null`이고 지금 틱의 달력 일차(`WLD-16` `getGameTime(tick).day`)가 `firstRaid.fromDay [F 2]` 이상이면: `end = max(firstRaid.toDay [F 3]일차가 끝나는 틱(= toDay + 1일차 00:00의 틱), tick + ticksPerGameDay)`, `nextRaidTick = tick + ⌊f × (end − tick)⌋`(`f` = `storyteller` `nextFloat` 1회). 하한 `tick + ticksPerGameDay`는 3일차가 이미 지난 구 세이브(v10 → v11, `WLD-96`)에만 걸린다 — 첫 습격이 앞으로 1게임일 안. 귀결: 첫 습격은 2일차 00:00 이후 첫 버킷(2일차 00:48)부터 3일차 끝 직전 사이의 틱에 균등하게 놓인다. 1일차에는 난수를 쓰지 않는다(기존 1일차 날씨 순서 보존).
  - 출처: `GDD Block 0`(첫 습격 2~3일차), `OQ-304`(균등 분포), `해석(PR-W3-2A 1A)`(2일차 첫 버킷에 예약 · 남은 2일 구간 균등 · 지난 세이브 1게임일 하한 · `[F]` 표기 — 디렉터 지시 수치) · 상태: 계약
- **`STY-11` 다음 습격 간격 (트랙 B, 1막)** — 습격이 끝난 틱 `T`(`WLD-131`)에 1회: `days = minRestDays + f × (2 × mtbDays − 2 × minRestDays)`(`f` = `nextFloat` 1회 — `[R minRest ~ 2×MTB − minRest · 균등 · storyteller · 직전 습격 종료 시 1회]`), `nextRaidTick = T + ⌊days × ticksPerGameDay⌋`, `lastRaidEndedTick = T`. `mtbDays` **`6`**, `minRestDays` **`3`** → 3~9일, 평균 6일(**디렉터 2026-12-09 템포 압축** — 원안 `[T 10 (9~11)]` / `[T 6]`, GDD 1막 MTB 9~11 · 최소 6보다 빠르게).
  - 출처: `OQ-304`(`최소 휴식 ~ 2×MTB − 최소 휴식` 균등 · 직전 이벤트 종료 시 1회), `GDD Block 0`(트랙 B 1막 MTB 9~11 · 최소 6) · 상태: 계약
- **`STY-12` 조성 시점** — `nextRaidTick ≠ null`, `plannedRaid = null`이고 `tick ≥ nextRaidTick − compose.leadHours [T 8] × ticksPerGameHour`인 버킷에서 `composeRaid`(`STY-40`~`42` + `STY-20`)로 `plannedRaid`를 만들고 `nextRaidTick = null`. 조성은 습격 1건당 1회다(기지 자산·정착민 수는 이 시점 값). 조성 리드 시간은 레이더 최대 예고(`radarLeadHours.max [F 8]`)보다 짧지 않아야 한다(설정 전제, config 스펙 테스트).
  - 출처: `OQ-303`(변동 = 습격 예약 시 1회), `해석(PR-W3-2A 1A)`("습격 예약" = 조성 시점 · 리드 8게임시간 ≥ 레이더 예고) · 상태: 계약

#### 예고 (`STY-20`·`21`)

- **`STY-20` 예고 시각** — 조성할 때 함께 뽑는다:
  - **근거리 감지기(쉘터 내장, 항상 있음):** `detectorWarningTick = arrivalTick − ⌊s × ticksPerRealSecond1x⌋`, `s` = `[R 30~60 · 균등(실수) · storyteller · 조성 시 1회] 실시간초(1×)`(= 300~600틱).
  - **경보 레이더:** `radarWarningTick = arrivalTick − ⌊h × ticksPerGameHour⌋`, `h` = `[R 6~8 · 균등(실수) · storyteller · 조성 시 1회] 게임시간`.
  - 둘 다 `max(조성 틱, …)`로 자른다(과거 예고 없음).
  - 출처: `OQ-308`(1× 실시간 30~60초), `GDD §4-3`(레이더 인게임 6~8시간 전), `해석(PR-W3-2A 1A)`(실수 균등 · 조성 틱 하한) · 상태: 계약
- **`STY-21` 예고 발행 조건** — 월드(`WLD-136`)가 매 틱 확인한다: `tick = detectorWarningTick`이면 `raidWarning { source: 'detector' }` 1건. `tick = radarWarningTick`이면 **그 틱에 동작 중인 경보 레이더가 1기 이상**일 때만 `raidWarning { source: 'radar' }` 1건 — 동작 = `alarmRadar` 종류 · 켜짐(`enabled`) · 미고장 · 전력 공급됨(`PWR` 소비자 `powered`). 레이더가 없거나 꺼져 있으면 그 습격의 레이더 예고는 없다(나중에 지어도 소급하지 않음). 두 틱이 같으면 레이더 → 감지기 순.
  - 출처: `GDD §4-3`, `OQ-307`·`323`(절전령 중 레이더 기본 유지), `해석(PR-W3-2A 1A)`(동작 판정 = 전력 소비자 `powered` · 소급 없음 · 같은 틱 순서) · 상태: 계약

#### 기지 자산 · 예산 (`STY-30`~`32`)

- **`STY-30` 기지 자산** — `computeBaseAssets(map, build, config)` = 완공된 **구조물**(`map.structures` 각 칸)과 **설비**(`map.buildingsById`)마다 건설 비용(`cost`)의 자원별 수량 × `assetValuePerResource[자원]`의 합. 건설 레지스트리에서 **`defense: true`인 종류는 제외**한다(방호 토낭·강화 방호벽·~~사격 단상~~ — `MAP-56` · **`PR-S` S2: 방벽 · 성문 6종도 `defense: true`** — `MAP-75`, 사격 단상 삭제). 무기는 3주차에 아이템이 아니므로 대상이 없다(무기 제외 규칙은 4주차 장비 아이템 도입 시 같은 플래그로). 지붕(`cost` 없음)은 0. 창고 재고·지면 아이템은 넣지 않는다.
  - 출처: `OQ-303`(기지 자산에서 방어 구조물·무기 제외 · '방어 구조물' 목록 = 건설 레지스트리 플래그), `해석(PR-W3-2A 1A)`(자산 = 완공 건설 비용 가중합 · 재고 제외 · 자원 가중치) · 상태: 계약
- **`STY-31` 전력 공급 표본** — `storyteller` 버킷마다 `getPowerSummary(map, tick).supply`(`PWR`)를 `supplySamples` 끝에 붙이고 앞에서 잘라 최대 `budget.powerWindowHours [F 72]`개(최근 3게임일)만 둔다. 평균 공급 = 표본 산술 평균(표본 0개면 0).
  - 출처: `GDD §4-3`(최근 3일 이동평균 ⚡), `해석(PR-W3-2A 1A)`(표본 = 매시 공급 ⚡ · 단순 이동 평균) · 상태: 계약
- **`STY-32` 습격 예산** — `computeRaidBudget(input, variance, config)` =
  `(base + colonists × perColonist + day × perDay + assets × perAssetValue + avgSupply × perAvgSupply) × (1 + variance)`
  — `colonists` = 생존 정착민 수(행동불능 포함), `day` = 조성 틱의 달력 일차, `variance` = `[R −w ~ +w · 균등(실수) · storyteller · 조성 시 1회]`, `w = budget.variance [T 0.12 (0.10~0.15)]`. 막 보정은 1막 `×1`(2막 `×1.25`는 2막 1A). 결과는 eHP 단위(`STY-41` 유닛 코스트와 같은 축).
  - 출처: `GDD §4-3` 예산 공식, `OQ-303`(계수 = 시뮬레이터 역산 · 변동 10~15% 균등), `해석(PR-W3-2A 1A)`(계수 초기값 후보 — [`OQ-334`](OPEN_QUESTIONS.md#oq-334)) · 상태: 계약

#### 웨이브 구성 (`STY-40`~`42`)

- **`STY-40` 첫 습격 (부랑 약탈자)** — `raidsLaunched = 0`인 조성은 예산을 쓰지 않는다: `enemyKinds` = `firstRaid.kind`(`vagrantRaider`) × `n`, `n` = `[R 1~2 · 정수 균등 · storyteller · 조성 시 1회]`(`firstRaid.count [F 1~2]`), `budget = null`.
  - 출처: 디렉터 `PR-W3-2A` 지시(첫 습격 2~3일차 부랑 약탈자 1~2명), `CMB-30` · 상태: 계약
- **`STY-41` 웨이브 구성 (2회차부터)** — 유닛 코스트 `cost(kind) = combatConfig.enemies[kind].baseEhp × composition.unitCostPerEhp [T 1]`. 남은 예산 `B`에서 한 명씩 더한다: 이미 뽑힌 계열별 수 `count[l]`, 다음 순번 `k = Σcount + 1`에 대해 계열마다 부족분 `lineShares[l] × k − count[l]`이 가장 큰 계열(동률 = `ENEMY_LINE_ORDER` `shooter → assault → support` 순)을 고르고, 그 계열의 적 `lineKinds[l]`를 추가(`B −= cost`). `B < cost(그 종류)`이거나 인원이 `maxUnits [T 12]`에 닿으면 멈춘다. 결과가 0명이면 `minUnits [F 1]`명을 같은 규칙으로 강제로 채운다(예산 부족이어도 습격은 1명 이상). 계열 비율 `lineShares` = 사격 `[T 0.60]` · 돌격 `[T 0.25]` · 지원 `[T 0.15]`.
  - 출처: `GDD §4-3`(웨이브 비율 견제 55~65% / 돌격 20~30% / 공성 10~15%), `OQ-303`(유닛 코스트 = 기준 eHP 비례), 디렉터 `PR-W3-2A` 지시(부랑 + 돌격·사격·지원), `해석(PR-W3-2A 1A)`(1막 대응 — 견제 → 사격 계열, 돌격 → 돌격, 공성 몫 → 지원 · 최대 부족분 탐욕 배정 · 최소 1명) · 상태: 계약
- **`STY-42` 지원 변형 지휘병** — `STY-41` 결과가 `commander.minWaveSize [T 3]`명 이상이면 `nextChance(commander.waveChance` **`0.5`**`)` 1회(**디렉터 2026-12-09 지휘병 빈도 상향** — 원안 `[T 0.35]`). 성공하면 웨이브의 **첫 지원 계열 적**(없으면 마지막 적)을 `commander.kind`(`raiderCommander`)로 바꾼다(인원 수 불변, 예산 재계산 없음). 웨이브당 지휘병은 최대 1명. `minWaveSize` 미만이면 난수를 쓰지 않는다.
  - 출처: `OQ-330` 개정(일부 1막 웨이브에만 섞이는 지원 변형 1종), `BALANCE_BENCH` §4(지휘병 Δ), `해석(PR-W3-2A 1A)`(섞이는 확률 · 최소 인원 · 교체 대상) · 상태: 계약

#### 개시 · 종료 (`STY-50`)

- **`STY-50` 습격 개시** — 월드가 `tick = plannedRaid.arrivalTick`인 틱에 `launchPlannedRaid(state)` → `{ state: { …, plannedRaid: null, raidsLaunched + 1 }, raid: plannedRaid }`. 적 생성·`raidStarted`는 `WLD-131`. 습격이 진행 중이면(이전 습격 미종료) 도착을 그 습격이 끝난 다음 틱으로 미룬다(`arrivalTick`만 갱신, 예고 재발행 없음).
  - 출처: `해석(PR-W3-2A 1A)`(동시 습격 없음 · 미룸) · 상태: 계약

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 | 비고 |
|---|---|---|---|
| `runStorytellerHour` (`STY-03`: `31` → `10` → `12`) | 5 (끝) | `storyteller` 버킷(오프셋 300) | 건강·욕구·무드 뒤 |
| 예고 발행 (`STY-21`) | 5 (끝) | 매 틱 (정수 비교) | `WLD-136` |
| `launchPlannedRaid` (`STY-50`) | 5 (끝) | 매 틱 (정수 비교) | 생성된 적은 다음 틱 3단계부터 행동 |
| `scheduleNextRaid` (`STY-11`) | 5 | 습격이 끝난 틱 | `WLD-131` |

### 4-3. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 같은 버킷에 첫 예약 조건 + 조성 조건 | 예약(`STY-10`) 후 같은 버킷에서 조성 조건을 다시 본다 | `STY-03` |
| 레이더 예고 틱 = 감지기 예고 틱 | 레이더 → 감지기 순으로 2건 | `STY-21` |
| 도착 틱에 이전 습격 진행 중 | 도착을 종료 다음 틱으로 미룸 | `STY-50` |
| 습격 비활성(`enabled false`) | 예약·조성·개시 없음, 표본은 계속 | `STY-02` |
| 예산 < 최소 유닛 코스트 | 1명 강제 | `STY-41` |

### 4-4. 개편 R5 — 첫 습격 ↔ T1 전투 사물함 게이트 (2026-12-18)

> 근거 원문: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q7-2 "초반 소프트락 차단" · Q10-2 "첫 습격 ↔ T1 전투 사물함 연동", [`pocket_rim_v2_architecture_blueprint.md`](../pocket_rim_v2_architecture_blueprint.md) §4-3 `PR-R5` ③-4 · ④-3. `STY-10`을 `STY-61`·`62`가 대체한다. 습격 주기 `mtb 4.5일`·예고 `24h`·레이더 2단은 `R7`이다(이번 PR은 `trackB`·`leadHours`를 바꾸지 않는다).

- **`STY-60` 사물함 준비 시각 래치** — `StorytellerHourInput`에 평면 불리언 **`hasCompletedCombatLocker`**를 더한다(완공 `combatLocker`가 1기 이상 — 월드가 계산, 스토리텔러는 맵·건물을 읽지 않는다). 상태 `lockerReadyTick: number | null`(새 월드 `null`): 매시 버킷에서 입력이 `true`이고 값이 `null`이면 그 버킷 틱을 적는다. 한 번 적으면 다시 `null`이 되지 않는다(사물함은 파괴·철거되지 않는다 — `MAP-126`). 1일차에도 적는다.
  - 원문: DAG ④-3 "`hasCompletedCombatLocker: boolean`을 평면 불리언 입력으로".
- **`STY-61` 첫 습격 창 (1회 추첨)** — `raidsLaunched = 0`, `plannedRaid = null`, `firstRaidWindow = null`이고 지금 버킷의 일차가 `firstRaid.fromDay [F 2]` 이상이면 `f` = `storyteller` `nextFloat` **1회**로:
  - `naturalTick` = `STY-10`과 같은 식 — `end = max(toDay [F 3]일차가 끝나는 틱, tick + ticksPerGameDay)`, `tick + ⌊f × (end − tick)⌋`.
  - `deadlineTick` = `lockerGate.forcedFromDay [F 4]`일차 00:00의 틱 `+ ⌊f × (forcedToDay [F 5] − forcedFromDay + 1) × ticksPerGameDay⌋`(= 4~5일차 안).
  - 상태 `firstRaidWindow = { naturalTick, deadlineTick }`. 1일차에는 난수를 쓰지 않는다(난수 소비 횟수 = 기존 `STY-10`과 같음).
  - 원문: SSOT Q10-2 "미건설 시 `4~5일차` 강제 발동".
- **`STY-62` 첫 습격 목표 시각** — `raidsLaunched = 0`, `plannedRaid = null`, `firstRaidWindow ≠ null`인 매 버킷에서(`STY-61` 직후 같은 버킷 포함) `nextRaidTick =`
  - `lockerReadyTick = null` → `deadlineTick`
  - 그 밖 → `min(deadlineTick, max(naturalTick, lockerReadyTick + lockerGate.graceHours [F 12] × ticksPerGameHour))`
  - 그 뒤 `STY-12` 조성 조건을 같은 버킷에서 본다. 조성(`plannedRaid ≠ null`) 뒤로는 다시 계산하지 않는다.
  - 귀결: 사물함이 일찍 지어지면 2~3일차 자연 시각, 늦게 지어지면 완공 +12h, 끝내 안 지으면 4~5일차.
  - 원문: SSOT Q10-2 "`2일차 이후 & T1 전투 사물함 완공(+12h 유예)` 시 발동" · DAG ③-4.
- **`STY-63` 경고 칩 조건 `isFirstRaidLockerWarning(state, day, hasCompletedCombatLocker, config)`** — `raidsLaunched = 0 ∧ day ≥ lockerGate.warnFromDay [F 2] ∧ hasCompletedCombatLocker = false`. 순수 조회(상태·난수 불변). 화면은 `WLD-208`.
  - 원문: SSOT Q10-2 "2일차부터 경고 칩 노출".
- **`STY-64` 경계** — `src/sim/storyteller`는 `combatLocker` 종류 · 사물함 상태 · 전투 전력 상태를 읽지 않는다(`arch.test.ts` STY 경계 유지 + R5 검사). **1B 개정:** 1A 문장 "`buildingsById`·`map` 건물을 읽지 않는다"는 사실과 달라 고쳤다 — `budget.ts`가 이미 `STY-30` 기지 자산가치에 `buildingsById`를 읽는다. 사물함 정보는 `STY-60` 불리언 하나뿐이다.
  - 원문: DAG ④-3.

**해석(R5) — 스토리텔러:** ① "+12h 유예"는 스토리텔러가 사물함 완공을 처음 본 **매시 버킷 틱**부터 잰다(평면 불리언만 받으므로 정확한 완공 틱을 모른다 — 최대 1게임시간 늦음). ② 자연 시각과 강제 시각은 **같은 `f` 1개**로 정한다 — 난수 소비 횟수가 R5 전과 같아 1~2일차 날씨 순서가 바뀌지 않는다. ③ 강제 상한 안에서도 사물함이 지어지면 목표가 앞당겨질 수 있지만 완공 +12h보다 이르지는 않다. ④ 저장 필드 `lockerReadyTick`·`firstRaidWindow`는 R5 새 필드라 없는 세이브는 `invalidSave`(`WLD-210`).

**해석(R5 1B) — 스토리텔러 계약:** ⑤ `STY-61` `deadlineTick`은 `naturalTick` 아래로 내려가지 않게 `max(naturalTick, …)`로 둔다(4일차 직전 늦은 버킷에서 창을 처음 뽑을 때 강제 시각이 자연 시각보다 이른 모순을 막는다). ⑥ `STY-60` 래치는 습격이 꺼진 동안(`STY-02`)에도 돈다 — 다시 켰을 때 완공 시각을 잃지 않게. ⑦ 계약은 `StorytellerLockerGateApi.isFirstRaidLockerWarning`, 구현은 `src/sim/storyteller/schedule.ts`.

### 4-5. 개편 R7 — 습격 주기 4.5일 · 24h 예고 2단 · 4방위 · 최대 24명 · 중계기 3파 (2026-12-18)

> 근거 원문: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q10-1 · Q10-2, [`pocket_rim_v2_architecture_blueprint.md`](../pocket_rim_v2_architecture_blueprint.md) §4-3 `PR-R7` ②③④, 드라이브 마스터 기획서 v2.0 §4-3-1 · §4-3-2 · §4-2 적 로스터(공성 병기). **이 절은 §4-1 `STY-11`(수치) · `STY-12`(리드) · `STY-20`(레이더 예고) · `STY-41`(최대 인원·계열)보다 우선한다.**

- **`STY-70` 습격 주기 (트랙 B, R7)** — `trackB.mtbDays` **`[F 4.5]`** · `minRestDays` **`[F 3]`**. 식은 `STY-11` 그대로(`days = minRest + f × (2 × mtb − 2 × minRest)`) → 3~6일 균등, 평균 4.5일.
  - 원문: SSOT Q10-2 "`mtb 4.5일 / minRest 3일` (`3~6일` 간격, 평균 `4.5일`)".
- **`STY-71` 조성 리드 24h** — `compose.leadHours` **`[F 24]`**. config 전제: `compose.leadHours ≥ warnings.signLeadHours`.
  - 원문: SSOT Q10-2 "`compose.leadHours: 8 → 24`".
- **`STY-72` 24h 예고 시작 틱 (레이더 무관)** — `warnings.radarLeadHours`(6~8 난수)를 **삭제**하고 `warnings.signLeadHours` **`[F 24]`**(고정)로 바꾼다. `PlannedRaid.radarWarningTick = max(조성 틱, arrivalTick − signLeadHours × ticksPerGameHour)` — **필드 이름은 유지**하되 뜻은 "24h 예고(징후/스캔) 시작 틱"이다(레이더가 없어도 이 틱에 징후 예고가 나간다 — `WLD-249`). 근거리 감지기 예고(`detectorWarningTick`, 1× 실시간 30~60초)는 그대로다.
  - 원문: SSOT Q10-2 "레이더 전(기본): 도착 `24h` 전부터 적 접근 징후 · 하루 내 예상 · 대략적 방향(4방위)만 … + 도착 `30~60초` 전 쉘터 직전 경보 / 레이더 후: 도착 `24h` 전부터 정확한 카운트다운 + 정확한 적 병종 조합 + 정확한 주공 지점 마커".
- **`STY-73` 습격 방향 (4방위)** — `RaidDirection = 'north' | 'east' | 'south' | 'west'`(`RAID_DIRECTIONS` 이 순서). `PlannedRaid.directions: readonly RaidDirection[]`(1개 또는 2개, 서로 다름). 조성할 때 뽑는다: 주 방향 = `RAID_DIRECTIONS[nextInt(0, 3)]`, 웨이브 사양의 `directionCount = 2`일 때만 둘째 방향 = `RAID_DIRECTIONS[(주 방향 순번 + 1 + nextInt(0, 2)) mod 4]`. 첫 습격(`STY-40`)도 주 방향 1개를 뽑는다.
  - **난수 순서(§7 개정):** 레이더 `h` 추첨 자리에서 방향을 뽑는다 — 첫 습격 = 인원 → 주 방향 → 감지기 `s`, 2회차부터 = 변동 `v` → (인원 ≥ 3이면) 지휘병 확률 → 주 방향 → (`directionCount = 2`면) 둘째 방향 → 감지기 `s`. 1방향 웨이브의 추첨 횟수는 R7 전과 같다.
  - 원문: SSOT Q10-2 "대략적 방향(4방위)", DAG `PR-R7` ② "4방위 스폰 방향".
- **`STY-74` 정보 노출 필터 `getRaidIntel(plan, tick, radarOperating)`** (순수 조회) —
  - `plan = null` 또는 `tick < plan.radarWarningTick` → `null`(아무것도 모름).
  - `radarOperating = false` → `{ level: 'sign', directions }`(규모·병종·정확한 시각 비공개).
  - `radarOperating = true` → `{ level: 'scan', directions, arrivalTick, enemyKinds }`.
  - 정보는 조성 때 `PlannedRaid`에 이미 저장돼 있고 노출만 레이더 동작 여부로 파생한다 — **레이더를 도착 10h 전에 늦게 완공·가동해도 그 틱부터 `scan`**.
  - 원문: DAG `PR-R7` ④ "예고 정보를 `PlannedRaid`에 저장하고 노출 필터만 레이더 가동 여부로 파생".
- **`STY-75` 적 상한 24명** — `composition.maxUnits` **`[F 24]`**.
  - 원문: SSOT Q10-2 "`12 → 24`명".
- **`STY-76` 중계기 입력과 상태** — `StorytellerHourInput.relay: { activatedTick: number | null; completedTick: number | null }`(평면 정수 — 월드 `WLD-240`이 넘긴다, 스토리텔러는 건물·전력을 읽지 않는다). 상태 `relayWavesComposed: number`(새 월드 `0`) · `relayCompletionHandled: boolean`(새 월드 `false`). `PlannedRaid.relayWave: number | null`(중계기 웨이브 번호, 일반 습격 `null`).
  - **웨이브 도착 시각** `relayWaveArrival(n) = activatedTick + H(n) × ticksPerGameHour`, `H(n) = relay.waveHours[n − 1]`(`[F 12, 36, 60]`, `n ≤ 3`), `n > 3`이면 `H = waveHours[2] + (n − 3) × relay.extraIntervalHours [F 24]`(= 84 · 108 · …).
  - 원문: SSOT Q10-1 "가동 후 `12h`(1파) → `36h`(2파, 공성 병기) → `60h`(3파, 다방면 총공세) … `100%` 완료 전까지 `24h` 간격 추가 공세(4파, 5파…)".
- **`STY-77` 중계기 가동 중 운용 (매시 버킷, `raids.enabled`)** — `relay.activatedTick ≠ null ∧ relay.completedTick = null`이면 `STY-03`의 ②③ 대신:
  1. 일반 습격 예약 `nextRaidTick`을 `null`로 비운다(가동 중에는 중계기 웨이브가 정규 습격을 대신한다). 습격이 끝난 틱의 `STY-11` 추첨은 그대로 하되(난수 순서 보존), 다음 버킷에서 이 규칙이 다시 비운다.
  2. `plannedRaid = null`이면 `n = relayWavesComposed + 1`, `a = relayWaveArrival(n)`. `tick ≥ a − compose.leadHours × ticksPerGameHour`이면 그 버킷에서 웨이브 `n`을 조성한다(`STY-79`) — 도착 = `max(a, tick + 1)`, `relayWavesComposed = n`. 1파는 가동 직후 첫 버킷에서 조성된다(12h < 24h 리드).
  3. 이미 조성된 일반 습격(`plannedRaid ≠ null ∧ relayWave = null`)은 그대로 둔다 — 도착·개시 뒤 다음 버킷부터 중계기 웨이브를 조성한다.
  - 원문: SSOT Q10-1(타임라인), 해석(R7 — 아래).
- **`STY-78` 1막 완료 처리** — `relay.completedTick ≠ null ∧ relayCompletionHandled = false`인 첫 버킷: ① `plannedRaid`가 중계기 웨이브(`relayWave ≠ null`)이면 취소(`null`, 예고·개시 없음) ② `nextRaidTick = max(nextRaidTick ?? 0, completedTick + relay.restDays [F 4] × ticksPerGameDay)` ③ `relayCompletionHandled = true`. 그 뒤는 `STY-03` 일반 운용(트랙 B)으로 돌아간다(2막 규칙은 2막 1A).
  - 원문: SSOT Q10-1 "완료 즉시 `4일` 휴식기를 보장", DAG `PR-R7` ③-2.
- **`STY-79` 중계기 웨이브 구성** — 웨이브 사양 `relay.waves[n − 1]`(`n ≤ 3`) / `relay.extraWave`(`n > 3`) = `{ budgetMultiplier, siegeShare, directionCount }`. 예산 = `STY-32` × `budgetMultiplier`. 계열 비율 = 기존 `lineShares`(사격·돌격·지원) × `(1 − siegeShare)` + 공성 `siegeShare`, 계열 순서 `ENEMY_LINE_ORDER = shooter → assault → support → siege`, 공성 계열 적 = `lineKinds.siege`(`siegeRam` — `CMB-100`). `STY-41`의 탐욕 배정·최대 24명·최소 1명, `STY-42` 지휘병, `STY-73` 방향을 그대로 쓴다.
  - `[T]` 초기값: 1파 `{ 1.0, 0, 1 }` · 2파(공성 병기) `{ 1.2, 0.2, 1 }` · 3파(다방면 총공세) `{ 1.5, 0.1, 2 }` · 4파+ `{ 1.3, 0.1, 2 }`. 일반 습격의 공성 몫은 `0`(일반 웨이브에는 공성 병기 없음).
  - 원문: SSOT Q10-1 "`36h`(2파, 공성 병기) → `60h`(3파, 다방면 총공세)".
- **`STY-7A` 경계** — `src/sim/storyteller`는 여전히 `sim/power`·`sim/world`를 import하지 않는다(`arch.test.ts` `STY` — DAG `PR-R7` ③-5). 중계기 정보는 `STY-76` 평면 입력뿐이다.

**해석(R7) — 스토리텔러:** ① 24h 예고 이벤트는 레이더가 없어도 나간다(`source: 'sign'` — 징후). 레이더가 동작하면 같은 틱에 `source: 'radar'` 1건만 나간다(`WLD-249`). ② 조성 리드(24h)와 예고 시작(24h)이 같아 조성 버킷 = 예고 시작 틱이다. ③ 방향은 조성 때 정해 저장하고, 레이더 유무는 노출만 바꾼다. ④ 중계기 가동 중에는 정규 습격을 멈추고 웨이브만 온다 — SSOT가 가동 뒤 타임라인만 정했으므로 정규 습격과의 겹침은 없앴다(가동 직전에 이미 조성된 정규 습격 1건은 그대로 온다). ⑤ 웨이브 도착이 이전 습격 진행으로 밀리면(`STY-50`) 다음 웨이브 시각은 원래 표를 따르되 이미 지난 시각이면 조성 즉시 다음 틱으로 잡는다. ⑥ 1막 완료 시 아직 오지 않은 중계기 웨이브는 취소한다(잔존 적 0은 월드가 확인한 뒤에만 완료되므로 진행 중 웨이브는 없다). 월드는 1~3파가 모두 개시된 뒤에만 완료하므로(`WLD-244`, R7 독립 검수 B1) 취소되는 것은 추가 공세(4파+)뿐이다. ⑦ 웨이브 사양 수치(`budgetMultiplier`·`siegeShare`)는 `[T]` — BNC 실측(R8) 뒤 조정. **R8 실측 결과(2026-12-18, [`act1Wrap.md`](act1Wrap.md) §6-1): 조정 보류.** 정착민 8명 후반 기지 실전투에서 웨이브 배율을 ×0.5까지 낮춰도(1파 = 정규 습격의 절반) 완료 전에 패배했다. ×1.0 1파(적 8명)는 정착민 8명을 약 55분 만에 전원 행동불능으로 만들었고, 그동안 쓰러진 적은 2명뿐이었다. 원인은 웨이브 배율이 아니라 정규 습격 자체(`STY-32` 예산 · 장기전 임시 적 체력 ×3.5) 대 정착민 화력이다. 웨이브를 정규 습격보다 약하게 낮추면 SSOT Q10-1(1파 정규 · 2파 공성 · 3파 전면)과 어긋나므로, [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 5(밸런스는 마지막에 한꺼번에)에 따라 전투 밸런스를 맞출 때 함께 조정한다.

## 5. 수식

```
첫 습격        nextRaidTick = t + ⌊f × (end(toDay) − t)⌋                  (day(t) ≥ fromDay)
간격           days = minRest + f × 2 × (mtb − minRest),  next = T + ⌊days × D⌋
예산           B = (base + n·A + day·Bd + assets·C + avgSupply·D') × (1 + v),  v ∈ [−w, +w)
유닛 코스트    cost(k) = baseEhp(k) × unitCostPerEhp
계열 선택      argmax_l ( share_l × k − count_l ),  동률 shooter → assault → support
예고           detector = arrival − ⌊s × 10⌋ (s ∈ [30, 60)),  radar = arrival − ⌊h × 375⌋ (h ∈ [6, 8))
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 출처 / 비고 |
|---|---|---|---|---|---|
| 습격 활성 | `[F]` | `true` | — | `storyteller.raids.enabled` | `STY-02` (1층 벤치는 `false`) |
| 첫 습격 일차 | `[F 2~3]` | 2 ~ 3 | 게임일 | `storyteller.firstRaid.fromDay` / `.toDay` | 디렉터 지시 |
| 첫 습격 인원 | `[F 1~2]` | 1 ~ 2 | 명 | `storyteller.firstRaid.count` | 디렉터 지시 |
| 트랙 B MTB / 최소 휴식 (1막) | 디렉터 확정 (2026-12-09 템포 압축, 원안 `[T 10 (9~11)]` / `[T 6]`) | 6 / 3 | 게임일 | `storyteller.trackB.*` | `GDD Block 0`, `OQ-304`, 디렉터 `/grill-me` |
| 조성 리드 | `[T 8]` | 8 | 게임시간 | `storyteller.compose.leadHours` | 해석 (≥ 레이더 최대 예고) |
| 감지기 예고 | `[R 30~60]` | 30 ~ 60 | 실시간초(1×) | `storyteller.warnings.detectorLeadRealSeconds` | `OQ-308` |
| 레이더 예고 | `[R 6~8]` | 6 ~ 8 | 게임시간 | `storyteller.warnings.radarLeadHours` | `GDD §4-3` |
| 예산 기본값 · A · B · C · D | `[T]` | 150 · 40 · 8 · 0.08 · 3 | eHP · eHP/명 · eHP/일 · eHP/자산 · eHP/⚡ | `storyteller.budget.*` | `OQ-303` → 1B 후보 (`OQ-334`) |
| 예산 변동 폭 | `[T 0.12 (0.10~0.15)]` | 0.12 | 비율 | `storyteller.budget.variance` | `OQ-303` |
| 전력 표본 창 | `[F 72]` | 72 | 게임시간 | `storyteller.budget.powerWindowHours` | `GDD §4-3` 최근 3일 |
| 자원 가중치 (목재·석재·강철·부품·직물) | `[T]` | 1 · 1 · 2 · 10 · 1 | 자산/개 | `storyteller.budget.assetValuePerResource` | 1B 후보 (`OQ-334`) — 직물 1은 `1B` 해석(토낭 비용 `ResourceId` 추가에 따른 표 완결성) |
| 유닛 코스트 | `[T 1]` | 1 | eHP당 | `storyteller.composition.unitCostPerEhp` | `OQ-303` |
| 계열 비율 (사격·돌격·지원) | `[T]` | 0.60 · 0.25 · 0.15 | 비율 | `storyteller.composition.lineShares` | `GDD §4-3` 1막 대응 |
| 최소 · 최대 인원 | `[F 1]` · `[T 12]` | 1 · 12 | 명 | `storyteller.composition.minUnits` / `.maxUnits` | 해석 |
| 지휘병 확률 / 최소 웨이브 | 디렉터 확정 (2026-12-09, 원안 `[T 0.35]`) / `[T 3]` | 0.5 / 3 | 확률 / 명 | `storyteller.composition.commander.*` | `OQ-330` → 1B 후보, 디렉터 `/grill-me` |

## 7. 난수 사용처 (`ARCH-05`)

모두 `storyteller` 스트림. 아래 순서가 그 시점의 추첨 순서다.

| 사용처 | 범위 | 분포 | 추첨 시점 | 근거 |
|---|---|---|---|---|
| 첫 습격 시각 `f` | `[0, 1)` | 균등 | 첫 예약 버킷 1회 | `STY-10` |
| 다음 간격 `f` | `[0, 1)` | 균등 | 습격 종료 틱 1회 | `STY-11` |
| 조성 — 첫 습격 | 인원 1~2 → ~~레이더 `h`~~ **주 방향 0~3**(R7) → 감지기 `s` | 정수 균등 · 정수 균등 · 균등 | 조성 버킷 1회 | `STY-40`·`73`·`20` |
| 조성 — 2회차부터 | 변동 `v` → (인원 ≥ 3이면) 지휘병 확률 → ~~레이더 `h`~~ **주 방향 0~3 → (2방향 웨이브면) 둘째 0~2**(R7) → 감지기 `s` | 균등 · 확률 · 정수 균등 · 정수 균등 · 균등 | 조성 버킷 1회 | `STY-32`·`42`·`73`·`20` |

- 날씨(`TMP-06`)도 같은 스트림을 쓴다. 1일차에는 습격 추첨이 없으므로 1일차 날씨 순서는 `PR-W3-2A` 전과 같다(`STY-10`). `STY-02` 비활성이면 습격 추첨이 전혀 없다.

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 1일차 버킷 | 예약 없음, 난수 0 | `STY-10` | `storyteller.test.ts` |
| 2일차 첫 버킷 | 예약, 도착 ∈ `[t, end(3일차))` | `STY-10` | `storyteller.test.ts` |
| 예산 0 이하 | 1명(사격 계열) | `STY-41` | `storyteller.test.ts` |
| 인원 2명 웨이브 | 지휘병 추첨 없음 | `STY-42` | `storyteller.test.ts` |
| 방어 구조물만 지은 기지 | 자산 0 | `STY-30` | `storyteller.test.ts` |
| 표본 73개째 | 가장 오래된 것 버림 | `STY-31` | `storyteller.test.ts` |
| 예고 틱이 조성 틱보다 앞 | 조성 틱으로 자름 | `STY-20` | `storyteller.test.ts` |
| 모든 함수 입력 | 불변 | `ARCH-03` | 각 테스트 |

## 9. 수용 테스트 목록

| 규칙 ID | 테스트 파일 | 상태 |
|---|---|---|
| `STY-02`·§6 `[F]` | `storyteller.test.ts` › config spec | 1B (설정 — GREEN) |
| `STY-01`·`10`~`12` | `storyteller.test.ts` › schedule | ✅ GREEN (`PR-W3-2A` 2단계) |
| `STY-20` | `storyteller.test.ts` › warnings | ✅ GREEN (`PR-W3-2A` 2단계) |
| `STY-30`~`32` | `storyteller.test.ts` › assets · budget | ✅ GREEN (`PR-W3-2A` 2단계) |
| `STY-40`~`42` | `storyteller.test.ts` › composition | ✅ GREEN (`PR-W3-2A` 2단계) |
| `STY-50` | `storyteller.test.ts` › launch | ✅ GREEN (`PR-W3-2A` 2단계) |
| `STY-21`·월드 연결 | `src/sim/world/combatWorld.test.ts` | ✅ GREEN (`PR-W3-2A` 2단계) |
| `ARCH-01` `STY` 경계 | `src/arch.test.ts` | ✅ (스텁 파일로 1B GREEN) |

## 10. 미결 사항

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| [`OQ-334`](OPEN_QUESTIONS.md#oq-334) (신규) | `STY` 1B 초기값 후보 — 예산 계수·자원 가중치·계열 비율·지휘병 확률·조성 리드 | `STY-12`·`30`~`32`·`41`·`42` |
| [`OQ-329`](OPEN_QUESTIONS.md#oq-329) | 위협 예보 4단계 (4주차) — 3주차 예고는 시각만, 정보 해상도 없음 | `STY-21` |
| [`OQ-403`](OPEN_QUESTIONS.md#oq-403) | 트랙 C 수치 (4주차) | — |
