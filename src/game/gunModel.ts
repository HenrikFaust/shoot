import * as THREE from 'three';
import { toon } from './toon';
import type { WeaponDef } from './weapons';
import { model } from './assets';
import { SKINS } from '../progress';

/** Kenney blasters are modelled with the muzzle towards -z; flip so it points +z. */
const GLB_YAW = Math.PI;

const box = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map<number, THREE.MeshToonMaterial>();
const mat = (c: number) => {
  let m = matCache.get(c);
  if (!m) {
    m = toon({ color: c });
    matCache.set(c, m);
  }
  return m;
};

const METAL = 0x4a505e;
const DARK = 0x23262f;
const STEEL = 0x8d96a8;
const WOOD = 0xb06a32;
const edgeGeo = new THREE.EdgesGeometry(box);
const edgeMat = new THREE.LineBasicMaterial({ color: 0x08090c, transparent: true, opacity: 0.6 });

type Part = [color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx?: number];

/** Part lists per weapon, modelled along +z (muzzle at the front). a = accent colour */
const PARTS: Record<string, (a: number) => Part[]> = {
  pistol: (a) => [
    [METAL, 0.22, 0.24, 0.92, 0, 0.12, 0.1],            // slide
    [a, 0.23, 0.05, 0.72, 0, 0.26, 0.12],                // top stripe
    [DARK, 0.1, 0.06, 0.06, 0, 0.3, 0.5],                // front sight
    [DARK, 0.16, 0.06, 0.06, 0, 0.3, -0.28],             // rear sight
    [STEEL, 0.1, 0.1, 0.1, 0, 0.12, 0.58],               // muzzle
    [DARK, 0.21, 0.08, 0.6, 0, -0.03, 0.12],             // frame
    [DARK, 0.2, 0.52, 0.27, 0, -0.22, -0.2, 0.25],       // grip
    [a, 0.21, 0.2, 0.2, 0, -0.26, -0.2, 0.25],           // grip panel
    [DARK, 0.06, 0.16, 0.2, 0, -0.12, 0.1],              // trigger guard
  ],
  smg: (a) => [
    [METAL, 0.26, 0.3, 1.0, 0, 0.1, 0],
    [DARK, 0.27, 0.06, 0.9, 0, 0.28, 0],                 // rail
    [DARK, 0.1, 0.1, 0.45, 0, 0.14, 0.72],               // barrel
    [STEEL, 0.14, 0.14, 0.12, 0, 0.14, 0.96],            // muzzle
    [DARK, 0.16, 0.62, 0.2, 0, -0.34, 0.2],              // magazine
    [a, 0.17, 0.1, 0.21, 0, -0.6, 0.2],                  // mag base
    [DARK, 0.2, 0.42, 0.22, 0, -0.18, -0.28, 0.25],      // grip
    [a, 0.27, 0.1, 0.5, 0, 0.0, 0.25],                   // side accent
    [STEEL, 0.08, 0.08, 0.5, 0, 0.1, -0.72],             // wire stock
    [STEEL, 0.18, 0.32, 0.08, 0, 0.0, -0.96],
    [DARK, 0.12, 0.12, 0.1, 0, 0.36, -0.2],              // sight
  ],
  rifle: (a) => [
    [METAL, 0.26, 0.34, 1.3, 0, 0.1, 0],                 // receiver
    [DARK, 0.27, 0.06, 1.2, 0, 0.3, 0.05],               // rail
    [a, 0.3, 0.26, 0.62, 0, 0.1, 0.86],                  // handguard
    [DARK, 0.31, 0.05, 0.62, 0, 0.1, 0.86],              // handguard slot
    [DARK, 0.1, 0.1, 0.56, 0, 0.14, 1.42],               // barrel
    [STEEL, 0.16, 0.16, 0.16, 0, 0.14, 1.72],            // muzzle brake
    [DARK, 0.18, 0.58, 0.26, 0, -0.4, 0.25, -0.3],       // magazine
    [DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.3, 0.25],        // grip
    [METAL, 0.22, 0.38, 0.62, 0, 0.02, -0.92],           // stock
    [DARK, 0.24, 0.42, 0.1, 0, 0.0, -1.24],              // butt pad
    [DARK, 0.18, 0.2, 0.34, 0, 0.44, 0.1],               // red-dot sight
    [a, 0.12, 0.12, 0.04, 0, 0.46, 0.28],                // sight lens
  ],
  shotgun: (a) => [
    [METAL, 0.18, 0.18, 1.7, 0, 0.16, 0.6],              // barrel
    [STEEL, 0.2, 0.2, 0.08, 0, 0.16, 1.45],
    [METAL, 0.14, 0.14, 1.4, 0, -0.02, 0.5],             // tube
    [WOOD, 0.26, 0.26, 0.48, 0, 0.02, 0.6],              // pump
    [DARK, 0.27, 0.04, 0.48, 0, 0.02, 0.48],
    [DARK, 0.27, 0.04, 0.48, 0, 0.02, 0.72],
    [METAL, 0.26, 0.32, 0.62, 0, 0.08, -0.4],            // receiver
    [a, 0.27, 0.07, 0.42, 0, 0.26, -0.4],
    [WOOD, 0.24, 0.44, 0.82, 0, -0.06, -1.02, 0.12],     // stock
    [DARK, 0.26, 0.48, 0.1, 0, -0.1, -1.42, 0.12],
    [DARK, 0.06, 0.16, 0.2, 0, -0.14, -0.3],             // trigger guard
  ],
  sniper: (a) => [
    [METAL, 0.24, 0.3, 1.5, 0, 0.1, 0],
    [DARK, 0.08, 0.08, 1.2, 0, 0.14, 1.3],               // long barrel
    [STEEL, 0.16, 0.16, 0.24, 0, 0.14, 1.95],            // suppressor tip
    [DARK, 0.2, 0.2, 0.8, 0, 0.44, 0.1],                 // scope tube
    [a, 0.26, 0.26, 0.14, 0, 0.44, 0.54],                // scope rings
    [a, 0.26, 0.26, 0.14, 0, 0.44, -0.32],
    [DARK, 0.06, 0.14, 0.06, 0, 0.62, 0.1],              // turret
    [DARK, 0.18, 0.42, 0.2, 0, -0.32, 0.15],             // mag
    [DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.35, 0.25],       // grip
    [WOOD, 0.24, 0.46, 0.82, 0, -0.04, -1.0, 0.1],       // stock
    [DARK, 0.04, 0.4, 0.04, -0.1, -0.2, 0.95, 0.4],      // bipod
    [DARK, 0.04, 0.4, 0.04, 0.1, -0.2, 0.95, 0.4],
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
/** Tint and glow a built gun with a pass skin (gold, neon …). */
function applySkin(g: THREE.Group, skinId?: string): THREE.Group {
  const skin = SKINS.find((s) => s.id === skinId);
  if (!skin || skin.id === 'default') return g;
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.outline) return;
    const mat = (m.material as THREE.MeshToonMaterial).clone();
    mat.color = new THREE.Color(skin.color);
    mat.emissive = new THREE.Color(skin.color).multiplyScalar(skin.glow);
    m.material = mat;
  });
  return g;
}

export function buildGun(def: WeaponDef, castShadow = true, skinId?: string): THREE.Group {
  const glb = model(`gun:${def.id}`);
  if (glb) return applySkin(wrapGlb(glb), skinId);
  const g = new THREE.Group();
  const parts = (PARTS[def.id] ?? PARTS.rifle)(lighten(def.color, 0.15));
  for (const [c, sx, sy, sz, x, y, z, rx] of parts) {
    const m = new THREE.Mesh(box, mat(c));
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    m.castShadow = castShadow;
    if (sx > 0.07 && sz > 0.07) m.add(new THREE.LineSegments(edgeGeo, edgeMat));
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

/** Normalise a loaded blaster to the same contract as the blocky guns. */
function wrapGlb(glb: THREE.Object3D): THREE.Group {
  const turn = new THREE.Group();
  turn.rotation.y = GLB_YAW;
  turn.add(glb);
  const holder = new THREE.Group();
  holder.add(turn);
  holder.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(holder);
  turn.position.set(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -bb.max.z);
  const g = new THREE.Group();
  g.add(holder);
  g.userData.length = bb.max.z - bb.min.z;
  return g;
}
