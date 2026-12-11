"""Small non-connected props. Day 1: a dark faceted rock cluster (combat reference) as bedrock-edge dressing."""

from __future__ import annotations

import math

import bmesh
from mathutils import Matrix, Vector

from ..blender_studio import Studio
from ..geo import Builder, rot_z, tr


def _hash01(*vals: float) -> float:
    h = 2166136261
    for v in vals:
        h ^= int(round(v * 1009)) & 0xFFFFFFFF
        h = (h * 16777619) & 0xFFFFFFFF
    h ^= h >> 15
    h = (h * 2246822519) & 0xFFFFFFFF
    h ^= h >> 13
    return (h & 0xFFFF) / 65536.0


def _boulder(st: Studio, seed: int):
    def build(bm):
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
        for v in bm.verts:
            j = _hash01(seed, v.co.x, v.co.y, v.co.z)
            v.co *= 0.78 + 0.38 * j
            if v.co.z < -0.2:
                v.co.z = -0.2 - (v.co.z + 0.2) * 0.25
    return st.new_mesh(build, smooth=False)


def build_rocks(st: Studio, variant: int) -> dict:
    b = Builder(st, Matrix.Identity(4), prefix='rock')
    mats = [st.pmat('rock'), st.pmat('rockDark'), st.pmat('rockLight', 0.92)]
    n = 4 + variant
    for i in range(n):
        a = 2 * math.pi * (i / n + _hash01(variant, i) * 0.3)
        r = 0.08 + 0.26 * _hash01(variant, i, 2)
        size = 0.13 + 0.17 * _hash01(variant, i, 3) * (1.2 if i == 0 else 1.0)
        c = Vector((math.cos(a) * r, math.sin(a) * r, size * 0.45))
        if i == 0:
            c = Vector((0.0, 0.02, 0.2))
            size = 0.26
        mesh = _boulder(st, variant * 31 + i)
        sx = size * (0.9 + 0.3 * _hash01(variant, i, 5))
        sz = size * (0.75 + 0.35 * _hash01(variant, i, 6))
        M = tr(*c) @ rot_z(_hash01(variant, i, 7) * 360) @ Matrix.Diagonal((sx, size, sz, 1.0))
        b._obj(mesh, M, mats[i % len(mats)])
    return {'variant': variant}
