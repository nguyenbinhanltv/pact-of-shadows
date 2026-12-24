import type { ArchetypeId, AttackDef, ElementId } from '../types';

export interface ElementInfo {
  id: ElementId;
  name: string;
  /** sRGB accent used by UI, and the base for in-world glow. */
  color: string;
  glyph: string;
}

export const ELEMENTS: Record<ElementId, ElementInfo> = {
  umbra: { id: 'umbra', name: 'Umbra', color: '#9d6bff', glyph: '◆' },
  ember: { id: 'ember', name: 'Ember', color: '#ff7a2e', glyph: '▲' },
  tide: { id: 'tide', name: 'Tide', color: '#25e6d2', glyph: '●' },
  ruin: { id: 'ruin', name: 'Ruin', color: '#ff3355', glyph: '✦' },
};

export interface EchoInfo {
  id: ArchetypeId;
  name: string;
  element: ElementId;
  assist: string;
  cooldown: number;
  damage: number;
  toughness: number;
  /** World-space reach of the summoned strike. */
  reach: number;
}

export const ECHOES: Record<ArchetypeId, EchoInfo> = {
  wraith_blade: { id: 'wraith_blade', name: 'Wraith Blade', element: 'umbra', assist: 'Blinks behind the target and carves a crossed slash.', cooldown: 9, damage: 105, toughness: 26, reach: 3.4 },
  void_lancer: { id: 'void_lancer', name: 'Void Lancer', element: 'umbra', assist: 'Charges in a line. High Toughness damage.', cooldown: 12, damage: 120, toughness: 55, reach: 7.5 },
  cinder_hound: { id: 'cinder_hound', name: 'Cinder Hound', element: 'ember', assist: 'Pounces and detonates. Leaves the target burning.', cooldown: 10, damage: 110, toughness: 24, reach: 3.6 },
  tide_warden: { id: 'tide_warden', name: 'Tide Warden', element: 'tide', assist: 'Slams the ground and grants you a 180 HP barrier.', cooldown: 14, damage: 125, toughness: 40, reach: 4.4 },
  ruin_sovereign: { id: 'ruin_sovereign', name: 'Ruin Sovereign', element: 'ruin', assist: 'One colossal cleave. Counts as any element.', cooldown: 18, damage: 260, toughness: 80, reach: 6.5 },
};

export interface EnemyInfo {
  hp: number;
  toughness: number;
  speed: number;
  radius: number;
  /** Distance the AI tries to hold while waiting for its turn. */
  spacing: number;
  /** Seconds between finishing one attack and looking for the next. */
  tempo: readonly [number, number];
  attacks: readonly AttackDef[];
  rim: string;
  slashColor: string;
}

const atk = (a: Partial<AttackDef> & Pick<AttackDef, 'id' | 'clip' | 'telegraph' | 'range' | 'shape' | 'damage'>): AttackDef => ({
  active: 0.13,
  recovery: 0.8,
  parryable: true,
  lunge: 0,
  weight: 1,
  cooldown: 0,
  ...a,
});

