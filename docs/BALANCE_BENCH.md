# Pocket Rim — 밸런스 벤치 기준서 (`BALANCE_BENCH.md`)

> **문서 지위:** 디렉터 확정(`2026-12-07`, `PR-W3-0.5`) 밸런스 측정 체계의 단일 기준 문서다. [`ARCHITECTURE.md`](ARCHITECTURE.md) `ARCH-14`(헤드리스 배치 시뮬레이터)를 **어떤 층에서 · 몇 축으로 · 언제** 돌리는지 정한다.
> - **참조 규칙:** 3주차 이후 **전투·밸런스 PR**은 이 문서를 참조하고, PR 본문에 **"벤치 영향"** 절(어느 층 · 어느 `BNC` 규칙 · 실측 표 또는 "해당 없음")을 둔다([`CLAUDE.md`](../CLAUDE.md)).
> - **수치 표기:** `[F]` 디렉터 확정 / `[T]` 튜닝 초기값(실측 후 조정, 조정은 PR 본문에 기록) / `[T ?]` 미정 — [`spec/README.md`](spec/README.md) 규약과 같다.
> - **도메인 명세와의 관계:** 게임 규칙(전력 수지·누전·`[기지 지원]` 방전)은 [`spec/power.md`](spec/power.md)(`PWR`)가 SSOT다. 이 문서는 **측정 방법**만 정한다(`BNC` = Balance beNCh 규칙 ID).

---

## §0. 개발 설계 기준 3줄 (디렉터 확정 2026-12-07)

원문은 [`spec/OPEN_QUESTIONS.md`](spec/OPEN_QUESTIONS.md) §2. 벤치는 이 3줄이 **숫자로 지켜지는지** 확인하는 도구다.

1. **코어 루프:** 5+1 생존 내정(특히 축전기 전력 비축 `🔋`)으로 역량을 쌓고, 습격 예고 시 제한 시간 안에 준비해 1방향 동쪽 협곡 사계에서 소수 정예(3~8명)로 방어. → **1층**(`sim:15d` · 전력 스윕)
2. **전투 기준:** 억지 단일 기믹·1칸 미로 꼼수 배제, 1막(엄폐·사거리·전의) → 2막(퇴각 없는 장갑·방어막·2×2 거인 해체전) + 3속성 상성 + 기지 전력 비축(`🔋`) 지원. → **2층**(`sim:combat`)
3. **UX·정보 철학:** 알잘딱 보정층(`AST`) + 기본 설명 간결, 세부 수식·수치는 `[자세히/더보기]`. → 벤치 표는 개발자 CLI(ASCII)이며 화면 문구가 아니다(`ARCH-17`).

> **단위:** 순간 출력 `⚡`, 축적·지원 에너지 `🔋` — `1 🔋 = 1 ⚡·게임시간`.

---

## §1. 3대 가드레일

### ① 2층 분리 + 경량 도미노 브릿지

| 층 | 실행기 | 보는 것 | 도입 |
|---|---|---|---|
| **1층 — 생존 내정** | `npm run sim:15d` (`WLD-120`~`122` + `BNC-01`~`03`) · `npm run sim:power` (`BNC-10`~`14`) | 0사망 · 식량 · 무드 · Save 크기 · **`🔋` 분포**(새벽 05:00 최저 / 저녁 18:00 / 예고 8h 후) · 야간 정전율 | 3주차 (`PR-W3-0.5`) |
| **2층 — 전투 아레나** | `npm run sim:combat` (`PR-W3-2A` 계약 `BNC-20`~`24` — `PR-W3-1` 측정 훅 위에 구축) | 템포 · 지휘병(지원 변형) Δ · `🔋` 지원 Δ · 약/강 펄스 균형 · 꼼수 방지 B안 Δ | 3주차 최소판 → 4주차 확장 |

- **두 층을 하나의 거대 시뮬로 합치지 않는다.** 결정론·실행 속도·원인 분리(어느 층의 수치가 흔들렸는지)를 지키기 위해서다.
- **경량 도미노 브릿지 (층 사이를 잇는 최소 입력 3종):**
  1. **1층 실측 `🔋` 분포 → 2층 시작 `🔋`:** 1층의 새벽 최저 · 저녁 · 예고 8h 후 `🔋`(`BNC-03`·`13`)를 2층 아레나의 시작 비축량 시나리오(저/중/고)로 넘긴다. 2층은 `getSupportAvailableEnergy`(`PWR-35`, 20% 예약 제외)로 쓸 수 있는 양을 계산한다.
  2. **4주차 `자원→장비 프리셋` 변환:** 1층 종료 시 자원 재고(강철·부품·직물 등)를 2층 장비 프리셋(무기·방어구·휴대품 조합)으로 바꾸는 표 — 4주차에 정의한다.
  3. **`Post-Raid 3일 회복 체크`:** 2층 결과(사상·설비 피해·`🔋` 소진)를 1층에 되돌려 **습격 후 3게임일 안에 0사망 · 식량 · `🔋` 회복**을 확인한다 — 4주차.

