# `ORD` — 사령관 프로토콜 (비상령 · 배급령 오버라이드) 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `ORD` |
| 상태 | **초안** — GDD v0.9 확장분(배급령 5번째 축, 절전령 예외 확장, 전투 소집 세부)이 머지된 코드(PR #2)에 없어 확정 불가 |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 2-6 (사령관 프로토콜), 2-5 (일과표·작업 순서), 3-4 조각 ⑤ (배급 정책), 3-5 (전투 사물함 환복), 4-2-1 (정문), 4-2-6 (진형 스탬프), 5-2 · 5-8 (패널·개별 징집 토글) |
| 코드 | `src/sim/orders/` (`types.ts` 계약, `state.ts`·`emergencyWork.ts`·`powerSaving.ts`·`battleFormation.ts`·`shelter.ts` 구현, `orders.test.ts` 38개), 설정 `src/data/ordersConfig.ts` |
| 관련 미결 질문 | [`OQ-010`](OPEN_QUESTIONS.md#oq-010), [`OQ-011`](OPEN_QUESTIONS.md#oq-011), [`OQ-012`](OPEN_QUESTIONS.md#oq-012), [`OQ-016`](OPEN_QUESTIONS.md#oq-016)~[`OQ-018`](OPEN_QUESTIONS.md#oq-018), [`OQ-113`](OPEN_QUESTIONS.md#oq-113), [`OQ-312`](OPEN_QUESTIONS.md#oq-312), [`OQ-314`](OPEN_QUESTIONS.md#oq-314) |

---

## 1. 범위

- **포함:** 비상령 4종의 상태 전이와 결과 계산 — 비상 근무(일과 프리셋 전환·복원), 절전령(스위치 차단 예약 목록), 전투 대형 소집(평시 프리셋·소집 배치·수동 조정), 기지 내 대피(자동 안전 구역 계산·수동 고정). 활성 비상령 목록.
- **GDD v0.9에는 있으나 아직 범위에 없음:** 배급령 오버라이드(특식/생존), 전투복장 환복, 즉시 소집, 개별 징집 토글, 정문 연동 → §4-1 `⚠ 미결` 규칙.
- **제외 (다른 도메인 소관):**
  - 예약된 스위치를 **누가 언제 끄러 가는가**, 배치 위치로의 이동, 안전 구역 밖 활동 제한의 실행 → `AI`
  - 일과 프리셋의 24시간 배치 내용 → `AI`(일과표, `OQ-113`)
  - 전력 부족 시 최원거리 순차 차단 → `PWR`
  - 정착민 개인 식량 정책(특식/정량/절식) → `FOOD`
  - 환자(중상자) 판정 → `HLT` 결과를 통합 계층이 `isPatient`로 번역 (`OQ-312`)
- **경계 입력:** 현재 일과 프리셋 ID, 전기 설비 목록(`id`, `kind`), 소집 후보(`id`, `isPatient`), 구조 격자(`open`/`wall`/`door`).
- **경계 출력:** 적용할 일과 프리셋, 스위치 OFF 예약 목록, 정착민별 배치 타일, 안전 구역 타일 목록, 활성 비상령 목록.

## 2. 적용 아키텍처 패턴

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | 구현 파일은 `./types` 외 import 없음 (건강·전력망·맵 모듈과 결합하지 않음) |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | `OrdersGrid`·`ScheduleState`·`PowerDevice`·`MusterCandidate`만 받는다. 호출자가 자기 상태를 이 스냅샷으로 번역한다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 모든 함수는 새 객체 반환. 카테고리·예외 설비 종류·비상 프리셋 ID는 `OrdersConfig` 주입 |
| [`ARCH-04`](../ARCHITECTURE.md) 주기 분리 | 안전 구역은 구조 변경 시(Dirty)에만 재계산 (`refreshShelterZone`) |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | 비상령 조작은 1단계(Command 반영), 안전 구역 재계산은 2단계(Dirty) — §4-2 |
| [`ARCH-08`](../ARCHITECTURE.md) 예약 잠금표 | 절전령은 "스위치 OFF 예약"을 만들 뿐이며, 작업 예약·잠금은 `AI`가 `ARCH-08`로 처리 |
| [`ARCH-09`](../ARCHITECTURE.md) 4방향 고정 순서 | 안전 구역 flood fill·BFS 이웃 순서 `상 → 좌 → 우 → 하` |
| [`ARCH-10`](../ARCHITECTURE.md) Flood Fill + Multi-Source BFS | 실내 판정(외곽 flood fill)과 건물 간 통로(다중 출발 BFS). row-major 정렬 `y * width + x` |
| [`ARCH-12`](../ARCHITECTURE.md) Command | 모든 비상령 조작은 향후 `SimCommand`로 직렬화 대상 (미구현). 비상령 칩 표시(GDD 5-8)는 `getActiveOrders`를 읽는다 |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | 상태는 배열·평면 객체만 사용 (`Map`/`Set`은 함수 내부 임시 계산에만 사용) |

## 3. 최소 상태 계약

> 정식 정의: `src/sim/orders/types.ts`.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `OrderId` / `ORDER_IDS` | `emergencyWork` 비상 근무 · `powerSaving` 절전령 · `battleFormation` 전투 대형 소집 · `shelter` 기지 내 대피 (보고 순서 고정) | — | — |
| `EmergencyWorkState` | `active`, `previousPresetId`(활성 직전 프리셋, 비활성 시 `null`) | — | 저장 |
| `PowerSavingState` | `active`, `manualOnExemptions`(활성 중 수동 ON 예약된 설비 ID, 등록 순서·중복 없음, 비활성 시 빈 배열) | — | 저장 |
| `SwitchReservation` | `{ deviceId, target: 'off' }` 물리 스위치 조작 요청 | — | 파생 (요구 목록) |
| `BattleFormationState` | `preset`(평시 고정 프리셋, 정착민당 슬롯 ≤ 1), `active`, `deployment`(소집된 정착민과 현재 타일, 비활성 시 빈 배열) | 타일 좌표 | 저장 |
| `ShelterState` | `active`, `mode`(`auto`/`manual`), `safeZone`(중복 없음, row-major 정렬, 비활성이어도 유지) | 타일 좌표 | 저장 |
| `OrdersGrid` | `width`, `height`, `tiles`(row-major, `open` 통행·`wall` 불통·`door` 통행하지만 실내를 닫음) | 타일 | 입력 |
| `TilePos` | `x` 오른쪽 증가, `y` 아래쪽 증가 | 타일 | — |

## 4. 규칙

### 4-1. 규칙 목록

#### 공통

- **`ORD-01` 사령관 프로토콜 구성** — 단일 패널에 비상령 4종(비상 근무·절전령·전투 대형 소집·기지 내 대피)과 식량 배급 일괄 오버라이드(특식 배급령·생존 배급령)를 통합한다 (패널 큰 버튼 6개).
  - 출처: `GDD §2-6`, `§5-8` · 상태: 비상령 4종만 구현. 배급령은 `⚠ 미결 → OQ-010`
- **`ORD-02` 카테고리** — 비상 근무 = 노동(`labor`), 절전령 = 전력(`power`), 전투 대형 소집 = 전투(`combat`), 기지 내 대피 = 생존(`safety`).
  - 출처: `GDD §2-6` · 상태: 구현 (`config.categories`). 배급령의 식량 카테고리는 `OQ-010`
- **`ORD-03` 활성 목록 보고 순서** — 활성 비상령을 `ORDER_IDS` 고정 순서로 보고한다 (상단 바 비상령 칩, GDD §5-8).
  - 출처: `해석(PR #2)` · 상태: 구현 `getActiveOrders`
- **`ORD-04` 비상령 독립성** — 비상령끼리 상호 배타 규칙은 없다. 각각 독립적으로 켜고 끈다.
  - 출처: `해석(PR #2)` (GDD에 배타 규칙 없음) · 상태: 구현
- **`ORD-05` 초기 상태** — 모든 비상령 비활성, 전투 프리셋·배치·안전 구역 비어 있음, 안전 구역 모드 `auto`.
  - 출처: `해석(PR #2)` · 상태: 구현 `createOrdersState`

#### 비상 근무 (노동)

- **`ORD-10` 활성** — 현재 일과 프리셋을 기억하고, 일과표를 **비상 근무 프리셋**(수면 최소화·오락 제거)으로 전환한다.
  - 출처: `GDD §2-6`, `§2-5` (일과표 3종 프리셋) · 상태: 구현 `activateEmergencyWork`. 프리셋의 시간 배치는 `OQ-113`
- **`ORD-11` 중복 활성** — 이미 활성이면 상태·일과표 불변 (기억한 프리셋을 비상 프리셋으로 덮어쓰지 않음).
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-12` 해제** — 활성 직전에 기억한 프리셋으로 **항상** 복원한다 (활성 중에 사용자가 일과표를 바꿨어도). 비활성 상태에서 해제하면 불변.
  - 출처: `해석(PR #2, 사용자 승인)` · 상태: 구현 `deactivateEmergencyWork`

#### 절전령 (전력)

- **`ORD-20` 차단 예약** — 활성화하면 예외가 아닌 **모든 전기 설비**에 스위치 OFF 예약을 건다 (입력 설비 순서대로).
  - 출처: `GDD §2-6` · 상태: 구현 `activatePowerSaving`, `getPowerSavingReservations`
- **`ORD-21` 예외 설비** — 온도 설비(냉방기 `cooler`, 난방기 `heater`)는 차단하지 않는다.
  - 출처: `GDD §2-6`, Block 1 소비표 ("절전령 시 유지") · 상태: 구현
  - v0.9 확장 예외(정화망 교란기, 자체 동력 무전력 포탑류)는 미반영 → `⚠ 미결 → OQ-011`
- **`ORD-22` 물리 차단 (원격 차단 없음)** — 예약만으로 설비가 꺼지지 않는다. 정착민이 최우선 숨은 작업(작업 순서상 "치료" 다음·"조리" 앞)으로 이동해 스위치를 직접 끈다.
  - 출처: `GDD §2-6`, `§2-5` · 상태: 예약 생성만 구현. 실행은 `AI` 소관
- **`ORD-23` 수동 ON 예약 예외** — 절전령 **활성 중** 사용자가 수동 ON 예약한 설비는 해제될 때까지 차단 대상에서 빠진다. 같은 설비의 중복 등록은 무시한다. **비활성 중** 수동 ON 예약은 예외가 되지 않는다.
  - 출처: 수동 ON 예약 가능은 `GDD §2-6` / 중복 무시·비활성 중 무효는 `해석(PR #2)` · 상태: 구현 `registerManualOnReservation`
- **`ORD-24` 중복 활성** — 이미 활성이면 상태 불변, 새 예약 없음.
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-25` 해제** — 비활성으로 돌리고 수동 ON 예외 목록을 비운다. 차단했던 설비를 다시 켜는 ON 예약은 **만들지 않는다**.
  - 출처: `해석(PR #2)` (계약상 기본값, 사용자 승인 기록 없음) · `⚠ 미결 → OQ-017`
- **`ORD-26` 현재 요구 조회** — 비활성이면 빈 목록. 활성이면 `ORD-20`·`ORD-21`·`ORD-23`을 적용한 OFF 예약 목록 (설비 목록이 바뀌면 다시 호출).
  - 출처: `해석(PR #2)` · 상태: 구현

#### 전투 대형 소집 (전투)

- **`ORD-30` 단일 고정 프리셋** — 프리셋은 1개뿐이다. 평시에 정착민별 킬존 방어 타일을 지정한다. 정착민당 슬롯은 최대 1개이며, 재지정하면 목록 위치를 유지한 채 타일만 바뀐다. 슬롯 삭제 가능. 프리셋 편집은 소집 상태·배치를 바꾸지 않는다.
  - 출처: 프리셋 1개 고정·킬존 타일은 `GDD §2-6` / 목록 위치 유지는 `해석(PR #2)` · 상태: 구현 `assignFormationSlot`, `clearFormationSlot`
- **`ORD-31` 소집** — 원터치로 전원 징집해 지정 위치에 배치한다. **제외:** 환자(중상자), 미배정 신규 인원(= 프리셋에 슬롯이 없는 정착민). 후보 입력 순서대로 배치하며, 프리셋에 있지만 후보 목록에 없는 정착민은 무시한다.
  - 출처: `GDD §2-6` / "미배정 = 슬롯 없음"은 `해석(PR #2, 사용자 승인)` · 상태: 구현 `musterBattleFormation`. 환자 판정 기준은 `OQ-312`
- **`ORD-32` 소집 후 개별 미세 조정** — 소집 중 배치된 정착민의 타일을 손으로 바꿀 수 있다. 프리셋은 바뀌지 않는다. 비활성이거나 배치되지 않은 정착민이면 불변.
  - 출처: `GDD §2-6` ("개별 정착민 미세 조정 지원") · 상태: 구현 `repositionDeployedColonist`
- **`ORD-33` 소집 중 재소집** — 이미 활성이면 불변 (수동 조정 위치 유지).
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-34` 해제** — 배치를 비우고 프리셋은 유지한다. 다음 소집은 프리셋 위치에서 다시 시작한다.
  - 출처: `해석(PR #2)` · 상태: 구현 `dismissBattleFormation`
- **`ORD-35` 소집 중 프리셋 편집** — 이미 배치된 정착민의 위치는 움직이지 않는다.
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-36` 전투복장 자동 환복** — 정착민별 전투복장 프리셋을 지정해 두면 소집 시 **전투 사물함(1×1) 경유 자동 환복 → 지정 위치 배치**.
  - 출처: `GDD §2-6`, `§3-5` · 상태: **미구현** → `⚠ 미결 → OQ-012`
- **`ORD-37` 급습·야전 즉시 소집** — 급습·야전 시에는 환복을 생략하고 즉시 소집한다.
  - 출처: `GDD §2-6` · 상태: **미구현** (발동 조건 미정) → `⚠ 미결 → OQ-012`
- **`ORD-38` 개별 징집/해제 토글** — 정착민 선택 시트에 `[개별 징집 / 해제]` 토글 1개를 보조로 둔다 (사냥 중 곰 반격, 부상자 후송, 1명 위치 미세 조정).
  - 출처: `GDD §2-6`, `§5-2` · 상태: **미구현** → `⚠ 미결 → OQ-012`
- **`ORD-39` 정문 연동** — 폐쇄 기지는 정문 미지정 시 전투 소집을 차단·안내하고, 소집 시 정문 외 외곽 문을 자동 봉쇄한다. 정문 지정 시 1·2·3열 슬롯을 자동 생성하고 역할별 자동 배정한다(진형 스탬프).
  - 출처: `GDD §4-2-1`, `§4-2-6` · 상태: **미구현** → `⚠ 미결 → OQ-018`

#### 기지 내 대피 / 외출 금지 (생존)

- **`ORD-40` 자동 안전 구역 구성** — 벽으로 둘러싸인 실내 타일 전체 + 건물 사이를 잇는 최소 1칸 연결 통로.
  - 출처: `GDD §2-6` · 상태: 구현 `computeAutoSafeZone`
- **`ORD-41` 실내 판정** — 격자 가장자리의 모든 `open` 타일에서 출발해 `open` 타일로만 4방향 flood fill한 영역을 "외부"로 하고(`wall`·`door`가 막음), 외부가 아닌 `open` 타일을 실내로 본다. 벽에 틈이 있으면 그 안쪽은 실내가 아니다.
  - 출처: "벽으로 둘러싸인"은 `GDD §2-6` / 알고리즘은 `해석(PR #2)` + `ARCH-10` · 상태: 구현
  - GDD Block 1의 실내 정의(지붕 덮임 75% 이상)와 다르다 → `⚠ 미결 → OQ-016`
- **`ORD-42` 문** — 문은 통행 가능하지만 벽처럼 실내를 닫는다. 실내 타일에 4방향으로 붙은 문은 건물 타일로서 안전 구역에 포함된다.
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-43` 건물 단위** — 건물 = (실내 + 실내에 붙은 문) 타일의 4연결 요소. 내부 문으로 이어진 방들은 하나의 건물이다. 건물 순서는 각 건물의 가장 작은 row-major 인덱스 순.
  - 출처: `해석(PR #2)` · 상태: 구현
- **`ORD-44` 건물 간 통로** — 첫 건물을 연결 집합으로 두고, 연결되지 않은 건물이 남아 있는 동안 반복한다: 연결 집합의 모든 타일(이미 추가된 통로 포함)을 row-major 오름차순 시드로 한 다중 출발 BFS를 이웃 순서 `상 → 좌 → 우 → 하`로 돌려, 처음 만난 미연결 건물까지의 경로(시드 제외, 확장 중인 타일 포함)를 통로로 추가하고 그 건물을 연결한다. BFS가 통과할 수 있는 타일: 격자 안 · `wall` 아님 · 건물 타일 아님 · 미방문. 어떤 건물에도 닿지 못하면 중단하고, 닿지 못한 건물은 안전 구역에 포함하되 통로를 주지 않는다.
  - 출처: "최소 1칸 통로"는 `GDD §2-6` / "1칸 폭 최단 경로 + 건물 3개 이상은 탐욕적 근사(Prim식), 전역 최소(Steiner) 아님"은 `해석(PR #2)` + `ARCH-09`·`ARCH-10` · 상태: 구현
- **`ORD-45` 갱신 시점** — 자동 모드의 안전 구역은 건물 구조가 바뀔 때(Dirty) 재계산한다. 대피령이 비활성이어도 평시에 갱신해 둔다.
  - 출처: GDD "실시간 갱신"(§2-6)을 `ARCH-04` Dirty 갱신으로 옮김 — `해석(PR #2)` · 상태: 구현 `refreshShelterZone`
- **`ORD-46` 수동 고정 (영구)** — 사용자가 안전 구역을 **한 번이라도** 수정(타일 추가 또는 삭제)하면 그 즉시 `manual` 모드로 바뀌고, 이후 자동 재계산이 절대 덮어쓰지 않는다. `auto`로 되돌아가는 경로는 없다. 실제로 바뀐 타일이 없는 편집도 수정으로 친다. 수동 편집은 격자 검증을 하지 않으며 결과는 중복 제거·row-major 정렬한다.
  - 출처: 1회 수정 → 고정은 `GDD §2-6` / 무변화 편집 포함·검증 없음·정렬은 `해석(PR #2)` · 상태: 구현 `addSafeZoneTiles`, `removeSafeZoneTiles`
- **`ORD-47` 활성·해제** — 활성화 시 `auto`면 구역을 다시 계산하고 `manual`이면 유지한다. 해제 시 구역과 모드는 유지한다. 이미 활성인데 활성화하거나 비활성인데 해제하면 불변.
  - 출처: `해석(PR #2)` · 상태: 구현 `activateShelter`, `deactivateShelter`
- **`ORD-48` 활동 반경 제한의 실행** — 대피령 활성 중 정착민의 활동 반경을 안전 구역 내부로 제한한다. 이미 구역 밖에 있는 정착민·구역 밖 작업의 처리는 GDD에 없다.
  - 출처: `GDD §2-6` · 상태: orders 범위 밖(`AI`), 세부 → `OQ-314`

#### 배급령 오버라이드 (식량) — 미구현

- **`ORD-50` 특식 배급령** — 위기·전투 시 원터치로 전원 개인 식량 정책을 특식으로 일괄 덮어쓴다.
- **`ORD-51` 생존 배급령** — 원터치로 전원 개인 식량 정책을 절식으로 일괄 덮어쓴다.
- **`ORD-52` 해제 시 복귀** — 해제하면 기존 개인 설정으로 즉시 복귀한다.
  - 출처: `GDD §2-6`, `§3-4` 조각 ⑤, `§5-8` · 상태: **미구현** → `⚠ 미결 → OQ-010` (두 배급령의 상호 배타, 상태 표현, 카테고리)

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 | 비고 |
|---|---|---|---|
| `activate*` / `deactivate*`, `registerManualOnReservation`, `assignFormationSlot`, `clearFormationSlot`, `musterBattleFormation`, `repositionDeployedColonist`, `dismissBattleFormation`, `addSafeZoneTiles`, `removeSafeZoneTiles` | 1 (입력 반영) | 해당 `Command`가 들어온 틱 | 같은 틱 복수 Command는 도착 순서(FIFO)로 적용 — `해석(이 명세)` |
| `refreshShelterZone` (→ `computeAutoSafeZone`) | 2 (Dirty 재계산) | 벽·문 구조가 바뀐 뒤 첫 틱 | 방 판정과 같은 Dirty 플래그 (`ARCH-04`) |
| `getPowerSavingReservations` | 3 (AI 의사결정)에서 소비 | 절전령 활성 중 설비 목록이 바뀔 때 | `AI`가 OFF 예약을 숨은 최우선 작업으로 변환 |
| `deployment` 읽기 | 3 (AI 의사결정)에서 소비 | 소집 중 매 틱 | `AI`가 배치 타일을 이동 목표로 사용 |
| `getActiveOrders` | 6 이후 UI 읽기 | 매 프레임 가능 | 읽기 전용 (`ARCH-01`) |

### 4-3. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 같은 틱: 안전 구역 수동 편집 Command + 구조 변경(Dirty) | 1단계 편집으로 `manual` 전환 → 2단계 재계산이 덮어쓰지 않음 | `ORD-46`, `ARCH-06` 순서 |
| 같은 틱: 대피령 활성화 Command + 구조 변경(Dirty) | 1단계 활성화는 그 시점 격자로 계산 → 2단계에서 `auto`면 새 구조로 다시 계산 | `ORD-45`, `ORD-47`, `ARCH-06` |
| 절전령 OFF 예약 대상 + 수동 ON 예약 | 수동 ON 예외가 이긴다 (해제 시까지) | `ORD-23` |
| 절전령 예외 종류(냉·난방기) + 수동 ON 예약 | 원래 차단 대상이 아님 — 예외 목록에는 등록되나 결과 동일 | `ORD-21`, `ORD-23` |
| 소집 후보가 환자 + 프리셋 슬롯 있음 | 환자 제외가 이긴다 | `ORD-31` |
| 소집 중 수동 조정 + 재소집 Command | 재소집 무시, 수동 위치 유지 | `ORD-33` |
| 절전령 OFF 예약 + `PWR` 전력 부족 자동 차단 | 서로 독립. orders는 전력망을 모른다 — 상호작용은 `PWR` 명세에서 정한다 | `ARCH-02` |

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
| 비상령 카테고리 | `[F]` | `labor` / `power` / `combat` / `safety` | — | `categories` | §2-6 "노동 / 전력 / 전투 / 생존" |
| 절전령 예외 설비 종류 | `[F]` + `⚠ 미결 → OQ-011` | `cooler`, `heater` | — | `powerSaving.exemptDeviceKinds` | §2-6 v0.9: + 정화망 교란기, 자체 동력 무전력 포탑류 |
| 비상 근무 프리셋 ID | 이름 자리표시자 (수치 아님) | `'emergencyWork'` | — | `emergencyWork.presetId` | 일과표 도메인의 실제 프리셋 ID와 맞춰야 함 (`OQ-113`) |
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
| 절전령: 무전력 설비(포탑 ⚡0)가 설비 목록에 섞여 들어옴 | 계약상 호출자는 전기 설비만 넘긴다. 섞여 들어오면 OFF 예약이 생긴다 | 계약, `OQ-011` | ❌ 미커버 |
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

## 9. 수용 테스트 목록

파일: `src/sim/orders/orders.test.ts`

| 규칙 ID | 테스트 (`describe` › `it`) | 상태 |
|---|---|---|
| `ORD-02`, `ORD-21` | `contract & config` › `module implements OrdersApi and default config matches the confirmed spec` | ✅ |
| `ORD-05` | `aggregate state` › `createOrdersState starts with every order inactive` | ✅ |
| `ORD-03`, `ORD-04` | `aggregate state` › `getActiveOrders lists active orders in fixed ORDER_IDS order` | ✅ |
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
| `ORD-25`, `ORD-26` | `2. power saving (power)` › `deactivation clears exemptions; an inactive order demands no cutoff` | ✅ (`ORD-25`는 `OQ-017`) |
| `ARCH-03` | `2. power saving (power)` › `does not mutate inputs` | ✅ |
| `ORD-30` | `3. battle formation muster (combat)` › `peacetime preset: one slot per colonist, re-assigning replaces the tile in place` | ✅ |
| `ORD-31` | `3. battle formation muster (combat)` › `muster drafts everyone with a slot to their kill-zone tile, skipping patients and unassigned recruits` | ✅ |
| `ORD-32`, `ORD-33` | `3. battle formation muster (combat)` › `after muster a deployed colonist can be moved by hand; the preset stays fixed` | ✅ |
| `ORD-32` | `3. battle formation muster (combat)` › `cannot reposition colonists that are not deployed, or before muster` | ✅ |
| `ORD-34` | `3. battle formation muster (combat)` › `dismiss clears the deployment but keeps the preset; the next muster starts from the preset again` | ✅ |
| `ORD-35` | `3. battle formation muster (combat)` › `editing the preset while mustered does not move deployed colonists` | ✅ |
| `ARCH-03` | `3. battle formation muster (combat)` › `does not mutate inputs` | ✅ |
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
| `ORD-01`, `ORD-36`~`ORD-39`, `ORD-48`, `ORD-50`~`ORD-52` | — | ⚠ 미결 (결정 전 테스트 작성 보류) |
| `ORD-22` | — (실행은 `AI` 통합 테스트 대상) | ❌ 미커버 |

## 10. 미결 사항

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| [`OQ-010`](OPEN_QUESTIONS.md#oq-010) | 5번째 축 배급령 오버라이드 미구현 (상호 배타·상태 표현·카테고리) | `ORD-01`, `ORD-02`, `ORD-50`~`ORD-52` |
| [`OQ-011`](OPEN_QUESTIONS.md#oq-011) | 절전령 예외 확장 (정화망 교란기·무전력 포탑) | `ORD-21` |
| [`OQ-012`](OPEN_QUESTIONS.md#oq-012) | 전투 소집: 사물함 환복 vs 즉시 소집, 개별 징집 토글 | `ORD-36`~`ORD-38` |
| [`OQ-016`](OPEN_QUESTIONS.md#oq-016) | 안전 구역 "실내" 정의: 벽 폐쇄 vs 지붕 75% | `ORD-41` |
| [`OQ-017`](OPEN_QUESTIONS.md#oq-017) | 절전령 해제 시 차단 설비 복구 여부 | `ORD-25` |
| [`OQ-018`](OPEN_QUESTIONS.md#oq-018) | 정문 미지정 시 소집 차단·외곽 문 봉쇄·진형 스탬프 | `ORD-39` |
| [`OQ-113`](OPEN_QUESTIONS.md#oq-113) | 일과표 3종 프리셋의 24시간 배치 | `ORD-10` |
| [`OQ-312`](OPEN_QUESTIONS.md#oq-312) | 환자(`isPatient`) 판정 기준 | `ORD-31` |
| [`OQ-314`](OPEN_QUESTIONS.md#oq-314) | 대피령 중 구역 밖 정착민·작업 처리 | `ORD-48` |
