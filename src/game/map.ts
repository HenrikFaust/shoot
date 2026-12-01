import * as THREE from 'three';

export const TILE = 2;
const WALL_H = 2.2;
const CRATE_H = 1.3;

/**
 * Left half of the arena. The right half is mirrored automatically
 * (A = blue spawn, B = red spawn, # = wall, c = crate).
 */
const HALF = [
  '##################',
  '#A.......#........',
  '#A.......#........',
  '#..cc....#....c...',
  '#........#........',
  '#....#####....##..',
  '#....#........#...',
  '#.c..#....cc..#...',
  '#.........cc......',
  '###...............',
  '#.......##....c...',
  '#A......##........',
  '#A......##........',
  '#.......##....c...',
  '###...............',
  '#.........cc......',
  '#.c..#....cc..#...',
  '#....#........#...',
  '#....#####....##..',
  '#........#........',
  '#..cc....#....c...',
  '#A.......#........',
  '#A.......#........',
  '##################',
];

export class GameMap {
  readonly w: number;
  readonly h: number;
  readonly spawns: [THREE.Vector3[], THREE.Vector3[]] = [[], []];
  private cells: Uint8Array;
  private open: number[] = [];

  constructor() {
    const rows = HALF.map((r) => r + [...r].reverse().map((c) => (c === 'A' ? 'B' : c)).join(''));
    this.h = rows.length;
    this.w = rows[0].length;
    this.cells = new Uint8Array(this.w * this.h);
    rows.forEach((row, z) => {
      [...row].forEach((ch, x) => {
        const i = z * this.w + x;
        if (ch === '#') this.cells[i] = 1;
        else if (ch === 'c') this.cells[i] = 2;
        else {
          this.open.push(i);
          if (ch === 'A') this.spawns[0].push(this.center(x, z));
          if (ch === 'B') this.spawns[1].push(this.center(x, z));
        }
      });
    });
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
    return this.cell(Math.floor(wx / TILE), Math.floor(wz / TILE)) !== 0;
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
        if (this.cell(x, z) === 0) continue;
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
    if (this.cell(gx, gz) !== 0) return [];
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
          if (this.cell(nx, nz) !== 0) continue;
          if (dx && dz && (this.cell(cx + dx, cz) !== 0 || this.cell(cx, cz + dz) !== 0)) continue;
          const ni = nz * W + nx;
          if (closed[ni]) continue;
          const ng = g[cur] + (dx && dz ? 1.414 : 1);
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
    // surrounding grass
    const outside = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshLambertMaterial({ color: 0x5f9e4f }),
    );
    outside.rotation.x = -Math.PI / 2;
    outside.position.set(this.worldW / 2, -0.02, this.worldH / 2);
    outside.receiveShadow = true;
    scene.add(outside);

    // tiled arena floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(this.worldW, this.worldH),
      new THREE.MeshLambertMaterial({ map: makeFloorTexture(this.w, this.h) }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(this.worldW / 2, 0, this.worldH / 2);
    floor.receiveShadow = true;
    scene.add(floor);

    const wallIdx: number[] = [];
    const crateIdx: number[] = [];
    this.cells.forEach((c, i) => {
      if (c === 1) wallIdx.push(i);
      else if (c === 2) crateIdx.push(i);
    });

    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    const walls = new THREE.InstancedMesh(
      new THREE.BoxGeometry(TILE, WALL_H, TILE),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      wallIdx.length,
    );
    wallIdx.forEach((i, n) => {
      m.makeTranslation((i % this.w + 0.5) * TILE, WALL_H / 2, (((i / this.w) | 0) + 0.5) * TILE);
      walls.setMatrixAt(n, m);
      walls.setColorAt(n, col.setHSL(0.63, 0.18, 0.5 + Math.random() * 0.06));
    });
    walls.castShadow = walls.receiveShadow = true;
    scene.add(walls);

    const crates = new THREE.InstancedMesh(
      new THREE.BoxGeometry(TILE * 0.92, CRATE_H, TILE * 0.92),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      crateIdx.length,
    );
    crateIdx.forEach((i, n) => {
      m.makeTranslation((i % this.w + 0.5) * TILE, CRATE_H / 2, (((i / this.w) | 0) + 0.5) * TILE);
      crates.setMatrixAt(n, m);
      crates.setColorAt(n, col.setHSL(0.08 + Math.random() * 0.02, 0.62, 0.5 + Math.random() * 0.06));
    });
    crates.castShadow = crates.receiveShadow = true;
    scene.add(crates);

    // spawn pads
    const padGeo = new THREE.BoxGeometry(TILE * 0.9, 0.06, TILE * 0.9);
    [0x3b82f6, 0xef4444].forEach((color, team) => {
      const mat = new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.55 });
      for (const s of this.spawns[team]) {
        const pad = new THREE.Mesh(padGeo, mat);
        pad.position.set(s.x, 0.03, s.z);
        scene.add(pad);
      }
    });
  }
}

function makeFloorTexture(w: number, h: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c9ced9';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#bcc2cf';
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
