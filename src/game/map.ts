import * as THREE from 'three';
import { toon } from './toon';
import type { MapDef } from './maps';
import { modelSized } from './assets';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** One piece of a round's layout (Container Clash): a container 1 tile wide, or a pallet of barrels. */
export interface LayoutPiece {
  x: number;
  z: number;
  /** tiles along its length */
  len: number;
  vertical: boolean;
  kind: 'container' | 'barrels' | 'wall' | 'crates' | 'tree';
  color: number;
  /** a second container sits on top */
  stack?: number;
}

export const TILE = 2;
const WALL_H = 2.2;
const CRATE_H = 1.3;
const CONTAINER_H = 2.5;

/** cell types: 0 empty, 1 wall, 2 crate, 3 container, 4 barrel, 5 tree, 6 bush, 7 jump pad */
const CELL: Record<string, number> = { '#': 1, c: 2, k: 3, b: 4, p: 5, h: 6, j: 7 };
const SOLID = (c: number) => c >= 1 && c <= 5;
const CRATE_HP = 70;
/** width of the island rim around the arena walls */
const RIM = 8;

interface Crate {
  hp: number;
  n: number;
  body: THREE.InstancedMesh;
  band: THREE.InstancedMesh;
  line: THREE.LineSegments;
  pos: THREE.Vector3;
  wobble: number;
}

export class GameMap {
  readonly w: number;
  readonly h: number;
  readonly spawns: [THREE.Vector3[], THREE.Vector3[]] = [[], []];
  private cells: Uint8Array;
  private open: number[] = [];
  private crates = new Map<number, Crate>();
  private bushes: { mesh: THREE.InstancedMesh; mat: THREE.MeshToonMaterial; base: { x: number; z: number; h: number; lx: number; lz: number; ph: number }[]; center: THREE.Vector3; rustle: number }[] = [];
  private bushTmp = new THREE.Object3D();
  private jumpTargets = new Map<number, THREE.Vector3>();
  /** Showdown power boxes (cell index -> box); they sit on crate cells so bullets and paths treat them as crates */
  readonly powerBoxes = new Map<number, { hp: number; max: number; mesh: THREE.Group; bar: THREE.Mesh; pos: THREE.Vector3; wobble: number }>();
  onPowerBoxBroken: ((pos: THREE.Vector3) => void) | null = null;
  /** cells as the map was built, before any round layout */
  private baseCells: Uint8Array;
  private layoutGroup: THREE.Group | null = null;
  private layoutCells: number[] = [];
  private drops: { o: THREE.Object3D; at: number; landed: boolean; rise: boolean }[] = [];
  /** a dropped container hit the floor (dust, thud) */
  onLand: ((pos: THREE.Vector3, big: boolean) => void) | null = null;

  constructor(readonly def: MapDef) {
    const rows = keepPadsAwayFromBase(def.half).map((r) => r + [...r].reverse().map((c) => (c === 'A' ? 'B' : c)).join(''));
    this.h = rows.length;
    this.w = rows[0].length;
    this.cells = new Uint8Array(this.w * this.h);
    rows.forEach((row, z) => {
      [...row].forEach((ch, x) => {
        const i = z * this.w + x;
        const t = CELL[ch] ?? 0;
        this.cells[i] = t;
        if (t === 0) {
          this.open.push(i);
          if (ch === 'A') this.spawns[0].push(this.center(x, z));
          if (ch === 'B') this.spawns[1].push(this.center(x, z));
        }
      });
    });
    this.baseCells = this.cells.slice();
  }

  /** Cell type of the map itself, ignoring the current round's containers. */
  baseCell(x: number, z: number): number {
    if (x < 0 || z < 0 || x >= this.w || z >= this.h) return 1;
    return this.baseCells[z * this.w + x];
  }

