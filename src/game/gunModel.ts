import * as THREE from 'three';
import { toon } from './toon';
import type { WeaponDef } from './weapons';
import { SKINS } from '../progress';

const box = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map<number, THREE.MeshToonMaterial>();
const glowCache = new Map<number, THREE.MeshBasicMaterial>();
/** brighter than 1.0 so the bloom pass makes it shine */
const glow = (c: number) => {
  let m = glowCache.get(c);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.2) });
    glowCache.set(c, m);
  }
  return m;
};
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
const CHROME = 0xc9d2e0;
const WOOD = 0xb06a32;
const WOOD_D = 0x7a4420;
const edgeGeo = new THREE.EdgesGeometry(box);
const edgeMat = new THREE.LineBasicMaterial({ color: 0x08090c, transparent: true, opacity: 0.6 });
/** round parts (barrels, drums, scopes) run along z */
const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
cyl.rotateX(Math.PI / 2);
const cylEdge = new THREE.EdgesGeometry(cyl, 40);
const cylX = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
cylX.rotateZ(Math.PI / 2);
const cylXEdge = new THREE.EdgesGeometry(cylX, 40);

/**
 * kind: b = box, c = cylinder along z (sx = diameter, sz = length), x = cylinder along x,
 * g = glowing box (shines through the bloom pass)
 */
type Part = [kind: 'b' | 'c' | 'x' | 'g', color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx?: number];

const B = (c: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx?: number): Part => ['b', c, sx, sy, sz, x, y, z, rx];
const C = (c: number, d: number, len: number, x: number, y: number, z: number): Part => ['c', c, d, d, len, x, y, z];
const X = (c: number, d: number, len: number, x: number, y: number, z: number): Part => ['x', c, len, d, d, x, y, z];
const G = (c: number, sx: number, sy: number, sz: number, x: number, y: number, z: number): Part => ['g', c, sx, sy, sz, x, y, z];

