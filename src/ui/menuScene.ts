import * as THREE from 'three';
import { toon } from '../game/toon';
import gsap from 'gsap';
import { CharacterModel } from '../game/actor';
import { buildGun } from '../game/gunModel';
import { WEAPONS, weaponById } from '../game/weapons';
import { DEFAULT_LOOK, Look } from '../game/looks';
import { Vfx } from '../game/vfx';
import { modelSized } from '../game/assets';
import { Backdrop, buildBackdrop } from './menuBackdrop';
import { containerMesh } from '../game/map';

export type MenuView = 'lobby' | 'campaign' | 'armory' | 'weapon' | 'wardrobe' | 'podium';

const ARMORY_X = 60;
const VIEWER_X = 120;
const PODIUM_X = 180;
/** showroom background per weapon */
export const WEAPON_COLORS: Record<string, number> = Object.fromEntries(WEAPONS.map((w) => [w.id, w.ui]));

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


/** Baseplate studs in two shades. */
const studCache = new Map<string, THREE.CanvasTexture>();
function studTexture(a: string, b: string): THREE.CanvasTexture {
  const key = a + b;
  let t = studCache.get(key);
  if (t) return t;
  const light = `#${new THREE.Color(a).lerp(new THREE.Color(0xffffff), 0.18).getHexString()}`;
  t = canvasTexture((g) => {
    g.fillStyle = a;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = b;
    g.beginPath();
    g.arc(32, 32, 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = light;
    g.beginPath();
    g.arc(30, 30, 11, 0, Math.PI * 2);
    g.fill();
  }, 64, [60, 60]);
  studCache.set(key, t);
  return t;
}

/** Sunburst: light wedges on a grey base, tinted later by the material colour. */
function raysTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c8c8c8';
  g.fillRect(0, 0, 512, 512);
  g.translate(256, 256);
  g.fillStyle = '#ffffff';
  const n = 18;
  for (let i = 0; i < n; i++) {
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, 400, (i / n) * Math.PI * 2, ((i + 0.5) / n) * Math.PI * 2);
    g.closePath();
    g.fill();
  }
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 260);
  glow.addColorStop(0, 'rgba(255,255,255,0.9)');
  glow.addColorStop(0.35, 'rgba(255,255,255,0.25)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow;
  g.fillRect(-256, -256, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Big outlined text on a transparent canvas (podium numbers, neon sign). */
function textTexture(text: string, w: number, h: number, fill: string, stroke: string, font: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = h * 0.12;
  g.strokeStyle = stroke;
  g.strokeText(text, w / 2, h / 2 + h * 0.04);
  g.fillStyle = fill;
  g.fillText(text, w / 2, h / 2 + h * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Name tag over a party member's head: white name on a dark rounded pill. */
function nameTag(name: string, color: string): THREE.Sprite {
  const font = '900 52px Rubik, Impact, sans-serif';
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const w = Math.ceil(probe.measureText(name).width) + 56, h = 84;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(20, 26, 38, 0.85)';
  g.beginPath();
  g.roundRect(4, 6, w - 8, h - 12, 22);
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = color;
  g.stroke();
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText(name, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, toneMapped: false }));
  sp.scale.set((w / h) * 0.62, 0.62, 1);
  sp.renderOrder = 20;
  return sp;
}

/** Vertical gradient for the showroom background: light on top, deep at the bottom. */
const gradCache = new Map<number, THREE.CanvasTexture>();
function gradientBg(hex: number): THREE.CanvasTexture {
  let t = gradCache.get(hex);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(hex);
  const top = base.clone().lerp(new THREE.Color(0xffffff), 0.35);
  const bottom = base.clone().multiplyScalar(0.45);
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, `#${top.getHexString()}`);
  grd.addColorStop(0.55, `#${base.getHexString()}`);
  grd.addColorStop(1, `#${bottom.getHexString()}`);
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 256);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  gradCache.set(hex, t);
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
  private viewerHolder = new THREE.Group();
  private viewerId = '';
  private viewerDecor = new THREE.Group();
  private decorMat = toon({ color: 0xffffff, transparent: true, opacity: 0.22 });
  private sky = new THREE.Color(0x9fd8ff);
  private bgColor = new THREE.Color(0x9fd8ff);
  private camPos = new THREE.Vector3(-1, 2.3, 6.8);
  private crew: CharacterModel[] = [];
  private vfx!: Vfx;
  private podiumCrew: CharacterModel[] = [];
  /** the friends in your party, standing next to you instead of the bots */
  private partyCrew: CharacterModel[] = [];
  private partyKey = '';
  private heroTag: THREE.Sprite | null = null;
  private podiumBack!: THREE.Mesh;
  private podiumFloor!: THREE.Mesh;
  private podiumRays!: THREE.Mesh;
  private bulbs: THREE.Mesh[] = [];
  private viewerRays!: THREE.Mesh;
  private viewerRing!: THREE.Mesh;
  private sparks: THREE.Mesh[] = [];
  private nextGestureAt = 2;
  private clouds: THREE.Group[] = [];
  private plane = new THREE.Group();
  private flags: THREE.Mesh[][] = [];
  private camLook = new THREE.Vector3(-2, 1.7, 0);
  private floor!: THREE.Mesh;
  private flagGroup = new THREE.Group();
  private modeProps = new Map<string, THREE.Group>();
  private modeId = 'flag';
  private modeAnims = new Map<string, (t: number) => void>();
  private backdrop: Backdrop | null = null;
  private skyTarget = new THREE.Color(0x9fd8ff);
  private t = 0;
  /** hero turning speed after a flick (rad/s) */
  spinVel = 0;
  dragging = false;

  constructor() {
    const s = this.scene;
    s.background = this.bgColor;
    s.fog = new THREE.Fog(0x9fd8ff, 26, 70);
    // a bit softer than in game: the map scenery behind the crew is often light sand or snow
    s.add(new THREE.HemisphereLight(0xffffff, 0x88a070, 1.05));

    this.hero = new CharacterModel(0x3b82f6, weaponById('rifle'), DEFAULT_LOOK);
    this.buildLobby();
    this.buildLife();
    this.buildPodium();
    this.vfx = new Vfx(this.scene);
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
    // team flags only belong to Capture the Flag; other modes get their own props (setMode)
    this.modeProps.set('flag', this.flagGroup);
    s.add(this.flagGroup);
    ([[-6.5, -4, 0x3b82f6], [6.8, -5, 0xef4444]] as const).forEach(([x, z, color]) => {
      const pole = new THREE.Mesh(box, toon({ color: 0xe6ecf5 }));
      pole.scale.set(0.18, 6, 0.18);
      pole.position.set(x, 3, z);
      this.flagGroup.add(pole);
      const mat = toon({ color });
      const segs: THREE.Mesh[] = [];
      for (let i = 0; i < 6; i++) {
        const seg = new THREE.Mesh(box, mat);
        seg.scale.set(0.42, 1.4, 0.06);
        seg.position.set(x + 0.3 + i * 0.4, 5.2, z);
        this.flagGroup.add(seg);
        segs.push(seg);
      }
      this.flags.push(segs);
    });
  }

  private buildLobby(): void {
    const s = this.scene;
    // Roblox-style baseplate with studs; its colours follow the selected map
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), toon({ map: studTexture('#62b84a', '#56a841') }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    s.add(this.floor);

    // platform with glowing edge
    s.add(boxMesh(0xc9d2df, 3.6, 0.4, 3.6, 0, 0.2, 0));
    const glow = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.08, 3.7), new THREE.MeshBasicMaterial({ color: 0xff9f1c }));
    // band sits fully below the platform top: coplanar faces were z-fighting (flicker)
    glow.position.y = 0.28;
    s.add(glow);
    s.add(boxMesh(0xdde3ec, 3.3, 0.1, 3.3, 0, 0.46, 0));

    this.hero.root.position.set(0, 0.5, 0);
    this.hero.root.rotation.y = -0.8;
    s.add(this.hero.root);

    // just you and two teammates up front: more figures made the lobby feel crowded
    const mates: [number, number, number, number][] = [[-2.8, 0, -2.4, -0.1], [2.6, 0, -2.6, -0.6]];
    mates.forEach(([x, y, z, r], i) => {
      const m = new CharacterModel(0x3b82f6, WEAPONS[(i + 1) % WEAPONS.length]);
      m.root.position.set(x, y, z);
      m.root.rotation.y = r;
      s.add(m.root);
      m.gesture = 'idle';
      this.crew.push(m);
    });

    // the scenery behind the crew comes from setBackdrop()

    const sun = new THREE.DirectionalLight(0xfff3dc, 1.7);
    sun.position.set(6, 14, 9);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -12; sc.right = 12; sc.top = 12; sc.bottom = -12;
    s.add(sun, sun.target);
  }

  private buildViewer(): void {
    const s = this.scene, X = VIEWER_X;
    // slowly turning sunburst behind the gun
    this.viewerRays = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshBasicMaterial({ map: raysTexture(), transparent: true, opacity: 0.22, depthWrite: false, fog: false }),
    );
    this.viewerRays.position.set(X, 2.4, -14);
    s.add(this.viewerRays);
    // floating cubes in the weapon's colour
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
    // turntable with a glowing ring under the gun
    const table = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.4, 0.5, 40), toon({ color: 0x20263a }));
    table.position.set(X, 0.25, 0);
    table.receiveShadow = true;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 0.08, 40), toon({ color: 0x3a4362 }));
    top.position.set(X, 0.52, 0);
    this.viewerRing = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.07, 8, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(2) }));
    this.viewerRing.rotation.x = Math.PI / 2;
    this.viewerRing.position.set(X, 0.56, 0);
    // soft light cone rising from the table
    const cone = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 2.0, 3.6, 32, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }),
    );
    cone.position.set(X, 2.4, 0);
    s.add(table, top, this.viewerRing, cone);
    // little sparks drifting up
    const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    const sparkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(2.5) });
    for (let i = 0; i < 16; i++) {
      const p = new THREE.Mesh(sparkGeo, sparkMat);
      p.userData.a = Math.random() * Math.PI * 2;
      p.userData.r = 0.6 + Math.random() * 1.4;
      p.userData.y = Math.random() * 4;
      s.add(p);
      this.sparks.push(p);
    }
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
    // team-coloured sunburst wall behind a round white stage
    this.podiumBack = new THREE.Mesh(new THREE.PlaneGeometry(60, 34), toon({ map: raysTexture(), color: 0x2f6fe4 }));
    this.podiumBack.position.set(X, 8, -8);
    s.add(this.podiumBack);
    this.podiumRays = this.podiumBack;
    this.podiumFloor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), toon({ color: 0x1d3270 }));
    this.podiumFloor.rotation.x = -Math.PI / 2;
    this.podiumFloor.position.set(X, 0, 6);
    this.podiumFloor.receiveShadow = true;
    s.add(this.podiumFloor);
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.8, 0.5, 56), toon({ color: 0xc9d3e6 }));
    stage.position.set(X, 0.25, 0.4);
    stage.receiveShadow = true;
    const stageRim = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.11, 8, 80), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd23f).multiplyScalar(1.7) }));
    stageRim.rotation.x = Math.PI / 2;
    stageRim.position.set(X, 0.5, 0.4);
    s.add(stage, stageRim);
    // pedestals: gold, silver, bronze, each with a big number on the front
    const peds: [number, number, number, string][] = [[0, 1.9, 0xf0a800, '1'], [-2.8, 1.3, 0x8fa0bd, '2'], [2.8, 0.85, 0xc86a2c, '3']];
    for (const [x, h, c, n] of peds) {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, h, 28), toon({ color: c }));
      body.position.set(X + x, 0.5 + h / 2, 0);
      body.castShadow = body.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.36, 0.16, 28), toon({ color: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.25) }));
      cap.position.set(X + x, 0.5 + h + 0.02, 0);
      cap.receiveShadow = true;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(1.37, 1.4, 0.18, 28), toon({ color: 0x141a26 }));
      band.position.set(X + x, 0.6, 0);
      const num = new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 1.1),
        new THREE.MeshBasicMaterial({ map: textTexture(n, 128, 128, '#ffffff', '#141a26', '900 104px Rubik, Impact, sans-serif'), transparent: true }),
      );
      num.position.set(X + x, 0.5 + Math.max(0.55, h * 0.55), 1.37);
      s.add(body, cap, band, num);
    }
    // light towers with blinking bulbs left and right
    const bulbGeo = new THREE.SphereGeometry(0.16, 10, 8);
    for (const sx of [-1, 1]) {
      const tower = boxMesh(0x2a3354, 0.5, 9, 0.5, X + sx * 8.2, 4.5, -2);
      const arm = boxMesh(0x2a3354, 3.2, 0.4, 0.5, X + sx * 6.8, 8.8, -2);
      s.add(tower, arm);
      for (let k = 0; k < 7; k++) {
        const b = new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
        b.position.set(X + sx * 8.2, 1.2 + k * 1.15, -1.7);
        s.add(b);
        this.bulbs.push(b);
      }
    }
    const key = new THREE.SpotLight(0xffffff, 38, 34, 0.7, 0.5, 1.2);
    key.position.set(X + 2, 11, 9);
    key.target.position.set(X, 1.5, 0);
    key.castShadow = true;
    s.add(key, key.target);
  }

  /**
   * In a party the lobby shows only its members (you in the middle, friends beside you), each
   * with their name above the head; `null` brings the usual bot crew back.
   */
  setParty(me: string | null, others: { name: string; look: Look; weapon: string }[]): void {
    const key = me === null ? '' : JSON.stringify([me, others]);
    if (key === this.partyKey) return;
    this.partyKey = key;
    for (const m of this.partyCrew) {
      this.scene.remove(m.root);
      m.dispose();
    }
    this.partyCrew = [];
    if (this.heroTag) {
      this.scene.remove(this.heroTag);
      this.heroTag.material.map?.dispose();
      this.heroTag.material.dispose();
      this.heroTag = null;
    }
    for (const m of this.crew) m.root.visible = me === null;
    if (me === null) return;
    this.heroTag = nameTag(me, '#ffd23f');
    this.scene.add(this.heroTag);
    const spots: [number, number, number][] = [[-3.1, -2.2, 0.25], [3.2, -2.8, -0.6], [-6, -5, 0.4]];
    others.slice(0, spots.length).forEach((o, i) => {
      const m = new CharacterModel(0x3b82f6, weaponById(o.weapon), o.look);
      m.root.position.set(spots[i][0], 0, spots[i][1]);
      m.root.rotation.y = spots[i][2];
      m.gesture = 'wave';
      const tag = nameTag(o.name, '#6dc8ff');
      tag.position.y = 3.75;
      tag.name = 'tag';
      m.root.add(tag);
      this.scene.add(m.root);
      this.partyCrew.push(m);
    });
  }

  /** Winners on the podium, cheering, with confetti. Order: 1st, 2nd, 3rd. */
  showPodium(entries: { look: Look; team: 0 | 1; weapon: string; mvp?: boolean }[]): void {
    for (const m of this.podiumCrew) {
      this.scene.remove(m.root);
      m.dispose();
    }
    this.podiumCrew = [];
    const spots: [number, number][] = [[0, 2.48], [-2.8, 1.88], [2.8, 1.43]];
    const moves = ['cheer', 'dance', 'wave'] as const;
    entries.slice(0, 3).forEach((e, i) => {
      const m = new CharacterModel(e.team === 0 ? 0x3b82f6 : 0xef4444, weaponById(e.weapon), e.look);
      m.root.position.set(PODIUM_X + spots[i][0], spots[i][1], 0);
      m.root.rotation.y = i === 1 ? 0.3 : i === 2 ? -0.3 : 0;
      m.gesture = moves[i];
      if (e.mvp) {
        // floating gold MVP sign over the best player of the match
        const sign = new THREE.Sprite(new THREE.SpriteMaterial({
          map: textTexture('★ MVP', 256, 96, '#ffd23f', '#141a26', '900 64px Rubik, Impact, sans-serif'), transparent: true, depthTest: false,
        }));
        sign.scale.set(2.4, 0.9, 1);
        sign.position.set(0, 4.7, 0);
        sign.renderOrder = 20;
        m.root.add(sign);
      }
      this.scene.add(m.root);
      this.podiumCrew.push(m);
    });
    const red = entries[0]?.team === 1;
    (this.podiumBack.material as THREE.MeshToonMaterial).color.setHex(red ? 0xe0453b : 0x2f6fe4);
    (this.podiumFloor.material as THREE.MeshToonMaterial).color.setHex(red ? 0x6a1d24 : 0x1d3270);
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
  private emoteZoom = 0;
  private v3 = new THREE.Vector3();

  /** Screen position just above the hero's head (for the emote bubble). */
  heroHeadScreen(w: number, h: number): { x: number; y: number; on: boolean } {
    this.v3.copy(this.hero.root.position);
    this.v3.y += 4.3 * this.hero.root.scale.y;
    this.v3.project(this.camera);
    return { x: ((this.v3.x + 1) / 2) * w, y: ((1 - this.v3.y) / 2) * h, on: this.emoteUntil > 0 && this.view === 'lobby' };
  }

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
    if (this.view === 'podium') return this.camPos.distanceTo(new THREE.Vector3(PODIUM_X, 3, 0));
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
    if (view === 'weapon' && weaponId) {
      const hex = WEAPON_COLORS[weaponId] ?? 0x2f6fe4;
      this.scene.background = gradientBg(hex);
      const c = new THREE.Color(hex);
      this.decorMat.color.copy(c).lerp(new THREE.Color(0xffffff), 0.6);
      (this.scene.fog as THREE.Fog).color.copy(c);
      (this.viewerRing.material as THREE.MeshBasicMaterial).color.copy(c).lerp(new THREE.Color(0xffffff), 0.5).multiplyScalar(2.2);
    } else {
      this.scene.background = this.bgColor;
      this.bgColor.copy(this.sky);
      (this.scene.fog as THREE.Fog).color.copy(this.sky);
    }
    if (weaponId) this.lastWeapon = weaponId;
    if (view === 'weapon' && weaponId && weaponId !== this.viewerId) {
      this.viewerId = weaponId;
      this.viewerHolder.clear();
      const gun = buildGun(weaponById(weaponId), true, this.weaponSkins[weaponId]);
      const len = gun.userData.length as number;
      // fit by the largest side and center it, so long guns don't leave the card while spinning
      const size = new THREE.Box3().setFromObject(gun).getSize(new THREE.Vector3());
      gun.scale.setScalar(Math.min(4.4 / len, 2.7 / Math.max(size.z, size.y * 1.6, 0.01)));
      const c = new THREE.Box3().setFromObject(gun).getCenter(new THREE.Vector3());
      gun.position.sub(c);
      this.viewerHolder.add(gun);
    }
  }

  /** Props next to the squad that match the selected game mode (flags only for Capture the Flag). */
  setMode(id: string): void {
    if (id === this.modeId && this.modeProps.has(id)) return;
    const prev = this.modeProps.get(this.modeId);
    this.modeId = id;
    let g = this.modeProps.get(id);
    if (!g) {
      g = this.buildModeProps(id);
      this.modeProps.set(id, g);
      this.scene.add(g);
    }
    if (prev && prev !== g) prev.visible = false;
    g.visible = true;
    g.scale.setScalar(0.01);
    gsap.to(g.scale, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'back.out(1.6)' });
  }

  private buildModeProps(id: string): THREE.Group {
    const g = new THREE.Group();
    const box = (color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, basic = false) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), basic ? new THREE.MeshBasicMaterial({ color, toneMapped: false }) : toon({ color }));
      m.position.set(x, y, z);
      m.castShadow = !basic;
      g.add(m);
      return m;
    };
    const placeModel = (key: string, h: number, x: number, z: number, rot = 0) => {
      const m = modelSized(key, h);
      if (m) {
        m.position.set(x, 0, z);
        m.rotation.y = rot;
        g.add(m);
      }
    };
    if (id === 'tdm') {
      // scoreboard on two posts: blue vs red, first to 15
      box(0x3a3f4a, 0.25, 4.2, 0.25, -8.4, 2.1, -5);
      box(0x3a3f4a, 0.25, 4.2, 0.25, -4.6, 2.1, -5);
      box(0x1b2030, 4.4, 2.2, 0.3, -6.5, 4.2, -5);
      const tex = textTexture('15 KILLS', 512, 128, '#ffd23f', '#141a26', '900 80px Arial Black, Arial, sans-serif');
      const label = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
      label.position.set(-6.5, 4.65, -4.84);
      g.add(label);
      const blue = box(0x4f93ff, 1.4, 0.7, 0.05, -7.4, 3.75, -4.83, true);
      const red = box(0xff5a5a, 1.4, 0.7, 0.05, -5.6, 3.75, -4.83, true);
      this.modeAnims.set(id, (t) => {
        const k = 0.75 + 0.25 * Math.sin(t * 3);
        (blue.material as THREE.MeshBasicMaterial).color.setRGB(0.31 * k * 1.6, 0.58 * k * 1.6, 1.0 * k * 1.6);
        (red.material as THREE.MeshBasicMaterial).color.setRGB(1.0 * (1.75 - k) , 0.35 * (1.75 - k), 0.35 * (1.75 - k));
      });
      // shooting range on the other side
      placeModel('target:large', 2.4, 6.6, -5.5, -0.4);
      placeModel('target:small', 1.6, 8.2, -4, -0.7);
      placeModel('crate:blaster', 1.1, 5.2, -4.4, 0.3);
    } else if (id === 'zone') {
      // the squad stands inside a glowing capture ring with a light beam
      const ring = new THREE.Mesh(new THREE.RingGeometry(5.6, 6, 64), new THREE.MeshBasicMaterial({ color: 0xffd23f, toneMapped: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.06, -3);
      g.add(ring);
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 5.8, 1.6, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
      wall.position.set(0, 0.8, -3);
      g.add(wall);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 16, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff1a0, transparent: true, opacity: 0.22, depthWrite: false }));
      beam.position.set(0, 8, -9);
      g.add(beam);
      box(0x3a3f4a, 2.4, 0.6, 2.4, 0, 0.3, -9);
      const core = box(0xffd23f, 0.9, 0.9, 0.9, 0, 1.6, -9, true);
      this.modeAnims.set(id, (t) => {
        wall.scale.y = 1 + Math.sin(t * 2) * 0.25;
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.6 + 0.35 * Math.sin(t * 3);
        core.rotation.set(t, t * 1.3, 0);
        core.position.y = 1.6 + Math.sin(t * 1.5) * 0.25;
      });
    } else if (id === 'ladder') {
      // Gun Game: a carousel of floating weapons that keeps turning
      const ring = new THREE.Group();
      ring.position.set(-7, 2.6, -5);
      g.add(ring);
      box(0x3a3f4a, 1.6, 0.5, 1.6, -7, 0.25, -5);
      const ids = ['pistol', 'smg', 'rifle', 'shotgun', 'sniper', 'rocket'];
      ids.forEach((wid, i) => {
        const gun = buildGun(weaponById(wid), true);
        const len = gun.userData.length as number;
        gun.scale.setScalar(1.3 / len);
        const a = (i / ids.length) * Math.PI * 2;
        gun.position.set(Math.cos(a) * 1.7, Math.sin(i * 1.7) * 0.3, Math.sin(a) * 1.7);
        gun.rotation.y = -a;
        ring.add(gun);
      });
      // podium steps numbered 1-2-3 on the right
      ([[6.2, 1.2, 0xffd23f], [7.6, 0.8, 0xc9d2df], [4.8, 0.5, 0xd98a4a]] as const).forEach(([x, h, c]) => box(c, 1.3, h, 1.3, x, h / 2, -5));
      const crown = box(0xffd23f, 0.6, 0.35, 0.6, 6.2, 1.8, -5, true);
      this.modeAnims.set(id, (t) => {
        ring.rotation.y = t * 0.6;
        crown.rotation.y = t * 1.5;
        crown.position.y = 1.8 + Math.sin(t * 2) * 0.12;
      });
    } else if (id === 'last') {
      // Showdown: power boxes, glowing cubes and a wisp of poison gas
      const cubes: THREE.Mesh[] = [];
      ([[-6.8, -5], [7, -5.5]] as const).forEach(([x, z]) => {
        box(0x5b6478, 1.8, 1.8, 1.8, x, 0.9, z);
        box(0x3a3f4a, 1.9, 0.25, 1.9, x, 1.85, z);
        for (const dx of [-0.45, 0.45]) box(0x7dff4a, 0.45, 0.5, 0.05, x + dx, 1.05, z + 0.91, true);
        cubes.push(box(0x7dff4a, 0.5, 0.5, 0.5, x, 2.6, z, true));
      });
      const gas: THREE.Mesh[] = [];
      const gasMat = new THREE.MeshBasicMaterial({ color: 0x7dff4a, transparent: true, opacity: 0.25, depthWrite: false });
      for (let i = 0; i < 14; i++) {
        const p = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), gasMat);
        p.userData = { a: (i / 14) * Math.PI * 2, r: 11 + Math.random() * 3, s: 1 + Math.random() * 1.4 };
        g.add(p);
        gas.push(p);
      }
      this.modeAnims.set(id, (t) => {
        cubes.forEach((c, i) => {
          c.rotation.set(t * 1.2, t * 1.6 + i, 0);
          c.position.y = 2.6 + Math.sin(t * 2 + i) * 0.2;
        });
        for (const p of gas) {
          const a = p.userData.a + t * 0.08;
          p.position.set(Math.cos(a) * p.userData.r, 0.6 + Math.sin(t + p.userData.a) * 0.3, -6 + Math.sin(a) * p.userData.r * 0.6);
          p.scale.setScalar(p.userData.s * (1 + Math.sin(t * 1.3 + p.userData.a) * 0.2));
          p.rotation.y = t * 0.3;
        }
      });
    } else if (id === 'yard') {
      // Container Clash: a stacked pair on the left, one on the right that keeps dropping in
      const left = containerMesh(6, 0xff7a2f, 0x2f7fe0);
      left.position.set(-7.4, 0, -5.4);
      left.rotation.y = 0.25;
      const right = containerMesh(6, 0xffb020);
      right.position.set(7.6, 0, -6);
      right.rotation.y = -0.35;
      g.add(left, right);
      placeModel('crate:color', 1.1, 4.6, -3.6, 0.4);
      this.modeAnims.set(id, (t) => {
        // every few seconds the right container falls from the sky and lands with a squash
        const c = t % 6;
        if (c < 0.5) {
          const k = c / 0.5;
          right.position.y = 14 * (1 - k * k);
          right.scale.set(1, 1, 1);
        } else {
          right.position.y = 0;
          const b = c - 0.5;
          const sq = b < 0.35 ? Math.sin((b / 0.35) * Math.PI) * 0.12 * (1 - b / 0.35) : 0;
          right.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
        }
      });
    }
    return g;
  }

  /** Swap the scenery behind the squad for the selected map: the old set drops away, the new one pops up. */
  setBackdrop(mapId: string): void {
    if (this.backdrop?.id === mapId) return;
    const first = !this.backdrop;
    const old = this.backdrop;
    const next = buildBackdrop(mapId);
    this.backdrop = next;
    this.skyTarget.setHex(next.sky);
    const fog = this.scene.fog as THREE.Fog;
    const swap = () => {
      (this.floor.material as THREE.MeshToonMaterial).map = studTexture(...next.floor);
      (this.floor.material as THREE.MeshToonMaterial).needsUpdate = true;
      fog.near = next.fog[0];
      fog.far = next.fog[1];
      for (const c of this.clouds) c.visible = next.clouds;
      this.plane.visible = next.clouds;
    };
    this.scene.add(next.group);
    if (first) {
      this.sky.setHex(next.sky);
      swap();
      return;
    }
    if (old) {
      gsap.to(old.group.position, {
        y: -16, duration: 0.35, ease: 'power2.in',
        onComplete: () => { this.scene.remove(old.group); old.dispose(); },
      });
    }
    gsap.delayedCall(0.3, swap);
    next.group.position.y = -16;
    gsap.to(next.group.position, { y: 0, duration: 0.75, delay: 0.3, ease: 'back.out(1.2)' });
    // the squad cheers for the new arena
    for (const m of this.crew) m.gesture = Math.random() < 0.5 ? 'cheer' : 'wave';
    this.nextGestureAt = this.t + 2.5;
  }

  private pose(): Pose {
    const narrow = this.camera.aspect < 1.1;
    // phones held sideways: very wide, short picture with UI on both sides
    const wide = this.camera.aspect > 1.85;
    switch (this.view) {
      case 'armory':
      {
        // back off until the whole wall (18.5 × 10.4) fits, with a little room for the UI
        const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
        const fit = Math.max(5.2 / tanH, 9.25 / (tanH * this.camera.aspect)) * (wide ? 1.2 : 1.1);
        return { pos: new THREE.Vector3(ARMORY_X, 4.6, narrow ? 21 : fit), look: new THREE.Vector3(ARMORY_X, wide ? 5.1 : 4.9, 0) };
      }
      case 'weapon':
        return narrow
          ? { pos: new THREE.Vector3(VIEWER_X, 2.8, 11), look: new THREE.Vector3(VIEWER_X, 0.2, 0) }
          : { pos: new THREE.Vector3(VIEWER_X + 2.9, 2.9, 9.5), look: new THREE.Vector3(VIEWER_X + 2.9, 2.3, 0) };
      case 'podium':
        if (narrow) return { pos: new THREE.Vector3(PODIUM_X, 3.2, 13), look: new THREE.Vector3(PODIUM_X, 3.4, 0) };
      {
        // keep all three pedestals (about 9.4 wide) in the left ~56% of the screen, next to the result card
        const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
        const d = Math.max(11.5, 9.4 / (2 * 0.56) / (tanH * this.camera.aspect));
        const shift = 0.4 * d * tanH * this.camera.aspect;
        return { pos: new THREE.Vector3(PODIUM_X + shift, 3.4 + (d - 11.5) * 0.12, d), look: new THREE.Vector3(PODIUM_X + shift, 2.8, 0) };
      }
      case 'campaign':
        return narrow
          ? { pos: new THREE.Vector3(2.5, 1.8, 10), look: new THREE.Vector3(0, 2.4, 0) }
          : { pos: new THREE.Vector3(4.6, 1.3, 6.6), look: new THREE.Vector3(-0.6, 2.1, 0) };
      case 'wardrobe':
        if (wide) return { pos: new THREE.Vector3(1.1, 2.3, 7.2), look: new THREE.Vector3(1.1, 2.1, 0) };
        return narrow
          ? { pos: new THREE.Vector3(0, 2.4, 8.5), look: new THREE.Vector3(0, 3.2, 0) }
          : { pos: new THREE.Vector3(0.2, 2.3, 6.6), look: new THREE.Vector3(0.2, 2.05, 0) };
      default:
        if (wide) return { pos: new THREE.Vector3(0.9, 2.7, 9.2), look: new THREE.Vector3(0.7, 2.0, 0) };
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
    // while the hero emotes in the lobby the camera moves in so you can see it
    const emoting = this.view === 'lobby' && this.emoteUntil > 0;
    this.emoteZoom += ((emoting ? 1 : 0) - this.emoteZoom) * Math.min(1, dt * 3);
    const e = this.emoteZoom * this.emoteZoom * (3 - 2 * this.emoteZoom);
    const z = e * 0.26;
    this.camera.position.set(
      this.camPos.x + sway + (this.camLook.x - this.camPos.x) * z,
      this.camPos.y + (this.camLook.y + 1.2 - this.camPos.y) * z,
      this.camPos.z + (this.camLook.z - this.camPos.z) * z,
    );
    this.v3.copy(this.camLook);
    this.v3.y += 1.0 * e;
    this.v3.x += (this.hero.root.position.x - this.camLook.x) * e * 0.25;
    this.camera.lookAt(this.v3);

    // drag to spin the hero (lobby and wardrobe); a flick keeps it turning for a moment
    if (!this.dragging) {
      this.heroSpin += this.spinVel * dt;
      this.spinVel *= Math.exp(-3.5 * dt);
    }
    const base = this.view === 'wardrobe' ? 0 : -0.8 + Math.sin(this.t * 0.6) * 0.1 * Math.exp(-Math.abs(this.spinVel));
    this.hero.root.rotation.y = base + this.heroSpin;
    if (this.emoteUntil && this.t > this.emoteUntil) {
      this.emoteUntil = 0;
      this.hero.gesture = 'idle';
    }
    this.hero.update(dt, 0);

    this.viewerHolder.rotation.y += dt * 0.7;
    this.viewerRays.rotation.z += dt * 0.05;
    this.podiumRays.rotation.z = 0;
    this.bulbs.forEach((b, i) => {
      const on = Math.sin(this.t * 5 + i * 0.9) > 0;
      (b.material as THREE.MeshBasicMaterial).color.setScalar(on ? 2.4 : 0.6);
    });
    if (this.view === 'weapon') {
      for (const p of this.sparks) {
        p.userData.y = (p.userData.y + dt * 0.8) % 4;
        p.userData.a += dt * 0.6;
        p.position.set(VIEWER_X + Math.cos(p.userData.a) * p.userData.r, 0.6 + p.userData.y, Math.sin(p.userData.a) * p.userData.r);
        p.scale.setScalar(1 - p.userData.y / 4);
      }
    }
    for (const c of this.viewerDecor.children) c.rotation.y += (c.userData.spin as number) * dt;
    this.viewerHolder.position.y = 2.4 + Math.sin(this.t * 1.5) * 0.1;
  }

  private animateLife(dt: number): void {
    this.backdrop?.update(dt, this.t);
    this.modeAnims.get(this.modeId)?.(this.t);
    // sky and fog ease towards the current map's colours
    this.sky.lerp(this.skyTarget, Math.min(1, dt * 3));
    if (this.view !== 'weapon') {
      this.bgColor.copy(this.sky);
      (this.scene.fog as THREE.Fog).color.copy(this.sky);
    }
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
      const pool = this.partyCrew.length ? this.partyCrew : this.partyKey ? [] : this.crew;
      const m = pool[(Math.random() * pool.length) | 0];
      const g = (['wave', 'dance', 'cheer', 'salute', 'idle'] as const)[(Math.random() * 5) | 0];
      if (m) m.gesture = g;
    }
    for (const m of this.crew) m.update(dt, 0);
    for (const m of this.partyCrew) m.update(dt, 0);
    for (const m of this.podiumCrew) m.update(dt, 0);
    if (this.heroTag) {
      // follows the hero (it is rebuilt when the look changes) and hides while the hero emotes up close
      this.heroTag.position.copy(this.hero.root.position);
      this.heroTag.position.y += 3.75 * this.hero.root.scale.y;
      this.heroTag.visible = this.view === 'lobby' && this.emoteUntil <= 0;
    }
    for (const m of this.partyCrew) {
      const tag = m.root.getObjectByName('tag');
      if (tag) tag.visible = this.view === 'lobby';
    }
    this.vfx.update(dt);
  }


}
