/**
 * Enemy state machine. Pure simulation on the ground plane: no three.js scene
 * access, no rendering. The owner reacts through the AIWorld callbacks.
 *
 *   IDLE -> APPROACH -> TELEGRAPH -> ACTIVE_HITBOX -> RECOVERY -> IDLE
 *   any  -> STAGGERED -> CORE_EXPOSED -> APPROACH   (Toughness broken)
 *   any  -> DEAD
 */
import { CORE, FLOOR_SCALING } from '../config/balance';
import { ENEMIES, type EnemyInfo } from '../config/echoes';
import { angleDelta } from '../engine/CameraRig';
import type { ArchetypeId, AttackDef, EnemyState } from '../types';

export interface AIWorld {
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerAlive: boolean;
  /** Limits how many enemies may attack at once. */
  requestToken(ai: EnemyAI): boolean;
  onState(ai: EnemyAI, next: EnemyState, prev: EnemyState): void;
  /** Impact is `lead` seconds away: show the glint and play the cue. */
  onWarning(ai: EnemyAI, def: AttackDef): void;
  onStrike(ai: EnemyAI, def: AttackDef): void;
  /** Called every step while the hitbox is open. Return true once it has connected. */
  onHitbox(ai: EnemyAI, def: AttackDef): boolean;
  onPhase(ai: EnemyAI, phase: number): void;
}

const WARNING_LEAD = 0.3;
const PHASE_SHIFT_TIME = 1.7;

export class EnemyAI {
  readonly info: EnemyInfo;
  readonly boss: boolean;
  readonly phases: number;
  state: EnemyState = 'IDLE';
  /** Seconds spent in the current state. */
  time = 0;
  x: number;
  z: number;
  yaw = 0;
  /** Planar speed in m/s, used to blend locomotion. */
  speed = 0;
  hp: number;
  maxHp: number;
  toughness: number;
  maxToughness: number;
  phase = 1;
  attack: AttackDef | null = null;
  /** Hitbox origin, frozen when the strike opens. */
  originX = 0;
  originZ = 0;
  originYaw = 0;
  /** The boss at zero HP kneels here until its core is torn out. */
  doomed = false;
  /** True while the hunter is pulling the core; freezes the exposed timer. */
  held = false;
  /** Movement and attack speed factor from chill effects. */
  slow = 1;

  private wait: number;
  private intent: AttackDef | null = null;
  private connected = false;
  private warned = false;
  private strafe: 1 | -1;
  private readonly cooldowns = new Map<string, number>();
  private phaseShift = 0;
  private flinch = 0;
  private sinceHit = 10;

  constructor(
    readonly id: ArchetypeId,
    x: number,
    z: number,
    private readonly floor: number,
    private readonly rng: () => number,
    delay: number,
  ) {
    this.info = ENEMIES[id];
    this.boss = id === 'ruin_sovereign';
    this.phases = this.boss ? 3 : 1;
    this.x = x;
    this.z = z;
    this.maxHp = this.info.hp * (this.boss ? 1 : 1 + (floor - 1) * FLOOR_SCALING.hp);
    this.hp = this.maxHp;
    this.maxToughness = this.info.toughness;
    this.toughness = this.maxToughness;
    this.wait = delay;
    this.strafe = rng() > 0.5 ? 1 : -1;
  }

  get alive(): boolean {
    return this.state !== 'DEAD';
  }

  get exposed(): boolean {
    return this.state === 'CORE_EXPOSED';
  }

  get attacking(): boolean {
    return this.state === 'TELEGRAPH' || this.state === 'ACTIVE_HITBOX';
  }

  get invulnerable(): boolean {
    return this.phaseShift > 0 || this.doomed || !this.alive;
  }

  get shifting(): boolean {
    return this.phaseShift > 0;
  }

  /** Attack duration factor: faster on higher floors and in later boss phases. */
  get tempo(): number {
    return Math.max(0.72, 1 - (this.boss ? 0 : (this.floor - 1) * FLOOR_SCALING.telegraph) - (this.phase - 1) * 0.1);
  }

  get damageScale(): number {
    return 1 + (this.floor - 1) * FLOOR_SCALING.damage * (this.boss ? 0.4 : 1);
  }

  telegraphProgress(): number {
    return this.attack && this.state === 'TELEGRAPH' ? Math.min(1, this.time / (this.attack.telegraph * this.tempo)) : 0;
  }

  /** Where the current attack's footprint is anchored: lunging arcs land ahead of the body. */
  anchor(def: AttackDef): { x: number; z: number; yaw: number } {
    if (this.state === 'ACTIVE_HITBOX') return { x: this.originX, z: this.originZ, yaw: this.originYaw };
    const ahead = def.shape.kind === 'line' ? 0 : def.lunge;
    return { x: this.x + Math.sin(this.yaw) * ahead, z: this.z + Math.cos(this.yaw) * ahead, yaw: this.yaw };
  }

