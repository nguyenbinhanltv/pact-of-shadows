/** Small synthesised sound kit. No audio files; every cue is an oscillator or filtered noise. */
export type Cue = 'swing' | 'heavy' | 'hit' | 'crit' | 'dash' | 'perfect' | 'parry' | 'block' | 'warn' | 'danger' | 'break' | 'tether' | 'extract' | 'summon' | 'overload' | 'hurt' | 'collect' | 'clear' | 'ui' | 'roar';

export class Sfx {
  muted = false;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private drone: { stop(): void } | null = null;

  /** Browsers only allow audio after a user gesture, so this is called from the start button. */
  unlock(): void {
    if (this.ctx) return;
    try {
      this.ctx = new AudioContext();
    } catch {
      return; // no audio device
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, len);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startDrone();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  dispose(): void {
    this.drone?.stop();
    void this.ctx?.close();
    this.ctx = null;
  }

  play(cue: Cue): void {
    if (!this.ctx || this.muted) return;
    const v = 0.92 + Math.random() * 0.16;
    switch (cue) {
      case 'swing': this.hiss(0.14, 2600 * v, 700, 0.20, 1.2); break;
      case 'heavy': this.hiss(0.26, 1500 * v, 240, 0.34, 0.9); break;
      case 'hit': this.hiss(0.07, 3800, 900, 0.36, 0.7); this.tone('triangle', 190 * v, 70, 0.12, 0.42); break;
      case 'crit': this.hiss(0.12, 5200, 700, 0.5, 0.6); this.tone('square', 150 * v, 42, 0.24, 0.34); break;
      case 'dash': this.hiss(0.24, 700, 3600, 0.26, 1.4); break;
      case 'perfect': this.tone('sine', 1320, 330, 0.7, 0.26); this.tone('sine', 1980, 495, 0.6, 0.14); this.hiss(0.5, 5200, 260, 0.2, 2); break;
      case 'parry': for (const f of [2093, 2794, 3951]) this.tone('triangle', f * v, f * 0.985, 0.5, 0.17); this.hiss(0.09, 7200, 2200, 0.5, 0.5); this.tone('sine', 110, 40, 0.3, 0.5); break;
      case 'block': this.tone('square', 320 * v, 180, 0.09, 0.18); this.hiss(0.07, 2200, 900, 0.3, 0.8); break;
      case 'warn': this.tone('sine', 1760, 1760, 0.14, 0.13); this.tone('sine', 2637, 2637, 0.12, 0.08); break;
      case 'danger': this.tone('sawtooth', 220, 440, 0.24, 0.10); this.tone('sawtooth', 233, 466, 0.24, 0.10); break;
      case 'break': for (let i = 0; i < 5; i++) this.tone('triangle', 900 + i * 420, 300 + i * 90, 0.3 + i * 0.05, 0.13, i * 0.024); this.hiss(0.4, 6000, 300, 0.45, 0.6); break;
      case 'tether': this.tone('sawtooth', 70, 210, 0.55, 0.13); this.hiss(0.5, 400, 2400, 0.16, 5); break;
      case 'extract': this.tone('sine', 78, 28, 0.9, 0.7); this.hiss(0.55, 6400, 180, 0.5, 0.7); for (const f of [523, 784, 1047]) this.tone('triangle', f, f * 1.01, 0.9, 0.12, 0.06); break;
      case 'summon': this.tone('sawtooth', 110, 55, 0.6, 0.18); this.hiss(0.6, 300, 1900, 0.28, 3); break;
      case 'overload': for (const f of [55, 82.4, 110]) this.tone('sawtooth', f, f * 0.5, 1.3, 0.2); this.hiss(1, 200, 5200, 0.4, 1.2); break;
      case 'hurt': this.tone('sawtooth', 170, 58, 0.24, 0.32); this.hiss(0.14, 1200, 260, 0.4, 0.8); break;
      case 'collect': this.tone('sine', 659, 988, 0.18, 0.18); this.tone('sine', 988, 1319, 0.3, 0.13, 0.08); break;
      case 'clear': [392, 523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.9, 0.13, i * 0.09)); break;
      case 'ui': this.tone('sine', 880, 1175, 0.07, 0.09); break;
      case 'roar': this.tone('sawtooth', 92, 36, 1.3, 0.45); this.hiss(1.2, 900, 130, 0.55, 0.8); break;
    }
  }

  private tone(type: OscillatorType, from: number, to: number, len: number, gain: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  private hiss(len: number, from: number, to: number, gain: number, q: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t, Math.random() * 0.5);
    s.stop(t + len + 0.02);
  }

  private startDrone(): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 210;
    g.gain.value = 0.085;
    const nodes = [55, 55.35, 82.5, 110.4].map((hz) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz;
      o.connect(f);
      o.start();
      return o;
    });
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = 0.07;
    lg.gain.value = 90;
    lfo.connect(lg).connect(f.frequency);
    lfo.start();
    f.connect(g).connect(this.master!);
    this.drone = { stop: () => [...nodes, lfo].forEach((o) => o.stop()) };
  }
}
