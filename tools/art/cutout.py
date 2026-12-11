"""
Character cutout EXPERIMENT (W2 prep, not wired into the game): a Gemini character sheet on a magenta background ->
unit sprites in the photo-studio format, plus the director's comparison sheets.

Nothing here touches the runtime atlas: sprites go to tools/art/build/cutout/ (gitignored) in the same layout as
build/60 (sprites.json + <id>.color.png straight RGBA + <id>.shadow.png R = sun shadow, G = contact), so the
existing preview compositor (studio/compose.py, the 0.9 CSS px display outline included) draws them unchanged.

Candidates for otterA (the director picks by eye):
  1  bpy         the current studio bake (baseline, build/60/unit/otterA/idle0_*)
  2  neutral     neutral.png -> cutout -> palette grade -> ground shadow (left = plain mirror)
  3  neutralSun  2 + a weak studio-sun term from the silhouette relief (mirror FIRST, then shade: no back light);
                 the strength is picked from SUN_TRIALS by measurement (light_contrast, choose_sun_strength)
  4  flatRelit   B': flat.png -> cutout -> palette grade -> silhouette relief normals -> the studio develop step
                 (develop.develop_colour: the same cel bands / cool-warm light / rim as every baked unit)

Common steps: magenta key with colour un-mixing (soft edge alpha; edge pixels take the nearest clean foreground
colour, so no magenta survives) -> 1 px edge trim -> Gemini outline check (stripped if present) -> pose split by
connected components (the poses overlap on x) -> palette: ingest.quantise labels every pixel with an otterA token
after a small median (JPG noise), then a per-token gain moves each region onto its token (drawn tones and the
sheet's own shading stay) -> scale to the baked otterA's screen height, anchored at the feet (toe offset copied
from the bake) -> ground shadow (standing: the silhouette given the relief's depth, laid on the ground away from the
sun, + a contact ellipse at the feet; lying: its own footprint shadow). Deterministic: no randomness, same sheets
-> same bytes. Source sheets are only read.

    tools/art/.venv/bin/python tools/art/cutout.py             # sprites -> build/cutout/
    tools/art/.venv/bin/python tools/art/cutout.py --review    # + comparison WebPs -> review/character-test/

Needs build/60 holding the baseline and the background pieces (no full re-bake):
    tools/art/.venv/bin/python tools/art/bake.py --only 'unit/otterA/idle0_*' 'kit/wall/m02' 'kit/wall/m08' \
        'kit/wall/m10' 'kit/sandbag/m01' 'kit/sandbag/m04' 'kit/sandbag/m05' 'building/battery/r0_f100'
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from studio import config  # noqa: E402
from studio.develop import box_down, develop_colour, toon_light  # noqa: E402
from studio.oblique import resample  # noqa: E402

SHEETS = os.path.join(HERE, 'assets_in', 'gemini')
BUILD = os.path.join(HERE, 'build')
OUT = os.path.join(BUILD, 'cutout')
REVIEW_DIR = os.path.join(HERE, 'review', 'character-test')
BASELINE = 'unit/otterA/idle0_r'
KEY_RGB = (1.0, 0.0, 1.0)

#: The tokens critter.OTTER_A is built from: the cutout is snapped onto otterA's own palette only.
OTTER_A_TOKENS = ('otterFurMid', 'otterFurDark', 'otterCream', 'nose', 'eye', 'whisker', 'brow', 'mouth', 'olive',
                  'oliveDark', 'strap', 'lensClear')

CUTOUT = {
    # --- key (RGB distance to #FF00FF in 0..1 units; sheet measured: 99 % of the background within 9/255) ---
    'bgDist': 30 / 255,         # below: background
    'coreDist': 150 / 255,      # above and spill-free: a clean foreground colour (un-mixing reference)
    'spillMax': 4 / 255,        # min(R, B) - G above this = magenta tint (JPG chroma bleeds 1-2 px inward)
    'edgeReachPx': 4,           # soft edge width the un-mixing may reach from a clean pixel (JPG edges: 2-3 px)
    'edgeDepthPx': 2,           # clean reference pixels sit at least this far inside the silhouette
    'trimPx': 1,                # edge trim after keying
    'specklePx': 24,            # foreground islands smaller than this are JPG noise
    # --- Gemini outline check: boundary-band luminance / interior luminance below this = a drawn outline ---
    'rimRatio': 0.8,
    'rimMaxPx': 4,
    # --- palette ---
    'denoisePx': 3,             # median before quantisation (JPG block noise)
    'gradeBlurPx': 1.0,         # softens the per-token gain field across material boundaries (source px)
    # --- placement ---
    'footBand': 0.05,           # bottom fraction of the standing silhouette = the feet (anchor x)
    # --- silhouette relief for shading (develop resolution) ---
    'partWeight': 0.35,         # extra round bulge per palette region (helmet / vest / belly read as parts)
    'reliefFlatten': 0.85,      # < 1: slightly flatter than a full half circle (a chubby, not tubular, body)
    'reliefSmoothPx': 1.5,      # removes the pixel staircase of the relief
    # --- ground shadow (tiles) ---
    'shadowSoft': 0.012,        # gaussian softening of the cast shadow
    'lieSquash': 0.5,           # lying: ground footprint = the silhouette squashed toward its base
    'lieThick': 0.5,            # lying: body height = this x silhouette height / cos(unit camera)
    'lieContactSigma': 0.05,    # lying: contact shade = footprint blurred by this
}

#: Candidate 3 sun-term strengths tried (0 = candidate 2, 1 = full studio light on top of the neutral light).
SUN_TRIALS = (0.25, 0.5, 0.75)


# ---------------------------------------------------------------------------------------------------------------
# small helpers
# ---------------------------------------------------------------------------------------------------------------


def load_rgb(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 255.0


def luminance(rgb: np.ndarray) -> np.ndarray:
    return rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722


def _palette():
    """ingest.py's palette quantiser (imports bpy at module level, so it is loaded lazily)."""
    import ingest
    return ingest


