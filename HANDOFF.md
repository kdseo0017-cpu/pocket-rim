# HANDOFF — 상황별 걸음 모드 (`OQ-335`) · 브랜치 `feat/gait-modes` · `PR-GAIT`

> 이 파일은 세션이 끊겨도 이어받기 위한 작업 기록이다. Draft PR을 올릴 때 내용을 PR 본문 "작업 기록"으로 옮기고 이 파일은 삭제한다.

## 목표 요약

- 디렉터 결정 `OQ-335`(2026-12-12, PR #47)를 게임 규칙으로 구현한다: 걸음 3단 — 쉬는 걸음 `stroll [T 0.8]` / 보통 걸음 `walk [F 1.0]` / 뛰기 `run [T 1.3]`.
- 플레이어가 기다리는 이동(직접 명령·소집·징집·대피)과 생명 이동(지혈·이송)은 뛰기, 평시 식사·수면 이동만 쉬는 걸음, 그 밖의 작업 이동은 지금 속도 그대로.
- 습격 진행 중 전원 뛰기 · 습격 예고 중/비상 근무/허기·피로 심각이면 쉬는 걸음 금지 · 적(약탈단) 이동도 같은 뛰기 배율(대칭).
- 저장하지 않는 순수 파생 `getGaitMode(world, colonistId, config)` — Save v11 스키마 불변. 렌더 연결은 다음 W2 시험 PR(이 PR에서 `src/render`·`public/art`·`tools/art` 금지).
- 독립검수 트랙 PR: `[Antigravity 독립 검수 PASS]` + 디렉터 승인 뒤 머지(직접 머지 금지).

## 단계표 (대형 PR 3단계 — 예상 변경 약 20파일 ≥ 12)

| 단계 | 내용 | 상태 |
|---|---|---|
| 1A 명세 | `world.md` `WLD-30`(걸음 배율)·`WLD-142`(신설, 상황표)·`WLD-141`(소집 추정 뛰기)·`WLD-134`/`137` 메모·§4-9/§5/§6/§8/§9/§10, `combat.md` `CMB-37`·`72`, `BALANCE_BENCH.md` `BNC-20`·측정 계획 M1~M5, `OPEN_QUESTIONS.md` `OQ-335` "명세 반영" | ✅ 완료 (이 커밋) |
| 1B 계약·설정·테스트 | 아래 "1B 결과" — 계약 · 설정 · RED 테스트 29건 · 디렉터 보강 3건 · 최소 컴파일 스텁 | ✅ 완료 (이 커밋) |
| 2 구현 | 아래 "2단계" · "2단계 결과" | ✅ 완료 (Draft PR) |

## 1A에서 정한 해석과 이유 (PR 본문 "스펙 외 해석 목록"으로 옮길 것)

1. **모드 식별자 `stroll` / `walk` / `run`** — 쉬는 걸음 / 보통 걸음 / 뛰기. `rest`는 욕구 `needs.rest`와 헷갈려 피했다.
2. **2층 구조: 이동 성격 3분류(`urgent`·`leisure`·`work`) + 상황 보정 5줄**(`WLD-142` 표). 4주차 새 작업 종류가 성격 분류(빠짐없는 `switch`)에 들어가야만 컴파일되게 해 확장 지점으로 삼는다.
3. **습격 예고 판정 = HUD `UX-14` `combatPhase`의 `'warning'`과 같은 판정**(`plannedRaid ≠ null` 이고 `tick ≥ detectorWarningTick` 또는 기록장에 그 습격의 `raidWarning`). 이유: 화면에 경보가 없는데 걸음이 바뀌면 원칙 ①(보이는 것 = 실제)과 어긋난다. 코드에 `pendingRaid` 필드는 없다 — `storyteller.plannedRaid` + 경보 발령 여부가 대응.
4. **습격 예고 중에는 식사·수면 이동도 보통 걸음**(쉬는 걸음 금지). 결정 4의 "평시 작업은 보통 걸음"을 휴식 이동까지 포함으로 읽었다. 이유: 경보가 떠 있는 동안 정착민이 느릿느릿 걸으면 "급한데 왜 여유롭지?"가 그대로 생긴다(원칙 ③·④ 취지). 디렉터가 반대로 원하면 금지 조건 1줄만 빼면 된다.
5. **허기 심각 = `needs.hunger < ai.preempt.warningHungerBelow [F 15]`, 피로 심각 = `needs.rest === 0`.** `criticalMalnutritionAtOrAbove`·`emergencyExhaustionAtOrAbove`는 쓰지 않는다. 이유: 이 둘은 걷는 동안 값이 거꾸로 움직일 수 있어(영양실조·탈진은 허기·휴식 > 0이면 회복) "보통 → 쉬는" 깜빡임을 만들 수 있다. 허기·휴식은 걷는 동안 줄기만 한다. 비상 근무는 이미 별도 금지 조건이라 `emergencyExhaustionAtOrAbove`가 필요 없다. 현재 `criticalHungerBelow = warningHungerBelow = 15`라 위급 식사의 허기 조건은 모두 포함된다.
6. **허기·피로 중 하나라도 심각하면 식사·수면 이동 둘 다 보통 걸음**(원칙 ⑤ "허기·피로가 심각하면 휴식 이동도 보통 걸음"을 그대로 따름).
7. **1A 질문 답 — 매 틱 파생, 이동 중 "쉬는 → 보통" 1회 전환 허용.** 이동 시작 때 고정하려면 모드를 저장해야 해 Save 스키마가 바뀐다(결정 위반). 또 고정하면 도중에 굶주림 경고선을 넘은 정착민이 끝까지 느리게 걷는다. 5번 기준 덕분에 욕구로 인한 전환은 한 방향·한 번뿐이다(`OQ-335` 구현 필수 항목 1 문구와 같음).
8. **상황 종료도 즉시 반영**(습격이 끝나면 뛰던 식사 이동이 다음 틱부터 쉬는/보통 걸음으로). 원칙 ⑥ "상황 변화는 즉시 반영"을 양방향으로 읽었다.
9. **대피령만 켜진 평시(예고·진행 없음)의 구역 안 식사·수면은 쉬는 걸음 유지** — 결정에 없는 조건을 더하지 않았다.
10. **작업이 없거나 이동 단계가 아니면 `walk`(습격 중 `run`)** — 렌더는 이동 중일 때만 이 값을 쓴다.
11. **적은 이동 상태 3종 모두 뛰기 배율**, 통증 감속 없음(현행 유지). 아레나 적 이동량 = `base × run`(타일 배율 무시는 현행 유지).
12. **소집 추정(`WLD-141`)은 뛰기 배율만 더하고**, 통증·이동 능력·비·영양실조는 지금처럼 무시.
13. **보통 걸음 `1.0`은 `[F]`**(현행 속도 유지 = 디렉터 결정), `0.8`·`1.3`은 `[T]`.

## 1B에서 정한 해석과 이유 (PR 본문 "스펙 외 해석 목록"에 위 13건과 함께 옮길 것)

14. **속도 헬퍼 형태 = `getGaitTilesPerTick(gait, movement)` 1개 + `getMoveSpeed(pain, capacities, tileSpeed, gait, config)`**(걸음 인자는 필수, config 앞 — 이 저장소의 "config는 마지막 인자" 관례). 정착민 이동·적 이동·소집 추정·벤치 4곳이 같은 헬퍼를 쓴다. 곱하는 순서 = `base × gait × (1 − pain) × moving × tileSpeed`(명세 식 순서 — 테스트가 `toBe`로 고정).
15. **`TravelCharacter`(`'urgent' | 'leisure' | 'work'`) + `getTravelCharacter(job)` 공개** — 성격 분류(①)를 상황 보정(②)과 따로 테스트하기 위해. 작업 없음·이동 단계 아님(`isTravelStage` 거짓) = `'work'`. 테스트 표본은 `Record<JobKind, …>`라 새 작업 종류를 빼먹으면 테스트 파일도 컴파일이 깨진다.
16. **타입 위치:** `GaitMode`·`GAIT_MODES` = `src/sim/map/types/config.ts`(`MovementConfig` 옆, `map → world` 역참조 금지), `TravelCharacter` = `src/sim/world/types/jobs.ts`, 함수 계약 = `src/sim/world/types/api.ts` `GaitWorldApi`(기존 `AiWorldApi`·`CombatWorldApi`처럼 별도 인터페이스).
17. **보강 1 — `isRaidWarningIssued(world, raidId)` 의미 = 지금 UI `raidWarningIssued`와 똑같다**(예정 습격이 그 id이고 `tick ≥ detectorWarningTick`, 또는 기록장에 그 id의 `raidWarning`). 예정 습격이 없어도 기록장에 있으면 `true`(UI 현행 그대로). `getGaitMode`는 `plannedRaid ≠ null`일 때만 묻는다 → **끝난 습격의 옛 경보 기록은 걸음에 영향 없음**(ⓑ 테스트가 고정).
18. **레이더 경보는 5단계 이벤트**라 4단계 이동은 다음 틱부터 본다(감지기는 틱 비교라 그 틱부터). HUD도 그 틱이 끝난 화면부터 경보를 띄우므로 "보이는 것 = 실제"와 맞다. world.md `WLD-142`에 문장으로 적었다.
19. **보강 3 ⓐ 예고 → 진행:** 도착 틱의 4단계 이동은 아직 예고(보통 걸음), 5단계에서 습격 개시, 다음 틱부터 뛰기 — 평시로 떨어지는 틱이 없다(실측: 0~3틱 0.25, 4틱부터 0.325). **ⓑ 종료:** 마지막 적이 사라진 틱(5단계 종료)의 이동은 뛰기, 다음 틱부터 쉬는 걸음(0.2).
20. **빈 테이블:** 없는 정착민 id = 작업 없음(`walk`, 습격 중 `run`), 욕구 항목이 없는 정착민 = 허기·피로 조건 거짓.
21. **부상 불변 테스트는 행동불능(다리 0)까지** 모드가 같다고 고정(건강을 아예 읽지 않는다는 계약). 행동불능이면 4단계에서 움직이지 않으므로 화면 영향 없음.
22. **`kpi.tempoBaseline` 자기 일관성 테스트 추가**(출하 기준선 = 현재 `baseline` 실측). 스텁에서는 GREEN, 2단계 구현 뒤 빨간불 → M1 재고정을 강제. 확정 값 고정은 기존 설정 스펙 테스트(`combatBench.test.ts` `BNC-20 combat bench config spec`) 한 곳에서만 — 2단계에서 그 줄을 새 값으로 바꾼다.
23. **M4 테스트화:** `?preset=raid` 마른 날(빗물 배율 1) 「비상 즉시 배치」·「환복 후 배치」 ETA와 실제 소집 완료 틱 차이 ≤ 2%(임시 구현 실측 171 vs 172 · 191 vs 193; 구현 전 추정식을 그대로 두면 223 vs 172 = +30%).
24. **이동 도착·이동량 테스트는 빗물 배율 1 config**로 돌린다(비 감속 규칙은 기존 `WLD-30 rain` 테스트가 따로 고정).
25. **`1.25`·`1.3` 견고성:** 새 테스트는 설정 스펙 1건 말고는 `run = 1.25`로 바꿔도 전부 통과한다(임시 구현으로 확인).

## 1B 결과 (2026-12-12)

- **계약:** `src/sim/map/types/config.ts`(`GaitMode`·`GAIT_MODES`·`MovementConfig.gaitMultiplier`) · `src/sim/world/types/jobs.ts`(`TravelCharacter`·`TRAVEL_CHARACTERS`) · `src/sim/world/types/api.ts`(`WorldApi.getMoveSpeed` 걸음 인자 · `CombatWorldApi.estimateMusterTicks` JSDoc 뛰기 · 새 `GaitWorldApi`).
- **설정:** `src/data/movementConfig.ts` `gaitMultiplier: { stroll: 0.8, walk: 1.0, run: 1.3 }`.
- **최소 컴파일 스텁(동작 불변):** `src/sim/world/gait.ts`(`getGaitMode` = 항상 `'walk'`, `getTravelCharacter` = 항상 `'work'`, `isRaidWarningIssued` = 항상 `false`) · `src/sim/world/speeds.ts`(`getGaitTilesPerTick` = `baseTilesPerTick`, `getMoveSpeed`는 `_gait`를 받고 무시) · `src/sim/world/actionMove.ts`(`getMoveSpeed(..., 'walk', ...)`) · `src/sim/world/index.ts`(`export * from './gait'`).
- **테스트:** 새 `src/sim/world/gait.test.ts`(30건) · `world.test.ts`(배율 곱 · 이동 명령 도착 틱) · `musterEstimate.test.ts`(경로 시간 · 중립 · M4) · `combatWorld.test.ts`(적 뛰기 진척 · 중립) · `__bench__/combatBench.test.ts`(`tilesPerTick` · 중립 기준선 `1917/7·296/7` · 기준선 자기 일관성) · `src/ui/combatHud.test.ts`(보강 1: HUD 판정 = sim 헬퍼).
- **RED 29건(스텁 기준 — 2단계에서 모두 GREEN이 목표):** `gait.test.ts` 21 · `world.test.ts` 2 · `musterEstimate.test.ts` 2 · `combatWorld.test.ts` 1 · `combatBench.test.ts` 2 · `combatHud.test.ts` 1. 나머지 2,004건 GREEN, typecheck 0건.
- **2단계에서 새로 빨간불이 될 것(정상):** `combatBench.test.ts` › 기준선 자기 일관성 + `BNC-20 combat bench config spec`의 `tempoBaseline` 줄 → M1 재고정으로 해결.
- **디렉터 보강 3건:** ① 경보 판정 sim 헬퍼(계약 + RED 테스트, UI 위임은 2단계) ② `WLD-142` 렌더 문구 교체(world.md) ③ ⓐ·ⓑ 테스트(`gait.test.ts` › `보강 3 ⓐ`·`보강 3 ⓑ`).
- **참고 구현(검증용, 커밋 안 함):** 1B에서 테스트를 검증한 임시 구현을 `/tmp/claude-0/s/507708424354/scratchpad/gait-ref-impl.patch`·`gait-ref-impl.ts`에 남겼다(컨테이너가 바뀌면 없을 수 있음 — 없으면 명세·계약대로 새로 쓴다). 이 임시 구현으로 전체 2,033건 중 기준선 자기 일관성 1건만 실패(재고정 대상)했다.

## 변경 전 기준 실측 (`main` `f26bd69`, 이 세션 1A에서 측정)

- `npm run sim:combat`(70판 4.4초): 템포 `pass` 교전 273.857틱 · TTK 42.286틱(= 기준선 `1917/7 · 296/7`) · 지휘병 Δ `pass` −0.193 / 교전 Δ −0.267 · `🔋` Δ `taste` 213.26 평평 · 펄스 `taste` 비율 1.05 · 꼼수 Δ `pass` −0.928 (`BALANCE_BENCH` `OQ-334` 1차 튜닝 ②·③ 표와 같음). 변형별: baseline 386.57틱/교전 273.86/피해 213.26/쓰러짐 1.71/처치 3/이탈 3 · standard 363.14/250.43/113.33/0.43/3.14/2.86.
- `npm run sim:15d`(약 3분 24초): **PASS · 0사망 · 거절 0 · 최대 Save 67,310 B · 최악 0.405 ms/tick** · 식량 일수(시드 1/42/777/2026/20261130/20261206/3141592653) = 55/60/51/52/35/58/44 · 무드 평균 57.7/55/55/55/55/55/55.

## (완료) 1B 계약·설정·테스트 — 계획 원문

시작: `git fetch origin && git checkout -B feat/gait-modes origin/feat/gait-modes && npm ci` → 이 파일과 `docs/spec/world.md` `WLD-30`·`WLD-141`·`WLD-142`, `docs/spec/combat.md` `CMB-37`·`CMB-72`, `docs/BALANCE_BENCH.md` "걸음 모드 측정 계획"을 읽는다.

계약 초안(1B에서 확정):
- `src/sim/map/types/config.ts`: `export type GaitMode = 'stroll' | 'walk' | 'run'` (+ `GAIT_MODES` 상수), `MovementConfig.gaitMultiplier: Readonly<Record<GaitMode, number>>`. (`map` 타입에 두는 이유: `MovementConfig`가 `map`에 있고 `map → world` 역참조 금지, `ARCH-01`.)
- `src/data/movementConfig.ts`: `gaitMultiplier: { stroll: 0.8, walk: 1.0, run: 1.3 }` — `[T 0.8]` · `[F 1.0]` · `[T 1.3]` 주석.
- `src/sim/world/types/api.ts`: `getGaitMode(world, colonistId, config): GaitMode` 계약(WLD-142 표를 JSDoc에), `getMoveSpeed`에 걸음 인자 추가(또는 `base × gait` 헬퍼 1개 — 정착민 이동·적 이동·소집 추정·벤치 4곳 공용), `estimateMusterTicks` JSDoc 경로 시간 식 갱신. 습격 예고 판정은 sim 쪽 헬퍼(예: `isRaidWarningIssued(world, raidId)`)로 두고, 2단계에서 `src/ui/combatHud.ts` `raidWarningIssued`가 그것을 쓰도록 위임할지 결정(동작 불변 — 한다면 `UX_V1.md` §B 갱신 여부도 판단).
- 최소 컴파일 스텁(동작 불변, 커밋 메시지에 명시): `src/sim/world/gait.ts` `getGaitMode` = 항상 `'walk'` 등.

테스트(RED 포함, 값은 config에서 유도):
- 새 `src/sim/world/gait.test.ts`: 원칙 ①~⑦·결정 1~5 각 1건 이상 — 성격 3분류(작업 종류 전부), 습격 진행 = 전원 `run`, 예고(감지기 시점·레이더 이벤트) = 휴식만 `walk`·작업 `walk`·`move` `run`, 경보 전 예정 습격 = 평시, 비상 근무 = 휴식 `walk`, 허기 `< 15`·휴식 0 = `walk`(경계 15/0 포함), 이동 중 허기가 선을 넘는 1회 전환(되돌아가지 않음), 습격 종료 즉시 하향, 부상(통증·다리) = 모드 불변, 순수·입력 불변·결정론.
- `world.test.ts`: `getMoveSpeed` 배율 곱, 기존 "6칸 0.25로 24틱 도착"(이동 명령 = 이제 뛰기) 기대값을 config 유도식으로, 식사 이동 = 쉬는 걸음 도착 틱, 설정 스펙(`walk` `1.0` 고정, `stroll`·`run` 값은 설정 스펙 1곳에서만).
- `musterEstimate.test.ts`: 경로 시간 = `Σ 1 / (base × run × 칸 속도)`.
- `combatWorld.test.ts`: 적 틱당 진척 = `base × run × 칸 속도`.
- `combatBench` 테스트: `tilesPerTick = base × run`, **중립 배율(전부 1.0)이면 `baseline` = 현 기준선 `1917/7 · 296/7`**(회귀 고정).
- 1B 팁: 기존 테스트 중 이동 시간에 기대는 것을 미리 찾으려면 스크래치에서 임시 구현(배율 적용)으로 `npm test`를 돌려 깨지는 목록을 얻고, 구현은 되돌린 뒤 그 테스트들만 config 유도식으로 고친다(`PR-GAIT` 시나리오 회귀 — `world.md` §10).
- 끝나면: 커밋(스텁 파일·이유 명시) → `git push -u origin feat/gait-modes` → 이 파일 단계표 갱신 → 디렉터에게 `/clear` 요청.

## 2단계 (구현)

- `src/sim/world/gait.ts`(getGaitMode), `speeds.ts`, `actionMove.ts`(속도에 걸음 배율), `combatStep.ts`(적 `× run`), `musterEstimate.ts`(`× run`), `src/sim/__bench__/combatBench.ts`(`tilesPerTick`), `src/sim/world/index.ts`(export). 계약 고정 순수 로직은 `implementer` 위임 가능(CLAUDE.md 지시서 필수 항목).
- **1B가 남긴 구현 메모:**
  - 스텁 4곳(`gait.ts`·`speeds.ts`·`actionMove.ts`의 `'walk'`)을 계약대로 바꾸고, `combatStep.ts` 적 진척 · `musterEstimate.ts` `pathTicks` · `combatBench.ts` `tilesPerTick`을 `getGaitTilesPerTick('run', config.movement)`로 바꾼다.
  - **순환 import 주의:** `gait.ts`가 `isTravelStage`(`actionMove.ts`)를 쓰고 `actionMove.ts`가 `getGaitMode`(`gait.ts`)를 쓰면 순환이 생긴다. `isTravelStage`를 `jobPrimitives.ts`로 옮기거나(권장 — `actions.ts`·`actionMove.ts`가 거기서 import), 걸음을 `actions.ts`에서 계산해 `moveAlong`에 넘긴다.
  - **보강 1 UI 위임(메인 직접):** `src/ui/combatHud.ts` `raidWarningIssued`를 sim `isRaidWarningIssued`에 위임(또는 재수출)하고 `combatPhase`가 그것을 쓰게 한다 — 동작 불변(`combatHud.test.ts` 기존 + 보강 1 테스트). **`UX_V1.md` §B 판단(1B):** 화면 변화가 없어 상태표 행은 바꾸지 않되, `REV-08`(UI를 바꾼 PR은 §B 갱신) 때문에 §B 메모에 "PR-GAIT: `UX-14` 경보 판정 함수를 sim 헬퍼로 일원화(화면 변화 없음)" 한 줄을 넣는다.
- `scripts/guard-check.sh` → 검수 규칙 → `npm run sim:combat`(M1, M2는 `run=1.25` 임시 실행) → `kpi.tempoBaseline` 재고정(`src/data/combatBenchConfig.ts`, 새 baseline 7시드 합/7) → `npm run sim:15d`(M3 — **약 3분 반, 20분 미만**) → M4·M5 스크래치 측정 → `BALANCE_BENCH.md` 실측 절 · 명세 상태 "✅ 구현" → Draft PR(본문: 쉬운 요약 · 상황표 · 벤치 영향 · 스펙 외 해석 목록 · 자동 압축 횟수 · 작업 기록 = 이 파일 내용) → 이 파일 삭제 커밋.

## 2단계 결과 (2026-12-12)

- **구현(`implementer` 1회, 실패 0회):** `gait.ts`(`getGaitMode`·`getTravelCharacter`·`isRaidWarningIssued`) · `speeds.ts`(`getGaitTilesPerTick`·`getMoveSpeed` 배율) · `jobPrimitives.ts`(`isTravelStage` 이동 — 순환 import 방지) · `actionMove.ts`(4단계 이동에 `getGaitMode`) · `actions.ts`(import 경로) · `combatStep.ts`(적 `× run`) · `musterEstimate.ts`(`× run`) · `__bench__/combatBench.ts`(`tilesPerTick`).
- **메인 직접:** `src/ui/combatHud.ts` `raidWarningIssued` = sim `isRaidWarningIssued` 별칭, `combatPhase`가 sim 함수 사용(화면 변화 없음) · `kpi.tempoBaseline` 재고정 `1697/7 · 796/21`(+ 설정 스펙 테스트 1줄) · 주석(`__bench__/types.ts`·`combatBenchConfig.ts`) · 문서(`world.md`·`combat.md`·`OPEN_QUESTIONS.md`·`BALANCE_BENCH.md` 「걸음 모드 실측」·`UX_V1.md` §B 메모).
- **벤치:** M1 템포 −11.5% → 기준선 재고정 · **지휘병 Δ `fail` −0.260**(목표 −0.25 ~ −0.10, 디렉터 결정 항목 — 다른 `[T]` 안 고침) · 꼼수 Δ `pass` −1.082 / M2 `1.25`: 지휘병 Δ −0.249 `pass` / M3 `sim:15d` PASS(시드 777 ms/tick 0.407 → 0.865 — 걸음 계산이 아니라 기존 운반 후보 탐색 병목이 더 자주 도는 것, 프로파일 확인) / M4 ETA 오차 −1.0%·−0.6% / M5 프리셋 습격 27.4 → 22.7초(25~50초 창 아래).
- **2단계 해석 26~30:** PR 본문 「스펙 외 해석 목록」.

## 자동 압축 횟수

- 1A: 0회
- 1B: 0회
- 2: 0회

## 미결

- 뛰기 `[T 1.3]` vs `1.25` 최종 선택 — 디렉터(길 B 3차 GIF · W2 실기 · M2 자료).
- 해석 4(예고 중 휴식 이동도 보통)는 디렉터 확인 권장.
- 후속(범위 밖): 운반 후보 탐색 `stockpileSlotChoices`·`findHaulDestination` 최적화 — 중립에서도 시간의 62.9%.
- **지휘병 Δ `fail`(−0.260) · 교전 길이 25초 미만(아레나 24.2초 · 프리셋 22.7초)** — 디렉터 결정 항목(`OQ-334` 잔여, 뛰기 `1.25`이면 지휘병 Δ `pass`).
- ~~1B 결정: 걸음 속도 헬퍼 형태, 예고 판정 헬퍼 공유~~ → 1B 해석 14·17(헬퍼 1개 + 인자 추가 · sim 헬퍼 공유, 디렉터 보강 1).
