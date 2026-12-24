/**
 * Renderer plus a lean post chain:
 *   scene (HDR, MSAA) -> dual-filter bloom (5 mips) -> composite and grade
 * All targets are registered for disposal and resized in place.
 */
import {
  type Camera,
  Color,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  type Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import type { DisposalScope } from './DisposalRegistry';

export const MAX_DPR = 2;
const MIPS = 5;

const FULLSCREEN = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy * 2.0, 0.0, 1.0 );
}`;

const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
vec3 fetch( vec2 o ) {
  vec3 c = min( texture2D( tSrc, vUv + o * uTexel ).rgb, vec3( 7.0 ) );
  if ( uThreshold > 0.0 ) {
    float l = max( c.r, max( c.g, c.b ) );
    float soft = clamp( l - uThreshold + 0.35, 0.0, 0.7 );
    soft = soft * soft / 1.4;
    c *= max( soft, l - uThreshold ) / max( l, 1e-4 );
  }
  return c;
}
void main() {
  vec3 c = fetch( vec2( 0.0 ) ) * 4.0;
  c += fetch( vec2( -1.0, -1.0 ) ) + fetch( vec2( 1.0, -1.0 ) ) + fetch( vec2( -1.0, 1.0 ) ) + fetch( vec2( 1.0, 1.0 ) );
  gl_FragColor = vec4( c / 8.0, 1.0 );
}`;

const UP = /* glsl */ `
uniform sampler2D tSrc;
uniform sampler2D tBase;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D( tSrc, vUv + vec2( -1.0, 0.0 ) * uTexel ).rgb + texture2D( tSrc, vUv + vec2( 1.0, 0.0 ) * uTexel ).rgb
         + texture2D( tSrc, vUv + vec2( 0.0, 1.0 ) * uTexel ).rgb + texture2D( tSrc, vUv + vec2( 0.0, -1.0 ) * uTexel ).rgb;
  c += 2.0 * ( texture2D( tSrc, vUv + vec2( -0.5, 0.5 ) * uTexel ).rgb + texture2D( tSrc, vUv + vec2( 0.5, 0.5 ) * uTexel ).rgb
             + texture2D( tSrc, vUv + vec2( 0.5, -0.5 ) * uTexel ).rgb + texture2D( tSrc, vUv + vec2( -0.5, -0.5 ) * uTexel ).rgb );
  gl_FragColor = vec4( texture2D( tBase, vUv ).rgb + c / 12.0 * 0.85, 1.0 );
}`;

const COMPOSITE = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloom;
uniform float uDilate;   // perfect dodge treatment
uniform float uHurt;
uniform float uFlash;
uniform vec3 uFlashColor;
uniform float uShift;    // chromatic aberration
uniform float uZoom;     // radial blur
uniform float uFade;
uniform float uTime;
uniform vec2 uAspect;
varying vec2 vUv;

float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }

