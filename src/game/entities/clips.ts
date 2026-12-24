/**
 * Clip library. Directions use +X = the character's left, +Y up, +Z forward.
 * `handR` aims the weapon itself, so sword arcs can be read straight off the keys.
 */
import type { AttackDef, Vec3 } from '../types';
import type { Clip, ClipDef, Pose, PoseKey, Rig } from './Rig';

const RAD = Math.PI / 180;

/** Merge poses; later ones win per bone. */
const mix = (...poses: Pose[]): Pose => {
  const out: Pose = { r: {}, d: {} };
  for (const p of poses) {
    if (p.at) out.at = p.at;
    if (p.air !== undefined) out.air = p.air;
    Object.assign(out.r!, p.r);
    Object.assign(out.d!, p.d);
  }
  return out;
};

// ---------------------------------------------------------------- stances
const STAND: Pose = { d: { thighL: [0.12, -1, 0.26], shinL: [0.08, -1, -0.14], thighR: [-0.2, -1, -0.1], shinR: [-0.12, -1, -0.3] } };
const WIDE: Pose = { d: { thighL: [0.3, -1, 0.5], shinL: [0.12, -1, -0.22], thighR: [-0.36, -1, -0.3], shinR: [-0.2, -1, -0.62] } };
const LUNGE_L: Pose = { d: { thighL: [0.12, -0.8, 0.85], shinL: [0.06, -1, -0.1], thighR: [-0.18, -0.9, -0.62], shinR: [-0.1, -0.75, -0.85] }, r: { footR: [28, 0, 0] } };
const LUNGE_R: Pose = { d: { thighR: [-0.12, -0.8, 0.85], shinR: [-0.06, -1, -0.1], thighL: [0.18, -0.9, -0.62], shinL: [0.1, -0.75, -0.85] }, r: { footL: [28, 0, 0] } };
const TUCK: Pose = { d: { thighL: [0.16, -0.5, 0.9], shinL: [0.08, -0.9, -0.5], thighR: [-0.16, -0.9, 0.2], shinR: [-0.08, -0.5, -0.9] }, r: { footL: [30, 0, 0], footR: [45, 0, 0] } };

// ----------------------------------------------------------------- hunter
const RELAXED = mix(STAND, {
  r: { hips: [0, -14, 0], chest: [4, 8, 0], head: [-2, 8, 0] },
  d: { armR: [-0.42, -0.9, -0.12], foreR: [-0.34, -0.92, 0.2], handR: [-0.42, -0.42, -0.72], armL: [0.34, -0.9, 0.08], foreL: [0.12, -0.84, 0.5], handL: [0.05, -0.8, 0.6] },
});

function runPose(phase: number, lean: number): Pose {
  const leg = (p: number, s: 1 | -1): { thigh: Vec3; shin: Vec3; foot: number } => {
    const a = (10 + 44 * Math.sin(p)) * RAD;
    const k = (16 + 78 * Math.max(0, Math.cos(p + 0.25))) * RAD;
    return { thigh: [0.05 * s, -Math.cos(a), Math.sin(a)], shin: [0.02 * s, -Math.cos(a - k), Math.sin(a - k)], foot: Math.max(0, -Math.sin(p)) * 38 };
  };
  const L = leg(phase, 1);
  const R = leg(phase + Math.PI, -1);
  const swing = Math.sin(phase);
  return {
    at: [0, 0, 0],
    r: { hips: [lean * 0.5, swing * 7, 0], spine: [lean * 0.35, 0, 0], chest: [lean * 0.4, -swing * 14, 0], head: [-lean * 0.8, swing * 6, 0], footL: [L.foot, 0, 0], footR: [R.foot, 0, 0] },
    d: {
      thighL: L.thigh, shinL: L.shin, thighR: R.thigh, shinR: R.shin,
      armR: [-0.42, -0.9, -0.3 + swing * 0.12], foreR: [-0.4, -0.85, -0.45], handR: [-0.3, -0.62, -0.8],
      armL: [0.32, -0.85, -swing * 0.75], foreL: [0.05, -0.5, 0.65 - swing * 0.55], handL: [0, -0.4, 0.8],
    },
  };
}

const runKeys = (duration: number, lean: number): PoseKey[] =>
  Array.from({ length: 9 }, (_, i) => ({ t: (i / 8) * duration, pose: runPose((i / 8) * Math.PI * 2, lean), ease: 'linear' as const }));

const OVERHEAD: Pose = { d: { armR: [-0.22, 0.95, 0.05], foreR: [0.1, 0.85, -0.42], handR: [0.02, 0.28, -0.96], armL: [0.22, 0.95, 0.1], foreL: [-0.22, 0.85, -0.3], handL: [-0.2, 0.7, -0.5] } };
const CHOP: Pose = { d: { armR: [-0.14, -0.05, 0.95], foreR: [0.05, -0.1, 1], handR: [0.02, 0.42, 0.9], armL: [0.2, -0.05, 0.94], foreL: [-0.18, -0.1, 0.98], handL: [-0.2, 0, 0.95] } };

