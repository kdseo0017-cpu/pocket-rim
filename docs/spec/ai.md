# `AI` — 자율 작업 우선순위 · 일과표 · 욕구 선점 계층 · 스킬/재능/직업 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `AI` ([`README.md`](README.md) §3 등록) |
| 상태 | **초안 (2주차 W2-3 `1A` 완료, 2026-12-04)** — `WLD-110` 선점 계층 개정(보정 3건) · 일과표 4종(`OQ-113`) · 스킬/열정/직업 전면 개편(`OQ-104` 최종 확정안) · 허브 UI(`P1a-05` · `UX-02`) · `Save v7` 반영 완료 (클로드 역방향 검수 대기) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 2-1(7대 스킬), Block 2-5(작업 11종·우선순위 1~4·일과표 24시간), Block 5-10(관리 허브) |
| 코드 | `src/sim/ai/` (예정: 일과·선점 판정·정착민 스킬/재능/직업 생성·XP/감쇠 순수 함수), `src/sim/world/` (`create.ts`·`jobs.ts`·`actions.ts`·`commands.ts`·`step.ts`·`save.ts` 연동), `src/data/aiConfig.ts` · `src/data/workConfig.ts`, `src/ui/hub/` (`P1a-05`) |
| 관련 미결 질문 | 결정 완료: [`OQ-104`](OPEN_QUESTIONS.md#oq-104)(2026-12-04 전면 개편 최종안), [`OQ-105`](OPEN_QUESTIONS.md#oq-105)(0~12레벨 확장), [`OQ-111`](OPEN_QUESTIONS.md#oq-111)(소방 자리 예약·모바일 숨김), [`OQ-113`](OPEN_QUESTIONS.md#oq-113)(일과표 4종 프리셋) |

---

## 1. 범위

- **포함 (`W2-3`):**
  - 일과표 4종 프리셋(`standard` · `nightShift` · `conserve` · `emergencyWork`)의 24시간 슬롯 배치와 시간대별 행동 규칙(`AI-01`~`AI-05`).
  - 정착민별 작업 우선순위 변경(`setWorkPriority`) 및 일과 프리셋 전환(`setSchedulePreset`) 명령(`AI-10`~`AI-11`).
  - **`WLD-110` 욕구 선점 계층 개정 + 검수 보정 3건**(`AI-20`~`AI-24`): 0층~3층 다계층 우선순위, 수면 100% 완충 잠금(비상 위급 수면 ≥25 탈출), 소프트 선점 마무리 보호 6종, 전 정책 치명 식사 기상(절식 23h 준수), 식량 부재 시 순수 폴백.
  - **스킬 `0~12레벨` · 재능 3단(`none` / `passion ★` / `genius ✨`) · 8버킷 직업 생성 파이프라인 · 12칸 XP · 감쇠(`-15/-40 XP/h`, 작업 중 면제) · 천재 단점 슬롯 예약**(`AI-30`~`AI-35`, `OQ-104` 최종 확정안).
  - 관리 허브 `P1a-05`(정착민`[개인 · 작업 · 일과]` · 물자`[재고]`) 및 좌상단 식량 지표 탭 `UX-02` 연결(`AI-40`~`AI-43`), `W2-2` 비차단 UI 정리 2건.
  - `Save v7` 마이그레이션(`WLD-87`) 및 `W2-2` `v6` 실세이브 회귀(`fixtures/week2_2-v6-save.json`).
- **제외 (2주차 절단선 및 후속 PR 분리):**
  - **게임 시작 화면 리롤 UI (`3명 일괄 리롤 + 최대 1명 잠금`):** `W2-3` 본 PR에서 분리하여 별도 소형 UI PR로 구현한다(디렉터 확정 2026-12-04; 시뮬 생성 파이프라인은 `W2-3`에 포함).
  - **천재 단점 특성의 실제 효과:** 특성 시스템 도입 전이므로 `W2-3`에서는 단점 ID 슬롯(`flawTraitId`)만 생성·저장·표시하고 효과 적용은 특성 시스템 도입 시 연결한다(디렉터 확정 2026-12-04).
  - 작업 자동 최적화 · 오락 세부 활동/설비 · 몰입(Flow) · 정신 붕괴 행동 · 24시간 개별 칸 커스텀 편집 (4주차).
  - 소방 실제 작업 (`WorkType` 1번 자리 유지, 모바일 UI 숨김 — `OQ-111`).
  - 기초 연구 12노드(`RES`) · 무드 합산(`MOOD`) · 허브 연구/생산 탭 (`W2-4`).
  - 3주차 전투 징집(`0층`) · 환자/지혈(`1-1`) · 비상령 `ORD-10` 전역 토글 UI (`P1b`).
- **경계 입력/출력:**
  - 일과·선점: 입력 = 욕구·건강·일과 프리셋·현재 시각(`getGameTime`)·현재 작업·음식 가용 여부 → 출력 = 선점 계층 판정(`PreemptDecision`), 마무리 보호 여부, 일과 슬롯.
  - 스킬·생성: 입력 = `mapGen`(시작) / `storyteller`(합류) 난수 스트림, `AiConfig` → 출력 = `GeneratedColonistProfile`(직업 버킷·직업명·나이·7대 스킬·재능·단점 슬롯), 갱신된 `Skills`·`SkillXp`·`workedSkillsThisHour`.

---

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) | `src/sim/ai/`는 순수 함수 모듈(DOM·렌더·저장소 미참조, `world`에 역의존 금지) |
| [`ARCH-02`](../ARCHITECTURE.md) | `schedulePresetById` · `skillTalentsById` · `skillXpById` · `profileById` · `workedSkillsById` 정규화 테이블, `spawnColonist`/`removeColonist` 일괄 관리 |
| [`ARCH-03`](../ARCHITECTURE.md) | 입력 불변, 매 틱 순수 선점 검사(식량 부재 재평가 캐시 없음 — `AI-24`) |
| [`ARCH-04`](../ARCHITECTURE.md) | 24시간 일과 슬롯 = `WLD-16` `getGameTime(tick).hour`, 감쇠 = `needsMood` 매시 버킷(375틱, 오프셋 225) |
| [`ARCH-05`](../ARCHITECTURE.md) | 시작 정착민 생성 = `mapGen` 스트림(`generateMap` 직후 소비 → 맵 생성 시드 100% 보존), 합류 = `storyteller` 스트림 |
| [`ARCH-06`](../ARCHITECTURE.md) | ③단계 작업 할당 직전 다계층 선점(`AI-20`), ④단계 `work` 틱마다 XP 적립(`AI-33`), ②/⑤단계 `needsMood` 버킷에서 감쇠(`AI-34`) |
| [`ARCH-08`](../ARCHITECTURE.md) | 선점 중단·우선순위 0 전환 시 `cancelJob`(`WLD-51`)으로 예약 해제 불변식 유지 |
| [`ARCH-11`](../ARCHITECTURE.md) | 작업 속도(`WLD-46`)는 `0..12` 13칸 테이블 `skillSpeedByLevel`에서 파생(저장 금지) |
| [`ARCH-12`](../ARCHITECTURE.md) | `setWorkPriority` · `setSchedulePreset` 평면 JSON `SimCommand`, 실패 시 `commandRejected` |
| [`ARCH-13`](../ARCHITECTURE.md) | `Save v7` 평면 JSON, 구 세이브 기본값은 `fillSaveDefaults`(`WLD-84`) 표준 사용 |
| [`ARCH-15`](../ARCHITECTURE.md) | 모바일 44px 터치 판정 · 메뉴 라벨 4자 이하 · `viewport-audit` 20% 예산 유지 |
| [`ARCH-18`](../ARCHITECTURE.md) | 프리셋 24시간 표 · 직업 버킷 8종 · 12칸 XP 표 · 13칸 속도 표 · 감쇠율은 전부 `src/data/` 데이터 표로 관리 |

