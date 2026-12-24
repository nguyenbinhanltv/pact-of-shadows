/** The Hunter: movement, combo, Shadow Step, guard and parry, skill, extraction. */
import { type Object3D, SkinnedMesh, Vector3 } from 'three';
import { COMBO, type ComboStep, CORE, DODGE, PARRY, PLAYER, SKILL } from '../config/balance';
import { angleDelta } from '../engine/CameraRig';
import { firstSkinnedMesh } from '../engine/AssetLibrary';
import type { DisposalScope } from '../engine/DisposalRegistry';
import type { InputManager } from '../engine/InputManager';
import type { PlayerState } from '../types';
import { type CelRimMaterial, createCelRimMaterial, createOutlineMaterial } from '../vfx/celRimMaterial';
import { hunterClips } from './clips';
import { type Clip, Rig } from './Rig';
import { SpringBones } from './SpringBones';

export interface AimTarget {
  x: number;
  z: number;
  radius: number;
}

export interface PlayerWorld {
  readonly cameraYaw: number;
  readonly arenaRadius: number;
  /** Best enemy to face, given a preferred direction. */
  aim(x: number, z: number, dir: number, maxRange: number): AimTarget | null;
  /** An enemy whose core can be pulled from here. */
  extractable(): AimTarget | null;
  onAttackStart(index: number): void;
  onSlash(step: ComboStep, slash: ComboStep['slashes'][number]): void;
  onComboHit(step: ComboStep, index: number): void;
  onDodge(): void;
  onGuard(): void;
  onSkill(): void;
  onSkillHit(): void;
  onExtractStart(): void;
  onExtractImpact(): void;
  onExtractEnd(): void;
  /** Returns true when an echo answered. */
  onSummon(slot?: number): boolean;
}

export class Player {
  readonly root: Object3D;
  readonly rig: Rig;
  readonly material: CelRimMaterial;
  readonly springs: SpringBones;
  readonly palm: Object3D;
  readonly bladeBase: Object3D;
  readonly bladeTip: Object3D;
  readonly auraSocket: Object3D;

  readonly pos = new Vector3(0, 0, 8);
  private readonly prev = new Vector3(0, 0, 8);
  /** Interpolated position used for rendering, camera and VFX. */
  readonly view = new Vector3(0, 0, 8);
  yaw = Math.PI;
  private prevYaw = Math.PI;
  viewYaw = Math.PI;
  readonly vel = new Vector3();

  hp: number = PLAYER.maxHp;
  maxHp: number = PLAYER.maxHp;
  barrier = 0;
  state: PlayerState = 'idle';
  /** Seconds in the current state. */
  time = 0;
  /** Position where the last Shadow Step began; perfect dodges are judged against it. */
  readonly dodgeFrom = new Vector3();
  comboIndex = 0;
  skillCooldown = 0;
  /** Next hit is a guaranteed critical (after a parry or perfect dodge). */
  empowered = 0;
  invuln = 0;

  private readonly clips: Record<string, Clip>;
  private hitsDone = 0;
  private slashesDone = 0;
  private dodgeCooldown = 0;
  private dodgeDir = 0;
  private guardAge = 10;
  private sinceGuardPress = 10;
  private parryArmed = false;
  private lungeLeft = 0;
  private lungeTime = 0;
  private flash = 0;
  private breath = 0;

