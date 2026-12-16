# 개편 R3 — 1×1 밭·랙 · 물류안 A · 2진 부패 · 공용 4행 조리 목표 · 잔해 재건설 자동 정리

[SSOT v1.0.1](../pocket_rim_overhaul_lock.md) 대원칙 4·6·8, Q2-1~3, Q9-4(`debris`)와
[DAG v2.1](../pocket_rim_v2_architecture_blueprint.md) §2-2 기교 ④, §3-1, §4-3 `PR-R3` ②③④를 적용한다.
이 문서는 아래 범위에서 종전 도메인 명세([`food.md`](food.md) · [`world.md`](world.md) `WLD-100`~`112`·`166`·`167` ·
[`map.md`](map.md) `MAP-57`·`82` · [`realtime.md`](realtime.md) "R3 전까지 식량 전용 상온 20°C")에 우선한다.
표기: `[F]` = SSOT·DAG 확정값, `[T]` = 해석으로 정한 조정값(config에 둔다 — 값만 고치면 되게, "MVP 변경 용이성").

| 항목 | 내용 |
|---|---|
| 상태 | **구현 완료 (2026-12-16, 디렉터 메시지 AF 2단계)** — `1A` 명세 → `1B` 계약·설정·RED 테스트 → 2단계 구현·UI 최소 틀 |
| 코드(예정) | `src/sim/map/{types/structures.ts,types/config.ts,construction.ts,structureHealth.ts,autoClear.ts}`, `src/sim/food/{types.ts,food.ts}`, `src/sim/power/{grid.ts,balance.ts}`, 신규 `src/sim/world/shelfIndex.ts`, `src/sim/world/{farmFood.ts,supply.ts,actionLifeCook.ts,actionLogistics.ts,jobCandidates.ts,commandOps.ts,commandMap.ts,realtime.ts,save*.ts}`, `src/data/{foodConfig.ts,itemConfig.ts,buildConfig.ts,powerConfig.ts,worldConfig.ts}` |
| 삭제 | 작물 서리(`FOOD-12`·`frost`)·온도 성장(`FOOD-11` 온도 구간), 온도 부패 구간·노출 배율·해치 상온 구간(`FOOD-41`), 운반 중·조리 중 부패(`WLD-112` ③의 두 단계), 식량 °C 입력(`getTileFoodClimate`), 조리 지시 Bill 3모드(`FOOD-32`·`billsByBuildingId`·`nextBillSeq`·지시 명령 5종), 화로 위생·조리 실패(`FOOD-35`·`36`·`cookingFailed` — `colonist` 스트림 조리 추첨 0회), `cropDied` 이벤트 |

---

## MAP-110 1×1 모듈 구조물 5종 (Q2-1 · DAG 기교 ④)

