# Pocket Rim — Claude Code 작업 규칙

## 최우선 규칙

- **언어 규칙:** 모든 진행 보고·최종 요약·코드 리뷰·PR 제목/설명은 반드시 **한국어**로 작성한다. 코드·식별자·에러 원문 인용만 예외로 원문을 유지한다.
- **머지 규칙:** 작업이 끝나면 **Draft PR**을 올린다. ① **로컬(컨테이너) `npm test && npm run typecheck` 통과**(GitHub Actions를 쓸 수 있으면 **CI 통과 포함**), ② **사용자 승인**이 확인되면 Claude가 직접 Ready for review로 전환한 뒤 `main`에 머지한다. 단, `docs/ARCHITECTURE.md` §6의 **독립검수 트랙 PR**(마일스톤 통합 PR · 코어 엔진/세이브 PR · 워커 직접개입 PR)은 ③ **PR 댓글의 `[Antigravity 독립 검수 PASS]` 기록(`REV-07`)**까지 확인한 뒤 머지한다(사용자가 명시적으로 생략을 지시한 경우는 예외로 기록).
  - Actions를 쓸 수 없는 경우(예: 비공개 저장소 월간 무료 시간 소진으로 러너 미배정)에는 CI 실패를 무시하고 로컬 검증 결과로 판단하되, 보고에 그 사실을 명시한다.
- **해석 명시 규칙:** 스펙에 없는 세부 해석을 내린 항목(계약·테스트에서 Claude가 정한 것)은 PR 본문에 목록으로 명시한다.

## 역할 분담 & 2단 워커 라우팅

- **Claude (Opus) = 오케스트레이터.** 아키텍처, 타입 계약(`types.ts`), 설정 데이터(`src/data/`), 핵심 테스트(`*.test.ts`), 최종 검수·복잡한 디버깅만 맡아 Claude Pro 할당량을 최대한 절약한다.
- **Claude는 `src/` 구현 코드(테스트·타입·데이터 제외)를 직접 작성하지 않는다.** 워커 100만 토큰으로 Claude 10만 토큰을 아낄 수 있으면(재작업 손해가 없는 선에서) **적극적으로 워커에 위임·병렬 실행**한다.
- **워커 2단 진입 규칙 (`WORKER_MODEL` — `kimi-k3.1-pro`는 자동 파이프라인 제외):**
  - **기본 진입 — DeepSeek (`opencode-go/deepseek-v4.1-flash`, 기본값):** 게임 코어 로직(`src/sim/**`), 신규 기능, 다중 파일 구현, 일반 버그 수정.
  - **선택 진입 — Muse Spark (`opencode-go/muse-spark-1.3-contributor`):** ① UI·레이아웃·CSS 배치 ② 파일 탐색·코드 요약·문서/스펙 정리 ③ 상위 모델이 파일·로직을 줄 단위로 확정한 단순 이행 작업.
- **에스컬레이션 (최대 2단계 후 상위 직행):**
  - DeepSeek이 테스트 우회/사고 루프로 2회 연속 실패 → 수정 범위를 좁혀 Muse에게 1회 교차 시도(단, 원인 불명 복잡한 런타임 디버깅은 Muse 생략 후 Claude 직접 해결).
  - Muse가 대충 구현하거나 버그를 못 잡음 → DeepSeek에게 1회 교차 시도 후 미해결 시 Claude 직접 개입.
- **실행 및 병렬 위임 절차:**
  1. `TASK="$(./scripts/worker.sh --new-task)"`로 고유 지시서 경로를 발급해 작성한다.
  2. `./scripts/worker.sh "$TASK"`를 실행한다 (`WORKER_MODEL=...`로 모델 전환). 로그는 지시서 옆 `<task>.log`, `<task>.verify.log`, `<task>.protected.diff`에 남는다.
  3. **서로 다른 폴더를 다루는 독립 태스크는 병렬 실행(`&` + `wait`)한다.** 단, 병렬 실행 시 서로의 미완성 테스트에 걸리지 않게 각 워커에 `WORKER_VERIFY_CMD="npx vitest run <해당 도메인 test>"`를 주고, `wait` 직후 Claude가 전체 `npm test && npm run typecheck`를 1회 실행한다.
  4. **종료코드 0 + 검수 규칙 통과**해야 완료다. 실패 시 실패 핵심만 지시서에 반영해 재위임한다.