---

## 3. 최소 상태 계약

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `SchedulePresetId` | `'standard' \| 'nightShift' \| 'conserve' \| 'emergencyWork'` | 4종 | 저장 |
| `ScheduleSlot` | `'sleep' \| 'anything' \| 'work' \| 'recreation'` | 4종 | 파생(프리셋 + `hour`) |
| `SkillTalent` | `'none' \| 'passion' \| 'genius'` (`일반` / `★` / `✨`) | 3종 | 저장 |
| `SkillTalents` | `Readonly<Record<SkillId, SkillTalent>>` | 7대 스킬 | 저장 |
| `SkillXp` | `Readonly<Record<SkillId, number>>` (현재 레벨 내 누적 XP, `≥ 0`) | XP | 저장 |
| `OccupationBucketId` | `'constCraft' \| 'craftRes' \| 'resMed' \| 'medShoot' \| 'shootCook' \| 'cookPlant' \| 'plantConst' \| 'prodigy'` | 8종 | 저장 |
| `ColonistProfile` | `{ bucketId: OccupationBucketId \| null; occupationKey: string \| null; age: number \| null; flawTraitId: string \| null }` | 플레이버 + 단점 예약 슬롯 | 저장 |
| `WorldState.schedulePresetById` | 정착민별 일과 프리셋(희소: 없으면 `'standard'`) | `Record<ColonistId, SchedulePresetId>` | 저장 (v7~) |
| `WorldState.skillTalentsById` | 정착민별 7대 스킬 재능 등급 | `Record<ColonistId, SkillTalents>` | 저장 (v7~) |
| `WorldState.skillXpById` | 정착민별 7대 스킬 현재 레벨 내 XP | `Record<ColonistId, SkillXp>` | 저장 (v7~) |
| `WorldState.profileById` | 정착민별 직업 버킷·직업명 키·나이(플레이버)·천재 단점 슬롯 | `Record<ColonistId, ColonistProfile>` | 저장 (v7~) |
| `WorldState.workedSkillsById` | 직전 `needsMood` 버킷 이후 해당 정착민이 1틱 이상 작업한 스킬 목록(감쇠 면제용, 버킷 실행 시 비움) | `Record<ColonistId, readonly SkillId[]>` | 저장 (v7~) |
| `SleepJob.emergency` | 비상 프리셋 `1-3` 위급 수면 여부(`true`면 비수면 슬롯에서 `rest ≥ 25` 복귀 허용) | `boolean` (기본 `false`) | 저장 (v7~) |

---

## 4. 규칙

### 4-1. 일과표 4종 프리셋 (`OQ-113` · `AI-01`~`05`)

- **`AI-01` 4종 프리셋 24시간 배치 (`00..23`시, 1시간 단위 24칸 `[T]`):**
  | 프리셋 ID | 라벨 | 수면 (`sleep`) | 자유 (`anything`) | 작업 (`work`) | 오락 (`recreation`) | 합계 |
  |---|---|---|---|---|---|---|
  | `standard` | 표준 | `22~05` (8h) | `06, 12` (2h) | `07~11, 13~18` (11h) | `19~21` (3h) | 24h |
  | `nightShift` | 야간 | `10~17` (8h) | `18, 00` (2h) | `19~23, 01~06` (11h) | `07~09` (3h) | 24h |
  | `conserve` | 휴양 | `21~06` (10h) | `07, 11~12, 16` (4h) | `08~10, 13~15` (6h) | `17~20` (4h) | 24h |
  | `emergencyWork` | 비상 | `01~04` (4h) | 없음 (0h) | `05~00` (20h) | 없음 (0h) | 24h |
  - `emergencyWork` ID는 사령관 프로토콜 비상 근무(`ORD-10`, `ordersConfig.emergencyWork.presetId`)와 1:1 일치한다.
  - 출처: `OQ-113`(2026-11-30 · W2-2 2026-12-03 4프리셋 확장), 디렉터 확정(2026-12-04) · 상태: 초안
