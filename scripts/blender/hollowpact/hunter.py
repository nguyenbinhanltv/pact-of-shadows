"""The Hunter: long split-tail coat, streaming scarf, silver hair, pact blade."""

from __future__ import annotations

import math

from .meshkit import MeshKit, Ring, Skeleton, V, TAU, bezier, clamp, hinge, lerp, rgb, smooth

HEIGHT = 1.75

SKIN = rgb("f3dccf")
HAIR = rgb("d9dcf2")
HAIR_ROOT = rgb("7d7cb4")
COAT = rgb("1b1826")
COAT_LIGHT = rgb("2c2740")
LINING = rgb("4a1f9e")
PANTS = rgb("24212f")
BOOT = rgb("15131d")
METAL = rgb("5b5a78")
METAL_DARK = rgb("34334a")
SCARF = rgb("6a2ff0")
SCARF_DARK = rgb("3f1aa6")
GLOW = rgb("7a42ff")
GLOVE = rgb("121019")
BLADE = rgb("2a2738")


def build(skeleton_only=False):
    kit = MeshKit(seed=11)
    sk = Skeleton("hunter")
    _bones(sk)
    _body(kit)
    _head(kit)
    _hair(kit)
    for side in (1, -1):
        _arm(kit, side)
        _leg(kit, side)
    _coat(kit, sk)
    _scarf(kit, sk)
    _blade(kit, sk)

    # Normalise: crown of the head (not hair tips, scarf or sword) sets the height.
    lo, _ = kit.bounds(skip_bones=("weapon", "scarf_A5", "scarf_B5"))
    crown = 1.785
    kit.warp(lambda p: V(p.x, p.y - lo.y, p.z))
    s = HEIGHT / (crown - lo.y)
    kit.warp(lambda p: p * s)
    for b in sk.bones:
        b.head.y -= lo.y
        b.tail.y -= lo.y
    sk.scale(s)
    kit.orient()
    kit.bake_ao(strength=0.62, dist=0.22, rays=22)
    return kit, sk


def _bones(sk: Skeleton) -> None:
    sk.add("root", None, V(0, 0, 0), V(0, 0.12, 0))
    sk.add("hips", "root", V(0, 0.94, 0), V(0, 1.03, 0))
    sk.add("spine", "hips", V(0, 1.04, 0), V(0, 1.17, 0))
    sk.add("chest", "spine", V(0, 1.18, 0), V(0, 1.40, -0.01))
    sk.add("neck", "chest", V(0, 1.43, -0.008), V(0, 1.50, 0.004))
    sk.add("head", "neck", V(0, 1.515, 0.004), V(0, 1.74, 0.01))
    for s, n in ((1, "L"), (-1, "R")):
        sk.add(f"arm{n}", "chest", V(0.178 * s, 1.385, -0.008), V(0.212 * s, 1.125, -0.012))
        sk.add(f"fore{n}", f"arm{n}", V(0.212 * s, 1.125, -0.012), V(0.234 * s, 0.885, 0.014))
        sk.add(f"hand{n}", f"fore{n}", V(0.234 * s, 0.885, 0.014), V(0.240 * s, 0.79, 0.026))
        sk.add(f"thigh{n}", "hips", V(0.092 * s, 0.92, 0), V(0.102 * s, 0.50, 0.014))
        sk.add(f"shin{n}", f"thigh{n}", V(0.102 * s, 0.50, 0.014), V(0.107 * s, 0.09, -0.014))
        sk.add(f"foot{n}", f"shin{n}", V(0.107 * s, 0.09, -0.014), V(0.114 * s, 0.022, 0.13))
    sk.add("weapon", "handR", V(-0.243, 0.815, 0.030), V(-0.243, 0.815, 0.30))
    sk.socket("socket_weapon_grip", "handR", V(-0.243, 0.815, 0.030))
    sk.socket("socket_core_palm", "handL", V(0.244, 0.79, 0.045))
    sk.socket("socket_back_aura", "chest", V(0, 1.30, -0.17))
    sk.socket("socket_chest", "chest", V(0, 1.27, 0.13))


