# `CMB` — 전투 코어 (사선·엄폐·명중·피해 3속성·1막 로스터·사기·꼼수 방지·기지 지원·정문·측정 훅) 구현 명세

> **개편 R2** 전력·공조·노출·날씨·조명·기능실 및 연동 규칙은 [실시간 명세](realtime.md)가 우선한다.

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `CMB` ([`README.md`](README.md) §3) |
| 상태 | **🔁 `PR-S` S2 `1A` 개정 (2026-12-14, [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 6 · 8)** — 사격 단상 삭제 → **방벽 위가 사격 단상의 엄폐 · 명중 보너스를 임시로 이어받는다**(`CMB-05` 격자 표 방벽 · 성문 행, `CMB-11`·`12`·`13` 개정 — 수치 `[T]` 그대로, S3에서 방벽 이점 묶음으로 다시 정함), `CMB-46` 적 격자 `exitBlocked`는 비워 둔다(해석) — 상태: `1A` 명세 / **✅ `PR-R` 2단계 구현 (2026-12-14)** — `CMB-45`~`48` 구현(`breach.ts` 돌파 비용 격자 `buildEnemyPathGrid` · `planStructureAttack` · `createStructureAttackEvents`, `grid.ts` `enemyBreakMaxHp`, `arenaRun.ts` 칸별 구조물 체력, 월드 `combatStep.ts` 적 구조물 공격). 폐지 `CMB-40`·`41`·`42`·`60`·`61` 코드 잔재 없음. 2단계 해석: 아레나 파괴 칸 = 잔해 · 통행 가능(`MAP-57`) / **`PR-R` `1A` 개정 (2026-12-13, [`OQ-336`](OPEN_QUESTIONS.md#oq-336) S1)** — 꼼수 방지 B안의 **`CMB-40` · `41` · `42` 폐지**(폭 3칸 경로 판정 · 미끼 기둥 · 접촉식 3칸 폭파) · 정문 **`CMB-60` · `61` 폐지** → **구조물 체력 · 적 돌파 `CMB-45`~`48` 신설**(체력 지물 · 적 돌파 비용 격자 · 적 구조물 공격 · 구조물 피해 범위). `CMB-05`(격자 `breachable` → `enemyBreakMaxHp`) · `37`(이동 = 돌파 비용 흐름장 · 다음 칸이 부술 칸이면 공격) · `43`(잔해 = 체력 0 파괴) · `70`(`breachDetonated` 폐지 → `structureAttacked` · `structureDestroyed`) · `72` · `73` 개정. 유지: `CMB-43` 전투 잔해 · `CMB-44` 피격 수리 잠금. 계약·설정·RED 테스트 `1B`, 구현 2단계 / **✅ `PR-GAIT` 2단계 구현 (2026-12-12)** — `CMB-37` 적 이동 진척 = `getGaitTilesPerTick('run') × 칸 속도`(`combatStep.ts`) · `CMB-72` 벤치 `tilesPerTick = getGaitTilesPerTick('run')`(`combatBench.ts`) 구현, 기준선 `kpi.tempoBaseline` 재고정(`1697/7 · 796/21`, [`BALANCE_BENCH.md`](../BALANCE_BENCH.md) 「걸음 모드 실측」 M1) / **`PR-GAIT` `1B` (2026-12-12)** — `CMB-37` 적 뛰기 RED 테스트(`world/combatWorld.test.ts` › `PR-GAIT CMB-37 enemy movement`) · `CMB-72` 벤치 `tilesPerTick = getGaitTilesPerTick('run')` RED 테스트(`__bench__/combatBench.test.ts` › `PR-GAIT BNC-20`), 구현 2단계 / **`PR-GAIT` `1A` (2026-12-12)** — `CMB-37` 적 이동 = 정착민 뛰기와 같은 배율(`OQ-335` 결정 2 대칭) · `CMB-72` 아레나 적 이동량 = `options.tilesPerTick`(벤치 = 기본 × 뛰기, [`BALANCE_BENCH.md`](../BALANCE_BENCH.md) `BNC-20`) — 계약·테스트 `1B`, 구현 2단계 / **`PR-W3-3B` (2026-12-10)** — `CMB-27` EMP탄 신설(탄종 표 `disruptTicks`·`stocked` · 명중 교란 `getAmmoHitDisruptTicks`·`extendDisruption`), `CMB-18`·`25` 재고 탄종 예외, `CMB-30` 지휘병 장갑 ×1.6(`OQ-334` 1차 튜닝) / **✅ `PR-W3-2A` 2단계 구현 완료 (2026-12-09)** — `CMB-05`·`18`·`37`·`38`·`43`·`61`·`72`·`73` 구현, combat 테스트 전부 GREEN, 월드 연결은 [`world.md`](world.md) `WLD-132`(적 FSM · 사격 · 접촉 폭파 → 잔해) / **구현 완료 (`PR-W3-1` 2단계, 2026-12-08)** — `CMB-01`~`71` 전 규칙 구현(`CMB-23`은 예약), §9 수용 테스트 combat 131/131 GREEN. 이력: 1단계 `1A` 명세 · `1B` 계약·설정·RED 테스트 → Antigravity 선행 검수 PASS → 2단계 OpenCode 워커 5트랙 구현. 3주차 스톱 게이트 결정(`OQ-301`·`302`·`305`·`306`·`309`·`310`·`317`·`318`·`319`·`320`·`322`·`327`·`328`·`330`·`331`)과 [`assist.md`](assist.md) `AST-06`·`20`~`23`, [`BALANCE_BENCH.md`](../BALANCE_BENCH.md) §4~5를 규칙 ID로 옮겼다. 계약·설정·RED 테스트는 같은 1단계(`1B`), 구현은 Antigravity 선행 검수 뒤 2단계(워커) / **`PR-W3-2A` `1A` 개정 (2026-12-08)** — 전투 격자 파생(`CMB-05`) · 사격 사이클(`CMB-18`) · 적 FSM(`CMB-37`) · 표적 선택(`CMB-38`) · 정문 개방률 검증(`CMB-61`, `OQ-306`) · 2층 아레나 틱 진행·실행 요약(`CMB-72`·`73`) · 잔해 통행·소멸(`CMB-43`, `OQ-317`) 신설 — `1B` 계약·RED 테스트, 구현은 2단계 |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 4-1(명중·피해), 4-2(전투·적 AI·사계), 3-5(무기·탄약·방어구), 2-4(부위). **GDD 원문 수치의 저장소 내 사본은 GDD v0.6 기준 미머지 PR #3 `data/combat_constants.json`뿐이다**(`OQ-019`) — 이 명세의 `[T]` 초기값 다수가 그 표에서 왔고, 출처 열에 `v0.6 표`로 적는다 |
| 코드 | `src/sim/combat/` (계약 `types.ts`, 진입 `index.ts`, 구현 `sight.ts`·`accuracy.ts`·`prd.ts`·`shot.ts`·`damage.ts`·`morale.ts`·`pressure.ts`·`breach.ts`·`support.ts`·`gate.ts`·`arena.ts`, 테스트 `*.test.ts`·`testHelpers.ts`), 설정 `src/data/combatConfig.ts` |
| 범위 밖 (후속 PR) | ~~`world` 틱 통합·Command·세이브 필드·스토리텔러~~ → **`PR-W3-2A`**([`world.md`](world.md) `WLD-130`~`139`, [`storyteller.md`](storyteller.md)) / 야생동물 사냥 → `PR-W3-2B` / 전투 렌더·HUD·자석 조준 UI·PRD·자동 반사 설정 Command → `PR-W3-3` / 2층 벤치 CLI `sim:combat` → `PR-W3-2A` 계약([`BALANCE_BENCH.md`](../BALANCE_BENCH.md) `BNC-20`~`24`) |
| 관련 미결 질문 | 결정: 위 OQ 목록 / 신규 미결: §10 |

> **개발 설계 기준 ② (디렉터 확정 2026-12-07):** 억지 단일 기믹·1칸 미로 꼼수 배제, 1막(엄폐·사거리·전의 싸움) → 2막(퇴각 없는 장갑·방어막·2×2 거인 해체전) 구조 변화 + 3속성 상성 + 기지 전력 비축(`🔋`) 지원. 이 명세는 **1막(3주차)** 범위만 규칙으로 정하고 2막·4주차 요소는 **훅 자리만** 예약한다(`CMB-23`).

---

## 1. 범위

- **포함 (순수 함수, `world`를 모름):**
  - 사선(LOS)·방향성 유효 엄폐율·초근접 엄폐 무효(`CMB-10`~`12`).
  - 무기별 3구간 거리 앵커 명목 명중률 + 사격 스킬·단상·연막·~~통증~~·중상(개편 R1)·장비 교란 수정자 파이프라인(`CMB-13`·`14`).
  - 명중 판정: **플레이어 측 PRD / 적 순수 추첨**(`CMB-15`, `AST-20`~`23` 구현 위치), ~~부위 추첨(`CMB-16`)~~ 중상 추첨값(개편 R1 — `CMB-17`), 사격 1발 해석(`CMB-17`).
  - 피해 공식·방어 2트랙·3속성·EMP 태그 판정·3주차 무기/탄종/방어구 레지스트리(`CMB-20`~`26`) · EMP탄(`CMB-27`, `PR-W3-3B`).
  - 1막 적 로스터·잔여 eHP·웨이브 사기·지휘병·자동 소탕·습격 결과·적 압박(`CMB-30`~`36`).
  - 꼼수 방지 B안: ~~폭 3칸 경로 판정·미끼 기둥·접촉식 3칸 폭파·~~전투 잔해·수리 잠금(`CMB-43`·`44` — **`PR-R`: `CMB-40`~`42` 폐지**).
  - **(`PR-R`) 구조물 체력 · 적 돌파:** 체력 지물 · 적 돌파 비용 격자 · 적 구조물 공격 · 구조물 피해 범위(`CMB-45`~`48`).
  - `[기지 지원]` 축전기 방전 펄스(약/강) — `PWR-35` 직접 호출, 장비 교란, 개인 휴대품 연막 자동 반사(`CMB-50`~`53`).
  - ~~정문 9타일 반원 판정(`CMB-60`)~~(**`PR-R` 폐지**), 측정 훅 이벤트 6종·2층 아레나 진입점(`CMB-70`·`71`).
- **제외 (다른 도메인·후속 PR):**
  - 피해를 `HealthState`에 적용 — `HLT` `applyDamage`(호출은 `world`). `CMB`는 ~~`{ 부위, 피해량, 건강 피해 종류 }`~~ `{ 피해량, 건강 피해 종류, 중상 추첨값 }`(개편 R1)만 낸다. `applyDamage(…, kind)` 인자 추가(`OQ-318`)는 `world` 연결 PR(`PR-W3-2`)의 `HLT` 1B로 함께 한다.
  - 엄폐·사선 격자(`CombatGrid`)를 지도에서 만드는 일 — `world`(`PR-W3-2`). 방호 토낭·강화 방호벽·사격 단상의 건설 등록(`buildConfig`)도 `PR-W3-2`.
  - 적 FSM 전체(접근·견제·돌격·공성·퇴각 전이), 표적 선택 효용 점수, 엄폐 위치 점수(`ARCH-07`) — `PR-W3-2`. 이 PR은 그 부품인 압박 타이머(`CMB-36`)만.
  - 웨이브 예산·구성·지휘병 섞임 비율 — `STY`(`PR-W3-2`). 자석 조준(`AST-10`~`16`) — `PR-W3-3`.
  - 관통(수렵소총 2명 확정 관통 — 4주차 `OQ-331`), 열연화(4주차), 방어막·은색 EMP 차폐·정화 기계(2막) — **훅 자리만**(`CMB-23`).
- **경계 입력:** `CombatGrid`(통행·시야 차단·엄폐·서 있는 칸 엄폐/명중 보너스·~~폭파 가능 구조물~~ **적이 부숴야 지나가는 칸의 최대 체력 `enemyBreakMaxHp`(`PR-R`)**), 사격자/대상 최소 스냅샷, 연막 영역 목록, 틱, `combat` 스트림 `RngState`, `MapState`(펄스 방전·아레나 축전기), `HealthConfig`(피격 분배·통증), `PowerConfig`·`BuildConfig`(`PWR-35`).
- **경계 출력:** 사격 판정 결과(명중·~~부위~~·피해·중상 추첨값·PRD 카운터·새 `RngState`), 사기·소탕·결과 판정, 압박 전진 여부·경로, ~~폭파 타일~~ **적 돌파 비용 격자 · 구조물 공격 결과(`PR-R`)**, 펄스 결과(새 `buildingsById`·쿨타임·교란 대상), 연막 영역, `CombatEventDraft`(`world`가 `causeKey: 'combat'`로 승격).

## 2. 적용 아키텍처 패턴 (`ARCH-xx`)

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) 계층 의존성 | `src/sim/combat/*`는 자기 모듈과 하위 도메인 `map`·`pathfinding`·`power`·`health`·`rng`(필요 시 `assist`)만 import한다. `world`·`render`·`ui`·`app`·`host`·`platform`·`save`와 다른 상위 도메인(`ai`·`orders`·`mood`·`needs`·`food`·`research`·`temp`·`items`)은 import하지 않는다(`src/arch.test.ts` `CMB` 규칙) |
| [`ARCH-02`](../ARCHITECTURE.md) 최소 계약 | Pawn 전체가 아니라 `ShooterSnapshot`·`ShotTarget`·`MoraleMember` 같은 계산용 최소 스냅샷만 받는다 |
| [`ARCH-03`](../ARCHITECTURE.md) 불변성·수치 분리 | 입력 불변(배열·맵·상태). 모든 수치는 `combatConfig` 주입(사거리·피해·확률·틱·반경) |
| [`ARCH-04`](../ARCHITECTURE.md) 10 TPS | 전투 시간은 전부 **틱**(1 실시간초(1×) = 10틱)으로 config에 둔다 |
| [`ARCH-05`](../ARCHITECTURE.md) 시드 PRNG | `combat` 스트림만 쓴다. 발당 명중 1회 + (명중 시) ~~부위~~ 중상 추첨값 1회(§7, 개편 R1) |
| [`ARCH-06`](../ARCHITECTURE.md) 파이프라인 | §4-2 |
| [`ARCH-07`](../ARCHITECTURE.md) 적 FSM | 압박 타이머(`CMB-36`)는 FSM 전이 조건의 순수 부품 |
| [`ARCH-09`](../ARCHITECTURE.md) 4방향 고정 순서 | ~~폭 3칸 경로 BFS 이웃 순서~~ **(`PR-R`) 적 돌파 비용 격자의 흐름장(`PTH-08`·`12`)** — 이웃 순서 `상 → 좌 → 우 → 하`, 흐름장은 `dirtyFlags.nav` 때만 재계산 |
| [`ARCH-11`](../ARCHITECTURE.md) 수정자 파이프라인 | 명목 명중률 = 기본값 → 합연산(스킬 · 중상 명중 감소 — 개편 R1) → 곱연산(단상·연막·~~통증~~·교란) → `[0, 1]` 클램프. 비중첩 효과(교란)는 만료 틱 `max`로 갱신 |
| [`ARCH-12`](../ARCHITECTURE.md) Command·Event | 이벤트 초안 7종(측정 훅 6종 이름)은 식별자·원인 키만(`CMB-70`) |
| [`ARCH-13`](../ARCHITECTURE.md) 평면 JSON | 아레나·사기·압박·쿨타임·연막 상태는 평면 객체/배열. 세이브 필드 편입은 `PR-W3-2` |
| [`ARCH-17`](../ARCHITECTURE.md) 키 전용 | 무기·적·거부 사유·결과는 키만, 표시 문자열 없음 |
| [`ARCH-18`](../ARCHITECTURE.md) 데이터 주도 | 무기·탄종·방어구·적·엄폐·펄스는 `combatConfig` 표, 로직은 속성·태그만 읽는다(무기/적 id 분기 금지) |

## 3. 최소 상태 계약

> 정식 정의는 `src/sim/combat/types.ts`다. 여기에는 필드의 게임 의미와 단위만 요약한다.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `CombatGrid` (`passable`·`blocksSight`·`cover`·`standCover`·`standAccuracyBonus`·~~`breachable`~~ **`enemyBreakMaxHp`**) | 전투 판정용 지도 스냅샷: 통행(정착민 기준 `MAP-30`), 시야 차단, **뒤에 선 대상에게 주는 엄폐율**, **그 칸에 선 사람의 엄폐율**, 그 칸에 선 사격자 명중 보너스, ~~폭파 가능한 플레이어 구조물~~ **(`PR-R`) 적이 부숴야 지나가는 칸의 최대 체력(0 = 아님, `CMB-46`)** | 타일 배열(row-major), 비율 `0~1` | 파생 (`world`가 Dirty 시 생성 — `PR-W3-2`) |
| `ShooterSnapshot` | 사격자 id·진영·타일·무기·탄종·사격 레벨·~~통증 명중 감소~~ 중상 명중 감소(`%p`)·중상 연사 감소(개편 R1)·교란 여부·PRD 카운터 | — | 파생 |
| `ShotTarget` | 대상 id·타일·EMP 태그·~~부위별 방어~~ 방어 프로필(트랙 합 · 슬롯 물리 방어, 개편 R1)·거인 여부 | — | 파생 |
| `SmokeArea` | 연막 중심 타일·반경·만료 틱 | 타일·틱 | 저장 (`PR-W3-2`) |
| `prdStreak` (`m`) | 정착민별 직전 명중 이후 연속 빗나감 | 정수 `≥ 0` | 저장 (`AST-22`, `PR-W3-2`) |
| `WaveMoraleState` | 습격 id·웨이브 시작 전투력·처치한 지휘병 id 목록·퇴각 발동 여부 | eHP | 저장 (`PR-W3-2`) |
| `EnemyPressureState.noTargetTicks` | 사거리 안 사선 대상 없이 지난 연속 틱 | 틱 | 저장 (`PR-W3-2`) |
| `EnemyPressureState.hunting?` | 개편 R8 `CMB-37` 사냥 — 퇴각 아닌 상태로 접근 흐름장 끝(해치 도달·도달 불가)에 선 적에게 붙고 그 적이 살아 있는 동안 유지(퇴각하면 지움). 없음 = false | `true` | 저장 (선택 필드 — 옛 세이브 그대로 읽힘, 검사는 plain object만) |
| `SupportCooldowns` | 펄스 종류별 다시 쓸 수 있는 틱 | 틱 | 저장 (`PR-W3-2`) |
| `CombatArenaWorld` | 2층 벤치용 독립 전투 상태(시드·`combat` 스트림·맵·격자·전투원·사기·쿨타임·연막·이벤트) | — | 벤치 전용 (세이브 아님) |

## 4. 규칙

### 4-1. 규칙 목록

#### 공통 (`CMB-01`~`03`)

- **`CMB-01` 좌표·거리·시간** — 타일 인덱스는 row-major `y × width + x`. 전투 거리 `d`는 **타일 중심 간 유클리드 거리** `√(dx² + dy²)`(사거리·초근접·반경 판정 공통, 경계 포함 `≤`). 전투 시간 수치는 모두 틱(`1 실시간초(1×) = 10틱`)으로 config에 둔다.
  - 출처: `README` §5, `OQ-306`(유클리드), `해석(PR-W3-1)`(사거리·초근접·반경까지 유클리드로 통일 — `AST-10`과 같음) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `tileDistance` — 사거리·초근접·반경 판정 전 함수 공통)
- **`CMB-02` 데이터 주도 레지스트리** — 무기(`weapons`)·탄종(`ammo`)·방어구(`armor`)·적(`enemies`)·엄폐(`cover`)·펄스(`support.pulses`)는 `combatConfig` 표다. 로직은 표의 속성(사거리·관통·피해 종류·태그·역할)만 읽고 id로 분기하지 않는다.
  - 출처: `ARCH-18` · 상태: ✅ 구현 (`PR-W3-1` 2단계 — 로직은 표 속성만 읽고 무기·적 id로 분기하지 않음)
- **`CMB-03` 자연 지형 불파괴** — 전투(폭파·피해)는 **플레이어가 지은 구조물만** 대상으로 한다. `bedrock`을 포함한 자연 오브젝트(`MAP-03`)는 `CombatGrid.breachable`에 오르지 않으며 폭파·피해로 사라지지 않는다. **(`PR-R` 개정: 자연 오브젝트는 `enemyBreakMaxHp = 0`이고 적 통행 분류가 `'blocked'`다 — [`map.md`](map.md) `MAP-74`, `CMB-05`·`46`.)**
  - 출처: `OQ-316` 해석 15(전투 파괴 불가 전제는 `CMB`에 둔다) · 상태: ✅ 구현 (`PR-W3-1` 2단계 — `CMB-42`가 `breachable`만 고름) · `breachable` 생성은 `PR-W3-2`

- **`CMB-05` 전투 격자 파생 `buildCombatGrid(map, mapConfig, buildConfig, config)` (`PR-W3-2A`)** — `CombatGrid`를 지도에서 만든다(입력 불변, 결정론). 칸마다 그 칸을 차지한 **지물 1개**를 고른다: `building` 레이어 구조물 → 그 칸을 덮은 완공 설비 → 오브젝트 순(맵 규칙상 셋은 공존하지 않는다 — `MAP-21`·`53`). 그 지물 종류의 행을 `combatConfig.grid.structures` / `.buildings` / `.objects` 표(`Partial<Record<종류, CombatTileTraits>>`, 없는 행 = 빈 칸)에서 읽는다(`ARCH-18` — 종류 id 분기 금지):
  - `CombatTileTraits = { blocksSight, cover, standPlatform, breachable }` — `cover`는 `CoverTable` 키(`sandbag`·`barricade`·`debris`·`furniture`·`tree`·`ruin`) 또는 `null`.
  - `passable[i]` = `isTilePassable(map, i)`(`MAP-30`), `blocksSight[i]` = 행의 `blocksSight`, `cover[i]` = `cover` 키의 수치(없으면 0), `standCover[i]` / `standAccuracyBonus[i]` = `standPlatform`이면 `cover.platform` / `cover.platformAccuracyBonus`(아니면 0), `breachable[i]` = 행의 `breachable`.
  - 표 초기값(1B): 시야 차단 = 벽·문·벽 삽입형 설비·통행 불가 자연물(`rockHill`·`steelVein`·`bedrock` — `orbitalBeamNode`·`shelterHatch`는 통행 가능 오브젝트라 빈 칸, `1B` 보정) / 엄폐 = 토낭 `sandbag`·강화 방호벽 `barricade`·전투 잔해 `debris`·나무 `tree`·폐허 `ruin`·통행 불가 가구 설비(`furniture`) / 서는 단상 = 사격 단상 / 폭파 가능 = 벽·문·강화 방호벽·통행 불가 플레이어 설비 · **방호 토낭(통행 가능 — 디렉터 2026-12-09, 해석 #10 수정: 벽·방호벽 폭파 3칸에 걸리면 함께 파괴)**. 자연물은 폭파 불가(`CMB-03`).
  - **설비 발자국:** 완공 설비가 덮는 칸은 `mapConfig`(종류 → 발자국)·`buildConfig`(회전)로 구한다(`MAP-51` — 시그니처에 두 설정을 받는 이유, `1B` 보정). 통행 불가 설비 중 벽 삽입형(`cooler`·`vent`)은 시야 차단·폭파 가능, 나머지는 `furniture` 엄폐·폭파 가능(`1B` 해석). 침대 등 통행 가능 설비는 행 없음.
  - **갱신:** `world`는 `dirtyFlags.nav`가 켜진 틱의 2단계에서 다시 만든다(흐름장과 같은 시점 — `WLD-132`). 파생 캐시이며 세이브하지 않는다(로드 후 첫 틱에 재생성).
  - **`PR-R` 개정 (2026-12-13):** `CombatTileTraits`에서 `breachable`을 뺀다(접촉 폭파 폐지). `CombatGrid.breachable` 대신 **`enemyBreakMaxHp[i]`** = 칸 `i`의 적 통행 분류([`map.md`](map.md) `MAP-74`)가 `'breakable'`이면 그 지물의 최대 체력(`MAP-70` — 구조물 `maxHp` · 설비 `maxHp`), 아니면 0. 값은 `buildConfig`에서 오므로 전투 격자 표에 체력 열을 두지 않는다(같은 수치를 두 곳에 두지 않음). 귀결: 적 통행 = `enemyBreakMaxHp > 0` → 부숴야 지나감, 아니고 `passable` → 그냥 지나감, 아니면 막힘(설정 전제: `enemyPassable`은 `passable`보다 넓지 않다 — `passable: false`인데 `enemyPassable: true`인 행 없음, 설정 테스트).
  - **`PR-S` S2 개정 (2026-12-14, `OQ-336` 결정 6 · 8):** `combatConfig.grid.structures`에서 사격 단상 행을 지우고 방벽 · 성문 행을 더한다(재료 단계마다 같은 값):
    - **방벽 3종** = `{ blocksSight: true, cover: null, standPlatform: true }` — 시야를 막고(방벽 너머는 안 보임), **위에 선 사람**은 서는 엄폐 · 명중 보너스를 받는다(사격 단상 자리 이어받기 — `CMB-12`).
    - **성문 3종** = `{ blocksSight: true, cover: null, standPlatform: false }` — 닫힌 문짝이 시야를 막는다(열림은 그림만 — 시뮬 규칙 아님, [`map.md`](map.md) `MAP-81`).
    - **귀결(`CMB-10` 끝점 제외 규칙에서 자동):** 바깥 줄 위 사수 → 밖의 적: 사선이 열린다(사수 칸 = 끝점). 안쪽 줄 · 안쪽 땅 → 밖: 바깥 줄이 가려 막힌다("방벽 위에 올라서야 사선이 열린다", "붙여 지으면 안쪽 줄은 쏠 수 없다" — 결정 6). 밖의 적 → 바깥 줄 위 수달: 열린다(대상 칸 = 끝점 — 맞교환, 결정 6 교전 구조). 밖의 적 → 안쪽 줄 · 안쪽 땅: 막힌다(안쪽 줄 = 안전한 통로).
  - 출처: `CMB-12`(world가 이 표로 격자를 채운다), 디렉터 `PR-W3-2A` 지시(지도 파생 · Dirty 갱신), `해석(PR-W3-2A 1A)`(지물 우선순위 · 표 구조 · 시야 차단·폭파 가능 분류) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — `grid.test.ts` GREEN) / `PR-S` S2 개정 — `1A`

#### 사선·엄폐·명중 (`CMB-10`~`17`)

- **`CMB-10` 사선(LOS)** — 사격자 타일 `S`에서 대상 타일 `T`로 그은 **정수 Bresenham 직선**(전 팔분면 표준형: `dx = |x₁ − x₀|`, `dy = −|y₁ − y₀|`, `err = dx + dy`, `e2 = 2·err`, `e2 ≥ dy`면 `x` 이동, `e2 ≤ dx`면 `y` 이동 — 같은 단계에 둘 다면 대각 이동) 위의 **양 끝을 뺀 칸** 중 하나라도 `blocksSight`이면 사선이 막힌다. `S = T`이거나 인접 칸이면 중간 칸이 없어 항상 열린다. 직선은 `S → T` 방향으로만 정의한다(역방향과 다를 수 있음 — 사격자 기준).
  - 출처: `GDD §4-2`(사선), `해석(PR-W3-1)`(Bresenham 표준형·끝점 제외·사격자 기준 방향) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `traceSightLine`·`hasLineOfSight`)
