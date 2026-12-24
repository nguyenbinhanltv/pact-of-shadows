/**
 * Shadow cores and everything tied to extraction:
 *   cores        faceted hearts that surface in broken enemies, drop, and get pulled in
 *   tethers      wavering energy strands between a core and the hunter's palm
 *   afterimages  frozen, fading copies of the hunter left by a Shadow Step
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  type Camera,
  Color,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  type Object3D,
  OctahedronGeometry,
  PlaneGeometry,
  ShaderMaterial,
  SkinnedMesh,
  Vector3,
} from 'three';
import type { DisposalScope } from '../engine/DisposalRegistry';
import { GhostMaterial } from './celRimMaterial';

const CORES = 8;
const TETHERS = 4;
const TETHER_SEGMENTS = 28;
const GHOSTS = 6;

const CORE_VERT = /* glsl */ `
uniform float uTime;
varying vec3 vN;
varying vec3 vV;
varying vec3 vL;
void main() {
  vL = position;
  float pulse = 1.0 + 0.06 * sin( uTime * 7.0 );
  vec4 mv = modelViewMatrix * vec4( position * pulse, 1.0 );
  vN = normalize( normalMatrix * normal );
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const CORE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uPower;
varying vec3 vN;
varying vec3 vV;
varying vec3 vL;
void main() {
  float f = 1.0 - abs( dot( normalize( vN ), normalize( vV ) ) );
  float veins = smoothstep( 0.35, 0.0, abs( sin( vL.y * 16.0 + sin( vL.x * 13.0 + uTime * 2.6 ) * 1.6 ) ) );
  vec3 dark = uColor * 0.05;
  vec3 c = dark + uColor * ( pow( f, 1.6 ) * 2.6 + veins * 1.1 ) * uPower + vec3( pow( f, 5.0 ) * 0.9 );
  gl_FragColor = vec4( c, 1.0 );
}`;

const HALO_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy * 2.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const HALO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uPower;
varying vec2 vP;
void main() {
  float r = length( vP );
  if ( r > 1.0 ) discard;
  float a = atan( vP.y, vP.x );
  float rays = 0.5 + 0.5 * sin( a * 6.0 + uTime * 1.7 ) * sin( a * 11.0 - uTime * 2.3 );
  float ring = smoothstep( 0.035, 0.0, abs( r - 0.62 - 0.04 * sin( uTime * 3.0 ) ) ) * step( 0.25, fract( a * 0.9549 + uTime * 0.25 ) );
  float g = exp( -r * r * 9.0 ) * 0.9 + exp( -r * 3.4 ) * rays * 0.35;
  gl_FragColor = vec4( uColor * ( g + ring * 0.8 ) * uPower * smoothstep( 1.0, 0.6, r ), 1.0 );
}`;

const TETHER_VERT = /* glsl */ `
attribute float aSide;
attribute float aT;
uniform vec3 uA;
uniform vec3 uB;
uniform float uTime;
uniform float uWidth;
varying float vSide;
varying float vT;
vec3 path( float t ) {
  vec3 d = uB - uA;
  float len = length( d );
  vec3 dir = d / max( len, 0.001 );
  vec3 side = normalize( cross( dir, vec3( 0.0, 1.0, 0.01 ) ) );
  vec3 up = cross( side, dir );
  float env = sin( t * 3.14159 );
  float w1 = sin( t * 11.0 - uTime * 17.0 ) * 0.10 + sin( t * 23.0 + uTime * 11.0 ) * 0.04;
  float w2 = cos( t * 9.0 - uTime * 13.0 ) * 0.10;
  return uA + d * t + ( side * w1 + up * ( w2 - 0.12 ) ) * env * min( len * 0.35, 1.4 );
}
void main() {
  vSide = aSide;
  vT = aT;
  vec3 p = path( aT );
  vec3 q = path( min( aT + 0.02, 1.02 ) );
  vec4 mp = viewMatrix * vec4( p, 1.0 );
  vec4 mq = viewMatrix * vec4( q, 1.0 );
  vec2 dir = normalize( mq.xy - mp.xy + vec2( 1e-5 ) );
  float w = uWidth * ( 0.55 + 0.45 * sin( aT * 40.0 - uTime * 30.0 ) ) * ( 0.5 + sin( aT * 3.14159 ) );
  mp.xy += vec2( -dir.y, dir.x ) * aSide * w;
  gl_Position = projectionMatrix * mp;
}`;

const TETHER_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uPower;
varying float vSide;
varying float vT;
void main() {
  float s = 1.0 - abs( vSide );
  float flow = 0.55 + 0.45 * sin( vT * 34.0 + uTime * 26.0 );
  gl_FragColor = vec4( ( uColor * s * s * ( 1.2 + flow ) + vec3( pow( s, 7.0 ) * 1.3 ) ) * uPower, 1.0 );
}`;

