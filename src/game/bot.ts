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
  { id: 'easy', name: 'Easy', reaction: 0.75, aimError: 0.22, turnSpeed: 4, speedMul: 0.82, sight: 20, lead: 0 },
  { id: 'normal', name: 'Normal', reaction: 0.45, aimError: 0.12, turnSpeed: 7, speedMul: 0.92, sight: 24, lead: 0.4 },
  { id: 'hard', name: 'Hard', reaction: 0.28, aimError: 0.065, turnSpeed: 11, speedMul: 1, sight: 28, lead: 0.8 },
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
  /** 0.6 = careful, 1.4 = reckless: changes distance, strafing and when to back off */
  readonly aggression = 0.6 + Math.random() * 0.8;
  private cover: Vector3 | null = null;
  private coverUntil = 0;
  private sharedAt = 0;
  /** when the current target went out of sight (for grenades over cover) */
  private lostAt = -99;
  private lostPos: Vector3 | null = null;
  private nadeCheckAt = 0;

  constructor(readonly actor: Actor, readonly d: Difficulty) {}

  /** A teammate spotted an enemy: go and help if idle. */
  hear(pos: Vector3): void {
    if (!this.target && !this.lastSeen) this.lastSeen = pos.clone();
  }

  /** Open spot nearby that the enemy cannot see. */
  private findCover(g: Game, enemy: Actor): Vector3 | null {
    const a = this.actor;
    let best: Vector3 | null = null, bestD = Infinity;
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2, r = 2.5 + (i % 3) * 1.8;
      const x = a.pos.x + Math.sin(ang) * r, z = a.pos.z + Math.cos(ang) * r;
      if (g.map.solidAt(x, z) || g.map.solidAt(x + 0.6, z) || g.map.solidAt(x - 0.6, z)) continue;
      if (g.map.lineOfSight(enemy.pos.x, enemy.pos.z, x, z)) continue;
      const d = Math.hypot(x - a.pos.x, z - a.pos.z);
      if (d < bestD) { bestD = d; best = new Vector3(x, 0, z); }
    }
    return best;
  }

  /** the enemy this bot is shooting at */
  get focus(): Actor | null {
    return this.target;
  }

  /** Closest living teammate (not counting yourself). */
  private nearestMate(g: Game): Actor | null {
    const a = this.actor;
    let best: Actor | null = null, bd = Infinity;
    for (const t of g.actors) {
      if (t === a || !t.alive || t.squad !== a.squad) continue;
      const d = t.pos.distanceTo(a.pos);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  /**
   * Plan a grenade: over cover at someone who just ducked away, into a group,
   * or at an enemy standing still (reloading). Sets actor.grenadeAt.
   */
  private planGrenade(g: Game, now: number, visible: Actor[]): void {
    const a = this.actor;
    if (a.grenades <= 0 || now < a.grenadeReadyAt || now < this.nadeCheckAt) return;
    this.nadeCheckAt = now + 0.4;
    const inRange = (p: Vector3) => { const d = p.distanceTo(a.pos); return d > 5 && d < 13; };
    // 1) the enemy just went behind cover: lob it over
    if (!this.target && this.lostPos && now - this.lostAt < 2.2 && inRange(this.lostPos) && Math.random() < 0.55) {
      a.grenadeAt = this.lostPos.clone();
      this.lostPos = null;
    } else {
      // 2) two or more enemies close together
      for (const e of visible) {
        const near = visible.filter((o) => o.pos.distanceTo(e.pos) < 3.2);
        if (near.length >= 2 && inRange(e.pos)) {
          const c = new Vector3();
          for (const o of near) c.add(o.pos);
          a.grenadeAt = c.multiplyScalar(1 / near.length);
          break;
        }
      }
      // 3) someone standing still or reloading in the open
      const t = this.target;
      if (!a.grenadeAt && t && inRange(t.pos) && (t.weapon.isReloading() || t.vel.lengthSq() < 0.5) && Math.random() < 0.25) {
        a.grenadeAt = t.pos.clone();
      }
    }
    // never on top of a teammate
    if (a.grenadeAt && g.actors.some((o) => o !== a && o.alive && o.squad === a.squad && o.pos.distanceTo(a.grenadeAt!) < 3.5)) a.grenadeAt = null;
    if (a.grenadeAt) a.wantGrenade = true;
  }

  /** fighting someone right now */
  get busy(): boolean {
    return this.target !== null;
  }

  /** Where the bot is currently walking to. */
  get destination(): Vector3 | null {
    return this.pathGoal;
  }

  /** After a jump pad the old path is behind us. */
  clearPath(): void {
    this.path = [];
  }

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

    // pick a target as a team: hurt enemies, the one a teammate is already shooting at,
    // and whoever is hurting a teammate right now come first
    let best: Actor | null = null;
    let bestD = Infinity, bestScore = Infinity;
    const visible: Actor[] = [];
    for (const o of g.actors) {
      if (!o.alive || o.squad === a.squad || !o.visible[a.team]) continue;
      const dist = Math.hypot(o.pos.x - a.pos.x, o.pos.z - a.pos.z);
      if (dist > d.sight) continue;
      if (!g.map.lineOfSight(a.pos.x, a.pos.z, o.pos.x, o.pos.z)) continue;
      visible.push(o);
      let score = dist + (o.hp / o.maxHp) * 5;
      if (o === this.target) score -= 2;
      for (const t of g.actors) {
        if (t === a || !t.alive || t.squad !== a.squad) continue;
        if (t.brain?.focus === o) score -= 3;
        if (t.lastAttacker === o && now - t.lastHurtAt < 2 && t.pos.distanceTo(a.pos) < 18) score -= 6;
      }
      if (score < bestScore) {
        best = o;
        bestD = dist;
        bestScore = score;
      }
    }
    if (this.target && !best && this.target.alive) {
      this.lostAt = now;
      this.lostPos = this.target.pos.clone();
    }
    if (best !== this.target) {
      // switching between targets is quicker than spotting someone fresh
      this.seenAt = this.target ? now - d.reaction * 0.5 : now;
      this.target = best;
    }
    // call out what we see so idle teammates come to help
    if (best && now > this.sharedAt) {
      this.sharedAt = now + 1.5;
      for (const t of g.actors) {
        if (t !== a && t.alive && t.squad === a.squad && t.brain && t.pos.distanceTo(a.pos) < 26) t.brain.hear(best.pos);
      }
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
      const pref = Math.min(w.def.range * 0.55, 16) * (1.5 - this.aggression * 0.5);
      const urgent = g.mode.botUrgent?.(g, a) ?? null;
      // hurt: run for a health pack; reloading or careful and hurt: duck behind cover
      const lowHp = a.hp < a.maxHp * (0.25 + 0.2 * (1.4 - this.aggression));
      const heal = lowHp ? g.nearestPickup('health', a.pos) : null;
      if (!urgent && (w.isReloading() || lowHp) && now > this.coverUntil) {
        this.cover = this.findCover(g, best);
        this.coverUntil = now + 1.5;
      }
      if (!w.isReloading() && !lowHp) this.cover = null;
      const mate = lowHp && !this.cover ? this.nearestMate(g) : null;
      if (!urgent && heal && heal.distanceTo(a.pos) < 22) {
        if (this.steerTo(heal, now, g)) {
          mx += this.dir.x * 1.5;
          mz += this.dir.z * 1.5;
        }
      } else if (!urgent && this.cover) {
        if (this.steerTo(this.cover, now, g)) {
          mx += this.dir.x * 1.4;
          mz += this.dir.z * 1.4;
        }
      } else if (!urgent && lowHp) {
        // no pack, no cover: fall back to the team (or just away), still shooting
        if (mate && mate.pos.distanceTo(a.pos) > 3.5 && mate.pos.distanceTo(best.pos) > bestD - 1 && this.steerTo(mate.pos, now, g)) {
          mx += this.dir.x * 1.4;
          mz += this.dir.z * 1.4;
        } else {
          mx -= ux * 1.2;
          mz -= uz * 1.2;
        }
      } else if (urgent) {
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
        this.strafeAt = now + (0.5 + Math.random() * 1.2) / this.aggression;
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
      // a teammate under fire nearby: go help
      if (!this.goal) {
        for (const t of g.actors) {
          if (t === a || !t.alive || t.squad !== a.squad || now - t.lastHurtAt > 1.5 || !t.lastAttacker?.alive) continue;
          if (t.pos.distanceTo(a.pos) < 24) {
            this.goal = t.lastAttacker.pos.clone();
            this.goalAt = now;
            break;
          }
        }
      }
      // don't wander off alone: drift back towards the team now and then
      if (!this.goal && !urgent && Math.random() < 0.35) {
        const m = this.nearestMate(g);
        if (m && m.pos.distanceTo(a.pos) > 14) {
          this.goal = m.pos.clone();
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

    this.planGrenade(g, now, visible);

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