const HUNTER: Record<string, ClipDef> = {
  idle: {
    duration: 3.2, loop: true,
    keys: [
      { t: 0, pose: RELAXED },
      { t: 1.6, pose: mix(RELAXED, { at: [0, -0.012, 0], r: { chest: [7, 9, 0], head: [-5, 8, 0] }, d: { foreR: [-0.36, -0.92, 0.26], foreL: [0.14, -0.86, 0.46] } }) },
      { t: 3.2, pose: RELAXED },
    ],
  },
  run: { duration: 0.56, loop: true, keys: runKeys(0.56, 24) },
  atk1: {
    duration: 0.46,
    keys: [
      { t: 0, pose: mix(LUNGE_R, { r: { hips: [6, -22, 0], chest: [4, -38, 0], head: [0, 42, 0] }, d: { armR: [-0.85, 0.1, -0.35], foreR: [-0.75, 0.28, -0.1], handR: [-0.55, 0.25, -0.8], armL: [0.3, -0.5, 0.75], foreL: [-0.2, -0.2, 0.9] } }) },
      { t: 0.10, pose: mix(LUNGE_L, { r: { hips: [10, 0, 0], chest: [8, 6, 0], head: [-4, 0, 0] }, d: { armR: [-0.42, -0.02, 0.9], foreR: [-0.1, 0, 1], handR: [-0.25, 0.02, 1], armL: [0.5, -0.6, 0.1], foreL: [0.5, -0.5, -0.4] } }), ease: 'in' },
      { t: 0.17, pose: mix(LUNGE_L, { r: { hips: [12, 18, 0], chest: [8, 42, 0], head: [-4, -44, 0] }, d: { armR: [0.2, -0.2, 0.95], foreR: [0.7, -0.15, 0.7], handR: [0.9, -0.12, -0.2], armL: [0.75, -0.5, -0.5], foreL: [0.4, -0.7, -0.6] } }), ease: 'out' },
      { t: 0.46, pose: mix(LUNGE_L, { r: { hips: [8, 14, 0], chest: [6, 34, 0], head: [-3, -36, 0] }, d: { armR: [0.25, -0.35, 0.88], foreR: [0.75, -0.3, 0.6], handR: [0.75, -0.3, -0.55], armL: [0.6, -0.75, -0.3], foreL: [0.3, -0.85, -0.2] } }) },
    ],
  },
  atk2: {
    duration: 0.46,
    keys: [
      { t: 0, pose: mix(LUNGE_L, { r: { hips: [10, 22, 0], chest: [10, 44, 0], head: [-4, -46, 0] }, d: { armR: [0.3, -0.45, 0.85], foreR: [0.8, -0.4, 0.5], handR: [0.7, -0.6, -0.5], armL: [0.6, -0.7, -0.3], foreL: [0.2, -0.8, 0.2] } }) },
      { t: 0.10, pose: mix(LUNGE_R, { r: { hips: [8, 0, 0], chest: [4, 0, 0], head: [-2, 0, 0] }, d: { armR: [-0.35, 0.02, 0.92], foreR: [-0.2, 0.2, 0.95], handR: [-0.1, 0.15, 1], armL: [0.55, -0.5, 0.3], foreL: [0.5, -0.3, 0.6] } }), ease: 'in' },
      { t: 0.17, pose: mix(LUNGE_R, { r: { hips: [2, -20, 0], chest: [-6, -44, 0], head: [2, 48, 0] }, d: { armR: [-0.75, 0.42, 0.45], foreR: [-0.8, 0.6, 0.1], handR: [-0.75, 0.55, -0.4], armL: [0.7, -0.4, 0.5], foreL: [0.6, -0.2, 0.7] } }), ease: 'out' },
      { t: 0.46, pose: mix(LUNGE_R, { r: { hips: [2, -16, 0], chest: [-4, -38, 0], head: [2, 42, 0] }, d: { armR: [-0.8, 0.3, 0.3], foreR: [-0.8, 0.5, -0.05], handR: [-0.6, 0.45, -0.65], armL: [0.6, -0.6, 0.4], foreL: [0.4, -0.4, 0.7] } }) },
    ],
  },
  atk3: {
    duration: 0.62,
    keys: [0, 1, 2, 3, 4, 5, 6].map((i) => ({
      t: [0, 0.08, 0.14, 0.20, 0.26, 0.33, 0.44][i]!,
      ease: 'linear' as const,
      pose: mix(i % 2 ? TUCK : WIDE, {
        at: [0, i > 0 && i < 6 ? -0.04 : -0.08, 0],
        r: { hips: [10, i * 120, 0], chest: [6, 10, 0], head: [-6, -8, 0] },
        d: { armR: [-0.8, -0.1, 0.55], foreR: [-0.85, -0.08, 0.5], handR: [-0.95, -0.05, 0.12], armL: [0.8, 0.0, -0.3], foreL: [0.7, 0.1, -0.6] },
      }),
    })).concat([{ t: 0.62, ease: 'linear', pose: mix(LUNGE_L, { r: { hips: [10, 730, 0], chest: [6, 30, 0], head: [-4, -34, 0] }, d: { armR: [0.1, -0.3, 0.9], foreR: [0.6, -0.3, 0.7], handR: [0.8, -0.2, -0.4], armL: [0.6, -0.7, -0.4], foreL: [0.3, -0.8, -0.4] } }) }]),
  },
  atk4: {
    duration: 0.86,
    keys: [
      { t: 0, pose: mix(TUCK, OVERHEAD, { at: [0, 0.16, 0], air: true, r: { hips: [-8, 0, 0], chest: [-12, 0, 0], head: [8, 0, 0] } }) },
      { t: 0.22, pose: mix(TUCK, OVERHEAD, { at: [0, 0.62, 0], air: true, r: { hips: [-14, 0, 0], chest: [-20, 0, 0], head: [22, 0, 0] } }), ease: 'out' },
      { t: 0.31, pose: mix(LUNGE_L, CHOP, { at: [0, 0, 0], r: { hips: [20, 0, 0], chest: [20, 0, 0], head: [-28, 0, 0] } }), ease: 'in' },
      { t: 0.40, pose: mix(LUNGE_L, CHOP, { at: [0, -0.06, 0], r: { hips: [22, 0, 0], chest: [24, 0, 0], head: [-32, 0, 0] } }), ease: 'out' },
      { t: 0.86, pose: mix(LUNGE_L, CHOP, { r: { hips: [18, 0, 0], chest: [16, 0, 0], head: [-18, 0, 0] } }) },
    ],
  },
  dodge: {
    duration: 0.34,
    keys: [
      { t: 0, pose: mix(LUNGE_L, { r: { hips: [30, 0, 0], chest: [22, 0, 0], head: [-34, 0, 0] }, d: { armR: [-0.4, -0.7, -0.5], foreR: [-0.4, -0.65, -0.6], handR: [-0.2, -0.65, -0.8], armL: [0.45, -0.7, -0.5], foreL: [0.4, -0.65, -0.6] } }) },
      { t: 0.12, pose: mix(TUCK, { at: [0, 0.05, 0], air: true, r: { hips: [44, 0, 0], chest: [22, 0, 0], head: [-46, 0, 0] }, d: { armR: [-0.45, -0.75, -0.5], foreR: [-0.35, -0.7, -0.6], handR: [-0.2, -0.75, -0.7], armL: [0.5, -0.7, -0.5], foreL: [0.4, -0.65, -0.6] } }), ease: 'out' },
      { t: 0.34, pose: mix(LUNGE_R, { r: { hips: [20, 0, 0], chest: [14, 0, 0], head: [-24, 0, 0] }, d: { armR: [-0.5, -0.6, -0.6], foreR: [-0.4, -0.5, -0.7], handR: [-0.3, -0.55, -0.8], armL: [0.5, -0.7, -0.3], foreL: [0.3, -0.7, 0.2] } }) },
    ],
  },
  guard: {
    duration: 0.8, loop: true,
    keys: [0, 0.4, 0.8].map((t, i) => ({
      t,
      pose: mix(WIDE, { at: [0, -0.05 - 0.008 * (i % 2), 0], r: { hips: [6, -16, 0], chest: [8, 0, 0], head: [-6, 16, 0] }, d: { armR: [-0.42, -0.35, 0.8], foreR: [0.1, 0.3, 0.92], handR: [0.72, 0.66, 0.1], armL: [0.4, -0.3, 0.82], foreL: [-0.1, 0.5, 0.82], handL: [-0.2, 0.8, 0.4] } }),
    })),
  },
  parry: {
    duration: 0.42,
    keys: [
      { t: 0, pose: mix(LUNGE_L, { r: { hips: [8, 8, 0], chest: [6, 26, 0], head: [-4, -30, 0] }, d: { armR: [-0.1, 0, 0.95], foreR: [0.4, 0.3, 0.8], handR: [0.85, 0.5, 0.2], armL: [0.5, -0.4, 0.4], foreL: [0.3, 0, 0.9] } }) },
      { t: 0.07, pose: mix(LUNGE_L, { r: { hips: [4, -18, 0], chest: [-6, -42, 0], head: [2, 54, 0] }, d: { armR: [-0.75, 0.42, 0.5], foreR: [-0.7, 0.75, 0.2], handR: [-0.6, 0.8, 0.1], armL: [0.8, -0.2, 0.3], foreL: [0.7, 0, 0.6] } }), ease: 'snap' },
      { t: 0.42, pose: mix(LUNGE_L, { r: { hips: [4, -12, 0], chest: [0, -26, 0], head: [2, 34, 0] }, d: { armR: [-0.7, 0.1, 0.5], foreR: [-0.7, 0.5, 0.4], handR: [-0.5, 0.75, -0.3], armL: [0.6, -0.6, 0.3], foreL: [0.4, -0.3, 0.7] } }) },
    ],
  },
  skill: {
    duration: 0.72,
    keys: [
      { t: 0, pose: mix(WIDE, { at: [0, -0.12, 0], r: { hips: [14, 34, 0], chest: [14, 48, 0], head: [-6, -72, 0] }, d: { armR: [0.4, -0.5, 0.75], foreR: [0.85, -0.45, 0.2], handR: [0.5, -0.5, -0.8], armL: [0.7, -0.5, -0.3], foreL: [0.4, -0.6, -0.4] } }) },
      { t: 0.15, pose: mix(WIDE, { at: [0, -0.18, 0], r: { hips: [16, 42, 0], chest: [16, 54, 0], head: [-6, -84, 0] }, d: { armR: [0.45, -0.55, 0.7], foreR: [0.88, -0.5, 0.05], handR: [0.4, -0.5, -0.85], armL: [0.7, -0.4, -0.4], foreL: [0.4, -0.5, -0.5] } }), ease: 'out' },
      { t: 0.23, pose: mix(LUNGE_R, { r: { hips: [10, 0, 0], chest: [4, 0, 0], head: [-4, 0, 0] }, d: { armR: [-0.3, 0.05, 0.95], foreR: [-0.15, 0.2, 0.95], handR: [-0.1, 0.12, 1], armL: [0.6, -0.4, 0.2], foreL: [0.6, -0.2, 0.4] } }), ease: 'in' },
      { t: 0.30, pose: mix(LUNGE_R, { r: { hips: [0, -30, 0], chest: [-12, -54, 0], head: [6, 70, 0] }, d: { armR: [-0.7, 0.65, 0.2], foreR: [-0.65, 0.8, -0.2], handR: [-0.6, 0.6, -0.6], armL: [0.8, -0.2, 0.5], foreL: [0.7, 0, 0.7] } }), ease: 'out' },
      { t: 0.72, pose: mix(LUNGE_R, { r: { hips: [2, -20, 0], chest: [-6, -36, 0], head: [4, 46, 0] }, d: { armR: [-0.75, 0.35, 0.2], foreR: [-0.7, 0.55, -0.2], handR: [-0.5, 0.5, -0.7], armL: [0.6, -0.6, 0.3], foreL: [0.4, -0.5, 0.6] } }) },
    ],
  },
  extract: {
    duration: 0.95,
    keys: [
      { t: 0, pose: mix(LUNGE_L, { r: { hips: [8, -16, 0], chest: [4, -20, 0], head: [0, 30, 0] }, d: { armL: [0.35, -0.1, 0.92], foreL: [0.1, 0.1, 1], handL: [0, 0.1, 1], armR: [-0.7, -0.6, -0.4], foreR: [-0.6, -0.6, -0.5], handR: [-0.5, -0.4, -0.8] } }) },
      { t: 0.14, pose: mix(LUNGE_L, { r: { hips: [14, -24, 0], chest: [8, -30, 0], head: [-2, 46, 0] }, d: { armL: [0.2, 0.05, 1], foreL: [0.05, 0.12, 1], handL: [0, 0.5, 0.9], armR: [-0.75, -0.5, -0.5], foreR: [-0.65, -0.5, -0.6], handR: [-0.5, -0.4, -0.8] } }), ease: 'out' },
      { t: 0.50, pose: mix(LUNGE_L, { at: [0, -0.04, 0], r: { hips: [10, -18, 0], chest: [4, -22, 0], head: [0, 36, 0] }, d: { armL: [0.25, 0.02, 1], foreL: [0.0, 0.25, 1], handL: [0, 0.7, 0.75], armR: [-0.75, -0.5, -0.5], foreR: [-0.65, -0.5, -0.6], handR: [-0.5, -0.4, -0.8] } }) },
      { t: 0.60, pose: mix(WIDE, { r: { hips: [-6, 34, 0], chest: [-14, 46, 0], head: [8, -64, 0] }, d: { armL: [0.75, 0.05, -0.35], foreL: [0.35, 0.75, 0.55], handL: [0, 0.95, 0.4], armR: [-0.6, -0.8, 0.1], foreR: [-0.5, -0.7, 0.4], handR: [-0.6, -0.5, 0.5] } }), ease: 'snap' },
      { t: 0.95, pose: mix(WIDE, { r: { hips: [-2, 24, 0], chest: [-6, 32, 0], head: [6, -44, 0] }, d: { armL: [0.6, -0.2, 0.2], foreL: [0.15, 0.7, 0.7], handL: [0, 0.95, 0.4], armR: [-0.5, -0.85, 0], foreR: [-0.4, -0.85, 0.3], handR: [-0.5, -0.45, -0.6] } }) },
    ],
  },
  summon: {
    duration: 0.5,
    keys: [
      { t: 0, pose: mix(STAND, { r: { hips: [6, -10, 0], chest: [10, -14, 0], head: [-6, 20, 0] }, d: { armL: [0.4, -0.7, 0.5], foreL: [-0.3, -0.3, 0.9], armR: [-0.5, -0.8, -0.2], foreR: [-0.4, -0.8, -0.2], handR: [-0.4, -0.4, -0.8] } }) },
      { t: 0.14, pose: mix(LUNGE_L, { r: { hips: [2, 12, 0], chest: [-10, 20, 0], head: [6, -28, 0] }, d: { armL: [0.6, 0.55, 0.6], foreL: [0.35, 0.8, 0.5], handL: [0.2, 0.8, 0.6], armR: [-0.6, -0.7, -0.3], foreR: [-0.5, -0.7, -0.3], handR: [-0.4, -0.4, -0.8] } }), ease: 'snap' },
      { t: 0.5, pose: mix(STAND, { r: { hips: [2, 6, 0], chest: [-2, 10, 0], head: [2, -14, 0] }, d: { armL: [0.6, -0.2, 0.6], foreL: [0.3, 0.3, 0.8], armR: [-0.5, -0.85, -0.2], foreR: [-0.4, -0.85, 0], handR: [-0.4, -0.4, -0.75] } }) },
    ],
  },
  hurt: {
    duration: 0.42,
    keys: [
      { t: 0, pose: mix(WIDE, { r: { hips: [-10, 10, 0], chest: [-22, 16, 6], head: [-14, -10, 0] }, d: { armR: [-0.8, -0.3, 0.3], foreR: [-0.7, -0.2, 0.6], handR: [-0.8, 0.2, 0.4], armL: [0.85, -0.2, 0.2], foreL: [0.7, 0.1, 0.6] } }) },
      { t: 0.12, pose: mix(WIDE, { at: [0, -0.1, 0], r: { hips: [12, 6, 0], chest: [28, 8, 4], head: [10, -6, 0] }, d: { armR: [-0.6, -0.7, 0.2], foreR: [-0.3, -0.6, 0.6], handR: [-0.7, 0.1, 0.6], armL: [0.5, -0.7, 0.3], foreL: [-0.2, -0.4, 0.8] } }), ease: 'out' },
      { t: 0.42, pose: RELAXED },
    ],
  },
  dead: {
    duration: 1.4,
    keys: [
      { t: 0, pose: mix(WIDE, { r: { hips: [-6, 0, 0], chest: [-20, 0, 0], head: [-20, 0, 0] } }) },
      { t: 0.5, pose: { r: { hips: [8, 0, 0], chest: [26, 0, 0], head: [30, 0, 0], footL: [70, 0, 0], footR: [70, 0, 0] }, d: { thighL: [0.15, -0.95, 0.25], shinL: [0.1, -0.2, -1], thighR: [-0.15, -0.95, 0.2], shinR: [-0.1, -0.2, -1], armR: [-0.4, -0.9, 0.2], foreR: [-0.3, -0.9, 0.3], handR: [-0.5, 0.35, 0.75], armL: [0.3, -0.9, 0.3], foreL: [0, -0.8, 0.6] } }, ease: 'in' },
      { t: 1.4, pose: { r: { hips: [20, 0, 0], chest: [44, 0, 0], head: [34, 0, 0], footL: [70, 0, 0], footR: [70, 0, 0] }, d: { thighL: [0.15, -0.75, 0.6], shinL: [0.1, -0.1, -1], thighR: [-0.15, -0.75, 0.55], shinR: [-0.1, -0.1, -1], armR: [-0.35, -0.9, 0.35], foreR: [-0.2, -0.8, 0.6], handR: [-0.35, 0.95, 0.45], armL: [0.3, -0.85, 0.45], foreL: [-0.1, -0.6, 0.8] } }, ease: 'out' },
    ],
  },
};

