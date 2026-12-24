/** Renderable body of an echo archetype: cel material, rig, clips and follow-through. Used by enemies and summons. */
import { type Object3D, SkinnedMesh } from 'three';
import { ENEMIES } from '../config/echoes';
import { type AssetLibrary, firstSkinnedMesh } from '../engine/AssetLibrary';
import type { DisposalScope } from '../engine/DisposalRegistry';
import type { ArchetypeId } from '../types';
import { type CelOptions, type CelRimMaterial, createCelRimMaterial, createOutlineMaterial } from '../vfx/celRimMaterial';
import { houndClips, humanoidClips, STYLES } from './clips';
import { type Clip, Rig } from './Rig';
import { SpringBones } from './SpringBones';

export class EchoBody {
  readonly root: Object3D;
  readonly material: CelRimMaterial;
  readonly rig: Rig;
  readonly springs: SpringBones;
  readonly clips: Record<string, Clip>;
  readonly core: Object3D;
  readonly head: Object3D;
  readonly weapon: Object3D;
  readonly weaponTip: Object3D;
  readonly height: number;
  private readonly ink: SkinnedMesh | null = null;
  private readonly halo: Object3D | null;
  private haloAngle = 0;

  constructor(
    readonly id: ArchetypeId,
    assets: AssetLibrary,
    scope: DisposalScope,
    look: CelOptions,
    outline: boolean,
  ) {
    this.height = assets.manifest.assets.echo_archetypes.archetypes[id].height;
    this.root = assets.archetype(id);
    const mesh = firstSkinnedMesh(this.root);
    this.material = createCelRimMaterial(look);
    mesh.material = this.material;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    if (outline) {
      this.ink = new SkinnedMesh(mesh.geometry, createOutlineMaterial());
      this.ink.bind(mesh.skeleton, mesh.bindMatrix);
      this.ink.frustumCulled = false;
      this.ink.userData.runtime = true;
      mesh.parent!.add(this.ink);
    }
    this.rig = new Rig(this.root, this.height);
    const attacks = ENEMIES[id].attacks;
    this.clips = id === 'cinder_hound' ? houndClips(this.rig, attacks) : humanoidClips(this.rig, STYLES[id]!, attacks);
    this.springs = addSprings(this.rig, id);
    this.core = this.rig.bone('pivot_core');
    this.head = this.rig.bone('pivot_head');
    this.weapon = this.rig.bone('pivot_weapon');
    this.weaponTip = this.rig.bone('pivot_weapon_tip');
    this.halo = this.rig.has('halo') ? this.rig.bone('halo') : null;
    scope.trackObject(this.root);
  }

  play(clip: string, fade = 0.12, speed = 1): void {
    const c = this.clips[clip];
    if (!c) throw new Error(`${this.id} has no clip "${clip}"`);
    this.rig.play(clip, c, fade, speed);
  }

  /** 0 = whole, 1 = gone. The ink hull cannot dissolve, so it drops out early. */
  set dissolve(v: number) {
    this.material.cel.uDissolve.value = v;
    if (this.ink) this.ink.visible = v < 0.12;
  }

  update(dt: number): void {
    this.rig.update(dt);
    if (this.halo) {
      this.haloAngle += dt * 0.7;
      this.halo.rotateY(this.haloAngle);
    }
    this.springs.update(dt);
  }
}

function addSprings(rig: Rig, id: ArchetypeId): SpringBones {
  const s = new SpringBones(rig);
  switch (id) {
    case 'wraith_blade':
      for (let i = 0; i < 6; i++) s.chain(`robe${i}`, { stiffness: 0.5, gravity: 1.2, wind: 1.3 });
      s.chain('sleeve_L', { stiffness: 0.35, gravity: 3 }).chain('sleeve_R', { stiffness: 0.35, gravity: 3 });
      break;
    case 'void_lancer':
      s.chain('tasset_L', { stiffness: 1.2 }).chain('tasset_R', { stiffness: 1.2 });
      s.chain('sash_F', { stiffness: 0.5, gravity: 4 }).chain('sash_BL', { stiffness: 0.4, gravity: 3, wind: 1.4 }).chain('sash_BR', { stiffness: 0.4, gravity: 3, wind: 1.4 });
      break;
    case 'cinder_hound':
      s.chain('tail', { stiffness: 0.8, gravity: 0.6 });
      break;
    case 'tide_warden':
      s.chain('tasset_L', { stiffness: 1.4 }).chain('tasset_R', { stiffness: 1.4 });
      s.chain('tabard_F', { stiffness: 0.7, gravity: 5 }).chain('tabard_B', { stiffness: 0.5, gravity: 4 });
      break;
    case 'ruin_sovereign':
      s.chain('tasset_L', { stiffness: 1.2 }).chain('tasset_R', { stiffness: 1.2 }).chain('tabard', { stiffness: 0.6, gravity: 5 });
      for (let i = 0; i < 3; i++) s.chain(`cape${i}_`, { stiffness: 0.3, gravity: 3, wind: 1.3 });
      break;
  }
  if (rig.has('thighL')) s.collide('thighL', 'shinL', 0.12 * rig.scale).collide('thighR', 'shinR', 0.12 * rig.scale).collide('shinL', 'footL', 0.1 * rig.scale).collide('shinR', 'footR', 0.1 * rig.scale);
  return s;
}
