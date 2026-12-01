import * as THREE from 'three';
import { CharacterModel } from '../game/actor';
import { buildGun } from '../game/gunModel';
import { WEAPONS, weaponById } from '../game/weapons';

export type MenuView = 'lobby' | 'armory' | 'weapon';

const ARMORY_X = 60;
const VIEWER_X = 120;

interface Pose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

function boxMesh(color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshLambertMaterial({ color }));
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
  private camPos = new THREE.Vector3(-1, 2.3, 6.8);
  private camLook = new THREE.Vector3(-2, 1.7, 0);
  private t = 0;
  private raycaster = new THREE.Raycaster();
  private v = new THREE.Vector3();

  constructor() {
    const s = this.scene;
    s.background = new THREE.Color(0x9fd8ff);
    s.fog = new THREE.Fog(0x9fd8ff, 26, 70);
    s.add(new THREE.HemisphereLight(0xffffff, 0x88a070, 1.7));

    this.hero = new CharacterModel(0x3b82f6, weaponById('rifle'));
    this.buildLobby();
    this.buildArmory();
    this.buildViewer();
    this.camera.position.copy(this.camPos);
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
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshLambertMaterial({ map: floorTex }));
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
    });

    // background props: containers, crates, barrels
    s.add(boxMesh(0xc0392b, 6, 2.6, 2.4, -7, 1.3, -6));
    s.add(boxMesh(0x2e6fb5, 6, 2.6, 2.4, -6.5, 3.9, -6.4));
    s.add(boxMesh(0xe67e22, 2.4, 2.6, 6, 8.5, 1.3, -5));
    s.add(boxMesh(0x9c6b3a, 1.4, 1.4, 1.4, 3.6, 0.7, 0.8));
    s.add(boxMesh(0x8a5a30, 1.1, 1.1, 1.1, 3.9, 1.95, 0.7));
    s.add(boxMesh(0x9c6b3a, 1.4, 1.4, 1.4, -4.2, 0.7, -1.2));
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.3, 12), new THREE.MeshLambertMaterial({ color: 0xd64541 }));
    barrel.position.set(-3.2, 0.65, 1.4);
    barrel.castShadow = true;
    s.add(barrel);
    // trees and hills in the back
    for (const [x, z, h] of [[-10, -14, 4], [-4, -16, 5], [5, -15, 4.5], [11, -12, 3.5], [-13, -6, 3.8], [14, -4, 4.2]]) {
      s.add(boxMesh(0x8b5a2b, 0.6, h, 0.6, x, h / 2, z));
      s.add(boxMesh(0x3fae49, 2.6, 2.2, 2.6, x, h + 0.8, z));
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
    const wall = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 0.4), new THREE.MeshLambertMaterial({ map: peg }));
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
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshLambertMaterial({ map: planks }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(X, 0, 5);
    s.add(floor);

    const slots: [number, number][] = [[-4.6, 5.9], [0, 5.9], [4.6, 5.9], [-2.4, 2.9], [2.4, 2.9]];
    WEAPONS.forEach((def, i) => {
      const [sx, sy] = slots[i];
      const holder = new THREE.Group();
      const gun = buildGun(def);
      const len = gun.userData.length as number;
      const target = 1.4 + def.gunLength * 1.6;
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
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.1, 0.8, 8), new THREE.MeshLambertMaterial({ color: 0xf1f5fa }));
    ped.position.set(X, 0.4, 0);
    ped.receiveShadow = true;
    s.add(ped);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.97, 1.97, 0.1, 8), new THREE.MeshBasicMaterial({ color: 0xff9f1c }));
    ring.position.set(X, 0.6, 0);
    s.add(ring);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshLambertMaterial({ color: 0xcfe3f5 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(X, 0, 0);
    s.add(floor);
    this.viewerHolder.position.set(X, 2.4, 0);
    s.add(this.viewerHolder);
    const spot = new THREE.SpotLight(0xffffff, 120, 25, 0.5, 0.5, 1.2);
    spot.position.set(X + 2, 9, 5);
    spot.target.position.set(X, 1.5, 0);
    s.add(spot, spot.target);
    const back = new THREE.PointLight(0xff9f1c, 30, 12);
    back.position.set(X - 3, 3, -3);
    s.add(back);
  }

  setHeroWeapon(id: string): void {
    if (id === this.heroWeapon) return;
    this.heroWeapon = id;
    this.hero.setWeapon(weaponById(id));
  }

  setView(view: MenuView, weaponId?: string): void {
    this.view = view;
    if (view === 'weapon' && weaponId && weaponId !== this.viewerId) {
      this.viewerId = weaponId;
      this.viewerHolder.clear();
      const gun = buildGun(weaponById(weaponId));
      gun.scale.setScalar(3.6 / (gun.userData.length as number));
      gun.position.z = 1.8;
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
          ? { pos: new THREE.Vector3(VIEWER_X, 4.2, 8), look: new THREE.Vector3(VIEWER_X, 0.6, 0) }
          : { pos: new THREE.Vector3(VIEWER_X + 3.2, 3.6, 9.5), look: new THREE.Vector3(VIEWER_X + 2.8, 1.9, 0) };
      default:
        return narrow
          ? { pos: new THREE.Vector3(1.4, 3.4, 12), look: new THREE.Vector3(0.2, 2.2, 0) }
          : { pos: new THREE.Vector3(-1, 2.3, 6.8), look: new THREE.Vector3(-2.1, 1.7, 0) };
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number): void {
    this.t += dt;
    const target = this.pose();
    // jump straight to far-away views, glide within the same area
    const far = this.camPos.distanceTo(target.pos) > 30;
    const k = far ? 1 : 1 - Math.exp(-5 * dt);
    this.camPos.lerp(target.pos, k);
    this.camLook.lerp(target.look, k);
    const sway = this.view === 'lobby' ? Math.sin(this.t * 0.3) * 0.15 : 0;
    this.camera.position.set(this.camPos.x + sway, this.camPos.y, this.camPos.z);
    this.camera.lookAt(this.camLook);

    this.hero.root.rotation.y = -0.8 + Math.sin(this.t * 0.6) * 0.1;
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
    this.viewerHolder.position.y = 2.4 + Math.sin(this.t * 1.5) * 0.1;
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
