"""
"Figure" develop (develop ⓑ) — Path B EXPERIMENT (길 B (실험 단계)): render passes of a TEXTURED 3D unit -> a glossy
vinyl-figure sprite. Pure numpy + scipy (no bpy), like develop.py, whose helpers it reuses.

What it adds on top of the studio's toon light (develop.toon_light, kept: two soft cel steps, cool shadow / warm light):
  - several lights: every light is photographed alone, so each arrives as its own DiffDir / GlossDir term; the toon
    band is taken per light and coloured (config.LIGHT_SCENES). One sun with ambient = shadowMul and colour =
    litMul - shadowMul is exactly develop.toon_light.
  - gloss highlights: Cycles glossy-direct of a white GGX lobe (roughness from the PBR map) -> a toon threshold ->
    masked by the map's RELATIVE roughness, so only the model's smooth parts shine.
  - eye sparkle: highlights on the smoothest dark texels (eyes, nose) dilated to a fixed size in tiles, plus a catch
    light (a figure photo's front light mirrored in those texels) where their normal faces it.
  - rim: camera-facing Fresnel edge light in the scene's rim colour.
  - faint crease lines (a figure has no ink lines). Units get the display-time outline as before.

The PBR roughness / metal texture reaches develop through the studio's 'mask' AOV (character_b.py's material writes
the rm texel RGB there: G = roughness, B = metal; develop.develop_colour never reads 'mask' for units).
"""

from __future__ import annotations

import math

import numpy as np
from scipy import ndimage

from . import config
from .develop import _straight, box_down, crease_lines, smoothstep
from .palette import rgb


def sun_norm(energy: float) -> float:
    """DiffDir / GlossDir of a Cycles sun of strength `energy` -> 1 on a white surface facing it (see config.SUN_NORM)."""
    return math.pi / energy


def point_norm(power: float, ref_tiles: float) -> float:
    """
    DiffDir of a Cycles point light of `power` W -> 1 on a white surface facing it at `ref_tiles`: Cycles gives a point
    light the radiant intensity P / (4 pi) and the diffuse BSDF divides by pi, so DiffDir = P cos / (4 pi^2 d^2).
    """
    return 4.0 * math.pi ** 2 * ref_tiles ** 2 / power


def view_vector(cam_elevation_deg: float) -> np.ndarray:
    """Unit vector from the scene toward the studio's ortho camera (it looks north, down by the elevation)."""
    e = math.radians(cam_elevation_deg)
    return np.array([0.0, -math.cos(e), math.sin(e)], dtype=np.float32)


def toon_band(term: np.ndarray, fig: dict) -> np.ndarray:
    """develop.toon_light's two soft steps as a 0..1 level (0 = shadow, midLevel = first step, 1 = lit)."""
    s = fig['bandSoft']
    b1 = smoothstep(fig['band1'] - s, fig['band1'] + s, term)
    b2 = smoothstep(fig['band2'] - s, fig['band2'] + s, term)
    return b1 * fig['midLevel'] + b2 * (1.0 - fig['midLevel'])


def figure_light(terms: list[tuple[np.ndarray, tuple[float, float, float]]], ambient, ao: np.ndarray,
                 fig: dict) -> np.ndarray:
    """(ambient + sum colour_i * toon_band(term_i)) * AO factor -> RGB light multiplier (H, W, 3)."""
    mul = np.broadcast_to(np.asarray(ambient, dtype=np.float32), ao.shape + (3,)).copy()
    for term, colour in terms:
        mul += np.asarray(colour, dtype=np.float32) * toon_band(term, fig)[..., None]
    ao_f = 1.0 - fig['aoStrength'] * (1.0 - np.clip(ao, 0.0, 1.0))
    return mul * ao_f[..., None]


def gloss_mask(rel_rough: np.ndarray, fig: dict) -> np.ndarray:
    """1 on smooth texels (rel <= specMaskLo), 0 on rough ones (rel >= specMaskHi)."""
    return 1.0 - smoothstep(fig['specMaskLo'], fig['specMaskHi'], rel_rough)


def eye_texels(rel_rough: np.ndarray, albedo: np.ndarray, fig: dict) -> np.ndarray:
    """The smoothest DARK texels: eyes and nose (rel <= sparkleRel, albedo luminance <= catchMaxLum). The grey goggle
    lenses are as smooth but bright, so they keep their plain gloss."""
    lum = albedo[..., 0] * 0.2126 + albedo[..., 1] * 0.7152 + albedo[..., 2] * 0.0722
    return (rel_rough <= fig['sparkleRel']) & (lum <= fig['catchMaxLum'])


