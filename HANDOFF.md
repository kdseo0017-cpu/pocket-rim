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
| 1B 계약·설정·테스트 | 아래 "다음 할 일 — 1B" | ⏳ 다음 |
| 2 구현 | 아래 "2단계" | 대기 |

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

## 변경 전 기준 실측 (`main` `f26bd69`, 이 세션 1A에서 측정)

- `npm run sim:combat`(70판 4.4초): 템포 `pass` 교전 273.857틱 · TTK 42.286틱(= 기준선 `1917/7 · 296/7`) · 지휘병 Δ `pass` −0.193 / 교전 Δ −0.267 · `🔋` Δ `taste` 213.26 평평 · 펄스 `taste` 비율 1.05 · 꼼수 Δ `pass` −0.928 (`BALANCE_BENCH` `OQ-334` 1차 튜닝 ②·③ 표와 같음). 변형별: baseline 386.57틱/교전 273.86/피해 213.26/쓰러짐 1.71/처치 3/이탈 3 · standard 363.14/250.43/113.33/0.43/3.14/2.86.
- `npm run sim:15d`(약 3분 24초): **PASS · 0사망 · 거절 0 · 최대 Save 67,310 B · 최악 0.405 ms/tick** · 식량 일수(시드 1/42/777/2026/20261130/20261206/3141592653) = 55/60/51/52/35/58/44 · 무드 평균 57.7/55/55/55/55/55/55.

## 다음 할 일 — 1B 계약·설정·테스트 (새 세션)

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
- `scripts/guard-check.sh` → 검수 규칙 → `npm run sim:combat`(M1, M2는 `run=1.25` 임시 실행) → `kpi.tempoBaseline` 재고정(`src/data/combatBenchConfig.ts`, 새 baseline 7시드 합/7) → `npm run sim:15d`(M3 — **약 3분 반, 20분 미만**) → M4·M5 스크래치 측정 → `BALANCE_BENCH.md` 실측 절 · 명세 상태 "✅ 구현" → Draft PR(본문: 쉬운 요약 · 상황표 · 벤치 영향 · 스펙 외 해석 목록 · 자동 압축 횟수 · 작업 기록 = 이 파일 내용) → 이 파일 삭제 커밋.

## 자동 압축 횟수

- 1A: 0회

## 미결

- 뛰기 `[T 1.3]` vs `1.25` 최종 선택 — 디렉터(길 B 3차 GIF · W2 실기 · M2 자료).
- 해석 4(예고 중 휴식 이동도 보통)는 디렉터 확인 권장.
- 1B 결정: 걸음 속도 헬퍼 형태(`getMoveSpeed` 인자 추가 vs 별도 헬퍼), 예고 판정 헬퍼를 UI와 공유할지.
