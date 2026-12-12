"""
길 B 2차 실험 (실험 단계) — part label map for colour variants (character_b2.py). Pure numpy + scipy, no bpy.

Tripo's "part generation" export (otter_tripo_h35_apose_parts.glb) is the A-pose model's surface cut into 18 untextured
pieces (helmet dome / brim / goggles / straps, face mask, ears, scarf, shell, arms, vest half, body). The textured
model keeps its own UV + textures; each of its faces only gets the label of the NEAREST part surface point. A colour
variant then recolours the texture inside one label (scarf = which colonist, helmet = which faction). Nothing of the
texture or UVs is changed.
"""

from __future__ import annotations

import numpy as np
from scipy import sparse
from scipy.spatial import cKDTree


def label_points(points: np.ndarray, part_points: np.ndarray, part_labels: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Label of the nearest part point for each query point -> (labels (N,), distances (N,)). Ties: KD-tree order."""
    tree = cKDTree(np.asarray(part_points, dtype=np.float64))
    d, i = tree.query(np.asarray(points, dtype=np.float64), k=1)
    return np.asarray(part_labels)[i].astype(np.int32), d


def face_adjacency(faces: list[list[int]] | np.ndarray) -> np.ndarray:
    """(E, 2) pairs of faces sharing an edge (each pair once, sorted)."""
    edge_faces: dict[tuple[int, int], list[int]] = {}
    for fi, f in enumerate(faces):
        n = len(f)
        for k in range(n):
            a, b = int(f[k]), int(f[(k + 1) % n])
            edge_faces.setdefault((a, b) if a < b else (b, a), []).append(fi)
    pairs = set()
    for fs in edge_faces.values():
        for i in range(len(fs)):
            for j in range(i + 1, len(fs)):
                pairs.add((min(fs[i], fs[j]), max(fs[i], fs[j])))
    return np.array(sorted(pairs), dtype=np.int64).reshape(-1, 2)


def smooth_labels(labels: np.ndarray, adjacency: np.ndarray, iterations: int, n_labels: int | None = None) -> np.ndarray:
    """
    Majority filter over edge-adjacent faces: a face takes the label most of its neighbours carry (its own label counts
    as half a vote, so a face only flips when its neighbours clearly agree on another label). Removes isolated
    mislabelled faces along part borders. Input not modified; ties keep the lower label index.
    """
    lab = np.asarray(labels, dtype=np.int32).copy()
    n = len(lab)
    L = int(n_labels if n_labels is not None else lab.max() + 1)
    adj = np.asarray(adjacency, dtype=np.int64).reshape(-1, 2)
    A = sparse.coo_matrix((np.ones(2 * len(adj)), (np.r_[adj[:, 0], adj[:, 1]], np.r_[adj[:, 1], adj[:, 0]])),
                          shape=(n, n)).tocsr()
    for _ in range(iterations):
        onehot = sparse.coo_matrix((np.ones(n), (np.arange(n), lab)), shape=(n, L)).tocsr()
        votes = (A @ onehot).toarray() + 0.5 * onehot.toarray()
        new = np.argmax(votes, axis=1).astype(np.int32)
        if np.array_equal(new, lab):
            break
        lab = new
    return lab


def colorize(rgb: np.ndarray, target, ref_lum: float) -> np.ndarray:
    """Luminance-keeping recolour: target x (luminance(rgb) / ref_lum), clamped to 0..1. ref_lum = the region's mean
    texture luminance, so the region's average becomes `target` and its painted shading / folds are kept. The same
    formula runs in the Cycles material (character_b2.recolour_material); this copy is for the tests."""
    rgb = np.asarray(rgb, dtype=np.float64)
    lum = rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722
    return np.clip(np.asarray(target, dtype=np.float64) * (lum / max(ref_lum, 1e-6))[..., None], 0.0, 1.0)
