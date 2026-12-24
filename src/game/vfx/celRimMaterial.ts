/**
 * Stylised anime shading for every character.
 *
 * Built on MeshToonMaterial so skinning, shadow maps and light lists come from
 * three.js; the ramp, rim, highlight, element glow, hit flash and dissolve are
 * injected. All instances share one compiled program and differ only by uniform.
 *
 * Vertex inputs written by the Blender pipeline:
 *   color = base colour x baked AO,  uv.x = emissive amount,  uv.y = gloss
 */
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  type BufferGeometry,
  Color,
  type IUniform,
  MeshBasicMaterial,
  MeshToonMaterial,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';

export interface CelUniforms {
  uRimColor: IUniform<Color>;
  uRimStrength: IUniform<number>;
  /** World-space direction the back light comes from; rim is biased towards it. */
  uRimDir: IUniform<Vector3>;
  uGlowTint: IUniform<Color>;
  uGlow: IUniform<number>;
  uFill: IUniform<number>;
  uFlash: IUniform<number>;
  uFlashColor: IUniform<Color>;
  uDissolve: IUniform<number>;
  uDissolveColor: IUniform<Color>;
  [name: string]: IUniform;
}

export interface CelOptions {
  rimColor?: Color | string | number;
  rimStrength?: number;
  glowTint?: Color | string | number;
  glow?: number;
  /** Strength of the camera-side fill light. */
  fill?: number;
}

const HASH_NOISE = /* glsl */ `
float celHash( vec3 p ) {
  p = fract( p * 0.3183099 + 0.1 );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float celNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( celHash( i ), celHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( celHash( i + vec3( 0, 1, 0 ) ), celHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( celHash( i + vec3( 0, 0, 1 ) ), celHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( celHash( i + vec3( 0, 1, 1 ) ), celHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
    f.z );
}
`;

const VERTEX_PARS = /* glsl */ `
attribute vec2 uv1Mask;
varying vec2 vMask;
varying vec3 vRest;
`;

const FRAGMENT_PARS = /* glsl */ `
varying vec2 vMask;
varying vec3 vRest;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform vec3 uRimDir;
uniform vec3 uGlowTint;
uniform float uGlow;
uniform float uFill;
uniform float uFlash;
uniform vec3 uFlashColor;
uniform float uDissolve;
uniform vec3 uDissolveColor;
${HASH_NOISE}
`;

// Two hard bands: shadow (left to the ambient term) and lit, plus a brighter core.
const RAMP = /* glsl */ `
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
  float d = dot( normal, lightDirection );
  float lit = smoothstep( 0.02, 0.10, d );
  float core = smoothstep( 0.62, 0.68, d );
  return vec3( lit * 0.82 + core * 0.22 );
}
`;

const SURFACE = /* glsl */ `
{
  vec3 celV = normalize( vViewPosition );
  // Camera-side fill in two bands: faces stay readable however the scene light falls.
  float celFillD = dot( normal, normalize( vec3( -0.42, 0.62, 0.66 ) ) );
  float celFill = 0.16 + 0.44 * smoothstep( 0.30, 0.36, celFillD ) + 0.16 * smoothstep( 0.80, 0.84, celFillD );
  outgoingLight += diffuseColor.rgb * celFill * uFill;
  float celFres = 1.0 - saturate( dot( normal, celV ) );
  vec3 celRimV = normalize( ( viewMatrix * vec4( uRimDir, 0.0 ) ).xyz );
  float celBack = 0.30 + 0.70 * smoothstep( -0.25, 0.55, dot( normal, celRimV ) );
  float celRim = smoothstep( 0.56, 0.72, celFres ) * celBack;
  outgoingLight += uRimColor * celRim * uRimStrength;

  #if NUM_DIR_LIGHTS > 0
    vec3 celH = normalize( celV + directionalLights[ 0 ].direction );
    float celSpec = pow( saturate( dot( normal, celH ) ), mix( 18.0, 90.0, vMask.y ) );
    outgoingLight += ( vColor.rgb * 1.6 + 0.05 ) * smoothstep( 0.46, 0.54, celSpec ) * vMask.y;
  #endif

  outgoingLight = mix( outgoingLight, vColor.rgb * uGlowTint * uGlow, vMask.x );
  outgoingLight = mix( outgoingLight, uFlashColor, uFlash );

  if ( uDissolve > 0.0 ) {
    float celN = celNoise( vRest * 9.0 ) * 0.65 + celNoise( vRest * 23.0 ) * 0.35;
    float celCut = celN - uDissolve * 1.08;
    if ( celCut < 0.0 ) discard;
    outgoingLight += uDissolveColor * smoothstep( 0.09, 0.0, celCut ) * 4.0;
  }
}
#include <opaque_fragment>
`;

export class CelRimMaterial extends MeshToonMaterial {
  readonly cel: CelUniforms;

