# Hollow Pact: run telemetry

Recorded by `pnpm verify`: a scripted bot plays the production build using only the game's own inputs, and deliberately ignores about one attack in eight. Its reactions are frame-perfect, so read these numbers as a pacing and regression baseline, not as human performance.

- Outcome: **victory**, 5 of 5 floors entered
- Combat time: 0:44.3 (simulated seconds)
- Damage dealt 14721 (332/s), taken 174, healed 174
- Parries 11 of 12 guards (92%), perfect dodges 1 of 1 Shadow Steps (100%)
- Toughness breaks 14, cores extracted 11, cores collected 18, summons 22 (4 Tri-Pact Overloads)

## Floors

| Floor | Time | Tries | Dealt | Taken | Hits | Crit | Parry | Block | Perfect dodge | Breaks | Extracted | Summons | Kills |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1. Ashen Threshold | 0:07.1 | 1 | 1160 | 0 | 5 | 20% | 3 | 0 | 0 | 3 | 3 | 1 | 3 |
| 2. Cinder Kennel | 0:07.7 | 1 | 1870 | 0 | 14 | 29% | 2 | 0 | 0 | 2 | 2 | 4 | 5 |
| 3. Lancer Vault | 0:07.5 | 1 | 2640 | 0 | 12 | 25% | 2 | 0 | 0 | 3 | 3 | 5 | 4 |
| 4. Drowned Bastion | 0:07.8 | 1 | 4550 | 0 | 17 | 24% | 1 | 0 | 1 | 3 | 1 | 6 | 4 |
| 5. Throne of Ruin | 0:14.2 | 1 | 4501 | 174 | 27 | 30% | 3 | 0 | 0 | 3 | 2 | 6 | 1 |

## Drafts

- Floor 1: **Devour** Cinder Hound in Slot II, bound Wraith Blade ★★, Soul Hunger 1
- Floor 2: **Keep** Wraith Blade in Slot I, now ★★ (fed the Cinder Hound core)
- Floor 3: **Devour** Tide Warden in Slot III, bound Void Lancer ★★, Soul Hunger 2
- Floor 4: **Keep** Void Lancer in Slot III, now ★★★ (fed the Tide Warden core)

## Final deck

- Slot I: Wraith Blade (★★, umbra)
- Slot II: Wraith Blade (★★, umbra)
- Slot III: Void Lancer (★★★, umbra)
- Resonance: Tri-Pact Overload: Umbra (+40% damage, +50% Toughness damage, +15% critical chance. Summon calls all three echoes once all are ready)
- Soul Hunger: 2
