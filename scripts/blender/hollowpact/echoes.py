"""Five enemy / echo archetypes, each with its own rig, weapon and telegraph pivots.

Bone names match the hunter's (hips, spine, chest, armL, ...), so the runtime
animator can pose every humanoid with the same clips. The hound has its own set.
Pivots exported per archetype:
  pivot_weapon      weapon base, start of the slash ribbon
  pivot_weapon_tip  weapon tip, end of the ribbon and the parry glint
  pivot_telegraph   ground point in front of the body where telegraphs start
  pivot_core        where the shadow core surfaces when exposed
  pivot_head        anchor for the overhead bar
"""

from __future__ import annotations

import math

from .meshkit import TAU, MeshKit, Ring, Skeleton, V, bezier, clamp, hinge, lerp, rgb, smooth


class Build:
    """Proportions of a humanoid, in metres."""

    def __init__(self, **kw):
        self.hip = 0.95
        self.waist = 1.06
        self.chest = 1.20
        self.shoulder = 1.40
        self.neck = 1.46
        self.head = 1.54
        self.top = 1.78
        self.sw = 0.19  # shoulder half width
        self.hw = 0.10  # hip half width
        self.elbow = 1.12
        self.wrist = 0.88
        self.palm = 0.80
        self.knee = 0.50
        self.ankle = 0.09
        self.grip_z = 0.03
        self.__dict__.update(kw)


def humanoid_bones(sk: Skeleton, d: Build, legs=True) -> None:
    sk.add("root", None, V(0, 0, 0), V(0, 0.15, 0))
    sk.add("hips", "root", V(0, d.hip, 0), V(0, d.waist - 0.01, 0))
    sk.add("spine", "hips", V(0, d.waist, 0), V(0, d.chest - 0.01, 0))
    sk.add("chest", "spine", V(0, d.chest, 0), V(0, d.shoulder, -0.01))
    sk.add("neck", "chest", V(0, d.neck, 0), V(0, d.head - 0.01, 0.01))
    sk.add("head", "neck", V(0, d.head, 0.01), V(0, d.top, 0.01))
    for s, n in ((1, "L"), (-1, "R")):
        x = d.sw * s
        sk.add(f"arm{n}", "chest", V(x, d.shoulder, 0), V(x * 1.10, d.elbow, 0))
        sk.add(f"fore{n}", f"arm{n}", V(x * 1.10, d.elbow, 0), V(x * 1.16, d.wrist, 0.01))
        sk.add(f"hand{n}", f"fore{n}", V(x * 1.16, d.wrist, 0.01), V(x * 1.18, d.palm, d.grip_z))
        if legs:
            h = d.hw * s
            sk.add(f"thigh{n}", "hips", V(h, d.hip - 0.03, 0), V(h * 1.12, d.knee, 0.015))
            sk.add(f"shin{n}", f"thigh{n}", V(h * 1.12, d.knee, 0.015), V(h * 1.18, d.ankle, -0.015))
            sk.add(f"foot{n}", f"shin{n}", V(h * 1.18, d.ankle, -0.015), V(h * 1.25, 0.02, d.ankle * 1.6))
    sk.add("weapon", "handR", V(-d.sw * 1.18, d.palm, d.grip_z), V(-d.sw * 1.18, d.palm, d.grip_z + 0.3))


def torso_weights(d: Build):
    lo = hinge("hips", "spine", V(0, d.waist, 0), V(0, 1, 0), 0.06)
    hi = hinge("spine", "chest", V(0, d.chest, 0), V(0, 1, 0), 0.06)
    mid = (d.waist + d.chest) / 2
    return lambda p: lo(p) if p.y < mid else hi(p)


def limb_arm(kit: MeshKit, d: Build, s: int, radii, col, seg=12, gl=0.3):
    """Shoulder-to-wrist tube. radii = shoulder, bicep, elbow, forearm, wrist."""
    n = "L" if s > 0 else "R"
    x = d.sw * s
    elbow = V(x * 1.10, d.elbow, 0)
    w = hinge(f"arm{n}", f"fore{n}", elbow, V(0, -1, 0), 0.06)
    kit.tube([V(x * 0.82, d.shoulder + radii[0] * 0.25, 0), V(x, d.shoulder - radii[0] * 0.2, 0), V(x * 1.05, lerp(d.shoulder, d.elbow, 0.5), 0), elbow,
              V(x * 1.13, lerp(d.elbow, d.wrist, 0.4), 0.004), V(x * 1.16, d.wrist, 0.01)],
             [radii[0] * 0.8, radii[0], radii[1], radii[2], radii[3], radii[4]], w, col, seg=seg, sub=3, gl=gl)


def limb_leg(kit: MeshKit, d: Build, s: int, radii, col, seg=12, gl=0.3):
    n = "L" if s > 0 else "R"
    h = d.hw * s
    w = hinge(f"thigh{n}", f"shin{n}", V(h * 1.12, d.knee, 0.015), V(0, -1, 0), 0.06)
    kit.tube([V(h * 0.9, d.hip + 0.02, 0), V(h, d.hip - 0.10, 0), V(h * 1.06, lerp(d.hip, d.knee, 0.55), 0.008), V(h * 1.12, d.knee, 0.015),
              V(h * 1.15, lerp(d.knee, d.ankle, 0.35), -0.004), V(h * 1.18, d.ankle, -0.015)],
             [radii[0] * 0.9, radii[0], radii[1], radii[2], radii[3], radii[4]], w, col, seg=seg, sub=3, gl=gl)


def fist(kit: MeshKit, d: Build, s: int, size: float, col, gl=0.3):
    n = "L" if s > 0 else "R"
    x = d.sw * 1.17 * s
    w = {f"hand{n}": 1.0}
    kit.tube([V(x, d.wrist + size * 0.2, 0.01), V(x, lerp(d.wrist, d.palm, 0.5), d.grip_z * 0.7), V(x, d.palm - size * 0.35, d.grip_z)],
             [(size * 0.55, size * 0.6), (size * 0.62, size * 0.85), (size * 0.5, size * 0.75)], w, col, seg=8, sub=3, up=V(0, 0, 1), gl=gl)
    for i in range(4):
        z = d.grip_z + (i - 1.5) * size * 0.42
        kit.tube([V(x - s * size * 0.45, d.palm - size * 0.1, z), V(x - s * size * 0.2, d.palm - size * 0.75, z), V(x + s * size * 0.4, d.palm - size * 0.55, z)],
                 [size * 0.22, size * 0.24, size * 0.18], w, col, seg=6, sub=2, gl=gl)


def claw(kit: MeshKit, d: Build, s: int, size: float, col, tip, tip_em=0.6):
    n = "L" if s > 0 else "R"
    x = d.sw * 1.17 * s
    w = {f"hand{n}": 1.0}
    kit.tube([V(x, d.wrist + size * 0.2, 0.01), V(x, d.palm, d.grip_z)], [(size * 0.5, size * 0.5), (size * 0.5, size * 0.7)], w, col, seg=8, sub=3, up=V(0, 0, 1))
    for i in range(4):
        z = d.grip_z + (i - 1.5) * size * 0.42
        kit.spike(V(x, d.palm, z), V(x + s * size * 0.8, d.palm - size * 1.0, z * 1.1), V(x - s * size * 0.2, d.palm - size * 2.1, z * 1.4), size * 0.20, size * 0.18, w, col, tip=tip, tip_em=tip_em)


