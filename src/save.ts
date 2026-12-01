export interface SaveData {
  coins: number;
  xp: number;
  matches: number;
  wins: number;
  difficulty: string;
  weapon: string;
  mode: string;
}

const KEY = 'shoot.save.v1';
const XP_PER_LEVEL = 250;

const defaults = (): SaveData => ({
  coins: 0, xp: 0, matches: 0, wins: 0, difficulty: 'normal', weapon: 'rifle', mode: 'tdm',
});

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaults(), ...JSON.parse(raw) };
  } catch {
    /* storage unavailable: play without saving */
  }
  return defaults();
}

export function writeSave(d: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* ignore */
  }
}

export function levelInfo(xp: number): { level: number; progress: number } {
  return { level: Math.floor(xp / XP_PER_LEVEL) + 1, progress: (xp % XP_PER_LEVEL) / XP_PER_LEVEL };
}
