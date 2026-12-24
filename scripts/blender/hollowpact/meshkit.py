"""Procedural mesh toolkit shared by every Hollow Pact asset.

Everything is authored in *game space* (metres, +Y up, characters face +Z, a
character's left hand is +X), the same space three.js uses. Geometry is turned
into Blender's Z-up space only when a Blender object is created, and the glTF
exporter turns it back.

Each character is one mesh with one material, so it costs one draw call:
  COLOR_0   linear base colour with ambient occlusion baked in
  TEXCOORD  u = emissive amount, v = gloss amount
"""

from __future__ import annotations

import math
import random
from typing import Callable, Sequence

import bpy  # isort: skip  (registers bmesh and mathutils when used as a module)
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

TAU = math.tau
Weights = dict[str, float]
WeightSpec = Weights | Callable[[Vector], Weights]


def V(x: float, y: float, z: float) -> Vector:
    return Vector((x, y, z))


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, lo=0.0, hi=1.0):
    return max(lo, min(hi, x))


def smooth(edge0: float, edge1: float, x: float) -> float:
    t = clamp((x - edge0) / (edge1 - edge0))
    return t * t * (3 - 2 * t)


def rgb(hex_code: str) -> Vector:
    """sRGB hex to linear RGB."""
    h = hex_code.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return Vector(out)


def to_blender(p: Vector) -> Vector:
    return Vector((p.x, -p.z, p.y))


def spow(x: float, e: float) -> float:
    return math.copysign(abs(x) ** e, x)


def catmull(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3)


def bezier(p0: Vector, p1: Vector, p2: Vector, t: float) -> Vector:
    return p0 * ((1 - t) ** 2) + p1 * (2 * t * (1 - t)) + p2 * (t * t)


def hinge(upper: str, lower: str, joint: Vector, axis: Vector, blend: float) -> Callable[[Vector], Weights]:
    """Skin weights for a limb that bends at `joint`; `axis` points down the limb."""
    n = axis.normalized()

    def weigh(p: Vector) -> Weights:
        k = smooth(-blend, blend, (p - joint).dot(n))
        return {upper: 1 - k, lower: k}

    return weigh


class Ring:
    """One control cross-section of a loft."""

    __slots__ = ("c", "a", "b", "back", "p", "col", "em", "gl")

    def __init__(self, c, a, b=None, back=None, p=2.0, col=None, em=0.0, gl=0.2):
        self.c = Vector(c)
        self.a = a
        self.b = a if b is None else b
        self.back = self.b if back is None else back
        self.p = p
        self.col = col
        self.em = em
        self.gl = gl


