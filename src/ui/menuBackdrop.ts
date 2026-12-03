import * as THREE from 'three';
import { toon } from '../game/toon';
import { modelSized } from '../game/assets';
import { barrelPallet, containerMesh, crateStack, wallTexture, type BuildStyle } from '../game/map';

/**
 * Animated scenery behind the lobby squad, one per map, so the menu already
 * shows where you are about to play: dusty desert, harbour with a crane,
 * old town, snowfall, jungle temple with a waterfall, space with Earth,
 * junkyard and a cheering stadium.
 */
export interface Backdrop {
  id: string;
  group: THREE.Group;
  sky: number;
  /** two colours of the studded floor */
  floor: [string, string];
  fog: [number, number];
  clouds: boolean;
  update(dt: number, t: number): void;
  dispose(): void;
}

const unit = new THREE.BoxGeometry(1, 1, 1);
const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);

type Range = { x: [number, number]; y: [number, number]; z: [number, number] };
type ParticleKind = 'dust' | 'snow' | 'leaves' | 'confetti' | 'stars' | 'fireflies' | 'embers';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Small instanced boxes that drift, fall, twinkle or float, wrapping around inside a box. */
class Particles {
  readonly mesh: THREE.InstancedMesh;
  private p: Float32Array;
  private v: Float32Array;
  private ph: Float32Array;
  private o = new THREE.Object3D();

