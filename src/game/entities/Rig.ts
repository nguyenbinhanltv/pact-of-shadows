/**
 * Procedural animation rig.
 *
 * Poses are written in model space, independent of how Blender oriented each
 * bone: `r` rotates a bone (degrees, X/Y/Z) relative to its parent, and `d` aims
 * a limb segment along a direction in chest space (arms) or hip space (legs).
 * Poses are compiled once per rig into local quaternions, so playback is only
 * slerps. Feet are planted at compile time by lowering the hips.
 */
import { type Bone, Euler, MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import type { Vec3 } from '../types';

export interface Pose {
  /** Hip offset in metres for a 1.75 m character; scaled to the rig. */
  at?: Vec3;
  r?: Partial<Record<string, Vec3>>;
  d?: Partial<Record<string, Vec3>>;
  /** Leave the hips where `at` puts them instead of planting the feet. */
  air?: boolean;
}

export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'snap';

export interface PoseKey {
  t: number;
  pose: Pose;
  ease?: Ease;
}

export interface ClipDef {
  duration: number;
  loop?: boolean;
  keys: readonly PoseKey[];
}

interface Compiled {
  offset: Vector3;
  local: Quaternion[];
}

export interface Clip {
  duration: number;
  loop: boolean;
  keys: { t: number; pose: Compiled; ease: Ease }[];
}

const EASE: Record<Ease, (t: number) => number> = {
  linear: (t) => t,
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => t * t * (3 - 2 * t),
  snap: (t) => 1 - (1 - t) ** 5,
};

const ARMS = /^(arm|fore|hand)[LR]$/;
const LEGS = /^(thigh|shin|foot)[LR]$/;
const Z = new Vector3(0, 0, 1);

export class Rig {
  readonly bones: Bone[] = [];
  readonly names: string[] = [];
  private readonly index = new Map<string, number>();
  private readonly parent: number[] = [];
  private readonly restLocal: Quaternion[] = [];
  /** Rest orientation of each bone's parent in model space, and its inverse. */
  private readonly restParent: Quaternion[] = [];
  private readonly restParentInv: Quaternion[] = [];
  private readonly restHead: Vector3[] = [];
  private readonly aimDir: (Vector3 | null)[] = [];
  private readonly hips: number;
  private readonly hipsRest = new Vector3();
  private readonly grounders: { bone: number; toe: Vector3; restY: number }[] = [];
  readonly scale: number;

  private readonly current: Quaternion[] = [];
  private readonly currentOffset = new Vector3();
  private readonly from: Quaternion[] = [];
  private readonly fromOffset = new Vector3();
  private clip: Clip | null = null;
  clipName = '';
  time = 0;
  speed = 1;
  private fade = 0;
  private fadeLength = 1;

  /** Extra chest and hip rotation (radians) layered on top: flinch, breathing, lean. */
  readonly flex = new Vector3();

  constructor(
    readonly root: Object3D,
    readonly height = 1.75,
  ) {
    root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert();
    const quats: Quaternion[] = [];
    root.traverse((o) => {
      if (!(o as Bone).isBone) return;
      const bone = o as Bone;
      const name = bone.name.split('__')[1] ?? bone.name;
      const i = this.bones.length;
      this.index.set(name, i);
      this.bones.push(bone);
      this.names.push(name);
      const m = inv.clone().multiply(bone.matrixWorld);
      const p = new Vector3();
      const q = new Quaternion();
      m.decompose(p, q, new Vector3());
      quats.push(q);
      this.restHead.push(p);
      this.restLocal.push(bone.quaternion.clone());
      const pi = this.bones.indexOf(bone.parent as Bone);
      this.parent.push(pi);
      const rp = pi >= 0 ? quats[pi]!.clone() : new Quaternion();
      this.restParent.push(rp);
      this.restParentInv.push(rp.clone().invert());
      this.current.push(bone.quaternion.clone());
      this.from.push(bone.quaternion.clone());
    });
    this.scale = height / 1.75;
    this.hips = this.must('hips');
    this.hipsRest.copy(this.bones[this.hips]!.position);

    for (let i = 0; i < this.bones.length; i++) {
      const name = this.names[i]!;
      if (name === 'handR' && this.index.has('weapon')) this.aimDir.push(Z.clone());
      else if (ARMS.test(name) || LEGS.test(name)) {
        const child = this.names.findIndex((_, c) => this.parent[c] === i);
        const dir = child >= 0 && !this.names[child]!.startsWith('s') ? this.restHead[child]!.clone().sub(this.restHead[i]!) : new Vector3(0, -1, 0);
        this.aimDir.push(dir.normalize());
      } else this.aimDir.push(null);
    }
    for (const name of ['footL', 'footR', ...(this.index.has('jaw') ? ['handL', 'handR'] : [])]) {
      const i = this.index.get(name);
      if (i !== undefined) this.grounders.push({ bone: i, toe: new Vector3(0, -this.restHead[i]!.y * 0.75, 0.12 * this.scale), restY: this.restHead[i]!.y });
    }
  }

  private must(name: string): number {
    const i = this.index.get(name);
    if (i === undefined) throw new Error(`Rig "${this.root.name}" has no bone "${name}"`);
    return i;
  }

  bone(name: string): Bone {
    return this.bones[this.must(name)]!;
  }

  has(name: string): boolean {
    return this.index.has(name);
  }

  compile(pose: Pose): Compiled {
    const n = this.bones.length;
    const model: Quaternion[] = [];
    const pos: Vector3[] = [];
    const local: Quaternion[] = [];
    const euler = new Euler();
    const chest = this.index.get('chest') ?? this.hips;
    for (let i = 0; i < n; i++) {
      const name = this.names[i]!;
      const pi = this.parent[i]!;
      const mp = pi >= 0 ? model[pi]! : new Quaternion();
      const m = mp.clone();
      const aim = pose.d?.[name];
      const rot = pose.r?.[name];
      const isFoot = name === 'footL' || name === 'footR';
      if (aim && this.aimDir[i]) {
        const frame = ARMS.test(name) ? model[chest]! : model[this.hips]!;
        const target = new Vector3(...aim).normalize().applyQuaternion(frame);
        const now = this.aimDir[i]!.clone().applyQuaternion(mp);
        m.premultiply(new Quaternion().setFromUnitVectors(now, target));
      } else if (isFoot && pose.d?.thighL && !this.index.has('jaw')) {
        // Keep soles level: feet inherit only the yaw of the hips.
        const f = Z.clone().applyQuaternion(model[this.hips]!);
        m.setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(f.x, f.z));
      }
      if (rot) {
        euler.set(rot[0] * MathUtils.DEG2RAD, rot[1] * MathUtils.DEG2RAD, rot[2] * MathUtils.DEG2RAD, 'YXZ');
        m.multiply(new Quaternion().setFromEuler(euler));
      }
      model.push(m);
      const head = this.restHead[i]!;
      pos.push(pi >= 0 ? head.clone().sub(this.restHead[pi]!).applyQuaternion(mp).add(pos[pi]!) : head.clone());
      // local = Rp^-1 * (Mp^-1 * M) * Rp * restLocal
      const delta = mp.clone().invert().multiply(m);
      local.push(this.restParentInv[i]!.clone().multiply(delta).multiply(this.restParent[i]!).multiply(this.restLocal[i]!));
    }
    const offset = new Vector3(...(pose.at ?? [0, 0, 0])).multiplyScalar(this.scale);
    if (!pose.air && this.grounders.length) {
      let low = Infinity;
      for (const g of this.grounders) {
        const ankle = pos[g.bone]!.y - g.restY;
        const toe = g.toe.clone().applyQuaternion(model[g.bone]!).add(pos[g.bone]!).y - g.restY * 0.25;
        low = Math.min(low, ankle, toe);
      }
      offset.y -= low;
    }
    return { offset, local };
  }

  build(def: ClipDef): Clip {
    return {
      duration: def.duration,
      loop: def.loop ?? false,
      keys: def.keys.map((k) => ({ t: k.t, pose: this.compile(k.pose), ease: k.ease ?? 'inOut' })),
    };
  }

  play(name: string, clip: Clip, fade = 0.08, speed = 1): void {
    for (let i = 0; i < this.current.length; i++) this.from[i]!.copy(this.current[i]!);
    this.fromOffset.copy(this.currentOffset);
    this.clip = clip;
    this.clipName = name;
    this.time = 0;
    this.speed = speed;
    this.fade = fade;
    this.fadeLength = Math.max(fade, 1e-4);
  }

  get finished(): boolean {
    return !this.clip || (!this.clip.loop && this.time >= this.clip.duration);
  }

  /** Advance and write bone transforms. Call once per rendered frame. */
  update(dt: number): void {
    const clip = this.clip;
    if (!clip) return;
    this.time += dt * this.speed;
    if (clip.loop && clip.duration > 0) this.time %= clip.duration;
    const t = Math.min(this.time, clip.duration);
    const keys = clip.keys;
    let i = 0;
    while (i < keys.length - 2 && t >= keys[i + 1]!.t) i++;
    const a = keys[i]!;
    const b = keys[Math.min(i + 1, keys.length - 1)]!;
    const span = b.t - a.t;
    const k = span > 0 ? EASE[b.ease](MathUtils.clamp((t - a.t) / span, 0, 1)) : 1;
    this.fade = Math.max(0, this.fade - dt);
    const f = 1 - this.fade / this.fadeLength;
    const blend = f * f * (3 - 2 * f);
    for (let j = 0; j < this.bones.length; j++) {
      const q = this.current[j]!;
      q.slerpQuaternions(a.pose.local[j]!, b.pose.local[j]!, k);
      if (blend < 1) q.slerpQuaternions(this.from[j]!, q, blend);
      this.bones[j]!.quaternion.copy(q);
    }
    this.currentOffset.lerpVectors(a.pose.offset, b.pose.offset, k);
    if (blend < 1) this.currentOffset.lerpVectors(this.fromOffset, this.currentOffset, blend);
    const hips = this.bones[this.hips]!;
    // The root bone's rest frame may be rotated, so bring the offset into it.
    hips.position.copy(this.hipsRest).add(TMP.copy(this.currentOffset).applyQuaternion(this.restParentInv[this.hips]!));
    if (this.flex.lengthSq() > 1e-7) this.applyFlex();
  }

  private applyFlex(): void {
    for (const [name, w] of FLEX) {
      const i = this.index.get(name);
      if (i === undefined) continue;
      FQ.setFromEuler(FE.set(this.flex.x * w, this.flex.y * w, this.flex.z * w));
      const bone = this.bones[i]!;
      FQ2.copy(this.restParentInv[i]!).multiply(FQ).multiply(this.restParent[i]!);
      bone.quaternion.premultiply(FQ2);
    }
  }
}

const TMP = new Vector3();
const FQ = new Quaternion();
const FQ2 = new Quaternion();
const FE = new Euler();
const FLEX: readonly (readonly [string, number])[] = [
  ['spine', 0.45],
  ['chest', 0.55],
  ['head', -0.35],
];
