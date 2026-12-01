import type { Actor } from '../actor';

/** Shared shape for all game modes, so new ones can plug into Game. */
export interface GameMode {
  readonly name: string;
  readonly goalText: string;
  readonly limit: number;
  scores: [number, number];
  timeLeft: number;
  onKill(by: Actor, victim: Actor): void;
  update(dt: number): void;
  readonly over: boolean;
  /** 0 = blue, 1 = red, -1 = draw */
  winner(): -1 | 0 | 1;
}

export class TeamDeathmatch implements GameMode {
  readonly name = 'Team-Deathmatch';
  readonly limit = 30;
  readonly goalText = `Erstes Team mit ${this.limit} Kills`;
  scores: [number, number] = [0, 0];
  timeLeft = 300;

  onKill(by: Actor, victim: Actor): void {
    if (by.team !== victim.team) this.scores[by.team]++;
  }

  update(dt: number): void {
    this.timeLeft = Math.max(0, this.timeLeft - dt);
  }

  get over(): boolean {
    return this.scores[0] >= this.limit || this.scores[1] >= this.limit || this.timeLeft <= 0;
  }

  winner(): -1 | 0 | 1 {
    if (this.scores[0] === this.scores[1]) return -1;
    return this.scores[0] > this.scores[1] ? 0 : 1;
  }
}
