# `AI` — 자율 작업 AI: 일과표 · 욕구 선점 계층 · 작업 우선순위 · 스킬/재능/직업 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `AI` ([`README.md`](README.md) §3 등록) |
| 상태 | **W2-6 구현 완료 (2026-12-06, #28)** — `AI-35` 예약 규약을 정식 규칙으로 확장: 시작 리롤 순수 모델(`AI-35`, `src/sim/world/start.ts` — `createWorld` 시그니처·결과 불변, Save v9·`stepWorld`·`SimCommand` 불변), 앱 진입·`[해치 개방]` 전환(`AI-36`), 시작 화면 UI·`A-02`/`A-03` 에셋·`viewport-audit` 규격(`AI-37`). 1단계 = 계약·i18n·아이콘·RED 테스트, 2단계 = 순수 모델·뷰 모델·시작 화면·세션 배선·`viewport-audit` `setup` 상태 확장(§9 `AI-35`~`37` ✅) / **W2-4 `1A` 교차 참조 (2026-12-05)** — `AI-33` 대상 작업에 `research`(→ [`research.md`](research.md) `RES-25`), `AI-40` 허브 탭 5개(`RES-30`), `AI-41` 활성 열에 `연구`(`RES-31`), `AI-34` 뒤 무드 갱신(`MOOD-24`)만 주석으로 더했다. 이 문서의 규칙 자체는 불변 / **초안 (2주차 W2-3 `1A`, 2026-12-04 · 구현 2026-12-05 #21)** — 디렉터 기획 확정안(`origin/w2-3-1a-prep` `59b0999`: `/grill-me` Q1~Q4·밸런스 시뮬레이션)을 Claude가 현행 코드(`src/sim/world/`·`src/sim/needs/`·`src/ui/hub/`)와 대조해 정식 명세로 옮겼다. 대조 중 찾은 경계 조건 3건은 디렉터가 결정했고(2026-12-04: 상한 레벨 XP **상한 버퍼** · 오락 슬롯 **이중 문턱 85/90** · 비상 위급 수면 탈출 **탈진 < 0.85 추가**), 나머지 보완은 `해석(W2-3)`으로 표시했다. 계약·설정·테스트는 `1B`(2026-12-05 완료 — §9 매핑), 구현은 2단계(2026-12-05 완료, #21 — §9 전 항목 ✅, `AI-35`만 예약) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 2-1(7대 스킬·열정), Block 2-5(작업 11종·우선순위 1~4·일과표 24시간), Block 5-10(관리 메뉴) |
| 코드 | 신규 `src/sim/ai/` (계약 `types.ts`, 테스트 `ai.test.ts` — 일과 슬롯·욕구 계층 판정·직업/스킬/재능 생성·XP/감쇠 순수 함수), 설정 신규 `src/data/aiConfig.ts` + `src/data/workConfig.ts`(13칸 속도 표), 월드 연동 `src/sim/world/`(`create.ts`·`jobs.ts`·`actions.ts`·`commands.ts`·`step.ts`·`save.ts`), UI `src/ui/hub/`(`P1a-05`) |
| 관련 미결 질문 | 결정 완료: [`OQ-104`](OPEN_QUESTIONS.md#oq-104)(2026-12-04 최종안 v3 + 상한 버퍼), [`OQ-105`](OPEN_QUESTIONS.md#oq-105)(`0..12` 13칸), [`OQ-111`](OPEN_QUESTIONS.md#oq-111)(소방 열 숨김), [`OQ-113`](OPEN_QUESTIONS.md#oq-113)(4프리셋 시간 배치) / ⏳ 3주차: [`OQ-315`](OPEN_QUESTIONS.md#oq-315)(비상령 `ORD-10`의 정착민별 일과 연동) |

---

## 1. 범위

- **포함 (`W2-3`):**
  - 일과표 4종 프리셋(`standard`·`nightShift`·`conserve`·`emergencyWork`)의 24칸 배치와 슬롯별 행동 규칙(`AI-01`~`05`).
  - 정착민별 작업 우선순위 변경·일과 프리셋 전환 명령(`AI-10`·`11`).
  - **욕구 선점 계층**(`WLD-110` 개정 + 검수 보정 3건, `AI-20`~`25`): 0층~3층 계층, 수면 `100%` 완충 잠금과 비상 위급 수면 `≥ 25` 탈출, 소프트 선점 마무리 보호 6종, 전 정책 치명 식사 기상(절식 23시간 준수), 식량 부재 시 캐시 없는 순수 폴백, 오락 슬롯 이중 문턱(배정 90 / 선점 85).
  - **스킬 `0..12` · 재능 3단(`none`·`passion ★`·`genius ✨`) · 8버킷 직업 생성 · 12칸 XP · 상한 버퍼 · 매시 감쇠 · 천재 단점 슬롯 예약**(`AI-30`~`35`).
  - 관리 허브 `P1a-05`(정착민 `[개인 · 작업 · 일과]` · 물자 `[재고]`), 좌상단 식량 지표 탭 `UX-02` 연결, `W2-2` 비차단 UI 정리 2건, 달력 표기 `Day N · HH:MM`(`AI-40`~`44`).
  - 세이브 v7(`WLD-87`, [`world.md`](world.md))과 `W2-2` v6 실세이브 회귀.
- **포함 (`W2-6`):** 시작 정착민 리롤 화면 `[해치 개방]` — 순수 리롤 모델(`AI-35`), 앱 진입·확정 전환(`AI-36`), 화면 UI·`A-03` 배경·`A-02` PWA 아이콘·`viewport-audit` 규격(`AI-37`).
- **제외:**
  - **게임 시작 화면 리롤 UI**(`3명 일괄 리롤 + 최대 1명 잠금`): 별도 소형 UI PR(디렉터 2026-12-04). `W2-3`은 생성 파이프라인(`AI-31`·`32`)만 넣는다(`AI-35` 예약 규약). → **W2-6에서 반영**(`AI-35`~`37`, §4-4-1).
  - **천재 단점 특성의 효과:** 특성 시스템 도입 전이라 `flawTraitId` 슬롯만 생성·저장·표시한다(디렉터 2026-12-04).
  - 작업 자동 최적화 · 오락 세부 활동/설비 · 몰입(Flow) · 정신 붕괴 · 24칸 개별 편집(4주차), 소방 실제 작업(`OQ-111`), 기초 연구·무드 합산·허브 연구/생산 탭(`W2-4`), 전투 징집(`0층` 징집)·환자/지혈(`1-1`)·비상령 `ORD-10` 월드 연동(3주차 `P1b`, `OQ-315`), 스킬 레벨업/하락 이벤트(필요해지는 연대기 PR에서).
- **경계 입력/출력:**
  - 일과·선점(`src/sim/ai`): 입력 = 욕구 게이지·영양실조·탈진·실효 식사 정책·마지막 식사 시작 틱·현재 틱·일과 프리셋·현재 슬롯 → 출력 = 이번 틱에 켜진 욕구 계층 목록(높은 순), 작업 단계의 소프트 선점 보호 여부. 음식 가용 판정·작업 상태 전이는 월드(`WLD-106`·`107`)가 한다.
  - 스킬(`src/sim/ai`): 입력 = 레벨·XP·재능·이번 시간 작업 여부·설정 → 출력 = 새 레벨·XP. 생성: 입력 = 난수 스트림 상태·설정 → 출력 = 직업 버킷·직업명 키·나이·7대 스킬 레벨·재능·단점 슬롯 + 소비 후 스트림 상태.

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/ai`는 자기 `types.ts`, `../needs`(타입·`wantsToEat`), `../rng`만 import한다. **`world`를 import하지 않는다**(월드 → `ai` 단방향). 그래서 `SkillId`·`SKILL_IDS` 정의는 `src/sim/ai/types.ts`로 옮기고 월드 타입은 재수출한다(`1B` 계약 작업, 값·순서 불변) |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 선점 판정은 욕구 5필드 + 누적 2필드 + 정책·시각·프리셋·슬롯만, 보호 판정은 작업의 `kind`·`stage`·`fetched`만 받는다. 정착민별 새 테이블(`schedulePresetById`·`skillTalentsById`·`skillXpById`·`profileById`·`workedSkillsById`)은 `spawnColonist`/`removeColonist`(`WLD-21`)가 일괄 관리 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 입력 불변, 모든 수치는 `AiConfig`·`WorkConfig` 주입. 선점은 **매 틱 순수 재판정**(틱을 넘는 재평가 캐시·쿨다운 저장 금지 — `AI-24`) |
| [`ARCH-04`](../ARCHITECTURE.md) 시간 | 일과 슬롯 = `getGameTime(tick).hour`(`WLD-16`), XP = 작업 틱마다, 감쇠 = `needsMood` 매시 버킷(375틱, 오프셋 225 — `WLD-17`) |
| [`ARCH-05`](../ARCHITECTURE.md) 시드 난수 | 시작 정착민 생성 = `mapGen`(`generateMap` 직후 소비 → 맵 결과 불변), 합류 정착민 = `storyteller`. 선점·XP·감쇠는 난수 없음 |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | ① 명령(`AI-10`·`11`) → ③ 할당 직전 욕구 선점(`AI-20`~`25`) → ④ `work` 단계 진척마다 XP(`AI-33`), 수면 기상 판정(`AI-21`) → ⑤ 건강 평가 뒤 `needsMood` 버킷 감쇠(`AI-34`) |
| [`ARCH-08`](../ARCHITECTURE.md) 예약 잠금표 | 선점 중단·우선순위 0 전환은 `cancelJob`(`WLD-51`)으로 예약·칸 예약을 즉시 해제 |
| [`ARCH-11`](../ARCHITECTURE.md) 파생 | 작업 속도(`WLD-46`)는 `skillSpeedByLevel` 13칸에서 파생(저장 금지). 일과 슬롯도 파생(프리셋만 저장) |
| [`ARCH-12`](../ARCHITECTURE.md) 명령 | `setWorkPriority`·`setSchedulePreset` 평면 JSON `SimCommand`, 실패 시 `commandRejected`(사유 키) |
| [`ARCH-13`](../ARCHITECTURE.md) 세이브 | 세이브 v1(`WLD-160`): 새 필드는 평면 JSON. 옛 세이브는 변환하지 않는다(`WLD-161` — ~~`fillSaveDefaults`(`WLD-84`)~~ 개편 R0로 삭제) |
| [`ARCH-15`](../ARCHITECTURE.md) 모바일 UI | 허브 탭·서브페이지 라벨 4자 이하, 셀·버튼 44px 터치 판정, 문장 대신 아이콘·숫자·색 |
| [`ARCH-17`](../ARCHITECTURE.md) 문자열 분리 | 시뮬레이션은 직업명 **키**·단점 **id**만 저장, 한글 라벨은 `src/ui/i18n/ko.ts` |
| [`ARCH-18`](../ARCHITECTURE.md) 데이터 주도 | 프리셋 24칸 표·직업 버킷 8종·12칸 XP 표·13칸 속도 표·재능 표·감쇠율·생성 가중치는 전부 `src/data/` 표 |

## 3. 최소 상태 계약

> 정식 정의는 `1B`의 `src/sim/ai/types.ts`·`src/sim/world/types/`다. 여기에는 게임 의미와 단위만 적는다.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `SchedulePresetId` | `'standard' \| 'nightShift' \| 'conserve' \| 'emergencyWork'` (표준·야간·휴양·비상) | 4종 | 저장 |
| `ScheduleSlot` | `'sleep' \| 'anything' \| 'work' \| 'recreation'` (수면·자유·작업·오락) | 4종 | 파생 (프리셋 + 시각) |
| `NeedLayerId` | 욕구 계층 키: `criticalMeal`(1-2) · `criticalSleep`(1-3) · `warningMeal`(2-1) · `normalMeal`(2-2) · `normalSleep`(2-3) · `recreationRest`(2-4) | 6종 | 파생 (매 틱) |
| `SkillTalent` | `'none' \| 'passion' \| 'genius'` (일반 / `★` / `✨`) | 3종 | 저장 |
| `OccupationBucketId` | `constCraft · craftRes · resMed · medShoot · shootCook · cookPlant · plantConst · prodigy` | 8종 | 저장 |
| `ColonistProfile` | `{ bucketId, occupationKey, age, flawTraitId }` — `flawTraitId`는 단점 슬롯이 없으면 `null` | 버킷·키·세·id | 저장 |
| `WorldState.schedulePresetById` | 정착민별 일과 프리셋. **희소**: 항목이 없으면 `aiConfig.defaultPreset`(`'standard'`) | `Record<ColonistId, SchedulePresetId>` | 저장 (v7~) |
| `WorldState.skillsById` | 7대 스킬 레벨 (`WLD` 기존 필드, 범위 확장) | `0..12` 정수 | 저장 |
| `WorldState.skillTalentsById` | 정착민별 7대 스킬 재능 | `Record<ColonistId, Record<SkillId, SkillTalent>>` | 저장 (v7~) |
| `WorldState.skillXpById` | 정착민별 7대 스킬의 **현재 레벨 안 누적 XP**(상한 레벨이면 상한 버퍼 — `AI-33`) | `≥ 0` 실수, XP | 저장 (v7~) |
| `WorldState.profileById` | 정착민별 `ColonistProfile`, 생성 정보가 없는 정착민(구 세이브·프로필 없이 `spawnColonist`)은 `null` | `Record<ColonistId, ColonistProfile \| null>` | 저장 (v7~) |
| `WorldState.workedSkillsById` | 직전 `needsMood` 버킷 이후 `work` 단계를 1틱 이상 진행한 스킬 목록(`SKILL_IDS` 순, 중복 없음). 감쇠 면제용, 버킷마다 비움 | `Record<ColonistId, readonly SkillId[]>` | 저장 (v7~) |
| `SleepJob.emergency` | `emergencyWork` 프리셋의 `criticalSleep`(1-3)으로 시작한 수면 → 비수면 슬롯에서 `rest ≥ 25` AND 탈진 `< 0.85`면 깬다(`AI-21`) | `boolean` | 저장 (v7~, 없으면 `false`) |
| `EatJob.resumeSleepEmergency` | 치명 식사로 깨운 수면이 `emergency`였는지 — 식사 뒤 다시 잘 때 그대로 물려준다 | `boolean` | 저장 (v7~, 없으면 `false`) |
| `StartDraft` (W2-6) | 시작 화면 초안: `{ seed, colonists, lockedIndex, mapGen }` — 시드(`seed >>> 0`), 슬롯 순 `GeneratedColonist` `config.world.colonistCount`명, 팀 잠금 슬롯(최대 1, 없으면 `null`), 지금까지 뽑은 뒤의 `mapGen` 스트림 상태(`AI-35`) | 슬롯 `0..n−1` | **저장 안 함** (앱 세션 상태 — Save v9 불변) |

## 4. 규칙

### 4-1. 일과표 4종 프리셋 (`OQ-113` · `AI-01`~`05`)

- **`AI-01` 4종 프리셋 24칸 배치** — 1시간 1칸, `00..23`시. `aiConfig.presets[preset]`은 길이 `hoursPerGameDay`(24)인 슬롯 배열이다.

  | 프리셋 ID | 라벨 | 수면 `sleep` | 자유 `anything` | 작업 `work` | 오락 `recreation` |
  |---|---|---|---|---|---|
  | `standard` | 표준 | `22~05` (8h) | `06`, `12` (2h) | `07~11`, `13~18` (11h) | `19~21` (3h) |
  | `nightShift` | 야간 | `10~17` (8h) | `18`, `00` (2h) | `19~23`, `01~06` (11h) | `07~09` (3h) |
  | `conserve` | 휴양 | `21~06` (10h) | `07`, `11~12`, `16` (4h) | `08~10`, `13~15` (6h) | `17~20` (4h) |
  | `emergencyWork` | 비상 | `01~04` (4h) | 없음 | `05~00` (20h) | 없음 |

  - 기본 프리셋 `[F standard]`(`aiConfig.defaultPreset`). `emergencyWork` ID는 비상령 `ORD-10`의 `ordersConfig.emergencyWork.presetId`와 같아야 한다(config 스펙 테스트로 고정).
  - 출처: `OQ-113`(2026-11-30 3종 → W2-2 2026-12-03 4종 확장), 디렉터 확정(2026-12-04 시간 배치) · 상태: 구현 (W2-3 #21)
- **`AI-02` 현재 슬롯** — 실효 프리셋 = `schedulePresetById[id] ?? aiConfig.defaultPreset`. 현재 슬롯 = `presets[실효 프리셋][getGameTime(tick).hour]`. `tick`은 지금 시뮬레이션하는 틱(`WLD-17`과 같은 기준).
  - 출처: `WLD-16`, `ARCH-04` · 상태: 구현 (W2-3 #21)
- **`AI-03` 수면 슬롯** — 슬롯이 `sleep`이고 `rest < sleepSlotStartBelow [T 75]`이면 일반 수면(`normalSleep`, 2-3)이 켜진다(`rest ≤ 25` 조건과 OR). 잠든 뒤에는 `100%` 완충 잠금(`AI-21`)을 따른다.
  - 출처: 디렉터 확정(2026-12-04 `/grill-me` Q2) · 상태: 구현 (W2-3 #21)
- **`AI-04` 작업 슬롯** — 슬롯이 `work`이면 일반 수면(`normalSleep`)을 **켜지 않는다**(`rest ≤ 25`여도). 위급 수면(`criticalSleep`)과 식사 3계층은 억제하지 않는다. 이미 시작한 수면 작업은 취소하지 않는다(`AI-25` — 3층은 비선점).
  - 출처: 디렉터 확정(Q2), `해석(W2-3)`(진행 중 수면 유지) · 상태: 구현 (W2-3 #21)
- **`AI-05` 오락 슬롯 (이중 문턱)** — 오락 세부는 4주차라, 슬롯이 `recreation`이고 `recreation < recreationSlotResumeAtOrAbove [T 90]`이면 오락 휴식(`recreationRest`, 2-4)이 켜진다: **새 일 작업을 받지 않고 쉰다**(작업 `null` → 활동 `idle` → `NDS-04` rest 단계: 허기 소모 ×0.70, 오락 `+2/h` — `NDS-13`). **진행 중인 일 작업은 `recreation < recreationSlotPreemptBelow [T 85]`일 때만** 소프트 선점(`AI-23`)한다 — `85 ≤ recreation < 90`이면 하던 일은 계속하고, 끝난 뒤 새 일은 받지 않는다. `recreation ≥ 90`이면 자유 슬롯처럼 일한다.
  - 이중 문턱 이유: 배정선과 선점선이 같으면(90) 오락 90 부근에서 "쉼 → 90 도달 → 일 배정 → 일하며 89.99 → 다음 틱 취소"가 1~2틱마다 반복된다(제자리 떨림·예약 반복). 85~90 띠에서는 일하는 쪽은 일을, 쉬는 쪽은 쉼을 유지한다(일 약 2.4h ↔ 휴식 약 2.5h 주기). 슬롯 시작 시 오락이 낮으면(보통 70대) 원래대로 즉시 선점한다.
  - 출처: 디렉터 확정(Q2), 2주차 절단선, **디렉터 결정 2026-12-04(1A 검수 질문 — 이중 문턱 85/90)** · 상태: 구현 (W2-3 #21)
- 자유 슬롯(`anything`)에는 슬롯 고유 규칙이 없다(식사 3계층 · 위급 수면 · `rest ≤ 25` 일반 수면 · 3층 일).

### 4-2. 명령 (`AI-10`·`11`, `WLD-12` 확장)

- **`AI-10` 작업 우선순위 (`setWorkPriority`)** — `{ type: 'setWorkPriority', colonistId, workType, priority }`. 거부 순서: `unknownColonist`(`colonistIds`에 없음) → `invalidWorkType`(`WORK_TYPE_IDS`에 없음) → `invalidPriority`(정수 `0..4`가 아님 — 범위는 `workConfig.priorityRange`). 성공 시 `workPrioritiesById[id][workType] = priority`(같은 값이면 같은 월드 객체).
  - **즉시 반영:** `priority = 0`이고 그 정착민의 현재 작업의 **작업 열**(`getJobWorkType` — `harvest` = `designationWork[지정 종류].workType`, `build`·`deliver`·`repair` = `construction`, `haul`·`unload`·`refuel` = `hauling`, `sow`·`harvestCrop` = `growing`, `cook` = `cooking`; `eat`·`sleep`·`move`는 열 없음)이 `workType`과 같으면 같은 1단계에서 `cancelJob`(`WLD-51`)한다(들고 있던 것은 바닥에, 보호 단계도 예외 없음 — 플레이어 명령).
  - 출처: `GDD §2-5`, `ARCH-08`·`12`, 디렉터 확정(2026-12-04), `해석(W2-3)`(같은 값 무변경·작업 열 대응표) · 상태: 구현 (W2-3 #21)
- **`AI-11` 일과 프리셋 (`setSchedulePreset`)** — `{ type: 'setSchedulePreset', colonistId, preset }`. 거부 순서: `unknownColonist` → `invalidSchedulePreset`(`SCHEDULE_PRESET_IDS`에 없음). 성공 시 `schedulePresetById[id] = preset`(같은 값이면 같은 월드 객체). 진행 중 작업은 건드리지 않는다(다음 틱 판정부터 새 슬롯). 2주차는 프리셋 4종 1탭 전환만, 24칸 개별 편집은 4주차 이후.
  - 출처: `OQ-113`, 디렉터 확정(Q3), `해석(W2-3)`(진행 중 작업 유지) · 상태: 구현 (W2-3 #21)

### 4-3. 욕구 선점 계층 (`WLD-110` 개정 + 보정 3건, `AI-20`~`25`)

- **`AI-20` 계층 표** — ③단계 작업 할당 직전, 활동 가능한 정착민마다(`colonistIds` 순) 위에서 아래로 판정한다.

  | 계층 | 키 | 켜지는 조건 | 선점 강도 | 잠든 정착민 깨움 |
  |---|---|---|---|---|
  | `0층` | — | 행동불능~~·사망~~(~~`WLD-61`~~ `WLD-170` — 개편 R1: 사망 없음) · (3주차 징집) | 절대 (모든 작업 해제) | 예 |
  | `1-1` | — | 환자·지혈 — 3주차 자리 예약, `W2-3` 미활성 | — | — |
  | `1-2` | `criticalMeal` | `식사 가능` AND (`hunger = 0` OR (`malnutrition ≥ criticalMalnutritionAtOrAbove [F 0.40]` AND `hunger < criticalHungerBelow [F 15]`)) | 강제 | **예 (전 정책, `AI-22`)** |
  | `1-3` | `criticalSleep` | 비상 아닌 프리셋: `rest = 0` / `emergencyWork`: `exhaustion ≥ emergencyExhaustionAtOrAbove [F 0.85]` | 강제 | — (수면 유지) |
  | `2-1` | `warningMeal` | `식사 가능` AND `hunger < warningHungerBelow [F 15]` | 강제 | 아니오 |
  | `2-2` | `normalMeal` | `식사 가능` | 소프트 (`AI-23`) | 아니오 |
  | `2-3` | `normalSleep` | 슬롯 ≠ `work` AND (`rest ≤ needs.rest.sleepAtOrBelow [F 25]` OR (슬롯 = `sleep` AND `rest < 75`)) | 소프트 | — (수면 유지) |
  | `2-4` | `recreationRest` | 슬롯 = `recreation` AND `recreation < 90` | 소프트 — 단, 진행 중 일 작업은 `recreation < 85`일 때만 (`AI-05`) | 아니오 |
  | `3층` | — | 일 작업(`WLD-41`~`43`: 우선순위 → 작업 열 순서 → 거리 → 인덱스) | 비선점 | 아니오 |

  - **`식사 가능`** = 깨어 있는 정착민 기준 `wantsToEat`(`NDS-20`: 실효 정책의 `startAtOrBelow` 이하 AND 절식이면 마지막 식사 시작 후 `23h` 경과). 잠든 정착민도 같은 식으로 판정하되 `1-2`만 깨운다(`AI-22`). `1-2` 허기 조건은 모든 정책의 시작선(`≤ 20` 이상)보다 낮아 정책 시작선이 따로 막지 않는다.
  - 식사 계층(`1-2`·`2-1`·`2-2`)은 **음식이 있어야**(`WLD-106` 식사 계획이 `null` 아님) 성립한다. 없으면 `AI-24`.
  - 경계: `hunger = 0`·`rest = 0`은 클램프 하한과의 정확한 일치(`NDS-02`·`11`), `≥`·`<`·`≤`는 표 그대로.
  - 판정 함수 `getNeedLayers`(`src/sim/ai`)는 켜진 계층 키를 **높은 순서**로 모두 돌려준다(음식 판정 없음). 월드가 `AI-25` 절차로 적용한다.
  - 출처: 디렉터 W2-3 확정(`WLD-110` 개정안 + 보정 3건, `/grill-me` Q2), `해석(W2-3)`(`식사 가능` 정의 · 계층 키 · 판정/적용 분리) · 상태: 구현 (W2-3 #21)
- **`AI-21` 수면 `100%` 완충 잠금 · 비상 위급 수면 탈출** — 수면 작업이 `sleep` 단계(잠듦)에 들어가면 `rest ≥ needs.rest.wakeAtOrAbove [F 100]`(`shouldWake`, `NDS-11`)까지 잔다. 깨우는 것은 `0층`·(`1-1`)·`1-2`뿐이다.
  - **`emergency` 표시:** 수면 작업을 시작한 계층이 `criticalSleep`이고 그때 실효 프리셋이 `emergencyWork`이면 `emergency = true`, 그 밖(일반 수면·다른 프리셋)은 `false`. 시작 뒤 프리셋이 바뀌어도 표시는 그대로다.
  - **탈출:** `emergency = true`인 수면은 ④단계 수면 진행에서 현재 슬롯이 `sleep`이 **아니고** `rest ≥ emergencyWakeRestAtOrAbove [F 25]` **AND `exhaustion < emergencyExhaustionAtOrAbove [F 0.85]`**이면 끝난다(침대 예약 해제, 다음 틱부터 일). 현재 슬롯이 `sleep`이면 `100`까지 잔다.
  - 탈진 조건 이유: 깬 순간 탈진이 아직 `≥ 0.85`면 다음 틱 `criticalSleep`이 다시 켜져 "잠듦 → 즉시 기상"이 진동한다. 현재 수치에서는 휴식 `0 → 25` 동안(침대 2h · 바닥 약 2.9h) 탈진이 `−1/12`h로 0.17 이상 줄어 `rest ≥ 25`이면 항상 성립한다 — 동작은 바뀌지 않고, 튜닝(`NDS-11`·`43`) 변경 시의 진동만 막는다.
  - 출처: 디렉터 W2-3 확정(`WLD-110` 개정안), **디렉터 결정 2026-12-04(1A 검수 질문 — 탈진 < 0.85 추가)**, `해석(W2-3)`(표시 시점·프리셋 변경 시 유지·판정 위치 ④단계) · 상태: 구현 (W2-3 #21)
- **`AI-22` 보정 ② 치명 식사 기상 (전 정책)** — 잠든 정착민(`sleep` 작업 `sleep` 단계)에게 `criticalMeal`이 켜지고 음식이 있으면 **특식·정량·절식 모두** 수면을 끝내고(`cancelJob` — 침대 예약 해제) 식사한다. 절식은 마지막 식사 시작 후 `23h`(`NDS-22`)가 지나야 한다(`식사 가능`). 식사를 마치면 수면으로 돌아간다(`EatJob.resumeSleep = true`, `WLD-106`) — 다시 시작하는 수면의 `emergency`는 깨우기 전 수면의 값(`resumeSleepEmergency`)을 물려받는다. `2-1`·`2-2`는 잠든 정착민을 깨우지 않는다. **`NDS-24`(절식·허기 0만 기상)를 대체**한다(절식 허기 0은 `1-2`에 포함).
  - 출처: 디렉터 W2-3 확정(보정 ②), `해석(W2-3)`(복귀 수면의 `emergency` 승계) · 상태: 구현 (W2-3 #21)
- **`AI-23` 보정 ① 소프트 선점 마무리 보호** — 소프트 계층(`2-2`·`2-3`·`2-4`)이 일 작업(3층)을 선점하려 할 때, 작업이 아래 **보호 단계**이면 중단하지 않고 그대로 둔다(그 틱 계층은 보류, 다음 틱에 다시 판정). 보호 단계에 들어선 작업은 끝날 때까지(완료 또는 다른 사유의 취소) 보호된다. 강제 계층(`1-2`·`1-3`·`2-1`)은 보호를 무시하고 즉시 `cancelJob`한다.

  | 작업 | 보호 단계 | 즉시 중단되는 단계 |
  |---|---|---|
  | `cook` | `fetched > 0` OR `stage = 'work'` | 재료를 하나도 안 든 이동(`fetched = 0` AND `stage ≠ 'work'`) |
  | `repair` | `stage = 'work'` | `travel` |
  | `haul` | `stage = 'toStorage'` (들고 목적지로) | `toItem` |
  | `unload` | `stage = 'toSlot'` (보정 ①) | `toStorage` (해치로 가는 빈손) |
  | `deliver` | `stage = 'toSite'` | `toStorage` |
  | `refuel` | `stage = 'toSite'` | `toStorage` |

  - 그 밖의 일 작업(`harvest`·`build`·`sow`·`harvestCrop`, `W2-4` `research` 등)은 단계와 무관하게 즉시 `cancelJob`한다. `harvest`·`build`의 진척은 지정·청사진(`workDone`)에 남는다. `sow`·`harvestCrop`의 진척은 작업 안에 있어 취소 시 사라진다(최대 `farming.sowWorkTicks`/`harvestWorkTicks [T 75]` 작업량 — 손실이 작아 보호하지 않는다).
  - 판정 함수 `isSoftPreemptProtected({ kind, stage, fetched })`(`src/sim/ai`, 월드 타입 비참조).
  - 출처: 디렉터 W2-3 확정(보정 ①), `해석(W2-3)`(보호 = 작업 종료까지 · 재배 진척 손실 명시 — 초안의 "진행도 보존" 서술을 코드 기준으로 정정) · 상태: 구현 (W2-3 #21)
- **`AI-24` 보정 ③ 식량 부재 순수 폴백** — 식사 계층에서 식사 계획(`WLD-106` `getEatPlan`, `chooseFood` 포함)이 `null`이거나 경로가 없으면, 그 계층을 건너뛰고 **같은 틱에** 다음 계층(`1-3`·`2-3`·`2-4`·`3층`)으로 내려간다. 재평가 캐시·쿨다운·"음식 없음" 기록을 저장하지 않고 매 틱 다시 판정한다. 같은 틱 안에서 식사 3계층은 식사 계획 1회 계산을 공유해도 된다(틱을 넘기지 않음).
  - 출처: 디렉터 W2-3 확정(보정 ③), `ARCH-03` · 상태: 구현 (W2-3 #21) (현행 `preemptForNeeds`도 캐시 없이 폴백한다 — 계약으로 고정)
- **`AI-25` 계층 적용 절차** — 정착민마다(`colonistIds` 순, 앞 정착민의 결과·예약을 본다):
  1. 활동 불가(쓰러짐~~·사망~~)는 건너뛴다(`0층`은 ~~`WLD-61`~~ `WLD-170`이 이미 해제).
  2. 현재 작업이 `move`(플레이어 명령) 또는 `eat`(식사 중)이면 손대지 않는다(`WLD-110` 유지 — 직접 명령 우선, 식사는 끝까지).
  3. 잠듦(`sleep` 작업 `sleep` 단계): `criticalMeal`이 켜지고 음식이 있으면 `AI-22`, 아니면 그대로 잔다.
  4. 그 밖에는 `getNeedLayers` 순서대로 첫 **성립** 계층 `T`를 찾는다(식사 계층은 음식이 있어야 성립, 수면·오락 휴식은 항상 성립). 그다음 현재 작업과 비교한다:
     - 작업 없음 → `T`를 시작한다.
     - **수면 이동**(`sleep` 작업 `travel` 단계): 그 작업의 계층 = `criticalSleep`이 켜져 있으면 `1-3`, 아니면 `2-3`. `T`가 그보다 위인 식사 계층이면 `cancelJob` 후 `T`를 시작하고, 아니면(수면 계층이거나 아래 계층·없음) 그대로 둔다.
     - **일 작업**(3층): `T`가 강제 계층이면 `cancelJob` 후 `T`. 소프트 계층이면 `AI-23` 보호 단계일 때 그대로 두고, 아니면 `cancelJob` 후 `T`. 단, `T = recreationRest`이고 `recreation ≥ recreationSlotPreemptBelow [T 85]`이면 그대로 둔다(`AI-05` 이중 문턱 — 보호 판정 전에 먼저 본다).
     - `T`가 없으면 아무것도 하지 않는다.
  5. `T` 시작: 식사 → `WLD-106` 식사 작업(`resumeSleep = false`), 수면 → `WLD-107` 수면 작업(`emergency`는 `AI-21`), 오락 휴식 → 작업 없이 둔다.
  6. 이번 틱 `T = recreationRest`인 정착민은 이어지는 3층 배정(`WLD-43`)에서 제외한다(빈손으로 쉰다).
  - 출처: 디렉터 W2-3 확정(계층 표·강도), `WLD-110`(이동·식사 비선점), 디렉터 결정 2026-12-04(오락 이중 문턱), `해석(W2-3)`(수면 이동의 계층·오락 휴식 = 배정 제외·적용 순서) · 상태: 구현 (W2-3 #21)

### 4-4. 스킬 `0..12` · 재능 3단 · 8버킷 직업 생성 · XP/상한 버퍼/감쇠 (`OQ-104` 최종안 · `AI-30`~`35`)

- **`AI-30` 재능 3단 · 레벨 상한 · 작업 속도 13칸**

  | 재능 | 표기 | XP 배율 `[F]` | 레벨 상한 `[F]` | 감쇠 시작 `[F]` | 감쇠 속도 `[T]` | 감쇠 하락 정지 |
  |---|---|---|---|---|---|---|
  | `none` (일반) | 없음 | ×1 | 6 | 감쇠 없음 | — | — |
  | `passion` (열정) | `★` | ×2 | 9 | 레벨 `≥ 8` | 30 XP/게임시간 | `8 → 7`이면 7레벨 `90%` |
  | `genius` (천재) | `✨` | ×4 | 12 | 레벨 `≥ 10` | 60 XP/게임시간 | `10 → 9`이면 9레벨 `90%` |

  - 레벨 범위 `0..maxLevel [F 12]`. 작업 속도 표(`WLD-46`, `workConfig.skillSpeedByLevel`)를 13칸 `0..12`로 늘린다: `0.20 + 0.16 × L`(0: 0.20 · 5: 1.00 · 9: 1.64 · 10: 1.80 · 11: 1.96 · 12: 2.12).
  - **1막 스킬 허들 원칙:** 1막 필수 설비·제작의 `skillHurdle`은 6레벨 이하(7 이상은 선택 고급품 전용). 현재 등록 허들은 모두 0.
  - 출처: 디렉터 `OQ-104` 최종안(v3, 2026-12-04), `OQ-105`(13칸 연장) · 상태: 구현 (W2-3 #21)
- **`AI-31` 1단계 — 8버킷 직업 · 초기 스킬 레벨** — `generateColonistProfile(rng, config)`. 시작 정착민은 `mapGen` 스트림(`generateMap` 직후, `c1, c2, c3` 순), 합류 정착민은 `storyteller` 스트림(합류 이벤트는 4주차 — `W2-3`은 함수 계약만). 시작 3명 사이의 인위적 분산 보정은 없다.
  - **8버킷** (가중치 `[T 10]` 동일 — 각 12.5%, 7대 스킬 완전 대칭: 스킬마다 주력 1곳·보조 1곳):

    | 버킷 | 주력 (레벨) | 보조 (레벨) | 천재 확률 `[T]` | 직업명 키 (`KO` 라벨) |
    |---|---|---|---|---|
    | `constCraft` | `construction` (4~6) | `crafting` (2~4) | `✨` 8% | `siteForeman` 현장 반장 · `carpenter` 목수 · `shipWelder` 선박 용접공 · `facilityRepairer` 시설 보수공 |
    | `craftRes` | `crafting` (4~6) | `research` (2~4) | `✨` 8% | `mechanic` 기계 수리공 · `precisionTechnician` 정밀 기술자 · `gearModder` 장비 개조가 · `ironworksMaster` 철공소 장인 |
    | `resMed` | `research` (4~6) | `medicine` (2~4) | `✨` 8% | `ecologySurveyor` 생태 조사원 · `fieldResearcher` 현장 연구원 · `geologist` 지질학자 · `soilAnalyst` 토양 분석가 |
    | `medShoot` | `medicine` (4~6) | `shooting` (2~4) | `✨` 8% | `fieldMedic` 야전 의무병 · `rescuer` 구조 대원 · `countryDoctor` 시골 의사 · `erNurse` 응급 간호사 |
    | `shootCook` | `shooting` (4~6) | `cooking` (2~4) | `✨` 8% | `hunter` 사냥꾼 · `forestRanger` 산림 순찰대 · `poachingWarden` 밀렵 감시원 · `campKeeper` 캠프 관리인 |
    | `cookPlant` | `cooking` (4~6) | `plants` (2~4) | `✨` 8% | `headChef` 식당 주방장 · `cafeteriaCook` 급식 조리사 · `baker` 제빵사 · `lodgeKeeper` 산장 관리인 |
    | `plantConst` | `plants` (4~6) | `construction` (2~4) | `✨` 8% | `farmhand` 농장 일꾼 · `lumberjack` 벌목꾼 · `greenhouseKeeper` 온실 관리원 · `orchardKeeper` 과수원지기 |
    | `prodigy` | 무작위 1개 (1~2) | 없음 | `✨` 30% · `✨✨` 6% | `autodidact` 독학자 · `unknownApprentice` 무명 도제 · `wanderingTrainee` 유랑 견습생 · `frontierMigrant` 변방 이주민 |

  - **나머지 스킬** (`SKILL_IDS` 순, 스킬마다 가중 추첨 1회): 일반 7버킷(나머지 5개) 레벨 `[T 0: 45% · 1: 30% · 2: 15% · 3: 10%]`, 원석형(나머지 6개) `[T 0: 50% · 1: 35% · 2: 15%]`(3레벨 없음 — 초반 순수 풋내기 체급, 디렉터 v3).
  - **나이:** `[R 21~48 · 정수 균등 · 같은 스트림 · 생성 시 1회]` 플레이버(노쇠 없음).
  - **추첨 순서 (정착민 1명):** ① 버킷 가중 추첨(`OCCUPATION_BUCKET_IDS` = 위 표 순서) ② 직업명 키 `nextInt(0, 키 수 − 1)` ③ 나이 `nextInt(21, 48)` ④ 스킬 — 일반: 주력 `nextInt(4, 6)` → 보조 `nextInt(2, 4)` → 나머지 `SKILL_IDS` 순 / 원석형: 주력 스킬 `nextInt(0, 6)`(`SKILL_IDS` 인덱스) → 주력 레벨 `nextInt(1, 2)` → 나머지 `SKILL_IDS` 순 ⑤ 재능(`AI-32`). 버킷 표 순서·키 순서가 추첨 결과를 정하므로 config 스펙 테스트로 고정한다.
  - **가중 추첨** `nextWeighted(rng, weights)`(`WLD-02` 확장): 1회 소비, `t = f × Σw`, 누적합이 `t`보다 커지는 첫 인덱스(가중치 0은 뽑히지 않음).
  - 출처: 디렉터 `OQ-104` 최종안(v3), `해석(W2-3)`(추첨 순서·가중 추첨 정의·직업명 키 이름) · 상태: 구현 (W2-3 #21)
- **`AI-32` 2~3단계 — 재능 배정 · 천재 단점 슬롯**
  - **일반 7버킷:**
    1. **첫 재능 (1개 확정):** `level ≥ firstTalentMinLevel [T 2]`인 스킬을 레벨 내림차순으로 세워 위에서 `2`개를 뽑는다(경계 레벨에 동률이 남은 자리보다 많으면 동률 목록(`SKILL_IDS` 순)에서 `nextInt`로 1개씩 비복원 추첨, 아니면 추첨 없음). 뽑힌 2개(`SKILL_IDS` 순)에서 **`level²` 가중 추첨**으로 1개를 고른 뒤 `nextChance(geniusChance [T 0.08])`이면 `genius`, 아니면 `passion`. (주력 4~6·보조 2~4라 후보는 항상 2개 이상.)
    2. **추가 재능 (`passion`만):** 첫 재능 스킬을 뺀 나머지를 `SKILL_IDS` 순으로, `level ≥ 2`인 스킬마다 `nextChance(min(0.85, level² × 0.035))`(`[T]` — 2: 14% · 3: 31.5% · 4: 56% · 5↑: 85%). `level < 2`는 추첨하지 않는다(난수 미소비). 일반 버킷의 천재는 최대 1개.
    3. **단점 슬롯:** `genius`가 있으면 `flawTraitId = 'pending_genius_flaw' [F]`(100%), 없으면 `null`.
  - **원석형 (`prodigy`):**
    1. **기본 재능 2개:** 주력 스킬 + 나머지 6개 중 레벨이 가장 높은 스킬 1개(동률 여러 개면 동률 목록(`SKILL_IDS` 순)에서 `nextInt`, 1개면 추첨 없음; 0~1레벨도 허용 — `0 → 1`·`1 → 2` 구간에도 재능 배율 적용).
    2. **천재 판정 (`f = nextFloat` 1회):** `f < doubleGeniusChance [T 0.06]` → 둘 다 `genius`(`✨✨`) / `f < 0.06 + geniusChance [T 0.30]` → 주력 `genius` + 둘째 `passion` / 그 밖(64%) → 둘 다 `passion`.
    3. **추가 재능:** 나머지 5개 중 `level ≥ 2`인 스킬마다 일반과 같은 `passion` 추첨(`SKILL_IDS` 순).
    4. **단점 슬롯:** `✨✨`(이중 천재)만 `'pending_genius_flaw'`, 단일 천재·비천재는 `null`(초반 체급 약세를 단점 1개로 상쇄 — 디렉터 v3).
  - `W2-3`에서 `flawTraitId`는 시뮬레이션 수치에 영향이 없다(표시만).
  - 참고 분포(Claude 몬테카를로 20만 명, 2026-12-04): 재능 1개 37.9% · 2개 51.7% · 3개 9.4% · 4개 이상 1.0%, 천재 보유 11.5%, 단점 슬롯 7.7%.
  - 출처: 디렉터 `OQ-104` 최종안(v3), `해석(W2-3)`(동률·추첨 소비 규칙) · 상태: 구현 (W2-3 #21)
- **`AI-33` XP 적립 · 레벨업 · 상한 버퍼** — 스킬을 쓰는 작업의 `work` 단계 진척 1회(`WLD-45` ③)마다 — `harvest`(`designationWork[지정].skill`) · `build`·`repair`(`construction`) · `sow`·`harvestCrop`(`growing.skill` = plants) · `cook`(`cooking`) · **W2-4 `research`(`workConfig.research.skill` = research, [`research.md`](research.md) `RES-25`)** — 그 스킬에:
  - `gain = baseXpPerHour [T 100] / ticksPerGameHour × xpMultiplier[재능]`(작업 속도와 무관). 스킬 없는 작업(`haul`·`unload`·`deliver`·`refuel`)과 `eat`·`sleep`·`move`는 적립하지 않는다.
  - 그 스킬을 `workedSkillsById[id]`에 넣는다(이미 있으면 그대로, `SKILL_IDS` 순 유지).
  - **상한 미만:** `xp += gain`; `level < cap`이고 `xp ≥ xpToNext[level]`인 동안 `xp −= xpToNext[level]`, `level += 1`.
  - **상한 버퍼 (디렉터 2026-12-04):** 상한 레벨(`cap[재능]`)에서도 XP를 계속 쌓되 `capBuffer = xpToNext[cap − 1]`까지만 보관한다(`xp = min(xp + gain, capBuffer)`; 상한에 막 올라선 틱의 나머지도 같은 상한으로 자른다). 일반 6 = 16,000 · 열정 9 = 27,000 · 천재 12 = 68,000. 상한을 넘는 레벨은 생기지 않는다(생겨도 상한으로 취급 — 방어).
  - **필요 XP 표** `aiConfig.skill.xpToNext [T]` (인덱스 `L` = `L → L+1`): `[1000, 2600, 5200, 8800, 13000, 16000, 19000, 22000, 27000, 33000, 46000, 68000]`(초반 15일 튜토리얼 · 70~100일 2막 완주 페이싱).
  - 출처: 디렉터 `OQ-104` 최종안(v3) + 상한 버퍼 결정(2026-12-04, 1A 검수 질문), `해석(W2-3)`(적립 시점 = 진척 1회·대상 작업 표) · 상태: 구현 (W2-3 #21)
- ~~**`AI-34` 매시 감쇠**~~ **[개편 R0로 삭제]** — `needsMood` 버킷 틱(`WLD-17`)의 ⑤단계(건강 평가 `WLD-61` 뒤)에서 사망하지 않은 정착민마다 `SKILL_IDS` 순으로:
  - **면제:** ① 재능에 감쇠가 없음(`none`) ② 그 스킬이 `workedSkillsById[id]`에 있음(직전 버킷 이후 1틱 이상 작업) ③ `level < decay.fromLevel`(`passion` 8 · `genius` 10).
  - **감쇠:** `xp −= decay.xpPerHour`(`passion` 30 · `genius` 60). `xp < 0`이면 `level −= 1`, 그리고 새 레벨이 `fromLevel` 미만이면 **`xp = ⌊xpToNext[level] × decayFloorRatio [F 0.9]⌋`**(7레벨 19,800 · 9레벨 29,700에서 정지 — 이후 면제 ③), 아니면 `xp = max(0, xpToNext[level] + xp)`(연속 차감, 예: 열정 9 → 8. `max(0, …)`는 튜닝 방어 — 한 버킷에 최대 1레벨만 내려간다).
  - 그다음 모든 정착민(`colonistIds`)의 `workedSkillsById[id]`를 `[]`로 비운다(이미 비어 있으면 같은 배열).
  - **W2-4:** 같은 버킷에서 이 감쇠(비우기 포함)가 끝난 **뒤** 무드 매시 갱신이 돈다([`mood.md`](mood.md) `MOOD-24`, [`world.md`](world.md) `WLD-116`). 무드의 작업 재능 요인은 `workedSkillsById`가 아니라 현재 작업에서 유도하므로 비우기 순서의 영향을 받지 않는다.
  - 출처: 디렉터 `OQ-104` 최종안(v3: −30/−60 XP/h, 초안 §1의 −15/−40은 구판 표기라 폐기), `해석(W2-3)`(⑤단계 위치·사망자 제외) · 상태: 구현 (W2-3 #21)

### 4-4-1. 시작 정착민 리롤 화면 `[해치 개방]` (W2-6 · `AI-35`~`37`)

> 원 규약(디렉터 `OQ-104` 최종안 + 2026-12-04 분리 결정): `3명 일괄 리롤` + 팀 전체 최대 1명 잠금 + 횟수 무제한, 모든 재능(`★`·`✨`·`✨✨`)과 단점 슬롯을 시작 화면에 즉시 공개(숨김 각성 없음). 리롤은 `generateMap` 뒤 `mapGen` 스트림을 이어서 소비하므로 맵은 바뀌지 않는다. 아래 3개 규칙은 이 규약을 W2-6 구현 단위로 풀어 쓴 것이다(디렉터 W2-6 지시, 2026-12-06).

- **`AI-35` 시작 리롤 순수 모델** — `src/sim/world/start.ts`(계약 `src/sim/world/types/start.ts` `StartDraftApi`). 모두 순수·결정론(입력 불변, 난수는 `mapGen` 스트림만 — `ARCH-05`). `StartDraft`는 앱 세션 상태라 **저장하지 않는다**(Save v9 · `stepWorld` 틱 파이프라인 · `SimCommand` 불변).
  1. **초안 생성 `createStartDraft(seed, config)`** — `streams = createRngStreams(seed)` → `generateMap(streams.mapGen, config.map)` → 맵 생성 뒤의 같은 스트림으로 `config.world.colonistCount` `[F 3]`명을 **슬롯 `0, 1, 2 …` 순서**로 `generateColonistProfile(stream, config.ai)`(`AI-31`·`32`), 스트림은 한 명에서 다음 명으로 이어 쓴다(`WLD-20`과 같은 소비 순서). 결과 `{ seed: seed >>> 0, colonists, lockedIndex: null, mapGen: 마지막 추첨 뒤 스트림 }`. → 같은 시드의 `createWorld`가 `c1, c2, c3`에 주는 프로필·스킬·재능, 그리고 `world.rng.mapGen`과 **같다**.
  2. **리롤 `rerollStartDraft(draft, ai)`** — `draft.mapGen`에서 **이어서**, 잠기지 않은 슬롯만 **인덱스 오름차순**으로 `generateColonistProfile` 1회씩 호출해 그 슬롯을 바꾼다. 잠긴 슬롯은 **같은 객체**를 그대로 둔다. `seed`·`lockedIndex`는 바뀌지 않고 `mapGen` = 마지막 추첨 뒤 스트림. **횟수 제한 없음**(카운터·쿨다운 없음). 다시 뽑을 슬롯이 하나도 없으면(정착민 1명 + 그 슬롯 잠김) 입력 객체를 그대로 반환한다(난수 미소비).
  3. **잠금 토글 `toggleStartLock(draft, index)`** — `index === lockedIndex`면 해제(`null`), 다른 유효 슬롯이면 그 슬롯으로 **잠금 이동**(팀 전체 최대 1명 불변식 — 두 슬롯이 동시에 잠기는 상태는 표현할 수 없다). 유효하지 않은 `index`(정수가 아니거나 `[0, colonists.length)` 밖)는 입력 객체를 그대로 반환. 난수 소비 없음, `colonists`·`mapGen`·`seed` 불변.
  4. **확정 `confirmStartDraft(draft, config)`** — `createWorld(draft.seed, config)`와 **같은 절차**(`WLD-20`·`21`)로 월드를 만들되 ① 시작 정착민 = `draft.colonists`(슬롯 `i` → `c{i+1}`; 위치·건강·우선순위·욕구·무드·XP 0·일과 기본 등 나머지는 `WLD-20`·`21` 그대로), ② `rng.mapGen = draft.mapGen`(나머지 스트림 = `createRngStreams(seed)`). 맵은 같은 시드의 `generateMap`으로 다시 만들므로 **리롤 횟수·잠금 이력과 무관하게 맵·이동 그래프·전력망·기후·창고가 같다**. 리롤 0회 초안의 확정 결과는 `createWorld(seed, config)`와 `toEqual`(하위 호환 100%).
  - **공개 원칙:** 7대 스킬 재능과 단점 슬롯(`flawTraitId`)은 초안에 이미 확정돼 있고 확정 때 그대로 옮긴다(숨김 각성·확정 시 재추첨 없음).
  - **`createWorld` 불변:** 시그니처·반환값을 바꾸지 않는다(기존 테스트·`npm run sim:15d` 그대로). 구현은 `createWorld`·`confirmStartDraft`가 내부 헬퍼를 공유해도 되지만 `createWorld`의 `generateMap` 호출은 1회로 유지한다(테스트 전반의 비용 불변).
  - 출처: 디렉터 `OQ-104` 최종안 + 2026-12-04 분리 결정 + W2-6 지시(2026-12-06), `해석(W2-6)`(초안에 맵을 보관하지 않음 — 직렬화 가능한 작은 상태, 확정 때 `generateMap` 재실행 ≈ 6 ms 실측 · 잠금 대상 무효 인덱스 = 무변경 · 리롤할 슬롯 0개 = 입력 그대로) · 상태: 구현 (W2-6 #28)
- **`AI-36` 시작 화면 진입·전환 (앱)** — `src/app/seed.ts`(계약 `src/app/types.ts` `AppEntryApi`)·`src/app/hooks/`·`src/app/App.tsx`.
  - **URL 진입 `appEntry(search, random)`:**

    | URL 쿼리 | 결과 | 비고 |
    |---|---|---|
    | `seed` 없음 · 무효(`seedFromQuery = null`) | `{ kind: 'setup', seed: randomSeed(random) }` | 일반 진입: 시작 화면 |
    | `?seed=<정수>` (`setup` 없음, 또는 값이 `1`이 아님) | `{ kind: 'field', seed }` | 기존 감사·개발 진입: 즉시 필드 HUD(`viewport-audit` 기존 항목 그대로) |
    | `?seed=<정수>&setup=1` | `{ kind: 'setup', seed }` | 결정론 시작 화면(감사용) |

    - `setupFromQuery(search)` = `setup` 매개변수 값이 **정확히 `'1'`**일 때만 `true`(`0`·빈 값·`true` 등은 없음과 같다). `random`은 시드가 없을 때만 1회 호출한다(`initialSeed`와 같은 규칙). 시드 형식은 `seedFromQuery`(PR-D D-6) 그대로.
  - **초기 시작 화면:** 앱은 `draft = createStartDraft(seed, SIM_CONFIG)`로 시작 화면을 열고(`canCancel = false` — `[닫기]` 없음, ESC·우클릭 무시), 런타임은 리롤 0회 확정 월드(= `createWorld(seed)`)를 **`paused: true`**로 들고 있다(틱·자동저장 없음). 필드 HUD·캔버스 제스처는 오버레이가 막는다.
  - **플레이 중 새 게임:** `시스템 › 저장` 페이지의 `[새 게임]` → 허브를 닫고(`UX-13` 복귀 규칙 그대로) 새 무작위 시드(`randomSeed(Math.random)`)의 초안으로 시작 화면을 연다(`canCancel = true`). 열 때 현재 `{ paused, speed }`를 기억하고 일시정지(`hubOpenCommands` 재사용), `[닫기]`·ESC·우클릭 = 기억한 상태로 복귀(`hubCloseCommands` 재사용) — 월드·선택·알림은 그대로. 개발자 페이지 `[새 맵]`·`[무작위 새 맵]`은 기존대로 **시드 직행**(시작 화면 없음).
  - **`[해치 개방]` 확정:** `next = confirmStartDraft(draft, SIM_CONFIG)` → `runtime.replaceWorld(next)` → 알림 초기화(`resetAlerts`, `WLD-118`·`119`) → 선택·모드·시트 초기화(`resetInteraction`) → 카메라 해치 중앙 + 기지 줌(`resetCameraForWorld`) → 시작 화면 닫기. 결과 = **1일차 06:00(tick 0) · 일시정지 해제 · 1×(`speedOptions[0]`)** — 기억해 둔 복귀 상태는 버린다(확정 월드의 값이 이긴다).
  - 초안·`canCancel`은 React 세션 상태다(새로고침하면 사라짐, 저장 안 함).
  - 출처: W2-6 지시(2026-12-06), `해석(W2-6)`(`setup` 값 `'1'`만 인정 · 무효 시드 = 시드 없음 · 시작 화면 동안 `paused: true` 자리표시 월드 · 새 게임 취소 = 허브 복귀 규칙 재사용) · 상태: 구현 (W2-6 #28)
- **`AI-37` 시작 화면 UI · 에셋 · 감사 규격** — 뷰 모델 `src/ui/startSetup.ts`(계약 `src/ui/types/startSetup.ts` `StartSetupUiApi`), 컴포넌트 `src/ui/setup/StartSetup.tsx`(2단계), 문구 `KO.startSetup`(`src/ui/i18n/ko/setup.ts`), 아이콘 `reroll`·`unlock` + `START_LOCK_ICONS`·`TALENT_GLYPHS`(`src/ui/icons.ts`).
  - **오버레이:** 풀스크린 `data-hud="setup"`(필드 HUD가 아니므로 `UX-16` 20% 점유 예산 대상 아님 — 대신 아래 감사 규격). 안전 영역 변수(`--safe-*`)만큼 안쪽에 배치.
  - **배경 (`A-03`):** `/assets/a03-reroll-bg.webp`를 `object-fit: cover; object-position: center 58%`로 화면 전체에 깔고, 카드 시인성용 딤드 스크림 `rgba(14, 18, 13, 0.28)` ~ `rgba(14, 18, 13, 0.52)`(그라데이션)를 덮는다.
  - **구성 (세로 스크롤 없이 1화면):** ① 상단 헤더 1줄 — `KO.startSetup.texts.title` + 안내 `hint`. ② 중앙 카드 `n`열(슬롯 순, 같은 너비). ③ 하단 액션 바 — `[다시 뽑기]`(`reroll` 아이콘 + 라벨, 보조) + 메인 CTA **`[해치 개방]`**, `canCancel`이면 `[닫기]`(`close` 아이콘 버튼).
  - **카드 (`startSetupModel` 1장):** 머리 행 = `colonist` 아이콘(색 `PALETTE.colonist[index % length]` — 확정 뒤 로스터 색과 같다) + 직업명(`KO.occupations[occupationKey]`) + 나이(`texts.age` `{n}세`) + **잠금 토글**(44×44 px, 아이콘 `START_LOCK_ICONS` 잠김 `lock` / 풀림 `unlock`, `aria-pressed`, aria-label = `buttons.lock`·`buttons.unlock` 라벨, 탭 = `toggleStartLock`). 단점 슬롯이 있으면 배지 `KO.colonyHub.flawPending`(길게 누르기 = `flawTip`). 스킬 7행(`SKILL_IDS` 순) = `KO.skills` + 레벨 숫자 + 재능 글리프 `TALENT_GLYPHS`(`★` 열정 · `✨` 천재, 일반 = 없음). 잠긴 카드는 테두리 강조.
    - `✨✨`(원석형 이중 천재)는 두 스킬 행의 `✨` + 단점 배지로 드러난다(카드 단위 별도 배지 없음).
  - **문구 길이:** 버튼 라벨은 **공백을 뺀 글자 4자 이하**(`해치 개방`·`다시 뽑기` — 디렉터 확정 문구, 시작 화면 전용 규칙). 잠금·닫기는 아이콘 전용(라벨 = aria/툴팁 머리).
  - **데이터 속성 계약 (`viewport-audit`):** 오버레이 `data-hud="setup"`, 카드 `data-setup-card="<index>"` + `data-locked="true|false"`, 잠금 버튼 `data-setup-lock="<index>"`, 액션 `data-setup-action="reroll|confirm|cancel"`, 저장 페이지 `data-save-action="newGame"`.
  - **`viewport-audit` 규격 (852×393 · 780×360 × plain/notch, 2단계에서 확장):**
    - 상태 `setup`(새 페이지 `?seed=1&setup=1`), `setup-locked`(슬롯 1 잠금 + `[다시 뽑기]` 1회), `setup-newgame`(`?seed=1` 필드 → `≡ › 시스템 › 저장 › [새 게임]`, `[닫기]` 표시).
    - 측정: `data-hud="setup"` 안 모든 버튼 판정 박스 ≥ 44×44 px · 노치 모드에서 모든 상호작용 요소가 안전 영역 안 · 텍스트 오버플로 0 · 오버레이 세로 스크롤 0(`scrollHeight ≤ clientHeight`) · 카드 수 = `colonistCount` · 배경 이미지 로드(`naturalWidth > 0`) · 시작 화면 동안 필드 HUD(`data-hud="field"`) 비표시.
    - 상호작용: 기존 `?seed=1` = 시작 화면 없이 필드 HUD(128항목 회귀) · 잠금 탭 → 그 카드만 `data-locked="true"` · 다른 카드 탭 → 잠금 이동(항상 최대 1개) · 같은 카드 재탭 → 해제 · `[다시 뽑기]` → 잠긴 카드 문구 불변, 다른 카드 중 1장 이상 변경 · `[해치 개방]` → 오버레이 사라짐, 필드 HUD 표시, 일시 지표 `Day 1 · 06:00`, 일시정지 아님, 배속 1× · `setup-newgame`의 `[닫기]` → 월드 그대로(일시 지표 불변)·허브 닫힘.
  - **PWA 아이콘 (`A-02`):** `public/manifest.webmanifest` = `icon-192.png`(192) · `icon-512.png`(512, 일반) · `icon-maskable-512.png`(512, `purpose: "maskable"`) 3종, 구 SVG 자리표시(`icons/icon.svg`)는 제거. `index.html` 파비콘·`apple-touch-icon` = `/icons/icon-192.png`. Workbox 프리캐시에 `webp` 포함(`vite.config.ts` — 오프라인에서도 배경 표시, `ART_PIPELINE.md` 래스터 가드: 단일 ≤ 250 KB).
  - 출처: W2-6 지시(2026-12-06), `ARCH-15`·`ARCH-17`, `UX-16`, `해석(W2-6)`(버튼 라벨 공백 제외 4자 · `✨✨` 표시 방식 · 데이터 속성 이름 · 배경 경로 `public/assets/`(디렉터 배치) vs `ART_PIPELINE.md` §1 `public/art/` 표기 차이는 문서 측 후속) · 상태: 구현 (W2-6 #28 — 뷰 모델·화면 `src/ui/setup/StartSetup.tsx`·`viewport-audit` `setup`·`setup-locked`·`setup-newgame` 포함)

### 4-5. 관리 허브 · HUD (`P1a-05` · `UX-02` · `AI-40`~`44`)

- **`AI-40` 허브 탭** — `≡` 관리 허브(`UX-13`) 최상위 탭을 **`정착민` · `물자` · `시스템`** 3개로 늘린다(연구·생산은 `W2-4`, 연대기는 `P1c`). 서브페이지: 정착민 `[개인 · 작업 · 일과]`, 물자 `[재고]`, 시스템 `[저장 · 개발자]`. 열면 자동 일시정지, 닫으면 직전 배속·일시정지 복귀(`P0-01` 동작 유지). **마지막 탭·서브페이지를 세션 동안 기억**하고, 처음 열 때는 `정착민 › 개인`. 모든 라벨 4자 이하.
  - **W2-4:** 최상위 탭을 `정착민 · 연구 · 생산 · 물자 · 시스템` 5개로 늘린다([`research.md`](research.md) `RES-30`·`40`). 첫 탭·세션 기억 규칙은 그대로.
  - 출처: `UX-13`·`UX-14`, `P1a-05`, `해석(W2-3)`(첫 탭 · 세션 기억) · 상태: 구현 (W2-3 #21) / W2-4 탭 추가 미구현
- **`AI-41` 정착민 › 개인 · 작업**
  - **개인:** 정착민 1명 상세(위쪽 정착민 칩 행에서 선택, 기본 = 필드에서 선택된 정착민, 없으면 첫 생존 정착민) — 직업명·나이(구 세이브 `null`은 `—`), 현재 활동, 욕구 3종·영양실조/탈진(`colonistNeedsModel` 재사용), 건강 요약, 식사 정책 3버튼(`setFoodPolicy`), 7대 스킬 행(레벨 `0..12` + 재능 아이콘 `★`/`✨` + XP 진행 바: 상한 미만 `xp / xpToNext[level]`, 상한이면 `MAX` + 버퍼 충전율 `xp / xpToNext[cap − 1]`), `flawTraitId ≠ null`이면 단점 예고 배지(툴팁 = 특성 도입 시 공개).
  - **작업:** 행 = 생존 정착민(`colonistIds` 순), 열 = `workTypeOrder`에서 `firefighting`을 뺀 10열(`OQ-111`: 환자·치료·조리·사냥·건설·원예·제작·운반·청소·연구).
    - **활성 열** = `workConfig`가 실제 작업을 연결한 작업 열(파생: `designationWork[*].workType` ∪ `construction` ∪ `hauling` ∪ `growing` ∪ `cooking` → `W2-3`은 조리·건설·원예·운반 4열). 셀 탭 = `setWorkPriority`로 `1 → 2 → 3 → 4 → 0 → 1` 순환(`0` = `—`), 셀 터치 판정 44px.
    - **잠금 열**(나머지 6열: 환자·치료·사냥·제작·청소·연구): 흐림 + 잠금 아이콘, 탭 무반응, 저장된 우선순위는 그대로 둔다.
    - **W2-4:** 파생식에 `workConfig.research.workType`이 더해져 활성 열 = 조리·건설·원예·운반·**연구** 5열, 잠금 열 = 환자·치료·사냥·제작·청소 5열([`research.md`](research.md) `RES-31`). 개인 페이지에 무드 블록 추가([`mood.md`](mood.md) `MOOD-41`).
  - 출처: `GDD §2-5`, `OQ-111`, `P1a-05`, 디렉터 확정(Q4), `해석(W2-3)`(활성 열 파생 · 순환 순서 · XP 바 표시) · 상태: 구현 (W2-3 #21)
- **`AI-42` 정착민 › 일과** — 생존 정착민마다 프리셋 4버튼 `[표준] [야간] [휴양] [비상]`(현재 = 눌림, 탭 = `setSchedulePreset`)과 24칸 색 타임라인(`00..23`, 슬롯 4색, 읽기 전용) + 현재 시각 표식(`getGameTime(tick).hour`).
  - 출처: `OQ-113`, `P1a-05`, 디렉터 확정(Q3) · 상태: 구현 (W2-3 #21)
- **`AI-43` 물자 › 재고 · `UX-02` 식량 지표 연결**
  - **재고:** 범주별(`원자재`·`식재료`·`조리식`·`보존식` = `ITEM_CATEGORIES` 순) 품목 행(`ITEM_KIND_IDS` 순) — 총량 = 창고 + 바닥 묶음(운반 중 제외), 창고/바닥 내역, 부패 품목은 개수 가중평균 신선도 %(창고 `storageFreshness`와 바닥 묶음), 위쪽에 `[식량 n일]`(`foodIndicator`와 같은 값). 총량 0인 품목은 숨긴다(원자재 4종은 항상 표시).
  - **`UX-02`:** 좌상단 `[식량 n일]` 탭 = `관리 허브 › 물자 › 재고` 직행(`W2-2`의 임시 구역 렌즈 토글을 교체). 길게 누르기(툴팁 + 구역 렌즈 미리보기)는 그대로. 구역 렌즈는 우상단 `[렌즈]`와 `[구역 ▸]` 도구 자동 점등으로 계속 쓴다.
  - 출처: `UX-02`, `P1a-05`, 디렉터 확정(Q4), `해석(W2-3)`(총량 정의 · 0 숨김) · 상태: 구현 (W2-3 #21)
- **`AI-44` W2-2 비차단 UI 정리 2건 · 달력 표기**
  - ① `src/ui/needsFood.ts` `zoneToolCommands`가 `VIEW_CONFIG`를 직접 import하지 않고 주입된 `view`를 쓴다. ② 구역 기본 설정(적치: 보통 우선순위·전체 프리셋 범주·거부 없음 / 재배: 벼) 생성을 `src/ui/selection.ts`와 `needsFood.ts`에서 단일 헬퍼로 합친다.
  - 좌상단 일시 지표는 `WLD-16` 확정 표기 **`Day N · HH:MM`** 한 덩어리로 보여 준다(문구 템플릿은 `ko.ts`, 기본 온대림 모드 — 월·연도·계절 표시 없음).
  - 출처: `W2-2` 검수 이관(#19), 디렉터 확정(2026-12-04 `WLD-16`) · 상태: 구현 (W2-3 #21)

### 4-6. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 (월드 측 호출) | 단계 | 주기 |
|---|---|---|
| `setWorkPriority` · `setSchedulePreset` 적용 (`AI-10`·`11`) | ① | 명령 시 |
| `getScheduleSlot` · `getNeedLayers` · `isSoftPreemptProtected` → 선점 적용 (`AI-20`~`25`) | ③ 할당 직전 | 매 틱 |
| XP 적립 `gainSkillXp` (`AI-33`) | ④ 작업 진척 | `work` 단계 진척마다 |
| 수면 기상·비상 탈출 (`AI-21`) | ④ 수면 진행 | 매 틱 |
| 스킬 감쇠 `decaySkillHour` + `workedSkillsById` 비우기 (`AI-34`) | ⑤ 건강 평가 뒤 | `needsMood` 버킷(375틱, 오프셋 225) |
| `generateColonistProfile` (`AI-31`·`32`) | 월드 생성(`WLD-20`) · (4주차) 합류 | 1회 |
| `createStartDraft` · `rerollStartDraft` · `toggleStartLock` · `confirmStartDraft` (`AI-35`, W2-6) | **틱 밖** — 앱 시작 화면(`AI-36`), 확정 = 월드 생성 | 화면 열기 · 탭마다 · `[해치 개방]` 1회 |

### 4-7. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 잠듦 + `1-2` + 음식 있음 (특식·정량) | 깨어 식사 → 끝나면 다시 수면(`emergency` 승계) | `AI-22` |
| 잠듦 + `1-2` 허기 조건 + 절식 23h 미경과 | `식사 가능` 아님 → 계속 잠 | `AI-22`, `NDS-22` |
| 잠듦 + `2-1` (허기 < 15, 영양실조 < 0.40, 허기 > 0) | 깨우지 않음 | `AI-21` |
| `1-2` 조건 + 음식 없음 + `rest = 0` | 같은 틱 `1-3` 위급 수면 | `AI-24` |
| `2-2` + `cook`(`fetched > 0`) | 보류 → 조리 완료 후 식사 | `AI-23` |
| `2-1` + `cook`(`fetched > 0`) | 즉시 `cancelJob`(든 재료는 바닥) → 식사 | `AI-20`·`23` |
| `work` 슬롯 + `rest = 20` + `standard` | 일반 수면 억제 → 일 유지 (`rest = 0`에서 `1-3`) | `AI-04` |
| `work` 슬롯 + `rest = 0` + `emergencyWork` + 탈진 < 0.85 | 일 유지 → 탈진 ≥ 0.85에서 `1-3`(`emergency`) → 비수면 슬롯 `rest ≥ 25` AND 탈진 < 0.85에 기상 | `AI-20`·`21` |
| `recreation` 슬롯 + 오락 70 + `haul`(`toStorage`) | 보류 → 적치 완료 후 오락 휴식 | `AI-05`·`23` |
| `recreation` 슬롯 + 오락 70 + `harvest` 진행 | 즉시 `cancelJob`(지정·진척 유지) → 쉼 | `AI-05`·`23` |
| `recreation` 슬롯 + 오락 87 + `harvest` 진행 | 선점선(85) 위 → 하던 일 계속, 끝나면 새 일 없이 쉼 | `AI-05` |
| `recreation` 슬롯 + 오락 87 + 작업 없음 | 배정선(90) 아래 → 쉼 (90에서 다시 일) | `AI-05` |
| 수면 이동 중(일반) + `2-2` + 음식 있음 | 식사가 위 → 취소 후 식사 | `AI-25` |
| 수면 이동 중 + `rest = 0`(`1-3`) + `2-1` | `1-3`이 위 → 계속 침대로 | `AI-25` |
| `setWorkPriority(0)` 열 = 진행 중 일 작업 열 | 같은 1단계에서 즉시 `cancelJob` | `AI-10` |
| `move` 명령 중 + `1-2`/`2-2` | 비선점(도착 후 다음 할당에서 판정), `0층`만 해제 | `AI-25`, `WLD-110` |
| 식사 중 + `1-3` (`rest = 0`) | 식사를 끝까지(식사 비선점) → 다음 틱 수면 | `AI-25` |
| `needsMood` 버킷 + 그 시간에 그 스킬로 1틱 이상 작업 | 그 스킬 감쇠 면제, 버킷 후 목록 비움 | `AI-34` |
| 열정 8레벨 0 XP에서 −30 | 7레벨 19,800 XP에서 정지 | `AI-34` |
| 열정 9레벨(상한) 버퍼 20 XP에서 −30 | 8레벨 26,990 XP(연속 차감) | `AI-33`·`34` |

### 4-9. 개편 R0 (2026-12-15)

- **일과 프리셋 `emergencyWork` 삭제 (`AI-02`·`AI-21` 개정)** — 비상 근무령(`ORD-10`~`12`)이 사라져 이 프리셋으로 들어갈 길이 없고, 설계도 §4-3 PR-R0 ③ 불변식 4(`src/sim/**`에 `emergencyWork` 심볼 0건)를 지키려고 프리셋 `'emergencyWork'`와 그 분기(`criticalSleep`의 탈진 기준 · `SleepJob.emergency` · `EatJob.resumeSleepEmergency` · 비상 기상)를 지운다. 남는 프리셋: `standard` · `nightShift` · `conserve`. `criticalSleep = rest = 0`. 일과표 자체는 R4에서 정리(`해석(개편 R0 1B)`).
- **`AI-34` 삭제** — 매시 스킬 감쇠(`decaySkillsHour`·`decaySkillHour`와 설정 `decay`)를 지운다. `workedSkillsById`는 재능 무드 판정용으로 그대로 기록한다. 근거: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q6-1. XP 곡선 가속(0.65~0.70×)은 R4.

## 5. 수식

```
slot              = presets[preset ?? defaultPreset][getGameTime(tick).hour]
mealOk            = wantsToEat({ needs, policy, tick })                                    (NDS-20, 깨어 있는 기준 — W2-3 1B 시그니처)
criticalMeal      = mealOk ∧ (hunger = 0 ∨ (malnutrition ≥ 0.40 ∧ hunger < 15))
criticalSleep     = preset = emergencyWork ? exhaustion ≥ 0.85 : rest = 0
warningMeal       = mealOk ∧ hunger < 15
normalMeal        = mealOk
normalSleep       = slot ≠ work ∧ (rest ≤ 25 ∨ (slot = sleep ∧ rest < 75))
recreationRest    = slot = recreation ∧ recreation < 90          (새 3층 배정 차단)
recreationPreempt = recreationRest ∧ recreation < 85              (진행 중 일 작업 소프트 선점)
emergencyWake     = job.emergency ∧ slot ≠ sleep ∧ rest ≥ 25 ∧ exhaustion < 0.85

gainPerWorkTick   = baseXpPerHour / ticksPerGameHour × xpMultiplier[talent]                (XP/틱)
capBuffer         = xpToNext[cap[talent] − 1]
decay (hour)      = xp − decayPerHour[talent];  xp < 0 →  level − 1,
                    xp = level < fromLevel ? ⌊xpToNext[level] × 0.9⌋ : max(0, xpToNext[level] + xp)
                    (max(0, …) = 튜닝으로 xpPerHour > xpToNext[level]이 돼도 음수 XP·2단 하락을 막는 방어, 시간당 최대 1레벨)
skillSpeed(L)     = 0.20 + 0.16 × L                                                         (L = 0..12)
extraPassion(L)   = min(0.85, L² × 0.035)                                                   (L ≥ 2)
firstTalentPick   ∝ L²                                                                       (상위 2개 중)
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 비고 |
|---|---|---|---|---|---|
| 기본 일과 프리셋 | `[F]` | `standard` | — | `ai.defaultPreset` | `OQ-113` |
| 프리셋 4종 24칸 | `[T]` 디렉터 확정 초기값 | `AI-01` 표 | 슬롯/시 | `ai.presets.*` | 변경은 디렉터 승인 |
| 수면 슬롯 취침선 / 오락 복귀선 | `[T 75]` / `[T 90]` | `< 75` / `≥ 90` | 휴식 / 오락 | `ai.schedule.sleepSlotStartBelow` · `recreationSlotResumeAtOrAbove` | 디렉터 Q2 |
| 오락 슬롯 선점선 | `[T 85]` | `< 85` | 오락 | `ai.schedule.recreationSlotPreemptBelow` | 디렉터 2026-12-04 (이중 문턱, `< 복귀선`) |
| 치명 식사 (영양실조 / 허기) | `[F]` | `≥ 0.40` / `< 15` (또는 허기 0) | 비율 / 허기 | `ai.preempt.criticalMalnutritionAtOrAbove` · `criticalHungerBelow` | `NDS-42` 중증 하한과 같은 값 |
| 경고 식사 허기 | `[F]` | `< 15` | 허기 | `ai.preempt.warningHungerBelow` | |
| 비상 위급 수면 (탈진 진입 / 기상 휴식) | `[F]` | `≥ 0.85` / `≥ 25` (기상은 탈진 `< 0.85`도 필요) | 비율 / 휴식 | `ai.preempt.emergencyExhaustionAtOrAbove` · `emergencyWakeRestAtOrAbove` | 기상 탈진 조건: 디렉터 2026-12-04 |
| 일반 수면 · 기상 | `[F]` | `≤ 25` / `≥ 100` | 휴식 | `needs.rest.sleepAtOrBelow` · `wakeAtOrAbove` | `NDS-11` 재사용 |
| 작업 우선순위 범위 | `[F]` | `0..4` (0 = 안 함) | 정수 | `work.priorityRange` | `GDD §2-5` |
| 최대 레벨 | `[F]` | 12 | 레벨 | `ai.skill.maxLevel` | `OQ-104` v3 |
| 재능 XP 배율 (일반 / 열정 / 천재) | `[F]` | 1 / 2 / 4 | 배 | `ai.skill.talents.*.xpMultiplier` | |
| 재능 상한 | `[F]` | 6 / 9 / 12 | 레벨 | `ai.skill.talents.*.levelCap` | |
| 상한 버퍼 | `[F]` | `xpToNext[cap − 1]` (16,000 / 27,000 / 68,000) | XP | (파생) | 디렉터 2026-12-04 |
| 감쇠 시작 (열정 / 천재) | `[F]` | `≥ 8` / `≥ 10` | 레벨 | `ai.skill.talents.*.decay.fromLevel` | |
| 감쇠 속도 (열정 / 천재) | `[T 30]` / `[T 60]` | 30 / 60 | XP/게임시간 | `ai.skill.talents.*.decay.xpPerHour` | 디렉터 v3 |
| 감쇠 정지 비율 | `[F]` | 0.9 | 비율 | `ai.skill.decayFloorRatio` | 7레벨 19,800 · 9레벨 29,700 |
| 기본 작업 XP | `[T 100]` | 100 | XP/게임시간 (작업 틱마다 `100/375`) | `ai.skill.baseXpPerHour` | |
| 필요 XP 12칸 | `[T]` | 1000 · 2600 · 5200 · 8800 · 13000 · 16000 · 19000 · 22000 · 27000 · 33000 · 46000 · 68000 | XP | `ai.skill.xpToNext` | 디렉터 v3 |
| 작업 속도 13칸 | `[T]` | `0.20 + 0.16 × L` (0.20 ~ 2.12) | 배 | `work.skillSpeedByLevel` | `OQ-105` 연장 |
| 직업 버킷 가중치 | `[T 10]` | 8종 동일 | — | `ai.generation.buckets.*.weight` | |
| 일반 주력 / 보조 레벨 | `[T]` | 4~6 / 2~4 | 레벨 | `ai.generation.general.mainLevel` · `subLevel` | |
| 일반 나머지 레벨 분포 | `[T]` | 0: 0.45 · 1: 0.30 · 2: 0.15 · 3: 0.10 | 확률 | `ai.generation.general.otherLevelWeights` | |
| 일반 첫 재능 (최소 레벨 / 후보 수 / 천재) | `[T]` | 2 / 2 / 0.08 | — | `ai.generation.general.*` | |
| 원석형 주력 레벨 / 나머지 분포 | `[T]` | 1~2 / 0: 0.50 · 1: 0.35 · 2: 0.15 | — | `ai.generation.prodigy.*` | 디렉터 v3 |
| 원석형 이중 천재 / 단일 천재 | `[T]` | 0.06 / 0.30 | 확률 | `ai.generation.prodigy.doubleGeniusChance` · `geniusChance` | |
| 추가 열정 (최소 레벨 / 계수 / 상한) | `[T]` | 2 / 0.035 × L² / 0.85 | — | `ai.generation.extraPassion.*` | |
| 천재 단점 슬롯 id | `[F]` | `'pending_genius_flaw'` | — | `ai.generation.geniusFlawTraitId` | 효과 없음(`W2-3`) |
| 나이 | `[R 21~48 · 정수 균등]` | 21..48 | 세 | `ai.generation.ageRange` | 노쇠 없음 |

## 7. 난수 사용처 (`ARCH-05`)

| 사용처 | 범위 | 분포 | 스트림 | 추첨 시점 | 근거 |
|---|---|---|---|---|---|
| 직업 버킷 | 8종 | 가중 (`nextWeighted`) | `mapGen`(시작) / `storyteller`(합류) | 정착민 생성 시 1회 | `AI-31` |
| 직업명 키 | 버킷당 4개 | 정수 균등 | 같은 스트림 | 생성 시 1회 | `AI-31` |
| 나이 | 21~48 | 정수 균등 | 같은 스트림 | 생성 시 1회 | `AI-31` |
| 주력·보조 레벨 / 원석형 주력 스킬 | 표 | 정수 균등 | 같은 스트림 | 생성 시 1회씩 | `AI-31` |
| 나머지 스킬 레벨 | 0~3 / 0~2 | 가중 | 같은 스트림 | 스킬마다 1회(`SKILL_IDS` 순) | `AI-31` |
| 동률 정리 (첫 재능 후보 · 원석형 둘째) | 동률 목록 | 정수 균등 | 같은 스트림 | 동률일 때만 | `AI-32` |
| 첫 재능 선택 / 천재 판정 / 추가 열정 | — | `L²` 가중 / 베르누이 / 베르누이 | 같은 스트림 | 생성 시 (`level ≥ 2` 스킬만 추가 열정 추첨) | `AI-32` |
| 시작 리롤 (W2-6) | 잠기지 않은 슬롯 | 위 표 그대로(정착민 1명 = `generateColonistProfile` 1회) | `mapGen` — 초안의 `mapGen`에서 이어서 | `[다시 뽑기]` 탭마다, 잠기지 않은 슬롯을 인덱스 오름차순으로 | `AI-35` |

- 선점·일과·XP·감쇠는 난수를 쓰지 않는다. 시작 정착민 생성은 `generateMap`이 `mapGen`을 다 쓴 뒤에 소비하므로 같은 시드의 맵은 바뀌지 않지만, **시작 스킬은 W2-2 이전과 달라진다**(`WLD-20` 3~6 균등 → `AI-31`). 구 세이브의 스킬은 그대로다.
- **W2-6 (`AI-35`):** 시작 리롤도 `mapGen`을 `generateMap` 뒤에서만 소비하므로 리롤 횟수와 무관하게 맵은 같다. 리롤한 게임의 `world.rng.mapGen`은 마지막 리롤 뒤 상태라 같은 시드의 리롤 없는 게임과 다를 수 있다(맵 생성 이후 `mapGen`을 읽는 틱 규칙은 현재 없음).

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 구 세이브(v6 이하) 정착민 | 재능 전부 `none`(상한 6 — 구 생성 3~6과 충돌 없음), XP 0, 프로필 `null`, 프리셋 표준 | `WLD-87` | `save.test.ts` › `WLD-87 a real W2-2 v6 save ...` |
| 일반 재능 6레벨 | 상한 6, XP는 버퍼 16,000까지 쌓이지만 감쇠 없음 | `AI-33` | `ai.test.ts` › `AI-33 at the cap XP still accumulates up to the buffer ...`, `AI-34 exemptions ...` |
| 상한 레벨에 막 오름 + 남은 XP | 나머지를 버퍼로 넘기되 `xpToNext[cap − 1]`로 자름 | `AI-33` | `ai.test.ts` › `AI-33 reaching the cap clamps the remainder ...` |
| 감쇠로 버퍼가 0 미만 (열정 9) | 8레벨, `27000 + xp` | `AI-34` | `ai.test.ts` › `AI-34 continuous subtraction above fromLevel ...` |
| 쓰러진 정착민의 감쇠 | 감쇠한다(일을 못 하므로 면제 없음), 사망자는 감쇠 없음 | `AI-34` | `aiWorld.test.ts` › `AI-34 a dead colonist never decays; an incapacitated one does` |
| 비상 위급 수면 중 프리셋을 표준으로 변경 | `emergency` 유지 → 새 프리셋 슬롯이 `sleep`이 아니면 `rest ≥ 25`(탈진 `< 0.85`)에 기상 | `AI-21` | `aiWorld.test.ts` › `AI-21 the emergency flag is kept when the preset changes ...` |
| `sleep` 슬롯에서 잠들어 `work` 슬롯이 됨 | `100`까지 계속 잠(완충 잠금, 3층 비선점) | `AI-04`·`21` | `aiWorld.test.ts` › `AI-21 a sleeper keeps sleeping into the work slot ...` |
| 수면 이동 중 슬롯이 `work`로 바뀜 | 계속 침대로 가서 `100`까지 잠 | `AI-25` | `aiWorld.test.ts` › `AI-04/25 a sleep travel started before the work slot ...` |
| 오락 휴식 중 `2-2` 식사 | 식사가 위 → 식사 | `AI-20` | `ai.test.ts` › `AI-20 every layer on at once is returned highest first ...` |
| 오락 휴식 정착민 | 3층 배정 없음 → `idle`(rest 단계) | `AI-25` | `aiWorld.test.ts` › `AI-05 recreation < 90 takes no new work ...` |
| 오락 89.99에서 일하는 중 (오락 슬롯) | 계속 일함(선점선 85 위) — 떨림 없음 | `AI-05` | `aiWorld.test.ts` › `AI-05 a running harvest: recreation 87 ...` |
| 비상 위급 수면 중 `rest ≥ 25`인데 탈진 ≥ 0.85 (튜닝 변경 시) | 계속 잠 — 탈진 < 0.85가 되면 기상 | `AI-21` | `aiWorld.test.ts` › `AI-21 emergency sleep ends outside the sleep slot ...` |
| 원석형 나머지 6개가 모두 0 | 둘째 재능 = 동률 6개 중 `nextInt` 1개(0레벨 재능 허용) | `AI-32` | `ai.test.ts` › `AI-32 edge: a prodigy whose other six skills are all 0 ...` |
| 일반 버킷에서 보조·다른 스킬이 같은 레벨로 2위 동률 | 동률 목록에서 `nextInt`로 1개 | `AI-32` | `ai.test.ts` › `AI-32 edge: a general colonist with a tie at the candidate boundary ...` |
| `setSchedulePreset` 같은 값 · `setWorkPriority` 같은 값 | 같은 월드 객체(이벤트 없음) | `AI-10`·`11` | `commands.test.ts` › `AI-10 the same value again ...`, `AI-11 success always writes an entry ...` |
| `setWorkPriority` 잠금 열(예: 연구) | 시뮬레이션은 받아들임(UI만 잠금) | `AI-10`, `AI-41` | `commands.test.ts` › `AI-10 every integer in priorityRange is accepted; locked columns ...` |
| `firefighting` 우선순위 변경 | 받아들임(작업이 없어 효과 없음, UI 숨김) | `OQ-111` | `commands.test.ts` › `AI-10 every integer in priorityRange is accepted; ... firefighting ...` |
| (W2-6) 리롤 0회로 `[해치 개방]` | `createWorld(seed, config)`와 `toEqual` | `AI-35` | `start.test.ts` › `AI-35 a draft with 0 rerolls confirms to exactly createWorld ...` |
| (W2-6) 잠긴 슬롯을 다시 탭 / 다른 슬롯 탭 | 해제(`null`) / 잠금 이동 — 동시에 2명 잠금 불가 | `AI-35` | `start.test.ts` › `AI-35 toggle: lock, unlock the same slot, move the lock ...` |
| (W2-6) 잠금 대상 인덱스가 범위 밖·정수 아님 | 입력 그대로(무변경) | `AI-35` | `start.test.ts` › `AI-35 toggle: an invalid index returns the input itself ...` |
| (W2-6) 다시 뽑을 슬롯 0개 (정착민 1명 + 잠금) | 입력 그대로, 난수 미소비 | `AI-35` | `start.test.ts` › `AI-35 edge: nothing to redraw ...` |
| (W2-6) `?seed=abc` · `?setup=1`만 · `?seed=7&setup=0` | 시작 화면(무작위 시드) · 시작 화면(무작위 시드) · 필드 직행(시드 7) | `AI-36` | `seed.test.ts` › `AI-36 appEntry ...` |

## 9. 수용 테스트 목록

> `1B`(2026-12-05) 작성, 2단계(2026-12-05, #21) 구현으로 1단계 RED 121건이 모두 통과해 `✅ 커버`로 갱신했다(`npm test` 947/947). config 스펙 테스트와, W2-2와 같은 동작을 고정하는 일부 월드 테스트(이동·식사 비선점, 음식 부재 폴백, 절식 수면자 기상 등 7건)는 1단계부터 통과했다.

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `AI` 수치 | `ai.test.ts` › `aiConfig spec (ai.md §6)` › 7건 (`[F] AI-01 default preset ...`, `[T] AI-01 preset time layout ...`, `[T] AI-03/05 slot thresholds ...`, `[F] AI-20/21 layer thresholds ...`, `[F] AI-30 skills 0..12 ...`, `[T] AI-31 eight buckets ...`, `[T] AI-31/32 generation numbers ...`) | ✅ 커버 (config) |
| `계약` | `ai.test.ts` › `AI module surface (W2-3)` › `exports every AiApi function`, `id lists ...` | ✅ 커버 |
| `ARCH-01` (AI) | `arch.test.ts` › `static architecture checks` › `ARCH-01 (AI, W2-3): src/sim/ai imports only its own modules, sim/needs and sim/rng (never sim/world)` | ✅ 커버 |
| `AI-01` | `ai.test.ts` › `aiConfig spec (ai.md §6)` › `[F] AI-01 default preset standard; ...`, `[T] AI-01 preset time layout (director 2026-12-04)` | ✅ 커버 (config) |
| `AI-02` | `ai.test.ts` › `AI-02 getScheduleSlot` › 2건; `aiWorld.test.ts` › `AI-02 schedule preset and slot in the world` › 2건 | ✅ 커버 |
| `AI-03` | `ai.test.ts` › `AI-20 getNeedLayers` › `AI-03 sleep slot: 2-3 when rest < 75 (74.99 on, 75 off)`; `aiWorld.test.ts` › `AI-03/04/21 sleep and the schedule` › `AI-03 sleep slot: bedtime when rest < 75; rest 75 stays awake` | ✅ 커버 |
| `AI-04` | `ai.test.ts` › `AI-20 getNeedLayers` › `AI-04 work slot suppresses only 2-3 ...`; `aiWorld.test.ts` › `AI-03/04/21 sleep and the schedule` › `AI-04 work slot: rest <= 25 does not start a normal sleep ...`, `AI-04/25 a sleep travel started before the work slot keeps going after 07:00 ...` | ✅ 커버 |
| `AI-05` | `ai.test.ts` › `AI-20 getNeedLayers` › `AI-05 recreation slot: 2-4 recreationRest while recreation < 90 ...`; `aiWorld.test.ts` › `AI-05 recreation slot (resume 90 / pre-empt 85)` › 3건 | ✅ 커버 |
| `AI-10` | `commands.test.ts` › `AI-10 setWorkPriority` › 7건 (성공·같은 값 무변경·범위 전체/잠금 열/소방 수락·거부 순서·0 즉시 취소(수확·보호 운반)·다른 열 유지); `aiWorld.test.ts` › `AI-10 / AI-33 getJobWorkType · getJobSkill` › 2건 | ✅ 커버 |
| `AI-11` | `commands.test.ts` › `AI-11 setSchedulePreset` › 3건 (성공·같은 값·거부 순서·진행 작업 유지) | ✅ 커버 |
| `AI-20` | `ai.test.ts` › `AI-20 getNeedLayers` › 12건 (경계·전 계층 순서·순수성); `aiWorld.test.ts` › `AI-20/23/25 pre-emption of work jobs` › 5건 | ✅ 커버 |
| `AI-21` | `ai.test.ts` › `AI-21 shouldEndEmergencySleep` › 1건; `aiWorld.test.ts` › `AI-03/04/21 sleep and the schedule` › `AI-21 ...` 5건 (완충 잠금·비상 표시·비상 기상 경계·일반 수면 유지·프리셋 변경 시 표시 유지) | ✅ 커버 |
| `AI-22` | `aiWorld.test.ts` › `AI-22 critical meal wakes a sleeper (every policy)` › 5건; `needsFood.test.ts`(world) › `WLD-107 sleeping (NDS-11)` › `AI-22 (replaces NDS-24) a ration sleeper wakes at hunger 0 ...`, `AI-22 a standard sleeper also wakes at hunger 0 ...` | ✅ 커버 |
| `AI-23` | `ai.test.ts` › `AI-23 isSoftPreemptProtected` › 2건; `aiWorld.test.ts` › `AI-23 a soft normal meal leaves a protected haul ...`, `AI-23 a soft normal meal cancels an unprotected harvest ...`, `AI-05/23 recreation 70 leaves a protected haul ...` | ✅ 커버 |
| `AI-24` | `aiWorld.test.ts` › `AI-24 no food: the meal layers fall through in the same tick ...`, `AI-22 / AI-24 no food: the sleeper keeps sleeping at hunger 0` | ✅ 커버 (경로 없음 판정 = `beginEat` 드라이런, 틱당 1회) |
| `AI-25` | `aiWorld.test.ts` › `AI-25 an eat job is never pre-empted ...; a move command is never pre-empted`, `AI-25 sleep travel: a higher meal layer cancels it; a lower one does not`, `AI-04/25 ...` | ✅ 커버 |
| `AI-30` | `ai.test.ts` › `AI-30/33 caps and work XP` › `AI-30 getSkillCap / AI-33 getSkillCapBuffer = xpToNext[cap - 1]`; `world.test.ts` › `config spec values` › `OQ-105 / AI-30 work speed table = 0.20 + 0.16 x level (13 entries, ...)` | ✅ 커버 |
| `AI-31` | `ai.test.ts` › `AI-31/32 generateColonistProfile` › `AI-31/32 matches the documented draw order exactly (300 seeds, ...)`, `AI-31/32 invariants over 5,000 colonists`, `AI-31 generateColonistProfile is pure and deterministic`; `world.test.ts` › `WLD-20 world creation` › `WLD-20 (W2-3) map, then c1, c2, c3 each = generateColonistProfile on the same mapGen stream (AI-31/32)` | ✅ 커버 |
| `AI-32` | `ai.test.ts` › `AI-31/32 generateColonistProfile` › `AI-32 edge: a prodigy whose other six skills are all 0 ...`, `AI-32 edge: a general colonist with a tie at the candidate boundary ...`, `AI-32 distribution matches the director reference (20,000 colonists, ±1.5 pp)` | ✅ 커버 (테스트 측 오라클은 참고 분포 재현 확인) |
| `AI-33` | `ai.test.ts` › `AI-33 gainSkillXp` › 5건, `AI-30/33 caps and work XP` › `AI-33 getWorkTickXp ...`, `AI-33 addWorkedSkill` › 1건; `aiWorld.test.ts` › `AI-33 work XP in the world` › 3건 | ✅ 커버 |
| `AI-34` | `ai.test.ts` › `AI-34 decaySkillHour` › 7건 (면제·연속 차감·하락 정지·`max(0, …)` 방어); `aiWorld.test.ts` › `AI-34 hourly skill decay at the needsMood bucket` › 4건 | ✅ 커버 |
| `AI-35` | `start.test.ts` › `AI-35 createStartDraft` › 2건 (생성 규칙·`createWorld` 정착민/`rng.mapGen` 일치), `AI-35 rerollStartDraft` › 5건 (무잠금·잠금 1명·무제한 60회 오라클·입력 불변·다시 뽑을 슬롯 0개), `AI-35 toggleStartLock` › 2건 (잠금/해제/이동·무효 인덱스), `AI-35 confirmStartDraft` › 5건 (리롤 0회 = `createWorld` · 리롤 후 맵 불변 + 초안 정착민/`mapGen` · 1일차 06:00/1× · 재능·단점 공개 · 세이브 왕복) | ✅ 커버 (W2-6 #28) |
| `AI-36` | `seed.test.ts` › `AI-36 app entry (start screen)` › 4건 (`setup=1` 판정·`?seed=` 필드 직행·`seed+setup=1` 시작 화면·시드 없음/무효 → 무작위 1회); 진입·확정·새 게임·취소 흐름은 2단계 `viewport-audit`(`AI-37` 규격) | ✅ 커버 (W2-6 #28) |
| `AI-37` | `startSetup.test.ts` › `AI-37 start setup view model` › 4건 (카드 = 슬롯 순 프로필·스킬·재능 · 잠금 1장·`canCancel` · 단점 배지 · 순수성); `catalog.test.ts` › `W2-6 catalog (AI-37 start setup ...)` › 3건 (✅); `pwa.test.ts` › `AI-37 PWA icons and offline background (A-02 / A-03)` › 3건 (✅); 화면 측정·상호작용은 2단계 `viewport-audit` | ✅ 커버 (W2-6 #28 — 화면 측정·상호작용 = `viewport-audit` `setup`·`setup-locked`·`setup-newgame` + `setupFlows`) |
| `AI-40` | `colonyHub.test.ts` › `AI-40 hub navigation (tabs 정착민 · 물자 · 시스템, session memory)` › 5건 (탭/페이지 ID는 ✅); `catalog.test.ts` › `W2-3 catalog (P1a-05 colony hub, AI-40~44, ARCH-17) ...` › `AI-40 hub labels ...` | ✅ 커버 |
| `AI-41` | `colonyHub.test.ts` › `AI-41 정착민 › 개인` › 4건, `AI-41 정착민 › 작업 grid` › 5건; `catalog.test.ts` › `AI-41 work columns read 환자 · 치료 · ...` | ✅ 커버 |
| `AI-42` | `colonyHub.test.ts` › `AI-42 정착민 › 일과` › 1건; `catalog.test.ts` › `AI-42 presets read 표준 · 야간 · 휴양 · 비상; ...` | ✅ 커버 |
| `AI-43` · `UX-02` | `colonyHub.test.ts` › `AI-43 물자 › 재고` › 4건, `AI-40 ...` › `UX-02 the [식량 n일] tap opens 물자 › 재고 ...` | ✅ 커버 |
| `AI-44` | `needsFood.test.ts`(ui) › `UX-04 zone lens / P1a-03 zone tools` › `[F] AI-44 zoneDefaults ...` (✅), `AI-44 defaultZoneSettings is the one helper ...`, `AI-44 zoneToolCommands uses the injected view ...`; `colonyHub.test.ts` › `AI-44 / WLD-16 HUD calendar` › 1건 | ✅ 커버 |

## 10. 미결 사항 · 튜닝 메모

| OQ / 메모 | 요약 | 영향 규칙 |
|---|---|---|
| [`OQ-315`](OPEN_QUESTIONS.md#oq-315) | 비상령 `ORD-10`(전역 `ScheduleState` 1개)과 정착민별 일과 프리셋의 연동 — 3주차 `P1b` 월드 연동 때 결정(권장: 배급령처럼 읽기 오버라이드) | `AI-02`, `ORD-10`~`12` |
| 튜닝 메모 (오락 슬롯) | 깨어 일하는 동안 오락 −2.08/h · 휴식 +2/h라 하루 약 −20씩 줄어 2~5일차부터 `≥ 90` 복귀가 거의 없다 → 오락 슬롯 = 사실상 매일 휴식. 4주차 오락 세부 전까지 의도된 자리표시로 본다. 이중 문턱(85/90)은 일이 없어 오래 쉰 정착민처럼 90 부근에 머무는 경우의 떨림만 막는다 | `AI-05`, `NDS-13` |
| 튜닝 메모 (재능 수) | GDD "열정 1~2개" 대비 3개 이상 약 10%(`AI-32` 참고 분포). `[T]` 추가 열정 식으로 조정 가능 | `AI-32` |
| 튜닝 메모 (세이브 크기) | v7 필드는 정착민 8명 기준 약 5KB 추정(실수 XP 포함) → `W2-2` 최악 159,978 B + 약 5KB ≈ 165KB(83%) 예상, 2단계 실측 | `WLD-87` |
