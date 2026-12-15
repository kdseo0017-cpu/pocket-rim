# `MAP` · `PTH` — 맵 생성 · 지형 · 오브젝트 · 건설 · 방 판정 · 4방향 경로탐색 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `MAP` (맵·지형·건설), `PTH` (경로탐색, §11) |
| 상태 | **🔁 `PR-AC` 독립 검수 수정 (2026-12-15, Antigravity REQUEST CHANGES 2건)** — 지붕 받침 상실로 취소되는 지붕 청사진(`MAP-73`)도 `autoClear` 회수(`MAP-82` ⑤), 대상 시트 `[취소]`는 청사진 아래 식물 칸이면 청사진도 함께 취소(`MAP-82` ⑦ · 공용 조회 `isTileUnderBlueprint`) / **✅ `PR-AC` 2단계 구현 (2026-12-15, 디렉터 메시지 AA — 나무 · 덤불 위에 지으면 자동으로 베기)** — 청사진을 나무 · 산딸기 덤불 칸에 놓으면 거절하지 않고 그 식물을 없애는 지정을 저절로 내린다(**`MAP-82` 신설 §4-11**: 설정 `clearForBuild` · 자동 지정 `autoClear` · 자동 채집은 덤불까지 제거 · 청사진 취소 · Undo 때 자동 지정만 회수 · 식물이 남은 청사진은 건설 대기), `MAP-21`·`22`·`23`·`24`·`26`·`53` 개정 — 상태: 구현 (`autoClear.ts` · `construction.ts` · `buildings.ts`) / **🔁 `PR-S` S2 `1A` 개정 (2026-12-14, [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 6 · 7 · 8 · 9 · 추가 결정 D · 브리핑 해석 e · f · g · o)** — **방벽 · 성문**(`MAP-75`~`81` 신설 §4-10: 재료 단계 6종 · 바깥 방향 · 업그레이드 · 오르내리기 경계 · 정착민 한쪽 방향 길 · 렌더 정보), 사격 단상 삭제(`MAP-20`·`56`), 받침 · 통행 · 파괴 · 환급 개정(`MAP-21`·`25`·`26`·`71`·`72`·`74`), `PTH-12` 정착민 `exitBlocked` 채움 — 상태: `1A` 명세 / **✅ `PR-R` 2단계 구현 (2026-12-14)** — `MAP-70`~`74`(`structureHealth.ts`: 희소 `structureHp` · 파괴 → 잔해 · 수리 · 지붕 지지 마스크 · 붕괴 · 진영별 통행 `getTileTraversal`, `construction.ts` `roofUnsupported`) · `PTH-09`~`12`(`pathfinding.ts` 나가기 금지 비트 · 강연결 성분, `flowField.ts`, `regionGraph.ts` `canReachRegion`) 구현 / **`PR-R` `1A` 개정 (2026-12-13, [`OQ-336`](OPEN_QUESTIONS.md#oq-336) S1 · 추가 결정 2026-12-13)** — **구조물 체력**(`MAP-20`·`50`·`56` 레지스트리 `maxHp` · **`MAP-70`~`71` 신설** — 손상 희소 기록 `structureHp` · 피해 · 파괴 → 잔해 `MAP-57`), **지붕 지지**(**`MAP-72`·`73` 신설** — 받침 6칸 · 지정 거부 `roofUnsupported` `MAP-21` · 붕괴), **진영별 칸 통행 분류**(**`MAP-74` 신설** — 문은 정착민 통행 · 적은 부숴야 통과), **길찾기 v2**(§11 `PTH-06` 개정 · **`PTH-09`~`12` 신설** — 한쪽 방향 길 `exitBlocked` · 지역 = 강연결 성분 · 지역 그래프 · 진영별 격자). 계약·설정·테스트 `1B`, 구현 2단계 / **✅ `PR-W3-2A` 2단계 구현 완료 (2026-12-09)** — `MAP-20`·`26`·`50`·`56`~`58` 구현(렌더는 자리표시 — `PR-W3-3`), 잔해 `MAP-57`은 습격 뒤 유지 · 해체 지정 수동 철거(습격 중 작업 보류) / **`PR-W3-2A` `1A` 개정 (2026-12-08)** — 방어 구조물 3종(토낭 · 강화 방호벽 · 사격 단상, **`MAP-56` 신설**) · 전투 잔해 오브젝트 `debris`(**`MAP-57` 신설**, `OQ-317`) · 경보 레이더 설비 `alarmRadar`(**`MAP-58` 신설**, `OQ-307`) · 전투 사물함 **2×4 회전 가능**(`MAP-50`, 디렉터 2026-12-08) · 폐허 해체 직물 산출(`MAP-26`, `OQ-325`) · 구조물 연구 해금·방어 플래그(`MAP-20`) — `1B` 계약·설정·테스트, 렌더·UI는 최소 자리표시(디렉터 2026-12-08 — 비주얼 전담 단계 분리) / **2단계 구현 (PR-W3-0, 2026-12-07)** — `MAP-01`·`03`~`19`·`40` 협곡 맵 13단계 생성기(`generateMap` — `layout = 'mountainEast'`·`CanyonMeta`), `PTH-08` 흐름장(`computeFlowField`), `bedrock` 렌더 구현. 10시드 불변식·`MAP-06` 바깥 언덕 개수 하한은 `[T]` 조정 없이 통과 / **`1B` 보정 (PR-W3-0, 2026-12-07)** — 디렉터 1A 검수 확정: 바위 돌출부 **비대칭 1+1**(1번 서쪽 = 채굴 가능 `rockHill`, 2번 동쪽 = 파괴 불능 `bedrock`, `MAP-19` C · `MAP-18` C), Antigravity 검수 보강: 경계초소 **배치 중심 = 앞마당 `(x0 − ⌊apron/2⌋, yc)`**(`MAP-19` D — `mouthTile`은 `(x0, yc)` 유지). 계약·설정·테스트 커밋, 구현은 2단계 / **개정 (PR-W3-0 `1A`, 2026-12-07)** — 3주차 표준 맵 `160×120` **`mountain × east` 협곡 맵**([`OQ-316`](OPEN_QUESTIONS.md#oq-316) + 디렉터 2026-12-07 `/grill-me` 확정): 새 게임 = 협곡 맵 단일 모드(`MAP-01`·`04`), 8번째 자연 오브젝트 **`bedrock`**(파괴 불능, `MAP-03`), 외곽 `bedrock` 띠(도메인 워핑 2D FBM + 코너 라운딩, 두께 7~20)·안쪽 3칸 채굴 사면(**`MAP-18` 신설**), 동쪽 가로 협곡·바위 돌출부 2곳·기지 쪽 초입 구문명 경계초소 폐허·`CanyonMeta`(**`MAP-19` 신설**), 해치 기준점 `x ≈ 0.41W`(`MAP-05`), 원거리 궤도 송전 지점 밴드 `[T 40~50]`·협곡 밖 보장(`MAP-10`), `rockFloor` 분모 = 플레이 가능 평지(`MAP-11`), 외곽 암반과의 공존(`MAP-06`~`09`·`12`·`14`), 협곡 입구 단일 연결·실외 유입(`MAP-13`·`40`), 맵 배치 메타 `layout`·`canyon`(§3, Save v10 = [`world.md`](world.md) `WLD-95`), **흐름장 `computeFlowField`(§11 `PTH-08` 신설)** — 계약·설정·테스트는 `1B`, 구현은 2단계. 세부 해석 목록은 [`OQ-316`](OPEN_QUESTIONS.md#oq-316) '해석(PR-W3-0 1A)' / **이전 개정 (W2-4 `1A`, 2026-12-05)** — 연구 해금 검증 위치 확정: `requiredResearch` 검증·`researchLocked` 거부는 **맵이 아닌 월드 명령 전단**(`src/sim/world/commandMap.ts`, [`world.md`](world.md) `WLD-115`)에서 한다. `src/sim/map`은 연구 도메인을 import하지 않으며 `MAP-53` 거부 사유 7종은 그대로다(`MAP-50`·`53`, §2 `ARCH-01`) / **이전 개정 (설정 동기화, 2026-12-05)** — 후반 고정형 발전원 설정 변경(상위 기획서 확정): 1×1 고정 발전원 → **2×2 궤도 송전 지점**(`orbitalBeamNode`, `MAP-03`·`04`·`10`·`11`·`21`), 발자국 조회 `getOrbitalBeamNodeFootprints`(`MAP-16`), 후반 `orbitalReceiver`·연구·M5 송신탑 기준 문구(`MAP-17`, 3~4주차 범위 — 미구현), Save v8 이관(`WLD-88`) / **이전 개정 (2주차 W2-2, 2026-12-03)** — 베리 덤불 `[채집]` 지정(`forage`, `MAP-24`·`26`), 구역 설정 교체 `setZoneSettings`(`MAP-62`), `OQ-126` 결정 반영(`MAP-60`) — 디렉터 W2-2 지시 / **이전 개정 (W2-0)** — 설비·가구 정규화 표(`buildingsById`)·전선 레이어·변경 깃발 세분화(`dirtyFlags`)·TypedArray 파생 캐시·구역(`zonesById`) 계약 추가(`MAP-28`, `MAP-42`, `MAP-50`~`55`, `MAP-60`~`61`, 디렉터 W2-0 지시) / 160×120(4:3)·발전 거점 가장자리 여백 12칸(PR-D) / 동심원 3구역·유기적 언덕·폐허 군락·발전 거점 거리 계층(PR-B)은 디렉터 확정, 세부 `[T]` 값은 Claude 제안(디렉터 확정 대기) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 1 (맵·지형 레이어·바위 언덕·궤도 송전 지점(2026-12-05 기획서 개정)·쉘터 해치·폐허), 3-1 (자원), 3-2 (건축·방), 3-6 (0티어 벽·문·바닥·지붕), 6-4 (층별 배열·4방향 A*, 56×56 → 128×128(PR-B) → 160×120(PR-D) 디렉터 개정), 6-5 (1주차 통과 기준) |
| 코드 | `src/sim/map/` (계약 `types.ts`, 테스트 `map.test.ts`), `src/sim/pathfinding/` (계약 `types.ts`, 테스트 `pathfinding.test.ts`), 설정 `src/data/mapConfig.ts`, `src/data/buildConfig.ts`, `src/data/movementConfig.ts` |
| 관련 미결 질문 | 결정 완료: [`OQ-105`](OPEN_QUESTIONS.md#oq-105), [`OQ-106`](OPEN_QUESTIONS.md#oq-106), [`OQ-109`](OPEN_QUESTIONS.md#oq-109), [`OQ-016`](OPEN_QUESTIONS.md#oq-016), [`OQ-120`](OPEN_QUESTIONS.md#oq-120)(전도), [`OQ-122`](OPEN_QUESTIONS.md#oq-122)(벽 삽입형), [`OQ-125`](OPEN_QUESTIONS.md#oq-125)(축전기 해금), [`OQ-126`](OPEN_QUESTIONS.md#oq-126)(적치 필터·묶음 상한·해치, W2-2 반영) / 3주차 결정 · PR-W3-0 `1A` 반영: [`OQ-316`](OPEN_QUESTIONS.md#oq-316)(협곡 맵 · Save v10) / 흐름장(`PTH-08`)을 공용 기반으로 쓰는 3주차 결정: [`OQ-317`](OPEN_QUESTIONS.md#oq-317)(접촉식 폭파 — 경로 차단 판정), [`OQ-328`](OPEN_QUESTIONS.md#oq-328)(적 압박 2타일 전진), [`OQ-306`](OPEN_QUESTIONS.md#oq-306)(정문 검증 × 협곡 폭) |

---

## 1. 범위

- **포함:** 160×120 타일 격자와 좌표, **(PR-W3-0) `mountain × east` 협곡 맵 단일 생성 모드와 맵 배치 메타(`layout`·`canyon`)**, 해치 기준 동심원 3구역, 지형 2종, 자연 오브젝트 **8종**(PR-W3-0 `bedrock` 추가) 레지스트리, 시드 맵 생성(**외곽 `bedrock` 띠·안쪽 3칸 채굴 사면·동쪽 가로 협곡·초입 경계초소 폐허(PR-W3-0)**·유기적 바위 언덕·암석 바닥 번짐·폐허 군락·거리 계층 2×2 궤도 송전 지점 3개·쉘터 해치 1개·통로 폭 3칸 보장), 폐허 군락 조회, 건설 구조물 5종 레지스트리(벽·문·바닥·지붕·전선), **설비·가구 12종 레지스트리와 다중 타일 설비 표(W2-0)**, 청사진 배치·취소·Undo(구조물·설비 공통), 채굴·벌목·폐허 해체·철거 지정, 수확·완공 시 맵 변경, **변경 깃발 3종(W2-0)**, 통과/이동 배율 판정, 방(실내) 판정, **구역(창고·재배, W2-0)**, 4방향 경로탐색과 **다중 목표 흐름장(`PTH-08`, PR-W3-0)**(§11), **(`PR-R`) 구조물 체력 · 피해 · 파괴(`MAP-70`·`71`) · 지붕 지지(`MAP-72`·`73`) · 진영별 칸 통행 분류(`MAP-74`) · 길찾기 v2(한쪽 방향 길 · 강연결 지역 · 지역 그래프 — `PTH-09`~`12`)**.
- **제외 (다른 도메인 소관):** 누가 언제 일하는가·예약·운반·바닥 아이템·창고 → `WLD` ([`world.md`](world.md)). 전력망 계산·차단(`W2-1`, `PWR`), 온도용 실내의 열 계산(`W2-1`, `TMP`), 연구 해금 검증(`W2-4`), 구역 운반·재배 로직(`W2-2`) → 2주차 각 도메인. 안전 구역(대피령) 실내 정의 → `ORD-4x`(`OQ-016`: 별도 정의 유지). 벽 재질 3종(목재/석재/강철)·내구도·정문 → 후속 주차. 궤도 송전 지점 위 후반 설비 `orbitalReceiver`·연구 `궤도 수신 발전`·M5 `초고출력 송신탑` → 3~4주차(`MAP-17`에 기준 문구만, 이번 범위 미구현). **(PR-W3-0)** 흐름장의 월드 캐시 연결·목표 집합·재계산 시점과 적 이동·압박(`OQ-328`), 접촉식 폭파·전투 잔해·자연 오브젝트 전투 파괴 여부(`OQ-317`), 정문 검증(`OQ-306`) → 3주차 `CMB`. 프롤로그 연출(`OQ-324`) → 4주차 `STY`. `bedrock` 렌더·표시명은 `src/render`·`src/ui` 카탈로그(이 명세는 키만).
- **경계 입력:** `mapGen` 시드 PRNG 상태(`WLD-01`), 설정 3종.
- **경계 출력:** `MapState`(평면 JSON), 수확 산출물(`ResourceAmounts`), 취소된 청사진의 투입 자원, 방 목록, 통과·속도 배율.

## 2. 적용 아키텍처 패턴

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/map/*`는 `./types`, `../rng`, `../pathfinding/types`, `../items/types`(W2-0: 품목·범주 ID) 외 import 없음. **W2-4: `../research`(공개 함수·`types` 모두) import 금지** — 연구 해금 검사는 월드 명령 전단(`WLD-115`)의 책임이고, 맵은 `requiredResearch`를 읽지도 않는다(`arch.test.ts` 규칙 추가는 `1B`). `src/sim/pathfinding/*`는 `./types` 외 import 없음(**PR-W3-0 흐름장 `PTH-08` 포함**) |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 맵은 정착민·아이템·예약을 모른다. 경로탐색은 `PathGrid`(통과 여부·진입 비용)만 받는다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·구조적 공유 | 바뀐 레이어 배열만 새로 복사한다(`MAP-29`). 청사진·지정 변경은 격자 배열을 복사하지 않는다 |
| [`ARCH-05`](../ARCHITECTURE.md) 시드 PRNG | 맵 생성의 모든 난수는 `mapGen` 스트림 1개만 사용(`MAP-04`) — **PR-W3-0:** 외곽 띠 노이즈 격자값·협곡 세로 중심·돌출부·사면 광맥·경계초소 잔해 포함(§7) |
| [`ARCH-09`](../ARCHITECTURE.md) 4방향 A* · 흐름장 · Dirty | 이웃 순서 `상(y-1) → 좌(x-1) → 우(x+1) → 하(y+1)` 고정. 지형·오브젝트·구조물·설비 변경만 `dirtyFlags`(`nav`/`room`/`power`, `MAP-28`)를 켠다. **PR-W3-0:** 흐름장(`PTH-08`) = 다중 목표 Dijkstra 1장, 다음 칸 동률은 같은 이웃 순서로 고정 — 재계산은 `dirtyFlags.nav` 때만(월드 연결은 3주차 `CMB`, 매 틱 재계산 금지) |
| [`ARCH-10`](../ARCHITECTURE.md) Flood Fill | 방 판정(`MAP-40`)·연결 영역(`PTH-06`)은 row-major + 4방향 고정 순서. **PR-W3-0:** 외곽 `bedrock` 섬 제거·구멍 메우기·사면 고립 포켓 메우기(`MAP-18`)도 같은 4방향 Flood Fill |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | 저장 레이어는 배열(`null` 허용)·평면 Record. `Map`/`Set`/`undefined`/`Infinity` 금지. 저장하지 않는 파생 캐시(`roomIdByTile`, `buildingIdByTile`)는 `Int32Array`(`MAP-42`). **PR-W3-0:** `layout`·`canyon`(`CanyonMeta` — 정수·정수 배열만)은 저장, 흐름장(`Float32Array`·`Int32Array`)은 저장하지 않는 파생값 |
| [`ARCH-16`](../ARCHITECTURE.md) 좌표계 | 지형·건물·방은 정수 타일 `(0..W-1, 0..H-1)`. 이동 유닛의 연속 좌표는 `WLD` |
| [`ARCH-17`](../ARCHITECTURE.md) 키 전용 | 거부 사유·종류는 식별자 키만 반환(`'naturalObject'` 등). **PR-W3-0:** `bedrock`의 표시명·아이콘은 카탈로그(`src/ui/i18n/ko.ts`·`src/ui/icons.ts`) 키 `bedrock`으로만 |
| [`ARCH-18`](../ARCHITECTURE.md) 데이터 주도 | 오브젝트 **8종**(PR-W3-0 `bedrock`)·구조물 5종·설비 12종은 `mapConfig.objects`·`buildConfig.structures`·`buildConfig.buildings` 표의 속성만 읽는다. ID별 `if` 분기 금지 — `bedrock`의 통과 불가·지정 불가·건설/구역 거부·방 경계는 `passable: false`·`harvest: null` 속성에서 자동으로 따라온다(`MAP-03`). 생성기가 `bedrock`·사면을 **놓는** 단계(`MAP-18`·`19`)만 ID를 쓴다 |

## 3. 최소 상태 계약

> 정식 정의: `src/sim/map/types.ts`, `src/sim/pathfinding/types.ts`.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `MapState.width` / `height` | 격자 크기 | 타일 | 저장 |
| `MapState.terrain[i]` | 지형 `soil` 일반 토양 / `rockFloor` 암석 바닥 | `i = y * width + x` | 저장 |
| `MapState.objects[i]` | 자연 오브젝트 ID(8종, `MAP-03` — PR-W3-0 `bedrock` 추가) 또는 `null` | — | 저장 |
| `MapState.layout` | 맵 배치 `'mountainEast'`(PR-W3-0 협곡 맵 — 새 게임 전부, `MAP-01`) / `'legacy'`(v1~v9 세이브에서 이관된 평지 맵). 맵 함수는 이 값을 읽지 않는다(기록·UI·3주차 도메인용) | — | 저장 (v10~, 구 세이브 = `'legacy'` — `WLD-95`) |
| `MapState.canyon` | 협곡 메타 `CanyonMeta { entry: 'east', x0, x1, y0, y1, mouthTile, entranceTiles }`(`MAP-19` F) 또는 `null`(`legacy`) | 타일 좌표(양끝 포함)·타일 인덱스 | 저장 (v10~, 구 세이브 = `null`) |
| `MapState.structures.{building,floor,roof,wire}[i]` | 완공된 구조물 ID 또는 `null` (레이어 4개, `wire` = W2-0 전선 `MAP-55`) | — | 저장(희소 Record) |
| `MapState.buildingsById[id]` / `nextBuildingSeq` | 완공 설비·가구 `{ id, kind, anchorTile, rotation, enabled, state }` / 다음 id(1부터) (`MAP-51`) | — | 저장 (v4~) |
| `MapState.buildingIdByTile` | 타일 → 설비 id(`-1` 없음) `Int32Array` (`MAP-52`) | — | 파생(세이브 제외, 로드 시 `computeBuildingIdByTile`) |
| `MapState.zonesById[id]` / `nextZoneSeq` | 구역 `{ id, kind, tiles, …설정 }` / 다음 id(1부터) (`MAP-60`) | 타일 인덱스 오름차순 | 저장 (v4~) |
| `MapState.blueprints[key]` | 청사진(종류·`rotation`·투입 자원·작업 진척). key = `"<layer>:<i>"`, 설비는 `"building:<anchor>"` (`MAP-53`) | 자원 개수, 작업량 | 저장 |
| `MapState.designations[key]` | 지정(종류·작업 진척). key = `"<i>"`. **(`PR-AC`) 선택 `autoClear: true`** = 청사진 때문에 저절로 내려진 식물 없애기 지정(`MAP-82`) — 없으면 사람이 내린 지정 | 작업량 | 저장 (`autoClear` v13~, 키 없는 v13 세이브 = 사람 지정) |
| `MapState.ruinParts[key]` | 폐허 타일의 사전 추첨된 부품 수(> 0인 타일만) | 개 | 저장 |
| `MapState.ruinClusterByTile[key]` | 폐허 타일의 군락 id(`MAP-08`, `MAP-15`). 키 = 폐허 타일 전체 | `0, 1, …` | 저장 (이 필드가 없는 1주차 v1 세이브는 로드 시 백필 — `WLD-82`) |
| `MapState.hatchIndex` / `orbitalBeamNodeAnchors` | 쉘터 해치 1개 / 2×2 궤도 송전 지점 3개의 **좌상단 앵커** 타일(근·중·원 밴드 순, `MAP-10`) | 타일 인덱스 | 저장 (v8~, v7 이하는 `WLD-88`로 이관) |
| `MapState.lastPlacement` | 마지막 배치 명령으로 놓인 청사진 key (Undo 1단계) | — | 저장 |
| `MapState.dirtyFlags` | 변경 깃발 `{ nav, room, power }` (`MAP-28`, W2-0에서 `gridDirty` 대체) | 불리언 3개 | 저장 |
| `MapState.roomIdByTile` / `rooms` | 방 판정 캐시(`MAP-40`). 실외·경계 타일 = `-1`. `roomIdByTile`은 `Int32Array`(`MAP-42`) | — | 파생(세이브 v2에서 제외, 로드 시 재계산 — `WLD-81/82`) |
| `MapState.facingByTile[key]` (`PR-S` S2) | **완공 방벽 · 성문 칸의 바깥 방향 마스크**(`MAP-76`). key = `String(i)`, 값 = 비트 `N 1 · E 2 · S 4 · W 8`(`kit/wall` 연결 비트와 같은 순서). 방벽 · 성문이 아닌 칸에는 항목이 없다 | `0..15` 정수 | 저장 (v13~, [`world.md`](world.md) `WLD-98`) |
| `Blueprint.facing` (`PR-S` S2) | 방벽 · 성문 청사진의 바깥 방향 마스크(`MAP-76`·`77`) — 완공 때 `facingByTile`로 옮긴다. 다른 청사진에는 없다 | `0..15` 정수 | 저장 (v13~) |
| `MapState.structureHp[key]` (`PR-R`) | **손상된** 구조물·설비의 현재 체력(`MAP-70`). key = `building` 레이어 구조물의 칸 / 설비의 기준 칸(`String(i)`). 없으면 최대 체력 | `0 < hp < maxHp` | 저장 (v12~, [`world.md`](world.md) `WLD-97`) |
| `PathGrid` | `passable[i]`, `moveCost[i]`(진입 비용 > 0), **(`PR-R`) 선택 `exitBlocked[i]`**(나가기 금지 방향 4비트 `PTH-09`) | — | 파생(월드가 Dirty 시 재생성) |
| `RegionGraph` (`PR-R`) | `computeRegionGraph` 결과 `{ regionCount, successorStart: Int32Array, successors: Int32Array }`(지역 사이 한쪽 방향 간선, `PTH-11`) | 지역 라벨 | 파생(저장 안 함) |
| `FlowField` (PR-W3-0) | `computeFlowField` 결과 `{ width, height, distance: Float32Array, nextTile: Int32Array }`(`PTH-08`) | 진입 비용 합(도달 불가 `Infinity`) / 타일 인덱스(목표·도달 불가 `-1`) | 파생(저장 안 함) |

## 4. 규칙

### 4-1. 격자와 레지스트리

- **`MAP-01` 격자·좌표** — 맵은 `width × height` **`[T 160 × 120]`(4:3, 19,200타일, 디렉터 확정 PR-D 2026-12-02 — PR-B의 128×128에서 개정)** 타일이다. 타일 `(x, y)`의 인덱스는 row-major `i = y × width + x`이고, 타일은 연속 좌표 `[x, x+1) × [y, y+1)`을 덮으며 중심은 `(x + 0.5, y + 0.5)`다. 모든 레이어는 길이 `width × height` 배열이다.
  - **PR-W3-0 — 협곡 맵 단일 모드:** 새 게임의 맵은 전부 **`mountain × east` 협곡 맵**(지형 조합 `mountain` × 적 진입 방향 `east`, `layout = 'mountainEast'`)으로 만든다 — 크기 `160×120`은 그대로다(`MAP-04`·`18`·`19`). 평지 배치(`layout = 'legacy'`, `canyon = null`)는 v1~v9 세이브를 불러올 때만 존재하며([`world.md`](world.md) `WLD-95`), `generateMap`은 평지 배치를 더 만들지 않는다. 다른 맵 함수(건설·지정·통과·방·구역)는 `layout`을 읽지 않고 두 배치에서 같은 규칙으로 동작한다(`ARCH-18`).
  - 출처: `GDD §1`("56×56 기준으로 시작해 MVP 테스트 중 조정" → 디렉터 조정 128×128(PR-B) → 160×120(PR-D: 가로 모바일 화면비 4:3, 전략 줌 가로폭 맞춤 `UX-04`)), `GDD §6-4`, `ARCH-16`, `OQ-316`(PR-W3-0: `160×120` `mountain × east`), 디렉터 2026-12-07 `/grill-me`(새 게임 = 협곡 맵 단일 모드) · 상태: 구현 (`toIndex`, `toTilePos`, `blueprintKey`) / PR-W3-0 단일 모드 구현 (`generateMap` 협곡 맵, PR-W3-0 2단계)
- **`MAP-02` 지형 2종** — `soil`(일반 토양: 농사·건축 가능), `rockFloor`(암석 바닥: 자연 암반 지대 + 바위 언덕·광맥 채굴 후 노출). 1주차에서 지형은 이동 배율(`MAP-31`) 외 규칙에 쓰이지 않는다.
  - 출처: `GDD §1` · 상태: 구현 (config `src/data/mapConfig.ts`)
- **`MAP-03` 자연 오브젝트 레지스트리** — **8종** `rockHill` 바위 언덕 · `steelVein` 강철 광맥 · `ruin` 구문명 폐허 · `tree` 야생 나무 · `berryBush` 야생 베리 · `orbitalBeamNode` 궤도 송전 지점 · `shelterHatch` 쉘터 해치 · **`bedrock` 외곽 기반암(PR-W3-0)**. 속성은 `mapConfig.objects.<id>`의 `passable`(통과 가능)과 `harvest`(지정 종류·작업량·산출, 없으면 `null`)뿐이다. 1주차 초기값: 바위·광맥·폐허는 통과 불가, 나머지는 통과 가능. 해치·궤도 송전 지점은 `harvest: null`(베리 채집은 W2-2 `forage`). **`bedrock` = 디렉터 확정 `passable: false`·`harvest: null`**(지형 `rockFloor` 위에만 놓인다).
  - **`bedrock` 연동 — 속성에서 자동(ID 분기 금지, `ARCH-18`):** 통과 불가(`MAP-30`) → 이동·경로 차단, 구역 `impassable`(`MAP-61`) / 오브젝트 있음 → 청사진·설비 `naturalObject`(`MAP-21`·`53`) / `harvest: null` → `mine`·`chop`·`deconstruct`·`forage` 지정 모두 `invalidTarget`(`MAP-24`) = **채굴·해체로 없앨 수 없다(파괴 불능)** / 통과 불가 오브젝트 → 방 경계(`MAP-40`) / 세이브 `objects` RLE 값 1종 추가([`world.md`](world.md) `WLD-81`·`95`). 맵 함수 중 오브젝트를 지우는 것은 수확 완료(`MAP-26`)뿐이므로 `bedrock`은 생성 뒤 바뀌지 않는다(변경 깃발도 켜지 않는다).
  - **전투 파괴 불가:** 3주차 접촉식 폭파·피해(`OQ-317`)는 자연 오브젝트를 대상으로 삼지 않는다는 전제를 `CMB` 명세에 둔다(`해석(PR-W3-0 1A)` — `CMB 1B`에서 확인, 필요하면 오브젝트 표에 파괴 가능 속성을 그때 추가). **다중 타일 자연 오브젝트는 궤도 송전 지점 1종뿐**이다: 2×2 발자국 4칸 **모두** `objects[i] = 'orbitalBeamNode'`로 기록하므로(`MAP-10`) 타일 단위 규칙(건설 차단 `MAP-21`·`53`, 암석 번짐 `MAP-11`, 식생 `MAP-12`, 통과 `MAP-30`)이 4칸 전체에 그대로 적용된다. 위치·크기는 `orbitalBeamNodeAnchors`(앵커)와 `MAP-16` 발자국 조회로 읽는다.
  - 출처: `GDD §1`, `ARCH-18`, `해석(이 PR)`(통과 여부·베리 채집 시점), `OQ-316`(파괴 불능 `bedrock`), 디렉터 2026-12-07 `/grill-me`(`bedrock` = 자연 오브젝트 `MapObjectId`·`passable: false`·`harvest: null`·데이터 주도 연동) · 상태: 구현 (config `src/data/mapConfig.ts`) / PR-W3-0 `bedrock` 구현 (설정 데이터 주도 · 렌더 `drawBedrock`, PR-W3-0 2단계)

### 4-2. 맵 생성 (`generateMap`)

- **`MAP-04` 결정론·생성 순서** — 맵 생성은 `mapGen` 스트림 1개만 소비한다. 같은 시드와 같은 설정이면 결과(맵 + 반환 PRNG 상태)가 100% 같고, 입력 PRNG 상태는 바뀌지 않는다. **단계 순서는 고정이다(PR-W3-0 협곡 맵 13단계):** ① 전부 `soil`·오브젝트 없음 → ② 외곽 `bedrock` 띠(`MAP-18` A: 두께장 → 섬 제거 → 구멍 메우기) → ③ 동쪽 협곡(`MAP-19` A~C: 세로 중심 → 협곡 벽 → 통로 → 바위 돌출부 2곳) → ④ 채굴 사면(`MAP-18` B: 사면 → 사면 광맥 → 고립 포켓 메우기, 여기서 플레이 가능 평지 `P` 확정) → ⑤ 쉘터 해치(`MAP-05`) → ⑥ 초입 경계초소 폐허 군락(`MAP-19` D, 군락 id `0`) → ⑦ 바위 언덕(`MAP-06`, 구역 순 `inner → middle → outer`) → ⑧ 강철 광맥(`MAP-07`) → ⑨ 구역 폐허 군락(`MAP-08`, 구역 순 `inner → middle → outer`, id `1`부터) → ⑩ 궤도 송전 지점(`MAP-10`, 근 → 중 → 원) → ⑪ 암석 바닥 번짐(`MAP-11`) → ⑫ 식생(`MAP-12`) → ⑬ 폐허 부품 사전 추첨(`MAP-08`, 경계초소 잔해 포함 모든 폐허 타일). 결과 맵의 `layout = 'mountainEast'`, `canyon` = `MAP-19` F 메타. 생성 직후 `dirtyFlags` 3종 모두 `true`(`MAP-28`), `lastPlacement = []`, 청사진·지정 없음, `roomIdByTile` 전부 `-1`·`rooms = []`.
  - **폐기:** PR-W3-0 전 9단계 순서(① 초기화 → ② 해치 → ③ 언덕 → ④ 광맥 → ⑤ 폐허 → ⑥ 궤도 송전 지점 → ⑦ 번짐 → ⑧ 식생 → ⑨ 부품). 같은 시드라도 PR-W3-0 전후 맵은 다르다(구 세이브는 저장된 맵을 그대로 쓴다 — `WLD-95`).
  - 출처: `ARCH-05`, `해석(1주차 PR)`(단계 순서), 디렉터 지시(PR-B: 구역·군락·거리 계층), `OQ-316`·디렉터 2026-12-07 `/grill-me`(협곡 맵 단일 모드 · 외곽 띠·사면·협곡·경계초소), `해석(PR-W3-0 1A)`(13단계 순서 — 외곽 암반을 먼저 만들고 그 위에 기존 내부 생성을 얹는다 · 경계초소를 구역 군락보다 먼저 놓아 존재 보장) · 상태: 구현 (`generateMap`) / PR-W3-0 13단계 구현 (PR-W3-0 2단계)
- **`MAP-18` 외곽 `bedrock` 띠 · 안쪽 3칸 채굴 사면 (PR-W3-0)** — 맵 4면 외곽을 파괴 불능 `bedrock`(`MAP-03`) 띠가 두르고, 그 안쪽 3칸이 채굴 가능한 사면이다. 둘을 합쳐 **외곽 암반**이라 한다.
  - **A. `bedrock` 띠 (생성 ②):** 타일마다 **둥근 사각형 가장자리 거리** `e(x, y)`(§5 — 모서리 반경 `bedrock.cornerRadius` `[T 28]`의 **코너 라운딩**)와 **두께장** `T(x, y) = thickness.min + (thickness.max − thickness.min) × n(x, y)`(두께 `bedrock.thickness` 디렉터 확정 `[F 7~20]`, `n` = **도메인 워핑 2D FBM** 값 노이즈 `∈ [0, 1)`, §5)를 구해 `e < T`인 타일을 `bedrock`으로 놓는다(지형 `rockFloor`). 노이즈 격자값은 전부 `mapGen`에서 뽑는다(§7). 이어서 ⓐ **섬 제거:** 맵 가장자리 타일과 4방향으로 이어지지 않은 `bedrock`은 지운다(`soil`로 되돌림) ⓑ **구멍 메우기:** 맵 중심 타일 `(⌊W/2⌋, ⌊H/2⌋)`과 4방향으로 이어지지 않은 비`bedrock` 타일은 `bedrock`으로 채운다(`ARCH-10`).
    - 귀결(테스트로 검증, 협곡 `MAP-19`이 바꾼 칸 제외): `e < thickness.min`이면 반드시 `bedrock`, `e ≥ thickness.max`이면 절대 `bedrock`이 아니다 — `T ∈ [min, max)`이고 ⓐ는 `e ≥ min`인 칸만 지우며(`e < min` 띠는 그대로 가장자리와 이어짐) ⓑ는 `e < max`인 칸만 채우기 때문(`e ≥ max` 영역은 맵 중심을 포함한 하나의 연결 영역). `bedrock` 전체는 가장자리와 이어진 4방향 연결 덩어리이고 평지 쪽에 갇힌 구멍이 없다. 맵 모서리 근처 띠의 안쪽 경계는 둥글다(코너 라운딩 — `cornerRadius > thickness.max`, 설정 전제).
  - **B. 채굴 사면 (생성 ④, 협곡 다음):** 오브젝트가 없고 **협곡 영역 `C`(`MAP-19` E) 밖**이며 어떤 `bedrock` 타일과 체비셰프 거리 `≤ slope.width` 디렉터 확정 `[F 3]`인 타일 = **사면**. 사면은 전부 `rockHill`(지형 `rockFloor`)로 놓고, 이어서 **간헐적 강철 광맥** `slope.veins.count` `[T 8 (6~10)]`개를 뽑는다: 패치마다 사면 타일 목록(row-major)에서 중심 1개를 정수 균등 추첨하고, 그 중심과 체비셰프 거리 `≤ slope.veins.radius` `[T 1]`인 **사면 타일만** `steelVein`으로 바꾼다(패치 겹침 허용 — 추첨은 소비). 마지막으로 **고립 포켓 메우기:** 오브젝트 없는 타일 중 맵 중심 타일과 4방향으로 이어지지 않은 타일을 `rockHill`(지형 `rockFloor`, 사면)로 채운다 — 띠의 좁은 만(bay) 입구가 사면으로 막혀 생긴 갇힌 평지가 남지 않는다(`MAP-13`).
    - 사면의 `rockHill`·`steelVein`은 내부 언덕·광맥과 **같은 오브젝트**다(채굴 작업량·산출 `MAP-03`·`25`·`26` 동일). 사면을 표시하는 별도 레이어·필드는 저장하지 않는다. 사면을 채굴하면 `rockFloor` 평지가 드러나고, 그 너머 `bedrock`은 지정할 수 없다.
  - **C. 외곽 암반 · 플레이 가능 평지 `P`:** 외곽 암반 = `bedrock` + 사면(사면 광맥·포켓 메우기 포함) + **협곡 서쪽 돌출부 `rockHill`**(`MAP-19` C — `1B` 보정, 협곡 벽에 붙은 채굴 가능 암반). 생성 직후 외곽 암반은 **`bedrock` 타일을 포함하는 통과 불가 오브젝트의 8방향 연결 성분**과 같다(내부 지물은 `MAP-09`로 외곽 암반과 체비셰프 4칸 이상 떨어져 이 성분에 붙지 않는다 — 테스트는 이 성질로 사면을 식별한다). **플레이 가능 평지 `P`** = 생성 ④가 끝난 시점에 외곽 암반이 아닌 모든 타일(협곡 통로·초입 앞마당 포함) — `MAP-11` 암석 바닥 비율의 분모다.
  - 출처: `OQ-316`(외곽 파괴 불능 `bedrock` 7~20칸 · 도메인 워핑 2D FBM `mapGen` · 안쪽 3칸 채굴 사면), 디렉터 2026-12-07 `/grill-me`(`bedrock` 자연 오브젝트 · 4면 외곽 · 코너 라운딩 · 사면 = `rockHill` + 간헐적 `steelVein` · 아래 지형 `rockFloor` · `rockFloor` 분모 = 플레이 가능 평지), `해석(PR-W3-0 1A)`(둥근 사각형 거리 · 두께장 보간 · 섬 제거/구멍 메우기 · 사면 = 체비셰프 3 · 사면 광맥 패치 · 고립 포켓 메우기 · 외곽 암반 식별 · `P` 확정 시점) · 상태: 구현 (`generateMap`, PR-W3-0 2단계)
- **`MAP-19` 동쪽 가로 협곡 · 초입 경계초소 폐허 · `CanyonMeta` (PR-W3-0)** — 맵 동쪽 가장자리(`x = W − 1`)를 가로로 뚫는 자연 협곡 1개가 외곽 암반을 지나는 **유일한 외부 진입로**다(진입 방향 `'east'`).
  - **A. 위치·크기 (생성 ③):** 폭 `w = canyon.width` 디렉터 `[T 11 (9~13)]`, 길이 `L = canyon.length` 디렉터 `[T 38 (36~40)]`. 세로 중심 `yc = ⌊H/2⌋ + nextInt(−canyon.centerYJitter, +canyon.centerYJitter)`(흔들림 디렉터 확정 `[F 6]` → 160×120에서 `y = 60 ± 6`, `mapGen` 1회). **통로** = `x0 ≤ x ≤ x1`, `y0 ≤ y ≤ y1`인 사각형, `x0 = W − L`, `x1 = W − 1`, `y0 = yc − ⌊(w − 1)/2⌋`, `y1 = y0 + w − 1`.
  - **B. 협곡 벽:** 통로 위·아래로 `canyon.wallThickness` `[T 8 (6~10)]`행씩(`x0 ≤ x ≤ x1` 열에서 `y0 − wallThickness ≤ y < y0`, `y1 < y ≤ y1 + wallThickness`)을 `bedrock`으로 놓는다(이미 `bedrock`이면 그대로) — 외곽 띠(7~20)보다 긴 협곡(36~40)의 양벽이 평지 쪽으로 내민 **암반 산괴**가 된다. 그다음 통로 전체의 오브젝트를 지우고 지형을 `rockFloor`(협곡 바닥)로 둔다. 통로는 외곽 띠를 관통해 `x = W − 1`까지 열린다.
  - **C. 바위 돌출부 2곳 (상·하 벽 엇갈림):** 개수 `canyon.protrusions.count` 디렉터 확정 `[F 2]`. 돌출 가능 열 구간 `[a, b] = [x0 + margin, x1 − margin]`(`canyon.protrusions.margin` `[T 6]` — 초입·입구 쪽은 전폭 유지), 가운데 `m = ⌊(a + b)/2⌋`. 1번 돌출부는 서쪽 절반 `[a, m]`, 2번은 동쪽 절반 `[m + 1, b]` 안에 들어가도록 시작 열을 각각 정수 균등 추첨(`mapGen`)한다. 1번이 붙는 벽은 `nextInt(0, 1)`(0 = 위 벽 `y0` 쪽, 1 = 아래 벽 `y1` 쪽) 1회, 2번은 반대 벽. 돌출부 = 그 벽에 붙은 `length` `[T 5 (4~6)]`열 × `depth` `[T 3 (2~4)]`행 사각형에 **돌출부별 오브젝트** `canyon.protrusions.objects[k]`(`k = 0` 1번 · `1` 2번, 지형 `rockFloor`)를 놓는다.
    - **비대칭 1+1 (디렉터 확정 `[F]`, `1B` 보정 2026-12-07 — 이전 "두 곳 모두 `bedrock`" 폐기):** **1번(서쪽 절반 · 기지 쪽) = 채굴 가능 `rockHill`**, **2번(동쪽 절반 · 외곽 쪽) = 파괴 불능 `bedrock`**(기준선 맵 지형 고정). 서쪽 돌출부는 협곡 벽 `bedrock`에 붙어 있으므로 생성 직후 **외곽 암반**(`MAP-18` C — `bedrock`을 포함하는 통과 불가 오브젝트의 8방향 연결 성분)에 들고 플레이 가능 평지 `P`에서 빠진다. 채굴(`mine`, 작업량·산출은 일반 `rockHill`과 같음 — `MAP-24`~`26`)하면 `rockFloor` 협곡 바닥으로 열려 그 열의 통로가 전폭 `w`가 된다. 동쪽 돌출부는 `harvest: null`이라 `invalidTarget`(`MAP-03`).
    - 귀결: 두 돌출부는 서로 다른 벽·겹치지 않는 열에 있어 생성 직후 어느 열에서도 통로의 열린 폭 `≥ w − depth`다(서쪽 돌출부를 채굴하면 그 열은 `w`). 설정 전제(설정 테스트): `w − depth > minPassageWidth`(통로 최소 폭 여유), 각 절반 구간 길이 `≥ length`, `objects.length = count`, 모든 돌출부 오브젝트는 통과 불가.
  - **D. 기지 쪽 초입 경계초소 폐허 (생성 ⑥):** 협곡이 평지로 열리는 목의 **초입 기준 타일** `mouthTile = (x0, yc)`에서 기지 쪽(서쪽) 앞마당으로 `⌊canyon.apron / 2⌋`칸 당긴 **경계초소 배치 중심** `outpostCenter = (x0 − ⌊canyon.apron / 2⌋, yc)`(기본 `(x0 − 3, yc)`, 협곡 영역 `C`의 앞마당 안 — **`1B` 보정 2026-12-07, Antigravity 검수 보강:** 중심을 `mouthTile`에 두면 잔해가 협곡 벽 `bedrock`과의 `MAP-09` 3칸 이격에 걸려 배치가 자주 실패한다. `CanyonMeta.mouthTile`(F)은 `(x0, yc)` 그대로)을 중심으로 **일반 `ruin` 군락 1개**를 `MAP-08` 2·3단계(잔해 수 `[F 3~5]` · 크기 `[T 1~2]` · 중심 ± `clusterRadius` · 하한 미달 되돌리기)로 놓는다 — 중심 고정, 구역 규칙·`clusterSpacing` 없음, 최대 `maxPlacementAttempts`회. 잔해 수용 조건은 `MAP-06` 4(오브젝트 없음 · 외곽 암반·같은 군락 잔해와 3칸 통로 `MAP-09` · 시작 공터 밖)이고, **협곡 영역 `C` 안에 놓여도 된다**(`C` 규칙의 유일한 예외). 성공하면 **군락 id `0`**(구역 군락은 `1`부터 — `MAP-08`)이며 해체·부품 사전 추첨(⑬)·군락 조회(`MAP-15`)·`[군락 전체 해체]`(`UX-10`)는 다른 군락과 똑같다. 지형은 바꾸지 않는다(통로 안 잔해는 `rockFloor`, 앞마당 잔해는 `soil` 위). 모든 시도가 실패하면 생략한다(10시드 테스트로 존재 고정).
    - **서사 (2026-12-07 정정):** 이 폐허는 **구문명 경계초소**의 흔적이다. 프롤로그는 외부 거점에서 패퇴한 뒤 이 쉘터로 정착하는 이야기이며(`OQ-324`, 4주차), 초입 폐허는 프롤로그에서 싸운 자리가 아니다.
  - **E. 협곡 영역 `C`** = 통로 + 초입 앞마당 = `{ (x, y) : x ≥ x0 − canyon.apron, y0 ≤ y ≤ y1 }`(`canyon.apron` `[T 6]`). `C` 안에는 사면(`MAP-18` B)·바위 언덕·강철 광맥·구역 폐허(`MAP-06`~`08`)·궤도 송전 지점(`MAP-10`)을 놓지 않는다 — 협곡 폭과 초입이 생성물로 좁아지거나 막히지 않는다. 통과 가능한 식생(`MAP-12`)과 경계초소 잔해(D)는 허용. 협곡 지형 자체인 돌출부(C — 서쪽 `rockHill` 포함)는 이 금지의 대상이 아니다.
  - **F. 메타 기록:** `map.canyon = { entry: 'east', x0, x1, y0, y1, mouthTile, entranceTiles }` — `mouthTile` = `(x0, yc)`의 타일 인덱스, `entranceTiles` = `x = W − 1`, `y0 ≤ y ≤ y1` 타일 인덱스 오름차순(맵 가장자리 입구 — `MAP-40` 실외 유입점이자 3주차 적 진입 칸). 평면 JSON(`ARCH-13`), 저장(`WLD-95`). 돌출부·벽 위치는 `objects`에 이미 있으므로 따로 저장하지 않는다.
  - 출처: `OQ-316`(동쪽 가로 협곡 폭 `[T 11]` × 길이 `[T 38 (36~40)]` · 바위 돌출부 2곳 · 초입 폐허), 디렉터 2026-12-07 `/grill-me`(폭 `[T 11 (9~13)]` · 세로 중심 `y = 60 ± 6` `mapGen` · 상·하 벽 엇갈림 · 통로 최소 폭 여유 · 기지 쪽 초입 = 구문명 경계초소 일반 `ruin` 군락 1곳 · 해체 가능·부품 사전 추첨 동일 · 메타 = 진입 방향·x/y 구간·초입 타일·입구 타일), `해석(PR-W3-0 1A)`(통로 좌표식 · 협곡 벽 산괴 두께 · 돌출부 = `bedrock` 사각형·절반 구간 배치·첫 벽 1비트 · 앞마당 `C` · 경계초소 = 중심 고정·군락 id 0 · 메타 필드) · 상태: 구현 (`generateMap`, PR-W3-0 2단계)
- **`MAP-05` 쉘터 해치 1개 + 시작 공터** — 해치는 정확히 1개, **해치 기준점** `(hcx, hcy) = (round(hatch.centerXRatio × W), ⌊H/2⌋)`에서 체비셰프 거리 `≤ hatch.centerRadius` `[T 4]` 안의 타일에 놓인다(x·y 각 `mapGen` 정수 균등 1회, 통과 가능). **PR-W3-0:** `centerXRatio` 디렉터 확정 `[F 0.41]` → 160×120에서 기준점 `(66, 60)`, 해치 `x ∈ [62, 70]`·`y ∈ [56, 64]` — 맵 중심보다 서쪽(동쪽 협곡과 거리 확보). (이전 기준점 = 맵 중심 `(⌊W/2⌋, ⌊H/2⌋)`, 폐기.) 해치에서 체비셰프 거리 `≤ hatch.clearRadius` `[T 6]`인 **시작 공터**에는 해치 외 오브젝트가 없고 지형은 전부 `soil`이다(첫 방 건설·초반 농사 부지 보장). 해치는 내장 초기 창고의 위치다(창고 내용은 `WLD-90`).
  - **설정 전제(설정 테스트):** 해치가 놓일 수 있는 모든 타일의 시작 공터가 **항상 평지 `A`**(§5 — 외곽 암반·협곡 영역이 될 수 없는 칸) 안에 든다. 그래서 외곽 암반·협곡은 공터를 침범하지 않는다.
  - 출처: `GDD §1`("지하 소형 쉘터 해치(시작 지점)", "초기 내장 창고"), 디렉터 지시(PR-B: 시작 공터 보장), `해석`(중심 반경·공터 크기·공터 토양), `OQ-316`·디렉터 2026-12-07 `/grill-me`(해치 `x ≈ 0.41W` · `y ≈ H/2 ± centerRadius` · 시작 공터 유지), `해석(PR-W3-0 1A)`(기준점 반올림식 · 항상 평지 전제) · 상태: 구현 (`generateMap`) / PR-W3-0 기준점 구현 (PR-W3-0 2단계)
- **`MAP-14` 동심원 3단계 공간 계층** — 모든 구역 판정은 **해치 타일 기준 유클리드 거리 제곱** `d² = (x − hx)² + (y − hy)²`(정수 연산)로 한다. `getMapZone(map, i, config)`:
  | 구역 | 조건 | 역할 (디렉터 확정) |
  |---|---|---|
  | `inner` 안쪽 | `d² ≤ innerRadius²` `[T 25]` | 초반 15일 정착·평지. 초반 생존 자원(식생·소형 암반 노두)·폐허 밀집, 시작 공터 보장. 큰 언덕 없음 |
  | `middle` 중간 | `innerRadius² < d² ≤ middleRadius²` `[T 35]` | 기지 확장·정문·전선권. 큼직한 천연 암반 언덕(천연 방벽·지형 읽기 퍼즐), 중거리 궤도 송전 지점, 폐허 군락 |
  | `outer` 바깥 | `d² > middleRadius²` (외곽 암반·협곡까지 — PR-W3-0 협곡 맵 기준 해치에서 서쪽 평지 끝 약 40~60칸 · 위아래 평지 끝 약 32~54칸 · 동쪽 협곡 초입 약 50~62칸) | 적 접근 여유 공간. 원거리 궤도 송전 지점, 외곽 암반, 폐허 군락 |
  - **PR-W3-0:** 구역 판정 식은 바뀌지 않으며 외곽 암반·협곡 칸에도 그대로 정의된다(생성 규칙 `MAP-06`~`10`이 그 칸을 피할 뿐). 해치 기준점이 서쪽으로 옮겨(`MAP-05`) 세 구역 모두 해치를 따라 움직인다.
  - 출처: 디렉터 지시(PR-B: 안쪽 반경 ~25~35 · 바깥 ~35~64), `해석(PR-B)`(경계값 25/35, 유클리드 거리 제곱·안쪽 경계 포함), `해석(PR-W3-0 1A)`(구역 식 유지 · 바깥 구역 = 외곽 암반까지) · 상태: 구현 (`getMapZone`, `generateMap`)
- **`MAP-06` 유기적 바위 언덕 (디렉터 개정)** — 기존 `4×4~7×7` 꽉 찬 직사각형 규칙은 **폐기**한다. 언덕은 **모서리가 깎인 유기적 암반 덩어리**(원판 + 로브 합집합)다. 구역 순서 `inner → middle → outer`로, 구역마다 개수 `[R rockHills.<zone>.count · 정수 균등 · mapGen · 1회]`를 뽑고 언덕마다 최대 `maxPlacementAttempts` `[T 200]`회 시도한다:
  1. 주 반지름 `r0 = nextInt(radius)`(`radius.min ≥ 2`), 중심 타일 `(cx, cy)`는 **그 구역 안**(`MAP-14`)에서 뽑는다.
  2. 로브 수 `L = nextInt(lobes)`. 로브마다 `ox, oy = nextInt(−(r0−1), r0−1)` 각 1회, `rk = nextInt(radius.min, r0)`. `ox² + oy² > r0²`이면 그 로브는 버린다(추첨은 소비).
  3. 모양 `S` = 주 원판 `(x−cx)² + (y−cy)² ≤ r0²`과 각 로브 원판 `(x−cx−ox)² + (y−cy−oy)² ≤ rk²`에 드는 타일의 합집합. 이어서 **구멍 메우기**: `S`의 바운딩 박스 안에서 `S`가 아닌 타일 중 바운딩 박스 바깥으로 (`S`를 지나지 않고) 4방향으로 나갈 수 없는 타일은 `S`에 넣는다(갇힌 빈 칸 없음 → `MAP-13`).
  4. 수용 조건: 모든 타일이 `MAP-09` 2(가장자리 여백)·3(시작 공터 밖)을 만족하고 오브젝트가 없으며, 이미 놓인 다른 통과 불가 지물 타일과 체비셰프 거리 `≥ minPassageWidth + 1`(`MAP-09` 1 — **PR-W3-0: 외곽 암반(`bedrock`·사면, `MAP-18`)도 지물 1개로 포함**). **PR-W3-0: 모든 타일이 협곡 영역 `C`(`MAP-19` E) 밖**(경계초소 잔해 `MAP-19` D만 예외 — 이 조건을 빼고 쓴다). **구역 규칙:** `inner` 언덕은 모든 타일이 `inner`, `middle` 언덕은 어떤 타일도 `inner`에 들어가지 않음(바깥쪽으로는 넘어가도 됨), `outer` 언덕은 모든 타일이 `d² > middleRadius²`.
  5. 수용되면 `S` 전체 = `rockHill`, 지형 `rockFloor`. 모든 시도가 실패하면 그 언덕은 건너뛴다.
  - 귀결(테스트로 검증): 바운딩 박스의 네 모서리 타일은 언덕이 아니다(`r ≥ 2` 정수 원판의 성질 → 직사각형 아님), 바운딩 박스 한 변 `≤ 4·r0 − 1`, 타일 수 `≥` 반지름 `radius.min` 원판 타일 수, 언덕 1개 = 8방향 연결 성분 1개.
  - 구역별 `[T]`: `inner` 소형 노두 2~3개·반지름 2~3·로브 0~1(초반 석재), `middle` 4~6개·4~6·1~3(큼직한 천연 방벽), `outer` 6~9개·3~6·1~3.
  - **PR-W3-0:** 플레이 가능 평지가 외곽 암반만큼 줄어 `outer` 언덕의 배치 실패가 늘 수 있다 — 실패 생략 규칙은 그대로이고, 개수 하한 충족은 `1B` 10시드 테스트로 다시 확인한다(미달이면 `[T]` 개수·반지름 조정, `해석(PR-W3-0 1A)`).
  - 출처: `GDD §1`(바위 언덕·석재), 디렉터 지시(PR-B: 모서리 깎인 유기적 덩어리, 중간~외곽 큼직한 언덕), `해석(PR-B)`(원판+로브 알고리즘·구역 규칙·안쪽 소형 노두) · 상태: 구현 (`generateMap`)
- **`MAP-07` 강철 광맥** — 개수 `[R 5~8]`, 크기 `[R 2~3]` 직사각형(가로·세로 각각 추첨), 지형 `rockFloor`, 통과 불가, 채굴 시 강철. 배치 규칙은 `MAP-06` 4와 같고(`MAP-09` 이격), 구역 규칙은 **모든 타일이 `inner` 밖**(`d² > innerRadius²`). 실패 시 그 광맥은 건너뛴다.
  - 출처: `GDD §1`, `§3-1`("노출된 광맥 채굴 → 강철"), `해석`(독립 광맥 덩어리, PR-B: 128 맵 개수·안쪽 제외) · 상태: 구현 (`generateMap`)
- **`MAP-08` 구문명 폐허 군락 (디렉터 개정)** — 폐허는 1~2칸 균일 산포 대신 **잔해 3~5개가 느슨하게 모인 소규모 군락**으로 숲 속에 놓인다. 구역 순서 `inner → middle → outer`로 구역마다 군락 수 `[R ruins.clusters.<zone>]`를 1회 뽑고, 군락마다 최대 `maxPlacementAttempts`회 시도한다:
  1. 군락 중심 `(cx, cy)`: 중심 타일이 **그 구역 안**, 이미 놓인 군락 중심(**PR-W3-0: 경계초소 군락 배치 중심 `outpostCenter` 포함**, `MAP-19` D)과 체비셰프 거리 `≥ ruins.clusterSpacing` `[T 20]`.
  2. 잔해 수 `k = nextInt(piecesPerCluster)` `[F 3~5]`. 잔해마다 최대 `ruins.pieceAttempts` `[T 30]`회: 크기 `w, h = nextInt(pieceSize)` `[T 1~2]` 각 1회, 좌상단 `(cx + nextInt(−R, R), cy + nextInt(−R, R))`, `R = ruins.clusterRadius` `[T 5]`. 수용 조건은 `MAP-06` 4와 같다(**같은 군락의 다른 잔해와도** `MAP-09` 3칸 통로 — 잔해끼리 느슨하게 떨어진다). 구역 규칙 없음.
  3. 놓인 잔해가 `piecesPerCluster.min` 미만이면 그 군락의 잔해를 모두 되돌리고(오브젝트 제거) 다음 시도로 간다.
  4. 성공한 군락에 놓인 순서대로 id `0, 1, 2, …`를 붙이고, 잔해의 모든 타일에 `ruinClusterByTile["<i>"] = id`. **PR-W3-0:** 경계초소 군락(생성 ⑥, `MAP-19` D)이 먼저 놓여 id `0`이고, 구역 군락은 `1, 2, …`이다(경계초소가 생략되면 구역 군락이 `0`부터).
  - 폐허는 통과 불가, 해체 시 강철, 지형은 바꾸지 않는다(구역 폐허는 `soil` 위, 경계초소 잔해는 협곡 바닥 `rockFloor` 위일 수 있다). **부품은 생성 단계 ⑬(PR-W3-0 — 구 ⑨)에서 사전 추첨**한다: 폐허 타일마다 row-major 순으로 `nextChance(ruins.partsChance [T 0.3])` 1회, 성공하면 `nextInt(ruins.partsAmount 1~2)` 1회 → `ruinParts["<i>"]`. 해체 시 이 값을 지급한다(세이브·로드로 재추첨 불가 — 꼼수 방지, 유지).
  - 귀결(테스트로 검증): 군락 바운딩 박스 한 변 `≤ 2·R + pieceSize.max`, 서로 다른 군락의 타일 간 체비셰프 거리 `≥ clusterSpacing − 2·(R + pieceSize.max − 1)`, `ruinClusterByTile`의 키 = 정확히 폐허 타일 전체.
  - 구역별 `[T]` 군락 수: `inner` 3~4(폐허 밀집), `middle` 2~3, `outer` 3~4.
  - 출처: `GDD §1`·`§3-1`("광맥 채굴보다 높은 효율로 강철 확보 및 확률적으로 부품 획득"), 디렉터 지시(PR-B: 3~5개 군락·숲 속·`UX-10 [군락 전체 해체]` 지원), `해석`(사전 추첨, PR-B: 군락 알고리즘·되돌리기·id 저장) · 상태: 구현 (`generateMap`)
- **`MAP-15` 폐허 군락 조회** — `getRuinClusterTiles(map, i)`: 타일 `i`에 `ruinClusterByTile` 항목이 없으면(폐허 아님·격자 밖) `[]`, 있으면 같은 id를 가진 모든 타일 인덱스를 **오름차순**으로 반환(`i` 포함). 해체 완료된 잔해는 항목이 지워져(`MAP-26`) 군락에서 빠지고, 남은 잔해는 같은 id를 유지한다. `UX-10`의 `[군락 전체 해체]`는 이 목록을 `designate(map, 'deconstruct', tiles)`에 넘겨 구현한다(UI 배선은 PR-C).
  - 출처: 디렉터 지시(PR-B: 군락 식별·연결 조회 계약), `UX-10` · 상태: 구현 (`getRuinClusterTiles`)
- **`MAP-16` 궤도 송전 지점 발자국 조회 (설정 동기화)** — `getOrbitalBeamNodeFootprints(map, config)`: `map.orbitalBeamNodeAnchors`의 **각 앵커마다 1개**(같은 순서)의 `{ anchor, w, h }`를 반환한다. 앵커에서 `config.orbitalBeamNodes.size` 크기의 사각형이 **격자 안이고 4칸 모두 `objects = 'orbitalBeamNode'`**이면 `w, h = size`, 아니면 `w = h = 1`(`WLD-88`로 이관된 v7 세이브의 1×1 지점 — 주변 기존 건물을 침범하지 않게 저장된 1칸만 지점으로 본다). 입력 불변·순수 함수. 렌더러는 이 목록으로 지점마다 **정확히 1회** 그린다(`ARCH-16`, 4칸 중복 그리기 금지). 후반 `orbitalReceiver`(`MAP-17`) 건설 판정도 이 조회를 재사용할 수 있다(3~4주차).
  - 출처: 디렉터 지시(설정 동기화: 2×2 한 덩어리 1회 그리기 · 구 세이브 1×1 보존), `해석(설정 동기화)`(조회 함수 신설 · 1×1 폴백 조건) · 상태: 구현 (`getOrbitalBeamNodeFootprints`, 설정 동기화)
- **`MAP-17` 후반 궤도 수신 발전 연계 — 기준 문구 (3~4주차 범위, 이번 PR 미구현)** — 궤도 송전 지점은 후반 고정형 발전원의 거점이다. 아래 사양은 상위 기획서 확정 문구이며 **코드·설정·연구 노드를 미리 만들지 않는다**(해당 주차 PR에서 `PWR`·연구 명세와 함께 구현):
  - 후반 설비 **`orbitalReceiver` 궤도 수신 발전소** — 2×2, **2×2 궤도 송전 지점 발자국 위에만** 건설(전용), **상시 ⚡40** 출력, **무연료**, 과출력(overdrive) **대상 제외**.
  - 후반 연구 **`궤도 수신 발전`** — RP 550, 선행 `solarPower` + `climateControl`. 이 연구가 `orbitalReceiver`를 해금한다.
  - M5 **`초고출력 송신탑`** — 선행 연구 `궤도 수신 발전`.
  - 미결: `WLD-88`로 이관된 1×1 지점(`MAP-16` `w = h = 1`) 위의 `orbitalReceiver` 처리 → [`OQ-405`](OPEN_QUESTIONS.md#oq-405).
  - 출처: 상위 기획서 설정 변경(2026-12-05) · 상태: **미구현 (3~4주차)**
- **`MAP-09` 통로 최소 폭 3칸 보장** — 통과 불가 자연 오브젝트(`passable: false`)로 이루어진 **지물**(언덕 1개(로브·구멍 메우기 포함) · 광맥 직사각형 1개 · 폐허 잔해 1개 = 지물 1개) 사이에 대해:
  1. 서로 다른 지물의 두 타일 간 체비셰프 거리 `≥ minPassageWidth + 1` (`minPassageWidth` `[F 3]`) — 지물 사이에 최소 3칸 빈 통로.
  2. 모든 통과 불가 자연 타일은 맵 가장자리에서 `minPassageWidth`칸 이상 떨어진다: `minPassageWidth ≤ x ≤ W − 1 − minPassageWidth` (y도 동일).
  3. 시작 공터(`MAP-05`)와 겹치지 않는다.
  - **PR-W3-0 — 외곽 암반 = 지물 1개:** 외곽 암반 전체(`bedrock` 띠·협곡 벽·돌출부 + 사면, `MAP-18` C)를 **지물 1개**로 보고, 다른 지물(언덕·광맥·잔해, 경계초소 잔해 포함)은 외곽 암반의 어떤 타일과도 1의 거리를 지킨다 — 외곽 암반을 따라 최소 3칸 통로가 남는다. 외곽 암반 **자기 자신 안**의 굴곡(띠의 만·협곡 돌출부)에는 1을 적용하지 않고, 연결은 `MAP-18` B 고립 포켓 메우기와 `MAP-19` C 통로 폭(`w − depth > minPassageWidth`)으로 보장한다. 2(가장자리 여백)는 그대로 둔다(협곡 맵에서 가장자리는 협곡 입구 열 외에 전부 `bedrock`이라 1이 더 강하지만, 입구 열 앞 잔해에 대한 여백으로 유지). 1~3은 **생성 시점** 규칙이며, 플레이어의 채굴·건설은 제한하지 않는다.
  - 출처: `GDD §1`("자연 바위 사이 통로는 최소 폭 3칸을 보장"), `해석`(폐허·광맥까지 확장, 가장자리 여백), `해석(PR-W3-0 1A)`(외곽 암반 = 지물 1개 · 자기 굴곡 제외) · 상태: 구현 (`generateMap`) / PR-W3-0 외곽 암반 거리 구현 (PR-W3-0 2단계)
- **`MAP-10` 궤도 송전 지점 3개 — 2×2 · 거리 계층 고정 배치 (디렉터 개정 · 2026-12-05 설정 변경)** — `orbitalBeamNodes.count` `[F 3]` = `orbitalBeamNodes.bands`의 길이, 크기 `orbitalBeamNodes.size` 디렉터 확정 `{ w: 2, h: 2 }`. 앵커 `a = (x, y)`(좌상단)의 **발자국** `F(a)` = `(x, y)`·`(x+1, y)`·`(x, y+1)`·`(x+1, y+1)` 4칸(일반식: `x ≤ x' ≤ x + w − 1`, `y ≤ y' ≤ y + h − 1`). `k`번째 지점의 앵커는 해치 기준 거리 밴드 `bands[k]`(양끝 포함 `min² ≤ d² ≤ max²`, **`d` = 앵커 타일과 해치 타일의 유클리드 거리**) 안에 놓는다: **0 근거리** `[T 16~24]`(1번 · 기지 확장선 근처), **1 중거리** `[T 28~34]`(2번 · 전선 보호 확장), **2 원거리** `[T 40~50]`(3번 · 후반/M5 거점 — **PR-W3-0 디렉터 조정, 이전 `44~56`**: 해치가 서쪽으로 옮겨지고 외곽 암반이 평지를 줄인 협곡 맵에서 원거리 밴드가 평지에 충분히 걸리게 소폭 축소, 근·중거리는 유지).
  - **유효 앵커** = ① **발자국 4칸 전부** 맵 가장자리 여백 `orbitalBeamNodes.edgeMargin` `[T 12]` 안쪽: `edgeMargin ≤ x` 그리고 `x + w − 1 ≤ W − 1 − edgeMargin`(`y`·`h`도 동일 — PR-D: 원거리 지점이 맵 끝에 붙어 방어 불가능한 거점이 되지 않게) ② **발자국 4칸 전부** 오브젝트 없음(PR-W3-0: 외곽 암반 `bedrock`·사면 칸은 여기서 빠진다) ③ **발자국 4칸 전부** 시작 공터(`MAP-05`) 밖 ④ 앵커가 밴드 `bands[k]` 안 ⑤ 먼저 놓인 지점의 앵커와 맨해튼 거리 `≥ orbitalBeamNodes.minSpacing` `[T 16]` **⑥ (PR-W3-0) 발자국 4칸 전부 협곡 영역 `C`(`MAP-19` E) 밖** — 협곡 통로·초입 앞마당이 아닌 기지 평지.
  - **추첨·대체:** 시도마다 앵커 `x`·`y`를 밴드 사각형(해치 ± `max`, 격자 안으로 자름)에서 정수 균등 추첨(`mapGen`)한다. `maxPlacementAttempts`회 모두 무효면 **1차 대체** = 유효 앵커(①~⑥) 중 row-major(앵커 인덱스 오름차순) 첫 타일, 그것도 없으면 **2차 대체** = ⑤ 간격 조건만 뺀(①~④·⑥) row-major 첫 타일. **두 대체 단계 모두 가장자리 여백·2×2 유효성(①~③)과 협곡 밖(⑥)은 유지**하며 **항상 3개**(시드 억까 방지 — 설정 테스트가 해치가 놓일 수 있는 모든 타일에서 밴드마다 **항상 평지 `A`(§5) 안** 2×2 후보 앵커가 충분함을 고정 — PR-W3-0: 이전 기준 '여백 안'에서 강화). 2차 대체에서도 ② 때문에 먼저 놓인 지점과 발자국이 겹치지 않는다.
  - **기록:** 발자국 4칸 **모두** `objects[t] = 'orbitalBeamNode'`, 지형 `soil`(생성 ⑩(PR-W3-0 — 구 ⑥) 시점 오브젝트 없는 타일은 `soil`이며 ⑪ 번짐·⑫ 식생 후보에서 빠진다 — ⑥ 협곡 밖·② 외곽 암반 밖이라 `rockFloor` 칸에 놓이지 않는다). 속성 `passable: true` · `harvest: null`이라 통과 불가 지물 간 통로 규칙(`MAP-09`)과 충돌하지 않는다(지물이 아님). `orbitalBeamNodeAnchors` = 앵커 3개(밴드 순 `near → mid → far`). 발자국 타일은 앵커 배열에 넣지 않는다(4중 기록 금지 — 렌더·조회는 `MAP-16`).
  - 출처: `GDD §1`("후반 고정 발전원 3개 고정 배치 — 후반 전력 시드 억까 방지"), **상위 기획서 설정 변경(2026-12-05: 1×1 고정 발전원 → 2×2 궤도 송전 지점, 식별자 `orbitalBeamNode`·`orbitalBeamNodeAnchors`·`orbitalBeamNodes`, 2×2 4칸 기록·여백 유지 대체 규칙)**, 디렉터 지시(PR-B: 근·중·원 거리 계층, PR-D: 가장자리 여백 12칸 · 대체 규칙 3개 보장 유지), `해석(PR-B)`(밴드 값·유클리드 거리·대체 순서), `해석(PR-D)`(여백 = 체비셰프식 축별 경계 · 두 대체 단계 모두 적용), `해석(설정 동기화)`(밴드·간격 거리는 앵커 타일 기준 · 대체 순서 = 앵커 인덱스 row-major · 지형 `soil` 명시), 디렉터 2026-12-07 `/grill-me`(PR-W3-0: 협곡 통로 밖 기지 평지에 3개 보장 · 원거리 3호기 밴드 `[T 40~50]` · 근·중거리 유지), `해석(PR-W3-0 1A)`(⑥ = 협곡 영역 `C` 밖 · 대체 단계도 ⑥ 유지 · 설정 전제 = 항상 평지 `A`) · 상태: 구현 (`generateMap`, 설정 동기화) / PR-W3-0 밴드·⑥ 구현 (PR-W3-0 2단계)
- **`MAP-11` 암석 바닥 약 20% — 언덕 주변 자연 번짐 (디렉터 개정)** — 목표 개수 `target = round(rockFloor.targetRatio [디렉터 0.20] × |P|)` — **PR-W3-0: 분모 = 플레이 가능 평지 `P`(`MAP-18` C — `bedrock`과 외곽 채굴 사면을 뺀 칸, 협곡 통로·앞마당 포함)**, 이전 `W × H`는 폐기. 세는 대상도 `P` 안의 `rockFloor`뿐이다(외곽 암반 아래 `rockFloor`는 세지 않는다). `P` 안의 기존 `rockFloor`(언덕·광맥 아래, 협곡 바닥)를 센 뒤 부족하면 **기존 암석 바닥에 4방향으로 붙은** 타일로만 번져 나간다(Eden 성장): 후보 = 지형 `soil` · 오브젝트 없음 · 시작 공터 밖 · 4방향 이웃 중 `rockFloor`가 있는 타일. 후보 중 1개를 균등 추첨(`mapGen`)해 `rockFloor`로 바꾸고 그 4방향 이웃 중 조건을 만족하는 타일을 후보에 더한다. `P` 안 `rockFloor` 수가 `target`에 도달하거나 후보가 없으면 멈춘다. 결과: `|(P 안 rockFloor 수) / |P| − targetRatio| ≤ rockFloor.tolerance` `[T 0.02]`, **모든 암석 바닥 덩어리(4방향 연결)는 언덕·광맥 또는 `bedrock` 타일을 포함**(떠 있는 암석 패치 없음 — PR-W3-0: 외곽 암반·협곡 바닥은 `bedrock` 덩어리에 붙는다), 시작 공터·구역 폐허·궤도 송전 지점(발자국 4칸)·해치 타일은 `soil`(경계초소 잔해는 아래 지형 유지 — `MAP-19` D). 기존 무작위 위치 패치(`patchSize`)는 폐기.
  - **PR-W3-0 귀결:** 번짐 시드는 모든 기존 `rockFloor`이므로 외곽 사면 기슭에서도 번진다(산기슭 암반 지대). 후보 조건(`soil`·오브젝트 없음·공터 밖)은 그대로라 외곽 암반·협곡 칸은 바뀌지 않는다.
  - 출처: `GDD §1`("맵 전체의 약 20% 비중"), 디렉터 지시(PR-B: 주변 암석 바닥 자연 번짐, 전체 약 20% 유지), `해석(PR-B)`(Eden 성장·후보 조건), `OQ-316`·디렉터 2026-12-07 `/grill-me`(분모 = `bedrock`·외곽 채굴 사면을 뺀 플레이 가능 평지), `해석(PR-W3-0 1A)`(분자도 `P` 안만 · 협곡 통로는 `P`에 포함 · `bedrock` 덩어리 귀결) · 상태: 구현 (`generateMap`) / PR-W3-0 분모 구현 (PR-W3-0 2단계)
- **`MAP-12` 식생 (구역별 + 폐허 숲)** — row-major 순으로 `soil`·오브젝트 없음·시작 공터 밖 타일마다 `nextFloat` 1회 `f`. 나무 확률 `t` = 그 타일이 **어떤 폐허 군락 중심과 유클리드 거리 제곱 `≤ ruins.forestRadius²`** `[T 10]`이면 `ruins.forestTreeChance` `[T 0.35]`, 아니면 `vegetation.<zone>.treeChance`. 베리 확률 `b = vegetation.<zone>.berryChance`. `f < t`이면 `tree`, `f < t + b`이면 `berryBush`. 나무·베리는 `soil` 위에만 있다. **PR-W3-0:** 외곽 암반·협곡 바닥은 `rockFloor`(또는 오브젝트 있음)라 후보가 아니고, 숲 반경은 경계초소 군락 배치 중심(`outpostCenter`, `MAP-19` D)에도 똑같이 적용된다(초입 앞마당 `soil`에 숲이 생길 수 있음 — 협곡 영역 `C`에서도 통과 가능 식생은 허용, `MAP-19` E).
  - 구역별 `[T]`: `inner` 나무 0.12 · 베리 0.03(초반 생존 자원 밀집), `middle` 0.08 · 0.01, `outer` 0.06 · 0.01(적 접근 여유 공간).
  - 출처: `GDD §1`("토양 위 야생 나무·식물"), 디렉터 지시(PR-B: 폐허는 숲 속, 안쪽 생존 자원 밀집), `해석`(밀도·숲 반경) · 상태: 구현 (`generateMap`)
- **`MAP-13` 단일 연결** — 생성 직후 통과 가능한 모든 타일은 4방향으로 하나의 연결 영역이다(`MAP-09` + `MAP-06` 구멍 메우기의 귀결, 테스트로 검증).
  - **PR-W3-0:** 그 영역은 **동쪽 협곡 입구**(`canyon.entranceTiles`, `x = W − 1`)에서 협곡 통로 → 초입 → **기지 평지 전체**에 4방향으로 이어진다. 맵 가장자리에서 통과 가능한 타일은 입구 타일뿐이다(나머지 가장자리는 전부 `bedrock` — `MAP-18` A의 `e < thickness.min` 귀결). 보장 근거: `bedrock` 구멍 메우기·사면 고립 포켓 메우기(`MAP-18`), 돌출부 뒤 통로 폭(`MAP-19` C), 협곡 영역 `C`의 생성 지물 금지(`MAP-19` E), 외곽 암반 = 지물 1개(`MAP-09`).
  - 출처: `MAP-09` 귀결, 디렉터 2026-12-07 `/grill-me`(PR-W3-0: 동쪽 협곡 입구 → 기지 평지 전체 4방향 연결) · 상태: 구현 (`generateMap`) / PR-W3-0 협곡 맵 구현 (PR-W3-0 2단계)

### 4-3. 건설 구조물·청사진·지정

- **`MAP-20` 구조물 레지스트리 4종** — `wall` 벽 · `door` 문 · `floor` 인공 바닥 · `roof` 지붕. `buildConfig.structures.<id>` 속성: `layer`(`building`/`floor`/`roof`), `cost`(자원 개수, `[T]`), `workTicks`(작업 속도 1.0 기준 틱, `[T]`), `skillHurdle`(건설 스킬 최소 레벨, `[T]`), `passable`, `roomBoundary`. 벽·문은 `building` 레이어, 방 경계. 벽만 통과 불가. 지붕은 GDD "지붕 지정"에 따라 재료 없이 작업만 필요하다(`cost: {}`).
  - **W2-0 개정:** 5번째 구조물 `wire` 전선(레이어 `wire`, `MAP-55`)을 추가하고, 모든 구조물에 `conductsPower`(전력 전도, `OQ-120`: 벽·문·바닥·전선 `true`, 지붕 `false`)를 둔다(전력망 계산은 `W2-1`).
  - **`PR-W3-2A` 개정:** 방어 구조물 3종(`sandbag`·`barricade`·`firingPlatform`, `MAP-56`)을 더해 **8종**. 모든 구조물 행에 선택 속성 두 개를 둔다 — `requiredResearch?`(연구 노드 id, 없거나 `null` = 0티어 — 설비 `MAP-50`과 같은 의미, 검증은 월드 `WLD-115`) · `defense?`(`true` = 방어 구조물 — 스토리텔러 기지 자산에서 제외, [`storyteller.md`](storyteller.md) `STY-30`). 기존 5종은 두 속성이 없다(= 0티어 · 비방어).
  - **`PR-R` 개정 (2026-12-13, `OQ-336` 결정 5 — 구조물 체력 · 지붕 지지):** 구조물 행에 선택 속성 세 개를 더한다.
    - `maxHp?` — 최대 체력(정수 `≥ 1`). **`building` 레이어 구조물은 필수**(벽 · 문 · 토낭 · 강화 방호벽 · 사격 단상), 바닥 · 지붕 · 전선은 **두지 않는다**(체력 없음 — 해석 a: 적은 길을 막는 것만 공격하고(`CMB-47`) 빗나간 총알 판정이 없어(`CMB-48`) 공격 대상이 될 일이 없다. 지붕은 받침으로만 사라진다 `MAP-73`). 상태·피해는 `MAP-70`·`71`.
    - `enemyPassable?` — 적이 **부수지 않고** 지나갈 수 있는가(없으면 `passable`과 같다). **문 `door` = `false`**(정착민은 지나가고 적은 부숴야 지나간다 — 해석 c′, `MAP-74`). S2 성문도 같은 방식(`passable: true` · `enemyPassable: false`).
    - `roofSupport?` — 지붕 받침인가(없으면 `false`). 벽 · 문 = `true`(S2 방벽 · 성문도 `true` 예정). 토낭 · 강화 방호벽 · 사격 단상 · 바닥 · 지붕 · 전선 = 없음(`MAP-72`).
  - **`PR-S` S2 개정 (2026-12-14, `OQ-336` 결정 6 · 7 · 8):** ① **사격 단상 `firingPlatform`을 레지스트리에서 지운다**(방벽 위가 대신함 — `MAP-56`). ② **방벽 3종 · 성문 3종**(`rampartWood` · `rampartStone` · `rampartSteel` · `gateWood` · `gateStone` · `gateSteel`, `MAP-75`)을 더해 **13종**. ③ 구조물 행에 선택 속성 두 개를 더한다 — `fortification?: 'rampart' | 'gate'`(성채 역할 — 로직은 이 속성만 읽고 종류 id로 분기하지 않는다, `ARCH-18`) · `upgradeOf?: StructureKind`(재료를 더해 이 구조물에서 업그레이드한다 — `MAP-78`). 두 속성이 없는 기존 구조물은 지금과 같다.
  - 출처: `GDD §3-6`(0티어 벽·문·기본 바닥재·지붕 지정·전선), `OQ-106`(2026-11-30, 1주차 4종), `OQ-120`(2026-12-02), `ARCH-18`, `OQ-303`(방어 구조물 목록 = 건설 레지스트리 플래그), `OQ-336` 결정 5(모든 건물 체력 · 일반 벽은 쉽게 부서짐 · 지붕 6칸), `해석(PR-R 1A)`(a 체력 범위 · c′ 문 = 적 차단 · e 받침 종류) · 상태: 구현 (config `src/data/buildConfig.ts`) / `PR-W3-2A` 개정 ✅ 구현 (2단계) / `PR-R` 개정 — 계약·설정 `1B` / `PR-S` S2 개정 — `1A`
- **`MAP-21` 청사진 배치** — `placeBlueprints(map, kind, tiles)`는 입력 순서대로 타일마다 판정한다. 거부 사유 판정 순서: `outOfBounds`(격자 밖) → `naturalObject`(오브젝트가 있음: 해치·궤도 송전 지점 발자국 4칸 전부·나무 포함) → `layerOccupied`(같은 레이어에 완공 구조물) → `blueprintExists`(같은 레이어에 청사진, 같은 명령 안의 중복 포함) → **(`PR-R`) `roofUnsupported`**(지붕 `roof`만: 그 칸이 받침 `[T 6]`칸 안이 아님 — `MAP-72`·`73`). 통과하면 `blueprints["<layer>:<i>"] = { kind, tile: i, rotation: 0, delivered: {}, workDone: 0 }`. **W2-0:** `building` 레이어(벽·문)는 설비와 점유를 공유한다 — 완공 설비가 덮은 타일은 `layerOccupied`, 설비 청사진 발자국이 덮은 타일은 `blueprintExists`. 바닥·지붕·전선은 설비·설비 청사진과 공존한다. 1개 이상 놓이면 `lastPlacement` = 이번에 놓인 key(입력 순서)로 **교체**, 0개면 유지. 청사진은 통과·방 판정에 영향이 없다(`dirtyFlags` 불변).
  - **`PR-S` S2 개정 (2026-12-14):** 방벽 · 성문(`fortification` 있음)의 청사진에는 **바깥 방향 마스크 `facing`**(`MAP-76`)을 함께 적는다 — `placeBlueprints`가 선택 인자 `outward`(`'auto' | 'north' | 'east' | 'south' | 'west'`, 없으면 `'auto'`)로 이번에 놓이는 칸들의 마스크를 `computeOutwardMasks`(`MAP-77`)로 한 번에 계산한다(거부된 칸은 계산에서 뺀다). 다른 구조물 청사진에는 `facing`이 없다(인자는 무시). 거부 순서 · 사유는 그대로다. **업그레이드 청사진**은 이 함수가 아니라 `placeUpgradeBlueprints`(`MAP-78`)가 놓는다 — 그래서 이 함수의 `layerOccupied`는 그대로다(완공 방벽 위에 다른 방벽을 놓을 수 없다). **`upgradeOf`가 있는 종류**(석재 · 강철 단계)를 이 함수로 놓으면 격자 안 칸은 모두 `notUpgradable`로 거부한다(`outOfBounds` 다음, 다른 사유보다 먼저 — 그 종류는 아래 단계 위에 재료를 더해서만 생긴다. 맨땅에 석재 재료만으로 석재 방벽을 짓는 길을 막는다, `1B` 해석).
  - **`PR-AC` 개정 (2026-12-15, `MAP-82`):** `naturalObject`는 **`clearForBuild`가 아닌 오브젝트**에만 걸린다(바위 언덕 · 철광맥 · 폐허 · 기반암 · 궤도 송전 지점 · 쉘터 해치 · 잔해). 나무 · 산딸기 덤불 칸은 이 사유를 지나 다음 판정으로 가고, 놓이면 그 칸에 자동 베기 지정을 내린다(`MAP-82` ②). 판정 순서 · 나머지 사유는 그대로다.
  - 출처: `GDD §6-5`("2단계 배치·Undo"), `해석(이 PR)`(거부 순서·Undo 단위), `해석(W2-0)`(설비 = building 레이어 점유 공유) · 상태: 구현 (`placeBlueprints`) / `PR-S` S2 개정 — `1A` / `PR-AC` 개정 — 구현
- **`MAP-22` 청사진 취소** — `cancelBlueprints(map, tiles)`는 해당 타일의 모든 레이어 청사진을 지우고(**W2-0:** `building` 레이어 칸에서는 그 타일을 발자국으로 덮는 설비 청사진도 — 처음 닿은 타일에서 1번만 보고), 지운 청사진 목록(투입 자원 포함)을 입력 타일 순서대로, 한 타일 안에서는 레이어 순서 `building → floor → roof`로 반환한다. 격자 밖 타일·같은 타일 반복은 무시한다. 투입 자원 환급(바닥 드롭)은 `WLD-71`.
  - **`PR-AC` 개정 (2026-12-15):** 지운 청사진들의 발자국 칸에서 **남은 청사진이 덮지 않는 칸의 `autoClear` 지정을 회수**하고, 결과에 `withdrawn`(회수한 칸, 오름차순 · 중복 없음)을 더한다(`MAP-82` ⑤). 사람이 내린 지정은 그대로다.
  - 출처: `해석(이 PR)` · 상태: 구현 (`cancelBlueprints`) / `PR-AC` 개정 — 구현
- **`MAP-23` Undo 1단계** — `undoLastPlacement(map)`는 `lastPlacement` 중 아직 청사진으로 남은 것만 취소하고(완공·취소된 것은 무시), `lastPlacement = []`로 비운다. 반환 형식은 `MAP-22`와 같다(순서는 `lastPlacement` 순).
  - **`PR-AC` 개정 (2026-12-15):** `undoLastPlacement(map, buildConfig)` — 설비 발자국을 알아야 해서 `buildConfig`를 받는다(계약 변경). 취소한 청사진에 대해 `MAP-22`와 같은 `autoClear` 회수를 하고 `withdrawn`을 돌려준다(`MAP-82` ⑤).
  - 출처: `GDD §6-5`("Undo"), `해석(이 PR)` · 상태: 구현 (`undoLastPlacement`) / `PR-AC` 개정 — 구현
- **`MAP-24` 지정** — `designate(map, kind, tiles)` 종류 `mine` 채굴 · `chop` 벌목 · `deconstruct` 폐허 해체 · `demolish` 철거. `mine/chop/deconstruct`는 타일 오브젝트의 `harvest.designation`이 그 종류일 때만, `demolish`는 완공 구조물(전선 포함)이 1개 이상 있을 때만 유효하다. **W2-0:** 완공 설비가 덮은 타일의 `demolish`는 그 설비가 대상이며 지정은 설비의 **기준 타일(anchor)**에 저장한다(같은 설비의 다른 칸 → `alreadyDesignated`). 설비 아래 바닥 등은 설비를 먼저 철거한 뒤 지정한다. 거부 순서: `outOfBounds` → `invalidTarget` → `alreadyDesignated`. 유효하면 `designations["<i>"] = { kind, workDone: 0 }`. `cancelDesignations(map, tiles)`는 지정을 지운다. **W2-2 `forage` [채집]:** 대상 = `harvest.designation = 'forage'`인 오브젝트(베리 덤불, 작업량 `[T 100]`, 산출 `{}`). 맵 판정을 통과한 뒤 월드가 `berryRegrowByTile`의 틱이 아직 안 된 덤불을 `regrowing`으로 거부한다(`FOOD-20`, `designationRejected`).
  - **`PR-S` S2 개정 (2026-12-14):** 그 칸에 `building` 레이어 청사진(= 업그레이드 청사진, `MAP-78` — 완공 구조물이 있는 칸의 같은 레이어 청사진은 이것뿐)이 있으면 `demolish`는 `invalidTarget`이다(업그레이드 청사진을 먼저 취소한다 — 철거로 밑 구조물이 사라진 뒤 업그레이드가 빈 칸에 완공되는 일을 막는다, 해석). **`해석(PR-S 2단계)`:** 판정은 "`building` 레이어 청사진이 있고 그 칸에 `building` 레이어 완공 구조물도 있다"로 한다(= 업그레이드 청사진 — `designate`는 설정을 받지 않는다). 맨 바닥 위의 새 벽 청사진은 바닥 철거를 막지 않는다(S2 전과 같음, 회귀 테스트).
  - **`PR-AC` 개정 (2026-12-15):** 지정 항목에 선택 키 `autoClear: true`를 둔다 — 청사진이 저절로 내린 식물 없애기 지정(`MAP-82`)만 갖는다. `designate`(사람 명령)는 이 키를 쓰지 않는다. `autoClear` 지정이 있는 칸에 사람이 다시 지정하면 지금처럼 `alreadyDesignated`. `cancelDesignations`는 `autoClear` 지정도 지운다(특례 없음 — `MAP-82` ⑦).
  - 출처: `GDD §5`("명령: 채굴·벌목·폐허 해체·철거 지정"), `GDD §2-1`(채굴은 건설로 통합) · 상태: 구현 (`designate`, `cancelDesignations`) / `PR-S` S2 개정 — `1A` / `PR-AC` 개정 — 구현
- **`MAP-25` 필요 작업량** — 오브젝트 지정 = `objects.<id>.harvest.workTicks`. 철거 = 그 타일 완공 구조물들의 `workTicks` 합 × `demolish.workRatio` `[T 0.5]` (**W2-0:** 설비가 덮은 타일은 그 설비의 `workTicks` × `workRatio`). 청사진 = `structures.<id>.workTicks` 또는 `buildings.<id>.workTicks`(비용·스킬 허들도 같은 표, `getBlueprintSkillHurdle`). 작업량 단위는 "작업 속도 1.0으로 1틱 = 1".
  - **`PR-S` S2 개정 (2026-12-14):** 철거 작업량의 구조물 `workTicks`는 **누적 작업량**(`MAP-78` — 업그레이드 사슬의 합, 사슬이 없으면 지금 값)을 쓴다. 청사진 작업량은 그 청사진 종류 자신의 `workTicks` 그대로다(업그레이드 청사진 = 더하는 작업만).
  - 출처: `OQ-105`(작업 속도 1.0 = 5레벨 기준), `해석(이 PR)` · 상태: 구현 (`getDesignationWork`, `getBlueprintWork`, `getMissingCost`, `addDelivery`, `addBlueprintWork`, `addDesignationWork`) / `PR-S` S2 개정 — `1A`
- **`MAP-26` 수확 완료** — **W2-0:** 단일 `gridDirty`(W2-0 `MAP-28`로 세분화) 대신 변경별 깃발(오브젝트 제거 = 3종 모두, 구조물 철거 = 제거된 레이어 깃발의 OR, 설비 철거 = 설비 깃발)을 켜고, 설비가 덮은 타일의 철거는 그 설비만 제거(`buildingsById`·`buildingIdByTile` 칸, 다른 구조물 유지)하며 환급 = 설비 `cost` × `refundRatio` 자원별 내림. `completeHarvest(map, i)`: 오브젝트 지정이면 오브젝트를 지우고(`objects[i] = null`, 지형 불변) 산출 = `harvest.yield` + (폐허면 `ruinParts["<i>"]`만큼 `parts`, 그 항목 삭제). **`PR-W3-2A` (`OQ-325`):** 폐허 `harvest.yield`에 직물 `textile` `[T 2]`을 더한다(`{ steel: 30, textile: 2 }` — 고정 산출이라 난수·사전 추첨 없음, 로직 불변 · 설정만). 폐허면 `ruinClusterByTile["<i>"]`도 삭제한다(`MAP-15`, 남은 잔해는 같은 id 유지). 바뀌지 않은 Record는 같은 참조(`MAP-29`). 철거면 그 타일의 완공 구조물을 전부 지우고 산출 = 레이어별 `cost`의 합에 `demolish.refundRatio` `[T 0.5]`를 곱해 자원별 **내림**. 지정은 삭제, 제거된 레이어의 `MAP-28` 깃발을 켠다. **W2-2:** `forage` 지정의 완료는 **지정만 지운다** — 덤불 오브젝트 유지, 산출 `{}`, 변경 깃발 없음. 베리 드롭(`FoodConfig.forage`)과 재성장 기록은 월드(`FOOD-20`).
  - **`PR-S` S2 개정 (2026-12-14):** 구조물 철거 환급의 `cost`는 **누적 비용**(`MAP-78` — 업그레이드 사슬을 따라 더한 재료, 사슬이 없으면 지금 값)이다(석재 + 강철 방벽을 철거하면 나무 · 석재 · 강철 몫이 모두 반씩 돌아온다). 방벽 · 성문 칸을 철거하면 `facingByTile` 항목도 지운다(`MAP-76`). 업그레이드 청사진과 철거 지정은 한 칸에 함께 있을 수 없다(`MAP-24` · `78` 상호 배제).
  - **`PR-AC` 개정 (2026-12-15, `MAP-82` ④):** **`autoClear` `forage` 지정의 완료는 덤불을 지운다** — 다른 오브젝트 수확과 같이 `objects[i] = null`, 맵 산출 = `harvest.yield`(`{}`), 깃발 `nav + room + power`. 사람이 내린 `forage`(키 없음)는 지금처럼 지정만 지운다. `autoClear` 벌목은 지금 벌목과 같다. 익은 열매 · 재성장 기록은 월드(`WLD-158` ②).
  - 출처: `GDD §1`·`§3-1`, `해석(이 PR)`(철거 환급·철거 범위) · 상태: 구현 (`completeHarvest`) / `PR-S` S2 개정 — `1A` / `PR-AC` 개정 — 구현
- **`MAP-27` 청사진 완공** — `completeBlueprint(map, key)`: 구조물 = `structures[layer][i] = kind`, 청사진 삭제, `dirtyFlags |= STRUCTURE_LAYER_DIRTY[layer]`(`MAP-28`). **W2-0 설비** = `buildingsById[nextBuildingSeq] = { id, kind, anchorTile, rotation, enabled: true, state: {} }`, `nextBuildingSeq + 1`, 새 `buildingIdByTile`(발자국 칸 = id), 설비 깃발(`MAP-28`), `structures`는 같은 참조. 같은 타일 위 정착민·아이템 밀어내기는 `WLD-33`.
  - **`PR-S` S2 개정 (2026-12-14):** 성채 청사진(`facing` 있음)이 완공되면 `facingByTile[String(i)] = facing`(`MAP-76`). 업그레이드 청사진(그 칸에 `upgradeOf` 구조물이 이미 있음)은 `MAP-78` 완공 규칙(종류만 교체 · 바깥 방향 · 손상분 유지)을 따른다.
  - 출처: `해석(이 PR)`, 디렉터 W2-0 지시(설비 정규화 표) · 상태: 구현 (`completeBlueprint`) / `PR-S` S2 개정 — `1A`
- **`MAP-28` 변경 깃발 세분화 (W2-0)** — 단일 `gridDirty`를 `dirtyFlags: { nav, room, power }`로 나눈다. 맵 함수는 깃발을 **켜기만** 하고(OR, `mergeDirtyFlags`), 끄는 것은 월드 2·6단계(`WLD-70`)다. 변경별 깃발: 지형·오브젝트 제거 → `nav + room + power` / `building` 레이어(벽·문) → `nav + room + power` / 바닥 → `nav + power`(이동 배율) / 지붕 → `room` / 전선 → `power` (`STRUCTURE_LAYER_DIRTY`) / 설비 → `nav = !passable`, `room = !passable || roomBoundary`, `power = !passable || conductsPower`(통과 불가 설비 = 3종 모두, 전기 설비 = `power`, 통과 가능 가구 = 없음). 청사진·지정·구역 변경은 깃발을 켜지 않는다.
  - 출처: 디렉터 W2-0 지시(깃발 표), `ARCH-04`(변경 시에만 재계산), `ARCH-09`, `해석(W2-0)`(설비 깃발 식 — 통과 가능 가구는 어떤 캐시도 바꾸지 않음) · 상태: 구현 (`mergeDirtyFlags`, `completeBlueprint`, `completeHarvest`)
- **`MAP-29` 구조적 공유** — 위 함수들은 입력 `MapState`를 바꾸지 않는다. 내용이 바뀐 레이어 배열만 새로 만들고, 바뀌지 않은 배열·Record는 **같은 참조**를 유지한다(예: 청사진 배치 후 `terrain`·`objects`·`structures.*` 참조 동일, 벽 완공 후 `terrain`·`objects`·`structures.floor` 참조 동일).
  - 출처: `ARCH-03` · 상태: 구현 (`placeBlueprints`, `cancelBlueprints`, `undoLastPlacement`, `designate`, `cancelDesignations`, `completeHarvest`, `completeBlueprint`)

### 4-4. 통과·이동 배율·방 판정

- **`MAP-30` 통과 판정** — 타일 `i`는 오브젝트가 없거나 `passable`이고, `building` 레이어 구조물이 없거나 그 구조물이 `passable`이고, **(W2-0) 그 타일을 덮은 완공 설비가 없거나 그 설비가 `passable`**이면 통과 가능하다. 청사진·바닥·지붕·전선은 영향 없다.
  - 출처: `해석(이 PR)` · 상태: 구현 (`isTilePassable`)
- **`MAP-31` 타일 이동 배율** — `tileSpeed(i) = (floor 레이어 구조물 있음 ? movement.structureSpeed[floor] ?? 1 : movement.terrainSpeed[terrain]) × (building 레이어 구조물 있음 ? movement.structureSpeed[building] ?? 1 : 1)`. 초기값: 토양·암석 바닥 `[T 1.0]`, 인공 바닥 `[T 1.1]`, 문 `[T 0.7]`. 경로 진입 비용은 `1 / tileSpeed(i)`(`PTH-02`).
  - 출처: `OQ-109`(2026-11-30, 바닥/문 통과 배율 `movementConfig` 분리), `해석(이 PR)`(바닥 대체·문 곱) · 상태: 구현 (`getTileSpeed`)
- **`MAP-40` 방 판정** — 경계 타일 = `building` 구조물의 `roomBoundary`가 참(벽·문)이거나, 통과 불가 오브젝트가 있거나, **(W2-0) `roomBoundary` 설비(냉방기·환풍기, `OQ-122`)가 덮은** 타일. 경계가 아닌 통과 불가 설비(식탁 등)는 방을 나누지 않고 방 칸 수에 포함된다. ① 가장자리의 비경계 타일에서 4방향 Flood Fill로 닿는 타일 = 실외(`-1`). ② 남은 비경계 타일을 row-major로 훑어 처음 만나는 타일부터 4방향 Flood Fill → 방 id `0, 1, 2, …`. ③ 경계 타일은 `-1`. `RoomInfo = { id, tileCount, roofedCount, indoor }`, `indoor = roofedCount / tileCount ≥ rooms.indoorRoofRatio` `[F 0.75]`.
  - **PR-W3-0 협곡 맵 (규칙 불변 · 동작 명시):** `bedrock`·사면은 통과 불가 오브젝트라 경계 타일이다. 맵 가장자리의 비경계 타일은 **협곡 입구**(`canyon.entranceTiles`)뿐이므로 ①의 실외 Flood Fill은 입구에서 시작해 협곡 통로 → 초입 → 기지 평지 전체로 정상 유입된다(평지 전체가 실외 `-1`). 플레이어가 협곡(입구~초입)을 벽·문으로 완전히 막으면 안쪽 평지 전체가 ②에서 방 1개가 되지만, 지붕 비율이 `0.75`에 못 미쳐 `indoor = false`이므로 온도·조명 등 실내를 구분하는 도메인에서는 실외와 같다([`temp.md`](temp.md) `TMP-20`·`25`, [`research.md`](research.md) `RES-22`). 생성·건설은 이를 막지 않는다(입구 봉쇄 경고는 `OQ-317` → [`assist.md`](assist.md) `AST-05`).
  - 출처: `GDD §1`("지붕 덮임 75% 이상 시 실내 판정"), `ARCH-10`, `OQ-016`(안전 구역과 별도 정의), 디렉터 2026-12-07 `/grill-me`(PR-W3-0: 협곡 입구 가장자리 비경계 타일에서 Flood Fill 정상 유입 명시), `해석(PR-W3-0 1A)`(협곡 봉쇄 = 비실내 방 1개 — 규칙 변경 없음) · 상태: 구현 (`computeRooms`)
- **`MAP-41` 재계산 시점** — 방 판정은 `dirtyFlags.room`일 때만 월드 2·6단계에서 다시 계산한다(`WLD-70`, W2-0 `MAP-28`). 매 틱 전체 재계산 금지.
- **`MAP-42` 파생 캐시 TypedArray (W2-0)** — 저장하지 않는 맵 파생 캐시 `roomIdByTile`(방 id, `-1` 실외·경계)과 `buildingIdByTile`(설비 id, `-1` 없음)은 길이 `W × H`의 `Int32Array`다. 한 번 만든 배열은 제자리 수정하지 않고(변경 시 새 배열), 세이브에서 빠지며(`WLD-81`) 로드 시 저장 상태에서 결정론적으로 다시 만든다(`WLD-80` 허용 범위).
  - 출처: 디렉터 W2-0 지시, `ARCH-13`(2026-12-02 TypedArray 허용), `ARCH-03` · 상태: 구현 (`computeRooms`, `completeBlueprint`, `computeBuildingIdByTile`)
  - 출처: `ARCH-09` · 상태: 구현 (`stepWorld` 2단계, `computeRooms`)

### 4-5. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 |
|---|---|---|
| `generateMap` | — | 월드 생성 시 1회 |
| `getMapZone` · `getRuinClusterTiles` | — | 조회(UI·후속 도메인) |
| `placeBlueprints` · `placeBuildingBlueprint` · `cancelBlueprints` · `undoLastPlacement` · `designate` · `cancelDesignations` · `createZone` · `addZoneTiles` · `removeZoneTiles` · `deleteZone` | 1 | Command 시 |
| `computeRooms` | 2 · 6 (`WLD-70`) | `dirtyFlags.room` 시 |
| `computeBuildingIdByTile` | — | 세이브 로드 시 1회 |
| `computeFlowField` (PR-W3-0, `PTH-08`) | 3주차 `CMB`가 정함 | `dirtyFlags.nav`·목표 변경 시만 (매 틱 금지, `ARCH-09`) |
| `completeHarvest` · `completeBlueprint` | 4 | 작업 진척 완료 시 |

### 4-6. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 한 타일에 거부 사유 여러 개 | `MAP-21`/`MAP-24`의 판정 순서상 첫 사유 1개만 보고 | `MAP-21`, `MAP-24` |
| 한 배치 명령 안에 같은 타일 2번 | 첫 번째 배치, 두 번째 `blueprintExists` | `MAP-21` |
| 같은 타일에 벽·바닥·지붕 청사진 | 레이어가 달라 공존 가능 | `MAP-20` |
| 철거 대상 타일에 구조물 여러 개 | 전부 철거, 환급은 합산 후 내림 | `MAP-26` |

### 4-7. 설비·가구 · 전선 · 구역 (2주차 W2-0 공통 인프라)

> W2-0은 **데이터 계약·배치·점유·완공·철거 공통 경로**만 둔다. 전력 수지·차단(`W2-1`), 열(`W2-1`, `TMP`), 조리·재배·운반 목적지(`W2-2`), 연구 해금 검증(`W2-4`)은 각 PR에서 이 계약 위에 붙인다.

- **`MAP-50` 설비·가구 레지스트리** — `buildConfig.buildings.<id>` 12종(`powerPanel` 배전반 · `woodGenerator` 목재 화력 발전기 · `solarPanel` 태양광 패널 · `battery` 축전기 · `cooler` 냉방기 · `heater` 난방기 · `vent` 환풍기 · `electricStove` 전기 조리대 · `researchBench` 기초 연구대 · `lamp` 전등 · `bed` 침대 · `table` 식탁) + 3주차 `combatLocker` 공용 대형 전투 사물함(**2×4 · 회전 가능** — 디렉터 2026-12-08 `PR-W3-2A`: 8명이 1~2턴에 동시 환복, 구 2×2, [`orders.md`](orders.md) `ORD-36`) + `alarmRadar` 경보 레이더(`MAP-58`, `PR-W3-2A`) = **14종**. 선택 속성 `defense?`(`MAP-20`과 같은 의미 — 3주차 설비 중 방어 설비 없음). 속성: `size {w, h}`(회전 0 기준) · `rotatable` · `passable` · `roomBoundary` · `wallEmbedded` · `conductsPower` · `powerDelta`(⚡, + 발전 / − 소비) · `cost` · `workTicks` · `skillHurdle` · `requiredResearch`(연구 노드 ID 또는 `null` = 0티어 — 맵은 읽지 않는다. 해금 판정은 [`research.md`](research.md) `RES-04`·`14`, 배치 거부는 [`world.md`](world.md) `WLD-115`) · `maxPerBase`(`null` = 무제한). 로직은 속성만 읽는다(`ARCH-18`). 벽 삽입형(`wallEmbedded`)은 1×1·회전 가능·통과 불가·방 경계여야 하고, 정사각형이 아닌 설비는 회전 가능해야 한다(설정 테스트로 고정).
  - 출처: 디렉터 W2-0 지시(12종·크기·배전반 1기·냉방기/환풍기 속성), GDD Block 1 전력 소비표(⚡)·연구 트리(0티어/해금 노드), `OQ-120`(전도), `OQ-122`(벽 삽입형), `OQ-125`(축전기 = 태양광), `해석(W2-0)`(통과·회전·비용·작업량 `[T]`) · 상태: 구현 (config `src/data/buildConfig.ts`)
  - **`PR-R` 개정 (2026-12-13):** 설비 행에 `maxHp`(**필수**, 정수 `≥ 1` — 설비 1개 = 체력 1개, 발자국 칸이 여럿이어도 하나를 나눠 쓴다) · 선택 `enemyPassable?`(없으면 `passable` — 침대 등 통행 가능 설비는 적도 넘어간다) · 선택 `roofSupport?`(없으면 `false` — **벽 삽입형 `cooler` · `vent`만 `true`**: 벽 자리에 박혀 벽을 대신한다, 해석 e)를 더한다. 체력 상태·피해는 `MAP-70`·`71`.
- **`MAP-51` 설비 인스턴스 · 발자국 · 회전** — 완공 설비는 `buildingsById[id] = { id, kind, anchorTile, rotation, enabled, state }`(평면 JSON, id = `nextBuildingSeq` 1부터, 재사용 없음). `rotation` `0` 북 · `1` 동 · `2` 남 · `3` 서(바라보는 방향), 홀수 회전은 `w`·`h`를 바꾼다. **발자국** = 기준 타일(anchor, 회전된 발자국의 좌상단)부터 `rw × rh` 칸, row-major 오름차순(`getBuildingFootprint`, 격자 밖이면 `null`). 벽 삽입형의 **앞칸** = anchor + 방향 벡터(`0 (0,−1)`, `1 (1,0)`, `2 (0,1)`, `3 (−1,0)`), **뒤칸** = 반대 칸(`getEmbedSides`, 격자 밖 `−1`). `enabled`는 완공 시 `true`(전원 스위치·절전령은 `W2-1`), `state`는 도메인별 런타임 슬롯(완공 시 `{}`).
  - 출처: 디렉터 W2-0 지시(`anchorTile`·`rotation 0~3`·`enabled`·`state`), `OQ-122`(앞/뒤칸), `해석(W2-0)`(앵커 = 회전 후 좌상단, 방향 벡터) · 상태: 구현 (`getBuildingFootprint`, `getEmbedSides`, `completeBlueprint`)
- **`MAP-52` 타일 → 설비 점유 캐시** — `buildingIdByTile`(`MAP-42`)로 `O(1)` 조회(`getBuildingAt`). 설비를 더하거나 빼는 맵 함수가 즉시 새 배열로 갱신하고(같은 틱의 통과 판정에 반영), 세이브에서 빠지며 로드 시 `computeBuildingIdByTile`로 다시 만든다 — 등록되지 않은 종류·격자 밖 발자국·설비끼리 겹침은 `invalidSave`.
  - 출처: 디렉터 W2-0 지시(`ARCH-03`·`ARCH-13` 세이브 제외·로드 재계산) · 상태: 구현 (`getBuildingAt`, `computeBuildingIdByTile`)
- **`MAP-53` 설비 청사진 배치·검증** — `placeBuildingBlueprint(map, kind, anchor, rotation)` 1회 1개. 판정 순서(첫 사유 1개만): `invalidRotation`(0~3 정수가 아님, 또는 회전 불가 종류의 0이 아닌 회전) → `outOfBounds`(발자국이 격자 밖) → `naturalObject`(발자국에 오브젝트) → `layerOccupied`(발자국에 벽·문 또는 완공 설비) → `blueprintExists`(발자국이 벽·문 청사진 또는 다른 설비 청사진 발자국과 겹침) → `maxPerBase`(완공 + 청사진 수 ≥ 상한) → `embedSideBlocked`(벽 삽입형만: 앞칸 또는 뒤칸이 격자 밖이거나 통과 불가 `MAP-30`). 통과하면 `blueprints["building:<anchor>"] = { kind, tile: anchor, rotation, delivered: {}, workDone: 0 }`, `lastPlacement = [그 key]`(Undo 1단계 `MAP-23` 공유). 거부되면 같은 맵 객체. 깃발 불변.
  - **W2-4 — 연구 잠금은 이 함수의 사유가 아니다:** `researchLocked`는 월드 `applyPlaceBuilding`(`src/sim/world/commandMap.ts`)이 이 함수를 **부르기 전에** 판정해 `buildingRejected`로 보고한다([`world.md`](world.md) `WLD-115`). 맵 거부 사유 타입(`BuildingPlacementRejectReason` 7종)과 판정 순서는 바뀌지 않고, 월드 쪽 이벤트 사유 타입만 `researchLocked`를 더한 합집합으로 넓힌다(`ARCH-01` — `sim/map`은 연구를 모른다).
  - **`PR-AC` 개정 (2026-12-15, `MAP-82`):** `naturalObject`는 발자국에 **`clearForBuild`가 아닌 오브젝트**가 있을 때만이다. 나무 · 산딸기 덤불이 덮인 발자국도 받아들이고, 놓이면 발자국의 식물 칸마다 자동 베기 지정을 내린다(`MAP-82` ② — 칸마다 따로).
  - 출처: 디렉터 W2-0 지시(경계·오브젝트·겹침·`maxPerBase`·`wallEmbedded` 검증), `해석(W2-0)`(판정 순서, 벽 삽입형 앞/뒤칸 통과 가능 요구), 디렉터 W2-4(`researchLocked`는 `commandMap.ts`에서만) · 상태: 구현 (`placeBuildingBlueprint`) / W2-4 주석은 문서 개정만(맵 코드 변경 없음)
- **`MAP-54` 작업 위치(접근 타일)·대상 발자국** — `getAccessTiles(map, footprint)` = 발자국 칸 중 하나와 4방향으로 붙고 발자국 밖이며 통과 가능한 칸, 오름차순 중복 없음(1칸이면 기존 "통과 가능 4방향 이웃 `상→좌→우→하`"와 같다). 청사진 발자국 = 구조물 `[tile]` / 설비 `getBuildingFootprint`(`getBlueprintFootprint`), 수확·철거 대상 발자국 = 그 타일을 덮은 완공 설비의 발자국, 없으면 `[i]`(`getTargetFootprint`). 월드 작업 목표(`WLD-41`)와 밀어내기(`WLD-33`)가 쓴다.
  - 출처: 디렉터 W2-0 지시(다중 타일 공통 경로), `해석(W2-0)`(접근 타일 정의) · 상태: 구현 (`getAccessTiles`, `getBlueprintFootprint`, `getTargetFootprint`)
- **`MAP-55` 전선 레이어** — 야외 배전용 전선 `wire`는 독립 레이어 `structures.wire`(메모리: 다른 레이어와 같은 길이 `W × H` 배열, 세이브: 희소 Record `WLD-81`)에 놓인다. 통과 가능·방 경계 아님·벽/바닥/지붕/설비와 공존, 오브젝트 위에는 불가(`MAP-21` 공통 규칙), 철거(`demolish`)는 다른 구조물과 함께. 전도 계산은 `W2-1`.
  - 출처: 디렉터 W2-0 지시(바닥/벽과 공존·통과 가능), GDD 0티어 "전선", `해석(W2-0)`(메모리 표현은 기존 레이어와 같은 조밀 배열 — `MAP-29` 구조적 공유 유지) · 상태: 구현 (`placeBlueprints`, `completeBlueprint`, `completeHarvest`)
- **`MAP-60` 구역 상태·설정 계약** — `zonesById[id] = { id, kind, tiles, …설정 }`(id = `nextZoneSeq` 1부터, `tiles` 오름차순·중복 없음·비지 않음). `stockpile` 창고 = `{ priority: 'low' | 'normal' | 'high', allowedCategories: ItemCategory[], deniedItems: ItemKindId[] }`(`OQ-126` 결론이 범주·품목 어느 단위여도 수용하는 유연 필터 — 생성 시 중복 제거·레지스트리 순 정렬), `growing` 재배 = `{ crop: 'rice' | 'sweetPotato' | null }`. 설정 검증 `isValidZoneSettings`. 운반 목적지·재배 로직은 `W2-2`.
  - **W2-2 (`OQ-126` 결정 2026-12-02):** 적치 구역 필터 = 범주 허용(`allowedCategories`) + 품목 거부(`deniedItems`), 필터가 거부한 묶음의 보관 우선순위 0·해치 고정 낮음·가상 8칸·묶음 상한은 월드(`WLD-102`~`105`, `WLD-91`). UI 프리셋 4종(`all` 전체 · `freezer` 냉동고(식재료·조리식, 높음) · `yard` 야적장(자재) · `kitchen` 주방(식재료·조리식, 보통) — `viewConfig.stockpilePresets`)과 새 적치 구역 기본(보통·전체), 새 재배 구역 기본 작물(벼)은 UI 계약(`src/ui/types.ts`).
  - 출처: 디렉터 W2-0 지시, `OQ-126`(2026-12-02 결정, W2-2 반영), `해석(W2-0)`(정규화) · 상태: 구현 (`isValidZoneSettings`)
- **`MAP-61` 구역 생성·타일 추가/제거·삭제** — 타일 판정 순서(첫 사유 1개): `outOfBounds` → `impassable`(`MAP-30`) → `notSoil`(재배 구역만, 지형 ≠ `soil`) → `zoneOccupied`(어느 구역에든 이미 속함, 같은 호출의 중복 포함). `createZone` = 받아들인 타일이 1개 이상일 때만 새 구역(없으면 `zoneId: null`, 같은 맵). `addZoneTiles` = 그 구역 종류로 같은 판정. `removeZoneTiles` = 그 구역 타일만 제거, 비면 구역 삭제. `deleteZone`. id는 재사용하지 않는다. 구역 변경은 깃발·지형·구조물 참조를 바꾸지 않는다.
  - 출처: 디렉터 W2-0 지시(생성/추가/제거/삭제, 토양 타일만 재배), `해석(W2-0)`(통과 불가 칸 거부·빈 구역 자동 삭제·벽이 나중에 지어져도 구역 타일은 유지(`W2-2`에서 정리)) · 상태: 구현 (`createZone`, `addZoneTiles`, `removeZoneTiles`, `deleteZone`)
- **`MAP-62` 구역 설정 교체 (W2-2)** — `setZoneSettings(map, zoneId, settings)`: 구역의 설정을 `createZone`과 같은 정규화(창고 배열 중복 제거·레지스트리 순 정렬)로 바꾼다. id·타일·`dirtyFlags`는 그대로. 없는 구역, `isValidZoneSettings` 실패, **다른 종류**(`settings.kind` ≠ 구역 종류)는 같은 맵 객체. 재배 구역 작물은 `null`(파종 안 함) 허용. 월드 명령 `setZoneSettings`(`WLD-12`)가 부르며, 필터 변경으로 거부된 묶음은 다음 할당부터 운반 후보(`WLD-102`). UI는 필터 편집을 디바운스한다(`OQ-126` ③).
  - 출처: `OQ-126`(설정 변경·디바운스), 디렉터 W2-2 지시, `해석(W2-2)`(종류 변경 거부) · 상태: 구현 (`setZoneSettings`)

### 4-8. 방어 구조물 · 전투 잔해 · 경보 레이더 (`PR-W3-2A`)

- **`MAP-56` 방어 구조물 ~~3종~~ 2종 (`PR-S` S2: 사격 단상 삭제)** — `buildConfig.structures`의 `building` 레이어 구조물(줄 단위 배치 `placeBlueprints` — 벽과 같은 배치·취소·Undo·철거·환급 규칙 `MAP-21`~`27`):
  | id | 이름 | 통행 | 방 경계 | 전력 전도 | 전투(`CMB-05`·`12`) | 연구 | `defense` | 비용 `[T]` | 작업량 `[T]` |
  |---|---|---|---|---|---|---|---|---|---|
  | `sandbag` | 방호 토낭 | ✅ | ❌ | ❌ | 엄폐 0.45 · 폭파 가능(디렉터 2026-12-09 — 벽·방호벽 폭파 3칸에 걸리면 함께 파괴, 통행 가능이라 접촉 대상 아님 `CMB-42`) | 0티어(`null`) | ✅ | 직물 2 | 120 |
  | `barricade` | 강화 방호벽 | ❌ | ❌ | ❌ | 엄폐 0.60 · 폭파 가능 | `baseDefense` | ✅ | 석재 10 · 강철 5 | 300 |
  | ~~`firingPlatform`~~ | ~~사격 단상~~ 🗑 `PR-S` S2 삭제 | ~~✅~~ | ~~❌~~ | ~~❌~~ | ~~선 칸 엄폐 0.25 + 명중 +15%~~ → 방벽 위(`MAP-75`, `CMB-12`) | ~~`baseDefense`~~ | ~~✅~~ | ~~목재 15~~ | ~~200~~ |
  - **`PR-R` 개정 (2026-12-13):** 위 표의 '폭파 가능'은 접촉식 폭파 폐지(`CMB-40`~`42` 🗑)로 뜻이 없어졌다. 세 구조물 모두 `maxHp`를 가진다(`MAP-20` — 토낭 `[T 250]` · 강화 방호벽 `[T 600]` · 사격 단상 `[T 150]`). 토낭 · 사격 단상은 통행 가능이라 적이 그냥 넘어가고(`MAP-74` `open`) 노려서 공격하지 않는다(`CMB-47`), 강화 방호벽은 통행 불가라 적이 길을 막으면 부순다(`breakable`). 사격 단상 삭제는 S2.
  - **`PR-S` S2 개정 (2026-12-14, `OQ-336` 결정 8):** 사격 단상 행을 지운다(설정 · 계약 `StructureKind` · 전투 격자 표 · 건설 메뉴 · 프리셋 · 테스트). 그 자리(위에 서면 엄폐 + 명중 보너스)는 **방벽 위**가 이어받는다(`MAP-75`, [`combat.md`](combat.md) `CMB-12` — 수치는 임시로 같음, S3에서 다시 정함). 토낭 · 강화 방호벽은 그대로다(방벽이 뚫린 뒤 안쪽 두 번째 엄폐선). 그림 묶음의 `kit/firingPlatform/*` 그림과 아틀라스 목록은 지우지 않는다(그림 트랙 소관 — 게임은 더 이상 그 그림을 쓰지 않는다).
  - 이동 배율(`MAP-31`)은 `movement.structureSpeed`에 행이 없으면 1(토낭·단상 위 통행 감속 없음 — 3주차). 방 경계가 아니므로 실내 판정(`MAP-40`)·안전 구역(`ORD-41`)에 영향 없다. 시야는 막지 않는다(엄폐는 `CMB-11` 앞칸 규칙).
  - 출처: 디렉터 `PR-W3-2A` 지시(방어 구조물 3종), `CMB-12`(엄폐 수치), `OQ-303`(방어 플래그), `OQ-325`(직물 용도), 연구 `baseDefense` 해금 키(`reinforcedBarricade`·`firingPlatform`, [`research.md`](research.md)), `해석(PR-W3-2A 1A)`(구조물 레이어 · 토낭 0티어 · 토낭 = 직물 · 비용·작업량 초기값 — [`OQ-334`](OPEN_QUESTIONS.md#oq-334)) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — 설정·테스트, 렌더는 자리표시 `PR-W3-3`)
- **`MAP-57` 전투 잔해 `debris`** — 9번째 자연 오브젝트 `mapConfig.objects.debris = { passable: true, harvest: { designation: 'deconstruct', workTicks: [T 100], yield: {} } }`(**디렉터 2026-12-09 `OQ-317` 개정** — 원안 `harvest: null`). 생성기는 놓지 않는다(`MAP-04` 불변) — ~~전투 폭파(`CMB-42`·`43`)만 놓는다.~~ **(`PR-R`) 구조물 파괴(`MAP-71` — 체력 0, `CMB-43`·`45`)만 놓는다.** **습격이 끝나도 남고**(자동 소멸 없음), 정착민이 해체 지정으로 **수동 철거**한다 — 수확량 `{}` = **환급 없음**. 습격 진행 중에는 지정은 받되 철거 작업을 하지 않는다(`WLD-131` — 월드 규칙). 귀결(속성에서 자동, `ARCH-18`): 통과 가능 · `deconstruct` 외 지정 `invalidTarget` · 오브젝트 있음 → 청사진·설비 `naturalObject`(잔해 위 재건축은 철거 뒤) · 통과 가능 오브젝트라 방 경계 아님 · 해체 작업 = 건설(`construction`, `workConfig.designationWork.deconstruct`). 세이브 `objects` RLE 값 1종 추가(`WLD-96`). 잔해를 놓거나 지우는 월드 동작은 `nav`·`room` 깃발을 켠다(`MAP-28`).
  - 출처: `OQ-317`(전투 파괴 전용 잔해 · 엄폐 35~45% · 2026-12-09 개정: 습격 뒤 유지 · 비전투 수동 철거 · 환급 없음), `CMB-43`, `해석(PR-W3-2A 1A)`(자연 오브젝트로 표현 · 통과 가능), `해석(PR-W3-2A 2단계)`(해체 지정 재사용 · 작업량 `[T 100]` · 습격 중 지정 허용·작업 보류) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 보정 — 해체 지정 재사용 · 습격 중 작업 보류)
- **`MAP-58` 경보 레이더 `alarmRadar`** — 설비 `1×1` · 통과 불가 · 방 경계 아님 · 벽 삽입 아님 · 전력 전도 ✅ · `powerDelta [T −2 (−2~−3)]`(`OQ-307`) · 비용 `[T]` 강철 30 · 부품 3 · 작업량 `[T 300]` · 연구 `warningRadar` · `maxPerBase [T 1]`. 동작(켜짐 · 미고장 · 전력 공급) 중이면 습격 6~8게임시간 전 예고를 낸다([`storyteller.md`](storyteller.md) `STY-20`·`21`). 절전령 수동 ON 예약 기본 체크 포함(`OQ-323` — `ORD` 설정).
  - 출처: `GDD §1`(소비표 ⚡2), `§4-3`(레이더 6~8시간 전), `OQ-307`, `OQ-323`, `해석(PR-W3-2A 1A)`(크기·비용·작업량·기지당 1기 — [`OQ-334`](OPEN_QUESTIONS.md#oq-334)) · ✅ 구현 (`PR-W3-2A` 2단계)

### 4-9. 구조물 체력 · 지붕 지지 · 진영별 통행 (`PR-R`, 2026-12-13)

> [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 5(모든 건물 체력 · 일반 벽은 쉽게 부서짐 · 지붕 6칸) · 추가 결정 2026-12-13. 맵 도메인은 **체력 상태 · 피해 적용 · 파괴 · 지붕 지지 · 진영별 칸 분류**만 정한다. 누가 언제 때리는가(적 공격)는 [`combat.md`](combat.md) `CMB-45`~`48`, 언제 지붕을 무너뜨리고 누가 수리하는가는 [`world.md`](world.md) `WLD-150`~`152`.

- **`MAP-70` 구조물 체력 상태** — 체력을 가진 지물 = **`building` 레이어 구조물**(`maxHp` 필수 — `MAP-20`)과 **완공 설비**(`MAP-50`). 바닥 · 지붕 · 전선 · 청사진 · 자연 오브젝트는 체력이 없다.
  - **상태:** `MapState.structureHp: Record<DesignationKey, number>` — **손상된 것만** 희소 기록한다. key = `building` 레이어 구조물이면 그 칸, 설비면 **기준 칸(`anchorTile`)**의 `String(i)`(한 칸에 둘이 함께 있을 수 없어 키가 겹치지 않는다 — `MAP-21`). 값 = 현재 체력, 불변식 `0 < hp < maxHp`. **항목이 없으면 최대 체력**이다.
  - **조회** `getStructureHealthAt(map, tile, buildConfig) → { key, hp, maxHp } | null` — 그 칸의 체력 지물(`building` 레이어 구조물, 없으면 그 칸을 덮은 완공 설비)의 체력. 없으면 `null`.
  - **수명:** 완공(`MAP-27`)은 항목을 만들지 않는다(최대 체력으로 시작). 철거 완료(`MAP-26` — 구조물 · 설비), 파괴(`MAP-71`)는 그 키의 항목을 지운다. 체력 변화만으로는 변경 깃발(`MAP-28`)을 켜지 않는다(통행 · 방 · 전력이 그대로이므로 — 파괴만 켠다).
  - **수리** `repairStructureAt(map, key, amount, buildConfig)` — `amount > 0`이면 `hp + amount`, `≥ maxHp`면 항목 삭제(만체력). 키의 지물이 없거나 손상되지 않았으면 같은 맵. 누가 언제 수리하는가는 [`world.md`](world.md) `WLD-151`.
  - 출처: `OQ-336` 결정 5, 디렉터 메시지 R(구조물 현재 체력 저장 · 형식은 1A), `ARCH-03`(구조적 공유) · `ARCH-13`(평면 JSON), `해석(PR-R 1A)`(a 체력 범위 · 희소 기록 · 키 = 칸/기준 칸 · 체력 변화는 깃발 없음) · 상태: `1B` 계약·설정·테스트, 2단계 구현
- **`MAP-71` 구조물 피해 · 파괴 `damageStructureAt(map, tile, amount, mapConfig, buildConfig)`** — `amount`는 유한수 `> 0`(아니면 같은 맵). 그 칸의 체력 지물(`MAP-70`)이 없으면 같은 맵 · `applied 0` · `destroyed null`.
  1. 새 체력 = `hp − amount`. `> 0`이면 `structureHp[key] = 새 체력`, `applied = amount`.
  2. `≤ 0`이면 **파괴**: `applied = hp`. 그 지물을 지우고(**환급 없음**), 그 지물이 차지하던 칸 **전부**(구조물 = 1칸, 설비 = 발자국 전부, row-major)에 `debris`(`MAP-57`)를 놓는다. 그 칸들의 지정(`designations`)과 `structureHp` 항목을 지운다. 바닥 · 지붕 · 전선 레이어와 다른 레이어 청사진은 남긴다. 깃발 `nav + room + power`를 켠다(통행 · 방 경계 · 전도 지물이 사라지고 오브젝트가 생김 — `MAP-28`). 설비면 `buildingsById` · `buildingIdByTile`도 갱신한다(`MAP-52`).
  3. 결과 `{ map, applied, destroyed: { key, kind, tiles } | null }` — `kind` = 구조물 종류 또는 설비 종류. 입력 불변 · 구조적 공유(`MAP-29`).
  - **지붕 붕괴는 이 함수가 하지 않는다**(`MAP-73` — 월드 Dirty 재계산 앞 `WLD-152`). 체력은 소수도 허용한다(수리 `MAP-70`가 소수를 만들 수 있다).
  - **`PR-S` S2 개정 (2026-12-14):** ① 파괴된 칸의 `facingByTile` 항목(`MAP-76`)도 지운다. ~~결과 `destroyed`에 **옛 바깥 방향 마스크 `facing: number | null`**(방벽 · 성문이 아니면 `null`)을 담는다 — 월드가 발밑 칸 파괴(`WLD-156`)에 쓴다.~~ (2026-12-14 정정 — `WLD-156`이 더는 안쪽 땅을 찾지 않아 결과의 `facing`을 지웠다.) ② 파괴된 칸의 `building` 레이어 청사진(= 업그레이드 청사진 `MAP-78`)은 **취소**해 결과 `cancelledBlueprints`(`MAP-22`와 같은 형식, 없으면 `[]`)로 돌려준다 — 투입 자원 환급(바닥 드롭)은 월드(`WLD-71`), 그 청사진을 노리던 작업은 대상 소멸(`WLD-51`). 다른 레이어 청사진은 지금처럼 남긴다.
  - 출처: `OQ-336` 결정 5 · `CMB-43`(부서진 자리 = 전투 잔해), `해석(PR-R 1A)`(설비 파괴 = 발자국 전부 잔해 · 지정 삭제 · 깃발 3종) · 상태: `1B`, 2단계 / `PR-S` S2 개정 — `1A`
- **`MAP-72` 지붕 받침 · 지지 판정** — **받침 칸** = ① `building` 레이어 구조물 중 `roofSupport: true`(벽 · 문 · **방벽 · 성문 전 단계** — `PR-S` S2 `MAP-75` 확정) ② 완공 설비 중 `roofSupport: true`의 발자국(벽 삽입형 냉방기 · 환풍기) ③ 자연 오브젝트 중 `mapConfig.objects.<id>.roofSupport: true`(**통행 불가 암석 `rockHill` · `steelVein` · `bedrock`**). 청사진은 받침이 아니다.
  - **지지:** 칸 `t`가 지지됨 ⟺ 받침 칸 `s`가 하나라도 있어 **타일 중심 간 유클리드 거리** `d(s, t) ≤ roofSupport.rangeTiles [T 6]`(경계 포함, 격자 안 칸만). 받침 칸 자신도 지지됨이다.
  - `computeRoofSupportMask(map, mapConfig, buildConfig) → Uint8Array`(1 = 지지됨, 파생 · 저장 안 함 · 호출마다 새 배열) · `isRoofSupported(mask, tile)`.
  - 출처: `OQ-336` 결정 5(벽 · 방벽에서 `[T 6]`칸 안 · 세부는 S1 1A 해석), `CMB-01`(유클리드 거리 통일), `해석(PR-R 1A)`(e: 문 · 벽 삽입 설비 · 통행 불가 암석도 받침 — 문은 벽 줄의 일부, 벽 삽입 설비는 벽 자리를 차지, 암석은 단단한 덩어리 / 청사진 제외 / 유클리드 원) · 상태: `1B`, 2단계
- **`MAP-73` 지붕 지정 거부 · 붕괴** —
  - **지정 거부:** `placeBlueprints(map, 'roof', tiles)`는 지지되지 않는 칸(`MAP-72`)을 `roofUnsupported`로 거부한다(판정 순서 `MAP-21`의 맨 끝). 받침은 **완공된 것만** 센다 — 벽을 먼저 지은 뒤 지붕을 지정한다(해석 e).
  - **붕괴** `collapseUnsupportedRoofs(map, mapConfig, buildConfig) → { map, collapsedTiles, cancelledRoofBlueprints }`: 지지되지 않는 **완공 지붕 칸을 지우고**(환급 없음 — 지붕 비용 `{}`), 지지되지 않는 **지붕 청사진을 취소**한다(`MAP-22`와 같은 취소 결과 형식, 투입 자원 환급은 `WLD-71`). 지운 지붕이 1칸 이상이면 `room` 깃발(`MAP-28` 지붕). **아무도 다치지 않는다**(정착민 · 아이템 · 다른 레이어 무영향). 결과 칸 목록은 row-major 오름차순.
  - **`PR-AC` 개정 (2026-12-15 검수 수정, `MAP-82` ⑤):** 결과에 **`withdrawn: TileIndex[]`**를 더한다 — 취소한 지붕 청사진 칸의 `autoClear` 지정을 남은 청사진이 덮지 않으면 회수한다(오름차순 · 중복 없음, 회수가 없으면 `designations` 같은 참조). 월드는 그 칸의 `designation:<i>` 작업을 취소한다([`world.md`](world.md) `WLD-152`).
  - **불변식:** 월드 틱 경계에서 모든 완공 지붕과 지붕 청사진은 지지된다(받침이 사라진 그 틱의 Dirty 재계산(2 · 6단계) 앞에서 정리 — [`world.md`](world.md) `WLD-152`). 그래서 "벽이 부서져 받칠 것이 없어진 지붕 칸만" 사라진다.
  - **옛 세이브:** v11 세이브의 범위 밖 지붕은 v12 이전이 `room` 깃발을 켜 두어, 로드 뒤 첫 틱의 재계산(`WLD-152`)이 이 함수로 **한 번** 정리한다([`world.md`](world.md) `WLD-97`, 해석 e — 작업 · 예약 정리를 일반 경로로 하기 위함).
  - 출처: `OQ-336` 결정 5(받칠 것이 없어진 지붕 칸만 사라짐 · 피해 없음 · 6칸 밖은 처음부터 지정 불가 · 지정 도구가 거절 이유 표시), `해석(PR-R 1A)`(e: 완공 받침만 · 청사진도 정리 · 옛 세이브 1회 정리) · 상태: `1B`, 2단계 (거절 이유 표시 UI는 메시지 Q/T 소관 — 시뮬은 사유 키 `roofUnsupported`만 낸다)
- **`MAP-74` 진영별 칸 통행 분류 `getTileTraversal(map, tile, faction, mapConfig, buildConfig)`** → `'open' | 'breakable' | 'blocked'`. 진영 `NavFaction = 'colonist' | 'enemy'`.
  - **정착민:** `MAP-30` 통과 가능이면 `'open'`, 아니면 `'blocked'`(정착민은 자기 구조물을 부수지 않는다 — `CMB-48`).
  - **적:** 그 칸의 지물(오브젝트 · `building` 레이어 구조물 · 그 칸을 덮은 완공 설비 — 한 칸에 하나뿐 `MAP-21`·`53`) 중 **적이 그냥 지나갈 수 없는 것**(오브젝트 `passable: false`, 구조물 · 설비 `enemyPassable`(없으면 `passable`) `false`)이 없으면 `'open'`. 그 지물이 **체력을 가진 플레이어 지물**(`MAP-70`)이면 `'breakable'`(부숴야 지나감), 자연 오브젝트면 `'blocked'`(`CMB-03` 자연 지형 불파괴).
  - **귀결:** 벽 · 강화 방호벽 · 통행 불가 설비 · **문** = 적 `breakable`, 토낭 · ~~사격 단상~~ · 침대 = 적 `open`, 바위 · 광맥 · 암반 = 양 진영 `blocked`. ~~S2 성문 = 정착민 `open` · 적 `breakable`(예정).~~ **(`PR-S` S2 확정) 방벽 · 성문 = 정착민 `open` · 적 `breakable`**(`passable: true` · `enemyPassable: false` — `MAP-75`). 정착민이 방벽에 **오르내리는 방향**은 칸 분류가 아니라 칸 사이 경계 규칙(`MAP-79`)과 나가기 금지 비트(`MAP-80`)가 정한다 — 이 함수는 칸 하나만 본다.
  - 출처: `OQ-336` 결정 5 · 7(성문은 수달만 양방향 — 진영별 통행), 디렉터 메시지 R(진영별 통행 · 비용, 문 대 벽 시험), `해석(PR-R 1A)`(c′: 문은 적에게 막힌 칸 — 문 대 벽 비교가 성립하려면 문이 막혀야 한다, 림월드와 같음) · 상태: `1B`, 2단계

### 4-10. 방벽 · 성문 · 오르내리기 (`PR-S` S2, 2026-12-14)

> [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 6(방벽) · 7(성문) · 8(사격 단상 삭제) · 9(방벽 전도) · 추가 결정 D(성문 2×2 · 높이 ≈1.06 · 바깥 톱니 흉벽) · 브리핑 해석 e · f · g · o(이 절에서 **확정**). 맵 도메인은 **구조물 종류 · 바깥 방향 · 업그레이드 · 칸 사이 오르내리기 경계 · 정착민 한쪽 방향 길 · 렌더 정보**만 정한다. 오르내리기 시간 · 사격 멈춤 · 발밑 칸 파괴는 [`world.md`](world.md) `WLD-154`~`156`, 방벽 위 사격은 [`combat.md`](combat.md) `CMB-05` · `12`. ⚠ 미결 1~6은 구현하지 않는다(모든 `[T]`는 아래 후보로 임시 진행 — 디렉터 지시 2026-12-14).

- **`MAP-75` 방벽 · 성문 레지스트리** — `buildConfig.structures`에 `building` 레이어 구조물 6종을 더한다(재료 단계마다 종류 1개 — 단계가 종류 id에 들어가 세이브 · 렌더 · 체력이 기존 구조물 경로를 그대로 탄다):

  | id | 이름 | `fortification` | `upgradeOf` | 재료 단계 | 비용 `[T]` | 작업량 `[T]` | `maxHp` `[T]` |
  |---|---|---|---|---|---|---|---|
  | `rampartWood` | 나무 방벽 | `rampart` | — | 1 | 목재 4 | 100 | 1500 |
  | `rampartStone` | 석재 방벽(나무 + 석재) | `rampart` | `rampartWood` | 2 | 석재 6 (더함) | 120 (더함) | 3000 |
  | `rampartSteel` | 강철 방벽(석재 + 강철) | `rampart` | `rampartStone` | 3 | 강철 4 (더함) | 160 (더함) | 6000 |
  | `gateWood` | 나무 성문 | `gate` | — | 1 | 목재 4 × `gateCostMultiplier` | 100 | 1500 |
  | `gateStone` | 석재 성문 | `gate` | `gateWood` | 2 | 석재 6 × 배율 (더함) | 120 (더함) | 3000 |
  | `gateSteel` | 강철 성문 | `gate` | `gateStone` | 3 | 강철 4 × 배율 (더함) | 160 (더함) | 6000 |

  - **공통 속성:** `passable: true`(정착민은 방벽 위를 걷고 성문을 지나간다) · `enemyPassable: false`(적은 부숴야 지나간다 — `MAP-74` `breakable`) · `roomBoundary: false` · `conductsPower: true`(나무 단계부터 전기를 나른다 — 결정 9, '켜짐' 없음) · `roofSupport: true`(`MAP-72`) · `defense: true`(`STY-30` 기지 자산 제외) · ~~`requiredResearch` 없음(어디든 처음부터 — 결정 6)~~ **`requiredResearch`: 나무 · 석재 단계는 없음(어디든 처음부터 — 결정 6), 강철 단계(`rampartSteel` · `gateSteel`)만 `baseDefense`**(개편 명세 Q10 "baseDefense: T2 강철 방벽" — 디렉터 Y 정정 쪽지 2026-12-14. 연구 검사는 월드 명령 전단 `WLD-115` · `WLD-157` — 업그레이드 청사진에도 걸린다) · `skillHurdle 0` `[T]`. 이동 배율 행 없음(= 1, `MAP-31`).
  - **재료 단계** `getFortificationTier(kind, buildConfig)` = 1 + `upgradeOf` 사슬 길이(나무 1 · 석재 2 · 강철 3). 2막 초합금 단계는 이번에 넣지 않는다.
  - **성문 체력 = 같은 단계 방벽**(해석 o 확정 — 결정 7 "벽과 동일한 체력"의 '벽' = 같은 재료 단계 방벽). **성문 재료 = 같은 단계 방벽 비용 × `gateCostMultiplier` `[T 2]`**(결정 7 · 추가 결정 D "재료는 더 든다") — 설정은 방벽 비용에 배율을 곱해 만든다(같은 수를 두 곳에 두지 않음). 성문 작업량은 같은 단계 방벽과 같다.
  - **설정 불변식(테스트):** `upgradeOf`가 있으면 같은 `fortification` · 같은 레이어이고, 한 종류를 `upgradeOf`로 가리키는 종류는 **많아야 1개**(다음 단계가 하나로 정해짐), 사슬에 순환이 없다. 같은 단계의 성문 · 방벽 `maxHp`가 같다. 단계가 오를수록 `maxHp`가 커진다.
  - **모양:** 방벽은 **두께 2칸**(바깥 줄 = 사격 자리, 안쪽 줄 = 통로 — 결정 6), 성문은 **폭 2칸 · 두께 2칸 = 2×2**(추가 결정 D). 시뮬레이션은 칸 단위 구조물이라 모양을 강제하지 않는다 — 두께 2 줄 긋기 · 2×2 도장은 건설 도구가 보장한다([`UX_V1.md`](../UX_V1.md) `UX-07`). 겹치기 · 붙여 짓기 · 2겹 성은 막지 않는다(결정 6 — 내성 · 외성 해금 없음).
  - 출처: `OQ-336` 결정 6 · 7 · 9 · 추가 결정 D, `ARCH-18`, `해석(PR-S 1A)`(단계 = 종류 · 방 경계 아님 — 방벽 안뜰은 실외 · 성문 작업량 = 방벽 · 체력 · 비용 · 작업량 후보 `[T]`), 개편 명세 Q10(강철 단계 연구 — 2026-12-14 정정) · 상태: `1A`

- **`MAP-76` 바깥 방향 상태** — `MapState.facingByTile: Record<DesignationKey, number>` — 완공 방벽 · 성문 칸마다 **바깥 방향 마스크**(비트 `N(y−1) 1 · E(x+1) 2 · S(y+1) 4 · W(x−1) 8` — `kit/wall` 연결 비트와 같은 순서). 비트가 켜진 면이 **바깥을 향한 면**이다. 방벽 칸은 0~4개 비트, 성문 칸은 **정확히 1개**(성문이 여는 방향 — `MAP-77`).
  - **수명:** 청사진의 `facing`(`MAP-21`)을 완공(`MAP-27`) 때 그 칸 키로 옮긴다(`facing`이 0이어도 항목을 만든다 — 방벽 칸에는 항상 항목이 있다). 업그레이드 완공(`MAP-78`)은 항목을 **그대로 둔다**. 철거(`MAP-26`) · 파괴(`MAP-71`)는 항목을 지운다. 항목 변화는 칸이 바뀌는 그 함수의 깃발 외에 따로 깃발을 켜지 않는다.
  - 불변식: 키 = `building` 레이어에 `fortification` 구조물이 있는 칸 전부, 그 밖의 칸에는 항목 없음. 값은 `0..15` 정수(성문은 한 비트). 세이브 검사는 [`world.md`](world.md) `WLD-98`.
  - 출처: `OQ-336` 결정 6("어느 쪽이 바깥인지는 지을 때 정함"), 해석 e, `해석(PR-S 1A)`(칸별 4비트 마스크 · 렌더 비트와 같은 순서 · 업그레이드 유지) · 상태: `1A`

- **`MAP-77` 바깥 방향 계산 `computeOutwardMasks(map, kind, tiles, outward, buildConfig)`** → `Record<TileIndex, number>`(입력 칸마다 마스크). 명령 처리(`MAP-21`)와 건설 미리보기(UI)가 같은 함수를 쓴다(미리보기 = 실제 결과). 순수 · 결정론 · 입력 불변.
  - **장벽 집합 `B`** = 입력 칸(격자 안) ∪ 입력 칸과 4방향으로 이어진(사슬로) **기존 방벽 · 성문**(완공 구조물 + 성채 청사진). 이어진 것만 넣으므로 떨어진 다른 고리(2겹 성의 바깥 고리 등)는 `B`가 아니다.
  - **`outward = 'auto'` (해석 e 확정 — 닫힌 도형이면 안쪽 자동 제안):**
    1. **바깥 칸** = 격자 가장자리의 `B`가 아닌 칸에서 시작해, `B`가 아닌 칸만 4방향으로 넓힌 범람 채우기(`ARCH-10` — 지형 · 오브젝트 · 다른 구조물은 막지 않는다. 순수 도형 판정)로 닿는 칸.
    2. **감싸기:** 입력 칸 중 하나라도 `B`가 아닌 4방향 이웃이 **바깥 칸이 아니면**(= 도형이 무언가를 감쌈) 감싸기 모드다. 칸마다 마스크 = `B`가 아닌 이웃 중 **바깥 칸**이거나 격자 밖인 방향의 비트.
    3. **열린 줄(감싸기가 아님):** 칸마다 마스크 = `B`가 아닌 이웃(또는 격자 밖) 방향 `d` 중 **해치에서 멀어지는 쪽** — `d · (칸 − 해치) > 0`(타일 좌표 내적, 0은 바깥 아님) — 의 비트.
  - **`outward = 'north' | 'east' | 'south' | 'west'` (화살표):** 칸마다 마스크 = 그 방향 이웃이 `B`가 아니거나 격자 밖이면 그 비트, 아니면 0.
  - **성문(`fortification = 'gate'`):** 입력 칸 전부가 **같은 한 비트**를 갖는다. `'auto'`면 위 규칙으로 칸별 마스크를 구한 뒤 방향별 비트 수가 가장 많은 방향(동률은 `N → E → S → W` 순), 하나도 없으면 (입력 칸 무게중심 − 해치)의 큰 축 쪽(동률은 가로축, 0이면 `N`). 화살표면 그 방향.
  - 입력에 성채가 아닌 종류가 오면 빈 결과. 격자 밖 칸은 결과에 없다.
  - 출처: `OQ-336` 결정 6 · 해석 e, `ARCH-10`, `해석(PR-S 1A)`(장벽 = 입력 + 이어진 기존 성채 · 순수 도형 범람 · 열린 줄은 해치 기준 · 성문 한 방향 · 동률 순서) · 상태: `1A`

- **`MAP-78` 업그레이드 (재료 더하기) `placeUpgradeBlueprints(map, tiles, buildConfig)`** — 결정 6 "부수고 다시 짓지 않고 재료를 더한다".
  - **다음 단계** `getUpgradeTarget(kind, buildConfig)` = `upgradeOf === kind`인 유일한 종류, 없으면 `null`(강철 단계 · 일반 구조물).
  - **배치:** 칸마다 거부 순서 `outOfBounds` → `notUpgradable`(그 칸 `building` 레이어 완공 구조물이 없거나 다음 단계가 없음) → `blueprintExists`(그 칸 `building` 레이어 청사진이 있음) → `alreadyDesignated`(그 칸에 지정이 있음 — 철거 지정과 상호 배제, `MAP-24`). 통과하면 `blueprints["building:<i>"] = { kind: 다음 단계, tile: i, rotation: 0, delivered: {}, workDone: 0 }`(`facing` 없음 — 바깥 방향은 칸에 이미 있음). 1개 이상 놓이면 `lastPlacement` 교체(Undo `MAP-23` 공유), 깃발 불변.
  - **비용 · 작업:** 그 청사진 종류의 `cost` · `workTicks` = **더하는 재료 · 작업**(`MAP-75` 표). 투입 · 작업 · 취소 · 환급은 일반 청사진과 같다(`MAP-22`·`25`, `WLD-71`).
  - **완공** (`MAP-27` 개정): 청사진 칸의 `building` 레이어 구조물이 그 종류의 `upgradeOf`이면 **종류만 바꾼다** — `facingByTile` 유지, 손상분 유지(`structureHp` 항목이 있으면 새 값 = 옛 값 + (새 `maxHp` − 옛 `maxHp`) — 깎인 양이 그대로, 없으면 만체력), `building` 레이어 깃발(`nav + room + power` — 적 돌파 비용이 바뀜 `CMB-46`). 그 칸에 `upgradeOf`가 아닌 것이 있거나 비어 있으면 아무것도 바꾸지 않고 청사진만 지운다(방어 — 정상 경로에서는 `MAP-24`·`71`이 막는다).
  - **누적 비용 · 누적 작업량** `getStructureTotalCost(kind)` · `getStructureTotalWork(kind)` = 사슬을 따라 `cost` · `workTicks`를 더한 값(사슬이 없으면 자기 값). 철거 환급(`MAP-26`) · 철거 작업량(`MAP-25`) · 구조물 수리 속도([`world.md`](world.md) `WLD-151`)가 쓴다.
  - **아래 단계로 내리기는 없다**(철거 후 다시 짓기).
  - 출처: `OQ-336` 결정 6(업그레이드 · 1막 나무 → 나무 + 석재 → 석재 + 강철), 작업 메시지 Y(체력 · 업그레이드), `해석(PR-S 1A)`(다음 단계 청사진 · 손상분 유지 · 누적 비용 환급 · 누적 작업량 · 내리기 없음 · 철거와 상호 배제) · 상태: `1A`

- **`MAP-79` 칸 사이 오르내리기 경계 `classifyFortEdge(map, from, to, buildConfig)`** → `'level' | 'climb' | 'descend' | 'blocked'`(`from`·`to`는 4방향 이웃 칸). **방벽 칸**(`fortification = 'rampart'`)은 **올라선 칸**이고, 성문 칸과 그 밖의 칸은 **땅**이다(성문은 지나가는 길).
  - 둘 다 땅 또는 둘 다 방벽 → `'level'`.
  - 땅 → 방벽: 방벽 칸의 `from` 쪽 면이 **바깥 면**(`facingByTile` 비트)이면 `'blocked'`(바깥에서 오르기 불가 — 결정 6), 아니면 `'climb'`(안쪽 면 어디서나 오른다 — **해석 f 확정**, 계단 건물 없음).
  - ~~방벽 → 땅: 방벽 칸의 `to` 쪽 면이 바깥 면이면 `'descend'`(바깥으로 내려가기 — 준비 필요), 아니면 `'level'`(안쪽으로 내려오기는 준비 없음 — 결정 6).~~
  - **방벽 → 땅 (개편 명세 Q8-1로 개정, 2026-12-14):** 방벽 칸의 `to` 쪽 면이 바깥 면이면 **`'blocked'`**(바깥으로 내려가기 삭제 — "방벽 → 외곽 땅 투신 차단; 출입은 gate 경유", 정착민도 못 지나감), 아니면 **`'descend'`**(안쪽으로 내려오기 — 준비 1초 `WLD-154`).
  - **경계 이름 정리(해석 — 정정 쪽지 "뜻에 맞게 세션이 정리"):** `'level'` = 높이가 같은 경계(땅끼리 · 방벽끼리)만, `'climb'` = 안쪽 땅 → 방벽 위, `'descend'` = 방벽 위 → 안쪽 땅, `'blocked'` = 바깥 면을 지나는 경계(양방향). 이름은 그대로 두고 뜻만 좁혔다(`edgeWait.kind` 저장 값 · 세이브 v13 형식 불변).
  - 칸이 통과 가능한지는 이 함수가 보지 않는다(`MAP-30` · 길찾기 몫). 4방향 이웃이 아니면 `'level'`.
  - 출처: `OQ-336` 결정 6(오르내리기 · 바깥에서 오르기 수달 · 적 모두 불가 · 밖에서는 성문으로만), 해석 f, `해석(PR-S 1A)`(성문 = 땅 · 방벽끼리 = 평지 · 성문 칸에서 옆 방벽으로 오르기 허용 — 성문 면은 바깥 면이 아님), 개편 명세 Q8-1(바깥으로 내려가기 삭제 — 2026-12-14 정정) · 상태: `1A`

- **`MAP-80` 정착민 한쪽 방향 길 `computeColonistExitBlocked(map, buildConfig)`** → `Uint8Array`(길이 `W × H`, `PTH-09` 나가기 금지 비트 — **비트 순서 위 0 · 왼쪽 1 · 오른쪽 2 · 아래 3**이라 `MAP-76`의 `N E S W`와 **다르다**, 변환은 이 함수 안에서만). 칸 `i`에서 이웃 `j`로의 경계가 `'blocked'`(`MAP-79`)이면 `i`의 `j` 쪽 비트를 켠다. 나머지는 0. 방벽이 없으면 모두 0(지금과 같은 길). **(2026-12-14 정정)** 바깥 면은 이제 **양방향** `'blocked'`라 바깥 땅 → 방벽과 방벽 → 바깥 땅이 모두 막힌다 — 정착민의 성 밖 출입은 성문뿐이다.
  - 정착민 이동 그래프 `nav`([`world.md`](world.md) `WLD-73`)가 이 배열을 `exitBlocked`로 쓴다(`PTH-12` 개정). 그래서 길찾기 · 지역(`PTH-10` 강연결 성분)이 "방벽 밖 ↔ 안은 성문으로만"(2026-12-14 정정 — 옛 문장: "방벽 밖 → 안은 성문으로만")을 저절로 안다 — 성문 없는 방벽 밖 수달은 안쪽 일을 후보로 보지 않는다(`WLD-153`).
  - **적 격자에는 쓰지 않는다**(`CMB-46`): 적은 방벽 칸을 `breakable`로만 지나가므로(부순 뒤 잔해 칸) "적은 바깥에서 오를 수 없다"가 이미 성립한다(해석).
  - **길 비용:** 오르기 · 내려가기 시간(`WLD-154`)은 길찾기 비용에 넣지 않는다(해석 — `PathGrid`는 칸 진입 비용만 갖는다). 바깥 면은 양방향 `'blocked'`(`MAP-79`)라 성문이 멀어도 정착민은 방벽을 넘어 나가지 않는다 — 출입은 성문으로만(독립 검수 반영 2026-12-15 — ~~옛 문장: "성문이 멀면 정착민이 방벽을 넘어 나갈 수 있다"~~).
  - 파생 · 저장 안 함 · `dirtyFlags.nav` 때 다시 만든다(방벽 완공 · 업그레이드 · 철거 · 파괴가 모두 `nav` 깃발을 켠다).
  - 출처: `PTH-09`(S2에서 사용), `OQ-336` 결정 6, `해석(PR-S 1A)`(정착민 격자만 · 길 비용 미반영) · 상태: `1A`

- **`MAP-81` 방벽 렌더 정보 `getFortTileInfo(map, tile, buildConfig)`** → `FortTileInfo | null` — 렌더가 방벽 · 성문 칸 하나를 그리는 데 필요한 것을 **한 함수**로 돌려준다(S3 진짜 그림 연결용 — 그림 · 렌더 쪽은 이 값만 읽는다). 성채가 아니면 `null`.
  - `FortTileInfo = { family: 'rampart' | 'gate', kind, tier, connect, outward, gateDir }` — `tier` = `MAP-75` 재료 단계(1~3), `connect` = 같은 `family`의 4방향 이웃 마스크(`N 1 · E 2 · S 4 · W 8`, `kit/wall`과 같은 비트), `outward` = `facingByTile` 마스크(`MAP-76`), `gateDir` = 성문이면 여는 방향(`'north' | 'east' | 'south' | 'west'`, `outward`의 한 비트), 방벽이면 `null`.
  - **열림:** 성문이 열려 있는지는 맵 상태가 아니다(정착민 위치). 렌더 층 래퍼 `getFortRenderInfo(world, tile, config)`(`src/render/`)가 `getFortTileInfo`에 `gateOpen`(그 성문 칸과 4방향으로 이어진 성문 칸 무리 위에 정착민이 1명이라도 서 있으면 `true`)을 더해 돌려준다 — 시뮬 규칙 아님(그림만).
  - 출처: 작업 메시지 Y 3("렌더 정보 한 함수 — 재료 단계 · 연결 마스크 · 바깥 가장자리 · 성문 방향 · 열림, S3에서 연결"), `해석(PR-S 1A)`(맵 순수 조회 + 렌더 래퍼로 열림 · 열림 = 정착민이 성문 무리 위) · 상태: `1A`

### 4-11. 식물 위 청사진 — 자동 베기 (`PR-AC`, 2026-12-15)

- **`MAP-82` 식물 위 청사진 자동 베기 지정** — 청사진(구조물 `MAP-21` · 설비 `MAP-53`)을 **`clearForBuild` 오브젝트**(나무 `tree` · 산딸기 덤불 `berryBush`) 칸에 놓으면 `naturalObject`로 거절하지 않고, 그 식물을 없애는 지정을 저절로 내린다(림월드처럼). 바위 · 광맥처럼 지나갈 수 없는 자연물과 그 밖의 오브젝트는 지금처럼 `naturalObject`다.
  - **설정:** `MapObjectSpec.clearForBuild?: boolean`(없으면 `false`) — `true`인 오브젝트만 청사진 아래에 올 수 있다. 데이터: `tree` · `berryBush` = `true`. 나머지(`rockHill` · `steelVein` · `ruin` · `bedrock` · `orbitalBeamNode` · `shelterHatch` · `debris`) = 없음. 설정 테스트: `clearForBuild`인 오브젝트는 `passable`이고 `harvest ≠ null`이다. 로직은 이 속성과 `harvest.designation`만 읽고 오브젝트 id로 분기하지 않는다(`ARCH-18`).
  - **① 배치:** `MAP-21` · `MAP-53`의 `naturalObject`는 `clearForBuild`가 아닌 오브젝트에만 걸린다. 판정 순서와 나머지 사유는 그대로다(식물 칸에도 `layerOccupied` · `blueprintExists` · `roofUnsupported` 등은 그대로 판정 — 거부된 칸에는 지정을 내리지 않는다).
  - **② 저절로 내리는 지정:** 청사진이 놓이면 — 구조물은 이번에 받아들여진 칸마다(입력 순서), 설비는 발자국 칸마다(row-major) — 그 칸에 `clearForBuild` 오브젝트가 있을 때:
    - 지정이 없으면 `designations["<i>"] = { kind: harvest.designation, tile: i, workDone: 0, autoClear: true }` — 그 오브젝트의 수확 지정 그대로(나무 = `chop` 벌목, 덤불 = `forage` 채집). 그래서 화면 표시 · 작업 열 · 스킬 · 작업량은 지금 벌목 · 채집과 같다(`MAP-25`, [`world.md`](world.md) `WLD-41`).
    - 이미 `autoClear` 지정이 있으면(다른 레이어 청사진이 먼저 내린 것) 그대로 둔다.
    - 사람이 내린 지정(키 없음)이 있으면 — 완료 때 오브젝트를 없애는 지정(벌목)은 **그대로 둔다**(어차피 나무가 없어진다. `autoClear`를 붙이지 않으므로 청사진을 취소해도 남는다). 완료 때 오브젝트를 남기는 `forage`(`MAP-26`)에는 `autoClear: true`를 붙인다(종류 · `workDone` 유지 — 자동 채집은 익은 열매도 거두므로 사람의 채집을 포함한다).
    - 바뀐 지정이 없으면 `designations`는 같은 참조(`MAP-29`). 지정은 변경 깃발을 켜지 않는다(`MAP-28`). 결과 형식(`placed` · `rejected` · `lastPlacement`)은 그대로다.
  - **③ 여러 칸:** 드래그 · 2×2 성문 · 큰 설비가 식물 칸 여러 개를 덮으면 칸마다 따로 지정한다(지정은 칸 단위 — `MAP-24`).
  - **④ 완료:** `autoClear` 지정의 완료(`MAP-26`)는 **언제나 오브젝트를 지운다** — 벌목은 지금과 같고(산출 `harvest.yield` = 목재 `[T 25]`), `autoClear` 채집은 덤불을 지운다(`objects[i] = null`, 맵 산출 `harvest.yield` = `{}`, 깃발 `nav + room + power`). 익은 열매 · 재성장 기록 정리는 월드(`WLD-158` ②).
  - **⑤ 취소 · Undo · 지붕 붕괴 회수:** `cancelBlueprints`(`MAP-22`) · `undoLastPlacement`(`MAP-23`) · **`collapseUnsupportedRoofs`(`MAP-73` — 받침을 잃은 지붕 청사진 취소, 검수 수정 2026-12-15)**가 청사진을 지운 뒤, 지운 청사진들의 발자국(`MAP-54`) 칸마다 `autoClear` 지정이 있고 **남은 청사진이 그 칸을 덮지 않으면**(어느 레이어의 `"<layer>:<i>"`도 없고, 어느 설비 청사진 발자국에도 들지 않음) 그 지정을 지운다. 사람이 내린 지정(키 없음)은 그대로다. 결과에 `withdrawn: TileIndex[]`(회수한 칸, 오름차순 · 중복 없음)를 더한다 — 월드가 그 지정을 잡은 작업을 취소한다(`WLD-158` ③, 지붕 붕괴는 `WLD-152`). 회수가 없으면 `designations`는 같은 참조. "남은 청사진이 덮는다"는 공용 조회 **`isTileUnderBlueprint(map, tile, buildConfig)`**(어느 레이어의 `"<layer>:<i>"` 청사진이 있거나 그 칸이 어느 설비 청사진 발자국에 듦)와 같다 — 대상 시트(⑦)도 이 조회를 쓴다.
  - **⑥ 건설 대기 조회:** `isBlueprintAwaitingClear(map, blueprint, mapConfig, buildConfig)` = 청사진 발자국(`MAP-54`)의 어느 칸에 `clearForBuild` 오브젝트가 있다. 월드는 이것이 참인 청사진의 건설 `build` 후보를 만들지 않는다(`WLD-158` ① — 식물이 없어지기 전에는 그 칸 건설을 시작하지 않는다). 자원 투입은 막지 않는다.
  - **⑦ 그 밖:** 업그레이드 청사진(`MAP-78`)은 완공 구조물 위에만 놓여 식물 칸이 없다(규칙 불변). 파괴로 취소되는 청사진(`MAP-71` — 업그레이드 청사진뿐)도 식물 칸이 없어 회수할 것이 없다. 단, 받침을 잃어 취소되는 지붕 청사진(`MAP-73`)은 식물 칸 위에 있을 수 있어 ⑤로 회수한다(검수 수정 2026-12-15). `cancelDesignations`(`MAP-24`)는 `autoClear` 지정도 지운다(특례 없음 — 맵 · 월드 명령 그대로) — 그러면 그 청사진은 식물이 없어질 때까지 건설을 시작하지 않는다. **화면에서는 이 상태가 생기지 않게 한다**(검수 수정 2026-12-15): 지정을 지우는 화면 길 두 곳이 모두 청사진도 함께 지운다 — 명령 트레이 `[취소]` 도구(칠한 칸의 `cancelBlueprints` + `cancelDesignations`)와 **대상 시트 `[취소]`**(그 칸이 `clearForBuild` 오브젝트이고 `isTileUnderBlueprint`가 참이면 그 칸의 `cancelBlueprints` + `cancelDesignations`, 아니면 지금처럼 `cancelDesignations`만 — `UX-10`). ~~옛 문장: UI 취소 도구는 청사진과 지정을 함께 지우므로 화면에서는 이 상태가 생기지 않는다 — 해석.~~ (대상 시트 `[취소]` 누락 — 2026-12-15 검수 수정)
  - 출처: 디렉터 2026-12-15 메시지 AA 결정 1~4(식물 칸 청사진 → 자동 없애기 · 바위 · 광맥은 계속 막힘 · 나무 = 벌목과 같이 목재 25 · 덤불 = 익었으면 거두고 없앰 / 안 익었으면 그냥 없앰), `해석(PR-AC 1A)`(기존 벌목 · 채집 지정 + `autoClear` 표시 · 사람 벌목 유지 · 사람 채집 흡수 · 회수 = 남은 청사진이 없는 칸만 · 잔해는 대상 아님 · 지정 취소 특례 없음) · 상태: 구현 (`autoClear.ts`, `placeBlueprints`, `placeBuildingBlueprint`, `cancelBlueprints`, `undoLastPlacement`, `isBlueprintAwaitingClear`, `completeHarvest`)

## 5. 수식

```
index(x, y)       = y × width + x
chebyshev(a, b)   = max(|ax − bx|, |ay − by|)          (타일)
manhattan(a, b)   = |ax − bx| + |ay − by|              (타일)
rockFloorTarget   = round(rockFloor.targetRatio × |P|)   (타일 수 — PR-W3-0: 이전 width × height)
P                 = 생성 ④ 직후 외곽 암반(bedrock + 사면)이 아닌 타일 집합   (MAP-18 C, 협곡 통로·앞마당 포함)
d²(i)             = (x − hx)² + (y − hy)²            (해치 기준, MAP-14 구역·MAP-10 밴드·MAP-12 숲)
hatchCenter       = (round(hatch.centerXRatio × width), ⌊height / 2⌋)          (MAP-05, PR-W3-0 — 160×120 → (66, 60))

── PR-W3-0 외곽 bedrock 띠 (MAP-18 A) ──
dx = min(x, W − 1 − x),  dy = min(y, H − 1 − y),  R = bedrock.cornerRadius
e(x, y)           = min(dx, dy)                                  (dx ≥ R 또는 dy ≥ R)
                  = R − √((R − dx)² + (R − dy)²)                 (그 외 — 모서리 R×R 칸: 코너 라운딩)
T(x, y)           = thickness.min + (thickness.max − thickness.min) × n(x, y)       (n ∈ [0, 1) → T ∈ [min, max))
bedrock(x, y)     ⇔ e(x, y) < T(x, y)   → 섬 제거(가장자리와 4방향 비연결 bedrock 삭제) → 구멍 메우기(맵 중심과 4방향 비연결 칸 채움)

값 노이즈 1장 V (격자 간격 c, 격자값 V[i, j] = mapGen nextFloat ∈ [0, 1), 크기 (⌊(W−1)/c⌋ + 2) × (⌊(H−1)/c⌋ + 2), row-major 추첨):
  gx = px / c, gy = py / c, i = ⌊gx⌋, j = ⌊gy⌋, fx = gx − i, fy = gy − j, s(t) = t² (3 − 2t)
  value(V, px, py)  = lerp(lerp(V[i, j], V[i+1, j], s(fx)), lerp(V[i, j+1], V[i+1, j+1], s(fx)), s(fy))
FBM 필드 F (옥타브 o = 0 … octaves−1, 옥타브마다 격자 1장, 간격 c_o = cellSize / lacunarityᵒ):
  fbm(F, px, py)    = Σ_o gainᵒ × value(V_{F,o}, px, py) / Σ_o gainᵒ              (∈ [0, 1))
도메인 워핑 (필드 3개: warpX · warpY = bedrock.warp, main = bedrock.noise — 격자값 추첨 순서도 이 순서):
  qx = fbm(warpX, x, y),  qy = fbm(warpY, x, y)
  wx = clamp(x + warp.strength × (2 qx − 1), 0, W − 1),  wy = clamp(y + warp.strength × (2 qy − 1), 0, H − 1)
  n(x, y)           = fbm(main, wx, wy)

── PR-W3-0 사면 · 협곡 (MAP-18 B, MAP-19) ──
slope(t)          ⇔ objects[t] = null ∧ t ∉ C ∧ min_b chebyshev(t, b) ≤ slope.width   (b = bedrock 타일)
yc                = ⌊H / 2⌋ + nextInt(−canyon.centerYJitter, canyon.centerYJitter)
corridor          = x0 = W − L ≤ x ≤ x1 = W − 1,  y0 = yc − ⌊(w − 1)/2⌋ ≤ y ≤ y1 = y0 + w − 1
walls             = x0 ≤ x ≤ x1,  y0 − wallThickness ≤ y < y0  또는  y1 < y ≤ y1 + wallThickness   (bedrock)
C (협곡 영역)       = { (x, y) : x ≥ x0 − canyon.apron,  y0 ≤ y ≤ y1 }
mouthTile         = index(x0, yc),   entranceTiles = [index(W − 1, y) for y = y0 … y1]
outpostCenter     = (x0 − ⌊canyon.apron / 2⌋, yc)      (MAP-19 D 경계초소 배치 중심 — 기본 (x0 − 3, yc), 1B 보정)
protrusion k      = 벽에 붙은 length × depth 사각형, 오브젝트 canyon.protrusions.objects[k]   (k = 0 서쪽 rockHill · 1 동쪽 bedrock, 1B 보정)
A (항상 평지)       = { e(x, y) ≥ thickness.max + 2 × slope.width } ∩ { x < W − canyon.length − max(canyon.apron, slope.width) }
                    (설정 전제 테스트 전용 — 어떤 시드에서도 외곽 암반·협곡 영역·협곡 벽 사면이 될 수 없는 칸. 체비셰프 3칸 사면은 e를 최대 3√2 < 2 × 3만큼 넘는다)
zone(i)           = inner if d² ≤ innerRadius², middle if d² ≤ middleRadius², else outer
hillShape         = {t : |t − c|² ≤ r0²} ∪ ⋃ {t : |t − (c + o_k)|² ≤ r_k²} + 구멍 메우기   (MAP-06)
tileSpeed(i)      = MAP-31                             (배율, 무차원)
moveCost(i)       = 1 / tileSpeed(i)                   (PTH 진입 비용)
demolishWork(i)   = Σ structures[s].workTicks × demolish.workRatio
demolishRefund(r) = ⌊ Σ structures[s].cost[r] × demolish.refundRatio ⌋
indoor            = roofedCount / tileCount ≥ rooms.indoorRoofRatio
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | GDD 원문 / 비고 |
|---|---|---|---|---|---|
| 맵 크기 | 디렉터 확정 `[T 160×120]` | 160 × 120 | 타일 | `mapConfig.width/height` | "56×56 기준으로 시작해 MVP 테스트 중 조정" → PR-B 128×128 → PR-D 160×120(4:3) |
| 새 게임 맵 배치 (PR-W3-0) | 디렉터 확정 | `mountainEast` (`mountain × east`) 단일 | — | (생성기 고정 — 설정 키 없음) | `OQ-316`, 디렉터 2026-12-07 |
| `bedrock` 띠 두께 (PR-W3-0) | 디렉터 확정 `[F]` | 7~20 | 타일 | `mapConfig.bedrock.thickness` | `OQ-316` "두께 7~20칸" |
| `bedrock` 코너 반경 | `[T 28]` | 28 | 타일 | `mapConfig.bedrock.cornerRadius` | 해석(PR-W3-0 1A) — 설정 전제 `cornerRadius > thickness.max`(안쪽 모서리도 둥글게) |
| 두께 노이즈 격자 간격 / 옥타브 / 배율 / 감쇠 | `[T 24 / 3 / 2 / 0.5]` | | 타일 / 개 / 배 / 비율 | `mapConfig.bedrock.noise.cellSize/octaves/lacunarity/gain` | 해석(PR-W3-0 1A) — "2D FBM" |
| 도메인 워핑 격자 간격 / 옥타브 / 세기 | `[T 32 / 2 / 10]` | | 타일 / 개 / 타일 | `mapConfig.bedrock.warp.cellSize/octaves/strength` | 해석(PR-W3-0 1A) — "도메인 워핑" (배율·감쇠는 본 노이즈와 공유) |
| 채굴 사면 폭 | 디렉터 확정 `[F]` | 3 | 타일(체비셰프) | `mapConfig.slope.width` | `OQ-316` "안쪽 3칸" |
| 사면 광맥 패치 수 / 반경 | `[T 8 (6~10)]` / `[T 1]` | | 개 / 타일(체비셰프) | `mapConfig.slope.veins.count/radius` | 디렉터 "간헐적 `steelVein`", 수치는 해석(PR-W3-0 1A) |
| 협곡 폭 | 디렉터 `[T 11 (9~13)]` | 11 | 타일 | `mapConfig.canyon.width` | `OQ-316`, 디렉터 2026-12-07 |
| 협곡 길이 | 디렉터 `[T 38 (36~40)]` | 38 | 타일 | `mapConfig.canyon.length` | `OQ-316` |
| 협곡 세로 중심 흔들림 | 디렉터 확정 `[F]` | ±6 (160×120 → `y = 60 ± 6`) | 타일 | `mapConfig.canyon.centerYJitter` | 디렉터 2026-12-07 "`y = 60 ± 6`" |
| 협곡 벽 두께 (통로 위·아래) | `[T 8 (6~10)]` | 8 | 타일 | `mapConfig.canyon.wallThickness` | 해석(PR-W3-0 1A) |
| 바위 돌출부 수 | 디렉터 확정 `[F]` | 2 (상·하 벽 엇갈림) | 개 | `mapConfig.canyon.protrusions.count` | `OQ-316` "바위 돌출부 2곳" |
| 돌출부 오브젝트 (1번 서쪽 / 2번 동쪽) | 디렉터 확정 `[F]` (`1B` 보정) | `rockHill` / `bedrock` | — | `mapConfig.canyon.protrusions.objects` | 디렉터 2026-12-07 1A 검수 "비대칭 1+1" — 기지 쪽 채굴 가능 · 외곽 쪽 파괴 불능 |
| 돌출부 길이 / 깊이 / 끝 여백 | `[T 5 (4~6)]` / `[T 3 (2~4)]` / `[T 6]` | | 타일 | `mapConfig.canyon.protrusions.length/depth/margin` | 해석(PR-W3-0 1A) — 설정 전제 `width − depth > minPassageWidth` |
| 초입 앞마당 길이 (협곡 영역 `C`) | `[T 6]` | 6 | 타일 | `mapConfig.canyon.apron` | 해석(PR-W3-0 1A) — 경계초소 배치 중심 `x0 − ⌊apron/2⌋`(`1B` 보정, 설정 키 없음) |
| 해치 기준점 가로 비율 | 디렉터 확정 `[F]` | 0.41 (160폭 → `x = 66`) | 비율 | `mapConfig.hatch.centerXRatio` | `OQ-316` "`x ≈ 0.41W`" (세로 기준 `⌊H/2⌋`는 식 — 설정 키 없음) |
| 구역 경계 (안쪽 / 중간 바깥 경계) | `[T 25]` / `[T 35]` | | 타일(유클리드) | `mapConfig.zones.innerRadius/middleRadius` | 디렉터: 안쪽 ~25~35, 바깥 ~35~64 |
| 통로 최소 폭 | `[F]` | 3 | 타일 | `mapConfig.minPassageWidth` | "최소 폭 3칸을 보장" |
| 바위 언덕 (안쪽) 개수 / 반지름 / 로브 | `[T 2~3]` / `[T 2~3]` / `[T 0~1]` | | 개 / 타일 / 개 | `mapConfig.rockHills.inner` | 해석(초반 석재 노두) |
| 바위 언덕 (중간) 개수 / 반지름 / 로브 | `[T 4~6]` / `[T 4~6]` / `[T 1~3]` | | | `mapConfig.rockHills.middle` | 디렉터: 큼직한 천연 방벽 |
| 바위 언덕 (바깥) 개수 / 반지름 / 로브 | `[T 6~9]` / `[T 3~6]` / `[T 1~3]` | | | `mapConfig.rockHills.outer` | 디렉터: 외곽 암반 |
| 광맥 개수 / 크기 | `[T 5~8]` / `[T 2~3]` | | 개 / 타일 | `mapConfig.steelVeins.*` | 해석 |
| 폐허 군락 수 (안쪽 / 중간 / 바깥) | `[T 3~4 / 2~3 / 3~4]` | | 개 | `mapConfig.ruins.clusters` | 디렉터: 안쪽 폐허 밀집 |
| 군락당 잔해 수 | 디렉터 확정 | 3~5 | 개 | `mapConfig.ruins.piecesPerCluster` | "3~5개 잔해가 느슨하게 모인 소규모 군락" |
| 잔해 크기 / 군락 반경 / 군락 간격 | `[T 1~2]` / `[T 5]` / `[T 20]` | | 타일 | `mapConfig.ruins.pieceSize/clusterRadius/clusterSpacing` | 해석 |
| 잔해 배치 시도 | `[T 30]` | | 회 | `mapConfig.ruins.pieceAttempts` | 해석 |
| 폐허 숲 반경 / 나무 확률 | `[T 10]` / `[T 0.35]` | | 타일(유클리드) / 확률 | `mapConfig.ruins.forestRadius/forestTreeChance` | 디렉터: 숲 속 군락 |
| 폐허 부품 확률 / 수량 | `[T 0.3]` / `[T 1~2]` | | 비율 / 개 | `mapConfig.ruins.partsChance/partsAmount` | "확률적으로 부품 획득" |
| 궤도 송전 지점 개수 | `[F]` | 3 | 개 | `mapConfig.orbitalBeamNodes.count` | "3개 고정 배치" |
| 궤도 송전 지점 크기 | 디렉터 확정 | 2×2 | 타일 | `mapConfig.orbitalBeamNodes.size` | 설정 변경(2026-12-05) |
| 궤도 송전 지점 거리 밴드 (근 / 중 / 원, 앵커 기준) | `[T 16~24 / 28~34 / 40~50]` | | 타일(유클리드) | `mapConfig.orbitalBeamNodes.bands` | 디렉터: 근거리·중거리·원거리 / **PR-W3-0 디렉터 조정: 원거리 44~56 → 40~50** (2026-12-07) |
| 궤도 송전 지점 최소 간격 (앵커 간) | `[T 16]` | 16 | 타일(맨해튼) | `mapConfig.orbitalBeamNodes.minSpacing` | 해석(억까 방지) |
| 궤도 송전 지점 가장자리 여백 (발자국 4칸 전부) | 디렉터 확정 `[T 12]` | 12 | 타일(축별) | `mapConfig.orbitalBeamNodes.edgeMargin` | PR-D(2026-12-02), 설정 변경(2026-12-05) |
| 해치 중심 반경 / 시작 공터 | `[T 4]` / `[T 6]` | | 타일(체비셰프) | `mapConfig.hatch.*` | 해석 |
| 암석 바닥 비율 / 허용 오차 | 디렉터 `0.20` / `[T 0.02]` | | 비율 | `mapConfig.rockFloor.targetRatio/tolerance` | "약 20%" — **PR-W3-0: 분모 = 플레이 가능 평지 `P`**(`OQ-316`) |
| 나무 / 베리 밀도 (안쪽) | `[T 0.12]` / `[T 0.03]` | | 타일당 확률 | `mapConfig.vegetation.inner` | 디렉터: 안쪽 생존 자원 밀집 |
| 나무 / 베리 밀도 (중간) | `[T 0.08]` / `[T 0.01]` | | | `mapConfig.vegetation.middle` | 해석 |
| 나무 / 베리 밀도 (바깥) | `[T 0.06]` / `[T 0.01]` | | | `mapConfig.vegetation.outer` | 디렉터: 적 접근 여유 공간 |
| 배치 시도 횟수 | `[T 200]` | | 회 | `mapConfig.maxPlacementAttempts` | 해석 |
| 바위 / 광맥 / 폐허 / 나무 작업량 | `[T 250 / 300 / 300 / 150]` | | 작업량(틱@1.0) | `mapConfig.objects.<id>.harvest.workTicks` | 해석 |
| 산출 석재 / 강철(광맥) / 강철(폐허) / 목재 | `[T 20 / 20 / 30 / 25]` | | 개 | `mapConfig.objects.<id>.harvest.yield` | 폐허 강철 효율 > 광맥(GDD, config 테스트로 고정) |
| 실내 지붕 비율 | `[F]` | 0.75 | 비율(이상) | `mapConfig.rooms.indoorRoofRatio` | "지붕 덮임 75% 이상 시 실내" |
| 벽 비용 / 작업량 | `[T 석재 5 / 150]` | | 개 / 작업량 | `buildConfig.structures.wall` | `OQ-106` |
| 문 비용 / 작업량 | `[T 목재 10 / 200]` | | | `buildConfig.structures.door` | `OQ-106` |
| 바닥 비용 / 작업량 | `[T 석재 2 / 60]` | | | `buildConfig.structures.floor` | `OQ-106` |
| 지붕 비용 / 작업량 | `[T 없음 / 40]` | | | `buildConfig.structures.roof` | "지붕 지정" |
| 0티어 스킬 허들 | `[T 0]` | 0 | 레벨 | `buildConfig.structures.<id>.skillHurdle` | 0티어 기본 해금 |
| 철거 작업 배율 / 환급 비율 | `[T 0.5]` / `[T 0.5]` | | 비율 | `buildConfig.demolish.*` | 해석 (설비 철거에도 같은 배율, W2-0) |
| 전선 비용 / 작업량 | `[T 강철 1 / 20]` | | 개 / 작업량 | `buildConfig.structures.wire` | GDD 0티어 "전선", 해석(W2-0) |
| 전력 전도 (벽·문·바닥·전선 / 지붕) | 디렉터 확정 | `true` / `false` | — | `buildConfig.structures.<id>.conductsPower` | `OQ-120` |
| 설비 크기 (배전반·냉방기·난방기·환풍기·전등 / 발전기·태양광·식탁 / 축전기·침대 / 조리대·연구대) | 디렉터 W2-0 `[T]` | 1×1 / 2×2 / 1×2 / 2×1 | 타일 | `buildConfig.buildings.<id>.size` | 디렉터 W2-0 목록(크기·비용·작업량은 `[T]` 초기값) |
| 배전반 기지당 상한 | GDD | 1 | 기 | `buildConfig.buildings.powerPanel.maxPerBase` | GDD "배전반(1×1, 기지당 1기)" |
| 설비 전력 (발전기 / 태양광 낮 최대 / 냉·난방기 / 조리대 / 전등 / 그 외) | GDD 잠정 | +10 / +16 / −3 / −3 / −1 / 0 | ⚡ | `buildConfig.buildings.<id>.powerDelta` | GDD Block 1 전력 소비표 (계산은 `W2-1`) |
| 설비 통과 (침대만 통과 가능) | `[T]` | — | — | `buildConfig.buildings.<id>.passable` | 해석(W2-0) |
| 회전 가능 (축전기·냉방기·환풍기·조리대·연구대·침대) | `[T]` | — | — | `buildConfig.buildings.<id>.rotatable` | 해석(W2-0, 비정사각형·벽 삽입형) |
| 설비 비용 / 작업량 | `[T]` | 표 `src/data/buildConfig.ts` | 개 / 작업량 | `buildConfig.buildings.<id>.cost/workTicks` | 해석(W2-0, Claude 제안) |
| 설비 스킬 허들 | `[T 0]` | 0 | 레벨 | `buildConfig.buildings.<id>.skillHurdle` | 해석(W2-0) |
| 해금 연구 (0티어: 배전반·연구대·전등·침대·식탁) | GDD | `woodFiredPower` / `solarPower` / `climateControl` / `electricCooking` / `null` | — | `buildConfig.buildings.<id>.requiredResearch` | GDD 연구 트리, `OQ-125`(축전기 = 태양광) — 검증은 월드 `WLD-115`(W2-4, 맵은 읽지 않음) |
| 지형 이동 배율 (토양/암석) | `[T 1.0 / 1.0]` | | 배율 | `movementConfig.terrainSpeed` | `OQ-109` |
| 인공 바닥 / 문 이동 배율 | `[T 1.1]` / `[T 0.7]` | | 배율 | `movementConfig.structureSpeed` | `OQ-109` |
| (`PR-R`) 구조물 최대 체력 — 벽 / 문 | `[T 300]` / `[T 180]` | 300 / 180 | 체력 | `buildConfig.structures.{wall,door}.maxHp` | 운영 세션 제안: 적 3명(기관단총 · 카빈 · 권총, 구조물 피해 합 ≈ 31/초 — `CMB-47`) 집중 시 1배속 약 10초 / 약 6초 |
| (`PR-R`) 구조물 최대 체력 — 토낭 / 강화 방호벽 / ~~사격 단상~~ (`PR-S` S2 삭제) | `[T 250]` / `[T 600]` / ~~`[T 150]`~~ | | 체력 | `buildConfig.structures.<id>.maxHp` | 두 번째 엄폐선 — 방호벽은 벽의 2배(약 20초) · 토낭은 적이 넘어가 공격 대상 아님(S3 범위 피해 대비) · 단상은 S2 삭제 |
| (`PR-R`) 설비 최대 체력 (14종 공통) | `[T 150]` | 150 | 체력 | `buildConfig.buildings.<id>.maxHp` | 운영 세션 제안: 일반 벽의 절반 |
| (`PR-R`) 지붕 지지 범위 | `[T 6]` | 6 | 타일(유클리드) | `buildConfig.roofSupport.rangeTiles` | `OQ-336` 결정 5 |
| (`PR-S` S2) 방벽 최대 체력 — 나무 / 석재 / 강철 (성문 = 같은 단계) | `[T 1500]` / `[T 3000]` / `[T 6000]` | | 체력 | `buildConfig.structures.<rampart\|gate>*.maxHp` | 결정 5 "방벽만 체력이 매우 높다" — 일반 벽 300의 5 · 10 · 20배(적 3명 집중 ≈ 31/초에 약 48 · 97 · 194초, 공성 병기 피해는 S3) |
| (`PR-S` S2) 방벽 비용 / 작업량 — 나무 / 석재 더함 / 강철 더함 | `[T]` 목재 4 · 100 / 석재 6 · 120 / 강철 4 · 160 | | 개 · 작업량 (칸당) | `buildConfig.structures.rampart*.cost/workTicks` | 운영 세션 후보 — 추가 결정 B-2(첫 공성은 나무 고리를 닫을 수 있는 시점 뒤 — 비용은 S4 습격 흐름과 함께 거꾸로 맞춤) |
| (`PR-S` S2) 성문 재료 배율 | `[T 2]` | 2 | 배 | `buildConfig.gateCostMultiplier` | 결정 7 · 추가 결정 D "재료는 더 든다" |
| (`PR-S` S2) 방벽 · 성문 스킬 허들 | `[T 0]` | 0 | 레벨 | `buildConfig.structures.<rampart\|gate>*.skillHurdle` | 벽과 같음 |
| (`PR-R`) 구조물 수리 속도 비율 | `[T 2]` | 2 | 배 | `buildConfig.structureRepair.speedRatio` | 해석 d — 작업량 1당 `maxHp / workTicks × 2` 회복(만체력 수리 = 짓는 작업량의 절반, `WLD-151`) |

- 폐기된 값: 바위 언덕 `4×4~7×7` 직사각형(`[F]` → 디렉터 PR-B 폐기), 폐허 개수 `6~10`·크기 산포, 암석 패치 크기 `20~60`, 단일 식생 밀도, **(PR-W3-0)** 원거리 밴드 `44~56`(→ `40~50`), 해치 기준점 = 맵 중심(→ `0.41W`), 암석 바닥 분모 `W × H`(→ `|P|`), 평지 맵 생성(→ 협곡 맵 단일 모드).
- PR-W3-0 디렉터 수치 중 지시에 `[T]`가 붙지 않은 값(두께 7~20, 사면 3, 세로 흔들림 ±6, 돌출부 2곳, 해치 비율 0.41)은 `[F]`로 적었다 — `1B` 진입 전 디렉터 확인 대상([`OQ-316`](OPEN_QUESTIONS.md#oq-316) 해석 목록).

## 7. 난수 사용처 (`ARCH-05`)

| 사용처 | 범위 | 분포 | 스트림 | 추첨 시점 | 근거 |
|---|---|---|---|---|---|
| 외곽 띠 노이즈 격자값 (PR-W3-0) | `[0, 1)` | 실수 균등 | `mapGen` | 생성 ② 격자점마다 1회 — 필드 순 `warpX → warpY → main`, 필드 안 옥타브 오름차순, 격자 안 row-major | `MAP-18` A |
| 협곡 세로 중심 (PR-W3-0) | `⌊H/2⌋ ± centerYJitter` | 정수 균등 | `mapGen` | 생성 ③ 1회 | `MAP-19` A |
| 돌출부 첫 벽 · 시작 열 (PR-W3-0) | `{0, 1}` / 서쪽·동쪽 절반 구간 안 | 정수 균등 | `mapGen` | 생성 ③ 첫 벽 1회 → 돌출부마다 시작 열 1회 | `MAP-19` C |
| 사면 광맥 중심 (PR-W3-0) | 사면 타일 목록(row-major) | 정수 균등(1개) | `mapGen` | 생성 ④ 패치마다 1회 | `MAP-18` B |
| 해치 위치 | 기준점(`round(0.41W)`, `⌊H/2⌋`) ± `centerRadius` | 정수 균등(x, y 각 1회) | `mapGen` | 생성 ⑤(PR-W3-0 — 구 ②) 1회 | `MAP-05` |
| 경계초소 잔해 수 · 크기 · 위치 (PR-W3-0) | 3~5 / 1~2 / `outpostCenter` ± R (`1B` 보정) | 정수 균등 | `mapGen` | 생성 ⑥ 시도마다 | `MAP-19` D |
| 구역별 언덕 개수 · 광맥 개수 · 구역별 군락 수 | config 범위 | 정수 균등 | `mapGen` | 구역(종류)별 1회 | `MAP-06~08` |
| 언덕 반지름 · 중심 · 로브(수·오프셋·반지름) | config 범위 / 구역 안 | 정수 균등 | `mapGen` | 시도마다 | `MAP-06` |
| 광맥 크기·위치 | config 범위 / 여백 안 | 정수 균등 | `mapGen` | 시도마다 | `MAP-07` |
| 군락 중심 · 잔해 수 · 잔해 크기·위치 | 구역 안 / 3~5 / 1~2 / 중심 ± R | 정수 균등 | `mapGen` | 시도마다 | `MAP-08` |
| 궤도 송전 지점 앵커 위치 | 밴드 사각형 안 | 정수 균등(x, y 각 1회) | `mapGen` | 시도마다 | `MAP-10` |
| 암석 바닥 번짐 | 현재 후보 목록 | 정수 균등(후보 1개) | `mapGen` | 번짐 1칸마다 | `MAP-11` |
| 식생 | `[0, 1)` | 실수 균등 | `mapGen` | 후보 타일마다 1회 | `MAP-12` |
| 폐허 부품 | 확률 / 1~2 | 베르누이 / 정수 균등 | `mapGen` | 폐허 타일마다 1회 (생성 시, 해체 시 아님) | `MAP-08` |

- 개별 추첨 횟수·순서(예: 구역 안 중심 추첨 방식, 후보 목록 관리 방식)는 구현이 정하되, 같은 시드 → 같은 맵(`MAP-04`)과 `MAP-05~19`의 불변식을 반드시 만족한다. PR-W3-0 노이즈는 §5 식(값 노이즈 · FBM · 도메인 워핑)을 기준 구현으로 따른다 — 불변식(`MAP-18` A 두께 귀결)은 노이즈 세부와 무관하게 성립해야 한다.

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 |
|---|---|---|
| 지물·군락 배치가 `maxPlacementAttempts`회 실패 | 그 지물·군락 생략(개수 하한 미달 허용 — 단 현 config는 10시드 테스트로 하한 충족 고정), 궤도 송전 지점만 row-major 대체(2×2·여백 유지)로 3개 보장 | `MAP-06~08`, `MAP-10` |
| 군락 잔해가 하한(3) 미만으로만 놓임 | 그 군락의 잔해 전부 되돌리고 다음 시도 | `MAP-08` |
| 언덕 로브 오프셋이 주 원판 밖 | 그 로브만 버림(추첨은 소비) | `MAP-06` |
| 언덕 합집합에 갇힌 빈 칸 | 구멍 메우기로 언덕에 포함(갇힌 통과 타일 없음) | `MAP-06`, `MAP-13` |
| 중간 언덕이 안쪽 구역에 걸침 | 그 시도 거부(안쪽 평지 보장) — 바깥쪽으로 넘치는 것은 허용 | `MAP-06` |
| 언덕·광맥만으로 암석 목표 초과 | 번지지 않음(허용 오차 안이어야 함) | `MAP-11` |
| 번짐 후보 소진 | 그 자리에서 멈춤(허용 오차 테스트로 검출) | `MAP-11` |
| 해체로 군락 일부만 남음 | 남은 잔해는 같은 id, 조회 결과에서 해체된 타일만 빠짐 | `MAP-15`, `MAP-26` |
| 0개 배치된 배치 명령 | `lastPlacement` 유지 | `MAP-21` |
| Undo 대상 청사진이 이미 완공 | 완공 구조물 유지, 남은 청사진만 취소 | `MAP-23` |
| 같은 타일 재지정 | `alreadyDesignated` 거부 | `MAP-24` |
| ~~오브젝트 위 청사진(나무 포함)~~ | ~~`naturalObject` 거부 — 먼저 벌목·채굴~~ (`PR-AC` 2026-12-15 개정 — 아래 세 줄) | `MAP-21` |
| (`PR-AC`) 나무 · 산딸기 덤불 위 청사진 | 받아들이고 식물 칸마다 자동 베기 지정(`autoClear`). 건설은 식물이 없어진 뒤 시작 | `MAP-82` |
| (`PR-AC`) 바위 · 광맥 · 폐허 · 기반암 · 궤도 송전 지점 · 해치 · 잔해 위 청사진 | 지금처럼 `naturalObject` 거부 — 먼저 채굴 · 해체 | `MAP-21`·`53`·`82` |
| (`PR-AC`) 사람이 벌목 지정한 나무 위 청사진 → 취소 | 벌목 지정은 남는다(`autoClear` 아님). 사람이 채집 지정한 덤불은 청사진을 놓을 때 자동 채집이 되어, 취소하면 함께 회수된다 | `MAP-82` ②·⑤ |
| (`PR-AC`) 같은 식물 칸에 두 레이어 청사진(전선 + 벽) → 하나만 취소 | 남은 청사진이 칸을 덮으므로 자동 지정 유지 | `MAP-82` ⑤ |
| (`PR-AC`) 자동 지정만 지정 취소 명령으로 지움(맵 · 월드 명령 직접) | 청사진은 남고 식물이 없어질 때까지 건설 대기(다시 벌목 지정하거나 청사진을 취소 후 다시 놓는다). 화면에서는 생기지 않음(아래 줄) | `MAP-82` ⑦ |
| (`PR-AC` 검수 수정) 청사진 아래 나무 · 덤불을 탭 → 대상 시트 `[취소]` | 그 칸의 청사진(모든 레이어 · 덮는 설비 청사진)과 지정을 함께 취소 — 명령 트레이 `[취소]` 도구와 같음. 청사진이 없는 식물 · 다른 오브젝트는 지금처럼 지정만 취소 | `MAP-82` ⑦, `UX-10` |
| (`PR-AC` 검수 수정) 나무 위 지붕 청사진의 받침(벽)이 철거 · 파괴됨 | 지붕 청사진 취소(`MAP-73`)와 함께 그 칸 자동 지정 회수 · 그 지정을 잡은 작업 취소. 같은 칸을 다른 청사진이 덮으면 유지 | `MAP-73`·`82` ⑤ |
| (`PR-AC`) 지붕 받침 밖 나무 칸에 지붕 | `roofUnsupported` 거부 — 지정 없음 | `MAP-73`·`82` ① |
| (PR-W3-0) 노이즈가 띠 안쪽에 떠 있는 `bedrock` 섬·평지 쪽 구멍을 만듦 | 섬 제거·구멍 메우기 — 두께 7~20 귀결 유지 | `MAP-18` A |
| (PR-W3-0) 띠의 좁은 만 입구가 사면으로 막혀 갇힌 평지 | 사면(`rockHill`)으로 메움 — 단일 연결 유지 | `MAP-18` B, `MAP-13` |
| (PR-W3-0) 사면 광맥 패치가 겹치거나 사면 밖으로 걸침 | 겹친 칸은 한 번만 `steelVein`, 사면 밖 칸은 바꾸지 않음(추첨은 소비) | `MAP-18` B |
| (PR-W3-0) 협곡 통로가 외곽 띠·협곡 벽 `bedrock`을 지남 | 통로 칸의 `bedrock`을 지우고 `rockFloor` 바닥으로 연다 → 그다음 돌출부 | `MAP-19` B·C |
| (PR-W3-0) 경계초소 잔해가 하한(3) 미만으로만 놓임 | 되돌리고 다음 시도, 모두 실패하면 군락 생략(10시드 테스트로 존재 고정) — 구역 군락 id는 `0`부터 | `MAP-19` D, `MAP-08` |
| (PR-W3-0) 언덕·광맥·구역 폐허·궤도 송전 지점 후보가 협곡 영역 `C`에 걸림 | 그 시도 무효(대체 단계도 `C` 밖 유지) | `MAP-06`~`08`, `MAP-10` ⑥ |
| (PR-W3-0) 사면 채굴 | 일반 언덕·광맥과 같이 수확 — 드러난 칸은 `rockFloor` 평지, 그 너머 `bedrock`은 `invalidTarget` | `MAP-18` B, `MAP-24`·`26` |
| (`1B` 보정) 협곡 서쪽 돌출부(`rockHill`) 채굴 | 일반 언덕처럼 수확 → `rockFloor` 협곡 바닥, 그 열의 통로 폭 = `w`. 동쪽 돌출부(`bedrock`)는 `invalidTarget` | `MAP-19` C, `MAP-24`·`26` |
| (PR-W3-0) `bedrock`에 지정·청사진·설비·구역 | `invalidTarget` / `naturalObject` / `naturalObject` / `impassable` 거부 | `MAP-03`, `MAP-21`·`24`·`53`·`61` |
| (PR-W3-0) 플레이어가 협곡을 벽·문으로 완전히 막음 | 안쪽 평지 전체가 방 1개(`indoor = false`)가 되어 실외와 같다. 막지 않음(입구 봉쇄 경고는 `AST-05`) | `MAP-40` |
| (`PR-R`) 설비 발자국 한 칸이 공격받아 체력 0 | 설비 전체가 사라지고 발자국 **모든 칸**이 잔해 | `MAP-71` |
| (`PR-R`) 벽이 부서져 지붕 칸에서 6칸 안 받침이 없어짐 | 그 지붕 칸만 사라짐(피해 없음). 다른 받침이 6칸 안에 남은 지붕은 그대로 | `MAP-73` |
| (`PR-R`) 벽 청사진만 있는 곳에 지붕 지정 | `roofUnsupported` 거부(받침은 완공만) | `MAP-73` |
| (`PR-R`) 손상된 벽 철거 | 환급은 지금 규칙 그대로(`MAP-26` — 체력 비례 없음), `structureHp` 항목 삭제 | `MAP-26`·`70` |
| (PR-W3-0) v1~v9 세이브의 평지 맵 | `layout = 'legacy'`, `canyon = null` — 지형·오브젝트·건물 무손실, 협곡·`bedrock`을 소급 생성하지 않음 | [`world.md`](world.md) `WLD-95` |

## 9. 수용 테스트 목록

> 테스트 이름 앞에 규칙 ID를 붙인다. 검수관(`REV-02`)이 이 표로 규칙 ID ↔ 테스트를 대조한다.

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `MAP-01` | `map.test.ts` › `MAP-01 grid & coordinates` › `MAP-01 row-major index round trip and blueprint key format` | ✅ 커버 |
| `MAP-02` | — | ❌ 미커버 (사유: 지형 2종은 config 정의, 생성 테스트가 전제로만 사용) |
| `MAP-03` | `map.test.ts` › `config spec values` › `MAP-03/20 registries cover every id with structural rules` | ✅ 커버 |
| `MAP-04` | `map.test.ts` › `MAP-04 deterministic generation` › `MAP-04 same seed -> deeply equal map and rng; different seeds differ` | ✅ 커버 |
| `MAP-04` | `map.test.ts` › `MAP-04 deterministic generation` › `MAP-04 initial bookkeeping and layer sizes` | ✅ 커버 |
| `MAP-04` | `map.test.ts` › `MAP-04 deterministic generation` › `MAP-04/42 the saved map fields are plain JSON (derived TypedArray caches excluded)` | ✅ 커버 |
| `MAP-04` | `map.test.ts` › `MAP-04 deterministic generation` › `MAP-04 does not mutate the input rng state` | ✅ 커버 |
| `MAP-05` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-05 exactly one shelter hatch near the centre and an object-free start clearing` | ✅ 커버 |
| `MAP-05` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-11 rock floor ~20%: every rock-floor patch touches a hill or vein; clearing, ruins, orbital beam nodes (all footprint tiles), hatch stay soil` (공터 토양) | ✅ 커버 |
| `MAP-06` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-06/14 rock hills: organic cut-corner blobs on rock floor, zone-bound, per-zone counts and sizes` | ✅ 커버 |
| `MAP-07` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-07 steel veins are solid rectangles on rock floor outside the inner zone, count within range` | ✅ 커버 |
| `MAP-08` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-08 ruins form clusters of 3~5 loose rectangular pieces; ruinClusterByTile covers exactly the ruin tiles` | ✅ 커버 |
| `MAP-08` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-08 clusters keep their spacing and ruins are denser in the inner zone` | ✅ 커버 |
| `MAP-08` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-08 pre-rolled parts only on ruin tiles` | ✅ 커버 |
| `MAP-09` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-09 passages between impassable natural features are at least 3 tiles wide; 3-tile edge margin` | ✅ 커버 |
| `MAP-10` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-10 exactly 3 orbital beam nodes: 2x2 footprints anchored in near / mid / far bands, spaced apart, inside the edge margin, outside the start clearing, on soil` | ✅ 커버 (설정 동기화) |
| `MAP-10` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-10 fallbacks keep the edge margin and the 2x2 footprint: row-major first valid anchor, then the same without the spacing rule` | ✅ 커버 (설정 동기화) |
| `MAP-10` | `map.test.ts` › `config spec values` › `MAP-10 every band keeps 2x2 anchor candidates inside the edge margin for every possible hatch tile (3 orbital beam nodes always fit)` | ✅ 커버 |
| `MAP-03` · `MAP-21` · `MAP-53` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-03/21/53 every footprint tile of a generated node is passable, has no harvest and rejects blueprints and buildings (naturalObject)` | ✅ 커버 (설정 동기화) |
| `MAP-16` | `map.test.ts` › `MAP-16 orbital beam node footprints` › `MAP-16 generated maps: one config-size footprint per anchor, in anchor order` · `MAP-16 a legacy single node tile (WLD-88) or a footprint leaving the grid is reported 1x1; the input is not mutated` | ✅ 커버 (설정 동기화) |
| `MAP-11` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-11 rock floor ~20%: every rock-floor patch touches a hill or vein; clearing, ruins, orbital beam nodes (all footprint tiles), hatch stay soil` | ✅ 커버 |
| `MAP-12` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-12 vegetation only on soil outside the clearing; berry density per zone follows config` | ✅ 커버 |
| `MAP-12` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-12 ruin forests: trees next to ruins follow forestTreeChance; outer zone far from ruins follows its treeChance` | ✅ 커버 |
| `MAP-13` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-13 all passable tiles form one 4-connected region` | ✅ 커버 |
| `MAP-13` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-03 regression on generated 160x120 maps: hatch -> every orbital beam node tile is a valid shortest path (BFS oracle)` | ✅ 커버 |
| `MAP-14` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-14 getMapZone matches the squared-distance rule on generated maps` | ✅ 커버 |
| `MAP-14` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-14 zone boundaries are inclusive on the inner side (d = radius belongs to the inner zone)` | ✅ 커버 |
| `MAP-14` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-06/14 rock hills: organic cut-corner blobs on rock floor, zone-bound, per-zone counts and sizes` (언덕 구역 규칙) | ✅ 커버 |
| `MAP-15` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-15 getRuinClusterTiles returns the whole cluster (ascending) from any of its tiles, [] elsewhere` | ✅ 커버 |
| `MAP-15` | `map.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-15/26 a deconstructed ruin leaves its cluster; the rest keeps the id` | ✅ 커버 |
| `MAP-20` | `map.test.ts` › `config spec values` › `MAP-03/20 registries cover every id with structural rules` | ✅ 커버 |
| `MAP-21` | `map.test.ts` › `MAP-21 blueprint placement` › `MAP-21 places blueprints in input order and records lastPlacement` | ✅ 커버 |
| `MAP-21` | `map.test.ts` › `MAP-21 blueprint placement` › `MAP-21 rejection reasons in order: outOfBounds, naturalObject, layerOccupied, blueprintExists` | ✅ 커버 |
| `MAP-21` | `map.test.ts` › `MAP-21 blueprint placement` › `MAP-21 different layers coexist on one tile` | ✅ 커버 |
| `MAP-21` | `map.test.ts` › `MAP-21 blueprint placement` › `MAP-21 a placement with zero placed keeps lastPlacement` | ✅ 커버 |
| `MAP-22` | `map.test.ts` › `MAP-22/23 cancel & undo` › `MAP-22 cancels every layer on the tiles, tile order then layer order, delivered kept` | ✅ 커버 |
| `MAP-23` | `map.test.ts` › `MAP-22/23 cancel & undo` › `MAP-23 undo cancels only the last placement, then clears it` | ✅ 커버 |
| `MAP-23` | `map.test.ts` › `MAP-22/23 cancel & undo` › `MAP-23 undo skips blueprints that were already completed` | ✅ 커버 |
| `MAP-23` | `map.test.ts` › `MAP-22/23 cancel & undo` › `MAP-23/29 undo with nothing left to cancel keeps the blueprints reference and only clears lastPlacement` | ✅ 커버 |
| `MAP-24` | `map.test.ts` › `MAP-24 designations` › `MAP-24 valid targets per kind (data-driven harvest.designation, demolish on structures)` | ✅ 커버 |
| `MAP-24` | `map.test.ts` › `MAP-24 designations` › `MAP-24 rejection reasons: outOfBounds, invalidTarget, alreadyDesignated` | ✅ 커버 |
| `MAP-24` | `map.test.ts` › `MAP-24 designations` › `MAP-24 cancelDesignations removes only existing designations` | ✅ 커버 |
| `MAP-25` | `map.test.ts` › `MAP-25 required work & progress` › `MAP-25 object designation work = harvest.workTicks` | ✅ 커버 |
| `MAP-25` | `map.test.ts` › `MAP-25 required work & progress` › `MAP-25 demolish work = sum of structure work x workRatio` | ✅ 커버 |
| `MAP-25` | `map.test.ts` › `MAP-25 required work & progress` › `MAP-25 blueprint work, missing cost, delivery and work progress` | ✅ 커버 |
| `MAP-25` | `map.test.ts` › `MAP-25 required work & progress` › `MAP-25 designation work progress` | ✅ 커버 |
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26/28 mining a rock hill removes it, keeps rock floor, yields stone, raises every change flag` | ✅ 커버 |
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26 ruins pay the pre-rolled parts once (parts and cluster entries removed)` | ✅ 커버 |
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26 chopping a tree yields wood` | ✅ 커버 |
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26 demolish removes every structure and refunds floor(sum cost x refundRatio)` | ✅ 커버 |
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26 no designation -> same map, no yield` | ✅ 커버 |
| `MAP-27` | `map.test.ts` › `MAP-27/29 blueprint completion & structural sharing` › `MAP-27/28 completion writes the structure, removes the blueprint, raises the layer flags; other arrays shared` | ✅ 커버 |
| `MAP-29` | `map.test.ts` › `MAP-21 blueprint placement` › `MAP-29 placement copies no grid array and keeps dirtyFlags` | ✅ 커버 |
| `MAP-29` | `map.test.ts` › `MAP-22/23 cancel & undo` › `MAP-23/29 undo with nothing left to cancel keeps the blueprints reference and only clears lastPlacement` | ✅ 커버 |
| `MAP-30` | `map.test.ts` › `MAP-30/31 passability & tile speed` › `MAP-30 objects and building-layer structures decide passability` | ✅ 커버 |
| `MAP-31` | `map.test.ts` › `MAP-30/31 passability & tile speed` › `MAP-31 floor replaces terrain speed, building multiplies, roof ignored` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 a closed wall + door ring makes one room of its interior` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 indoor when roofed ratio >= 0.75 (inclusive)` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 an open gap (no door) means no room` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 room ids follow row-major order of their first tile; natural rock is a boundary` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 does not mutate the input map` | ✅ 커버 |
| `MAP-41` | — | ❌ 미커버 (사유: 전용 테스트 없음 — `WLD-70` 경유 간접 검증) |
| `MAP-20` | `map.test.ts` › `config spec values` › `MAP-03/20 registries cover every id with structural rules` (전선·설비 레지스트리 키) | ✅ 커버 (W2-0) |
| `MAP-21` | `map.test.ts` › `MAP-53 building blueprint placement` › `MAP-21/53 building-layer exclusivity: walls / doors cannot go on buildings or building blueprints; floor, roof, wire can` | ✅ 커버 (W2-0) |
| `MAP-22` | `map.test.ts` › `MAP-22/23/27/52 building blueprint cancel, undo and completion` › `MAP-22 a building blueprint is cancelled from any footprint tile, once, in the building slot of the first covering tile` | ✅ 커버 (W2-0) |
| `MAP-23` | `map.test.ts` › `MAP-22/23/27/52 building blueprint cancel, undo and completion` › `MAP-23 undo cancels the last building blueprint` | ✅ 커버 (W2-0) |
| `MAP-24` | `map.test.ts` › `MAP-24/25/26 demolishing buildings` › `MAP-24 demolish on any footprint tile is stored on the anchor; a second tile of the same building is alreadyDesignated` | ✅ 커버 (W2-0) |
| `MAP-25` | `map.test.ts` › `MAP-22/23/27/52 building blueprint cancel, undo and completion` › `MAP-25 building blueprints read cost / work / skill hurdle from the building registry` | ✅ 커버 (W2-0) |
| `MAP-25` | `map.test.ts` › `MAP-24/25/26 demolishing buildings` › `MAP-25 demolish work of a building = workTicks x workRatio (structures under it are not counted)` | ✅ 커버 (W2-0) |
| `MAP-26` | `map.test.ts` › `MAP-24/25/26 demolishing buildings` › `MAP-26/28 demolishing a building removes only it, refunds floor(cost x refundRatio) and raises its flags` | ✅ 커버 (W2-0) |
| `MAP-27` | `map.test.ts` › `MAP-22/23/27/52 building blueprint cancel, undo and completion` › `MAP-27/52 completion adds a building instance and a new occupancy cache; ids count up` | ✅ 커버 (W2-0) |
| `MAP-28` | `map.test.ts` › `MAP-28 change flags` › `MAP-28 mergeDirtyFlags is a field-wise OR and returns the first object when nothing is added` | ✅ 커버 (W2-0) |
| `MAP-28` | `map.test.ts` › `MAP-28 change flags` › `MAP-28 completing a structure raises only its layer flags: floor nav + power, roof room, wire power` | ✅ 커버 (W2-0) |
| `MAP-28` | `map.test.ts` › `MAP-28 change flags` › `MAP-28 flags accumulate (never cleared by map functions)` | ✅ 커버 (W2-0) |
| `MAP-28` | `map.test.ts` › `MAP-28 change flags` › `MAP-28 completing a building raises nav = !passable, room = !passable || roomBoundary, power = !passable || conductsPower` | ✅ 커버 (W2-0) |
| `MAP-28` | `map.test.ts` › `MAP-28 change flags` › `MAP-28 demolish raises the OR of the removed layers; a lone roof only room, a lone wire only power` | ✅ 커버 (W2-0) |
| `MAP-30` | `map.test.ts` › `MAP-30/54 buildings: passability, footprints and access tiles` › `MAP-30 an impassable building blocks every footprint tile; a passable one (bed) and blueprints do not` | ✅ 커버 (W2-0) |
| `MAP-40` | `map.test.ts` › `MAP-40 room boundaries from buildings` › `MAP-40 a wall-embedded cooler / vent closes the wall ring like a wall (OQ-122)` | ✅ 커버 (W2-0) |
| `MAP-40` | `map.test.ts` › `MAP-40 room boundaries from buildings` › `MAP-40 an impassable building that is not a room boundary (table) does not split or shrink the room` | ✅ 커버 (W2-0) |
| `MAP-42` | `map.test.ts` › `MAP-04 deterministic generation` › `MAP-04 initial bookkeeping and layer sizes` (Int32Array 캐시) | ✅ 커버 (W2-0) |
| `MAP-42` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 does not mutate the input map` (새 Int32Array) | ✅ 커버 (W2-0) |
| `MAP-50` | `map.test.ts` › `config spec values` › `MAP-50 building registry: integer footprints, wall-embedded devices are rotatable 1x1 impassable room boundaries` | ✅ 커버 (W2-0) |
| `MAP-50` | `map.test.ts` › `config spec values` › `director W2-0 building list (2026-12-02): sizes, one power panel per base, wall-embedded cooler / vent` | ✅ 커버 (W2-0) |
| `MAP-50` | `map.test.ts` › `config spec values` › `GDD Block 1 power table / OQ-120 / OQ-125: power deltas, conduction, research unlocks` | ✅ 커버 (W2-0) |
| `MAP-50` | `map.test.ts` › `MAP-50/51 building footprint & rotation` › `MAP-50 isBuildingKind follows the registry ids` | ✅ 커버 (W2-0) |
| `MAP-51` | `map.test.ts` › `MAP-50/51 building footprint & rotation` › `MAP-51 footprint = rotated size from the top-left anchor, row-major ascending; odd rotations swap w / h` | ✅ 커버 (W2-0) |
| `MAP-51` | `map.test.ts` › `MAP-50/51 building footprint & rotation` › `MAP-51 embed sides: front = facing neighbour (0 up, 1 right, 2 down, 3 left), back = opposite, -1 off the grid` | ✅ 커버 (W2-0) |
| `MAP-52` | `map.test.ts` › `MAP-22/23/27/52 building blueprint cancel, undo and completion` › `MAP-27/52 completion adds a building instance and a new occupancy cache; ids count up` | ✅ 커버 (W2-0) |
| `MAP-52` | `map.test.ts` › `MAP-22/23/27/52 building blueprint cancel, undo and completion` › `MAP-52 computeBuildingIdByTile rejects unknown kinds, footprints off the grid and overlaps with invalidSave` | ✅ 커버 (W2-0) |
| `MAP-53` | `map.test.ts` › `MAP-53 building blueprint placement` › `MAP-53 an accepted building: key building:<anchor>, rotation kept, lastPlacement, no grid copy, flags kept` | ✅ 커버 (W2-0) |
| `MAP-53` | `map.test.ts` › `MAP-53 building blueprint placement` › `MAP-53 rejection reasons (first failing check): invalidRotation, outOfBounds, naturalObject, layerOccupied, blueprintExists, maxPerBase, embedSideBlocked` | ✅ 커버 (W2-0) |
| `MAP-53` | `map.test.ts` › `MAP-53 building blueprint placement` › `MAP-53 maxPerBase counts completed buildings too` | ✅ 커버 (W2-0) |
| `MAP-54` | `map.test.ts` › `MAP-30/54 buildings: passability, footprints and access tiles` › `MAP-54 access tiles of one tile = its passable 4-neighbours in the order up, left, right, down` | ✅ 커버 (W2-0) |
| `MAP-54` | `map.test.ts` › `MAP-30/54 buildings: passability, footprints and access tiles` › `MAP-54 access tiles of a footprint: passable tiles around it, outside it, ascending, no duplicates` | ✅ 커버 (W2-0) |
| `MAP-54` | `map.test.ts` › `MAP-30/54 buildings: passability, footprints and access tiles` › `MAP-54 target / blueprint footprints` | ✅ 커버 (W2-0) |
| `MAP-55` | `map.test.ts` › `MAP-53 building blueprint placement` › `MAP-55 wires use their own layer: allowed under walls and buildings, not on natural objects, one per tile` | ✅ 커버 (W2-0) |
| `MAP-55` | `map.test.ts` › `MAP-28 change flags` › `MAP-28 completing a structure raises only its layer flags: floor nav + power, roof room, wire power` (전선 완공) | ✅ 커버 (W2-0) |
| `MAP-60` | `map.test.ts` › `MAP-60/61 zones` › `MAP-60 isValidZoneSettings` | ✅ 커버 (W2-0) |
| `MAP-61` | `map.test.ts` › `MAP-60/61 zones` › `MAP-61 createZone: normalized settings, ascending tiles, rejections in order outOfBounds -> impassable -> notSoil -> zoneOccupied` | ✅ 커버 (W2-0) |
| `MAP-61` | `map.test.ts` › `MAP-60/61 zones` › `MAP-61 growing zones accept soil only; a tile in another zone is zoneOccupied; nothing accepted => no zone` | ✅ 커버 (W2-0) |
| `MAP-61` | `map.test.ts` › `MAP-60/61 zones` › `MAP-61 addZoneTiles / removeZoneTiles / deleteZone` | ✅ 커버 (W2-0) |
| `MAP-62` | `zoneSettings.test.ts` › `MAP-62 setZoneSettings (W2-2, OQ-126)` › 4건 (모듈 노출·정규화 교체·거부 = 같은 객체·재배 작물 변경) | ✅ 커버 (W2-2) |
| `MAP-20`·`50`·`56`~`58` | `generate.test.ts` › 레지스트리 크기·속성 표 (`PR-W3-2A` 갱신 — 사물함 2×4 회전, 방어 구조물 3종, 레이더, `debris`) | `1B` (설정 — GREEN) |
| `MAP-26` | `generate.test.ts` › 폐허 산출 직물 (`PR-W3-2A`) | `1B` (설정 — GREEN) |
| `MAP-57` | `defense.test.ts` › 잔해 통행 · 지정 거부 · 건설 거부 (`PR-W3-2A`) | `1B` (속성 귀결 — GREEN 예상) |
| `MAP-24`·`26` | `zoneSettings.test.ts` › `MAP-24/26 forage designation (W2-2, FOOD-20)` › 3건 (덤불만 대상 · 지정만 제거 · 벌목 회귀) | ✅ 커버 (W2-2) |
| `PTH-01` | `pathfinding.test.ts` › `PTH-01/03 deterministic 4-direction A*` › `PTH-01 equal-cost detours prefer the upper route (up before down)` | ✅ 커버 |
| `PTH-01` | `pathfinding.test.ts` › `PTH-01/03 deterministic 4-direction A*` › `PTH-01 never moves diagonally and never enters impassable tiles` | ✅ 커버 |
| `PTH-02` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-02 prefers cheaper tiles over the shorter expensive route` | ✅ 커버 |
| `PTH-02` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-02 the start tile is not charged and may be impassable` | ✅ 커버 |
| `PTH-03` | `pathfinding.test.ts` › `PTH-01/03 deterministic 4-direction A*` › `PTH-03 tie-break f -> h -> index on an open grid: (0,0) -> (2,2) goes right first` | ✅ 커버 |
| `PTH-03` | `pathfinding.test.ts` › `PTH-01/03 deterministic 4-direction A*` › `PTH-03 same input twice gives the same path` | ✅ 커버 |
| `PTH-03` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-03 returns an optimal path on random grids (matches Dijkstra)` | ✅ 커버 |
| `PTH-03` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-03 handles a full MAP-01 (160x120) map corner to corner` | ✅ 커버 |
| `PTH-03` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-03 regression on generated 160x120 maps: hatch -> every orbital beam node tile is a valid shortest path (BFS oracle)` | ✅ 커버 |
| `PTH-04` | `pathfinding.test.ts` › `PTH-04 path format and empty results` › `PTH-04 start === goal returns []` | ✅ 커버 |
| `PTH-04` | `pathfinding.test.ts` › `PTH-04 path format and empty results` › `PTH-04 unreachable goal returns []` | ✅ 커버 |
| `PTH-04` | `pathfinding.test.ts` › `PTH-04 path format and empty results` › `PTH-04 impassable goal returns []` | ✅ 커버 |
| `PTH-04` | `pathfinding.test.ts` › `PTH-04 path format and empty results` › `PTH-04 out-of-range goal returns []` | ✅ 커버 |
| `PTH-04` | `pathfinding.test.ts` › `PTH-04 path format and empty results` › `PTH-04 excludes the start and includes the goal` | ✅ 커버 |
| `PTH-05` | `pathfinding.test.ts` › `PTH-05 multiple goals` › `PTH-05 picks the cheapest goal` | ✅ 커버 |
| `PTH-05` | `pathfinding.test.ts` › `PTH-05 multiple goals` › `PTH-05 start inside the goal set returns []` | ✅ 커버 |
| `PTH-05` | `pathfinding.test.ts` › `PTH-05 multiple goals` › `PTH-05 ignores impassable and out-of-range goals` | ✅ 커버 |
| `PTH-05` | `pathfinding.test.ts` › `PTH-05 multiple goals` › `PTH-05 skips unreachable goals and reaches a reachable one` | ✅ 커버 |
| `PTH-05` | `pathfinding.test.ts` › `PTH-05 multiple goals` › `PTH-05 equals findPath for a single goal` | ✅ 커버 |
| `PTH-06` | `pathfinding.test.ts` › `PTH-06 connected regions` › `PTH-06 labels components in row-major order of their first tile, impassable = -1` | ✅ 커버 |
| `PTH-06` | `pathfinding.test.ts` › `PTH-06 connected regions` › `PTH-06 uses 4-connectivity (diagonals do not connect)` | ✅ 커버 |
| `PTH-06` | `pathfinding.test.ts` › `PTH-06 connected regions` › `PTH-06 an open grid is a single region` | ✅ 커버 |
| `PTH-01~06` | `pathfinding.test.ts` › `PTH-01~06 typed-array grids (WLD-73 nav cache)` › `a Uint8Array / Float32Array grid gives the same paths and regions as the boolean / number arrays` | ✅ 커버 (W2-0) |
| `PTH-07` | `pathfinding.test.ts` › `PTH-07 purity` › `PTH-07 does not mutate the (frozen) grid` | ✅ 커버 |

**PR-W3-0 수용 테스트 (`1B` 작성 완료 · 2단계 통과)** — 아래 이름은 `1B` 커밋의 실제 테스트 이름이다. 기존 `MAP-05~15` 생성 불변식 테스트는 협곡 맵 기준으로 다시 썼다. 상태 `RED`는 생성기·흐름장 구현(2단계) 전까지 실패가 정상인 테스트다.

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `MAP-18` | `generate.test.ts` › `MAP-18/19 canyon map (10 seeds, 160x120)` › `MAP-18 bedrock band: e < thickness.min is always bedrock and e >= thickness.max never (outside the canyon); one 4-connected mass; no enclosed plain holes west of the canyon; rock floor under it` | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-18` | 〃 › `MAP-18 slope: every tile outside C within Chebyshev slope.width of bedrock is rockHill / steelVein on rock floor; the outer rock is only bedrock / rockHill / steelVein on rock floor; slope veins only on slope tiles; no enclosed pocket` | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-18` · `MAP-03` | 〃 › `MAP-03/18 bedrock is data-driven: impassable, no harvest (designate -> invalidTarget), blueprints / buildings -> naturalObject, zones -> impassable, a room boundary` (수작업 맵) | ✅ 1B 작성 (계약만으로 통과) |
| `MAP-19` | 〃 › `MAP-19 canyon corridor: width x length on the east edge, centre y = H/2 ± jitter, bedrock walls, rock-floor bottom, open at x = W - 1` | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-19` | 〃 › `MAP-19 two protrusions (1B: west rockHill / east bedrock) on opposite walls in the west / east halves; open width >= width - depth in every column; the west one belongs to the outer rock` | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-19` · `MAP-24`~`26` | 〃 › `MAP-19/24/26 (1B) the west protrusion is mined like a rock hill and opens rock-floor canyon bottom; the east protrusion rejects every designation (invalidTarget)` | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-19` | 〃 › `MAP-19 outpost ruin cluster id 0 around the outpost centre (x0 - floor(apron/2), yc) (3~5 pieces, pre-rolled parts); no slope, hill, vein, zone ruin or orbital beam node inside C` | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-19` | 〃 › `MAP-19 canyon meta: entry east, corridor bounds, mouthTile, entranceTiles = the corridor tiles of column W - 1 (plain JSON)` | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-04` | `generate.test.ts` › `MAP-04 deterministic generation` › 기존 4건 갱신 — `MAP-04 initial bookkeeping and layer sizes`에 `layout = 'mountainEast'`·`canyon ≠ null` 추가(나머지 3건은 그대로 협곡 맵에 적용) | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-05` | `generate.test.ts` › `MAP-05~15 generation invariants (10 seeds, 160x120)` › `MAP-05 exactly one shelter hatch near (round(0.41W), H/2) and an object-free start clearing outside the outer rock and the canyon area` | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-06`~`09` | 〃 › `MAP-06/14 rock hills (outside the outer rock): …, outside C, per-zone counts and sizes` · `MAP-07 steel veins (outside the outer rock) … outside the inner zone and C, count within range` · `MAP-08 ruins form clusters of 3~5 loose rectangular pieces (outpost id 0, zone clusters from 1, outside C); …` · `MAP-08 clusters (outpost included) keep their spacing and ruins are denser in the inner zone (per playable tile)` · `MAP-09 passages between impassable natural features are at least 3 tiles wide (the outer rock is one feature); 3-tile edge margin for interior features` — 구역별 개수 하한(10시드)은 기존 범위 그대로 | `MAP-08` 군락 수·`MAP-09`: ⏳ 1B 작성 (RED → 2단계 구현) / `MAP-06`·`07`·`08` 간격: 평지 맵에서도 통과(협곡 맵에서 재확인) |
| `MAP-10` | `MAP-10 exactly 3 orbital beam nodes: … outside the start clearing and C, on soil` · `MAP-10 fallbacks keep the edge margin, the 2x2 footprint and C: row-major first valid anchor, then the same without the spacing rule` · `config spec values` › `MAP-10 every band keeps 2x2 anchor candidates inside the edge margin and the always-plain area A for every possible hatch tile (3 orbital beam nodes always fit)` | 대체 단계: ⏳ 1B 작성 (RED → 2단계 구현) / 설정 전제: ✅ 1B 작성 (계약만으로 통과) |
| `MAP-11` | 〃 › `MAP-11 rock floor ~20% of the playable plain P (outer rock excluded): every rock-floor patch touches a hill, vein or bedrock; clearing, zone ruins, orbital beam nodes (all footprint tiles), hatch stay soil` | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-13` | 〃 › `MAP-13 all passable tiles form one 4-connected region reached from the canyon entrance; the only passable edge tiles are the entrance tiles` · 입구 → 해치는 `flowField.test.ts` 협곡 테스트, 해치 → 궤도 송전 지점 BFS 회귀는 기존 `pathfinding.test.ts`(생성 맵이 바뀌면 자동으로 협곡 맵) | ✅ 커버 (PR-W3-0 2단계) |
| `MAP-40` | `rooms.test.ts` › `MAP-40 canyon map (PR-W3-0)` › `MAP-40 canyon map: the outdoor flood enters from the canyon entrance; a sealed canyon makes one non-indoor room` (수작업 협곡) | ✅ 1B 작성 (계약만으로 통과) |
| `MAP-40` · `MAP-13` | 〃 › `MAP-40/13 generated canyon map: no room before building; walling the corridor next to the entrance makes the whole plain one non-indoor room` | ✅ 커버 (PR-W3-0 2단계) |
| `PTH-08` | `flowField.test.ts`(신규) › `PTH-08 flow field` › `PTH-08 distance = least entry cost to the nearest goal (Dijkstra / findPathToAny oracle on random grids)` | ✅ 커버 (PR-W3-0 2단계) |
| `PTH-08` | 〃 › `PTH-08 nextTile ties follow up -> left -> right -> down; goals, impassable and unreachable tiles are -1 (distance Infinity off the field)` | ✅ 커버 (PR-W3-0 2단계) |
| `PTH-08` 4 | 〃 › `PTH-08 next-tile comparisons use double precision (distances that differ below Float32 resolution are not ties)` | ✅ 커버 (PR-W3-0 2단계) |
| `PTH-08` | 〃 › `PTH-08 following nextTile from every reachable tile reaches a goal with total cost = distance (no cycles); nextTile matches the oracle rule on random grids` | ✅ 커버 (PR-W3-0 2단계) |
| `PTH-08` | 〃 › `PTH-08 multiple goals; impassable / out-of-range / duplicate goals ignored; no valid goal => nothing reachable` | ✅ 커버 (PR-W3-0 2단계) |
| `PTH-08` · `PTH-07` | 〃 › `PTH-08 typed-array grids give the same field; the (frozen) grid is not mutated; new arrays every call` | ✅ 1B 작성 (계약만으로 통과) (스텁도 만족 — 2단계에서 실제 값으로 재확인) |
| `PTH-08` | 〃 › `PTH-08 generated canyon map: every entrance tile reaches the hatch` | ✅ 커버 (PR-W3-0 2단계) |
| `PTH-08` · `ARCH-01` | `arch.test.ts` › `ARCH-01 (PTH, PR-W3-0): src/sim/pathfinding modules import only ./types (flow field PTH-08 included); index.ts re-exports its own modules` · `pathfinding.test.ts` › `pathfinding module surface` (`computeFlowField` 추가) | ✅ 1B 작성 (계약만으로 통과) |
| 설정 (PR-W3-0) | `generate.test.ts` › `config spec values` › `director PR-W3-0 (OQ-316, 2026-12-07 /grill-me + 1A review): …` · `[T] PR-W3-0 initial values (director [T] canyon size + 1A interpretation, 2026-12-07)` · `MAP-18/19 PR-W3-0 structural preconditions of the config (…)` · `MAP-05 every possible hatch tile keeps its whole start clearing inside the always-plain area A (map.md §5: …)` · `[T] initial values (…)`(원거리 밴드 `40~50`) | ✅ 1B 작성 (계약만으로 통과) |

**설정·아키텍처 테스트**

| 근거 | 테스트 | 상태 |
|---|---|---|
| `[F]` | `map.test.ts` › `config spec values` › `[F] confirmed values (GDD Block 1)` | ✅ 커버 |
| 디렉터 확정 | `map.test.ts` › `config spec values` › `director decisions (PR-B 2026-12-01, PR-D 2026-12-02, sync 2026-12-05): 160x120 (4:3), ~20% rock floor, 3~5 pieces per ruin cluster, one band per orbital beam node, 2x2 nodes, edge margin 12` | ✅ 커버 |
| `[T]` | `map.test.ts` › `config spec values` › `[T] initial values (Claude proposal, 2026-11-30 / 2026-12-01)` | ✅ 커버 |
| `[T]` W2-0 | `map.test.ts` › `config spec values` › `[T] W2-0 initial values (Claude proposal 2026-12-02): wire cost / work, building passability and rotation` | ✅ 커버 |
| 설정 전제 | `map.test.ts` › `config spec values` › `MAP-06/08/10/12/14 structural preconditions of the config` | ✅ 커버 |
| `OQ-109` | `map.test.ts` › `config spec values` › `OQ-109 base speed = 2.5 tiles per real second at 1x = 0.25 tiles per tick` | ✅ 커버 |
| `GDD §1` | `map.test.ts` › `config spec values` › `GDD §1: ruins give steel more efficiently than steel veins` | ✅ 커버 |
| `계약` | `map.test.ts` › `map module surface` › `implements the MapApi contract` | ✅ 커버 |
| `계약` | `pathfinding.test.ts` › `pathfinding module surface` › `implements the PathfindingApi contract` | ✅ 커버 (PR-W3-0: `computeFlowField` 추가) |
| PR-W3-0 디렉터 확정 | `generate.test.ts` › `config spec values` › `director PR-W3-0 (OQ-316, 2026-12-07 /grill-me + 1A review): bedrock band 7~20, slope 3, canyon centre jitter ±6, 2 protrusions (west rockHill / east bedrock), hatch x ratio 0.41, bedrock impassable without harvest` | ✅ 커버 (PR-W3-0) |
| PR-W3-0 `[T]` | `generate.test.ts` › `config spec values` › `[T] PR-W3-0 initial values (director [T] canyon size + 1A interpretation, 2026-12-07)` | ✅ 커버 (PR-W3-0) |
| PR-W3-0 설정 전제 | `generate.test.ts` › `config spec values` › `MAP-18/19 PR-W3-0 structural preconditions of the config (…)` · `MAP-05 every possible hatch tile keeps its whole start clearing inside the always-plain area A (…)` · `MAP-10 every band keeps 2x2 anchor candidates inside the edge margin and the always-plain area A for every possible hatch tile (…)` | ✅ 커버 (PR-W3-0) |
| `ARCH-01` | `arch.test.ts` › `ARCH-01 (PTH, PR-W3-0): src/sim/pathfinding modules import only ./types (flow field PTH-08 included); index.ts re-exports its own modules` | ✅ 커버 (PR-W3-0) |

**`PR-R` (2026-12-13) — `1B`에서 작성할 RED 테스트 (파일 · 이름은 `1B`가 확정):**

| 규칙 ID | 테스트 (예정) | 상태 |
|---|---|---|
| `MAP-20`·`50`·`56`·`70` 설정 | `generate.test.ts` › 레지스트리 — `building` 레이어 구조물 · 설비 전부 `maxHp ≥ 1`, 바닥 · 지붕 · 전선 `maxHp` 없음, 문 `enemyPassable false`, 받침 = 벽 · 문 · 냉방기 · 환풍기 · 암석 3종, `[T]` 값 고정 | `1B` |
| `MAP-70`·`71` | `structureHealth.test.ts`(신규) — 맞으면 체력이 깎이고 희소 기록, 0이면 잔해(설비 = 발자국 전부) · 깃발 · 지정 삭제 · 환급 없음, 철거 · 수리 시 항목 삭제, 입력 불변 | `1B` |
| `MAP-72`·`73` | `roofSupport.test.ts`(신규) — 6칸(유클리드 경계 포함) 지지 · 7칸 밖 지정 `roofUnsupported` · 받침이 사라지면 그 지붕만 붕괴 · 청사진 정리 · 받침 종류 | `1B` |
| `MAP-74` | `structureHealth.test.ts` — 진영별 분류(문: 정착민 `open` / 적 `breakable`, 토낭 적 `open`, 암반 `blocked`) | `1B` |

**`PR-S` S2 (2026-12-14) — `1B`에서 작성할 RED 테스트 (파일 · 이름은 `1B`가 확정):**

| 규칙 ID | 테스트 (예정) | 상태 |
|---|---|---|
| `MAP-20`·`56`·`75` 설정 | `generate.test.ts`(레지스트리) — 사격 단상 없음 · 방벽 · 성문 6종 공통 속성 · 사슬 불변식(다음 단계 하나 · 순환 없음 · 같은 성채) · 성문 체력 = 같은 단계 방벽 · 성문 비용 = 방벽 × 배율 · 단계가 오를수록 체력 증가 · `[T]` 값 고정 | `1B` |
| `MAP-76`·`77` | `fortification.test.ts`(신규) — 닫힌 2칸 고리 자동 = 바깥 줄 바깥 면만 · 2겹 성(떨어진 고리)은 고리마다 따로 · 열린 줄 = 해치에서 먼 면 · 화살표 = 그 방향 바깥 면 · 성문 한 비트(가장 많은 방향 · 동률 순서 · 없으면 해치 축) · 이어진 기존 성채 포함 · 입력 불변 | `1B` |
| `MAP-21`·`27`·`76` | `fortification.test.ts` — 청사진 `facing` 기록 · 완공 시 `facingByTile` 옮김 · 철거 · 파괴 시 삭제 | `1B` |
| `MAP-78`·`24`·`25`·`26` | `fortification.test.ts` — 업그레이드 거부 순서(`notUpgradable` · `blueprintExists` · `alreadyDesignated`) · 완공 = 종류만 교체 · 손상분 유지 · 바깥 방향 유지 · 누적 비용 환급 · 누적 철거 작업량 · 업그레이드 청사진이 있으면 철거 지정 `invalidTarget` | `1B` |
| `MAP-71` 개정 | `structureHealth.test.ts` — ~~파괴 결과 `facing`~~(2026-12-14 정정 삭제) · 업그레이드 청사진 취소 목록 · `facingByTile` 삭제 | `1B` |
| `MAP-79`·`80` | `fortification.test.ts` — 경계 분류 표(땅↔방벽 안쪽 면 · 바깥 면 · 방벽끼리 · 성문, **2026-12-14 정정: 방벽 → 바깥 땅 = `'blocked'` · 방벽 → 안쪽 땅 = `'descend'`**) · 나가기 금지 비트 순서 변환(위 0 · 왼 1 · 오른 2 · 아래 3) · 방벽 없으면 0 | `1B` |
| `MAP-80`·`PTH-10` | `fortification.test.ts` — 닫힌 고리 + 성문: 밖 → 안 길은 성문으로만, ~~안 → 밖은 방벽 넘어서도~~ **안 → 밖도 성문으로만(2026-12-14 정정)** · 성문 없는 고리 밖과 안은 다른 지역 | `1B` |
| `MAP-72`·`74` | `structureHealth.test.ts` · `roofSupport.test.ts` — 방벽 · 성문 받침 · 정착민 `open` · 적 `breakable` | `1B` |
| `MAP-81` | `fortification.test.ts` — `getFortTileInfo` 단계 · 연결 마스크 · 바깥 · 성문 방향 / 성채 아님 `null` | `1B` |

**`PR-AC` (2026-12-15) — `1B` 테스트 (2단계 구현 뒤 통과):**

| 규칙 ID | 테스트 | 상태 |
|---|---|---|
| `MAP-82` 설정 | `autoClear.test.ts`(map, 신규) › `MAP-82 config` — `clearForBuild` = 나무 · 덤불만, `passable` · `harvest ≠ null` | ✅ 통과 |
| `MAP-21`·`53`·`82` ①② | `autoClear.test.ts` › 벽 · 바닥 · 전선 · 지붕 · 설비(여러 칸) 청사진이 나무 · 덤불 칸에 놓이고 칸마다 `{ kind: harvest.designation, autoClear: true }` · 바위 · 광맥 · 폐허 · 해치 · 송전 지점 = `naturalObject` · 사람 벌목 유지 · 사람 채집에 `autoClear` · 식물 없는 배치는 `designations` 같은 참조 | ✅ 통과 |
| `MAP-26`·`82` ④ | `autoClear.test.ts` › `autoClear` 채집 완료 = 덤불 제거 · 산출 `{}` · 깃발 3종, 사람 채집은 덤불 유지, `autoClear` 벌목 = 목재 | ✅ 통과 |
| `MAP-22`·`23`·`82` ⑤ | `autoClear.test.ts` › 취소 · Undo가 자동 지정만 회수 · `withdrawn` · 남은 청사진이 덮는 칸 유지 · 설비 청사진을 다른 칸에서 취소 | ✅ 통과 |
| `MAP-82` ⑥ | `autoClear.test.ts` › `isBlueprintAwaitingClear` | ✅ 통과 |
| 기존 테스트 갱신 | `construction.test.ts` · `buildings.test.ts` · `roofSupport.test.ts`의 "나무 = `naturalObject`" 기대를 바위 · 폐허로 바꾼다 | ✅ 통과 |
| `MAP-73`·`82` ⑤ (검수 수정) | `autoClear.test.ts` › 받침을 잃은 나무 위 지붕 청사진 취소 → `withdrawn` · 자동 지정 회수, 다른 청사진이 덮으면 유지, 자동 지정이 없으면 `[]` · 같은 참조 | ✅ 통과 (검수 수정) |
| `MAP-82` ⑤⑦ (검수 수정) | `autoClear.test.ts` › `isTileUnderBlueprint` — 레이어 청사진 · 설비 청사진 발자국 · 빈 칸 | ✅ 통과 (검수 수정) |

## 10. 미결 사항

| 항목 | 요약 | 영향 규칙 |
|---|---|---|
| `[T]` 초기값 전체 | Claude 제안 초기값(구역 경계 25/35, 구역별 언덕·군락 수·반지름, 숲 반경·밀도, 궤도 송전 지점 밴드, 작업량·비용) — 디렉터 확정 또는 2주차 시뮬레이터 튜닝 | `MAP-05~14`, `MAP-20`, `MAP-25`, `MAP-26` |
| 렌더·UI 반영 | 카메라 범위·`[기지 복귀]` 칩(`P0-07`)·`[군락 전체 해체]`(`P0-08`) 배선 — PR-C 완료, 160×120 전략 줌 가로폭 맞춤 — PR-D | `MAP-01`, `MAP-15` |
| 벽 재질 3종 | GDD 0티어 "벽(목재/석재/강철)" — 1주차는 석재 벽 1종 | `MAP-20` |
| PR-W3-0 `[T]` 초기값 | 노이즈·워핑·코너 반경·사면 광맥·협곡 벽·돌출부·앞마당 — Claude 제안. `1B` 10시드 생성 테스트와 실기 화면 확인 뒤 디렉터 확정 | `MAP-18`, `MAP-19` |
| PR-W3-0 구역 지물 하한 | 플레이 가능 평지가 줄어 `outer` 언덕·군락 수가 하한(10시드 테스트)에 못 미칠 수 있다 — `1B`에서 실측, 미달이면 `[T]` 조정 | `MAP-06`~`08` |
| `bedrock` 렌더·문구 | Antigravity 선행 검수 완료본(외곽 직선 베벨 유기화 보정 포함) 이식 + `ARCH-17` 키 `bedrock`(`ko.ts` 표시명·`icons.ts`) — PR-W3-0 2단계. `docs/ART_PIPELINE.md`는 Antigravity 소관(이 PR에서 수정하지 않음) | `MAP-03`, `MAP-18` |
| 흐름장 월드 연결 | ✅ `PR-W3-2A` [`world.md`](world.md) `WLD-132`·[`combat.md`](combat.md) `CMB-37` — 목표 = 정문(없으면 해치), `dirtyFlags.nav` 재계산, 파생 캐시. **`PR-R`:** 정문 폐지 — 목표 = 쉘터 해치 이웃 칸(`WLD-133` 개정), 적 격자 = 돌파 비용(`CMB-46`) | `PTH-08` |
| `PR-W3-2A` `[T]` 초기값 | 방어 구조물 비용·작업량, 레이더 비용·기지당 1기, 폐허 직물 2 — [`OQ-334`](OPEN_QUESTIONS.md#oq-334) | `MAP-26`·`56`·`58` |
| 자연 오브젝트 전투 파괴 | ✅ `CMB-03`·`05` 확인 — 전투 격자 표에서 자연물은 폭파 불가(`breachable: false`). **`PR-R`:** 폭파 폐지 — 자연물은 적 `blocked`(`MAP-74`) | `MAP-03`, `OQ-317` |
| (`PR-R`) 구조물 체력 `[T]` | 벽 300 · 문 180 · 설비 150 · 토낭 250 · 방호벽 600 · 단상 150 · 지붕 6칸 · 수리 ×2 — 디렉터 확인 없이 임시값(`OQ-336` 추가 결정 A-5), 방벽 · 성문 체력은 S2 | `MAP-20`·`50`·`56`·`72` |
| (`PR-S` S2) 방벽 · 성문 `[T]` | 체력 1500 · 3000 · 6000 · 비용 · 작업량 · 성문 배율 2 — 디렉터 확인 없이 임시값(작업 메시지 Y), 밸런스는 1막 디자인 뒤 한꺼번에 | `MAP-75` |
| (`PR-S` S2) 방벽 · 성문 그림 | 회색 상자(단계 색 · 바깥 톱니 띠 · 성문 열림/닫힘) — 진짜 그림은 메시지 Z가 아틀라스에 굽고 S3에서 `MAP-81` 렌더 정보로 연결 | `MAP-81` |
| (`PR-R`) 부서지는 단계별 그림 | 체력 막대만(2D · gl 공통 덧그림) — 단계별 파손 그림은 나중 그래픽 PR | `MAP-70` |

---

## 11. `PTH` — 4방향 경로탐색 (`src/sim/pathfinding/`)

- **`PTH-01` 이웃 순서** — 모든 탐색은 4방향 `상(y-1) → 좌(x-1) → 우(x+1) → 하(y+1)` 고정 순서로 이웃을 연다. 대각선 이동 없음.
  - 출처: `ARCH-09`, `GDD §6-4` · 상태: 구현 (`findPath`, `findPathToAny`)
- **`PTH-02` 비용** — 타일 `t`로 들어가는 비용은 `grid.moveCost[t]`(> 0). 출발 타일 비용은 세지 않는다. `passable[t] = false`인 타일에는 들어가지 않는다(출발 타일은 통과 불가여도 출발 가능).
  - 출처: `OQ-109`, `MAP-31` · 상태: 구현 (`findPath`, `findPathToAny`)
- **`PTH-03` 최적 A* + 결정론적 동률** — 휴리스틱 `h = (가장 가까운 목표까지 맨해튼 거리) × (통과 가능 타일 중 최소 moveCost)`(허용 휴리스틱 → 최소 비용 경로 보장). 열린 목록에서 꺼내는 순서는 `f` 오름차순 → `h` 오름차순 → 타일 인덱스 오름차순. 이미 발견된 타일의 부모는 `g`가 **엄격히** 작아질 때만 바뀐다. **W2-4.5 ⑤ (성능, 결과 불변):** 격자에 `minMoveCost`가 있으면 그 값(= 위 최솟값과 정확히 같은 수여야 함, `WLD-73` `buildNav`가 설정)을 배율로 쓰고 전체 격자를 다시 훑지 않는다. 목표가 적을 때(1~4개) 거리장 생략 등 할당·순회 축소는 허용하되 경로·동률은 이 규칙 그대로다(참조 A* 동치 테스트). 상태: 구현 (W2-4.5 2단계 — `grid.minMoveCost` 사용, 유효 목표 1~4개는 거리장 생략)
  - 출처: `ARCH-09`, `해석(이 PR)`(동률 규칙) · 상태: 구현 (`findPath`, `findPathToAny`)
- **`PTH-04` 경로 형식** — 반환 = 출발 타일을 **제외**하고 목표 타일을 **포함**한 타일 인덱스 배열. 출발 = 목표(또는 목표 집합에 포함), 도달 불가, 목표가 통과 불가·격자 밖이면 빈 배열.
  - 출처: 사용자 지시(도달 불가 시 빈 경로), `해석(이 PR)` · 상태: 구현 (`findPath`, `findPathToAny`)
- **`PTH-05` 다중 목표** — `findPathToAny(grid, start, goals)`는 목표 집합 중 비용이 가장 작은 곳까지의 경로(동률은 `PTH-03` 순서로 먼저 꺼낸 목표). 통과 불가·격자 밖 목표는 무시한다.
  - 출처: `해석(이 PR)`(작업 위치 = 대상의 4방향 인접 타일 중 하나, `WLD-41`) · 상태: 구현 (`findPathToAny`)
- **`PTH-06` 연결 영역** — **(`PR-R` 개정: 지역 = 강연결 성분 `PTH-10` — 방향 차단 `PTH-09`가 없으면 아래와 같은 결과)** `computeRegions(grid)`: 통과 가능 타일의 4방향 연결 성분에 row-major 첫 타일 순으로 `0, 1, 2, …` 라벨, 통과 불가 `-1`. 결과는 새 `Int32Array`(W2-0, `WLD-73`). 격자의 `passable`은 불리언 배열 또는 `Uint8Array`(참 = 통과), `moveCost`는 수 배열 또는 `Float32Array`다. 월드는 이 라벨로 도달 가능 여부를 O(1)로 판정한다.
  - 출처: `ARCH-09`(Dirty 캐시), `해석(이 PR)` · 상태: 구현 (`computeRegions`)
- **`PTH-07` 순수 함수** — 입력 격자를 바꾸지 않으며 같은 입력 → 같은 출력.
  - 출처: `ARCH-03` · 상태: 구현 (`findPath`, `findPathToAny`, `computeRegions`) / PR-W3-0 `computeFlowField`도 적용 — 구현 (PR-W3-0 2단계)
- **`PTH-08` 흐름장 (Flow Field, PR-W3-0)** — `computeFlowField(grid: PathGrid, goals: readonly TileIndex[]): FlowField`, `FlowField = { width, height, distance: Float32Array, nextTile: Int32Array }`(두 배열 길이 `width × height`, 호출마다 새 배열). `src/sim/pathfinding/`의 순수 함수이며 `./types` 외 import 없음(`ARCH-01`).
  1. **유효 목표** = 격자 안·통과 가능 타일(같은 타일 중복은 1개로). 통과 불가·격자 밖 목표는 무시한다(`PTH-05`와 같음). 유효 목표가 없으면 모든 칸이 도달 불가다.
  2. **거리** — 유효 목표 전부를 거리 `0`에서 시작하는 **다중 출발 Dijkstra**(가중치 = 진입 비용 `moveCost`, 이웃 = 4방향 `PTH-01`). 통과 가능 타일 `v`의 `distance[v]` = `v`에서 가장 가까운 목표까지 **들어가는 타일들의 `moveCost` 합의 최솟값**(`v` 자신은 세지 않음 — `PTH-02`와 같은 비용, 곧 `findPathToAny(grid, v, goals)` 경로의 비용 합). 목표 = `0`. **통과 불가 타일과 도달 불가 타일 = `Infinity`**.
  3. **다음 칸** — 목표·통과 불가·도달 불가 타일의 `nextTile` = `-1`. 그 밖의 타일 `v`는 4방향 이웃 `u`(격자 안·통과 가능·도달 가능) 중 `distance(u) + moveCost[u]`가 가장 작은 칸이고, 값이 같으면 **이웃 순서 `상(y-1) → 좌(x-1) → 우(x+1) → 하(y+1)`에서 먼저 나온 칸**이다(`ARCH-09` 동률 고정). 이 최솟값은 `distance(v)`와 같다(최적 하강).
  4. **정밀도** — 거리 계산과 다음 칸 비교는 배정밀도(`number`)로 하고, 결과 `distance`만 `Float32Array`에 담는다(다음 칸 선택은 Float32 반올림의 영향을 받지 않는다). '같은 값'은 배정밀도 값이 정확히 같을 때다.
  5. **귀결(테스트로 검증):** 도달 가능한 모든 칸에서 `nextTile`을 따라가면 순환 없이 목표에 닿고 그 진입 비용 합 = `distance`(배정밀도 기준). 같은 입력 → 같은 출력, 입력 격자 불변(`PTH-07`), `passable`·`moveCost`의 TypedArray 표현(`WLD-73`)에서도 같은 결과. `grid.minMoveCost`는 쓰지 않는다(휴리스틱 없음).
  - **`PR-R` 개정 (2026-12-13):** 한쪽 방향 길(`PTH-09` `exitBlocked`)을 따른다. 접촉식 폭파 · 경로 차단 판정은 폐지(`CMB-40`~`42` 🗑) — 적은 돌파 비용 격자(`CMB-46`, `PTH-12`)의 흐름장을 따른다.
  - **쓰임 (3주차):** 적 이동·압박 전진(`OQ-328` — "2타일 전진" = 흐름장 다음 칸을 2번 따라감), 접촉식 폭파의 경로 차단 판정(`OQ-317` — 벽이 실제로 경로를 막는지)의 공용 기반. 월드 캐시 위치·목표 집합(기지 목표 타일들)·재계산 시점(`dirtyFlags.nav`일 때만 — `ARCH-09` 매 틱 재계산 금지)은 3주차 `CMB` 명세가 정한다. **PR-W3-0은 순수 함수·계약·테스트만** 넣는다(월드·세이브 불변 — 흐름장은 저장하지 않는다).
  - 출처: `ARCH-09`(흐름장 1장 · 4방향 고정 순서 · Dirty 재계산), 디렉터 2026-12-07 `/grill-me`(Dijkstra · `moveCost` 가중 · 상→좌→우→하 · 동률 고정 · 다중 목표 · 평면 TypedArray `distance: Float32Array`·`nextTile: Int32Array` · 도달 불가/목표 `-1` · 입력 불변 · `./types` 외 import 금지 · `OQ-328`·`OQ-317` 공용 기반), `해석(PR-W3-0 1A)`(거리 = 들어가는 칸 비용 합 · 다음 칸 = 이웃 순서 사후 선택 · 도달 불가·통과 불가 거리 `Infinity`(다음 칸 `-1`) · 통과 불가 칸은 출발점으로도 다루지 않음 · 배정밀도 비교 후 Float32 저장 · 중복 목표 1개) · 상태: 구현 (`computeFlowField`, PR-W3-0 2단계)

### 11-2. 길찾기 v2 (`PR-R`, 2026-12-13)

> 디렉터 메시지 R(2026-12-13) — 진영별 통행 · 비용, 한쪽 방향 길, 지역 판정. **이 PR은 계약 · 구현 · 테스트**를 넣고, 게임 안에서는 진영별 격자(적 돌파 `CMB-46`)와 지역 그래프(이동 명령 `WLD-153`)만 쓴다. 방벽 내려가기 같은 한쪽 방향 길은 **S2**가 쓴다. `src/sim/pathfinding/`은 계속 `./types` 외 import 없음(`ARCH-01`) · 결정론 · `ARCH-09` 이웃 순서.

- **`PTH-09` 한쪽 방향 길 (방향 차단)** — `PathGrid`에 선택 필드 `exitBlocked?: ArrayLike<number>`(길이 `W × H`, 칸마다 4비트): **비트 0 = 위(y−1)로 나가기 금지, 비트 1 = 왼쪽(x−1), 비트 2 = 오른쪽(x+1), 비트 3 = 아래(y+1)**(`PTH-01` 이웃 순서와 같은 순서). 없으면 모두 0(지금과 같음).
  - 칸 `i`에서 방향 `k`의 이웃 `j`로 **이동 가능** ⟺ `j`가 격자 안 · `passable[j]` · `(exitBlocked[i] >> k) & 1 = 0`. 들어가는 비용은 그대로 `moveCost[j]`(`PTH-02`).
  - "A → B는 되고 B → A는 안 된다" = A의 B 쪽 비트는 0, B의 A 쪽 비트는 1.
  - **모든 함수가 따른다:** `findPath` · `findPathToAny`(휴리스틱 그대로 — 간선을 지우기만 하므로 허용 휴리스틱 유지, `PTH-03`), `computeFlowField`(`distance[v]`는 **v에서 목표로 가는** 방향의 최소 비용 — 다익스트라를 목표에서 거꾸로 펼칠 때 `v → u`가 이동 가능한 이웃만 본다. `nextTile[v]`도 `v → u` 이동 가능한 `u` 중에서 고른다), `computeRegions`(`PTH-10`), `computeRegionGraph`(`PTH-11`). 출발 칸은 통행 불가여도 출발 가능하고(`PTH-02`), 그 칸의 `exitBlocked`도 적용한다.
  - TypedArray(`Uint8Array`)와 수 배열이 같은 결과(`PTH-07`). 입력 불변.
  - 출처: 디렉터 메시지 R(방벽에서 안 → 밖 내려가기는 되고 밖 → 위 오르기는 안 됨 — S2에서 사용), `ARCH-09`, `해석(PR-R 1A)`(나가기 금지 비트 — 칸 단위 배열 1개로 간선 방향을 표현 · 비트 순서 = 이웃 순서) · 상태: `1B` 계약·테스트, 2단계 구현
- **`PTH-10` 지역 = 강연결 성분 (`PTH-06` 개정)** — `computeRegions(grid)`의 라벨은 **서로 오갈 수 있는 칸끼리** 같다: `i`와 `j`가 같은 지역 ⟺ `i → j`와 `j → i` 경로가 모두 있다(`PTH-09` 이동 규칙). 라벨 = 각 지역의 **가장 작은 칸 인덱스**(row-major 첫 칸) 순으로 `0, 1, 2, …`, 통과 불가 `-1`. 결과는 새 `Int32Array`.
  - **방향 차단이 없으면 4연결 성분과 같다**(모든 간선이 양방향 — 지금 라벨과 100% 같음, 회귀 테스트).
  - **뜻:** 같은 지역 = "갔다가 돌아올 수 있다". 한쪽 방향 길로만 이어진 두 칸은 다른 지역이다 — 그래서 "같은 지역이면 갈 수 있다"고 보는 월드 판정(`WLD-153` 사용처 목록)이 **거짓으로 갈 수 있다고 하지 않는다**(보수적). 예: 성문 없는 방벽 밖의 수달과 안쪽 일은 다른 지역.
  - 계산은 반복형(재귀 없음) 강연결 성분 알고리즘으로 `O(W × H)`, 결정론(이웃 순서 `PTH-01`, 라벨은 위 정의로 고정되므로 알고리즘 순서와 무관).
  - 출처: 디렉터 메시지 R(후보 (가) 강연결 성분 + 방향 그래프 / (나) 진영 · 출발지별 도달 캐시 중 1A 선택), `해석(PR-R 1A)`(g: **(가) 채택** — 이유: ① 기존 58곳의 "같은 지역" 판정을 코드 그대로 두고 뜻만 "서로 오갈 수 있음"으로 좁힌다 — 한쪽 방향 길이 없는 지금은 결과가 같다 ② (나)는 "갈 수는 있지만 못 돌아오는" 일(방벽 밖에 갇힘)을 막지 못하고 정착민 · 출발지마다 캐시가 늘어난다 ③ 지역 라벨 1장 + 작은 지역 그래프라 결정론 · 세이브 제외 파생 캐시로 다루기 쉽다) · 상태: `1B` 계약·테스트, 2단계 구현
- **`PTH-11` 지역 그래프 · 한쪽 도달** — `computeRegionGraph(grid, regions) → RegionGraph { regionCount, successorStart: Int32Array, successors: Int32Array }`: 지역 `A`의 후속 지역 = `A`의 어떤 칸에서 이동 가능한 이웃 칸이 속한 다른 지역 `B`(자기 자신 제외 · 중복 없음 · 오름차순). `successors[successorStart[A] .. successorStart[A + 1])`(CSR 형식, `successorStart` 길이 `regionCount + 1`). 강연결 성분을 줄인 그래프라 **순환이 없다**.
  - `canReachRegion(graph, from, to) → boolean`: `from = to`(둘 다 `≥ 0`)이면 `true`, 어느 쪽이든 `< 0`이면 `false`, 그 밖에는 후속 지역을 따라 너비 우선(오름차순)으로 찾는다. `true` ⟺ `from` 지역의 칸에서 `to` 지역의 칸으로 (한쪽 방향이라도) 갈 수 있다.
  - 파생 · 저장 안 함 · 호출마다 새 배열 · 입력 불변. 방향 차단이 없으면 간선이 없다(지역 = 연결 성분).
  - 출처: 디렉터 메시지 R(A → B와 B → A가 다름), `해석(PR-R 1A)`(g: 응축 그래프 · CSR · 질의마다 너비 우선 — 지역 수가 작아 캐시 불필요) · 상태: `1B` 계약·테스트, 2단계 구현
- **`PTH-12` 진영별 격자** — 길찾기 도메인은 **진영을 모른다**. 진영마다 `PathGrid`를 **따로 만든다**(같은 함수 · 다른 격자):
  - **정착민 격자** = 월드 이동 그래프 `nav`([`world.md`](world.md) `WLD-73`): `passable` = `MAP-74` 정착민 `open`(= `MAP-30`), `moveCost` = `1 / tileSpeed`, `exitBlocked` = ~~없음(`PR-R` — S2 방벽 내려가기에서 채움)~~ **(`PR-S` S2) `computeColonistExitBlocked`(`MAP-80`) — 방벽 바깥 면 양방향(오르내리기) 금지 · 출입은 성문으로만**(독립 검수 반영 2026-12-15 — ~~옛 문장: "방벽 바깥 면으로 오르기 금지"~~).
  - **적 격자** = [`combat.md`](combat.md) `CMB-46`: `passable` = `MAP-74` 적 `open` 또는 `breakable`, `moveCost` = `open` 칸은 이동 비용, `breakable` 칸은 **돌파 비용**(체력 비례 — 적에게만). 그래서 "성문은 정착민만 지나가고 적은 부숴야 지나간다", "구조물 돌파 비용은 적에게만"이 격자 차이로 나온다.
  - 출처: 디렉터 메시지 R(진영별 통행 · 비용 — 정착민용과 적용 규칙이 다를 수 있음), `ARCH-02`(최소 계약 — 길찾기는 진영 개념 없이 격자만 받음), `해석(PR-R 1A)`(진영별 격자 분리 · 성문 시험은 문 픽스처로 — 성문 구조물은 S2) · 상태: `1B` 계약·테스트, 2단계 구현
- **성능 (`PR-R`):** 측정 1회만 기록한다(최적화 없음 — `OQ-336` 추가 결정 A-6). 강연결 성분 · 지역 그래프는 `dirtyFlags.nav` 때만 다시 만든다(`ARCH-09`).
- **`PR-R` 테스트 (예정, `1B`가 확정):** `pathfinding.test.ts` › `PTH-09` 한쪽 방향 길(A → B 되고 B → A 안 됨 · A* = 다익스트라 오라클 · 흐름장 방향) · `PTH-10` 방향 차단 없으면 기존 라벨과 같음 / 한쪽 방향 길로만 이어진 두 칸은 다른 지역(거짓 "갈 수 있다" 없음) · `PTH-11` 지역 그래프 · `canReachRegion` · `PTH-12` 문 픽스처(정착민 격자는 지나가고 적 격자는 돌파 비용 — 성문 대용) · TypedArray 동치 · 입력 불변.
