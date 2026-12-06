# Pocket Rim — 아트 파이프라인 & 비주얼 기준 (`ART_PIPELINE.md` v4.0)

> **문서 지위:** 인게임 비주얼 형식, 아트 규칙 v4.0, 4자 역할 분담, 확정 마스터 DB → 코드 이식·검수 절차의 단일 기준 문서이다.
> - **수정 권한:** 디렉터 승인 하에 아키텍트(Antigravity)가 갱신한다.
> - **워커 보호:** [`scripts/worker.sh`](../scripts/worker.sh)의 `docs/**` 보호 잠금 대상이므로 OpenCode 워커는 이 문서를 수정할 수 없다.
> - **중복 수치 금지 ([`ARCHITECTURE.md`](ARCHITECTURE.md) §1):** 줌 프리셋·LOD 전환 기준 등 런타임 수치는 이 문서에 복제하지 않고 [`src/data/viewConfig.ts`](../src/data/viewConfig.ts) (`VIEW_CONFIG.lod.simpleBelowZoom`, `VIEW_CONFIG.lod.unitMinRadiusPx` 등)와 [`src/render/visuals/palette.ts`](../src/render/visuals/palette.ts)를 유일 기준으로 참조한다.
> - **외부 아트 SSOT (Google Drive 3계층):** 아웃게임 Style DNA v1.0 갤러리(`아트·디자인 결과물 아카이브`) · 전 에셋 규격/팔레트/5체형 비율표(`아트 마스터 DB` v4.0) · 원본/배포 파일(`pocket-rim-assets`).

---

## 1. 하이브리드 에셋 형식 (v4.0 확정)

모바일 PWA 용량과 60fps 성능, 상태 연출 유연성, 아웃게임 감성을 함께 잡기 위해 용도별로 형식을 분리한다.

