/** Tiny synthesized sound effects (no audio files needed). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  muted = false;

  /** Must be called from a user gesture (click / tap). */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    void this.ctx.resume();
  }

  private ready(): AudioContext | null {
    return this.muted || !this.ctx || this.ctx.state !== 'running' ? null : this.ctx;
  }

  private env(ctx: AudioContext, vol: number, t: number, dur: number): GainNode {
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.master);
    return g;
  }

  private tone(type: OscillatorType, f0: number, f1: number, vol: number, dur: number, delay = 0): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(this.env(ctx, vol, t, dur));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hiss(filter: BiquadFilterType, f0: number, f1: number, vol: number, dur: number, delay = 0): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    src.connect(f).connect(this.env(ctx, vol, t, dur));
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  shot(pitch: number, vol: number): void {
    if (vol < 0.03) return;
    this.hiss('lowpass', 3200 * pitch, 260, 0.55 * vol, 0.12 + 0.1 / pitch);
    this.tone('triangle', 170 * pitch, 45, 0.5 * vol, 0.1);
  }

  hit(): void {
    this.tone('square', 1400, 900, 0.08, 0.05);
  }

  kill(): void {
    this.tone('sine', 880, 880, 0.22, 0.12);
    this.tone('sine', 1320, 1320, 0.22, 0.18, 0.07);
  }

  hurt(): void {
    this.tone('sawtooth', 220, 80, 0.16, 0.16);
  }

  death(vol: number): void {
    if (vol < 0.03) return;
    this.hiss('lowpass', 1400, 120, 0.5 * vol, 0.35);
    this.tone('square', 300, 60, 0.12 * vol, 0.25);
  }

  reload(): void {
    this.hiss('highpass', 2500, 4000, 0.18, 0.04);
  }

  reloadDone(): void {
    this.hiss('highpass', 1800, 3000, 0.25, 0.05);
    this.tone('square', 500, 300, 0.05, 0.04, 0.05);
  }

  ui(): void {
    this.tone('triangle', 600, 900, 0.12, 0.07);
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.25, i * 0.11));
  }

  lose(): void {
    [392, 330, 262].forEach((f, i) => this.tone('triangle', f, f * 0.98, 0.18, 0.3, i * 0.15));
  }
}