- **`AI-02` 현재 일과 슬롯 조회** — 실효 프리셋 = `world.schedulePresetById[id] ?? config.ai.defaultPreset` (`'standard'`). 현재 슬롯 = `config.ai.presets[preset][getGameTime(tick, config.world).hour]`.
  - 출처: `WLD-16`, `ARCH-04` · 상태: 초안
- **`AI-03` 수면 슬롯 (`sleep`)** — 현재 슬롯이 `sleep`이고 `needs.rest < sleepSlotStartBelow [T 75]`이면 일반 수면(`2-3`) 조건을 만족한다. 잠든 뒤에는 기존 `100%` 완충 잠금(`AI-21`, `NDS-11`)을 따른다.
  - 출처: 디렉터 확정(2026-12-04 `/grill-me` Q2) · 상태: 초안
- **`AI-04` 작업 슬롯 (`work`)** — 현재 슬롯이 `work`이면 일반 수면(`2-3`, `rest ≤ 25`)을 **억제**한다. 단, 위급 수면(`1-3`)과 식사(`1-2` · `2-1` · `2-2`)는 억제하지 않는다.
  - 출처: 디렉터 확정(2026-12-04 `/grill-me` Q2) · 상태: 초안
- **`AI-05` 오락 슬롯 (`recreation`)** — 2주차에는 오락 세부가 미구현(4주차 절단선)이므로, 현재 슬롯이 `recreation`이고 `needs.recreation < recreationSlotResumeWorkAt [T 90]`이면 **3층 일반 작업 배정을 중단하고 휴식**한다(작업 `null` → `WLD-101` `idle` → `NDS-04` `rest` 단계: 허기 소모 `0.70×`, 오락 게이지 `+2/h` 회복 `NDS-13`). 진행 중인 비보호 작업은 소프트 선점(`AI-23`)으로 중단한다. `recreation ≥ 90`이면 자유 슬롯(`anything`)처럼 3층 일을 수행한다.
  - 출처: 디렉터 확정(2026-12-04 `/grill-me` Q2), 2주차 절단선 · 상태: 초안

### 4-2. 명령 (`AI-10`~`11`, `WLD-12` 확장)

- **`AI-10` 작업 우선순위 변경 (`setWorkPriority`)** — `{ type: 'setWorkPriority', colonistId, workType, priority }`.
  - 거부 순서: `unknownColonist` → `invalidWorkType`(`WORK_TYPE_IDS`에 없음) → `invalidPriority`(정수 `0..4` 아님).
  - 성공 시 `workPrioritiesById[colonistId][workType] = priority`.
  - **즉시 반영 규칙:** `priority === 0`으로 바꾼 `workType`이 그 정착민이 현재 수행 중인 일반 일 작업의 작업 열과 일치하면, 즉시 `cancelJob`(`WLD-51`)으로 중단한다(다른 작업 열, 식사·수면·이동은 유지).
  - 출처: `GDD §2-5`, `ARCH-08`, `ARCH-12` · 상태: 초안
- **`AI-11` 일과 프리셋 변경 (`setSchedulePreset`)** — `{ type: 'setSchedulePreset', colonistId, preset }`.
  - 거부 순서: `unknownColonist` → `invalidSchedulePreset`(`SCHEDULE_PRESET_IDS`에 없음).
  - 성공 시 `schedulePresetById[colonistId] = preset`. (2주차는 프리셋 4종 1탭 전환만 제공, 24칸 개별 편집은 4주차 이후 검토 — 디렉터 확정 `/grill-me` Q3.)
  - 출처: `OQ-113`, 디렉터 확정(2026-12-04 `/grill-me` Q3) · 상태: 초안

### 4-3. `WLD-110` 욕구 선점 계층 개정 + 보정 3건 (`AI-20`~`24`)

- **`AI-20` 다계층 선점 우선순위** — 3단계 작업 할당 직전, 정착민별(`colonistIds` 순)로 위에서 아래로 평가한다. 플레이어 이동 명령(`move`)은 `0층`을 제외하고 선점하지 않는다(기존 `WLD-110` 유지).

  | 계층 | 명칭 | 발동 조건 | 선점 강도 | 수면 강제 기상 |
  |---|---|---|---|---|
  | `0층` | 불가 · 징집 | `incapacitated` · `dead` · (3주차 `drafted`) | 절대 | 예 |
  | `1-1` | 환자 · 지혈 | (3주차 자리 예약 — W2-3 미활성) | 강제 | 예 |
  | `1-2` | **치명 식사** | (`hunger === 0` OR (`malnutrition ≥ 0.40` AND `hunger < 15`)) AND 식사 가능(`AI-22`) AND 음식 있음 | **강제** | **예 (전 정책, 보정 ②)** |
  | `1-3` | **위급 수면** | 평시(`preset ≠ 'emergencyWork'`): `rest === 0` / 비상(`preset === 'emergencyWork'`): `exhaustion ≥ 0.85` | **강제** | — (수면 유지) |
  | `2-1` | **경고 식사** | `hunger < 15` AND `wantsToEat` AND 음식 있음 | **강제** | 아니오 |
  | `2-2` | **일반 식사** | `wantsToEat` AND 음식 있음 | **소프트 (`AI-23`)** | 아니오 |
  | `2-3` | **일반 수면** | `slot ≠ 'work'` AND (`rest ≤ 25` OR (`slot === 'sleep'` AND `rest < 75`)) | **소프트 (`AI-23`)** | — (수면 유지) |
  | `2-4` | **오락 휴식** | `slot === 'recreation'` AND `recreation < 90` | **소프트 (`AI-23`)** | 아니오 |
  | `3층` | 일반 작업 | `WLD-41`~`43` (우선순위 1~4 → 11종 순서 → 거리 → 인덱스) | 비선점 | 아니오 |

  - 출처: 디렉터 W2-3 확정 이관(`WLD-110` 개정안 + 보정 3건) + `/grill-me` Q2(2026-12-04) · 상태: 초안