def highlight(gloss: np.ndarray, rel_rough: np.ndarray, valid: np.ndarray, fig: dict, dev_ppt: float,
              eyes: np.ndarray | None = None) -> np.ndarray:
    """Toon highlight (0..1) from a normalised gloss term, masked by roughness; highlights on `eyes` texels (default:
    every texel with rel <= sparkleRel) are dilated to sparkleTiles (the eye sparkle), clipped to those texels."""
    hl = smoothstep(fig['specLo'], fig['specHi'], gloss) * gloss_mask(rel_rough, fig)
    hl = hl * valid
    r = fig['sparkleTiles'] * dev_ppt
    if r >= 0.5 and fig['sparkleGain'] > 0:
        sel = (rel_rough <= fig['sparkleRel']) if eyes is None else eyes
        sp = np.where(sel, hl, 0.0)
        if sp.max() > 0:
            k = int(math.ceil(r))
            yy, xx = np.mgrid[-k:k + 1, -k:k + 1]
            disk = (xx * xx + yy * yy) <= r * r
            grown = ndimage.grey_dilation(sp, footprint=disk) * fig['sparkleGain']
            hl = np.maximum(hl, np.minimum(grown, 1.0) * sel * valid)  # the sparkle stays on the eye
    return hl


def catch_dir(cam_elevation_deg: float, fig: dict) -> np.ndarray:
    """Direction of the virtual catch light: the camera direction turned up and to the right (degrees in fig)."""
    e = math.radians(cam_elevation_deg + fig['catchUpDeg'])
    a = math.radians(fig['catchRightDeg'])
    v = np.array([math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)], dtype=np.float32)
    return v / np.linalg.norm(v)


def catch_light(nrm: np.ndarray, rel_rough: np.ndarray, albedo: np.ndarray, valid: np.ndarray,
                cam_elevation_deg: float, fig: dict) -> np.ndarray:
    """
    Eye / nose catch light (0..1): a figure photo's front light mirrored in the smoothest DARK parts — texels with
    rel <= sparkleRel (the roughness map's eyes, nose, goggle lenses) and albedo luminance <= catchMaxLum (eyes and
    nose; the grey lenses keep only their real sun gloss) — where the normal faces catch_dir.
    """
    d = catch_dir(cam_elevation_deg, fig)
    facing = np.sum(nrm * d, axis=-1)
    return smoothstep(fig['catchLo'], fig['catchHi'], facing) * eye_texels(rel_rough, albedo, fig) * valid


def fill_dir(cam_elevation_deg: float, up_deg: float, right_deg: float) -> np.ndarray:
    """Direction of a scene's readability fill: the camera direction turned up / to the right (degrees)."""
    e = math.radians(cam_elevation_deg + up_deg)
    a = math.radians(right_deg)
    v = np.array([math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)], dtype=np.float32)
    return v / np.linalg.norm(v)


def fill_term(nrm: np.ndarray, cam_elevation_deg: float, fill: dict) -> np.ndarray:
    """
    Readability fill (0..1) — 길 B 2차: a soft light from the camera side that only units get (the ground keeps the
    scene's own light). Night scenes put the lamp or the back lights where a 3/4-turned face looks away from them; the
    fill keeps eyes / nose / mouth readable at game size, as a figure photographer's front fill would.
    smoothstep(lo, hi) of n . fill_dir; no shadow (a broad bounce light).
    """
    d = fill_dir(cam_elevation_deg, fill['upDeg'], fill['rightDeg'])
    return smoothstep(fill['lo'], fill['hi'], np.sum(nrm * d, axis=-1))


def rim_term(nrm: np.ndarray, view: np.ndarray, fig: dict) -> np.ndarray:
    facing = np.clip(np.sum(nrm * view, axis=-1), 0.0, 1.0)
    return smoothstep(fig['rimLo'], fig['rimHi'], 1.0 - facing) * smoothstep(-0.35, 0.0, nrm[..., 2])


