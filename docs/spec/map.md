# `MAP` · `PTH` — 맵 생성 · 지형 · 오브젝트 · 건설 · 방 판정 · 4방향 경로탐색 구현 명세

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `MAP` (맵·지형·건설), `PTH` (경로탐색, §11) |
| 상태 | **초안 (1주차, 2026-11-30)** — `[T]` 초기값은 Claude 제안, 디렉터 확정 대기 · 코드 구현 완료(Draft PR 대기) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 1 (맵·지형 레이어·바위 언덕·간헐천·쉘터 해치·폐허), 3-1 (자원), 3-2 (건축·방), 3-6 (0티어 벽·문·바닥·지붕), 6-4 (56×56 층별 배열·4방향 A*), 6-5 (1주차 통과 기준) |
| 코드 | `src/sim/map/` (계약 `types.ts`, 테스트 `map.test.ts` (47개)), `src/sim/pathfinding/` (계약 `types.ts`, 테스트 `pathfinding.test.ts` (23개)), 설정 `src/data/mapConfig.ts`, `src/data/buildConfig.ts`, `src/data/movementConfig.ts` |
| 관련 미결 질문 | 결정 완료: [`OQ-105`](OPEN_QUESTIONS.md#oq-105), [`OQ-106`](OPEN_QUESTIONS.md#oq-106), [`OQ-109`](OPEN_QUESTIONS.md#oq-109), [`OQ-016`](OPEN_QUESTIONS.md#oq-016) |

---

## 1. 범위

- **포함:** 56×56 타일 격자와 좌표, 지형 2종, 자연 오브젝트 7종 레지스트리, 시드 맵 생성(통로 폭 3칸 보장·간헐천 3개·쉘터 해치 1개), 건설 구조물 4종 레지스트리(벽·문·바닥·지붕), 청사진 배치·취소·Undo, 채굴·벌목·폐허 해체·철거 지정, 수확·완공 시 맵 변경, 통과/이동 배율 판정, 방(실내) 판정, 4방향 경로탐색(§11).
- **제외 (다른 도메인 소관):** 누가 언제 일하는가·예약·운반·바닥 아이템·창고 → `WLD` ([`world.md`](world.md)). 온도용 실내의 열 계산 → `TMP`(2주차). 안전 구역(대피령) 실내 정의 → `ORD-4x`(`OQ-016`: 별도 정의 유지). 벽 재질 3종(목재/석재/강철)·내구도·정문 → 후속 주차.
- **경계 입력:** `mapGen` 시드 PRNG 상태(`WLD-01`), 설정 3종.
- **경계 출력:** `MapState`(평면 JSON), 수확 산출물(`ResourceAmounts`), 취소된 청사진의 투입 자원, 방 목록, 통과·속도 배율.

## 2. 적용 아키텍처 패턴

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/map/*`는 `./types`, `../rng`, `../pathfinding/types` 외 import 없음. `src/sim/pathfinding/*`는 `./types` 외 import 없음 |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | 맵은 정착민·아이템·예약을 모른다. 경로탐색은 `PathGrid`(통과 여부·진입 비용)만 받는다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·구조적 공유 | 바뀐 레이어 배열만 새로 복사한다(`MAP-29`). 청사진·지정 변경은 격자 배열을 복사하지 않는다 |
| [`ARCH-05`](../ARCHITECTURE.md) 시드 PRNG | 맵 생성의 모든 난수는 `mapGen` 스트림 1개만 사용(`MAP-04`) |
| [`ARCH-09`](../ARCHITECTURE.md) 4방향 A* · Dirty | 이웃 순서 `상(y-1) → 좌(x-1) → 우(x+1) → 하(y+1)` 고정. 지형·구조물 변경만 `gridDirty`를 켠다 |
| [`ARCH-10`](../ARCHITECTURE.md) Flood Fill | 방 판정(`MAP-40`)·연결 영역(`PTH-06`)은 row-major + 4방향 고정 순서 |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | 모든 레이어는 배열(`null` 허용)·평면 Record. `Map`/`Set`/`undefined`/`Infinity` 금지 |
| [`ARCH-16`](../ARCHITECTURE.md) 좌표계 | 지형·건물·방은 정수 타일 `(0..W-1, 0..H-1)`. 이동 유닛의 연속 좌표는 `WLD` |
| [`ARCH-17`](../ARCHITECTURE.md) 키 전용 | 거부 사유·종류는 식별자 키만 반환(`'naturalObject'` 등) |
| [`ARCH-18`](../ARCHITECTURE.md) 데이터 주도 | 오브젝트 7종·구조물 4종은 `mapConfig.objects`·`buildConfig.structures` 표의 속성만 읽는다. ID별 `if` 분기 금지 |

## 3. 최소 상태 계약

> 정식 정의: `src/sim/map/types.ts`, `src/sim/pathfinding/types.ts`.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `MapState.width` / `height` | 격자 크기 | 타일 | 저장 |
| `MapState.terrain[i]` | 지형 `soil` 일반 토양 / `rockFloor` 암석 바닥 | `i = y * width + x` | 저장 |
| `MapState.objects[i]` | 자연 오브젝트 ID 또는 `null` | — | 저장 |
| `MapState.structures.{building,floor,roof}[i]` | 완공된 구조물 ID 또는 `null` (레이어 3개) | — | 저장 |
| `MapState.blueprints[key]` | 청사진(투입 자원·작업 진척). key = `"<layer>:<i>"` | 자원 개수, 작업량 | 저장 |
| `MapState.designations[key]` | 지정(종류·작업 진척). key = `"<i>"` | 작업량 | 저장 |
| `MapState.ruinParts[key]` | 폐허 타일의 사전 추첨된 부품 수(> 0인 타일만) | 개 | 저장 |
| `MapState.hatchIndex` / `geyserIndices` | 쉘터 해치 1개 / 간헐천 3개 위치 | 타일 인덱스 | 저장 |
| `MapState.lastPlacement` | 마지막 배치 명령으로 놓인 청사진 key (Undo 1단계) | — | 저장 |
| `MapState.gridDirty` | 지형·오브젝트·구조물 변경 후 방·이동 그래프 재계산 필요 | 불리언 | 저장 |
| `MapState.roomIdByTile` / `rooms` | 방 판정 캐시(`MAP-40`). 실외·경계 타일 = `-1` | — | 저장(Dirty 캐시) |
| `PathGrid` | `passable[i]`, `moveCost[i]`(진입 비용 > 0) | — | 파생(월드가 Dirty 시 재생성) |

## 4. 규칙

### 4-1. 격자와 레지스트리

- **`MAP-01` 격자·좌표** — 맵은 `width × height` `[T 56 × 56]` 타일이다. 타일 `(x, y)`의 인덱스는 row-major `i = y × width + x`이고, 타일은 연속 좌표 `[x, x+1) × [y, y+1)`을 덮으며 중심은 `(x + 0.5, y + 0.5)`다. 모든 레이어는 길이 `width × height` 배열이다.
  - 출처: `GDD §1`("56×56 기준으로 시작해 MVP 테스트 중 조정"), `GDD §6-4`, `ARCH-16` · 상태: 구현 (`toIndex`, `toTilePos`, `blueprintKey`)
- **`MAP-02` 지형 2종** — `soil`(일반 토양: 농사·건축 가능), `rockFloor`(암석 바닥: 자연 암반 지대 + 바위 언덕·광맥 채굴 후 노출). 1주차에서 지형은 이동 배율(`MAP-31`) 외 규칙에 쓰이지 않는다.
  - 출처: `GDD §1` · 상태: 구현 (config `src/data/mapConfig.ts`)
- **`MAP-03` 자연 오브젝트 레지스트리** — 7종 `rockHill` 바위 언덕 · `steelVein` 강철 광맥 · `ruin` 구문명 폐허 · `tree` 야생 나무 · `berryBush` 야생 베리 · `geyser` 지열 간헐천 · `shelterHatch` 쉘터 해치. 속성은 `mapConfig.objects.<id>`의 `passable`(통과 가능)과 `harvest`(지정 종류·작업량·산출, 없으면 `null`)뿐이다. 1주차 초기값: 바위·광맥·폐허는 통과 불가, 나머지는 통과 가능. 베리·간헐천·해치는 `harvest: null`(베리 채집은 2주차 `FOOD`).
  - 출처: `GDD §1`, `ARCH-18`, `해석(이 PR)`(통과 여부·베리 채집 시점) · 상태: 구현 (config `src/data/mapConfig.ts`)

### 4-2. 맵 생성 (`generateMap`)

- **`MAP-04` 결정론·생성 순서** — 맵 생성은 `mapGen` 스트림 1개만 소비한다. 같은 시드와 같은 설정이면 결과(맵 + 반환 PRNG 상태)가 100% 같다. 단계 순서는 고정이다: ① 전부 `soil`·오브젝트 없음 → ② 쉘터 해치(`MAP-05`) → ③ 바위 언덕(`MAP-06`) → ④ 강철 광맥(`MAP-07`) → ⑤ 폐허(`MAP-08`) → ⑥ 간헐천(`MAP-10`) → ⑦ 암석 바닥 패치(`MAP-11`) → ⑧ 식생(`MAP-12`) → ⑨ 폐허 부품 사전 추첨(`MAP-08`). 생성 직후 `gridDirty = true`, `lastPlacement = []`, 청사진·지정 없음.
  - 출처: `ARCH-05`, `해석(이 PR)`(단계 순서) · 상태: 구현 (`generateMap`)
- **`MAP-05` 쉘터 해치 1개 + 시작 공터** — 해치는 정확히 1개, 맵 중심 타일 `(⌊W/2⌋, ⌊H/2⌋)`에서 체비셰프 거리 `≤ hatch.centerRadius` `[T 4]` 안의 타일에 놓인다(통과 가능). 해치에서 체비셰프 거리 `≤ hatch.clearRadius` `[T 6]`인 **시작 공터**에는 해치 외 오브젝트가 없다(첫 방 건설 부지 보장). 해치는 내장 초기 창고의 위치다(창고 내용은 `WLD-90`).
  - 출처: `GDD §1`("지하 소형 쉘터 해치(시작 지점)", "초기 내장 창고"), `해석(이 PR)`(중심 반경·공터) · 상태: 구현 (`generateMap`)
- **`MAP-06` 바위 언덕** — 개수 `[R rockHills.count 8~12 · 정수 균등 · mapGen · 생성 시 1회]`, 각 언덕은 가로·세로 `[R 4~7 · 정수 균등 · mapGen]`의 **꽉 찬 직사각형**이다. 언덕 타일의 지형은 `rockFloor`(채굴 후 노출, `GDD §1`). 배치는 `MAP-09` 이격 조건을 만족하는 위치를 최대 `maxPlacementAttempts` `[T 200]`회 추첨하고, 실패하면 그 언덕은 건너뛴다.
  - 출처: `GDD §1`("4×4~7×7 수준의 바위 덩어리"), `해석(이 PR)`(개수 범위·직사각형) · 상태: 구현 (`generateMap`)
- **`MAP-07` 강철 광맥** — 개수 `[R 3~5]`, 크기 `[R 2~3]` 정사각이 아닌 직사각형(가로·세로 각각 추첨), 지형 `rockFloor`, 통과 불가, 채굴 시 강철. 배치 규칙은 `MAP-06`과 같다(`MAP-09` 이격).
  - 출처: `GDD §1`, `§3-1`("노출된 광맥 채굴 → 강철"), `해석(이 PR)`(독립 광맥 덩어리) · 상태: 구현 (`generateMap`)
- **`MAP-08` 구문명 폐허** — 개수 `[R 6~10]`, 크기 `[R 1~2]` 직사각형, 통과 불가, 해체 시 강철. 지형은 바꾸지 않는다. **부품은 생성 단계 ⑨에서 사전 추첨**한다: 폐허 타일마다 row-major 순으로 `nextChance(ruins.partsChance [T 0.3])` 1회, 성공하면 `nextInt(ruins.partsAmount 1~2)` 1회 → `ruinParts["<i>"]`. 해체 시 이 값을 지급한다(세이브·로드로 재추첨 불가 — 꼼수 방지).
  - 출처: `GDD §1`·`§3-1`("광맥 채굴보다 높은 효율로 강철 확보 및 확률적으로 부품 획득"), `해석(이 PR)`(사전 추첨) · 상태: 구현 (`generateMap`)
- **`MAP-09` 통로 최소 폭 3칸 보장** — 통과 불가 자연 오브젝트(`passable: false`)로 이루어진 **지물**(언덕·광맥·폐허 직사각형 1개 = 지물 1개) 사이에 대해:
  1. 서로 다른 지물의 두 타일 간 체비셰프 거리 `≥ minPassageWidth + 1` (`minPassageWidth` `[F 3]`) — 지물 사이에 최소 3칸 빈 통로.
  2. 모든 통과 불가 자연 타일은 맵 가장자리에서 `minPassageWidth`칸 이상 떨어진다: `minPassageWidth ≤ x ≤ W − 1 − minPassageWidth` (y도 동일).
  3. 시작 공터(`MAP-05`)와 겹치지 않는다.
  - 출처: `GDD §1`("자연 바위 사이 통로는 최소 폭 3칸을 보장"), `해석(이 PR)`(폐허·광맥까지 확장, 가장자리 여백) · 상태: 구현 (`generateMap`)
- **`MAP-10` 지열 간헐천 정확히 3개** — `geysers.count` `[F 3]`. 오브젝트가 없는 타일, 시작 공터 밖, 다른 간헐천과 맨해튼 거리 `≥ geysers.minSpacing` `[T 16]`. 무작위 추첨이 `maxPlacementAttempts`회 실패하면 row-major 순 첫 유효 타일로 대체한다(항상 3개). 통과 가능.
  - 출처: `GDD §1`("지열 간헐천 3개 고정 배치 — 후반 전력 시드 억까 방지"), `해석(이 PR)`(간격) · 상태: 구현 (`generateMap`)
- **`MAP-11` 암석 바닥 약 20%** — 목표 개수 `target = round(rockFloor.targetRatio [T 0.20] × W × H)`. 언덕·광맥 아래 `rockFloor`를 센 뒤 부족하면 패치를 키운다: 오브젝트 없는 `soil` 시작 타일을 추첨하고, 4방향 고정 순서 BFS로 오브젝트 없는 `soil` 타일을 `[R rockFloor.patchSize 20~60]`개까지 `rockFloor`로 바꾼다. 전체가 `target`에 도달하면 즉시 멈춘다. 결과 비율은 `|rockFloor 비율 − targetRatio| ≤ rockFloor.tolerance` `[T 0.02]`.
  - 출처: `GDD §1`("맵 전체의 약 20% 비중"), `해석(이 PR)`(패치 방식·허용 오차) · 상태: 구현 (`generateMap`)
- **`MAP-12` 식생** — row-major 순으로 `soil`·오브젝트 없음·시작 공터 밖 타일마다 `nextFloat` 1회: `< vegetation.treeChance` `[T 0.10]`이면 `tree`, `< treeChance + berryChance` `[T 0.01]`이면 `berryBush`. 나무·베리는 `soil` 위에만 있다.
  - 출처: `GDD §1`("토양 위 야생 나무·식물"), `해석(이 PR)`(밀도) · 상태: 구현 (`generateMap`)
- **`MAP-13` 단일 연결** — 생성 직후 통과 가능한 모든 타일은 4방향으로 하나의 연결 영역이다(`MAP-09`의 귀결, 테스트로 검증).
  - 출처: `MAP-09` 귀결 · 상태: 구현 (`generateMap`)

### 4-3. 건설 구조물·청사진·지정

- **`MAP-20` 구조물 레지스트리 4종** — `wall` 벽 · `door` 문 · `floor` 인공 바닥 · `roof` 지붕. `buildConfig.structures.<id>` 속성: `layer`(`building`/`floor`/`roof`), `cost`(자원 개수, `[T]`), `workTicks`(작업 속도 1.0 기준 틱, `[T]`), `skillHurdle`(건설 스킬 최소 레벨, `[T]`), `passable`, `roomBoundary`. 벽·문은 `building` 레이어, 방 경계. 벽만 통과 불가. 지붕은 GDD "지붕 지정"에 따라 재료 없이 작업만 필요하다(`cost: {}`).
  - 출처: `GDD §3-6`(0티어 벽·문·기본 바닥재·지붕 지정), `OQ-106`(2026-11-30, 1주차 4종), `ARCH-18` · 상태: 구현 (config `src/data/buildConfig.ts`)
- **`MAP-21` 청사진 배치** — `placeBlueprints(map, kind, tiles)`는 입력 순서대로 타일마다 판정한다. 거부 사유 판정 순서: `outOfBounds`(격자 밖) → `naturalObject`(오브젝트가 있음: 해치·간헐천·나무 포함) → `layerOccupied`(같은 레이어에 완공 구조물) → `blueprintExists`(같은 레이어에 청사진, 같은 명령 안의 중복 포함). 통과하면 `blueprints["<layer>:<i>"] = { kind, tile: i, delivered: {}, workDone: 0 }`. 1개 이상 놓이면 `lastPlacement` = 이번에 놓인 key(입력 순서)로 **교체**, 0개면 유지. 청사진은 통과·방 판정에 영향이 없다(`gridDirty` 불변).
  - 출처: `GDD §6-5`("2단계 배치·Undo"), `해석(이 PR)`(거부 순서·Undo 단위) · 상태: 구현 (`placeBlueprints`)
- **`MAP-22` 청사진 취소** — `cancelBlueprints(map, tiles)`는 해당 타일의 모든 레이어 청사진을 지우고, 지운 청사진 목록(투입 자원 포함)을 입력 타일 순서대로, 한 타일 안에서는 레이어 순서 `building → floor → roof`로 반환한다. 격자 밖 타일·같은 타일 반복은 무시한다. 투입 자원 환급(바닥 드롭)은 `WLD-71`.
  - 출처: `해석(이 PR)` · 상태: 구현 (`cancelBlueprints`)
- **`MAP-23` Undo 1단계** — `undoLastPlacement(map)`는 `lastPlacement` 중 아직 청사진으로 남은 것만 취소하고(완공·취소된 것은 무시), `lastPlacement = []`로 비운다. 반환 형식은 `MAP-22`와 같다(순서는 `lastPlacement` 순).
  - 출처: `GDD §6-5`("Undo"), `해석(이 PR)` · 상태: 구현 (`undoLastPlacement`)
- **`MAP-24` 지정** — `designate(map, kind, tiles)` 종류 `mine` 채굴 · `chop` 벌목 · `deconstruct` 폐허 해체 · `demolish` 철거. `mine/chop/deconstruct`는 타일 오브젝트의 `harvest.designation`이 그 종류일 때만, `demolish`는 완공 구조물이 1개 이상 있을 때만 유효하다. 거부 순서: `outOfBounds` → `invalidTarget` → `alreadyDesignated`. 유효하면 `designations["<i>"] = { kind, workDone: 0 }`. `cancelDesignations(map, tiles)`는 지정을 지운다.
  - 출처: `GDD §5`("명령: 채굴·벌목·폐허 해체·철거 지정"), `GDD §2-1`(채굴은 건설로 통합) · 상태: 구현 (`designate`, `cancelDesignations`)
- **`MAP-25` 필요 작업량** — 오브젝트 지정 = `objects.<id>.harvest.workTicks`. 철거 = 그 타일 완공 구조물들의 `workTicks` 합 × `demolish.workRatio` `[T 0.5]`. 청사진 = `structures.<id>.workTicks`. 작업량 단위는 "작업 속도 1.0으로 1틱 = 1".
  - 출처: `OQ-105`(작업 속도 1.0 = 5레벨 기준), `해석(이 PR)` · 상태: 구현 (`getDesignationWork`, `getBlueprintWork`, `getMissingCost`, `addDelivery`, `addBlueprintWork`, `addDesignationWork`)
- **`MAP-26` 수확 완료** — `completeHarvest(map, i)`: 오브젝트 지정이면 오브젝트를 지우고(`objects[i] = null`, 지형 불변) 산출 = `harvest.yield` + (폐허면 `ruinParts["<i>"]`만큼 `parts`, 그 항목 삭제). 철거면 그 타일의 완공 구조물을 전부 지우고 산출 = 레이어별 `cost`의 합에 `demolish.refundRatio` `[T 0.5]`를 곱해 자원별 **내림**. 지정은 삭제, `gridDirty = true`.
  - 출처: `GDD §1`·`§3-1`, `해석(이 PR)`(철거 환급·철거 범위) · 상태: 구현 (`completeHarvest`)
- **`MAP-27` 청사진 완공** — `completeBlueprint(map, key)`: `structures[layer][i] = kind`, 청사진 삭제, `gridDirty = true`. 같은 타일 위 정착민·아이템 밀어내기는 `WLD-33`.
  - 출처: `해석(이 PR)` · 상태: 구현 (`completeBlueprint`)
- **`MAP-29` 구조적 공유** — 위 함수들은 입력 `MapState`를 바꾸지 않는다. 내용이 바뀐 레이어 배열만 새로 만들고, 바뀌지 않은 배열·Record는 **같은 참조**를 유지한다(예: 청사진 배치 후 `terrain`·`objects`·`structures.*` 참조 동일, 벽 완공 후 `terrain`·`objects`·`structures.floor` 참조 동일).
  - 출처: `ARCH-03` · 상태: 구현 (`placeBlueprints`, `cancelBlueprints`, `undoLastPlacement`, `designate`, `cancelDesignations`, `completeHarvest`, `completeBlueprint`)

### 4-4. 통과·이동 배율·방 판정

- **`MAP-30` 통과 판정** — 타일 `i`는 오브젝트가 없거나 `passable`이고, `building` 레이어 구조물이 없거나 그 구조물이 `passable`이면 통과 가능하다. 청사진·바닥·지붕은 영향 없다.
  - 출처: `해석(이 PR)` · 상태: 구현 (`isTilePassable`)
- **`MAP-31` 타일 이동 배율** — `tileSpeed(i) = (floor 레이어 구조물 있음 ? movement.structureSpeed[floor] ?? 1 : movement.terrainSpeed[terrain]) × (building 레이어 구조물 있음 ? movement.structureSpeed[building] ?? 1 : 1)`. 초기값: 토양·암석 바닥 `[T 1.0]`, 인공 바닥 `[T 1.1]`, 문 `[T 0.7]`. 경로 진입 비용은 `1 / tileSpeed(i)`(`PTH-02`).
  - 출처: `OQ-109`(2026-11-30, 바닥/문 통과 배율 `movementConfig` 분리), `해석(이 PR)`(바닥 대체·문 곱) · 상태: 구현 (`getTileSpeed`)
- **`MAP-40` 방 판정** — 경계 타일 = `building` 구조물의 `roomBoundary`가 참(벽·문)이거나 통과 불가 오브젝트가 있는 타일. ① 가장자리의 비경계 타일에서 4방향 Flood Fill로 닿는 타일 = 실외(`-1`). ② 남은 비경계 타일을 row-major로 훑어 처음 만나는 타일부터 4방향 Flood Fill → 방 id `0, 1, 2, …`. ③ 경계 타일은 `-1`. `RoomInfo = { id, tileCount, roofedCount, indoor }`, `indoor = roofedCount / tileCount ≥ rooms.indoorRoofRatio` `[F 0.75]`.
  - 출처: `GDD §1`("지붕 덮임 75% 이상 시 실내 판정"), `ARCH-10`, `OQ-016`(안전 구역과 별도 정의) · 상태: 구현 (`computeRooms`)
- **`MAP-41` 재계산 시점** — 방 판정은 `gridDirty`일 때만 월드 2단계에서 다시 계산한다(`WLD-70`). 매 틱 전체 재계산 금지.
  - 출처: `ARCH-09` · 상태: 구현 (`stepWorld` 2단계, `computeRooms`)

### 4-5. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 | 주기 |
|---|---|---|
| `generateMap` | — | 월드 생성 시 1회 |
| `placeBlueprints` · `cancelBlueprints` · `undoLastPlacement` · `designate` · `cancelDesignations` | 1 | Command 시 |
| `computeRooms` | 2 | `gridDirty` 시 |
| `completeHarvest` · `completeBlueprint` | 4 | 작업 진척 완료 시 |

### 4-6. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 한 타일에 거부 사유 여러 개 | `MAP-21`/`MAP-24`의 판정 순서상 첫 사유 1개만 보고 | `MAP-21`, `MAP-24` |
| 한 배치 명령 안에 같은 타일 2번 | 첫 번째 배치, 두 번째 `blueprintExists` | `MAP-21` |
| 같은 타일에 벽·바닥·지붕 청사진 | 레이어가 달라 공존 가능 | `MAP-20` |
| 철거 대상 타일에 구조물 여러 개 | 전부 철거, 환급은 합산 후 내림 | `MAP-26` |

## 5. 수식

```
index(x, y)       = y × width + x
chebyshev(a, b)   = max(|ax − bx|, |ay − by|)          (타일)
manhattan(a, b)   = |ax − bx| + |ay − by|              (타일)
rockFloorTarget   = round(rockFloor.targetRatio × width × height)   (타일 수)
tileSpeed(i)      = MAP-31                             (배율, 무차원)
moveCost(i)       = 1 / tileSpeed(i)                   (PTH 진입 비용)
demolishWork(i)   = Σ structures[s].workTicks × demolish.workRatio
demolishRefund(r) = ⌊ Σ structures[s].cost[r] × demolish.refundRatio ⌋
indoor            = roofedCount / tileCount ≥ rooms.indoorRoofRatio
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | GDD 원문 / 비고 |
|---|---|---|---|---|---|
| 맵 크기 | `[T 56×56 (MVP 테스트 중 조정)]` | 56 × 56 | 타일 | `mapConfig.width/height` | "56×56 타일 기준으로 시작해 MVP 테스트 중 조정" |
| 통로 최소 폭 | `[F]` | 3 | 타일 | `mapConfig.minPassageWidth` | "최소 폭 3칸을 보장" |
| 바위 언덕 크기 | `[F]` | 4~7 | 타일(변) | `mapConfig.rockHills.size` | "4×4~7×7 수준" |
| 바위 언덕 개수 | `[T 8~12]` | 8~12 | 개 | `mapConfig.rockHills.count` | 해석 |
| 광맥 개수 / 크기 | `[T 3~5]` / `[T 2~3]` | | 개 / 타일 | `mapConfig.steelVeins.*` | 해석 |
| 폐허 개수 / 크기 | `[T 6~10]` / `[T 1~2]` | | 개 / 타일 | `mapConfig.ruins.*` | 해석 |
| 폐허 부품 확률 / 수량 | `[T 0.3]` / `[T 1~2]` | | 비율 / 개 | `mapConfig.ruins.partsChance/partsAmount` | "확률적으로 부품 획득" |
| 간헐천 개수 | `[F]` | 3 | 개 | `mapConfig.geysers.count` | "3개 고정 배치" |
| 간헐천 최소 간격 | `[T 16]` | 16 | 타일(맨해튼) | `mapConfig.geysers.minSpacing` | 해석(억까 방지) |
| 해치 중심 반경 / 시작 공터 | `[T 4]` / `[T 6]` | | 타일(체비셰프) | `mapConfig.hatch.*` | 해석 |
| 암석 바닥 비율 / 허용 오차 | `[T 0.20]` / `[T 0.02]` | | 비율 | `mapConfig.rockFloor.targetRatio/tolerance` | "약 20%" |
| 암석 패치 크기 | `[T 20~60]` | | 타일 | `mapConfig.rockFloor.patchSize` | 해석 |
| 나무 / 베리 밀도 | `[T 0.10]` / `[T 0.01]` | | 타일당 확률 | `mapConfig.vegetation.*` | 해석 |
| 배치 시도 횟수 | `[T 200]` | | 회 | `mapConfig.maxPlacementAttempts` | 해석 |
| 바위 / 광맥 / 폐허 / 나무 작업량 | `[T 250 / 300 / 300 / 150]` | | 작업량(틱@1.0) | `mapConfig.objects.<id>.harvest.workTicks` | 해석 |
| 산출 석재 / 강철(광맥) / 강철(폐허) / 목재 | `[T 20 / 20 / 30 / 25]` | | 개 | `mapConfig.objects.<id>.harvest.yield` | 폐허 강철 효율 > 광맥(GDD, config 테스트로 고정) |
| 실내 지붕 비율 | `[F]` | 0.75 | 비율(이상) | `mapConfig.rooms.indoorRoofRatio` | "지붕 덮임 75% 이상 시 실내" |
| 벽 비용 / 작업량 | `[T 석재 5 / 150]` | | 개 / 작업량 | `buildConfig.structures.wall` | `OQ-106` |
| 문 비용 / 작업량 | `[T 목재 10 / 200]` | | | `buildConfig.structures.door` | `OQ-106` |
| 바닥 비용 / 작업량 | `[T 석재 2 / 60]` | | | `buildConfig.structures.floor` | `OQ-106` |
| 지붕 비용 / 작업량 | `[T 없음 / 40]` | | | `buildConfig.structures.roof` | "지붕 지정" |
| 0티어 스킬 허들 | `[T 0]` | 0 | 레벨 | `buildConfig.structures.<id>.skillHurdle` | 0티어 기본 해금 |
| 철거 작업 배율 / 환급 비율 | `[T 0.5]` / `[T 0.5]` | | 비율 | `buildConfig.demolish.*` | 해석 |
| 지형 이동 배율 (토양/암석) | `[T 1.0 / 1.0]` | | 배율 | `movementConfig.terrainSpeed` | `OQ-109` |
| 인공 바닥 / 문 이동 배율 | `[T 1.1]` / `[T 0.7]` | | 배율 | `movementConfig.structureSpeed` | `OQ-109` |

## 7. 난수 사용처 (`ARCH-05`)

| 사용처 | 범위 | 분포 | 스트림 | 추첨 시점 | 근거 |
|---|---|---|---|---|---|
| 해치 위치 | 중심 ± `centerRadius` | 정수 균등(x, y 각 1회) | `mapGen` | 생성 ② 1회 | `MAP-05` |
| 언덕·광맥·폐허 개수 | config 범위 | 정수 균등 | `mapGen` | 종류별 1회 | `MAP-06~08` |
| 지물 크기·위치 | config 범위 / 여백 안 | 정수 균등 | `mapGen` | 시도마다 | `MAP-06~09` |
| 간헐천 위치 | 격자 전체 | 정수 균등 | `mapGen` | 시도마다 | `MAP-10` |
| 암석 패치 시작점·크기 | 격자 / 20~60 | 정수 균등 | `mapGen` | 패치마다 | `MAP-11` |
| 식생 | `[0, 1)` | 실수 균등 | `mapGen` | 후보 타일마다 1회 | `MAP-12` |
| 폐허 부품 | 확률 / 1~2 | 베르누이 / 정수 균등 | `mapGen` | 폐허 타일마다 1회 (생성 시, 해체 시 아님) | `MAP-08` |

- 개별 추첨 횟수·순서는 구현이 정하되, 같은 시드 → 같은 맵(`MAP-04`)과 아래 불변식을 반드시 만족한다.

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 |
|---|---|---|
| 지물 배치가 `maxPlacementAttempts`회 실패 | 그 지물 생략(개수 하한 미달 허용), 간헐천만 row-major 대체로 3개 보장 | `MAP-06`, `MAP-10` |
| 언덕·광맥만으로 암석 목표 초과 | 패치를 만들지 않음(허용 오차 안이어야 함) | `MAP-11` |
| 0개 배치된 배치 명령 | `lastPlacement` 유지 | `MAP-21` |
| Undo 대상 청사진이 이미 완공 | 완공 구조물 유지, 남은 청사진만 취소 | `MAP-23` |
| 같은 타일 재지정 | `alreadyDesignated` 거부 | `MAP-24` |
| 오브젝트 위 청사진(나무 포함) | `naturalObject` 거부 — 먼저 벌목·채굴 | `MAP-21` |

## 9. 수용 테스트 목록

> 테스트 이름 앞에 규칙 ID를 붙인다. 검수관(`REV-02`)이 이 표로 규칙 ID ↔ 테스트를 대조한다.

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `MAP-01` | `map.test.ts` › `MAP-01 grid & coordinates` › `MAP-01 row-major index round trip and blueprint key format` | ✅ 커버 |
| `MAP-02` | — | ❌ 미커버 (사유: 지형 2종은 config 정의, 생성 테스트가 전제로만 사용) |
| `MAP-03` | `map.test.ts` › `config spec values` › `MAP-03/20 registries cover every id with structural rules` | ✅ 커버 |
| `MAP-04` | `map.test.ts` › `MAP-04 deterministic generation` › `MAP-04 same seed -> deeply equal map and rng; different seeds differ` | ✅ 커버 |
| `MAP-04` | `map.test.ts` › `MAP-04 deterministic generation` › `MAP-04 initial bookkeeping and layer sizes` | ✅ 커버 |
| `MAP-04` | `map.test.ts` › `MAP-04 deterministic generation` › `MAP-04 the map is plain JSON` | ✅ 커버 |
| `MAP-05` | `map.test.ts` › `MAP-05~13 generation invariants (10 seeds)` › `MAP-05 exactly one shelter hatch near the centre and an object-free start clearing` | ✅ 커버 |
| `MAP-06` | `map.test.ts` › `MAP-05~13 generation invariants (10 seeds)` › `MAP-06 rock hills are solid 4~7 rectangles on rock floor, count within range` | ✅ 커버 |
| `MAP-07` | `map.test.ts` › `MAP-05~13 generation invariants (10 seeds)` › `MAP-07 steel veins are solid rectangles on rock floor, count within range` | ✅ 커버 |
| `MAP-08` | `map.test.ts` › `MAP-05~13 generation invariants (10 seeds)` › `MAP-08 ruins are rectangles with pre-rolled parts only on ruin tiles` | ✅ 커버 |
| `MAP-09` | `map.test.ts` › `MAP-05~13 generation invariants (10 seeds)` › `MAP-09 passages between impassable natural features are at least 3 tiles wide` | ✅ 커버 |
| `MAP-10` | `map.test.ts` › `MAP-05~13 generation invariants (10 seeds)` › `MAP-10 exactly 3 geysers, spaced apart and outside the start clearing` | ✅ 커버 |
| `MAP-11` | `map.test.ts` › `MAP-05~13 generation invariants (10 seeds)` › `MAP-11 rock floor is about 20% of the map` | ✅ 커버 |
| `MAP-12` | `map.test.ts` › `MAP-05~13 generation invariants (10 seeds)` › `MAP-12 trees and berry bushes grow only on soil outside the start clearing` | ✅ 커버 |
| `MAP-13` | `map.test.ts` › `MAP-05~13 generation invariants (10 seeds)` › `MAP-13 all passable tiles form one 4-connected region` | ✅ 커버 |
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
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26 mining a rock hill removes it, keeps rock floor, yields stone, sets gridDirty` | ✅ 커버 |
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26 ruins pay the pre-rolled parts once (entry removed)` | ✅ 커버 |
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26 chopping a tree yields wood` | ✅ 커버 |
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26 demolish removes every structure and refunds floor(sum cost x refundRatio)` | ✅ 커버 |
| `MAP-26` | `map.test.ts` › `MAP-26 harvest completion` › `MAP-26 no designation -> same map, no yield` | ✅ 커버 |
| `MAP-27` | `map.test.ts` › `MAP-27/29 blueprint completion & structural sharing` › `MAP-27 completion writes the structure, removes the blueprint, sets gridDirty; other arrays shared` | ✅ 커버 |
| `MAP-29` | `map.test.ts` › `MAP-21 blueprint placement` › `MAP-29 placement copies no grid array and keeps gridDirty` | ✅ 커버 |
| `MAP-29` | `map.test.ts` › `MAP-22/23 cancel & undo` › `MAP-23/29 undo with nothing left to cancel keeps the blueprints reference and only clears lastPlacement` | ✅ 커버 |
| `MAP-30` | `map.test.ts` › `MAP-30/31 passability & tile speed` › `MAP-30 objects and building-layer structures decide passability` | ✅ 커버 |
| `MAP-31` | `map.test.ts` › `MAP-30/31 passability & tile speed` › `MAP-31 floor replaces terrain speed, building multiplies, roof ignored` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 a closed wall + door ring makes one room of its interior` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 indoor when roofed ratio >= 0.75 (inclusive)` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 an open gap (no door) means no room` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 room ids follow row-major order of their first tile; natural rock is a boundary` | ✅ 커버 |
| `MAP-40` | `map.test.ts` › `MAP-40 room detection` › `MAP-40 does not mutate the input map` | ✅ 커버 |
| `MAP-41` | — | ❌ 미커버 (사유: 전용 테스트 없음 — `WLD-70` 경유 간접 검증) |
| `PTH-01` | `pathfinding.test.ts` › `PTH-01/03 deterministic 4-direction A*` › `PTH-01 equal-cost detours prefer the upper route (up before down)` | ✅ 커버 |
| `PTH-01` | `pathfinding.test.ts` › `PTH-01/03 deterministic 4-direction A*` › `PTH-01 never moves diagonally and never enters impassable tiles` | ✅ 커버 |
| `PTH-02` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-02 prefers cheaper tiles over the shorter expensive route` | ✅ 커버 |
| `PTH-02` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-02 the start tile is not charged and may be impassable` | ✅ 커버 |
| `PTH-03` | `pathfinding.test.ts` › `PTH-01/03 deterministic 4-direction A*` › `PTH-03 tie-break f -> h -> index on an open grid: (0,0) -> (2,2) goes right first` | ✅ 커버 |
| `PTH-03` | `pathfinding.test.ts` › `PTH-01/03 deterministic 4-direction A*` › `PTH-03 same input twice gives the same path` | ✅ 커버 |
| `PTH-03` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-03 returns an optimal path on random grids (matches Dijkstra)` | ✅ 커버 |
| `PTH-03` | `pathfinding.test.ts` › `PTH-02/03 least-cost paths` › `PTH-03 handles a full 56x56 map corner to corner` | ✅ 커버 |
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
| `PTH-07` | `pathfinding.test.ts` › `PTH-07 purity` › `PTH-07 does not mutate the (frozen) grid` | ✅ 커버 |

**설정·아키텍처 테스트**

| 근거 | 테스트 | 상태 |
|---|---|---|
| `[F]` | `map.test.ts` › `config spec values` › `[F] confirmed values (GDD Block 1)` | ✅ 커버 |
| `[T]` | `map.test.ts` › `config spec values` › `[T] initial values (Claude proposal, 2026-11-30)` | ✅ 커버 |
| `OQ-109` | `map.test.ts` › `config spec values` › `OQ-109 base speed = 2.5 tiles per real second at 1x = 0.25 tiles per tick` | ✅ 커버 |
| `GDD §1` | `map.test.ts` › `config spec values` › `GDD §1: ruins give steel more efficiently than steel veins` | ✅ 커버 |
| `계약` | `map.test.ts` › `map module surface` › `implements the MapApi contract` | ✅ 커버 |
| `계약` | `pathfinding.test.ts` › `pathfinding module surface` › `implements the PathfindingApi contract` | ✅ 커버 |

## 10. 미결 사항

| 항목 | 요약 | 영향 규칙 |
|---|---|---|
| `[T]` 초기값 전체 | 이 PR에서 Claude가 제안한 초기값(개수·밀도·작업량·비용) — 디렉터 확정 또는 2주차 시뮬레이터 튜닝 | `MAP-05~12`, `MAP-20`, `MAP-25`, `MAP-26` |
| 벽 재질 3종 | GDD 0티어 "벽(목재/석재/강철)" — 1주차는 석재 벽 1종 | `MAP-20` |

---

## 11. `PTH` — 4방향 경로탐색 (`src/sim/pathfinding/`)

- **`PTH-01` 이웃 순서** — 모든 탐색은 4방향 `상(y-1) → 좌(x-1) → 우(x+1) → 하(y+1)` 고정 순서로 이웃을 연다. 대각선 이동 없음.
  - 출처: `ARCH-09`, `GDD §6-4` · 상태: 구현 (`findPath`, `findPathToAny`)
- **`PTH-02` 비용** — 타일 `t`로 들어가는 비용은 `grid.moveCost[t]`(> 0). 출발 타일 비용은 세지 않는다. `passable[t] = false`인 타일에는 들어가지 않는다(출발 타일은 통과 불가여도 출발 가능).
  - 출처: `OQ-109`, `MAP-31` · 상태: 구현 (`findPath`, `findPathToAny`)
- **`PTH-03` 최적 A* + 결정론적 동률** — 휴리스틱 `h = (가장 가까운 목표까지 맨해튼 거리) × (통과 가능 타일 중 최소 moveCost)`(허용 휴리스틱 → 최소 비용 경로 보장). 열린 목록에서 꺼내는 순서는 `f` 오름차순 → `h` 오름차순 → 타일 인덱스 오름차순. 이미 발견된 타일의 부모는 `g`가 **엄격히** 작아질 때만 바뀐다.
  - 출처: `ARCH-09`, `해석(이 PR)`(동률 규칙) · 상태: 구현 (`findPath`, `findPathToAny`)
- **`PTH-04` 경로 형식** — 반환 = 출발 타일을 **제외**하고 목표 타일을 **포함**한 타일 인덱스 배열. 출발 = 목표(또는 목표 집합에 포함), 도달 불가, 목표가 통과 불가·격자 밖이면 빈 배열.
  - 출처: 사용자 지시(도달 불가 시 빈 경로), `해석(이 PR)` · 상태: 구현 (`findPath`, `findPathToAny`)
- **`PTH-05` 다중 목표** — `findPathToAny(grid, start, goals)`는 목표 집합 중 비용이 가장 작은 곳까지의 경로(동률은 `PTH-03` 순서로 먼저 꺼낸 목표). 통과 불가·격자 밖 목표는 무시한다.
  - 출처: `해석(이 PR)`(작업 위치 = 대상의 4방향 인접 타일 중 하나, `WLD-41`) · 상태: 구현 (`findPathToAny`)
- **`PTH-06` 연결 영역** — `computeRegions(grid)`: 통과 가능 타일의 4방향 연결 성분에 row-major 첫 타일 순으로 `0, 1, 2, …` 라벨, 통과 불가 `-1`. 월드는 이 라벨로 도달 가능 여부를 O(1)로 판정한다.
  - 출처: `ARCH-09`(Dirty 캐시), `해석(이 PR)` · 상태: 구현 (`computeRegions`)
- **`PTH-07` 순수 함수** — 입력 격자를 바꾸지 않으며 같은 입력 → 같은 출력.
  - 출처: `ARCH-03` · 상태: 구현 (`findPath`, `findPathToAny`, `computeRegions`)
