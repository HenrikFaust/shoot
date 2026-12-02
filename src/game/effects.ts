import * as THREE from 'three';

interface Particle {
  m: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  spin: number;
  gravity: number;
}

const MAX_PARTICLES = 450;

/** Pooled cube particles: death bursts, sparks, muzzle flashes. */
export class Effects {
  private pool: THREE.Mesh[] = [];
  private live: Particle[] = [];
  private geo = new THREE.BoxGeometry(1, 1, 1);
  private mats = new Map<number, THREE.MeshBasicMaterial>();

  constructor(private scene: THREE.Scene) {}

  private mat(color: number, glow = 1) {
    const key = color * 10 + glow;
    let m = this.mats.get(key);
    if (!m) {
      // glow > 1 pushes the colour past the bloom threshold
      m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(glow) });
      this.mats.set(key, m);
    }
    return m;
  }

  spawn(x: number, y: number, z: number, color: number, vx: number, vy: number, vz: number, life: number, size: number, gravity = 22, glow = 1): void {
    if (this.live.length >= MAX_PARTICLES) return;
    const m = this.pool.pop() ?? new THREE.Mesh(this.geo);
    m.material = this.mat(color, glow);
    m.position.set(x, y, z);
    m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    m.scale.setScalar(size);
    m.visible = true;
    if (!m.parent) this.scene.add(m);
    this.live.push({ m, vx, vy, vz, life, max: life, size, spin: (Math.random() - 0.5) * 14, gravity });
  }

  /** Character pops into a shower of cubes. */
  burst(pos: THREE.Vector3, colors: number[], count = 26, power = 7): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = power * (0.4 + Math.random() * 0.8);
      this.spawn(
        pos.x + (Math.random() - 0.5) * 0.8, 0.6 + Math.random() * 1.6, pos.z + (Math.random() - 0.5) * 0.8,
        colors[i % colors.length],
        Math.sin(a) * s, 4 + Math.random() * 7, Math.cos(a) * s,
        0.7 + Math.random() * 0.6, 0.18 + Math.random() * 0.24,
      );
    }
  }

  sparks(x: number, y: number, z: number, color: number, n = 6): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 3 + Math.random() * 5;
      this.spawn(x, y, z, color, Math.sin(a) * s, 2 + Math.random() * 4, Math.cos(a) * s, 0.18 + Math.random() * 0.15, 0.09 + Math.random() * 0.07, 22, 2.5);
    }
  }

  muzzle(x: number, y: number, z: number, angle: number, color: number): void {
    this.spawn(x, y, z, 0xfff3b0, 0, 0, 0, 0.05, 0.45, 0, 4);
    const dx = Math.sin(angle), dz = Math.cos(angle);
    for (let i = 0; i < 3; i++) {
      const s = 6 + Math.random() * 6;
      const j = (Math.random() - 0.5) * 0.6;
      this.spawn(x, y, z, color, (dx + j * dz) * s, Math.random() * 2, (dz - j * dx) * s, 0.08, 0.1, 0, 3);
    }
  }

  /** Rising sparkles on respawn. */
  sparkle(pos: THREE.Vector3, color: number): void {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this.spawn(pos.x + Math.sin(a) * 0.8, 0.2, pos.z + Math.cos(a) * 0.8, color, 0, 3 + Math.random() * 3, 0, 0.6, 0.16, -2);
    }
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.m.visible = false;
        this.pool.push(p.m);
        this.live[i] = this.live[this.live.length - 1];
        this.live.pop();
        continue;
      }
      p.vy -= p.gravity * dt;
      const m = p.m;
      m.position.x += p.vx * dt;
      m.position.y += p.vy * dt;
      m.position.z += p.vz * dt;
      const half = p.size / 2;
      if (m.position.y < half) {
        m.position.y = half;
        p.vy *= -0.35;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      m.rotation.x += p.spin * dt;
      m.rotation.y += p.spin * dt;
      m.scale.setScalar(p.size * Math.min(1, (p.life / p.max) * 2.5));
    }
  }

  dispose(): void {
    this.geo.dispose();
    this.mats.forEach((m) => m.dispose());
  }
}