- **`CMB-11` 유효 엄폐율 (방향성)** — 대상 `T`가 사격자 `S`에게 받는 유효 엄폐율 `c`:
  1. `d(S, T) ≤ pointBlankMaxTiles [T 2]`이면 **`c = 0`**(초근접 1~2타일 엄폐 무효).
  2. 아니면 `c = max(앞칸 엄폐, 선 칸 엄폐)` — **앞칸** = `CMB-10` 직선에서 `T` 바로 앞 칸(사격자 쪽 이웃, `S`가 아닐 때만)의 `cover`, **선 칸** = `T` 자신의 `standCover`(~~사격 단상~~ **`PR-S` S2: 방벽 위** — `CMB-05`). 겹쳐 더하지 않는다(비중첩 — v0.6 `stacksWithFrontCover: false`).
  - 출처: `GDD §4-1`(유효 엄폐·초근접 무효), v0.6 표(`closeRangeNullify`·`directional`), `해석(PR-W3-1)`(앞칸 = Bresenham 마지막 직전 칸 · 두 원천 `max`) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `getEffectiveCover`)
- **`CMB-12` 엄폐 수치표** — `combatConfig.cover`: 방호 토낭 `[T 0.45 (0.45~0.50)]` · 강화 방호벽 `[T 0.60]` · 사격 단상 `[T 0.25]`(선 칸 엄폐) + 명중 보너스 `[T 0.15]`(`× 1.15`) · 전투 잔해 `[T 0.40 (0.35~0.45)]` · 가구 `[T 0.25 (0.25~0.30)]` · 야생 나무 `[T 0.30]` · 구문명 폐허 `[T 0.45]`. `world`가 이 표로 `CombatGrid.cover`·`standCover`·`standAccuracyBonus`를 채운다(`PR-W3-2`).
  - **`PR-S` S2 개정 (2026-12-14, `OQ-336` 결정 8 · 작업 메시지 Y):** 사격 단상은 지웠다. `combatConfig.cover.platform` `[T 0.25]` · `platformAccuracyBonus` `[T 0.15]`는 **이름 · 값을 그대로 두고 뜻만 "방벽 위(서는 자리)"로 바꾼다** — 방벽 위가 사격 단상의 엄폐 · 명중 보너스를 **임시로** 이어받는다. 결정 6의 방벽 이점 묶음(아군 명중 · 적 명중 저하 · 아래로 쏨 피해 · 100% 엄폐 숨기 등)은 **S3에서 다시 정한다**(`[T]`, PR 본문 해석 목록).
  - 출처: `OQ-317`(잔해 35~45%·가구 저엄폐), 디렉터 `PR-W3-1` 지시(토낭 0.45~0.50 · 방호벽 0.60 · 단상 0.25 + 명중 +15% · 가구 0.25~0.30), v0.6 표(나무·폐허) · 상태: ✅ 설정 (`combatConfig.cover`) · 격자 생성은 `PR-W3-2` / `PR-S` S2 개정 — `1A`
- **`CMB-13` 명목 명중률 `p`** — 사격 가능(`d ≤ rangeTiles` 그리고 `CMB-10` 사선 열림)일 때:
  1. **기본값 `base(d)` (3구간 앵커 선형 보간):** 무기 `accuracy = { pointBlank, near, nearTiles, far }`, 사거리 `R`, `D₀ = pointBlankMaxTiles`.
     - `d ≤ D₀` → `pointBlank`
     - `D₀ < d < nearTiles` → `pointBlank`에서 `near`로 선형 보간 (`t = (d − D₀) / (nearTiles − D₀)`)
     - `nearTiles ≤ d ≤ R` → `near`에서 `far`로 선형 보간 (`t = (d − nearTiles) / (R − nearTiles)`)
     - 설정 전제: `R > D₀`인 무기는 `D₀ < nearTiles < R`. `R ≤ D₀`(비상 타격)이면 항상 `pointBlank`.
  2. **합연산:** 무기 `usesShootingSkill`이면 `+ (사격 레벨 − skillBaselineLevel [T 5]) × skillAccuracyPerLevel [T 0.02]`(`%p`). 비상 타격은 스킬 무관(`OQ-310` 고정 스탯). **[개편 R1 추가]** `− injuryAccuracyPenalty`(`%p` — 시야 손상 `HLT-51` `effect.vision.accuracy`, 그 밖 0. berserker 전투 중이면 0 — `HLT-47`). 비상 타격에도 적용한다.
  3. **곱연산:** `× (1 + standAccuracyBonus[S])`(~~사격 단상~~ **`PR-S` S2: 방벽 위**) `× 연막 배율(CMB-14)` ~~`× (1 − 통증 명중 감소)`(`HLT-25` `painPenalty.accuracy`)~~(개편 R1로 삭제 — 통증은 사기 전용, SSOT Q5-3) `× (1 − 교란 명중 감소)`(`CMB-52`, 교란 중일 때).
  4. **클램프** `[0, 1]`.
  - 사격 불가(사거리 밖 또는 사선 막힘)면 `p = 0`이고 사격하지 않는다(`CMB-17`).
  - 출처: `OQ-301`(3구간 앵커 + 선형 보간, 사격 5레벨 기준), `GDD §4-1`(단상 +15%·연막·통증 −10%), `ARCH-11`, `해석(PR-W3-1)`(스킬 `%p` 합연산·나머지 곱연산·교란 `−30%` = `× 0.70` — `OQ-320` 남은 세부 결정) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `computeHitChance`)
- **`CMB-14` 연막 판정** — 연막 영역 `{ center, radius, expiresAtTick }`은 `tick < expiresAtTick`이고 `d(center, 칸) ≤ radius`인 칸을 덮는다. 사격자 칸이 연막 안이면 `× (1 − fromSmokeAccuracyPenalty [T 0.15])`, 아니고 대상 칸이 연막 안이면 `× (1 − intoSmokeAccuracyPenalty [T 0.50])`, 둘 다 아니면 `× 1`. 직선이 연막을 스치기만 하는 경우는 보지 않는다.
  - 출처: `GDD §4-1`(연막 −50% 외부→내부 / −15%), v0.6 표(`accuracyIntoSmoke`·`accuracyFromSmoke`), `해석(PR-W3-1)`(내부→내부 = 사격자 기준 −15% · 끝점만 판정) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `isTileInSmoke`·`getSmokeAccuracyMultiplier`)
