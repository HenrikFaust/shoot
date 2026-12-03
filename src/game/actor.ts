import * as THREE from 'three';
import { toon } from './toon';
import { WeaponDef, WeaponState } from './weapons';
import { buildGun } from './gunModel';
import type { BotBrain } from './bot';
import { Look, randomLook, resolveLook } from './looks';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const TEAM_COLORS = [0x3b82f6, 0xef4444] as const;
export const TEAM_CSS = ['#4f93ff', '#ff5a5a'] as const;
export const RADIUS = 0.6;
export const MODEL_SCALE = 1;
/** height of the gun / bullets above the floor */
export const GUN_Y = 1.95 * MODEL_SCALE;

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

/** Many small boxes of one material baked into a single mesh (one draw call for all the gear). */
type Bit = [number, number, number, number, number, number];
function bits(mat: THREE.Material, list: Bit[], geos: THREE.BufferGeometry[]): THREE.Mesh {
  const m4 = new THREE.Matrix4();
  const parts = list.map(([sx, sy, sz, x, y, z]) => box.clone().applyMatrix4(m4.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz))));
  const geo = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  geos.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

export type { HatStyle } from './looks';
export type Gesture = 'none' | 'idle' | 'wave' | 'cheer' | 'dance' | 'salute' | 'spin' | 'flex'
  | 'bow' | 'pump' | 'gunspin' | 'floss' | 'backflip';
const HAPPY_GESTURES = new Set<Gesture>(['cheer', 'dance', 'wave', 'flex', 'spin', 'salute', 'bow', 'pump', 'gunspin', 'floss', 'backflip']);