  constructor(private kind: ParticleKind, private n: number, colors: number[], private size: number, private r: Range) {
    const glow = kind === 'stars' || kind === 'fireflies' || kind === 'embers';
    const mat = new THREE.MeshBasicMaterial({ toneMapped: !glow, transparent: kind === 'dust', opacity: kind === 'dust' ? 0.6 : 1 });
    this.mesh = new THREE.InstancedMesh(unit, mat, n);
    this.mesh.frustumCulled = false;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.ph = new Float32Array(n);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      this.p[i * 3] = rnd(...r.x);
      this.p[i * 3 + 1] = rnd(...r.y);
      this.p[i * 3 + 2] = rnd(...r.z);
      this.ph[i] = Math.random() * 100;
      const [vx, vy] =
        kind === 'dust' ? [rnd(2.5, 5), rnd(-0.2, 0.3)]
          : kind === 'snow' ? [rnd(-0.3, 0.3), -rnd(1.1, 2)]
            : kind === 'leaves' ? [rnd(0.4, 1.2), -rnd(0.6, 1.1)]
              : kind === 'confetti' ? [rnd(-0.5, 0.5), -rnd(1.4, 2.4)]
                : kind === 'embers' ? [rnd(-0.2, 0.4), rnd(0.8, 1.8)]
                  : [0, 0];
      this.v[i * 3] = vx;
      this.v[i * 3 + 1] = vy;
      c.setHex(colors[i % colors.length]);
      if (glow) c.multiplyScalar(kind === 'stars' ? 1.4 : 2.2);
      this.mesh.setColorAt(i, c);
    }
    this.update(0, 0);
  }

  update(dt: number, t: number): void {
    const { p, v, ph, r, o } = this;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      let s = this.size;
      if (this.kind === 'stars') {
        s *= 0.6 + 0.4 * Math.sin(t * 2 + ph[i]);
        o.position.set(p[k], p[k + 1], p[k + 2]);
        o.rotation.set(0, 0, 0);
      } else if (this.kind === 'fireflies') {
        s *= 0.5 + 0.5 * Math.max(0, Math.sin(t * 1.6 + ph[i]));
        o.position.set(p[k] + Math.sin(t * 0.5 + ph[i]) * 1.2, p[k + 1] + Math.sin(t * 0.8 + ph[i] * 2) * 0.6, p[k + 2] + Math.cos(t * 0.4 + ph[i]) * 1.2);
        o.rotation.set(0, 0, 0);
      } else {
        p[k] += (v[k] + (this.kind === 'snow' || this.kind === 'leaves' ? Math.sin(t + ph[i]) * 0.5 : 0)) * dt;
        p[k + 1] += v[k + 1] * dt;
        if (p[k] > r.x[1]) p[k] = r.x[0];
        if (p[k] < r.x[0]) p[k] = r.x[1];
        if (p[k + 1] < r.y[0]) p[k + 1] = r.y[1];
        if (p[k + 1] > r.y[1]) p[k + 1] = r.y[0];
        o.position.set(p[k], p[k + 1], p[k + 2]);
        const spin = this.kind === 'leaves' || this.kind === 'confetti' ? t * 3 + ph[i] : 0;
        o.rotation.set(spin, spin * 0.7, 0);
        if (this.kind === 'embers') s *= 1 - (p[k + 1] - r.y[0]) / (r.y[1] - r.y[0]);
        if (this.kind === 'leaves' || this.kind === 'confetti') o.scale.set(s, s * 0.15, s * 0.7);
      }
      if (this.kind !== 'leaves' && this.kind !== 'confetti') o.scale.setScalar(Math.max(0.001, s));
      o.updateMatrix();
      this.mesh.setMatrixAt(i, o.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Helper that collects meshes, materials and per-frame animations for one backdrop. */
class Kit {
  readonly g = new THREE.Group();
  readonly anims: ((dt: number, t: number) => void)[] = [];
  private mats = new Map<string, THREE.Material>();
  private texs: THREE.Texture[] = [];
  private owned: THREE.Object3D[] = [];

  mat(color: number, basic = false): THREE.Material {
    const key = `${color}-${basic}`;
    let m = this.mats.get(key);
    if (!m) {
      m = basic ? new THREE.MeshBasicMaterial({ color, toneMapped: false }) : toon({ color });
      this.mats.set(key, m);
    }
    return m;
  }

  box(color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, parent: THREE.Object3D = this.g, basic = false): THREE.Mesh {
    const m = new THREE.Mesh(unit, this.mat(color, basic));
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    m.castShadow = !basic;
    parent.add(m);
    return m;
  }

  cyl(color: number, r: number, h: number, x: number, y: number, z: number, parent: THREE.Object3D = this.g): THREE.Mesh {
    const m = new THREE.Mesh(cyl, this.mat(color));
    m.scale.set(r * 2, h, r * 2);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  model(key: string, h: number, x: number, z: number, rot = 0): THREE.Object3D | null {
    const m = modelSized(key, h);
    if (m) {
      m.position.set(x, 0, z);
      m.rotation.y = rot;
      this.g.add(m);
    }
    return m;
  }

  particles(kind: ParticleKind, n: number, colors: number[], size: number, r: Range): void {
    const p = new Particles(kind, n, colors, size, r);
    this.g.add(p.mesh);
    this.anims.push((dt, t) => p.update(dt, t));
  }

  /** A toon material with the game's wall pattern (bricks, blocks, panels) tiled `rx` x `ry` times. */
  textured(style: BuildStyle, color: number, rx: number, ry: number): THREE.Material {
    const key = `tex-${style}-${color}-${rx}-${ry}`;
    let m = this.mats.get(key);
    if (!m) {
      const t = wallTexture(style).clone();
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.needsUpdate = true;
      this.texs.push(t);
      m = toon({ color, map: t });
      this.mats.set(key, m);
    }
    return m;
  }

  /** House-like block with a darker trim, door and a grid of windows facing the camera. */
  house(color: number, trim: number, win: number, w: number, h: number, d: number, x: number, z: number, roof?: number, style?: BuildStyle): void {
    const body = this.box(color, w, h, d, x, h / 2, z);
    if (style) body.material = this.textured(style, color, Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    this.box(trim, w + 0.3, 0.35, d + 0.3, x, h + 0.15, z);
    // darker foot along the ground
    this.box(trim, w + 0.12, 0.45, d + 0.12, x, 0.22, z);
    if (roof !== undefined) {
      const r = this.box(roof, w * 0.75, w * 0.75, d + 0.2, x, h + 0.3, z);
      r.rotation.z = Math.PI / 4;
      r.scale.y = w * 0.75;
      r.position.y = h + 0.2;
    } else {
      // little rooftop box (water tank / stairwell)
      this.box(color, Math.min(1.6, w * 0.3), 0.9, 1.2, x + w * 0.22, h + 0.75, z - d * 0.15);
    }
    const front = z + d / 2;
    // door with a frame, a step and a small awning
    this.box(trim, 1.3, 2.05, 0.1, x, 1.02, front + 0.02);
    this.box(0x5b3a22, 0.95, 1.8, 0.14, x, 0.9, front + 0.04);
    this.box(0xc9c2b4, 1.6, 0.18, 0.5, x, 0.09, front + 0.25);
    const aw = this.box(trim, 1.7, 0.12, 0.7, x, 2.25, front + 0.3);
    aw.rotation.x = 0.3;
    const cols = Math.max(1, Math.floor(w / 1.8)), rows = Math.max(1, Math.floor((h - 1.6) / 1.6));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const wx = x - w / 2 + (c + 0.5) * (w / cols);
        if (r === 0 && Math.abs(wx - x) < 0.8) continue;
        const wy = 1.6 + r * 1.6 + 0.4;
        this.box(0xf4efe6, 0.86, 0.96, 0.08, wx, wy, front + 0.02);
        this.box(win, 0.66, 0.76, 0.1, wx, wy, front + 0.04);
        this.box(0xf4efe6, 0.04, 0.76, 0.11, wx, wy, front + 0.05);
        this.box(trim, 1, 0.12, 0.26, wx, wy - 0.52, front + 0.1);
        // shutters on the bigger houses
        if (w >= 6 && cols <= 4) for (const sx of [-0.55, 0.55]) this.box(trim, 0.22, 0.9, 0.06, wx + sx, wy, front + 0.05);
      }
    }
  }

  /** A shipping container like the ones in the game (length along x before `rot`). */
  container(len: number, color: number, x: number, y: number, z: number, rot = 0, scale = 1.05): THREE.Group {
    const c = containerMesh(len, color);
    c.position.set(x, y, z);
    c.rotation.y = rot;
    c.scale.setScalar(scale);
    this.g.add(c);
    this.owned.push(c);
    return c;
  }

  /** Something prebuilt (a crate stack, a barrel pallet ...) placed on the ground. */
  prop(o: THREE.Object3D, x: number, z: number, rot = 0, scale = 1): THREE.Object3D {
    o.position.set(x, 0, z);
    o.rotation.y = rot;
    o.scale.setScalar(scale);
    this.g.add(o);
    this.owned.push(o);
    return o;
  }

  /** Wooden crates and blue/red barrels scattered at the given spots. */
  clutter(spots: [number, number][], crate = 0xc8955a): void {
    spots.forEach(([x, z], i) => {
      if (i % 3 === 2) this.prop(barrelPallet(i % 2 === 0), x, z, i * 0.7, 1.1);
      else this.prop(crateStack(crate, i % 2 === 0), x, z, i * 0.9, 1.25);
    });
  }

  /** Street lamp with a warm glowing head. */
  lamp(x: number, z: number, h = 4): void {
    this.box(0x2a2f3a, 0.5, 0.3, 0.5, x, 0.15, z);
    this.box(0x2a2f3a, 0.18, h, 0.18, x, h / 2, z);
    this.box(0x2a2f3a, 0.9, 0.12, 0.18, x + 0.35, h, z);
    this.box(0xffe9a0, 0.4, 0.3, 0.4, x + 0.7, h - 0.2, z, this.g, true);
  }

  build(id: string, sky: number, floor: [string, string], fog: [number, number], clouds = true): Backdrop {
    const { g, anims, mats, texs, owned } = this;
    return {
      id, group: g, sky, floor, fog, clouds,
      update: (dt, t) => { for (const a of anims) a(dt, t); },
      dispose: () => {
        for (const m of mats.values()) m.dispose();
        for (const t of texs) t.dispose();
        // containers, crates and barrels build their own geometry (their materials are shared, keep those)
        for (const p of owned) p.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose(); });
        g.traverse((o) => {
          if (o instanceof THREE.InstancedMesh) {
            o.dispose();
            (o.material as THREE.Material).dispose();
          }
        });
      },
    };
  }
}

