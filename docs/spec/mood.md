# `MOOD` — 무드 합산 · 비대칭 수렴 · 위기 경고 구현 명세

> **개편 R2** 전력·공조·노출·날씨·조명·기능실 및 연동 규칙은 [실시간 명세](realtime.md)가 우선한다.

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `MOOD` ([`README.md`](README.md) §3 등록 — 욕구 게이지 자체는 `NDS`) |
| 상태 | **2단계 구현 (2026-12-06)** — 무드 도메인(`src/sim/mood`)·월드 연동(`moodWorld.ts` 매시 갱신·기억 기록)·로스터 무드 링·시트/허브 무드 블록 구현, §7 수용 테스트 통과(엣지 1건 부분 커버 표기) / **초안 (2주차 W2-4 `1A`, 2026-12-05)** — 디렉터 W2-4 확정 사양(기본 무드 50 · 상승 +12/h · 하락 −8/h · 링 3색 · 마법 디버프 0개 · 요인 표 · `moodCritical` 히스테리시스 · 식탁 식사)을 GDD §2-3 무드 요인·`OQ-102` 결정·현행 코드(`src/sim/needs`·`src/sim/health`·`src/sim/temp`·`src/sim/ai`)와 대조해 정식 명세로 옮겼다. GDD·디렉터 지시에 값이 없는 보조 요인은 `OQ-102` 결정("빠진 요인은 `moodConfig` `[T]` 표 1개")에 따라 **Claude 제안 `[T]`**로 두고 `해석(W2-4 1A)`로 표시했다. 계약·설정·테스트는 `1B`, 구현은 2단계 |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 2-3(욕구·무드 0~100 주요 요인·정신 붕괴 25%·몰입), Block 2-1(열정 작업 +4), Block 3-4(조리 식사 등급: 간편식 무드 0 · 일반식 소폭 상승 · 보존식 무드 버프 없음 · 베리 생식 페널티 없음), Block 2-4(통증 3단계) |
| 코드 | 신규 `src/sim/mood/` (계약 `types.ts`, 테스트 `mood.test.ts` — 요인 판정·목표 무드·수렴·밴드·위기 래치·기억 갱신 순수 함수), 설정 신규 `src/data/moodConfig.ts`(+ `src/data/needsConfig.ts`의 무드 값 이관 — [`needs.md`](needs.md) `NDS-50`), 월드 연동 `src/sim/world/`(신규 `moodWorld.ts` 요인 입력 구성·매시 갱신, `actionLifeCook.ts` 식사 기억·식탁 이동, 수면 종료 기억, `step.ts` ⑤단계, `saveCodec.ts`·`saveMigrations.ts` Save v9), UI `src/ui/hudModel.ts`(로스터 링)·`src/ui/needsFoodStatus.ts`(시트 무드 블록)·`src/ui/colonyHub.ts`(허브 개인)·`src/ui/types/{hud,hub,needsFood}.ts`·`src/ui/i18n/{types,ko}/` |
| 관련 미결 질문 | 결정 완료: [`OQ-102`](OPEN_QUESTIONS.md#oq-102)(무드 요인 `[T]` 표 1개 · 2주차 무드 계산 / 4주차 몰입·붕괴 — **W2-4: 기본 무드 `[T 50]` → 디렉터 확정 `[F 50]`**), [`OQ-103`](OPEN_QUESTIONS.md#oq-103)(오락 세부 4주차), [`OQ-104`](OPEN_QUESTIONS.md#oq-104)(재능 3단), [`OQ-123`](OPEN_QUESTIONS.md#oq-123)(조리 식사 3종) / 새 미결 없음 |

---

## 1. 범위

- **포함 (`W2-4`):**
  - 정착민별 무드 상태(현재 무드·위기 경고 래치·짧은 기억 5종)와 초기값(`MOOD-01`·`02`).
  - 2주차 무드 요인 16종의 판정과 값(`MOOD-10`~`15`) — 수면(푹 잠·바닥 취침·피곤·탈진), 식사(포만·일반식·생식·식탁 없이·배고픔·굶주림·영양실조), 온도(추움·더움), 통증 3단계, 작업 재능(열정 `★`·천재 `✨`).
  - **마법 디버프 0개 원칙**(`MOOD-16`): 비상령·절식 자체 페널티, 인지 부하, 간편식·보존식·야생 베리 식사 보정, 어둠 무드 페널티를 전부 0(요인 없음)으로 고정.
  - 기억 기록 시점(식사 단위 완료·수면 종료, `MOOD-17`).
  - 목표 무드 합산(`MOOD-20`), 매시 비대칭 수렴(`MOOD-21`), 링 3색 밴드(`MOOD-22`), `moodCritical` 경고 이벤트·히스테리시스(`MOOD-23`), 매시 갱신 함수(`MOOD-24`).
  - UI: 상단 로스터 무드 링 3색(`MOOD-40`), 정착민 시트·허브 `[정착민 › 개인]`의 현재/목표 무드와 활성 요인 `±N`(`MOOD-41`).
  - 세이브 v9의 `moodById`([`world.md`](world.md) `WLD-89`). 식탁 식사 이동 규칙의 월드 적용은 [`world.md`](world.md) `WLD-113`.
- **제외 (2주차 범위 외 절단선 — `MOOD-30`):** 정신 붕괴 행동·붕괴 후 버프, 몰입(Flow), 오락 무드·오락 활동, 인간관계·대화, 동료 사망 애도, 특성 연동 무드, 공간(위생·크기) 무드, 호화식, 비에 젖음, 인지 부하.
- **경계 입력/출력:**
  - `src/sim/mood`: 입력 = `MoodState` + 요인 입력 스냅샷(`MoodFactorInput`: 틱·휴식·허기 상태·영양실조 단계·포만 여부·체감 온도 구간·통증 단계·현재 작업 재능) + 설정. 출력 = 활성 요인 목록(`{ id, value }`), 목표 무드, 밴드, 새 `MoodState` + 위기 진입 여부.
  - 월드(`src/sim/world`)가 하는 것: 각 도메인 공개 함수로 요인 입력 구성(`getHungerState`·`getMalnutritionStage`·`isWellFed`·`temperatureAt`·`getPainLevel`·작업→스킬 매핑), 기억 기록 호출, 매시 버킷 호출, `moodCritical` 이벤트 발행, 정착민 생성·제거 시 상태 관리.

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/mood/*`는 **자기 모듈(`./…`)과 순수 도메인 타입**(`../needs/types` 영양실조 단계 · `../health/types` 통증 단계 · `../ai/types` 재능 · `../items/types` 식품 ID)만 import한다. **`src/sim/world`를 절대 import하지 않는다**(월드 → `mood` 단방향). 건강(`sim/health`)에는 무드 로직을 넣지 않는다(`CLAUDE.md` 도메인 분리). `1B`에서 `src/arch.test.ts`에 `ARCH-01 (MOOD, W2-4)` 규칙을 추가한다(허용: `./x`, `../(needs\|health\|ai\|items)/types`) |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 요인 판정은 Pawn 전체가 아니라 `MoodFactorInput` 9필드만 받는다(온도는 구간 3종, 작업은 재능 1개로 축약) |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 입력 불변, 바뀌지 않으면 같은 객체. 모든 요인 값·지속시간·수렴 속도·경계는 `moodConfig` 주입 |
| [`ARCH-04`](../ARCHITECTURE.md) 시간 | 무드 수렴·위기 판정·기억 만료 정리 = `needsMood` 매시 버킷(375틱, 오프셋 225 — `WLD-17`). 기억 기록 = 사건 발생 틱(④단계) |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | ④ 식사 단위 완료·수면 종료 시 기억 기록(`MOOD-17`) → ⑤ 건강 평가 → `needsMood` 버킷이면 스킬 감쇠(`AI-34`) **다음** 무드 매시 갱신(`MOOD-24`) → ⑥ `moodCritical` 이벤트 |
| [`ARCH-11`](../ARCHITECTURE.md) 파생 | **활성 요인 목록·목표 무드·밴드는 저장하지 않는다**(`WLD-80`) — 저장은 현재 무드·래치·기억 종료 틱뿐. UI도 같은 순수 함수로 매번 계산한다. 같은 요인은 겹치지 않고 갱신(`OQ-102` 비스택/갱신) |
| [`ARCH-12`](../ARCHITECTURE.md) 이벤트 | `moodCritical { colonistId, mood }`(원인 `mood`) |
| [`ARCH-13`](../ARCHITECTURE.md) 세이브 | 세이브 v1(`WLD-160`): `moodById` 평면 JSON. 옛 세이브는 변환하지 않는다(`WLD-161`) |
| [`ARCH-15`](../ARCHITECTURE.md) 모바일 UI | 링 3색 + 숫자 + 요인 칩(`라벨 ±N`), 문장 대신 색·숫자 |
| [`ARCH-17`](../ARCHITECTURE.md) 문자열 분리 | 요인 **ID**만 시뮬레이션에, 한글 라벨은 `src/ui/i18n/ko/sheets.ts` |
| [`ARCH-18`](../ARCHITECTURE.md) 데이터 주도 | 요인 값·조건 경계·기억 지속·식품 → 기억 매핑·밴드 경계·수렴 속도는 전부 `moodConfig` 표 |

## 3. 최소 상태 계약

> 정식 정의는 `1B`의 `src/sim/mood/types.ts`·`src/sim/world/types/`다. 여기에는 게임 의미와 단위만 적는다.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `MoodState.mood` | 현재 무드 | `0..100` 실수(현행 값으로는 항상 정수), 클램프 | 저장 (`world.moodById`, v9~) |
| `MoodState.criticalLatched` | `moodCritical`을 이미 냈고 아직 `≥ 30`으로 회복하지 않았음(히스테리시스 래치) | `boolean` | 저장 (v9~) |
| `MoodState.memoryUntilTick` | 기억 5종(`MOOD_MEMORY_IDS` = `wellRested` · `sleptOnFloor` · `ateFineMeal` · `ateRawFood` · `ateWithoutTable`)별 종료 틱. 모든 키가 항상 있다, 없음 = `null`. `tick < until`이면 활성 | `Record<MoodMemoryId, 틱 \| null>` | 저장 (v9~) |
| `WorldState.moodById` | 정착민별 `MoodState` (`spawnColonist`/`removeColonist`가 관리, `WLD-21`) | `Record<ColonistId, MoodState>` | 저장 (v9~) |
| `MoodFactorId` | 요인 16종 (`MOOD_FACTOR_IDS`, `MOOD-10` 표 순서 = 표시·합산 순서) | 16종 | — |
| `MoodFactor` | `{ id, value }` 활성 요인 1개(값 0인 요인은 목록에 넣지 않음) | 무드 | 파생 |
| `MoodFactorInput` | `{ tick, rest, hungerState: 'normal'\|'hungry'\|'starving', malnutritionStage, wellFed, temperature: 'cold'\|'comfortable'\|'hot', painLevel, workTalent: SkillTalent \| null, memoryUntilTick }` | — | 파생 (월드가 구성) |
| `MoodBand` | `'good' \| 'warn' \| 'critical'` (초록·노랑·빨강) | 3종 | 파생 |

## 4. 규칙

### 4-1. 상태 · 기억 (`MOOD-01`·`02`)

- **`MOOD-01` 초기 상태** — `createMoodState()` = `{ mood: baseMood [F 50], criticalLatched: false, memoryUntilTick: 5종 전부 null }`. 월드 생성(`WLD-20`)·정착민 추가(`spawnColonist`, `WLD-21`)·v8 → v9 마이그레이션(`WLD-89`)에서 쓴다.
  - 출처: 디렉터 W2-4 확정(기본 50), `OQ-102`(기본 무드 — `[T 50]`에서 `[F 50]`으로 확정) · 상태: 구현 (W2-4 2단계)
- **`MOOD-02` 기억 갱신 (비스택)** — `recordMoodMemory(state, memoryId, tick, config)` = `memoryUntilTick[memoryId] = tick + memories[memoryId].hours × ticksPerGameHour`. 이미 활성이어도 **새 종료 틱으로 교체**(겹치지 않음, 연장만 — `NDS-30` 포만과 같은 방식). 활성 판정은 `until !== null && tick < until`. 만료된 기억은 매시 갱신(`MOOD-24`)에서 `null`로 정리한다(정리 전에도 판정은 틱 비교라 결과가 같다).
  - 출처: `OQ-102`(동일 요인 비스택/갱신), 디렉터 W2-4 지시(기억은 최소한으로), `해석(W2-4 1A)`(종료 틱 저장 · 매시 정리) · 상태: 구현 (W2-4 2단계)

### 4-2. 요인 (`MOOD-10`~`17`)

- **`MOOD-10` 요인 표 (2주차 16종, 표시·합산 순서)** **[개편 R0 개정 → `MOOD-40`]** — `getMoodFactors(input, config)`는 아래 순서로 조건이 참이고 값이 0이 아닌 요인만 돌려준다. 같은 묶음의 `|` 요인은 서로 배타다.

  | # | 요인 ID | 조건 | 값 | 표기 | 출처 |
  |---|---|---|---|---|---|
  | 1 | `wellRested` | 기억 활성 (침대에서 휴식 100까지 자고 깸, `MOOD-17`) | **+5** | `[F]` | 디렉터 W2-4 |
  | 2 | `sleptOnFloor` | 기억 활성 (바닥 수면이 끝남) | −4 | `[T −4 (−2~−6)]` | `GDD §2-3`(식탁/바닥) · Claude 제안 |
  | 3 | `tired` \| | **`0 < rest < tiredBelow [F 15]`** | −4 | `[T −4 (−2~−8)]` | 조건 디렉터 W2-4 · 값 Claude 제안(배고픔 −4 대칭) |
  | 4 | `exhausted` | `rest = 0` (탈진 누적 구간 `NDS-43`) | −10 | `[T −10 (−6~−14)]` | `해석(W2-4 1A)` · Claude 제안(굶주림 −10 대칭) |
  | 5 | `wellFed` | 포만 버프 활성(`NDS-30` `isWellFed`) | **+5** | `[F]` | 디렉터 W2-2 (`NDS-30`에서 값 이관) |
  | 6 | `ateFineMeal` | 기억 활성 (일반식 `fineMeal` 1단위 이상 먹음) | +4 | `[T +4 (+2~+6)]` | `GDD §3-4`("일반식 무드 소폭 상승", 소폭 = 열정 +4와 같은 표현) · Claude 제안 |
  | 7 | `ateRawFood` | 기억 활성 (생 벼·생 고구마를 먹음 — 야생 베리 제외) | −3 | `[T −3 (−2~−5)]` | `GDD §3-4`("베리: 생식 무드 페널티 없음" ⇒ 다른 생식은 페널티) · Claude 제안 |
  | 8 | `ateWithoutTable` | 기억 활성 (식탁 없이 먹음, `WLD-113`) | −3 | `[T −3 (−2~−5)]` | `GDD §2-3`(식사 환경 식탁/바닥) · Claude 제안 |
  | 9 | `hungry` \| | `hungerState = hungry` (`0 < hunger < needs.hunger.hungryBelow [T 15]`) | −4 | `[T]` | 디렉터 W2-2 (`NDS-50`에서 값 이관) |
  | 10 | `starving` | `hungerState = starving` (`hunger = 0`) | −10 | `[T]` | 디렉터 W2-2 (`NDS-50`에서 값 이관) |
  | 11 | `malnourished` | 영양실조 단계(`NDS-42`): 경미 0 · **중증 −8** · **위중 −14** (0이면 목록에서 뺀다) | 0 / −8 / −14 | `[F]` | 디렉터 W2-4 (위중 −8 → **−14** 개정) |
  | 12 | `cold` \| | 체감 온도 `cold` (정착민 타일 온도 `< tempConfig.comfort.min [F 10] °C`) | −4 | `[T −4 (−2~−8)]` | `GDD §2-3`(추움/더움) · Claude 제안 |
  | 13 | `hot` | 체감 온도 `hot` (`> comfort.max [F 30] °C`) | −4 | `[T −4 (−2~−8)]` | `GDD §2-3` · Claude 제안 |
  | 14 | `pain` | 통증 단계(~~`HLT-09`~~ `HLT-46` — 개편 R1: HP < 75 경미 · ≤ 50 중등 · ≤ 25 극심): 경미 −3 · 중등도 −6 · 극심 −10 (`none`이면 없음) | −3 / −6 / −10 | `[T]` 각 `(−2~−5 / −4~−10 / −8~−15)` | `GDD §2-3`(통증 3단계) · Claude 제안 |
  | 15 | `workPassion` \| | `workTalent = passion` (`★`) | **+4** | `[F]` | 디렉터 W2-4, `GDD §2-1`(열정 작업 +4) |
  | 16 | `workGenius` | `workTalent = genius` (`✨`) | **+8** | `[F]` | 디렉터 W2-4 |

  - 출처: 위 표 열 · 상태: 구현 (W2-4 2단계)
- **`MOOD-11` 수면 요인 경계** — `rest`(0..100, `NDS-11`) 기준: `rest = 0` → `exhausted`만 / `0 < rest < 15` → `tired`만 / `rest ≥ 15` → 둘 다 없음. 디렉터가 정한 `tired` 구간(`0 < rest < 15`)은 탈진 누적 구간(`rest = 0`, `NDS-43`)과 겹치지 않는다. `rest = 0`의 실제 결과(탈진 게이지 누적 → `HLT-28` 행동불능)는 그대로이고, 무드는 `exhausted` 1개로만 반영한다. `wellRested`(기억)와 `tired`는 동시에 켜질 수 있으나 현행 값(휴식 −5/h, 기억 12h)으로는 기상 100에서 12시간 뒤 휴식 40이라 겹치지 않는다.
  - 출처: 디렉터 W2-4 확정(`tired` 조건 · 경계 명확화), `해석(W2-4 1A)`(`exhausted` 요인 신설) · 상태: 구현 (W2-4 2단계)
- **`MOOD-12` 식사·허기 요인** — 허기 상태는 `NDS`가 정의한다: `getHungerState(needs, needsConfig)` = `hunger = 0`이면 `starving`, `hunger < hungryBelow`이면 `hungry`, 아니면 `normal`(경계 `hungryBelow`는 로스터 배지 `P1a-06`과 같은 `needs.hunger.hungryBelow`(`needsConfig`) 한 곳). 영양실조 단계·포만은 `NDS-42`·`NDS-30` 판정 그대로. **값은 이 표(`moodConfig`)에만 둔다** — `needsConfig`의 무드 값 4종(`hungryMood`·`starvingMood`·`malnutrition.stages.*.mood`·`wellFed.mood`)은 `1B`에서 `moodConfig`로 옮기고 `NeedsEffects`의 `mood`·`moodReasons`는 제거한다([`needs.md`](needs.md) `NDS-50` 개정). 식사 기억 매핑 `moodConfig.mealMemoryByItem`: `fineMeal → ateFineMeal`, `rice`·`sweetPotato → ateRawFood`. **`simpleMeal`·`preservedMeal`·`wildBerry`는 매핑 없음 = 식사 무드 보정 `[F 0]`**.
  - 출처: 디렉터 W2-4 확정(간편식·보존식·야생 베리 0 · 영양실조 −8/−14), 디렉터 W2-2(배고픔·굶주림·포만), `GDD §3-4`, `해석(W2-4 1A)`(수치 단일 원천 이관 · 허기 상태 함수) · 상태: 구현 (W2-4 2단계)
- **`MOOD-13` 온도 요인** — 월드가 정착민 **현재 타일**(`⌊x⌋, ⌊y⌋`) 온도 `T = temperatureAt(…)`(`TMP-25`)를 `tempConfig.comfort`와 비교해 `cold`(`T < min`) / `comfortable`(`min ≤ T ≤ max`, 경계 포함) / `hot`(`T > max`)으로 넘긴다. 온도 질환 게이지(`TMP-30`, 건강)와 별개의 무드 요인이며 질환 단계와 무관하게 판정한다.
  - 출처: `GDD §2-3`(추움/일반/더움), `TMP-25`·`TMP-30`(같은 쾌적 범위), `해석(W2-4 1A)` · 상태: 구현 (W2-4 2단계)
- **`MOOD-14` 통증 요인** — `getPainLevel(health)`(~~`HLT-09`~~ `HLT-46`(개편 R1 — 단일 HP 구간, 시그니처 `getPainLevel(state, config)` 그대로): `none` / `minor` 경미 / `moderate` 중등도 / `extreme` 극심). 광전사 통증 무시(~~`HLT-19`~~ `HLT-47`)는 특성 시스템 도입 전이라 적용하지 않는다(행동불능 판정과 무관한 무드 요인).
  - 출처: `GDD §2-3`(통증 3단계), ~~`HLT-09`~~ `HLT-46` · 상태: 구현 (W2-4 2단계, 개편 R1은 건강 쪽 구간만 바뀜 — 무드 코드 변경 없음)
- **`MOOD-15` 작업 재능 요인** — `workTalent` = 정착민의 **현재 작업**(`jobById[id]`, 단계 무관 — 이동 중 포함)이 쓰는 스킬(`AI-33` 대상 작업 표 + `research` → `research`, `RES-25`)의 재능(`skillTalentsById[id][skill]`). 스킬 없는 작업(운반·하역·투입·급유·식사·수면·이동)이거나 작업이 없으면 `null`. `none` → 요인 없음, `passion` → `workPassion +4`, `genius` → `workGenius +8`.
  - 출처: 디렉터 W2-4 확정(현재 수행 중 작업 스킬 `★ +4` · `✨ +8`), `GDD §2-1`, `해석(W2-4 1A)`(판정 시점 = 매시 버킷 틱의 현재 작업 · 단계 무관) · 상태: 구현 (W2-4 2단계)
- **`MOOD-16` 마법 디버프 0개 원칙** — 아래는 **요인 자체가 없다**(값 `[F 0]`, `moodConfig`에도 항목을 두지 않는다). 대신 실제 결과(피로·허기·영양실조)가 `tired`·`exhausted`·`hungry`·`starving`·`malnourished`로 간접 반영된다.
  1. 비상령(`emergencyWork` 프리셋·`ORD-10`) 자체 페널티 — 삭제.
  2. 절식 스위치(`foodPolicy: 'ration'`, `NDS-20`) 자체 페널티 — 삭제(`GDD §2-3` "절식 −8"을 폐기).
  3. 인지 부하(스킬 총합 0/−5/−10, `GDD §2-3`) — 2주차 제외.
  4. 간편식(`simpleMeal`)·보존식(`preservedMeal`)·야생 베리(`wildBerry`) 식사 보정 — 0.
  5. 어둠 무드 페널티 — 0(어둠은 연구 속도 ×0.85에만, [`research.md`](research.md) `RES-22`).
  - 출처: 디렉터 W2-4 확정(삭제/제외) · 상태: 구현 (W2-4 2단계) (요인 부재를 테스트로 고정)
- **`MOOD-17` 기억 기록 시점 (월드 ④단계)** —
  - **식사:** 식사 작업의 **단위 1개 섭취 완료**(`eatFood` 적용, `WLD-106`)마다 ① 그 품목이 `mealMemoryByItem`에 있으면 그 기억 ② 이 식사가 식탁에서가 아니면(`EatJob.table = null`, `WLD-113`) `ateWithoutTable`. 단위 도중 취소되면 기록하지 않는다(그 단위는 먹지 않음).
  - **수면:** `sleep` 단계에 1틱 이상 있었던 수면 작업이 끝날 때 — 침대(`bedId ≠ null`)에서 `shouldWake`(휴식 `≥ 100`)로 끝나면 `wellRested`, **바닥**(`bedId = null`)이면 끝난 사유와 무관하게(기상·비상 탈출 `AI-21`·치명 식사 기상 `AI-22`·`cancelJob`) `sleptOnFloor`. 침대 수면이 100 전에 끊기면 기록 없음. 행동불능으로 쓰러져 누운 것은 수면 작업이 아니므로 기록 없음.
  - 출처: `해석(W2-4 1A)`(기록 사건·시점) · 상태: 구현 (W2-4 2단계)

### 4-3. 합산 · 수렴 · 밴드 · 위기 (`MOOD-20`~`24`)

- **`MOOD-20` 목표 무드** — `target = clamp(baseMood [F 50] + Σ factor.value, 0, 100)`. 무드 요인이 없으면 50.
  - 출처: 디렉터 W2-4 확정 · 상태: 구현 (W2-4 2단계)
- **`MOOD-21` 비대칭 수렴** — 매시 버킷에서 `mood < target`이면 `mood = min(target, mood + risePerHour [F 12])`, `mood > target`이면 `mood = max(target, mood − fallPerHour [F 8])`, 같으면 그대로. 목표를 넘어가지 않는다(오버슈트 없음). 결과는 `[0, 100]`.
  - 출처: 디렉터 W2-4 확정(+12/h · −8/h · 목표 초과 불가) · 상태: 구현 (W2-4 2단계)
- **`MOOD-22` 링 3색 밴드** — `getMoodBand(mood)`: `mood ≥ goodAtOrAbove [F 50]` → `good`(초록) / `warnAtOrAbove [F 25] ≤ mood < 50` → `warn`(노랑) / `mood < 25` → `critical`(빨강). 현재 무드(목표 아님) 기준.
  - 출처: 디렉터 W2-4 확정 · 상태: 구현 (W2-4 2단계)
- **`MOOD-23` `moodCritical` 경고 · 히스테리시스** — 매시 갱신 직후: `criticalLatched = false` AND `mood < criticalBelow [F 25]` → `moodCritical { colonistId, mood }` 1회(원인 `mood`, 마일스톤 — 기록장 제외 목록에 넣지 않음) + `criticalLatched = true`. `criticalLatched = true` AND `mood ≥ resetAtOrAbove [F 30]` → `criticalLatched = false`(이벤트 없음). 그 사이(`25 ≤ mood < 30` 래치 중, `< 25` 래치 중)는 재발행하지 않는다. 정신 붕괴 행동은 없다(4주차, `MOOD-30`) — 2주차의 `< 25`는 경고만.
  - 출처: 디렉터 W2-4 확정(`< 25` 진입 1회 · `≥ 30` 회복 전 재발행 금지), `GDD §2-3`(붕괴 임계 25%) · 상태: 구현 (W2-4 2단계)
- **`MOOD-24` 매시 갱신 (`advanceMoodHour`)** — `needsMood` 버킷 틱의 ⑤단계, **건강 평가(~~`WLD-61`~~ `WLD-170`) → 스킬 감쇠(`AI-34`) 다음**, ~~사망하지 않은~~ 모든(개편 R1: 사망 없음) 정착민마다(`colonistIds` 순, 행동불능 포함): ① 월드가 `MoodFactorInput` 구성 → `getMoodFactors` → `MOOD-20` 목표 ② `MOOD-21` 수렴 ③ `MOOD-23` 래치·이벤트 ④ 만료 기억(`until ≤ tick`) `null` 정리. 바뀐 것이 없으면 같은 `MoodState` 객체. 요인 입력은 그 시점 상태(④단계 식사·수면·욕구 진행 반영 후)를 읽는다.
  - 출처: 디렉터 W2-4 확정(`needsMood` 버킷 · `AI-34`와 같은 버킷 안 순서 명시), `ARCH-06` 5단계(욕구·무드), `해석(W2-4 1A)`(감쇠 다음 · 행동불능 포함 · 정리 순서) · 상태: 구현 (W2-4 2단계)

### 4-4. 2주차 범위 외 절단선 (`MOOD-30`)

- **`MOOD-30` 범위 외 (요인·행동 없음, 해당 시스템 PR에서 이 문서를 확장)**

  | 항목 | GDD 근거 | 도입 시점 |
  |---|---|---|
  | 정신 붕괴 행동(방황·폭식·광란)·붕괴 후 버프(안정화 +25 · 위로받음 +30)·강철 의지 10% | §2-3 | **4주차** (`OQ-102`) |
  | 몰입(Flow) 85% 발동 · 75% 해제 · 3종(초집중·사기 진작 +8·전술 몰입) | §2-3 | **4주차** (`OQ-102` 2026-12-02 이관) |
  | 오락 무드·오락 활동·설비 | §2-3, §2-5 | **4주차** (`OQ-103`) |
  | 인간관계(호감도·긍정 대화·말다툼·절친/불화)·동료 위로 | §2-5 | **4주차 이후** |
  | 동료 사망 애도(절친 강화) | §2-3 | 사망이 실제로 생기는 전투 PR(3주차~) |
  | 특성 연동(낙천적 +10 · 예민함 −10 · 대식가 식사 보너스 2배 · 결벽증 · 광전사 +10) | §2-2 | 특성 시스템 도입 PR |
  | 공간 위생(청결/일반/더럽)·크기(쾌적/일반/답답) | §2-3, §3-2 | 방 품질 수치 도입 PR (2주차 위생은 조리·연구 배율에만 — `FOOD-35`·`RES-21`) |
  | 호화식 무드 | §3-4 | 호화식 레시피 도입 PR |
  | 비에 젖음 −3 | `OQ-102`·`OQ-110` | **4주차** (비) |
  | 인지 부하 | §2-3 | 2주차 제외 (`MOOD-16`) — 재도입은 디렉터 결정 |

  - 출처: 디렉터 W2-4 확정(정신 붕괴·오락·인간관계·사망 애도 절단), `OQ-102`·`OQ-103`·`OQ-110`, `해석(W2-4 1A)`(그 밖 항목 정리) · 상태: 해당 없음 (범위 외)

### 4-5. UI (`MOOD-40`·`41`)

- **`MOOD-40` 로스터 무드 링** — 상단 중앙 로스터(`UX-03` "무드 링")의 초상 링 색 = `getMoodBand(현재 무드)`: 초록 `good`(`≥ 50`) / 노랑 `warn`(`25~49`) / 빨강 `critical`(`< 25`). 색 토큰은 `viewConfig`/CSS 변수(색약 모드는 `P1c-04`). 사망 정착민은 기존 사망 표시가 이긴다. 가장 나쁜 상태 배지 1개(`P1a-06`)는 그대로 겹쳐 보인다.
  - 출처: `UX-03`, 디렉터 W2-4 확정(3색 경계), `해석(W2-4 1A)`(사망 우선) · 상태: 구현 (W2-4 2단계)
- **`MOOD-41` 시트 · 허브 무드 블록** — 정착민 하단 시트(`P0-03`)와 허브 `[정착민 › 개인]`(`AI-41`)에 같은 모델 `colonistMoodModel`: `무드 n`(정수 반올림, 밴드 색) · `→ 목표 m` · 추세 화살표(`target > mood` ▲ / `<` ▼ / 같음 –) · 활성 요인 칩 목록(`MOOD_FACTOR_IDS` 순, `라벨 +N`/`라벨 −N`, 양수 초록·음수 빨강) · `criticalLatched`이면 경고 아이콘. 요인이 없으면 "특별한 일 없음". 칩 길게 누르기 = 요인 설명 툴팁(기억 요인은 남은 게임시간 `⌈(until − tick) / tph⌉h` 표시).
  - 출처: 디렉터 W2-4 확정(현재/목표 + 활성 요인 `±N`), `UX-10`·`UX-13`, `해석(W2-4 1A)`(추세 화살표 · 빈 상태 · 툴팁) · 상태: 구현 (W2-4 2단계)

### 4-6. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 (월드 측 호출) | 단계 | 주기 |
|---|---|---|
| `recordMoodMemory` — 식사 단위 완료 · 수면 종료 (`MOOD-17`) | ④ 행동 실행 | 사건 시 |
| 건강 평가 `evaluateHealth` (`WLD-61`) | ⑤ | 매 틱 |
| 스킬 감쇠 `decaySkillHour` (`AI-34`) | ⑤ | `needsMood` 버킷 (375틱, 오프셋 225) |
| 요인 입력 구성 → `getMoodFactors` → `advanceMoodHour` (`MOOD-20`~`24`) | ⑤ **`AI-34` 다음** | `needsMood` 버킷 |
| `moodCritical` 번호 매기기·기록장 | ⑥ | 이벤트 |
| `getMoodFactors`·`getMoodBand` (UI 표시용 파생) | — (UI) | 렌더 시 |

### 4-7. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| `hungry`와 `starving` / `tired`와 `exhausted` / `cold`와 `hot` / `workPassion`과 `workGenius` | 각 쌍은 배타 — 조건상 동시에 참이 될 수 없다 | `MOOD-10` |
| 같은 기억 재기록 | 종료 틱 교체(합산 없음) | `MOOD-02` |
| 일반식을 식탁 없이 먹음 | `ateFineMeal +4`와 `ateWithoutTable −3` 둘 다 | `MOOD-17` |
| 바닥 수면이 휴식 100으로 끝남 | `sleptOnFloor`만(`wellRested` 없음) | `MOOD-17` |
| 무드 30 → 22 (경고) → 24 → 29 → 30 → 24 | 22에서 1회 · 30에서 래치 해제 · 24에서 다시 1회 | `MOOD-23` |
| 목표가 현재보다 3 높음 | +3만 오르고 멈춤 (12 아님) | `MOOD-21` |
| 같은 버킷에 스킬 감쇠와 무드 갱신 | 감쇠 먼저, 무드 다음 (무드는 레벨을 읽지 않아 결과 독립 — 순서는 결정론 고정용) | `MOOD-24` |
| 행동불능 정착민 | 무드 갱신 계속(통증·허기 등 반영, 작업 재능 없음) | `MOOD-24` |

### 4-5. 개편 R0 (2026-12-15)

- **`MOOD-40` 식탁 요인 삭제** — 식탁(`table`)이 없어지므로 무드 요인 `ateWithoutTable`(`MOOD-10` 표 8번)과 그 기억, 설정 `mood.factors.ateWithoutTable` · `mood.table`을 지운다(요인 15종). 근거: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q2-1("`ateWithoutTable(-3)` 삭제"). 5단계 사기 링(Q4)은 R4.

## 5. 수식

```
target   = clamp(50 + Σ value(factor), 0, 100)
mood'    = mood < target ? min(target, mood + 12)
         : mood > target ? max(target, mood − 8) : mood                   (needsMood 버킷마다)
band     = mood ≥ 50 ? good : mood ≥ 25 ? warn : critical
critical : !latched ∧ mood' < 25 → emit + latched ;  latched ∧ mood' ≥ 30 → !latched
memory   : until = tick + hours × 375 ;  active ⇔ until ≠ null ∧ tick < until
예) 영양실조 위중(−14) + 굶주림(−10) + 바닥 취침(−4) → 목표 22 → 50에서 4시간 뒤(50→42→34→26→22) 22 < 25 경고
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 근거 |
|---|---|---|---|---|---|
| 기본 무드 | `[F]` | 50 | 무드 | `mood.baseMood` | 디렉터 W2-4 (`OQ-102` `[T 50]` 확정) |
| 상승 / 하락 속도 | `[F]` | +12 / −8 | 무드/게임시간 | `mood.risePerHour` · `fallPerHour` | 디렉터 W2-4 |
| 밴드 경계 (초록 / 노랑) | `[F]` | ≥ 50 / ≥ 25 | 무드 | `mood.band.goodAtOrAbove` · `warnAtOrAbove` | 디렉터 W2-4 |
| 위기 진입 / 래치 해제 | `[F]` | < 25 / ≥ 30 | 무드 | `mood.critical.enterBelow` · `resetAtOrAbove` | 디렉터 W2-4 |
| `wellRested` | `[F]` 값 · `[T 12 (8~16)]` 지속 | +5 · 12h | 무드 · 게임시간 | `mood.factors.wellRested` · `mood.memories.wellRested.hours` | 값 디렉터 W2-4 · 지속 Claude 제안 |
| `sleptOnFloor` | `[T]` | −4 (−2~−6) · 12h (8~16) | 무드 · 게임시간 | `mood.factors.sleptOnFloor` · `memories.sleptOnFloor.hours` | Claude 제안 |
| `tired` 경계 / 값 | `[F 15]` / `[T]` | `0 < rest < 15` / −4 (−2~−8) | 휴식 · 무드 | `mood.factors.tired.restBelow` · `.value` | 경계 디렉터 W2-4 · 값 Claude 제안 |
| `exhausted` | `[T]` | −10 (−6~−14) | 무드 | `mood.factors.exhausted` | Claude 제안 |
| `wellFed` | `[F]` | +5 | 무드 | `mood.factors.wellFed` | 디렉터 W2-2 (`needs.wellFed.mood`에서 이관) |
| `ateFineMeal` | `[T]` | +4 (+2~+6) · 8h (4~12) | 무드 · 게임시간 | `mood.factors.ateFineMeal` · `memories.ateFineMeal.hours` | Claude 제안 |
| `ateRawFood` | `[T]` | −3 (−2~−5) · 8h (4~12) | 무드 · 게임시간 | `mood.factors.ateRawFood` · `memories.ateRawFood.hours` | Claude 제안 |
| `ateWithoutTable` | `[T]` | −3 (−2~−5) · 8h (4~12) | 무드 · 게임시간 | `mood.factors.ateWithoutTable` · `memories.ateWithoutTable.hours` | Claude 제안 |
| `hungry` / `starving` | `[T]` | −4 / −10 | 무드 | `mood.factors.hungry` · `starving` | 디렉터 W2-2 (`needs.hunger.*Mood`에서 이관) |
| `malnourished` 경미 / 중증 / 위중 | `[F]` | 0 / −8 / −14 | 무드 | `mood.factors.malnourished.{mild,severe,critical}` | 디렉터 W2-4 (위중 −8 → −14) |
| `cold` / `hot` | `[T]` | −4 / −4 (−2~−8) | 무드 | `mood.factors.cold` · `hot` | Claude 제안 (경계는 `temp.comfort` 재사용) |
| `pain` 경미 / 중등도 / 극심 | `[T]` | −3 / −6 / −10 | 무드 | `mood.factors.pain.{minor,moderate,extreme}` | Claude 제안 |
| `workPassion` / `workGenius` | `[F]` | +4 / +8 | 무드 | `mood.factors.workPassion` · `workGenius` | 디렉터 W2-4 |
| 식품 → 기억 | `[F]` | `fineMeal → ateFineMeal` · `rice`·`sweetPotato → ateRawFood` · 그 외 없음(0) | — | `mood.mealMemoryByItem` | 디렉터 W2-4(0 품목), `GDD §3-4` |
| 비상령 · 절식 · 인지 부하 · 어둠 무드 | `[F]` | 0 (요인 없음) | 무드 | — | 디렉터 W2-4 (`MOOD-16`) |
| 식탁 종류 | `[F]` | `['table']` | — | `mood.table.kinds` | 디렉터 W2-4 (월드 적용 [`world.md`](world.md) `WLD-113`) |
| 식탁 탐색 거리 | `[F]` | 25 (맨해튼, 이하 허용) | 타일 | `mood.table.maxManhattan` | 디렉터 W2-4 (`WLD-113`) |

## 7. 난수 사용처 (`ARCH-05`)

- 이 도메인은 난수를 사용하지 않는다 (모든 함수 결정론적). 붕괴 유형 고정 추첨(`GDD §2-3`)은 4주차 정착민 생성에서 정한다.

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 요인 합이 −60 (목표 −10) | 목표 0으로 클램프, 무드는 −8/h씩 0까지 | `MOOD-20`·`21` | ✅ `mood.test.ts` › `MOOD-20 target = clamp(…)` · `a mood held at the clamp edge does not move` |
| 요인 합이 +60 | 목표 100 클램프 | `MOOD-20` | ✅ `mood.test.ts` › `MOOD-20 target = clamp(base + Σ value, 0, 100)` |
| `rest` 정확히 15 / 0 | 15 = 요인 없음 · 0 = `exhausted`만 | `MOOD-11` | ✅ `mood.test.ts` › `MOOD-11 rest boundaries …` |
| `hunger` 정확히 15 / 0 | 15 = 요인 없음(`hungryBelow` 미포함) · 0 = `starving`만 | `MOOD-12` | ✅ `mood.test.ts` › `MOOD-12 hunger state …` · `needs.test.ts` › `NDS-50 (W2-4 1B) getHungerState …` |
| 타일 온도 정확히 10 °C / 30 °C | `comfortable` | `MOOD-13` | ✅ `mood.test.ts` › `MOOD-13 getTemperatureFeel: … both boundaries comfortable` |
| 영양실조 경미 | 요인 목록에 없음(값 0) | `MOOD-10` | ✅ `mood.test.ts` › `MOOD-12 hunger state, malnutrition stage (mild = 0 -> absent) …` |
| 간편식·보존식·야생 베리만 먹음 (식탁에서) | 식사 무드 요인 없음 | `MOOD-16` | ✅ `moodWorld.test.ts` › `fixture: raw rice maps to ateRawFood …` · `at a table: … no ateWithoutTable` |
| 절식 정책 · 비상 프리셋 · 어두운 방 | 그 자체로는 요인 없음 | `MOOD-16` | ✅ `mood.test.ts` › `MOOD-16 no magic debuff (structural absence)` |
| 식사 단위 도중 취소 | 기억 기록 없음 | `MOOD-17` | ✅ `moodWorld.test.ts` › `a unit cancelled mid-way records nothing` |
| 치명 식사(`1-2`)로 바닥 수면에서 깨어 먹음 | `sleptOnFloor` 기록 + 그 식사는 식탁 없이(`ateWithoutTable`) | `MOOD-17`, `WLD-113` | ✅ (조합) `moodWorld.test.ts` › `floor sleep records sleptOnFloor whatever ends it` + `jobs.test.ts` › `WLD-113 1-2 critical meal ignores a table …` + `without a table: … ateWithoutTable` |
| 무드 25 정확히 | 경고 없음 (`< 25`만) · 밴드 `warn` | `MOOD-22`·`23` | ✅ `mood.test.ts` › `mood exactly enterBelow never warns …` · `MOOD-22 band` |
| 래치 중 무드 29 | 재발행·해제 없음 | `MOOD-23` | ✅ `mood.test.ts` › `entering below enterBelow latches once …` · `moodWorld.test.ts` › `MOOD-23 hysteresis …` |
| 사망 정착민 | 갱신 안 함, 제거 시 `moodById` 항목 삭제 | `MOOD-24`, `WLD-21` | △ 부분 커버 — 제거 시 항목 삭제 ✅ `moodWorld.test.ts` › `spawnColonist adds a fresh MoodState; removeColonist deletes it`; 사망 정착민 미갱신은 구현(`advanceMoodWorldHour`가 `dead` 건너뜀)만, 전용 테스트 없음 |
| 기억이 버킷 틱에 정확히 만료(`until = tick`) | 비활성(`tick < until` 거짓) → 그 시간 목표에서 빠지고 `null` 정리 | `MOOD-02`·`24` | ✅ `mood.test.ts` › `MOOD-02 active iff … (the end tick itself is inactive)` · `moodWorld.test.ts` › `expired memories are cleared to null at the bucket (until <= tick) …` |

## 9. 수용 테스트 목록

> `1B`에서 작성, 2단계 구현 후 전부 통과(2026-12-06, `npm test` 1,134건).

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `MOOD` §6 | `mood.test.ts` › `MOOD config spec (fixed values live only here)` › `[F]` 값 전부 + 0 품목·부재 요인 | ✅ 커버 (W2-4 2단계) |
| `MOOD-01`·`02` | `mood.test.ts` › `MOOD-01/02 state and memories` | ✅ 커버 (W2-4 2단계) |
| `MOOD-10`~`16` | `mood.test.ts` › `MOOD-10 factor table` (순서·배타·경계·값 config 유도) | ✅ 커버 (W2-4 2단계) |
| `MOOD-17` | 신규 `moodWorld.test.ts` › `MOOD-17 memories from meals and sleep` | ✅ 커버 (`moodWorld.test.ts` › `MOOD-17 memories recorded by the world (stage 4)`) |
| `MOOD-20`~`23` | `mood.test.ts` › `MOOD-20/21 target and asymmetric convergence` · `MOOD-22 band` · `MOOD-23 critical latch` | ✅ 커버 (W2-4 2단계) |
| `MOOD-24` | `moodWorld.test.ts` › `MOOD-24 hourly update at the needsMood bucket after AI-34` (`moodCritical` 이벤트 포함) | ✅ 커버 (`moodWorld.test.ts` › `MOOD-24 hourly update in the needsMood bucket (after AI-34)`) |
| `MOOD-40`·`41` | `researchMood.test.ts` › `MOOD-40 roster ring band` · `MOOD-41 colonist mood block` / `catalog.test.ts` › `MOOD-41 factor chips …` · 브라우저 `viewport-audit`(로스터 링·시트/허브 무드 블록) | ✅ 커버 (W2-4 2단계) |
| `ARCH-01` | `arch.test.ts` › `ARCH-01 (MOOD, W2-4): src/sim/mood imports only its own modules and domain types (never sim/world)` | ✅ 커버 (W2-4 2단계) |

## 10. 미결 사항

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| — | 새 미결 없음. Claude 제안 `[T]` 값(§6 "Claude 제안" 행)은 허용 범위 안에서 2주차 15일 시뮬레이션으로 튜닝하고, 범위 밖 변경은 디렉터 결정 | `MOOD-10` |
| 4주차 이월 | `MOOD-30` 표 전부 | `MOOD-30` |
