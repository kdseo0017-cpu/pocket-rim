"""
Atlas change report between a git ref and the working tree (메시지 Z: proof that the existing art is unchanged).

    tools/art/.venv/bin/python tools/art/atlas_diff.py [base-ref, default origin/main]

Compares manifest60.ts sprite by sprite with page INDICES resolved to page FILES (a sprite is unchanged when its kind /
mask / … and every rect are equal and each rect sits on the same page file), and every base page file by its bytes
(sha256 of the base blob vs the working file). Prints a Markdown report: page files and bytes per layer, sprites
unchanged / changed / removed / added (added grouped by kind). Exit 1 if a base sprite changed or disappeared, or a
base page file is gone or different.
"""

from __future__ import annotations

import hashlib
import os
import subprocess
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

import pack  # noqa: E402

MANIFEST_REL = os.path.relpath(pack.OUT_MANIFEST, REPO)
ASSETS_REL = os.path.relpath(pack.OUT_ASSETS, REPO)
KEYS = (('c', 'color'), ('s', 'shadow'), ('f', 'fx'))


def git_bytes(ref: str, path: str) -> bytes:
    return subprocess.run(['git', 'show', f'{ref}:{path}'], cwd=REPO, check=True, capture_output=True).stdout


def resolved(parsed: dict) -> dict[str, dict]:
    """Sprite entries with each rect's page index replaced by its page file name."""
    out = {}
    for sid, (entry, _line) in parsed['sprites'].items():
        e = dict(entry)
        for key, layer in KEYS:
            if key in e:
                e[key] = [os.path.basename(parsed['pages'][layer][e[key][0]]['file']), *e[key][1:]]
        out[sid] = e
    return out


def main(argv: list[str]) -> int:
    ref = argv[1] if len(argv) > 1 else 'origin/main'
    base = pack.read_manifest(git_bytes(ref, MANIFEST_REL).decode())
    with open(pack.OUT_MANIFEST) as f:
        work = pack.read_manifest(f.read())
    a, b = resolved(base), resolved(work)
    same = [s for s in a if s in b and a[s] == b[s]]
    changed = [s for s in a if s in b and a[s] != b[s]]
    removed = [s for s in a if s not in b]
    added = [s for s in b if s not in a]

    bad_pages = []
    lines = [f'### 아틀라스 비교: `{ref}` → 작업 트리', '', '| 층 | 기준 페이지 | 지금 페이지 | 기준 바이트 | 지금 바이트 | 늘어난 바이트 |',
             '|---|---|---|---|---|---|']
    for layer in pack.LAYERS:
        bb = wb = 0
        for p in base['pages'][layer]:
            name = os.path.basename(p['file'])
            data = git_bytes(ref, f'{ASSETS_REL}/{name}')
            bb += len(data)
            path = os.path.join(pack.OUT_ASSETS, name)
            if not os.path.exists(path):
                bad_pages.append(f'{name}: 없어짐')
            else:
                with open(path, 'rb') as f:
                    if hashlib.sha256(f.read()).digest() != hashlib.sha256(data).digest():
                        bad_pages.append(f'{name}: 바이트가 다름')
        for p in work['pages'][layer]:
            wb += os.path.getsize(os.path.join(pack.OUT_ASSETS, os.path.basename(p['file'])))
        lines.append(f'| {layer} | {len(base["pages"][layer])} | {len(work["pages"][layer])} | {bb:,} | {wb:,} | '
                     f'{wb - bb:+,} |')
    kept = [os.path.basename(p['file']) for layer in pack.LAYERS for p in base['pages'][layer]]
    lines += ['', f'- 기준 페이지 파일 {len(kept)}개: ' + ('모두 같은 이름 · 같은 바이트(sha256 일치)' if not bad_pages
                                                  else '**다름** — ' + '; '.join(bad_pages)),
              f'- 기준 그림 {len(a)}장: 그대로 {len(same)} · 바뀜 {len(changed)} · 없어짐 {len(removed)}'
              ' (종류 · 마스크 · 사각형 · 기준점 · 페이지 파일까지 비교)',
              f'- 새 그림 {len(added)}장: ' + ', '.join(f'`{k}` {n}' for k, n in sorted(
                  Counter(sid.split('/')[1] for sid in added).items()))]
    if changed or removed:
        lines.append('- 바뀌거나 없어진 그림: ' + ', '.join((changed + removed)[:20]))
    print('\n'.join(lines))
    return 1 if (changed or removed or bad_pages) else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
