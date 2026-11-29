"""Pocket Rim 전투 밸런스 시뮬레이터 (사계 공성전 모델 · v0.6)

모든 수치는 data/combat_constants.json(SSOT)에서 읽는다. 이 파일에는 '시나리오'(웨이브 구성·배치)만 있다.

실행:
    python3 tools/sim/pocketrim_combat_sim.py            # 전체 회귀 테스트 (혼합 최적성 + 극초반 페이싱)
    python3 tools/sim/pocketrim_combat_sim.py --report   # 단계별 상세 표 출력

모델 요약
- 0.1초 틱 기대값 모델. 아군은 이산 사격 사이클(오버킬 반영), 적은 연속 기대 출력.
- 점감 방어: K / (K + 방어 × (1 - 파쇄) × (1 - 관통)).
- 아군 진형: 1열 방호벽 / 2열 사격 단상 / 3열 곡사. 적 사격 가중치 3 : 1 : 0.3 (분산 사격, 옵션으로 집중 사격).
- 한계: 경로 지형·사선 가림·무작위 분산은 단순화. 수치는 플레이테스트 출발점.
"""
from __future__ import annotations

import itertools
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONST_PATH = ROOT / 'data' / 'combat_constants.json'
C = json.loads(CONST_PATH.read_text(encoding='utf-8'))

# ---------------------------------------------------------------------------
# 상수 로딩 (SSOT → 내부 표현)
# ---------------------------------------------------------------------------
DF = C['damageFormula']
K_ARMOR = DF['armorConstant']
PEN_CAP = DF['penetrationCap']
CLOSE_TILES = DF['closeRangeTiles']
ASSAULT_CLOSE_TILES = DF['assaultCloseAccuracyTiles']
DT = C['simulation']['tickSec']
T_MAX = C['simulation']['maxFightSec']
COLONIST_EHP = C['simulation']['colonistEhp']

SHRED = C['statusEffects']['shred']
SUPP = C['statusEffects']['suppress']
SUPP_OUT = SUPP['accuracyMultiplier'] * SUPP['fireRateMultiplier']
SUPP_SPD = SUPP['moveSpeedMultiplier']

COVER = C['cover']
ROW_W = {int(k): v['enemyTargetWeight'] for k, v in C['formation']['rows'].items()}
ROLE_CODE = {'assault': 'A', 'precision': 'P', 'shred': 'G', 'suppress': 'S'}
ROLE_TRACK = {ROLE_CODE[k]: ('phys' if v['defenseTrack'] == 'physical' else 'energy') for k, v in C['roles'].items()}

AMMO = {k: (v['penetrationBonus'], v['damageMultiplier'], v['autoUseMinDefense']) for k, v in C['ammo'].items()}
AMMO_CHECK = C['ammoPolicy']['autoUseDefenseCheck']   # 'trackOfWeapon' | 'maxOfBoth'


def derived_colonist_ehp() -> float:
    parts = C['bodyParts'].values()
    pain_per_dmg = sum(p['hitShare']['cover'] * p['painPerLostHp'] for p in parts)
    return C['pain']['thresholds']['extreme'] / pain_per_dmg


def _weapon(key: str) -> dict:
    """weapons 또는 upgradeKits 키 → 내부 무기 dict."""
    if key in C['weapons']:
        w = dict(C['weapons'][key])
    else:
        kit = C['upgradeKits'][key]
        w = dict(C['weapons'][kit['base']])
        for k, v in kit['override'].items():
            w[k] = dict(w[k], **v) if isinstance(v, dict) and isinstance(w.get(k), dict) else v
    role = ROLE_CODE[w['role']]
    return dict(
        key=key, role=role, dmg=w['damage'], shots=w['shots'], cycle=w['cycleSec'],
        track=ROLE_TRACK[role], pen=w['penetration'], acc=w['accuracy']['mid'],
        acc_close=w['accuracy']['close'], rng=w['rangeTiles'],
        cover_ign=w.get('coverIgnore', 0.0), giant=w.get('giantMultiplier', 1.0),
        indirect=w.get('indirect', False),
        splash=w.get('splash', {}).get('adjacentMultiplier', 0.0),
    )