class MeshKit:
    def __init__(self, seed: int = 1):
        self.pos: list[Vector] = []
        self.weights: list[Weights] = []
        self.cols: list[Vector] = []
        self.masks: list[tuple[float, float]] = []
        self.faces: list[tuple[int, ...]] = []
        self.flat: list[bool] = []
        self.rng = random.Random(seed)

    # -- primitives ------------------------------------------------------
    def vert(self, p: Vector, w: WeightSpec, col: Vector, em=0.0, gl=0.2) -> int:
        self.pos.append(Vector(p))
        self.weights.append(w(p) if callable(w) else w)
        self.cols.append(Vector(col))
        self.masks.append((em, gl))
        return len(self.pos) - 1

    def face(self, *idx: int, flat=False) -> None:
        self.faces.append(tuple(idx))
        self.flat.append(flat)

    def _bridge(self, r0: list[int], r1: list[int], flat: bool) -> None:
        n = len(r0)
        for i in range(n):
            j = (i + 1) % n
            self.face(r0[i], r0[j], r1[j], r1[i], flat=flat)

    def _cap(self, ring: list[int], centre: Vector, w, col, em, gl, flat) -> None:
        c = self.vert(centre, w, col, em, gl)
        n = len(ring)
        for i in range(n):
            self.face(ring[i], ring[(i + 1) % n], c, flat=flat)

    # -- lofts -----------------------------------------------------------
    def loft(self, rings: Sequence[Ring], w: WeightSpec, col: Vector, seg=14, sub=3, flat=False, frame="up", up=None, twist=0.0, gl=None):
        """Skin a closed surface through control rings.

        frame="up" keeps rings horizontal (torso, head). frame="path" turns each
        ring to follow the centre line (limbs, horns, spikes).
        """
        pts = list(rings)
        if gl is not None:
            for r in pts:
                r.gl = gl
        dense: list[Ring] = []
        for i in range(len(pts) - 1):
            p0, p1 = pts[max(i - 1, 0)], pts[i]
            p2, p3 = pts[i + 1], pts[min(i + 2, len(pts) - 1)]
            for s in range(sub):
                t = s / sub
                c1 = p1.col if p1.col is not None else col
                c2 = p2.col if p2.col is not None else col
                f = lambda k: catmull(getattr(p0, k), getattr(p1, k), getattr(p2, k), getattr(p3, k), t)  # noqa: E731
                dense.append(
                    Ring(f("c"), max(f("a"), 1e-4), max(f("b"), 1e-4), max(f("back"), 1e-4), max(f("p"), 0.6),
                         c1.lerp(c2, t), lerp(p1.em, p2.em, t), lerp(p1.gl, p2.gl, t))
                )
        dense.append(pts[-1])

        ref = up or V(0, 0, 1)
        prev: list[int] | None = None
        first: list[int] = []
        for i, r in enumerate(dense):
            if frame == "up":
                u, v = V(1, 0, 0), V(0, 0, 1)
            else:
                a = dense[max(i - 1, 0)].c
                b = dense[min(i + 1, len(dense) - 1)].c
                tan = (b - a).normalized()
                v = ref - tan * ref.dot(tan)
                if v.length < 1e-4:
                    v = tan.orthogonal()
                v.normalize()
                u = v.cross(tan).normalized()
                ref = v
            ring = []
            c = r.col if r.col is not None else col
            for k in range(seg):
                th = TAU * k / seg + twist
                cs, sn = math.cos(th), math.sin(th)
                e = 2 / r.p
                q = r.c + u * (r.a * spow(cs, e)) + v * ((r.b if sn >= 0 else r.back) * spow(sn, e))
                ring.append(self.vert(q, w, c, r.em, r.gl))
            if prev is None:
                first = ring
            else:
                self._bridge(prev, ring, flat)
            prev = ring
        r0, r1 = dense[0], dense[-1]
        self._cap(first, r0.c, w, r0.col if r0.col is not None else col, r0.em, r0.gl, flat)
        self._cap(prev or first, r1.c, w, r1.col if r1.col is not None else col, r1.em, r1.gl, flat)

    def tube(self, path: Sequence[Vector], radii: Sequence, w: WeightSpec, col: Vector, seg=10, sub=3, em=0.0, gl=0.2, flat=False, up=None, cols=None, ems=None):
        rings = []
        for i, p in enumerate(path):
            r = radii[i]
            a, b = r if isinstance(r, tuple) else (r, r)
            rings.append(Ring(p, a, b, col=cols[i] if cols else None, em=ems[i] if ems else em, gl=gl))
        self.loft(rings, w, col, seg=seg, sub=sub, frame="path", up=up, flat=flat)

    def spike(self, p0: Vector, p1: Vector, p2: Vector, width: float, thick: float, w: WeightSpec, col: Vector, tip=None, em=0.0, tip_em=None, seg=6, steps=5, gl=0.35, flat=False, up=None, bulge=0.25):
        """Tapered curved spike (hair locks, horns, flames, claws)."""
        tip = tip if tip is not None else col
        tip_em = em if tip_em is None else tip_em
        rings = []
        for i in range(steps + 1):
            t = i / steps
            k = max((1 - t) ** 0.85 * (1 + bulge * math.sin(t * math.pi)), 0.012)
            rings.append(Ring(bezier(p0, p1, p2, t), width * k, thick * k, col=col.lerp(tip, t), em=lerp(em, tip_em, t), gl=gl))
        self.loft(rings, w, col, seg=seg, sub=1, frame="path", up=up, flat=flat)

    # -- sheets and plates -------------------------------------------------
    def shell(self, fn: Callable[[float, float], Vector], us: Sequence[float], vs: Sequence[float], thick: float, w: WeightSpec, col, em=None, gl=0.2, inner=None, flat=False, flip=False):
        """Closed, thin, double-sided sheet over a (u, v) grid. col/em may be callables of (u, v).

        `inner` colours the side facing away from dP/du x dP/dv; `flip` swaps the two.
        """
        eps = 1e-3
        grid = [[fn(u, v) for u in us] for v in vs]
        c_of = col if callable(col) else (lambda u, v: col)
        e_of = em if callable(em) else (lambda u, v: em or 0.0)
        nu, nv = len(us), len(vs)
        sides: list[list[list[int]]] = []
        for side in (1, -1):
            layer = []
            for j, v in enumerate(vs):
                row = []
                for i, u in enumerate(us):
                    du = fn(min(u + eps, us[-1]), v) - fn(max(u - eps, us[0]), v)
                    dv = fn(u, min(v + eps, vs[-1])) - fn(u, max(v - eps, vs[0]))
                    n = du.cross(dv)
                    n = n.normalized() if n.length > 1e-12 else V(0, 0, 1)
                    q = grid[j][i] + n * (thick * 0.5 * side)
                    c = inner if inner is not None and side == (1 if flip else -1) else c_of(u, v)
                    weights = w(grid[j][i]) if callable(w) else w
                    row.append(self.vert(q, weights, c, e_of(u, v), gl))
                layer.append(row)
            sides.append(layer)
        top, bot = sides
        for j in range(nv - 1):
            for i in range(nu - 1):
                self.face(top[j][i], top[j][i + 1], top[j + 1][i + 1], top[j + 1][i], flat=flat)
                self.face(bot[j][i], bot[j + 1][i], bot[j + 1][i + 1], bot[j][i + 1], flat=flat)
        for i in range(nu - 1):
            self.face(top[0][i], bot[0][i], bot[0][i + 1], top[0][i + 1], flat=flat)
            self.face(top[-1][i], top[-1][i + 1], bot[-1][i + 1], bot[-1][i], flat=flat)
        for j in range(nv - 1):
            self.face(top[j][0], top[j + 1][0], bot[j + 1][0], bot[j][0], flat=flat)
            self.face(top[j][-1], bot[j][-1], bot[j + 1][-1], top[j + 1][-1], flat=flat)

    def plate(self, outline: Sequence[tuple[float, float]], thick: float, place: Callable[[float, float, float], Vector], w: WeightSpec, col: Vector, em=0.0, gl=0.55, bevel=0.82, rim=None, rim_em=0.0):
        """Extruded polygon with a chamfered face. `place(x, y, depth)` maps it into game space."""
        cx = sum(p[0] for p in outline) / len(outline)
        cy = sum(p[1] for p in outline) / len(outline)
        shrink = lambda s: [(cx + (x - cx) * s, cy + (y - cy) * s) for x, y in outline]  # noqa: E731
        rim_col = rim if rim is not None else col
        back = [self.vert(place(x, y, -thick / 2), w, rim_col, rim_em, gl) for x, y in outline]
        mid = [self.vert(place(x, y, thick * 0.1), w, rim_col, rim_em, gl) for x, y in outline]
        edge = [self.vert(place(x, y, thick / 2), w, rim_col, rim_em, gl) for x, y in shrink(bevel)]
        face = [self.vert(place(x, y, thick / 2), w, col, em, gl) for x, y in shrink(bevel * 0.995)]
        self._bridge(back, mid, True)
        self._bridge(mid, edge, True)
        self._bridge(edge, face, True)
        self._cap(face, place(cx, cy, thick / 2 * 1.15), w, col, em, gl, True)
        self._cap(back, place(cx, cy, -thick / 2), w, rim_col, rim_em, gl, True)

    def blade(self, path: Sequence[Vector], widths: Sequence[float], thick: float, edge: Vector, w: WeightSpec, col: Vector, glow: Vector, edge_em=1.0, core=True):
        """Diamond-section blade along a path with a glowing cutting edge and fuller."""
        rows, glow_rows = [], []
        n = len(path)
        for i, p in enumerate(path):
            tan = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
            e = (edge - tan * edge.dot(tan)).normalized()
            s = tan.cross(e).normalized()
            wd = max(widths[i], 0.002)
            th = thick * clamp(wd / max(widths), 0.15, 1)
            rows.append([self.vert(q, w, col, 0.0, 0.9) for q in (p + e * wd * 0.62, p + s * th * 0.5, p - e * wd * 0.38, p - s * th * 0.5)])
            c = p + e * wd * 0.60
            g = max(wd * 0.17, 0.0025)
            glow_rows.append([self.vert(q, w, glow, edge_em, 0.2) for q in (c + e * g, c + s * th * 0.26, c - e * g, c - s * th * 0.26)])
        for strip in (rows, glow_rows):
            for a, b in zip(strip, strip[1:]):
                self._bridge(a, b, True)
            for ring in (strip[0], strip[-1]):
                self.face(*ring, flat=True)
        if core:
            m = int(n * 0.72)
            self.tube([path[i] - edge * widths[i] * 0.05 for i in range(0, m, max(1, m // 4))],
                      [(max(widths[i] * 0.05, 0.002), thick * 0.56) for i in range(0, m, max(1, m // 4))],
                      w, glow, seg=4, sub=1, em=edge_em * 0.8, up=edge.cross(path[-1] - path[0]))

    def gem(self, c: Vector, r: float, h: float, w: WeightSpec, col: Vector, em=1.0, sides=6, axis=None, squash=1.0):
        ax = (axis or V(0, 1, 0)).normalized()
        u = ax.orthogonal().normalized()
        v = ax.cross(u)
        ring = [self.vert(c + (u * math.cos(TAU * k / sides) + v * math.sin(TAU * k / sides) * squash) * r, w, col, em, 0.8) for k in range(sides)]
        self._cap(ring, c + ax * h, w, col, em, 0.8, True)
        self._cap(ring, c - ax * h, w, col, em, 0.8, True)

    def box(self, c: Vector, size: Vector, w: WeightSpec, col: Vector, rot: Matrix | None = None, bevel=0.0, em=0.0, gl=0.3, taper=1.0, jitter=0.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            k = taper if v.co.y > 0 else 1.0
            v.co = Vector((v.co.x * size.x * k, v.co.y * size.y, v.co.z * size.z * k))
            if jitter:
                v.co += Vector([self.rng.uniform(-jitter, jitter) for _ in range(3)])
        if bevel:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES", profile=0.5)
        self.absorb(bm, w, col, rot, c, em, gl)

    def absorb(self, bm: bmesh.types.BMesh, w: WeightSpec, col, rot: Matrix | None = None, c: Vector | None = None, em=0.0, gl=0.3, flat=True):
        """Append a bmesh and free it. col may be a callable of the final position."""
        base = len(self.pos)
        bm.verts.index_update()
        for v in bm.verts:
            p = rot @ v.co if rot else Vector(v.co)
            if c is not None:
                p = p + c
            self.vert(p, w, col(p) if callable(col) else col, em, gl)
        for f in bm.faces:
            self.face(*[base + v.index for v in f.verts], flat=flat)
        bm.free()

    def ring_band(self, r0: float, r1: float, y0: float, y1: float, col: Vector, em=1.0, seg=96, arc=(0.0, TAU), w: WeightSpec | None = None, centre=(0.0, 0.0), gl=0.2):
        """Flat raised ring or arc lying in the ground plane."""
        full = abs(arc[1] - arc[0] - TAU) < 1e-6
        n = seg if full else seg + 1
        cols = []
        for k in range(n):
            a = lerp(arc[0], arc[1], k / seg)
            sn, cs = math.sin(a), math.cos(a)
            cols.append([self.vert(V(centre[0] + sn * r, y, centre[1] + cs * r), w or {}, col, em, gl) for r, y in ((r0, y0), (r0, y1), (r1, y1), (r1, y0))])
        for k in range(n if full else n - 1):
            a, b = cols[k], cols[(k + 1) % n]
            for i in range(4):
                j = (i + 1) % 4
                self.face(a[i], a[j], b[j], b[i], flat=True)
        if not full:
            self.face(*cols[0], flat=True)
            self.face(*reversed(cols[-1]), flat=True)

    # -- whole-mesh operations -------------------------------------------
    def warp(self, fn: Callable[[Vector], Vector], start=0) -> None:
        for i in range(start, len(self.pos)):
            self.pos[i] = fn(self.pos[i])

    def bounds(self, skip_bones: Sequence[str] = ()) -> tuple[Vector, Vector]:
        lo, hi = V(1e9, 1e9, 1e9), V(-1e9, -1e9, -1e9)
        for p, w in zip(self.pos, self.weights):
            if any(b in w for b in skip_bones):
                continue
            for k in range(3):
                lo[k] = min(lo[k], p[k])
                hi[k] = max(hi[k], p[k])
        return lo, hi

    def bake_ao(self, strength=0.6, dist=0.35, rays=20, ground=False, floor_level=0.0) -> None:
        """Multiply hemisphere-sampled ambient occlusion into the vertex colours."""
        bvh = BVHTree.FromPolygons(self.pos, self.faces, epsilon=0.0)
        normals = self._normals()
        rng = random.Random(7)
        dirs = []
        while len(dirs) < rays:
            d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
            if 0.05 < d.length <= 1:
                dirs.append(d.normalized())
        for i, p in enumerate(self.pos):
            if self.masks[i][0] > 0.5:
                continue
            n = normals[i]
            origin = p + n * 0.004
            occ = 0.0
            total = 0.0
            for d in dirs:
                k = d.dot(n)
                if k < 0:
                    d, k = -d, -k
                total += k
                hit = bvh.ray_cast(origin, d, dist)
                if hit[0] is not None:
                    occ += k * (1 - hit[3] / dist)
                elif ground and d.y < 0 and (origin.y - floor_level) / -d.y < dist:
                    occ += k * 0.6
            self.cols[i] *= 1 - strength * clamp(occ / total * 1.6)

    def _normals(self) -> list[Vector]:
        out = [Vector((0, 0, 0)) for _ in self.pos]
        for f in self.faces:
            a, b, c = self.pos[f[0]], self.pos[f[1]], self.pos[f[2]]
            n = (b - a).cross(c - a)
            for i in f:
                out[i] += n
        return [n.normalized() if n.length > 0 else V(0, 1, 0) for n in out]

    def orient(self) -> None:
        """Make every closed island face outwards (needed before AO and export)."""
        bm = bmesh.new()
        verts = [bm.verts.new(p) for p in self.pos]
        for idx, f in enumerate(self.faces):
            try:
                face = bm.faces.new([verts[i] for i in f])
            except ValueError:
                continue
            face.smooth = not self.flat[idx]
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.verts.index_update()
        self.faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        self.flat = [not f.smooth for f in bm.faces]
        bm.free()

    def triangles(self) -> int:
        return sum(len(f) - 2 for f in self.faces)

    def to_object(self, name: str, material: bpy.types.Material, sharp_angle=48.0) -> bpy.types.Object:
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([to_blender(p) for p in self.pos], [], self.faces)
        # Order matters: set_sharp_from_angle resets the per-face smooth flags.
        mesh.set_sharp_from_angle(angle=math.radians(sharp_angle))
        mesh.polygons.foreach_set("use_smooth", [not f for f in self.flat])
        colour = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        colour.data.foreach_set("color", [x for c in self.cols for x in (*c, 1.0)])
        mesh.color_attributes.active_color = colour
        uv = mesh.uv_layers.new(name="Mask")
        flat_uv = []
        for loop in mesh.loops:
            em, gl = self.masks[loop.vertex_index]
            # The exporter writes v as 1 - v, so pre-flip it here.
            flat_uv += (em, 1 - gl)
        uv.data.foreach_set("uv", flat_uv)
        mesh.materials.append(material)
        mesh.validate(verbose=False)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


# -- Blender scene helpers --------------------------------------------------
def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"


def make_material(name: str) -> bpy.types.Material:
    """Placeholder PBR material so the GLB also previews in other viewers.

    The game swaps it for celRimMaterial, keyed on the material name.
    """
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.6
    attr = nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Color"
    links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


class Bone:
    __slots__ = ("name", "parent", "head", "tail")

    def __init__(self, name: str, parent: str | None, head: Vector, tail: Vector):
        self.name, self.parent, self.head, self.tail = name, parent, Vector(head), Vector(tail)


class Skeleton:
    """Ordered bone list. Sockets and pivots are bones too, so they animate for free."""

    def __init__(self, prefix: str):
        self.prefix = prefix
        self.bones: list[Bone] = []
        self.sockets: list[str] = []

    def add(self, name: str, parent: str | None, head: Vector, tail: Vector) -> None:
        self.bones.append(Bone(name, parent, head, tail))

    def socket(self, name: str, parent: str, at: Vector, direction=None) -> None:
        self.add(name, parent, at, at + (direction or V(0, 0, 0.06)))
        self.sockets.append(name)

    def chain(self, name: str, parent: str, pts: Sequence[Vector]) -> None:
        for i in range(len(pts) - 1):
            self.add(f"{name}{i + 1}", parent if i == 0 else f"{name}{i}", pts[i], pts[i + 1])

    def head(self, name: str) -> Vector:
        return next(b.head for b in self.bones if b.name == name)

    def scale(self, s: float) -> None:
        for b in self.bones:
            b.head *= s
            b.tail *= s

    def full(self, name: str) -> str:
        return f"{self.prefix}__{name}"

    def build(self, kit: MeshKit, mesh_obj: bpy.types.Object, location=(0, 0, 0)) -> bpy.types.Object:
        data = bpy.data.armatures.new(f"{self.prefix}_rig")
        arm = bpy.data.objects.new(self.prefix, data)
        bpy.context.scene.collection.objects.link(arm)
        bpy.context.view_layer.objects.active = arm
        arm.select_set(True)
        bpy.ops.object.mode_set(mode="EDIT")
        made = {}
        for b in self.bones:
            eb = data.edit_bones.new(self.full(b.name))
            eb.head, eb.tail = to_blender(b.head), to_blender(b.tail)
            if b.parent:
                eb.parent = made[b.parent]
            made[b.name] = eb
        bpy.ops.object.mode_set(mode="OBJECT")

        known = {b.name for b in self.bones}
        groups: dict[str, bpy.types.VertexGroup] = {}
        for i, w in enumerate(kit.weights):
            total = sum(w.values())
            for bone, value in w.items():
                if bone not in known:
                    raise KeyError(f"{self.prefix}: vertex {i} is weighted to unknown bone '{bone}'")
                if value / total < 0.004:
                    continue
                if bone not in groups:
                    groups[bone] = mesh_obj.vertex_groups.new(name=self.full(bone))
                groups[bone].add([i], value / total, "REPLACE")
        mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm
        mesh_obj.parent = arm
        arm.location = to_blender(Vector(location))
        return arm


def export_glb(path: str) -> None:
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=False,
        export_skins=True,
        export_def_bones=False,
        export_rest_position_armature=True,
        export_normals=True,
        export_tangents=False,
        export_texcoords=True,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_extras=True,
    )