- **`CMB-15` 명중 판정** — `combat` 스트림 `nextFloat()` **발당 정확히 1회**:
  - **정착민(플레이어 진영), PRD ON:** `AST-21` `P(m) = min(1, C(p) × (m + 1))`, `f < P(m)`이면 명중. 명중 → `m = 0`, 빗나감 → `m + 1`. `C(p)`는 `[0, p]` 이분 탐색 `prd.solveIterations [F 64]`회(수학 상수 — `AST` §5 기대값 보존).
  - **정착민, PRD OFF(`AST-07`):** `f < p`, `m = 0` 유지.
  - **적:** `f < p`(`AST-23`), 카운터 없음.
  - `p = 0` → 항상 빗나감, `p = 1` → 항상 명중 — 어느 쪽이든 난수 1회 소비.
  - 출처: `OQ-302`, [`assist.md`](assist.md) `AST-20`~`23`(구현 위치 = `src/sim/combat/prd.ts` — `해석(PR-W3-1)`: `src/sim/assist` 신설은 자석 조준과 함께 `PR-W3-3`) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `solvePrdConstant`·`rollHitOutcome`)
- ~~**`CMB-16` 부위 추첨**~~ **[개편 R1로 삭제 — 5부위 폐지, 중상은 `HLT-43` 가중 추첨]** — 명중하면 `combat` 스트림에서 `nextWeighted` 1회로 부위를 뽑는다. 가중치 = `healthConfig.parts[부위].hitWeight`의 **`exposed` 열(유효 엄폐율 `c = 0`) / `covered` 열(`c > 0`)**, 순서 `BODY_PART_IDS`(눈·머리·몸통·팔·다리). 양 진영 모두 순수 추첨(PRD 없음). 유효 엄폐 시 치명 부위 완화(머리 10% → 4%, 눈 5% → 1%)는 이 열 전환으로 나온다.
  - 출처: `OQ-006`·`HLT-24`(비율 `healthConfig`, 추첨 `CMB`, 재추첨 없음), `AST-20` · 상태: ~~✅ 구현 (`PR-W3-1` 2단계, `rollHitPart`)~~ 개편 R1로 삭제
- **`CMB-17` 사격 1발 해석 `resolveShot`** — 순서: ① 거리·사거리·사선 → 사격 불가면 `{ fired: false }`, 난수 소비 0, PRD 카운터 불변 ② 유효 엄폐(`CMB-11`) ③ `p`(`CMB-13`) ④ 명중 판정(`CMB-15`) ⑤ 명중 시 ~~부위(`CMB-16`)~~ **중상 추첨값 `injuryRoll` = `combat` 스트림 `nextFloat()` 1회**(개편 R1 — 옛 부위 추첨 자리, 같은 소비 수) ⑥ 피해(`CMB-20`). 결과 피해 `{ amount, damageKind, healthKind, injuryRoll }`를 호출자(`world`·아레나)가 `applyDamage`(`HLT-42`)의 `HealthHit`으로 넘긴다(방어 = 대상 `ArmorProfile.slotPhysical`). 결과에 `shotResolved` 초안(`CMB-70`)을 담는다. 같은 입력·같은 `RngState`면 같은 결과(결정론), 입력 불변.
  - 출처: `OQ-302`(1발 = 명중 1회 · 부위 1회), `ARCH-05`·`12`, `해석(PR-W3-1)`(사격 불가 시 난수 미소비) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `resolveShot`)

- **`CMB-18` 사격 사이클 (월드·아레나 공통, `PR-W3-2A`)** — 전투원마다 `nextShotTick`(생성 시 0). 사격 가능한 전투원(정착민 = 징집 · 행동 가능 / 적 = `CMB-37` 사격 상태)이 `tick ≥ nextShotTick`이고 `CMB-38` 표적이 있으면 그 틱에 무기 `shotsPerCycle`발을 **연속으로** `resolveShot`(`CMB-17`)한다 — 발마다 사거리·사선·엄폐를 다시 보고, 표적이 죽거나 행동불능이 되면 남은 발은 쏘지 않는다(난수 소비 없음). 1발 이상 쐈으면 `nextShotTick = tick + cycleTicks` — **[개편 R1]** 사격자 `fireRatePenalty`(팔 골절 `HLT-51` `effect.arm.fireRate`, 그 밖 0)가 있으면 `cycleTicks' = max(1, round(cycleTicks / (1 − fireRatePenalty)))`. 표적이 없으면 `nextShotTick`은 그대로(다음 표적이 생긴 틱에 바로 쏜다). 같은 틱의 사격 순서 = 정착민(`colonistIds` 순) → 적(id 순). 피해는 쏜 즉시 적용한다(같은 틱 뒤 사격자는 갱신된 상태를 본다). 탄약 소비는 3주차에 없다(무제한 — `CMB-20` 탄종 배율만). **예외: 재고 탄종**(`stocked`, `PR-W3-3B` EMP탄 — `CMB-27`)은 월드 공용 재고에서 쏜 만큼 빠진다(`world.md` `WLD-135`).
  - 출처: `CMB-17`·`24`(사이클 · 연사), 디렉터 `PR-W3-2A` 지시(사격 CMB-17), `해석(PR-W3-2A 1A)`(사이클 시작 틱 연사 · 표적 사망 시 중단 · 사격 순서 · 탄약 무제한) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — `fsm.test.ts` GREEN)

#### 피해·방어·3속성·무기 (`CMB-20`~`27`)

- **`CMB-20` 피해 공식 (명중 1발)** —
  `피해 = 기본 피해 × 탄종 피해 배율 × (1 − c × (1 − 무기 엄폐 무시)) × K / (K + max(0, 방어 × (1 − 관통))) × 거인 배율`
  - `c` = 유효 엄폐율(`CMB-11`), `K = armorConstant [T 100]`, `관통 = min(penetrationCap [T 0.60], 무기 관통 + 탄종 관통 보너스)`, 방어 = ~~맞은 부위·~~피해 트랙의 방어(`CMB-21` — 개편 R1: 장착 방어구 전부의 합), 거인 배율 = 대상이 거인이면 무기 `giantMultiplier`, 아니면 1. 파쇄(`× (1 − 파쇄)`)는 2막 무기와 함께 — 3주차 계약에 없다.
  - 탄약을 쓰지 않는 무기(`ammoPerShot = 0`, 비상 타격)는 탄종 보정을 받지 않는다(배율 1·보너스 0).
  - 출처: `GDD §4-1` 단일 피해 공식(v0.6 표 `damageFormula`), `OQ-302`('× 명중' = 1/0), `해석(PR-W3-1)`(엄폐 무시는 피해 감쇄에만 — 부위 열 전환은 `c` 그대로) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `computeHitDamage`)
- **`CMB-21` 방어 2트랙 · ~~부위 방어~~ 단순 합산 (개편 R1 개정)** — 피해 트랙: `physical` → **물리 방어**, `thermal` → **열 차폐**, `emp` → 트랙 없음(`CMB-22`). ~~부위 방어 = 그 부위를 덮는 방어구들의 해당 트랙 값 합(`computeArmorByPart`). 방어구 `covers`: 몸 방어구 = 몸통·팔·다리, 헬멧 = 머리·눈.~~ **방어 프로필 `computeArmorProfile(armor, config)`** = `{ defense: 트랙마다 장착 방어구 전부의 값 합, slotPhysical: { body: 몸 슬롯 물리 방어 합, helmet: 헬멧 슬롯 물리 방어 합 } }`. 방어구 `slot`: `body`(작업복·경량 방어구) · `helmet`(경량 헬멧). `slotPhysical`은 중상 가중치 경감(`HLT-43`)에만 쓴다.
  - **개편 R1 출처:** SSOT Q5-1 "방어구 = 방탄복 + 헬멧 단순 합산", Q5-2 "중상 가중치 × 25/(25 + 해당 슬롯 방어도)" · `해석(R1)`(슬롯 방어도 = 물리 트랙)
  - 출처: 디렉터 `PR-W3-1` 지시(방어 2트랙), v0.6 표(`armor.covers`·물리/에너지 2값), `해석(PR-W3-1)`(v0.6 `energy` 트랙 = 열 차폐로 이름 변경, 합산) · 상태: ✅ 구현 (`PR-W3-1` 2단계, ~~`computeArmorByPart`~~ `computeArmorProfile`(개편 R1 `1B`)·`getDefenseTrack`)
- **`CMB-22` 3속성 · EMP 태그 판정** — 피해 종류 `DamageKind` = `physical`(물리) · `thermal`(열) · `emp`(전자기).
  - **건강 피해 종류:** `physical → 'physical'`, `thermal → 'burn'`(`OQ-318`: 출혈 0 · 지혈 유지 — `HLT` 1B), `emp → 없음`.
  - **EMP 태그 판정 `resolveEmpEffect(tags)`** — 우선순위 `empShield → 'immune'`(은색 EMP 차폐) > `shield → 'shieldDamage'`(방어막) > `machine → 'machineDamage'`(정화 기계) > `bio → 'disrupt'`(생체: **HP 피해 없음 · 장비 교란만**). 3주차 대상은 전부 `bio`이며 `shieldDamage`·`machineDamage`·`immune`의 수치는 2막.
  - `emp` 명중의 HP 피해는 3주차 계약에서 항상 0이다(`bio` 대상).
  - 출처: 디렉터 `PR-W3-1` 지시(3속성 · EMP 태그 판정 생체/기계/방어막/EMP 차폐), `OQ-318`, `해석(PR-W3-1)`(태그 우선순위 · 생체 = 교란만) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `getHealthDamageKind`·`resolveEmpEffect`)
- **`CMB-23` 4주차·2막 훅 예약 (규칙 없음, 자리만)** — ① 열연화(4주차, `OQ-319` — 냉각수 명중 시 해제, `AST-05` 조준 경고) ② 방어막·은색 EMP 차폐(2막 — `CMB-22` 태그만 정의) ③ 수렵소총 직선 2명 확정 관통(4주차 `OQ-331`) ④ 초합금탄·파쇄·자동 탄종 정책(2막·4주차 `OQ-401`) ⑤ 고압 냉각수·궤도 빔·중계기 교란/IFF(`OQ-320` — 3주차는 방전 펄스만). 이 PR의 타입·설정은 위 항목을 **넣지 않는다**(미사용 계약 금지 — 안티패턴 8).
  - 출처: 디렉터 `PR-W3-1` 지시(4주차 열연화·2막 방어막/은색 EMP 차폐 훅 자리 예약) · 상태: 예약
- **`CMB-24` 3주차 무기 레지스트리 · 비상 타격** — `combatConfig.weapons`(모두 물리): 호신용 권총 `pistol` · 표준 카빈 `carbine` · 수렵용 소총 `huntingRifle` · 적 전용 기관단총 `smg`(돌격 계열 초근접 — `OQ-327`) · 비상 타격 `emergencyStrike`(근접무기 대체 — `OQ-310`). 수치는 §6.
  - **비상 타격 선택 `selectAttackWeapon(weapon, ammoStock)`:** 무기의 `ammoPerShot > 0`이고 탄약 재고 `< ammoPerShot`이면 `emergencyStrike`, 아니면 그 무기. 비상 타격 = 사거리 `[T 1.5]`타일(8방향 인접), 고정 스탯(스킬 무관), 광란 붕괴의 아군 공격도 같은 스탯(`OQ-310`).
  - 출처: `OQ-310`(권총 = 돌격 열 · 물리 · 관통 0 · 탄약 1/발, 비상 타격 1타일 물리 고정), `OQ-327`(돌격 초근접 = 산탄총/기관단총), 디렉터 `PR-W3-1` 지시(근접무기 삭제) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `selectAttackWeapon` · 레지스트리 `combatConfig.weapons`)
- **`CMB-25` 공용 탄종 스왑** — `combatConfig.ammo`: 표준탄 `standard`(관통 +0, 피해 ×1.0) · 철갑탄 `armorPiercing`(관통 **+0.20 `%p`**, 피해 ×1.0) · EMP탄 `emp`(`PR-W3-3B` — `CMB-27`). 탄종은 사격자 스냅샷의 `ammo`로 고르며(수동 스왑 Command는 `PR-W3-2`), 자동 사용 정책(`OQ-401`)은 4주차, 초합금탄은 2막.
  - 출처: v0.6 표(`ammo`), 디렉터 `PR-W3-1` 지시(표준·철갑, 초합금 2막) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `computeHitDamage` 탄종 보정) · 수동 스왑 Command는 `PR-W3-2`
- **`CMB-26` 3주차 방어구 레지스트리** — `combatConfig.armor`: 작업복 `workwear`(T1, 0/0) · 경량 방어구 `lightArmor`(T2, 물리 `[T 25]`/열 `[T 10]`) · 경량 헬멧 `lightHelmet`(T2, `[T 25]`/`[T 10]`). 무게 디버프(작업·이동)는 `world` 수정자(`PR-W3-2`). **[개편 R1]** 각 방어구에 슬롯 `slot`(`workwear`·`lightArmor` = `body`, `lightHelmet` = `helmet`)을 둔다(`covers` 삭제).
  - 출처: v0.6 표, `research.md`(`t2BasicArmor` 경량 방어구·헬멧) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `combatConfig.armor` → ~~`computeArmorByPart`~~ `computeArmorProfile` — 개편 R1) · 무게 디버프는 `PR-W3-2`
- **`CMB-27` EMP탄 (`PR-W3-3B`)** — 세 번째 공용 탄종 `emp`: 피해 배율 `[T 0.55]` · 관통 보너스 `[T 0]` · **명중 시 교란** · **재고 탄종**.
  - **탄종 표 필드 (모든 탄종):** `disruptTicks`(명중 1발의 교란 틱, 0 = 없음) · `stocked`(`true` = 월드 공용 재고에서 쏜다, `false` = 무제한). 표준탄·철갑탄 = `0`·`false`.
  - **명중 교란 `getAmmoHitDisruptTicks(weapon, ammo, tags, config)`:** 무기가 탄약을 쓰고(`ammoPerShot > 0` — 비상 타격 제외, `CMB-20`과 같은 기준) 대상 태그 판정(`CMB-22`)이 `'disrupt'`(3주차 = `bio` 전부)이면 탄종 `disruptTicks`, 아니면 0.
  - **적용:** 명중한 발마다(`CMB-18`, 월드·아레나 공통) 대상 적의 `disruptedUntilTick = extendDisruption(기존, tick, d)` = `max(기존, tick + d)`(`d ≤ 0`이면 그대로) — 펄스 교란(`CMB-52`)과 같은 필드·같은 비중첩 갱신이고, 명중 감소는 `CMB-52`의 `accuracyPenalty`를 그대로 쓴다. `applyDisruption`(`CMB-52`)은 `extendDisruption(…, disruption.durationTicks)`와 같다.
  - **교란 시간:** `disruptTicks [T 15]` = `Math.round(1.5 실시간초 × ticksPerRealSecond1x 10)`(`combatConfig.test.ts`가 `SIM_CONFIG`로 고정 — `src/data` 설정 간 import 금지 때문).
  - **재고:** 재고·폴백·자동 복귀·거부 사유는 월드 규칙(`world.md` `WLD-135`) — 전투 코어는 탄종 표만 읽는다.
  - 출처: 디렉터 `PR-W3-3B` 지시 C(「EMP탄 `damageMultiplier` 0.55 · `penetrationBonus` 0 · 명중 시 생체 대상 `Math.round(1.5 × ticksPerSecond)`틱 교란 · `resolveEmpEffect`·`disruptedUntilTick` 재사용」), `CMB-22`·`52`, `해석(PR-W3-3B)`(탄종 표에 `disruptTicks`·`stocked` 필드 · 탄약 쓰는 무기만 · 펄스 교란과 같은 필드·명중 감소 공유) · 상태: ✅ 구현 (`PR-W3-3B`)

#### 1막 적 로스터 · 사기 · 압박 (`CMB-30`~`36`)

- **`CMB-30` 1막 적 로스터** — `combatConfig.enemies`(전부 `bio` 인간, ~~5부위 `HLT-21`~~ 단일 HP `HLT-49` — 개편 R1):
  | id | 계열 | 무기 | 퇴각 규칙 | 지휘병 | 비고 |
  |---|---|---|---|---|---|
  | `vagrantRaider` | 사격 | 권총 | **개별**(~~`HLT-21`~~ `HLT-49` 부랑 60%) | — | 1막 극초반 부랑 약탈자 |
  | `raiderAssault` | 돌격 | 기관단총 | 웨이브 | — | 돌격병 |
  | `raiderShooter` | 사격 | 카빈 | 웨이브 | — | 약탈 소총수 |
  | `raiderSupport` | 지원 | 권총 | 웨이브 | — | 지원 효과는 ⚠ 미결(`OQ-332`) |
  | `raiderCommander` | 지원 | 권총 | 웨이브 | ✅ | 지원 변형 지휘병 — 일부 웨이브 한정(`STY`) · **경량 방어구·헬멧 · `healthScale` 1.6**(`PR-W3-3B` `OQ-334` 1차 튜닝) |
  - 각 행: `line`·`weapon`·`ammo`·`armor`·`shootingLevel`·`baseEhp [T 95]`·`healthScale`(3주차 1 — 지휘병만 `[T 1.6]`(`PR-W3-3B` `OQ-334` — 지휘병 Δ 목표 띠), 중장 약탈자 `[T 2.5]`는 1막 후반 로스터에서)·`tags`·`retreat`·`commander`·`threatRank`(`AST-16`, 클수록 위협 높음).
  - 출처: 디렉터 `PR-W3-1` 지시(부랑 + 돌격·사격·지원 3계열 + 지원 변형 지휘병), `OQ-309`·`327`·`330`, `HLT-21`, `해석(PR-W3-1)`(계열별 무기·레벨·위협 순위 초기값 — §6) · 상태: ✅ 설정 (`combatConfig.enemies`) · 아레나 전투원 생성에서 사용(`CMB-71`)
