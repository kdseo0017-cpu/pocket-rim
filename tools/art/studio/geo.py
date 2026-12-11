"""
Procedural modelling kit (bpy / bmesh / mathutils). Every studio asset is built from these few primitives placed
under a local matrix, so silhouettes stay chunky and consistent ("2-head cute SF" — soft rounded forms, bevelled
plates). Shared unit meshes are cached by the studio; per-object scale / rotation lives in the object matrix.
"""

from __future__ import annotations

import math
from typing import Sequence

import bmesh
import bpy
from mathutils import Matrix, Vector

from .blender_studio import Studio

Vec3 = Sequence[float]


def rot_x(deg: float) -> Matrix:
    return Matrix.Rotation(math.radians(deg), 4, 'X')


def rot_y(deg: float) -> Matrix:
    return Matrix.Rotation(math.radians(deg), 4, 'Y')


def rot_z(deg: float) -> Matrix:
    return Matrix.Rotation(math.radians(deg), 4, 'Z')


def tr(x: float, y: float, z: float) -> Matrix:
    return Matrix.Translation((x, y, z))


def scl(x: float, y: float, z: float) -> Matrix:
    return Matrix.Diagonal((x, y, z, 1.0))


def align_z(direction: Vec3) -> Matrix:
    """Rotation taking local +Z onto `direction`."""
    d = Vector(direction)
    if d.length < 1e-9:
        return Matrix.Identity(4)
    return d.normalized().to_track_quat('Z', 'Y').to_matrix().to_4x4()


def _uv_sphere(bm, seg: int, rings: int) -> None:
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)


def _cube(bm) -> None:
    bmesh.ops.create_cube(bm, size=2.0)


def _cyl(bm, seg: int, r2: float) -> None:
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=1.0, radius2=r2, depth=2.0)


def _rbox(bm, sx: float, sy: float, sz: float, bevel: float, segs: int) -> None:
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    if bevel > 0:
        bmesh.ops.bevel(
            bm, geom=list(bm.edges), offset=bevel, offset_type='OFFSET', segments=segs, profile=0.5, affect='EDGES'
        )


def _torus(bm, R: float, r: float, seg: int, ring: int) -> None:
    rows = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        row = []
        for j in range(ring):
            b = 2 * math.pi * j / ring
            x = (R + r * math.cos(b)) * math.cos(a)
            y = (R + r * math.cos(b)) * math.sin(a)
            z = r * math.sin(b)
            row.append(bm.verts.new((x, y, z)))
        rows.append(row)
    for i in range(seg):
        for j in range(ring):
            a = rows[i][j]
            b = rows[(i + 1) % seg][j]
            c = rows[(i + 1) % seg][(j + 1) % ring]
            d = rows[i][(j + 1) % ring]
            bm.faces.new((a, b, c, d))


