export type WeaponClass = 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'heavy' | 'special';
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface WeaponDef {
  id: string;
  name: string;
  desc: string;
  cls: WeaponClass;
  rarity: Rarity;
  /** menu card colour */
  ui: number;
  damage: number;
  /** shots (or bursts) per second */
  fireRate: number;
  mag: number;
  /** reload time in seconds */
  reload: number;
  /** max random angle offset in radians */
  spread: number;
  pellets: number;
  /** projectile speed, world units per second */
  speed: number;
  /** max projectile travel distance */
  range: number;
  shake: number;
  color: number;
  gunLength: number;
  pitch: number;
  moveMul: number;
  /** bullets per trigger pull (burst weapons) */
  burst?: number;
  /** seconds of firing until full fire rate (minigun) */
  spinUp?: number;
  /** blast radius: rockets and explosive bolts */
  explode?: number;
  /** bullets fly through enemies */
  pierce?: boolean;
  /** hits slow the target down (water) */
  slow?: boolean;
  /** extra push on hit */
  knock?: number;
  /** projectile thickness */
  size?: number;
  super: SuperType;
  superName: string;
  superDesc: string;
  /** damage you have to deal to fill the super meter */
  superCost: number;
}

export type SuperType = 'rapid' | 'ring' | 'grenade' | 'dash' | 'beam' | 'barrage' | 'fan' | 'wave' | 'shield' | 'heal' | 'airstrike';

export const CLASSES: { id: WeaponClass; name: string; plural: string; slot: 'primary' | 'secondary'; icon: string }[] = [
  { id: 'pistol', name: 'Pistol', plural: 'Pistols', slot: 'secondary', icon: '🔫' },
  { id: 'smg', name: 'SMG', plural: 'SMGs', slot: 'secondary', icon: '💨' },
  { id: 'rifle', name: 'Assault rifle', plural: 'Rifles', slot: 'primary', icon: '🎯' },
  { id: 'shotgun', name: 'Shotgun', plural: 'Shotguns', slot: 'primary', icon: '💥' },
  { id: 'sniper', name: 'Sniper', plural: 'Snipers', slot: 'primary', icon: '🔭' },
  { id: 'heavy', name: 'Heavy', plural: 'Heavy', slot: 'primary', icon: '🚀' },
  { id: 'special', name: 'Special', plural: 'Special', slot: 'primary', icon: '✨' },
];

export const RARITY: Record<Rarity, { name: string; color: number }> = {
  common: { name: 'Common', color: 0x8fa3bf },
  rare: { name: 'Rare', color: 0x2f9bff },
  epic: { name: 'Epic', color: 0xa64dff },
  legendary: { name: 'Legendary', color: 0xffb400 },
};

export const slotOf = (def: WeaponDef) => CLASSES.find((c) => c.id === def.cls)!.slot;

/*
 * Balance: damage per second goes down as range goes up.
 * close (shotguns) ~120 · mid (SMGs) ~110-120 · rifles ~110 · long (snipers) 65-90.
 * The minigun needs a second to spin up and slows you down; rockets trade DPS for splash.
 */
