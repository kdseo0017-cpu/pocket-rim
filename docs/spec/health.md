# `HLT` — 건강 (단일 HP · 출혈 DoT · 중상 6종 · 행동불능) 구현 명세

> **개편 R2** 전력·공조·노출·날씨·조명·기능실 및 연동 규칙은 [실시간 명세](realtime.md)가 우선한다.

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `HLT` |
| 상태 | **개편 R1 `1A` 명세 (2026-12-16)** — 5부위 HP 모델(`HLT-01`~`30`)을 **단일 HP 모델(`HLT-40`~`53`)**로 통째로 교체한다. 지운 규칙은 §4-9에 취소선으로 남긴다. `1B` 계약·설정·RED 테스트 → 2단계 구현 순서. `HLT-26`(기계 손상, 2막)만 그대로 남는다 |
| SSOT | [`docs/pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) **글로벌 대원칙 5 · Q3-3 · Q5**(5-1 · 5-2 · 5-4) — 이 명세는 SSOT 문장을 `규칙 ID + 1~2줄 + 원문 위치`로 옮기고, SSOT에 없는 세부만 `해석(R1)`으로 적는다 |
| DAG | [`docs/pocket_rim_v2_architecture_blueprint.md`](../pocket_rim_v2_architecture_blueprint.md) §3-1 `healthById` · §4-3 `PR-R1` 불변식 ①~④ |
| 코드 | `src/sim/health/` (`types.ts` 계약, `health.ts` 구현, `health.test.ts`), 설정 `src/data/healthConfig.ts` |
| 이번에 하지 않는 것 | `[엄폐]`·`[지혈]` 자가 지혈(`R6`) · `medicalBed`(+5 · +8/h)·간호 급식 `feed`·의료 5계층·요양(`R4`) · 사기 5단계 수치 정렬(`R4`) · 기후 노출 게이지와 심부 화상 노출 ×2(`R2`) · 뇌진탕 사기 −10·수면 소진 +40%, 심부 화상 사기 −6(`R4` — 사기·욕구 개편과 함께) |

---

## 1. 범위

- **포함:** 생명체(정착민·적 인간) 1개체의 단일 HP, 피해 적용(물리 / 열), 출혈 속도 누적과 출혈 DoT, 지혈, HP 회복(출혈 0일 때만), 아군 전용 중상 태그 1개(추첨·완치·효과 크기), 통증 단계(사기 연동용 보고만), 정착민 행동불능 진입·기상 판정(래치), 적 인간 즉사 판정, 광전사·강인함 특성, 중장·부랑 적 규칙.
- **제외 (다른 도메인 소관):**
  - 피해량 계산(명중·방어구 합산·엄폐) → `CMB-20`·`21`. 건강은 최종 피해와 **중상 추첨값**(`injuryRoll`, `combat` 스트림에서 `CMB`가 뽑아 넘김)만 받는다.
  - 통증 단계·중상이 사기에 주는 값 → `MOOD`(`R4`에서 SSOT Q4 수치로 정렬). 지금 무드의 통증 기억(`MOOD-14`)은 새 통증 단계(`HLT-46`)를 그대로 읽는다.
  - 중상 효과를 실제 속도·명중·사격 주기에 곱하는 일 → `WLD-30`·`46`(이동·작업), `CMB-13`·`18`(명중·사격 주기). 건강은 효과 크기만 보고한다(`ARCH-11`).
  - 저체온증·열사병·영양실조·탈진 **진행도 누적** → `TMP-30`·`NDS-40`~`43`. 건강은 진행도를 읽어 행동불능만 판정한다.
  - 지혈·이송을 **누가 언제** 하는가 → `WLD-173`(의료 담당 `doctor`, 옛 `WLD-137` 개정). 생명 상태 연동 → `WLD-170`, 전원 행동불능 패배 → `WLD-171`.
- **경계 입력:** `HealthHit`(최종 피해량·피해 종류·슬롯 방어도·중상 추첨값), 특성, `HealthContext`(진영·활동·전투 종료 뒤 경과·이전 행동불능 여부), `HealthEnvironment`(진영·휴식 형태), 지혈한 의료 담당의 `medicine` 레벨.
- **경계 출력:** 새 `HealthState`, `HealthStatus` 파생 스냅샷(생존·행동불능·원인·통증·출혈 속도·중상·중상 효과), 다운 회복 진행도.

## 2. 적용 아키텍처 패턴

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/health/*`는 `./types` 외 import 없음(난수 모듈도 쓰지 않는다 — 추첨값은 인자). DOM·타이머 없음 |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | `HealthState`는 DAG §3-1 `healthById` 6필드 + 과도기 2필드(`hypothermia`·`heatstroke`, `R2` 삭제) + `medicineBonus`(해석) |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 모든 함수는 새 객체 반환, 모든 수치는 `HealthConfig` 인자 |
| [`ARCH-04`](../ARCHITECTURE.md) 10 TPS | 출혈·회복 단위는 **HP/게임시간**, 1게임시간 = 375틱, 월드는 매 틱 `h = 1/375` |
| [`ARCH-05`](../ARCHITECTURE.md) 시드 PRNG | 건강은 난수를 직접 뽑지 않는다. 중상 추첨값 `injuryRoll ∈ [0, 1)`은 `CMB`가 명중 1발마다 `combat` 스트림 `nextFloat` 1회로 뽑는다(옛 부위 추첨 1회 자리 — 발당 난수 소비 수 불변, `CMB-17`) |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | 4단계(피해·지혈·출혈·회복) → 5단계(행동불능 래치·적 사망·패배) — §4-10 |
| [`ARCH-11`](../ARCHITECTURE.md) 파생 스냅샷 | `HealthStatus`·중상 효과·통증 단계·회복 진행도는 저장하지 않는다 |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | `HealthState`는 숫자·문자열·`null`만 |

## 3. 최소 상태 계약

> 정식 정의: `src/sim/health/types.ts`. 아래는 게임 의미와 단위 요약이다.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `HealthState.hp` | 단일 HP. 정착민 `≤ 0` = 다운 조건, 적 `≤ 0` = 사망 | `[minHp, maxHp]` 정착민 `[−100, 100]`, 적 `[0, maxHp]` | 저장 |
| `HealthState.bleedRatePerHour` | 출혈 속도. `> 0`이면 매시 그만큼 HP가 빠지고 회복이 멈춘다 | HP/게임시간, `[0, 60]` | 저장 |
| `HealthState.severeInjury` | 중상 태그(정착민만, 최대 1개) `leg`·`arm`·`rib`·`vision`·`concussion`·`deepBurn` 또는 `null` | — | 저장 |
| `HealthState.malnutrition` / `exhaustion` | 영양실조 / 탈진 진행도(`NDS-40`~`43`이 갱신) | `0..1` | 저장 |
| `HealthState.hypothermia` / `heatstroke` | 저체온증 / 열사병 진행도(`TMP-30`이 갱신) — **과도기, `R2`에서 `climateExposure`로 대체·삭제** | `0..1` | 저장 |
| `HealthState.climateExposure` | 단일 기후 노출 게이지(SSOT Q1-3). **R1은 슬롯만**(생성 0, 읽는 규칙 없음 — `R2`) | `0..1` | 저장 |
| `HealthState.medicineBonus` | 마지막 지혈한 의료 담당의 치료 보너스 비율(`HLT-44`) | `0..` (Lv12 = 0.36) | 저장 |
| `HealthHit` | 피해 1회: `amount`(최종 피해 ≥ 0) · `kind`(`physical`/`thermal`) · `armor`(`{ body, helmet }` 슬롯별 물리 방어도) · `injuryRoll ∈ [0, 1)` | — | 입력 |
| `HealthContext` | `faction`(`colonist`/`enemy`) · `activity`(`combat`/`other`) · `hoursSinceCombatEnded`(`null` = 최근 전투 없음) · `downed`(호출자가 아는 이전 행동불능 — 월드 `lifeById === 'incapacitated'`) | — | 입력 |
| `HealthEnvironment` | `faction` · `rest`(`none`/`awake`/`floor`/`bed`) | — | 입력 |
| `HealthStatus` | `alive` · `incapacitated` · `incapacitationCauses` · `painLevel` · `painSuppressed` · `bleedRatePerHour` · `severeInjury` · `injuryEffect` | §4 | **파생** |

## 4. 규칙

### 4-1. 상태와 피해

- **`HLT-40` 단일 HP 상태** — 생명체는 단일 HP `[−100, 100]` · 출혈 속도 · 중상 태그 1칸만으로 손상을 표현한다. 5부위 HP · 부위 피격 추첨 · 기능 4종 · 영구 결손/보철 · 별도 혈액 손실 게이지 · 부위별 방어구 커버는 없다(§4-9 삭제 목록).
  - 출처: SSOT Q5-1 "완전 삭제" · "단일 HP", DAG §3-1 `healthById` · 상태: `1B` 계약
- **`HLT-41` 초기 상태** — `hp = maxHp [T 100]`, 출혈 0, 중상 `null`, 진행도 5종(`malnutrition`·`exhaustion`·`hypothermia`·`heatstroke`·`climateExposure`) 0, `medicineBonus` 0.
  - 출처: `해석(R1)` · 상태: `1B`
- **`HLT-42` 피해 적용 `applyDamage(state, hit, traits, context, config)`** — `amount ≤ 0`이면 같은 객체를 돌려준다.
  1. **유효 피해** `= amount × (tough ? 1 − traits.tough.damageReduction : 1) × (1 + 늑골 피해 증가)` — 늑골 피해 증가 = 중상 효과 `damageTaken`(`HLT-51`, 광전사 전투 무시 `HLT-47` 반영).
  2. **HP** `= max(하한, hp − 유효 피해)`, 하한 = 정착민 `minHp [F −100]`, 적 `0`(적은 음수 HP 없음 — SSOT Q5-1).
  3. **물리(`physical`)**: `bleedRatePerHour = min(bleed.maxRatePerHour [F 60], 출혈 + 유효 피해 × bleed.perPhysicalDamage [F 0.6])`, 그리고 `medicineBonus = 0`(새 상처는 치료 전 — 해석). **열(`thermal`)**: 출혈·`medicineBonus` 불변.
  4. 이어서 정착민이면 중상 판정(`HLT-43`).
  - 출처: SSOT Q5-1 "출혈 DoT" · "방어구 압축", `해석(R1)`(출혈은 클램프 전 유효 피해 기준 · 새 물리 상처가 치료 보너스를 지움 · 강인함 `HLT-50`) · 상태: `1B`
- **`HLT-43` 중상 태그 (아군 전용 · 최대 1개)** — `applyDamage` 안에서만 붙는다. 조건(모두): 진영 `colonist` · 피해 전 `severeInjury = null` · **(피해 전 `hp > 경계` 그리고 피해 후 `hp ≤ 경계`) 또는 (피해 전 `hp > 0` 그리고 피해 후 `hp ≤ 0`)**, 경계 = `maxHp × severeInjury.triggerHpRatio [F 0.3]`. 출혈 DoT(`HLT-45`)·굶주림 등으로는 붙지 않고, 이미 있으면 바꾸거나 더하지 않는다.
  - **열 피해** → `deepBurn` 확정(추첨 없음).
  - **물리 피해** → `pickSevereInjury(hit.armor, hit.injuryRoll, config)`: 5종 가중치 `w = 기본 × K / (K + 슬롯 방어도)`, `K = severeInjury.armorConstant [F 25]`. 기본·슬롯: 다리 `1.0`(경감 없음) · 팔 `1.0`(경감 없음) · 늑골 `1.0`(방탄복 `body`) · 시야 `0.5`(헬멧 `helmet`) · 뇌진탕 `0.5`(헬멧). 고르기 = 순서 `leg, arm, rib, vision, concussion`에서 `t = injuryRoll × Σw`, 누적합이 처음 `t`를 넘는 항목(부동소수로 끝까지 못 넘으면 마지막) — `nextWeighted`(`WLD-02`)와 같은 방식.
  - 출처: SSOT Q5-2 "발동" · "피해 분기 & 가중치", DAG `PR-R1` 불변식 ③, `해석(R1)`("최초 돌파" = 경계를 위에서 아래로 넘는 그 피격 · 완치 뒤 다시 넘으면 다시 판정 · 추첨값은 `CMB` 주입) · 상태: `1B`
- **`HLT-44` 지혈 `tendWounds(state, medicineLevel, config)`** — `bleedRatePerHour = 0`(HP 즉시 회복 없음), `medicineBonus = medicineLevel × recovery.medicineBonusPerLevel [F 0.03]`(지혈한 의료 담당의 `medicine` 레벨). 3주차 Stabilize Here의 "출혈사 임박"은 없다 — 사망이 없으므로 의료 순서는 `WLD-173`이 "출혈 중인 다운 환자"로 정한다.
  - 출처: SSOT Q5-4 "의료 담당 `medicine` 스킬 치료 보너스 `+3%/Lv`" · "의료 우선순위 ①", `해석(R1)`(보너스를 마지막 지혈자 레벨로 저장 · 다음 물리 상처까지 유지) · 상태: `1B`

### 4-2. 시간 진행 · 회복

- **`HLT-45` 시간 진행 `advanceHealth(state, hours, env, config)`** — `hours ≤ 0`이면 같은 객체.
  - **출혈 중(`bleedRatePerHour > 0`):** `hp = max(하한, hp − 출혈 × hours)`(하한 = `HLT-42`와 같음 — 정착민은 다운 뒤에도 `−100`까지 악화). **자연 회복은 정확히 0**(DAG 불변식 ②).
  - **출혈 0이고 정착민:** `hp = min(maxHp, hp + 회복 속도 × (1 + medicineBonus) × hours)`. 회복 속도 = `env.rest`로 — `bed` = `recovery.bedPerHour [F 4]` · `floor` = `max(활동 속도, recovery.floorSleepMinPerHour [F 1])` · `awake` = 활동 속도 · `none` = 0. 활동 속도 = 중상이 있으면 0, 없으면 `recovery.awakePerHour [F 2]`.
  - **적**은 회복하지 않는다(`env.rest = 'none'` — 습격 몇 분 사이 회복 없음, 해석).
  - **완치:** 그 뒤 `severeInjury ≠ null`이고 `hp ≥ severeInjury.cureHp [F 80]`이면 `null`.
  - 경계 스냅(`boundarySnapEpsilon`): `hp`가 `minHp`·`0`·`maxHp`에 `ε` 이내면 그 값으로 쓴다(다운·만피 판정이 잔차로 1틱 밀리지 않게).
  - 진행도 5종·출혈 속도는 바꾸지 않는다(출혈은 지혈로만 0).
  - 출처: SSOT Q5-1 "지혈 전 자연 HP 회복 정지, 다운 후에도 −100까지 악화", Q5-4 "회복 속도" · "경계선(중상 완치 HP ≥ 80)", `해석(R1)`(바닥 수면 = 활동 속도와 최소 1 중 큰 값 · 다운 환자도 같은 휴식 형태 · 적 회복 없음 · `medicalBed`는 `R4`) · 상태: `1B`

### 4-3. 통증 · 특성

- **`HLT-46` 통증 단계 `getPainLevel(state, config)`** — `hp ≤ 25` → `extreme`(음수 포함) · `hp ≤ 50` → `moderate` · `hp < 75` → `minor` · 그 밖 `none`. 통증은 **사기 연동 보고만** 한다 — 명중·이동 페널티와 통증 쇼크 행동불능은 없다(`HLT-10`·`25` 삭제).
  - 출처: SSOT Q5-2 "통증 사기", Q4-2 "통증/중상" · 상태: `1B`. 무드 `MOOD-14`가 그대로 읽는다(값 −3/−6/−10 정렬은 `R4`)
- **`HLT-47` 광전사 `berserker`** — 전투 중(`activity = combat`) 또는 전투 종료 뒤 `traits.berserker.painGraceHours [T 1.5]` 미만이면 `painSuppressed = true`: 통증 사기를 무시하고(`MOOD` 소비 — `R4`), **중상 효과의 전투 항목**(`moveSpeed`·`fireRate`·`accuracy`·`damageTaken`)을 0으로 보고한다(`workSpeed`는 유지). `HP ≤ 0` 다운은 같다.
  - 출처: SSOT Q5-2 "`berserker` 특성", `해석(R1)`(유예 시간은 옛 `OQ-014` 유지 · 사냥 예외 삭제 — Q11 사냥 폐기 · 전투 항목 4종의 범위) · 상태: `1B`. 3주차까지 특성을 받는 정착민은 없다(계약만)
- **`HLT-50` 강인함 `tough` (SSOT에 없음 — 효과 이관)** — 받는 피해 `×(1 − 0.25)`를 단일 HP 유효 피해(`HLT-42`)에 그대로 옮긴다. 줄어든 유효 피해로 출혈 증가와 중상 경계 판정도 한다.
  - 출처: 옛 `HLT-04`(`GDD §2-2`), 운영 지시("지금 효과를 단일 HP에 맞게 옮기고 해석을 적는다"), `해석(R1)` · 상태: `1B`. 특성을 받는 정착민은 아직 없다

### 4-4. 행동불능 · 적

- **`HLT-48` 정착민 행동불능 (래치)** — 정착민은 **죽지 않는다**(DAG 불변식 ①). `evaluateHealth`의 `incapacitated`:
  - `context.downed = false`(이전 활동 중)이면 **다운 조건** 중 하나 이상: `hp ≤ 0`(`hpDepleted`) · `malnutrition ≥ incapacitation.starvation [F 1]`(`starvation`) · `exhaustion ≥ incapacitation.exhaustion [F 1]`(`exhaustion`) · `hypothermia ≥ incapacitation.temperature [F 1]`(`hypothermia`) · `heatstroke ≥ 같은 값`(`heatstroke`).
  - `context.downed = true`(이전 다운)이면 **기상 조건을 모두 채우지 못한 동안** 계속 행동불능: `hp ≥ incapacitation.wakeMinHp [F 30]` ∧ 출혈 0 ∧ `malnutrition < wakeMalnutritionBelow [F 0.70]` ∧ `exhaustion < wakeExhaustionBelow [F 0.50]` ∧ 저체온증·열사병 `< incapacitation.temperature`.
  - `incapacitationCauses` = 지금 성립하는 다운 조건(위 순서, 다운 중 회복 단계에선 비어 있을 수 있음). 행동불능자는 자력으로 일어나지 못하고(위 기상 조건), 의료 담당이 지혈·이송한다(`WLD-173`, 간호 급식은 `R4`).
  - 출처: SSOT 글로벌 대원칙 5, Q3-3, Q5-4 "경계선(다운 기상)", DAG 불변식 ①, `해석(R1)`(래치는 월드 `lifeById` — 건강 상태에 별도 필드 없음 · 저체온·열사병은 이번에 사망 → 행동불능만, 기상에 체온 조건을 더해 깜빡임 방지 · 탈진 1.0 다운은 옛 `HLT-28` 유지) · 상태: `1B`
- **`HLT-49` 적 인간** — 적은 행동불능 없이 `hp ≤ 0`이면 즉시 사망(`alive = false`), 음수 HP·중상 없음. **중장 약탈자**는 `scaleHealthConfig(config, enemyScaling.heavyRaider [T 2.5])` — `maxHp`만 ×k(정착민과 같은 HP 100 기준 × 2.5 = 250). **부랑 퇴각**(`shouldVagrantRetreat`) = `hp ≤ maxHp × (1 − enemyRetreat.vagrancyThresholdRatio [F 0.6])`(잃은 HP가 사망까지의 60% — 잔여 여유 40% 이하).
  - 출처: SSOT 글로벌 대원칙 5 "적군은 행동불능 없이 기존대로 사멸", Q5-1, 운영 지시("적 체력 = HP 100 기준 · 중장 배율 그대로"), `해석(R1)`(부랑 60% = 잃은 HP 비율) · 상태: `1B`

### 4-5. 중상 효과 · 진행도 · 슬롯

- **`HLT-51` 중상 효과 크기** — `evaluateHealth().injuryEffect = { moveSpeed, workSpeed, fireRate, accuracy, damageTaken }`(빼는/더하는 비율). 중상이 없으면 전부 0. 값(SSOT Q5-2 `[F]`): 다리 이속 `0.25` · 팔 작업 `0.15`·사격속도 `0.12` · 늑골 받는 피해 `+0.20`·이속 `0.10` · 시야 명중 `0.15`(`%p`) · 뇌진탕·심부 화상 R1 효과 0.
  - **R1 연결:** 이동 `WLD-30` `× (1 − moveSpeed)` · 작업 `WLD-46` `× (1 − workSpeed)` · 명중 `CMB-13` 합연산 `− accuracy`(`%p`) · 사격 주기 `CMB-18` `max(1, round(cycleTicks / (1 − fireRate)))`(SSOT Q4-1 공식) · 받는 피해 `HLT-42`.
  - **뒤 PR:** 뇌진탕 사기 −10·수면 소진 +40%, 심부 화상 사기 −6 → `R4` · 심부 화상 기후 노출 ×2 → `R2`. 이번 PR은 태그만 붙는다.
  - 출처: SSOT Q5-2, Q4-1 `cycleTicks` 공식, 운영 지시(심부 화상 = 태그만) · `해석(R1)`(사기·수면 효과를 `R4`로 미룸 · 설정 0 표기) · 상태: `1B`
- **`HLT-52` 다운 회복 진행도 `getDownRecoveryProgress(state, config)`** — `clamp((hp − minHp) / (wakeMinHp − minHp), 0, 1)`(−100 → 0%, 30 이상 → 100%). UI는 음수 HP 대신 "행동불능 · 출혈 악화 중"(출혈 > 0) 또는 "행동불능 · 회복 중 n%"를 보인다(`UX` — SSOT Q5-1).
  - 출처: SSOT Q5-1 "UI엔 음수 대신 `행동불능 · 출혈 악화 중 / 회복 진행 바`", `해석(R1)`(진행도 = HP 하한~기상 HP 선형) · 상태: `1B`
- **`HLT-53` 기후 노출 슬롯** — `climateExposure`는 생성 시 0이고 R1에서는 어떤 규칙도 읽거나 쓰지 않는다. `R2`가 Q1-3 게이지로 쓰고, 그때 `hypothermia`·`heatstroke`와 `TMP-30`을 지운다.
  - 출처: DAG `PR-R1` 힌트(`climateExposure` 선반영) · 상태: `1B`

### 4-9. 폐기 규칙 (개편 R1로 삭제, 2026-12-16)

> README 규칙대로 ID는 재사용하지 않는다. 근거 = SSOT Q5-1 "완전 삭제" · 글로벌 대원칙 5.

- ~~**`HLT-01` 독립 5부위 HP 모델**~~ — 개편 R1로 삭제 → `HLT-40`
- ~~**`HLT-02` 초기 상태(부위·혈액)**~~ — 개편 R1로 삭제 → `HLT-41`
- ~~**`HLT-03` 부위 피해 적용**~~ — 개편 R1로 삭제 → `HLT-42`
- ~~**`HLT-04` 강인함(부위 피해)**~~ — 개편 R1로 삭제 → `HLT-50`(효과 이관)
- ~~**`HLT-05` 머리·몸통 파괴 즉사**~~ — 개편 R1로 삭제(정착민 사망 없음 · 적은 `HLT-49`)
- ~~**`HLT-06` 영구 결손 · 다리 파괴 행동불능**~~ — 개편 R1로 삭제(`OQ-404` 보철 폐기)
- ~~**`HLT-07` 기능 4종(`capacities`)**~~ — 개편 R1로 삭제 → 중상 효과 `HLT-51`
- ~~**`HLT-08` 통증 점수(부위 가중 합)**~~ — 개편 R1로 삭제 → `HLT-46`
- ~~**`HLT-09` 통증 단계(점수 25/50/90)**~~ — 개편 R1로 삭제 → `HLT-46`(HP 75/50/25)
- ~~**`HLT-10` 통증 쇼크 행동불능**~~ — 개편 R1로 삭제
- ~~**`HLT-11` 부위 출혈 가중 출혈 속도**~~ — 개편 R1로 삭제 → `HLT-42` 출혈 누적
- ~~**`HLT-12` 혈액 손실 누적**~~ — 개편 R1로 삭제 → `HLT-45` 출혈 DoT
- ~~**`HLT-13` 혈액 70% 행동불능 · 100% 사망**~~ — 개편 R1로 삭제
- ~~**`HLT-14` 지혈 상태 불리언**~~ — 개편 R1로 삭제 → `HLT-44`(출혈 속도 0)
- ~~**`HLT-15` 혈액 자연 회복 · 포만 회복 배율**~~ — 개편 R1로 삭제 → `HLT-45`(포만 `NDS-30` 회복 배율은 더 읽지 않음 — 포만은 `R4`에서 삭제)
- ~~**`HLT-16` 온도 질환 사망**~~ — 개편 R1로 삭제 → `HLT-48` 행동불능
- ~~**`HLT-17` 사망 판정 · 원인 순서**~~ — 개편 R1로 삭제
- ~~**`HLT-18` 행동불능 판정(다리·혈액·통증)**~~ — 개편 R1로 삭제 → `HLT-48`
- ~~**`HLT-19` 광전사 통증 완전 무시**~~ — 개편 R1로 삭제 → `HLT-47`
- ~~**`HLT-20` 시간 진행 범위(사망자 불변)**~~ — 개편 R1로 삭제 → `HLT-45`
- ~~**`HLT-21` 적 5부위 즉사 · 배율 · 부랑 퇴각**~~ — 개편 R1로 삭제 → `HLT-49`
- ~~**`HLT-22` 머리 2타 보장**~~ — 개편 R1로 삭제(부위 없음)
- ~~**`HLT-23` 의식(consciousness)**~~ — 개편 R1로 삭제
- ~~**`HLT-24` 피격 분배(노출/엄폐 `hitWeight`)**~~ — 개편 R1로 삭제(`CMB-16` 삭제)
- ~~**`HLT-25` 중등도 통증 명중·이동 −10%**~~ — 개편 R1로 삭제(통증은 사기만)
- ~~**`HLT-27` 부위 HP 회복**~~ — 개편 R1로 삭제 → `HLT-45`
- ~~**`HLT-28` 굶주림 85% 행동불능 · 100% 사망 · 탈진 100% 행동불능**~~ — 개편 R1로 삭제 → `HLT-48`(아사 = 영양실조 1.0 행동불능, 탈진 1.0 유지)
- ~~**`HLT-29` 피해 종류 `burn` · 화상 손실**~~ — 개편 R1로 삭제 → `HLT-42`(`thermal` — 출혈 0, 심부 화상 확정)
- ~~**`HLT-30` 출혈사 임박 판정**~~ — 개편 R1로 삭제(사망 없음 → `WLD-173` 순서는 "출혈 중인 다운 환자")
- **`HLT-26` 비인간 기계 2단계 누적 손상** — 그대로 유지(2막 정화 기계, 별도 단일 내구도 계약 · 미구현).

### 4-10. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 | 비고 |
|---|---|---|---|
| `applyDamage` | 4 (사격·피해) | 피격 1회마다 | `CMB-18` 사격 사이클 · 디버그 피해 `WLD-172` |
| `tendWounds` | 4 (작업 진척) | 지혈 작업이 끝난 틱 | `WLD-173` |
| `advanceHealth` | 4 끝 (출혈·회복) | 매 틱 `h = 1/375` | 정착민·적 `WLD-170`(적 사격 단계 `WLD-132 ④`) |
| `evaluateHealth` | 3·4 (가능 여부) · 5 (래치) | 매 틱 | `context.downed = lifeById === 'incapacitated'` — 같은 틱 안의 피격도 곧바로 반영 |

### 4-11. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 같은 틱의 피격 → 출혈 진행 | 4단계 순서상 피해 뒤 출혈이므로 그 틱 출혈은 **피해 후 출혈 속도** | 옛 `OQ-312` 유지 |
| 같은 틱의 피격과 지혈 완료 | 피해(사격) → 지혈(작업 진척) 순 — 그 틱 끝에 출혈 0 | `ARCH-06` |
| 한 피격으로 30% 경계와 0을 함께 넘음 | 중상 1개만(같은 판정 1회) | `HLT-43` |
| 열 피해로 다운 | 심부 화상 확정, 출혈 불변 | `HLT-42`·`43` |
| 다운 중 HP 30 이상이지만 출혈 > 0 | 계속 행동불능(기상 조건 미달) — 출혈로 다시 떨어짐 | `HLT-48` |
| 중상 + 깨어 있음 + 출혈 0 | 회복 0 | `HLT-45` |
| 중상 + 바닥 수면(다운 포함) | 회복 `+1/h`(최소값) | `HLT-45` |
| 광전사 전투 중 + 늑골 부상 | 받는 피해 증가 0 | `HLT-47` |
| 적 `hp ≤ 0` + 출혈 | 즉시 사망(5단계 제거) — HP는 0에서 멈춤 | `HLT-49` |

## 5. 수식

```
유효 피해       = amount × (tough ? 1 − traits.tough.damageReduction : 1) × (1 + injuryEffect.damageTaken)   (HP)
HP'             = max(하한, HP − 유효 피해),  하한 = colonist ? minHp : 0                                         (HP)
출혈'(물리)     = min(bleed.maxRatePerHour, 출혈 + 유효 피해 × bleed.perPhysicalDamage)                           (HP/h)
중상 경계       = maxHp × severeInjury.triggerHpRatio
중상 발동       = colonist ∧ severeInjury = null ∧ ((HP > 경계 ∧ HP' ≤ 경계) ∨ (HP > 0 ∧ HP' ≤ 0))
중상 가중치(i)  = base(i) × K / (K + armor[slot(i)])   (slot 없음 → ×1),  K = severeInjury.armorConstant
출혈 중         : HP' = max(하한, HP − 출혈 × h),  회복 0
출혈 0(정착민)  : HP' = min(maxHp, HP + 회복 속도(rest, 중상) × (1 + medicineBonus) × h)
회복 속도       = bed: bedPerHour | floor: max(활동, floorSleepMinPerHour) | awake: 활동 | none: 0
활동            = 중상 ? 0 : awakePerHour
완치            = 중상 ≠ null ∧ HP' ≥ severeInjury.cureHp → 중상 = null
지혈            = 출혈 0, medicineBonus = medicineLevel × recovery.medicineBonusPerLevel
통증            = HP ≤ 25 ? extreme : HP ≤ 50 ? moderate : HP < 75 ? minor : none
다운 조건       = HP ≤ 0 ∨ 영양실조 ≥ 1 ∨ 탈진 ≥ 1 ∨ 저체온 ≥ 1 ∨ 열사병 ≥ 1
기상 조건       = HP ≥ 30 ∧ 출혈 = 0 ∧ 영양실조 < 0.70 ∧ 탈진 < 0.50 ∧ 저체온 < 1 ∧ 열사병 < 1
행동불능        = downed ? ¬기상 조건 : 다운 조건                                     (colonist)
적 생존         = HP > 0                                                              (enemy)
중장 배율       = maxHp × k
부랑 퇴각       = HP ≤ maxHp × (1 − vagrancyThresholdRatio)
회복 진행도     = clamp((HP − minHp) / (wakeMinHp − minHp), 0, 1)
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 |
|---|---|---|---|---|
| 최대 HP | `[T 100]` (SSOT "HP ∈ [−100, 100]") | 100 | HP | `maxHp` |
| HP 하한(정착민) | `[F]` SSOT Q5-1 | −100 | HP | `minHp` |
| 출혈 증가 | `[F]` SSOT Q5-1 | 유효 물리 피해 × 0.6 | HP/h per HP | `bleed.perPhysicalDamage` |
| 출혈 상한 | `[F]` SSOT Q5-1 | 60 | HP/h | `bleed.maxRatePerHour` |
| 통증 경계 | `[F]` SSOT Q5-2 | 경미 `< 75` · 중등 `≤ 50` · 극심 `≤ 25` | HP | `pain.minorBelowHp` · `moderateAtOrBelowHp` · `extremeAtOrBelowHp` |
| 중상 발동 경계 | `[F]` SSOT Q5-2 | 최대 HP의 30% | 비율 | `severeInjury.triggerHpRatio` |
| 중상 완치 | `[F]` SSOT Q5-4 | HP ≥ 80 | HP | `severeInjury.cureHp` |
| 중상 방어 경감 상수 | `[F]` SSOT Q5-2 | 25 | — | `severeInjury.armorConstant` |
| 중상 기본 가중치 | `[F]` SSOT Q5-2 | 다리 1.0 · 팔 1.0 · 늑골 1.0 · 시야 0.5 · 뇌진탕 0.5 | — | `severeInjury.baseWeight` |
| 중상 경감 슬롯 | `[F]` 구조 | 다리·팔 없음 · 늑골 `body` · 시야·뇌진탕 `helmet` | — | `severeInjury.armorSlot` |
| 중상 효과 | `[F]` SSOT Q5-2 | 다리 이속 0.25 · 팔 작업 0.15·사격 0.12 · 늑골 피해 +0.20·이속 0.10 · 시야 명중 0.15(%p) · 뇌진탕/심부 화상 0(`R2`/`R4`) | 비율 | `severeInjury.effect.<id>.*` |
| 회복 — 활동 | `[F]` SSOT Q5-4 | +2 (중상 시 0) | HP/h | `recovery.awakePerHour` |
| 회복 — 바닥 수면 최소 | `[F]` SSOT Q5-4 | +1 | HP/h | `recovery.floorSleepMinPerHour` |
| 회복 — 침대 | `[F]` SSOT Q5-4 | +4 | HP/h | `recovery.bedPerHour` |
| 치료 보너스 | `[F]` SSOT Q5-4 | +3%/Lv | 비율/Lv | `recovery.medicineBonusPerLevel` |
| 다운 — 영양실조 / 탈진 / 체온 | `[F]` SSOT Q3-3 · 옛 `HLT-28` · 운영 지시 | 1 / 1 / 1 | 비율 | `incapacitation.starvation` · `exhaustion` · `temperature` |
| 기상 — HP / 영양실조 / 탈진 | `[F]` SSOT Q5-4 | ≥ 30 / < 0.70 / < 0.50 | HP·비율 | `incapacitation.wakeMinHp` · `wakeMalnutritionBelow` · `wakeExhaustionBelow` |
| 강인함 | `[F]` 옛 `HLT-04` | −25% | 비율 | `traits.tough.damageReduction` |
| 광전사 유예 | `[T 1.5 (1~2)]` 옛 `OQ-014` | 1.5 | 게임시간 | `traits.berserker.painGraceHours` |
| 중장 체력 배율 | `[T 2.5]` 옛 `OQ-009` | ×2.5 | 배율 | `enemyScaling.heavyRaider` |
| 부랑 퇴각 | `[F]` 옛 `OQ-009` | 사망까지의 60% | 비율 | `enemyRetreat.vagrancyThresholdRatio` |
| 경계 스냅 | `[F 1e-9]` W2-4.5 | ε | — | `boundarySnapEpsilon` |

삭제된 설정(개편 R1): ~~`parts.*`(maxHp · bleedWeight · painPerLostHp · destroyedEffect · capacity · incapacitatesWhenDestroyed · hitWeight)~~ · ~~`blood.*`~~ · ~~`pain.thresholds`(점수) · `pain.moderatePenalty`~~ · ~~`temperature.lethalSeverity`~~ · ~~`needs.starvationIncapacitation/Lethal`~~ · ~~`recovery.partHpRatioPerHour/bedRestMultiplier`~~ · ~~`stabilize.imminentBleedOutHours`~~.

## 7. 난수 사용처 (`ARCH-05`)

건강 함수는 난수를 뽑지 않는다. 중상 추첨값 `injuryRoll`은 `CMB-17`이 명중한 1발마다 `combat` 스트림 `nextFloat` 1회로 뽑아 `ShotDamage`에 담고(정착민·적 모두 — 적은 쓰지 않지만 발당 소비 수를 맞춘다), 디버그 피해(`WLD-172`)도 `combat` 스트림에서 1회 뽑는다.

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 피해 0 / 음수 | 같은 객체 | `HLT-42` | 1B |
| 정착민 거대 피해 | HP −100에서 멈춤, 사망 없음 | `HLT-42`·`48` | 1B |
| 적 거대 피해 | HP 0에서 멈춤, `alive = false` | `HLT-49` | 1B |
| 열 피해 | 출혈 불변, 경계 넘으면 심부 화상 | `HLT-42`·`43` | 1B |
| 출혈 59 + 큰 물리 피해 | 출혈 60에서 클램프 | `HLT-42` | 1B |
| 출혈 DoT로 30%·0 통과 | 중상 없음 | `HLT-43` | 1B |
| 중상 보유 중 경계 재통과 | 바꾸지 않음 | `HLT-43` | 1B |
| HP 31 → 30 (경계 정확) | 중상 발동(`≤`) | `HLT-43` | 1B |
| 출혈 > 0 다운 → −100 | −100 유지, 회복 0 | `HLT-45` | 1B |
| HP 79.99 / 80 | 중상 유지 / 완치 | `HLT-45` | 1B |
| 다운 중 HP 30 · 출혈 0 · 영양실조 0.69 · 탈진 0.49 | 기상(행동불능 해제) | `HLT-48` | 1B |
| 위에서 영양실조 0.70 | 계속 행동불능 | `HLT-48` | 1B |
| 활동 중 HP 1 · 영양실조 0.99 | 행동불능 아님(다운 전) | `HLT-48` | 1B |
| 슬롯 방어 25 | 그 슬롯 가중치 절반 | `HLT-43` | 1B |
| 입력 상태 | 절대 변경하지 않음 | `ARCH-03` | 1B |

## 9. 수용 테스트 목록

파일: `src/sim/health/health.test.ts`

| 규칙 ID | `describe` | 상태 |
|---|---|---|
| §6 `[F]`·`[T]` | `R1 contract & config` | `1B` RED→GREEN |
| `HLT-41` | `HLT-41 createHealthState` | `1B` |
| `HLT-42`·`50` | `HLT-42 applyDamage` | `1B` |
| `HLT-43` | `HLT-43 severe injury` (불변식 ③) | `1B` |
| `HLT-44` | `HLT-44 tendWounds` | `1B` |
| `HLT-45` | `HLT-45 advanceHealth` (불변식 ②) | `1B` |
| `HLT-46` | `HLT-46 pain level` | `1B` |
| `HLT-47` | `HLT-47 berserker` | `1B` |
| `HLT-48` | `HLT-48 incapacitation latch` (불변식 ①) | `1B` |
| `HLT-49` | `HLT-49 human enemies` (불변식 ①) | `1B` |
| `HLT-51` | `HLT-51 injury effects` | `1B` |
| `HLT-52` | `HLT-52 down recovery progress` | `1B` |
| 월드 불변식 ①·④ | `src/sim/world/healthWorld.test.ts` | `1B` |

## 10. 잔여 미결 사항

| 항목 | 요약 | 다음 |
|---|---|---|
| 굶어서 쓰러진 정착민 | 간호 급식 `feed`가 없어 영양실조 ≥ 0.70인 다운 정착민은 스스로 못 일어날 수 있다(알려진 임시 구멍 — 막지 않음) | `R4` |
| 뇌진탕·심부 화상 효과 | 사기·수면·기후 노출 효과는 아직 0 | `R2`·`R4` |
| `medicalBed` 회복 · 의무실 보너스 | +5 · +8/h, 의무실 +40~50% | `R4` |
| 옛 OQ | [`OQ-001`](OPEN_QUESTIONS.md#oq-001)~`006`·`008`·`009`·`013`·`015`·`312`·`313`·`318`·`322`는 부위·혈액 모델 전제라 **개편 R1로 종결**(`OPEN_QUESTIONS.md` 행 표시). `OQ-014`(광전사 유예)는 `HLT-47`로 이어짐 | — |
