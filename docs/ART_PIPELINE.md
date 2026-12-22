# Pocket Rim — 아트 파이프라인 & 비주얼 기준 (`ART_PIPELINE.md` v5.0)

> **문서 지위:** 안 4-A(60° Blender 베이크 아틀라스 + 경량 WebGL2 렌더러) 전환에 따른 인게임·아웃게임 에셋 형식, 래스터 허용 규칙, 에셋 방식 판정 기준, 용량·VRAM 가드, 역할 분담, 2D 동결 원칙, Wave W0~W4 및 Gate A·B 전환 조건의 단일 기준 문서이다.
> - **권한 및 지휘:** 그래픽 기술 지휘는 **Claude (Opus)**가 맡으며, 본 문서는 디렉터 승인 하에 **Antigravity**가 동기화한다.
> - **보호 잠금:** [`scripts/guard-check.sh`](../scripts/guard-check.sh)(비상 폴백 [`scripts/worker.sh`](../scripts/worker.sh))의 `docs/**` 보호 잠금 대상이므로 네이티브 `implementer` 서브에이전트와 비상 폴백 워커는 이 문서를 수정할 수 없다.
> - **런타임 수치 복제 금지 ([`ARCHITECTURE.md`](ARCHITECTURE.md) §1):** 줌 프리셋·LOD 전환 기준·DPR/FPS·태양 각도·툰 밴드·외곽선 폭·팔레트 색상·아틀라스 해상도/압축 파라미터 등 모든 런타임·사진관 수치는 본 문서에 복제하지 않고 아래 코드 config를 유일 기준으로 참조한다.
>   - 뷰·줌·LOD·2D 아트 임계값: [`src/data/viewConfig.ts`](../src/data/viewConfig.ts) (`VIEW_CONFIG`)
>   - WebGL2 렌더러·조명·지형·폴백 설정: [`src/data/glRendererConfig.ts`](../src/data/glRendererConfig.ts) (`GL_RENDERER_CONFIG`)
>   - 인게임·GL 색상 토큰: [`src/render/visuals/palette.ts`](../src/render/visuals/palette.ts) (`PALETTE`, `GL_PALETTE`)
>   - 60° 사진관·현상·팔레트·패킹 설정: [`tools/art/studio/config.py`](../tools/art/studio/config.py), [`tools/art/studio/palette.py`](../tools/art/studio/palette.py), [`tools/art/pack.py`](../tools/art/pack.py), [`tools/art/README.md`](../tools/art/README.md)
> - **외부 아트 SSOT (Google Drive 3계층):** 아웃게임 Style DNA v1.0 갤러리(`아트·디자인 결과물 아카이브`) · 전 에셋 규격/팔레트/결정 로그(`아트 마스터 DB`) · 원본/배포 파일(`pocket-rim-assets`).

---

## 1. 에셋 형식 기준 & 래스터·용량 정책 (v5.0 확정)

모바일 PWA 용량과 프레임 예산, 상태 연출 유연성, 화면 일관성을 동시에 확보하기 위해 인게임과 아웃게임의 제작·렌더링 형식을 용도별로 분리한다.

### 1-1. 형식표