- **`AI-21` 수면 `100%` 완충 잠금 (히스테리시스) 및 비상 위급 수면 탈출** — 일단 수면(`sleep` 작업 `sleep` 단계)에 들어가면 `rest ≥ 100`(`shouldWake`, `NDS-11`)이 될 때까지 수면을 유지한다. `0층` · `1-1` · `1-2`(치명 식사)만 수면을 강제 기상시킨다.
  - **비상 위급 수면 탈출:** `emergencyWork` 프리셋의 `1-3` 위급 수면으로 진입한 수면(`job.emergency === true`)은, 현재 슬롯이 `sleep`이 아닐 때 `rest ≥ emergencyWakeRestAt [F 25]`에 도달하면 수면을 종료하고 작업으로 복귀한다(현재 슬롯이 `sleep`이면 일반 수면과 동일하게 `100%`까지 완충).
  - 출처: 디렉터 W2-3 확정 이관(`WLD-110` 개정안) · 상태: 초안
- **`AI-22` 보정 ② — 치명 식사(`1-2`) 전 정책 기상 규칙** — `1-2` 치명 식사 조건(`hunger === 0` OR (`malnutrition ≥ 0.40` AND `hunger < 15`))에서는 **특식·정량·절식 모든 정책이 수면 중인 정착민을 강제 기상시켜 식사**할 수 있다(기존 `NDS-24` 절식 전용 기상 확장). 단, **절식(`ration`)은 마지막 식사 시작으로부터 `23h` 쿨다운(`NDS-22`)을 그대로 준수**한다. 수면 중 기상해 식사한 경우 식사 완료 시 `resumeSleep`으로 수면에 복귀한다(`WLD-106`).
  - 출처: 디렉터 W2-3 확정 이관(보정 ②) · 상태: 초안
- **`AI-23` 보정 ① — 소프트 선점(`2-2` · `2-3` · `2-4`) 마무리 보호** — 소프트 선점 계층이 발동했을 때, 정착민이 아래 6종·특정 단계를 수행 중이면 작업을 중단하지 않고 해당 단계가 끝날 때까지 보류한다(강제 선점 `1-2` · `1-3` · `2-1`은 보호를 무시하고 즉시 `cancelJob` 중단).
  | 보호 대상 작업 | 보호되는 조건 (단계) | 즉시 중단되는 단계 |
  |---|---|---|
  | `cook` | `fetched > 0 \|\| stage === 'work'` | 빈손 이동 중(`fetched === 0 && stage !== 'work'`) |
  | `repair` | `stage === 'work'` | 이동 중 |
  | `haul` | `stage === 'toStorage'` | 아이템 가지러 가는 중(`toItem`) |
  | `unload` | `stage === 'toSlot'` (보정 ①) | 해치로 가는 중(`toStorage`) |
  | `deliver` | `stage === 'toSite'` | 공급원으로 가는 중(`toStorage`) |
  | `refuel` | `stage === 'toSite'` | 공급원으로 가는 중(`toStorage`) |
  - 그 외 모든 작업(`build` · `harvest` · `sow` · `harvestCrop` · W2-4 `research` 등 진행도 보존 작업 및 위 6종의 빈손 이동 단계)은 소프트 선점 시 즉시 `cancelJob`으로 중단한다.
  - 출처: 디렉터 W2-3 확정 이관(보정 ①) · 상태: 초안
- **`AI-24` 보정 ③ — 식량 부재 시 순수 폴백 (캐시 금지)** — `1-2` · `2-1` · `2-2`에서 `chooseFood` 결과가 `null`(가용 음식 없음)이면, 별도의 주기적 재평가 캐시·쿨다운을 저장하지 않고 **매 틱 순수 검사**하며 즉시 하위 계층(`1-3` · `2-3` · `2-4` · `3층`)으로 폴백한다.
  - 출처: 디렉터 W2-3 확정 이관(보정 ③), `ARCH-03` · 상태: 초안

### 4-4. 스킬 `0~12레벨` · 재능 3단 · 8버킷 직업 생성 · XP/감쇠 (`OQ-104` 최종안 · `AI-30`~`35`)

- **`AI-30` 재능 3단계 및 작업 속도 확장 (`0~12레벨`, `OQ-105` 연동):**
  | 재능 (`SkillTalent`) | 표기 | XP 배율 | 성장 상한 (Cap) | 감쇠 시작 레벨 | 하락 정지 지점 |
  |---|---|---|---|---|---|
  | `'none'` (일반) | *(없음)* | `[F 1]` | `[F 6]` | 감쇠 없음 | — |
  | `'passion'` (열정) | `★` | `[F 2]` | `[F 9]` | `[F 8]` (`≥ 8`) | `8→7` 시 `7레벨 90%` (`⌊xpToNext[7] × 0.9⌋`) |
  | `'genius'` (천재) | `✨` | `[F 4]` | `[F 12]` | `[F 10]` (`≥ 10`) | `10→9` 시 `9레벨 90%` (`⌊xpToNext[9] × 0.9⌋`) |
  - **작업 속도 표 확장 (`WLD-46` · `workConfig.skillSpeedByLevel` 13칸 `0..12`):** 기존 공식 `0.20 + 0.16 × L`을 12레벨까지 연장 (`0: 0.20` · `5: 1.00` · `6: 1.16` · `9: 1.64` · `10: 1.80` · `11: 1.96` · `12: 2.12`).
  - **1막 스킬 허들 원칙:** 1막 필수 설비·제작의 `skillHurdle`은 전부 **`6레벨 이하`**로 제한한다(`7+` 허들은 선택 고급품 전용).
  - 출처: 디렉터 `OQ-104` 최종 확정안(2026-12-04) · 상태: 초안

