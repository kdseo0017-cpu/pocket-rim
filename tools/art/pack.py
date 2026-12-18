"""
Runtime atlas packing (60 deg, day 2): shelf-packs the developed sprites of build/60 into WebP atlas pages and writes
the TypeScript manifest the WebGL2 world renderer imports.

    tools/art/.venv/bin/python tools/art/pack.py
        -> public/art/atlas60/<group>_<layer>_<n>.<hash>.webp      (served + PWA-precached, each page <= 2 MiB)
        -> src/render/gl/atlas/manifest60.ts                        (generated; imported by the lazy GL chunk)
        -> build/pack_report.json

Layout rules (PR #41 review):
- Groups: 'env' (kits, buildings, props) and 'unit' (critters) live on SEPARATE colour pages, so the unit set can be
  replaced (B-plan character cut-outs) by re-packing only the unit pages + their manifest entries.
- 2 px edge extrusion: every rect's border pixels are copied 2 px outward (rows, columns, corners), so bilinear /
  mipmap sampling at a rect edge reads the sprite's own colour, never the transparent gutter (no dark seams between
  connected kit tiles). Rect origins are aligned to 4 px and separated by >= 2 * 2 + 4 px, which keeps mip levels 0-2
  clean.
- Colour: 128 px per tile (max zoom 64 CSS px x DPR cap 2), RGBA, straight alpha (the runtime premultiplies on upload).
- Shadow: halved to 64 px per tile, 2 channels (R = sun shadow, G = contact AO) in an RGB WebP with B = 0.
- Fx (emission, already stored / 2): halved to 64 px per tile, RGB (additive light, no alpha).
- Unit individuals (W0): each one's `anim` comes from ANIM_BY_INDIVIDUAL below, else the bake meta (an optional 'anim'
  on its unit sprites), else 'frames' — so one individual flips to 'procedural' (a B-plan cut-out animated in code)
  without a re-bake.
- W2 (가속 W2 시험, 디렉터 2026-12-13): the sprites of build/<angle> (bake.py: environment + raiders) are merged with
  the EXTRA_SOURCES bakes (otter_w2.py: the path-B otter, one individual per scarf colour). Unit sprites of an
  individual the ROSTER does not name are left out (the old otterA~D / casual bakes never reach the atlas).
- Batches (메시지 Z, 2026-12-14): pages are packed per BATCH in BATCHES order and a batch's page files are named
  <batch>_<layer>_<n>.<hash>.webp. 'siege' = the rampart / gate kits (4 tiers, studio/assets/rampart.py) on pages of
  their own, labelled with the runtime group 'env' (atlasTypes AtlasGroup has only env / unit).
- --keep <batch>...: carry the named batches over from the committed manifest60.ts unchanged (same page files, same
  bytes, same sprite rects; only page indices are renumbered if a batch before them changed its page count) and pack
  only the rest. This adds the siege set without re-baking or re-encoding the environment / unit pages:
      tools/art/.venv/bin/python tools/art/pack.py --keep env unit
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
import re
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

from studio import config  # noqa: E402

BUILD = os.path.join(HERE, 'build')
OUT_ASSETS = os.path.join(REPO, 'public', 'art', 'atlas60')
OUT_MANIFEST = os.path.join(REPO, 'src', 'render', 'gl', 'atlas', 'manifest60.ts')
PUBLIC_PREFIX = 'art/atlas60/'

#: Page size per layer (texture-array layers must match within a layer). fx holds only small emissive parts.
PAGE_BY_LAYER = {'color': 2048, 'shadow': 2048, 'fx': 512}
EXTRUDE = 2
GAP = 4
ALIGN = 4
LIMIT = 2 * 1024 * 1024
SHADOW_DOWN = 2
FX_DOWN = 2
WEBP = {
    # colour: lossy RGB + lossless alpha (libwebp default alpha_quality 100); sharp edges survive at q 92
    'color': dict(quality=92, method=6, exact=False),
    'shadow': dict(quality=82, method=6),
    'fx': dict(quality=85, method=6),
}
GROUP_OF = {'kit': 'env', 'building': 'env', 'prop': 'env', 'unit': 'unit'}
#: Pack batches in page order, and the runtime group of each batch's pages.
BATCHES = ('env', 'unit', 'siege')
BATCH_GROUP = {'env': 'env', 'unit': 'unit', 'siege': 'env'}
#: Kit kinds packed in the 'siege' batch (rampart bodies + parapet overlays, gates: registry.rampart_jobs).
SIEGE_KINDS = frozenset(f'{p}{t}' for p in ('rampart', 'gate') for t in config.RAMPART['tiers'])
LAYERS = ('color', 'shadow', 'fx')
#: Game entity -> studio individual (written into the manifest so a re-packed unit set can re-map without code):
#: colonists cycle through `colonists` by roster index; an unarmed colonist uses `casual[individual]` when present;
#: raiders map by EnemyKindId, CMB-33 commander-flagged support raiders use `commander`.
#: W2: colonists = the path-B otter by scarf colour (config.OTTER_W2, colonist i -> entry i mod 8); no casual individual
#: (the path-B idle / walk / run frames carry no rifle, so off duty shows the same otter without a gun).
ROSTER = {
    'colonists': [ind for ind, _label, _rgb in config.OTTER_W2['scarves']],
    'casual': {},
    'enemies': {'raiderShooter': 'weaselShooter', 'raiderAssault': 'hyenaAssault', 'raiderSupport': 'raccoonSupport',
                'raiderCommander': 'raccoonCommander', 'vagrantRaider': 'weaselShooter',
                'siegeRam': 'hyenaAssault'},  # 개편 R7 CMB-100: the siege ram reuses the assault look until the overhaul
    'commander': 'raccoonCommander',
}

#: Extra sprite bakes merged with build/<angle> (each: <root>/sprites.json + <root>/sprites/<id>.*.png).
EXTRA_SOURCES = (os.path.join(BUILD, 'otter-w2'),)

#: Manifest `individuals[*].anim` values (src/render/gl/atlasTypes.ts AtlasIndividual.anim): 'frames' = baked walk /
#: aim frames, 'procedural' = one cut-out pose animated in code (hop / sway / recoil).
ANIM_MODES = ('frames', 'procedural')
#: Per-individual anim override (wins over the bake meta; no re-bake needed), e.g. {'otterA': 'procedural'}.
ANIM_BY_INDIVIDUAL: dict[str, str] = {}


def individual_anims(meta: dict, table: dict[str, str] | None = None) -> dict[str, str]:
    """{individual: anim} of every unit individual of the bake meta: table > bake meta 'anim' > 'frames'.

    ValueError: an anim outside ANIM_MODES (table or meta), two different meta anims within one individual's sprites, a
    table entry naming an individual the meta does not have.
    """
    table = ANIM_BY_INDIVIDUAL if table is None else table
    from_meta: dict[str, str | None] = {}
    for sid in sorted(meta):
        m = meta[sid]
        if m.get('category') != 'unit':
            continue
        ind = m['individual']
        anim = m.get('anim')
        if anim is not None and anim not in ANIM_MODES:
            raise ValueError(f'{sid}: anim {anim!r} is not one of {ANIM_MODES}')
        known = from_meta.get(ind)
        if anim is not None and known is not None and known != anim:
            raise ValueError(f'{ind}: conflicting anims {known!r} / {anim!r} in the bake meta ({sid})')
        from_meta[ind] = known if anim is None else anim
    for ind, anim in table.items():
        if ind not in from_meta:
            raise ValueError(f'ANIM_BY_INDIVIDUAL: {ind!r} is not a unit individual of the bake')
        if anim not in ANIM_MODES:
            raise ValueError(f'ANIM_BY_INDIVIDUAL[{ind!r}]: anim {anim!r} is not one of {ANIM_MODES}')
    return {ind: table.get(ind) or from_meta[ind] or 'frames' for ind in sorted(from_meta)}


def individuals_lines(anims: dict[str, str]) -> list[str]:
    """The manifest's `individuals` block (individuals sorted)."""
    return ['  individuals: {', *(f"    {ind}: {{ anim: '{anims[ind]}' }}," for ind in sorted(anims)), '  },']