/** Part lists per weapon, modelled along +z (muzzle at the front). a = accent colour */
const PARTS: Record<string, (a: number) => Part[]> = {
  // ---------------------------------------------------------------- pistols
  pistol: (a) => [
    B(METAL, 0.22, 0.24, 0.92, 0, 0.12, 0.1),            // slide
    B(DARK, 0.23, 0.03, 0.4, 0, 0.12, -0.15),            // serrations
    B(a, 0.23, 0.05, 0.72, 0, 0.26, 0.12),               // top stripe
    B(DARK, 0.1, 0.06, 0.06, 0, 0.3, 0.5),               // front sight
    B(DARK, 0.16, 0.06, 0.06, 0, 0.3, -0.28),            // rear sight
    C(STEEL, 0.11, 0.12, 0, 0.12, 0.6),                  // muzzle
    B(DARK, 0.21, 0.08, 0.6, 0, -0.03, 0.12),            // frame
    B(DARK, 0.2, 0.52, 0.27, 0, -0.22, -0.2, 0.25),      // grip
    B(a, 0.21, 0.2, 0.2, 0, -0.26, -0.2, 0.25),          // grip panel
    B(DARK, 0.06, 0.16, 0.2, 0, -0.12, 0.1),             // trigger guard
    B(DARK, 0.08, 0.1, 0.08, 0, 0.26, -0.42),            // hammer
  ],
  revolver: () => [
    C(CHROME, 0.16, 0.9, 0, 0.2, 0.55),                  // barrel
    B(CHROME, 0.12, 0.1, 0.9, 0, 0.3, 0.55),             // barrel rib
    B(DARK, 0.06, 0.08, 0.06, 0, 0.38, 0.95),            // front sight
    C(STEEL, 0.4, 0.34, 0, 0.12, 0.0),                   // cylinder drum
    C(DARK, 0.42, 0.04, 0, 0.12, 0.12),
    C(DARK, 0.42, 0.04, 0, 0.12, -0.12),
    B(CHROME, 0.2, 0.36, 0.5, 0, 0.12, -0.02),           // frame
    B(DARK, 0.1, 0.12, 0.14, 0, 0.32, -0.32, -0.5),      // hammer
    B(WOOD, 0.22, 0.56, 0.3, 0, -0.3, -0.3, 0.3),        // grip
    B(WOOD_D, 0.23, 0.06, 0.3, 0, -0.1, -0.24, 0.3),
    B(DARK, 0.06, 0.18, 0.2, 0, -0.12, 0.08),            // trigger guard
  ],
  burstpistol: (a) => [
    B(METAL, 0.24, 0.26, 1.0, 0, 0.12, 0.12),            // slide
    B(DARK, 0.25, 0.04, 0.26, 0, 0.1, 0.42),             // vents
    B(DARK, 0.25, 0.04, 0.26, 0, 0.18, 0.42),
    B(a, 0.25, 0.06, 0.8, 0, 0.27, 0.1),                 // top stripe
    C(DARK, 0.2, 0.22, 0, 0.12, 0.72),                   // compensator
    G(a, 0.21, 0.04, 0.04, 0, 0.12, 0.84),
    B(DARK, 0.22, 0.1, 0.7, 0, -0.04, 0.12),             // frame
    B(DARK, 0.06, 0.06, 0.5, 0, -0.12, 0.3),             // rail
    B(DARK, 0.21, 0.56, 0.28, 0, -0.24, -0.22, 0.2),     // grip
    B(a, 0.17, 0.32, 0.22, 0, -0.62, -0.3, 0.2),         // extended mag
    B(DARK, 0.06, 0.16, 0.2, 0, -0.14, 0.08),
  ],
  // ---------------------------------------------------------------- SMGs
  smg: (a) => [
    B(METAL, 0.26, 0.3, 1.0, 0, 0.1, 0),
    B(DARK, 0.27, 0.06, 0.9, 0, 0.28, 0),                // rail
    C(DARK, 0.12, 0.45, 0, 0.14, 0.72),                  // barrel
    C(STEEL, 0.17, 0.14, 0, 0.14, 0.96),                 // muzzle
    B(DARK, 0.16, 0.62, 0.2, 0, -0.34, 0.2),             // magazine
    B(a, 0.17, 0.1, 0.21, 0, -0.6, 0.2),                 // mag base
    B(DARK, 0.2, 0.42, 0.22, 0, -0.18, -0.28, 0.25),     // grip
    B(a, 0.27, 0.1, 0.5, 0, 0.0, 0.25),                  // side accent
    C(STEEL, 0.07, 0.5, 0.07, 0.1, -0.72),               // wire stock
    C(STEEL, 0.07, 0.5, -0.07, 0.1, -0.72),
    B(STEEL, 0.2, 0.32, 0.08, 0, 0.0, -0.96),
    B(DARK, 0.12, 0.12, 0.1, 0, 0.36, -0.2),             // sight
  ],
  stinger: (a) => [
    B(a, 0.26, 0.34, 0.8, 0, 0.1, 0.05),                 // body
    B(DARK, 0.27, 0.08, 0.8, 0, 0.3, 0.05),              // top
    B(DARK, 0.27, 0.08, 0.3, 0, -0.08, 0.3),             // under rail
    C(DARK, 0.11, 0.3, 0, 0.14, 0.58),                   // short barrel
    C(STEEL, 0.16, 0.1, 0, 0.14, 0.76),
    B(DARK, 0.14, 0.5, 0.16, 0, -0.32, 0.36, -0.35),     // angled front grip
    B(DARK, 0.15, 0.62, 0.2, 0, -0.38, 0.0),             // mag
    B(DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.3, 0.25),       // grip
    G(0xff8ab8, 0.08, 0.08, 0.08, 0, 0.38, -0.1),        // red dot
    B(DARK, 0.14, 0.12, 0.24, 0, 0.38, -0.1),
  ],
  drum: (a) => [
    B(METAL, 0.28, 0.32, 1.1, 0, 0.1, 0),
    C(DARK, 0.24, 0.6, 0, 0.12, 0.8),                    // barrel shroud
    C(DARK, 0.25, 0.04, 0, 0.12, 0.65),
    C(DARK, 0.25, 0.04, 0, 0.12, 0.85),
    C(STEEL, 0.14, 0.14, 0, 0.12, 1.15),
    X(a, 0.62, 0.32, 0, -0.32, 0.18),                    // drum magazine
    X(DARK, 0.3, 0.34, 0, -0.32, 0.18),
    B(DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.32, 0.25),      // grip
    B(WOOD, 0.24, 0.32, 0.6, 0, 0.0, -0.88),             // stock
    B(DARK, 0.26, 0.36, 0.08, 0, 0.0, -1.2),
    B(DARK, 0.06, 0.14, 0.08, 0, 0.3, 0.6),
    B(DARK, 0.14, 0.1, 0.1, 0, 0.3, -0.35),
  ],
  // ---------------------------------------------------------------- rifles
  rifle: (a) => [
    B(METAL, 0.26, 0.34, 1.3, 0, 0.1, 0),                // receiver
    B(DARK, 0.27, 0.06, 1.2, 0, 0.3, 0.05),              // rail
    B(a, 0.3, 0.26, 0.62, 0, 0.1, 0.86),                 // handguard
    B(DARK, 0.31, 0.05, 0.62, 0, 0.1, 0.86),             // handguard slot
    C(DARK, 0.11, 0.56, 0, 0.14, 1.42),                  // barrel
    C(STEEL, 0.18, 0.16, 0, 0.14, 1.72),                 // muzzle brake
    B(DARK, 0.18, 0.58, 0.26, 0, -0.4, 0.25, -0.3),      // magazine
    B(DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.3, 0.25),       // grip
    B(METAL, 0.22, 0.38, 0.62, 0, 0.02, -0.92),          // stock
    B(DARK, 0.24, 0.42, 0.1, 0, 0.0, -1.24),             // butt pad
    B(DARK, 0.18, 0.2, 0.34, 0, 0.44, 0.1),              // red-dot sight
    G(0xff4a4a, 0.1, 0.1, 0.03, 0, 0.46, 0.28),          // sight lens
  ],
  burstrifle: (a) => [
    B(a, 0.28, 0.36, 1.5, 0, 0.1, -0.1),                 // bullpup body
    B(DARK, 0.29, 0.06, 0.7, 0, -0.06, 0.5),
    C(DARK, 0.12, 0.5, 0, 0.14, 0.9),
    C(STEEL, 0.2, 0.18, 0, 0.14, 1.18),
    B(DARK, 0.2, 0.44, 0.22, 0, -0.24, 0.25, 0.25),      // grip in front of the mag
    B(DARK, 0.18, 0.56, 0.24, 0, -0.36, -0.3, -0.2),     // mag behind the grip
    B(DARK, 0.1, 0.24, 0.1, 0, 0.36, 0.3),               // carry handle legs
    B(DARK, 0.1, 0.24, 0.1, 0, 0.36, -0.4),
    C(METAL, 0.22, 0.9, 0, 0.52, -0.05),                 // optic tube
    G(0x9cffc8, 0.16, 0.16, 0.03, 0, 0.52, 0.41),
    B(DARK, 0.3, 0.42, 0.12, 0, 0.06, -0.88),            // butt
  ],
  battle: () => [
    B(METAL, 0.26, 0.32, 1.0, 0, 0.12, 0.05),            // receiver
    B(WOOD, 0.3, 0.26, 0.8, 0, 0.08, 0.95),              // wooden handguard
    C(DARK, 0.12, 0.7, 0, 0.18, 1.6),                    // barrel
    C(STEEL, 0.2, 0.18, 0, 0.18, 1.98),
    B(DARK, 0.06, 0.16, 0.06, 0, 0.32, 1.85),            // front sight
    B(DARK, 0.2, 0.52, 0.28, 0, -0.34, 0.3, -0.15),      // box mag
    B(WOOD, 0.22, 0.42, 0.22, 0, -0.2, -0.3, 0.3),       // grip
    B(WOOD, 0.26, 0.42, 0.9, 0, 0.0, -0.9, 0.08),        // wooden stock
    B(DARK, 0.28, 0.46, 0.1, 0, -0.04, -1.36, 0.08),
    C(DARK, 0.18, 0.6, 0, 0.46, 0.15),                   // small scope
    C(DARK, 0.24, 0.1, 0, 0.46, 0.45),
    B(DARK, 0.08, 0.12, 0.08, 0, 0.36, 0.0),
  ],
  // ---------------------------------------------------------------- shotguns
  shotgun: (a) => [
    C(METAL, 0.2, 1.7, 0, 0.16, 0.6),                    // barrel
    C(STEEL, 0.22, 0.08, 0, 0.16, 1.45),
    C(METAL, 0.16, 1.4, 0, -0.02, 0.5),                  // tube
    B(WOOD, 0.26, 0.26, 0.48, 0, 0.02, 0.6),             // pump
    B(DARK, 0.27, 0.04, 0.48, 0, 0.02, 0.48),
    B(DARK, 0.27, 0.04, 0.48, 0, 0.02, 0.72),
    B(METAL, 0.26, 0.32, 0.62, 0, 0.08, -0.4),           // receiver
    B(a, 0.27, 0.07, 0.42, 0, 0.26, -0.4),
    B(WOOD, 0.24, 0.44, 0.82, 0, -0.06, -1.02, 0.12),    // stock
    B(DARK, 0.26, 0.48, 0.1, 0, -0.1, -1.42, 0.12),
    B(DARK, 0.06, 0.16, 0.2, 0, -0.14, -0.3),            // trigger guard
  ],
  autoshot: (a) => [
    B(DARK, 0.3, 0.38, 1.1, 0, 0.1, -0.1),               // boxy body
    B(a, 0.31, 0.1, 1.0, 0, 0.18, -0.1),
    C(METAL, 0.22, 0.9, 0, 0.16, 0.85),                  // barrel
    B(DARK, 0.1, 0.06, 0.9, 0, 0.3, 0.85),               // vent rib
    C(STEEL, 0.26, 0.12, 0, 0.16, 1.32),
    B(DARK, 0.24, 0.5, 0.36, 0, -0.32, 0.1),             // box magazine
    B(a, 0.25, 0.08, 0.37, 0, -0.56, 0.1),
    B(DARK, 0.2, 0.42, 0.22, 0, -0.22, -0.4, 0.25),      // grip
    B(DARK, 0.26, 0.34, 0.6, 0, 0.04, -0.95),            // stock
    B(DARK, 0.16, 0.12, 0.3, 0, 0.36, -0.1),             // sight
  ],
  double: () => [
    C(METAL, 0.18, 1.5, -0.1, 0.16, 0.55),               // left barrel
    C(METAL, 0.18, 1.5, 0.1, 0.16, 0.55),                // right barrel
    B(STEEL, 0.4, 0.1, 0.1, 0, 0.16, 1.28),              // muzzle band
    B(WOOD, 0.3, 0.16, 0.6, 0, 0.02, 0.4),               // fore-end
    B(STEEL, 0.32, 0.32, 0.36, 0, 0.12, -0.32),          // action
    B(DARK, 0.06, 0.06, 0.1, 0, 0.3, -0.45),             // lever
    B(WOOD, 0.26, 0.4, 0.9, 0, -0.06, -0.95, 0.15),      // stock
    B(WOOD_D, 0.28, 0.44, 0.1, 0, -0.12, -1.4, 0.15),
    B(DARK, 0.06, 0.16, 0.2, 0, -0.1, -0.3),
  ],
  // ---------------------------------------------------------------- snipers
  sniper: (a) => [
    B(METAL, 0.24, 0.3, 1.5, 0, 0.1, 0),
    C(DARK, 0.1, 1.2, 0, 0.14, 1.3),                     // long barrel
    C(STEEL, 0.18, 0.24, 0, 0.14, 1.95),                 // suppressor tip
    C(DARK, 0.22, 0.8, 0, 0.44, 0.1),                    // scope tube
    C(a, 0.28, 0.14, 0, 0.44, 0.54),                     // scope rings
    C(a, 0.28, 0.14, 0, 0.44, -0.32),
    G(0x9fe8ff, 0.14, 0.14, 0.02, 0, 0.44, 0.62),        // lens
    B(DARK, 0.06, 0.14, 0.06, 0, 0.62, 0.1),             // turret
    B(DARK, 0.18, 0.42, 0.2, 0, -0.32, 0.15),            // mag
    B(DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.35, 0.25),      // grip
    B(WOOD, 0.24, 0.46, 0.82, 0, -0.04, -1.0, 0.1),      // stock
    B(DARK, 0.04, 0.4, 0.04, -0.1, -0.2, 0.95, 0.4),     // bipod
    B(DARK, 0.04, 0.4, 0.04, 0.1, -0.2, 0.95, 0.4),
  ],
  marksman: (a) => [
    B(a, 0.24, 0.3, 1.3, 0, 0.1, 0),
    B(DARK, 0.25, 0.06, 1.2, 0, 0.28, 0.0),
    C(DARK, 0.11, 0.9, 0, 0.14, 1.1),
    C(STEEL, 0.17, 0.2, 0, 0.14, 1.6),
    C(DARK, 0.2, 0.6, 0, 0.44, 0.05),                    // scope
    C(DARK, 0.26, 0.12, 0, 0.44, 0.36),
    G(0xd4ff7a, 0.12, 0.12, 0.02, 0, 0.44, 0.42),
    B(DARK, 0.16, 0.6, 0.22, 0, -0.38, 0.2, -0.15),      // long mag
    B(DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.32, 0.25),
    B(DARK, 0.22, 0.4, 0.72, 0, 0.0, -0.95),             // stock
    B(a, 0.23, 0.12, 0.5, 0, 0.18, -0.9),                // cheek rest
  ],
  railgun: (a) => [
    B(DARK, 0.3, 0.36, 1.2, 0, 0.08, -0.2),              // body
    B(a, 0.31, 0.08, 1.0, 0, 0.24, -0.2),
    B(METAL, 0.08, 0.1, 1.5, -0.13, 0.16, 1.0),          // upper rails
    B(METAL, 0.08, 0.1, 1.5, 0.13, 0.16, 1.0),
    G(0x5ff0ff, 0.08, 0.06, 1.4, 0, 0.16, 1.0),          // glowing core
    C(DARK, 0.42, 0.08, 0, 0.16, 0.45),                  // coils
    C(DARK, 0.42, 0.08, 0, 0.16, 0.85),
    C(DARK, 0.42, 0.08, 0, 0.16, 1.25),
    G(0x5ff0ff, 0.2, 0.2, 0.06, 0, 0.16, 1.72),
    B(DARK, 0.26, 0.34, 0.4, 0, -0.26, -0.05),           // battery
    G(0x5ff0ff, 0.27, 0.06, 0.2, 0, -0.26, -0.05),
    B(DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.55, 0.25),
    B(DARK, 0.24, 0.3, 0.5, 0, 0.0, -1.05),
    C(METAL, 0.2, 0.5, 0, 0.46, -0.2),                   // scope
  ],
  // ---------------------------------------------------------------- heavy
  minigun: (a) => [
    ...[0, 1, 2, 3, 4, 5].map((i): Part => C(METAL, 0.1, 1.5, Math.cos((i / 6) * Math.PI * 2) * 0.16, 0.1 + Math.sin((i / 6) * Math.PI * 2) * 0.16, 0.75)),
    C(DARK, 0.12, 1.5, 0, 0.1, 0.75),                    // spindle
    C(STEEL, 0.5, 0.1, 0, 0.1, 1.45),                    // front clamp
    C(STEEL, 0.5, 0.1, 0, 0.1, 0.55),
    C(DARK, 0.56, 0.5, 0, 0.1, -0.05),                   // motor housing
    B(a, 0.46, 0.46, 0.5, 0, 0.08, -0.55),               // motor body
    B(DARK, 0.1, 0.36, 0.1, 0, 0.5, -0.1),               // carry handle
    B(DARK, 0.1, 0.36, 0.1, 0, 0.5, -0.65),
    B(DARK, 0.1, 0.1, 0.65, 0, 0.66, -0.38),
    B(0x5a6b3a, 0.36, 0.42, 0.5, 0.3, -0.3, -0.4),       // ammo box
    B(0xd9a83a, 0.08, 0.06, 0.5, 0.12, -0.12, -0.1),     // belt
    B(DARK, 0.2, 0.42, 0.22, 0, -0.32, -0.62, 0.2),      // grip
  ],
  rocket: (a) => [
    C(0x5a6b3a, 0.52, 2.2, 0, 0.18, 0.1),                // tube
    C(a, 0.6, 0.22, 0, 0.18, 1.15),                      // front ring
    C(DARK, 0.42, 0.04, 0, 0.18, 1.27),                  // opening
    C(0xff5a1f, 0.24, 0.3, 0, 0.18, 1.1),                // rocket tip peeking out
    C(a, 0.58, 0.16, 0, 0.18, -0.95),                    // back ring
    C(DARK, 0.4, 0.1, 0, 0.18, -1.05),
    B(DARK, 0.16, 0.22, 0.5, -0.32, 0.36, 0.2),          // side sight
    B(DARK, 0.2, 0.42, 0.22, 0, -0.26, 0.1, 0.2),        // grip
    B(DARK, 0.18, 0.4, 0.2, 0, -0.24, 0.55, -0.2),       // front grip
    B(a, 0.53, 0.08, 0.3, 0, 0.18, -0.2),                // stripe
  ],
  // ---------------------------------------------------------------- special
  crossbow: (a) => [
    B(WOOD, 0.22, 0.2, 1.6, 0, 0.1, 0.1),                // stock rail
    B(WOOD_D, 0.23, 0.06, 1.4, 0, 0.21, 0.2),            // groove
    B(a, 1.3, 0.12, 0.14, 0, 0.12, 0.8),                 // limbs
    B(a, 0.3, 0.1, 0.12, -0.72, 0.12, 0.72, 0),
    B(a, 0.3, 0.1, 0.12, 0.72, 0.12, 0.72, 0),
    B(0xe8e8e8, 1.6, 0.03, 0.03, 0, 0.22, 0.4),          // string
    C(STEEL, 0.06, 1.1, 0, 0.28, 0.45),                  // bolt
    G(0x7bed9f, 0.12, 0.12, 0.14, 0, 0.28, 1.02),        // bolt tip
    B(DARK, 0.2, 0.42, 0.22, 0, -0.2, -0.25, 0.25),      // grip
    B(WOOD, 0.24, 0.36, 0.6, 0, 0.0, -0.85),             // butt
    C(DARK, 0.16, 0.4, 0, 0.36, -0.1),                   // scope
  ],
  water: (a) => [
    B(a, 0.32, 0.34, 1.0, 0, 0.1, 0.0),                  // toy body
    B(0xffd23f, 0.33, 0.08, 0.9, 0, -0.04, 0.0),
    C(0xffd23f, 0.14, 0.4, 0, 0.14, 0.68),               // nozzle
    C(a, 0.2, 0.08, 0, 0.14, 0.9),
    ['c', 0x7fd7ff, 0.44, 0.44, 0.7, 0, 0.5, -0.05],     // water tank
    C(0xffffff, 0.2, 0.08, 0, 0.5, 0.33),
    B(0xffd23f, 0.2, 0.46, 0.24, 0, -0.22, -0.3, 0.2),   // grip
    B(a, 0.16, 0.3, 0.14, 0, -0.2, 0.32, -0.2),          // pump handle
    B(0xffd23f, 0.06, 0.16, 0.2, 0, -0.12, -0.05),       // trigger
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
  const g = new THREE.Group();
  const parts = (PARTS[def.id] ?? PARTS.rifle)(lighten(def.ui, 0.1));
  for (const [kind, c, sx, sy, sz, x, y, z, rx] of parts) {
    const geo = kind === 'c' ? cyl : kind === 'x' ? cylX : box;
    const m = new THREE.Mesh(geo, kind === 'g' ? glow(c) : mat(c));
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    m.castShadow = castShadow && kind !== 'g';
    const big = Math.min(sx, sy, sz) > 0.07;
    if (big && kind !== 'g') m.add(new THREE.LineSegments(kind === 'c' ? cylEdge : kind === 'x' ? cylXEdge : edgeGeo, edgeMat));
    g.add(m);
  }
  const bb = new THREE.Box3().setFromObject(g);
  const inner = new THREE.Group();
  while (g.children.length) inner.add(g.children[0]);
  inner.position.z = -bb.max.z;
  inner.position.y = -(bb.min.y + bb.max.y) / 2;
  g.add(inner);
  g.userData.length = bb.max.z - bb.min.z;
  return applySkin(g, skinId);
}