  /** Replace the round layout: old containers vanish, new ones drop in from the sky. */
  setLayout(scene: THREE.Scene, pieces: LayoutPiece[], now: number): void {
    for (const i of this.layoutCells) this.cells[i] = this.baseCells[i];
    this.layoutCells = [];
    if (this.layoutGroup) {
      scene.remove(this.layoutGroup);
      this.layoutGroup.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose();
      });
    }
    this.drops = [];
    const group = new THREE.Group();
    this.layoutGroup = group;
    scene.add(group);
    const t0 = now;
    pieces.forEach((p, n) => {
      for (let k = 0; k < p.len; k++) {
        const x = p.x + (p.vertical ? 0 : k), z = p.z + (p.vertical ? k : 0);
        const i = z * this.w + x;
        this.cells[i] = p.kind === 'container' ? 3 : p.kind === 'wall' ? 1 : p.kind === 'tree' ? 5 : 4;
        this.layoutCells.push(i);
      }
      const cx = (p.x + (p.vertical ? 1 : p.len) / 2) * TILE, cz = (p.z + (p.vertical ? p.len : 1) / 2) * TILE;
      // yellow dashed parking box on the floor shows where it will land
      const mark = new THREE.Mesh(floorMarkGeo(p.len * TILE, TILE), MARK_MAT);
      mark.position.set(cx, 0.02, cz);
      mark.rotation.y = p.vertical ? Math.PI / 2 : 0;
      group.add(mark);
      const o = p.kind === 'container' ? containerMesh(p.len * TILE, p.color, p.stack)
        : p.kind === 'wall' ? wallPiece(p.len, styleOf(this.def), this.def)
        : p.kind === 'crates' ? crateStack(this.def.theme.crate, (p.x + p.z) % 2 === 0)
        : p.kind === 'tree' ? treePiece(this.def, p.x * 3 + p.z)
        : barrelPallet((p.x * 7 + p.z * 3) % 2 === 0);
      // walls and trees grow out of the ground, everything else drops from the sky
      const rise = p.kind === 'wall' || p.kind === 'tree';
      o.position.set(cx, rise ? 0 : 30, cz);
      o.visible = false;
      o.rotation.y = p.vertical ? Math.PI / 2 : 0;
      group.add(o);
      this.drops.push({ o, at: t0 + 0.15 + n * 0.09, landed: false, rise });
    });
    this.open = [];
    this.cells.forEach((c, i) => {
      if (c === 0) this.open.push(i);
    });
  }

  /** Falling containers of a new layout (game time: they wait while the match intro runs). */
  updateLayout(now: number): void {
    if (!this.drops.length) return;
    let busy = false;
    for (const d of this.drops) {
      const t = now - d.at;
      if (t < 0) {
        busy = true;
        d.o.visible = false;
        continue;
      }
      d.o.visible = true;
      if (d.rise) {
        // springs up with a little overshoot
        const k = Math.min(1, t / 0.45);
        const y = k < 1 ? 1 - Math.pow(1 - k, 3) + Math.sin(k * Math.PI) * 0.18 : 1;
        d.o.scale.set(1, Math.max(0.01, y), 1);
        if (k < 1) busy = true;
        else if (!d.landed) {
          d.landed = true;
          this.onLand?.(d.o.position, false);
        }
        continue;
      }
      const fall = 0.55;
      if (t < fall) {
        busy = true;
        const k = t / fall;
        d.o.position.y = 30 * (1 - k * k);
        d.o.scale.set(1, 1, 1);
      } else {
        if (!d.landed) {
          d.landed = true;
          this.onLand?.(d.o.position, d.o.userData.big as boolean);
        }
        // squash on impact, then settle
        const b = t - fall;
        const sq = b < 0.35 ? Math.sin((b / 0.35) * Math.PI) * 0.12 * (1 - b / 0.35) : 0;
        d.o.position.y = 0;
        d.o.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
        if (b < 0.35) busy = true;
      }
    }
    if (!busy) {
      for (const d of this.drops) d.o.scale.set(1, 1, 1);
      this.drops = [];
    }
  }

  get centerPoint(): THREE.Vector3 {
    return new THREE.Vector3(this.worldW / 2, 0, this.worldH / 2);
  }

  get worldW(): number {
    return this.w * TILE;
  }

  get worldH(): number {
    return this.h * TILE;
  }

  cell(x: number, z: number): number {
    if (x < 0 || z < 0 || x >= this.w || z >= this.h) return 1;
    return this.cells[z * this.w + x];
  }

  solidAt(wx: number, wz: number): boolean {
    return SOLID(this.cell(Math.floor(wx / TILE), Math.floor(wz / TILE)));
  }

  /** Wind sway, rustling when someone walks through, see-through around the player. */
  updateBushes(t: number, dt: number, actors: { pos: THREE.Vector3; vel: THREE.Vector3; alive: boolean }[], player: { pos: THREE.Vector3; alive: boolean }): void {
    const o = this.bushTmp;
    for (const b of this.bushes) {
      for (const a of actors) {
        if (!a.alive) continue;
        if (Math.hypot(a.pos.x - b.center.x, a.pos.z - b.center.z) < 1.3 && a.vel.lengthSq() > 4) b.rustle = 1;
      }
      b.rustle = Math.max(0, b.rustle - dt * 2.5);
      const near = player.alive && Math.hypot(player.pos.x - b.center.x, player.pos.z - b.center.z) < 2.4;
      b.mat.opacity += ((near ? 0.38 : 1) - b.mat.opacity) * Math.min(1, dt * 10);
      b.mat.depthWrite = b.mat.opacity > 0.95;
      b.base.forEach((p, k) => {
        const sway = Math.sin(t * 1.8 + p.ph + b.center.x * 0.3) * 0.06 + Math.sin(t * 16 + p.ph) * 0.22 * b.rustle;
        o.position.set(p.x, 0, p.z);
        o.rotation.set(p.lz + sway, 0, -p.lx + sway * 0.6);
        o.scale.set(1, p.h, 1);
        o.updateMatrix();
        b.mesh.setMatrixAt(k, o.matrix);
      });
      b.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Crates jiggle for a moment after every hit. */
  updateCrates(t: number, dt: number): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    for (const c of this.crates.values()) {
      if (c.wobble <= 0) continue;
      c.wobble = Math.max(0, c.wobble - dt * 3.5);
      const w = c.wobble * Math.sin(t * 45);
      q.setFromEuler(e.set(w * 0.06, 0, w * 0.08));
      sc.set(1 + w * 0.06, 1 - w * 0.08, 1 + w * 0.06);
      c.body.setMatrixAt(c.n, m.compose(p.set(c.pos.x, c.pos.y, c.pos.z), q, sc));
      c.band.setMatrixAt(c.n, m.compose(p.set(c.pos.x, CRATE_H * 0.5, c.pos.z), q, sc));
      c.line.scale.copy(sc);
      c.line.quaternion.copy(q);
      c.body.instanceMatrix.needsUpdate = true;
      c.band.instanceMatrix.needsUpdate = true;
    }
  }

  bushAt(wx: number, wz: number): boolean {
    return this.cell(Math.floor(wx / TILE), Math.floor(wz / TILE)) === 6;
  }

  /** Jump pad under this point: returns where it throws you. */
  jumpAt(wx: number, wz: number): THREE.Vector3 | null {
    const x = Math.floor(wx / TILE), z = Math.floor(wz / TILE);
    if (this.cell(x, z) !== 7) return null;
    const c = this.center(x, z);
    if (Math.hypot(c.x - wx, c.z - wz) > 0.8) return null;
    return this.jumpTargets.get(z * this.w + x) ?? null;
  }

  /** Metal box with a glowing power cube inside; breaks after enough hits. */
  addPowerBox(scene: THREE.Scene, x: number, z: number, hp = 260): boolean {
    const i = z * this.w + x;
    if (this.cell(x, z) !== 0) return false;
    this.cells[i] = 2;
    this.open = this.open.filter((o) => o !== i);
    const pos = this.center(x, z);
    const g = new THREE.Group();
    const metal = toon({ color: 0x5b6478 });
    const dark = toon({ color: 0x2a303d });
    const add = (m: THREE.Mesh, px: number, py: number, pz: number) => {
      m.position.set(px, py, pz);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const body = add(new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.5, 1.7), metal), 0, 0.75, 0);
    body.add(new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry), new THREE.LineBasicMaterial({ color: 0x0b0d12 })));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.6, 0.26), dark), sx * 0.8, 0.8, sz * 0.8);
    add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.16, 1.8), dark), 0, 1.55, 0);
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7dff4a).multiplyScalar(1.5) });
    for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.04), glow);
      w.position.set(Math.sin(r) * 0.87, 0.8, Math.cos(r) * 0.87);
      w.rotation.y = r;
      g.add(w);
    }
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.16), new THREE.MeshBasicMaterial({ color: 0x7dff4a, depthTest: false, transparent: true }));
    bar.position.set(0, 2.25, 0);
    bar.renderOrder = 12;
    bar.visible = false;
    g.add(bar);
    g.position.copy(pos);
    scene.add(g);
    this.powerBoxes.set(i, { hp, max: hp, mesh: g, bar, pos, wobble: 0 });
    return true;
  }

  /** Health bars face the camera, hit boxes wobble. */
  updatePowerBoxes(dt: number, t: number, cam: THREE.Camera): void {
    for (const b of this.powerBoxes.values()) {
      b.bar.quaternion.copy(cam.quaternion);
      b.wobble = Math.max(0, b.wobble - dt * 3.5);
      const w = b.wobble * Math.sin(t * 45);
      b.mesh.rotation.set(w * 0.06, 0, w * 0.08);
      b.mesh.scale.set(1 + w * 0.05, 1 - w * 0.07, 1 + w * 0.05);
    }
  }

  /** Bullet hit on a crate. Returns true if it broke. */
  damageCrate(wx: number, wz: number, dmg: number): boolean | null {
    const x = Math.floor(wx / TILE), z = Math.floor(wz / TILE);
    const i = z * this.w + x;
    const pb = this.powerBoxes.get(i);
    if (pb) {
      pb.hp -= dmg;
      pb.wobble = 1;
      pb.bar.visible = true;
      pb.bar.scale.x = Math.max(0.01, pb.hp / pb.max);
      if (pb.hp > 0) return false;
      this.cells[i] = 0;
      this.open.push(i);
      pb.mesh.parent?.remove(pb.mesh);
      this.powerBoxes.delete(i);
      this.onPowerBoxBroken?.(pb.pos.clone());
      return true;
    }
    const c = this.crates.get(i);
    if (!c || this.cells[i] !== 2) return null;
    c.hp -= dmg;
    c.wobble = 1;
    if (c.hp > 0) return false;
    this.cells[i] = 0;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    c.body.setMatrixAt(c.n, zero);
    c.band.setMatrixAt(c.n, zero);
    c.body.instanceMatrix.needsUpdate = true;
    c.band.instanceMatrix.needsUpdate = true;
    c.line.visible = false;
    this.crates.delete(i);
    return true;
  }

  center(x: number, z: number): THREE.Vector3 {
    return new THREE.Vector3((x + 0.5) * TILE, 0, (z + 0.5) * TILE);
  }

  /** Push a circle at p (x/z) out of all solid tiles. */
  collideCircle(p: THREE.Vector3, r: number): void {
    const x0 = Math.floor((p.x - r) / TILE);
    const x1 = Math.floor((p.x + r) / TILE);
    const z0 = Math.floor((p.z - r) / TILE);
    const z1 = Math.floor((p.z + r) / TILE);
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (!SOLID(this.cell(x, z))) continue;
        const minX = x * TILE, maxX = minX + TILE, minZ = z * TILE, maxZ = minZ + TILE;
        const cx = Math.min(Math.max(p.x, minX), maxX);
        const cz = Math.min(Math.max(p.z, minZ), maxZ);
        const dx = p.x - cx, dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x += (dx / d) * (r - d);
          p.z += (dz / d) * (r - d);
        } else {
          const l = p.x - minX, rr = maxX - p.x, t = p.z - minZ, b = maxZ - p.z;
          const m = Math.min(l, rr, t, b);
          if (m === l) p.x = minX - r;
          else if (m === rr) p.x = maxX + r;
          else if (m === t) p.z = minZ - r;
          else p.z = maxZ + r;
        }
      }
    }
  }

  /** True if nothing solid lies between a and b. pad widens the check sideways. */
  lineOfSight(ax: number, az: number, bx: number, bz: number, pad = 0): boolean {
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return true;
    const steps = Math.ceil(len / 0.3);
    const nx = (-dz / len) * pad, nz = (dx / len) * pad;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = ax + dx * t, z = az + dz * t;
      if (this.solidAt(x, z)) return false;
      if (pad > 0 && (this.solidAt(x + nx, z + nz) || this.solidAt(x - nx, z - nz))) return false;
    }
    return true;
  }

  /** A* on the tile grid, then smoothed with line-of-sight checks. */
  findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    const sx = Math.floor(from.x / TILE), sz = Math.floor(from.z / TILE);
    const gx = Math.floor(to.x / TILE), gz = Math.floor(to.z / TILE);
    if (SOLID(this.cell(gx, gz))) return [];
    if (sx === gx && sz === gz) return [to.clone()];
    const W = this.w, N = W * this.h;
    const g = new Float32Array(N).fill(Infinity);
    const f = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const start = sz * W + sx, goal = gz * W + gx;
    const h = (x: number, z: number) => {
      const dx = Math.abs(x - gx), dz = Math.abs(z - gz);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    g[start] = 0;
    f[start] = h(sx, sz);
    const open: number[] = [start];
    let found = false;
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      const cur = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      if (cur === goal) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % W, cz = (cur / W) | 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const nx = cx + dx, nz = cz + dz;
          if (SOLID(this.cell(nx, nz))) continue;
          if (dx && dz && (SOLID(this.cell(cx + dx, cz)) || SOLID(this.cell(cx, cz + dz)))) continue;
          const ni = nz * W + nx;
          if (closed[ni]) continue;
          // jump pads would fling bots away, so they walk around them when they can
          const ng = g[cur] + (dx && dz ? 1.414 : 1) + (this.cells[ni] === 7 ? 12 : 0);
          if (ng < g[ni]) {
            g[ni] = ng;
            f[ni] = ng + h(nx, nz);
            came[ni] = cur;
            open.push(ni);
          }
        }
      }
    }
    if (!found) return [];
    const pts: THREE.Vector3[] = [];
    for (let c = goal; c !== start && c !== -1; c = came[c]) pts.push(this.center(c % W, (c / W) | 0));
    pts.reverse();
    pts[pts.length - 1] = to.clone();
    // smooth: skip waypoints we can walk to directly
    const out: THREE.Vector3[] = [];
    let cur = from;
    let i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i && !this.lineOfSight(cur.x, cur.z, pts[j].x, pts[j].z, 0.65)) j--;
      out.push(pts[j]);
      cur = pts[j];
      i = j + 1;
    }
    return out;
  }

  /** The open tile closest to `target` that passes `filter` (falls back to the closest open tile). */
  nearestOpen(target: THREE.Vector3, filter?: (p: THREE.Vector3) => boolean): THREE.Vector3 {
    const tiles = this.open.map((i) => this.center(i % this.w, (i / this.w) | 0)).sort((a, b) => a.distanceTo(target) - b.distanceTo(target));
    return tiles.find((p) => !filter || filter(p)) ?? tiles[0];
  }

  randomOpen(filter?: (p: THREE.Vector3) => boolean): THREE.Vector3 {
    for (let tries = 0; tries < 40; tries++) {
      const i = this.open[(Math.random() * this.open.length) | 0];
      const p = this.center(i % this.w, (i / this.w) | 0);
      if (!filter || filter(p)) return p;
    }
    const i = this.open[(Math.random() * this.open.length) | 0];
    return this.center(i % this.w, (i / this.w) | 0);
  }

  build(scene: THREE.Scene): void {
    const th = this.def.theme;
    this.buildIsland(scene);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(this.worldW, this.worldH),
      toon({ map: makeFloorTexture(this.w, this.h, th.floorA, th.floorB) }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(this.worldW / 2, 0, this.worldH / 2);
    floor.receiveShadow = true;
    scene.add(floor);

    const byType: number[][] = [[], [], [], [], [], [], [], []];
    this.cells.forEach((c, i) => byType[c].push(i));
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    const pos = (i: number, y: number) =>
      m.makeTranslation((i % this.w + 0.5) * TILE, y, (((i / this.w) | 0) + 0.5) * TILE);
    const outline = new THREE.LineBasicMaterial({ color: 0x1a1c24, transparent: true, opacity: 0.45 });
    const inst = (geo: THREE.BufferGeometry, list: number[], y: number, color: (i: number) => THREE.Color, edges = false): THREE.InstancedMesh | null => {
      if (!list.length) return null;
      if (edges) {
        // one merged line mesh outlines every block of this type
        const e = new THREE.EdgesGeometry(geo).getAttribute('position').array as Float32Array;
        const out = new Float32Array(e.length * list.length);
        list.forEach((i, n) => {
          const ox = (i % this.w + 0.5) * TILE, oz = (((i / this.w) | 0) + 0.5) * TILE;
          for (let k = 0; k < e.length; k += 3) {
            out[n * e.length + k] = e[k] + ox;
            out[n * e.length + k + 1] = e[k + 1] + y;
            out[n * e.length + k + 2] = e[k + 2] + oz;
          }
        });
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.BufferAttribute(out, 3));
        scene.add(new THREE.LineSegments(lg, outline));
      }
      const im = new THREE.InstancedMesh(geo, toon({ color: 0xffffff }), list.length);
      list.forEach((i, n) => {
        im.setMatrixAt(n, pos(i, y));
        im.setColorAt(n, color(i));
      });
      im.castShadow = im.receiveShadow = true;
      scene.add(im);
      return im;
    };
    const [wh, ws, wl] = th.wall;
    const style = styleOf(this.def);
    const trim = wallTrim(style, new THREE.Color().setHSL(wh, ws, wl));
    const walls = inst(new THREE.BoxGeometry(TILE, WALL_H, TILE), byType[1], WALL_H / 2,
      () => col.setHSL(wh, ws, wl + (Math.random() - 0.5) * 0.06), true);
    // bricks, blocks, panels or padding drawn onto every wall face
    if (walls) walls.material = toon({ color: 0xffffff, map: wallTexture(style) });
    // caps (snow, roof tiles, moss ...) and a darker foot give the blocks a cartoon outline
    inst(new THREE.BoxGeometry(TILE * 1.04, trim.capH, TILE * 1.04), byType[1], WALL_H + trim.capH / 2,
      () => col.copy(trim.cap).offsetHSL(0, 0, (Math.random() - 0.5) * 0.04));
    inst(new THREE.BoxGeometry(TILE * 1.03, 0.22, TILE * 1.03), byType[1], 0.11, () => col.copy(trim.foot));
    if (trim.stripe !== undefined && byType[1].length) {
      const stripe = new THREE.InstancedMesh(new THREE.BoxGeometry(TILE * 1.01, 0.1, TILE * 1.01),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(trim.stripe).multiplyScalar(1.6), toneMapped: false }), byType[1].length);
      byType[1].forEach((i, n) => stripe.setMatrixAt(n, pos(i, WALL_H * 0.62)));
      scene.add(stripe);
    }
    // crates can be shot to pieces: keep handles to hide each one
    const crateGeo = new THREE.BoxGeometry(TILE * 0.9, CRATE_H, TILE * 0.9);
    const body = inst(crateGeo, byType[2], CRATE_H / 2,
      () => col.set(th.crate).offsetHSL(0, 0, (Math.random() - 0.5) * 0.08));
    // planks and a cross brace instead of a plain box
    if (body) body.material = toon({ color: 0xffffff, map: crateTexture() });
    const band = inst(new THREE.BoxGeometry(TILE * 0.66, CRATE_H * 0.12, TILE * 0.92), byType[2], CRATE_H * 0.5,
      () => col.set(th.crate).offsetHSL(0, 0, -0.12));
    const crateEdges = new THREE.EdgesGeometry(crateGeo);
    byType[2].forEach((i, n) => {
      const line = new THREE.LineSegments(crateEdges, outline);
      line.position.copy(this.center(i % this.w, (i / this.w) | 0)).setY(CRATE_H / 2);
      scene.add(line);
      if (body && band) this.crates.set(i, { hp: CRATE_HP, n, body, band, line, pos: line.position.clone(), wobble: 0 });
    });
    const contColor = (i: number) => {
      const x = i % this.w, z = (i / this.w) | 0;
      const k = (Math.floor(x / 3) * 7 + Math.floor(z / 2) * 3) % th.containers.length;
      return col.set(th.containers[k]);
    };
    // containers: neighbouring tiles become one long detailed container (like in Clash)
    for (const run of containerRuns(this, byType[3])) {
      const c = containerMesh(run.len * TILE, contColor(run.x + run.z * this.w).getHex());
      c.position.set((run.x + (run.vertical ? 1 : run.len) / 2) * TILE, 0, (run.z + (run.vertical ? run.len : 1) / 2) * TILE);
      c.rotation.y = run.vertical ? Math.PI / 2 : 0;
      scene.add(c);
    }
    inst(new THREE.CylinderGeometry(0.62, 0.62, 1.3, 10), byType[4], 0.65,
      () => col.set(Math.random() < 0.5 ? 0xd64541 : 0x2e86de));
    inst(new THREE.CylinderGeometry(0.64, 0.64, 0.12, 10), byType[4], 1.0, () => col.set(0x2d3436));
    // trees / palms: Kenney nature models, blocky fallback
    const treeKeys = th.tree === 'palm' ? ['tree:palm', 'tree:palmShort']
      : th.tree === 'pine' ? ['tree:pine', 'tree:pineRound', 'tree:pineTall']
      : th.tree === 'jungle' ? ['tree:palmBend', 'tree:fat', 'tree:tallDark']
      : ['tree:default', 'tree:oak', 'tree:detailed'];
    const fallback: number[] = [];
    for (const i of byType[5]) {
      const t = modelSized(treeKeys[i % treeKeys.length], th.tree === 'palm' || th.tree === 'jungle' ? 4.4 : 3.9);
      if (!t) { fallback.push(i); continue; }
      t.position.set((i % this.w + 0.5) * TILE, 0, (((i / this.w) | 0) + 0.5) * TILE);
      t.rotation.y = (i * 1.7) % (Math.PI * 2);
      scene.add(t);
    }
    inst(new THREE.BoxGeometry(0.45, 2.6, 0.45), fallback, 1.3, () => col.set(0x8b5a2b));
    inst(new THREE.BoxGeometry(1.9, 1.6, 1.9), fallback, 3.0, () => col.set(0x3f9b3f));
    this.decorate(scene);

    // bushes: dense clumps of chunky grass blades, one mesh per tile so each can sway and fade
    const [light, dark] = th.bush ?? [0x5fd35a, 0x2f9a3a];
    const blade = new THREE.ConeGeometry(0.26, 1, 5, 1).translate(0, 0.5, 0);
    const tmp = new THREE.Object3D();
    const c1 = new THREE.Color(light), c2 = new THREE.Color(dark), mix = new THREE.Color();
    for (const i of byType[6]) {
      const n = 46;
      const mat = toon({ color: 0xffffff, transparent: true, opacity: 1 });
      const im = new THREE.InstancedMesh(blade, mat, n);
      const base: { x: number; z: number; h: number; lx: number; lz: number; ph: number }[] = [];
      const c = this.center(i % this.w, (i / this.w) | 0);
      for (let k = 0; k < n; k++) {
        // denser and taller in the middle, so the clump reads as one rounded bush
        const r = Math.sqrt(Math.random()) * 1.05, a = Math.random() * Math.PI * 2;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        const h = 1.75 - r * 0.6 + Math.random() * 0.25;
        base.push({ x, z, h, lx: x * 0.25, lz: z * 0.25, ph: Math.random() * 6 });
        im.setColorAt(k, mix.copy(c2).lerp(c1, Math.min(1, h / 1.9 + Math.random() * 0.2)));
      }
      im.position.copy(c);
      im.castShadow = true;
      im.receiveShadow = true;
      scene.add(im);
      // a darker round base hides where the blades meet the floor
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 0.12, 10), toon({ color: dark }));
      pad.position.set(c.x, 0.06, c.z);
      scene.add(pad);
      this.bushes.push({ mesh: im, mat, base, center: c, rustle: 0 });
      for (let k = 0; k < n; k++) {
        const b = base[k];
        tmp.position.set(b.x, 0, b.z);
        tmp.rotation.set(b.lz, 0, -b.lx);
        tmp.scale.set(1, b.h, 1);
        tmp.updateMatrix();
        im.setMatrixAt(k, tmp.matrix);
      }
    }

    // jump pads with an arrow towards their landing spot
    const padMat = toon({ color: 0xffd23f, emissive: 0xff8a1f, emissiveIntensity: 0.35 });
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const i of byType[7]) {
      const c = this.center(i % this.w, (i / this.w) | 0);
      // aim for the map centre, preferably over a wall into another lane
      const toMid = new THREE.Vector2(this.worldW / 2 - c.x, this.worldH / 2 - c.z).normalize();
      const dirs = [toMid, new THREE.Vector2(Math.sign(toMid.x) || 1, 0), new THREE.Vector2(0, Math.sign(toMid.y) || 1)];
      const clear = (x: number, z: number) => !this.solidAt(x, z) && !this.solidAt(x + 0.7, z) && !this.solidAt(x - 0.7, z) &&
        !this.solidAt(x, z + 0.7) && !this.solidAt(x, z - 0.7);
      let target: THREE.Vector3 | null = null, dir = Math.sign(toMid.x) || 1;
      search: for (const v of dirs) {
        for (let d = 14; d >= 7; d--) {
          const x = c.x + v.x * d, z = c.z + v.y * d;
          if (clear(x, z)) {
            target = new THREE.Vector3(x, 0, z);
            dir = Math.atan2(v.x, v.y);
            break search;
          }
        }
      }
      if (target) this.jumpTargets.set(i, target);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1, 0.25, 20), padMat);
      pad.position.set(c.x, 0.12, c.z);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.7, 3), arrowMat);
      arrow.rotation.set(Math.PI / 2, 0, 0);
      const arrowHolder = new THREE.Group();
      arrowHolder.add(arrow);
      arrowHolder.rotation.y = target ? dir : 0;
      arrowHolder.position.set(c.x, 0.32, c.z);
      scene.add(pad, arrowHolder);
      // landing marker so you know where the pad throws you
      if (target) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.95, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd23f).multiplyScalar(1.6), transparent: true, opacity: 0.8 }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(target.x, 0.05, target.z);
        scene.add(ring);
        // dotted arc between pad and landing spot
        for (let k = 1; k < 8; k++) {
          const t = k / 8;
          const dot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 4), arrowMat);
          dot.position.set(c.x + (target.x - c.x) * t, 0.3 + Math.sin(t * Math.PI) * 3.2, c.z + (target.z - c.z) * t);
          scene.add(dot);
        }
      }
    }

    const padGeo = new THREE.BoxGeometry(TILE * 0.9, 0.06, TILE * 0.9);
    [0x3b82f6, 0xef4444].forEach((color, team) => {
      const mat = toon({ color, transparent: true, opacity: 0.55 });
      for (const sp of this.spawns[team]) {
        const pad = new THREE.Mesh(padGeo, mat);
        pad.position.set(sp.x, 0.03, sp.z);
        scene.add(pad);
      }
    });
  }

  /** The arena sits on a floating island: thick slab with cliffs, then water, ice, canyon or space. */
  private buildIsland(scene: THREE.Scene): void {
    const th = this.def.theme;
    const out = th.outside ?? 'water';
    const W = this.worldW + RIM * 2, H = this.worldH + RIM * 2;
    const cliff = toon({ color: th.cliff ?? 0x8b6a45 });
    const top = toon({ color: th.ground });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W, 7, H), [cliff, cliff, top, cliff, cliff, cliff]);
    slab.position.set(this.worldW / 2, -3.52, this.worldH / 2);
    slab.receiveShadow = true;
    scene.add(slab);
    // a darker stripe halfway down the cliff reads as layered rock
    const band = new THREE.Mesh(new THREE.BoxGeometry(W + 0.1, 0.6, H + 0.1), toon({ color: new THREE.Color(th.cliff ?? 0x8b6a45).multiplyScalar(0.75) }));
    band.position.set(this.worldW / 2, -2.2, this.worldH / 2);
    scene.add(band);
    const cx = this.worldW / 2, cz = this.worldH / 2;
    if (out === 'space') {
      const stars = new Float32Array(1500 * 3);
      for (let i = 0; i < 1500; i++) {
        const r = 160 + Math.random() * 40, th1 = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI;
        stars[i * 3] = cx + r * Math.sin(ph) * Math.cos(th1);
        stars[i * 3 + 1] = -60 + r * Math.cos(ph) * 0.6;
        stars[i * 3 + 2] = cz + r * Math.sin(ph) * Math.sin(th1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(stars, 3));
      scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.3, sizeAttenuation: false, fog: false })));
      const planet = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 24), toon({ color: 0x2f6fe4, emissive: 0x0b2a6a }));
      planet.position.set(cx + 40, -110, cz - 60);
      scene.add(planet);
    } else {
      const color = out === 'canyon' ? 0x6b4a30 : out === 'stadium' ? 0x3a8f3f : th.water ?? 0x3fa7e6;
      const sea = new THREE.Mesh(
        new THREE.PlaneGeometry(500, 500),
        toon({ color, transparent: out === 'water' || out === 'ice', opacity: 0.92 }),
      );
      sea.rotation.x = -Math.PI / 2;
      sea.position.set(cx, out === 'stadium' ? -0.05 : -2.6, cz);
      scene.add(sea);
      if (out === 'water' || out === 'ice') {
        // white foam ring where the water meets the island
        const foam = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, 0.2, H + 1.2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
        foam.position.set(cx, -2.55, cz);
        scene.add(foam);
        this.foam = foam;
      }
    }
    this.buildSurroundings(scene, out);
  }

  /** moving bits outside the arena (boats, icebergs, asteroids, snow, waves) */
  private scenery: { o: THREE.Object3D; kind: 'bob' | 'boat' | 'spin' | 'snow'; a: number; r?: number; c?: THREE.Vector3; y0: number }[] = [];
  private ripples: THREE.Texture | null = null;
  private foam: THREE.Mesh | null = null;

  /** Coastline, islets, boats, icebergs, mesas, asteroids: the world around the island. */
  private buildSurroundings(scene: THREE.Scene, out: string): void {
    const th = this.def.theme;
    const W = this.worldW, H = this.worldH, cx = W / 2, cz = H / 2;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    // points around the island at a given distance band, on all four sides
    const around = (dMin: number, dMax: number, n: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < n; i++) {
        const side = i % 4, d = RIM + rnd(dMin, dMax), t = rnd(-0.15, 1.15);
        const x = side === 0 ? -d : side === 1 ? W + d : t * W;
        const z = side === 2 ? -d : side === 3 ? H + d : t * H;
        pts.push(new THREE.Vector3(x, 0, z));
      }
      return pts;
    };

    // jagged rocky coast: stepped chunks hugging the slab, always below the arena floor
    if (out !== 'stadium') {
      const base = new THREE.Color(th.cliff ?? 0x8b6a45);
      const mats = [0.85, 0.7, 1.0, 0.6].map((k) => toon({ color: base.clone().multiplyScalar(k) }));
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const edge = (n: number, at: (t: number) => [number, number]) => {
        for (let i = 0; i < n; i++) {
          const [x, z] = at(Math.random());
          const m = new THREE.Mesh(geo, mats[i % mats.length]);
          const sx = rnd(1.6, 4.2), sy = rnd(1.5, 4.5), sz = rnd(1.6, 4.2);
          m.scale.set(sx, sy, sz);
          m.position.set(x, rnd(-3.6, -1.1) - sy / 2 + 0.6, z);
          m.rotation.y = rnd(-0.4, 0.4);
          m.receiveShadow = true;
          scene.add(m);
        }
      };
      const R = RIM + 0.4;
      edge(26, (t) => [-RIM + t * (W + 2 * RIM), -R]);
      edge(26, (t) => [-RIM + t * (W + 2 * RIM), H + R]);
      edge(22, (t) => [-R, -RIM + t * (H + 2 * RIM)]);
      edge(22, (t) => [W + R, -RIM + t * (H + 2 * RIM)]);
    }

    if (out === 'water' || out === 'ice') {
      // lighter lagoon around the island
      const lagoon = new THREE.Mesh(
        new THREE.PlaneGeometry(W + RIM * 2 + 16, H + RIM * 2 + 16),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(th.water ?? 0x3fa7e6).lerp(new THREE.Color(0xffffff), 0.35), transparent: true, opacity: 0.45, depthWrite: false }),
      );
      lagoon.rotation.x = -Math.PI / 2;
      lagoon.position.set(cx, -2.57, cz);
      scene.add(lagoon);
      // drifting wave lines on the water
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      g.strokeStyle = 'rgba(255,255,255,0.55)';
      g.lineWidth = 3;
      g.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        const x = Math.random() * 128, y = Math.random() * 128, w = 10 + Math.random() * 18;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + w / 2, y - 5, x + w, y);
        g.stroke();
      }
      this.ripples = new THREE.CanvasTexture(c);
      this.ripples.wrapS = this.ripples.wrapT = THREE.RepeatWrapping;
      this.ripples.repeat.set(36, 36);
      const waves = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshBasicMaterial({ map: this.ripples, transparent: true, opacity: out === 'ice' ? 0.25 : 0.4, depthWrite: false }));
      waves.rotation.x = -Math.PI / 2;
      waves.position.set(cx, -2.5, cz);
      scene.add(waves);
    }

    if (out === 'water') {
      // little islands with a palm or a tree
      const sand = toon({ color: 0xf2d79a });
      const treeKey = th.tree === 'palm' || th.tree === 'jungle' ? 'tree:palm' : 'tree:oak';
      for (const p of around(8, 22, 7)) {
        const r = rnd(2, 4.5);
        const isl = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 1.2, 1.2, 9), sand);
        isl.position.set(p.x, -2.6, p.z);
        isl.rotation.y = rnd(0, 3);
        scene.add(isl);
        const t = modelSized(treeKey, rnd(3, 5));
        if (t) {
          t.position.set(p.x + rnd(-1, 1), -2, p.z + rnd(-1, 1));
          scene.add(t);
        }
      }
      // rocks poking out of the sea
      const rock = toon({ color: 0x8a95a5 });
      for (const p of around(3, 18, 10)) {
        const m = new THREE.Mesh(new THREE.DodecahedronGeometry(rnd(0.6, 1.6), 0), rock);
        m.position.set(p.x, -2.5, p.z);
        m.rotation.set(rnd(0, 3), rnd(0, 3), 0);
        scene.add(m);
      }
      // boats circling slowly
      for (let i = 0; i < 3; i++) {
        const boat = new THREE.Group();
        const hullColor = [0xffffff, 0xff5a4e, 0xffd23f][i];
        const hull = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 3.2), toon({ color: hullColor }));
        const bow = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.2, 4), toon({ color: hullColor }));
        bow.rotation.set(Math.PI / 2, Math.PI / 4, 0);
        bow.scale.set(1, 1, 0.55);
        bow.position.set(0, 0, 2.1);
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 1.2), toon({ color: 0x2f6fe4 }));
        cabin.position.set(0, 0.6, -0.4);
        const flag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.5), toon({ color: 0xff8a1f }));
        flag.position.set(0, 1.4, -0.9);
        const mast = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.08), toon({ color: 0x5a3a22 }));
        mast.position.set(0, 1.1, -0.6);
        boat.add(hull, bow, cabin, mast, flag);
        scene.add(boat);
        const rr = Math.max(W, H) / 2 + RIM + rnd(9, 16);
        this.scenery.push({ o: boat, kind: 'boat', a: rnd(0, Math.PI * 2), r: rr, c: new THREE.Vector3(cx, 0, cz), y0: -2.45 });
      }
    } else if (out === 'ice') {
      const ice = toon({ color: 0xf2f8ff }), iceBlue = toon({ color: 0xbfe2f7 });
      for (const p of around(4, 22, 14)) {
        const berg = new THREE.Group();
        const h = rnd(1.5, 5);
        const a = new THREE.Mesh(new THREE.CylinderGeometry(rnd(0.4, 1.2), rnd(1.8, 3), h, 5), ice);
        a.position.y = h / 2;
        const b = new THREE.Mesh(new THREE.CylinderGeometry(rnd(1.8, 3.2), rnd(2, 3.4), 0.6, 6), iceBlue);
        berg.add(a, b);
        berg.position.set(p.x, -2.6, p.z);
        berg.rotation.y = rnd(0, 3);
        scene.add(berg);
        this.scenery.push({ o: berg, kind: 'bob', a: rnd(0, 6), y0: -2.7 });
      }
      for (const p of around(1, 14, 16)) {
        const floe = new THREE.Mesh(new THREE.CylinderGeometry(rnd(0.8, 2), rnd(0.8, 2), 0.2, 6), ice);
        floe.position.set(p.x, -2.5, p.z);
        floe.rotation.y = rnd(0, 3);
        scene.add(floe);
        this.scenery.push({ o: floe, kind: 'bob', a: rnd(0, 6), y0: -2.52 });
      }
    } else if (out === 'space') {
      // asteroids tumbling around the station
      const rockMats = [0x6d6f86, 0x8a7a6a, 0x5d6a86].map((c) => toon({ color: c }));
      for (const p of around(3, 26, 18)) {
        const m = new THREE.Mesh(new THREE.DodecahedronGeometry(rnd(0.6, 2.4), 0), rockMats[(Math.random() * 3) | 0]);
        m.position.set(p.x, rnd(-10, -1), p.z);
        scene.add(m);
        this.scenery.push({ o: m, kind: 'spin', a: rnd(0, 6), y0: m.position.y });
      }
      // ringed planet and a pink nebula glow
      const planet = new THREE.Mesh(new THREE.SphereGeometry(14, 32, 20), toon({ color: 0xff9a5a, emissive: 0x5a1f10 }));
      planet.position.set(cx - 60, -30, cz - 70);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(22, 1.6, 4, 64), toon({ color: 0xffd9a8 }));
      ring.position.copy(planet.position);
      ring.rotation.set(Math.PI / 2.4, 0.3, 0);
      scene.add(planet, ring);
      const glow = document.createElement('canvas');
      glow.width = glow.height = 128;
      const gg = glow.getContext('2d')!;
      const grd = gg.createRadialGradient(64, 64, 0, 64, 64, 64);
      grd.addColorStop(0, 'rgba(255,255,255,0.8)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      gg.fillStyle = grd;
      gg.fillRect(0, 0, 128, 128);
      const glowTex = new THREE.CanvasTexture(glow);
      for (const [x, z, col, sz] of [[cx + 70, cz - 90, 0xc04dff, 120], [cx - 90, cz + 40, 0x3dd6ff, 100], [cx + 30, cz + 120, 0xff4d9a, 110]] as const) {
        const neb = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), new THREE.MeshBasicMaterial({ map: glowTex, color: col, transparent: true, opacity: 0.35, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
        neb.position.set(x, -60, z);
        neb.rotation.x = -Math.PI / 2;
        scene.add(neb);
      }
    } else if (out === 'canyon') {
      // mesas: layered rock towers, short on the camera side
      const layers = [0x9a6a42, 0xb5814f, 0x7a5032].map((c) => toon({ color: c }));
      for (const p of around(4, 24, 16)) {
        const south = p.z > H + RIM;
        const mesa = new THREE.Group();
        const h = south ? rnd(1, 2.4) : rnd(3, 9);
        const r = rnd(2, 5);
        let y = 0;
        for (let k = 0; y < h; k++) {
          const lh = Math.min(h - y, rnd(0.8, 1.8));
          const m = new THREE.Mesh(new THREE.CylinderGeometry(r * (1 - k * 0.06), r * (1.05 - k * 0.06), lh, 7), layers[k % 3]);
          m.position.y = y + lh / 2;
          mesa.add(m);
          y += lh;
        }
        mesa.position.set(p.x, -2.6, p.z);
        mesa.rotation.y = rnd(0, 3);
        scene.add(mesa);
      }
      const cactus = toon({ color: 0x5f8a2a });
      for (const p of around(1, 14, 12)) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(0.5, rnd(1.2, 2.4), 0.5), cactus);
        c.position.set(p.x, -2.6 + 0.8, p.z);
        scene.add(c);
      }
    } else if (out === 'stadium') {
      // floodlight towers at the corners
      const pole = toon({ color: 0x8d97ab });
      const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff6d8).multiplyScalar(2.2) });
      for (const [x, z] of [[-RIM - 4, -RIM - 4], [W + RIM + 4, -RIM - 4]]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 16, 0.6), pole);
        p.position.set(x, 8, z);
        const head = new THREE.Mesh(new THREE.BoxGeometry(4, 2.4, 0.5), pole);
        head.position.set(x, 16, z + 0.3);
        head.lookAt(cx, 0, cz);
        scene.add(p, head);
        for (let i = 0; i < 6; i++) {
          const l = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.1), lampMat);
          l.position.set(((i % 3) - 1) * 1.2, ((i / 3) | 0) * 1 - 0.5, 0.3);
          head.add(l);
        }
      }
    }

    // gentle snowfall on the frost map
    if (out === 'ice') {
      const n = 500, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = rnd(-RIM, W + RIM);
        pos[i * 3 + 1] = rnd(0, 16);
        pos[i * 3 + 2] = rnd(-RIM, H + RIM);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const snow = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.18, transparent: true, opacity: 0.85 }));
      scene.add(snow);
      this.scenery.push({ o: snow, kind: 'snow', a: 0, y0: 0 });
    }
  }

  /** Waves drift, boats circle, icebergs bob, asteroids tumble, snow falls. */
  updateScenery(t: number, dt: number): void {
    if (this.ripples) this.ripples.offset.set(t * 0.012, t * 0.006);
    if (this.foam) (this.foam.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(t * 1.6) * 0.15;
    for (const s of this.scenery) {
      if (s.kind === 'bob') {
        s.o.position.y = s.y0 + Math.sin(t * 0.9 + s.a) * 0.12;
        s.o.rotation.z = Math.sin(t * 0.7 + s.a) * 0.03;
      } else if (s.kind === 'boat') {
        s.a += dt * 0.035;
        const x = s.c!.x + Math.cos(s.a) * s.r!, z = s.c!.z + Math.sin(s.a) * s.r!;
        s.o.position.set(x, s.y0 + Math.sin(t * 2 + s.a * 10) * 0.08, z);
        s.o.rotation.y = -s.a;
        s.o.rotation.z = Math.sin(t * 1.7 + s.a) * 0.06;
      } else if (s.kind === 'spin') {
        s.o.rotation.x += dt * 0.2;
        s.o.rotation.y += dt * 0.13;
        s.o.position.y = s.y0 + Math.sin(t * 0.5 + s.a) * 0.4;
      } else if (s.kind === 'snow') {
        const pos = ((s.o as THREE.Points).geometry.getAttribute('position')) as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) - dt * 1.4;
          if (y < 0) y += 16;
          pos.setY(i, y);
          pos.setX(i, pos.getX(i) + Math.sin(t + i) * dt * 0.3);
        }
        pos.needsUpdate = true;
      }
    }
  }

  private decorate(scene: THREE.Scene): void {
    const id = this.def.decor ?? this.def.id;
    const rim: [number, number] = [1.2, RIM - 0.6];
    if (id === 'sandsturm') {
      scatter(this, scene, ['tree:palm', 'tree:palmShort', 'cactus', 'rock:a'], 40, 2.5, 5.5, rim);
      scatter(this, scene, ['rock:b', 'rock:small'], 22, 0.8, 2.2, rim);
    } else if (id === 'range') {
      scatter(this, scene, ['bush:large', 'bush:detailed', 'tree:oak'], 18, 1.2, 3.5, rim);
    } else if (id === 'hafen') {
      scatter(this, scene, ['crate:blaster', 'crate:color'], 26, 1.2, 2.4, rim);
      scatter(this, scene, ['column:round'], 10, 1.4, 1.8, rim);
    } else if (id === 'frost') {
      scatter(this, scene, ['tree:pine', 'tree:pineRound', 'tree:pineTall'], 44, 3, 6, rim);
      scatter(this, scene, ['rock:c', 'rock:small'], 18, 0.8, 2, rim);
    } else if (id === 'tempel') {
      scatter(this, scene, ['tree:palmBend', 'tree:fat', 'tree:tallDark', 'bush:large'], 46, 2.5, 6, rim);
      scatter(this, scene, ['rock:tallA', 'rock:tallC', 'column'], 16, 2, 4.5, rim, true);
    } else if (id === 'orbit') {
      scatter(this, scene, ['pipe', 'column', 'column:round'], 30, 1.2, 3, rim);
    } else if (id === 'schrott') {
      scatter(this, scene, ['crate:blaster', 'crate:color', 'rock:c'], 30, 1, 2.6, rim);
      scatter(this, scene, ['pipe'], 12, 1, 2, rim);
    } else if (id === 'arena') {
      this.buildStands(scene);
    } else if (id === 'yard' || id === 'clash') {
      scatter(this, scene, ['crate:blaster', 'crate:color'], 24, 1.2, 2.4, rim);
      scatter(this, scene, ['tree:palm', 'tree:palmShort'], 10, 2.5, 4.5, rim);
    } else {
      scatter(this, scene, ['tree:oak', 'tree:default', 'tree:detailed', 'bush:large'], 40, 2.5, 5, rim);
      scatter(this, scene, ['building:a', 'building:c', 'building:f'], 8, 6, 9, rim, true);
    }
  }

  /** Stadium stands with a crowd of coloured blocks on three sides. */
  private buildStands(scene: THREE.Scene): void {
    const seat = toon({ color: 0xd0d6e0 });
    const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.9, 0.7), toon({ color: 0xffffff }), 900);
    const m = new THREE.Matrix4(), col = new THREE.Color();
    const palette = [0x3b82f6, 0xef4444, 0xffd23f, 0xffffff, 0x3fcf6e, 0xff8a1f];
    let n = 0;
    const row = (x0: number, z0: number, dx: number, dz: number, len: number, outX: number, outZ: number) => {
      for (let step = 0; step < 4; step++) {
        const h = 0.6 + step * 0.9;
        const ox = outX * (1.4 + step * 1.3), oz = outZ * (1.4 + step * 1.3);
        const tier = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(dx) * len + Math.abs(outX) * 1.3 || 1.3, h, Math.abs(dz) * len + Math.abs(outZ) * 1.3 || 1.3), seat);
        tier.position.set(x0 + (dx * len) / 2 + ox, h / 2, z0 + (dz * len) / 2 + oz);
        scene.add(tier);
        for (let k = 1; k < len && n < 900; k += 1.4) {
          if (Math.random() < 0.2) continue;
          m.makeTranslation(x0 + dx * k + ox, h + 0.45, z0 + dz * k + oz);
          crowd.setMatrixAt(n, m);
          crowd.setColorAt(n, col.set(palette[(Math.random() * palette.length) | 0]));
          n++;
        }
      }
    };
    row(0, -0.6, 1, 0, this.worldW, 0, -1);
    row(-0.6, 0, 0, 1, this.worldH, -1, 0);
    row(this.worldW + 0.6, 0, 0, 1, this.worldH, 1, 0);
    crowd.count = n;
    scene.add(crowd);
  }
}

