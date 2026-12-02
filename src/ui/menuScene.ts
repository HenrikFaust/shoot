import * as THREE from 'three';
import { toon } from '../game/toon';
import gsap from 'gsap';
import { CharacterModel } from '../game/actor';
import { buildGun } from '../game/gunModel';
import { WEAPONS, weaponById } from '../game/weapons';
import { modelSized } from '../game/assets';
import { DEFAULT_LOOK, Look } from '../game/looks';
import { Vfx } from '../game/vfx';

export type MenuView = 'lobby' | 'campaign' | 'armory' | 'weapon' | 'wardrobe' | 'podium';

const ARMORY_X = 60;
const VIEWER_X = 120;
const PODIUM_X = 180;
/** showroom background per weapon */
export const WEAPON_COLORS: Record<string, number> = {
  pistol: 0x8e5cff, smg: 0xff7a2f, rifle: 0x2f6fe4, shotgun: 0xf2a900, sniper: 0x1fa060,
  rocket: 0xe0452b, minigun: 0x3a8f52, crossbow: 0x6a4cc4, water: 0x1f9be0,
};

interface Pose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

function boxMesh(color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), toon({ color }));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

function canvasTexture(draw: (g: CanvasRenderingContext2D) => void, size = 128, repeat: [number, number] = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 3D backdrop for the menus: lobby with your soldier, weapon wall, weapon viewer. */
export class MenuScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  view: MenuView = 'lobby';
  hovered: string | null = null;

  private hero: CharacterModel;
  private heroWeapon = '';
  private rack: { id: string; group: THREE.Group; base: THREE.Vector3 }[] = [];
  private viewerHolder = new THREE.Group();
  private viewerId = '';
  private viewerDecor = new THREE.Group();
  private decorMat = toon({ color: 0xffffff, transparent: true, opacity: 0.22 });
  private sky = new THREE.Color(0x9fd8ff);
  private camPos = new THREE.Vector3(-1, 2.3, 6.8);
  private crew: CharacterModel[] = [];
  private vfx!: Vfx;
  private podiumCrew: CharacterModel[] = [];
  private podiumBack!: THREE.Mesh;
  private nextGestureAt = 2;
  private clouds: THREE.Group[] = [];
  private plane = new THREE.Group();
  private flags: THREE.Mesh[][] = [];
  private camLook = new THREE.Vector3(-2, 1.7, 0);
  private t = 0;
  private raycaster = new THREE.Raycaster();
  private v = new THREE.Vector3();

  constructor() {
    const s = this.scene;
    s.background = new THREE.Color(0x9fd8ff);
    s.fog = new THREE.Fog(0x9fd8ff, 26, 70);
    s.add(new THREE.HemisphereLight(0xffffff, 0x88a070, 1.7));

    this.hero = new CharacterModel(0x3b82f6, weaponById('rifle'), DEFAULT_LOOK);
    this.buildLobby();
    this.buildLife();
    this.buildPodium();
    this.vfx = new Vfx(this.scene);
    this.buildArmory();
    this.buildViewer();
    this.camera.position.copy(this.camPos);
  }

  /** Clouds, a passing plane and waving team flags keep the lobby alive. */
  private buildLife(): void {
    const s = this.scene;
    const white = toon({ color: 0xffffff });
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 9; i++) {
      const c = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const b = new THREE.Mesh(box, white);
        b.scale.set(3 + Math.random() * 3, 1.2 + Math.random(), 2 + Math.random() * 2);
        b.position.set(k * 2.2 - 3, Math.random() * 0.8, Math.random() * 1.5);
        c.add(b);
      }
      c.position.set(-40 + i * 10 + Math.random() * 5, 13 + Math.random() * 6, -28 - Math.random() * 14);
      c.userData.speed = 0.6 + Math.random() * 0.6;
      this.clouds.push(c);
      s.add(c);
    }
    // little blocky plane with a red banner
    const body = toon({ color: 0xffd23f });
    const part = (m: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
      const b = new THREE.Mesh(box, m);
      b.scale.set(sx, sy, sz);
      b.position.set(x, y, z);
      this.plane.add(b);
      return b;
    };
    part(body, 3, 0.7, 0.7, 0, 0, 0);
    part(body, 0.8, 0.12, 4, 0.2, 0.1, 0);
    part(body, 0.4, 0.8, 0.12, -1.4, 0.4, 0);
    part(toon({ color: 0x3b82f6 }), 0.5, 0.5, 0.5, 1.6, 0, 0);
    part(toon({ color: 0xef4444 }), 4, 0.8, 0.05, -4.2, 0, 0);
    this.plane.position.set(-60, 17, -24);
    s.add(this.plane);
    // team flags with segmented cloth that ripples
    ([[-6.5, -4, 0x3b82f6], [6.8, -5, 0xef4444]] as const).forEach(([x, z, color]) => {
      const pole = new THREE.Mesh(box, toon({ color: 0xe6ecf5 }));
      pole.scale.set(0.18, 6, 0.18);
      pole.position.set(x, 3, z);
      s.add(pole);
      const mat = toon({ color });
      const segs: THREE.Mesh[] = [];
      for (let i = 0; i < 6; i++) {
        const seg = new THREE.Mesh(box, mat);
        seg.scale.set(0.42, 1.4, 0.06);
        seg.position.set(x + 0.3 + i * 0.4, 5.2, z);
        s.add(seg);
        segs.push(seg);
      }
      this.flags.push(segs);
    });
  }

  private buildLobby(): void {
    const s = this.scene;
    // Roblox-style baseplate with studs
    const floorTex = canvasTexture((g) => {
      g.fillStyle = '#62b84a';
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#56a841';
      g.beginPath();
      g.arc(32, 32, 14, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#74c95b';
      g.beginPath();
      g.arc(30, 30, 11, 0, Math.PI * 2);
      g.fill();
    }, 64, [60, 60]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), toon({ map: floorTex }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);

    // platform with glowing edge
    s.add(boxMesh(0xe9eef5, 3.6, 0.4, 3.6, 0, 0.2, 0));
    const glow = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.08, 3.7), new THREE.MeshBasicMaterial({ color: 0xff9f1c }));
    // band sits fully below the platform top: coplanar faces were z-fighting (flicker)
    glow.position.y = 0.28;
    s.add(glow);
    s.add(boxMesh(0xffffff, 3.3, 0.1, 3.3, 0, 0.46, 0));

    this.hero.root.position.set(0, 0.5, 0);
    this.hero.root.rotation.y = -0.8;
    s.add(this.hero.root);

    const mates: [number, number, number, number][] = [
      [-2.6, 0, -2.6, -0.1], [2.8, 0, -3.2, -0.7], [-5.5, 0, -7, 0.4], [6, 0, -8, -0.9],
    ];
    mates.forEach(([x, y, z, r], i) => {
      const m = new CharacterModel(i < 2 ? 0x3b82f6 : 0xef4444, WEAPONS[(i + 1) % WEAPONS.length]);
      m.root.position.set(x, y, z);
      m.root.rotation.y = r;
      s.add(m.root);
      m.gesture = 'idle';
      this.crew.push(m);
    });

    // background props: containers, crates, barrels
    // props stay in the background so they frame the crew instead of fighting the menu
    s.add(boxMesh(0xc0392b, 6, 2.6, 2.4, -13, 1.3, -11));
    s.add(boxMesh(0x2e6fb5, 6, 2.6, 2.4, -12.5, 3.9, -11.4));
    s.add(boxMesh(0xe67e22, 2.4, 2.6, 6, 11, 1.3, -9));
    s.add(boxMesh(0x9c6b3a, 1.4, 1.4, 1.4, 4.6, 0.7, -2.4));
    s.add(boxMesh(0x8a5a30, 1.1, 1.1, 1.1, 4.9, 1.95, -2.5));
    // trees and hills in the back
    const trees = ['tree:oak', 'tree:default', 'tree:detailed'];
    ([[-10, -14, 5], [-4, -16, 6], [5, -15, 5.5], [11, -12, 4.5], [-13, -6, 4.8], [14, -4, 5.2], [-8, -9, 4], [9, -8, 4.4]] as const).forEach(([x, z, h], i) => {
      const t = modelSized(trees[i % trees.length], h);
      if (t) {
        t.position.set(x, 0, z);
        t.rotation.y = i * 1.3;
        s.add(t);
      } else {
        s.add(boxMesh(0x8b5a2b, 0.6, h, 0.6, x, h / 2, z));
        s.add(boxMesh(0x3fae49, 2.6, 2.2, 2.6, x, h + 0.8, z));
      }
    });
    ([['building:a', -16, -22, 12], ['building:c', 2, -24, 14], ['building:f', 17, -20, 11]] as const).forEach(([k, x, z, h]) => {
      const b = modelSized(k, h);
      if (b) {
        b.position.set(x, 0, z);
        s.add(b);
      }
    });
    for (const [k, x, z, h] of [['bush:large', -8, -3, 1.4], ['bush:detailed', 6.5, -1, 1.2], ['rock:small', 5.4, 1.6, 0.6]] as const) {
      const b = modelSized(k, h);
      if (b) {
        b.position.set(x, 0, z);
        s.add(b);
      }
    }
    s.add(boxMesh(0x7fcf6a, 50, 6, 4, 0, 1, -26));
    s.add(boxMesh(0x6cc45a, 30, 10, 4, -14, 2, -30));

    const sun = new THREE.DirectionalLight(0xfff3dc, 2.2);
    sun.position.set(6, 14, 9);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -12; sc.right = 12; sc.top = 12; sc.bottom = -12;
    s.add(sun, sun.target);
  }

  private buildArmory(): void {
    const s = this.scene, X = ARMORY_X;
    const peg = canvasTexture((g) => {
      g.fillStyle = '#d9b48a';
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#b48d64';
      for (let y = 8; y < 64; y += 16) for (let x = 8; x < 64; x += 16) g.fillRect(x - 2, y - 2, 4, 4);
    }, 64, [12, 6]);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 0.4), toon({ map: peg }));
    wall.position.set(X, 4, -0.3);
    wall.receiveShadow = true;
    s.add(wall);
    // wooden frame + shelf
    s.add(boxMesh(0x6b4423, 16.6, 0.4, 0.7, X, 8.1, -0.1));
    s.add(boxMesh(0x6b4423, 16.6, 0.4, 0.7, X, 0.2, -0.1));
    s.add(boxMesh(0x6b4423, 0.4, 8, 0.7, X - 8.2, 4, -0.1));
    s.add(boxMesh(0x6b4423, 0.4, 8, 0.7, X + 8.2, 4, -0.1));
    s.add(boxMesh(0x4a3020, 16, 0.2, 1.6, X, 0.1, 1));
    const planks = canvasTexture((g) => {
      g.fillStyle = '#c99a6b';
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#b4875a';
      g.fillRect(0, 30, 64, 4);
    }, 64, [12, 12]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), toon({ map: planks }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(X, 0, 5);
    s.add(floor);

    const slots: [number, number][] = [[-4.9, 6.6], [0, 6.6], [4.9, 6.6], [-4.9, 4.3], [0, 4.3], [4.9, 4.3], [-4.9, 2.0], [0, 2.0], [4.9, 2.0]];
    WEAPONS.forEach((def, i) => {
      const [sx, sy] = slots[i];
      const holder = new THREE.Group();
      const gun = buildGun(def);
      const len = gun.userData.length as number;
      const target = 1.2 + def.gunLength * 1.4;
      gun.scale.setScalar(target / len);
      gun.rotation.y = Math.PI / 2;
      gun.position.x = target / 2;
      holder.add(gun);
      for (const hx of [-0.9, 0.9]) holder.add(boxMesh(0xb0b6c2, 0.12, 0.5, 0.35, hx, 0.55, -0.15));
      holder.position.set(X + sx, sy, 0.3);
      holder.userData.weaponId = def.id;
      s.add(holder);
      this.rack.push({ id: def.id, group: holder, base: holder.position.clone() });
    });

    const lamp = new THREE.SpotLight(0xfff1d6, 120, 30, 0.8, 0.6, 1.2);
    lamp.position.set(X, 10, 9);
    lamp.target.position.set(X, 4, 0);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(1024, 1024);
    s.add(lamp, lamp.target);
  }

  private buildViewer(): void {
    const s = this.scene, X = VIEWER_X;
    // showroom: no floor, just floating cubes in the weapon's colour
    const cubeGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(cubeGeo, this.decorMat);
      const sz = 0.4 + Math.random() * 1.4;
      m.scale.setScalar(sz);
      m.position.set(X - 9 + Math.random() * 18, -2 + Math.random() * 9, -9 - Math.random() * 6);
      m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      m.userData.spin = (Math.random() - 0.5) * 0.6;
      this.viewerDecor.add(m);
    }
    s.add(this.viewerDecor);
    this.viewerHolder.position.set(X, 2.4, 0);
    s.add(this.viewerHolder);
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(X + 4, 8, 8);
    key.target.position.set(X, 2, 0);
    const rim = new THREE.PointLight(0xffffff, 40, 14);
    rim.position.set(X - 3, 4, -2);
    s.add(key, key.target, rim);
  }

  private buildPodium(): void {
    const s = this.scene, X = PODIUM_X;
    const blocks: [number, number, number][] = [[0, 1.7, 0xffd23f], [-2.6, 1.15, 0xc9d1de], [2.6, 0.75, 0xe0a370]];
    for (const [x, h, c] of blocks) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(2.4, h, 2.2), toon({ color: c }));
      b.position.set(X + x, h / 2, 0);
      b.castShadow = b.receiveShadow = true;
      s.add(b);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 2.3), toon({ color: new THREE.Color(c).multiplyScalar(0.8) }));
      lip.position.set(X + x, h, 0);
      s.add(lip);
    }
    this.podiumBack = new THREE.Mesh(new THREE.BoxGeometry(40, 20, 1), toon({ color: 0x2f6fe4 }));
    this.podiumBack.position.set(X, 8, -6);
    s.add(this.podiumBack);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 30), toon({ color: 0xb9c6d8 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(X, 0, 4);
    floor.receiveShadow = true;
    s.add(floor);
    const key = new THREE.SpotLight(0xffffff, 70, 30, 0.6, 0.5, 1.2);
    key.position.set(X + 2, 10, 8);
    key.target.position.set(X, 1.5, 0);
    key.castShadow = true;
    s.add(key, key.target);
  }

  /** Winners on the podium, cheering, with confetti. Order: 1st, 2nd, 3rd. */
  showPodium(entries: { look: Look; team: 0 | 1; weapon: string }[]): void {
    for (const m of this.podiumCrew) {
      this.scene.remove(m.root);
      m.dispose();
    }
    this.podiumCrew = [];
    const spots: [number, number][] = [[0, 1.7], [-2.6, 1.15], [2.6, 0.75]];
    const moves = ['cheer', 'dance', 'wave'] as const;
    entries.slice(0, 3).forEach((e, i) => {
      const m = new CharacterModel(e.team === 0 ? 0x3b82f6 : 0xef4444, weaponById(e.weapon), e.look);
      m.root.position.set(PODIUM_X + spots[i][0], spots[i][1], 0);
      m.root.rotation.y = i === 1 ? 0.35 : i === 2 ? -0.35 : 0;
      m.gesture = moves[i];
      this.scene.add(m.root);
      this.podiumCrew.push(m);
    });
    (this.podiumBack.material as THREE.MeshToonMaterial).color.setHex(entries[0]?.team === 1 ? 0xe0453b : 0x2f6fe4);
    this.setView('podium');
    for (const x of [-3, 0, 3]) this.vfx.confetti(new THREE.Vector3(PODIUM_X + x, 9, 1));
  }

  /** weapon id -> pass skin, used for the hero and the showroom */
  weaponSkins: Record<string, string> = {};

  /** Rebuild the showroom gun (after a skin change). */
  refreshViewer(): void {
    this.viewerId = '';
    if (this.view === 'weapon') this.setView('weapon', this.lastWeapon);
  }

  private lastWeapon = '';
  private emoteUntil = 0;

  /** Lobby emote: the hero performs it for a few seconds. */
  playEmote(g: 'wave' | 'salute' | 'cheer' | 'dance' | 'spin' | 'flex'): void {
    this.hero.gesture = g;
    this.emoteUntil = this.t + 3.2;
  }

  /** extra spin while the wardrobe is open (drag to turn) */
  heroSpin = 0;
  private heroLook: Look = DEFAULT_LOOK;

  setHeroLook(look: Look): void {
    this.heroLook = { ...look };
    const parent = this.hero.root.parent!;
    const pos = this.hero.root.position.clone();
    parent.remove(this.hero.root);
    this.hero.dispose();
    this.hero = new CharacterModel(0x3b82f6, weaponById(this.heroWeapon || 'rifle'), this.heroLook);
    this.hero.root.position.copy(pos);
    this.hero.gesture = 'idle';
    this.hero.setWeapon(weaponById(this.heroWeapon || 'rifle'), this.weaponSkins[this.heroWeapon]);
    parent.add(this.hero.root);
  }

  /** distance the depth-of-field should keep sharp for the current view (0 = no blur) */
  get focusDistance(): number {
    if (this.view === 'armory' || this.view === 'weapon') return 0;
    if (this.view === 'podium') return this.camPos.distanceTo(new THREE.Vector3(PODIUM_X, 2, 0));
    return this.camPos.distanceTo(this.hero.root.position) || 7;
  }

  setHeroWeapon(id: string, force = false): void {
    if (id === this.heroWeapon && !force) return;
    this.heroWeapon = id;
    this.hero.setWeapon(weaponById(id), this.weaponSkins[id]);
    void this.heroLook;
  }

  private tween: gsap.core.Timeline | null = null;

  /** Smooth camera flight to the pose of the current view. */
  private flyTo(instant = false): void {
    const p = this.pose();
    this.tween?.kill();
    if (instant) {
      this.camPos.copy(p.pos);
      this.camLook.copy(p.look);
      return;
    }
    const far = this.camPos.distanceTo(p.pos) > 30;
    const d = far ? 0.75 : 1.1;
    const ease = far ? 'power2.inOut' : 'power3.inOut';
    this.tween = gsap.timeline()
      .to(this.camPos, { x: p.pos.x, y: p.pos.y, z: p.pos.z, duration: d, ease }, 0)
      .to(this.camLook, { x: p.look.x, y: p.look.y, z: p.look.z, duration: d, ease }, 0);
  }

  setView(view: MenuView, weaponId?: string): void {
    const changed = view !== this.view || this.tween === null;
    this.view = view;
    if (changed) this.flyTo();
    const bg = this.scene.background as THREE.Color;
    if (view === 'weapon' && weaponId) {
      bg.setHex(WEAPON_COLORS[weaponId] ?? 0x2f6fe4);
      this.decorMat.color.copy(bg).lerp(new THREE.Color(0xffffff), 0.6);
      (this.scene.fog as THREE.Fog).color.copy(bg);
    } else {
      bg.copy(this.sky);
      (this.scene.fog as THREE.Fog).color.copy(this.sky);
    }
    if (weaponId) this.lastWeapon = weaponId;
    if (view === 'weapon' && weaponId && weaponId !== this.viewerId) {
      this.viewerId = weaponId;
      this.viewerHolder.clear();
      const gun = buildGun(weaponById(weaponId), true, this.weaponSkins[weaponId]);
      const len = gun.userData.length as number;
      gun.scale.setScalar(4.4 / len);
      gun.position.z = 2.2;
      this.viewerHolder.add(gun);
    }
  }

  private pose(): Pose {
    const narrow = this.camera.aspect < 1.1;
    switch (this.view) {
      case 'armory':
        return { pos: new THREE.Vector3(ARMORY_X, 4, narrow ? 19 : 11.5), look: new THREE.Vector3(ARMORY_X, 4.2, 0) };
      case 'weapon':
        return narrow
          ? { pos: new THREE.Vector3(VIEWER_X, 2.8, 11), look: new THREE.Vector3(VIEWER_X, 0.2, 0) }
          : { pos: new THREE.Vector3(VIEWER_X + 2.9, 2.9, 9.5), look: new THREE.Vector3(VIEWER_X + 2.9, 2.3, 0) };
      case 'podium':
        return narrow
          ? { pos: new THREE.Vector3(PODIUM_X, 3.2, 13), look: new THREE.Vector3(PODIUM_X, 3.4, 0) }
          : { pos: new THREE.Vector3(PODIUM_X + 3.2, 3.1, 10), look: new THREE.Vector3(PODIUM_X + 3.2, 2.4, 0) };
      case 'campaign':
        return narrow
          ? { pos: new THREE.Vector3(2.5, 1.8, 10), look: new THREE.Vector3(0, 2.4, 0) }
          : { pos: new THREE.Vector3(4.6, 1.3, 6.6), look: new THREE.Vector3(-0.6, 2.1, 0) };
      case 'wardrobe':
        return narrow
          ? { pos: new THREE.Vector3(0, 2.4, 8.5), look: new THREE.Vector3(0, 3.2, 0) }
          : { pos: new THREE.Vector3(0.2, 2.3, 6.6), look: new THREE.Vector3(0.2, 2.05, 0) };
      default:
        return narrow
          ? { pos: new THREE.Vector3(1.4, 3.4, 12), look: new THREE.Vector3(0.2, 2.2, 0) }
          : { pos: new THREE.Vector3(-1.2, 2.3, 7.4), look: new THREE.Vector3(-2.6, 1.8, 0) };
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (this.tween) this.flyTo(true);
  }

  update(dt: number): void {
    this.t += dt;
    const sway = this.view === 'lobby' || this.view === 'campaign' ? Math.sin(this.t * 0.3) * 0.15 : 0;
    this.animateLife(dt);
    this.camera.position.set(this.camPos.x + sway, this.camPos.y, this.camPos.z);
    this.camera.lookAt(this.camLook);

    if (this.view === 'wardrobe') this.hero.root.rotation.y = this.heroSpin;
    else this.hero.root.rotation.y = -0.8 + Math.sin(this.t * 0.6) * 0.1;
    if (this.emoteUntil && this.t > this.emoteUntil) {
      this.emoteUntil = 0;
      this.hero.gesture = 'idle';
    }
    this.hero.update(dt, 0);

    for (const r of this.rack) {
      const hov = r.id === this.hovered;
      const tgt = hov ? 1.08 : 1;
      const sc = r.group.scale.x + (tgt - r.group.scale.x) * Math.min(1, dt * 12);
      r.group.scale.setScalar(sc);
      r.group.position.z = r.base.z + (hov ? 0.4 : 0);
      r.group.rotation.z = hov ? Math.sin(this.t * 3) * 0.03 : 0;
    }
    this.viewerHolder.rotation.y += dt * 0.7;
    for (const c of this.viewerDecor.children) c.rotation.y += (c.userData.spin as number) * dt;
    this.viewerHolder.position.y = 2.4 + Math.sin(this.t * 1.5) * 0.1;
  }

  private animateLife(dt: number): void {
    for (const c of this.clouds) {
      c.position.x += (c.userData.speed as number) * dt;
      if (c.position.x > 55) c.position.x = -55;
    }
    this.plane.position.x += dt * 9;
    this.plane.position.y = 17 + Math.sin(this.t * 0.8) * 0.6;
    this.plane.rotation.x = Math.sin(this.t * 1.2) * 0.12;
    if (this.plane.position.x > 70) this.plane.position.x = -70;
    this.flags.forEach((segs, f) => segs.forEach((seg, i) => {
      seg.rotation.y = Math.sin(this.t * 3 + i * 0.8 + f) * 0.35 * (i / segs.length + 0.2);
      seg.position.y = 5.2 + Math.sin(this.t * 3 + i * 0.8) * 0.06 * i;
    }));
    // the crew changes pose every few seconds
    if (this.t > this.nextGestureAt) {
      this.nextGestureAt = this.t + 2.5 + Math.random() * 3;
      const m = this.crew[(Math.random() * this.crew.length) | 0];
      const g = (['wave', 'dance', 'cheer', 'salute', 'idle'] as const)[(Math.random() * 5) | 0];
      if (m) m.gesture = g;
    }
    for (const m of this.crew) m.update(dt, 0);
    for (const m of this.podiumCrew) m.update(dt, 0);
    this.vfx.update(dt);
  }

  /** Weapon id under the given normalized device coordinates (armory only). */
  pick(ndc: THREE.Vector2): string | null {
    if (this.view !== 'armory') return null;
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.rack.map((r) => r.group), true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.weaponId) o = o.parent;
      if (o) return o.userData.weaponId as string;
    }
    return null;
  }

  /** Screen positions for the HTML name plates under each wall weapon. */
  rackLabels(w: number, h: number): { id: string; x: number; y: number }[] {
    return this.rack.map((r) => {
      this.v.set(r.base.x, r.base.y - 0.75, r.base.z).project(this.camera);
      return { id: r.id, x: ((this.v.x + 1) / 2) * w, y: ((1 - this.v.y) / 2) * h };
    });
  }
}