def _body(kit: MeshKit) -> None:
    spine = hinge("hips", "spine", V(0, 1.04, 0), V(0, 1, 0), 0.05)
    chest = hinge("spine", "chest", V(0, 1.18, 0), V(0, 1, 0), 0.05)

    def torso(p):
        return spine(p) if p.y < 1.11 else chest(p)

    # Under-suit
    kit.loft([
        Ring((0, 0.86, 0), 0.085, 0.07), Ring((0, 0.92, -0.004), 0.134, 0.092, 0.104, p=2.3),
        Ring((0, 0.99, 0), 0.126, 0.088), Ring((0, 1.07, 0.004), 0.104, 0.078),
        Ring((0, 1.17, 0.004), 0.118, 0.09, p=2.2), Ring((0, 1.28, 0), 0.142, 0.106, 0.096, p=2.4),
        Ring((0, 1.37, -0.006), 0.140, 0.088, p=2.4), Ring((0, 1.43, -0.008), 0.082, 0.062), Ring((0, 1.46, -0.006), 0.05, 0.05),
    ], torso, PANTS, seg=18, sub=3)
    kit.loft([Ring((0, 1.42, -0.008), 0.050), Ring((0, 1.48, 0), 0.044), Ring((0, 1.56, 0.006), 0.046)],
             {"neck": 1.0}, SKIN, seg=12, sub=2)

    # Fitted coat bodice, open at the front
    def bodice(u, v):
        y = lerp(0.985, 1.425, v)
        th = lerp(0.24 + 0.16 * v * v, TAU - 0.24 - 0.16 * v * v, u)
        a = 0.014 + _interp(y, [(0.985, 0.128), (1.07, 0.108), (1.17, 0.124), (1.28, 0.152), (1.36, 0.156), (1.41, 0.118), (1.425, 0.098)])
        b = 0.014 + _interp(y, [(0.985, 0.094), (1.07, 0.082), (1.17, 0.094), (1.28, 0.112), (1.36, 0.096), (1.41, 0.074), (1.425, 0.066)])
        return V(a * _sp(math.sin(th)), y, b * _sp(math.cos(th)) - 0.002)

    us = [0, 0.012, 0.0125] + [i / 22 for i in range(1, 22)] + [0.9875, 0.988, 1]
    kit.shell(bodice, us, [i / 10 for i in range(11)], 0.010, torso,
              lambda u, v: GLOW if u <= 0.012 or u >= 0.988 else COAT,
              em=lambda u, v: 0.85 if u <= 0.012 or u >= 0.988 else 0.0, inner=LINING)

    # High flared collar
    def collar(u, v):
        th = lerp(0.85, TAU - 0.85, u)
        r = lerp(0.082, 0.128, v)
        y = 1.40 + 0.135 * v * (0.72 + 0.28 * math.sin(u * math.pi))
        return V(r * math.sin(th), y, r * 0.95 * math.cos(th) - 0.018 - 0.012 * v)

    kit.shell(collar, [i / 16 for i in range(17)], [0, 0.35, 0.7, 0.93, 0.935, 1], 0.009, {"chest": 0.75, "neck": 0.25},
              lambda u, v: GLOW if v > 0.931 else COAT_LIGHT, em=lambda u, v: 0.8 if v > 0.931 else 0, inner=LINING)

    # Belts, buckle and cross-strap
    kit.loft([Ring((0, 0.962, 0), 0.150, 0.112, p=2.2), Ring((0, 0.970, 0), 0.154, 0.116, p=2.2),
              Ring((0, 1.000, 0), 0.150, 0.112, p=2.2), Ring((0, 1.008, 0), 0.144, 0.106, p=2.2)],
             {"hips": 1.0}, METAL_DARK, seg=20, sub=1)
    kit.gem(V(0, 0.985, 0.120), 0.026, 0.020, {"hips": 1.0}, GLOW, em=1.0, sides=4, axis=V(0, 0, 1))
    strap = [V(0.12, 1.385, 0.066), V(0.05, 1.30, 0.120), V(-0.04, 1.19, 0.114), V(-0.12, 1.08, 0.072)]
    kit.tube(strap, [(0.006, 0.014)] * 4, torso, METAL_DARK, seg=6, sub=3, up=V(0, 0, 1))
    strap2 = [V(0.12, 1.385, -0.080), V(0.04, 1.30, -0.112), V(-0.05, 1.18, -0.106), V(-0.12, 1.08, -0.076)]
    kit.tube(strap2, [(0.006, 0.014)] * 4, torso, METAL_DARK, seg=6, sub=3, up=V(0, 0, 1))
    # Back sigil: the pact mark that the aura socket sits behind
    for k in range(3):
        a = TAU * k / 3 + math.pi / 2
        p0, p1 = V(0.052 * math.cos(a), 1.29 + 0.052 * math.sin(a), -0.122), V(0.052 * math.cos(a + TAU / 3), 1.29 + 0.052 * math.sin(a + TAU / 3), -0.122)
        kit.tube([p0, p0.lerp(p1, 0.5) + V(0, 0, -0.004), p1], [(0.005, 0.004)] * 3, {"chest": 1.0}, GLOW, seg=4, sub=2, em=1.0, up=V(0, 0, 1))