- **`CMB-31` 잔여 eHP · 전투력** — 적 1명 잔여 eHP = 살아 있으면 ~~`baseEhp × max(0, 1 − 통증 점수 / 극심 통증 임계)`~~ **`baseEhp × clamp(hp / maxHp, 0, 1)`**(개편 R1 — 그 적의 배율 적용 `maxHp`), 죽었으면 0. ~~통증 점수·임계는 그 적의 (배율 적용) `HealthConfig` 기준(`HLT-08`).~~ 웨이브 전투력 = 생존 적 잔여 eHP 합. 아군 전투력 = 행동 가능 정착민 수 × `colonistBaseEhp [T 95]`.
  - 출처: `OQ-305`(전투력 = 잔여 eHP 합 · 아군 = 행동 가능 수 × 기준 eHP), v0.6 근거(eHP 95 = 극심 통증 / 엄폐 가중 통증), `해석(PR-W3-1)`(잔여 eHP = 통증 진행도 — 1B 기준안) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `getRemainingEhp`)
- **`CMB-32` 웨이브 사기 · 퇴각** — `WaveMoraleState`(습격 시작 시 `initialPower = Σ baseEhp`). 사상 손실 `= 1 − 현재 전투력 / initialPower`, 지휘병 손실 `= 처치한 지휘병 수 × commanderKillMoraleLoss [T 0.20 (0.20~0.25)]`(`%p`), 사기 손실 `= min(1, 사상 + 지휘병)`. **사기 손실 `≥ retreatMoraleLoss [F 0.60]`이면 퇴각**(`retreat = 'wave'`인 적 전원). 부랑 약탈자는 개별 규칙(~~`HLT-21`~~ `HLT-49` `shouldVagrantRetreat` — 개편 R1: `hp ≤ maxHp × (1 − 0.6)`)으로도 퇴각한다(둘 중 먼저).
  - 출처: `OQ-305`(사기 60% 손실 · 잔여 eHP 손실 = 사기 손실 기준안), `OQ-330` 개정(−20~25%), `해석(PR-W3-1)`(지휘병 손실 = `%p` 합산 · 지휘병마다 1회) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `evaluateWaveMorale`)
- **`CMB-33` 지휘병 처치** — 지휘병(`commander: true`)이 죽으면 그 id를 `commanderKillIds`에 1회만 기록하고 `commanderKilled` 초안(`moraleLossAdded = commanderKillMoraleLoss`)을 낸다. 이미 기록된 id·지휘병이 아닌 적이면 변화 없음·초안 없음.
  - 출처: `OQ-330` 개정, `BALANCE_BENCH` §5 · 상태: ✅ 구현 (`PR-W3-1` 2단계, `recordCommanderKill`)
- **`CMB-34` 자동 소탕** — 웨이브 전투력 `<` 아군 전투력 × `mopUpPowerRatio [F 0.30]`(미만, 경계 제외)이면 자동 소탕. 행동 가능 정착민 0명이면 소탕하지 않는다.
  - 출처: `UX-12`(남은 적 전투력 < 아군 30%), `OQ-305` · 상태: ✅ 구현 (`PR-W3-1` 2단계, `shouldAutoMopUp`)
- **`CMB-35` 습격 결과** — 습격 종료 시(종료 시점 판정은 `world`) 결과 = 퇴각이 한 번이라도 발동했으면 `'retreated'`, 아니면 자동 소탕이 발동했으면 `'moppedUp'`, 아니면 `'repelled'`(격퇴).
  - 출처: `BALANCE_BENCH` §5(결과 격퇴/퇴각/소탕), `해석(PR-W3-1)`(우선순위) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `decideRaidOutcome`)
- **`CMB-36` 적 압박** — 적마다 `noTargetTicks`. 매 틱: 사거리 안에 사선이 열린 적대 대상(`CMB-10`·`13` 사격 가능)이 있으면 `0`으로 리셋하고 전진하지 않는다. 없으면 `+1`, `≥ pressure.noTargetTicks [F 60]`(6 실시간초)이 되면 그 틱에 **전진 1회 발동**하고 `0`으로 리셋. 전진 경로 = 흐름장(`PTH-08`) `nextTile`을 최대 `pressure.advanceTiles [F 2]`번 따라간 칸들(목표·도달 불가 `-1`에서 멈춤). 전진 중 사격 가능 대상이 생기면 남은 전진을 버리고 사격한다(`world` FSM — `PR-W3-2`).
  - 출처: `OQ-328`(6초 → 2타일, 6초 = 60틱, 2타일 = 흐름장 2칸), `해석(PR-W3-1)`(리셋 = 대상 확보 또는 전진 발동 · 전진 중 대상 생기면 정지·사격) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `stepEnemyPressure`·`planPressureAdvance`·`hasShootableTarget`)

- **`CMB-37` 적 FSM (`ARCH-07`, `PR-W3-2A`)** — 적 상태 `EnemyAiState` = `approach`(접근) · `skirmish`(교전) · `assault`(압박 전진) · `retreat`(퇴각, 종결). 2막 `siege`는 예약. 전이는 순수 함수 `decideEnemyState(input, config)`가 정한다(입력: 현재 상태 · 사격 가능 표적 유무 `CMB-36` · 압박 상태 · 퇴각 여부 · 남은 전진 경로). 판정 순서(먼저 맞는 것):
  1. 퇴각 조건(웨이브 퇴각 `CMB-32` 발동 + 그 적의 `retreat = 'wave'`, 또는 개별 퇴각 ~~`HLT-21`~~ `HLT-49` 부랑 60%) → `retreat`.
  2. 사격 가능 표적 있음 → `skirmish`(사격 `CMB-18`, 압박 리셋 `CMB-36`).
  3. `assault`이고 남은 전진 경로가 있음 → `assault`(경로 1칸씩 이동).
  4. `approach`이고 접근 흐름장에 다음 칸이 있음 → `approach`(흐름장 이동). **개편 R8 정정:** 흐름장 끝(해치 목표 칸 도달 · 도달 불가)에 선 `approach`는 5번으로 간다 — 전에는 표적 없이 해치 옆에서 영원히 서 있어 습격이 끝나지 않았다(35일 배치 시뮬에서 발견: 4방위 습격이 방어선 반대편으로 들어와 해치에 닿으면 징집된 정착민이 교전 없이 탈진).
  5. 그 밖(`skirmish`·경로가 끝난 `assault`) → `stepEnemyPressure`(`CMB-36`): 발동하면 `planPressureAdvance`로 최대 2칸 경로를 얻어 `assault`, 아니면 `skirmish`(제자리). **개편 R8 사냥(월드):** 퇴각이 아닌 적이 접근 흐름장 끝(해치 목표 칸 도달 · 도달 불가)에 서면 `pressure.hunting = true`가 붙고(어느 상태로 도착했든 — R8 독립 검수 B1: 표적을 봤다가 놓친 `skirmish`·`assault` 적도) 살아 있는 동안 유지된다(퇴각하면 지운다). 사냥 중인 적의 압박 전진은 매번 **행동 가능하고 숨지 않은 정착민 칸을 목표로 한 흐름장**(같은 적 돌파 비용 격자 `CMB-46`)으로 최대 `pressure.advanceTiles`칸을 간다 — 보이는 정착민이 없으면 빈 경로(제자리, 해치로 되돌아가지 않음). 그 흐름장은 전투 길찾기 캐시(`combatNav.huntFlow`)에 목표 칸 집합·만든 틱과 함께 남겨, 집합이 같거나 만든 뒤 실시간 단계(`world.realtime.ticksPerStep`) 안이면 다시 쓴다(움직이는 정착민 때문에 집합이 매 틱 바뀌어 매번 다시 만들면 틱 성능 게이트를 넘었다 — 새 수치 없음, 기존 실시간 단계 주기)(지속 플래그가 없으면 사냥 2칸 뒤 다음 압박이 해치로 끌고 와 제자리를 오갔다 — 실측). 가는 길의 지물은 `CMB-47`대로 공격한다. 새 수치 없음(`pressure.noTargetTicks`·`advanceTiles` 그대로). 해석: SSOT·명세에 "해치 도달 뒤" 행동이 없어 정한 규칙 — "닿으면 퇴각"은 방어하지 않을수록 유리한 꼼수가 되므로, 기존 압박 전진의 목표만 정착민으로 바꿨다.
  - **이동:** 정착민과 같은 이동 규칙으로 흐름장(`PTH-08`) 다음 칸으로 간다 — 틱당 진척 = `movement.baseTilesPerTick × movement.gaitMultiplier.run × 들어갈 칸의 타일 이동 배율`(`WLD-30`). **`PR-GAIT` 적 대칭 뛰기(`OQ-335` 결정 2):** 적의 이동 상태(`approach` 접근 · `assault` 압박 전진 · `retreat` 퇴각)는 **모두 정착민 뛰기와 같은 배율**이다 — 정착민만 뛰면 징집자가 적과 거리를 계속 벌리며 쏘는 무한 카이팅(꼼수 방지 위반)이 생기고 2층 아레나에서 그 차이를 잡지 못한다. 적은 통증·이동 능력 감속을 쓰지 않는다(현행 유지 — 적은 행동불능 = 사망). 둔중한 적(2막 거인·중장 등)의 개체별 속도 배율은 예약(로스터 필드 — 3주차 없음). 목표 = 정문 기준 칸(`WLD-133`, 없으면 쉘터 해치). `breachRequired`(`CMB-40`)이면 **폭파 흐름장**(폭파 가능 칸을 통행 가능으로 본 격자의 흐름장)을 따르고, 다음 칸이 **통행 불가** 폭파 가능 칸이면 그 칸에 4방향 인접한 상태에서 `planContactBreach`(`CMB-42`)를 시도한다(통행 가능한 폭파 가능 칸 = 토낭은 그냥 넘어간다 — `CMB-42` 접촉 칸 조건).
  - **퇴각:** 출구 흐름장(목표 = 협곡 입구 `canyon.entranceTiles`, 없는 지도는 동쪽 가장자리 통행 가능 칸)을 따라 이동하고, 출구 칸에 닿으면 지도에서 **이탈**(제거, 사망 아님). 퇴각 중에도 사격하지 않는다.
  - **`PR-R` 개정 (2026-12-13) — 이동 · 돌파:** 위 이동 문단의 `breachRequired` · 폭파 흐름장 · `planContactBreach` 문장은 **폐지**한다(`CMB-40`~`42` 🗑). 대신:
    - 접근 · 압박 전진 · 퇴각은 모두 **적 돌파 비용 격자**(`CMB-46`)의 흐름장 1장씩(접근 = 목표 칸, 출구 = 스폰 칸)을 따른다. 목표 칸 = **쉘터 해치의 4방향 이웃 중 적 격자에서 통행 가능한 칸**(`MAP-74` 적 `open` 또는 `breakable` — 해치 4방을 벽으로 막아도 목표가 비지 않는다, 정문 폐지 — [`world.md`](world.md) `WLD-133` 개정).
    - 이동할 다음 칸(흐름장 `nextTile` 또는 전진 경로 첫 칸)이 **현재 지도에서** 적 `breakable`(`MAP-74`)이면 그 칸에 들어가지 않고 **그 칸의 지물을 공격**한다(`CMB-47`). FSM 상태는 바뀌지 않는다(새 상태 없음 — 접근 · 전진 · 퇴각 중 어느 상태든 같은 규칙). 퇴각 중 구조물 공격은 '사격'이 아니다(퇴각 중 사격 금지와 별개 — 해석).
    - 판정 순서는 그대로다: 사격 가능 표적이 있으면 `skirmish`(사격)가 구조물 공격보다 먼저다(`CMB-37` 2).
  - **행동불능·사망:** 적은 ~~행동불능 = 사망(`HLT-21`)~~ `hp ≤ 0` = 즉사(`HLT-49`, 개편 R1)이므로 즉시 제거하고 시신 대신 전리품을 떨군다(`WLD-131`).
  - 출처: `ARCH-07`(FSM + Utility · 판별 유니온 · 순수 함수), `CMB-32`·`36`·`40`~`42`, 디렉터 `PR-W3-2A` 지시(흐름장 접근 · 사격 · 압박 6초 → 2타일 · 접촉식 3칸 폭파 · 사기 60%·지휘병 처치 퇴각), `해석(PR-W3-2A 1A)`(4상태 · 판정 순서 · 퇴각 중 사격 없음 · 이탈 = 제거 · 폭파 흐름장) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — `fsm.test.ts` GREEN) / 적 대칭 뛰기: `OQ-335` 결정 2 · 계약·RED 테스트 (`PR-GAIT` `1B` — 진척 = `getGaitTilesPerTick('run', movement) × 칸 속도`) — 구현 2단계
- **`CMB-38` 표적 선택 (Utility, `PR-W3-2A`)** — `selectTarget(shooter, candidates, grid, config, policy = 'nearest')`(연막은 명중률만 깎고 사선을 막지 않으므로 인자에서 뺀다 — `CMB-14`, `1B` 보정): 후보 = 적대 진영 · 생존 · 행동불능 아님 · 사격 가능(`d ≤ rangeTiles`, `CMB-10` 사선 열림). `nearest` = 거리 `d` 최소, 동률이면 입력 순서 앞. 아레나 벤치 정책(`BNC-22`) `prioritizeCommander` = 후보에 지휘병이 있으면 지휘병 중 최근접, `ignoreCommander` = 지휘병을 후보에서 뺌. 월드 정착민·적은 `nearest`(자석 조준 `AST-16`은 UI 포커스 — `PR-W3-3`).
  - 출처: `ARCH-07`(Utility 점수 = 순수 함수), `BALANCE_BENCH` §4(지휘병 Δ), `해석(PR-W3-2A 1A)`(최근접 · 입력 순서 동률 · 벤치 정책 3종) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — `fsm.test.ts` GREEN)

#### 꼼수 방지 B안 (`CMB-40`~`44`)

> **🗑 `PR-R` 폐지 (2026-12-13, [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 5):** 아래 `CMB-40` · `41` · `42`는 **폐지**한다 — 코드 · 설정(`combat.breach.minPassageWidth` · `detonationWidth`) · 이벤트(`breachDetonated`)를 지운다. 대체 = 구조물 체력 · 적 돌파(`CMB-45`~`48`). 본문은 이력으로 남긴다. 유지: `CMB-43` 전투 잔해 · `CMB-44` 피격 수리 잠금.

- **~~`CMB-40` 폭 3칸 경로 판정~~ 🗑 폐지 (`PR-R`)** — `wideRouteExists(grid, sources, goals, config)`: 칸 `i`가 **넓은 칸** ⟺ `i`를 중심으로 한 `w × w`(`w = breach.minPassageWidth [F 3]`, 홀수) 정사각형의 모든 칸이 통행 가능(격자 밖 칸은 통행 가능으로 본다 — 적은 맵 밖에서 들어온다). 넓은 칸만 4방향(`상 → 좌 → 우 → 하`)으로 이어, 넓은 출발 칸(`sources` 중 넓은 칸)에서 넓은 목표 칸(`goals` 중 넓은 칸)에 닿으면 `true`. 출발·목표 중 넓은 칸이 하나도 없으면 `false`.
  - `breachRequired = !wideRouteExists(...)`: 적 진입 칸(`CanyonMeta.entranceTiles`)에서 정문 앞 반원(`CMB-60`) 개방 칸까지 **폭 3칸 이상의 길이 없으면**(완전 차단 또는 폭 3칸 미만 협소화) 접촉 폭파가 허용된다. 출발·목표 집합은 `world`가 정한다(`PR-W3-2`).
  - 출처: `OQ-317`(실제 경로 차단 또는 3칸 미만 협소화일 때만), `OQ-306`·PR #3 열림 연산 후보, `해석(PR-W3-1)`(침식 = `w × w` 전부 통행 · 격자 밖 = 통행 · 웨이브 단위 판정) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `wideRouteExists`)
- **~~`CMB-41` 1칸 미끼 기둥~~ 🗑 폐지 (`PR-R` — 돌아갈 수 있는 기둥은 돌파 비용 때문에 자연히 돌아간다, `CMB-46`)** — 폭파 가능 칸 `W`의 8방향 이웃이 **모두 격자 안이고 통행 가능**하면 미끼 기둥이다(돌아갈 수 있는 홀로 선 1칸). 미끼 기둥은 접촉해도 폭파하지 않는다.
  - 출처: `OQ-317`(1칸 미끼 기둥 무시), `해석(PR-W3-1)`(정의 = 8이웃 전부 통행) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `isBaitPillar`)
