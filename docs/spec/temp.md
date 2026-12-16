# `TMP` — 온도 · 단열 · 기후 (방 온도, 이상기후 온도) 구현 명세

> **개편 R2** 전력·공조·노출·날씨·조명·기능실 및 연동 규칙은 [실시간 명세](realtime.md)가 우선한다.

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `TMP` (README §3 표에 등록된 코드) |
| 상태 | 초안 (2주차 W2-1, 2026-12-03) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 1 (온도 · 단열), 4-3-2 (이상기후 온도) |
| 코드 | `src/sim/temp/` (계약 `types.ts`, 구현 `weather.ts`·`rooms.ts`·`illness.ts`, 테스트 `temp.test.ts`), 설정 `src/data/tempConfig.ts`, `src/data/weatherConfig.ts` |
| 관련 미결 질문 | [`OQ-101`](OPEN_QUESTIONS.md#oq-101), [`OQ-110`](OPEN_QUESTIONS.md#oq-110), [`OQ-122`](OPEN_QUESTIONS.md#oq-122) |

---

## 1. 범위

- **포함:** 실외 일교차 곡선, 이상기후 오프셋(6시간 선형 전이)과 6시간 추세, 매시 날씨 추첨(`storyteller` 스트림), 방 열 프로필(단일벽·이중벽·문 손실)과 실외 열 교환, 냉·난방기·환풍기, 방 온도 승계·형성 판정, 타일 온도 조회, 온도 질환(저체온증·열사병) 누적·회복과 단계 보고, 실내 요약 상태.
- **제외 (다른 도메인 소관):** ~~사망·~~행동불능 판정 → `HLT` ([`health.md`](health.md) ~~`HLT-16`~~ `HLT-48` — 개편 R1: 저체온·열사병 `≥ 1`은 사망이 아니라 행동불능, 이 도메인은 진행도만 갱신). 전력 수지·차단 → `PWR` ([`power.md`](power.md)). 방 판정 자체·dirty 깃발 → `MAP` ([`map.md`](map.md)). 작업 할당 → `WLD` ([`world.md`](world.md)).
- **경계 입력:** `MAP-40` 방 캐시가 최신인 지도, 방 온도표, 실외 온도, 가동 설비 id 목록, 정착민 타일·건강.
- **경계 출력:** 새 방 온도표 + 날씨·질환 `SimEvent` 초안, 타일 온도·실내 요약 조회값.

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/temp/*`는 `./types`·`../rng`(날씨 추첨)·`../map`(앞/뒤칸 조회)·`../map/types`·`../health/types` 외 import 없음. DOM·타이머·`Math.random` 없음 |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 월드 전체가 아니라 `TempHourInput`(지도·방 온도·실외 온도·가동 설비 id)만 받는다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 입력 불변. 방 온도표는 새 객체로 반환. 모든 수치는 config 주입 |
| [`ARCH-04`](../ARCHITECTURE.md) 10 TPS | 온도·질환 속도 단위는 **°C/게임시간**, 매시는 `temp` 버킷 1회 |
| [`ARCH-05`](../ARCHITECTURE.md) 시드 PRNG | 날씨 추첨만 `storyteller` 스트림 — §7 |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | 2단계 매시 버킷 — §4-2 |
| [`ARCH-10`](../ARCHITECTURE.md) Flood Fill | 방 합병·분할 승계는 타일 단위 가중평균, 동률은 방 id 오름차순 |
| [`ARCH-11`](../ARCHITECTURE.md) 파생 스냅샷 | `RoomThermal`·`IndoorSummary`는 저장하지 않고 매번 계산 |
| [`ARCH-12`](../ARCHITECTURE.md) 원인 키 이벤트 | 날씨·질환 이벤트는 식별자 키만, 원인 키 `temp` |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | `ClimateState`는 평면 JSON(저장). 방 id 키는 `String(id)` |
| [`ARCH-18`](../ARCHITECTURE.md) 데이터 주도 | 설비 종류·벽 재질 판정은 ID 분기가 아니라 `tempConfig`·`buildConfig` 표로만 |

## 3. 최소 상태 계약

> 정식 정의는 `src/sim/temp/types.ts`다. 여기에는 **필드의 게임 의미와 단위**만 요약한다 (타입 정의를 복사하지 않는다).

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `ClimateState.weather.rain` | 비 주문 `{ untilTick }` (그 틱 미만 동안 비) 또는 `null` | 틱 | 저장 |
| `ClimateState.weather.anomaly` | 이상기후 주문 `{ kind, startTick, endTick }` (`[startTick, endTick)`) 또는 `null` | 틱 | 저장 |
| `ClimateState.roomTemps[String(roomId)]` | 실내 방의 온도 (`MAP-40` `indoor` 방만) | °C | 저장 |
| `RoomThermal.roomId` · `tileCount` | 방 id · 방 칸 수 | — · 타일 수 | 파생 |
| `RoomThermal.exposedEdges` | 바깥과 맞닿은 단일벽 경계 수 | 경계 수 | 파생 |
| `RoomThermal.insulatedEdges` | 이중벽 경계 수 (`OQ-122` ②) | 경계 수 | 파생 |
| `RoomThermal.doorEdges` | 바깥으로 난 문 경계 수 | 경계 수 | 파생 |
| `RoomThermal.conductance` | 방의 시간당 열 전도율 | 비율 `0~1` | 파생 |
| `IndoorSummary.warn` · `danger` | 상태 `warn`·`danger`인 실내 방 수 | 방 수 | 파생 |

## 4. 규칙

### 4-1. 규칙 목록

각 규칙: **ID · 한 줄 요약 · 출처 · 상태(구현/미구현/⚠ 미결)**. 출처 표기는 README §3을 따른다.

- **`TMP-01` 기후 상태 (저장)** — `ClimateState = { weather: { rain: RainState | null, anomaly: AnomalyState | null }, roomTemps: Record<String(roomId), °C> }`. `createClimateState()` = `{ weather: { rain: null, anomaly: null }, roomTemps: {} }`.
  - 출처: `해석(W2-1)` · 상태: 구현 (`createClimateState`)
- **`TMP-02` 날씨 종류** — `rain`이 있고 `tick < rain.untilTick`이면 `rain`, 아니면 `anomaly`가 있고 `anomaly.startTick ≤ tick < anomaly.endTick`이면 그 `kind`, 아니면 `clear`. `isRaining = 종류 === 'rain'`.
  - 출처: `OQ-110`(2026-11-30 결정: 비·이상기후 상호 배타), `해석(W2-1)`(경계 포함 여부) · 상태: 구현 (`getWeatherKind`, `isRaining`)
- **`TMP-03/04` 매시 날씨 (`temp` 버킷, 스토리텔러 스트림, `OQ-110`)** — `advanceWeatherHour`:
  1. 만료: `tick ≥ untilTick`인 비 → `null`, `tick ≥ endTick`인 이상기후 → `null`.
  2. 1단계 뒤 비와 이상기후가 둘 다 `null`일 때만 추첨: `nextChance(rng, rain.chancePerHour)` 1회, 성공하면 `nextInt(rng, durationHours.min, durationHours.max)` = `h`(2회째)이고 비 = `{ untilTick: tick + h × tph }`. 비가 오는 동안·이상기후 동안은 추첨하지 않는다(비와 이상기후는 상호 배타).
  3. `getWeatherKind(결과, tick)`이 `getWeatherKind(입력, tick − 1)`(이전 틱의 날씨 — `tick` 정각 만료도 보고됨)과 다르면 `weatherChanged { weather }`.
  바뀌지 않으면 같은 날씨 객체를, 추첨을 소비하지 않았으면 같은 rng 객체를 반환한다.
  - 출처: `OQ-110`(2026-11-30 결정: `storyteller` 스트림, 상호 배타), `해석(W2-1)`(추첨 횟수·동일 객체 반환) · 상태: 구현 (`advanceWeatherHour`)
- **`TMP-06` 디버그 발동** — `setWeather(weather, kind, hours, tick, tph)`: `clear` → 둘 다 `null`, `rain` → 이상기후 `null`·비 `{ untilTick: tick + hours × tph }`, `heatwave`·`coldSnap` → 비 `null`·이상기후 `{ kind, startTick: tick, endTick: tick + hours × tph }`.
  - 출처: `해석(W2-1)` · 상태: 구현 (`setWeather`)
- **`TMP-10` 실외 곡선 (`OQ-101`)** — `hourOfDay(tick) = ((tick + startHour × tph) mod (hoursPerGameDay × tph)) / tph`(연속, `[0, 24)`). `base = outdoor.meanC + outdoor.amplitudeC × cos(2π × (hourOfDay − outdoor.peakHour) / hoursPerGameDay)`.
  - 출처: `OQ-101`(2026-11-30 결정), 디렉터 W2-1 지시 · 상태: 구현 (`hourOfDay`, `outdoorTemperature`)
- **`TMP-11` 이상기후 오프셋 (GDD 6시간 선형 전이)** — 이상기후가 없거나 `tick < startTick`·`tick ≥ endTick`이면 0, 아니면 `anomalies[kind].offsetC × min(1, (tick − startTick) / R, (endTick − tick) / R)`(`R = anomalyRampHours × tph`). `outdoorTemperature = base + offset`.
  - 출처: `GDD §4-3-2`, `해석(W2-1)` · 상태: 구현 (`anomalyOffset`, `outdoorTemperature`)
- **`TMP-12` 6시간 추세 (`UX-02`)** — `d = outdoorTemperature(tick + trend.lookaheadHours × tph) − outdoorTemperature(tick)`(같은 날씨 상태). `d > thresholdC`이면 `rising`, `d < −thresholdC`이면 `falling`, 아니면 `steady`.
  - 출처: `해석(W2-1)` · 상태: 구현 (`outdoorTrend`)
- **`TMP-20` 방 온도** — 실내 방(`roomTemps`)에만 둔다. 없는 항목은 실외 온도로 읽는다. 실내가 아닌 타일은 전부 실외 온도다.
  - 출처: `OQ-101`(2026-11-30 결정), `해석(W2-1)` · 상태: 구현 (`runTemperatureHour`)
- **`TMP-21` 방 열 프로필 (`OQ-122` ②)** — 실내 방 `R`마다(id 오름차순), 방 타일 `t`마다(아무 순서)와 격자 안 4방향 이웃 `b` 중 `R`에 속하지 않은 타일마다(`b`는 항상 경계 타일: 벽·문·벽 삽입 설비·통과 불가 자연물), 방향 `d`와 `c = b + d`(`b` 뒤 칸)에 대해:
  1. `b`의 사물이 `insulation.insulatingObjects`에 있으면 단열 경계,
  2. 아니면 `b`의 `building` 레이어 구조물이 있고 그 스펙이 `passable`(문)이면: `c`가 격자 안이고 실내 방이면 내부 경계(에어락·실내 방 사이 문: 손실 없음), 아니면 문 경계,
  3. 아니면: `c`가 격자 안이고 실내 방이면 내부 경계, else `c`가 격자 안이고 (`c`의 `building` 레이어 구조물이 `insulation.outerWallStructures`에 있거나 `c`의 사물이 `insulation.insulatingObjects`에 있으면) 단열 경계(이중벽 — `c`가 격자 밖이면 노출 경계), else 노출 경계(단일벽, `c`가 격자 밖도 노출로 셈).
  `conductance = min(1, (exposed × wallSingle + insulated × wallDouble + door × door) / tileCount)`. 내부 경계는 어디에도 세지 않는다.
  - 출처: `OQ-122`(2026-12-02 결정: 바깥 1칸 벽·자연 암반 = 이중벽), `해석(W2-1)`(판정 순서·격자 밖 처리) · 상태: 구현 (`computeRoomThermals`)
- **`TMP-22` 실외 열 교환** — 실내 방마다 `T' = T + conductance × (outdoorTemp − T)`(`T = roomTemps[id] ?? outdoorTemp`).
  - 출처: `OQ-101`(2026-11-30 결정: 375틱 1계수 열수지), `해석(W2-1)` · 상태: 구현 (`runTemperatureHour`)
- **`TMP-23` 설비** — `TMP-22` 다음, 설비 id 오름차순. 앞/뒤 온도는 그 시점 값 그대로 읽고 쓴다(앞선 설비 반영됨):
  - 난방기(종류가 `heaters`에 있음)는 `runningDeviceIds`에 있을 때만 가동: 앵커 타일의 실내 방(없으면 효과 없음)에서 `T < target`이면 `T += min(output / tileCount, target − T)`.
  - 냉방기(종류가 `coolers`에 있음)는 `runningDeviceIds`에 있을 때만 가동: 앞/뒤 = `getEmbedSides(anchor, rotation)`. 앞이 실내 방 `F`에 있음: `T_F > target`이면 `removed = min(output / n_F, T_F − target)`, `T_F −= removed`, `Q = removed × n_F`. 앞이 실외(실내 아님): `outdoorTemp > target`이면 `Q = output`, 아니면 0. 그 다음 뒤가 실내 방 `Bk`에 있고(≠ `F`) `T_Bk += Q × exhaustRatio / n_Bk`, 아니면 열은 버려진다.
  - 환풍기(종류가 `vents`에 있음)는 `enabled`이면 동작(전력 불요): 앞/뒤 방. 둘 다 실내 방 `A ≠ B`이면 `Δ = T_B − T_A`, `cap = |Δ| × n_A × n_B / (n_A + n_B)`, `q = sign(Δ) × min(conductance × |Δ|, cap)`, `T_A += q / n_A`, `T_B −= q / n_B`. 정확히 한쪽만 실내(`A`)이고 다른 쪽이 실외·비실내이면 `Δ = outdoorTemp − T_A`, `q = sign(Δ) × min(conductance × |Δ|, |Δ| × n_A)`, `T_A += q / n_A`. 그 외 효과 없음. **W2-4.5 ④:** 앞/뒤가 **같은 실내 방**이면 '그 외'(효과 없음)이며 실외 열교환 분기로 가지 않는다(구현 버그 수정 대상, 실내-실외·서로 다른 두 방 동작 불변).
  `target` = `TMP-31` `getDeviceTarget`.
  - 출처: `OQ-122`(2026-12-02 결정: 벽 삽입형 앞/뒤칸), `해석(W2-1)` · 상태: 구현 (`runTemperatureHour`)
- **`TMP-24` 결과** — `runTemperatureHour`는 지도상의 실내 방마다 1항목씩만 새 객체로 반환한다(키 `String(id)`, 실내 아닌 방 없음). 입력은 바꾸지 않는다.
  - 출처: `해석(W2-1)` · 상태: 구현 (`runTemperatureHour`)
- **`TMP-25` 타일 온도** — `temperatureAt(map, tile, roomTemps, outdoor)`: `roomIdByTile[tile]`이 실내 방 id(`≥ 0`이고 `rooms[id].indoor`)이면 `roomTemps[id] ?? outdoor`, 아니면 `outdoor`.
  - 출처: `해석(W2-1)` · 상태: 구현 (`temperatureAt`)
- **`TMP-26` 방 재계산 시 승계 (`OQ-122` ③)** — `next`의 실내 방마다, 그 방 타일들의 평균: (그 타일의 이전 방이 실내이면 `prevTemps[이전 id] ?? outdoorTemp`, 아니면 `outdoorTemp`). 키 = `next`의 실내 방만.
  - 출처: `OQ-122`(2026-12-02 결정: 칸 수 가중평균 승계) · 상태: 구현 (`inheritRoomTemperatures`)
- **`TMP-27` 형성된 방** — `next`의 실내 방 중 타일 하나도 `prev`의 실내 방에 속하지 않은 방, id 오름차순(월드는 이것을 `roomFormed` 마일스톤 이벤트로 바꾼다).
  - 출처: `OQ-122`(2026-12-02 결정), `해석(W2-1)`(정렬) · 상태: 구현 (`findFormedRooms`)
- **`TMP-30` 온도 질환 (`OQ-101`, ~~`HLT-16`~~ `HLT-48`)** — 게임시간당(`hours`를 모든 속도에 곱함) 주위 온도 `T`에서: `T < comfort.min`이면 저체온증 `+= (min − T) × hypothermiaPerDegreeHour × hours`, 열사병 `−= recoveryPerHour × hours`, `T > comfort.max`이면 열사병 `+= (T − max) × heatstrokePerDegreeHour × hours`, 저체온증 `−= 회복`, `min ≤ T ≤ max`이면 둘 다 `−= 회복`. 둘 다 `[0, 1]`로 클램프. 점진 회복이며 즉시 초기화하지 않는다. 둘 다 바뀌지 않으면 같은 객체. `≥ 1` 사망은 `HLT-16`(`evaluateHealth`, 파이프라인 5단계).
  `illnessStage(s)` = `stageThresholds` 중 `≤ s`인 개수.
  - 출처: `OQ-101`(2026-11-30 결정: 누적·점진 회복 게이지) · 상태: 구현 (`advanceTemperatureIllness`, `illnessStage`)
- **`TMP-31` 목표 온도** — `getDeviceTarget` = `state.targetTemp`가 유한수이면 그 값, 아니면 `heaters`/`coolers[kind].defaultTarget`. `normalizeTargetTemperature(v)` = 비유한수면 `null`, 아니면 `clamp(round(v / step) × step, min, max)`.
  - 출처: `해석(W2-1)` · 상태: 구현 (`getDeviceTarget`, `normalizeTargetTemperature`)
- **`TMP-32` 정착민 시간** — `runColonistTemperatureHour(entries, map, roomTemps, outdoor)`: 항목 순서대로 `ambient = temperatureAt(타일)`, `next = advanceTemperatureIllness(health, ambient, 1)`, 바뀌면 갱신 추가. 그 다음 저체온증·열사병 순으로 `stage(next) > stage(이전)`이면 `temperatureIllness { colonistId, illness, stage: stage(next), severity: 다음 값 }`.
  - 출처: `OQ-101`(2026-11-30 결정), `해석(W2-1)`(보고 순서) · 상태: 구현 (`runColonistTemperatureHour`)
- **`TMP-40` 방 상태 (`UX-02` / `UX-11` 실내 점)** — 실내 방(`T` = `roomTemps ?? outdoor`): `T < comfort.min − dangerMargin` 또는 `T > comfort.max + dangerMargin`이면 `danger`, 아니면 `T < comfort.min`·`T > comfort.max`이거나, 켜진 난방기(앵커가 그 방 안)가 `T < target − targetTolerance`이거나, 켜진 냉방기(앞칸이 그 방 안)가 `T > target + targetTolerance`이면 `warn`, 아니면 `ok`. 실내 아닌 방·없는 방 id → `ok`. `getIndoorSummary`는 실내 방의 `warn`·`danger` 개수를 센다.
  - 출처: `해석(W2-1)` · 상태: 구현 (`getRoomStatus`, `getIndoorSummary`)

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 (1~6) | 주기 (매 틱 / 375틱 / Dirty / Command 시) |
|---|---|---|
| `advanceWeatherHour` | 2 | 375틱마다 `temp` 버킷 (`hourlyOffsets.temp` = 75, `storyteller` 스트림) |
| `runTemperatureHour` | 2 | `temp` 버킷, 날씨 다음 (`runningDeviceIds` = 켜짐·전력 공급·미고장 냉·난방기, id 순) |
| `runColonistTemperatureHour` | 2 | `temp` 버킷, 방 온도 다음 (생존자, `colonistIds` 순) |
| `inheritRoomTemperatures` · `findFormedRooms` | 2 · 6 | `dirtyFlags.room` 재계산 시 (`WLD-70`, `roomFormed`와 함께) |
| `outdoorTemperature` · `hourOfDay` · `outdoorTrend` · `temperatureAt` | — | 조회 (저장 안 함) |

### 4-3. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 비와 이상기후 주문 겹침 | 상호 배타 — `setWeather`는 한쪽을 켜면 다른 쪽을 끈다, 추첨도 비·이상기후 활성 시 중단 | `TMP-06`, `TMP-03/04` |
| 없는 방 온도 항목 | 실외 온도로 읽는다 | `TMP-20`, `TMP-25` |
| 같은 시간 여러 설비 | id 오름차순, 앞선 설비 결과가 뒤 설비 입력 | `TMP-23` |
| 환풍기 앞/뒤가 같은 방 | `A ≠ B` 조건 불성립 → 효과 없음 | `TMP-23` |
| 질환 `≥ 1` | 이 도메인은 진행도만, ~~사망~~ 행동불능 판정은 5단계 ~~`HLT-16`~~ `HLT-48`(개편 R1 — 게이지 교체는 `R2`) | `TMP-30` |
| 편안 범위 경계 (`= min`·`= max`) | 범위 안 — 둘 다 회복 | `TMP-30` |

## 5. 수식

```
hourOfDay(tick) = ((tick + startHour × tph) mod (hoursPerGameDay × tph)) / tph   (시간, [0, 24))
base            = meanC + amplitudeC × cos(2π × (hourOfDay − peakHour) / hoursPerGameDay)   (°C)
offset(tick)    = offsetC × min(1, (tick − startTick) / R, (endTick − tick) / R)   (°C, R = ramp × tph)
outdoor         = base + offset                                                   (°C)
d (trend)       = outdoor(tick + lookahead × tph) − outdoor(tick)                 (°C)
conductance     = min(1, (exposed × wallSingle + insulated × wallDouble + door × door) / tileCount)
T' (room)       = T + conductance × (outdoorTemp − T)                             (°C)
T' (heater)     = T + min(output / n, target − T)                                 (°C, T < target)
removed         = min(output / n_F, T_F − target)                                 (°C, 앞이 실내이고 T_F > target)
Q               = removed × n_F  (앞이 실외면 outdoorTemp > target일 때 Q = output, 아니면 0)   (타일·°C)
T_Bk'           = T_Bk + Q × exhaustRatio / n_Bk                                  (°C)
q (vent, AB)    = sign(T_B − T_A) × min(conductance × |Δ|, |Δ| × n_A × n_B / (n_A + n_B))   (타일·°C/°C × °C)
T_A'            = T_A + q / n_A,  T_B' = T_B − q / n_B                            (°C)
q (vent, A+실외) = sign(outdoorTemp − T_A) × min(conductance × |Δ|, |Δ| × n_A)     (°C × 타일)
hypo'           = hypo + (min − T) × hypoRate × hours − (T 범위 안·위면 recovery × hours)   ([0, 1])
heat'           = heat + (T − max) × heatRate × hours − (T 범위 아래·안이면 recovery × hours) ([0, 1])
target          = normalizeTargetTemperature(v) = 비유한수 → null, 아니면 clamp(round(v / step) × step, min, max)   (°C)
```

- 각 기호의 출처(`config.<path>`)와 단위를 적는다.
- 클램프·반올림 위치를 명시한다.

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | GDD 원문 / 비고 |
|---|---|---|---|---|---|
| 실외 평균 기온 | `[T 18.5]` | 18.5 | °C | `tempConfig.outdoor.meanC` | `OQ-101` 평시 낮 22~25·밤 12~15 (평균+진폭 = 25, 평균−진폭 = 12) |
| 실외 일교차 진폭 | `[T 6.5]` | 6.5 | °C | `tempConfig.outdoor.amplitudeC` | `OQ-101` |
| 일 최고 시각 | `[T 14]` | 14 | 달력 시간 | `tempConfig.outdoor.peakHour` | 해석(W2-1) |
| 추세 앞보기 | `[F]` | 6 | 게임시간 | `tempConfig.trend.lookaheadHours` | `UX-02` 6시간 추세 |
| 추세 둔감대 | `[T 1]` | 1 | °C | `tempConfig.trend.thresholdC` | 해석(W2-1) |
| 단일벽 경계 손실 | `[T 0.25]` | 0.25 | 비율/경계/게임시간 | `tempConfig.insulation.wallSingle` | `OQ-101` 1계수 열수지 |
| 이중벽 경계 손실 | `[T 0.05]` | 0.05 | 비율/경계/게임시간 | `tempConfig.insulation.wallDouble` | `OQ-122` ② |
| 바깥 문 경계 손실 | `[T 0.5]` | 0.5 | 비율/경계/게임시간 | `tempConfig.insulation.door` | `OQ-101` 평균 개폐 손실 |
| 이중벽 바깥 구조물 | 확정 | `wall` | 구조물 종류 | `tempConfig.insulation.outerWallStructures` | `OQ-122` ② |
| 단열 자연물 | 확정 | `rockHill`, `steelVein` | 사물 종류 | `tempConfig.insulatingObjects` | `OQ-122` ② |
| 난방기 출력 | `[T 60]` | 60 | 타일·°C/게임시간 (25칸 방 2.4°C/h) | `tempConfig.heaters.heater.output` | 해석(W2-1) |
| 난방기 기본 목표 | `[T 21]` | 21 | °C | `tempConfig.heaters.heater.defaultTarget` | 해석(W2-1) |
| 냉방기 출력 | `[T 60]` | 60 | 타일·°C/게임시간 | `tempConfig.coolers.cooler.output` | 해석(W2-1) |
| 냉방기 배기 비율 | `[T 1]` | 1 | 비율 (실외면 소실) | `tempConfig.coolers.cooler.exhaustRatio` | 해석(W2-1) |
| 냉방기 기본 목표 | `[T 21]` | 21 | °C | `tempConfig.coolers.cooler.defaultTarget` | 해석(W2-1) |
| 환풍기 전도율 | `[T 10]` | 10 | 타일·°C/°C/게임시간 | `tempConfig.vents.vent.conductance` | 해석(W2-1) |
| 목표 온도 범위·간격 | (config 주석 표기 없음) | 0~40, 1 간격 | °C | `tempConfig.targetRange` | 해석(W2-1) |
| 쾌적 범위 (작업복) | `[F]` | 10~30 | °C | `tempConfig.comfort` | GDD 작업복 쾌적 범위 |
| 저체온증 진행 | `[T 0.01]` | 0.01 | 진행도/°C/게임시간 | `tempConfig.illness.hypothermiaPerDegreeHour` | `OQ-101` 누적 게이지 |
| 열사병 진행 | `[T 0.01]` | 0.01 | 진행도/°C/게임시간 | `tempConfig.illness.heatstrokePerDegreeHour` | `OQ-101` 누적 게이지 |
| 질환 회복 | `[T 0.05]` | 0.05 | 진행도/게임시간 | `tempConfig.illness.recoveryPerHour` | `OQ-101` 점진 회복 |
| 질환 단계 문턱 | `[T 0.25, 0.5, 0.75]` | 0.25 / 0.5 / 0.75 | 진행도 | `tempConfig.illness.stageThresholds` | `OQ-101` 꼼수 방지 |
| 목표 미달 경고 허용 | `[T 2]` | 2 | °C | `tempConfig.roomStatus.targetTolerance` | 해석(W2-1) |
| 위험 경계 여유 | `[T 5]` | 5 | °C | `tempConfig.roomStatus.dangerMargin` | 해석(W2-1) |
| 비 추첨 확률 | `[T 0.03]` | 0.03 | 확률/맑은 게임시간 (약 33시간마다 1회) | `weatherConfig.rain.chancePerHour` | `OQ-110` |
| 비 지속 시간 | `[T 2~6]` | 2~6 | 게임시간 (정수 균등) | `weatherConfig.rain.durationHours` | `OQ-110` |
| 빗물 태양광 배율 | `[T 0.8]` | 0.8 | 배 | `weatherConfig.rain.solarMultiplier` | `OQ-110` ③ (PWR도 사용) |
| 빗물 합선 내구도 피해 | `[T 0.3]` | 0.3 | 비율 | `weatherConfig.rain.batteryShortDamage` | `OQ-110` ① (PWR도 사용) |
| 빗물 실외 이동 배율 | `[T 0.9]` | 0.9 | 배 | `weatherConfig.rain.outdoorMoveMultiplier` | `OQ-110` ④ |
| 폭염 오프셋 | `[T]` | +12 | °C (최대) | `weatherConfig.anomalies.heatwave.offsetC` | 해석(W2-1, 낮 약 37°C) |
| 한파 오프셋 | `[T]` | −18 | °C (최대) | `weatherConfig.anomalies.coldSnap.offsetC` | 해석(W2-1, 밤 약 −6°C) |
| 이상기후 경사 시간 | `[F]` | 6 | 게임시간 (양끝 선형 전이) | `weatherConfig.anomalyRampHours` | GDD 이상기후 6시간 선형 전이 |

## 7. 난수 사용처 (`ARCH-05`)

| 사용처 | 범위 | 분포 | 스트림 | 추첨 시점 | 근거 |
|---|---|---|---|---|---|
| 맑은 시간 비 시작 | `chancePerHour` 확률 | 베르누이 1회 | `storyteller` | `temp` 버킷, 비·이상기후 둘 다 없을 때 | `TMP-03/04` |
| 비 지속 시간 | `durationHours.min~max` | 정수 균등 1회 | `storyteller` | 위 추첨 성공 직후 | `TMP-03/04` |

- 위 두 추첨 외에는 난수를 쓰지 않는다 (모든 온도 계산 결정론적).

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 비·이상기후 둘 다 `null` | `clear` | `TMP-02` | ✅ 날씨 종류 테스트 |
| 비 주문이 `tick` 정각 만료 | 그 틱부터 `clear`(또는 추첨된 비), `weatherChanged` 보고 | `TMP-03/04` | ✅ 만료·재추첨 테스트 |
| 추첨 실패 | rng 1회만 소비, 같은 날씨 객체 반환 | `TMP-03/04` | ✅ 실패 추첨 테스트 |
| 비·이상기후 활성 중 버킷 | 추첨 없음 | `TMP-03/04` | ✅ 활성 중 무추첨 테스트 |
| 새 방인데 이전 실내 타일 없음 | 실외 온도로 시작 (`roomFormed`) | `TMP-26`·`27` | ✅ 방 형성 테스트 |
| 방 합병·분할 | 타일 가중평균 승계 | `TMP-26` | ✅ 합병·분할 승계 테스트 |
| 앞/뒤가 같은 방인 환풍기 | 효과 없음 | `TMP-23` | ✅ W2-4.5 ④ (`temp.test.ts` › `W2-4.5 ④ TMP-23 vent with both sides in the same room`) |
| 꺼진 설비의 방 | 상태 계산에서 목표 비교를 건너뜀 | `TMP-40` | ✅ 실내 요약 테스트 |
| 실내 아닌 방 id 조회 | `ok` | `TMP-40` | ✅ 실내 요약 테스트 |
| 비·풍력·무드·전투 영향은 4주차 | W2-1 이상기후는 `debugSetWeather`로만 발동, 스토리텔러 추첨은 4주차 (`해석(W2-1)`) | `OQ-110` | ✅ 디버그 발동 테스트 |
| 쾌적 경계 온도 (`= min`·`= max`) | 범위 안 — 둘 다 회복, 즉시 초기화 없음 | `TMP-30` | ✅ 범위 안 회복 테스트 |

## 9. 수용 테스트 목록

> 검수관(`REV-02`)이 `[F]` 항목과 규칙 ID의 코드·테스트 반영 여부를 이 표로 대조한다.

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `TMP` §6 | `temp.test.ts` › `TMP config spec (fixed values live only here)` › `TMP [F] values: comfort range, trend lookahead, double-wall materials, anomaly ramp, rain effects` | ✅ 커버 |
| `TMP-21` | `temp.test.ts` › `TMP config spec (fixed values live only here)` › `fixture: B = room 0 (9 tiles), A = room 1 (12 tiles), both indoor` (열 프로필 픽스처 검증) | ✅ 커버 |
| `TMP-01` | `temp.test.ts` › `TMP-01/02/03/04/06 weather` › `a new climate is clear with no room temperatures` | ✅ 커버 |
| `TMP-02` | `temp.test.ts` › `TMP-01/02/03/04/06 weather` › `kind and raining follow the spell windows` | ✅ 커버 |
| `TMP-03/04` | `temp.test.ts` › `TMP-01/02/03/04/06 weather` › `a clear hour rolls rain with the storyteller stream (chance, then duration)` | ✅ 커버 |
| `TMP-03/04` | `temp.test.ts` › `TMP-01/02/03/04/06 weather` › `a failed roll consumes exactly one draw and keeps the weather object` | ✅ 커버 |
| `TMP-03/04` | `temp.test.ts` › `TMP-01/02/03/04/06 weather` › `no draw while it rains or during an anomaly; expiry reports the change and may roll again` | ✅ 커버 |
| `TMP-06` | `temp.test.ts` › `TMP-01/02/03/04/06 weather` › `the debug trigger sets one spell and clears the other (mutually exclusive)` | ✅ 커버 |
| `TMP-10` | `temp.test.ts` › `TMP-10/11/12 outdoor temperature` › `hour of day is continuous from startHour and wraps every day` | ✅ 커버 |
| `TMP-10/11` | `temp.test.ts` › `TMP-10/11/12 outdoor temperature` › `follows the daily cosine (maximum at peakHour) plus the anomaly offset` | ✅ 커버 |
| `TMP-11` | `temp.test.ts` › `TMP-10/11/12 outdoor temperature` › `anomaly offsets ramp linearly over 6 hours at both ends` | ✅ 커버 |
| `TMP-12` | `temp.test.ts` › `TMP-10/11/12 outdoor temperature` › `6-hour trend: rising before the peak, falling after it, steady when symmetric` | ✅ 커버 |
| `TMP-21` | `temp.test.ts` › `TMP-21 room thermal profile` › `counts exposed, insulated (double wall / rock) and door edges; doors and walls between indoor rooms are interior` | ✅ 커버 |
| `TMP-21` | `temp.test.ts` › `TMP-21 room thermal profile` › `a wall or natural rock behind an exterior wall makes a double wall; a rock boundary itself insulates` | ✅ 커버 |
| `TMP-21` | `temp.test.ts` › `TMP-21 room thermal profile` › `skips rooms that are not indoor and clamps the conductance at 1` | ✅ 커버 |
| `TMP-22` | `temp.test.ts` › `TMP-20~24 hourly indoor update` › `each indoor room moves toward the outdoors by its conductance; missing entries start at the outdoor value` | ✅ 커버 |
| `TMP-20`·`24` | `temp.test.ts` › `TMP-20~24 hourly indoor update` › `only indoor rooms get an entry` | ✅ 커버 |
| `TMP-23` | `temp.test.ts` › `TMP-20~24 hourly indoor update` › `a running heater warms its room toward its target without overshooting` | ✅ 커버 |
| `TMP-23` | `temp.test.ts` › `TMP-20~24 hourly indoor update` › `a running cooler cools its front room and dumps the heat into an indoor back room (outdoors: lost)` | ✅ 커버 |
| `TMP-23` | `temp.test.ts` › `TMP-20~24 hourly indoor update` › `an open vent equalises its two sides (capped at equalisation); closed it does nothing` | ✅ 커버 |
| `TMP-25` | `temp.test.ts` › `TMP-25/26/27 tile temperature, inheritance and formed rooms` › `a tile reads its indoor room temperature, everything else the outdoors` | ✅ 커버 |
| `TMP-26` | `temp.test.ts` › `TMP-25/26/27 tile temperature, inheritance and formed rooms` › `merged / grown rooms take the tile-weighted mean (new tiles count at the outdoor value)` | ✅ 커버 |
| `TMP-26` | `temp.test.ts` › `TMP-25/26/27 tile temperature, inheritance and formed rooms` › `split rooms both inherit the old temperature` | ✅ 커버 |
| `TMP-27` | `temp.test.ts` › `TMP-25/26/27 tile temperature, inheritance and formed rooms` › `formed rooms = new indoor rooms without any previously indoor tile` | ✅ 커버 |
| `TMP-30` | `temp.test.ts` › `TMP-30/31/32 illness and targets` › `outside the comfort range one illness grows by the distance, the other recovers gradually` | ✅ 커버 |
| `TMP-30` | `temp.test.ts` › `TMP-30/31/32 illness and targets` › `inside the range (bounds included) both recover; results clamp to [0, 1]; unchanged keeps the object` | ✅ 커버 |
| `TMP-30` | `temp.test.ts` › `TMP-30/31/32 illness and targets` › `stages count the thresholds reached` | ✅ 커버 |
| `TMP-32` | `temp.test.ts` › `TMP-30/31/32 illness and targets` › `the colonist hour uses the tile temperature and reports stage rises only` | ✅ 커버 |
| `TMP-31` | `temp.test.ts` › `TMP-30/31/32 illness and targets` › `device targets read the slot or the default; commands round to the step and clamp to the range` | ✅ 커버 |
| `TMP-40` | `temp.test.ts` › `TMP-40 indoor summary` › `comfort deviations warn, far deviations are dangerous` | ✅ 커버 |
| `TMP-40` | `temp.test.ts` › `TMP-40 indoor summary` › `enabled heaters / coolers warn when their room misses the target by more than the tolerance` | ✅ 커버 |
| `TMP-40` | `temp.test.ts` › `TMP-40 indoor summary` › `uses only config values (a custom comfort range changes the result)` | ✅ 커버 |

## 10. 미결 사항

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| [`OQ-101`](OPEN_QUESTIONS.md#oq-101) | 온도·단열 공식 결정 완료 (2026-11-30), 모든 계수 `[T]` — 2주차 시뮬레이터 튜닝 대상 | `TMP-10`·`TMP-21`·`TMP-22`·`TMP-23`·`TMP-30` |
| [`OQ-110`](OPEN_QUESTIONS.md#oq-110) | 비 ② 풍력·⑤ 무드·⑥ 전투 영향은 4주차로 이관, W2-1은 ①③④만 (디렉터 지시 2026-12-03) | `TMP-03/04`·`TMP-06` |
| [`OQ-122`](OPEN_QUESTIONS.md#oq-122) | 벽 삽입형·이중벽·방 승계 결정 완료 (2026-12-02), 열 계산·승계는 `W2-1` | `TMP-21`·`TMP-23`·`TMP-26`·`TMP-27` |
