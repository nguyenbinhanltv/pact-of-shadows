/** Shading for the ruin: obsidian stone, emissive trims, crystals, fog discs and sky. */
import { AdditiveBlending, BackSide, Color, DoubleSide, type IUniform, MeshBasicMaterial, MeshToonMaterial, ShaderMaterial, Vector2, Vector3, type WebGLProgramParametersWithUniforms } from 'three';
import type { FloorPalette } from '../config/floors';

/** Direction of the eclipse; the gate is built to frame it. */
export const ECLIPSE_DIR = new Vector3(0, 0.36, -1).normalize();

export interface ArenaUniforms {
  uGlowColor: IUniform<Color>;
  uZenith: IUniform<Color>;
  uHorizon: IUniform<Color>;
  uCorona: IUniform<Color>;
  uStone: IUniform<Color>;
  uFogTint: IUniform<Color>;
  uEclipse: IUniform<Vector3>;
  uTime: IUniform<number>;
  /** Energy pulse that travels through the floor: xz origin, age in seconds, strength. */
  uPulsePos: IUniform<Vector2>;
  uPulseAge: IUniform<number>;
  uPulsePower: IUniform<number>;
  uEnergy: IUniform<number>;
  [name: string]: IUniform;
}

export function createArenaUniforms(p: FloorPalette): ArenaUniforms {
  return {
    uGlowColor: { value: new Color(p.glow) },
    uZenith: { value: new Color(p.zenith) },
    uHorizon: { value: new Color(p.horizon) },
    uCorona: { value: new Color(p.corona) },
    uStone: { value: new Color(p.stone) },
    uFogTint: { value: new Color(p.fog) },
    uEclipse: { value: ECLIPSE_DIR.clone() },
    uTime: { value: 0 },
    uPulsePos: { value: new Vector2() },
    uPulseAge: { value: 10 },
    uPulsePower: { value: 0 },
    uEnergy: { value: 1 },
  };
}

const NOISE = /* glsl */ `
float aHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float aNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( aHash( i ), aHash( i + vec2( 1, 0 ) ), f.x ), mix( aHash( i + vec2( 0, 1 ) ), aHash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
float aFbm( vec2 p ) { return aNoise( p ) * 0.55 + aNoise( p * 2.1 + 7.3 ) * 0.28 + aNoise( p * 4.3 + 3.1 ) * 0.17; }
`;

const UNIFORMS = /* glsl */ `
uniform vec3 uGlowColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uCorona;
uniform vec3 uStone;
uniform vec3 uEclipse;
uniform float uTime;
uniform vec2 uPulsePos;
uniform float uPulseAge;
uniform float uPulsePower;
uniform float uEnergy;
varying vec3 vWorld;
varying vec2 vMask;
${NOISE}
float pulseAt( vec2 p ) {
  float r = distance( p, uPulsePos );
  return smoothstep( 1.6, 0.0, abs( r - uPulseAge * 20.0 ) ) * exp( -uPulseAge * 2.6 ) * uPulsePower;
}
`;

const VERTEX = (s: string): string =>
  s
    .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nattribute vec2 uv1Mask;\nvarying vec2 vMask;')
    .replace(
      '#include <project_vertex>',
      /* glsl */ `#include <project_vertex>
      vec4 aWp = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        aWp = instanceMatrix * aWp;
      #endif
      vWorld = ( modelMatrix * aWp ).xyz;
      vMask = uv1Mask;`,
    );

const STONE = /* glsl */ `
{
  vec3 aV = normalize( vViewPosition );
  vec3 aN = inverseTransformDirection( normal, viewMatrix );
  vec3 aVw = inverseTransformDirection( aV, viewMatrix );
  vec3 aR = reflect( -aVw, aN );
  float aF = pow( 1.0 - saturate( dot( aN, aVw ) ), 4.0 );
  float aSun = saturate( dot( aR, uEclipse ) );
  vec3 aSky = mix( uHorizon * 1.25, uZenith, smoothstep( -0.05, 0.55, aR.y ) ) + uCorona * ( pow( aSun, 90.0 ) * 1.5 + pow( aSun, 9.0 ) * 0.22 );
  #ifdef ARENA_CRYSTAL
    outgoingLight = mix( outgoingLight * 0.4, uGlowColor * ( 0.5 + 2.2 * vMask.x ), smoothstep( 0.05, 1.0, vMask.x ) );
    outgoingLight += aSky * ( 0.25 + aF * 1.5 ) + uCorona * pow( aF, 2.0 ) * 0.6;
  #else
    vec2 aP = vWorld.xz + vWorld.y * 0.73;
    float aGrain = aFbm( aP * 1.7 );
    outgoingLight *= 0.74 + 0.52 * aGrain;
    outgoingLight += aSky * ( 0.05 + aF * 0.95 ) * vMask.y * ( 0.45 + 0.75 * aGrain );
    // Thin veins of floor energy, brighter where a pulse passes
    float aRidge = 1.0 - abs( aFbm( aP * 0.62 + 11.0 ) * 2.0 - 1.0 );
    float aVein = smoothstep( 0.955, 0.995, aRidge ) * smoothstep( 0.45, 0.62, aNoise( aP * 0.21 + 3.0 ) );
    float aPulse = pulseAt( vWorld.xz );
    outgoingLight += uGlowColor * ( aVein * ( 0.55 + 0.25 * sin( uTime * 1.6 + aP.x ) ) * uEnergy + aVein * aPulse * 6.0 + aPulse * 0.22 );
  #endif
}
#include <opaque_fragment>
`;

