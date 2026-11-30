# `HLT` — 건강 (부위 HP · 통증 · 출혈 · 온도 질환) 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `HLT` |
| 상태 | **초안** — GDD v0.9와 머지된 코드(PR #1) 사이 충돌이 있어 확정 불가 (`OQ-001`~`OQ-009`, `OQ-013`~`OQ-015`) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 2-4 (건강), 2-2 (특성: 강인함·광전사), 4-2-5 (단일 피해 공식), 1 (패배 조건) |
| 코드 | `src/sim/health/` (`types.ts` 계약, `health.ts` 구현, `health.test.ts` 20개), 설정 `src/data/healthConfig.ts` |
| 관련 미결 질문 | [`OQ-001`](OPEN_QUESTIONS.md#oq-001)~[`OQ-009`](OPEN_QUESTIONS.md#oq-009), [`OQ-013`](OPEN_QUESTIONS.md#oq-013)~[`OQ-015`](OPEN_QUESTIONS.md#oq-015), [`OQ-019`](OPEN_QUESTIONS.md#oq-019), [`OQ-101`](OPEN_QUESTIONS.md#oq-101), [`OQ-302`](OPEN_QUESTIONS.md#oq-302), [`OQ-312`](OPEN_QUESTIONS.md#oq-312), [`OQ-313`](OPEN_QUESTIONS.md#oq-313) |

> **주의:** 이 명세의 `⚠ 미결` 항목은 결정 전까지 **GDD 값도 코드 값도 기준이 아니다.** 현재 코드는 PR #1 시점의 임시값으로 동작한다. 결정 후 config·테스트 수정은 별도 PR로 진행한다.

---

## 1. 범위

- **포함:** 생명체 1개체의 5부위 HP, 피해 적용(강인함 포함), 통증 점수·단계, 출혈 속도·혈액 손실 누적·회복, 지혈 상태, 저체온증·열사병 사망 판정, 기능(capacity) 계산, 사망·행동불능 판정과 원인 보고, 광전사 통증 쇼크 억제.
- **제외 (다른 도메인 소관):**
  - 무드 영향(통증 3단계 무드, 광전사 무드 +10, 동료 사망) → `MOOD`
  - 피격 부위 추첨, 명중, 방어구·엄폐 피해 감소 → `CMB` (피격 분배표의 소유 도메인은 `⚠ OQ-006`)
  - 저체온증·열사병 **진행도(0→1) 누적** → `TMP` (이 도메인은 진행도를 입력으로 받아 사망만 판정)
  - 지혈·치료를 **누가 언제** 하는가 → `AI` (작업 "치료"), 이 도메인은 지혈 결과만 반영
  - 보철·수술 → 미착수 (`OQ-404`)
- **경계 입력:** 피해량(이미 명중·방어·엄폐가 반영된 최종 피해), 특성 목록, 활동(전투/사냥/기타)과 전투 종료 후 경과 게임시간, 침대 휴식 여부, 외부 온도 시스템이 준 질환 진행도.
- **경계 출력:** `HealthStatus` 파생 스냅샷 (생존·사망 원인·행동불능 원인·통증·출혈 속도·기능·영구 결손).

## 2. 적용 아키텍처 패턴

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/health/*`는 `./types` 외 import 없음. DOM·타이머 없음 |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | Pawn 전체가 아닌 `HealthState`(부위 HP·혈액·지혈·질환 진행도)만 받는다. 무드·UI를 모른다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 모든 함수는 새 객체 반환, 모든 수치는 `HealthConfig` 인자로 주입 |
| [`ARCH-04`](../ARCHITECTURE.md) 10 TPS | 출혈·회복 속도 단위는 **혈액/게임시간**, 1게임시간 = 375틱 |
| [`ARCH-05`](../ARCHITECTURE.md) 시드 PRNG | 현재 난수 사용 없음. 부위 추첨을 도입하면 `combat` 스트림 (`OQ-302`) |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | 4단계(피해·출혈·지혈) → 5단계(사망·행동불능 평가) — §4-2 |
| [`ARCH-11`](../ARCHITECTURE.md) 파생 스냅샷 | `HealthStatus`는 저장하지 않고 `evaluateHealth`로 매번 계산. 기능(capacity)은 특성의 영향을 받지 않는다 |
| [`ARCH-12`](../ARCHITECTURE.md) 원인 키 이벤트 | 미구현. 쓰러짐·사망·영구 결손은 향후 `causeKey: 'injury'` 이벤트 대상 (자동 일시정지 "아군 쓰러짐", GDD 5-6) |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | `HealthState`는 숫자·불리언·평면 객체만 사용 |

## 3. 최소 상태 계약

> 정식 정의: `src/sim/health/types.ts`. 아래는 게임 의미와 단위 요약이다.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `BodyPartId` | `eye` 눈 · `head` 머리(뇌) · `torso` 몸통 · `arm` 팔 · `leg` 다리 (보고 순서 고정 `BODY_PART_IDS`) | — | — |
| `HealthState.partHp[part]` | 부위 잔여 HP (소수 허용) | HP, `[0, maxHp]` | 저장 |
| `HealthState.bloodLoss` | 누적 혈액 손실 | 혈액, `[0, maxBloodLoss]` | 저장 |
| `HealthState.bleedingTended` | 지혈 완료 여부. 새 피해 > 0이면 `false`로 돌아감 | 불리언 | 저장 |
| `HealthState.hypothermia` / `heatstroke` | 저체온증 / 열사병 진행도 (외부 `TMP`가 갱신) | 비율 `0~1` (1 = 100%) | 저장 |
| `HealthTrait` | 건강 관련 특성만: `tough` 강인함, `berserker` 광전사 | — | 입력 |
| `HealthContext.activity` | `combat` 전투 / `hunting` 사냥 / `other` 기타 (`combat`의 정의는 `OQ-312`) | — | 입력 |
| `HealthContext.hoursSinceCombatEnded` | 마지막 전투 종료 후 경과 시간, `null` = 최근 전투 없음 | 게임시간 | 입력 |
| `HealthEnvironment.inBed` | 침대 휴식 중 여부 (혈액 회복 가속 — GDD 근거 없음, `OQ-015`) | 불리언 | 입력 |
| `HealthStatus` | 생존·사망 원인·행동불능 원인·통증·출혈 속도·기능·영구 결손 | §4 참조 | **파생** (저장 금지) |

## 4. 규칙

### 4-1. 규칙 목록

#### 부위와 피해

- **`HLT-01` 독립 5부위 HP 모델** — 생명체는 눈·머리·몸통·팔·다리 5부위의 잔여 HP만으로 손상·기능·통증·출혈을 판정한다. 상처 유형(긁힘·찢어짐 등)과 부위 계층은 없다. 팔·다리는 좌우 구분 없이 각 1부위다.
  - 출처: `GDD §2-4` · 상태: 구현. 부위별 기준 HP 값은 `⚠ 미결 → OQ-001`
- **`HLT-02` 초기 상태** — 모든 부위 최대 HP, 혈액 손실 0, 저체온증·열사병 0, `bleedingTended = false`.
  - 출처: `해석(PR #1)` (초기 지혈 상태는 GDD에 없음. 상처가 없으면 출혈 속도가 0이라 게임 결과에는 영향 없음) · 상태: 구현 `createHealthState`
- **`HLT-03` 피해 적용** — 지정 부위 HP에서 피해를 뺀다. 피해 `≤ 0`이면 상태 불변. HP는 0 아래로 내려가지 않는다(초과 피해 소멸). 유효 피해 `> 0`이면 `bleedingTended = false`(지혈이 풀린다).
  - 출처: 감산·0 클램프는 `GDD §2-4`(잔여 HP 모델) / 피해 ≤ 0 무시·지혈 해제는 `해석(PR #1)` · 상태: 구현 `applyDamage`
  - 초과 피해의 몸통 전이는 머리 2타 보장(`HLT-22`)에서만 GDD에 언급됨 → `⚠ 미결 → OQ-004`
- **`HLT-04` 강인함** — `tough` 특성은 받는 모든 피해를 **25% 감소**시킨다: `유효 피해 = 피해 × (1 − 0.25)`.
  - 출처: `GDD §2-2` · 상태: 구현. 감소 적용 위치는 "이 도메인에 전달된 최종 피해"(전투 피해 공식 이후) — `해석(PR #1)`

#### 부위 파괴와 기능

- **`HLT-05` 치명 부위** — 머리 또는 몸통 HP가 **0에 도달하면(≤ 0) 즉사**.
  - 출처: `GDD §2-4` · 상태: 구현 (`destroyedEffect: 'death'`)
- **`HLT-06` 영구 결손** — 눈·팔·다리 HP가 0에 도달하면 해당 부위는 영구 결손(눈 = 실명). **다리 HP 0은 이동 불능 → 행동불능**이다. 눈·팔 결손은 그 자체로 행동불능을 일으키지 않는다.
  - 출처: `GDD §2-4` · 상태: 구현 (`destroyedEffect: 'permanentLoss'`, `leg.incapacitatesWhenDestroyed`). 결손 복구(보철)는 미구현 → `OQ-404`
- **`HLT-07` 기능(capacity)** — 눈 → 시야(`sight`), 팔 → 조작(`manipulation`), 다리 → 이동(`moving`). 기능값 = 해당 부위 `HP / 최대 HP`를 `[0, 1]`로 클램프 (같은 기능을 여러 부위가 주면 최솟값). 기능은 특성(광전사 등)의 영향을 받지 않는다.
  - 출처: 부위↔기능 연결은 `GDD §2-4` / 선형 비율 계산은 `해석(PR #1)` · 상태: 구현 `getCapacities`
  - 기능 저하가 명중·작업 속도 등에 주는 **효과 크기**는 소비 도메인(`CMB`·`AI`) 소관이며 GDD에 수치가 없다 → `OQ-301`, `OQ-105`
  - 머리 → 의식(`consciousness`, "전반 효율 저하")은 GDD에 있으나 미구현 → `⚠ 미결 → OQ-005` (`HLT-23`)

#### 통증

- **`HLT-08` 통증 점수** — `통증 = Σ(부위 손실 HP × 부위 통증 가중)`. 모든 부위 통증이 합산(중첩)된다. 통증은 손실 HP에서만 나오며 출혈·지혈 여부와 무관하다.
  - 출처: `GDD §2-4` · 상태: 구현 `getPainPoints`. 가중 값은 `⚠ 미결 → OQ-002`
- **`HLT-09` 통증 단계** — 통증 점수를 임계값과 비교해 `none` / `minor`(경미) / `moderate`(중등도) / `extreme`(극심)으로 나눈다. 각 임계값은 **이상(≥)이면 해당 단계**("도달" 표현 → 포함).
  - 출처: `GDD §2-4` · 상태: 구현 `getPainLevel`. 임계값은 `⚠ 미결 → OQ-003`
- **`HLT-10` 통증 쇼크** — 통증 단계가 극심이면 행동불능(원인 `painShock`). 광전사 억제는 `HLT-19`.
  - 출처: `GDD §2-4` · 상태: 구현
- **`HLT-25` 중등도 통증 페널티** — 중등도 통증에서 명중·이동 속도 −10% (경미는 페널티 없음).
  - 출처: `GDD §2-4` · 상태: **미구현** (`HealthStatus`에 수정자 없음) → `⚠ 미결 → OQ-013`

#### 출혈과 혈액

- **`HLT-11` 출혈 속도** — 지혈 전: `출혈 속도 = Σ(부위 손실 HP × 부위 출혈 가중)` (혈액/게임시간). 지혈 후(`bleedingTended`): 0.
  - 출처: `GDD §2-4` · 상태: 구현 `getBleedRatePerHour`
  - GDD의 출혈 상수 역산 규칙과 예시가 서로 맞지 않는다 → `⚠ 미결 → OQ-008`
- **`HLT-12` 출혈 누적** — 시간 `h`게임시간 진행 시 출혈 속도 `> 0`이면 `혈액 손실 += 출혈 속도 × h`, 최대 혈액 손실에서 클램프.
  - 출처: `GDD §2-4` · 상태: 구현 `advanceHealth`
- **`HLT-13` 혈액 임계** — 혈액 손실이 최대치의 **70%(1,050) 이상이면 행동불능**(원인 `bloodLoss`), **100%(1,500) 이상이면 사망**(원인 `bloodLoss`).
  - 출처: `GDD §2-4` (경계 포함은 "도달" 표현에서 유도) · 상태: 구현
- **`HLT-14` 지혈** — 지혈하면 `bleedingTended = true`, 출혈 속도 0. 이후 유효 피해가 들어오면 다시 출혈한다(`HLT-03`).
  - 출처: 지혈로 출혈이 멈춤은 `GDD §2-4` / 새 피해로 재출혈은 `해석(PR #1)` · 상태: 구현 `tendWounds`. 지혈에 걸리는 시간·지혈팩(1.5실시간초(1×))은 `AI`·`CMB` 소관
- **`HLT-15` 혈액 자연 회복** — 출혈 속도가 0이면(지혈됨 또는 상처 없음) `혈액 손실 −= 자연 회복량 × (침대면 침대 배율) × h`, 0에서 클램프.
  - 출처: 지혈 후 자연 회복은 `GDD §2-4` / 회복량 값·침대 가속·"상처 없으면 미지혈이어도 회복"은 `해석(PR #1)` · 상태: 구현. 값 근거 없음 → `⚠ 미결 → OQ-015`
  - 특식 정책의 "부상(HP·혈액) 회복 속도 +25%"(GDD §3-4)는 미구현 → `OQ-313`

#### 온도 질환

- **`HLT-16` 온도 질환 사망** — 저체온증 또는 열사병 진행도가 **100% 이상이면 사망**. 진행도의 누적·회복 규칙은 `TMP` 소관이다.
  - 출처: `GDD §2-4` · 상태: 구현 (판정만). 진행 규칙 공백 → `OQ-101`

#### 판정·보고

- **`HLT-17` 사망 판정** — 사망 원인: 머리 파괴 · 몸통 파괴 · 출혈 100% · 저체온증 100% · 열사병 100% 중 하나 이상. 성립하는 원인을 **모두** 아래 고정 순서로 보고한다: `headDestroyed → torsoDestroyed → bloodLoss → hypothermia → heatstroke`.
  - 출처: 원인 목록은 `GDD §2-4` / 복수 보고·순서는 `해석(PR #1)` · 상태: 구현
- **`HLT-18` 행동불능 판정** — 살아 있고 다음 중 하나 이상이면 행동불능: 다리 파괴 · 혈액 손실 70% 이상 · 통증 쇼크(억제되지 않은 극심 통증). 원인 보고 순서: `legDestroyed → bloodLoss → painShock`. **사망하면 행동불능은 항상 `false`, 원인 목록은 비어 있다.**
  - 출처: 조건은 `GDD §2-4` / 사망 우선·순서는 `해석(PR #1)` · 상태: 구현
- **`HLT-19` 광전사 통증 쇼크 억제** — `berserker` 특성은 **전투 중**과 **전투 종료 후 유예 시간 미만(<)** 동안 통증 쇼크를 무시한다. **사냥 중에는 유예 시간 안이어도 적용하지 않는다.** 통증 단계는 그대로 보고하고, 기능 저하와 다른 행동불능 원인(다리 파괴·출혈)은 그대로 유지한다.
  - 출처: `GDD §2-2`, `§2-4` (광전사 사망 리스크 명시) · 상태: 구현. 유예 시간은 GDD "1~2시간" vs 코드 1.5 확정 표기 → `⚠ 미결 → OQ-014`
  - GDD §2-2는 "통증 무시", §2-4는 "통증 쇼크 무시"로 표현이 다르다 → 중등도 페널티(`HLT-25`) 적용 여부와 함께 `OQ-013`
- **`HLT-20` 시간 진행 범위** — 사망 상태이거나 `h ≤ 0`이면 상태 불변. 시간 진행은 혈액 손실만 바꾸며 부위 HP와 질환 진행도는 바꾸지 않는다.
  - 출처: `해석(PR #1)` · 상태: 구현 `advanceHealth`

#### GDD에 있으나 미구현 (모두 미결)

- **`HLT-21` 아군 전용 행동불능 / 적 즉사** — 행동불능(쓰러짐)은 아군 정착민에게만 적용되고, 적군은 임계치 도달 시 즉시 사망한다 (포로 영입 삭제). 현 계약에는 아군/적 구분이 없다.
  - 출처: `GDD §2-4`, `§4-2-2` · `⚠ 미결 → OQ-009` (적 인간에게 5부위 모델을 쓰는지 단일 eHP를 쓰는지)
- **`HLT-22` 머리 2타 보장** — 머리가 최대 HP일 때는 고단발 화기에 맞아도 단일 타격으로 0이 되지 않으며, 초과 피해는 몸통으로 전이된다.
  - 출처: `GDD §2-4` · `⚠ 미결 → OQ-004`
- **`HLT-23` 의식(consciousness)** — 머리(뇌)는 의식에 연동되어 전반 효율을 떨어뜨린다.
  - 출처: `GDD §2-4` · `⚠ 미결 → OQ-005`
- **`HLT-24` 피격 분배 (노출 / 엄폐)** — 피격 시 부위 배정 비율: 눈 5%/1%, 머리 10%/4%, 몸통 45%/55%, 팔 20%/30%, 다리 20%/10%. 유효 엄폐(엄폐율 > 0%) 중에는 엄폐 열을 쓴다.
  - 출처: `GDD §2-4` 표, `§4-1` (엄폐 억까 완화) · `⚠ 미결 → OQ-006` (소유 도메인, 추첨 vs 기대값)
- **`HLT-26` 비인간 기계 예외** — 정화 기계는 5부위·출혈·통증·온도 질환·무드를 적용하지 않고, 단일 내구도 + 기능 손상 2단계(내구도 50% 이하 이동 속도 −20%, 25% 이하 명중 −20%)로 처리한다.
  - 출처: `GDD §2-4` · `⚠ 미결 → OQ-007`
- **`HLT-27` 부위 HP 회복·치료** — GDD는 의학 스킬이 "부위 HP·온도 질환 회복 속도"를 올리고, 치료 3단계(맨손→약초→의약품), 특식 회복 +25%를 언급하지만 부위 HP 회복 규칙 자체가 없다. 현 코드에서 부위 HP는 회복되지 않는다.
  - 출처: `GDD §2-1`, `§3-1`, `§3-4` · `⚠ 미결 → OQ-313`

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 | 비고 |
|---|---|---|---|
| `applyDamage` | 4 (사격/피해) | 피격 1회마다 | 피해량은 `CMB`가 계산한 최종 피해 |
| `advanceHealth` | 4 (출혈 적용) | 매 틱, `h = 1/375` 게임시간 | `ARCH-04`·`ARCH-06`이 출혈을 4단계 매 틱 처리로 규정. 호출은 통합 계층(`src/sim/world` 등) 소관 |
| `tendWounds` | 4 (작업 진척) | 지혈 작업이 끝난 틱 | 지혈 작업 자체는 `AI` |
| `evaluateHealth` | 5 (건강 평가) | 매 틱 | 결과를 `AI`(작업 해제·예약 해제 `ARCH-08`)·`MOOD`·`CMB`가 읽는다 |

### 4-3. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 사망 원인 + 행동불능 원인 | 사망만 보고. `incapacitated = false`, 행동불능 원인 `[]` | `HLT-18` |
| 사망 원인 여러 개 | 전부 보고, 순서 `head → torso → bloodLoss → hypothermia → heatstroke` | `HLT-17` |
| 행동불능 원인 여러 개 | 전부 보고, 순서 `legDestroyed → bloodLoss → painShock` | `HLT-18` |
| 광전사 억제 + 다리 파괴/출혈 70% | `painShock`만 빠지고 나머지 원인 유지 | `HLT-19` |
| 광전사: 사냥 중 + 전투 종료 유예 시간 안 | 억제하지 않음 (사냥 우선) | `HLT-19` |
| 광전사: `activity = combat` + `hoursSinceCombatEnded` 값 있음 | 경과 시간 무시, 억제 | `HLT-19`, 계약 |
| 같은 틱의 피격과 지혈 작업 완료 | 4단계 순서상 피해(사격) → 지혈(작업 진척) → 그 틱 종료 시 **지혈됨** | `ARCH-06` 4단계 순서 |
| 같은 틱의 피격과 출혈 누적 | 그 틱 출혈이 피격 전 HP 기준인지 후 기준인지 GDD·`ARCH-06` 모두 명시 없음 | `⚠ 미결 → OQ-312` |

## 5. 수식

```
유효 피해      = 피해 × (tough ? 1 − traits.tough.damageReduction : 1)                    (HP)
부위 HP'       = max(0, 부위 HP − 유효 피해)                                               (HP)
손실 HP(p)     = parts[p].maxHp − partHp[p]                                               (HP)

통증           = Σ_p 손실 HP(p) × parts[p].painPerLostHp                                  (통증 점수)
통증 단계      = 통증 ≥ extreme ? extreme : 통증 ≥ moderate ? moderate : 통증 ≥ minor ? minor : none

출혈 속도      = bleedingTended ? 0 : Σ_p 손실 HP(p) × parts[p].bleedWeight              (혈액/게임시간)
혈액 손실'     = 출혈 속도 > 0
                 ? min(maxBloodLoss, 혈액 손실 + 출혈 속도 × h)
                 : max(0, 혈액 손실 − naturalRecoveryPerHour × (inBed ? bedRestRecoveryMultiplier : 1) × h)
                                                                                           (혈액, h = 게임시간)
행동불능(출혈) = 혈액 손실 ≥ maxBloodLoss × incapacitationRatio                           (= 1,050)
사망(출혈)     = 혈액 손실 ≥ maxBloodLoss                                                 (= 1,500)

기능(c)        = min over {p : parts[p].capacity = c} of clamp(partHp[p] / parts[p].maxHp, 0, 1)
                 (제공 부위가 없으면 1)

광전사 억제    = berserker ∧ activity ≠ hunting ∧ (activity = combat ∨ (경과 ≠ null ∧ 경과 < painShockGraceHours))
```

### 설계 검증식 (GDD 본문 수치의 출처)

GDD §2-4의 "엄폐 기준 원시 피해 약 95(eHP 95)에서 쓰러짐이 몸통 파괴보다 먼저 발생", "광전사는 몸통 파괴(원시 피해 약 218)까지 버틴다"는 **피격 분배의 기대값**으로 계산한 값이다.

```
엄폐 쓰러짐 원시 피해 = 극심 임계 / Σ_p (엄폐 분배(p) × 통증 가중(p))
엄폐 몸통 파괴 원시 피해 = 몸통 최대 HP / 엄폐 분배(몸통)
```

| 값 세트 | Σ(엄폐 분배 × 통증 가중) | 쓰러짐까지 원시 피해 | 몸통 파괴까지 원시 피해 | GDD 서술과 일치? |
|---|---|---|---|---|
| GDD v0.9 (HP 15/40/120/60/60, 가중 2.0/1.5/1.0/0.8/0.8, 극심 90) | 0.95 | 90 / 0.95 ≈ **94.7** | 120 / 0.55 ≈ **218.2** | ✅ (95, 218) |
| 현행 코드 (HP 10/25/40/30/30, 가중 1.5/1.2/1/1/1, 극심 40) | 1.013 | 40 / 1.013 ≈ **39.5** | 40 / 0.55 ≈ **72.7** | ❌ |

→ GDD의 교전 템포 서술(eHP 95, 218)은 GDD 값에서만 성립한다. `OQ-001`~`OQ-003` 판단 자료.

## 6. 수치표 (F · T · R)

| 항목 | 표기 | GDD v0.9 | 현행 코드 (`healthConfig.ts`) | 단위 | config 경로 |
|---|---|---|---|---|---|
| 부위 최대 HP (눈/머리/몸통/팔/다리) | `⚠ 미결 → OQ-001` | 15 / 40 / 120 / 60 / 60 | 10 / 25 / 40 / 30 / 30 | HP | `parts.<p>.maxHp` |
| 통증 가중 (눈/머리/몸통/팔/다리) | `⚠ 미결 → OQ-002` | 2.0 / 1.5 / 1.0 / 0.8 / 0.8 | 1.5 / 1.2 / 1 / 1 / 1 | 통증/손실 HP | `parts.<p>.painPerLostHp` |
| 통증 임계 (경미/중등도/극심) | `⚠ 미결 → OQ-003` | 25 / 50 / 90 | 5 / 20 / 40 | 통증 점수 | `pain.thresholds.*` |
| 출혈 가중 (눈/머리/몸통/팔/다리) | `[F]` | 0 / 0.5 / 3.0 / 1.0 / 2.0 | 0 / 0.5 / 3 / 1 / 2 | 혈액/(손실 HP·게임시간) | `parts.<p>.bleedWeight` |
| 최대 혈액 손실 (사망) | `[F]` | 1,500 | 1500 | 혈액 | `blood.maxBloodLoss` |
| 행동불능 혈액 비율 | `[F]` | 70% (1,050) | 0.7 | 비율 | `blood.incapacitationRatio` |
| 자연 혈액 회복량 | `[T 50 (범위 미정)]` — 코드 임시값, **GDD 값 없음** → `OQ-015` | (없음) | 50 | 혈액/게임시간 | `blood.naturalRecoveryPerHour` |
| 침대 회복 배율 | `[T 2 (범위 미정)]` — 코드 임시값, **GDD 규칙 자체 없음** → `OQ-015` | (없음) | 2 | 배율 | `blood.bedRestRecoveryMultiplier` |
| 온도 질환 치사 진행도 | `[F]` | 100% | 1 | 비율 | `temperature.lethalSeverity` |
| 강인함 피해 감소 | `[F]` | −25% | 0.25 | 비율 | `traits.tough.damageReduction` |
| 광전사 통증 쇼크 유예 | `⚠ 미결 → OQ-014` (GDD는 범위, 코드는 확정 표기) | 1~2시간 | 1.5 (config 주석·테스트가 "확정"으로 고정) | 게임시간 | `traits.berserker.painShockGraceHours` |
| 피격 분배 노출 / 엄폐 | `⚠ 미결 → OQ-006` (미구현) | 눈 5/1 · 머리 10/4 · 몸통 45/55 · 팔 20/30 · 다리 20/10 (%) | (없음) | 비율 | (없음) |
| 중등도 통증 페널티 | `⚠ 미결 → OQ-013` (미구현) | 명중 −10%, 이동 속도 −10% | (없음) | 비율 | (없음) |
| 기계 손상 단계 | `⚠ 미결 → OQ-007` (미구현) | 내구도 ≤50% 이동 −20% / ≤25% 명중 −20% | (없음) | 비율 | (없음) |

구조 값(수치 아님, `[F]`): 부위 파괴 효과(머리·몸통 사망 / 눈·팔·다리 영구 결손 / 다리 행동불능), 기능 연결(눈→시야, 팔→조작, 다리→이동). config 스펙 테스트에서 고정됨.

## 7. 난수 사용처 (`ARCH-05`)

이 도메인은 **현재 난수를 사용하지 않는다** (모든 함수 결정론적). 피격 부위 추첨(`HLT-24`)을 도입하면 `combat` 스트림을 쓰는 것이 `ARCH-05`의 원칙이나, 추첨을 할지 기대값으로 분배할지 자체가 미결이다 → `OQ-006`, `OQ-302`.

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 피해 0 또는 음수 | 상태 불변 | `HLT-03` | ✅ `clamps HP at 0 and treats zero/negative damage as a no-op` |
| 초과 피해 | HP 0에서 클램프, 남는 피해 소멸 (머리 2타 보장 미구현) | `HLT-03`, `OQ-004` | ✅ 같은 테스트 |
| 이미 HP 0인 부위에 추가 피해 | HP는 0 유지, **지혈이 풀림**(`bleedingTended = false`) | `HLT-03` 코드 동작 (해석) | ❌ 미커버 |
| 강인함 + 초과 피해 | 감소 후에도 0 클램프 | `HLT-04` | ✅ `'tough' takes 25% less damage` |
| 소수 HP | 허용 | 계약 | ✅ 통증 테스트(분할 손실)에서 간접 |
| 미지혈 + 상처 없음 | 출혈 속도 0 → 회복 진행 | `HLT-15` (해석) | ✅ `recovers naturally once tended (or nothing bleeds)...` |
| 혈액 손실 1,049.99 / 1,050 / 1,499.99 / 1,500 | 정상 / 행동불능 / 생존 / 사망 | `HLT-13` | ✅ `70% blood loss (1050) incapacitates...` |
| 통증 임계 바로 아래 / 정확히 임계 | 아래 단계 / 해당 단계 | `HLT-09` | ✅ `maps pain points to levels with inclusive thresholds` |
| 질환 진행도 0.999 / 1 | 생존 / 사망 | `HLT-16` | ✅ `hypothermia or heatstroke at 100% is death...` |
| 사망자 시간 진행, `h ≤ 0` | 불변 | `HLT-20` | ✅ `time does not advance for the dead...` |
| 광전사, 전투 종료 후 정확히 유예 시간 | 억제 해제 (`<` 미포함) | `HLT-19` | ✅ `keeps suppressing pain shock until the grace period...` |
| 광전사, 통증 0인데 전투 중 | `painShockSuppressed = true` 보고 (통증 단계와 무관) | 계약 | ❌ 미커버 (계약 주석에만 명시) |
| 눈 + 팔 동시 파괴 | 현행 코드 값: 통증 45 ≥ 극심 40 → **통증 쇼크**. GDD 값: 통증 78 < 극심 90 → 중등도 | `HLT-08`~`HLT-10`, `OQ-001`~`003` | ✅ (현행 값 기준, 테스트는 개별 파괴만 검사) |
| 매 틱 `h = 1/375` 누적 | 1/375는 2진 부동소수로 정확히 표현되지 않아 임계값(1,050·1,500) 도달 틱이 이론값과 1틱 어긋날 수 있다 | `ARCH-04` 구현 주의 | ❌ 미커버 (통합 계층 테스트 대상) |
| 입력 상태 | 절대 변경하지 않음 | `ARCH-03` | ✅ `reduces the target part HP and never mutates the input state` |

## 9. 수용 테스트 목록

파일: `src/sim/health/health.test.ts`

| 규칙 ID | 테스트 (`describe` › `it`) | 상태 |
|---|---|---|
| `HLT-04`, `05`, `06`, `11`, `13`, `16`, `19` ([F] 값) | `contract & config` › `module implements HealthApi and default config matches the confirmed spec` | ✅ (광전사 1.5 고정은 `OQ-014`) |
| `HLT-02` | `createHealthState` › `starts at full health with nothing wrong` | ✅ |
| `HLT-03` | `applyDamage` › `reduces the target part HP and never mutates the input state` | ✅ |
| `HLT-03` | `applyDamage` › `clamps HP at 0 and treats zero/negative damage as a no-op` | ✅ |
| `HLT-04` | `applyDamage` › `'tough' takes 25% less damage` | ✅ |
| `HLT-11`, `HLT-14` | `applyDamage` › `tending stops bleeding, and new damage reopens it` | ✅ |
| `HLT-05` | `body parts` › `head or torso at 0 HP is instant death; at 1 HP still alive` | ✅ |
| `HLT-06`, `HLT-07` | `body parts` › `destroyed eye/arm are permanent losses of sight/manipulation but not incapacitating by themselves` | ✅ |
| `HLT-06`, `HLT-07`, `HLT-18` | `body parts` › `destroyed leg is a permanent loss of moving and incapacitates` | ✅ |
| `HLT-11` | `bleeding` › `rate = sum(lost HP x weight[eye 0, head 0.5, arm 1, leg 2, torso 3])` | ✅ |
| `HLT-12` | `bleeding` › `untended bleeding accumulates over time and is clamped at max blood loss` | ✅ |
| `HLT-13`, `HLT-17`, `HLT-18` | `bleeding` › `70% blood loss (1050) incapacitates and 100% (1500) kills — inclusive boundaries` | ✅ |
| `HLT-15` | `bleeding` › `recovers naturally once tended (or nothing bleeds), faster in bed, never below 0` | ✅ (값은 `OQ-015`) |
| `HLT-20` | `bleeding` › `time does not advance for the dead or for non-positive hours` | ✅ |
| `HLT-09` | `pain` › `maps pain points to levels with inclusive thresholds` | ✅ (임계값은 `OQ-003`) |
| `HLT-08`, `HLT-10` | `pain` › `stacks across parts; extreme pain causes pain-shock incapacitation` | ✅ |
| `HLT-16`, `HLT-17` | `temperature illness` › `hypothermia or heatstroke at 100% is death; just below is alive` | ✅ |
| `HLT-18`, `HLT-19` | `'berserker'` › `ignores pain shock in combat but keeps capacity loss and other incapacitation; others do not` | ✅ |
| `HLT-19` | `'berserker'` › `does not apply while hunting, even inside the post-combat grace period` | ✅ |
| `HLT-19` | `'berserker'` › `keeps suppressing pain shock until the grace period after combat has fully elapsed` | ✅ |
| `HLT-21`~`HLT-27` | — | ⚠ 미결 (결정 전 테스트 작성 보류) |
| `HLT-01` 부위 HP 값, `HLT-08`·`09` 가중·임계 값 | 테스트는 config에서 값을 유도하므로 값 변경 시 깨지지 않음 | ⚠ 미결 (`OQ-001`~`003`) |

## 10. 미결 사항

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| [`OQ-001`](OPEN_QUESTIONS.md#oq-001) | 부위 기준 HP: GDD 15/40/120/60/60 vs 코드 10/25/40/30/30 | `HLT-01` |
| [`OQ-002`](OPEN_QUESTIONS.md#oq-002) | 통증 가중: GDD 2.0/1.5/1.0/0.8/0.8 vs 코드 1.5/1.2/1/1/1 | `HLT-08` |
| [`OQ-003`](OPEN_QUESTIONS.md#oq-003) | 통증 임계: GDD 25/50/90 vs 코드 5/20/40 | `HLT-09`, `HLT-10` |
| [`OQ-004`](OPEN_QUESTIONS.md#oq-004) | 머리 2타 보장 미구현 | `HLT-03`, `HLT-22` |
| [`OQ-005`](OPEN_QUESTIONS.md#oq-005) | 의식(consciousness) 능력치 미구현 | `HLT-07`, `HLT-23` |
| [`OQ-006`](OPEN_QUESTIONS.md#oq-006) | 피격 분배표 미구현 (소유 도메인·추첨 방식) | `HLT-24` |
| [`OQ-007`](OPEN_QUESTIONS.md#oq-007) | 비인간 기계 2단계 손상 미구현 | `HLT-26` |
| [`OQ-008`](OPEN_QUESTIONS.md#oq-008) | 출혈 역산 규칙 ↔ 예시 수학적 불일치 | `HLT-11`, `HLT-12` |
| [`OQ-009`](OPEN_QUESTIONS.md#oq-009) | 적 인간 5부위 vs 단일 eHP | `HLT-21` |
| [`OQ-013`](OPEN_QUESTIONS.md#oq-013) | 중등도 통증 페널티 미구현, 광전사 "통증 무시" 범위 | `HLT-19`, `HLT-25` |
| [`OQ-014`](OPEN_QUESTIONS.md#oq-014) | 광전사 유예: GDD 1~2시간 vs 코드 1.5 확정 표기 | `HLT-19` |
| [`OQ-015`](OPEN_QUESTIONS.md#oq-015) | 혈액 자연 회복량·침대 배율 GDD 근거 없음 | `HLT-15` |
| [`OQ-019`](OPEN_QUESTIONS.md#oq-019) | 열린 PR #3(v0.6 전투 SSOT JSON)과의 관계 | 수치 전반 |
| [`OQ-101`](OPEN_QUESTIONS.md#oq-101) | 온도 질환 진행 규칙 (`TMP`) | `HLT-16` |
| [`OQ-302`](OPEN_QUESTIONS.md#oq-302) | 명중·부위 판정: 시드 난수 vs 기대값 | `HLT-24` |
| [`OQ-312`](OPEN_QUESTIONS.md#oq-312) | 환자 판정·전투 활동 정의·같은 틱 피해→출혈 순서 | `HLT-19`, §4-3 |
| [`OQ-313`](OPEN_QUESTIONS.md#oq-313) | 부위 HP 회복·치료 규칙 부재 | `HLT-15`, `HLT-27` |
| [`OQ-404`](OPEN_QUESTIONS.md#oq-404) | 보철·수술 일정·비용 | `HLT-06` |
