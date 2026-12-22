# Pocket Rim — Claude Code 작업 규칙

## 최우선 규칙

- **언어 규칙:** 모든 진행 보고·최종 요약·코드 리뷰·PR 제목/설명은 반드시 **한국어**로 작성한다. 코드·식별자·에러 원문 인용만 예외로 원문을 유지한다.
- **머지 규칙:** 작업이 끝나면 **Draft PR**을 올린다. ① **로컬(컨테이너) `npm test && npm run typecheck` 통과**(GitHub Actions를 쓸 수 있으면 **CI 통과 포함**), ② **사용자 승인**이 확인되면 Claude가 직접 Ready for review로 전환한 뒤 `main`에 머지한다. 단, `docs/ARCHITECTURE.md` §6의 **독립검수 트랙 PR**(마일스톤 통합 PR · 코어 엔진/세이브 PR · 워커 직접개입 PR)은 ③ **PR 댓글의 `[Antigravity 독립 검수 PASS]` 기록(`REV-07`)**까지 확인한 뒤 머지한다(사용자가 명시적으로 생략을 지시한 경우는 예외로 기록).
  - Actions를 쓸 수 없는 경우(예: 비공개 저장소 월간 무료 시간 소진으로 러너 미배정)에는 CI 실패를 무시하고 로컬 검증 결과로 판단하되, 보고에 그 사실을 명시한다.
- **해석 명시 규칙:** 스펙에 없는 세부 해석을 내린 항목(계약·테스트에서 Claude가 정한 것)은 PR 본문에 목록으로 명시한다.

## 역할 분담 & 네이티브 서브에이전트 파이프라인

- **기본 워크플로 = 메인 Opus + `explorer` + `implementer-core`·`implementer` + `scripts/guard-check.sh`.** (Claude Code 네이티브 서브에이전트, 정의: `.claude/agents/`)
  - 에이전트 파일과 이 문서는 모델을 버전 숫자 없이 계열 이름(`sonnet`·`opus`)으로 적는다. 그 계열의 최신 버전을 따라간다.
- **메인 Claude (Opus) = 오케스트레이터.** Effort(추론 강도)는 **`high` 기본**으로 운용하고, 디렉터가 원할 때는 언제든 `xhigh`·`max`로 올린다(기준: 장기 감사 `xhigh`, 극한 설계 `max` — 디렉터 2026-12-22). 사용자 프롬프트의 **`[권장 Effort: ...]` 태그를 따른다.**
  - **`high` (기본):** 명세 옮기기(1A), 타입 계약(`types.ts`)·설정(`src/data/`)·테스트(`*.test.ts`) 작성(1B), 구현, 1차 검수, 검수 지적 반영, 그래픽·UI 최소 틀, 멀티파일 상태머신 구현.
  - **`xhigh` (장기 감사·설계·난제 턴):** 장기 감사, 새 아키텍처·도메인 설계, 명세에 없는 규칙을 여러 개 정해야 하는 해석, 큰 계약 재설계, **같은 원인으로 2회 연속 실패한 디버깅**, 원인이 불분명한 독립 검수 REQUEST CHANGES 분석.
  - **`max` (극한 설계):** 디렉터가 지정한 턴에만 쓴다.
  - **`medium` (정형 작업):** 문서 정리, 1~2파일 잔수정, 설정·스크립트 정비.
  - **승격 절차:** effort는 세션 단위라 세션이 스스로 올리지 못한다. `high` 세션이 위 `xhigh` 상황을 만나면 그 자리에서 멈추고 "`/effort xhigh` 승격 권장 — 이유 1줄"을 보고한다. 디렉터가 `/effort xhigh`로 올려 이어서 하게 하고, 그 난제가 풀리면 세션이 "`/effort high`로 내려도 됨"을 알린다.
  - ~~옛 문장: Effort는 `xhigh`/`medium` 2단으로 운용 — `xhigh`: 아키텍처, 명세 대조, 타입 계약, 설정 데이터, 핵심 테스트, 최종 검수, 복잡한 디버깅, 그래픽·비주얼 작업, 복잡한 UI·멀티파일 상태머신 구현 / `medium`: 정형 작업.~~ (2026-12-15 개정 — 사용량 한도 대비 `high`와 품질 차이가 작다는 디렉터 조사 결과)