def develop_figure(passes: dict[str, np.ndarray], lights: list[dict], *, ambient, rim_colour, rough_median: float,
                   catch_colour=(1.0, 1.0, 1.0), cam_elevation_deg: float = config.UNIT_PORTRAIT_ELEVATION_DEG,
                   fig: dict | None = None, downsample: bool = True, fill: dict | None = None) -> dict[str, np.ndarray]:
    """
    passes (develop res, premultiplied by coverage): Alpha, DiffCol, AO, Normal, Depth, mask (= rm texel RGB).
    lights: [{'diff': DiffDir pass, 'gloss': GlossDir pass, 'norm': term normaliser, 'colour': RGB, 'spec': RGB}],
    each photographed alone. Returns master-res {'rgba': straight float (H, W, 4), 'debug': {...}} (inputs untouched).
    fill: the scene's readability fill ({'colour', 'upDeg', 'rightDeg', 'lo', 'hi'}, see fill_term) or None (noon:
    none — the code path is skipped, so scenes without a fill develop exactly as before).
    """
    f = fig or config.FIGURE_DEVELOP
    k = config.DEV_SCALE
    a = np.clip(passes['Alpha'][..., 0], 0.0, 1.0)
    valid = (a > 1e-4).astype(np.float32)
    alb = np.clip(_straight(passes['DiffCol'][..., :3], a), 0.0, 1.0)
    ao = np.clip(_straight(passes['AO'][..., 0], a), 0.0, 1.0)
    nrm = _straight(passes['Normal'][..., :3], a)
    nrm = nrm / np.maximum(np.linalg.norm(nrm, axis=-1, keepdims=True), 1e-6)
    rough = np.clip(_straight(passes['mask'][..., 1], a), 0.0, 1.0)
    rel = rough / max(rough_median, 1e-4)
    depth = passes['Depth'][..., 0]
    union = a > 0.5
    dev_ppt = float(k * config.PPT)

    eyes = eye_texels(rel, alb, f)
    terms = []
    spec = np.zeros(a.shape + (3,), dtype=np.float32)
    hl_max = np.zeros(a.shape, dtype=np.float32)
    for L in lights:
        term = np.clip(_straight(L['diff'][..., 0], a) * L['norm'], 0.0, 1.5)
        terms.append((term, L['colour']))
        gl = np.clip(_straight(L['gloss'][..., 0], a) * L['norm'], 0.0, 8.0)
        hl = highlight(gl, rel, valid, f, dev_ppt, eyes)
        spec += np.asarray(L['spec'], dtype=np.float32) * (hl * f['specStrength'])[..., None]
        hl_max = np.maximum(hl_max, hl)
    catch = catch_light(nrm, rel, alb, valid, cam_elevation_deg, f)
    r = f['sparkleTiles'] * dev_ppt
    if r >= 0.5 and catch.max() > 0:
        kk_ = int(math.ceil(r))
        yy, xx = np.mgrid[-kk_:kk_ + 1, -kk_:kk_ + 1]
        catch = ndimage.grey_dilation(catch, footprint=(xx * xx + yy * yy) <= r * r) * eyes * valid
    spec += np.asarray(catch_colour, dtype=np.float32) * (catch * f['catchStrength'])[..., None]
    hl_max = np.maximum(hl_max, catch)
    light = figure_light(terms, ambient, ao, f)
    if fill is not None:
        ao_f = 1.0 - f['aoStrength'] * (1.0 - np.clip(ao, 0.0, 1.0))
        light = light + np.asarray(fill['colour'], dtype=np.float32) * (
            fill_term(nrm, cam_elevation_deg, fill) * valid * ao_f)[..., None]
    rim = rim_term(nrm, view_vector(cam_elevation_deg), f) * valid
    col = alb * light + spec + np.asarray(rim_colour, dtype=np.float32) * (rim * f['rimStrength'])[..., None]

    lines = crease_lines(nrm, depth, union, f)
    lw = np.asarray(rgb('lineWarm'), dtype=np.float32)
    kk = (lines * f['lineDarken'])[..., None]
    col = col * (1.0 - kk) + lw * kk * 0.45

    prem = np.concatenate([col * a[..., None], a[..., None]], axis=-1)
    if not downsample:  # develop resolution (2 x master): close-up review panels only
        k = 1
    prem_m = box_down(prem, k)
    am = np.clip(prem_m[..., 3], 0.0, 1.0)
    rgba = np.concatenate([np.clip(_straight(prem_m[..., :3], am), 0.0, 1.0), am[..., None]], axis=-1)
    debug = {
        'highlight': box_down(hl_max * a, k),
        'rim': box_down(rim * a, k),
        'relRough': box_down(np.clip(rel, 0, 2) * a, k),
    }
    return {'rgba': rgba, 'debug': debug}


def ground_light(ground_rgb: np.ndarray, contact: np.ndarray, terms: list[tuple[np.ndarray, tuple]],
                 ambient, contact_darken: float) -> np.ndarray:
    """Scene light on the ground: groundAmbient * (1 - contact_darken * contact) + sum ground_i * E_i."""
    amb = np.asarray(ambient, dtype=np.float32) * (1.0 - contact_darken * np.clip(contact, 0.0, 1.0))[..., None]
    mul = amb.copy()
    for e, colour in terms:
        mul += np.asarray(colour, dtype=np.float32) * np.clip(e, 0.0, 4.0)[..., None]
    return ground_rgb * mul