- **`AI-31` 1단계 — 8버킷 완전 대칭 직업 & 초기 스킬 숫자 생성:**
  - `generateColonistProfile(rng, config)`: 시작 정착민은 `mapGen` 스트림(`generateMap` 직후 `c1, c2, c3` 순), 합류 정착민은 `storyteller` 스트림을 소비한다(시작 3명 간 인위적 분산 보정 없음).
  - **8개 버킷 (동일 가중치 `[T 10]`, 7대 스킬 완전 대칭: 각 스킬 주력 1곳 · 보조 1곳):**
    | 버킷 ID | 주력 | 보조 | `✨` / `✨✨` 확률 `[T]` | 직업명 키 풀 (`KO` 라벨) |
    |---|---|---|---|---|
    | `constCraft` | `construction` (`4~6`) | `crafting` (`2~4`) | `✨ 8%` | 현장 반장 · 목수 · 선박 용접공 · 시설 보수공 |
    | `craftRes` | `crafting` (`4~6`) | `research` (`2~4`) | `✨ 8%` | 기계 수리공 · 정밀 기술자 · 장비 개조가 · 철공소 장인 |
    | `resMed` | `research` (`4~6`) | `medicine` (`2~4`) | `✨ 8%` | 생태 조사원 · 현장 연구원 · 지질학자 · 토양 분석가 |
    | `medShoot` | `medicine` (`4~6`) | `shooting` (`2~4`) | `✨ 8%` | 야전 의무병 · 구조 대원 · 시골 의사 · 응급 간호사 |
    | `shootCook` | `shooting` (`4~6`) | `cooking` (`2~4`) | `✨ 8%` | 사냥꾼 · 산림 순찰대 · 밀렵 감시원 · 캠프 관리인 |
    | `cookPlant` | `cooking` (`4~6`) | `plants` (`2~4`) | `✨ 8%` | 식당 주방장 · 급식 조리사 · 제빵사 · 산장 관리인 |
    | `plantConst` | `plants` (`4~6`) | `construction` (`2~4`) | `✨ 8%` | 농장 일꾼 · 벌목꾼 · 온실 관리원 · 과수원지기 |
    | `prodigy` | 랜덤 1개 (**`1~2`**) | *(없음)* | `✨ 30%` · `✨✨ 6%` | 독학자 · 무명 도제 · 유랑 견습생 · 변방 이주민 |
  - **나머지 스킬 (`SKILL_IDS` 순 독립 추첨):**
    - **일반 직업 7종 (나머지 5개):** `[T 0: 45% · 1: 30% · 2: 15% · 3: 10%]`.
    - **원석형 (나머지 6개):** `[T 0: 50% · 1: 35% · 2: 15%]` (`3레벨` 제외 — 초반 순수 `0~2` 풋내기 체급 보장, 디렉터 최종 확정 2026-12-04).
  - **나이:** `[R 21~48 · 정수 균등]` 플레이버 숫자(노쇠 패널티 없음).
  - 출처: 디렉터 `OQ-104` 최종 확정안(v3, 2026-12-04) · 상태: 초안

- **`AI-32` 2~3단계 — 재능(`★`/`✨`/`✨✨`) 배정 & 천재 단점 슬롯 예약:**
  - **일반 직업 7종 (`bucketId ≠ 'prodigy'`):**
    1. **1번째 재능 (확정 1개):** `level ≥ 2`인 스킬 중 **상위 2개**(동률은 난수 결정)를 추린 뒤 **`level²` 비례 가중치**로 1개를 뽑아 배정한다(`8%`로 `'genius'`, `92%`로 `'passion'`). (`level ≥ 2`인 스킬이 1개뿐이면 그 1개 확정.)
    2. **추가 재능 (`'passion'` 전용):** 1번째 재능 스킬을 제외한 나머지 6개 스킬(`SKILL_IDS` 순)에 대해 `level ≥ 2`일 때 **`min(0.85, level² × 0.035) [T]`** 독립 추첨(`0~1레벨` = `0%` 제외, 일반 직업은 `'genius'` 최대 1개 하드캡).
    3. **3단계 천재 단점 슬롯:** `'genius'` 보유 시 **`flawTraitId = 'pending_genius_flaw'`** (`100%`), 아니면 `null`.
  - **원석형 직업 (`bucketId === 'prodigy'`):**
    1. **기본 재능 2개 확정:** 주력 스킬(`1~2레벨`) 1개 + 남은 6개 스킬 중 가장 높은 스킬 1개(동률은 난수 결정; **`0~1레벨`도 허용**하며 `0→1`/`1→2` 구간에도 재능 XP 배율 `×2`/`×4`를 동일 적용).
    2. **천재 판정 (단일 추첨 `f ∈ [0, 1)`):** `f < 0.06` → 2개 모두 **`'genius'` (`✨✨` 이중 천재)** / `0.06 ≤ f < 0.36` (`30%`) → 주력 **`'genius'`** + 2번째 **`'passion'`** / 그 외 (`64%`) → 2개 모두 **`'passion'`**.
    3. **추가 재능 (`'passion'` 전용):** 나머지 5개 스킬 중 `level ≥ 2`인 스킬에만 `min(0.85, level² × 0.035)` 독립 추첨.
    4. **3단계 천재 단점 슬롯:** **`✨✨` 이중 천재(`6%`)만 `flawTraitId = 'pending_genius_flaw'` (`100%`)**, 원석형 단일 천재(`30%`)와 비천재(`64%`)는 **`null`** (초반 15일 체급 약세로 단점 1개 치환).
  - **주의:** 특성 시스템 도입 전(`W2-3`)에는 `flawTraitId`가 시뮬 수치에 영향을 주지 않으며 UI 예약 슬롯 표시만 수행한다(디렉터 확정 2026-12-04).
  - 출처: 디렉터 `OQ-104` 최종 확정안(v3, 2026-12-04) · 상태: 초안

