"""Headless asset pipeline for Hollow Pact.

  blender --background --python scripts/blender/build_assets.py -- [--only NAME] [--out DIR]

Also runs as plain Python when the `bpy` module is installed. `pnpm assets:build`
wraps this script, optimises the GLBs and writes public/assets/manifest.json.
Output is deterministic: every random source is seeded.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from hollowpact import arena, echoes, hunter  # noqa: E402
from hollowpact.meshkit import export_glb, make_material, reset_scene  # noqa: E402


def r3(v) -> list[float]:
    return [round(float(x), 3) for x in v]


def character_meta(kit, sk) -> dict:
    lo, hi = kit.bounds()
    return {
        "height": round(hi.y - lo.y, 3),
        "bounds": {"min": r3(lo), "max": r3(hi)},
        "triangles": kit.triangles(),
        "bones": len(sk.bones) - len(sk.sockets),
        "sockets": sk.sockets,
    }


def build_hunter() -> dict:
    kit, sk = hunter.build()
    sk.build(kit, kit.to_object("hunter_mesh", make_material("cel_hunter")))
    # The crown of the head defines the normalised height; hair tips rise above it.
    return {**character_meta(kit, sk), "height": hunter.HEIGHT}


def build_echo_archetypes() -> dict:
    out, total = {}, 0
    for i, (name, make) in enumerate(echoes.ARCHETYPES.items()):
        kit, sk = make()
        # Spread along X so the file reads as a line-up in any GLB viewer.
        sk.build(kit, kit.to_object(f"{name}_mesh", make_material(f"cel_{name}")), location=((i - 2) * 4.0, 0, 0))
        out[name] = character_meta(kit, sk)
        total += kit.triangles()
    return {"archetypes": out, "triangles": total}


def build_tower_arena() -> dict:
    return arena.build()


BUILDERS = {"hunter": build_hunter, "echo_archetypes": build_echo_archetypes, "tower_arena": build_tower_arena}


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=sorted(BUILDERS))
    ap.add_argument("--out", type=Path, default=HERE.parents[1] / "public/assets")
    args = ap.parse_args(argv)
    args.out.mkdir(parents=True, exist_ok=True)

    for name in [args.only] if args.only else list(BUILDERS):
        t0 = time.time()
        reset_scene()
        info = BUILDERS[name]()
        export_glb(str(args.out / f"{name}.glb"))
        meta = {"id": name, "file": f"{name}.glb", **info}
        (args.out / f"{name}.meta.json").write_text(json.dumps(meta))
        print(f"[blender] {name}: {info['triangles']} tris in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