### ② 3~4축 민감도 스윕 제한

- 한 스윕은 **최대 4축**(물리 축 3 + 개수 축 1)이다. 축을 늘리려면 기존 축 하나를 기준값에 고정한다(풀 팩토리얼 폭발 금지).
- 각 축은 **기준값을 포함**한 3단계(낮음 · 기준 · 높음)를 기본으로 한다.
- 1층 전력 스윕 = `efficiency × selfDischargePerHour × solarPeak` 3축 + 축전기 수 `1 → 2 → 4` (= 81셀).

### ③ 2단계 도입 (3주차 최소판 → 4주차 확장)

| 단계 | 범위 |
|---|---|
| **3주차 최소판** | 1층 전력 스윕(`BNC-10`~`14`) · `sim:15d` 시간별 전력 샘플(`BNC-01`~`03`) · `PR-W3-1` 측정 훅 7종(§4) · 2층 KPI 중 템포·지휘병 Δ·`🔋` Δ·약/강 펄스 균형·꼼수 방지 B안 Δ |
| **4주차 확장** | 2층 아레나 전 KPI · `자원→장비 프리셋` 변환 · `Post-Raid 3일 회복 체크` · 초보/표준 프리셋 격차 · Taste 카드 → 난이도 프리셋 재활용 |

---

## §2. 1층 시간별 전력 샘플 (`BNC-01`~`03`)

- **`BNC-01` 시간별 샘플** — `Sim15dResult.powerSamples`(`WLD-120` 추가): 틱 `t`(`t % ticksPerGameHour === 0`)를 시뮬레이션한 스텝 **직후**(그 시간의 `power` 버킷 수지 직후, `WLD-17` 오프셋 0)마다 `getPowerSummary(지도, t)`의 `stored`·`capacity`·`shedCount`와 `getGameTime(t)`의 `day`(1부터)·`hour`를 1개 기록한다. 길이 = `days × hoursPerGameDay`.
  - 출처: 디렉터 2026-12-07 지시(1층 `🔋` 분포 실측) → `해석(PR-W3-0.5)`(샘플 시점 = 수지 직후) · 상태: **구현 (`PR-W3-0.5` 2단계 — `src/sim/__bench__/sim15d.ts`, `sim15d.test.ts` BNC-01 스모크 GREEN; CLI `npm run sim:15d` 전력 샘플 요약 절)**
- **`BNC-02` 샘플 창 `PowerSampleWindow`** — `dawnHour [F 5]`(새벽 05:00 — 해 뜨기 전 최저점), `eveningHour [F 18]`(저녁 18:00 — 태양광 하루 끝), 밤 = `hour ≥ nightStartHour [T 18]` 또는 `hour < nightEndHour [T 6]`, `day ≤ warmupDays`인 샘플은 제외(시작 과도 구간). `sim:15d`는 `warmupDays 0`(`BENCH_CONFIG.powerWindow`), 전력 스윕은 `[T 3]`(`POWER_SWEEP_CONFIG.sampling`).
- **`BNC-03` 분포 집계 `summarizePowerSamples(samples, sampling)`** — 제외되지 않은 샘플만 센다:
  - `samples` = 센 샘플 수, `nightHours` = 그중 밤 샘플 수, `nightOutageHours` = 밤 샘플 중 `shedCount > 0`, `nightOutageRate` = `nightOutageHours / nightHours`(밤 샘플 0이면 `null`).
  - `dawn` / `evening` = 해당 시각 샘플의 `stored` `{ count, min, mean, max }`(없으면 `null`).
  - `peakStored` / `peakCapacity` = 센 샘플의 최댓값(없으면 0). 순수 함수.