export function hunterClips(rig: Rig): Record<string, Clip> {
  return Object.fromEntries(Object.entries(HUNTER).map(([k, def]) => [k, rig.build(def)]));
}

// --------------------------------------------------------- humanoid enemies
/** Wind-up, coil, strike and follow-through poses for one attack family. */
interface StrikeSet {
  windup: Pose;
  coil: Pose;
  mid?: Pose;
  strike: Pose;
  follow: Pose;
}

const STRIKES: Record<string, StrikeSet> = {
  slashR: {
    windup: mix(WIDE, { r: { hips: [4, -28, 0], chest: [0, -46, 0], head: [0, 64, 0] }, d: { armR: [-0.85, 0.35, -0.3], foreR: [-0.7, 0.6, 0], handR: [-0.35, 0.75, -0.55], armL: [0.3, -0.3, 0.9], foreL: [-0.2, 0, 0.95] } }),
    coil: mix(WIDE, { at: [0, -0.06, 0], r: { hips: [6, -34, 0], chest: [2, -56, 0], head: [0, 78, 0] }, d: { armR: [-0.8, 0.4, -0.45], foreR: [-0.65, 0.65, -0.2], handR: [-0.2, 0.6, -0.8], armL: [0.3, -0.2, 0.95], foreL: [-0.2, 0.1, 0.95] } }),
    mid: mix(LUNGE_L, { r: { hips: [10, 0, 0], chest: [8, 0, 0], head: [-6, 0, 0] }, d: { armR: [-0.35, 0.05, 0.92], foreR: [-0.15, 0, 1], handR: [-0.3, 0.05, 1], armL: [0.6, -0.5, 0], foreL: [0.5, -0.4, -0.4] } }),
    strike: mix(LUNGE_L, { r: { hips: [12, 26, 0], chest: [10, 50, 0], head: [-4, -58, 0] }, d: { armR: [0.3, -0.3, 0.9], foreR: [0.8, -0.3, 0.5], handR: [0.85, -0.35, -0.35], armL: [0.7, -0.5, -0.5], foreL: [0.4, -0.6, -0.6] } }),
    follow: mix(LUNGE_L, { at: [0, -0.04, 0], r: { hips: [14, 28, 0], chest: [14, 48, 0], head: [-4, -50, 0] }, d: { armR: [0.3, -0.5, 0.8], foreR: [0.75, -0.5, 0.4], handR: [0.7, -0.45, -0.55], armL: [0.6, -0.7, -0.3], foreL: [0.3, -0.8, -0.3] } }),
  },
  slashL: {
    windup: mix(WIDE, { r: { hips: [6, 28, 0], chest: [4, 48, 0], head: [-2, -66, 0] }, d: { armR: [0.45, 0.1, 0.85], foreR: [0.85, 0.3, 0.3], handR: [0.6, 0.45, -0.65], armL: [0.8, -0.4, -0.2], foreL: [0.5, -0.4, 0.4] } }),
    coil: mix(WIDE, { at: [0, -0.06, 0], r: { hips: [8, 36, 0], chest: [6, 56, 0], head: [-2, -80, 0] }, d: { armR: [0.5, 0.15, 0.8], foreR: [0.9, 0.35, 0.15], handR: [0.45, 0.45, -0.8], armL: [0.85, -0.3, -0.3], foreL: [0.5, -0.3, 0.4] } }),
    mid: mix(LUNGE_R, { r: { hips: [10, 0, 0], chest: [6, 0, 0], head: [-6, 0, 0] }, d: { armR: [-0.3, -0.02, 0.95], foreR: [-0.2, 0, 1], handR: [-0.1, 0, 1], armL: [0.7, -0.4, 0.2], foreL: [0.6, -0.3, 0.5] } }),
    strike: mix(LUNGE_R, { r: { hips: [8, -26, 0], chest: [2, -50, 0], head: [-2, 60, 0] }, d: { armR: [-0.85, -0.05, 0.4], foreR: [-0.9, 0.05, 0.1], handR: [-0.85, 0.02, -0.4], armL: [0.7, -0.3, 0.6], foreL: [0.5, -0.1, 0.8] } }),
    follow: mix(LUNGE_R, { at: [0, -0.04, 0], r: { hips: [10, -26, 0], chest: [6, -46, 0], head: [-4, 54, 0] }, d: { armR: [-0.85, -0.25, 0.25], foreR: [-0.85, -0.2, 0], handR: [-0.7, -0.15, -0.65], armL: [0.6, -0.6, 0.4], foreL: [0.3, -0.4, 0.8] } }),
  },
  sweep: {
    windup: mix(WIDE, { at: [0, -0.1, 0], r: { hips: [8, -44, 0], chest: [6, -58, 0], head: [-4, 92, 0] }, d: { armR: [-0.9, -0.15, -0.1], foreR: [-0.9, -0.1, 0], handR: [-0.7, -0.05, -0.7], armL: [0.2, -0.3, 0.92], foreL: [-0.4, -0.1, 0.9] } }),
    coil: mix(WIDE, { at: [0, -0.16, 0], r: { hips: [10, -54, 0], chest: [8, -66, 0], head: [-4, 108, 0] }, d: { armR: [-0.9, -0.15, -0.25], foreR: [-0.85, -0.1, -0.2], handR: [-0.5, -0.05, -0.85], armL: [0.2, -0.3, 0.92], foreL: [-0.4, -0.1, 0.9] } }),
    mid: mix(WIDE, { at: [0, -0.14, 0], r: { hips: [10, 10, 0], chest: [8, 10, 0], head: [-6, -10, 0] }, d: { armR: [-0.4, -0.15, 0.9], foreR: [-0.25, -0.1, 0.95], handR: [-0.25, -0.05, 1], armL: [0.8, -0.3, 0], foreL: [0.7, -0.3, -0.4] } }),
    strike: mix(WIDE, { at: [0, -0.12, 0], r: { hips: [10, 64, 0], chest: [8, 58, 0], head: [-4, -96, 0] }, d: { armR: [0.1, -0.2, 0.95], foreR: [0.55, -0.2, 0.8], handR: [0.85, -0.1, 0.3], armL: [0.8, -0.4, -0.5], foreL: [0.6, -0.5, -0.6] } }),
    follow: mix(WIDE, { at: [0, -0.08, 0], r: { hips: [10, 58, 0], chest: [10, 52, 0], head: [-4, -84, 0] }, d: { armR: [0.15, -0.4, 0.85], foreR: [0.55, -0.4, 0.7], handR: [0.8, -0.3, 0.1], armL: [0.7, -0.6, -0.3], foreL: [0.4, -0.7, -0.3] } }),
  },
  overhead: {
    windup: mix(WIDE, OVERHEAD, { r: { hips: [-8, 0, 0], chest: [-14, 0, 0], head: [16, 0, 0] } }),
    coil: mix(WIDE, OVERHEAD, { at: [0, 0.02, 0], r: { hips: [-12, 0, 0], chest: [-24, 0, 0], head: [28, 0, 0] } }),
    mid: mix(LUNGE_L, { r: { hips: [6, 0, 0], chest: [10, 0, 0], head: [-8, 0, 0] }, d: { armR: [-0.2, 0.35, 0.9], foreR: [0, 0.2, 1], handR: [0, 0.35, 0.95], armL: [0.2, 0.35, 0.9], foreL: [-0.15, 0.2, 1] } }),
    strike: mix(LUNGE_L, CHOP, { r: { hips: [22, 0, 0], chest: [26, 0, 0], head: [-30, 0, 0] } }),
    follow: mix(LUNGE_L, CHOP, { at: [0, -0.05, 0], r: { hips: [24, 0, 0], chest: [30, 0, 0], head: [-30, 0, 0] } }),
  },
  thrust: {
    windup: mix(WIDE, { r: { hips: [6, -38, 0], chest: [4, -40, 0], head: [-2, 72, 0] }, d: { armR: [-0.6, -0.2, -0.75], foreR: [-0.35, 0.05, 0.9], handR: [0.55, 0.0, 0.84], armL: [0.2, 0, 0.95], foreL: [-0.4, 0.05, 0.9] } }),
    coil: mix(WIDE, { at: [0, -0.12, -0.05], r: { hips: [8, -46, 0], chest: [6, -46, 0], head: [-2, 86, 0] }, d: { armR: [-0.5, -0.15, -0.9], foreR: [-0.3, 0.1, 0.8], handR: [0.7, 0.0, 0.72], armL: [0.3, 0.05, 0.95], foreL: [-0.4, 0.1, 0.9] } }),
    strike: mix(LUNGE_L, { at: [0, -0.05, 0.12], r: { hips: [16, 20, 0], chest: [12, 30, 0], head: [-8, -46, 0] }, d: { armR: [-0.35, 0.02, 0.94], foreR: [-0.45, 0.05, 0.9], handR: [-0.7, 0.18, 0.7], armL: [0.8, -0.4, -0.5], foreL: [0.6, -0.3, -0.7] } }),
    follow: mix(LUNGE_L, { at: [0, -0.06, 0.1], r: { hips: [16, 18, 0], chest: [14, 26, 0], head: [-8, -40, 0] }, d: { armR: [-0.4, -0.12, 0.9], foreR: [-0.45, -0.1, 0.9], handR: [-0.65, 0.12, 0.75], armL: [0.7, -0.6, -0.3], foreL: [0.4, -0.6, -0.4] } }),
  },
  bash: {
    windup: mix(WIDE, { r: { hips: [6, 34, 0], chest: [6, 42, 0], head: [-4, -66, 0] }, d: { armL: [0.7, -0.4, -0.55], foreL: [0.6, 0, 0.2], handL: [0.4, 0.2, 0.7], armR: [-0.4, -0.7, 0.4], foreR: [-0.3, -0.5, 0.7], handR: [-0.3, 0.3, 0.9] } }),
    coil: mix(WIDE, { at: [0, -0.1, -0.06], r: { hips: [8, 42, 0], chest: [8, 50, 0], head: [-4, -80, 0] }, d: { armL: [0.6, -0.4, -0.7], foreL: [0.6, 0, 0], handL: [0.4, 0.2, 0.7], armR: [-0.4, -0.7, 0.4], foreR: [-0.3, -0.5, 0.7], handR: [-0.3, 0.3, 0.9] } }),
    strike: mix(LUNGE_L, { at: [0, -0.04, 0.12], r: { hips: [18, -26, 0], chest: [14, -40, 0], head: [-8, 60, 0] }, d: { armL: [0.35, -0.05, 0.94], foreL: [0.0, 0.15, 1], handL: [0, 0.6, 0.8], armR: [-0.7, -0.6, -0.4], foreR: [-0.5, -0.6, -0.5], handR: [-0.4, 0.1, -0.9] } }),
    follow: mix(LUNGE_L, { at: [0, -0.04, 0.1], r: { hips: [18, -22, 0], chest: [16, -34, 0], head: [-8, 50, 0] }, d: { armL: [0.35, -0.2, 0.9], foreL: [0.05, 0.0, 1], handL: [0, 0.5, 0.85], armR: [-0.7, -0.7, -0.2], foreR: [-0.5, -0.7, -0.3], handR: [-0.4, 0, -0.9] } }),
  },
  cast: {
    windup: mix(STAND, { r: { hips: [2, 0, 0], chest: [4, 0, 0], head: [10, 0, 0] }, d: { armR: [-0.5, -0.4, 0.7], foreR: [0.4, 0.4, 0.8], handR: [0.1, -1, 0.05], armL: [0.5, -0.4, 0.7], foreL: [-0.4, 0.4, 0.8], handL: [-0.3, 0.8, 0.5] } }),
    coil: mix(STAND, { at: [0, 0.12, 0], air: true, r: { hips: [-4, 0, 0], chest: [-14, 0, 0], head: [-10, 0, 0] }, d: { armR: [-0.85, 0.5, 0.1], foreR: [-0.6, 0.85, 0.1], handR: [-0.1, 1, 0], armL: [0.85, 0.5, 0.1], foreL: [0.6, 0.85, 0.1], handL: [0.3, 0.95, 0.1] } }),
    strike: mix(WIDE, { at: [0, -0.1, 0], r: { hips: [14, 0, 0], chest: [20, 0, 0], head: [-14, 0, 0] }, d: { armR: [-0.6, -0.5, 0.6], foreR: [-0.3, -0.7, 0.6], handR: [0, -0.9, 0.4], armL: [0.7, -0.4, 0.6], foreL: [0.5, -0.6, 0.6], handL: [0.4, -0.8, 0.4] } }),
    follow: mix(WIDE, { at: [0, -0.06, 0], r: { hips: [12, 0, 0], chest: [16, 0, 0], head: [-10, 0, 0] }, d: { armR: [-0.6, -0.6, 0.5], foreR: [-0.3, -0.75, 0.55], handR: [0, -0.85, 0.5], armL: [0.6, -0.6, 0.5], foreL: [0.4, -0.7, 0.5] } }),
  },
};
STRIKES.charge = {
  ...STRIKES.thrust!,
  windup: mix(LUNGE_R, STRIKES.thrust!.windup, { r: { hips: [18, -30, 0], chest: [10, -36, 0], head: [-12, 62, 0] } }),
  strike: mix(LUNGE_L, STRIKES.thrust!.strike, { r: { hips: [28, 14, 0], chest: [12, 24, 0], head: [-26, -34, 0] }, d: { handR: [-0.6, 0.5, 0.75] } }),
};