def _sp(x: float) -> float:
    return math.copysign(abs(x) ** 0.88, x)


def _interp(x: float, table: list[tuple[float, float]]) -> float:
    if x <= table[0][0]:
        return table[0][1]
    for (x0, y0), (x1, y1) in zip(table, table[1:]):
        if x <= x1:
            return lerp(y0, y1, smooth(x0, x1, x) * 0.5 + 0.5 * (x - x0) / (x1 - x0))
    return table[-1][1]


# Head cross-sections: y, centre z, half width, front depth, back depth
HEAD = [
    (1.530, 0.060, 0.010, 0.010, 0.012), (1.543, 0.052, 0.028, 0.026, 0.030), (1.570, 0.030, 0.050, 0.054, 0.050),
    (1.605, 0.012, 0.067, 0.076, 0.078), (1.645, 0.006, 0.076, 0.084, 0.092), (1.690, 0.002, 0.079, 0.083, 0.098),
    (1.735, -0.002, 0.070, 0.070, 0.086), (1.768, -0.004, 0.046, 0.046, 0.056), (1.785, -0.005, 0.012, 0.012, 0.014),
]


def _head_at(y: float) -> tuple[float, float, float, float]:
    return tuple(_interp(y, [(r[0], r[k]) for r in HEAD]) for k in (1, 2, 3, 4))


def _face_z(x: float, y: float) -> float:
    cz, a, front, _ = _head_at(y)
    return cz + front * math.sqrt(max(0.0, 1 - (x / a) ** 2))


def _head(kit: MeshKit) -> None:
    w = {"head": 1.0}
    kit.loft([Ring((0, y, cz), a, f, b, p=2.0) for y, cz, a, f, b in HEAD], w, SKIN, seg=22, sub=3)

    # Eyes: dark lash shape, glowing iris on top
    for s in (1, -1):
        def eye(scale_x, scale_y, lift, shift=0.0):
            def fn(u, v):
                a = u * 2 - 1
                x = 0.033 + a * 0.0195 * scale_x
                arch = (1 - a * a)
                top, bot = 0.0135 * arch + 0.004 * a, -0.0085 * arch + 0.004 * a
                y = 1.647 + shift + lerp(bot, top, v) * scale_y
                return V(x * s, y, _face_z(x, y) + lift)
            return fn
        grid = [i / 8 for i in range(9)]
        kit.shell(eye(1.18, 1.42, 0.0012, 0.001), grid, [0, 0.33, 0.66, 1], 0.003, w, rgb("191322"))
        kit.shell(eye(0.96, 0.98, 0.0032, -0.0008), grid, [0, 0.33, 0.66, 1], 0.003, w, rgb("f4f0ff"), gl=0.6)
        kit.shell(eye(0.50, 1.02, 0.0050, -0.0004), grid, [0, 0.33, 0.66, 1], 0.003, w, rgb("8a4dff"), em=0.95, gl=0.6)
        # Brow
        kit.tube([V(s * 0.014, 1.673, _face_z(0.014, 1.673) + 0.002), V(s * 0.036, 1.682, _face_z(0.036, 1.682) + 0.002), V(s * 0.056, 1.677, _face_z(0.056, 1.677) + 0.002)],
                 [(0.0028, 0.002), (0.0032, 0.002), (0.001, 0.001)], w, HAIR_ROOT, seg=5, sub=2)
    # Nose bridge
    kit.spike(V(0, 1.640, 0.082), V(0, 1.620, 0.094), V(0, 1.606, 0.088), 0.007, 0.007, w, SKIN, seg=6, steps=4)


