import * as THREE from 'three';
import { toon } from './toon';
import type { MapDef } from './maps';
import { modelSized } from './assets';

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

  /** Bullet hit on a crate. Returns true if it broke. */
  damageCrate(wx: number, wz: number, dmg: number): boolean | null {
    const x = Math.floor(wx / TILE), z = Math.floor(wz / TILE);
    const i = z * this.w + x;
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
    inst(new THREE.BoxGeometry(TILE, WALL_H, TILE), byType[1], WALL_H / 2,
      () => col.setHSL(wh, ws, wl + (Math.random() - 0.5) * 0.06), true);
    // darker wall caps give the blocks a cartoon outline from above
    inst(new THREE.BoxGeometry(TILE * 1.001, 0.12, TILE * 1.001), byType[1], WALL_H + 0.06,
      () => col.setHSL(wh, ws, wl + 0.12));
    // crates can be shot to pieces: keep handles to hide each one
    const crateGeo = new THREE.BoxGeometry(TILE * 0.9, CRATE_H, TILE * 0.9);
    const body = inst(crateGeo, byType[2], CRATE_H / 2,
      () => col.set(th.crate).offsetHSL(0, 0, (Math.random() - 0.5) * 0.08));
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
    inst(new THREE.BoxGeometry(TILE, CONTAINER_H, TILE), byType[3], CONTAINER_H / 2, contColor, true);
    inst(new THREE.BoxGeometry(TILE * 1.02, 0.25, TILE * 0.3), byType[3], CONTAINER_H * 0.75,
      (i) => contColor(i).offsetHSL(0, 0, -0.15));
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
      }
    }
  }

  private decorate(scene: THREE.Scene): void {
    const id = this.def.id;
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
    const o = modelSized(keys[n % keys.length], side === 3 ? Math.min(h, 1.3) : h);
    if (!o) return;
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