  constructor(opts: CelOptions = {}) {
    super({ vertexColors: true });
    this.name = 'CelRimMaterial';
    this.cel = {
      uRimColor: { value: new Color(opts.rimColor ?? '#a98bff') },
      uRimStrength: { value: opts.rimStrength ?? 0.9 },
      uRimDir: { value: new Vector3(-0.35, 0.45, -0.82).normalize() },
      uGlowTint: { value: new Color(opts.glowTint ?? '#ffffff') },
      uGlow: { value: opts.glow ?? 2.6 },
      uFill: { value: opts.fill ?? 1 },
      uFlash: { value: 0 },
      uFlashColor: { value: new Color(1.05, 1, 1.12) },
      uDissolve: { value: 0 },
      uDissolveColor: { value: new Color('#9b5cff') },
    };
  }

  override onBeforeCompile = (shader: WebGLProgramParametersWithUniforms): void => {
    Object.assign(shader.uniforms, this.cel);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = uv1Mask;\nvRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <gradientmap_pars_fragment>', RAMP)
      .replace('#include <opaque_fragment>', SURFACE);
  };

  override customProgramCacheKey(): string {
    return 'cel-rim-v2';
  }
}

export function createCelRimMaterial(opts?: CelOptions): CelRimMaterial {
  return new CelRimMaterial(opts);
}

/** Inverted-hull ink line. Width is constant on screen up close and thins with distance. */
export function createOutlineMaterial(color: Color | string | number = '#07050d', width = 0.0032): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({ color, side: BackSide });
  mat.name = 'CelOutline';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWidth = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aOutline;\nuniform float uWidth;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = aOutline;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        vec2 inkDir = ( projectionMatrix * vec4( normalize( transformedNormal ), 0.0 ) ).xy;
        inkDir /= max( length( inkDir ), 1e-4 );
        float inkW = uWidth * min( gl_Position.w, 5.5 );
        gl_Position.xy += inkDir * inkW * vec2( projectionMatrix[0][0] / projectionMatrix[1][1], 1.0 );`,
      );
  };
  mat.customProgramCacheKey = () => 'cel-outline-v1';
  return mat;
}

export interface GhostUniforms {
  uGhost: IUniform<Color>;
  uAlpha: IUniform<number>;
  [name: string]: IUniform;
}

/** Additive fresnel shell used by afterimages and summoned echo phantoms. */
export class GhostMaterial extends MeshBasicMaterial {
  readonly ghost: GhostUniforms;

  constructor(color: Color | string | number, alpha = 1) {
    super({ transparent: true, blending: AdditiveBlending, depthWrite: true });
    this.name = 'GhostMaterial';
    this.ghost = { uGhost: { value: new Color(color) }, uAlpha: { value: alpha } };
  }

  override onBeforeCompile = (shader: WebGLProgramParametersWithUniforms): void => {
    Object.assign(shader.uniforms, this.ghost);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 uv1Mask;\nvarying vec2 vMask;\nvarying vec3 vGhostN;\nvarying vec3 vGhostV;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvMask = uv1Mask;\nvGhostN = normalize( transformedNormal );\nvGhostV = -mvPosition.xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGhost;\nuniform float uAlpha;\nvarying vec2 vMask;\nvarying vec3 vGhostN;\nvarying vec3 vGhostV;')
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        float gF = 1.0 - saturate( dot( normalize( vGhostN ), normalize( vGhostV ) ) );
        float gBody = 0.10 + 0.95 * pow( gF, 1.8 ) + vMask.x * 0.9;
        gl_FragColor = vec4( uGhost * gBody, uAlpha );`,
      );
  };

  override customProgramCacheKey(): string {
    return 'ghost-v1';
  }
}

/**
 * Prepare a loaded character geometry: expose the mask UVs under a stable
 * attribute name and add position-averaged normals so ink hulls have no gaps.
 */
export function prepareCelGeometry(geometry: BufferGeometry): void {
  const uv = geometry.getAttribute('uv');
  if (uv && !geometry.getAttribute('uv1Mask')) {
    geometry.setAttribute('uv1Mask', uv);
    geometry.deleteAttribute('uv');
  }
  if (geometry.getAttribute('aOutline')) return;
  const pos = geometry.getAttribute('position');
  const nor = geometry.getAttribute('normal');
  const sums = new Map<string, Vector3>();
  const keys: string[] = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 2e4)},${Math.round(pos.getY(i) * 2e4)},${Math.round(pos.getZ(i) * 2e4)}`;
    keys.push(key);
    const sum = sums.get(key) ?? new Vector3();
    sum.x += nor.getX(i);
    sum.y += nor.getY(i);
    sum.z += nor.getZ(i);
    sums.set(key, sum);
  }
  for (const v of sums.values()) v.normalize();
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) sums.get(keys[i]!)!.toArray(out, i * 3);
  geometry.setAttribute('aOutline', new BufferAttribute(out, 3));
}
