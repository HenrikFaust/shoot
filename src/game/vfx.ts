import * as THREE from 'three';
import {
  ApplyForce, BatchedRenderer, Bezier, ColorOverLife, ConstantValue, Gradient, IntervalValue,
  ParticleSystem, PiecewiseBezier, RandomColor, RenderMode, RotationOverLife, SizeOverLife,
  SphereEmitter, Vector3 as QV3, Vector4 as QV4,
} from 'three.quarks';

/** Soft round sprite used by all particle systems. */
function softTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function squareTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(2, 2, 12, 12);
  return new THREE.CanvasTexture(c);
}

const rgb = (hex: number): QV3 => {
  const c = new THREE.Color(hex);
  return new QV3(c.r, c.g, c.b);
};
const fade = (...pts: [number, number][]) => pts;

/**
 * three.quarks particle effects: explosions, smoke puffs, confetti.
 * Each call spawns a one-shot system that cleans itself up.
 */
export class Vfx {
  readonly batch = new BatchedRenderer();
  private soft = softTexture();
  private square = squareTexture();
  private glowMat: THREE.MeshBasicMaterial;
  private smokeMat: THREE.MeshBasicMaterial;
  private confettiMat: THREE.MeshBasicMaterial;

  constructor(private scene: THREE.Scene) {
    scene.add(this.batch);
    this.glowMat = new THREE.MeshBasicMaterial({ map: this.soft, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.smokeMat = new THREE.MeshBasicMaterial({ map: this.soft, transparent: true, depthWrite: false });
    this.confettiMat = new THREE.MeshBasicMaterial({ map: this.square, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  }

  private spawn(ps: ParticleSystem, pos: THREE.Vector3): void {
    ps.emitter.position.copy(pos);
    this.batch.addSystem(ps);
    this.scene.add(ps.emitter);
  }

  /** Fireball + smoke ring for rockets, grenades and supers. */
  explosion(pos: THREE.Vector3, radius = 3, color = 0xff8a1f): void {
    const fire = new ParticleSystem({
      duration: 0.3, looping: false, autoDestroy: true, worldSpace: true,
      startLife: new IntervalValue(0.25, 0.55),
      startSpeed: new IntervalValue(radius * 2, radius * 5),
      startSize: new IntervalValue(radius * 0.5, radius * 1.1),
      startColor: new RandomColor(new QV4(1, 0.9, 0.4, 1), new QV4(1, 0.5, 0.15, 1)),
      emissionOverTime: new ConstantValue(0),
      emissionBursts: [{ time: 0, count: new ConstantValue(40), cycle: 1, interval: 0.01, probability: 1 }],
      shape: new SphereEmitter({ radius: 0.4 }),
      material: this.glowMat,
      renderMode: RenderMode.BillBoard,
    });
    fire.addBehavior(new ColorOverLife(new Gradient([[rgb(0xfff3b0), 0], [rgb(color), 0.4], [rgb(0x5a2a10), 1]], fade([1, 0], [0, 1]))));
    fire.addBehavior(new SizeOverLife(new PiecewiseBezier([[new Bezier(0.6, 1, 1, 0.2), 0]])));
    this.spawn(fire, pos.clone().setY(1));
    this.smoke(pos, radius * 0.8, 14);
  }

  /** Grey puffs that drift up (landings, jump pads, broken crates). */
  smoke(pos: THREE.Vector3, size = 1, count = 8): void {
    const ps = new ParticleSystem({
      duration: 0.2, looping: false, autoDestroy: true, worldSpace: true,
      startLife: new IntervalValue(0.6, 1.2),
      startSpeed: new IntervalValue(0.8, 2.5),
      startSize: new IntervalValue(size * 0.8, size * 1.6),
      startColor: new RandomColor(new QV4(0.95, 0.95, 0.95, 0.7), new QV4(0.75, 0.75, 0.78, 0.6)),
      emissionOverTime: new ConstantValue(0),
      emissionBursts: [{ time: 0, count: new ConstantValue(count), cycle: 1, interval: 0.01, probability: 1 }],
      shape: new SphereEmitter({ radius: 0.6 }),
      material: this.smokeMat,
      renderMode: RenderMode.BillBoard,
    });
    ps.addBehavior(new ApplyForce(new QV3(0, 1, 0), new ConstantValue(2)));
    ps.addBehavior(new SizeOverLife(new PiecewiseBezier([[new Bezier(0.5, 1, 1.3, 1.5), 0]])));
    ps.addBehavior(new ColorOverLife(new Gradient([[rgb(0xffffff), 0], [rgb(0xcfd6e0), 1]], fade([0.7, 0], [0, 1]))));
    this.spawn(ps, pos.clone().setY(0.6));
  }

  /** Glittering ring while a super charges or fires. */
  sparkleRing(pos: THREE.Vector3, color: number): void {
    const ps = new ParticleSystem({
      duration: 0.2, looping: false, autoDestroy: true, worldSpace: true,
      startLife: new IntervalValue(0.4, 0.8),
      startSpeed: new IntervalValue(4, 8),
      startSize: new IntervalValue(0.25, 0.55),
      startColor: new RandomColor(new QV4(1, 1, 1, 1), new QV4(...rgbArr(color), 1)),
      emissionOverTime: new ConstantValue(0),
      emissionBursts: [{ time: 0, count: new ConstantValue(36), cycle: 1, interval: 0.01, probability: 1 }],
      shape: new SphereEmitter({ radius: 0.3, thickness: 1 }),
      material: this.glowMat,
      renderMode: RenderMode.BillBoard,
    });
    ps.addBehavior(new SizeOverLife(new PiecewiseBezier([[new Bezier(1, 0.8, 0.4, 0), 0]])));
    this.spawn(ps, pos.clone().setY(1.4));
  }

  /** Colourful paper squares for the victory podium. */
  confetti(pos: THREE.Vector3): void {
    const ps = new ParticleSystem({
      duration: 2.5, looping: false, autoDestroy: true, worldSpace: true,
      startLife: new IntervalValue(2, 3.5),
      startSpeed: new IntervalValue(6, 12),
      startSize: new IntervalValue(0.15, 0.3),
      startRotation: new IntervalValue(0, Math.PI * 2),
      startColor: new RandomColor(new QV4(1, 0.2, 0.3, 1), new QV4(0.2, 0.6, 1, 1)),
      emissionOverTime: new ConstantValue(60),
      shape: new SphereEmitter({ radius: 1.5, arc: Math.PI * 2 }),
      material: this.confettiMat,
      renderMode: RenderMode.BillBoard,
    });
    ps.addBehavior(new ApplyForce(new QV3(0, -1, 0), new ConstantValue(6)));
    ps.addBehavior(new RotationOverLife(new IntervalValue(-6, 6)));
    this.spawn(ps, pos);
  }

  update(dt: number): void {
    this.batch.update(dt);
  }

  dispose(): void {
    this.scene.remove(this.batch);
    this.soft.dispose();
    this.square.dispose();
    this.glowMat.dispose();
    this.smokeMat.dispose();
    this.confettiMat.dispose();
  }
}

function rgbArr(hex: number): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}
