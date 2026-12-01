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

const SKINS = [0xffd7a8, 0xf5c897, 0xe0a370, 0xc68642, 0x8d5524, 0xffcc4d];
const HAIR = [0x2b1d14, 0x5a3a22, 0xd9a441, 0x1b1b1b, 0xa0522d];
const box = new THREE.BoxGeometry(1, 1, 1);
const barGeo = new THREE.PlaneGeometry(1.3, 0.18);
/** dark outlines make every block readable (Roblox look) */
export const edgeGeo = new THREE.EdgesGeometry(box);
export const edgeMat = new THREE.LineBasicMaterial({ color: 0x0b0d12, transparent: true, opacity: 0.55 });

function part(mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, edges = true) {
  const m = new THREE.Mesh(box, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = true;
  if (edges) m.add(new THREE.LineSegments(edgeGeo, edgeMat));
  return m;
}

export type HatStyle = 'helmet' | 'cap' | 'hair' | 'beanie';
const pick = <T,>(a: readonly T[]) => a[(Math.random() * a.length) | 0];

/** Blocky Roblox-style character built from boxes. Faces +z. */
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

  constructor(teamColor: number, weapon: WeaponDef, hat: HatStyle = pick(['helmet', 'cap', 'hair', 'beanie'] as const), scale = 1) {
    const shirt = this.mat(teamColor);
    const skin = this.mat(pick(SKINS));
    const pants = this.mat(new THREE.Color(teamColor).multiplyScalar(0.35).getHex());
    const dark = this.mat(0x15171d);
    const white = this.mat(0xffffff);
    const gear = this.mat(new THREE.Color(teamColor).multiplyScalar(0.6).getHex());
    const accent = this.mat(new THREE.Color(teamColor).lerp(new THREE.Color(0xffffff), 0.45).getHex());

    for (const [leg, x] of [[this.legL, -0.26], [this.legR, 0.26]] as const) {
      leg.position.set(x, 1, 0);
      leg.add(part(pants, 0.5, 0.82, 0.52, 0, -0.41, 0));
      leg.add(part(dark, 0.52, 0.2, 0.6, 0, -0.9, 0.04));
    }

    const torso = part(shirt, 1.06, 1.04, 0.56, 0, 1.52, 0);
    const stripe = part(accent, 1.08, 0.14, 0.58, 0, 1.78, 0, false);
    const belt = part(dark, 1.08, 0.12, 0.6, 0, 1.06, 0);
    const buckle = part(this.mat(0xffd23f), 0.18, 0.1, 0.04, 0, 1.06, 0.31, false);
    const head = part(skin, 0.84, 0.8, 0.8, 0, 2.46, 0);
    // face: eyes with highlights + smile
    const face = new THREE.Group();
    for (const ex of [-0.17, 0.17]) {
      face.add(part(dark, 0.13, 0.2, 0.03, ex, 2.53, 0.41, false));
      face.add(part(white, 0.05, 0.06, 0.03, ex + 0.03, 2.58, 0.425, false));
    }
    face.add(part(dark, 0.3, 0.05, 0.03, 0, 2.3, 0.41, false));
    face.add(part(dark, 0.05, 0.08, 0.03, -0.16, 2.33, 0.41, false));
    face.add(part(dark, 0.05, 0.08, 0.03, 0.16, 2.33, 0.41, false));

    const hats: THREE.Object3D[] = [];
    if (hat === 'helmet') {
      hats.push(part(gear, 0.94, 0.3, 0.94, 0, 2.94, -0.02), part(gear, 0.94, 0.08, 0.22, 0, 2.81, 0.48));
    } else if (hat === 'cap') {
      hats.push(part(shirt, 0.9, 0.22, 0.88, 0, 2.95, 0), part(shirt, 0.86, 0.07, 0.38, 0, 2.86, 0.56), part(white, 0.2, 0.14, 0.03, 0, 2.96, 0.45, false));
    } else if (hat === 'beanie') {
      hats.push(part(accent, 0.9, 0.3, 0.9, 0, 2.95, 0), part(gear, 0.92, 0.1, 0.92, 0, 2.82, 0));
    } else {
      const hair = this.mat(pick(HAIR));
      hats.push(part(hair, 0.9, 0.2, 0.88, 0, 2.93, -0.02), part(hair, 0.9, 0.5, 0.18, 0, 2.62, -0.39));
    }

    for (const [arm, x, rz] of [[this.armR, 0.72, 0], [this.armL, -0.72, -0.45]] as const) {
      arm.position.set(x, 1.95, 0);
      arm.add(part(shirt, 0.4, 0.42, 0.4, 0, -0.2, 0));
      arm.add(part(skin, 0.36, 0.56, 0.36, 0, -0.66, 0));
      arm.rotation.set(-Math.PI / 2, 0, rz);
    }

    this.gun.position.set(0.4, 1.95, 1);
    this.setWeapon(weapon);

    this.body.add(this.legL, this.legR, torso, stripe, belt, buckle, head, face, ...hats, this.armL, this.armR, this.gun);
    this.root.add(this.body);
    this.root.scale.setScalar(MODEL_SCALE * scale);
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
    return (0.55 + this.gunLen) * this.root.scale.x;
  }

  kick(): void {
    this.recoil = 1;
  }

  private ghosted = false;

  /** Half see-through while hiding in a bush. */
  setGhost(on: boolean): void {
    if (on === this.ghosted) return;
    this.ghosted = on;
    for (const m of this.mats) {
      m.transparent = on;
      m.opacity = on ? 0.45 : 1;
    }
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
    this.root.visible = a.alive && !a.isPlayer && (a.team === 0 || a.visible[0]);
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
  armor = 0;
  /** jump-pad flight in progress */
  jump: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number } | null = null;
  jumpCooldown = 0;
  inBush = false;
  lastShot = -10;
  /** can team 0 / team 1 currently see this character? */
  readonly visible: [boolean, boolean] = [true, true];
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