def roster_individuals(roster: dict) -> set[str]:
    """Every individual the roster names (colonists, their casual looks, raiders by kind, the commander)."""
    return {*roster['colonists'], *roster['casual'].values(), *roster['enemies'].values(), roster['commander']}


def merge_sources(sources: list[tuple[str, dict]]) -> tuple[dict, dict[str, str]]:
    """[(root, meta)] -> (one meta, {sprite id: its root}). ValueError: one id in two sources."""
    meta: dict = {}
    root_of: dict[str, str] = {}
    for root, m in sources:
        for sid, entry in m.items():
            if sid in meta:
                raise ValueError(f'{sid}: in both {root_of[sid]} and {root}')
            meta[sid] = entry
            root_of[sid] = root
    return meta, root_of


def roster_only(meta: dict, roster: dict) -> dict:
    """The meta without the unit sprites of individuals the roster does not name. ValueError: a roster individual
    without an idle0 sprite in both facings (the runtime's last fallback)."""
    keep = roster_individuals(roster)
    out = {sid: m for sid, m in meta.items() if m['category'] != 'unit' or m['individual'] in keep}
    for ind in sorted(keep):
        for facing in ('l', 'r'):
            if f'unit/{ind}/idle0_{facing}' not in out:
                raise ValueError(f'roster individual {ind!r} has no unit/{ind}/idle0_{facing}')
    return out


