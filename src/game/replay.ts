import type { Actor } from './actor';

export interface ShotEv { t: number; x: number; z: number; ang: number; color: number; speed: number; range: number; size: number; owner: number }
export interface BoomEv { t: number; x: number; z: number; r: number; color: number }
export interface KillEv { t: number; by: number; v: number }
export interface BestPlay { by: number; count: number; t0: number; t1: number }
export interface Sample { x: number; z: number; y: number; f: number; alive: boolean }

const HZ = 20;
const STRIDE = 5;

/** Records the whole match cheaply (20 snapshots per second + events) so the best play can be replayed. */
export class Recorder {
  readonly frames: { t: number; d: Float32Array }[] = [];
  readonly shots: ShotEv[] = [];
  readonly booms: BoomEv[] = [];
  readonly kills: KillEv[] = [];
  private nextAt = 0;
  private out: Sample = { x: 0, z: 0, y: 0, f: 0, alive: false };

  record(t: number, actors: Actor[]): void {
    if (t < this.nextAt) return;
    this.nextAt = t + 1 / HZ;
    const d = new Float32Array(actors.length * STRIDE);
    actors.forEach((a, i) => {
      d[i * STRIDE] = a.pos.x;
      d[i * STRIDE + 1] = a.pos.z;
      d[i * STRIDE + 2] = a.facing;
      d[i * STRIDE + 3] = a.alive ? 1 : 0;
      d[i * STRIDE + 4] = a.model.root.position.y;
    });
    this.frames.push({ t, d });
  }

  /** Most kills by one fighter inside 5 seconds (at least two). The player wins ties. */
  bestPlay(player: number): BestPlay | null {
    let best: BestPlay | null = null;
    const by = new Map<number, number[]>();
    for (const k of this.kills) {
      if (k.by < 0 || k.by === k.v) continue;
      if (!by.has(k.by)) by.set(k.by, []);
      by.get(k.by)!.push(k.t);
    }
    for (const [who, ts] of by) {
      for (let i = 0; i < ts.length; i++) {
        let j = i;
        while (j + 1 < ts.length && ts[j + 1] - ts[i] <= 5) j++;
        const count = j - i + 1;
        if (count < 2) continue;
        const better = !best || count > best.count || (count === best.count && who === player && best.by !== player);
        if (better) best = { by: who, count, t0: Math.max(0, ts[i] - 2.6), t1: ts[j] + 1.6 };
      }
    }
    return best;
  }

  /** Interpolated state of actor i at time t, or null if it did not exist yet. */
  sample(t: number, i: number): Sample | null {
    const f = this.frames;
    if (!f.length) return null;
    let lo = 0, hi = f.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (f[mid].t <= t) lo = mid;
      else hi = mid - 1;
    }
    const a = f[lo], b = f[Math.min(f.length - 1, lo + 1)];
    if (i * STRIDE >= a.d.length) return null;
    const k = b === a || i * STRIDE >= b.d.length ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
    const o = this.out, p = i * STRIDE;
    const bd = k > 0 ? b.d : a.d;
    // a respawn teleports: don't slide across the map
    const jump = Math.hypot(bd[p] - a.d[p], bd[p + 1] - a.d[p + 1]) > 4;
    const kk = jump ? 0 : k;
    o.x = a.d[p] + (bd[p] - a.d[p]) * kk;
    o.z = a.d[p + 1] + (bd[p + 1] - a.d[p + 1]) * kk;
    let df = bd[p + 2] - a.d[p + 2];
    df = Math.atan2(Math.sin(df), Math.cos(df));
    o.f = a.d[p + 2] + df * kk;
    o.alive = a.d[p + 3] > 0.5;
    o.y = a.d[p + 4] + (bd[p + 4] - a.d[p + 4]) * kk;
    return o;
  }
}