- **단계 분할 `/clear` 규칙 (400k 자동 압축 기준 · 5시간 할당량 절감):** 세션은 컨텍스트 약 **400k 토큰**에서 자동 압축된다. 압축은 세부 결정·해석을 잃게 하므로 PR 규모에 맞춰 **압축 전에** 단계 경계 커밋을 남기고 `/clear`한다.
  - **일반 PR — 2단계:**
    - **1단계:** 명세(`docs/spec/`), 타입 계약(`types.ts`·`types/`), 설정(`src/data/`), 테스트(`*.test.ts`·`testHelpers.ts`)를 작성·커밋한 뒤 사용자에게 `/clear`를 안내한다.
    - **2단계:** 새 세션에서 같은 브랜치를 이어받아 워커 병렬 실행·검수·브라우저 감사(`viewport-audit`)·PR 생성을 완료한다.
  - **대형 PR — 3단계** (변경 예상 **12파일 이상** 또는 **신규 도메인 2개 이상**): `1A 명세 선행 커밋 → /clear → 1B 계약·설정·테스트 커밋 → /clear → 2단계`.
    - **1A:** `docs/spec/` 명세·`OPEN_QUESTIONS` 정리만 커밋한다.
    - **1B:** 1A 명세를 근거로 타입 계약·설정·테스트를 커밋한다. typecheck 0건 유지를 위한 **최소 컴파일 스텁**(동작을 바꾸지 않는 기본값·`return null` 분기 등)은 허용하되, **커밋 메시지에 스텁 파일과 이유를 명시**한다.
    - **2단계:** 일반 PR의 2단계와 같다.
  - **압축 발생 시 게이트:** 어느 단계에서든 세션 자동 압축이 1회라도 일어나면, 그 단계 결과를 다음 단계로 넘기기 전에 **Antigravity 선행 검수**(압축으로 빠지거나 왜곡된 결정이 없는지)를 받는다. 압축 횟수는 PR 본문에 기록한다.
  - **`/autocompact 1m` 예외:** 사용자가 `/autocompact 1m`(1M 컨텍스트)으로 세션을 연 경우에만 단계 분할을 줄이거나 생략할 수 있다. 이때도 컨텍스트가 400k를 넘기 전에 단계 경계 커밋을 남긴다.

## 실패의 정의와 직접 개입 규칙

다음은 모두 **워커 실패 1회**로 센다.

| 실패 유형 | 판정 근거 |
|---|---|
| 타임아웃 | `worker.sh` exit 124 |
| 워커 자체 오류 | `worker.sh` exit 1, 127 등 |
| 보호 파일 가드 위반 | `worker.sh` exit 3 (보호 파일은 자동 복원됨) |
| 검증 실패 (테스트/타입) | `worker.sh` exit 4 |
| **검수에서 잡힌 스펙 위반** | exit 0이지만 Claude 검수에서 스펙 외 로직·하드코딩 수치·계약 위반 발견 |

- **같은 원인으로 2회 연속 실패**했을 때만 Claude가 직접 최소 수정한다.
  - "같은 원인" = 같은 테스트/같은 스펙 항목/같은 가드 위반 파일.
  - 원인이 바뀌면 카운트는 1부터 다시 센다.
- 직접 개입한 경우 개입 사실, 실패 2회의 원인, 수정 범위를 커밋 메시지와 보고에 남긴다.
- **단, 원인이 Claude 쪽(잘못된 테스트·계약·지시서)이면 워커 실패로 세지 않는다.** Claude가 테스트/계약을 고친 뒤 재위임한다.

## 검수 규칙 (exit 0 이후 반드시 수행)

`worker.sh`가 통과해도 테스트 통과만으로 완료 처리하지 않는다. 워커가 출력한 `diff --stat`의 파일을 직접 읽고 확인한다.

- [ ] **스펙에 없는 분기/조건/예외 규칙이 추가되지 않았는가.** (워커는 잘못된 테스트를 맞추기 위해 규칙을 지어낼 수 있다)
- [ ] 숫자 리터럴이 밸런스 수치가 아닌가 (`0`, `1`, 클램프 경계 외 수치는 `src/data/`에서 와야 함).
- [ ] 입력 mutate, 비결정 요소(`Math.random`, `Date.now`), 전역 상태가 없는가.
- [ ] `types.ts`의 계약 시그니처를 그대로 따르는가.
- 의심스러운 로직을 발견하면: 먼저 **테스트가 스펙과 맞는지** 확인 → 테스트가 틀렸으면 Claude가 테스트를 고치고 **회귀 assertion**을 추가 → 재위임.

## 아키텍처 원칙