def batch_of(sid: str, m: dict) -> str:
    """Pack batch of one bake-meta sprite: siege kits by kind, everything else by category (GROUP_OF)."""
    if m['category'] == 'kit' and (m.get('kind') or sid.split('/')[1]) in SIEGE_KINDS:
        return 'siege'
    return GROUP_OF[m['category']]


def page_batch(file: str) -> str:
    """'art/atlas60/<batch>_<layer>_<n>.<hash>.webp' -> <batch>. ValueError: not a batch of BATCHES."""
    batch = os.path.basename(file).split('_', 1)[0]
    if batch not in BATCHES:
        raise ValueError(f'{file}: page of an unknown batch')
    return batch


_PAGE_LINE = re.compile(r"^      \{ file: '([^']+)', group: '([a-z]+)' \},$")
_SPRITE_LINE = re.compile(r"^    '([^']+)': (\{.*\}),$")


def read_manifest(text: str) -> dict:
    """Parse a manifest written by this packer -> {'pages': {layer: [{'file', 'group'}]}, 'individuals': [its lines],
    'sprites': {id: (entry, line)}}. ValueError: a line inside those blocks the packer would not have written."""
    pages: dict[str, list[dict]] = {layer: [] for layer in LAYERS}
    individuals: list[str] = []
    sprites: dict[str, tuple[dict, str]] = {}
    block = None
    for line in text.split('\n'):
        if block is None:
            if line == '  pages: {':
                block = 'pages'
            elif line == '  individuals: {':
                block = 'individuals'
                individuals.append(line)
            elif line == '  sprites: {':
                block = 'sprites'
        elif block == 'pages':
            if line == '  },':
                block = None
            elif line.strip().endswith(': [') and line.strip()[:-3] in LAYERS:
                block = line.strip()[:-3]
            else:
                raise ValueError(f'unexpected pages line: {line!r}')
        elif block in LAYERS:
            if line == '    ],':
                block = 'pages'
                continue
            m = _PAGE_LINE.match(line)
            if not m:
                raise ValueError(f'unexpected page line: {line!r}')
            pages[block].append({'file': m.group(1), 'group': m.group(2)})
        elif block == 'individuals':
            individuals.append(line)
            if line == '  },':
                block = None
        else:   # sprites
            if line == '  },':
                block = None
                continue
            m = _SPRITE_LINE.match(line)
            if not m:
                raise ValueError(f'unexpected sprite line: {line!r}')
            sprites[m.group(1)] = (json.loads(m.group(2)), line)
    if block is not None:
        raise ValueError(f'the manifest ends inside its {block} block')
    return {'pages': pages, 'individuals': individuals, 'sprites': sprites}


def kept_batches(old: dict, keep) -> tuple[dict[str, list[dict]], dict[str, dict]]:
    """Pages and sprite entries of the `keep` batches of a parsed manifest -> ({layer: [page + 'batch' + 'old' index]},
    {id: entry}). A sprite belongs to the batch of its colour page. ValueError: its shadow / fx page is of another."""
    pages = {layer: [dict(p, batch=page_batch(p['file']), old=i) for i, p in enumerate(old['pages'][layer])
                     if page_batch(p['file']) in keep] for layer in LAYERS}
    sprites: dict[str, dict] = {}
    for sid, (entry, _line) in old['sprites'].items():
        batch = page_batch(old['pages']['color'][entry['c'][0]]['file'])
        if batch not in keep:
            continue
        for key, layer in (('s', 'shadow'), ('f', 'fx')):
            if key in entry and page_batch(old['pages'][layer][entry[key][0]]['file']) != batch:
                raise ValueError(f'{sid}: its {layer} page is of another batch than its colour page')
        sprites[sid] = entry
    return pages, sprites