- **`AI-33` `work` 단계 틱당 경험치 적립 & 레벨업:**
  - 정착민이 4단계에서 스킬을 쓰는 작업의 **`work` 단계를 1틱 진행**할 때마다(`harvest` · `build` · `repair` · `sow` · `harvestCrop` · `cook` — 스킬 없는 `haul`/`unload`/`deliver`/`refuel`/`eat`/`sleep`/`move` 제외):
    - `gain = (baseXpPerHour [T 100] / ticksPerGameHour [F 375]) × talentXpMultiplier[talent]`.
    - 해당 스킬을 `workedSkillsById[colonistId]`에 기록한다(중복 없이, 그 시간 감쇠 면제 — `AI-34`).
    - 현재 레벨이 재능 상한(`cap[talent]`: `6 / 9 / 12`)이면 `skillXp`를 `0`으로 유지(상한 초과 불가).
    - 아니면 `xp += gain`, `xp ≥ xpToNext[level]`인 동안 `xp -= xpToNext[level]`, `level += 1` 반복(상한 도달 시 남은 `xp = 0`).
  - **림월드급 12칸 필요 경험치 표 (`aiConfig.skill.xpToNext`, `[T]`):**
    `[1000, 2600, 5200, 8800, 13000, 16000, 19000, 22000, 27000, 33000, 46000, 68000]` (인덱스 `L` = `L → L+1` 필요 XP; 초반 15일 튜토리얼 · 70~100일 2막 완주 페이싱 기준).
  - 출처: 디렉터 `OQ-104` 최종 확정안(v3, 2026-12-04) · 상태: 초안

- **`AI-34` 매시 감쇠 (`needsMood` 버킷 · 작업 중 면제 · `90%` 정지):**
  - `needsMood` 매시 버킷(375틱 주기, 오프셋 225, `WLD-17`)에서 살아 있는 정착민의 7대 스킬마다 평가한 뒤 `workedSkillsById[id]`를 빈 배열 `[]`로 초기화한다.
  - **면제 조건:** ① `talent === 'none'`(일반 상한 6 감쇠 없음), ② 해당 스킬이 `workedSkillsById[id]`에 포함됨(직전 1시간 동안 1틱 이상 작업함), ③ 감쇠 시작 레벨 미만(`passion`: `< 8`, `genius`: `< 10`).
  - **감쇠량 (`[T]`):** `level ∈ {8, 9}`(`passion`만 해당 — `genius`는 10 미만 면제) → **`−30 XP/게임시간`**, `level ∈ {10, 11, 12}`(`genius`) → **`−60 XP/게임시간`**.
  - **하락 처리:** `xp -= decay`. `xp < 0`이면:
    - 하락 후 `level − 1`이 감쇠 시작 레벨 미만(즉 `passion` `8 → 7` 또는 `genius` `10 → 9`)이면 **`level -= 1`, `xp = Math.floor(xpToNext[level] * 0.9)`**에서 정지(경험치 히스테리시스: `7레벨 90% = 19,800` / `9레벨 90% = 29,700`).
    - 여전히 감쇠 구간(`9 → 8`, `12 → 11`, `11 → 10`)이면 `level -= 1`, `xp = Math.max(0, xpToNext[level] + xp)`로 연속 차감.
  - 출처: 디렉터 `OQ-104` 최종 확정안(v3, 2026-12-04) · 상태: 초안

- **`AI-35` 시작 리롤 규칙 (후속 소형 UI PR 예약 규약):**
  - 별도 소형 UI PR에서 구현할 시작 리롤 화면의 시뮬 계약: `3명 일괄 리롤` + 팀 전체 `최대 1명 잠금(Lock)` + `횟수 무제한`, 모든 재능(`★`/`✨`/`✨✨`)과 단점 슬롯을 시작 화면에 즉시 공개(숨김 각성 없음).
  - 출처: 디렉터 `OQ-104` 최종 확정안 + 2026-12-04 분리 결정 · 상태: 예약(후속 PR)

### 4-5. 관리 허브 UI (`P1a-05` · `UX-02` · `AI-40`~`43`)

- **`AI-40` 관리 허브 탭 확장 (`UX-13` · `UX-14`)** — [`Hub.tsx`](../../src/ui/hub/Hub.tsx)에 `정착민`(`[개인 · 작업 · 일과]`) · `물자`(`[재고]`) · `시스템`(`[저장 · 개발자]`) 3개 최상위 탭을 제공한다. 허브를 열면 자동 일시정지·마지막 탭/서브페이지 기억, 닫으면 직전 배속·일시정지 상태로 복귀한다. 모든 탭·서브페이지 라벨은 4자 이하(`ARCH-15`).
  - 출처: `UX-13`, `UX-14`, `P1a-05` · 상태: 초안
- **`AI-41` 정착민 › `개인` · `작업` 표:**
  - `개인`: 정착민별 직업명·나이, 현재 활동/작업, 욕구 3종(허기·수면·오락), 영양실조/탈진, 건강 요약, 식사 정책(`setFoodPolicy`), 7대 스킬(`0~12` + `★`/`✨` + XP 진행률 바 + `flawTraitId` 단점 슬롯 예고 배지).
  - `작업`: 행 = 정착민(`colonistIds` 순), 열 = `workTypeOrder` 11종 중 **`firefighting` 제외 10열**(`OQ-111`: 환자·치료·조리·사냥·건설·원예·제작·운반·청소·연구).
  - **W2-3 활성 4열(`조리 · 건설 · 원예 · 운반`):** 셀 탭으로 우선순위 순환(`setWorkPriority`, 44px 터치 판정, `0` = `—` 안 함 · `1~4` 숫자).
  - **W2-3 미도입 6열(`환자 · 치료 · 사냥 · 제작 · 청소 · 연구`):** 표에 표시하되 흐림·잠금(비활성) 처리(디렉터 확정 `/grill-me` Q4).
  - 출처: `GDD §2-5`, `OQ-111`, `P1a-05`, 디렉터 확정(2026-12-04 `/grill-me` Q4) · 상태: 초안
