/** Pooled ground decals that show an attack's footprint and fill up until impact. */
import { Color, Group, MathUtils, Mesh, NormalBlending, PlaneGeometry, ShaderMaterial } from 'three';
import type { DisposalScope } from '../engine/DisposalRegistry';
import type { HitShape } from '../types';

const SIZE = 18;

const VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

// Local space: x = right of the attack direction, y = forward. Quad spans -0.5..0.5 before scale.
const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uFill;
uniform float uAlpha;
uniform float uFlash;
uniform int uKind; // 0 arc, 1 line, 2 circle
uniform vec2 uDim; // arc: radius, half angle | line: length, half width | circle: radius, -
uniform float uScale;
varying vec2 vP;
void main() {
  vec2 p = vP * uScale;
  float d;      // signed distance to the footprint, negative inside
  float along;  // 0..1 progress of the fill
  if ( uKind == 0 ) {
    float r = length( p );
    float a = abs( atan( p.x, p.y ) );
    d = max( r - uDim.x, ( a - uDim.y ) * max( r, 0.3 ) );
    if ( uDim.y > 3.1 ) d = r - uDim.x;
    along = r / uDim.x;
  } else if ( uKind == 1 ) {
    vec2 q = abs( vec2( p.x, p.y - uDim.x * 0.5 ) ) - vec2( uDim.y, uDim.x * 0.5 );
    d = max( q.x, q.y );
    along = p.y / uDim.x;
  } else {
    d = length( p ) - uDim.x;
    along = length( p ) / uDim.x;
  }
  if ( d > 0.03 ) discard;
  float edge = smoothstep( 0.09, 0.03, abs( d + 0.04 ) );
  float inner = smoothstep( 0.55, 0.0, -d ) * 0.32;
  float fill = step( along, uFill ) * 0.20;
  float front = smoothstep( 0.10, 0.0, abs( along - uFill ) ) * 0.55;
  float hatch = step( 0.72, fract( ( p.x + p.y ) * 1.6 ) ) * 0.06;
  float a = ( edge * 0.95 + inner + fill + front + hatch + uFlash * 0.35 ) * uAlpha;
  gl_FragColor = vec4( uColor * ( 1.0 + edge * 0.9 + front * 0.6 + uFlash * 0.8 ), clamp( a, 0.0, 1.0 ) );
}`;

export interface TelegraphHandle {
  slot: number;
  ticket: number;
}

interface Slot {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  ticket: number;
  busy: boolean;
  fade: number;
}

/** Parryable attacks are warm gold; unblockable ones are crimson. */
export const TELEGRAPH_COLORS = { parry: '#ffc861', unblockable: '#ff1f3d' } as const;

export class TelegraphPool {
  readonly group = new Group();
  private readonly slots: Slot[] = [];

  constructor(scope: DisposalScope) {
    this.group.name = 'telegraphs';
    const plane = new PlaneGeometry(1, 1);
    for (let i = 0; i < SIZE; i++) {
      const mesh = new Mesh(
        plane,
        new ShaderMaterial({
          vertexShader: VERT,
          fragmentShader: FRAG,
          uniforms: { uColor: { value: new Color() }, uFill: { value: 0 }, uAlpha: { value: 0 }, uFlash: { value: 0 }, uKind: { value: 0 }, uDim: { value: [1, 1] }, uScale: { value: 1 } },
          transparent: true,
          depthWrite: false,
          blending: NormalBlending,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
      );
      mesh.rotation.order = 'YXZ';
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.03 + i * 0.0006;
      mesh.renderOrder = 2;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.slots.push({ mesh, ticket: 0, busy: false, fade: 0 });
    }
    scope.trackObject(this.group);
  }

  show(shape: HitShape, x: number, z: number, yaw: number, parryable: boolean): TelegraphHandle | null {
    const slot = this.slots.findIndex((s) => !s.busy && !s.mesh.visible);
    if (slot < 0) return null;
    const s = this.slots[slot]!;
    const u = s.mesh.material.uniforms;
    let size: number;
    if (shape.kind === 'arc') {
      u.uKind!.value = 0;
      u.uDim!.value = [shape.radius, MathUtils.degToRad(shape.angle / 2)];
      size = shape.radius * 2.1;
    } else if (shape.kind === 'line') {
      u.uKind!.value = 1;
      u.uDim!.value = [shape.length, shape.width / 2];
      size = shape.length * 2.1;
    } else {
      u.uKind!.value = 2;
      u.uDim!.value = [shape.radius, 0];
      size = shape.radius * 2.1;
    }
    u.uScale!.value = size;
    s.mesh.scale.set(size, size, 1);
    (u.uColor!.value as Color).set(parryable ? TELEGRAPH_COLORS.parry : TELEGRAPH_COLORS.unblockable);
    u.uFill!.value = 0;
    u.uAlpha!.value = 0;
    u.uFlash!.value = 0;
    s.busy = true;
    s.fade = 1;
    s.ticket++;
    s.mesh.visible = true;
    const handle = { slot, ticket: s.ticket };
    this.place(handle, shape, x, z, yaw, 0);
    return handle;
  }

  place(h: TelegraphHandle | null, shape: HitShape, x: number, z: number, yaw: number, progress: number): void {
    const s = this.resolve(h);
    if (!s) return;
    const off = shape.kind === 'circle' ? shape.offset : 0;
    s.mesh.position.x = x + Math.sin(yaw) * off;
    s.mesh.position.z = z + Math.cos(yaw) * off;
    // Laid flat, the quad's +Y points to -Z, so turn it half a circle to face the attack.
    s.mesh.rotation.y = yaw + Math.PI;
    const u = s.mesh.material.uniforms;
    u.uFill!.value = progress;
    u.uAlpha!.value = Math.min(1, 0.35 + progress * 0.65);
  }

  /** Impact: flash, then fade out. */
  strike(h: TelegraphHandle | null): void {
    const s = this.resolve(h);
    if (!s) return;
    s.mesh.material.uniforms.uFlash!.value = 1;
    s.mesh.material.uniforms.uFill!.value = 1;
    s.busy = false;
  }

  cancel(h: TelegraphHandle | null): void {
    const s = this.resolve(h);
    if (s) s.busy = false;
  }

  update(dt: number): void {
    for (const s of this.slots) {
      if (s.busy || !s.mesh.visible) continue;
      s.fade -= dt / 0.22;
      const u = s.mesh.material.uniforms;
      u.uFlash!.value = (u.uFlash!.value as number) * Math.max(0, 1 - dt * 9);
      u.uAlpha!.value = Math.max(0, s.fade);
      if (s.fade <= 0) s.mesh.visible = false;
    }
  }

  clear(): void {
    for (const s of this.slots) {
      s.busy = false;
      s.mesh.visible = false;
    }
  }

  private resolve(h: TelegraphHandle | null): Slot | null {
    if (!h) return null;
    const s = this.slots[h.slot]!;
    return s.ticket === h.ticket && s.busy ? s : null;
  }
}