/** Blocky Roblox-style character built from boxes. Faces +z. */
export class CharacterModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private gun = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private phase = 0;
  private recoil = 0;
  private flashT = 0;
  private flashing = false;
  private gunLen = 1;
  /** menu / podium animation; 'none' = normal gameplay pose */
  gesture: Gesture = 'none';
  /** set by the game each frame */
  reloading = false;
  private reloadBlend = 0;
  private flinchT = 0;
  private gt = Math.random() * 10;
  private geos: THREE.BufferGeometry[] = [];
  /** mouth / brow variants for the face expressions (null for masks and helmets) */
  private face: { base: THREE.Group; happy: THREE.Group; hurt: THREE.Group; brows: THREE.Mesh[] } | null = null;
  private hurtT = 0;

  constructor(teamColor: number, weapon: WeaponDef, lookIn: Look = randomLook(), scale = 1) {
    const look = resolveLook(lookIn);
    const team = new THREE.Color(teamColor);
    const shirt = this.mat(look.torso ?? teamColor);
    const skin = this.mat(look.skin);
    const pants = this.mat(look.pants || team.clone().multiplyScalar(0.35).getHex());
    const dark = this.mat(0x15171d);
    const white = this.mat(0xffffff);
    const gear = this.mat(team.clone().multiplyScalar(0.6).getHex());
    // with a costume the team colour lives on the stripe so teams stay readable
    const accent = this.mat(look.torso !== undefined ? teamColor : team.clone().lerp(new THREE.Color(0xffffff), 0.45).getHex());
    const hairM = this.mat(look.hatColor);

    for (const [leg, x] of [[this.legL, -0.26], [this.legR, 0.26]] as const) {
      leg.position.set(x, 1, 0);
      leg.add(part(pants, 0.5, 0.82, 0.52, 0, -0.41, 0));
      leg.add(part(dark, 0.52, 0.2, 0.6, 0, -0.9, 0.04));
    }

    const torso = part(shirt, 1.06, 1.04, 0.56, 0, 1.52, 0);
    const stripe = part(accent, 1.08, look.torso !== undefined ? 0.2 : 0.14, 0.58, 0, 1.78, 0, false);
    const belt = part(dark, 1.08, 0.12, 0.6, 0, 1.06, 0);
    const buckle = part(this.mat(0xffd23f), 0.18, 0.1, 0.04, 0, 1.06, 0.31, false);
    const head = part(skin, 0.84, 0.8, 0.8, 0, 2.46, 0);
    const extras: THREE.Object3D[] = [];
    const add = (...o: THREE.Object3D[]) => extras.push(...o);

    // ---- face
    const eyes = (color: THREE.Material, h = 0.2) => {
      for (const ex of [-0.17, 0.17]) {
        add(part(color, 0.13, h, 0.03, ex, 2.53, 0.41, false));
        if (color === dark) add(part(white, 0.05, 0.06, 0.03, ex + 0.03, 2.58, 0.425, false));
      }
    };
    // expressive faces get brows plus a happy and a hurt mouth that swap in during play
    const expressive = !['cool', 'ninja', 'robot', 'pirate'].includes(look.face);
    const base = new THREE.Group();
    const mouthAdd = (...o: THREE.Object3D[]) => (expressive ? base.add(...o) : add(...o));
    switch (look.face) {
      case 'grin':
        eyes(dark);
        mouthAdd(part(dark, 0.4, 0.14, 0.03, 0, 2.3, 0.41, false), part(white, 0.34, 0.06, 0.03, 0, 2.33, 0.42, false));
        break;
      case 'serious':
        eyes(dark, 0.14);
        mouthAdd(part(dark, 0.22, 0.05, 0.03, 0, 2.3, 0.41, false));
        break;
      case 'cool':
        add(part(dark, 0.7, 0.14, 0.04, 0, 2.54, 0.42, false));
        add(part(dark, 0.26, 0.05, 0.03, 0.04, 2.3, 0.41, false));
        break;
      case 'surprised':
        eyes(dark, 0.24);
        mouthAdd(part(dark, 0.12, 0.14, 0.03, 0, 2.29, 0.41, false));
        break;
      case 'ninja':
        add(part(dark, 0.86, 0.82, 0.82, 0, 2.46, 0));
        add(part(skin, 0.86, 0.16, 0.83, 0, 2.54, 0, false));
        for (const ex of [-0.17, 0.17]) add(part(dark, 0.12, 0.08, 0.03, ex, 2.54, 0.43, false));
        break;
      case 'robot':
        for (const ex of [-0.17, 0.17]) add(part(this.mat(0x3fcf6e), 0.16, 0.12, 0.03, ex, 2.53, 0.41, false));
        add(part(dark, 0.4, 0.12, 0.03, 0, 2.3, 0.41, false));
        for (const gx of [-0.12, 0, 0.12]) add(part(this.mat(0x9aa5b5), 0.03, 0.12, 0.035, gx, 2.3, 0.415, false));
        break;
      case 'pirate':
        eyes(dark);
        add(part(dark, 0.2, 0.2, 0.04, 0.17, 2.53, 0.42, false), part(dark, 0.84, 0.04, 0.03, 0, 2.62, 0.41, false));
        add(part(this.mat(0x5a3a22), 0.6, 0.24, 0.1, 0, 2.18, 0.39));
        break;
      default:
        eyes(dark);
        mouthAdd(part(dark, 0.3, 0.05, 0.03, 0, 2.3, 0.41, false));
        mouthAdd(part(dark, 0.05, 0.08, 0.03, -0.16, 2.33, 0.41, false), part(dark, 0.05, 0.08, 0.03, 0.16, 2.33, 0.41, false));
    }
    const masked = look.hat === 'astronaut' || look.hat === 'knight' || look.face === 'ninja' || look.face === 'robot';
    if (!masked) {
      // nose and cheeks
      add(part(this.mat(new THREE.Color(look.skin).offsetHSL(0, 0.05, -0.08).getHex()), 0.12, 0.12, 0.06, 0, 2.42, 0.42, false));
      if (look.face !== 'cool') for (const cx of [-0.27, 0.27]) add(part(this.mat(new THREE.Color(look.skin).lerp(new THREE.Color(0xff7a7a), 0.35).getHex()), 0.12, 0.06, 0.02, cx, 2.38, 0.405, false));
    }
    if (expressive && !masked) {
      const brows: THREE.Mesh[] = [];
      for (const bx of [-0.17, 0.17]) {
        const b = part(look.face === 'serious' ? dark : this.mat(0x3a2a20), 0.2, 0.05, 0.03, bx, 2.68, 0.41, false);
        if (look.face === 'serious') b.rotation.z = bx < 0 ? -0.25 : 0.25;
        b.userData.base = b.rotation.z;
        brows.push(b);
        add(b);
      }
      const happy = new THREE.Group();
      happy.add(part(dark, 0.36, 0.16, 0.03, 0, 2.29, 0.41, false), part(white, 0.3, 0.05, 0.03, 0, 2.34, 0.42, false), part(this.mat(0xe85a6a), 0.16, 0.05, 0.03, 0, 2.24, 0.42, false));
      const hurt = new THREE.Group();
      for (const [hx, hy] of [[-0.12, 2.28], [-0.04, 2.31], [0.04, 2.28], [0.12, 2.31]] as const) hurt.add(part(dark, 0.09, 0.05, 0.03, hx, hy, 0.41, false));
      happy.visible = hurt.visible = false;
      add(base, happy, hurt);
      this.face = { base, happy, hurt, brows };
    }

    // ---- head wear
    switch (look.hat) {
      case 'helmet':
        add(part(gear, 0.94, 0.3, 0.94, 0, 2.94, -0.02), part(gear, 0.94, 0.08, 0.22, 0, 2.81, 0.48));
        break;
      case 'cap':
        add(part(shirt, 0.9, 0.22, 0.88, 0, 2.95, 0), part(shirt, 0.86, 0.07, 0.38, 0, 2.86, 0.56), part(white, 0.2, 0.14, 0.03, 0, 2.96, 0.45, false));
        break;
      case 'beanie':
        add(part(hairM, 0.9, 0.3, 0.9, 0, 2.95, 0), part(gear, 0.92, 0.1, 0.92, 0, 2.82, 0), part(white, 0.16, 0.12, 0.16, 0, 3.15, 0));
        break;
      case 'hair':
        add(part(hairM, 0.9, 0.2, 0.88, 0, 2.93, -0.02), part(hairM, 0.9, 0.5, 0.18, 0, 2.62, -0.39));
        break;
      case 'hairLong':
        add(part(hairM, 0.92, 0.22, 0.9, 0, 2.94, -0.02), part(hairM, 0.92, 0.95, 0.2, 0, 2.42, -0.4));
        add(part(hairM, 0.12, 0.6, 0.6, -0.46, 2.6, -0.05), part(hairM, 0.12, 0.6, 0.6, 0.46, 2.6, -0.05));
        break;
      case 'mohawk':
        add(part(hairM, 0.2, 0.36, 0.86, 0, 3.02, -0.02));
        break;
      case 'headband':
        add(part(hairM, 0.9, 0.16, 0.88, 0, 2.93, -0.02), part(accent, 0.88, 0.1, 0.84, 0, 2.76, 0), part(accent, 0.1, 0.24, 0.06, -0.2, 2.62, -0.44));
        break;
      case 'ninja':
        add(part(this.mat(0xe03b3b), 0.88, 0.1, 0.84, 0, 2.76, 0), part(this.mat(0xe03b3b), 0.08, 0.32, 0.06, 0.18, 2.6, -0.45), part(this.mat(0xe03b3b), 0.08, 0.28, 0.06, 0.06, 2.6, -0.45));
        break;
      case 'astronaut': {
        const glass = toon({ color: 0x2b4b7a, transparent: true, opacity: 0.55 });
        this.mats.push(glass);
        add(part(this.mat(0xf1f4f8), 1.04, 1.02, 1.0, 0, 2.5, -0.02), part(glass, 0.8, 0.5, 0.05, 0, 2.5, 0.5, false));
        add(part(this.mat(0xff8a1f), 0.1, 0.1, 0.1, 0.4, 3.0, 0));
        break;
      }
      case 'pirate':
        add(part(dark, 1.2, 0.12, 0.9, 0, 2.88, 0), part(dark, 0.8, 0.34, 0.7, 0, 3.08, 0), part(white, 0.14, 0.14, 0.03, 0, 3.08, 0.36, false));
        break;
      case 'robot':
        add(part(this.mat(0x5d6a86), 0.06, 0.4, 0.06, 0, 3.05, 0), part(this.mat(0xef4444), 0.14, 0.14, 0.14, 0, 3.28, 0));
        add(part(this.mat(0x5d6a86), 0.1, 0.24, 0.24, -0.46, 2.46, 0), part(this.mat(0x5d6a86), 0.1, 0.24, 0.24, 0.46, 2.46, 0));
        break;
      case 'chef':
        add(part(white, 0.9, 0.16, 0.88, 0, 2.92, 0), part(white, 0.72, 0.5, 0.7, 0, 3.24, 0), part(white, 0.86, 0.14, 0.84, 0, 3.5, 0));
        break;
      case 'knight':
        add(part(this.mat(0xc9d1de), 0.96, 0.96, 0.96, 0, 2.5, -0.02), part(dark, 0.6, 0.08, 0.03, 0, 2.55, 0.5, false), part(this.mat(0xe03b3b), 0.14, 0.4, 0.6, 0, 3.12, -0.1));
        break;
      default:
        break;
    }

    // ---- accessories
    if (look.accessory === 'backpack') {
      add(part(look.hat === 'astronaut' ? this.mat(0xc9d1de) : gear, 0.8, 0.8, 0.34, 0, 1.6, -0.46), part(dark, 0.6, 0.12, 0.36, 0, 1.3, -0.47, false));
    } else if (look.accessory === 'scarf') {
      add(part(accent, 0.96, 0.18, 0.66, 0, 2.06, 0), part(accent, 0.18, 0.4, 0.08, 0.24, 1.86, 0.32));
    } else if (look.accessory === 'cape') {
      add(part(this.mat(look.torso !== undefined ? teamColor : team.clone().multiplyScalar(0.75).getHex()), 1.02, 1.3, 0.08, 0, 1.4, -0.34));
    }

    // ---- gear: chest pockets, collar, belt pouches, a small pack with straps
    const shirtDark = this.mat(new THREE.Color(look.torso ?? teamColor).offsetHSL(0, 0, -0.1).getHex());
    const pouch = this.mat(team.clone().multiplyScalar(0.45).lerp(new THREE.Color(0x6b5a3a), 0.5).getHex());
    const shirtBits: Bit[] = [[0.26, 0.22, 0.04, -0.25, 1.62, 0.29], [0.26, 0.22, 0.04, 0.25, 1.62, 0.29]];
    if (look.accessory !== 'scarf') shirtBits.push([0.6, 0.1, 0.5, 0, 2.06, 0]);
    add(bits(shirtDark, shirtBits, this.geos));
    const pouches: Bit[] = [[0.22, 0.22, 0.14, -0.38, 1.02, 0.3], [0.22, 0.22, 0.14, 0.38, 1.02, 0.3], [0.2, 0.24, 0.16, -0.56, 1.0, 0.05]];
    const pack = look.accessory === 'none';
    if (pack) pouches.push([0.64, 0.58, 0.26, 0, 1.6, -0.4], [0.5, 0.16, 0.1, 0, 1.36, -0.55]);
    add(bits(pouch, pouches, this.geos));
    if (pack) add(bits(dark, [[0.1, 0.92, 0.04, -0.28, 1.6, 0.29], [0.1, 0.92, 0.04, 0.28, 1.6, 0.29], [0.1, 0.6, 0.62, -0.28, 1.95, 0], [0.1, 0.6, 0.62, 0.28, 1.95, 0]], this.geos));
    // knee pads, a holster on the right thigh and lighter soles
    const sole = this.mat(0x5a5f6b);
    for (const leg of [this.legL, this.legR]) {
      leg.add(bits(gear, [[0.38, 0.22, 0.08, 0, -0.5, 0.27]], this.geos));
      leg.add(bits(sole, [[0.54, 0.06, 0.62, 0, -0.98, 0.04]], this.geos));
    }
    this.legR.add(bits(dark, [[0.14, 0.34, 0.3, 0.3, -0.26, 0.02]], this.geos));

    const gloves = look.hat === 'robot' || look.hat === 'knight' ? shirt : this.mat(0x2b2f3a);
    for (const [arm, x, rz] of [[this.armR, 0.72, 0], [this.armL, -0.72, -0.45]] as const) {
      arm.position.set(x, 1.95, 0);
      arm.add(part(shirt, 0.4, 0.42, 0.4, 0, -0.2, 0));
      arm.add(part(look.hat === 'robot' || look.hat === 'knight' ? shirt : skin, 0.36, 0.48, 0.36, 0, -0.62, 0));
      // sleeve cuff, a glove with a thumb
      arm.add(bits(shirtDark, [[0.42, 0.1, 0.42, 0, -0.4, 0]], this.geos));
      arm.add(part(gloves, 0.4, 0.26, 0.4, 0, -0.98, 0));
      arm.add(bits(gloves, [[0.12, 0.16, 0.14, x > 0 ? -0.2 : 0.2, -0.92, 0.12]], this.geos));
      arm.rotation.set(-Math.PI / 2, 0, rz);
    }

    this.gun.position.set(0.4, 1.95, 1);
    this.setWeapon(weapon);

    this.body.add(this.legL, this.legR, torso, stripe, belt, buckle, head, ...extras, this.armL, this.armR, this.gun);
    this.root.add(this.body);
    this.root.scale.setScalar(MODEL_SCALE * scale);
  }

  private mat(color: number) {
    const m = toon({ color });
    this.mats.push(m);
    return m;
  }

  /** pass skin id for the gun (player only) */
  skin: string | undefined;

  setWeapon(def: WeaponDef, skin = this.skin): void {
    this.skin = skin;
    this.gunLen = def.gunLength;
    this.gun.clear();
    const g = buildGun(def, true, skin);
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

  private applyGesture(dt: number): void {
    this.gt += dt;
    const t = this.gt, g = this.gesture;
    this.armL.rotation.set(-Math.PI / 2, 0, -0.45);
    this.armR.rotation.y = this.armR.rotation.z = 0;
    this.gun.rotation.set(0, 0, 0);
    this.gun.position.x = 0.4;
    this.body.rotation.y = 0;
    this.body.scale.y = 1;
    this.body.position.x = this.body.position.z = 0;
    this.body.rotation.z = 0;
    if (g === 'none') return;
    // relaxed 'low ready': gun angled down across the body instead of a stiff T-pose
    this.armR.rotation.set(-0.95 + Math.sin(t * 2.2) * 0.03, 0, 0.35);
    this.armL.rotation.set(-1.15, 0, -0.75);
    this.gun.rotation.set(0.55, -0.5, 0);
    this.gun.position.x = 0.15;
    // gentle breathing for every menu pose
    this.body.scale.y = 1 + Math.sin(t * 2.2) * 0.012;
    if (g === 'wave') {
      this.armL.rotation.set(-Math.PI * 0.95, 0, -0.35 + Math.sin(t * 9) * 0.35);
    } else if (g === 'cheer') {
      this.armL.rotation.set(-Math.PI * 0.95, 0, -0.2);
      this.armR.rotation.set(-Math.PI * 0.88 + Math.sin(t * 7) * 0.12, 0, 0);
      this.gun.rotation.set(0, 0, 0);
      this.gun.position.x = 0.4;
      this.body.position.y = Math.abs(Math.sin(t * 6)) * 0.35;
    } else if (g === 'dance') {
      this.body.rotation.y = Math.sin(t * 4) * 0.45;
      this.body.position.y = Math.abs(Math.sin(t * 8)) * 0.12;
      this.legL.rotation.x = Math.sin(t * 8) * 0.4;
      this.legR.rotation.x = -Math.sin(t * 8) * 0.4;
      this.armL.rotation.set(-Math.PI / 2 - Math.sin(t * 8) * 0.6, 0, -0.6);
    } else if (g === 'spin') {
      this.body.rotation.y = t * 9;
      this.body.position.y = Math.abs(Math.sin(t * 4.5)) * 0.25;
    } else if (g === 'flex') {
      this.armL.rotation.set(-Math.PI * 0.85, 0, -1.1 + Math.sin(t * 6) * 0.15);
      this.armR.rotation.set(-Math.PI * 0.85, 0, 1.1 - Math.sin(t * 6) * 0.15);
      this.gun.position.x = 0.4;
      this.gun.rotation.set(0, 0, 0);
      this.body.scale.set(1.04 + Math.sin(t * 6) * 0.03, 1, 1.04);
    } else if (g === 'salute') {
      this.armL.rotation.set(-Math.PI * 0.72, 0.4, 0.95);
    } else if (g === 'bow') {
      // deep theatrical bow, free hand across the chest
      const k = Math.max(0, Math.sin(((t % 2.4) / 2.4) * Math.PI)) ** 0.6;
      const a = k * 0.75, hip = 1.0;
      this.body.rotation.x = a;
      this.body.position.y = hip - hip * Math.cos(a);
      this.body.position.z = hip * Math.sin(a) * 0.4;
      this.armL.rotation.set(-1.2, 0.6, 0.9);
    } else if (g === 'pump') {
      // jumping fist pumps
      const j = Math.abs(Math.sin(t * 5));
      this.body.position.y = j * 0.55;
      this.armL.rotation.set(-Math.PI * 0.95 + (1 - j) * 0.5, 0, -0.25);
      this.armR.rotation.set(-Math.PI * 0.8, 0, 0.1);
      this.gun.rotation.set(-0.3, 0, 0);
      this.legL.rotation.x = -j * 0.5;
      this.legR.rotation.x = -j * 0.2;
    } else if (g === 'gunspin') {
      // twirl the gun like a cowboy, then a quick pose
      const c = t % 2.6;
      this.armR.rotation.set(-1.25, 0, 0.15);
      this.gun.position.x = 0.4;
      if (c < 1.8) this.gun.rotation.set(-c * 16, 0, 0);
      else {
        this.gun.rotation.set(-Math.PI / 2, 0, 0);
        this.armR.rotation.set(-Math.PI * 0.9, 0, 0.2);
      }
      this.armL.rotation.set(-0.3, 0, -0.5);
      this.body.rotation.y = Math.sin(t * 1.5) * 0.15;
    } else if (g === 'floss') {
      const w = Math.sin(t * 9);
      this.body.position.x = -w * 0.18;
      this.body.rotation.z = w * 0.08;
      this.armL.rotation.set(-0.25, 0, -0.2 + w * 0.7);
      this.armR.rotation.set(-0.25, 0, -0.2 + w * 0.7);
      this.gun.rotation.set(1.2, 0, 0);
      this.legL.rotation.x = 0;
      this.legR.rotation.x = 0;
    } else if (g === 'backflip') {
      // crouch, flip, land, arms up
      const c = t % 2.4, mid = 1.4;
      let a = 0, jump = 0, crouch = 0;
      if (c < 0.3) crouch = Math.sin((c / 0.3) * Math.PI) * 0.18;
      else if (c < 1.0) {
        const u = (c - 0.3) / 0.7;
        a = -u * Math.PI * 2;
        jump = Math.sin(u * Math.PI) * 1.5;
      }
      this.body.rotation.x = a;
      this.body.position.y = jump - crouch + mid - mid * Math.cos(a);
      this.body.position.z = -mid * Math.sin(a);
      this.body.scale.y = 1 - crouch;
      if (c >= 1.0) {
        this.armL.rotation.set(-Math.PI * 0.95, 0, -0.3);
        this.armR.rotation.set(-Math.PI * 0.85, 0, 0.2);
        this.gun.rotation.set(0, 0, 0);
        this.gun.position.x = 0.4;
      } else {
        this.armL.rotation.set(-Math.PI * 0.6, 0, -0.6);
      }
    }
  }

  /** short lean-back when hit */
  flinch(): void {
    this.flinchT = 0.2;
    this.hurtT = 0.6;
  }

  /** Soft warm tint that fades out, instead of a hard white blink. */
  hitFlash(): void {
    this.flashT = FLASH_TIME;
  }

  /** happy while celebrating, grimacing for a moment after a hit */
  private updateFace(dt: number): void {
    const f = this.face;
    if (!f) return;
    this.hurtT = Math.max(0, this.hurtT - dt);
    const happy = this.hurtT <= 0 && HAPPY_GESTURES.has(this.gesture);
    const hurt = this.hurtT > 0;
    f.base.visible = !happy && !hurt;
    f.happy.visible = happy;
    f.hurt.visible = hurt;
    f.brows.forEach((b, i) => {
      const side = i === 0 ? -1 : 1;
      b.position.y = 2.68 + (happy ? 0.05 : 0) + (hurt ? 0.02 : 0);
      if (hurt) b.rotation.z = side * -0.35;
      else if (happy) b.rotation.z = side * 0.12;
      else b.rotation.z = b.userData.base as number;
    });
  }

  update(dt: number, speed01: number): void {
    this.updateFace(dt);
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
    this.applyGesture(dt);
    if (this.gesture !== 'none') return;
    // walking: body rolls side to side, free arm swings
    const walk = Math.min(1, speed01);
    this.body.rotation.z = Math.sin(this.phase) * 0.07 * walk;
    this.armL.rotation.x += Math.sin(this.phase) * 0.25 * walk;
    // reloading: gun tips down, free hand reaches for the magazine
    this.reloadBlend += ((this.reloading ? 1 : 0) - this.reloadBlend) * Math.min(1, dt * 12);
    if (this.reloadBlend > 0.01) {
      const r = this.reloadBlend;
      this.gun.rotation.x = 0.7 * r;
      this.gun.rotation.z = Math.sin(this.gt * 10) * 0.15 * r;
      this.armR.rotation.x += 0.5 * r;
      this.armL.rotation.set(-Math.PI / 2 + 0.6 * r, 0, -0.45 - 0.5 * r);
    }
    // hit flinch: lean back and squash
    if (this.flinchT > 0) {
      this.flinchT -= dt;
      const f = Math.max(0, this.flinchT / 0.2);
      this.body.rotation.x -= 0.35 * f;
      this.body.scale.set(1 + 0.08 * f, 1 - 0.08 * f, 1 + 0.08 * f);
    } else {
      this.body.scale.set(1, 1, 1);
    }

    if (this.flashT > 0 || this.flashing) {
      this.flashT = Math.max(0, this.flashT - dt);
      const k = this.flashT / FLASH_TIME;
      // quick rise, smooth ease-out
      const a = k * k * 0.55;
      this.flashing = this.flashT > 0;
      for (const m of this.mats) m.emissive.setRGB(a, a * 0.42, a * 0.3);
    }
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
    for (const g of this.geos) g.dispose();
  }
}

