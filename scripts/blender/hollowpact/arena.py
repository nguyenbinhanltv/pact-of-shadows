"""Tower arena: a floating obsidian ruin disc under a ring of cracked monoliths.

Nodes the runtime looks up by name:
  arena_floor     walkable tiles, top surface at y = 0, playable radius PLAY_RADIUS
  arena_trim      every emissive ring, rune and crack seam (one draw call)
  arena_ruins     monoliths, gate, rim blocks and the rock mass underneath
  arena_far       distant floating ruins
  crystal_*_NN    linked duplicates of three crystal meshes (drawn instanced)
  fog_plane_*     flat discs for the animated fog shader
"""

from __future__ import annotations

import math
import random

import bpy  # isort: skip
import bmesh
from mathutils import Euler, Matrix, Vector

from .meshkit import TAU, MeshKit, V, clamp, lerp, make_material, rgb, to_blender

PLAY_RADIUS = 13.5
FLOOR_RADIUS = 17.0

STONE = [rgb("1c1926"), rgb("231f30"), rgb("2a2539"), rgb("191622"), rgb("302a40")]
ROCK = rgb("1a1723")
ROCK_LIGHT = rgb("3b344e")
GLOW = rgb("7a42ff")
W = {}  # static geometry carries no skin weights


def hull(points: list[Vector]) -> bmesh.types.BMesh:
    bm = bmesh.new()
    for p in points:
        bm.verts.new(p)
    res = bmesh.ops.convex_hull(bm, input=list(bm.verts))
    junk = list({g for g in (*res["geom_interior"], *res["geom_unused"]) if isinstance(g, bmesh.types.BMVert)})
    if junk:
        bmesh.ops.delete(bm, geom=junk, context="VERTS")
    bmesh.ops.dissolve_limit(bm, angle_limit=0.02, verts=list(bm.verts), edges=list(bm.edges))
    return bm


def cut(points: list[Vector], co: Vector, no: Vector) -> list[Vector]:
    """Part of a convex solid on the far side of a plane from its normal."""
    bm = hull(points)
    bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=co, plane_no=no, clear_outer=True)
    out = [v.co.copy() for v in bm.verts]
    bm.free()
    return out


def prism(sides: int, r0: float, r1: float, h: float, rng: random.Random, squash=0.7) -> list[Vector]:
    pts = []
    spin = rng.uniform(0, TAU)
    for y, r in ((0, r0), (h * 0.55, lerp(r0, r1, 0.45)), (h, r1)):
        for i in range(sides):
            a = spin + TAU * i / sides
            pts.append(V(r * math.cos(a), y, r * squash * math.sin(a)))
    return pts


def chip(points: list[Vector], rng: random.Random, count: int, depth=0.12) -> list[Vector]:
    """Knock flakes off a convex solid."""
    for _ in range(count):
        p = rng.choice(points)
        c = sum(points, V(0, 0, 0)) / len(points)
        n = (p - c)
        n = V(n.x, n.y * rng.uniform(0.0, 0.5), n.z) + V(*[rng.uniform(-0.2, 0.2) for _ in range(3)])
        n.normalize()
        new = cut(points, p - n * rng.uniform(depth * 0.3, depth), n)
        if len(new) > 5:
            points = new
    return points


def rock_colour(base: Vector, rng: random.Random, top: float):
    k = rng.uniform(0.85, 1.2)
    return lambda p: base.lerp(ROCK_LIGHT, 0.55 * clamp(p.y / top)) * k


