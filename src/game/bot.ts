import { Vector3 } from 'three';
import type { Actor } from './actor';
import type { Game } from './Game';

export interface Difficulty {
  id: string;
  name: string;
  /** seconds before a bot starts shooting at a newly seen enemy */
  reaction: number;
  /** random aim offset in radians */
  aimError: number;
  /** radians per second */
  turnSpeed: number;
  speedMul: number;
  sight: number;
  /** 0..1, how well bots lead moving targets */
  lead: number;
}

export const DIFFICULTIES: Difficulty[] = [
  { id: 'easy', name: 'Leicht', reaction: 0.75, aimError: 0.22, turnSpeed: 4, speedMul: 0.82, sight: 20, lead: 0 },
  { id: 'normal', name: 'Normal', reaction: 0.45, aimError: 0.12, turnSpeed: 7, speedMul: 0.92, sight: 24, lead: 0.4 },
  { id: 'hard', name: 'Schwer', reaction: 0.28, aimError: 0.065, turnSpeed: 11, speedMul: 1, sight: 28, lead: 0.8 },
  { id: 'elite', name: 'Elite', reaction: 0.16, aimError: 0.035, turnSpeed: 16, speedMul: 1.05, sight: 32, lead: 1 },
];

const TAU = Math.PI * 2;

export function angleDiff(a: number, b: number): number {
  return ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
}

export function turnToward(a: number, target: number, maxStep: number): number {
  const d = angleDiff(a, target);
  return a + Math.max(-maxStep, Math.min(maxStep, d));
}

export class BotBrain {
  private path: Vector3[] = [];
  private pathGoal: Vector3 | null = null;
  private repathAt = 0;
  private target: Actor | null = null;
  private seenAt = 0;
  private lastSeen: Vector3 | null = null;
  private goal: Vector3 | null = null;
  private goalAt = 0;
  private strafe = 1;
  private strafeAt = 0;
  private aimOff = 0;
  private aimOffAt = 0;
  private stuckCheckAt = 0;
  private stuckPos = new Vector3();
  private dir = { x: 0, z: 0 };

  constructor(readonly actor: Actor, readonly d: Difficulty) {}

  reset(): void {
    this.path = [];
    this.pathGoal = null;
    this.target = null;
    this.lastSeen = null;
    this.goal = null;
  }

  /** Called when hit: turn towards the attacker. */
  alert(from: Vector3): void {
    if (!this.target) this.lastSeen = from.clone();
  }

