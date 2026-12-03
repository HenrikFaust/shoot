/**
 * Account-wide progression: a 30-tier pass, daily quests, weapon skins,
 * emotes and lifetime stats. Lives next to the campaign save.
 */

export interface MatchStats {
  won: boolean;
  kills: number;
  deaths: number;
  crits: number;
  supers: number;
  pickups: number;
  grenadeKills: number;
  captures: number;
  /** id of the weapon the player used most */
  weapon: string;
  mode: string;
}

export interface Quest {
  id: string;
  text: string;
  goal: number;
  progress: number;
  claimed: boolean;
}

export interface Progress {
  name: string;
  xp: number;
  claimed: number[];
  skins: string[];
  emotes: string[];
  /** chosen podium celebration */
  victory?: VictoryId;
  /** weapon id -> equipped skin id */
  weaponSkins: Record<string, string>;
  stats: { matches: number; wins: number; kills: number; deaths: number; crits: number; weaponKills: Record<string, number> };
  quests: { day: string; list: Quest[] };
}

export const XP_PER_TIER = 400;
export const TIERS = 30;

export interface Skin {
  id: string;
  name: string;
  color: number;
  /** glow strength, >0 makes it shine through the bloom pass */
  glow: number;
}

export const SKINS: Skin[] = [
  { id: 'default', name: 'Standard', color: 0xffffff, glow: 0 },
  { id: 'camo', name: 'Jungle Camo', color: 0x7f9a52, glow: 0 },
  { id: 'ice', name: 'Ice', color: 0x9fd8ff, glow: 0.15 },
  { id: 'candy', name: 'Candy', color: 0xff8fcf, glow: 0.1 },
  { id: 'gold', name: 'Gold', color: 0xffc83a, glow: 0.3 },
  { id: 'lava', name: 'Lava', color: 0xff5a1f, glow: 0.8 },
  { id: 'neon', name: 'Neon', color: 0x4dfcff, glow: 1.2 },
  { id: 'diamond', name: 'Diamond', color: 0xd8f6ff, glow: 0.9 },
];

export const EMOTES = [
  { id: 'wave', name: 'Wave', icon: '👋' },
  { id: 'salute', name: 'Salute', icon: '🫡' },
  { id: 'cheer', name: 'Cheer', icon: '🎉' },
  { id: 'dance', name: 'Dance', icon: '🕺' },
  { id: 'spin', name: 'Spin', icon: '🌀' },
  { id: 'flex', name: 'Flex', icon: '💪' },
] as const;
export type EmoteId = (typeof EMOTES)[number]['id'];

/** Celebrations your hero does on the podium after a win; they unlock with pass tiers. */
export const VICTORIES = [
  { id: 'cheer', name: 'Cheer', icon: '🎉', tier: 0 },
  { id: 'bow', name: 'Bow', icon: '🙇', tier: 0 },
  { id: 'pump', name: 'Fist pump', icon: '✊', tier: 3 },
  { id: 'gunspin', name: 'Gun twirl', icon: '🤠', tier: 7 },
  { id: 'floss', name: 'Floss', icon: '🕺', tier: 12 },
  { id: 'backflip', name: 'Backflip', icon: '🤸', tier: 20 },
] as const;
export type VictoryId = (typeof VICTORIES)[number]['id'];

export type Reward =
  | { kind: 'cash'; amount: number }
  | { kind: 'skin'; id: string }
  | { kind: 'emote'; id: EmoteId };

/** What each pass tier gives (tier 1..30). */
export const PASS: Reward[] = Array.from({ length: TIERS }, (_, i): Reward => {
  const t = i + 1;
  const special: Record<number, Reward> = {
    2: { kind: 'emote', id: 'cheer' }, 5: { kind: 'skin', id: 'camo' }, 8: { kind: 'emote', id: 'dance' },
    10: { kind: 'skin', id: 'ice' }, 13: { kind: 'skin', id: 'candy' }, 16: { kind: 'emote', id: 'spin' },
    18: { kind: 'skin', id: 'gold' }, 21: { kind: 'skin', id: 'lava' }, 24: { kind: 'emote', id: 'flex' },
    27: { kind: 'skin', id: 'neon' }, 30: { kind: 'skin', id: 'diamond' },
  };
  return special[t] ?? { kind: 'cash', amount: 50 + Math.floor(t / 5) * 25 };
});

export function rewardName(r: Reward): string {
  if (r.kind === 'cash') return `${r.amount} $`;
  if (r.kind === 'skin') return `${SKINS.find((s) => s.id === r.id)?.name ?? r.id} skin`;
  return `${EMOTES.find((e) => e.id === r.id)?.name ?? r.id} emote`;
}

