# `WLD` — 월드 틱 · 시드 PRNG · 정착민 이동 · 작업 예약 · 운반 · 세이브 구현 명세

> **개편 R2** 전력·공조·노출·날씨·조명·기능실 및 연동 규칙은 [실시간 명세](realtime.md)가 우선한다.

| 항목 | 내용 |
|---|---|
| 도메인 코드 | `WLD` |
| 상태 | **🔁 `PR-AC` 독립 검수 수정 (2026-12-15)** — 지붕 붕괴(`WLD-152`)로 회수된 자동 지정의 작업 취소(`WLD-158` ③) / **✅ `PR-AC` 2단계 구현 (2026-12-15, 디렉터 메시지 AA — 나무 · 덤불 위에 지으면 자동으로 베기)** — **`WLD-158` 신설 §4-19**(식물이 남은 청사진은 건설 대기 · 자동 채집 완료 = 익었으면 열매 · 재성장 기록 삭제 · 청사진 취소 · Undo로 회수된 지정의 작업 취소), `WLD-41`·`47`·`98` 개정(세이브 v13 유지 — 지정 선택 키 `autoClear`) — 상태: 구현 (`jobCandidates.ts` · `actionWorkLabor.ts` · `commandMap.ts` · `save.ts`) / **🔁 `PR-S` S2 `1A` 개정 (2026-12-14, [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 6 · 7 · 8 · 해석 e · f · g)** — **방벽 오르내리기 · 성채 명령**(`WLD-154`~`157` 신설 §4-18: 오르기 1초 · ~~내려가기 준비 4초~~ 안쪽으로 내려오기 1초 · 바깥으로 내려가기 없음(개편 명세 Q8-1, 2026-12-14 정정) · 준비 중 사격 멈춤(2026-12-15 정정 2: 오르기 준비도 — 개편 명세 v1.0.1 Q8-1) · 다른 명령 = 취소 · 발밑 칸 파괴 → 안쪽 땅 · `placeBlueprints` 바깥 방향 · `upgradeStructures`), **세이브 v13 · 옛 세이브는 새 게임**(`WLD-98` 신설, `WLD-82`·`97` 개정 — `ARCH-13` 개정 2026-12-14), 습격 프리셋 = 나무 방벽 고리 + 동쪽 성문(`WLD-140` 개정, 사격 단상 삭제), `WLD-73` 정착민 `exitBlocked` 채움, `WLD-151` 수리 속도 = 누적 작업량 — 상태: `1A` 명세 / **✅ `PR-R` 2단계 구현 (2026-12-14)** — `WLD-150`~`153`(`structureWorld.ts` 같은 틱 유령 정리 · 지붕 붕괴 · 수리 작업, `structureFeature.ts`, `combatStep.ts` 적 구조물 공격, `jobCandidates.ts` `repairStructure` 후보, `commandMap.ts` `canReachRegion`) · `WLD-97` 세이브 v12(`migrateV11ToV12` · 체인 이후 `structureHp` 검사 · `deserializeSave` 최대 체력 이상 버림) 구현. 2단계 해석: 구조물 수리 = 건설 경험치(`AI-33`) · 해체로 사라진 지물의 `repairStructure`도 유령 정리 · 지붕 붕괴로 취소된 청사진은 `blueprintCancelled` 없이 `roofCollapsed` 하나 · `deserializeSave`가 설정이 모르는 체력 지물 키를 만나면 `invalidSave` / **`PR-R` `1A` 개정 (2026-12-13, [`OQ-336`](OPEN_QUESTIONS.md#oq-336) S1 · 추가 결정 2026-12-13)** — 구조물 체력의 월드 연결 §4-17 신설(**`WLD-150`~`153`**: 적 구조물 공격 · 파괴 유령 정리 · 구조물 수리 작업 `repairStructure` · 지붕 붕괴 시점 · 지역 판정 사용처 목록), **세이브 v12(`WLD-97` 신설** — `map.structureHp` · `combat.gate` 삭제 · 옛 세이브 범위 밖 지붕 정리), `WLD-73` 지역 = 강연결 성분 + 지역 그래프, `WLD-130`·`132` 전투 길 캐시 = 적 돌파 비용 흐름장, **`WLD-133` 정문 폐지**(적 목표 = 해치 이웃), `WLD-40`·`41`·`52`·`70`·`138`·`140` 개정. 계약·설정·테스트 `1B`, 구현 2단계 / **✅ `PR-GAIT` 2단계 구현 (2026-12-12)** — `WLD-30` 걸음 배율 · `WLD-142` `getGaitMode`·`getTravelCharacter` · 경보 판정 sim 헬퍼 `isRaidWarningIssued`(HUD `combatPhase`도 이 함수를 씀 — `ARCH-01`) · `WLD-141` 소집 추정 뛰기 배율 구현, `isTravelStage`는 순환 import를 피해 `jobPrimitives.ts`로 이동. 벤치 M1~M5 실측은 [`BALANCE_BENCH.md`](../BALANCE_BENCH.md) 「걸음 모드 실측」 / **`PR-GAIT` `1B` (2026-12-12)** — 계약(`GaitMode`·`MovementConfig.gaitMultiplier` · `TravelCharacter` · `GaitWorldApi`: `getGaitMode`·`getTravelCharacter`·`isRaidWarningIssued`·`getGaitTilesPerTick` · `getMoveSpeed` 걸음 인자)·설정(`movementConfig.gaitMultiplier`)·RED 테스트(`gait.test.ts` 외 §10) — 구현 2단계. 보강: 습격 경보 판정 = sim 헬퍼 `isRaidWarningIssued`(`ARCH-01`) · 렌더 그림 넘김 규칙은 W2 시험 PR / **`PR-GAIT` `1A` (2026-12-12)** — `OQ-335` 상황별 걸음 모드: `WLD-30` 걸음 배율(쉬는 `[T 0.8]` · 보통 `[F 1.0]` · 뛰기 `[T 1.3]`) · **`WLD-142` 걸음 모드 순수 파생 `getGaitMode` 신설**(이동 성격 3분류 + 상황 보정, Save v11 불변) · `WLD-141` 소집 추정 뛰기 배율 · 적 대칭 뛰기([`combat.md`](combat.md) `CMB-37`) — 계약·설정·테스트 `1B`, 구현 2단계 / **`PR-W3-3B` (2026-12-10)** — `WLD-135` 재고 탄종 공용 재고(`combat.ammoStock` 선택·희소 필드 — Save v11 불변) · `WLD-140` 프리셋 EMP탄 재고 · `WLD-141` 소집 소요 추정 조회(`UX-08` 전투 준비 시트) / **✅ `PR-W3-2A` 2단계 구현 완료 (2026-12-09)** — `WLD-90`·`96`·`130`~`139` 구현: 전투 틱 파이프라인(`combatStep.ts` ②~⑤) · 전투 이동(`combatMoves.ts` 환복·배치·대피) · 전투 게이팅(`combatGating.ts` 징집·수리 잠금·습격 중 잔해) · 의료(`medicine.ts` 지혈·이송) · 전투 Command(`commandCombat.ts`). 2단계 해석은 아래 각 규칙의 `해석(PR-W3-2A 2단계)`와 §10 / **`PR-W3-2A` `1A` 개정 (2026-12-08)** — 전투·스토리텔러 통합 절 §4-14 신설(`WLD-130`~`139`: 저장 상태 · 습격 수명주기 · 전투 틱 파이프라인 · 정문·진형 · 소집·환복 · `[기지 지원]`·탄종 · 스토리텔러 연결 · 대피·응급 지혈·이송 · 전투 이벤트 승격 · 설정), 세이브 v11(`WLD-96`), 쉘터 비상 키트 직물·비상 개인 연막(`WLD-90`, `OQ-325`) — `1B` 계약·RED 테스트, 구현은 2단계 / **PR-W3-0.5 2단계 구현 (2026-12-08)** — `WLD-120` 시간별 전력 샘플 `powerSamples`([`BALANCE_BENCH.md`](../BALANCE_BENCH.md) `BNC-01`) 구현, 15일 배치 시뮬레이터 7시드 × 15일 재검증 통과(0사망 · 거절 0 · 최대 Save 65,417 B — 결과 불변, `BALANCE_BENCH` §3-3) / **PR-W3-0 2단계 구현 (2026-12-07)** — `WLD-95` `migrateV9ToV10`·체인 후 메타 검증, `WLD-20` 새 월드 = 협곡 맵, `WLD-121` 협곡 재검증 통과(7시드 × 15일 0사망 · 최대 Save 65,417 B) / **PR-W3-0 `1A` (2026-12-07)** — 3주차 표준 협곡 맵([`map.md`](map.md) `MAP-18`·`19`, [`OQ-316`](OPEN_QUESTIONS.md#oq-316) + 디렉터 2026-12-07 `/grill-me`)에 따른 **Save v10**(**`WLD-95` 신설**, `v9 → v10`: 맵 배치 메타 `map.layout`·`map.canyon`, 구 세이브는 `'legacy'`·`null`만 채우는 무손실 이관, v9 실세이브 회귀 픽스처 · 200KB 이내), 새 월드 = 협곡 맵(`WLD-20`), 15일 배치 시뮬레이터 협곡 재검증 기준(`WLD-121`), 마이그레이션 체인(`WLD-81`·`82`) 갱신 — 계약·설정·테스트는 `1B`, 구현은 2단계 / **W2-5 2단계 구현 (2026-12-06)** — 원인 칩·사망 긴급 배너 UI 뷰 모델(`src/ui/alerts.ts`)·칩 스택/배너 HUD·세션 훅 연결(`WLD-117`~`119`), 15일 배치 시뮬레이터·기본 기지 정책·CLI `npm run sim:15d`(`WLD-120`~`122`) 구현, 수용 테스트 통과, 7시드 × 15일 0사망·Save v9 최대 78,822 B(39.4%) — `BENCH_CONFIG.policy` `[T]` 조정 없이 통과(시뮬 규칙·밸런스 불변) / **W2-5 1단계 (2026-12-06)** — 원인 칩(`WLD-117`·`118`, `P1a-02`)·`colonistDied` 긴급 배너/자동 일시정지(`WLD-119`, 앱 세션 레이어 — `stepWorld` 불변)·15일 배치 시뮬레이터(`WLD-120`~`122`, `ARCH-14`) 명세·계약·설정·테스트 선행(Save v9 불변), 구현은 2단계 / **W2-4.5 2단계 구현 (2026-12-06)** — 시뮬 정확도·속도 미니 핫픽스 7종 구현(`WLD-47`·`51`·`73`·`104`·`106`·`107`·`108`·`109`·`112`, Save v9 불변), 수용 테스트 통과 / **W2-4.5 1단계 (2026-12-06)** — 회귀 테스트·명세 보정 / **W2-4 2단계 구현 (2026-12-06)** — `WLD-89`(Save v9)·`WLD-113`(식탁 식사)·`WLD-114`(연구 작업)·`WLD-115`(연구 잠금 가드)·`WLD-116`(무드 매시 갱신·기억) 구현, 수용 테스트 통과, Save v9 최악 실측 166,519 B(83.3%) / **W2-4 `1B` 보정 (2026-12-05)** — 1A 검수 반영: `OQ-127` 확정 지시 명령 2종(`WLD-12` `setBillMode`·`moveBill`, Save 불변), 식탁 경로 막힘 폴백·`plannedUnits` 안전 클램프(`WLD-113`), 연구대 사라짐 `work` 틱 가드(`WLD-114`), 연구 조명 = 같은 공간 + 유클리드 반경([`research.md`](research.md) `RES-22`) / **개정 초안 (2주차 W2-4 `1A`, 2026-12-05)** — 기초 연구([`research.md`](research.md) `RES`)·무드([`mood.md`](mood.md) `MOOD`) 연동: 연구 작업(`WLD-114`)·설비 배치 연구 가드(`WLD-115`, `commandMap.ts` 앞단 — `MAP-53` 불변)·식탁 식사 이동(`WLD-113`)·무드 매시 갱신과 기억 기록(`WLD-116`, `needsMood` 버킷 `AI-34` 다음), 새 명령 2종(`WLD-12` `setActiveResearch`·`debugCompleteResearch`)·이벤트 2종(`WLD-13` `researchCompleted`·`moodCritical`), 예약 키 `bench:<id>`(`WLD-40`), 정착민 테이블 `moodById`(`WLD-21`), Save v9(`WLD-89`, `v8 → v9`) — 디렉터 W2-4 확정 사양 기반, 계약·설정·테스트는 `1B`, 구현은 2단계 / **이전 개정 (설정 동기화, 2026-12-05)** — 후반 고정형 발전원 설정 변경(1×1 → 2×2 궤도 송전 지점, [`map.md`](map.md) `MAP-10`·`16`)에 따른 Save v8(`WLD-88`, `v7 → v8` 이관) — 상위 기획서 확정 / **이전 개정 초안 (2주차 W2-3 `1A`, 2026-12-04)** — 자율 작업 AI([`ai.md`](ai.md) `AI`) 연동: 욕구 선점 계층 개정(`WLD-110` → `AI-20`~`25`, `WLD-106`·`107`), 새 명령 2종(`WLD-12` `setWorkPriority`·`setSchedulePreset`), 시작 정착민 생성 교체(`WLD-20` → `AI-31`·`32`), 정착민 테이블 5종(`WLD-21`), 작업 속도 13칸(`WLD-46`), 가중 추첨(`WLD-02`), `needsMood` 버킷 사용(`WLD-11`·`17`), 달력 표기(`WLD-16`), Save v7(`WLD-87`) — 디렉터 W2-3 확정안 기반, 구현은 2단계(2026-12-05 완료, #21) / **개정 (2주차 W2-2, 2026-12-03)** — 욕구·식량·적치 통합(`NDS`·`FOOD`, `WLD-100`~`112`), 새 명령 6종(`WLD-12`)·식량 이벤트(`WLD-13`·`19`), 영양실조 작업 속도(`WLD-46`), Save v6(`WLD-86`), `debugAddResource` 해치 넘침(`WLD-90`), 묶음 상한 확정(`WLD-91`, `OQ-126`) 추가(디렉터 W2-2 지시) / **이전 개정 (W2-1)** — 전력·온도·날씨 통합(`PWR`·`TMP`, `WLD-11`·`12`·`17`·`30`·`55`·`56`), 설비·방·전력·온도 이벤트(`WLD-13`), 이벤트 기록장 마일스톤 필터(`WLD-19`), Save v5(`WLD-85`) 추가(디렉터 W2-1 지시) / 세이브 v4·게임 달력(PR-D)·매시 버킷 골격(W2-0)은 이전 개정 유지, `[T]` 초기값은 Claude 제안(디렉터 확정 대기) |
| GDD 근거 | `pocket rim idea` MVP v0.9 — Block 6-1 (Command/Event), 6-3 (10 TPS·배속), 6-4 (단일 월드 상태·예약 잠금표·4방향 A*·버전 저장·디버그 패널), 6-5 (1주차), 2-1 (7대 스킬), 2-5 (작업 11종 순서·1~4 우선순위), 1 (쉘터 해치 내장 창고) |
| 코드 | `src/sim/rng/` (`types.ts`, `rng.test.ts`), `src/sim/items/` (W2-0: `types.ts`, `items.test.ts`), `src/sim/world/` (`types.ts`, `world.test.ts`, `scenario.test.ts`, 실세이브 픽스처 `fixtures/week1-v1-save.json`(v1)·`fixtures/week1_5-v2-save.json`(v2)·`fixtures/week1_5-v3-save.json`(v3, W2-0), 달력 `calendar.ts`, 매시 버킷 `hourly.ts`, 이벤트 `events.ts`, 해치 입고 `storage.ts`), 호스트 달력 `src/host/calendar.ts`(재사용), 설정 `src/data/worldConfig.ts`, `src/data/workConfig.ts`, `src/data/itemConfig.ts` (+ `map.md`의 설정 3종, `healthConfig.ts`) |
| 관련 미결 질문 | PR-W3-0 `1A` 반영: [`OQ-316`](OPEN_QUESTIONS.md#oq-316)(협곡 맵 · Save v10), [`OQ-311`](OPEN_QUESTIONS.md#oq-311)(±15% 기준선 맵 = 협곡 맵) / W2-4 결정 완료: [`OQ-102`](OPEN_QUESTIONS.md#oq-102)(무드 — 기본 50 `[F]`), [`OQ-112`](OPEN_QUESTIONS.md#oq-112)(연구 12노드), [`OQ-125`](OPEN_QUESTIONS.md#oq-125)(풍력 잠금·축전기) / W2-4 `1B` 결정: [`OQ-127`](OPEN_QUESTIONS.md#oq-127)(생산 탭 지시 명령 `setBillMode`·`moveBill` — [`research.md`](research.md) `RES-41`) / 이전 결정 완료: [`OQ-104`](OPEN_QUESTIONS.md#oq-104)(시작 스킬 스트림 → W2-3 최종안 v3: 8버킷 직업·재능 3단, `AI-31`·`32`), [`OQ-105`](OPEN_QUESTIONS.md#oq-105)(13칸), [`OQ-113`](OPEN_QUESTIONS.md#oq-113)(일과 4프리셋, `AI-01`), [`OQ-109`](OPEN_QUESTIONS.md#oq-109), [`OQ-111`](OPEN_QUESTIONS.md#oq-111)(`firefighting` 자리 예약), [`OQ-123`](OPEN_QUESTIONS.md#oq-123)(조리식 품목) / ⏳ 미결: [`OQ-126`](OPEN_QUESTIONS.md#oq-126)(창고 구역·묶음 상한·해치 자동 이송 — `maxStack`은 `[T]` 임시값), [`OQ-315`](OPEN_QUESTIONS.md#oq-315)(비상령 ↔ 정착민별 일과, 3주차) |

---

## 1. 범위

- **포함:** 결정론적 시드 PRNG와 도메인 스트림 5종, 10 TPS 고정 틱 `stepWorld`와 6단계 파이프라인, 게임 달력(`WLD-16`), 직렬화 가능한 `SimCommand`·원인 키 `SimEvent`, 정착민 3명 생성·정규화 테이블·단일 생성/제거 헬퍼, 연속 좌표 이동, 예약 잠금표와 1주차 작업 루프(채굴·벌목·폐허 해체·철거·운반·자원 투입·건설), 쉘터 내장 창고, 출혈 진행과 쓰러짐·사망 시 예약 해제, Plain JSON 세이브 스키마 v5(RLE 지형·오브젝트, 희소 구조물, 월드 `seed`)와 `v1 → v2 → v3 → v4 → v5` 마이그레이션·기본값 채우기 표준.
- **W2-0 추가:** 매시 계산 버킷 골격, 이벤트 id·원인 id·기록장, 설비 배치·구역 명령, 다중 타일 설비의 투입·건설·밀어내기·철거(공통 청사진 경로), 변경 깃발별 선택적 캐시 재계산, TypedArray 이동 그래프, 아이템 품목 레지스트리·신선도·병합 유틸·해치 입고, 세이브 v4.
- **W2-3 추가 ([`ai.md`](ai.md)):** 일과 프리셋·작업 우선순위 명령, 욕구 선점 계층(`AI-20`~`25`)의 월드 적용, 시작 정착민 직업·스킬·재능 생성, XP 적립·매시 감쇠의 월드 호출 위치, 세이브 v7.
- **W2-4 추가 ([`research.md`](research.md)·[`mood.md`](mood.md)):** 연구 작업·진척·완료와 활성 연구 명령, 설비 배치 연구 가드(명령 앞단), 식탁 식사 이동(비독점), 무드 매시 갱신·기억 기록·위기 경고 이벤트, 세이브 v9.
- **PR-W3-0 추가 ([`map.md`](map.md) `MAP-18`·`19`):** 새 월드의 맵 = `mountain × east` 협곡 맵(`WLD-20`), 세이브 v10 = 맵 배치 메타(`WLD-95`), 15일 배치 시뮬레이터의 협곡 맵 재검증(`WLD-121`). 흐름장(`PTH-08`)의 월드 연결은 3주차 `CMB`.
- **W2-5 추가 (§4-13):** 원인 칩·사망 긴급 배너의 뷰 모델 규칙(`eventLog`·프레임 이벤트를 읽는 UI 계층 — 코어·세이브 불변), 15일 생존 헤드리스 배치 시뮬레이터와 스크립트 플레이어(`ARCH-14`).
- **`PR-R` 추가 (§4-17, 2026-12-13):** 구조물 체력의 월드 연결(적 구조물 공격 · 파괴 정리 · 수리 작업 · 지붕 붕괴 시점), 지역 판정 = 강연결 성분(`PTH-10`·`11`) 사용처, 세이브 v12(`WLD-97`), 정문 폐지(`WLD-133`).
- **제외:** 무드·온도·전력·식량·연구의 **순수 계산**(각 도메인 명세), 일과·선점 판정·스킬 공식 자체(`AI` — 월드는 호출 위치·입력·결과 저장만), 전투·징집(3주차), 작업 자동 최적화(4주차 — 2026-12-02 2주차 절단선), 렌더 보간(`src/render`).
- **경계 입력:** `SimCommand[]`, 설정 묶음 `SimConfig`.
- **경계 출력:** 새 `WorldState` + 이번 틱 `SimEvent[]`, `SaveFile`.

## 2. 적용 아키텍처 패턴

| 패턴 | 이 도메인에서 적용되는 방식 |
|---|---|
| [`ARCH-01`](../ARCHITECTURE.md) | `src/sim/world`는 `../map`, `../pathfinding`, `../rng`, `../health`와 W2-1~ 도메인(`../power`·`../temp`·`../needs`·`../food`·`../items`, **W2-3 `../ai`**, **W2-4 `../research`·`../mood`**)만 import — 역방향 금지(`ai`·`research`·`mood`는 월드를 모른다). **W2-4:** 설비 해금 검사는 `src/sim/map`이 아니라 월드 명령 앞단(`commandMap.ts`, `WLD-115`)에서만 한다 — `map`은 `research`를 import하지 않는다. DOM·타이머·저장소 API 없음 |
| [`ARCH-02`](../ARCHITECTURE.md) | 정착민은 통합 엔티티가 아니라 `positionById`·`healthById`·`skillsById`·`jobById` 등 정규화 테이블. 생성·제거는 `spawnColonist`/`removeColonist` 단일 헬퍼 |
| [`ARCH-03`](../ARCHITECTURE.md) | 입력 불변. 바뀐 테이블·엔티티만 새 객체, 맵 배열은 `MAP-29`대로 공유 |
| [`ARCH-04`](../ARCHITECTURE.md) | `stepWorld` 1회 = 정확히 1틱. 배속은 호스트가 초당 호출 수로만 바꾼다 |
| [`ARCH-05`](../ARCHITECTURE.md) | `WLD-01~04` |
| [`ARCH-06`](../ARCHITECTURE.md) | `WLD-11` 6단계 |
| [`ARCH-08`](../ARCHITECTURE.md) | `WLD-40~52` 예약 잠금표 + 우선순위 작업 선택 |
| [`ARCH-09`](../ARCHITECTURE.md) | 이동 그래프 캐시(`nav`)는 `gridDirty`일 때만 재생성(`WLD-70`) |
| [`ARCH-11`](../ARCHITECTURE.md) | 작업 속도·이동 속도는 파생값(저장 안 함): 기본값 → 합연산 % → 곱연산 → 클램프 |
| [`ARCH-12`](../ARCHITECTURE.md) | `WLD-12`, `WLD-13` |
| [`ARCH-13`](../ARCHITECTURE.md) | `WLD-80~84` |
| [`ARCH-17`](../ARCHITECTURE.md) | 이벤트·거부 사유는 키만, 표시 문자열 없음 |
| [`ARCH-18`](../ARCHITECTURE.md) | 작업 종류↔스킬↔작업 열은 `workConfig` 표로만 연결 |

## 3. 최소 상태 계약

> 정식 정의: `src/sim/rng/types.ts`, `src/sim/world/types.ts`.

| 타입 / 필드 | 의미 | 단위·범위 | 저장/파생 |
|---|---|---|---|
| `RngState.s` | Mulberry32 내부 상태 | uint32 | 저장 |
| `WorldState.seed` | 월드 시드(`createWorld` 인자의 `>>> 0`). `createRngStreams(seed)` = 시작 스트림 | uint32 | 저장 (v3~, 구 세이브는 로드 시 복원 — `WLD-82`) |
| `WorldState.tick` | 지금까지 진행한 틱 수 | 틱 | 저장 |
| `WorldState.paused` / `speed` | 일시정지 / 호스트용 배속(1·3·6·12) | — | 저장 |
| `WorldState.rng` | 스트림 5종 상태 | — | 저장 |
| `WorldState.map` | `MapState` ([`map.md`](map.md)) | — | 저장 |
| `WorldState.nav` | 이동 그래프 캐시(통과 `Uint8Array`·진입 비용 `Float32Array`·연결 영역 `Int32Array`, `WLD-73` — **`PR-R`: 연결 영역 = 강연결 성분 `PTH-10` + 지역 그래프 `regionGraph` `PTH-11`**) | — | 파생(세이브 v2부터 제외, 로드 시 재계산 — `WLD-81/82`) |
| `WorldState.colonistIds` | 생성 순서(모든 순회 기준) | `c1, c2, …` | 저장 |
| `positionById[id]` | 연속 좌표 `(x, y)` | 타일 | 저장 |
| `healthById` / `lifeById` | `HealthState`(단일 HP — [`health.md`](health.md) `HLT-40`) / 마지막 평가 상태 `active`·`incapacitated`(~~`dead`~~ — 개편 R1로 삭제, `WLD-170`) | — | 저장 |
| `skillsById` / `workPrioritiesById` | 7대 스킬 레벨 **0~12**(W2-3, `AI-30`) / 작업 열별 우선순위 0~4 (0 = 안 함) | — | 저장 |
| W2-3 정착민 테이블 | `schedulePresetById`(희소) · `skillTalentsById` · `skillXpById` · `profileById` · `workedSkillsById` — 의미는 [`ai.md`](ai.md) §3 | — | 저장 (v7~) |
| W2-4 `research` | 기지 공용 연구 상태 `{ completed, progressById, activeId }` — 의미는 [`research.md`](research.md) §3 | — | 저장 (v9~) |
| W2-4 `moodById[id]` | 정착민별 `MoodState { mood, criticalLatched, memoryUntilTick }` — 의미는 [`mood.md`](mood.md) §3 | — | 저장 (v9~) |
| `movementById[id].path` | 남은 웨이포인트(타일 인덱스) | — | 저장 |
| `jobById[id]` | 현재 작업(판별 유니온) 또는 `null` | — | 저장 |
| `carryById[id]` | 들고 있는 묶음 `{ itemKind, amount, freshness }` 또는 `null` (`WLD-93`) | 개 | 저장 |
| `items` | 바닥 아이템 묶음 `{ id, seq, itemKind, amount, tile, freshness }` (`WLD-93`, W2-0에서 `resource` → `itemKind`) | 개 | 저장 |
| `storage` | 쉘터 내장 창고: 원자재 4종 항상 + 그 외 품목은 입고 시 (`WLD-90`·`94`) | 개 | 저장 |
| `storageFreshness` | 창고 안 부패 품목의 개수 가중평균 신선도 (`WLD-94`) | `0..1` | 저장 (v4~) |
| `nextEventSeq` / `eventLog` | 다음 이벤트 id(1부터) / 최근 이벤트 기록장 (`WLD-18`·`19`) | — | 저장 (v4~) |
| `reservations[key]` | 예약 잠금표 `TargetKey → ColonistId` | — | 저장 |

## 4. 규칙

### 4-1. 시드 PRNG (`src/sim/rng/`)

- **`WLD-01` Mulberry32 상태 PRNG** — 상태는 `{ s: uint32 }` 평면 객체. `createRng(seed) = { s: seed >>> 0 }`. 한 번 뽑기: `a = (s + 0x6D2B79F5) >>> 0`, `t = imul(a ^ (a >>> 15), a | 1)`, `t ^= t + imul(t ^ (t >>> 7), t | 61)`, 값 `= ((t ^ (t >>> 14)) >>> 0) / 2^32` ∈ `[0, 1)`, 새 상태 `{ s: a }`. 함수는 `{ value, rng }`를 반환하고 입력 상태를 바꾸지 않는다.
  - 출처: `ARCH-05`, `해석(이 PR)`(알고리즘 선택) · 상태: 구현 (`createRng`, `nextFloat`)
- **`WLD-02` 파생 추첨** — `nextInt(rng, min, max)` = `min + ⌊f × (max − min + 1)⌋`(양끝 포함, 정수 `min ≤ max`, 아니면 `RangeError`), `nextChance(rng, p)` = `f < p`. **W2-3:** `nextWeighted(rng, weights)` = `t = f × Σweights`, 누적합이 `t`보다 커지는 첫 인덱스(가중치는 유한한 `≥ 0` 수, 합 `> 0` — 아니면 `RangeError`; 가중치 0인 인덱스는 뽑히지 않음). 모두 정확히 1회 뽑기를 소비한다.
  - 출처: `해석(이 PR)`, `해석(W2-3)`(`nextWeighted` — `AI-31`·`32` 생성 추첨) · 상태: 구현 (`nextInt`, `nextChance`, W2-3 `nextWeighted` #21)
- **`WLD-03` 도메인 스트림 5종** **[개편 R0 개정 → `WLD-163`]** — `RNG_STREAM_IDS = [mapGen, combat, storyteller, wildlife, social]`. 스트림 `k`(위 배열 인덱스)의 시드 = `(worldSeed ^ imul(k + 1, 0x9E3779B9)) >>> 0`. 한 스트림 소비는 다른 스트림 상태를 바꾸지 않는다.
  - 출처: `ARCH-05`, `OQ-104`(시작 스킬 `mapGen`), `해석(이 PR)`(시드 파생식) · 상태: 구현 (`createRngStreams`)
- **`WLD-04` 비결정 요소 금지** — `src/sim/**`에서 `Math.random`, `Date.now`, `performance.now` 호출 금지(테스트로 소스 검사).
  - 출처: `ARCH-05` · 상태: 구현 (별도 함수 없음 — `src/sim/**`에 `Math.random`·`Date.now`·`performance.now` 호출 없음)

### 4-2. 틱 · 명령 · 이벤트

- **`WLD-10` 고정 틱** — `stepWorld(world, commands, config)` 1회 = 정확히 1틱(1× 실시간 0.1초, 게임 9.6초). 정상 진행 시 `tick + 1`. `speed`는 호스트(렌더 루프)가 초당 호출 수를 정하는 데만 쓰며 계산 결과에 영향이 없다. 일시정지 판정은 1단계(명령) **적용 후** 값으로 한다: `paused`면 2~5단계를 건너뛰고 6단계(이벤트)만 실행하며 `tick`은 그대로다(멈추는 명령이 든 스텝은 진행하지 않고, 푸는 명령이 든 스텝은 진행한다).
  - 출처: `GDD §6-3`, `ARCH-04` · 상태: 구현 (`stepWorld`)
- **`WLD-11` 6단계 파이프라인** — ① 명령을 배열 순서대로 적용 → ② **(W2-1)** a) 변경 깃발(`dirtyFlags`)이 켜진 캐시만 재생성(`WLD-70`·`72`) — 방 재계산 시 방 온도는 `inheritRoomTemperatures`(구 방·방 온도·새 방·그 틱 실외 온도)로 승계하고 `findFormedRooms`마다 `roomFormed` 1건, 전력망은 `computePowerGrid`로 재생성 b) `power` 버킷이면 매시 전력 수지(`PWR-20`, `runPowerHour` — 오프셋 0) c) `temp` 버킷이면 날씨(`advanceWeatherHour`, `storyteller` 스트림) → 실외 온도 → 방 온도(`runTemperatureHour`) → 정착민 온도 질환(`runColonistTemperatureHour`) (오프셋 75, `TMP-03`·`22`·`23`·`30`·`32`) → ③ 작업 할당(`WLD-43`, **W2-3:** 직전에 욕구 선점 계층 `AI-20`~`25`) → ④ 정착민별(`colonistIds` 순) 이동 → 도착 처리 또는 작업 진척(**W2-3:** 진척마다 XP `AI-33`, 수면 기상·비상 탈출 `AI-21`), 그 다음 전원 출혈 진행(`WLD-60`) → ⑤ 건강 평가와 쓰러짐·사망 처리(`WLD-61`), **W2-3:** 그 다음 `needsMood` 버킷이면 스킬 감쇠(`AI-34`) **→ W2-4: 같은 버킷에서 이어서 무드 매시 갱신(`WLD-116`, [`mood.md`](mood.md) `MOOD-24`)** → ⑥ 깃발이 켜진 파생 캐시 재생성(`WLD-70`·`72`, 이번 틱 ④의 완공·수확 반영) → **(W2-0) 이벤트 번호 매기기(`WLD-18`)·기록장 추가·가지치기(`WLD-19`)** 후 이벤트 반환.
  - **W2-4 추가 위치:** ① `setActiveResearch`·`debugCompleteResearch`(`WLD-12`), `placeBuilding` 앞단 연구 가드(`WLD-115`) / ③ 연구 작업 후보(`WLD-114`) / ④ 연구 진척·완료·XP(`WLD-114`), 식탁 이동 식사(`WLD-113`), 식사 단위 완료·수면 종료 시 무드 기억 기록(`WLD-116`) / ⑤ `AI-34` 다음 무드 갱신·`moodCritical`(`WLD-116`).
  - 출처: `ARCH-06`, `해석(1주차 PR)`(같은 단계 안 순서), `해석(PR-B, 2026-12-01)`(⑥ 재생성 — 틱 경계 캐시 최신 보장, `WLD-83`), 디렉터 W2-1 지시(② 매시 버킷), `해석(W2-3)`(선점·XP·감쇠 위치 — [`ai.md`](ai.md) §4-6) · 상태: 구현 (`stepWorld` 6단계, W2-3 선점·XP·감쇠 #21)
- **`WLD-12` 명령(`SimCommand`)** **[개편 R0 개정 → `WLD-167`]** — `moveColonist` · `placeBlueprints` · **`placeBuilding`(W2-0 `WLD-53`)** · **`createZone` · `addZoneTiles` · `removeZoneTiles` · `deleteZone`(W2-0 `WLD-54`)** · `cancelBlueprints` · `undoLastPlacement` · `designateHarvest` · `cancelDesignations` · `setSpeed` · `togglePause` · `debugAddResource` · `debugSkipTicks` · `debugDamageColonist` **· `setBuildingEnabled` · `setGeneratorOverdrive` · `setGeneratorAutoRefuel` · `designateRepair` · `setTargetTemperature` · `debugSetWeather`(W2-1)**. 모두 평면 JSON. 처리할 수 없는 명령은 상태를 바꾸지 않고 `commandRejected`(사유 키) 이벤트를 낸다. 타일 단위 거부(`MAP-21`·`MAP-24`)는 각각 `blueprintRejected`·`designationRejected`로 보고한다. **W2-1 설비·온도·날씨 명령:** `setBuildingEnabled`(설비 전원 켜기/끄기 — 통풍구는 열기/닫기, `PWR-24`) · `setGeneratorOverdrive`(과출력 켜기/끄기, `PWR-14`) · `setGeneratorAutoRefuel`(자동 급유 켜기/끄기, `PWR-15`) · `designateRepair`(고장 설비 수리 지정, `PWR-31`) · `setTargetTemperature`(냉·난방기 목표 온도, `TMP-31`) · `debugSetWeather`(날씨 강제, `TMP-06`). 거부 판정 순서: 전부 `unknownBuilding`(설비 없음)이 먼저, 그 다음 `setBuildingEnabled`는 역할이 `none`이고 통풍구(`temp.vents`)도 아니면 `notApplicable` / `setGeneratorOverdrive`·`setGeneratorAutoRefuel`는 연료 발전기가 아니면 `notApplicable` / `designateRepair`는 고장(`broken`)이 아니면 `notBroken` / `setTargetTemperature`는 냉·난방기가 아니면 `notApplicable`, 그 다음 정규화(`normalizeTargetTemperature`)가 `null`이면 `invalidTemperature` / `debugSetWeather`는 날씨 종류가 `WEATHER_KINDS`에 없으면 `invalidWeather`, 그 다음 시간이 1 이상 정수가 아니면 `invalidTicks`. `debugSetWeather { weather, hours }`의 끝 = `tick + hours × tph` 이상 첫 `temp` 버킷 틱(그래서 만료 보고도 버킷에서 나온다 — `해석(W2-1)`). **W2-2 욕구·식량·적치 명령:** `setZoneSettings { zoneId, settings }`(구역 설정 교체, `MAP-62`) · `setFoodPolicy { colonistId, policy }`(개인 배급 정책, `NDS-20`) · `setRationOverride { mode }`(배급령 `none`·`feast`·`survival`, `ORD-50`~`52`) · `addBill { buildingId, recipe, mode, target }` · `setBillTarget { buildingId, billId, target }` · `removeBill { buildingId, billId }`(조리 지시, `FOOD-32`). 거부 판정 순서: `setZoneSettings` `unknownZone` → `invalidZoneSettings`(`isValidZoneSettings` 실패 또는 구역 종류 변경) / `setFoodPolicy` `unknownColonist` → `invalidFoodPolicy` / `setRationOverride` `invalidRationMode` / `addBill` `unknownBuilding` → `notApplicable`(`food.stoves`에 없는 건물) → `invalidBill`(`isValidBill` 실패) → `tooManyBills`(이미 `maxBills`개) / `setBillTarget` `unknownBuilding` → `unknownBill` → `invalidBill` / `removeBill` `unknownBuilding` → `unknownBill`. `addBill`은 `nextBillSeq`를 id로 쓰고 1 올린다(`done = 0`, 목록 끝에 추가). `removeBill`은 그 지시를 조리 중인 작업을 취소한다(`WLD-51`). **W2-3 자율 작업 명령 ([`ai.md`](ai.md)):** `setWorkPriority { colonistId, workType, priority }`(`AI-10`) · `setSchedulePreset { colonistId, preset }`(`AI-11`). 거부 판정 순서: `setWorkPriority` `unknownColonist` → `invalidWorkType` → `invalidPriority` / `setSchedulePreset` `unknownColonist` → `invalidSchedulePreset`. 둘 다 같은 값이면 같은 월드 객체. `setWorkPriority(0)`이 현재 작업의 작업 열이면 즉시 `cancelJob`(`AI-10`). **W2-4 연구 명령 ([`research.md`](research.md), `commandOps.ts`):** `setActiveResearch { nodeId | null }`(`RES-12` — `null` = 해제 + 연구 작업 전부 `cancelJob`, 전환은 RP 유지·작업 유지) · `debugCompleteResearch { nodeId }`(`RES-13`, 개발자 패널). 거부 판정 순서(둘 다): `unknownResearch` → `alreadyResearched` → `lockedByMilestone` → `prerequisitesMissing`. 같은 값이면 같은 월드 객체. **W2-4 `1B` 지시 명령 (`OQ-127` 확정, [`research.md`](research.md) `RES-41`):** `setBillMode { buildingId, billId, mode, target }`(모드·목표를 함께 교체, `done` 유지, 유효성 `isValidBill`) · `moveBill { buildingId, billId, toIndex }`(같은 설비 지시 목록 안 순서 이동, 범위 밖 `toIndex`는 `0 .. length − 1` 클램프). 거부 판정 순서(둘 다): `unknownBuilding` → `unknownBill` → `invalidBill`(`setBillTarget`과 같음 — `moveBill`은 `toIndex`가 정수가 아닐 때). 같은 결과면 같은 월드 객체, 조리 중 작업은 유지, Save 스키마 불변. **`placeBuilding`의 연구 잠금 거부는 `commandRejected`가 아니라 `buildingRejected { reason: 'researchLocked' }`(`WLD-115`).**
  - 출처: `GDD §6-1`, `§6-4`(디버그 패널), `ARCH-12`, 디렉터 W2-4 확정(활성 연구 선택·전환), 디렉터 `OQ-127` 확정(W2-4 `1B`) · 상태: 구현 (`applyCommands`, W2-3 명령 2종 #21) / W2-4 명령 4종 미구현
- **`WLD-13` 이벤트(`SimEvent`)** — `{ id, causeId?, tick, kind, causeKey, payload }` (W2-0: `id`·`causeId`는 `WLD-18`). `tick`은 그 이벤트를 낸 스텝이 시뮬레이션한 틱 번호(증가 전 값). `causeKey ∈ { power, temp, food, injury, mood, combat, labor, system }`: 건설·수확·운반·**설비 완공·방 형성·구역 생성** = `labor`, 쓰러짐·사망 = `injury`, 명령 거부 = `system`. **W2-1 추가 이벤트:** `buildingCompleted`(설비 완공 — 설비에는 `structureCompleted` 대신 이것, `x, y` = 앵커 타일) · `roomFormed`(새로 닫힌 실내 방 1건, `TMP-27`) · `zoneCreated`(구역 생성 성공) · `buildingRepaired`(수리 완료, 원인 `power`, `PWR-31`) · 전력 매시 이벤트(`shelterBatteryLow`·`shelterBatteryDepleted`·`powerShed`·`powerRestored`·`generatorOutOfFuel`·`generatorOverheatWarning`·`generatorOverheated`·`batteryLow`·`batteryShorted`, 원인 `power`) · 날씨·질환 이벤트(`weatherChanged`·`temperatureIllness`, 원인 `temp`). ~~`colonistDied`의 원인 키는 `causes`에 저체온증·열사병이 있으면 `temp`, 아니면 `injury`.~~ (개편 R1로 삭제 — 사망 이벤트 없음, `colonistIncapacitated` 원인 키·`colonyDefeated`는 `WLD-170`·`171`) 이벤트 순서 = 발생 순서. **W2-2 추가 이벤트:** `mealEaten`(식사 1회 완료 — 같은 공급원에서 먹은 단위 수, 원인 `food`) · `cropSown`·`cropHarvested`(파종·수확, 원인 `labor`) · `cropDied`(서리 사망, `food`) · `mealCooked`·`cookingFailed`(조리 완료·실패, `food`) · `foodSpoiled`(부패 소멸, `where` = `ground`·`carried`·`storage`, `food`). `colonistIncapacitated`의 원인 키는 원인에 굶주림(영양실조 0.85)이 있으면 `food`, 아니면 `injury`(탈진 포함), `colonistDied`는 저체온증·열사병 → `temp`, 아니면 굶주림(`starvation`) → `food`, 아니면 `injury`(`HLT-28`). **W2-4 추가 이벤트:** `researchCompleted { nodeId }`(연구 완료, 원인 `labor`, `RES-24`) · `moodCritical { colonistId, mood }`(무드 `< 25` 진입 1회, 원인 `mood`, `MOOD-23`). 둘 다 **마일스톤**(기록장 제외 목록 `WLD-19`에 넣지 않는다 — 14종 유지).
  - 출처: `ARCH-12`, `해석(이 PR)`(`labor`·`system` 원인 키 추가), 디렉터 W2-1 지시(설비·방·전력·온도 이벤트) · 상태: 구현 (`stepWorld` 6단계)
- **`WLD-14` 디버그 시간 스킵** — `debugSkipTicks { ticks: n }`(정수 ≥ 1, 아니면 거부)는 이번 스텝의 정규 틱(일시정지면 생략) 뒤에 **명령 없는 틱 n회**를 일시정지 여부와 무관하게 추가로 시뮬레이션한다. 모든 이벤트를 이어 붙여 반환한다.
  - 출처: `GDD §6-4`(날짜 스킵), `해석(이 PR)` · 상태: 구현 (`stepWorld`)
- **`WLD-15` 배속·일시정지 명령** — `setSpeed { speed }`는 `worldConfig.speedOptions` `[F 1, 3, 6, 12]` 중 하나만 허용(2026-12-01 디렉터 v2 개정: 10× → 12× 수동 4단계), `togglePause`는 `paused`를 뒤집는다.
  - 출처: `GDD §6-3`, `§4-3`, UX v2 개정(2026-12-01, [`UX_V1.md`](../UX_V1.md) `UX-06`) · 상태: 구현 (`applyCommands`; `worldConfig.speedOptions` `[1,3,6,12]` 코드 동기화 완료 — `P0-02` #13)
- **`WLD-16` 게임 달력 (시뮬레이션 소관)** **[개편 R0 개정 → `WLD-164`]** — 달력은 시뮬레이션 순수 함수이며 호스트(일차·시각 표시, 자동 저장 주기)는 이를 재사용만 한다(중복 공식 금지). `D = ticksPerGameDay = hoursPerGameDay [F 24] × ticksPerGameHour [F 375]`, 1일차 00:00부터의 틱 `t = tick + startHour [T 6] × ticksPerGameHour`. `getGameTime(tick) = { day: ⌊t / D⌋ + 1, hour: ⌊(t mod D) / ticksPerGameHour⌋, minute: ⌊((t mod D) mod ticksPerGameHour) × 60 / ticksPerGameHour⌋ }`. 틱 0 = **1일차 06:00(아침 시작)**, 날짜는 00:00에 바뀐다(1일차는 18시간). **표기 (디렉터 2026-12-04 확정):** 기본 모드(온대림 365일, 계절 변화 없음)는 월·연도·계절 없이 **`Day N · HH:MM`**(`N = day`, 시·분 두 자리)만 보여 준다 — 문구 템플릿은 `ko.ts`(`AI-44`). 계절 모드를 넣을 때만 `4계절 × 12~15일` 배지를 덧붙인다(미정). 호스트 자동 저장(`autosaveEveryGameDays = N`)은 `⌊(day(이번 틱) − 1) / N⌋ > ⌊(day(이전 틱) − 1) / N⌋`일 때 1회(달력 날짜 경계 = 자정). 최소 계약 `CalendarConfig = { ticksPerGameHour, hoursPerGameDay, startHour }` — 호스트 설정은 같은 값을 `WORLD_CONFIG`에서 복사한다.
  - 출처: 디렉터 지시(PR-D 2026-12-02 /grill-me `🔴5 A`: `hoursPerGameDay`를 `worldConfig`로 이동 `[F 24]`, `startHour [T 6]`), `ARCH-04`(1h = 375틱), `해석(PR-D)`(1일차 = 00:00 기준 날짜 · 자동 저장 = 달력 자정 경계), 디렉터 W2-3 확정(표기) · 상태: 구현 (`getGameTime`, `ticksPerGameDay`; 호스트 `src/host/calendar.ts` 재사용, W2-3 표기 `formatDayClock` #21)
- **`WLD-17` 매시 계산 틱 분산 (Staggered Hourly Buckets, W2-0)** **[개편 R0 개정 → `WLD-165`]** — 매 게임 1시간(375틱) 계산을 한 틱에 몰지 않도록 도메인 버킷마다 시간 안 오프셋을 둔다: `worldConfig.hourlyOffsets` `[T power 0 · temp 75 · food 150 · needsMood 225 · storyteller 300]`(서로 다른 `[0, ticksPerGameHour)` 정수). `isHourlyDue(tick, bucket, config)` = `tick mod ticksPerGameHour = hourlyOffsets[bucket]`(`tick` = 지금 시뮬레이션하는 틱). 귀결: 버킷마다 정확히 375틱에 1번, 두 버킷이 같은 틱에 겹치지 않음, 결정론. W2-0은 골격만 두고 호출하는 도메인은 없다(`W2-1`~`W2-5`가 각자 버킷에서 실행). 현재 사용: `power`·`temp`(W2-1), `food`(W2-2), **`needsMood`(W2-3 — 스킬 감쇠 `AI-34`, ⑤단계; W2-4 — 같은 버킷 ⑤단계에서 `AI-34` **다음** 무드 매시 갱신 `MOOD-24`/`WLD-116`)**.
  - 출처: 디렉터 W2-0 지시(오프셋 표), `ARCH-04`(매시 계산), `해석(W2-0)`(시그니처 = 틱·버킷·설정, 판정 틱 = 시뮬레이션 틱), 디렉터 W2-1 지시(`power`·`temp` 버킷 실행 — `WLD-11` ②) · 상태: 구현 (`isHourlyDue`)
- **`WLD-18` 이벤트 `id` · `causeId` (W2-0)** — 모든 `SimEvent`에 `id`(정수)를 붙인다: 6단계에서 그 틱(일시정지 스텝은 명령 이벤트, `WLD-14` 스킵 틱은 각 틱)의 이벤트에 발생 순서대로 `world.nextEventSeq`부터 1씩 매기고 `nextEventSeq`를 그만큼 올린다(단조 증가, 재사용 없음, 같은 시드·명령이면 같은 id). 선택적 `causeId`는 원인 이벤트 `id`(연대기 사슬용) — W2-0에는 이를 붙이는 생산자가 없어 항상 없다(필드 부재, `undefined` 금지).
  - 출처: 디렉터 W2-0 지시, `ARCH-12`(원인 키 이벤트), GDD 연대기 카드(원인 사슬), `해석(W2-0)`(번호 = 6단계 플러시, 생산자는 번호 없는 초안 `SimEventDraft`) · 상태: 구현 (`stepWorld` 6단계)
- **`WLD-19` 기록장 `eventLog` (W2-1 마일스톤 필터)** — 기록장에는 **마일스톤 이벤트만** 둔다. `EVENT_LOG_EXCLUDED_KINDS` 10종(`commandRejected` · `blueprintPlaced` · `blueprintRejected` · `buildingRejected` · `blueprintCancelled` · `zoneTileRejected` · `designationRejected` · `harvestCompleted` · `structureCompleted` · `itemsStored`)은 6단계에서 번호를 매겨 `stepWorld` 반환값에는 넣지만 기록장에는 넣지 않는다(구 세이브 v4 → v5 마이그레이션에서도 걸러낸다). 가지치기는 그대로 나이 AND 개수: 그 틱 `T`에 대해 `T − event.tick < maxAgeHours [T 24] × ticksPerGameHour`(= 9,000틱)인 이벤트만 남기고, 그중 **마지막 `maxEntries` `[T 200]`건**만 남긴다. 새 이벤트가 없고 지울 것도 없으면 같은 배열(`ARCH-03`). 기록장은 세이브에 들어간다(`WLD-85`). **W2-2:** 반복성 식량 이벤트 4종 `mealEaten` · `cropSown` · `cropHarvested` · `mealCooked`를 제외 목록에 더한다(총 14종). `cropDied` · `cookingFailed` · `foodSpoiled` · 굶주림 쓰러짐·사망은 마일스톤으로 남는다. v5 → v6 마이그레이션은 기록장을 다시 거르지 않는다(v5 기록장에는 이 4종이 없다).
  - 출처: 디렉터 W2-1 지시(마일스톤만 기록·제외 10종, config화), `해석(W2-1)`(번호는 전 종류, 기록은 선별 — 명령·타일 잡음 제외) · 상태: 구현 (`appendEventLog`, `stepWorld` 6단계)

### 4-3. 월드 생성 · 엔티티

- **`WLD-20` 월드 생성** **[개편 R0 개정 → `MAP-90`]** — `createWorld(seed, config)`: `world.seed = seed >>> 0`(uint32 정규화 — 스트림 파생식의 `ToInt32`와 같은 값이라 `createRngStreams(world.seed) = createRngStreams(seed)`) 저장 → 스트림 생성(`WLD-03`) → `generateMap(rng.mapGen)`(`MAP-04` — **PR-W3-0: 항상 `mountain × east` 협곡 맵**, `map.layout = 'mountainEast'`, `map.canyon` = `MAP-19` 메타. 해치 기준점 `x ≈ 0.41W`라 시작 위치도 서쪽으로 옮겨진다) → 같은 `mapGen` 스트림으로 정착민 `worldConfig.colonistCount` `[F 3]`명 생성: `c1, c2, c3` 순, **W2-3:** 각자 `generateColonistProfile`(`AI-31`·`32` — 직업 버킷·직업명·나이·7대 스킬·재능·단점 슬롯)을 한 번씩 부르고 스트림을 이어 쓴다(이전 `startingSkillLevel 3~6` 균등 추첨은 폐기, 설정 키 제거). XP = 0, 일과 프리셋 = 항목 없음(기본 `standard`), `workedSkillsById = []`. 위치 = 해치 타일 중심, 건강 = 최대, 우선순위 = 모든 작업 열 `workConfig.defaultPriority` `[T 3]`, 창고 = `worldConfig.startingStorage` `[T]`. 생성 직후 방·이동 그래프를 계산해 둔다(`dirtyFlags` 모두 `false`). **W2-0:** `storageFreshness = {}`, `nextEventSeq = 1`, `eventLog = []`. **W2-6:** 시작 리롤 화면은 이 절차를 `createStartDraft`(맵 + 시작 정착민 추첨)·`confirmStartDraft`(초안의 정착민·`mapGen`으로 월드 생성)로 나눠 쓴다([`ai.md`](ai.md) `AI-35`) — `createWorld`의 시그니처·결과는 불변이고, 리롤 0회 확정 결과는 `createWorld`와 같다.
  - 출처: 사용자 지시(정착민 3명), `OQ-104`(시작 스킬 `mapGen`), `GDD §1`(초기 내장 창고), `해석(이 PR)`(스킬 범위·초기 창고량), 디렉터 지시(PR-D: 월드 `seed` 보관), `해석(PR-D)`(uint32 정규화), 디렉터 `OQ-104` 최종안 v3(W2-3 생성 교체), `OQ-316`·디렉터 2026-12-07 `/grill-me`(PR-W3-0: 새 게임 = 협곡 맵 단일 모드) · 상태: 구현 (`createWorld`, W2-3 생성 교체 #21) / PR-W3-0 협곡 맵 구현 (PR-W3-0 2단계)
- **`WLD-21` 정규화 테이블 · 단일 헬퍼** — `spawnColonist`는 모든 정착민 테이블(`positionById`, `healthById`, `lifeById`, `skillsById`, `workPrioritiesById`, `movementById`, `jobById`, `carryById`, W2-2 `needsById`, **W2-3 `skillTalentsById`·`skillXpById`·`profileById`·`workedSkillsById`**, **W2-4 `moodById`(`createMoodState()`, `MOOD-01`)**)에 한 번에 추가하고 `colonistIds` 끝에 붙인다(id = `"c" + 일련번호`). `removeColonist`는 예약 해제(`WLD-51`) 후 모든 테이블과 `colonistIds`에서 지운다 — 어느 테이블에도 유령 키가 남지 않는다(희소 테이블 `foodPolicyById`·**`schedulePresetById`** 포함). **W2-3:** 생성 명세에 `talents`(없으면 전부 `none`)·`profile`(없으면 `null`)을 받는다. XP는 전부 0, `workedSkillsById = []`, 희소 테이블에는 항목을 만들지 않는다.
  - 출처: `ARCH-02`, `해석(W2-3)`(새 테이블 기본값) · 상태: 구현 (`spawnColonist`, `removeColonist`, W2-3 테이블 #21)
- **`WLD-22` 좌표** — 정착민 위치는 연속 실수 `(x, y)`, 현재 타일 = `(⌊x⌋, ⌊y⌋)`. 생성 위치는 타일 중심.
  - 출처: `ARCH-16`, `MAP-01` · 상태: 구현 (`createWorld`, `centerOfTile`, `tileIndexAt`)

### 4-4. 이동

- **`WLD-30` 이동 속도** **[개편 R1 개정 → `WLD-174`: `(1 − painPenalty.moveSpeed) × capacities.moving` 자리에 `(1 − injuryEffect.moveSpeed)`]** — `v = baseTilesPerTick × (1 − painPenalty.moveSpeed) × capacities.moving × tileSpeed(다음 웨이포인트)` (타일/틱). `baseTilesPerTick` `[T 0.25]` = 2.5 타일/실시간초(1×). `painPenalty`·`moving`은 그 틱 `evaluateHealth`·`getCapacities` 결과. **W2-2:** 영양실조 단계의 이동 %(`NDS-42`, `getNeedsEffects().moveSpeedPct`)를 곱한다: `v × (1 + moveSpeedPct / 100)`(`ARCH-11` 파생 — `needs.md` §2 소비처 표).
  - 출처: `OQ-109`(2026-11-30), `HLT-25`, `MAP-31` · 상태: 구현 (`getMoveSpeed`)
- **`WLD-30` 걸음 배율 (`PR-GAIT`, `OQ-335`)** — 위 속도에 그 틱의 걸음 모드(`WLD-142` `getGaitMode`) 배율 `movement.gaitMultiplier[mode]`를 곱한다: `v = baseTilesPerTick × gaitMultiplier[mode] × (1 − painPenalty.moveSpeed) × capacities.moving × tileSpeed(다음 웨이포인트)`, 그다음 영양실조 %·빗물 감속은 지금과 같다. 계약(`1B`): `getMoveSpeed(painPenalty, capacities, tileSpeed, gait, config)` = `getGaitTilesPerTick(gait, config) × (1 − pain) × moving × tileSpeed`(이 순서로 곱한다), `getGaitTilesPerTick(gait, config) = baseTilesPerTick × gaitMultiplier[gait]` — 정착민 이동·적 이동(`CMB-37`)·소집 추정(`WLD-141`)·벤치 아레나(`BNC-20`) 4곳이 같은 헬퍼를 쓴다. 배율 = **쉬는 걸음 `stroll` `[T 0.8]` · 보통 걸음 `walk` `[F 1.0]`(현행 속도 그대로) · 뛰기 `run` `[T 1.3]`**(`1.25`와의 최종 선택은 길 B 3차 속도 비교 GIF·[`ART_PIPELINE.md`](../ART_PIPELINE.md) W2 실기·벤치 뒤 디렉터 결정 — `src/data/movementConfig.ts` 한 곳만 바꾼다).
  - **부상(원칙 ⑦):** 통증·이동 능력·영양실조·빗물은 **같은 걸음 안에서 속도만** 낮춘다 — 걸음 모드는 건강을 보지 않는다(`WLD-142`). 다친 정착민이 뛰면 "느리게 뛰는" 것이지 보통 걸음으로 바뀌지 않는다.
  - **대가 없음(`OQ-335` 결정 3):** 뛰기·쉬는 걸음은 욕구 활동 티어를 바꾸지 않는다 — 이동은 모드와 관계없이 `needsConfig` `move: 'light'`(`NDS-04`). 뛰기의 `'heavy'` 매핑은 4주차 이후 선택지로만 남는다.
  - 출처: `OQ-335` 결정 1·3 (디렉터 2026-12-12), 속터짐 방지 원칙 ①·⑦ · 상태: ✅ 구현 (`PR-GAIT` 2단계, 2026-12-12)
- **`WLD-30` 빗물 감속 (W2-1)** — 비가 오는 동안(`TMP-02` `isRaining`) 다음 웨이포인트 타일에 지붕이 없는 단계는 `weather.rain.outdoorMoveMultiplier` `[T 0.9]`배 속도로 이동한다. 다음 웨이포인트 타일에 지붕(`map.structures.roof[i]`)이 있으면 감속 없음.
  - 출처: `OQ-110`(2026-11-30 결정: 야외 이동 −10%), `해석(W2-1)`(다음 웨이포인트 타일 지붕 판정) · 상태: 구현 (`runColonistActions`)
- **`WLD-142` 걸음 모드 `getGaitMode(world, colonistId, config)` (`PR-GAIT`, `OQ-335`)** — 정착민이 지금 이동한다면 어떤 걸음인지를 돌려주는 **저장하지 않는 순수 파생 조회**(`ARCH-11`): `'stroll'`(쉬는 걸음) · `'walk'`(보통 걸음) · `'run'`(뛰기). 상태·난수·이벤트를 건드리지 않고, **Save v11 스키마는 바뀌지 않는다**(모드를 저장하지 않는다). 4단계 이동(`WLD-31`)이 그 틱 속도(`WLD-30` 걸음 배율)를 정할 때 부르고, 렌더도 같은 함수를 읽는다(`src/sim/world` 공개 API). **렌더의 그림 넘김 규칙은 W2 시험 PR에서 정한다**(`PR-GAIT` `1B` 디렉터 보강 2 — 길 B 3차(PR #48) 실측 보폭이 걷기 0.095타일·뛰기 0.224타일/주기(그림 4장)라 "그림 넘김 속도 = 실제 속도 ÷ 보폭"으로는 1초에 60장(화면 한계)을 넘는 경우가 생긴다. 발 미끄러짐을 얼마나 허용할지는 W2 시험 PR에서 디렉터가 정한다. 게임 규칙(속도)은 바뀌지 않는다).
  - **① 이동 성격 — 그 정착민의 현재 작업(`jobById`)과 단계로 정한다** (계약 `1B`: `getTravelCharacter(job): TravelCharacter` = `'urgent' | 'leisure' | 'work'`, 작업 없음·이동 단계 아님(`isTravelStage` 거짓) = `'work'`):

    | 성격 | 작업 · 단계 | 쉽게 말하면 |
    |---|---|---|
    | **급함** `urgent` | `move` 전부(직접 이동 명령 `moveColonist` · 소집 배치 칸 이동 · 사물함 환복 2구간(사물함 접근 + 배치 칸) · 징집자 이동 · 대피령 구역 밖 → 안 이동 — 모두 같은 `move` 잡, `WLD-52`·`134`·`137`) · `rescue` 전 구간(환자에게 접근 + 침대로 운반) · `tend` 이동(`travel`) | 플레이어가 기다리는 이동, 생명이 걸린 이동 |
    | **휴식** `leisure` | `eat`의 `travel`(공급원으로) · `toTable`(식탁으로) · `sleep`의 `travel`(침대·잘 곳으로) | 아무도 기다리지 않는 쉬러 가는 길 |
    | **작업** `work` | 그 밖의 모든 작업의 이동 단계(`harvest`·`build`·`deliver`·`haul`·`unload`·`refuel`·`repair`·`sow`·`harvestCrop`·`cook`·`research`) | 평소 일하러 가는 길 |
    | (작업 없음 · 이동 단계가 아님) | 작업 취급 | 서 있을 때 — 렌더는 이동 중일 때만 이 값을 쓴다 |

  - **② 상황 보정 — 먼저 맞는 줄이 결과:**

    | 순서 | 조건 | 걸음 |
    |---|---|---|
    | 1 | **습격 진행 중** `combat.raid ≠ null` | `run` — **전원**, 성격 무관(쉬는 걸음 금지 포함) |
    | 2 | 성격 `urgent` | `run` |
    | 3 | 성격 `leisure`이고 아래 **쉬는 걸음 금지 조건**이 하나라도 참 | `walk` |
    | 4 | 성격 `leisure` | `stroll` |
    | 5 | 그 밖(`work`) | `walk` — 평시 작업 이동은 지금 속도(`×1.0`) 그대로 |

    **쉬는 걸음 금지 조건**(줄 3):
    - **습격 예고 중:** `storyteller.plannedRaid ≠ null`이고 그 습격의 경보가 이미 나갔다 — `world.tick ≥ plannedRaid.detectorWarningTick`이거나 기록장(`eventLog`)에 그 `raidId`의 `raidWarning`(레이더 경보, `STY-21`)이 있다. HUD 전투 상태(`UX-14` `combatPhase`)가 `'warning'`이 되는 조건과 **같은 판정**이다(화면에 경보가 떠 있는 동안만 — 경보가 나가기 전 예정 습격은 평시). **판정 함수는 sim 쪽 하나 — `isRaidWarningIssued(world, raidId)`**(`src/sim/world`, `PR-GAIT` `1B` 디렉터 보강 1): `getGaitMode`는 `src/ui/combatHud.ts`를 import하지 않는다(`ARCH-01` sim → ui 금지). HUD `raidWarningIssued`·`combatPhase`는 2단계에서 이 sim 헬퍼를 쓰도록 바꿔 판정을 한 곳에 둔다(동작 불변). 레이더 경보 이벤트는 그 틱 5단계에서 나오므로 4단계 이동은 **다음 틱부터** 경보를 본다(HUD도 같은 틱 끝 화면부터 경보 — 보이는 것 = 실제). 끝난 습격의 옛 `raidWarning`이 기록장에 남아 있어도 `plannedRaid = null`이면 예고 아님(경보 판정은 예정 습격에만 묻는다).
    - **비상 근무 일과표 중:** 그 정착민의 유효 일과표(`AI-02` `getColonistSchedulePreset`)가 `'emergencyWork'`(`OQ-113`·`315`).
    - **허기 심각:** `needs.hunger < ai.preempt.warningHungerBelow` `[F 15]` — `AI-20` 경고 식사(`warningMeal`) 층이 켜지는 허기 조건(새 수치 없음).
    - **피로 심각:** `needs.rest === 0` — `AI-20` 위급 수면(`criticalSleep`) 층의 평시 조건(탈진이 쌓이기 시작하는 지점, `NDS-43`).
  - **습격 예고 중 작업·급함:** 예고 중이라도 작업 이동은 `walk`, 소집·징집·대피(`move`)·지혈·이송은 `run`이다(위 표 그대로 — 예고는 휴식 이동만 `walk`로 올린다).
  - **즉시 반영 · 깜빡임 없음(원칙 ⑥):** 매 틱 다시 계산한다(저장 없음). 상황 변화 — 습격 개시·종료, 경보 발령, 비상 근무 켜기·끄기, 작업·단계 교체(소집·징집·대피 명령 포함) — 는 **다음 이동 틱에 바로** 걸음에 반영된다(양방향: 습격이 끝나면 뛰던 식사 이동은 그 틱부터 쉬는 걸음·보통 걸음으로 돌아간다). 이동 **도중** 욕구 때문에 바뀌는 경우는 **"쉬는 → 보통" 한 방향 한 번뿐**이다 — 허기와 휴식은 깨어서 걷는 동안 줄기만 하므로(`NDS-02`·`11` — 늘어나는 것은 먹기 `NDS-10`·잠자기뿐이고 둘 다 이동이 끝난 뒤다) 금지 조건 "허기 심각"·"피로 심각"은 이동 중 거짓 → 참으로만 바뀐다.
  - **부상(원칙 ⑦):** 건강(통증·이동 능력·행동불능)은 걸음 모드에 들어가지 않는다 — 속도만 `WLD-30`에서 줄어든다. 이송 중인 환자는 스스로 걷지 않으므로(위치 = 수행자 위치, `WLD-137`) 그 정착민의 모드 값은 렌더에서 쓰지 않는다(별도 규칙 없음).
  - **적:** 적(약탈단)은 이 함수를 쓰지 않는다 — 이동 상태(`approach`·`assault`·`retreat`)는 항상 뛰기 배율이다([`combat.md`](combat.md) `CMB-37`, `OQ-335` 결정 2).
  - **4주차+ 예약 매핑 (확장 지점 — 이 PR에서 구현하지 않음):** 새 작업 종류는 ①의 성격 분류에 **반드시** 들어가야 한다(성격 분류는 작업 종류 전체에 대한 빠짐없는 `switch` — 새 종류를 빼먹으면 타입 검사가 실패한다). 예약: 소방(`OQ-111`)·광란 붕괴 → `urgent` · 배회(`wander`)·오락(`recreation`)·방황·폭식 → `leisure`(배회·오락은 `move`가 아니라 별도 작업 종류로 분리) · 사냥(`OQ-402`) → `work` · 자가 입원·극한 체온 피난 → `urgent`. 상황 보정 ②는 그대로 적용된다.
  - **`해석(PR-GAIT 1A)`:** 모드 식별자 `stroll`/`walk`/`run` · 성격 3분류 + 상황 보정 5줄 구조 · 습격 예고 판정 = HUD `'warning'` 판정 · 예고 중 휴식 이동도 `walk` · 허기 심각 = `warningHungerBelow`, 피로 심각 = `rest === 0`(`criticalMalnutritionAtOrAbove`·`emergencyExhaustionAtOrAbove` 미사용 — 이동 중 단조성 보장, 비상 근무는 이미 금지 조건) · 허기·피로 중 하나라도 심각하면 식사·수면 이동 둘 다 `walk` · 매 틱 파생 + "쉬는 → 보통" 1회 전환 허용 · 상황 종료도 즉시 반영 · 대피령만 켜진 평시(예고·진행 없음)의 구역 안 식사·수면은 쉬는 걸음 유지(결정에 없는 조건을 더하지 않음) · 작업 없음 = `walk`(습격 중 `run`).
  - 출처: `OQ-335` 결정 1~5·구현 필수 항목 1·5 (디렉터 2026-12-12), 속터짐 방지 원칙 ①~⑦, `AI-02`·`20`, `STY-21`, `UX-14`, `ARCH-11` · 상태: ✅ 구현 (`PR-GAIT` 2단계, 2026-12-12)
- **`WLD-31` 경로 추종** — 틱 시작 시 `v`를 한 번 계산해 이번 틱 이동 예산으로 쓴다. 다음 웨이포인트 중심까지 직선 거리 `d ≤ 남은 예산`이면 중심으로 이동하고 웨이포인트를 꺼낸 뒤 남은 예산으로 계속, 아니면 그 방향으로 예산만큼 이동하고 끝낸다.
  - 출처: `해석(이 PR)` · 상태: 구현 (`runColonistActions`)
- **`WLD-32` 막힌 경로** — 다음 웨이포인트로 향하기 전에 그 타일이 통과 불가(`MAP-30`, 현재 맵 기준)면 현재 타일에서 작업 목표 집합까지 다시 탐색한다(`findPathToAny`, `nav` 기준). 경로가 없고 이미 목표에 있지도 않으면 작업을 취소한다(`WLD-51`).
  - **`PR-S` S2 (독립 검수 반영 2026-12-15):** 지금 칸 → 다음 웨이포인트 경계가 `'blocked'`(`MAP-79` 방벽 바깥 면 — 경로를 정한 뒤 방벽이 완공됨)여도 통과 불가 타일과 똑같이 다시 탐색한다(`WLD-154`).
  - 출처: `ARCH-09`, `해석(이 PR)` · 상태: 구현 (`runColonistActions`)
- **`WLD-33` 완공 밀어내기** — 통과 불가 구조물·설비(`passable: false`)가 완공되면 그 **발자국**(구조물 = 1칸, 설비 = `MAP-51`) 위 정착민은 작업 취소(`WLD-51`) 후, 바닥 아이템은 그대로(그 아이템을 예약한 작업은 취소) **접근 타일**(`MAP-54`) 중 자기 타일에서 맨해튼 거리가 가장 가까운 칸(동률은 작은 타일 인덱스) 중심으로 옮긴다. 접근 타일이 없으면 그대로 둔다. 1칸 구조물에서는 W1 규칙("4방향 고정 순서 첫 통과 가능 이웃")과 같다(W2-0 개정).
  - 출처: `해석(이 PR)`, `해석(W2-0)`(다중 타일: 가장 가까운 접근 타일) · 상태: 구현 (`runColonistActions` 4단계, 밀어내기 내부 `displace`)

### 4-5. 예약 잠금표와 작업 루프

- **`WLD-40` 예약 키** — `designation:<i>`, `blueprint:<layer>:<i>`, `item:<itemId>`, **`refuel:<buildingId>`(W2-1 `WLD-55`)**, **`repair:<buildingId>`(W2-1 `WLD-56`)**, **`bench:<buildingId>`(W2-4 연구대 1명, `WLD-114`)**, **`structureRepair:<key>`(`PR-R` 구조물 수리 1명, `WLD-151` — `key` = `MAP-70` 체력 키)**. 식탁은 예약 키를 잡지 않는다(비독점, `WLD-113`). 한 키에는 정착민 1명만. 작업이 예약을 가지면 `job.reservedKey`에 그 키를 적고 `reservations[key] === 그 정착민`이어야 한다.
  - 출처: `ARCH-08` · 상태: 구현 (`assignJobs`, `cancelJob`)
- **`WLD-41` 작업 후보** — 이미 예약된 키는 제외. 모든 후보는 목표 타일 중 하나가 정착민 현재 타일과 같은 연결 영역(`PTH-06`)이어야 한다. **(`PR-R` 개정: 같은 연결 영역 = 같은 강연결 성분 — 갔다가 돌아올 수 있는 곳만 후보다 `PTH-10`, 사용처 목록 `WLD-153`. 한쪽 방향 길이 없는 지금은 결과가 같다.)**
  | 후보 | 작업 열 · 스킬 (`workConfig`) | 조건 | 목표 타일 |
  |---|---|---|---|
  | 수확 `harvest` | `designationWork[kind]` (채굴·해체·철거 = 건설/건설, 벌목 = 원예/원예) | 지정 존재 | 대상 발자국(`getTargetFootprint` — 설비 철거면 설비 전체)의 접근 타일(`MAP-54`) |
  | 자원 투입 `deliver` | `construction` | 청사진에 모자란 자원 중 `창고 − 진행 중 투입 예약량 ≥ 1`인 것이 있음 | ① 해치 ② 청사진 발자국의 접근 타일 |
  | 건설 `build` | `construction` | 모든 비용 투입 완료 + 건설 스킬 `≥ getBlueprintSkillHurdle`(구조물·설비 표) | 청사진 발자국의 접근 타일 |
  | 운반 `haul` | `hauling` | 바닥 아이템 | ① 아이템 타일 ② 해치 |
  | **연구 `research` (W2-4)** | `workConfig.research` (연구 / `research`) | 활성 연구 있음 + 예약 안 된 완공 연구대 (`WLD-114`) | 연구대 발자국의 접근 타일 |
  - W2-0: 1칸 대상의 접근 타일 = 기존 "4방향 통과 가능 이웃"(같은 집합·같은 순서). 설비 청사진의 `WLD-42` 레이어 동률 순위는 `building`.
  - **`PR-AC` 개정 (2026-12-15, `WLD-158` ①):** 건설 `build` 조건에 "청사진 발자국에 나무 · 덤불(`clearForBuild` 오브젝트)이 남아 있지 않음"(`isBlueprintAwaitingClear` 거짓, [`map.md`](map.md) `MAP-82` ⑥)을 더한다. 자원 투입 `deliver`는 그대로다. 자동 베기 지정(`autoClear`)의 수확 후보는 보통 지정과 같다(`designationWork[kind]` — 벌목 · 채집 = 원예/원예).
  - 출처: `GDD §2-1`(채굴 = 건설, 벌목 = 원예), `GDD §2-5`, `ARCH-08`, `해석(이 PR)`, `해석(W2-0)`(다중 타일 = 발자국 주변 접근 타일) · 상태: 구현 (`assignJobs`) / `PR-AC` 개정 — 구현
- **`WLD-42` 결정론적 선택 순서** — 우선순위(1이 먼저, 0은 제외) → `workConfig.workTypeOrder` 순서(GDD 11종: 소방 → 환자 → 치료 → 조리 → 사냥 → 건설 → 원예 → 제작 → 운반 → 청소 → 연구) → 정착민 타일과 대상 타일의 맨해튼 거리 → 대상 타일 인덱스 → 후보 종류(`harvest → deliver → build → haul`) → 레이어(`building → floor → roof`) → 아이템 일련번호. `Object.keys` 순서에 의존하지 않는다.
  - 출처: `ARCH-08`, `GDD §2-5`, `OQ-111`(소방 자리 유지) · 상태: 구현 (`assignJobs`)
- **`WLD-43` 할당** — 3단계에서 `colonistIds` 순으로, 생존·비행동불능이고 작업이 없는 정착민에게 최우선 후보 1개를 주고 즉시 예약한다(다음 정착민은 그 예약을 본다). 경로는 `findPathToAny`로 계산한다.
  - 출처: `ARCH-08` · 상태: 구현 (`assignJobs`, `stepWorld` 3단계)
- **`WLD-44` 운반량** — 운반: `min(아이템 개수, carryCapacity [T 75])`, 남은 개수는 같은 아이템에 남는다. 투입: `RESOURCE_IDS` 순으로 모자란 첫 자원 `r`에 대해 `min(모자란 양, carryCapacity, 창고[r] − 진행 중 투입 예약량[r])`. 진행 중 투입 예약량 = 해치로 가는 중인 투입 작업들의 `amount` 합.
  - 출처: `해석(이 PR)` · 상태: 구현 (`assignJobs`, `runColonistActions`)
- **`WLD-45` 한 틱에 이동 또는 작업** — 4단계에서 정착민마다 ① 경로가 남아 있으면 이동(`WLD-31`)하고, 이동으로 경로가 비면 같은 틱에 도착 처리 ② 틱 시작부터 경로가 비어 있고 이동형 단계(`travel`·`toStorage`·`toSite`·`toItem`·`move`)면 곧바로 도착 처리(할당 시 이미 목적지에 있던 경우) ③ 틱 시작부터 경로가 비어 있고 `work` 단계면 작업 진척 1회(`workDone += 작업 속도`), `workDone ≥ 필요 작업량`(`MAP-25`)이면 완료. 도착 처리: `travel → work` 전환(진척은 다음 틱부터), 운반·투입은 집기/넣기와 다음 구간 경로 계산(`WLD-48`, `WLD-49`), `move`는 작업 종료. 도착 처리한 틱에는 더 움직이지 않는다.
  - 출처: `ARCH-06`(4단계), `해석(이 PR)` · 상태: 구현 (`runColonistActions`, `stepWorld` 4단계)
- **`WLD-46` 작업 속도** **[개편 R1 개정 → `WLD-174`: `capacities.manipulation × capacities.consciousness` 자리에 `(1 − injuryEffect.workSpeed)`]** — `max(minWorkSpeed [T 0.1], skillSpeedByLevel[레벨] × (1 + Σ% 보정) × capacities.manipulation × capacities.consciousness)`. `skillSpeedByLevel` `[T]` **13칸(W2-3, `OQ-105` 연장)** = `0.20 + 0.16 × 레벨`(0레벨 0.20 → 5레벨 1.00 → 10레벨 1.80 → 12레벨 2.12, `AI-30`). 1주차 `Σ% 보정 = 0`. **W2-2:** `Σ% 보정`에 영양실조 단계의 작업 %(`NDS-42`, `getNeedsEffects().workSpeedPct` — 경미 −10 / 중증 −25 / 위중 −50)를 더한다(`ARCH-11`, 파생). 조리 속도도 같은 식(`workConfig.cooking` 스킬).
  - 출처: `OQ-105`(2026-11-30, W2-3 13칸 연장), `ARCH-11` · 상태: 구현 (`getWorkSpeed`) · 13칸 표 반영 (W2-3 `1B` 설정)
- **`WLD-47` 수확 완료** — `completeHarvest`(`MAP-26`) 산출을 `RESOURCE_IDS` 순으로 대상 타일(설비 철거면 기준 타일)에 자원별 바닥 아이템 1묶음씩(개수 > 0만, 신선도 = `initialFreshness` `WLD-93`) 떨어뜨린다. 예약 해제, 작업 종료, `harvestCompleted` 이벤트. **W2-4.5 ① (철거 유령 정리):** 설비 철거(`demolish`)가 완공 설비를 제거한 **같은 틱**에, 그 설비를 대상으로 하는 모든 작업(`repair`·`refuel`·`cook` = `buildingId`, `sleep` = `bedId`, `research` = `benchId`)을 정착민마다 `cancelJob`(`WLD-51`)하고 `billsByBuildingId[String(id)]`를 삭제한다(고아 지시가 세이브에 남지 않음 — Save v9 형태 불변). (상태: 구현 — W2-4.5 2단계)
  - **`PR-AC` 개정 (2026-12-15, `WLD-158` ②):** `autoClear` 채집 지정의 완료는 `FOOD-20` 채집 규칙 대신 `WLD-158` ②를 따른다(덤불 제거 · 익었을 때만 열매 · 재성장 기록 삭제).
  - 출처: `GDD §1`, `해석(이 PR)` · 상태: 구현 (`runColonistActions`) / `PR-AC` 개정 — 구현
- **`WLD-48` 운반** — 아이템 타일 도착 → 집기(아이템 예약 해제, `reservedKey = null`, 품목·신선도 유지) → 해치로 경로 → 도착 시 창고에 넣기(`WLD-94` `depositToStorage`), 작업 종료, `itemsStored { itemKind, amount, colonistId }` 이벤트.
  - 출처: 사용자 지시(바닥 드롭 → 쉘터 내장 창고) · 상태: 구현 (`runColonistActions`)
- **`WLD-49` 자원 투입** — 해치 도착 → 창고에서 `min(예약량, 창고 잔량)` 꺼내 들기(0이면 작업 취소) → 대상 이웃으로 경로 → 도착 시 `blueprint.delivered`에 더하기, 예약 해제, 작업 종료.
  - 출처: `해석(이 PR)` · 상태: 구현 (`runColonistActions`)
- **`WLD-50` 건설 완료** — `completeBlueprint`(`MAP-27`), 밀어내기(`WLD-33`, 통과 불가 구조물·설비만), 예약 해제, 작업 종료, `structureCompleted { structure: 청사진 종류, x, y: 기준 타일 }` 이벤트.
  - 출처: `해석(이 PR)` · 상태: 구현 (`runColonistActions`, `completeBlueprint`)
- **`WLD-51` 예약 해제 불변식** — 다음 경우 그 정착민의 **모든 예약을 즉시 해제**하고 `job = null`, 경로 비우기, 들고 있던 자원은 현재 타일에 바닥 아이템으로 떨어뜨린다: 쓰러짐·사망(5단계), 이동 명령, 대상 소멸(청사진·지정 취소·Undo, 아이템 밀어내기), 경로 막힘(`WLD-32`), 밀어내기(`WLD-33`), 제거(`removeColonist`). **매 틱 끝 불변식:** 예약표의 모든 정착민은 생존·비행동불능이고 그 작업의 `reservedKey`가 그 키다. **W2-4.5:** 대상 소멸 경우에 설비 철거 완료(`WLD-47` ①)·구역 삭제/타일 제거/설정 변경(`WLD-104`·`108` ②)·화로 정지(`WLD-109` ③)·조리 재료 부패(`WLD-112` ③)를 추가한다. (상태: 구현 — W2-4.5 2단계)
  - 출처: `ARCH-08` · 상태: 구현 (`cancelJob`)
- **`WLD-53` 설비 배치 명령 (W2-0)** — `placeBuilding { building, x, y, rotation }` → `placeBuildingBlueprint`(`MAP-53`, `(x, y)` = 기준 타일). 놓이면 `blueprintPlaced { structure: building, x, y }`, 거부되면 `buildingRejected { building, x, y, rotation, reason }`(`labor`). 이후 투입·건설·취소·Undo·철거는 구조물과 같은 공통 경로(`WLD-41`~`50`, `WLD-71`: 환급은 기준 타일, 예약 키 `blueprint:building:<anchor>`).
  - **W2-4:** `placeBuildingBlueprint`를 부르기 **전에** 연구 잠금을 검사한다(`WLD-115`).
  - 출처: 디렉터 W2-0 지시(다중 타일 청사진 공통 경로), `해석(W2-0)`(1명령 1설비, 별도 거부 이벤트) · 상태: 구현 (`applyCommands`)
- ~~**`WLD-54` 구역 명령 (W2-0)**~~ **[개편 R0로 삭제]** — `createZone { zone, tiles }`: 설정이 `isValidZoneSettings`(`MAP-60`)가 아니면 `commandRejected(invalidZoneSettings)`, 아니면 `createZone`(`MAP-61`) + 거부 타일마다 `zoneTileRejected { zoneId: null, x, y, reason }`. `addZoneTiles { zoneId, tiles }`·`removeZoneTiles { zoneId, tiles }`·`deleteZone { zoneId }`: 없는 구역이면 `commandRejected(unknownZone)`, 추가 거부 타일은 `zoneTileRejected { zoneId, … }`. 구역 명령은 변경 깃발·캐시를 건드리지 않는다.
  - 출처: 디렉터 W2-0 지시(구역 `SimCommand`), `해석(W2-0)`(거부 이벤트 형식) · 상태: 구현 (`applyCommands`)
- **`WLD-52` 이동 명령** — `moveColonist { colonistId, x, y }`: 대상 타일이 격자 안·통과 가능·같은 연결 영역이어야 한다(아니면 `commandRejected`). **(`PR-R` 개정: '같은 연결 영역' 대신 **한쪽 도달** `canReachRegion(nav.regionGraph, 정착민 지역, 대상 지역)`(`PTH-11`) — 플레이어가 직접 내린 이동은 돌아올 길이 없어도 받는다(~~S2 방벽에서 바깥으로 내려가기~~ — 2026-12-14 정정으로 바깥 면이 양방향으로 막혀, S2 방벽에는 한쪽 방향 경계가 남지 않는다. 그래서 지금은 결과가 같다). 한쪽 방향 길이 없는 지금은 결과가 같다. `WLD-153`)** 기존 작업 취소(`WLD-51`) 후 `move` 작업으로 경로를 따라가고, 도착하면 작업 종료(다음 틱부터 자동 작업 복귀).
  - 출처: 사용자 지시, `ARCH-08` · 상태: 구현 (`applyCommands`)
- **`WLD-55` 급유 작업 (`refuel`, 운반 일)** — 연료 발전기의 `autoRefuel`이 켜져 있고 연료가 `fuelCapacity × refuelBelowRatio` 미만이면, 일 없는 운반꾼이 해치 창고에서 그 발전기의 `fuelItem`(목재)을 `amount`(1 이상 정수)만큼 주장하고 날라 채운다. `reservedKey` = `refuel:<buildingId>`, `stage` = `toStorage`(해치로 감) → `toSite`(현장으로 감). `toStorage` 단계에서는 `amount`가 그 발전기 연료의 창고 주장량으로 셈된다(투입 작업의 주장과 같은 방식). 작업 종류 = `WorkConfig.hauling` 운반 일(스킬 없음). 현장 도착 시 발전기 슬롯 `fuel`에 더해진다(`PWR-12`).
  - 출처: 디렉터 W2-1 지시, `해석(W2-1)`(창고 주장·운반 경로 — `RefuelJob` 계약) · 상태: 구현 (`assignJobs`, `runColonistActions`)
- **`WLD-56` 수리 작업 (`repair`, 건설 일)** — `designateRepair`는 고장(`broken`) 설비에만 통하고(`WLD-12`, 아니면 `notBroken`), `repairRequested`를 켠다. 건설 일꾼이 `PowerConfig.repair.cost`(부품)를 창고에서 꺼내(`해석(W2-1)`: 배정 시점에 필요, 완료 시점에 소모 — 없으면 작업 취소) 현장으로 가서 `repair.workTicks`만큼 `work` 단계로 작업하면 `broken false`·`repairRequested false`·`durability 1`·`heat 0`으로 복구하고 `buildingRepaired`(원인 `power`)를 낸다(`PWR-31`). 작업 종류·스킬 = `WorkConfig.construction`(건설).
  - 출처: 디렉터 W2-1 지시, `해석(W2-1)`(비용 시점·건설 일 — `RepairJob` 계약) · 상태: 구현 (`assignJobs`, `runColonistActions`)

### 4-6. 건강 연동

- ~~**`WLD-60` 출혈 진행**~~ (개편 R1로 삭제 → `WLD-170`) — 4단계 끝에 생존 정착민마다 `advanceHealth(hours = 1 / ticksPerGameHour)`. 출혈 속도 0이고 혈액 손실 0이면 건너뛰어 같은 객체를 유지한다(`ARCH-03`).
  - 출처: `HLT-09~12`, `ARCH-04` · 상태: 구현 (`stepWorld` 4단계)
- ~~**`WLD-61` 쓰러짐·사망 처리**~~ (개편 R1로 삭제 → `WLD-170`·`171`) — 5단계에서 `evaluateHealth(context = { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null })`. 이전 `lifeById`와 비교해 `incapacitated`로 바뀌면 `colonistIncapacitated`, `dead`로 바뀌면 `colonistDied`(원인 목록 포함), 그리고 `WLD-51` 해제. 3·4단계는 그 시점 평가가 생존·비행동불능인 정착민만 처리한다.
  - 출처: `HLT-15~18`, `ARCH-08` · 상태: 구현 (`stepWorld` 5단계)
- ~~**`WLD-62` 디버그 피해**~~ (개편 R1로 삭제 → `WLD-172`) — `debugDamageColonist { colonistId, part, amount }` → `applyDamage(…, traits = [])`.
  - 출처: `GDD §6-4`(디버그 패널) · 상태: 구현 (`applyCommands`)

### 4-7. 맵 연동 · 창고

- **`WLD-70` Dirty 재계산** — 시뮬레이션되는 틱마다 2단계와 6단계에서 `map.dirtyFlags`(W2-0 `MAP-28`, 이전 `gridDirty`)가 하나라도 켜져 있으면 켜진 깃발의 캐시만 다시 만들고(`WLD-72`) 깃발을 모두 끈다 — `room` → `computeRooms`(`MAP-40`), `nav` → `nav`(`passable` = `MAP-30`, `moveCost` = `1 / tileSpeed`, `regionByTile` = `PTH-06`, `WLD-73`). **(`PR-R`) 캐시를 다시 만들기 전에 `nav` 또는 `room` 깃발이 켜져 있으면 지붕 붕괴(`WLD-152`)를 먼저 한다.** 6단계 재생성 덕분에 1틱 이상 진행한 `stepWorld`의 반환 월드는 **항상 깃발이 모두 꺼져 있고**(틱 경계의 파생 캐시는 언제나 현재 맵과 일치)이고, 2단계는 명령이나 외부 구성으로 더러워진 채 들어온 월드만 처리한다. 재계산 횟수는 맵 변경 1회당 1회로 이전과 같다(시점만 다음 틱 2단계 → 같은 틱 6단계).
  - 출처: `ARCH-09`, `MAP-41`, `해석(PR-B)`(6단계 재생성 — 세이브에서 캐시를 빼도 `WLD-83` 100% 유지) · 상태: 구현 (`stepWorld` 2·6단계, `buildNav`)
- **`WLD-72` 선택적 재계산 (W2-0)** — 깃발별로 해당 캐시만 갱신한다: `nav`만 → 방 캐시(`roomIdByTile`·`rooms`) 같은 참조, `room`만 → `nav` 같은 참조, `power`만 → W2-0에는 전력 캐시가 없어 깃발만 끈다(`W2-1`이 여기에 전력망 재계산을 붙인다). 귀결: 지붕 완공은 이동 그래프를, 전선 완공은 이동 그래프·방을, 바닥 완공은 방을 다시 계산하지 않는다.
  - 출처: 디렉터 W2-0 지시("켜진 깃발의 캐시만 선택적으로 갱신"), `ARCH-04` · 상태: 구현 (`stepWorld` 2·6단계)
- **`WLD-73` TypedArray 이동 그래프 (W2-0)** — `nav.passable: Uint8Array`(1 = 통과), `nav.moveCost: Float32Array`(`1 / tileSpeed`의 float32 값), `nav.regionByTile: Int32Array`(`PTH-06`). 세이브 제외·로드 시 재계산(`WLD-80`), 제자리 수정 없음(재생성 시 새 배열). 경로탐색(`PTH`)은 불리언 배열·TypedArray 격자를 같은 결과로 다룬다. **W2-4.5 ⑤:** `nav.minMoveCost` = 통과 가능 타일 `moveCost` 최솟값(float32 값 그대로), `buildNav`가 재생성마다 1회 계산해 둔다(세이브 제외) — `PTH-03` 휴리스틱 배율 캐시, 경로 결과 불변. (상태: 구현 — W2-4.5 2단계)
  - 출처: 디렉터 W2-0 지시, `ARCH-13`(TypedArray 허용, 2026-12-02) · 상태: 구현 (`buildNav`, `computeRegions`)
  - **`PR-R` 개정 (2026-12-13):** `nav.regionByTile` = **강연결 성분 라벨**(`PTH-10` — 서로 오갈 수 있는 칸끼리 같은 라벨), 새 파생 필드 **`nav.regionGraph: RegionGraph`**(`PTH-11` — 지역 사이 한쪽 방향 간선) — `buildNav`가 같은 시점에 함께 만든다(세이브 제외). 정착민 격자의 방향 차단 `exitBlocked`(`PTH-09`)는 `PR-R`에서 비어 있다(S2 방벽 내려가기에서 채움) — 그래서 지금은 라벨이 4연결 성분과 같고 지역 그래프에 간선이 없다(회귀 테스트). 정착민 격자 = `PTH-12` 정착민 격자(`MAP-74` 정착민 `open`).
  - 출처: 디렉터 메시지 R(지역 판정 — 한쪽 방향 길이 생겨도 뜻이 맞아야 함), `해석(PR-R 1A)`(g: 강연결 성분 채택 — [`map.md`](map.md) `PTH-10`) · 상태: `1B`, 2단계
  - **`PR-S` S2 개정 (2026-12-14):** `buildNav`가 정착민 격자의 **`nav.exitBlocked` = `computeColonistExitBlocked(map, build)`**([`map.md`](map.md) `MAP-80` — 방벽 바깥 면으로 오르기 금지)를 함께 만든다(파생 · 세이브 제외 · `nav` 깃발 때 재생성). 그래서 지역 라벨 · 지역 그래프 · 모든 정착민 경로가 "밖에서 안으로는 성문으로만"을 따른다. 방벽이 없으면 모두 0(지금과 같음).
- **`WLD-71` 청사진 취소 환급** — 취소된 청사진의 `delivered`는 `RESOURCE_IDS` 순으로 청사진 타일에 바닥 아이템으로 떨어뜨린다. 그 청사진을 예약한 작업은 취소(`WLD-51`).
  - 출처: `해석(이 PR)` · 상태: 구현 (`applyCommands`)
- **`WLD-90` 쉘터 내장 창고** — 자원 `wood`·`stone`·`steel`·`parts`(항상 키 존재). 시작량 `[T]`(`worldConfig.startingStorage`). `debugAddResource { resource, amount }`는 `max(0, 현재 + amount)`. W2-0: 다른 품목은 입고 시 키가 생긴다(`WLD-94`, 없으면 0). **W2-2:** 시작 창고에 보존식 `[F 15]`이 더해진다(`worldConfig.startingStorage.preservedMeal`, 쉘터 비상식). **`PR-W3-2A` (`OQ-325`):** 원자재에 직물 `textile`이 더해져 5종(항상 키 존재), 쉘터 비상 키트 = 시작 창고에 직물 `[T 20]`과 비상 개인 연막 `emergencySmoke` `[F 3]`(장비 범주 품목, `WLD-134`에서 개인 보조 칸으로 장착). `debugAddResource`로 늘린 양 중 해치 가상 슬롯(`WLD-102`, 8칸)에 들어가지 않는 몫은 해치 타일에 바닥 묶음(`maxStack` 단위, `initialFreshness`)으로 떨어진다 — 감소(음수)는 그대로 `max(0, 현재 + amount)`.
  - 출처: `GDD §1`(초기 내장 창고), `GDD §3-1`, `해석(이 PR)`(1주차 자원 4종·시작량) · 상태: 구현 (`createWorld`, `applyCommands`)

### 4-10. 아이템 품목 · 신선도 · 해치 입고 (W2-0)

- **`WLD-91` 아이템 품목 레지스트리** — `itemConfig.items.<ItemKindId>` 10종: 원자재 `wood`·`stone`·`steel`·`parts`(= `ResourceId`, 같은 순서) + 식재료 `rice`·`sweetPotato`·`wildBerry` + 조리식 `simpleMeal`·`fineMeal` + `preservedMeal`. 속성: `category`(`material` / `rawFood` / `cookedMeal` / `preservedFood`), `maxStack` `[T]`(원자재·식재료 75, 식사·보존식 10 — `OQ-126` 확정 시 config만 교체), `spoilageGroup`(`none` 부패 없음 / `long` 20일 / `short` 3일 — GDD 조각 ④: 조리식 단기, 벼·고구마·베리 장기, 보존식·원자재 없음). 부패 판정 `isPerishable` = `spoilageGroup ≠ none`. 부패 속도 계산은 `W2-2`. **W2-2 (`OQ-126` 확정):** `maxStack` = 원자재 75 · 벼·고구마·베리 75 · 조리식(간편·일반) 10 · 보존식 20 `[F]`. 부패 속도·온도·노출은 `FOOD-40`~`42`.
  - 출처: 디렉터 W2-0 지시(품목·범주·`maxStack` 임시값), GDD Block 3 조각 ④(보존 수명 3그룹·일반 자원 열화 삭제), `OQ-123`(조리식), `ARCH-18` · 상태: 구현 (config `src/data/itemConfig.ts`, `isPerishable`)
- **`WLD-92` 묶음 병합 (순수 유틸)** — `mergeStacks(kind, target, incoming)`: 옮길 수 = `min(incoming.amount, max(0, maxStack − target.amount))`, 결과 개수 = 합, 신선도 = 부패 품목이면 개수 가중평균 `(a·fa + m·fi) / (a + m)`, 아니면 `null`. 못 옮긴 나머지는 들어온 신선도 그대로 `overflow`. 아무것도 못 옮기면 `target` 객체 그대로. 잘못된 묶음(개수가 1 이상 정수가 아님, 신선도가 품목 규칙과 어긋남)은 `RangeError('invalidStack')`. W2-0은 바닥 드롭·운반에 병합을 쓰지 않는다(묶음 상한·드롭 병합은 `OQ-126` → `W2-2`). **W2-2:** 적치 칸으로의 운반 도착(`WLD-104`)에서 같은 품목 묶음이 있으면 `mergeStacks`로 합치고, `overflow`는 같은 타일에 새 묶음으로 둔다(정상 경로에서는 배정 시 남은 칸만큼만 들므로 생기지 않는다).
  - 출처: 디렉터 W2-0 지시(가중평균 신선도·`maxStack` 초과분), GDD 조각 ④("동일 품목 스택 병합 시 가중 평균") · 상태: 구현 (`mergeStacks`)
- **`WLD-93` 바닥 아이템·운반 묶음의 품목·신선도** — `GroundItem = { id, seq, itemKind, amount, tile, freshness }`, `CarriedStack = { itemKind, amount, freshness }`(1주차 `resource` → `itemKind`, v3 세이브는 `WLD-85`로 변환). `freshness`는 비부패 품목 `null`, 부패 품목 `0..1`. 새로 생기는 묶음의 신선도 = `initialFreshness`(부패 1, 아니면 `null`). 창고에서 꺼낸 투입용 원자재는 `null`.
  - 출처: 디렉터 W2-0 지시(`itemKind`·`freshness`) · 상태: 구현 (`dropItem`, `runColonistActions`)
- **`WLD-94` 해치 내장 창고 입고** — `depositToStorage(world, itemKind, amount, freshness)`: `storage[itemKind] += amount`(창고는 묶음 상한 없음); 부패 품목이면 `storageFreshness[itemKind]` = 기존 저장량과의 개수 가중평균(처음이면 입고분 그대로). 원자재 동작(투입 출고 `WLD-49`, 디버그 `WLD-90`)은 그대로다. 해치 상온 부패 ×1.0 적용은 `W2-2`가 `storageFreshness`에 붙인다.
  - 출처: 디렉터 W2-0 지시(기존 `storage` 원자재 동작 유지 + `W2-2` 식량 보관 대비), `해석(W2-0)`(창고 = 품목별 개수 + 부패 품목 가중평균 신선도, 운반은 모든 품목을 해치로 — 구역 목적지는 `OQ-126`) · 상태: 구현 (`depositToStorage`)

### 4-11. 욕구 · 식량 · 적치 통합 (W2-2)

> 순수 규칙은 [`needs.md`](needs.md)(`NDS`)·[`food.md`](food.md)(`FOOD`)·[`map.md`](map.md)(`MAP-60`~`62`). 여기는 월드가 그 함수를 **언제·어떤 입력으로** 부르고 결과를 어디에 쓰는지만 정한다. 새 조회 함수는 `NeedsFoodWorldApi`(`src/sim/world/types/api.ts`).

**공급원 · 활동 (`WLD-100`·`101`)**

- **`WLD-100` 공급원과 주장 (파생, 저장 안 함)** **[개편 R0 개정 → `WLD-166`]** — 건설·급유 투입, 조리 재료, 음식은 **해치 창고**와 **모든 바닥 묶음**(적치 구역 안·밖, 구역 필터 거부 여부 무관 — 디렉터 결정 2026-12-03, 1단계 전수 검수 보정)에서 가져온다. 단, 운반 작업이 집으려고 예약한 묶음(`item:<id>` 예약이 걸린 묶음, `WLD-103`)은 공급원이 아니다. 주장(`getSupplyClaims`)은 작업에서 파생: `deliver`·`refuel`·`unload`의 `toStorage` 단계 수량, `eat`의 `travel` 단계 1단위, `cook`의 아직 집지 않은 재료, **수리 작업의 `power.repair.cost`(단계 무관, 완료 시 소비 — W2-1 메모)**. 공급원별 가용량 = 개수 − 주장. 여러 공급원이 있으면 정착민 타일에서 **맨해튼 거리**가 가까운 곳, 동률이면 창고 → 바닥 묶음 `seq` 순. 수리 비용은 창고 주장만 한다.
  - 출처: 디렉터 W2-2 지시(§C "해치와 적치 구역 바닥 아이템 양쪽에서 공급", W2-1 메모 `storageClaims` + 수리 비용), **디렉터 결정 2026-12-03(구역 밖 바닥 묶음도 직접 공급원)**, `ARCH-08`, `해석(W2-2)`(거리·동률·수리 비용은 창고만·운반 예약 묶음 제외) · 상태: 구현 (`getSupplyClaims`)
- **`WLD-101` 욕구 활동 유도** — `getColonistActivity`(첫 일치): 없음~~·사망~~ → `null`(개편 R1: 사망 없음) / 행동불능 → `sleep`·`floor`(쓰러져 누움) / `sleep` 작업의 `sleep` 단계 → `sleep`(침대면 `bed`, 아니면 `floor`) / **`eat` 작업의 `eat` 단계 → `eat`(먹는 1단위를 들고 있어도, `WLD-106`)** / 묶음을 들고 있음 → `haul` / 이동 경로가 남음 → `move` / 작업 없음 → `idle` / 작업 단계별: 채집·벌목·채광 등 지정 작업 → `workConfig.designationWork[지정].activity`, 건설 → `construct`, 수리 → `repair`, 파종·수확 → `plant`, 조리 → `cook`, 식사 → `eat`, 투입·운반·하역·급유 → `haul`, **연구 → `research`(W2-4, `needsConfig.activityTier.research = light`)**, 그 밖(수면 이동 도착 등) → `idle`. 식탁으로 가는 `toTable` 단계(W2-4 `WLD-113`)는 묶음을 들고 있으므로 `haul`. 단계 배율은 `NDS-04`.
  - 출처: 디렉터 W2-2 지시(활동 4단계), `해석(W2-2)`(유도 순서·행동불능 = 바닥 수면) · 상태: 구현 (`getColonistActivity`)

**적치 · 운반 (`WLD-102`~`105`, `OQ-126`)**

- **`WLD-102` 실효 우선순위 · 해치 가상 슬롯** **[개편 R0 개정 → `WLD-166`]** — 바닥 묶음의 보관 우선순위(`getStoredPriority`) = 그 칸의 적치 구역이 품목을 받아들이면(`allowedCategories`에 범주가 있고 `deniedItems`에 없음) `priorityRank[구역 우선순위]`(`[F]` 낮음 1 · 보통 2 · 높음 3), 필터가 거부하거나 구역 밖이면 **0**(`OQ-126` 보완 ①). 해치 = 고정 `낮음`(1). 해치 가상 슬롯 사용량 = `Σ ceil(storage[kind] / maxStack)`(개수 > 0 품목), 상한 `[F 8]`. 해치가 품목 `k`를 받을 수 있는지 = 기존 저장량 + 해치로 오는 중인 운반량 + 이번 양으로 계산한 슬롯 합이 8 이하.
  - 출처: `OQ-126`(2026-12-02 결정 + 아키텍트 보완 ①③), `해석(W2-2)`(운반 중 포함 계산) · 상태: 구현 (`getStoredPriority`, `getHatchSlotsUsed`)
- **`WLD-103` 운반 목적지 (`haul`)** **[개편 R0 개정 → `WLD-166`]** — 예약되지 않고 **공급 주장(`WLD-100` `getSupplyClaims().items`)이 없는** 바닥 묶음(보관 우선순위 `p`)마다 **실효 우선순위가 `p`보다 큰** 목적지만 후보(같은 순위끼리 이동 금지 = 핑퐁 방지 G1). 적치 칸 목적지 조건: 구역 필터가 품목을 받음 AND (빈 칸 OR 같은 품목 묶음이 `maxStack` 미만) AND `slot:<tile>` 예약 없음 AND 도달 가능(G3 — 다른 품목이 놓인 칸·가득 찬 칸 제외). 선택 = 우선순위 높은 순 → 묶음에서 목적지까지 맨해튼 거리 → 타일 인덱스(해치 = 해치 타일). 운반량 = `min(묶음 개수, carryCapacity, 목적지 남은 칸)`. 적치 칸이면 `slotKey = slot:<tile>`를 배정 시점에 잡는다.
  - 출처: `OQ-126` 보완 ①③④, 디렉터 W2-2 지시(G1~G5), `해석(W2-2)`(동률 규칙·부분 운반·공급 주장이 걸린 묶음은 운반 후보 아님 — 구역 밖 묶음이 공급원이 되면서 운반과 투입·식사·조리가 같은 묶음을 노리는 충돌 방지) · 상태: 구현 (`assignJobs`)
- **`WLD-104` 칸 예약 해제 · 도착 처리** — `slotKey`는 내려놓을 때 또는 `cancelJob`(`WLD-51`, 이동 명령 포함)에서 해제한다. 도착 시 같은 품목 묶음이 있으면 `mergeStacks`(`WLD-92`, G4), 없으면 새 묶음. 도착 시 칸이 더는 유효하지 않으면(필터 변경·다른 품목 등장) 그 타일에 그대로 내려놓는다(다음 할당에서 다시 운반 후보). **W2-4.5 ②:** 구역 삭제(`deleteZone`)·타일 제거(`removeZoneTiles`)·설정 변경(`setZoneSettings` — 필터가 품목 거부)으로 목적지 칸이 **그 품목을 받는 적치 칸이 아니게 되면**, 그 칸을 향한 `haul`(목적지 `slot`)·`unload`는 명령 단계(1단계)에서 즉시 `cancelJob` — `slot:<tile>` 즉시 해제, 든 묶음은 정착민 타일에 드롭(`WLD-51`). 우선순위만 바뀐 경우는 유지. 위 '도착 시 무효 → 그 자리 드롭'은 그 밖의 사유(다른 품목 등장·가득 참)에만 남는다. (상태: 구현 — W2-4.5 2단계)
  - 출처: `OQ-126` 보완 ④, `ARCH-08`, `해석(W2-2)`(무효 도착 = 그 자리 드롭) · 상태: 구현 (`runColonistActions`, `cancelJob`)
- ~~**`WLD-105` 해치 하역 (`unload`) · 적치→적치 쿨다운**~~ **[개편 R0로 삭제]** — 해치 창고의 품목이 해치(1)보다 실효 우선순위가 큰 적치 칸에 들어갈 수 있으면 운반꾼이 하역한다: `ITEM_KIND_IDS` 순으로 가용량(창고 − 주장) > 0이고 받아 줄 칸이 있는 첫 품목, 양 = `min(가용량, carryCapacity, 칸 남은 양)`, `toStorage` 동안 창고 주장, 해치에서 `storageFreshness`와 함께 집어 칸으로. 하역에는 쿨다운이 없다. **적치→적치 운반**(`p ≥ 1`인 묶음)은 마지막 배정 후 전체 `[F 15]`틱, 같은 품목 `[F 60]`틱이 지나야 배정되고, 배정 시 `world.stockpileHaul`에 기록한다(G5 — 구역 밖·필터 거부 묶음 운반은 제한 없음).
  - 출처: `OQ-126` 보완 ②, 디렉터 W2-2 지시, `해석(W2-2)`(하역 품목 순서·하역 무쿨다운) · 상태: 구현 (`assignJobs`)

**식사 · 수면 · 선점 (`WLD-106`·`107`·`110`·`111`)**

- **`WLD-106` 식사 작업 (`eat`)** — 활동 중(쓰러지지 않음) 정착민이 `wantsToEat`(실효 정책 = `getColonistFoodPolicy`)이면 후보 = 공급원(`WLD-100`)의 음식 품목(가용량 ≥ 1, 신선도 = 창고 `storageFreshness` 또는 묶음 신선도, 거리 = 맨해튼)으로 `chooseFood(…, allowFallback)`. **`allowFallback` = 월드에 `cook` 작업이 하나도 없을 때만 `true`**(어느 정착민이든, 어느 단계든 — 배정되어 `stove:<id>`를 예약한 순간부터 끝날 때까지 "조리 진행·예약 중"). 요리사가 조리 중이면 특식·정량 정착민은 야생 베리·생식·보존식으로 끼어들지 않고 조리식을 기다린다(조리 중 폴백 차단 — GDD 조각 ⑤, 1단계 전수 검수 보정; 절식은 `fallback` 단계가 없어 영향 없음, `NDS-23`). 선택이 없으면 식사 작업을 만들지 않는다. 흐름: 공급원으로 이동 → 단위 시작(`stage: 'eat'`) 시 공급원에서 1단위를 꺼내 **`carryById`에 든다**(`{ itemKind, amount: 1, freshness }` — 신선도는 창고 `storageFreshness` 또는 묶음 신선도, 첫 단위에서 `startMeal`) → `eatTicksPerUnit`틱 뒤 `eatFood` 적용과 함께 든 단위를 소비(`carryById = null`) → `continueEating`이고 같은 공급원에 같은 품목이 남으면 다음 단위 → 끝나면 `mealEaten { colonistId, itemKind, units }`. **단위 도중 `cancelJob`(`WLD-51`)으로 취소되면 든 1단위는 기존 규칙대로 정착민 타일에 바닥 묶음으로 떨어진다**(영양 없음, 증발 금지 — 디렉터 결정 2026-12-03). `resumeSleep`이면 끝난 뒤 수면 작업으로 돌아간다(**W2-3:** `NDS-24` → [`ai.md`](ai.md) `AI-22` — 다시 시작하는 수면의 `emergency` = `resumeSleepEmergency`). **W2-3:** 식사를 시작하는 시점·조건은 욕구 선점 계층(`AI-20`~`25`)이 정한다(`1-2`·`2-1`·`2-2`, 음식 판정은 이 규칙 그대로). **W2-4:** 식탁이 있으면 공급원에서 계획 단위를 한 번에 집어 식탁으로 간다 — 흐름·예외(`1-2` 치명 식사는 제자리)는 `WLD-113`. 이 규칙의 "공급원에서 단위마다 1개" 흐름은 `table = null`(식탁 없음·치명 식사)일 때 그대로다. **W2-4.5 ⑦ (원격 섭취 금지):** `table = null`·`plannedUnits = 1` 흐름에서 다음 단위를 공급원에서 꺼내는 것은 **정착민 타일 = 공급원 타일**(창고 = `hatchIndex`, 바닥 = 묶음 타일)일 때만 허용한다 — 식탁 철거·경로 막힘 폴백(`WLD-113`)으로 다른 칸에서 먹던 중이면 그 단위로 식사를 끝낸다(`mealEaten`). (상태: 구현 — W2-4.5 2단계)
  - 출처: 디렉터 W2-2 지시(§A 식사), `해석(W2-2)`(폴백은 월드에 조리 작업이 없을 때만 — 1단계 검수 보정·단위 시작 시 제거·취소 손실) · 상태: 구현 (`assignJobs`, `runColonistActions`)
- **`WLD-107` 수면 작업 (`sleep`)** — `wantsToSleep`이면 예약 안 된·도달 가능한 침대(건물 종류 `bed`, 완공) 중 맨해튼 거리 최소(동률 건물 id)를 `bed:<id>`로 예약하고 앵커 타일로 이동해 잔다. 침대가 없으면 **선 자리 바닥**에서 이동·예약 없이 잔다. `shouldWake`(휴식 100)면 작업 종료. 침대에서 자는 동안 건강 평가 문맥 `inBed = true`(`HLT-15` 침대 회복 배율). **W2-3:** 수면 시작 조건은 `wantsToSleep` 대신 선점 계층 `criticalSleep`(1-3)·`normalSleep`(2-3)(`AI-20`, 일과 슬롯 반영)이고, 시작 시 `emergency`를 기록한다(`AI-21`). 종료 = `shouldWake` 또는 비상 탈출(`emergency` AND 슬롯 ≠ `sleep` AND `rest ≥ 25` AND 탈진 `< 0.85`) — ④단계 수면 진행에서 판정. **W2-4.5 ①:** 수면 진행(④단계) 진입 시 `bedId ≠ null`인데 `buildingsById[bedId]`가 없으면 즉시 `cancelJob`(유령 침대 수면 방지). (상태: 구현 — W2-4.5 2단계)
  - 출처: 디렉터 W2-2 지시(침대 8h·바닥 수면·`inBed` 배선), `해석(W2-2)`(침대 선택·바닥 즉시), 디렉터 W2-3 확정(`AI-21`) · 상태: 구현 (`assignJobs`, `runColonistActions`, W2-3 조건 #21)
- **`WLD-110` 욕구 선점** — **W2-3 개정: 이 규칙은 [`ai.md`](ai.md) `AI-20`~`25`(0층~3층 선점 계층 · 수면 100% 완충 잠금 · 비상 위급 수면 탈출 · 소프트 선점 마무리 보호 6종 · 전 정책 치명 식사 기상 · 식량 부재 순수 폴백)로 대체된다. 아래 W2-2 본문 중 유지되는 것: 판정 위치(③단계 할당 직전·`colonistIds` 순), `cancelJob`으로 선점(지정·청사진 유지), `move`·`eat` 작업 비선점.** (W2-2 본문) 3단계 할당 직전, 활동 중 정착민마다(`colonistIds` 순): 식사 조건 + 음식 있음(`WLD-106`의 선택, 같은 `allowFallback` 규칙) → 진행 중 작업(식사 제외, 수면은 이동 단계만)을 `cancelJob`하고 식사 / 아니면 수면 조건 → 일 작업을 취소하고 수면. 우선순위 **식사 > 수면 > 일**. 잠든 정착민은 `NDS-24`(절식·허기 0)만 깨운다. 취소된 일의 지정·청사진은 남는다. **플레이어 이동 명령(`move` 작업)은 선점하지 않는다** — 직접 명령이 우선이고, 도착해 작업이 끝난 다음 할당에서 욕구를 판정한다(배고픈 정착민도 조작 가능).
  - 출처: 디렉터 W2-2 지시, `ARCH-08`, `해석(W2-2)`(선점 위치·순서·이동 명령 비선점 — 워커 E2 구현을 검수에서 채택), 디렉터 W2-3 확정 개정([`ai.md`](ai.md) `AI-20`~`25`) · 상태: 구현 (W2-3 개정 `preemptForNeeds` #21 — `AI-20`~`25`)
- **`WLD-111` 욕구 진행** — 4단계 끝(출혈 진행 `WLD-60` 뒤, 5단계 건강 평가 전)에 **모든 정착민**(쓰러진 정착민 포함 — 개편 R1: 사망 없음)마다 `advanceNeedsTick({ needs, severities: { malnutrition, exhaustion }, activity, sleepSurface, tick })`(`NeedsTickInput`) → `needsById` 갱신, 결과 `malnutrition`·`exhaustion`은 `healthById`에 쓴다(5단계 `HLT-28` 판정 입력). 작업·이동 속도와 혈액 회복은 `getNeedsEffects`로 파생(`WLD-46`·`WLD-30`·`HLT-15`). `NDS-44`의 "입력 상태"는 이 호출 시점의 값(같은 틱 4단계 식사·수면 반영 후)이다 — 같은 틱에 허기 0에서 식사를 마치면 그 틱은 회복 쪽으로 계산된다(차이 최대 1틱분).
  - 출처: 디렉터 W2-2 지시, `ARCH-06`·`ARCH-11`, `해석(W2-2)`(매 틱·쓰러진 정착민 포함·입력 시점 = 4단계 끝) · 상태: 구현 (`stepWorld` 4단계)

**재배 · 조리 · 식량 버킷 (`WLD-108`·`109`·`112`)**

- ~~**`WLD-108` 파종 · 수확 (`sow` · `harvestCrop`)**~~ **[개편 R0로 삭제]** — 재배 구역의 작물 없는 칸 → 구역 작물(`settings.crop`, `null`이면 파종 안 함 — `MAP-62`) 파종 작업(`crop:<tile>` 예약, 작업량 `getSowWork`, **온도 무관**), 완료 시 `cropsByTile[tile] = { crop, growth 0, frost 0 }` + `cropSown`. 성장 1 이상 → 수확 작업(`getHarvestWork`), 완료 시 `getHarvestYield`만큼 작물 품목을 그 칸에 떨어뜨리고(0이면 없음) 작물 삭제 + `cropHarvested { amount }` → 빈 칸이 되어 다시 파종된다. 일 종류·스킬 = `workConfig.growing`(재배 / plants), 활동 `plant`. **W2-4.5 ②:** 구역 삭제·타일 제거·작물 변경(`null` 포함)으로 `sow` 대상 칸이 더는 `job.crop` 재배 구역 칸이 아니면 그 작업을 명령 단계에서 즉시 `cancelJob`(`crop:<tile>` 해제)하고, `sowWork`도 매 작업 틱 같은 조건을 확인해 아니면 취소한다(직접 맵 편집 방어). 같은 작물로의 설정은 유지. (상태: 구현 — W2-4.5 2단계)
  - 출처: 디렉터 W2-2 지시(수확 → 드롭 → 재파종), `해석(W2-2)`(온도 무관 파종) · 상태: 구현 (`assignJobs`, `runColonistActions`)
- **`WLD-109` 조리 (`cook`)** — 화로(`food.stoves`에 있는 종류, 완공) 중 **전력 공급 AND 고장 아님 AND 활성**인 것마다, 목록에서 `isBillActive`(재고 = 창고 + 바닥 묶음의 제품 수)이고 `chooseIngredients`(공급원 가용량 후보)가 `null`이 아닌 첫 지시를 조리 작업으로(`stove:<id>` 예약, 화로당 1명). 재료 공급원을 차례로 들러 집기 → 화로 → 작업량 `recipes[recipe].workTicks`(조리 속도 `WLD-46`) → 위생(`getStoveHygiene`) + 실패 판정(`rollCookingFailure`, `food` 스트림). 성공: 재료 소비, 제품을 조리사 타일에 `initialFreshness`로 드롭, `mealCooked`, 지시 `done + 1`. 실패: 재료 소비, `cookingFailed`, `done` 그대로. 취소 시 집은 재료는 조리사 타일에 떨어진다. **W2-4.5 ③:** `work` 틱마다 화로가 `enabled AND powered AND NOT broken`이 아니면 즉시 `cancelJob` — 제품·실패 판정 없음, 집은 재료는 기존 규칙대로 조리사 타일에 **집은 때의 신선도**로 드롭(증발 금지). (상태: 구현 — W2-4.5 2단계)
  - 출처: 디렉터 W2-2 지시(§B 전기 화로·지시 3모드·위생 실패), `해석(W2-2)`(전력 필수·재고 정의·실패는 done 미증가) · 상태: 구현 (`assignJobs`, `runColonistActions`)
- **`WLD-112` 식량 시간 버킷** — `food` 버킷(오프셋 150틱, `WLD-17`)에서 차례로: ① 작물(타일 순) `advanceCropHour(그 칸 getTileFoodClimate 온도)` → 사망 시 삭제 + `cropDied` ② `berryRegrowByTile`에서 틱이 지난 항목 삭제 ③ 부패: 바닥 묶음(`seq` 순, 그 칸 기후·노출) → 운반 중 묶음(`colonistIds` 순, 운반꾼 칸 기후) → 해치 창고(`ITEM_KIND_IDS` 순, 노출 `shelter` = 상온 ×1.0)의 신선도에서 `spoilagePerHour`를 빼고, 0 이하면 제거 + `foodSpoiled { where }`(원인 `food`). 사라진 묶음을 대상으로 하던 작업은 취소한다(`WLD-51`). **운반 중 묶음이 사라지면(`carryById = null`) 그 정착민의 작업을 즉시 `cancelJob`한다** — 운반(`haul` `toStorage`)·하역(`unload` `toSlot`)·식사(`eat` `eat`) 등 무엇이든, `slot:<tile>`을 포함한 예약을 풀고 경로를 비운다(빈손으로 목적지까지 걷지 않음, PR #19 독립 검수 보정). 기후: 실내 방 칸 = `climate.roomTemps[방]`, 아니면 실외 온도, 지붕 있으면 `roofed` 아니면 `outdoor`(`getTileFoodClimate`). **W2-4.5 ③ (조리 중 집은 재료 부패):** ③ 부패 순서를 바닥 → 운반 중 → **조리 중 집은 재료**(`colonistIds` 순·`ingredients[0..fetched)` 순, 신선도 `null` 제외, 기후 = 그 화로 `anchorTile`의 `getTileFoodClimate`) → 해치 창고로 한다. 깎인 신선도는 작업의 재료에 기록한다. 0 이하가 된 재료가 하나라도 있으면: 그 재료마다 `foodSpoiled { itemKind, amount, where: 'carried', x, y = 조리사 타일 }`, 상한 재료는 **소멸**(드롭 없음), 작업 `cancelJob` — 상하지 않은 나머지 집은 재료는 깎인 신선도로 조리사 타일에 드롭. **⑥:** 모든 신선도 감소는 결과가 `FoodConfig.boundarySnapEpsilon [F 1e-9]` 이내로 0에 닿으면 0으로 스냅(= 그 버킷에 부패). `해석(W2-4.5)`: 이벤트 좌표 = 조리사 타일(운반 중 묶음과 같은 규약), 처리 위치 = 운반 중 다음·창고 전. (상태: 구현 — W2-4.5 2단계)
  - 출처: 디렉터 W2-2 지시(§B), `WLD-17`, `해석(W2-2)`(처리 순서·사라진 대상 작업 취소·운반 중 부패 시 즉시 작업 취소) · 상태: 구현 (`stepWorld` 2단계 시간 버킷)

### 4-12. 연구 · 무드 · 식탁 통합 (W2-4)

> 순수 규칙은 [`research.md`](research.md)(`RES`)·[`mood.md`](mood.md)(`MOOD`). 여기는 월드가 그 함수를 **언제·어떤 입력으로** 부르고 결과를 어디에 쓰는지만 정한다. 새 조회 함수는 `ResearchMoodWorldApi`(`src/sim/world/types/api.ts`, `1B`).

- ~~**`WLD-113` 식탁 식사 이동 (비독점)**~~ **[개편 R0로 삭제]** — 식사 작업을 만들 때(③단계, `WLD-106` 음식 선택 직후) **식탁**을 고른다.
  - **적용 계층:** `2-1` 경고 식사(`warningMeal`)·`2-2` 일반 식사(`normalMeal`)로 시작한 식사만. **`1-2` 치명 식사(`criticalMeal`, `AI-22` 수면자 기상 식사 포함)는 식탁 이동을 건너뛰고 기존 흐름대로 공급원에서 즉시 먹는다**(`table = null`).
  - **후보:** 완공 설비 중 종류가 `mood.table.kinds [F ['table']]`인 것(건물 id 오름차순). 공급원 타일 `s`(창고 = 해치 타일, 바닥 묶음 = 그 타일)에서 그 식탁의 접근 타일(`MAP-54`) 중 `s`와 같은 연결 영역(`PTH-06`)인 칸까지의 **맨해튼 거리** 최솟값 `d`가 `mood.table.maxManhattan [F 25]` 이하이면 후보. 선택 = `d` 최소 → 건물 id 오름차순, 먹을 칸 = 그 `d`를 주는 접근 타일(동률 타일 인덱스 오름차순). **예약 키를 잡지 않는다** — 여러 정착민이 같은 식탁·같은 칸에서 동시에 먹을 수 있다. 후보가 없으면 `table = null`.
  - **흐름 (`table ≠ null`):** `travel`(공급원으로) → 도착 시 `plannedUnits`(할당 때 `min(가용량, max(1, ⌈(needs.meal.satisfiedBelow − hunger) ÷ needs.nutrition[품목]⌉), work.carryCapacity [T 75], items.kinds[품목].maxStack)`로 정해 작업에 저장 — **W2-4 `1B` 안전 클램프**: 한 번에 드는 양은 운반 용량·묶음 상한을 넘지 않는다)과 그 순간 가용량 중 작은 수만큼 한 번에 집어 `carryById`에 든다(공급 주장 `WLD-100` = `travel` 동안 `plannedUnits`) → `toTable`(먹을 칸으로) → 도착 시 `eat` — 단위마다 든 묶음에서 1개씩 `eatTicksPerUnit`틱(첫 단위에서 `startMeal`, `NDS-22`), `continueEating` AND 든 개수 > 0이면 다음 단위 → 끝나면 남은 단위는 그 칸에 바닥 묶음으로 내려놓고(`WLD-93`, 운반이 치운다) `mealEaten`. 도중 취소는 기존 규칙대로 든 묶음을 정착민 타일에 떨어뜨린다(`WLD-51`). 도착 시 그 식탁이 없어졌으면(철거) 그 자리에서 먹되 **식탁 없이 먹은 것**으로 기록한다(`WLD-116`).
  - **경로 막힘 폴백 (W2-4 `1B`, 적대적 검수 보강):** 공급원 도착 후 먹을 칸(`table.tile`)까지 경로가 없거나, `toTable` 이동 중 `WLD-32` 재탐색이 실패하면(벽 건설 등) — 작업을 취소해 든 묶음을 떨어뜨리고 다음 할당에서 같은 식탁을 다시 고르는 무한 루프 대신 — **그 자리에서 즉시 `stage = 'eat'`, `table = null`로 전환해 든 묶음에서 먹는다**(단위마다 `ateWithoutTable` 기록, 끝나면 남은 단위는 그 칸에 내려놓기 — 위 흐름과 같음). 이미 든 묶음이 없으면(도착 시 가용량 0) 기존 규칙대로 작업 종료.
  - **흐름 (`table = null`):** `WLD-106` 그대로(공급원에서 단위마다 1개).
  - 출처: 디렉터 W2-4 확정(맨해튼 25칸 · 비독점 · 예약 키 없음 · `1-2` 예외), `해석(W2-4 1A)`(거리 기준점 = 공급원 · 접근 타일 · 계획 단위 일괄 집기 · 남은 단위 내려놓기 · 철거 시 처리) · 상태: 구현 (W2-4 2단계)
- **`WLD-114` 연구 작업 (`research`)** — 
  - **후보(③):** `research.activeId ≠ null` AND 종류가 `research.benchKinds [F ['researchBench']]`인 완공 설비 중 `bench:<id>` 예약이 없고 접근 타일이 정착민과 같은 연결 영역인 것. 작업 열 `workConfig.research.workType`(우선순위 > 0). 선택 순서는 `WLD-42`(우선순위 → 작업 열 순서 → 거리 → 타일 인덱스), 남은 동률은 건물 id 오름차순. 할당 시 `bench:<id>` 예약, `findPathToAny`(접근 타일), `stage = travel`, `sessionTicks = 0`. 연구대는 전력이 필요 없다(`⚡0`).
  - **진척(④ `work` 단계 틱마다):** `activeId = null`이면 작업 종료(예약 해제). 아니면 `RES-20` 입력 = `{ workSpeed: getWorkSpeed(research 스킬, WLD-46), dirty: getStoveHygiene(연구대) = dirty (RES-21), dark: !isTileLit(연구대 기준 타일) (RES-22), temperatureOutOfRange (RES-23) }` → `RP/틱` → `addResearchProgress`(`RES-24`) → XP(`RES-25`/`AI-33`) → `sessionTicks + 1`.
  - **완료:** `researchCompleted { nodeId }` 이벤트, 이 정착민 작업 종료, **다른 모든 연구 작업 즉시 `cancelJob`**(같은 틱 뒤 순번 정착민은 진척 없음).
  - **세션 종료:** `sessionTicks ≥ research.job.sessionHours [T 2] × ticksPerGameHour`이면 작업 종료(예약 해제) → 다음 ③에서 우선순위대로 다시 고른다(연구 = 무한 반복 작업이라 다른 일이 생겨도 영원히 붙잡지 않도록 — `GDD §2-5` "무한 반복 작업 후순위").
  - **취소:** 연구대가 사라지면(철거 완료) `cancelJob`. **`work` 틱 진입 가드 (W2-4 `1B`, 적대적 검수 보강):** 철거 완료 처리의 `cancelJob`과 별개로, 진척 전에 `buildingsById[job.benchId]`가 없으면 진척·XP 없이 즉시 `cancelJob`(예약 해제)한다. 욕구 선점 보호 단계 아님(`AI-23`).
  - 출처: 디렉터 W2-4 확정(연구 열 해금 · 완료 시 이벤트·활성 해제), `GDD §2-5`·`§3-6-1`, `해석(W2-4 1A)`(예약 키 · 세션 종료 · 완료 시 전원 취소) · 상태: 구현 (W2-4 2단계)
- **`WLD-115` 설비 배치 연구 가드 (명령 앞단, `ARCH-01`)** — `applyPlaceBuilding`(`commandMap.ts`)은 `placeBuildingBlueprint`(`MAP-53`)를 부르기 **전에** `isBuildingUnlocked(world.research, buildConfig.buildings[kind].requiredResearch)`(`RES-14`)를 검사한다. 거짓이면 맵을 바꾸지 않고(같은 월드 객체) `buildingRejected { building, x, y, rotation, reason: 'researchLocked' }`(원인 `labor`)를 낸다 — **모든 맵 거부 사유보다 먼저**. 거부 사유 타입은 월드 쪽에서 `BuildingPlacementRejectReason`(맵, 7종 불변) ∪ `'researchLocked'`로 넓힌다(`src/sim/map`은 이 사유를 모른다). 이미 놓인 청사진의 투입·건설·취소·Undo·철거는 검사하지 않는다(소급 없음, `RES-14`).
  - 출처: 디렉터 W2-4 확정(`MAP-53` 검사를 `sim/world` 명령 앞단에서만), `OQ-125` W2-0 메모("연구 거부 사유는 W2-4"), `해석(W2-4 1A)`(사유 타입 위치 · 검사 순서 · 소급 없음) · 상태: 구현 (W2-4 2단계)
- **`WLD-116` 무드 연동** — 
  - **정착민 테이블:** `spawnColonist`가 `moodById[id] = createMoodState()`(`MOOD-01`), `removeColonist`가 삭제(`WLD-21`).
  - **기억 기록(④, `MOOD-17`):** 식사 단위 섭취 완료마다 `mood.mealMemoryByItem[품목]`의 기억 + 식탁 없이 먹었으면(`table = null`이거나 도착 시 식탁 철거) `ateWithoutTable`; `sleep` 단계에 1틱 이상 있던 수면 작업이 끝나면 침대 + `shouldWake` → `wellRested`, 바닥 → `sleptOnFloor`(종료 사유 무관).
  - **매시 갱신(⑤, `needsMood` 버킷, `AI-34` 다음):** 모든 정착민마다(개편 R1: 사망 없음, `colonistIds` 순) `MoodFactorInput` 구성 — `rest`·`hungerState = getHungerState(needs)`·`malnutritionStage = getMalnutritionStage(health.malnutrition)`(`NDS-42`)·`wellFed = isWellFed(needs, tick)`·`temperature` = 정착민 타일 `temperatureAt`(`TMP-25`)과 `temp.comfort` 비교·`painLevel = getPainLevel(health)`(`HLT-09`)·`workTalent` = 현재 작업 스킬의 재능(`MOOD-15`)·기억 — → `getMoodFactors` → `advanceMoodHour` → `moodById` 갱신, 위기 진입이면 `moodCritical { colonistId, mood }`(원인 `mood`).
  - **UI 조회:** `getColonistMoodFactors(world, id, config)`·`getColonistMoodTarget`은 같은 입력 구성을 쓰는 순수 파생(저장 없음, `ARCH-11`).
  - 출처: 디렉터 W2-4 확정(`needsMood` 버킷 · `AI-34`와 같은 버킷 안 순서), `해석(W2-4 1A)`(입력 구성 · 기억 기록 위치) · 상태: 구현 (W2-4 2단계)

### 4-13. 원인 칩 · 사망 긴급 배너 · 15일 배치 시뮬레이터 (W2-5)

> 디렉터 W2-5 지시(2026-12-06): `P1a-02` 원인 칩(`UX-04`·`UX-05`), `colonistDied` 중앙 긴급 배너 + 자동 일시정지(`UX-05`·`UX-06`), 2주차 15일 생존 헤드리스 배치 시뮬레이터(`ARCH-14`). **헤드리스 코어(`stepWorld`)·Save v9(`CURRENT_SCHEMA_VERSION = 9`)는 바꾸지 않는다** — 칩·배너는 `world.eventLog`(`WLD-19`)와 프레임 이벤트를 읽는 **UI 순수 뷰 모델**(`src/ui/alerts.ts`, 계약 `AlertsUiApi` = `src/ui/types/alerts.ts`)이고, 숨김·배너 상태는 **세션 UI 상태**(저장하지 않음)다. 시뮬레이터는 `src/sim/__bench__/`(계약 `Sim15dApi` = `types.ts`) + CLI `scripts/sim-15d.mjs`(`npm run sim:15d`)다. 표시 설정은 `src/data/viewConfig.ts` `causeChips`, 벤치 설정은 `src/data/benchConfig.ts`.

- **`WLD-117` 원인 칩 묶음 (`P1a-02`)** — `causeChips(world, dismissals, view)`:
  - **집계 대상:** `world.eventLog`(이미 24게임시간·200건으로 잘린 마일스톤 기록장 — 칩은 기록장에서 빠지면 저절로 사라진다)의 이벤트 중 ① `kind`가 `view.causeChips.levelByKind`에 있고 ② `causeKey`가 `CHIP_CAUSE_KEYS [F power · temp · food · mood · injury]`에 있고 ③ `id > (dismissals[causeKey] ?? 0)`인 것. 정상 완료·`labor`·`system`·회복(`powerRestored`)·수리(`buildingRepaired`)·날씨 변화(`weatherChanged` — 이상기후는 좌상단 지표 아이콘, `UX-11`)·연구 완료는 칩이 되지 않는다. `combat`은 3주차(`P1b`).
  - **묶음:** 같은 `causeKey`(이벤트의 값 그대로 — 같은 `colonistDied`도 원인에 따라 `temp`/`food`/`injury`)끼리 칩 1개. `count` = 건수(숫자 배지), `level` = 묶인 이벤트 `levelByKind`의 최고값(`red` > `yellow` > `green` = 위험 · 경고 · 일반), `latestId` = 최대 이벤트 `id`, **대상(`target`) = 최고 `level` → 같으면 최대 `id`** 인 이벤트(그 `kind`·`eventFocus`).
  - **정렬·상한:** `level` 내림차순 → `latestId` 내림차순, 앞에서 `view.causeChips.maxVisible [F 3]`개(`UX-04`). 칩 안에는 **글자 0개** — 아이콘(`CAUSE_CHIP_ICONS`, `src/ui/icons.ts`) + 숫자 + 3색만(`ARCH-15`).
  - **`levelByKind` [T] (Claude 제안):** 위험(`red`) = `shelterBatteryDepleted`·`powerShed`·`generatorOverheated`·`batteryShorted`·`colonistIncapacitated`·~~`colonistDied`~~(개편 R1로 삭제) / 경고(`yellow`) = `shelterBatteryLow`·`generatorOutOfFuel`·`generatorOverheatWarning`·`batteryLow`·`temperatureIllness`·`cropDied`·`moodCritical`(2주차는 경고만, `MOOD-23`) / 일반(`green`) = `foodSpoiled`·`cookingFailed`. 모든 칩 종류는 `EVENT_LOG_EXCLUDED_KINDS`에 없어야 한다(기록장에 남아야 집계된다).
  - 순수 함수: 입력(월드·기록장·숨김표) 불변.
  - 출처: 디렉터 W2-5 지시(최대 3개 · `causeKey` 5종 · 아이콘+숫자+3색 · 정상 완료/일반 `labor` 제외), `UX-04`·`UX-05`·`ARCH-12`·`ARCH-15`, `해석(W2-5 1단계)`(집계 대상 = `eventLog` · 대상 이벤트 선택 · 종류별 3색 표 · 정렬 동률) · 상태: 구현 (W2-5 2단계)
- **`WLD-118` 칩 조작 — 탭 · 길게 누르기 · 밀어서 숨김 (`UX-05`·`UX-15`)**
  - **현장 좌표 `eventFocus(event, world)`** (위에서부터 처음 맞는 것): ① 페이로드에 숫자 `x`·`y` → 그 타일 중심 `(x + 0.5, y + 0.5)` ② 숫자 `buildingId`이고 `map.buildingsById`에 있음 → 앵커 타일 중심 ③ `colonistId`이고 `positionById`에 있음 → 그 연속 좌표 + `colonistId` ④ 그 밖(쉘터 배터리 등) → 해치 타일 중심. `colonistId`는 ③으로 정해졌을 때만 채운다(조리 실패 = 화로가 현장).
  - **탭 `causeChipTap`:** `{ at: target 현장, lens: view.causeChips.lensByCause[causeKey], selectColonistId: focus.colonistId }` — 앱은 카메라를 `at`으로 옮기고(줌 유지, `centerOn`), `lens ≠ null`이면 그 렌즈를 켜고(한 번에 1개, 기존 렌즈 교체), `selectColonistId ≠ null`이면 그 정착민을 선택(슬림 시트)한다. `lensByCause [F]` = 전력 → 전력 렌즈 · 온도 → 온도 렌즈 · 식량 → 구역 렌즈 · 무드/부상 → 렌즈 없음(정착민 선택). **즉시 처방 버튼(`[절전령]`·`[과출력]`·`[동료 위로]` 등)·명령 발행은 없다**(`UX-05` — 반환값에 명령 필드가 없다).
  - **길게 누르기 = 툴팁만**(`ARCH-15`): `formatTemplate(KO.alerts.texts.chipTip, { cause: 칩 라벨, n: count, event: KO.events[target.kind] })`.
  - **밀어서 숨김 `dismissCauseChip`:** `dismissals[causeKey] = max(기존, chip.latestId)`(새 객체). 그보다 큰 `id`의 칩 이벤트가 생기면 칩이 다시 나타나며, 이때 **숨김 이후 이벤트만** 센다(건수·색·대상 모두). 숨김표는 세션 UI 상태 — 저장하지 않고, 월드 교체(새 맵·불러오기) 때 비운다.
  - 출처: 디렉터 W2-5 지시(탭 = 현장 점프 + 렌즈 자동 점등, 무드/부상 = 정착민 점프 + 선택, 길게 누르기 = 툴팁, 숨김 후 큰 `id` 재등장), `UX-05`·`UX-15`, `해석(W2-5 1단계)`(좌표 결정 순서 · 숨김 후 집계 범위 · 정착민 선택은 원인과 무관하게 대상 이벤트가 정착민일 때) · 상태: 구현 (W2-5 2단계)
- ~~**`WLD-119` `colonistDied` 중앙 긴급 배너 · 자동 일시정지 (`UX-05`·`UX-06`)**~~ (개편 R1로 삭제 → `WLD-176` 전원 행동불능 패배 배너. 아래 옛 문장은 기록용)
  - **코어 경계:** `stepWorld`는 사망해도 `paused`를 바꾸지 않는다(헤드리스 테스트·`WLD-120` 시뮬레이터가 사망 뒤에도 계속 돈다 — 회귀 테스트 `sim15d.test.ts` › `WLD-120 the headless core keeps running after a death`). 일시정지는 **앱 세션 레이어**의 일이다.
  - **감지 `reactToFrameEvents(banner, events, world, config.world)`:** 호스트 프레임 이벤트(`runtime.onEvents`) 중 `colonistDied`를 순서대로 `DeathAlert { eventId, tick, colonistId, causes, at = eventFocus(e, world).at }`로 큐 뒤에 붙인다(이미 큐에 있는 `eventId`는 건너뜀 — 큐에 새로 붙은 것이 없으면 **같은 배너 객체**와 명령 `[]`). 새로 붙은 것이 1개 이상이면 `commands = emergencyTimeCommands(world)`. `world` = 그 프레임 뒤 호스트 현재 월드.
  - **시간 명령 `emergencyTimeCommands`:** 배속이 `speedOptions[0]`(1×)이 아니면 `setSpeed 1×`, 그다음 실행 중이면 `togglePause`(이미 1× 일시정지면 `[]`). 순서는 허브 복귀(`hubCloseCommands`)와 같다. 앱(`useGameSession.ts`)은 받은 명령을 즉시 `runtime.dispatch`한다 — 같은 프레임에 이미 돈 따라잡기 틱은 되돌리지 않고 **다음 `stepWorld`부터** 멈춘다.
  - **배너 `deathBannerModel`:** 큐 머리 1건 = 이름(`KO.templates.colonistName`, `n` = `colonistIds` 순번 + 1, 없으면 원시 id) + 원인(`KO.deathCauses`를 원인 순서대로 ` · `로 연결) + `more` = 뒤에 기다리는 수(`+N` 배지, 0 = 숨김). 버튼 2개는 아이콘 전용(`ARCH-15`, 라벨·툴팁 = `KO.alerts.bannerButtons`): **`[현장 점프]`** = 카메라를 `alert.at`으로(배너 유지) / **`[확인]`** = `dismissDeathAlert`(머리 제거, 명령 없음 — **일시정지는 플레이어가 ▶를 누를 때까지 유지**). 같은 틱 여러 명 사망도 큐로 누락 없이 차례로 보여 준다.
  - 배너 큐는 세션 UI 상태 — 저장하지 않고(Save v9 불변), 월드 교체 때 비운다. 사망은 같은 이벤트로 `WLD-117` 칩(적색)에도 집계된다.
  - 출처: 디렉터 W2-5 지시(코어 강제 정지 금지 · 앱 레이어 `setPaused(true)` + `setSpeed(1)` · 이름 + 원인 + `[현장 점프]` + `[확인]` · 다중 사망 큐), `UX-05`(긴급 7종 중 비전투 `사망`)·`UX-06`(긴급 알림 시 1×), `해석(W2-5 1단계)`(`setPaused` 명령 대신 현재 상태 기준 `togglePause` — 코어 명령 계약 불변 · 따라잡기 틱 · 버튼 아이콘 전용 · `[현장 점프]`는 배너를 닫지 않음 · 중복 `eventId` 무시) · 상태: 구현 (W2-5 2단계)
- **`WLD-120` 15일 배치 시뮬레이터 실행기 (`ARCH-14`)** — `runSim15d({ seed, days, policy }, config)`:
  - `createWorld(seed)`를 `paused = false`로 시작해 정확히 `days × hoursPerGameDay × ticksPerGameHour`번 `stepWorld`(15일 = **135,000틱**). 게임 시각 경계(`tick % ticksPerGameHour === 0`)마다 그 틱을 시뮬레이션하는 스텝 **직전에** `policy(world, config)`를 불러 받은 명령을 그 스텝에 넘긴다(그 밖의 스텝은 명령 없음).
  - **결과 `Sim15dResult`(결정론 — 벽시계 값 없음):** `ticks`·`finalTick`(= `ticks`), 시작 인원, ~~생존 인원(`lifeById ≠ dead`), 사망 목록(`colonistDied` …)·`zeroDeaths`~~ **[개편 R1 → `WLD-177`: 활동 인원 · 행동불능 목록 · `zeroIncapacitations`]**, 최종 식량(`P1a-01` 식량 지표와 같은 영양 합·일수 공식), 최종 전력(`PWR-40` `getPowerSummary`), 생존자 무드 평균·최소, 완료 연구 수, 최종 Save v9 크기(`JSON.stringify(serializeWorld(world)).length`, ASCII = 바이트, `WLD-81`), 정책 명령 수·종류별 수, 통째 거부 수(`commandRejected` + `buildingRejected`).
  - **`PR-W3-0.5` 추가 — 시간별 전력 샘플 `powerSamples` ([`BALANCE_BENCH.md`](../BALANCE_BENCH.md) `BNC-01`):** 틱 `t`(`t % ticksPerGameHour === 0`)를 시뮬레이션한 스텝 **직후**마다 `getPowerSummary(그 스텝 뒤 지도, t)`의 `stored`·`capacity`·`shedCount`와 `getGameTime(t)`의 `day`·`hour`를 1개씩 기록한다(`days × hoursPerGameDay`개, 순서대로). CLI는 `BENCH_CONFIG.powerWindow`로 `summarizePowerSamples`(새벽 05:00 최저 `🔋` · 저녁 18:00 `🔋` · 야간 정전 시간)를 출력한다. 상태: **구현 (`PR-W3-0.5` 2단계, 2026-12-08 — `sim15d.ts` 샘플 수집 · `scripts/sim-15d.mjs` 전력 샘플 요약 절, `sim15d.test.ts` BNC-01 스모크 GREEN)**.
  - **계측 `timeSim15d(options, config, now)`:** `now()`를 정확히 2번(첫 정책 호출 전·마지막 스텝 뒤) 불러 `totalMs`·`msPerTick = totalMs ÷ ticks`. `src/sim`은 시계를 읽지 않는다(`ARCH-01` — `now`는 CLI가 `performance.now`로 주입).
  - 출처: 디렉터 W2-5 지시(15게임일 · 7시드 · 0사망 · 생존/식량/전력/무드/연구/ms/tick/Save 크기 표), `ARCH-14`, `해석(W2-5 1단계)`(정책 호출 시점 = 매 게임시 경계 · 결과 항목 정의 · 거부 집계 범위) · 상태: 구현 (W2-5 2단계)
- **`WLD-121` 2주차 기본 기지 운영 정책 (스크립트 플레이어)** — `createBasePolicy(BENCH_CONFIG.policy)`:
  - **제약:** 표준 `SimCommand`만 — **`debug*` 명령 금지**. 순수·결정론(같은 월드 → 같은 명령, 진행 상황은 월드에서 읽는다 — 청사진·완공 설비·지정·구역·연구 상태). 통째 거부되는 명령을 내지 않는다(연구 잠금 설비는 해금 뒤에만 `placeBuilding`, 연구 선택은 `available`만). 후보 동률은 타일 인덱스 → 건물 id 오름차순.
  - **목표(매시 다시 평가, 이미 이룬 것은 건너뜀):** ① 활성 연구가 없으면 `researchOrder`에서 처음으로 선택 가능한 노드를 `setActiveResearch`. ② 해치에서 `radius.forage` 안 열매 덤불 `forage` 지정, 목재 < `woodTarget`이면 `radius.chop` 안 나무 `chop`, 석재 < `stoneTarget`이면 `radius.mine` 안 바위 `mine`, 강철 < `steelTarget`이면 `radius.ruins` 안 폐허 `deconstruct`(`designateHarvest`, 각 재고 = 창고 + 바닥 묶음). ③ 해치에서 `radius.site` 안에 내부 `room.width × room.height` + 벽 둘레가 모두 건설 가능한 자리(맨해튼 거리 최소)를 골라 벽·문 1개·지붕(바닥은 선택)(`placeBlueprints`), 실내에 정착민 수만큼 침대·전등·연구대·식탁(`placeBuilding`) — 쉘터 배터리 방전(`PWR`) 전에 실내 수면·조명·연구 기반을 갖춘다. ④ `woodFiredPower` 완료 뒤 목재 발전기(자동 급유 기본값)를 방 벽에 붙여(벽 전도, `OQ-120`) 배치, `electricCooking` 완료 뒤 실내 전기 조리대 + `stoveBill`(`doUntilX`). ⑤ `radius.growing` 안 재배 가능 타일 `growingTiles`칸 재배 구역(`createZone`, `zoneDefaults` 작물).
  - **판정 기준:** `npm test` 스모크(`smokeDays`)는 결정론·순수·디버그 명령 0·통째 거부 0·첫날 연구/청사진/설비/지정/구역 명령 발행만 고정한다. **7시드 × 15일 0사망은 `npm run sim:15d`(`WLD-122`)의 마일스톤 통과 기준**이며, 2단계에서 정책 세부(자리 탐색·순서·`[T]` 값)를 조정해 맞춘다 — 정책을 위해 시뮬레이션 규칙·밸런스를 바꾸지 않는다(바꿔야 하면 디렉터 결정).
  - **PR-W3-0 협곡 재검증 (완료 조건):** 새 월드가 협곡 맵(해치 기준점 `x ≈ 0.41W`, 외곽 암반·동쪽 협곡 — [`map.md`](map.md) `MAP-05`·`18`·`19`)이 되므로, PR-W3-0 2단계에서 **`npm run sim:15d` = 7시드 × 15일 0사망 + 최종 Save ≤ 200,000 B를 협곡 맵으로 다시 통과**해야 한다(`BENCH_CONFIG.seeds` 7개 그대로 — 시드 값은 같고 맵만 바뀜). `npm test` 스모크(P1~P3: 결정론·디버그 0·통째 거부 0·첫날 명령)도 협곡 맵에서 통과해야 한다.
    - 정책의 반경(`radius.*`)·자리 탐색은 해치 기준이라 그대로 쓴다. 외곽 암반·협곡 칸은 통과 불가·오브젝트·구역 거부로 이미 후보에서 빠지므로 정책에 맵 배치 분기를 넣지 않는다.
    - 실패하면 **정책 `[T]`·자리 탐색만** 조정한다(`WLD-121` 판정 기준 그대로) — 시뮬레이션 규칙·맵 생성 수치(`MAP-18`·`19` `[F]`/`[T]`)를 정책 때문에 바꾸지 않는다. 그래도 실패하면 디렉터 결정.
    - 결과 표(시드별 생존·사망·최종 Save 크기·`msPerTick`)를 PR 본문에 남긴다. 이 협곡 실행은 3주차 ±15% 측정 기준선 맵([`OQ-311`](OPEN_QUESTIONS.md#oq-311))에서의 첫 무습격 기준 확인이다.
  - 출처: 디렉터 W2-5 지시(최소 내정 = 실내 침실·전등·연구대·식탁·목재 발전기·전기 조리대·재배/채집·연구 진행, 표준 명령만), `해석(W2-5 1단계)`(목표 순서 · `BasePolicyConfig` 항목과 `[T]` 초기값 · 거부 0 요구), 사용자 PR-W3-0 지시(`WLD-121` 7시드×15일 협곡 재검증 기준 갱신), `해석(PR-W3-0 1A)`(같은 시드·정책 `[T]`만 조정·결과 표 기록) · 상태: 구현 (W2-5 2단계) / PR-W3-0 협곡 재검증 통과 (2단계: 7시드 × 15일 0사망 · 최대 Save 65,417 B)
- **`WLD-122` 벤치 설정 · 판정 · CLI** — `BENCH_CONFIG`: `seeds [F]` 서로 다른 uint32 7개(`1 · 42 · 777 · 2026 · 20261130 · 20261206 · 3141592653`), `days [F 15]`, `smokeDays [T 1]`, `saveBudgetBytes [F 200,000]`(`WLD-81`).
  - **판정 `summarizeSim15d(runs, bench)`:** `passed` = 실행이 1개 이상이고 모두 ~~`zeroDeaths`~~ `zeroIncapacitations`(개편 R1, `WLD-177`) AND `saveBytes ≤ saveBudgetBytes`. `failedSeeds`(실행 순서)·총 사망·최대 Save 크기·최악 `msPerTick`.
  - **표 `formatSim15dReport(runs, summary)`:** 개발자 CLI용 ASCII 표(머리 1줄 + 실행마다 시드로 시작하는 1줄 + 마지막 줄 `PASS`/`FAIL`) — `ARCH-17`(한글은 `src/ui/i18n`만).
  - **CLI:** `package.json` `"sim:15d"` → `scripts/sim-15d.mjs`(Vite `ssrLoadModule` 등으로 `src/sim/__bench__/sim15d`를 불러 7시드 실행·표 출력, 실패 시 종료코드 1). `npm test`에는 넣지 않는다(풀 벤치는 수 분).
  - 출처: 디렉터 W2-5 지시(7시드 · Save ≤ 200KB · `npm test` 분리), `ARCH-14`, `해석(W2-5 1단계)`(시드 값 · 스모크 1일 · 표 형식) · 상태: 구현 (W2-5 2단계)

### 4-14. 전투 · 스토리텔러 통합 (`PR-W3-2A`)

> 디렉터 `PR-W3-2A` 지시(2026-12-08)의 범위 4. 전투 규칙 자체는 [`combat.md`](combat.md), 습격 스케줄·예산·구성은 [`storyteller.md`](storyteller.md), 소집·대피는 [`orders.md`](orders.md), 의료 판정은 [`health.md`](health.md)가 정한다. 이 절은 **월드가 그 함수들을 언제·어떤 입력으로 부르는지**와 저장 상태를 정한다. 야생동물 사냥은 `PR-W3-2B`, 전투 UI·HUD·PRD/자동 반사 설정 Command는 `PR-W3-3`.

- **`WLD-130` 전투·스토리텔러 저장 상태** — `WorldState`에 다음을 더한다(전부 평면 JSON, 세이브 v11 `WLD-96`):
  - `storyteller: StorytellerState`([`storyteller.md`](storyteller.md) `STY-01`).
  - `battleFormation: BattleFormationState`·`shelter: ShelterState`([`orders.md`](orders.md) §3) · `shelterLinkedToMuster: boolean`(`ORD-49`).
  - `combat: WorldCombatState` = `{ raid, enemies, nextEnemySeq, smokeAreas, supportReadyAtTick, lastHitTickByTile, ammoKind, ~~gate,~~ colonistById }`(**`PR-R`: `gate` 삭제**):
    - `raid: ActiveRaid | null` — `{ raidId, startedAtTick, morale: WaveMoraleState, mopUpTriggered }`(진행 중 습격 1건, 동시 습격 없음).
    - `enemies: WorldEnemy[]`(id 순) — `WorldEnemy = { id, kind, raidId, tile, health, aiState, pressure, advancePath, moveProgress, nextShotTick, disruptedUntilTick }`. id = `"e" + nextEnemySeq`(1부터, 재사용 없음).
    - `smokeAreas: SmokeArea[]`(만료된 것은 5단계 끝에 제거) · `supportReadyAtTick: SupportCooldowns`(`CMB-51`) · `lastHitTickByTile: Record<string, number>`(희소, 키 = 타일 인덱스 문자열, `CMB-44`) · `ammoKind: AmmoKindId`(공용 탄종 `CMB-25`, 기본 `'standard'`) · ~~`gate: { tile, outward } | null`(`WLD-133`)~~ **(`PR-R` 삭제 — 정문 폐지, 세이브 v12 `WLD-97`)**.
    - `colonistById: Record<ColonistId, ColonistCombatState>` — `{ weapon, armor, combatOutfit, smokeCharges, prdStreak, nextShotTick, gearSwapTicksLeft }`. 생성 시(`WLD-20`) `combatWorld.colonistLoadout`(`[F]` 권총 · 작업복)과 `combatOutfit: null`, 연막 0, `prdStreak 0`(PRD `m` — `AST-22`).
  - **파생 캐시(세이브 제외):** `combatNav: CombatNavCache | null` = `{ grid, breachRequired, approachFlow, breachFlow, exitFlow }`(`CMB-05`·`40`, `PTH-08`). **(`PR-R` 개정: `{ grid, spawnTiles, goalTiles, approachFlow, exitFlow }` — `breachRequired` · `breachFlow` 삭제, 두 흐름장 모두 적 돌파 비용 격자(`CMB-46`) 위)** 습격 중에만 만들고, `dirtyFlags.nav`가 켜진 틱 2단계에서 다시 만든다. 로드 직후·습격 시작 틱엔 `null`에서 새로 만든다. **(개편 R8 `WRP-42`: `exitFlow`는 그 캐시의 첫 퇴각 때 `ensureExitFlow`가 만들어 캐시에 남긴다 — 다시 만들기 전까지 `null`. 같은 격자·같은 목표라 즉시 만든 값과 같다.)**
  - 출처: 디렉터 `PR-W3-2A` 지시(활성 습격 · 적 엔티티 · 연막 · 정착민별 PRD · `[기지 지원]` 쿨타임 · 구조물 피격 틱 · 스토리텔러), `해석(PR-W3-2A 1A)`(필드 묶음 · 적 id 형식 · 파생 캐시 범위) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`WLD-131` 습격 수명주기** **[개편 R0 개정 → `WLD-169`]** — 5단계 끝(`WLD-136` 스토리텔러 단계)에서:
  - **개시:** `launchPlannedRaid`(`STY-50`)가 습격을 내주면 `enemyKinds` 순서대로 적을 만든다 — 스폰 칸 = 협곡 입구 `map.canyon.entranceTiles`(오름차순, `k`번째 적 → `k mod n`번째 칸, 같은 칸 겹침 허용), 협곡 메타가 없는 구 지도(`legacy`)는 동쪽 가장자리(`x = W − 1`)의 통행 가능 칸, 그것도 없으면 가장자리 전체의 통행 가능 칸(row-major). 스폰 칸이 하나도 없으면 습격을 건너뛰고(적 0명, 이벤트 없음) 곧바로 다음 간격을 뽑는다(`STY-11`). 적 건강 = 로스터 `healthScale ≠ 1`이면 `scaleHealthConfig` 적용 설정으로 만건강(`CMB-71`과 같음), `aiState 'approach'`, `nextShotTick = tick`. `raid = { raidId, startedAtTick: tick, morale: { raidId, initialPower: Σ baseEhp, commanderKillIds: [], retreatTriggered: false }, mopUpTriggered: false }`, 이벤트 `raidStarted`.
  - **적 사망:** 5단계 건강 평가에서 적(~~`HLT-21`~~ `HLT-49` 진영 `enemy` — 개편 R1: `hp ≤ 0`)이 사망이면 제거하고 `recordCommanderKill`(`CMB-33`), 이벤트 `enemyKilled { raidId, enemyId, kind, x, y }`, 그 칸에 전리품 `combatWorld.loot[kind]`(**디렉터 2026-12-09 직물 순환·차등:** 부랑자 강철 2·직물 1 / 돌격·사수·지원 강철 3·직물 1 / 지휘병 강철 4·직물 2·부품 1 — 원안 `[T]` 강철 3·지휘병 + 부품 1)을 일반 바닥 묶음으로 떨군다 — **QoL #2 Allow Tool:** 바닥 아이템에는 금지 상태가 없으므로(`WLD-91`) 전리품은 떨어진 즉시 운반 대상이다.
  - **이탈:** 퇴각 적이 출구 칸에 닿으면 제거하고 이벤트 `enemyEscaped { raidId, enemyId, kind }`.
  - **종료:** `raid ≠ null`이고 적이 0명이 된 틱에 `decideRaidOutcome(morale, mopUpTriggered)`(`CMB-35`) → 이벤트 `raidEnded` → `scheduleNextRaid(tick)`(`STY-11`) → `raid = null`, `smokeAreas = []`, `combatNav = null`. **잔해(`debris`)는 지우지 않는다**(디렉터 2026-12-09 `OQ-317` 개정 — 해석 #29 변경).
  - **잔해 수동 철거 (디렉터 2026-12-09):** 잔해 칸의 해체 지정(`designateHarvest { designation: 'deconstruct' }`)은 언제나 받는다(`MAP-57`). 단 `raid ≠ null`인 동안 잔해(`debris`) 칸의 `designation` 작업은 **후보에서 빠지고, 진행 중이면 진척하지 않는다**(전투 중 철거 금지 — 피격 수리 잠금 `WLD-138`과 같은 방식). 습격이 끝나면 다음 틱부터 평소 해체 작업으로 철거한다(환급 없음 — 수확량 `{}`).
  - 출처: `STY-50`·`11`, `CMB-30`~`35`·`43`·`71`, 디렉터 `PR-W3-2A` 지시(QoL #2 — 전투 전리품은 처음부터 허용 상태), 디렉터 `/grill-me` 2026-12-09(전리품 직물 차등 · 잔해 유지·수동 철거), `해석(PR-W3-2A 1A)`(스폰 칸 규칙 · 이탈 이벤트 · 전리품 초기값 · 종료 시 정리 순서) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`WLD-132` 전투 틱 파이프라인** — `WLD-11` 6단계 안의 위치(습격이 없으면 전부 건너뛴다 — 기존 틱과 같은 결과):
  - ① 전투 Command(`WLD-133`~`135`) 적용.
  - ② `dirtyFlags.nav` 재계산 직후 습격 중이면 `combatNav` 재생성: `buildCombatGrid`(`CMB-05`) → ~~`breachRequired = !wideRouteExists(grid, 스폰 칸, 목표 칸)`(`CMB-40`) → 흐름장 3장(`PTH-08`): 접근 = `nav` 격자 · 목표 칸, 폭파 = 폭파 가능 칸을 통행 가능으로 본 격자 · 목표 칸, 출구 = `nav` 격자 · 스폰 칸. **목표 칸** = 정문이 있으면 정문 칸, 없으면 쉘터 해치의 4방향 통행 가능 이웃.~~ **(`PR-R`) 적 격자 `buildEnemyPathGrid(grid, nav.moveCost, config.combat)`(`CMB-46`) → 흐름장 2장(`PTH-08`): 접근 = 적 격자 · 목표 칸, 출구 = 적 격자 · 스폰 칸. 목표 칸 = 쉘터 해치의 4방향 이웃 중 적 격자에서 통행 가능한 칸(`MAP-74` 적 `open` 또는 `breakable` — 정문 폐지 `WLD-133`).**
  - ③ 작업 할당 직전: 적 FSM(`CMB-37`, id 순 — 이동·압박 전진·~~접촉 폭파 `CMB-42`. 폭파 칸의 플레이어 구조물·설비 제거 + `debris` 배치 + `nav`·`room` 깃발 → 다음 틱 ②에서 격자 갱신~~ **(`PR-R`) 구조물 공격 `CMB-47` → `damageStructureAt`(`MAP-71`), 파괴면 잔해 · 깃발 · 같은 틱 유령 정리(`WLD-150`) → 같은 틱 6단계 재계산(`WLD-70` — 지붕 붕괴 `WLD-152` 포함) → 다음 틱 ②에서 `combatNav` 재생성**), 정착민 전투 이동(`WLD-134` 환복·배치), 대피 제한(`WLD-137`).
  - ④ 정착민 이동·작업 진척 뒤, 출혈 진행(`WLD-60`) **전에** 사격(`CMB-18` — 정착민 `colonistIds` 순 → 적 id 순, 표적 `CMB-38` `nearest`) → 이번 틱 명중 피격 정착민의 연막 자동 반사(`CMB-53`, PRD·자동 반사는 3주차 항상 ON). 사격 결과마다 `shotResolved`, 대상의 유효 엄폐가 `0`보다 크고 그 앞칸(`CMB-11`)에 플레이어 구조물·설비가 있으면 `lastHitTickByTile[앞칸] = tick`. 그다음 출혈 진행 — 정착민(`WLD-60` + 부위 HP 회복 `HLT-27`)과 **적**(같은 `advanceHealth`, 회복 없음). 같은 틱 피격 출혈은 피해 후 HP 기준(`OQ-312`).
  - ⑤ 건강 평가(~~`WLD-61`~~ `WLD-170` 정착민 · 적 ~~`HLT-21`~~ `HLT-49`) → 전원 행동불능 패배(`WLD-171`) → 적 사망·이탈 처리(`WLD-131`) → 사기·퇴각(`CMB-32`)·자동 소탕(`CMB-34` — 발동하면 `mopUpTriggered = true`, 이후 정착민 사격 표적 제한 없음) → 습격 종료 판정(`WLD-131`) → 스토리텔러(`WLD-136`) → 만료 연막 제거.
  - ⑥ 전투 이벤트 초안 승격(`WLD-138`).
  - **`PR-R` 개정 (2026-12-13):** ④의 엄폐 앞칸 피격 기록은 그대로다 — 구조물 체력은 깎지 않는다(`CMB-48` 노린 공격만). 아래 2단계 해석의 '접촉 폭파' 문장은 구조물 공격으로 읽는다(이동할 다음 칸이 현재 지도에서 적 `breakable`일 때만 공격, 부순 틱에는 들어가지 않음 — `CMB-47`).
  - **`해석(PR-W3-2A 2단계)`:** 파생 `combatNav`의 무효화는 **키 삭제**다(`null` 대입 아님) — 저장 상태에는 키가 없으므로(`WLD-80`) 진행 중 월드와 저장→로드 월드가 구조적으로 같다. 적은 이동할 다음 칸이 현재 지도에서 통행 불가일 때만 접촉 폭파를 시도하고, 폭파한 틱에는 그 칸으로 들어가지 않는다(다음 틱 ②에서 격자 갱신 뒤 진입). 마지막 적이 같은 틱에 죽으면 자동 소탕은 발동하지 않는다(결과 `repelled`/`retreated`). 정착민 EMP 태그 = `bio`(`CMB-22` — 3주차 대상은 전부 생체).
  - 출처: `ARCH-06`, `CMB` §4-2, 디렉터 `PR-W3-2A` 지시(CombatGrid 지도 파생 · Dirty 갱신 · 흐름장 접근), `해석(PR-W3-2A 1A)`(단계 내 순서 · 흐름장 3장 · 목표 칸 · 적 출혈) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`WLD-133` ~~정문 ·~~ 진형 Command** — **(`PR-R` 개정 2026-12-13: 정문 폐지 — `setGate` · `clearGate` Command와 거부 사유 `invalidGate`, 상태 `combat.gate`를 지운다(`CMB-60`·`61` 🗑, `OQ-336` 결정 5). 적 목표 칸 = 쉘터 해치 이웃(`WLD-132` ②). 진형 Command `assignFormationSlot` · `clearFormationSlot`은 그대로다. 아래 정문 문장은 이력.)** ~~`setGate { tile, outward }`:~~ `evaluateGate`(`CMB-61`)가 `valid`면 `combat.gate = { tile, outward }`, 아니면 `commandRejected` 사유 `invalidGate`(상태 불변). `clearGate` = `gate = null`. 정문은 지정 시점에만 검증한다(이후 건설로 개방률이 떨어져도 유지 — 재지정은 플레이어 몫). `assignFormationSlot { colonistId, tile }`·`clearFormationSlot { colonistId }` = `ORD-30`(없는 정착민 `unknownColonist`, 격자 밖·통행 불가 칸 `invalidTile`). 폐쇄 기지 정문 미지정 차단·외곽 문 봉쇄(`ORD-39`)는 3주차에 하지 않는다(UI 안내 `PR-W3-3`).
  - 출처: `OQ-306`, `ORD-30`·`39`, 디렉터 `PR-W3-2A` 지시(정문·진형 지정 Command), `해석(PR-W3-2A 1A)`(지정 시점 검증 · 거부 사유 · `ORD-39` 보류) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`WLD-134` 소집 · 징집 · 환복** **[개편 R5 개정 → `WLD-200`·`203`~`205`: ~~`skipGearSwap`~~ · ~~사물함 접근 칸이 없으면 환복 건너뜀~~ · ~~복장 그대로(되돌려 입기 4주차)~~ 개편 R5로 삭제]** — Command `musterBattleFormation { skipGearSwap, evacuateNonCombatants }`(UI 기본 `false` / `true`), `dismissBattleFormation`, `setColonistDrafted { colonistId, drafted }`(`ORD-38`), `repositionDeployedColonist { colonistId, tile }`(`ORD-32`), `setShelterActive { active }`(`ORD-47`, 연동 끊김 `ORD-49`), `setCombatOutfit { colonistId, outfit: { weapon, armor } | null }`.
  - 소집 후보 = 생존 정착민(`colonistIds` 순): `isPatient` = 행동불능(`OQ-312`), `hasCombatOutfit` = `combatOutfit ≠ null`이고 현재 무기·방어구가 그 복장과 다름. `hasCombatLocker` = 완공된 `combatLocker` 1기 이상. `musterBattleFormation(…, { skipGearSwap })`(`ORD-37`) 뒤 `evacuateNonCombatants`면 `ORD-49`.
  - **징집 효과:** 징집된 정착민은 작업 할당(`WLD-43`)·욕구 선점(`AI-20`~`25`)에서 빠지고, 징집되는 틱에 진행 중 작업·예약을 해제한다(`WLD-51`). 배치 칸이 있으면 그 칸으로, `needsGearSwap`이면 먼저 가장 가까운(경로 길이) 사물함 접근 칸(`MAP-54`)으로 가서 `gearSwapTicks [T 20]` 동안 머문 뒤 무기·방어구 = 복장, `needsGearSwap = false`, 배치 칸으로 간다. 배치 칸이 없는 개별 징집자는 제자리(`moveColonist`로 이동). 해제(`ORD-34`)하면 다음 틱부터 평소 작업으로 돌아간다(복장은 그대로 — 되돌려 입기는 4주차).
  - **개인 연막 장착:** 소집(비활성 → 활성) 틱에 배치된 정착민마다(`colonistIds` 순) `smokeCharges < combatWorld.smokeSlotCapacity [T 1]`이고 창고 `emergencySmoke ≥ 1`이면 창고에서 1개를 옮긴다(즉시, 재고 한도).
  - **복장 지정:** `setCombatOutfit`의 무기·방어구가 연구 해금되지 않았으면 `researchLocked`(`combatWorld.outfitResearch` 표 — 권총·작업복 = 0티어). 3주차 장비는 아이템이 아니다(제작·재고 없음 — 4주차 장비 아이템).
  - **`해석(PR-W3-2A 2단계)`:** 사물함 = `combatWorld.lockerKinds`(`ARCH-18` 표, 2단계 계약 추가). 도달 가능한 사물함 접근 칸이 없으면 환복을 건너뛰고(`needsGearSwap = false`) 배치 칸으로 간다. 환복 머무름은 도착 다음 틱부터 `gearSwapTicks`틱. 전투 이동은 `move` 잡(욕구 선점 대상 아님)으로 낸다. **`PR-GAIT`:** `move` 잡은 걸음 성격 `urgent`라 소집·환복 2구간·징집 이동은 언제나 뛰기다(`WLD-142`).
  - 출처: `ORD-31`~`38`·`49`, `OQ-312`·`314`, 디렉터 `PR-W3-2A` 지시(사물함 경유 자동 환복 · `skipGearSwap` · 대피 동시 발령), `해석(PR-W3-2A 1A)`(징집 = 작업·욕구 제외 · 가장 가까운 사물함 · 환복 소요 · 연막 장착 시점 · 복장 = 연구 해금 장비 · 되돌려 입기 없음) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`WLD-135` `[기지 지원]` · 탄종 Command** — `activateBaseSupport { kind, center }`: `activateDischargePulse`(`CMB-51`, 대상 = 생존 적, `PWR-35` 직접 방전)이 거부하면 `commandRejected`(사유 = 그 거부 사유 `coolingDown`·`insufficientEnergy`·`invalidAmount`), 성공이면 `map.buildingsById`·`supportReadyAtTick`·교란된 적의 `disruptedUntilTick` 갱신 + `baseSupportUsed`. 습격이 없어도 쓸 수 있다(대상 0명 — 방전은 일어난다). `setAmmoKind { ammo }`: `combat.ammoKind` 교체(모든 정착민 사격에 공용, 적은 로스터 탄종). 탄약은 3주차 무제한 — **재고 탄종(`stocked`, `PR-W3-3B` EMP탄 `CMB-27`)만 예외**(아래).
  - **재고 탄종 공용 재고 (`PR-W3-3B`, `CMB-27`):** `combat.ammoStock?: Partial<Record<AmmoKindId, number>>`(선택 · 희소 필드, 발 단위). 읽기 = `readAmmoStock(combat, kind)` — 유한한 수면 내림 · 0 하한, 필드·키가 없거나 수가 아니면 0(예외 없음). 재고 탄종이 아닌 표준탄·철갑탄은 무제한이고 여기에 두지 않는다.
    - `setAmmoKind`: `invalidAmmo` 다음에, 재고 탄종인데 재고 < 1이면 `ammoOutOfStock`으로 거부한다.
    - 사격(`CMB-18`, 정착민): 공용 탄종이 재고 탄종이고 재고 < 무기 `ammoPerShot`이면 그 정착민은 `combatWorld.fallbackAmmo [F standard]`로 쏜다(재고 차감 없음). 아니면 쏜 뒤 재고 −= `shotsFired × ammoPerShot`(0 하한). `ammoPerShot = 0`인 무기(비상 타격)는 재고를 쓰지 않는다.
    - 정착민 사격 루프가 끝난 뒤 공용 탄종이 재고 탄종이고 재고가 0이면 `combat.ammoKind = fallbackAmmo`로 되돌린다(이벤트 없음 — HUD는 재고 0 표시로 안다).
    - 적은 로스터 탄종 그대로이고 공용 재고를 쓰지 않는다.
    - **세이브:** 필드가 없는 Save v11(`PR-W3-3B` 이전 전부)은 그대로 읽히고 재고 0으로 본다 — 스키마·버전·마이그레이션 불변. `createWorld`는 필드를 만들지 않는다(`WLD-140` 프리셋만 채운다).
  - 출처: `CMB-27`, 디렉터 `PR-W3-3B` 지시 C(EMP탄 · 프리셋 재고 · "키가 없으면 0" · v11 유지), `해석(PR-W3-3B)`(희소 선택 필드 · 재고 부족 시 표준탄 폴백 · 0이 되면 자동 복귀 · 거부 사유 `ammoOutOfStock`) · ✅ 구현 (`PR-W3-3B`)
  - 출처: `CMB-25`·`51`, `PWR-35`, `AST-06`(수동 발동), 디렉터 `PR-W3-2A` 지시(`[기지 지원]` 펄스 · 공용 탄종 스왑), `해석(PR-W3-2A 1A)`(습격 밖 사용 허용 · 거부 사유 그대로) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`WLD-136` 스토리텔러 연결** — 5단계 끝(습격 종료 판정 뒤)에서: ① `storyteller` 버킷이면 `runStorytellerHour`(`STY-03`) — 입력: 생존 정착민 수, `getGameTime(tick).day`, 기지 자산(`computeBaseAssets`), `getPowerSummary(map, tick).supply` ② 계획된 습격의 예고 틱이면 `raidWarning { raidId, source, arrivalTick, enemyCount }`(`STY-21` — 레이더 동작 판정) ③ 도착 틱이면 개시(`WLD-131`, 진행 중 습격이 있으면 `STY-50` 미룸). 난수는 `storyteller` 스트림.
  - 출처: `STY-03`·`21`·`50`, `WLD-17`(오프셋 300) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`WLD-137` 비전투원 · 의료 (대피 실행 · 응급 지혈 · 이송)** —
  - **대피 실행(`ORD-48`):** 대피령이 켜져 있고 안전 구역이 비어 있지 않으면, 징집되지 않은 생존·비행동불능 정착민은 안전 구역 밖 작업을 후보에서 빼고(진행 중이면 해제), 구역 밖에 있으면 가장 가까운 안전 구역 칸으로 이동한다(경로 길이, 동률 row-major). 구역 안의 작업·욕구 행동은 평소대로.
  - **걸음 (`PR-GAIT`, `WLD-142`):** 대피 이동(구역 밖 → 안)은 `move` 잡이라 뛰기, 지혈 이동(`tend` `travel`)·이송(`rescue` 전 구간)도 뛰기. 구역 안의 식사·수면 이동은 다른 금지 조건이 없으면 쉬는 걸음이다.
  - **[개편 R1 개정 → `WLD-173`]** 지혈 대상 = `bleedRatePerHour > 0`, 완료 = `tendWounds(health, 수행자 medicine 레벨)`, 순서 ① = 출혈 중인 다운 환자, 침대 위 환자 = 휴식 `bed`(`WLD-174`). 아래 옛 문장의 `HLT-11`·`14`·`15`·`27`·`30`·`inBed`는 이 개정으로 대체된다.
  - **응급 지혈 `tend`(작업 종류 `doctor`):** 대상 = 출혈 중(`HLT-11` > 0) · 미지혈 정착민(행동불능이거나 비징집). 수행자 = 비징집 · 행동 가능 · `doctor` 우선순위 ≠ 0인 다른 정착민(자기 자신 제외). 작업 위치 = 환자 칸 또는 4방향 이웃, 소요 `combatWorld.tendWorkTicks [T 30]`, 완료 시 `tendWounds`(`HLT-14`).
  - **이송 `rescue`(작업 종류 `doctor`):** 대상 = 침대 위가 아닌 행동불능 정착민. 비어 있는(다른 환자가 없고 예약되지 않은) 침대 중 환자에게서 경로가 가장 짧은 것으로 옮긴다 — 수행자가 환자 칸에 닿으면 들어 올리고(환자 위치 = 수행자 위치), 침대 칸에 닿으면 내려놓는다. 빈 침대가 없으면 이송 후보가 아니다. 침대 칸에 누운 행동불능 정착민은 건강 환경 `inBed = true`(`HLT-15`·`27`).
  - **Stabilize Here (QoL #6):** `doctor` 작업 안 순서 = ① 출혈사 임박(`HLT-30`) 환자의 지혈 ② 이송 ③ 그 밖의 지혈. 임박 환자는 **이송 대상에서 빠진다**(먼저 현장 지혈). 같은 순위는 `colonistIds` 순.
  - **`해석(PR-W3-2A 2단계)`:** 대피 = **활동 반경 제한** — 구역 안 정착민이라도 경로 끝이 구역 밖인 작업(욕구 행동 포함)은 할당 직후에 해제한다(한 걸음도 나가지 않게). 운반·납품 후보는 목표·출처·목적지(창고 = 해치) 칸이 모두 구역 안일 때만. 지혈 대상이 움직이면 수행자가 따라가고(작업 중 이웃에서 벗어나면 이동 단계로 복귀), 이송 중 환자 위치 = 수행자 위치(4단계 이동 직후 동기화), 침대 도착 시 내려놓고 두 예약(`patient:<id>`·`bed:<id>`)을 해제한다. 잡 종류 `tend`·`rescue`는 `1B` 산문 계약을 2단계에서 타입(`types/jobs.ts`)으로 옮긴 것이다.
  - 출처: `ORD-48`, `OQ-314`, `HLT-14`·`27`·`30`, 디렉터 `PR-W3-2A` 지시(부상 시 응급 지혈·이송 · QoL #6), `해석(PR-W3-2A 1A)`(대상·수행자 조건 · 자기 지혈 없음 · 빈 침대 선택 · 의료 순서 · 지혈 소요 30틱) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`WLD-138` 전투 이벤트 승격 · 기록장** — 전투 초안(`CMB-70` 7종)과 `raidWarning`·`enemyKilled`·`enemyEscaped`를 6단계에서 `SimEvent { kind, causeKey: 'combat', payload }`로 번호를 매긴다(`WLD-18`). 기록장(`WLD-19`) 제외 목록에 `shotResolved`를 더한다(발당 1건 — 마일스톤 기록장을 밀어내지 않게, `stepWorld` 반환에는 남는다). 그 밖의 전투 이벤트는 마일스톤으로 남는다. `repairBlockedByCombat`은 피격 틱에 그 칸을 대상으로 진행 중인 건설·수리 작업이 있을 때 칸마다 틱당 1건(`unlockAtTick = tick + repairLock.ticks`). 잠긴 칸(`isRepairLockedByCombat`)은 건설·수리 작업 후보에서 빠지고 진척하지 않는다. **(`PR-R`) 전투 초안에서 `breachDetonated`를 빼고 `structureAttacked` · `structureDestroyed`를 더한다(`CMB-70`). 기록장 제외 목록에 `structureAttacked`를 더한다(공격 사이클마다 1건 — `shotResolved`와 같은 이유), `structureDestroyed`는 마일스톤으로 남는다. 구조물 수리 작업(`WLD-151`)도 이 잠금을 따른다.**
  - **`해석(PR-W3-2A 2단계)`:** 피격 기록은 사격 결과(`shotResolved`)마다 판정한다(명중·빗나감 공통 — 앞칸 구조물이 맞는다고 본다). 건설 작업은 청사진 발자국, 수리 작업은 설비 발자국 중 한 칸이라도 잠기면 후보 제외·진척 정지(작업·예약은 유지).
  - 출처: `CMB-44`·`70`, `BALANCE_BENCH` §5, 디렉터 `PR-W3-2A` 지시(측정 훅을 `world.eventLog`로 승격, `causeKey: 'combat'`), `해석(PR-W3-2A 1A)`(`shotResolved` 기록장 제외 · 수리 잠금 이벤트 발행 시점) · ✅ 구현 (`PR-W3-2A` 2단계)
- **`WLD-139` 설정 · 연구 가드 · 1층 벤치** — `SimConfig`에 `combat: CombatConfig`(`src/data/combatConfig.ts`) · `storyteller: StorytellerConfig`(`src/data/storytellerConfig.ts`) · `combatWorld: CombatWorldConfig`(`src/data/combatWorldConfig.ts` — 기본 장비 · 전리품 · 환복·지혈 소요 · 연막 칸 · 복장 연구 표)를 더한다. 연구 가드(`WLD-115`)를 구조물 청사진에도 적용한다 — `placeBlueprints`의 구조물에 `requiredResearch`(`MAP-20`)가 있고 미완료면 명령 전체를 `researchLocked`로 거부한다. 1층 배치 시뮬레이터(`WLD-120`·`sim:15d`)는 `storyteller.raids.enabled = false`로 돈다(`BNC-04` — 2층 분리).
  - 출처: `ARCH-01`·`18`, `WLD-115`, [`BALANCE_BENCH.md`](../BALANCE_BENCH.md) §1 ①, `해석(PR-W3-2A 1A)`(설정 분리 · 구조물 연구 가드 · 1층 습격 끔) · ✅ 구현 (`PR-W3-2A` 2단계)

### 4-15. 습격 직전 완성 기지 프리셋 (`PR-W3-3A`)

- **`WLD-140` 플레이테스트 프리셋 `createRaidPresetWorld(config, preset)`** **[개편 R0 개정 → `WLD-168`]** — 디렉터가 브라우저·모바일에서 곧바로 전투를 시험하도록, 정상 시작 월드(`WLD-20`, `colonistCount`만 프리셋 값)를 바탕으로 **이미 갖춰진 5~6일차 기지**를 조립해 돌려주는 순수·결정론 빌더(`src/sim/world/raidPreset.ts`, 설정 `src/data/raidPresetConfig.ts`). **규칙을 하나도 바꾸거나 더하지 않는다** — 결과는 기존 Save v11 `WorldState`이고(스키마·마이그레이션 불변), 이후 모든 틱은 일반 `stepWorld`다.
  - **조립 순서:** ① 시드 `[F 1]` 협곡 맵(`MAP-19`), 해치 기준 실내 사각형 + 벽 고리 + 문, 협곡 초입(`canyon.mouthTile`) 기준 방어선 칸의 자연 오브젝트를 지운다 — 지울 수 있는 오브젝트(`harvest ≠ null`)만, 폐허면 `ruinParts`·`ruinClusterByTile` 항목도 삭제. 해치·`bedrock` 등 `harvest = null` 칸이 걸리면 `Error('blockedTile')`. ② 구조물은 `placeBlueprints` → `completeBlueprint`(`MAP-21`·`27`), 설비는 `placeBuildingBlueprint` → `completeBlueprint`(`MAP-53`·`27`)로 놓는다(거부되면 `blockedTile`·`buildingRejected`). 해치 칸에는 바닥·지붕을 두지 않는다. ③ 전력 슬롯: 배터리 `stored = batteryStored`, 소비 설비(`powerDelta < 0`) `powered = true`(시간 정산이 공급된 망에 쓰는 값과 같음). ④ 방·이동·전력망·방 온도 캐시를 `createWorld`와 같은 방식으로 재계산, `dirtyFlags` 모두 `false`. ⑤ 정착민: 시작 칸 · 전투 복장 `combatOutfit = outfit`(실제 착용은 소집 시 사물함 환복 — `WLD-134`) · 정착민마다 포메이션 슬롯 1칸(`ORD-30`). ⑥ 창고(재료는 항상 존재, 부패 품목은 신선도 1). ⑦ 시각 = `day`일 `hour`시 정각, 연구 = `research` 순서대로 완료(활성 없음).
  - **습격 예고:** `storyteller.plannedRaid = { raidId: raidsLaunched + 1, arrivalTick = tick + arrivalRealSeconds × ticksPerRealSecond1x, detectorWarningTick = arrivalTick − detectorLeadRealSeconds × ticksPerRealSecond1x, radarWarningTick = tick, enemyKinds, budget = Σ baseEhp × unitCostPerEhp }`, `nextRaidTick = null`. 첫 틱에 작동 중 경보 레이더가 `raidWarning(source 'radar')`를 내고(`STY-20`·`21`), 쉘터 감지기 경보·도착·`raidStarted`는 일반 규칙 그대로다. 습격 1회를 이미 겪은 기지로 본다(`raidsLaunched = 1`, `lastRaidEndedTick` = 하루 전) — 첫 습격 전용 편성(`STY-40`)과 섞이지 않게.
  - **`PR-R` 메모 (2026-12-13):** 조립 규칙은 바뀌지 않는다. 결과만 달라진다 — 문이 적을 막으므로(`MAP-74`) 적은 문 · 벽 · 방호벽을 부수고 들어오고(`CMB-47`), 정문을 지정하지 않는다(`WLD-133`). 프리셋 지붕(실내 12×8)은 모든 칸이 벽에서 4칸 안이라 지붕 지지(`MAP-72`)에 걸리지 않는다(`1B` 테스트로 고정).
  - **진입:** URL `?preset=raid` 또는 시작 화면 `[전투 테스트 바로 시작]`(디버그 진입). 일반 진입·`?seed=1&raids=0` 감사 경로는 바뀌지 않는다.
  - **`PR-S` S2 개정 (2026-12-14, 작업 메시지 Y 5 — 방벽 시험 장면):** 방어선을 **해치 기준 나무 방벽 고리 + 동쪽 성문**으로 바꾼다. 협곡 초입(`fromMouth`) 기준 방어선(토낭 6 · 강화 방호벽 2쌍 · 사격 단상 2 · 진형 자리)과 사격 단상(삭제 — [`map.md`](map.md) `MAP-56`)을 지운다. 버튼을 더하지 않고 **기존 프리셋을 바꾼다**(해석 — `[전투 테스트 바로 시작]` 하나로 방벽 전투를 바로 본다).
    1. **나무 방벽(`rampartWood`) 2칸 두께 닫힌 고리** — 고리 안쪽 땅 = 해치 기준 사각형(`raidPresetConfig` 장면 값), 고리 = 그 바깥 2칸 띠. 오브젝트 정리 범위에 고리 · 안쪽 땅을 넣는다(①).
    2. **나무 성문(`gateWood`) 2×2 1개** — 고리 동쪽 변, 해치 행 근처(장면 값). 고리의 그 4칸은 방벽 대신 성문이다.
    3. **바깥 방향** — 고리 + 성문을 `outward: 'auto'`(`MAP-77` 감싸기 모드)로 놓아 정한다 → 방벽 바깥 줄의 바깥 면, 성문 = 동쪽.
    4. **두 번째 엄폐선** — 성문 안쪽(서쪽)에 토낭 · 강화 방호벽 몇 칸(장면 값 — 방벽이 뚫린 뒤 엄폐, 결정 8).
    5. **진형 자리** — 동쪽 바깥 줄(사격 자리) 칸들, 정착민마다 1칸(`ORD-30`). 소집하면 정착민이 안에서 방벽에 올라(`WLD-154` 1초) 사격 자리에 선다.
    - 그 밖의 조립 순서 · 실내 기지 · 습격 예고 · 탄 재고는 그대로다. 결과는 세이브 v13 `WorldState`(`WLD-98`).
  - **공용 탄 재고 (`PR-W3-3B`):** `preset.ammoStock`(재고 탄종 → 발 수)을 `combat.ammoStock`으로 복사한다 — `[T]` EMP탄 30발(카빈 4정 × 3발 = 1회 일제 사격 12발 → 약 2.5회분). 디렉터 지시 예시는 20발이었다(`해석(PR-W3-3B)`).
  - **`해석(PR-W3-3A)`:** 기지 배치(실내 12×8 · 침대 4 · 조명 · 연구대 · 전기 조리대 · 식탁 · 난방기 · 전투 사물함 2×4 · 배터리 2 · 태양광 2 · 경보 레이더) · 방어선(초입 서쪽 4~5칸, 사격 단상 + 강화 방호벽 2쌍, 토낭 6칸, 가운데 3칸 통로 비움 — 강제 폭파 없음 `CMB-40`) · 도착 40초 · 감지기 30초 전 · 배터리 105 × 2 · 웨이브 6명(지휘관 1) · 이전 습격 기록 1회는 Claude가 정한 장면 값이다(밸런스 수치 아님, `[T]`).
  - 출처: 디렉터 `PR-W3-3A` 지시(2026-12-09 — 시드 1 동쪽 협곡 · 5~6일차 · 침대 4 · 태양광 2 + 배터리 2 ≈ 200~220🔋 · 경보 레이더 작동 · 연구 5종 · 2×4 사물함 · 방어선 · 정착민 4 · 카빈 + 경량 방어구/헬멧 · 포메이션 슬롯 · 비상 연막 · 지휘관 포함 5~6명 · 30~45초 후 도착 · 레이더 경보 활성 · Save v11 불변), `해석(PR-W3-3A)`(위 장면 값 · 오브젝트 정리 범위 · 이전 습격 1회) · ✅ 구현 (`PR-W3-3A`)

### 4-16. 전투 준비 시트 조회 (`PR-W3-3B`)

- **`WLD-141` 소집 소요 추정 `estimateMusterTicks(world, config, skipGearSwap)`** **[개편 R5 개정 → `WLD-209`: ~~`skipGearSwap` 인자 · 「비상 즉시 배치」 ETA~~ 개편 R5로 삭제]** — `UX-08` `[전투 준비 시트]`의 「환복 후 배치」·「비상 즉시 배치」 ETA를 위한 **읽기 전용 순수 조회**(`src/sim/world/musterEstimate.ts`). 지금 소집하면 가장 늦은 정착민이 배치 칸에 서기까지의 게임 틱을 돌려준다. 상태·난수·이벤트를 건드리지 않는다.
  - **계획:** 지금 상태로 `musterBattleFormation`(`ORD-36`·`37`)을 돌린 배치 목록 — `WLD-134`와 같은 후보(`colonistIds` 순 생존 정착민) · 사물함 유무 · `skipGearSwap`.
  - **배치마다:** 환복이 필요하고(`needsGearSwap`) 도달 가능한 사물함 접근 칸이 있으면 `가장 가까운 접근 칸까지 경로 + combatWorld.gearSwapTicks + 그 칸 → 배치 칸 경로`, 아니면 `배치 칸까지 경로`. 경로 = `findPathToAny(world.nav, …)`, 경로 시간 = 들어가는 칸마다 `1 / (movement.baseTilesPerTick × movement.gaitMultiplier.run × 칸 속도)`의 합(통증·이동 능력 감속은 무시), 배치마다 올림. **`PR-GAIT`:** 소집 이동(사물함 접근·배치 칸)은 `move` 잡이라 항상 뛰기(`WLD-142` 성격 `urgent`)이므로 추정에도 뛰기 배율을 곱한다 — 곱하지 않으면 「약 N초」가 실제보다 `gaitMultiplier.run − 1`(= `[T 1.3]`에서 +30%)만큼 길게 표시된다(`OQ-335` 구현 필수 항목 2). 환복 머무름 `gearSwapTicks`는 이동이 아니므로 그대로.
  - **결과:** 배치들의 최댓값. 배치 칸에 닿지 못하는 배치는 뺀다. 이미 소집 중이거나 닿는 배치가 하나도 없으면 `null`(UI는 「—」).
  - **`해석(PR-W3-3B)`:** 추정은 근사다 — 통증·이동 능력 감속, 경로 혼잡, 소집 뒤의 습격 이동은 보지 않는다(시트는 "약 N초"로 표시). 실제 소집은 일반 `WLD-134` 규칙 그대로다.
  - **`PR-S` S2 (`1B` 해석):** 경로 시간에 **오르내리기 대기(`WLD-154`)를 더한다** — 경로가 건너는 경계마다 `classifyFortEdge`(`MAP-79`)가 `'climb'`이면 `movement.fortification.climbTicks`, `'descend'`(2026-12-14 정정: 방벽 위 → 안쪽 땅)이면 `descendTicks`. 습격 프리셋의 진형 자리가 방벽 바깥 줄로 옮겨져(`WLD-140`) 소집 경로가 방벽을 오르므로, 더하지 않으면 ETA가 오르기 1초만큼 짧게 표시된다(M4 회귀 `musterEstimate.test.ts`가 그 차이를 잡는다).
  - 출처: [`UX_V1.md`](../UX_V1.md) `UX-08`, 디렉터 `PR-W3-3B` 지시 B(「환복 후 배치(예상 소요 시간 표시)」), `WLD-134`, `ORD-36`·`37`, §4-4 이동 · ✅ 구현 (`PR-W3-3B`) / 뛰기 배율 반영: `OQ-335` 구현 필수 항목 2 · ✅ 구현 (`PR-GAIT` 2단계 — M4 실측: 「환복 후 배치」 ETA 191 vs 실제 193틱 · 「비상 즉시 배치」 171 vs 172틱, 오차 −1.0% / −0.6%)

### 4-17. 구조물 체력 · 지붕 · 지역 판정 (`PR-R`)

> [`OQ-336`](OPEN_QUESTIONS.md#oq-336) S1(구조물 체력) · 추가 결정 2026-12-13 · 디렉터 메시지 R. 체력 상태 · 피해 · 파괴 · 지붕 판정 · 진영별 칸 분류는 [`map.md`](map.md) `MAP-70`~`74`, 적 돌파는 [`combat.md`](combat.md) `CMB-45`~`48`, 길찾기 v2는 [`map.md`](map.md) §11 `PTH-09`~`12`. 이 절은 **월드가 그 함수들을 언제 부르고, 작업 · 예약 · 이벤트와 어떻게 잇는지**를 정한다.

- **`WLD-150` 구조물 체력 월드 연결** — 체력 상태는 `map.structureHp`(`MAP-70`, 세이브 v12 `WLD-97`)다.
  - **피해:** 적 구조물 공격(`CMB-47`)이 3단계 적 FSM 안에서 `damageStructureAt`(`MAP-71`)를 부른다. 이벤트 초안 `structureAttacked` · `structureDestroyed`는 6단계에서 승격한다(`WLD-138`, `causeKey: 'combat'`). 그 밖에 구조물 체력을 바꾸는 곳은 수리(`WLD-151`)뿐이다(`CMB-48`).
  - **파괴된 같은 틱의 유령 정리:** 파괴된 설비를 대상으로 하는 모든 작업(`repair` · `refuel` · `cook` = `buildingId`, `sleep` = `bedId`, `research` = `benchId`, `repairStructure` = 그 키)을 정착민마다 `cancelJob`(`WLD-51`)하고 `billsByBuildingId[String(id)]`를 지운다(`WLD-47` ① 철거 유령 정리와 같은 방식). 파괴된 구조물 칸의 지정 · `structureHp` 항목은 `MAP-71`이 지우므로 그 지정 작업 · 구조물 수리 작업도 같은 틱에 취소한다(`WLD-51` 대상 소멸). 들고 있던 자원은 `WLD-51`대로 떨어뜨린다. **식탁 파괴:** 식탁은 예약 키가 없으므로 식사 작업의 `toTable` 단계는 취소하지 않는다 — 도착했을 때 식탁이 없으면 `WLD-113`의 철거 규칙대로 그 자리에서 식탁 없이 먹는다(`1B` 테스트로 확인 — Antigravity 선행 검수 메모).
  - **부서진 칸에 선 사람:** 적이 문을 부술 때 그 칸에 정착민이 서 있으면 그대로 둔다(잔해는 통행 가능 — 밀어내기 없음).
  - **체력 막대:** 렌더가 `getStructureHealthAt`(`MAP-70`) · `structureHp`를 읽어 손상된 지물 위에 그린다(`src/render` 덧그림 1곳 — 시뮬 규칙 아님).
  - 출처: 디렉터 메시지 R(체력 0이면 잔해 · 적은 계속 전진 · 피해 입은 구조물 위 체력 막대), `WLD-47` ①, `해석(PR-R 1A)`(파괴 유령 정리 범위 · 문 칸에 선 사람) · 상태: `1B`, 2단계
- **`WLD-151` 구조물 수리 작업 `repairStructure` (건설 일)** — 손상된 구조물 · 설비(`structureHp` 항목)마다 후보 1개를 **자동으로** 만든다(지정 명령 없음 — 손상된 것은 항상 수리 대상).
  - **후보 조건:** 예약 키 `structureRepair:<key>`(`WLD-40`), 작업 열 = 건설, 목표 타일 = 그 지물에 4방향으로 붙은 통과 가능 칸(건설 작업의 서는 자리와 같음 — 설비는 발자국 둘레), 같은 지역(`WLD-41`·`153`). **`raid ≠ null`이면 후보가 없고, 진행 중이면 진척하지 않는다**(`OQ-336` 추가 결정 C — 전투 중에는 회복 수단이 없다. 습격 중 잔해 철거 `WLD-131`과 같은 방식). 습격이 끝나도 피격 수리 잠금(`CMB-44`, `WLD-138`) 동안은 후보에서 빠지고 진척하지 않는다(지물 칸 중 하나라도 잠기면 — `WLD-138` 해석과 같음).
  - **선택 순서:** `WLD-42` 후보 종류 순서에서 `build` 바로 다음(`harvest → deliver → build → repairStructure → haul`), 같은 종류 안은 지금 규칙(거리 → 타일 인덱스).
  - **진척:** `work` 단계 틱마다 회복량 `= 작업 속도(WLD-46, 건설 스킬) × maxHp ÷ 그 지물의 건설 작업량(buildConfig workTicks — **`PR-S` S2: 구조물은 누적 작업량 `getStructureTotalWork`, [`map.md`](map.md) `MAP-78`**) × structureRepair.speedRatio [T 2]` → `repairStructureAt`(`MAP-70`). 만체력(항목 삭제)이 된 틱에 예약 해제 · 작업 종료. **재료는 쓰지 않는다.** 체력 자체가 진척이라 따로 저장할 진척 값이 없다(작업은 `{ kind: 'repairStructure', key, stage, reservedKey }` 꼴 — 정확한 형식은 `1B` 계약).
  - **기존 작업 연동 (Antigravity 선행 검수 메모 반영):** 이동 성격 `getTravelCharacter`(`WLD-142` — 빠짐없는 분기)에서 `repairStructure` = `'work'`(평소 일하러 가는 길). 욕구 활동 `getColonistActivity`(`WLD-101`)에서 `repairStructure`의 `work` 단계 = `repair`(설비 수리와 같은 활동 — `NDS-04` 단계 배율도 같음). 후보 종류 순서는 위 선택 순서(`WLD-42`).
  - **이벤트:** 없음(완료는 체력 막대가 사라지는 것으로 보인다 — 미사용 계약 금지).
  - **철거와의 관계:** 손상 구조물도 철거 지정 · 환급은 지금 규칙 그대로(체력 비례 없음 — `MAP-26`, `CMB-48`).
  - 출처: 디렉터 메시지 R(해체 · 수리와의 관계 — 1A 해석 d), `OQ-336` 추가 결정 C(수리는 전투가 끝난 뒤 정착민이 한다), `CMB-44`, `해석(PR-R 1A)`(d: 자동 후보 · 건설 일 · 재료 없음 · 속도 = 건설 작업량 기준 ×2 · 습격 중 정지 · 이벤트 없음) · 상태: `1B`, 2단계
- **`WLD-152` 지붕 붕괴 시점** — Dirty 재계산(`WLD-70` — 2단계 · 6단계)에서 `nav` 또는 `room` 깃발이 켜져 있으면, **캐시를 다시 만들기 전에** `collapseUnsupportedRoofs`(`MAP-73`)를 1회 부른다. 받침이 사라지는 일(구조물 파괴 `MAP-71` · 철거 `MAP-26` · 암석 채굴)은 모두 `nav` 깃발을 켠다.
  - 지운 완공 지붕이 1칸 이상이면 `room` 깃발이 켜져 같은 재계산에서 방을 다시 만든다(`MAP-40`). 이벤트 `roofCollapsed { tiles }`(`causeKey: 'labor'`, 지운 완공 지붕 칸 row-major — 0칸이면 이벤트 없음, 마일스톤).
  - 취소한 지붕 청사진은 `WLD-71`(지붕은 재료가 없어 환급 없음)과 `WLD-51`(대상 소멸 — 그 청사진을 예약한 작업 취소)을 따른다.
  - **`PR-AC` 개정 (2026-12-15 검수 수정, `WLD-158` ③):** 붕괴 결과의 `withdrawn`(취소된 지붕 청사진 칸에서 회수한 `autoClear` 지정, [`map.md`](map.md) `MAP-73`·`82` ⑤) 칸마다 `designation:<i>` 예약을 가진 작업을 취소한다(`WLD-51`). 순서: 지붕 청사진 환급 · 작업 취소(지금 그대로) → 회수 칸 작업 취소 → `roofCollapsed` 이벤트(지금 그대로).
  - **불변식:** 1틱 이상 진행한 `stepWorld` 반환 월드에서 모든 지붕은 지지된다(`MAP-73`). 성능: 지붕 칸마다 반경 안 받침을 찾는 식으로 구현해도 결과가 같으면 된다(측정 1회 — `OQ-336` 추가 결정 A-6).
  - 출처: `OQ-336` 결정 5(받칠 것이 없어진 지붕 칸만 사라짐 · 아무도 다치지 않음), `WLD-70`, `해석(PR-R 1A)`(e: 붕괴 시점 = Dirty 재계산 앞 · 이벤트 원인 키 `labor`) · 상태: `1B`, 2단계
- **`WLD-153` 지역 판정 사용처 목록** — 지역 라벨(`nav.regionByTile`)은 `PR-R`부터 **강연결 성분**(`PTH-10` — 갔다가 돌아올 수 있는 칸끼리 같음)이다. 사용처의 코드는 그대로 두고 뜻만 좁힌다 — "같은 지역" = "서로 오갈 수 있다". 그래서 한쪽 방향 길(`PTH-09`, S2 방벽)이 생겨도 **거짓으로 "갈 수 있다"고 하지 않는다**(예: 성문 없는 방벽 밖의 수달은 안쪽 일을 후보로 보지 않는다). 한쪽 방향 길이 없는 지금은 결과가 100% 같다.

  | 파일 (`src/sim/world/`, `main` 88b9dca 기준) | 자리 수 | 판정 | `PR-R` 뒤 뜻 |
  |---|---|---|---|
  | `commandMap.ts` 86~87 | 2 | 이동 명령 대상 칸(`WLD-52`) | **한쪽 도달 `canReachRegion`**(`PTH-11`)으로 바꾼다 — 유일한 의미 변경 |
  | `create.ts` 295 | 2 | `buildNav`의 `computeRegions` 호출 | + `computeRegionGraph`(`WLD-73`) |
  | `farmFood.ts` 144~218 | 6 | 재배 · 조리 후보 · 재료 공급원 | 같은 지역(서로 오감) |
  | `jobCandidates.ts` 179~662 | 29 | 모든 작업 후보(`WLD-41` — 수확 · 청사진 · 투입 · 운반 · 하역 · 급유 · 수리 · 연구 · 해치 `hatchOk`) + `repairStructure`(`WLD-151`) | 같은 지역(서로 오감) |
  | `jobNeeds.ts` 37~58 | 3 | 식탁 · 욕구 접근 칸 | 같은 지역(서로 오감) |
  | `needsWorld.ts` 164~280 | 5 | 음식 · 침대 등 욕구 대상 | 같은 지역(서로 오감) |
  | `supply.ts` 322~438 | 7 | 공급원 · 적치 칸 · 해치 | 같은 지역(서로 오감) |
  | `types/state.ts` 46~52 | 2 | `NavCache` 계약 | + `regionGraph` 필드 |
  | 합계 | 56(약 58) | | |

  - 적은 지역 판정을 쓰지 않는다(흐름장 `CMB-46`). 전투 이동(`WLD-134` 배치 · 대피)은 경로 탐색이 직접 판정한다(지역 미사용).
  - 출처: 디렉터 메시지 R(8파일 약 58곳이 한쪽 방향 길에서도 뜻이 맞아야 함 — 방식은 1A), `PTH-10`·`11`, `해석(PR-R 1A)`(g: 강연결 성분 채택 · 이동 명령만 한쪽 도달) · 상태: `1B`, 2단계

### 4-18. 방벽 오르내리기 · 성채 명령 (`PR-S` S2, 2026-12-14)

> [`OQ-336`](OPEN_QUESTIONS.md#oq-336) 결정 6(오르내리기 — 1배속 기준 최종 답) · 해석 f · g(이 절에서 **확정**). 어느 경계가 오르기 · 내려가기인지는 [`map.md`](map.md) `MAP-79`, 바깥에서 오르기 금지(길찾기)는 `MAP-80`. 이 절은 **시간 · 사격 · 취소 · 파괴 처리**를 정한다.

- **`WLD-154` 오르내리기 대기 (경계 준비 시간)** — 정착민 이동(`WLD-31` 경로 추종)에서 다음 웨이포인트 `to`로 향하기 전에, 지금 칸 `from`(`tileOf`)과 `to`의 경계가 `'climb'` 또는 `'descend'`(`MAP-79`)이면 **그 경계 앞에서 준비 시간만큼 멈춘 뒤** 건넌다.
  - ~~**준비 시간:** 오르기 `movement.fortification.climbTicks` `[T 10]`(1배속 1초) · 바깥으로 내려가기 `descendTicks` `[T 40]`(4초, 범위 3~5초). 안쪽으로 내려오기(`'level'`)는 준비 없음.~~
  - **준비 시간 (개편 명세 Q8-1로 개정, 2026-12-14):** 안쪽 땅 → 방벽 위 오르기(`'climb'`) `movement.fortification.climbTicks` `[T 10]`(1배속 1초) · 방벽 위 → 안쪽 땅 내려오기(`'descend'`) `descendTicks` `[T 10]`(1초 — "등반/하강 정확히 10틱(1.0초) 통일"). **바깥으로 내려가기는 없다**(`MAP-79` `'blocked'` — 밖으로 나가는 길은 성문뿐).
  - **상태:** `MovementState.edgeWait?: { from, to, kind: 'climb' | 'descend', readyAtTick }`(저장 — v13 `WLD-98`). 경계 앞에 처음 선 틱 `t`에 `readyAtTick = t + 준비 틱`으로 만들고 그 틱은 움직이지 않는다(남은 이동 예산 버림). `tick < readyAtTick`인 틱은 움직이지 않는다. `tick ≥ readyAtTick`이면 그 경계를 지금 규칙대로 건넌다. 준비 틱이 0이면 멈추지 않는다.
  - **지우기:** `from`을 벗어나면(경계를 건넘) 이동 상태를 쓸 때 지운다. **다른 명령 = 취소:** 경로가 새로 정해지면(`setMovementPath`가 다른 경로로 바꿈 — 이동 명령 · 작업 배정 · 소집 · 작업 취소 · 막힌 경로 재탐색) `edgeWait`는 사라진다. 다시 그 경계 앞에 서면 처음부터 기다린다. 경로 추종 자신이 남은 경로를 다시 쓸 때만 유지한다.
  - **경로를 정한 뒤 경계가 바뀌면 (독립 검수 반영 2026-12-15):** 경로 추종은 매 걸음 지금 지도로 `from → to` 경계를 다시 본다. 따라가던 경로의 다음 경계가 `'blocked'`(경로를 정한 뒤 완공된 방벽의 바깥 면)가 되면 **못 지나는 칸과 같은 재탐색**(`WLD-32` — 한 틱에 한 번, `world.nav`로 다시 찾기 → 성문 경유, 길이 없으면 취소 · 식탁 가던 길이면 제자리 식사)을 하고 대기는 지운다. 기다리던 경계가 `'level'`이 되면(대기 중 그 방벽이 철거됨) **대기를 그 틱에 바로 지운다** — 아직 `from` 칸 안에 있어도 그 틱부터 `WLD-155` 사격 멈춤이 걸리지 않는다. 완공 · 철거는 `dirtyFlags.nav`로 다음 단계 2a/6 재계산에 들어가므로 다음 틱 재탐색은 새 바깥 면을 반영한다(같은 틱 4단계 안에서 완공된 경우만 그 틱 한 번 제자리).
  - **통증 · 걸음 · 비:** 준비 시간은 이동 속도와 무관한 고정 틱이다(해석 — 1배속 초 기준 디렉터 답).
  - **적:** 적은 방벽을 오르내리지 않는다(부수고 지나감 — `CMB-46` 해석). 이 규칙은 정착민 이동에만 있다.
  - 출처: `OQ-336` 결정 6("안에서 오르기 `[T 1초]`" — ~~"안쪽으로 내려오기 준비 없음 · 바깥으로 내려가기 준비 `[T 4초 (3~5초)]`"~~), **개편 명세 Q8-1**(오르기 1초 · 내려가기 1초 통일 · 기존 내려가기 4초 삭제 · 외곽 땅 투신 차단 — 2026-12-14 정정, 원문 인용은 [`OPEN_QUESTIONS.md`](OPEN_QUESTIONS.md#oq-336) 결정 6), `해석(PR-S 1A)`(경계 앞 대기 · 그 틱 예산 버림 · 고정 틱 · 새 경로 = 취소) · 상태: `1A`
- **`WLD-155` 오르내리기 준비 중 사격 멈춤 · 엄폐 유지 (개편 명세 v1.0.1 Q8-1로 개정, 2026-12-15)** — `edgeWait`가 있고(`kind`가 `'climb'`이든 `'descend'`이든) `tick < readyAtTick`인 정착민은 그 틱의 정착민 사격(`WLD-132` ④ — `CMB-18` 사격 사이클)을 **건너뛴다**(사격 대상 · 사이클을 진행하지 않는다). **내려오기 준비**(방벽 위에서 출발)는 위치가 방벽 칸 그대로라 **서는 엄폐 · 명중 보너스(`CMB-12` 방벽 위)를 그대로 받는다**. **오르기 준비**는 땅 위라 방벽 엄폐 · 방벽 위 명중 보너스가 없다(지금 규칙 그대로 — 서 있는 칸의 값). 다른 명령이 오면 `WLD-154`대로 준비가 취소되고 사격도 일반 규칙으로 돌아간다.
  - 개편 명세 v1.0.1 Q8-1 원문(Antigravity 「개편 최종 잠금 명세서 v1.0.1」 — 저장소에는 아직 없어 인용으로 남긴다):
    > 1초 이동 준비(edgeWait) 중 규칙: 준비 시간 동안 사격 멈춤, 방벽 위에서 출발하는 내려가기 준비 중에는 방벽 엄폐 유지, 다른 명령이 내려오면 즉시 취소.
  - ~~오르기 대기는 사격을 막지 않는다(땅에서 방벽 너머로는 사선이 막혀 있다 — `CMB-05`).~~ → **개편 명세 v1.0.1 Q8-1로 개정(2026-12-15 — 디렉터 Y 정정 쪽지 2):** 오르기 1초 준비 중에도 사격을 멈춘다.
  - 출처: `OQ-336` 결정 6("준비 중에는 사격하지 않고, 방벽 엄폐는 유지되며, 다른 명령을 내리면 취소" — 원래 바깥으로 내려가기 준비의 규칙), `해석(PR-S 1A)`(사격 단계 건너뛰기), ~~`해석(PR-S 1A)`(오르기는 사격 제한 없음)~~ → **개편 명세 v1.0.1 Q8-1로 개정(2026-12-15)**(오르기 준비도 사격 멈춤), `해석(PR-S 정정 2026-12-14)`(내려오기 1초에 그대로 적용) · 상태: `1A` · 정정 2(2026-12-15)
- **`WLD-156` 발밑 방벽 칸 파괴 → 그 자리에 그대로 (개편 명세 Q8-1로 개정, 2026-12-14)** — 적 구조물 공격(`CMB-47`)으로 **방벽 칸**(`fortification = 'rampart'`)이 파괴되면, 그 칸에 선 정착민은 **그 자리(이제 잔해 땅)에 그대로 남는다** — **피해 · 경직 없음, 하던 일도 취소하지 않는다**(즉시 행동 — "무피해 + 즉시 행동 가능 상태로 그 자리 땅에 그대로 남는다(낙하 피해·경직 없음)"). 위치 · 작업 · 경로는 바꾸지 않는다.
  - **오르내리기 대기:** 같은 틱의 정리(`WLD-150`)에서 `edgeWait`의 `from` 또는 `to`가 파괴된 칸인 정착민은 **대기만 지운다**(해석 — 정정 쪽지 "그 칸에서 오르내리기 대기 중이었다면 대기만 지운다"를, 그 칸으로 오르려던 대기까지 넓혔다: 그 경계는 이제 땅끼리라 대기가 뜻이 없다). 남은 경로가 맞지 않게 되면 지금 있는 길 다시 찾기 규칙(`WLD-31`)을 그대로 따른다.
  - 성문 칸 · 다른 지물이 부서진 경우도 지금처럼 그대로 둔다(`WLD-150` "부서진 칸에 선 사람").
  - **업그레이드 청사진:** 파괴로 취소된 청사진(`MAP-71` `cancelledBlueprints`)의 투입 자원은 `WLD-71`대로 그 칸에 떨어뜨리고, 그 청사진을 노리던 작업은 대상 소멸로 취소한다(`WLD-51`).
  - 출처: **개편 명세 Q8-1**(방벽 파괴 시 수달 처리 — 2026-12-14 정정, 원문 인용은 [`OPEN_QUESTIONS.md`](OPEN_QUESTIONS.md#oq-336) 결정 6), `해석(PR-S 정정)`(대기 지우기 = from · to 둘 다) · 상태: `1A`
  - **옛 규칙 (2026-12-14 개정 전 — 이력):**
    - ~~**`WLD-156` 발밑 방벽 칸 파괴 → 안쪽 땅으로 내려섬 (해석 g 확정)** — 적 구조물 공격(`CMB-47`)으로 **방벽 칸**(`fortification = 'rampart'`)이 파괴된 같은 틱의 정리(`WLD-150`)에서, 그 칸(`tileOf`)에 선 정착민을 **안쪽 땅**으로 옮긴다 — **피해 없음**.~~
    - ~~**안쪽 땅 찾기:** 파괴된 칸(이제 잔해 — 땅)에서 너비 우선(`PTH-01` 이웃 순서)으로 넓힌다. 출발 칸에서는 **옛 바깥 방향 마스크**(`MAP-71` 결과 `facing`)의 방향으로 넓히지 않고, 그 밖의 칸 사이는 `MAP-79` 경계가 `'level'` 또는 `'climb'`이고 들어갈 칸이 통과 가능(`MAP-30`)할 때만 넓힌다(`'descend'` · `'blocked'`는 넘지 않음). **성문 칸은 지나가지 않는다**(성문 밖으로 새는 일 방지). 처음 꺼낸 칸 중 출발 칸이 아니고 통과 가능하며 성채(방벽 · 성문)가 아닌 칸이 목적지다.~~
    - ~~**옮기기:** `WLD-33` 밀어내기와 같다 — 작업 취소(`WLD-51`, 예약 해제 · 들고 있던 자원은 그 자리에 떨굼) 후 목적지 칸 중심으로 옮기고 경로 · `edgeWait`를 비운다. 목적지가 없으면 그대로 둔다(잔해 칸 위).~~
    - ~~성문 칸 · 다른 지물이 부서진 경우는 지금처럼 그대로 둔다(`WLD-150` "부서진 칸에 선 사람").~~
    - ~~**업그레이드 청사진:** 파괴로 취소된 청사진(`MAP-71` `cancelledBlueprints`)의 투입 자원은 `WLD-71`대로 그 칸에 떨어뜨리고, 그 청사진을 노리던 작업은 대상 소멸로 취소한다(`WLD-51`).~~
    - ~~출처: `OQ-336` 브리핑 해석 g("발밑 방벽 칸이 부서지면 그 칸의 수달은 안쪽 땅으로 내려선다(피해 없음)"), `WLD-33`, `해석(PR-S 1A)`(너비 우선 · 바깥 면 · 내려가기 경계 · 성문 제외 · 밀어내기와 같은 작업 취소) · 상태: `1A`~~
- **`WLD-157` 성채 명령 (방벽 · 성문 · 업그레이드)** —
  - **`placeBlueprints { structure, tiles, outward? }`** — `outward`(`'auto' | 'north' | 'east' | 'south' | 'west'`, 없으면 `'auto'`)를 `placeBlueprints`(`MAP-21` 개정)에 넘긴다. 성채가 아닌 구조물은 무시한다. 이벤트 · 거부 보고는 지금과 같다(`blueprintPlaced` · `blueprintRejected`). ~~방벽 · 성문은 연구 잠금이 없다(`MAP-75`).~~ 나무 · 석재 단계는 연구 잠금이 없고 강철 단계만 `baseDefense`(`MAP-75` — 2026-12-14 정정, 일반 배치의 `WLD-115` 연구 가드가 그대로 막는다).
  - **`upgradeStructures { tiles }`** (신규) — `placeUpgradeBlueprints`(`MAP-78`)를 부른다. 놓인 칸은 `blueprintPlaced { structure: 다음 단계, … }`, 거부는 `blueprintRejected`(사유 `notUpgradable` · `blueprintExists` · `alreadyDesignated` · `outOfBounds` — 업그레이드 거부의 `structure`는 그 칸 `building` 레이어 구조물 종류, 그 칸에 없거나 격자 밖이면 `null`. 그래서 `blueprintRejected.structure` 형식이 `StructureKind | null`로 넓어진다 — 일반 배치 거부는 지금처럼 놓으려던 종류, `1B` 해석). 다음 단계 종류에 `requiredResearch`가 있으면 `WLD-115`와 같은 연구 가드(~~1막 성채는 없음~~ → 2026-12-14 정정: 강철 단계 `rampartSteel` · `gateSteel`이 `baseDefense` — `MAP-75`, 개편 명세 Q10. 잠겨 있으면 명령 전체를 `researchLocked`로 거부 — `WLD-139`와 같은 방식, `2단계` 해석). 일시정지 중에도 받는다(배치 명령과 같음).
  - 성문 2×2 · 방벽 두께 2는 UI 도구가 만든 칸 목록으로 들어온다(시뮬은 모양을 검사하지 않는다 — `MAP-75`).
  - 출처: `OQ-336` 결정 6 · 7, 해석 e, `WLD-12`, `해석(PR-S 1A)`(선택 인자 · 업그레이드 명령 1종 · 같은 이벤트) · 상태: `1A`

### 4-19. 식물 위 청사진 자동 베기 연동 (`PR-AC`, 2026-12-15)

- **`WLD-158` 자동 베기 연동** — [`map.md`](map.md) `MAP-82`의 월드 쪽. 청사진을 나무 · 산딸기 덤불 칸에 놓으면 맵이 그 칸에 자동 베기 지정(`autoClear` — 나무 = 벌목, 덤불 = 채집)을 내리고, 월드는 아래를 더한다.
  - **① 건설 대기:** `WLD-41` 건설 `build` 후보는 `isBlueprintAwaitingClear(map, blueprint, …)`가 거짓일 때만 만든다(발자국에 나무 · 덤불이 남아 있지 않음). 자원 투입 `deliver`는 그대로(식물을 베는 동안에도 재료를 옮긴다 — 해석). 식물이 없어지면 다음 할당(3단계)부터 건설 후보가 된다. 지금 작업 순서(투입 → 건설)는 그대로다.
  - **② 자동 채집 완료:** `autoClear` `forage` 지정의 수확 완료(`WLD-47`) — 맵이 덤불을 지운 뒤(`MAP-82` ④), 그 덤불이 **완료 틱에** 익었으면(`isBerryReady(berryRegrowByTile, tile, tick)`, [`food.md`](food.md) `FOOD-20`) `FoodConfig.forage`의 `item × amount`를 그 칸에 떨어뜨리고(신선도 = `initialFreshness` `WLD-93`), 익지 않았으면 열매 없이 덤불만 사라진다. 어느 쪽이든 `berryRegrowByTile["<i>"]`를 지우고(덤불이 없다) 재성장 기록을 새로 쓰지 않는다. 이벤트는 지금과 같은 `harvestCompleted { designation: 'forage', … }`. `autoClear` 벌목은 지금 벌목과 같다(목재 = `mapConfig.objects.tree.harvest.yield` `[T 25]`).
  - **③ 회수된 지정의 작업 취소:** `cancelBlueprints` · `undoLastPlacement` 명령(`WLD-71`)에서 맵이 돌려준 `withdrawn` 칸마다 `designation:<i>` 예약을 가진 작업을 취소한다(`WLD-51` 대상 소멸 — `cancelDesignations` 명령과 같은 방식). 순서: 청사진 취소 이벤트 · 환급 · 청사진 작업 취소(지금 그대로) → 회수 칸 작업 취소. **지붕 붕괴(`WLD-152`)로 취소된 지붕 청사진도 같다**(검수 수정 2026-12-15 — `collapseUnsupportedRoofs`의 `withdrawn`).
  - **④ 명령 · 이벤트:** 자동 지정은 맵 함수가 직접 쓰므로 `designationRejected`(`regrowing` 포함)를 거치지 않는다 — 덜 익은 덤불도 대상이다. 새 명령 · 새 이벤트는 없다(`blueprintPlaced` · `blueprintRejected` · `buildingRejected`는 지금과 같다 — 식물 칸은 이제 `naturalObject`로 거부되지 않는다).
  - **⑤ 세이브:** `autoClear`는 지정 항목에 그대로 저장된다(`WLD-98` `PR-AC` 개정 — v13 유지).
  - **⑥ 화면:** 새 그림 · 표시를 만들지 않는다(디렉터 2026-12-15 — 그래픽 · UI는 '최소한 플레이 가능한 틀'). 배치 미리보기는 맵 배치 함수를 그대로 돌리므로 나무 · 덤불 칸이 초록(받아들임)으로 바뀌고, 자동 지정은 지금 벌목 · 채집 표시(지정 종류별 그림)로 보인다.
  - 출처: 디렉터 2026-12-15 메시지 AA 결정 1 · 3 · 4 · 5, `해석(PR-AC 1A)`(투입은 계속 · 완료 틱 기준 익음 판정 · 재성장 기록 삭제 · 회수 작업 취소 순서) · 상태: 구현 (`jobCandidates.ts`, `actionWorkLabor.ts`, `commandMap.ts`, `save.ts`)

### 4-8. 세이브 (`ARCH-13`)

- **`WLD-80` 평면 상태 (저장 상태 기준)** — (W2-0: 파생 캐시 `nav`·`roomIdByTile`·`buildingIdByTile`은 이제 실제로 TypedArray다 — `WLD-73`, `MAP-42`.) 평면 JSON 규칙은 **저장 상태**(`SaveFile` = `serializeWorld` 결과)에 적용된다: `JSON.parse(JSON.stringify(save))`로 손실 없이 복원되고 `undefined`·`Map`·`Set`·`class`·함수·`NaN`·`Infinity`를 쓰지 않는다(빈 값은 `null`). **저장하지 않는 파생 캐시**(`nav`, `map.roomIdByTile`, `map.rooms` — 로드 시 저장 상태에서 결정론적으로 재생성)는 이 규칙의 대상이 아니며 성능상 필요하면 향후 TypedArray(`Uint8Array`·`Int32Array` 등)를 허용한다(현재 구현은 일반 배열). 저장 필드는 계속 평면 JSON만 쓴다.
  - 출처: `ARCH-13`, 디렉터 지시(PR-D 2026-12-02 `🔴4 A` 1단계: 평면 JSON = 저장 상태, 파생 캐시 TypedArray 허용) · 상태: 구현 (`WorldState` 저장 필드 전체 — 평면 구조 유지)
- **`WLD-81` 세이브 파일 v3 (파생 캐시 제외 + 맵 레이어 압축 + `seed`)** **[개편 R0 개정 → `WLD-160`]** — **`PR-R` 개정: 다음 버전은 v12(`WLD-97`, v11 + `map.structureHp` − `combat.gate`) / v11은 `WLD-96` / PR-W3-0 개정 (`1A` 명세): 다음 버전은 v10(`WLD-95`, v9 + 맵 배치 메타 `map.layout`·`map.canyon` — 협곡 칸은 기존 `terrain`·`objects` RLE에 담김) / W2-4 개정 (`1A` 명세): 다음 버전은 v9(`WLD-89`, v8 + 연구 상태·무드·식탁/연구 작업 필드) / 설정 동기화 개정: 현재 버전은 v8(`WLD-88`, v7 + 궤도 송전 지점 앵커·오브젝트 ID 이관) / W2-3 개정: v7(`WLD-87`, v6 + 자율 작업 AI 필드) / W2-2 개정: v6(`WLD-86`, v5 + 욕구·식량·적치 필드) / W2-1 개정: v5(`WLD-85`) — 형식은 아래 v3 규칙 + 파생 캐시 `map.buildingIdByTile`·`powerGrid` 제외 + 구조물 4레이어(`wire` 포함) 희소 Record + v4·v5 필드.** `serializeWorld(world) = { schemaVersion: 3, world: SavedWorld }`. `SavedWorld` = `WorldState`에서 **파생 캐시 3종**(`nav`, `map.roomIdByTile`, `map.rooms`)을 빼고, `map.terrain`·`map.objects`는 **RLE**, `map.structures.{building,floor,roof}`는 **희소 Record**로 바꾼 것이다. 나머지 필드(`seed`, `map.gridDirty` 포함)는 값 그대로다. `CURRENT_SCHEMA_VERSION = 3`.
  - **RLE(`RleLayer`)** = `{ values, runs }`: row-major 순서로 `values[k]`를 `runs[k]`번 반복. 정규형: `values.length = runs.length`, 모든 run은 정수 `≥ 1`, 인접 값은 항상 다르다(`!==` — `null` 연속도 1 run), run 합 = `width × height`. `encodeRle([]) = { values: [], runs: [] }`.
  - **희소 레이어(`SparseLayer`)** = `{ "<타일 인덱스>": 구조물 ID }`를 `null`이 아닌 칸만, 타일 인덱스 오름차순으로 기록한다.
  - **예산:** 160×120 맵(`MAP-01`) 세이브 JSON **150KB 이하** — 후반 기지 기준(해치 주변 50×50: 6칸 격자 벽·문 + 바닥 + 지붕 전면, 정착민 8명, 바닥 아이템 60묶음). 실측(PR-D 본문 표): 새 맵 약 48KB, 후반 기지 약 110KB. v2 형식이었다면 160×120 새 맵만으로 약 554KB(500KB 초과)라 레이어를 압축한다.
  - 출처: `ARCH-13`, `GDD §6-4`(버전 번호 포함 스냅샷), 디렉터 지시(PR-B: 500KB 초과 시 `nav` 제외 → PR-D `🔴1 A`: `terrain`·`objects` RLE, `structures` 희소 Record, `seed` 저장, 예산 150KB), `해석(PR-B)`(방 캐시 동반 제외), `해석(PR-D)`(RLE `{ values, runs }` 두 배열 형식 · 정규형 · 후반 기지 예산 시나리오) · 상태: 구현 (`serializeWorld`, `encodeRle`)
- **`WLD-82` 마이그레이션 · 디코딩 · 캐시 복원** **[개편 R0 개정 → `WLD-160`·`WLD-161`]** — **(`PR-S` S2 개정 2026-12-14, `ARCH-13` 개정: 버전별 변환 사슬을 지운다 — 현재 버전과 다르면 `saveVersionMismatch`, `WLD-98` 세이브 v13. 아래 변환 목록은 이력이고, 체인 이후 공통 정규화 · 디코딩 · 캐시 복원은 그대로다)** `migrateSave(raw)`: 객체가 아니거나 `schemaVersion`이 1 이상의 정수가 아니면 `Error('invalidSave')`, 현재보다 크면 `Error('unsupportedSchemaVersion')`, 작으면 버전별 변환을 차례로 적용한다. 각 변환은 `N → N+1` 한 단계이며 결과의 `schemaVersion`은 `N+1`(현재 버전 상수가 아님)이다. 변환을 마친 뒤 `world` 또는 `world.map`이 평범한 객체(배열·`null` 아님)가 아니면 `Error('invalidSave')`. 등록된 변환:
  - **v1 → v2** = ① `world.nav`·`world.map.roomIdByTile`·`world.map.rooms` 삭제. ② **`ruinClusterByTile` 백필:** `world.map.ruinClusterByTile`이 평범한 객체가 아니면(1주차 세이브에는 없음) `map.objects[i] === 'ruin'`인 타일을 **8방향(체비셰프 거리 1) 연결 성분**으로 묶고, 성분의 가장 작은 타일 인덱스 오름차순으로 id `0, 1, 2, …`를 붙여 성분의 모든 타일에 `ruinClusterByTile["<i>"] = id`를 기록한다(`MAP-08` 불변식 "키 = 폐허 타일 전체" 유지). 평범한 객체로 이미 있으면 그대로 둔다. 백필할 때 `map.width`·`map.height`가 1 이상의 정수가 아니거나 `map.objects`가 길이 `width × height`인 배열이 아니면 `Error('invalidSave')`.
  - **v2 → v3** = ① `world`·`world.map`(평범한 객체), `map.width`·`map.height`(1 이상 정수), `map.terrain`·`map.objects`·`map.structures.{building,floor,roof}`(길이 `width × height` 배열, `map.structures`는 평범한 객체)를 검사해 하나라도 어긋나면 `invalidSave`. ② `terrain`·`objects`를 RLE로, 구조물 3레이어를 희소 Record로 바꾼다(`WLD-81`). ③ **`seed` 백필(`WLD-84` 도우미):** `world.seed`가 없을 때만 원래 월드 시드를 **정확히 복원**한다 — v1·v2 시점에는 `combat` 스트림(`WLD-03` k = 1)을 한 번도 소비하지 않으므로(§7) `seed = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0`. 이때 `rng.combat.s`가 `[0, 2³²)` 정수가 아니면 `invalidSave`. 이미 있는 `seed`는 그대로 둔다.
  - **v3 → v4 · v4 → v5** = `WLD-85`, **v5 → v6** = `WLD-86` (W2-2), **v6 → v7** = `WLD-87` (W2-3), **v7 → v8** = `WLD-88` (설정 동기화), **v8 → v9** = `WLD-89` (W2-4), **v9 → v10** = `WLD-95` (PR-W3-0 협곡 맵).
  - **체인 이후 공통 정규화(`WLD-84`)** = `world.seed`가 `[0, 2³²)` 정수가 아니거나 `world.rng`가 평범한 객체가 아니면 `invalidSave`. `RNG_STREAM_IDS` 중 `world.rng`에 없는 스트림은 `createRngStreams(world.seed)`의 같은 스트림(처음 상태)으로 채운다.
  - `deserializeSave(raw, config)` = `migrateSave` 후 **디코딩**: `terrain`·`objects` = `decodeRle(레이어, width × height)` — 평범한 객체·`values`/`runs` 같은 길이 배열·모든 run 정수 `≥ 1`·run 합 = 칸 수가 아니면 `invalidSave`(인접 같은 값은 허용). 구조물 3레이어 = 길이 `width × height`의 `null` 배열에 희소 키를 채운 것 — `map.structures` 또는 레이어가 평범한 객체가 아니거나 키가 `[0, width × height)` 타일 인덱스의 10진 문자열이 아니면 `invalidSave`. 그다음 파생 캐시 재생성: `map = { ...디코딩 map, ...computeRooms(디코딩 map) }`(`gridDirty`는 저장값 유지), `nav = buildNav(map, config)`. 실패는 `migrateSave`·`decodeRle`와 같은 `Error`로 던진다.
  - 출처: `ARCH-13`, `해석(PR-B)`(config 주입 — `nav`·방 판정이 설정에 의존), PR #11 Antigravity 독립 검수(1주차 v1 세이브 `ruinClusterByTile` 백필 · 손상 맵 `invalidSave` · 변환 결과 버전 `N+1`), `해석(PR-B 검수 반영)`(8방향 성분 · 최소 타일 인덱스 순 id), 디렉터 지시(PR-D `🔴1 A`: `v1 → v2 → v3` 체인 유지 · 실세이브 회귀), `해석(PR-D)`(`combat` 스트림으로 시드 복원 · 디코딩 시점 검증 · 비정규 RLE 허용) · 상태: 구현 (`migrateSave`, `decodeRle`, `deserializeSave`)
- **`WLD-83` 왕복 결정론** — 임의 틱의 월드를 직렬화 → JSON 왕복 → 역직렬화한 뒤 같은 명령으로 진행하면 원본 진행과 상태·이벤트가 100% 같다. `WLD-70` 6단계 재생성으로 `stepWorld`가 만든 월드는 틱 경계에서 캐시가 항상 최신이므로, 캐시를 다시 만든 복원 월드는 원본과 **깊은 동등**(`toEqual`)이다 — 맵 변경 직후 틱에 저장해도 같다. 구 버전(v1·v2) 실세이브도 v3로 올린 뒤 다시 저장·불러오기해 같은 진행을 보장한다.
  - 출처: `ARCH-13`, 사용자 지시, 디렉터 지시(PR-D: 1주차 v1 + 1.5주차 v2 실세이브 왕복·마이그레이션·틱 진행 회귀) · 상태: 구현 (`serializeWorld`, `deserializeSave`)
- ~~**`WLD-85` 세이브 v5 · `v4 → v5` 마이그레이션 (W2-1)**~~ **[개편 R0로 삭제]** — `CURRENT_SCHEMA_VERSION = 5`. `serializeWorld` = `{ schemaVersion: 5, world }`(`WLD-81` 형식 + 맵 파생 캐시 `powerGrid` 제외 — 파생이라 저장하지 않고 로드 시 재계산 + `climate`(날씨·방 온도) 저장 + 마일스톤 기록장). **v4 → v5** (`WLD-84` `fillSaveDefaults`로만 채움, 입력 불변): `climate`가 없으면 기본값(빈 날씨·빈 방 온도), `eventLog`가 없으면 `[]`, 배열이 아니면 `invalidSave`, `EVENT_LOG_EXCLUDED_KINDS`에 든 종류는 걸러낸다. 체인 이후 `climate`·`climate.weather`·`climate.roomTemps`가 평범한 객체가 아니면 `invalidSave`. 전력 상태는 단계가 필요 없다(설비 슬롯에 살아 있음). **로드:** 전력망 재계산(`computePowerGrid`) + 방·이동 그래프 재계산. **예산:** 160×120 세이브 JSON **200KB 이하**(150KB에서 상향, 디렉터 W2-1 지시) — 실측(2026-12-03, `JSON.stringify` 바이트, ASCII): 새 160×120 맵 49,111 B · 작업 중 3인 49,171 B · 후반 기지(8인, 벽·문 597/바닥 1,264/지붕 1,861) 111,532 B · **W2-1 최악(후반 기지 + 슬롯 채운 설비 20 + 구역 3 + 전선 + 방 온도 + 기록장 200건) 153,397 B(예산 200,000 B의 76.7%)**. 실세이브 마이그레이션: v1(131,173 B) → v5 11,329 B, v2(477,822 B) → v5 46,609 B, v3(48,391 B) → v5 48,665 B, v4(67,868 B, 기록장 126건 전부 제외 종류) → v5 52,877 B.
  - 출처: 디렉터 W2-1 지시(Save v5·마일스톤 기록장·예산 200KB·실측 회귀), `해석(W2-1)`(기후 기본값·기록장 선별·사슬 후 평범 객체 검사) · 상태: 구현 (`serializeWorld`, `migrateSave`, `deserializeSave`)
- ~~**`WLD-86` 세이브 v6 · `v5 → v6` 마이그레이션 (W2-2)**~~ **[개편 R0로 삭제]** — `CURRENT_SCHEMA_VERSION = 6`. `serializeWorld` = `{ schemaVersion: 6, world }`(`WLD-85` 형식 + W2-2 필드: `needsById` · `foodPolicyById` · `rationOverride` · `cropsByTile` · `berryRegrowByTile` · `billsByBuildingId` · `nextBillSeq` · `stockpileHaul`, 건강 상태의 `malnutrition`·`exhaustion`, 작업의 공급원 `source`·운반 목적지 `destination`/`slotKey`, `food` 난수 스트림). **v5 → v6** (입력 불변, 모든 채움은 `fillSaveDefaults` — 이미 있는 값 유지): ① `world.colonistIds`가 배열이 아니거나 `healthById`·`jobById`가 평범한 객체가 아니면 `invalidSave` ② 월드 기본값 `needsById {}` · `foodPolicyById {}` · `rationOverride { mode: 'none' }` · `cropsByTile {}` · `berryRegrowByTile {}` · `billsByBuildingId {}` · `nextBillSeq 1` · `stockpileHaul { lastTick: null, lastTickByKind: {} }` ③ `colonistIds`의 각 정착민에 `needsById` 항목이 없으면 `createNeedsState()`(허기·수면·오락 100) ④ 모든 `healthById` 값에 `malnutrition 0`·`exhaustion 0` ⑤ `null`이 아닌 작업 중 `deliver`·`refuel`은 `source { kind: 'storage' }`, `haul`은 `destination { kind: 'storage' }`·`slotKey null`. **창고는 채우지 않는다**(구 세이브에 시작 보존식 15를 주지 않음). `food` 스트림은 체인 이후 `WLD-84` 규칙으로 `seed`에서 파생. **로드:** `WLD-85`와 같음(전력망·방·이동 그래프 재계산). **예산:** 160×120 세이브 JSON 200KB 유지 — W2-2 최악(W2-1 최악 + 식량 묶음·작물 81칸·조리 지시·욕구·정책) 테스트 `WLD-81/85/86 160x120 W2-2 base`로 고정. **실측(2단계 구현 후, ASCII = 바이트):** W2-2 최악 **159,978 B (200,000 B의 80.0%)** — W2-1 최악 153,397 B(76.7%) 대비 +6,581 B / late base 112,807 B(56.4%) / 진행 중 기지 49,911 B / 새 맵 49,741 B. **구 세이브 → v6 (`migrateSave` 결과 = 로드 후 재저장 크기, 모두 `schemaVersion 6`):** v1 131,173 → 11,940 B(56×56 유지) · v2 477,822 → 47,220 B · v3 48,391 → 49,276 B · v4 67,868 → 53,516 B · v5 66,719 → 67,330 B. 실세이브 회귀: W2-1 v5 실세이브(`fixtures/week2_1-v5-save.json`, 시드 20261204, 틱 6,903, 3인 작업 중) → v6 오라클과 동일 + 재저장·같은 진행.
  - 출처: 디렉터 W2-2 지시(Save v6·v5 실세이브 회귀), `해석(W2-2)`(구 세이브 식량 미지급·작업 공급원 기본값·채움 순서) · 상태: 구현 (`serializeWorld`, `migrateSave`, `deserializeSave`)
- ~~**`WLD-87` 세이브 v7 · `v6 → v7` 마이그레이션 (W2-3)**~~ **[개편 R0로 삭제]** — `CURRENT_SCHEMA_VERSION = 7`. `serializeWorld` = `{ schemaVersion: 7, world }`(`WLD-86` 형식 + W2-3 필드: `schedulePresetById` · `skillTalentsById` · `skillXpById` · `profileById` · `workedSkillsById`, 작업의 `SleepJob.emergency` · `EatJob.resumeSleepEmergency` — 의미는 [`ai.md`](ai.md) §3). **v6 → v7** (입력 불변, 모든 채움은 `fillSaveDefaults` — 이미 있는 값 유지): ① `world.colonistIds`가 배열이 아니거나 `skillsById`·`jobById`가 평범한 객체가 아니면 `invalidSave` ② 월드 기본값 `schedulePresetById {}` · `skillTalentsById {}` · `skillXpById {}` · `profileById {}` · `workedSkillsById {}` ③ `colonistIds`의 각 정착민에 항목이 없으면 `skillTalentsById` = `SKILL_IDS` 전부 `'none'`, `skillXpById` = 전부 `0`, `profileById` = `null`(생성 정보 없음), `workedSkillsById` = `[]` (`schedulePresetById`는 희소라 채우지 않음 = `standard`) ④ `null`이 아닌 작업 중 `sleep`은 `emergency false`, `eat`은 `resumeSleepEmergency false`. **스킬 레벨은 바꾸지 않는다**(구 생성 3~6 ≤ 일반 상한 6, 재능 `none`과 충돌 없음 — 상한 초과 레벨이 있는 손상 세이브도 그대로 두고 `AI-33`이 상한으로 취급). 새 난수 스트림 없음. **로드:** `WLD-85`와 같음. **예산:** 160×120 세이브 JSON 200KB 유지 — W2-3 최악(W2-2 최악 + 정착민 8명의 재능·XP(실수)·프로필·감쇠 목록·일과) 테스트로 고정, 추정 약 +5KB(약 165KB, 83%) — **2단계 실측 164,775 B(82.4%)**. **실세이브 회귀:** W2-2 v6 실세이브 `fixtures/week2_2-v6-save.json`(51,755 B, 시드 20261205, 틱 7,899 = 2일차 03:03, 160×120, 3인 생존: `c1` 식사 이동(바닥 야생 베리) · `c2` 채집 이동 · `c3` 바닥 수면(휴식 78), 정책 `c1` 특식·`c2` 절식, 침대 2·전기 화로 1·조리 지시 1(간단 식사 목표 6), 적치 6칸·재배 9칸(벼 9), 베리 재생 8칸, 창고 목재 325, 바닥 묶음 7) → v7 오라클(위 기본값)과 동일 + 재저장·같은 진행(같은 명령으로 원본 대비 결정론). 구 세이브(v1~v5) → v7 크기 표도 같은 테스트에서 다시 잰다.
  - 출처: 디렉터 W2-3 지시(Save v7 · W2-2 v6 실세이브 회귀 · 예산 200KB), `해석(W2-3)`(프로필 `null` · 희소 일과 · 스킬 레벨 불변 · 작업 깃발 기본값) · 상태: 구현 (`migrateV6ToV7`, #21)
- ~~**`WLD-88` 세이브 v8 · `v7 → v8` 마이그레이션 (설정 동기화, 2026-12-05)**~~ **[개편 R0로 삭제]** — `CURRENT_SCHEMA_VERSION = 8`. `serializeWorld` = `{ schemaVersion: 8, world }`(`WLD-87` 형식, 맵의 후반 고정 발전원 필드가 **`map.orbitalBeamNodeAnchors`**(2×2 궤도 송전 지점 좌상단 앵커 3개, [`map.md`](map.md) `MAP-10`)이고 `map.objects` RLE 값에 **`'orbitalBeamNode'`**가 쓰인다). **v7 → v8** (입력 불변): ① `world.map`이 평범한 객체가 아니거나, v7 맵의 **구 1×1 발전 거점 인덱스 배열**(구 키)이 배열이 아니거나, `map.objects`가 평범한 객체가 아니거나 그 `values`가 배열이 아니면 `invalidSave` ② 구 인덱스 배열을 **값·순서 그대로** `map.orbitalBeamNodeAnchors`로 옮기고 구 키를 지운다 ③ `map.objects` RLE의 `values`에서 **구 1×1 오브젝트 ID만** `'orbitalBeamNode'`로 치환한다(`runs` 불변 — v7에는 `'orbitalBeamNode'` 값이 없으므로 정규형 유지). **발자국을 2×2로 넓히지 않는다:** 구 세이브의 1×1 지점은 **저장된 그 타일만** 치환해 이웃 칸의 기존 건물·구조물·지물을 훼손하지 않으며, `MAP-16` 발자국 조회가 이 지점을 `1×1`로 보고한다(렌더도 1칸). 구 키 문자열·구 오브젝트 ID는 `save.ts`의 v7→v8 마이그레이션 상수가 SSOT다(문서·다른 코드에서 쓰지 않음). 지형·구조물·청사진·지정·난수 스트림은 바꾸지 않는다. **로드:** `WLD-85`와 같음. **예산:** 160×120 세이브 JSON 200KB 유지(필드 이름 길이 차이만, 수십 바이트 이내) — **2단계 실측:** W2-3 최악 기지(8인) 164,238 B(82.1%, 2×2 지점 발자국 위 바닥·지붕 생략으로 실내 방 수가 시드 맵에 따라 달라져 v7 실측 164,775 B 대비 소폭 감소). 구 세이브 → v8 크기(원본 → `JSON.stringify(migrateSave(raw))`): v1 `week1` 131,173 → 12,827 B(6.4%) · v2 `week1_5` 477,822 → 48,107 B(24.1%) · v3 `week1_5` 48,391 → 50,163 B(25.1%) · v4 `week2_0` 67,868 → 54,403 B(27.2%) · v5 `week2_1` 66,719 → 68,217 B(34.1%) · v6 `week2_2` 51,755 → 52,689 B(26.3%) · v7 `week2_3` 50,573 → 50,609 B(25.3%, 키 이름 차이 +36 B). **역사적 픽스처 `fixtures/week1-v1` ~ `week2_2-v6`은 수정하지 않는다**(각 체인이 v8까지 이 단계를 거친다).
  - **실세이브 회귀:** W2-3 v7 세이브 `fixtures/week2_3-v7-save.json`(50,573 B, `main` W2-3 머지 커밋 e6aa9ca의 코드로 헤드리스 생성, 시드 20261210, 틱 1,228, 160×120 — 근거리 지점 `(81, 76)`의 동쪽·남쪽 이웃에 벽 2칸·남동 대각에 바닥 1칸 완공(2×2로 넓히면 침범되는 칸), 해치 북동 벽 청사진 2·벌목 지정 4, `c1`·`c2` 건설·`c3` 벌목 작업 중, `c2` 일과 `nightShift`) → v8 오라클과 동일 + 이웃 벽·바닥 유지 + 지점 3개 모두 `1×1` 보고 + 재저장·같은 진행.
  - 출처: 상위 기획서 설정 변경(2026-12-05: 1×1 고정 발전원 → 2×2 궤도 송전 지점), 디렉터 지시(Save v7 → v8 · 저장된 타일만 치환 · 역사적 픽스처 유지 · 이후 `W2-4`는 Save v9), `해석(설정 동기화)`(구 키가 배열이 아니면 `invalidSave` · `runs` 불변 · W2-3 v7 픽스처를 현재 `main` 코드로 헤드리스 생성) · 상태: 구현 (`migrateV7ToV8`, 설정 동기화)
- ~~**`WLD-89` 세이브 v9 · `v8 → v9` 마이그레이션 (W2-4)**~~ **[개편 R0로 삭제]** — `CURRENT_SCHEMA_VERSION`: `8` → **`9`**. `serializeWorld` = `{ schemaVersion: 9, world }`(`WLD-88` 형식 + W2-4 필드). **파생 가능한 것은 저장하지 않는다(`WLD-80`):** 활성 무드 요인 목록·목표 무드·밴드·노드 상태·해금 설비 목록·조명/위생/온도 판정은 저장 금지.
  - **새 저장 필드:** ① `world.research = { completed: ResearchNodeId[](완료 순), progressById: Record<ResearchNodeId, number>(희소), activeId: ResearchNodeId | null }`([`research.md`](research.md) `RES-10`) ② `world.moodById[id] = { mood: number, criticalLatched: boolean, memoryUntilTick: Record<MoodMemoryId, number | null>(5키 전부) }`([`mood.md`](mood.md) `MOOD-01`·`02` — 기억은 식사·수면 지속 효과에 필요한 **종료 틱 5개만**) ③ `EatJob.table: { buildingId, tile } | null`·`EatJob.plannedUnits`·`EatJob.stage`에 `'toTable'` 추가(`WLD-113`) ④ 새 작업 `ResearchJob { kind: 'research', reservedKey, benchId, stage, sessionTicks }`(`WLD-114`).
  - **`v8 → v9`** (`migrateV8ToV9`, 입력 불변, 모든 채움은 `fillSaveDefaults` — 이미 있는 값 유지): ① `world.colonistIds`가 배열이 아니거나 `jobById`가 평범한 객체가 아니면 `invalidSave` ② 월드 기본값 `research { completed: [], progressById: {}, activeId: null }` · `moodById {}` ③ `colonistIds`의 각 정착민에 `moodById` 항목이 없으면 `createMoodState()`(무드 `50`, `criticalLatched: false`, 기억 5종 `null`) ④ `null`이 아닌 `eat` 작업에 `table: null`, `plannedUnits: 1`(구 흐름 = 공급원에서 단위마다 1개, 단계 `travel`/`eat` 그대로 유효). **연구 완료를 추정·소급하지 않는다** — 이미 지은 잠긴 종류 설비·청사진은 그대로 둔다(`RES-14`). 새 난수 스트림 없음. 체인 이후 `research`·`research.progressById`·`moodById`가 평범한 객체가 아니거나 `research.completed`가 배열이 아니면 `invalidSave`.
  - **연쇄:** v1~v7 세이브는 기존 단계(`WLD-82`·`85`~`88`)를 거쳐 v8이 된 뒤 이 단계로 v9가 된다(무손실 보정 — 각 단계 오라클에 `WLD-89` 기본값을 더한다). 역사적 픽스처(`fixtures/week1-v1` ~ `week2_3-v7`)는 수정하지 않는다.
  - **로드:** `WLD-85`와 같음(전력망·방·이동 그래프 재계산). 연구·무드는 재계산할 파생 캐시가 없다.
  - **예산:** 160×120 세이브 JSON **200KB 유지**(`WLD-81`). 추정 증가: 정착민 8명 × 무드 약 150 B + 연구 약 300 B ≈ +1.5 KB(W2-3 최악 164,238 B 기준 약 166 KB, 83%) — `1B`에서 W2-4 최악(W2-3 최악 + 12노드 중 6완료·5진행 + 8인 무드 기억 전부 활성 + 연구 작업 2·식탁 식사 1) 테스트로 고정. **2단계 실측 (2026-12-06, `JSON.stringify(serializeWorld(w)).length`, ASCII = 바이트):** W2-4 최악 **166,519 B (200,000 B의 83.3%)** — W2-3 최악(같은 픽스처 v9 직렬화) 165,585 B 대비 +934 B(추정 +1.5 KB 이내) / W2-2 최악 163,155 B / 후반 기지 116,033 B / 새 맵(시드 1) 50,264 B. **구 세이브 → v9 크기(원본 → `JSON.stringify(migrateSave(raw))`):** v1 `week1` 131,173 → 13,379 B · v2 `week1_5` 477,822 → 48,659 B · v3 `week1_5` 48,391 → 50,715 B · v4 `week2_0` 67,868 → 54,955 B · v5 `week2_1` 66,719 → 68,769 B · v6 `week2_2` 51,755 → 53,271 B · v7 `week2_3` 50,573 → 51,161 B · v8 `week2_4pre` 52,907 → 53,489 B(+582 B: 무드 3인·연구 표).
  - **실세이브 회귀 (`1B` 계획):** 현재 `main`(v8, 머지 커밋 `722e5f4`) 코드로 헤드리스 생성한 v8 세이브 `fixtures/week2_4pre-v8-save.json`(160×120, 3인: 한 명은 식사 이동 중(`eat` `travel`), 완공 식탁·전기 조리대(조리 지시 1)·연구대·전등, 완공 `electricStove` = 연구 없이 지은 잠긴 종류 설비)을 `src/sim/world/saveMigrationsRecent.test.ts`에 추가한다 — v9 오라클(위 기본값)과 동일 + 잠긴 종류 설비 유지 + 재저장·같은 진행(같은 명령으로 원본 대비 결정론). 구 세이브(v1~v7) → v9 크기 표도 같은 테스트에서 다시 잰다.
  - 출처: 디렉터 W2-4 확정(Save v9 · 저장 필드 · 기본값 · 200KB · v8 실세이브 회귀), `해석(W2-4 1A)`(필드 형태 · `plannedUnits` 기본 1 · 소급 없음 · 픽스처 구성) · 상태: 구현 (W2-4 2단계)
- ~~**`WLD-95` 세이브 v10 · `v9 → v10` 마이그레이션 (PR-W3-0 협곡 맵)**~~ **[개편 R0로 삭제]** — `CURRENT_SCHEMA_VERSION`: `9` → **`10`**. `serializeWorld` = `{ schemaVersion: 10, world }`(`WLD-89` 형식 + 맵 배치 메타). 협곡 맵의 칸(`bedrock`·사면·통로·돌출부)은 기존 `map.terrain`·`map.objects` RLE에 그대로 담긴다(RLE 값 `'bedrock'` 1종 추가). 생성 시점에만 쓰는 값(두께장·노이즈·사면 표식·플레이 가능 평지 `P`)은 저장하지 않는다(`WLD-80`).
  - **새 저장 필드 ([`map.md`](map.md) §3):** ① `map.layout: 'mountainEast' | 'legacy'` ② `map.canyon: CanyonMeta | null` — `CanyonMeta = { entry: 'east', x0, x1, y0, y1, mouthTile, entranceTiles }`(정수·정수 배열만, `MAP-19` F).
  - **`v9 → v10`** (`migrateV9ToV10`, 입력 불변): ① `world.map`이 평범한 객체가 아니면 `invalidSave` ② `fillSaveDefaults(world.map, { layout: 'legacy', canyon: null })`(`WLD-84` — 이미 있는 값 유지) — **이것만 한다.** 구 평지 맵의 `terrain`·`objects`·`structures`·`buildingsById`·청사진·지정·구역·`ruinParts`·`ruinClusterByTile`·`hatchIndex`·`orbitalBeamNodeAnchors`·크기(1주차 56×56·1.5주차 128×128 포함)·난수 스트림은 **한 칸도 바꾸지 않는다** — 협곡·`bedrock`·사면을 소급 생성하거나 덮어쓰지 않는다. 새 난수 스트림 없음.
  - **체인 이후 검사** (`WLD-82` 공통 정규화 뒤): `map.layout`이 `'mountainEast'`·`'legacy'`가 아니면 `invalidSave`. `layout = 'legacy'`이면 `canyon === null`, `'mountainEast'`이면 `canyon`이 평범한 객체여야 한다 — 아니면 `invalidSave`. `canyon`이 객체이면 `entry === 'east'`, `0 ≤ x0 ≤ x1 < width`·`0 ≤ y0 ≤ y1 < height` 정수, `mouthTile`은 `[0, width × height)` 정수, `entranceTiles`는 그 범위 정수의 배열 — 아니면 `invalidSave`.
  - **연쇄:** v1~v8 세이브는 기존 단계(`WLD-82`·`85`~`89`)로 v9가 된 뒤 이 단계로 v10이 된다(각 단계 오라클에 `layout: 'legacy'`·`canyon: null`만 더한다). 역사적 픽스처(`fixtures/week1-v1` ~ `week2_4pre-v8`)는 수정하지 않는다.
  - **로드:** `WLD-85`와 같음(전력망·방·이동 그래프 재계산). 맵 배치 메타는 재계산할 파생 캐시가 없다. **구 세이브(`legacy`)의 이후 진행은 PR-W3-0 전과 같다** — 맵 함수는 `layout`을 읽지 않는다(`MAP-01`, 회귀 테스트로 고정).
  - **예산:** 160×120 세이브 JSON **200KB 유지**(`WLD-81`). 협곡 맵은 행마다 외곽 띠·사면 경계와 사면 광맥 때문에 `objects`·`terrain` RLE run이 늘어 새 맵이 커진다 — 추정 **+10KB 안팎**(행당 run 약 4~6개 증가 × 120행 × 약 14 B) + 메타 약 0.3KB. `1B`에서 **PR-W3-0 최악** = W2-4 최악 구성(정착민 8명·완공 설비·구역·작물·기록장 200건 등)을 **협곡 맵 위에 다시 만든 것**과 새 협곡 맵(벤치 7시드)을 실측해 테스트로 고정한다. 200KB를 넘으면 세이브 형식을 임의로 바꾸지 않고 디렉터 결정을 받는다.
  - **실세이브 회귀 (`1B` 작성 — `createWorld(20261207)`, tick 9,377, 55,456 B: 해치 (77, 56) 동쪽 5×5 벽·문 고리와 안쪽 바닥·지붕·침대·전등, 창고 6칸·벼 9칸, 가장자리 근처 완공 벽 (3~5, 56)·(152~154, 53)과 바닥 (156~157, 57), c1·c3 `deliver`·c2 `sow`, 청사진 4·지정 8·바닥 묶음 6):** 현재 `main`(v9, 머지 커밋 `3e3fc97`) 코드로 헤드리스 생성한 v9 세이브 **`fixtures/week3pre-v9-save.json`**(160×120 평지 맵, 3인 작업 중, 완공 벽·바닥·지붕·설비·구역이 있는 진행 기지 + **맵 가장자리 근처(외곽 띠·협곡이 생겼다면 덮였을 칸)의 지물·완공 구조물** — 소급 생성이 없음을 검증)를 `saveMigrationsRecent.test.ts`에 추가한다 — v10 오라클(v9 원본 + `layout: 'legacy'`·`canyon: null`)과 동일 + `terrain`·`objects`·`structures`·`buildingsById`·`hatchIndex`·`orbitalBeamNodeAnchors` 무손실 + 재저장·같은 진행(같은 명령으로 원본 대비 결정론). 픽스처 크기 **200KB 이내**. 구 세이브(v1~v8) → v10 크기 표도 같은 테스트에서 다시 잰다.
  - 출처: `OQ-316`(Save v10 — 현행 v9 → v10 이관), 디렉터 2026-12-07 `/grill-me`(`MapState.layout: 'mountainEast' | 'legacy'` · `canyon: CanyonMeta | null` — 진입 방향·x/y 구간·초입·입구 타일 최소 평면 JSON · 구 세이브 v1~v9 지형·건물·오브젝트 무손실·덮어쓰기 금지 · 새 필드만 안전 기본값 · v9 → v10 실세이브 회귀 픽스처 · 200KB 이내), `해석(PR-W3-0 1A)`(체인 후 검사 범위 · 픽스처 이름·구성 · 예산 추정·초과 시 디렉터 결정) · 상태: 구현 (`migrateV9ToV10` · 체인 후 검증, PR-W3-0 2단계)
- ~~**`WLD-96` 세이브 v11 · `v10 → v11` 마이그레이션 (`PR-W3-2A` 전투 월드)**~~ **[개편 R0로 삭제]** — `SAVE_SCHEMA_VERSION`: `10` → **`11`**. `serializeWorld` = `{ schemaVersion: 11, world }`. 새 저장 필드 = `WLD-130`(`storyteller` · `battleFormation` · `shelter` · `shelterLinkedToMuster` · `combat`), 오브젝트 RLE 값 `'debris'`(`MAP-57`), 창고 `textile`. 파생 캐시 `combatNav`는 저장하지 않는다(`WLD-80`).
  - **`v10 → v11`** (`migrateV10ToV11`, 입력 불변): ① `world`가 평범한 객체가 아니면 `invalidSave` ② `fillSaveDefaults(world, { storyteller: createStorytellerState(), battleFormation: createBattleFormationState(), shelter: createShelterState(), shelterLinkedToMuster: false, combat: <기본 전투 상태> })` — 기본 전투 상태 = 습격·적·연막·피격 기록 없음, `nextEnemySeq 1`, 펄스 쿨타임 0, `ammoKind 'standard'`, `gate null`, `colonistById` = 저장된 `colonistIds`마다 기본 장비(`WLD-130`, PRD `m = 0`·연막 0) ③ `fillSaveDefaults(world.storage, { textile: 0 })` — **쉘터 비상 키트(직물·연막)는 소급 지급하지 않는다**(진행 중 기지의 경제 불변) ④ 비축 구역 중 기존 4분류(`material`·`rawFood`·`cookedMeal`·`preservedFood`)를 **모두** 허용하던 구역(= 옛 `'전체'` 프리셋)은 `allowedCategories` 끝에 새 분류 `'equipment'`를 덧붙인다(옛 `'전체'`가 계속 `'전체'`로 인식되도록 — 1B 해석, 나머지 구역은 그대로). 이 밖의 지도·정착민·작업·난수 스트림은 한 칸도 바꾸지 않는다. 새 난수 스트림 없음(`storyteller`·`combat`은 v2부터 있음). 첫 습격은 로드 뒤 `STY-10`대로 예약된다(3일차가 이미 지난 세이브는 다음 `storyteller` 버킷부터 1게임일 안 — `STY-10` 하한 규칙).
  - **체인 이후 검사:** `storyteller`·`combat`·`battleFormation`·`shelter` 필드의 형식(정수·배열·알려진 적 종류·탄종·펄스 키)이 맞지 않으면 `invalidSave`. 적 `tile`·`gate.tile`이 격자 밖이면 `invalidSave`. **(`PR-R`: v12부터 `gate`가 없으므로 `gate.tile` 검사를 지운다 — `WLD-97`.)**
  - **연쇄:** v1~v9는 기존 단계로 v10이 된 뒤 이 단계로 v11(각 단계 오라클에 v11 기본값만 더한다). 역사적 픽스처는 수정하지 않는다. **새 실세이브 회귀 픽스처** `fixtures/week3pre-v10-save.json`(현재 `main` v10 코드로 헤드리스 생성한 협곡 맵 진행 기지) → v11 오라클(원본 + 기본값) 동일 · 재저장 · 같은 진행.
  - **예산:** 세이브 **200KB 유지**(`WLD-81`). 전투 상태는 습격 중 최대 적 12명 × 건강 약 0.3KB + 연막·피격 기록 — 추정 +5KB 미만. 1B에서 v10 픽스처 → v11 크기와 습격 중 세이브 크기를 테스트로 고정한다.
  - 출처: 디렉터 `PR-W3-2A` 지시(v10 → v11 무손실 · 전투·스토리텔러·PRD·직물·연막 기본값 · v1~v10 체인 오라클 · v10 픽스처 · ≤ 200KB), `WLD-84`, `해석(PR-W3-2A 1A)`(키트 소급 없음 · 체인 후 검사 범위) · ✅ 구현 (`PR-W3-2A` 2단계)
- ~~**`WLD-97` 세이브 v12 · `v11 → v12` 마이그레이션 (`PR-R` 구조물 체력)**~~ **[개편 R0로 삭제]** — `SAVE_SCHEMA_VERSION`: `11` → **`12`**. `serializeWorld` = `{ schemaVersion: 12, world }`. 새 저장 필드 = `map.structureHp`(`MAP-70` — 손상된 것만 희소 기록, 평면 JSON `Record<string, number>`), 작업 종류 `repairStructure`(`WLD-151`). 지운 필드 = `combat.gate`(`WLD-133` 정문 폐지). 파생 캐시 `nav.regionGraph` · `combatNav`는 저장하지 않는다(`WLD-80`).
  - **`v11 → v12`** (`migrateV11ToV12`, 입력 불변): ① `world`가 평범한 객체가 아니면 `invalidSave` ② `fillSaveDefaults(world.map, { structureHp: {} })` — **옛 세이브의 구조물 · 설비는 모두 최대 체력으로 불러온다**(해석 f) ③ `combat.gate` 키를 지운다(값과 무관) ④ `map.dirtyFlags.room = true` — 로드 뒤 처음 시뮬레이션되는 틱의 2단계 재계산이 지붕 붕괴(`WLD-152`)를 1회 해서 **범위 밖 지붕을 정리**한다(작업 · 예약 정리를 일반 경로로 하기 위함 — 해석 e. 일시정지로 불러온 직후 첫 틱 전까지는 남아 보인다). 이 밖의 지도 · 정착민 · 작업 · 난수 스트림은 한 칸도 바꾸지 않는다. 새 난수 스트림 없음.
  - **체인 이후 검사:** `structureHp`가 평범한 객체가 아니거나(`PR-R 1B` 해석 — 형식 검사), 키가 정규 10진 정수 문자열(`String(n) === key` — `"01"` · `"1e3"` 거절, `"-1"`은 격자 밖)이 아니거나 격자 밖이거나 그 칸에 체력 지물의 키가 없으면(`MAP-70` — 설비는 기준 칸만), 또는 값이 유한수가 아니거나 `≤ 0`이면 `invalidSave`. 값이 `≥ maxHp`인 항목은 **버린다**(설정의 최대 체력이 줄어든 경우의 정규화 — 불변식 `0 < hp < maxHp` 유지).
    - **검사 위치 (Antigravity 선행 검수 메모 반영):** 형식 · 범위 · 키 존재 검사는 설정이 필요 없으므로 `migrateSave(raw)`의 체인 이후 검사에 둔다(키 존재 = `building` 레이어에 구조물이 있는 칸, 또는 `buildingsById`의 완공 설비 `anchorTile`). 최대 체력이 필요한 '`≥ maxHp` 버림'은 설정을 받는 `deserializeSave(raw, config)`에서 한다. 기존 `WLD-96`의 `gate.tile` 검사는 지운다.
  - **연쇄:** v1~v10은 기존 단계로 v11이 된 뒤 이 단계로 v12(각 단계 오라클에 v12 변경만 더한다). 역사적 픽스처는 수정하지 않는다. **새 실세이브 회귀 픽스처**(`1B`가 현재 `main` v11 코드로 헤드리스 생성 — 습격 프리셋 기지, 이름은 `1B`가 정함) → v12 오라클(원본 + `structureHp {}` − `gate` + `room` 깃발) 동일 · 재저장 · 같은 진행. 범위 밖 지붕 정리는 테스트에서 픽스처에 먼 지붕 칸을 덧붙인 변형으로 확인한다.
  - **적용 시점 (해석 f):** `PR-R`에서는 v11 세이브를 **그대로 받는다**(지도가 그대로라 버릴 이유가 없다). "개편 전 세이브는 불러오지 않음"(`OQ-336` 추가 결정 A)은 지도가 바뀌는 S4에서 그 이전 버전을 거부하는 규칙으로 켠다. **→ `PR-S` S2 개정(디렉터 2026-12-14): S4를 기다리지 않고 S2부터 옛 세이브를 변환하지 않는다(`WLD-98`). 이 `v11 → v12` 변환 함수와 테스트는 지운다(git 이력에 남음).**
  - **예산:** 세이브 **200KB 유지**(`WLD-81`). `structureHp`는 손상된 지물 1개당 약 12바이트 — 습격 직후 수십 개여도 +1KB 미만.
  - 출처: 디렉터 메시지 R(구조물 현재 체력 저장 · 형식은 1A · 저장 버전 12 · 이전 함수), `OQ-336` 추가 결정 A(옛 세이브 — 적용 시점은 1A 해석 f), `WLD-84`, `해석(PR-R 1A)`(e · f: 만체력 채움 · 정문 삭제 · 지붕 정리는 첫 틱 재계산 · 키 검사 · 만체력 이상 버림) · 상태: `1B`, 2단계
- ~~**`WLD-98` 세이브 v13 · 옛 세이브는 "새 버전 — 새 게임" (`PR-S` S2, `ARCH-13` 개정 2026-12-14)**~~ **[개편 R0로 삭제]** — `SAVE_SCHEMA_VERSION`: `12` → **`13`**. `serializeWorld` = `{ schemaVersion: 13, world }`.
  - **새 저장 필드:** `map.facingByTile`([`map.md`](map.md) `MAP-76` — 평면 JSON `Record<string, number>`), 청사진 `facing?`(성채 청사진만), `MovementState.edgeWait?`(`WLD-154` — `{ from, to, kind, readyAtTick }` 정수 · 문자열만). **지운 것:** 구조물 종류 `firingPlatform`(`MAP-56`). 파생 캐시 `nav.exitBlocked`는 저장하지 않는다(`WLD-80`).
  - **변환 없음 (디렉터 2026-12-14):** S2부터 1막 베타 전까지는 옛 세이브를 **변환하지 않는다**. `migrateSave(raw)`(이름 유지 — 이제 '검사'만 함): 객체가 아니거나 `schemaVersion`이 1 이상 정수가 아니면 `Error('invalidSave')`, **현재 버전과 다르면(작든 크든) `Error('saveVersionMismatch')`**. 같으면 체인 이후 검사(`WLD-84` 난수 스트림 정규화 · `WLD-95` 맵 배치 메타 · `WLD-96` 전투 상태 · `WLD-97` 구조물 체력 · 아래 성채 검사)를 그대로 한다. `v1 → v12` 변환 함수 11개와 그 테스트 · 그 테스트만 쓰는 역사적 픽스처는 **지운다**(git 이력에 남음 — 해석). `fillSaveDefaults`(`WLD-84`)는 베타 뒤 변환을 다시 열 때 쓰도록 도우미와 단위 테스트만 남긴다(해석).
  - **성채 검사 (체인 이후):** `map.facingByTile`이 평범한 객체가 아니면, 키가 정규 10진 정수 문자열이 아니거나 격자 밖이거나 그 칸 `building` 레이어 구조물이 성채(`fortification`)가 아니면, 값이 `0..15` 정수가 아니면 `invalidSave`. 성채 칸인데 항목이 없으면 `invalidSave`(`MAP-76` 불변식). 성문 칸 값이 한 비트가 아니면 `invalidSave`. 청사진 `facing`이 있으면 `0..15` 정수, `edgeWait`가 있으면 `from` · `to` 격자 안 정수 · `kind ∈ {climb, descend}` · `readyAtTick` 정수 — 아니면 `invalidSave`. (성채 여부 · 레이어는 설정이 필요하므로 이 검사는 `deserializeSave(raw, config)`에 둔다 — `WLD-97` 검사 위치와 같은 원칙.)
  - **알 수 없는 구조물 종류**(옛 `firingPlatform` 등)는 버전이 같으면 나올 수 없지만, 나오면 `invalidSave`(디코딩 검사).
  - **`PR-AC` 개정 (2026-12-15):** 지정 항목 `map.designations["<i>"]`에 선택 키 `autoClear`([`map.md`](map.md) `MAP-82`)를 그대로 저장한다. **스키마 버전은 `13` 그대로** — 키가 없는 기존 v13 세이브는 모든 지정이 사람이 내린 지정으로 읽힌다(하위 호환, 변환 없음). 불러오기 검사: 지정 항목에 `autoClear` 키가 있는데 값이 `true`가 아니면 `invalidSave`(청사진 `facing` 검사와 같은 자리 — `deserializeSave`). 그 밖의 지정 내용 검사는 지금과 같다(더하지 않는다 — 해석). 예산 영향: 자동 지정 1개당 약 17바이트.
  - **UI — "새 버전 — 새 게임" 안내:** 불러오기(슬롯 · 가져오기 텍스트 · 파일)가 `saveVersionMismatch`로 실패하면 오류 문구 대신 안내 창을 띄운다 — 제목 「새 버전 — 새 게임」, 본문 「저장한 게임이 예전 버전이라 열 수 없어요. 새 게임을 시작할게요.」, 버튼 `[새 게임 시작]`(새 무작위 맵 — 시작 화면 `[새 게임]`과 같은 경로) · `[취소]`(지금 화면 유지 — 진행 중인 게임을 실수로 잃지 않게, 해석). 세이브 오류 키 `SaveErrorKey`에 `'saveVersionMismatch'`를 더하고, 옛 키 `'unsupportedSchemaVersion'`은 지운다(더 새 버전도 같은 안내 — 해석).
  - **예산:** 세이브 **200KB 유지**(`WLD-81`). `facingByTile`은 성채 칸 1개당 약 10바이트 — 2칸 두께 고리 약 180칸이면 약 +1.8KB.
  - 출처: 디렉터 작업 메시지 Y(세이브: 옛 세이브 변환을 하지 않음 · 버전이 다르면 "새 버전 — 새 게임" 안내 후 새 게임 · 기존 마이그레이션 파일은 세션 판단), `ARCH-13` 개정(2026-12-14), `OQ-336` 추가 결정 A-7, `해석(PR-S 1A)`(함수 이름 유지 · 변환 함수 · 테스트 · 픽스처 삭제 · 도우미 유지 · 더 새 버전도 같은 안내 · 취소 버튼 · 성채 검사 위치) · 상태: `1A`
- ~~**`WLD-84` 구 세이브 기본값 채우기 표준 · 새 난수 스트림 파생**~~ **[개편 R0로 삭제]** — 구 세이브에 없는 필드는 마이그레이션마다 임의 코드로 채우지 않고 **표준 도우미** `fillSaveDefaults(value, defaults)`로 채운다: `value`의 얕은 복사본에서 `defaults`의 키 중 `value`에 없거나 값이 `undefined`인 키만 기본값을 넣는다(`null`·`0`·`false`·객체 등 기존 값 유지, 깊은 병합 없음, 입력 불변). **새 난수 스트림 규칙:** 앞으로 `RNG_STREAM_IDS`에 스트림이 추가되면, 그 스트림이 없는 구 세이브는 로드 시 저장된 `world.seed`에서 `createRngStreams(seed)[id]`(소비 전 처음 상태)로 결정론적으로 파생한다(`WLD-82` 체인 이후 공통 정규화). 이미 있는 스트림(소비된 `mapGen` 등)은 절대 다시 만들지 않는다.
  - 출처: 디렉터 지시(PR-D `🔴1 A`: 기본값 채우기 마이그레이션 도우미 표준화 · 새 스트림 `seed` 파생), `해석(PR-D)`(얕은 채우기 · `undefined` = 없음 취급 · 처음 상태로 파생) · 상태: 구현 (`fillSaveDefaults`, `migrateSave`)

### 4-9. 동시 조건 충돌·우선순위

| 동시에 성립하는 조건 | 결과 | 근거 |
|---|---|---|
| 두 정착민이 같은 대상을 원함 | `colonistIds` 앞 정착민이 예약, 뒤 정착민은 다음 후보 | `WLD-43` |
| 같은 틱에 피해 명령으로 쓰러짐 + 작업 진행 | 3·4단계에서 제외, 5단계에서 예약 해제 | ~~`WLD-61`~~ `WLD-170` |
| 같은 틱에 이동 도착 + 작업 | 도착 처리만, 작업 진척은 다음 틱 | `WLD-45` |
| 일시정지 + 디버그 스킵 | 정규 틱 생략, 스킵 틱 n회는 진행 | `WLD-14` |
| ~~사망과 행동불능 동시~~ | ~~사망(`colonistDied`)만~~ — 개편 R1로 삭제(사망 없음) | ~~`HLT-18`~~ |
| 먹고 싶고 자고 싶고 일도 있다 (W2-2 → **W2-3 개정**) | 선점 계층 `1-2` 치명 식사 > `1-3` 위급 수면 > `2-1` 경고 식사 > `2-2` 일반 식사 > `2-3` 일반 수면 > `2-4` 오락 휴식 > 3층 일. 강제 계층은 일을 즉시 `cancelJob`(지정 유지), 소프트 계층은 마무리 보호 단계를 기다린다 — 세부 충돌표 [`ai.md`](ai.md) §4-7 | `AI-20`~`25` (`WLD-110` 대체) |
| 같은 묶음을 운반·식사·조리가 동시에 원함 (W2-2) | 주장(`WLD-100`) 합이 개수를 넘지 않게, `colonistIds` 앞 정착민 먼저. 공급 주장이 걸린 묶음은 운반 후보가 아니고(`WLD-103`), 운반 예약(`item:<id>`)이 걸린 묶음은 공급원이 아니다(`WLD-100`) | `WLD-100`·`103` |
| 같은 적치 칸으로 운반 2건 (W2-2) | 칸 예약(`slot:<tile>`)이 있는 칸은 목적지가 아님 → 다음 칸 | `WLD-103`·`104` |
| 두 정착민이 같은 식탁에서 먹으려 함 (W2-4) | 둘 다 같은 식탁·칸으로 간다(예약 없음, 비독점) | `WLD-113` |
| 치명 식사(`1-2`)인데 25칸 안에 식탁 있음 (W2-4) | 식탁 무시, 공급원에서 즉시 섭취 | `WLD-113` |
| 같은 틱 연구원 2명 진척 중 앞 순번이 완료 (W2-4) | 앞 순번 적립으로 완료, 뒤 순번은 진척 없이 작업 취소 | `WLD-114`, `RES-24` |
| 잠긴 설비 배치 + 맵 거부 사유 동시 (W2-4) | `researchLocked`만 보고 | `WLD-115` |
| 같은 `needsMood` 버킷에 스킬 감쇠와 무드 갱신 (W2-4) | `AI-34` 감쇠 → 무드 갱신 순 | `WLD-116`, `MOOD-24` |
| 같은 틱 정착민·적 사격 (`PR-W3-2A`) | 정착민(`colonistIds` 순) → 적(id 순), 피해 즉시 적용 | `WLD-132`, `CMB-18` |
| 같은 틱 습격 종료 + 다음 습격 도착 틱 (`PR-W3-2A`) | 종료 처리 → 다음 간격 추첨 → 계획된 습격은 `STY-50` 미룸 규칙 | `WLD-131`·`136` |
| 징집 + 진행 중 작업·식사·수면 (`PR-W3-2A`) | 작업·예약 해제, 욕구 선점 제외 | `WLD-134` |
| ~~출혈사 임박 환자~~ 출혈 중인 다운 환자 + 빈 침대 있음 (`PR-W3-2A` · 개편 R1) | 이송 전에 현장 지혈 먼저 | `WLD-173` |
| 같은 틱 마지막 정착민 다운 (개편 R1) | 5단계 `colonistIncapacitated` 뒤 `colonyDefeated` 1건 | `WLD-170`·`171` |
| 피격 잠금 칸에 건설·수리 작업 (`PR-W3-2A`) | 후보 제외·진척 없음, 진행 중이었으면 `repairBlockedByCombat` | `WLD-138`, `CMB-44` |
| 습격 진행 중 + 식사·수면 이동 (`PR-GAIT`) | 뛰기(습격 진행이 먼저 — 쉬는 걸음 금지) | `WLD-142` ② 줄 1 |
| 습격 예고 중 + 허기 정상 식사 이동 (`PR-GAIT`) | 보통 걸음(예고 = 쉬는 걸음 금지 조건) | `WLD-142` ② 줄 3 |
| 습격 예고 중 + 일반 작업 이동 (`PR-GAIT`) | 보통 걸음(예고는 작업을 뛰게 하지 않는다) — 소집·징집·대피·지혈·이송만 뛰기 | `WLD-142` ② 줄 2·5 |
| 다친 정착민 + 이동 명령 (`PR-GAIT`) | 뛰기 그대로, 속도만 ~~통증·이동 능력~~ 중상 이동 페널티만큼 감소(개편 R1) | `WLD-174`, `WLD-142` |

### 4-20. 개편 R0 — 세이브 v1 새 출발 · 난수 4스트림 · 25틱 스케줄러 · 레거시 절단 연동 (2026-12-15)

> 근거 원문: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q12-1 · Q2-1 · Q3-1 · Q6-1 · Q9 · Q11-1, [`pocket_rim_v2_architecture_blueprint.md`](../pocket_rim_v2_architecture_blueprint.md) §3-4 · §4-3 `PR-R0` ②③④ · §2-2 기교 ①. 여기서는 규칙 ID와 요지만 적는다.
> **개편 R0로 삭제:** 세이브 버전 사슬 `WLD-84`~`89` · `WLD-95`~`98`(검사 중 v1에도 필요한 것은 `WLD-161`로 옮김) · 구역 명령 `WLD-54` · 해치 → 적치 하역 `WLD-105` · 파종·작물 수확 `WLD-108` · 식탁 식사 이동 `WLD-113` · 스킬 매시 감쇠 `AI-34` · 비상 근무·절전령·배급령(`ORD-10`~`26` · `ORD-50`~`52`, `world.rationOverride`) · 대피 안전 구역 수동 편집 `ORD-46` · 연구 어둠 판정 `RES-22` · 무드 요인 `ateWithoutTable`.

- **`WLD-160` 세이브 v1 형식** — `CURRENT_SCHEMA_VERSION = 1`, `SAVE_FORMAT = 'pocketRim_v2'`. `serializeWorld(world)` = `{ saveFormat: 'pocketRim_v2', schemaVersion: 1, world }`(`world`는 `WLD-81` 압축 형식 그대로 — 파생 캐시 제외, 지형·오브젝트 RLE, 구조물 희소). 방벽 `facingByTile`·청사진 `facing`·`edgeWait`·지정 `autoClear`(S2 · AC)는 그대로 담긴다.
  - 출처: Q12-1, 설계도 §3-4 · 함정 3("구 1주차 세이브도 `schemaVersion: 1`" → `saveFormat` 표지 필수).
- **`WLD-161` 불러오기 판정 · `LegacySaveReset`** — `readSaveEnvelope(raw)`: ① 평면 객체가 아니면 `invalidSave` ② `saveFormat !== 'pocketRim_v2'`이고 `schemaVersion`이 정수 `≥ 1`이면 옛 세이브 → **`{ kind: 'legacySaveReset' }` 반환**(예외 아님) ③ `saveFormat === 'pocketRim_v2'`이고 `schemaVersion === 1`이면 내용 검사 후 `{ kind: 'current', save }` ④ 그 밖(형식 표지는 맞는데 다른 버전 · 버전 없음)은 `invalidSave`. `deserializeSave`는 ②를 `Error('legacySaveReset')`로 알린다(세이브 계층이 `SaveError('legacySaveReset')`로 바꾼다 — `saveVersionMismatch` 키는 삭제). **내용 검사(옛 사슬 뒤 검사에서 옮김):** `seed` uint32 · `rng` 4스트림 전부(`WLD-163`, 빠지면 `invalidSave` — 기본값 채우기 없음) · `climate.weather`/`roomTemps` · `research` · `moodById` · 전투 월드 필드(옛 `WLD-96` 검사) · `structureHp`(옛 `WLD-97`) · 구조물·청사진 종류가 설정에 있음 · `facingByTile`·`edgeWait`·지정 `autoClear`(옛 `WLD-98`). 협곡·`layout` 검사는 버린다.
  - 출처: 설계도 ③ 불변식 1, `해석(개편 R0 1A)`(②의 판정식 · ④를 `invalidSave`로 — 새 버전 세이브가 아직 없음).
- **`WLD-162` 세이브 슬롯 키 · 옛 슬롯 초기화 · 환경설정 분리** — 슬롯 키 접두어 `pocketRim_v2_save:`(`…auto-<i>` · `…manual-<i>`). `SaveSlots.resetLegacySaves()`: `StoragePort.listKeys('save:')`의 키를 모두 지우고, 1개 이상 지웠으면 `{ kind: 'legacySaveReset' }`, 아니면 `null`. 다른 접두어 키는 건드리지 않는다. 앱은 시작 때 1번 부르고 신호가 오면 "새 버전 — 새 게임" 창(`UX-13` 저장 화면의 옛 세이브 안내 창, S2)을 연다. 환경설정은 `src/platform/` 뒤 `PrefsPort`(웹 구현 `WebPrefsAdapter` = `localStorage` 키 `pocketRim_prefs`, `{ version: 1, soundEnabled, hapticsEnabled, leftHanded, autoPause: { raid, criticalMorale } }`)에만 있고 세이브 초기화·삭제·가져오기와 무관하게 그대로다. 읽기 실패·깨진 값·버전 불일치는 기본값 `{ version: 1, soundEnabled: true, hapticsEnabled: true, leftHanded: false, autoPause: { raid: true, criticalMorale: true } }`으로 돌아가고 예외를 던지지 않는다(`해석(개편 R0 1A)` — 기본값과 깨진 필드 1개는 그 필드만 기본값).
  - 출처: Q12-1, 설계도 §3-4 · 불변식 2, `해석(개편 R0 1A)`(기존 `pref:audioMuted` 키는 읽지 않음 — 소리 끔 설정 1개만 초기화됨).
- **`WLD-163` 난수 스트림 4종** — `RNG_STREAM_IDS = ['mapGen', 'combat', 'storyteller', 'colonist']`(`k` = 인덱스, `WLD-03` 시드식 그대로). `wildlife`·`social`·`food`는 삭제. 조리 실패 굴림(`FOOD-36`, R3에서 삭제 예정)은 R3까지 `colonist` 스트림을 쓴다.
  - 출처: 설계도 §1-3("4종으로 정돈"), `해석(개편 R0 1A)`(`food` → `colonist` 임시 이관).
- **`WLD-164` 달력 연속 시각** — `hourOfDay(tick, calendar)`(`[0, 24)` 연속 시각, 옛 `TMP-10` 식)을 `src/sim/world/calendar.ts`가 소유하고 렌더 조명(`render/gl/lighting.ts`)은 여기서 가져온다. `sim/temp`의 사본은 R2에서 온도 도메인과 함께 지운다.
- **`WLD-165` 25틱 실시간 스케줄러 인터페이스** — `RealtimeBucketId = 'power' | 'thermal' | 'morale'`, `WorldConfig.realtime = { ticksPerStep [F 25], offsets: { power 0, thermal 5, morale 10 } [T] }`, `isRealtimeDue(tick, bucket, config)` = `tick % ticksPerStep === offsets[bucket]`. 설정 스펙: `ticksPerGameHour % ticksPerStep === 0`(375/25 = 15), 오프셋은 `[0, ticksPerStep)` 안의 서로 다른 정수. **R0는 인터페이스만** — 어느 도메인도 아직 부르지 않는다(R2 열·R4 사기·R5 전력이 연결).
  - 출처: 글로벌 대원칙 3, 설계도 기교 ①.
- **`WLD-166` 운반·공급 폴백 (구역 삭제 후)** — 공급원 = 해치 창고 + 모든 바닥 묶음(`WLD-100`에서 적치 구역 조건만 뺌). 운반(`haul`) 목적지는 **해치 1곳**: 예약 안 된·공급 주장 없는 바닥 묶음을 해치에 넣는다(적치 칸 우선순위 비교 · `slotKey` · 해치 → 적치 하역 · 적치 → 적치 쿨다운 · `stockpileHaul` 상태 삭제). R3의 1×1 자재 랙이 목적지를 다시 늘린다.
  - 출처: 설계도 ④ 힌트 1.
- **`WLD-167` 식량·명령 폴백** — 재배 구역이 없으므로 파종·작물 수확 작업은 만들지 않는다(`cropsByTile` 상태와 성장 계산은 R3 1×1 밭이 채울 때까지 빈 채로 남음). 식량 생산 작업은 야생 베리 채집(`forage`)만이다. 식사는 식탁 없이 바로 먹는다(`EatJob`의 `toTable` 단계·`table`·`plannedUnits` 필드 삭제). 생산자가 없어진 이벤트 `cropSown`·`cropHarvested`·`zoneTileRejected`도 이벤트 계약에서 지운다(`cropDied`는 유지). 명령 삭제: `createZone`·`addZoneTiles`·`removeZoneTiles`·`deleteZone`·`setZoneSettings`·`setRationOverride`·`addSafeZoneTiles`·`removeSafeZoneTiles`. 실효 식량 정책 = 개인 정책(`foodPolicyById`, 배급령 오버라이드 없음). 매시 `needsMood` ⑤단계에서 스킬 감쇠를 뺀다(무드 갱신은 그대로). 연구 속도에서 어둠 배율(`RES-22`)을 뺀다.
  - 출처: 설계도 ④ 힌트 1 · Q2-1 · Q3-1 · Q6-1 · Q10-3.
- **`WLD-168` 전투 테스트 프리셋 재배치** — `createRaidPresetWorld`(`WLD-140`)는 새 지도에서 그대로 동작한다: 오프셋은 해치 기준(해치 = 지도 가운데), 나무 방벽 고리 + 성문(S2) 유지, `sandbag` 항목 삭제, 실패 사유 `noCanyon` 삭제. 고리·건물 칸이 막히면 기존 `blocked` 실패 그대로.
  - **2단계 정정 (2026-12-15, 해석):** 성문 · 안쪽 바리케이드를 동쪽(옛 협곡 입구 방향)에서 **북쪽 띠**로, 사격 자리(포메이션 슬롯)를 북쪽 바깥 줄의 **성문 동쪽 4칸**(dx 3~6)으로 옮겼다. 출입 문은 동쪽 그대로 둬서 소집 경로가 성문을 건너지 않고 고리를 한 번만 오른다(설정값만 변경 — 빌더 규칙 불변). 개활지에서는 `WLD-169` 오름차순 + `k mod n` 때문에 습격이 늘 북쪽 가장자리 첫 통과 칸들에서 출발하는데, 동쪽을 보던 방어선은 북쪽에서 벽을 부수고 들어온 적을 보지 못해 교전 없이 정착민이 탈진으로 쓰러졌다(`viewport-audit` `raid-result` 실패로 발견). 회귀 테스트: 소집 후 하루 안에 정착민 사격 · 적 처치 · 습격 종료.
  - **개편 R7/R8 실측 메모 → 해소 (2026-12-18):** R7 4방위 스폰(`WLD-246/247`, 변 가운데부터)부터 습격이 성문 정면에서 한꺼번에 와서, 6명 웨이브(사격 2 · 돌격 2 · 지휘 1 · 지원 1)는 **도착 전에 소집하면(경보 단계의 자연스러운 조작) 4명을 전원 행동불능**으로 만들었다(R6의 도착 전 소집 퇴각도 "늘 북서쪽 모서리 출발" 버그 지형에서 나온 아슬아슬한 결과). 사격 자리 7안 · 스폰 분산 · 숲 제거 · 정착민 5명 · 사냥총 · 스펠+축전기 · EMP탄으로는 해결되지 않았다. **디렉터 장면 명세(5~6명 · 지휘병 1) 안에서 웨이브 구성을 5명(사격 1 · 돌격 3 · 지휘 1)으로 바꿔 해소** — 소집 시점 +0~+600틱 모두 퇴각, 소집 없으면 패배(헤드리스 실측). 회귀 테스트: 경보 시작에 소집해도 하루 안에 습격 종료 · 패배 없음(옛 구성에서 실패 확인). (원거리 교전에서 사격 계열이 많은 웨이브가 이기는 경향 자체는 전투 밸런스 — `OQ-336` 보류.)
- **`WLD-169` 습격 출발 칸 = 사방 외곽** — `listRaidSpawnTiles(map)` = 맵 가장자리(`x = 0 · W−1` 또는 `y = 0 · H−1`)의 통과 가능 타일 전부, 오름차순(협곡 입구 분기 삭제).
  - 출처: 설계도 ④ 힌트 3.

> **개편 R3 (2026-12-16):** `WLD-166`(해치 1곳 운반)·`WLD-167`(파종 없음)·`WLD-109`(Bill 조리)·`WLD-112`(식량 버킷)는 [`foodLogistics.md`](foodLogistics.md) `WLD-190`~`195` · `FOOD-51`·`56`이 대체한다.

### 4-21. 개편 R1 — 단일 HP · 행동불능 통일 · 전원 행동불능 패배 (`WLD-170`~`177`)

> SSOT 글로벌 대원칙 5 · Q3-3 · Q5, DAG `PR-R1` 불변식 ①~④. 건강 규칙 자체는 [`health.md`](health.md) `HLT-40`~`53`.

- **`WLD-170` 생명 상태 2종 · 출혈/회복 · 래치** — `LifeState = 'active' | 'incapacitated'`(정착민은 죽지 않는다 — 불변식 ①).
  - **4단계 끝(출혈·회복):** 모든 정착민마다 `advanceHealth(h = 1 / ticksPerGameHour, env = { faction: 'colonist', rest })`(`rest`는 `WLD-174`), 모든 적마다 `env = { faction: 'enemy', rest: 'none' }`. 출혈 0이고 회복할 것도 없으면(`hp = maxHp`이고 중상 없음) 같은 객체를 유지한다(`ARCH-03`).
  - **가능 여부(3·4단계):** `evaluateHealth(context = { faction: 'colonist', activity: 징집 ? 'combat' : 'other', hoursSinceCombatEnded: null, downed: lifeById === 'incapacitated' })`의 `incapacitated`가 거짓이면 행동 가능 — 같은 틱 안에서 `hp ≤ 0`이 된 정착민은 곧바로 표적·행동에서 빠진다.
  - **5단계:** 위 평가로 `lifeById`를 고친다. `active → incapacitated`이면 `colonistIncapacitated { colonistId, causes }`(원인 키 = `causes`에 `starvation`이 있으면 `food`, 아니면 `hypothermia`·`heatstroke`가 있으면 `temp`, 아니면 `injury`), `incapacitated → active`(기상)는 이벤트 없이 상태만 바꾼다. `active`가 아니면 `WLD-51` 해제.
  - **사격 스냅숏(`WLD-132 ④`):** 정착민 `injuryAccuracyPenalty = injuryEffect.accuracy`, `fireRatePenalty = injuryEffect.fireRate`(`CMB-13`·`18`), 적은 0.
  - **스토리텔러 인원(`WLD-136`):** 사망이 없으므로 `colonistIds.length`.
  - 출처: SSOT 대원칙 5, Q3-3, DAG 불변식 ①, `해석(R1)`(래치 = `lifeById` · 기상 무이벤트 · 원인 키 순서 · 징집 = `combat` 활동) · 상태: `1B` 계약
- **`WLD-171` 전원 행동불능 패배 `colonyDefeated`** — 5단계 `WLD-170` 직후, `colonistIds`가 비어 있지 않고 그 갱신 **전** 활동 정착민이 1명 이상이었는데 갱신 **후** 0명이면 `colonyDefeated { colonistCount }`(원인 키 `injury`, 마일스톤)을 1건 낸다. 코어는 `paused`를 바꾸지 않는다(앱이 멈춘다 — `WLD-176`). 파생 질의 `isColonyDefeated(world)` = 정착민이 1명 이상이고 `lifeById`가 전부 `incapacitated`. 적은 행동불능 정착민을 표적·접근 대상에서 뺀다(`CMB-38` `selectTarget`의 `incapacitated` 후보 제외 · `ableColonists`).
  - 출처: SSOT 대원칙 5 · Q3-3 "즉시 기지 함락", DAG 불변식 ④, `해석(R1)`(이벤트는 전이 순간 1회 · 화면 판정은 파생 질의 — 불러온 패배 세이브도 배너) · 상태: `1B`
- **`WLD-172` 디버그 피해** — `debugDamageColonist { colonistId, amount, damageKind: 'physical' | 'thermal' }` → `applyDamage(health, { amount, kind: damageKind, armor: computeArmorProfile(정착민 방어구).slotPhysical, injuryRoll }, traits = [], context(WLD-170), config.health)`. `injuryRoll` = `combat` 스트림 `nextFloat` 1회(명령이 거부되지 않으면 항상 1회). 거부: `unknownColonist`.
  - 출처: DAG `PR-R1` 힌트("part 인자 대신 피해량 + damageKind"), `GDD §6-4` · `해석(R1)`(방어구 반영 · 추첨값 스트림) · 상태: `1B`
- **`WLD-173` 의료 (지혈 · 이송) 개정** — `WLD-137`의 대상·순서를 단일 HP로 바꾼다. **지혈** 대상 = `bleedRatePerHour > 0`이고(행동불능이거나 비징집) 다른 정착민. 완료 = `tendWounds(health, 수행자 skills.medicine, config.health)`(`HLT-44`). **이송** 대상 = 침대 위가 아닌 행동불능 정착민(빈 침대 규칙 그대로). **순서(Stabilize Here, SSOT Q5-4 ①②④):** ① 출혈 중인 다운 환자의 현장 지혈 ② 이송(출혈 중인 다운 환자는 빠짐 — 먼저 ①) ③ 그 밖의 지혈. 간호 급식(③ `feed`)·의료 5계층은 `R4`.
  - 출처: SSOT Q5-4 "의료 우선순위", 운영 지시("tend는 지혈(출혈 0)로, rescue는 그대로") · 상태: `1B`
- **`WLD-174` 휴식 형태 · 속도 연결** — 건강 환경 `rest`: `bed` = 침대로 간 `sleep` 작업의 `sleep` 단계, 또는 침대 칸에 누운 행동불능 정착민 / `floor` = 바닥 `sleep` 단계, 또는 침대 밖 행동불능 정착민 / `awake` = 그 밖. **이동(`WLD-30`)** `v = getGaitTilesPerTick(gait) × (1 − injuryEffect.moveSpeed) × tileSpeed` → 영양실조 %·빗물 그대로. **작업(`WLD-46`)** `max(minWorkSpeed, table[레벨] × (1 + Σ%) × (1 − injuryEffect.workSpeed))`. 계약: `getMoveSpeed(injuryMovePenalty, tileSpeed, gait, config)`, `getWorkSpeed(skillLevel, injuryWorkPenalty, config)`, `getWorkSpeedWithModifiers(skillLevel, injuryWorkPenalty, percent, config)`. 포만 회복 배율(`NDS-30` `bloodRecoveryMultiplier`)은 더 읽지 않는다(포만은 `R4` 삭제).
  - 출처: SSOT Q5-2 효과 · Q5-4 회복 속도, `해석(R1)`(휴식 형태 매핑 · 기능 4종 자리 대체) · 상태: `1B`
- **`WLD-175` 세이브 건강 모양 검사** — `readSaveEnvelope`(`WLD-161`)의 내용 검사에 더한다: `healthById`·`lifeById`가 평면 객체이고, `healthById`의 모든 값과 `combat.enemies[*].health`가 `hp`·`bleedRatePerHour`·`malnutrition`·`exhaustion`·`hypothermia`·`heatstroke`·`climateExposure`·`medicineBonus` 유한 수 + `severeInjury ∈ SEVERE_INJURY_IDS ∪ {null}`을 가지며, `lifeById` 값이 `active`·`incapacitated`뿐이어야 한다. 아니면 `invalidSave`(예외로 막힘 — 크래시 없음). 개편 R0 세이브(5부위 `partHp`)는 이 검사로 버려진다. `schemaVersion 1` 유지(DAG §3).
  - 출처: 운영 지시("건강 모양 검사를 v1 불러오기 검사에 넣어 invalidSave로"), `WLD-161` · 상태: `1B`
- **`WLD-176` 전원 행동불능 패배 배너 (`UX-05`·`UX-06`, `WLD-119` 대체)** — 앱 세션: 프레임 이벤트에 `colonyDefeated`가 있으면 `emergencyTimeCommands(world)`(1× + 일시정지 — 옛 `WLD-119`와 같은 시간 명령)를 보낸다. 화면: `isColonyDefeated(world)`이면 중앙 모달 배너 "전원 행동불능 — 패배" + 버튼 **[새 게임]** · **[불러오기]**(닫기 버튼 없음 — 배너가 시뮬 조작을 막는다). 옛 사망 큐(`DeathAlert`·`deathBannerModel`·`dismissDeathAlert`)는 삭제.
  - 출처: SSOT 대원칙 5, 운영 지시("DeathBanner는 전원 행동불능 — 패배 배너로, 게임을 멈추고 [새 게임] · [불러오기]") · 상태: `1B`
- **`WLD-177` 15일 배치 판정 개정** — `Sim15dResult`: ~~`alive`·`deaths`·`zeroDeaths`~~ → `active`(마지막 `lifeById = active` 수) · `incapacitations`(`colonistIncapacitated` 순서대로 `tick`·`colonistId`·`causes`) · `zeroIncapacitations`. 식량 일수 분모·무드 평균·최소는 모든 정착민. `summarizeSim15d`: `passed` = 모두 `zeroIncapacitations` ∧ Save 예산, ~~`totalDeaths`~~ → `totalIncapacitations`. 헤드리스 코어는 패배 뒤에도 계속 돈다(회귀 테스트 이름 `… keeps running after a colony defeat`).
  - 출처: `WLD-120`·`122`, `해석(R1)`(사망 1건 = 실패 → 행동불능 1건 = 실패로 1:1 치환) · 상태: `1B`

### 4-22. 개편 R5 — 사물함 허브 · 배전반 레버 · 환복/반납 · `[이설]` · 첫 습격 게이트 연동 (`WLD-200`~`213`, 2026-12-18)

> 근거 원문: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q3-2 · Q6-2 · Q7-1 · Q7-2 · Q9-4 · Q10-2 · Q10-3, [`pocket_rim_v2_architecture_blueprint.md`](../pocket_rim_v2_architecture_blueprint.md) §2 기교 ⑥ · §3-2 · §4-3 `PR-R5`. 도메인 규칙: 맵 [`map.md`](map.md) `MAP-120`~`126` · 전력 [`power.md`](power.md) `PWR-70`~`74` · 명령 [`orders.md`](orders.md) `ORD-70`~`74` · 스토리텔러 [`storyteller.md`](storyteller.md) `STY-60`~`64`. 이 절은 `WLD-134`·`WLD-141`·`WLD-131`의 소집·환복 부분보다 우선한다. 틱 1초 = 10틱(1× 기준, 25틱 = 2.5초).
>
> **범위 밖:** 공성 병기 적 · "성문 없음" 경고 · `[엄폐]`/`[지혈]` · 최종 스펠(`R6`), 습격 4방향 스폰 · 중계기 · 레이더 2단 · 습격 주기 정렬(`R7`), 로스터 5색 링 · 사물함 외형 진화(`R8`). 구급킷을 소비하는 규칙(`해석(R5)` ⑦).

- **`WLD-200` Command 개정·신설**
  - 개정: `musterBattleFormation { evacuateNonCombatants, combatPowerSwitch }` — `skipGearSwap` **삭제**. 완공 `combatLocker`가 없으면 `commandRejected` 사유 **`noCombatLocker`**(상태 불변).
  - 개정: `setColonistDrafted { colonistId, drafted: true }` — 완공 사물함이 없으면 `noCombatLocker`.
  - 신설: `toggleCombatPower { on: boolean }`(배전반 직접 탭) — 완공 `powerPanel`이 없으면 `noPowerPanel`. 그 밖은 레버 요청(`WLD-202`, 출처 `manual`).
  - 신설: `placeRelocation { buildingId, x, y, rotation }` → `placeRelocationBlueprint`(`MAP-123`), 거부 사유 그대로 `commandRejected`.
  - 신설: `upgradeHub { buildingId }` → `placeHubUpgradeBlueprint`(`MAP-125`, `powerPanelCompleted` = 완공 `powerPanel` 1기 이상).
  - 신설: `setLockerCraft { buildingId, slot: 0 | 1, recipe: LockerRecipeId | null, count: number }`(`WLD-206`).
  - 원문: SSOT Q7-2 "단일 `[전투 소집]`", Q3-2 "평시 배전반 직접 탭으로도 수동 전환 가능", Q7-1 "`[이설]` 액션", Q9-4 허브.
- **`WLD-201` 저장 상태 추가** — 전부 평면 JSON:
  - `combat.combatPowerMode: boolean`(`PWR-70`), `combat.powerLever: { target: boolean, source: 'muster' | 'dismiss' | 'manual', operatorId: ColonistId | null } | null`.
  - `combat.gearedById: Record<ColonistId, boolean>` — 사물함에서 전투 장비를 입은 상태(생존 정착민마다 키, 새 월드 `false`).
  - 사물함 `BuildingInstance.state`: `tier`(1~3 정수), 제작 슬롯 `craft0Recipe`·`craft1Recipe`(`LockerRecipeId | null`), `craft0Count`·`craft1Count`(남은 개수, 정수 ≥ 0), `craft0WorkDone`·`craft1WorkDone`(≥ 0).
  - `Blueprint.relocateFromBuildingId?` · `Blueprint.upgradeBuildingId?`(`MAP-123`·`125`).
  - 스토리텔러 `lockerReadyTick` · `firstRaidWindow`(`STY-60`·`61`).
  - 정착민 작업에 새 종류 `operateLever` · `gearSwap` · `gearReturn` · `lockerCraft`(아래).
- **`WLD-202` 배전반 레버 (Q3-2 "물리 레버")** — 레버 요청 = `combat.powerLever = { target, source, operatorId: null }`. 요청 시 `target = combatPowerMode`면 요청을 지운다. 완공 `powerPanel`이 없으면 요청하지 않는다.
  - **요청 시점:** 소집 Command — 실효 `combatPowerSwitch`(= 명령의 값 ∨ 사물함 티어 ≥ 2)이고 `combatPowerMode = false`면 `target true`(`muster`). 개별 징집 — 사물함 티어 ≥ 2이고 `combatPowerMode = false`면 `target true`(`muster`). 소집 해제 — `combatPowerMode = true`이거나 대기 중 요청의 `target = true`면 `target false`(`dismiss`, 수동 선차단 여부 무관). 직접 탭 — `target = on`(`manual`).
  - **작업자 선정(3단계 AI, 매 틱, `operatorId = null`이거나 그 작업자가 무효일 때):** `muster` → ① 비전투원(`active` · 비징집 · 비요양) 중 배전반 접근 칸(`MAP-54`)까지 경로가 가장 짧은 1명 ② 없으면 징집자 중 가장 짧은 1명. `dismiss`·`manual` → 비징집 `active` 중 가장 짧은 1명, 없으면 `active` 전원 중. 동률 = `colonistIds` 순. 아무도 닿지 못하면 이번 틱은 비워 두고 다음 틱에 다시 고른다.
  - **작업:** 선정된 정착민은 진행 중 작업·예약을 해제하고 `operateLever` 작업으로 배전반 접근 칸에 **뛰어**(걸음 성격 `urgent` → `run ×1.3`, `WLD-142`) 간 뒤 `combatWorld.leverTicks [T 10]`(1초) 머문다. 끝나는 틱에 `combatPowerMode = target`, `powerLever = null`, `PWR-73` 즉시 재평가, 이벤트 `combatPowerSwitched { on }`. 징집자 작업자는 그 뒤 원래 소집 경로(사물함 → 배치 칸)를 잇는다.
  - 원문: SSOT Q3-2 "소집 시 비전투원 우선 → 없으면 최단 전투원 1명이 `run ×1.3`으로 배전반 레버를 작동", "자동 복구 ... 작업 예약".
  - **개편 R8 정정 (독립 검수에서 발견):** 레버 작업자(`operateLever`)는 의료 배정(`dispatchCare`)이 가져가지 않는다 — 의료는 다른 정착민에게 가거나(`selectCaregiver` 대체 규칙 그대로) 레버가 끝난 뒤 배정된다. 대피 중 구역 밖 배전반의 레버 교착은 [`OQ-337`](OPEN_QUESTIONS.md#oq-337) — 알려진 문제(구버전 수정 보류, 디렉터 2026-12-19). (전에는 의료 배정이 레버 작업자를 의사로 고르면 다음 틱 레버 단계가 같은 작업자를 다시 골라 작업이 매 틱 뒤집혀, 전투 전력 전환도 지혈도 끝나지 않았다.)
- **`WLD-203` 환복 루틴 (Q7-2 "배전반 → 사물함 출격 루틴")** — `needsGearSwap` 정착민은 `gearSwap` 작업(걸음 `urgent`)으로 가장 가까운(경로 길이) 사물함 접근 칸에 간다. 도착하면 **환복 가능**할 때까지 그 칸에서 기다린다.
  - **환복 가능** `canSwapAtLocker(world, lockerId)` = (`powerLever`가 `target true`로 대기 중이 아님) ∧ (티어 1 ∨ (`combatPowerMode` ∧ `isCombatLockerPowered` — `PWR-74`)).
  - 가능해진 틱부터 `combatWorld.gearSwapTicks [F 20]`(2초) 머문 뒤: 무기·방어구 = `combatOutfit`(없으면 `colonistLoadout`), `gearedById = true`, `needsGearSwap = false`, 배치 칸으로(배치 칸이 없는 개별 징집자는 그 자리). 판정이 모두에게 같으므로 기다리던 정착민은 **같은 틱에 일제히** 환복을 시작한다. 늦게 온 정착민은 도착 즉시 판정한다.
  - 접근 칸에 닿을 수 없으면 제자리에서 기다리고 매 틱 다시 찾는다(환복을 건너뛰지 않는다).
  - 원문: SSOT Q7-2 "먼저 도착한 수달은 사물함 앞에서 대기 후 전원 ON 순간 일제히 환복(`2초`) 출격" · DAG ②.
- **`WLD-204` 출격 불가 (불변식)** — 전투 위치로 가는 모든 징집자는 `gearedById = true`를 거친다. 사물함 미건설 = 소집·징집 거부(`WLD-200`). T2 이상인데 망이 `0⚡/0🔋`이면 `canSwapAtLocker = false` → 사물함 앞에서 대기(출격 불가).
  - 원문: SSOT Q7-2 "기지 완전 암전(`0⚡/0🔋`) 시 출격 불가" · DAG ③-3.
- **`WLD-205` 물리 반납 (Q7-2 `방식 A`)** — 소집 해제(전원) · 개별 해제(1명)로 징집이 풀린 `gearedById = true` 정착민마다:
  - **부상자 = 즉시 해제:** `lifeById = 'incapacitated'` ∨ 활동 정책 `convalesce` ∨ `bleedRatePerHour > 0` ∨ `severeInjury ≠ null`이면 그 틱에 무기·방어구 = `colonistLoadout`, `gearedById = false`(의무실 직행 시 자동 해제).
  - **건강한 정착민:** `gearReturn` 작업(걸음 `normal`)으로 가장 가까운 사물함 접근 칸 → `combatWorld.gearReturnTicks [F 15]`(1.5초) → `colonistLoadout`, `gearedById = false` → 평소 작업. **전력 불필요**(티어·`combatPowerMode` 무관). 닿을 수 없으면 즉시 해제 `[T]`.
  - 반납 중 다시 징집되면 반납을 취소한다(`gearedById`는 아직 `true`라 환복 없이 출격).
  - **개편 R8 정정 (35일 배치 시뮬에서 발견):** 진행 중인 식사(`eat`)·수면(`sleep`) 작업은 반납이 취소하지 않는다 — 그 작업이 끝난 뒤 반납한다(단 위의 부상자 즉시 해제는 그 틱에 그대로 한다 — 작업을 취소하지 않으므로, R8 독립 검수 B2). (전에는 3단계 반납이 식사를 취소하고 같은 틱 `AI-25` 욕구 층이 식사를 다시 시작해 작업이 매 틱 뒤집혔다. 평지에서는 티가 나지 않지만 방벽 오르내리기 대기(`WLD-154`)가 매 틱 새로 시작돼, 배고픈 채 방벽 위에서 소집 해제된 정착민이 내려오지 못하고 탈진으로 쓰러졌다.)
  - **개편 R8 정정 2 (후반 기지 실전투 측정 · 독립 검수에서 발견):** 반납이 취소하지 않는 작업에 **의료 작업**(`WLD-137`·`WLD-173`의 지혈 `tend` · 이송 `rescue`, R4 간호 급식 `feed`)과 **이동 작업**(`move` — `WLD-137` 대피 이동 · 플레이어 이동 명령, `AI-25` 2단계 "플레이어 이동 명령은 선점하지 않는다")을 더한다 — 그 작업이 끝난 뒤 반납한다(부상자 즉시 해제는 그대로). 셋 다 다른 계층이 같은 틱에 다시 거는 작업이다. (전에는 ① 방벽 위에서 소집 해제된 의사가 지혈을 받으면 반납이 취소하고 같은 틱 `dispatchCare`가 다시 의사로 골라 작업이 한 틱 안에서 뒤집혔다 — 내려가는 대기(`WLD-154`)가 매 틱 새로 시작돼 9시간 제자리에 서 있다가 탈진. ② 대피 중(`shelter.active`) 방벽 위에서 개별 해제된 정착민도 반납 ↔ `enforceEvacuation` 대피 이동이 같은 틱에 뒤집혀 방벽에서 내려오지 못했다. ③ 무장한 비징집 정착민에게 내린 이동 명령은 다음 틱 반납이 취소했다.) 대피 중 사물함이 안전 구역 밖이면 반납이 구역 안에서 매 틱 생성·취소되고 그 사이 구역 안의 다른 작업도 매 틱 취소돼 진척 0으로 무장한 채 남는다(식사·수면·의료는 정상 — 교착은 아님, 대피가 풀리면 반납) — 처리 방식은 [`OQ-337`](OPEN_QUESTIONS.md#oq-337) — 알려진 문제(구버전 수정 보류, 디렉터 2026-12-19).
  - 원문: SSOT Q7-2 "`[소집 해제]` 시 건강한 수달은 사물함에 들러 `1.5초` 장비 반납 ... 탈의는 전력 불필요, 부상·다운·요양자는 의무실 직행 시 자동 해제" · DAG ③-5.
- **`WLD-206` 사물함 제작 허브 (Q9-4 · Q6-2)** — 사물함 1기에 제작 슬롯 2개(`slot 0 | 1`). 레시피 표 `combatWorld.lockerCraft.recipes`(`ARCH-18`; 1B 개정 — 1A의 `buildConfig.lockerCraft`에서 옮김: 제작 허브는 월드 규칙이고 건설 설정에 넣으면 `map`이 월드 아이템 종류를 알게 된다): `parts`(부품 가공 — 강철 → 부품, 연구 `componentCrafting`) · `empAmmo`(탄약 — EMP 탄, 티어 0) · `firstAidKit`(구급킷 — 직물 → 구급킷, 연구 `medicineRefining`). 입력·출력 수량·작업량은 `[T]`(1B 설정).
  - **슬롯 지정:** `setLockerCraft`는 레시피가 연구 미해금이면 `researchLocked`. `recipe = null` 또는 `count = 0`이면 슬롯을 비운다. 다른 레시피로 바꾸거나 비울 때 `workDone > 0`이면 그 단위의 입력을 해치 저장고(`world.storage`)로 전부 돌려준다(증발 0).
  - **작업 후보(`crafting` 작업 유형):** 레시피 · `count > 0` · 예약 키 **`craftSlot:<lockerId>:<slot>`**이 비어 있음 · (`workDone > 0` ∨ 입력을 원격 차감할 수 있음 — `WLD-192`) · 일시정지 아님. **일시정지** = `battleFormation.active` ∨ `combatPowerMode`. 슬롯 둘은 서로 다른 정착민 2명이 동시에 맡을 수 있다(기존 예약 1:1 불변식 그대로).
  - **진행:** 사물함 접근 칸에서 단위 시작(`workDone = 0`인 첫 작업 틱)에 입력을 `WLD-192` 순서(해치 → 자재 랙)로 원격 차감한다. 매 틱 `workDone += 작업 속도`(`WLD-46` 제작 스킬). T2 이상은 `isCombatLockerPowered`일 때만 진행한다. `workDone ≥ workTicks`면 출력 지급(`parts`·`firstAidKit` → `world.storage`, `empAmmo` → `combat.ammoStock.emp`), `count − 1`, `workDone = 0`. 제작 XP는 R4 함수.
  - **진행도 보존:** 작업 취소(징집 · 선점 · 욕구 · 대피)는 슬롯의 `workDone`을 그대로 둔다. 다음 작업자가 이어서 한다. 선점은 R4 `preemptBench`(`progressRatio = workDone / workTicks`, `≥ 0.5` 보호)를 그대로 쓴다 — 입력은 이미 슬롯에 들어가 있으므로 발밑 드롭할 것이 없다.
  - 원문: SSOT Q9-4 "동시 제작 슬롯 최대 `2명`, `[전투 소집]` 시 제작 자동 일시정지(진행도 보존)", Q6-2 선점 · DAG 기교 ⑥ `craftSlot` · ④-2 "`workDone` 진행도는 사물함 `state`에 보존".
- **`WLD-207` T2 방어구 선행** — `setCombatOutfit`의 방어구 중 `combatWorld.armorLockerTier[armor]`(작업복 1 · 경량 방탄복·헬멧 2 `[T]`)가 `max(1, 사물함 티어)`보다 크면 **`lockerTierLocked`**(연구 해금 검사 `researchLocked` 뒤).
  - 원문: SSOT Q7-1 "T2 (… T2 방어구 선행)", "3티어 업그레이드 (방어구 업그레이드 선행 건물)".
- **`WLD-208` 첫 습격 게이트 연동** — `runStorytellerHour` 입력 `hasCompletedCombatLocker` = 완공 `combatLocker` 1기 이상(이설·업그레이드 청사진은 세지 않음). 조회 `getFirstRaidLockerWarning(world, config): boolean` = `STY-63`(일차 = `getGameTime(tick).day`). 화면: 이 값이 `true`면 기존 원인 칩 열에 경고 칩 1개(`WLD-213`).
  - 원문: SSOT Q10-2 · DAG ③-4 · ④-3.
- **`WLD-209` 소집 소요 추정 개정 `estimateMusterTicks(world, config, combatPowerSwitch)`** — `WLD-141`의 `skipGearSwap` 인자를 대체한다. 배치마다 **항상 환복**: `사물함 접근 칸까지 경로` → (실효 전환이고 `combatPowerMode = false`면) `max(그 도착, 레버 완료 추정)` → `+ gearSwapTicks` → `+ 배치 칸까지 경로`. 레버 완료 추정 = `WLD-202` 선정 규칙의 작업자가 배전반 접근 칸까지 뛰는 시간 + `leverTicks`. 사물함이 없으면 `null`. 나머지(뛰기 배율 · 오르내리기 대기 · 근사)는 `WLD-141` 그대로.
- **`WLD-210` 세이브 (`schemaVersion 1` 유지)** — `WLD-201` 새 필드가 모두 있어야 한다. 형태 검사(어긋나면 `invalidSave`, 이관 없음):
  - `combatPowerMode` 불리언 · `powerLever`(`null` 또는 `target` 불리언 · `source` 3값 · `operatorId` = 생존 정착민 id 또는 `null`) · `gearedById`(생존 정착민마다 불리언, 남는 키 없음).
  - 완공 `combatLocker`마다 `state.tier` ∈ {1, 2, 3} 정수 · 슬롯 6키(레시피 = 표의 id 또는 `null`, 개수 정수 ≥ 0, `workDone` 유한수 ≥ 0).
  - `relocateFromBuildingId` = 같은 종류 · `relocatableOnly` 완공 설비 id, `upgradeBuildingId` = 완공 `combatLocker` id. 한 설비를 가리키는 청사진은 최대 1개.
  - 스토리텔러 `lockerReadyTick`(정수 ≥ 0 또는 `null`) · `firstRaidWindow`(`null` 또는 `naturalTick ≤ deadlineTick` 정수 2개).
  - 새 작업 종류(`operateLever` · `gearSwap` · `gearReturn` · `lockerCraft`)의 필드 형태.
  - 왕복 보장(수용 테스트): ① 이설 진행 중(청사진 `workDone` · 옛 자리 설비 그대로) ② 제작 슬롯 `workDone`·개수 보존 ③ 전투 전환 상태(`combatPowerMode` · 대기 중 `powerLever` · `gearedById`).
- **`WLD-211` 새 월드 · 프리셋** — `createWorld`: `combatPowerMode false` · `powerLever null` · `gearedById` 전원 `false` · 스토리텔러 새 필드 `null`. 습격 프리셋(`WLD-168`)은 완공 T1 사물함을 둔다(없으면 소집이 거부된다).
- **`WLD-212` 틱 파이프라인 위치** — 1단계: 새 Command, 레버 요청 기록. 3단계(AI): 레버 작업자 선정 → 환복 대기 판정 → 반납 · 제작 후보. 4단계: `operateLever` 완료(→ 즉시 재평가) · 환복/반납 머무름 · 제작 진행 · 이설/업그레이드 완공(`MAP-124`·`125`, Dirty는 6단계 반영). 5단계 끝: 스토리텔러(`STY-60`~`62`).
- **`WLD-213` 최소 UI (그래픽 개편 전 '플레이 가능한 틀')** — 기존 패널 부품 · 글자 · 단색만 쓰고 새 그림 · 연출은 만들지 않는다. 대상: `UX-08` `[전투 준비 시트]`(긴급 소집 버튼 삭제 · 단일 `[전투 소집]` + ETA · `☑ 전투 전력 전환`(`ORD-72`) · `☑ 비전투원 대피`), 사물함 정보 패널(티어 · `[업그레이드]`와 거부 사유 · 제작 슬롯 2개 · `[이설]`), 배전반 정보 패널(`[전투 전력 전환]` 토글 · `[이설]`), 철거 도구의 `relocateOnly` 거부 안내, 첫 습격 경고 칩(`WLD-208`). 정확한 문구 · `data-*` 속성은 인계 지시서(1B)에 적는다.

**R5 불변식·힌트 ↔ 규칙 (수용 테스트 기준)**

| DAG §4-3 PR-R5 | 규칙 |
|---|---|
| ③-1 허브 개체 수 `1 → 0` 없음 | `MAP-121` · `122` · `124` · `126` |
| ③-2 이설 완공 원자 이전 · 취소 무손실 | `MAP-124` · `125`(티어) · `WLD-206`(제작 큐) · `WLD-201`(전환 상태는 월드 소유) |
| ③-3 환복 절대 전제 · `skipGearSwap` 0건 · 미건설/암전 출격 불가 | `ORD-70` · `71` · `WLD-200` · `203` · `204` |
| ③-4 첫 습격 게이트 | `STY-60`~`62` · `WLD-208` |
| ③-5 물리 반납 1.5초 무전력 · 부상자 자동 해제 · 배전반 자동 복구 | `ORD-73` · `WLD-202` · `205` |
| ④-1 T2 = 배전반 완공 · `parts` 없음 | `MAP-125` |
| ④-2 소집 시 제작 취소 · `workDone` 보존 | `WLD-206` |
| ④-3 `hasCompletedCombatLocker` 평면 불리언 | `STY-60` · `64` · `WLD-208` |

**해석(R5) — 월드:**
① 1× 기준 1초 = 10틱 → 환복 2초 = 20틱(기존 `gearSwapTicks` 값 그대로), 반납 1.5초 = 15틱. 레버 조작 1초(10틱)는 원문에 없는 값.
② 환복 대기는 "레버 대기 중 ∨ (T2 이상이고 전력 없음)"일 때만이다. 레버 없는 T1 소집은 도착 즉시 각자 환복한다 — 원문 "전원 ON 순간 일제히"를 "레버가 올라가는 순간 기다리던 전원이 같은 틱에 시작"으로 읽었다.
③ T2 이상에서는 개별 징집도 레버를 요청한다(전환 없이는 T2 사물함이 0순위 전력을 받지 못해 영원히 대기하므로).
④ 레버 작업자가 아무도 닿지 못하면 요청은 남고 환복 대기도 이어진다(소프트락 위험 — 플레이어는 소집 해제로 풀 수 있다). 알려진 위험으로 PR 본문에 적는다.
⑤ 부상자 판정 = 행동불능 ∨ 요양 ∨ 출혈 ∨ 중상. 닿을 수 없는 반납은 즉시 해제.
⑥ 제작 입력은 단위 시작 때 원격 차감해 슬롯에 귀속시킨다 — 취소·선점 때 드롭할 재료가 없고, 레시피를 바꾸거나 비울 때만 해치로 환급한다. 출력은 해치 저장고(EMP 탄은 공용 탄약고)로 원격 입고한다.
⑦ 구급킷은 아이템(`equipment`)과 레시피만 만든다. 이를 소비하는 규칙은 SSOT에 없어 R6 이후로 남긴다(결정 필요 목록).
⑧ "탄약" 레시피 = EMP 탄이다(표준탄은 무한 — `CMB-27`). 원문 "기본 탄약 티어 0"에 따라 연구 없이 만든다.
⑨ 방어구 티어 선행은 복장 지정 시점에 거부한다(티어는 내려가지 않으므로 지정 뒤 무효가 되는 경우가 없다).

**해석(R5 1B) — 월드 계약 · 테스트에서 정한 것:**
⑩ **머무름 틱 세기:** `operateLever`·`gearReturn`의 `work` 단계, `gearSwap`의 `swap` 단계는 그 단계에 들어간 스텝을 `workDone = 1`로 세고, `workDone`이 `leverTicks`·`gearReturnTicks`·`gearSwapTicks`에 닿는 스텝에 끝난다(단계 첫 스텝 ~ 완료 스텝 = 정확히 N스텝).
⑪ **개별 징집 환복(`ORD-74`):** `setColonistDrafted(true)` Command가 `gearedById = false`인 정착민에게 그 스텝에 `gearSwap` 작업을 건다. Command 없이 상태에 징집만 적힌 정착민은 사물함에 보내지 않는다(기존 직접 상태 테스트 보호).
⑫ **배전반이 없으면 레버도 없다:** 요청 · 소집 추정(`WLD-209`) 모두 레버 항을 넣지 않는다. 소집 자체는 그대로 진행한다.
⑬ **레버 작업자 "가장 짧은 경로"** = 배전반 접근 칸까지 `findPathToAny` 경로의 칸 수(이미 접근 칸 위면 0), 동률은 `colonistIds` 순.
⑭ **`setLockerCraft` 거부 순서:** `unknownBuilding` → `notApplicable`(사물함 종류 아님) → `invalidSlot`(0 · 1 정수가 아님) → `invalidRecipe`(표에 없는 id) → `invalidCount`(정수 아님 · 음수 · `maxCount [T 99]` 초과) → `researchLocked`. 슬롯을 비우는 지정(`recipe = null` ∨ `count = 0`)은 연구 검사를 하지 않는다. 같은 레시피로 개수만 바꾸면 `workDone`을 그대로 둔다(환급 없음).
⑮ **`WLD-207`은 Command 검사뿐이다:** 이미 저장된 복장(습격 프리셋의 경량 방탄복 · 헬멧 포함)은 사물함 티어로 다시 검사하지 않는다 — 프리셋은 배전반이 없어 T2로 둘 수 없다.
⑯ **세이브 형태 검사 세부:** `powerLever.operatorId`는 `colonistIds`에 있는 id, `gearedById` 키 집합 = `colonistIds`(빠지거나 남는 키 = `invalidSave`), 작업 `lockerCraft.slot` ∈ {0, 1}, 새 작업 `stage`는 계약의 값만. 형태 검사는 설정이 필요한 `deserializeSave(raw, config)`에서 한다(레시피 id · 허브 종류를 설정에서 읽음).
⑰ **첫 습격 경고 칩:** 이벤트 기록에서 오는 원인 칩이 아니라 상태 칩이다 — 칩 열 맨 앞, 노란색, 스와이프로 숨기지 않는다(사물함 완공 · 첫 습격 개시로 사라짐). 계약 `LockerWarningUiApi.firstRaidWarningChip`(`src/ui/alerts.ts`).
⑱ **화면 모델 계약:** 정보 패널 허브 블록 `BuildingSheetModel.hub: HubSheetModel | null` · 동사 `hubSheetCommands(world, model, action, config)` · `[이설]` 배치 미리보기 `facilityPreview(…, relocateFrom)`(`src/ui/powerTemp.ts`), 전투 준비 시트 `MusterSheetModel { canMuster, powerSwitch, seconds { powerOff, powerOn } }`(`src/ui/combatHud.ts`). 문구 · `data-*` 속성은 인계 지시서 `docs/handoff/R5-stage2.md`.

## 5. 수식

```
v(tick)       = baseTilesPerTick × gaitMultiplier[getGaitMode] × (1 − painPenalty.moveSpeed) × moving × tileSpeed(path[0])   (타일/틱, PR-GAIT)
                × (1 + moveSpeedPct / 100) × (비 + 지붕 없음이면 outdoorMoveMultiplier)
v_enemy(tick) = baseTilesPerTick × gaitMultiplier.run × tileSpeed(next)       (적 이동 상태 approach·assault·retreat, CMB-37)
musterPath    = Σ 1 / (baseTilesPerTick × gaitMultiplier.run × tileSpeed(t))   (WLD-141, 들어가는 칸 t마다)
workSpeed     = max(minWorkSpeed, skillSpeedByLevel[level] × (1 + Σpct) × manipulation × consciousness)
skillSpeed(L) = 0.20 + 0.16 × L                     (L = 0..12 — W2-3 13칸, config 표로 저장)
bleedHours    = 1 / ticksPerGameHour                (게임시간/틱)
deliverAmount = min(cost[r] − delivered[r], carryCapacity, storage[r] − claimed[r])
streamSeed(k) = (worldSeed ^ imul(k + 1, 0x9E3779B9)) >>> 0
seed (v2 → v3 복원) = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0       (combat = k 1, v1·v2에서 미소비)
t (달력)       = tick + startHour × ticksPerGameHour,   D = hoursPerGameDay × ticksPerGameHour
day / hour / minute = ⌊t / D⌋ + 1 / ⌊(t mod D) / ticksPerGameHour⌋ / ⌊((t mod D) mod ticksPerGameHour) × 60 / ticksPerGameHour⌋
```

## 6. 수치표 (F · T · R)

| 항목 | 표기 | 값 | 단위 | config 경로 | 비고 |
|---|---|---|---|---|---|
| 1게임시간 | `[F]` | 375 | 틱 | `worldConfig.ticksPerGameHour` | `ARCH-04` |
| 1게임일 | `[F]` | 24 | 게임시간 | `worldConfig.hoursPerGameDay` | `WLD-16`, 디렉터 확정(PR-D, `hostConfig`에서 이동) |
| 1일차 시작 시각 | 디렉터 확정 `[T 6]` | 6 | 시(0~23) | `worldConfig.startHour` | `WLD-16`(06:00 아침 시작) |
| 1× 실시간초 | `[F]` | 10 | 틱 | `worldConfig.ticksPerRealSecond1x` | `ARCH-04` |
| 배속 | `[F]` | 1, 3, 6, 12 | 배 | `worldConfig.speedOptions` | `GDD §6-3`, 2026-12-01 개정(`10× → 12×`) |
| 시작 정착민 | `[F]` | 3 | 명 | `worldConfig.colonistCount` | 사용자 지시 |
| 시작 창고 (목재/석재/강철/부품) | `[T 20 / 20 / 20 / 4]` | | 개 | `worldConfig.startingStorage` | 해석 |
| 기본 이동 속도 | `[T 2.5]` | 0.25 | 타일/틱 | `movementConfig.baseTilesPerTick` | `OQ-109` |
| 걸음 배율 — 쉬는 걸음 | `[T 0.8]` | 0.8 | 배 | `movementConfig.gaitMultiplier.stroll` | `WLD-30`·`142`, `OQ-335` 결정 1 |
| 걸음 배율 — 보통 걸음 | `[F 1.0]` | 1.0 | 배 | `movementConfig.gaitMultiplier.walk` | `OQ-335` 결정 1(현행 속도 유지) |
| 걸음 배율 — 뛰기 (정착민·적 공통) | `[T 1.3]` 임시 | 1.3 | 배 | `movementConfig.gaitMultiplier.run` | `OQ-335` 결정 1·2 — `1.25`와 최종 선택은 W2 실기·벤치 뒤 |
| 작업 속도 표 | `[T]` | 0.20 + 0.16 × L (13칸, `L = 0..12`) | 배 | `workConfig.skillSpeedByLevel` | `OQ-105`, W2-3 13칸 연장(`AI-30`) |
| 작업 속도 하한 | `[T 0.1]` | 0.1 | 배 | `workConfig.minWorkSpeed` | `OQ-105` |
| 운반 용량 | `[T 75]` | 75 | 개 | `workConfig.carryCapacity` | 해석 |
| 기본 우선순위 | `[T 3]` | 3 | 1~4 | `workConfig.defaultPriority` | 해석 |
| 우선순위 범위 | `[F]` | `0..4` (0 = 끔 `—`, 1 = 최우선, 정수) | — | `workConfig.priorityRange` | `AI-10`(거부 `invalidPriority`)·`AI-41`(셀 순환 `1→2→3→4→0`), `GDD §2-5`, W2-3 |
| ~~시작 스킬 레벨~~ | ~~`[T 3~6]`~~ | — | — | ~~`workConfig.startingSkillLevel`~~ (W2-3 제거) | W2-3 생성 교체 → [`ai.md`](ai.md) §6 `ai.generation.*` |
| 작업 열 순서 | `[F]` | 11종 | — | `workConfig.workTypeOrder` | `GDD §2-5` |
| 세이브 크기 예산 | 디렉터 확정(W2-1 상향) | 200 | KB (JSON) | — (테스트 상수) | `WLD-85`·`86`·`87`, 200,000 B 중 W2-2 최악 159,978 B(80.0%) (W2-1 최악 153,397 B, 76.7%) / W2-3 최악 164,775 B(82.4%) / W2-4 최악 166,519 B(83.3%) |
| 매시 버킷 오프셋 (전력 / 온도 / 식량 / 욕구·무드 / 스토리텔러) | 디렉터 W2-0 `[T]` | 0 / 75 / 150 / 225 / 300 | 틱 (375틱 안) | `worldConfig.hourlyOffsets` | `WLD-17` |
| 기록장 최대 건수 / 보존 시간 | 디렉터 W2-0 `[T]` | 200 / 24 | 건 / 게임시간 (= 9,000틱) | `worldConfig.eventLog.maxEntries/maxAgeHours` | `WLD-19` |
| 묶음 상한 (원자재 / 식재료 / 조리식 / 보존식) | `[F]` `OQ-126` 확정 | 75 / 75 / 10 / 20 | 개 | `itemConfig.items.<id>.maxStack` | `WLD-91` (W2-2) |
| 보존 수명 그룹 (조리식 / 벼·고구마·베리 / 보존식·원자재) | GDD 확정 | short(3일) / long(20일) / none | — | `itemConfig.items.<id>.spoilageGroup` | `WLD-91`, GDD 조각 ④ (시간은 `FOOD-40`) |
| 시작 보존식 (W2-2) | `[F]` | 15 | 개 | `worldConfig.startingStorage.preservedMeal` | `WLD-90`, 디렉터 W2-2 |
| 적치 우선순위 순위 (낮음 / 보통 / 높음) | `[F]` | 1 / 2 / 3 (0 = 보관 아님) | — | `worldConfig.storage.priorityRank` | `WLD-102`, `OQ-126` |
| 해치 우선순위 / 가상 슬롯 | `[F]` | 낮음(1) / 8 | — / 칸 | `worldConfig.storage.hatchPriority`·`hatchVirtualSlots` | `WLD-102`, `OQ-126` |
| 적치→적치 운반 쿨다운 (전체 / 같은 품목) | `[F]` | 15 / 60 | 틱 | `worldConfig.storage.stockpileHaul*CooldownTicks` | `WLD-105`, `OQ-126` 보완 ② |
| 작업 → 욕구 활동 (채집·벌목·채광 등) | `해석(W2-2)` | `forage`·`chop`·`mine` … | — | `workConfig.designationWork.<kind>.activity` | `WLD-101`, `NDS-04` |
| 재배·조리 작업 종류 / 스킬 | `[F]` | 재배 / plants · 조리 / cooking | — | `workConfig.growing`·`cooking` | `WLD-108`·`109`, `GDD §2-5` |
| 연구 작업 종류 / 스킬 (W2-4) | `[F]` | 연구 / research | — | `workConfig.research` | `WLD-114`, [`research.md`](research.md) `RES-31` |
| 식탁 종류 / 탐색 거리 (W2-4) | `[F]` | `['table']` / 맨해튼 25 | — / 타일 | `mood.table.kinds` · `maxManhattan` | `WLD-113`, 디렉터 W2-4 |
| 연구 세션 길이 (W2-4) | `[T 2 (1~4)]` | 2 (= 750틱) | 게임시간 | `research.job.sessionHours` | `WLD-114`, Claude 제안 |
| (`PR-R`) 구조물 수리 속도 배율 | `[T 2]` | 2 (= 건설 작업량의 절반으로 0 → 만체력) | 배 | `buildConfig.structureRepair.speedRatio` | `WLD-151`, Claude 제안 |
| (`PR-R`) 지붕 지지 거리 | `[T 6]` | 6 (유클리드, 경계 포함) | 타일 | `buildConfig.roofSupport.rangeTiles` | `WLD-152`, [`map.md`](map.md) `MAP-72`, `OQ-336` 결정 5 |

## 7. 난수 사용처 (`ARCH-05`)

| 사용처 | 범위 | 분포 | 스트림 | 추첨 시점 | 근거 |
|---|---|---|---|---|---|
| 맵 생성 전체 | [`map.md`](map.md) §7 | | `mapGen` | 월드 생성 시 | `MAP-04` |
| 시작 정착민 프로필 (W2-3: 직업·나이·스킬·재능) | [`ai.md`](ai.md) §7 | 가중·정수 균등·베르누이 | `mapGen` (`generateMap` 뒤) | 월드 생성 시 `c1, c2, c3` 순, 정착민마다 `AI-31`·`32` 순서 | `WLD-20`, `AI-31`·`32` |
| 조리 실패 (W2-2) | `[0, 1)` | 베르누이 `dirtyFailChance` | `food` (k = 5) | 불결 화로 조리 완료 1회당 1회 | `FOOD-36`, `WLD-109` |

- 1주차 틱 진행(이동·작업·운반)과 W2-0 인프라(이벤트 번호·기록장·설비·구역·입고)는 난수를 쓰지 않는다. `combat`·`storyteller`·`wildlife`·`social` 스트림은 생성만 하고 소비하지 않는다(그래서 v2 → v3 마이그레이션이 `combat` 상태에서 월드 시드를 정확히 복원한다 — `WLD-82`). 이 중 하나를 처음 소비하는 PR은 `WLD-82` 시드 복원식의 전제(“v1·v2 세이브 = 미소비”)가 바뀌지 않는지 확인한다(이미 저장된 v1·v2 파일만 대상이므로 영향 없음).
- 구 세이브에 없는 새 스트림은 로드 시 `createRngStreams(world.seed)`의 처음 상태로 파생한다(`WLD-84`).

## 8. 엣지케이스

| 상황 | 기대 동작 | 출처 |
|---|---|---|
| 도달 불가 대상(바위 언덕 안쪽 타일) | 후보에서 제외 — 바깥쪽부터 채굴되면 후보가 된다 | `WLD-41` |
| (`PR-R`) 습격 중 손상된 벽 | 수리 후보 없음 — 습격이 끝나고 피격 수리 잠금이 풀린 뒤 후보 | `WLD-151`, `CMB-44` |
| (`PR-R`) 수리 중 습격 시작 | 작업 · 예약 유지, 진척 없음 — 습격이 끝나면 이어서 | `WLD-151` |
| (`PR-R`) 적이 침대 · 연구대를 부숨(통행 불가 설비만 공격 대상 — 침대는 적이 그냥 지나감) | 같은 틱에 그 설비를 쓰던 작업 취소 · 지시 삭제 | `WLD-150`, `MAP-74` |
| (`PR-R`) 적이 문을 부술 때 그 칸에 정착민 | 문 → 잔해, 정착민 그대로(밀어내기 없음) | `WLD-150` |
| (`PR-R`) 벽 파괴로 지붕 받침이 사라짐 | 같은 틱 6단계 재계산 앞에서 받침 잃은 지붕 칸만 사라짐 · `roofCollapsed` | `WLD-152`, `MAP-73` |
| (`PR-R`) 한쪽 방향 길로만 갈 수 있는 일(S2부터 생김) | 작업 후보 아님(다른 지역) · 이동 명령은 받음(한쪽 도달) | `WLD-41`·`52`·`153` |
| (`PR-R`) v11 세이브에 벽에서 7칸 넘는 지붕 | 로드 뒤 첫 틱 2단계에서 사라짐(일시정지 로드 직후엔 남아 보임) | `WLD-97`·`152` |
| 창고 자원이 디버그로 줄어 투입 예약량보다 적음 | 있는 만큼만 꺼냄, 0이면 작업 취소 | `WLD-49` |
| 지붕(비용 없음) 청사진 | 투입 단계 없이 곧바로 건설 후보 | `WLD-41`, `MAP-20` |
| 아이템 개수 > 운반 용량 | 용량만큼 옮기고 나머지는 남김 | `WLD-44` |
| 쓰러진 정착민이 자원을 들고 있음 | 그 타일에 떨어뜨림(다른 정착민이 운반) | `WLD-51` |
| 투입 1구간(해치행) 중 청사진이 벽으로 봉쇄됨 | 해치 도착 시 2구간 경로가 없고 이미 대상 이웃에 있지도 않으면 창고에서 꺼내지 않고 작업 취소 — 벽 너머 원격 투입 없음 | `WLD-32`, `WLD-49`, `WLD-51` |
| 운반 1구간(아이템행) 중 해치가 벽으로 봉쇄됨 | 아이템 도착 시 해치까지 경로가 없고 이미 해치 위도 아니면 집지 않고 작업 취소 — 바닥 아이템 유지, 원격 입고 없음 | `WLD-32`, `WLD-48`, `WLD-51` |
| 이동 명령 좌표가 정수가 아님(NaN 포함) | 격자 타일이 아니므로 `outOfBounds` 거부 | `WLD-52` |
| 이동 명령 시점 `nav`가 낡아 정착민 타일이 연결 영역 없음(-1) | 같은 연결 영역이 아니므로 `unreachable` 거부. 단 `stepWorld`가 만든 월드는 틱 경계에서 `nav`가 항상 최신(`WLD-70` 6단계)이라 이 경우는 외부에서 더러운 월드를 넣었을 때만 생긴다 | `WLD-52`, `WLD-70` |
| 맵 변경(완공·수확) 직후 틱에 저장 | 같은 틱 6단계에서 캐시가 재생성된 뒤 저장되므로 복원 월드 = 원본, 다음 틱 명령도 같은 `nav`로 판정 | `WLD-70`, `WLD-83` |
| v1 세이브(캐시 포함) 불러오기 | v1 → v2 변환으로 캐시 삭제 후 현재 맵에서 재계산 | `WLD-82` |
| 1주차 v1 세이브(`ruinClusterByTile` 없음, 56×56) 불러오기 | 폐허 타일의 8방향 연결 성분마다 군락 id를 백필 → 군락 조회(`MAP-15`)·수확 완료(`MAP-26`)·틱 진행이 정상 동작. 1주차 폐허 조각은 서로 떨어져 놓였으므로 보통 조각 1개 = 군락 1개(1주차 픽스처: 폐허 25칸 → 군락 10개) | `WLD-82`, `MAP-08` |
| `world` 또는 `world.map`이 객체가 아닌 손상 세이브 | 캐시 재계산 전에 `invalidSave` — 원시 `TypeError`로 새지 않음 | `WLD-82` |
| 1.5주차 v2 실세이브(128×128, `seed` 없음) 불러오기 | v2 → v3: 레이어 압축 + `combat` 스트림에서 시드 복원(픽스처 = 시드 1). 맵 크기는 저장값(128×128) 그대로 — 현재 설정(160×120)으로 다시 만들지 않는다 | `WLD-82`, `WLD-84` |
| 스트림이 일부 빠진 세이브 | 빠진 스트림만 `createRngStreams(seed)` 처음 상태로 채우고 나머지는 저장값 유지 | `WLD-84` |
| RLE run 합이 칸 수와 다르거나 희소 키가 범위 밖인 v3 세이브 | `migrateSave`는 통과(디코딩 전), `deserializeSave`가 `invalidSave` | `WLD-82` |
| 틱 0 표시 | 1일차 06:00. 1일차는 18시간 뒤 자정에 끝나고 첫 자동 저장도 그때. 표기는 `Day 1 · 06:00` (W2-3) | `WLD-16` |
| 같은 시드의 새 월드 (W2-3 전/후) | 맵은 같다(`generateMap`이 먼저 `mapGen`을 쓴다). 시작 스킬·재능·직업은 W2-2와 달라진다 — 시드 기반 시나리오 테스트의 기대값이 바뀌면 근거를 PR에 기록 | `WLD-20`, `AI-31` |
| v6 세이브의 수면 중 정착민 | `emergency false` → `100`까지 잔다(비상 탈출 없음) | `WLD-87`, `AI-21` |
| 같은 시드의 새 월드 (PR-W3-0 전/후) | 맵이 협곡 맵으로 바뀐다(생성 13단계·해치 기준점). `generateMap` 뒤 같은 `mapGen`을 이어 쓰는 시작 정착민 프로필도 달라질 수 있다 — 시드 기반 시나리오·스모크 벤치 기대값이 바뀌면 근거를 PR에 기록 | `WLD-20`, [`map.md`](map.md) `MAP-04` |
| v1~v9 세이브 불러오기 (PR-W3-0 후) | `layout = 'legacy'`·`canyon = null`만 채움 — 평지 맵 그대로 진행(협곡·`bedrock` 소급 생성 없음, 56×56·128×128 크기 유지) | `WLD-95` |
| `layout`·`canyon`이 서로 맞지 않거나 메타 범위가 격자 밖인 손상 세이브 | `invalidSave` | `WLD-95` |
| 식사하러 쉬는 걸음으로 가는 도중 허기가 경고선 아래로 (`PR-GAIT`) | 그 틱부터 보통 걸음 — 이동 중 단 1회, 되돌아가지 않음 | `WLD-142` 원칙 ⑥ |
| 뛰어서 식사하러 가는 도중 습격 종료 (`PR-GAIT`) | 다음 이동 틱부터 쉬는 걸음(또는 금지 조건이면 보통) — 상황 변화는 즉시 반영 | `WLD-142` |
| 레이더 없이 예정 습격만 있음(감지기 경보 전) (`PR-GAIT`) | 평시 — 휴식 이동은 쉬는 걸음(경보가 화면에 뜬 뒤부터 보통) | `WLD-142`, `STY-21`, `UX-14` |
| 비상 근무 일과표 정착민의 식사·수면 이동 (`PR-GAIT`) | 보통 걸음(허기·피로 정상이어도) | `WLD-142`, `OQ-113`·`315` |

## 9. 수용 테스트 목록

> 검수관(`REV-02`)이 이 표로 규칙 ID ↔ 테스트를 대조한다.

| 규칙 ID | 테스트 (`파일` › `describe` › `it`) | 상태 |
|---|---|---|
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 createRng normalizes the seed to uint32` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 known-answer values for seed 12345 (pins the algorithm)` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 known-answer value for seed 0` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 is pure: same input state gives the same draw, input not mutated` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 values stay in [0, 1)` | ✅ 커버 |
| `WLD-01` | `rng.test.ts` › `WLD-01 Mulberry32 state PRNG` › `WLD-01 state survives a JSON round trip` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextInt = min + floor(f * (max - min + 1)) and consumes exactly one draw` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextInt covers both inclusive ends` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextInt with min === max returns min` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextInt throws RangeError on invalid ranges` | ✅ 커버 |
| `WLD-02` | `rng.test.ts` › `WLD-02 derived draws` › `WLD-02 nextChance = f < p and consumes exactly one draw` | ✅ 커버 |
| `WLD-03` | `rng.test.ts` › `WLD-03 domain streams` › `WLD-03 has exactly the five streams in order` | ✅ 커버 |
| `WLD-03` | `rng.test.ts` › `WLD-03 domain streams` › `WLD-03 stream seeds = (seed ^ imul(k + 1, 0x9E3779B9)) >>> 0 (known answers for seed 42)` | ✅ 커버 |
| `WLD-03` | `rng.test.ts` › `WLD-03 domain streams` › `WLD-03 streams are distinct and deterministic` | ✅ 커버 |
| `WLD-03` | `rng.test.ts` › `WLD-03 domain streams` › `WLD-03 drawing from one stream does not change another` | ✅ 커버 |
| `WLD-04` | `rng.test.ts` › `WLD-04 no nondeterministic calls in src/sim` › `WLD-04 no Math.random / Date.now / performance.now calls in simulation sources` | ✅ 커버 |
| `WLD-10` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-10/13 one step = one tick; events carry the simulated tick and a cause key` | ✅ 커버 |
| `WLD-10` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-10 pause: commands still apply, simulation and tick do not advance` | ✅ 커버 |
| `WLD-11` | — | ❌ 미커버 (사유: 6단계 순서의 전용 테스트 없음 — 전 틱 테스트가 순서를 전제) |
| `WLD-12` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-12 debug commands: add resource (clamped at 0), unknown colonist rejected` | ✅ 커버 |
| `WLD-13` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-10/13 one step = one tick; events carry the simulated tick and a cause key` | ✅ 커버 |
| `WLD-14` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-14 debugSkipTicks simulates n extra ticks (also while paused)` | ✅ 커버 |
| `WLD-15` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `WLD-15 setSpeed accepts only speedOptions and never changes simulation results` | ✅ 커버 |
| `WLD-16` | `world.test.ts` › `WLD-16 game calendar` › `WLD-16 one game day = hoursPerGameDay x ticksPerGameHour` | ✅ 커버 |
| `WLD-16` | `world.test.ts` › `WLD-16 game calendar` › `WLD-16 tick 0 is day 1 at startHour:00; the day rolls over at 00:00` | ✅ 커버 |
| `WLD-16` | `world.test.ts` › `WLD-16 game calendar` › `WLD-16 startHour 0 starts at midnight; the formula only shifts by startHour hours` | ✅ 커버 |
| `WLD-16` | `clock.test.ts` › `game calendar & autosave boundary (reuses the WLD-16 simulation calendar)` › `getGameTime is the simulation calendar: day 1 starts at startHour, days roll over at 00:00` | ✅ 커버 |
| `WLD-16` | `clock.test.ts` › `game calendar & autosave boundary (reuses the WLD-16 simulation calendar)` › `autosaveDue when a frame crosses a calendar-day boundary that is a multiple of the autosave period` | ✅ 커버 |
| `WLD-16` | `runtime.test.ts` › `ARCH-04/12 game runtime (rAF loop)` › `onAutosave fires once when a frame crosses a game-day boundary` | ✅ 커버 |
| `WLD-20` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 initial state` (W2-3 테이블 5종 포함) | ✅ 커버 (W2-3 #21) |
| `WLD-20` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 the seed is stored uint32-normalized and recreates every unconsumed stream` | ✅ 커버 |
| `WLD-20` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 (W2-3) map, then c1, c2, c3 each = generateColonistProfile on the same mapGen stream (AI-31/32)` (구 `... colonist skills ... come from the mapGen stream` 대체) | ✅ 커버 (W2-3 #21) |
| `WLD-20` | `world.test.ts` › `WLD-20 world creation` › `WLD-20/80 deterministic per seed; the saved state is plain JSON` | ✅ 커버 |
| `WLD-21` | `world.test.ts` › `WLD-21/22 entity helpers` › `WLD-21 spawnColonist adds one id to every table` (W2-3 테이블 기본값 포함) | ✅ 커버 (W2-3 #21) |
| `WLD-21` | `world.test.ts` › `WLD-21/22 entity helpers` › `WLD-21 (W2-3) spawnColonist takes the talents and the profile of the spawn spec` | ✅ 커버 (W2-3 #21) |
| `WLD-21` | `world.test.ts` › `WLD-21/22 entity helpers` › `WLD-21 removeColonist leaves no ghost data and releases its reservation` (W2-3 희소 일과 항목 제거 포함) | ✅ 커버 (W2-3 #21) |
| `WLD-22` | `world.test.ts` › `WLD-21/22 entity helpers` › `WLD-22 colonist tile = floor of the continuous position` | ✅ 커버 |
| `WLD-30` | `world.test.ts` › `WLD-30/46 derived speeds (ARCH-11)` › `WLD-30 move speed = base x (1 - pain) x moving x tile speed` | ✅ 커버 |
| `WLD-30` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-30/31 a move order runs 6 tiles at base x run tiles/tick and arrives on tick ceil(6 / v) (PR-GAIT)` | ✅ 커버 |
| `WLD-31` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-30/31 a move order runs 6 tiles at base x run tiles/tick and arrives on tick ceil(6 / v) (PR-GAIT)` | ✅ 커버 |
| `WLD-32` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-32 re-paths around a wall completed on its route` | ✅ 커버 |
| `WLD-32` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `deliver: blueprint sealed off during the trip to the hatch -> no remote delivery, storage kept, job cancelled` | ✅ 커버 |
| `WLD-32` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `haul: hatch sealed off during the trip to the item -> no remote storing, item kept, job cancelled` | ✅ 커버 |
| `WLD-33` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-33 completing a wall pushes colonists and items off its tile` | ✅ 커버 |
| `WLD-40` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-43/45 one target -> only c1 reserves it; already at storage -> withdraws the same tick` (키 `blueprint:building:<i>` 검증) | ⚠ 간접 커버 |
| `WLD-41` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-41/44 delivery uses the first missing resource that storage can supply (regression)` | ✅ 커버 |
| `WLD-41` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-41 a roof (no cost) goes straight to building` | ✅ 커버 |
| `WLD-41` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-41 skill hurdle: colonists below it never build` | ✅ 커버 |
| `WLD-42` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-42/43 three targets: colonistIds order, nearest first, one each` | ✅ 커버 |
| `WLD-42` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-42 work type order: construction beats growing even when the tree is nearer` | ✅ 커버 |
| `WLD-42` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-42 priorities: 1 before 3, and 0 disables the work type` | ✅ 커버 |
| `WLD-43` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-43/45 one target -> only c1 reserves it; already at storage -> withdraws the same tick` | ✅ 커버 |
| `WLD-43` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-42/43 three targets: colonistIds order, nearest first, one each` | ✅ 커버 |
| `WLD-44` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-44 delivery amount is limited by available storage` | ✅ 커버 |
| `WLD-44` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-41/44 delivery uses the first missing resource that storage can supply (regression)` | ✅ 커버 |
| `WLD-44` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-44 hauling takes at most carryCapacity and leaves the rest` | ✅ 커버 |
| `WLD-45` | `world.test.ts` › `WLD-40~44 reservations and job selection` › `WLD-43/45 one target -> only c1 reserves it; already at storage -> withdraws the same tick` | ✅ 커버 |
| `WLD-45` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-45/47/48 chop -> work ticks per OQ-105 -> wood dropped -> hauled into storage` | ✅ 커버 |
| `WLD-46` | `world.test.ts` › `WLD-30/46 derived speeds (ARCH-11)` › `WLD-46 work speed = max(min, table[level] x manipulation x consciousness)` (W2-3: 레벨 12·11 포함) | ✅ 커버 |
| `WLD-47` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-45/47/48 chop -> work ticks per OQ-105 -> wood dropped -> hauled into storage` | ✅ 커버 |
| `WLD-48` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-45/47/48 chop -> work ticks per OQ-105 -> wood dropped -> hauled into storage` | ✅ 커버 |
| `WLD-48` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `haul: hatch sealed off during the trip to the item -> no remote storing, item kept, job cancelled` | ✅ 커버 |
| `WLD-48` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `haul: an item on the hatch tile is still stored without moving` | ✅ 커버 |
| `WLD-49` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-49/50/70 deliver -> build -> structure completed -> nav rebuilt next tick` | ✅ 커버 |
| `WLD-49` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `deliver: blueprint sealed off during the trip to the hatch -> no remote delivery, storage kept, job cancelled` | ✅ 커버 |
| `WLD-49` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `deliver: a blueprint next to the hatch is still delivered from the hatch without moving` | ✅ 커버 |
| `WLD-50` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-49/50/70 deliver -> build -> structure completed -> nav rebuilt next tick` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 incapacitation releases reservations and drops the carried stack` | ✅ 커버 |
| `WLD-51` | ~~`world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 death releases reservations`~~ (개편 R1로 삭제 — 사망 없음) | 삭제 |
| `WLD-51` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/52 a move order cancels the job and drops what it carries` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/71 cancelBlueprints and undo cancel jobs that reserve them` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51 cancelDesignations cancels the harvest job` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `deliver: blueprint sealed off during the trip to the hatch -> no remote delivery, storage kept, job cancelled` | ✅ 커버 |
| `WLD-51` | `world.test.ts` › `WLD-32/48/49/51 second leg unreachable after the first leg (regression)` › `haul: hatch sealed off during the trip to the item -> no remote storing, item kept, job cancelled` | ✅ 커버 |
| `WLD-52` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/52 a move order cancels the job and drops what it carries` | ✅ 커버 |
| `WLD-52` | `world.test.ts` › `WLD-30~33/52 movement` › `WLD-52 moveColonist rejections` | ✅ 커버 |
| `WLD-60` | ~~`world.test.ts` › `WLD-60 bleeding` › `WLD-60 untended torso wound bleeds weight x lost HP per game hour (375 ticks)`~~ (개편 R1로 삭제 → `healthWorld.test.ts`) | 삭제 |
| `WLD-61` | ~~`world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 incapacitation releases reservations and drops the carried stack`~~ (개편 R1로 삭제 → `healthWorld.test.ts`) | 삭제 |
| `WLD-61` | ~~`world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 death releases reservations`~~ (개편 R1로 삭제 → `healthWorld.test.ts`) | 삭제 |
| `WLD-62` | ~~`world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/61 incapacitation releases reservations and drops the carried stack` (다리 피해 → 행동불능), `WLD-12 debug commands: add resource (clamped at 0), unknown colonist rejected`~~ (개편 R1로 삭제 → `healthWorld.test.ts`) | 삭제 |
| `WLD-70` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-49/50/70 deliver -> build -> structure completed -> caches rebuilt at the end of the same tick` | ✅ 커버 |
| `WLD-70` | `world.test.ts` › `WLD-45~50 work loop` › `WLD-70 a world that enters a tick dirty is rebuilt in stage 2` | ✅ 커버 |
| `WLD-71` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-51/71 cancelBlueprints and undo cancel jobs that reserve them` | ✅ 커버 |
| `WLD-71` | `world.test.ts` › `WLD-51 reservation release invariant` › `WLD-71 cancelling a blueprint drops its delivered resources on its tile` | ✅ 커버 |
| `WLD-80` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-80/82 JSON round trip restores an identical world` | ✅ 커버 |
| `WLD-81` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-81/85 serializeWorld v5: caches (powerGrid included) dropped, terrain / objects run-length encoded, structures (wire included) sparse, the rest unchanged` | ✅ 커버 |
| `WLD-81` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-81 encodeRle is canonical; WLD-82 decodeRle inverts it and accepts non-canonical runs` | ✅ 커버 |
| `WLD-81` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-81 160x120 save JSON stays within the 200KB budget (fresh map and a late-game base)` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82 decodeRle rejects malformed layers with invalidSave` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82 migrateSave rejects invalid and future saves` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-82/85 v1, v2 and v3 saves migrate along v1 -> v2 -> v3 -> v4 -> v5, recover the seed and load identically` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82 v2 -> v3 recovers seed = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0 for any seed; an existing seed is kept` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-80/82 JSON round trip restores an identical world` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82 caches are rebuilt from the saved map with the given config (dirtyFlags kept)` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82/84 invalid seeds, rng tables and v3 layers throw invalidSave` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82 a real week-1 v1 save (no ruinClusterByTile) migrates with one cluster id per 8-connected ruin component` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82 a loaded week-1 v1 save supports getRuinClusterTiles and completeHarvest (tree, ruin)` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82 a loaded week-1 v1 save keeps simulating until its pending chop and deconstruct complete` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82 corrupted saves (no map object, unusable v1 / v2 map) throw invalidSave` | ✅ 커버 |
| `WLD-82` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82 a real week-1.5 v2 save (128x128, no seed) migrates to v3: seed recovered, layers compacted, the rest kept` | ✅ 커버 |
| `WLD-83` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82/83 the loaded week-1.5 v2 save round-trips through v3 and keeps simulating identically` | ✅ 커버 |
| `WLD-83` | `scenario.test.ts` › `week-1 integration scenario` › `WLD-83 save -> JSON -> load mid-scenario reproduces the following ticks exactly` | ✅ 커버 |
| `WLD-83` | `scenario.test.ts` › `week-1 integration scenario` › `WLD-83 saving on the tick a structure completes still reproduces the next ticks (incl. a move command)` | ✅ 커버 |
| `WLD-84` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-84 fillSaveDefaults fills only absent / undefined keys, shallowly, without mutating` | ✅ 커버 |
| `WLD-84` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-84 RNG streams missing from a save are derived from the seed; present streams are kept` | ✅ 커버 |
| `WLD-84` | `world.test.ts` › `WLD-80~85 save schema v4` › `WLD-82/84 invalid seeds, rng tables and v3 layers throw invalidSave` | ✅ 커버 |
| `WLD-90` | `world.test.ts` › `WLD-20 world creation` › `WLD-20 initial state` (시작 창고), `WLD-12 debug commands: add resource (clamped at 0), unknown colonist rejected` (0 클램프) | ⚠ 간접 커버 |
| `WLD-17` | `world.test.ts` › `WLD-17 staggered hourly buckets` › `WLD-17 every bucket is due exactly once per game hour, at tick = offset (mod ticksPerGameHour)` | ✅ 커버 (W2-0) |
| `WLD-17` | `world.test.ts` › `WLD-17 staggered hourly buckets` › `WLD-17 no two buckets are due on the same tick; the answer is deterministic` | ✅ 커버 (W2-0) |
| `WLD-17` | `world.test.ts` › `WLD-17 staggered hourly buckets` › `WLD-17 reads the offsets from config (ARCH-18)` | ✅ 커버 (W2-0) |
| `WLD-18` | `world.test.ts` › `WLD-18/19 event ids and the event log` › `WLD-18 stage 6 numbers events from nextEventSeq in emission order (command events first) and advances it` | ✅ 커버 (W2-0) |
| `WLD-18` | `world.test.ts` › `WLD-18/19 event ids and the event log` › `WLD-18 ids stay unique and strictly increasing over a long run, while paused and across skipped ticks` | ✅ 커버 (W2-0) |
| `WLD-19` | `world.test.ts` › `WLD-18/19 event ids and the event log` › `WLD-19 stepWorld appends the numbered milestone events to eventLog; excluded kinds are returned but never logged; an idle tick keeps the same log` | ✅ 커버 (W2-1) |
| `WLD-19` | `world.test.ts` › `WLD-18/19 event ids and the event log` › `WLD-19 appendEventLog keeps events younger than maxAgeHours x ticksPerGameHour, then the last maxEntries` | ✅ 커버 (W2-0) |
| `WLD-19` | `world.test.ts` › `WLD-18/19 event ids and the event log` › `WLD-19 a long run keeps the log within maxEntries and the age window (pruning at stage 6)` | ✅ 커버 (W2-0) |
| `WLD-33` | `world.test.ts` › `WLD-53 buildings: place, deliver, build, displace, cancel, demolish (common blueprint path)` › `WLD-33 an impassable building pushes colonists / items on its footprint to the nearest access tile (ties: lowest index)` | ✅ 커버 (W2-0) |
| `WLD-41` | `world.test.ts` › `WLD-53 buildings: place, deliver, build, displace, cancel, demolish (common blueprint path)` › `WLD-41/49/50/53 colonists deliver and build a 2x2 building from tiles around its footprint; caches rebuilt that tick` | ✅ 커버 (W2-0) |
| `WLD-47` | `world.test.ts` › `WLD-53 buildings: place, deliver, build, displace, cancel, demolish (common blueprint path)` › `WLD-47/53 demolishing a building: designate any footprint tile, colonists remove it and the refund drops at the anchor` | ✅ 커버 (W2-0) |
| `WLD-53` | `world.test.ts` › `WLD-53 buildings: place, deliver, build, displace, cancel, demolish (common blueprint path)` › `WLD-53 placeBuilding: blueprintPlaced at the anchor; a rejected building reports buildingRejected with its reason` | ✅ 커버 (W2-0) |
| `WLD-53` | `world.test.ts` › `WLD-53 buildings: place, deliver, build, displace, cancel, demolish (common blueprint path)` › `WLD-71/53 cancelling a building blueprint from any footprint tile refunds its deliveries at the anchor` | ✅ 커버 (W2-0) |
| `WLD-54` | `world.test.ts` › `WLD-54 zone commands` › `WLD-54 createZone / addZoneTiles / removeZoneTiles / deleteZone; tile rejections as zoneTileRejected` | ✅ 커버 (W2-0) |
| `WLD-54` | `world.test.ts` › `WLD-54 zone commands` › `WLD-54 invalid settings and unknown zones are rejected as commands and change nothing` | ✅ 커버 (W2-0) |
| `WLD-72` | `world.test.ts` › `WLD-70/72 selective cache rebuild (dirty flags)` › `WLD-72 only the caches whose flag is on are rebuilt; every flag is cleared` | ✅ 커버 (W2-0) |
| `WLD-72` | `world.test.ts` › `WLD-70/72 selective cache rebuild (dirty flags)` › `WLD-72 a completed roof rebuilds only rooms; a completed wire only the power grid; a floor nav + the power grid` | ✅ 커버 (W2-1) |
| `WLD-73` | `world.test.ts` › `WLD-73 typed-array nav cache` › `WLD-73 nav = Uint8Array passable (MAP-30), Float32Array 1 / tileSpeed, Int32Array regions (PTH-06)` | ✅ 커버 (W2-0) |
| `WLD-85` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-81/85 160x120 W2-1 base (late base + 20 slotted buildings, 3 zones, wires, food, room temperatures, a full 200-event log) stays within 200KB` | ✅ 커버 (W2-1) |
| `WLD-85` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-85 buildings (power slots), zones, wires, freshness, climate and the event log survive a save round trip; caches are rebuilt` | ✅ 커버 (W2-1) |
| `WLD-85` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-85 a real 1.5-week v3 save (PR-D release, 160x120, mid-work) migrates to v5 exactly as the WLD-85 oracles say` | ✅ 커버 (W2-1) |
| `WLD-83`·`85` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-83/85 the loaded v3 save round-trips through v5 and keeps simulating identically (work completes)` | ✅ 커버 (W2-1) |
| `WLD-85` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-85 v3 -> v4 keeps fields that are already present (fillSaveDefaults) and rejects unusable v3 worlds` | ✅ 커버 (W2-1) |
| `WLD-85` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-85 a real W2-0 v4 save (PR #16 release, 160x120, mid-work) migrates to v5: empty climate, log without excluded kinds, the rest kept` | ✅ 커버 (W2-1) |
| `WLD-83`·`85` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-83/85 the loaded v4 save rebuilds its power grid, round-trips through v5 and keeps simulating identically` | ✅ 커버 (W2-1) |
| `WLD-85` | `world.test.ts` › `WLD-80~85 save schema v5` › `WLD-85 v4 -> v5 keeps a present climate (fillSaveDefaults); a non-array log or a malformed climate is invalidSave` | ✅ 커버 (W2-1) |
| `WLD-20` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `WLD-20 createWorld: powerGrid derived from the map, empty weather, indoor rooms at the tick-0 outdoor temperature` | ✅ 커버 (W2-1) |
| `PWR-20` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `PWR-20 the power bucket runs runPowerHour at its offset: the shelter battery powers a wired lamp, a lone lamp is shed` | ✅ 커버 (W2-1) |
| `WLD-12` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `WLD-12 W2-1 building commands: rejections in order, then toggles, repair designation and normalized targets` | ✅ 커버 (W2-1) |
| `TMP-06` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `TMP-06 debugSetWeather: the end is aligned to a temp bucket; rain starts at once, an anomaly at its first bucket; expiry reports clear` | ✅ 커버 (W2-1) |
| `TMP-03/04` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `TMP-03/04 the temp bucket rolls rain on the storyteller stream only (advanceWeatherHour oracle)` | ✅ 커버 (W2-1) |
| `TMP-22/23` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `TMP-22/23 the temp bucket exchanges indoor rooms with the outdoors and runs powered heaters (runTemperatureHour oracle)` | ✅ 커버 (W2-1) |
| `TMP-26/27` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `TMP-26/27 roomFormed: the rebuild that closes an indoor room reports it once; it starts at the outdoor temperature` | ✅ 커버 (W2-1) |
| `TMP-30`·`32` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `TMP-30/32 + HLT-16 outdoors in a cold snap colonists gain hypothermia each temp bucket, report stages and die (causeKey temp)` | ✅ 커버 (W2-1) |
| `PWR-15`·`WLD-55` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `PWR-15/WLD-55 refuel: an idle hauler carries shelter wood to an auto-refuel generator below its threshold` | ✅ 커버 (W2-1) |
| `PWR-31`·`WLD-56` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `PWR-31/WLD-56 repair: designateRepair on a broken generator; a builder consumes the parts and restores it (buildingRepaired)` | ✅ 커버 (W2-1) |
| `WLD-30` | `world.test.ts` › `W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)` › `WLD-30 rain: a colonist stepping onto an unroofed tile moves at outdoorMoveMultiplier x speed; under a roof at full speed` | ✅ 커버 (W2-1) |
| `WLD-93` | `world.test.ts` › `WLD-93/94 item kinds, freshness and the shelter storage` › `WLD-93 harvest drops item stacks with initial freshness (materials: null)` | ✅ 커버 (W2-0) |
| `WLD-94` | `world.test.ts` › `WLD-93/94 item kinds, freshness and the shelter storage` › `WLD-94 depositToStorage: materials add counts; perishables also keep a count-weighted freshness` | ✅ 커버 (W2-0) |
| `WLD-94` | `world.test.ts` › `WLD-93/94 item kinds, freshness and the shelter storage` › `WLD-48/93/94 a perishable ground stack is hauled into the shelter with its freshness` | ✅ 커버 (W2-0) |
| `WLD-91` | `items.test.ts` › `WLD-91 item registry (config spec values)` › `WLD-91 covers every id: the 4 week-1 materials (= ResourceId, same order) + 6 week-2 foods` | ✅ 커버 (W2-0) |
| `WLD-91` | `items.test.ts` › `WLD-91 item registry (config spec values)` › `GDD 조각 ④ / OQ-123: categories and shelf-life groups` | ✅ 커버 (W2-0) |
| `WLD-91` | `items.test.ts` › `WLD-91/93 perishability and initial freshness` › `WLD-91 perishable iff spoilageGroup !== none; WLD-93 new stacks start at freshness 1 (perishable) or null` | ✅ 커버 (W2-0) |
| `WLD-91` | `items.test.ts` › `WLD-91/93 perishability and initial freshness` › `reads the registry, not the id (ARCH-18)` | ✅ 커버 (W2-0) |
| `WLD-92` | `items.test.ts` › `WLD-92 stack merge (count-weighted freshness, maxStack overflow)` › `WLD-92 same kind into a stack: amounts add, freshness = count-weighted average` | ✅ 커버 (W2-0) |
| `WLD-92` | `items.test.ts` › `WLD-92 stack merge (count-weighted freshness, maxStack overflow)` › `WLD-92 into an empty slot (null target): the incoming stack as is` | ✅ 커버 (W2-0) |
| `WLD-92` | `items.test.ts` › `WLD-92 stack merge (count-weighted freshness, maxStack overflow)` › `WLD-92 non-perishable kinds keep freshness null` | ✅ 커버 (W2-0) |
| `WLD-92` | `items.test.ts` › `WLD-92 stack merge (count-weighted freshness, maxStack overflow)` › `WLD-92 only what fits under maxStack moves; the rest overflows with the incoming freshness` | ✅ 커버 (W2-0) |
| `WLD-92` | `items.test.ts` › `WLD-92 stack merge (count-weighted freshness, maxStack overflow)` › `WLD-92 a full (or over-full) target moves nothing and returns the same target object` | ✅ 커버 (W2-0) |
| `WLD-92` | `items.test.ts` › `WLD-92 stack merge (count-weighted freshness, maxStack overflow)` › `WLD-92 never mutates its inputs and is deterministic` | ✅ 커버 (W2-0) |
| `WLD-92` | `items.test.ts` › `WLD-92 stack merge (count-weighted freshness, maxStack overflow)` › `WLD-92 invalid stacks throw RangeError(invalidStack)` | ✅ 커버 (W2-0) |

**설정·아키텍처 테스트**

| 근거 | 테스트 | 상태 |
|---|---|---|
| `[F]` | `world.test.ts` › `config spec values` › `[F] world & work values` | ✅ 커버 |
| `[T]` | `world.test.ts` › `config spec values` › `[T] initial values (Claude proposal, 2026-11-30)` | ✅ 커버 |
| 디렉터 확정 | `world.test.ts` › `config spec values` › `WLD-16 calendar (director decision PR-D, 2026-12-02): [F] 24 game hours per day, [T] day 1 starts at 06:00` | ✅ 커버 |
| 디렉터 W2-0 `[T]` | `world.test.ts` › `config spec values` › `[T] W2-0 hourly bucket offsets and event log retention (director W2-0 table, 2026-12-02)` | ✅ 커버 |
| `[F]` W2-2 | `items.test.ts` › `WLD-91 item registry (config spec values)` › `[F] maxStack (OQ-126 director 2026-12-02): materials 75 · crops / berries 75 · cooked 10 · preserved 20` | ✅ 커버 |
| `OQ-105` · `AI-30` | `world.test.ts` › `config spec values` › `OQ-105 / AI-30 work speed table = 0.20 + 0.16 x level (13 entries, levels 0..12 — W2-3 extension)` | ✅ 커버 |
| `[F]` `AI-10` | `world.test.ts` › `config spec values` › `[F] AI-10 work priority range 0..4 (GDD §2-5: 0 = disabled, 1 = first); the default priority is inside it` | ✅ 커버 |
| `ARCH-03` | `world.test.ts` › `WLD-10/13/14/15 ticks, pause, speed, events` › `ARCH-03 an idle tick keeps unchanged tables by reference` | ✅ 커버 |
| `계약` | `world.test.ts` › `world module surface` › `implements the WorldApi contract` | ✅ 커버 |
| `계약` | `rng.test.ts` › `rng module surface` › `implements the RngApi contract` | ✅ 커버 |
| `ARCH-04/05` | `scenario.test.ts` › `week-1 integration scenario` › `ARCH-04/05 same seed + same commands -> identical worlds and events` | ✅ 커버 |
| `GDD §6-5` | `scenario.test.ts` › `week-1 integration scenario` › `seed 20261130: 3 colonists gather, haul and build one indoor room on their own` | ✅ 커버 |
| `GDD §6-5` | `scenario.test.ts` › `week-1 integration scenario` › `seed 7: 3 colonists gather, haul and build one indoor room on their own` | ✅ 커버 |
| `[F]` `OQ-126` | `stockpile.test.ts` › `WLD-102 storage rules config (OQ-126, director 2026-12-02)` › `[F] ranks low 1 / normal 2 / high 3, hatch fixed low with 8 virtual slots, cooldowns 15 / 60 ticks` | ✅ 커버 (config) |
| `계약` W2-2 | `stockpile.test.ts` › `WLD-102 storage rules config ...` › `module exports the W2-2 world queries` | ✅ 커버 (W2-2) |
| `WLD-102` | `stockpile.test.ts` › `WLD-102 effective priority / hatch virtual slots` › 2건 | ✅ 커버 (W2-2) |
| `WLD-100` | `stockpile.test.ts` › `WLD-100 derived supply claims` › 2건, `WLD-100 supplies come from the hatch and from every ground stack` › 2건 (구역 밖 묶음 직접 공급 포함) | ✅ 커버 (W2-2) |
| `WLD-103`·`104`·`105` | `stockpile.test.ts` › `WLD-103/104 haul destinations (OQ-126 보완 ①③④)` › 9건 (G1~G4, 해치 슬롯·운반 중 포함, 취소 시 칸 해제, 하역) | ✅ 커버 (W2-2) |
| `WLD-105` | `stockpile.test.ts` › `WLD-105 stockpile -> stockpile cooldowns (OQ-126 보완 ②)` › 3건 | ✅ 커버 (W2-2) |
| `WLD-12`·`90`, `MAP-62` | `stockpile.test.ts` › `WLD-12 debugAddResource overflow / MAP-62 setZoneSettings command` › 3건 | ✅ 커버 (W2-2) |
| `WLD-20`·`21` W2-2 | `needsFood.test.ts` › `WLD-20/21 W2-2 world state` › 2건 | ✅ 커버 (W2-2) |
| `WLD-12` `NDS-20`·`ORD-50`~`52` | `needsFood.test.ts` › `NDS-20 / ORD-50~52 food policy commands` › 2건 | ✅ 커버 (W2-2) |
| `WLD-101`·`111` | `needsFood.test.ts` › `WLD-101/111 needs advance every tick` › 2건 | ✅ 커버 (W2-2) |
| `WLD-106`·`110` | `needsFood.test.ts` › `WLD-106 eating (NDS-20~25)` › 9건 (선점, 조리 중 폴백 차단, 식사 도중 취소 시 바닥 드롭 포함) | ✅ 커버 (W2-2) |
| `WLD-107` | `needsFood.test.ts` › `WLD-107 sleeping (NDS-11)` › 2건 (침대·바닥) | ✅ 커버 (W2-2) |
| `WLD-111`·`46`, `HLT-28` | `needsFood.test.ts` › `NDS-40~44 / HLT-28 starvation and exhaustion in the world` › 4건 | ✅ 커버 (W2-2) |
| `FOOD-20`·`WLD-112` | `needsFood.test.ts` › `FOOD-20 forage [채집]` › 2건 | ✅ 커버 (W2-2) |
| `WLD-108`·`112` | `needsFood.test.ts` › `FOOD-10~14 growing zones` › 3건 | ✅ 커버 (W2-2) |
| `WLD-109`·`12` | `needsFood.test.ts` › `FOOD-30~36 stove bills and cooking` › 5건 | ✅ 커버 (W2-2) |
| `WLD-112` | `needsFood.test.ts` › `FOOD-40~42 spoilage (food bucket)` › 3건 (운반 중 부패 → 즉시 작업 취소·`slot:<tile>` 해제 포함, PR #19 검수) | ✅ 커버 (W2-2) |
| `WLD-86` | `save.test.ts` › `WLD-80~88 save schema v8`(설정 동기화에서 describe 개명, 구 `WLD-80~87 save schema v7` ← W2-3 `WLD-80~86 save schema v6`) › `WLD-86 a real W2-1 v5 save (160x120, mid-work) migrates to v6: fresh needs, W2-2 defaults, food stream, no food top-up` 외 v5→v6 3건 + 기존 v1~v4 체인 테스트(v6 기준으로 갱신) | ✅ 커버 (W2-2) |
| `WLD-81`·`86` 예산 | `save.test.ts` › `WLD-80~88 save schema v8` › `WLD-81/85/86 160x120 W2-2 base (...) stays within 200KB` | ✅ 커버 (1단계 통과) |
| `WLD-02` `nextWeighted` (W2-3) | `rng.test.ts` › `WLD-02 (W2-3) nextWeighted` › 3건 (오라클 일치·1회 소비, 가중치 0 미추첨·분포, 순수·`RangeError`); `rng module surface` › `implements the RngApi contract` | ✅ 커버 (W2-3 #21) |
| `WLD-12` W2-3 명령 | `commands.test.ts` › `AI-10 setWorkPriority` › 7건, `AI-11 setSchedulePreset` › 3건 ([`ai.md`](ai.md) §9) | ✅ 커버 (W2-3 #21) |
| `WLD-106`·`107`·`110` W2-3 개정 | `aiWorld.test.ts` › `AI-03/04/21 sleep and the schedule` › 8건, `AI-22 critical meal wakes a sleeper (every policy)` › 5건, `AI-20/23/25 pre-emption of work jobs` › 5건, `AI-05 recreation slot (resume 90 / pre-empt 85)` › 3건; `needsFood.test.ts` › `WLD-107 sleeping (NDS-11)` › `AI-22 (replaces NDS-24) a ration sleeper wakes at hunger 0 ... (emergency flag inherited: false)`, `AI-22 a standard sleeper also wakes at hunger 0 ...` (`EatJob.resumeSleepEmergency`·`SleepJob.emergency` 포함) | ✅ 커버 (W2-3 #21) |
| `WLD-87` | `save.test.ts` › `WLD-80~88 save schema v8` › `WLD-87/88 a real W2-2 v6 save (160x120, eating / foraging / asleep) migrates to v8: ...`, `WLD-83/87 the loaded v6 save round-trips through v8 and keeps simulating identically (c1 finishes its meal)`, `WLD-87 v6 -> v7 fills sleep / eat job flags and keeps present W2-3 fields (fillSaveDefaults)`, `WLD-87 v6 -> v7 rejects worlds whose colonistIds / skillsById / jobById are unusable` + 기존 v1~v5 체인 테스트(v7 기준으로 갱신, 설정 동기화에서 v8 기준으로 재갱신) | ✅ 커버 (W2-3 #21) |
| `WLD-81`·`87` 예산 | `save.test.ts` › `WLD-80~88 save schema v8` › `WLD-81/87 160x120 W2-3 base (W2-2 worst + 8 colonists with talents, long-float XP, profiles, worked skills, schedules) stays within 200KB` | ✅ 커버 (W2-3 최악 실측 164,775 B, 82.4%) |
| `WLD-88` | `save.test.ts` › `WLD-80~88 save schema v8` › `WLD-88 a real W2-3 v7 save (160x120, walls next to the near node, mid-work) migrates to v8: anchors from the legacy list, only the stored legacy tiles renamed, nothing widened`, `WLD-83/88 the loaded v7 save round-trips through v8 and keeps simulating identically (the walls and floor next to the near node stay, every node reported 1x1)`, `WLD-88 v7 -> v8 keeps RLE runs, and a current world downgraded to v7 migrates back to the identical 2x2 map`, `WLD-88 v7 -> v8 rejects maps whose legacy index list or objects layer is unusable` + 기존 v1~v6 체인 테스트(v8 기준으로 갱신: 오라클에 `WLD-88` 단계 추가) | ✅ 커버 (설정 동기화) |
| `WLD-12`·`13` W2-4 명령·이벤트 | `commands.test.ts` › `RES-12/13 setActiveResearch · debugCompleteResearch` (거부 순서·같은 객체·해제 시 작업 취소) | ✅ 커버 (`commands.test.ts` › `RES-12 setActiveResearch (W2-4)` · `RES-13 debugCompleteResearch (W2-4)`) |
| `WLD-113` | `needsFood.test.ts` › `WLD-113 table meals` (25칸 경계·비독점·치명 식사 예외·계획 단위·안전 클램프·남은 단위 내려놓기·철거·**경로 막힘 폴백**) | ✅ 커버 (`jobs.test.ts` › `WLD-113 dining tables (W2-4)` · `moodWorld.test.ts` › 식탁 철거·식탁 없음 기억) |
| `WLD-114` | `jobs.test.ts` › `WLD-114 research job` (예약·진척·XP·세션 종료·완료 시 전원 취소·연구대 철거·**`work` 틱 연구대 사라짐 가드**) | ✅ 커버 (`jobs.test.ts` › `WLD-114 research jobs (W2-4)` · `W2-4 research job (WLD-114): travel moves, work works`) |
| `WLD-12` `OQ-127` | `commands.test.ts` › `OQ-127 setBillMode · moveBill` | ✅ 커버 (`commands.test.ts` › `OQ-127 / RES-41 setBillMode and moveBill (W2-4 1B)`) |
| `WLD-115` | `commands.test.ts` › `WLD-115 researchLocked guard` (맵 사유보다 먼저·같은 월드 객체·기존 청사진 소급 없음) + `arch.test.ts` › `src/sim/map never imports research` | ✅ 커버 (`commands.test.ts` › `WLD-115 placeBuilding research guard (command front, before MAP-53)` · `arch.test.ts` › `ARCH-01 (MAP, W2-4)`) |
| `WLD-116` | 신규 `moodWorld.test.ts` › `MOOD-17 memories` · `MOOD-24 hourly update after AI-34` | ✅ 커버 (`moodWorld.test.ts` › `MOOD-17 memories recorded by the world (stage 4)` · `MOOD-24 hourly update in the needsMood bucket (after AI-34)`) |
| `WLD-89` | `saveMigrationsRecent.test.ts` › `WLD-89 a real v8 save migrates to v9 ...` · `WLD-83/89 round-trip` · `WLD-89 v8 -> v9 fills research / mood / eat-job defaults (fillSaveDefaults)` · `WLD-89 rejects unusable colonistIds / jobById` + v1~v7 체인 오라클 갱신 · `WLD-81/89 W2-4 worst base stays within 200KB` | ✅ 커버 (W2-4 최악 실측 166,519 B, 83.3%) · **`PR-S` S2 (독립 검수 반영 2026-12-15):** 옛 변환 테스트 · 픽스처는 삭제(`ARCH-13` 개정 — 변환 없음). v13 불러오기 검사는 `save.test.ts` › `WLD-85/89 malformed climate / research / moodById → invalidSave; valid present values are kept`가 지금 `serializeWorld` 결과를 고쳐 넣어 지킨다 |
| `WLD-47`·`51`·`107`·`109` W2-4.5 ① | `jobs.test.ts` › `W2-4.5 ① demolition leaves no ghost jobs, reservations or bills` › 5건 (침대 수면·연구대·조리 중 화로+지시·유휴 화로 지시·`sleepWork` 가드) | ✅ 커버 (W2-4.5 2단계 구현) |
| `WLD-104`·`108` W2-4.5 ② | `commands.test.ts` › `W2-4.5 ② growing-zone edits cancel stale sow jobs (WLD-54 / WLD-108)` › 4건; `stockpile.test.ts` › `W2-4.5 ② zone edits cancel hauls / unloads aimed at slots that no longer accept the item` › 4건 | ✅ 커버 (W2-4.5 2단계 구현) |
| `WLD-109`·`112` W2-4.5 ③ | `needsFood.test.ts` › `W2-4.5 ③ cook guard and fetched-ingredient spoilage (WLD-109 / WLD-112)` › 3건 | ✅ 커버 (W2-4.5 2단계 구현) |
| `WLD-73` W2-4.5 ⑤ | `pathfinding.test.ts` › `W2-4.5 ⑤ PTH-03 minMoveCost cache and few-goal search (paths 100% unchanged)` › `WLD-73 NavCache ...` + 동치 3건; `stockpile.test.ts` › `W2-4.5 ⑤ supply queries equal their rule oracles ...` › 4건 (✅ 색인화 전후 동일) | ✅ 커버 (W2-4.5 2단계 구현) |
| `WLD-112` W2-4.5 ⑥ | `needsFood.test.ts` › `W2-4.5 ⑥ FOOD-40 freshness boundary snap (food bucket)` | ✅ 커버 (W2-4.5 2단계 구현) |
| `WLD-106`·`113` W2-4.5 ⑦ | `needsFood.test.ts` › `WLD-113 dining tables (W2-4)` › `W2-4.5 ⑦ ...` 2건 (원격 섭취 금지 · 공급원 위 대조군) | ✅ 커버 (W2-4.5 2단계 구현) |
| `WLD-117` | `src/ui/alerts.test.ts` › `W2-5 config spec` › 3건 · `WLD-117 cause chips from world.eventLog (P1a-02)` › C1~C7 (비칩 이벤트 제외·묶음·원인 키 기준 묶음·정렬/상한·대상 선택·숨김 워터마크·순수) | ✅ 커버 (W2-5 2단계 구현) |
| `WLD-118` | `src/ui/alerts.test.ts` › `WLD-118 focus, tap, long press` › F1~F3 (좌표 순서·탭 = 점프+렌즈+선택만·툴팁 템플릿) | ✅ 커버 (W2-5 2단계 구현) |
| `WLD-119` | `src/ui/alerts.test.ts` › `WLD-119 colonistDied emergency banner + auto pause` › E1~E6 (1×·일시정지 명령·무사망 프레임·단일/다중 사망 큐·후속 프레임·중복 id·순수); `src/sim/__bench__/sim15d.test.ts` › `WLD-120 the headless core keeps running after a death` | ✅ 커버 (W2-5 2단계 구현) |
| `WLD-120` | `src/sim/__bench__/sim15d.test.ts` › `WLD-120 runSim15d (runner contract)` › R1~R4, `timing, verdict, report` › T1, `BNC-01 (PR-W3-0.5) hourly power samples …` › 2건(`powerSamples`) | ✅ 커버 (W2-5 2단계 구현 · `powerSamples` = `PR-W3-0.5` 2단계) |
| `WLD-121` | `src/sim/__bench__/sim15d.test.ts` › `WLD-121 base W2 policy (smoke)` › P1~P3 (결정론·디버그 0·거부 0·첫날 명령·순수); 7시드 × 15일 0사망 = `npm run sim:15d` | ✅ 커버 (W2-5 2단계 구현, 7시드 × 15일 0사망) |
| `WLD-122` | `src/sim/__bench__/sim15d.test.ts` › `WLD-122 bench config spec` › 2건 · `timing, verdict, report` › T2·T3; `src/benchCli.test.ts` › `ARCH-14 batch simulator CLI wiring` | ✅ 커버 (W2-5 2단계 구현, `npm run sim:15d` PASS) |
| `WLD-95` | `saveMigrationsRecent.test.ts` › `WLD-95 save v10 (PR-W3-0 canyon map layout meta)` › `WLD-95 a real v9 save migrates to v10 losslessly (layout legacy, canyon null; terrain / objects / structures / buildings / hatch / nodes unchanged)` · `WLD-83/95 round-trip and same progress after migration (the near-edge walls stay, work continues)` · `WLD-95 v9 -> v10 fills only layout / canyon (fillSaveDefaults); present values are kept; map functions never read the layout` · `WLD-95 rejects a bad layout / canyon pair or out-of-grid canyon meta` · `WLD-81/95 PR-W3-0 worst base on the canyon map <= 200KB (W2-4 worst rebuilt on the canyon map, new canyon maps of the 7 bench seeds)` · `WLD-95 size table: every historical save (v1 ~ v9 fixtures) migrates to v10 as a legacy map without bedrock and stays within 200KB` + v1~v8 체인 오라클에 `v10WorldOracle` 추가(`saveMigrationsRecent`·`saveMigrationsLegacy`) · `save.test.ts` › `WLD-80~95 save schema v10` › `WLD-81/87/88/89/95 serializeWorld v10: …` | ✅ 커버 (PR-W3-0 2단계) · **`PR-S` S2 (독립 검수 반영 2026-12-15):** 옛 변환 테스트 · 픽스처는 삭제(`ARCH-13` 개정 — 변환 없음). v13 불러오기 검사는 `save.test.ts` › `WLD-95 a bad layout / canyon pair or out-of-grid canyon meta → invalidSave; the two valid pairs load`가 지금 `serializeWorld` 결과를 고쳐 넣어 지킨다 |
| `WLD-90` `PR-W3-2A` | `world.test.ts` › 시작 창고 표 (직물·비상 개인 연막 추가로 갱신) | `1B` (설정 — GREEN) |
| `WLD-96` | `saveMigrationsV11.test.ts` › v10 실세이브 → v11 무손실 · 기본값 · 체인 오라클 · 재저장 · 같은 진행 · 크기 ≤ 200KB | ✅ GREEN (`PR-W3-2A` 2단계) · **`PR-S` S2 (독립 검수 반영 2026-12-15):** 옛 변환 테스트 · 픽스처는 삭제(`ARCH-13` 개정 — 변환 없음). v13 불러오기 검사는 `saveV13.test.ts` › `v13 load checks — …` › `WLD-96 … malformed storyteller / combat / formation / shelter …` · `WLD-80/130 the derived combatNav is never saved …` · `WLD-81/83/96 a real raid in progress round-trips within 200KB and keeps simulating identically after load` · `WLD-81/96 … worst base …`가 지금 `serializeWorld` 결과를 고쳐 넣어 지킨다 |
| `WLD-97` (`PR-R`) | `saveMigrationsV12.test.ts`(신규, `1B`가 확정) › v11 실세이브 → v12(`structureHp {}` · `gate` 삭제 · `room` 깃발) · 체인 오라클 · 재저장 · 같은 진행 · 범위 밖 지붕 정리 · `structureHp` 검사(무효 키 · `≤ 0` · 비유한수 `invalidSave`, 만체력 이상 버림) · 손상 상태 왕복(`WLD-83`) · 크기 ≤ 200KB | `1B` · **`PR-S` S2 (독립 검수 반영 2026-12-15):** 옛 변환 테스트 · 픽스처는 삭제(`ARCH-13` 개정 — 변환 없음). v13 불러오기 검사는 `saveV13.test.ts` › `v13 load checks — …` › `WLD-97 structureHp checks …` · `WLD-97 deserializeSave drops entries at or above maxHp …` · `WLD-83/97 a damaged base … repairStructure job round-trip within 200KB`가 지금 `serializeWorld` 결과를 고쳐 넣어 지킨다 |
| `WLD-150`~`152` (`PR-R`) | `structureWorld.test.ts`(신규, `1B`가 확정) › 적 공격 → 체력 감소 · 파괴 → 잔해 · 같은 틱 유령 정리 · 이벤트 승격 · 기록장 제외 / 수리 작업 자동 후보 · 습격 중 정지 · 잠금 · 재료 없음 · 만체력 완료 / 받침 파괴 → 지붕 붕괴 · `roofCollapsed` · 청사진 취소 | `1B` |
| `WLD-73`·`153` (`PR-R`) | 기존 월드 테스트 전부 회귀(방향 차단 없음 → 결과 불변) · `world.test.ts` › 이동 명령 한쪽 도달(방향 차단 픽스처) · 한쪽 방향 길로만 닿는 일은 후보 아님 | `1B` |
| `WLD-130`~`133` (`PR-R`) | `combatWorld.test.ts` › 정문 테스트 삭제 · `combatNav` 형식(흐름장 2장) · 목표 칸 = 해치 이웃 · 벽으로 완전히 막은 기지에서 적이 벽을 깎아 들어옴 · 같은 시드 2번 = 같은 결과 · **회귀: `breachDetonated` 없음** | `1B` |
| `WLD-130`~`139` | `combatWorld.test.ts` (`PR-W3-2A`) › 습격 개시·종료·전리품 · 파이프라인 순서 · 정문 · 소집·환복·대피 연동 · `[기지 지원]`·탄종 · 예고 · 응급 지혈·이송 · 이벤트 승격·기록장 · 구조물 연구 가드 | ✅ GREEN (`PR-W3-2A` 2단계) |
| `WLD-139` `BNC-04` | `sim15d.test.ts` › 1층 벤치는 습격 끔 | ✅ GREEN (`PR-W3-2A` 2단계) |
| `WLD-140` | `raidPreset.test.ts` (`PR-W3-3A`) › 장면 설정 범위 · 연구 선행 순서 · 결정론·입력 불변 · 정상 시작 월드 불변 · Save v11 왕복 · 시각 · 닫힌 실내 방 · 설비·전력망·사물함·레이더 · 배터리 200~220 · 방어선·통로 · 연구 · 정착민·복장·슬롯 · 창고 · 레이더 경보 → 감지기 경보 → 습격 개시 · `blockedTile` | ✅ GREEN (`PR-W3-3A`) |
| `WLD-142` (`PR-GAIT`) | `gait.test.ts` › `WLD-142 ① travel character`(작업 종류·단계 전부) · `WLD-142 ② situational gait`(평시 · 습격 진행 전원 뛰기 · 감지기/레이더 예고 = 휴식만 보통 · 경보 전 예정 습격 = 평시 · 비상 근무 · 허기 `< warningHungerBelow`/휴식 0 경계 · 부상 = 모드 불변 · 대피령만 = 평시 · 빈 테이블 · 순수·결정론) · `stage-4 movement`(식사 = 쉬는 걸음 실제 이동량 · 이동 명령 = 뛰기 · 예고 중 식사 = 보통 · 부상 = 같은 뛰기에 감속만 · 허기 경계 1회 전환 · **보강 3 ⓐ 예고 → 진행 틈 없음 · ⓑ 습격 종료 다음 틱 즉시 하향** · 중립 배율 = 이전 속도) | ✅ 커버 (`PR-GAIT` 2단계) |
| `STY-21`/`UX-14` 경보 판정 (`PR-GAIT` 보강 1) | `gait.test.ts` › `isRaidWarningIssued`(감지기 시점 경계 · 레이더 기록 · 다른 습격 id) · `src/ui/combatHud.test.ts` › `PR-GAIT 보강 1` (HUD 판정 = sim 헬퍼) | ✅ 커버 (`PR-GAIT` 2단계 — HUD `raidWarningIssued` = sim 함수 위임) |
| `WLD-30` 걸음 배율 (`PR-GAIT`) | `world.test.ts` › `WLD-30 (PR-GAIT) gait multiplier`(곱 순서 · 중립) · `WLD-30/31 a move order runs 6 tiles …`(도착 틱 = `ceil(6 / (base × run))`) · `gait.test.ts` › 설정 스펙(유일한 고정 — `stroll 0.8 · walk 1.0 · run 1.3`) · `getGaitTilesPerTick` | ✅ 커버 (`PR-GAIT` 2단계) |
| `WLD-141` 뛰기 배율 (`PR-GAIT`) | `musterEstimate.test.ts` › 경로 시간 = `Σ 1 / (base × run × 칸 속도)` · 중립 배율 = 이전 추정 · **M4: 마른 날 ETA와 실제 소집 차이 ≤ 2%** | ✅ 커버 (`PR-GAIT` 2단계) |
| `CMB-37` 적 대칭 뛰기 (`PR-GAIT`) | `combatWorld.test.ts` › `PR-GAIT CMB-37 enemy movement`(접근 진척 = `base × run × 칸 속도` · 중립 = 이전) | ✅ 커버 (`PR-GAIT` 2단계) |
| `WLD-20` PR-W3-0 | `world.test.ts` › `WLD-20 world creation` › `WLD-20 (PR-W3-0) createWorld generates the mountainEast canyon map (layout, canyon meta, colonists at the hatch)` | ✅ 커버 (PR-W3-0 2단계) |
| `WLD-121` PR-W3-0 | `sim15d.test.ts` 스모크 P1~P3 협곡 맵 통과 + `npm run sim:15d` 7시드 × 15일 협곡 맵 0사망 · Save ≤ 200KB (결과 표 PR 본문) | ✅ 통과 (PR-W3-0 2단계: 7/7 시드 0사망 · 최대 Save 65,417 B · 거부 0) |

**`PR-S` S2 (2026-12-14) — `1B`에서 작성할 RED 테스트 (파일 · 이름은 `1B`가 확정):**

| 규칙 ID | 테스트 (예정) | 상태 |
|---|---|---|
| `WLD-154`·`155` | `fortWorld.test.ts`(신규) — 안에서 오르기 = 경계 앞 `climbTicks` 대기 뒤 건넘 · ~~안쪽으로 내려오기 대기 없음 · 바깥으로 내려가기 = `descendTicks` 대기~~ **안쪽으로 내려오기 = `descendTicks` 대기 · 방벽에서 바깥 땅으로 바로 내려가는 길 없음(성문으로 돌아 나감) (2026-12-14 정정)** · 준비 중 사격 안 함(사격 사이클 진행 없음 — **오르기 · 내려오기 둘 다, 오르기 준비가 끝나 방벽 위에 서면 사격 재개 (2026-12-15 정정 2)**) · 내려오기 준비 중 서는 엄폐 유지 · 다른 이동 명령 = 대기 취소 · 바깥에서 오르기 길 없음(성문으로 돌아감) · **경로를 정한 뒤 방벽 완공 → 바깥 면 넘지 않고 성문 경유 재탐색 · 성문 없으면 취소 · 방벽 위 → 바깥 땅 투신 없음 · 대기 중 철거 → 대기 해제 · 사격 멈춤 없음 (독립 검수 반영 2026-12-15, `WLD-154 / MAP-79 a rampart finished or removed on a route already planned` › 5건)** | `1B` |
| `WLD-156` | `fortWorld.test.ts` — ~~발밑 방벽 칸 파괴 → 안쪽 땅(바깥 · 성문으로 새지 않음) · 피해 없음 · 작업 취소~~ **발밑 방벽 칸 파괴 → 그 자리 · 피해 없음 · 작업 유지 · 대기만 지움 (2026-12-14 정정)** · 성문 칸 파괴는 그대로 · 업그레이드 청사진 취소 환급 | `1B` |
| `WLD-157` | `fortWorld.test.ts` — `placeBlueprints` `outward` 전달 · `upgradeStructures` 놓기 · 거부 이벤트 · **강철 업그레이드 = `baseDefense` 연구 가드 (2026-12-14 정정)** | `1B` |
| `WLD-73` 개정 | `fortWorld.test.ts` — `nav.exitBlocked` 파생 · 성문 없는 고리 밖 정착민은 안쪽 일을 후보로 보지 않음(`WLD-153`) | `1B` |
| `WLD-98` | `saveV13.test.ts`(신규) — v13 왕복 · `facingByTile` · `edgeWait` 보존 · 버전이 다르면(12 · 14) `saveVersionMismatch` · 성채 검사(`invalidSave`) · **없어졌거나 모르는 종류(옛 `firingPlatform`)의 구조물 · 청사진 · 설비 → `invalidSave` (독립 검수 반영 2026-12-15)** · 예산 / `src/save` 오류 키 · UI 안내(`useSaveSlots` 경로) | `1B` |
| `WLD-140` 개정 | `raidPreset.test.ts` — 나무 방벽 2칸 닫힌 고리 · 동쪽 성문 2×2 · 바깥 방향(바깥 줄 바깥 면 · 성문 동쪽) · 진형 자리 = 동쪽 바깥 줄 · 사격 단상 없음 · v13 왕복 | `1B` |

**`PR-AC` (2026-12-15) — `1B` 테스트 (2단계 구현 뒤 통과):**

| 규칙 ID | 테스트 | 상태 |
|---|---|---|
| `WLD-158` ① | `autoClearWorld.test.ts`(신규) › 나무 칸 벽 청사진 → 자동 벌목 → 목재 `tree.harvest.yield.wood` → 그 뒤 건설 완료 · 식물이 남은 동안 `build` 후보 없음(투입은 진행) | ✅ 통과 |
| `WLD-158` ② | `autoClearWorld.test.ts` › 익은 덤불 → 열매 `forage.amount` + 덤불 제거 · 안 익은 덤불 → 열매 없이 제거 · 두 경우 `berryRegrowByTile` 항목 없음 | ✅ 통과 |
| `WLD-158` ③ | `autoClearWorld.test.ts` › 청사진 취소 → 자동 지정만 회수 · 사람 벌목 유지 · 회수 지정을 잡은 작업 취소 · Undo도 같음 | ✅ 통과 |
| `WLD-12`·`53`·`158` ④ | `autoClearWorld.test.ts` › 바위 · 광맥 칸 명령 → 여전히 `blueprintRejected` / `buildingRejected` `naturalObject` | ✅ 통과 |
| `WLD-98` | `saveV13.test.ts` › `autoClear` 왕복 보존 · `autoClear`가 `true`가 아니면 `invalidSave` | ✅ 통과 |
| `WLD-152`·`158` ③ (검수 수정) | `autoClearWorld.test.ts` › 나무 위 지붕 청사진의 유일한 받침 벽이 사라짐 → 지붕 청사진 취소 · 자동 벌목 회수 · 그 벌목 작업 취소(예약 없음) | ✅ 통과 (검수 수정) |
| `MAP-82` ⑦ · `UX-10` (검수 수정) | `ui/targets.test.ts` › 청사진 아래 나무 · 덤불의 대상 시트 `[취소]` = `cancelBlueprints` + `cancelDesignations`(월드에 적용하면 청사진 · 지정 모두 없음), 청사진 없는 식물 · 바위 · 잔해 아래 청사진은 지정만 취소 | ✅ 통과 (검수 수정) |

**개편 R1 (2026-12-16) — `1B` RED 테스트 (2단계 구현 뒤 통과):**

| 규칙 ID | 테스트 | 상태 |
|---|---|---|
| `WLD-170` · 불변식 ① | `healthWorld.test.ts`(신규) › `LIFE_STATES` = 2종 · 큰 디버그 피해 → 행동불능(`hpDepleted`·`injury`) · `hp = minHp` · 명단 유지 · 방치 출혈 → `−100`에서 멈춤 · 굶주림/저체온/열사병/탈진 문턱 → 행동불능(원인 키 `food > temp > injury`) · 래치 · 기상 무이벤트 | `1B` RED |
| 불변식 ② | `healthWorld.test.ts` › 출혈 중 HP 매 틱 감소(회복 0) · 침대 위 다운 출혈 = `출혈 / tph`만 감소 · 지혈 뒤 회복 재개 · 열 피해는 출혈 불변 | `1B` RED |
| `WLD-172` · 불변식 ③ | `healthWorld.test.ts` › 경계 넘는 물리 피해 = `applyDamage`(정착민 방어구 칸 · `combat` 추첨 1회)와 같은 중상 · 열 → `deepBurn` · 경계 안쪽 피해 = 태그 없음 · `unknownColonist` 무추첨 · 출혈 DoT로는 태그 없음 · 기존 태그 유지 | `1B` RED |
| `WLD-171` · 불변식 ④ | `healthWorld.test.ts` › 한 틱 전원 다운 → `colonistIncapacitated × n` 뒤 `colonyDefeated` 1건 · `paused` 불변 · 코어 계속 · 1명 남으면 패배 없음 · 이미 패배한 세이브 = 새 이벤트 없음 · 적은 행동불능 정착민을 쏘지 않음 | `1B` RED |
| `WLD-173` | `healthWorld.test.ts` › 지혈 = 출혈 0 · `medicineBonus = 레벨 × 0.03` · 자기 지혈 없음 · Stabilize Here(현장 지혈 → 이송) · 순서 ①→③ · ②→③ | `1B` RED (옛 `combatWorld.test.ts` `WLD-137 emergency medicine` 대체) |
| `WLD-174` | `healthWorld.test.ts` › `getWorkSpeed`·`getWorkSpeedWithModifiers`·`getMoveSpeed` 새 시그니처 · 다운 침대 `4/h` · 바닥 `max(활동, 1)` · 중상 시 바닥 `1` · 지혈 보너스 배율 · 깨어 있는 활동 회복 `2/h`(중상이면 0) | `1B` RED |
| `WLD-175` | `healthWorld.test.ts` › 현재 모양 왕복 · R0 5부위 건강 · 빠진 필드 · `hp` null/문자 · `severeInjury` 범위 밖 · `lifeById 'dead'` · 적 R0 건강 → `invalidSave` | `1B` RED |
| `WLD-177` | `sim15d.test.ts` › `active`·`incapacitations`·`zeroIncapacitations` · 식량/무드 분모 전원 · `… keeps running after a colony defeat` · 전원 다운 정책도 끝까지 · 요약 `totalIncapacitations` | `1B` RED |

## 10. 미결 사항

| 항목 | 요약 | 영향 규칙 |
|---|---|---|
| `[T]` 초기값 | 시작 창고량·운반 용량·기본 우선순위 — 디렉터 확정 대기 (시작 스킬 범위는 W2-3 `AI-31`로 대체) | `WLD-44`, `WLD-90` |
| ~~`OQ-126`~~ | ✅ 결정(2026-12-02) · W2-2 반영 — 묶음 상한 75/75/10/20, 해치 낮음 + 가상 8칸, 필터 거부 = 우선순위 0, 적치→적치 쿨다운 15/60틱 (`WLD-100`~`105`) | `WLD-91`, `WLD-92`, `WLD-102`~`105`, `MAP-60`·`62` |
| 장기 시나리오 회귀 (W2-2) | 욕구 구현 후 기존 장시간 시나리오(1주차 통합·W2-1 전력)에서 식사·수면이 작업을 선점해 완료 시점이 늦어질 수 있음 — 2단계에서 시작 보존식·정책 기본값으로 조정하고 기대값 변경 시 근거를 PR에 기록 | `WLD-110`, `scenario.test.ts` |
| `causeId` 생산자 | W2-0은 필드만 — 원인 사슬을 붙이는 첫 도메인은 `W2-1`(정전 → 설비 정지) | `WLD-18` |
| PR-W3-0 시나리오 회귀 | 새 월드 = 협곡 맵 — 시드 기반 시나리오(`scenario.test.ts`)·스모크 벤치의 위치·완료 시점 기대값이 바뀔 수 있다. 2단계에서 근거를 PR에 기록 | `WLD-20`, `WLD-121`, [`map.md`](map.md) `MAP-04` |
| Save v10 예산 | 협곡 맵의 RLE run 증가(추정 +10KB) 실측 — 200KB 초과 시 디렉터 결정 | `WLD-95`, `WLD-81` |
| `PR-W3-2A` 해석 확인 | ~~잔해 습격 종료 일괄 소멸~~(✅ 디렉터 2026-12-09: 잔해 유지 · 비전투 수동 철거) · 쉘터 키트 소급 없음 · 정문 지정 시점 검증 · 복장 = 연구 해금 장비(아이템 아님) · 자기 지혈 없음 · `shotResolved` 기록장 제외 — 디렉터 확인 대기 | `WLD-96`·`131`·`133`·`134`·`137`·`138` |
| `PR-W3-2A` `[T]` 초기값 | 쉘터 키트 직물 20 · 환복 20틱 · 지혈 30틱(✅ 디렉터 2026-12-09 현행 유지) · 연막 칸 1 · ~~전리품~~(✅ 디렉터 2026-12-09 직물 차등) — [`OQ-334`](OPEN_QUESTIONS.md#oq-334) | `WLD-90`·`131`·`134`·`137` |
| `PR-W3-2A` 시나리오 회귀 | ✅ **2단계 결정 (2026-12-09):** 습격이 장시간 시나리오에 실제로 끼어든다(1주차 시나리오 시드 7이 40,000틱 안에 방을 못 지음 · AI-21 수면 테스트에서 2일차 사수가 잠든 정착민을 쏨 · 뷰포트 감사의 8일 굶주림 시나리오에서 정착민 전멸). 처리: `scenario.test.ts`는 `raids.enabled = false` 설정, `aiWorld.test.ts` AI-21은 평온 스토리텔러 픽스처 `withoutRaids`(첫 습격 소비 처리), 뷰포트 감사는 앱 개발용 쿼리 `?raids=0`(`sessionSimConfig` — 플레이어 기본값은 습격 켬). 기대값 자체는 바꾸지 않았다 | `WLD-136`, `STY-02` |
| ~~작업 우선순위 변경 명령~~ | ✅ W2-3 `setWorkPriority`(`AI-10`)로 반영. 작업 자동 최적화는 4주차(2026-12-02 2주차 절단선) | `WLD-12`, `WLD-42` |
| ~~[`OQ-127`](OPEN_QUESTIONS.md#oq-127)~~ (W2-4) | ✅ 결정(W2-4 `1B`) — `WLD-12`에 `setBillMode`·`moveBill` 추가(Save 불변) | `WLD-12`, [`research.md`](research.md) `RES-41` |
| W2-4 시나리오 회귀 | 식탁 이동(계획 단위 일괄 집기)·연구 작업 세션이 기존 장시간 시나리오의 식사·작업 시점을 바꿀 수 있다 — 2단계에서 기대값 변경 시 근거를 PR에 기록 | `WLD-113`·`114`, `scenario.test.ts` |
| W2-3 시나리오 회귀 | 일과 슬롯(작업 슬롯 수면 억제·오락 슬롯 휴식)과 새 시작 스킬이 기존 장시간 시나리오의 완료 시점을 바꿀 수 있다 — 2단계에서 기대값 변경 시 근거를 PR에 기록 | `AI-01`~`05`, `WLD-20`, `scenario.test.ts` |
| `PR-GAIT` 시나리오 회귀 | 이동 명령·소집·지혈·이송·습격 중 이동은 빨라지고(×1.3) 평시 식사·수면 이동은 느려진다(×0.8) — 도착 틱·식사 시점·전투 시나리오 기대값이 바뀔 수 있다. 기대값은 config에서 유도하도록 고치고, 바뀐 수치의 근거를 PR에 기록 — **2단계 결과: `1B`에서 고친 테스트 말고 기존 시나리오 테스트는 하나도 깨지지 않았다**(전체 GREEN), 바뀐 출하 수치는 벤치 기준선 `kpi.tempoBaseline` 1건(M1 재고정) | `WLD-30`·`142`, `combatWorld.test.ts`, `scenario.test.ts` |
| (`PR-R`) 해석 확인 | 문 = 적 차단(`MAP-74`) · 구조물 수리 = 자동 · 건설 일 · 재료 없음 · ×2 · 습격 중 정지 · 지붕 정리 = 첫 틱 재계산 · 적 목표 칸 = 해치 이웃 중 적 격자 통행 가능 칸 · 개편 전 세이브 거부는 S4 — 디렉터 확인 없이 진행(`OQ-336` 추가 결정 A-5), PR 본문 해석 목록 | `WLD-97`·`150`~`153`, `MAP-74` |
| (`PR-R`) 시나리오 회귀 | 문이 적을 막고 적이 구조물을 부수므로 습격 시나리오(`combatWorld` · 프리셋 · 습격이 끼어드는 장시간 시나리오)의 기대값이 바뀔 수 있다 — 2단계에서 근거를 PR에 기록. 1층 벤치(`sim:15d`)는 습격을 끄므로 불변 예상 | `WLD-132`·`140`, `CMB-47` |
| 뛰기 배율 최종값 (`OQ-335`) | `[T 1.3]` 임시 — `1.25`와의 선택은 길 B 3차 속도 비교 GIF · W2 실기 · 2층 벤치(`BALANCE_BENCH` 걸음 모드 측정) 뒤 디렉터 결정 | `WLD-30`, `CMB-37`, `BNC-20` |

---

## 11. 개편 R6 — 대피 2단 갱신 · 스펠/엄폐/지혈 Command · 세이브 (2026-12-18)

> 근거: blueprint `PR-R6`, SSOT Q5-3 · Q8-2 · Q9-2 · Q12-2.

- **`WLD-220` Command 추가** — `activateSpell { kind, aim }` · `setColonistCover { colonistId, covered }` · `startSelfTend { colonistId }`. 거부 사유: `noPoweredFortification` · `invalidAim` · `notOnRampart` · `notBleeding`(기존 `coolingDown` · `insufficientEnergy` · `unknownColonist` · `colonistUnavailable` · `outOfBounds` 재사용).
- **`WLD-221` 대피령 2단 갱신** — `rebuildDerivedCaches`(2단계)는 `map.dirtyFlags.safeZone`이 켜진 틱에 `refreshShelterZone(world.shelter, buildOrdersGrid(map, config))`를 호출한다(대피령 활성 여부 무관). 방벽/성문 완공·파괴·업그레이드가 `safeZone` 깃발을 켜므로 돌파 틱에 즉시 실내 폴백으로 바뀐다. `buildOrdersGrid`는 `fortifications`와 `hatchIndex`를 채운다.
- **`WLD-222` 스펠 Command** — `activateSpell`은 `activateSpell`(combat) 순수 함수에 `world.map` · `world.combat.spellReadyAtTick` · 적 스냅샷(`health` · `healthConfig` · `tags` · `stunned/slowed/disruptedUntilTick`) · `world.combat.reinforceFields`를 넘긴다. 결과로 `buildingsById`(방전) · `spellReadyAtTick` · 적 갱신 · `reinforceFields` · `baseSupportUsed` 이벤트를 반영한다. `activateBaseSupport`(기존 weak/strong)는 호환 경로로 유지한다.
- **`WLD-223` 엄폐 Command** — `setColonistCover`: `unknownColonist` → `colonistUnavailable`(행동불능) → `notOnRampart`(covered true인데 현재 타일이 완공 방벽이 아님). 값이 같으면 같은 월드. 방벽을 벗어난 정착민의 `coveredById`는 3단계에서 false로 정리한다.
- **`WLD-224` 지혈 Command** — `startSelfTend`: `unknownColonist` → `colonistUnavailable` → `notBleeding`(출혈 0). 이미 진행 중이면 같은 월드. `selfTendById[id]`에 시작·완료 틱과 `postureCovered`(현재 `coveredById`)를 저장한다.
- **`WLD-225` 4단계 지혈 진행** — 사격 단계 전에 `advanceSelfTend`: 행동불능이거나 출혈이 0이면 상태 삭제. `tick >= completeAtTick`이면 `tendWounds(health, medicineLevel, config.health)` · `trainMedicine(..., 'selfTend', config)` · 상태 삭제. 지혈 중인 정착민은 사격하지 않는다.
- **`WLD-226` 적 상태** — 적 스폰 시 `stunnedUntilTick: 0` · `slowedUntilTick: 0`. 기절 중에는 3단계 이동·압박 진행과 4단계 사격을 건너뛴다. **이번 틱 앞 단계(1단계 스펠 등)에서 이미 죽은 적(`evaluateHealth(...).alive === false`)도 3단계 이동·구조물 공격을 건너뛴다**(5단계에서 제거 — 독립 검수 B-4). 3단계 적 FSM의 표적 칸 목록에서 숨은 정착민(`isColonistHidden`)을 뺀다(`CMB-90`). 슬로우 중 이동 진척은 `× (1 − slowPenalty)`(스펠별 설정). 기존 테스트 픽스처는 두 필드가 없어도 0으로 읽는다.
- **`WLD-227` 긴급 보강 역장** — 적 구조물 공격(`attackStructure`)은 현재 틱에 유효한 역장이 공격 타일을 덮으면 `plan.damage × min(structureDamageMultiplier)`로 `damageStructureAt`을 호출한다. 5단계에서 `tick >= expiresAtTick`인 역장을 제거한다.
- **`WLD-228` 세이브 검사** — `validateCombatWorldSave`가 `spellReadyAtTick`(3종 정수) · `reinforceFields`(배열, 각 항목 타일 배열·만료 정수·배율 유한수) · `coveredById`(정착민별 불리언) · `selfTendById`(희소, 키는 정착민 id, 값은 시작/완료 정수·불리언)를 검증한다. `WorldEnemy`의 `stunnedUntilTick`/`slowedUntilTick`은 있을 때만 정수 검증한다. 새 필드는 Save v1에 그대로 직렬화된다(클린 리셋, 마이그레이션 없음).
- **`WLD-229` 화면 상태 경고** — `citadelGateWarningChip(world, config)`는 `WLD-230` 캐시의 `citadelSealedWithoutGate`이면 노란 경고 칩을 반환한다(매 렌더 전체 맵 BFS 금지 — `ARCH-09`, 독립 검수 B-6).
- **`WLD-230` 파생 성채 캐시 `fortCache` (2026-12-18, 독립 검수 B-6)** — `{ poweredTiles, poweredRampartTiles, citadelSealed, citadelSealedWithoutGate }`(`PWR-80` 발사 플랫폼 + 방벽만 + `ORD-80` 두 값). `createWorld` · `deserializeSave` · 습격 프리셋에서 만들고, 2단계 `rebuildDerivedCaches`에서 `dirtyFlags.power` 또는 `safeZone`이 켜진 틱에 다시 만든다. 세이브하지 않는다(`serializeWorld`가 뺀다). 읽기는 `getFortDerived(world, config)` 하나로 한다: 캐시가 있고 두 깃발이 꺼져 있으면 그대로(O(1)), 손으로 만든 테스트 월드처럼 캐시가 없거나 맵 변경이 다음 2단계 재계산을 기다리는 중이면 그 자리에서 계산한다. UI(스펠 카드 상태·조준 미리보기·조준 명령·성문 칩)와 `activateSpell` Command(월드의 `powerGrid`를 넘김, 깃발이 켜져 있을 때만 재계산)는 이 캐시를 쓴다.
- **`WLD-231` 습격 프리셋 배선 (독립 검수 B-1)** — `RAID_PRESET_CONFIG.defense.wires`(해치 기준 오프셋) 칸에 전선을 깔아 기지 벽(축전기 망)과 방벽 고리를 잇는다. 그래서 프리셋 고리는 `PWR-80` 발사 플랫폼이다.

---

## 12. 개편 R7 — 1막 종료 목표(`oldWorldRelay` 3파) · 24h 예고/레이더 · 4방위 · 합류(3→8명) · 드론 상단 · 출고 전용 상자 (2026-12-18)

> 근거: [`pocket_rim_overhaul_lock.md`](../pocket_rim_overhaul_lock.md) Q10-1 · Q10-2 · Q11-1 · Q11-2, [`pocket_rim_v2_architecture_blueprint.md`](../pocket_rim_v2_architecture_blueprint.md) §4-3 `PR-R7`, 드라이브 마스터 기획서 v2.0 §4-3-4(상단 가격·사재기 차단 수치), 스토리텔러 [`storyteller.md`](storyteller.md) §4-5 `STY-70`~`7A`, 공성 병기 [`combat.md`](combat.md) §12, 설비 [`map.md`](map.md) §4-14, 전력 [`power.md`](power.md) §12. DAG의 파일 이름(`relay.ts` · `caravan.ts` · `recruitment.ts` · `supply.ts`)을 따른다.

### 12-1. 구시대 중계기 (`relay.ts`, `WLD-240`~`245`)

- **`WLD-240` 상태** — `WorldState.relay: { activatedTick: number | null; progressTicks: number; completedTick: number | null }`(저장). 새 월드 `{ null, 0, null }`. 진행 목표 = `relay.progressHours [F 60] × ticksPerGameHour`(= 22,500틱).
- **`WLD-241` `[가동]` Command `activateRelay { buildingId }`** — 거부: `unknownBuilding`(없음 · `latchActivation` 설비 아님 · 미완공) → `relayAlreadyActive`(`activatedTick ≠ null`). 성공: 그 설비 `enabled = true`, `activatedTick = tick`, 같은 틱 전력 1회 강제 평가(기존 설비 켜기와 같은 경로), 이벤트 `relayActivated { buildingId }`.
- **`WLD-242` 가동 래치** — `activatedTick ≠ null`이면 `latchActivation` 설비에 대한 `setBuildingEnabled(false)` · 철거(demolish) · 해체 지정 · `[이설]`은 `relayLatched`로 거부한다. 가동 전 `setBuildingEnabled(true)`는 `relayNotActivated`로 거부한다(켜기 = `[가동]`뿐). 래치 뒤 새로 완공된 `latchActivation` 설비는 곧바로 켜진다(파괴 뒤 재건 — 래치는 월드에 남는다).
- **`WLD-243` 진행도** — 5단계(전투 결과 뒤, 스토리텔러 앞) 매 틱: `activatedTick ≠ null ∧ completedTick = null`이고 전력 슬롯 `powered = true`인 `latchActivation` 설비가 1기 이상이면 `progressTicks = min(목표, progressTicks + 1)`. 그 밖에는 그대로(역행 없음).
- **`WLD-244` 1막 완료** — 같은 5단계에서 `activatedTick ≠ null ∧ completedTick = null ∧ progressTicks ≥ 목표 ∧ combat.enemies.length = 0`∧ **정규 웨이브(1~3파 — `storyteller.relay.waves.length`)가 모두 개시됨**(`relayWavesLaunched = relayWavesComposed − (plannedRaid?.relayWave ≠ null ? 1 : 0) ≥ 3`)이면 `completedTick = tick`, 이벤트 `act1Completed { tick }`(2막 개방 신호 — 2막 내용은 2막 1A). 접속 100 % · 3파 격퇴(잔존 적 0)의 논리곱으로만 판정한다(DAG ③-2, SSOT Q10-1 "60h 3파 연속 지구전 격퇴 + 접속 100% 도달"). 습격이 꺼진 설정(`raids.enabled = false` — 개발·감사 세션)에서는 웨이브가 오지 않으므로 웨이브 조건을 건너뛴다. (R7 독립 검수 B1: 전력이 끊기지 않으면 진행도가 3파 도착 1틱 전에 차서 3파 없이 완료되던 문제 수정.)
- **`WLD-245` 스토리텔러 연결** — `runStorytellerHour` 입력에 `relay: { activatedTick, completedTick }`(`STY-76`). 중계기 웨이브는 일반 습격과 같은 경로(`STY-50` 개시 · `WLD-131` 생성)로 온다.

### 12-2. 4방위 스폰 · 24h 예고 2단 (`WLD-246`~`249`)

- **`WLD-246` 방향별 스폰 칸 `listRaidSpawnTilesForDirection(map, config, dir)`** — 북 = `y = 0` 줄 전체, 남 = `y = H − 1` 줄 전체, 서 = `x = 0`(`0 < y < H − 1`), 동 = `x = W − 1`(`0 < y < H − 1`) 중 통행 가능 칸을, 그 변의 가운데(북·남 `|x − (W − 1)/2|`, 서·동 `|y − (H − 1)/2|`)에서 가까운 순(동률 타일 인덱스 오름)으로 정렬한다. 통행 가능 칸이 없으면 기존 `listRaidSpawnTiles`(모든 가장자리)로 대신한다.
- **`WLD-247` 개시 배치** — `k`번째 적의 방향 = `plan.directions[k mod d]`(`d` = 방향 수), 칸 = 그 방향 목록의 `⌊k / d⌋ mod n`번째. (R7 전: 모든 가장자리 오름차순의 `k mod n` — 늘 북서쪽 모서리에서 출발하던 문제를 함께 고친다.) 퇴각 출구·`combatNav.spawnTiles`는 모든 가장자리 그대로다.
- **`WLD-248` 주공 지점** — `getRaidMainAttackTiles(world, config)` = 계획된 습격의 방향마다 `WLD-246` 목록의 첫 칸(변의 가운데). 레이더 스캔(`STY-74` `scan`)일 때만 UI가 맵 표식으로 그린다.
- **`WLD-249` 예고 발행 (개정 `STY-21`)** — `tick = plan.radarWarningTick`(24h 전 또는 조성 틱)에 `raidWarning` 1건: 그 틱에 동작 중인 경보 레이더가 있으면 `source: 'radar'`, 없으면 `source: 'sign'`(새 값 — 징후). 감지기 예고(`source: 'detector'`)는 그대로. 화면 노출은 `getRaidIntel(plan, tick, isAlarmRadarOperating(world))`(`STY-74`)로 매 프레임 파생한다(늦게 지은 레이더도 즉시 스캔).
  - 습격 프리셋(`WLD-140`)의 계획 습격은 `directions: ['north']`(북쪽 방어선과 맞춤 — 운영 메모 "R7 4방위 도입 때 전투 프리셋 방향 정합성").

### 12-3. 정착민 합류 3→8명 (`recruitment.ts`, `WLD-250`~`256`)

- **`WLD-250` 상태** — `WorldState.recruitment: { fixedJoined: boolean; nextJoinTick: number | null; closed: boolean }`(저장). 새 월드 `{ false, null, false }`.
- **`WLD-251` 초반 고정 합류자** — `storyteller` 매시 버킷(5단계)에서 `fixedJoined = false ∧ closed = false ∧ 습격 진행 중 아님 ∧` 달력이 `recruitment.fixedJoiner.day [T 3]`일차 `hour [T 9]`시 이상이면 1명 합류(`WLD-254`). 프로필 = `generateColonistProfile`(`storyteller` 스트림) 뒤 보정: **제작(`crafting`) 재능이 `none`이면 `passion`(★)으로**, 제작 레벨 = `max(레벨, fixedJoiner.minCraftingLevel [F 4])`(재능 상한 안), **결함 슬롯 `flawTraitId = null`**(결격/부정 특성 제외). 합류 뒤 `fixedJoined = true`, `nextJoinTick`을 `WLD-252`로 정한다.
  - 원문: SSOT Q11-1 "초반 고정 합류자 1명(`제작★ Lv4+`, 결격/부정 특성 제외)".
- **`WLD-252` 트랙 C 간격 (Population Intent — 인원 반비례)** — 합류 직후 `nextJoinTick = tick + ⌊days × ticksPerGameDay⌋`, `days = minDays + f × (2 × mtb(n) − 2 × minDays)`, `mtb(n) = recruitment.baseMtbDays [T 4] × n / recruitment.startColonists [F 3]`(`n` = 합류 뒤 인원), `minDays [T 2]`, `f` = `storyteller` `nextFloat` 1회. 인원이 늘수록 간격이 길어진다(3명 평균 4일 → 7명 평균 ≈ 9.3일).
- **`WLD-253` 트랙 C 합류** — 매시 버킷에서 `fixedJoined = true ∧ closed = false ∧ nextJoinTick ≠ null ∧ tick ≥ nextJoinTick ∧ 습격 진행 중 아님`이면 1명 합류. 종류: `nextChance(recruitment.survivorChance [T 0.35])` 성공 = **부상 생존자**(HP = `recruitment.survivorHp [T −10]`, 출혈 0 → 행동불능 — 의료 담당이 구조·간호해야 회복, `HLT`/`AI` 기존 규칙), 실패 = **방랑자**(건강). 프로필은 보정 없이 생성.
  - 원문: SSOT Q11-1 "트랙 C 인원 반비례(`Population Intent`) 랜덤 평화 합류(방랑자 합류 · 부상 생존자 구조 수락)".
- **`WLD-254` 합류 실행** — 도착 칸 = `listRaidSpawnTilesForDirection(..., RAID_DIRECTIONS[nextInt(0, 3)])`의 첫 칸(그 변의 가운데). `spawnColonist`(`WLD-21`)로 추가하고 `colonistJoined { colonistId, kind: 'fixed' | 'wanderer' | 'survivor', x, y }` 이벤트. 사기·정책·작업표 기본값은 기존 `spawnColonist` 그대로.
- **`WLD-255` 8명 상한 래치** — 합류 뒤 인원이 `recruitment.cap [F 8]` 이상이면 `closed = true`, `nextJoinTick = null`. 한 번 닫히면 다시 열리지 않는다(DAG ③-3 — 인원이 줄어도 재활성화 없음).
- **`WLD-256` 난수 순서** — 모두 `storyteller` 스트림: (트랙 C만) 생존자 확률 → 방향 → 프로필 생성 추첨들 → 다음 간격 `f`.

### 12-4. 1막 유랑 상단 · 연합 긴급 특송 (`caravan.ts`, `WLD-260`~`266`)

- **`WLD-260` 상태** — `WorldState.caravan: { nextVisitTick: number | null; visit: CaravanVisit | null; visitsCompleted: number }` · `WorldState.credits: number`(크레딧, 저장, 정수 `≥ 0`). `CaravanVisit = { seq, arrivedTick, departTick, stock, buyPrice, sellPrice }`(품목별 정수 표). 새 월드 `{ null, null, 0 }`, 크레딧 `caravan.startCredits [T 60]`.
- **`WLD-261` 첫 방문 예약** — 매시 버킷에서 `visitsCompleted = 0 ∧ visit = null ∧ nextVisitTick = null ∧` 일차 `≥ caravan.firstVisit.fromDay [F 6]`이면 `nextVisitTick = fromDay일차 00:00 + ⌊f × (toDay [F 7] − fromDay + 1) × ticksPerGameDay⌋`(6~7일차), 이미 지났으면 `tick`으로 자른다.
- **`WLD-262` 도착 (12h 정박)** — `visit = null ∧ tick ≥ nextVisitTick`인 버킷: `visit = { seq: visitsCompleted + 1, arrivedTick: tick, departTick: tick + caravan.dockHours [F 12] × ticksPerGameHour, stock: caravan.stock(표 그대로 — 직물 매 방문 100% 포함), … }`, `nextVisitTick = null`, 이벤트 `caravanArrived { seq, departTick }`. **가격(사재기 차단):** 품목마다(설정 표 순서) `buyVar`·`sellVar` = `[R 0.85~1.15 · 균등 · storyteller]` 각 1회, 그다음 특가 품목 1개(`nextInt`) · 고가 매입 품목 1개(`nextInt`). 구매가 = `ceil(기준가 × (특가 ? caravan.specialBuyRatio [F 0.75] : buyVar))`, 판매가 = `max(1, floor(기준가 × caravan.sellRatio [F 0.55] × (고가 매입 ? caravan.highSellRatio [F 1.3] : sellVar)))`. 귀결: 최저 구매가 `0.75` > 최고 판매가 `0.715`(기준가 대비) — 같은 방문 안에서 사서 되파는 차익 0.
  - 원문: 마스터 기획서 v2.0 §4-3-4 "플레이어 판매가 기준가 55%, 품목 ±15% 변동 + 거점 태그(특가 −25% / 고가 매입 +30%)로 0.75 > 0.715 차익 사재기 차단".
- **`WLD-263` 출발 · 다음 방문** — `visit ≠ null ∧ tick ≥ departTick`: `visit = null`, `visitsCompleted + 1`, `nextVisitTick = tick + ⌊min(caravan.maxDays [F 8], minDays [F 3.5] + f × (2 × mtbDays [T 5.5] − 2 × minDays)) × ticksPerGameDay⌋`, 이벤트 `caravanDeparted { seq }`.
- **`WLD-264` 거래 Command `tradeCaravan { buy, sell }`** (품목 → 정수 개수) — 거부 순서: `noCaravan`(`visit = null`) → `invalidTrade`(정수 아님 · 음수 · 합계 0 · 품목 표(`ITEM_KIND_IDS`)에 없는 키 · 그 방문 가격표의 자기 키가 아닌 품목 — `constructor` 같은 프로토타입 키 포함) → `outOfStock`(구매 > 재고) → `notEnoughItems`(판매 > 해치 `storage` 재고 — 판매는 해치 재고에서만) → `notEnoughCredits`(`credits + Σ판매 − Σ구매 < 0`). 성공(원자적): 해치에서 판매분을 빼고, 크레딧을 정산하고, 재고를 줄이고, 구매분을 배달한다(`WLD-266`). 이벤트 `caravanDroneDispatched { seq, bought, sold, crateTile }`(연출은 렌더가 `env.timeMs`로 재생 — DAG ④-2).
- **`WLD-265` 연합 긴급 특송 Command `orderEmergencyPod { buy }`** — 쓸 수 있음 = `relay.activatedTick ≠ null`(중계기 가동 중 상시). 구매 전용, 품목 = `caravan.pod.items`(재고 제한 없음), 값 = `Σ ceil(기준가 × caravan.pod.markup [T 1.45]) × 개수 + caravan.pod.fee [T 25]`(1회 고정 배달료). 거부: `podUnavailable` → `invalidTrade` → `notEnoughCredits`. 성공: 정산 + 배달(`WLD-266`) + 이벤트 `emergencyPodDropped { bought, crateTile }`. (재고 보충 3~5일 · 정화 분진 폭풍 차단은 2막.)
  - 원문: SSOT Q11-2 "2막 `[연합 긴급 특송]`(중계기 가동 중 상시 이용 · 구매 전용 · 고정 배달료 + `1.4~1.5배` 할증)".
- **`WLD-266` 배달** — 품목마다(품목 표 `ITEM_KIND_IDS` 순서 — 입력 줄을 채운 순서가 아님) `hatchRoomFor`(`WLD-102`)만큼 해치 `storage`에 넣고(부패 품목 신선도 1), 넘치는 양은 해치 앞 칸의 출고 전용 상자(`WLD-271`)로 보낸다.

### 12-5. 출고 전용 보급/전리품 상자 (`supply.ts`, `WLD-270`~`273`)

- **`WLD-270` 표현** — 지면 아이템 `GroundItem.inCrate?: true`. 칸 `T`의 상자 = `T`에 있는 `inCrate` 아이템 묶음(파생 — `listSupplyCrates(world)`가 칸 오름차순으로 `{ tile, items }`를 돌려준다). 세이브는 `inCrate`가 있으면 `true`만 허용한다.
- **`WLD-271` 생성** — ① 적 사망 전리품(`WLD-131`)은 바닥 더미 대신 그 칸의 상자 아이템으로 생긴다 ② 거래·특송의 해치 초과분은 **해치 앞 칸**의 상자로 간다. 해치 앞 칸 = 해치의 4이웃을 아래 → 오른쪽 → 왼쪽 → 위 순서로 보아 처음 만나는 정착민 통행 가능 칸 중 구조물(랙·문·벽 등)과 건물이 없는 칸(없으면 해치 칸 — R7 독립 검수 B3: 랙 칸에 상자가 생기면 랙 재고가 되던 문제). 같은 칸에 상자가 이미 있으면 그 상자에 더해진다(같은 칸 = 같은 상자).
- **`WLD-272` 출고 전용** — 상자 아이템은 지면 아이템과 똑같이 `SupplySource`(`kind: 'item'`)로 꺼내 운반된다. `HaulDestination`에는 아이템 종류가 없고, `dropItem`은 `inCrate`를 붙이지 않으며, `WLD-271` 밖에서 `inCrate`를 새로 붙이는 경로는 없다 — **넣기(입고) 불가**(DAG ③-4).
- **`WLD-273` 자동 소멸 · 부패** — 상자는 아이템 묶음에서 파생되므로 마지막 아이템이 빠지는 틱에 사라진다(별도 상태 없음). 상자 안 부패 품목은 냉동 랙 밖과 같은 상온 1× 부패(`FOOD` 2진 규칙)다. **상자 묶음은 어느 칸에 놓여도 바닥 더미로 본다**(R7 독립 검수 B3 — 전리품이 랙 칸에서 생기는 경우까지): 랙 재고(`storageRackStacks`)에 들지 않고, 냉동 랙 위여도 냉장 판정을 받지 않고(`isTileCooled` 무시), 운반 출발 순위는 바닥 순위(`getItemStorageRank`)이며, 랙에 내려놓는 운반이 상자 묶음에 합쳐지지 않는다(`WLD-272` 입고 불가 유지).

### 12-6. 화면 최소 틀 (`UX-04` · `UX-05` · `UX-10` · `UX-13`, R7 2단계)

- 경보 배너: `STY-74` `sign` = 방향 화살표 + "하루 안"(적 수·남은 시간 없음 — **남은 시간 링도 고정**, 감지기 경보 뒤에는 감지기 구간만 줄어듦), `scan` = 기존(남은 시간 · 적 수) + 방향. 주공 지점 표식(`WLD-248`)은 `scan`일 때만. 전투 화면 상단 띠(경보 단계 소집)·전투 준비 시트·중계기 패널의 다음 웨이브 초도 같은 규칙(`raidWarningView` 하나를 읽음 — R7 독립 검수 B2).
- 중계기: 설비 정보 패널에 `[가동]`(가동 전) / 진행도 % · 다음 웨이브까지(가동 중 — 레이더 스캔 또는 감지기 경보 뒤에만) · `[특송]`(가동 중 — 교역 시트를 연다, 상단이 없으면 특송 줄만) / 완료. 가동 중에는 원인 칩 열에 중계기 칩(진행도).
- 상단: 정박 중 원인 칩(남은 시간) → 탭 = 교역 시트(품목 행: 재고 · 구매가 · 판매가 · 해치 재고 · `[−][+]` 살 것/팔 것 · 크레딧 합계 · `[거래]`). 중계기 가동 중이면 같은 시트에 특송 탭.
- 합류·1막 완료·상단 도착/출발은 기존 알림(토스트) 경로.

### 12-7. 세이브 (`WLD-280`)

- **`WLD-280`** — `relay` · `recruitment` · `caravan` · `credits` · `storyteller.relayWavesComposed` · `storyteller.relayCompletionHandled` · `PlannedRaid.directions` · `PlannedRaid.relayWave` · `GroundItem.inCrate`는 Save v1에 그대로 직렬화된다(클린 리셋 정책, 마이그레이션 없음 — 없는 세이브는 `invalidSave`). 검사: 정수·불리언·`RAID_DIRECTIONS` 값·품목 키·음수 금지. 교차 검사(R7 독립 검수): `completedTick ≠ null`이면 `activatedTick ≠ null ∧ completedTick ≥ activatedTick` · `directions` 서로 다름(`STY-73`) · `departTick ≥ arrivedTick`. (진행도 상한은 설정이 필요해 세이브 검사에 넣지 않는다 — `advanceRelay`가 `min(목표, …)`로 막는다.)

**해석(R7) — 월드:** ① 중계기는 파괴 불가 지정이 없어 부술 수 있다 — 부서지면 전력이 끊긴 것처럼 진행이 멈추고 래치는 남아 재건 즉시 켜진다. ② "전력 정상 공급"은 중계기 자신의 `powered` 슬롯(25틱 평가)으로 본다. ③ 합류 시점(3일차 9시)·간격 모델은 SSOT가 "초반"으로만 정해 `OQ-403` 권장안(균등 분포 모델 · `storyteller` 스트림)대로 `[T]`로 정했다. ④ "부상 생존자 구조 수락"의 수락 창은 두지 않고, 행동불능으로 도착해 기존 의료 담당 구조로 받는 것으로 풀었다(새 UI 0). ⑤ 판매는 해치 재고에서만 한다(랙·바닥 재고 판매는 후속). ⑥ 상단 시세 변동은 방문마다 새로 뽑고 방문 안에서는 고정한다. ⑦ 상자는 별도 객체가 아니라 `inCrate` 아이템 묶음으로 표현했다 — 비면 자동 소멸·입고 불가가 구조적으로 보장된다. ⑧ 특송은 2막 기능이지만 SSOT가 "중계기 가동 중 상시"라 했으므로 가동 래치부터 쓸 수 있게 했다(재고 보충·분진 폭풍 차단은 2막).