/** Turn a strike set into a clip whose keys line up with the attack's timings. */
export function attackClip(rig: Rig, def: AttackDef, poses: Record<string, StrikeSet>): Clip {
  const s = poses[def.clip];
  if (!s) throw new Error(`No strike poses named "${def.clip}"`);
  const { telegraph: T, active: A, recovery: R } = def;
  const lead = Math.min(0.07, T * 0.2);
  const keys: PoseKey[] = [
    { t: 0, pose: s.windup },
    { t: T * 0.45, pose: s.windup, ease: 'out' },
    { t: T - lead, pose: s.coil, ease: 'inOut' },
  ];
  if (s.mid) keys.push({ t: T + A * 0.15, pose: s.mid, ease: 'in' });
  keys.push({ t: T + A * (s.mid ? 0.75 : 0.3), pose: s.strike, ease: s.mid ? 'linear' : 'in' }, { t: T + A + Math.min(R, 0.25), pose: s.follow, ease: 'out' }, { t: T + A + R, pose: s.follow });
  return rig.build({ duration: T + A + R, keys });
}

interface HumanoidStyle {
  idleArms: Pose;
  /** Stride length multiplier; 0 = hovering, no legs. */
  hover: boolean;
  runDuration: number;
  lean: number;
}

export const STYLES: Record<string, HumanoidStyle> = {
  wraith_blade: {
    hover: true, runDuration: 1.2, lean: 18,
    idleArms: { r: { chest: [8, 0, 0], head: [6, 0, 0] }, d: { armR: [-0.5, -0.85, 0.1], foreR: [-0.35, -0.8, 0.45], handR: [-0.25, -0.35, 0.9], armL: [0.55, -0.7, 0.25], foreL: [0.2, -0.5, 0.8], handL: [0.1, -0.6, 0.8] } },
  },
  void_lancer: {
    hover: false, runDuration: 0.62, lean: 14,
    idleArms: { r: { hips: [2, -24, 0], chest: [4, -10, 0], head: [-2, 32, 0] }, d: { armR: [-0.5, -0.75, -0.3], foreR: [-0.2, -0.35, 0.9], handR: [0.35, 0.12, 0.92], armL: [0.4, -0.5, 0.7], foreL: [-0.3, -0.05, 0.95] } },
  },
  tide_warden: {
    hover: false, runDuration: 1.0, lean: 8,
    idleArms: { r: { hips: [4, 10, 0], chest: [6, 8, 0], head: [-4, -16, 0] }, d: { armL: [0.5, -0.75, 0.4], foreL: [0.0, -0.2, 0.95], handL: [0.1, -0.7, 0.7], armR: [-0.6, -0.8, 0], foreR: [-0.4, -0.75, 0.45], handR: [-0.25, 0.5, 0.8] } },
  },
  ruin_sovereign: {
    hover: false, runDuration: 1.15, lean: 8,
    idleArms: { r: { hips: [0, -12, 0], chest: [2, -6, 0], head: [4, 18, 0] }, d: { armR: [-0.55, -0.82, 0.05], foreR: [-0.4, -0.85, 0.3], handR: [-0.25, -0.42, 0.85], armL: [0.55, -0.8, 0.15], foreL: [0.35, -0.7, 0.6], handL: [0.2, -0.7, 0.6] } },
  },
};