- **`BNC-04` 1층은 습격을 끈다 (`PR-W3-2A`)** — `runSim15d`·전력 스윕은 받은 설정의 `storyteller.raids.enabled`를 **`false`로 덮어쓴 설정**으로 돈다(스토리텔러 `STY-02` — 예약·조성·개시 없음, 전력 표본만). 습격은 2층(§4-1)에서만 잰다(가드레일 ① 두 층 분리). 결과: 1층 판정 게이트(0사망 · 세이브 `≤ 200KB`)는 그대로이고, 지표(식량 · `🔋` 분포)는 `PR-W3-2A` 뒤에 **다시 잰다** — 습격이 없어도 시작 재고(직물·연막)·쉘터 비상 키트 운반·적치 범주 `equipment`·전투 상태 직렬화가 1층 실행을 바꿀 수 있어 "같은 시드면 전과 같다"는 보장하지 않는다(`1B` 보정 — `1A` 문구 정정).
  - 출처: 가드레일 ①, 디렉터 `PR-W3-2A` 지시(2층 아레나 러너 분리), `해석(PR-W3-2A 1A)`(설정 덮어쓰기 위치 = 러너 내부) · 상태: 계약 (`1B` RED — `sim15d.test.ts`)

---

## §3. 1층 전력 스트레스 스윕 (`BNC-10`~`14`) — `npm run sim:power`

### 3-1. 규칙

- **`BNC-10` 합성 전력망** — 실제 `runPowerHour`(`PWR-20`)를 그대로 쓰는 작은 가상 기지:
  - **하나의 전력망**에 축전기 `batteryCount`기 · 태양광 `solarPanels`기 · 연료 발전기 `generators`기 · 부하(`loads`)를 전선으로 묶는다. **해치는 그 그물에 넣지 않는다**(쉘터 배터리팩 출력 없음 = 15일 이후 상황). 날씨는 항상 맑음(`raining false`), 지붕·빗물 합선 없음.
  - 셀 값 주입: `config.power.batteries[batteryKind]`의 `efficiency`·`selfDischargePerHour` = 셀 값, `config.build.buildings[solarKind].powerDelta` = 셀 `solarPeak`. 나머지는 주입된 `SimConfig` 그대로.
  - 수지 `i`(0부터, 총 `days × 24`회): 달력 `day = ⌊i / 24⌋ + 1`, `hour = i mod 24`, `tick = i × ticksPerGameHour`. 매 수지 **직전**: 모든 발전기 연료 = `fuelCapacity`(급유는 1층 전력 스윕의 관심 밖 — 항상 급유됨), 부하마다 `enabled` = 시간표(`[fromHour, toHour)`, `from > to`는 자정 넘김, `from = to`는 종일). 축전기 시작 `stored 0`.
  - 매 수지 **직후** `BNC-01`과 같은 형식의 샘플(`getPowerSummary`)을 남긴다.
- **`BNC-11` 축과 셀** — `listPowerSweepCells(axes)` = 4축 데카르트 곱, 중첩 순서 `efficiency → selfDischargePerHour → solarPeak → batteryCount`(마지막 축이 가장 빨리 바뀜), 값은 주어진 순서. `runPowerSweep` = 그 순서대로 `runPowerSweepCell`.
- **`BNC-12` 예고 대비(과출력 + 절전)** — 기준 실행과 똑같이 돌리다가 수지 `p₀ = (prep.day − 1) × 24 + prep.startHour`부터 `prep.hours [F 8]`회 동안 **모든 발전기 `overdrive = true`** + **`prep.shedKinds` 부하 `enabled = false`**(절전). 비교값 = 마지막 대비 수지(`p₀ + hours − 1`) 직후의 `stored`: 기준 실행 `baselineStored` vs 대비 실행 `preppedStored`.
- **`BNC-13` 셀 결과** — `capacity` = `batteryCount × capacity`, `stats` = 기준 실행 샘플의 `summarizePowerSamples(…, sweep.sampling)`, `selfDischargeLoss` = 기준 실행의 매 수지마다 Σ(축전기의 수지 **직전** `stored` × `k`)(`PWR-16` 누전량 — 유지비 지표), `prep` = `BNC-12`. 순수·결정론.
- **`BNC-14` 리포트·CLI** — `formatPowerSweepReport(results)` = ASCII 표: 머리 1줄 + 셀마다 1줄, 각 줄의 첫 4열 = `η · k · solarPeak · batteryCount`(그 뒤 용량 · 야간 정전율 · 새벽 최저 · 저녁 평균 · 최대 · 누전 손실 · 예고 기준 · 예고 대비). CLI `npm run sim:power` → `scripts/sim-power-sweep.mjs`(`sim-15d.mjs`처럼 Vite `ssrLoadModule`) — **측정 도구이며 합격/불합격 판정은 없다**(오류 시에만 종료코드 1).
  - 출처: 디렉터 2026-12-07 지시(3축 · 야간 정전율 · 05:00 vs 18:00 vs 예고 8h 후 · 1→2→4대 천장 수렴) → `해석(PR-W3-0.5)`(합성 그물 구성 · 급유 상시 · 해치 제외 · 맑음 · 누전 손실 정의 · 대비 실행 분리 / 2단계: 합성 그물 배치 = 축전기 → 발전기 → 태양광 → 부하(설정 순서) 한 줄 + 위쪽 전선 1줄, 부하는 `loads` 엔트리마다 개별 건물·자기 시간표) · 상태: **구현 (`PR-W3-0.5` 2단계 — `src/sim/__bench__/powerBench.ts`, `scripts/sim-power-sweep.mjs`, `powerBench.test.ts` GREEN)**