export const ENEMIES: Record<ArchetypeId, EnemyInfo> = {
  wraith_blade: {
    hp: 420, toughness: 90, speed: 4.3, radius: 0.5, spacing: 4.6, tempo: [0.5, 1.1], rim: '#ff7be4', slashColor: '#ff4fd8',
    attacks: [
      atk({ id: 'cleave', clip: 'slashR', telegraph: 0.66, range: [0, 3.4], shape: { kind: 'arc', radius: 3.0, angle: 140 }, damage: 95, lunge: 1.3, weight: 3 }),
      atk({ id: 'flurry', clip: 'slashR', telegraph: 0.54, recovery: 0.1, range: [0, 3.4], shape: { kind: 'arc', radius: 2.9, angle: 120 }, damage: 70, lunge: 1.1, weight: 2, chain: 'flurry_return', cooldown: 4 }),
      atk({ id: 'flurry_return', clip: 'slashL', telegraph: 0.40, recovery: 0.95, range: [0, 3.4], shape: { kind: 'arc', radius: 3.0, angle: 140 }, damage: 85, lunge: 1.0, chainOnly: true }),
      atk({ id: 'veil_thrust', clip: 'thrust', telegraph: 0.74, range: [4, 9], shape: { kind: 'line', length: 6.8, width: 1.3 }, damage: 105, lunge: 5.2, weight: 2, cooldown: 5 }),
    ],
  },
  void_lancer: {
    hp: 680, toughness: 110, speed: 3.5, radius: 0.55, spacing: 5.4, tempo: [0.5, 1.0], rim: '#93a4ff', slashColor: '#7c8dff',
    attacks: [
      atk({ id: 'pierce', clip: 'thrust', telegraph: 0.68, range: [0, 5], shape: { kind: 'line', length: 5.4, width: 1.2 }, damage: 120, lunge: 1.4, weight: 3 }),
      atk({ id: 'trident_1', clip: 'thrust', telegraph: 0.58, recovery: 0.1, range: [0, 5], shape: { kind: 'line', length: 5.2, width: 1.2 }, damage: 80, lunge: 1.0, weight: 2, chain: 'trident_2', cooldown: 6 }),
      atk({ id: 'trident_2', clip: 'thrust', telegraph: 0.40, recovery: 0.1, range: [0, 5], shape: { kind: 'line', length: 5.2, width: 1.2 }, damage: 80, lunge: 1.0, chain: 'trident_3', chainOnly: true }),
      atk({ id: 'trident_3', clip: 'sweep', telegraph: 0.52, recovery: 1.1, range: [0, 5], shape: { kind: 'arc', radius: 4.2, angle: 200 }, damage: 120, chainOnly: true }),
      atk({ id: 'lance_charge', clip: 'charge', telegraph: 0.9, active: 0.30, recovery: 1.1, range: [5.5, 15], shape: { kind: 'line', length: 11, width: 1.6 }, damage: 150, lunge: 9.5, weight: 3, cooldown: 7 }),
    ],
  },
  cinder_hound: {
    hp: 320, toughness: 70, speed: 6.2, radius: 0.65, spacing: 5.2, tempo: [0.4, 1.0], rim: '#ff9a5c', slashColor: '#ff7a2e',
    attacks: [
      atk({ id: 'pounce', clip: 'pounce', telegraph: 0.58, active: 0.22, range: [2.5, 7.5], shape: { kind: 'line', length: 5.8, width: 1.5 }, damage: 85, lunge: 5.0, weight: 3 }),
      atk({ id: 'rend', clip: 'bite', telegraph: 0.44, recovery: 0.6, range: [0, 2.6], shape: { kind: 'arc', radius: 2.5, angle: 110 }, damage: 65, lunge: 0.7, weight: 3 }),
      atk({ id: 'ember_burst', clip: 'howl', telegraph: 0.98, recovery: 1.0, range: [0, 4], shape: { kind: 'circle', radius: 3.4, offset: 0 }, damage: 95, parryable: false, weight: 1, cooldown: 8, burst: 'shockwave' }),
    ],
  },
  tide_warden: {
    hp: 1250, toughness: 180, speed: 2.5, radius: 0.95, spacing: 4.6, tempo: [0.6, 1.2], rim: '#7ff5ea', slashColor: '#25e6d2',
    attacks: [
      atk({ id: 'maul_slam', clip: 'overhead', telegraph: 0.92, recovery: 1.15, range: [0, 4.8], shape: { kind: 'circle', radius: 2.9, offset: 2.4 }, damage: 155, lunge: 0.6, weight: 3, burst: 'shockwave' }),
      atk({ id: 'shield_bash', clip: 'bash', telegraph: 0.58, recovery: 0.75, range: [0, 3.6], shape: { kind: 'arc', radius: 3.3, angle: 110 }, damage: 100, lunge: 1.9, weight: 2, chain: 'tidal_sweep', cooldown: 3 }),
      atk({ id: 'tidal_sweep', clip: 'sweep', telegraph: 0.70, recovery: 1.1, range: [0, 4.4], shape: { kind: 'arc', radius: 4.3, angle: 230 }, damage: 135, weight: 2, cooldown: 5 }),
      atk({ id: 'undertow', clip: 'overhead', telegraph: 1.0, recovery: 1.1, range: [5, 13], shape: { kind: 'line', length: 12, width: 2.2 }, damage: 115, parryable: false, weight: 3, cooldown: 6, burst: 'shockwave' }),
    ],
  },
  ruin_sovereign: {
    hp: 4500, toughness: 300, speed: 3.2, radius: 1.1, spacing: 5.4, tempo: [0.5, 1.0], rim: '#ff8c6b', slashColor: '#ff3355',
    attacks: [
      atk({ id: 'regal_cleave', clip: 'slashR', telegraph: 0.82, active: 0.15, recovery: 0.15, range: [0, 5.6], shape: { kind: 'arc', radius: 5.2, angle: 170 }, damage: 140, lunge: 1.4, weight: 3, chain: 'regal_return' }),
      atk({ id: 'regal_return', clip: 'slashL', telegraph: 0.52, active: 0.15, recovery: 1.1, range: [0, 5.6], shape: { kind: 'arc', radius: 5.2, angle: 170 }, damage: 140, lunge: 1.4, chainOnly: true }),
      atk({ id: 'earthbreaker', clip: 'overhead', telegraph: 1.02, active: 0.15, recovery: 1.3, range: [0, 6.6], shape: { kind: 'circle', radius: 3.6, offset: 3.4 }, damage: 180, lunge: 0.8, weight: 2, cooldown: 4, burst: 'shockwave' }),
      atk({ id: 'ruin_thrust', clip: 'thrust', telegraph: 0.88, active: 0.22, recovery: 1.1, range: [4.5, 16], shape: { kind: 'line', length: 10, width: 1.9 }, damage: 160, lunge: 7, weight: 3, cooldown: 4 }),
      atk({ id: 'blade_rain', clip: 'cast', telegraph: 0.95, recovery: 0.9, range: [3, 16], shape: { kind: 'circle', radius: 0.1, offset: 0 }, damage: 0, parryable: false, weight: 3, cooldown: 8, burst: 'rain', phase: 2 }),
      atk({ id: 'halo_nova', clip: 'cast', telegraph: 1.25, recovery: 1.2, range: [0, 6], shape: { kind: 'circle', radius: 6.2, offset: 0 }, damage: 170, parryable: false, weight: 2, cooldown: 10, burst: 'shockwave', phase: 2 }),
      atk({ id: 'annihilate_1', clip: 'slashL', telegraph: 0.66, active: 0.15, recovery: 0.1, range: [0, 6], shape: { kind: 'arc', radius: 5.4, angle: 180 }, damage: 120, lunge: 1.6, weight: 4, chain: 'annihilate_2', cooldown: 7, phase: 3 }),
      atk({ id: 'annihilate_2', clip: 'slashR', telegraph: 0.44, active: 0.15, recovery: 0.1, range: [0, 6], shape: { kind: 'arc', radius: 5.4, angle: 180 }, damage: 120, lunge: 1.6, chain: 'annihilate_3', chainOnly: true }),
      atk({ id: 'annihilate_3', clip: 'overhead', telegraph: 0.70, active: 0.15, recovery: 1.5, range: [0, 6], shape: { kind: 'circle', radius: 4.2, offset: 3.2 }, damage: 200, lunge: 1.2, chainOnly: true, burst: 'rain' }),
    ],
  },
};