  update(dt: number, world: AIWorld): void {
    const step = dt * this.slow;
    this.time += step;
    this.sinceHit += dt;
    this.flinch = Math.max(0, this.flinch - dt);
    for (const [k, v] of this.cooldowns) this.cooldowns.set(k, Math.max(0, v - step));
    this.speed = 0;

    const dx = world.playerX - this.x;
    const dz = world.playerZ - this.z;
    const dist = Math.hypot(dx, dz);
    const toPlayer = Math.atan2(dx, dz);

    // Toughness recovers when left alone, so breaks reward pressure.
    if (this.sinceHit > 4 && this.toughness < this.maxToughness && this.state !== 'STAGGERED' && this.state !== 'CORE_EXPOSED') {
      this.toughness = Math.min(this.maxToughness, this.toughness + this.maxToughness * 0.07 * dt);
    }

    switch (this.state) {
      case 'IDLE':
        if (this.phaseShift > 0) {
          this.phaseShift -= dt;
          if (this.phaseShift <= 0) this.enter('APPROACH', world);
          break;
        }
        this.turn(toPlayer, 5, step);
        if (this.time >= this.wait && world.playerAlive) this.enter('APPROACH', world);
        break;

      case 'APPROACH':
        this.approach(step, dist, toPlayer, world);
        break;

      case 'TELEGRAPH': {
        const def = this.attack!;
        const total = def.telegraph * this.tempo;
        // Track the hunter, then commit for the last stretch so dodging works.
        if (this.time < total * 0.72) this.turn(toPlayer, def.lunge > 4 ? 7 : 5, step);
        if (!this.warned && this.time >= total - WARNING_LEAD) {
          this.warned = true;
          world.onWarning(this, def);
        }
        if (this.time >= total) {
          const a = this.anchor(def);
          this.originX = a.x;
          this.originZ = a.z;
          this.originYaw = a.yaw;
          this.connected = false;
          this.enter('ACTIVE_HITBOX', world);
          world.onStrike(this, def);
          // Resolve the first contact in this same step: the impact lands exactly when the telegraph fills.
          this.connected = world.onHitbox(this, def);
        }
        break;
      }

      case 'ACTIVE_HITBOX': {
        const def = this.attack!;
        const pass = def.shape.kind === 'line' && def.lunge > 4;
        if (def.lunge && (pass || dist > this.info.radius + 0.75)) this.advance(this.yaw, def.lunge / def.active, step);
        if (!this.connected) this.connected = world.onHitbox(this, def);
        // The callback may have parried us into STAGGERED; only continue if we are still striking.
        if (this.state === 'ACTIVE_HITBOX' && this.time >= def.active) this.finishAttack(def, world);
        break;
      }

      case 'RECOVERY':
        if (this.time >= this.wait) {
          const [lo, hi] = this.info.tempo;
          this.wait = (lo + (hi - lo) * this.rng()) * (this.boss ? 1 - (this.phase - 1) * 0.3 : 1);
          this.enter('IDLE', world);
        }
        break;

      case 'STAGGERED':
        if (this.time >= CORE.staggerTime) this.enter('CORE_EXPOSED', world);
        break;

      case 'CORE_EXPOSED':
        if (this.held || this.doomed) this.time = Math.min(this.time, 0.01);
        else if (this.time >= CORE.exposedTime) this.recoverCore(world);
        break;

      case 'DEAD':
        break;
    }
  }

  /** Apply damage. Returns the amount that landed. */
  damage(amount: number, toughness: number, world: AIWorld): number {
    if (this.invulnerable) return 0;
    this.sinceHit = 0;
    const before = this.hp;
    this.hp = Math.max(0, this.hp - amount);
    if (this.boss) {
      const floorHp = (this.maxHp * (this.phases - this.phase)) / this.phases;
      if (this.phase < this.phases && this.hp <= floorHp) {
        this.hp = floorHp;
        this.shiftPhase(world);
        return before - this.hp;
      }
      if (this.hp <= 0) {
        // The Sovereign cannot die until its core is severed.
        this.hp = 1;
        this.doomed = true;
        this.toughness = 0;
        this.enter('STAGGERED', world);
        return before;
      }
    } else if (this.hp <= 0) {
      this.kill(world);
      return before;
    }
    if (!this.boss && !this.attacking) this.flinch = 0.16;
    this.chipToughness(toughness, world);
    return before - this.hp;
  }

  chipToughness(amount: number, world: AIWorld): void {
    if (this.invulnerable || this.state === 'STAGGERED' || this.state === 'CORE_EXPOSED') return;
    this.toughness = Math.max(0, this.toughness - amount);
    if (this.toughness <= 0) this.enter('STAGGERED', world);
  }

  /** A parry landed: heavy Toughness damage, and the attack chain is cut short even if it holds. */
  deflect(toughness: number, world: AIWorld): void {
    this.sinceHit = 0;
    this.chipToughness(toughness, world);
    if (!this.attacking) return;
    this.wait = 1.15;
    this.enter('RECOVERY', world);
  }

  /** Start an attack now, `lead` seconds before it lands (debug). */
  forceAttack(lead: number, world: AIWorld, id?: string): AttackDef {
    const def = this.info.attacks.find((a) => (id ? a.id === id : a.parryable && !a.chainOnly && a.range[0] === 0))!;
    this.phaseShift = 0;
    this.begin(def, world);
    this.time = Math.max(0, def.telegraph * this.tempo - lead);
    return def;
  }

