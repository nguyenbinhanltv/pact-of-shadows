/** A summoned echo: a dark, rim-lit shade that arrives, strikes once, and burns away. */
import { MathUtils, Vector3 } from 'three';
import { ECHOES, ELEMENTS, ENEMIES } from '../config/echoes';
import type { AssetLibrary } from '../engine/AssetLibrary';
import type { DisposalScope } from '../engine/DisposalRegistry';
import type { ArchetypeId, HitShape } from '../types';
import { EchoBody } from './EchoBody';

interface AssistPlan {
  /** Attack clip borrowed from the archetype's own move set. */
  attack: string;
  /** Seconds from arrival to impact. */
  hitAt: number;
  /** Arrival point relative to the target, along the hunter-to-target line. */
  offset: number;
  /** Distance covered between arrival and impact. */
  dash: number;
  shape: HitShape;
}

const PLANS: Record<ArchetypeId, AssistPlan> = {
  wraith_blade: { attack: 'cleave', hitAt: 0.34, offset: 2.0, dash: 0.6, shape: { kind: 'arc', radius: 3.4, angle: 200 } },
  void_lancer: { attack: 'lance_charge', hitAt: 0.42, offset: -5.0, dash: 4.2, shape: { kind: 'line', length: 7.5, width: 2.2 } },
  cinder_hound: { attack: 'pounce', hitAt: 0.38, offset: -4.2, dash: 3.6, shape: { kind: 'circle', radius: 3.6, offset: 0.6 } },
  tide_warden: { attack: 'maul_slam', hitAt: 0.5, offset: -2.8, dash: 0.6, shape: { kind: 'circle', radius: 4.4, offset: 2.0 } },
  ruin_sovereign: { attack: 'regal_cleave', hitAt: 0.55, offset: -3.8, dash: 0.8, shape: { kind: 'arc', radius: 6.5, angle: 210 } },
};

const FADE_OUT = 0.5;

export class EchoPhantom {
  readonly body: EchoBody;
  readonly plan: AssistPlan;
  readonly color: string;
  readonly pos = new Vector3();
  yaw = 0;
  stars = 1;
  overload = false;
  active = false;
  /** Seconds until this phantom arrives (staggered for overloads). */
  delay = 0;
  private time = 0;
  private line = 0;
  private target: { readonly x: number; readonly z: number } = { x: 0, z: 0 };
  private hit = false;
  private arrived = false;
  private readonly speed: number;

  constructor(
    readonly id: ArchetypeId,
    assets: AssetLibrary,
    scope: DisposalScope,
  ) {
    this.plan = PLANS[id];
    this.color = ELEMENTS[ECHOES[id].element].color;
    this.body = new EchoBody(id, assets, scope, { rimColor: this.color, rimStrength: 3.4, glowTint: this.color, glow: 3.6, fill: 0.5 }, false);
    // Near-black body: the echo reads as a shadow with a burning edge.
    this.body.material.color.set('#241c38');
    this.body.material.cel.uDissolveColor.value.set(this.color);
    this.body.root.visible = false;
    this.speed = ENEMIES[id].attacks.find((a) => a.id === this.plan.attack)!.telegraph / this.plan.hitAt;
  }

  /** `target` is live: the echo keeps its place relative to it until impact, so moving enemies are still hit. */
  summon(from: Vector3, target: { readonly x: number; readonly z: number }, stars: number, delay: number, spread: number, overload: boolean): void {
    this.target = target;
    this.line = Math.atan2(target.x - from.x, target.z - from.z) + spread;
    this.yaw = this.plan.offset > 0 ? this.line + Math.PI : this.line;
    this.follow(0);
    this.stars = stars;
    this.delay = delay;
    this.overload = overload;
    this.active = true;
    this.arrived = false;
    this.hit = false;
    this.time = 0;
  }

  /** Stand on the attack line, `dashed` (0..1) of the way through the dash. */
  private follow(dashed: number): void {
    const { offset, dash } = this.plan;
    const along = offset - Math.sign(offset) * dash * dashed;
    this.pos.set(this.target.x + Math.sin(this.line) * along, 0, this.target.z + Math.cos(this.line) * along);
  }

  /** Fixed-step logic. */
  step(dt: number, events: { onArrive(p: EchoPhantom): void; onHit(p: EchoPhantom): void }): void {
    if (!this.active) return;
    if (this.delay > 0) {
      this.delay -= dt;
      return;
    }
    if (!this.arrived) {
      this.arrived = true;
      this.follow(0);
      this.body.root.visible = true;
      this.body.dissolve = 0.6;
      this.body.root.position.copy(this.pos);
      this.body.root.rotation.y = this.yaw;
      this.body.springs.reset();
      this.body.play(this.plan.attack, 0, this.speed);
      events.onArrive(this);
    }
    this.time += dt;
    const { hitAt } = this.plan;
    // Hold through the wind-up, then cover the distance in the last part.
    if (!this.hit) this.follow(MathUtils.clamp((this.time / hitAt - 0.45) / 0.55, 0, 1));
    if (!this.hit && this.time >= hitAt) {
      this.hit = true;
      this.body.rig.speed = 1;
      events.onHit(this);
    }
    if (this.time >= hitAt + 0.28 + FADE_OUT) {
      this.active = false;
      this.body.root.visible = false;
    }
  }

  render(dt: number): void {
    if (!this.active || !this.arrived) return;
    this.body.root.position.copy(this.pos);
    const out = (this.time - this.plan.hitAt - 0.28) / FADE_OUT;
    this.body.dissolve = out > 0 ? MathUtils.clamp(out, 0, 1) : MathUtils.clamp(0.6 - this.time * 5, 0, 1);
    this.body.update(dt);
  }
}