def _hair(kit: MeshKit) -> None:
    w = {"head": 1.0}

    # Skull cap
    def cap(u, v):
        th = u * TAU + math.pi  # seam at the nape
        front = (math.cos(th) + 1) / 2
        low = lerp(1.575, 1.742, smooth(0.40, 0.80, front))
        y = lerp(1.797, low, v)
        cz, a, f, b = _head_at(min(y, 1.784))
        r = 0.013 + 0.004 * v
        k = math.sin(min(v * 4, 1) * math.pi / 2) if v < 0.25 else 1.0
        return V((a + r) * math.sin(th) * k, y, cz + ((f if math.cos(th) > 0 else b) + r) * math.cos(th) * k)

    kit.shell(cap, [i / 24 for i in range(25)], [0.001, 0.08, 0.18, 0.32, 0.5, 0.7, 0.85, 1], 0.008, w,
              lambda u, v: HAIR.lerp(HAIR_ROOT, clamp(v * 0.7)), gl=0.7)

    def lock(theta, y0, out, drop, sweep, width, thick=0.013, lift=0.03, tint=0.0):
        """Hair lock rooted on the scalp at angle theta (0 = front, + = left)."""
        cz, a, f, b = _head_at(min(y0, 1.784))
        rad = (f if math.cos(theta) > 0 else b)
        n = V(math.sin(theta), 0, math.cos(theta))
        side = V(math.cos(theta), 0, -math.sin(theta))
        p0 = V(a * math.sin(theta), y0, cz + rad * math.cos(theta)) - n * 0.004
        p1 = p0 + n * (out * 0.75) + V(0, lift, 0) + side * sweep * 0.35
        p2 = p0 + n * out + V(0, -drop, 0) + side * sweep
        kit.spike(p0, p1, p2, width, thick, w, HAIR.lerp(HAIR_ROOT, 0.35 + tint), HAIR.lerp(V(1, 1, 1), 0.25), gl=0.7, up=n, steps=6, bulge=0.5)

    # Fringe, swept to the hunter's right
    for th, drop, sweep, wd in [(-1.02, 0.112, -0.022, 0.026), (-0.72, 0.098, -0.026, 0.028), (-0.42, 0.084, -0.034, 0.028), (-0.14, 0.074, -0.040, 0.026),
                                (0.12, 0.066, -0.020, 0.024), (0.36, 0.080, 0.018, 0.026), (0.66, 0.100, 0.028, 0.028), (0.98, 0.116, 0.024, 0.026)]:
        lock(th, 1.764, 0.050, drop, sweep, wd, lift=0.020)
    lock(0.02, 1.770, 0.066, 0.126, -0.050, 0.013, lift=0.026)
    # Temple locks
    for s in (1, -1):
        lock(s * 1.25, 1.748, 0.040, 0.178, s * 0.010, 0.026, lift=0.012)
        lock(s * 1.60, 1.744, 0.048, 0.160, s * 0.026, 0.030, lift=0.014)
        lock(s * 1.95, 1.745, 0.066, 0.128, s * 0.038, 0.032, lift=0.018)
    # Crown and back: layered spikes that sweep back and kick out at the tips
    for row, (y0, out, drop, lift, wd, count) in enumerate([(1.778, 0.120, 0.030, 0.016, 0.036, 6), (1.752, 0.118, 0.082, 0.014, 0.036, 6), (1.705, 0.100, 0.132, 0.010, 0.035, 6), (1.655, 0.074, 0.146, 0.006, 0.032, 5)]):
        for i in range(count):
            t = i / (count - 1) * 2 - 1
            th = math.pi + t * (1.35 - 0.08 * row)
            j = kit.rng.uniform(-1, 1)
            lock(th, y0, out * (1 + 0.18 * j), drop + 0.024 * j, t * -0.028 + 0.018 * j, wd, thick=0.017, lift=lift)
    # Parting: long locks laid from the hairline over the crown
    for i in range(7):
        x = (i - 3) * 0.020
        j = kit.rng.uniform(-1, 1)
        p0 = V(x * 0.8, 1.776 - abs(x) * 0.25, 0.050 - abs(x) * 0.2)
        p1 = V(x * 1.7, 1.826 - abs(x) * 0.45 + 0.004 * j, -0.030)
        p2 = V(x * 2.5 + 0.010 * j, 1.770 - abs(x) * 0.6 + 0.010 * j, -0.128 - 0.014 * j)
        kit.spike(p0, p1, p2, 0.026, 0.014, w, HAIR.lerp(HAIR_ROOT, 0.25), HAIR.lerp(V(1, 1, 1), 0.25), gl=0.7, up=V(0, 1, 0), steps=7, bulge=0.6)


