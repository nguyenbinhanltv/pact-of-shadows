/**
 * One-way bridge from the game loop to React. The loop publishes immutable
 * snapshots at about 15 Hz (sooner after an event); components subscribe
 * through useSyncExternalStore and never touch game objects.
 */
import type { EchoOffer, Resonance } from '../combat/EchoDeck';
import type { BannerTone } from '../combat/Combat';
import type { ArchetypeId, EnemyState, GamePhase } from '../types';

export interface TargetHud {
  name: string;
  archetype: ArchetypeId;
  hp: number;
  maxHp: number;
  toughness: number;
  maxToughness: number;
  state: EnemyState;
  boss: boolean;
  phase: number;
  phases: number;
}

export interface SlotHud {
  archetype: ArchetypeId;
  stars: number;
  cooldown: number;
  cooldownMax: number;
}

export interface BannerHud {
  id: number;
  title: string;
  sub: string;
  tone: BannerTone;
}

export interface HudSnapshot {
  phase: GamePhase;
  loading: number;
  error: string | null;
  floor: { index: number; total: number; name: string; subtitle: string };
  wave: { index: number; total: number };
  hp: number;
  maxHp: number;
  barrier: number;
  hunger: number;
  skill: { cooldown: number; max: number };
  target: TargetHud | null;
  locked: boolean;
  slots: readonly SlotHud[];
  resonance: Resonance;
  prompt: 'extract' | 'sever' | null;
  banner: BannerHud | null;
  offers: readonly EchoOffer[];
  paused: boolean;
  muted: boolean;
}

export interface PerfSnapshot {
  fps: number;
  frameMs: number;
  worstMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  tracked: number;
  trackedFloor: number;
  disposed: number;
  dpr: number;
  width: number;
  height: number;
}

export class Store<T> {
  private readonly listeners = new Set<() => void>();
  constructor(private value: T) {}

  readonly get = (): T => this.value;

  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  set(value: T): void {
    this.value = value;
    for (const fn of this.listeners) fn();
  }
}