def cloth(kit: MeshKit, sk: Skeleton, name: str, parent: str, fn, links: int, thick: float, col, glow, em_from=0.95, jag=0.0, seg=10, inner=None, hem_em=0.9, blend_parent=0.10, flip=False):
    """Hanging panel with its own bone chain. fn(u, v): v runs from the anchor to the hem."""
    knots = [fn(0.5, i / links) for i in range(links + 1)]
    sk.chain(name, parent, knots)

    def shaped(u, v):
        if jag and v > 0.6:
            # Ragged hem: pull the edge up in a saw-tooth
            tooth = abs(((u * 3.0 + 0.5) % 1.0) * 2 - 1)
            v = lerp(v, v - jag * tooth, smooth(0.6, 1.0, v))
        return fn(u, v)

    def w(p):
        best, kd, tt = 0, 1e9, 0.0
        for i in range(links):
            a, b = knots[i], knots[i + 1]
            t = clamp((p - a).dot(b - a) / (b - a).length_squared)
            dd = (a.lerp(b, t) - p).length
            if dd < kd - 1e-6:
                best, kd, tt = i, dd, t
        out = {f"{name}{best + 1}": 1.0}
        if tt > 0.6 and best < links - 1:
            m = (tt - 0.6) / 0.8
            out = {f"{name}{best + 1}": 1 - m, f"{name}{best + 2}": m}
        elif tt < 0.4 and best > 0:
            m = (0.4 - tt) / 0.8
            out = {f"{name}{best + 1}": 1 - m, f"{name}{best}": m}
        elif best == 0 and tt < blend_parent * links:
            m = 1 - tt / (blend_parent * links)
            out = {f"{name}1": 1 - m, parent: m}
        return out

    us = [i / seg for i in range(seg + 1)]
    vs = [i / 10 for i in range(10)] + [em_from, em_from + 0.001, 1.0]
    c_of = col if callable(col) else (lambda u, v: col)
    kit.shell(shaped, us, sorted(set(vs)), thick, w, lambda u, v: glow if v > em_from else c_of(u, v), em=lambda u, v: hem_em if v > em_from else 0.0, inner=inner, flip=flip)


def ring_panel(mid, half, y0, y1, r0, r1, flat0=0.8, flat1=1.0, bow=0.0, curve=1.0):
    """Skirt panel around the body axis."""
    def fn(u, v):
        th = mid + (u * 2 - 1) * half
        r = lerp(r0, r1, v ** curve) + 0.02 * v * math.sin(u * 9 + mid * 4)
        return V(r * math.sin(th), lerp(y0, y1, v), r * lerp(flat0, flat1, v) * math.cos(th) + bow * v)
    return fn


def arc_plate(cx, cy, cz, r, s, tilt=0.0, zscale=1.0):
    """Placement for shoulder plates that wrap over the deltoid."""
    def place(x, y, d):
        rr = r + d
        a = x
        return V((cx + rr * math.cos(a) * 0.85 + y * tilt) * s, cy + y + rr * 0.35 * math.cos(a) + d * 0.5, cz + rr * math.sin(a) * zscale)
    return place


SHIELD_HEX = [(0, 0.5), (0.42, 0.34), (0.5, -0.05), (0.30, -0.36), (0, -0.5), (-0.30, -0.36), (-0.5, -0.05), (-0.42, 0.34)]


def pivots(sk: Skeleton, d: Build, tip, base, core, head_y, reach):
    sk.socket("pivot_weapon", "weapon", base)
    sk.socket("pivot_weapon_tip", "weapon", tip)
    sk.socket("pivot_telegraph", "root", V(0, 0.02, reach))
    sk.socket("pivot_core", "chest", core)
    sk.socket("pivot_head", "root", V(0, head_y, 0))


def finish(kit: MeshKit, ground=True, ao=0.6, dist=0.3):
    if ground:
        lo, _ = kit.bounds()
        if lo.y < 0:
            kit.warp(lambda p: V(p.x, max(p.y, 0.0), p.z))
    kit.orient()
    kit.bake_ao(strength=ao, dist=dist, rays=16)


# ---------------------------------------------------------------------------
def wraith_blade():
    """Hooded, legless swordsman. Silhouette: pointed cowl, ragged skirt, long odachi."""
    k, sk = MeshKit(21), Skeleton("wraith_blade")
    glow, robe, robe2, bone, steel = rgb("ff3bd0"), rgb("1d1429"), rgb("33224a"), rgb("8d7f9e"), rgb("3b3150")
    d = Build(hip=1.05, waist=1.15, chest=1.32, shoulder=1.55, neck=1.60, head=1.66, top=2.0, sw=0.20, elbow=1.22, wrist=0.92, palm=0.83)
    humanoid_bones(sk, d, legs=False)
    w = torso_weights(d)
    k.loft([Ring((0, 0.92, 0), 0.10, 0.08), Ring((0, 1.04, 0), 0.115, 0.09), Ring((0, 1.16, 0.004), 0.092, 0.074), Ring((0, 1.32, 0), 0.130, 0.095, p=2.3),
            Ring((0, 1.48, -0.01), 0.165, 0.095, p=2.4), Ring((0, 1.56, -0.01), 0.105, 0.07), Ring((0, 1.60, -0.01), 0.05, 0.05)], w, robe, seg=16)
    # Exposed ribs with a lit cavity behind them
    k.gem(V(0, 1.36, 0.088), 0.045, 0.030, {"chest": 1}, glow, em=1.0, sides=6, axis=V(0, 0, 1))
    for i in range(4):
        y = 1.28 + i * 0.058
        for s in (1, -1):
            k.spike(V(0.115 * s, y + 0.02, 0.045), V(0.095 * s, y + 0.01, 0.135), V(0.014 * s, y - 0.012, 0.128), 0.011, 0.013, {"chest": 1}, bone, seg=6, bulge=0.5)
    # Cowl with a swept peak
    hd = {"head": 1.0}

    def cowl(u, v):
        th = lerp(0.62, TAU - 0.62, u)
        y = lerp(1.60, 2.02, v)
        r = 0.150 * math.sin(clamp(1.02 - v * 0.92) * math.pi * 0.56) ** 0.8 + 0.012
        lean = -0.12 * v * v
        return V(r * math.sin(th), y - 0.05 * (1 - v) * math.cos(th), r * 1.12 * math.cos(th) + 0.02 + lean)

    k.shell(cowl, [i / 20 for i in range(21)], [i / 9 for i in range(10)], 0.014, hd, robe2, inner=rgb("08050c"))
    k.spike(V(0, 1.98, -0.05), V(0, 2.10, -0.10), V(0, 2.08, -0.26), 0.055, 0.045, hd, robe2, seg=8, bulge=0)
    k.loft([Ring((0, 1.62, 0.02), 0.06, 0.06), Ring((0, 1.72, 0.02), 0.098, 0.088), Ring((0, 1.84, 0.01), 0.092, 0.08), Ring((0, 1.92, -0.01), 0.04, 0.04)], hd, rgb("060409"), seg=12)
    for s in (1, -1):  # slanted eyes
        k.spike(V(0.012 * s, 1.742, 0.112), V(0.034 * s, 1.752, 0.112), V(0.068 * s, 1.782, 0.086), 0.011, 0.006, hd, glow, em=1.0, seg=5, up=V(0, 0, 1), bulge=0.9)
    # Mantle with dagger points
    def mantle(u, v):
        th = u * TAU + math.pi
        r = lerp(0.09, 0.30, v ** 0.8)
        tooth = abs(((u * 9) % 1) * 2 - 1)
        return V(r * math.sin(th), 1.60 - 0.20 * v ** 1.6 - 0.12 * tooth * smooth(0.7, 1, v), r * 0.74 * math.cos(th) - 0.012)
    k.shell(mantle, [i / 54 for i in range(55)], [0, 0.2, 0.4, 0.6, 0.75, 0.9, 1], 0.012, lambda p: {"chest": 1.0} if abs(p.x) < 0.17 else {"chest": 0.6, f"arm{'L' if p.x > 0 else 'R'}": 0.4}, robe2, inner=robe, flip=True)
    for s in (1, -1):
        limb_arm(k, d, s, [0.052, 0.040, 0.034, 0.038, 0.027], robe, seg=10)
        n = "L" if s > 0 else "R"
        for i in range(4):  # bandage rings
            y = lerp(1.18, 0.95, i / 3)
            k.tube([V(d.sw * 1.13 * s, y + 0.014, 0.004), V(d.sw * 1.135 * s, y - 0.014, 0.005)], [0.043 - i * 0.002] * 2, {f"fore{n}": 1}, bone, seg=9, sub=1)
        # Drooping sleeve
        cloth(k, sk, f"sleeve_{n}", f"fore{n}", lambda u, v, s=s: V((d.sw * 1.12 + 0.045 * math.cos(u * TAU)) * s, 1.19 - 0.36 * v - 0.07 * v * math.sin(u * TAU), 0.045 * math.sin(u * TAU) - 0.10 * v), 2, 0.008, robe2, glow, seg=10, jag=0.10, blend_parent=0.3)
    fist(k, d, -1, 0.055, robe2)
    claw(k, d, 1, 0.055, robe2, glow)
    # Ragged skirt that tapers into smoke instead of legs
    for i in range(6):
        mid = TAU * (i + 0.5) / 6
        cloth(k, sk, f"robe{i}", "hips", ring_panel(mid, 0.60, 1.10, 0.16 + 0.10 * (i % 2), 0.125, 0.30, curve=0.8, bow=-0.10), 3, 0.010, lambda u, v: robe.lerp(robe2, v), glow, jag=0.16, seg=12, inner=rgb("0c0814"), hem_em=0.55, flip=True)
    for i in range(4):
        a = TAU * i / 4 + 0.4
        k.spike(V(0.07 * math.sin(a), 0.98, 0.06 * math.cos(a)), V(0.10 * math.sin(a), 0.55, 0.08 * math.cos(a) - 0.05), V(0.05 * math.sin(a), 0.10, -0.24), 0.07, 0.05, {f"robe{i}2": 1.0}, robe, tip=glow, tip_em=0.35, seg=7)
    # Odachi
    ow, o = {"weapon": 1.0}, V(-d.sw * 1.18, d.palm - 0.03, 0)
    k.tube([o + V(0, 0, -0.16), o + V(0, 0, 0.18)], [(0.013, 0.018)] * 2, ow, bone, seg=8, sub=2)
    k.gem(o + V(0, 0, 0.19), 0.055, 0.012, ow, steel, em=0, sides=8, axis=V(0, 0, 1))
    path = [o + V(0, 0.16 * (i / 14) ** 2, 0.20 + 1.42 * i / 14) for i in range(15)]
    k.blade(path, [0.058 * (1 - 0.2 * i / 14) if i < 12 else 0.046 * (1 - (i - 11) / 3.2) for i in range(15)], 0.014, V(0, -1, 0), ow, steel, glow)
    pivots(sk, d, path[-1], path[1], V(0, 1.38, 0.16), 2.35, 1.0)
    finish(k)
    return k, sk


