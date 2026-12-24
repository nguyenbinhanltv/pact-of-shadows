/** One floor of the tower. Everything created here lives in the floor's disposal scope. */
import {
  type BufferGeometry,
  BufferAttribute,
  BufferGeometry as Geometry,
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  PointLight,
  Points,
  Quaternion,
  type Scene,
  SphereGeometry,
  Vector3,
} from 'three';
import type { FloorDef, FloorPalette } from '../config/floors';
import type { AssetLibrary } from '../engine/AssetLibrary';
import type { DisposalScope } from '../engine/DisposalRegistry';
import { type ArenaUniforms, createArenaUniforms, createCrystalMaterial, createFogMaterial, createMoteMaterial, createSkyMaterial, createStoneMaterial, createTrimMaterial } from '../vfx/arenaMaterial';
import { prepareCelGeometry } from '../vfx/celRimMaterial';

interface Crystal {
  mesh: InstancedMesh;
  index: number;
  pos: Vector3;
  rot: Quaternion;
  scale: Vector3;
  phase: number;
}

const UP = new Vector3(0, 1, 0);

export class Arena {
  readonly group = new Group();
  readonly uniforms: ArenaUniforms;
  readonly playRadius: number;
  private readonly crystals: Crystal[] = [];
  private readonly instanced = new Set<InstancedMesh>();
  private readonly key: DirectionalLight;
  private readonly hemi: HemisphereLight;
  private readonly flashLight: PointLight;
  private readonly palette: FloorPalette;
  private flash = 0;
  private time = 0;

  constructor(
    readonly floor: FloorDef,
    assets: AssetLibrary,
    private readonly scene: Scene,
    scope: DisposalScope,
    shadowSize: number,
  ) {
    const p = floor.palette;
    this.palette = p;
    this.playRadius = assets.manifest.assets.tower_arena.playRadius;
    this.uniforms = createArenaUniforms(p);
    this.group.name = `floor-${floor.index}`;

    const stone = createStoneMaterial(this.uniforms);
    const trim = createTrimMaterial(this.uniforms);
    const crystal = createCrystalMaterial(this.uniforms);
    const byGeometry = new Map<BufferGeometry, Mesh[]>();
    assets.arena.updateMatrixWorld(true);
    assets.arena.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g = o.geometry as BufferGeometry;
      prepareCelGeometry(g);
      if (o.name.startsWith('crystal_')) {
        byGeometry.set(g, [...(byGeometry.get(g) ?? []), o]);
        return;
      }
      const fog = o.name.startsWith('fog_plane');
      const material = fog ? createFogMaterial(this.uniforms, o.name.endsWith('low') ? 0.9 : 0.7) : o.name === 'arena_trim' ? trim : stone;
      const mesh = new Mesh(g, material);
      mesh.name = o.name;
      mesh.receiveShadow = o.name === 'arena_floor';
      mesh.renderOrder = fog ? 1 : 0;
      this.group.add(mesh);
    });

    // Linked duplicates from Blender share geometry, so each crystal shape is one instanced draw.
    for (const [g, nodes] of byGeometry) {
      const mesh = new InstancedMesh(g, crystal, nodes.length);
      mesh.frustumCulled = false;
      nodes.forEach((n, index) => {
        const c: Crystal = { mesh, index, pos: new Vector3(), rot: new Quaternion(), scale: new Vector3(), phase: index * 1.9 + this.crystals.length };
        n.matrixWorld.decompose(c.pos, c.rot, c.scale);
        this.crystals.push(c);
      });
      this.instanced.add(mesh);
      this.group.add(mesh);
    }

    const sky = new Mesh(new SphereGeometry(150, 32, 20), createSkyMaterial(this.uniforms));
    sky.name = 'sky';
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.group.add(sky);

    const motes = new Geometry();
    const n = 130;
    const at = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996;
      const r = 20 * Math.sqrt((i + 0.5) / n);
      at.set([Math.cos(a) * r, (i * 7.13) % 11, Math.sin(a) * r], i * 3);
    }
    motes.setAttribute('position', new BufferAttribute(at, 3));
    const points = new Points(motes, createMoteMaterial(this.uniforms));
    points.frustumCulled = false;
    this.group.add(points);

    this.key = new DirectionalLight(p.key, 2.5);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(shadowSize, shadowSize);
    this.key.shadow.camera.left = this.key.shadow.camera.bottom = -11;
    this.key.shadow.camera.right = this.key.shadow.camera.top = 11;
    this.key.shadow.camera.near = 2;
    this.key.shadow.camera.far = 42;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.03;
    this.hemi = new HemisphereLight(p.ambientSky, p.ambientGround, 2.0);
    // One roaming light for impacts. It always exists, so no shader ever recompiles mid-fight.
    this.flashLight = new PointLight('#ffffff', 0, 14, 1.6);
    this.group.add(this.key, this.key.target, this.hemi, this.flashLight);

    scope.trackObject(this.group);
    scene.add(this.group);
    scene.fog = new FogExp2(new Color(p.fog).lerp(new Color(p.horizon), 0.35), 0.0145);
    this.update(0, new Vector3());
  }

  /** Send a ring of light through the floor. */
  pulse(at: Vector3, power: number): void {
    this.uniforms.uPulsePos.value.set(at.x, at.z);
    this.uniforms.uPulseAge.value = 0;
    this.uniforms.uPulsePower.value = power;
  }

  flashAt(at: Vector3, color: string, intensity: number): void {
    this.flashLight.position.copy(at);
    this.flashLight.position.y = Math.max(1.2, at.y);
    this.flashLight.color.set(color);
    this.flash = intensity;
  }

  /** Boss phase escalation: brighter veins and trims, angrier sky. */
  escalate(phase: number): void {
    this.uniforms.uEnergy.value = 1 + (phase - 1) * 0.55;
    this.uniforms.uHorizon.value.set(this.palette.horizon).multiplyScalar(1 + (phase - 1) * 0.35);
  }

  update(dt: number, focus: Vector3): void {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.uniforms.uPulseAge.value += dt;
    for (const c of this.crystals) {
      P.copy(c.pos);
      P.y += Math.sin(this.time * 0.6 + c.phase) * 0.35;
      Q.setFromAxisAngle(UP, this.time * 0.25 + c.phase).multiply(c.rot);
      c.mesh.setMatrixAt(c.index, M.compose(P, Q, c.scale));
    }
    for (const m of this.instanced) m.instanceMatrix.needsUpdate = true;
    this.key.target.position.set(focus.x, 0, focus.z);
    this.key.position.set(focus.x + 8, 17, focus.z + 7);
    this.flash *= Math.exp(-dt * 9);
    this.flashLight.intensity = this.flash;
  }

  dispose(): void {
    this.scene.fog = null;
  }
}

const M = new Matrix4();
const P = new Vector3();
const Q = new Quaternion();
