import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { addOutlines, toon } from './toon';

/** Kenney CC0 models in public/models (see LICENSE-kenney.txt). */
const MODELS: Record<string, string> = {
  'gun:pistol': 'blaster/blaster-a.glb',
  'gun:smg': 'blaster/blaster-n.glb',
  'gun:rifle': 'blaster/blaster-d.glb',
  'gun:shotgun': 'blaster/blaster-g.glb',
  'gun:sniper': 'blaster/blaster-e.glb',
  'gun:rocket': 'blaster/blaster-h.glb',
  'gun:minigun': 'blaster/blaster-o.glb',
  'gun:crossbow': 'blaster/blaster-f.glb',
  'gun:water': 'blaster/blaster-k.glb',
  'tree:pine': 'nature/tree_pineDefaultA.glb',
  'tree:pineRound': 'nature/tree_pineRoundC.glb',
  'tree:pineTall': 'nature/tree_pineTallA_detailed.glb',
  'tree:palmBend': 'nature/tree_palmBend.glb',
  'tree:fat': 'nature/tree_fat.glb',
  'tree:tallDark': 'nature/tree_tall_dark.glb',
  'rock:tallA': 'nature/rock_tallA.glb',
  'rock:tallC': 'nature/rock_tallC.glb',
  'rock:c': 'nature/rock_largeC.glb',
  'column': 'proto/column.glb',
  'column:round': 'proto/column-rounded.glb',
  'pipe': 'proto/pipe.glb',
  'target:large': 'blaster/target-large.glb',
  'target:small': 'blaster/target-small.glb',
  'crate:blaster': 'blaster/crate-medium.glb',
  'tree:palm': 'nature/tree_palmTall.glb',
  'tree:palmShort': 'nature/tree_palmDetailedShort.glb',
  'tree:default': 'nature/tree_default.glb',
  'tree:oak': 'nature/tree_oak.glb',
  'tree:detailed': 'nature/tree_detailed.glb',
  'rock:a': 'nature/rock_largeA.glb',
  'rock:b': 'nature/rock_largeB.glb',
  'rock:small': 'nature/rock_smallA.glb',
  'bush:large': 'nature/plant_bushLarge.glb',
  'bush:detailed': 'nature/plant_bushDetailed.glb',
  'cactus': 'nature/cactus_tall.glb',
  'fence': 'nature/fence_planks.glb',
  'building:a': 'city/building-a.glb',
  'building:c': 'city/building-c.glb',
  'building:f': 'city/building-f.glb',
  'building:low': 'city/low-detail-building-b.glb',
  'parasol': 'city/detail-parasol-a.glb',
  'awning': 'city/detail-awning.glb',
  'flag': 'proto/flag.glb',
  'crate:color': 'proto/crate-color.glb',
  'coin': 'proto/coin.glb',
};

const cache = new Map<string, THREE.Object3D>();

export async function loadAssets(onProgress?: (done: number, total: number) => void): Promise<void> {
  const loader = new GLTFLoader();
  const keys = Object.keys(MODELS);
  let done = 0;
  await Promise.all(keys.map(async (k) => {
    try {
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${MODELS[k]}`);
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
          // swap the PBR materials for cel-shaded ones (keeps the Kenney colour atlas)
          const swap = (mat: THREE.Material) => {
            const st = mat as THREE.MeshStandardMaterial;
            return toon({ map: st.map ?? null, color: st.color ?? new THREE.Color(0xffffff), transparent: st.transparent, opacity: st.opacity });
          };
          m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
        }
      });
      addOutlines(gltf.scene);
      cache.set(k, gltf.scene);
    } catch {
      /* missing model: callers fall back to blocky geometry */
    }
    onProgress?.(++done, keys.length);
  }));
}

/** A fresh copy of a loaded model, or null if it isn't available. */
export function model(key: string): THREE.Object3D | null {
  const src = cache.get(key);
  return src ? src.clone(true) : null;
}

/** Copy scaled so its bounding-box height equals `height`, standing on y = 0. */
export function modelSized(key: string, height: number): THREE.Object3D | null {
  const m = model(key);
  if (!m) return null;
  const bb = new THREE.Box3().setFromObject(m);
  const h = bb.max.y - bb.min.y || 1;
  const s = height / h;
  m.scale.setScalar(s);
  const wrap = new THREE.Group();
  m.position.y = -bb.min.y * s;
  m.position.x = -((bb.min.x + bb.max.x) / 2) * s;
  m.position.z = -((bb.min.z + bb.max.z) / 2) * s;
  wrap.add(m);
  return wrap;
}
