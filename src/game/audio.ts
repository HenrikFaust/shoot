import { Music } from './music';

/** Kenney CC0 samples in public/sfx (see LICENSE-kenney.txt). */
const SAMPLES: Record<string, string[]> = {
  hit: ['impactPunch_medium_000', 'impactPunch_medium_001', 'impactPunch_medium_002'],
  hurt: ['impactPunch_heavy_000', 'impactPunch_heavy_001'],
  wall: ['impactGeneric_light_000', 'impactGeneric_light_001', 'impactGeneric_light_002'],
  step: ['footstep_concrete_000', 'footstep_concrete_001', 'footstep_concrete_002', 'footstep_concrete_003'],
  pop: ['impactSoft_medium_000', 'impactSoft_medium_001', 'impactSoft_medium_002'],
  boom: ['lowFrequency_explosion_000'],
  kill: ['confirmation_001'],
  buy: ['confirmation_002'],
  click: ['click_001', 'click_002'],
  select: ['tick_001', 'tick_002'],
  back: ['back_002', 'back_003'],
  reload: ['switch_003', 'switch_005'],
  reloadDone: ['toggle_001', 'toggle_002'],
  health: ['maximize_006'],
  money: ['maximize_008'],
  intel: ['select_006'],
  error: ['error_004'],
};

/** Synthesized shots plus Kenney samples for everything else (falls back to synth). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loading = false;
  private master!: GainNode;
  private noise!: AudioBuffer;
  muted = false;
  readonly music = new Music();
  private sfxVolume = 0.8;

  setVolume(v: number): void {
    this.sfxVolume = v;
    if (this.master) this.master.gain.value = 0.5 * v;
  }

  /** Must be called from a user gesture (click / tap). */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5 * this.sfxVolume;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    void this.ctx.resume();
    this.music.attach(this.ctx, this.noise);
    if (!this.loading) {
      this.loading = true;
      void this.loadSamples(this.ctx);
    }
  }

  private async loadSamples(ctx: AudioContext): Promise<void> {
    const names = [...new Set(Object.values(SAMPLES).flat())];
    await Promise.all(names.map(async (n) => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}sfx/${n}.ogg`);
        if (!res.ok) return;
        this.buffers.set(n, await ctx.decodeAudioData(await res.arrayBuffer()));
      } catch {
        /* browser can't decode ogg: synth fallback stays */
      }
    }));
  }

  /** Plays a random variant of a sample group; false if not available. */
  private sample(group: string, vol: number, rateJitter = 0.08): boolean {
    const ctx = this.ready();
    if (!ctx) return false;
    const list = SAMPLES[group].map((n) => this.buffers.get(n)).filter((b): b is AudioBuffer => !!b);
    if (!list.length) return false;
    const src = ctx.createBufferSource();
    src.buffer = list[(Math.random() * list.length) | 0];
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * rateJitter;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(g).connect(this.master);
    src.start();
    return true;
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
    this.tone('square', 1400, 900, 0.05, 0.05);
    this.sample('hit', 0.35);
  }

  /** bright double ping for dead-centre hits */
  crit(): void {
    this.tone('square', 1800, 1500, 0.06, 0.05);
    this.tone('triangle', 2400, 2200, 0.05, 0.06, 0.04);
    this.sample('hit', 0.4);
  }

  kill(): void {
    if (!this.sample('kill', 0.3, 0)) {
      this.tone('sine', 880, 880, 0.22, 0.12);
      this.tone('sine', 1320, 1320, 0.22, 0.18, 0.07);
    }
  }

  hurt(): void {
    if (!this.sample('hurt', 0.45)) this.tone('sawtooth', 220, 80, 0.16, 0.16);
  }

  death(vol: number, big = false): void {
    if (vol < 0.03) return;
    if (big) this.sample('boom', 0.5 * vol);
    // soft thud + short cartoon 'pop' instead of a crunchy explosion
    this.sample('pop', 0.35 * vol, 0.1);
    this.tone('sine', 520, 180, 0.07 * vol, 0.12);
  }

  wallHit(vol: number): void {
    if (vol > 0.05) this.sample('wall', 0.35 * vol, 0.2);
  }

  step(): void {
    this.sample('step', 0.22, 0.12);
  }

  pickup(kind: 'health' | 'money' | 'intel'): void {
    if (!this.sample(kind, 0.35, 0)) this.kill();
  }

  reload(): void {
    if (!this.sample('reload', 0.6, 0)) this.hiss('highpass', 2500, 4000, 0.18, 0.04);
  }

  reloadDone(): void {
    if (!this.sample('reloadDone', 0.6, 0)) {
      this.hiss('highpass', 1800, 3000, 0.25, 0.05);
      this.tone('square', 500, 300, 0.05, 0.04, 0.05);
    }
  }

  ui(): void {
    if (!this.sample('click', 0.25, 0)) this.tone('triangle', 600, 900, 0.06, 0.07);
  }

  select(): void {
    if (!this.sample('select', 0.2, 0)) this.ui();
  }

  back(): void {
    if (!this.sample('back', 0.25, 0)) this.ui();
  }

  buy(): void {
    if (!this.sample('buy', 0.35, 0)) this.win();
  }

  /** Rising fanfare, higher for bigger multi-kills. */
  streak(level: number): void {
    const base = 520 + level * 60;
    [0, 4, 7, 12].forEach((s, i) => this.tone('square', base * Math.pow(2, s / 12), base * Math.pow(2, s / 12), 0.07, 0.12, i * 0.06));
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.25, i * 0.11));
  }

  lose(): void {
    [392, 330, 262].forEach((f, i) => this.tone('triangle', f, f * 0.98, 0.18, 0.3, i * 0.15));
  }
}
