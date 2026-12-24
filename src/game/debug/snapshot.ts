/**
 * window.__HOLLOW_PACT__: inspect and drive the running game from the console
 * or from Playwright. Actions go through the same code paths as real input.
 */
import type { DisposalRegistry } from '../engine/DisposalRegistry';
import { FLOORS } from '../config/floors';
import type { VirtualInput } from '../engine/InputManager';
import type { Game } from '../Game';
import type { PerfSnapshot } from '../hud/HudStore';
import { ARCHETYPES, type ArchetypeId, type CameraMode, type EnemyState, type GamePhase, type PlayerState } from '../types';

export interface EnemySnapshot {
  id: number;
  archetype: ArchetypeId;
  state: EnemyState;
  stateTime: number;
  hp: number;
  maxHp: number;
  toughness: number;
  maxToughness: number;
  phase: number;
  doomed: boolean;
  x: number;
  z: number;
  distance: number;
  attack: string | null;
  parryable: boolean;
  /** Seconds until the current telegraph lands, or null. */
  impactIn: number | null;
}

export interface StateSnapshot {
  phase: GamePhase;
  phaseTime: number;
  floor: number;
  wave: number;
  timeScale: number;
  enemyScale: number;
  player: { state: PlayerState; stateTime: number; hp: number; maxHp: number; barrier: number; x: number; z: number; yaw: number; skillCooldown: number; comboStep: number };
  enemies: EnemySnapshot[];
  deck: { slots: { archetype: ArchetypeId; stars: number; cooldown: number }[]; resonance: string; tier: string; hunger: number };
  offers: { archetype: ArchetypeId; stars: number }[];
  /** Falling blades and other delayed ground attacks. */
  hazards: { x: number; z: number; radius: number; impactIn: number }[];
  canExtract: boolean;
  camera: { mode: CameraMode; locked: boolean; yaw: number };
  gpu: { geometries: number; textures: number; programs: number; tracked: ReturnType<DisposalRegistry['counts']>; scopes: string[] };
}

export interface HollowPactDebug {
  getState(): StateSnapshot;
  /** Go to floor 1-5. `skipIntro` drops straight into the first wave. */
  jumpFloor(floor: number, skipIntro?: boolean): void;
  forceCoreDrop(archetype?: ArchetypeId): void;
  /** Bring the focused enemy into reach with an attack that lands in `lead` seconds. */
  stageAttack(lead: number): void;
  /** Stage an incoming attack and guard it inside the parry window. */
  triggerParry(): void;
  /** Break the focused enemy if needed and start pulling its core. */
  triggerExtract(): void;
  switchCamera(mode: CameraMode): void;
  setDeck(archetypes: ArchetypeId[], stars?: number, hunger?: number): void;
  summon(slot?: number): void;
  openDraft(): void;
  setBossPhase(phase: number): void;
  spawn(archetype: ArchetypeId): void;
  clearFloor(): void;
  godMode(on: boolean): void;
  setInput(input: VirtualInput | null): void;
  /** Stop the clock and step it by hand. */
  pause(): void;
  resume(): void;
  /** Simulate this many seconds at 60 Hz and draw the result. The clock stays stopped afterwards. */
  advance(seconds: number, draw?: boolean): void;
  setTimeScale(scale: number): void;
  setQuality(q: { dpr?: number; adaptive?: boolean }): void;
  perf(): PerfSnapshot;
  exportTelemetry(notes?: string[]): string;
}

declare global {
  interface Window {
    __HOLLOW_PACT__?: HollowPactDebug;
  }
}

