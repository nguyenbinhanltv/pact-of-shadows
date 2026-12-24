/** Third-person camera with soft target framing, trauma shake and field-of-view kicks. */
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { CameraMode } from '../types';

export interface CameraSubject {
  position: Vector3;
  yaw: number;
  target: Vector3 | null;
  /** Height of the focused target, used to frame tall bosses. */
  targetHeight: number;
}

const BASE_FOV = 52;

export class CameraRig {
  readonly camera = new PerspectiveCamera(BASE_FOV, 1, 0.1, 320);
  mode: CameraMode = 'follow';
  yaw = Math.PI;
  pitch = 0.20;
  /** Hard lock keeps the target centred; soft framing only nudges. */
  locked = false;
  private readonly focus = new Vector3();
  private readonly look = new Vector3();
  private distance = 5.4;
  private trauma = 0;
  private kick = 0;
  private zoomPull = 0;
  private sideYaw = 0;
  private sideLeft = 0;
  private idleLook = 10;
  private time = 0;
  private ready = false;
  private cinematic = { yaw: 0.6, pitch: 0.12, distance: 4.2, height: 1.2, drift: 0.05, shift: 0 };

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Positive widens the view (dash), negative punches in (parry). */
  punch(fov: number): void {
    this.kick = fov;
  }

  /** Pull the camera closer for a moment: 0..1. */
  pullIn(amount: number): void {
    this.zoomPull = Math.max(this.zoomPull, amount);
  }

  /** Swing round to view the line `yaw` from the side, for as long as `seconds`. */
  sideOn(yaw: number, seconds: number): void {
    const side = angleDelta(yaw, this.yaw) >= 0 ? 1 : -1;
    this.sideYaw = yaw + side * 1.05;
    this.sideLeft = seconds;
  }

  setCinematic(opts: Partial<CameraRig['cinematic']>): void {
    Object.assign(this.cinematic, opts);
    this.ready = false;
  }

  snap(yaw: number): void {
    this.yaw = yaw;
    this.pitch = 0.20;
    this.ready = false;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, s: CameraSubject, look: { x: number; y: number }, maxRadius: number): void {
    this.time += dt;
    this.idleLook = look.x || look.y ? 0 : this.idleLook + dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.kick *= Math.exp(-dt * 7);
    this.zoomPull *= Math.exp(-dt * 2.6);
    const lag = this.ready ? 1 - Math.exp(-dt * 11) : 1;

    if (this.mode === 'follow' || this.mode === 'lock') {
      this.yaw -= look.x;
      this.pitch = MathUtils.clamp(this.pitch + look.y, -0.12, 1.05);
      const hard = this.locked || this.mode === 'lock';
      let distance = 5.3;
      F.copy(s.position);
      F.y += 1.32;
      if (s.target) {
        const dx = s.target.x - s.position.x;
        const dz = s.target.z - s.position.z;
        const range = Math.hypot(dx, dz);
        const want = Math.atan2(dx, dz);
        const off = angleDelta(this.yaw, want);
        const slack = hard ? 0.02 : 0.42;
        if (this.sideLeft > 0) {
          this.sideLeft -= dt;
          this.yaw += angleDelta(this.yaw, this.sideYaw) * (1 - Math.exp(-dt * 7));
          this.pitch += (0.1 - this.pitch) * (1 - Math.exp(-dt * 5));
        } else if (this.idleLook > (hard ? 0.35 : 1.1) && range > 1.2 && Math.abs(off) > slack) {
          const rate = hard ? 6.5 : 2.1;
          this.yaw += (off - Math.sign(off) * slack) * (1 - Math.exp(-dt * rate));
        }
        // Slide the focus towards the target and step back so both stay in frame.
        const bias = this.sideLeft > 0 ? range * 0.5 : MathUtils.clamp(range * 0.16, 0, 1.5);
        F.x += (dx / Math.max(range, 0.01)) * bias;
        F.z += (dz / Math.max(range, 0.01)) * bias;
        const tall = Math.max(0, s.targetHeight - 2);
        F.y += tall * 0.28;
        distance += MathUtils.clamp(range - 4, 0, 6) * 0.16 + tall * 0.95;
      }
      distance *= 1 - this.zoomPull * 0.38;
      this.distance += (distance - this.distance) * (this.ready ? 1 - Math.exp(-dt * 5) : 1);
      this.focus.lerp(F, lag);
      const cp = Math.cos(this.pitch);
      C.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp).multiplyScalar(this.distance).add(this.focus);
      // Shoulder offset keeps the hunter left of centre and the target readable.
      C.x += -Math.cos(this.yaw) * 0.62;
      C.z += Math.sin(this.yaw) * 0.62;
      const r = Math.hypot(C.x, C.z);
      if (r > maxRadius) {
        // Slide up the rim instead of leaving the platform.
        const k = maxRadius / r;
        C.x *= k;
        C.z *= k;
        C.y += (r - maxRadius) * 0.45;
      }
      C.y = Math.max(C.y, 0.4);
      this.look.copy(this.focus);
      this.look.x += -Math.cos(this.yaw) * 0.3;
      this.look.z += Math.sin(this.yaw) * 0.3;
    } else {
      const c = this.cinematic;
      F.copy(s.position);
      if (s.target && this.mode === 'cinematic') F.lerp(s.target, 0.5);
      if (this.mode === 'overhead') {
        C.set(F.x, 17, F.z + 9);
        F.y = 0;
      } else {
        const yaw = this.mode === 'front' ? s.yaw + 0.42 : s.yaw + c.yaw + Math.sin(this.time * 0.2) * c.drift;
        const dist = this.mode === 'front' ? 3.1 : c.distance;
        const shift = this.mode === 'front' ? -0.62 : c.shift;
        const pitch = this.mode === 'front' ? 0.06 : c.pitch;
        F.y += this.mode === 'front' ? 1.2 : c.height;
        C.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(F);
        // Slide camera and aim together to place the subject right of centre, clear of menu text.
        const sx = Math.cos(yaw) * shift;
        const sz = -Math.sin(yaw) * shift;
        C.x += sx;
        C.z += sz;
        F.x += sx;
        F.z += sz;
      }
      this.focus.copy(F);
      this.look.lerp(F, lag);
    }

    this.camera.position.lerp(C, this.ready ? 1 - Math.exp(-dt * 18) : 1);
    this.camera.lookAt(this.look);
    if (this.trauma > 0.001) {
      const a = this.trauma * this.trauma;
      const n = (k: number): number => Math.sin(this.time * 47 * k + k * 11) * 0.6 + Math.sin(this.time * 83 * k + k * 5) * 0.4;
      this.camera.rotateZ(a * 0.045 * n(1));
      this.camera.rotateX(a * 0.035 * n(1.31));
      this.camera.rotateY(a * 0.035 * n(0.83));
    }
    const fov = BASE_FOV + this.kick;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.ready = true;
  }
}

export function angleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const F = new Vector3();
const C = new Vector3();