  update(dt: number, now: number, g: Game): void {
    const a = this.actor, d = this.d, w = a.weapon;

    let best: Actor | null = null;
    let bestD = Infinity;
    for (const o of g.actors) {
      if (!o.alive || o.team === a.team || !o.visible[a.team]) continue;
      const dist = Math.hypot(o.pos.x - a.pos.x, o.pos.z - a.pos.z);
      if (dist > d.sight || dist >= bestD) continue;
      if (g.map.lineOfSight(a.pos.x, a.pos.z, o.pos.x, o.pos.z)) {
        best = o;
        bestD = dist;
      }
    }
    if (best !== this.target) {
      // switching between targets is quicker than spotting someone fresh
      this.seenAt = this.target ? now - d.reaction * 0.5 : now;
      this.target = best;
    }

    let mx = 0, mz = 0;
    if (best) {
      this.lastSeen = best.pos.clone();
      this.goal = null;
      const t = (bestD / w.def.speed) * d.lead;
      const tx = best.pos.x + best.vel.x * t;
      const tz = best.pos.z + best.vel.z * t;
      if (now > this.aimOffAt) {
        this.aimOff = (Math.random() * 2 - 1) * d.aimError;
        this.aimOffAt = now + 0.25 + Math.random() * 0.3;
      }
      const want = Math.atan2(tx - a.pos.x, tz - a.pos.z) + this.aimOff;
      a.facing = turnToward(a.facing, want, d.turnSpeed * dt);
      const aligned = Math.abs(angleDiff(a.facing, want)) < 0.2;
      a.wantFire = aligned && now - this.seenAt > d.reaction && bestD < w.def.range * 0.9;
      if (a.superCharge >= 1 && aligned && bestD < Math.min(w.def.range * 0.8, w.def.super === 'dash' ? 8 : 16)) a.wantSuper = true;

      const ux = (best.pos.x - a.pos.x) / bestD;
      const uz = (best.pos.z - a.pos.z) / bestD;
      const pref = Math.min(w.def.range * 0.55, 16);
      const urgent = g.mode.botUrgent?.(g, a) ?? null;
      if (urgent) {
        if (this.steerTo(urgent, now, g)) {
          mx += this.dir.x * 1.6;
          mz += this.dir.z * 1.6;
        }
      } else if (bestD > pref + 2) {
        if (this.steerTo(best.pos, now, g)) {
          mx += this.dir.x;
          mz += this.dir.z;
        }
      } else if (bestD < pref - 3) {
        mx -= ux;
        mz -= uz;
      }
      if (now > this.strafeAt) {
        this.strafe = Math.random() < 0.5 ? -1 : 1;
        this.strafeAt = now + 0.5 + Math.random() * 1.2;
      }
      mx += -uz * this.strafe * 0.8;
      mz += ux * this.strafe * 0.8;
    } else {
      a.wantFire = false;
      if (this.goal && now > this.goalAt + 6) this.goal = null;
      const urgent = g.mode.botUrgent?.(g, a);
      if (urgent && (!this.goal || this.goal.distanceToSquared(urgent) > 4)) {
        this.goal = urgent.clone();
        this.goalAt = now;
      }
      if (!this.goal && a.armor === 0 && Math.random() < 0.01) {
        const vest = g.nearestPickup('armor', a.pos);
        if (vest && vest.distanceTo(a.pos) < 18) {
          this.goal = vest.clone();
          this.goalAt = now;
        }
      }
      if (!this.goal && a.hp < a.maxHp * 0.45) {
        const hp = g.nearestPickup('health', a.pos);
        if (hp && hp.distanceTo(a.pos) < 30) {
          this.goal = hp.clone();
          this.goalAt = now;
        }
      }
      if (!this.goal) {
        this.goalAt = now;
        if (this.lastSeen) {
          this.goal = this.lastSeen;
          this.lastSeen = null;
        } else {
          this.goal = g.pickBotGoal(a);
        }
      }
      if (this.steerTo(this.goal, now, g)) {
        mx = this.dir.x;
        mz = this.dir.z;
        a.facing = turnToward(a.facing, Math.atan2(mx, mz), d.turnSpeed * 0.6 * dt);
      } else {
        this.goal = null;
      }
      if (w.ammo < w.mag * 0.5) a.wantReload = true;
    }

    // unstick: if we barely moved while trying to, pick a new plan
    if (now > this.stuckCheckAt) {
      if ((mx || mz) && this.stuckPos.distanceTo(a.pos) < 0.4) {
        this.goal = null;
        this.path = [];
        this.strafe *= -1;
      }
      this.stuckPos.copy(a.pos);
      this.stuckCheckAt = now + 1;
    }

    a.move.set(mx, mz);
  }

  /** Writes a unit direction to this.dir; returns false when arrived / no path. */
  private steerTo(dest: Vector3, now: number, g: Game): boolean {
    const a = this.actor;
    const moved = !this.pathGoal || this.pathGoal.distanceToSquared(dest) > 4;
    if (this.path.length === 0 || (now > this.repathAt && moved) || now > this.repathAt + 2) {
      this.path = g.map.findPath(a.pos, dest);
      this.pathGoal = dest.clone();
      this.repathAt = now + 0.6 + Math.random() * 0.4;
    }
    while (this.path.length && Math.hypot(this.path[0].x - a.pos.x, this.path[0].z - a.pos.z) < 0.7) {
      this.path.shift();
    }
    const n = this.path[0];
    if (!n) return false;
    const dx = n.x - a.pos.x, dz = n.z - a.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    this.dir.x = dx / l;
    this.dir.z = dz / l;
    return true;
  }
}