def _arm(kit: MeshKit, s: int) -> None:
    n = "L" if s > 0 else "R"
    elbow, wrist = V(0.212 * s, 1.125, -0.012), V(0.234 * s, 0.885, 0.014)
    shoulder = V(0.178 * s, 1.385, -0.008)
    bend = hinge(f"arm{n}", f"fore{n}", elbow, wrist - shoulder, 0.05)

    def w(p):
        k = smooth(0.150, 0.186, abs(p.x)) if p.y > 1.33 else 1.0
        base = bend(p)
        return {**{b: v * k for b, v in base.items()}, "chest": 1 - k} if k < 1 else base

    # Sleeve
    kit.tube([V(0.128 * s, 1.402, -0.008), V(0.160 * s, 1.394, -0.008), V(0.190 * s, 1.345, -0.010), V(0.200 * s, 1.25, -0.012),
              V(0.210 * s, 1.14, -0.013), V(0.220 * s, 1.05, -0.004), V(0.230 * s, 0.93, 0.010)],
             [0.050, 0.060, 0.061, 0.053, 0.047, 0.048, 0.040], w, COAT, seg=14, sub=3)
    # Flared gauntlet cuff with a lit seam
    fw = {f"fore{n}": 1.0}
    c0, c1 = V(0.2195 * s, 1.045, -0.003), V(0.232 * s, 0.905, 0.012)
    kit.tube([c0, c0.lerp(c1, 0.12), c0.lerp(c1, 0.55), c1], [0.050, 0.058, 0.051, 0.045], fw, METAL_DARK, seg=12, sub=2, gl=0.6)
    kit.tube([c0.lerp(c1, 0.02), c0.lerp(c1, 0.075)], [0.0605, 0.0600], fw, GLOW, seg=14, sub=1, em=0.9)
    # Gauntlet fin
    kit.spike(c1 + V(0.036 * s, 0.05, -0.01), c0 + V(0.075 * s, 0.02, -0.02), c0 + V(0.082 * s, 0.10, -0.045), 0.020, 0.008, fw, METAL, gl=0.8, up=V(0, 0, 1))

    # Gloved hand
    hw = {f"hand{n}": 1.0}
    palm = V(0.240 * s, 0.835, 0.022)
    kit.tube([V(0.234 * s, 0.895, 0.013), V(0.237 * s, 0.868, 0.017), palm, V(0.242 * s, 0.800, 0.026)],
             [(0.028, 0.024), (0.024, 0.032), (0.022, 0.038), (0.018, 0.034)], hw, GLOVE, seg=10, sub=2, up=V(0, 0, 1))
    if s < 0:  # right hand is closed around the grip (grip axis = +Z)
        for i in range(4):
            z = -0.002 + i * 0.019
            kit.tube([V(-0.252, 0.806, z), V(-0.268, 0.790, z), V(-0.252, 0.775, z), V(-0.232, 0.786, z), V(-0.226, 0.800, z)],
                     [0.0095, 0.0098, 0.0095, 0.0090, 0.0070], hw, GLOVE, seg=6, sub=2)
        kit.tube([V(-0.226, 0.850, 0.040), V(-0.218, 0.822, 0.058), V(-0.238, 0.800, 0.066)], [0.011, 0.010, 0.008], hw, GLOVE, seg=6, sub=2)
    else:  # left hand is half open, ready to seize a core
        for i in range(4):
            z = -0.004 + i * 0.019
            ln = [0.054, 0.066, 0.069, 0.060][i]
            kit.tube([V(0.244, 0.806, z), V(0.246, 0.806 - ln * 0.5, z + 0.004), V(0.236, 0.806 - ln, z + 0.010)],
                     [0.0095, 0.0088, 0.0060], hw, GLOVE, seg=6, sub=2)
        kit.tube([V(0.234, 0.850, 0.046), V(0.228, 0.826, 0.068), V(0.222, 0.800, 0.076)], [0.011, 0.010, 0.007], hw, GLOVE, seg=6, sub=2)

    # Pauldrons: three plates on the left, one on the right
    count = 3 if s > 0 else 1
    for i in range(count):
        def place(x, y, d, i=i):
            ang = x * 1.0
            r = 0.082 - i * 0.004 + d
            cx = 0.166 + i * 0.013
            return V((cx + r * math.cos(ang) * 0.92) * s, 1.392 - i * 0.050 + y + 0.052 * math.cos(ang) - 0.03 + d * 0.6, r * math.sin(ang) * 1.05 - 0.008)
        outline = [(-1.15, 0.018), (-0.6, 0.036), (0, 0.044), (0.6, 0.036), (1.15, 0.018), (0.9, -0.020), (0, -0.044), (-0.9, -0.020)]
        kit.plate(outline, 0.012, place, {"chest": 0.45, f"arm{n}": 0.55} if i == 0 else {"chest": 0.2, f"arm{n}": 0.8}, METAL if i == 0 else METAL_DARK, rim=GLOW if i == 0 else METAL, rim_em=0.7 if i == 0 else 0, bevel=0.86)


