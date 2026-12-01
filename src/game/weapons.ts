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
}

export const WEAPONS: WeaponDef[] = [
  {
    id: 'pistol', name: 'Pistole', desc: 'Zuverlässig und flink',
    damage: 24, fireRate: 4.5, mag: 12, reload: 1.1, spread: 0.03, pellets: 1,
    speed: 48, range: 26, shake: 0.12, color: 0xffe066, gunLength: 0.55, pitch: 1.4, moveMul: 1.05,
  },
  {
    id: 'smg', name: 'MP', desc: 'Kugelhagel auf mittlere Distanz',
    damage: 13, fireRate: 12, mag: 32, reload: 1.6, spread: 0.09, pellets: 1,
    speed: 46, range: 22, shake: 0.07, color: 0xffb347, gunLength: 0.75, pitch: 1.6, moveMul: 1.0,
  },
  {
    id: 'rifle', name: 'Sturmgewehr', desc: 'Der Allrounder',
    damage: 22, fireRate: 7.5, mag: 26, reload: 1.9, spread: 0.045, pellets: 1,
    speed: 58, range: 32, shake: 0.11, color: 0x7cf0ff, gunLength: 1.05, pitch: 1.0, moveMul: 0.95,
  },
  {
    id: 'shotgun', name: 'Schrotflinte', desc: 'Brutal aus der Nähe',
    damage: 11, fireRate: 1.3, mag: 6, reload: 2.1, spread: 0.22, pellets: 8,
    speed: 40, range: 13, shake: 0.4, color: 0xff7a59, gunLength: 0.95, pitch: 0.6, moveMul: 0.97,
  },
  {
    id: 'sniper', name: 'Scharfschütze', desc: 'Ein Treffer reicht',
    damage: 100, fireRate: 0.75, mag: 5, reload: 2.6, spread: 0.004, pellets: 1,
    speed: 95, range: 55, shake: 0.5, color: 0xc084fc, gunLength: 1.45, pitch: 0.45, moveMul: 0.88,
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

  fire(now: number): void {
    this.ammo--;
    this.nextShot = now + 1 / this.def.fireRate;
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
