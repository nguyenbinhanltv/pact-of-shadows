/**
 * Pooled combat trails. Two kinds share the pool:
 *   crescents  one-shot arcs placed on a swing plane, drawn entirely in a shader
 *   ribbons    strips sampled from a weapon's base and tip while it moves
 * Nothing is allocated after construction.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  MathUtils,
  Mesh,
  type Object3D,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { DisposalScope } from '../engine/DisposalRegistry';

const CRESCENTS = 14;
const RIBBONS = 7;
const SAMPLES = 56;
/** Extra samples per frame, swung around the grip so fast cuts stay round. */
const SUBSTEPS = 5;

const CRESCENT_VERT = /* glsl */ `
uniform float uSpan;
varying vec2 vUv;
void main() {
  vUv = uv;
  float a = ( uv.x - 0.5 ) * uSpan;
  float r = mix( 0.34, 1.0, uv.y );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( sin( a ) * r, 0.0, cos( a ) * r, 1.0 );
}`;

const CRESCENT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uT;
uniform float uDir;
uniform float uSeed;
varying vec2 vUv;
float h( float n ) { return fract( sin( n * 91.17 + uSeed ) * 4373.13 ); }
void main() {
  float along = uDir > 0.0 ? vUv.x : 1.0 - vUv.x;
  float head = smoothstep( 0.0, 0.42, uT ) * 1.12;
  float tail = smoothstep( 0.12, 1.0, uT ) * 1.15 - 0.12;
  float body = smoothstep( tail, tail + 0.42, along ) * smoothstep( head, head - 0.05, along );
  float thick = 0.62 * pow( sin( 3.14159 * clamp( along, 0.0, 1.0 ) ), 0.6 ) * ( 1.0 - 0.5 * uT );
  float v = vUv.y;
  float blade = smoothstep( 1.0 - thick, 1.0, v ) * smoothstep( 1.0, 0.985, v );
  float line = floor( v * 26.0 );
  float streak = mix( 0.45, 1.0, h( line ) ) * smoothstep( tail + h( line + 7.0 ) * 0.35, tail + h( line + 7.0 ) * 0.35 + 0.2, along );
  float core = pow( v, 14.0 ) * smoothstep( 1.0, 0.985, v );
  float a = body * ( blade * blade * streak * 0.9 + core * 1.5 );
  vec3 col = uColor * 2.4 * a + vec3( 1.0 ) * core * body * 2.2;
  gl_FragColor = vec4( col, 1.0 );
}`;

const RIBBON_VERT = /* glsl */ `
attribute float aBirth;
attribute float aSide;
uniform float uTime;
varying float vAge;
varying float vSide;
void main() {
  vAge = ( uTime - aBirth ) / 0.17;
  vSide = aSide;
  gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 );
}`;

const RIBBON_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAge;
varying float vSide;
void main() {
  float a = clamp( 1.0 - vAge, 0.0, 1.0 );
  float edge = pow( vSide, 5.0 );
  gl_FragColor = vec4( uColor * a * a * ( vSide * vSide * 0.8 + edge * 2.2 ), 1.0 );
}`;

interface Crescent {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  t: number;
  life: number;
}

export class Ribbon {
  readonly geometry = new BufferGeometry();
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  base: Object3D | null = null;
  tip: Object3D | null = null;
  emitting = false;
  quietFor = 1;
  private readonly pos = new Float32Array(SAMPLES * 6);
  private readonly birth = new Float32Array(SAMPLES * 2).fill(-10);

