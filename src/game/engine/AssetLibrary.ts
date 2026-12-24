import { type BufferGeometry, type Group, Mesh, type Object3D, SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ArchetypeId } from '../types';
import { prepareCelGeometry } from '../vfx/celRimMaterial';
import type { DisposalRegistry, DisposalScope } from './DisposalRegistry';

export interface AssetManifest {
  blender: string;
  sourceHash: string;
  assets: {
    hunter: { file: string; height: number; triangles: number; bytes: number };
    echo_archetypes: { file: string; triangles: number; bytes: number; archetypes: Record<ArchetypeId, { height: number; triangles: number }> };
    tower_arena: { file: string; triangles: number; bytes: number; playRadius: number; floorRadius: number };
  };
}

const BASE = `${import.meta.env.BASE_URL}assets/`;

/** Loads the Blender-built GLBs once and hands out instances that share geometry. */
export class AssetLibrary {
  private readonly scope: DisposalScope;
  private hunterSource!: Object3D;
  private readonly echoSources = new Map<ArchetypeId, Object3D>();
  arena!: Group;
  manifest!: AssetManifest;

  constructor(registry: DisposalRegistry) {
    this.scope = registry.scope('assets');
  }

  async load(onProgress: (fraction: number) => void): Promise<void> {
    const res = await fetch(`${BASE}manifest.json`);
    if (!res.ok) throw new Error(`Could not load the asset manifest (HTTP ${res.status}). Run "pnpm assets:build".`);
    this.manifest = (await res.json()) as AssetManifest;

    const { hunter, echo_archetypes, tower_arena } = this.manifest.assets;
    const entries = [hunter, echo_archetypes, tower_arena];
    const total = entries.reduce((n, a) => n + a.bytes, 0);
    const loaded = new Map<string, number>();
    const loader = new GLTFLoader();
    const load = (file: string) =>
      loader.loadAsync(`${BASE}${file}`, (e) => {
        loaded.set(file, e.loaded);
        onProgress(Math.min(1, [...loaded.values()].reduce((a, b) => a + b, 0) / total));
      });
    const [h, e, a] = await Promise.all(entries.map((x) => load(x.file)));

    this.hunterSource = this.requireNode(h!.scene, 'hunter');
    for (const id of Object.keys(echo_archetypes.archetypes) as ArchetypeId[]) {
      this.echoSources.set(id, this.requireNode(e!.scene, id));
    }
    this.arena = a!.scene;
    for (const gltf of [h!, e!]) {
      gltf.scene.traverse((o) => {
        if (o instanceof SkinnedMesh) prepareCelGeometry(o.geometry as BufferGeometry);
      });
      this.scope.trackObject(gltf.scene);
    }
    this.scope.trackObject(this.arena);
    onProgress(1);
  }

  hunter(): Object3D {
    return this.instance(this.hunterSource);
  }

  archetype(id: ArchetypeId): Object3D {
    const src = this.echoSources.get(id);
    if (!src) throw new Error(`Archetype "${id}" is missing from echo_archetypes.glb`);
    return this.instance(src);
  }

  private instance(src: Object3D): Object3D {
    const copy = cloneSkinned(src);
    copy.position.set(0, 0, 0);
    return copy;
  }

  private requireNode(scene: Group, name: string): Object3D {
    const node = scene.getObjectByName(name);
    if (!node) throw new Error(`Node "${name}" not found in GLB`);
    return node;
  }
}

export function firstSkinnedMesh(root: Object3D): SkinnedMesh {
  let found: SkinnedMesh | null = null;
  root.traverse((o) => {
    if (!found && o instanceof SkinnedMesh) found = o;
  });
  if (!found) throw new Error('No skinned mesh below node');
  return found;
}

export function isPlainMesh(o: Object3D): o is Mesh {
  return o instanceof Mesh;
}