# ---------------------------------------------------------------------------
def void_lancer():
    """Slim armoured knight. Silhouette: swept crest, back fins, very long lance."""
    k, sk = MeshKit(22), Skeleton("void_lancer")
    glow, plate, dark, trim, cloth_c = rgb("5a6bff"), rgb("39406e"), rgb("171a30"), rgb("a9b4e8"), rgb("20264d")
    d = Build(hip=1.17, waist=1.30, chest=1.48, shoulder=1.76, neck=1.82, head=1.90, top=2.2, sw=0.235, hw=0.115, elbow=1.42, wrist=1.12, palm=1.02, knee=0.64, ankle=0.11)
    humanoid_bones(sk, d)
    w = torso_weights(d)
    k.loft([Ring((0, 1.06, 0), 0.11, 0.09), Ring((0, 1.16, 0), 0.150, 0.110), Ring((0, 1.30, 0), 0.108, 0.086), Ring((0, 1.48, 0), 0.140, 0.108, p=2.3),
            Ring((0, 1.66, -0.01), 0.180, 0.115, p=2.4), Ring((0, 1.78, -0.01), 0.110, 0.08), Ring((0, 1.84, 0), 0.05, 0.05)], w, dark, seg=16)
    k.loft([Ring((0, 1.80, 0), 0.055), Ring((0, 1.93, 0.01), 0.052)], {"neck": 1}, dark, seg=10, sub=1)
    # Cuirass: keeled breastplate and fauld
    ch = {"chest": 1.0}
    for s in (1, -1):
        k.plate([(0.0, 0.17), (0.75, 0.13), (1.05, 0.0), (0.70, -0.13), (0.0, -0.20)], 0.022,
                lambda x, y, dd, s=s: V((x * 0.172) * s, 1.60 + y, 0.135 - 0.105 * x * x + dd + 0.02 * (1 - x)), ch, plate, rim=trim, bevel=0.90)
        for i in range(3):
            k.plate([(0, 0.05), (0.9, 0.035), (1.0, -0.03), (0.4, -0.065), (0, -0.05)], 0.014,
                    lambda x, y, dd, s=s, i=i: V((x * (0.130 - 0.004 * i)) * s, 1.40 - i * 0.075 + y, 0.112 - 0.075 * x * x + dd), w, plate, rim=dark, bevel=0.88)
    k.gem(V(0, 1.60, 0.168), 0.034, 0.030, ch, glow, em=1, sides=4, axis=V(0, 0, 1), squash=0.7)
    # Helm: wedge face, T-visor glow, tall swept crest
    hd = {"head": 1.0}
    k.loft([Ring((0, 1.88, 0.045), 0.020, 0.030), Ring((0, 1.93, 0.025), 0.072, 0.088), Ring((0, 2.02, 0.012), 0.094, 0.110), Ring((0, 2.11, 0.0), 0.090, 0.104), Ring((0, 2.18, -0.01), 0.055, 0.066), Ring((0, 2.20, -0.01), 0.01, 0.01)], hd, plate, seg=12, sub=3, gl=0.8)
    k.tube([V(-0.080, 2.055, 0.062), V(0, 2.030, 0.126), V(0.080, 2.055, 0.062)], [(0.011, 0.006)] * 3, hd, glow, seg=5, sub=4, em=1, up=V(0, 0, 1))
    k.tube([V(0, 2.035, 0.123), V(0, 1.925, 0.112)], [(0.006, 0.005), (0.004, 0.004)], hd, glow, seg=5, sub=3, em=1, up=V(0, 0, 1))
    for i, (h, b) in enumerate([(0.36, -0.30), (0.26, -0.36), (0.15, -0.36)]):
        k.spike(V(0, 2.13 - i * 0.035, 0.02 - i * 0.05), V(0, 2.26 + h * 0.4 - i * 0.05, -0.02 - i * 0.05), V(0, 2.12 + h, b - i * 0.02), 0.052, 0.016, hd, trim if i == 0 else plate, tip=glow, tip_em=0.5, gl=0.8, up=V(1, 0, 0), flat=True, seg=4)
    for s in (1, -1):
        k.spike(V(0.088 * s, 2.06, 0.0), V(0.14 * s, 2.14, -0.06), V(0.150 * s, 2.32, -0.20), 0.034, 0.012, hd, trim, gl=0.8, flat=True, seg=4)
        # Back fins
        for i in range(3):
            k.spike(V(0.08 * s, 1.72 - i * 0.09, -0.10), V((0.28 + 0.05 * i) * s, 1.86 - i * 0.16, -0.26), V((0.50 - 0.05 * i) * s, 2.10 - i * 0.32, -0.42), 0.052, 0.013, ch, plate, tip=glow, tip_em=0.8, gl=0.8, up=V(0, 0, 1), flat=True, seg=4)
        limb_arm(k, d, s, [0.066, 0.052, 0.045, 0.052, 0.036], dark)
        limb_leg(k, d, s, [0.092, 0.075, 0.056, 0.060, 0.042], dark)
        n = "L" if s > 0 else "R"
        for i in range(2):
            k.plate([(-1.2, 0.02), (-0.5, 0.05), (0, 0.10), (0.5, 0.05), (1.2, 0.02), (0.8, -0.05), (0, -0.08), (-0.8, -0.05)], 0.018,
                    arc_plate(0.205 + 0.018 * i, 1.77 - 0.085 * i, 0, 0.098, s, tilt=0.4), {"chest": 0.4 - 0.3 * i, f"arm{n}": 0.6 + 0.3 * i}, plate, rim=trim, bevel=0.88)
        # Vambrace, greave, sabaton
        fx = d.sw * 1.13 * s
        k.tube([V(fx, 1.40, 0.002), V(fx, 1.36, 0.003), V(fx * 1.02, 1.15, 0.009)], [0.062, 0.066, 0.050], {f"fore{n}": 1}, plate, seg=8, sub=2, gl=0.7)
        k.spike(V(fx + 0.04 * s, 1.24, -0.02), V(fx + 0.09 * s, 1.40, -0.05), V(fx + 0.08 * s, 1.52, -0.11), 0.026, 0.009, {f"fore{n}": 1}, trim, gl=0.8, flat=True, seg=4)
        lx = d.hw * 1.15 * s
        k.tube([V(lx, 0.60, 0.012), V(lx, 0.55, 0.010), V(lx, 0.36, -0.006), V(lx * 1.02, 0.13, -0.014)], [0.070, 0.074, 0.066, 0.052], {f"shin{n}": 1}, plate, seg=8, sub=2, gl=0.7)
        k.plate([(0, 0.13), (0.8, 0.03), (0.4, -0.10), (0, -0.14), (-0.4, -0.10), (-0.8, 0.03)], 0.018, lambda x, y, dd, lx=lx: V(lx + x * 0.065, 0.655 + y, 0.085 - 0.03 * x * x + dd), {f"shin{n}": 0.7, f"thigh{n}": 0.3}, trim, bevel=0.85)
        k.tube([V(lx, 0.05, -0.08), V(lx, 0.07, 0.0), V(lx * 1.04, 0.045, 0.12), V(lx * 1.06, 0.022, 0.23)], [(0.04, 0.04), (0.055, 0.065), (0.050, 0.036), (0.012, 0.010)], {f"foot{n}": 1}, plate, seg=8, sub=3, up=V(0, 1, 0), gl=0.7)
        cloth(k, sk, f"tasset_{n}", "hips", ring_panel(1.45 * s, 0.46, 1.20, 0.74, 0.158, 0.24), 2, 0.014, plate, glow, seg=6, inner=dark, flip=True)
    cloth(k, sk, "sash_F", "hips", ring_panel(0, 0.42, 1.20, 0.42, 0.125, 0.19, 0.95, 1.1), 3, 0.010, cloth_c, glow, seg=8, inner=dark, flip=True)
    for s in (1, -1):
        cloth(k, sk, f"sash_B{'L' if s > 0 else 'R'}", "hips", ring_panel(math.pi - 0.42 * s, 0.40, 1.20, 0.26, 0.130, 0.32, 0.95, 1.2), 3, 0.010, cloth_c, glow, seg=8, inner=dark, flip=True)
    fist(k, d, 1, 0.062, plate, gl=0.6)
    fist(k, d, -1, 0.062, plate, gl=0.6)
    # Lance: counterweight, shaft, vamplate, four-finned head
    lw, o = {"weapon": 1.0}, V(-d.sw * 1.18, d.palm - 0.03, 0)
    k.tube([o + V(0, 0, -0.95), o + V(0, 0, 0.0), o + V(0, 0, 0.95)], [0.016, 0.021, 0.019], lw, dark, seg=8, sub=2, gl=0.8)
    k.spike(o + V(0, 0, -0.93), o + V(0, 0, -1.05), o + V(0, 0, -1.22), 0.034, 0.034, lw, trim, tip=glow, tip_em=0.8, seg=6, flat=True)
    k.loft([Ring(o + V(0, 0, 0.22), 0.022), Ring(o + V(0, 0, 0.27), 0.095), Ring(o + V(0, 0, 0.30), 0.10), Ring(o + V(0, 0, 0.46), 0.03)], lw, plate, seg=10, sub=2, frame="path", gl=0.8)
    for z in (0.55, 0.62, 0.90):
        k.tube([o + V(0, 0, z), o + V(0, 0, z + 0.03)], [0.028, 0.028], lw, glow, seg=8, sub=1, em=0.9)
    k.spike(o + V(0, 0, 0.93), o + V(0, 0, 1.25), o + V(0, 0, 1.85), 0.050, 0.050, lw, trim, tip=trim, gl=0.95, seg=4, steps=6, flat=True, bulge=0.2)
    for i in range(4):
        a = TAU * i / 4 + math.pi / 4
        n = V(math.cos(a), math.sin(a), 0)
        k.spike(o + n * 0.03 + V(0, 0, 0.98), o + n * 0.13 + V(0, 0, 0.98), o + n * 0.10 + V(0, 0, 0.72), 0.040, 0.010, lw, plate, tip=glow, tip_em=0.9, gl=0.8, seg=4, up=V(0, 0, 1), flat=True)
    k.gem(o + V(0, 0, 1.05), 0.034, 0.07, lw, glow, em=1, sides=6, axis=V(0, 0, 1))
    pivots(sk, d, o + V(0, 0, 1.85), o + V(0, 0, 0.6), V(0, 1.60, 0.22), 2.72, 1.6)
    finish(k)
    return k, sk