  constructor() {
    const side = new Float32Array(SAMPLES * 2);
    const index: number[] = [];
    for (let i = 0; i < SAMPLES; i++) {
      side[i * 2 + 1] = 1;
      if (i < SAMPLES - 1) {
        const a = i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    this.geometry.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('aBirth', new BufferAttribute(this.birth, 1).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('aSide', new BufferAttribute(side, 1));
    this.geometry.setIndex(index);
    const material = new ShaderMaterial({
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      uniforms: { uColor: { value: new Color() }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  start(): void {
    if (this.emitting || !this.base || !this.tip) return;
    this.emitting = true;
    this.base.getWorldPosition(A);
    this.tip.getWorldPosition(B);
    for (let i = 0; i < SAMPLES; i++) {
      A.toArray(this.pos, i * 6);
      B.toArray(this.pos, i * 6 + 3);
    }
    this.birth.fill(-10);
  }

  stop(): void {
    this.emitting = false;
  }

  update(time: number, dt: number): void {
    if (this.emitting && this.base && this.tip) {
      this.quietFor = 0;
      if (dt <= 0) return;
      this.base.getWorldPosition(A);
      this.tip.getWorldPosition(B).sub(A);
      A0.fromArray(this.pos, 0);
      B0.fromArray(this.pos, 3).sub(A0);
      const length = B.length();
      this.pos.copyWithin(SUBSTEPS * 6, 0, (SAMPLES - SUBSTEPS) * 6);
      this.birth.copyWithin(SUBSTEPS * 2, 0, (SAMPLES - SUBSTEPS) * 2);
      for (let i = 0; i < SUBSTEPS; i++) {
        const k = 1 - i / SUBSTEPS;
        P.lerpVectors(A0, A, k).toArray(this.pos, i * 6);
        D.lerpVectors(B0, B, k).setLength(length).add(P).toArray(this.pos, i * 6 + 3);
        this.birth[i * 2] = this.birth[i * 2 + 1] = time - dt * (1 - k);
      }
      this.geometry.attributes.position!.needsUpdate = true;
      this.geometry.attributes.aBirth!.needsUpdate = true;
    } else {
      this.quietFor += dt;
    }
    this.mesh.visible = this.quietFor < 0.25;
    this.mesh.material.uniforms.uTime!.value = time;
  }
}

const A = new Vector3();
const B = new Vector3();
const A0 = new Vector3();
const B0 = new Vector3();
const P = new Vector3();
const D = new Vector3();

export class SlashRibbonPool {
  readonly group = new Group();
  private readonly crescents: Crescent[] = [];
  private readonly ribbons: Ribbon[] = [];
  private next = 0;
  private time = 0;

  constructor(scope: DisposalScope) {
    this.group.name = 'slash-ribbons';
    const plane = new PlaneGeometry(1, 1, 48, 6);
    for (let i = 0; i < CRESCENTS; i++) {
      const mesh = new Mesh(
        plane,
        new ShaderMaterial({
          vertexShader: CRESCENT_VERT,
          fragmentShader: CRESCENT_FRAG,
          uniforms: { uColor: { value: new Color() }, uT: { value: 0 }, uDir: { value: 1 }, uSpan: { value: 3 }, uSeed: { value: i * 3.7 } },
          transparent: true,
          depthWrite: false,
          side: DoubleSide,
          blending: AdditiveBlending,
        }),
      );
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.rotation.order = 'YXZ';
      this.group.add(mesh);
      this.crescents.push({ mesh, t: 1, life: 1 });
    }
    for (let i = 0; i < RIBBONS; i++) {
      const r = new Ribbon();
      this.ribbons.push(r);
      this.group.add(r.mesh);
    }
    scope.trackObject(this.group);
  }

  /** Spawn a crescent. Angles in degrees; dir +1 sweeps from the attacker's right to left. */
  slash(at: Vector3, yaw: number, opt: { roll: number; pitch?: number; dir: 1 | -1; size: number; span: number; color: string; life?: number }): void {
    const c = this.crescents[this.next]!;
    this.next = (this.next + 1) % CRESCENTS;
    c.mesh.position.copy(at);
    c.mesh.rotation.set(MathUtils.degToRad(opt.pitch ?? 0), yaw, MathUtils.degToRad(opt.roll));
    c.mesh.scale.setScalar(opt.size);
    const u = c.mesh.material.uniforms;
    (u.uColor!.value as Color).set(opt.color);
    u.uDir!.value = opt.dir;
    u.uSpan!.value = MathUtils.degToRad(opt.span);
    c.t = 0;
    c.life = opt.life ?? 0.26;
    c.mesh.visible = true;
  }

  /** Borrow a ribbon for a weapon. Returns null when the pool is exhausted. */
  acquire(base: Object3D, tip: Object3D, color: string): Ribbon | null {
    const r = this.ribbons.find((x) => !x.base);
    if (!r) return null;
    r.base = base;
    r.tip = tip;
    (r.mesh.material.uniforms.uColor!.value as Color).set(color);
    return r;
  }

  release(r: Ribbon | null): void {
    if (!r) return;
    r.stop();
    r.base = null;
    r.tip = null;
  }

  update(dt: number): void {
    this.time += dt;
    for (const c of this.crescents) {
      if (!c.mesh.visible) continue;
      c.t += dt / c.life;
      if (c.t >= 1) c.mesh.visible = false;
      c.mesh.material.uniforms.uT!.value = c.t;
    }
    for (const r of this.ribbons) r.update(this.time, dt);
  }
}
