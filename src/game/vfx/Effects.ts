/** Every pooled combat effect, created once and shared by all floors. */
import type { Camera, Scene, Vector3 } from 'three';
import type { DisposalScope } from '../engine/DisposalRegistry';
import { EnemyBars } from './enemyBars';
import { ImpactPool } from './impactPool';
import { ParticlePool } from './particles';
import { ShadowCoreVFX } from './shadowCoreVFX';
import { SlashRibbonPool } from './slashRibbonPool';
import { TelegraphPool } from './telegraphPool';

export class Effects {
  readonly slashes: SlashRibbonPool;
  readonly particles: ParticlePool;
  readonly impacts: ImpactPool;
  readonly telegraphs: TelegraphPool;
  readonly cores: ShadowCoreVFX;
  readonly bars: EnemyBars;

  constructor(scene: Scene, scope: DisposalScope) {
    this.slashes = new SlashRibbonPool(scope);
    this.particles = new ParticlePool(scope);
    this.impacts = new ImpactPool(scope);
    this.telegraphs = new TelegraphPool(scope);
    this.cores = new ShadowCoreVFX(scope);
    this.bars = new EnemyBars(scope);
    scene.add(this.slashes.group, this.particles.mesh, this.impacts.group, this.telegraphs.group, this.cores.group, this.bars.mesh);
  }

  update(dt: number, camera: Camera): void {
    this.slashes.update(dt);
    this.particles.update(dt);
    this.impacts.update(dt, camera);
    this.telegraphs.update(dt);
    this.cores.update(dt, camera);
  }

  clear(): void {
    this.telegraphs.clear();
    this.cores.clear();
  }

  /** Blade contact: a star flash plus sparks thrown along the swing. */
  hit(at: Vector3, color: string, power: number, dir?: Vector3): void {
    this.impacts.spawn('star', at, 1.0 + power * 1.3, color, 0.14 + power * 0.08);
    this.particles.emit({ at, count: Math.round(8 + power * 14), color, speed: 5 + power * 5, life: 0.34, size: 0.05, stretch: 1.5, drag: 5, gravity: 6, dir, cone: 0.65, power: 3 });
  }

  parry(at: Vector3): void {
    this.impacts.spawn('star', at, 2.7, '#ffc55e', 0.24);
    this.impacts.spawn('wave', at, 4.2, '#ffc861', 0.5);
    this.particles.emit({ at, count: 46, color: '#ffc55e', speed: 13, life: 0.55, size: 0.05, stretch: 2.4, drag: 4.5, gravity: 9, spread: 0.25, power: 2.2 });
  }

  shatter(at: Vector3, color: string): void {
    this.impacts.spawn('star', at, 1.8, color, 0.28);
    this.impacts.spawn('wave', at, 3.4, color, 0.55);
    this.particles.emit({ at, count: 40, color, speed: 8, life: 0.9, size: 0.065, stretch: 1.1, drag: 2.6, gravity: 8, spread: 0.3, power: 1.8 });
  }

  /** Dark motes streaming off something that is dissolving or arriving. */
  smoke(at: Vector3, color: string, count: number, spread = 0.5): void {
    this.particles.emit({ at, count, color, speed: 1.1, life: 1.1, size: 0.07, stretch: 0.7, drag: 1.4, gravity: -1.8, spread, power: 1.7 });
  }

  dust(at: Vector3, color: string, count = 18): void {
    this.particles.emit({ at, count, color, speed: 5.5, life: 0.5, size: 0.06, stretch: 1.6, drag: 4, gravity: 3, spread: 0.3, up: 0.25, power: 1.4 });
  }
}