const rockMats = new Map<number, THREE.MeshToonMaterial>();
function rockMat(cliff: number): THREE.MeshToonMaterial {
  let m = rockMats.get(cliff);
  if (!m) {
    m = toon({ color: new THREE.Color(cliff).lerp(new THREE.Color(0x8a8f9c), 0.4) });
    rockMats.set(cliff, m);
  }
  return m;
}

/** Decoration outside the arena walls: gives depth without blocking play. */
function scatter(m: GameMap, scene: THREE.Scene, keys: string[], count: number, minH: number, maxH: number, band: [number, number], noSouth = false) {
  for (let n = 0; n < count; n++) {
    let side = n % 4;
    // tall things never go on the camera side, where they would hide players
    if (noSouth && side === 3) side = 2;
    const t = Math.random();
    const d = band[0] + Math.random() * (band[1] - band[0]);
    const x = side === 0 ? -d : side === 1 ? m.worldW + d : t * m.worldW;
    const z = side === 2 ? -d : side === 3 ? m.worldH + d : t * m.worldH;
    // the camera looks from the south: keep that rim low so nothing hides the players
    const h = minH + Math.random() * (maxH - minH);
    const key = keys[n % keys.length];
    // rocks are wide: on the camera side keep them pebble-sized
    const o = modelSized(key, side === 3 ? Math.min(h, key.startsWith('rock') ? 0.55 : 1.3) : h);
    if (!o) return;
    // the rock models' texture has a turquoise patch that reads as a hole: paint them in the map's rock colour
    if (key.startsWith('rock')) {
      const mat = rockMat(m.def.theme.cliff ?? 0x8b8f9a);
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (mesh.isMesh && (mesh.material as THREE.Material).type === 'MeshToonMaterial') mesh.material = mat;
      });
    }
    o.position.set(x, 0, z);
    o.rotation.y = Math.random() * Math.PI * 2;
    scene.add(o);
  }
}