// Straight below the knee so cel colours stay flat; highlights roll off towards white.
vec3 shoulder( vec3 c ) {
  float m = max( c.r, max( c.g, c.b ) );
  c = mix( c, vec3( m ), smoothstep( 1.0, 7.0, m ) * 0.55 );
  const float K = 0.62;
  vec3 over = K + ( 1.0 - K ) * ( 1.0 - exp( -( c - K ) / ( 1.0 - K ) ) );
  return mix( c, over, step( K, c ) );
}
vec3 toSRGB( vec3 c ) {
  return mix( c * 12.92, 1.055 * pow( max( c, vec3( 0.0 ) ), vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) );
}
void main() {
  vec2 d = vUv - 0.5;
  float r = length( d * uAspect );
  vec3 c;
  float shift = ( uShift * 0.022 + uDilate * 0.0035 ) * r;
  if ( shift > 0.0002 ) {
    c = vec3( texture2D( tScene, vUv - d * shift * 2.0 ).r, texture2D( tScene, vUv ).g, texture2D( tScene, vUv + d * shift * 2.0 ).b );
  } else {
    c = texture2D( tScene, vUv ).rgb;
  }
  if ( uZoom > 0.001 ) {
    vec3 acc = c;
    for ( int i = 1; i < 6; i ++ ) acc += texture2D( tScene, vUv - d * uZoom * float( i ) * 0.022 ).rgb;
    c = mix( c, acc / 6.0, smoothstep( 0.12, 0.6, r ) );
  }
  c += texture2D( tBloom, vUv ).rgb * uBloom;

  if ( uDilate > 0.001 ) {
    float l = dot( c, vec3( 0.3, 0.55, 0.15 ) );
    c = mix( c, vec3( l ) * vec3( 0.72, 0.62, 1.25 ), uDilate * 0.62 );
    // Speed lines converging on the hunter
    float a = atan( d.y, d.x );
    float seg = floor( a * 38.0 );
    float n = hash( vec2( seg, floor( uTime * 16.0 ) ) );
    float line = step( 0.86, n ) * smoothstep( 0.36 + n * 0.12, 0.85, r ) * smoothstep( 0.5, 0.1, abs( fract( a * 38.0 ) - 0.5 ) );
    c += line * uDilate * vec3( 0.55, 0.45, 0.95 ) * 0.7;
  }
  float vig = smoothstep( 1.05, 0.30, r );
  c *= mix( 0.42, 1.0, vig );
  c = mix( c, vec3( 0.55, 0.0, 0.05 ), uHurt * smoothstep( 0.45, 1.05, r ) * 0.6 );
  // An exposure kick rather than a white veil, so contrast survives the flash.
  c = c * ( 1.0 + uFlash * 1.6 ) + uFlashColor * uFlash * 0.05;
  c = toSRGB( shoulder( c ) );
  c += ( hash( vUv * 911.0 + fract( uTime ) ) - 0.5 ) / 255.0;
  gl_FragColor = vec4( c * ( 1.0 - uFade ), 1.0 );
}`;

/** Screen-space grading state; gameplay pushes values, the pipeline decays them. */
export interface Grade {
  dilate: number;
  hurt: number;
  flash: number;
  shift: number;
  zoom: number;
  fade: number;
}

export class RenderPipeline {
  readonly renderer: WebGLRenderer;
  readonly grade: Grade = { dilate: 0, hurt: 0, flash: 0, shift: 0, zoom: 0, fade: 0 };
  readonly flashColor = new Color(1, 1, 1);
  dpr: number;
  /** Lower the pixel ratio automatically when the GPU cannot keep up. */
  adaptive = true;
  adaptiveScale = 1;

  private readonly sceneTarget: WebGLRenderTarget;
  private readonly mips: WebGLRenderTarget[] = [];
  private readonly ups: WebGLRenderTarget[] = [];
  private readonly quad: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly down: ShaderMaterial;
  private readonly up: ShaderMaterial;
  private readonly composite: ShaderMaterial;
  private readonly ortho = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
  private width = 1;
  private height = 1;
  private slowFor = 0;
  private time = 0;

  constructor(
    canvas: HTMLCanvasElement,
    scope: DisposalScope,
    opts: { samples: number; maxDpr: number },
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.setClearColor(0x05040a, 1);
    this.dpr = Math.min(window.devicePixelRatio, opts.maxDpr, MAX_DPR);

    this.sceneTarget = scope.track(new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: opts.samples }));
    for (let i = 0; i < MIPS; i++) {
      const make = (): WebGLRenderTarget => scope.track(new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
      this.mips.push(make());
      if (i < MIPS - 1) this.ups.push(make());
    }
    const pass = (fragmentShader: string, uniforms: ShaderMaterial['uniforms']): ShaderMaterial =>
      scope.track(new ShaderMaterial({ vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false }));
    this.down = pass(DOWN, { tSrc: { value: null }, uTexel: { value: new Vector2() }, uThreshold: { value: 0 } });
    this.up = pass(UP, { tSrc: { value: null }, tBase: { value: null }, uTexel: { value: new Vector2() } });
    this.composite = pass(COMPOSITE, {
      tScene: { value: this.sceneTarget.texture },
      tBloom: { value: this.ups[0]!.texture },
      uBloom: { value: 0.44 },
      uDilate: { value: 0 },
      uHurt: { value: 0 },
      uFlash: { value: 0 },
      uFlashColor: { value: this.flashColor },
      uShift: { value: 0 },
      uZoom: { value: 0 },
      uFade: { value: 0 },
      uTime: { value: 0 },
      uAspect: { value: new Vector2(1, 1) },
    });
    this.quad = new Mesh(scope.track(new PlaneGeometry(1, 1)), this.composite);
    this.quad.frustumCulled = false;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const ratio = this.dpr * this.adaptiveScale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    let w = Math.max(1, Math.floor(this.width * ratio));
    let h = Math.max(1, Math.floor(this.height * ratio));
    this.sceneTarget.setSize(w, h);
    (this.composite.uniforms.uAspect!.value as Vector2).set(Math.sqrt(w / h) * 1.05, Math.sqrt(h / w) * 1.05);
    for (let i = 0; i < MIPS; i++) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      this.mips[i]!.setSize(w, h);
      this.ups[i]?.setSize(w, h);
    }
  }

  setQuality(q: { dpr?: number; adaptive?: boolean }): void {
    if (q.dpr !== undefined) this.dpr = Math.min(q.dpr, MAX_DPR);
    if (q.adaptive !== undefined) this.adaptive = q.adaptive;
    if (!this.adaptive) this.adaptiveScale = 1;
    this.resize(this.width, this.height);
  }

  /** Step resolution down after sustained slow frames, never below half. */
  watch(realDt: number): void {
    if (!this.adaptive || document.hidden) return;
    this.slowFor = realDt > 1 / 45 ? this.slowFor + realDt : Math.max(0, this.slowFor - realDt * 2);
    if (this.slowFor > 2.5 && this.adaptiveScale > 0.5) {
      this.adaptiveScale = Math.max(0.5, this.adaptiveScale - 0.125);
      this.slowFor = 0;
      this.resize(this.width, this.height);
    }
  }

  /** Let one-shot screen effects fade. Driven by the game clock, so stepped captures match live play. */
  update(realDt: number): void {
    this.time = (this.time + realDt) % 60;
    const g = this.grade;
    const decay = (v: number, rate: number): number => (v < 0.001 ? 0 : v * Math.exp(-rate * realDt));
    g.hurt = decay(g.hurt, 3.2);
    g.flash = decay(g.flash, 16);
    g.shift = decay(g.shift, 9);
    g.zoom = decay(g.zoom, 5);
  }

  render(scene: Scene, camera: Camera): void {
    const r = this.renderer;
    r.info.reset();
    r.setRenderTarget(this.sceneTarget);
    r.clear();
    r.render(scene, camera);

    this.quad.material = this.down;
    let src = this.sceneTarget;
    for (let i = 0; i < MIPS; i++) {
      const u = this.down.uniforms;
      u.tSrc!.value = src.texture;
      (u.uTexel!.value as Vector2).set(1 / src.width, 1 / src.height);
      u.uThreshold!.value = i === 0 ? 0.95 : 0;
      this.blit(this.mips[i]!);
      src = this.mips[i]!;
    }
    this.quad.material = this.up;
    for (let i = MIPS - 2; i >= 0; i--) {
      const u = this.up.uniforms;
      u.tSrc!.value = src.texture;
      u.tBase!.value = this.mips[i]!.texture;
      (u.uTexel!.value as Vector2).set(1 / src.width, 1 / src.height);
      this.blit(this.ups[i]!);
      src = this.ups[i]!;
    }

    const g = this.grade;
    const u = this.composite.uniforms;
    u.uDilate!.value = g.dilate;
    u.uHurt!.value = g.hurt;
    u.uFlash!.value = g.flash;
    u.uShift!.value = g.shift;
    u.uZoom!.value = g.zoom;
    u.uFade!.value = g.fade;
    u.uTime!.value = this.time;
    this.quad.material = this.composite;
    this.blit(null);
  }

  dispose(): void {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private blit(target: WebGLRenderTarget | null): void {
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.ortho);
  }
}