  constructor(root: Object3D, scope: DisposalScope) {
    this.root = root;
    const mesh = firstSkinnedMesh(root);
    this.material = createCelRimMaterial({ rimColor: '#a98bff', rimStrength: 0.95, glow: 2.7 });
    this.material.cel.uFlashColor.value.setRGB(1, 0.2, 0.28); // hurt reads red, unlike the white flash on enemies
    mesh.material = this.material;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const ink = new SkinnedMesh(mesh.geometry, createOutlineMaterial());
    ink.bind(mesh.skeleton, mesh.bindMatrix);
    ink.frustumCulled = false;
    ink.userData.runtime = true;
    mesh.parent!.add(ink);

    this.rig = new Rig(root, 1.75);
    this.clips = hunterClips(this.rig);
    this.springs = new SpringBones(this.rig)
      .chain('coat_FL', { stiffness: 1.0, gravity: 3 }).chain('coat_FR', { stiffness: 1.0, gravity: 3 })
      .chain('coat_SL', { stiffness: 0.9, gravity: 3 }).chain('coat_SR', { stiffness: 0.9, gravity: 3 })
      .chain('coat_BL', { stiffness: 0.7, gravity: 3 }).chain('coat_BR', { stiffness: 0.7, gravity: 3 })
      .chain('scarf_A', { stiffness: 0.16, drag: 0.10, gravity: 1.6, wind: 2.2 }).chain('scarf_B', { stiffness: 0.16, drag: 0.10, gravity: 1.8, wind: 2.0 })
      .collide('thighL', 'shinL', 0.095).collide('thighR', 'shinR', 0.095)
      .collide('shinL', 'footL', 0.08).collide('shinR', 'footR', 0.08)
      .collide('spine', 'chest', 0.15);
    this.palm = this.rig.bone('socket_core_palm');
    this.bladeBase = this.rig.bone('socket_weapon_base');
    this.bladeTip = this.rig.bone('socket_weapon_tip');
    this.auraSocket = this.rig.bone('socket_back_aura');
    scope.trackObject(root);
    this.setState('idle');
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  get intangible(): boolean {
    return this.invuln > 0 || this.state === 'extract' || (this.state === 'dodge' && this.time < DODGE.iFrames);
  }

  get perfectDodgeOpen(): boolean {
    return this.state === 'dodge' && this.time <= DODGE.perfectWindow;
  }

  get guarding(): boolean {
    return this.state === 'guard';
  }

  /** Guard was raised recently enough to turn this impact into a parry. */
  get parryOpen(): boolean {
    return this.state === 'guard' && this.parryArmed && this.guardAge <= PARRY.window;
  }

  get guardHeldFor(): number {
    return this.guardAge;
  }

  reset(x: number, z: number, yaw: number): void {
    this.pos.set(x, 0, z);
    this.prev.copy(this.pos);
    this.view.copy(this.pos);
    this.yaw = this.prevYaw = this.viewYaw = yaw;
    this.vel.set(0, 0, 0);
    this.invuln = 0;
    this.empowered = 0;
    this.skillCooldown = 0;
    this.barrier = 0;
    this.springs.reset();
    this.setState('idle', 0);
  }

  update(dt: number, input: InputManager, w: PlayerWorld): void {
    this.prev.copy(this.pos);
    this.prevYaw = this.yaw;
    this.time += dt;
    this.guardAge += dt;
    this.sinceGuardPress += dt;
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    this.skillCooldown = Math.max(0, this.skillCooldown - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.empowered = Math.max(0, this.empowered - dt);

    if (this.state === 'dead') {
      this.vel.set(0, 0, 0);
      return;
    }

    const stick = input.move();
    const moving = Math.hypot(stick.x, stick.y) > 0.1;
    // Camera yaw points forward; the hunter's right is forward rotated by -90 degrees.
    const stickYaw = w.cameraYaw + Math.atan2(-stick.x, stick.y);

    if (this.state !== 'extract') this.readActions(input, w, moving, stickYaw);

    let wantX = 0;
    let wantZ = 0;
    switch (this.state) {
      case 'idle':
      case 'run': {
        if (moving) {
          const s = PLAYER.runSpeed * Math.min(1, Math.hypot(stick.x, stick.y));
          wantX = Math.sin(stickYaw) * s;
          wantZ = Math.cos(stickYaw) * s;
          this.turnTo(stickYaw, PLAYER.turnRate, dt);
          if (this.state !== 'run') this.setState('run');
        } else if (this.state !== 'idle') this.setState('idle');
        break;
      }
      case 'attack': {
        const step = COMBO[this.comboIndex]!;
        while (this.slashesDone < step.slashes.length && this.time >= step.slashes[this.slashesDone]!.at) w.onSlash(step, step.slashes[this.slashesDone++]!);
        while (this.hitsDone < step.hits.length && this.time >= step.hits[this.hitsDone]!) {
          this.hitsDone++;
          w.onComboHit(step, this.comboIndex);
        }
        if (this.time >= step.duration || (this.time >= step.chainAt && moving)) this.setState('idle');
        break;
      }
      case 'dodge': {
        const k = Math.min(1, this.time / DODGE.duration);
        const speed = (DODGE.distance / DODGE.duration) * 2 * (1 - k);
        this.vel.set(Math.sin(this.dodgeDir) * speed, 0, Math.cos(this.dodgeDir) * speed);
        if (this.time >= DODGE.duration) {
          this.dodgeCooldown = DODGE.cooldown;
          this.setState(moving ? 'run' : 'idle');
        }
        break;
      }
      case 'guard': {
        const t = w.aim(this.pos.x, this.pos.z, this.yaw, 9);
        if (t) this.turnTo(Math.atan2(t.x - this.pos.x, t.z - this.pos.z), 14, dt);
        // A tap still holds long enough for the parry window to play out.
        if (!input.isHeld('guard') && this.time > PARRY.window + 0.06) this.setState('idle');
        break;
      }
      case 'parry':
        if (this.time >= 0.42) this.setState('idle');
        break;
      case 'skill':
        if (this.hitsDone === 0 && this.time >= SKILL.hitAt) {
          this.hitsDone = 1;
          w.onSkillHit();
        }
        if (this.time >= SKILL.duration || (this.time > 0.5 && moving)) this.setState('idle');
        break;
      case 'extract': {
        const t = w.extractable();
        if (t && this.hitsDone === 0) this.turnTo(Math.atan2(t.x - this.pos.x, t.z - this.pos.z), 14, dt);
        if (this.hitsDone === 0 && this.time >= CORE.extractImpact) {
          this.hitsDone = 1;
          w.onExtractImpact();
        }
        if (this.time >= CORE.extractDuration) {
          this.setState('idle');
          w.onExtractEnd();
        }
        break;
      }
      case 'summon':
        if (this.time >= 0.42 || (this.time > 0.2 && moving)) this.setState('idle');
        break;
      case 'hurt':
        if (this.time >= 0.42) this.setState('idle');
        break;
    }

    if (this.state !== 'dodge') {
      const a = Math.min(1, PLAYER.accel * dt);
      this.vel.x += (wantX - this.vel.x) * a;
      this.vel.z += (wantZ - this.vel.z) * a;
    }
    this.pos.addScaledVector(this.vel, dt);
    if (this.lungeTime > 0) {
      const s = Math.min(dt, this.lungeTime) / this.lungeTime;
      const d = this.lungeLeft * s;
      this.pos.x += Math.sin(this.yaw) * d;
      this.pos.z += Math.cos(this.yaw) * d;
      this.lungeLeft -= d;
      this.lungeTime -= dt;
    }
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > w.arenaRadius) this.pos.multiplyScalar(w.arenaRadius / r);
  }

  private readActions(input: InputManager, w: PlayerWorld, moving: boolean, stickYaw: number): void {
    const s = this.state;
    const stunned = s === 'hurt' && this.time < 0.24;
    if (stunned) return;

    if (s !== 'dodge' && this.dodgeCooldown <= 0 && input.consume('dodge')) {
      this.dodgeFrom.copy(this.pos);
      this.dodgeDir = moving ? stickYaw : this.yaw + Math.PI;
      if (moving) this.yaw = stickYaw;
      this.setState('dodge', 0.03);
      w.onDodge();
      return;
    }
    // Late Shadow Step frames can be cancelled into anything but another step.
    if (s === 'dodge' && this.time < 0.2) return;

    if (s !== 'guard' && input.consume('guard')) {
      this.raiseGuard(w);
      return;
    }

    // A guard cannot be cancelled inside its parry window, so mashing attack never eats a parry.
    const free = s === 'idle' || s === 'run' || (s === 'guard' && this.time > PARRY.window) || s === 'dodge' || s === 'hurt' || (s === 'parry' && this.time > 0.1) || (s === 'attack' && this.time >= COMBO[this.comboIndex]!.chainAt) || (s === 'skill' && this.time > 0.45) || (s === 'summon' && this.time > 0.16);
    if (!free) return;

    if (input.peek('skill')) {
      const core = w.extractable();
      if (core) {
        input.consume('skill');
        this.yaw = Math.atan2(core.x - this.pos.x, core.z - this.pos.z);
        this.setState('extract', 0.06);
        this.hitsDone = 0;
        w.onExtractStart();
        return;
      }
      if (this.skillCooldown <= 0) {
        input.consume('skill');
        this.faceTarget(w, moving ? stickYaw : this.yaw, 9);
        this.skillCooldown = SKILL.cooldown;
        this.setState('skill', 0.05);
        this.hitsDone = 0;
        this.lunge(0.9, 0.2);
        w.onSkill();
        return;
      }
    }

    for (const [action, slot] of [['slot1', 0], ['slot2', 1], ['slot3', 2], ['summon', undefined]] as const) {
      if (input.consume(action) && w.onSummon(slot)) {
        this.setState('summon', 0.05);
        return;
      }
    }

    if (input.consume('attack')) {
      const chaining = s === 'attack';
      this.comboIndex = chaining ? (this.comboIndex + 1) % COMBO.length : 0;
      const step = COMBO[this.comboIndex]!;
      const t = this.faceTarget(w, moving ? stickYaw : this.yaw, 6.5);
      this.hitsDone = 0;
      this.slashesDone = 0;
      let reach = step.lunge;
      if (t) {
        // Close the gap, but never lunge through the target.
        const gap = Math.hypot(t.x - this.pos.x, t.z - this.pos.z) - t.radius - 1.15;
        reach = Math.max(0, Math.min(gap, step.lunge + 1.8));
      }
      this.lunge(reach, Math.max(0.1, step.hits[0]! - 0.01));
      this.setState('attack', 0.04);
      w.onAttackStart(this.comboIndex);
    }
  }

  private raiseGuard(w: PlayerWorld): void {
    this.parryArmed = this.sinceGuardPress >= PARRY.rearm;
    this.sinceGuardPress = 0;
    this.guardAge = 0;
    this.faceTarget(w, this.yaw, 9);
    this.setState('guard', 0.05);
    w.onGuard();
  }

  private faceTarget(w: PlayerWorld, dir: number, range: number): AimTarget | null {
    const t = w.aim(this.pos.x, this.pos.z, dir, range);
    this.yaw = t ? Math.atan2(t.x - this.pos.x, t.z - this.pos.z) : dir;
    return t;
  }

  private lunge(distance: number, time: number): void {
    this.lungeLeft = distance;
    this.lungeTime = time;
  }

  /** Called by combat when a guard press met an attack inside the window. */
  parried(): void {
    this.invuln = PARRY.invuln;
    this.empowered = 1.8;
    this.setState('parry', 0.02);
  }

  /** Returns HP actually lost. */
  hurt(amount: number, fromX: number, fromZ: number, stagger: boolean): number {
    const soaked = Math.min(this.barrier, amount);
    this.barrier -= soaked;
    const taken = Math.min(this.hp, amount - soaked);
    this.hp -= taken;
    this.flash = 1;
    if (this.hp <= 0) {
      this.setState('dead', 0.1);
      return taken;
    }
    if (stagger && taken > 0) {
      const away = Math.atan2(this.pos.x - fromX, this.pos.z - fromZ);
      this.vel.set(Math.sin(away) * 7, 0, Math.cos(away) * 7);
      this.lungeTime = 0;
      this.invuln = 0.55;
      this.setState('hurt', 0.04);
    }
    return taken;
  }

  push(x: number, z: number): void {
    this.vel.x += x;
    this.vel.z += z;
  }

  heal(amount: number): number {
    const h = Math.min(this.maxHp - this.hp, amount);
    this.hp += h;
    return h;
  }

  forceState(state: PlayerState): void {
    this.setState(state, 0.05);
    this.hitsDone = 0;
  }

  private turnTo(yaw: number, rate: number, dt: number): void {
    const d = angleDelta(this.yaw, yaw);
    this.yaw += d * Math.min(1, rate * dt);
  }

  private setState(next: PlayerState, fade = 0.12): void {
    this.state = next;
    this.time = 0;
    const clip = next === 'attack' ? COMBO[this.comboIndex]!.clip : next;
    this.rig.play(clip, this.clips[clip]!, fade);
  }

  /** Per-rendered-frame visual update. */
  render(alpha: number, dt: number): void {
    this.view.lerpVectors(this.prev, this.pos, alpha);
    this.viewYaw = this.prevYaw + angleDelta(this.prevYaw, this.yaw) * alpha;
    this.root.position.copy(this.view);
    this.root.rotation.y = this.viewYaw;
    if (this.state === 'run') this.rig.speed = Math.max(0.6, Math.hypot(this.vel.x, this.vel.z) / PLAYER.runSpeed);
    this.breath += dt;
    this.rig.update(dt);
    this.springs.wind.set(Math.sin(this.breath * 0.7) * 2.2, 0.6, -2.4);
    this.springs.update(dt);
    this.flash = Math.max(0, this.flash - dt * 7);
    this.material.cel.uFlash.value = this.flash * 0.5;
    const charge = this.empowered > 0 ? 1 : 0;
    this.material.cel.uRimStrength.value += (0.95 + charge * 1.6 - this.material.cel.uRimStrength.value) * Math.min(1, dt * 10);
  }
}