function makeFloorTexture(w: number, h: number, a: string, b: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = b;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = a;
  g.fillRect(2, 2, 60, 60);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(2, 2, 60, 3);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(w, h);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Jump pads right next to a base (where the flag stands) throw people away from it
 * and bots get stuck there, so push any pad within 9 tiles of a spawn further out
 * along its row, onto the first free tile.
 */
function keepPadsAwayFromBase(half: string[]): string[] {
  const rows = half.map((r) => [...r]);
  const spawns: [number, number][] = [];
  rows.forEach((r, z) => r.forEach((c, x) => c === 'A' && spawns.push([x, z])));
  const near = (x: number, z: number) => spawns.some(([sx, sz]) => Math.max(Math.abs(sx - x), Math.abs(sz - z)) < 9);
  const free = (x: number, z: number) => rows[z]?.[x] === '.' &&
    [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => rows[z + dz]?.[x + dx] !== '#');
  rows.forEach((r, z) => r.forEach((c, x) => {
    if (c !== 'j' || !near(x, z)) return;
    for (let nx = x + 1; nx < r.length - 1; nx++) {
      if (!near(nx, z) && free(nx, z)) {
        r[x] = '.';
        r[nx] = 'j';
        return;
      }
    }
    r[x] = '.';
  }));
  return rows.map((r) => r.join(''));
}

// ------------------------------------------------------------------ Container Clash pieces

const MARK_MAT = new THREE.MeshBasicMaterial({ color: 0xffc928, transparent: true, opacity: 0.9, depthWrite: false });
const LAYOUT_MAT = toon({ color: 0xffffff, vertexColors: true });
const EDGE_MAT = new THREE.LineBasicMaterial({ color: 0x1a1c24, transparent: true, opacity: 0.5 });
let labelMat: THREE.MeshBasicMaterial | null = null;
// cached and shared by every match and the menu: Game.dispose must leave these alone
for (const m of [MARK_MAT, LAYOUT_MAT, EDGE_MAT]) m.userData.shared = true;

/** A box with one flat colour baked into its vertices, so a whole container is a single mesh. */
function part(sx: number, sy: number, sz: number, x: number, y: number, z: number, color: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
  g.translate(x, y, z);
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.deleteAttribute('uv');
  return g;
}

/** Big white CARGO lettering for the container sides (one shared texture). */
function cargoLabel(): THREE.MeshBasicMaterial {
  if (labelMat) return labelMat;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(255,255,255,0.92)';
  // three little waves as a logo, then the word
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(255,255,255,0.92)';
  for (let k = 0; k < 3; k++) {
    g.beginPath();
    g.moveTo(10, 20 + k * 13);
    g.quadraticCurveTo(26, 10 + k * 13, 42, 20 + k * 13);
    g.quadraticCurveTo(52, 26 + k * 13, 60, 18 + k * 13);
    g.stroke();
  }
  g.font = '900 44px Rubik, Impact, sans-serif';
  g.textBaseline = 'middle';
  g.fillText('CARGO', 72, 35);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  labelMat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
  labelMat.userData.shared = true;
  return labelMat;
}

/** Shipping container along x: corrugated sides, corner posts, door bars and a ribbed roof. */
export function containerMesh(length: number, color: number, stack?: number): THREE.Group {
  const root = new THREE.Group();
  const one = (col: number, y0: number) => {
    const H = CONTAINER_H, L = length - 0.16, W = TILE - 0.3;
    const base = new THREE.Color(col);
    const dark = base.clone().offsetHSL(0, 0, -0.12);
    const darker = base.clone().offsetHSL(0, -0.1, -0.24);
    const light = base.clone().offsetHSL(0, 0, 0.08);
    const steel = new THREE.Color(0x3a404c);
    const bars = new THREE.Color(0xc9ced8);
    const parts: THREE.BufferGeometry[] = [part(L, H, W, 0, H / 2, 0, base)];
    // corrugation on the long sides
    const ribs = Math.floor(L / 0.5);
    for (let r = 1; r < ribs; r++) {
      const x = -L / 2 + (r * L) / ribs;
      for (const side of [-1, 1]) parts.push(part(0.16, H - 0.34, 0.07, x, H / 2, side * (W / 2 + 0.03), dark));
    }
    // roof ribs: what the top-down camera sees most
    for (let r = 1; r < ribs; r++) parts.push(part(0.1, 0.05, W - 0.2, -L / 2 + (r * L) / ribs, H + 0.025, 0, light));
    // frame rails and corner posts
    for (const y of [0.08, H - 0.08]) for (const side of [-1, 1]) parts.push(part(L + 0.04, 0.16, 0.2, 0, y, side * (W / 2 - 0.06), darker));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(part(0.22, H + 0.04, 0.22, sx * (L / 2 - 0.05), (H + 0.04) / 2, sz * (W / 2 - 0.05), steel));
    // door end: frame and four locking bars
    parts.push(part(0.08, H - 0.3, W - 0.3, L / 2 + 0.01, H / 2, 0, dark));
    for (const z of [-0.55, -0.2, 0.2, 0.55]) parts.push(part(0.07, H - 0.45, 0.06, L / 2 + 0.07, H / 2, z, bars));
    const geo = mergeGeometries(parts)!;
    for (const p of parts) p.dispose();
    const mesh = new THREE.Mesh(geo, LAYOUT_MAT);
    mesh.position.y = y0;
    mesh.castShadow = mesh.receiveShadow = true;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(L, H, W)), EDGE_MAT);
    edges.position.y = H / 2;
    mesh.add(edges);
    if (L > 3) {
      for (const side of [-1, 1]) {
        const label = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(3.2, L * 0.6), 0.8), cargoLabel());
        label.position.set(-0.2, H * 0.6, side * (W / 2 + 0.08));
        label.rotation.y = side > 0 ? 0 : Math.PI;
        mesh.add(label);
      }
    }
    root.add(mesh);
    return mesh;
  };
  one(color, 0);
  if (stack !== undefined) {
    const top = one(stack, CONTAINER_H);
    top.rotation.y = 0.04;
  }
  root.userData.big = true;
  return root;
}

