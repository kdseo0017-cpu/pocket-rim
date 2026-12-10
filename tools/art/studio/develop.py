"""
Develop ("현상"): render passes -> stylised sprite (pure numpy + scipy, no bpy, unit-testable).

Every pass arrives at DEVELOP resolution (DEV_SCALE x PPT px per tile), premultiplied by coverage. The look is made
here, never in Blender: two soft cel bands on the sun term with a cool shadow / warm light multiplier, AO, a faint
rim, emission, inner crease lines, a baked silhouette outline for ENVIRONMENT pieces (units get theirs at display
time), the own / stub partition for connected kits, then a box downsample to the master PPT.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage

from . import config
from .palette import rgb


def smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / max(e1 - e0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def box_down(img: np.ndarray, k: int) -> np.ndarray:
    """k x k box downsample (H, W must be multiples of k)."""
    h, w = img.shape[:2]
    rest = img.shape[2:]
    return img.reshape(h // k, k, w // k, k, *rest).mean(axis=(1, 3))


def _straight(p: np.ndarray, a: np.ndarray) -> np.ndarray:
    inv = np.where(a > 1e-4, 1.0 / np.maximum(a, 1e-4), 0.0)
    return p * (inv[..., None] if p.ndim == 3 else inv)


def toon_light(sun: np.ndarray, ao: np.ndarray, dev: dict | None = None) -> np.ndarray:
    """Normalised sun term (0..1, self-shadow included) + AO -> RGB light multiplier."""
    d = dev or config.DEVELOP
    s = d['bandSoft']
    b1 = smoothstep(d['band1'] - s, d['band1'] + s, sun)
    b2 = smoothstep(d['band2'] - s, d['band2'] + s, sun)
    lvl = b1 * d['midLevel'] + b2 * (1.0 - d['midLevel'])
    lo = np.asarray(d['shadowMul'], dtype=np.float32)
    hi = np.asarray(d['litMul'], dtype=np.float32)
    mul = lo + (hi - lo) * lvl[..., None]
    ao_f = 1.0 - d['aoStrength'] * (1.0 - np.clip(ao, 0.0, 1.0))
    return mul * ao_f[..., None]


def crease_lines(normal: np.ndarray, depth: np.ndarray, valid: np.ndarray, dev: dict | None = None) -> np.ndarray:
    """Binary-ish line mask from normal-angle and depth breaks between 4-neighbours (both sides marked)."""
    d = dev or config.DEVELOP
    cos_t = np.cos(np.radians(d['lineCreaseDeg']))
    lines = np.zeros(valid.shape, dtype=np.float32)
    for axis in (0, 1):
        n0 = normal
        n1 = np.roll(normal, -1, axis=axis)
        v1 = np.roll(valid, -1, axis=axis)
        z1 = np.roll(depth, -1, axis=axis)
        both = valid & v1
        if axis == 0:
            both[-1, :] = False
        else:
            both[:, -1] = False
        dot = np.sum(n0 * n1, axis=-1)
        brk = both & ((dot < cos_t) | (np.abs(depth - z1) > d['lineDepthTiles']))
        lines = np.maximum(lines, brk.astype(np.float32))
        lines = np.maximum(lines, np.roll(brk, 1, axis=axis).astype(np.float32))
    return lines


def outline_alpha(union: np.ndarray, width_px: float) -> np.ndarray:
    """Soft outline OUTSIDE the union silhouette, `width_px` wide (develop px)."""
    if not union.any():
        return np.zeros(union.shape, dtype=np.float32)
    dist = ndimage.distance_transform_edt(~union)
    return np.clip(width_px - dist + 0.5, 0.0, 1.0).astype(np.float32) * (~union)


def develop_colour(passes: dict[str, np.ndarray], *, outline: bool, partition: bool,
                   dev: dict | None = None) -> dict[str, np.ndarray]:
    """
    passes (develop res): Alpha, DiffCol, DiffDir, AO, Normal, Emit, Depth (straight, inf = empty), own, mask.
    Returns master-res {'rgba': straight-alpha float (H, W, 4), 'fx': emission RGB (H, W, 3), 'debug': {...}}.
    """
    d = dev or config.DEVELOP
    k = config.DEV_SCALE
    a = np.clip(passes['Alpha'][..., 0], 0.0, 1.0)
    alb = np.clip(_straight(passes['DiffCol'][..., :3], a), 0.0, 1.0)
    sun = np.clip(_straight(passes['DiffDir'][..., 0], a) * config.SUN_NORM, 0.0, 1.5)
    ao = np.clip(_straight(passes['AO'][..., 0], a), 0.0, 1.0)
    nrm = _straight(passes['Normal'][..., :3], a)
    nrm = nrm / np.maximum(np.linalg.norm(nrm, axis=-1, keepdims=True), 1e-6)
    emit = passes['Emit'][..., :3]
    own = np.clip(_straight(passes['own'][..., 0], a), 0.0, 1.0)
    depth = passes['Depth'][..., 0]
    union = a > 0.5

    light = toon_light(sun, ao, d)
    col = alb * light
    to_sun = np.asarray(config.TO_SUN, dtype=np.float32)
    rim = smoothstep(0.35, 0.85, np.sum(nrm * to_sun, axis=-1)) * smoothstep(0.15, 0.65, 1.0 - np.abs(nrm[..., 2]))
    col = col + d['rimStrength'] * rim[..., None] * np.asarray(config.DEVELOP['litMul'], dtype=np.float32)
    col = col + d['emitGain'] * _straight(emit, a)

    lines = crease_lines(nrm, depth, union, d)
    lw = np.asarray(rgb('lineWarm'), dtype=np.float32)
    kk = (lines * d['lineDarken'])[..., None]
    col = col * (1.0 - kk) + lw * kk * 0.45

    prem = np.concatenate([col * a[..., None], a[..., None]], axis=-1)
    if outline:
        oa = outline_alpha(union, d['envOutlinePx'])
        prem[..., :3] += lw * (oa * (1.0 - a))[..., None]
        prem[..., 3] += oa * (1.0 - a)
    fx = emit.copy()

    if partition:
        piece = own > 0.5
        filled = prem[..., 3] > 1e-4
        if (~union).any() and union.any():
            _, (iy, ix) = ndimage.distance_transform_edt(~union, return_indices=True)
            piece = np.where(union, piece, piece[iy, ix])
        piece = piece & filled
        cover = box_down(prem[..., 3], k)
        frac = box_down(piece * prem[..., 3], k) / np.maximum(cover, 1e-6)
        hard = (frac > 0.5).astype(np.float32)
        prem_m = box_down(prem, k) * hard[..., None]
        fx_m = box_down(fx * piece[..., None], k) * hard[..., None]
    else:
        prem_m = box_down(prem, k)
        fx_m = box_down(fx, k)

    am = np.clip(prem_m[..., 3], 0.0, 1.0)
    rgb_m = _straight(prem_m[..., :3], am)
    rgba = np.concatenate([np.clip(rgb_m, 0.0, 1.0), am[..., None]], axis=-1)
    debug = {
        'albedo': box_down(np.concatenate([alb * a[..., None], a[..., None]], -1), k),
        'sun': box_down(np.concatenate([np.repeat((np.clip(sun, 0, 1) * a)[..., None], 3, -1), a[..., None]], -1), k),
        'toon': box_down(np.concatenate([light * a[..., None], a[..., None]], -1), k),
        'ao': box_down(np.concatenate([np.repeat((ao * a)[..., None], 3, -1), a[..., None]], -1), k),
        'normal': box_down(np.concatenate([(nrm * 0.5 + 0.5) * a[..., None], a[..., None]], -1), k),
        'lines': box_down(np.concatenate([np.repeat((lines * a)[..., None], 3, -1), a[..., None]], -1), k),
        'own': box_down(np.concatenate([np.stack([own * a, own * a * 0.4, (1 - own) * a], -1), a[..., None]], -1), k),
        'emit': box_down(np.concatenate([np.clip(emit, 0, 1), a[..., None]], -1), k),
    }
    return {'rgba': rgba, 'fx': np.clip(fx_m, 0.0, 4.0), 'debug': debug}


def develop_shadow(passes: dict[str, np.ndarray]) -> np.ndarray:
    """Shadow render (white ground, asset camera-invisible) -> master-res (H, W, 2): R = sun shadow, G = contact."""
    k = config.DEV_SCALE
    a = np.clip(passes['Alpha'][..., 0], 0.0, 1.0)
    lit = _straight(passes['DiffDir'][..., 0], a) * config.SUN_NORM / np.sin(np.radians(config.SUN_ELEVATION_DEG))
    sun = np.clip(1.0 - lit, 0.0, 1.0) * a
    contact = np.clip(1.0 - _straight(passes['AO'][..., 0], a), 0.0, 1.0) * a
    return box_down(np.stack([sun, contact], axis=-1), k)