- **`AI-42` 정착민 › `일과` 탭** — 정착민마다 프리셋 4종(`[표준] [야간] [휴양] [비상]`) 1탭 전환(`setSchedulePreset`)과 24시간(`00..23`) 색상 타임라인 바(읽기 전용) + 현재 시각 마커를 표시한다.
  - 출처: `OQ-113`, `P1a-05`, 디렉터 확정(2026-12-04 `/grill-me` Q3) · 상태: 초안
- **`AI-43` 물자 › `재고` + `UX-02` 식량 지표 연결 + W2-2 정리 2건:**
  - `물자 › 재고`: 창고 + 바닥 묶음을 범주별(`원자재 · 식재료 · 조리식 · 보존식`) 품목 단위로 합산해 총량·창고/바닥 내역·신선도 요약·식량 남은 일수를 표시한다.
  - **`UX-02` 좌상단 `[식량 n일]` 지표 탭:** 기존 W2-2 임시 구역 렌즈 토글을 **`관리 허브 › 물자 › 재고` 직행**으로 교체한다(길게 누르기 툴팁 유지; 구역 렌즈는 우상단 `[렌즈]` 및 건설 `[구역]` 도구 자동 렌즈로 그대로 사용 — 디렉터 확정 `/grill-me` Q4).
  - **W2-2 비차단 UI 정리 2건:** ① `src/ui/needsFood.ts:409` `VIEW_CONFIG` 직접 참조 → 주입 `view` 사용 ② `src/ui/selection.ts` 구역 기본 설정 생성 중복을 단일 헬퍼로 통합.
  - 출처: `UX-02`, `P1a-05`, 디렉터 확정(2026-12-04 `/grill-me` Q4 · W2-2 검수 이관) · 상태: 초안

---

## 5. 동시 조건 충돌표 (`README.md` §6)

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 수면 중 + `1-2 치명 식사` + 음식 있음 (정량/특식) | 강제 기상 → 식사 → 완료 후 `resumeSleep` 수면 복귀 | `AI-20`, `AI-22` |
| 수면 중 + `1-2 치명 식사` + 절식 23h 쿨다운 미경과 | 기상 불가 → 수면 유지 | `AI-22`, `NDS-22` |
| `1-2 치명 식사` 조건 + 가용 음식 없음 + `1-3 위급 수면` | 음식 없음 → 캐시 없이 즉시 `1-3 위급 수면`으로 폴백 | `AI-24` |
| `2-2 일반 식사` + `cook(fetched > 0)` 수행 중 | 소프트 선점 보류(조리 완료 후 식사) | `AI-23` |
| `2-1 경고 식사(<15%)` + `cook(fetched > 0)` 수행 중 | 강제 선점(즉시 `cancelJob`, 재료 바닥 드롭 후 식사) | `AI-20`, `AI-23` |
| `work` 슬롯 + `rest === 20` + `preset === 'standard'` | 일반 수면(`2-3`) 억제 → 작업 유지 (`rest === 0` 시 `1-3` 발동) | `AI-04`, `AI-20` |
| `work` 슬롯 + `rest === 0` + `preset === 'emergencyWork'` + `exhaustion < 0.85` | 작업 유지 (`exhaustion ≥ 0.85` 도달 시 `1-3` 발동 → 비수면 슬롯에서 `rest ≥ 25` 탈출) | `AI-20`, `AI-21` |
| `recreation` 슬롯 + `recreation === 70` + `haul(toStorage)` 중 | 소프트 선점 보류 → 적치 완료 후 오락 휴식 진입 | `AI-05`, `AI-23` |
| `setWorkPriority(priority = 0)` 대상이 현재 진행 중 일 작업과 같은 열 | 즉시 `cancelJob`으로 작업 취소 | `AI-10` |
| 플레이어 `move` 명령 중 + `1-2` / `2-2` 발생 | `move` 비선점(도착 후 다음 틱 판정), 단 `0층`은 취소 | `AI-20`, `WLD-110` |
| `needsMood` 버킷 도래 + 해당 1시간 내 그 스킬로 1틱 이상 작업 | 그 시간 감쇠 면제, `workedSkillsById` 초기화 | `AI-34` |
| `passion` `8레벨 0 XP`에서 `−30 XP` 감쇠 | `7레벨`, `xp = ⌊22000 × 0.9⌋ = 19800`에서 정지(이후 감쇠 안 함) | `AI-34` |

