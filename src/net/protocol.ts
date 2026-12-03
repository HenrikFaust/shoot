/**
 * Messages between the host (who runs the real match) and the friends who joined.
 * The host simulates everything; friends move their own hero themselves (no input lag)
 * and send shots and actions, the host sends back the world 20 times a second plus events.
 */
import type { Look } from '../game/looks';

/** one character of a friends match, in the same order on every device */
export interface RosterEntry {
  name: string;
  team: 0 | 1;
  /** a real person (host or friend); otherwise a bot */
  human: boolean;
  /** party member id of the person playing it */
  peer?: string;
  look?: Look;
  weapon: string;
  secondary?: string;
}

/**
 * per character: x, z, facing, height, alive, hp, maxHp, armor, shield hp, shield seconds left,
 * weapon id, kills, deaths, damage dealt, super charge, grenades, life, respawn in, power, slowed seconds
 */
export type ActorSnap = [number, number, number, number, number, number, number, number, number, number,
  string, number, number, number, number, number, number, number, number, number];

export interface Snapshot {
  t: 'snap';
  time: number;
  scores: [number, number];
  left: number;
  actors: ActorSnap[];
  /** pickup active flags */
  pk: string;
  mode?: unknown;
}

/** friend -> host, many times a second */
export interface InputState {
  t: 'in';
  x: number;
  z: number;
  f: number;
  vx: number;
  vz: number;
  y: number;
  /** which life this is for: the host ignores input from before a respawn */
  l: number;
}

export type GameMsg =
  | Snapshot
  | InputState
  // a volley of bullets (all pellets); `a` = shooter index (host -> friends only)
  | { t: 'shot'; a?: number; x: number; z: number; an: number[]; w: string }
  | { t: 'super'; a?: number; f: number }
  | { t: 'gren'; x: number; z: number }
  | { t: 'swap'; s: number }
  // a friend left the match (a bot takes over their hero)
  | { t: 'quit' }
  | { t: 'lob'; a: number; x: number; z: number; s: number; r: number; c: boolean }
  | { t: 'boom'; x: number; z: number; r: number; c: number }
  | { t: 'crate'; x: number; z: number }
  | { t: 'hit'; v: number; by: number; n: number; c: boolean; dx: number; dz: number; s: boolean }
  | { t: 'kill'; v: number; by: number; w: string }
  | { t: 'pick'; i: number; a: number }
  | { t: 'say'; title: string; sub: string; sound: string }
  | { t: 'end'; w: -1 | 0 | 1 }
  // you captured a flag (counts for your quests)
  | { t: 'cap' };

/** What a running match needs from the party connection. */
export interface NetPort {
  readonly role: 'host' | 'client';
  /** host: to everyone, or one friend (`to`), optionally leaving one out (`except`); friend: to the host */
  send(msg: GameMsg, o?: { to?: string; except?: string; fast?: boolean }): void;
}