const WIDE: Range = { x: [-26, 26], y: [0, 16], z: [-30, 2] };

function stripesTexture(a: string, b: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = a;
  g.fillRect(0, 0, 16, 64);
  g.fillStyle = b;
  for (let y = 0; y < 64; y += 16) g.fillRect(0, y, 16, 6);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function earthTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2f7fe0';
  g.fillRect(0, 0, 256, 128);
  const blob = (color: string, n: number, r: number) => {
    g.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const x = Math.random() * 256, y = 20 + Math.random() * 88;
      for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.arc(x + rnd(-r, r), y + rnd(-r / 2, r / 2), rnd(r * 0.4, r), 0, Math.PI * 2);
        g.fill();
      }
    }
  };
  blob('#4fbf5a', 7, 14);
  blob('#e8d08a', 3, 8);
  blob('rgba(255,255,255,0.85)', 10, 9);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------------ the eight maps

function dune(): Backdrop {
  const k = new Kit();
  k.house(0xe8c38a, 0xc99a5b, 0x6b4a2a, 7, 4.5, 5, -15, -13, undefined, 'sand');
  k.house(0xf0d29c, 0xc99a5b, 0x6b4a2a, 5, 6.5, 5, -9, -18, undefined, 'sand');
  k.house(0xe2b97a, 0xb5864a, 0x6b4a2a, 8, 4, 5, 13, -14, undefined, 'sand');
  k.house(0xf3dcab, 0xc99a5b, 0x5b3a1e, 6, 8, 6, 4, -24, undefined, 'sand');
  k.clutter([[8.5, -5.5], [-11.5, -6], [19, -10], [-19.5, -11], [3, -11]]);
  // dome on the tall one
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), k.mat(0x4fb3c9));
  dome.position.set(4, 8.3, -24);
  k.g.add(dome);
  for (const [x, z, h] of [[-11, -7, 6.5], [9.5, -8, 7], [-19, -4, 5.5], [17, -6, 6], [0, -15, 6.5]] as const) k.model('tree:palm', h, x, z, x);
  for (const [x, z] of [[7, -4], [-8, -11]] as const) k.model('cactus', 2.2, x, z);
  // dunes on the horizon
  for (const [x, s] of [[-24, 14], [0, 18], [24, 13]] as const) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10), k.mat(0xebc27a));
    d.scale.set(s, s * 0.32, 8);
    d.position.set(x, -1, -36);
    k.g.add(d);
  }
  const sun = k.box(0xffe08a, 5, 5, 0.2, 16, 15, -40, k.g, true);
  k.anims.push((_, t) => (sun.rotation.z = t * 0.1));
  // a tumbleweed rolling past
  const weed = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 0), k.mat(0xb08a4a));
  k.g.add(weed);
  k.anims.push((_, t) => {
    const u = (t * 0.18) % 1;
    weed.position.set(-24 + u * 48, 0.6 + Math.abs(Math.sin(t * 4)) * 0.6, -6);
    weed.rotation.z = -t * 5;
  });
  // old town wall with battlements and a gate behind the houses
  for (let x = -30; x <= 30; x += 4) {
    if (Math.abs(x - 10) < 2) continue;
    k.box(0xd9a865, 4, 5, 1.6, x, 2.5, -30).material = k.textured('sand', 0xd9a865, 2, 2);
    k.box(0xc9985a, 1.2, 0.9, 1.6, x - 1.2, 5.45, -30);
    k.box(0xc9985a, 1.2, 0.9, 1.6, x + 1.2, 5.45, -30);
  }
  k.box(0xc9985a, 2, 7, 2, 8, 3.5, -30);
  k.box(0xc9985a, 2, 7, 2, 12, 3.5, -30);
  k.box(0xb5864a, 6, 1.4, 2, 10, 6.4, -30);
  // second row of houses peeking over the wall
  ([[-24, 7, 0xf0d29c], [-18, 9, 0xe8c38a], [-2, 8, 0xf3dcab], [16, 10, 0xe2b97a], [23, 7, 0xf0d29c]] as const)
    .forEach(([x, h, c]) => k.house(c, 0xc99a5b, 0x6b4a2a, 5, h, 4, x, -35));
  // minaret with a dome and a little balcony
  k.cyl(0xf3dcab, 1.1, 16, -12, 8, -33);
  k.cyl(0xc99a5b, 1.6, 0.5, -12, 12, -33);
  const mdome = new THREE.Mesh(new THREE.SphereGeometry(1.2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), k.mat(0x4fb3c9));
  mdome.position.set(-12, 16, -33);
  k.g.add(mdome);
  // flat-topped mesas far away
  for (const [x, w, h] of [[-40, 18, 9], [-14, 12, 6], [30, 22, 11]] as const) {
    k.box(0xd08a4a, w, h, 8, x, h / 2, -55);
    k.box(0xc07a3a, w * 0.9, 0.8, 7.4, x, h + 0.4, -55);
  }
  // market: striped awnings over stalls with fruit crates
  ([[11, -7, 0xff5a4e], [15, -9, 0x3d8bff], [-15, -8, 0x3fcf6e]] as const).forEach(([x, z, c]) => {
    for (const dx of [-1.3, 1.3]) k.box(0x8a5a30, 0.15, 2.6, 0.15, x + dx, 1.3, z);
    const aw = k.box(c, 3, 0.15, 2, x, 2.7, z + 0.3);
    aw.rotation.x = 0.25;
    k.box(0xffffff, 3, 0.16, 0.4, x, 2.72, z - 0.1).rotation.x = 0.25;
    k.box(0x9b6a3a, 2.4, 0.8, 1.2, x, 0.4, z);
    for (let i = 0; i < 5; i++) k.box([0xff8a1f, 0xffd23f, 0xff4d4d, 0x7dcf4a, 0xb060ff][i], 0.32, 0.32, 0.32, x - 0.9 + i * 0.45, 0.96, z + rnd(-0.3, 0.3));
  });
  // bunting between two houses
  const flags: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const f = k.box([0xff5a4e, 0xffd23f, 0x3d8bff][i % 3], 0.5, 0.6, 0.05, -14.2 + i * 0.75, 4.8 - Math.sin((i / 8) * Math.PI) * 0.7, -10.4);
    f.rotation.z = Math.PI / 4;
    flags.push(f);
  }
  k.anims.push((_, t) => flags.forEach((f, i) => (f.rotation.x = Math.sin(t * 2.5 + i) * 0.4)));
  // a camel strolling along the wall
  const camel = new THREE.Group();
  const tan = 0xc8955a;
  k.box(tan, 2.2, 1, 0.9, 0, 2.2, 0, camel);
  k.box(tan, 0.9, 0.7, 0.8, 0, 2.9, 0, camel);
  k.box(tan, 0.4, 1.4, 0.4, 1.2, 2.8, 0, camel).rotation.z = -0.4;
  k.box(tan, 0.8, 0.45, 0.45, 1.6, 3.5, 0, camel);
  const legs: THREE.Mesh[] = [];
  for (const [x, z] of [[-0.8, 0.3], [-0.8, -0.3], [0.8, 0.3], [0.8, -0.3]] as const) legs.push(k.box(0xb5844a, 0.25, 1.7, 0.25, x, 0.85, z, camel));
  k.g.add(camel);
  k.anims.push((_, t) => {
    const u = (t * 0.035) % 1;
    camel.position.set(-34 + u * 68, 0, -24);
    legs.forEach((l, i) => (l.rotation.z = Math.sin(t * 4 + (i % 2) * Math.PI) * 0.3));
  });
  // vultures circling high up
  for (let i = 0; i < 3; i++) {
    const v = new THREE.Group();
    k.box(0x3a2a20, 2, 0.1, 0.5, 0, 0, 0, v);
    k.box(0x3a2a20, 0.4, 0.3, 0.9, 0, 0, 0, v);
    k.g.add(v);
    k.anims.push((_, t) => {
      const a = t * 0.2 + i * 2.1;
      v.position.set(Math.cos(a) * 14, 20 + i * 1.5, -30 + Math.sin(a) * 8);
      v.rotation.set(0, -a, Math.sin(t + i) * 0.2);
    });
  }
  k.particles('dust', 140, [0xf5deb0, 0xe9c891, 0xfff1d0], 0.12, WIDE);
  return k.build('sandsturm', 0x8fcdf2, ['#d6a356', '#c79446'], [34, 95]);
}

