# `FOOD` — 작물·채집·조리·부패 구현 명세

> **개편 R3 (2026-12-16):** 작물 3종·서리 삭제·2진 부패·레시피 4종·공용 4행 목표·Bill/위생/조리 실패 삭제는 [`foodLogistics.md`](foodLogistics.md) `FOOD-50`~`56`이 이 문서에 우선한다. 아래 `FOOD-11`(온도)·`12`·`13`·`14`(배율)·`30`·`32`·`35`·`36`·`41`과 §6 해당 행은 이력이다.

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `FOOD` (README §3 표에 등록) |
| 상태 | **초안 (2주차 W2-2, 2026-12-03)** — 디렉터 W2-2 지시(§B FOOD)·`OQ-107`·`OQ-123` 확정 수치 `[F]` 반영, `[T]` 초기값은 Claude 제안. 1단계(계약·설정·테스트) 커밋, 구현은 2단계 |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 3-4(식량·조리·부패), 3-5(농사·서리) |
| 코드 | `src/sim/food/` (계약 `types.ts`, 테스트 `food.test.ts`), 설정 `src/data/foodConfig.ts`, 품목 `src/data/itemConfig.ts` |
| 관련 미결 질문 | 결정 완료: [`OQ-107`](OPEN_QUESTIONS.md#oq-107)(작물 T/L/Y·서리), [`OQ-123`](OPEN_QUESTIONS.md#oq-123)(레시피 3종), [`OQ-126`](OPEN_QUESTIONS.md#oq-126)(적치 필터·해치) |

---

## 1. 범위

- **포함:** 작물(벼·고구마)의 시간당 성장·서리 게이지·수확량·노동량, 야생 베리 재성장 판정, 부패 온도 구간·노출 배율·시간당 신선도 감소, 조리 작업 지시(bill) 3모드의 활성 판정·유효성, 레시피 재료 선택, 화로 위생(바닥 없는 흙 = 불결)과 조리 실패 판정(`food` 난수 스트림).
- **제외 (다른 도메인 소관):** 재배 구역·채집 지정의 생성/설정(`MAP-60`~`62`, `MAP-24`) · 파종·수확·채집·조리 **작업**과 예약·운반(`WLD-108`·`109`·`103`) · 시간당 작물·부패 적용 루프와 이벤트 발행(`WLD-112`) · 음식 섭취·영양(`NDS-10`) · 품목 묶음·병합(`ITM`/`WLD-91`·`92`) · 전력(`PWR`) · 청소·오염(4주차).
- **경계 입력/출력:** 입력 = 작물 상태 + 타일 온도, 품목 종류 + 온도 + 노출, 조리 지시 + 재고 수, 재료 후보 목록, 지도 + 화로 건물, 난수 상태. 출력 = 새 작물 상태(또는 사망), 수확량·노동량, 부패량, 활성/유효 여부, 재료 선택(후보 인덱스·수량), 위생 등급, 실패 여부 + 새 난수 상태.

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/food`는 자기 `types.ts`와 `items`·`map`·`rng` 타입·순수 함수만 import. 월드·작업을 모른다 |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 작물 상태 3필드(`crop`·`growth`·`frost`), 조리 지시 5필드, 재료 후보 4필드만 받는다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 입력 불변, 모든 수치는 `FoodConfig`(`src/data/foodConfig.ts`)와 `ItemConfig` 주입 |
| [`ARCH-04`](../ARCHITECTURE.md) 시간 | 작물·부패는 **게임시간 단위** 함수 — 월드의 `food` 시간 버킷(오프셋 150틱, `WLD-112`)이 1시간에 1회 호출 |
| [`ARCH-05`](../ARCHITECTURE.md) 결정론적 난수 | 조리 실패만 `food` 스트림(`WLD-03` k = 5)에서 **불결 조리 완료 1회당 정확히 1회** 추첨. 청결 화로는 추첨 0회 |
| [`ARCH-18`](../ARCHITECTURE.md) 레지스트리 | 작물·레시피·화로는 `FoodConfig.crops`·`recipes`·`stoves` 표에서 읽는다. 건물 ID 분기 금지 |

## 3. 최소 상태 계약

> 정식 정의는 `src/sim/food/types.ts`.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `CropState.crop` | 작물 종류 (`rice` · `sweetPotato`) | — | 저장 (`world.cropsByTile["<tile>"]`, v6~) |
| `CropState.growth` | 성장도 (≥ 1 = 성숙 → 수확 작업) | `0..1` | 저장 |
| `CropState.frost` | 서리 피해 게이지 (1 = 사망) | `0..1` | 저장 |
| `Bill.id` · `recipe` · `mode` · `target` · `done` | 조리 지시 (`world.billsByBuildingId["<id>"]`, 목록 순서 = 우선순위) | — | 저장 |
| 베리 재성장 | `world.berryRegrowByTile["<tile>"]` = 다시 채집 가능한 틱 | 틱 | 저장 |
| 품목 신선도 | `ItemStack.freshness`·`world.storageFreshness[kind]` (`ITM`, `WLD-112`) | `0..1`, 비부패 `null` | 저장 |
| 위생 등급 | `normal` / `dirty` | — | 파생 (`getStoveHygiene`) |

## 4. 규칙

### 4-1. 규칙 목록

**작물 (`FOOD-1x`)**

- **`FOOD-10` 작물 레지스트리** — `OQ-107` 벼 기준 상대 비율: 벼 `T 3.0일 · L 1.0 · Y 1.0`, 고구마 `T 1.5일 · L 1.0 · Y 0.5`(내한성: 추위 구간에서 성장 둔화, 서리 느림). 새 재배 구역의 기본 작물은 벼(`MAP-62`).
  - 출처: `OQ-107`, 디렉터 W2-2 지시 · 상태: 구현 (`foodConfig.crops`)
- **`FOOD-11` 하루 24시간 성장** — 시간당 `growth += cropGrowthFactor / (growDays × 24)`(최대 1). 낮/밤 구분 없음(실외 포함). 성장 계수: `growTemp.min ≤ T ≤ growTemp.max` → 1, `frostBelow ≤ T < growTemp.min` → `coldGrowthMultiplier`(벼 0, 고구마 0.5), `T < frostBelow` 또는 `T > growTemp.max` → 0.
  - 출처: 디렉터 W2-2 지시(24시간), `해석(W2-2)`(온도 구간·계수 `[T]`) · 상태: 구현 (`cropGrowthFactor`, `advanceCropHour`)
- **`FOOD-12` 서리 게이지** — `T < frostBelow`이면 시간당 `frost += 1 / frostHoursToKill`, 아니면 `frost −= 1 / frostRecoveryHours`(점진 회복, 즉시 리셋 없음). `frost ≥ 1`이면 작물 사망(`crop = null`, `died = true`) — 월드는 `cropDied` 이벤트를 발행하고 타일을 비운다(`WLD-112`).
  - 출처: `OQ-107`, 디렉터 W2-2 지시 · 상태: 구현
- **`FOOD-13` 수확량** — `yield = floor(baseYield [T 2] × Y × (1 − frost))`. 벼 2개/3일, 고구마 1개/1.5일 = **일 생산 비율 동일**(GDD). 수확량 스케일은 디렉터 결정(2026-12-03, 1단계 전수 검수 보정). 수확물은 작물 타일에 떨어지고 같은 작물을 다시 파종한다(`WLD-108`).
  - 출처: `OQ-107`, 디렉터 W2-2 지시(수확 → 드롭 → 재파종) · 상태: 구현 (`getHarvestYield`)
- **`FOOD-14` 노동량** — 파종 `sowWorkTicks [T 75] × L`, 수확 `harvestWorkTicks [T 75] × L`. 파종은 온도와 무관(서리 구간에서도 가능).
  - 출처: `OQ-107`, `해석(W2-2)` · 상태: 구현 (`getSowWork`, `getHarvestWork`)

**채집 (`FOOD-20`)**

- **`FOOD-20` 야생 베리 채집** — 베리 덤불의 `[채집]` 지정(`MAP-24` `forage`) → 채집 작업 완료 시 `wildBerry × amount [T 4]`(신선도 1.0)이 덤불 타일에 떨어지고 **덤불은 남는다**(`MAP-26`). `berryRegrowByTile[tile] = tick + regrowHours [F 72] × tph`. `isBerryReady` = 기록 없음 또는 `tick ≥ 기록`. 재성장 중 덤불에는 채집 지정이 거부된다(`MAP-24`).
  - **`PR-AC` 개정 (2026-12-15):** 청사진이 덤불 칸에 놓여 저절로 내려진 채집 지정(`autoClear`, [`map.md`](map.md) `MAP-82`)은 **덤불까지 없앤다** — 완료 틱에 익었으면 위 열매를 떨어뜨리고, 안 익었으면 열매 없이 없앤다. 재성장 기록은 지운다([`world.md`](world.md) `WLD-158` ②). 사람이 내린 채집은 위 규칙 그대로다.
  - 출처: 디렉터 W2-2 지시 · 상태: 구현 (`isBerryReady`)

**조리 (`FOOD-3x`)**

- **`FOOD-30` 레시피 3종** — `OQ-123`: 간편식 = 벼 또는 고구마 1개(베리 불가), 일반식 = 벼 1 + 고구마 1, 보존식 = **서로 다른** 재료 2개 = 벼 1 + 고구마 1(**베리 불가**, 부패 없음 — GDD 조각 ①·③ 확정 규칙, 1단계 전수 검수 보정). 각 1개 생산. 작업량 `[T 300 / 450 / 600]`.
  - 출처: `OQ-123`, 디렉터 W2-2 지시, GDD 조각 ①·③(보존식 베리 불가) · 상태: 구현 (`foodConfig.recipes`)
- **`FOOD-31` 조리 건물** — `FoodConfig.stoves` 표에 있는 건물만 조리한다(`ARCH-18`). W2-2 = 전기 화로(`electricStove`, 레시피 3종, 지시 최대 `[T 10]`개). 조리 가능 조건: **전력 공급 중 AND 고장 아님 AND 활성**(`WLD-109`).
  - 출처: 디렉터 W2-2 지시(전기 화로), `해석(W2-2)`(전력 필수) · 상태: 구현
- **`FOOD-32` 조리 지시 3모드** — `doX`(N개 만들기: `done < target`이면 활성), `doUntilX`(N개 유지: 재고 `< target`이면 활성, 재고 = 창고 + 바닥 묶음), `forever`(항상 활성, `target = 0`). 유효성: 화로의 레시피 목록에 있음 AND 목표 정수 `1..maxTarget [T 99]`(forever는 0). 화로는 목록의 **첫 활성 지시** 중 재료가 있는 것을 조리한다. **W2-4 `1B` (`OQ-127` 확정):** 지시 명령은 `addBill`·`setBillTarget`·`removeBill`에 `setBillMode`(모드·목표 함께 교체, `done` 유지, 유효성 = 이 규칙의 `isValidBill`)·`moveBill`(같은 화로 목록 안 순서 이동, `toIndex`는 `0 .. length − 1` 클램프 — 순서 = 조리 우선순위)을 더한다. 거부 순서 `unknownBuilding` → `unknownBill` → `invalidBill`, Save 불변([`world.md`](world.md) `WLD-12`, [`research.md`](research.md) `RES-41`).
  - 출처: 디렉터 W2-2 지시 · 상태: 구현 (`isBillActive`, `isValidBill`)
- **`FOOD-33` 재료 선택** — `chooseIngredients(recipe, candidates)`: 허용 재료 중 **신선도 낮은 순(`null` 뒤) → 거리 → 인덱스**. 간편식 = 1개, 일반식 = 종류별 1개씩(한 종류라도 없으면 `null`), 보존식 = 서로 다른 2종(종류별 대표 묶음끼리 같은 정렬로 상위 2종). 부족하면 `null`.
  - 출처: `OQ-123`, `해석(W2-2)`(정렬) · 상태: 구현 (`chooseIngredients`)
- **`FOOD-34` 조리 결과** — 완료 시 재료를 소비하고 제품 1개를 **조리사 타일**에 떨어뜨린다(신선도 `initialFreshness` = 1.0, 운반은 `WLD-103`). `mealCooked` 이벤트, 지시 `done + 1`. 실패(`FOOD-36`)는 재료만 소비하고 `cookingFailed` 이벤트, `done`은 늘지 않는다.
  - 출처: 디렉터 W2-2 지시, `해석(W2-2)`(실패는 `done` 미증가) · 상태: 구현 (월드 `WLD-109`)
- **`FOOD-35` 화로 위생 (바닥 기반 lite)** — 실외 화로: **화로 점유 타일**만 본다. 실내(방 소속) 화로: **방의 모든 타일**을 본다. 바닥 구조물 없이 `dirtyTerrains [F soil]` 지형인 타일이 하나라도 있으면 `dirty`. 오염·청소는 4주차.
  - 출처: 디렉터 W2-2 지시 · 상태: 구현 (`getStoveHygiene`)
- **`FOOD-36` 조리 실패 판정** — 불결 화로의 조리 완료 1회당 `food` 스트림에서 `nextChance(dirtyFailChance [T 0.2])` **정확히 1회**. 청결 화로는 추첨하지 않는다(스트림 상태 불변).
  - 출처: 디렉터 W2-2 지시(~20%), `ARCH-05` · 상태: 구현 (`rollCookingFailure`)

**부패 (`FOOD-4x`)**

- **`FOOD-40` 유통기한 그룹** — `itemConfig.spoilageGroup`: 조리식(간편·일반) `short 72h`, 벼·고구마·베리 `long 480h`, 보존식·자재 `none`(부패 없음, 신선도 `null`).
  - 출처: 디렉터 W2-2 지시 · 상태: 구현
- **`FOOD-41` 온도 구간·노출** — 구간: `T > 10` 상온 ×1 / `0 < T ≤ 10` 냉장 `[T ×0.25]` / `T ≤ 0` 냉동 ×0. 노출: 지붕 있음 ×1 / **실외(지붕 없음) ×1.5** / **해치(쉘터 창고) ×1.0 + 항상 상온 구간**(`shelterBand`). 시간당 감소 = `1 / shelfLife × band × exposure`.
  - 출처: 디렉터 W2-2 지시 · 상태: 구현 (`spoilageBand`, `spoilagePerHour`)
- **`FOOD-42` 부패 소멸** — 신선도 ≤ 0이 된 묶음·창고 수량은 사라지고 `foodSpoiled` 이벤트(`causeKey: 'food'`)를 발행한다. 적용 대상과 순서(바닥 → 운반 중 → 창고)는 `WLD-112`.
  - 출처: 디렉터 W2-2 지시 · 상태: 구현 (월드 `WLD-112`)

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 |
|---|---|---|
| `advanceCropHour` · `spoilagePerHour` (월드 `WLD-112`) | ② 시간 버킷 `food` (오프셋 150틱) | 1게임시간 |
| `isBerryReady` · `getSowWork` · `getHarvestWork` · `isBillActive` · `chooseIngredients` | ③ 작업 생성·할당 | 매 틱 |
| `getHarvestYield` · `getStoveHygiene` · `rollCookingFailure` | ④ 작업 완료 | 이벤트 |

### 4-3. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 같은 시간에 성장 1 도달 + 서리 1 도달 | 서리 사망 우선 (수확 불가) | `FOOD-12` |
| 화로 여러 지시 활성 | 목록 순서상 첫 활성 지시 중 재료가 있는 것 | `FOOD-32` |
| 재료 후보 동률 (신선도·거리 같음) | 후보 인덱스(월드 공급원 순서) | `FOOD-33` |

- **W2-4.5 ⑥ IEEE 754 경계 스냅** — 누적·감소 한 단계 뒤 값 `v`가 보호 경계 `b`와 `|v − b| ≤ ε`(`ε = boundarySnapEpsilon [F 1e-9]`, 공용 상수 `src/data/numericConfig.ts` `BOUNDARY_SNAP_EPSILON`)이면 `b`로 쓴다(잔차 `1.39e-16`·`0.9999999999999999`가 `=== 0`·`>= 1`·`>= 100`·`<= 0` 판정을 1틱·1시간 밀지 않게). ε 밖의 값은 그대로(범위 안 반올림 없음). 작물 `growth`(경계 1, `FOOD-11`)와 품목 신선도(경계 0, 부패 판정 — 월드 `WLD-112`)는 `FoodConfig.boundarySnapEpsilon` 이내로 경계에 닿으면 경계값으로 쓴다(예: 시간당 0.1씩 10시간 → 정확히 1 = 수확 가능). 테스트: `food.test.ts` › `W2-4.5 ⑥ FOOD-11 growth boundary snap`, `needsFood.test.ts` › `W2-4.5 ⑥ FOOD-40 freshness boundary snap (food bucket)`.
  - 출처: 디렉터 W2-4.5 핫픽스 지시, `해석(W2-4.5)`(ε 값의 설정 위치 = 도메인 설정마다 같은 공용 상수 사본) · 상태: 구현 (W2-4.5 2단계, `advanceCropHour` · 월드 `runFoodBucket`)

## 5. 수식

```
tph              = ticksPerGameHour (375)
growth/h         = factor(T) / (growDays × 24)                    (최대 1)
frost/h          = T < frostBelow ? +1 / frostHoursToKill : −1 / frostRecoveryHours   (0..1)
yield            = floor(baseYield × Y × (1 − frost))
sow / harvest    = workTicks × L
freshnessLoss/h  = 1 / shelfLifeHours[group] × bandMultiplier[band] × exposureMultiplier[exposure]
band             = exposure == shelter ? shelterBand : (T > 10 ? room : T > 0 ? chilled : frozen)
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 비고 |
|---|---|---|---|---|---|
| 벼 T / L / Y | `[F]` (`T` 기준값 `[T 3.0]`) | 3.0일 / 1.0 / 1.0 | — | `food.crops.rice` | `OQ-107` |
| 고구마 T / L / Y | `[F]` | 1.5일 / 1.0 / 0.5 | — | `food.crops.sweetPotato` | `OQ-107` |
| 성장 온도 (벼 / 고구마) | `[T]` | 10~38 / 10~42 °C | °C | `food.crops.*.growTemp` | Claude 제안 |
| 추위 성장 계수 (벼 / 고구마) | `[T]` | 0 / 0.5 | 배 | `food.crops.*.coldGrowthMultiplier` | 내한성 = 둔화 |
| 서리 시작 / 사망 / 회복 (벼) | `[T]` | < 0 °C / 72h / 48h | — | `food.crops.rice.frost*` | Claude 제안 |
| 서리 시작 / 사망 / 회복 (고구마) | `[T]` | < −5 °C / 144h / 48h | — | `food.crops.sweetPotato.frost*` | 서리 느림 |
| 기본 수확량 | `[T 2]` | 2 | 개 | `food.farming.baseYield` | 벼 2, 고구마 1 (디렉터 스케일) |
| 파종 / 수확 작업량 | `[T 75]` | 75 / 75 | 작업 | `food.farming.*WorkTicks` | × L |
| 채집량 / 재성장 | `[T 4]` / `[F 72]` | 4개 / 72h | — | `food.forage` | 디렉터 W2-2 (채집량 스케일 2026-12-03) |
| 유통기한 short / long | `[F]` | 72h / 480h | 게임시간 | `food.spoilage.shelfLifeHours` | 디렉터 W2-2 |
| 구간 경계 / 배율 | `[F]` (냉장 `[T 0.25]`) | >10 상온 1 · (0,10] 0.25 · ≤0 0 | — | `food.spoilage.*` | 디렉터 W2-2 |
| 노출 배율 (지붕 / 실외 / 해치) | `[F]` | 1.0 / 1.5 / 1.0 | 배 | `food.spoilage.exposureMultiplier` | 디렉터 W2-2 |
| 레시피 작업량 (간편 / 일반 / 보존) | `[T]` | 300 / 450 / 600 | 작업 | `food.recipes.*.workTicks` | Claude 제안 |
| 화로 지시 최대 / 목표 최대 | `[T]` | 10 / 99 | 개 | `food.stoves.electricStove.maxBills`, `food.cooking.maxTarget` | Claude 제안 |
| 불결 실패 확률 | `[T 0.2]` | 0.2 | 확률 | `food.cooking.dirtyFailChance` | 디렉터 "~20%" |
| 묶음 최대 (원재료 / 조리식 / 보존식) | `[F]` | 75 / 10 / 20 | 개 | `item.kinds.*.maxStack` | `OQ-126` |
| 시작 보존식 | `[F 15]` | 15 | 개 | `world.startingStorage.preservedMeal` | 디렉터 W2-2 |

## 7. 난수 사용처 (`ARCH-05`)

| 용도 | 스트림 | 호출 시점 | 호출 횟수 |
|---|---|---|---|
| 조리 실패 (`FOOD-36`) | `colonist` (`WLD-163` — 개편 R0 4스트림, 세이브 v1은 변환 없음 `WLD-161`) | 불결 화로의 조리 완료 | 완료 1회당 정확히 1회 (청결 0회) |

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 실내 주방에 흙 타일 1칸 | 방 전체 불결 | `FOOD-35` | `food.test.ts` › indoors 테스트 |
| 냉동 구간의 해치 | 해치는 항상 상온 ×1.0 | `FOOD-41` | shelter hatch 테스트 |
| 조리식 상온·지붕 아래 | 정확히 3일(72h) 후 소멸 | `FOOD-40`·`41` | 3 days 테스트 |
| 서리 0.5 상태 수확 | 수확량 절반(내림) | `FOOD-13` | yield 테스트 |
| 일반식 재료 한 종류만 있음 | 선택 `null` (조리 안 함) | `FOOD-33` | fine meal 테스트 |
| 재성장 중 덤불 채집 지정 | 거부 (`MAP-24`) | `FOOD-20` | `stockpile`/`needsFood` 월드 테스트 |

## 9. 수용 테스트 목록

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `FOOD` 수치 | `food.test.ts` › `FOOD config spec values` › 5건 | ✅ 커버 (W2-2) |
| 모듈 | `food.test.ts` › `FOOD module` › exports every FoodApi function | ✅ 커버 (W2-2) |
| `FOOD-11`·`12` | `food.test.ts` › `FOOD-11/12 crop growth and frost` › 5건 | ✅ 커버 (W2-2) |
| `FOOD-13`·`14` | `food.test.ts` › `FOOD-13/14 harvest yield and labour` › 3건 | ✅ 커버 (W2-2) |
| `FOOD-20` | `food.test.ts` › `FOOD-20 wild berry regrowth` | ✅ 커버 (W2-2) |
| `FOOD-40`~`42` | `food.test.ts` › `FOOD-40~42 spoilage` › 4건 | ✅ 커버 (W2-2) |
| `FOOD-32` | `food.test.ts` › `FOOD-32 bills` › 2건 | ✅ 커버 (W2-2) |
| `FOOD-33` | `food.test.ts` › `FOOD-33 ingredient choice` › 3건+ | ✅ 커버 (W2-2) |
| `FOOD-35` | `food.test.ts` › `FOOD-35 stove hygiene ...` › 2건 | ✅ 커버 (W2-2) |
| `FOOD-36` | `food.test.ts` › `FOOD-36 cooking failure roll ...` › 3건 | ✅ 커버 (W2-2) |
| 월드 연동 | `needsFood.test.ts`(world) › `FOOD-20 forage ...`, `FOOD-10~14 growing ...`, `FOOD-30~36 cooking ...`, `FOOD-40~42 spoilage ...` | ✅ 커버 (W2-2) |

## 10. 미결 사항 · 튜닝 메모

| OQ / 메모 | 요약 | 영향 규칙 |
|---|---|---|
| 작물 온도 구간·서리 속도 `[T]` | 15일 생존 시뮬(`ARCH-14`) 결과로 조정 예정 | `FOOD-11`·`12` |
| 청소·오염 | 4주차 — W2-2 위생은 바닥 유무만 판정 | `FOOD-35` |
| 냉장고·냉동고 건물 | 3주차 이후 — W2-2는 방 온도 + 적치 구역 우선순위로만 구분 | `FOOD-41` |