def remap_entry(entry: dict, remap: dict[str, dict[int, int]]) -> dict:
    """A kept sprite entry with its page indices renumbered ({layer: {old index: new index}})."""
    out = dict(entry)
    for key, layer in (('c', 'color'), ('s', 'shadow'), ('f', 'fx')):
        if key in out:
            out[key] = [remap[layer][out[key][0]], *out[key][1:]]
    return out


def check_roster(ids, roster: dict) -> None:
    """ValueError: a roster individual without an idle0 sprite in both facings among `ids`."""
    for ind in sorted(roster_individuals(roster)):
        for facing in ('l', 'r'):
            if f'unit/{ind}/idle0_{facing}' not in ids:
                raise ValueError(f'roster individual {ind!r} has no unit/{ind}/idle0_{facing}')


def _align(v: int) -> int:
    return (v + ALIGN - 1) // ALIGN * ALIGN


def shelf_pack(sizes: dict[str, tuple[int, int]], page: int) -> dict[str, tuple[int, int, int]]:
    """Tallest-first shelf packing with extrusion + gap spacing -> {id: (page, x, y)} (x, y = rect origin)."""
    margin = EXTRUDE + GAP // 2
    order = sorted(sizes, key=lambda k: (-sizes[k][1], -sizes[k][0], k))
    out: dict[str, tuple[int, int, int]] = {}
    pg, x, y, shelf = 0, _align(margin), _align(margin), 0
    for k in order:
        w, h = sizes[k]
        if w + 2 * margin > page or h + 2 * margin > page:
            raise ValueError(f'{k} is larger than an atlas page')
        if x + w + margin > page:
            x, y, shelf = _align(margin), _align(y + shelf + 2 * margin), 0
        if y + h + margin > page:
            pg, x, y, shelf = pg + 1, _align(margin), _align(margin), 0
        out[k] = (pg, x, y)
        x = _align(x + w + 2 * margin)
        shelf = max(shelf, h)
    return out


def extrude(page: np.ndarray, x: int, y: int, w: int, h: int, e: int = EXTRUDE) -> None:
    """Copy the rect's border pixels e px outward (rows first, then full-height columns -> corners filled)."""
    for k in range(1, e + 1):
        if y - k >= 0:
            page[y - k, x:x + w] = page[y, x:x + w]
        if y + h - 1 + k < page.shape[0]:
            page[y + h - 1 + k, x:x + w] = page[y + h - 1, x:x + w]
    y0, y1 = max(y - e, 0), min(y + h + e, page.shape[0])
    for k in range(1, e + 1):
        if x - k >= 0:
            page[y0:y1, x - k] = page[y0:y1, x]
        if x + w - 1 + k < page.shape[1]:
            page[y0:y1, x + w - 1 + k] = page[y0:y1, x + w - 1]


