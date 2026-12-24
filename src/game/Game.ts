/**
 * Owns the loop and the run: loading, title, five floors, drafts, results.
 *
 * requestAnimationFrame -> real time -> TimeController (hit-stop, slow motion)
 * -> fixed 60 Hz simulation -> interpolated view update -> render. React only
 * ever sees HudStore snapshots.
 */
import { Scene, Vector3 } from 'three';
import { Sfx } from './audio/Sfx';
import { type BannerTone, Combat } from './combat/Combat';
import { EchoDeck, type EchoOffer, type EchoSlot, SLOT_NAMES } from './combat/EchoDeck';
import { FIXED_DT, MAX_FRAME_DT, SKILL } from './config/balance';
import { ECHOES } from './config/echoes';
import { FLOORS } from './config/floors';
import { Telemetry } from './debug/telemetry';
import { AssetLibrary } from './engine/AssetLibrary';
import { CameraRig } from './engine/CameraRig';
import { DisposalRegistry } from './engine/DisposalRegistry';
import { InputManager } from './engine/InputManager';
import { RenderPipeline } from './engine/RenderPipeline';
import { TimeController } from './engine/TimeController';
import { Player } from './entities/Player';
import { DamageNumbers } from './hud/DamageNumbers';
import { type BannerHud, type HudSnapshot, type PerfSnapshot, Store } from './hud/HudStore';
import { renderPortraits } from './engine/portraits';
import type { ArchetypeId, GamePhase } from './types';
import { Effects } from './vfx/Effects';
import { Arena } from './world/Arena';

const HUD_INTERVAL = 1 / 15;
const PERF_INTERVAL = 0.25;
const START_DECK: readonly ArchetypeId[] = ['wraith_blade', 'cinder_hound', 'tide_warden'];
/** Severing the Sovereign binds it for the next climb. */
const VICTOR_DECK: readonly ArchetypeId[] = ['ruin_sovereign', 'cinder_hound', 'tide_warden'];

export interface GameOptions {
  dpr?: number;
  adaptive?: boolean;
  shadowSize?: number;
  samples?: number;
  seed?: number;
}

interface FloorCheckpoint {
  slots: EchoSlot[];
  hunger: number;
  hp: number;
}

export class Game {
  readonly registry = new DisposalRegistry();
  readonly deck = new EchoDeck(START_DECK);
  readonly time = new TimeController();
  readonly telemetry = new Telemetry();
  readonly camera = new CameraRig();
  readonly sfx = new Sfx();
  readonly assets: AssetLibrary;
  readonly pipeline: RenderPipeline;
  readonly input: InputManager;
  readonly numbers: DamageNumbers;
  readonly hud: Store<HudSnapshot>;
  readonly perf: Store<PerfSnapshot | null> = new Store<PerfSnapshot | null>(null);

  /** Data URLs of rendered echo busts for the UI. */
  portraits: Partial<Record<ArchetypeId, string>> = {};
  phase: GamePhase = 'boot';
  phaseTime = 0;
  floorIndex = 0;
  player!: Player;
  combat: Combat | null = null;
  arena: Arena | null = null;
  paused = false;
  muted = false;
  /** While set, requestAnimationFrame does nothing and tooling steps the game itself. */
  manual = false;
  perfVisible = false;

