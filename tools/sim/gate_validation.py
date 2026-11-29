"""정문 유효성 검증 프로토타입 (56×56 맵 · v0.6 규칙 vs 보강 규칙)

실행:
    python3 tools/sim/gate_validation.py            # 엣지 케이스 회귀 테스트
    python3 tools/sim/gate_validation.py --report   # 케이스별 상세 수치 + 지도 출력

타일 기호
    .  빈 땅        T  야생 나무(통행 가능·엄폐)   =  방호벽/토낭/철조망(통행 가능)
    #  인공 벽      D  문(전투 소집 시 봉쇄)        R  자연 바위 언덕(통행 불가)
    G  정문         H  쉘터 해치(기지 중심)
"""
from __future__ import annotations

import json
import sys
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
C = json.loads((ROOT / 'data' / 'combat_constants.json').read_text(encoding='utf-8'))
GV = C['gate']['validation']

W = H_ = 56
PASSABLE = set('.T=GH')
NATURAL = set('R')
N4 = ((1, 0), (-1, 0), (0, 1), (0, -1))
N8 = N4 + ((1, 1), (1, -1), (-1, 1), (-1, -1))


# ---------------------------------------------------------------------------
# 지도 빌더
# ---------------------------------------------------------------------------
class Grid:
    def __init__(self):
        self.g = [['.'] * W for _ in range(H_)]

    def set(self, x, y, c):
        if 0 <= x < W and 0 <= y < H_:
            self.g[y][x] = c

    def rect(self, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.set(x, y, c)

    def box(self, x0, y0, x1, y1, c='#'):
        for x in range(x0, x1 + 1):
            self.set(x, y0, c); self.set(x, y1, c)
        for y in range(y0, y1 + 1):
            self.set(x0, y, c); self.set(x1, y, c)

    def hline(self, x0, x1, y, c='#'):
        for x in range(min(x0, x1), max(x0, x1) + 1):
            self.set(x, y, c)

    def vline(self, x, y0, y1, c='#'):
        for y in range(min(y0, y1), max(y0, y1) + 1):
            self.set(x, y, c)

    def at(self, x, y):
        return self.g[y][x]

    def find(self, c):
        return next((x, y) for y in range(H_) for x in range(W) if self.g[y][x] == c)

    def render(self, x0=0, y0=0, x1=W - 1, y1=H_ - 1):
        return '\n'.join(''.join(self.g[y][x0:x1 + 1]) for y in range(y0, y1 + 1))


def base(g: Grid, x0=20, y0=22, x1=36, y1=38, gate=(28, 22)):
    """표준 기지: 사각 외벽 + 북쪽 정문 + 중심 해치."""
    g.box(x0, y0, x1, y1, '#')
    g.set(*gate, 'G')
    g.set((x0 + x1) // 2, (y0 + y1) // 2, 'H')
    return g


# ---------------------------------------------------------------------------
# 판정 유틸
# ---------------------------------------------------------------------------
def inb(x, y):
    return 0 <= x < W and 0 <= y < H_


def flood(g: Grid, seeds, ok, nbrs=N4):
    seen = set()
    q = deque()
    for s in seeds:
        if ok(*s) and s not in seen:
            seen.add(s); q.append(s)
    while q:
        x, y = q.popleft()
        for dx, dy in nbrs:
            n = (x + dx, y + dy)
            if inb(*n) and n not in seen and ok(*n):
                seen.add(n); q.append(n)
    return seen


def bfs_dist(ok, seeds, nbrs=N4):
    dist = {}
    q = deque()
    for s in seeds:
        if ok(*s) and s not in dist:
            dist[s] = 0; q.append(s)
    while q:
        x, y = q.popleft()
        for dx, dy in nbrs:
            n = (x + dx, y + dy)
            if inb(*n) and n not in dist and ok(*n):
                dist[n] = dist[(x, y)] + 1; q.append(n)
    return dist


def border_tiles():
    return [(x, y) for y in range(H_) for x in range(W) if x in (0, W - 1) or y in (0, H_ - 1)]


def facing_of(g: Grid, gate, ext):
    for dx, dy in N4:
        n = (gate[0] + dx, gate[1] + dy)
        if n in ext:
            return (dx, dy)
    return None


def half_disc(gate, face, r):
    gx, gy = gate
    fx, fy = face
    out = []
    for y in range(gy - r, gy + r + 1):
        for x in range(gx - r, gx + r + 1):
            dx, dy = x - gx, y - gy
            if dx * fx + dy * fy >= 1 and dx * dx + dy * dy <= r * r:
                out.append((x, y))
    return out


# ---------------------------------------------------------------------------
# v0.6 규칙 (문서 그대로 순진하게 구현)
# ---------------------------------------------------------------------------
def validate_v06(g: Grid, r=None):
    r = r or GV['halfDiscRadiusTiles']
    gate = g.find('G')
    passable = lambda x, y: g.at(x, y) in PASSABLE and g.at(x, y) != 'G'
    ext = flood(g, border_tiles(), passable, N8)          # 8방향 flood fill (문서 미지정 → 흔한 구현)
    face = facing_of(g, gate, ext)
    if face is None:
        return dict(ok=False, reason='정문 바깥이 외부와 연결되지 않음')
    hd = [p for p in half_disc(gate, face, r) if inb(*p)]   # 맵 밖 타일은 무시 (문서 미지정)
    den = [p for p in hd if g.at(*p) not in NATURAL]
    num = [p for p in den if p in ext]
    ratio = len(num) / max(1, len(den))
    return dict(ok=ratio >= GV['minOpenRatio'], ratio=round(ratio, 2), open=len(num), den=len(den),
                reason='' if ratio >= GV['minOpenRatio'] else f'개방률 {ratio:.0%} < {GV["minOpenRatio"]:.0%}')


# ---------------------------------------------------------------------------
# 보강 규칙 (제안) — 전부 flood fill / BFS 몇 번으로 끝남
# ---------------------------------------------------------------------------
GP = C['gate']['validationProposed']
PROPOSED = dict(
    minPassageWidth=GP['minPassageWidthTiles'],            # ① 열림 연산(침식→외부 연결→팽창) 폭
    connectivity=GP['connectivity'],                       # ② 경로탐색과 같은 4방향 (구현 규약)
    minStagingDepthTiles=GP['minStagingDepthTiles'],       # ④ 정문 정면 → 맵 끝 집결 거리
    minOpenTilesAbsolute=GP['minOpenTilesAbsolute'],       # ⑤ 집결 공간 절대량
    gateFrontReachMax=GP['gateFrontReachMaxSteps'],        # ⑥ 정문 앞 근접성
    maxDetourRatio=GP['maxDetourRatio'], detourSlackTiles=GP['detourSlackTiles'],  # ⑦ 우회율
    singleOpening=GP['singleOpening'],                     # ⑧ 단일 개구부 (구조 전제)
)


def validate_proposed(g: Grid, r=None, P=PROPOSED, skip=frozenset()):
    r = r or GV['halfDiscRadiusTiles']
    gate = g.find('G')
    hatch = g.find('H')
    pas = lambda x, y: g.at(x, y) in PASSABLE
    pas_ng = lambda x, y: g.at(x, y) in PASSABLE and g.at(x, y) != 'G'
    res = dict(ok=True, reasons=[])

    def fail(msg):
        res['ok'] = False
        res['reasons'].append(msg)

    # ⑧ 단일 개구부 (구조 검사 — 실패 시 이후 검사 생략)
    NB = N8 if 'conn4' in skip else N4
    reach_closed = flood(g, border_tiles(), pas_ng, NB)
    if 'single' not in skip and hatch in reach_closed:
        fail('정문 외 개구부 존재(정문을 막아도 해치에 도달)')
        return res
    if 'single' not in skip and hatch not in flood(g, border_tiles(), pas, NB):
        fail('정문을 열어도 기지에 진입 불가(4방향 기준 봉쇄)')
        return res
    face = facing_of(g, gate, reach_closed)
    if face is None:
        fail('정문 바깥이 외부와 연결되지 않음')
        return res

    # ④ 집결 깊이: 정문 정면으로 맵 끝까지
    gx, gy = gate
    fx, fy = face
    depth = {(0, -1): gy, (0, 1): H_ - 1 - gy, (-1, 0): gx, (1, 0): W - 1 - gx}[(fx, fy)]
    res['depth'] = depth
    if 'depth' not in skip and depth < P['minStagingDepthTiles']:
        fail(f'정문 정면 집결 거리 {depth} < {P["minStagingDepthTiles"]}타일')

    # ① 열림 연산: 침식(3×3 전부 통행 가능, 맵 밖은 외부 세계라 통행 가능) → 외부 연결 → 팽창
    half = P['minPassageWidth'] // 2

    def wide(x, y):
        if not pas_ng(x, y):
            return False
        for dy in range(-half, half + 1):
            for dx in range(-half, half + 1):
                nx, ny = x + dx, y + dy
                if inb(nx, ny) and not pas_ng(nx, ny):
                    return False
        return True

    if 'width' in skip:
        wide = pas_ng
    seeds = [p for p in border_tiles() if wide(*p)]
    wide_dist = bfs_dist(wide, seeds, NB)
    core = set(wide_dist)
    opened = set(core)
    for (x, y) in core:
        for dy in range(-half, half + 1):
            for dx in range(-half, half + 1):
                n = (x + dx, y + dy)
                if inb(*n) and pas_ng(*n):
                    opened.add(n)

    hd = [p for p in half_disc(gate, face, r) if inb(*p)]
    den = [p for p in hd if g.at(*p) not in NATURAL]            # ③ 바위·맵 밖 제외
    num = [p for p in den if p in opened]
    ratio = len(num) / max(1, len(den))
    res.update(ratio=round(ratio, 2), open=len(num), den=len(den))
    if ratio < GV['minOpenRatio']:
        fail(f'넓은 개방률 {ratio:.0%} < {GV["minOpenRatio"]:.0%}')
    if 'absolute' not in skip and len(num) < P['minOpenTilesAbsolute']:
        fail(f'넓은 개방 타일 {len(num)} < {P["minOpenTilesAbsolute"]}')

    # ⑥ 정문 앞 근접성
    front = (gx + fx, gy + fy)
    near = bfs_dist(pas_ng, [front], NB)
    reach = [(d, p) for p, d in near.items() if p in core and d <= (99 if 'front' in skip else P['gateFrontReachMax'])]
    if not reach:
        fail(f'정문 앞 {P["gateFrontReachMax"]}걸음 안에 폭 3 공간 없음(터널형 정문)')
        return res
    # ⑦ 우회율
    d0, p0 = min(reach)
    path = wide_dist[p0]
    straight = min(p0[0], p0[1], W - 1 - p0[0], H_ - 1 - p0[1])
    res.update(path=path, straight=straight)
    if 'detour' not in skip and path > P['maxDetourRatio'] * straight + P['detourSlackTiles']:
        fail(f'외부→정문 앞 경로 {path} > 직선 {straight}×{P["maxDetourRatio"]}+{P["detourSlackTiles"]} (장회랑)')
    return res


# ---------------------------------------------------------------------------
# 테스트 지도
# ---------------------------------------------------------------------------
def L1():
    """정직한 정문: 북쪽 개활지."""
    return base(Grid())


def L2():
    """자연 바위 언덕이 정문 앞 반원에 일부 걸침 (v0.6 '바위 제외' 의도 케이스)."""
    g = base(Grid())
    g.rect(21, 13, 26, 18, 'R')   # 6×6
    g.rect(31, 15, 35, 19, 'R')   # 5×5
    g.rect(27, 6, 30, 9, 'R')     # 4×4
    return g


def L3():
    """방어 구조물(방호벽·토낭·철조망)과 나무가 정문 앞에 있음."""
    g = base(Grid())
    g.hline(25, 31, 20, '=')
    g.hline(24, 32, 16, '=')
    for x in range(22, 36, 3):
        g.set(x, 12, 'T')
    return g


def L4():
    """기지가 맵 북쪽 가장자리 근처, 정문은 남쪽(맵 안쪽)을 향함."""
    g = Grid()
    g.box(20, 2, 36, 18, '#')
    g.set(28, 18, 'G')
    g.set(28, 10, 'H')
    return g


def L5():
    """자연 바위 U자 분지 + 폭 3 협곡이 유일한 출입로 (정상 지형 허용)."""
    g = base(Grid())
    g.rect(0, 6, 25, 9, 'R'); g.rect(29, 6, 55, 9, 'R')   # 북쪽 띠, x 26..28 = 폭 3 협곡
    g.rect(0, 10, 9, 55, 'R'); g.rect(46, 10, 55, 55, 'R') # 동·서 절벽
    g.rect(10, 50, 45, 55, 'R')                             # 남쪽 절벽
    return g

def E1():
    """외곽 회랑: 정문 앞 넓은 마당을 벽으로 감싸고 1칸 뱀 회랑으로만 외부와 연결."""
    g = base(Grid())
    g.box(16, 8, 40, 22, '#')
    g.set(28, 22, 'G')
    g.set(16, 15, '.')            # 서쪽 벽에 1칸 출입구
    # 출입구 밖 1칸 지그재그 회랑
    g.vline(14, 2, 15); g.vline(12, 2, 15)
    g.hline(12, 14, 15); g.set(13, 15, '.'); g.set(14, 15, '.'); g.set(15, 15, '.')
    g.hline(12, 14, 16)
    g.set(15, 14, '#'); g.set(15, 16, '#')
    for y in range(2, 15):
        g.set(13, y, '.')
    g.set(13, 1, '.'); g.set(13, 0, '.')
    return g


def E2():
    """바위 터널: 정문 앞을 자연 바위로 덮고 1칸 터널만 채굴 (바위 분모 제외 악용)."""
    g = base(Grid())
    g.rect(14, 4, 42, 21, 'R')
    for y in range(4, 22):
        g.set(28, y, '.')
    g.rect(27, 0, 29, 3, '.')
    return g


def E3():
    """기둥 밭: 정문 앞 반원에 2칸 간격 기둥을 심어 1칸 통로 격자로 만듦 (개방률 75%로 통과 시도)."""
    g = base(Grid())
    for y in range(8, 22):
        for x in range(14, 43):
            if x % 2 == 0 and y % 2 == 0:
                g.set(x, y, '#')
    g.set(28, 21, '.')
    return g

def E4():
    """2칸 폭 지그재그 회랑으로만 연결된 정문 앞 마당."""
    g = base(Grid())
    g.box(16, 8, 40, 22, '#')
    g.set(28, 22, 'G')
    g.rect(16, 14, 16, 15, '.')   # 서쪽 벽 2칸 출입구
    g.rect(10, 0, 15, 16, '#')
    for y in range(0, 16):
        g.set(12, y, '.'); g.set(13, y, '.')
    g.rect(12, 14, 15, 15, '.')
    return g


def E5():
    """대각선 누수: 정문 앞 삼각 마당을 모서리만 맞닿은 대각선 벽(Λ)으로 봉쇄 — 8방향 flood fill만 새어 들어감."""
    g = base(Grid())
    for i in range(0, 8):
        g.set(28 - i, 14 + i, '#')
        g.set(28 + i, 14 + i, '#')
    return g

def E6():
    """정문이 맵 가장자리를 3칸 앞에서 바라봄 (맵 밖 분모 무시 악용)."""
    g = Grid()
    g.box(20, 3, 36, 19, '#')
    g.set(28, 3, 'G')
    g.set(28, 11, 'H')
    return g


def E7():
    """3칸 폭 장회랑: 침식 검사는 통과하는 긴 뱀 회랑(약 150칸) 끝에 정문 앞 마당."""
    g = base(Grid())
    g.box(14, 6, 42, 22, '#')
    g.set(28, 22, 'G')
    g.rect(0, 0, 13, 55, '#')
    g.rect(1, 1, 3, 55, '.')      # 레인 A: 남쪽 맵 끝에서 진입 → 북으로
    g.rect(1, 1, 7, 3, '.')       # A→B 상단 회전
    g.rect(5, 1, 7, 52, '.')      # 레인 B: 남으로
    g.rect(5, 50, 11, 52, '.')    # B→C 하단 회전
    g.rect(9, 8, 11, 52, '.')     # 레인 C: 북으로
    g.rect(9, 8, 14, 10, '.')     # 마당 서벽 3칸 출입구
    return g

def E9():
    """추가 개구부: 정문 외에 외벽 남쪽에 1칸 틈 (비폐쇄 판정 → 틈이 사실상 1칸 킬존)."""
    g = base(Grid())
    g.set(28, 38, '.')
    return g


def E10():
    """터널형 정문: 정문 바로 앞을 1칸 폭 직선 벽 통로(7칸)로 연장."""
    g = base(Grid())
    g.vline(27, 15, 21); g.vline(29, 15, 21)
    return g


def E11():
    """바위 3칸 직선 터널: 정문 앞을 바위로 덮고 폭 3 직선 터널을 맵 끝까지 채굴 (폭·우회율 통과 + 바위 제외 악용)."""
    g = base(Grid())
    g.rect(10, 0, 46, 21, 'R')
    g.rect(27, 0, 29, 21, '.')
    return g


def E12():
    """바위 5칸 직선 터널: 폭 5로 넓힌 채굴 터널 (경계 사례)."""
    g = base(Grid())
    g.rect(10, 0, 46, 21, 'R')
    g.rect(26, 0, 30, 21, '.')
    return g


def N1():
    """자연 협곡 폭 2가 유일한 출입로 (맵 생성 규칙으로 금지해야 하는 지형)."""
    g = L5()
    g.set(28, 6, 'R'); g.set(28, 7, 'R'); g.set(28, 8, 'R'); g.set(28, 9, 'R')
    return g

RADII = (8, 9, 10)

CASES = {
    'L1 정직한 개활지 정문':               (L1, True),
    'L2 자연 바위 언덕 3개 근접':          (L2, True),
    'L3 방어 구조물·나무 배치':            (L3, True),
    'L4 가장자리 기지·안쪽 정문':          (L4, True),
    'L5 자연 분지·폭 3 협곡':              (L5, True),
    'E1 외곽 1칸 뱀 회랑':                 (E1, False),
    'E2 바위 1칸 터널(바위 제외 악용)':    (E2, False),
    'E3 기둥 밭(1칸 통로 격자)':           (E3, False),
    'E4 2칸 폭 회랑':                      (E4, False),
    'E5 대각선 벽 누수':                   (E5, False),
    'E6 맵 가장자리를 바라보는 정문':      (E6, False),
    'E7 3칸 폭 장회랑':                    (E7, False),
    'E9 정문 외 1칸 틈':                   (E9, False),
    'E10 터널형 정문(1칸 직선 통로)':      (E10, False),
    'E11 바위 3칸 직선 터널':              (E11, False),
    'N1 자연 협곡 폭 2(맵 생성 금지)':     (N1, False),
}


def run(report=False):
    rows = []
    for name, (fn, legit) in CASES.items():
        out = {}
        for r in RADII:
            g = fn()
            out[r] = (validate_v06(g, r), validate_proposed(g, r))
        rows.append((name, legit, out))
    if report:
        print(f'{"케이스":34s} 기대 | v0.6(r=8/9/10) | 보강(r=8/9/10) | 보강 실패 사유(r=9)')
        for name, legit, out in rows:
            v = '/'.join('통과' if out[r][0]['ok'] else '거부' for r in out)
            p = '/'.join('통과' if out[r][1]['ok'] else '거부' for r in out)
            why = '; '.join(out[9][1]['reasons']) or '-'
            print(f'{name:34s} {"허용" if legit else "차단"} | {v:9s} | {p:9s} | {why}')
    # 회귀 판정: 보강 규칙은 허용 케이스를 모두 통과, 꼼수 케이스를 모두 거부 (r=8, 10 양쪽)
    bad = []
    for name, legit, out in rows:
        for r, (v6, pr) in out.items():
            if pr['ok'] != legit:
                bad.append(f'{name} r={r}: 보강 규칙 {"통과" if pr["ok"] else "거부"} (기대 {"허용" if legit else "차단"})')
    leaks = [name for name, legit, out in rows if not legit and any(out[r][0]['ok'] for r in out)]
    assert not bad, '보강 규칙 오판정: ' + ' / '.join(bad)
    edge = {r: validate_proposed(E12(), r) for r in (8, 9, 10)}
    if report:
        print('-- 경계 사례 E12 바위 5칸 직선 터널 (반경 선택 근거)')
        for r, v in edge.items():
            print(f'   r={r}: {"통과" if v["ok"] else "거부"} (열림 개방 {v.get("open")}칸 / 기준 {PROPOSED["minOpenTilesAbsolute"]})')
    print(f'OK 정문 검증: 보강 규칙이 허용 {sum(l for _, l, _ in rows)}종 통과 · 꼼수 {sum(not l for _, l, _ in rows)}종 거부 (r=8,9,10)')
    print(f'   v0.6 규칙이 통과시킨 꼼수: {len(leaks)}종 → {", ".join(leaks)}')
    return rows, leaks


CHECKS = {
    'width': '① 폭 3 열림 연산', 'conn4': '② 4방향 연결', 'depth': f"④ 집결 깊이 {PROPOSED['minStagingDepthTiles']}",
    'absolute': f"⑤ 절대량 {PROPOSED['minOpenTilesAbsolute']}", 'front': '⑥ 정문 앞 3걸음', 'detour': '⑦ 우회율', 'single': '⑧ 단일 개구부',
}


def blueprint_guard_demo(report=False):
    """건설 시점 거부: 유효한 정문(L1)에서 E1의 회랑 벽을 한 칸씩 짓는다고 가정하고, 처음으로 무효가 되는 칸에서 거부."""
    target = E1()
    g = L1()
    todo = [(x, y) for y in range(H_) for x in range(W) if target.at(x, y) != g.at(x, y)]
    todo.sort(key=lambda p: (p[1], p[0]))
    placed = 0
    for (x, y) in todo:
        before = g.at(x, y)
        g.set(x, y, target.at(x, y))
        v = validate_proposed(g)
        if not v['ok']:
            g.set(x, y, before)   # 배치 거부(붉은 미리보기)
            if report:
                print(f'   E1 회랑 벽 {len(todo)}칸 중 {placed}칸까지 허용 → ({x},{y}) 배치 시 거부: {"; ".join(v["reasons"])}')
            return placed, (x, y), v['reasons']
        placed += 1
    return placed, None, []


def ablation(report=False):
    """검사를 하나씩 끄고 새어 나가는 꼼수를 센다 → 꼭 필요한 검사(최소 집합) 판별."""
    out = {}
    for key, label in CHECKS.items():
        leaks = []
        for name, (fn, legit) in CASES.items():
            if legit:
                continue
            for r in RADII:
                if validate_proposed(fn(), r, skip=frozenset([key]))['ok']:
                    leaks.append(name.split()[0]); break
        out[key] = leaks
        if report:
            print(f'   {label:14s} 끄면 새는 꼼수: {", ".join(leaks) if leaks else "없음(다른 검사가 대신 막음)"}')
    return out


if __name__ == '__main__':
    rep = '--report' in sys.argv
    if '--map' in sys.argv:
        name = sys.argv[sys.argv.index('--map') + 1]
        fn = next(f for k, (f, _) in CASES.items() if k.startswith(name))
        print(fn().render(0, 0, 55, 40))
    else:
        run(report=rep)
        if rep:
            print('-- 검사 절제 실험')
            ablation(report=True)
            print('-- 건설 시점 거부 데모')
        placed, blocked, _ = blueprint_guard_demo(report=rep)
        assert blocked is not None, '회랑 완성 전 거부되지 않음'
        print(f'OK 건설 시점 거부: 회랑이 완성되기 전 {placed}칸째에서 배치 거부')
