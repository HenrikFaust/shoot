import type { MatchResult } from './game/Game';
import type { CampaignSave } from './save';

export interface Mission {
  id: string;
  name: string;
  story: string;
  mode: string;
  map: string;
  difficulty: string;
  /** star tasks besides winning */
  kills: number;
  maxDeaths: number;
  reward: number;
}

export const MISSIONS: Mission[] = [
  { id: 'm1', name: 'Grundausbildung', story: 'Zeig den Rekruten, wie man zielt.', mode: 'tdm', map: 'sandsturm', difficulty: 'easy', kills: 5, maxDeaths: 6, reward: 150 },
  { id: 'm2', name: 'Hafenputz', story: 'Räum die Container-Gassen am Hafen.', mode: 'tdm', map: 'hafen', difficulty: 'easy', kills: 8, maxDeaths: 5, reward: 200 },
  { id: 'm3', name: 'Platz halten', story: 'Sichere den Marktplatz der Altstadt.', mode: 'zone', map: 'altstadt', difficulty: 'easy', kills: 6, maxDeaths: 5, reward: 250 },
  { id: 'm4', name: 'Leiter rauf', story: 'Jede Waffe ein Test. Schaffst du alle?', mode: 'ladder', map: 'sandsturm', difficulty: 'normal', kills: 8, maxDeaths: 6, reward: 300 },
  { id: 'm5', name: 'Letzter Block', story: 'Keine zweite Chance. Bleib in der Zone.', mode: 'last', map: 'hafen', difficulty: 'normal', kills: 2, maxDeaths: 0, reward: 350 },
  { id: 'm6', name: 'Gegenschlag', story: 'Das rote Team rüstet auf. Schlag zurück.', mode: 'tdm', map: 'altstadt', difficulty: 'hard', kills: 10, maxDeaths: 6, reward: 450 },
  { id: 'm7', name: 'Festung', story: 'Halte die Zone gegen Profis.', mode: 'zone', map: 'sandsturm', difficulty: 'hard', kills: 8, maxDeaths: 5, reward: 550 },
  { id: 'm8', name: 'Elite-Finale', story: 'Die besten Bots der Welt. Nur ein Team bleibt.', mode: 'tdm', map: 'hafen', difficulty: 'elite', kills: 12, maxDeaths: 6, reward: 800 },
];

export const MAX_LEVEL = 5;
export const WEAPON_PRICES: Record<string, number> = { pistol: 0, smg: 150, shotgun: 250, rifle: 400, sniper: 600 };
export const HP_PER_LEVEL = 15;
export const SPEED_PER_LEVEL = 0.04;

export const upgradeCost = (level: number) => 100 + level * 100;
export const weaponUpgradeCost = (level: number) => level * 120;

export function missionUnlocked(c: CampaignSave, index: number): boolean {
  return index === 0 || (c.stars[MISSIONS[index - 1].id] ?? 0) > 0;
}

export interface MissionOutcome {
  stars: [boolean, boolean, boolean];
  starCount: number;
  newStars: number;
  money: number;
  xp: number;
}

export function missionOutcome(c: CampaignSave, m: Mission, r: MatchResult): MissionOutcome {
  const won = r.winner === 0;
  // stars only count when the mission is won
  const stars: [boolean, boolean, boolean] = [won, won && r.kills >= m.kills, won && r.deaths <= m.maxDeaths];
  const starCount = stars.filter(Boolean).length;
  const before = c.stars[m.id] ?? 0;
  const newStars = Math.max(0, starCount - before);
  const firstWin = won && before === 0;
  const money = r.money + (won ? (firstWin ? m.reward : Math.round(m.reward * 0.3)) : 25) + newStars * 50;
  const xp = r.kills * 20 + (won ? 150 : 40);
  return { stars, starCount, newStars, money, xp };
}

export function applyOutcome(c: CampaignSave, m: Mission, o: MissionOutcome): void {
  c.money += o.money;
  c.xp += o.xp;
  c.stars[m.id] = Math.max(c.stars[m.id] ?? 0, o.starCount);
}