def monolith(kit: MeshKit, trim: MeshKit, at: Vector, h: float, r: float, rng: random.Random, lean=0.06, cracks=1, runes=True) -> None:
    pts = chip(prism(rng.choice([4, 5, 6]), r, r * 0.55, h, rng), rng, 4, r * 0.35)
    pts = cut(pts, V(0, h * rng.uniform(0.86, 0.95), 0), V(rng.uniform(-0.7, 0.7), 1, rng.uniform(-0.6, 0.6)).normalized())
    face_in = math.atan2(-at.x, -at.z)
    rot = Matrix.Rotation(face_in, 3, "Y") @ Euler((rng.uniform(-lean, lean), 0, rng.uniform(-lean, lean))).to_matrix()
    pieces = [pts]
    for i in range(cracks):
        y = h * (0.34 + 0.30 * i + rng.uniform(-0.05, 0.05))
        no = V(rng.uniform(-0.55, 0.55), 1, rng.uniform(-0.3, 0.3)).normalized()
        co = V(0, y, 0)
        last = pieces.pop()
        low, high = cut(last, co, no), cut(last, co, -no)
        slip = V(rng.uniform(-0.10, 0.10), 0.09, rng.uniform(-0.07, 0.07)) * (h / 8)
        pieces += [low, [p + slip for p in high]]
        # Molten seam between the two halves
        seam = [p + slip * 0.5 for p in low if abs((p - co).dot(no)) < 0.02]
        if len(seam) > 2:
            c = sum(seam, V(0, 0, 0)) / len(seam)
            disc = [c + (p - c) * 0.94 + no * d for p in seam for d in (-0.05, 0.05)]
            trim.absorb(hull(disc), W, GLOW, rot, at, em=1.0)
    for piece in pieces:
        kit.absorb(hull(piece), W, rock_colour(ROCK, rng, h), rot, at, gl=0.5)
    if runes:
        for i in range(rng.randint(3, 5)):
            y = h * (0.16 + 0.11 * i)
            wd = r * rng.uniform(0.10, 0.26)
            depth = r * 0.72 * lerp(1.0, 0.62, y / h) + 0.02
            c = rot @ V(rng.choice([-1, 0, 1]) * r * 0.10, y, depth) + at
            trim.box(c, V(wd, 0.055, 0.10), W, GLOW, rot=rot, em=0.9)
            trim.box(c + rot @ V(wd * rng.choice([-0.5, 0.5]), 0.14, 0), V(0.05, 0.30, 0.10), W, GLOW, rot=rot, em=0.9)


def slab(kit: MeshKit, poly: list[tuple[float, float]], top: float, thick: float, gap: float, bevel: float, col: Vector, gl: float) -> None:
    cx = sum(p[0] for p in poly) / len(poly)
    cz = sum(p[1] for p in poly) / len(poly)

    def inset(d):
        out = []
        for x, z in poly:
            dx, dz = cx - x, cz - z
            ln = math.hypot(dx, dz) or 1
            out.append((x + dx / ln * d, z + dz / ln * d))
        return out

    rows = [(gap, top - thick), (gap, top - bevel), (gap + bevel * 1.3, top)]
    rings = [[kit.vert(V(x, y, z), W, col * (1.35 if i == 1 else 1), 0, gl) for x, z in inset(d)] for i, (d, y) in enumerate(rows)]
    kit._bridge(rings[0], rings[1], True)
    kit._bridge(rings[1], rings[2], True)
    kit._cap(rings[2], V(cx, top, cz), W, col, 0, gl, True)


def clip_poly(poly, px, pz, nx, nz):
    """Keep the half of a 2D polygon where (p - o) . n <= 0."""
    out = []
    for i, a in enumerate(poly):
        b = poly[(i + 1) % len(poly)]
        da, db = (a[0] - px) * nx + (a[1] - pz) * nz, (b[0] - px) * nx + (b[1] - pz) * nz
        if da <= 0:
            out.append(a)
        if da * db < 0:
            t = da / (da - db)
            out.append((lerp(a[0], b[0], t), lerp(a[1], b[1], t)))
    return out


def floor_tiles(kit: MeshKit, rng: random.Random) -> None:
    rings = [(0.0, 1.55, 6), (1.55, 5.0, 12), (5.25, 7.4, 16), (7.4, 9.5, 22), (9.75, 11.8, 26), (11.8, 13.75, 30), (14.0, FLOOR_RADIUS, 34)]
    for ri, (r0, r1, n) in enumerate(rings):
        off = rng.uniform(0, TAU) if ri > 1 else 0
        for i in range(n):
            a0, a1 = off + TAU * i / n, off + TAU * (i + 1) / n
            steps = max(2, int((a1 - a0) * r1 / 0.7))
            outer_r = r1
            if ri == len(rings) - 1:  # broken outer rim
                outer_r = r1 - max(0.0, rng.uniform(-0.8, 1.3))
            poly = [(outer_r * math.sin(lerp(a0, a1, k / steps)), outer_r * math.cos(lerp(a0, a1, k / steps))) for k in range(steps + 1)]
            if r0 > 0:
                poly += [(r0 * math.sin(lerp(a1, a0, k / steps)), r0 * math.cos(lerp(a1, a0, k / steps))) for k in range(steps + 1)]
            else:
                poly.append((0, 0))
            parts = [poly]
            if ri > 1 and rng.random() < 0.38:  # cracked tile
                cx = sum(p[0] for p in poly) / len(poly)
                cz = sum(p[1] for p in poly) / len(poly)
                a = rng.uniform(0, TAU)
                nx, nz = math.cos(a), math.sin(a)
                parts = [clip_poly(poly, cx, cz, nx, nz), clip_poly(poly, cx, cz, -nx, -nz)]
            for part in parts:
                if len(part) < 3:
                    continue
                col = rng.choice(STONE) * rng.uniform(0.85, 1.15)
                slab(kit, part, -rng.uniform(0.0, 0.022), 0.34, 0.018, 0.022, col, rng.uniform(0.35, 1.0))


