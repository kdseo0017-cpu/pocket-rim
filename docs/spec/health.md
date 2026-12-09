# `HLT` — 건강 (부위 HP · 통증 · 출혈 · 온도 질환) 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `HLT` |
| 상태 | **✅ `PR-W3-2A` 2단계 구현 완료 (2026-12-09)** — `HLT-03`·`11`·`14`·`27`·`29`·`30` 구현(health 테스트 GREEN). 월드 연결: 부위 HP 회복은 출혈 직후 매 틱 같은 환경, 침대 칸에 누운 행동불능 정착민 `inBed = true`([`world.md`](world.md) `WLD-132`·`137`) / **확정 · v0.9 코드 동기화 완료 (2026-11-30)** + **W2-2 개정 (2026-12-03)**: 굶주림·탈진(`HLT-28`, 디렉터 W2-2 지시 `[F]`)·포만 혈액 회복 배율(`HLT-15`) 추가 — 1단계 계약·테스트, 구현은 2단계 — 남은 미구현은 `HLT-26` 기계 손상(4주차 전), 남은 미결은 타 도메인 연동(`OQ-101`, `302`, `404`) + **`PR-W3-2A` `1A` 개정 (2026-12-08)**: 피해 종류 `physical`/`burn`(`HLT-03`·`11`·`14`·`29`, `OQ-318`) · 부위 HP 회복(`HLT-27`, `OQ-313` 3주차 승격) · 출혈사 임박 판정(`HLT-30`, QoL #6 Stabilize Here) · 같은 틱 피격+출혈 순서(§4-3, `OQ-312`) — `1B` 계약·RED 테스트, 구현은 2단계 |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 2-4 (건강), 2-2 (특성: 강인함·광전사), 4-2-5 (단일 피해 공식), 1 (패배 조건) |
| 코드 | `src/sim/health/` (`types.ts` 계약, `health.ts` 구현, `health.test.ts` 44개), 설정 `src/data/healthConfig.ts` |
| 관련 미결 질문 | 결정 완료: [`OQ-001`](OPEN_QUESTIONS.md#oq-001)~[`OQ-009`](OPEN_QUESTIONS.md#oq-009), [`OQ-013`](OPEN_QUESTIONS.md#oq-013)~[`OQ-015`](OPEN_QUESTIONS.md#oq-015), [`OQ-019`](OPEN_QUESTIONS.md#oq-019) / `PR-W3-2A` 반영: [`OQ-312`](OPEN_QUESTIONS.md#oq-312), [`OQ-313`](OPEN_QUESTIONS.md#oq-313), [`OQ-318`](OPEN_QUESTIONS.md#oq-318) / 잔여: [`OQ-101`](OPEN_QUESTIONS.md#oq-101), [`OQ-302`](OPEN_QUESTIONS.md#oq-302), [`OQ-334`](OPEN_QUESTIONS.md#oq-334)(1B 초기값 후보), [`OQ-404`](OPEN_QUESTIONS.md#oq-404) |

> **동기화 완료 (2026-11-30):** 즉시 결정 항목(`OQ-001`~`OQ-006`, `OQ-009`, `OQ-013`, `OQ-014`)이 코드(`src/sim/health`, `healthConfig.ts`)와 테스트에 반영되었다. `HLT-26`(기계 손상, `OQ-007`)만 4주차 전 구현으로 남는다.

---

## 1. 범위

- **포함:** 인간(아군·적 공용) 1개체의 5부위 HP, 피해 적용(강인함·머리 2타 보장 포함), 통증 점수·단계·중등도 페널티, 출혈 속도·혈액 손실 누적·회복, 지혈 상태, 저체온증·열사병 사망 판정, 기능(시야·의식·조작·이동) 계산, 사망·행동불능(적은 행동불능 조건=즉사) 판정과 원인 보고, 광전사 통증 완전 무시, 비인간 정화 기계 2단계 누적 손상(4주차 전 구현).
- **제외 (다른 도메인 소관):**
  - 무드 영향(통증 3단계 무드, 광전사 무드 +10, 동료 사망) → `MOOD`
  - 피격 부위 추첨(`combat` 스트림), 명중, 방어구·엄폐 피해 감소 → `CMB` (피격 분배 비율 데이터는 `healthConfig`에 보관 — `OQ-006` 확정)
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
| [`ARCH-05`](../ARCHITECTURE.md) 시드 PRNG | 현재 난수 사용 없음. 피격 부위 추첨은 `CMB`가 `combat` 스트림으로 수행 (`OQ-006` 확정, `OQ-302`) |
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
| `HealthContext.faction` | `colonist` 아군 정착민 / `enemy` 적 인간 (`HLT-21`: 적은 행동불능 조건 = 즉사) | — | 입력 |
| `HealthStatus.painPenalty` | 중등도 통증 페널티 `{ accuracy, moveSpeed }` (빼는 비율, 0.1 = −10%) | 비율 | **파생** |
| `HealthEnvironment.inBed` | 침대 휴식 중 여부 (혈액 회복 가속 — `OQ-015` 확정) | 불리언 | 입력 |
| `HealthStatus` | 생존·사망 원인·행동불능 원인·통증·출혈 속도·기능·영구 결손 | §4 참조 | **파생** (저장 금지) |

## 4. 규칙

### 4-1. 규칙 목록

#### 부위와 피해

- **`HLT-01` 독립 5부위 HP 모델** — 인간 생명체(아군·적 공용)는 눈·머리·몸통·팔·다리 5부위의 잔여 HP만으로 손상·기능·통증·출혈을 판정한다. 상처 유형과 부위 계층은 없다. 팔·다리는 좌우 구분 없이 각 1부위다. 기준 HP는 `[T]` 초기값 `15 / 40 / 120 / 60 / 60`.
  - 출처: `GDD §2-4`, `OQ-001`(2026-11-30 확정) · 상태: 구현 (`parts.<p>.maxHp`)
- **`HLT-02` 초기 상태** — 모든 부위 최대 HP, 혈액 손실 0, 저체온증·열사병 0, `bleedingTended = false`.
  - 출처: `해석(PR #1)` · 상태: 구현 `createHealthState`
- **`HLT-03` 피해 적용** — 지정 부위 HP에서 피해를 뺀다. 피해 `≤ 0`이면 상태 불변. HP는 0 아래로 내려가지 않는다(초과 피해 소멸 — 단, 머리 2타 보장 `HLT-22` 예외). 유효 피해 `> 0`이면 `bleedingTended = false`(지혈이 풀린다). **`PR-W3-2A` 개정 (`OQ-318`):** `applyDamage(state, part, amount, traits, config, kind = 'physical')` — 피해 종류 `HealthDamageKind = 'physical' | 'burn'`(기본 `physical` — 기존 호출과 같은 결과). `burn`은 HP 감소(강인함 `HLT-04`·머리 2타 보장 `HLT-22` 포함)가 `physical`과 같지만 **지혈 상태를 바꾸지 않고** 줄어든 HP를 화상 손실로 기록한다(`HLT-29`).
  - 출처: `GDD §2-4`, `해석(PR #1)`, `OQ-004`(2026-11-30 확정) · 상태: 구현 `applyDamage` (머리 2타 보장 `HLT-22` 포함)
- **`HLT-04` 강인함** — `tough` 특성은 받는 모든 피해를 **25% 감소**시킨다: `유효 피해 = 피해 × (1 − 0.25)`. 머리 2타 보장(`HLT-22`)은 강인함 감소 **후** 판정한다.
  - 출처: `GDD §2-2`, `OQ-004`(2026-11-30 확정) · 상태: 구현

#### 부위 파괴와 기능

- **`HLT-05` 치명 부위** — 머리 또는 몸통 HP가 **0에 도달하면(≤ 0) 즉사**.
  - 출처: `GDD §2-4` · 상태: 구현 (`destroyedEffect: 'death'`)
- **`HLT-06` 영구 결손** — 눈·팔·다리 HP가 0에 도달하면 해당 부위는 영구 결손(눈 = 실명). **다리 HP 0은 이동 불능 → 행동불능**이다. 눈·팔 결손은 그 자체로 행동불능을 일으키지 않는다.
  - 출처: `GDD §2-4` · 상태: 구현 (`destroyedEffect: 'permanentLoss'`, `leg.incapacitatesWhenDestroyed`). 결손 복구(보철)는 미구현 → `OQ-404`
- **`HLT-07` 기능(capacity)** — 눈 → 시야(`sight`), 머리 → 의식(`consciousness`), 팔 → 조작(`manipulation`), 다리 → 이동(`moving`). 기능값 = 해당 부위 `HP / 최대 HP`를 `[0, 1]`로 클램프 (같은 기능을 여러 부위가 주면 최솟값). 기능은 특성(광전사 등)의 영향을 받지 않는다.
  - 출처: `GDD §2-4`, `해석(PR #1)`, `OQ-005`(2026-11-30 확정) · 상태: 구현 4종 (`sight`·`consciousness`·`manipulation`·`moving`) `getCapacities`
  - 기능 저하가 명중·작업 속도 등에 주는 **효과 크기**는 소비 도메인(`CMB`·`AI`) 소관 → `OQ-301`, `OQ-105`

#### 통증

- **`HLT-08` 통증 점수** — `통증 = Σ(부위 손실 HP × 부위 통증 가중)`. 모든 부위 통증이 합산(중첩)된다. 통증은 손실 HP에서만 나오며 출혈·지혈 여부와 무관하다. 가중치는 `[T]` 초기값 `2.0 / 1.5 / 1.0 / 0.8 / 0.8`.
  - 출처: `GDD §2-4`, `OQ-002`(2026-11-30 확정) · 상태: 구현 `getPainPoints`
- **`HLT-09` 통증 단계** — 통증 점수를 임계값(`25 / 50 / 90`, `[T]` 초기값)과 비교해 `none` / `minor`(경미) / `moderate`(중등도) / `extreme`(극심)으로 나눈다. 각 임계값은 **이상(≥)이면 해당 단계**.
  - 출처: `GDD §2-4`, `OQ-003`(2026-11-30 확정) · 상태: 구현 `getPainLevel`
- **`HLT-10` 통증 쇼크** — 통증 단계가 극심이면 행동불능(원인 `painShock`). 광전사 억제는 `HLT-19`.
  - 출처: `GDD §2-4` · 상태: 구현
- **`HLT-25` 중등도 통증 페널티** — 중등도 통증(≥ 50)에서 명중·이동 속도 −10% (경미는 페널티 없음). 수치는 `healthConfig`에 두고 적용은 수정자 파이프라인(`ARCH-11`)에서 수행. 광전사의 통증 무시 구간에서는 이 페널티도 무시한다(`HLT-19`).
  - 출처: `GDD §2-4`, `OQ-013`(2026-11-30 확정) · 상태: 구현 (`HealthStatus.painPenalty` 보고 — 통증 ≥ 중등도 임계(극심 포함)이면 `pain.moderatePenalty`, 실제 차감은 소비 도메인 수정자 파이프라인)

#### 출혈과 혈액

- **`HLT-11` 출혈 속도** — 지혈 전: `출혈 속도 = Σ(부위 출혈 손실 HP × 부위 출혈 가중)` (혈액/게임시간), `출혈 손실 HP = max(0, 손실 HP − 화상 손실 HP)`(`HLT-29` — 화상만 입은 부위는 출혈 0, `PR-W3-2A`). 지혈 후(`bleedingTended`): 0. 별도 전역 배율 없이 예시 기준(몸통 50 손실 → 150/게임시간, 쓰러짐 후 골든타임 112.5실시간초(1×) ≥ 1:1 TTK×3)을 공식 기준으로 확정한다.
  - 출처: `GDD §2-4`, `OQ-008`(2026-11-30 확정) · 상태: 구현 `getBleedRatePerHour`
- **`HLT-12` 출혈 누적** — 시간 `h`게임시간 진행 시 출혈 속도 `> 0`이면 `혈액 손실 += 출혈 속도 × h`, 최대 혈액 손실에서 클램프.
  - 출처: `GDD §2-4` · 상태: 구현 `advanceHealth`
- **`HLT-13` 혈액 임계** — 혈액 손실이 최대치의 **70%(1,050) 이상이면 행동불능**(원인 `bloodLoss`), **100%(1,500) 이상이면 사망**(원인 `bloodLoss`).
  - 출처: `GDD §2-4` · 상태: 구현
- **`HLT-14` 지혈** — 지혈하면 `bleedingTended = true`, 출혈 속도 0. 이후 유효 **물리** 피해가 들어오면 다시 출혈한다(`HLT-03`). 화상 피해는 지혈을 풀지 않는다(`PR-W3-2A`, `OQ-318`).
  - 출처: `GDD §2-4`, `해석(PR #1)` · 상태: 구현 `tendWounds`. 지혈에 걸리는 시간·지혈팩(1.5실시간초(1×))은 `AI`·`CMB` 소관
- **`HLT-15` 혈액 자연 회복** — 출혈 속도가 0이면(지혈됨 또는 상처 없음) `혈액 손실 −= 자연 회복량 × (침대면 침대 배율) × h`, 0에서 클램프. `[T 50 (범위 미정)]`, 침대 `[T 2 (범위 미정)]` 유지. **W2-2:** 환경 `recoveryMultiplier`(없으면 1)를 곱한다 — 포만(well-fed) 버프 `[F ×1.25]`(`NDS-30`, 월드가 `getNeedsEffects().bloodRecoveryMultiplier`를 넘김). 침대 배율과 곱으로 쌓인다. 월드는 침대에서 자는 동안 `inBed = true`(`WLD-107`).
  - 출처: `GDD §2-4`, `해석(PR #1)`, `OQ-015`(2026-11-30 확정) · 상태: 구현
  - 특식 정책의 "부상(HP·혈액) 회복 속도 +25%"(GDD §3-4): **혈액 회복은 W2-2에서 포만 버프로 반영**(`recoveryMultiplier`, 디렉터 W2-2 지시). 부위 HP 회복은 규칙 자체가 없어 여전히 `OQ-313`

#### 온도 질환

- **`HLT-16` 온도 질환 사망** — 저체온증 또는 열사병 진행도가 **100% 이상이면 사망**. 진행도의 누적·회복 규칙은 `TMP` 소관이다.
  - 출처: `GDD §2-4` · 상태: 구현 (판정만). 진행 규칙 공백 → `OQ-101`

#### 판정·보고

- **`HLT-17` 사망 판정** — 사망 원인: 머리 파괴 · 몸통 파괴 · 출혈 100% · 저체온증 100% · 열사병 100% 중 하나 이상. 성립하는 원인을 **모두** 아래 고정 순서로 보고한다: `headDestroyed → torsoDestroyed → bloodLoss → hypothermia → heatstroke`. **W2-2:** 영양실조 `≥ needs.starvationLethal [F 1]`이면 사망 원인 `starvation`(열사병 다음 순서, `HLT-28`).
  - 출처: `GDD §2-4`, `해석(PR #1)` · 상태: 구현
- **`HLT-18` 행동불능 판정** — 살아 있고 다음 중 하나 이상이면 행동불능: 다리 파괴 · 혈액 손실 70% 이상 · 통증 쇼크(억제되지 않은 극심 통증). 원인 보고 순서: `legDestroyed → bloodLoss → painShock`. **사망하면 행동불능은 항상 `false`, 원인 목록은 비어 있다.** **W2-2:** 영양실조 `≥ starvationIncapacitation [F 0.85]` → `starvation`, 탈진 `≥ exhaustionIncapacitation [F 1]` → `exhaustion`(통증 쇼크 다음 순서로 덧붙임, `HLT-28`).
  - 출처: `GDD §2-4`, `해석(PR #1)` · 상태: 구현
- **`HLT-19` 광전사 통증 완전 무시** — `berserker` 특성은 **전투 중**과 **전투 종료 후 유예 시간(`[T 1.5 (1~2)]` 게임시간) 미만(<)** 동안 **통증 쇼크(극심)뿐 아니라 중등도 통증 −10% 페널티까지 통증을 완전히 무시**한다. **사냥 중에는 유예 시간 안이어도 적용하지 않는다.** 통증 단계(`painLevel`)는 그대로 보고하고, 부위 손상에 의한 기능 저하(`capacities`)와 다른 행동불능 원인(다리 파괴·출혈)은 그대로 유지한다.
  - 출처: `GDD §2-2`, `§2-4`, `OQ-013`·`OQ-014`(2026-11-30 확정) · 상태: 구현 (`painShockSuppressed` = 통증 완전 무시: 통증 쇼크 + 중등도 페널티 모두 무시)
- **`HLT-20` 시간 진행 범위** — 사망 상태이거나 `h ≤ 0`이면 상태 불변. 시간 진행은 혈액 손실만 바꾸며 부위 HP와 질환 진행도는 바꾸지 않는다. **W2-2:** 욕구 진행도(`malnutrition`·`exhaustion`)도 시간 진행으로 바뀌지 않는다(누적·회복은 `NDS-40`~`43`, 월드가 기록).
  - 출처: `해석(PR #1)` · 상태: 구현 `advanceHealth`

#### 확장 규칙 (v0.9 동기화 완료) 및 잔여 미결

- **`HLT-21` 아군 행동불능 / 적 인간 5부위 즉사 · 배율 · 부랑 퇴각** — 적 인간도 아군과 동일한 5부위 모델을 사용한다. 단, 행동불능은 아군 정착민 전용이며 **적 인간은 행동불능 조건 또는 사망 조건 도달 시 즉시 사망**한다. 일반 적 인간 3종(약탈 소총수·원거리 사수·돌격병)은 아군과 동일한 5부위 HP를 쓰고, **중장 약탈자는 부위 HP와 통증 임계에 체력 배율 `[T 2.5]`**를 적용한다. **부랑 변형 퇴각**은 쓰러짐 임계치(통증 극심 또는 혈액 70%)의 **60% 도달 시(잔여 여유 40% 이하)** 발동한다.
  - 출처: `GDD §2-4`, `§4-2-2`, `OQ-009`(2026-11-30 확정) · 상태: 구현 (`HealthContext.faction` = `colonist`/`enemy`, `scaleHealthConfig`, `shouldVagrantRetreat`)
- **`HLT-22` 머리 2타 보장** — 머리가 최대 HP인 상태에서 1회 유효 피해(강인함 감소 후)가 머리를 0 이하로 만들면 **머리는 1 HP에서 멈추고, 초과분 `유효 피해 − (머리 최대 HP − 1)`을 몸통에 적용**한다. 화기 종류 무관, 5부위 모델을 쓰는 모든 개체에 적용한다.
  - 출처: `GDD §2-4`, `OQ-004`(2026-11-30 확정) · 상태: 구현 `applyDamage`
- **`HLT-23` 의식(consciousness)** — `CapacityId`에 `consciousness`를 추가하고 머리 `HP / 최대 HP`로 계산한다(`HLT-07`). 출혈·통증에 의한 추가 감소는 두지 않는다.
  - 출처: `GDD §2-4`, `OQ-005`(2026-11-30 확정) · 상태: 구현 `getCapacities`
- **`HLT-24` 피격 분배 (노출 / 엄폐)** — 피격 시 부위 배정 비율: 눈 5%/1%, 머리 10%/4%, 몸통 45%/55%, 팔 20%/30%, 다리 20%/10%. 비율 데이터는 `healthConfig`에 보관하고, 실제 추첨은 `CMB`가 `combat` 스트림으로 수행한다. 유효 엄폐율 > 0이면 엄폐 열(초근접 1~2타일은 노출 열), 이미 파괴된 부위가 뽑혀도 재추첨하지 않는다.
  - 출처: `GDD §2-4`, `§4-1`, `OQ-006`(2026-11-30 확정) · 상태: 데이터 구현 (`parts.<p>.hitWeight.exposed/covered`, 0~1 분수, 열 합 1). 추첨 롤 vs 기대값은 `OQ-302`
- **`HLT-26` 비인간 기계 2단계 누적 손상** — 정화 기계는 5부위·출혈·통증·온도 질환·무드 없이 별도 최소 계약(단일 내구도)으로 처리한다. 내구도 ≤ 50% 이동 속도 −20%, ≤ 25% 이동 속도 −20% + 명중 −20%(단계 누적), 내구도 ≤ 0 파괴. 수치는 `healthConfig.machine`.
  - 출처: `GDD §2-4`, `OQ-007`(2026-11-30 확정) · 상태: **확정 (4주차 전 구현)**
- **`HLT-27` 부위 HP 회복 (3주차 승격, `PR-W3-2A`)** — `recoverPartHp(state, hours, env, config)`(별도 함수 — `advanceHealth`는 바꾸지 않는다). 조건: 살아 있음(`evaluateHealth`의 사망 아님) · `hours > 0` · 출혈 속도(`HLT-11`) `= 0`(지혈됨, 또는 출혈하지 않는 상처뿐). 조건이 맞으면 `0 < HP < 최대 HP`인 부위마다
  `HP = min(최대 HP, HP + 최대 HP × recovery.partHpRatioPerHour × (inBed ? recovery.bedRestMultiplier : 1) × (env.recoveryMultiplier ?? 1) × hours)`.
  **HP 0 부위(파괴·영구 결손 `HLT-05`·`06`)는 회복하지 않는다.** 회복한 만큼 화상 손실(`HLT-29`)은 `min(화상 손실, 새 손실 HP)`로 줄인다(일반 손실부터 아문다 — 지혈된 상태에서만 회복하므로 출혈 재개 없음). 결과는 경계 스냅(`boundarySnapEpsilon`)으로 최대 HP에 붙인다. 배율: 기본 `[T 0.02 (범위 미정)]`/게임시간(최대 HP 대비, 50게임시간에 완치), 침대 `[T 2 (범위 미정)]` — 혈액 회복(`HLT-15`)과 같은 축. 포만 버프(`recoveryMultiplier`)가 곱으로 쌓인다(GDD §3-4 "부상(HP·혈액) 회복 +25%"). 의학 스킬·치료 3단계(맨손→약초→의약품)는 4주차(약품 아이템) — 3주차는 지혈(`HLT-14`)만 의료 행위다. 월드는 매 틱 `h = 1/375`로 호출한다(`WLD-60`·`WLD-137`).
  - 출처: `GDD §2-1`, `§3-1`, `§3-4`, `OQ-313`(2026-12-06 — 3주차 승격 · 지혈 상태에서만 · 영구 결손 제외 · 회복량 `[T ?]`), `해석(PR-W3-2A 1A)`(최대 HP 비례 공식 · 초기값 0.02/2 · 화상 손실 차감 순서 · 별도 함수), **디렉터 2026-12-09 `/grill-me`**(3주차 임시 회복 속도 하향 `0.02 → 0.015` · 침대 ×2 유지 = 3%/h) · ✅ 구현 (`PR-W3-2A` 2단계)

#### 욕구 연동 (W2-2)

- **`HLT-28` 굶주림 · 탈진** — 건강 상태에 욕구 진행도 2개를 둔다: `malnutrition`(영양실조)·`exhaustion`(탈진), 각 `0..1`, 생성 시 0. 누적·회복은 욕구 도메인(`NDS-40`~`43`)이 계산하고 월드가 매 틱 기록한다(`WLD-111`) — 건강은 **판정만** 한다(도메인 분리). 판정(경계 포함): 영양실조 `≥ 0.85` → 행동불능 `starvation`, `≥ 1` → 사망 `starvation` / 탈진 `≥ 1` → 행동불능 `exhaustion`(**정착민은 탈진으로 죽지 않는다**). 원인 보고 순서: 사망 = `HLT-17` 순서 뒤에 `starvation`, 행동불능 = `legDestroyed · bloodLoss · painShock · starvation · exhaustion`. 적(`HLT-21`)은 행동불능 조건이 곧 사망이므로 `starvation`·`exhaustion`이 사망 원인 목록에 같은 순서로 덧붙는다. 월드 이벤트 원인 키: 굶주림 쓰러짐·사망 = `food`, 탈진 쓰러짐 = `injury`(`WLD-13`).
  - 출처: 디렉터 W2-2 지시(영양실조 85% 쓰러짐·100% 사망, 탈진 12h → 행동불능), `해석(W2-2)`(원인 순서·적 규칙 확장·원인 키) · 상태: 구현 (`evaluateHealth`, `createHealthState`)

#### 피해 종류 · 응급 (`PR-W3-2A`)

- **`HLT-29` 피해 종류와 화상 손실** — `HealthDamageKind`(`'physical' | 'burn'`)는 건강 계약(`src/sim/health/types.ts`)이 소유하고 `CMB`가 재수출한다(`ARCH-01` — 하위 도메인이 상위를 import하지 않음). 건강 상태는 희소 선택 필드 `burnLoss?: Partial<Record<BodyPartId, number>>`(부위별 화상으로 잃은 HP 누적)를 갖는다. `createHealthState`는 이 필드를 **넣지 않는다**(기존 상태 비교 보존 · 세이브 v10 이관 시 기본값 = 없음). `burn` 피해의 **실제 HP 감소분**(0 클램프 · 머리 2타 보장의 몸통 전이분은 몸통 화상으로)만 누적한다. 화상 손실은 그 부위 손실 HP를 넘지 않는다. 통증(`HLT-08`)은 피해 종류와 무관하게 전체 손실 HP 기준이다. 3주차 `burn` 발생원은 소이 효과가 없으므로 **테스트·후속 무기용 계약**이다(`CMB` 3주차 사격은 전부 `physical`).
  - 출처: `OQ-318`(2026-12-06 — `burn`은 출혈 0 · 지혈 유지), `해석(PR-W3-2A 1A)`(희소 필드 · 실제 감소분 누적 · 통증 전체 손실 기준) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`HLT-30` 출혈사 임박 판정 (QoL #6 Stabilize Here)** — `getHoursUntilBleedOut(state, config)` = 출혈 속도(`HLT-11`) `> 0`이면 `(blood.maxBloodLoss − bloodLoss) / 출혈 속도`(게임시간), 아니면 `null`. `isBleedOutImminent(state, config)` = 그 값이 `null`이 아니고 `≤ stabilize.imminentBleedOutHours [T 4 (범위 미정)]`. 혈액 자연 회복(`HLT-15`)은 출혈 중에는 0이므로 고려하지 않는다. 월드(`WLD-137`)는 의료 담당자가 임박 환자를 **병상 이송 전에 현장에서 먼저 지혈**하도록 우선순위를 준다 — 판정만 건강, 작업 순서는 월드.
  - 출처: 디렉터 `PR-W3-2A` 지시(QoL #6 — 치명 출혈 임박 아군을 의료 담당자가 병상 이송 전 현장 응급 지혈), `해석(PR-W3-2A 1A)`(임박 = 남은 출혈사 시간 임계 · `[T 4]` — 몸통 50 손실 150/h 기준 10게임시간, 몸통 120 손실 360/h 기준 약 4.2게임시간) · ✅ 구현 (`PR-W3-2A` 2단계)

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 | 비고 |
|---|---|---|---|
| `applyDamage` | 4 (사격/피해) | 피격 1회마다 | 피해량은 `CMB`가 계산한 최종 피해 |
| `advanceHealth` | 4 (출혈 적용) | 매 틱, `h = 1/375` 게임시간 | `ARCH-04`·`ARCH-06`이 출혈을 4단계 매 틱 처리로 규정. 호출은 통합 계층(`src/sim/world` 등) 소관 |
| `recoverPartHp` (`HLT-27`) | 4 (출혈 적용 직후) | 매 틱, `h = 1/375` 게임시간 | `PR-W3-2A` — `advanceHealth` 다음, 같은 환경(`inBed`·`recoveryMultiplier`) |
| `isBleedOutImminent` (`HLT-30`) | 3 (작업 선택) | 의료 작업 후보 평가 시 | 읽기 전용 |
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
| 같은 틱의 피격과 출혈 누적 | 4단계 순서상 사격 피해 → 출혈 적용이므로 그 틱 출혈은 **피해 후 HP** 기준 | `OQ-312`(2026-12-06 결정, `PR-W3-2A` 반영) |
| 같은 틱의 화상 피해와 지혈 | 화상은 지혈을 풀지 않음 — 지혈 유지 | `HLT-14`·`29` |
| 부위 HP 회복 + 출혈 중 | 회복 없음(출혈 속도 `> 0`) | `HLT-27` |
| 적(`enemy`): 사망 원인 + 행동불능 조건 | 모두 사망 원인. 순서: `HLT-17` 원인 → 아직 없는 행동불능 조건(`legDestroyed → bloodLoss → painShock`). `incapacitated = false` | `HLT-21` |
| 광전사 통증 무시 + 중등도 이상 통증 | `painPenalty = 0`, 통증 단계는 그대로 보고 | `HLT-19`, `HLT-25` |
| 머리 최대 HP + 치명 피해 + 강인함 | 강인함 감소 후 판정 → 머리 1 HP, 초과분 몸통 전이(0 클램프) | `HLT-04`, `HLT-22` |

- **W2-4.5 ⑥ IEEE 754 경계 스냅** — 누적·감소 한 단계 뒤 값 `v`가 보호 경계 `b`와 `|v − b| ≤ ε`(`ε = boundarySnapEpsilon [F 1e-9]`, 공용 상수 `src/data/numericConfig.ts` `BOUNDARY_SNAP_EPSILON`)이면 `b`로 쓴다(잔차 `1.39e-16`·`0.9999999999999999`가 `=== 0`·`>= 1`·`>= 100`·`<= 0` 판정을 1틱·1시간 밀지 않게). ε 밖의 값은 그대로(범위 안 반올림 없음). `advanceHealth`의 `bloodLoss`(경계 0·`blood.maxBloodLoss`)는 `HealthConfig.boundarySnapEpsilon` 이내로 경계에 닿으면 경계값으로 쓴다(최대 출혈 = 사망 판정이 잔차로 밀리지 않음). 테스트: `health.test.ts` › `W2-4.5 ⑥ HLT-15 bloodLoss boundary snap (0, maxBloodLoss)`.
  - 출처: 디렉터 W2-4.5 핫픽스 지시, `해석(W2-4.5)`(ε 값의 설정 위치 = 도메인 설정마다 같은 공용 상수 사본) · 상태: 구현 (W2-4.5 2단계, `advanceHealth`)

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
머리 2타 보장  = part = head ∧ 머리 HP ≥ 머리 maxHp ∧ 유효 피해 ≥ 머리 HP
                   → 머리 HP' = 1, 몸통 HP' = max(0, 몸통 HP − (유효 피해 − (머리 maxHp − 1)))
통증 페널티    = 광전사 억제 ? 0 : 통증 ≥ moderate ? moderatePenalty : 0          (accuracy·moveSpeed 비율)
적 사망 원인   = HLT-17 원인 ++ (행동불능 조건 − 이미 있는 원인)                         (faction = enemy)
중장 배율      = parts.<p>.maxHp × k, pain.thresholds.* × k  (k = enemyScaling.heavyRaider)
부랑 퇴각      = 통증 ≥ extreme × r ∨ 혈액 손실 ≥ maxBloodLoss × incapacitationRatio × r  (r = 0.6)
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
| 구 코드 PR #1 (HP 10/25/40/30/30, 가중 1.5/1.2/1/1/1, 극심 40 — 폐기) | 1.013 | 40 / 1.013 ≈ **39.5** | 40 / 0.55 ≈ **72.7** | ❌ |

→ GDD의 교전 템포 서술(eHP 95, 218)은 GDD 값에서만 성립하므로 `OQ-001`~`OQ-003`에서 GDD 값을 채택해 코드에 반영했다.

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 확정 기준 (2026-11-30) | 코드 (`healthConfig.ts`) | 단위 | config 경로 |
|---|---|---|---|---|---|
| 부위 최대 HP (눈/머리/몸통/팔/다리) | `[T]` 초기값 (`OQ-001` 확정) | **15 / 40 / 120 / 60 / 60** | 15 / 40 / 120 / 60 / 60 | HP | `parts.<p>.maxHp` |
| 통증 가중 (눈/머리/몸통/팔/다리) | `[T]` 초기값 (`OQ-002` 확정) | **2.0 / 1.5 / 1.0 / 0.8 / 0.8** | 2.0 / 1.5 / 1.0 / 0.8 / 0.8 | 통증/손실 HP | `parts.<p>.painPerLostHp` |
| 통증 임계 (경미/중등도/극심) | `[T]` 초기값 (`OQ-003` 확정) | **25 / 50 / 90** | 25 / 50 / 90 | 통증 점수 | `pain.thresholds.*` |
| 출혈 가중 (눈/머리/몸통/팔/다리) | `[F]` (`OQ-008` 확정) | 0 / 0.5 / 3.0 / 1.0 / 2.0 | 0 / 0.5 / 3 / 1 / 2 | 혈액/(손실 HP·게임시간) | `parts.<p>.bleedWeight` |
| 최대 혈액 손실 (사망) | `[F]` | 1,500 | 1500 | 혈액 | `blood.maxBloodLoss` |
| 행동불능 혈액 비율 | `[F]` | 70% (1,050) | 0.7 | 비율 | `blood.incapacitationRatio` |
| 자연 혈액 회복량 | `[T 50 (범위 미정)]` (`OQ-015` 확정) | 50 | 50 | 혈액/게임시간 | `blood.naturalRecoveryPerHour` |
| 침대 회복 배율 | `[T 2 (범위 미정)]` (`OQ-015` 확정) | 2 | 2 | 배율 | `blood.bedRestRecoveryMultiplier` |
| 온도 질환 치사 진행도 | `[F]` | 100% | 1 | 비율 | `temperature.lethalSeverity` |
| 강인함 피해 감소 | `[F]` | −25% | 0.25 | 비율 | `traits.tough.damageReduction` |
| 광전사 통증 무시 유예 | `[T 1.5 (1~2)]` (`OQ-014` 확정) | 1.5 (1~2) | 1.5 ([T] 테스트에서 1~2 범위 검증) | 게임시간 | `traits.berserker.painShockGraceHours` |
| 피격 분배 노출 / 엄폐 | `[T]` 초기값 (`OQ-006` 확정) | 눈 5/1 · 머리 10/4 · 몸통 45/55 · 팔 20/30 · 다리 20/10 (%) | 0.05/0.01 · 0.1/0.04 · 0.45/0.55 · 0.2/0.3 · 0.2/0.1 | 비율 | `parts.<p>.hitWeight.exposed` / `.covered` |
| 중등도 통증 페널티 | `[T]` 초기값 (`OQ-013` 확정) | 명중 −10%, 이동 속도 −10% | 0.1 / 0.1 | 비율 | `pain.moderatePenalty.accuracy` / `.moveSpeed` |
| 중장 약탈자 5부위 배율 | `[T 2.5]` (`OQ-009` 확정) | HP·통증 임계 ×2.5 | 2.5 | 배율 | `enemyScaling.heavyRaider` |
| 부랑 변형 퇴각 임계 비율 | `[F]` (`OQ-009` 확정) | 쓰러짐 임계치의 60% 도달 (잔여 여유 40% 이하) | 0.6 | 비율 | `enemyRetreat.vagrancyThresholdRatio` |
| 기계 손상 단계 (누적) | `[F]` (`OQ-007` 확정) | 내구도 ≤50% 이동 −20% / ≤25% 이동 −20% + 명중 −20% | *(4주차 전 추가)* | 비율 | `machine.damageStages` |
| 굶주림 행동불능 / 사망 (W2-2) | `[F]` (디렉터 W2-2) | 영양실조 85% / 100% | 0.85 / 1 | 비율 | `needs.starvationIncapacitation` / `needs.starvationLethal` |
| 탈진 행동불능 (W2-2) | `[F]` (디렉터 W2-2) | 탈진 100% (사망 없음) | 1 | 비율 | `needs.exhaustionIncapacitation` |
| 포만 혈액 회복 배율 (W2-2) | `[F]` (디렉터 W2-2) | ×1.25 | `needsConfig.wellFed.bloodRecoveryMultiplier` | 배율 | 환경 `recoveryMultiplier` |
| 부위 HP 회복 비율 (`PR-W3-2A`) | 디렉터 3주차 임시값 (2026-12-09, 원안 `[T 0.02]`) (`OQ-313`) | 최대 HP의 1.5%/게임시간 (침대 ×2 = 3%) | 0.015 | 비율/게임시간 | `recovery.partHpRatioPerHour` |
| 부위 HP 침대 배율 (`PR-W3-2A`) | `[T 2 (범위 미정)]` (`OQ-313`) | ×2 | 2 | 배율 | `recovery.bedRestMultiplier` |
| 출혈사 임박 임계 (`PR-W3-2A`) | `[T 4 (범위 미정)]` (QoL #6) | 남은 출혈사 시간 ≤ 4게임시간 | 4 | 게임시간 | `stabilize.imminentBleedOutHours` |

구조 값(수치 아님, `[F]`): 부위 파괴 효과(머리·몸통 사망 / 눈·팔·다리 영구 결손 / 다리 행동불능), 기능 연결(눈→시야, 머리→의식, 팔→조작, 다리→이동). config 스펙 테스트에서 고정됨.

## 7. 난수 사용처 (`ARCH-05`)

이 도메인은 **난수를 사용하지 않는다** (모든 함수 결정론적). 피격 부위 추첨(`HLT-24`)은 `CMB`가 `combat` 스트림으로 수행한다(`OQ-006` 확정, 추첨 롤 vs 기대값은 `OQ-302`).

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 피해 0 또는 음수 | 상태 불변 | `HLT-03` | ✅ `clamps HP at 0 and treats zero/negative damage as a no-op` |
| 초과 피해 (머리 최대 HP 예외) | 일반 부위는 0 클램프. 머리 최대 HP 상태에서는 1 HP 멈춤 + 초과분 몸통 전이 | `HLT-03`, `HLT-22` | ✅ 기본 / ✅ `head two-hit guarantee (HLT-22)` 5종 |
| 이미 HP 0인 부위에 추가 피해 | HP는 0 유지, **지혈이 풀림**(`bleedingTended = false`) | `HLT-03` 코드 동작 (해석) | ❌ 미커버 |
| 강인함 + 초과 피해 | 감소 후에도 0 클램프 (머리 2타도 감소 후 판정) | `HLT-04`, `HLT-22` | ✅ 기본 / ✅ `is judged after 'tough' reduction` |
| 소수 HP | 허용 | 계약 | ✅ 통증 테스트(분할 손실)에서 간접 |
| 미지혈 + 상처 없음 | 출혈 속도 0 → 회복 진행 | `HLT-15` (해석) | ✅ `recovers naturally once tended (or nothing bleeds)...` |
| 혈액 손실 1,049.99 / 1,050 / 1,499.99 / 1,500 | 정상 / 행동불능 / 생존 / 사망 | `HLT-13` | ✅ `70% blood loss (1050) incapacitates...` |
| 통증 임계 바로 아래 / 정확히 임계 | 아래 단계 / 해당 단계 | `HLT-09` | ✅ `maps pain points to levels with inclusive thresholds` |
| 질환 진행도 0.999 / 1 | 생존 / 사망 | `HLT-16` | ✅ `hypothermia or heatstroke at 100% is death...` |
| 사망자 시간 진행, `h ≤ 0` | 불변 | `HLT-20` | ✅ `time does not advance for the dead...` |
| 광전사, 전투 종료 후 정확히 유예 시간 | 억제 해제 (`<` 미포함) | `HLT-19` | ✅ `keeps suppressing pain shock until the grace period...` |
| 광전사, 통증 0인데 전투 중 | `painShockSuppressed = true` 보고 (통증 단계와 무관) | 계약 | ✅ `reports pain as ignored in combat even with no pain at all` |
| 눈 + 팔 동시 파괴 | 확정 GDD 값 기준: 통증 `15×2.0 + 60×0.8 = 78` < 극심 90 → 중등도 | `HLT-08`~`HLT-10` | ✅ `GDD v0.9 regression: eye + arm destroyed together = 78 pain (moderate, no shock)` |
| 매 틱 `h = 1/375` 누적 | 1/375는 2진 부동소수로 정확히 표현되지 않아 임계값(1,050·1,500) 도달 틱이 이론값과 1틱 어긋날 수 있다 | `ARCH-04` 구현 주의 | ❌ 미커버 (통합 계층 테스트 대상) |
| 입력 상태 | 절대 변경하지 않음 | `ARCH-03` | ✅ `reduces the target part HP and never mutates the input state` |
| 적 혈액 손실 1,049.99 / 1,050 / 1,500 | 생존 / 사망(`bloodLoss`) / 사망(`bloodLoss` 1회) | `HLT-21` | ✅ `blood loss kills an enemy at the incapacitation threshold (inclusive) and is listed once` |
| 부랑 퇴각 통증 53.99 / 54, 혈액 629.99 / 630 | 유지 / 퇴각 | `HLT-21` | ✅ `retreats once pain reaches 60% ...`, `retreats once blood loss reaches 60% ...` |
| 중장 약탈자 다리 60 피해 | 일반 적은 다리 파괴 즉사, 중장은 생존 (maxHp 150) | `HLT-21` | ✅ `a heavy raider shrugs off wounds that would kill a normal raider` |

## 9. 수용 테스트 목록

파일: `src/sim/health/health.test.ts`

| 규칙 ID | 테스트 (`describe` › `it`) | 상태 |
|---|---|---|
| `HLT-04`~`07`, `11`, `13`, `16`, `21`, `23` ([F] 값) | `contract & config` › `module implements HealthApi and default config matches the confirmed [F] spec` | ✅ |
| `HLT-01`, `08`, `09`, `15`, `19`, `21`, `24`, `25` ([T] 초기값) | `contract & config` › `[T] initial values follow GDD v0.9 (tuning a value only updates this test)` | ✅ |
| `HLT-24` | `contract & config` › `hit distribution: each column (exposed / covered) sums to 100%` | ✅ |
| `HLT-08`~`10`, `HLT-25` | `contract & config` › `GDD v0.9 regression: eye + arm destroyed together = 78 pain (moderate, no shock)` | ✅ |
| `HLT-02` | `createHealthState` › `starts at full health with nothing wrong` | ✅ |
| `HLT-03` | `applyDamage` › `reduces the target part HP and never mutates the input state` | ✅ |
| `HLT-03` | `applyDamage` › `clamps HP at 0 and treats zero/negative damage as a no-op` | ✅ |
| `HLT-04` | `applyDamage` › `'tough' takes 25% less damage` | ✅ |
| `HLT-11`, `HLT-14` | `applyDamage` › `tending stops bleeding, and new damage reopens it` | ✅ |
| `HLT-22` | `head two-hit guarantee (HLT-22)` › `a lethal hit on a full-HP head stops at 1 HP and the overflow goes to the torso` | ✅ |
| `HLT-05`, `HLT-22` | `head two-hit guarantee (HLT-22)` › `the second hit kills: the guarantee only applies while the head is at full HP` | ✅ |
| `HLT-05`, `HLT-22` | `head two-hit guarantee (HLT-22)` › `overflow is clamped at 0 on the torso: a huge hit kills through the torso, head stays at 1` | ✅ |
| `HLT-04`, `HLT-22` | `head two-hit guarantee (HLT-22)` › `is judged after 'tough' reduction` | ✅ |
| `HLT-03`, `HLT-22` | `head two-hit guarantee (HLT-22)` › `a guarded hit reopens bleeding and does not mutate the input` | ✅ |
| `HLT-05` | `body parts` › `head or torso at 0 HP is instant death; at 1 HP still alive` | ✅ |
| `HLT-06`, `HLT-07` | `body parts` › `destroyed eye/arm are permanent losses of sight/manipulation but not incapacitating by themselves` | ✅ |
| `HLT-06`, `HLT-07`, `HLT-18` | `body parts` › `destroyed leg is a permanent loss of moving and incapacitates` | ✅ |
| `HLT-07`, `HLT-23` | `body parts` › `consciousness = head HP / max HP (HLT-23), unaffected by bleeding or pain` | ✅ |
| `HLT-11` | `bleeding` › `rate = sum(lost HP x weight[eye 0, head 0.5, arm 1, leg 2, torso 3])` | ✅ |
| `HLT-12` | `bleeding` › `untended bleeding accumulates over time and is clamped at max blood loss` | ✅ |
| `HLT-13`, `HLT-17`, `HLT-18` | `bleeding` › `70% blood loss (1050) incapacitates and 100% (1500) kills — inclusive boundaries` | ✅ |
| `HLT-15` | `bleeding` › `recovers naturally once tended (or nothing bleeds), faster in bed, never below 0` | ✅ |
| `HLT-20` | `bleeding` › `time does not advance for the dead or for non-positive hours` | ✅ |
| `HLT-09` | `pain` › `maps pain points to levels with inclusive thresholds` | ✅ |
| `HLT-08`, `HLT-10` | `pain` › `stacks across parts; extreme pain causes pain-shock incapacitation` | ✅ |
| `HLT-25` | `pain` › `moderate pain (>= moderate threshold) costs accuracy and move speed; minor pain costs nothing (HLT-25)` | ✅ |
| `HLT-16`, `HLT-17` | `temperature illness` › `hypothermia or heatstroke at 100% is death; just below is alive` | ✅ |
| `HLT-18`, `HLT-19` | `'berserker'` › `ignores pain shock in combat but keeps capacity loss and other incapacitation; others do not` | ✅ |
| `HLT-19`, `HLT-25` | `'berserker'` › `ignores the moderate pain penalty too while pain is ignored (HLT-19, OQ-013)` | ✅ |
| `HLT-19` | `'berserker'` › `does not apply while hunting, even inside the post-combat grace period` | ✅ |
| `HLT-19` | `'berserker'` › `keeps ignoring pain until the grace period after combat has fully elapsed` | ✅ |
| `HLT-19` | `'berserker'` › `reports pain as ignored in combat even with no pain at all` | ✅ |
| `HLT-21` | `human enemies (HLT-21)` › `an incapacitation condition kills an enemy immediately; the same state only incapacitates a colonist` | ✅ |
| `HLT-21` | `human enemies (HLT-21)` › `blood loss kills an enemy at the incapacitation threshold (inclusive) and is listed once` | ✅ |
| `HLT-19`, `HLT-21` | `human enemies (HLT-21)` › `extreme pain kills an enemy unless a berserker ignores it` | ✅ |
| `HLT-17`, `HLT-21` | `human enemies (HLT-21)` › `death causes: HLT-17 causes first, then the incapacitation conditions not already listed` | ✅ |
| `HLT-21`, `HLT-25` | `human enemies (HLT-21)` › `wounds below every incapacitation condition leave an enemy alive (same pain penalty as colonists)` | ✅ |
| `HLT-21` | `heavy raider scaling (HLT-21)` › `multiplies every part max HP and every pain threshold; everything else is unchanged` | ✅ |
| `HLT-21` | `heavy raider scaling (HLT-21)` › `does not mutate the input config; multiplier 1 is an equal copy` | ✅ |
| `HLT-21` | `heavy raider scaling (HLT-21)` › `a heavy raider shrugs off wounds that would kill a normal raider` | ✅ |
| `HLT-21` | `vagrant raider retreat (HLT-21)` › `retreats once pain reaches 60% of the extreme threshold (inclusive)` | ✅ |
| `HLT-21` | `vagrant raider retreat (HLT-21)` › `retreats once blood loss reaches 60% of the incapacitation threshold (inclusive)` | ✅ |
| `HLT-21` | `vagrant raider retreat (HLT-21)` › `either condition alone is enough; uses the thresholds of the given (scaled) config` | ✅ |
| `HLT-21` | `vagrant raider retreat (HLT-21)` › `does not mutate the input state` | ✅ |
| `HLT-28` | `HLT-28 starvation / exhaustion (W2-2)` › `[F] config: starvation incapacitates at 0.85 and kills at 1; exhaustion incapacitates at 1` | ✅ (config) |
| `HLT-28` | `HLT-28 starvation / exhaustion (W2-2)` › `createHealthState: malnutrition 0, exhaustion 0` | ✅ (1단계 계약 스텁) |
| `HLT-28` | `HLT-28 starvation / exhaustion (W2-2)` › 영양실조 행동불능 경계 · 사망 순서 · 탈진 행동불능 · 적 확장 · 시간 불변 (5건) | ✅ 커버 (W2-2) |
| `HLT-15` | `HLT-28 starvation / exhaustion (W2-2)` › `HLT-15 recoveryMultiplier scales natural blood recovery (default 1); bed multiplier stacks` | ✅ 커버 (W2-2) |
| `HLT-26` | — | ❌ 미구현 (확정됨 · 4주차 전 구현) |
| `HLT-27` | `HLT-27 part HP recovery (PR-W3-2A)` › 지혈 조건 · 0 HP 제외 · 침대·포만 배율 · 화상 손실 차감 · 불변 | ✅ GREEN (`PR-W3-2A` 2단계) |
| `HLT-03`·`11`·`14`·`29` | `HLT-29 damage kind (PR-W3-2A)` › `physical` 기본값 하위 호환 · `burn` 지혈 유지 · 출혈 0 · 통증 전체 손실 · 강인함 | ✅ GREEN (`PR-W3-2A` 2단계) |
| `HLT-30` | `HLT-30 bleed-out imminent (PR-W3-2A)` › 남은 시간 공식 · 지혈 시 `null` · 임계 경계 | ✅ GREEN (`PR-W3-2A` 2단계) |
| §6 `PR-W3-2A` `[T]` | `contract & config` › `[T] PR-W3-2A recovery / stabilize initial values` | `1B` (설정 — GREEN) |

## 10. 잔여 미결 사항 (타 도메인 연동)

> 즉시 결정 13건([`OQ-001`](OPEN_QUESTIONS.md#oq-001)~[`OQ-009`](OPEN_QUESTIONS.md#oq-009), [`OQ-013`](OPEN_QUESTIONS.md#oq-013)~[`OQ-015`](OPEN_QUESTIONS.md#oq-015), [`OQ-019`](OPEN_QUESTIONS.md#oq-019))은 2026-11-30 모두 결정 완료.

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| [`OQ-101`](OPEN_QUESTIONS.md#oq-101) | 온도 질환 진행 규칙 (`TMP`) | `HLT-16` |
| [`OQ-302`](OPEN_QUESTIONS.md#oq-302) | ✅ 스톱 게이트 결정(2026-12-06) · 명세 반영 대기 — 사격 1발마다 시드 추첨(부위 추첨은 순수 추첨) + 플레이어 측 명중 PRD([`assist.md`](assist.md) `AST-20`~`23`) | `HLT-24` |
| [`OQ-312`](OPEN_QUESTIONS.md#oq-312) | ✅ 스톱 게이트 결정(2026-12-06) · **§4-3 반영 (`PR-W3-2A`)** — 환자 = 행동불능 · `combat` = 징집 상태(전투 종료 = 징집 해제) · 같은 틱 출혈은 **피해 후 HP**로 계산 | `HLT-19`, §4-3 |
| [`OQ-313`](OPEN_QUESTIONS.md#oq-313) | ✅ 스톱 게이트 결정(2026-12-06) · **`HLT-27` 반영 (`PR-W3-2A`)** — 부위 HP 회복을 **3주차로 승격**(기준안: 지혈 상태에서만 · 영구 결손 제외 · 회복량 `[T ?]`) | `HLT-15`, `HLT-27` |
| [`OQ-318`](OPEN_QUESTIONS.md#oq-318) | ✅ 스톱 게이트 결정(2026-12-06) · **`HLT-03`·`11`·`14`·`29` 반영 (`PR-W3-2A`)** — `applyDamage(..., kind)` 피해 종류 추가 — `burn`은 출혈 0 · 지혈 유지 | `HLT-03`, `HLT-11`, `HLT-14` |
| [`OQ-322`](OPEN_QUESTIONS.md#oq-322) | ✅ 스톱 게이트 결정(2026-12-06) · 명세 반영 대기 — 중장 혈액 축 — `scaleHealthConfig`가 `maxBloodLoss`도 ×k | `HLT-13`, `HLT-21` |
| [`OQ-404`](OPEN_QUESTIONS.md#oq-404) | 보철·수술 일정·비용 | `HLT-06` |
| [`OQ-334`](OPEN_QUESTIONS.md#oq-334) (신규) | `PR-W3-2A` 1B 초기값 후보 — 부위 HP 회복 비율·침대 배율·출혈사 임박 임계 | `HLT-27`, `HLT-30` |
