# `ORD` — 사령관 프로토콜 (비상령 · 배급령 오버라이드) 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `ORD` |
| 상태 | **✅ `PR-W3-2A` 2단계 구현 완료 (2026-12-09)** — `ORD-37` 옵션 인자 · `ORD-48` 대피 실행 · `ORD-49` 소집 대피 연동을 월드(`WLD-134`·`137`)에서 실행 / **확정 · v0.9 코드 동기화 완료 (2026-11-30) · UX v2 개정(2026-12-01: `ORD-01`·`ORD-37` 복원, 코드 `skipGearSwap`은 3주차 연동) · W2-2 개정(2026-12-03): 개인 정책 소유 `NDS`, 절식 값 `ration`·`RATION_OVERRIDE_POLICY`(`ORD-51`) · `PR-W3-2A` `1A` 개정(2026-12-08): 사물함 2×4 회전(`ORD-36`) · `skipGearSwap` 계약(`ORD-37`) · 소집 대피 동시 발령(`ORD-49`, `OQ-314`) · 대피 실행(`ORD-48` → `WLD-137`)** |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 2-6 (사령관 프로토콜), 2-5 (일과표·작업 순서), 3-4 조각 ⑤ (배급 정책), 3-5 (전투 사물함 환복), 4-2-1 (정문), 4-2-6 (진형 스탬프), 5-2 · 5-8 (패널·개별 징집 토글) |
| 코드 | `src/sim/orders/` (`types.ts` 계약, `state.ts`·`emergencyWork.ts`·`powerSaving.ts`·`battleFormation.ts`·`shelter.ts`·`rationOverride.ts` 구현, `orders.test.ts` 53개), 설정 `src/data/ordersConfig.ts` |
| 관련 미결 질문 | 결정 완료: [`OQ-010`](OPEN_QUESTIONS.md#oq-010)~[`OQ-012`](OPEN_QUESTIONS.md#oq-012)(2026-12-01 개정), [`OQ-016`](OPEN_QUESTIONS.md#oq-016)~[`OQ-018`](OPEN_QUESTIONS.md#oq-018) , [`OQ-113`](OPEN_QUESTIONS.md#oq-113)(W2-3 `AI-01`) / `PR-W3-2A` 반영: [`OQ-312`](OPEN_QUESTIONS.md#oq-312)(환자 = 행동불능), [`OQ-314`](OPEN_QUESTIONS.md#oq-314) / 잔여: [`OQ-315`](OPEN_QUESTIONS.md#oq-315)(정착민별 일과와의 연동, 3주차) |

---

## 1. 범위

- **포함:** 비상령 5개 축의 상태 전이와 결과 계산 — 비상 근무(일과 프리셋 전환·복원), 절전령(스위치 차단 예약 + 해제 시 차단 설비 자동 ON 예약), 전투 대형 소집(평시 프리셋·사물함 환복 소집 `ORD-36` 및 환복 생략 긴급 소집 `ORD-37`·배치·개별 징집 토글 통합·수동 조정), 기지 내 대피(벽·문 폐쇄 실내 + 건물 간 1칸 연결 통로 자동 안전 구역·수동 고정), 배급령 오버라이드(`rationOverride`: 특식/생존 상호 배타). 활성 비상령 목록.
- **제외 (다른 도메인 소관):**
  - 예약된 스위치를 **누가 언제 끄거나 켜러 가는가**, 사물함 환복 실행, 배치 위치로의 이동, 안전 구역 밖 활동 제한의 실행 → `AI`
  - 정문 미지정 시 소집 차단·외곽 문 봉쇄·진형 스탬프 생성 → 상위 월드/전투 계층(`OQ-018` 확정, `orders`는 정문을 모른다)
  - 일과 프리셋의 24시간 배치 내용 → `AI`(일과표, `OQ-113` — W2-3 [`ai.md`](ai.md) `AI-01`)
  - 전력 부족 시 최원거리 순차 차단 → `PWR`
  - 정착민 개인 식량 정책(특식/정량/절식) → `NDS` ([`needs.md`](needs.md) `NDS-20`, W2-2)
  - 환자(중상자) 판정 → `HLT` 결과를 통합 계층이 `isPatient`로 번역 (`OQ-312`)
- **경계 입력:** 현재 일과 프리셋 ID, 전기 설비 목록(`id`, `kind`), 소집 후보(`id`, `isPatient`), 구조 격자(`open`/`wall`/`door`).
- **경계 출력:** 적용할 일과 프리셋, 스위치 OFF/ON 예약 목록, 정착민별 징집·환복·배치 상태, 안전 구역 타일 목록, 배급 오버라이드 모드, 활성 비상령 목록.

## 2. 적용 아키텍처 패턴

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | 구현 파일은 `./types` 외 import 없음 (건강·전력망·맵 모듈과 결합하지 않음) |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | `OrdersGrid`·`ScheduleState`·`PowerDevice`·`MusterCandidate`만 받는다. 호출자가 자기 상태를 이 스냅샷으로 번역한다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 모든 함수는 새 객체 반환. 카테고리·예외 설비 종류·비상 프리셋 ID는 `OrdersConfig` 주입 |
| [`ARCH-04`](../ARCHITECTURE.md) 주기 분리 | 안전 구역은 구조 변경 시(Dirty)에만 재계산 (`refreshShelterZone`) |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | 비상령 조작은 1단계(Command 반영), 안전 구역 재계산은 2단계(Dirty) — §4-2 |
| [`ARCH-08`](../ARCHITECTURE.md) 예약 잠금표 | 절전령은 "스위치 OFF/ON 예약"을 만들 뿐이며, 작업 예약·잠금은 `AI`가 `ARCH-08`로 처리 |
| [`ARCH-09`](../ARCHITECTURE.md) 4방향 고정 순서 | 안전 구역 flood fill·BFS 이웃 순서 `상 → 좌 → 우 → 하` |
| [`ARCH-10`](../ARCHITECTURE.md) Flood Fill + Multi-Source BFS | 실내 판정(외곽 flood fill)과 건물 간 통로(다중 출발 BFS). row-major 정렬 `y * width + x` |
| [`ARCH-12`](../ARCHITECTURE.md) Command | 모든 비상령 조작은 향후 `SimCommand`로 직렬화 대상 (미구현). 비상령 칩 표시(GDD 5-8)는 `getActiveOrders`를 읽는다 |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | 상태는 배열·평면 객체만 사용 (`Map`/`Set`은 함수 내부 임시 계산에만 사용) |

## 3. 최소 상태 계약

> 정식 정의: `src/sim/orders/types.ts`.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `OrderId` / `ORDER_IDS` | `emergencyWork` 비상 근무 · `powerSaving` 절전령 · `battleFormation` 전투 대형 소집 · `shelter` 기지 내 대피 · `rationOverride` 배급령 오버라이드 | — | — |
| `EmergencyWorkState` | `active`, `previousPresetId`(활성 직전 프리셋, 비활성 시 `null`) | — | 저장 |
| `PowerSavingState` | `active`, `manualOnExemptions`(활성 중 수동 ON 예약된 설비 ID), `cutOffDeviceIds`(활성화 시 절전령이 OFF 예약한 설비 목록, 수동 ON 예외로 빠진 설비는 즉시 제외 — 해제 시 ON 복구용) | — | 저장 |
| `SwitchReservation` | `{ deviceId, target: 'off' \| 'on' }` 물리 스위치 조작 요청 | — | 파생 (요구 목록) |
| `BattleFormationState` | `preset`(평시 고정 프리셋, 정착민당 슬롯 ≤ 1), `active`(소집 비상령), `deployment`(`DeployedColonist`: 정착민·현재 타일·`needsGearSwap` 환복 플래그, 비활성 시 빈 배열), `drafted`(정착민별 단일 징집 플래그 목록, 고유) | 타일 좌표 | 저장 |
| `ShelterState` | `active`, `mode`(`auto`/`manual`), `safeZone`(중복 없음, row-major 정렬, 비활성이어도 유지) | 타일 좌표 | 저장 |
| `RationOverrideState` | `mode`: `'none' \| 'feast' \| 'survival'` (활성 = `mode !== 'none'`) | — | 저장 |
| `FoodPolicy` | 개인 식량 정책 `'feast'` 특식 · `'standard'` 정량 · `'ration'` 절식 (`NDS` 소유, 읽기 전용 입력 — W2-2에서 `'survival'` → `'ration'`) | — | 입력 |
| `MusterCandidate` / `MusterGear` | 후보 `id`·`isPatient`·`hasCombatOutfit`(전투복장 프리셋 보유) / 기지 `hasCombatLocker`(전투 사물함 보유) | — | 입력 |
| `OrdersGrid` | `width`, `height`, `tiles`(row-major, `open` 통행·`wall` 불통·`door` 통행하지만 실내를 닫음) | 타일 | 입력 |
| `TilePos` | `x` 오른쪽 증가, `y` 아래쪽 증가 | 타일 | — |

## 4. 규칙

### 4-1. 규칙 목록

#### 공통

- **`ORD-01` 사령관 프로토콜 구성 (역할 분리 개정)** **[개편 R0 개정 → `ORD-60`]** — 시뮬레이션 도메인은 비상령 5축(`ORDER_IDS`: 비상 근무·절전령·전투 대형 소집·기지 내 대피·배급령 오버라이드[특식/생존 2버튼])을 유지한다. UI에서는 중복을 제거하기 위해 **`[지휘]` 시트(내정·생존 비상령 5버튼: 비상 근무·절전령·기지 내 대피·특식 배급령·생존 배급령)**와 **우하단 `[전투준비]` 히어로(전투 대형 소집·긴급 소집·소집 해제 전담, `UX-08`)**로 역할을 완전 분리한다.
  - 출처: `GDD §2-6`, `§5-8`, `OQ-010`(2026-11-30), UX v2 개정(2026-12-01, [`UX_V1.md`](../UX_V1.md) `UX-08`) · 상태: 구현 (5축 `ORDER_IDS`, UI 분리는 3주차 `P1b-01`)
- **`ORD-02` 카테고리** **[개편 R0 개정 → `ORD-60`]** — 비상 근무 = 노동(`labor`), 절전령 = 전력(`power`), 전투 대형 소집 = 전투(`combat`), 기지 내 대피 = 생존(`safety`), 배급령 오버라이드 = 식량(`food`).
  - 출처: `GDD §2-6`, `OQ-010`(2026-11-30 확정) · 상태: 구현 (`categories` 5종)
- **`ORD-03` 활성 목록 보고 순서** — 활성 비상령을 `ORDER_IDS` 고정 순서로 보고한다 (상단 바 비상령 칩, GDD §5-8).
  - 출처: `해석(PR #2)` · 상태: 구현 `getActiveOrders`
- **`ORD-04` 비상령 독립성** — 5개 축끼리 상호 배타 규칙은 없다(단, `rationOverride` 내부의 특식↔생존은 상호 배타).
  - 출처: `해석(PR #2)`, `OQ-010`(2026-11-30 확정) · 상태: 구현
- **`ORD-05` 초기 상태** **[개편 R0 개정 → `ORD-60`]** — 모든 비상령 비활성(`rationOverride = 'none'`), 전투 프리셋·배치·안전 구역 비어 있음, 안전 구역 모드 `auto`.
  - 출처: `해석(PR #2)` · 상태: 구현 `createOrdersState`

#### 비상 근무 (노동)

- ~~**`ORD-10` 활성**~~ **[개편 R0로 삭제]** — 현재 일과 프리셋을 기억하고, 일과표를 **비상 근무 프리셋**(수면 최소화·오락 제거)으로 전환한다.
  - 출처: `GDD §2-6`, `§2-5` · 상태: 구현 `activateEmergencyWork`. 프리셋의 시간 배치는 `OQ-113`(W2-3 [`ai.md`](ai.md) `AI-01` 확정). 정착민별 일과(`AI-02`)와의 연동은 `OQ-315`(3주차 월드 연동 때)
- ~~**`ORD-11` 중복 활성**~~ **[개편 R0로 삭제]** — 이미 활성이면 상태·일과표 불변 (기억한 프리셋을 비상 프리셋으로 덮어쓰지 않음).
  - 출처: `해석(PR #2)` · 상태: 구현
- ~~**`ORD-12` 해제**~~ **[개편 R0로 삭제]** — 활성 직전에 기억한 프리셋으로 **항상** 복원한다 (활성 중에 사용자가 일과표를 바꿨어도). 비활성 상태에서 해제하면 불변.
  - 출처: `해석(PR #2, 사용자 승인)` · 상태: 구현 `deactivateEmergencyWork`

#### 절전령 (전력)

- ~~**`ORD-20` 차단 예약**~~ **[개편 R0로 삭제]** — 활성화하면 예외가 아닌 **모든 전기 설비**에 스위치 OFF 예약을 걸고, 차단 대상 목록을 기억한다 (입력 설비 순서대로).
  - 출처: `GDD §2-6`, `OQ-017`(2026-11-30 확정) · 상태: 구현 `activatePowerSaving` (`cutOffDeviceIds`)
- ~~**`ORD-21` 예외 설비**~~ **[개편 R0로 삭제]** — 온도 설비(냉방기 `cooler`, 난방기 `heater`)는 차단하지 않는다. 무전력 포탑류(⚡0)는 "전기 설비만 전달" 계약상 목록에 포함되지 않으며, 정화망 교란기는 M5 구현 시 예외 목록에 추가한다.
  - 출처: `GDD §2-6`, Block 1 소비표, `OQ-011`(2026-11-30 확정) · 상태: 구현
- ~~**`ORD-22` 물리 차단/복구 (원격 조작 없음)**~~ **[개편 R0로 삭제]** — 예약만으로 설비가 꺼지거나 켜지지 않는다. 정착민이 최우선 숨은 작업(작업 순서상 "치료" 다음·"조리" 앞)으로 이동해 스위치를 직접 조작한다.
  - 출처: `GDD §2-6`, `§2-5`, `OQ-017`(2026-11-30 확정) · 상태: 예약 생성만 구현. 실행은 `AI` 소관
- ~~**`ORD-23` 수동 ON 예약 예외**~~ **[개편 R0로 삭제]** — 절전령 **활성 중** 사용자가 수동 ON 예약한 설비는 해제될 때까지 차단 대상에서 빠진다. 같은 설비의 중복 등록은 무시한다. **비활성 중** 수동 ON 예약은 예외가 되지 않는다.
  - 출처: `GDD §2-6`, `해석(PR #2)` · 상태: 구현 `registerManualOnReservation` (예외 등록 시 `cutOffDeviceIds`에서도 제외)
- ~~**`ORD-24` 중복 활성**~~ **[개편 R0로 삭제]** — 이미 활성이면 상태 불변, 새 예약 없음.
  - 출처: `해석(PR #2)` · 상태: 구현
- ~~**`ORD-25` 해제 및 자동 ON 복구 예약**~~ **[개편 R0로 삭제]** — 비활성으로 돌리고 수동 ON 예외 목록을 비우며, **절전령이 OFF 예약을 걸었던 설비(수동 ON 예외로 빠진 설비 제외)에 한해 스위치 ON 복구 예약**을 생성해 반환한다. 정착민이 물리 스위치를 다시 켠다(`ORD-22`).
  - 출처: `OQ-017`(2026-11-30 확정) · 상태: 구현 `deactivatePowerSaving` → `{ state, reservations }` (`target: 'on'`, `cutOffDeviceIds` 순서)
- ~~**`ORD-26` 현재 요구 조회**~~ **[개편 R0로 삭제]** — 비활성이면 빈 목록. 활성이면 `ORD-20`·`ORD-21`·`ORD-23`을 적용한 OFF 예약 목록 (설비 목록이 바뀌면 다시 호출).
  - 출처: `해석(PR #2)` · 상태: 구현

#### 전투 대형 소집 (전투)

- **`ORD-30` 단일 고정 프리셋** — 프리셋은 1개뿐이다. 평시에 정착민별 킬존 방어 타일을 지정한다. 정착민당 슬롯은 최대 1개이며, 재지정하면 목록 위치를 유지한 채 타일만 바뀐다. 슬롯 삭제 가능. 프리셋 편집은 소집 상태·배치를 바꾸지 않는다.
  - 출처: `GDD §2-6`, `해석(PR #2)` · 상태: 구현 `assignFormationSlot`, `clearFormationSlot`
- **`ORD-31` 소집** — 원터치로 전원 징집해 지정 위치에 배치한다. **제외:** 환자(중상자), 미배정 신규 인원(= 프리셋에 슬롯이 없는 정착민). 후보 입력 순서대로 배치하며, 프리셋에 있지만 후보 목록에 없는 정착민은 무시한다.
  - 출처: `GDD §2-6`, `해석(PR #2, 사용자 승인)` · 상태: 구현 `musterBattleFormation`. 환자 판정 기준 = **행동불능**(`OQ-312` 결정 — 월드가 `evaluateHealth().incapacitated`로 `MusterCandidate.isPatient`를 채운다, `WLD-134`)
- **`ORD-32` 소집 후 개별 미세 조정** — 소집 중 배치된 정착민의 타일을 손으로 바꿀 수 있다. 프리셋은 바뀌지 않는다. 비활성이거나 배치되지 않은 정착민이면 불변. **[개편 R5: 환복 필요 플래그는 바꾸지 않는다 → `ORD-71`]**
  - 출처: `GDD §2-6` · 상태: 구현 `repositionDeployedColonist`
- **`ORD-33` 소집 중 재소집** — 이미 활성이면 불변 (수동 조정 위치 유지).
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-34` 해제** — 배치를 비우고 전원 징집 플래그를 OFF로 돌리며 프리셋은 유지한다. 다음 소집은 프리셋 위치에서 다시 시작한다. **[개편 R5: 월드가 물리 반납·배전반 복구를 건다 → `ORD-73`]**
  - 출처: `해석(PR #2)`, `OQ-012`(2026-11-30 확정) · 상태: 구현 `dismissBattleFormation` (`drafted` 전원 OFF, 개별 징집 포함)
- **`ORD-35` 소집 중 프리셋 편집** — 이미 배치된 정착민의 위치는 움직이지 않는다.
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-36` 전투복장 자동 환복 (기본 소집)** **[개편 R5 개정 → `ORD-70`: ~~사물함이나 전투복장 프리셋이 없을 때만 환복을 자동 생략~~ · ~~개별 이동 명령으로 환복 캔슬~~ 개편 R5로 삭제]** — `[전투 준비 시트]`의 기본 `[전투 대형 소집]`은 **공용 대형 전투 사물함(**2×4 · 회전 가능** — 디렉터 확정 2026-12-08 `PR-W3-2A`: 8명이 1~2턴에 동시 환복, `buildConfig.combatLocker`; 구 2×2 · 1×1) 경유 자동 환복 → 지정 위치 배치**를 기본으로 한다. 사물함이나 전투복장 프리셋이 없을 때만 환복을 자동 생략한다. 환복 도중 급할 때는 사용자가 개별 이동 명령으로 환복을 캔슬한다. 환복 실행 자체는 장비·작업 도메인 소관이며 `orders`는 환복 필요 플래그만 전달한다.
  - 출처: `GDD §2-6`, `§3-5`, `OQ-012`(2026-11-30 확정, 2026-12-01 개정), 디렉터 `PR-W3-2A` 지시(2×4 회전) · 상태: 구현 (`needsGearSwap = hasCombatLocker && hasCombatOutfit`, `repositionDeployedColonist`가 환복 캔슬). 월드 실행(사물함 경유 이동 · 환복 소요)은 `WLD-134`
- ~~**`ORD-37` 긴급 소집 (환복 생략 — 공식 복원)** — 평시·전시 모두 `[전투 준비 시트]`를 경유하도록 통일되면서(`UX-08`), 시트 하단에 `[긴급 소집(환복 생략)]` 버튼을 복원한다. 긴급 소집 선택 시(`skipGearSwap = true`) 전투 사물함 경유 환복을 생략(`needsGearSwap = false`)하고 즉시 지정 위치로 배치한다.~~ **[개편 R5로 삭제 → `ORD-70`·`71`]** — 단일 `[전투 소집]`만 남는다(SSOT Q7-2 "`[비상 즉시 배치(환복 생략)]` 삭제").
  - ~~**계약 (`PR-W3-2A`):** `musterBattleFormation(state, colonists, gear, options?)` — `options: MusterOptions = { skipGearSwap?: boolean }`(생략·`false` = 기존 동작, 하위 호환). `skipGearSwap = true`면 모든 배치의 `needsGearSwap = false`. 이미 활성이면 불변(`ORD-33` — 옵션 무시). 월드 Command `musterBattleFormation { skipGearSwap, evacuateNonCombatants }`(`WLD-134`).~~
  - ~~출처: `GDD §2-6`, `OQ-012`(2026-12-01 공식 복원), `UX-08`, 디렉터 `PR-W3-2A` 지시 · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — `battleFormation.ts` 옵션 인자)~~
- **`ORD-38` 개별 징집/해제 토글** — 정착민 선택 시트에 `[개별 징집 / 해제]` 토글 1개를 둔다. 징집 상태는 정착민별 **단일 플래그**로 통합한다(`전투 대형 소집` = 배정 비환자 전원 ON, `개별 토글` = 1명 ON/OFF, `소집 해제` = 전원 OFF). **[개편 R5: 사물함 경유 → `ORD-74`]**
  - 출처: `GDD §2-6`, `§5-2`, `OQ-012`(2026-11-30 확정) · 상태: 구현 `setColonistDrafted` (명시 설정형 ON/OFF, 해제 시 배치에서도 제거, 소집 비활성이어도 동작)
- **`ORD-39` 정문 연동 (상위 계층 위임)** — `sim/orders`는 정문·맵을 모른 채 유지한다(`ARCH-02`). 폐쇄 기지 정문 미지정 시 소집 차단·안내 및 소집 시 외곽 문 봉쇄는 상위 월드/전투 계층이 소집 Command 처리 전에 수행한다. 진형 스탬프는 `assignFormationSlot`으로 프리셋을 채워 주는 생성기로 구현한다.
  - 출처: `GDD §4-2-1`, `§4-2-6`, `OQ-018`(2026-11-30 확정) · 상태: **확정 (3주차 정문 도메인 구현 시 연동)**

#### 기지 내 대피 / 외출 금지 (생존)

- **`ORD-40` 자동 안전 구역 구성** — 벽으로 둘러싸인 실내 타일 전체 + 실내에 붙은 문 + 건물 사이를 잇는 최소 1칸 연결 통로(선).
  - 출처: `GDD §2-6`, `OQ-016`(2026-11-30 확정) · 상태: 구현 `computeAutoSafeZone`
- **`ORD-41` 실내 판정 (벽·문 기준)** — 격자 가장자리의 모든 `open` 타일에서 출발해 `open` 타일로만 4방향 flood fill한 영역을 "외부"로 하고(`wall`·`door`가 막음), 외부가 아닌 `open` 타일을 실내로 본다. 온도용 방 판정(지붕 75% 이상)과는 별도 정의다.
  - 출처: `GDD §2-6`, `해석(PR #2)`, `ARCH-10`, `OQ-016`(2026-11-30 확정) · 상태: 구현
- **`ORD-42` 문** — 문은 통행 가능하지만 벽처럼 실내를 닫는다. 실내 타일에 4방향으로 붙은 문은 건물 타일로서 안전 구역에 포함된다.
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-43` 건물 단위** — 건물 = (실내 + 실내에 붙은 문) 타일의 4연결 요소. 내부 문으로 이어진 방들은 하나의 건물이다. 건물 순서는 각 건물의 가장 작은 row-major 인덱스 순.
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-44` 건물 간 통로** — 첫 건물을 연결 집합으로 두고, 연결되지 않은 건물이 남아 있는 동안 반복한다: 연결 집합의 모든 타일(이미 추가된 통로 포함)을 row-major 오름차순 시드로 한 다중 출발 BFS를 이웃 순서 `상 → 좌 → 우 → 하`로 돌려, 처음 만난 미연결 건물까지의 경로(시드 제외, 확장 중인 타일 포함)를 통로로 추가하고 그 건물을 연결한다. BFS가 통과할 수 있는 타일: 격자 안 · `wall` 아님 · 건물 타일 아님 · 미방문. 어떤 건물에도 닿지 못하면 중단하고, 닿지 못한 건물은 안전 구역에 포함하되 통로를 주지 않는다.
  - 출처: `GDD §2-6`, `해석(PR #2)`, `ARCH-09`·`ARCH-10` · 상태: 구현
- **`ORD-45` 갱신 시점** — 자동 모드의 안전 구역은 건물 구조가 바뀔 때(Dirty) 재계산한다. 대피령이 비활성이어도 평시에 갱신해 둔다.
  - 출처: `GDD §2-6`, `해석(PR #2)` · 상태: 구현 `refreshShelterZone`
- ~~**`ORD-46` 수동 고정 (영구)**~~ **[개편 R0로 삭제]** — 사용자가 안전 구역을 **한 번이라도** 수정(타일 추가 또는 삭제)하면 그 즉시 `manual` 모드로 바뀌고, 이후 자동 재계산이 절대 덮어쓰지 않는다. `auto`로 되돌아가는 경로는 없다. 실제로 바뀐 타일이 없는 편집도 수정으로 친다. 수동 편집은 격자 검증을 하지 않으며 결과는 중복 제거·row-major 정렬한다.
  - 출처: `GDD §2-6`, `해석(PR #2)` · 상태: 구현 `addSafeZoneTiles`, `removeSafeZoneTiles`
- **`ORD-47` 활성·해제** **[개편 R0 개정 → `ORD-61`]** — 활성화 시 `auto`면 구역을 다시 계산하고 `manual`이면 유지한다. 해제 시 구역과 모드는 유지한다. 이미 활성인데 활성화하거나 비활성인데 해제하면 불변.
  - 출처: `해석(PR #2)` · 상태: 구현 `activateShelter`, `deactivateShelter`
- **`ORD-48` 활동 반경 제한의 실행** — 대피령 활성 중 정착민의 활동 반경을 안전 구역 내부로 제한한다. 이미 구역 밖에 있는 정착민·구역 밖 작업의 처리는 `AI` 소관. **`OQ-314` 결정:** **징집자는 제한에서 제외**한다. 그 외 정착민은 구역 밖 작업을 후보에서 빼고(진행 중이면 취소·예약 해제), 구역 밖에 있으면 가장 가까운(경로 길이, 동률 row-major) 안전 구역 타일로 이동한다. 안전 구역이 비어 있으면 제한 없음. 실행은 월드(`WLD-137`).
  - 출처: `GDD §2-6`, `OQ-314`(2026-12-06) · 상태: orders 범위 밖 — ✅ 월드 실행 구현 (`PR-W3-2A` 2단계, `WLD-137`)
- **`ORD-49` 소집 시 대피 동시 발령 (`PR-W3-2A`)** — `[전투 준비 시트]`의 소집(~~`ORD-36` 기본 · `ORD-37` 긴급 모두~~ 개편 R5: 단일 `[전투 소집]` — `ORD-70`)에 **'대피 동시 발령' 토글(기본 ON)**을 둔다. ON으로 소집하면 같은 Command 안에서 대피령을 활성화한다(`ORD-47`). **연동 표시:** 소집이 **비활성이던 대피령을 켰을 때만** 월드 플래그 `shelterLinkedToMuster = true`. 이후 소집 해제(`ORD-34`) 시 플래그가 `true`면 대피령도 해제하고 플래그를 `false`로 돌린다. 대피령이 이미 켜져 있었거나 사용자가 대피령을 직접 켜고 끄면(활성·해제 Command) 플래그는 `false` — 소집 해제가 사용자가 켠 대피령을 끄지 않는다. 소집이 이미 활성이면(`ORD-33`) 대피 옵션도 무시한다.
  - 출처: `OQ-314`(2026-12-06 — 소집에 '대피 동시 발령' 기본 ON), `해석(PR-W3-2A 1A)`(연동 플래그 · 해제 연동 범위 · 수동 조작 시 연동 끊김) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — 월드 `WLD-134`, `orders` 순수 함수는 불변)

#### 배급령 오버라이드 (식량)

- ~~**`ORD-50` 특식 배급령**~~ **[개편 R0로 삭제]** — `rationOverride.mode = 'feast'`로 전환한다. 전원(환자 포함) 식량 정책 조회 시 특식을 최상위 오버라이드로 적용한다.
- ~~**`ORD-51` 생존 배급령**~~ **[개편 R0로 삭제]** — `rationOverride.mode = 'survival'`로 전환한다. 전원 식량 정책 조회 시 절식을 최상위 오버라이드로 적용한다. **W2-2:** 배급령 모드 → 정책 대응은 표 `RATION_OVERRIDE_POLICY`(`feast → 'feast'`, `survival → 'ration'`)에서 읽는다(모드 이름 `survival`은 명령·UI 용어로 유지, 정책 값은 `NDS-20`의 `ration`). 특식과 생존은 **상호 배타**이며, 한쪽이 활성일 때 다른 쪽을 누르면 즉시 전환된다.
- ~~**`ORD-52` 해제 시 복귀**~~ **[개편 R0로 삭제]** — `rationOverride.mode = 'none'`으로 해제한다. `NDS` 도메인의 개인 식량 정책(`world.foodPolicyById`)은 애초에 덮어쓰지 않았으므로 즉시 개인 설정으로 복귀한다.
  - 출처: `GDD §2-6`, `§3-4` 조각 ⑤, `§5-8`, `OQ-010`(2026-11-30 확정), 디렉터 W2-2 지시(정책 이름 절식 `ration`) · 상태: 구현 `setRationOverride`, `getEffectiveFoodPolicy` (W2-2 표 조회로 정렬). 월드 명령 `setRationOverride`·`setFoodPolicy`는 `WLD-12`

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 | 비고 |
|---|---|---|---|
| `activate*` / `deactivate*`, `registerManualOnReservation`, `assignFormationSlot`, `clearFormationSlot`, `musterBattleFormation`, `repositionDeployedColonist`, `dismissBattleFormation`, `addSafeZoneTiles`, `removeSafeZoneTiles`, `setRationOverride` | 1 (입력 반영) | 해당 `Command`가 들어온 틱 | 같은 틱 복수 Command는 도착 순서(FIFO)로 적용 — `해석(PR #5)` |
| `refreshShelterZone` (→ `computeAutoSafeZone`) | 2 (Dirty 재계산) | 벽·문 구조가 바뀐 뒤 첫 틱 | 방 판정과 같은 Dirty 플래그 (`ARCH-04`) |
| `getPowerSavingReservations` / 해제 ON 예약 | 3 (AI 의사결정)에서 소비 | 절전령 활성/해제·설비 변경 시 | `AI`가 OFF/ON 예약을 숨은 최우선 작업으로 변환 |
| `deployment` / `rationOverride` 읽기 | 3 (AI 의사결정)에서 소비 | 활성 중 매 틱 | `AI`·`FOOD`가 배치 타일·식량 정책 오버라이드로 사용 |
| `getActiveOrders` | 6 이후 UI 읽기 | 매 프레임 가능 | 읽기 전용 (`ARCH-01`) |

### 4-3. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 같은 틱: 안전 구역 수동 편집 Command + 구조 변경(Dirty) | 1단계 편집으로 `manual` 전환 → 2단계 재계산이 덮어쓰지 않음 | `ORD-46`, `ARCH-06` 순서 |
| 같은 틱: 대피령 활성화 Command + 구조 변경(Dirty) | 1단계 활성화는 그 시점 격자로 계산 → 2단계에서 `auto`면 새 구조로 다시 계산 | `ORD-45`, `ORD-47`, `ARCH-06` |
| 절전령 OFF 예약 대상 + 수동 ON 예약 | 수동 ON 예외가 이긴다 (해제 시까지, 해제 시 복구 ON 중복 없음) | `ORD-23`, `ORD-25` |
| 절전령 예외 종류(냉·난방기) + 수동 ON 예약 | 원래 차단 대상이 아님 — 예외 목록에는 등록되나 결과 동일 | `ORD-21`, `ORD-23` |
| 특식 배급령 활성 중 + 생존 배급령 활성 Command | 상호 배타 — 즉시 생존 배급령으로 전환 | `ORD-50`, `ORD-51` |
| 소집 후보가 환자 + 프리셋 슬롯 있음 | 환자 제외가 이긴다 | `ORD-31` |
| 소집 중 수동 조정 + 재소집 Command | 재소집 무시, 수동 위치 유지 | `ORD-33` |
| 절전령 OFF 예약 + `PWR` 전력 부족 자동 차단 | 서로 독립. orders는 전력망을 모른다 — 상호작용은 `PWR` 명세에서 정한다 | `ARCH-02` |
| 개별 징집 해제 + 소집 배치됨 | 징집 플래그와 배치에서 함께 제거, 소집 비상령은 활성 유지 | `ORD-38` |
| 소집 + 이미 개별 징집된 정착민 | 기존 징집 유지, 배치 인원을 뒤에 덧붙임 | `ORD-31`, `ORD-38` |
| ~~환복 이동 중 + 개별 이동 명령~~ | ~~타일 변경 + `needsGearSwap = false` (환복 캔슬)~~ | ~~`ORD-32`, `ORD-36`~~ **[개편 R5로 삭제 — `ORD-71`]** |
| ~~긴급 소집(`skipGearSwap`) + 사물함·전투복장 있음~~ | ~~환복 생략 — `needsGearSwap = false`~~ | ~~`ORD-37`~~ **[개편 R5로 삭제 — `ORD-71`]** |
| 소집(대피 동시 발령 ON) + 대피령 이미 활성 | 대피령 유지, 연동 플래그 `false` → 소집 해제가 대피령을 끄지 않음 | `ORD-49` |
| 연동된 대피령 + 사용자가 대피령 직접 조작 | 연동 끊김(`false`) | `ORD-49` |
| 대피령 활성 + 징집된 정착민 | 활동 반경 제한 제외 | `ORD-48` |
| 절전령 활성 중 새 설비 추가 | 현재 OFF 요구 목록에는 포함, 해제 시 ON 복구 대상은 아님 (`cutOffDeviceIds`는 활성화 시점 고정) | `ORD-20`, `ORD-26` |

### 4-4. 개편 R0 — 비상령 3종 · 수동 안전 구역 삭제 (2026-12-15)

> 근거 원문: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q3-1 · Q9-2, [`pocket_rim_v2_architecture_blueprint.md`](../pocket_rim_v2_architecture_blueprint.md) §4-3 `PR-R0`. **개편 R0로 삭제:** 비상 근무 `ORD-10`~`12` · 절전령 `ORD-20`~`26` · 배급령 `ORD-50`~`52` · 수동 고정 `ORD-46`(`addSafeZoneTiles`/`removeSafeZoneTiles`, `ShelterMode`).

- **`ORD-60` 사령관 프로토콜 2축** — `ORDER_IDS = ['battleFormation', 'shelter']`(카테고리 `combat` · `safety`). `OrdersState = { battleFormation, shelter }`, 초기 상태 = 둘 다 비활성 · 프리셋 · 배치 · 안전 구역 비어 있음. 비상 근무의 대체(정착민 활동 3단 `무리`)는 R4, 절전령의 대체(배전반 전투 전력 전환)는 R5, 배급령의 대체(식량 3단 토글 + 일괄 헤더)는 R4. AI 일과 프리셋 `emergencyWork`(4시간 수면)도 들어갈 길이 없어져 함께 지운다(`ai.md` §4-9 — 남는 프리셋 `standard` · `nightShift` · `conserve`, 일과표 자체는 R4).
- **`ORD-61` 대피령 자동 전용** — `ShelterState = { active, safeZone }`(`mode` 삭제). 활성화·Dirty 갱신은 항상 `computeAutoSafeZone`(`ORD-40`~`45`)으로 다시 계산한다. 성채 내부 전체를 안전 구역으로 삼는 2단 자동화(Q9-2)는 R6.

### 4-5. 개편 R5 — 단일 `[전투 소집]` · 환복 절대 전제 · 물리 반납 (2026-12-18)

> 근거 원문: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q3-2 · Q7-2, [`pocket_rim_v2_architecture_blueprint.md`](../pocket_rim_v2_architecture_blueprint.md) §4-3 `PR-R5` ②③. **개편 R5로 삭제:** `ORD-37` 긴급 소집(`skipGearSwap`), `ORD-36`의 "사물함·복장이 없으면 환복 생략", `ORD-32`·§4-3의 "개별 이동 명령 = 환복 캔슬". 실행(이동·대기·환복·반납·레버)은 월드 [`world.md`](world.md) `WLD-202`~`205`.

- **`ORD-70` 단일 전투 소집** — `musterBattleFormation(state, colonists)`(`MusterGear` 인자 · `options` 삭제 — 1B 개정: 남은 선택지가 없어 인자 자체를 지웠다). 배치 항목마다 `needsGearSwap = !candidate.geared`(`MusterCandidate.hasCombatOutfit` → `geared`: 이미 사물함에서 전투 장비를 입은 상태). 사물함·복장 유무로 환복을 건너뛰는 분기는 없다. 그 밖(환자 제외 · 프리셋 칸 · 징집 덧붙임 · 이미 활성 = 불변)은 `ORD-31`·`33`·`38` 그대로.
  - 원문: SSOT Q7-2 "2종 소집 폐기 → 단일 `[전투 소집]`", "환복 = 전투 절대 전제" · DAG ③-3.
- **`ORD-71` 환복 생략 경로 0건** — `repositionDeployedColonist`는 타일만 바꾸고 `needsGearSwap`을 그대로 둔다. `src/sim/**`에 `skipGearSwap` 심볼이 남지 않는다.
  - 원문: DAG ③-3 "`skipGearSwap` 경로 0건".
- **`ORD-72` 전투 전력 전환 체크박스** — `[전투 준비 시트]`에 `☑ 전투 전력 전환`. 시트 표시 규칙: 완공 `powerPanel`이 없으면 숨김. 사물함 티어 ≥ 2면 체크된 채 잠김(필수 포함). 그 밖에는 기본 해제 · 사용자가 켤 수 있음. 소집 Command가 `combatPowerSwitch`를 싣는다(`WLD-200`).
  - 원문: SSOT Q3-2 "`☑ 전투 전력 전환` 체크박스 연동(포탑 보유 시 기본 ON)", Q7-2 "T2+ 사물함 또는 포탑 보유 시 `전투 전력 전환` 자동 필수 포함".
- **`ORD-73` 소집 해제 = 물리 반납 + 배전반 자동 복구** — `dismissBattleFormation` 순수 결과는 `ORD-34` 그대로(배치 · 징집 비움). 월드는 같은 Command에서 징집이 풀린 정착민마다 반납(`WLD-205`)을 걸고, 배전반 복구 레버(`WLD-202`)를 예약한다.
  - 원문: SSOT Q7-2 "물리 반납(`방식 A`)", Q3-2 "자동 복구" · DAG ③-5.
- **`ORD-74` 개별 징집 = 사물함 경유** — `ORD-38` 개별 징집도 `geared = false`면 사물함 환복을 먼저 한다(배치 칸이 없으므로 환복 뒤 사물함 접근 칸에 선다). 개별 해제는 그 1명만 반납(`WLD-205`, 배전반 복구 없음).
  - 원문: SSOT Q7-2 "개별 징집 통일".

**해석(R5) — 명령:** ① 체크박스 기본값: 1막에는 포탑이 없으므로 T1에서는 기본 해제다. ② 개별 해제는 배전반을 되돌리지 않는다 — 다른 정착민이 아직 싸우는 중일 수 있다. ③ 순수 도메인 `orders`는 사물함·전력·맵을 계속 모른다(`ARCH-02`) — 사물함 유무 거부와 레버는 월드가 한다.

**해석(R5 1B) — 명령 계약:** ④ `ORD-74` 개별 징집의 환복은 월드의 `setColonistDrafted(true)` Command가 그 자리에서 `gearSwap` 작업을 거는 것으로 한다(배치가 없으므로 `needsGearSwap` 플래그를 쓸 수 없다). Command 없이 상태에 징집만 적힌 정착민(테스트 픽스처 · 옛 경로)은 사물함으로 보내지 않는다. ⑤ `ORD-71` "`skipGearSwap` 0건"은 `src/**` 전체(주석 제외)에서 `skipGearSwap` · `MusterMode` · `MUSTER_MODES` · `MusterOptionModel` · `gearSwapTicksLeft` 심볼 0건으로 `arch.test.ts`가 지킨다.

## 5. 수식

이 도메인은 수치 공식이 없다. 결정 규칙은 §4-1과 계약(`types.ts`) 주석의 단계별 알고리즘이 기준이다. 안전 구역 알고리즘의 결정론 요건:

```
row-major 인덱스 = y × width + x
이웃 순서        = 상(x, y−1) → 좌(x−1, y) → 우(x+1, y) → 하(x, y+1)
출력 정렬        = (y 오름차순, 같은 y면 x 오름차순), 중복 없음
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | GDD 원문 / 비고 |
|---|---|---|---|---|---|
| 비상령 카테고리 | `[F]` | `labor` / `power` / `combat` / `safety` / `food` | — | `categories` | §2-6, `OQ-010` 확정 |
| 절전령 예외 설비 종류 | `[F]` (`OQ-011` 확정) | `cooler`, `heater` (M5 시 정화망 교란기 추가, 포탑은 무전력이라 미포함) | — | `powerSaving.exemptDeviceKinds` | §2-6 v0.9 |
| 비상 근무 프리셋 ID | 이름 자리표시자 (수치 아님) | `'emergencyWork'` | — | `emergencyWork.presetId` | 일과표 도메인의 실제 프리셋 ID와 맞춰야 함 (`OQ-113` → W2-3 `SCHEDULE_PRESET_IDS`에 포함, config 스펙 테스트로 고정) |
| 전투 대형 프리셋 개수 | `[F]` (구조, 계약에 내장) | 1 | 개 | — | §2-6 "프리셋 1개 고정" |
| 안전 구역 통로 폭 | `[F]` (구조, 계약에 내장) | 1 | 타일 | — | §2-6 "최소 1칸 연결 통로" |

시간·확률 수치는 없다.

## 7. 난수 사용처 (`ARCH-05`)

이 도메인은 **난수를 사용하지 않는다** (모든 함수 결정론적). 동률은 입력 배열 순서와 row-major·4방향 고정 순서로 깬다.

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 비상 근무: 활성인데 `previousPresetId = null`(비정상 입력) | 현재 일과표 유지 (방어용 fallback, 계약상 도달 불가) | PR #2 검수 기록 | ❌ 미커버 (정상 경로 아님) |
| 비상 근무: 활성 중 일과표 변경 후 해제 | 활성 직전 프리셋으로 복원 | `ORD-12` | ✅ |
| 절전령: 같은 설비 수동 ON 중복 등록 | 불변 | `ORD-23` | ✅ |
| 절전령: 비활성 중 수동 ON 등록 후 활성화 | 예외 없음 — 그 설비도 차단 예약 | `ORD-23` | ✅ |
| 절전령: 해제 시 수동 ON 예외였던 설비 | 이미 예외로 켜져 있으므로 복구 ON 예약에 중복 포함하지 않음 | `ORD-25` (`OQ-017`) | ✅ `manually exempted devices are already on: no duplicate restore reservation` |
| 절전령: 무전력 설비(포탑 ⚡0)가 설비 목록에 섞여 들어옴 | 계약상 호출자는 전기 설비만 넘긴다 (`OQ-011` 확정) | 계약 | ❌ 미커버 |
| 절전령: 수동 ON 등록 전에 이미 발행된 OFF 예약 | orders는 "현재 요구 목록"만 반환. 이미 발행된 예약 취소는 `AI`가 목록을 비교해 처리 | `ORD-26`, `ARCH-08` | ❌ (`AI` 통합 테스트 대상) |
| 소집: 후보 목록이 비어 있음 | `active = true`, 배치 없음 | 계약 | ✅ (`getActiveOrders` 테스트에서 간접) |
| 소집: 두 정착민이 같은 타일 | 검증 없음 — 둘 다 같은 타일로 배치 | 계약 (검증 규칙 없음) | ❌ 미커버 |
| 소집 후 배치된 정착민이 쓰러짐 | orders는 재평가하지 않음 — 배치 목록에 남는다. 행동 중단·예약 해제는 `AI`(`ARCH-08`) | 계약, `OQ-312` | ❌ 미커버 |
| 대피: 격자 크기 0 / 벽 없음 / 틈 있는 벽 | 빈 안전 구역 | `ORD-41` | ✅ (벽 없음, 틈) / ❌ (크기 0) |
| 대피: 문 없는(닫힌) 건물 | 실내로 포함, 통로 없음 | `ORD-44` | ✅ |
| 대피: 대각선으로만 맞닿은 실내 타일 | 서로 다른 건물 (4방향 연결만 인정) | `ORD-43`, `ARCH-09` | ❌ 미커버 |
| 대피: 수동 추가 타일이 벽·격자 밖 | 그대로 포함 (검증 없음) | `ORD-46` | ❌ 미커버 |
| 대피: 없는 타일 삭제 | 구역 불변, 모드는 `manual` | `ORD-46` | ✅ |
| 모든 함수 | 입력 상태·격자·목록을 변경하지 않음 | `ARCH-03` | ✅ (각 그룹 `does not mutate inputs`) |
| 절전령: 활성 중 설비 목록에 새 설비 추가 후 해제 | 새 설비는 ON 복구 예약 없음 | `ORD-20`, `ORD-25` | ✅ `the cutoff list is fixed at activation; devices passed later are not restored by this order` |
| 소집: 사물함 없음 / 전투복장 없음 | `needsGearSwap = false` | `ORD-36` | ✅ `muster always routes through the combat locker gear swap when a locker and an outfit exist (ORD-36)` |
| 개별 징집만 있고 소집 안 함 | 비상령 칩(`getActiveOrders`)에 `battleFormation` 없음 | `ORD-03`, `ORD-38` | ✅ `individual drafts alone do not make the battle formation order active` |

## 9. 수용 테스트 목록

파일: `src/sim/orders/orders.test.ts`

| 규칙 ID | 테스트 (`describe` › `it`) | 상태 |
|---|---|---|
| `ORD-01`, `ORD-02`, `ORD-21` | `contract & config` › `module implements OrdersApi and default config matches the confirmed spec` | ✅ |
| `ORD-05` | `aggregate state` › `createOrdersState starts with every order inactive` | ✅ |
| `ORD-03`, `ORD-04` | `aggregate state` › `getActiveOrders lists active orders in fixed ORDER_IDS order` | ✅ |
| `ORD-03`, `ORD-38` | `aggregate state` › `individual drafts alone do not make the battle formation order active` | ✅ |
| `ORD-10` | `1. emergency work (labor)` › `activation remembers the current preset and switches to the emergency preset` | ✅ |
| `ORD-12` | `1. emergency work (labor)` › `deactivation restores the previous preset` | ✅ |
| `ORD-11` | `1. emergency work (labor)` › `activating twice does not overwrite the remembered preset with the emergency preset` | ✅ |
| `ORD-12` | `1. emergency work (labor)` › `restores the pre-activation preset even if the schedule was changed while active` | ✅ |
| `ORD-12` | `1. emergency work (labor)` › `deactivating an inactive order changes nothing` | ✅ |
| `ARCH-03` | `1. emergency work (labor)` › `does not mutate inputs` | ✅ |
| `ORD-20`, `ORD-21` | `2. power saving (power)` › `activation reserves switch-OFF for every electric device except cooler/heater, in input order` | ✅ |
| `ORD-23` | `2. power saving (power)` › `a manual ON reservation while active exempts that device from the cutoff` | ✅ |
| `ORD-23`, `ORD-24` | `2. power saving (power)` › `the exemption stays while the order remains active` | ✅ |
| `ORD-23` | `2. power saving (power)` › `manual ON reservations made while the order is inactive create no exemption` | ✅ |
| `ORD-25`, `ORD-26` | `2. power saving (power)` › `deactivation clears exemptions; an inactive order demands no cutoff` | ✅ |
| `ORD-25` | `2. power saving (power)` › `deactivation reserves switch-ON for every device the order cut off, in cutoff order (ORD-25)` | ✅ |
| `ORD-23`, `ORD-25` | `2. power saving (power)` › `manually exempted devices are already on: no duplicate restore reservation` | ✅ |
| `ORD-21`, `ORD-25` | `2. power saving (power)` › `temperature devices are never cut off, so never restored, even with a manual ON reservation` | ✅ |
| `ORD-20`, `ORD-24`, `ORD-26` | `2. power saving (power)` › `the cutoff list is fixed at activation; devices passed later are not restored by this order` | ✅ |
| `ARCH-03` | `2. power saving (power)` › `does not mutate inputs` | ✅ |
| `ORD-30` | `3. battle formation muster (combat)` › `peacetime preset: one slot per colonist, re-assigning replaces the tile in place` | ✅ |
| `ORD-31`, `ORD-38` | `3. battle formation muster (combat)` › `muster drafts everyone with a slot to their kill-zone tile, skipping patients and unassigned recruits` | ✅ |
| `ORD-36` | `3. battle formation muster (combat)` › `muster always routes through the combat locker gear swap when a locker and an outfit exist (ORD-36)` | ✅ |
| `ORD-32`, `ORD-33`, `ORD-36` | `3. battle formation muster (combat)` › `after muster a deployed colonist can be moved by hand, which cancels its gear swap; the preset stays fixed` | ✅ |
| `ORD-32` | `3. battle formation muster (combat)` › `cannot reposition colonists that are not deployed, or before muster` | ✅ |
| `ORD-34`, `ORD-38` | `3. battle formation muster (combat)` › `dismiss clears the deployment and every draft flag but keeps the preset; the next muster starts from the preset again` | ✅ |
| `ORD-35` | `3. battle formation muster (combat)` › `editing the preset while mustered does not move deployed colonists` | ✅ |
| `ARCH-03` | `3. battle formation muster (combat)` › `does not mutate inputs` | ✅ |
| `ORD-38` | `3. battle formation — single draft flag & individual toggle (ORD-38)` › `the individual toggle drafts / undrafts one colonist without mustering` | ✅ |
| `ORD-31`, `ORD-38` | `3. battle formation — single draft flag & individual toggle (ORD-38)` › `muster turns the flag ON for every deployed colonist and keeps earlier individual drafts` | ✅ |
| `ORD-38` | `3. battle formation — single draft flag & individual toggle (ORD-38)` › `undrafting a mustered colonist also removes it from the deployment; the order stays active` | ✅ |
| `ORD-38` | `3. battle formation — single draft flag & individual toggle (ORD-38)` › `drafting during a muster adds the flag only (no tile is assigned)` | ✅ |
| `ORD-34`, `ORD-38` | `3. battle formation — single draft flag & individual toggle (ORD-38)` › `dismissing the muster turns every flag OFF, including individual drafts` | ✅ |
| `ORD-40`, `ORD-41` | `4. shelter in place (safety) — auto safe zone` › `a fully walled room: every enclosed indoor tile` | ✅ |
| `ORD-42` | `4. shelter in place (safety) — auto safe zone` › `doors count as enclosure and the door tile belongs to the building; outdoor tiles never do` | ✅ |
| `ORD-41` | `4. shelter in place (safety) — auto safe zone` › `a wall with a gap encloses nothing` | ✅ |
| `ORD-42`, `ORD-43` | `4. shelter in place (safety) — auto safe zone` › `rooms joined by an internal door form one building (no corridor needed)` | ✅ |
| `ORD-44` | `4. shelter in place (safety) — auto safe zone` › `two separate buildings are joined by the shortest 1-tile corridor` | ✅ |
| `ORD-44` | `4. shelter in place (safety) — auto safe zone` › `three buildings in a chain are joined through the middle building` | ✅ |
| `ORD-44` | `4. shelter in place (safety) — auto safe zone` › `an unreachable (doorless) building is still indoor but gets no corridor` | ✅ |
| `ORD-41` | `4. shelter in place (safety) — auto safe zone` › `no walls at all => empty safe zone` | ✅ |
| `ARCH-03` | `4. shelter in place (safety) — auto safe zone` › `does not mutate the grid` | ✅ |
| `ORD-45`, `ORD-47` | `4. shelter in place (safety) — auto vs manual lock` › `auto mode: activation computes the zone and refresh follows structure changes` | ✅ |
| `ORD-46` | `4. shelter in place (safety) — auto vs manual lock` › `adding a tile switches to manual immediately; the result is unique and row-major sorted` | ✅ |
| `ORD-46` | `4. shelter in place (safety) — auto vs manual lock` › `removing a tile switches to manual immediately` | ✅ |
| `ORD-46` | `4. shelter in place (safety) — auto vs manual lock` › `any manual edit counts, even one that does not change the tiles` | ✅ |
| `ORD-46`, `ORD-47` | `4. shelter in place (safety) — auto vs manual lock` › `manual mode is permanent: later structure changes never overwrite the zone` | ✅ |
| `ORD-47` | `4. shelter in place (safety) — auto vs manual lock` › `deactivation keeps an auto zone and mode` | ✅ |
| `ARCH-03` | `4. shelter in place (safety) — auto vs manual lock` › `does not mutate inputs` | ✅ |
| `ORD-04`, `ORD-50`, `ORD-51`, `ORD-52` | `5. ration override (food)` › `feast and survival are one mutually exclusive order; none releases it (ORD-50~52)` | ✅ |
| `ORD-50`, `ORD-51`, `ORD-52` | `5. ration override (food)` › `read-time override: feast / survival win over every personal policy; none returns the personal one` | ✅ |
| `ORD-52` | `5. ration override (food)` › `releasing returns everyone to their untouched personal policy at once` | ✅ |
| `ARCH-03` | `5. ration override (food)` › `does not mutate inputs` | ✅ |
| `ORD-37` | `3. battle formation muster (combat)` › `emergency muster (skipGearSwap) deploys without a gear swap even with a locker and an outfit (ORD-37, PR-W3-2A)` | ✅ GREEN (`PR-W3-2A` 2단계) |
| `ORD-37`, `ORD-33` | `3. battle formation muster (combat)` › `muster options default to the gear swap and are ignored while already active (PR-W3-2A)` | ✅ GREEN (`PR-W3-2A` 2단계) |
| `ORD-48`, `ORD-49` | `src/sim/world/combatWorld.test.ts` › 소집 대피 동시 발령 · 연동 해제 · 징집자 제외 · 구역 밖 이동 | ✅ GREEN (`PR-W3-2A` 2단계) |
| `ORD-22`, `ORD-39` | — (실행·연동은 `AI`·상위 계층 통합 테스트 대상) | ❌ 미커버 |

## 10. 잔여 미결 사항 (타 도메인 연동)

> 즉시 결정 6건([`OQ-010`](OPEN_QUESTIONS.md#oq-010)~[`OQ-012`](OPEN_QUESTIONS.md#oq-012), [`OQ-016`](OPEN_QUESTIONS.md#oq-016)~[`OQ-018`](OPEN_QUESTIONS.md#oq-018))은 2026-11-30 모두 결정 완료.

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| ~~[`OQ-113`](OPEN_QUESTIONS.md#oq-113)~~ | ✅ W2-3 결정 — 4프리셋 24칸 배치([`ai.md`](ai.md) `AI-01`) | `ORD-10` |
| [`OQ-315`](OPEN_QUESTIONS.md#oq-315) | ✅ 스톱 게이트 결정(2026-12-06) · 명세 반영 대기 — 권장안 채택: 비상령은 정착민별 일과의 **읽기 오버라이드**(실효 프리셋 = `emergencyWork`, 개인 프리셋 저장값 유지) | `ORD-10`~`12`, `AI-02` |
| [`OQ-312`](OPEN_QUESTIONS.md#oq-312) | ✅ 스톱 게이트 결정(2026-12-06) · **`ORD-31` 반영 (`PR-W3-2A`)** — 환자(`isPatient`) = `HealthStatus.incapacitated`(행동불능)만 | `ORD-31` |
| [`OQ-314`](OPEN_QUESTIONS.md#oq-314) | ✅ 스톱 게이트 결정(2026-12-06) · **`ORD-48`·`49` 반영 (`PR-W3-2A`)** — `[전투 준비 시트]` 소집에 **'대피 동시 발령' 기본 ON**, 징집자는 대피 제한 제외 · 그 외는 구역 밖 작업 취소 후 가장 가까운 안전 구역 타일로 이동 | `ORD-36`, `ORD-37`, `ORD-48` |
| [`OQ-317`](OPEN_QUESTIONS.md#oq-317) | ✅ 스톱 게이트 결정(2026-12-06) · 명세 반영 대기 — 꼼수 방지 B안(벽 건설 자유 · 접촉식 3칸 폭파 · 전투 잔해 엄폐 · 피격 수리 잠금 · 가구 저엄폐 · **입구 봉쇄 노란 경고 팁 1줄**) — 소집 시 외곽 문 봉쇄(상위 계층)와 정합 확인 | `ORD-39` |
| [`OQ-323`](OPEN_QUESTIONS.md#oq-323) | ✅ 스톱 게이트 결정(2026-12-06) · 명세 반영 대기 — 절전령 시트의 **수동 ON 예약 기본 체크에 경보 레이더 포함**(절전령 중에도 레이더 기본 유지) | `ORD-20`, `ORD-23`, `ORD-25` |

---

## 11. 개편 R6 — 2단 자동 대피령 · 성문 없음 경고 (2026-12-18)

> 근거: SSOT Q9-2, blueprint `PR-R6` ②③. `ORD-40`~`45`·`61`의 자동 안전 구역 위에 성채 폐쇄 판정을 얹는다. **통행 `exitBlocked`에는 절대 사용하지 않는다**(`MAP-80`이 전담).

- **`ORD-80` 성채 폐쇄 판정 `computeCitadelStatus(grid)`** — `OrdersGrid`의 선택 입력 `fortifications`(완공 방벽 `'rampart'` / 성문 `'gate'`, 없으면 `'none'`)와 `hatchIndex`를 쓴다.
  - **바깥 칸(`outsideCitadelMask`)**: 격자 가장자리의 **성채가 아닌** 칸에서 시작해, 성채가 아닌 칸만 4방향(상→좌→우→다)으로 넓힌 칸 = `1`. 성채 칸과 내부 칸 = `0`. 성채가 하나도 없으면 모든 칸이 바깥(`1`)이다.
  - `sealed` = 성채 칸이 1개 이상이고 `hatchIndex`가 격자 안이며 `outsideCitadelMask[hatchIndex] === 0`.
  - `sealedWithoutGate` = `sealed`이고, 바깥 칸(또는 격자 밖)과 4방향으로 맞닿은 완공 성문 칸이 0개다.
- **`ORD-81` 2단 자동 안전 구역** — `computeAutoSafeZone`·`refreshShelterZone`·`activateShelter`는 `computeCitadelStatus`를 먼저 본다.
  1. `sealed`이면 안전 구역 = `outsideCitadelMask === 0`인 **성채가 아닌 칸 전체**(성채 내부 전체). 성채 칸 자체와 **통행 불가 벽 칸(`tiles[i] === 'wall'`)**은 포함하지 않는다(2026-12-18 독립 검수 비차단 5 반영 — 서 있을 수 없는 칸).
  2. `sealed`가 아니면(미완성·돌파) 기존 `ORD-40`~`44`의 실내 + 문 + 최소 1칸 연결 통로 폴백을 그대로 쓴다.
  - 월드는 건물 레이어 변경(`dirtyFlags.safeZone`)의 2단계 재계산에서 대피령 활성 여부와 무관하게 `safeZone`을 갱신한다. 방벽/성문이 파괴되어 `sealed`가 깨지는 그 틱에 2단계 폴백으로 바뀐다.
- **`ORD-82` "성문 없음" 경고** — `sealedWithoutGate`가 참이면 UI 상태 경고 칩(노란색, 길게 누르기 툴팁, 닫을 수 없음)을 노출한다. 이 값은 통행·길찾기·대피 실행에 쓰지 않는다(경고 전용).
- **`ORD-83` `outsideCitadelMask` 용도 제한** — 이 마스크는 ① 2단 대피령의 단계 판정, ② `ORD-82` 경고 판정에만 쓴다. 정착민 이동 차단은 `MAP-80` `computeColonistExitBlocked`(성문 경유)가 전담한다. `arch.test.ts`가 `sim/orders` 밖에서 이 마스크를 통행 판정에 쓰지 않는지 잠근다.
- **`buildOrdersGrid` 확장** — 완공 `building` 레이어 구조물의 `fortification` 속성을 `fortifications` 배열로, `map.hatchIndex`를 `hatchIndex`로 채운다(기존 `wall`/`door`/`open` 분류 불변).
