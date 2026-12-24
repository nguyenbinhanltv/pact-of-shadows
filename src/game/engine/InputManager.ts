export type Action = 'attack' | 'dodge' | 'guard' | 'skill' | 'summon' | 'slot1' | 'slot2' | 'slot3' | 'lock';

const KEYS: Record<string, Action> = {
  KeyJ: 'attack',
  Space: 'dodge',
  ShiftLeft: 'dodge',
  ShiftRight: 'dodge',
  KeyF: 'guard',
  KeyK: 'skill',
  KeyE: 'skill',
  KeyL: 'summon',
  KeyR: 'summon',
  Digit1: 'slot1',
  Digit2: 'slot2',
  Digit3: 'slot3',
  KeyQ: 'lock',
  Tab: 'lock',
};

const MOVE_KEYS: Record<string, readonly [number, number]> = {
  KeyW: [0, 1],
  KeyS: [0, -1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
};

const LOOK_KEYS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Seconds an early press stays valid. */
const BUFFER = 0.22;

/** Input a script can drive, used by the debug API and the automated playthrough. */
export interface VirtualInput {
  moveX?: number;
  moveY?: number;
  press?: Action[];
  hold?: Action[];
}

export class InputManager {
  lookX = 0;
  lookY = 0;
  /** Gameplay input is ignored while menus are open. */
  enabled = false;

  private readonly down = new Set<string>();
  private readonly held = new Map<Action, number>();
  private readonly pressed = new Map<Action, number>();
  private virtual: VirtualInput | null = null;
  private clock = 0;
  private readonly abort = new AbortController();

  constructor(private readonly canvas: HTMLElement) {
    const opts = { signal: this.abort.signal };
    window.addEventListener('keydown', this.onKeyDown, opts);
    window.addEventListener('keyup', this.onKeyUp, opts);
    window.addEventListener('blur', () => this.releaseAll(), opts);
    canvas.addEventListener('mousedown', this.onMouseDown, opts);
    window.addEventListener('mouseup', this.onMouseUp, opts);
    window.addEventListener('mousemove', this.onMouseMove, opts);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opts);
  }

  dispose(): void {
    this.abort.abort();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  setVirtual(v: VirtualInput | null): void {
    this.virtual = v;
    for (const a of v?.press ?? []) this.pressed.set(a, this.clock);
  }

  tick(realDt: number): void {
    this.clock += realDt;
  }

  /** Camera-relative stick: x right, y forward, length at most 1. */
  move(): { x: number; y: number } {
    let x = this.virtual?.moveX ?? 0;
    let y = this.virtual?.moveY ?? 0;
    if (this.enabled) {
      for (const [code, [dx, dy]] of Object.entries(MOVE_KEYS)) {
        if (this.down.has(code)) {
          x += dx;
          y += dy;
        }
      }
    }
    const len = Math.hypot(x, y);
    return len > 1 ? { x: x / len, y: y / len } : { x, y };
  }

  /** Mouse and arrow-key look since the last call. */
  takeLook(realDt: number): { x: number; y: number } {
    let x = this.lookX;
    let y = this.lookY;
    this.lookX = 0;
    this.lookY = 0;
    if (this.enabled) {
      for (const [code, [dx, dy]] of Object.entries(LOOK_KEYS)) {
        if (this.down.has(code)) {
          x += dx * realDt * 2.4;
          y += dy * realDt * 1.6;
        }
      }
    }
    return { x, y };
  }

  isHeld(a: Action): boolean {
    return (this.held.get(a) ?? 0) > 0 || (this.virtual?.hold?.includes(a) ?? false);
  }

  peek(a: Action, buffer = BUFFER): boolean {
    const t = this.pressed.get(a);
    return t !== undefined && this.clock - t <= buffer;
  }

  /** True once per press, while the press is still inside the buffer. */
  consume(a: Action, buffer = BUFFER): boolean {
    if (!this.peek(a, buffer)) return false;
    this.pressed.delete(a);
    return true;
  }

  clear(): void {
    this.pressed.clear();
  }

  requestPointerLock(): void {
    // Denied in some embeds and in headless browsers; arrow keys and soft lock still work.
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch(() => undefined);
    } catch {
      /* pointer lock unavailable */
    }
  }

  releasePointerLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private releaseAll(): void {
    this.down.clear();
    this.held.clear();
  }

  private begin(a: Action): void {
    this.held.set(a, (this.held.get(a) ?? 0) + 1);
    this.pressed.set(a, this.clock);
  }

  private end(a: Action): void {
    this.held.set(a, Math.max(0, (this.held.get(a) ?? 0) - 1));
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    const action = KEYS[e.code];
    if (action || e.code in LOOK_KEYS) e.preventDefault();
    if (e.repeat || this.down.has(e.code)) return;
    this.down.add(e.code);
    if (action) this.begin(action);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (!this.down.delete(e.code)) return;
    const action = KEYS[e.code];
    if (action) this.end(action);
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (document.pointerLockElement !== this.canvas) this.requestPointerLock();
    if (e.button === 0) this.begin('attack');
    if (e.button === 2) this.begin('guard');
    if (e.button === 1) this.begin('lock');
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.end('attack');
    if (e.button === 2) this.end('guard');
    if (e.button === 1) this.end('lock');
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled || document.pointerLockElement !== this.canvas) return;
    this.lookX += e.movementX * 0.0024;
    this.lookY += e.movementY * 0.0020;
  };
}
