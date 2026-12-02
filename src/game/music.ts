/**
 * Procedural lo-fi / island-chill music.
 * Soft 7th-chord pads, an electric-piano comp, a round sine bass, sparse
 * marimba-like melody (new phrase every 8 bars) and quiet brushed drums.
 * Everything runs through a warm low-pass and a gentle echo so nothing pokes out.
 */
type Mood = 'menu' | 'battle' | 'off';

const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// two progressions that take turns, so the loop is 16 bars long before it repeats
// [bass root, chord tones]
const PROGS: [number, number[]][][] = [
  // Fmaj7 – Em7 – Dm7 – Cmaj7
  [
    [41, [57, 60, 64, 65]],
    [40, [55, 59, 62, 64]],
    [38, [53, 57, 60, 62]],
    [36, [52, 55, 59, 60]],
  ],
  // Am7 – Dm9 – G7sus – Cmaj9
  [
    [45, [55, 60, 64, 67]],
    [38, [53, 57, 60, 64]],
    [43, [53, 57, 60, 62]],
    [36, [55, 59, 62, 64]],
  ],
];
// C major pentatonic, melody range
const PENTA = [64, 67, 69, 72, 74, 76, 79, 81];

export class Music {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private bus!: GainNode;
  private noise!: AudioBuffer;
  private mood: Mood = 'off';
  private step = 0;
  private nextTime = 0;
  private timer = 0;
  private volume = 0.5;
  private phrase: (number | null)[] = [];

  attach(ctx: AudioContext, noise: AudioBuffer): void {
    if (this.ctx) return;
    this.ctx = ctx;
    this.noise = noise;
    this.out = ctx.createGain();
    this.out.gain.value = this.volume * 0.36;
    // warm everything up: low-pass, a soft echo, a gentle compressor
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    lp.Q.value = 0.4;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 3;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    const dlp = ctx.createBiquadFilter();
    dlp.type = 'lowpass';
    dlp.frequency.value = 1400;
    this.bus = ctx.createGain();
    this.bus.connect(lp);
    lp.connect(comp);
    lp.connect(delay);
    delay.connect(dlp).connect(fb).connect(delay);
    dlp.connect(wet).connect(comp);
    comp.connect(this.out);
    this.out.connect(ctx.destination);
    if (this.mood !== 'off') this.start();
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.out) this.out.gain.value = v * 0.36;
  }

  play(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    if (mood === 'off') {
      window.clearInterval(this.timer);
      this.timer = 0;
    } else {
      this.start();
    }
  }

  private start(): void {
    if (!this.ctx || this.timer) return;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || this.mood === 'off') return;
    const bpm = this.mood === 'battle' ? 92 : 76;
    const stepDur = 60 / bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.2) {
      // lazy swing: every second 16th comes a little late
      const swing = this.step % 2 === 1 ? stepDur * 0.2 : 0;
      this.playStep(this.step, this.nextTime + swing, stepDur);
      this.nextTime += stepDur;
      this.step = (this.step + 1) % 256;
    }
  }

  /** A new 8-bar melody: a slow random walk over the pentatonic scale with lots of rests. */
  private newPhrase(): void {
    const p: (number | null)[] = [];
    let i = 2 + Math.floor(Math.random() * 3);
    for (let s = 0; s < 64; s++) {
      const strong = s % 4 === 0, offbeat = s % 4 === 2;
      const chance = strong ? 0.42 : offbeat ? 0.22 : 0;
      // breathe: the 4th and 8th bar of each phrase are mostly empty
      const resting = Math.floor(s / 16) % 2 === 1 && s % 16 > 8;
      if (!resting && Math.random() < chance) {
        i = Math.max(0, Math.min(PENTA.length - 1, i + Math.round((Math.random() - 0.5) * 3)));
        p.push(PENTA[i]);
      } else p.push(null);
    }
    this.phrase = p;
  }

  private playStep(s: number, t: number, d: number): void {
    const bar = Math.floor(s / 16);
    const inBar = s % 16;
    const battle = this.mood === 'battle';
    const prog = PROGS[Math.floor(bar / 4) % 2];
    const [root, tones] = prog[bar % 4];
    if (s % 128 === 0) this.newPhrase();

    // pad: soft detuned chord that swells in over the bar
    if (inBar === 0) for (const n of tones) this.pad(NOTE(n), t, d * 16);

    // electric-piano comp: beat 1 and the "and" of 2, a bit quieter the second time
    if (inBar === 0 || inBar === 6 || (battle && inBar === 11)) {
      const v = inBar === 0 ? 0.05 : 0.035;
      tones.forEach((n, k) => this.keys(NOTE(n), t + k * 0.012, d * 3, v));
    }

    // bass: root, a fifth on the "and" of 3, walking note before the next bar
    if (inBar === 0) this.bass(NOTE(root), t, d * 6, 0.32);
    if (inBar === 10) this.bass(NOTE(root + 7), t, d * 3, 0.22);
    if (battle && inBar === 14) this.bass(NOTE(root + 12), t, d * 2, 0.16);

    // melody (only every other phrase in the menu, so there is space)
    const n = this.phrase[s % 64];
    if (n !== null && n !== undefined && (battle || Math.floor(s / 64) % 2 === 0)) this.marimba(NOTE(n), t, 0.06);

    // drums: soft kick, brushed snare, shaker
    if (inBar === 0 || inBar === 10) this.kick(t, battle ? 0.42 : 0.3);
    if (battle && inBar === 7) this.kick(t, 0.2);
    if (inBar === 4 || inBar === 12) this.hit('bandpass', 2200, t, 0.16, battle ? 0.07 : 0.045);
    if (inBar % 2 === 0) this.hit('highpass', 8000, t, 0.035, (inBar % 4 === 2 ? 0.03 : 0.018) * (battle ? 1.3 : 1));
  }

  private env(t: number, attack: number, dur: number, vol: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.bus);
    return g;
  }

  private osc(type: OscillatorType, f: number, t: number, dur: number, to: AudioNode, detune = 0): void {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.connect(to);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private pad(f: number, t: number, dur: number): void {
    const g = this.env(t, dur * 0.35, dur * 1.1, 0.022);
    this.osc('triangle', f, t, dur * 1.1, g, -7);
    this.osc('triangle', f, t, dur * 1.1, g, 7);
  }

  private keys(f: number, t: number, dur: number, vol: number): void {
    // sine with a faint bell overtone: a mellow Rhodes-like tone
    const g = this.env(t, 0.008, dur, vol);
    this.osc('sine', f, t, dur, g);
    const h = this.env(t, 0.004, dur * 0.4, vol * 0.18);
    this.osc('sine', f * 3, t, dur * 0.4, h);
  }

  private bass(f: number, t: number, dur: number, vol: number): void {
    const g = this.env(t, 0.02, dur, vol);
    this.osc('sine', f, t, dur, g);
    const h = this.env(t, 0.02, dur * 0.5, vol * 0.15);
    this.osc('triangle', f * 2, t, dur * 0.5, h);
  }

  private marimba(f: number, t: number, vol: number): void {
    const g = this.env(t, 0.004, 0.5, vol);
    this.osc('sine', f, t, 0.5, g);
    const h = this.env(t, 0.002, 0.09, vol * 0.5);
    this.osc('sine', f * 4, t, 0.09, h);
  }

  private kick(t: number, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + 0.26);
  }

  private hit(type: BiquadFilterType, freq: number, t: number, dur: number, vol: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = type === 'bandpass' ? 0.7 : 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.bus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}