export interface CoreHandle {
  readonly id: number;
  readonly position: Vector3;
  active: boolean;
}

interface Core extends CoreHandle {
  id: number;
  group: Group;
  gem: Mesh<BufferGeometry, ShaderMaterial>;
  halo: Mesh<BufferGeometry, ShaderMaterial>;
  shards: Mesh[];
  scale: number;
  targetScale: number;
}

interface Tether {
  mesh: Mesh<BufferGeometry, ShaderMaterial>;
  power: number;
  target: number;
}

interface Ghost {
  root: Object3D;
  mesh: SkinnedMesh;
  bones: Object3D[];
  material: GhostMaterial;
  life: number;
  maxLife: number;
}

export class ShadowCoreVFX {
  readonly group = new Group();
  private readonly cores: Core[] = [];
  private readonly tethers: Tether[] = [];
  private readonly ghosts: Ghost[] = [];
  private nextGhost = 0;
  private time = 0;

  constructor(private readonly scope: DisposalScope) {
    this.group.name = 'shadow-cores';
    const gemGeo = new IcosahedronGeometry(0.19, 0);
    const shardGeo = new OctahedronGeometry(0.045, 0);
    const haloGeo = new PlaneGeometry(1, 1);
    for (let i = 0; i < CORES; i++) {
      const group = new Group();
      const uniforms = (): ShaderMaterial['uniforms'] => ({ uColor: { value: new Color() }, uTime: { value: i * 1.3 }, uPower: { value: 1 } });
      const gem = new Mesh<BufferGeometry, ShaderMaterial>(gemGeo, new ShaderMaterial({ vertexShader: CORE_VERT, fragmentShader: CORE_FRAG, uniforms: uniforms() }));
      const halo = new Mesh<BufferGeometry, ShaderMaterial>(haloGeo, new ShaderMaterial({ vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, uniforms: uniforms(), transparent: true, depthWrite: false, blending: AdditiveBlending }));
      halo.scale.setScalar(1.7);
      const shards = [0, 1, 2].map(() => {
        const m = new Mesh<BufferGeometry, ShaderMaterial>(shardGeo, gem.material);
        m.scale.set(0.7, 1.8, 0.7);
        return m;
      });
      group.add(gem, halo, ...shards);
      group.visible = false;
      this.group.add(group);
      this.cores.push({ id: i, group, gem, halo, shards, position: group.position, active: false, scale: 0, targetScale: 1 });
    }

    const strip = new BufferGeometry();
    const n = TETHER_SEGMENTS + 1;
    const side = new Float32Array(n * 2);
    const at = new Float32Array(n * 2);
    const index: number[] = [];
    for (let i = 0; i < n; i++) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
      at[i * 2] = at[i * 2 + 1] = i / TETHER_SEGMENTS;
      if (i < TETHER_SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    strip.setAttribute('position', new BufferAttribute(new Float32Array(n * 6), 3));
    strip.setAttribute('aSide', new BufferAttribute(side, 1));
    strip.setAttribute('aT', new BufferAttribute(at, 1));
    strip.setIndex(index);
    for (let i = 0; i < TETHERS; i++) {
      const mesh = new Mesh<BufferGeometry, ShaderMaterial>(
        strip,
        new ShaderMaterial({
          vertexShader: TETHER_VERT,
          fragmentShader: TETHER_FRAG,
          uniforms: { uColor: { value: new Color() }, uA: { value: new Vector3() }, uB: { value: new Vector3() }, uTime: { value: 0 }, uWidth: { value: 0.08 }, uPower: { value: 0 } },
          transparent: true,
          depthWrite: false,
          side: DoubleSide,
          blending: AdditiveBlending,
        }),
      );
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.tethers.push({ mesh, power: 0, target: 0 });
    }
    scope.trackObject(this.group);
  }

  /** Build afterimage slots from clones of the hunter. */
  setupAfterimages(make: () => Object3D, color: string): void {
    for (let i = 0; i < GHOSTS; i++) {
      const root = make();
      const material = new GhostMaterial(color, 0);
      const bones: Object3D[] = [];
      let mesh: SkinnedMesh | null = null;
      root.traverse((o) => {
        if (o instanceof SkinnedMesh) {
          o.material = material;
          o.frustumCulled = false;
          mesh = o;
        }
        bones.push(o);
      });
      root.visible = false;
      this.group.add(root);
      this.scope.track(material);
      this.ghosts.push({ root, mesh: mesh!, bones, material, life: 0, maxLife: 1 });
    }
    for (const g of this.ghosts) this.scope.track(g.mesh.skeleton);
  }

  /** Freeze the source's current pose into an afterimage. */
  afterimage(source: Object3D, life: number, color?: string): void {
    const g = this.ghosts[this.nextGhost];
    if (!g) return;
    this.nextGhost = (this.nextGhost + 1) % this.ghosts.length;
    let i = 0;
    const copy = (from: Object3D): void => {
      // Ink hulls and other runtime children are not part of the ghost clone.
      const to = g.bones[i];
      if (!to || to.name !== from.name) return;
      i++;
      to.position.copy(from.position);
      to.quaternion.copy(from.quaternion);
      to.scale.copy(from.scale);
      for (const c of from.children) if (!c.userData.runtime) copy(c);
    };
    copy(source);
    g.root.visible = true;
    g.life = life;
    g.maxLife = life;
    if (color) g.material.ghost.uGhost.value.set(color).multiplyScalar(1.4);
  }

  spawnCore(at: Vector3, color: string, scale = 1): CoreHandle {
    const c = this.cores.find((x) => !x.active) ?? this.cores[0]!;
    c.active = true;
    c.group.visible = true;
    c.group.position.copy(at);
    c.scale = 0.01;
    c.targetScale = scale;
    for (const m of [c.gem.material, c.halo.material]) (m.uniforms.uColor!.value as Color).set(color);
    return c;
  }

  releaseCore(h: CoreHandle | null): void {
    if (!h) return;
    const c = this.cores[h.id]!;
    c.active = false;
    c.targetScale = 0;
  }

  /** Hold a tether open for this frame's endpoints. Slot 0 is the extraction tether. */
  tether(slot: number, a: Vector3, b: Vector3, color: string, width = 0.09): void {
    const t = this.tethers[slot]!;
    t.target = 1;
    const u = t.mesh.material.uniforms;
    (u.uA!.value as Vector3).copy(a);
    (u.uB!.value as Vector3).copy(b);
    (u.uColor!.value as Color).set(color);
    u.uWidth!.value = width;
  }

  update(dt: number, camera: Camera): void {
    this.time += dt;
    for (const c of this.cores) {
      if (!c.group.visible) continue;
      c.scale += (c.targetScale - c.scale) * Math.min(1, dt * (c.active ? 9 : 16));
      if (!c.active && c.scale < 0.03) {
        c.group.visible = false;
        continue;
      }
      c.group.scale.setScalar(c.scale);
      c.gem.rotation.set(this.time * 0.9, this.time * 1.7, 0);
      c.gem.material.uniforms.uTime!.value = this.time;
      c.halo.material.uniforms.uTime!.value = this.time;
      c.halo.quaternion.copy(camera.quaternion);
      c.shards.forEach((s, i) => {
        const a = this.time * 2.6 + (i * Math.PI * 2) / 3;
        s.position.set(Math.cos(a) * 0.36, Math.sin(this.time * 2 + i) * 0.12, Math.sin(a) * 0.36);
        s.rotation.z = a;
      });
    }
    for (const t of this.tethers) {
      t.power += (t.target - t.power) * Math.min(1, dt * 18);
      t.target = 0;
      t.mesh.visible = t.power > 0.02;
      t.mesh.material.uniforms.uPower!.value = t.power;
      t.mesh.material.uniforms.uTime!.value = this.time;
    }
    for (const g of this.ghosts) {
      if (!g.root.visible) continue;
      g.life -= dt;
      if (g.life <= 0) {
        g.root.visible = false;
        continue;
      }
      const k = g.life / g.maxLife;
      g.material.ghost.uAlpha.value = k * k * 0.75;
    }
  }

  clear(): void {
    for (const c of this.cores) {
      c.active = false;
      c.group.visible = false;
    }
    for (const g of this.ghosts) g.root.visible = false;
  }
}
