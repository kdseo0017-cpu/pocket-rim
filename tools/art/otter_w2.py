"""
W2 시험 (가속 PR, 디렉터 2026-12-13): the path-B otter (길 B 3차, PR #48) baked in the GAME format, once per scarf
colour, for the runtime atlas.
  - poses = character_b3 unchanged: idle0 (chb2 idle), walk0~3 (walk B waddle), run0~3 (run A'), aim0~1 (shouldered
    aim + recoil, the Tripo rifle at config.OTTER_W2['rifleFaces'] faces). Idle / walk / run carry no rifle, so the
    same set is also the off-duty look (the roster has no separate casual individual).
  - scarf = which colonist (config.OTTER_W2['scarves'], chb2.recolour_material keeps the texture's luminance); the
    helmet keeps its texture (= one faction for every colonist).
  - each pose is frozen once and photographed per colour (the shadow pass is the same; the colour pass differs only
    inside the scarf).
  - the stride per cycle of walk B / run A' (character_b3.measure_stride) goes into report.json: the runtime's walk /
    run frame pacing (src/data/glRendererConfig.ts units.gait.*.strideTiles, plan A) copies the screen-x values.

    tools/art/.venv/bin/python tools/art/otter_w2.py     # ≈ 25 min on 4 CPU cores (176 sprites)
    tools/art/.venv/bin/python tools/art/pack.py         # -> public/art/atlas60/*.webp + manifest60.ts

Outputs: build/otter-w2/sprites/unit/<individual>/<action><frame>_<r|l>.{color,shadow}.png + build/otter-w2/
sprites.json (gitignored; pack.py merges it with build/60), build/otter-w2/report.json, review/otter-w2/scarf_colors.webp
(committed).
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
import time

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402

import character_b as chb  # noqa: E402
import character_b2 as chb2  # noqa: E402
import character_b3 as chb3  # noqa: E402
from studio import config  # noqa: E402
from studio.blender_studio import Studio  # noqa: E402
from studio.compose import SpriteBank  # noqa: E402

OUT = os.path.join(HERE, 'build', 'otter-w2')
REVIEW = os.path.join(HERE, 'review', 'otter-w2')
SIDES = chb.SIDES
GAITS = (('walk', 'walk'), ('run', 'run'))
#: Game ids of one individual, in the order of character_b3.GAME_IDS (22 sprites with both facings).
GAME_IDS = tuple(chb3.GAME_IDS)
log = chb.log


def individuals() -> list[str]:
    return [ind for ind, _label, _rgb in config.OTTER_W2['scarves']]


def sprite_id(individual: str, gid: str, side: str) -> str:
    return f'unit/{individual}/{gid}_{side}'


def split_gid(gid: str) -> tuple[str, int]:
    """'walk3' -> ('walk', 3)."""
    action = gid.rstrip('0123456789')
    return action, int(gid[len(action):])


def scarf_materials(rig) -> dict:
    """{individual: the rig material with only the scarf recoloured}."""
    lum = chb2.region_luminance(rig)
    parts = config.PART_GROUPS['scarf']
    return {ind: chb2.recolour_material(rig.mat, [(parts, rgb, lum['scarf'])], f'w2_{ind}')
            for ind, _label, rgb in config.OTTER_W2['scarves']}


def shoot_colours(st: Studio, meta: dict, mats: dict, me, info: dict, gid: str, side: str, yaw: float,
                  median: float, rifle=None, G=None, muzzle=None) -> None:
    """One frozen pose, one facing: a shot per scarf colour, written as unit/<individual>/<gid>_<side>."""
    action, frame = split_gid(gid)
    for ind, mat in mats.items():
        me.materials.clear()
        me.materials.append(mat)
        chb3.place_unit(st, me, yaw, rifle, G)
        sid = sprite_id(ind, gid, side)
        chb3.shoot_write(st, meta, [sid], info, yaw, median, muzzle, bank=OUT)
        meta[sid].update({'individual': ind, 'action': action, 'frame': frame, 'facing': side})


def studio_session(tmp: str, rig_path: str, rifle_rep: dict, report: dict) -> dict:
    st = Studio(tmp, float(config.ANGLES[0]))
    chb.enable_gloss_pass(st)
    meta: dict = {}
    rig = chb3.Rig(st, rig_path)
    report['roughMedian'] = round(rig.median, 4)
    mats = scarf_materials(rig)
    report['stride'] = {g: chb3.measure_stride(rig, g) for g, _ in GAITS}
    log('stride', report['stride'])

    chb2.pose_idle(rig)
    me, info = rig.frozen()
    for side, s in SIDES.items():
        shoot_colours(st, meta, mats, me, info, 'idle0', side, config.UNIT_YAW_DEG * s, rig.median)
    bpy.data.meshes.remove(me)
    log('idle shot')

    for gait, key in GAITS:
        for k in range(chb3.GAME_FRAMES):
            me, info = chb3.gait_mesh(rig, gait, k / chb3.GAME_FRAMES)
            for side, s in SIDES.items():
                shoot_colours(st, meta, mats, me, info, f'{key}{k}', side, config.UNIT_YAW_DEG * s, rig.median)
            bpy.data.meshes.remove(me)
        log('gait shot', gait)

    rifle = chb3.Rifle(st, rifle_rep, rig.median)
    for side, s in SIDES.items():
        for gid, k in (('aim0', 0.0), ('aim1', 1.0)):
            G, ai = chb3.pose_aim_b3(rig, rifle.points, s, k)
            me, info = rig.frozen()
            shoot_colours(st, meta, mats, me, info, gid, side, config.AIM_B3['bodyYawDeg'] * s, rig.median,
                          rifle, G, ai['muzzle'])
            bpy.data.meshes.remove(me)
    log('aim shot')
    with open(os.path.join(OUT, 'sprites.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
    return meta


# ---------------------------------------------------------------------------------------------------------------
# review sheet (Korean, for the director)
# ---------------------------------------------------------------------------------------------------------------

def review_scarves(bank: SpriteBank, path: str) -> str:
    """① every colour at zoom 64 (idle · run1 · aim0), ② all eight side by side at zoom 32 (the phone's default)."""
    margin, gap = 22, 10
    scarves = config.OTTER_W2['scarves']
    cells = []
    for ind, label, _rgb in scarves:
        row = chb2.hstack([chb2.solo(bank, sprite_id(ind, g, 'r'), 64) for g in ('idle0', 'run1', 'aim0')], 4)
        cells.append(chb3.vstack([chb3.text_block([(f'{label} ({ind})', 15, chb3.INK)], row.width, 2), row], 2))
    grid = [chb2.hstack(cells[i:i + 4], gap) for i in range(0, len(cells), 4)]
    items = [(sprite_id(ind, 'idle0', 'r'), (i - (len(scarves) - 1) / 2) * 0.9, 0.0) for i, (ind, _l, _c) in
             enumerate(scarves)]
    width = 0.9 * len(scarves) + 0.6
    group, _sc = chb3.panel(bank, items, 32, (-width / 2, chb2.SOLO_WIN[1], width, chb2.SOLO_WIN[3]))
    labels = chb3.text_block([('  ·  '.join(f'{i + 1} {label}' for i, (_ind, label, _c) in enumerate(scarves)),
                               15, chb3.INK2)], group.width, 2)
    checks = ['기본 확대(줌 32, 아래 ②)에서 스카프 색만으로 누가 누군지 구분되나요?',
              '헬멧 · 고글 · 조끼 · 털 색은 여덟 마리 모두 같은가요? (헬멧 = 진영, 스카프만 바뀜)',
              '조준 그림(aim0)에서 총이 스카프를 가려 색이 안 보이지 않나요?',
              f'정착민 i번 = 위 순서의 (i mod {len(scarves)})번째 색 — 시작 3명은 빨강 · 파랑 · 노랑']
    W = margin * 2 + max(max(g.width for g in grid), group.width)
    head_h = 54 + 26 + 22 * len(checks) + 12
    H = head_h + sum(66 + g.height + gap for g in grid) + 66 + labels.height + group.height + margin
    im, d = chb2.sheet(W, H)
    y = chb2.header(d, margin, f'스카프 색 {len(scarves)}벌 — 길 B 수달 (W2 게임 투입)', checks)
    chb.badge(d, margin, y, '①', '색마다 줌 64 — 대기 · 뛰기 · 조준 (오른쪽 보기)', 34, '')
    y += 66
    for g in grid:
        im.paste(g, (margin, y))
        y += g.height + gap
    chb.badge(d, margin, y, '②', '줌 32 — 여덟 마리 나란히 (휴대폰 기본 크기)', 34, '')
    y += 66
    im.paste(labels, (margin, y))
    im.paste(group, (margin, y + labels.height))
    return chb2.save_webp(im, path)


def main(argv: list[str]) -> int:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--review-only', action='store_true', help='rebuild the review sheet from the last bake')
    a = ap.parse_args(argv)
    t0 = time.time()
    os.makedirs(REVIEW, exist_ok=True)
    report: dict = {}
    if not a.review_only:
        shutil.rmtree(os.path.join(OUT, 'sprites'), ignore_errors=True)
        os.makedirs(OUT, exist_ok=True)
        height = chb.otter_a_height()
        report['otterHeightTiles'] = round(height, 4)
        rig_path = chb3.prepare_rig(height, report, out_dir=OUT)
        rifle_rep = chb3.ingest_rifle(height, config.OTTER_W2['rifleFaces'], report, out_dir=OUT)
        log('rig + rifle ready')
        with tempfile.TemporaryDirectory(prefix='w2_') as tmp:
            meta = studio_session(tmp, rig_path, rifle_rep, report)
        report['sprites'] = len(meta)
    bank = SpriteBank(OUT)
    review = review_scarves(bank, os.path.join(REVIEW, 'scarf_colors.webp'))
    if not a.review_only:
        report['seconds'] = round(time.time() - t0, 1)
        with open(os.path.join(OUT, 'report.json'), 'w') as f:
            json.dump(report, f, indent=1, default=float, sort_keys=True)
    log('wrote', review, os.path.getsize(review) // 1024, 'KiB')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