### 3-2. 설정 (`src/data/benchConfig.ts` `POWER_SWEEP_CONFIG`)

| 항목 | 값 | 표기 |
|---|---|---|
| 기간 / 제외 | 14일 / 앞 3일 | `[T]` |
| 축 `efficiency` | `0.7 · 0.8 · 0.9` (기준 `0.80`) | `[T]` (기준값 `[T 0.80]` 포함) |
| 축 `selfDischargePerHour` | `0.01 · 0.015 · 0.02` (기준 `0.015`) | `[T]` |
| 축 `solarPeak` | `12 · 16 · 20` ⚡ (기준 16) | `[T]` |
| 축 `batteryCount` | `1 · 2 · 4` | `[F]` |
| 합성 기지 | 목재 발전기 1 · 태양광 2 · 난방기 5(종일) · 전등 3(18~22시) · 조리대 1(7·12·18시 각 1시간) | `[T]` |
| 예고 대비 | 마지막 날 14:00부터 8시간, 절전 = 전등·조리대(냉·난방기 유지, `ORD-21`) | 8h `[F]`, 나머지 `[T]` |

### 3-3. 2단계 실측 질문 (PR 본문에 표로 기록)

1. 기준 셀(η 0.80 · k 0.015 · ⚡16 · 1대)의 **야간 정전율 · 새벽 05:00 최저 `🔋` · 저녁 18:00 `🔋` · 예고 8h 후 `🔋`(기준 vs 대비)**.
2. **천장 수렴:** 축전기 1 → 2 → 4대에서 `peakStored` 증가분 vs `selfDischargeLoss` 증가분 — 4대가 2대보다 비축은 거의 늘지 않고 누전만 커지는 셀이 있는가(만충 도배 유지비가 의도대로 작동하는가).
3. **브릿지 입력 후보:** 기준 셀 예고 8h 후 가용량 `max(0, stored − 20% 예약)` = 약펄스 `[T 25 🔋]` / 강펄스 `[T 70 🔋]` 몇 발인가.
4. `sim:15d` 7시드 × 15일 **0사망 유지**(효율 0.80·누전·축전기 부품 3 반영 후) + 시드별 `🔋` 분포(`BNC-03`).

#### 2단계 실측 (2026-12-08, `PR-W3-0.5` #34 — 1단계 사전 추정 ≈ 32 / 0 / 79 → 109 / 8% / +4를 대체)

`npm run sim:power` 81셀 1.0초, `[T]` 값 **변경 없음**(§3-3 기준 4개 모두 충족 — 아래). 열: 야간 정전율 · 새벽 05:00 최저 · 저녁 18:00 평균 · 최대 비축 · 누전 손실(기준 실행 14일 전체 합, `BNC-13`) · 예고 8h 후 기준 → 대비 (`🔋`).

**① 기준 물리(η 0.80 · k 0.015) — 태양광 × 축전기 수**

| ⚡ | 대 | 야간 정전 | 05:00 최저 | 18:00 평균 | 최대 | 누전 손실 | 예고 8h 후 |
|---|---|---|---|---|---|---|---|
| 12 | 1 · 2 · 4 | 0% | 9.6 | 81.8 | 94.9 | 228.1 | 54.8 → 96.8 |
| **16** | **1** | **0%** | **31.9** | **107.2** | **120.0** | **365.5** | **78.8 → 109.0** |
| 16 | 2 | 0% | 92.2 | 217.7 | 240.0 | 775.1 | 190.8 → 222.0 |
| 16 | 4 | 0% | 92.2 | 218.8 | 243.8 | 778.2 | 194.4 → 236.4 |
| 20 | 1 | 0% | 31.9 | 107.2 | 120.0 | 380.2 | 78.8 → 109.0 |
| 20 | 2 | 0% | 132.0 | 225.4 | 240.0 | 879.7 | 191.8 → 222.0 |
| 20 | 4 | 0% | 174.2 | 354.8 | 391.8 | 1324.2 | 333.1 → 375.1 |

