import * as THREE from 'three';
import type { Actor } from '../actor';
import type { Game } from '../Game';
import { weaponById } from '../weapons';

export interface ModeInfo {
  id: string;
  name: string;
  desc: string;
  icon: string;
  /** false = still being built */
  ready: boolean;
}

export const MODES: ModeInfo[] = [
  { id: 'tdm', name: 'Team-Deathmatch', desc: '5 gegen 5 · erstes Team mit 30 Kills', icon: '⚔️', ready: true },
  { id: 'zone', name: 'Zonenkontrolle', desc: 'Halte die Zone in der Mitte · 100 Punkte', icon: '🎯', ready: true },
  { id: 'ladder', name: 'Waffenleiter', desc: 'Alle 2 Kills eine neue Waffe', icon: '🔫', ready: true },
  { id: 'last', name: 'Letzter Block', desc: 'Keine Respawns · die Zone schrumpft', icon: '🧱', ready: true },
  { id: 'sabotage', name: 'Sabotage', desc: 'Bombe legen oder entschärfen', icon: '💣', ready: false },
  { id: 'flag', name: 'Flaggenangriff', desc: 'Flagge klauen und heimbringen', icon: '🚩', ready: false },
  { id: 'gold', name: 'Goldrausch', desc: 'Sammle und halte 10 Goldblöcke', icon: '🟨', ready: false },
  { id: 'lava', name: 'Boden ist Lava', desc: 'Der Boden verschwindet Block für Block', icon: '🌋', ready: false },
];

export interface GameMode {
  readonly name: string;
  readonly goalText: string;
  /** do dead characters come back? */
  readonly respawns: boolean;
  scores: [number, number];
  timeLeft: number;
  init(g: Game): void;
  onKill(g: Game, by: Actor | null, victim: Actor): void;
  update(g: Game, dt: number): void;
  readonly over: boolean;
  /** 0 = blue, 1 = red, -1 = draw */
  winner(): -1 | 0 | 1;
  /** where idle bots should head; null = default roaming */
  botGoal(g: Game, a: Actor): THREE.Vector3 | null;
}

const compare = (s: [number, number]): -1 | 0 | 1 => (s[0] === s[1] ? -1 : s[0] > s[1] ? 0 : 1);

class TeamDeathmatch implements GameMode {
  readonly name = 'Team-Deathmatch';
  readonly limit = 30;
  readonly goalText = `Erstes Team mit ${this.limit} Kills`;
  readonly respawns = true;
  scores: [number, number] = [0, 0];
  timeLeft = 300;
  init(): void {}
  onKill(_g: Game, by: Actor | null, victim: Actor): void {
    if (by && by.team !== victim.team) this.scores[by.team]++;
  }
  update(_g: Game, dt: number): void {
    this.timeLeft = Math.max(0, this.timeLeft - dt);
  }
  get over(): boolean {
    return this.scores[0] >= this.limit || this.scores[1] >= this.limit || this.timeLeft <= 0;
  }
  winner() {
    return compare(this.scores);
  }
  botGoal(): THREE.Vector3 | null {
    return null;
  }
}

function pointInCircle(g: Game, c: THREE.Vector3, r: number): THREE.Vector3 {
  return g.map.randomOpen((p) => Math.hypot(p.x - c.x, p.z - c.z) < r);
}

class ZoneControl implements GameMode {
  readonly name = 'Zonenkontrolle';
  readonly limit = 100;
  readonly goalText = `Halte die Zone · ${this.limit} Punkte gewinnen`;
  readonly respawns = true;
  scores: [number, number] = [0, 0];
  timeLeft = 240;
  private center = new THREE.Vector3();
  private radius = 5;
  private acc = 0;
  private disc!: THREE.Mesh;
  private ring!: THREE.Mesh;

  init(g: Game): void {
    this.center = g.map.centerPoint;
    this.disc = new THREE.Mesh(
      new THREE.CircleGeometry(this.radius, 48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false }),
    );
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(this.radius - 0.35, this.radius, 48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
    );
    for (const m of [this.disc, this.ring]) {
      m.rotation.x = -Math.PI / 2;
      m.position.set(this.center.x, 0.06, this.center.z);
      g.scene.add(m);
    }
  }

  onKill(): void {}

  update(g: Game, dt: number): void {
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    const n = [0, 0];
    for (const a of g.actors) {
      if (a.alive && Math.hypot(a.pos.x - this.center.x, a.pos.z - this.center.z) < this.radius) n[a.team]++;
    }
    const holder = n[0] > 0 && n[1] === 0 ? 0 : n[1] > 0 && n[0] === 0 ? 1 : -1;
    const contested = n[0] > 0 && n[1] > 0;
    const color = holder === 0 ? 0x4f93ff : holder === 1 ? 0xff5a5a : contested ? 0xffd23f : 0xffffff;
    (this.disc.material as THREE.MeshBasicMaterial).color.setHex(color);
    (this.ring.material as THREE.MeshBasicMaterial).color.setHex(color);
    this.ring.scale.setScalar(1 + Math.sin(g.time * 4) * 0.02);
    this.acc += dt;
    while (this.acc >= 0.5) {
      this.acc -= 0.5;
      if (holder === 0 || holder === 1) this.scores[holder]++;
    }
  }

  get over(): boolean {
    return this.scores[0] >= this.limit || this.scores[1] >= this.limit || this.timeLeft <= 0;
  }

  winner() {
    return compare(this.scores);
  }

  botGoal(g: Game): THREE.Vector3 | null {
    return Math.random() < 0.8 ? pointInCircle(g, this.center, this.radius * 0.8) : null;
  }
}