export function installDebug(game: Game): () => void {
  const fight = () => {
    if (!game.combat) throw new Error('No floor is loaded yet');
    return game.combat;
  };
  const press = (a: 'skill' | 'guard' | 'summon' | 'slot1' | 'slot2' | 'slot3'): void => {
    game.player.forceState('idle');
    game.input.setVirtual({ press: [a] });
    game.input.setVirtual(null);
  };

  const api: HollowPactDebug = {
    getState() {
      const c = fight();
      const p = game.player;
      const { info } = game.pipeline.renderer;
      return {
        phase: game.phase,
        phaseTime: game.phaseTime,
        floor: FLOORS[game.floorIndex]!.index,
        wave: c.waveIndex + 1,
        timeScale: game.time.timeScale,
        enemyScale: game.time.enemyScale,
        player: { state: p.state, stateTime: p.time, hp: p.hp, maxHp: p.maxHp, barrier: p.barrier, x: p.pos.x, z: p.pos.z, yaw: p.yaw, skillCooldown: p.skillCooldown, comboStep: p.comboIndex + 1 },
        enemies: c.enemies.map((e) => ({
          id: e.id, archetype: e.ai.id, state: e.ai.state, stateTime: e.ai.time, hp: e.ai.hp, maxHp: e.ai.maxHp, toughness: e.ai.toughness, maxToughness: e.ai.maxToughness,
          phase: e.ai.phase, doomed: e.ai.doomed, x: e.ai.x, z: e.ai.z, distance: Math.hypot(e.ai.x - p.pos.x, e.ai.z - p.pos.z) - e.ai.info.radius,
          attack: e.ai.attack?.id ?? null, parryable: e.ai.attack?.parryable ?? false,
          impactIn: e.ai.attack && e.ai.state === 'TELEGRAPH' ? e.ai.attack.telegraph * e.ai.tempo - e.ai.time : null,
        })),
        deck: { slots: game.deck.slots.map(({ archetype, stars, cooldown }) => ({ archetype, stars, cooldown })), resonance: game.deck.resonance.name, tier: game.deck.resonance.tier, hunger: game.deck.hunger },
        offers: c.offers.map(({ archetype, stars }) => ({ archetype, stars })),
        hazards: c.incoming,
        canExtract: c.extractTarget() !== null,
        camera: { mode: game.camera.mode, locked: game.camera.locked, yaw: game.camera.yaw },
        gpu: { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0, tracked: game.registry.counts(), scopes: game.registry.scopeNames },
      };
    },
    jumpFloor(floor, skipIntro = false) {
      if (!FLOORS[floor - 1]) throw new RangeError(`Floor must be 1-${FLOORS.length}`);
      game.player.hp = game.player.maxHp;
      game.enterFloor(floor - 1);
      if (skipIntro) game.skipIntro();
    },
    forceCoreDrop(archetype = ARCHETYPES[Math.floor(Math.random() * 4)]!) {
      const p = game.player;
      fight().dropCore(archetype, p.pos.clone().set(p.pos.x + Math.sin(p.yaw) * 2.5, 1.2, p.pos.z + Math.cos(p.yaw) * 2.5), 1, false);
    },
    stageAttack(lead) {
      if (!fight().stageAttack(lead)) throw new Error('No enemy to attack with');
    },
    triggerParry() {
      api.stageAttack(0.1);
      press('guard');
    },
    triggerExtract() {
      if (!fight().stageExposed()) throw new Error('No enemy to extract from');
      press('skill');
    },
    switchCamera(mode) {
      game.camera.mode = mode;
    },
    setDeck(archetypes, stars = 1, hunger = game.deck.hunger) {
      if (archetypes.length !== 3) throw new RangeError('A deck holds exactly three echoes');
      game.deck.restore(archetypes.map((archetype) => ({ archetype, stars })), hunger);
      game.flushHud();
    },
    summon(slot) {
      press(slot === undefined ? 'summon' : (`slot${slot + 1}` as 'slot1'));
    },
    openDraft: () => game.openDraft(),
    setBossPhase(phase) {
      const boss = fight().boss;
      if (!boss) throw new Error('The Sovereign is only on floor 5');
      boss.ai.forcePhase(phase, fight());
    },
    spawn(archetype) {
      fight().spawn(archetype, 0, 0);
    },
    clearFloor: () => fight().wipe(),
    godMode(on) {
      fight().godMode = on;
    },
    setInput: (v) => game.input.setVirtual(v),
    pause() {
      game.manual = true;
    },
    resume() {
      game.manual = false;
    },
    advance(seconds, draw = true) {
      game.manual = true;
      const n = Math.max(1, Math.round(seconds * 60));
      for (let i = 0; i < n; i++) game.tick(1 / 60);
      if (!draw) return;
      game.draw();
      game.flushHud();
    },
    setTimeScale(scale) {
      game.time.timeScale = scale;
    },
    setQuality: (q) => game.pipeline.setQuality(q),
    perf: () => game.measure(),
    exportTelemetry: (notes) => game.exportTelemetry(notes),
  };
  window.__HOLLOW_PACT__ = api;
  return () => {
    if (window.__HOLLOW_PACT__ === api) delete window.__HOLLOW_PACT__;
  };
}