export const WEAPONS: WeaponDef[] = [
  // ---------------------------------------------------------------- pistols (secondary)
  {
    id: 'pistol', name: 'Pistol', desc: 'Reliable and quick', cls: 'pistol', rarity: 'common', ui: 0x8e5cff,
    damage: 22, fireRate: 4.2, mag: 12, reload: 1.1, spread: 0.03, pellets: 1,
    speed: 48, range: 26, shake: 0.12, color: 0xffe066, gunLength: 0.55, pitch: 1.4, moveMul: 1.05,
    super: 'rapid', superName: 'Deadeye', superDesc: '5 seconds: 2.5× fire rate, +30% damage, perfect aim, no ammo used', superCost: 480,
  },
  {
    id: 'revolver', name: 'Revolver', desc: 'Six heavy rounds, hits hard', cls: 'pistol', rarity: 'rare', ui: 0xb0662e,
    damage: 46, fireRate: 1.9, mag: 6, reload: 1.9, spread: 0.012, pellets: 1,
    speed: 60, range: 30, shake: 0.3, color: 0xffc46b, gunLength: 0.7, pitch: 0.9, moveMul: 1.02,
    super: 'fan', superName: 'Fan the Hammer', superDesc: 'Two fans of 13 heavy shots in front of you', superCost: 500,
  },
  {
    id: 'burstpistol', name: 'Burst Pistol', desc: 'Three rounds with every pull', cls: 'pistol', rarity: 'rare', ui: 0x2fb5a8, burst: 3,
    damage: 15, fireRate: 2.3, mag: 18, reload: 1.4, spread: 0.035, pellets: 1,
    speed: 52, range: 24, shake: 0.1, color: 0x7affd9, gunLength: 0.6, pitch: 1.5, moveMul: 1.05,
    super: 'shield', superName: 'Bubble', superDesc: 'A shield bubble that blocks 150 damage for 6 seconds', superCost: 520,
  },
  // ---------------------------------------------------------------- SMGs (secondary)
  {
    id: 'smg', name: 'SMG', desc: 'Bullet storm at mid range', cls: 'smg', rarity: 'common', ui: 0xff7a2f,
    damage: 11, fireRate: 11, mag: 32, reload: 1.6, spread: 0.09, pellets: 1,
    speed: 46, range: 22, shake: 0.07, color: 0xffb347, gunLength: 0.75, pitch: 1.6, moveMul: 1.0,
    super: 'ring', superName: 'Bullet Spin', superDesc: 'Three spinning rings of 24 bullets all around you', superCost: 600,
  },
  {
    id: 'stinger', name: 'Stinger', desc: 'Tiny, very fast, short range', cls: 'smg', rarity: 'rare', ui: 0xe8417a,
    damage: 8, fireRate: 15, mag: 30, reload: 1.4, spread: 0.12, pellets: 1,
    speed: 48, range: 17, shake: 0.05, color: 0xff8ab8, gunLength: 0.6, pitch: 1.9, moveMul: 1.1,
    super: 'heal', superName: 'Adrenaline', superDesc: 'Heal 60 HP and run 40% faster for 4 seconds', superCost: 520,
  },
  {
    id: 'drum', name: 'Drum SMG', desc: 'Huge drum magazine, keep firing', cls: 'smg', rarity: 'epic', ui: 0x5a6b8c,
    damage: 10, fireRate: 10, mag: 60, reload: 2.6, spread: 0.1, pellets: 1,
    speed: 46, range: 21, shake: 0.07, color: 0xffd08a, gunLength: 0.85, pitch: 1.45, moveMul: 0.95,
    super: 'rapid', superName: 'Drum Roll', superDesc: '5 seconds of double fire rate without using ammo', superCost: 600,
  },
  // ---------------------------------------------------------------- rifles (primary)
  {
    id: 'rifle', name: 'Assault Rifle', desc: 'The all-rounder', cls: 'rifle', rarity: 'common', ui: 0x2f6fe4,
    damage: 18, fireRate: 6.5, mag: 26, reload: 1.9, spread: 0.045, pellets: 1,
    speed: 58, range: 32, shake: 0.11, color: 0x7cf0ff, gunLength: 1.05, pitch: 1.0, moveMul: 0.95,
    super: 'grenade', superName: 'Cluster Bomb', superDesc: 'A huge blast that splits into five bomblets', superCost: 560,
  },
  {
    id: 'burstrifle', name: 'Burst Rifle', desc: 'Accurate three-round bursts', cls: 'rifle', rarity: 'rare', ui: 0x3f8f7a, burst: 3,
    damage: 20, fireRate: 1.9, mag: 24, reload: 1.8, spread: 0.022, pellets: 1,
    speed: 62, range: 34, shake: 0.13, color: 0x9cffc8, gunLength: 1.1, pitch: 1.1, moveMul: 0.96,
    super: 'airstrike', superName: 'Airstrike', superDesc: 'Five blasts walk forward in a line', superCost: 560,
  },
  {
    id: 'battle', name: 'Battle Rifle', desc: 'Slow, heavy single shots', cls: 'rifle', rarity: 'epic', ui: 0x7a5a3a,
    damage: 34, fireRate: 3.2, mag: 14, reload: 2.0, spread: 0.015, pellets: 1,
    speed: 70, range: 38, shake: 0.2, color: 0xffe0a0, gunLength: 1.2, pitch: 0.8, moveMul: 0.93,
    super: 'beam', superName: 'Piercing Round', superDesc: 'A beam that deals 160 damage to everyone in a line', superCost: 560,
  },
  // ---------------------------------------------------------------- shotguns (primary)
  {
    id: 'shotgun', name: 'Pump Shotgun', desc: 'Brutal up close', cls: 'shotgun', rarity: 'common', ui: 0xf2a900,
    damage: 12, fireRate: 1.2, mag: 6, reload: 2.1, spread: 0.22, pellets: 8,
    speed: 40, range: 13, shake: 0.4, color: 0xff7a59, gunLength: 0.95, pitch: 0.6, moveMul: 0.97,
    super: 'dash', superName: 'Charge', superDesc: 'Unstoppable dash that ends in a big shockwave', superCost: 520,
  },
  {
    id: 'autoshot', name: 'Auto Shotgun', desc: 'Fires as fast as you pull', cls: 'shotgun', rarity: 'rare', ui: 0xd9542b,
    damage: 8, fireRate: 2.6, mag: 10, reload: 2.4, spread: 0.26, pellets: 6,
    speed: 40, range: 11, shake: 0.28, color: 0xffa070, gunLength: 1.0, pitch: 0.75, moveMul: 0.95,
    super: 'shield', superName: 'Riot Shield', superDesc: 'A shield bubble that blocks 150 damage for 6 seconds', superCost: 520,
  },
  {
    id: 'double', name: 'Double Barrel', desc: 'Two shells, devastating', cls: 'shotgun', rarity: 'epic', ui: 0x8c3b2e,
    damage: 13, fireRate: 3.5, mag: 2, reload: 1.7, spread: 0.24, pellets: 9,
    speed: 40, range: 10, shake: 0.55, color: 0xff6a3d, gunLength: 1.05, pitch: 0.5, moveMul: 1.0,
    super: 'wave', superName: 'Dragon Breath', superDesc: 'A blast of fire in front of you: 90 damage and a hard push', superCost: 500,
  },
  // ---------------------------------------------------------------- snipers (primary)
  {
    id: 'sniper', name: 'Sniper', desc: 'One hit is enough', cls: 'sniper', rarity: 'epic', ui: 0x1fa060,
    damage: 100, fireRate: 0.75, mag: 5, reload: 2.6, spread: 0.004, pellets: 1,
    speed: 95, range: 55, shake: 0.5, color: 0xc084fc, gunLength: 1.45, pitch: 0.45, moveMul: 0.88,
    super: 'beam', superName: 'Piercer', superDesc: 'A wide beam that deals 220 damage to everyone in a line', superCost: 560,
  },
  {
    id: 'marksman', name: 'Marksman', desc: 'Semi-auto, quick follow-up shots', cls: 'sniper', rarity: 'rare', ui: 0x4f7a2a,
    damage: 55, fireRate: 1.6, mag: 8, reload: 2.2, spread: 0.008, pellets: 1,
    speed: 85, range: 45, shake: 0.3, color: 0xd4ff7a, gunLength: 1.3, pitch: 0.65, moveMul: 0.92,
    super: 'rapid', superName: 'Focus', superDesc: '5 seconds: double fire rate, +30% damage, no ammo used', superCost: 560,
  },
  {
    id: 'railgun', name: 'Rail Gun', desc: 'Goes through everyone in a line', cls: 'sniper', rarity: 'legendary', ui: 0x1fb6d9, pierce: true,
    damage: 80, fireRate: 0.8, mag: 4, reload: 2.4, spread: 0.003, pellets: 1, size: 0.2,
    speed: 140, range: 60, shake: 0.45, color: 0x5ff0ff, gunLength: 1.45, pitch: 0.35, moveMul: 0.88,
    super: 'wave', superName: 'Shock Pulse', superDesc: 'An electric blast: 60 damage, pushes enemies away and slows them', superCost: 560,
  },
  // ---------------------------------------------------------------- heavy (primary)
  {
    id: 'minigun', name: 'Minigun', desc: 'Needs a second to spin up, slows you down', cls: 'heavy', rarity: 'legendary', ui: 0x3a8f52, spinUp: 1.1,
    damage: 7, fireRate: 17, mag: 100, reload: 3.2, spread: 0.1, pellets: 1,
    speed: 50, range: 22, shake: 0.06, color: 0xffd23f, gunLength: 1.2, pitch: 1.8, moveMul: 0.78,
    super: 'rapid', superName: 'Overdrive', superDesc: '5 seconds of 1.6× fire rate, no spin-up, plus a light vest', superCost: 700,
  },
  {
    id: 'rocket', name: 'Rocket Launcher', desc: 'Slow, but every rocket goes boom', cls: 'heavy', rarity: 'epic', ui: 0xe0452b, size: 0.34, explode: 3,
    damage: 75, fireRate: 0.85, mag: 3, reload: 2.4, spread: 0.01, pellets: 1,
    speed: 26, range: 40, shake: 0.55, color: 0xff5a1f, gunLength: 1.3, pitch: 0.4, moveMul: 0.86,
    super: 'barrage', superName: 'Rocket Rain', superDesc: 'Two volleys of seven rockets in a fan', superCost: 640,
  },
  // ---------------------------------------------------------------- special (primary)
  {
    id: 'crossbow', name: 'Crossbow', desc: 'Bolts fly through several enemies', cls: 'special', rarity: 'epic', ui: 0x6a4cc4, pierce: true,
    damage: 55, fireRate: 1.4, mag: 4, reload: 1.6, spread: 0.006, pellets: 1,
    speed: 70, range: 45, shake: 0.2, color: 0x7bed9f, gunLength: 1.2, pitch: 0.8, moveMul: 1.0,
    super: 'fan', superName: 'Bolt Fan', superDesc: 'Two volleys of 13 piercing bolts in a half circle', superCost: 520,
  },
  {
    id: 'water', name: 'Water Gun', desc: 'Pushes enemies back and slows them', cls: 'special', rarity: 'rare', ui: 0x1f9be0, slow: true, knock: 5,
    damage: 7, fireRate: 9, mag: 40, reload: 1.2, spread: 0.06, pellets: 1,
    speed: 30, range: 15, shake: 0.03, color: 0x4fc3ff, gunLength: 0.7, pitch: 2.2, moveMul: 1.08,
    super: 'wave', superName: 'Tidal Wave', superDesc: 'A giant wave: 60 damage, knocks enemies far away and slows them', superCost: 420,
  },
];

