export interface CampaignSave {
  money: number;
  xp: number;
  /** best stars (0..3) per mission id */
  stars: Record<string, number>;
  hpLvl: number;
  speedLvl: number;
  /** weapon id -> level (0 = not owned) */
  weapons: Record<string, number>;
  /** primary slot ('' = none yet) */
  equipped: string;
  /** secondary slot (pistols and SMGs) */
  secondary: string;
}

export interface QuickSave {
  mode: string;
  map: string;
  /** Clash: players per team */
  size?: number;
  difficulty: string;
  /** primary weapon */
  weapon: string;
  /** secondary weapon (pistols and SMGs) */
  secondary: string;
}

import { DEFAULT_LOOK, Look } from './game/looks';
import { Progress, defaultProgress } from './progress';
import { WEAPONS, slotOf, weaponById } from './game/weapons';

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
    weapons: Object.fromEntries(WEAPONS.map((w) => [w.id, w.id === 'pistol' ? 1 : 0])),
    equipped: '',
    secondary: 'pistol',
  },
  quick: { mode: 'tdm', map: 'sandsturm', difficulty: 'normal', weapon: 'rifle', secondary: 'pistol' },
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
      const out: SaveData = {
        campaign: { ...d.campaign, ...p.campaign, weapons: { ...d.campaign.weapons, ...p.campaign?.weapons } },
        quick: { ...d.quick, ...p.quick },
        settings: { ...d.settings, ...p.settings },
        look: { ...d.look, ...p.look },
        progress: { ...d.progress, ...p.progress, stats: { ...d.progress.stats, ...p.progress?.stats } },
      };
      // older saves had one weapon: sort it into the right slot
      const known = (id: string) => WEAPONS.some((w) => w.id === id);
      const q = out.quick;
      if (!known(q.weapon)) q.weapon = 'rifle';
      if (slotOf(weaponById(q.weapon)) === 'secondary') {
        q.secondary = q.weapon;
        q.weapon = 'rifle';
      }
      if (!known(q.secondary) || slotOf(weaponById(q.secondary)) !== 'secondary') q.secondary = 'pistol';
      const c = out.campaign;
      if (c.equipped && (!known(c.equipped) || slotOf(weaponById(c.equipped)) === 'secondary')) {
        if (known(c.equipped)) c.secondary = c.equipped;
        c.equipped = '';
      }
      if (!known(c.secondary) || slotOf(weaponById(c.secondary)) !== 'secondary' || !c.weapons[c.secondary]) c.secondary = 'pistol';
      c.weapons.pistol = Math.max(1, c.weapons.pistol ?? 1);
      return out;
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
