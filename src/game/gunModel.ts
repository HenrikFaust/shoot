import * as THREE from 'three';
import type { WeaponDef } from './weapons';

const box = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map<number, THREE.MeshLambertMaterial>();
const mat = (c: number) => {
  let m = matCache.get(c);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color: c });
    matCache.set(c, m);
  }
  return m;
};

const METAL = 0x3a3f4b;
const DARK = 0x1e2129;
const WOOD = 0xa0612f;

type Part = [color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx?: number];

/** Part lists per weapon, modelled along +z (muzzle at the front). */
const PARTS: Record<string, (accent: number) => Part[]> = {
  pistol: (a) => [
    [METAL, 0.22, 0.24, 0.9, 0, 0.12, 0.1],
    [a, 0.23, 0.06, 0.7, 0, 0.26, 0.12],
    [DARK, 0.2, 0.5, 0.26, 0, -0.18, -0.18, 0.25],
    [DARK, 0.06, 0.14, 0.18, 0, -0.04, 0.12],
  ],
  smg: (a) => [
    [METAL, 0.26, 0.3, 1.0, 0, 0.1, 0],
    [DARK, 0.1, 0.1, 0.45, 0, 0.14, 0.7],
    [DARK, 0.16, 0.6, 0.2, 0, -0.32, 0.18],
    [DARK, 0.2, 0.42, 0.22, 0, -0.18, -0.28, 0.25],
    [a, 0.27, 0.08, 0.6, 0, 0.29, 0.05],
    [METAL, 0.08, 0.08, 0.5, 0, 0.1, -0.7],
    [METAL, 0.18, 0.3, 0.08, 0, 0.0, -0.95],
  ],
  rifle: (a) => [
    [METAL, 0.26, 0.34, 1.3, 0, 0.1, 0],
    [a, 0.28, 0.24, 0.6, 0, 0.12, 0.85],
    [DARK, 0.1, 0.1, 0.55, 0, 0.14, 1.4],
    [DARK, 0.18, 0.55, 0.26, 0, -0.38, 0.25, -0.3],
    [DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.3, 0.25],
    [METAL, 0.22, 0.38, 0.6, 0, 0.02, -0.9],
    [DARK, 0.08, 0.12, 0.3, 0, 0.32, 0.2],
  ],
  shotgun: (a) => [
    [METAL, 0.18, 0.18, 1.7, 0, 0.16, 0.6],
    [METAL, 0.14, 0.14, 1.4, 0, -0.02, 0.5],
    [WOOD, 0.24, 0.24, 0.45, 0, 0.02, 0.6],
    [METAL, 0.26, 0.32, 0.6, 0, 0.08, -0.4],
    [WOOD, 0.24, 0.42, 0.8, 0, -0.06, -1.0, 0.12],
    [a, 0.27, 0.06, 0.4, 0, 0.27, -0.4],
  ],
  sniper: (a) => [
    [METAL, 0.24, 0.3, 1.5, 0, 0.1, 0],
    [DARK, 0.08, 0.08, 1.2, 0, 0.14, 1.3],
    [DARK, 0.14, 0.14, 0.2, 0, 0.14, 1.95],
    [DARK, 0.18, 0.18, 0.75, 0, 0.42, 0.1],
    [a, 0.2, 0.2, 0.12, 0, 0.42, 0.52],
    [a, 0.2, 0.2, 0.12, 0, 0.42, -0.32],
    [DARK, 0.18, 0.4, 0.2, 0, -0.3, 0.15],
    [WOOD, 0.24, 0.44, 0.8, 0, -0.04, -1.0, 0.1],
  ],
};

function lighten(c: number, k: number): number {
  const col = new THREE.Color(c);
  col.lerp(new THREE.Color(0xffffff), k);
  return col.getHex();
}

/**
 * Blocky gun model. The returned group's muzzle sits at z = 0 and the
 * gun extends towards -z; userData.length holds its total length.
 */
export function buildGun(def: WeaponDef, castShadow = true): THREE.Group {
  const g = new THREE.Group();
  const parts = (PARTS[def.id] ?? PARTS.rifle)(lighten(def.color, 0.15));
  for (const [c, sx, sy, sz, x, y, z, rx] of parts) {
    const m = new THREE.Mesh(box, mat(c));
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    m.castShadow = castShadow;
    g.add(m);
  }
  const bb = new THREE.Box3().setFromObject(g);
  const inner = new THREE.Group();
  while (g.children.length) inner.add(g.children[0]);
  inner.position.z = -bb.max.z;
  inner.position.y = -(bb.min.y + bb.max.y) / 2;
  g.add(inner);
  g.userData.length = bb.max.z - bb.min.z;
  return g;
}