const STAGGER: Pose = mix(WIDE, { r: { hips: [-10, 0, 0], chest: [-26, 0, 8], head: [-22, 0, 0] }, d: { armR: [-0.85, -0.1, 0.2], foreR: [-0.8, 0.2, 0.5], handR: [-0.8, 0.4, 0.3], armL: [0.9, 0, 0.1], foreL: [0.8, 0.3, 0.4] } });
const KNEEL: Pose = { r: { hips: [12, 0, 0], chest: [28, 0, 0], head: [22, 0, 0], footR: [60, 0, 0] }, d: { thighL: [0.18, -0.35, 0.95], shinL: [0.1, -1, -0.05], thighR: [-0.18, -0.98, 0.1], shinR: [-0.1, -0.25, -0.98], armR: [-0.4, -0.85, 0.35], foreR: [-0.25, -0.75, 0.6], handR: [-0.8, 0.45, 0.4], armL: [0.4, -0.85, 0.3], foreL: [0.1, -0.8, 0.5] } };

export function humanoidClips(rig: Rig, style: HumanoidStyle, attacks: readonly AttackDef[]): Record<string, Clip> {
  const idle = mix(STAND, style.idleArms);
  const breathe = mix(idle, { at: [0, style.hover ? 0.07 : -0.015, 0], air: style.hover });
  const stride = (phase: number): Pose => mix(runPose(phase, style.lean), style.idleArms, { r: { hips: [style.lean * 0.6, Math.sin(phase) * 6, 0], chest: [style.lean * 0.5, -Math.sin(phase) * 8, 0], head: [-style.lean * 0.7, 0, 0] } });
  const kneel = style.hover ? mix(KNEEL, { at: [0, -0.32, 0], air: true }) : KNEEL;
  const out: Record<string, Clip> = {
    idle: rig.build({ duration: 2.8, loop: true, keys: [{ t: 0, pose: idle }, { t: 1.4, pose: breathe }, { t: 2.8, pose: idle }] }),
    run: style.hover
      ? rig.build({ duration: style.runDuration, loop: true, keys: [0, 0.5, 1].map((k) => ({ t: k * style.runDuration, pose: mix(style.idleArms, { at: [0, k === 0.5 ? 0.06 : 0, 0], air: true, r: { hips: [style.lean, 0, 0], chest: [style.lean * 0.7, 0, 0], head: [-style.lean, 0, 0] } }) })) })
      : rig.build({ duration: style.runDuration, loop: true, keys: Array.from({ length: 9 }, (_, i) => ({ t: (i / 8) * style.runDuration, pose: stride((i / 8) * Math.PI * 2), ease: 'linear' as const })) }),
    stagger: rig.build({ duration: 0.55, keys: [{ t: 0, pose: STAGGER }, { t: 0.2, pose: mix(STAGGER, { r: { hips: [-14, 0, 0], chest: [-32, 0, 10], head: [-28, 0, 0] } }), ease: 'out' }, { t: 0.55, pose: kneel }] }),
    exposed: rig.build({ duration: 1.2, loop: true, keys: [{ t: 0, pose: kneel }, { t: 0.6, pose: mix(kneel, { r: { chest: [33, 0, 0], head: [28, 0, 0] } }) }, { t: 1.2, pose: kneel }] }),
    ripped: rig.build({ duration: 0.8, keys: [{ t: 0, pose: kneel }, { t: 0.12, pose: mix(STAGGER, { at: [0, 0.12, 0.05], air: true, r: { hips: [-16, 0, 0], chest: [-40, 0, 0], head: [-40, 0, 0] }, d: { armR: [-0.7, -0.5, -0.5], foreR: [-0.6, -0.6, -0.5], armL: [0.7, -0.5, -0.5], foreL: [0.6, -0.6, -0.5] } }), ease: 'snap' }, { t: 0.8, pose: mix(KNEEL, { r: { chest: [44, 0, 0], head: [40, 0, 0] } }) }] }),
    dead: rig.build({ duration: 0.9, keys: [{ t: 0, pose: STAGGER }, { t: 0.35, pose: kneel }, { t: 0.9, pose: mix(kneel, { r: { hips: [30, 0, 0], chest: [46, 0, 0], head: [36, 0, 0] } }) }] }),
    roar: rig.build({ duration: 1.7, keys: [{ t: 0, pose: kneel }, { t: 0.35, pose: STRIKES.cast!.windup }, { t: 0.8, pose: STRIKES.cast!.coil, ease: 'out' }, { t: 1.4, pose: STRIKES.cast!.coil }, { t: 1.7, pose: idle }] }),
  };
  for (const a of attacks) out[a.id] = attackClip(rig, a, STRIKES);
  return out;
}

