import * as THREE from 'three';
import { buildGun } from '../game/gunModel';
import { WEAPONS } from '../game/weapons';

const icons = new Map<string, string>();

/** Side views of every gun, rendered once at start-up for cards and the in-game switcher. */
export function makeWeaponIcons(): void {
  const W = 320, H = 160;
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(W, H, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a94aa, 3.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.8);
  sun.position.set(3, 5, 6);
  scene.add(sun);
  const cam = new THREE.OrthographicCamera(-1, 1, 0.5, -0.5, 0.1, 50);
  cam.position.set(0, 0, 10);
  cam.lookAt(0, 0, 0);
  for (const def of WEAPONS) {
    const gun = buildGun(def, false);
    const holder = new THREE.Group();
    holder.add(gun);
    // muzzle to the right, turned a little towards the camera
    holder.rotation.set(0.18, Math.PI / 2 - 0.42, 0);
    scene.add(holder);
    holder.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(holder);
    const c = bb.getCenter(new THREE.Vector3());
    holder.position.sub(c);
    const sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y;
    const half = Math.max(sx / 2, sy) * 1.06;
    cam.left = -half;
    cam.right = half;
    cam.top = half / 2;
    cam.bottom = -half / 2;
    cam.updateProjectionMatrix();
    r.render(scene, cam);
    icons.set(def.id, r.domElement.toDataURL('image/png'));
    scene.remove(holder);
  }
  r.dispose();
  r.forceContextLoss();
}

export const weaponIcon = (id: string): string => icons.get(id) ?? '';