def amult(defv: float, pen: float = 0.0, shred: float = 0.0) -> float:
    return K_ARMOR / (K_ARMOR + max(0.0, defv * (1 - shred) * (1 - pen)))


# ---------------------------------------------------------------------------
# 엔티티
# ---------------------------------------------------------------------------
class Def:
    def __init__(self, role, w, row, cover, accb, armor):
        self.role, self.w, self.row, self.cover, self.accb = role, w, row, cover, accb
        self.phys, self.energy = armor
        self.ehp = self.ehp0 = float(COLONIST_EHP)
        self.alive = True
        self.timer = 0.0


class Enemy:
    def __init__(self, kind, ehp, phys, energy, cover, dist, cluster, dps, track, acc, tags,
                 t_act=0.0, speed=0.0, aura=0.0, fire_rng=20, advance=0.0, adv_after=0.0, adv_min=6.0,
                 flee_ratio=None):
        self.kind, self.ehp, self.ehp0 = kind, ehp, ehp
        self.flee_ratio = flee_ratio   # 자기 eHP가 이 비율 이하이면 퇴각(전투 이탈)
        self.fled = False
        self.phys, self.energy, self.cover, self.dist, self.cluster = phys, energy, cover, dist, cluster
        self.dps, self.track, self.acc, self.tags = dps, track, acc, set(tags)
        self.t_act, self.speed, self.aura, self.fire_rng = t_act, speed, aura, fire_rng
        self.advance, self.adv_after, self.adv_min = advance, adv_after, adv_min
        self.alive = True
        self.supp_until = -1.0
        self.supp_run = 0.0
        self.immune_until = -1.0
        self.shred_until = -1.0

    def active(self, t):
        return self.alive and t >= self.t_act


def spawn(arch: str, tier: str, cluster: int, dist=None, t=None, **override) -> Enemy:
    """JSON 적 원형 + 티어(방어·변형) + 시나리오 오버라이드 → Enemy."""
    a = dict(C['enemies'][arch])
    a.update(a.get('tierOverrides', {}).get(tier, {}))
    a.update(override)
    d = a['defenseByTier'][tier]
    tags = list(a['tags'])
    rush = a['phase'] == 'rush'
    adv = a.get('advance') or {}
    if dist is None:
        dist = a['startDistTiles'] if rush else a['standoffDistTiles']
    if t is None:
        t = a.get('rushDelaySec', a.get('arrivalSec', 0.0)) if (rush or 'arrivalSec' in a) else 0.0
    return Enemy(
        a.get('nameKo', arch), a['ehp'], d['physical'], d['energy'], a['fieldCover'], dist, cluster,
        a['dps'], 'phys' if a['damageType'] == 'physical' else 'energy', a['accuracy'], tags,
        t_act=t, speed=a.get('speedTilesPerSec', 0.0),
        aura=(a.get('aura') or {}).get('bonus', 0.0), fire_rng=a['fireRangeTiles'],
        advance=adv.get('tilesPerSec', 0.0), adv_after=adv.get('afterSec', 0.0),
        adv_min=adv.get('minDistTiles', 6.0),
        flee_ratio=(a.get('morale') or {}).get('fleeAtEhpRatio'),
    )


def armor_of(tier_key: str) -> tuple:
    body = next(v for v in C['armor'].values() if v['slot'] == 'body' and v['tier'] == tier_key)
    return (body['physical'], body['energy'])


