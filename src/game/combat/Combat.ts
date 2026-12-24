/**
 * Resolves everything that happens between the hunter, enemies and summoned
 * echoes: hit tests, parries, perfect dodges, extraction, cores and waves.
 * Runs on the fixed step. Visuals are fired through the shared effect pools.
 */
import { Vector3 } from 'three';
import type { AIWorld, EnemyAI } from '../ai/EnemyAI';
import type { Sfx } from '../audio/Sfx';
import { type ComboStep, CORE, PARRY, PLAYER, SKILL } from '../config/balance';
import { ECHOES, ELEMENTS } from '../config/echoes';
import type { FloorDef } from '../config/floors';
import type { Telemetry } from '../debug/telemetry';
import type { AssetLibrary } from '../engine/AssetLibrary';
import { angleDelta, type CameraRig } from '../engine/CameraRig';
import type { DisposalScope } from '../engine/DisposalRegistry';
import type { InputManager } from '../engine/InputManager';
import type { Grade } from '../engine/RenderPipeline';
import type { TimeController } from '../engine/TimeController';
import { EchoPhantom } from '../entities/EchoPhantom';
import { Enemy } from '../entities/Enemy';
import type { AimTarget, Player, PlayerWorld } from '../entities/Player';
import type { DamageNumbers } from '../hud/DamageNumbers';
import type { ArchetypeId, AttackDef, EnemyState, HitShape } from '../types';
import type { Effects } from '../vfx/Effects';
import type { CoreHandle } from '../vfx/shadowCoreVFX';
import type { Ribbon } from '../vfx/slashRibbonPool';
import type { TelegraphHandle } from '../vfx/telegraphPool';
import type { Arena } from '../world/Arena';
import { EchoDeck, type EchoOffer } from './EchoDeck';
import { inHitbox } from './hitbox';

export type BannerTone = 'floor' | 'wave' | 'phase' | 'clear' | 'overload';

export interface CombatDeps {
  player: Player;
  deck: EchoDeck;
  assets: AssetLibrary;
  fx: Effects;
  sfx: Sfx;
  numbers: DamageNumbers;
  camera: CameraRig;
  time: TimeController;
  telemetry: Telemetry;
  grade: Grade;
  input: InputManager;
  rng: () => number;
}

export interface CombatEvents {
  onCleared(): void;
  onPlayerDown(): void;
  onBanner(title: string, sub: string, tone: BannerTone): void;
  /** Something the HUD should show without waiting for the next tick. */
  onChange(): void;
}

interface DroppedCore {
  handle: CoreHandle;
  archetype: ArchetypeId;
  stars: number;
  extracted: boolean;
  age: number;
  vy: number;
  /** Extracted cores fly straight to the palm. */
  homing: boolean;
}

interface Hazard {
  x: number;
  z: number;
  age: number;
  fuse: number;
  shape: HitShape;
  damage: number;
  telegraph: TelegraphHandle | null;
  color: string;
}

interface HitSpec {
  damage: number;
  toughness: number;
  dirX: number;
  dirZ: number;
  hitStop: number;
  source: 'blade' | 'skill' | 'echo' | 'burn';
  color?: string;
}

const HUNTER_COLOR = '#b18cff';

export class Combat implements AIWorld, PlayerWorld {
  readonly enemies: Enemy[] = [];
  readonly offers: EchoOffer[] = [];
  focus: Enemy | null = null;
  waveIndex = -1;
  cleared = false;
  /** Debug switch: the hunter takes no damage. */
  godMode = false;
  private readonly phantoms: EchoPhantom[] = [];
  private readonly drops: DroppedCore[] = [];
  private readonly hazards: Hazard[] = [];
  private readonly later: { at: number; run: () => void }[] = [];
  private clock = 0;
  private lastAttackAt = -10;
  private waveGap = 0;
  private extracting: Enemy | null = null;
  private pulled = false;
  private dodgeRewarded = false;
  private afterimagesLeft = 0;
  private afterimageIn = 0;
  private blade: Ribbon | null;
  private readonly floorScope: DisposalScope;

  constructor(
    private readonly d: CombatDeps,
    private readonly events: CombatEvents,
    private readonly arena: Arena,
    private readonly floor: FloorDef,
    scope: DisposalScope,
  ) {
    this.floorScope = scope;
    this.blade = d.fx.slashes.acquire(d.player.bladeBase, d.player.bladeTip, HUNTER_COLOR);
  }

  // ------------------------------------------------------------ world views
  get playerX(): number {
    return this.d.player.pos.x;
  }
  get playerZ(): number {
    return this.d.player.pos.z;
  }
  get playerAlive(): boolean {
    return this.d.player.alive;
  }
  get cameraYaw(): number {
    return this.d.camera.yaw;
  }
  get arenaRadius(): number {
    return this.arena.playRadius - PLAYER.radius;
  }
  get waveCount(): number {
    return this.floor.waves.length;
  }
  get livingEnemies(): number {
    return this.enemies.reduce((n, e) => n + (e.ai.alive ? 1 : 0), 0);
  }
  get incoming(): { x: number; z: number; radius: number; impactIn: number }[] {
    return this.hazards.map((h) => ({ x: h.x, z: h.z, radius: h.shape.kind === 'circle' ? h.shape.radius : 0, impactIn: h.fuse - h.age }));
  }
  get boss(): Enemy | null {
    return this.enemies.find((e) => e.ai.boss && e.ai.alive) ?? null;
  }

  // ------------------------------------------------------------------ waves
  startWaves(): void {
    this.waveIndex = -1;
    this.nextWave();
  }

  private nextWave(): void {
    this.waveIndex++;
    const wave = this.floor.waves[this.waveIndex];
    if (!wave) return;
    const boss = wave.includes('ruin_sovereign');
    const away = Math.atan2(-this.playerX, -this.playerZ);
    wave.forEach((id, i) => {
      const spread = (i - (wave.length - 1) / 2) * 0.62;
      const yaw = (Math.hypot(this.playerX, this.playerZ) > 2 ? away : this.d.player.yaw) + spread;
      const r = boss ? 4 : 5.2 + (i % 2) * 1.6;
      this.spawn(id, Math.sin(yaw) * r, Math.cos(yaw) * r, i * 0.45 + (boss ? 1.1 : 0.25));
    });
    if (boss) {
      this.d.sfx.play('roar');
      this.d.camera.shake(0.7);
    } else if (this.waveIndex > 0) this.events.onBanner(`Wave ${this.waveIndex + 1} of ${this.floor.waves.length}`, wave.map((a) => ECHOES[a].name).join(', '), 'wave');
    this.events.onChange();
  }

