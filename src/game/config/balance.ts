/** Combat tuning. Times are in seconds, distances in metres. */
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1;

export const PLAYER = {
  maxHp: 1000,
  radius: 0.36,
  runSpeed: 6.4,
  accel: 14,
  turnRate: 16,
} as const;

export const DODGE = {
  duration: 0.34,
  distance: 4.4,
  /** Invulnerable from the first frame of the step. */
  iFrames: 0.26,
  /** An attack that would have landed this soon after the step is a perfect dodge. */
  perfectWindow: 0.14,
  /** Perfect dodge: the whole world hangs for this long, then enemies ease back in. */
  dilationHold: 0.14,
  dilationScale: 0.06,
  enemySlowScale: 0.18,
  enemySlowRelease: 1.15,
  cooldown: 0.12,
} as const;

export const PARRY = {
  /** Guard pressed at most this long before impact counts as a parry. */
  window: 0.18,
  /** Re-pressing guard faster than this does not re-arm the window. */
  rearm: 0.32,
  toughness: 100,
  hitStop: 0.15,
  invuln: 0.5,
  /** Fraction of damage that leaks through a held guard. */
  blockLeak: 0.28,
} as const;

export const CORE = {
  staggerTime: 0.55,
  exposedTime: 4.6,
  extractRange: 5.6,
  extractDuration: 0.95,
  extractImpact: 0.55,
  bossExtractFraction: 0.12,
  dropHeal: 0.06,
  extractHeal: 0.12,
} as const;

export interface ComboStep {
  clip: string;
  duration: number;
  hits: readonly number[];
  /** Earliest time the next combo input or a movement cancel is honoured. */
  chainAt: number;
  lunge: number;
  damage: number;
  toughness: number;
  reach: number;
  /** Total arc in degrees. */
  arc: number;
  hitStop: number;
  /** Slash crescents: roll in degrees, direction (+1 = right to left). */
  slashes: readonly { at: number; roll: number; dir: 1 | -1; size: number; span: number }[];
}

export const COMBO: readonly ComboStep[] = [
  { clip: 'atk1', duration: 0.46, hits: [0.13], chainAt: 0.25, lunge: 1.0, damage: 27, toughness: 7, reach: 2.7, arc: 150, hitStop: 0.045, slashes: [{ at: 0.08, roll: -14, dir: 1, size: 2.1, span: 200 }] },
  { clip: 'atk2', duration: 0.46, hits: [0.13], chainAt: 0.25, lunge: 0.9, damage: 31, toughness: 7, reach: 2.7, arc: 150, hitStop: 0.045, slashes: [{ at: 0.08, roll: -34, dir: -1, size: 2.2, span: 200 }] },
  { clip: 'atk3', duration: 0.62, hits: [0.14, 0.32], chainAt: 0.42, lunge: 1.2, damage: 22, toughness: 6, reach: 2.9, arc: 360, hitStop: 0.04, slashes: [{ at: 0.08, roll: -6, dir: 1, size: 2.3, span: 300 }, { at: 0.26, roll: 8, dir: 1, size: 2.5, span: 300 }] },
  { clip: 'atk4', duration: 0.86, hits: [0.33], chainAt: 0.66, lunge: 1.7, damage: 78, toughness: 20, reach: 3.3, arc: 130, hitStop: 0.12, slashes: [{ at: 0.26, roll: 86, dir: -1, size: 2.9, span: 200 }] },
];

export const SKILL = {
  duration: 0.72,
  hitAt: 0.24,
  cooldown: 6,
  damage: 95,
  toughness: 30,
  reach: 7.5,
  width: 3.2,
} as const;

export const HUNGER = {
  damagePerStack: 0.12,
  takenPerStack: 0.06,
  maxStacks: 5,
} as const;

export const MAX_STARS = 3;

export const FLOOR_SCALING = {
  hp: 0.10,
  damage: 0.07,
  telegraph: 0.03,
} as const;