- **기술 표준 기준서:** 모든 계층 경계·도메인별 업계 표준 패턴(`ARCH-01`~`ARCH-18`)·금지 안티패턴·2트랙 검수 게이트(`REV-01`~`REV-08`)는 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)를 따른다.
- **밸런스 벤치:** 3주차 이후 전투·밸런스 PR은 [`docs/BALANCE_BENCH.md`](docs/BALANCE_BENCH.md)(2층 분리·3~4축 스윕·측정 훅·Taste 카드)를 따르고 PR 본문에 "벤치 영향" 절을 둔다.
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
- 워커 지시서에 관련 UX 규칙 ID(`UX-xx`)와 본문 발췌를 직접 첨부한다.

## 디렉터리

```
.claudeignore        거대 세이브 픽스처(src/sim/world/fixtures/*.json)·dist/·*.map 탐색 제외
docs/ARCHITECTURE.md 기술 아키텍처·업계 표준 패턴·독립 검수 기준 (보호)
docs/UX_V1.md        UX v1 확정 IA(§A)·주차별 반영 계획 상태표(§B)
docs/spec/           도메인별 구현 명세 SSOT (보호)
docs/spec/archive/   완료 OQ 상세 기록 아카이브(OPEN_QUESTIONS_RESOLVED.md, 보호)
src/data/            밸런스/설정 데이터 (Claude 작성, 보호)
src/sim/<domain>/    types.ts·types/ (Claude, 보호), *.test.ts·testHelpers.ts (Claude, 보호), 구현 (워커)
src/app/hooks/       App.tsx 상태·핸들러 커스텀 훅(세션·선택·세이브 슬롯)
scripts/worker.sh    DeepSeek 워커 실행기 (보호)
.github/workflows/   CI (보호)
```

## 명령

```bash
npm test            # vitest run
npm run typecheck   # tsc --noEmit (strict)
TASK="$(./scripts/worker.sh --new-task)"   # 고유 지시서 경로 발급
./scripts/worker.sh "$TASK"
```

### `worker.sh` 종료코드

| 코드 | 의미 | 다음 행동 |
|---|---|---|
| 0 | 워커 OK + 가드 OK + 검증 통과 | 검수 규칙 수행 |
| 2 | 사용법 오류 (지시서 없음/빈 파일) | 지시서 확인 |
| 3 | 보호 파일 가드 위반 (자동 복원됨) | `<task>.protected.diff` 확인 → 지시서에 금지 명시 강화 후 재위임 |
| 4 | 검증 실패 | `<task>.verify.log` 핵심만 지시서에 반영 후 재위임 |
| 124 | 타임아웃 | 태스크 분할 또는 `WORKER_TIMEOUT` 상향 |
| 127 | `opencode` 없음 | 환경 점검 |

### 주요 환경변수

- `WORKER_TIMEOUT` (기본 240초): 소요 시간이 타임아웃의 **75% 이상**이면 경고가 출력된다. 경고가 나오면 다음 태스크는 **파일 단위/함수 그룹 단위로 분할**한다.
- `WORKER_VERIFY_CMD` (기본 `npm test && npm run typecheck`), `WORKER_PROTECTED` (보호 pathspec 목록 교체), `WORKER_MODEL`, `WORKER_START_STAGGER` (병렬 워커 기동 시차, 기본 2초).

## 워커 지시서 필수 항목

워커는 저장소 맥락을 거의 모른다. 필요한 타입 정의와 스펙 요약을 지시서 안에 직접 적는다.

1. 생성·수정할 **정확한 파일 경로**
2. 지켜야 할 **인터페이스/시그니처** (`types.ts`·`types/`의 어떤 타입을 쓰는지) 및 관련 `docs/ARCHITECTURE.md` 규약(`ARCH-xx`)
3. **관련 명세:** 관련 `docs/spec/<domain>.md`의 **규칙 ID와 본문 발췌**를 첨부한다 (워커는 `docs/`를 읽지 않는다고 가정하고 지시서에 직접 붙인다). `⚠ 미결`(`OPEN_QUESTIONS`) 규칙은 구현 대상에 넣지 않는다.
4. **수정 금지 파일**: "테스트 파일(`*.test.ts`, `testHelpers.ts`), `types.ts`·`types/`, `src/data/`, `docs/`, 설정 파일은 절대 수정하지 말 것" (가드가 있어도 항상 명시)
5. **검증 명령**: `npm test && npm run typecheck`
6. **아래 문장을 그대로 포함한다:**
   > If a test looks inconsistent with the spec in this task or in `types.ts`, do NOT add rules, special cases, or conditions to make it pass. Stop and report which test and why in your final message.
   > 테스트가 스펙과 모순돼 보이면 테스트를 통과시키기 위한 규칙·예외·조건을 추가하지 말고, 멈추고 어떤 테스트가 왜 모순인지 최종 메시지로 보고할 것.

재위임할 때는 전체 로그가 아니라 **실패한 테스트 이름 + 기대값/실제값**만 붙인다.