def trims(trim: MeshKit) -> None:
    band = lambda r, wd, em=1.0: trim.ring_band(r - wd / 2, r + wd / 2, -0.06, 0.010, GLOW, em=em, seg=max(48, int(r * 12)))  # noqa: E731
    band(5.125, 0.085)
    band(4.72, 0.030, 0.7)
    band(9.625, 0.070)
    band(13.875, 0.110)
    # Pact sigil: triangle through three seals
    r = 3.55
    tri = [TAU * k / 3 for k in range(3)]
    for k, a in enumerate(tri):
        p, q = V(r * math.sin(a), 0, r * math.cos(a)), V(r * math.sin(a + TAU / 3), 0, r * math.cos(a + TAU / 3))
        d = (q - p).normalized()
        p, q = p + d * 0.62, q - d * 0.62
        mid, ln = (p + q) / 2, (q - p).length
        trim.box(mid + V(0, -0.02, 0), V(0.055, 0.06, ln), W, GLOW, rot=Matrix.Rotation(math.atan2(d.x, d.z), 3, "Y"), em=0.9)
        c = (r * math.sin(a), r * math.cos(a))
        trim.ring_band(0.55, 0.61, -0.05, 0.010, GLOW, seg=36, centre=c)
        trim.ring_band(0.20, 0.25, -0.05, 0.010, GLOW, seg=20, centre=c, em=0.8)
        for j in range(3):
            b = a + TAU * j / 3 + math.pi / 3
            trim.box(V(c[0] + 0.40 * math.sin(b), -0.02, c[1] + 0.40 * math.cos(b)), V(0.035, 0.06, 0.26), W, GLOW, rot=Matrix.Rotation(b, 3, "Y"), em=0.8)
    trim.ring_band(1.45, 1.50, -0.05, 0.010, GLOW, seg=48, em=0.9)
    # Rune ticks between the second and third ring
    for i in range(72):
        a = TAU * i / 72
        ln = 0.34 if i % 6 == 0 else 0.15
        rr = 9.40 - ln / 2
        trim.box(V(rr * math.sin(a), -0.02, rr * math.cos(a)), V(0.030 if i % 6 else 0.050, 0.058, ln), W, GLOW, rot=Matrix.Rotation(a, 3, "Y"), em=0.75)
    for i in range(12):  # broken arcs near the edge
        a = TAU * i / 12
        trim.ring_band(13.42, 13.46, -0.05, 0.010, GLOW, seg=12, arc=(a + 0.06, a + 0.38), em=0.6)


def gate(kit: MeshKit, trim: MeshKit, rng: random.Random) -> None:
    """Broken arch on the far side: the visual anchor of the arena."""
    z = -21.5
    for s in (1, -1):
        base = V(4.6 * s, -0.6, z)
        kit.box(base + V(0, 0.5, 0), V(3.0, 1.0, 3.0), W, ROCK * 1.2, bevel=0.12, gl=0.5)
        for i in range(6):
            wd = 2.0 - i * 0.10
            kit.box(base + V(rng.uniform(-0.06, 0.06), 1.0 + 1.55 * i + 0.76, 0), V(wd, 1.50, wd), W, STONE[i % 5] * 1.25, rot=Matrix.Rotation(rng.uniform(-0.05, 0.05), 3, "Y"), bevel=0.10, gl=0.5)
        trim.box(base + V(0, 4.9, 1.0), V(0.12, 6.2, 0.10), W, GLOW, em=1.0)
        for i in range(5):
            trim.box(base + V(0, 2.4 + i * 1.15, 1.02), V(0.62 - 0.06 * i, 0.09, 0.10), W, GLOW, em=0.9)
    for i in range(11):  # arch voussoirs, with a gap where the keystone fell
        if i in (6, 7):
            continue
        a = math.pi * (i + 0.5) / 11
        c = V(4.6 * math.cos(a), 9.7 + 4.6 * math.sin(a) * 0.86, z)
        kit.box(c, V(1.75, 1.28, 1.7), W, STONE[i % 5] * 1.25, rot=Matrix.Rotation(-(a - math.pi / 2), 3, "Z").inverted(), bevel=0.10, gl=0.5)
    for i in range(4):  # steps
        kit.box(V(0, -0.35 - i * 0.02 + i * 0.28, z + 2.6 - i * 0.75), V(7.2 - i * 0.7, 0.34, 1.2), W, STONE[(i + 2) % 5] * 1.1, bevel=0.05, gl=0.7)
    kit.absorb(hull([p + V(0, 0, 0) for p in chip(prism(6, 0.9, 0.7, 1.2, rng), rng, 4, 0.3)]), W, rock_colour(ROCK, rng, 2), Matrix.Rotation(0.4, 3, "Y"), V(-2.0, 0.55, z + 1.0), gl=0.5)