const LADDER = ['rifle', 'smg', 'shotgun', 'sniper', 'pistol'];
const KILLS_PER_STEP = 2;

class GunLadder implements GameMode {
  readonly name = 'Waffenleiter';
  readonly goalText = `Alle ${KILLS_PER_STEP} Kills neue Waffe · wer die Pistole meistert, gewinnt`;
  readonly respawns = true;
  scores: [number, number] = [1, 1];
  timeLeft = 300;
  private step = new Map<Actor, { lvl: number; kills: number }>();
  private champion: -1 | 0 | 1 = -1;

  init(g: Game): void {
    for (const a of g.actors) {
      this.step.set(a, { lvl: 0, kills: 0 });
      g.setWeapon(a, weaponById(LADDER[0]));
    }
  }

  onKill(g: Game, by: Actor | null, victim: Actor): void {
    if (!by || by.team === victim.team || this.champion >= 0) return;
    const st = this.step.get(by)!;
    if (++st.kills < KILLS_PER_STEP) return;
    st.kills = 0;
    st.lvl++;
    if (st.lvl >= LADDER.length) {
      this.champion = by.team;
      return;
    }
    const def = weaponById(LADDER[st.lvl]);
    g.setWeapon(by, def);
    if (by.isPlayer) g.announce('Neue Waffe!', `${def.name} · Stufe ${st.lvl + 1}/${LADDER.length}`);
    this.scores[by.team] = Math.max(this.scores[by.team], st.lvl + 1);
  }

  update(_g: Game, dt: number): void {
    this.timeLeft = Math.max(0, this.timeLeft - dt);
  }

  get over(): boolean {
    return this.champion >= 0 || this.timeLeft <= 0;
  }

  winner() {
    return this.champion >= 0 ? this.champion : compare(this.scores);
  }

  botGoal(): THREE.Vector3 | null {
    return null;
  }
}

class LastBlock implements GameMode {
  readonly name = 'Letzter Block';
  readonly goalText = 'Keine Respawns · bleib in der Zone';
  readonly respawns = false;
  scores: [number, number] = [5, 5];
  timeLeft = 150;
  private elapsed = 0;
  private center = new THREE.Vector3();
  private startR = 40;
  radius = 40;
  private wall!: THREE.Mesh;

  init(g: Game): void {
    this.center = g.map.centerPoint;
    this.startR = Math.hypot(g.map.worldW, g.map.worldH) / 2 + 2;
    this.radius = this.startR;
    this.wall = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 6, 64, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.wall.position.set(this.center.x, 3, this.center.z);
    g.scene.add(this.wall);
  }

  onKill(): void {}

  update(g: Game, dt: number): void {
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    this.elapsed += dt;
    const k = Math.min(1, Math.max(0, (this.elapsed - 10) / 100));
    this.radius = this.startR + (3 - this.startR) * k;
    this.wall.scale.set(this.radius, 1, this.radius);
    const alive: [number, number] = [0, 0];
    for (const a of g.actors) {
      if (!a.alive) continue;
      alive[a.team]++;
      if (Math.hypot(a.pos.x - this.center.x, a.pos.z - this.center.z) > this.radius) g.envDamage(a, 14 * dt);
    }
    this.scores = alive;
  }

  get over(): boolean {
    return this.scores[0] === 0 || this.scores[1] === 0 || this.timeLeft <= 0;
  }

  winner() {
    return compare(this.scores);
  }

  botGoal(g: Game): THREE.Vector3 | null {
    return this.radius < 30 ? pointInCircle(g, this.center, this.radius * 0.6) : null;
  }
}

export function createMode(id: string): GameMode {
  switch (id) {
    case 'zone': return new ZoneControl();
    case 'ladder': return new GunLadder();
    case 'last': return new LastBlock();
    default: return new TeamDeathmatch();
  }
}