**② 야간 정전이 나오는 셀 (81셀 중 6셀 = 물리 2조합 × 축전기 1·2·4)** — 모두 η 0.7 · ⚡12: k 0.015 → 정전 8.3%(05:00 최저 2.0), k 0.02 → 8.3%(1.1). 정전 직전 경계: η 0.7 · k 0.01 · ⚡12 = 0%(2.3), η 0.8 · k 0.02 · ⚡12 = 0%(3.9). 정전은 센 11일 × 밤 12시간 중 11시간 = 하룻밤 1시간꼴이다.

1. **기준 셀:** 야간 정전 0% · 새벽 최저 31.9 · 저녁 평균 107.2 · 예고 8h 후 78.8 → 109.0(+30.2, 과출력 + 절전). 기준 셀 새벽 저점 > 0 · 정전 0 ✅ / 최약 셀 정전 출현 ✅ / 대비 상승 ✅.
2. **천장 수렴:** ⚡16에서 1 → 2대는 최대 비축 +120(누전 손실 +409.6, 2.1배), **2 → 4대는 최대 비축 +3.8 · 누전 손실 +3.1** — 수렴 ✅. 누전은 저장량에 비례하므로 빈 축전기를 더 지어도 누전은 거의 늘지 않는다(설계 의도: 빈 축전기 유지비 0). 과잉 건설의 손해는 **누전이 아니라 효과 없는 건설비**(부품 `[T 3]`/기)로 나타난다. ⚡12에서는 축전기 1대도 차지 않아(최대 94.9) 1 = 2 = 4, ⚡20에서는 천장이 높아 4대가 아직 의미 있다(+151.8).
3. **브릿지 입력 후보 (기준 셀, 가용량 = stored − 24 예약):** 예고 8h 후 대비 109.0 → **85.0 🔋 = 약펄스 3발 또는 강펄스 1발**, 대비 없음 78.8 → 54.8 = 약 2 · 강 0, 새벽 저점 31.9 → 7.9 = 0발, 저녁 평균 107.2 → 83.2 = 약 3 · 강 1. 축전기 2대(⚡16) 대비 222.0 → 174.0 = 약 6 · 강 2. → 2층 시작 `🔋` 시나리오 저/중/고 = 새벽 저점 / 예고 무대비 / 예고 대비.
4. **`sim:15d` 7시드 × 15일:** **PASS — 0사망 · 거절 0 · 최대 Save 65,417 B(≤ 200,000)**, 최악 0.498 ms/tick. 기본 정책(`WLD-121`)은 축전기를 짓지 않으므로 시드별 `🔋` 분포는 전부 0(새벽·저녁·최대 0.0). 야간 정전율 0 ~ 13.3%(시드별 0 · 12 · 24시간)는 **전력 부족이 아니라 시작 과도 구간** — 1일차 12시에 지어진 전등 1기가 해치 그물에 전선이 닿기 전까지 차단 상태로 남는다(seed 1: 1일 12시 ~ 3일 10시 연속 47시간, seed 42: 1일 12시 ~ 2일 9시 22시간; 축전기 0기라 `PR-W3-0.5` 물리와 무관). 이후 13일간 정전 0.

---

## §4. 2층 전투 아레나 KPI 목표표