def _leg(kit: MeshKit, s: int) -> None:
    n = "L" if s > 0 else "R"
    knee = V(0.102 * s, 0.50, 0.014)
    bend = hinge(f"thigh{n}", f"shin{n}", knee, V(0, -1, 0), 0.055)

    def w(p):
        if p.y > 0.86:
            k = smooth(0.96, 0.86, p.y)
            return {"hips": 1 - k, f"thigh{n}": k}
        return bend(p)

    kit.tube([V(0.076 * s, 0.945, 0), V(0.088 * s, 0.87, 0), V(0.095 * s, 0.72, 0.006), V(0.101 * s, 0.56, 0.014), V(0.102 * s, 0.49, 0.016), V(0.105 * s, 0.36, 0.0)],
             [(0.070, 0.082), (0.076, 0.086), (0.069, 0.076), (0.054, 0.058), (0.051, 0.054), (0.049, 0.054)], w, PANTS, seg=14, sub=3)
    # Boot shaft
    sw = {f"shin{n}": 1.0}
    ankle = hinge(f"shin{n}", f"foot{n}", V(0.107 * s, 0.09, -0.014), V(0, -1, 0), 0.03)
    kit.tube([V(0.103 * s, 0.440, 0.012), V(0.103 * s, 0.425, 0.012), V(0.104 * s, 0.34, -0.002), V(0.106 * s, 0.20, -0.012), V(0.107 * s, 0.10, -0.014), V(0.108 * s, 0.045, -0.006)],
             [0.058, 0.062, 0.059, 0.046, 0.042, 0.046], ankle, BOOT, seg=14, sub=3, gl=0.6)
    kit.tube([V(0.103 * s, 0.4395, 0.012), V(0.103 * s, 0.4270, 0.012)], [0.0635, 0.0640], sw, GLOW, seg=14, sub=1, em=0.8)
    # Foot
    fw = {f"foot{n}": 1.0}
    kit.tube([V(0.107 * s, 0.042, -0.066), V(0.107 * s, 0.045, -0.050), V(0.109 * s, 0.050, 0.0), V(0.112 * s, 0.040, 0.075), V(0.115 * s, 0.030, 0.135), V(0.116 * s, 0.024, 0.165)],
             [(0.022, 0.030), (0.036, 0.040), (0.043, 0.048), (0.047, 0.036), (0.040, 0.026), (0.018, 0.014)], fw, BOOT, seg=12, sub=3, gl=0.6, up=V(0, 1, 0))
    kit.tube([V(0.107 * s, 0.006, -0.068), V(0.109 * s, 0.006, 0.0), V(0.114 * s, 0.006, 0.09), V(0.117 * s, 0.008, 0.168)],
             [(0.036, 0.007), (0.044, 0.007), (0.049, 0.007), (0.022, 0.007)], fw, METAL_DARK, seg=8, sub=2, up=V(0, 1, 0))
    # Knee guard and shin plate
    def knee_place(x, y, d):
        return V((0.103 + x * 0.052) * s, 0.505 + y, 0.014 + 0.064 * math.cos(x * 1.25) + d)
    kit.plate([(0, 0.075), (0.75, 0.028), (0.6, -0.045), (0, -0.078), (-0.6, -0.045), (-0.75, 0.028)], 0.012, knee_place,
              {f"thigh{n}": 0.4, f"shin{n}": 0.6}, METAL, rim=METAL_DARK)
    def shin_place(x, y, d):
        return V((0.105 + x * 0.046) * s, 0.29 + y, -0.004 + 0.063 * math.cos(x * 1.3) - (0.12 - y) * 0.06 + d)
    kit.plate([(0, 0.12), (0.72, 0.085), (0.5, -0.09), (0, -0.14), (-0.5, -0.09), (-0.72, 0.085)], 0.010, shin_place, sw, METAL_DARK, rim=METAL)
    # Thigh strap
    kit.tube([V(0.094 * s, 0.735, 0.005), V(0.096 * s, 0.700, 0.007)], [(0.075, 0.083), (0.073, 0.081)], {f"thigh{n}": 1.0}, METAL_DARK, seg=14, sub=1)