- **~~`CMB-42` 접촉식 3칸 동시 폭파~~ 🗑 폐지 (`PR-R` — 구조물 공격 `CMB-47`로 대체)** — `planContactBreach`: 적 칸 `E`와 **4방향 인접**한 칸 `W`가 `breachable`이고 **통행 불가**(`passable[W] = 0` — `PR-W3-2A` 2단계 보정: 통행 가능한 토낭은 접촉 대상이 아니다)이며, `breachRequired`이며, `W`가 미끼 기둥이 아니면 폭파 칸 = `W`를 중심으로 접근 방향에 **수직인 축**의 `breach.detonationWidth [F 3]`칸(`W ± (w − 1) / 2` — `w = 3`이면 `E`가 위·아래일 때 `(x−1, y)·(x, y)·(x+1, y)`, 좌·우일 때 `(x, y−1)·(x, y)·(x, y+1)`) 중 격자 안이고 `breachable`인 칸(row-major 오름차순 — **통행 가능한 토낭도 포함**되어 함께 파괴된다, 디렉터 2026-12-09). 조건 불충족이면 `[]`. 결과가 비지 않으면 `breachDetonated` 초안. 쿨다운은 두지 않는다(폭파된 칸은 사라짐).
  - 출처: `OQ-317`(접촉식 3칸 폭파 · 2026-12-09 토낭 폭파 포함 개정), `해석(PR-W3-1)`(수직 축 3칸 · `breachable`만 · 폭파 담당 = 모든 적 · 쿨다운 없음), `해석(PR-W3-2A 2단계)`(접촉 칸 = 통행 불가 — 토낭 폭파 포함의 귀결) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `planContactBreach`) · 접촉 칸 통행 불가 조건은 `PR-W3-2A` 2단계 보정 (`grid.test.ts` › sandbag in a breach)
- **`CMB-43` 전투 잔해** — **(`PR-R` 개정: 체력이 0이 되어 파괴된 구조물 · 설비가 차지하던 칸 전부 — [`map.md`](map.md) `MAP-71`. 아래 '폭파' 문구는 이력)** 전투(폭파·피해)로 파괴된 플레이어 구조물 칸은 **전투 잔해**가 된다(폭파 결과의 `debrisTiles` = 폭파 칸). 잔해 엄폐 = `cover.debris`(`CMB-12`). **`PR-W3-2A`:** 지도 표현 = 자연 오브젝트 `debris`(`MAP-57` — 통행 가능). 폭파 칸의 플레이어 구조물(`building` 레이어)·설비는 환급 없이 사라지고 그 칸에 `debris`가 놓인다(바닥·지붕·전선 레이어는 유지). **유지·철거 (디렉터 2026-12-09, `OQ-317` 개정 — 해석 #29 변경):** 잔해는 습격이 끝나도 **자동 소멸하지 않고 남는다**(다음 습격에도 양쪽에 엄폐). 습격 진행 중에는 철거하지 않고(전투 중 철거 금지 유지), **비전투 시 정착민이 해체 지정(`deconstruct`)으로 수동 철거**한다 — **환급 없음**(`MAP-57`, `WLD-131`).
  - 출처: `OQ-317`(2026-12-09 개정 — 유지 · 수동 철거), 디렉터 `/grill-me` 2026-12-09 · 상태: ✅ 구현 (`PR-W3-1` 2단계, 폭파 결과 `debrisTiles`) · 지도 반영·유지·수동 철거는 `PR-W3-2A`(`MAP-57`·`WLD-131`), `해석(PR-W3-2A 1A)`(통행 가능 · 환급 없음 · 아래 레이어 유지)
- **`CMB-44` 피격 수리 잠금** — 구조물이 마지막으로 피격된 틱 `h`가 있으면 `tick − h < repairLock.ticks [T 40 (30~50)]`(3~5 실시간초) 동안 수리할 수 없다(`h`가 없으면 잠금 없음). 막힌 수리 시도는 `repairBlockedByCombat` 초안(`unlockAtTick = h + ticks`).
  - 출처: `OQ-317`(3~5초), `BALANCE_BENCH` §5 · 상태: ✅ 구현 (`PR-W3-1` 2단계, `isRepairLockedByCombat`·`createRepairBlockedEvent`)

#### 구조물 체력 · 적 돌파 (`CMB-45`~`48`, `PR-R` 2026-12-13)

> [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 5(모든 건물 체력 · 일반 벽은 쉽게 부서지고 방어력이 거의 없음 · 방벽만 체력이 매우 높음 — 방벽 · 성문 수치는 S2) · 디렉터 메시지 R(돌파 방식 추천안). 체력 상태 · 피해 적용 · 파괴 · 진영별 칸 분류는 [`map.md`](map.md) `MAP-70`~`74`, 적 격자 원칙은 `PTH-12`.

- **`CMB-45` 구조물 체력 (전투 쪽 규칙)** — 체력 지물(`MAP-70`: `building` 레이어 구조물 · 완공 설비)은 최대 체력(`buildConfig` `maxHp` `[T]`)과 현재 체력을 가진다. 전투에서 현재 체력은 **적의 구조물 공격(`CMB-47`)으로만** 줄고(`CMB-48`), 0 이하가 되면 **파괴**되어 그 칸들이 전투 잔해가 된다(`MAP-71` → `CMB-43` 유지 — 환급 없음).
  - **일반 벽**은 체력이 낮고 **구조물 방어가 없다**(피해를 그대로 받는다 — "방어력이 거의 없다"). 구조물 방어 · 재료 단계는 S2 방벽에서 정한다.
  - 출처: `OQ-336` 결정 5, `해석(PR-R 1A)`(구조물 방어 없음 — 방벽 이점은 S2) · 상태: `1B`, 2단계
- **`CMB-46` 적 돌파 비용 격자 `buildEnemyPathGrid(grid, openCost, config)`** → `PathGrid`(`PTH-12` 적 격자):
  - `passable[i]` = 적이 그냥 지나가는 칸(`enemyBreakMaxHp[i] = 0`이고 `grid.passable[i]`) **또는** 부숴야 지나가는 칸(`enemyBreakMaxHp[i] > 0`). 그 밖(자연 암석 등)은 통행 불가.
  - `moveCost[i]` = 그냥 지나가는 칸은 `openCost[i]`(월드 = 이동 그래프 `nav.moveCost` = `1 / tileSpeed`, 아레나 = 1), 부숴야 지나가는 칸은 **돌파 비용 `1 + enemyBreakMaxHp[i] × breach.costPerHp [T 0.1]`**(1 = 부순 뒤 그 칸에 들어가는 한 걸음). `exitBlocked` = 없음(`PR-R` — S2에서 방벽 "바깥에서 오르기 불가"를 적에게도 채움). **`PR-S` S2 해석: 적 격자의 `exitBlocked`는 비워 둔다** — 방벽 · 성문은 적에게 `breakable`(`MAP-74`)이라 적은 방벽 위로 오르지 않고 **부순 뒤 잔해 칸으로** 지나간다. 그래서 "적은 바깥에서 오를 수 없다"가 방향 비트 없이 이미 성립한다(정착민 격자만 [`map.md`](map.md) `MAP-80`).
  - **최대 체력으로 센다(현재 체력 아님 — 해석 c):** ① 흐름장은 저장하지 않는 파생 캐시라 지도에서 다시 만들어도 같아야 한다(왕복 결정론 `WLD-83`) ② 공격할 때마다 흐름장을 다시 만들지 않는다(`ARCH-09` — 지물이 생기거나 사라질 때만, `dirtyFlags.nav`) ③ 공격 중에 목표 칸이 바뀌지 않는다.
  - **귀결(별도 규칙 없음):** 돌아가는 길이 돌파 비용보다 싸면 돌아가고(1칸 기둥 = +2칸이라 돌아감 — 옛 미끼 기둥 `CMB-41`이 자연히 나옴), 길이 막혔거나 너무 멀면 **가장 싸게 뚫리는 곳**(체력 낮은 문 · 가구 · 벽)으로 간다. 폭 3칸 판정은 없다.
  - **결정론:** 막힌 적이 고르는 칸 = 흐름장 `nextTile`(`PTH-08` — 동률은 `상 → 좌 → 우 → 하`). 모든 적이 같은 흐름장을 따르므로 같은 돌파 지점으로 모인다(같은 칸 겹침 허용 — `WLD-131`).
  - **`costPerHp` 초기값 근거:** 적 뛰기 속도 `0.25 × 1.3 = 0.325`칸/틱 ÷ 기준 적 3명(기관단총 · 카빈 · 권총)의 구조물 피해 합 ≈ `3.14`/틱(`CMB-47` `structureDamage` · 사이클) ≈ `0.10` — "그 구조물을 부수는 동안 걸을 수 있는 칸 수"를 돌파 비용으로 본다. 벽 300 → 약 31칸, 문 180 → 약 19칸.
  - 출처: 디렉터 메시지 R(추천안 — 부술 수 있는 칸 = 지나갈 수 있지만 체력 비례 추가 비용, 적에게만), `PTH-08`·`12`, `해석(PR-R 1A)`(c: 돌파 비용 공식 · 최대 체력 기준 · 결정론 고르는 순서 · 초기값 근거) · 상태: `1B`, 2단계
- **`CMB-47` 적 구조물 공격** — 이동 상태(`approach` · `assault` · `retreat`)의 적이 이동할 다음 칸이 **현재 지도에서** 적 `breakable`(`MAP-74`)이면, 그 칸에 들어가지 않고(이동 진척 0) **4방향 인접한 제자리에서 그 칸의 지물을 공격**한다(`CMB-37` 개정).
  - **박자 = 사격 사이클(`CMB-18`):** `tick ≥ nextShotTick`이면 이번 사이클 피해 `= shotsPerCycle × weapon.structureDamage [T]`를 `damageStructureAt`(`MAP-71`)로 한 번에 적용하고 `nextShotTick = tick + cycleTicks`. **명중 판정 · 부위 · 엄폐 · 연막 · 교란 없음 · 난수 소비 없음**(붙어 서서 큰 물체를 때린다 — 해석 b). 사이클이 아니면 아무것도 하지 않는다(제자리 대기).
  - **피격 기록:** 공격한 칸의 `lastHitTickByTile[칸] = tick`(`CMB-44` 수리 잠금 — 설비는 공격한 그 칸).
  - **파괴:** 체력이 0 이하가 되면 지물이 사라지고 잔해(`CMB-43`) · `nav` · `room` · `power` 깃발(`MAP-71`). 부순 적은 **그 틱에 그 칸으로 들어가지 않는다**(같은 틱 6단계 재계산 — 지붕 붕괴 `WLD-152` 포함 — 과 다음 틱 ②의 격자 · 흐름장 갱신 뒤 진입 — 옛 폭파 해석과 같음). 같은 틱 **뒤 순서(id 순)의 적**은 현재 지도를 보므로 잔해 칸(그냥 지나가는 칸)으로 들어갈 수 있다.
  - **이벤트 초안:** 사이클마다 `structureAttacked { enemyId, tile, damage, hpLeft }`(`damage` = 실제 깎인 양 `applied`), 파괴되면 이어서 `structureDestroyed { enemyId, kind, tiles }`(`MAP-71` 결과).
  - **무기 `structureDamage`:** `combatConfig.weapons.<id>.structureDamage`(구조물 1발 피해, `[T]` 초기값 = 그 무기 기본 피해 — 권총 10 · 카빈 9 · 기관단총 6 · 수렵용 소총 32 · 비상 타격 5). 공성 병기의 큰 구조물 피해는 S3.
  - 출처: 디렉터 메시지 R(다음 칸이 구조물이면 멈춰 서서 공격 · 체력 0이면 잔해 · 계속 전진), `CMB-18`·`43`·`44`, `해석(PR-R 1A)`(b: 노린 공격만 · 명중 판정 없음 · 사이클 합산 · 무기별 구조물 피해 초기값 / c: 같은 틱 순서 / 퇴각 중에도 막히면 부숨) · 상태: `1B`, 2단계
- **`CMB-48` 구조물 피해 범위** — 구조물 체력은 **적이 그 구조물을 노려서 공격할 때(`CMB-47`)만** 깎인다. 빗나간 총알이 구조물을 맞히는 물리 판정은 없다 — 사격 · 엄폐 앞칸 피격 · 연막 · 펄스 · EMP탄은 구조물 체력을 바꾸지 않는다(엄폐 앞칸 피격은 지금처럼 수리 잠금 시각만 기록 — `CMB-44`, `WLD-132` ④).
  - **정착민은 자기 구조물을 쏘지 않는다:** 정착민 표적 후보는 적 전투원뿐이고(`CMB-38`), 구조물 공격 명령은 없다. 구조물을 없애려면 철거 지정(`MAP-24`)을 쓴다.
  - **해체 · 수리와의 관계:** 철거 지정 · 작업은 지금 규칙 그대로(손상 구조물 환급도 체력 비례 없음 — `MAP-26`). 손상 구조물 **수리는 습격이 없을 때만** 정착민 작업으로 한다([`world.md`](world.md) `WLD-151` — `OQ-336` 추가 결정 C "전투 중에는 방벽을 회복할 수단이 없다"), 습격 밖이라도 피격 수리 잠금(`CMB-44`) 동안은 하지 않는다.
  - S3 공성 병기 · 폭약 수레의 범위 피해는 S3에서 이 규칙에 더한다.
  - 출처: 디렉터 메시지 R(구조물 피해 = 노린 공격만 · 정착민은 자기 구조물을 쏘지 않음 · CMB-44 유지), `OQ-336` 추가 결정 C, `해석(PR-R 1A)`(b · d) · 상태: `1B`, 2단계

#### `[기지 지원]` · 개인 휴대품 (`CMB-50`~`53`)

- **`CMB-50` 축전기 방전 펄스 종류** — `support.pulses`: **약펄스** `weakPulse` = `[T 25 🔋]` · 반경 `[T 3]`타일 · 개별 냉각 `[T 150]`틱 / **강펄스** `strongPulse` = `[T 70 🔋]` · 반경 `[T 6]`타일 · 개별 냉각 `[T 450]`틱. 쿨타임은 종류별 독립(한쪽 사용이 다른 쪽을 막지 않음).
  - 출처: `OQ-320` 개정(고정 🔋·반경·장비별 물리 쿨타임), 디렉터 `PR-W3-1` 지시(짧은/긴 개별 쿨타임), `해석(PR-W3-1)`(냉각 150·450틱 초기값) · 상태: ✅ 설정 (`combatConfig.support.pulses`) · 발동은 `CMB-51`
- **`CMB-51` 펄스 발동 `activateDischargePulse`** — ① `tick < readyAtTick[kind]`이면 거부 `'coolingDown'`(방전 없음) ② `dischargeBatteriesForSupport(map, cost)`(`PWR-35` **직접 호출** — 이중 자원 금지 · 20% 예약 하한 · 부분 방전 금지) 실패면 그 사유(`'insufficientEnergy'`·`'invalidAmount'`)로 거부 ③ 성공이면 `readyAtTick[kind] = tick + cooldownTicks`, 대상 = 입력 순서대로 **적 진영 · 생존 · `d(center, 칸) ≤ radius`**, 각 대상에 `resolveEmpEffect`(`CMB-22`) — `'disrupt'`면 교란(`CMB-52`), 그 밖은 3주차 효과 없음. 결과에 새 `buildingsById`와 `baseSupportUsed` 초안(`spent`·`remainingAvailable` = `PWR-35` 결과 그대로). 아군은 반경 안에 있어도 영향 없음. 자동 발동 없음(`AST-06`).
  - 출처: `OQ-320`, `PWR-35`, `AST-06`·`11`, `BALANCE_BENCH` §5, `해석(PR-W3-1)`(거부 순서 · 아군 무영향) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `activateDischargePulse` — `PWR-35` 직접 호출)
- **`CMB-52` 장비 교란** — 교란 대상의 `disruptedUntilTick = max(기존, tick + disruption.durationTicks [T 30])`(3 실시간초, 비중첩 갱신). `tick < disruptedUntilTick`이면 그 사격자의 명중률 `× (1 − disruption.accuracyPenalty [T 0.30])`(`CMB-13`).
  - 출처: `OQ-320`(1막 인간 적 명중률 −30% · 3초), `ARCH-11` · 상태: ✅ 구현 (`PR-W3-1` 2단계, `applyDisruption`)
- **`CMB-53` 개인 연막 자동 반사** — 정착민 보조 칸 연막(`AST-06`, 개인 재고 — `🔋` 안 씀). 조건(모두): 이번 틱에 **명중 피격**됨 · 행동 불능 아님 · 연막 재고 `≥ 1` · 자기 칸이 이미 활성 연막 안이 아님 · 고급 설정 자동 반사 ON(`AST-07`). 성립하면 자기 칸 중심 반경 `personalSmoke.radius [F 2.5]`타일, 지속 `personalSmoke.durationTicks [F 60]`틱(6 실시간초)의 연막 영역을 만들고 재고 −1.
  - 출처: `AST-06`, `OQ-320`·`325`(비상 개인 연막), 디렉터 `PR-W3-1` 지시(6초 · 반경 2.5), `해석(PR-W3-1)`(발동 조건 — 피격·연막 중복 방지) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `shouldAutoDeploySmoke`·`createSmokeArea`)

#### 정문 (`CMB-60`)

