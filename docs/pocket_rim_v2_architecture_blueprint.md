# 《Pocket Rim》 v2.0 아키텍처 청사진 & PR 분할 로드맵 (`DAG v2.1`)

> **문서 성격:** 전역 수석 아키텍트 설계 산출물 — 클로드 운영세션(`Opus 5.5 xhigh`) 즉시 실행용 청사진 (`docs/` 원문 탑재용)
> **기준 SSOT:** `pocket_rim_overhaul_lock.md` (`v1.0.1 FINAL` · Q1~Q12 전면 잠금)
> **기준선 저장소:** `main (51daef6, PR #55 [R-2])` + **선행 단독 머지 PR #58 `[S2]` (`claude/brave-cori-lfbsuf`) · PR #57 `[Z]` (`claude/busy-gates-lwk2mr`)**
> **아키텍처 기준선:** [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) (`ARCH-01` ~ `ARCH-18`) · [`src/arch.test.ts`](../src/arch.test.ts)
>
> **v2.1 개정 내역 (2026-12-14 밤 — 운영 세션 검토 · 디렉터 결정 반영):**
> 1. **선행 PR 편입:** PR #58 `[S2]`(방벽 3종·성문 3종·`facingByTile`·`classifyFortEdge`·`edgeWait` 1s/1s·`firingPlatform` 삭제·세이브 `v13`) 및 PR #57 `[Z]`(방벽 아틀라스 128장)를 기준선에 반영하고, `PR-R6`를 **"S2 위에 얹기"**로 재정의.
> 2. **기교 ⑤ 치명 결함 교정:** `outsideCitadelMask` 범람 마스크로 방벽 오르내리기를 차단하던 설계를 전면 폐기 → 통행/오르내리기 차단은 100% `[S2]` `facingByTile + classifyFortEdge` 유지, `outsideCitadelMask`는 **2단 대피령 판정**과 **"성문 없음" 경고** 2곳에만 사용.
> 3. **직렬 파이프라인 확정:** `PR-R3~R5`와 `PR-R6` 공용 파일 충돌을 제거하기 위해 병렬 표기를 철회하고 **`PR-R0 → R1 → R2 → R3 → R4 → R5 → R6 → R7 → R8`** 엄격 직렬 실행으로 확정.
> 4. **과도기 소프트락 차단:** `첫 습격 ↔ T1 전투 사물함 완공(+12h 유예, 4~5일차 강제 상한)` 연동 게이트를 `PR-R7`에서 **`PR-R5`로 전진 편입**.
> 5. **방벽 3단계 & 링크 정비:** 1막 방벽·성문 3단계(`나무/석재` 티어 0, `강철`만 `baseDefense` 해금) 일치화 및 문서 내 모든 경로를 `docs/` 기준 저장소 상대 경로로 통일.

---

## 0. 실사 요약 & 핵심 아키텍처 판정 (Ground-First Audit)

저장소(`main 51daef6`)와 선행 머지 대상 PR #58 `[S2]` · PR #57 `[Z]`를 직접 대조한 결과, **5가지 핵심 기반 사실과 2차 함정(2nd-order trap)**을 확정했다.

> [!IMPORTANT]
> **기준선 실사 검증 사실 (Verified Baseline: `main` + `#58 [S2]` + `#57 [Z]`)**
> 1. **PR #55(`[R-2]`) + PR #58(`[S2]`)로 `OQ-336` 방벽·돌파 핵심 커널이 이미 구축되어 있다.**
>    - `[R-2]`: [`src/sim/pathfinding/regionGraph.ts`](../src/sim/pathfinding/regionGraph.ts)·[`flowField.ts`](../src/sim/pathfinding/flowField.ts)(단방향 `exitBlocked` `PTH-09`, Tarjan SCC `PTH-10`, CSR `RegionGraph` `PTH-11`), [`src/sim/map/structureHealth.ts`](../src/sim/map/structureHealth.ts)(희소 `structureHp`, 지붕 지지 붕괴, 팩션 통과 `getTileTraversal`), [`src/sim/combat/breach.ts`](../src/sim/combat/breach.ts)(`enemyBreakMaxHp`).
>    - `[S2]` (단독 PR 독립검수→머지 선행, Q8-1 정렬 반영): [`src/sim/map/fortification.ts`](../src/sim/map/fortification.ts)(`rampartWood/Stone/Steel` · `gateWood/Stone/Steel` `upgradeOf` 사슬 `MAP-75·78`, 칸별 바깥 방향 마스크 `MapState.facingByTile` `MAP-76·77`, 경계 판정 `classifyFortEdge → 'level'|'climb'|'descend'|'blocked'` `MAP-79`, 전 단계 `conductsPower`·`roofSupport`·`enemyPassable:false`), [`src/sim/world/fortWorld.ts`](../src/sim/world/fortWorld.ts) + `MovementState.edgeWait`(`WLD-154·155`, `1초/1초`, 준비 중 사격 중지·방벽 엄폐 유지·명령 시 취소, 파괴 시 무피해 그 자리 땅 유지), **`firingPlatform` 기삭제 완료**, 세이브 `v13`(`saveV13.test.ts`).
>    - `[Z]`: 방벽·성문 아틀라스 128장(4단계 × 몸통 16 · 윗벽 12 · 성문 4) — S2 머지 뒤 소형 연결 PR로 게임 반영.
> 2. **세이브 마이그레이션 부채 실제 규모 (`v1~v13`):** [`src/sim/world/saveMigrations.ts`](../src/sim/world/saveMigrations.ts)(691줄+) + 마이그레이션 테스트 5종(`saveMigrationsLegacy/Recent/V11/V12.test.ts`, `saveV13.test.ts`) + 픽스처 JSON 11종(`v1~v11`) = **2,600+줄**. `PR-R0`에서 일괄 절단한다.
> 3. **구버전 `schemaVersion: 1` 충돌 함정 (Q12):** 1주차 세이브([`week1-v1-save.json`](../src/sim/world/fixtures/week1-v1-save.json))도 `schemaVersion: 1`을 사용했다. v2.0 클린 리셋 시 **`saveFormat: 'pocketRim_v2'` 센티넬 필드**를 루트에 필수 동반시켜 구 v1~v13 JSON 임포트 오인을 원천 차단한다.
> 4. **정적 계층 가드([`src/arch.test.ts`](../src/arch.test.ts)) 핵심 경계:**
>    - `sim/ai` → `needs`, `rng`만 허용 (`world` 금지)
>    - `sim/research` → 자기 내부만 허용 (타 도메인 전면 금지)
>    - `sim/mood` → `needs/health/ai/items`의 `types`만 허용 (`temp`/`combat`/`world` 금지 → Q4 기후노출·전투열기는 평면 입력 DTO로 주입)
>    - `sim/pathfinding` → `./types`만 허용
>    - `sim/combat` → `map/pathfinding/power/health/assist/rng`만 허용 (`sim/assist`는 이미 화이트리스트 등재 완료)
>    - `sim/storyteller` → `map/combat/rng` 타입 + `rng`만 허용 (`power`/`world` 금지 → Q10 중계기·사물함 상태는 평면 불리언 입력으로 주입)
>    - `ARCH-18` → `localStorage`/`indexedDB`는 오직 `src/platform/` 뒤에만 허용 (Q12 `pocketRim_prefs`는 반드시 `src/platform/` 포트 뒤에 격리)

---

## 1. 현행 코드(`src/`) vs `v2.0` 구조 갭 분석 & 대규모 절단(삭제) 맵

### 1-1. 도메인별 구조 갭 요약 (As-Is [`main` + `S2`] vs To-Be [`v2.0`])