| 대상 | 형식 | 코드 / 자산 위치 | 비고 |
|---|---|---|---|
| **인게임 맵·설비·유닛·오브젝트·자원·구역** | **100% Canvas 2D 코드 벡터** (`CanvasRenderingContext2D` 도형·경로) | `src/render/visuals/` | 90도 코드 바닥 위 3D PNG 스티커 이질감으로 **하이브리드 v1.3 PNG 유닛/랜드마크안 공식 폐기**. 매 프레임 SVG 파싱 금지, 모든 좌표는 `Projection` 경유(`ARCH-16`). 향후 3D 렌더러 플러그인 교체 가능 구조 유지. |
| **필드 HUD·허브·시트·시작 화면 아이콘** | **24×24 단색 SVG path 카탈로그** | `src/ui/icons.ts` | `Icon.tsx` 단일 진입점. `ARCH-15`·`ARCH-17` 준수. |
| **아웃게임 배경·타이틀·연대기 카드** | **Style DNA v1.0 매트 3D 래스터 (WebP 필수)** | `public/assets/` | `A-03` `[해치 개방]` 리롤 배경(`public/assets/a03-reroll-bg.webp`, 50.4 KB, PR #28 반영 완료). 원본 보관과 분리해 배포본은 워터마크 제거 WebP만 포함. |
| **PWA 앱 아이콘 (`A-02`)** | **Style DNA v1.0 매트 3D 경량 PNG (`-opt`)** | `public/icons/` | `icon-192.png` · `icon-512.png`(`any`) · `icon-maskable-512.png`(`maskable`) 3종(PR #28 반영 완료, 구 `icon.svg` 제거). |
| **정착민 초상화 (`D-02`)** | **4주차 베타 전 확정 대기** | 미정 | `W2-6`·로스터(`32~38px`, `UX-03`)는 현재 `colonist` SVG + 3색 팔레트 사용. 4주차 전 고정 초상화 vs v3.4 조합형 미니 아바타 비교 확정. |

### PWA 래스터 용량 가드
- 배경·카드 일러스트는 **WebP**, 앱 아이콘은 경량 **PNG**를 사용하며, **단일 파일 250 KB 이하**, PWA 오프라인 프리캐시(`vite-plugin-pwa`, `webp`·`png` 포함) 전체 래스터 자산 합계 **3 MB 이내**를 목표 예산으로 둔다.

---

## 2. 4자 역할 분담 (`ARCHITECTURE.md` §6 · `CLAUDE.md` 정합)

| 주체 | 아트 파이프라인 책임 | 금지 / 주의 |
|---|---|---|
| **디렉터 (사용자)** | Style DNA v1.0 승인, 드라이브 마스터 DB 에셋 최종 채택, 모바일 실기 시인성·손맛 판정 | — |
| **Antigravity / Gemini** | `ART_PIPELINE.md` 동기화, Style DNA v1.0 아웃게임 에셋 생성/검수, 드라이브 마스터 DB 정합성 검증, 실기 스크린샷 시각 검수 | `src/` 코어 직접 구현 금지 |
| **Claude Code (Opus)** | `src/render/types.ts` 계약(`FacilityLook`·`ColonistLook`·`rotation` 등), `palette.ts` 색상 토큰, 렌더/LOD 테스트 작성, 60fps·`ARCH-15~17` 최종 검수 | [`CLAUDE.md`](../CLAUDE.md)에 따라 **시안 코드 이식 본문을 직접 작성하지 않고 워커에 위임** |
| **OpenCode 워커 (Muse Spark · DeepSeek)** | 확정된 마스터 DB 규격의 `src/render/visuals/` 코드 이식 (미확정 3~4주차 에셋에 한해 로컬 HTML 시안 비교 제작) | `docs/**`·`types.ts`·`*.test.ts` 보호 파일 수정 금지 |

---

## 3. 인게임 아트 규칙 v4.0 (2.5주차 전면 적용 기준)

1. **이원화 외곽선 규칙 (v3.0/v4.0 확정 — 구 v0.1 설비 어두운 외곽선 규칙 폐기):**
   - **지형·바닥·기본 구조물·설비 12종(v1.6)·자연물 7종·2×2 랜드마크·바닥 자원:** **무외곽선 2.5D**로 그린다. 어두운 테두리 선 대신 **상단 빛면 + 측면 어두운 톤 + 접지 그림자**만으로 입체감과 실루엣을 만든다.
   - **유닛(v3.4 조합형 정착민 · 향후 적군):** **`#2A211C` 1.5~2px 외곽선 + 2단계 셀 셰이딩 + 점눈(`#241B16`)·무귀**를 적용해 복잡한 기지 설비·배경 위에서도 0.3초 안에 즉시 튀어 보이게 한다.
2. **완화된 지형·바닥 대비 (v3.0):**
   - `soil`(`#616A43`/`#5E6740`)·`rockFloor`(`#747877`/`#717574`)의 체크무늬 대비를 기존 프로토타입 대비 절반 이하로 낮추고, 확대 시(`s ≥ 16`) 타일 좌표 기반 결정론 해시로 풀포기·자갈·미세 암석 점을 더해 시각 노이즈 없이 자연스러운 땅 질감을 만든다.
3. **상대 비율 기하학 (고정 px 금지, `ARCH-16`):**
   - 모든 선 굵기·모서리 반경·부품 간격·정착민 5체형 비율은 타일 크기 `s = env.projection.lengthToScreen(1)` 또는 다중 타일 `basis = Math.min(width, height)`의 비율로 계산한다. (전략 줌 최소 선 굵기 1px · 유닛 최소 반지름 `VIEW_CONFIG.lod.unitMinRadiusPx`만 예외)
4. **단일 광원·이중 그림자 금지:**
   - **좌상단 광원 → 우하단 그림자**(`PALETTE.shadow`)로 전 에셋을 통일한다.
   - [`src/render/renderer.ts`](../src/render/renderer.ts) Layer 3(`shadow.object` · `shadow.building` · `shadow.colonist`)이 이미 별도 레이어로 그림자를 그리므로, `drawShelterHatch` · `drawColonist` 등 개별 그리기 함수 내부에 그림자를 중복으로 그리지 않는다.
5. **상태 연출 4색 신호 (문자 0글자, `ARCH-15`):**
   - 설비·유닛 위에는 `fillText`·글자·숫자를 일절 그리지 않고 형태·색상·순수 벡터 이모트·`env.timeMs` 기반 맥동만으로 상태를 읽히게 한다. 모든 색은 [`src/render/visuals/palette.ts`](../src/render/visuals/palette.ts) 토큰만 사용한다.
     - **정상 가동:** 설비 고유 포인트 색 또는 따뜻한 발광(화구·전구·스튜 김·충전 게이지)
     - **꺼짐 / 정전 / 대기:** 정전 틴트(`rgba(18,22,18,0.44)` 등) 하향 및 표시등 소등
     - **과출력 / 경고:** 주황 포인트 강조(`env.timeMs` 맥동)
     - **고장:** 적색 경고 표식(스파크·어긋난 파편·적색 램프)
6. **Simple LOD 동시 갱신 필수 (`src/render/visuals/simple.ts`):**
   - `VIEW_CONFIG.lod.simpleBelowZoom` 미만에서 쓰이는 단순 레지스트리(`VISUALS_SIMPLE`)는 상세 비주얼 수정 시 **반드시 동시에 갱신**한다(설비 카테고리별 고유색, 2×2 랜드마크 축약 도형, 바닥 자원 6그룹 `s/2` 사각 마커, 구역 저채도 면 Fill, 정착민 체형별 투톤 원 + 쓰러짐 `#8B8B8B`).
7. **핵심 구조·상태 호환 불변식:**
   - **`powerPanel` vs `wire` 분리 유지:** `powerPanel`(1×1 배전반)은 `drawFacility` 분기로, 야외 배전 전선 `wire`(`MAP-55` 0티어 구조물)는 `drawWire` / `registry.wire`로 분리 렌더링하며 절대 혼동하지 않는다.
   - **기존 유닛 상태 보존:** `ColonistLook`을 v3.4 외형·기온·무드로 확장할 때도 기존 `life`(`incapacitated`/`dead` 마크), `carrying`/`hauling` 표시, `selected` 선택 링, `working` 작업 호를 모두 보존한다.
   - **구역 오버레이 보존:** `lens.ts`의 기존 6색 틴트 분기를 유지한 채 `s ≥ 14`에서 구역 외곽 경계변만 점선으로 강조한다.

---

## 4. 확정 마스터 DB → 코드 이식 절차 (v4.0)

> **v4.0 변경점:** 1막·2주차 핵심 인게임 에셋(`B-01`~`B-08`)은 이미 드라이브 **아트 마스터 DB v4.0**에 규격·색상·비율이 100% 확정돼 있다. 따라서 `PR-2.5B`에서는 중복 시안 갤러리 제작을 생략하고 바로 이식한다. (미확정 신규 3~4주차 에셋 `C-01`~`D-02`에 한해 필요 시 로컬 HTML 3~4안 비교 절차를 사용한다.)

### 단계 1. 렌더 계약 · 팔레트 · 테스트 선행 확장 (Claude 1단계)
- **설비 계약 (`PR-2.5B-1`):** [`src/render/types.ts`](../src/render/types.ts)의 `VisualRegistry.facility`에 회전(`rotation`)과 읽기 전용 상태 스냅샷(`FacilityLook`: 전원 ON/OFF·공급·차단·고장·과출력·연료/배터리 비율·작업 중 여부)을 추가하고, `src/render/look.ts`에 순수 파생 함수를 둔다. 구역 외곽 경계 판정·`palette.ts` v4.0 마스터 컬러 토큰을 계약과 함께 고정한다.
- **정착민 계약 (`PR-2.5B-2`):** `ColonistLook`에 결정론적 외형(체형 5종·스쿼드 비중복 16색 상의·복장 9종·헤어/모자 12종·직업군 `ROLE_RULES`·소품/개성)·기온 반응·4기분 상태를 확장하고, 침대(`bed`) 등 겹침 `y`-sort 정렬 계약을 `renderer.test.ts`·`lod.test.ts`에 반영한다.

### 단계 2. Canvas 2D 코드 이식 (OpenCode 워커 2단계)
- OpenCode 워커가 확정된 마스터 DB 규격대로 `src/render/visuals/`(`terrain.ts`, `structures.ts`, `objects.ts`, `lens.ts`, `units.ts`, `simple.ts`)에 이식한다.
- 미확정 신규 에셋(3~4주차)으로 시안 HTML 갤러리가 필요한 경우에는 저장소 밖 `$TMPDIR`에 생성하며(`WORKER_VERIFY_CMD=""`), 절대 git에 커밋하지 않는다.

### 단계 3. 완료 게이트 & 시각 검수 (Claude + Antigravity + 디렉터)
1. **아키텍처 (`ARCH-15`~`17`):** `Projection` 외 직접 좌표 계산 0건, 캔버스 설비·유닛 위 `fillText` 0건, 색상 하드코딩 0건(`palette.ts` 경유), `VIEW_CONFIG.lod.simpleBelowZoom` 미만 자동 `VISUALS_SIMPLE` 전환.
2. **성능 & 회귀:** `npm run typecheck && npm test && npm run build` 전부 GREEN, 기준 모바일 뷰포트(`852×393`, `780×360` × plain/notch) `viewport-audit` 전체 통과 및 60fps 유지.
3. **시각 검수:** 실기/브라우저 스크린샷에서 설비 12종·자연물 7종·랜드마크 2종·정착민 5체형×16색이 텍스트 없이 형태만으로 구분되는지 Antigravity와 디렉터가 확인.

---

## 5. 단계별 적용 로드맵 (v4.0 동기화)

1. **완료 (`W2-6`, PR #28):**
   - `A-02` PWA 앱 아이콘 3종(`public/icons/icon-192.png` · `icon-512.png` · `icon-maskable-512.png`) + `manifest.webmanifest` / `index.html` 정리.
   - `A-03` `[해치 개방]` 리롤 배경(`public/assets/a03-reroll-bg.webp`, 50.4 KB, Workbox 오프라인 프리캐시).
2. **2.5주차 `PR-2.5B-1` (환경 · 설비 12종 · 자연물 · 자원 · 구역 — `B-01`~`B-04`, `B-06`~`B-08`):**
   - `palette.ts` v4.0 토큰 + `FacilityLook` 계약 + 완화 지형(`terrain.ts`) + v1.6 설비 12종(`structures.ts`, 무외곽선 2.5D + 회전/4상태 연출) + 기본 구조물 4종(`wall`·`door`·`wire`·`blueprint`) + 자연물 7종 & 2×2 랜드마크(`shelterHatch`·`orbitalBeamNode`, `objects.ts`) + 바닥 자원 10종→6그룹(`B-06`) + 구역 외곽 점선(`lens.ts`, `B-07`) + `simple.ts` 동시 갱신.
3. **2.5주차 `PR-2.5B-2` (v3.4 조합형 정착민 — `B-05` + 모바일 15일 실기 플레이테스트):**
   - `ColonistLook` 확장(`look.ts`: 5체형×16색 스쿼드 비중복 + `ROLE_RULES` 직업군 연동 + 기온/무드 상태) + `units.ts` 2단계 셀 셰이딩·`#2A211C` 외곽선·점눈·9복장·12헤어/모자·생동감 5종(눈깜빡임·발먼지·직업도구·한파/폭염·4기분 순수 벡터 이모트) + `simple.ts` 체형별 투톤 원 + 침대 `y`-sort 정합.
4. **3주차 (`C-01`·`C-02` — 첫 습격 & 1방향 협곡 방어전):**
   - 인공 엄폐물 3종(방호 토낭·강화 방호벽·사격 단상) + 잔해 엄폐 + 분진 연막, 3속성(물리·열·전자기) 투사체·보조 바(하늘색 방어막), 인간형 적 4계열(돌격·사격·지원·정예).
5. **4주차 ~ MVP (`A-04`·`D-01`·`D-02`):**
   - 연대기 카드 공유 프레임(`A-04`), 2막 정화 기계 4계열(은색 EMP 차폐 바 포함) + 첨단 설비(`D-01`), 정착민 초상화 & 24×24 SVG 최종 통일(`D-02`).