function cargo(): Backdrop {
  const k = new Kit();
  const cols = [0xff5a4e, 0x3d8bff, 0xffa53b, 0x3fcf6e, 0xffd23f, 0xa66cff];
  let ci = 0;
  for (const [x, z, n, rot] of [[-14, -12, 3, 0], [-14, -15, 2, 0], [13, -11, 2, Math.PI / 2], [17, -15, 3, Math.PI / 2], [-6, -20, 2, 0]] as const) {
    for (let i = 0; i < n; i++) k.container(6, cols[ci++ % cols.length], x, i * 2.62, z, rot + (i % 2 ? 0.04 : 0));
  }
  k.container(4, 0x3d8bff, 9.5, 0, -8, 0.25);
  k.clutter([[-9, -7], [-17.5, -8.5], [6, -11], [15.5, -6], [-3, -13]]);
  // concrete quay edge with bollards and lamps
  for (let x = -24; x <= 24; x += 8) {
    k.box(0x2a2f3a, 0.6, 0.7, 0.6, x, 0.35, -27.3);
    k.box(0x2a2f3a, 0.8, 0.15, 0.8, x, 0.75, -27.3);
  }
  for (const x of [-20, -4, 12, 22]) k.lamp(x, -25, 5);
  // forklift parked by the stacks
  const fork = new THREE.Group();
  fork.position.set(-9.5, 0, -12);
  fork.rotation.y = 0.6;
  k.g.add(fork);
  k.box(0xffc21a, 2.2, 1, 1.4, 0, 0.8, 0, fork);
  k.box(0x2a2f3a, 0.1, 1.4, 0.1, -0.5, 2, 0.6, fork);
  k.box(0x2a2f3a, 0.1, 1.4, 0.1, -0.5, 2, -0.6, fork);
  k.box(0x2a2f3a, 1.4, 0.1, 1.4, -0.3, 2.7, 0, fork);
  k.box(0x3a3f4a, 0.15, 2.4, 1.2, 1.2, 1.4, 0, fork);
  k.box(0x8a8f9a, 1.2, 0.08, 0.2, 1.8, 0.3, 0.35, fork);
  k.box(0x8a8f9a, 1.2, 0.08, 0.2, 1.8, 0.3, -0.35, fork);
  for (const [x, z] of [[-0.7, 0.7], [0.7, 0.7], [-0.7, -0.7], [0.7, -0.7]] as const) k.cyl(0x22252c, 0.35, 0.3, x, 0.35, z, fork).rotation.x = Math.PI / 2;
  // gantry crane whose arm swings slowly
  const crane = new THREE.Group();
  crane.position.set(6, 0, -18);
  k.g.add(crane);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) k.box(0xffc21a, 0.4, 14, 0.4, x, 7, z, crane);
  const arm = new THREE.Group();
  arm.position.y = 14;
  crane.add(arm);
  k.box(0xffc21a, 16, 0.8, 1, 4, 0, 0, arm);
  k.box(0x3a3f4a, 2, 1.5, 1.5, -3.5, 0.6, 0, arm);
  const hook = k.box(0x3a3f4a, 0.1, 6, 0.1, 9, -3, 0, arm);
  const box = k.box(0xff5a4e, 3, 1.4, 1.4, 9, -6.6, 0, arm);
  k.anims.push((_, t) => {
    arm.rotation.y = Math.sin(t * 0.25) * 0.9;
    const s = Math.sin(t * 0.5);
    hook.scale.y = 5 + s;
    hook.position.y = -(5 + s) / 2;
    box.position.y = -(5 + s) - 0.7;
  });
  // sea with rolling wave strips and a boat
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(200, 60), k.mat(0x2f8fd8));
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, 0.02, -58);
  k.g.add(sea);
  k.box(0xd0d6e0, 120, 0.6, 2, 0, 0.3, -28.5);
  const waves: THREE.Mesh[] = [];
  for (let i = 0; i < 14; i++) waves.push(k.box(0xbfe9ff, rnd(2, 5), 0.05, 0.3, rnd(-40, 40), 0.08, rnd(-34, -50), k.g, true));
  const boat = new THREE.Group();
  k.box(0xe14b3b, 8, 1.4, 2.6, 0, 0.7, 0, boat);
  k.box(0xffffff, 3, 1.6, 2, -1.5, 2.2, 0, boat);
  k.box(0x3a3f4a, 0.5, 1.4, 0.5, -1, 3.6, 0, boat);
  boat.position.set(0, 0, -44);
  k.g.add(boat);
  k.anims.push((dt, t) => {
    for (const w of waves) {
      w.position.x += dt * 1.5;
      if (w.position.x > 40) w.position.x = -40;
    }
    boat.position.x = -50 + ((t * 2.2) % 100);
    boat.rotation.z = Math.sin(t * 1.4) * 0.04;
    boat.position.y = Math.sin(t * 1.2) * 0.15;
  });
  // gulls circling
  for (let i = 0; i < 4; i++) {
    const gull = new THREE.Group();
    const wl = k.box(0xffffff, 0.9, 0.08, 0.3, -0.4, 0, 0, gull);
    const wr = k.box(0xffffff, 0.9, 0.08, 0.3, 0.4, 0, 0, gull);
    k.g.add(gull);
    const r = rnd(6, 12), h = rnd(10, 15), sp = rnd(0.25, 0.45), off = i * 1.6;
    k.anims.push((_, t) => {
      const a = t * sp + off;
      gull.position.set(Math.cos(a) * r, h + Math.sin(t * 2 + i) * 0.4, -18 + Math.sin(a) * r * 0.5);
      gull.rotation.y = -a;
      wl.rotation.z = Math.sin(t * 8 + i) * 0.5;
      wr.rotation.z = -Math.sin(t * 8 + i) * 0.5;
    });
  }
  return k.build('hafen', 0x8cc8f0, ['#848f9d', '#76818f'], [36, 100]);
}