# ---------------------------------------------------------------------------
# 전투 규칙
# ---------------------------------------------------------------------------
def build_defs(comp, wmap, armor, field_cover=None):
    """field_cover=None: 정문 진형(1열 방호벽/2열 단상/3열 곡사). 숫자: 비폐쇄 야전(전원 같은 자연 엄폐)."""
    if field_cover is not None:
        return [Def(r, wmap[r], 1, field_cover, 1.0, armor) for r in comp]
    has_front = any(r in ('A', 'S') for r in comp)
    bar, plat = COVER['barricade']['coverRatio'], COVER['platform']
    out = []
    for r in comp:
        w = wmap[r]
        if r in ('A', 'S') or not has_front:
            out.append(Def(r, w, 1, bar, 1.0, armor))
        elif r == 'P':
            out.append(Def(r, w, 2, plat['coverRatio'], plat['accuracyMultiplier'], armor))
        else:
            out.append(Def(r, w, 3, bar, 1.0, armor))
    return out


def aura_of(e, enemies, t):
    return max([o.aura for o in enemies if o is not e and o.active(t) and o.aura > 0 and o.cluster == e.cluster] or [0.0])


def ammo_for(w, e, enemies, t, ammo):
    if ammo == 'standard':
        return AMMO['standard']
    pen_a, dmg_a, min_def = AMMO[ammo]
    if AMMO_CHECK == 'maxOfBoth':
        dv = max(e.phys, e.energy)
    else:
        dv = e.phys if w['track'] == 'phys' else e.energy + aura_of(e, enemies, t)
    return (pen_a, dmg_a, min_def) if dv >= min_def else AMMO['standard']


def shot_dmg(d, e, enemies, t, ammo):
    w = d.w
    pen_a, dmg_a, _ = ammo_for(w, e, enemies, t, ammo)
    close = e.dist <= CLOSE_TILES
    acc = w['acc_close'] if (close or (w['role'] == 'A' and e.dist <= ASSAULT_CLOSE_TILES)) else w['acc']
    acc *= d.accb
    cov = 0.0 if (close or w['indirect']) else e.cover * (1 - w['cover_ign'])
    defv = e.phys if w['track'] == 'phys' else e.energy + aura_of(e, enemies, t)
    shred = SHRED['defenseReduction'] if t < e.shred_until else 0.0
    m = amult(defv, min(PEN_CAP, w['pen'] + pen_a), shred)
    giant = w['giant'] if 'giant' in e.tags else 1.0
    return w['dmg'] * w['shots'] * dmg_a * acc * (1 - cov) * m * giant


def in_rng(d, e):
    return e.dist <= d.w['rng']


def clusters(enemies, t):
    cl = {}
    for e in enemies:
        if e.active(t):
            cl.setdefault(e.cluster, []).append(e)
    return cl


def choose_single(d, enemies, t, ammo):
    act = [e for e in enemies if e.active(t) and in_rng(d, e)]
    if not act:
        return None
    rush = [e for e in act if 'rush' in e.tags and e.dist <= 12]
    if d.role == 'A':
        if rush:
            return min(rush, key=lambda e: (e.dist, e.ehp))
        return min(act, key=lambda e: e.ehp / max(1e-6, shot_dmg(d, e, enemies, t, ammo)))
    for tag in ('giant', 'shielder', 'marksman'):
        c = [e for e in act if tag in e.tags]
        if c:
            return min(c, key=lambda e: e.ehp)
    pool = [e for e in act if 'rush' not in e.tags] or act
    return min(pool, key=lambda e: e.ehp / max(1e-6, shot_dmg(d, e, enemies, t, ammo)))


