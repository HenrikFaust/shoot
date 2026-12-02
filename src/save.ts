export interface CampaignSave {
  money: number;
  xp: number;
  /** best stars (0..3) per mission id */
  stars: Record<string, number>;
  hpLvl: number;
  speedLvl: number;
  /** weapon id -> level (0 = not owned) */
  weapons: Record<string, number>;
  equipped: string;
}

export interface QuickSave {
  mode: string;
  map: string;
  difficulty: string;
  weapon: string;
}

import { DEFAULT_LOOK, Look } from './game/looks';
import { Progress, defaultProgress } from './progress';

export interface Settings {
  music: number;
  sfx: number;
  shadows: boolean;
  shake: boolean;
  damageNumbers: boolean;
  minimap: boolean;
  /** render resolution: 1 = sharp, 0.75 = faster */
  quality: number;
  /** bloom and colour effects */
  post: boolean;
  aimAssist: number;
  vibrate: boolean;
}

export interface SaveData {
  campaign: CampaignSave;
  quick: QuickSave;
  settings: Settings;
  look: Look;
  progress: Progress;
}

const KEY = 'shooters.save.v2';
const XP_PER_RANK = 300;

const defaults = (): SaveData => ({
  campaign: {
    money: 0, xp: 0, stars: {}, hpLvl: 0, speedLvl: 0,
    weapons: { pistol: 1, smg: 0, rifle: 0, shotgun: 0, sniper: 0, rocket: 0, minigun: 0, crossbow: 0, water: 0 },
    equipped: 'pistol',
  },
  quick: { mode: 'tdm', map: 'sandsturm', difficulty: 'normal', weapon: 'rifle' },
  settings: { music: 0.5, sfx: 0.8, shadows: true, shake: true, damageNumbers: true, minimap: true, quality: 1, post: true, aimAssist: 0.5, vibrate: true },
  look: { ...DEFAULT_LOOK },
  progress: defaultProgress(),
});

export function loadSave(): SaveData {
  const d = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<SaveData>;
      return {
        campaign: { ...d.campaign, ...p.campaign, weapons: { ...d.campaign.weapons, ...p.campaign?.weapons } },
        quick: { ...d.quick, ...p.quick },
        settings: { ...d.settings, ...p.settings },
        look: { ...d.look, ...p.look },
        progress: { ...d.progress, ...p.progress, stats: { ...d.progress.stats, ...p.progress?.stats } },
      };
    }
  } catch {
    /* storage unavailable: play without saving */
  }
  return d;
}

export function writeSave(d: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* ignore */
  }
}

export function rankInfo(xp: number): { rank: number; progress: number } {
  return { rank: Math.floor(xp / XP_PER_RANK) + 1, progress: (xp % XP_PER_RANK) / XP_PER_RANK };
}