function palermo(): Backdrop {
  const k = new Kit();
  k.house(0xe39a6a, 0xa8573a, 0x2f6b4a, 6, 7, 5, -15, -13, 0xb84a2a, 'stucco');
  k.house(0xf2c58a, 0xb07a4a, 0x2f6b4a, 5, 9, 5, -9, -19, 0xb84a2a, 'stucco');
  k.house(0xd97a5a, 0x9a4a32, 0x2f6b4a, 7, 6, 5, 13, -14, 0xa8402a, 'stucco');
  k.house(0xf0d6a8, 0xb5864a, 0x2f6b4a, 6, 8, 5, 6, -22, 0xb84a2a, 'stucco');
  // balconies with flower boxes
  for (const [x, y, z] of [[-15, 4.4, -10.5], [13, 4.2, -11.5]] as const) {
    k.box(0x9a4a32, 2.4, 0.18, 0.8, x, y, z);
    for (const dx of [-1.1, -0.55, 0, 0.55, 1.1]) k.box(0x2a2f3a, 0.06, 0.7, 0.06, x + dx, y + 0.42, z + 0.36);
    k.box(0x2a2f3a, 2.4, 0.06, 0.06, x, y + 0.78, z + 0.36);
    k.box(0x6b3a22, 1.6, 0.25, 0.3, x, y + 0.24, z + 0.2);
    for (const dx of [-0.6, 0, 0.6]) k.box([0xff5a4e, 0xffd23f, 0xff7ab0][(dx + 0.6) / 0.6 | 0], 0.3, 0.25, 0.25, x + dx, y + 0.48, z + 0.2);
  }
  k.clutter([[-8, -7.5], [9, -6], [18.5, -9], [-19, -8]], 0xb5824a);
  // church tower with a bell
  k.box(0xe8dcc4, 3, 13, 3, -1, 6.5, -27);
  const bell = k.box(0xd9a838, 0.9, 0.9, 0.9, -1, 11.6, -25.4);
  k.anims.push((_, t) => (bell.rotation.z = Math.sin(t * 2) * 0.4));
  // laundry line that sways between two houses
  const cloth = [0xff5a4e, 0xffffff, 0x3d8bff, 0xffd23f, 0x3fcf6e];
  const line: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) line.push(k.box(cloth[i], 0.8, 1, 0.05, -12.5 + i * 0.9, 5.6, -10.4));
  k.box(0x333333, 5, 0.04, 0.04, -10.5, 6.1, -10.4);
  k.anims.push((_, t) => line.forEach((c, i) => (c.rotation.x = Math.sin(t * 2.2 + i) * 0.35)));
  for (const [x, z] of [[-6, -9], [9, -8], [-19, -6], [18, -7]] as const) {
    k.box(0x2a2f3a, 0.2, 4, 0.2, x, 2, z);
    k.box(0xffe9a0, 0.6, 0.6, 0.6, x, 4.2, z, k.g, true);
  }
  for (const [x, z] of [[-3, -14], [11, -5]] as const) k.model('tree:default', 5, x, z, x);
  k.particles('leaves', 50, [0xe0a040, 0x8ac04a, 0xd06a30], 0.35, WIDE);
  return k.build('altstadt', 0x92c4ec, ['#c4a684', '#b39470'], [34, 95]);
}

