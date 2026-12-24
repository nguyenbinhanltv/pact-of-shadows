/** Overhead HP / Toughness bars for regular enemies, drawn as one instanced call. */
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, type Vector3 } from 'three';
import type { DisposalScope } from '../engine/DisposalRegistry';

const MAX = 8;

export class EnemyBars {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly pos: InstancedBufferAttribute;
  private readonly val: InstancedBufferAttribute;
  private count = 0;

  constructor(scope: DisposalScope) {
    const quad = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    this.pos = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.val = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('iPos', this.pos);
    g.setAttribute('iVal', this.val);
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({
        vertexShader: /* glsl */ `
          attribute vec3 iPos;
          attribute vec4 iVal;
          varying vec2 vUv;
          varying vec4 vVal;
          void main() {
            vUv = uv;
            vVal = iVal;
            vec4 mv = viewMatrix * vec4( iPos, 1.0 );
            mv.xy += position.xy * vec2( 1.25, 0.17 );
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          varying vec4 vVal; // hp, toughness, exposed, alpha
          void main() {
            vec3 c = vec3( 0.012, 0.010, 0.022 );
            float a = 0.82;
            vec2 p = vec2( ( vUv.x - 0.02 ) / 0.96, vUv.y );
            float inX = step( 0.0, p.x ) * step( p.x, 1.0 );
            if ( p.y > 0.46 && p.y < 0.90 ) c = mix( c, p.x < vVal.x ? vec3( 0.95, 0.12, 0.22 ) : vec3( 0.06, 0.03, 0.06 ), inX );
            if ( p.y > 0.12 && p.y < 0.36 ) {
              vec3 t = vVal.z > 0.5 ? vec3( 1.6, 1.3, 2.4 ) : vec3( 1.0, 0.82, 0.42 );
              c = mix( c, p.x < ( vVal.z > 0.5 ? 1.0 : vVal.y ) ? t : vec3( 0.06, 0.05, 0.05 ), inX );
            }
            gl_FragColor = vec4( c, a * vVal.w );
          }`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.renderOrder = 10;
    this.mesh.frustumCulled = false;
    scope.trackObject(this.mesh);
  }

  begin(): void {
    this.count = 0;
  }

  add(at: Vector3, hp: number, toughness: number, exposed: boolean, alpha: number): void {
    if (this.count >= MAX) return;
    this.pos.setXYZ(this.count, at.x, at.y, at.z);
    this.val.setXYZW(this.count, hp, toughness, exposed ? 1 : 0, alpha);
    this.count++;
  }

  end(): void {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.pos.needsUpdate = true;
    this.val.needsUpdate = true;
  }
}