const LIGHT_RAMP = /* glsl */ `
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
  float d = dot( normal, lightDirection );
  return vec3( smoothstep( -0.05, 0.25, d ) * 0.55 + smoothstep( 0.35, 0.85, d ) * 0.45 );
}
`;

class ArenaMaterial extends MeshToonMaterial {
  constructor(
    private readonly shared: ArenaUniforms,
    private readonly crystal: boolean,
  ) {
    super({ vertexColors: true });
    if (crystal) this.defines = { ...this.defines, ARENA_CRYSTAL: '' };
    this.name = crystal ? 'ArenaCrystal' : 'ArenaStone';
  }

  override onBeforeCompile = (shader: WebGLProgramParametersWithUniforms): void => {
    Object.assign(shader.uniforms, this.shared);
    shader.vertexShader = VERTEX(shader.vertexShader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${UNIFORMS}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= uStone;')
      .replace('#include <gradientmap_pars_fragment>', LIGHT_RAMP)
      .replace('#include <opaque_fragment>', STONE);
  };

  override customProgramCacheKey(): string {
    return this.crystal ? 'arena-crystal-v1' : 'arena-stone-v1';
  }
}

export const createStoneMaterial = (u: ArenaUniforms): MeshToonMaterial => new ArenaMaterial(u, false);
export const createCrystalMaterial = (u: ArenaUniforms): MeshToonMaterial => new ArenaMaterial(u, true);

/** Emissive rings and runes. They breathe slowly and flare as pulses pass. */
export function createTrimMaterial(u: ArenaUniforms): MeshBasicMaterial {
  const mat = new MeshBasicMaterial();
  mat.name = 'ArenaTrim';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = VERTEX(shader.vertexShader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${UNIFORMS}`)
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        float tR = length( vWorld.xz );
        float tRun = pow( 0.5 + 0.5 * sin( atan( vWorld.x, vWorld.z ) * 3.0 - uTime * 0.9 + tR * 0.7 ), 6.0 );
        float tFlow = 0.62 + 0.18 * sin( uTime * 1.3 + vWorld.y * 1.4 ) + tRun * 0.9;
        outgoingLight = uGlowColor * vMask.x * ( tFlow * 1.55 * uEnergy + pulseAt( vWorld.xz ) * 7.0 );
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'arena-trim-v1';
  return mat;
}

/** Drifting ground fog on flat discs. uv.x carries the radial position. */
export function createFogMaterial(u: ArenaUniforms, opacity: number): ShaderMaterial {
  return new ShaderMaterial({
    name: 'ArenaFog',
    uniforms: { uFogTint: u.uFogTint, uGlowColor: u.uGlowColor, uHorizon: u.uHorizon, uTime: u.uTime, uOpacity: { value: opacity } },
    vertexShader: /* glsl */ `
      attribute vec2 uv1Mask;
      varying vec3 vWorld;
      varying float vR;
      void main() {
        vR = uv1Mask.x;
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogTint;
      uniform vec3 uGlowColor;
      uniform vec3 uHorizon;
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vWorld;
      varying float vR;
      ${NOISE}
      void main() {
        vec2 p = vWorld.xz * 0.075;
        float n = aFbm( p + vec2( uTime * 0.020, -uTime * 0.013 ) );
        n = smoothstep( 0.28, 0.78, n * 0.7 + 0.3 * aFbm( p * 2.7 - vec2( uTime * 0.03, 0.0 ) ) );
        float edge = smoothstep( 0.0, 0.16, vR ) * smoothstep( 1.0, 0.55, vR );
        vec3 c = mix( uFogTint, uHorizon * 1.2, n ) + uGlowColor * n * n * 0.10;
        gl_FragColor = vec4( c, n * edge * uOpacity );
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
}

export function createSkyMaterial(u: ArenaUniforms): ShaderMaterial {
  return new ShaderMaterial({
    name: 'ArenaSky',
    uniforms: u,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1.0 );
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGlowColor;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uCorona;
      uniform vec3 uEclipse;
      uniform float uTime;
      varying vec3 vDir;
      ${NOISE}
      void main() {
        vec3 d = normalize( vDir );
        float h = d.y;
        vec3 c = mix( uHorizon, uZenith, pow( smoothstep( -0.10, 0.62, h ), 0.72 ) );
        c = mix( c, uHorizon * 0.32, smoothstep( 0.0, -0.45, h ) );
        // Painted cloud bands
        vec2 q = vec2( atan( d.x, -d.z ) * 1.6, h * 4.2 );
        float cl = aFbm( q * vec2( 1.0, 1.9 ) + vec2( uTime * 0.006, 0.0 ) );
        float band = smoothstep( 0.46, 0.60, cl ) * smoothstep( 0.75, 0.05, h ) * smoothstep( -0.25, 0.08, h );
        c += mix( uHorizon, uGlowColor, 0.25 ) * band * 0.55;
        c += uCorona * smoothstep( 0.60, 0.66, cl ) * band * 0.14;
        // Stars
        vec2 s = vec2( atan( d.x, -d.z ) * sqrt( 1.0 - h * h ), asin( h ) ) * 46.0;
        vec2 cell = floor( s );
        float st = aHash( cell );
        vec2 jit = vec2( aHash( cell + 17.3 ), aHash( cell + 41.9 ) ) * 0.7 + 0.15;
        float mag = 0.05 + 0.10 * aHash( cell + 5.1 );
        c += vec3( 0.9, 0.85, 1.0 ) * step( 0.93, st ) * smoothstep( mag, 0.0, length( fract( s ) - jit ) ) * smoothstep( 0.05, 0.4, h ) * ( 1.0 - band );
        // Eclipse framed by the gate
        vec3 r = normalize( cross( uEclipse, vec3( 0.0, 1.0, 0.0 ) ) );
        vec3 up = cross( r, uEclipse );
        vec2 e = vec2( dot( d, r ), dot( d, up ) );
        float front = step( 0.0, dot( d, uEclipse ) );
        float er = length( e );
        float ang = atan( e.y, e.x );
        const float R = 0.155;
        float rays = aNoise( vec2( ang * 5.0, uTime * 0.10 ) ) * 0.6 + aNoise( vec2( ang * 13.0 + 4.0, -uTime * 0.14 ) ) * 0.4;
        float out1 = max( er - R, 0.0 );
        float corona = exp( -out1 * mix( 26.0, 9.0, rays ) ) * 1.35 + exp( -out1 * 4.5 ) * 0.32;
        float disc = smoothstep( R + 0.002, R - 0.003, er );
        c += uCorona * corona * front * ( 1.0 - disc );
        c = mix( c, uZenith * 0.12, disc * front );
        c += ( uCorona + 0.5 ) * smoothstep( 0.007, 0.0, abs( er - R ) ) * front * ( 0.8 + 1.8 * smoothstep( -0.3, 0.9, sin( ang + 0.9 ) ) );
        gl_FragColor = vec4( c, 1.0 );
      }`,
    side: BackSide,
    depthWrite: false,
  });
}

export function createMoteMaterial(u: ArenaUniforms): ShaderMaterial {
  return new ShaderMaterial({
    name: 'ArenaMotes',
    uniforms: { uGlowColor: u.uGlowColor, uCorona: u.uCorona, uTime: u.uTime },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vA;
      varying float vS;
      void main() {
        float seed = fract( sin( float( gl_VertexID ) * 12.9898 ) * 43758.5453 );
        vec3 p = position;
        p.y = mod( p.y + uTime * ( 0.25 + seed * 0.5 ), 11.0 );
        p.x += sin( uTime * 0.4 + seed * 40.0 ) * 0.7;
        p.z += cos( uTime * 0.33 + seed * 50.0 ) * 0.7;
        vec4 mv = modelViewMatrix * vec4( p, 1.0 );
        vA = smoothstep( 0.0, 1.0, p.y ) * smoothstep( 11.0, 7.0, p.y ) * ( 0.4 + 0.6 * sin( uTime * 2.0 + seed * 30.0 ) );
        vS = seed;
        gl_PointSize = clamp( ( 26.0 + seed * 46.0 ) / -mv.z, 1.0, 14.0 );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGlowColor;
      uniform vec3 uCorona;
      varying float vA;
      varying float vS;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float d = 1.0 - dot( q, q );
        if ( d <= 0.0 ) discard;
        gl_FragColor = vec4( mix( uGlowColor, uCorona, vS ) * d * d * max( vA, 0.0 ) * 1.5, 1.0 );
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
}