> **🗑 `PR-R` 폐지 (2026-12-13, [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 5):** `CMB-60` · `61`을 폐지한다 — 코드(`gate.ts`) · 설정(`combat.gate`) · 정문 지정 Command(`setGate` · `clearGate`, [`world.md`](world.md) `WLD-133`) · 월드 상태 `combat.gate`를 지운다. 적 목표 = 쉘터 해치 이웃 칸. 본문은 이력으로 남긴다.

- **~~`CMB-60` 정문 9타일 반원~~ 🗑 폐지 (`PR-R`)** — 정문 기준 칸 `G`(개구부 중앙 타일)와 바깥 방향 `outward ∈ { up, left, right, down }`(맵 가장자리와 이어진 쪽 — 판정은 정문 1B)에 대해, 칸 `t`가 반원 안 ⟺ `d(G, t) ≤ gate.halfDiscRadius [F 9]` **그리고** `(t − G) · outward > 0`(바깥 반평면, 개구부 줄 자체는 제외). `listGateHalfDiscTiles`는 격자 안 칸만 row-major 오름차순. 개방률 40%·45칸·폭 3칸 통로·3걸음·우회 비율 검증은 정문 1B(`PR-W3-2`)에서 이 함수와 `CMB-40`을 조합한다.
  - 출처: `OQ-306`(유클리드 ≤ 9 · 바깥 반평면 · 중앙 타일 기준), `해석(PR-W3-1)`(경계 반평면 제외) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `isInGateHalfDisc`·`listGateHalfDiscTiles`)