---

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 비고 |
|---|---|---|---|---|---|
| 기본 일과 프리셋 | `[F]` | `'standard'` | — | `aiConfig.defaultPreset` | `OQ-113` |
| 일과 프리셋 4종 24시간 표 | `[T]` | `AI-01` 표 | 24칸 | `aiConfig.presets.*` | `OQ-113`, 디렉터 2026-12-04 |
| 치명 식사 영양실조 / 허기 임계 | `[F]` | `≥ 0.40` / `< 15` (또는 `hunger === 0`) | 비율 / 허기 | `aiConfig.preempt.*` | `WLD-110` 개정 |
| 경고 식사 허기 임계 | `[F]` | `< 15` | 허기 | `aiConfig.preempt.warningHungerBelow` | `WLD-110` 개정 |
| 비상 위급 수면 탈진 진입 / 수면 탈출 | `[F]` | `≥ 0.85` / `≥ 25` | 비율 / 휴식 | `aiConfig.preempt.*` | `WLD-110` 개정 |
| 수면 슬롯 취침 상한 / 오락 복귀 하한 | `[T 75]` / `[T 90]` | `< 75` / `≥ 90` | 휴식 / 오락 | `aiConfig.schedule.*` | 디렉터 Q2 |
| 작업 우선순위 범위 | `[F]` | `0..4` (`0` = 안 함) | 정수 | `workConfig.priorityRange` | `GDD §2-5` |
| 재능 XP 배율 (`none`/`passion`/`genius`) | `[F]` | `1 / 2 / 4` | 배 | `aiConfig.skill.xpMultiplier` | `OQ-104` 최종안 |
| 재능 상한 (`none`/`passion`/`genius`) | `[F]` | `6 / 9 / 12` | 레벨 | `aiConfig.skill.levelCap` | `OQ-104` 최종안 |
| 작업 속도 표 (`0..12` 13칸) | `[T]` | `0.20 + 0.16 × L` (`0.20 ~ 2.12`) | 배 | `workConfig.skillSpeedByLevel` | `OQ-105` 확장 |
| 기본 작업 XP 속도 | `[T 100]` | `100` (`100/375` per work tick) | XP/게임시간 | `aiConfig.skill.baseXpPerHour` | `OQ-104` 최종안 |
| 림월드급 12칸 필요 XP 표 (`0→1` .. `11→12`) | `[T]` | `1000, 2600, 5200, 8800, 13000, 16000, 19000, 22000, 27000, 33000, 46000, 68000` | XP | `aiConfig.skill.xpToNext` | `OQ-104` 최종안(v3) |
| 감쇠 시작 (`passion` / `genius`) & 정지 비율 | `[F]` | `8+` / `10+` · 하락 시 `0.90` | 레벨 / 비율 | `aiConfig.skill.decay.*` | `OQ-104` 최종안 |
| 감쇠 속도 (`8~9` / `10~12`) | `[T 30]` / `[T 60]` | `30` / `60` (작업 시 면제) | XP/게임시간 | `aiConfig.skill.decay.perHour*` | 디렉터 2026-12-04(v3) |
| 직업 버킷 8종 가중치 & 천재 확률 | `[T]` | 가중치 10 동일 · 일반 `8%` · 원석 `30%`/`6%` | 확률 | `aiConfig.generation.buckets` | `OQ-104` 최종안 |
| 비직업 스킬 분포 (일반 `0~3` / 원석 `0~2`) | `[T]` | 일반 `0.45/0.30/0.15/0.10` · 원석 `0.50/0.35/0.15` | 확률 | `aiConfig.generation.*SkillWeights` | `OQ-104` 최종안(v3) |
| 추가 `★` 확률 식 (`level ≥ 2`) | `[T]` | `min(0.85, level² × 0.035)` | 확률 | `aiConfig.generation.extraPassion*` | `OQ-104` 최종안 |
| 나이 플레이버 범위 | `[R 21~48 · 정수 균등]` | `21..48` | 세 | `aiConfig.generation.ageRange` | 노쇠 없음 |

---

## 7. 세이브 v7 (`WLD-87`)

- `CURRENT_SCHEMA_VERSION = 7`.
- **추가 저장 필드:**
  - `world.schedulePresetById`: 희소 `Record<ColonistId, SchedulePresetId>` (없으면 `'standard'`).
  - `world.skillTalentsById`: 정착민별 7대 스킬 재능 (`Record<SkillId, 'none' | 'passion' | 'genius'>`).
  - `world.skillXpById`: 정착민별 7대 스킬 현재 레벨 내 XP (`Record<SkillId, number>`).
  - `world.profileById`: 정착민별 `{ bucketId, occupationKey, age, flawTraitId }`.
  - `world.workedSkillsById`: 정착민별 직전 매시 버킷 이후 작업 스킬 목록 (`readonly SkillId[]`).
  - `SleepJob.emergency`: 선택/불리언(없으면 `false`).
- **`v6 → v7` 마이그레이션 (`fillSaveDefaults`, 입력 불변):**
  1. `world.colonistIds`가 배열이 아니거나 `skillsById`가 평범한 객체가 아니면 `invalidSave`.
  2. 월드 기본값 채움: `schedulePresetById {}` · `skillTalentsById {}` · `skillXpById {}` · `profileById {}` · `workedSkillsById {}`.
  3. `colonistIds`의 각 정착민에 누락된 항목만 채움:
     - `skillTalentsById[id]`: 7대 스킬 모두 `'none'` (구 세이브 스킬 최대 6이므로 일반 상한 6과 충돌 0건).
     - `skillXpById[id]`: 7대 스킬 모두 `0`.
     - `profileById[id]`: `{ bucketId: null, occupationKey: null, age: null, flawTraitId: null }`.
     - `workedSkillsById[id]`: `[]`.
  4. `jobById`의 `sleep` 작업에 `emergency`가 없으면 `false` 채움.
- **예산:** 160×120 세이브 JSON **200KB 이하** 유지 (추가 필드는 8인 기준 약 ~1.8KB 미만으로 W2-2 최악 159,978 B → 약 ~162KB, 81% 선 예상).
- **실세이브 회귀 픽스처:** `src/sim/world/fixtures/week2_2-v6-save.json` (W2-2 `main` `3679ff7` 생성, 시드 `20261205`, 틱 `7899`, 51,755 B — 침대 2 · 전기 화로 1 · 조리 지시 1 · 적치 6칸 · 재배 9칸(벼 9) · 베리 재생 8 · 식량 정책 `c1 feast` / `c2 ration` · 동시 진행 `c1 eat` / `c2 harvest` / `c3 sleep`).

---

## 8. 수용 테스트 목록 (`W2-3` `1B`에서 채움)

> `1B`에서 `ai.test.ts` · `save.test.ts` · `hub.test.ts` 테스트 이름과 1:1 매핑을 기입한다.