/** Wooden pallet with a few oil barrels. */
export function barrelPallet(red: boolean): THREE.Group {
  const root = new THREE.Group();
  const wood = new THREE.Color(0xb07a45), woodDark = new THREE.Color(0x8a5a2e);
  const parts: THREE.BufferGeometry[] = [part(1.7, 0.12, 1.7, 0, 0.18, 0, wood)];
  for (const z of [-0.65, 0, 0.65]) parts.push(part(1.7, 0.12, 0.22, 0, 0.06, z, woodDark));
  const mesh = new THREE.Mesh(mergeGeometries(parts)!, LAYOUT_MAT);
  for (const p of parts) p.dispose();
  mesh.castShadow = mesh.receiveShadow = true;
  root.add(mesh);
  const spots: [number, number][] = [[-0.4, -0.4], [0.4, -0.35], [-0.35, 0.42], [0.42, 0.4]];
  spots.forEach(([x, z], k) => {
    const c = new THREE.Color(k % 2 === 0 ? (red ? 0xd64541 : 0x2e86de) : (red ? 0x2e86de : 0x3a404c));
    const bp = [
      new THREE.CylinderGeometry(0.36, 0.36, 1.1, 10).translate(0, 0.79, 0),
      new THREE.CylinderGeometry(0.38, 0.38, 0.08, 10).translate(0, 0.6, 0),
      new THREE.CylinderGeometry(0.38, 0.38, 0.08, 10).translate(0, 1.0, 0),
    ].map((g, n) => {
      const ng = g.toNonIndexed();
      g.dispose();
      const cnt = ng.getAttribute('position').count;
      const arr = new Float32Array(cnt * 3);
      const cc = n === 0 ? c : c.clone().offsetHSL(0, 0, -0.15);
      for (let i = 0; i < cnt; i++) arr.set([cc.r, cc.g, cc.b], i * 3);
      ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      ng.deleteAttribute('uv');
      return ng;
    });
    const b = new THREE.Mesh(mergeGeometries(bp)!, LAYOUT_MAT);
    for (const g of bp) g.dispose();
    b.position.set(x, 0, z);
    b.castShadow = true;
    root.add(b);
  });
  root.userData.big = false;
  return root;
}

