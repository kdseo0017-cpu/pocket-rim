# Pocket Rim — Claude Code 작업 규칙

## 역할 분담

- **Claude (Opus) = 오케스트레이터.** 아키텍처, 타입 계약(`types.ts`), 설정 데이터(`src/data/`), 테스트(`*.test.ts`) 작성과 검수를 맡는다.
- **Claude는 `src/` 구현 코드(테스트·타입·데이터 제외)를 직접 작성하지 않는다.**
- **구현은 DeepSeek 워커에게 위임한다.**
  1. `/tmp/worker_task.md`에 다음을 구체적으로 적는다.
     - 생성·수정할 **정확한 파일 경로**
     - 지켜야 할 **인터페이스/시그니처** (`types.ts`의 어떤 타입을 쓰는지)
     - **수정 금지 파일** (테스트, 타입, 설정 데이터)
     - **검증 명령** (`npm test && npm run typecheck`)
  2. `./scripts/worker.sh /tmp/worker_task.md`를 실행한다.
  3. `npm test && npm run typecheck`로 직접 검증한다. 실패하면 실패 출력의 핵심만 지시서에 반영해 다시 위임한다.
- **직접 개입 규칙:** 워커가 **같은 원인으로 2회 연속 실패**했을 때만 Claude가 직접 최소 수정한다. 개입 사실과 이유는 커밋 메시지/보고에 남긴다.

## 아키텍처 원칙

- **Headless 우선:** 모든 시뮬레이션 로직(`src/sim/**`)은 UI·렌더링·DOM·타이머·전역 상태와 분리된 **순수 함수 모듈**로 유지한다.
  - 입력 상태를 변경(mutate)하지 않고 새 상태를 반환한다.
  - `Math.random`, `Date.now` 등 비결정 요소를 직접 호출하지 않는다 (필요하면 인자로 주입).
- **최소 계약:** 거대한 통합 엔티티(예: Pawn 전체 타입)를 미리 만들지 않는다. 각 도메인은 계산에 필요한 최소 상태만 받는다.
- **밸런스 수치 분리:** 숫자 상수(HP, 가중치, 임계값, 배율, 시간)는 하드코딩하지 않고 `src/data/*Config.ts`에 둔다. 로직은 config 객체를 인자로 받는다.
- **도메인 분리:** 건강(`sim/health`)에 무드·정신붕괴 로직을 섞지 않는다.

## 디렉터리

```
src/data/          밸런스/설정 데이터 (Claude 작성)
src/sim/<domain>/  types.ts (Claude), *.test.ts (Claude), 구현 (워커)
scripts/worker.sh  DeepSeek 워커 실행기
```

## 명령

```bash
npm test            # vitest run
npm run typecheck   # tsc --noEmit (strict)
./scripts/worker.sh /tmp/worker_task.md
```

## 워커 지시서 작성 팁

- 워커는 저장소 맥락을 거의 모른다. 필요한 타입 정의와 스펙 요약을 지시서 안에 직접 적는다.
- "테스트 파일과 types.ts, src/data/는 절대 수정하지 말 것"을 항상 명시한다.
- 재위임할 때는 전체 로그가 아니라 **실패한 테스트 이름 + 기대값/실제값**만 붙인다.