- **그림 판단(색·빛 세기·연출)과 복잡한 UI/상태머신은 메인 Opus 전담이다(기본 `high`). DeepSeek·Muse·`implementer-core`·`implementer` 어디에도 위임하지 않는다.** 단, 계약이 고정된 렌더링 파이프라인 코드는 `implementer-core`에 맡길 수 있다 (디렉터 2026-12-22). 1~2파일 잔수정도 위임 오버헤드가 더 크므로 메인이 직접 처리한다.
- **`explorer` 서브에이전트 (`sonnet`, effort `low`, 도구 `Read, Grep, Glob`) — 코드 위치 색인(사서) 전용.**
  - 파일·심볼·참조 위치와 시그니처 원문(`경로:라인` + 원문 인용)만 반환한다.
  - ~~옛 설정: `haiku`, effort `medium`~~ (2026-12-22 개정 — 디렉터 결정)
  - `docs/spec/`·`OPEN_QUESTIONS.md` 규칙 대조, 아키텍처 해석, 설계 추측은 **금지**한다. 문서 대조는 메인 Opus 전담이다.
- **구현 서브에이전트 2종 — 계약 고정 순수 로직 구현 전용** (디렉터 2026-12-19 결정)
  - `implementer-core` (`opus`, effort `medium`, 도구 `Read, Edit, Write, Bash`) — 코어 로직(코어 엔진·세이브·여러 도메인이 맞물리는 순수 로직처럼 판단이 많이 필요한 구현)과 렌더링 파이프라인 코드.
  - `implementer` (`sonnet`, effort `medium`, 도구 `Read, Edit, Write, Bash`) — 스코프가 닫힌 일반 구현(한 도메인 안에서 계약·테스트로 범위가 닫힌 구현).
  - 아래 규칙은 두 에이전트 공통이다.
  - ~~옛 설정: `implementer` effort `high`~~ (2026-12-22 개정 — 디렉터 결정)
  - ~~옛 문장: `implementer` 서브에이전트 1종 (`sonnet`, effort `medium`)~~ (2026-12-19 개정 — 디렉터 결정, Max 쿼터 효율)
  - 1단계에서 계약(`types.ts`)·설정(`src/data/`)·RED 테스트가 **100% 고정·커밋된** 순수 로직 덩어리(`implementer`는 한 도메인, `implementer-core`는 여러 도메인이 맞물리는 코어 로직까지)의 2단계 본문 구현에만 투입한다.
  - 보호 파일(`docs/**`, `**/types.ts`, `**/types/**`, `**/*.test.ts`, `src/data/**`, `package.json`, `tsconfig*.json`, `scripts/**`, `.claude/**`) 수정 금지.
  - **`git commit`·`checkout`·`reset`·`add`·`stash` 등 git 상태 변경 명령 전면 금지** (`guard-check.sh`의 HEAD 기준선 우회 차단). 커밋은 메인 Opus만 한다.
  - 복잡한 멀티파일 상태머신·UI 레이아웃·그림 판단·1~2파일 잔수정에는 투입하지 않는다.
- **하위에이전트 강도 상한 (디렉터 2026-12-19):** `.claude/settings.json`의 `CLAUDE_CODE_SUBAGENT_EFFORT=medium`으로, 머리말에 effort가 없는 하위에이전트(내장 general-purpose·Explore·Plan 등)와 워크플로 에이전트는 메인 강도(xhigh~max)를 물려받지 않고 `medium`으로 돈다.
  - **예외: 최종 검수 에이전트는 `Agent` 호출 때 effort `high`를 지정한다.**
  - 머리말에 effort를 둔 `explorer`·`implementer-core`·`implementer`는 각자 값을 따른다.
  - 저장소 1개짜리 세션에서만 적용된다(여러 저장소 클라우드 세션은 저장소 settings의 `env`를 읽지 않는다).
- **실행 및 병렬 위임 절차:**
  1. 위임 전에 1단계 산출물(계약·설정·RED 테스트)과 메인의 문서 변경을 **커밋해 HEAD 기준선을 고정**한다.
  2. `Agent` 도구로 `implementer-core`(코어 로직) 또는 `implementer`(스코프가 닫힌 일반 구현)에 위임한다. 프롬프트에는 아래 "서브에이전트 지시서 필수 항목"을 모두 담는다. **서로 다른 폴더를 다루는 독립 덩어리는 병렬 위임**하고, 각자에게 해당 도메인 검증 명령(`npx vitest run <도메인 test>`)만 쓰게 한다.
  3. 모든 서브에이전트가 끝나면 메인이 `scripts/guard-check.sh`(전체 `npm test` + `npm run typecheck`)를 실행한다. HEAD 대비 변경·신규 파일 중 보호 경로가 1건이라도 있으면 exit 3으로 차단된다.
  4. **guard-check exit 0 + 검수 규칙 통과**해야 완료다. 실패 시 실패 핵심만 담아 재위임한다.