def _straight(prem: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    a = np.clip(prem[..., 3], 0.0, 1.0)
    inv = np.where(a > 1e-4, 1.0 / np.maximum(a, 1e-4), 0.0)
    return np.clip(prem[..., :3] * inv[..., None], 0.0, 1.0), a


def _u8(img: np.ndarray) -> np.ndarray:
    return np.clip(np.round(img * 255.0), 0, 255).astype(np.uint8)


# ---------------------------------------------------------------------------------------------------------------
# 1. key: magenta out, soft edges, edge colour clean-up, 1 px trim
# ---------------------------------------------------------------------------------------------------------------


def key_sheet(img: np.ndarray, cfg: dict = CUTOUT) -> tuple[np.ndarray, np.ndarray]:
    """
    Chroma key with colour un-mixing. A pixel is p = a * F + (1 - a) * K (K = magenta); F is taken from the nearest
    clean foreground pixel, a from the projection of p - K on F - K. Edge pixels then get F as their colour, so no
    magenta survives in partially transparent pixels. "Clean" = far from magenta, no magenta tint (spill test: JPG
    chroma bleeds 1-2 px inward) and at least cfg['edgeDepthPx'] inside the silhouette (a brown pixel 10 % mixed
    with magenta still passes the first two tests). Parts too thin to hold a clean pixel (whiskers over the
    background come out of the JPG already pink) use their own colour with the magenta tint removed (despill: R and
    B are pulled down to G). Finally the matte is eroded by cfg['trimPx']. Returns (straight RGB, alpha).
    """
    K = np.asarray(KEY_RGB, dtype=np.float32)
    d = np.linalg.norm(img - K, axis=-1)
    spill = np.minimum(img[..., 0], img[..., 2]) - img[..., 1]
    fgish = d > cfg['coreDist']
    cand = fgish & (spill < cfg['spillMax'])
    if not fgish.any():
        return np.zeros_like(img), np.zeros(img.shape[:2], dtype=np.float32)
    reach = cfg['edgeReachPx']
    despill = img - np.maximum(spill, 0.0)[..., None] * np.array([1.0, 0.0, 1.0], dtype=np.float32)
    dist_f, (fy, fx) = ndimage.distance_transform_edt(~fgish, return_indices=True)
    F = despill[fy, fx]
    core = fgish.copy()
    if cand.any():
        dist_c, (cy, cx) = ndimage.distance_transform_edt(~cand, return_indices=True)
        near_c = dist_c <= reach
        F = np.where(near_c[..., None], img[cy, cx], F)
        core = cand | (fgish & ~near_c)
        deep = cand & (ndimage.distance_transform_edt(fgish) > cfg['edgeDepthPx'])
        if deep.any():
            dist_d, (dy, dx) = ndimage.distance_transform_edt(~deep, return_indices=True)
            use_deep = dist_d <= cfg['edgeDepthPx'] + reach
            F = np.where(use_deep[..., None], img[dy, dx], F)
            core = deep | (core & ~use_deep)
    fk = F - K
    a = np.sum((img - K) * fk, axis=-1) / np.maximum(np.sum(fk * fk, axis=-1), 1e-6)
    a = np.clip(a, 0.0, 1.0)
    a[(d < cfg['bgDist']) | (dist_f > reach)] = 0.0
    a[core & cand] = 1.0
    t = int(cfg['trimPx'])
    if t > 0:
        a = ndimage.grey_erosion(a, size=(2 * t + 1, 2 * t + 1))
    rgb = np.where((core & cand)[..., None], img, F)
    return rgb.astype(np.float32), a.astype(np.float32)


def dark_rim_px(rgb: np.ndarray, alpha: np.ndarray, cfg: dict = CUTOUT) -> int:
    """Width (px) of a drawn dark outline along the silhouette (0 = none): leading 1 px bands that are clearly
    darker than the interior just inside them."""
    solid = alpha > 0.5
    if solid.sum() < 64:
        return 0
    dt = ndimage.distance_transform_edt(solid)
    lum = luminance(rgb)
    m = cfg['rimMaxPx']
    inner = (dt > m + 2) & (dt <= m + 8)
    if not inner.any():
        return 0
    ref = float(lum[inner].mean())
    width = 0
    for w in range(1, m + 1):
        band = (dt > w - 1) & (dt <= w)
        if band.any() and float(lum[band].mean()) < cfg['rimRatio'] * ref:
            width = w
        else:
            break
    return width


def strip_rim(alpha: np.ndarray, width: int) -> np.ndarray:
    if width <= 0:
        return alpha
    return ndimage.grey_erosion(alpha, size=(2 * width + 1, 2 * width + 1))


# ---------------------------------------------------------------------------------------------------------------
# 2. pose split (connected components: the two poses overlap on x by a few px, so no blank-column split)
# ---------------------------------------------------------------------------------------------------------------


def split_poses(alpha: np.ndarray, n_poses: int = 2, cfg: dict = CUTOUT) -> list[np.ndarray]:
    """Alpha per pose, ordered left to right. Specks below cfg['specklePx'] are dropped; any other island (a loose
    whisker) and every soft edge pixel joins the nearest pose."""
    solid = alpha > 0.5
    lab, n = ndimage.label(solid)
    if n < n_poses:
        raise ValueError(f'expected {n_poses} poses, found {n} components')
    sizes = ndimage.sum(solid, lab, index=np.arange(1, n + 1))
    order = np.argsort(-sizes, kind='stable')
    poses = order[:n_poses] + 1
    keep = np.zeros(n + 1, dtype=bool)
    keep[np.arange(1, n + 1)[sizes >= cfg['specklePx']]] = True
    speck = (lab > 0) & ~keep[lab]
    a = np.where(speck, 0.0, alpha).astype(np.float32)
    pose_of = np.zeros(n + 1, dtype=np.int32)
    for k, cid in enumerate(poses):
        pose_of[cid] = k + 1
    seed = pose_of[lab]
    _, (iy, ix) = ndimage.distance_transform_edt(seed == 0, return_indices=True)
    owner = seed[iy, ix]
    xs = [ndimage.center_of_mass(lab == cid)[1] for cid in poses]
    left_to_right = np.argsort(xs, kind='stable')
    return [np.where(owner == int(k) + 1, a, 0.0).astype(np.float32) for k in left_to_right]


def crop_box(alpha: np.ndarray, margin: int) -> tuple[slice, slice]:
    ys, xs = np.nonzero(alpha > 0.0)
    h, w = alpha.shape
    return (slice(max(int(ys.min()) - margin, 0), min(int(ys.max()) + 1 + margin, h)),
            slice(max(int(xs.min()) - margin, 0), min(int(xs.max()) + 1 + margin, w)))


# ---------------------------------------------------------------------------------------------------------------
# 3. palette: quantise (ingest.quantise) + grade a shaded sheet toward the tokens
# ---------------------------------------------------------------------------------------------------------------


def palette_labels(rgb: np.ndarray, alpha: np.ndarray, tokens=OTTER_A_TOKENS, cfg: dict = CUTOUT
                   ) -> tuple[np.ndarray, list[str], np.ndarray, np.ndarray]:
    """Nearest otterA palette token per pixel (CIE Lab, ingest.quantise) after a small median (JPG noise).
    Returns (labels int16, -1 = empty; token names; token sRGB colours; the denoised RGB)."""
    ing = _palette()
    names, cols = ing.palette_tokens(list(tokens))
    k = int(cfg['denoisePx'])
    den = ndimage.median_filter(rgb, size=(k, k, 1)) if k > 1 else rgb
    sel = alpha > 0.0
    q = np.round(den[sel] * 255.0).astype(np.int64)
    key = (q[:, 0] << 16) | (q[:, 1] << 8) | q[:, 2]
    uniq, inv = np.unique(key, return_inverse=True)
    uc = np.stack([(uniq >> 16) & 255, (uniq >> 8) & 255, uniq & 255], axis=-1) / 255.0
    idx = np.asarray(ing.quantise(uc, names, cols), dtype=np.int16)[inv.ravel()]
    labels = np.full(alpha.shape, -1, dtype=np.int16)
    labels[sel] = idx
    return labels, names, cols, den.astype(np.float32)


def grade_to_palette(rgb: np.ndarray, alpha: np.ndarray, labels: np.ndarray, cols: np.ndarray,
                     cfg: dict = CUTOUT) -> np.ndarray:
    """Palette grade that keeps the sheet's own shading: per token region, a linear-light gain moves the region's
    median colour onto the token (multiplicative, so light and shadow inside a region keep their ratio)."""
    ing = _palette()
    lin = ing._srgb_to_lin(rgb.astype(np.float64))
    tok = ing._srgb_to_lin(np.asarray(cols, dtype=np.float64))
    gains = np.ones((len(cols), 3), dtype=np.float64)
    solid = alpha >= 0.999
    for k in range(len(cols)):
        sel = (labels == k) & solid
        if sel.sum() >= 16:
            med = np.median(lin[sel], axis=0)
            gains[k] = tok[k] / np.maximum(med, 1e-4)
    g = gains[np.clip(labels, 0, None)]
    if cfg['gradeBlurPx'] > 0:
        g = ndimage.gaussian_filter(g, (cfg['gradeBlurPx'], cfg['gradeBlurPx'], 0))
    return ing._lin_to_srgb(np.clip(lin * g, 0.0, 1.0)).astype(np.float32)


# ---------------------------------------------------------------------------------------------------------------
# 4. placement: scale to the baked otter's screen height, anchor at the feet
# ---------------------------------------------------------------------------------------------------------------


def silhouette_extent(alpha: np.ndarray) -> tuple[int, int]:
    """(top edge, bottom edge) rows of the solid silhouette (pixel-edge coordinates)."""
    ys = np.nonzero((alpha > 0.5).any(axis=1))[0]
    return int(ys.min()), int(ys.max()) + 1


def baseline_metrics(meta: dict, alpha: np.ndarray) -> dict:
    """Screen height and toe offset of the baked otter (master px)."""
    top, bottom = silhouette_extent(alpha)
    ay = meta['color']['anchor'][1]
    return {'height': bottom - top, 'toeBelow': bottom - ay}


def foot_anchor(alpha: np.ndarray, toe_below_src: float, cfg: dict = CUTOUT) -> tuple[float, float]:
    """Standing anchor (source px-edge coords): x = centre of the feet (bottom band), y = toe line - toe offset."""
    top, bottom = silhouette_extent(alpha)
    band = max(int(round((bottom - top) * cfg['footBand'])), 2)
    rows = alpha[bottom - band:bottom]
    xs = np.arange(alpha.shape[1], dtype=np.float64) + 0.5
    w = rows.sum(axis=0)
    return float((xs * w).sum() / max(w.sum(), 1e-9)), bottom - toe_below_src


def body_anchor(alpha: np.ndarray, toe_below_src: float) -> tuple[float, float]:
    """Lying anchor: x = the silhouette's centre of mass, y = its base line - the same toe offset."""
    _, bottom = silhouette_extent(alpha)
    _, cx = ndimage.center_of_mass(alpha)
    return float(cx) + 0.5, bottom - toe_below_src


def to_frame(prem_src: np.ndarray, anchor: tuple[float, float], px_per_src: float, step: int
             ) -> tuple[np.ndarray, tuple[int, int]]:
    """Area-resample a premultiplied source image so the anchor lands on an integer pixel that is a multiple of
    `step` (the develop -> master box downsample keeps it integer). Returns (image, anchor px)."""
    h, w = prem_src.shape[:2]
    ax, ay = anchor
    s = px_per_src
    A = step * math.ceil(ax * s / step)
    B = step * math.ceil(ay * s / step)
    out_w = A + step * math.ceil((w - ax) * s / step)
    out_h = B + step * math.ceil((h - ay) * s / step)
    inv = 1.0 / s
    out = resample(prem_src.astype(np.float32), out_w, out_h, inv, inv, ax - A * inv, ay - B * inv)
    return out.astype(np.float32), (A, B)


def mirror(img: np.ndarray, anchor: tuple[float, float]) -> tuple[np.ndarray, tuple[float, float]]:
    return img[:, ::-1].copy(), (img.shape[1] - anchor[0], anchor[1])


# ---------------------------------------------------------------------------------------------------------------
# 5. shading from the silhouette (candidates 3 and 4)
# ---------------------------------------------------------------------------------------------------------------


def inflate(mask: np.ndarray, labels: np.ndarray | None = None) -> np.ndarray:
    """
    Height field (px) with a round cross-section at every local width: solve lap(u) = -1 inside the mask with u = 0
    outside, then h = sqrt(2 u) (a strip of width w gives exactly a half circle of radius w / 2). With `labels`,
    pixels of different labels do not see each other (each palette region inflates on its own).
    """
    h, w = mask.shape
    idx = -np.ones((h, w), dtype=np.int64)
    n = int(mask.sum())
    if n == 0:
        return np.zeros((h, w), dtype=np.float32)
    idx[mask] = np.arange(n)
    rows = [np.arange(n)]
    cols = [np.arange(n)]
    vals = [np.full(n, 4.0)]
    ys, xs = np.nonzero(mask)
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        y2, x2 = ys + dy, xs + dx
        ok = (y2 >= 0) & (y2 < h) & (x2 >= 0) & (x2 < w)
        ok[ok] &= mask[y2[ok], x2[ok]]
        if labels is not None:
            ok[ok] &= labels[y2[ok], x2[ok]] == labels[ys[ok], xs[ok]]
        rows.append(idx[ys[ok], xs[ok]])
        cols.append(idx[y2[ok], x2[ok]])
        vals.append(np.full(int(ok.sum()), -1.0))
    from scipy.sparse import csr_matrix
    from scipy.sparse.linalg import spsolve
    A = csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n))
    u = spsolve(A, np.ones(n))
    out = np.zeros((h, w), dtype=np.float32)
    out[mask] = np.sqrt(2.0 * np.maximum(u, 0.0))
    return out