def simulate(comp, stage):
    defs = build_defs(comp, stage['wmap'], stage['armor'], stage.get('field_cover'))
    enemies = stage['wave']()
    ammo = stage['ammo']
    focus = stage.get('enemy_focus', False)
    t, taken = 0.0, 0.0
    while t < T_MAX:
        for e in enemies:
            if not e.active(t):
                continue
            k = SUPP_SPD if t < e.supp_until else 1.0
            if 'rush' in e.tags and e.dist > 1.5:
                e.dist = max(1.5, e.dist - e.speed * k * DT)
            elif e.advance > 0 and t >= e.t_act + e.adv_after and e.dist > e.adv_min:
                e.dist = max(e.adv_min, e.dist - e.advance * k * DT)
        cl = clusters(enemies, t)
        g_used, s_used = set(), set()
        for d in defs:
            if not d.alive:
                continue
            d.timer += DT
            if d.timer < d.w['cycle']:
                continue
            if d.role in ('A', 'P'):
                e = choose_single(d, enemies, t, ammo)
                if e is None:
                    continue
                d.timer = 0.0
                e.ehp -= shot_dmg(d, e, enemies, t, ammo)
                if e.ehp <= 0:
                    e.alive = False
            else:
                cand = [(cid, m) for cid, m in cl.items() if any(x.alive and in_rng(d, x) for x in m)]
                if not cand:
                    continue
                used = g_used if d.role == 'G' else s_used
                if d.role == 'G':
                    cand.sort(key=lambda c: (c[0] in used, -sum(1 for x in c[1] if x.alive), -sum(x.ehp for x in c[1] if x.alive)))
                else:
                    def sp(c):
                        cid, m = c
                        r = any('rush' in x.tags and x.dist <= 16 for x in m)
                        out = sum(x.dps for x in m if x.alive and t >= x.immune_until)
                        return (cid in used, not r, -out)
                    cand.sort(key=sp)
                cid, mem = cand[0]
                used.add(cid)
                d.timer = 0.0
                mem = [x for x in mem if x.alive and in_rng(d, x)]
                if not mem:
                    continue
                center = max(mem, key=lambda x: x.ehp)
                for x in mem:
                    f = 1.0 if (d.role == 'S' or x is center) else d.w['splash']
                    x.ehp -= shot_dmg(d, x, enemies, t, ammo) * f
                    if d.role == 'G':
                        x.shred_until = t + SHRED['durationSec']
                    elif t >= x.immune_until:
                        x.supp_until = t + SUPP['lingerSec']
                    if x.ehp <= 0:
                        x.alive = False
        for e in enemies:
            if e.alive and e.flee_ratio is not None and e.ehp <= e.ehp0 * e.flee_ratio:
                e.alive, e.fled = False, True
        for e in enemies:
            if e.alive and t < e.supp_until:
                e.supp_run += DT
                if e.supp_run >= SUPP['diminishingReturns']['continuousSec']:
                    e.immune_until, e.supp_until, e.supp_run = t + SUPP['diminishingReturns']['immuneSec'], t, 0.0
            else:
                e.supp_run = 0.0
        alive_d = [d for d in defs if d.alive]
        if not alive_d:
            break
        front_alive = any(d.row == 1 for d in alive_d)
        for e in enemies:
            if not e.active(t) or e.dist > e.fire_rng:
                continue
            if 'rush' in e.tags:
                pool = [d for d in alive_d if d.row == 1] or alive_d
                tg = [(d, 1.0) for d in pool]
            else:
                tg = [(d, ROW_W[d.row] if front_alive else 1.0) for d in alive_d]
            if focus:   # 최악 가정: 가장 다친 대상 1명에게 집중
                best = min((d for d, _ in tg), key=lambda d: d.ehp)
                tg = [(best, 1.0)]
            tw = sum(w for _, w in tg)
            out = e.dps * e.acc * (SUPP_OUT if t < e.supp_until else 1.0)
            for d, wgt in tg:
                cov = 0.0 if e.dist <= CLOSE_TILES else d.cover
                dm = out * (wgt / tw) * (1 - cov) * amult(d.phys if e.track == 'phys' else d.energy) * DT
                d.ehp -= dm
                taken += dm
        for d in defs:
            if d.alive and d.ehp <= 0:
                d.alive = False
        t += DT
        if not any(e.alive for e in enemies):
            break
    won = not any(e.alive for e in enemies) and any(d.alive for d in defs)
    team = sum(d.ehp0 for d in defs)
    return dict(comp=''.join(comp), won=won, time=round(t, 1),
                downed=sum(1 for d in defs if not d.alive),
                fled=sum(1 for e in enemies if e.fled),
                loss=round(100 * min(taken, team) / team, 1),
                worst_ehp_pct=round(100 * max(0.0, min(d.ehp for d in defs)) / COLONIST_EHP, 1))


