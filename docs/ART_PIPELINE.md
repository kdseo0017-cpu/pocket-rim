# Pocket Rim — 아트 파이프라인 & 비주얼 기준 (`ART_PIPELINE.md`)

> **문서 지위:** 인게임 비주얼 형식, 최소 아트 규칙, 4자 역할 분담, 시안 제작·이식·검수 절차의 단일 기준 문서이다.
> - **수정 권한:** 디렉터 승인 하에 아키텍트(Antigravity)가 갱신한다.
> - **워커 보호:** [`scripts/worker.sh`](../scripts/worker.sh)의 `docs/**` 보호 잠금 대상이므로 OpenCode 워커는 이 문서를 수정할 수 없다.
> - **중복 수치 금지 ([`ARCHITECTURE.md`](ARCHITECTURE.md) §1):** 줌 프리셋·LOD 전환 기준 등 런타임 수치는 이 문서에 복제하지 않고 [`src/data/viewConfig.ts`](../src/data/viewConfig.ts) (`VIEW_CONFIG.lod.simpleBelowZoom` 등)와 [`src/render/visuals/palette.ts`](../src/render/visuals/palette.ts)를 유일 기준으로 참조한다.

---

## 1. 하이브리드 에셋 형식

모바일 PWA 용량과 60fps 성능, 상태 연출 유연성, 화면 감성을 함께 잡기 위해 용도별로 형식을 분리한다.

| 대상 | 형식 | 코드 위치 / 자산 위치 | 비고 |
|---|---|---|---|
| **인게임 맵·설비·유닛·오브젝트** | **Canvas 2D 코드 벡터** (`CanvasRenderingContext2D` 도형·경로 그리기) | `src/render/visuals/` | 매 프레임 SVG 문자열 파싱 금지. 모든 좌표는 `Projection` 경유(`ARCH-16`). |
| **필드 HUD·허브·시트 아이콘** | **24×24 단색 SVG path 카탈로그** | `src/ui/icons.ts` | `Icon.tsx` 단일 진입점. `ARCH-15`·`ARCH-17` 준수. |
| **타이틀·연대기 카드·Style Frame** | **AI 생성 래스터 (WebP 필수)** | `public/art/` (베타 전 도입) | 원본 PNG는 별도 보관 가능, 앱 배포본은 WebP만 포함. |
| **정착민 초상화** | **결정 보류 (4주차 베타 전 확정)** | 미정 | `W2-6` 무작위 리롤 + 상단 로스터 소형 프레임(`32~38px`, `UX-03`) 특성상 **고정 초상화 풀(WebP)** vs **코드 벡터 아바타**를 베타 전 비교 후 확정. |

### PWA 래스터 용량 가드
- 래스터 이미지는 **WebP** 변환을 필수로 하며, 단일 일러스트는 **250KB 이하**, PWA 오프라인 프리캐시(`vite-plugin-pwa`)에 들어가는 전체 래스터 자산 합계는 **3MB 이내**를 목표 예산으로 둔다.

---

## 2. 4자 역할 분담 (`ARCHITECTURE.md` §6 · `CLAUDE.md` 정합)

| 주체 | 아트 파이프라인 책임 | 금지 / 주의 |
|---|---|---|
| **디렉터 (사용자)** | Style Frame 승인, 시안 갤러리에서 최종안 채택, 모바일 실기 시인성·손맛 판정 | — |
| **Antigravity / Gemini** | 최소 아트 규칙·아트 바이블 수치화, Style Frame·타이틀·연대기 일러스트 생성, 실기 스크린샷 시각 검수 | `src/` 코어 직접 구현 금지 |
| **Claude Code (Opus)** | `src/render/types.ts` 계약(`FacilityLook`·`rotation` 등), `palette.ts` 색상 토큰, 렌더/LOD 테스트 작성, 60fps·`ARCH-15~17` 최종 검수 | [`CLAUDE.md`](../CLAUDE.md)에 따라 **시안 코드 이식 본문을 직접 작성하지 않고 워커에 위임** |
| **OpenCode 워커 (Muse Spark · DeepSeek)** | 에셋별 로컬 HTML 시안 비교 갤러리 제작 + **채택된 시안의 `src/render/visuals/` 코드 이식** | `docs/**`·`types.ts`·`*.test.ts` 보호 파일 수정 금지 |

---

## 3. 최소 아트 규칙 v0.1 (2.5주차 파일럿 선행 고정)

> **목적:** `PR-2.5B`에서 설비 12종을 먼저 만든 뒤 3주차 말에 전부 다시 그리는 이중 작업을 막기 위해, 파일럿 착수 전 아래 4가지 최소 시각 규약을 고정한다.

1. **배경-전경 명도 대비:**
   - 지형·바닥(`PALETTE.soil`, `rockFloor`, `floorTile`)은 저채도·중명도를 유지한다.
   - 설비 본체는 어두운 외곽선(`facilityBorder` 계열)과 상단 하이라이트 면을 두어 땅 위에서 즉시 떠 보이게 한다.
2. **상대 비율 기하학 (고정 px 금지):**
   - 모든 선 굵기·모서리 반경·부품 간격은 타일 크기 `s = env.projection.lengthToScreen(1)` 또는 다중 타일 `basis = Math.min(width, height)`의 비율로 계산한다. (전략 줌 최소 선 굵기 1px · 유닛 최소 반지름 `VIEW_CONFIG.lod.unitMinRadiusPx`만 예외)
3. **단일 광원·그림자 방향:**
   - **좌상단 광원 → 우하단 그림자**(`PALETTE.shadow`)로 통일한다. (기존 `structures.ts` `drawWall`·`drawBuildingShadow` 방향 계승)