const FLASH_TIME = 0.22;

/**
 * Minimal health bar: a thin strip above the head. For others it only shows up
 * for a few seconds after their HP changes; your own one is always there (it
 * replaces the HUD corner). A white trail drains to show each hit, and a second,
 * thinner strip on top shows shields (vest armor plus an active shield bubble).
 */
const SHIELD_MAX = 50;
const ROW_SHIELD_Y = 0.22;

export class HpBar {
  readonly root = new THREE.Group();
  private fill: THREE.Mesh;
  private trail: THREE.Mesh;
  private shieldRow = new THREE.Group();
  private shieldFill: THREE.Mesh;
  private bgMat: THREE.MeshBasicMaterial;
  private fillMat: THREE.MeshBasicMaterial;
  private trailMat: THREE.MeshBasicMaterial;
  private shieldMat: THREE.MeshBasicMaterial;
  private baseColor: number;
  private lastHp = -1;
  private lastShield = -1;
  private trailF = 1;
  private trailHoldUntil = 0;
  private showUntil = -1;
  private lastT = 0;

  constructor(color: number) {
    // bright, untoned colors so the strip pops against sand, grass and snow
    this.baseColor = color === TEAM_COLORS[0] ? 0x5cc2ff : color === TEAM_COLORS[1] ? 0xff5e5e : color;
    const mat = (c: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, depthTest: false, toneMapped: false });
    this.bgMat = mat(0x10131c);
    this.fillMat = mat(this.baseColor);
    this.trailMat = mat(0xffffff);
    this.shieldMat = mat(0xc9f4ff);
    const bg = new THREE.Mesh(barGeo, this.bgMat);
    this.trail = new THREE.Mesh(barGeo, this.trailMat);
    this.fill = new THREE.Mesh(barGeo, this.fillMat);
    // dark frame around the strip so a red bar still reads on a red character
    bg.scale.set(1.04, 1.45, 1);
    bg.renderOrder = 10;
    this.trail.renderOrder = 11;
    this.fill.renderOrder = 12;
    this.root.add(bg, this.trail, this.fill);
    // shield row: half as thick, sits right on top
    const sbg = new THREE.Mesh(barGeo, this.bgMat);
    sbg.scale.set(1.04, 0.85, 1);
    sbg.renderOrder = 10;
    this.shieldFill = new THREE.Mesh(barGeo, this.shieldMat);
    this.shieldFill.scale.y = 0.5;
    this.shieldFill.renderOrder = 12;
    this.shieldRow.add(sbg, this.shieldFill);
    this.shieldRow.position.y = ROW_SHIELD_Y;
    this.root.add(this.shieldRow);
    this.root.scale.set(0.85, 0.75, 1);
    this.root.visible = false;
  }

  private static place(m: THREE.Mesh, f: number): void {
    m.scale.x = Math.max(0.001, f);
    m.position.x = -(1 - f) * 0.65;
  }

  update(a: Actor, cam: THREE.Camera, now: number): void {
    const dt = Math.min(0.1, Math.max(0, now - this.lastT));
    this.lastT = now;
    const f = Math.max(0, Math.min(1, a.hp / a.maxHp));
    const shield = a.armor + (now < a.shieldUntil ? Math.max(0, a.shieldHp) : 0);
    if (!a.alive) {
      this.root.visible = false;
      this.lastHp = -1;
      this.lastShield = -1;
      this.showUntil = -1;
      this.trailF = f;
      return;
    }
    if (this.lastHp >= 0 && (a.hp !== this.lastHp || shield !== this.lastShield)) {
      this.showUntil = now + 3;
      if (a.hp < this.lastHp || shield < this.lastShield) this.trailHoldUntil = now + 0.35;
    }
    this.lastHp = a.hp;
    this.lastShield = shield;
    // the white trail waits a moment, then drains down to the real value
    if (this.trailF < f) this.trailF = f;
    else if (now > this.trailHoldUntil) this.trailF = Math.max(f, this.trailF - dt * 1.4);

    // your own bar is always shown; green, turning red when you are low
    const fade = a.isPlayer ? 1 : Math.min(1, (this.showUntil - now) / 0.4);
    this.root.visible = fade > 0 && (a.isPlayer || a.team === 0 || a.visible[0]);
    if (!this.root.visible) return;
    this.root.position.set(a.pos.x, 3.75, a.pos.z);
    this.root.quaternion.copy(cam.quaternion);
    if (a.isPlayer) this.fillMat.color.setHex(f <= 0.35 ? (Math.sin(now * 10) > 0 ? 0xff5e5e : 0xff9a3c) : 0x6dff8e);
    else this.fillMat.color.setHex(this.baseColor);
    this.bgMat.opacity = 0.55 * fade;
    this.fillMat.opacity = fade;
    this.trailMat.opacity = fade;
    this.shieldMat.opacity = fade;
    HpBar.place(this.fill, f);
    HpBar.place(this.trail, this.trailF);
    this.shieldRow.visible = shield > 0;
    if (shield > 0) HpBar.place(this.shieldFill, Math.min(1, shield / SHIELD_MAX));
  }

  dispose(): void {
    this.bgMat.dispose();
    this.fillMat.dispose();
    this.trailMat.dispose();
    this.shieldMat.dispose();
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
  grenades = 0;
  /** no grenade spam: one throw every 2 s */
  grenadeReadyAt = 0;
  /** 'super ready' sound already played for this charge */
  superReadyShown = false;
  shieldUntil = 0;
  shieldHp = 0;
  shieldMesh: THREE.Mesh | null = null;
  wantGrenade = false;
  /** where a bot wants its grenade to land (players aim themselves) */
  grenadeAt: THREE.Vector3 | null = null;
  /** who hurt this character last, and when (bots use it to protect each other) */
  lastAttacker: Actor | null = null;
  lastHurtAt = -99;
  /** 0..1, fills with damage dealt */
  superCharge = 0;
  wantSuper = false;
  rapidUntil = 0;
  slowUntil = 0;
  dash: { dx: number; dz: number; t: number } | null = null;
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
  /** primary and secondary; `weapon` is the one in hand */
  loadout: WeaponState[];
  slot = 0;
  /** no shooting while the new weapon comes up */
  swapReadyAt = 0;
  /** remaining shots of a burst and when the next one fires */
  burstLeft = 0;
  burstAt = 0;
  /** Adrenaline super: run faster until */
  speedUntil = 0;
  /** who fights whom: same squad = friends (Showdown has 5 squads, other modes squad = team) */
  squad: number;
  /** collected power cubes (Showdown): +10% damage and +10 max HP each */
  power = 0;
  /** match stats for the MVP screen */
  damageDealt = 0;
  bestMulti = 0;
  readonly model: CharacterModel;
  readonly hpBar: HpBar;
  brain: BotBrain | null = null;
  readonly look: Look;
  /** friends match: party id of the friend steering this character from another device */
  peer?: string;
  /** a real person (you or a friend), not a bot */
  human = false;
  /** goes up on every respawn, so a friend's device knows when to teleport */
  life = 0;
  /** friends match: where the host last saw this character (smoothed towards on the friend's screen) */
  netTo: { x: number; z: number; f: number; y: number } | null = null;

  constructor(public name: string, public team: 0 | 1, public isPlayer: boolean, weapon: WeaponDef, weaponLevel = 1, look?: Look) {
    this.weapon = new WeaponState(weapon, weaponLevel);
    this.loadout = [this.weapon];
    this.squad = team;
    this.look = look ?? randomLook();
    this.model = new CharacterModel(TEAM_COLORS[team], weapon, this.look);
    this.hpBar = new HpBar(TEAM_COLORS[team]);
  }
}