def underside(kit: MeshKit, rng: random.Random) -> None:
    prev = None
    rows = [(16.3, -0.30), (16.6, -1.1), (13.6, -2.8), (9.6, -5.4), (5.2, -9.0), (1.6, -13.0)]
    seg = 40
    for r, y in rows:
        ring = []
        for i in range(seg):
            a = TAU * i / seg
            j = rng.uniform(0.88, 1.10)
            ring.append(kit.vert(V(r * j * math.sin(a), y + rng.uniform(-0.5, 0.4) * (0 if y > -0.5 else 1), r * j * math.cos(a)), W, ROCK.lerp(ROCK_LIGHT, 0.2), 0, 0.2))
        if prev:
            kit._bridge(prev, ring, True)
        else:
            kit._cap(ring, V(0, y, 0), W, rgb("07050c"), 0, 0, True)
        prev = ring
    kit._cap(prev, V(0, -15.5, 0), W, ROCK, 0, 0.2, True)


def far_ruins(kit: MeshKit, rng: random.Random) -> None:
    for i in range(20):
        a = TAU * i / 20 + rng.uniform(-0.12, 0.12)
        dist = rng.uniform(42, 88)
        at = V(dist * math.sin(a), rng.uniform(-16, 12), dist * math.cos(a))
        size = rng.uniform(3.5, 8.0)
        rock = [V(rng.uniform(-1, 1) * size, rng.uniform(-0.15, 0.1) * size, rng.uniform(-1, 1) * size) for _ in range(10)] + [V(rng.uniform(-0.3, 0.3) * size, -size * rng.uniform(1.0, 1.7), rng.uniform(-0.3, 0.3) * size) for _ in range(4)]
        kit.absorb(hull(rock), W, rock_colour(ROCK, rng, 4), None, at, gl=0.1)
        for _ in range(rng.randint(1, 4)):
            h = rng.uniform(4, 15)
            p = at + V(rng.uniform(-0.5, 0.5) * size, 0, rng.uniform(-0.5, 0.5) * size)
            pts = chip(prism(rng.choice([4, 5]), rng.uniform(0.6, 1.5), 0.5, h, rng), rng, 2, 0.5)
            kit.absorb(hull(pts), W, rock_colour(ROCK, rng, h), Euler((rng.uniform(-0.1, 0.1), rng.uniform(0, 3), rng.uniform(-0.1, 0.1))).to_matrix(), p, gl=0.1)


