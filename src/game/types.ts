export const ARCHETYPES = ['wraith_blade', 'void_lancer', 'cinder_hound', 'tide_warden', 'ruin_sovereign'] as const;
export type ArchetypeId = (typeof ARCHETYPES)[number];

export type ElementId = 'umbra' | 'ember' | 'tide' | 'ruin';

export const ENEMY_STATES = [
  'IDLE',
  'APPROACH',
  'TELEGRAPH',
  'ACTIVE_HITBOX',
  'RECOVERY',
  'STAGGERED',
  'CORE_EXPOSED',
  'DEAD',
] as const;
export type EnemyState = (typeof ENEMY_STATES)[number];

export type PlayerState = 'idle' | 'run' | 'attack' | 'dodge' | 'guard' | 'parry' | 'skill' | 'extract' | 'summon' | 'hurt' | 'dead';

export type GamePhase = 'boot' | 'title' | 'intro' | 'combat' | 'clear' | 'draft' | 'victory' | 'defeat';

export type CameraMode = 'follow' | 'lock' | 'cinematic' | 'overhead' | 'front';

export type Vec3 = readonly [number, number, number];

/** Hitbox footprints, tested on the ground plane relative to the attacker. */
export type HitShape =
  | { kind: 'arc'; radius: number; angle: number }
  | { kind: 'line'; length: number; width: number }
  | { kind: 'circle'; radius: number; offset: number };

export interface AttackDef {
  id: string;
  /** Animation set used for wind-up, strike and follow-through. */
  clip: string;
  telegraph: number;
  active: number;
  recovery: number;
  /** Distance band in which the AI may pick this attack. */
  range: readonly [number, number];
  shape: HitShape;
  damage: number;
  /** false = crimson telegraph: must be dodged, cannot be guarded. */
  parryable: boolean;
  /** Metres travelled forward during the active window. */
  lunge: number;
  weight: number;
  cooldown: number;
  /** Follow-up attack id, entered straight from the active window. */
  chain?: string;
  /** First boss phase in which the attack is available. */
  phase?: number;
  /** Extra effect when the hitbox opens. */
  burst?: 'shockwave' | 'rain';
  /** Only reachable through `chain`. */
  chainOnly?: boolean;
}