# ---------------------------------------------------------------------------
def cinder_hound():
    """Quadruped. Silhouette: low shoulders, ember mane, forward-swept horns, long tail."""
    k, sk = MeshKit(23), Skeleton("cinder_hound")
    glow, hide, hide2, horn, hot = rgb("ff5a12"), rgb("241816"), rgb("3a2622"), rgb("6d5a50"), rgb("ffb13b")
    sk.add("root", None, V(0, 0, 0), V(0, 0.12, 0))
    sk.add("hips", "root", V(0, 0.92, -0.48), V(0, 0.93, -0.30))
    sk.add("spine", "hips", V(0, 0.94, -0.28), V(0, 0.96, 0.02))
    sk.add("chest", "spine", V(0, 0.96, 0.04), V(0, 0.98, 0.34))
    sk.add("neck", "chest", V(0, 1.02, 0.40), V(0, 1.18, 0.60))
    sk.add("head", "neck", V(0, 1.19, 0.62), V(0, 1.17, 0.94))
    sk.add("jaw", "head", V(0, 1.12, 0.68), V(0, 1.04, 0.92))
    for s, n in ((1, "L"), (-1, "R")):
        sk.add(f"arm{n}", "chest", V(0.19 * s, 0.90, 0.30), V(0.21 * s, 0.54, 0.22))
        sk.add(f"fore{n}", f"arm{n}", V(0.21 * s, 0.54, 0.22), V(0.21 * s, 0.13, 0.30))
        sk.add(f"hand{n}", f"fore{n}", V(0.21 * s, 0.13, 0.30), V(0.21 * s, 0.03, 0.42))
        sk.add(f"thigh{n}", "hips", V(0.16 * s, 0.86, -0.46), V(0.19 * s, 0.50, -0.34))
        sk.add(f"shin{n}", f"thigh{n}", V(0.19 * s, 0.50, -0.34), V(0.19 * s, 0.28, -0.66))
        sk.add(f"foot{n}", f"shin{n}", V(0.19 * s, 0.28, -0.66), V(0.19 * s, 0.03, -0.50))
    tail = [V(0, 0.96, -0.56), V(0, 1.02, -0.78), V(0, 1.14, -0.98), V(0, 1.32, -1.12), V(0, 1.54, -1.16)]
    sk.chain("tail", "hips", tail)

    def body(p):
        a, b = smooth(-0.40, -0.18, p.z), smooth(-0.06, 0.14, p.z)
        c = smooth(0.40, 0.54, p.z) * smooth(0.92, 1.02, p.y)
        return {"hips": 1 - a, "spine": a * (1 - b), "chest": a * b * (1 - c), "neck": a * b * c + 1e-6}

    k.tube([V(0, 0.93, -0.66), V(0, 0.93, -0.56), V(0, 0.90, -0.36), V(0, 0.90, -0.10), V(0, 0.90, 0.16), V(0, 0.95, 0.38), V(0, 1.06, 0.52), V(0, 1.17, 0.66)],
           [(0.06, 0.07), (0.135, 0.15), (0.150, 0.165), (0.130, 0.145), (0.185, 0.225), (0.185, 0.225), (0.125, 0.150), (0.095, 0.105)], body, hide, seg=14, sub=3, up=V(0, 1, 0))
    # Head
    hd = {"head": 1.0}
    k.tube([V(0, 1.18, 0.58), V(0, 1.195, 0.68), V(0, 1.175, 0.80), V(0, 1.135, 0.93), V(0, 1.115, 1.02)], [(0.085, 0.09), (0.112, 0.098), (0.080, 0.066), (0.054, 0.046), (0.030, 0.028)], hd, hide2, seg=12, sub=3, up=V(0, 1, 0))
    k.tube([V(0, 1.115, 0.66), V(0, 1.075, 0.80), V(0, 1.050, 0.95)], [(0.066, 0.028), (0.050, 0.022), (0.022, 0.012)], {"jaw": 1}, hide, seg=8, sub=3, up=V(0, 1, 0))
    k.tube([V(0, 1.108, 0.70), V(0, 1.095, 0.92)], [(0.040, 0.018), (0.022, 0.010)], {"jaw": 0.5, "head": 0.5}, glow, seg=6, sub=2, em=1, up=V(0, 1, 0))
    for s in (1, -1):
        k.spike(V(0.045 * s, 1.215, 0.775), V(0.068 * s, 1.235, 0.745), V(0.094 * s, 1.260, 0.690), 0.018, 0.010, hd, hot, em=1, seg=5, up=V(0, 1, 0), bulge=0.7)
        k.spike(V(0.075 * s, 1.265, 0.64), V(0.20 * s, 1.40, 0.56), V(0.17 * s, 1.52, 0.86), 0.040, 0.036, hd, horn, tip=glow, tip_em=0.6, gl=0.6, steps=8, seg=7)
        k.spike(V(0.095 * s, 1.21, 0.62), V(0.20 * s, 1.24, 0.52), V(0.25 * s, 1.20, 0.38), 0.036, 0.014, hd, hide2, tip=hide, seg=6)
        for i in range(3):
            k.spike(V(0.036 * s, 1.108 + 0.006 * i, 0.94 - 0.055 * i), V(0.038 * s, 1.085, 0.945 - 0.055 * i), V(0.034 * s, 1.056 + 0.008 * i, 0.95 - 0.055 * i), 0.009, 0.008, hd, rgb("d9c8b4"), seg=5, steps=3, bulge=0)
        n = "L" if s > 0 else "R"
        fl = hinge(f"arm{n}", f"fore{n}", V(0.21 * s, 0.54, 0.22), V(0, -1, 0), 0.05)
        k.tube([V(0.10 * s, 0.98, 0.26), V(0.175 * s, 0.86, 0.30), V(0.205 * s, 0.70, 0.25), V(0.21 * s, 0.54, 0.22), V(0.21 * s, 0.34, 0.26), V(0.21 * s, 0.13, 0.30)],
               [(0.10, 0.12), (0.110, 0.135), (0.082, 0.10), (0.056, 0.064), (0.048, 0.052), (0.044, 0.046)], fl, hide, seg=11, sub=3, up=V(0, 0, 1))
        hl = lambda p, n=n, s=s: {f"thigh{n}": 1.0} if p.y > 0.55 else ({f"thigh{n}": smooth(0.42, 0.55, p.y), f"shin{n}": 1.001 - smooth(0.42, 0.55, p.y)} if p.z > -0.60 else {f"shin{n}": 1.0})  # noqa: E731
        k.tube([V(0.08 * s, 0.98, -0.48), V(0.145 * s, 0.86, -0.46), V(0.180 * s, 0.68, -0.40), V(0.19 * s, 0.50, -0.36), V(0.19 * s, 0.39, -0.50), V(0.19 * s, 0.28, -0.66)],
               [(0.09, 0.11), (0.115, 0.150), (0.092, 0.115), (0.060, 0.068), (0.046, 0.050), (0.038, 0.042)], hl, hide, seg=11, sub=3, up=V(1, 0, 0))
        k.tube([V(0.19 * s, 0.30, -0.67), V(0.19 * s, 0.17, -0.60), V(0.19 * s, 0.06, -0.54)], [0.042, 0.036, 0.042], {f"foot{n}": 1}, hide, seg=9, sub=2, up=V(1, 0, 0))
        for fz, bone in ((0.36, f"hand{n}"), (-0.48, f"foot{n}")):
            x = (0.21 if fz > 0 else 0.19) * s
            k.tube([V(x, 0.07, fz - 0.10), V(x, 0.06, fz), V(x, 0.035, fz + 0.10)], [(0.045, 0.045), (0.066, 0.052), (0.050, 0.030)], {bone: 1}, hide2, seg=9, sub=2, up=V(0, 1, 0))
            for j in (-1, 0, 1):
                k.spike(V(x + j * 0.032, 0.042, fz + 0.08), V(x + j * 0.040, 0.055, fz + 0.14), V(x + j * 0.044, 0.004, fz + 0.19), 0.014, 0.013, {bone: 1}, horn, tip=glow, tip_em=0.8, seg=5)
            k.tube([V(x, 0.16, fz - 0.06), V(x, 0.185, fz - 0.065)], [0.052, 0.052], {(f"fore{n}" if fz > 0 else bone): 1}, glow, seg=9, sub=1, em=0.8)
        # Ember fissures along the flank
        for pts in ([(0.150, 0.98, -0.42), (0.150, 0.90, -0.28), (0.128, 0.96, -0.12)], [(0.140, 0.86, -0.06), (0.186, 0.94, 0.10), (0.180, 0.84, 0.24)], [(0.120, 1.02, -0.10), (0.165, 1.02, 0.06), (0.168, 1.06, 0.22)]):
            k.tube([V(x * s, y, z) for x, y, z in pts], [(0.012, 0.010), (0.016, 0.012), (0.003, 0.003)], body, glow, seg=5, sub=4, em=1, up=V(s, 0, 0))
    # Flaming mane along the spine
    for i in range(16):
        t = i / 15
        z = lerp(0.60, -0.42, t)
        y = lerp(1.24, 1.08, smooth(0, 0.35, t))
        for s in ((0,) if i % 2 else (-1, 1)):
            j = k.rng.uniform(-1, 1)
            ln = lerp(0.32, 0.13, t) * (1 + 0.2 * j)
            k.spike(V(0.055 * s, y - 0.05, z), V(0.10 * s, y + ln * 0.55, z - ln * 0.35), V(0.075 * s + 0.02 * j, y + ln * 0.85, z - ln * 1.25), 0.040, 0.024, body, hide2, tip=glow if i % 3 else hot, tip_em=0.95, steps=6, seg=6)
    k.gem(V(0, 0.90, 0.60), 0.045, 0.030, {"chest": 1}, glow, em=1, sides=6, axis=V(0, -0.2, 1))
    # Tail
    def tw(p):
        best = min(range(4), key=lambda i: ((tail[i] + tail[i + 1]) / 2 - p).length)
        return {f"tail{best + 1}": 1.0}
    k.tube(tail, [0.050, 0.040, 0.034, 0.026, 0.004], tw, hide, seg=8, sub=4)
    for i in range(7):
        t = 0.45 + 0.55 * i / 6
        idx = min(int(t * 4), 3)
        p = tail[idx].lerp(tail[idx + 1], t * 4 - idx)
        a = i * 2.4
        k.spike(p, p + V(0.07 * math.cos(a), 0.10, 0.05 * math.sin(a) - 0.03), p + V(0.05 * math.cos(a), 0.24, 0.04 * math.sin(a) - 0.06), 0.026, 0.020, {f"tail{idx + 1}": 1}, hide2, tip=hot, tip_em=1.0, seg=5)
    sk.socket("pivot_weapon", "head", V(0, 1.12, 0.80))
    sk.socket("pivot_weapon_tip", "head", V(0, 1.12, 1.05))
    sk.socket("pivot_telegraph", "root", V(0, 0.02, 0.9))
    sk.socket("pivot_core", "chest", V(0, 0.92, 0.72))
    sk.socket("pivot_head", "root", V(0, 1.85, 0.2))
    finish(k)
    return k, sk