/** Dashed yellow rectangle (length along x). */
function floorMarkGeo(length: number, width: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const L = length + 0.3, W = width + 0.1, t = 0.12, dash = 0.5, gap = 0.3;
  const run = (len: number, along: 'x' | 'z', fixed: number) => {
    for (let s = -len / 2; s < len / 2; s += dash + gap) {
      const d = Math.min(dash, len / 2 - s);
      const g = along === 'x' ? new THREE.PlaneGeometry(d, t) : new THREE.PlaneGeometry(t, d);
      g.rotateX(-Math.PI / 2);
      if (along === 'x') g.translate(s + d / 2, 0, fixed);
      else g.translate(fixed, 0, s + d / 2);
      parts.push(g);
    }
  };
  run(L, 'x', -W / 2);
  run(L, 'x', W / 2);
  run(W, 'z', -L / 2);
  run(W, 'z', L / 2);
  const geo = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return geo;
}

// ------------------------------------------------------------------ building styles

export type BuildStyle = 'sand' | 'cargo' | 'stucco' | 'ice' | 'stone' | 'metal' | 'arena' | 'plain';
const STYLES: Record<string, BuildStyle> = {
  sandsturm: 'sand', hafen: 'cargo', yard: 'cargo', schrott: 'cargo', altstadt: 'stucco',
  frost: 'ice', tempel: 'stone', orbit: 'metal', arena: 'arena',
};
/** How a map builds its walls (Clash arenas borrow the style of the map they come from). */
export const styleOf = (def: MapDef): BuildStyle => STYLES[def.decor ?? def.id] ?? 'plain';