  spawn(id: ArchetypeId, x: number, z: number, delay = 0): Enemy {
    const yaw = Math.atan2(this.playerX - x, this.playerZ - z);
    const e = new Enemy(id, x, z, yaw, this.floor.index, this.d.rng, delay, this.d.assets, this.floorScope);
    this.enemies.push(e);
    this.arena.group.add(e.body.root);
    const at = V1.set(x, e.body.height * 0.5, z);
    this.d.fx.smoke(at, e.color, 30, e.body.height * 0.4);
    this.d.fx.impacts.spawn('wave', at, 2.4 + e.ai.info.radius, e.color, 0.8);
    if (!this.focus) this.focus = e;
    return e;
  }

  /** Remove every enemy at once, without drops (debug). */
  wipe(): void {
    for (const e of this.enemies) if (e.ai.alive) {
      e.severed = true;
      e.ai.kill(this);
    }
    this.waveIndex = this.floor.waves.length - 1;
  }

  /** Put the focused enemy in reach, about to strike in `lead` seconds (debug). */
  stageAttack(lead: number): boolean {
    const e = this.focus ?? this.enemies.find((x) => x.ai.alive);
    if (!e) return false;
    this.faceOff(e, 1.9 + e.ai.info.radius);
    e.ai.forceAttack(lead, this);
    return true;
  }

  /** Make sure an exposed core is in extraction range (debug). */
  stageExposed(): boolean {
    if (this.extractTarget()) return true;
    const e = this.focus ?? this.enemies.find((x) => x.ai.alive);
    if (!e) return false;
    if (Math.hypot(e.ai.x - this.playerX, e.ai.z - this.playerZ) > 4) this.faceOff(e, 3.2 + e.ai.info.radius);
    e.ai.expose(this);
    return e.ai.exposed;
  }

  private faceOff(e: Enemy, distance: number): void {
    const p = this.player;
    const dir = Math.atan2(e.ai.x - p.pos.x, e.ai.z - p.pos.z);
    e.spawnAge = Math.max(e.spawnAge, 2);
    e.ai.x = p.pos.x + Math.sin(dir) * distance;
    e.ai.z = p.pos.z + Math.cos(dir) * distance;
    e.ai.yaw = dir + Math.PI;
    e.beginStep();
  }

  // ------------------------------------------------------------- fixed step
  step(dt: number, enemyScale: number): void {
    const { player, deck } = this.d;
    this.clock += dt;
    for (let i = this.later.length - 1; i >= 0; i--) {
      if (this.later[i]!.at > this.clock) continue;
      const [job] = this.later.splice(i, 1);
      job!.run();
    }
    deck.update(dt);
    if (this.livingEnemies) this.d.telemetry.add('seconds', dt);

    player.update(dt, this.d.input, this);
    const edt = dt * enemyScale;
    for (const e of this.enemies) {
      e.beginStep();
      this.stepStatus(e, dt);
      e.ai.update(edt, this);
      if (e.telegraph && e.ai.state === 'TELEGRAPH') {
        const def = e.ai.attack!;
        const a = e.ai.anchor(def);
        this.d.fx.telegraphs.place(e.telegraph, def.shape, a.x, a.z, a.yaw, e.ai.telegraphProgress());
      }
    }
    this.separate();
    this.stepHazards(edt);
    for (const p of this.phantoms) p.step(dt, this);
    this.stepCores(dt);
    this.stepWaves(dt);
    this.pickFocus();

    if (this.afterimagesLeft > 0 && (this.afterimageIn -= dt) <= 0) {
      this.afterimageIn = 0.045;
      this.afterimagesLeft--;
      this.d.fx.cores.afterimage(player.root, 0.38);
    }
  }

  private stepStatus(e: Enemy, dt: number): void {
    e.chillLeft = Math.max(0, e.chillLeft - dt);
    e.ai.slow = e.chillLeft > 0 && !e.ai.attacking ? 1 - e.chillPower : 1;
    if (e.burnLeft <= 0 || !e.ai.alive) return;
    e.burnLeft -= dt;
    e.burnTick -= dt;
    if (e.burnTick > 0) return;
    e.burnTick = 0.5;
    const at = this.chest(e, V1);
    const landed = e.ai.damage(e.burnPower, 0, this);
    if (landed > 0) {
      this.d.telemetry.add('damageDealt', landed);
      this.d.numbers.spawn(String(Math.round(landed)), at, 'burn');
      this.d.fx.particles.emit({ at, count: 8, color: ELEMENTS.ember.color, speed: 2, life: 0.6, size: 0.07, gravity: -4, spread: 0.4, power: 2.4 });
    }
  }

