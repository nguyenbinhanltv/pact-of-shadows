/** Binds an EnemyAI to its body: animation, telegraph glow, exposed core, status effects, dissolve. */
import { Color, MathUtils, Vector3 } from 'three';
import { EnemyAI } from '../ai/EnemyAI';
import { ECHOES, ELEMENTS } from '../config/echoes';
import type { AssetLibrary } from '../engine/AssetLibrary';
import { angleDelta } from '../engine/CameraRig';
import type { DisposalScope } from '../engine/DisposalRegistry';
import type { ArchetypeId, EnemyState } from '../types';
import type { CoreHandle } from '../vfx/shadowCoreVFX';
import type { Ribbon } from '../vfx/slashRibbonPool';
import { TELEGRAPH_COLORS, type TelegraphHandle } from '../vfx/telegraphPool';
import { EchoBody } from './EchoBody';

const SPAWN_TIME = 0.85;
const DISSOLVE_TIME = 1.15;
const BASE_GLOW = 2.4;

let nextId = 1;

export class Enemy {
  readonly id = nextId++;
  readonly ai: EnemyAI;
  readonly body: EchoBody;
  readonly color: string;
  readonly view = new Vector3();
  private readonly prev = new Vector3();
  private prevYaw = 0;
  /** Exposed core shown on the body. */
  core: CoreHandle | null = null;
  telegraph: TelegraphHandle | null = null;
  ribbon: Ribbon | null = null;
  burnLeft = 0;
  burnPower = 0;
  burnTick = 0;
  chillLeft = 0;
  chillPower = 0;
  /** Set when the core was torn out, so death does not drop another. */
  severed = false;
  spawnAge = 0;
  deadFor = 0;
  /** Lags behind real HP to show the last chunk taken. */
  barAlpha = 0;
  private flash = 0;
  private readonly flinchDir = new Vector3();
  private flinch = 0;
  private readonly glowTint = new Color('#ffffff');
  private glow = BASE_GLOW;

  constructor(
    id: ArchetypeId,
    x: number,
    z: number,
    yaw: number,
    floor: number,
    rng: () => number,
    delay: number,
    assets: AssetLibrary,
    scope: DisposalScope,
  ) {
    this.ai = new EnemyAI(id, x, z, floor, rng, SPAWN_TIME + delay);
    this.ai.yaw = yaw;
    this.prevYaw = yaw;
    this.prev.set(x, 0, z);
    this.color = ELEMENTS[ECHOES[id].element].color;
    this.body = new EchoBody(id, assets, scope, { rimColor: this.ai.info.rim, rimStrength: 1.1, glow: BASE_GLOW }, true);
    this.body.material.cel.uDissolveColor.value.set(this.color);
    this.body.dissolve = 1;
    this.body.play(this.ai.boss ? 'roar' : 'idle', 0);
    this.render(1, 0, 0);
  }

  get name(): string {
    return ECHOES[this.ai.id].name;
  }

  get gone(): boolean {
    return this.ai.state === 'DEAD' && this.deadFor > DISSOLVE_TIME;
  }

  get targetable(): boolean {
    return this.ai.alive && this.spawnAge > SPAWN_TIME * 0.5;
  }

  beginStep(): void {
    this.prev.set(this.ai.x, 0, this.ai.z);
    this.prevYaw = this.ai.yaw;
  }

  /** React to a hit: white flash and a lean away from the blow. */
  struck(dirX: number, dirZ: number, power: number): void {
    this.flash = Math.max(this.flash, 0.55 + power * 0.45);
    this.flinch = Math.max(this.flinch, 0.35 + power * 0.65);
    this.flinchDir.set(dirX, 0, dirZ);
  }

  /** Swap clips when the AI changes state. */
  onState(next: EnemyState): void {
    const { ai, body } = this;
    switch (next) {
      case 'IDLE':
        body.play(ai.shifting ? 'roar' : 'idle', ai.shifting ? 0.1 : 0.28);
        break;
      case 'APPROACH':
        body.play('idle', 0.2);
        break;
      case 'TELEGRAPH':
        body.play(ai.attack!.id, 0.14, 1 / ai.tempo);
        break;
      case 'ACTIVE_HITBOX':
        body.rig.speed = 1;
        body.rig.time = ai.attack!.telegraph;
        break;
      case 'STAGGERED':
        body.play('stagger', 0.05);
        break;
      case 'CORE_EXPOSED':
        body.play('exposed', 0.2);
        break;
      case 'DEAD':
        body.play(this.severed ? 'ripped' : 'dead', 0.06);
        break;
      case 'RECOVERY':
        break;
    }
  }

  render(alpha: number, dt: number, enemyDt: number): void {
    const { ai, body } = this;
    this.view.set(MathUtils.lerp(this.prev.x, ai.x, alpha), 0, MathUtils.lerp(this.prev.z, ai.z, alpha));
    body.root.position.copy(this.view);
    const yaw = this.prevYaw + angleDelta(this.prevYaw, ai.yaw) * alpha;
    body.root.rotation.y = yaw;

    if (ai.state === 'APPROACH') {
      const clip = ai.speed > 0.2 ? 'run' : 'idle';
      if (body.rig.clipName !== clip) body.play(clip, 0.2);
      if (clip === 'run') body.rig.speed = Math.max(0.55, ai.speed / ai.info.speed);
    }

    this.spawnAge += dt;
    if (ai.state === 'DEAD') {
      this.deadFor += dt;
      body.dissolve = MathUtils.clamp((this.deadFor - 0.18) / (DISSOLVE_TIME - 0.25), 0, 1);
    } else body.dissolve = MathUtils.clamp(1 - this.spawnAge / SPAWN_TIME, 0, 1);

    // Lean away from the last blow, in the body's own frame.
    this.flinch = Math.max(0, this.flinch - dt * 5);
    const f = this.flinch * this.flinch * (ai.boss ? 0.16 : 0.5);
    const local = angleDelta(yaw, Math.atan2(this.flinchDir.x, this.flinchDir.z));
    body.rig.flex.set(Math.cos(local) * f, Math.sin(local) * f * 0.6, -Math.sin(local) * f);
    body.rig.root.position.y = 0;

    const cel = body.material.cel;
    this.flash = Math.max(0, this.flash - dt * 11);
    cel.uFlash.value = this.flash * 0.7;

    // The weapon and eyes charge up in the telegraph colour, peaking at impact.
    const p = ai.telegraphProgress();
    const charging = p > 0 && ai.attack !== null;
    const want = charging ? BASE_GLOW + p * p * 5 : ai.exposed || ai.state === 'STAGGERED' ? 0.9 : BASE_GLOW + (ai.phase - 1) * 0.8;
    this.glow += (want - this.glow) * Math.min(1, dt * 14);
    cel.uGlow.value = this.glow;
    TINT.set(charging ? (ai.attack!.parryable ? TELEGRAPH_COLORS.parry : TELEGRAPH_COLORS.unblockable) : '#ffffff');
    this.glowTint.lerp(TINT, Math.min(1, dt * 9));
    cel.uGlowTint.value.copy(this.glowTint);
    const chill = this.chillLeft > 0 ? 1.1 : 0;
    cel.uRimStrength.value += (1.1 + chill + (charging ? p * 0.9 : 0) - cel.uRimStrength.value) * Math.min(1, dt * 10);

    this.barAlpha = MathUtils.damp(this.barAlpha, ai.alive && this.spawnAge > SPAWN_TIME ? 1 : 0, 10, dt);
    body.update(enemyDt);
    if (this.core) body.core.getWorldPosition(this.core.position);
  }
}

const TINT = new Color();