def crystals(material, rng: random.Random) -> int:
    """Three crystal meshes placed as linked duplicates so the runtime can instance them."""
    protos, tris = [], 0
    for k, (sides, r, up, down) in enumerate([(6, 0.34, 1.25, 0.95), (5, 0.26, 0.95, 0.70), (4, 0.20, 0.72, 0.60)]):
        kit = MeshKit(60 + k)
        c0, c1 = rgb("24163f"), GLOW
        rings = []
        for y, rr, c, e in ((-down, 0, c0, 0.1), (-0.25, r * 0.9, c0, 0.15), (0.30, r, c0.lerp(c1, 0.5), 0.35), (up, 0, c1, 1.0)):
            rings.append([kit.vert(V(rr * math.cos(TAU * i / sides), y, rr * 0.8 * math.sin(TAU * i / sides)), W, c, e, 1.0) for i in range(sides)] if rr else [kit.vert(V(0, y, 0), W, c, e, 1.0)])
        for i in range(sides):
            j = (i + 1) % sides
            kit.face(rings[0][0], rings[1][i], rings[1][j], flat=True)
            kit.face(rings[1][i], rings[1][j], rings[2][j], rings[2][i], flat=True)
            kit.face(rings[2][i], rings[2][j], rings[3][0], flat=True)
        kit.orient()
        obj = kit.to_object(f"crystal_{'abc'[k]}_00", material)
        protos.append(obj)
        tris += kit.triangles()
    count = [0, 0, 0]
    for i in range(30):
        k = i % 3
        a = TAU * i / 30 + rng.uniform(-0.1, 0.1)
        dist = rng.uniform(16.5, 27)
        p = V(dist * math.sin(a), rng.uniform(1.2, 9.5), dist * math.cos(a))
        obj = protos[k] if count[k] == 0 else protos[k].copy()
        if count[k]:
            obj.name = f"crystal_{'abc'[k]}_{count[k]:02d}"
            bpy.context.scene.collection.objects.link(obj)
        count[k] += 1
        obj.location = to_blender(p)
        obj.rotation_euler = (rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4), rng.uniform(0, TAU))
        s = rng.uniform(0.8, 1.9)
        obj.scale = (s, s, s)
    return tris


def fog_disc(name: str, r0: float, r1: float, y: float, material) -> int:
    kit = MeshKit()
    seg = 48
    # u carries the radial position for the fog shader, v is unused
    inner = [kit.vert(V(r0 * math.sin(TAU * i / seg), y, r0 * math.cos(TAU * i / seg)), W, V(1, 1, 1), 0.0, 0) for i in range(seg)]
    outer = [kit.vert(V(r1 * math.sin(TAU * i / seg), y, r1 * math.cos(TAU * i / seg)), W, V(1, 1, 1), 1.0, 0) for i in range(seg)]
    for i in range(seg):
        j = (i + 1) % seg
        kit.face(inner[i], outer[i], outer[j], inner[j])
    kit.to_object(name, material)
    return kit.triangles()


def build() -> dict:
    rng = random.Random(4242)
    stone, glow, far = make_material("arena_stone"), make_material("arena_trim"), make_material("arena_far")
    crystal, fog = make_material("arena_crystal"), make_material("arena_fog")

    floor, trim, ruins, distant = MeshKit(1), MeshKit(2), MeshKit(3), MeshKit(4)
    floor_tiles(floor, rng)
    trims(trim)
    underside(ruins, rng)
    gate(ruins, trim, rng)
    for i in range(11):
        a = math.pi + TAU * (i + 1) / 12  # leave the gate side open
        dist = rng.uniform(19.2, 22.0)
        big = i % 2 == 0
        monolith(ruins, trim, V(dist * math.sin(a), -1.0, dist * math.cos(a)), rng.uniform(8.5, 12.5) if big else rng.uniform(4.5, 7.0), rng.uniform(1.2, 1.7) if big else rng.uniform(0.8, 1.1), rng, cracks=2 if big else 1)
    for i in range(46):  # rubble along the rim
        a = rng.uniform(0, TAU)
        dist = rng.uniform(14.9, 17.4)
        s = rng.uniform(0.16, 0.62)
        pts = [V(rng.uniform(-1, 1), rng.uniform(-0.7, 0.8), rng.uniform(-1, 1)) * s for _ in range(9)]
        ruins.absorb(hull(pts), W, rock_colour(ROCK * 1.3, rng, 1.0), None, V(dist * math.sin(a), s * 0.35, dist * math.cos(a)), gl=0.5)
    far_ruins(distant, rng)

    tris = 0
    for kit, name, mat, ao in ((floor, "arena_floor", stone, 0.10), (trim, "arena_trim", glow, 0), (ruins, "arena_ruins", stone, 1.4), (distant, "arena_far", far, 0)):
        kit.orient()
        if ao:
            kit.bake_ao(strength=0.7, dist=ao, rays=14)
        kit.to_object(name, mat)
        tris += kit.triangles()
    tris += crystals(crystal, rng)
    tris += fog_disc("fog_plane_low", 4.0, 70.0, -4.5, fog)
    tris += fog_disc("fog_plane_ring", 16.2, 46.0, -1.6, fog)
    return {
        "triangles": tris,
        "playRadius": PLAY_RADIUS,
        "floorRadius": FLOOR_RADIUS,
        "nodes": sorted(o.name for o in bpy.context.scene.objects if not o.name.startswith("crystal_")),
        "crystals": sum(1 for o in bpy.context.scene.objects if o.name.startswith("crystal_")),
    }