  private readonly scene = new Scene();
  private fx!: Effects;
  private readonly abort = new AbortController();
  private readonly observer: ResizeObserver;
  private raf = 0;
  private last = 0;
  private accumulator = 0;
  private hudIn = 0;
  private perfIn = 0;
  private hudDirty = true;
  private banner: BannerHud | null = null;
  private bannerLeft = 0;
  private bannerId = 0;
  private loading = 0;
  private error: string | null = null;
  private fade = 1;
  private fadeTarget = 0;
  private afterFade: (() => void) | null = null;
  private checkpoint: FloorCheckpoint | null = null;
  private frames: number[] = [];
  private disposed = false;
  private rngState: number;
  private readonly shadowSize: number;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    numbersHost: HTMLElement,
    opts: GameOptions = {},
  ) {
    this.rngState = (opts.seed ?? Date.now()) >>> 0;
    this.shadowSize = opts.shadowSize ?? 1536;
    this.assets = new AssetLibrary(this.registry);
    this.pipeline = new RenderPipeline(canvas, this.registry.scope('pipeline'), { samples: opts.samples ?? 4, maxDpr: opts.dpr ?? 2 });
    if (opts.adaptive !== undefined) this.pipeline.setQuality({ adaptive: opts.adaptive });
    this.input = new InputManager(canvas);
    this.numbers = new DamageNumbers(numbersHost);
    this.hud = new Store(this.snapshot());
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();

    const signal = this.abort.signal;
    window.addEventListener('keydown', this.onKey, { signal });
    window.addEventListener('pointerdown', () => this.sfx.unlock(), { signal });
    document.addEventListener('pointerlockchange', this.onLockChange, { signal });
    document.addEventListener('visibilitychange', () => document.hidden && this.setPaused(true), { signal });
  }

  /** mulberry32: small, seedable, good enough for combat rolls. */
  readonly rng = (): number => {
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = this.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  async boot(): Promise<void> {
    try {
      await this.assets.load((f) => {
        this.loading = f;
        this.flushHud();
      });
      if (this.disposed) return;
      this.portraits = renderPortraits(this.pipeline.renderer, this.assets, this.registry);
      this.resize();
      const shared = this.registry.scope('shared');
      this.fx = new Effects(this.scene, shared);
      this.fx.cores.setupAfterimages(() => this.assets.hunter(), '#8f5cff');
      this.player = new Player(this.assets.hunter(), shared);
      this.scene.add(this.player.root);
      this.toTitle();
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    } catch (e) {
      if (this.disposed) return;
      this.error = e instanceof Error ? e.message : String(e);
      console.error(e);
      this.flushHud();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.observer.disconnect();
    this.teardownFloor();
    this.input.dispose();
    this.numbers.dispose();
    this.sfx.dispose();
    this.registry.disposeAll();
    this.pipeline.dispose();
  }

  // ------------------------------------------------------------------- flow
  private setPhase(p: GamePhase): void {
    this.phase = p;
    this.phaseTime = 0;
    const playing = p === 'intro' || p === 'combat' || p === 'clear';
    this.input.enabled = playing && !this.paused;
    this.input.clear();
    if (!playing) this.input.releasePointerLock();
    this.hudDirty = true;
  }

  toTitle(): void {
    this.paused = false;
    this.buildFloor(0);
    this.player.reset(1.9, 0.4, Math.PI * 0.02);
    this.camera.mode = 'cinematic';
    this.camera.setCinematic({ yaw: -0.16, pitch: 0.03, distance: 3.2, height: 1.08, drift: 0.05, shift: -0.95 });
    this.fadeIn();
    this.setPhase('title');
  }

  /** Begin a fresh run from floor one. */
  startRun(): void {
    this.sfx.unlock();
    this.sfx.play('ui');
    const deck = this.phase === 'victory' ? VICTOR_DECK : START_DECK;
    this.telemetry.reset();
    this.deck.reset(deck);
    this.player.hp = this.player.maxHp;
    this.fadeTo(() => this.enterFloor(0));
  }

  /** Retry the current floor with the deck and HP it was entered with. */
  retryFloor(): void {
    const c = this.checkpoint;
    if (!c) return this.startRun();
    this.sfx.play('ui');
    this.telemetry.outcome = 'in progress';
    this.fadeTo(() => {
      this.deck.restore(c.slots, c.hunger);
      this.player.hp = c.hp;
      this.enterFloor(this.floorIndex);
    });
  }

  quitToTitle(): void {
    this.fadeTo(() => this.toTitle());
  }

  enterFloor(index: number): void {
    this.floorIndex = index;
    this.paused = false;
    this.checkpoint = { slots: this.deck.slots.map((s) => ({ ...s })), hunger: this.deck.hunger, hp: Math.max(this.player.hp, this.player.maxHp * 0.5) };
    this.buildFloor(index);
    const floor = FLOORS[index]!;
    this.telemetry.enterFloor(floor.index);
    for (const s of this.deck.slots) s.cooldown = 0;
    this.player.hp = Math.max(this.player.hp, 1);
    this.player.reset(0, 7.5, Math.PI);
    this.camera.mode = 'follow';
    this.camera.locked = false;
    this.camera.snap(Math.PI);
    this.showBanner(floor.name, floor.subtitle, 'floor', 2.1);
    this.fadeIn();
    this.setPhase('intro');
  }

  skipIntro(): void {
    this.fade = this.fadeTarget = 0;
    this.phaseTime = 10;
  }

  private buildFloor(index: number): void {
    this.teardownFloor();
    const floor = FLOORS[index]!;
    const scope = this.registry.scope(`floor-${floor.index}`);
    this.arena = new Arena(floor, this.assets, this.scene, scope, this.shadowSize);
    this.combat = new Combat(
      {
        player: this.player, deck: this.deck, assets: this.assets, fx: this.fx, sfx: this.sfx, numbers: this.numbers, camera: this.camera, time: this.time,
        telemetry: this.telemetry, grade: this.pipeline.grade, input: this.input, rng: this.rng,
      },
      {
        onCleared: () => this.onCleared(),
        onPlayerDown: () => {
          this.telemetry.outcome = 'defeat';
          this.after(1.7, () => this.setPhase('defeat'));
        },
        onBanner: (t, s, tone) => this.showBanner(t, s, tone, 2.2),
        onChange: () => (this.hudDirty = true),
      },
      this.arena,
      floor,
      scope,
    );
    this.time.reset();
    this.pending = null;
  }

  private teardownFloor(): void {
    if (!this.arena) return;
    this.combat?.releaseEffects();
    this.arena.dispose();
    this.registry.scope(`floor-${this.arena.floor.index}`).dispose();
    this.pipeline.renderer.renderLists.dispose();
    this.arena = null;
    this.combat = null;
  }

  private onCleared(): void {
    const last = this.floorIndex === FLOORS.length - 1;
    this.setPhase('clear');
    this.sfx.play('clear');
    this.showBanner(last ? 'The pact is severed' : 'Floor cleared', last ? 'Khế ước đã đứt' : FLOORS[this.floorIndex]!.name, 'clear', 2.2);
    this.after(last ? 2.6 : 1.9, () => {
      if (last) {
        this.telemetry.outcome = 'victory';
        this.camera.mode = 'front';
        this.setPhase('victory');
      } else this.openDraft();
    });
  }

  openDraft(): void {
    const offers = this.combat!.offers;
    if (!offers.length) offers.push({ archetype: FLOORS[this.floorIndex]!.coreFallback, stars: 1, extracted: false });
    // Extracted, higher-star cores first.
    offers.sort((a, b) => b.stars - a.stars);
    this.camera.mode = 'front';
    this.setPhase('draft');
  }

  /** Resolve the between-floor choice and climb. */
  resolveDraft(choice: 'keep' | 'devour', slot: number, offerIndex: number): void {
    if (this.phase !== 'draft') return;
    const offer: EchoOffer | undefined = this.combat!.offers[offerIndex];
    const bound = this.deck.slots[slot];
    if (!offer || !bound) return;
    const name = ECHOES[bound.archetype].name;
    const incoming = ECHOES[offer.archetype].name;
    if (choice === 'keep') {
      if (!this.deck.canUpgrade(slot)) return;
      this.deck.keep(slot);
      this.telemetry.add('healed', this.player.heal(this.player.maxHp * 0.3));
      this.telemetry.draft(`**Keep** ${name} in ${SLOT_NAMES[slot]}, now ${'★'.repeat(this.deck.slots[slot]!.stars)} (fed the ${incoming} core)`);
    } else {
      this.deck.devour(slot, offer);
      this.telemetry.draft(`**Devour** ${name} in ${SLOT_NAMES[slot]}, bound ${incoming} ${'★'.repeat(offer.stars)}, Soul Hunger ${this.deck.hunger}`);
    }
    this.sfx.play('overload');
    this.setPhase('clear');
    this.input.enabled = false;
    this.fadeTo(() => this.enterFloor(this.floorIndex + 1));
  }

  setPaused(p: boolean): void {
    if (p && this.phase !== 'intro' && this.phase !== 'combat' && this.phase !== 'clear') return;
    this.paused = p;
    this.input.enabled = !p && (this.phase === 'intro' || this.phase === 'combat' || this.phase === 'clear');
    if (p) this.input.releasePointerLock();
    this.flushHud();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.sfx.setMuted(m);
    this.flushHud();
  }

  setPerfVisible(v: boolean): void {
    this.perfVisible = v;
    if (!v) this.perf.set(null);
    else this.perfIn = 0;
  }

  showBanner(title: string, sub: string, tone: BannerTone, seconds: number): void {
    this.banner = { id: ++this.bannerId, title, sub, tone };
    this.bannerLeft = seconds;
    this.hudDirty = true;
  }

  private pending: { left: number; run: () => void } | null = null;
  /** Run once after some real seconds; dropped if the floor is rebuilt first. */
  private after(seconds: number, run: () => void): void {
    this.pending = { left: seconds, run };
  }

  private fadeTo(run: () => void): void {
    if (this.afterFade) return;
    this.fadeTarget = 1;
    this.afterFade = run;
  }

  private fadeIn(): void {
    this.fade = 1;
    this.fadeTarget = 0;
  }

  // ------------------------------------------------------------------- loop
  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000;
    this.last = now;
    const real = Math.min(Math.max(raw, 0), MAX_FRAME_DT);
    // While stepped by hand, frames are drawn only by advance(); the canvas keeps the last one.
    if (this.manual) return;
    this.tick(real);
    this.pipeline.watch(raw);
    this.draw();
    this.samplePerf(raw);
  };

  /** Advance the game by real seconds, without drawing. */
  tick(real: number): void {
    this.input.tick(real);
    const dt = this.paused ? 0 : real * this.time.update(real);
    if (!this.paused) this.runTimers(real);
    if (this.phase === 'intro' && this.phaseTime > 1.5 && this.combat) {
      this.setPhase('combat');
      this.combat.startWaves();
    }

    this.accumulator += dt;
    const enemyScale = this.time.enemyScale;
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;
      if (this.input.consume('lock')) this.combat?.toggleLock();
      this.combat?.step(FIXED_DT, enemyScale);
    }
    const alpha = this.accumulator / FIXED_DT;

    if (!this.player || !this.arena || !this.combat) return;
    this.player.render(alpha, dt);
    this.combat.render(alpha, dt, enemyScale);
    const focus = this.combat.focus;
    this.camera.update(
      this.paused ? 0 : real * Math.max(0.35, dt / Math.max(real, 1e-6)),
      { position: this.player.view, yaw: this.player.viewYaw, target: focus && focus.ai.alive ? FOCUS.copy(focus.view) : null, targetHeight: this.combat.focusHeight },
      this.input.takeLook(real),
      this.arena.playRadius + 3.5,
    );
    this.camera.camera.updateMatrixWorld();
    this.arena.update(dt, this.player.view);
    this.fx.update(dt, this.camera.camera);
    this.numbers.update(this.paused ? 0 : real, this.camera.camera, this.canvas.clientWidth, this.canvas.clientHeight);
    this.pipeline.update(this.paused ? 0 : real);
    this.pipeline.grade.dilate = this.time.dilation;
    this.pipeline.grade.fade = this.fade;

    this.hudIn -= real;
    if (this.hudDirty || this.hudIn <= 0) this.flushHud();
  }

  private runTimers(real: number): void {
    this.phaseTime += real;
    if (this.bannerLeft > 0 && (this.bannerLeft -= real) <= 0) {
      this.banner = null;
      this.hudDirty = true;
    }
    if (this.pending && (this.pending.left -= real) <= 0) {
      const { run } = this.pending;
      this.pending = null;
      run();
    }
    const step = real / 0.42;
    this.fade += Math.sign(this.fadeTarget - this.fade) * Math.min(step, Math.abs(this.fadeTarget - this.fade));
    if (this.afterFade && this.fade >= 1) {
      const run = this.afterFade;
      this.afterFade = null;
      run();
    }
  }

  draw(): void {
    this.pipeline.render(this.scene, this.camera.camera);
  }

  private resize(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.pipeline.resize(w, h);
    this.camera.resize(w / h);
  }

  // -------------------------------------------------------------- snapshots
  flushHud(): void {
    this.hudDirty = false;
    this.hudIn = HUD_INTERVAL;
    this.hud.set(this.snapshot());
  }

  private snapshot(): HudSnapshot {
    const floor = FLOORS[this.floorIndex]!;
    const c = this.combat;
    const p = this.player as Player | undefined;
    const e = c?.boss ?? c?.focus ?? null;
    const extract = p?.alive && this.phase === 'combat' && p.state !== 'extract' ? (c?.extractTarget() ?? null) : null;
    return {
      phase: this.phase,
      loading: this.loading,
      error: this.error,
      floor: { index: floor.index, total: FLOORS.length, name: floor.name, subtitle: floor.subtitle },
      wave: { index: Math.max(0, c?.waveIndex ?? 0) + 1, total: floor.waves.length },
      hp: p?.hp ?? 1,
      maxHp: p?.maxHp ?? 1,
      barrier: p?.barrier ?? 0,
      hunger: this.deck.hunger,
      skill: { cooldown: p?.skillCooldown ?? 0, max: SKILL.cooldown },
      target: e && {
        name: e.name, archetype: e.ai.id, hp: e.ai.hp, maxHp: e.ai.maxHp, toughness: e.ai.toughness, maxToughness: e.ai.maxToughness,
        state: e.ai.state, boss: e.ai.boss, phase: e.ai.phase, phases: e.ai.phases,
      },
      locked: this.camera.locked,
      slots: this.deck.slots.map((s) => ({ ...s })),
      resonance: this.deck.resonance,
      prompt: extract ? (extract.ai.doomed ? 'sever' : 'extract') : null,
      banner: this.banner,
      offers: this.phase === 'draft' ? (c?.offers.map((o) => ({ ...o })) ?? []) : [],
      paused: this.paused,
      muted: this.muted,
    };
  }

  private samplePerf(raw: number): void {
    this.frames.push(raw);
    if (this.frames.length > 90) this.frames.shift();
    if (!this.perfVisible) return;
    this.perfIn -= raw;
    if (this.perfIn > 0) return;
    this.perfIn = PERF_INTERVAL;
    this.perf.set(this.measure());
  }

  measure(): PerfSnapshot {
    const { info } = this.pipeline.renderer;
    const mean = this.frames.reduce((a, b) => a + b, 0) / Math.max(1, this.frames.length);
    const size = this.pipeline.renderer.domElement;
    return {
      fps: mean > 0 ? 1 / mean : 0,
      frameMs: mean * 1000,
      worstMs: Math.max(0, ...this.frames) * 1000,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      tracked: this.registry.counts().total,
      trackedFloor: this.arena ? this.registry.counts(`floor-${this.arena.floor.index}`).total : 0,
      disposed: this.registry.disposed,
      dpr: this.pipeline.renderer.getPixelRatio(),
      width: size.width,
      height: size.height,
    };
  }

  exportTelemetry(notes?: readonly string[]): string {
    return this.telemetry.toMarkdown({
      deck: this.deck.slots.map((s, i) => ({ slot: SLOT_NAMES[i]!, archetype: s.archetype, stars: s.stars })),
      hunger: this.deck.hunger,
      resonance: `${this.deck.resonance.name} (${this.deck.resonance.effect})`,
      notes,
    });
  }

  // ------------------------------------------------------------------ input
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    this.sfx.unlock();
    if (e.code === 'Escape' || (e.code === 'KeyP' && this.phase !== 'title')) this.setPaused(!this.paused);
    else if (e.code === 'KeyM') this.setMuted(!this.muted);
    else if (e.code === 'F3' || e.code === 'Backquote') {
      e.preventDefault();
      this.setPerfVisible(!this.perfVisible);
    }
  };

  private hadLock = false;
  private readonly onLockChange = (): void => {
    const locked = document.pointerLockElement === this.canvas;
    // The browser swallows Escape while the pointer is locked, so losing the lock mid-fight means pause.
    if (this.hadLock && !locked && this.input.enabled) this.setPaused(true);
    this.hadLock = locked;
  };
}

const FOCUS = new Vector3();