# Coat panels: name, centre angle, half width, hem height, extra radius
PANELS = [
    ("coat_FL", 0.62, 0.42, 0.50, 0.004), ("coat_SL", 1.42, 0.50, 0.42, 0.014), ("coat_BL", 2.52, 0.62, 0.24, 0.000),
    ("coat_BR", -2.52, 0.62, 0.24, 0.000), ("coat_SR", -1.42, 0.50, 0.42, 0.014), ("coat_FR", -0.62, 0.42, 0.50, 0.004),
]


def _coat(kit: MeshKit, sk: Skeleton) -> None:
    for name, mid, half, hem, extra in PANELS:
        inward = -1 if mid > 0 else 1

        def panel(u, v, mid=mid, half=half, hem=hem, extra=extra, inward=inward):
            q = u * 2 - 1
            th = mid + q * half * (1 + 0.12 * v)
            r = 0.146 + extra + (0.158 * v ** 0.92)
            # Swallow-tail: the hem comes to a point on the outer side of each panel
            point = 1 - abs(q - 0.35 * inward) * 0.55
            y = lerp(0.992, lerp(0.992, hem, 0.62 + 0.38 * point), v)
            flat = lerp(0.76, 0.98, v)
            ripple = 0.012 * v * math.sin(q * 7 + mid * 3)
            return V((r + ripple) * math.sin(th), y, (r + ripple) * flat * math.cos(th))

        pts = [panel(0.5, v) for v in (0.0, 0.34, 0.68, 1.0)]
        sk.chain(name, "hips", pts)

        def w(p, name=name, pts=pts):
            y = p.y
            top = smooth(pts[0].y - 0.10, pts[0].y - 0.01, y)
            k1 = smooth(pts[1].y + 0.07, pts[1].y - 0.07, y)
            k2 = smooth(pts[2].y + 0.07, pts[2].y - 0.07, y)
            return {"hips": top, f"{name}1": (1 - top) * (1 - k1), f"{name}2": k1 * (1 - k2), f"{name}3": k1 * k2 + 1e-5}

        us = [0, 0.03, 0.031, 0.14, 0.27, 0.4, 0.5, 0.6, 0.73, 0.86, 0.969, 0.97, 1]
        vs = [0, 0.08, 0.18, 0.3, 0.42, 0.54, 0.66, 0.78, 0.9, 0.968, 0.970, 1]
        lit = lambda u, v: v > 0.969  # noqa: E731
        kit.shell(panel, us, vs, 0.010, w, lambda u, v: GLOW if lit(u, v) else COAT.lerp(COAT_LIGHT, v * 0.8),
                  em=lambda u, v: 0.9 if lit(u, v) else 0.0, inner=LINING, flip=True)


