import * as THREE from 'three';

/** Three hard light steps: the cel-shaded comic look. */
const gradient = (() => {
  const t = new THREE.DataTexture(new Uint8Array([110, 185, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();

export type ToonMaterial = THREE.MeshToonMaterial;

export function toon(params: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ gradientMap: gradient, ...params });
}

/** Black inverted-hull outline: the mesh drawn again, pushed out along its normals, back faces only. */
export const outlineMat = (() => {
  const m = new THREE.MeshBasicMaterial({ color: 0x14161c, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  transformed += normalize(normal) * 0.035;',
    );
  };
  return m;
})();

/** Adds outline hulls to every mesh of a loaded model. */
export function addOutlines(root: THREE.Object3D): void {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !m.userData.outline) meshes.push(m);
  });
  for (const m of meshes) {
    const hull = new THREE.Mesh(m.geometry, outlineMat);
    hull.userData.outline = true;
    hull.castShadow = false;
    hull.receiveShadow = false;
    m.add(hull);
  }
}