  /** Force the core open (debug and scripted moments). */
  expose(world: AIWorld): void {
    if (!this.alive) return;
    this.phaseShift = 0;
    this.toughness = 0;
    this.enter('CORE_EXPOSED', world);
  }

  /** The hunter tore the core out. Regular enemies die; the boss loses a chunk of its bar. */
  extracted(world: AIWorld): 'killed' | 'wounded' {
    this.held = false;
    if (!this.boss || this.doomed) {
      this.doomed = false;
      this.kill(world);
      return 'killed';
    }
    const phase = this.phase;
    this.recoverCore(world);
    this.damage(this.maxHp * CORE.bossExtractFraction, 0, world);
    if (this.phase === phase && this.state === 'APPROACH') {
      this.wait = 0.8;
      this.enter('RECOVERY', world);
    }
    return 'wounded';
  }

  kill(world: AIWorld): void {
    this.hp = 0;
    this.enter('DEAD', world);
  }

  /** Jump the boss to a phase (debug). */
  forcePhase(phase: number, world: AIWorld): void {
    if (!this.boss || phase < 1 || phase > this.phases) return;
    this.hp = (this.maxHp * (this.phases - phase + 1)) / this.phases;
    this.phase = phase - 1;
    this.shiftPhase(world);
  }

  private shiftPhase(world: AIWorld): void {
    this.phase++;
    this.toughness = this.maxToughness;
    this.cooldowns.clear();
    this.phaseShift = PHASE_SHIFT_TIME;
    this.wait = 0;
    this.enter('IDLE', world);
    world.onPhase(this, this.phase);
  }

  private recoverCore(world: AIWorld): void {
    this.toughness = this.maxToughness;
    this.enter('APPROACH', world);
  }

  private enter(next: EnemyState, world: AIWorld): void {
    const prev = this.state;
    this.state = next;
    this.time = 0;
    if (next !== 'TELEGRAPH' && next !== 'ACTIVE_HITBOX') this.attack = null;
    if (next === 'APPROACH') this.intent = null;
    world.onState(this, next, prev);
  }

  private begin(def: AttackDef, world: AIWorld): void {
    this.attack = def;
    this.warned = false;
    this.cooldowns.set(def.id, def.cooldown);
    this.enter('TELEGRAPH', world);
  }

  private finishAttack(def: AttackDef, world: AIWorld): void {
    const next = def.chain ? this.info.attacks.find((a) => a.id === def.chain) : undefined;
    if (next && world.playerAlive) {
      this.begin(next, world);
      return;
    }
    this.wait = def.recovery;
    this.enter('RECOVERY', world);
  }

  private approach(dt: number, dist: number, toPlayer: number, world: AIWorld): void {
    this.turn(toPlayer, 6, dt);
    if (this.flinch > 0 || !world.playerAlive) return;
    if (!this.intent || (this.time > 2.6 && this.rng() < 0.02)) this.intent = this.choose(dist);
    const def = this.intent;
    if (def && dist >= def.range[0] && dist <= def.range[1]) {
      if (world.requestToken(this)) {
        this.begin(def, world);
        return;
      }
      // Circle at a distance until it is our turn.
      const pull = dist - this.info.spacing;
      this.advance(toPlayer + (Math.PI / 2) * this.strafe, this.info.speed * 0.42, dt);
      if (Math.abs(pull) > 0.5) this.advance(toPlayer, Math.sign(pull) * this.info.speed * 0.4, dt);
      if (this.rng() < 0.004) this.strafe = this.strafe === 1 ? -1 : 1;
      return;
    }
    if (def && dist < def.range[0]) {
      this.intent = this.choose(dist);
      if (this.intent && dist < this.intent.range[0]) this.advance(toPlayer, -this.info.speed * 0.5, dt);
      return;
    }
    const haste = this.boss ? 1 + (this.phase - 1) * 0.18 : 1;
    this.advance(toPlayer, this.info.speed * haste, dt);
  }

  private choose(dist: number): AttackDef | null {
    const usable = this.info.attacks.filter((a) => !a.chainOnly && (a.phase ?? 1) <= this.phase && (this.cooldowns.get(a.id) ?? 0) <= 0);
    const inRange = usable.filter((a) => dist >= a.range[0] && dist <= a.range[1]);
    const pool = inRange.length ? inRange : usable;
    let roll = this.rng() * pool.reduce((n, a) => n + a.weight, 0);
    for (const a of pool) {
      roll -= a.weight;
      if (roll <= 0) return a;
    }
    return pool[0] ?? null;
  }

  private turn(target: number, rate: number, dt: number): void {
    const d = angleDelta(this.yaw, target);
    this.yaw += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
  }

  private advance(dir: number, speed: number, dt: number): void {
    this.x += Math.sin(dir) * speed * dt;
    this.z += Math.cos(dir) * speed * dt;
    this.speed = Math.max(this.speed, Math.abs(speed));
  }
}