  private stepWaves(dt: number): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]!;
      if (!e.gone) continue;
      this.floorScope.releaseObject(e.body.root);
      this.enemies.splice(i, 1);
      if (this.focus === e) this.focus = null;
    }
    if (this.cleared || this.waveIndex < 0 || this.livingEnemies > 0) {
      this.waveGap = 0;
      return;
    }
    this.waveGap += dt;
    if (this.waveIndex + 1 < this.floor.waves.length) {
      if (this.waveGap > 1.4) this.nextWave();
    } else if (this.waveGap > 0.9 && this.player.state !== 'extract' && (this.drops.length === 0 || this.waveGap > 4)) {
      this.cleared = true;
      this.events.onCleared();
    }
  }

  private get player(): Player {
    return this.d.player;
  }

  private separate(): void {
    const p = this.player;
    const live = this.enemies.filter((e) => e.ai.alive);
    for (let i = 0; i < live.length; i++) {
      const a = live[i]!.ai;
      for (let j = i + 1; j < live.length; j++) {
        const b = live[j]!.ai;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const min = a.info.radius + b.info.radius + 0.35;
        const d = Math.hypot(dx, dz) || 0.01;
        if (d >= min) continue;
        const k = ((min - d) / d) * 0.25;
        a.x -= dx * k;
        a.z -= dz * k;
        b.x += dx * k;
        b.z += dz * k;
      }
      const r = Math.hypot(a.x, a.z);
      const max = this.arena.playRadius - a.info.radius * 0.6;
      if (r > max) {
        a.x *= max / r;
        a.z *= max / r;
      }
      if (p.state === 'dodge' || !p.alive) continue;
      const dx = p.pos.x - a.x;
      const dz = p.pos.z - a.z;
      const min = a.info.radius + PLAYER.radius;
      const d = Math.hypot(dx, dz) || 0.01;
      if (d < min) {
        p.pos.x += (dx / d) * (min - d);
        p.pos.z += (dz / d) * (min - d);
      }
    }
  }

  // -------------------------------------------------------------- targeting
  private pickFocus(): void {
    const p = this.player.pos;
    let best: Enemy | null = null;
    let bestScore = Infinity;
    for (const e of this.enemies) {
      if (!e.targetable) continue;
      const range = Math.hypot(e.ai.x - p.x, e.ai.z - p.z);
      const off = Math.abs(angleDelta(this.d.camera.yaw, Math.atan2(e.ai.x - p.x, e.ai.z - p.z)));
      // Stick with the current target unless another is clearly better.
      const score = range + off * 1.6 - (e === this.focus ? 3.2 : 0) - (e.ai.boss ? 4 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (!best) {
      this.d.camera.locked = false;
      if (this.focus && !this.focus.ai.alive) this.focus = null;
      return;
    }
    if (this.d.camera.locked && this.focus?.targetable) return;
    this.focus = best;
  }

  toggleLock(): void {
    const c = this.d.camera;
    if (c.locked || !this.focus?.targetable) {
      c.locked = false;
      return;
    }
    c.locked = true;
    this.d.sfx.play('ui');
  }

  aim(x: number, z: number, dir: number, maxRange: number): AimTarget | null {
    if (this.d.camera.locked && this.focus?.targetable && Math.hypot(this.focus.ai.x - x, this.focus.ai.z - z) < maxRange + 3) return this.asTarget(this.focus);
    let best: Enemy | null = null;
    let bestScore = Infinity;
    for (const e of this.enemies) {
      if (!e.targetable) continue;
      const range = Math.hypot(e.ai.x - x, e.ai.z - z) - e.ai.info.radius;
      if (range > maxRange) continue;
      const score = range + Math.abs(angleDelta(dir, Math.atan2(e.ai.x - x, e.ai.z - z))) * 1.7;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best && this.asTarget(best);
  }

  extractable(): AimTarget | null {
    if (this.extracting) return this.asTarget(this.extracting);
    const e = this.extractTarget();
    return e && this.asTarget(e);
  }

  extractTarget(): Enemy | null {
    let best: Enemy | null = null;
    let near = Infinity;
    for (const e of this.enemies) {
      if (!e.ai.exposed) continue;
      const d = Math.hypot(e.ai.x - this.playerX, e.ai.z - this.playerZ) - e.ai.info.radius;
      if (d < CORE.extractRange && d < near) {
        near = d;
        best = e;
      }
    }
    return best;
  }

  private asTarget(e: Enemy): AimTarget {
    return { x: e.ai.x, z: e.ai.z, radius: e.ai.info.radius };
  }

  private chest(e: Enemy, out: Vector3): Vector3 {
    return e.body.core.getWorldPosition(out);
  }

  private in(delay: number, run: () => void): void {
    this.later.push({ at: this.clock + delay, run });
  }

  // ---------------------------------------------------------- hunter strikes
  onAttackStart(index: number): void {
    this.blade?.stop();
    this.d.sfx.play(index === 3 ? 'heavy' : 'swing');
  }

  onSlash(step: ComboStep, s: ComboStep['slashes'][number]): void {
    const p = this.player;
    const at = V1.copy(p.pos).setY(1.12).add(V2.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)).multiplyScalar(0.35));
    const heavy = step.clip === 'atk4';
    // Trail only the cut itself, not the wind-up.
    this.blade?.start();
    this.in(0.12, () => this.blade?.stop());
    this.d.fx.slashes.slash(at, p.yaw, { roll: s.roll, dir: s.dir, size: s.size, span: s.span, color: p.empowered > 0 ? '#ffd27a' : HUNTER_COLOR, life: heavy ? 0.34 : 0.26 });
  }

  onComboHit(step: ComboStep, index: number): void {
    const p = this.player;
    const shape: HitShape = { kind: 'arc', radius: step.reach, angle: step.arc };
    let landed = 0;
    for (const e of this.enemies) {
      if (!e.targetable || !inHitbox(shape, p.pos.x, p.pos.z, p.yaw, e.ai.x, e.ai.z, e.ai.info.radius)) continue;
      const dx = e.ai.x - p.pos.x;
      const dz = e.ai.z - p.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      if (this.hitEnemy(e, { damage: step.damage, toughness: step.toughness, dirX: dx / d, dirZ: dz / d, hitStop: step.hitStop, source: 'blade' })) landed++;
    }
    if (landed) {
      p.empowered = 0;
      this.d.camera.shake(index === 3 ? 0.42 : 0.14);
      if (index === 3) this.d.camera.punch(-4);
    }
    if (index === 3) {
      const at = V1.set(p.pos.x + Math.sin(p.yaw) * 1.6, 0.1, p.pos.z + Math.cos(p.yaw) * 1.6);
      this.d.fx.impacts.spawn('wave', at, 2.6, HUNTER_COLOR, 0.45);
      this.d.fx.dust(at, HUNTER_COLOR, 16);
      this.arena.pulse(at, 0.6);
    }
  }

  onSkill(): void {
    this.d.sfx.play('heavy');
    this.d.camera.punch(5);
    this.blade?.start();
    this.in(0.4, () => this.blade?.stop());
  }

  onSkillHit(): void {
    const p = this.player;
    const yaw = p.yaw;
    const from = p.pos.clone();
    const color = ELEMENTS[this.d.deck.resonance.element ?? 'umbra'].color;
    // Three crescents race down the lane.
    for (let i = 0; i < 3; i++) {
      this.in(i * 0.055, () => {
        const at = V1.set(from.x + Math.sin(yaw) * (0.6 + i * 2.1), 1.1 + i * 0.12, from.z + Math.cos(yaw) * (0.6 + i * 2.1));
        this.d.fx.slashes.slash(at, yaw, { roll: 78 + i * 12, dir: i % 2 ? -1 : 1, size: 2.4 + i * 0.35, span: 190, color, life: 0.36 });
        this.d.fx.dust(at.setY(0.15), color, 14);
      });
    }
    this.arena.pulse(p.pos, 1);
    this.arena.flashAt(V1.set(from.x + Math.sin(yaw) * 3, 1.4, from.z + Math.cos(yaw) * 3), color, 12);
    this.d.camera.shake(0.45);
    const shape: HitShape = { kind: 'line', length: SKILL.reach, width: SKILL.width };
    for (const e of this.enemies) {
      if (!e.targetable || !inHitbox(shape, from.x, from.z, yaw, e.ai.x, e.ai.z, e.ai.info.radius)) continue;
      this.hitEnemy(e, { damage: SKILL.damage, toughness: SKILL.toughness, dirX: Math.sin(yaw), dirZ: Math.cos(yaw), hitStop: 0.09, source: 'skill', color });
    }
  }

  /** Returns true when the blow landed. */
  private hitEnemy(e: Enemy, h: HitSpec): boolean {
    const { deck, telemetry, player, fx, numbers, time, sfx } = this.d;
    const crit = (h.source === 'blade' && player.empowered > 0) || this.d.rng() < deck.critChance;
    const amount = h.damage * deck.damageMultiplier * (crit ? 1.6 : 1) * (e.ai.exposed ? 1.35 : 1) * (0.94 + this.d.rng() * 0.12);
    const at = this.chest(e, V3);
    at.x -= h.dirX * e.ai.info.radius * 0.6;
    at.z -= h.dirZ * e.ai.info.radius * 0.6;
    const color = h.color ?? HUNTER_COLOR;
    if (e.ai.invulnerable) {
      if (!e.ai.doomed) numbers.spawn('Immune', at, 'word', '#8b86a8');
      return false;
    }
    const landed = e.ai.damage(amount, h.toughness * deck.toughnessMultiplier, this);
    telemetry.add('damageDealt', landed);
    telemetry.add('hits');
    if (crit) telemetry.add('crits');
    e.struck(h.dirX, h.dirZ, crit || h.hitStop > 0.08 ? 1 : 0.35);
    fx.hit(at, crit ? '#ffd27a' : color, (crit ? 0.75 : 0.35) + (h.hitStop > 0.08 ? 0.3 : 0), V4.set(h.dirX, 0.35, h.dirZ));
    numbers.spawn(String(Math.round(amount)), at.setY(at.y + 0.35), crit ? 'crit' : 'hit');
    sfx.play(crit ? 'crit' : 'hit');
    time.hitStop(h.hitStop * (crit ? 1.25 : 1));
    if (e.ai.alive) {
      if (deck.has('dual', 'ember') || h.color === ELEMENTS.ember.color) this.ignite(e, deck.resonance.tier === 'tri' ? 40 : 24);
      if (deck.has('dual', 'tide')) {
        e.chillLeft = 2.2;
        e.chillPower = deck.resonance.tier === 'tri' ? 0.5 : 0.35;
      }
    }
    return true;
  }

  private ignite(e: Enemy, perSecond: number): void {
    if (e.burnLeft <= 0) e.burnTick = 0.5;
    e.burnLeft = 3;
    e.burnPower = Math.max(e.burnPower, perSecond * 0.5);
  }

  // -------------------------------------------------------------- AI events
  requestToken(ai: EnemyAI): boolean {
    const limit = this.floor.index >= 4 ? 2 : 1;
    let busy = 0;
    for (const e of this.enemies) if (e.ai !== ai && e.ai.attacking) busy++;
    if (busy >= limit || this.clock - this.lastAttackAt < 0.6) return false;
    this.lastAttackAt = this.clock;
    return true;
  }

  private bodyOf(ai: EnemyAI): Enemy {
    const e = this.enemies.find((x) => x.ai === ai);
    if (!e) throw new Error('AI event from an enemy that is not in this fight');
    return e;
  }

  onState(ai: EnemyAI, next: EnemyState, prev: EnemyState): void {
    const e = this.bodyOf(ai);
    const { fx } = this.d;
    e.onState(next);
    if (prev === 'TELEGRAPH' && next !== 'ACTIVE_HITBOX') fx.telegraphs.cancel(e.telegraph);
    if (prev === 'CORE_EXPOSED' && next !== 'CORE_EXPOSED' && e.core) {
      fx.cores.releaseCore(e.core);
      e.core = null;
    }
    if (next !== 'ACTIVE_HITBOX' && next !== 'TELEGRAPH' && e.ribbon) {
      fx.slashes.release(e.ribbon);
      e.ribbon = null;
    }
    switch (next) {
      case 'TELEGRAPH': {
        const def = ai.attack!;
        const a = ai.anchor(def);
        // Attacks that only cast hazards have no footprint of their own.
        e.telegraph = def.damage > 0 ? fx.telegraphs.show(def.shape, a.x, a.z, a.yaw, def.parryable) : null;
        break;
      }
      case 'ACTIVE_HITBOX':
        fx.telegraphs.strike(e.telegraph);
        break;
      case 'STAGGERED': {
        const at = this.chest(e, V1);
        fx.shatter(at, e.color);
        this.arena.pulse(at, 0.9);
        this.arena.flashAt(at, e.color, 10);
        this.d.sfx.play('break');
        this.d.camera.shake(0.35);
        this.d.telemetry.add('toughnessBreaks');
        this.d.numbers.spawn(ai.doomed ? 'Pact exposed' : 'Break', at.setY(ai.boss ? 3 : e.body.height + 0.2), 'word', e.color);
        this.events.onChange();
        break;
      }
      case 'CORE_EXPOSED':
        e.core = fx.cores.spawnCore(this.chest(e, V1), e.color, ai.boss ? 1.6 : 1);
        this.events.onChange();
        break;
      case 'DEAD':
        this.onDeath(e);
        break;
      default:
        break;
    }
  }

  private onDeath(e: Enemy): void {
    const at = this.chest(e, V1).clone();
    this.d.telemetry.add('kills');
    this.d.fx.shatter(at, e.color);
    for (let i = 0; i < 4; i++) this.in(0.15 + i * 0.2, () => this.d.fx.smoke(at, e.color, 12, e.body.height * 0.35));
    if (!e.severed && !e.ai.boss) this.dropCore(e.ai.id, at, 1, false);
    const last = this.livingEnemies === 0;
    this.d.time.hitStop(0.08);
    if (last) this.d.time.slowMotion(0.28, e.ai.boss ? 1.6 : 0.7);
    this.events.onChange();
  }

  onWarning(ai: EnemyAI, def: AttackDef): void {
    const e = this.bodyOf(ai);
    const tip = e.body.weaponTip.getWorldPosition(V1);
    this.d.fx.impacts.spawn('glint', tip, def.parryable ? 1.7 : 2.3, def.parryable ? '#ffe2a0' : '#ff2f4a', 0.3);
    this.d.sfx.play(def.parryable ? 'warn' : 'danger');
    if (def.shape.kind !== 'circle') {
      e.ribbon ??= this.d.fx.slashes.acquire(e.body.weapon, e.body.weaponTip, ai.info.slashColor);
      e.ribbon?.start();
    }
  }

  onStrike(ai: EnemyAI, def: AttackDef): void {
    const e = this.bodyOf(ai);
    const { fx, sfx, camera } = this.d;
    const color = ai.info.slashColor;
    const s = def.shape;
    const big = ai.boss || ai.id === 'tide_warden';
    sfx.play(big || def.burst ? 'heavy' : 'swing');
    if (s.kind === 'arc') {
      const at = V1.set(ai.x + Math.sin(ai.yaw) * def.lunge * 0.6, e.body.height * 0.52, ai.z + Math.cos(ai.yaw) * def.lunge * 0.6);
      fx.slashes.slash(at, ai.yaw, { roll: def.clip === 'sweep' ? 4 : def.clip === 'slashL' ? 22 : -22, dir: def.clip === 'slashL' ? -1 : 1, size: s.radius * 0.92, span: Math.min(300, s.angle + 40), color, life: 0.32 });
    } else if (s.kind === 'line') {
      const at = V1.set(ai.x + Math.sin(ai.yaw) * s.length * 0.35, e.body.height * 0.45, ai.z + Math.cos(ai.yaw) * s.length * 0.35);
      fx.particles.emit({ at, count: 26, color, speed: 16, life: 0.3, size: 0.07, stretch: 3.2, drag: 4, dir: V2.set(Math.sin(ai.yaw), 0.02, Math.cos(ai.yaw)), cone: 0.12, spread: 0.7, power: 3 });
    }
    if (def.burst === 'shockwave') {
      const off = s.kind === 'circle' ? s.offset : s.kind === 'line' ? s.length * 0.4 : 0;
      const r = s.kind === 'circle' ? s.radius : s.kind === 'line' ? s.length * 0.4 : s.radius;
      const at = V1.set(ai.originX + Math.sin(ai.originYaw) * off, 0.1, ai.originZ + Math.cos(ai.originYaw) * off);
      fx.impacts.spawn('wave', at, r * 1.15, color, 0.55);
      fx.dust(at, color, 34);
      this.arena.pulse(at, 1.1);
      this.arena.flashAt(at, color, 11);
      camera.shake(0.45);
    } else if (def.burst === 'rain') this.rain(ai, color);
  }

  /** Blades fall around the hunter, one after another. */
  private rain(ai: EnemyAI, color: string): void {
    const n = 4 + ai.phase;
    for (let i = 0; i < n; i++) {
      this.in(i * 0.16, () => {
        if (!ai.alive || ai.doomed) return;
        const a = this.d.rng() * Math.PI * 2;
        const r = i === 0 ? 0 : 1 + this.d.rng() * 3.4;
        const v = this.player.vel;
        this.addHazard(this.playerX + v.x * 0.3 + Math.cos(a) * r, this.playerZ + v.z * 0.3 + Math.sin(a) * r, 1.7, 0.95, 90 * ai.damageScale, color);
      });
    }
  }

  private addHazard(x: number, z: number, radius: number, fuse: number, damage: number, color: string): void {
    const shape: HitShape = { kind: 'circle', radius, offset: 0 };
    this.hazards.push({ x, z, age: 0, fuse, shape, damage, color, telegraph: this.d.fx.telegraphs.show(shape, x, z, 0, false) });
  }

  private stepHazards(dt: number): void {
    const { fx, sfx, camera } = this.d;
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i]!;
      h.age += dt;
      fx.telegraphs.place(h.telegraph, h.shape, h.x, h.z, 0, Math.min(1, h.age / h.fuse));
      if (h.age < h.fuse) continue;
      this.hazards.splice(i, 1);
      fx.telegraphs.strike(h.telegraph);
      const at = V1.set(h.x, 0.2, h.z);
      fx.slashes.slash(V2.set(h.x, 1.6, h.z), this.d.rng() * 6.28, { roll: 90, dir: 1, size: 2.6, span: 120, color: h.color, life: 0.24 });
      fx.impacts.spawn('wave', at, 2.0, h.color, 0.4);
      fx.dust(at, h.color, 14);
      sfx.play('hit');
      camera.shake(0.12);
      this.strikePlayer(h.shape, h.x, h.z, 0, h.damage, false, null);
    }
  }

  onHitbox(ai: EnemyAI, def: AttackDef): boolean {
    if (def.damage <= 0) return true;
    return this.strikePlayer(def.shape, ai.originX, ai.originZ, ai.originYaw, def.damage * ai.damageScale, def.parryable, ai);
  }

  /** Test one enemy hitbox against the hunter and settle parry, perfect dodge, block or damage. */
  private strikePlayer(shape: HitShape, x: number, z: number, yaw: number, damage: number, parryable: boolean, by: EnemyAI | null): boolean {
    const p = this.player;
    if (!p.alive) return false;
    const { time, sfx, camera, fx, numbers, telemetry, deck, grade } = this.d;
    const touches = inHitbox(shape, x, z, yaw, p.pos.x, p.pos.z, PLAYER.radius);
    if (p.perfectDodgeOpen && !this.dodgeRewarded && (touches || inHitbox(shape, x, z, yaw, p.dodgeFrom.x, p.dodgeFrom.z, PLAYER.radius))) {
      this.perfectDodge();
      return true;
    }
    if (!touches || p.intangible) return false;

    const fromX = by?.x ?? x;
    const fromZ = by?.z ?? z;
    if (parryable && p.parryOpen && by) {
      const e = this.bodyOf(by);
      const at = this.clashPoint(e, V1);
      telemetry.add('parries');
      p.parried();
      deck.refund(1.5);
      fx.parry(at);
      sfx.play('parry');
      time.hitStop(PARRY.hitStop);
      time.slowMotion(0.35, 0.4);
      camera.shake(0.5);
      camera.punch(-7);
      grade.flash = 0.5;
      grade.shift = 0.9;
      this.arena.pulse(at, 1);
      this.arena.flashAt(at, '#ffd27a', 15);
      numbers.spawn('Parry', V2.copy(at).setY(at.y + 0.7), 'word', '#ffd98a');
      e.struck(Math.sin(p.yaw), Math.cos(p.yaw), 1);
      by.deflect(PARRY.toughness * deck.toughnessMultiplier, this);
      this.events.onChange();
      return true;
    }

    const taken = damage * deck.damageTakenMultiplier * (this.godMode ? 0 : 1);
    if (parryable && p.guarding) {
      telemetry.add('blocks');
      telemetry.add('damageTaken', p.hurt(taken * PARRY.blockLeak, fromX, fromZ, false));
      const away = Math.atan2(p.pos.x - fromX, p.pos.z - fromZ);
      p.push(Math.sin(away) * 6, Math.cos(away) * 6);
      const at = V1.copy(p.pos).setY(1.15);
      fx.hit(at, '#9fb4ff', 0.5);
      sfx.play('block');
      time.hitStop(0.05);
      camera.shake(0.2);
      if (by) this.bodyOf(by).ai.chipToughness(12, this);
    } else {
      const lost = p.hurt(taken, fromX, fromZ, true);
      telemetry.add('damageTaken', lost);
      fx.hit(V1.copy(p.pos).setY(1.1), '#ff3355', 0.7);
      sfx.play('hurt');
      time.hitStop(0.07);
      camera.shake(0.55);
      grade.hurt = 1;
      grade.shift = 0.6;
      if (lost > 0) numbers.spawn(String(Math.round(lost)), V1.setY(1.7), 'hurt');
    }
    if (!p.alive) {
      time.slowMotion(0.2, 1.6);
      this.events.onPlayerDown();
    }
    this.events.onChange();
    return true;
  }

  private clashPoint(e: Enemy, out: Vector3): Vector3 {
    const p = this.player.pos;
    out.set(e.ai.x - p.x, 0, e.ai.z - p.z).normalize().multiplyScalar(0.75);
    return out.set(p.x + out.x, 1.25, p.z + out.z);
  }

  onPhase(ai: EnemyAI, phase: number): void {
    const e = this.bodyOf(ai);
    const { sfx, camera, fx, time, grade } = this.d;
    this.arena.escalate(phase);
    const at = this.chest(e, V1);
    this.arena.pulse(at, 1.6);
    this.arena.flashAt(at, e.color, 18);
    fx.impacts.spawn('wave', at, 9, e.color, 0.9);
    fx.shatter(at, e.color);
    sfx.play('roar');
    camera.shake(0.9);
    camera.punch(7);
    grade.flash = 0.35;
    grade.zoom = 0.5;
    time.slowMotion(0.4, 0.7);
    const away = Math.atan2(this.playerX - ai.x, this.playerZ - ai.z);
    if (Math.hypot(this.playerX - ai.x, this.playerZ - ai.z) < 6) this.player.push(Math.sin(away) * 14, Math.cos(away) * 14);
    this.events.onBanner(phase === 2 ? 'The Sovereign rises' : 'The pact burns', `Phase ${phase} of 3`, 'phase');
    this.events.onChange();
  }

  // ------------------------------------------------------ dodge and guard
  onDodge(): void {
    this.dodgeRewarded = false;
    this.d.telemetry.add('dodges');
    this.d.sfx.play('dash');
    this.d.camera.punch(3.5);
    this.blade?.stop();
    this.afterimagesLeft = 3;
    this.afterimageIn = 0;
    this.d.fx.dust(V1.copy(this.player.pos).setY(0.1), HUNTER_COLOR, 8);
  }

  onGuard(): void {
    this.d.telemetry.add('guards');
    this.blade?.stop();
  }

  private perfectDodge(): void {
    const { time, camera, sfx, telemetry, deck, numbers, fx, grade } = this.d;
    const p = this.player;
    this.dodgeRewarded = true;
    telemetry.add('perfectDodges');
    time.perfectDodge();
    p.empowered = 2;
    p.invuln = Math.max(p.invuln, 0.35);
    deck.refund(1.5);
    camera.punch(9);
    sfx.play('perfect');
    grade.shift = 1.2;
    grade.zoom = 0.45;
    this.afterimagesLeft = 5;
    this.afterimageIn = 0;
    fx.cores.afterimage(p.root, 0.8, '#c9b3ff');
    const at = V1.copy(p.dodgeFrom).setY(1.1);
    fx.impacts.spawn('wave', at, 3.6, '#c9b3ff', 0.6);
    numbers.spawn('Perfect dodge', V2.copy(p.pos).setY(2.0), 'word', '#d6c7ff');
    this.events.onChange();
  }

  // ------------------------------------------------------------- extraction
  onExtractStart(): void {
    const e = this.extractTarget();
    if (!e) return;
    this.extracting = e;
    this.pulled = false;
    e.ai.held = true;
    this.blade?.stop();
    this.d.sfx.play('tether');
    this.d.camera.sideOn(this.player.yaw, 1.15);
    this.d.camera.pullIn(0.55);
    this.d.time.slowMotion(0.7, 0.6);
    this.events.onChange();
  }

  onExtractImpact(): void {
    const e = this.extracting;
    if (!e) return;
    this.pulled = true;
    const { fx, sfx, camera, time, telemetry, player, deck, grade, numbers } = this.d;
    const at = this.chest(e, V1).clone();
    telemetry.add('extractions');
    // The core leaves the body and homes in on the open palm.
    if (e.core) {
      fx.cores.releaseCore(e.core);
      e.core = null;
    }
    const final = e.ai.boss && e.ai.doomed;
    e.severed = true;
    this.drops.push({ handle: fx.cores.spawnCore(at, e.color, 1.15), archetype: e.ai.id, stars: 2, extracted: true, age: 0, vy: 0, homing: true });
    const before = e.ai.hp;
    const outcome = e.ai.extracted(this);
    telemetry.add('damageDealt', Math.max(0, before - e.ai.hp));
    if (outcome === 'wounded') e.severed = false;
    e.struck(Math.sin(player.yaw + Math.PI), Math.cos(player.yaw + Math.PI), 1);
    fx.shatter(at, e.color);
    fx.impacts.spawn('glint', at, 5, '#ffffff', 0.35);
    this.arena.pulse(at, 1.4);
    this.arena.flashAt(at, e.color, 18);
    sfx.play('extract');
    time.hitStop(0.13);
    time.slowMotion(0.3, final ? 1.8 : 0.6);
    camera.shake(0.6);
    grade.flash = 0.35;
    grade.shift = 1;
    numbers.spawn(final ? 'Pact severed' : 'Core extracted', V2.copy(at).setY(at.y + 0.8), 'word', e.color);
    const healed = player.heal(player.maxHp * CORE.extractHeal);
    telemetry.add('healed', healed);
    if (healed >= 1) numbers.spawn(`+${Math.round(healed)}`, V2.copy(player.pos).setY(1.9), 'heal');
    deck.refund(2.5);
    this.events.onChange();
  }

  onExtractEnd(): void {
    if (this.extracting) this.extracting.ai.held = false;
    this.extracting = null;
  }

  dropCore(archetype: ArchetypeId, at: Vector3, stars: number, extracted: boolean): void {
    const color = ELEMENTS[ECHOES[archetype].element].color;
    this.drops.push({ handle: this.d.fx.cores.spawnCore(at, color, 1), archetype, stars, extracted, age: 0, vy: 3.4, homing: false });
  }

  private stepCores(dt: number): void {
    const p = this.player;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const c = this.drops[i]!;
      const pos = c.handle.position;
      c.age += dt;
      const palm = p.palm.getWorldPosition(V1);
      const dist = pos.distanceTo(palm);
      if (!c.homing) {
        c.vy -= 11 * dt;
        pos.y += c.vy * dt;
        const rest = 0.75 + Math.sin(c.age * 3) * 0.07;
        if (pos.y < rest) {
          pos.y = rest;
          c.vy = 0;
        }
        if (c.age > 0.7 && (dist < 5.5 || this.livingEnemies === 0) && p.alive) c.homing = true;
        continue;
      }
      const speed = 5 + c.age * 9;
      pos.addScaledVector(V2.copy(palm).sub(pos).normalize(), Math.min(dist, speed * dt));
      if (dist < 0.35) this.collect(i);
    }
  }

  private collect(i: number): void {
    const { fx, sfx, telemetry, player, numbers } = this.d;
    const [c] = this.drops.splice(i, 1);
    if (!c) return;
    const at = c.handle.position.clone();
    const color = ELEMENTS[ECHOES[c.archetype].element].color;
    fx.cores.releaseCore(c.handle);
    fx.impacts.spawn('star', at, 1.4, color, 0.3);
    fx.particles.emit({ at, count: 18, color, speed: 3, life: 0.5, size: 0.06, drag: 3, power: 3 });
    sfx.play('collect');
    telemetry.add('coresCollected');
    if (!c.extracted) telemetry.add('healed', player.heal(player.maxHp * CORE.dropHeal));
    // One offer per archetype: the best core wins.
    const old = this.offers.find((o) => o.archetype === c.archetype);
    if (old) {
      old.stars = Math.max(old.stars, c.stars);
      old.extracted ||= c.extracted;
    } else this.offers.push({ archetype: c.archetype, stars: c.stars, extracted: c.extracted });
    numbers.spawn(`${ECHOES[c.archetype].name} core`, V2.copy(player.pos).setY(2.05), 'word', color);
    this.events.onChange();
  }

  // ---------------------------------------------------------------- summons
  onSummon(slot?: number): boolean {
    const { deck, sfx, camera, time, telemetry } = this.d;
    const target = this.focus?.targetable ? this.focus : this.enemies.find((e) => e.targetable);
    if (!target) return false;
    const order = deck.summon(slot);
    if (!order) return false;
    const p = this.player;
    p.yaw = Math.atan2(target.ai.x - p.pos.x, target.ai.z - p.pos.z);
    telemetry.add('summons', order.slots.length);
    order.slots.forEach((s, i) => {
      const echo = deck.slots[s]!;
      const spread = order.overload ? [0, 1.15, -1.15][i]! : 0;
      this.phantom(echo.archetype).summon(p.pos, target.ai, echo.stars, i * 0.17, spread, order.overload);
    });
    sfx.play(order.overload ? 'overload' : 'summon');
    if (order.overload) {
      telemetry.add('overloads');
      const color = ELEMENTS[deck.resonance.element ?? 'umbra'].color;
      camera.pullIn(-0.55);
      camera.shake(0.4);
      time.slowMotion(0.45, 0.8);
      this.d.grade.zoom = 0.5;
      this.arena.pulse(p.pos, 1.5);
      this.d.fx.impacts.spawn('wave', V1.copy(p.pos), 5, color, 0.7);
      this.events.onBanner('Tri-Pact Overload', ELEMENTS[deck.resonance.element ?? 'umbra'].name, 'overload');
      this.in(1.05, () => this.nova(new Vector3(target.ai.x, 0, target.ai.z), color));
    }
    this.events.onChange();
    return true;
  }

  private phantom(id: ArchetypeId): EchoPhantom {
    let p = this.phantoms.find((x) => x.id === id && !x.active);
    if (!p) {
      p = new EchoPhantom(id, this.d.assets, this.floorScope);
      this.phantoms.push(p);
    }
    this.arena.group.add(p.body.root);
    return p;
  }

  onArrive(p: EchoPhantom): void {
    const at = V1.copy(p.pos).setY(p.body.height * 0.5);
    this.d.fx.smoke(at, p.color, 24, 0.5);
    this.d.fx.impacts.spawn('wave', at, 1.8, p.color, 0.45);
    this.arena.flashAt(at, p.color, 6);
  }

  onHit(ph: EchoPhantom): void {
    const { fx, camera, player, numbers, sfx } = this.d;
    const info = ECHOES[ph.id];
    const shape = ph.plan.shape;
    const at = V1.copy(ph.pos).setY(ph.body.height * 0.5);
    const yaw = ph.yaw;
    sfx.play('heavy');
    camera.shake(0.35);
    if (shape.kind === 'arc') {
      const size = shape.radius * 0.95;
      fx.slashes.slash(at, yaw, { roll: -24, dir: 1, size, span: 230, color: ph.color, life: 0.36 });
      if (ph.id === 'wraith_blade') this.in(0.07, () => fx.slashes.slash(V1.copy(ph.pos).setY(1), yaw, { roll: 34, dir: -1, size, span: 230, color: ph.color, life: 0.36 }));
    } else {
      const off = shape.kind === 'circle' ? shape.offset : 2.5;
      const hit = V2.set(ph.pos.x + Math.sin(yaw) * off, 0.3, ph.pos.z + Math.cos(yaw) * off);
      fx.impacts.spawn('wave', hit, shape.kind === 'circle' ? shape.radius : 3, ph.color, 0.5);
      fx.dust(hit, ph.color, 34);
      this.arena.pulse(hit, 1.1);
      this.arena.flashAt(hit, ph.color, 13);
      if (shape.kind === 'line') fx.particles.emit({ at, count: 40, color: ph.color, speed: 22, life: 0.32, size: 0.09, stretch: 3.4, drag: 4, dir: V3.set(Math.sin(yaw), 0, Math.cos(yaw)), cone: 0.1, spread: 0.6, power: 4 });
    }
    const damage = info.damage * EchoDeck.starPower(ph.stars) * (ph.overload ? 1.25 : 1);
    for (const e of this.enemies) {
      if (!e.targetable || !inHitbox(shape, ph.pos.x, ph.pos.z, yaw, e.ai.x, e.ai.z, e.ai.info.radius)) continue;
      const dx = e.ai.x - ph.pos.x;
      const dz = e.ai.z - ph.pos.z;
      const n = Math.hypot(dx, dz) || 1;
      this.hitEnemy(e, { damage, toughness: info.toughness, dirX: dx / n, dirZ: dz / n, hitStop: 0.08, source: 'echo', color: ph.color });
    }
    if (ph.id === 'tide_warden') {
      const shield = Math.round(180 * EchoDeck.starPower(ph.stars));
      player.barrier = Math.max(player.barrier, shield);
      numbers.spawn(`Barrier ${shield}`, V2.copy(player.pos).setY(1.9), 'word', ph.color);
      fx.impacts.spawn('wave', V2.copy(player.pos), 1.8, ph.color, 0.5);
    }
    this.events.onChange();
  }

  private nova(at: Vector3, color: string): void {
    const { fx, camera, sfx, grade } = this.d;
    fx.impacts.spawn('wave', at, 9, color, 0.8);
    fx.impacts.spawn('star', V1.copy(at).setY(1.2), 6, color, 0.4);
    fx.particles.emit({ at: V1, count: 90, color, speed: 13, life: 0.9, size: 0.09, stretch: 2, drag: 3, gravity: 5, power: 4 });
    this.arena.pulse(at, 2);
    this.arena.flashAt(V1, color, 27);
    camera.shake(0.8);
    camera.punch(-6);
    grade.flash = 0.6;
    sfx.play('extract');
    for (const e of this.enemies) {
      if (!e.targetable) continue;
      const dx = e.ai.x - at.x;
      const dz = e.ai.z - at.z;
      const n = Math.hypot(dx, dz) || 1;
      if (n > 7.5) continue;
      this.hitEnemy(e, { damage: 160, toughness: 60, dirX: dx / n, dirZ: dz / n, hitStop: 0.12, source: 'echo', color });
    }
  }

  // --------------------------------------------------------------- rendering
  render(alpha: number, dt: number, enemyScale: number): void {
    const { fx, player } = this.d;
    fx.bars.begin();
    for (const e of this.enemies) {
      e.render(alpha, dt, dt * (e.ai.alive ? enemyScale * e.ai.slow : 1));
      if (!e.ai.boss && e.ai.alive && e !== this.focus && e.barAlpha > 0.01) {
        e.body.head.getWorldPosition(V1);
        V1.y += 0.42;
        fx.bars.add(V1, e.ai.hp / e.ai.maxHp, e.ai.toughness / e.ai.maxToughness, e.ai.exposed, e.barAlpha);
      }
    }
    fx.bars.end();
    for (const p of this.phantoms) p.render(dt);

    const palm = player.palm.getWorldPosition(V2);
    if (this.extracting && !this.pulled) {
      fx.cores.tether(0, this.chest(this.extracting, V1), palm, this.extracting.color, 0.13);
      if (this.extracting.core) fx.cores.tether(1, V1, palm, '#ffffff', 0.04);
    }
    let slot = 2;
    for (const c of this.drops) {
      if (!c.homing || slot > 3) continue;
      fx.cores.tether(slot++, c.handle.position, palm, ELEMENTS[ECHOES[c.archetype].element].color, 0.07);
    }
  }

  /** Height the camera should frame for the current target. */
  get focusHeight(): number {
    return this.focus ? this.focus.body.height : 0;
  }

  releaseEffects(): void {
    const { slashes } = this.d.fx;
    slashes.release(this.blade);
    this.blade = null;
    for (const e of this.enemies) if (e.ribbon) slashes.release(e.ribbon);
    this.d.fx.clear();
  }
}

const V1 = new Vector3();
const V2 = new Vector3();
const V3 = new Vector3();
const V4 = new Vector3();
