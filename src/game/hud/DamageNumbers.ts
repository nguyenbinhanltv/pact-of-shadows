/** Pooled floating combat text. Plain DOM nodes moved by the game loop, never by React. */
import { type Camera, Vector3 } from 'three';

const SIZE = 28;

export type NumberStyle = 'hit' | 'crit' | 'hurt' | 'heal' | 'word' | 'burn';

interface Item {
  el: HTMLSpanElement;
  world: Vector3;
  age: number;
  life: number;
  dx: number;
}

export class DamageNumbers {
  private readonly items: Item[] = [];
  private next = 0;
  private readonly v = new Vector3();

  constructor(private readonly host: HTMLElement) {
    for (let i = 0; i < SIZE; i++) {
      const el = document.createElement('span');
      el.className = 'dmg';
      el.style.opacity = '0';
      host.append(el);
      this.items.push({ el, world: new Vector3(), age: 1, life: 0, dx: 0 });
    }
  }

  spawn(text: string, at: Vector3, style: NumberStyle, color?: string): void {
    const it = this.items[this.next]!;
    this.next = (this.next + 1) % SIZE;
    it.world.copy(at);
    it.age = 0;
    it.life = style === 'word' ? 1.05 : 0.75;
    it.dx = style === 'word' ? 0 : (Math.random() - 0.5) * 70;
    it.el.textContent = text;
    it.el.className = `dmg dmg-${style}`;
    it.el.style.color = color ? `color-mix(in srgb, ${color} 58%, white)` : '';
  }

  update(dt: number, camera: Camera, width: number, height: number): void {
    for (const it of this.items) {
      if (it.age >= it.life) continue;
      it.age += dt;
      if (it.age >= it.life) {
        it.el.style.opacity = '0';
        continue;
      }
      const k = it.age / it.life;
      this.v.copy(it.world).project(camera);
      const hidden = this.v.z > 1;
      const x = (this.v.x * 0.5 + 0.5) * width + it.dx * k;
      const y = (-this.v.y * 0.5 + 0.5) * height - 54 * (1 - (1 - k) ** 3);
      const pop = k < 0.14 ? 1.55 - (k / 0.14) * 0.55 : 1;
      it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
      it.el.style.opacity = hidden ? '0' : String(Math.min(1, (1 - k) * 2.6).toFixed(2));
    }
  }

  dispose(): void {
    for (const it of this.items) it.el.remove();
    this.host.replaceChildren();
  }
}
