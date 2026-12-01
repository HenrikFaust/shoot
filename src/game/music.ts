/**
 * Tiny procedural music: a 4-chord loop with bass, arpeggio and drums.
 * Two moods: a relaxed menu track and a faster battle track.
 */
type Mood = 'menu' | 'battle' | 'off';

const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
// C - G - Am - F, as MIDI root notes and chord tones
const CHORDS = [
  [48, [60, 64, 67]],
  [43, [59, 62, 67]],
  [45, [60, 64, 69]],
  [41, [60, 65, 69]],
] as const;

export class Music {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private mood: Mood = 'off';
  private step = 0;
  private nextTime = 0;
  private timer = 0;
  private volume = 0.5;

  attach(ctx: AudioContext, noise: AudioBuffer): void {
    if (this.ctx) return;
    this.ctx = ctx;
    this.noise = noise;
    this.out = ctx.createGain();
    this.out.gain.value = this.volume * 0.35;
    this.out.connect(ctx.destination);
    if (this.mood !== 'off') this.start();
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.out) this.out.gain.value = v * 0.35;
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
    const bpm = this.mood === 'battle' ? 128 : 100;
    const stepDur = 60 / bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.15) {
      this.playStep(this.step, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step = (this.step + 1) % 64;
    }
  }

  private playStep(s: number, t: number, d: number): void {
    const [root, tones] = CHORDS[Math.floor(s / 16) % 4];
    const inBar = s % 16;
    const battle = this.mood === 'battle';
    // bass on the beat (and off-beats in battle)
    if (inBar % 4 === 0 || (battle && inBar % 4 === 2)) this.tone('triangle', NOTE(root), t, d * 1.8, 0.5);
    // arpeggio
    if (inBar % 2 === 0) this.tone('square', NOTE(tones[(inBar / 2) % 3] + (battle ? 12 : 0)), t, d * 0.9, battle ? 0.07 : 0.05);
    // pad chord at bar start
    if (inBar === 0) for (const n of tones) this.tone('sine', NOTE(n), t, d * 15, 0.06);
    // drums
    if (inBar % 4 === 0) this.kick(t);
    if (battle && (inBar === 4 || inBar === 12)) this.hit('bandpass', 1800, t, 0.12, 0.22);
    if (inBar % 2 === 1 || battle) this.hit('highpass', 7000, t, 0.03, battle ? 0.06 : 0.04);
  }

  private tone(type: OscillatorType, f: number, t: number, dur: number, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private kick(t: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.2);
  }

  private hit(type: BiquadFilterType, freq: number, t: number, dur: number, vol: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}
