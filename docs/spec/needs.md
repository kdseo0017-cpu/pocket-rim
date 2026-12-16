# `NDS` — 욕구(허기·수면·오락)·배급 정책·영양실조 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `NDS` (README §3 표에 등록) |
| 상태 | **W2-4 2단계 구현 (2026-12-06)** — `NDS-50` `getHungerState` 구현·무드 값 `MOOD-10` 단일 원천 이관 완료(테스트 통과) / **W2-4 `1A` 개정 (2026-12-05)** — 무드 값·합산을 [`mood.md`](mood.md)(`MOOD`)로 이관: `NDS-30`·`42`·`50`의 무드 값은 `MOOD-10` 표가 단일 원천(위중 영양실조 −8 → 디렉터 확정 −14), `NDS-50`에 허기 상태 판정 `getHungerState` 추가·`NeedsEffects.mood`/`moodReasons` 제거 예정(`1B`). 게이지·배급·누적 규칙은 불변 / **이전 개정 (W2-3, 2026-12-04)** — 수면자 기상(`NDS-24`)을 [`ai.md`](ai.md) `AI-22`(전 정책 치명 식사 기상)로 대체, `wantsToEat`의 수면 입력·`wakeAtOrBelow` 제거(`1B` 반영 완료, `AI-22` 월드 구현 #21), 취침 시점은 일과 슬롯과 결합(`AI-03`·`04`, `NDS-11`) / **초안 (2주차 W2-2, 2026-12-03)** — 디렉터 W2-2 지시(§A NEEDS) 확정 수치 `[F]` 반영, `[T]` 초기값은 Claude 제안(디렉터 확정 대기). 1단계(계약·설정·테스트) 커밋, 구현은 2단계 |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 2-3(욕구·무드), 3-4(식량), 6-3(시간) |
| 코드 | `src/sim/needs/` (계약 `types.ts`, 테스트 `needs.test.ts`), 설정 `src/data/needsConfig.ts` |
| 관련 미결 질문 | 결정 완료: [`OQ-103`](OPEN_QUESTIONS.md#oq-103)(W2-2 개정), [`OQ-010`](OPEN_QUESTIONS.md#oq-010)(배급령 오버라이드) , [`OQ-113`](OPEN_QUESTIONS.md#oq-113)(일과표 4프리셋 — W2-3 [`ai.md`](ai.md) `AI-01`~`05`) |

---

## 1. 범위

- **포함:** 욕구 게이지 3종(허기·수면·오락, `0..100`, 100 = 가득)의 틱 단위 증감, 활동 4단계 허기 소모(열역학 배율), 개인 배급 정책 3종(특식·정량·절식)의 식사 시작·음식 선택·포만 판정, 포만(well-fed) 버프, 누적 게이지 2종(영양실조·탈진)의 누적·점진 회복과 단계 효과, 욕구 무드 사유(키만).
- **제외 (다른 도메인 소관):** 행동불능~~·사망~~ 판정(~~`HLT-28`~~ `HLT-48` — 개편 R1: 사망 없음, `sim/health`) · 정착민 작업·이동·예약·식사/수면 작업 상태기계(`WLD-101`·`106`·`107`·`110`·`111`, `sim/world`) · 배급령 오버라이드 상태(`ORD-50`~`52`, `sim/orders`) · 음식 품목·부패·조리(`FOOD`, `sim/food`) · 무드 합산·정신 붕괴(`MOOD`, W2-4) · 일과표·욕구 선점 계층(`AI`, W2-3 [`ai.md`](ai.md)) · 오락 세부(4주차).
- **경계 입력/출력:** 입력 = 욕구 상태 + 누적 게이지 2종(건강 상태에 저장) + 이번 틱 활동(`NeedsActivity`, 월드가 작업에서 유도) + 틱 / 음식 후보 목록(`FoodCandidate`: 품목·신선도·거리). 출력 = 새 욕구 상태·누적 게이지, 식사 여부·음식 선택 인덱스, 파생 효과(`NeedsEffects`: 작업·이동 % 보정, 혈액 회복 배율, 무드 사유).

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/needs`는 자기 `types.ts`와 `items`·`orders` 타입만 import. 월드·맵·작업을 모른다 |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 욕구 5필드 + 누적 게이지 2필드 + 활동 1개만 받는다. 정착민 전체 타입 없음 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 입력 불변, 모든 수치는 `NeedsConfig`(`src/data/needsConfig.ts`) 주입 |
| [`ARCH-04`](../ARCHITECTURE.md) 시간 | 시간당 비율 ÷ `ticksPerGameHour`(375)로 **매 틱** 진행(`NeedsRuntimeConfig`) |
| [`ARCH-11`](../ARCHITECTURE.md) 파생 수정자 | 영양실조 단계의 작업·이동 %와 포만 혈액 회복 배율은 `getNeedsEffects`로 파생(저장 금지), 소비는 `WLD-46`·`WLD-30`·~~`HLT-15`~~(개편 R1: 포만 회복 배율은 더 읽지 않음 — `WLD-174`, 포만은 `R4` 삭제) |
| 도메인 분리 (`CLAUDE.md`) | 영양실조·탈진 **수치는 건강 상태에 저장**(온도 질환과 같은 방식) — 쓰러짐~~·사망~~ 판정은 ~~`HLT-28`~~ `HLT-48`(개편 R1). 무드 합산은 `MOOD` |

## 3. 최소 상태 계약

> 정식 정의는 `src/sim/needs/types.ts`.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `NeedsState.hunger` / `rest` / `recreation` | 허기 / 수면 / 오락 게이지 (`OQ-103`: 100 = 가득, 0 = 고갈) | `0..100` | 저장 (`world.needsById`, v6~) |
| `NeedsState.wellFedUntilTick` | 포만 버프 종료 틱(`tick < until`이면 활성), 없음 `null` | 틱 | 저장 |
| `NeedsState.lastMealStartTick` | 마지막 식사를 **시작한** 틱(절식 23시간 규칙), 없음 `null` | 틱 | 저장 |
| `HealthState.malnutrition` / `exhaustion` | 영양실조 / 탈진 누적 게이지 (~~`HLT-28`~~ `HLT-48`) | `0..1` | 저장 (`world.healthById`) |
| `NeedsEffects` | 영양실조 단계·작업/이동 %·포만·혈액 회복 배율·무드 사유 | — | 파생 |

## 4. 규칙

### 4-1. 규칙 목록

**게이지 · 소모 (`NDS-0x`)**

- **`NDS-01` 초기 상태** — `createNeedsState()` = 허기·수면·오락 100, 포만 없음, 식사 기록 없음. 월드 생성·정착민 추가·v5 세이브 마이그레이션(`WLD-86`)에서 사용.
  - 출처: `OQ-103`, 디렉터 W2-2 지시 · 상태: 구현 (`createNeedsState`)
- **`NDS-02` 허기 기본 소모** — 기본 소모 = `100 / hoursToEmpty [T 16]` = **6.25 / 게임시간**, 매 틱 `/ ticksPerGameHour`로 나눠 진행, `[0, 100]` 클램프.
  - 출처: `OQ-103`(16h), 디렉터 W2-2 지시(6.25/h) · 상태: 구현 (`advanceNeedsTick`)
- **`NDS-03` 활동 4단계 배율 (열역학)** — 소모 = 기본 × 단계 배율 `[F sleep 0.45 · rest 0.70 · light 1.00 · heavy 1.35]`. 별도 할인 계수 없음.
  - 출처: 디렉터 W2-2 지시 · 상태: 구현
- **`NDS-04` 활동 → 단계 표** — `needsConfig.activityTier`: `sleep`→sleep / `idle`·`eat`·`recreation`→rest / `move`·`research`·`cook`·`doctor`·`craft`·`clean`→light / `mine`·`chop`·`construct`·`repair`·`plant`·`forage`·`haul`·`firefight`·`hunt`→heavy. 월드의 활동 유도는 `WLD-101`.
  - 출처: 디렉터 W2-2 지시(목록), `해석(W2-2)`(GDD 작업 종류 → 활동 이름 대응) · 상태: 구현 (`activityTier`)

**식사 · 포만 (`NDS-1x`, `NDS-3x`)**

- **`NDS-10` 1단위 섭취** — `eatFood`: `raw = hunger + nutrition[kind]`, `overflow = max(0, raw − 100)`, `hunger = min(100, raw)`. 영양값 `[F 조리식(간편·일반)·보존식 +80 · 베리·생식(벼·고구마) +30]`. 영양값이 없는 품목은 `RangeError('notFood')`.
  - 출처: 디렉터 W2-2 지시 · 상태: 구현 (`eatFood`)
- **`NDS-11` 수면** — 수면 중(`activity = sleep`) 휴식 `+100 / bedHoursToFull [F 8]`/h(침대), 바닥은 × `floorMultiplier [T 0.7]`. 깨어 있으면 `−100 / hoursToEmpty [F 20]`/h(= −5/h, 작업 무관). **취침 `rest ≤ 25`** (`wantsToSleep`), **기상 `rest ≥ 100`** (`shouldWake`). **W2-3:** 언제 잠자리에 드는지는 선점 계층이 정한다([`ai.md`](ai.md) `AI-20` — 수면 슬롯 `rest < 75`·작업 슬롯 억제·위급 수면 `rest = 0`/비상 탈진 `≥ 0.85`, 비상 위급 수면 탈출 `rest ≥ 25`·탈진 `< 0.85` `AI-21`). `wantsToSleep`·`shouldWake`는 그 안의 `≤ 25`·`≥ 100` 기준 함수로 남는다.
  - 출처: 디렉터 W2-2 지시(−5/h·침대 8h·≤25·100), `OQ-103`(20h), `해석(W2-2)`(바닥 0.7) · 상태: 구현
- **`NDS-12` 포만의 수면 절약** — 포만 활성(`tick < wellFedUntilTick`) 동안 깨어 있을 때의 휴식 소모 × `restBurnMultiplier [F 0.9]`(−10%).
  - 출처: 디렉터 W2-2 지시 · 상태: 구현
- **`NDS-13` 오락 (게이지만)** — 수면 단계: 변화 없음 / rest 단계 활동: `+restRecoveryPerHour [T 2]`/h / light·heavy: `−100 / hoursToEmpty [T 48]`/h. 효과·무드는 4주차(`OQ-103`).
  - 출처: `OQ-103`, `해석(W2-2)` · 상태: 구현
- **`NDS-20` 배급 정책 3종 (개인)** — `특식 feast`·`정량 standard`·`절식 ration`(UI 순서). 식사 시작 조건(`wantsToEat`): `hunger ≤ startAtOrBelow [F 특식 55 · 정량 25 · 절식 20]` **AND** (절식만) 마지막 식사 **시작**으로부터 `≥ 23` 게임시간(기록 없음 `null`은 통과) ~~**AND** (수면 중이면) 절식의 기상 규칙(`NDS-24`)을 만족~~ (**W2-3:** `wantsToEat`는 깨어 있는 기준만 판정하고, 잠든 정착민을 깨울지는 `AI-22`가 정한다 — `1B`에서 `EatDecisionInput.sleeping` 제거 완료). 개인 정책은 `world.foodPolicyById`(없으면 `defaultPolicy` `[T standard]`), 실효 정책 = `getEffectiveFoodPolicy`(배급령 오버라이드, `ORD-51`).
  - 출처: 디렉터 W2-2 지시, `OQ-010` · 상태: 구현 (`wantsToEat`)
- **`NDS-21` 식단 단계 (음식 선택)** — `chooseFood(policy, candidates, allowFallback)`: 정책의 `diet` 단계를 차례로, (`allowFallback`일 때만) `fallback` 단계를 이어서 시도하고 후보가 1개 이상 있는 첫 단계가 이긴다. 단계 안에서는 **신선도 낮은 순(`null`은 모든 숫자 뒤) → 거리 → 인덱스**. 특식·정량 식단 = `일반식 > 간편식`(조리식만), 절식 식단 = `일반식 > 간편식 > 보존식 > 베리 > 상해 가는 생식 > 생식`(fallback 없음).
  - 출처: 디렉터 W2-2 지시, `해석(W2-2)`(단계 안 정렬) · 상태: 구현 (`chooseFood`)
- **`NDS-22` 절식 23시간 시계** — 기준은 마지막 식사의 **시작 틱**(`startMeal`이 첫 단위를 먹기 시작할 때 기록). 정책을 바꿔도 시계·게이지는 그대로(전환 꼼수 방지).
  - 출처: 디렉터 W2-2 지시 · 상태: 구현 (`startMeal`)
- **`NDS-23` 조리식 없음 폴백 (특식·정량)** — 조리식을 얻을 수 없으면 `베리 > 상해 가는 생식(신선도 ≤ spoilingAtOrBelow [F 0.20], GDD 조각 ④) > 생식 > 보존식` 순. W2-2 월드는 **월드에 `cook` 작업(진행 또는 예약 중)이 하나도 없을 때만 `allowFallback = true`**로 넘긴다 — 요리사가 조리 중이면 폴백으로 끼어들지 않고 조리식을 기다린다(조리 중 폴백 차단, GDD 조각 ⑤, 1단계 전수 검수 보정, `WLD-106`).
  - 출처: 디렉터 W2-2 지시(순서), `해석(W2-2)`(특식 폴백 = 정량과 동일), GDD 조각 ⑤(조리 중 폴백 차단) · 상태: 구현
- **`NDS-24` 절식 수면자 기상** — **W2-3 대체 → [`ai.md`](ai.md) `AI-22`:** 잠든 정착민은 정책과 무관하게 치명 식사(`criticalMeal` — `식사 가능` AND (허기 0 OR (영양실조 ≥ 0.40 AND 허기 < 15)))이고 음식이 있으면 깨어 먹고 다시 잔다(절식은 23h 시계 준수, 아래 W2-2 본문의 절식·허기 0 조건은 그 부분집합). (W2-2 본문) 수면 중인 정착민은 절식이고 `hunger ≤ wakeAtOrBelow [F 0]`일 때만(다른 조건도 만족) 깨어 먹는다. 특식·정량은 수면자를 깨우지 않는다. 먹고 나면 다시 잔다(`WLD-106` `resumeSleep`).
  - 출처: 디렉터 W2-2 지시 · 상태: 구현
- **`NDS-25` 배부를 때까지** — 한 단위 후 `hunger < satisfiedBelow [T 80]`이고 같은 공급원에 같은 품목이 남아 있으면 다음 단위(`continueEating`). 단위당 `eatTicksPerUnit [T 75]`틱.
  - 출처: 디렉터 W2-2 지시(배부를 때까지), `해석(W2-2)`(80 · 75틱) · 상태: 구현
- **`NDS-30` 포만(well-fed) 버프** — 특식 정책으로 조리식(`wellFed.categories [F cookedMeal]`)을 먹어 그 단위의 `overflow ≥ minOverflow [F 15]`이면 `wellFedUntilTick = tick + 14 × tph` `[F 14h]`(진행 중이면 교체). 생식·베리·보존식, 정량·절식 식사는 주지 않는다. 효과: 무드 `wellFed` 요인(값 `[F +5]`는 [`mood.md`](mood.md) `MOOD-10`이 단일 원천 — W2-4 이관), 혈액 회복 `[F ×1.25]`(`HLT-15`), 깨어 있을 때 휴식 소모 `[F −10%]`(`NDS-12`).
  - 출처: 디렉터 W2-2 지시 · 상태: 구현 (`eatFood`, `isWellFed`)

**누적 게이지 (`NDS-4x`) · 효과 (`NDS-50`)**

- **`NDS-40` 영양실조 누적** — 틱 시작 `hunger = 0`이면 `+1 / hoursToFull [F 72]`/h(최대 1), 아니면 `−1 / hoursToRecover [F 120]`/h(최소 0). 저장·해체·식사로 즉시 리셋되지 않는다.
  - 출처: 디렉터 W2-2 지시, `전반 원칙 anti-cheese` · 상태: 구현
- **`NDS-41` 회복 중 가속 소모** — 영양실조 `> 0`이고 `hunger > 0`이면 허기 소모 × `recoveryBurnMultiplier [F 1.25]`.
  - 출처: 디렉터 W2-2 지시 · 상태: 구현
- **`NDS-42` 영양실조 단계** — 하한 포함: 경미 `[F 0.15]`(작업·이동 −10%) / 중증 `[F 0.40]`(−25%) / 위중 `[F 0.70]`(−50%). 단계별 무드(경미 0 · 중증 −8 · 위중 **−14**, 디렉터 W2-4 — 이전 −8/−8)는 [`mood.md`](mood.md) `MOOD-10` `malnourished`가 단일 원천. ~~행동불능 `0.85`·사망 `1.0`은 `HLT-28`.~~ **[개편 R1]** 아사 = 영양실조 `1.0`에서 행동불능(사망 없음), 기상은 `< 0.70` — `HLT-48`(SSOT Q5-4 · 대원칙 5).
  - 출처: 디렉터 W2-2 지시(단계 경계·쓰러짐·사망), `해석(W2-2)`(% 크기 `[T]`) · 상태: 구현 (`getMalnutritionStage`)
- **`NDS-43` 탈진 누적** — 틱 시작 `rest = 0`이면 `+1 / hoursToFull [T 12]`/h, 아니면 `−1 / hoursToRecover [T 12]`/h. `1`이면 행동불능(~~`HLT-28`~~ `HLT-48`, 사망 없음). 기상은 탈진 `< 0.50`(개편 R1 `HLT-48`).
  - 출처: 디렉터 W2-2 지시(12h 탈진 → 행동불능), `해석(W2-2)`(회복 12h) · 상태: 구현
- **`NDS-44` 조건은 입력 값으로 판정** — 한 틱 안의 모든 조건은 **입력 상태**를 읽는다(같은 틱의 식사·수면 결과가 그 틱 누적에 끼어들지 않음).
  - 출처: `ARCH-06`, `해석(W2-2)` · 상태: 구현
- **`NDS-50` 파생 효과·무드 사유** — `getNeedsEffects`: 영양실조 단계 %(작업·이동), 포만 여부·혈액 회복 배율, 무드 사유(순서 고정: `hungry`(0 < 허기 < `hungryBelow [T 15]`, −4) | `starving`(허기 0, −10) 배타 → `malnourished`(단계 무드 ≠ 0) → `wellFed`(+5)), 무드 = 합. 무드 적용은 W2-3.
  - **W2-4 개정 (`1B` 반영 · 2단계 구현 완료 2026-12-06):** 무드 사유·값·합산은 [`mood.md`](mood.md) `MOOD-10`·`12`·`20`으로 이관한다. `needs`는 **조건만** 판정한다 — 신규 `getHungerState(needs, config): 'normal' | 'hungry' | 'starving'`(`hunger = 0` → `starving`, `hunger < hungryBelow` → `hungry`, 아니면 `normal`; 경계 `needs.hunger.hungryBelow`는 로스터 배지와 공유). `NeedsEffects`의 `mood`·`moodReasons`와 `needsConfig`의 무드 값 4종(`hunger.hungryMood`·`starvingMood`·`malnutrition.stages.*.mood`·`wellFed.mood`)은 제거하고 `moodConfig.factors`로 옮긴다(중복 원천 금지, `ARCH-18`). 작업·이동 %·포만·혈액 배율은 그대로.
  - 출처: 디렉터 W2-2 지시(−4/−10, +5), 디렉터 W2-4(무드 일원화 · 위중 −14), `해석(W2-4 1A)`(조건 판정만 `needs`에 남김) · 상태: 구현 / W2-4 개정 미구현

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 |
|---|---|---|
| `wantsToEat` · `chooseFood` · `wantsToSleep` (월드 `WLD-110` 선점) | ③ 작업 할당 직전 | 매 틱 |
| `startMeal` · `eatFood` · `continueEating` · `shouldWake` (월드 식사·수면 작업) | ④ 정착민 행동 | 매 틱 |
| `advanceNeedsTick` (월드 `WLD-111`) | ④ 끝 (전원 행동·출혈 후, 건강 평가 전) | 매 틱 |
| `getNeedsEffects` | ④ 작업·이동 속도 계산, `advanceHealth` 환경 | 매 틱 (파생) |

### 4-3. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 먹고 싶고 자고 싶다 (깨어 있음) | 식사 먼저, 끝나면 수면 (W2-3: 위급 수면 `rest = 0`이 경고·일반 식사보다 위 — `AI-20`) | `WLD-110` → `AI-20` |
| 수면 중 + 치명 식사(전 정책, 절식은 23h 경과) | 깨어 식사 → 다시 수면 (`resumeSleep`) | `NDS-24` → `AI-22` |
| 같은 틱에 허기 0 도달 + 식사 완료 | 그 틱 영양실조는 `advanceNeedsTick` 입력(그 틱 소모 전) 허기로 판정 — 월드의 입력 시점은 4단계 끝(같은 틱 식사 반영 후, `WLD-111`) | `NDS-44` |
| 포만 진행 중 다시 포만 조건 | 남은 시간을 새 14h로 **교체** (합산 아님) | `NDS-30` |

- **W2-4.5 ⑥ IEEE 754 경계 스냅** — 누적·감소 한 단계 뒤 값 `v`가 보호 경계 `b`와 `|v − b| ≤ ε`(`ε = boundarySnapEpsilon [F 1e-9]`, 공용 상수 `src/data/numericConfig.ts` `BOUNDARY_SNAP_EPSILON`)이면 `b`로 쓴다(잔차 `1.39e-16`·`0.9999999999999999`가 `=== 0`·`>= 1`·`>= 100`·`<= 0` 판정을 1틱·1시간 밀지 않게). ε 밖의 값은 그대로(범위 안 반올림 없음). `advanceNeedsTick`의 `hunger`·`rest`(경계 0·100)와 `malnutrition`·`exhaustion`(경계 0·1)은 클램프 뒤 `NeedsConfig.boundarySnapEpsilon` 이내로 경계에 닿으면 경계값으로 쓴다 — 허기 0 도달 다음 틱부터 영양실조 누적(`NDS-40`), 휴식 100 = 기상(`NDS-11`)이 1틱 밀리지 않는다. 테스트: `needs.test.ts` › `W2-4.5 ⑥ NDS boundary snap (hunger / rest 0·100, malnutrition / exhaustion 0·1)`.
  - 출처: 디렉터 W2-4.5 핫픽스 지시, `해석(W2-4.5)`(ε 값의 설정 위치 = 도메인 설정마다 같은 공용 상수 사본) · 상태: 구현 (W2-4.5 2단계, `advanceNeedsTick`)

## 5. 수식

```
tph            = ticksPerGameHour (375)
hungerBurn/t   = (100 / hoursToEmpty) × tierMultiplier[tier] × (hunger > 0 && malnutrition > 0 ? 1.25 : 1) / tph
restAwake/t    = (100 / rest.hoursToEmpty) × (wellFed ? 0.9 : 1) / tph
restSleep/t    = (100 / bedHoursToFull) × (floor ? floorMultiplier : 1) / tph
malnutrition/t = hunger == 0 ? +1 / (72 × tph) : −1 / (120 × tph)          (0..1 클램프)
exhaustion/t   = rest == 0 ? +1 / (12 × tph) : −1 / (12 × tph)              (0..1 클램프)
eat            = hunger' = min(100, hunger + nutrition[kind]); overflow = max(0, hunger + nutrition − 100)
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 비고 |
|---|---|---|---|---|---|
| 허기 기본 소모 | `[T 16]` → 6.25/h | 16 | 게임시간 | `needs.hunger.hoursToEmpty` | `OQ-103`, 디렉터 W2-2 |
| 활동 단계 배율 | `[F]` | 0.45 / 0.70 / 1.00 / 1.35 | 배 | `needs.hunger.tierMultiplier` | 디렉터 W2-2 |
| 영양값 (조리식·보존식 / 베리·생식) | `[F]` | 80 / 30 | 허기 | `needs.nutrition` | 디렉터 W2-2 |
| 식사 시작 (특식 / 정량 / 절식) | `[F]` | ≤55 / ≤25 / ≤20 | 허기 | `needs.policies.*.startAtOrBelow` | 디렉터 W2-2 |
| 절식 간격 | `[F]` | 23 | 게임시간 (시작 기준) | `needs.policies.ration.minHoursSinceLastMealStart` | 디렉터 W2-2 |
| ~~절식 수면자 기상~~ | ~~`[F]`~~ | ~~0~~ | 허기 | ~~`needs.policies.ration.wakeAtOrBelow`~~ (W2-3 `1B` 제거) | `AI-22` 치명 식사(`ai.preempt.*`)로 대체 |
| 배고픔 무드 경계 / 무드 | `[T]` | <15 / −4 · 0에서 −10 | — | `needs.hunger.hungryBelow` 등 | 디렉터 W2-2 (무드 W2-3) — **W2-4: 무드 값은 `mood.factors.hungry`·`starving`으로 이관**, 경계만 여기 |
| 포만 (최소 초과분 / 지속 / 무드 / 혈액 / 휴식) | `[F]` | 15 / 14h / +5 / ×1.25 / ×0.9 | — | `needs.wellFed` | 디렉터 W2-2 — **W2-4: 무드 +5는 `mood.factors.wellFed`로 이관** |
| 영양실조 (누적 / 회복 / 회복 중 소모) | `[F]` | 72h / 120h / ×1.25 | — | `needs.malnutrition` | 디렉터 W2-2 |
| 영양실조 단계 하한 | `[F]` | 0.15 / 0.40 / 0.70 | — | `needs.malnutrition.stages.*.from` | 디렉터 W2-2 |
| 단계 작업·이동 % / 무드 | `[T]` | −10 / −25 / −50 · 0 / −8 / −8 | % | `needs.malnutrition.stages` | Claude 제안 — **W2-4: 무드는 `mood.factors.malnourished` `[F 0 / −8 / −14]`로 이관**(디렉터 W2-4), 여기는 % 만 |
| 휴식 (깨어 / 침대 / 취침 / 기상) | `[F]` | −5/h(20h) / 8h / ≤25 / 100 | — | `needs.rest` | 디렉터 W2-2 |
| 바닥 수면 배율 | `[T 0.7]` | 0.7 | 배 | `needs.rest.floorMultiplier` | Claude 제안 |
| 탈진 (누적 / 회복) | `[F 12]` / `[T 12]` | 12h / 12h | 게임시간 | `needs.exhaustion` | 디렉터(누적), Claude(회복) |
| 오락 (고갈 / rest 단계 회복) | `[T]` | 48h / +2/h | — | `needs.recreation` | `OQ-103`, 세부 4주차 |
| 식사 (만족 / 단위 시간 / 상해 경계) | `[T]` / 경계 `[F]` | <80 / 75틱 / ≤0.20 | — | `needs.meal` | Claude 제안 · 경계 GDD 조각 ④ |
| 기본 정책 | `[T]` | standard | — | `needs.defaultPolicy` | Claude 제안 |

## 7. 난수 사용처 (`ARCH-05`)

이 도메인은 난수를 사용하지 않는다 (모든 함수 결정론적).

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 허기 100에서 조리식 | 허기 100, 초과분 80 (특식이면 포만) | `NDS-10`·`30` | `needs.test.ts` › nutrition caps at 100 |
| 초과분 정확히 15 / 14 | 15 포만 / 14 없음 | `NDS-30` | feast 경계 테스트 |
| 영양실조 0.85 직전 | 즉시 도달하지 않고 0.85 × 72h에 도달 | `NDS-40` | incapacitation line 테스트 |
| 정책 전환 꼼수 (절식→정량→절식) | 23h 시계·게이지 유지 | `NDS-22` | switch cheese 테스트 |
| 수면 중 정량 + 허기 0 | W2-2: 깨지 않음 → **W2-3: 치명 식사로 깨어 먹음**(음식이 있을 때) | `NDS-24` → `AI-22` | `needs.test.ts` › `thresholds are inclusive (awake rule — W2-3: no sleeping input, sleepers are AI-22)`; `needsFood.test.ts`(world) › `AI-22 a standard sleeper also wakes at hunger 0 ...` |
| 신선도 `null`(보존식)과 숫자 혼재 | 숫자 먼저, `null`은 마지막 | `NDS-21` | null freshness 테스트 |

## 9. 수용 테스트 목록

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `NDS` 수치 | `needs.test.ts` › `NDS config spec values` › `[F] director 2026-12-03 ...`, `[F] NDS-04 activity tiers`, `[F] NDS-21/23 diets ...`, `[T] Claude proposal ...` | ✅ 커버 (W2-2) |
| `NDS-01`·`04` | `needs.test.ts` › `NDS module` › `NDS-01 createNeedsState ...`, `NDS-04 activityTier ...` | ✅ 커버 (W2-2) |
| `NDS-02`·`03` | `needs.test.ts` › `NDS-02/03 hunger burn (4 tiers)` › 3건 | ✅ 커버 (W2-2) |
| `NDS-40`~`42`·`44` | `needs.test.ts` › `NDS-40~42 malnutrition ...` › 5건 | ✅ 커버 (W2-2) |
| `NDS-11`·`12`·`43` | `needs.test.ts` › `NDS-11/12/43 rest, sleep and exhaustion` › 4건 | ✅ 커버 (W2-2) |
| `NDS-13` | `needs.test.ts` › `NDS-13 recreation (gauge only in W2-2)` | ✅ 커버 (W2-2) |
| `NDS-10`·`25`·`30` | `needs.test.ts` › `NDS-10/30 eating and the well-fed buff` › 7건 (특식 8페이즈 가동률 ≥ 95% 포함) | ✅ 커버 (W2-2) |
| `NDS-20`·`22` (`24` → `AI-22`) | `needs.test.ts` › `NDS-20/22 meal decisions (...; W2-3: NDS-24 -> AI-22)` › 5건 (깨어 있는 기준 경계, 절식 8페이즈 단조성 — 수면자 기상은 `AI-22` 테스트 측 모델 `eatsNow`) · `NDS config spec values`의 `wakeAtOrBelow` 부재 확인 | ✅ 커버 (W2-2, W2-3 1B 갱신) — 월드 기상은 [`ai.md`](ai.md) §9 `AI-22` |
| `NDS-21`·`23` | `needs.test.ts` › `NDS-21/23 food choice` › 4건 | ✅ 커버 (W2-2) |
| `NDS-50` | `needs.test.ts` › `NDS-42/50 derived effects` (W2-2) · `NDS-50 (W2-4 1B) getHungerState: starving at 0, hungry strictly below hungryBelow, normal from hungryBelow` / `mood.test.ts` › `NDS-50 single source: needsConfig keeps no mood value` | ✅ 커버 (W2-2 · W2-4 2단계) |
| 월드 연동 | `needsFood.test.ts`(world) › `WLD-101/111 ...`, `WLD-106 eating ...`, `WLD-107 sleeping ...`, `NDS-40~44 / HLT-28 ...` | ✅ 커버 (W2-2) |

## 10. 미결 사항 · 튜닝 메모

| OQ / 메모 | 요약 | 영향 규칙 |
|---|---|---|
| ~~[`OQ-113`](OPEN_QUESTIONS.md#oq-113)~~ | ✅ W2-3 결정 — 4프리셋 24칸 배치·슬롯 규칙([`ai.md`](ai.md) `AI-01`~`05`) | `NDS-11` |
| 튜닝 메모 (1단계 오라클 시뮬, 2026-12-03) | 절식(생식 위주) 8페이즈 시뮬: 23h 간격 10일 10끼, 수면 중 기상 식사 발생, 영양실조 0.04~0.42 누적(보존식 위주는 최대 0.72) — 생존 배급령 장기 유지 시 중증 진입 가능. 의도(장기 절식 = 대가)와 일치하나 `[T]` 조정 후보로 기록 | `NDS-20`·`40` |
