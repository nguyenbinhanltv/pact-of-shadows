# Hollow Pact: Thợ Săn Khế Ước

A 3D anime action RPG vertical slice for the browser. Climb a five-floor tower, parry until an enemy's core is exposed, tear the core out, and decide after each floor whether to feed it to an echo you own or devour one to make room.

Built with React, strict TypeScript, Vite and Three.js. All models come from a headless Blender Python script.

![Extracting a core on floor 1](docs/screenshots/parry-extract.png)

## Run it

```bash
pnpm install
pnpm dev
```

The built models are committed, so Blender is only needed to change them.

| Command | What it does |
| --- | --- |
| `pnpm env:check` | Reports Node, pnpm, Blender, glTF-Transform and Chromium. Optional tools only warn. |
| `pnpm assets:setup` | Installs the official `bpy` wheel into `.blender-venv` when no `blender` binary is found. |
| `pnpm assets:build` | Runs `scripts/blender/build_assets.py`; writes `public/assets/*.glb` and `manifest.json`. Skips when nothing changed; `--force` rebuilds. |
| `pnpm typecheck` | Strict TypeScript check. |
| `pnpm build` | Type check and production build. |
| `pnpm verify` | Plays the production build in headless Chromium. Run `pnpm build` first. Add `shots`, `rules` or `run` to run one part. |

## Controls

| Input | Action |
| --- | --- |
| W A S D | Move |
| Mouse, arrow keys | Look |
| J, left click | Four-hit combo |
| Space, Shift | Shadow Step |
| F, right click | Guard; parries during its first 0.18 s |
| E, K | Rift Cleave; extracts the core when one is exposed |
| R, L | Summon the next ready pact |
| 1, 2, 3 | Summon a specific slot |
| Q, Tab | Lock on |
| Esc, P | Pause |
| M | Mute |
| F3, backquote | Performance overlay |

## Rules

- **Parry.** A guard raised up to 0.18 s before impact parries, costs no health and deals 100 Toughness. Later than that it blocks. Crimson attacks cannot be parried.
- **Shadow Step.** Invulnerable while stepping. Pressed up to 0.14 s before impact it is a perfect dodge: enemies drop to 0.18x speed for 0.14 s, then ease back.
- **Core.** At zero Toughness an enemy staggers, then its core is exposed. Extracting kills regular enemies outright and takes a chunk from the Sovereign, who only dies when its core is severed.
- **Resonance.** Two echoes of one element give Dual Resonance, three give Tri-Pact Overload. The Sovereign counts as any element. With an Overload, one summon calls all three echoes.
- **Between floors.** *Keep* feeds a core to an echo for one star and heals you. *Devour* replaces an echo and adds a Soul Hunger stack: 12% more damage dealt, 6% more taken.

## Code layout

| Path | Contents |
| --- | --- |
| `scripts/blender/` | Asset generator |
| `scripts/verify/` | Headless checks, screenshots and the input-only bot |
| `src/game/engine/` | Renderer, clock, camera, input, `DisposalRegistry` |
| `src/game/vfx/` | Cel and rim material, slash ribbons, shadow cores, telegraphs, particles |
| `src/game/combat/`, `ai/`, `entities/` | Combat rules, `EchoDeck`, `EnemyAI`, characters |
| `src/game/debug/` | `window.__HOLLOW_PACT__` and run telemetry |
| `src/ui/` | React HUD, draft, menus, performance overlay |

The game loop never touches React. It steps at a fixed 60 Hz and publishes HUD snapshots at 15 Hz or on events. Every GPU resource belongs to a scope in `DisposalRegistry`, and leaving a floor frees that floor's scope.

## Debug API

```js
__HOLLOW_PACT__.getState()
__HOLLOW_PACT__.jumpFloor(5)
__HOLLOW_PACT__.forceCoreDrop('void_lancer')
__HOLLOW_PACT__.triggerParry()
__HOLLOW_PACT__.triggerExtract()
__HOLLOW_PACT__.switchCamera('overhead') // follow, lock, cinematic, front
```

`src/game/debug/snapshot.ts` lists the rest. The URL also accepts `?dpr=`, `?shadow=`, `?samples=`, `?adaptive=0` and `?seed=`.

## Licence

The source code is under the [Apache License 2.0](LICENSE). The models, pictures, sounds and texts of the game are not: all rights reserved. [NOTICE](NOTICE) has the terms of both.