class Builder:
    """Places primitives under a local matrix `M`. `stub=True` marks neighbour-context geometry (AOV own = 0)."""

    def __init__(self, studio: Studio, M: Matrix | None = None, stub: bool = False, prefix: str = 'p') -> None:
        self.st = studio
        self.M = M.copy() if M is not None else Matrix.Identity(4)
        self.stub = stub
        self.prefix = prefix
        self.count = 0

    def child(self, local: Matrix, stub: bool | None = None) -> 'Builder':
        b = Builder(self.st, self.M @ local, self.stub if stub is None else stub, self.prefix)
        return b

    def _mat(self, mat):
        return self.st.stub_material(mat) if self.stub and mat is not None else mat

    def _obj(self, data, local: Matrix, mat) -> bpy.types.Object:
        self.count += 1
        obj = self.st.add_object(f'{self.prefix}{self.count}', data, self.M @ local, self._mat(mat))
        if self.stub:
            obj['stub'] = True
        return obj

    # --- primitives -----------------------------------------------------------------------------------------
    def ellipsoid(self, c: Vec3, radii: Vec3, mat, rot: Matrix | None = None, seg: int = 28, rings: int = 16):
        mesh = self.st.cached_mesh(('sphere', seg, rings), lambda bm: _uv_sphere(bm, seg, rings))
        if not mesh.polygons[0].use_smooth:
            mesh.shade_smooth()
        local = tr(*c) @ (rot if rot is not None else Matrix.Identity(4)) @ scl(*radii)
        return self._obj(mesh, local, mat)

    def limb(self, p0: Vec3, p1: Vec3, r: float, mat, r_end: float | None = None):
        """Rounded capsule-ish limb between two points (ellipsoid along the segment)."""
        a = Vector(p0)
        b = Vector(p1)
        mid = (a + b) / 2
        half = (b - a).length / 2
        rr = r if r_end is None else (r + r_end) / 2
        return self.ellipsoid(mid, (rr, rr, half + rr * 0.6), mat, rot=align_z(b - a))

    def box(self, c: Vec3, size: Vec3, mat, rot: Matrix | None = None, bevel: float = 0.0, segs: int = 2):
        sx, sy, sz = (round(s, 4) for s in size)
        bv = round(min(bevel, sx * 0.49, sy * 0.49, sz * 0.49), 4)
        if bv > 0:
            mesh = self.st.cached_mesh(('rbox', sx, sy, sz, bv, segs), lambda bm: _rbox(bm, sx, sy, sz, bv, segs))
            local = tr(*c) @ (rot if rot is not None else Matrix.Identity(4))
        else:
            mesh = self.st.cached_mesh(('cube',), _cube)
            local = tr(*c) @ (rot if rot is not None else Matrix.Identity(4)) @ scl(sx / 2, sy / 2, sz / 2)
        return self._obj(mesh, local, mat)

    def cylinder(self, c: Vec3, radius: float, depth: float, mat, rot: Matrix | None = None, seg: int = 24,
                 r2: float = 1.0, smooth: bool = True):
        key = ('cyl', seg, round(r2, 3), smooth)

        def build(bm):
            _cyl(bm, seg, r2)

        mesh = self.st.cached_mesh(key, build)
        if smooth and not mesh.polygons[0].use_smooth:
            mesh.shade_smooth()
            mesh.set_sharp_from_angle(angle=math.radians(50))
        local = tr(*c) @ (rot if rot is not None else Matrix.Identity(4)) @ scl(radius, radius, depth / 2)
        return self._obj(mesh, local, mat)

    def cone(self, c: Vec3, radius: float, depth: float, mat, rot: Matrix | None = None, seg: int = 16, tip: float = 0.0):
        return self.cylinder(c, radius, depth, mat, rot=rot, seg=seg, r2=max(tip, 0.001))

    def torus(self, c: Vec3, R: float, r: float, mat, rot: Matrix | None = None, seg: int = 32, ring: int = 10):
        key = ('torus', round(r / R, 3), seg, ring)
        rel = r / R

        def build(bm):
            _torus(bm, 1.0, rel, seg, ring)

        mesh = self.st.cached_mesh(key, build)
        if not mesh.polygons[0].use_smooth:
            mesh.shade_smooth()
        local = tr(*c) @ (rot if rot is not None else Matrix.Identity(4)) @ scl(R, R, R)
        return self._obj(mesh, local, mat)

    def tube(self, points: Sequence[Vec3], radius: float, mat, taper_end: float = 1.0):
        """Smooth curve tube through local points (whiskers, mouths, cables, antennae)."""
        cu = bpy.data.curves.new('tube', 'CURVE')
        cu.dimensions = '3D'
        cu.bevel_depth = radius
        cu.bevel_resolution = 3
        cu.use_fill_caps = True
        sp = cu.splines.new('POLY')
        sp.points.add(len(points) - 1)
        n = len(points)
        for i, p in enumerate(points):
            sp.points[i].co = (p[0], p[1], p[2], 1.0)
            sp.points[i].radius = 1.0 + (taper_end - 1.0) * (i / max(n - 1, 1))
        self.st.track(cu)
        return self._obj(cu, Matrix.Identity(4), mat)

    def prism(self, profile: Sequence[tuple[float, float]], t0: float, t1: float, axis: str, mat, smooth: bool = False):
        """
        Extrude a cross-section `profile` [(p, z), ...] (counter-clockwise, p = perpendicular offset) along local
        axis 'x' or 'y' from t0 to t1.
        """
        prof = list(profile)

        def build(bm):
            def at(t, p, z):
                return (t, p, z) if axis == 'x' else (p, t, z)

            ring0 = [bm.verts.new(at(t0, p, z)) for p, z in prof]
            ring1 = [bm.verts.new(at(t1, p, z)) for p, z in prof]
            n = len(prof)
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
            bm.faces.new(list(reversed(ring0)))
            bm.faces.new(ring1)
            bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))

        mesh = self.st.new_mesh(build, smooth=smooth)
        return self._obj(mesh, Matrix.Identity(4), mat)

    def socket(self, name: str, p: Vec3) -> Vector:
        return self.M @ Vector(p)
