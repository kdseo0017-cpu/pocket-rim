"""Loads an ingest.py product (assets_in/<name>.blend) into the studio with the one studio material (vertex colour)."""

from __future__ import annotations

import os

import bpy
from mathutils import Matrix

from ..blender_studio import Studio


def build(st: Studio, blend_path: str, matrix: Matrix | None = None) -> dict:
    with bpy.data.libraries.load(blend_path, link=False) as (src, dst):
        dst.objects = list(src.objects)
    mat = st.material('ingested', (1.0, 1.0, 1.0), vertex_colour=True)
    for obj in dst.objects:
        if obj is None:
            continue
        st.collection.objects.link(obj)
        if matrix is not None:
            obj.matrix_world = matrix
        obj.data.materials.clear()
        obj.data.materials.append(mat)
        st.track(obj.data)
    return {'source': os.path.basename(blend_path)}