export function defaultProgress(): Progress {
  return {
    name: 'Player',
    xp: 0,
    claimed: [],
    skins: ['default'],
    emotes: ['wave', 'salute'],
    weaponSkins: {},
    stats: { matches: 0, wins: 0, kills: 0, deaths: 0, crits: 0, weaponKills: {} },
    quests: { day: '', list: [] },
  };
}

export const tierOf = (xp: number) => Math.min(TIERS, Math.floor(xp / XP_PER_TIER));
export const tierProgress = (xp: number) => (tierOf(xp) >= TIERS ? 1 : (xp % XP_PER_TIER) / XP_PER_TIER);

// ------------------------------------------------------------------ daily quests

interface QuestDef {
  id: string;
  text: (n: number) => string;
  goals: number[];
  /** how much a finished match adds */
  count: (s: MatchStats) => number;
}

const QUEST_POOL: QuestDef[] = [
  { id: 'kills', text: (n) => `Get ${n} kills`, goals: [15, 20, 25], count: (s) => s.kills },
  { id: 'wins', text: (n) => `Win ${n} match${n === 1 ? '' : 'es'}`, goals: [2, 3], count: (s) => (s.won ? 1 : 0) },
  { id: 'crits', text: (n) => `Land ${n} crits`, goals: [8, 12], count: (s) => s.crits },
  { id: 'supers', text: (n) => `Use your super ${n} times`, goals: [3, 5], count: (s) => s.supers },
  { id: 'pickups', text: (n) => `Grab ${n} pickups`, goals: [6, 10], count: (s) => s.pickups },
  { id: 'grenade', text: (n) => `Get ${n} explosive kills`, goals: [2, 3], count: (s) => s.grenadeKills },
  { id: 'flag', text: (n) => `Capture ${n} flag${n === 1 ? '' : 's'}`, goals: [1, 2], count: (s) => s.captures },
  { id: 'matches', text: (n) => `Play ${n} matches`, goals: [3, 4], count: () => 1 },
];

export const QUEST_XP = 250;
export const QUEST_CASH = 100;

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Three quests per calendar day, the same for the whole day. */
export function refreshQuests(p: Progress): void {
  const day = today();
  if (p.quests.day === day && p.quests.list.length) return;
  let seed = hash(day);
  const pool = [...QUEST_POOL];
  const list: Quest[] = [];
  while (list.length < 3 && pool.length) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const def = pool.splice(seed % pool.length, 1)[0];
    const goal = def.goals[seed % def.goals.length];
    list.push({ id: def.id, text: def.text(goal), goal, progress: 0, claimed: false });
  }
  p.quests = { day, list };
}

export function questDef(id: string) {
  return QUEST_POOL.find((q) => q.id === id);
}

export interface MatchProgress {
  xp: number;
  tierBefore: number;
  tierAfter: number;
  questsDone: string[];
}

/** Fold one finished match into stats, pass XP and quests. */
export function applyMatch(p: Progress, s: MatchStats): MatchProgress {
  refreshQuests(p);
  const tierBefore = tierOf(p.xp);
  const xp = 100 + s.kills * 20 + (s.won ? 150 : 0) + s.crits * 5 + s.captures * 60;
  p.xp += xp;
  p.stats.matches++;
  if (s.won) p.stats.wins++;
  p.stats.kills += s.kills;
  p.stats.deaths += s.deaths;
  p.stats.crits += s.crits;
  p.stats.weaponKills[s.weapon] = (p.stats.weaponKills[s.weapon] ?? 0) + s.kills;
  const questsDone: string[] = [];
  for (const q of p.quests.list) {
    if (q.progress >= q.goal) continue;
    q.progress = Math.min(q.goal, q.progress + (questDef(q.id)?.count(s) ?? 0));
    if (q.progress >= q.goal) questsDone.push(q.text);
  }
  return { xp, tierBefore, tierAfter: tierOf(p.xp), questsDone };
}

export function favouriteWeapon(p: Progress): string | null {
  const e = Object.entries(p.stats.weaponKills).sort((a, b) => b[1] - a[1])[0];
  return e && e[1] > 0 ? e[0] : null;
}

export const NEWS = [
  { title: 'New: Shields and grenades', text: 'Grab them on every map. Throw grenades with G.' },
  { title: 'Five new islands', text: 'Frost, Temple, Orbit, Scrapyard and Arena are live.' },
  { title: 'Supers for every weapon', text: 'Deal damage to charge your super, fire it with E.' },
];