def relief_normals(alpha: np.ndarray, labels_onehot: np.ndarray | None, cfg: dict = CUTOUT) -> np.ndarray:
    """
    World-space normals (H, W, 3) of a relief inflated from the silhouette (round body, limbs and tail) plus a
    smaller inflation per palette region (helmet, vest, belly read as separate parts). Camera-space normals are
    rotated into the world by the unit portrait camera (seen from the south at config.UNIT_PORTRAIT_ELEVATION_DEG),
    so the studio sun vector applies unchanged.
    """
    solid = alpha > 0.5
    h = inflate(solid)
    if labels_onehot is not None and cfg['partWeight'] > 0:
        lab = np.argmax(labels_onehot, axis=0)
        h = h + cfg['partWeight'] * inflate(solid, lab)
    h = ndimage.gaussian_filter(h * cfg['reliefFlatten'], cfg['reliefSmoothPx'])
    gy, gx = np.gradient(h)
    n = np.stack([-gx, gy, np.ones_like(h)], axis=-1)          # camera: x right, y up, z toward the viewer
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    e = math.radians(config.UNIT_PORTRAIT_ELEVATION_DEG)
    up = np.array((0.0, math.sin(e), math.cos(e)), dtype=np.float32)
    toward = np.array((0.0, -math.cos(e), math.sin(e)), dtype=np.float32)
    right = np.array((1.0, 0.0, 0.0), dtype=np.float32)
    return (n[..., :1] * right + n[..., 1:2] * up + n[..., 2:3] * toward).astype(np.float32)