function frost(): Backdrop {
  const k = new Kit();
  const trees = ['tree:pine', 'tree:pineTall', 'tree:pineRound'];
  ([[-12, -9, 6], [-17, -14, 7], [-6, -18, 8], [11, -10, 6.5], [16, -15, 7.5], [5, -20, 7], [-20, -5, 5], [20, -5, 5.5], [0, -26, 9]] as const)
    .forEach(([x, z, h], i) => k.model(trees[i % 3], h, x, z, i));
  // bunker with a snowy roof and a blinking light
  k.box(0x7d889e, 7, 3, 5, -12, 1.5, -18);
  k.box(0xf4f8ff, 7.4, 0.5, 5.4, -12, 3.2, -18);
  k.box(0x2a2f3a, 3, 0.5, 0.1, -12, 2, -15.45);
  const lamp = k.box(0xff4d4d, 0.4, 0.4, 0.4, -9, 3.7, -16, k.g, true);
  k.anims.push((_, t) => (lamp.visible = Math.sin(t * 4) > 0));
  // icy hills
  for (const [x, s] of [[-26, 12], [-4, 16], [22, 14]] as const) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10), k.mat(0xe6f2ff));
    h.scale.set(s, s * 0.55, 8);
    h.position.set(x, -1, -36);
    k.g.add(h);
  }
  // snowman
  k.cyl(0xffffff, 0.8, 1.4, 8, 0.7, -6);
  k.cyl(0xffffff, 0.55, 1, 8, 1.9, -6);
  k.box(0xff8a1f, 0.12, 0.12, 0.6, 8, 2, -5.5);
  // snowy mountains on the horizon
  for (const [x, r, h] of [[-34, 14, 22], [-10, 18, 28], [18, 15, 24], [40, 12, 18]] as const) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), k.mat(0x8fa6c4));
    m.position.set(x, h / 2 - 1, -60);
    k.g.add(m);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.42, h * 0.42, 5), k.mat(0xffffff));
    cap.position.set(x, h - 1 - h * 0.21 + 0.05, -60);
    k.g.add(cap);
  }
  // log cabin with a smoking chimney and a warm window
  k.box(0x8a5a30, 6, 3.4, 4.5, 13, 1.7, -19);
  const roof = k.box(0xffffff, 4.6, 4.6, 5, 13, 3.6, -19);
  roof.rotation.z = Math.PI / 4;
  roof.scale.set(4.4, 4.4, 5);
  k.box(0x5b3a1e, 0.9, 2.6, 0.9, 14.8, 5.4, -19);
  k.box(0xffc85a, 1.2, 1, 0.1, 11.6, 1.9, -16.7, k.g, true);
  k.box(0xffc85a, 1.2, 1, 0.1, 14.4, 1.9, -16.7, k.g, true);
  const smoke: THREE.Mesh[] = [];
  const smokeMat = new THREE.MeshBasicMaterial({ color: 0xdfe6f0, transparent: true, opacity: 0.6, depthWrite: false });
  for (let i = 0; i < 6; i++) {
    const p = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 0), smokeMat);
    k.g.add(p);
    smoke.push(p);
  }
  k.anims.push((_, t) => smoke.forEach((p, i) => {
    const u = (t * 0.25 + i / smoke.length) % 1;
    p.position.set(14.8 + u * 2.5 + Math.sin(t + i) * 0.3, 6.8 + u * 6, -19);
    p.scale.setScalar(0.5 + u * 1.6);
  }));
  k.clutter([[8.5, -9], [-16, -9.5], [17.5, -10]], 0xb08a62);
  k.lamp(-4, -11, 4);
  // sled with a red seat
  k.box(0xc0392b, 1.8, 0.35, 0.9, -7, 0.45, -7);
  k.box(0x5b3a1e, 2.2, 0.12, 0.12, -7, 0.18, -6.6);
  k.box(0x5b3a1e, 2.2, 0.12, 0.12, -7, 0.18, -7.4);
  k.particles('snow', 320, [0xffffff, 0xeaf4ff], 0.12, WIDE);
  return k.build('frost', 0xa9cbeb, ['#bccfe8', '#a9c0de'], [28, 85]);
}