| 구분 | 대상 | 형식 | 코드 / 자산 위치 | 비고 |
|---|---|---|---|---|
| **인게임 ①** | **환경 · 건물 · 소품** | **60° Blender 베이크 아틀라스** (직교 오블리크 베이크 + 공통 현상 WebP 아틀라스) | [`tools/art/`](../tools/art/), `public/art/atlas60/`, [`src/render/gl/atlas/manifest60.ts`](../src/render/gl/atlas/manifest60.ts) | PR #41에서 60° 단일 파이프라인 확정([`studio/config.py`](../tools/art/studio/config.py) `ANGLES`). `env` 페이지 그룹으로 분리. 모든 좌표는 `Projection` 경유(`ARCH-16`). |
| **인게임 ②** | **지형 · 조명 · 날씨 · 연속 상태** | **GL 셰이더** (WebGL2 절차적 지형/암반·라이트맵·블룸·앰비언트·연속 효과) | [`src/render/gl/shaders.ts`](../src/render/gl/shaders.ts), [`src/render/gl/glWorld.ts`](../src/render/gl/glWorld.ts), [`src/data/glRendererConfig.ts`](../src/data/glRendererConfig.ts) | 변형 베이크 대신 셰이더 파라미터로 연속 변화 표현. **2026-12-13 디렉터 결정(가속 W2 시험)으로 기본값 `gl`**, 탈출구 `?renderer=2d`([`src/app/rendererMode.ts`](../src/app/rendererMode.ts)) — §5-2. |
| **인게임 ③** | **캐릭터** (정착민 · 약탈단 · 동물) | **길 B 채택 (2026-12-13 디렉터)** — Gemini 설정 그림 → Tripo 3D → 사진관 촬영 + 피규어 현상 | `public/art/atlas60/` (`unit` 그룹), [`src/render/gl/atlas/manifest60.ts`](../src/render/gl/atlas/manifest60.ts) (`roster` · `anim`), [`tools/art/otter_w2.py`](../tools/art/otter_w2.py) | 정착민 = 길 B 수달(PR #48 게임 규격 22장, 스카프 색 = 정착민 구분 · 헬멧 = 진영). 약탈단 4종은 옛 `bpy` 그림을 W2 시험에서 그대로 쓴다. `env`와 아틀라스 페이지가 물리적으로 분리돼 있어 교체 시 런타임 코드 무변경. |
| **인게임 ④** | **UI 오버레이 · 임시 폴백 · WebGL2 미지원 안전망** | **Canvas 2D** | [`src/render/gl/overlayRegistry.ts`](../src/render/gl/overlayRegistry.ts), [`src/render/renderer.ts`](../src/render/renderer.ts), [`src/render/visuals/`](../src/render/visuals/) | UI 오버레이(렌즈·구역·선택·지정·청사진)는 영구 유지. 미베이크 에셋 임시 폴백은 Gate B에서 삭제하되, 평면 블록 수준 전략 줌 2D([`simple.ts`](../src/render/visuals/simple.ts))는 WebGL2 미지원 안전망으로 동결 보존. |
| **UI 아이콘** | **필드 HUD · 허브 · 시트 · 시작 화면 아이콘** | **24×24 단색 SVG path 카탈로그** | [`src/ui/icons.ts`](../src/ui/icons.ts), [`src/ui/Icon.tsx`](../src/ui/Icon.tsx) | `Icon.tsx` 단일 진입점. 매 프레임 SVG 파싱 금지. `ARCH-15` · `ARCH-17` 준수. |
| **아웃게임** | **배경 · 타이틀 · 연대기 카드** | **Style DNA v1.0 매트 3D 래스터 (WebP 필수)** | `public/assets/` | `A-03` `[해치 개방]` 리롤 배경(`public/assets/a03-reroll-bg.webp`, PR #28 반영 완료). 워터마크 제거 배포용 WebP만 저장소 포함. |
| **앱 아이콘** | **PWA 앱 아이콘 (`A-02`)** | **Style DNA v1.0 매트 3D 경량 PNG (`-opt`)** | `public/icons/` | `icon-192.png` · `icon-512.png`(`any`) · `icon-maskable-512.png`(`maskable`) 3종(PR #28 반영 완료). |
| **초상화** | **정착민 초상화 (`D-02`)** | **아웃게임 Gemini 이미지 / SVG (4주차 베타 전 확정 대기)** | 미정 | 현재 로스터는 `colonist` SVG 사용. 아웃게임·UI 영역이므로 §2 판정표 5번 경로를 따른다. |

### 1-2. v1.3 "PNG 스티커 폐기" 조항 재정의

- 구 v1.3의 *"90도 코드 바닥 위 3D PNG 스티커 폐기"* 조항은 **전면 래스터 금지에서 조건부 허용으로 재정의**한다.
- **공통 현상 규칙 4축을 통과한 래스터만 인게임에 허용**한다.
  1. **빛 방향:** 사진관 단일 태양 방향([`tools/art/studio/config.py`](../tools/art/studio/config.py) `SUN_*`, [`src/data/glRendererConfig.ts`](../src/data/glRendererConfig.ts) `sun`)과 일치해야 한다. 캐릭터(인게임 ③)는 **길 B 채택**(2026-12-13 디렉터): 사진관 피규어 현상([`studio/config.py`](../tools/art/studio/config.py) `FIGURE_DEVELOP` · `LIGHT_SCENES['noon']`)의 빛 규칙을 따른다.
  2. **색온도:** 차가운 그림자 / 따뜻한 광원 배율 및 소프트 2단 셀 셰이딩([`tools/art/studio/develop.py`](../tools/art/studio/develop.py), [`studio/config.py`](../tools/art/studio/config.py) `DEVELOP`, [`glRendererConfig.ts`](../src/data/glRendererConfig.ts) `toon`)을 통과해야 한다.
  3. **팔레트:** 마스터 팔레트 토큰([`tools/art/studio/palette.py`](../tools/art/studio/palette.py), [`src/render/visuals/palette.ts`](../src/render/visuals/palette.ts) `PALETTE` · `GL_PALETTE`)로 양자화·정합돼야 한다.
  4. **외곽선:** 이중 외곽선 정책(환경 조각 = 베이크 실루엣 외곽선, 유닛 = 표시 시점 고정 CSS 폭 외곽선; 파라미터는 [`studio/config.py`](../tools/art/studio/config.py) 참조)을 준수해야 한다.
- 위 4축 현상을 거치지 않은 임의의 외부 이미지·비현상 스티커 PNG의 인게임 직접 투입은 기존과 동일하게 금지한다.

### 1-3. 용량 가드 (아웃게임 / 인게임 분리)

- **아웃게임 래스터 (기존 기준 유지):**
  - 배경·카드 일러스트는 **WebP**, 앱 아이콘은 경량 **PNG**를 사용한다.
  - **단일 파일 250 KB 이하**, PWA 오프라인 프리캐시([`vite.config.ts`](../vite.config.ts) `vite-plugin-pwa`) 내 아웃게임 래스터 자산 합계 **3 MB 이내**를 유지한다.
- **인게임 아틀라스 (`public/art/atlas60/`):**
  - **디스크/전송 상한:** **페이지당 2 MiB 이하** — [`tools/art/pack.py`](../tools/art/pack.py) `LIMIT` 하드 가드로 강제하며 초과 시 패킹이 `exit 1`로 실패한다. (레이어별 해상도·WebP 품질·Edge Extrusion·정렬·그룹 분리 규약은 [`tools/art/pack.py`](../tools/art/pack.py) 및 [`tools/art/README.md`](../tools/art/README.md) 참조.)
  - **GPU 텍스처 메모리 예산:** **128 MiB 이하** (**Gate A 통과 조건** — 아틀라스 텍스처 배열 + 임시 폴백 캐시 + 섀도우/라이트맵 버퍼 합산, iOS Safari 실기기 기준).

---

## 2. 에셋 방식 판정 5질문 표 (자문 §2-1)

신규·개편 에셋의 제작 방식은 아래 표를 **위에서부터 순서대로 물어 처음 "예"가 나온 방식**으로 결정한다.

| 순서 | 질문 | "예"일 때 방식 | 해당 예시 |
|---|---|---|---|
| **1** | 여러 타일에 걸쳐 이어지거나 지형 높이에 붙어 있는가? | **GL 셰이더** | 바닥, 바위, 현무암 절벽 층리, 철광맥, 구역 |
| **2** | 시간·날씨·상태에 따라 값이 연속으로 변하는가? | **GL 셰이더** *(변형 베이크 금지)* | 낮·밤, 서리·젖음, 충전량, 전원 발광, 피격 표시, 나무 흔들림 |
| **3** | 격자 위에 부피가 있어 그림자를 드리우거나 이웃 타일과 이어지는가? | **Blender 베이크** | 건물 18종 이상, 문, 나무·덤불, 작물 단계, 폐허, 바닥 아이템 |
| **4** | 얼굴·귀여움이 품질을 좌우하는 생물인가? | **캐릭터 파이프라인** *(길 B 채택, 2026-12-13 디렉터)* | 정착민, 약탈단, 동물 |
| **5** | 게임 월드 밖인가? | **Gemini 이미지 / SVG** | 초상화, 연대기 카드, 아웃게임 배경·아이콘 |

> **운용 부기:**
> - **Gemini 이미지는 환경 아틀라스에 직접 넣지 않고 컨셉 참고용으로만 사용**한다(환경 조형·베이크는 Claude가 `bpy`로 수행).
> - 나무는 유기물이지만 잎 덩어리는 툰 셰이딩에서 `bpy`가 강하다(**`bpy`가 약한 것은 "얼굴이 있는 것"뿐**).

---

## 3. 역할 분담 & 작업 파이프라인 (`ARCHITECTURE.md` §6 · `CLAUDE.md` 정합)

| 주체 | 아트 파이프라인 책임 | 금지 / 주의 |
|---|---|---|
| **디렉터 (사용자)** | Style DNA v1.0 및 비주얼 방향 승인, 캐릭터 파이프라인 최종 채택(W1′ 비교 실험), 모바일 실기(iPhone 15 Plus) 시인성·손맛 판정, Gate A·B 최종 승인 | — |
| **Claude Code (메인 Opus) — 그래픽 기술 지휘** | 비주얼 업그레이드 트랙 기술 지휘(설계·파이프라인·구현 로드맵), `tools/art/` 60° Blender `bpy` 조형·베이크·현상·패킹, `src/render/gl/` WebGL2 렌더러·셰이더·계약(`types.ts`)·설정(`glRendererConfig.ts`·`viewConfig.ts`)·`palette.ts`·테스트 구현, `scripts/guard-check.sh` 실행 | 그림 판단(색·빛 세기·연출)과 복잡한 UI 작업은 메인 Opus 전담(기본 `high`, **`implementer` 서브에이전트 및 비상 폴백 워커에 위임 금지**). 계약이 고정된 렌더링 파이프라인 코드는 `implementer-core`에 맡길 수 있다 |
| **Antigravity — 독립 검수 · Gemini 시트 · 본 문서 동기화** | `docs/ART_PIPELINE.md` 동기화, Google Drive 아카이브·마스터 DB 정합성 관리, Wave별 Gemini 참고 시트·아웃게임 에셋·캐릭터 비교 시안(W1′ 병행) 제작, 독립 검수(`REV-01`~`REV-08` · `REV-07` GitHub 공식 기록), 컨택트시트·실기 스크린샷 시각 검수 | `src/` 코어 직접 구현 금지 |
| **네이티브 서브에이전트 (`explorer` · `implementer`)** | `explorer`(`sonnet`): 코드 위치 색인 전용 / `implementer`(`sonnet`): 1단계 계약·설정·RED 테스트가 고정된 순수 도메인 본문 구현 전용 | **그래픽·비주얼 작업 투입 금지.** [`scripts/guard-check.sh`](../scripts/guard-check.sh) 보호 파일(`docs/**`·`types.ts`·`src/data/**`·`*.test.ts` 등) 수정 및 git 상태 변경 금지 |
| **OpenCode 워커 (`scripts/worker.sh`)** | **비상 폴백 (Standby)** — 네이티브 서브에이전트를 쓸 수 없을 때만 사용자 승인 후 사용 | 기본 경로 제외. 그래픽·비주얼 위임 금지, `docs/**` 보호 잠금 |

### Wave 일괄 제작·검수 원칙
1. **Wave당 1사이클 일괄 검수:** **Gemini 참고 시트 1장 → `bpy` 조형·베이크 1회(`bake.py`) → 패킹 1회(`pack.py`) → 컨택트시트 1장(`contact_sheet.py`) 일괄 검수**를 원칙으로 삼아 단건 왕복을 줄인다.
2. **생성물·위생 규약:** `public/art/atlas60/*.webp`와 생성 매니페스트 [`src/render/gl/atlas/manifest60.ts`](../src/render/gl/atlas/manifest60.ts)(직접 수정 금지)만 커밋하며, 로컬 `tools/art/preview/` · `tools/art/build/`는 git에 커밋하지 않는다([`tools/art/README.md`](../tools/art/README.md)).
3. **완료 게이트:**
   - **정적·아키텍처 가드:** [`src/arch.test.ts`](../src/arch.test.ts) 통과(`Projection` 외 직접 좌표 계산 0건 `ARCH-16`, 캔버스 설비·유닛 위 `fillText` 0건 `ARCH-15`, 팔레트 외 색상 하드코딩 0건, 한글 리터럴 격리 `ARCH-17`).
   - **빌드·테스트·용량:** `npm run typecheck && npm test && npm run build` 전부 GREEN, `pack.py` 2 MiB 페이지 가드 통과, [`scripts/viewport-audit.mjs`](../scripts/viewport-audit.mjs) 통과.
   - **시각·독립 검수:** Antigravity가 컨택트시트·실기/브라우저 스크린샷과 정적 가드를 확인하고, 독립검수 트랙(마일스톤·Gate B·압축 발생 시 게이트 등)은 PR 댓글에 `[Antigravity 독립 검수 PASS]`(`REV-07`)를 기록한다.

---

## 4. 인게임 비주얼 공통 규약 & 2D 상세 비주얼 동결

### 4-1. 2D 상세 비주얼 동결 & 신규 2D 폴백 금지
- [`src/render/visuals/`](../src/render/visuals/)의 **Canvas 2D 상세 비주얼은 동결**한다. 기존 코드의 **회귀·표시 버그 수정만 허용**하며, 2D 상세 화풍 고도화 작업은 중단한다.
- **신규 콘텐츠(건물·설비·자연물·아이템·유닛·효과) 추가 시 Canvas 2D 상세 폴백을 새로 작성하는 것을 금지**한다. 모든 신규 인게임 비주얼은 §2 판정표에 따라 처음부터 GL 셰이더 · 60° Blender 베이크 아틀라스 · 캐릭터 파이프라인으로 투입한다.
- **유지 대상 (동결·삭제 예외):**
  - **UI 오버레이 Canvas 2D** ([`src/render/gl/overlayRegistry.ts`](../src/render/gl/overlayRegistry.ts), 렌즈·구역 경계·선택 링·지정·청사진 등): Gate B 이후에도 유지한다.
  - **WebGL2 미지원 안전망** ([`src/render/visuals/simple.ts`](../src/render/visuals/simple.ts) 평면 블록 수준 전략 줌 2D): WebGL2를 지원하지 않거나 컨텍스트 복구가 불가능한 환경의 안전망으로 동결 보존한다.

### 4-2. 공통 현상·렌더 불변식 (수치는 config 링크 참조)
1. **단일 광원 & 이중 그림자 금지:** 환경·지형 셰이더는 동일한 단일 태양 방향([`studio/config.py`](../tools/art/studio/config.py) `SUN_*`, [`glRendererConfig.ts`](../src/data/glRendererConfig.ts) `sun`)을 공유한다. 캐릭터(인게임 ③)는 길 B 채택(2026-12-13 디렉터)으로 사진관 피규어 현상의 빛 규칙을 따른다. 그림자는 바닥 2채널(태양 그림자 + 접촉 AO) MAX 버퍼로 합쳐 겹침 부위가 이중으로 어두워지지 않게 한다(2D 안전망·폴백 경로에서도 개별 드로어 내부 중복 그림자 금지).
2. **이중 외곽선 정책:** 환경·건물·소품은 베이크 현상 시 얇은 실루엣 외곽선과 내부 크리즈 선을 굽고, 유닛은 표시 시점에 모든 줌에서 일정한 화면 폭으로 외곽선을 그려 배경 위에서 즉시 식별되게 한다(파라미터는 [`studio/config.py`](../tools/art/studio/config.py) `DEVELOP` · `UNIT_OUTLINE_CSS_PX`, 색상은 [`palette.ts`](../src/render/visuals/palette.ts) 참조).
3. **팔레트 단일화:** 인게임·GL·사진관의 모든 색상은 [`src/render/visuals/palette.ts`](../src/render/visuals/palette.ts)(`PALETTE`, `GL_PALETTE`) 및 [`tools/art/studio/palette.py`](../tools/art/studio/palette.py) 토큰만 사용한다.
4. **상태 연출 4신호 · 문자 0글자 (`ARCH-15`):** 설비·유닛 위에는 `fillText`·글자·숫자를 그리지 않고 형태·색상·발광·맥동·순수 아이콘만으로 상태를 표현한다. 설비 상태 우선순위는 `broken > off > overdrive > running`([`src/render/types.ts`](../src/render/types.ts), [`src/render/look.ts`](../src/render/look.ts))을 유지한다.
5. **좌표 투영 & 비례 기하학 (`ARCH-16`):** 모든 화면 좌표는 `Projection`을 경유하며 고정 px 하드코딩을 금지한다. 줌 프리셋·LOD 전환·최소 반지름·프레임 페이싱·DPR 상한은 [`src/data/viewConfig.ts`](../src/data/viewConfig.ts)와 [`src/data/glRendererConfig.ts`](../src/data/glRendererConfig.ts)를 유일 기준으로 참조한다.
6. **아틀라스 그룹 분리 & 로스터 메타:** `env`(키트·건물·소품)와 `unit`(캐릭터)은 별도 아틀라스 페이지로 분리하고, 엔티티 매핑(`roster`)과 애니메이션 방식(`anim: 'frames' | 'procedural'`)을 매니페스트 메타([`manifest60.ts`](../src/render/gl/atlas/manifest60.ts), [`pack.py`](../tools/art/pack.py))로 관리한다.
7. **핵심 구조·상태 호환 불변식:**
   - `powerPanel`(1×1 배전반)과 야외 배전 전선 `wire`는 분리 렌더링을 유지하며 혼동하지 않는다.
   - 유닛의 생존/불능(`incapacitated`/`dead`)·운반(`carrying`/`hauling`)·선택(`selected`)·작업 호(`working`) 상태 표시를 보존한다.
   - 구역 렌즈의 6색 틴트와 상세 줌 외곽 점선 경계(`VIEW_CONFIG` 기준)를 보존한다.

---

## 5. Wave W0~W4 로드맵 & Gate A·B 전환 조건 (자문 §2-2 · §3)

### 5-1. Wave 제작 순서 (W0 ~ W4, W1′ 병행)

> **우선순위 기준:** `(화면 면적 × 노출 빈도) ÷ (토큰 + 결정 리스크)`
> **일괄 검수 원칙:** Wave당 **Gemini 참고 시트 1장 · 베이크 1회 · 패킹 1회 · 컨택트시트 1장 일괄 검수**.

| Wave | 작업 성격 / 규모 | 핵심 산출물 | 비고 |
|---|---|---|---|
| **W0** | 1~2일, 셰이더·코드만 | 낮·밤 앰비언트 추가, 실내등 일조량 연동, 지형 셰이더 철광맥 가독성 보강(회색 얼룩 + 쇠 줄기, [`glRendererConfig.ts`](../src/data/glRendererConfig.ts) `vein`; 현무암 기둥 무늬·바닥 가는 금은 디렉터 검수로 삭제해 PR #41 절벽 층리 유지), `rockFloor` 방향 확정("농사 불가 척박한 땅" — GL을 2D 회색에 맞추지 않고 주황 흙을 유지하며 회색은 바위 근처 얼룩 `ground.rockFloorGreyMix`로만 사용), [`glWorld.ts`](../src/render/gl/glWorld.ts) `dispose()` GPU 리소스 해제 수정, [`pack.py`](../tools/art/pack.py)의 `anim` 메타화, 2D 폴백 임시 색온도 보정 | **완료 (PR #44, Antigravity 독립 검수 PASS).** 전략 줌(`VIEW_CONFIG.lod.simpleBelowZoom` 미만) 2D 회색 바닥과의 차이는 W4에서 해소 |
| **W1** | `bpy`, 약 70장(베이크 약 6분) | 나무 3종 × 4변형 + 그루터기, 덤불, 작물 4종 × 3단계, 폐허 키트, 문(벽에 박힌 2D 문 제거) | 자연물·농사·폐허·문 일괄 아틀라스화 |
| **W1′** *(병행)* | 캐릭터 비교 실험 | `otterA` 1종 4안 비교 실험(현재 `bpy` / 중립광 / 중립광 + 약한 태양빛 / B′) — Antigravity Gemini 시트 + Claude 컷아웃 도구(`tools/art/cutout.py`) 작업 | 캐릭터 파이프라인 최종 노선 확정 게이트 — **길 B 채택으로 종결**(2026-12-13 디렉터, 길 B 1~3차 = PR #45 · #46 · #48) |
| **W2** | 캐릭터 + 상호작용 레이어 | 캐릭터 전체(정착민·적·지휘관) + 이불 레이어를 포함한 침대 + 무기·운반물 소켓 | W1′ 확정 노선으로 `unit` 그룹 전면 교체. 장비는 몸+장비 일체형 프리셋(무장 3~4종·평상복 2종), 무기·운반물만 소켓으로 분리. **W2 시험(가속, 2026-12-13):** 정착민만 길 B 수달로 교체(스카프 8색 × 22장, [`otter_w2.py`](../tools/art/otter_w2.py)) — 평상복 전용 모델 · 운반 2종 · 약탈단 새 그림은 아직 없음(평시 = 같은 수달 총 없이, 약탈단 = 옛 `bpy`). 그림 넘김 = 안 A(발 미끄러짐을 조금 허용, 이동 속도 ÷ 보폭, [`glRendererConfig.ts`](../src/data/glRendererConfig.ts) `units.gaitPacing`). |
| **W3** | 가구·설비 | 조리대·연구대·사물함 / 태양광·레이더·발전기 | **공용 부품 라이브러리 우선 구축** 후 조합 조형 |
| **W4** | 바닥 아이템 + GL 전략 줌 | 바닥 아이템 일괄 + GL 전략 줌(`simple` LOD — [`pack.py`](../tools/art/pack.py) 평균색 사각형, 전략 줌 경계의 낮·밤 및 `rockFloor` 주황↔회색 단절 해소) | **완료 시 Gate A 진입** |

### 5-2. Gate A — 기본값 `gl` 전환 조건

- **시점 및 형식:** **W4 직후, 작은 단독 PR**로 기본 렌더러를 `gl`로 전환한다. 전환 후에도 **`?renderer=2d` 탈출구**([`src/app/rendererMode.ts`](../src/app/rendererMode.ts))를 유지한다.
- **2026-12-13 디렉터: gl 기본값 전환을 앞당김, 실기·메모리 조건은 나중 최적화 단계로.**
- **통과 조건 (6개 항목 전부 충족):**
  1. **PR #41 Antigravity 잔여 보정 4건 종결:** `glWorld.dispose()` 실제 WebGL 리소스 해제(PR #44 완료), 낮·밤 앰비언트 연동 및 `rockHill` 내 `steelVein` 가독성 보강(PR #44 완료), `ART_PIPELINE.md` v5.0 개정(PR #42 완료) 및 `rockFloor` 방향 확정(PR #44 완료: GL 주황 흙 유지 + 바위 근처 회색 얼룩), 전략 줌 GL `simple` LOD 통일(W4 예정).
  2. **GL이 상세·전략 줌을 모두 담당** (줌 경계 화풍·색 단절 없음).
  3. 대표 세이브 파일에서 **`fallbackCells`가 허용 목록 이내**([`glWorld.ts`](../src/render/gl/glWorld.ts) `GlWorldStats.fallbackCells`).
  4. **iOS Safari 실기기(기준: iPhone 15 Plus 최신 iOS) 30분 플레이**에서 **컨텍스트 손실 0회**, **GPU 텍스처 메모리 예산(128 MiB) 준수**.
  5. [`scripts/viewport-audit.mjs`](../scripts/viewport-audit.mjs)를 **`2d`/`gl` × 3줌 × 낮·밤 조합**으로 개정하고, 전략 줌 경계([`VIEW_CONFIG.lod.simpleBelowZoom`](../src/data/viewConfig.ts) 직전/직후 `±0.1`) 스냅샷을 추가해 통과.
  6. **PWA 캐시 교체 확인** (오프라인 프리캐시 갱신 및 구 아틀라스 정리).

### 5-3. Gate B — 2D 월드 렌더러 삭제 조건

- **시점 및 트랙:** **Gate A 후 최소 1마일스톤 무회귀** 확인 후, [`ARCHITECTURE.md`](ARCHITECTURE.md) §6 **독립검수 트랙**으로 진행한다.
- **통과 조건 및 보존 범위:**
  1. **폴백 0건 달성** (`fallbackCells === 0`, 미베이크 2D 폴백 완전 제거).
  2. 기존 렌더 테스트(약 5k줄) 중 **"무엇을 어디에 어떤 순서로 그리는가" 단언만 [`drawList`](../src/render/gl/drawList.ts) 헤드리스 테스트로 이전**하고, 캔버스 호출 단위 단언은 삭제한다.
  3. **평면 블록 수준 전략 줌 2D**([`src/render/visuals/simple.ts`](../src/render/visuals/simple.ts))는 **WebGL2 미지원 기기 안전망으로 동결 보존**한다.
  4. **UI 오버레이용 Canvas 2D**([`src/render/gl/overlayRegistry.ts`](../src/render/gl/overlayRegistry.ts))는 **폐기 대상이 아니다**.

### 5-4. 완료 기준선 이력 (참조)
- **PR #28 (`W2-6`):** `A-02` PWA 앱 아이콘 3종(`public/icons/`) 및 `A-03` `[해치 개방]` 리롤 배경(`public/assets/a03-reroll-bg.webp`) 반영.
- **PR #30 · #31 (`PR-2.5B-1` · `2.5B-2`):** v4.0 Canvas 2D 기준선(지형·설비 12종·자연물·자원·구역·조합형 정착민) 구축 완료 → v5.0부터 동결.
- **PR #39 (`PR-W3-3V`):** `C-01`·`C-02` 전투 비주얼 및 유기적 지형·암반 포팅 완료 → v5.0부터 동결.
- **PR #41 (안 4-A 1·2일차):** 60° Blender 베이크 아틀라스 확정(`public/art/atlas60/`, 8페이지 WebP) + `?renderer=gl` 경량 WebGL2 병렬 연결(기본 `2d` 무손상, Antigravity 독립 검수 PASS).
- **PR #42:** `ART_PIPELINE.md` v5.0 개정(60° 아틀라스·GL 셰이더·Wave W0~W4·Gate A/B).
- **W2 시험 (가속 PR, 2026-12-13):** 기본 렌더러 `gl` 전환(§5-2 앞당김) · 정착민 길 B 수달(스카프 8색) · 뛰기 그림 연결 · 긴 전투 임시값. 실기·GPU 메모리 조건은 나중 최적화 단계.
- **PR #44 (Wave W0):** GL 낮·밤 앰비언트·실내등 블룸 연동, 철광맥 "회색 얼룩 + 쇠 줄기", `rockFloor` 주황 흙 유지 + 바위 근처 회색 얼룩(현무암 기둥·바닥 금 삭제), `glWorld.dispose()` GPU 자원 해제, `pack.py` 개체별 `anim` 메타화, 2D 폴백 색온도 보정(기본 `2d` 무손상, Antigravity 독립 검수 PASS).