# ---------------------------------------------------------------------------
# 시나리오 (수치는 JSON, 여기에는 구성·배치만)
# ---------------------------------------------------------------------------
def W(**roles):
    return {r: _weapon(k) for r, k in roles.items()}


R = lambda tier, cl, **kw: spawn('raider_rifle', tier, cl, **kw)
Mk = lambda tier, cl, **kw: spawn('raider_marksman', tier, cl, **kw)
Ru = lambda tier, cl, **kw: spawn('raider_rusher', tier, cl, **kw)
H = lambda cl, **kw: spawn('raider_heavy', 'T3', cl, **kw)
D = lambda cl, **kw: spawn('purifier_drone', 'T4', cl, **kw)
I = lambda cl, **kw: spawn('purifier_infantry', 'T4', cl, **kw)
Sh = lambda cl, **kw: spawn('purifier_shielder', 'T4', cl, **kw)
Sg = lambda cl, **kw: spawn('purifier_siege', 'T4', cl, **kw)

STAGES = {
    'S1': dict(label='3명 · 1막 초중반 (돌격/저격)', n=3, roles='AP',
               wmap=W(A='carbine_t2', P='hunting_rifle_t2'), armor=armor_of(2), ammo='standard', waves={
        '견제형': lambda: [R('T2', 0), R('T2', 0), Mk('T2', 2), Ru('T2', 3)],
        '돌격형': lambda: [R('T2', 0), Mk('T2', 2), Ru('T2', 3), Ru('T2', 3, t=15)],
        '사수형': lambda: [R('T2', 0), Mk('T2', 2), Mk('T2', 4), Ru('T2', 3)],
    }),
    'S2': dict(label='5명 · 1막 후반~2막 초 (4역할)', n=5, roles='APGS',
               wmap=W(A='carbine_t2', P='hunting_rifle_t2', G='grenade_launcher_t3', S='shock_suppressor_t3'),
               armor=armor_of(3), ammo='armor_piercing', waves={
        '견제형': lambda: [R('T3', 0), R('T3', 0), R('T3', 0), R('T3', 1, dist=15), Mk('T3', 4), Ru('T3', 2), H(3)],
        '돌격형': lambda: [R('T3', 0), R('T3', 0), Mk('T3', 4), Ru('T3', 2), Ru('T3', 2), Ru('T3', 2), H(3)],
        '공성형': lambda: [R('T3', 0), R('T3', 0), R('T3', 0), Mk('T3', 4), Ru('T3', 2), H(3), H(5, t=28)],
    }),
    'S3': dict(label='7명 · 2막 후반 정화 기계', n=7, roles='APGS',
               wmap=W(A='alloy_assault_t4', P='alloy_railgun_t4', G='grenade_launcher_t4', S='shock_suppressor_t4'),
               armor=armor_of(4), ammo='alloy', waves={
        '기계 혼성': lambda: [*(D(0) for _ in range(6)), I(1), I(1), Sh(1), I(2, dist=14), I(2, dist=14), I(2, dist=14), Sg(3)],
        '드론 러시': lambda: [*(D(0) for _ in range(6)), *(D(4, t=16) for _ in range(4)), I(1), I(1), Sh(1), Sg(3)],
        '중장 공성': lambda: [*(D(0) for _ in range(4)), I(1), I(1), Sh(1), I(2, dist=14), I(2, dist=14), I(2, dist=14),
                          Sg(3), Sg(5, t=30)],
        '인간+기계': lambda: [R('T4', 6), R('T4', 6), R('T4', 6), Mk('T4', 7), Ru('T4', 8), Ru('T4', 8),
                          *(D(0) for _ in range(4)), I(1), I(1), Sh(1), Sg(3)],
    }),
}