# ---------------------------------------------------------------------------
def tide_warden():
    """Fortress in armour. Silhouette: dome helm, enormous shield, anchor maul."""
    k, sk = MeshKit(24), Skeleton("tide_warden")
    glow, plate, dark, trim, cloth_c = rgb("16e0cf"), rgb("1f4d58"), rgb("0e2127"), rgb("b4a57a"), rgb("143a45")
    d = Build(hip=1.10, waist=1.24, chest=1.46, shoulder=1.98, neck=2.02, head=2.08, top=2.45, sw=0.42, hw=0.20, elbow=1.52, wrist=1.12, palm=0.98, knee=0.60, ankle=0.14, grip_z=0.05)
    humanoid_bones(sk, d)
    w = torso_weights(d)
    k.loft([Ring((0, 0.98, 0), 0.20, 0.17), Ring((0, 1.10, 0), 0.26, 0.21, p=2.4), Ring((0, 1.26, 0.01), 0.25, 0.21, p=2.4), Ring((0, 1.48, 0.01), 0.30, 0.25, p=2.6),
            Ring((0, 1.78, 0), 0.36, 0.27, p=2.8), Ring((0, 1.98, -0.02), 0.28, 0.21, p=2.4), Ring((0, 2.08, -0.02), 0.13, 0.12)], w, dark, seg=18)
    ch = {"chest": 1.0}
    # Barrel cuirass bands
    for i, (y, a, b) in enumerate([(1.82, 0.385, 0.290), (1.64, 0.360, 0.285), (1.47, 0.325, 0.265)]):
        k.loft([Ring((0, y - 0.085, 0), a - 0.03, b - 0.03, p=2.6), Ring((0, y - 0.07, 0), a, b, p=2.6), Ring((0, y + 0.05, 0), a - 0.004, b - 0.004, p=2.6), Ring((0, y + 0.075, 0), a - 0.03, b - 0.03, p=2.6)], ch if i < 2 else w, plate, seg=22, sub=2, gl=0.6)
    for r, e, c in ((0.115, 0.0, trim), (0.088, 1.0, glow)):
        k.gem(V(0, 1.72, 0.285), r, 0.050 if e else 0.028, ch, c, em=e, sides=8, axis=V(0, 0, 1))
    k.loft([Ring((0, 1.055, 0), 0.285, 0.235, p=2.4), Ring((0, 1.07, 0), 0.30, 0.25, p=2.4), Ring((0, 1.15, 0), 0.30, 0.25, p=2.4), Ring((0, 1.165, 0), 0.28, 0.23, p=2.4)], {"hips": 1}, trim, seg=20, sub=1, gl=0.7)
    # Dome helm with glowing slit and coral crest
    hd = {"head": 1.0}
    k.loft([Ring((0, 2.02, 0.02), 0.150, 0.155), Ring((0, 2.10, 0.02), 0.172, 0.178), Ring((0, 2.25, 0.02), 0.165, 0.172), Ring((0, 2.38, 0.01), 0.110, 0.115), Ring((0, 2.43, 0.0), 0.02, 0.02)], hd, plate, seg=16, sub=3, gl=0.8)
    k.loft([Ring((0, 2.03, 0.02), 0.170, 0.175), Ring((0, 2.045, 0.02), 0.190, 0.195), Ring((0, 2.075, 0.02), 0.190, 0.195), Ring((0, 2.09, 0.02), 0.172, 0.178)], hd, trim, seg=18, sub=1, gl=0.7)
    k.tube([V(-0.115, 2.205, 0.150), V(0, 2.190, 0.202), V(0.115, 2.205, 0.150)], [(0.022, 0.008)] * 3, hd, glow, seg=6, sub=4, em=1, up=V(0, 0, 1))
    for i in range(3):
        k.tube([V((i - 1) * 0.055, 2.165, 0.198 - 0.012 * abs(i - 1)), V((i - 1) * 0.050, 2.095, 0.202 - 0.012 * abs(i - 1))], [(0.009, 0.006)] * 2, hd, glow, seg=5, sub=1, em=0.8, up=V(0, 0, 1))
    for i in range(7):
        a = (i - 3) * 0.42
        p = V(0, 2.26 + 0.155 * math.cos(a) * 0.95, 0.01 - 0.165 * math.sin(a))
        k.spike(p, p + V(0, 0.09 * math.cos(a) + 0.03, -0.10 * math.sin(a) - 0.03), p + V(0, 0.20 * math.cos(a) + 0.03, -0.20 * math.sin(a) - 0.09), 0.040, 0.014, hd, cloth_c, tip=glow, tip_em=0.8, up=V(1, 0, 0), flat=True, seg=4)
    for s in (1, -1):
        n = "L" if s > 0 else "R"
        limb_arm(k, d, s, [0.135, 0.115, 0.095, 0.110, 0.080], dark, seg=14)
        limb_leg(k, d, s, [0.165, 0.145, 0.110, 0.120, 0.090], dark, seg=14)
        # Layered shell pauldrons with a wave crest
        for i in range(3):
            k.plate([(-1.35, 0.03), (-0.7, 0.10), (0, 0.15), (0.7, 0.10), (1.35, 0.03), (1.0, -0.09), (0, -0.15), (-1.0, -0.09)], 0.040,
                    arc_plate(0.40 + 0.030 * i, 1.99 - 0.15 * i, 0, 0.215 - 0.012 * i, s, tilt=0.35), {"chest": 0.45, f"arm{n}": 0.55} if i == 0 else {f"arm{n}": 1}, plate, rim=trim, bevel=0.88)
        for i in range(3):
            k.spike(V((0.40 + 0.06 * i) * s, 2.13 - 0.03 * i, -0.08 + 0.07 * i), V((0.50 + 0.08 * i) * s, 2.30 - 0.03 * i, -0.10 + 0.07 * i), V((0.44 + 0.10 * i) * s, 2.44 - 0.09 * i, -0.18 + 0.07 * i), 0.050, 0.020, {"chest": 0.45, f"arm{n}": 0.55}, cloth_c, tip=glow, tip_em=0.9, flat=True, seg=4)
        fx = d.sw * 1.13 * s
        k.tube([V(fx, 1.50, 0.0), V(fx, 1.44, 0.002), V(fx * 1.015, 1.16, 0.008), V(fx * 1.018, 1.13, 0.008)], [0.125, 0.140, 0.118, 0.100], {f"fore{n}": 1}, plate, seg=10, sub=2, gl=0.6)
        k.tube([V(fx, 1.445, 0.002), V(fx, 1.415, 0.003)], [0.1435, 0.1425], {f"fore{n}": 1}, trim, seg=12, sub=1, gl=0.7)
        lx = d.hw * 1.15 * s
        k.tube([V(lx, 0.60, 0.012), V(lx, 0.54, 0.010), V(lx, 0.34, -0.004), V(lx * 1.02, 0.14, -0.012)], [0.135, 0.150, 0.135, 0.125], {f"shin{n}": 1}, plate, seg=10, sub=2, gl=0.6)
        k.gem(V(lx, 0.62, 0.135), 0.070, 0.040, {f"shin{n}": 0.6, f"thigh{n}": 0.4}, trim, em=0, sides=6, axis=V(0, 0, 1))
        k.tube([V(lx, 0.07, -0.15), V(lx, 0.10, 0.0), V(lx * 1.03, 0.07, 0.18), V(lx * 1.04, 0.045, 0.30)], [(0.09, 0.07), (0.125, 0.10), (0.125, 0.07), (0.080, 0.035)], {f"foot{n}": 1}, plate, seg=10, sub=3, up=V(0, 1, 0), gl=0.6)
        cloth(k, sk, f"tasset_{n}", "hips", ring_panel(1.35 * s, 0.62, 1.14, 0.62, 0.30, 0.42), 2, 0.026, plate, glow, seg=8, inner=dark, flip=True)
    cloth(k, sk, "tabard_F", "hips", ring_panel(0, 0.52, 1.10, 0.34, 0.255, 0.33, 0.95, 1.05), 3, 0.016, cloth_c, glow, seg=8, inner=dark, flip=True)
    cloth(k, sk, "tabard_B", "hips", ring_panel(math.pi, 0.80, 1.10, 0.26, 0.265, 0.42, 0.95, 1.1), 3, 0.016, cloth_c, glow, seg=10, inner=dark, flip=True)
    fist(k, d, 1, 0.115, plate, gl=0.5)
    fist(k, d, -1, 0.115, plate, gl=0.5)
    # Tower shield on the left forearm
    sx = d.sw * 1.17 + 0.24
    sw = {"shield": 1.0}
    sk.add("shield", "handL", V(sx - 0.10, 1.10, 0.06), V(sx + 0.05, 1.10, 0.06))
    def shield(scale, lift):
        return lambda x, y, dd: V(sx + lift + dd - 0.30 * x * x * scale, 1.12 + y * 1.75 * scale, 0.10 + x * 1.15 * scale)
    k.plate(SHIELD_HEX, 0.060, shield(1.0, 0.0), sw, plate, rim=trim, bevel=0.90, gl=0.7)
    k.plate(SHIELD_HEX, 0.035, shield(0.66, 0.045), sw, cloth_c, rim=glow, rim_em=0.85, bevel=0.93, gl=0.7)
    k.gem(V(sx + 0.075, 1.14, 0.10), 0.105, 0.075, sw, glow, em=1, sides=6, axis=V(1, 0, 0))
    for a in (0.6, 1.57, 2.54, 3.9, 5.5):
        c, s_ = math.cos(a), math.sin(a)
        k.spike(V(sx + 0.05, 1.14 + s_ * 0.13, 0.10 + c * 0.10), V(sx + 0.075, 1.14 + s_ * 0.34, 0.10 + c * 0.24 + 0.05), V(sx + 0.03, 1.14 + s_ * 0.55, 0.10 + c * 0.30), 0.026, 0.014, sw, trim, up=V(1, 0, 0), flat=True, seg=4, gl=0.8)
    # Anchor maul
    aw, o = {"weapon": 1.0}, V(-d.sw * 1.18, d.palm - 0.05, 0)
    k.tube([o + V(0, 0, -0.45), o + V(0, 0, 0.5), o + V(0, 0, 1.30)], [0.030, 0.034, 0.034], aw, dark, seg=8, sub=2, gl=0.7)
    k.gem(o + V(0, 0, -0.47), 0.06, 0.07, aw, trim, em=0, sides=6, axis=V(0, 0, 1))
    k.box(o + V(0, 0, 1.24), V(0.20, 0.44, 0.26), aw, plate, bevel=0.035, gl=0.7)
    for s in (1, -1):
        k.box(o + V(0, 0.245 * s, 1.24), V(0.26, 0.08, 0.32), aw, trim, bevel=0.02, gl=0.8)
        k.spike(o + V(0, 0.27 * s, 1.24), o + V(0, 0.50 * s, 1.26), o + V(0, 0.52 * s, 0.94), 0.070, 0.050, aw, plate, tip=glow, tip_em=0.9, flat=True, seg=4, gl=0.8)
        k.gem(o + V(0.105 * s, 0, 1.24), 0.075, 0.030, aw, glow, em=1, sides=6, axis=V(1, 0, 0))
    k.spike(o + V(0, 0, 1.34), o + V(0, 0, 1.45), o + V(0, 0, 1.62), 0.06, 0.06, aw, trim, flat=True, seg=4, gl=0.8)
    pivots(sk, d, o + V(0, 0, 1.62), o + V(0, 0, 0.9), V(0, 1.72, 0.42), 2.92, 1.4)
    finish(k, dist=0.45)
    return k, sk