function temple(): Backdrop {
  const k = new Kit();
  // stepped pyramid with a glowing top
  for (let i = 0; i < 5; i++) k.box(i % 2 ? 0x9bab86 : 0xa9b894, 14 - i * 2.6, 2, 10 - i * 1.6, 0, 1 + i * 2, -26);
  k.box(0x8a9a76, 2.4, 10, 1, 0, 5, -20.6);
  const gem = k.box(0x5fffb0, 1.2, 1.2, 1.2, 0, 11.5, -26, k.g, true);
  k.anims.push((_, t) => {
    gem.rotation.set(t, t * 0.7, 0);
    gem.position.y = 11.5 + Math.sin(t * 1.5) * 0.3;
  });
  // cliff with a waterfall and a pond
  k.box(0x6b5a3a, 8, 12, 6, -18, 6, -20);
  k.box(0x4f9a3a, 8.4, 0.6, 6.4, -18, 12.2, -20);
  const tex = stripesTexture('#7fd8ff', '#e8fbff');
  tex.repeat.set(1, 3);
  const fall = new THREE.Mesh(new THREE.PlaneGeometry(3, 12), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  fall.position.set(-16, 6, -16.9);
  k.g.add(fall);
  const pond = new THREE.Mesh(new THREE.CircleGeometry(4, 24), k.mat(0x3fb8c8));
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(-15, 0.03, -14);
  k.g.add(pond);
  k.anims.push((dt) => {
    tex.offset.y += dt * 1.2;
  });
  const trees = ['tree:tallDark', 'tree:fat', 'tree:detailed', 'tree:palmBend'];
  ([[-11, -9, 6], [12, -10, 7], [17, -15, 8], [-22, -8, 6], [8, -18, 6], [20, -5, 5]] as const).forEach(([x, z, h], i) => k.model(trees[i % 4], h, x, z, i));
  for (const [x, z] of [[-7, -6], [6.5, -5], [14, -4]] as const) k.model('bush:large', 1.6, x, z);
  k.clutter([[-10, -8], [9.5, -7], [-15, -12.5]], 0x9a7a4a);
  // broken columns
  for (const [x, h] of [[-6, 3], [5.5, 2]] as const) k.box(0xb8c2a0, 0.9, h, 0.9, x, h / 2, -12);
  // green jungle mountains behind the pyramid
  for (const [x, r, h] of [[-36, 16, 20], [-6, 20, 26], [28, 17, 22]] as const) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), k.mat(0x3f8a4a));
    m.position.set(x, h / 2 - 1, -58);
    k.g.add(m);
  }
  // parrots flying loops
  ([0xff4d4d, 0x3d8bff, 0xffd23f] as const).forEach((c, i) => {
    const bird = new THREE.Group();
    k.box(c, 0.5, 0.4, 1, 0, 0, 0, bird);
    const wl = k.box(c, 1.2, 0.08, 0.5, -0.7, 0, 0, bird);
    const wr = k.box(c, 1.2, 0.08, 0.5, 0.7, 0, 0, bird);
    k.box(0xffd23f, 0.2, 0.2, 0.3, 0, 0, 0.6, bird);
    k.g.add(bird);
    k.anims.push((_, t) => {
      const a = t * 0.4 + i * 2;
      bird.position.set(Math.cos(a) * 12, 10 + Math.sin(t * 1.3 + i) * 1.5, -18 + Math.sin(a) * 6);
      bird.rotation.y = -a;
      wl.rotation.z = Math.sin(t * 10 + i) * 0.6;
      wr.rotation.z = -Math.sin(t * 10 + i) * 0.6;
    });
  });
  // hanging vines on the cliff
  for (let i = 0; i < 5; i++) k.box(0x2f8a3a, 0.15, rnd(3, 6), 0.15, -21 + i * 1.4, 12 - rnd(1.5, 3), -16.9);
  k.particles('fireflies', 40, [0xd8ff6a, 0xfff07a], 0.12, { x: [-18, 18], y: [0.5, 6], z: [-18, 0] });
  k.particles('leaves', 30, [0x3fae49, 0x6cc24a], 0.35, WIDE);
  return k.build('tempel', 0x96d2ae, ['#6faa4a', '#609a3e'], [32, 90]);
}

function orbit(): Backdrop {
  const k = new Kit();
  const earth = new THREE.Mesh(new THREE.SphereGeometry(14, 40, 24), new THREE.MeshBasicMaterial({ map: earthTexture() }));
  earth.position.set(-14, 4, -62);
  k.g.add(earth);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(2.4, 20, 12), k.mat(0xcfd5e2));
  k.g.add(moon);
  k.anims.push((_, t) => {
    earth.rotation.y = t * 0.05;
    moon.position.set(16 + Math.cos(t * 0.1) * 4, 18 + Math.sin(t * 0.1) * 2, -50);
  });
  // cargo pods waiting on the deck
  k.container(4, 0xe1e6ee, 7.5, 0, -9, 0.35);
  k.container(4, 0x3d8bff, -7.5, 0, -10, -0.3);
  k.clutter([[-18, -8], [17, -7.5]], 0x9aa6b8);
  // station modules and an antenna dish
  k.cyl(0xe1e6ee, 1.6, 9, -13, 1.6, -14).rotation.z = Math.PI / 2;
  k.cyl(0xe1e6ee, 1.6, 6, 13, 1.6, -14).rotation.x = Math.PI / 2;
  k.box(0x3d8bff, 5, 0.1, 3, -13, 4.2, -14).rotation.z = 0.2;
  const dish = new THREE.Group();
  dish.position.set(7, 0, -20);
  k.g.add(dish);
  k.box(0x8a95a5, 0.5, 5, 0.5, 0, 2.5, 0, dish);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 0.4, 0.8, 18), k.mat(0xe1e6ee));
  plate.position.y = 5.4;
  plate.rotation.x = -0.8;
  dish.add(plate);
  k.anims.push((_, t) => (dish.rotation.y = Math.sin(t * 0.3) * 0.8));
  // satellite floating by
  const sat = new THREE.Group();
  k.box(0xd9a838, 1.2, 1.2, 1.2, 0, 0, 0, sat);
  k.box(0x3d6be0, 3, 0.08, 1.2, -2.1, 0, 0, sat);
  k.box(0x3d6be0, 3, 0.08, 1.2, 2.1, 0, 0, sat);
  k.g.add(sat);
  k.anims.push((_, t) => {
    sat.position.set(-30 + ((t * 1.4) % 60), 14 + Math.sin(t * 0.6), -26);
    sat.rotation.set(t * 0.3, t * 0.2, 0.2);
  });
  // blinking edge lights
  for (let i = 0; i < 8; i++) {
    const l = k.box(i % 2 ? 0x4fd2ff : 0xff8a1f, 0.3, 0.3, 0.3, -21 + i * 6, 0.2, -10, k.g, true);
    k.anims.push((_, t) => (l.visible = Math.sin(t * 3 + i) > -0.2));
  }
  k.particles('stars', 260, [0xffffff, 0xbfd8ff, 0xfff0c0], 0.18, { x: [-70, 70], y: [2, 45], z: [-75, -32] });
  return k.build('orbit', 0x0b1026, ['#7c889e', '#6d7990'], [60, 140], false);
}

