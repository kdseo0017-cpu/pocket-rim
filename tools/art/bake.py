"""
Photo studio bake (Blender as a Python module): for every camera angle x every registered sprite, photograph the
colour passes (units 'ortho', environment 'oblique') + the oblique ground-shadow pass, develop them (develop.py) and
write master-resolution PNGs + a per-angle sprites.json.

    tools/art/.venv/bin/python tools/art/bake.py                      # every angle, every sprite
    tools/art/.venv/bin/python tools/art/bake.py --angles 60 --only 'kit/sandbag/*' --force

Outputs (gitignored): tools/art/build/<angle>/sprites/<id>.{color,fx,shadow}.png, build/<angle>/sprites.json,
build/<angle>/breakdown/*.png (pass breakdown strips for the contact sheet).
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import os
import sys
import tempfile
import time

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

from studio import config  # noqa: E402
from studio.blender_studio import Studio  # noqa: E402
from studio.develop import develop_colour, develop_shadow  # noqa: E402
from studio.oblique import frame_from_points, project, render_to_develop, shadow_points  # noqa: E402
from studio.registry import SpriteJob, all_jobs  # noqa: E402

BUILD = os.path.join(HERE, 'build')
COLOUR_MARGIN = {'unit': 0.06, 'kit': 0.03, 'building': 0.03, 'prop': 0.03}
FX_SCALE = 2.0


def _to_u8(img: np.ndarray) -> np.ndarray:
    return np.clip(np.round(img * 255.0), 0, 255).astype(np.uint8)


def asset_points(st: Studio, include_stubs: bool = False) -> list[tuple[float, float, float]]:
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in st.collection.objects:
        if o.get('stub') and not include_stubs:
            continue
        if o.type == 'CURVE':
            # curve bound boxes are unreliable here: use the control points +- the bevel radius
            r = o.data.bevel_depth
            for sp in o.data.splines:
                for cp in sp.points:
                    p = o.matrix_world @ Vector(cp.co[:3])
                    for dx in (-r, r):
                        pts.append((p.x + dx, p.y + dx, p.z + dx))
            continue
        eo = o.evaluated_get(dg)
        for c in eo.bound_box:
            p = o.matrix_world @ Vector(c)
            pts.append((p.x, p.y, p.z))
    return pts


def _develop_passes(passes: dict, setup, frame) -> dict:
    """Render res -> develop res; depth gets a validity-weighted resample (empty = far)."""
    out = {}
    for name, img in passes.items():
        if name == 'Depth':
            z = img[..., :1]
            valid = ((passes['Alpha'][..., :1] > 0.5) & (z < 1e5)).astype(np.float32)
            zr = render_to_develop(np.concatenate([z * valid, valid], -1), setup, frame, config.SS, config.DEV_SCALE)
            depth = np.where(zr[..., 1:2] > 0.25, zr[..., :1] / np.maximum(zr[..., 1:2], 1e-6), 1e6)
            out[name] = depth.astype(np.float32)
        else:
            out[name] = render_to_develop(img, setup, frame, config.SS, config.DEV_SCALE).astype(np.float32)
    return out


def _breakdown(debug: dict, rgba: np.ndarray, shadow: np.ndarray, path: str) -> None:
    keys = ('albedo', 'sun', 'toon', 'ao', 'normal', 'lines', 'emit', 'own')
    tiles = [debug[k] for k in keys] + [np.concatenate([rgba[..., :3] * rgba[..., 3:], rgba[..., 3:]], -1)]
    h = max(t.shape[0] for t in tiles + [shadow])
    w = sum(t.shape[1] for t in tiles) + shadow.shape[1] + 8 * (len(tiles) + 1)
    strip = np.zeros((h, w, 4), dtype=np.float32)
    x = 0
    for t in tiles:
        strip[:t.shape[0], x:x + t.shape[1]] = t
        x += t.shape[1] + 8
    sh = np.zeros(shadow.shape[:2] + (4,), dtype=np.float32)
    sh[..., 0] = shadow[..., 0]
    sh[..., 1] = shadow[..., 1]
    sh[..., 3] = np.maximum(shadow[..., 0], shadow[..., 1])
    strip[:sh.shape[0], x:x + sh.shape[1]] = sh
    a = np.clip(strip[..., 3:], 1e-6, 1.0)
    out = np.concatenate([np.clip(strip[..., :3] / a, 0, 1), strip[..., 3:]], -1)
    Image.fromarray(_to_u8(out), 'RGBA').save(path, optimize=True)


def bake_job(st: Studio, job: SpriteJob, theta: int, out_dir: str) -> dict:
    st.clear()
    # units: low portrait camera; environment: the map camera theta (see config.UNIT_PORTRAIT_ELEVATION_DEG)
    cam = config.UNIT_PORTRAIT_ELEVATION_DEG if job.mode == 'ortho' else float(theta)
    extras, sockets = job.build(st, cam)
    own_pts = asset_points(st)
    frame = frame_from_points(job.mode, cam, own_pts, config.PPT, COLOUR_MARGIN[job.category])
    st.set_theta(cam)
    passes, setup = st.render(job.mode, frame, config.SS)
    st.set_theta(float(theta))
    dev = _develop_passes(passes, setup, frame)
    res = develop_colour(dev, outline=job.outline, partition=job.partition)

    # ground shadow (always oblique: shadows lie on the square-grid ground)
    ao = config.AO_DISTANCE * 1.15
    ground = [(x + dx, y + dy, 0.0) for (x, y, _z) in own_pts for dx in (-ao, ao) for dy in (-ao, ao)]
    sframe = frame_from_points('oblique', theta, own_pts + shadow_points(own_pts, config.TO_SUN) + ground,
                               config.PPT, 0.02)
    spasses, ssetup = st.render('oblique', sframe, config.SS, shadow=True)
    shadow = develop_shadow(_develop_passes(spasses, ssetup, sframe))

    base = os.path.join(out_dir, 'sprites', job.id)
    os.makedirs(os.path.dirname(base), exist_ok=True)
    Image.fromarray(_to_u8(res['rgba']), 'RGBA').save(base + '.color.png', optimize=True)
    has_fx = bool(res['fx'].max() > 0.02)
    if has_fx:
        Image.fromarray(_to_u8(res['fx'] / FX_SCALE), 'RGB').save(base + '.fx.png', optimize=True)
    sh = np.zeros(shadow.shape[:2] + (3,), dtype=np.float32)
    sh[..., :2] = shadow
    Image.fromarray(_to_u8(sh), 'RGB').save(base + '.shadow.png', optimize=True)
    if job.breakdown:
        bd = os.path.join(out_dir, 'breakdown')
        os.makedirs(bd, exist_ok=True)
        _breakdown(res['debug'], res['rgba'], shadow, os.path.join(bd, job.id.replace('/', '__') + '.png'))

    def to_px(p) -> list[float]:
        u, v = project(job.mode, cam, p[0], p[1], p[2])
        return [round((u - frame.u0) * frame.ppt, 2), round((frame.v1 - v) * frame.ppt, 2)]

    return {
        'id': job.id,
        'category': job.category,
        'mode': job.mode,
        'theta': theta,
        'camera': cam,
        'ppt': config.PPT,
        'color': {'w': frame.width_px, 'h': frame.height_px, 'anchor': list(frame.anchor_px)},
        'shadow': {'w': sframe.width_px, 'h': sframe.height_px, 'anchor': list(sframe.anchor_px)},
        'fx': {'scale': FX_SCALE} if has_fx else None,
        'sockets': {k: to_px(v) for k, v in sockets.items()},
        'outline': 'baked' if job.outline else 'display',
        **extras,
    }


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--angles', type=int, nargs='*', default=list(config.ANGLES))
    ap.add_argument('--only', nargs='*', default=None, help='fnmatch patterns on sprite ids')
    ap.add_argument('--force', action='store_true', help='re-bake sprites that already exist')
    args = ap.parse_args(argv)
    jobs = all_jobs()
    if args.only:
        jobs = [j for j in jobs if any(fnmatch.fnmatch(j.id, p) for p in args.only)]
    tmp = tempfile.mkdtemp(prefix='studio_')
    for theta in args.angles:
        out_dir = os.path.join(BUILD, str(theta))
        os.makedirs(out_dir, exist_ok=True)
        manifest_path = os.path.join(out_dir, 'sprites.json')
        manifest = {}
        if os.path.exists(manifest_path):
            with open(manifest_path) as f:
                manifest = json.load(f)
        st = Studio(tmp, float(theta))
        t0 = time.time()
        done = 0
        for job in jobs:
            if not args.force and job.id in manifest and os.path.exists(
                    os.path.join(out_dir, 'sprites', job.id + '.color.png')):
                continue
            t1 = time.time()
            manifest[job.id] = bake_job(st, job, theta, out_dir)
            done += 1
            print(f'[{theta}] {job.id} {time.time() - t1:.2f}s', flush=True)
            if done % 20 == 0:
                with open(manifest_path, 'w') as f:
                    json.dump(manifest, f, indent=1, sort_keys=True)
        with open(manifest_path, 'w') as f:
            json.dump(manifest, f, indent=1, sort_keys=True)
        print(f'[{theta}] baked {done} sprites in {time.time() - t0:.1f}s', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
