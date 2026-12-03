import type { GameMap, LayoutPiece } from '../map';

/** Container colours: orange, blue, yellow, red, green. */
const COLORS = [0xff7a2f, 0x2f7fe0, 0xffb020, 0xe0453b, 0x3fae6a];

/** Small seeded random generator, so every device builds the same yard for a round. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A fresh container yard for one round. Pieces are placed on the left half and mirrored,
 * so both teams get the same cover; every open tile stays reachable and the lane between
 * the two spawns is always blocked somewhere (no spawn-to-spawn AWP shots).
 */
export function generateYard(map: GameMap, seed: number): LayoutPiece[] {
  const r = rng(seed);
  const W = map.w, H = map.h, half = W >> 1;
  const mirror = (x: number) => W - 1 - x;
  for (let attempt = 0; attempt < 40; attempt++) {
    const occ = new Uint8Array(W * H);
    const pieces: LayoutPiece[] = [];
    const tiles = (x: number, z: number, len: number, vertical: boolean) =>
      Array.from({ length: len }, (_, k) => [x + (vertical ? 0 : k), z + (vertical ? k : 0)] as [number, number]);
    // free with a one-tile gap to everything already placed
    const free = (x: number, z: number) => {
      if (z < 1 || z > H - 2 || map.baseCell(x, z) !== 0) return false;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (occ[(z + dz) * W + x + dx]) return false;
      return true;
    };
    const place = (p: LayoutPiece, mirrored: boolean) => {
      for (const [x, z] of tiles(p.x, p.z, p.len, p.vertical)) {
        occ[z * W + x] = 1;
        if (mirrored) occ[z * W + mirror(x)] = 1;
      }
      pieces.push(p);
      if (mirrored) {
        const mx = p.vertical ? mirror(p.x) : mirror(p.x + p.len - 1);
        pieces.push({ ...p, x: mx });
      }
    };
    const color = () => COLORS[(r() * COLORS.length) | 0];
    // sometimes one long container right across the middle
    if (r() < 0.5) {
      const z = 3 + ((r() * (H - 6)) | 0);
      if (free(half - 1, z) && free(half, z)) place({ x: half - 1, z, len: 2, vertical: false, kind: 'container', color: color() }, false);
    }
    const want = 4 + ((r() * 2) | 0);
    let placed = 0;
    for (let tries = 0; tries < 300 && placed < want; tries++) {
      const vertical = r() < 0.5;
      const len = r() < 0.55 ? 2 : 3;
      const x = 4 + ((r() * (half - 4 - (vertical ? 0 : len - 1))) | 0);
      const z = 1 + ((r() * (H - 2 - (vertical ? len - 1 : 0))) | 0);
      const ts = tiles(x, z, len, vertical);
      if (!ts.every(([tx, tz]) => tx < half && free(tx, tz))) continue;
      const stack = r() < 0.2 ? color() : undefined;
      place({ x, z, len, vertical, kind: 'container', color: color(), stack }, true);
      placed++;
    }
    for (let tries = 0, b = 0; tries < 80 && b < 2; tries++) {
      const x = 4 + ((r() * (half - 5)) | 0), z = 1 + ((r() * (H - 2)) | 0);
      if (!free(x, z)) continue;
      place({ x, z, len: 1, vertical: false, kind: 'barrels', color: 0 }, true);
      b++;
    }
    // the two middle rows (where the spawns face each other) must be blocked somewhere
    const midRows = [H / 2 - 1, H / 2].map(Math.floor);
    if (!midRows.every((z) => [...Array(W).keys()].some((x) => x > 2 && x < W - 3 && occ[z * W + x]))) continue;
    if (!connected(map, occ)) continue;
    return pieces;
  }
  return [];
}

/** Every walkable tile can be reached from every other one. */
function connected(map: GameMap, occ: Uint8Array): boolean {
  const W = map.w, H = map.h;
  const walk = (i: number) => !occ[i] && [0, 6, 7].includes(map.baseCell(i % W, (i / W) | 0));
  let start = -1, total = 0;
  for (let i = 0; i < W * H; i++) {
    if (!walk(i)) continue;
    total++;
    if (start < 0) start = i;
  }
  if (start < 0) return true;
  const seen = new Uint8Array(W * H);
  const stack = [start];
  seen[start] = 1;
  let n = 0;
  while (stack.length) {
    const i = stack.pop()!;
    n++;
    const x = i % W, z = (i / W) | 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
      const j = nz * W + nx;
      if (!seen[j] && walk(j)) {
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  return n === total;
}