/** damage per second if every bullet hits (shown in the menu) */
export function dps(def: WeaponDef): number {
  return def.damage * def.pellets * def.fireRate * (def.burst ?? 1);
}

export const weaponById = (id: string): WeaponDef => WEAPONS.find((w) => w.id === id) ?? WEAPONS[0];

/** Upgrade effect of a campaign weapon level (1..5). */
export function levelStats(def: WeaponDef, level: number) {
  const l = Math.max(0, level - 1);
  return {
    damage: def.damage * (1 + 0.07 * l),
    mag: Math.round(def.mag * (1 + 0.1 * l)),
    reload: def.reload * (1 - 0.07 * l),
  };
}

export class WeaponState {
  ammo: number;
  readonly mag: number;
  readonly reloadTime: number;
  readonly dmgMul: number;
  private nextShot = 0;
  private reloadEnd = 0;
  private reloadPending = false;

  constructor(public def: WeaponDef, readonly level = 1) {
    const st = levelStats(def, level);
    this.mag = st.mag;
    this.reloadTime = st.reload;
    this.dmgMul = st.damage / def.damage;
    this.ammo = this.mag;
  }

  isReloading(): boolean {
    return this.reloadPending;
  }

  reloadProgress(now: number): number {
    return this.reloadPending ? 1 - Math.max(0, this.reloadEnd - now) / this.reloadTime : 1;
  }

