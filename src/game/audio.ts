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
  private verb!: GainNode;
  /** consecutive hits climb in pitch */
  private combo = 0;
  private comboAt = 0;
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
      // a compressor glues the layers together and lets the punchy parts hit harder without clipping
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.18;
      this.master.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // short generated room reverb for big moments (explosions, kills, supers)
      const irLen = Math.floor(this.ctx.sampleRate * 0.9);
      const ir = this.ctx.createBuffer(2, irLen, this.ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const ch = ir.getChannelData(c);
        for (let i = 0; i < irLen; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3);
      }
      const verb = this.ctx.createConvolver();
      verb.buffer = ir;
      this.verb = this.ctx.createGain();
      this.verb.gain.value = 1;
      this.verb.connect(verb).connect(this.master);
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

  private env(ctx: AudioContext, vol: number, t: number, dur: number, wet = 0): GainNode {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.master);
    if (wet > 0) {
      const w = ctx.createGain();
      w.gain.value = wet;
      g.connect(w).connect(this.verb);
    }
    return g;
  }

  private tone(type: OscillatorType, f0: number, f1: number, vol: number, dur: number, delay = 0, wet = 0): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(this.env(ctx, vol, t, dur, wet));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hiss(filter: BiquadFilterType, f0: number, f1: number, vol: number, dur: number, delay = 0, wet = 0): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = filter === 'bandpass' ? 1.2 : 0.7;
    src.connect(f).connect(this.env(ctx, vol, t, dur, wet));
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  /** Layered gunshot: crack + body + low thump, with a twist per weapon. */
  shot(pitch: number, vol: number, id = ''): void {
    if (vol < 0.03) return;
    if (id === 'water') {
      // bubbly 'bloop' instead of a bang
      this.tone('sine', 380 + Math.random() * 80, 1100, 0.32 * vol, 0.08);
      this.hiss('bandpass', 1800, 600, 0.12 * vol, 0.06);
      return;
    }
    if (id === 'crossbow') {
      this.tone('triangle', 260, 170, 0.35 * vol, 0.2);
      this.tone('square', 520, 340, 0.06 * vol, 0.12);
      this.hiss('highpass', 4000, 1500, 0.2 * vol, 0.08);
      return;
    }
    this.hiss('highpass', 6000, 2600, 0.3 * vol, 0.025);
    this.hiss('lowpass', 3600 * pitch, 220, 0.55 * vol, 0.1 + 0.1 / pitch);
    this.tone('sine', 150 * pitch, 42, 0.65 * vol, 0.08 + 0.05 / pitch);
    if (id === 'sniper') {
      this.hiss('bandpass', 1400, 250, 0.3 * vol, 0.45, 0.02, 0.5);
      this.tone('triangle', 95, 30, 0.45 * vol, 0.35);
    } else if (id === 'shotgun') {
      this.hiss('lowpass', 1000, 70, 0.55 * vol, 0.28);
      // pump 'chk-chk'
      this.hiss('highpass', 2600, 2000, 0.16 * vol, 0.03, 0.34);
      this.hiss('highpass', 3200, 2400, 0.18 * vol, 0.03, 0.42);
    } else if (id === 'rocket') {
      this.hiss('bandpass', 400, 1800, 0.35 * vol, 0.4);
    }
  }

  /** Crisp hit tick that climbs in pitch while you keep landing hits. */
  hit(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.combo = now - this.comboAt < 0.45 ? Math.min(this.combo + 1, 12) : 0;
    this.comboAt = now;
    const f = 1150 * Math.pow(2, this.combo / 12);
    this.tone('sine', f, f * 0.92, 0.12, 0.07);
    this.hiss('highpass', 7000, 5000, 0.08, 0.015);
    this.sample('hit', 0.22);
  }

  /** Metallic 'ding' for dead-centre hits. */
  crit(): void {
    this.tone('sine', 2093, 2080, 0.1, 0.32, 0, 0.3);
    this.tone('sine', 3136, 3120, 0.06, 0.24, 0.01, 0.3);
    this.tone('triangle', 1046, 1040, 0.05, 0.12);
    this.sample('hit', 0.3);
  }

  /** Punch + bright chime; the chime climbs with multi-kills. */
  kill(level = 1): void {
    this.tone('sine', 170, 45, 0.4, 0.2);
    this.hiss('lowpass', 1600, 120, 0.22, 0.16);
    const base = 784 * Math.pow(2, ((Math.min(level, 5) - 1) * 2) / 12);
    this.tone('triangle', base, base, 0.13, 0.18, 0.03, 0.25);
    this.tone('triangle', base * 1.5, base * 1.5, 0.13, 0.32, 0.1, 0.35);
    this.sample('kill', 0.16, 0);
  }

  /** Short neutral notice for banners. */
  chime(): void {
    this.tone('triangle', 988, 988, 0.1, 0.14, 0, 0.2);
    this.tone('triangle', 1319, 1319, 0.1, 0.22, 0.07, 0.25);
  }

  hurt(): void {
    this.tone('sine', 140, 60, 0.3, 0.14);
    if (!this.sample('hurt', 0.4)) this.tone('sawtooth', 220, 80, 0.16, 0.16);
  }

  death(vol: number, big = false): void {
    if (vol < 0.03) return;
    if (big) this.boom(vol);
    // soft thud + short cartoon 'pop'
    this.sample('pop', 0.35 * vol, 0.1);
    this.tone('sine', 620, 160, 0.09 * vol, 0.14);
    this.hiss('bandpass', 2400, 700, 0.07 * vol, 0.1);
  }

  /** Deep layered explosion with a little room. */
  boom(vol: number): void {
    if (vol < 0.03) return;
    vol = Math.min(1, vol);
    this.sample('boom', 0.55 * vol, 0.12);
    this.tone('sine', 120, 26, 0.8 * vol, 0.6);
    this.hiss('lowpass', 2600, 80, 0.6 * vol, 0.75, 0, 0.4);
    this.hiss('bandpass', 3200, 700, 0.14 * vol, 0.3, 0.05);
  }

  wallHit(vol: number): void {
    if (vol > 0.05) this.sample('wall', 0.35 * vol, 0.2);
  }

  step(): void {
    this.sample('step', 0.22, 0.12);
  }

  /** Cartoon spring for jump pads. */
  jump(): void {
    this.tone('sine', 180, 760, 0.3, 0.24);
    this.tone('triangle', 360, 1500, 0.08, 0.2, 0.02);
    this.hiss('bandpass', 600, 2400, 0.1, 0.2);
  }

  land(): void {
    this.tone('sine', 150, 55, 0.35, 0.14);
    this.hiss('lowpass', 900, 90, 0.18, 0.12);
  }

  /** Pin click + whoosh. */
  grenadeThrow(): void {
    this.tone('square', 2800, 2500, 0.05, 0.03);
    this.hiss('bandpass', 500, 2400, 0.16, 0.24, 0.03);
  }

  superReady(): void {
    [784, 988, 1175, 1568].forEach((f, i) => this.tone('triangle', f, f, 0.09, 0.2, i * 0.055, 0.3));
  }

  /** Big 'whoomp' when a super fires. */
  superUse(): void {
    this.hiss('lowpass', 300, 5000, 0.3, 0.3, 0, 0.3);
    this.tone('sawtooth', 110, 440, 0.12, 0.3, 0, 0.2);
    this.tone('sine', 90, 30, 0.6, 0.45, 0.12);
    [523, 659, 784].forEach((f) => this.tone('square', f, f, 0.04, 0.4, 0.12, 0.4));
  }

  shieldBreak(): void {
    this.hiss('highpass', 4000, 9000, 0.22, 0.28);
    this.tone('sine', 2800, 1800, 0.08, 0.2);
    this.tone('sine', 3700, 2400, 0.06, 0.24, 0.03);
  }

  pickup(kind: 'health' | 'money' | 'intel' | 'grenade' | 'shield' | 'armor' | 'power'): void {
    if (kind === 'power') {
      // rising power-up arpeggio
      [523, 659, 784, 1047].forEach((f, i) => this.tone('square', f, f, 0.07, 0.08, i * 0.045, 0.25));
      this.tone('sine', 180, 360, 0.25, 0.14);
      return;
    }
    if (kind === 'grenade') {
      this.tone('triangle', 2400, 2300, 0.1, 0.08);
      this.tone('triangle', 3200, 3100, 0.1, 0.1, 0.07);
      return;
    }
    if (kind === 'shield') {
      [660, 880, 1320, 1760].forEach((f, i) => this.tone('sine', f, f * 1.01, 0.1, 0.25, i * 0.05, 0.4));
      this.hiss('highpass', 5000, 9000, 0.06, 0.35);
      return;
    }
    if (kind === 'armor') {
      this.hiss('bandpass', 1600, 900, 0.2, 0.09);
      this.hiss('bandpass', 1800, 1000, 0.2, 0.09, 0.1);
      this.tone('sine', 200, 90, 0.3, 0.12, 0.1);
      return;
    }
    if (!this.sample(kind, 0.35, 0)) this.kill();
  }

  /** Flag events: you grab it, yours gets stolen, a capture, a return. */
  flag(kind: 'grab' | 'stolen' | 'capture' | 'lost' | 'return'): void {
    if (kind === 'grab') [523, 659, 784, 1047].forEach((f, i) => this.tone('square', f, f, 0.06, 0.16, i * 0.06, 0.2));
    else if (kind === 'stolen') for (let i = 0; i < 3; i++) {
      this.tone('square', 880, 880, 0.05, 0.12, i * 0.26);
      this.tone('square', 660, 660, 0.05, 0.12, i * 0.26 + 0.13);
    } else if (kind === 'capture') {
      this.boom(0.5);
      [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.5, i * 0.08, 0.5));
      [1047, 1319, 1568].forEach((f) => this.tone('square', f, f, 0.04, 0.7, 0.45, 0.5));
    } else if (kind === 'lost') [523, 415, 330].forEach((f, i) => this.tone('triangle', f, f * 0.97, 0.15, 0.3, i * 0.13, 0.3));
    else [1047, 784].forEach((f, i) => this.tone('triangle', f, f, 0.12, 0.2, i * 0.08, 0.3));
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

  /** weapon swap: metallic clack */
  swap(): void {
    this.hiss('bandpass', 2600, 1800, 0.06, 0.12);
    this.tone('square', 220, 160, 0.04, 0.05);
    this.tone('triangle', 900, 700, 0.05, 0.06, 0.06);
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