# ---------------------------------------------------------------------------
def ruin_sovereign():
    """Final boss. Silhouette: floating halo of broken blades, split cape, colossal greatsword."""
    k, sk = MeshKit(25), Skeleton("ruin_sovereign")
    glow, plate, dark, gold, cape = rgb("ff1f3d"), rgb("2b2130"), rgb("120d14"), rgb("c39345"), rgb("4a0f1c")
    d = Build(hip=1.86, waist=2.06, chest=2.36, shoulder=2.88, neck=2.96, head=3.06, top=3.55, sw=0.44, hw=0.19, elbow=2.34, wrist=1.84, palm=1.68, knee=1.02, ankle=0.18, grip_z=0.05)
    humanoid_bones(sk, d)
    w = torso_weights(d)
    k.loft([Ring((0, 1.70, 0), 0.17, 0.14), Ring((0, 1.84, 0), 0.235, 0.18, p=2.3), Ring((0, 2.06, 0.01), 0.175, 0.145), Ring((0, 2.34, 0.01), 0.24, 0.19, p=2.4),
            Ring((0, 2.68, 0), 0.33, 0.22, p=2.6), Ring((0, 2.88, -0.02), 0.25, 0.16), Ring((0, 3.0, -0.01), 0.09, 0.09)], w, dark, seg=18)
    k.loft([Ring((0, 2.92, 0), 0.095), Ring((0, 3.12, 0.015), 0.085)], {"neck": 1}, dark, seg=10, sub=1)
    ch = {"chest": 1.0}
    # Hollow chest: burning core caged by golden ribs
    k.gem(V(0, 2.58, 0.200), 0.120, 0.085, ch, glow, em=1.0, sides=6, axis=V(0, 0, 1))
    for i in range(5):
        y = 2.40 + i * 0.092
        r = 0.255 + 0.020 * i
        for s in (1, -1):
            k.spike(V(r * s, y + 0.05, 0.09), V(r * 0.86 * s, y + 0.03, 0.315), V(0.035 * s, y - 0.02, 0.285), 0.026, 0.024, ch, gold if i % 2 == 0 else plate, seg=6, gl=0.9, bulge=0.4)
    k.plate([(0, 0.12), (0.10, 0.02), (0.04, -0.16), (0, -0.22), (-0.04, -0.16), (-0.10, 0.02)], 0.04, lambda x, y, dd: V(x, 2.86 + y, 0.215 - y * 0.20 + dd), ch, gold, bevel=0.85, gl=0.9)
    for i in range(3):
        k.loft([Ring((0, 2.10 + i * 0.09, 0.005), 0.195 + i * 0.012, 0.165 + i * 0.008), Ring((0, 2.12 + i * 0.09, 0.005), 0.212 + i * 0.012, 0.180 + i * 0.008), Ring((0, 2.165 + i * 0.09, 0.005), 0.205 + i * 0.012, 0.172 + i * 0.008)], w, plate, seg=16, sub=1, gl=0.7)
    # Mask, crown
    hd = {"head": 1.0}
    k.loft([Ring((0, 3.03, 0.075), 0.020, 0.030), Ring((0, 3.11, 0.045), 0.078, 0.100), Ring((0, 3.24, 0.02), 0.112, 0.130), Ring((0, 3.38, 0.0), 0.115, 0.130), Ring((0, 3.49, -0.01), 0.075, 0.085), Ring((0, 3.53, -0.01), 0.01, 0.01)], hd, plate, seg=14, sub=3, gl=0.8)
    k.plate([(0, 0.18), (0.07, 0.10), (0.085, -0.02), (0.035, -0.17), (0, -0.21), (-0.035, -0.17), (-0.085, -0.02), (-0.07, 0.10)], 0.03, lambda x, y, dd: V(x, 3.27 + y, 0.160 - 6.0 * x * x - 0.10 * max(0, y) + dd), hd, gold, bevel=0.9, gl=0.9)
    for s in (1, -1):
        k.spike(V(0.016 * s, 3.265, 0.176), V(0.042 * s, 3.280, 0.176), V(0.086 * s, 3.325, 0.130), 0.015, 0.012, hd, glow, em=1, seg=5, up=V(0, 0, 1), bulge=0.8)
        for i in range(4):
            a = 0.35 + i * 0.55
            p = V(0.110 * math.sin(a) * s, 3.42, 0.125 * math.cos(a) - 0.01)
            out = V(math.sin(a) * s, 0, math.cos(a))
            k.spike(p, p + out * 0.10 + V(0, 0.10, 0), p + out * (0.12 + 0.03 * i) + V(0, 0.40 - 0.05 * i, -0.05), 0.036, 0.020, hd, gold, tip=glow, tip_em=0.35, gl=0.9, flat=True, seg=4)
    k.spike(V(0, 3.44, 0.115), V(0, 3.56, 0.18), V(0, 3.92, 0.10), 0.040, 0.022, hd, gold, tip=glow, tip_em=0.4, gl=0.9, flat=True, seg=4)
    # Halo of nine broken blades, on its own bone so the game can spin it
    hc = V(0, 3.02, -0.42)
    sk.add("halo", "chest", hc, hc + V(0, 0, -0.2))
    hw = {"halo": 1.0}
    for i in range(9):
        a = TAU * i / 9 + 0.17
        n = V(math.sin(a), math.cos(a), 0)
        ln = 0.98 if i % 3 == 0 else 0.72
        k.spike(hc + n * 0.46, hc + n * (0.46 + ln * 0.5), hc + n * (0.46 + ln), 0.078, 0.024, hw, plate, tip=gold, gl=0.9, flat=True, seg=4, up=V(0, 0, 1), bulge=0.7)
        k.spike(hc + n * 0.50 + V(0, 0, -0.004), hc + n * (0.46 + ln * 0.4), hc + n * (0.46 + ln * 0.75), 0.018, 0.034, hw, glow, em=1, flat=True, seg=4, up=V(0, 0, 1), bulge=0.5)
    for i in range(3):
        a0 = TAU * i / 3 + 0.25
        pts = [hc + V(math.sin(a0 + 1.55 * j / 5), math.cos(a0 + 1.55 * j / 5), 0) * 0.42 for j in range(6)]
        k.tube(pts, [(0.012, 0.018)] * 6, hw, glow, seg=5, sub=3, em=1, up=V(0, 0, 1))
    for s in (1, -1):
        n = "L" if s > 0 else "R"
        limb_arm(k, d, s, [0.115, 0.092, 0.076, 0.088, 0.060], dark, seg=12)
        limb_leg(k, d, s, [0.145, 0.120, 0.088, 0.096, 0.068], dark, seg=12)
        for i in range(3):
            k.plate([(-1.35, 0.0), (-0.7, 0.06), (0, 0.20 - 0.04 * i), (0.7, 0.06), (1.35, 0.0), (0.9, -0.10), (0, -0.15), (-0.9, -0.10)], 0.036,
                    arc_plate(0.40 + 0.036 * i, 2.92 - 0.14 * i, 0, 0.205 - 0.012 * i, s, tilt=0.6), {"chest": 0.5, f"arm{n}": 0.5} if i == 0 else {f"arm{n}": 1}, plate, rim=gold, bevel=0.90)
        for i in range(3):
            k.spike(V((0.44 + 0.07 * i) * s, 3.04 - 0.05 * i, -0.02), V((0.62 + 0.08 * i) * s, 3.22 - 0.06 * i, -0.04), V((0.66 + 0.17 * i) * s, 3.58 - 0.17 * i, -0.12), 0.060, 0.024, {"chest": 0.5, f"arm{n}": 0.5}, plate, tip=glow, tip_em=0.6, gl=0.8, flat=True, seg=4)
        fx = d.sw * 1.13 * s
        k.tube([V(fx, 2.34, 0), V(fx, 2.26, 0.002), V(fx * 1.015, 1.90, 0.008)], [0.100, 0.114, 0.086], {f"fore{n}": 1}, plate, seg=8, sub=2, gl=0.7)
        for i in range(3):
            k.spike(V(fx + 0.08 * s, 1.98 + 0.11 * i, -0.02), V(fx + 0.17 * s, 2.08 + 0.11 * i, -0.05), V(fx + 0.18 * s, 2.24 + 0.12 * i, -0.12), 0.030, 0.014, {f"fore{n}": 1}, gold, gl=0.9, flat=True, seg=4)
        lx = d.hw * 1.15 * s
        k.tube([V(lx, 1.00, 0.012), V(lx, 0.92, 0.010), V(lx, 0.60, -0.004), V(lx * 1.02, 0.20, -0.014)], [0.112, 0.124, 0.110, 0.086], {f"shin{n}": 1}, plate, seg=8, sub=2, gl=0.7)
        k.plate([(0, 0.24), (0.8, 0.05), (0.45, -0.16), (0, -0.24), (-0.45, -0.16), (-0.8, 0.05)], 0.035, lambda x, y, dd, lx=lx: V(lx + x * 0.11, 1.05 + y, 0.138 - 0.05 * x * x + dd), {f"shin{n}": 0.65, f"thigh{n}": 0.35}, gold, bevel=0.85, gl=0.9)
        k.tube([V(lx, 0.08, -0.14), V(lx, 0.12, 0.0), V(lx * 1.04, 0.075, 0.20), V(lx * 1.06, 0.030, 0.40)], [(0.065, 0.06), (0.090, 0.10), (0.080, 0.06), (0.018, 0.014)], {f"foot{n}": 1}, plate, seg=8, sub=3, up=V(0, 1, 0), gl=0.7)
        cloth(k, sk, f"tasset_{n}", "hips", ring_panel(1.30 * s, 0.55, 1.92, 1.10, 0.245, 0.40), 2, 0.026, plate, glow, seg=8, inner=dark, flip=True)
    cloth(k, sk, "tabard", "hips", ring_panel(0, 0.42, 1.90, 0.66, 0.205, 0.30, 0.95, 1.05), 3, 0.016, cape, glow, seg=8, inner=dark, jag=0.08, flip=True)
    # Split cape from the shoulders
    for i, (x0, x1) in enumerate([(-0.46, -0.15), (-0.16, 0.16), (0.15, 0.46)]):
        spread = 1.55
        def sheet(u, v, x0=x0, x1=x1):
            x = lerp(x0, x1, u)
            return V(x * lerp(1, spread, v), 2.90 - 2.62 * v + 0.05 * math.cos(x * 6), -0.20 - 0.16 * math.sin(min(v * 1.6, 1) * math.pi / 2) - 0.34 * v * v + 0.030 * math.sin(x * 22) * v)
        cloth(k, sk, f"cape{i}_", "chest", sheet, 5, 0.020, lambda u, v: cape.lerp(dark, 0.55 * (1 - v)), glow, seg=12, jag=0.12, inner=dark, hem_em=0.8, blend_parent=0.06)
    fist(k, d, 1, 0.095, plate, gl=0.5)
    fist(k, d, -1, 0.095, plate, gl=0.5)
    # Greatsword: broken slab with a burning channel
    gw, o = {"weapon": 1.0}, V(-d.sw * 1.18, d.palm - 0.05, 0)
    k.tube([o + V(0, 0, -0.55), o + V(0, 0, 0.0), o + V(0, 0, 0.35)], [0.030, 0.032, 0.034], gw, dark, seg=8, sub=2)
    k.gem(o + V(0, 0, -0.58), 0.065, 0.09, gw, glow, em=1, sides=5, axis=V(0, 0, 1))
    for s in (1, -1):
        k.spike(o + V(0, 0, 0.36), o + V(0, 0.22 * s, 0.30), o + V(0, 0.46 * s, 0.55), 0.060, 0.040, gw, gold, tip=gold, gl=0.9, flat=True, seg=4)
        k.spike(o + V(0, 0, 0.40), o + V(0, 0.18 * s, 0.44), o + V(0, 0.25 * s, 0.74), 0.040, 0.030, gw, plate, tip=glow, tip_em=0.6, flat=True, seg=4)
    k.gem(o + V(0, 0, 0.40), 0.085, 0.075, gw, glow, em=1, sides=6, axis=V(1, 0, 0))
    widths = [0.20, 0.23, 0.205, 0.235, 0.21, 0.24, 0.215, 0.235, 0.20, 0.21, 0.15, 0.08, 0.01]
    path = [o + V(0, 0, 0.45 + 2.55 * i / 12) for i in range(13)]
    k.blade(path, widths, 0.055, V(0, -1, 0), gw, plate, glow)
    for i in range(3, 11, 2):
        k.spike(path[i] + V(0, 0.05, 0), path[i] + V(0, 0.15, -0.02), path[i] + V(0, 0.20, -0.16), 0.045, 0.016, gw, plate, tip=glow, tip_em=0.5, flat=True, seg=4)
    pivots(sk, d, path[-1], path[1], V(0, 2.58, 0.42), 4.45, 1.8)
    finish(k, dist=0.5)
    return k, sk


ARCHETYPES = {
    "wraith_blade": wraith_blade,
    "void_lancer": void_lancer,
    "cinder_hound": cinder_hound,
    "tide_warden": tide_warden,
    "ruin_sovereign": ruin_sovereign,
}