// ----------------------------------------------------------------- hound
const HOUND_IDLE: Pose = { r: { neck: [-6, 0, 0], head: [10, 0, 0] } };

function gallop(p: number): Pose {
  const f = Math.sin(p);
  const b = Math.sin(p + 2.2);
  const lift = (x: number): number => Math.max(0, Math.cos(x));
  return {
    at: [0, 0.05 * Math.sin(p + 1.2), 0],
    r: {
      hips: [-7 * Math.cos(p), 0, 0], spine: [9 * Math.cos(p), 0, 0], neck: [-6 * f, 0, 0], head: [8 * f, 0, 0],
      armL: [-32 * f - 4, 0, 0], foreL: [48 * lift(p) - 8, 0, 0], armR: [-32 * Math.sin(p + 0.5) - 4, 0, 0], foreR: [48 * lift(p + 0.5) - 8, 0, 0],
      thighL: [-34 * b, 0, 0], shinL: [30 * lift(p + 2.2), 0, 0], footL: [-22 * lift(p + 2.2), 0, 0], thighR: [-34 * Math.sin(p + 2.7), 0, 0], shinR: [30 * lift(p + 2.7), 0, 0], footR: [-22 * lift(p + 2.7), 0, 0],
    },
  };
}

const CROUCH: Pose = { r: { hips: [-8, 0, 0], spine: [6, 0, 0], chest: [10, 0, 0], neck: [-18, 0, 0], head: [4, 0, 0], armL: [34, 0, 6], foreL: [-62, 0, 0], handL: [28, 0, 0], armR: [34, 0, -6], foreR: [-62, 0, 0], handR: [28, 0, 0], thighL: [-30, 0, 0], shinL: [46, 0, 0], footL: [-24, 0, 0], thighR: [-30, 0, 0], shinR: [46, 0, 0], footR: [-24, 0, 0] } };
const HOUND_STRIKES: Record<string, StrikeSet> = {
  pounce: {
    windup: CROUCH,
    coil: mix(CROUCH, { at: [0, -0.05, -0.16], r: { chest: [15, 0, 0], head: [-4, 0, 0], jaw: [18, 0, 0] } }),
    strike: { at: [0, 0.55, 0.1], air: true, r: { hips: [-14, 0, 0], chest: [-10, 0, 0], neck: [10, 0, 0], head: [-14, 0, 0], jaw: [34, 0, 0], armL: [-66, 0, 8], foreL: [24, 0, 0], armR: [-58, 0, -8], foreR: [20, 0, 0], thighL: [46, 0, 0], shinL: [-20, 0, 0], thighR: [40, 0, 0], shinR: [-16, 0, 0] } },
    follow: mix(CROUCH, { r: { head: [14, 0, 0], jaw: [6, 0, 0] } }),
  },
  bite: {
    windup: { r: { chest: [-4, 0, 0], neck: [-26, 20, 0], head: [-6, 10, 0], jaw: [20, 0, 0] } },
    coil: { at: [0, -0.02, -0.1], r: { chest: [-6, 0, 0], neck: [-34, 28, 0], head: [-10, 14, 0], jaw: [34, 0, 0], armL: [10, 0, 0], armR: [10, 0, 0] } },
    strike: { at: [0, -0.02, 0.16], r: { chest: [10, 0, 0], neck: [26, -18, 0], head: [6, -14, 10], jaw: [-2, 0, 0], armL: [-24, 0, 0], armR: [-10, 0, 0] } },
    follow: { r: { chest: [8, 0, 0], neck: [18, -26, 0], head: [6, -20, 14] } },
  },
  howl: {
    windup: mix(CROUCH, { r: { neck: [16, 0, 0], head: [22, 0, 0] } }),
    coil: { r: { chest: [-14, 0, 0], neck: [-44, 0, 0], head: [-32, 0, 0], jaw: [36, 0, 0], armL: [-6, 0, 4], armR: [-6, 0, -4] } },
    strike: mix(CROUCH, { r: { neck: [20, 0, 0], head: [8, 0, 0], jaw: [38, 0, 0] } }),
    follow: mix(CROUCH, { r: { neck: [10, 0, 0], head: [18, 0, 0], jaw: [10, 0, 0] } }),
  },
};

