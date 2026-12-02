import type { MatchResult } from './game/Game';
import type { MissionSpec } from './game/modes';
import type { CampaignSave } from './save';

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
  'Die Rote Ziegel-Bande hat die Insel Blockhaven überrannt. Du bist ein Rekrut des Blauen Teams – mit nichts als einer Pistole. Hol dir die Insel zurück.';

const P = ['pistol'], PS = ['pistol', 'smg'], MIX = ['smg', 'rifle', 'pistol', 'shotgun'], HARD = ['rifle', 'shotgun', 'smg', 'sniper'];

export const MISSIONS: Mission[] = [
  {
    id: 'm1', name: 'Landung', map: 'sandsturm', difficulty: 'easy', par: 150, reward: 100,
    story: 'Dein Funkgerät ist beim Absprung zerbrochen. Sammle die Einzelteile ein und melde dich am Treffpunkt.',
    spec: { guards: 4, guardWeapons: P, moneyPickups: 6, healthPacks: 2, lives: 3,
      objectives: [{ type: 'collect', count: 3, label: 'Sammle 3 Funkteile' }, { type: 'reach', label: 'Erreiche den Treffpunkt' }] },
  },
  {
    id: 'm2', name: 'Aufräumen', map: 'sandsturm', difficulty: 'easy', par: 170, reward: 150,
    story: 'Ziegel-Wachen haben das Dorf besetzt. Vertreibe sie alle.',
    spec: { guards: 7, guardWeapons: PS, moneyPickups: 6, healthPacks: 2, lives: 3,
      objectives: [{ type: 'eliminate', label: 'Schalte alle Wachen aus' }, { type: 'reach', label: 'Zum Abholpunkt' }] },
  },
  {
    id: 'm3', name: 'Schmuggelware', map: 'hafen', difficulty: 'easy', par: 200, reward: 200,
    story: 'Im Hafen werden Waffen geschmuggelt. Sichere die Beweise zwischen den Containern.',
    spec: { guards: 7, guardWeapons: PS, moneyPickups: 8, healthPacks: 2, lives: 3,
      objectives: [{ type: 'collect', count: 4, label: 'Sichere 4 Beweise' }, { type: 'reach', label: 'Zum Boot' }] },
  },
  {
    id: 'm4', name: 'Hafen halten', map: 'hafen', difficulty: 'normal', par: 210, reward: 250,
    story: 'Verstärkung ist unterwegs. Halte den Hafen, bis sie da ist.',
    spec: { guards: 3, guardWeapons: MIX, waves: { every: 14, size: 3 }, moneyPickups: 6, healthPacks: 3, lives: 3,
      objectives: [{ type: 'eliminate', label: 'Säubere den Hafen' }, { type: 'survive', seconds: 75, label: 'Überlebe die Angriffswellen' }, { type: 'reach', label: 'Zum Abholpunkt' }] },
  },
  {
    id: 'm5', name: 'Die Akte', map: 'altstadt', difficulty: 'normal', par: 220, reward: 300,
    story: 'Irgendwo in der Altstadt liegen die Pläne der Bande. Finde alle Akten.',
    spec: { guards: 9, guardWeapons: MIX, moneyPickups: 8, healthPacks: 3, lives: 3,
      objectives: [{ type: 'collect', count: 5, label: 'Finde 5 Akten' }, { type: 'reach', label: 'Zum Abholpunkt' }] },
  },
  {
    id: 'm6', name: 'Gegenschlag', map: 'altstadt', difficulty: 'hard', par: 220, reward: 350,
    story: 'Die Akten verraten ihr Lager. Zeit für einen Gegenschlag.',
    spec: { guards: 10, guardWeapons: HARD, moneyPickups: 8, healthPacks: 3, lives: 3,
      objectives: [{ type: 'eliminate', label: 'Schalte das Lager aus' }, { type: 'reach', label: 'Zum Abholpunkt' }] },
  },
  {
    id: 'm7', name: 'Belagerung', map: 'sandsturm', difficulty: 'hard', par: 240, reward: 400,
    story: 'Die Bande schlägt mit allem zurück, was sie hat. Halte durch.',
    spec: { guards: 2, guardWeapons: HARD, waves: { every: 13, size: 4 }, moneyPickups: 6, healthPacks: 4, lives: 3,
      objectives: [{ type: 'survive', seconds: 100, label: 'Überlebe die Belagerung' }, { type: 'eliminate', label: 'Erledige die letzten Angreifer' }, { type: 'reach', label: 'Zum Abholpunkt' }] },
  },
  {
    id: 'm8', name: 'Klotzkopf', map: 'hafen', difficulty: 'hard', par: 260, reward: 600,
    story: 'Der Anführer der Bande versteckt sich am Hafen. Beende es.',
    spec: { guards: 6, guardWeapons: HARD, boss: { hp: 900, weapon: 'rifle' }, moneyPickups: 8, healthPacks: 4, lives: 3,
      objectives: [{ type: 'boss', label: 'Besiege Boss Klotzkopf' }, { type: 'reach', label: 'Zum Abholpunkt' }] },
  },
];

export const MAX_LEVEL = 5;
export const WEAPON_PRICES: Record<string, number> = {
  pistol: 0, water: 120, smg: 150, shotgun: 250, rifle: 400, crossbow: 450, sniper: 600, minigun: 750, rocket: 900,
};
export const HP_PER_LEVEL = 15;
export const SPEED_PER_LEVEL = 0.04;

export const upgradeCost = (level: number) => 100 + level * 100;
export const weaponUpgradeCost = (level: number) => level * 120;

export function missionUnlocked(c: CampaignSave, index: number): boolean {
  return index === 0 || (c.stars[MISSIONS[index - 1].id] ?? 0) > 0;
}

export function starTexts(m: Mission): string[] {
  const t = Math.floor(m.par / 60) + ':' + String(m.par % 60).padStart(2, '0');
  return ['Mission erfüllen', `Schneller als ${t}`, 'Alles Geld einsammeln'];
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