/** Cap on top, foot at the bottom and an optional glowing stripe, per style. */
function wallTrim(style: BuildStyle, wall: THREE.Color): { cap: THREE.Color; capH: number; foot: THREE.Color; stripe?: number } {
  const lighter = wall.clone().offsetHSL(0.01, 0.08, 0.07), darker = wall.clone().offsetHSL(0, 0, -0.16);
  switch (style) {
    case 'ice': return { cap: new THREE.Color(0xffffff), capH: 0.32, foot: wall.clone().offsetHSL(0, 0, -0.1) };
    case 'stucco': return { cap: new THREE.Color(0xc8643c), capH: 0.22, foot: darker };
    case 'stone': return { cap: new THREE.Color(0x6f9a45), capH: 0.16, foot: darker };
    case 'metal': return { cap: new THREE.Color(0x4a5263), capH: 0.16, foot: new THREE.Color(0x3a404c), stripe: 0x4ff0ff };
    case 'arena': return { cap: new THREE.Color(0xffffff), capH: 0.2, foot: darker };
    default: return { cap: lighter, capH: 0.14, foot: darker };
  }
}

const texCache = new Map<string, THREE.CanvasTexture>();
function canvasTex(key: string, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  let t = texCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  draw(g, 128);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

/** Light grey detail (the instance colour tints it): blocks, bricks, panels, padding. */
export function wallTexture(style: BuildStyle): THREE.CanvasTexture {
  return canvasTex(`wall-${style}`, (g, s) => {
    const line = (c: string, w: number, x1: number, y1: number, x2: number, y2: number) => {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    };
    const speckle = (n: number, c: string) => {
      g.fillStyle = c;
      for (let i = 0; i < n; i++) g.fillRect((i * 53) % s, (i * 97) % s, 3, 3);
    };
    const blocks = (rows: number, mortar: string, w: number) => {
      const h = s / rows;
      for (let r = 0; r < rows; r++) {
        line(mortar, w, 0, r * h, s, r * h);
        const off = r % 2 ? s / 4 : 0;
        for (let x = off; x < s + 1; x += s / 2) line(mortar, w, x, r * h, x, (r + 1) * h);
      }
    };
    switch (style) {
      case 'sand':
        g.fillStyle = '#f4f0e8';
        g.fillRect(0, 0, s, s);
        blocks(3, '#c9bfae', 4);
        speckle(40, '#e2d8c6');
        break;
      case 'stucco':
        speckle(70, '#ece6dc');
        line('#d6cbbb', 3, 20, 40, 34, 58);
        line('#d6cbbb', 3, 34, 58, 30, 72);
        g.fillStyle = '#d9d0c2';
        g.fillRect(0, s * 0.82, s, s * 0.18);
        break;
      case 'ice':
        g.fillStyle = '#f3fbff';
        g.fillRect(0, 0, s, s);
        line('rgba(255,255,255,0.9)', 10, 10, s, s * 0.6, 0);
        line('rgba(255,255,255,0.7)', 5, s * 0.45, s, s, s * 0.2);
        line('#cfe6f2', 3, 30, 20, 50, 46);
        line('#cfe6f2', 3, 50, 46, 44, 70);
        break;
      case 'stone': {
        g.fillStyle = '#ecebe6';
        g.fillRect(0, 0, s, s);
        const rows = [0, 36, 70, 104, 128];
        for (let r = 0; r < 4; r++) {
          line('#a9a79c', 5, 0, rows[r], s, rows[r]);
          const xs = r % 2 ? [22, 70, 112] : [44, 96];
          for (const x of xs) line('#a9a79c', 5, x, rows[r], x + 4, rows[r + 1]);
        }
        speckle(30, '#cfd8c0');
        break;
      }
      case 'metal':
        g.fillStyle = '#eef1f5';
        g.fillRect(0, 0, s, s);
        g.strokeStyle = '#a9b1bf';
        g.lineWidth = 5;
        g.strokeRect(6, 6, s - 12, s - 12);
        line('#a9b1bf', 3, 6, s / 2, s - 6, s / 2);
        g.fillStyle = '#9aa3b2';
        for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]]) {
          g.beginPath();
          g.arc(x, y, 4, 0, Math.PI * 2);
          g.fill();
        }
        break;
      case 'arena':
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, s, s);
        g.fillStyle = '#e4e8ef';
        g.fillRect(0, s * 0.42, s, s * 0.16);
        for (let x = 0; x < s; x += s / 4) line('#d7dce5', 3, x, 0, x, s);
        break;
      default:
        g.fillStyle = '#f1f1ef';
        g.fillRect(0, 0, s, s);
        blocks(2, '#c9c9c4', 3);
        speckle(30, '#e0e0dc');
    }
  });
}