| KPI | 정의 | 목표 | 근거 | 도입 |
|---|---|---|---|---|
| **템포** | 웨이브당 교전 시간·TTK | 기준선 맵(`160×120` `mountain × east`) 측정값 대비 **±15%** 안 | [`OQ-311`](spec/OPEN_QUESTIONS.md#oq-311) | 3주차 |
| **지원 변형 지휘병 Δ** | 지휘병(지원 계열 변형)이 섞인 웨이브에서 처치 vs 방치의 아군 피해·교전 시간 차 | **`−10~25%`** (처치하면 그만큼 쉬워짐 — 필수 정답 몹은 아님) | [`OQ-330`](spec/OPEN_QUESTIONS.md#oq-330) 개정 | 3주차 |
| **전력 비축 `🔋` Δ** | 시작 `🔋` 저/중/고(1층 브릿지 ①)에 따른 결과 차 | 비축이 **체감되지만 필승은 아님** — 수치 `[T ?]`(Taste 카드로 판정) | [`OQ-320`](spec/OPEN_QUESTIONS.md#oq-320) 개정 | 3주차 |
| **약/강 펄스 균형** | `🔋`당 효과(교란된 적 수 × 초) — 약 `[T 25 🔋]` vs 강 `[T 70 🔋]` | 어느 한쪽이 모든 상황을 지배하지 않음 — 비율 `[T ?]` | `OQ-320` | 3주차 |
| **꼼수 방지 B안 Δ** | 벽 미로·입구 봉쇄 시도 vs 정석 배치(엄폐·사계)의 결과 차 | 꼼수가 정석보다 **유리하지 않음**(Δ ≤ 0) | [`OQ-317`](spec/OPEN_QUESTIONS.md#oq-317) | 3주차 |
| **초보/표준 격차** | 초보 프리셋 vs 표준 프리셋 플레이 결과 차 | `[T ?]` | 디렉터 2026-12-07 | 4주차 |
| **`Post-Raid 3일`** | 습격 후 3게임일 1층 복귀: 0사망 · 식량 · `🔋` 회복 | 0사망 + `🔋` 회복 `[T ?]` | 브릿지 ③ | 4주차 |

### §4-1. 2층 아레나 러너 · KPI 집계 (`BNC-20`~`24`, `PR-W3-2A` 3주차 최소판)

- **`BNC-20` 기준 아레나 `buildCombatBenchArena(seed, variant, config, bench)`**(`config` = `SimConfig`, `bench` = `CombatBenchConfig` — `src/data/combatBenchConfig.ts`; 적 이동 속도 = `config.movement.baseTilesPerTick`, `1B` 보정) — `CombatArenaSetup`(`CMB-71`)을 만든다: 지도 = 같은 시드의 새 월드 지도(`createWorld` — 기준선 맵 `160×120` `mountain × east`, `OQ-311`)에 축전기 2기(`arena.batteryOffsets [T]` — 해치 기준 오프셋, `1B` 보정)를 해치 근처에 완공으로 놓고, 정착민 `arena.defenders [T 4]`명을 협곡 초입 서쪽 앞마당의 고정 진형 칸(`arena.formationOffsets` — `mouthTile` 기준 오프셋 표)에 둔다(장비 = 권총·표준탄·작업복, 연막 1). 웨이브 = `composeRaid`(`STY-41`·`42`)를 예산 `arena.waveBudget [T 600]`으로 돌린 구성(변형이 지휘병을 요구하면 `STY-42` 교체를 강제), 스폰 = 협곡 입구 칸. 변형(`variant`)이 바꾸는 것만 다르다:
  | 변형 | 바꾸는 것 | KPI |
  |---|---|---|
  | `baseline` | 없음(펄스 없음 · 표적 `nearest`) | 템포 |
  | `commanderKill` / `commanderIgnore` | 지휘병 포함 강제 · 표적 `prioritizeCommander` / `ignoreCommander` | 지휘병 Δ |
  | `energyLow` / `energyMid` / `energyHigh` | 시작 `🔋` = 브릿지 ① 시나리오 `arena.energy.{low,mid,high} [T]`(1층 `BNC-03` 새벽 최저 · 저녁 · 예고 8h 후 실측으로 갱신), 첫 교전 틱에 강펄스 1회 + 냉각마다 약펄스 | `🔋` Δ |
  | `pulseWeakOnly` / `pulseStrongOnly` | 같은 시작 `🔋`(`energyHigh`), 약펄스만 / 강펄스만 냉각마다 적 밀집 칸에 | 약/강 펄스 균형 |
  | `cheese` / `standard` | 초입에 강화 방호벽으로 1칸 폭 미로(`arena.cheeseLayout`) / 진형 앞 토낭 1줄(`arena.standardLayout`) | 꼼수 방지 B안 Δ |
  - **세부 (`1B` 보정):** `raidId = 1`. **고정 아레나:** 모든 변형에서 진형 칸·`cheese`·`standard` 배치 칸의 자연물(나무·폐허 등 — 시드마다 다른 전초기지 폐허 군집 `MAP-19` D)을 비운다(`null`, 지형 불변) — 모든 시드에 같은 아레나를 두기 위해. 축전기 오프셋은 해치 정리 반경 안·목표 칸 3×3 밖이다(목표 칸이 넓은 칸으로 남게). 웨이브 종류 = `composeWaveKinds(arena.waveBudget)`(`STY-41` 탐욕 — 지휘병 추첨 없음, 난수 0) — 지휘병 변형 2종만 `STY-42` 교체를 추첨 없이 적용(첫 지원 계열 적, 없으면 마지막 적 → `commander.kind`). 그래서 지휘병 2종끼리, 나머지 8종끼리 웨이브가 같다(Δ 비교의 공정성). 적 `k`번째 스폰 = 정렬된 입구 칸의 `k mod n`번째(`WLD-131`과 같음). `options`: `goalTiles` = 해치의 4방향 통행 가능 이웃(오름차순 — `WLD-132`와 같음), `entranceTiles` = `exitTiles` = 정렬된 `canyon.entranceTiles`, `prdEnabled`·`autoSmokeEnabled` = `true`(3주차 항상 ON — `WLD-132`), `tilesPerTick` = `config.movement.baseTilesPerTick`, `ticksPerGameHour` = `config.world.ticksPerGameHour`, `maxTicks` = `bench.maxTicks`. 펄스 계획: `baseline`·지휘병·`cheese`·`standard` = 없음 / `energy*` 3종 = 같은 계획(첫 주문 강펄스, 이후 약펄스 — 같은 종류 주문 간격 ≥ 그 종류 냉각) / `pulseWeakOnly`·`pulseStrongOnly` = 그 종류만(간격 ≥ 냉각). 계획의 틱은 비감소.
  - 출처: §1 ①·③, §4, `해석(PR-W3-2A 1A)`(기준 아레나 구성 · 변형 표 · 초기값 — [`OQ-334`](spec/OPEN_QUESTIONS.md#oq-334)) · 상태: 계약 (`1B` RED)
- **`BNC-21` KPI 5종 집계 `computeCombatKpis(runs, bench)`** — 시드별 `summarizeCombatArenaRun`(`CMB-73`) 결과를 변형별로 평균해 순수 집계한다:
  1. **템포** = `baseline`의 평균 교전 틱·평균 TTK. `kpi.tempoBaseline [T ?]`(첫 실측값을 기록해 고정)이 있으면 `|측정 / 기준 − 1| ≤ 0.15`이면 `pass`, 없으면 `unset`.
  2. **지휘병 Δ** = `(아군 피해(kill) − 아군 피해(ignore)) / 아군 피해(ignore)`(교전 틱도 같은 식). `−0.25 ≤ Δ ≤ −0.10`이면 `pass`.
  3. **`🔋` Δ** = 저/중/고의 아군 피해·쓰러짐·결과 — 판정 `taste`(카드 §6).
  4. **약/강 펄스 균형** = 펄스 효율(교란 적 수 × 지속 / `🔋`) 약 ÷ 강 — 판정 `taste`(목표 비율 `[T ?]`).
  5. **꼼수 방지 B안 Δ** = `(아군 피해(standard) − 아군 피해(cheese)) / 아군 피해(standard)` — 꼼수의 이득. `Δ ≤ 0`이면 `pass`.
  - 분모가 0이면 그 KPI는 `invalid`(0 나눗셈 금지). 순수 함수(입력 불변).
  - **`values` 키 · 평균 (`1B` 보정):** 시드 평균(값이 `null`인 시드 제외, 전부 `null`이면 `null`). 템포 `engagementTicks`·`meanTtkTicks` / 지휘병 Δ `allyDamageDelta`(판정)·`engagementDelta` / `🔋` Δ `{low,mid,high}AllyDamage`·`{low,mid,high}AlliesDowned` / 펄스 균형 `weakEfficiency`(`pulseWeakOnly`의 약펄스 효율)·`strongEfficiency`(`pulseStrongOnly`의 강펄스 효율)·`ratio` / 꼼수 방지 `standardAllyDamage`·`cheeseAllyDamage`·`delta`(판정). 필요한 변형의 실행이 없거나 판정 입력이 `null`이면 `invalid`. KPI 순서 = `COMBAT_KPI_IDS`.
  - 출처: §4 KPI 표, `해석(PR-W3-2A 1A)`(지표 식 · 판정 3종 `pass`·`fail`·`taste`·`unset`·`invalid`) · 상태: 계약 (`1B` RED)
- **`BNC-22` 표적 정책** — 아레나 전용 `targetPolicy` 3종(`CMB-38`): `nearest` · `prioritizeCommander` · `ignoreCommander`. 월드는 `nearest`만.
  - 출처: §4 지휘병 Δ · 상태: 계약
- **`BNC-23` 실행기 `runCombatBench(options, config, bench, now)` · 보고서 `formatCombatBenchReport(result)`**(`now` 주입 — 정확히 2회 호출, `ARCH-14`) — 시드 `combatBench.seeds [T 7]` × 변형 10종을 `runCombatArena`(`CMB-72`, `maxTicks [T 3000]` = 5분)로 돌려(시드 우선 순서 — 시드마다 변형 순서대로, `1B` 보정) `{ runs, kpis, elapsedMs }`(경과 시간만 비결정 — 결과 비교에서 제외). 보고서 = 마크다운 KPI 표 + 변형별 요약 표(문자열 생성은 벤치 계층만, `ARCH-14`).
  - 출처: §1 ③, `ARCH-14` · 상태: 계약 (`1B` RED)
- **`BNC-24` CLI `npm run sim:combat`** — `package.json` `"sim:combat": "node scripts/sim-combat.mjs"`. `sim:15d`와 같은 방식으로 벤치를 실행하고 보고서를 표준 출력에 낸다. KPI 중 `fail`이 있으면 종료 코드 1(`taste`·`unset`은 0).
  - 출처: §1 ①(`npm run sim:combat`), `해석(PR-W3-2A 1A)`(종료 코드) · 상태: 계약 (`1B` 스텁 — 2단계 구현)

---

## §5. `PR-W3-1` 계약에 미리 심어둘 측정 훅 7종 (체크리스트)

`PR-W3-1`(전투 계약) 1단계에서 아래 7종을 **계약(`types.ts`)과 테스트에 먼저 넣는다.** 이벤트는 `ARCH-12` 원인 키·식별자 키만(표시 문자열 금지, `ARCH-17`).

- [ ] **`raidStarted` / `raidEnded`** — 습격 시작·종료 이벤트(습격 id · 웨이브 구성 · 결과[격퇴/퇴각/소탕]). 2층 KPI 전부의 구간 기준.
- [ ] **`commanderKilled`** — 지원 변형 지휘병 처치(습격 id · 틱 · 사기 보너스 하락량). 지휘병 Δ KPI.
- [ ] **`baseSupportUsed`** — `[기지 지원]` 발동(종류 · 쓴 `🔋` · 남은 가용량 — `PWR-35` 결과 그대로). `🔋` Δ · 약/강 펄스 균형 KPI.
- [ ] **`breachDetonated`** — 접촉식 3칸 폭파(타일 목록). 꼼수 방지 B안 Δ.
- [ ] **`shotResolved`** — 사격 1발 판정(사격자 · 대상 · 명목 명중률 `p` · 명중 여부 · 부위 · PRD 카운터 — [`assist.md`](spec/assist.md) `AST-21`). 템포·명중 분포.
- [ ] **`repairBlockedByCombat`** — 전투 중 수리 잠금(설비 id). 꼼수 방지 B안(수리 잠금) 확인.
- [ ] **`createCombatArenaWorld`** — 2층 아레나 월드 생성기(시드 · 시작 `🔋` · 장비 프리셋 · 웨이브 구성 주입). `sim:combat`의 진입점.

---

## §6. 디렉터 Taste 판정 — A/B/C 프리셋 카드 형식

벤치 숫자로 정할 수 없는 '손맛' 판정은 아래 카드 1장으로 디렉터에게 올린다. 채택된 카드는 **향후 난이도 프리셋(A = 쉬움 · B = 표준 · C = 어려움 후보)**으로 재활용한다.

```markdown
### Taste 카드 — <주제> (<YYYY-MM-DD>, <PR>)

| 프리셋 | 바꾼 config 경로 · 값 | 1층 지표 (BNC) | 2층 지표 (KPI) | 체감 한 줄 |
|---|---|---|---|---|
| A (보수) | `powerConfig.batteries.battery.selfDischargePerHour` 0.01 | 새벽 최저 🔋 … / 정전율 … | 🔋 Δ … | … |
| B (기준) | (현행 값) | … | … | … |
| C (공격) | … | … | … | … |

- 디렉터 판정: A / B / C / 재측정
- 채택 반영: config 경로 · `[T]` 값 · 관련 규칙 ID(`PWR-xx` 등) · PR
- 난이도 프리셋 재활용 메모: (예) A = 쉬움 후보
```

- 카드 1장 = 주제 1개, 바꾸는 축은 **최대 2개**(가드레일 ②).
- 숫자는 모두 벤치 실측값이어야 한다(손계산 추정 금지).
