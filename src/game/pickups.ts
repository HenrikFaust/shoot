import * as THREE from 'three';
import { toon } from './toon';

export type PickupKind = 'health' | 'armor' | 'money' | 'intel' | 'grenade' | 'shield' | 'power';

export interface Pickup {
  kind: PickupKind;
  pos: THREE.Vector3;
  mesh: THREE.Group;
  active: boolean;
  /** seconds until it comes back; 0 = one-shot */
  respawn: number;
  respawnAt: number;
  value: number;
  /** time it (re)appeared, for the spring-in animation */
  spawnT?: number;
}

const box = new THREE.BoxGeometry(1, 1, 1);
const edges = new THREE.EdgesGeometry(box);
const edgeMat = new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.5 });
const mats = new Map<number, THREE.MeshToonMaterial>();
const mat = (c: number) => {
  let m = mats.get(c);
  if (!m) {
    m = toon({ color: c, emissive: c, emissiveIntensity: 0.15 });
    mats.set(c, m);
  }
  return m;
};

function cube(c: number, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0, outline = true) {
  const m = new THREE.Mesh(box, mat(c));
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = true;
  if (outline) m.add(new THREE.LineSegments(edges, edgeMat));
  return m;
}

const RING_COLOR: Record<PickupKind, number> = { health: 0x5fe08a, armor: 0x4f93ff, money: 0x7bed9f, intel: 0xffd23f, grenade: 0xff8a1f, shield: 0x7ff0ff, power: 0x7dff4a };

export function buildPickupMesh(kind: PickupKind): THREE.Group {
  const g = new THREE.Group();
  const item = new THREE.Group();
  if (kind === 'health') {
    item.add(cube(0xffffff, 0.8, 0.6, 0.8));
    item.add(cube(0xe53935, 0.62, 0.62, 0.18, 0, 0, 0.0, false));
    item.add(cube(0xe53935, 0.18, 0.62, 0.62, 0, 0, 0, false));
    item.add(cube(0xe53935, 0.6, 0.02, 0.18, 0, 0.31, 0, false));
    item.add(cube(0xe53935, 0.18, 0.02, 0.6, 0, 0.31, 0, false));
  } else if (kind === 'armor') {
    // blocky vest: body, shoulder straps, front plate
    item.add(cube(0x2f6fe4, 0.7, 0.62, 0.3));
    item.add(cube(0x2f6fe4, 0.18, 0.2, 0.3, -0.24, 0.38, 0));
    item.add(cube(0x2f6fe4, 0.18, 0.2, 0.3, 0.24, 0.38, 0));
    item.add(cube(0x9fc4ff, 0.42, 0.3, 0.05, 0, 0.02, 0.16, false));
    item.add(cube(0x1b3f8f, 0.72, 0.08, 0.32, 0, -0.18, 0, false));
  } else if (kind === 'grenade') {
    // two chunky grenades side by side
    for (const x of [-0.22, 0.22]) {
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), toon({ color: 0x4a5a2a }));
      g.position.set(x, 0, 0);
      g.castShadow = true;
      item.add(g, cube(0x8d96a8, 0.12, 0.12, 0.12, x, 0.26, 0), cube(0xffd23f, 0.04, 0.16, 0.14, x + 0.1, 0.3, 0, false));
    }
  } else if (kind === 'shield') {
    const bubble = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7ff0ff).multiplyScalar(1.4), transparent: true, opacity: 0.55 }));
    item.add(bubble, cube(0xffffff, 0.3, 0.36, 0.08, 0, 0, 0));
  } else if (kind === 'power') {
    // glowing green power cube (Showdown): +10 % damage and HP
    const core = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7dff4a).multiplyScalar(1.6) }));
    core.scale.setScalar(0.34);
    item.add(core, cube(0x2a7a1f, 0.56, 0.56, 0.56));
    (item.children[1] as THREE.Mesh).material = new THREE.MeshToonMaterial({ color: 0x3fbf2a, transparent: true, opacity: 0.55 });
    item.rotation.z = 0.6;
  } else if (kind === 'money') {
    item.add(cube(0x3fb950, 0.75, 0.16, 0.42, 0, -0.1, 0));
    item.add(cube(0x56d364, 0.75, 0.16, 0.42, 0.05, 0.07, 0.03));
    item.add(cube(0xfff3b0, 0.2, 0.17, 0.43, 0.05, 0.07, 0.03, false));
  } else {
    item.add(cube(0xffc53d, 0.75, 0.14, 0.55));
    item.add(cube(0xffffff, 0.6, 0.05, 0.45, 0.02, 0.09, 0, false));
    item.add(cube(0xd9480f, 0.2, 0.06, 0.08, -0.2, 0.1, 0.25, false));
  }
  item.position.y = 0.8;
  g.add(item);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.75, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(RING_COLOR[kind]).multiplyScalar(1.8), transparent: true, opacity: 0.85 }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  g.add(ring);
  // fills up while the pickup is away, so you can see when it comes back
  const fill = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 32),
    new THREE.MeshBasicMaterial({ color: RING_COLOR[kind], transparent: true, opacity: 0.35, depthWrite: false }),
  );
  fill.rotation.x = -Math.PI / 2;
  fill.position.y = 0.05;
  fill.visible = false;
  g.add(fill);
  g.userData.item = item;
  g.userData.ring = ring;
  g.userData.fill = fill;
  return g;
}

const elastic = (k: number) => (k >= 1 ? 1 : 1 - Math.pow(2, -10 * k) * Math.cos(k * Math.PI * 3.3));

export function animatePickup(p: Pickup, t: number): void {
  const item = p.mesh.userData.item as THREE.Object3D;
  const k = p.spawnT === undefined ? 1 : Math.min(1, (t - p.spawnT) / 0.7);
  p.mesh.scale.setScalar(Math.max(0.01, elastic(k)));
  item.rotation.y = t * 2;
  item.position.y = 0.8 + Math.sin(t * 3 + p.pos.x) * 0.15;
}

/** Empty spot: dim ring plus a disc that grows until the item is back. */
export function showRespawn(p: Pickup, t: number): void {
  const { item, ring, fill } = p.mesh.userData as { item: THREE.Object3D; ring: THREE.Mesh; fill: THREE.Mesh };
  const away = !p.active;
  item.visible = !away;
  fill.visible = away;
  (ring.material as THREE.MeshBasicMaterial).opacity = away ? 0.3 : 0.85;
  if (away) {
    const k = Math.max(0, Math.min(1, 1 - (p.respawnAt - t) / p.respawn));
    fill.scale.setScalar(Math.max(0.01, k));
  }
}