function scrapyard(): Backdrop {
  const k = new Kit();
  const rust = [0x9c4a2a, 0x6b6f4a, 0x4a5a6a, 0x8a3a3a, 0x7a5a3a];
  // junk piles of tilted boxes
  for (const [cx, cz, n] of [[-14, -14, 10], [14, -15, 9], [0, -26, 12]] as const) {
    for (let i = 0; i < n; i++) {
      const b = k.box(rust[i % rust.length], rnd(1.5, 3.5), rnd(0.8, 2), rnd(1.5, 3), cx + rnd(-4, 4), rnd(0.4, 3.5) * (1 - i / n) + 0.5, cz + rnd(-3, 3));
      b.rotation.set(rnd(-0.4, 0.4), rnd(0, 3), rnd(-0.4, 0.4));
    }
  }
  // old car
  const car = new THREE.Group();
  car.position.set(-9, 0, -8);
  car.rotation.y = 0.5;
  k.g.add(car);
  k.box(0x4a7aa8, 4, 1, 2, 0, 0.9, 0, car);
  k.box(0x3a6a98, 2.2, 0.9, 1.8, -0.3, 1.8, 0, car);
  for (const [x, z] of [[-1.3, 1], [1.3, 1], [-1.3, -1], [1.3, -1]] as const) k.cyl(0x22252c, 0.45, 0.4, x, 0.45, z, car).rotation.x = Math.PI / 2;
  // rusty containers dumped at odd angles, barrel pallets
  k.container(6, 0x8a3a2a, 17, 0, -9, -0.5);
  k.container(4, 0x5a6a5a, -16, 0, -8, 0.4).rotation.z = 0.08;
  k.container(6, 0x9c5a2a, 4, 0, -14, 0.15);
  k.container(4, 0x4a5a6a, 4.5, 2.62, -14, 0.35);
  k.clutter([[-5, -10], [13.5, -5], [-19, -12]], 0x9a7a52);
  // tyre stack and barrels
  for (let i = 0; i < 4; i++) k.cyl(0x22252c, 0.7, 0.4, 9, 0.2 + i * 0.42, -7);
  for (const [x, z, c] of [[11, -5, 0xd94a2a], [12, -6.4, 0x3d8bff], [-12, -5, 0xd9a838]] as const) k.cyl(c, 0.55, 1.4, x, 0.7, z);
  // crane with a swinging magnet
  k.box(0xd9a838, 1, 12, 1, 7, 6, -20);
  const boom = new THREE.Group();
  boom.position.set(7, 12, -20);
  k.g.add(boom);
  k.box(0xd9a838, 10, 0.8, 0.8, -4, 0, 0, boom);
  const pend = new THREE.Group();
  pend.position.set(-8.5, 0, 0);
  boom.add(pend);
  k.box(0x333333, 0.08, 5, 0.08, 0, -2.5, 0, pend);
  k.cyl(0x4a4f5a, 1.1, 0.5, 0, -5.2, 0, pend);
  k.anims.push((_, t) => {
    boom.rotation.y = Math.sin(t * 0.2) * 0.6;
    pend.rotation.z = Math.sin(t * 1.3) * 0.25;
  });
  k.particles('embers', 40, [0xffa040, 0xffd060], 0.12, { x: [-16, -12], y: [1, 7], z: [-15, -12] });
  k.particles('dust', 80, [0xc8a880, 0xb89870], 0.1, WIDE);
  return k.build('schrott', 0xd6b086, ['#a08660', '#917650'], [32, 90]);
}

function arena(): Backdrop {
  const k = new Kit();
  // pitch lines
  for (const z of [-4, -12]) k.box(0xffffff, 40, 0.03, 0.25, 0, 0.02, z, k.g, true);
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.5, 40), k.mat(0xffffff, true));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, 0.03, -8);
  k.g.add(ring);
  // stands: three steps of seats behind and a cheering crowd
  const seat = [0x3d8bff, 0xffd23f, 0xff5a4e];
  for (let s = 0; s < 4; s++) k.box(0xd0d6e0, 60, 1.4, 2.4, 0, 0.7 + s * 1.4, -20 - s * 2.4);
  const n = 220;
  const crowd = new THREE.InstancedMesh(unit, new THREE.MeshToonMaterial(), n);
  const base: [number, number, number, number][] = [];
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const s = i % 4;
    base.push([rnd(-28, 28), 1.4 + s * 1.4 + 0.5, -20 - s * 2.4, Math.random() * 10]);
    c.setHex([seat[i % 3], 0xffffff, 0xf2c48d, 0x3fcf6e, 0xa66cff][i % 5]);
    crowd.setColorAt(i, c);
  }
  k.g.add(crowd);
  const o = new THREE.Object3D();
  k.anims.push((_, t) => {
    for (let i = 0; i < n; i++) {
      const [x, y, z, ph] = base[i];
      o.position.set(x, y + Math.max(0, Math.sin(t * 6 + ph)) * 0.35, z);
      o.scale.set(0.55, 0.9, 0.55);
      o.updateMatrix();
      crowd.setMatrixAt(i, o.matrix);
    }
    crowd.instanceMatrix.needsUpdate = true;
  });
  // floodlight towers
  for (const x of [-24, 24]) {
    k.box(0x8a95a5, 0.8, 18, 0.8, x, 9, -24);
    k.box(0x3a3f4a, 5, 2.6, 0.6, x, 18, -23.6);
    for (let i = 0; i < 6; i++) k.box(0xfffbe0, 0.8, 0.8, 0.2, x - 1.8 + (i % 3) * 1.8, 17.4 + Math.floor(i / 3) * 1.2, -23.2, k.g, true);
  }
  // goal
  k.box(0xffffff, 0.25, 2.4, 0.25, -14, 1.2, -9);
  k.box(0xffffff, 0.25, 2.4, 0.25, -14, 1.2, -5);
  k.box(0xffffff, 0.25, 0.25, 4.25, -14, 2.4, -7);
  k.particles('confetti', 140, [0xff5a4e, 0x3d8bff, 0xffd23f, 0x3fcf6e, 0xffffff, 0xa66cff], 0.4, { x: [-22, 22], y: [0, 16], z: [-22, 0] });
  return k.build('arena', 0x8cc8f0, ['#6cc24a', '#62b84a'], [38, 105]);
}

const BUILDERS: Record<string, () => Backdrop> = {
  sandsturm: dune, hafen: cargo, altstadt: palermo, frost, tempel: temple, orbit, schrott: scrapyard, arena,
};

export function buildBackdrop(mapId: string): Backdrop {
  return (BUILDERS[mapId] ?? dune)();
}