def _scarf(kit: MeshKit, sk: Skeleton) -> None:
    # Neck wrap, pulled up over the mouth at the front
    def wrap(u, v):
        th = u * TAU + math.pi  # seam at the nape
        front = (math.cos(th) + 1) / 2
        y0 = lerp(1.425, 1.440, front)
        y1 = lerp(1.510, 1.598, smooth(0.35, 1.0, front))
        bulge = math.sin(v * math.pi)
        rx = lerp(0.088, 0.070, v) + 0.024 * bulge
        rz = lerp(0.086, 0.074, v) + 0.024 * bulge
        cz = lerp(-0.004, 0.022, v * front)
        fold = 0.004 * math.sin(v * 14 + th * 2)
        return V((rx + fold) * math.sin(th), lerp(y0, y1, v), cz + (rz + fold) * math.cos(th))

    kit.shell(wrap, [i / 28 for i in range(29)], [i / 10 for i in range(11)], 0.012, {"neck": 0.55, "head": 0.25, "chest": 0.2},
              lambda u, v: SCARF.lerp(SCARF_DARK, 0.5 + 0.5 * math.sin(v * 14 + u * TAU * 2)), em=0.05, inner=SCARF_DARK)

    for tag, x0, x1, reach, wide in (("A", 0.040, 0.20, 1.00, 0.066), ("B", -0.030, -0.10, 0.80, 0.054)):
        root, mid, end = V(x0, 1.470, -0.090), V(lerp(x0, x1, 0.4), 1.36, -0.30 * reach), V(x1, 1.470 - 0.80 * reach, -0.42 * reach)
        knots = [bezier(root, mid, end, t) for t in (0, 0.2, 0.4, 0.6, 0.8, 1.0)]
        sk.chain(f"scarf_{tag}", "chest", knots)

        def ribbon(u, v, root=root, mid=mid, end=end, wide=wide):
            c = bezier(root, mid, end, v)
            half = wide * (0.55 + 0.75 * smooth(0, 0.35, v)) * (1 - 0.85 * smooth(0.80, 1.0, v))
            q = u * 2 - 1
            return c + V(q * half, 0.010 * math.sin(v * 9 + q), 0.012 * math.sin(v * 7) + 0.010 * q * q)

        def w(p, tag=tag, knots=knots):
            best, k = 0, 1e9
            for i in range(5):
                a, b = knots[i], knots[i + 1]
                t = clamp((p - a).dot(b - a) / (b - a).length_squared)
                d = (a.lerp(b, t) - p).length
                if d < k - 1e-6:
                    best, k, tt = i, d, t
            out = {f"scarf_{tag}{best + 1}": 1.0}
            if tt > 0.7 and best < 4:
                m = (tt - 0.7) / 0.6
                out = {f"scarf_{tag}{best + 1}": 1 - m, f"scarf_{tag}{best + 2}": m}
            elif tt < 0.3 and best > 0:
                m = (0.3 - tt) / 0.6
                out = {f"scarf_{tag}{best + 1}": 1 - m, f"scarf_{tag}{best}": m}
            return out

        us = [0, 0.08, 0.081, 0.3, 0.5, 0.7, 0.919, 0.92, 1]
        vs = [i / 22 for i in range(23)]
        edge = lambda u, v: u <= 0.0805 or u >= 0.9195  # noqa: E731
        kit.shell(ribbon, us, vs, 0.007, w, lambda u, v: GLOW if edge(u, v) else SCARF.lerp(SCARF_DARK, 0.6 * (1 - v)),
                  em=lambda u, v: lerp(0.25, 0.95, v) if edge(u, v) else lerp(0.04, 0.22, v), inner=SCARF_DARK)


def _blade(kit: MeshKit, sk: Skeleton) -> None:
    w = {"weapon": 1.0}
    o = V(-0.243, 0.786, 0.0)
    kit.tube([o + V(0, 0, -0.115), o + V(0, 0, 0.0), o + V(0, 0, 0.125)], [(0.012, 0.016), (0.013, 0.018), (0.013, 0.018)], w, GLOVE, seg=8, sub=2)
    kit.gem(o + V(0, 0, -0.128), 0.017, 0.022, w, GLOW, em=1.0, sides=5, axis=V(0, 0, 1))
    for i in range(5):
        kit.tube([o + V(0, 0, -0.085 + i * 0.04), o + V(0, 0, -0.077 + i * 0.04)], [(0.0150, 0.0200)] * 2, w, METAL, seg=8, sub=1)
    # Asymmetric guard
    for sy, ln in ((1, 0.070), (-1, 0.105)):
        kit.spike(o + V(0, 0, 0.128), o + V(0, sy * ln * 0.6, 0.120), o + V(0, sy * ln, 0.165), 0.018, 0.011, w, METAL, gl=0.9, up=V(1, 0, 0), flat=True, seg=4)
    kit.gem(o + V(0, 0, 0.135), 0.022, 0.018, w, GLOW, em=1.0, sides=6, axis=V(1, 0, 0))
    path, widths = [], []
    for i in range(13):
        t = i / 12
        path.append(o + V(0, 0.030 * t * t, 0.140 + 0.98 * t))
        widths.append(0.052 * (1 - 0.25 * t) if t < 0.86 else 0.041 * (1 - (t - 0.86) / 0.14) ** 0.8)
    kit.blade(path, widths, 0.013, V(0, -1, 0), w, BLADE, rgb("9a6bff"))
    sk.socket("socket_weapon_base", "weapon", o + V(0, 0, 0.18))
    sk.socket("socket_weapon_tip", "weapon", path[-1])