def sun_term(normals: np.ndarray) -> np.ndarray:
    """Lambert term toward the studio sun (what develop reads from the normalised DiffDir pass)."""
    return np.clip(np.sum(normals * np.asarray(config.TO_SUN, dtype=np.float32), axis=-1), 0.0, 1.5)


def develop_relit(albedo: np.ndarray, alpha: np.ndarray, normals: np.ndarray) -> np.ndarray:
    """B': hand the flat albedo + relief normals to the studio develop step as if they were render passes
    (no self shadow, no AO, flat depth = no crease lines). Returns master-res straight RGBA."""
    a = alpha[..., None]
    zeros = np.zeros_like(alpha)[..., None]
    passes = {
        'Alpha': a,
        'DiffCol': albedo * a,
        'DiffDir': (sun_term(normals) / config.SUN_NORM)[..., None] * a,
        'AO': a,
        'Normal': normals * a,
        'Emit': np.repeat(zeros, 3, axis=-1),
        'Depth': np.where(alpha > 0.5, 60.0, 1e6)[..., None].astype(np.float32),
        'own': a,
        'mask': zeros,
    }
    return develop_colour(passes, outline=False, partition=False)['rgba']


def sun_overlay(base: np.ndarray, normals: np.ndarray, strength: float) -> np.ndarray:
    """Candidate 3: the studio toon light, normalised to its mid band, laid over an already-lit image at
    `strength` (mid band unchanged, the sun side warmer / brighter, the far side cooler / darker)."""
    d = config.DEVELOP
    light = toon_light(sun_term(normals), np.ones(base.shape[:2], dtype=np.float32))
    lo = np.asarray(d['shadowMul'], dtype=np.float32)
    hi = np.asarray(d['litMul'], dtype=np.float32)
    mid = lo + (hi - lo) * d['midLevel']
    return np.clip(base * (1.0 + strength * (light / mid - 1.0)), 0.0, 1.0)


# ---------------------------------------------------------------------------------------------------------------
# 6. ground shadows (oblique ground sprites at master PPT, R = sun shadow, G = contact)
# ---------------------------------------------------------------------------------------------------------------


def _ground_frame(gx: np.ndarray, gy: np.ndarray, pad: float, ppt: int) -> tuple[float, float, int, int]:
    u0 = math.floor((float(gx.min()) - pad) * ppt) / ppt
    u1 = math.ceil((float(gx.max()) + pad) * ppt) / ppt
    v0 = math.floor((float(gy.min()) - pad) * ppt) / ppt
    v1 = math.ceil((float(gy.max()) + pad) * ppt) / ppt
    return u0, v1, int(round((u1 - u0) * ppt)), int(round((v1 - v0) * ppt))


def _splat_max(gx, gy, val, u0, v1, w, h, ppt) -> np.ndarray:
    out = np.zeros((h, w), dtype=np.float32)
    c = np.clip(np.floor((gx - u0) * ppt).astype(np.int64), 0, w - 1)
    r = np.clip(np.floor((v1 - gy) * ppt).astype(np.int64), 0, h - 1)
    np.maximum.at(out, (r, c), val.astype(np.float32))
    return out


def contact_ellipse(meta: dict, shadow: np.ndarray) -> dict:
    """Contact ellipse measured on the baked otter's contact channel (G): weighted centre and spread, in tiles."""
    g = shadow[..., 1].astype(np.float64)
    ax, ay = meta['shadow']['anchor']
    ys, xs = np.mgrid[0:g.shape[0], 0:g.shape[1]]
    w = g.sum()
    cx = (xs * g).sum() / w + 0.5 - ax
    cy = (ys * g).sum() / w + 0.5 - ay
    sx = math.sqrt(((xs + 0.5 - ax - cx) ** 2 * g).sum() / w)
    sy = math.sqrt(((ys + 0.5 - ay - cy) ** 2 * g).sum() / w)
    ppt = meta.get('ppt', config.PPT)
    return {'sx': sx / ppt, 'sy': sy / ppt, 'peak': float(g.max())}


def standing_shadow(alpha: np.ndarray, anchor: tuple[int, int], ellipse: dict, cfg: dict = CUTOUT,
                    ppt: int = config.PPT) -> tuple[np.ndarray, tuple[int, int]]:
    """
    Standing pose: the silhouette given a body. Every pixel's ray through the unit camera carries body from
    y = -d to +d around the foot plane, where d is the same round relief the shading uses (inflate: thin tail ->
    thin, round tummy -> deep). Each of those points drops its sun ray on the ground (away from the sun: left-down
    on screen), the union is softened, and a contact ellipse sized like the baked otter's sits under the feet.
    """
    e = math.radians(config.UNIT_PORTRAIT_ELEVATION_DEG)
    sx, sy, sz = config.TO_SUN
    solid = alpha > 0.5
    depth = inflate(solid) * cfg['reliefFlatten'] / ppt          # half depth in tiles
    jj, ii = np.nonzero(alpha > 0.02)
    a = alpha[jj, ii]
    d = depth[jj, ii]
    ax, ay = anchor
    u = (ii + 0.5 - ax) / ppt
    dh = (ay - (jj + 0.5)) / ppt
    n = max(int(math.ceil(2 * float(d.max()) * ppt)) + 1, 2)
    t = np.linspace(-1.0, 1.0, n, dtype=np.float32)
    y = d[:, None] * t[None, :]                                  # (pixels, samples) along the view ray
    z = np.maximum((dh[:, None] - y * math.sin(e)) / math.cos(e), 0.0)
    gx = (u[:, None] - sx / sz * z).ravel()
    gy = (y - sy / sz * z).ravel()
    val = np.repeat(a, n)
    pad = 4 * cfg['shadowSoft'] + 3 * max(ellipse['sx'], ellipse['sy'])
    u0, v1, w, h = _ground_frame(np.append(gx, 0.0), np.append(gy, 0.0), pad, ppt)
    sun = _splat_max(gx, gy, val, u0, v1, w, h, ppt)
    sun = ndimage.grey_closing(sun, size=(3, 3))                 # splat pinholes
    sun = ndimage.gaussian_filter(sun, cfg['shadowSoft'] * ppt)
    yy, xx = np.mgrid[0:h, 0:w]
    ox = -u0 * ppt
    oy = v1 * ppt
    contact = ellipse['peak'] * np.exp(-0.5 * (((xx + 0.5 - ox) / (ellipse['sx'] * ppt)) ** 2
                                              + ((yy + 0.5 - oy) / (ellipse['sy'] * ppt)) ** 2))
    return np.stack([np.clip(sun, 0, 1), contact.astype(np.float32)], axis=-1), (int(round(ox)), int(round(oy)))