| 도메인 | 현행 (`main 51daef6` + 선행 PR #58 `[S2]`, v13) | v2.0 목표 (`Q1~Q12`, `v1` 클린 리셋) | 구조 변동 강도 |
|---|---|---|---|
| **맵·지형 (`sim/map`)** | `160×120` `mountainEast` 동쪽 협곡 + `'legacy'` 레이아웃, `orbitalBeamNode` 3개, `zonesById`, `sandbag`/`lamp`/`table`/`cooler`/`heater`/`vent`. *(방벽 3종·성문 3종·`facingByTile`·`classifyFortEdge`는 `[S2]`에서 착륙, `firingPlatform` 기삭제)* | `120×90` 사방 개활지(`openPlains`), 중앙 해치`(60,45)`, `orbitalBeamNode` 2개(반대편 28~36칸), 구역 전면 삭제, `1×1` 오토타일링 밭/랙 5종 + `hvac` + `medicalBed` + `oldWorldRelay`, `[S2]` 방벽 3종·성문 3종·`facingByTile` 보존 | **전면 재편** |
| **전력 (`sim/power`)** | `375틱`(1시간) 단일 버킷, `⚡`×1 스케일, 축전 효율 `0.80`·누전 `1.5%/h`, `BuildingInstance` 전용 `loadShed`, 비→축전기 합선 | `25틱` 실시간 수지 + 조작 즉시 토폴로지/차단 평가, `×10` 스케일, 축전 효율 `1.0`·누전 `2.0%/h`, 통합 마스터 우선순위 `0~5순위` (`Building` + `RoomLight` + `TileModule` 일반화), 배전반 단일 전투 전력 전환, 비 합선 삭제 | **고강도 개편** |
| **온도·날씨 (`sim/temp`)** | 방별 °C 열수지(`temp/rooms.ts`), 이중벽 단열, `cooler`/`heater`/`vent` 벽매립, `illness.ts` 저체온/열사병 사망, 6h 램프·추세 | `temp/rooms.ts`·`illness.ts` **영구 삭제**. `hvac` 멀티소스 BFS Dirty 캐시 + 타일 `thermalBuffer[tileIdx]`(Active Bitset) + 단일 기후 노출 게이지(사망 삭제), 폭염/한파 비대칭(`4-B`), 연출용 °C만 HUD 분리 | **전면 교체** |
| **식량·물류 (`sim/food`, `world/supply`)** | 재배/적치 구역(`zones.ts`), 4프리셋·12품목 필터, 화로별 Bill 3모드 큐, 2×2 식탁, 흙바닥 20% 실패(`rng.food`), 3단 온도×노출 부패 | 구역·필터·식탁·Bill·조리실패 **영구 삭제**. `1×1` 밭/냉동랙/자재랙/버섯랙, 2진 부패(`coolingBuffer > 0 ? 0× : 1×`), 기지 공용 4행 목표 슬라이더, 전용 주방 `+30%`/호화식, 알잘딱 물류안 A(`O(1)` 랭크), `maxStack 25` | **전면 교체** |
| **건강 (`sim/health`)** | 5부위 독립 HP(`partHp`), 4기능(`capacities`), `bloodLoss`, `burnLoss`, `hitWeight`, 영구 결손, 정착민 영구 사망 | 단일 HP `[-100, 100]` + 출혈 DoT(`≤60/h`) + 아군 전용 중상 6종(최대 1개) + `berserker` 전투 중 통증/중상 무시, 영구 사망 삭제 → **전원 행동불능 시 패배** | **전면 교체** |
| **욕구·사기·AI (`needs`, `mood`, `ai`, `orders`)** | `recreation`·과식 `wellFed`·`nightShift`·24h 일과표, 3단 무드(`375틱`), 11열 0~4 작업표, 매시 스킬 감쇠, 5대 비상령(`emergencyWork`/`powerSaving`/`rationOverride`/`shelter` 수동편집) | `recreation`/과식/일과표/스킬감쇠/구 비상령 3종 **영구 삭제**. 식량 3단(`호화/일반/절식`) + 활동 3단(`요양/평시/무리`) + 일괄 헤더, 사기 5단계 5색 링(`25틱`), `medicalBed` 티어0, 7열 4단(`★○▽✕`) + 작업대 `<50%` 선점 + 의료 5계층 | **고강도 개편** |
| **전투·방벽 (`sim/combat`, `orders/shelter`)** | 2종 소집(`skipGearSwap`), `[S2]` 방벽 3종·성문 3종·`facingByTile`·`classifyFortEdge`·`edgeWait(1s/1s)` 착륙 완료, 구형 `pulses` 2종 | `combatLocker` 3티어 허브 + `powerPanel` **파괴 불가 & 원자적 `[이설]`**, 단일 소집 & 물리 반납 `1.5s`, `[S2]` 위에 얹는 2단 대피령·`"성문 없음"` 경고·`[엄폐]`/`[지혈]`·1막 3종 `🔋` 스펠·전력 방벽 BFS 캐시·자석 조준 | **고강도 확장** |
| **연구·스토리텔러·경제 (`research`, `storyteller`)** | 12노드(`basicCrafting` 포함, `dirty/dark/temp` 개별 페널티), `mtb 10일`/`minRest 6일`/`maxUnits 12`/`leadHours 8`, 합류·상단 미구현 | 12노드 재정렬(`basicCrafting`→`oldWorldRelay`, `baseDefense`=강철 방벽·성문+강화 `barricade`+철조망, 전용 연구실 `+25%`), `oldWorldRelay` 60h 3파 승리, `mtb 4.5일`/`minRest 3일`/`maxUnits 24`/`leadHours 24` 레이더 2단 정보화, 3→8명 합류, 드론 상단 & `SupplyCrate` | **신규·재정렬** |
| **세이브·플랫폼 (`world/save*`, `save`, `platform`)** | `v1~v13` 마이그레이션 체인, `save:*` 단일 키, 환경설정 분리 없음 | 마이그레이션 체인 전면 삭제 → `schemaVersion: 1` (`saveFormat: 'pocketRim_v2'`), `pocketRim_v2_save:*` & `pocketRim_prefs`(`PrefsPort`) 완전 분리 | **클린 리셋** |

---

### 1-2. 대규모 절단(영구 삭제) 맵

다음 파일·모듈·심볼은 **v2.0에서 영구 폐기**되며, `PR-R0`~`PR-R2` 초반 구간에서 완전히 도려내어 후속 PR의 인지/테스트 부채를 제거한다.

| 절단 대상 (파일 / 모듈) | 현재 규모 | 폐기 근거 (SSOT) | 절단 시점 |
|---|---|---|---|
| [`src/sim/world/saveMigrations.ts`](../src/sim/world/saveMigrations.ts) + `saveMigrations*.test.ts`(4종) + `saveV13.test.ts`(`[S2]`) + `fixtures/week*-v*-save.json`(11종) | **2,600+ LOC** + 픽스처 11개 | Q12-1 `v1~v13` 마이그레이션 전면 삭제, `schemaVersion: 1` 클린 리셋 | **`PR-R0`** |
| [`src/sim/map/zones.ts`](../src/sim/map/zones.ts), [`src/sim/map/types/zones.ts`](../src/sim/map/types/zones.ts), [`src/ui/sheets/ZoneSheets.tsx`](../src/ui/sheets/ZoneSheets.tsx), [`src/ui/needsFoodZones.ts`](../src/ui/needsFoodZones.ts) | **892 LOC** | Q2-1 적치/재배 구역·필터·프리셋 전면 폐기 (`zone` 렌즈 포함) | **`PR-R0`** |
| [`src/sim/orders/emergencyWork.ts`](../src/sim/orders/emergencyWork.ts), [`powerSaving.ts`](../src/sim/orders/powerSaving.ts), [`rationOverride.ts`](../src/sim/orders/rationOverride.ts) | **171 LOC** | Q3-1/Q3-2 개별 비상령 3종 폐기 (정착민 3단 토글 + 배전반 레버 대체) | **`PR-R0`** |
| [`src/sim/orders/shelter.ts`](../src/sim/orders/shelter.ts) 내 `manual` 모드·타일 수동 편집 API | 일부 (~90 LOC) | Q9-2 `ORD-46` 수동 편집 영구 삭제 → 2단 자동화 | **`PR-R0`** |
| [`src/sim/temp/illness.ts`](../src/sim/temp/illness.ts), [`src/sim/temp/rooms.ts`](../src/sim/temp/rooms.ts) | **518 LOC** | Q1-2/Q1-3 방별 °C 열수지·이중벽 단열·저체온/열사병 사망 전면 삭제 | **`PR-R2`** |
| [`src/sim/health/health.ts`](../src/sim/health/health.ts) 5부위·기능·결손·사망 + [`src/ui/hud/DeathBanner.tsx`](../src/ui/hud/DeathBanner.tsx) | ~450 LOC (전면 교체) | Q5-1/Q3-3 5부위 독립 HP·4기능·보철·정착민 영구 사망 삭제 | **`PR-R1`** |
| 건물/구조물 레거시 (`cooler`, `heater`, `vent`, `table`, `lamp`, `sandbag`, `basicWorkbench`/`medicineRefinery` 키) + `wallEmbedded`/`getEmbedSides` *(`firingPlatform`은 `[S2]` 기삭제)* | 다수 파일 분산 | Q1-2(`hvac` 통합), Q2-1(식탁 삭제), Q9-3(자동 실내등), Q9-4(`barricade` 단일화 & `combatLocker` 허브화) | **`PR-R0`** (`table`/`lamp`/`sandbag`) & **`PR-R2`** (`cooler`/`heater`/`vent`) |
| `decaySkillsHour`([`skillsWorld.ts`](../src/sim/world/skillsWorld.ts)), `billsByBuildingId`·`rollCookingFailure`·`getStoveHygiene`([`food.ts`](../src/sim/food/food.ts)), `recreation`·`wellFed`([`needs.ts`](../src/sim/needs/needs.ts)), `RngStreamId` 내 `wildlife`/`social`/`food`, `MapLayout.legacy`/`CanyonMeta` | 다수 파일 분산 | Q2-1/Q2-2/Q3-1/Q6-1/Q9-1/Q11-1/Q11-3 영구 폐기 목록 | **`PR-R0`** ~ **`PR-R4`** |

---

### 1-3. 재사용 핵심 코어 맵 (Preserve & Evolve)

| 코어 모듈 | 위치 | v2.0에서의 재사용·진화 역할 |
|---|---|---|
| **결정론 PRNG** | [`src/sim/rng/rng.ts`](../src/sim/rng/rng.ts) | Mulberry32 순수 스트림 100% 유지. 클린 리셋 시 스트림 목록을 `['mapGen', 'combat', 'storyteller', 'colonist']` 4종으로 정돈(`ARCH-05`). |
| **길찾기 v2 + 단방향 그래프** | [`flowField.ts`](../src/sim/pathfinding/flowField.ts), [`regionGraph.ts`](../src/sim/pathfinding/regionGraph.ts), [`pathfinding.ts`](../src/sim/pathfinding/pathfinding.ts) | `exitBlocked` 4비트 마스크와 CSR `RegionGraph`가 `[S2]` 방벽 외곽 통행 차단 및 적 24명 다중목표 플로우필드를 그대로 수용한다. |
| **방벽·성문 코어 (`[S2]`)** | `src/sim/map/fortification.ts`, `src/sim/world/fortWorld.ts` *(PR #58)* | **100% 재사용.** 3단계 방벽·성문(`rampartWood/Stone/Steel`, `gateWood/Stone/Steel`), `MapState.facingByTile`, `classifyFortEdge`, `MovementState.edgeWait`(1s/1s, 사격 중지·엄폐 유지·명령 취소)를 그대로 유지하고 `PR-R6`에서 스펠·2단 대피령·`[엄폐]`/`[지혈]`을 얹는다. |
| **구조물 체력 & 지붕 지지** | [`src/sim/map/structureHealth.ts`](../src/sim/map/structureHealth.ts) | 희소 `structureHp`·`collapseUnsupportedRoofs`·`getTileTraversal` 유지. `invulnerable` 플래그와 `GenRadial` LUT 공유만 얹는다. |
| **전투 돌파 격자 & PRD/FSM** | [`breach.ts`](../src/sim/combat/breach.ts), [`grid.ts`](../src/sim/combat/grid.ts), [`prd.ts`](../src/sim/combat/prd.ts), [`fsm.ts`](../src/sim/combat/fsm.ts) | `enemyBreakMaxHp`·`buildEnemyPathGrid`·`AST-22` PRD 그대로 유지. 단일 HP 피해 및 `[엄폐]`/3종 스펠만 연결. |
| **RLE / 희소 세이브 코덱** | [`src/sim/world/saveCodec.ts`](../src/sim/world/saveCodec.ts) | `encodeRle`/`decodeRle`·`encodeSparseLayer` 100% 유지. `thermalBuffer`/`coolingBuffer`용 희소 양자화 인코더만 추가. |
| **파생 공급 점유 장부** | [`src/sim/world/supply.ts`](../src/sim/world/supply.ts) | `getSupplyClaims`(비저장 파생 청구표) 패턴 유지. 구역 선형 스캔만 제거하고 `O(1)` 랙 타일 랭크 + `SupplyCrate` 출고 소스로 교체. |
| **WebGL2 렌더러 & 라이트맵** | [`glWorld.ts`](../src/render/gl/glWorld.ts), [`lighting.ts`](../src/render/gl/lighting.ts) + `[Z]` 방벽 아틀라스 | 인스턴싱 드로우리스트·주야간 앰비언트·라이트맵 100% 유지. `hourOfDay` import만 `sim/world/calendar`로 변경, 방 자동 실내등·배전반 암전 블룸만 연동. |
| **호스트 루프 & 플랫폼 포트** | [`runtime.ts`](../src/host/runtime.ts), [`ports.ts`](../src/platform/ports.ts) | 8ms `speedGuard`·60fps 보간 루프·`StoragePort`/`AudioPort`/`HapticPort` 100% 유지. `PrefsPort` 1종만 추가. |

---

## 2. 저사양 모바일 60fps · 12×(`< 8ms/frame`)을 위한 림월드/수성 RTS 코딩 기교 매핑

### 2-1. 모바일 프레임 예산 산술 (120×90 = 10,800 타일)

- **실행 예산:** `12×` 배속 = `120 ticks/s` → `60 fps`에서 **프레임당 2틱** (`30 fps` 저사양 기기에서 프레임당 4틱). [`src/data/hostConfig.ts`](../src/data/hostConfig.ts) `speedGuard.frameBudgetMs = 8 ms`를 지키려면:
  - **평시 틱 목표:** `< 0.5 ms/tick` (2틱 합산 `< 1.0 ms`, GC 여유 확보)
  - **25틱/375틱/Dirty 스파이크 틱 상한:** `< 3.5 ms/tick` (2틱 합산 `< 5.0 ms < 8.0 ms`)
- **캐시 친화 메모리 풋프린트 (`120×90` 압축 효과):** 기존 `160×120`(`19,200`타일) 대비 면적 `56.25%` 축소 → `Uint8Array(10800)` = **10.8 KB**, `Int32Array/Float32Array(10800)` = **43.2 KB**, 타일 비트셋 `Uint32Array(338)` = **1.35 KB** (저가형 ARM Cortex-A55 L1 데이터 캐시 32~64 KB 안에 적중).

---

### 2-2. 실제 도입할 핵심 코딩 기교 6선 (구체적 자료구조·인터페이스)

#### 기교 ① 림월드 `Tick / TickRare / TickLong` 3단 주기 + 25틱 분산 스케줄러 & 즉시 평가 분리
- **문제:** 모든 실시간 수치를 매 틱(10Hz) 돌리면 12×에서 불필요한 연산이 120Hz로 폭발하고, `375틱`에 몰아넣으면 2.5초 반응성과 스파이크 예산이 깨진다. 또한 배전반 레버 조작 시 `runPowerStep`을 통째로 호출하면 **연료·축전기 `🔋`가 이중 정산되는 2차 버그**가 생긴다.
- **해법:** `25틱` 실시간 층을 `0..24` 오프셋으로 분산(Stagger)하고, 전력 평가를 **순수 토폴로지/부하차단 디스패치(0-dt, 명령 즉시 호출 가능)**와 **자원 적분(`dt = 25/375 h`, `tick % 25 === 0` 전용)**으로 분리한다.

```ts
// src/sim/world/hourly.ts (v2.0 확장)
export type RealtimeBucketId = 'power' | 'thermal' | 'morale';
export type HourlyBucketId   = 'weather' | 'food' | 'storyteller';

export interface SchedulerConfig {
  readonly ticksPerRealtimeStep: 25;   // 375 / 25 = 15 등분 (1× = 2.5초)
  readonly ticksPerGameHour: 375;
  readonly realtimeOffsets: Readonly<Record<RealtimeBucketId, number>>; // { power: 0, thermal: 5, morale: 10 }
  readonly hourlyOffsets:   Readonly<Record<HourlyBucketId, number>>;   // { weather: 75, food: 150, storyteller: 300 }
}

// 전력 평가 2단계 분리 계약 (src/sim/power/types.ts)
export interface PowerStepMode {
  /** 'integrate' = 25틱 주기(연료·발열·태양광·축전·누전 + 차단); 'dispatchOnly' = 명령 즉시(토폴로지·차단·조명만 0-dt 재평가) */
  readonly kind: 'integrate' | 'dispatchOnly';
}
```

#### 기교 ② `hvac` 멀티소스 BFS 동결 캐시 + Active Bitset(`Uint32Array`) 타일 SoA
- **문제:**
  1. `hvac` 부하차단이 같은 스텝 내에서 잔여 `hvac`의 커버 면적을 재증폭시키는 **순환 차단 버그**(Q1-1).
  2. 연결된 두 실내 방에 `hvac` 2대가 있을 때 단순 동시 BFS가 서로의 프론티어를 막아 60+60=120칸 중 90칸을 못 채우는 **프론티어 트래핑 버그**.
  3. 매 `25틱`마다 `10,800` 타일 전체를 순회해 `thermalBuffer`를 갱신하는 낭비.
- **해법:**
  - **2단계 결정론 분담 알고리즘 (`HvacCoverageCache` — Dirty 시에만 1회 계산·동결):**
    1. `rooms` 중 `indoor === true`인 방들을 **내부 문(`door` 4방에 `outside` 없음 & ≥2개 `indoor` 방 인접)** 간선으로 연결 요소(`hvacZone`)화한다(방 수 `< 50`개 → `< 0.01 ms`).
    2. 각 `hvacZone`에 가동 중인 `hvac` $k$대(오름차순 `buildingId`)와 실내 타일 $T$개가 있을 때, $k$대 앵커를 동시 시드로 flat `Int32Array` 멀티소스 BFS를 돌려 정확히 $C = \min(T, 60k)$칸을 마킹한다(내부 문 타일은 통과하되 $C$ 카운트 제외).
    3. 전력 계산용 대당 커버 수는 균등 분배한다: `q = Math.floor(C / k)`, 앞 `C % k`대에 `q + 1`, 나머지에 `q`. 프론티어 트래핑 `0%`, 100% 결정론.
    4. `25틱` 전력 스텝 중 `loadShed`로 `hvac`가 꺼져도 **같은 스텝에서 BFS를 재실행하지 않고 `dirtyFlags.hvac = true`만 점등**해 다음 틱 Stage 2a에서 재계산한다.
  - **Active Bitset(`Uint32Array(338)`) 순회 + 수동 OFF 꼼수 차단:**
    - `thermalActiveBits`에서 set bit만 `lsb = w & -w; bit = 31 - Math.clz32(lsb)`로 순회(실제 기지 실내 ~300칸만 방문 → `< 0.02 ms`).
    - 수동 `setBuildingEnabled(hvacId, false)` 명령 시: 즉시 `prevMask` vs `nextMask` 차집합(`prev === 1 && next === 0`) 타일의 `thermalBuffer[t] = 0` 소거 + `hvacCooldownUntilTick = tick + cooldownTicks(2~3h)`.

```ts
// src/sim/temp/types.ts (v2.0 Derived Cache — never saved)
export interface HvacCoverageCache {
  readonly coveredMask: Readonly<Uint8Array>;                      // length W*H (1 = 가동 hvac 커버)
  readonly coveredCountByHvacId: Readonly<Record<number, number>>; // buildingId -> 분담 칸 수 (0..60)
  readonly demandByHvacId: Readonly<Record<number, number>>;       // 동결된 정수 전력 소비 (날씨 반영)
}

// src/sim/world/types/state.ts (v2.0 Saved via sparse quantized encoding)
export interface TileBufferState {
  readonly values: Readonly<Float32Array>;      // length W*H, [0, 1] (43.2 KB; 25틱마다 변경 시만 1회 memcpy 5µs)
  readonly activeBits: Readonly<Uint32Array>;   // length ceil(W*H / 32) = 338 (1.35 KB)
}
```

#### 기교 ③ 림월드 `RegionGrid` / `Room` + `FunctionalRoom` & `RoomLight` 통합 Dirty 캐시
- **문제:** 현행 [`src/sim/map/rooms.ts`](../src/sim/map/rooms.ts)는 `new Array<boolean>(n)` 박싱 배열과 타일당 `neighbours()` 배열 할당을 수행한다. 또한 v2.0의 **전용 기능실 4종**(주방·침실·의무실·연구실)과 **방 자동 실내등(`⚡4/25칸`)**을 매 작업/렌더 틱마다 재판정하면 프레임이 출렁인다.
- **해법:**
  - `rooms.ts` 내부를 `Uint8Array(size)` + 고정 `Int32Array(size)` 평탄 BFS 큐(0-allocation)로 교체.
  - `dirtyFlags`를 5축 구조화 플래그(`nav`, `room`, `power`, `hvac`, `safeZone`)로 확장하고, `room` 또는 `hvac` 변경 시 1회 **`FunctionalRoomCache`**와 **`RoomLightCache`**를 파생 생성한다.

```ts
// src/sim/map/types/structures.ts (v2.0)
export type FunctionalRoomRole = 'none' | 'kitchen' | 'bedroom' | 'infirmary' | 'lab';

export interface DerivedRoomMeta {
  readonly roomId: number;
  readonly indoor: boolean;
  readonly tileCount: number;
  readonly hasFullFloor: boolean;
  readonly role: FunctionalRoomRole;      // 전용 기능실 4종 O(1) 조회
  readonly lampCount: number;             // ceil(tileCount / 25)
  readonly lightPowerDraw: number;        // lampCount * 4
  readonly powerNetId: number;            // -1 = 미연결 (방 타일 또는 외벽 전도 연결)
}

export interface DirtyFlags {
  readonly nav: boolean;
  readonly room: boolean;
  readonly power: boolean;
  readonly hvac: boolean;
  readonly safeZone: boolean;
}
```

#### 기교 ④ `1×1` 오토타일링 선반 타일(물류안 A) + `Def`/태그 데이터 구동 통합 (`StructureKind` SoA)
- **핵심 아키텍처 결단 (1×1 모듈 표현식):**
  - Q2의 `1×1` 오토타일링 모듈 5종(`riceField`, `sweetPotatoField`, `storageRack`, `freezerRack`, `mushroomRack`)을 모두 `BuildingInstance`로 넣으면 밭 80칸 + 랙 60칸 = 140개 객체가 `buildingsById`를 오염시켜 모든 `Object.values(buildingsById)` 루프를 느리게 만든다.
  - **1차 권고안 (채택):** 5종 모두 `map.structures.building` 위의 **`StructureKind` (`1×1` 타일 SoA)**로 통일한다.
    - `riceField` / `sweetPotatoField`: `cost: {}`, `workTicks: 0` 즉시 배치, `maxHp: undefined`(`attackable: false`), `conductsPower: false`, 작물 상태는 기존 `cropsByTile[tile]` 재사용.
    - `storageRack`: `⚡0`, `conductsPower: false`, 아이템은 기존 `world.items` 재사용 → `supply.ts`에서 `map.structures.building[tile] === 'storageRack'` **$O(1)$** 판정.
    - `freezerRack` (`⚡4`/칸, ON/OFF 없음, `coolingBuffer`는 `TileBufferState` Active Bitset) & `mushroomRack` (`⚡10`/칸, 수동 ON/OFF는 희소 `map.disabledTileModules`, 성장 상태는 `cropsByTile[tile]`): 둘 다 `conductsPower: true`로 `PowerGrid`가 자동 수집하며, 아래 **일반화 소비체(`PowerConsumerTarget`)** 인터페이스로 `power/balance.ts`에 통합한다. *(Q9-3 자동 실내등도 `BuildingInstance`가 없으므로 어차피 `PowerConsumerTarget` 일반화가 필수다 — 추가 비용 ~20줄로 5종 모듈 전체의 PR #52 화살표 드래그·4비트 오토타일링·희소 세이브·`O(1)` 조회를 단일 문법으로 완결한다.)*
  - **폴백 옵션:** 구현 중 `mushroomRack` 개별 UI 선택 시트 재사용을 우선할 경우, `riceField`/`sweetPotatoField`/`storageRack` 3종은 반드시 `StructureKind`로 유지하되 `freezerRack`/`mushroomRack` 2종(기지당 통상 20~36칸)만 `1×1 BuildingInstance`로 둘 수 있다. 단, 성능·일관성 우위는 5종 `StructureKind` 통일안에 있다.
- **물류안 A 파생 선반 인덱스 (`ShelfIndexCache`):** `nav` 변경 시 `freezerRackTiles`와 `storageRackTiles`를 해치 거리 오름차순 `Int32Array`로 1회 캐싱 → `assignJobs` 시작 시 `itemIdsByTile` 임시 맵을 1회(`O(I)`) 구축해 빈 랙/병합 랙 탐색을 $O(\text{racks})$(`< 0.01 ms`)로 압축한다.

```ts
// src/sim/power/types.ts (v2.0 — Building + RoomLight + TileModule 통합 차단 대상)
export type ShedPriorityTier = 0 | 1 | 2 | 3 | 4 | 5; // 0 = 최후 보호, 5 = 최우선 차단

export type PowerConsumerTarget =
  | { readonly kind: 'building';   readonly buildingId: number; readonly tile: number }
  | { readonly kind: 'tileModule'; readonly tile: number;       readonly structureKind: 'freezerRack' | 'mushroomRack' }
  | { readonly kind: 'roomLight';  readonly roomId: number;     readonly tile: number }; // 방 최소 타일 기준 거리
```

#### 기교 ⑤ 수성 RTS 멀티소스 플로우필드 · `[S2]` 방벽 통행 vs 범람 마스크 책임 분리 · 전력 방벽 스펠 LUT (`v2.1` 교정)
- **핵심 불변식 — 방벽 통행과 성채 폐쇄 판정의 책임 완전 분리:**
  > [!CAUTION]
  > **금지 패턴 (`v2.0` 오류 폐기):** 맵 가장자리 범람(`outsideCitadelMask`)으로 `exitBlocked`를 생성하면, 공성 중 방벽 1칸이 돌파되어 `debris`가 되는 순간 범람이 성 내부 전체로 쏟아져 들어가 안쪽 땅 전체가 `outside = 1`이 되며 성 전체의 `안쪽 땅 ↔ 방벽` 오르내리기가 즉시 마비된다(건설 중인 미폐쇄 방벽도 등반 불가).
  - **① 통행·오르내리기 차단 (`exitBlocked` & `edgeWait`):** 100% **`[S2]`의 칸별 바깥 방향(`MapState.facingByTile` + `classifyFortEdge`)**을 사용한다. 건설 시 확정되며 방벽이 돌파되거나 미완성 상태여도 절대 뒤집히지 않으므로, 돌파된 성채의 남은 방벽에서도 안쪽 땅 ↔ 방벽 오르내리기(`1s / 1s`, 준비 중 사격 중지·엄폐 유지·명령 취소)가 100% 정상 작동한다.
  - **② 성채 폐쇄 범람 마스크 (`outsideCitadelMask: Uint8Array(10800)`):** `dirtyFlags.nav` 또는 `dirtyFlags.safeZone` 시에만 1회(4변 테두리에서 `fortification !== undefined`·`wall`·`door`·자연 암석을 장벽으로 4방향 `Uint8Array` BFS, `~0.12 ms`) 계산하며 **오직 아래 2가지 용도**에만 사용한다:
    1. **Q9-2 대피령 2단 자동화 판정 (`shelter.ts`):** `outsideCitadelMask[hatchIndex] === 0`이면 **1단계(성채 내부 전체 안전 구역)**, 방벽 미완성 또는 돌파로 `outsideCitadelMask[hatchIndex] === 1`이 되는 순간 즉시 **2단계(지붕 닫힌 실내 + 1칸 통로)**로 자동 폴백한다.
    2. **Q8-1 `"성문 없음"` 경고 칩 (`citadelSealedWithoutGate`):** `outsideCitadelMask[hatchIndex] === 0`이면서 외곽(`outsideCitadelMask === 1`)과 4방 인접한 완공 성문(`fortification === 'gate'`)이 0개일 때만 `true`.
- **적 24명 공성 플로우필드 & 1막 3종 스펠 $O(1)$ 투사 캐시:**
  - 기존 `computeFlowField(enemyGrid, goalTiles)`를 4방위 스폰(`north`/`east`/`south`/`west` 섹터)에 적용 → 24명 전원이 `nextTile[tile]` **$O(1)$** 참조.
  - `[S2]`의 방벽 3종·성문 3종은 모두 `conductsPower: true` (`debris` 파괴 시 `false`로 자동 단절).
  - `computePowerGrid` 완료 직후(Dirty 시에만) **전력망 연결 방벽·성문** 전체를 시드로 반경 12칸 멀티소스 BFS 1회 실행 → **`nearestPoweredRampartByTile: Int32Array(10800)`** (`-1` = 사거리 밖, `>= 0` = 가장 가까운 전력 방벽 타일)를 `PowerGrid`에 동봉한다.
    - `전자기 펄스`(반경 12 투사, 아크 방전 발사 지점, 자석 조준 경계 클램핑)가 런타임에 **$O(1)$**로 해결된다.
    - `방벽 펄스`·`긴급 보강`(연결 방벽 `[T 5~10]`칸 구간)은 탭한 전력 방벽에서 동일 `netId` 방벽/성문으로만 4방향 BFS(`maxNodes = segmentLength`, `< 0.005 ms`)로 추출한다.

#### 기교 ⑥ 림월드 `GenRadial` 정적 LUT + 작업 예약 선점 & 원자적 `[이설]` 트랜잭션
- **`GenRadial` 정적 오프셋 LUT (`src/sim/map/radialLut.ts`):**
  - 현행 [`src/sim/map/structureHealth.ts`](../src/sim/map/structureHealth.ts)가 호출마다 `offsets[]` 생성·정렬하던 낭비를 제거하고, 모듈 로드 시 1회 생성하는 반경 `0..15` 정렬 오프셋 테이블(`dx: Int8Array`, `dy: Int8Array`, `countAtRadius: Uint16Array`)을 공유한다.
  - 사용처: 지붕 지지(`r=6`), 전자기 펄스(`r=3`), 자석 조준 스냅(`AST-11`), 아이템 드롭 빈칸 탐색, `combatLocker` 주변 대기 타일 탐색.
- **작업대 상위 우선순위 선점 (`preempt`, Q6-2):**
  - `combatLocker` 제작 슬롯은 예약 키를 `craftSlot:${lockerId}:0`, `craftSlot:${lockerId}:1` 2개로 분리해 동시 2명 제작을 기존 `reservations` 1:1 불변식 안에 그대로 수용한다.
  - 선점 조건: `holderPriority === 'low' (▽)` ∧ `challengerPriority ∈ {'top' (★), 'normal' (○)}` ∧ (`job.kind === 'research'` ∨ `progressRatio < 0.50`). 선점 시 `cancelJob(holder)`가 확보한 재료를 발밑 드롭(증발 `0%`) 후 즉시 예약 이양.
- **`combatLocker` / `powerPanel` 무중단 원자적 `[이설]` (`relocatableOnly`, Q7-1/Q9-4):**
  - `BuildingSpec`에 `invulnerable?: boolean`, `relocatableOnly?: boolean` 데이터 속성 추가(`ARCH-18` 준수).
  - `Blueprint`에 `relocateFromBuildingId?: BuildingId` 추가 → 완공 전까지 기존 건물이 100% 활성 유지(양쪽 자리 동시 점유), 완공 시 **동일 `BuildingId`를 보존한 채** `anchorTile`/`rotation`만 새 위치로 원자적 스왑하고 `buildingIdByTile`과 `dirtyFlags`를 단일 트랜잭션으로 갱신한다(취소 시 무손실, 살아있는 사물함/배전반 0기 전이 원천 불가).

---

### 2-3. 버려야 할 오버엔지니어링 6선 (명시적 금지)

| 제외 기교 | 제외 근거 (Pocket Rim 실제 규모 대조) |
|---|---|
| **풀 ECS (Archetype/Chunk)** | 정착민 `3~8명` + 적 `≤24명` 규모에서 기존 정규화 테이블(`ARCH-02`) 순회는 `< 0.01 ms`. ECS는 `ARCH-13` 평면 JSON 직렬화와 구현자 가독성만 파괴한다. |
| **HPA* / JPS / NavMesh** | `120×90`에서 정착민 A*는 `O(1)` `regionByTile`+`canReachRegion` 사전 거절 덕분에 드물고, 적 24명은 단일 `FlowField`를 공유한다. 동적 방벽 파괴 시 HPA* 클러스터 포털 유지 비용이 실익을 압도한다. |
| **Web Worker 시뮬레이션 분리** | 메인 스레드 `< 1 ms/tick`인 상태에서 60fps 보간용 `prevWorld/currWorld`를 `postMessage`로 직렬화하면 오버헤드가 시뮬레이션보다 커진다. |
| **동적 증분 연결요소 (Euler-Tour Tree 등)** | `10,800`칸 `Uint8Array` BFS는 `~0.15 ms`이며 건설/파괴 틱에만 실행된다. 증분 그래프는 결정론 회귀 버그의 온상이다. |
| **영구 공간 해시 그리드 (유닛/아이템용)** | 전체 유닛 `≤32`명, 바닥 아이템 `~100`개 규모. 불변 `WorldState`마다 해시 버킷을 유지하는 대신 `assignJobs` 1회 임시 `itemIdsByTile` 맵이 더 빠르고 버그가 없다. |
| **타일별 열확산 PDE 솔버** | Q1에서 공식 폐기. 단일 멀티소스 BFS + Active Bitset `thermalBuffer`가 모바일 예산·UX 직관성·방 병합 무결성 3가지를 모두 압도한다. |

---

## 3. v2.0 목표 데이터 모델 & 상태 스키마 (`schemaVersion: 1` 클린 리셋)

### 3-1. `WorldState` v2.0 핵심 스키마 변경 요약

```ts
// ── 저장 영구 상태 (Plain JSON + RLE/Sparse 코덱, ARCH-13) ────────────────────────────
export interface WorldStateV2 {
  readonly seed: number;
  readonly tick: number;
  readonly paused: boolean;
  readonly speed: number;
  readonly rng: Readonly<Record<'mapGen' | 'combat' | 'storyteller' | 'colonist', RngState>>;

  readonly map: {
    readonly width: 120;
    readonly height: 90;
    readonly layout: 'openPlains';                       // mountainEast / legacy / canyon 삭제
    readonly terrain: readonly TerrainId[];              // RLE 저장
    readonly objects: readonly (MapObjectId | null)[];   // RLE 저장 (bedrock 삭제)
    readonly structures: Readonly<Record<StructureLayer, readonly (StructureKind | null)[]>>;
    // StructureKind = wall | door | floor | roof | wire | barricade
    //               | rampartWood | rampartStone | rampartSteel | gateWood | gateStone | gateSteel ([S2] 보존)
    //               | riceField | sweetPotatoField | storageRack | freezerRack | mushroomRack
    readonly facingByTile: Readonly<Record<string, number>>; // [S2] MAP-76 칸별 방벽 바깥 방향 4비트 마스크 (희소 저장)
    readonly buildingsById: Readonly<Record<BuildingId, BuildingInstance>>;
    // BuildingKindId = powerPanel | woodGenerator | solarPanel | windTurbine(2막) | battery
    //                | hvac | electricStove | researchBench | bed | medicalBed
    //                | combatLocker | warningRadar | oldWorldRelay | autoTurret(2막)
    readonly disabledTileModules: Readonly<Record<string, true>>; // mushroomRack 수동 OFF (희소)
    readonly blueprints: Readonly<Record<BlueprintKey, Blueprint>>; // + relocateFromBuildingId?
    readonly designations: Readonly<Record<DesignationKey, Designation>>;
    readonly structureHp: Readonly<Record<DesignationKey, number>>;
    readonly hatchIndex: TileIndex;                      // 중앙 (60, 45)
    readonly orbitalBeamNodeAnchors: readonly TileIndex[]; // 정확히 2개 (28~36칸 반대편)
    readonly dirtyFlags: DirtyFlags;                     // { nav, room, power, hvac, safeZone }
    // 파생 캐시 (비저장): buildingIdByTile, roomIdByTile, rooms, roomMetaById
  };

  // ── 정착민 정규화 테이블 (영구 사망 삭제: LifeState = 'active' | 'incapacitated') ──
  readonly colonistIds: readonly ColonistId[];
  readonly lifeById: Readonly<Record<ColonistId, 'active' | 'incapacitated'>>;
  readonly healthById: Readonly<Record<ColonistId, {
    readonly hp: number;                                 // [-100, 100]; <= 0 다운
    readonly bleedRatePerHour: number;                   // [0, 60]; 0이면 회복 가능
    readonly severeInjury: SevereInjuryId | null;        // leg|arm|rib|vision|concussion|deepBurn (최대 1개)
    readonly malnutrition: number;                       // 0..1 (사망 없음 -> 다운 한계)
    readonly exhaustion: number;                         // 0..1
    readonly climateExposure: number;                    // 0..1 (Q1-3 단일 노출 게이지)
  }>>;
  readonly needsById: Readonly<Record<ColonistId, {
    readonly hunger: number;                             // 0..100 (recreation / wellFed 삭제)
    readonly rest: number;                               // 0..100
    readonly lastMealStartTick: number | null;
  }>>;
  readonly foodPolicyById: Readonly<Record<ColonistId, 'luxury' | 'standard' | 'ration'>>;
  readonly activityPolicyById: Readonly<Record<ColonistId, 'convalesce' | 'normal' | 'overwork'>>;
  readonly workPrioritiesById: Readonly<Record<ColonistId, Readonly<Record<WorkTypeId7, WorkPrioritySymbol>>>>;
  // WorkTypeId7 = doctor | cooking | construction | growing | crafting | hauling | research
  // WorkPrioritySymbol = 'top' | 'normal' | 'low' | 'disabled' (★ / ○ / ▽ / ✕)
  readonly moraleById: Readonly<Record<ColonistId, MoraleState>>; // 0..100, 5밴드, criticalLatch(<20 / >=25)

  // ── 기후·식량·물류·중계기·상단·전투 ──────────────────────────────────────────────────
  readonly climate: {
    readonly weather: WeatherState;                      // clear | rain | heatwave | coldSnap (12h 예고 포함)
    readonly thermalBuffer: TileBufferState;             // W*H Float32Array + Active Bitset (저장 시 희소 0..1000)
    readonly coolingBuffer: TileBufferState;             // freezerRack 보냉 유예 (저장 시 희소 0..1000)
  };
  readonly mealTargets: Readonly<Record<'luxuryMeal' | 'normalMeal' | 'simpleMeal' | 'preservedMeal', number>>;
  readonly cropsByTile: Readonly<Record<string, { readonly crop: 'rice' | 'sweetPotato' | 'mushroom'; readonly growth: number }>>;
  readonly cratesById: Readonly<Record<CrateId, SupplyCrate>>; // 출고 전용 보급/전리품 상자 (비면 자동 소멸)
  readonly combat: WorldCombatStateV2;                   // combatPowerMode, stanceById, rampartShieldUntilByTile, 3종 쿨다운
  readonly shelter: { readonly active: boolean };        // 수동 편집 삭제; 타일 마스크는 derived.safeZone 캐시
  readonly relay: OldWorldRelayState;                    // activated 래치, progressHours(0..60), wavesLaunched, act1Completed
  readonly caravan: CaravanState;                        // 유랑 상단 12h 정박 / 2막 특송 상태
  readonly storyteller: StorytellerState;                // trackB(4.5d/3d), 24h 예고, 4방위, maxUnits 24, 합류(3->8)

  // ── 비저장 파생 캐시 (로드 시 결정론 재생성, ARCH-13) ─────────────────────────────────
  readonly derived: {
    readonly nav: NavCache;                              // [S2] facingByTile 기반 exitBlocked, regionByTile, regionGraph
    readonly powerGrid: PowerGridV2;                     // nets, nearestPoweredRampartByTile, roomLightStates, tileModulePowered
    readonly hvacCoverage: HvacCoverageCache;            // coveredMask, demandByHvacId (동결 캐시)
    readonly shelfIndex: ShelfIndexCache;                // 거리순 freezerRack/storageRack Int32Array
    readonly safeZone: SafeZoneCache;                    // outsideCitadelMask 기반 2단 자동 마스크 + citadelSealedWithoutGate
    readonly combatNav: CombatNavCache | null;           // 습격 중에만 존재
  };
}
```

---

### 3-2. v2.0 고정 틱 파이프라인 순서 (`ARCH-06` 개정)

```mermaid
flowchart TD
    S1["Stage 1: 입력 Command 적용<br/>(배전반 전환 / 설비 ON-OFF 시 0-dt dispatchPower 즉시 1회 + 수동 HVAC OFF thermalBuffer 소거)"]
    S2a["Stage 2a: Dirty 파생 캐시 재계산<br/>(지붕붕괴 -> Room/FunctionalRoom -> Nav[facingByTile] -> SafeZone[outsideCitadelMask] -> PowerGrid/RampartRange -> HvacCoverage -> ShelfIndex)"]
    S2b["Stage 2b: 25틱 실시간 분산 층 (1x = 2.5s)<br/>offset 0: 전력 적분+차단(0~5) & coolingBuffer<br/>offset 5: thermalBuffer(Active Bitset) & 기후노출<br/>offset 10: 사기 수렴(5밴드)"]
    S2c["Stage 2c: 375틱 시간 층 (1h)<br/>offset 75: 날씨/예고 | offset 150: 작물/2진부패 | offset 300: 스토리텔러/중계기3파/합류/상단"]
    S3["Stage 3: AI & 의사결정<br/>(전투 Nav 갱신 -> 적 FSM/플로우필드 -> 아군 전투 이동/환복/배전반 레버 -> 작업 할당·선점·의료 5계층 -> 대피령 강제)"]
    S4["Stage 4: 행동 실행 & 전투<br/>(작업/이동[edgeWait 1s]/이설 완공/반납 -> 사격/스펠/개인연막 가드 -> 출혈 DoT & 회복 -> 욕구 소모)"]
    S5["Stage 5: 상태 판정 & 승패<br/>(행동불능 전이 & 전원 다운 패배 판정 -> 적 사망/전리품 상자 생성/사기 즉시 가감 -> 중계기 100%+전멸 1막 완료)"]
    S6["Stage 6: 틱 말 Dirty 반영 & 이벤트 플러시<br/>(완공/파괴 Dirty 즉시 반영 -> SimEvent 채번 -> tick + 1)"]

    S1 --> S2a --> S2b --> S2c --> S3 --> S4 --> S5 --> S6
```

> [!TIP]
> **순환 차단 방지 불변식:** Stage 2b(`offset 0`)에서 `loadShed`가 `hvac`를 꺼도 **같은 틱의 `hvacCoverage`는 동결 유지**하고 `dirtyFlags.hvac = true`만 켠다. Stage 6(또는 다음 틱 Stage 2a)에서 `hvacCoverage`가 1회 갱신되므로 동일 평가 스텝 내 연쇄 증폭이 원천 차단된다.

---

### 3-3. 통합 마스터 전력 차단(`0~5순위`) & 배전반 전투 전력 전환 흐름

각 `PowerNet`에 대해 `evaluatePowerNet`은 다음 순서를 **단일 진실 함수**로 실행한다:

1. **공급 합산 (`supply`):** `쉘터 배터리(⚡100, 15일)` + `화력 발전기(⚡100 / 과출력 ⚡140, 폭염 시 발열 ×1.5)` + `태양광(피크 ⚡160 × 연속 반사인 곡선 × 날씨배율[비 0.8 / 폭염 1.2 / 한파 0.65~0.7])` + (2막 풍력/궤도).
2. **전투 전력 전환 게이트 (`combatPowerMode === true`, 배전반 물리 레버 ON):**
   - `5순위`(방 자동 실내등): **즉시 강제 소등** (야간 실내 블룸 OFF, `⚡0`).
   - `4순위`(`electricStove`, `researchBench`, `combatLocker` 평시 제작 모드): **즉시 강제 일시정지** (`⚡0`).
   - `0순위`(`combatLocker` T2/T3 환복·장비 전개 모드): **가동 전환** (`⚡20~30` / `⚡40~50`).
   - `1순위`(2막 `autoTurret`): 평시 `⚡0` 대기 → **전투 가동 전환** (`⚡소비`). `oldWorldRelay(⚡100)`·`warningRadar(⚡20)` 상시 유지.
3. **수요 합산 (`demand`) & 축전기 정산 (`integrate` 모드 전용, `dt = 25/375 h`):**
   - `netPower = supply - demand`.
   - `netPower > 0`: 축전기 충전(`efficiency = 1.0`, 자연 방전 `2.0%/h` 차감).
   - `netPower < 0`: 축전기에서 `|netPower| × dt` 방전 시도(평시/전시 전력 부족은 `0🔋`까지 방전 가능; **`supportReserveRatio = 20%`는 오직 `[기지 지원]` 스펠 방전 전용**).
4. **부족분 발생 시 마스터 우선순위 차단 (`5순위 → 4 → 3 → 2 → 1 → 0`):**
   - 동순위 내 타이브레이크: `powerPanel`(없으면 해치)로부터 맨해튼 거리 **내림차순(최원거리 먼저)** → `tile` 인덱스 **내림차순**.
   - **재가동 쿨다운(`restartTick`):** 부하차단된 소비체(자동 실내등·설비·랙)는 `tick + 375`(1h)까지 재점등/재가동 금지(경계선 깜빡임 차단). 수동 OFF `hvac`는 별도 `2~3h` 쿨다운.
   - `0순위` `combatLocker`마저 공급 불가(완전 암전 `0⚡/0🔋`) 시 환복 출격 불가(전력 파산 페널티).

---

### 3-4. 세이브 클린 리셋 & 환경설정 분리 계약 (`Q12-1`, `ARCH-18`)

| 저장소 영역 | 물리 백엔드 (`src/platform/`) | 키 네임스페이스 | 스키마 & 초기화 정책 |
|---|---|---|---|
| **월드 세이브** | `IndexedDbStorageAdapter` (`StoragePort`) | `pocketRim_v2_save:auto-0..2`, `pocketRim_v2_save:manual-0..1` | 루트 `{ saveFormat: 'pocketRim_v2', schemaVersion: 1, world }`. 부팅 시 구 키(`save:*`) 존재 또는 `saveFormat !== 'pocketRim_v2'` 감지 시 크래시 없이 `"대규모 시스템 개편으로 이전 테스트 세이브를 초기화합니다"` 1줄 토스트 노출 후 안전 초기화. |
| **클라이언트 환경설정** | `WebPrefsAdapter` (`PrefsPort`, `localStorage` 격리 — `ARCH-18`) | `pocketRim_prefs` | `{ version: 1, soundEnabled, hapticsEnabled, leftHanded, autoPause: { raid, criticalMorale, ... } }`. 월드 세이브와 완전 분리 — 세이브 초기화/삭제/임포트 시에도 100% 보존. |

---

## 4. 의존성 DAG 기반 단계적 PR 분할 로드맵 (`PR-R0` ~ `PR-R8`)

### 4-1. 전체 PR 실행 순서 (엄격 직렬 파이프라인 — `v2.1` 확정)

> [!IMPORTANT]
> **직렬 실행 확정 (`R5 → R6`):** `buildConfig.ts`·`structures.ts`·`structureHealth.ts`·`power/grid.ts`·`commandCombat.ts`·`combatMoves.ts`·`combatStep.ts`의 공용 파일 충돌을 피하기 위해 **병렬 브랜치 없이 `PR-R0 → R1 → R2 → R3 → R4 → R5 → R6 → R7 → R8` 직렬 순서**로 진행한다. 각 PR 머지 직후 게임이 소프트락 없이 정상 동작·테스트 GREEN 상태를 유지한다.
> **선행 게이트:** PR #58 `[S2]` 단독 독립검수→머지 완료 후 `PR-R0` 분기(PR #57 `[Z]` 연결 PR은 S2 머지 직후 또는 `PR-R0` 전후 소형 비주얼 PR로 별도 반영).
> **독립검수 트랙 지정 (`REV-01`~`REV-08` 필수):** `PR-R0`, `PR-R2`, `PR-R5`, `PR-R6`, `PR-R8`.

```mermaid
flowchart TD
    S2["선행 머지: PR #58 [S2] 방벽·성문·facingByTile·edgeWait(1s/1s) + PR #57 [Z] 아틀라스"]
    R0["PR-R0: 레거시 대절단 · 세이브 v1 리셋 · 120x90 개활지 & 공용 커널"]
    R1["PR-R1: 단일 HP 건강 · 출혈 DoT · 중상 6종 · 행동불능 통일"]
    R2["PR-R2: 전력 x10 · 25틱 수지 · hvac BFS · 자동 실내등 · 기능실 판정기"]
    R3["PR-R3: 1x1 오토타일 밭/랙 · 물류안 A · 2진 부패 · 공용 4행 조리"]
    R4["PR-R4: 사기 5단계 · 정책 3단 토글 · medicalBed · 7열 4단 작업 · 연구 12노드"]
    R5["PR-R5: 2x4 combatLocker 허브 · powerPanel 전투전환 · 원자적 이설 · 첫 습격 게이트"]
    R6["PR-R6: [S2 위 증분] 2단 대피령 · 성문 경고 · 엄폐/지혈 · 1막 3스펠 & 자석조준"]
    R7["PR-R7: oldWorldRelay 3파 · 24h 레이더 · 합류 3~8명 · 드론 상단 & 보급상자"]
    R8["PR-R8: 통합 HUD · 2렌즈 · 단일 경보 · WebGL2 암전 · 35일 BNC & 8ms 프로파일링"]

    S2 --> R0 --> R1 --> R2 --> R3 --> R4 --> R5 --> R6 --> R7 --> R8
```

---

### 4-2. SSOT(Q1~Q12) ↔ PR 완전 추적표

| SSOT 주제 | 담당 PR | 비고 |
|---|---|---|
| **Q1** (온도·`hvac`·날씨·전력 `×10`) | `PR-R0` (`calendar`), `PR-R1` (노출 슬롯), **`PR-R2`** (코어), `PR-R8` (HUD) | `PR-R2`에서 `perAvgSupply 3→0.3` 동시 보정 필수 |
| **Q2** (구역 폐기·1×1 밭/랙·물류안 A·4행 조리) | `PR-R0` (구역/식탁 절단), **`PR-R3`** (코어) | `debris` 재건설 자동 정리(Q9-4)도 `PR-R3` 포함 |
| **Q3** (정책 3단·배전반 전투전환·행동불능) | `PR-R0` (구 비상령 절단), `PR-R1` (행동불능), **`PR-R4`** (정책/급식), **`PR-R5`** (배전반) | `battery`→`woodFiredPower` 이동은 `PR-R4` |
| **Q4** (사기 5단계 5색 링·`medicalBed`) | **`PR-R4`** (코어), `PR-R8` (로스터 5색 링) | `sim/mood` `ARCH-01` 경계 엄수 |
| **Q5** (단일 HP·출혈·중상 6종·`[엄폐]`/`[지혈]`) | **`PR-R1`** (건강 코어), **`PR-R6`** (`[엄폐]`/`[지혈]`) | `[엄폐]`는 방벽 타일 전용이라 `PR-R6` 배치 |
| **Q6** (7대 스킬·XP `0.65~0.70×`·7열 4단·선점·의료 5계층) | `PR-R0` (감쇠 절단), **`PR-R4`** (코어) | `workedSkillsById`는 사기 재능 판정용 경량 유지 |
| **Q7** (`combatLocker` T1~T3·단일 소집·반납·`[이설]`·첫 습격 연동) | **`PR-R5`** (코어 + 첫 습격↔T1 사물함 게이트) | `PR-R5` 과도기 소프트락 차단 완료(`v2.1`) |
| **Q8** (`OQ-336` 방벽 3단계·성문·1막 3종 `🔋` 스펠) | `PR #58 [S2]` (방벽 3종·`facingByTile`·`edgeWait 1s/1s`), **`PR-R6`** (스펠 3종·성문 경고·전력 방벽 캐시) | `PR-R2`에서 구 펄스 비용 임시 `×10` 스케일링 |
| **Q9** (`120×90`·2단 대피령·자동 실내등·중복 정리) | `PR-R0` (맵·레거시 정리), `PR-R2` (자동 실내등), `PR-R3` (`debris`), `PR-R5` (허브화), `PR-R6` (2단 대피령) | `firingPlatform`은 `[S2]` 기삭제 |
| **Q10** (`oldWorldRelay` 3파·습격 24h/레이더·연구 12노드) | `PR-R4` (연구 12노드·`baseDefense` 강철 방벽/성문), `PR-R5` (첫 습격 게이트), **`PR-R7`** (중계기·24h/레이더·주기) | 1막 완료 = `100%` + 잔존 적 전멸 |
| **Q11** (합류 3→8명·직물·드론 상단·보급 상자) | `PR-R0` (사냥/야생동물 스트림 절단), **`PR-R7`** (코어) | 초기+폐허 직물 40~50개는 `PR-R0`/`PR-R7` 보증 |
| **Q12** (세이브 `v1` 리셋·키 분리·`AST-07` 삭제·자석 스냅) | **`PR-R0`** (세이브/프리퍼런스), **`PR-R6`** (자석 스냅·`AST-06` 엄폐 가드) | `saveFormat: 'pocketRim_v2'` 센티넬 필수 |

---

### 4-3. 단계별 PR 상세 명세 (`PR-R0` ~ `PR-R8`)

#### `PR-R0` — 레거시 대절단 · 세이브 `v1` 클린 리셋 · `120×90` 개활지 & 공용 커널 `[🛡️ 독립검수]`
- **① 목적 및 선행 PR:** 선행 `PR #58 [S2]` 머지. 이후 모든 PR이 레거시 마이그레이션(`v1~v13`)·구역·협곡 맵·폐기 건물/명령 부채 없이 순수 v2.0 스키마 위에서 빠르게 달리도록 기반을 절단·초기화한다.
- **② 핵심 디렉토리·파일 범위:**
  - **삭제:** `src/sim/world/saveMigrations.ts`, `src/sim/world/saveMigrations*.test.ts`(4종), `src/sim/world/saveV13.test.ts`, `src/sim/world/fixtures/week*-v*-save.json`(11종), `src/sim/map/zones.ts`, `src/sim/map/types/zones.ts`, `src/ui/sheets/ZoneSheets.tsx`, `src/ui/needsFoodZones.ts`, `src/sim/orders/{emergencyWork,powerSaving,rationOverride}.ts`.
  - **신규:** `src/sim/map/radialLut.ts`(`GenRadial` LUT), `src/platform/webPrefs.ts` & `PrefsPort`(`pocketRim_prefs` 격리).
  - **수정:** `src/sim/world/save.ts`, `src/sim/world/saveCodec.ts`, `src/sim/world/types/save.ts` (`CURRENT_SCHEMA_VERSION = 1`, `saveFormat: 'pocketRim_v2'`, `[S2]` `facingByTile` 직렬화 보존), `src/save/saveSlots.ts` (`pocketRim_v2_save:` 프리픽스 + 구 `save:*` 감지·초기화 안내), `src/sim/map/generate.ts` & `src/data/mapConfig.ts` (`120×90 openPlains`, 중앙 해치`(60,45)`, `orbitalBeamNode` 2개 28~36칸, 초기+폐허 직물 40~50 확보), `src/data/buildConfig.ts` (`table`/`lamp`/`sandbag` 제거 — `firingPlatform`은 `[S2]` 기삭제, `[S2]` 방벽 3종·성문 3종 보존), `src/sim/orders/shelter.ts` (`manual` 모드 삭제), `src/sim/rng/types.ts` (4스트림 정돈), `src/sim/world/calendar.ts` & `src/render/gl/lighting.ts` (`hourOfDay` 이관), `src/sim/world/hourly.ts` (`25틱` 스케줄러 인터페이스), `src/sim/world/skillsWorld.ts` (`decaySkillsHour` 제거).
- **③ 잠그는 아키텍처 불변식 (Invariants):**
  1. `CURRENT_SCHEMA_VERSION === 1` ∧ `saveFormat === 'pocketRim_v2'`; 구 `v1~v13` JSON 및 `save:*` 슬롯 로드 시 예외 크래시 대신 명시적 `LegacySaveReset` 시그널을 반환한다.
  2. `pocketRim_prefs`는 `src/platform/` 뒤에만 존재하며(`ARCH-18` `arch.test.ts` 통과), 세이브 초기화 후에도 값이 100% 보존된다.
  3. `generateMap`은 모든 시드에서 `120×90`, 사방 개방 외곽, 중앙 `(60,45)` 해치, 정확히 2개의 반대편 `orbitalBeamNode`를 결정론적으로 생성한다.
  4. `src/sim/**` 내 `zonesById`, `Zone`, `CanyonMeta`, `emergencyWork`, `powerSaving`, `rationOverride` 심볼 0건. `[S2]`의 `fortification.ts`·`fortWorld.ts`·`facingByTile`·`edgeWait` 테스트는 100% GREEN 유지.
- **④ `Opus 5.5 xhigh` 하류 검증 힌트:**
  - `zones` 절단 직후 `PR-R3` 전까지 `supply.ts`는 해치(`{ kind: 'storage' }`) 단일 목적지로 폴백하고 `farmFood.ts`는 베리 채집만 활성 유지해 컴파일·테스트 GREEN을 유지할 것.
  - `render/visuals/`와 `render/gl/atlas/manifest60.ts`, `ui/tools.ts`, `ui/i18n/ko/*`, `data/viewConfig.ts`에 `table`/`lamp`/`sandbag`/`zone` 렌즈 참조가 남아 있으므로 타입체크로 일괄 청소할 것.
  - `world/combatWorld.ts`의 `listRaidSpawnTiles`에서 `map.canyon` 의존성을 4방위 외곽 통과 타일로 즉시 전환할 것.

---

#### `PR-R1` — 단일 HP 건강 모델 · 출혈 DoT · 중상 6종 · 행동불능 통일
- **① 목적 및 선행 PR:** 선행 `PR-R0`. 5부위 건강 부채와 정착민 영구 사망 로직을 조기 완전 절단하여 이후 전투·사기·기후 노출·의료 시스템이 단일 HP 스키마 위에서만 작성되게 한다.
- **② 핵심 디렉토리·파일 범위:**
  - **수정:** `src/sim/health/{types.ts,health.ts,recovery.ts}`, `src/data/healthConfig.ts`, `src/sim/combat/{damage.ts,shot.ts,types.ts}`, `src/sim/world/{step.ts,medicine.ts,combatStep.ts,needsWorld.ts,types/entities.ts,types/events.ts,types/commands.ts}`, `src/ui/hud/DeathBanner.tsx` (전원 행동불능 패배 배너로 교체).
- **③ 잠그는 아키텍처 불변식 (Invariants):**
  1. 정착민 `LifeState`는 `'active' | 'incapacitated'` 2종뿐이며 어떤 피해·출혈·아사·기후노출로도 정착민이 `'dead'`가 되지 않는다(`HP` 하한 `-100`). 적군은 `HP ≤ 0` 시 즉시 사멸(음수 HP·중상 없음).
  2. `bleedRatePerHour > 0`인 동안 자연 HP 회복량은 정확히 `0`이며, 열/화염 피해는 `bleedRatePerHour`를 증가시키지 않는다.
  3. 아군 중상 태그는 최대 1개(이미 보유 시 교체·중복 부여 금지), 직접 피격(`applyDamage`)으로 `HP ≤ 30%` 최초 돌파 또는 `HP ≤ 0` 다운 시에만 부여(출혈 DoT 미발동).
  4. `active` 정착민 `0명` 시 즉시 `colonyDefeated` 이벤트가 발행되며, 적은 `incapacitated` 정착민을 표적 후보에서 제외한다.
- **④ `Opus 5.5 xhigh` 하류 검증 힌트:**
  - `debugDamageColonist` 커맨드 및 `DeveloperPanel.tsx`의 `part: BodyPartId` 인자를 단일 피해량 + `damageKind: 'physical' | 'thermal'`로 변경할 것.
  - `sim/combat/damage.ts`에서 기존 부위별 `computeArmorByPart` 및 `hitWeight` 추첨을 제거하되, 중상 추첨 시 방탄복/헬멧 슬롯 방어도를 참조하는 `25 / (25 + slotArmor)` 경감 경로만 유지할 것.
  - `HealthState`에 `climateExposure: number` 필드를 여기서 미리 추가해 두면 `PR-R2`에서 `health` 타입을 다시 열지 않아도 된다.

---

#### `PR-R2` — 전력 `×10` · `25틱` 실시간 수지 · `hvac` 멀티소스 BFS · 자동 실내등 & 기능실 판정기 `[🛡️ 독립검수]`
- **① 목적 및 선행 PR:** 선행 `PR-R1`. 게임 내 에너지·열·조명·기능실 인프라 전체를 v2.0 실시간 `25틱` + Dirty 캐시 아키텍처로 완성한다.
- **② 핵심 디렉토리·파일 범위:**
  - **삭제:** `src/sim/temp/illness.ts`, `src/sim/temp/rooms.ts`.
  - **신규:** `src/sim/temp/hvac.ts` (`computeHvacCoverage` 멀티소스 BFS + `advanceThermalBuffer` Active Bitset + `advanceClimateExposure`), `src/sim/map/functionalRooms.ts` (`computeFunctionalRooms` 4종 기능실 + 방 자동 실내등 메타).
  - **수정:** `src/sim/power/{types.ts,grid.ts,balance.ts,slots.ts,support.ts}`, `src/sim/temp/{types.ts,weather.ts,index.ts}`, `src/sim/map/{rooms.ts,buildings.ts,types/*}` (`cooler`/`heater`/`vent` 및 `wallEmbedded` 삭제, `hvac` 추가, `rooms.ts` `Uint8Array` 무할당 BFS화), `src/data/{powerConfig.ts,buildConfig.ts,tempConfig.ts,weatherConfig.ts,storytellerConfig.ts,combatConfig.ts}`, `src/sim/world/{step.ts,commandOps.ts,create.ts}`, `src/render/visuals/lens.ts` (온도 렌즈 흰 외곽선/비보호 음영, `drawRoomLabel` 삭제), `src/arch.test.ts` (`ARCH-15` 캔버스 텍스트 예외 제거).
- **③ 잠그는 아키텍처 불변식 (Invariants):**
  1. **전력 `×10` 전역 정합:** `powerConfig`·`buildConfig`·`combatConfig` 스펠 비용이 일괄 `×10`이며, `storytellerConfig.budget.perAvgSupply`가 `3 → 0.3`으로 동시 보정된다.
  2. **순환 차단 원천 금지:** `25틱` 전력 평가 중 `loadShed`가 `hvac`를 차단해도 동일 평가 스텝 내 `HvacCoverageCache`는 재계산되지 않고 `dirtyFlags.hvac`만 점등한다.
  3. **수동 OFF 펄스 꼼수 차단:** `setBuildingEnabled(hvacId, false)` 시 `2~3h` 재가동 쿨다운이 걸리고, 새로 비보호가 된 타일 차집합의 `thermalBuffer`만 즉시 `0`이 된다.
  4. **통합 `0~5순위` 차단:** `PowerConsumerTarget`(`building | tileModule | roomLight`)이 단일 `loadShed` 파이프라인에서 `5 → 4 → 3 → 2 → 1 → 0` 순으로 차단되며, 야간 어둠 `-15%` 작업 속도 페널티가 전역 내정 작업에 일괄 적용(전투·응급지혈·치료 제외)된다.
  5. **배속 결정론:** `1×/3×/6×/12×` 및 `dispatchOnly` 명령 호출 후에도 연료/축전 `🔋` 이중 적분이 발생하지 않는다.
- **④ `Opus 5.5 xhigh` 하류 검증 힌트:**
  - `PR-R2`에서 `battery.capacity`가 `120 → 1200🔋`가 되므로, `PR-R6` 이전에도 기존 `combatConfig` 펄스 비용을 임시 `×10` 보정해 전투 테스트 회귀를 막을 것.
  - `researchConfig.nodes.climateControl.cost`를 `80 → 40`으로 여기서 선반영해 `hvac` 해금 경로를 바로 열 것.
  - `weather.ts`에서 6h 선형 램프·비 축전기 합선·실외 비 이속 `-10%`를 삭제하고, `5~6일차+` 초반 유예와 `12h` 예고 이벤트를 추가할 것.

---

#### `PR-R3` — `1×1` 오토타일링 밭/랙 · 물류안 A · 2진 부패 · 공용 4행 조리 목표
- **① 목적 및 선행 PR:** 선행 `PR-R2`. 구역 폐기 후의 식량 생산·보관·물류·조리 루프를 `1×1` 오토타일링 모듈과 필터 0개 `물류안 A`로 완결한다.
- **② 핵심 디렉토리·파일 범위:**
  - **신규:** `src/sim/world/shelfIndex.ts` (`ShelfIndexCache` 파생 선반 인덱스).
  - **수정:** `src/sim/map/{types/structures.ts,construction.ts,structureHealth.ts}` (`riceField`/`sweetPotatoField`/`storageRack`/`freezerRack`/`mushroomRack` 추가, `debris` 위 설계도 자동 정리 시공 허용), `src/sim/food/{types.ts,food.ts}` (4종 레시피, 2진 부패, 작물 역행/정지, `frost`/Bill/조리실패 삭제), `src/data/{foodConfig.ts,itemConfig.ts,buildConfig.ts}` (원재료 `maxStack 25`, 4종 식재료 `mushroom` 아이템 추가), `src/sim/power/{grid.ts,balance.ts}` (`freezerRack` `2순위`·`coolingBuffer` + `mushroomRack` `3순위`·수동 OFF 연동), `src/sim/world/{farmFood.ts,supply.ts,actionLifeCook.ts,actionLogistics.ts,jobCandidates.ts,commandOps.ts}` (`mealTargets` 4행 공용 목표 + `inProgressCookCount`, 전용 주방 `+30%`/호화식 게이트, `repair` 비용의 해치+자재랙 통합 공급).
- **③ 잠그는 아키텍처 불변식 (Invariants):**
  1. 부패 판정은 엄격한 2진 규칙: `freezerRack` 위 ∧ `coolingBuffer[tile] > 0` → `0×`, 그 외 모든 위치 → `1×` 상온(운반·조리 중 부패 없음).
  2. 물류안 A 불변식: 비부패 품목은 `freezerRack`으로 절대 적재되지 않으며, 단방향 자동 정리(`unload` + 랙 간 이송)는 순환 왕복(ping-pong)을 일으키지 않는다(엄격히 `destRank > srcRank`일 때만 생성).
  3. 4행 조리 목표 슬라이더는 `호화 → 일반 → 간편 → 보존` 고정 우선순위로 평가하며 `현재 재고 + inProgressCookCount < target`일 때만 신규 조리 작업을 할당해 중복 과잉 조리를 차단한다.
  4. `riceField`/`sweetPotatoField`는 `maxHp: undefined`(`attackable: false`), `cost: {}`, `workTicks: 0`이며, 적 돌파 대상에서 자동 제외된다.
- **④ `Opus 5.5 xhigh` 하류 검증 힌트:**
  - `riceField` ↔ `sweetPotatoField` 탭 전환 커맨드는 기존 `cropsByTile[tile]`이 다른 작물이면 진행도를 초기화하고 구조물 키만 `0틱` 교체할 것.
  - `debris` 위 재건설 자동 정리 시, 기존 `isDebrisFrozen`(습격/대피령 중 잔해 작업 금지) 가드를 `build`/`deliver` 진입 전에도 동일하게 유지해 교전 중 수달이 파괴 방벽으로 뛰어드는 사고를 막을 것.

---

#### `PR-R4` — 사기 5단계 5색 링 · 욕구/정책 3단 토글 · `medicalBed` · 7열 4단 작업 & 선점/의료 5계층 · 연구 12노드
- **① 목적 및 선행 PR:** 선행 `PR-R3`. 정착민 자율 내정(욕구·사기·작업·의료·연구)의 모든 규칙과 12노드 기술 트리를 v2.0 최종 수치로 정렬한다.
- **② 핵심 디렉토리·파일 범위:**
  - **수정:** `src/sim/mood/{types.ts,mood.ts}`, `src/data/moodConfig.ts` (5단계 밴드 `80/60/40/20`, `25틱` 비대칭 수렴, `<20/≥25` 래치, 작업/사격속도/명중 수정자, 상위 식사 보호 `호화+20 > 일반+5`, 독립 `생식-4`, 전투 열기·승리·동료 다운, 전용 의무실 `+6` & 수렴 `+20/h`), `src/sim/needs/{types.ts,needs.ts}`, `src/data/needsConfig.ts` (`recreation`/`wellFed` 삭제, `luxury` `≤65` 조건부 도핑·`ration` 23h 1끼 우선순위), `src/sim/ai/{types.ts,ai.ts}`, `src/data/{aiConfig.ts,workConfig.ts}` (`convalesce/normal/overwork` 3단 활동, `overwork` 탈진 `≥0.5` 경보·`≥0.85` 한계·`stroll` 금지, `convalesce` 완치 시 자동 `normal` 복귀, XP `0.65~0.70×`, 사격/의학 XP 연결), `src/sim/research/{types.ts,research.ts}`, `src/data/researchConfig.ts` (12노드 재정렬: `basicCrafting`→`oldWorldRelay`, `battery`→`woodFiredPower`, `warningRadar 120`, `baseDefense`=강철 방벽·성문 `rampartSteel`/`gateSteel`+강화 `barricade`+철조망, 전용 연구실 `+25%`, `researchBench ⚡20`), `src/sim/world/{moodWorld.ts,needsWorld.ts,medicine.ts,jobCandidates.ts,jobNeeds.ts,actionWorkLabor.ts,actionLifeCook.ts,researchWorld.ts,commandOps.ts}` (`medicalBed` 티어 0 침대 배정 분리, `feed` 간호 급식, 7열 4단 `★○▽✕`, 작업대 `<50%` 선점, 의료 5계층).
- **③ 잠그는 아키텍처 불변식 (Invariants):**
  1. `src/sim/mood`와 `src/sim/research`는 [`src/arch.test.ts`](../src/arch.test.ts)의 기존 `ARCH-01` import 제한을 1줄도 완화하지 않고 통과한다(외부 요인은 평면 DTO로 주입).
  2. 건강한 정착민의 평시 수면은 `medicalBed`를 **절대 배정받지 않으며**, 환자는 `전용 의무실 medicalBed → 일반 medicalBed → 개인 침실 bed → 공용 bed` 순으로만 배정된다.
  3. 작업대 선점(`preempt`) 시 `progressRatio ≥ 0.50`인 조리/제작 작업은 중단되지 않으며, `< 0.50` 중단 시 확보된 재료가 발밑에 100% 드롭된다(증발 `0`).
  4. `호화` 식량 정책은 `접근 가능한 호화식 ≥ 1 ∧ 호화 버프 미활성`일 때만 `hunger ≤ 65`에 도핑 식사를 시작하고, 그 외에는 `≤ 25`를 적용해 무한 과식을 차단한다.
  5. 의료 5계층 투입은 전 단계에서 대피령 안전 구역을 준수하며, 출혈 다운 `1-1 응급 지혈` 시 잠든 정규 의사가 깨어나 비숙련 `무리` 수달의 가로채기를 방지한다.
- **④ `Opus 5.5 xhigh` 하류 검증 힌트:**
  - `cycleTicks` 사격 속도 반영 시 반드시 `Math.max(1, Math.round(cycleTicks / fireRateMultiplier))` 반올림 공식을 사용할 것(Q4-1 고정).
  - `workedSkillsById`는 스킬 감쇠 삭제 후에도 Q4 재능 사기(`★+4/✨+8`) 및 사격 중 `shooting` 재능 판정에 쓰이므로 `375틱` 롤링 윈도우(또는 마지막 작업 틱 기록)로 경량 유지할 것.
  - 정착민 정책 일괄 변경을 위한 배치 커맨드(`setAllFoodPolicy`, `setAllActivityPolicy`)를 `SimCommand`에 함께 추가하면 UI에서 8개 개별 커맨드 난사를 피할 수 있다.

---

#### `PR-R5` — `2×4 combatLocker` 허브 & `powerPanel` 전투 전력 전환 & 무중단 원자적 `[이설]` & 첫 습격 게이트 `[🛡️ 독립검수]`
- **① 목적 및 선행 PR:** 선행 `PR-R4`. 기지의 2대 핵심 파괴불가 허브(`combatLocker`·`powerPanel`)와 전투 준비→소집→반납 루프를 완성하며, **첫 습격 ↔ T1 사물함 완공 게이트를 동시 편입(`v2.1`)해 `PR-R5`~`PR-R6` 과도기 소프트락을 원천 차단한다.**
- **② 핵심 디렉토리·파일 범위:**
  - **수정:** `src/sim/map/{buildings.ts,construction.ts,structureHealth.ts,types/buildings.ts}` (`invulnerable`, `relocatableOnly`, `Blueprint.relocateFromBuildingId`, 원자적 `BuildingId` 보존 `[이설]` 완공 트랜잭션), `src/sim/orders/{battleFormation.ts,types.ts}` (`skipGearSwap` 비상 소집 영구 삭제 → 단일 `[전투 소집]`, `combatPowerSwitch` 체크박스 연동), `src/sim/power/balance.ts` (`combatPowerMode` 즉시 차단/스왑 게이트, `combatLocker` `0순위` vs `4순위` 동적 모드 전환), `src/sim/storyteller/{types.ts,schedule.ts}` & `src/data/storytellerConfig.ts` (**첫 습격 ↔ T1 `combatLocker` 완공(+12h 유예) + 4~5일차 강제 상한 + 2일차 경고 칩 게이트 전진 편입**), `src/sim/world/{commandCombat.ts,commandMap.ts,combatMoves.ts,combatStep.ts,actionWorkLabor.ts,jobCandidates.ts}` (`combatLocker` T1/T2/T3 업그레이드, 동시 제작 2슬롯 `craftSlot:id:0|1` 허브화 — 탄약·부품·구급킷, 배전반 레버 `run ×1.3` 선행 작동, 사물함 앞 전원 대기 → 일제 환복 `2s`, 소집 해제 물리 반납 `1.5s` 무전력 & 배전반 자동 복구), `src/data/buildConfig.ts`.
- **③ 잠그는 아키텍처 불변식 (Invariants):**
  1. `combatLocker`와 `powerPanel`은 완공 이후 **파괴·해체·이설 어느 경로로도 살아있는 개체 수가 `1 → 0`으로 떨어지지 않는다.**
  2. `[이설]` 완공 순간 `BuildingId`, 티어(`T1/T2/T3`), 제작 큐, 장비 프리셋, 배전반 전환 상태가 원자적으로 이전되며, 완공 전 취소 시 기존 건물은 무손실 100% 활성을 유지한다.
  3. 환복은 전투의 절대 전제(개별 징집 포함, `skipGearSwap` 경로 0건). `combatLocker` 미건설 또는 기지 완전 암전(`0⚡/0🔋`, T2+) 시 출격 불가.
  4. **과도기 소프트락 차단:** 첫 습격은 `2일차 이후 ∧ T1 combatLocker 완공(+12h 유예)` 시 발동하며, 미건설 시 `4~5일차` 강제 상한(2일차 경고 칩)이 작동해 `PR-R5` 단독 머지 직후에도 플레이 가능한 진행 루프를 보장한다.
  5. `[소집 해제]` 시 건강한 수달은 `1.5초` 물리 반납(전력 불필요) 후 복귀, 부상/다운/요양자는 의무실 직행 시 자동 탈의되며, 배전반은 수동 선차단 여부와 무관하게 자동 복구 작업이 예약된다.
- **④ `Opus 5.5 xhigh` 하류 검증 힌트:**
  - `T2 combatLocker` 업그레이드 선행 조건은 별도 연구가 아니라 **`powerPanel` 완공**이며 비용에 `parts`를 포함하지 않을 것(Q7-1/Q10-3).
  - 사물함에서 제작 중 `[전투 소집]` 발생 시 제작 작업을 취소(`cancelJob`)하되 **제작 큐의 `workDone` 진행도는 사물함 `state`에 보존**해 전투 종료 후 이어서 제작할 수 있게 할 것(Q9-4).
  - `storyteller`에 `hasCompletedCombatLocker: boolean`을 평면 불리언 입력으로 넘겨 `arch.test.ts` `STY` 경계를 유지할 것.

---

#### `PR-R6` — `[S2 위 증분]` 2단 대피령 · 성문 경고 · `[엄폐]`/`[지혈]` · 1막 3종 `[기지 지원]` & 자석 조준 `[🛡️ 독립검수]`
- **① 목적 및 선행 PR:** 선행 `PR-R5` (직렬). **PR #58 `[S2]`가 이미 구현한 방벽 3종·성문 3종·`facingByTile`·`classifyFortEdge`·`edgeWait(1s/1s)` 위에 얹어**, 2단 대피령·성문 없음 경고·전술 `[엄폐]`/`[지혈]`·전력 방벽 BFS 캐시·1막 3종 `🔋` 스펠·자석 조준을 완성한다.
- **② 핵심 디렉토리·파일 범위:**
  - **신규:** `src/sim/assist/{types.ts,aim.ts,index.ts}` (알잘딱 3대 코어 상시 내장, `AST-07` 토글 없음, `전자기 펄스` 원형 스냅 + 12칸 경계 클램핑, `방벽 펄스`/`긴급 보강` 방벽 구간 스냅).
  - **수정:** `src/sim/orders/shelter.ts` (`outsideCitadelMask` 기반 2단 자동 안전 구역: 성채 폐쇄 시 내부 전체 → 돌파/미완성 시 실내+1칸 통로 자동 폴백 + `citadelSealedWithoutGate` `"성문 없음"` 경고 산출 — **통행 `exitBlocked`에는 절대 미사용**), `src/sim/power/grid.ts` (`nearestPoweredRampartByTile` 반경 12 멀티소스 BFS 캐시 + 동일 `netId` 연결 방벽 구간 추출 헬퍼), `src/sim/combat/{types.ts,support.ts,damage.ts,shot.ts}` (1막 3종 `🔋` 스펠 `empPulse 250`/`rampartPulse 700`/`emergencyReinforce 300~400`, 방벽 `긴급 보강` 구조물 전용 `-60~70%` 뎀감 역장, `[엄폐]` 방벽 전용 100% 면역 토글 + `AST-06` 개인 연막탄 미발동 가드, `[지혈]` 자가 지혈 `4.5s→2.0s` + 직전 자세 복귀), `src/sim/world/{combatStep.ts,combatMoves.ts,combatWorld.ts,commandCombat.ts,create.ts}`, `src/data/{combatConfig.ts,combatWorldConfig.ts}`, `src/arch.test.ts` (`sim/assist` `ARCH-01` 경계 추가).
- **③ 잠그는 아키텍처 불변식 (Invariants):**
  1. 방벽 통행/오르내리기 차단은 100% `[S2]` `facingByTile + classifyFortEdge`가 전담한다. 공성 중 방벽 일부가 돌파되어 `outsideCitadelMask[hatchIndex] === 1`이 되어도 **남아 있는 방벽의 안쪽 땅 ↔ 방벽 오르내리기는 절대 막히지 않는다.**
  2. `outsideCitadelMask`는 오직 ① 2단 대피령 단계 판정(돌파 틱 즉시 2단계 실내 폴백)과 ② `"성문 없음"` 경고(`outsideCitadelMask[hatch] === 0` ∧ 외곽 인접 완공 성문 `0`개) 판정에만 사용된다.
  3. 전력망 연결 방벽/성문이 `0칸`이면 1막 3종 `[기지 지원]` 스펠은 전부 거부되며, `긴급 보강` 역장은 방벽 구조물 피해만 경감(수달 피해 미적용)한다.
  4. `[엄폐]` ON 상태(방벽 위 100% 면역) 정착민은 피격되지 않으며 `shouldAutoDeploySmoke`가 절대 `true`를 반환하지 않는다(`AST-06` 헛발동 `0`).
  5. `AST-07` 관련 설정 필드·커맨드·세이브 키가 저장소 전체에 `0건`이다.
- **④ `Opus 5.5 xhigh` 하류 검증 힌트:**
  - `[S2]`가 이미 `rampartWood/Stone/Steel`·`gateWood/Stone/Steel`·`edgeWait(1s/1s)`·파괴 시 그 자리 땅 유지를 구현했으므로 `PR-R6`에서는 중복 정의하지 말고 `[S2]`의 `fortification === 'rampart' | 'gate'` 속성(`ARCH-18`)으로만 판별할 것.
  - `src/arch.test.ts`는 이미 `sim/combat → ../assist` import를 허용하고 있으나, `sim/assist` 자체의 `ARCH-01` 규칙(`map`/`combat`/`power` 타입만 허용, `world` 금지)을 1개 추가해 경계를 영구 잠금할 것.
  - `전자기 펄스`는 공성 병기 태그(`siegeEngine`)에 기절 면역(슬로우 `-30%`만 적용), `방벽 펄스`는 공성 병기에 긴 기절(`4~5초`)을 적용하는 분기를 `ARCH-18` 태그 데이터로 처리할 것.

---

#### `PR-R7` — 1막 종료 목표(`oldWorldRelay` 3파) · 24h 예고/레이더 · 합류(3→8명) · 드론 상단 & 출고 전용 상자
- **① 목적 및 선행 PR:** 선행 `PR-R6`. 1막 전체의 거시 페이싱(30~35일 표준 호흡, 8~9회 공성전, 인원 성장, 직물 교역 순환, 1막 완료→2막 개방)을 완성한다.
- **② 핵심 디렉토리·파일 범위:**
  - **신규:** `src/sim/world/relay.ts` (`oldWorldRelay` 가동 래치·60h 진행도·3파+정전 추가 공세·완료 판정), `src/sim/world/caravan.ts` (1막 유랑 상단 12h 정박·직물 100% 취급·드론 이벤트 + 2막 특송 포드 계약), `src/sim/world/recruitment.ts` (초반 고정 합류자 `제작★ Lv4+` + Track C `Population Intent` 3→8명 평화 합류).
  - **수정:** `src/sim/storyteller/{types.ts,schedule.ts,compose.ts,budget.ts}`, `src/data/storytellerConfig.ts` (`mtbDays: 4.5`, `minRestDays: 3`, `maxUnits: 24`, `compose.leadHours: 24`, 4방위 스폰 방향, 레이더 2단 정보화), `src/sim/world/{supply.ts,actionLogistics.ts,combatStep.ts,step.ts,commandOps.ts}` (`SupplyCrate` 출고 전용 보급/전리품 상자: 해치 초과 거래분 + 적 전리품 통합, 비면 자동 소멸, 상온 1× 부패), `src/data/buildConfig.ts` (`oldWorldRelay` `⚡100` `1순위` 상시 유지).
- **③ 잠그는 아키텍처 불변식 (Invariants):**
  1. `oldWorldRelay`는 최초 `[가동]` 이후 수동 종료 불가(가동 래치); 정전 시 진행도는 역행하지 않고 일시 정지하되 `100%` 도달 전까지 `24h` 간격 추가 웨이브가 멈추지 않는다.
  2. 1막 완료는 `relay.progressHours >= 60 && world.combat.enemies.length === 0` 두 조건의 논리곱(AND)으로만 판정하며, 완료 즉시 `4일` 휴식기를 보장한다.
  3. 정착민 합류는 `colonistIds.length === 8` 도달 시 영구 중단된다(영구 사망 삭제로 재활성화 없음).
  4. `SupplyCrate`는 `SupplySource`로만 등록되고 `HaulDestination`에서 영구 배제되며, 내용물 합계 `0`이 되는 틱에 즉시 삭제된다.
  5. `src/sim/storyteller`는 여전히 `sim/power`/`sim/world`를 import하지 않는다(`arch.test.ts` `STY` 통과).
- **④ `Opus 5.5 xhigh` 하류 검증 힌트:**
  - `storyteller.compose`가 `24h` 전(`leadHours = 24`)에 구성되므로, 레이더를 습격 도착 `10h` 전에 뒤늦게 완공·가동한 경우에도 즉시 상세 스캔 정보(정확한 카운트다운·병종·주공 지점)가 노출되도록 **예고 정보를 `PlannedRaid`에 저장하고 노출 필터만 레이더 가동 여부로 파생**할 것.
  - `caravan` 드론/포드 연출은 시뮬레이션 내부에서 즉시 거래 정산 + `SimEvent` (`caravanDroneDispatched` / `emergencyPodDropped`)만 발행하고, 실제 비행/착지 애니메이션은 `render`가 `env.timeMs`로 재생(`ARCH-01`/`ARCH-16`)하도록 격리할 것.

---

#### `PR-R8` — 통합 모바일 HUD · 2렌즈(`전력/온도`) · 단일 경보 · WebGL2 암전 연출 & 35일 배치/성능 마감 `[🛡️ 독립검수]`
- **① 목적 및 선행 PR:** 선행 `PR-R7`. v2.0 시뮬레이션 전체를 모바일 가로 뷰포트(`852×393`, `780×360`) UI·WebGL2 연출과 통합하고, **30~35일 1막 헤드리스 배치 시뮬레이션(`BNC`)과 `12× < 8ms/frame` 실측 프로파일링**으로 마일스톤을 닫는다.
- **② 핵심 디렉토리·파일 범위:**
  - **수정:** `src/ui/alerts.ts` & `src/ui/hud/CauseChips.tsx` (단일 통합 경보 UI: 무리 탈진·재난 12h 예고·식량/전력 위기·성문 없음·사기 무기력), `src/ui/hud/TopLeftStatus.tsx` (날씨 아이콘 + 순수 연출용 결정론 °C, 탭 = 온도 렌즈 토글), `src/ui/hud/TopRightControls.tsx` (우상단 렌즈 `전력`/`온도` 2종 압축), `src/ui/hud/Roster.tsx` (사기 5색 링 + 단일 기후 노출 경고 배지), `src/ui/hub/ColonistsPanel.tsx` (1화면 이름|식량3단|활동3단 + `[전체]` 헤더 + 7열 4단 작업표), `src/ui/sheets/{MusterSheet.tsx,StoveSection.tsx,TargetSheet.tsx,SupportPopup.tsx}` (단일 소집 + 4행 공용 조리 슬라이더 + `[이설]` 버튼 + 1막 3스펠 + `orbitalBeamNode` 1막 1줄 툴팁), `src/render/gl/{drawList.ts,glWorld.ts,shaders.ts}` (방 자동 실내등 광원 + 배전반 `combatPowerMode` 즉시 암전 블룸 + 1×1 4비트 오토타일링 밭/랙), `src/sim/__bench__/` (35일 1막 생존+공성 배치 시뮬레이터 & 12× 틱 타이밍 벤치), `docs/UX_V1.md` (§B 갱신), `docs/ARCHITECTURE.md` (v2.0 25틱 파이프라인·`ARCH-13/15` 동기화).
- **③ 잠그는 아키텍처 불변식 (Invariants):**
  1. **모바일 성능 게이트:** `120×90` 맵, 정착민 8명 + 적 24명 공성전 + 300칸 실내 `hvac`/자동 실내등 활성 상태에서 **p95 `stepWorld` 2틱 합산 `< 5.0 ms` (p99 `< 8.0 ms`)** 실측 통과.
  2. **30~35일 1막 페이싱 검증 (`ARCH-14`):** 헤드리스 배치 시뮬레이터(최소 10시드)에서 식량 아사 데드락 `0건`, 전력/HVAC 순환 차단 `0건`, `oldWorldRelay` 3파 완료 가능.
  3. **`ARCH-15`~`ARCH-18` 전수 통과:** `852×393`/`780×360` 뷰포트에서 텍스트 오버플로우 `0건`, 필드 HUD 텍스트 예외 준수, 한글 `ui/i18n/ko/` 격리, `npm test && npm run typecheck` 및 `scripts/guard-check.sh` 100% GREEN.
- **④ `Opus 5.5 xhigh` 하류 검증 힌트:**
  - `TopLeftStatus.tsx`의 연출용 °C 파형은 `tick`과 `climate.weather`만 입력받는 순수 함수로 계산해 `ARCH-16` 결정론을 유지하고, 절대로 시뮬레이션(`src/sim/`)으로 역유입되지 않게 할 것.
  - `PR-R8` 완료 후 `docs/ARCHITECTURE.md`의 160×120·375틱·5부위·연대기 카드 구버전 언급을 v2.0 실구현에 맞춰 일괄 동기화할 것(`REV-08`).