4. **상태 연출 4색 신호 (문자 0글자, `ARCH-15`):**
   - 설비 위에는 글자·숫자를 그리지 않고 형태와 색상/점멸만으로 상태를 읽히게 한다. 모든 색은 `src/render/visuals/palette.ts` 토큰만 사용한다.
     - **정상 가동:** 설비 고유 포인트 색 또는 따뜻한 발광(화구·전구·동작 표시등)
     - **꺼짐 / 미연결 / 대기:** 채도·명도 하향(어두운 톤, 표시등 소등)
     - **과출력 / 경고:** 주황 포인트 강조(주기적 맥동은 `env.timeMs` 기반)
     - **고장:** 적색 경고 표식(스파크·어긋난 파편·적색 램프)

---

## 4. 시안 제작 → 채택 → 코드 이식 절차

### 단계 1. 렌더 계약 선행 확장 (Claude 1B)
- 설비의 방향(`rotation`)과 가동 상태(전원 ON/OFF·전력 공급·차단·고장·과출력·연료/배터리 비율·작업 중 여부)를 그리기 함수가 받을 수 있도록 [`src/render/types.ts`](../src/render/types.ts)의 `VisualRegistry.facility` 시그니처에 `rotation`과 읽기 전용 스냅샷(`FacilityLook`)을 추가한다.
- 전략 줌(`src/render/visuals/simple.ts`)에서도 설비 카테고리별(전력·생활/온도·생산) 색 구분이 가능하도록 계약을 맞추고 `renderer.test.ts`·`lod.test.ts`를 갱신한다.

### 단계 2. 시안 비교 갤러리 생성 (OpenCode 워커)
- **수량 기준:** 에셋 1종당 뚜렷하게 다른 **3~4개 시안**만 생성한다. (설비 12종 기준 36~48개 — 디렉터 비교 피로도 방지)
- **갤러리 구성:** 카테고리별(예: 전력 4종 / 생활·온도 6종 / 생산 2종) **자체 완결형 로컬 HTML 비교 페이지**로 묶어, 각 시안마다 아래 조건을 한 화면에서 미리 보게 한다:
  - 실제 게임 줌 배율(`VIEW_CONFIG.zoomPresets`의 전술·기지·전략 3단 크기)
  - 4가지 상태 미리보기(가동 · 꺼짐 · 과출력/경고 · 고장) + 회전(회전 가능 설비)
  - 실제 지형/실내 바닥 타일 배경 위 배치
- **저장소 오염·병렬 충돌 방지 (`scripts/worker.sh` 규약):**
  - 임시 시안 HTML은 **저장소 밖 임시 디렉터리(`$TMPDIR`) 또는 `.gitignore`된 로컬 스크래치 경로**에 생성하며, 절대 git에 커밋하지 않는다.
  - 시안 HTML만 생성하는 작업은 `WORKER_VERIFY_CMD=""`로 실행하고, 같은 저장소 워킹트리 안에서 다수 워커가 동시에 미추적(untracked) 파일을 쓰지 않도록 카테고리 순차 또는 별도 출력 경로로 격리한다.

### 단계 3. 디렉터 채택
- 디렉터가 로컬 HTML 갤러리에서 에셋별 최종 1안(필요 시 부분 수정 메모 포함)을 선정한다.

### 단계 4. 코드 이식 (OpenCode 워커) & 검수 (Claude + Antigravity)
- OpenCode 워커가 채택된 시안만 `src/render/visuals/`(예: `facilities.ts` + `simple.ts` 연동)에 이식한다.
- 완료 게이트:
  1. **아키텍처(`ARCH-15`~`17`):** `Projection` 외 직접 좌표 계산 0건, 캔버스 설비 위 텍스트 0건, 색상 하드코딩 0건(`palette.ts` 경유), `VIEW_CONFIG.lod.simpleBelowZoom` 미만에서 `VISUALS_SIMPLE` 단순 LOD 자동 전환.
  2. **성능:** 기준 모바일 뷰포트(`852×393`, `780×360`) 60fps 프레임 예산 유지 및 `npm test && npm run typecheck`·`viewport-audit` 통과.
  3. **시각 검수:** 실기/브라우저 스크린샷에서 설비 12종이 텍스트 없이 형태만으로 구분되는지 Antigravity와 디렉터가 확인.

---

## 5. 단계별 적용 로드맵

1. **2.5주차 `PR-2.5B` (첫 파일럿 — 설비 12종):**
   - 대상: [`BUILDING_KIND_IDS`](../src/sim/map/types/buildings.ts) 12종(`powerPanel`, `woodGenerator`, `solarPanel`, `battery`, `cooler`, `heater`, `vent`, `electricStove`, `researchBench`, `lamp`, `bed`, `table`).
   - 최소 아트 규칙 v0.1 적용 + `FacilityLook` 계약 확장 + 12종 고유 Canvas 2D 비주얼·상태 연출 + 전략 줌 카테고리 색 구분.
2. **3주차 말 ~ 4주차 베타 전 (Style Frame 일괄 통일):**
   - Gemini 생성 **공식 Style Frame(1장)**을 디렉터가 확정한다.
   - 기존 지형·자연 오브젝트·설비·정착민·적·방어 구조물·UI 아이콘의 색온도와 대비를 Style Frame 기준으로 정렬한다.
   - 타이틀 화면·연대기 카드 WebP 일러스트를 도입하고, 보류해 둔 **정착민 초상화 방식**을 최종 확정한다.