def badness(r):
    """패배 +200 / 받은 피해율(%) / 소요 시간 × 0.15 — 낮을수록 좋음"""
    return (200 if not r['won'] else 0) + r['loss'] + 0.15 * r['time']


def run_stage(key):
    st = STAGES[key]
    combos = list(itertools.combinations_with_replacement(st['roles'], st['n']))
    table = {}
    for wname, wave in st['waves'].items():
        stg = dict(wmap=st['wmap'], armor=st['armor'], ammo=st['ammo'], wave=wave)
        for c in combos:
            table.setdefault(''.join(c), {})[wname] = simulate(c, stg)
    return table


def fmt(r):
    return f"{'승' if r['won'] else '패'} {r['time']:5.1f}s 피해{r['loss']:5.1f}% 다운{r['downed']}"


def summarize(key, table, top=6, quiet=False):
    waves = list(STAGES[key]['waves'])
    rows = [(c, len(set(c)), max(badness(rs[w]) for w in waves), sum(badness(rs[w]) for w in waves) / len(waves), rs)
            for c, rs in table.items()]
    if not quiet:
        print('=' * 80)
        print(f'{key} {STAGES[key]["label"]}  웨이브 변형: {waves}')
        for w in waves:
            best = min(rows, key=lambda r: badness(r[4][w]))
            bm = min((r for r in rows if r[1] == 1), key=lambda r: badness(r[4][w]))
            print(f'   {w:8s} 최적 {best[0]:8s} {fmt(best[4][w])} | 최적 단일 {bm[0]:8s} {fmt(bm[4][w])}')
        print('-- 최악 웨이브 기준 강건 조합 Top')
        for c, k, worst, avg, _ in sorted(rows, key=lambda r: (r[2], r[3]))[:top]:
            print(f'   {c:8s} 역할수={k} 최악={worst:6.1f} 평균={avg:6.1f}')
        print('-- 단일 도배')
        for c, k, worst, avg, _ in sorted([r for r in rows if r[1] == 1], key=lambda r: r[2]):
            print(f'   {c:8s} 최악={worst:6.1f} 평균={avg:6.1f}')
    return rows


def assert_mixing_optimal(quiet=False):
    """회귀 테스트 ①: 각 단계의 강건 최적 조합이 단일 도배가 아니고 최소 역할 수를 만족."""
    need = {'S1': 2, 'S2': 3, 'S3': 4}
    for key, k_min in need.items():
        rows = summarize(key, run_stage(key), top=3, quiet=quiet)
        best = min(rows, key=lambda r: (r[2], r[3]))
        assert best[1] >= k_min, f'{key}: 강건 최적 {best[0]} 역할수 {best[1]} < {k_min}'
    print('OK ① 혼합 최적성: 3명=2역할 이상, 5명=3역할 이상, 7명=4역할이 강건 최적')


# ---------------------------------------------------------------------------
# 회귀 테스트 ②: 1막 극초반 (T1 권총 3명 · 비폐쇄 야전) 페이싱
# ---------------------------------------------------------------------------
EARLY_WMAP = W(A='pistol_t1')
EARLY_ARMOR = armor_of(1)
EARLY_WAVES = {
    '약탈자 1명':        lambda: [R('T1', 0)],
    '약탈자 2명':        lambda: [R('T1', 0), R('T1', 0)],
    '약탈자+돌격병':     lambda: [R('T1', 0), Ru('T1', 1)],
}
EARLY_COVERS = {
    '자연 엄폐(나무 30%)': COVER['tree']['coverRatio'],
    '토낭(45%)': COVER['sandbag']['coverRatio'],
    '무엄폐(초보 실수)': 0.0,
}