export function houndClips(rig: Rig, attacks: readonly AttackDef[]): Record<string, Clip> {
  const collapse: Pose = mix(CROUCH, { at: [0, -0.1, 0], r: { neck: [24, 0, 0], head: [26, 0, 0], chest: [16, 0, 0] } });
  const reel: Pose = { r: { hips: [6, 0, 10], chest: [-22, 0, 14], neck: [-26, 24, 0], head: [-20, 10, 0], jaw: [30, 0, 0], armL: [-38, 0, 14], foreL: [40, 0, 0], armR: [-20, 0, -10] } };
  const out: Record<string, Clip> = {
    idle: rig.build({ duration: 1.8, loop: true, keys: [{ t: 0, pose: HOUND_IDLE }, { t: 0.9, pose: mix(HOUND_IDLE, { at: [0, -0.02, 0], r: { chest: [3, 0, 0], jaw: [10, 0, 0], tail1: [0, 12, 0] } }) }, { t: 1.8, pose: HOUND_IDLE }] }),
    run: rig.build({ duration: 0.46, loop: true, keys: Array.from({ length: 9 }, (_, i) => ({ t: (i / 8) * 0.46, pose: gallop((i / 8) * Math.PI * 2), ease: 'linear' as const })) }),
    stagger: rig.build({ duration: 0.55, keys: [{ t: 0, pose: reel }, { t: 0.22, pose: reel }, { t: 0.55, pose: collapse }] }),
    exposed: rig.build({ duration: 1, loop: true, keys: [{ t: 0, pose: collapse }, { t: 0.5, pose: mix(collapse, { r: { neck: [30, 0, 0], head: [30, 0, 0] } }) }, { t: 1, pose: collapse }] }),
    ripped: rig.build({ duration: 0.8, keys: [{ t: 0, pose: collapse }, { t: 0.12, pose: mix(reel, { at: [0, 0.2, 0], air: true }), ease: 'snap' }, { t: 0.8, pose: collapse }] }),
    dead: rig.build({ duration: 0.7, keys: [{ t: 0, pose: reel }, { t: 0.7, pose: collapse }] }),
    roar: rig.build({ duration: 1.4, keys: [{ t: 0, pose: HOUND_IDLE }, { t: 0.6, pose: HOUND_STRIKES.howl!.coil }, { t: 1.4, pose: HOUND_IDLE }] }),
  };
  for (const a of attacks) out[a.id] = attackClip(rig, a, HOUND_STRIKES);
  return out;
}