def downscale(img: Image.Image, factor: int) -> Image.Image:
    """Area (box) downscale by an integer factor; the size is padded up to a multiple so no edge pixel is lost."""
    w, h = img.size
    pw, ph = math.ceil(w / factor) * factor, math.ceil(h / factor) * factor
    if (pw, ph) != (w, h):
        canvas = Image.new(img.mode, (pw, ph))
        canvas.paste(img, (0, 0))
        img = canvas
    return img.resize((pw // factor, ph // factor), Image.BOX)


def webp_bytes(arr: np.ndarray, layer: str) -> bytes:
    mode = 'RGBA' if arr.shape[2] == 4 else 'RGB'
    buf = io.BytesIO()
    Image.fromarray(arr, mode).save(buf, 'WEBP', **WEBP[layer])
    return buf.getvalue()


def pack_layer(items: dict[str, Image.Image], channels: int, page: int
               ) -> tuple[list[np.ndarray], dict[str, tuple[int, int, int]]]:
    place = shelf_pack({k: im.size for k, im in items.items()}, page)
    n = max(p for p, _, _ in place.values()) + 1 if place else 0
    pages = [np.zeros((page, page, channels), dtype=np.uint8) for _ in range(n)]
    for k, (pg, x, y) in place.items():
        arr = np.asarray(items[k])
        h, w = arr.shape[:2]
        pages[pg][y:y + h, x:x + w] = arr[..., :channels]
        extrude(pages[pg], x, y, w, h)
    return pages, place


def ts_literal(value) -> str:
    return json.dumps(value, separators=(', ', ': '), ensure_ascii=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--angle', type=int, default=config.ANGLES[0])
    ap.add_argument('--keep', nargs='*', default=[], choices=BATCHES,
                    help='batches carried over unchanged from the committed manifest (same page files, no re-pack)')
    args = ap.parse_args()
    keep = tuple(args.keep)

    old_pages: dict[str, list[dict]] = {layer: [] for layer in LAYERS}
    old_sprites: dict[str, dict] = {}
    old_individuals: list[str] = []
    if keep:
        with open(OUT_MANIFEST) as f:
            old = read_manifest(f.read())
        old_pages, old_sprites = kept_batches(old, keep)
        old_individuals = old['individuals']
        for layer in LAYERS:
            for p in old_pages[layer]:
                if not os.path.exists(os.path.join(OUT_ASSETS, os.path.basename(p['file']))):
                    raise FileNotFoundError(f'kept page {p["file"]} is not in {OUT_ASSETS}')

    sources = []
    for root in (os.path.join(BUILD, str(args.angle)), *EXTRA_SOURCES):
        path = os.path.join(root, 'sprites.json')
        if root in EXTRA_SOURCES and 'unit' in keep and not os.path.exists(path):
            continue        # the path-B otter bake only feeds the unit batch
        with open(path) as f:
            sources.append((root, json.load(f)))
    meta, root_of = merge_sources(sources)
    dropped = sorted(sid for sid, m in meta.items() if batch_of(sid, m) in keep)
    meta = {sid: m for sid, m in meta.items() if batch_of(sid, m) not in keep}
    if 'unit' in keep:
        check_roster(old_sprites, ROSTER)
    else:
        meta = roster_only(meta, ROSTER)
    clash = sorted(set(meta) & set(old_sprites))
    if clash:
        raise ValueError(f'{clash[:3]}: both kept and re-packed')

    def spr(sid: str, layer: str) -> str:
        return os.path.join(root_of[sid], 'sprites', f'{sid}.{layer}.png')

    kept_files = {os.path.basename(p['file']) for layer in LAYERS for p in old_pages[layer]}
    os.makedirs(OUT_ASSETS, exist_ok=True)
    for name in os.listdir(OUT_ASSETS):
        if name.endswith('.webp') and name not in kept_files:
            os.remove(os.path.join(OUT_ASSETS, name))
    os.makedirs(os.path.dirname(OUT_MANIFEST), exist_ok=True)

    page_files: dict[str, list[dict]] = {layer: [] for layer in LAYERS}
    rects: dict[str, dict[str, list]] = {sid: {} for sid in meta}
    remap: dict[str, dict[int, int]] = {layer: {} for layer in LAYERS}
    report: dict = {'pages': [], 'totalBytes': 0, 'kept': list(keep), 'droppedForKeep': len(dropped)}

    for batch in BATCHES:
        if batch in keep:
            for layer in LAYERS:
                for p in old_pages[layer]:
                    if p['batch'] != batch:
                        continue
                    remap[layer][p['old']] = len(page_files[layer])
                    size = os.path.getsize(os.path.join(OUT_ASSETS, os.path.basename(p['file'])))
                    page_files[layer].append({'file': p['file'], 'group': p['group'], 'bytes': size})
                    report['pages'].append({'file': os.path.basename(p['file']), 'bytes': size, 'kept': True,
                                            'overLimit': size > LIMIT})
                    report['totalBytes'] += size
            continue
        group = BATCH_GROUP[batch]
        ids = sorted(sid for sid, m in meta.items() if batch_of(sid, m) == batch)
        layers = {
            'color': ({sid: Image.open(spr(sid, 'color')).convert('RGBA') for sid in ids}, 4, 1),
            'shadow': ({sid: downscale(Image.open(spr(sid, 'shadow')).convert('RGB'), SHADOW_DOWN) for sid in ids},
                       3, SHADOW_DOWN),
            'fx': ({sid: downscale(Image.open(spr(sid, 'fx')).convert('RGB'), FX_DOWN)
                    for sid in ids if meta[sid].get('fx')}, 3, FX_DOWN),
        }
        for layer, (items, channels, down) in layers.items():
            if not items:
                continue
            pages, place = pack_layer(items, channels, PAGE_BY_LAYER[layer])
            base = len(page_files[layer])
            for i, arr in enumerate(pages):
                data = webp_bytes(arr, layer)
                digest = hashlib.sha256(data).hexdigest()[:8]
                fname = f'{batch}_{layer}_{i}.{digest}.webp'
                with open(os.path.join(OUT_ASSETS, fname), 'wb') as f:
                    f.write(data)
                page_files[layer].append({'file': PUBLIC_PREFIX + fname, 'group': group, 'bytes': len(data)})
                report['pages'].append({'file': fname, 'bytes': len(data), 'overLimit': len(data) > LIMIT})
                report['totalBytes'] += len(data)
            for sid, (pg, x, y) in place.items():
                w, h = items[sid].size
                anchor = meta[sid]['shadow' if layer == 'shadow' else 'color']['anchor']
                rects[sid][layer] = [base + pg, x, y, w, h, anchor[0] / down, anchor[1] / down]

    sprites: dict[str, dict] = {sid: remap_entry(e, remap) for sid, e in old_sprites.items()}
    for sid in sorted(meta):
        m = meta[sid]
        entry: dict = {'c': rects[sid]['color'], 's': rects[sid]['shadow'], 'cat': m['category']}
        if 'fx' in rects[sid]:
            entry['f'] = rects[sid]['fx']
        for key in ('kind', 'mask', 'height', 'footprint', 'rotation', 'fill', 'individual', 'action', 'frame',
                    'facing', 'variant'):
            if key in m and m[key] is not None:
                entry[key] = m[key]
        if m['category'] in ('kit', 'building') and 'kind' not in entry:
            # older bakes left `kind` out of the building extras: the id is <category>/<kind>/...
            entry['kind'] = sid.split('/')[1]
        if m.get('neighbours'):
            entry['nb'] = {str(b): k for b, k in sorted(m['neighbours'].items())}
        if m.get('sockets'):
            entry['sockets'] = {k: [round(v[0], 1), round(v[1], 1)] for k, v in sorted(m['sockets'].items())}
        sprites[sid] = entry
    sprites = {sid: sprites[sid] for sid in sorted(sprites)}

    anims = individual_anims(meta)
    lines = [
        '// GENERATED by tools/art/pack.py: do not edit by hand (re-run the packer instead).',
        '// 60 deg oblique square-grid atlas (plan 4-A): env / unit / siege colour pages, half-res 2-channel shadows, fx.',
        "import type { AtlasManifest } from '../atlasTypes';",
        '',
        'export const ATLAS_60: AtlasManifest = {',
        '  version: 1,',
        f'  theta: {args.angle},',
        f'  ppt: {config.PPT},',
        f'  shadowPpt: {config.PPT // SHADOW_DOWN},',
        f'  fxPpt: {config.PPT // FX_DOWN},',
        '  fxGain: 2,',
        f"  pageSize: {{ color: {PAGE_BY_LAYER['color']}, shadow: {PAGE_BY_LAYER['shadow']}, fx: {PAGE_BY_LAYER['fx']} }},",
        f'  unitCamera: {config.UNIT_PORTRAIT_ELEVATION_DEG},',
        f'  unitOutlineCssPx: {config.UNIT_OUTLINE_CSS_PX},',
        '  pages: {',
    ]
    for layer in LAYERS:
        lines.append(f'    {layer}: [')
        for p in page_files[layer]:
            lines.append(f"      {{ file: '{p['file']}', group: '{p['group']}' }},")
        lines.append('    ],')
    lines.append('  },')
    lines.append(f"  roster: {ts_literal(ROSTER)},")
    if 'unit' in keep:
        if anims:
            raise ValueError('unit sprites re-packed while the unit batch is kept')
        lines.extend(old_individuals)
    else:
        lines.extend(individuals_lines(anims))
    lines.append('  sprites: {')
    for sid, entry in sprites.items():
        lines.append(f"    '{sid}': {ts_literal(entry)},")
    lines.append('  },')
    lines.append('};')
    with open(OUT_MANIFEST, 'w') as f:
        f.write('\n'.join(lines) + '\n')

    report['manifestBytes'] = os.path.getsize(OUT_MANIFEST)
    report['sprites'] = len(sprites)
    report['pageCounts'] = {k: len(v) for k, v in page_files.items()}
    print(json.dumps(report, indent=1))
    with open(os.path.join(BUILD, 'pack_report.json'), 'w') as f:
        json.dump(report, f, indent=1)
    over = [p for p in report['pages'] if p['overLimit']]
    return 1 if over else 0


if __name__ == '__main__':
    sys.exit(main())
