import * as THREE from 'three';

/**
 * Showdown poison gas: a green toxic floor outside the safe circle, a glowing
 * rim, a soft wall and bubbling cloud puffs that roll in as the circle shrinks.
 */
export class PoisonGas {
  private floor: THREE.Mesh;
  private wall: THREE.Mesh;
  private puffs: THREE.InstancedMesh;
  private seeds: { ang: number; off: number; y: number; s: number; ph: number; spin: number }[] = [];
  private uni = { uCenter: { value: new THREE.Vector2() }, uR: { value: 40 }, uT: { value: 0 } };
  private tmp = new THREE.Object3D();
  private limit: number;

  constructor(scene: THREE.Scene, private center: THREE.Vector3, w: number, h: number) {
    this.uni.uCenter.value.set(center.x, center.z);
    this.limit = Math.max(w, h) / 2 + 14;
    const size = Math.max(w, h) + 40;
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.ShaderMaterial({
        uniforms: this.uni,
        transparent: true,
        depthWrite: false,
        vertexShader: `
          varying vec2 vW;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vW = w.xz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `
          uniform vec2 uCenter; uniform float uR; uniform float uT;
          varying vec2 vW;
          void main() {
            float d = length(vW - uCenter);
            float inside = smoothstep(uR - 0.3, uR + 2.0, d);
            float n = sin(vW.x * 0.55 + uT * 1.3) * sin(vW.y * 0.5 - uT * 1.1) * 0.5 + 0.5;
            float n2 = sin((vW.x + vW.y) * 0.23 + uT * 0.7) * 0.5 + 0.5;
            vec3 col = mix(vec3(0.10, 0.42, 0.10), vec3(0.50, 0.95, 0.22), n * 0.6 + n2 * 0.4);
            float edge = smoothstep(1.6, 0.0, abs(d - uR));
            col = mix(col, vec3(0.8, 1.0, 0.4), edge * 0.85);
            float a = inside * (0.5 + 0.2 * n) + edge * 0.6;
            gl_FragColor = vec4(col, a);
          }`,
      }),
    );
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(center.x, 0.09, center.z);
    this.floor.renderOrder = 2;

    this.wall = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 6, 96, 1, true),
      new THREE.ShaderMaterial({
        uniforms: this.uni,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform float uT; varying vec2 vUv;
          void main() {
            float stripes = sin(vUv.x * 160.0 + vUv.y * 6.0 - uT * 2.0) * 0.5 + 0.5;
            float a = pow(1.0 - vUv.y, 1.6) * (0.28 + 0.14 * stripes);
            gl_FragColor = vec4(mix(vec3(0.25, 0.8, 0.15), vec3(0.7, 1.0, 0.35), stripes), a);
          }`,
      }),
    );
    this.wall.position.set(center.x, 3, center.z);

    const puffMat = new THREE.MeshToonMaterial({ color: 0x8fe05a, emissive: 0x2f7a12, emissiveIntensity: 0.6, transparent: true, opacity: 0.5, depthWrite: false });
    const n = 240;
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), puffMat, n);
    this.puffs.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      this.seeds.push({
        ang: Math.random() * Math.PI * 2,
        off: Math.pow(Math.random(), 1.6) * 16 + 0.4,
        y: 0.3 + Math.random() * 2.4,
        s: 0.9 + Math.random() * 1.6,
        ph: Math.random() * 10,
        spin: (Math.random() - 0.5) * 0.04,
      });
    }
    scene.add(this.floor, this.wall, this.puffs);
  }

  update(r: number, t: number): void {
    this.uni.uR.value = r;
    this.uni.uT.value = t;
    this.wall.scale.set(Math.max(0.5, r), 1, Math.max(0.5, r));
    const o = this.tmp, c = this.center;
    this.seeds.forEach((s, i) => {
      const rr = r + s.off;
      const a = s.ang + t * s.spin;
      const x = c.x + Math.sin(a) * rr, z = c.z + Math.cos(a) * rr;
      const far = Math.abs(x - c.x) > this.limit || Math.abs(z - c.z) > this.limit;
      o.position.set(x, s.y + Math.sin(t * 0.8 + s.ph) * 0.3, z);
      o.rotation.set(t * 0.2 + s.ph, t * 0.15, 0);
      // puffs right at the rim are smaller so the edge reads clearly
      o.scale.setScalar(far ? 0.001 : s.s * (0.6 + Math.min(1, s.off / 4) * 0.4) * (1 + Math.sin(t * 1.7 + s.ph) * 0.08));
      o.updateMatrix();
      this.puffs.setMatrixAt(i, o.matrix);
    });
    this.puffs.instanceMatrix.needsUpdate = true;
  }
}
