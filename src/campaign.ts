import type { MatchResult } from './game/Game';
import type { MissionSpec } from './game/modes';
import type { CampaignSave } from './save';
import { WEAPONS } from './game/weapons';

export interface Mission {
  id: string;
  name: string;
  story: string;
  map: string;
  difficulty: string;
  spec: MissionSpec;
  /** target time in seconds for the speed star */
  par: number;
  reward: number;
}

export const CAMPAIGN_TITLE = 'Operation Blockfall';
export const CAMPAIGN_INTRO =
  'The Red Brick Gang has overrun the island of Blockhaven. You are a Blue Team recruit with nothing but a pistol. Take the island back.';

const P = ['pistol'], PS = ['pistol', 'smg'], MIX = ['smg', 'rifle', 'pistol', 'shotgun'], HARD = ['rifle', 'shotgun', 'smg', 'sniper'];

export const MISSIONS: Mission[] = [
  {
    id: 'm1', name: 'Landing', map: 'sandsturm', difficulty: 'easy', par: 150, reward: 100,
    story: 'Your radio broke during the drop. Collect the parts and report to the rendezvous.',
    spec: { guards: 4, guardWeapons: P, moneyPickups: 6, healthPacks: 2, lives: 3,
      objectives: [{ type: 'collect', count: 3, label: 'Collect 3 radio parts' }, { type: 'reach', label: 'Reach the rendezvous' }] },
  },
  {
    id: 'm2', name: 'Clean Sweep', map: 'sandsturm', difficulty: 'easy', par: 170, reward: 150,
    story: 'Brick guards have taken the village. Drive them all out.',
    spec: { guards: 7, guardWeapons: PS, moneyPickups: 6, healthPacks: 2, lives: 3,
      objectives: [{ type: 'eliminate', label: 'Take out all guards' }, { type: 'reach', label: 'Get to extraction' }] },
  },
  {
    id: 'm3', name: 'Contraband', map: 'hafen', difficulty: 'easy', par: 200, reward: 200,
    story: 'Weapons are being smuggled through the harbour. Secure the evidence between the containers.',
    spec: { guards: 7, guardWeapons: PS, moneyPickups: 8, healthPacks: 2, lives: 3,
      objectives: [{ type: 'collect', count: 4, label: 'Secure 4 pieces of evidence' }, { type: 'reach', label: 'Get to the boat' }] },
  },
  {
    id: 'm4', name: 'Hold the Harbour', map: 'hafen', difficulty: 'normal', par: 210, reward: 250,
    story: 'Reinforcements are on the way. Hold the harbour until they arrive.',
    spec: { guards: 3, guardWeapons: MIX, waves: { every: 14, size: 3 }, moneyPickups: 6, healthPacks: 3, lives: 3,
      objectives: [{ type: 'eliminate', label: 'Clear the harbour' }, { type: 'survive', seconds: 75, label: 'Survive the attack waves' }, { type: 'reach', label: 'Get to extraction' }] },
  },
  {
    id: 'm5', name: 'The Files', map: 'altstadt', difficulty: 'normal', par: 220, reward: 300,
    story: 'The gang\'s plans are hidden somewhere in the old town. Find every file.',
    spec: { guards: 9, guardWeapons: MIX, moneyPickups: 8, healthPacks: 3, lives: 3,
      objectives: [{ type: 'collect', count: 5, label: 'Find 5 files' }, { type: 'reach', label: 'Get to extraction' }] },
  },
  {
    id: 'm6', name: 'Counterstrike', map: 'altstadt', difficulty: 'hard', par: 220, reward: 350,
    story: 'The files reveal their camp. Time to strike back.',
    spec: { guards: 10, guardWeapons: HARD, moneyPickups: 8, healthPacks: 3, lives: 3,
      objectives: [{ type: 'eliminate', label: 'Take out the camp' }, { type: 'reach', label: 'Get to extraction' }] },
  },
  {
    id: 'm7', name: 'Siege', map: 'sandsturm', difficulty: 'hard', par: 240, reward: 400,
    story: 'The gang hits back with everything they have. Hold on.',
    spec: { guards: 2, guardWeapons: HARD, waves: { every: 13, size: 4 }, moneyPickups: 6, healthPacks: 4, lives: 3,
      objectives: [{ type: 'survive', seconds: 100, label: 'Survive the siege' }, { type: 'eliminate', label: 'Finish the last attackers' }, { type: 'reach', label: 'Get to extraction' }] },
  },
  {
    id: 'm8', name: 'Blockhead', map: 'hafen', difficulty: 'hard', par: 260, reward: 600,
    story: 'The gang leader is hiding at the harbour. End this.',
    spec: { guards: 6, guardWeapons: HARD, boss: { hp: 900, weapon: 'rifle' }, moneyPickups: 8, healthPacks: 4, lives: 3,
      objectives: [{ type: 'boss', label: 'Defeat Boss Blockhead' }, { type: 'reach', label: 'Get to extraction' }] },
  },
];

export const MAX_LEVEL = 5;
const RARITY_PRICE = { common: 150, rare: 300, epic: 550, legendary: 850 };
export const WEAPON_PRICES: Record<string, number> = Object.fromEntries(
  WEAPONS.map((w) => [w.id, w.id === 'pistol' ? 0 : RARITY_PRICE[w.rarity]]),
);
export const HP_PER_LEVEL = 15;
export const SPEED_PER_LEVEL = 0.04;

export const upgradeCost = (level: number) => 100 + level * 100;
export const weaponUpgradeCost = (level: number) => level * 120;

export function missionUnlocked(c: CampaignSave, index: number): boolean {
  return index === 0 || (c.stars[MISSIONS[index - 1].id] ?? 0) > 0;
}

export function starTexts(m: Mission): string[] {
  const t = Math.floor(m.par / 60) + ':' + String(m.par % 60).padStart(2, '0');
  return ['Complete the mission', `Faster than ${t}`, 'Collect all the cash'];
}

export interface MissionOutcome {
  stars: [boolean, boolean, boolean];
  starCount: number;
  money: number;
  xp: number;
}

export function missionOutcome(c: CampaignSave, m: Mission, r: MatchResult): MissionOutcome {
  const won = r.winner === 0;
  const stars: [boolean, boolean, boolean] = [won, won && r.time <= m.par, won && r.allMoney];
  const starCount = stars.filter(Boolean).length;
  const before = c.stars[m.id] ?? 0;
  const newStars = Math.max(0, starCount - before);
  const bonus = won ? (before === 0 ? m.reward : Math.round(m.reward * 0.3)) : 0;
  return { stars, starCount, money: r.money + bonus + newStars * 50, xp: r.kills * 15 + (won ? 150 : 30) };
}

export function applyOutcome(c: CampaignSave, m: Mission, o: MissionOutcome): void {
  c.money += o.money;
  c.xp += o.xp;
  c.stars[m.id] = Math.max(c.stars[m.id] ?? 0, o.starCount);
}
