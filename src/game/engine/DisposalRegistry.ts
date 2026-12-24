/**
 * Tracks every GPU-backed object the game creates and frees it by scope.
 *
 * three.js never frees geometry, material, texture or render-target memory on
 * its own. Each floor owns a scope; tearing the floor down disposes the scope.
 * Long-lived resources (loaded assets, pooled VFX, post-processing) live in
 * their own scopes until the game unmounts.
 */
import type { BufferGeometry, Material, Object3D, SkinnedMesh, Texture } from 'three';

export type ResourceKind = 'geometry' | 'material' | 'texture' | 'renderTarget' | 'other';

interface Disposable {
  dispose(): void;
}

export type ResourceCounts = Record<ResourceKind, number> & { total: number };

function kindOf(r: object): ResourceKind {
  if ('isBufferGeometry' in r) return 'geometry';
  if ('isMaterial' in r) return 'material';
  if ('isTexture' in r) return 'texture';
  if ('isRenderTarget' in r || 'isWebGLRenderTarget' in r) return 'renderTarget';
  return 'other';
}

export class DisposalScope {
  private readonly resources = new Set<Disposable>();
  private readonly roots = new Set<Object3D>();
  private closed = false;

  constructor(
    readonly name: string,
    private readonly registry: DisposalRegistry,
  ) {}

  /** Track one disposable and return it, so creation can be wrapped inline. */
  track<T extends Disposable>(resource: T): T {
    if (this.closed) throw new Error(`Disposal scope "${this.name}" is already closed`);
    if (this.registry.claim(resource, this)) this.resources.add(resource);
    return resource;
  }

  /** Track everything below a node. The node is detached when the scope closes. */
  trackObject<T extends Object3D>(root: T): T {
    this.roots.add(root);
    root.traverse((node) => {
      const mesh = node as Partial<SkinnedMesh> & Object3D;
      if (mesh.geometry) this.track(mesh.geometry as BufferGeometry);
      if (mesh.material) {
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) this.trackMaterial(m as Material);
      }
      if (mesh.skeleton) this.track(mesh.skeleton);
      // Lights own shadow-map targets; InstancedMesh owns its instance buffers.
      if ('isLight' in node || 'isInstancedMesh' in node) this.track(node as unknown as Disposable);
    });
    return root;
  }

  trackMaterial<T extends Material>(material: T): T {
    this.track(material);
    for (const value of Object.values(material)) {
      if (value && typeof value === 'object' && 'isTexture' in value) this.track(value as Texture);
    }
    return material;
  }

  /** Free one resource before the scope ends. */
  release(resource: Disposable): void {
    if (!this.resources.delete(resource)) return;
    this.registry.unclaim(resource);
    resource.dispose();
  }

  /** Free everything a node owns through this scope, and detach it. */
  releaseObject(root: Object3D): void {
    root.traverse((node) => {
      const mesh = node as Partial<SkinnedMesh> & Object3D;
      if (mesh.geometry) this.release(mesh.geometry as BufferGeometry);
      if (mesh.material) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) this.release(m as Material);
      if (mesh.skeleton) this.release(mesh.skeleton);
    });
    root.removeFromParent();
    this.roots.delete(root);
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    for (const root of this.roots) root.removeFromParent();
    for (const r of this.resources) {
      this.registry.unclaim(r);
      r.dispose();
    }
    this.resources.clear();
    this.roots.clear();
    this.registry.forget(this);
  }
}

export class DisposalRegistry {
  private readonly scopes = new Map<string, DisposalScope>();
  private readonly owners = new Map<Disposable, DisposalScope>();
  private disposedTotal = 0;

  scope(name: string): DisposalScope {
    let s = this.scopes.get(name);
    if (!s) {
      s = new DisposalScope(name, this);
      this.scopes.set(name, s);
    }
    return s;
  }

  /** The first scope to track a resource owns it, so shared assets are never double-freed. */
  claim(r: Disposable, scope: DisposalScope): boolean {
    if (this.owners.has(r)) return false;
    this.owners.set(r, scope);
    return true;
  }

  unclaim(r: Disposable): void {
    if (this.owners.delete(r)) this.disposedTotal++;
  }

  forget(scope: DisposalScope): void {
    if (this.scopes.get(scope.name) === scope) this.scopes.delete(scope.name);
  }

  counts(scopeName?: string): ResourceCounts {
    const out: ResourceCounts = { geometry: 0, material: 0, texture: 0, renderTarget: 0, other: 0, total: 0 };
    for (const [r, scope] of this.owners) {
      if (scopeName && scope.name !== scopeName) continue;
      out[kindOf(r)]++;
      out.total++;
    }
    return out;
  }

  get disposed(): number {
    return this.disposedTotal;
  }

  get scopeNames(): string[] {
    return [...this.scopes.keys()];
  }

  disposeAll(): void {
    for (const s of [...this.scopes.values()]) s.dispose();
  }
}
