import * as THREE from 'three';
import { GameMap } from '../game/map';
import { MAPS } from '../game/maps';

const cache = new Map<string, string>();

/** Renders each map once as a small isometric 3D picture for the menu tiles. */
export function mapThumb(id: string): string | null {
  return cache.get(id) ?? null;
}

export function renderMapThumbs(): void {
  if (cache.size) return;
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(560, 340, false);
  renderer.shadowMap.enabled = true;
  for (const def of MAPS) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(def.theme.sky);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f70, 1.9));
    const map = new GameMap(def);
    const cx = map.worldW / 2, cz = map.worldH / 2;
    const sun = new THREE.DirectionalLight(0xfff4e0, 2.2);
    sun.position.set(cx - 22, 45, cz + 28);
    sun.target.position.set(cx, 0, cz);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 50, bottom: -50, far: 160 });
    scene.add(sun, sun.target);
    map.build(scene);
    const cam = new THREE.PerspectiveCamera(38, 560 / 340, 1, 400);
    cam.position.set(cx + 30, 62, cz + 58);
    cam.lookAt(cx, 0, cz);
    renderer.render(scene, cam);
    cache.set(def.id, canvas.toDataURL('image/jpeg', 0.85));
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
  }
  renderer.dispose();
  renderer.forceContextLoss();
}
