import * as THREE from 'three';
import { WeaponDef, WeaponState } from './weapons';
import { buildGun } from './gunModel';
import type { BotBrain } from './bot';

export const TEAM_COLORS = [0x3b82f6, 0xef4444] as const;
export const TEAM_CSS = ['#4f93ff', '#ff5a5a'] as const;
export const RADIUS = 0.6;
export const MODEL_SCALE = 1;
/** height of the gun / bullets above the floor */
export const GUN_Y = 1.95 * MODEL_SCALE;

const SKINS = [0xffd7a8, 0xf1c27d, 0xe0a370, 0xc68642, 0x8d5524];
const box = new THREE.BoxGeometry(1, 1, 1);
const barGeo = new THREE.PlaneGeometry(1.3, 0.18);

function part(mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) {
  const m = new THREE.Mesh(box, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

/** Blocky character built from boxes. Faces +z. */
export class CharacterModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private gun = new THREE.Group();
  private mats: THREE.MeshLambertMaterial[] = [];
  private phase = 0;
  private recoil = 0;
  private flashT = 0;
  private flashing = false;
  private gunLen = 1;

  constructor(teamColor: number, weapon: WeaponDef) {
    const shirt = this.mat(teamColor);
    const skin = this.mat(SKINS[(Math.random() * SKINS.length) | 0]);
    const pants = this.mat(0x2a2f45);
    const dark = this.mat(0x1b1d24);
    const gear = this.mat(new THREE.Color(teamColor).multiplyScalar(0.55).getHex());

    this.legL.position.set(-0.25, 1, 0);
    this.legL.add(part(pants, 0.46, 1, 0.5, 0, -0.5, 0));
    this.legR.position.set(0.25, 1, 0);
    this.legR.add(part(pants, 0.46, 1, 0.5, 0, -0.5, 0));

    const torso = part(shirt, 1.05, 1.05, 0.6, 0, 1.52, 0);
    const head = part(skin, 0.8, 0.8, 0.8, 0, 2.46, 0);
    const eyeL = part(dark, 0.12, 0.18, 0.04, -0.17, 2.52, 0.41);
    const eyeR = part(dark, 0.12, 0.18, 0.04, 0.17, 2.52, 0.41);
    const helmet = part(gear, 0.9, 0.28, 0.9, 0, 2.92, -0.02);
    const brim = part(gear, 0.9, 0.08, 0.2, 0, 2.8, 0.48);
    const vest = part(gear, 1.1, 0.5, 0.66, 0, 1.62, 0);
    const belt = part(dark, 1.08, 0.12, 0.64, 0, 1.06, 0);

    this.armR.position.set(0.7, 1.95, 0);
    this.armR.add(part(skin, 0.36, 0.95, 0.36, 0, -0.42, 0));
    this.armR.rotation.x = -Math.PI / 2;
    this.armL.position.set(-0.7, 1.95, 0);
    this.armL.add(part(skin, 0.36, 0.95, 0.36, 0, -0.42, 0));
    this.armL.rotation.set(-Math.PI / 2, 0, -0.45);

    this.gun.position.set(0.4, 1.95, 1);
    this.setWeapon(weapon);

    this.body.add(this.legL, this.legR, torso, vest, belt, head, eyeL, eyeR, helmet, brim, this.armL, this.armR, this.gun);
    this.root.add(this.body);
    this.root.scale.setScalar(MODEL_SCALE);
  }

  private mat(color: number) {
    const m = new THREE.MeshLambertMaterial({ color });
    this.mats.push(m);
    return m;
  }

  setWeapon(def: WeaponDef): void {
    this.gunLen = def.gunLength;
    this.gun.clear();
    const g = buildGun(def);
    g.scale.setScalar((def.gunLength + 0.45) / (g.userData.length as number));
    this.gun.add(g);
    this.gun.position.z = 0.55 + def.gunLength;
  }

  /** distance from the body centre to the muzzle along the facing direction (world units) */
  get muzzleForward(): number {
    return (0.55 + this.gunLen) * MODEL_SCALE;
  }

  kick(): void {
    this.recoil = 1;
  }

  hitFlash(): void {
    this.flashT = 0.1;
  }

  update(dt: number, speed01: number): void {
    if (speed01 > 0.05) this.phase += dt * 13 * speed01;
    else this.phase *= Math.max(0, 1 - dt * 10);
    const s = Math.sin(this.phase) * 0.75 * Math.min(1, speed01 * 1.3);
    this.legL.rotation.x = s;
    this.legR.rotation.x = -s;
    this.body.position.y = Math.abs(Math.sin(this.phase)) * 0.09 * Math.min(1, speed01);

    this.recoil = Math.max(0, this.recoil - dt * 9);
    this.gun.position.z = 0.55 + this.gunLen - this.recoil * 0.22;
    this.armR.rotation.x = -Math.PI / 2 + this.recoil * 0.3;
    this.body.rotation.x = -this.recoil * 0.06;

    this.flashT -= dt;
    const on = this.flashT > 0;
    if (on !== this.flashing) {
      this.flashing = on;
      for (const m of this.mats) m.emissive.setHex(on ? 0xffffff : 0x000000);
    }
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
  }
}

export class HpBar {
  readonly root = new THREE.Group();
  private fill: THREE.Mesh;
  private bgMat: THREE.MeshBasicMaterial;
  private fillMat: THREE.MeshBasicMaterial;

  constructor(color: number) {
    this.bgMat = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.55, depthTest: false });
    this.fillMat = new THREE.MeshBasicMaterial({ color, depthTest: false });
    const bg = new THREE.Mesh(barGeo, this.bgMat);
    this.fill = new THREE.Mesh(barGeo, this.fillMat);
    bg.renderOrder = 10;
    this.fill.renderOrder = 11;
    this.root.add(bg, this.fill);
  }

  update(a: Actor, cam: THREE.Camera): void {
    this.root.visible = a.alive && !a.isPlayer;
    if (!this.root.visible) return;
    this.root.position.set(a.pos.x, 3.3, a.pos.z);
    this.root.quaternion.copy(cam.quaternion);
    const f = Math.max(0.001, a.hp / a.maxHp);
    this.fill.scale.x = f;
    this.fill.position.x = -(1 - f) * 0.65;
  }

  dispose(): void {
    this.bgMat.dispose();
    this.fillMat.dispose();
  }
}

export class Actor {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  /** heading angle; direction = (sin, cos) on x/z */
  facing = 0;
  hp = 100;
  maxHp = 100;
  speedMul = 1;
  alive = true;
  respawnAt = 0;
  invulnUntil = 0;
  kills = 0;
  deaths = 0;
  readonly move = new THREE.Vector2();
  wantFire = false;
  wantReload = false;
  weapon: WeaponState;
  readonly model: CharacterModel;
  readonly hpBar: HpBar;
  brain: BotBrain | null = null;

  constructor(public name: string, public team: 0 | 1, public isPlayer: boolean, weapon: WeaponDef, weaponLevel = 1) {
    this.weapon = new WeaponState(weapon, weaponLevel);
    this.model = new CharacterModel(TEAM_COLORS[team], weapon);
    this.hpBar = new HpBar(TEAM_COLORS[team]);
  }
}
