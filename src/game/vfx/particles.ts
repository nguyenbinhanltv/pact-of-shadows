/** GPU-evaluated particle ring buffer. Emitting writes a few floats; motion runs in the vertex shader. */
import { AdditiveBlending, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, type Vector3 } from 'three';
import type { DisposalScope } from '../engine/DisposalRegistry';

const MAX = 1024;

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iVel;
attribute vec3 iColor;
attribute vec4 iData; // birth, life, size, stretch
attribute vec2 iForce; // drag, gravity
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor2;
void main() {
  float t = uTime - iData.x;
  float age = t / iData.y;
  vUv = uv;
  if ( age < 0.0 || age >= 1.0 ) { gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); return; }
  float d = max( iForce.x, 0.001 );
  float e = exp( -d * t );
  vec3 p = iPos + iVel * ( 1.0 - e ) / d;
  p.y -= 0.5 * iForce.y * t * t;
  vec3 v = iVel * e;
  v.y -= iForce.y * t;
  if ( iForce.y > 0.0 && p.y < 0.03 ) p.y = 0.03;
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  vec2 dir = ( viewMatrix * vec4( v, 0.0 ) ).xy;
  float sp = length( dir );
  dir = sp > 0.001 ? dir / sp : vec2( 0.0, 1.0 );
  float fade = 1.0 - age;
  float size = iData.z * ( 0.35 + 0.65 * fade );
  vec2 q = position.xy;
  mv.xy += dir * q.y * ( size + sp * iData.w * 0.045 ) + vec2( -dir.y, dir.x ) * q.x * size;
  vColor2 = iColor * fade * fade;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor2;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float d = 1.0 - dot( p, p );
  if ( d <= 0.0 ) discard;
  gl_FragColor = vec4( vColor2 * d * d + vec3( pow( d, 6.0 ) ) * vColor2 * 1.5, 1.0 );
}`;

export interface Burst {
  at: Vector3;
  count: number;
  color: string;
  speed: number;
  life: number;
  size: number;
  stretch?: number;
  drag?: number;
  gravity?: number;
  /** Spawn radius. */
  spread?: number;
  /** Mean direction; omitted = all around. */
  dir?: Vector3;
  /** 0 = straight along dir, 1 = fully random. */
  cone?: number;
  up?: number;
  /** HDR multiplier for bloom. */
  power?: number;
}

export class ParticlePool {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly data: Record<'iPos' | 'iVel' | 'iColor' | 'iData' | 'iForce', InstancedBufferAttribute>;
  private cursor = 0;
  private time = 0;
  private readonly color = new Color();

  constructor(scope: DisposalScope) {
    const quad = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    g.instanceCount = MAX;
    const make = (n: number): InstancedBufferAttribute => new InstancedBufferAttribute(new Float32Array(MAX * n), n).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.data = { iPos: make(3), iVel: make(3), iColor: make(3), iData: make(4), iForce: make(2) };
    for (const [k, a] of Object.entries(this.data)) g.setAttribute(k, a);
    for (let i = 0; i < MAX; i++) this.data.iData.setXYZW(i, -100, 1, 0, 0);
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.name = 'particles';
    scope.trackObject(this.mesh);
  }

  emit(b: Burst): void {
    this.color.set(b.color).multiplyScalar(b.power ?? 2.5);
    const cone = b.cone ?? 1;
    for (let n = 0; n < b.count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX;
      const z = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      let x = r * Math.cos(a);
      let y = z;
      let w = r * Math.sin(a);
      const s = b.spread ?? 0;
      this.data.iPos.setXYZ(i, b.at.x + x * s, b.at.y + y * s * 0.6, b.at.z + w * s);
      if (b.dir) {
        x = b.dir.x + (x - b.dir.x) * cone;
        y = b.dir.y + (y - b.dir.y) * cone;
        w = b.dir.z + (w - b.dir.z) * cone;
      }
      const sp = b.speed * (0.35 + Math.random() * 0.8);
      this.data.iVel.setXYZ(i, x * sp, y * sp + (b.up ?? 0), w * sp);
      this.data.iColor.setXYZ(i, this.color.r, this.color.g, this.color.b);
      this.data.iData.setXYZW(i, this.time, b.life * (0.6 + Math.random() * 0.6), b.size * (0.6 + Math.random() * 0.7), b.stretch ?? 1);
      this.data.iForce.setXY(i, b.drag ?? 3, b.gravity ?? 0);
    }
    for (const attr of Object.values(this.data)) attr.needsUpdate = true;
  }

  update(dt: number): void {
    this.time += dt;
    this.mesh.material.uniforms.uTime!.value = this.time;
  }
}
