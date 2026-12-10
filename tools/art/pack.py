"""
Atlas packing (bridge to the day-2 runtime): per angle, shelf-pack every developed sprite into colour / fx / shadow
atlas pages + one manifest JSON (rects, anchors, sockets, kit / building metadata). Reports page byte sizes against
the PWA precache limit (Workbox maximumFileSizeToCacheInBytes = 2 MiB per file).

    tools/art/.venv/bin/python tools/art/pack.py            -> tools/art/build/<angle>/atlas/*
"""

from __future__ import annotations

import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from studio import config  # noqa: E402

BUILD = os.path.join(HERE, 'build')
PAGE = 2048
PAD = 2
LIMIT = 2 * 1024 * 1024


def shelf_pack(sizes: dict[str, tuple[int, int]], page: int = PAGE) -> dict[str, tuple[int, int, int]]:
    """Tallest-first shelf packing -> {id: (page, x, y)}."""
    order = sorted(sizes, key=lambda k: (-sizes[k][1], -sizes[k][0], k))
    out: dict[str, tuple[int, int, int]] = {}
    pg, x, y, shelf = 0, PAD, PAD, 0
    for k in order:
        w, h = sizes[k]
        if w + 2 * PAD > page or h + 2 * PAD > page:
            raise ValueError(f'{k} is larger than an atlas page')
        if x + w + PAD > page:
            x, y, shelf = PAD, y + shelf + PAD, 0
        if y + h + PAD > page:
            pg, x, y, shelf = pg + 1, PAD, PAD, 0
        out[k] = (pg, x, y)
        x += w + PAD
        shelf = max(shelf, h)
    return out


def pack_angle(angle: int) -> dict:
    root = os.path.join(BUILD, str(angle))
    with open(os.path.join(root, 'sprites.json')) as f:
        meta = json.load(f)
    out_dir = os.path.join(root, 'atlas')
    os.makedirs(out_dir, exist_ok=True)
    manifest = {'theta': angle, 'ppt': config.PPT, 'unitCamera': config.UNIT_PORTRAIT_ELEVATION_DEG, 'sprites': {}}
    report = {}
    for layer, suffix, key in (('color', '.color.png', 'color'), ('fx', '.fx.png', 'color'),
                               ('shadow', '.shadow.png', 'shadow')):
        sizes = {}
        for sid, m in meta.items():
            if layer == 'fx' and not m.get('fx'):
                continue
            sizes[sid] = (m[key]['w'], m[key]['h'])
        placed = shelf_pack(sizes)
        pages = max((p for p, _, _ in placed.values()), default=-1) + 1
        mode = 'RGBA' if layer == 'color' else 'RGB'
        imgs = [Image.new(mode, (PAGE, PAGE)) for _ in range(pages)]
        heights = [0] * pages
        for sid, (p, x, y) in placed.items():
            im = Image.open(os.path.join(root, 'sprites', sid + suffix)).convert(mode)
            imgs[p].paste(im, (x, y))
            heights[p] = max(heights[p], y + im.height + PAD)
            entry = manifest['sprites'].setdefault(sid, {k: v for k, v in meta[sid].items()
                                                         if k not in ('color', 'shadow', 'fx')})
            entry[layer] = {'page': p, 'x': x, 'y': y, 'w': im.width, 'h': im.height,
                            'anchor': meta[sid][key]['anchor']}
            if layer == 'fx':
                entry[layer]['scale'] = meta[sid]['fx']['scale']
        report[layer] = []
        for p, im in enumerate(imgs):
            im = im.crop((0, 0, PAGE, min(PAGE, heights[p])))
            path = os.path.join(out_dir, f'{layer}_{p}.png')
            im.save(path, optimize=True)
            size = os.path.getsize(path)
            report[layer].append({'file': os.path.basename(path), 'px': list(im.size), 'bytes': size,
                                  'overLimit': size > LIMIT})
    with open(os.path.join(out_dir, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, separators=(',', ':'), sort_keys=True)
    report['manifestBytes'] = os.path.getsize(os.path.join(out_dir, 'manifest.json'))
    report['sprites'] = len(meta)
    return report


def main() -> int:
    summary = {a: pack_angle(a) for a in config.ANGLES}
    print(json.dumps(summary, indent=1))
    with open(os.path.join(BUILD, 'pack_report.json'), 'w') as f:
        json.dump(summary, f, indent=1)
    return 0


if __name__ == '__main__':
    sys.exit(main())