- **~~`CMB-61` 정문 개방률 검증 (`PR-W3-2A`, `OQ-306`)~~ 🗑 폐지 (`PR-R`)** — `evaluateGate(grid, gate, config)` → `{ valid, openTiles, eligibleTiles, openRatio, reason }`. 정문 `gate = { tile, outward }`.
  1. 정문 칸이 격자 밖이거나 통행 불가면 `valid = false`, `reason = 'gateBlocked'`.
  2. **개방 칸(열림 연산):** 넓은 칸(`CMB-40` — `w × w` 전부 통행, 격자 밖 = 통행) 중 **맵 가장자리의 통행 가능 칸에서 넓은 칸으로만 4방향 연결된 성분**을 구하고, 그 성분을 `w × w`로 팽창(성분 칸마다 중심 `w × w` 정사각형의 격자 안 칸)한 집합 중 통행 가능한 칸. 즉 바깥에서 폭 `w` 이상의 길로 닿는 칸이다.
  3. 반원(`CMB-60` `listGateHalfDiscTiles`) 중 **대상 칸** = 반원 칸 − (통행 불가 ∧ 폭파 불가) 칸(자연 지형은 플레이어 책임이 아니다). `eligibleTiles` = 대상 칸 수, `openTiles` = 대상 칸 ∩ 개방 칸 수, `openRatio = openTiles / eligibleTiles`(대상 0칸이면 0).
  4. `valid` ⟺ `openRatio ≥ gate.minOpenRatio [F 0.40]` 그리고 `openTiles ≥ gate.minOpenTiles [F 45]`. 실패 사유 순서: `'gateBlocked'` → `'lowOpenRatio'` → `'fewOpenTiles'`. 성공이면 `reason = null`.
  - 폭 3칸 통로는 2(열림 연산)로 강제된다 — 바깥에서 폭 3칸 길이 없으면 개방 칸 0. GDD의 정면 10칸·3걸음·우회 비율 세부는 이 판정에 넣지 않는다([`OQ-306`](OPEN_QUESTIONS.md#oq-306) 잔여).
  - 출처: `OQ-306`(반원 개방률 40% · 45칸 · 폭 3칸 통로 · PR #3 열림 연산), 디렉터 `PR-W3-2A` 지시(정문 9타일 검증 완성), `해석(PR-W3-2A 1A)`(가장자리 출발 연결 성분 · 분모에서 자연 장애물 제외 · 사유 순서) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — `gate.test.ts` GREEN)

#### 측정 훅 · 2층 아레나 (`CMB-70`·`71`)

- **`CMB-70` 측정 훅 이벤트 (`CombatEventDraft`)** — `{ kind, payload }` 초안, 표시 문자열 금지(`ARCH-12`·`17`). `world`가 `tick`·`id`·`causeKey: 'combat'`를 붙인다(`PR-W3-2`).
  | kind | payload | 발행 규칙 |
  |---|---|---|
  | `raidStarted` | `raidId` · `enemyKinds`(웨이브 순서) | `CMB-71`·습격 시작 |
  | `raidEnded` | `raidId` · `outcome`(`CMB-35`) | 습격 종료 |
  | `commanderKilled` | `raidId` · `enemyId` · `moraleLossAdded` | `CMB-33` |
  | `baseSupportUsed` | `supportKind` · `spent` · `remainingAvailable` · `centerTile` · `affectedIds` | `CMB-51` 성공 |
  | ~~`breachDetonated`~~ 🗑 (`PR-R`) | ~~`enemyId` · `tiles`~~ | ~~`CMB-42` 비지 않은 결과~~ |
  | `structureAttacked` (`PR-R`) | `enemyId` · `tile` · `damage`(실제 깎인 양) · `hpLeft`(파괴면 0) | `CMB-47` 공격 사이클마다 |
  | `structureDestroyed` (`PR-R`) | `enemyId` · `kind`(구조물 · 설비 종류) · `tiles`(잔해가 된 칸, row-major) | `CMB-47` 체력 0 |
  | `shotResolved` | `shooterId` · `targetId` · `weapon` · `p` · `hit` · ~~`part`~~(개편 R1로 삭제) · `damage` · `prdStreak`(이번 발에 쓴 `m`, 적 = `null`) | `CMB-17` 발사한 발마다 |
  | `repairBlockedByCombat` | `tile` · `buildingId`(구조물 = `null`) · `unlockAtTick` | `CMB-44` |
  - 출처: [`BALANCE_BENCH.md`](../BALANCE_BENCH.md) §5(측정 훅 6종 이벤트), `ARCH-12` · 상태: ✅ 구현 (`PR-W3-1` 2단계 — 타입 + 각 규칙 함수가 초안 생성) · `world` 승격(`causeKey: 'combat'`)은 `PR-W3-2`
  - **`PR-R` 개정:** `breachDetonated`를 지우고 `structureAttacked` · `structureDestroyed`를 더한다. 화면 · 소리의 폭파 연출(`src/render/juice.ts` · `src/app/audioCues.ts`)과 문구(`src/ui/i18n`)는 `structureDestroyed`에 다시 잇는다(이벤트 이름이 바뀐 데 따른 최소 수정 — 메시지 R).
- **`CMB-71` 2층 전투 아레나 진입점 `createCombatArenaWorld(setup, deps)`** — 주입: `seed` · `raidId` · `map`(축전기 보유 — `PWR-35`) · `grid`(`CombatGrid`) · `startingEnergy`(시작 `🔋`) · `loadout`(장비 프리셋: 정착민별 id·칸·무기·탄종·방어구·사격 레벨·연막 재고) · `wave`(웨이브 구성: id·적 종류·칸).
  1. `rng = createRngStreams(seed).combat`(`WLD-03` — 같은 시드의 게임 월드와 같은 `combat` 스트림).
  2. **시작 `🔋` 주입:** 동작 축전기(역할 `battery`·켜짐·미고장 — `PWR-35`와 같은 집합)를 id 오름차순으로 채운다 — 각 축전기 `stored = min(capacity, 남은 양)`, 그 밖 동작 축전기는 `stored = 0`. `startingEnergy`가 유한수가 아니거나 `< 0` 또는 동작 축전기 용량 합 초과면 `RangeError`.
  3. 전투원 = 정착민(`loadout` 순서) 다음 적(`wave` 순서). 정착민: 진영 `colonist`, 만건강 `createHealthState(healthConfig)`, `prdStreak 0`. 적: 로스터(`CMB-30`)의 무기·탄종·방어구·레벨, 건강 = `healthScale ≠ 1`이면 `scaleHealthConfig` 적용 설정으로 만건강. 공통: `disruptedUntilTick 0`, `noTargetTicks 0`. id 중복이면 `RangeError`.
  4. `morale = { raidId, initialPower: Σ 적 baseEhp, commanderKillIds: [], retreatTriggered: false }`, `supportReadyAtTick` = 펄스 종류마다 0, `smokeAreas = []`, `tick = 0`, `events = [raidStarted]`.
  - 입력 불변·결정론. 틱 진행(`stepCombatArena`)·KPI 집계·CLI `sim:combat`은 `PR-W3-2` 이후(`BALANCE_BENCH` §1 ③).
  - 출처: `BALANCE_BENCH` §1 ①(시작 `🔋` 브릿지)·§5, `해석(PR-W3-1)`(축전기 id 순 채우기 · 전투원 순서 · 범위 밖 `RangeError`) · 상태: ✅ 구현 (`PR-W3-1` 2단계, `createCombatArenaWorld`) · 틱 진행·KPI·`sim:combat`은 `PR-W3-2A`(`CMB-72`·`73`, `BNC-20`~`24`)
- **`CMB-72` 아레나 틱 진행 `stepCombatArena(state, options, deps)` (`PR-W3-2A`)** — 1틱을 진행하고 `{ state, timeline }`(새 실행 상태 · 이 틱의 타임라인 항목)을 돌려준다(입력 불변). 실행 상태는 `createCombatArenaRunState(world, options, deps)`로 만든다(적 `aiState = 'approach'`, 정착민 `null`, `nextShotTick = 0`). 아레나 전투원은 실행 상태 `ArenaCombatantRuntime`(`aiState` · `nextShotTick` · `advancePath` · `moveProgress` · `exited`)을 추가로 가진다(`createCombatArenaWorld` 결과에 덧붙이는 `CombatArenaRunState` — `CMB-71` 계약 불변). 순서(월드 전투 파이프라인 `WLD-132`와 같은 의미):
  1. 펄스 계획(`options.pulsePlan`의 `{ tick, kind, center }`)이 이 틱이면 `activateDischargePulse`(`CMB-51`).
  2. ~~폭파로 격자가 바뀌었으면 격자·`breachRequired`·흐름장 재계산(`CMB-05`·`40`).~~ **(`PR-R`) 구조물 파괴로 격자가 바뀌었으면 적 돌파 비용 격자(`CMB-46`, `openCost` = 1) · 흐름장(접근 · 출구) 재계산.**
  3. 적 FSM(`CMB-37`) — 이동·압박·~~폭파~~ **구조물 공격(`CMB-47`, `PR-R`)**. **아레나 구조물 체력 (`PR-R` 해석):** 아레나에는 `MapState` 구조물이 없으므로 실행 상태에 희소 기록 `structureHp: Record<string, number>`(key = 칸, 없으면 `grid.enemyBreakMaxHp[칸]`)을 두고, **칸마다 따로** 체력을 센다(아레나 격자는 설비 묶음을 모른다 — 벤치 배치는 1칸 구조물뿐). 0 이하면 그 1칸을 잔해 행(`grid.objects.debris`)으로 바꾼다. 아레나의 `structureDestroyed.kind`는 **`'wall'`로 고정**한다(아레나는 지도 구조물을 모르고 칸별 최대 체력만 안다 — 집계 `CMB-73`은 개수만 센다, `PR-R 1B` 해석). 적의 틱당 이동 진척 = `options.tilesPerTick`(아레나 바닥은 타일 배율을 보지 않는다 — 현행 유지). 벤치 아레나는 `tilesPerTick = movement.baseTilesPerTick × movement.gaitMultiplier.run`으로 월드 적 이동(`CMB-37` 뛰기)과 맞춘다(`BALANCE_BENCH` `BNC-20`, `PR-GAIT`). **아레나 정착민은 자기 칸에 고정**(이동·의료 없음 — 사격·연막만).
  4. 사격(`CMB-18`, 표적 정책 `options.targetPolicy`) → 연막 자동 반사(`CMB-53`, 이번 틱 명중 피격자).
  5. 출혈(`advanceHealth`, `h = 1 / options.ticksPerGameHour` — 아레나 옵션으로 받는다, `1B` 보정 · **개편 R1:** `env = { faction, rest: 'none' }` — 아레나는 회복 없음) → 건강 평가(**개편 R1:** `context.downed = false` — 아레나에는 래치가 없고 지혈도 없어, 물리 피해로 다운한 정착민은 출혈 중이라 `hp ≤ 0`에 머문다. `해석(R1)`) → 사기·지휘병·소탕(`CMB-32`~`34`) → 종료 판정.
  6. 이벤트 초안을 타임라인 `{ tick, event }`에 덧붙이고 `tick + 1`. 아레나 전용 표식 `CombatArenaMark`(전투 이벤트 종류가 아님)도 같은 타임라인에 넣는다: `combatantDown { id, faction, dead }`(이 틱에 행동불능·사망으로 바뀐 전투원 — `CMB-73` 처치·쓰러짐·TTK의 입력) · `enemyExited { id }`(퇴각 중 `options.exitTiles`에 닿아 판에서 빠진 적). `1B` 보정(계약 `CombatArenaTimelineEntry`).
  - **종료:** 적이 모두 사망·이탈 → `decideRaidOutcome`(`CMB-35`), 정착민이 모두 행동불능·사망 → `'defeated'`, `tick ≥ options.maxTicks` → `'timeout'`. 결과 타입 `CombatArenaOutcome = RaidOutcome | 'defeated' | 'timeout'`. `runCombatArena(setup, options, deps)` = 생성 후 종료까지 반복 → `CombatArenaRun { final, timeline, outcome, ticks }`.
  - 출처: `BALANCE_BENCH` §1 ③(2층 전투 아레나 독립 진행), 디렉터 `PR-W3-2A` 지시(`createCombatArenaWorld` 위 `stepCombatArena`·`runCombatArena`), `해석(PR-W3-2A 1A)`(정착민 고정 · 펄스 스크립트 · 종료 3종 · 실행 상태 분리) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — `arenaRun.test.ts` GREEN)
  - **`PR-R` 개정:** 실행 상태의 `breachRequired`를 지우고 `structureHp`를 더한다. `options.entranceTiles`는 폭 판정이 없어져 쓰지 않는다(계약에서 제거 — `1B`). 적 격자 진입 비용은 아레나 바닥 규칙대로 1(`CMB-46` `openCost`).
- **`CMB-73` 아레나 실행 요약 `summarizeCombatArenaRun(run, config)` (`PR-W3-2A`)** — 타임라인만 읽는 순수 집계: 교전 틱(첫 `shotResolved` ~ 종료) · 평균 TTK(적 사망 틱 − 그 적이 처음 피격된 틱의 평균) · 아군 총 피해 · 쓰러짐 수 · 처치 수 · 이탈 수 · `🔋` 소비(`baseSupportUsed.spent` 합) · 펄스 효율(교란한 적 수 × `disruption.durationTicks` / `🔋`, 펄스 종류별) · ~~폭파 수~~ **구조물 파괴 수(`structureDestroyed` 수, `PR-R`)** · 결과. `BNC-21` KPI의 입력이다.
  - 출처: `BALANCE_BENCH` §4·§5(측정 훅 → KPI), `해석(PR-W3-2A 1A)`(지표 정의) · 상태: ✅ 구현 (`PR-W3-2A` 2단계 — `arenaRun.test.ts` GREEN)

### 4-2. 틱 파이프라인 위치 (`ARCH-06`)

| 함수 | 단계 (1~6) | 주기 | 비고 |
|---|---|---|---|
| `activateDischargePulse` (`CMB-51`) | 1 | `[기지 지원]` Command 시 | `PWR-35` 방전 포함 |
| ~~`wideRouteExists` → `breachRequired` (`CMB-40`)~~ 🗑 `PR-R` | — | — | 폐지 |
| `buildEnemyPathGrid` → 접근 · 출구 흐름장 (`CMB-46`, `PR-R`) | 2 | Dirty(`nav`) 시 | `buildCombatGrid` 다음 |
| `stepEnemyPressure`·`hasShootableTarget` (`CMB-36`) | 3 | 매 틱(적마다) | 적 AI 전이 부품 |
| `shouldAutoDeploySmoke` (`CMB-53`) | 3 | 매 틱 | 직전 틱 피격 기준 — `world` 결정 |
| ~~`planContactBreach` (`CMB-42`)~~ 🗑 `PR-R` | — | — | 폐지 |
| 적 구조물 공격 → `damageStructureAt` (`CMB-47`·`MAP-71`, `PR-R`) | 3 | 이동할 다음 칸이 부술 칸일 때 · 사이클마다 | 적 FSM 이동 자리에서(이동 대신). 파괴 → Dirty → 다음 틱 2단계 |
| `resolveShot` (`CMB-17`) | 4 | 사격 1발마다 | 피해 적용은 같은 단계 `HLT` |
| `recordCommanderKill`·`evaluateWaveMorale`·`shouldAutoMopUp` (`CMB-32`~`34`) | 5 | 매 틱 (건강 평가 뒤) | 사망 판정 후 |
| `decideRaidOutcome` (`CMB-35`) | 5 | 습격 종료 시 | |
| `CombatEventDraft` 승격 | 6 | 매 틱 | `world` |
| `buildCombatGrid` (`CMB-05`) | 2 | Dirty(`nav`) 시 | `PR-W3-2A` — 흐름장보다 먼저 |
| `decideEnemyState`·`selectTarget` (`CMB-37`·`38`) | 3 | 매 틱(적마다) | `PR-W3-2A` |
| 사격 사이클 (`CMB-18`) | 4 | 매 틱 | `PR-W3-2A` — 정착민 → 적 순 |
| ~~`evaluateGate` (`CMB-61`)~~ 🗑 `PR-R` | — | — | 폐지(정문 지정 Command 폐지) |

### 4-3. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 초근접(`d ≤ 2`) + 앞칸 방호벽 | 유효 엄폐 0 (초근접 우선) | `CMB-11` 1 |
| 앞칸 엄폐 + 단상 위 | 둘 중 큰 값 1개 | `CMB-11` 2 |
| 사격자·대상 모두 연막 안 | 사격자 기준 `−15%`만 | `CMB-14` |
| 사거리 밖 또는 사선 막힘 | 사격 안 함, 난수 미소비 | `CMB-17` |
| 같은 틱 지휘병 사망 + 사상 손실로 60% 도달 | 지휘병 손실까지 합산해 판정(한 번에) | `CMB-32`·`33` |
| 퇴각과 자동 소탕이 둘 다 발동한 습격 | 결과 `retreated` | `CMB-35` |
| 펄스 쿨타임 중 + `🔋` 부족 | `coolingDown` (쿨타임 먼저) | `CMB-51` |
| 교란 중 재교란 | 만료 틱 `max` (누적 없음) | `CMB-52` |
| ~~`breachRequired` 아님~~ 🗑 `PR-R` | ~~접촉해도 폭파 없음~~ | ~~`CMB-42`~~ |
| (`PR-R`) 다음 칸이 부술 칸 + 사격 가능 표적 있음 | 사격(`skirmish`) 먼저, 구조물 공격 안 함 | `CMB-37` 2 · `CMB-47` |
| (`PR-R`) 같은 틱 두 적이 같은 칸 공격 | id 순. 앞 적이 부수면 그 적은 그 틱에 들어가지 않고, 뒤 적은 잔해 칸으로 들어갈 수 있음(현재 지도) | `CMB-47` |
| (`PR-R`) 돌아가는 길 추가 비용 = 돌파 비용 | 흐름장 동률 규칙(`상 → 좌 → 우 → 하`)대로 | `CMB-46`, `PTH-08` |
| 압박 타이머 도달 틱에 대상 생김 | 대상 우선 → 리셋, 전진 없음 | `CMB-36` |

### 4-x. 개편 R0 (2026-12-15)

- **토낭 삭제** — 구조물 `sandbag`이 없어지므로 엄폐 표 `CoverKind`·`combatConfig.cover`·`tileTraits.structures`에서 `sandbag`을 지운다(내부 2차 엄폐물은 `barricade` 1종, [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q9-4). 전등 `lamp`·식탁 `table`의 가구 엄폐 항목도 함께 지운다. 습격 출발 칸은 사방 외곽(`WLD-169`).

## 5. 수식

```
d(a, b)        = √((xa − xb)² + (ya − yb)²)                                (타일)
base(d)        = 3구간 선형 보간 (CMB-13 1)
p              = clamp01( (base(d) + skill) × (1 + standBonus[S]) × smoke × (1 − pain) × (1 − disrupt) )
skill          = usesShootingSkill ? (level − skillBaselineLevel) × skillAccuracyPerLevel : 0
P_PRD(m)       = min(1, C(p) × (m + 1))                                    (AST-21)
피해           = base × ammoMult × (1 − c × (1 − coverIgnore)) × K / (K + max(0, def × (1 − pen))) × giant
pen            = min(penetrationCap, weapon.penetration + ammo.penetrationBonus)
잔여 eHP       = alive ? baseEhp × max(0, 1 − painPoints / painExtreme) : 0
사기 손실      = min(1, (1 − power / initialPower) + kills × commanderKillMoraleLoss)
퇴각           = 사기 손실 ≥ retreatMoraleLoss
소탕           = actionable > 0 ∧ power < actionable × colonistBaseEhp × mopUpPowerRatio
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 출처 / 비고 |
|---|---|---|---|---|---|
| 초근접 상한 | `[T 2]` | 2 | 타일 | `combat.pointBlankMaxTiles` | `OQ-301` 1~2타일 |
| 사격 기준 레벨 | `[F 5]` | 5 | 레벨 | `combat.accuracy.skillBaselineLevel` | `OQ-301` |
| 레벨당 명중 | `[T 0.02]` | 0.02 | `%p`/레벨 | `combat.accuracy.skillAccuracyPerLevel` | 1B 후보 |
| 방어 상수 `K` | `[T 100]` | 100 | — | `combat.damage.armorConstant` | v0.6 표 |
| 관통 상한 | `[T 0.60]` | 0.60 | 비율 | `combat.damage.penetrationCap` | v0.6 표 |
| 연막 (외부→내부 / 내부) | `[T 0.50]` / `[T 0.15]` | 0.50 / 0.15 | 명중 감소 | `combat.smoke.*` | `GDD §4-1` |
| 엄폐 (토낭·방호벽·단상·잔해·가구·나무·폐허) | `[T]` | 0.45 · 0.60 · 0.25 · 0.40 · 0.25 · 0.30 · 0.45 | 비율 | `combat.cover.*` | `CMB-12` |
| 단상 명중 보너스 | `[T 0.15]` | 0.15 | `×(1+x)` | `combat.cover.platformAccuracyBonus` | `GDD §4-1` +15% |
| PRD 이분 탐색 | `[F 64]` | 64 | 회 | `combat.prd.solveIterations` | 수학 상수 |
| 권총 | `[T]` | 피해 10 × 1발 · 14틱 · 사거리 12 · 관통 0 · 탄 1 · 앵커 0.85 / 0.85 @5 / 0.70 | — | `combat.weapons.pistol` | GDD(10×1·1.4초·12) + v0.6 표 |
| 카빈 | `[T]` | 9 × 3발 · 22틱 · 18 · 0 · 1 · 0.90 / 0.90 @5 / 0.70 | — | `combat.weapons.carbine` | v0.6 표 · 사이클 2.2초(GDD v0.8 0.1초 단위) |
| 수렵용 소총 | `[T]` | 32 × 1발 · 40틱 · 30 · 0.35 · 2 · 0.375 / 0.75 @6 / 0.75 · 엄폐 무시 0.5 · 거인 ×2 | — | `combat.weapons.huntingRifle` | v0.6 표 |
| 기관단총(적) | `[T]` | 6 × 3발 · 15틱 · 8 · 0 · 1 · 0.85 / 0.75 @4 / 0.45 | — | `combat.weapons.smg` | 1B 후보 |
| 비상 타격 | `[T]` | 5 × 1발 · 15틱 · 1.5 · 0 · 탄 0 · 0.85 고정 · 스킬 무관 | — | `combat.weapons.emergencyStrike` | `OQ-310` `[T ?]` → 1B 후보 |
| 철갑탄 관통 보너스 | `[T 0.20]` | +0.20 | `%p` | `combat.ammo.armorPiercing.penetrationBonus` | v0.6 표 |
| EMP탄 | `[T]` | 피해 ×0.55 · 관통 +0 · 명중 교란 15틱 · 재고 탄종 | 배율 · `%p` · 틱 | `combat.ammo.emp` | 디렉터 `PR-W3-3B` 지시 C (`CMB-27`) |
| 지휘병 장갑 · 체력 배율 | `[T]` | 경량 방어구 + 경량 헬멧 · ×1.6 | — | `combat.enemies.raiderCommander.armor`·`healthScale` | `PR-W3-3B` `OQ-334` 1차 튜닝 (작업복 · ×1에서) |
| 경량 방어구·헬멧 | `[T]` | 물리 25 · 열 10 | 방어 | `combat.armor.*` | v0.6 표 |
| 적 기준 eHP / 정착민 기준 eHP | `[T 95]` | 95 | eHP | `combat.enemies.*.baseEhp` / `combat.morale.colonistBaseEhp` | `GDD §2-4` |
| 적 사격 레벨 (부랑·돌격·사격·지원·지휘) | `[T]` | 2 · 4 · 4 · 3 · 4 | 레벨 | `combat.enemies.*.shootingLevel` | 1B 후보 |
| 위협 순위 (부랑·돌격·사격·지원·지휘) | `[T]` | 1 · 4 · 3 · 1 · 2 | 순위(클수록 높음) | `combat.enemies.*.threatRank` | `AST-16` 1B 후보 |
| 퇴각 사기 손실 | `[F 0.60]` | 0.60 | 비율 | `combat.morale.retreatMoraleLoss` | `OQ-305` |
| 지휘병 처치 사기 | `[T 0.20 (0.20~0.25)]` | 0.20 | `%p` | `combat.morale.commanderKillMoraleLoss` | `OQ-330` |
| 자동 소탕 비율 | `[F 0.30]` | 0.30 | 비율 | `combat.morale.mopUpPowerRatio` | `UX-12` |
| 압박 대기 / 전진 | `[F 60]` / `[F 2]` | 60 / 2 | 틱 / 칸 | `combat.pressure.*` | `OQ-328` |
| ~~최소 통로 폭 / 폭파 폭~~ 🗑 `PR-R` | ~~`[F 3]` / `[F 3]`~~ | — | — | ~~`combat.breach.*`~~ | 폐지 |
| (`PR-R`) 돌파 비용 / 체력 1 | `[T 0.1]` | 0.1 | 진입 비용 / 체력 | `combat.breach.costPerHp` | `CMB-46` 근거: 적 뛰기 0.325칸/틱 ÷ 기준 3명 구조물 피해 ≈ 3.14/틱 |
| (`PR-R`) 무기 구조물 피해 (권총 · 카빈 · 기관단총 · 수렵용 소총 · 비상 타격) | `[T]` | 10 · 9 · 6 · 32 · 5 (= 기본 피해) | 체력 / 발 | `combat.weapons.<id>.structureDamage` | `CMB-47` |
| 수리 잠금 | `[T 40 (30~50)]` | 40 | 틱 | `combat.repairLock.ticks` | `OQ-317` 3~5초 |
| 약펄스 | `[T]` | 25 🔋 · 반경 3 · 냉각 150틱 | — | `combat.support.pulses.weakPulse` | `OQ-320` |
| 강펄스 | `[T]` | 70 🔋 · 반경 6 · 냉각 450틱 | — | `combat.support.pulses.strongPulse` | `OQ-320` |
| 장비 교란 | `[T 0.30]` · `[T 30]` | −30% · 30틱 | 명중 감소 · 틱 | `combat.support.disruption.*` | `OQ-320` 3초 |
| 개인 연막 | `[F 2.5]` · `[F 60]` | 반경 2.5 · 60틱 | 타일 · 틱 | `combat.personalSmoke.*` | 디렉터 `PR-W3-1` 6초 · 2.5 |
| ~~정문 반원 반경~~ 🗑 `PR-R` | ~~`[F 9]`~~ | — | — | ~~`combat.gate.halfDiscRadius`~~ | 폐지 |
| ~~정문 최소 개방률 / 최소 개방 칸 (`PR-W3-2A`)~~ 🗑 `PR-R` | ~~`[F 0.40]` / `[F 45]`~~ | — | — | ~~`combat.gate.*`~~ | 폐지 |
| 전투 격자 표 (`PR-W3-2A`) | 구조 | 지물 종류 → `{ blocksSight, cover, standPlatform, ~~breachable~~ }`(`PR-R`: `breachable` 열 삭제 — 체력은 `buildConfig`) | — | `combat.grid.structures` / `.buildings` / `.objects` | `CMB-05` |

## 7. 난수 사용처 (`ARCH-05`)

| 사용처 | 범위 | 분포 | 스트림 | 추첨 시점 | 근거 |
|---|---|---|---|---|---|
| 명중 판정 (정착민 PRD ON) | `0~1` → `P(m)` 비교 | 균등 | `combat` | 발사한 1발마다 1회 | `CMB-15`, `AST-21` |
| 명중 판정 (정착민 PRD OFF · 적) | `0~1` → `p` 비교 | 균등 | `combat` | 발사한 1발마다 1회 | `CMB-15`, `AST-23` |
| ~~부위 추첨~~ 중상 추첨값 (개편 R1) | ~~5부위~~ `[0, 1)` | ~~가중 추첨(`hitWeight` 열)~~ 균등 `nextFloat` — 쓰는 곳은 `HLT-43` | `combat` | 명중한 1발마다 1회 | `CMB-17`, `HLT-43` |

- 사격 불가(사거리 밖·사선 막힘)인 시도는 난수를 쓰지 않는다. 그 밖의 `CMB` 함수(엄폐·사기·압박·폭파·펄스·정문·아레나 생성)는 난수를 쓰지 않는다.
- **(`PR-R`)** 적 구조물 공격(`CMB-47`) · 돌파 비용 격자(`CMB-46`)는 난수를 쓰지 않는다(`combat` 스트림 소비 순서는 정착민 · 적 사격만으로 정해진다).

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 | 테스트 |
|---|---|---|---|
| 인접 칸 사격 | 사선 항상 열림, 유효 엄폐 0 | `CMB-10`·`11` | `sight.test.ts` |
| 정확히 `d = pointBlankMaxTiles` | 초근접(엄폐 0, `pointBlank`) | `CMB-11`·`13` | `sight.test.ts`, `accuracy.test.ts` |
| 정확히 `d = rangeTiles` | 사격 가능(`far`) | `CMB-13` | `accuracy.test.ts` |
| `p` 계산이 1 초과 / 0 미만 | 클램프 | `CMB-13` | `accuracy.test.ts` |
| `p = 0` / `p = 1` | 항상 빗나감 / 항상 명중, 난수 1회 | `CMB-15` | `prd.test.ts` |
| 연속 빗나감이 `⌈1/C⌉`에 도달 | 반드시 명중, `m = 0` | `AST-21` | `prd.test.ts` |
| 비상 타격에 철갑탄 | 탄종 무시 | `CMB-20` | `shot.test.ts` |
| 방어 0 / 관통 합 > 상한 | 배율 1 / 상한으로 자름 | `CMB-20` | `shot.test.ts` |
| 지휘병 같은 id 두 번 처치 기록 | 두 번째는 변화 없음 | `CMB-33` | `morale.test.ts` |
| 전투력 = 정확히 아군 × 30% | 소탕 안 함(미만만) | `CMB-34` | `morale.test.ts` |
| 흐름장 목표 칸에서 전진 | 전진 칸 없음(`[]`) | `CMB-36` | `pressure.test.ts` |
| ~~미끼 기둥 접촉~~ 🗑 `PR-R` | ~~폭파 없음~~ | ~~`CMB-41`~~ | — |
| (`PR-R`) 길 한가운데 1칸 벽(옛 미끼 기둥) | 돌아간다(+2칸 < 돌파 비용) — 공격 없음 | `CMB-46` | `1B` 신규 |
| (`PR-R`) 완전히 막힌 기지 · 문 1칸 + 나머지 벽 | 문 쪽 돌파 비용이 더 싸면 문을 부순다 | `CMB-46`·`47` | `1B` 신규 |
| (`PR-R`) 열린 길이 있음(돌아가는 추가 거리 < 돌파 비용) | 벽을 부수지 않고 돌아온다 | `CMB-46` | `1B` 신규 |
| (`PR-R`) 토낭 줄 | 적이 넘어간다(공격 대상 아님) | `CMB-47`, `MAP-74` | `1B` 신규 |
| ~~폭파 축 양옆이 자연 암반~~ 🗑 `PR-R` | ~~`W`만(자연 불파괴)~~ | ~~`CMB-03`·`42`~~ | — |
| 펄스 `🔋` 부족 | 거부, 맵·쿨타임 불변 | `CMB-51` | `support.test.ts` |
| ~~반원 경계 반평면(개구부 줄)~~ 🗑 `PR-R` | ~~제외~~ | ~~`CMB-60`~~ | — |
| 시작 `🔋` > 용량 합 | `RangeError` | `CMB-71` | `arena.test.ts` |
| 모든 함수 입력 | 불변 | `ARCH-03` | 각 테스트 |

## 9. 수용 테스트 목록

> `PR-W3-1` 1B RED 테스트. 2단계 구현 후 전부 GREEN이 완료 조건이다 — **2단계(2026-12-08) 완료: combat 131/131 GREEN**(1B RED 101건 전부 해소).

| 규칙 ID | 테스트 파일 | 상태 |
|---|---|---|
| `CMB-12`·`24`~`26`·`30`·`50`·§6 `[F]` | `combatConfig.test.ts` (설정 스펙 — 2단계 전에도 GREEN) | ✅ 설정 고정 |
| `CMB-10`·`11`·`14` | `sight.test.ts` | ✅ GREEN (2단계) |
| `CMB-13` | `accuracy.test.ts` | ✅ GREEN (2단계) |
| `CMB-15` (`AST-20`~`23`) | `prd.test.ts` | ✅ GREEN (2단계) |
| `CMB-16`·`17`·`20`~`22`·`24`·`25` | `shot.test.ts` | ✅ GREEN (2단계) |
| `CMB-31`~`35` | `morale.test.ts` | ✅ GREEN (2단계) |
| `CMB-36` | `pressure.test.ts` | ✅ GREEN (2단계) |
| ~~`CMB-40`~`42`~~ · `CMB-43`·`44` | `breach.test.ts` | ✅ GREEN (2단계) — **`PR-R`: `CMB-40`~`42` 테스트 삭제, `43`·`44` 유지(파일 정리는 `1B`)** |
| `CMB-50`~`53` | `support.test.ts` | ✅ GREEN (2단계) |
| ~~`CMB-60`~~ | ~~`gate.test.ts`~~ | 🗑 `PR-R` — 파일 삭제(`1B`) |
| `CMB-70`·`71` | `arena.test.ts` (+ 각 파일의 이벤트 초안 assertion) | ✅ GREEN (2단계) |
| `CMB-05` | `grid.test.ts` (`PR-W3-2A`) | ✅ GREEN (`PR-W3-2A` 2단계) |
| `CMB-18`·`37`·`38` | `fsm.test.ts` (`PR-W3-2A`) | ✅ GREEN (`PR-W3-2A` 2단계) |
| ~~`CMB-61`~~ | ~~`gate.test.ts` › `CMB-61 evaluateGate`~~ | 🗑 `PR-R` — 파일 삭제(`1B`) |
| `CMB-45`~`48` (`PR-R`) | `structureAttack.test.ts`(신규, `1B`가 확정) — 맞으면 체력이 깎이고 0이면 잔해 · 문 대 벽(더 싸게 뚫리는 곳) · 돌아가는 길이 있으면 부수지 않음 · 같은 시드 2번 = 같은 결과 · 사이클 박자 · 난수 미소비 · 정착민은 구조물을 쏘지 않음 · **회귀: `breachDetonated`가 더는 나오지 않음** | `1B` |
| `CMB-05`·`72`·`73` (`PR-R`) | `grid.test.ts` · `arenaRun.test.ts` — `enemyBreakMaxHp` 파생 · 아레나 구조물 공격 · 파괴 수 집계 | `1B` |
| `CMB-72`·`73` | `arenaRun.test.ts` (`PR-W3-2A`) | ✅ GREEN (`PR-W3-2A` 2단계) |
| `CMB-05`·`10`·`11`·`12` (`PR-S` S2) | `grid.test.ts` — 사격 단상 행 없음 · 방벽 행 = 시야 차단 + 서는 엄폐 · 명중 보너스 · 성문 행 = 시야 차단만 / `sight.test.ts` 또는 `grid.test.ts` — 바깥 줄 위 사수 ↔ 밖 적 사선 열림 · 안쪽 줄 · 안쪽 땅 → 밖 막힘 · 바깥 줄 위 대상 유효 엄폐 = `cover.platform` | `1B` |
| `ARCH-01` `CMB` 경계 | `src/arch.test.ts` | ✅ |

## 10. 미결 사항

| OQ | 요약 | 영향 규칙 |
|---|---|---|
| [`OQ-332`](OPEN_QUESTIONS.md#oq-332) (신규) | 지원 계열(지휘병 아닌 기본형)의 '지원' 효과 — 3주차 계약은 무기만, 효과 없음 | `CMB-30` |
| [`OQ-333`](OPEN_QUESTIONS.md#oq-333) (신규) | `PR-W3-1` 1B 초기값 후보 일괄 확인 — 스킬 `%p`/레벨, 기관단총·비상 타격 스탯, 적 사격 레벨·위협 순위, 펄스 냉각 150·450틱 | §6 |
| [`OQ-317`](OPEN_QUESTIONS.md#oq-317) | ~~잔해 통행·소멸·지도 표현~~(`PR-W3-2A` `CMB-43`·`MAP-57` — **✅ 디렉터 2026-12-09: 잔해 유지 · 비전투 수동 철거 · 토낭 폭파 포함**), '입구' 집합 = 협곡 입구 → 정문 반원(`WLD-133`) — **`PR-R`: `CMB-40`·`42` 폐지 · 정문 폐지** | `CMB-43` |
| (`PR-R`) **꼼수 관찰 항목** (새 규칙 없음 — 해석 h, 플레이테스트에서 지켜본다) | ① **1칸 미로 킬존:** 미로를 걷는 추가 거리가 벽 돌파 비용(약 31칸)보다 길면 적이 미로 벽을 부수고 직진한다 — "일반 벽은 쉽게 부서진다"로 **긴 미로는 자연히 막힌다**. 짧은 미로(추가 31칸 미만)는 그대로 걷는다 → 관찰. ② **문 미끼:** 긴 벽에 문 1칸을 두면 적이 문(체력 180)으로 몰린다 — 약한 구간 미끼 = 실력(`OQ-336` 추가 결정 B-4). ③ **통행 불가 가구로 벽 대신:** 가구(150)는 벽(300)보다 약해 그쪽이 뚫린다 → 관찰. ④ **토낭 밭:** 적이 넘어가므로 길막이 아니라 엄폐로만 의미 → 관찰. ⑤ **문 뒤 킬존:** 문은 시야를 막아 적이 문을 부수는 동안 안에서 쏘지 못한다 — 방벽 위 사격(S2) 전까지의 한계 → 관찰 | `CMB-46`·`47` |
| (`PR-R`) 구조물 `[T]` | 돌파 비용 0.1 · 무기 구조물 피해 = 기본 피해 — 디렉터 확인 없이 임시값(`OQ-336` 추가 결정 A-5) | §6 |
| ~~[`OQ-306`](OPEN_QUESTIONS.md#oq-306)~~ 🗑 `PR-R` | ~~정문 잔여 세부(정면 10칸 · 3걸음 · 우회 비율) — `CMB-61`은 개방률·칸 수·폭 3칸만~~ — 정문 폐지(`CMB-60`·`61` 🗑)로 미결 없음 | ~~`CMB-61`~~ |
| [`OQ-334`](OPEN_QUESTIONS.md#oq-334) (신규) | `PR-W3-2A` 1B 초기값 후보 — 격자 표 분류, 전리품 등 | `CMB-05` |
| [`OQ-320`](OPEN_QUESTIONS.md#oq-320) | 약/강 입력 구분(`AST-15`), 냉각수·궤도 빔·중계기 — 3주차 밖 | `CMB-50`·`51` |
| ~~[`OQ-318`](OPEN_QUESTIONS.md#oq-318)~~ | ✅ `PR-W3-2A` `HLT-03`·`29` 반영 — `HealthDamageKind`는 건강 계약 소유, `combat`이 재수출 | `CMB-22` |

---

## 11. 개편 R6 — 1막 3종 `[기지 지원]` 스펠 · `[엄폐]` · `[지혈]` (2026-12-18)

> 근거: SSOT Q5-3 · Q8-2, blueprint `PR-R6` ②③. 기존 `weakPulse`/`strongPulse`(아레나·구 팝업 호환)는 유지하되, 1막 전장의 `[기지 지원]` 스펠 카드 3종은 이 절의 `empPulse` · `rampartPulse` · `emergencyReinforce`를 쓴다.

- **`CMB-80` 전자기 펄스 `empPulse`** — 비용 `[F 250]` 🔋 · 쿨 `[F 150]`틱(15초) · 전력망 연결 성채 타일에서 사거리 `[F 12]`칸(유클리드, 경계 포함) · 효과 반경 `[F 3]`칸 · 피해 `[T 12 (10~15)]` · 기절 `[T 9 (8~10)]`틱(0.9초) · **기절이 끝난 틱부터** 교란·슬로우 `[T 35 (30~40)]`틱(3.5초) — `slowed/disruptedUntilTick = max(기존, tick + stunTicks + slowTicks)`, 기절 면역 공성 병기는 `tick + slowTicks`(2026-12-18 독립 검수 B-5, SSOT Q8-2 "기절 후") · 명중 페널티 `[T 0.30]` · 이동 감속 `[T 0.30]`(×0.7). 반경 안 적(생존)에게 적용한다. `siegeEngine` 태그는 **기절·교란 면역, 슬로우만** 적용한다. 피해는 방어구·엄폐를 무시하는 고정 HP 피해(건강 피해 종류 `thermal` — 출혈 없음).
- **`CMB-81` 방벽 펄스 `rampartPulse`** — 비용 `[F 700]` 🔋 · 쿨 `[F 450]`틱(45초) · 같은 전력망 연결 방벽 구간 `[T 8 (5~10)]`칸(성문 제외) · 효과 반경 `[T 3]`칸(구간 타일 중 하나에서 유클리드 `≤ 3`) · 피해 `[T 52 (45~60)]` · 넉백 `[T 2]`칸 · 기절 보병 `[T 20]`틱(2초) / 공성 병기 `[T 45 (40~50)]`틱(4.5초) · 기절이 끝난 틱부터 슬로우 `[T 35]`틱·`0.30` 감속 · 교란 `[T 35]`틱(보병만) — `until = max(기존, tick + 그 대상의 stunTicks + slowTicks)`(독립 검수 B-5: 예전에는 공성 병기 슬로우가 기절보다 먼저 끝났다). 넉백으로 칸이 바뀐 적은 월드에서 `advancePath = []` · `moveProgress = 0`으로 초기화한다(B-4: 기절이 풀리면 옛 경로 첫 칸으로 순간이동하던 문제). 넉백은 가장 가까운 구간 타일 반대 방향의 주축(절댓값 큰 축, 동률 x축)으로 한 칸씩, 적 통행(`getTileTraversal(..., 'enemy') === 'open'`)인 칸까지만 민다. 막히면 그 자리에 멈춘다.
- **`CMB-82` 긴급 보강 `emergencyReinforce`** — 비용 `[T 350 (300~400)]` 🔋 · 쿨 `[T 270 (250~300)]`틱(27초) · 같은 전력망 연결 방벽+성문 구간 `[T 8 (5~10)]`칸 · 지속 `[T 70 (60~80)]`틱(7초) · 방벽 구조물 전용 피해 배율 `[T 0.35]`(60~70% 경감). 적용 중 해당 구간 타일의 구조물이 적 구조물 공격(`CMB-47`)을 받으면 피해량에 배율을 곱한다(중첩 시 가장 낮은 배율 1개만). 정착민 피해는 줄이지 않는다. 새 역장은 만료 틱 `tick + durationTicks`를 저장하고, 만료된 역장은 5단계에서 제거한다.
- **`CMB-83` 공통 거부·발동** — ① 쿨타임(`coolingDown`) ② 전력망 연결 성채 타일 0개(`noPoweredFortification`) ③ 조준 기록 불량(`invalidAim`: `empPulse`는 `shape !== 'circleAttack'`이거나 `tile` null/격자 밖/사거리 밖, `rampartPulse`/`emergencyReinforce`는 `shape !== 'rampartSegment'`, `segment`가 비었거나 `segmentLength`보다 길거나, 중복 타일, 격자 밖, 그 스펠의 역할(방벽 펄스 = 방벽만, 긴급 보강 = 방벽+성문)이 아닌 칸, 축전기 망 연결 성채가 아닌 칸, 서로 다른 망, **4연결이 아닌 구간** — 2026-12-18 독립 검수 B-5) ④ `PWR-35` 방전(`insufficientEnergy`/`invalidAmount`). 성공 시 쿨타임·방전·효과·`baseSupportUsed` 초안(`supportKind` = 스펠 종류)을 반환한다. `AST-03`: 시뮬레이션은 Command의 `aim`을 다시 계산하지 않는다.
- **`CMB-90` `[엄폐]` 토글** — 방벽(`fortification === 'rampart'`) 타일 위의 행동 가능 정착민만 `covered = true`로 설정할 수 있다(`setColonistCover`; 방벽이 아니면 `notOnRampart`). ON이면 **100% 숨기(피격 면역)**: 적 표적 후보와 **적 FSM의 "쏠 수 있는 표적" 판정(`hasShootableTarget`)에서 제외**하고(독립 검수 B-4: 전원 엄폐 시 적이 영원히 `skirmish`에 묶이던 교착 — 이제 표적 없음 틱을 세다 압박 전진한다), 정착민 사격을 멈추며(사격 사이클 미진행), 방벽 위 `[지혈]` 중에도 자동 100% 숨기로 간주한다. OFF면 사격을 재개한다. 방벽을 벗어나면 3단계에서 자동 OFF.
- **`CMB-91` 개인 연막 가드** — `[엄폐]` ON 정착민은 피격되지 않고 `shouldAutoDeploySmoke`가 절대 `true`를 반환하지 않는다(`covered === true` 가드). `AST-06`의 자동/수동 분리는 유지한다.
- **`CMB-92` 엄폐 중 지혈 자세 복귀** — `[지혈]` 시작 시 자세(`postureCovered`)를 기록한다. 사격 중 시작 → 완료 시 자동 사격 재개. 엄폐 중 시작(또는 지혈 중 엄폐 선택) → 완료 후 엄폐 유지. 피격당해도 진행이 취소되지 않는다(개활지).
- **`CMB-93` 자가 `[지혈]` 액션** — 행동 가능하고 `bleedRatePerHour > 0`인 정착민만 시작 가능(`notBleeding`). 소요 틱 = `round(maxTicks − (maxTicks − minTicks) × medicineLevel / config.ai.skill.maxLevel)` = `[F 45]`틱(Lv0, 4.5초) → `[F 20]`틱(Lv12, 2.0초). 진행 중 사격을 멈춘다. 완료 시 `tendWounds`(출혈 0, HP 즉시 회복 없음) + 의학 XP `config.ai.training.selfTend` 지급. 지혈 완료 전 출혈이 다른 경로로 0이 되면 상태를 정리한다.
- **`CMB-94` 상태 저장** — `WorldCombatState`: `spellReadyAtTick`(3종 정수) · `reinforceFields`(타일 배열·만료 틱·배율) · `coveredById`(정착민별 불리언) · `selfTendById`(희소: 시작 틱·완료 틱·자세). `WorldEnemy`에 선택 필드 `stunnedUntilTick` · `slowedUntilTick`(없으면 0). 세이브 검사는 정수·불리언·격자 안 타일을 검증한다.
- **`CMB-95` 파이프라인** — 스펠 Command는 1단계, 엄폐·지혈 Command는 1단계, 지혈 진행/완료는 4단계(사격 전), 적 기절은 3단계 이동과 4단계 사격을 건너뛰고, 슬로우는 적 이동 진척에 `× (1 − slowPenalty)`를 곱한다. 역장 만료는 5단계에서 정리한다.

---

## 12. 개편 R7 — 공성 병기 `siegeRam` (2026-12-18)

> 근거: SSOT Q10-1 "`36h`(2파, 공성 병기)" · Q8-2(전자기 펄스 기절 면역 · 방벽 펄스 긴 기절), 드라이브 마스터 기획서 v2.0 §4-2 적 로스터 "인간 5. 공성 병기(파성추·폭약수레) — 방벽 공성 · 중장갑 · 외곽 방벽·성문 집중 파쇄 · 전자기 펄스 기절 면역(슬로우만)". 운영 메모: 공성 병기 적을 만드는 PR이 설계도에 없어 R6(스펠의 `siegeEngine` 태그)·R7(2파)에 걸쳐 빠져 있었다 → R7에서 1종을 넣는다.

- **`CMB-100` 적 종류 `siegeRam` (파성추)** — 계열 `'siege'`(새 `EnemyLine` 값), 무기 `ramStrike`(`CMB-101`), 탄 `standard`, 방어구 `[T lightArmor + lightHelmet]`(1막 방어구 id 중 가장 무거운 조합 — 중장갑은 체력 배율로 표현), 사격 레벨 `[T 0]`, 기준 eHP `[T 180]`, 체력 배율 `[T 2.5]`(× 기존 장기전 배율), 태그 **`['siegeEngine']`**(`bio` 아님), `giant: true`, 퇴각 `'wave'`(웨이브 사기 붕괴 시 함께 퇴각), 지휘병 아님, 위협 순위 `[T 3]`. 이동 속도는 다른 적과 같은 뛰기 걸음(적별 속도 축은 아직 없다 — 해석).
- **`CMB-101` 무기 `ramStrike`** — 사거리 `[T 1.5]`칸, 피해 `[T 10]`, 1사이클 1타, 사이클 `[T 30]`틱, 관통 0, 물리, 탄 소모 0, 명중 고정 `[T 0.8]`(사격 스킬 미사용), 엄폐 무시 0, **구조물 피해 `[T 60]`/타**(카빈 1사이클 구조물 피해의 약 4배 — 외곽 방벽·성문 집중 파쇄). 사거리가 짧아 정착민을 표적으로 잡는 일이 드물고, 경로를 막는 구조물을 부수며 나아간다(`CMB-47`).
- **`CMB-102` 스펠 상호작용** — R6 `CMB-80`(전자기 펄스: 공성 병기 기절·교란 면역, 슬로우만) · `CMB-81`(방벽 펄스: 공성 병기 긴 기절 `[T 45]`틱)이 `siegeEngine` 태그로 그대로 적용된다(`ARCH-18`).
- **`CMB-103` 전리품** — `combatWorld.loot.siegeRam = [T { steel 6, parts 2 }]` — 출고 전용 상자(`WLD-271`)로 떨어진다.
- **`CMB-104` 스토리텔러 연결** — 일반 습격에는 섞이지 않는다(공성 몫 0). 중계기 웨이브 사양의 `siegeShare`(`STY-79`)로만 들어온다.
