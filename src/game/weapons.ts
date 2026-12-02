export interface WeaponDef {
  id: string;
  name: string;
  desc: string;
  damage: number;
  /** shots per second */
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

export type SuperType = 'rapid' | 'ring' | 'grenade' | 'dash' | 'beam' | 'barrage' | 'fan' | 'wave';

export const WEAPONS: WeaponDef[] = [
  {
    id: 'pistol', name: 'Pistol', desc: 'Reliable and quick',
    damage: 24, fireRate: 4.5, mag: 12, reload: 1.1, spread: 0.03, pellets: 1,
    speed: 48, range: 26, shake: 0.12, color: 0xffe066, gunLength: 0.55, pitch: 1.4, moveMul: 1.05,
    super: 'rapid', superName: 'Deadeye', superDesc: '5 seconds: 2.5× fire rate, +30% damage, perfect aim, no ammo used', superCost: 480,
  },
  {
    id: 'smg', name: 'SMG', desc: 'Bullet storm at mid range',
    damage: 13, fireRate: 12, mag: 32, reload: 1.6, spread: 0.09, pellets: 1,
    speed: 46, range: 22, shake: 0.07, color: 0xffb347, gunLength: 0.75, pitch: 1.6, moveMul: 1.0,
    super: 'ring', superName: 'Bullet Spin', superDesc: 'Three spinning rings of 24 bullets all around you', superCost: 600,
  },
  {
    id: 'rifle', name: 'Assault Rifle', desc: 'The all-rounder',
    damage: 22, fireRate: 7.5, mag: 26, reload: 1.9, spread: 0.045, pellets: 1,
    speed: 58, range: 32, shake: 0.11, color: 0x7cf0ff, gunLength: 1.05, pitch: 1.0, moveMul: 0.95,
    super: 'grenade', superName: 'Cluster Bomb', superDesc: 'A huge blast that splits into five bomblets', superCost: 560,
  },
  {
    id: 'shotgun', name: 'Shotgun', desc: 'Brutal up close',
    damage: 11, fireRate: 1.3, mag: 6, reload: 2.1, spread: 0.22, pellets: 8,
    speed: 40, range: 13, shake: 0.4, color: 0xff7a59, gunLength: 0.95, pitch: 0.6, moveMul: 0.97,
    super: 'dash', superName: 'Charge', superDesc: 'Unstoppable dash that ends in a big shockwave', superCost: 520,
  },
  {
    id: 'sniper', name: 'Sniper', desc: 'One hit is enough',
    damage: 100, fireRate: 0.75, mag: 5, reload: 2.6, spread: 0.004, pellets: 1,
    speed: 95, range: 55, shake: 0.5, color: 0xc084fc, gunLength: 1.45, pitch: 0.45, moveMul: 0.88,
    super: 'beam', superName: 'Piercer', superDesc: 'A wide beam that deals 220 damage to everyone in a line', superCost: 560,
  },
  {
    id: 'rocket', name: 'Rocket Launcher', desc: 'Slow, but every rocket goes boom', size: 0.34, explode: 3,
    damage: 70, fireRate: 0.9, mag: 3, reload: 2.4, spread: 0.01, pellets: 1,
    speed: 26, range: 40, shake: 0.55, color: 0xff5a1f, gunLength: 1.3, pitch: 0.4, moveMul: 0.86,
    super: 'barrage', superName: 'Rocket Rain', superDesc: 'Two volleys of seven rockets in a fan', superCost: 640,
  },
  {
    id: 'minigun', name: 'Minigun', desc: 'Non-stop fire, slows you down',
    damage: 9, fireRate: 18, mag: 90, reload: 3, spread: 0.1, pellets: 1,
    speed: 50, range: 24, shake: 0.06, color: 0xffd23f, gunLength: 1.2, pitch: 1.8, moveMul: 0.8,
    super: 'rapid', superName: 'Overdrive', superDesc: '6 seconds of double fire rate, no spread, plus a free vest', superCost: 640,
  },
  {
    id: 'crossbow', name: 'Crossbow', desc: 'Bolts fly through several enemies', pierce: true,
    damage: 55, fireRate: 1.4, mag: 4, reload: 1.6, spread: 0.006, pellets: 1,
    speed: 70, range: 45, shake: 0.2, color: 0x7bed9f, gunLength: 1.2, pitch: 0.8, moveMul: 1.0,
    super: 'fan', superName: 'Bolt Fan', superDesc: 'Two volleys of 13 piercing bolts in a half circle', superCost: 520,
  },
  {
    id: 'water', name: 'Water Gun', desc: 'Pushes enemies back and slows them', slow: true, knock: 5,
    damage: 7, fireRate: 9, mag: 40, reload: 1.2, spread: 0.06, pellets: 1,
    speed: 30, range: 15, shake: 0.03, color: 0x4fc3ff, gunLength: 0.7, pitch: 2.2, moveMul: 1.08,
    super: 'wave', superName: 'Tidal Wave', superDesc: 'A giant wave: 60 damage, knocks enemies far away and slows them', superCost: 420,
  },
];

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

  fire(now: number): void {
    if (!this.freeAmmo) this.ammo--;
    this.nextShot = now + 1 / (this.def.fireRate * this.rateMul);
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