  canFire(now: number): boolean {
    return !this.reloadPending && this.ammo > 0 && now >= this.nextShot;
  }

  /** >1 while a 'rapid' super runs */
  rateMul = 1;
  freeAmmo = false;
  /** 0..1 barrel spin (minigun) */
  spin = 0;
  private lastFire = -9;

  fire(now: number): void {
    if (!this.freeAmmo) this.ammo--;
    let rate = this.def.fireRate * this.rateMul;
    if (this.def.spinUp) {
      const gap = now - this.lastFire;
      this.spin = gap < 0.3 ? Math.min(1, this.spin + gap / this.def.spinUp) : 0;
      // supers skip the spin-up
      rate *= this.rateMul > 1 ? 1 : 0.3 + 0.7 * this.spin;
    }
    this.lastFire = now;
    this.nextShot = now + 1 / rate;
  }

  /** switching weapons drops a half-done reload */
  cancelReload(): void {
    this.reloadPending = false;
  }

  startReload(now: number): boolean {
    if (this.reloadPending || this.ammo >= this.mag) return false;
    this.reloadPending = true;
    this.reloadEnd = now + this.reloadTime;
    return true;
  }

  /** Returns true in the frame a reload finishes. */
  update(now: number): boolean {
    if (this.reloadPending && now >= this.reloadEnd) {
      this.reloadPending = false;
      this.ammo = this.mag;
      return true;
    }
    return false;
  }

  refill(): void {
    this.reloadPending = false;
    this.ammo = this.mag;
    this.nextShot = 0;
  }
}