- `StructureKind`에 `riceField` · `sweetPotatoField` · `storageRack` · `freezerRack` · `mushroomRack`을 더한다. 전부
  `building` 레이어 1×1 타일(`BuildingInstance` 아님 — `buildingsById`를 늘리지 않는다), `passable: true`,
  `roomBoundary: false`, 줄 드래그 배치(PR #52, `MAP-21`)를 그대로 쓴다.
- 로직은 구조물 id가 아니라 `StructureSpec`의 새 선택 속성만 읽는다(`ARCH-18`):
  - **`crop?: GrowingCropId`** — 이 칸에서 자라는 작물(벼 밭 `rice` · 고구마 밭 `sweetPotato` · 버섯 랙 `mushroom`).
  - **`fieldSite?: true`** — 밭 배치 규칙(`MAP-111`)과 즉시 배치를 따른다(밭 2종).
  - **`shelf?: { perishableRank: number | null; nonPerishableRank: number | null; cooling: boolean }`** — 물건을 올리는
    선반 칸(`WLD-191`). `null` = 그 부류를 받지 않는다. 냉동 랙 `{ 3, null, true }`, 자재 랙 `{ 1, 2, false }`.
  - **`tilePower?: { demand: number; shedKey: PriorityKey; manualToggle: boolean }`** — 칸당 전력 소비체(`PWR-60`).
    냉동 랙 `{ 4, 'freezerRack', false }`, 버섯 랙 `{ 10, 'mushroomRack', true }`.
  - **`roomFixture?: RoomFixture`** — 기능실 판정(`MAP-100`)에 쓰는 설비 역할. 냉동 랙 `freezerRack`, 자재 랙·버섯 랙 `other`.
- 수치표:

|종류|비용|작업|최대 HP|전도|전력|연구|
|---|---|---|---|---|---|---|
|벼 밭 · 고구마 밭|`{}` [F]|0 [F]|없음 [F] (공격 불가)|아니오 [F]|—|없음|
|자재 보관 랙|목재 10 [T]|60 [T]|80 [T]|아니오 [F]|⚡0 [F]|없음|
|냉동 보관 랙|강철 10 + 부품 1 [T]|120 [T]|80 [T]|예 [F]|⚡4/칸 [F]|`climateControl` [F Q10-3]|
|버섯 배양 랙|목재 10 + 강철 5 [T]|100 [T]|80 [T]|예 [F]|⚡10/칸 [F]|없음|

- **`maxHp` 필수 규칙 개정:** `building` 레이어 구조물은 `maxHp`가 필수였다(`MAP-20`). `fieldSite` 구조물은 예외로
  **`maxHp`가 없어야 한다**(설정 테스트). 랙 3종은 `maxHp`가 있다. 체력이 없는 칸은 피해·파괴·`structureHp` 항목이 없다.

## MAP-111 밭 배치 · 전환 · 철거 (Q2-1 · DAG 불변식 ④ · 힌트 1)

- **즉시 배치:** `fieldSite` 구조물은 청사진을 거치지 않는다. `placeBlueprints`가 받아들인 칸에 그 틱에 바로
  `structures.building[i] = kind`를 쓴다(비용 0 · 작업 0 · 자원 투입 없음). `lastPlacement`에 넣어 Undo(`MAP-23`)로
  지울 수 있다. 깃발은 `building` 레이어 변경과 같다(`MAP-28`).
- **거부(판정 순서는 `MAP-21` 그대로, 새 사유 1종):** 지형이 `soil`이 아니거나, 그 칸에 바닥·지붕(완공 또는 청사진)이
  있으면 **`fieldSiteInvalid`**. 오브젝트가 있으면 `clearForBuild`여도 `naturalObject`(밭은 자동 베기 없음 — 청사진이
  없어서). 그 밖의 사유(`layerOccupied`·`blueprintExists` 등)는 그대로다.
- **반대 방향:** 밭 칸에 바닥·지붕 청사진을 놓으면 `fieldSiteInvalid`로 거부한다.
- **탭 전환 `setFieldCrop { tiles, crop }`:** 각 칸이 `fieldSite` 구조물이고 `crop`을 키우는 `fieldSite` 구조물 종류가
  있으면 구조물 키만 그 종류로 바꾼다(0틱). 그 칸의 `cropsByTile` 작물이 다른 작물이면 **항목을 지운다**(진행도 초기화 →
  빈 밭이 되어 새 작물 파종 작업이 생김), 그 칸을 잡은 파종·수확 작업은 취소한다. 같은 작물이면 아무것도 바꾸지 않는다.
  밭이 아닌 칸은 거부(`notField`), 아는 작물이 아니면 거부(`invalidCrop`). 깃발을 켜지 않는다(통행·방·전도 불변).
- **철거:** 밭 칸의 철거 지정(`MAP-24` `demolish`)은 지정 즉시(작업 없이) 구조물과 그 칸 `cropsByTile`을 지운다. 환급 없음.
- **적 · 돌파 (불변식 ④):** 밭은 `maxHp`가 없어 적 돌파 비용 격자(`CMB-46`)의 `enemyBreakMaxHp = 0`, 통행 `open`,
  구조물 공격·피해 범위(`CMB-47`·`48`)의 대상이 아니고 `structureHp`에 들어가지 않는다. 스토리텔러 기지 자산(`STY-30`)에
  비용 0으로 더해진다.

## MAP-112 잔해 위 재건설 자동 정리 (Q9-4 · DAG 힌트 2)

- `mapConfig.objects.debris`에 `clearForBuild: true`를 준다. 그래서 `MAP-82`가 잔해에도 그대로 적용된다: 잔해 칸의
  청사진은 거부되지 않고, 그 칸에 `autoClear` 해체 지정(`deconstruct`, 작업 `[T 100]`, 산출 `{}`)이 저절로 내려지며,
  잔해가 없어질 때까지 그 청사진의 건설은 시작하지 않는다(`isBlueprintAwaitingClear`). 취소·Undo·지붕 붕괴 회수도 같다.
  (`PR-AC` 해석 "잔해는 대상 아님"을 이 규칙으로 바꾼다.)
- **교전 중 가드:** 습격이 진행 중이면(`isDebrisFrozen` — `world.combat.raid !== null`, 기존 정의) ① 잔해 칸의 해체
  작업(자동 지정 포함)을 만들지 않고(기존), ② **발자국에 잔해가 있는 청사진에는 자원 투입(`deliver`)·건설(`build`) 후보를
  만들지 않으며**, 진행 중이던 그런 투입·건설 작업(그리고 잔해 칸의 해체 작업)은 작업 배정 직전에 **취소되어 예약이
  풀린다**(2단계 해석 — 멈춘 채 예약을 쥐고 있으면 기존 전투 테스트의 "습격 중 예약 보유자 없음" 불변식과 어긋남). 습격이
  끝나면 해체 → 투입 → 건설 순으로 다시 배정되어 자동 복구된다.
- 설정 테스트(`MAP-82`)는 그대로 통과한다(잔해는 통과 가능 · `harvest ≠ null`).

---

## FOOD-50 작물 3종 (Q2-2)

- 작물 = 벼 `rice` · 고구마 `sweetPotato` · 버섯 `mushroom`(`GrowingCropId`에 추가). `CropState = { crop, growth }`
  (`frost` 삭제). 성장은 375틱 `food` 버킷(오프셋 150, `WLD-112`)에서 1게임시간마다 계산한다.
- 시간당 `growth += factor / (growDays × 24)`, 결과를 `[0, 1]`로 자른다(경계 스냅 `FOOD-11` ε 유지). 성숙(`≥ 1`)한 작물도
  `factor < 0`이면 줄어든다(성숙 포함 역행, 0 하한). 작물은 죽지 않는다.

|작물|`growDays`|수확량|재해 계수 `factor`|
|---|---|---|---|
|벼|3.0 [F]|3 [F]|폭염·한파 `−0.5` [F] (그 밖 `1`)|
|고구마|2.0 [F]|2 [F]|폭염·한파 `0` [F] (그 밖 `1`)|
|버섯|4.0 [F]|5 [F]|그 칸 버섯 랙이 전력 공급 중(`PWR-60`)이면 `1`, 정전·차단·수동 OFF면 `−0.5` [F] — 날씨 무관|

- 재해 = 현재 날씨(`climate.weather`)가 `heatwave` 또는 `coldSnap`. 밭 작물은 비·맑음에서 `1`.
- 설정: `crops.<id> = { item, growDays, harvestYield, factorByCondition }` — 재해·정전 계수를 표로 둔다(`ARCH-18`).
- 파종·수확 작업량 `[F 100 / 100]`(모든 작물 같음 — `laborMultiplier`·`baseYield`·`yieldMultiplier` 삭제).
  수확량은 `harvestYield` 그대로(서리 감소 없음).

## FOOD-51 파종 · 수확 작업 (Q2-1 · 옛 `WLD-108` 복원)

- `crop` 속성이 있는 구조물 칸(밭 2종 · 버섯 랙)마다:
  - `cropsByTile`에 항목이 없으면 **파종** 작업(`crop:<tile>` 예약, 작업 100, 일 종류·스킬 `workConfig.growing`).
    완료 시 `cropsByTile[tile] = { crop: spec.crop, growth: 0 }`.
  - `growth ≥ 1`이면 **수확** 작업(작업 100). 완료 시 `harvestYield`개를 그 칸에 바닥 묶음으로 떨어뜨리고(신선도 1.0)
    항목을 지운다 → 다시 빈 칸이 되어 파종된다.
- 버섯 랙 파종은 전력과 무관하다(성장만 전력을 본다). 파종 칸 도착 시 그 칸이 더는 같은 작물의 `crop` 칸이 아니면
  작업을 취소한다.
- 구조물이 사라지면(철거·파괴 → 잔해·전환으로 작물 바뀜) 그 칸 `cropsByTile` 항목을 지운다.
- 이벤트를 새로 만들지 않는다(`cropSown`·`cropHarvested`는 되살리지 않음). `cropDied`는 삭제한다.

## FOOD-52 원재료 · 품목 (Q2-2)

- 품목 `mushroom` 추가: `rawFood`, 유통 `long`. 원재료 4종(`rice`·`sweetPotato`·`wildBerry`·`mushroom`) `maxStack` `[F 25]`.
  조리식 `10`, 보존식 `20`, 자재 `75` 그대로.
- 조리식 `luxuryMeal`(호화식) 추가: `cookedMeal`, 유통 `short`(상온 72h), `maxStack 10`. 일반식은 기존 id `fineMeal`을
  그대로 쓴다(화면 이름 "일반식").
- 야생 베리 채집 `FOOD-20`은 그대로(4개 / 72h).

## FOOD-53 2진 부패 (Q2-2 · DAG 불변식 ①)

- 부패 품목(`spoilageGroup ≠ none`)의 시간당 신선도 감소 = `(1 / shelfLifeHours[group]) × m`,
  **`m = 0`** ⇔ 그 묶음이 놓인 칸의 구조물이 `shelf.cooling`(냉동 랙)이고 `coolingBuffer[tile] > 0`, **그 밖 모든 위치
  `m = 1`**(바닥·밭·자재 랙·보냉이 다 빠진 냉동 랙·해치 창고).
- **운반 중 묶음과 조리 중 집은 재료는 부패하지 않는다**(`WLD-112` ③에서 두 단계를 지운다). 순서: 바닥 묶음(`seq` 순) →
  해치 창고(`ITEM_KIND_IDS` 순). 0 이하 → 소멸 + `foodSpoiled`(그대로).
- 온도·지붕·실외 배율·해치 상온 구간과 `getTileFoodClimate`를 지운다. 화면 °C는 날씨 연출 전용이다(`TMP-52`).
- 계약: `spoilagePerHour(kind, cooled: boolean, config)` — `cooled`는 월드가 계산한다.

## FOOD-54 레시피 4종 (Q2-2)

|레시피|작업|재료|조건|
|---|---|---|---|
|간편식 `simpleMeal`|120 [F]|아무 식재료 1개 [F]|—|
|일반식 `fineMeal`|180 [F]|서로 다른 식재료 2종 [F]|—|
|호화식 `luxuryMeal`|240 [F]|서로 다른 식재료 3종, **버섯 필수** [F]|전용 주방 화로만 [F]|
|보존식 `preservedMeal`|260 [F]|서로 다른 식재료 2종 [F]|—|

- 식재료 = 원재료 4종(베리 포함 — 4종 모든 레시피에 인정 [F]). 제품 1개 [T].
- `RecipeSpec.ingredients`에 `required: readonly FoodItemId[]`(꼭 들어갈 종류, 호화식 `['mushroom']`)를 더한다.
  재료 선택 `chooseIngredients`(`FOOD-33`)는 필수 종류를 먼저 1개씩 고른 뒤 나머지를 기존 정렬(신선도 낮은 순 →
  거리 → 인덱스)로 채운다. 모자라면 `null`.
- `RecipeSpec.requiresKitchen: boolean`(호화식 `true`).

## FOOD-55 전용 주방 (Q2-3 · 대원칙 6)

- 화로의 기준 칸이 속한 방의 역할(`MAP-100` 기능실 캐시)이 `kitchen`이면 그 화로의 조리 작업 속도에
  `× (1 + kitchenSpeedBonus [F 0.3])`를 곱하고, 호화식을 맡길 수 있다. 주방이 아니면 호화식은 후보가 아니다.
- 냉동 랙은 주방 공존 허용 설비(`roomFixture: 'freezerRack'`), 자재 랙·버섯 랙은 `other`라 주방 성립을 깬다.

## FOOD-56 공용 4행 조리 목표 (Q2-2 · DAG 불변식 ③)

- 저장 상태 `world.mealTargets: Record<'luxuryMeal' | 'fineMeal' | 'simpleMeal' | 'preservedMeal', number>`(정수 `0..maxTarget`).
  기본값 `[T]` 호화 0 · 일반 6 · 간편 3 · 보존 0, `maxTarget [T 30]`.
- 명령 `setMealTarget { meal, target }` — 정수 `0..maxTarget`이 아니면 `invalidTarget`, 아는 식사가 아니면 `invalidMeal`.
- **조리 맡기기:** 화로(완공 · 전력 공급 · 고장 아님 · 활성, `WLD-109` 조건 그대로)마다 1명. 레시피를 **호화 → 일반 → 간편 →
  보존** 고정 순서로 보고, **`재고 + 조리 중 < 목표`**이고 재료가 있고(`chooseIngredients ≠ null`) 호화식이면 그 화로가
  주방인 첫 레시피를 맡긴다.
  - 재고 = 해치 창고 + 모든 바닥 묶음(랙 위 포함)의 그 식사 개수.
  - 조리 중 `inProgressCookCount(recipe)` = 현재 그 레시피로 배정된 조리 작업 수(작업 표에서 파생 — 따로 저장하지 않음).
    같은 틱에 앞에서 맡긴 작업도 센다.
- 완료: 재료 소비, 제품 1개를 조리사 칸에 신선도 1.0으로 떨어뜨림, `mealCooked`. 실패 판정·위생·Bill `done` 없음.
- 사기·식사 선택: 호화식은 기존 무드·식사 표에 일반식보다 위 칸으로만 잇는다(무드 기억 `[T +20]` 24h, 영양은 일반식과 같음).
  식량 정책 3단·사기 5단계는 R4.

---

## WLD-190 선반 인덱스 `ShelfIndexCache` (DAG 기교 ④ · 신규 `src/sim/world/shelfIndex.ts`)

- `computeShelfIndex(map, buildConfig): ShelfIndexCache = { freezerTiles: Int32Array; storageTiles: Int32Array }` —
  `shelf.cooling = true` 칸과 `shelf.cooling = false` 칸을 각각 **해치까지 맨해튼 거리 오름차순 → 타일 오름차순**으로.
  순수 함수, 파생(저장 안 함), `building` 레이어가 바뀌는 깃발에서 다시 만든다(불러오기 때도 재생성).
- 작업 할당은 할당 시작 때 `itemIdsByTile` 임시 표를 1번 만들어 선반 칸의 내용을 `O(1)`로 본다.

## WLD-191 물류안 A 순위 · 운반 (Q2-3 · DAG 불변식 ②)

- **순위(필터 UI 0개):**

|위치|부패 식량|비부패 품목|
|---|---|---|
|냉동 랙|3|받지 않음|
|해치 창고|2|1|
|자재 랙|1|2|
|그 밖 모든 칸(바닥·밭·버섯 랙)|0|0|

  해치·바닥 순위는 `worldConfig.storage.rank`에, 랙 순위는 `StructureSpec.shelf`에 둔다. 비부패 = `spoilageGroup = none`
  (자재·보존식·장비). 묶음의 **원래 순위(`srcRank`)** = 놓인 칸의 그 부류 순위(받지 않는 선반 위면 0), 해치 안이면 해치 순위.
- **선반 칸의 수용:** 그 칸에 다른 품목 묶음이 없고, 같은 품목 합이 `maxStack` 미만이고, `slot:<tile>` 예약이 없고, 도달
  가능하면 받는다. 받을 양 = `maxStack − 합`. 해치는 기존 가상 8칸(`WLD-102` `[F 8]`, 오는 중인 양 포함)을 그대로 쓴다.
- **운반 후보:** 예약·공급 주장 없는 바닥 묶음과 해치 창고 품목(가용량 = 창고 − 주장)마다, **`destRank > srcRank`인
  목적지만**(같은 순위·낮은 순위 이동 없음 → 왕복 없음). 목적지 선택 = 순위 높은 쪽 → 같은 품목이 덜 찬 선반 칸 →
  빈 선반 칸, 각각 선반 인덱스 순(해치 가까운 순). 해치는 그 순위에서 한 곳. 양 = `min(가용량, carryCapacity, 받을 양)`.
  선반 칸이면 배정 때 `slot:<tile>`을 잡는다(`WLD-104` 도착 처리 그대로 — 도착 때 무효면 그 자리에 내려놓음).
- **쿨다운(옛 G5 유지):** `srcRank ≥ 1`인 이동(해치 → 랙, 랙 → 해치·랙)은 마지막 그런 배정 뒤 전체 `[F 15]`틱, 같은 품목
  `[F 60]`틱이 지나야 배정한다. 바닥(0)에서의 이동은 제한 없음. 상태 `world.logisticsCooldown = { lastTick: number | null;
  lastTickByKind: Partial<Record<ItemKindId, number>> }` 저장.
- **불변식 ②:** 운반·하역 목적지로 냉동 랙이 비부패 품목에 선택되는 일은 없다. 다른 이유(작업 취소 낙하·수확·조리)로
  비부패 품목이 냉동 랙 칸에 놓이면 그 묶음의 순위는 0이라 다른 곳으로 옮겨진다.
- **공급원(`WLD-100`) 불변:** 건설 투입·식사·조리 재료는 해치 + 모든 바닥 묶음(랙 위 포함)에서 가져온다.

## WLD-192 수리 비용 통합 공급 (Q2-3)

- 설비 수리(`PWR-31`, 비용 `parts 1`)의 할당 가능 여부 = **해치 창고 가용량 + 자재 랙 칸 묶음 가용량(공급 주장 뺀 값)
  ≥ 비용**. 완료 때 해치 창고에서 먼저 빼고, 모자란 만큼 자재 랙 칸 묶음에서 선반 인덱스 순으로 뺀다(수리공은 지금처럼
  해치까지 가지 않는다 — 원격 공제 유지). 바닥(순위 0) 묶음은 쓰지 않는다.

## WLD-193 냉동 보냉 `coolingBuffer` (Q2-1 · 대원칙 3 · DAG 3-1)

- `world.coolingBuffer: TileBufferState` — R2 `thermalBuffer`와 같은 모양(0~1 Float32, 활성 비트셋). 냉동 랙 칸만 값이 있다.
- 25틱 실시간 `power` 단계(오프셋 0) 전력 정산 직후, 냉동 랙 칸마다 `h = ticksPerStep / ticksPerGameHour`로:
  전력 공급 중이면 `+h / fillHours [T 1]`, 아니면 `−h / drainHours [T 5]`(SSOT "4~6h 보냉 유예"의 가운데), `[0, 1]`
  클램프 + 경계 스냅. 냉동 랙이 아닌 칸의 값은 지운다(철거·파괴·잔해).
- 저장: `thermalBuffer`와 같은 희소 Float32 원값 기록. 불러오면 비트셋을 다시 만든다. **저장 뒤 불러와 진행한 월드와
  저장 없이 진행한 월드는 상태·이벤트가 같다**(회귀 테스트).

## WLD-194 식량 시간 버킷 개정 (`WLD-112` 대체)

`food` 버킷(오프셋 150)에서 차례로: ① 작물(타일 순, `FOOD-50`) ② 베리 재성장 정리(그대로) ③ 부패(`FOOD-53`: 바닥 → 해치).
운반 중·조리 중 부패, 작물 사망을 지운다.

## WLD-195 세이브 (schemaVersion 1 유지 · `WLD-161` 내용 검사에 더함)

- 새 필드: `map.disabledTileModules`(평면 객체, 값 `true`만), `world.coolingBuffer`(희소 원값, 0~1 유한 수),
  `world.tileModulePower`(평면 객체, 값 `{ powered: boolean, restartTick: 정수 ≥ 0 }`), `world.mealTargets`(4키 전부, 정수
  `0..maxTarget`), `world.logisticsCooldown`(모양 위와 같음). `cropsByTile` 값 = `{ crop ∈ GrowingCropId, growth ∈ [0,1] }`.
- 삭제 필드: `billsByBuildingId`·`nextBillSeq`·`frost`. 새 필드가 없거나 모양·범위가 틀리면 `invalidSave`(이전 판 이관 없음,
  크래시 없음 — R1·R2와 같은 방식).

---

## PWR-60 칸 단위 소비체 `tileModule` (대원칙 8 · Q2-1 · DAG 3-3)

- `tilePower` 구조물 칸은 `conductsPower: true`로 전력망에 들어가고, 망에 연결되어 있고 수동 OFF가 아니면
  `PowerConsumer { target: { kind: 'tileModule', tile, structureKind }, priority: power.loadShed.priority[shedKey], demand }`로
  R2의 단일 `loadShed` 파이프라인(5 → 0 차단 순)에 들어간다. 냉동 랙 2순위, 버섯 랙 3순위 [F].
- 상태 `world.tileModulePower["<tile>"] = { powered, restartTick }` — `tilePower` 칸마다 마지막 정산 결과(그 밖 칸은 항목
  없음, 항목 없는 `tilePower` 칸 = 공급 안 됨). 차단되면 `restartTick = tick + R2 restartCooldownHours`이고 그 전에는
  다시 켜지지 않는다(R2 건물·조명과 같은 규칙). 구조물이 사라지면 항목을 지운다.
- **수동 ON/OFF:** `setTileModuleEnabled { tiles, enabled }` — `tilePower.manualToggle`인 칸만(아니면 `notToggleable`).
  OFF = `map.disabledTileModules["<tile>"] = true`(소비 0, 버섯 역행). 그 틱에 `dispatchOnly`로 즉시 재평가(`WLD-180`).
- 전투 전력 전환(R5)은 2·3순위를 끄지 않는다(SSOT Q3-2 "상시 유지").

---

## UI 최소 틀 (메시지 AF 결정 4 · `UX_V1.md` §B 갱신 완료)

- 건설 카드에 5종(지금 있는 단색 타일·아이콘·글자 재사용). 밭은 드래그(채운 네모)로 바로 생긴다. 카드를 고르면 카드 줄이
  닫히고 트레이에는 그 도구 하나 + `[설비]`·`[되돌리기]`만 남는다(`UX-16` 폭 예산 유지).
- 밭 칸 탭 → 대상 시트에 `[벼]`·`[고구마]` 전환 버튼. 버섯 랙 칸 탭 → `[켜기]`·`[끄기]`.
- 화로 Bill 화면을 지우고, 관리 허브 생산 탭에 **4행 조리 목표**(행 + ± 버튼, 각 행에 "재고 / 목표").
- 새 그림·스프라이트·연출은 만들지 않는다.

## 불변식 → RED 테스트 (1B에서 고정)

1. **2진 부패** — 같은 품목이 냉동 랙(보냉 > 0) 위면 1시간 뒤 신선도 그대로, 보냉 0인 냉동 랙·자재 랙·바닥·해치면
   `1/shelfLife`만큼 줄고, 운반 중·조리 중 재료는 그대로.
2. **물류안 A** — 비부패 품목의 운반 목적지로 냉동 랙이 나오지 않는다. 모든 운반 배정은 `destRank > srcRank`. 같은 월드를
   여러 틱 돌려도 같은 묶음이 두 위치를 오가지 않는다.
3. **4행 목표** — 호화 → 일반 → 간편 → 보존 순서. `재고 + 조리 중 ≥ 목표`면 새 조리 없음. 화로 2개 · 목표 1이면 1건만.
4. **밭** — `maxHp` 없음 · 비용 `{}` · 작업 0, 돌파 격자 0, 구조물 공격 대상 아님.
5. **힌트 1** — 탭 전환: 다른 작물이면 진행도 초기화(항목 삭제) + 구조물 키만 같은 틱 교체.
6. **힌트 2** — 습격 중 잔해 위 청사진: 해체·투입·건설 후보 0. 습격이 끝나면 해체부터.
7. **보냉 저장** — `coolingBuffer`를 저장했다 불러온 월드 = 저장 없이 진행한 월드(상태·이벤트).

## 해석(R3) — 스펙 밖 세부

- 일반식 id는 `fineMeal`을 유지한다(DAG 스키마의 `normalMeal` 대신 — 무드·욕구·화면 키 변경을 줄임).
- 밭은 청사진 없이 즉시 생긴다. 탭 전환 시 다른 작물이면 진행도 초기화 = 작물 항목 삭제(다시 파종 노동 100).
- 밭 위 나무·덤불·잔해는 자동 베기를 하지 않고 `naturalObject`로 거부한다. 밭 철거는 지정 즉시 끝난다.
- 랙 비용·작업·HP, 보냉 충전 1h·소진 5h, 4행 목표 기본값·최대값은 `[T]`.
- 선반 칸은 품목 1종만 받는다. 목적지는 "같은 품목 덜 찬 칸 → 빈 칸", 각각 해치 가까운 순.
- 자재 랙의 부패 식량은 해치(2)로도 올라간다(`destRank > srcRank` 일반 규칙 그대로 — SSOT 예시 ①②는 그 부분집합).
- 순위는 정적이다(보냉 0인 냉동 랙도 3) — 정전 깜빡임에 따른 왕복을 막는다.
- 수리 비용은 해치 + 자재 랙에서 원격 공제(지금 해치 공제와 같은 방식).
- 교전 중 잔해 가드는 기존 `isDebrisFrozen` 정의(습격 진행 중)를 그대로 쓴다. 대피령만 켜진 평시는 막지 않는다.
- 호화식 무드 `+20`·24h는 SSOT Q4-2 값을 지금 무드 기억에 미리 옮긴 것(5단계 사기 정렬은 R4).
- (2단계) 4행 목표의 "재고"는 해치 + 바닥·랙 더미 + **정착민이 들고 옮기는 더미**까지 센다 — 운반 중이라 재고가 잠깐
  줄어 보여 조리가 한 번 더 잡히는 일을 막는다.
- (2단계) 화로 위생 판정(`getStoveHygiene`·`cooking.dirtyTerrains`)은 조리에서 빠지고 연구대 `RES-21`(불결 = 연구 감속)
  전용으로만 남는다.
- (2단계) 자재 랙·냉동 랙·버섯 랙 1×1 칸도 `roomFixture`가 있으면 기능실 판정의 설비로 센다(`R2` 기능실 판정기 그대로).
- (2단계) 선반에 같은 품목 더미가 이미 있으면 내려놓을 때 그 더미에 합친다(칸당 1종 · `maxStack` 한도).
- (2단계) 밭 철거(`demolish` 지정)는 밭 구조물·작물 항목·지정만 지우고, 같은 칸의 다른 층(바닥·전선)은 그대로 둔다.
- (2단계) 버섯 랙을 탭하면 성장률과 함께 전원 상태(켜짐·꺼짐·꺼 둠)를, 냉동 랙을 탭하면 냉기 %를 보여 준다.
