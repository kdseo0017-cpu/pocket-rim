# Pocket Rim 사진관 (안 4-A · 60° 확정)

**정사각형 직교 오블리크 디오라마 베이크** 파이프라인입니다. 3D(Blender, Python 모듈)로 조형한 에셋을 **한 대의 카메라·한 개의 태양·한 가지 재질 레시피**로 촬영합니다. 그다음 numpy "현상" 단계에서 툰 셰이딩·선·외곽선을 입혀 2D 스프라이트로 굽습니다. 게임의 `Projection`(top-down 정사각 격자)은 **그대로** 둡니다. 바닥은 언제나 정사각 격자이고, 높이만 화면 위쪽으로 솟습니다.

> - 1일차(PR #41)에서 60°·45°를 비교했고, 디렉터가 **60°로 확정**했습니다(2026-12-11 독립 검수 코멘트). 2일차부터 60° 단일 파이프라인입니다.
> - 캐릭터는 B안(Gemini 캐릭터 시트 컷아웃)으로 교체될 예정입니다. 그래서 유닛은 아틀라스에서 **별도 페이지 그룹**으로 분리해 두었습니다(아래 "런타임 아틀라스").
> - **2026-12-13 디렉터: 길 B 채택.** 정착민 그림은 `otter_w2.py`(아래 "W2 정착민")가 굽는 새 수달 8벌(스카프 색만 다름)입니다. 옛 bpy 수달 otterA~D·평상복은 아틀라스에서 빠졌고, 적 4종은 옛 bpy 그림 그대로입니다.

## 결과물

| 위치 | 내용 | 커밋 여부 |
|---|---|---|
| `public/art/atlas60/*.webp` | 런타임 아틀라스 페이지(env/unit × color/shadow/fx) | 커밋(배포·PWA 사전 캐시) |
| `src/render/gl/atlas/manifest60.ts` | 생성된 매니페스트(사각형·앵커·소켓·키트/건물 메타·로스터) | 커밋(생성물, 직접 수정 금지) |
| `preview/` | 인게임 크기 목업·컨택트시트·패스 분해 | **로컬 전용**(gitignore). 1일차 원본은 PR #41 커밋 `c297328`에 남아 있습니다 |
| `build/` | 원본 스프라이트 PNG·sprites.json·pack_report.json | 로컬 전용(gitignore) |

## 투영 수학

월드: x 동, y 북, z 위, 1 타일 = 1. 게임 y는 남쪽(`game_y = -world_y`).

- **환경(`oblique`)**: `u = x`, `v = y + z·cotθ`. 정사각 화소의 직교 카메라(앙각 θ)는 `cam_v = sinθ·v`를 줍니다. 그래서 `S = ss·P/sinθ` px/카메라단위로 렌더한 뒤 가로는 `sinθ/ss`, 세로는 `1/ss`로 면적 리샘플합니다(`oblique.py`). 바닥은 가로·세로 모두 정확히 P px/타일이고, 높이 h는 화면에서 `h·cotθ` 타일(60°에서 0.577h)만큼 솟습니다.
- **유닛(`ortho`)**: 압축 없는 직교 시점이라 둥근 머리가 둥글게 유지됩니다. 발 지점이 앵커입니다. 유닛은 θ와 분리된 **초상 카메라 32°**(`config.UNIT_PORTRAIT_ELEVATION_DEG`)로 찍습니다. 지도는 위에서, 동물은 앞에서 보는 RimWorld식 분리입니다.
- **그림자**: 모든 그림자는 바닥에 눕는 `oblique` 스프라이트입니다. R = 태양 그림자, G = 접촉 AO. 겹칠 때는 **MAX 버퍼**로 합쳐 이중으로 어두워지지 않게 합니다.
- 프레임은 1/P 격자로 바깥쪽 스냅하므로 앵커(월드 원점)가 정수 픽셀에 놓이고, 키트 타일 경계는 마스터 픽셀 경계와 일치합니다.
- **앵커 규약**(런타임이 그대로 사용): 키트 = 타일 중심, 건물 = 발자국 좌상단 타일의 중심, 유닛 = 발 지점.

## 패스와 현상

컬러 렌더 1회(Cycles CPU, Raw 뷰 변환 = 모든 패스가 데이터)에 `Alpha, DiffCol(albedo), DiffDir(태양+자기그림자), AO, Normal, Emit, Depth, AOV own(1 = 이 조각 / 0 = 이웃 스텁), AOV mask(틴트 슬롯)`를 받습니다. 그림자 렌더 1회에서는 바닥만 카메라에 보이고 에셋은 그림자·AO만 드리웁니다.

`develop.py` 처리 순서:
1. 정규화 태양값에 소프트 셀 2단을 겁니다. 그림자 쪽은 차갑게, 빛 쪽은 따뜻하게 곱합니다.
2. AO, 약한 림, 발광을 더합니다.
3. 노멀 각/깊이 단절에서 내부 선을 뽑습니다.
4. 환경 조각에만 실루엣 외곽선을 굽습니다.
5. 키트 own/stub 분할을 적용합니다.
6. 마스터 PPT로 박스 다운샘플합니다.

유닛 외곽선은 **표시 시점**에 고정 CSS 폭(0.9 px)으로 그립니다(목업은 `compose.py`, 런타임은 WebGL2 스프라이트 셰이더). 이른바 이중 외곽선 정책으로, 어떤 줌에서도 같은 굵기입니다.

## 연결 키트와 컨텍스트 스텁

벽 · 토낭 · 바리케이드 · 사격대는 마스크 `N=1 E=2 S=4 W=8`(renderer.ts와 동일)로 16종씩 굽습니다.
- 연결된 면마다 이웃 타일을 직선 조각으로 함께 촬영하되 `own = 0`으로 표시합니다. 빛·AO·외곽선은 이어진 채로 찍히고, 현상에서 스텁 픽셀만 지웁니다. 이 분할은 마스터 픽셀 단위의 **하드 분할**이라 타일이 이음매·겹선 없이 맞물립니다.
- 반복 디테일(토낭 1/3 주기 엇쌓기, 기둥, 브래킷)은 타일 로컬 고정 위치에 둡니다. 경계에 걸치는 디테일은 E/S 팔만 소유하고, 지터는 타일 로컬 좌표 해시로 정합니다. 그래서 이웃 스텁이 똑같이 재현합니다.
- **같은 평면을 공유하는 겹친 면 금지**: Cycles에서는 자기그림자·AO가 검게 깨집니다. 벽은 중앙 블록과 `t~0.5` 팔로 나눴습니다.

## 런타임 아틀라스 (`pack.py`)

| 레이어 | 해상도 | 형식 | 페이지 |
|---|---|---|---|
| color | 128 px/타일(최대 줌 64 CSS px × DPR 상한 2) | WebP 손실 q92 + 무손실 알파, 직선 알파(런타임이 업로드 시 프리멀티플라이) | 2048² |
| shadow | **64 px/타일**(절반) | **2채널**(R 태양 · G 접촉 AO, B = 0) WebP q82 | 2048² |
| fx(발광) | 64 px/타일 | RGB WebP q85(값 /2, `fxGain: 2`) | 512² |

- **2 px 가장자리 픽셀 복제(Edge Extrusion)**: 모든 사각형의 테두리 화소를 행→열 순서로 2 px 바깥에 복사합니다(모서리 포함). 사각형 원점은 4 px 정렬이고 간격은 ≥ 2·2 + 4 px입니다. 그래서 바이리니어/밉맵 0–2단 샘플링이 투명 여백을 읽지 않고, 연결 타일 이음새에 어두운 틈이 생기지 않습니다.
- **그룹 분리**: `env`(키트·건물·소품)와 `unit`(동물)은 페이지를 따로 씁니다. B안 컷아웃으로 바꿀 때는 unit 페이지와 매니페스트의 unit 항목·`roster`만 다시 만들면 됩니다. 런타임 코드는 바꾸지 않아도 됩니다.
- **로스터**: 게임 엔티티 → 개체 매핑(정착민 순환 목록, 비무장 평상복, 적 종류별, 지휘관)을 매니페스트에 기록합니다. 개체별 `anim: 'frames' | 'procedural'`이 있습니다. `procedural`이면 런타임이 홉·기울기·사격 반동을 코드로 입힙니다(컷아웃 1장짜리 개체용). 값은 `pack.py`의 `ANIM_BY_INDIVIDUAL` 표 → bake 메타의 `anim` → `'frames'` 순서로 정합니다. 그래서 개체 하나를 `procedural`로 바꿀 때 다시 bake하지 않고 표에 한 줄만 넣으면 됩니다(잘못된 값·없는 개체는 `ValueError`).
- 파일명에 내용 해시(8자)가 들어갑니다. 그래서 manifest(JS 청크)와 WebP가 어긋날 일이 없습니다.

## 실행

```bash
tools/art/setup.sh                                    # $HOME/.art-venv 캐시 재사용(없으면 생성) → tools/art/.venv 심볼릭 링크
tools/art/.venv/bin/python tools/art/bake.py          # 60° 전체 베이크 (202장, 4코어 CPU 약 16분)
tools/art/.venv/bin/python tools/art/bake.py --only 'kit/sandbag/*' --force
tools/art/.venv/bin/python tools/art/pack.py          # WebP 아틀라스 + manifest60.ts + 2 MiB 점검(초과 시 exit 1)
tools/art/.venv/bin/python tools/art/contact_sheet.py # 로컬 preview/
tools/art/.venv/bin/python tools/art/mockup.py        # 로컬 preview/
tools/art/.venv/bin/python -m unittest discover -s tools/art/tests
tools/art/.venv/bin/python tools/art/ingest.py --selftest
```

- `setup.sh`는 `ART_VENV`(기본 `$HOME/.art-venv`)가 이미 bpy를 import하면 재설치 없이 링크만 합니다.
- `requirements.txt`가 바뀌었을 때만 pip을 다시 돌립니다(해시 스탬프).

## W2 정착민 (`otter_w2.py`, 길 B)

```bash
tools/art/.venv/bin/python tools/art/otter_w2.py               # 8색 × 22장 → build/otter-w2/ (4코어 약 25분)
tools/art/.venv/bin/python tools/art/otter_w2.py --review-only # 검수 시트만 다시
tools/art/.venv/bin/python tools/art/pack.py                   # build/60 + build/otter-w2 를 합쳐 묶음
```

- `character_b3.py`(PR #48)의 리그·소총·걸음 메시·조준 자세를 그대로 쓰고, 자세마다 한 번 고정한 뒤 **스카프 색만 바꿔** 8번 촬영합니다(색 바꾸기 #46: 밝기 유지, 헬멧 = 진영색 그대로).
- 1벌 22장 = idle0 + walk0~3 + run0~3 + aim0~1 × r/l. 소총은 aim 그림에만 있습니다. 그래서 평상복 전용 개체(`casual`)는 두지 않습니다.
- 색 목록과 순서 = `studio/config.py`의 `OTTER_W2['scarves']` = `pack.py` `ROSTER['colonists']`(정착민 i번 = i번 색, 8명 넘으면 다시 처음부터).
- `report.json`에 측정 보폭(4장 한 주기, 화면 x 타일)이 남습니다. 이 값이 `src/data/glRendererConfig.ts` `units.gaitPacing.strideTiles`입니다.
- 검수 시트: `review/otter-w2/scarf_colors.webp`(색마다 idle0·run1·aim0 + 기본 확대 8마리 나란히).
- `pack.py`는 로스터에 없는 유닛을 버립니다(`build/60`에 남은 옛 otterA~D 원본이 섞이지 않음). 같은 id가 두 원본에 있으면 `ValueError`입니다.

## 외부 `.glb` 투입 (`ingest.py`)

`ingest.py model.glb --name boarHeavy --height 1.15`는 다음을 순서대로 수행해 `assets_in/<name>.blend`로 저장합니다. 이 파일은 `studio/assets/ingested.py`가 사진관 단일 재질로 불러옵니다.
1. 가져와서 트랜스폼을 적용하고 하나로 결합합니다.
2. 발 지점을 원점으로 맞추고 타일 단위로 정규화합니다.
3. 면 예산에 맞춰 데시메이트합니다.
4. 면별 색을 **팔레트 토큰으로 양자화**합니다(Lab 거리). 결과는 `Col` 코너 속성에 들어갑니다.

`--selftest`는 절차 조형 수달을 glb로 내보낸 뒤 다시 들여와 정규화와 양자화를 검증합니다.

## 측정값 (60°, 4코어 CPU 컨테이너)

| 항목 | 값 |
|---|---|
| 전체 베이크 202장 | 965 s (장당 4.8 s) |
| 아틀라스 합계(2일차) | **957 KiB / 8 페이지**(1일차 PNG 7.6 MiB의 약 1/8) · 최대 페이지 470 KiB |
| env color · shadow · fx | 249 · 76 · 5 KiB |
| unit color(2) · shadow · fx(2) | 470 + 30 · 125 · 2 + 1 KiB |
| manifest60.ts | 51 KB(지연 로드 GL 청크에만 포함) |
| WebP 화질(원본 PNG 대비) | RGB PSNR 34–38 dB, 알파 완전 일치 |

**결정성(G4)**: 같은 입력으로 2회 베이크해 PNG 해시를 비교했습니다.
- 벽·토낭·수달(컬러+그림자)은 **비트 단위로 일치**합니다.
- 발광 부품이 있는 축전기 컬러는 32k 화소 중 8화소가 ±1 LSB 흔들립니다. 단일 스레드, 라이트 트리 끄기, `PYTHONHASHSEED` 고정으로도 없어지지 않아 Cycles 내부 요인으로 보고, 미결 항목으로 남깁니다(시각 차이는 없습니다).

## 60° 확정 근거 (1일차 비교 요약)

- **캐벌리어 왜곡**: 둥근 환경 물체는 세로로 `1/sinθ` 늘어납니다. 60°에서는 1.155배로 거의 보이지 않습니다(45°는 1.414배).
- **높이·가림**: 60°에서 벽 0.85는 북쪽 타일을 0.49타일만 가립니다(45°는 0.85타일). 모바일 전술 줌의 지도 판독에 유리합니다.
- **x면 비가시성**: 카메라 방향에 x 성분이 없어 동/서를 향한 면은 보이지 않습니다. 그래서 바리케이드는 **경사판 A자 단면**으로 조형했습니다.
- **태양(동북동 22°, 고도 56°)**: 그림자가 왼쪽 아래로 떨어집니다. 남쪽(카메라 쪽) 면은 셀 그림자 밴드에 들어갑니다.

## 다음 단계

- B안 캐릭터 컷아웃을 unit 그룹으로 투입합니다(색보정·0.9 px 외곽선·바닥 그림자 생성 → `pack.py` unit 페이지 + `anim: 'procedural'`).
- 기반암·바위 언덕은 지금 GL 지형 셰이더가 높이장으로 그립니다. 나무·덤불·잔해 키트를 베이크하면 2D 폴백이 사라집니다.
- 1막 후반 중장 약탈자(멧돼지/들소, 수달의 약 1.5배)를 추가합니다.
- 축전기 ±1 LSB 비결정 원인을 조사합니다.