def lying_shadow(alpha: np.ndarray, anchor: tuple[int, int], cfg: dict = CUTOUT, ppt: int = config.PPT
                 ) -> tuple[np.ndarray, tuple[int, int]]:
    """
    Lying pose: its own shadow. The ground footprint is the silhouette squashed toward its base; the cast shadow is
    that footprint swept away from the sun up to the body height (a low body -> a short shadow peeking out
    left-down); the contact shade is the footprint blurred.
    """
    e = math.radians(config.UNIT_PORTRAIT_ELEVATION_DEG)
    sx, sy, sz = config.TO_SUN
    jj, ii = np.nonzero(alpha > 0.02)
    a = alpha[jj, ii]
    ax, ay = anchor
    u = (ii + 0.5 - ax) / ppt
    dh = (ay - (jj + 0.5)) / ppt
    gy = dh * cfg['lieSquash']
    top, bottom = silhouette_extent(alpha)
    t_world = cfg['lieThick'] * (bottom - top) / ppt / math.cos(e)
    dx, dy = -sx / sz * t_world, -sy / sz * t_world
    pad = 4 * cfg['shadowSoft'] + 3 * cfg['lieContactSigma'] + abs(dx) + abs(dy)
    u0, v1, w, h = _ground_frame(np.append(u, 0.0), np.append(gy, 0.0), pad, ppt)
    foot = _splat_max(u, gy, a, u0, v1, w, h, ppt)
    foot = ndimage.grey_closing(foot, size=(3, 1))  # squashing leaves no gaps; closes 1 px row skips
    steps = max(int(math.ceil(math.hypot(dx, dy) * ppt)), 1)
    cast = np.zeros_like(foot)
    for k in range(steps + 1):
        t = k / steps
        cast = np.maximum(cast, ndimage.shift(foot, (-dy * t * ppt, dx * t * ppt), order=1))
    sun = ndimage.gaussian_filter(cast, cfg['shadowSoft'] * ppt)
    contact = ndimage.gaussian_filter(foot, cfg['lieContactSigma'] * ppt)
    contact = contact / max(float(contact.max()), 1e-6)
    return (np.stack([np.clip(sun, 0, 1), np.clip(contact, 0, 1)], axis=-1).astype(np.float32),
            (int(round(-u0 * ppt)), int(round(v1 * ppt))))


# ---------------------------------------------------------------------------------------------------------------
# 7. candidates
# ---------------------------------------------------------------------------------------------------------------


def light_contrast(rgba: np.ndarray, cfg: dict = CUTOUT) -> float:
    """How strongly a sprite shows the studio sun: inflate its own silhouette, class pixels by the develop cel
    bands (sun side = at or above band2, far side = below band1), and divide the mean luminance of the sun side by
    the far side. The same measure for baked and cutout sprites (1 = no light direction at all)."""
    a = rgba[..., 3]
    s = sun_term(relief_normals(a, None, cfg))
    lum = luminance(rgba[..., :3])
    solid = a > 0.9
    d = config.DEVELOP
    lit = solid & (s >= d['band2'])
    far = solid & (s < d['band1'])
    if lit.sum() < 32 or far.sum() < 32:
        return float('nan')
    return float(lum[lit].mean() / max(lum[far].mean(), 1e-6))


def _onehot_dev(labels: np.ndarray, n: int, anchor, s: float, step: int) -> np.ndarray:
    hot = np.stack([(labels == k).astype(np.float32) for k in range(n)], axis=-1)
    out, _ = to_frame(hot, anchor, s, step)
    return np.moveaxis(out, -1, 0)