/** Wooden planks with a frame and a cross brace. */
export function crateTexture(): THREE.CanvasTexture {
  return canvasTex('crate', (g, s) => {
    g.fillStyle = '#f2ece4';
    g.fillRect(0, 0, s, s);
    g.strokeStyle = '#c2ad94';
    g.lineWidth = 3;
    for (let y = s / 4; y < s; y += s / 4) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(s, y);
      g.stroke();
    }
    g.strokeStyle = '#a98f72';
    g.lineWidth = 12;
    g.strokeRect(6, 6, s - 12, s - 12);
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(12, 12);
    g.lineTo(s - 12, s - 12);
    g.stroke();
  });
}

/** Groups neighbouring container tiles into long containers (horizontal first). */
function containerRuns(map: GameMap, cells: number[]): { x: number; z: number; len: number; vertical: boolean }[] {
  const left = new Set(cells);
  const runs: { x: number; z: number; len: number; vertical: boolean }[] = [];
  const W = map.w;
  for (const i of cells) {
    if (!left.has(i)) continue;
    const x = i % W, z = (i / W) | 0;
    let h = 1;
    while (h < 3 && left.has(i + h) && (i + h) % W !== 0) h++;
    let v = 1;
    while (v < 3 && left.has(i + v * W)) v++;
    const vertical = v > h;
    const len = vertical ? v : h;
    for (let k = 0; k < len; k++) left.delete(vertical ? i + k * W : i + k);
    runs.push({ x, z, len, vertical });
  }
  return runs;
}

const pieceMats = new Map<string, THREE.Material>();
function pieceMat(key: string, make: () => THREE.Material): THREE.Material {
  let m = pieceMats.get(key);
  if (!m) {
    m = make();
    m.userData.shared = true;
    pieceMats.set(key, m);
  }
  return m;
}

/** A straight wall segment in the map's building style (Clash rounds). */
function wallPiece(len: number, style: BuildStyle, def: MapDef): THREE.Group {
  const root = new THREE.Group();
  const [wh, ws, wl] = def.theme.wall;
  const wall = new THREE.Color().setHSL(wh, ws, wl);
  const trim = wallTrim(style, wall);
  const L = len * TILE;
  const body = pieceMat(`wall-${style}-${wall.getHex()}`, () => toon({ color: wall, map: wallTexture(style) }));
  for (let k = 0; k < len; k++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(TILE, WALL_H, TILE), body);
    b.position.set(-L / 2 + (k + 0.5) * TILE, WALL_H / 2, 0);
    b.castShadow = b.receiveShadow = true;
    root.add(b);
  }
  const cap = new THREE.Mesh(new THREE.BoxGeometry(L + 0.08, trim.capH, TILE * 1.04),
    pieceMat(`cap-${trim.cap.getHex()}`, () => toon({ color: trim.cap })));
  cap.position.y = WALL_H + trim.capH / 2;
  cap.castShadow = true;
  const foot = new THREE.Mesh(new THREE.BoxGeometry(L + 0.06, 0.22, TILE * 1.03),
    pieceMat(`foot-${trim.foot.getHex()}`, () => toon({ color: trim.foot })));
  foot.position.y = 0.11;
  root.add(cap, foot);
  if (trim.stripe !== undefined) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(L + 0.02, 0.1, TILE * 1.01),
      pieceMat(`stripe-${trim.stripe}`, () => new THREE.MeshBasicMaterial({ color: new THREE.Color(trim.stripe).multiplyScalar(1.6), toneMapped: false })));
    st.position.y = WALL_H * 0.62;
    root.add(st);
  }
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(L, WALL_H, TILE)), EDGE_MAT);
  edges.position.y = WALL_H / 2;
  root.add(edges);
  root.userData.big = true;
  return root;
}

/** Two or three wooden crates stacked on one tile. */
export function crateStack(color: number, tall: boolean): THREE.Group {
  const root = new THREE.Group();
  const mat = pieceMat(`crate-${color}`, () => toon({ color, map: crateTexture() }));
  const add = (sz: number, x: number, y: number, z: number, r: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(sz, sz, sz), mat);
    b.position.set(x, y + sz / 2, z);
    b.rotation.y = r;
    b.castShadow = b.receiveShadow = true;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(b.geometry), EDGE_MAT);
    b.add(e);
    root.add(b);
  };
  add(1.3, -0.15, 0, 0.1, 0.1);
  add(0.8, 0.45, 0, -0.45, -0.3);
  if (tall) add(0.9, -0.1, 1.3, 0.05, 0.35);
  root.userData.big = false;
  return root;
}

/** A tree or palm that fits the map (Clash rounds). */
function treePiece(def: MapDef, n: number): THREE.Group {
  const root = new THREE.Group();
  const tree = def.theme.tree;
  const keys = tree === 'palm' ? ['tree:palm', 'tree:palmShort'] : tree === 'pine' ? ['tree:pine', 'tree:pineRound']
    : tree === 'jungle' ? ['tree:palmBend', 'tree:fat'] : ['tree:default', 'tree:oak'];
  const t = modelSized(keys[n % keys.length], tree === 'palm' || tree === 'jungle' ? 4.4 : 3.9);
  if (t) {
    t.rotation.y = (n * 1.7) % (Math.PI * 2);
    root.add(t);
  } else {
    const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.6, 0.45), toon({ color: 0x8b5a2b }));
    trunk.position.y = 1.3;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.6, 1.9), toon({ color: 0x3f9b3f }));
    top.position.y = 3;
    root.add(trunk, top);
  }
  root.userData.big = false;
  return root;
}