- **비상 폴백 (Standby) — `scripts/worker.sh` (OpenCode: DeepSeek `opencode-go/deepseek-v4.1-flash` / Muse `opencode-go/muse-spark-1.3-contributor`):** 기본 경로에서 제외한다. 네이티브 서브에이전트를 쓸 수 없을 때(할당량 소진·장애 등)에만 사용자 승인 후 사용하며, 스크립트는 삭제하지 않고 보존한다. 사용법은 아래 "비상 폴백" 절을 따른다.
- **단계 분할 규칙 (400k 자동 압축 기준 · 5시간 할당량 절감):** 세션은 컨텍스트 약 **400k 토큰**에서 자동 압축된다. PR 규모에 맞춰 아래 단계 경계마다 **커밋은 남기되**(압축 전 기준점), **`/clear` 후 새 세션으로 넘기는 것은 필수가 아니다 — 400k에서 압축이 나도 같은 세션에서 계속한다**(디렉터 2026-12-14).
  - ~~옛 문장: 압축은 세부 결정·해석을 잃게 하므로 PR 규모에 맞춰 **압축 전에** 단계 경계 커밋을 남기고 `/clear`한다.~~ (2026-12-14 개정)
  - **일반 PR — 2단계:**
    - **1단계:** 명세(`docs/spec/`), 타입 계약(`types.ts`·`types/`), 설정(`src/data/`), 테스트(`*.test.ts`·`testHelpers.ts`)를 작성·커밋한 뒤 사용자에게 `/clear`를 안내한다.
    - **2단계:** 새 세션에서 같은 브랜치를 이어받아 구현 서브에이전트(`implementer-core`·`implementer`) 병렬 위임·`guard-check.sh`·검수·화면 감사(`viewport-audit` — 아래 [「화면 감사(viewport-audit) 실행 기준」](#화면-감사viewport-audit-실행-기준) 절에 따른 모드)·PR 생성을 완료한다.
  - **대형 PR — 3단계** (변경 예상 **12파일 이상** 또는 **신규 도메인 2개 이상**): `1A 명세 선행 커밋 → /clear → 1B 계약·설정·테스트 커밋 → /clear → 2단계`.
    - **1A:** `docs/spec/` 명세·`OPEN_QUESTIONS` 정리만 커밋한다.
    - **1B:** 1A 명세를 근거로 타입 계약·설정·테스트를 커밋한다. typecheck 0건 유지를 위한 **최소 컴파일 스텁**(동작을 바꾸지 않는 기본값·`return null` 분기 등)은 허용하되, **커밋 메시지에 스텁 파일과 이유를 명시**한다.
    - **2단계:** 일반 PR의 2단계와 같다.
  - **압축 발생 시:** 자동 압축이 나도 작업을 멈추지 않는다. **압축 횟수와 그때 하던 구간(커밋 해시)을 PR 본문에 적고**, 최종 검수(독립 검수)가 그 구간을 중점으로 본다(디렉터 2026-12-14).
    - ~~옛 문장(압축 발생 시 게이트): 어느 단계에서든 세션 자동 압축이 1회라도 일어나면, 그 단계 결과를 다음 단계로 넘기기 전에 Antigravity 선행 검수(압축으로 빠지거나 왜곡된 결정이 없는지)를 받는다. 압축 횟수는 PR 본문에 기록한다.~~ (2026-12-14 개정)
  - **`/autocompact 1m` 예외:** 사용자가 `/autocompact 1m`(1M 컨텍스트)으로 세션을 연 경우에만 단계 분할을 줄이거나 생략할 수 있다. 이때도 컨텍스트가 400k를 넘기 전에 단계 경계 커밋을 남긴다.

## 실패의 정의와 직접 개입 규칙

다음은 모두 **워커(`implementer-core`·`implementer` 또는 폴백 워커) 실패 1회**로 센다.

| 실패 유형 | 판정 근거 |
|---|---|
| 서브에이전트 오류·중단 | `implementer-core`·`implementer`가 완료 보고 없이 종료 (폴백 시 `worker.sh` exit 1, 124, 127 등) |
| 보호 파일 가드 위반 | `guard-check.sh` exit 3 (폴백 시 `worker.sh` exit 3) |
| 검증 실패 (테스트/타입) | `guard-check.sh` exit 4 (폴백 시 `worker.sh` exit 4) |
| **검수에서 잡힌 스펙 위반** | exit 0이지만 Claude 검수에서 스펙 외 로직·하드코딩 수치·계약 위반 발견 |

- **같은 원인으로 2회 연속 실패**했을 때만 Claude가 직접 최소 수정한다.
  - "같은 원인" = 같은 테스트/같은 스펙 항목/같은 가드 위반 파일.
  - 원인이 바뀌면 카운트는 1부터 다시 센다.
- 직접 개입한 경우 개입 사실, 실패 2회의 원인, 수정 범위를 커밋 메시지와 보고에 남긴다.
- **단, 원인이 Claude 쪽(잘못된 테스트·계약·지시서)이면 워커 실패로 세지 않는다.** Claude가 테스트/계약을 고친 뒤 재위임한다.

## 검수 규칙 (`guard-check.sh` exit 0 이후 반드시 수행)

`guard-check.sh`(폴백 시 `worker.sh`)가 통과해도 테스트 통과만으로 완료 처리하지 않는다. `git diff --stat HEAD`와 신규 파일을 직접 읽고 확인한다.

- [ ] **스펙에 없는 분기/조건/예외 규칙이 추가되지 않았는가.** (워커는 잘못된 테스트를 맞추기 위해 규칙을 지어낼 수 있다)
- [ ] 숫자 리터럴이 밸런스 수치가 아닌가 (`0`, `1`, 클램프 경계 외 수치는 `src/data/`에서 와야 함).
- [ ] 입력 mutate, 비결정 요소(`Math.random`, `Date.now`), 전역 상태가 없는가.
- [ ] `types.ts`의 계약 시그니처를 그대로 따르는가.
- 의심스러운 로직을 발견하면: 먼저 **테스트가 스펙과 맞는지** 확인 → 테스트가 틀렸으면 Claude가 테스트를 고치고 **회귀 assertion**을 추가 → 재위임.

## 아키텍처 원칙

- **기술 표준 기준서:** 모든 계층 경계·도메인별 업계 표준 패턴(`ARCH-01`~`ARCH-18`)·금지 안티패턴·2트랙 검수 게이트(`REV-01`~`REV-08`)는 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)를 따른다.
- **밸런스 벤치:** 3주차 이후 전투·밸런스 PR은 [`docs/BALANCE_BENCH.md`](docs/BALANCE_BENCH.md)(2층 분리·3~4축 스윕·측정 훅·Taste 카드)를 따르고 PR 본문에 "벤치 영향" 절을 둔다. (임시 예외 — 디렉터 2026-12-12, [`OQ-336`](docs/spec/OPEN_QUESTIONS.md#oq-336): 1막 디자인·훅이 어느 정도 완성될 때까지 벤치 측정·스윕·Taste 카드·KPI 튜닝은 생략하고, 테스트에 묶인 기준값이 바뀌면 다시 고정만 한다. "벤치 영향" 절은 2~3줄)
- **Headless 우선:** 모든 시뮬레이션 로직(`src/sim/**`)은 UI·렌더링·DOM·타이머·전역 상태와 분리된 **순수 함수 모듈**로 유지한다.
  - 입력 상태를 변경(mutate)하지 않고 새 상태를 반환한다.
  - `Math.random`, `Date.now` 등 비결정 요소를 직접 호출하지 않는다 (필요하면 인자로 주입).
- **최소 계약:** 거대한 통합 엔티티(예: Pawn 전체 타입)를 미리 만들지 않는다. 각 도메인은 계산에 필요한 최소 상태만 받는다.
- **밸런스 수치 분리:** 숫자 상수(HP, 가중치, 임계값, 배율, 시간)는 하드코딩하지 않고 `src/data/*Config.ts`에 둔다. 로직은 config 객체를 인자로 받는다.
- **도메인 분리:** 건강(`sim/health`)에 무드·정신붕괴 로직을 섞지 않는다.
- **테스트는 config에서 값을 유도한다:** 확정 스펙 값은 config 스펙 테스트 1곳에서만 고정하고, 나머지 테스트는 `cfg.parts.x.maxHp` 등으로 계산해 튜닝 값 변경에 깨지지 않게 한다.

## UX v1 참조 규칙

- UI 작업(`src/ui`, `src/app`, `src/render`의 입력·오버레이, `scripts/viewport-audit.mjs`) 시작 전 [`docs/UX_V1.md`](docs/UX_V1.md) §B에서 현재 단계와 다음 항목을 확인한다.
- UI를 바꾼 PR은 작업을 끝내며 같은 PR 안에서 `docs/UX_V1.md` §B 상태를 갱신한다 (`REV-08`).
- UI 작업은 메인 Opus가 직접 수행하며, 관련 UX 규칙 ID(`UX-xx`)와 본문을 작업 전 확인·커밋/PR 본문에 인용한다.

## 화면 감사(viewport-audit) 실행 기준

디렉터 승인 2026-12-18. CI와 `guard-check.sh`에는 들어 있지 않은 **작업 규칙**이다. PR 본문 "검증" 절에 실행 모드와 결과를 적는다.

| 구분 | 대상 PR | 실행 |
|---|---|---|
| **면제** | 화면에 닿는 변경이 없는 PR — `src/ui/**` · `src/app/**` · `src/render/**` · `index.html` · `public/**` · `scripts/viewport-audit.mjs`와 화면 문구·배치 설정을 바꾸지 않은 PR | 돌리지 않는다. PR 본문에 "화면 변경 없음 — 면제"라고 적는다 |
| **2d 1회** | 그 밖의 최소 UI 변경 PR (개편 R5~R7 포함) | `AUDIT_RENDERER=2d node scripts/viewport-audit.mjs <url>`를 **스크린샷 없이 1회**. 백그라운드 실행 권장 |
| **GL 전체 1회** | `src/render/**`(WebGL 렌더러) 변경 PR · 본격 UI·그래픽 개편 PR(R8 등) · 1막 완료 같은 마일스톤 PR | 기본(GL) 모드로 전체 1회 |

- 이유: 감사 항목(점유율·누름 영역·안전 영역·넘침·흐름)은 DOM 측정이라 2d와 GL 결과가 같고, GL 모드만 보는 것은 "GL 화면이 실제로 그려졌는가" 하나다.

## 디렉터리

```
.claudeignore        거대 세이브 픽스처(src/sim/world/fixtures/*.json)·dist/·*.map 탐색 제외
docs/ARCHITECTURE.md 기술 아키텍처·업계 표준 패턴·독립 검수 기준 (보호)
docs/UX_V1.md        UX v1 확정 IA(§A)·주차별 반영 계획 상태표(§B)
docs/spec/           도메인별 구현 명세 SSOT (보호)
docs/spec/archive/   완료 OQ 상세 기록 아카이브(OPEN_QUESTIONS_RESOLVED.md, 보호)
src/data/            밸런스/설정 데이터 (Claude 작성, 보호)
src/sim/<domain>/    types.ts·types/ (Claude, 보호), *.test.ts·testHelpers.ts (Claude, 보호), 구현 (`implementer-core`·`implementer`/메인 Opus)
src/app/hooks/       App.tsx 상태·핸들러 커스텀 훅(세션·선택·세이브 슬롯)
.claude/agents/      네이티브 서브에이전트 정의 explorer·implementer-core·implementer (보호)
scripts/guard-check.sh  보호 파일 가드(HEAD 기준)+테스트·타입 검증 (보호)
scripts/worker.sh    OpenCode 워커 실행기 — 비상 폴백 Standby (보호)
.github/workflows/   CI (보호)
```

## 명령

```bash
npm test            # vitest run
npm run typecheck   # tsc --noEmit (strict)
scripts/guard-check.sh                     # 보호 가드(HEAD 대비 변경+untracked) → npm test → typecheck
scripts/guard-check.sh npx vitest run src/sim/combat   # 테스트 명령 교체
scripts/guard-check.sh --allow 'src/sim/foo/types.ts' # 명시적 화이트리스트
```

### `guard-check.sh` 종료코드

| 코드 | 의미 | 다음 행동 |
|---|---|---|
| 0 | 가드 OK + 테스트·typecheck 통과 | 검수 규칙 수행 |
| 2 | 사용법 오류·git 저장소 아님 | 인자 확인 |
| 3 | 보호 파일 변경·신규 (목록 출력) | 위반 파일 되돌림(`git checkout HEAD -- <파일>` 또는 신규 삭제) → 금지 명시 강화 후 재위임 |
| 4 | 테스트 또는 typecheck 실패 | 실패 핵심만 담아 재위임 |

- 기준선이 `HEAD`이므로 메인의 의도된 보호 파일 변경(문서·계약)은 **위임 전에 커밋**하거나 `--allow`로 명시한다.

## 비상 폴백 (Standby) — `scripts/worker.sh`

기본 경로가 아니다. 네이티브 서브에이전트를 쓸 수 없을 때만 사용자 승인 후 사용한다.

```bash
TASK="$(./scripts/worker.sh --new-task)"   # 고유 지시서 경로 발급
./scripts/worker.sh "$TASK"                # WORKER_MODEL=... 로 모델 전환 (kimi-k3.1-pro는 자동 파이프라인 제외)
```

- 진입: DeepSeek(기본, 코어 로직·다중 파일·버그 수정) / Muse Spark(상위 모델이 줄 단위로 확정한 단순 이행). 그래픽·비주얼·복잡한 UI/상태머신은 폴백에서도 위임 금지.
- 에스컬레이션: 같은 원인 2회 연속 실패 시 다른 모델 1회 교차 시도 후 미해결이면 메인 Opus 직접 개입.
- 병렬 실행 시 각 워커에 `WORKER_VERIFY_CMD="npx vitest run <해당 도메인 test>"`를 주고 `wait` 직후 전체 `scripts/guard-check.sh`를 1회 실행한다.

### `worker.sh` 종료코드 (폴백)

| 코드 | 의미 | 다음 행동 |
|---|---|---|
| 0 | 워커 OK + 가드 OK + 검증 통과 | 검수 규칙 수행 |
| 2 | 사용법 오류 (지시서 없음/빈 파일) | 지시서 확인 |
| 3 | 보호 파일 가드 위반 (자동 복원됨) | `<task>.protected.diff` 확인 → 지시서에 금지 명시 강화 후 재위임 |
| 4 | 검증 실패 | `<task>.verify.log` 핵심만 지시서에 반영 후 재위임 |
| 124 | 타임아웃 | 태스크 분할 또는 `WORKER_TIMEOUT` 상향 |
| 127 | `opencode` 없음 | 환경 점검 |

### `worker.sh` 주요 환경변수 (폴백)

- `WORKER_TIMEOUT` (기본 240초): 소요 시간이 타임아웃의 **75% 이상**이면 경고가 출력된다. 경고가 나오면 다음 태스크는 **파일 단위/함수 그룹 단위로 분할**한다.
- `WORKER_VERIFY_CMD` (기본 `npm test && npm run typecheck`), `WORKER_PROTECTED` (보호 pathspec 목록 교체), `WORKER_MODEL`, `WORKER_START_STAGGER` (병렬 워커 기동 시차, 기본 2초).

## 서브에이전트 지시서 필수 항목 (`implementer-core`·`implementer` 프롬프트 · 폴백 워커 지시서 공통)

서브에이전트는 저장소 맥락을 거의 모른다. 필요한 타입 정의와 스펙 요약을 프롬프트 안에 직접 적는다.

1. 생성·수정할 **정확한 파일 경로**
2. 지켜야 할 **인터페이스/시그니처** (`types.ts`·`types/`의 어떤 타입을 쓰는지) 및 관련 `docs/ARCHITECTURE.md` 규약(`ARCH-xx`)
3. **관련 명세:** 관련 `docs/spec/<domain>.md`의 **규칙 ID와 본문 발췌**를 첨부한다 (워커는 `docs/`를 읽지 않는다고 가정하고 지시서에 직접 붙인다). `⚠ 미결`(`OPEN_QUESTIONS`) 규칙은 구현 대상에 넣지 않는다.
4. **수정 금지 파일**: "테스트 파일(`*.test.ts`, `testHelpers.ts`), `types.ts`·`types/`, `src/data/`, `docs/`, 설정 파일은 절대 수정하지 말 것" (가드가 있어도 항상 명시)
5. **검증 명령**: `npm test && npm run typecheck` (병렬 시 `npx vitest run <도메인 test>`)
6. **git 상태 변경 명령(`commit`·`checkout`·`reset`·`add`·`stash` 등) 금지** 재명시
7. **아래 문장을 그대로 포함한다:**
   > If a test looks inconsistent with the spec in this task or in `types.ts`, do NOT add rules, special cases, or conditions to make it pass. Stop and report which test and why in your final message.
   > 테스트가 스펙과 모순돼 보이면 테스트를 통과시키기 위한 규칙·예외·조건을 추가하지 말고, 멈추고 어떤 테스트가 왜 모순인지 최종 메시지로 보고할 것.

재위임할 때는 전체 로그가 아니라 **실패한 테스트 이름 + 기대값/실제값**만 붙인다.
