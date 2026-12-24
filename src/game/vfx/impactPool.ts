/** Pooled impact accents: ground shockwaves, camera-facing star flashes, and glints. */
import { AdditiveBlending, type Camera, Color, DoubleSide, Group, Mesh, PlaneGeometry, ShaderMaterial, type Vector3 } from 'three';
import type { DisposalScope } from '../engine/DisposalRegistry';

const SIZE = 26;

const VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy * 2.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uT;
uniform int uMode; // 0 shockwave, 1 star, 2 glint, 3 burst sphere
uniform float uSpin;
varying vec2 vP;
void main() {
  float r = length( vP );
  if ( r > 1.0 ) discard;
  float f = 1.0 - uT;
  vec3 c = vec3( 0.0 );
  if ( uMode == 0 ) {
    float head = 1.0 - pow( 1.0 - uT, 3.0 );
    float a = atan( vP.y, vP.x );
    float wob = 0.03 * sin( a * 9.0 + uSpin * 6.0 ) + 0.02 * sin( a * 23.0 );
    float ring = smoothstep( 0.10 * f + 0.02, 0.0, abs( r - head * 0.92 + wob * head ) );
    float wash = smoothstep( head, head - 0.55, r ) * smoothstep( head - 0.75, head, r ) * 0.35;
    c = uColor * ( ring * 1.7 + wash * 0.7 ) * f * f + vec3( ring * ring * f * f * 0.4 );
  } else {
    float cs = cos( uSpin ), sn = sin( uSpin );
    vec2 p = mat2( cs, -sn, sn, cs ) * vP;
    float grow = uMode == 2 ? sin( min( uT * 3.14159, 3.14159 ) ) : f;
    float thin = uMode == 2 ? 0.010 : 0.022;
    float arms = thin * grow / ( abs( p.x ) + 0.004 ) * smoothstep( 1.0 * grow + 0.02, 0.0, abs( p.y ) )
               + thin * grow / ( abs( p.y ) + 0.004 ) * smoothstep( ( uMode == 2 ? 1.0 : 0.55 ) * grow + 0.02, 0.0, abs( p.x ) );
    if ( uMode == 1 ) {
      vec2 q = mat2( 0.7071, -0.7071, 0.7071, 0.7071 ) * p;
      arms += 0.4 * thin * grow / ( abs( q.x ) + 0.006 ) * smoothstep( 0.5 * grow + 0.02, 0.0, abs( q.y ) );
      arms += 0.4 * thin * grow / ( abs( q.y ) + 0.006 ) * smoothstep( 0.5 * grow + 0.02, 0.0, abs( q.x ) );
    }
    float core = exp( -r * r * ( uMode == 2 ? 90.0 : 70.0 ) / max( grow, 0.05 ) ) * grow;
    float halo = exp( -r * r * 9.0 ) * 0.16 * grow;
    c = uColor * ( min( arms, 2.0 ) * 1.1 + halo * 1.6 ) + vec3( core * 1.7 + min( arms * arms, 1.2 ) * 0.4 );
    c *= smoothstep( 1.0, 0.7, r );
  }
  gl_FragColor = vec4( c, 1.0 );
}`;

type Mode = 'wave' | 'star' | 'glint';
const MODE: Record<Mode, number> = { wave: 0, star: 1, glint: 2 };

interface Flash {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  t: number;
  life: number;
  billboard: boolean;
}

export class ImpactPool {
  readonly group = new Group();
  private readonly items: Flash[] = [];
  private next = 0;

  constructor(scope: DisposalScope) {
    this.group.name = 'impacts';
    const plane = new PlaneGeometry(1, 1);
    for (let i = 0; i < SIZE; i++) {
      const mesh = new Mesh(
        plane,
        new ShaderMaterial({
          vertexShader: VERT,
          fragmentShader: FRAG,
          uniforms: { uColor: { value: new Color() }, uT: { value: 0 }, uMode: { value: 0 }, uSpin: { value: 0 } },
          transparent: true,
          depthWrite: false,
          side: DoubleSide,
          blending: AdditiveBlending,
        }),
      );
      mesh.visible = false;
      mesh.renderOrder = 6;
      this.group.add(mesh);
      this.items.push({ mesh, t: 1, life: 1, billboard: false });
    }
    scope.trackObject(this.group);
  }

  spawn(mode: Mode, at: Vector3, size: number, color: string, life: number, spin = Math.random() * 1.2 - 0.6): void {
    const f = this.items[this.next]!;
    this.next = (this.next + 1) % SIZE;
    f.t = 0;
    f.life = life;
    f.billboard = mode !== 'wave';
    f.mesh.visible = true;
    f.mesh.position.copy(at);
    f.mesh.scale.setScalar(mode === 'wave' ? size * 2 : size);
    if (mode === 'wave') {
      f.mesh.position.y = 0.06;
      f.mesh.rotation.set(-Math.PI / 2, 0, 0);
    }
    f.mesh.material.depthTest = mode === 'wave';
    const u = f.mesh.material.uniforms;
    (u.uColor!.value as Color).set(color);
    u.uMode!.value = MODE[mode];
    u.uSpin!.value = spin;
    u.uT!.value = 0;
  }

  update(dt: number, camera: Camera): void {
    for (const f of this.items) {
      if (!f.mesh.visible) continue;
      f.t += dt / f.life;
      if (f.t >= 1) {
        f.mesh.visible = false;
        continue;
      }
      f.mesh.material.uniforms.uT!.value = f.t;
      if (f.billboard) f.mesh.quaternion.copy(camera.quaternion);
    }
  }
}
