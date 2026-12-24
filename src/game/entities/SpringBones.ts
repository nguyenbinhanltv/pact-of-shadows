/** Verlet follow-through for coats, scarves, capes and tails. */
import { type Bone, Matrix4, Quaternion, Vector3 } from 'three';
import type { Rig } from './Rig';

export interface ChainOptions {
  stiffness?: number;
  drag?: number;
  gravity?: number;
  /** Multiplies the global wind vector. */
  wind?: number;
}

interface Joint {
  bone: Bone;
  rest: Quaternion;
  length: number;
  tail: Vector3;
  prev: Vector3;
  opt: Required<ChainOptions>;
  phase: number;
}

interface Capsule {
  a: Bone;
  b: Bone;
  radius: number;
}

const AXIS = new Vector3(0, 1, 0); // Blender bones point down their local +Y
const STEP = 1 / 60;

export class SpringBones {
  private readonly joints: Joint[] = [];
  private readonly capsules: Capsule[] = [];
  private accumulator = 0;
  private ready = false;
  private time = 0;
  readonly wind = new Vector3();

  constructor(private readonly rig: Rig) {}

  /** Add bones `name1..nameN`. Missing bones end the chain. */
  chain(name: string, opt: ChainOptions = {}): this {
    let last = 0.15;
    for (let i = 1; this.rig.has(`${name}${i}`); i++) {
      const bone = this.rig.bone(`${name}${i}`);
      const next = this.rig.has(`${name}${i + 1}`) ? this.rig.bone(`${name}${i + 1}`) : null;
      const length = next ? next.position.length() : last;
      last = length;
      this.joints.push({
        bone,
        rest: bone.quaternion.clone(),
        length,
        tail: new Vector3(),
        prev: new Vector3(),
        opt: { stiffness: 1.1, drag: 0.18, gravity: 2.4, wind: 1, ...opt },
        phase: this.joints.length * 0.7,
      });
    }
    return this;
  }

  collide(from: string, to: string, radius: number): this {
    if (this.rig.has(from) && this.rig.has(to)) this.capsules.push({ a: this.rig.bone(from), b: this.rig.bone(to), radius });
    return this;
  }

  /** Forget motion history after a teleport. */
  reset(): void {
    this.ready = false;
  }

  update(dt: number): void {
    if (!this.joints.length) return;
    this.rig.root.updateMatrixWorld(true);
    if (!this.ready) {
      for (const j of this.joints) {
        j.bone.quaternion.copy(j.rest);
        j.bone.updateMatrixWorld(true);
        j.tail.copy(AXIS).multiplyScalar(j.length).applyMatrix4(j.bone.matrixWorld);
        j.prev.copy(j.tail);
      }
      this.ready = true;
    }
    this.accumulator = Math.min(this.accumulator + dt, STEP * 4);
    const steps = Math.floor(this.accumulator / STEP);
    this.accumulator -= steps * STEP;
    this.time += dt;
    // With no whole step due, still re-aim bones so tails stay put in world space.
    for (const j of this.joints) {
      const parent = j.bone.parent!;
      parent.matrixWorld.decompose(P, PQ, S);
      HEAD.copy(j.bone.position).applyMatrix4(parent.matrixWorld);
      REST_DIR.copy(AXIS).applyQuaternion(j.rest).applyQuaternion(PQ);
      for (let s = 0; s < steps; s++) {
        NEXT.copy(j.tail).sub(j.prev).multiplyScalar(1 - j.opt.drag).add(j.tail);
        NEXT.addScaledVector(REST_DIR, j.opt.stiffness * STEP * j.length * 6);
        NEXT.y -= j.opt.gravity * STEP * STEP * 2;
        const gust = 0.6 + 0.4 * Math.sin(this.time * 2.3 + j.phase);
        NEXT.addScaledVector(this.wind, STEP * STEP * j.opt.wind * gust);
        NEXT.sub(HEAD).setLength(j.length).add(HEAD);
        for (const c of this.capsules) this.pushOut(NEXT, c, j.length);
        if (NEXT.y < 0.03) NEXT.y = 0.03;
        j.prev.copy(j.tail);
        j.tail.copy(NEXT);
      }
      INV.copy(parent.matrixWorld).multiply(LOCAL.compose(j.bone.position, j.rest, ONE)).invert();
      DIR.copy(j.tail).applyMatrix4(INV).normalize();
      j.bone.quaternion.copy(j.rest).multiply(Q.setFromUnitVectors(AXIS, DIR));
      j.bone.updateMatrix();
      j.bone.matrixWorld.multiplyMatrices(parent.matrixWorld, j.bone.matrix);
    }
  }

  private pushOut(p: Vector3, c: Capsule, length: number): void {
    CA.setFromMatrixPosition(c.a.matrixWorld);
    CB.setFromMatrixPosition(c.b.matrixWorld);
    AB.copy(CB).sub(CA);
    const t = Math.min(1, Math.max(0, AP.copy(p).sub(CA).dot(AB) / Math.max(AB.lengthSq(), 1e-6)));
    AB.multiplyScalar(t).add(CA);
    AP.copy(p).sub(AB);
    const d = AP.length();
    if (d >= c.radius || d < 1e-5) return;
    p.addScaledVector(AP, (c.radius - d) / d);
    p.sub(HEAD).setLength(length).add(HEAD);
  }
}

const ONE = new Vector3(1, 1, 1);
const P = new Vector3();
const S = new Vector3();
const PQ = new Quaternion();
const Q = new Quaternion();
const HEAD = new Vector3();
const REST_DIR = new Vector3();
const NEXT = new Vector3();
const DIR = new Vector3();
const CA = new Vector3();
const CB = new Vector3();
const AB = new Vector3();
const AP = new Vector3();
const INV = new Matrix4();
const LOCAL = new Matrix4();