def duel_ttk(w, target_cover, target_armor_phys, target_ehp):
    """1:1 기대 TTK(초)."""
    dps = w['dmg'] * w['shots'] / w['cycle'] * w['acc'] * (1 - target_cover) * amult(target_armor_phys)
    return target_ehp / dps


def early_pacing(quiet=False):
    lo, hi = C['tempoTargets']['earlyFieldDuelTtkSec']
    pistol = EARLY_WMAP['A']
    raider = C['enemies']['raider_rifle']
    rt1 = dict(raider, **raider['tierOverrides']['T1'])
    tree = COVER['tree']['coverRatio']
    ttk_c2r = duel_ttk(pistol, tree, raider['defenseByTier']['T1']['physical'], raider['ehp'])
    r_dps = rt1['dps'] * rt1['accuracy'] * (1 - tree) * amult(EARLY_ARMOR[0])
    ttk_r2c = COLONIST_EHP / r_dps
    rows = []
    for n in (3, 2):
        for cname, cov in EARLY_COVERS.items():
            for wname, wave in EARLY_WAVES.items():
                for focus in (False, True):
                    stg = dict(wmap=EARLY_WMAP, armor=EARLY_ARMOR, ammo='standard', wave=wave,
                               field_cover=cov, enemy_focus=focus)
                    r = simulate(('A',) * n, stg)
                    rows.append((n, cname, wname, focus, r))
    if not quiet:
        print('=' * 80)
        print('S0 1막 극초반 · T1 권총 · 비폐쇄 야전')
        print(f'   1:1 TTK(양측 나무 30%): 정착민→부랑 약탈자 {ttk_c2r:.1f}s / 부랑 약탈자→정착민 {ttk_r2c:.1f}s')
        for n, cname, wname, focus, r in rows:
            tag = '집중사격' if focus else '분산사격'
            print(f'   대응 {n}명 {cname:14s} {wname:10s} {tag}: {fmt(r)} 퇴각{r["fled"]} 최저 생존 eHP {r["worst_ehp_pct"]:5.1f}%')
    assert lo <= ttk_c2r <= hi, f'극초반 1:1 TTK {ttk_c2r:.1f}s 가 목표 {lo}~{hi}s 밖'
    # 학습 곡선 기준 (집중사격 최악 가정 포함)
    #  ① 어떤 경우에도 대응 인원 전원 행동불능(=패배)이 없다
    #  ② 3명 대응이면 무엄폐 실수에도 쓰러지는 인원 0
    #  ③ 2명만 대응(무예고 기습)해도 쓰러지는 인원 최대 1
    assert all(r['won'] for *_, r in rows), '극초반 시나리오에서 대응 인원 전원 행동불능 발생'
    assert all(r['downed'] == 0 for n, *_, r in rows if n == 3), '3명 대응에서 쓰러짐 발생'
    assert all(r['downed'] <= 1 for n, *_, r in rows if n == 2), '2명 대응에서 2명 이상 쓰러짐'
    print(f'OK ② 극초반 페이싱: 1:1 TTK {ttk_c2r:.1f}s(목표 {lo}~{hi}s), 전 시나리오 패배 0')
    return rows, ttk_c2r, ttk_r2c


def check_constants():
    ehp = derived_colonist_ehp()
    assert abs(ehp - COLONIST_EHP) < 1.0, f'colonistEhp {COLONIST_EHP} 와 부위 수치 유도값 {ehp:.2f} 불일치'
    print(f'OK ⓪ 상수 정합: 부위 HP·통증·피격 분배 → eHP {ehp:.1f} ≈ {COLONIST_EHP}')


if __name__ == '__main__':
    report = '--report' in sys.argv
    check_constants()
    assert_mixing_optimal(quiet=not report)
    early_pacing(quiet=not report)
    print('\n전체 회귀 테스트 통과')