def build_candidates(base_meta: dict, base_alpha: np.ndarray, base_shadow: np.ndarray, sheets: str,
                     cfg: dict = CUTOUT, trials=SUN_TRIALS) -> tuple[dict, dict]:
    """All cutout sprites for otterA. Returns ({sid: {'rgba', 'shadow', 'anchor', 'shadowAnchor'}}, report)."""
    flat_rgb, flat_a = key_sheet(load_rgb(os.path.join(sheets, 'flat.png')), cfg)
    neu_rgb, neu_a = key_sheet(load_rgb(os.path.join(sheets, 'neutral.png')), cfg)
    report: dict = {'rim': {}}
    for name, rgb, a in (('flat', flat_rgb, flat_a), ('neutral', neu_rgb, neu_a)):
        width = dark_rim_px(rgb, a, cfg)
        report['rim'][name] = width
        if width:
            a[:] = strip_rim(a, width)
    flat_poses = split_poses(flat_a, 2, cfg)
    neu_poses = split_poses(neu_a, 2, cfg)
    flat_lab, names, cols, flat_den = palette_labels(flat_rgb, flat_a, OTTER_A_TOKENS, cfg)
    neu_lab, _, _, neu_den = palette_labels(neu_rgb, neu_a, OTTER_A_TOKENS, cfg)
    # the two sheets share one layout (silhouette IoU 99.6 %): flat labels mark materials, not lighting
    lab_for_neutral = np.where(flat_a > 0.5, flat_lab, neu_lab)
    graded = grade_to_palette(neu_den, neu_a, lab_for_neutral, cols, cfg)
    # B' albedo: the same palette grade on the flat sheet (drawn tones such as tail segments survive, colours snap)
    albedo = grade_to_palette(flat_den, flat_a, flat_lab, cols, cfg)
    report['tokens'] = {n: int((flat_lab == k).sum()) for k, n in enumerate(names)}

    bm = baseline_metrics(base_meta, base_alpha)
    ellipse = contact_ellipse(base_meta, base_shadow)
    top, bottom = silhouette_extent(flat_poses[0])
    s = bm['height'] / (bottom - top)                      # master px per sheet px (both poses, one sheet scale)
    toe_src = bm['toeBelow'] / s
    report.update({'baseline': bm, 'contactEllipse': ellipse, 'masterPxPerSheetPx': s,
                   'sheetStandingHeightPx': bottom - top})

    k = config.DEV_SCALE
    out: dict = {}

    def finish(sid: str, rgba: np.ndarray, anchor: tuple[int, int], lying: bool) -> None:
        sh, sa = (lying_shadow(rgba[..., 3], anchor, cfg) if lying
                  else standing_shadow(rgba[..., 3], anchor, ellipse, cfg))
        out[sid] = {'rgba': rgba, 'anchor': anchor, 'shadow': sh, 'shadowAnchor': sa}

    for pose_i, (pose, lying) in enumerate((('idle0', False), ('sleep0', True))):
        fa, na = flat_poses[pose_i], neu_poses[pose_i]
        box = crop_box(np.maximum(fa, na), 8)
        fa, na = fa[box], na[box]
        anchor_src = body_anchor(fa, toe_src) if lying else foot_anchor(fa, toe_src, cfg)
        facings = (('r', False),) if lying else (('r', False), ('l', True))
        for side, flip in facings:
            alb, f_a, g_rgb, n_a, lab = albedo[box], fa, graded[box], na, flat_lab[box]
            anc = anchor_src
            if flip:  # mirror FIRST, shade afterwards: the sun stays on the right (no back light)
                alb, anc2 = mirror(alb, anc)
                f_a, _ = mirror(f_a, anc)
                g_rgb, _ = mirror(g_rgb, anc)
                n_a, _ = mirror(n_a, anc)
                lab, _ = mirror(lab, anc)
                anc = anc2
            # 2 neutral: palette-graded neutral light, nothing else
            prem, a_dev = to_frame(np.concatenate([g_rgb * n_a[..., None], n_a[..., None]], -1), anc, s * k, k)
            neutral_rgb, neutral_a = _straight(prem)
            master = box_down(prem, k)
            anchor_m = (a_dev[0] // k, a_dev[1] // k)
            rgb_m, am = _straight(master)
            finish(f'unit/otterA_neutral/{pose}_{side}', np.concatenate([rgb_m, am[..., None]], -1), anchor_m,
                   lying)
            # 3 neutral + weak sun (relief from the neutral silhouette, palette regions from flat)
            hot = _onehot_dev(lab, len(names), anc, s * k, k)
            nrm_n = relief_normals(neutral_a, hot, cfg)
            for st in trials:
                lit = sun_overlay(neutral_rgb, nrm_n, st)
                pm = box_down(np.concatenate([lit * neutral_a[..., None], neutral_a[..., None]], -1), k)
                rgb_m, am = _straight(pm)
                finish(f'unit/otterA_neutralSun{int(round(st * 100)):02d}/{pose}_{side}',
                       np.concatenate([rgb_m, am[..., None]], -1), anchor_m, lying)
            # 4 B': flat albedo -> relief normals -> studio develop (same frame as 2: same crop, anchor, scale)
            prem_f, af_dev = to_frame(np.concatenate([alb * f_a[..., None], f_a[..., None]], -1), anc, s * k, k)
            alb_dev, a_f = _straight(prem_f)
            nrm_f = relief_normals(a_f, hot, cfg)
            rgba = develop_relit(alb_dev, a_f, nrm_f)
            finish(f'unit/otterA_flatRelit/{pose}_{side}', rgba, (af_dev[0] // k, af_dev[1] // k), lying)
    return out, report


def choose_sun_strength(sprites: dict, base_rgba: np.ndarray, trials=SUN_TRIALS) -> tuple[float, dict]:
    """Pick the candidate-3 strength whose light contrast (right-facing standing) is closest to the baked otter's,
    never above it: the environment and the baked units share one sun, so that contrast is the ceiling."""
    target = light_contrast(base_rgba)
    scores = {st: light_contrast(sprites[f'unit/otterA_neutralSun{int(round(st * 100)):02d}/idle0_r']['rgba'])
              for st in trials}
    ok = [st for st in trials if scores[st] <= target] or list(trials)
    best = min(ok, key=lambda st: (abs(scores[st] - target), st))
    return best, {'target': target, 'neutral': light_contrast(sprites['unit/otterA_neutral/idle0_r']['rgba']),
                  'trials': scores, 'flatRelit': light_contrast(sprites['unit/otterA_flatRelit/idle0_r']['rgba'])}


def write_bank(out_dir: str, sprites: dict) -> dict:
    """Write the sprites in the build/<angle> layout the preview compositor reads."""
    if os.path.isdir(os.path.join(out_dir, 'sprites')):
        shutil.rmtree(os.path.join(out_dir, 'sprites'))
    meta = {}
    for sid in sorted(sprites):
        sp = sprites[sid]
        base = os.path.join(out_dir, 'sprites', sid)
        os.makedirs(os.path.dirname(base), exist_ok=True)
        Image.fromarray(_u8(sp['rgba']), 'RGBA').save(base + '.color.png', optimize=True)
        sh = np.zeros(sp['shadow'].shape[:2] + (3,), dtype=np.float32)
        sh[..., :2] = sp['shadow']
        Image.fromarray(_u8(sh), 'RGB').save(base + '.shadow.png', optimize=True)
        h, w = sp['rgba'].shape[:2]
        top, _ = silhouette_extent(sp['rgba'][..., 3])
        ax, ay = sp['anchor']
        meta[sid] = {
            'id': sid, 'category': 'unit', 'mode': 'ortho', 'theta': config.ANGLES[0],
            'camera': config.UNIT_PORTRAIT_ELEVATION_DEG, 'ppt': config.PPT,
            'color': {'w': w, 'h': h, 'anchor': [int(ax), int(ay)]},
            'shadow': {'w': sp['shadow'].shape[1], 'h': sp['shadow'].shape[0], 'anchor': list(sp['shadowAnchor'])},
            'fx': None, 'sockets': {'foot': [float(ax), float(ay)], 'head': [float(ax), float(top + 12)]},
            'outline': 'display', 'source': 'cutout.py (Gemini otterA sheet)',
        }
    with open(os.path.join(out_dir, 'sprites.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
    return meta


def load_baseline(build60: str) -> tuple[dict, np.ndarray, np.ndarray]:
    with open(os.path.join(build60, 'sprites.json')) as f:
        meta = json.load(f)
    if BASELINE not in meta:
        raise SystemExit(f'{BASELINE} missing in {build60}: tools/art/.venv/bin/python tools/art/bake.py --only '
                         f"'unit/otterA/idle0_*'")
    sp = os.path.join(build60, 'sprites', BASELINE)
    rgba = np.asarray(Image.open(sp + '.color.png').convert('RGBA')).astype(np.float32) / 255.0
    shadow = np.asarray(Image.open(sp + '.shadow.png').convert('RGB')).astype(np.float32) / 255.0
    return meta[BASELINE], rgba, shadow


def build(sheets: str = os.path.join(SHEETS, 'otterA'), build60: str = os.path.join(BUILD, '60'),
          out_dir: str = OUT) -> dict:
    base_meta, base_rgba, base_shadow = load_baseline(build60)
    sprites, report = build_candidates(base_meta, base_rgba[..., 3], base_shadow, sheets)
    best, sun = choose_sun_strength(sprites, base_rgba)
    tag = f'{int(round(best * 100)):02d}'
    for sid in [s for s in sprites if s.startswith(f'unit/otterA_neutralSun{tag}/')]:
        sprites[sid.replace(f'neutralSun{tag}', 'neutralSun')] = sprites[sid]
    report['sunStrength'] = {'chosen': best, **sun}
    os.makedirs(out_dir, exist_ok=True)
    write_bank(out_dir, sprites)
    with open(os.path.join(out_dir, 'report.json'), 'w') as f:
        json.dump(report, f, indent=1, sort_keys=True, default=float)
    return report


# ---------------------------------------------------------------------------------------------------------------
# 8. review sheets (director): real environment, 4 candidates, day light
# ---------------------------------------------------------------------------------------------------------------

FONT_KO = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'
DPR = 2  # the WebGL renderer caps the drawing buffer at DPR 2 (src/data/glRendererConfig.ts dprCap)

CANDIDATES = (
    ('bpy', 'unit/otterA', '① 지금 방식 — 3D로 만들어 구운 수달',
     '기준선. 총을 든 그림뿐이고, 누운 그림은 아직 없습니다'),
    ('neutral', 'unit/otterA_neutral', '② 중립광 — Gemini 그림 + 우리 색',
     '위에서 고르게 비춘 그림을 오려 색만 우리 팔레트로 맞춤'),
    ('neutralSun', 'unit/otterA_neutralSun', '③ 중립광 + 약한 햇빛',
     '②에 우리 해(오른쪽 위) 방향 명암을 살짝 덧칠'),
    ('flatRelit', 'unit/otterA_flatRelit', "④ B′ — 평면색 + 빛 새로 칠하기",
     '명암 없는 그림에 3D 수달과 같은 방식으로 빛을 새로 칠함'),
)

CHECKS = (
    ('빛이 환경과 같은 쪽(오른쪽 위)에서 오는가', '벽·토낭은 오른쪽 위가 밝고 왼쪽 아래가 어둡습니다. 수달도 그런가요?'),
    ('땅 위에 서 있는가, 스티커처럼 떠 보이는가', '발밑의 어두운 자국과 왼쪽 아래로 눕는 그림자를 보세요'),
    ('작게 봐도 수달인지 바로 알아보는가', '보조 이미지 위쪽 줄(줌 10, 가장 멀리서 본 모습)'),
    ('왼쪽을 볼 때 어색하지 않은가', '각 칸 가운데 수달. 얼굴·빛 방향이 자연스러운가요?'),
    ("누운 모습이 '자는 것'으로 보이는가", '각 칸 오른쪽 수달'),
)


def _font(size: int):
    try:
        return ImageFont.truetype(FONT_KO, size)
    except OSError:
        return ImageFont.load_default()


class MultiBank:
    """Several SpriteBanks behind one SpriteBank interface (studio bake + cutout bank)."""

    def __init__(self, *banks) -> None:
        self.meta: dict = {}
        self._owner: dict = {}
        for b in banks:
            for k, v in b.meta.items():
                self.meta[k] = v
                self._owner[k] = b

    def colour(self, sid):
        return self._owner[sid].colour(sid)

    def outlined(self, sid, width_px):
        return self._owner[sid].outlined(sid, width_px)

    def fx(self, sid):
        return self._owner[sid].fx(sid)

    def shadow(self, sid):
        return self._owner[sid].shadow(sid)


#: One panel = the same little base corner for every candidate (game tiles, y south).
PANEL = {'u0': -4.0, 'v1': 3.7, 'w': 8.0, 'h': 5.2}
WALLS = [(x, -2) for x in range(-3, 4)]
SANDBAGS = [(-3, -1), (-3, 0), (-3, 1)]
BATTERY = (3, -1)
OTTER_SPOTS = {'idle0_r': (-1.65, 0.55), 'idle0_l': (-0.1, 0.55), 'sleep0_r': (1.75, 0.75)}


def panel_scene(bank, prefix: str, window: dict | None = None, seed: int = 4):
    """Lay out one candidate panel (same ground, kits and otter spots for every candidate). Returns
    (scene, has_sleep)."""
    from mockup import place_kits
    from studio.compose import Scene, dirt_ground

    win = window or PANEL
    sc = Scene(bank, float(config.ANGLES[0]), win['u0'], win['v1'], win['w'], win['h'])
    sc.ground = dirt_ground(sc.h, sc.w, sc.ppt, seed=seed)
    place_kits(sc, {'wall': WALLS, 'sandbag': SANDBAGS})
    sc.add('building/battery/r0_f100', BATTERY[0], BATTERY[1], sort_y=BATTERY[1] + 1)
    has_sleep = f'{prefix}/sleep0_r' in bank.meta
    for pose, (x, y) in OTTER_SPOTS.items():
        sid = f'{prefix}/{pose}'
        if sid in bank.meta:
            sc.add(sid, x, y, layer=1)
    return sc, has_sleep


def render_panel(bank, prefix: str, zoom: float, window: dict | None = None) -> tuple[Image.Image, bool, object]:
    from studio.compose import finish
    sc, has_sleep = panel_scene(bank, prefix, window)
    sc.splat_shadows()
    canvas = sc.shade_ground()
    sc.draw_items(canvas, outline_px=config.UNIT_OUTLINE_CSS_PX * sc.ppt / zoom)
    img = finish(canvas, sc.fx, sc.ppt)
    im = Image.fromarray(_u8(img), 'RGB')
    scale = zoom * DPR / sc.ppt
    if abs(scale - 1.0) > 1e-6:
        im = im.resize((int(round(im.width * scale)), int(round(im.height * scale))), Image.LANCZOS)
    return im, has_sleep, sc


def _no_sleep_mark(im: Image.Image, sc, zoom: float, window: dict) -> None:
    d = ImageDraw.Draw(im, 'RGBA')
    px = zoom * DPR
    x, y = OTTER_SPOTS['sleep0_r']
    cx = (x - window['u0']) * px
    cy = (window['v1'] + y) * px
    w, h = 1.5 * px, 0.75 * px
    box = (cx - w / 2, cy - h * 0.85, cx + w / 2, cy + h * 0.15)
    for i in range(int(box[0]), int(box[2]), 8):
        d.line((i, box[1], min(i + 4, box[2]), box[1]), fill=(255, 245, 225, 200), width=2)
        d.line((i, box[3], min(i + 4, box[2]), box[3]), fill=(255, 245, 225, 200), width=2)
    for j in range(int(box[1]), int(box[3]), 8):
        d.line((box[0], j, box[0], min(j + 4, box[3])), fill=(255, 245, 225, 200), width=2)
        d.line((box[2], j, box[2], min(j + 4, box[3])), fill=(255, 245, 225, 200), width=2)
    f = _font(max(int(px * 0.2), 11))
    t = '누운 그림 없음'
    tw = d.textlength(t, font=f)
    d.text((cx - tw / 2, (box[1] + box[3]) / 2 - f.size * 0.6), t, font=f, fill=(255, 245, 225, 235))


def _label(im: Image.Image, title: str, sub: str, size: int) -> None:
    d = ImageDraw.Draw(im, 'RGBA')
    f, fs = _font(size), _font(int(size * 0.72))
    w = max(d.textlength(title, font=f), d.textlength(sub, font=fs)) + size
    d.rounded_rectangle((6, 6, 6 + w, 6 + size * 2.35), int(size * 0.4), fill=(18, 14, 12, 200))
    d.text((6 + size * 0.5, 6 + size * 0.3), title, font=f, fill=(255, 240, 220, 255))
    d.text((6 + size * 0.5, 6 + size * 1.42), sub, font=fs, fill=(225, 212, 196, 255))


def _draw_checks(d: ImageDraw.ImageDraw, x: int, y: int, width: int, size: int) -> int:
    f, fs, fb = _font(size), _font(int(size * 0.8)), _font(int(size * 1.05))
    d.text((x, y), '눈으로 확인할 5가지 (칸에 직접 표시해 보세요: ○ 좋음 / △ 애매 / × 나쁨)', font=fb,
           fill=(255, 236, 210))
    y += int(size * 1.9)
    col_w = int(size * 2.6)
    q_w = width - 4 * col_w
    for i, c in enumerate('①②③④'):
        d.text((x + q_w + i * col_w + col_w * 0.32, y), c, font=fb, fill=(255, 236, 210))
    y += int(size * 1.7)
    for n, (q, hint) in enumerate(CHECKS, 1):
        row_h = int(size * 2.9)
        d.rectangle((x, y - 4, x + width, y + row_h - 8), fill=(255, 255, 255, 14 if n % 2 else 6))
        d.text((x + 8, y), f'{n}. {q}', font=f, fill=(250, 240, 228))
        d.text((x + 8 + size * 1.2, y + size * 1.3), hint, font=fs, fill=(200, 190, 178))
        for i in range(4):
            bx = x + q_w + i * col_w + col_w * 0.22
            d.rectangle((bx, y + size * 0.2, bx + size * 1.6, y + size * 1.8), outline=(220, 205, 185), width=2)
        y += row_h
    return y


def review(build60: str = os.path.join(BUILD, '60'), cutout_dir: str = OUT, out_dir: str = REVIEW_DIR,
           report: dict | None = None) -> list[str]:
    from studio.compose import SpriteBank
    bank = MultiBank(SpriteBank(build60), SpriteBank(cutout_dir))
    if report is None:
        with open(os.path.join(cutout_dir, 'report.json')) as f:
            report = json.load(f)
    chosen = report['sunStrength']['chosen']
    os.makedirs(out_dir, exist_ok=True)
    paths = []
    bg = (34, 30, 28)

    # --- main: zoom 32 (mobile default), 2 x 2 ------------------------------------------------------------
    zoom = 32
    panels = []
    for key, prefix, title, sub in CANDIDATES:
        im, has_sleep, sc = render_panel(bank, prefix, zoom)
        if not has_sleep:
            _no_sleep_mark(im, sc, zoom, PANEL)
        if key == 'neutralSun':
            sub = f'{sub} (세기 {int(chosen * 100)}%)'
        _label(im, title, sub, 17)
        panels.append(im)
    pw, ph = panels[0].size
    gap, margin = 10, 18
    head_h = 112
    table_h = 330
    W = margin * 2 + pw * 2 + gap
    H = head_h + ph * 2 + gap + table_h + margin
    sheet = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(sheet, 'RGBA')
    d.text((margin, 14), '수달 그림 방식 비교 — 낮, 줌 32 (휴대폰 기본 확대)', font=_font(26), fill=(255, 240, 220))
    d.text((margin, 52), '같은 땅·벽·토낭·축전기 위에 네 가지 방식을 놓았습니다. 각 칸: 오른쪽 보고 서기 · 왼쪽 보고 서기 · 누워 자기.',
           font=_font(15), fill=(225, 212, 196))
    d.text((margin, 76), '용어: 중립광 = 방향 없이 위에서 고르게 비춘 조명 · 평면색 = 명암 없이 색만 칠한 그림 · '
           '컷아웃 = 배경(분홍)을 오려낸 그림 · 해는 오른쪽 위에 있습니다.', font=_font(13), fill=(190, 180, 168))
    for i, im in enumerate(panels):
        sheet.paste(im, (margin + (i % 2) * (pw + gap), head_h + (i // 2) * (ph + gap)))
    y_end = _draw_checks(d, margin, head_h + ph * 2 + gap + 20, W - margin * 2, 15)
    sheet = sheet.crop((0, 0, W, min(H, y_end + margin)))
    p = os.path.join(out_dir, 'compare_main_zoom32.webp')
    sheet.save(p, 'WEBP', quality=88, method=6)
    paths.append(p)

    # --- aux: zoom 10 (whole panel, 4 in a row) + zoom 64 (otters only, 2 x 2) ---------------------------
    far = {'u0': -8.0, 'v1': 5.0, 'w': 16.0, 'h': 9.0}
    near = {'u0': -2.75, 'v1': 1.15, 'w': 5.7, 'h': 2.4}
    row10 = [render_panel(bank, prefix, 10, far)[0] for _, prefix, _, _ in CANDIDATES]
    row64 = []
    for key, prefix, title, sub in CANDIDATES:
        im, has_sleep, sc = render_panel(bank, prefix, 64, near)
        if not has_sleep:
            _no_sleep_mark(im, sc, 64, near)
        row64.append(im)
    w10, h10 = row10[0].size
    w64, h64 = row64[0].size
    W = max(margin * 2 + w10 * 4 + gap * 3, margin * 2 + w64 * 2 + gap)
    head_h = 70
    H = head_h + 34 + h10 + 30 + 34 + h64 * 2 + gap + margin
    sheet = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(sheet, 'RGBA')
    d.text((margin, 14), '보조 — 같은 장면을 멀리(줌 10)·가까이(줌 64)', font=_font(24), fill=(255, 240, 220))
    d.text((margin, 46), '줌 10: 작게 봐도 수달인지 · 줌 64: 가장 크게 확대했을 때 그림 품질', font=_font(14),
           fill=(225, 212, 196))
    y = head_h
    d.text((margin, y), '줌 10 (가장 멀리)', font=_font(17), fill=(255, 236, 210))
    y += 30
    for i, im in enumerate(row10):
        x = margin + i * (w10 + gap)
        sheet.paste(im, (x, y))
        d.rounded_rectangle((x + 4, y + 4, x + 34, y + 30), 6, fill=(18, 14, 12, 200))
        d.text((x + 10, y + 5), '①②③④'[i], font=_font(18), fill=(255, 240, 220))
    y += h10 + 30
    d.text((margin, y), '줌 64 (가장 가까이)', font=_font(17), fill=(255, 236, 210))
    y += 30
    for i, im in enumerate(row64):
        _label(im, CANDIDATES[i][2], '', 18)
        sheet.paste(im, (margin + (i % 2) * (w64 + gap), y + (i // 2) * (h64 + gap)))
    p = os.path.join(out_dir, 'compare_aux_zoom10_64.webp')
    sheet.save(p, 'WEBP', quality=86, method=6)
    paths.append(p)

    # --- candidate 3 strength trials (why this strength) ----------------------------------------------------
    trials = sorted(report['sunStrength']['trials'], key=float)
    ims = []
    for st in trials:
        tag = f'{int(round(float(st) * 100)):02d}'
        im, _, _ = render_panel(bank, f'unit/otterA_neutralSun{tag}', 64, near)
        c = report['sunStrength']['trials'][st]
        mark = '  ← 선택' if abs(float(st) - chosen) < 1e-9 else ''
        _label(im, f'③ 햇빛 세기 {int(float(st) * 100)}%{mark}', f'해 쪽/반대쪽 밝기 비 = {c:.2f}', 18)
        ims.append(im)
    W = margin * 2 + w64
    H = 96 + (h64 + gap) * len(ims) + margin
    sheet = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(sheet, 'RGBA')
    tgt = report['sunStrength']['target']
    d.text((margin, 14), '③ 햇빛 세기 고르기', font=_font(22), fill=(255, 240, 220))
    d.text((margin, 46), f'기준: 지금 3D 수달의 해 쪽/반대쪽 밝기 비 = {tgt:.2f} (환경과 같은 해). '
           '이 값을 넘지 않으면서 가장 가까운 세기를 골랐습니다.', font=_font(13), fill=(225, 212, 196))
    for i, im in enumerate(ims):
        sheet.paste(im, (margin, 80 + i * (h64 + gap)))
    p = os.path.join(out_dir, 'sun_strength_trials.webp')
    sheet.save(p, 'WEBP', quality=84, method=6)
    paths.append(p)
    return paths


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--review', action='store_true', help='also write the comparison WebPs')
    a = ap.parse_args(argv)
    report = build()
    print(json.dumps({k: report[k] for k in ('rim', 'baseline', 'contactEllipse', 'masterPxPerSheetPx',
                                             'sunStrength')}, indent=1, default=float))
    if a.review:
        for p in review(report=json.loads(json.dumps(report, default=float))):
            print('wrote', p, os.path.getsize(p) // 1024, 'KiB')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
