import * as THREE from 'three';
import { toon } from '../toon';
import type { Actor } from '../actor';
import type { Game } from '../Game';
import type { Pickup } from '../pickups';
import { weaponById } from '../weapons';
import { randomLook } from '../looks';
import { PoisonGas } from '../gas';
import { TILE } from '../map';
import { arenaPickups, generateArena } from './yard';

export interface ModeInfo {
  id: string;
  name: string;
  desc: string;
  icon: string;
  /** false = still being built */
  ready: boolean;
  /** the mode always plays on this map (the map picker does not apply) */
  map?: string;
}

export const MODES: ModeInfo[] = [
  { id: 'tdm', name: 'Team Deathmatch', desc: '3 vs 3 · first team to 15 kills', icon: '⚔️', ready: true },
  { id: 'flag', name: 'Capture the Flag', desc: 'Steal the red flag · 3 captures', icon: '🚩', ready: true },
  { id: 'zone', name: 'Zone Control', desc: 'Hold the zone in the middle · 100 points', icon: '🎯', ready: true },
  { id: 'ladder', name: 'Gun Game', desc: 'A new weapon every 2 kills', icon: '🔫', ready: true },
  { id: 'yard', name: 'Clash', desc: 'Rounds · a new random arena and gun every round', icon: '📦', ready: true },
  { id: 'last', name: 'Showdown', desc: '5 duos · power cubes · poison gas', icon: '☠️', ready: true },
  { id: 'sabotage', name: 'Sabotage', desc: 'Plant or defuse the bomb', icon: '💣', ready: false },
  { id: 'gold', name: 'Gold Rush', desc: 'Collect and hold 10 gold blocks', icon: '🟨', ready: false },
  { id: 'lava', name: 'Floor is Lava', desc: 'The floor vanishes block by block', icon: '🌋', ready: false },
];

export interface ObjectiveLine {
  text: string;
  done: boolean;
  active: boolean;
}

export interface GameMode {
  readonly name: string;
  readonly goalText: string;
  /** mirrored pairs of respawning health packs */
  readonly healthPairs: number;
  /** mirrored pairs of respawning vests */
  readonly armorPairs?: number;
  /** weapon ids bots pick from in this mode */
  readonly botWeapons?: string[];
  scores: [number, number];
  /** small captions under the two score boxes (Showdown: your duo / duos left) */
  readonly scoreLabels?: [string, string];
  /** shown as the HUD timer */
  timeLeft: number;
  init(g: Game): void;
  onKill(g: Game, by: Actor | null, victim: Actor): void;
  update(g: Game, dt: number): void;
  readonly over: boolean;
  /** 0 = blue, 1 = red, -1 = draw */
  winner(): -1 | 0 | 1;
  /** where idle bots should head; null = default roaming */
  botGoal(g: Game, a: Actor): THREE.Vector3 | null;
  canRespawn(g: Game, a: Actor): boolean;
  /** objective a bot keeps moving to even while fighting (e.g. flag carrier) */
  botUrgent?(g: Game, a: Actor): THREE.Vector3 | null;
  /** replaces the score bar with a task list (campaign) */
  objectives?(g: Game): ObjectiveLine[] | null;
  onPickup?(g: Game, a: Actor, p: Pickup): void;
  allMoney?(): boolean;
  /** [blue, red] team sizes, overrides the default 3 vs 3 */
  readonly teamSizes?: [number, number];
  /** runs right after a bot thinks (Showdown: shoot power boxes) */
  botAssist?(g: Game, a: Actor): void;
  /** Showdown: where your duo finished (1 = winner) */
  placement?(): number;
  /** friends match: extra state the host sends (flags, zone owner) */
  netWrite?(g: Game): unknown;
  /** friends match: a friend's device takes over that state */
  netRead?(g: Game, s: unknown): void;
  /** friends match: per-frame visuals on a friend's device (mode.update does not run there) */
  netAnimate?(g: Game): void;
}

const compare = (s: [number, number]): -1 | 0 | 1 => (s[0] === s[1] ? -1 : s[0] > s[1] ? 0 : 1);

function pointInCircle(g: Game, c: THREE.Vector3, r: number): THREE.Vector3 {
  return g.map.randomOpen((p) => Math.hypot(p.x - c.x, p.z - c.z) < r);
}

/** Spawn point of a team closest to the map's horizontal middle. */
function baseOf(g: Game, team: 0 | 1): THREE.Vector3 {
  const mid = g.map.worldH / 2;
  return [...g.map.spawns[team]].sort((a, b) => Math.abs(a.z - mid) - Math.abs(b.z - mid))[0].clone();
}

function groundRing(color: number, r: number, opacity = 0.9): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.RingGeometry(r - 0.3, r, 40),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

// ------------------------------------------------------------------ TDM

class TeamDeathmatch implements GameMode {
  readonly armorPairs = 1;
  readonly botWeapons = ['rifle', 'smg', 'shotgun', 'crossbow', 'minigun', 'sniper', 'pistol', 'rocket'];
  readonly name = 'Team Deathmatch';
  readonly limit = 15;
  readonly goalText = `First team to ${this.limit} kills`;
  readonly healthPairs = 3;
  scores: [number, number] = [0, 0];
  timeLeft = 240;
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
  canRespawn(): boolean {
    return true;
  }
}

// ------------------------------------------------------------------ Capture the flag

interface Flag {
  team: 0 | 1;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  carrier: Actor | null;
  atHome: boolean;
  droppedAt: number;
  mesh: THREE.Group;
}

class CaptureFlag implements GameMode {
  readonly armorPairs = 1;
  readonly botWeapons = ['rifle', 'sniper', 'smg', 'crossbow', 'rocket', 'water'];
  readonly name = 'Capture the Flag';
  readonly limit = 3;
  readonly goalText = `Bring the red flag to your base · ${this.limit} captures`;
  readonly healthPairs = 3;
  scores: [number, number] = [0, 0];
  timeLeft = 360;
  private flags: Flag[] = [];
  private roles = new Map<Actor, 'attack' | 'defend'>();

  init(g: Game): void {
    for (const team of [0, 1] as const) {
      const home = baseOf(g, team);
      home.x += team === 0 ? 3 : -3;
      const color = team === 0 ? 0x3b82f6 : 0xef4444;
      const mesh = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.2, 0.22), toon({ color: 0xffffff }));
      pole.position.y = 1.6;
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), toon({ color: 0xffd23f }));
      top.position.y = 3.3;
      // thick cloth so it reads well from the top-down camera
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 0.7), toon({ color, emissive: color, emissiveIntensity: 0.3 }));
      cloth.position.set(0.86, 2.6, 0);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.25, 12), toon({ color }));
      base.position.y = 0.12;
      for (const m of [pole, top, cloth]) m.castShadow = true;
      mesh.add(pole, top, cloth, base);
      mesh.userData.cloth = cloth;
      g.scene.add(mesh);
      const pad = groundRing(color, 1.5);
      pad.position.set(home.x, 0.05, home.z);
      g.scene.add(pad);
      this.flags.push({ team, home, pos: home.clone(), carrier: null, atHome: true, droppedAt: 0, mesh });
    }
    const n = [0, 0];
    for (const a of g.actors) if (!a.isPlayer) this.roles.set(a, n[a.team]++ % 2 === 0 ? 'attack' : 'defend');
  }

  private resetFlag(f: Flag): void {
    f.carrier = null;
    f.atHome = true;
    f.pos.copy(f.home);
  }

  onKill(): void {}

  update(g: Game, dt: number): void {
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    for (const f of this.flags) {
      const own = this.flags[f.team];
      if (f.carrier) {
        const c = f.carrier;
        if (!c.alive) {
          f.carrier = null;
          f.droppedAt = g.time;
          if (c.team === 0 || f.team === 0) g.announce('Flag dropped!', '', 'chime');
        } else {
          f.pos.copy(c.pos);
          const ownFlag = this.flags[c.team];
          if (ownFlag.atHome && c.pos.distanceTo(ownFlag.home) < 2.4) {
            this.scores[c.team]++;
            g.creditCapture(c);
            this.resetFlag(f);
            g.announce(c.team === 0 ? 'CAPTURED!' : 'Red captured!', `${this.scores[0]} : ${this.scores[1]}`, c.team === 0 ? 'capture' : 'lost');
          }
        }
      } else {
        for (const a of g.actors) {
          if (!a.alive || a.pos.distanceTo(f.pos) > 1.4) continue;
          if (a.team !== f.team) {
            f.carrier = a;
            f.atHome = false;
            if (a.human) g.announceFor(a, 'You have the flag!', 'Bring it to your base', 'grab');
            else if (f.team === 0) g.announce('Your flag was stolen!', 'Get it back', 'stolen');
            break;
          } else if (!f.atHome) {
            this.resetFlag(f);
            if (a.team === 0) g.announce('Flag returned!', '', 'return');
            break;
          }
        }
        if (!f.atHome && !f.carrier && g.time - f.droppedAt > 20) this.resetFlag(f);
      }
      void own;
    }
    this.netAnimate(g);
  }

  netAnimate(g: Game): void {
    for (const f of this.flags) {
      if (f.carrier) f.pos.copy(f.carrier.pos);
      const y = f.carrier ? 1.2 : 0;
      f.mesh.position.set(f.pos.x + (f.carrier ? -0.3 : 0), y, f.pos.z);
      (f.mesh.userData.cloth as THREE.Mesh).rotation.y = Math.sin(g.time * 4 + f.team) * 0.25;
    }
  }

  netWrite(g: Game): unknown {
    return this.flags.map((f) => [Math.round(f.pos.x * 100) / 100, Math.round(f.pos.z * 100) / 100, f.carrier ? g.actors.indexOf(f.carrier) : -1, f.atHome ? 1 : 0]);
  }

  netRead(g: Game, s: unknown): void {
    (s as number[][]).forEach(([x, z, c, home], i) => {
      const f = this.flags[i];
      if (!f) return;
      f.carrier = c >= 0 ? g.actors[c] ?? null : null;
      f.atHome = home === 1;
      if (!f.carrier) f.pos.set(x, 0, z);
    });
  }

  get over(): boolean {
    return this.scores[0] >= this.limit || this.scores[1] >= this.limit || this.timeLeft <= 0;
  }

  winner() {
    return compare(this.scores);
  }

  botUrgent(_g: Game, a: Actor): THREE.Vector3 | null {
    const enemy = this.flags[1 - a.team];
    const own = this.flags[a.team];
    if (enemy.carrier === a) return own.home;
    if (own.carrier) return own.carrier.pos;
    if (!own.atHome) return own.pos;
    if (this.roles.get(a) === 'attack' && !enemy.carrier) return enemy.pos;
    return null;
  }

  botGoal(g: Game, a: Actor): THREE.Vector3 | null {
    const enemy = this.flags[1 - a.team];
    const own = this.flags[a.team];
    if (enemy.carrier === a) return own.home.clone();
    if (own.carrier) return own.carrier.pos.clone();
    if (!own.atHome) return own.pos.clone();
    if (this.roles.get(a) === 'attack') return enemy.carrier ? enemy.carrier.pos.clone() : enemy.pos.clone();
    return pointInCircle(g, own.home, 7);
  }

  canRespawn(): boolean {
    return true;
  }
}

// ------------------------------------------------------------------ Zone control

class ZoneControl implements GameMode {
  readonly armorPairs = 1;
  readonly botWeapons = ['shotgun', 'smg', 'minigun', 'water', 'rocket', 'rifle'];
  readonly name = 'Zone Control';
  readonly limit = 100;
  readonly goalText = `Hold the zone · ${this.limit} points win`;
  readonly healthPairs = 3;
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
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false }),
    );
    this.ring = groundRing(0xffffff, this.radius);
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
    this.color = holder === 0 ? 0x4f93ff : holder === 1 ? 0xff5a5a : contested ? 0xffd23f : 0xffffff;
    this.netAnimate(g);
    this.acc += dt;
    while (this.acc >= 0.5) {
      this.acc -= 0.5;
      if (holder === 0 || holder === 1) this.scores[holder]++;
    }
  }

  private color = 0xffffff;

  netAnimate(g: Game): void {
    (this.disc.material as THREE.MeshBasicMaterial).color.setHex(this.color);
    (this.ring.material as THREE.MeshBasicMaterial).color.setHex(this.color);
    this.ring.scale.setScalar(1 + Math.sin(g.time * 4) * 0.02);
  }

  netWrite(): unknown {
    return this.color;
  }

  netRead(_g: Game, s: unknown): void {
    this.color = s as number;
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

  canRespawn(): boolean {
    return true;
  }
}

// ------------------------------------------------------------------ Gun ladder

const LADDER = ['minigun', 'rifle', 'shotgun', 'crossbow', 'sniper', 'pistol'];
const KILLS_PER_STEP = 2;

class GunLadder implements GameMode {
  readonly name = 'Gun Game';
  readonly goalText = `New weapon every ${KILLS_PER_STEP} kills · master the pistol to win`;
  readonly healthPairs = 3;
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
    if (by.human) g.announceFor(by, 'New weapon!', `${def.name} · tier ${st.lvl + 1}/${LADDER.length}`);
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

  canRespawn(): boolean {
    return true;
  }
}

// ------------------------------------------------------------------ Clash

/** one gun per round, the same for everyone */
const YARD_GUNS = ['battle', 'rifle', 'sniper', 'autoshot', 'smg', 'revolver', 'burstrifle', 'shotgun', 'marksman', 'double', 'stinger', 'drum'];
const ROUND_TIME = 75;
const PREP_TIME = 3;
const POST_TIME = 3;
const MAX_ROUNDS = 11;
type Phase = 'prep' | 'fight' | 'post';

/**
 * 1v1, 2v2 or 3v3 in rounds, no respawns: wipe the other team to win the round, first to 5.
 * Every round the arena is built anew (containers, walls, crates in the map's style) and
 * both teams get the same random gun.
 */
class Clash implements GameMode {
  readonly name = 'Clash';
  readonly teamSizes: [number, number];
  readonly healthPairs = 0;
  readonly armorPairs = 0;
  readonly target = 5;
  scores: [number, number] = [0, 0];
  timeLeft = ROUND_TIME;
  round = 0;
  phase: Phase = 'prep';
  private phaseT = 0;
  private seed = 0;
  private layoutSeed = -1;
  private guns: string[] = [];
  private gunName = '';
  private roundWinner: -1 | 0 | 1 = -1;
  private lastCount = 0;
  private roundPickups: Pickup[] = [];

  constructor(size = 2) {
    const n = Math.min(3, Math.max(1, size));
    this.teamSizes = [n, n];
  }

  get goalText(): string {
    return `Round ${this.round} · ${this.gunName} round · first to ${this.target}`;
  }

  init(g: Game): void {
    // seeded in a friends match, so a friend's device starts with the same yard and gun
    this.seed = (Math.random() * 2 ** 31) | 0;
    this.guns = [...YARD_GUNS].sort(() => Math.random() - 0.5);
    this.startRound(g, true);
  }

  private startRound(g: Game, first = false): void {
    this.round++;
    this.phase = 'prep';
    this.phaseT = first ? PREP_TIME + 1 : PREP_TIME;
    this.timeLeft = ROUND_TIME;
    this.applyLayout(g, (this.seed + this.round * 7919) >>> 0);
    const def = weaponById(this.guns[(this.round - 1) % this.guns.length]);
    this.gunName = def.name;
    for (const a of g.actors) g.setWeapon(a, def, 1);
    g.respawnAll();
    for (const a of g.actors) a.grenades = 1;
    g.frozen = true;
    this.lastCount = 0;
  }

  /** Same seed, same arena and pickups on every device (pickups keep their list order). */
  private applyLayout(g: Game, seed: number): void {
    if (seed === this.layoutSeed) return;
    this.layoutSeed = seed;
    g.setLayout(generateArena(g.map, seed));
    for (const p of this.roundPickups) {
      p.active = false;
      p.respawn = 0;
      p.mesh.visible = false;
    }
    this.roundPickups = arenaPickups(g.map, seed).map((p) => {
      const pk = g.addPickup(p.kind, p.pos, 0, p.kind === 'health' ? 50 : 0);
      pk.spawnT = g.time + 0.8;
      return pk;
    });
  }

  onKill(): void {}

  update(g: Game, dt: number): void {
    this.phaseT -= dt;
    if (this.phase === 'prep') {
      // 3, 2, 1 ... while the containers land
      const n = Math.ceil(this.phaseT);
      if (n !== this.lastCount && n > 0 && n <= 3) {
        this.lastCount = n;
        g.announce(String(n), `Round ${this.round} · ${this.gunName} round`, 'none');
      }
      if (this.phaseT <= 0) {
        this.phase = 'fight';
        g.frozen = false;
        g.announce('Fight!', `${this.gunName} round`, 'chime');
      }
      return;
    }
    if (this.phase === 'post') {
      if (this.phaseT <= 0 && !this.over) this.startRound(g);
      return;
    }
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    const alive = [0, 1].map((t) => g.actors.filter((a) => a.team === t && a.alive));
    if (alive[0].length && alive[1].length && this.timeLeft > 0) return;
    let w: -1 | 0 | 1;
    if (!alive[0].length || !alive[1].length) w = alive[0].length ? 0 : alive[1].length ? 1 : -1;
    else {
      // time is up: more fighters standing wins, then more health left
      const hp = alive.map((l) => l.reduce((s, a) => s + a.hp, 0));
      w = alive[0].length !== alive[1].length ? (alive[0].length > alive[1].length ? 0 : 1) : hp[0] === hp[1] ? -1 : hp[0] > hp[1] ? 0 : 1;
    }
    this.endRound(g, w);
  }

  private endRound(g: Game, w: -1 | 0 | 1): void {
    this.roundWinner = w;
    if (w !== -1) this.scores[w]++;
    this.phase = 'post';
    this.phaseT = POST_TIME;
    if (this.over) return;
    const score = `${this.scores[0]} : ${this.scores[1]}`;
    if (w === 0) g.announce('Round won!', score, 'capture');
    else if (w === 1) g.announce('Round lost', score, 'lost');
    else g.announce('Draw', score, 'none');
  }

  get over(): boolean {
    return this.scores[0] >= this.target || this.scores[1] >= this.target ||
      (this.round >= MAX_ROUNDS && this.phase === 'post');
  }

  winner() {
    return compare(this.scores);
  }

  botGoal(): THREE.Vector3 | null {
    return null;
  }

  /** dead stays dead until the next round */
  canRespawn(): boolean {
    return false;
  }

  netWrite(): unknown {
    return [this.round, this.layoutSeed, ['prep', 'fight', 'post'].indexOf(this.phase), this.roundWinner];
  }

  netRead(g: Game, s: unknown): void {
    const [round, seed, phase] = s as [number, number, number, number];
    this.round = round;
    this.applyLayout(g, seed);
    this.phase = (['prep', 'fight', 'post'] as const)[phase] ?? 'fight';
    g.frozen = this.phase === 'prep';
    this.gunName = g.player.weapon.def.name;
  }
}

// ------------------------------------------------------------------ Last block

export const SHOWDOWN_SQUADS = 5;
const SQUADS = SHOWDOWN_SQUADS;
const SQUAD_NAMES = ['Your duo', 'Duo Bolt', 'Duo Brick', 'Duo Pixel', 'Duo Voxel'];

/** Showdown: 5 duos (one per corner, one in the middle), smash power boxes for cubes, poison gas closes in. */
class Showdown implements GameMode {
  readonly armorPairs = 1;
  readonly name = 'Showdown';
  readonly teamSizes: [number, number] = [2, (SQUADS - 1) * 2];
  readonly healthPairs = 2;
  readonly scoreLabels: [string, string] = ['Your duo', 'Duos left'];
  scores: [number, number] = [2, SQUADS];
  timeLeft = 210;
  radius = 40;
  private elapsed = 0;
  private center = new THREE.Vector3();
  private startR = 40;
  private gas!: PoisonGas;
  private squadsAlive = SQUADS;
  private rank = 0;
  private alive = new Array(SQUADS).fill(2);
  private poisonedAt = 0;

  get goalText(): string {
    return '⚡ Power cubes make you stronger · stay out of the gas';
  }

  init(g: Game): void {
    this.center = g.map.centerPoint;
    this.startR = Math.hypot(g.map.worldW, g.map.worldH) / 2 + 2;
    this.radius = this.startR;
    let k = 0;
    for (const a of g.actors) a.squad = a.team === 0 ? 0 : 1 + Math.floor(k++ / 2);
    // like Brawl Stars: one duo in each corner and one in the middle; you get a random spot
    const cx = this.center.x, cz = this.center.z;
    const rx = g.map.worldW * 0.36, rz = g.map.worldH * 0.34;
    const starts = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].sort(() => Math.random() - 0.5)
      .map(([sx, sz]) => new THREE.Vector3(cx + sx * rx, 0, cz + sz * rz));
    for (let sq = 0; sq < SQUADS; sq++) {
      const target = starts[sq];
      const placed: THREE.Vector3[] = [];
      g.actors.filter((a) => a.squad === sq).forEach((a) => {
        // partners stand next to each other, never inside each other
        const p = g.map.nearestOpen(target, (q) => placed.every((o) => o.distanceTo(q) > 1.8 && o.distanceTo(q) < 4.5));
        placed.push(p);
        a.pos.set(p.x, 0, p.z);
        a.facing = Math.atan2(cx - p.x, cz - p.z);
        a.model.root.position.copy(a.pos);
      });
    }
    // power boxes, spread out and away from the starting spots
    const spots: THREE.Vector3[] = [];
    for (let tries = 0; tries < 600 && spots.length < 16; tries++) {
      const p = g.map.randomOpen((q) => g.actors.every((a) => a.pos.distanceTo(q) > 6) && spots.every((s) => s.distanceTo(q) > 8));
      if (spots.some((s) => s.distanceTo(p) < 8)) continue;
      if (g.map.addPowerBox(g.scene, Math.floor(p.x / TILE), Math.floor(p.z / TILE))) spots.push(p);
    }
    g.map.onPowerBoxBroken = (pos) => {
      g.addPickup('power', pos, 0, 0).spawnT = g.time;
      g.burst(pos, [0x7dff4a, 0x5b6478, 0xffffff]);
    };
    this.gas = new PoisonGas(g.scene, this.center, g.map.worldW, g.map.worldH);
  }

  onKill(g: Game, _by: Actor | null, v: Actor): void {
    // a fallen fighter drops their cubes (at least one)
    const n = Math.max(1, v.power);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2, r = n > 1 ? 1.2 : 0;
      const p = new THREE.Vector3(v.pos.x + Math.sin(ang) * r, 0, v.pos.z + Math.cos(ang) * r);
      if (g.map.solidAt(p.x, p.z)) p.copy(v.pos);
      g.addPickup('power', p, 0, 0).spawnT = g.time;
    }
    this.alive[v.squad]--;
    if (this.alive[v.squad] === 0) {
      if (v.squad === 0) this.rank = this.squadsAlive;
      this.squadsAlive--;
      if (v.squad !== 0 && this.squadsAlive > 1) g.announce(`${SQUAD_NAMES[v.squad]} is out`, `${this.squadsAlive} duos left`, 'none');
    }
  }

  update(g: Game, dt: number): void {
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    this.elapsed += dt;
    // 25 s of peace, then the gas closes in over about two minutes
    const k = Math.min(1, Math.max(0, (this.elapsed - 25) / 125));
    const eased = k * k * (3 - 2 * k);
    this.radius = this.startR + (2 - this.startR) * eased;
    this.gas.update(this.radius, g.time);
    const dps = 14 + Math.max(0, this.elapsed - 60) * 0.2;
    let playerIn = false;
    for (const a of g.actors) {
      if (!a.alive) continue;
      if (Math.hypot(a.pos.x - this.center.x, a.pos.z - this.center.z) > this.radius) {
        g.envDamage(a, dps * dt, 'Poison');
        if (a.isPlayer) playerIn = true;
      }
    }
    g.setPoisoned(playerIn);
    if (playerIn && g.time > this.poisonedAt) this.poisonedAt = g.time + 1;
    const mine = g.actors.filter((a) => a.squad === 0 && a.alive).length;
    this.scores = [mine, this.squadsAlive];
    if (this.squadsAlive === 1 && this.alive[0] > 0) this.rank = 1;
  }

  get over(): boolean {
    return this.squadsAlive <= 1 || this.alive[0] === 0;
  }

  winner() {
    if (this.alive[0] > 0 && this.squadsAlive <= 1) return 0 as const;
    return this.alive[0] === 0 ? (1 as const) : (-1 as const);
  }

  placement(): number {
    return this.rank || this.squadsAlive;
  }

  botGoal(g: Game, a: Actor): THREE.Vector3 | null {
    const safe = (p: THREE.Vector3, m = 0.8) => Math.hypot(p.x - this.center.x, p.z - this.center.z) < this.radius * m;
    // cubes first, then boxes, always inside the safe area
    const cube = g.nearestPickup('power', a.pos);
    if (cube && cube.distanceTo(a.pos) < 22 && safe(cube)) return cube.clone();
    let best: THREE.Vector3 | null = null, bd = 26;
    for (const b of g.map.powerBoxes.values()) {
      const d = b.pos.distanceTo(a.pos);
      if (d < bd && safe(b.pos)) { bd = d; best = b.pos; }
    }
    if (best) {
      // stand a few steps away and shoot it
      const dir = a.pos.clone().sub(best).setY(0).normalize().multiplyScalar(4);
      return g.map.randomOpen((q) => q.distanceTo(best!.clone().add(dir)) < 3);
    }
    if (this.radius < this.startR * 0.95) return pointInCircle(g, this.center, this.radius * 0.55);
    return null;
  }

  /** Idle bots shoot the closest power box they can see. */
  botAssist(g: Game, a: Actor): void {
    if (a.brain?.busy) return;
    for (const b of g.map.powerBoxes.values()) {
      const d = Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
      if (d > Math.min(9, a.weapon.def.range - 1)) continue;
      a.facing = Math.atan2(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
      a.wantFire = true;
      return;
    }
  }

  botUrgent(g: Game, a: Actor): THREE.Vector3 | null {
    // in the gas: get out now, fight later
    if (Math.hypot(a.pos.x - this.center.x, a.pos.z - this.center.z) > this.radius - 1) return pointInCircle(g, this.center, this.radius * 0.5);
    return null;
  }

  canRespawn(): boolean {
    return false;
  }
}

// ------------------------------------------------------------------ Campaign mission

export type Objective =
  | { type: 'collect'; count: number; label: string }
  | { type: 'eliminate'; label: string }
  | { type: 'boss'; label: string }
  | { type: 'survive'; seconds: number; label: string }
  | { type: 'reach'; label: string };

export interface MissionSpec {
  guards: number;
  guardWeapons: string[];
  waves?: { every: number; size: number };
  boss?: { hp: number; weapon: string };
  objectives: Objective[];
  moneyPickups: number;
  healthPacks: number;
  vests?: number;
  lives: number;
}

class MissionMode implements GameMode {
  readonly name = 'Mission';
  readonly goalText = '';
  readonly healthPairs = 0;
  scores: [number, number] = [0, 0];
  timeLeft = 0;
  private step = 0;
  private collected = 0;
  private moneyGot = 0;
  private lives: number;
  private done = false;
  private failed = false;
  private survived = 0;
  private waveAt = 0;
  private posts = new Map<Actor, THREE.Vector3>();
  private hunters = new Set<Actor>();
  private boss: Actor | null = null;
  private extraction = new THREE.Vector3();
  private beacon = new THREE.Group();

  constructor(private spec: MissionSpec) {
    this.lives = spec.lives;
  }

  init(g: Game): void {
    const W = g.map.worldW;
    const start = g.player.pos.clone();
    const away = (min: number) => (p: THREE.Vector3) => p.x > W * 0.3 && p.distanceTo(start) > min;
    for (let i = 0; i < this.spec.guards; i++) {
      const pos = g.map.randomOpen(away(16));
      const a = g.spawnBot(1, pos, this.spec.guardWeapons[i % this.spec.guardWeapons.length]);
      this.posts.set(a, pos);
    }
    if (this.spec.boss) {
      const pos = baseOf(g, 1);
      this.boss = g.spawnBot(1, pos, this.spec.boss.weapon, { hp: this.spec.boss.hp, scale: 1.45, name: 'Boss Blockhead', look: { ...randomLook(), costume: 'pirate' } });
      this.posts.set(this.boss, pos);
    }
    const spaced = (min: number, filter: (p: THREE.Vector3) => boolean) =>
      g.map.randomOpen((p) => filter(p) && g.pickups.every((q) => q.pos.distanceTo(p) > min));
    const intel = this.spec.objectives.find((o) => o.type === 'collect');
    if (intel && intel.type === 'collect') {
      for (let i = 0; i < intel.count; i++) g.addPickup('intel', spaced(10, away(14)));
    }
    for (let i = 0; i < this.spec.moneyPickups; i++) g.addPickup('money', spaced(5, (p) => p.distanceTo(start) > 6), 0, 25);
    for (let i = 0; i < this.spec.healthPacks; i++) g.addPickup('health', spaced(8, (p) => p.distanceTo(start) > 10), 0, 50);
    for (let i = 0; i < (this.spec.vests ?? 1); i++) g.addPickup('armor', spaced(8, (p) => p.distanceTo(start) > 12), 0, 50);
    g.addPickup('grenade', spaced(8, (p) => p.distanceTo(start) > 8), 0, 0);
    g.addPickup('shield', spaced(8, (p) => p.distanceTo(start) > 14), 0, 0);

    this.extraction = baseOf(g, 1);
    const ring = groundRing(0x5fe08a, 2.5);
    ring.position.y = 0.06;
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(2.4, 2.4, 14, 32, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x5fe08a, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
    );
    pillar.position.y = 7;
    this.beacon.add(ring, pillar);
    this.beacon.position.set(this.extraction.x, 0, this.extraction.z);
    this.beacon.visible = false;
    g.scene.add(this.beacon);
  }

  private get current(): Objective | undefined {
    return this.spec.objectives[this.step];
  }

  private advance(g: Game): void {
    this.step++;
    const next = this.current;
    if (!next) {
      this.done = true;
      return;
    }
    g.announce('Objective complete!', next.label);
    if (next.type === 'survive') this.waveAt = g.time + 2;
  }

  onKill(_g: Game, _by: Actor | null, victim: Actor): void {
    if (victim.isPlayer) {
      this.lives--;
      if (this.lives <= 0) this.failed = true;
    }
  }

  onPickup(_g: Game, _a: Actor, p: Pickup): void {
    if (p.kind === 'intel') this.collected++;
    if (p.kind === 'money') this.moneyGot++;
  }

  allMoney(): boolean {
    return this.moneyGot >= this.spec.moneyPickups;
  }

  update(g: Game, dt: number): void {
    this.timeLeft += dt;
    const o = this.current;
    this.beacon.visible = o?.type === 'reach';
    if (this.beacon.visible) this.beacon.rotation.y += dt;
    if (!o || this.failed) return;
    const reds = g.actors.filter((a) => a.team === 1);
    switch (o.type) {
      case 'collect':
        if (this.collected >= o.count) this.advance(g);
        break;
      case 'eliminate':
        if (reds.every((a) => !a.alive)) this.advance(g);
        break;
      case 'boss':
        if (this.boss && !this.boss.alive) this.advance(g);
        break;
      case 'survive':
        this.survived += dt;
        if (g.time > this.waveAt) {
          this.waveAt = g.time + (this.spec.waves?.every ?? 15);
          const size = this.spec.waves?.size ?? 3;
          for (let i = 0; i < size; i++) {
            const s = g.map.spawns[1][(Math.random() * g.map.spawns[1].length) | 0];
            const a = g.spawnBot(1, s, this.spec.guardWeapons[i % this.spec.guardWeapons.length]);
            this.hunters.add(a);
          }
        }
        if (this.survived >= o.seconds) this.advance(g);
        break;
      case 'reach':
        if (g.player.alive && g.player.pos.distanceTo(this.extraction) < 2.6) this.advance(g);
        break;
    }
  }

  get over(): boolean {
    return this.done || this.failed;
  }

  winner(): -1 | 0 | 1 {
    return this.done ? 0 : 1;
  }

  botGoal(g: Game, a: Actor): THREE.Vector3 | null {
    if (this.hunters.has(a) && g.player.alive) return g.player.pos.clone();
    const post = this.posts.get(a);
    return post ? pointInCircle(g, post, 6) : null;
  }

  canRespawn(_g: Game, a: Actor): boolean {
    return a.isPlayer && this.lives > 0 && !this.done;
  }

  objectives(g: Game): ObjectiveLine[] {
    const lines = this.spec.objectives.map((o, i) => {
      let text = o.label;
      if (i === this.step) {
        if (o.type === 'collect') text += ` (${this.collected}/${o.count})`;
        if (o.type === 'eliminate') {
          const reds = g.actors.filter((a) => a.team === 1);
          text += ` (${reds.filter((a) => !a.alive).length}/${reds.length})`;
        }
        if (o.type === 'survive') text += ` (${Math.max(0, Math.ceil(o.seconds - this.survived))} s)`;
      }
      return { text, done: i < this.step, active: i === this.step };
    });
    lines.push({ text: `Lives: ${'❤'.repeat(Math.max(0, this.lives))}`, done: false, active: false });
    return lines;
  }
}

// ------------------------------------------------------------------ Shooting range

class ShootingRange implements GameMode {
  readonly name = 'Shooting Range';
  readonly goalText = '';
  readonly healthPairs = 0;
  scores: [number, number] = [0, 0];
  timeLeft = 0;
  private hits = 0;
  private dmg = 0;
  private kills = 0;
  private dummies: Actor[] = [];
  private lastHp = new Map<Actor, number>();

  init(g: Game): void {
    g.map.spawns[1].forEach((p, i) => {
      const a = g.spawnBot(1, p, 'pistol', { dummy: true, name: i % 2 ? 'Target' : 'Dummy' });
      a.facing = -Math.PI / 2;
      this.dummies.push(a);
      this.lastHp.set(a, a.hp);
    });
  }

  onKill(_g: Game, by: Actor | null): void {
    if (by?.isPlayer) this.kills++;
  }

  update(g: Game, dt: number): void {
    this.timeLeft += dt;
    this.dummies.forEach((a, i) => {
      // every second target strafes so you can practise leading shots
      a.move.set(0, i % 2 ? Math.sin(g.time * 1.4 + i) * 0.6 : 0);
      a.facing = -Math.PI / 2;
      const before = this.lastHp.get(a) ?? a.maxHp;
      if (a.alive && a.hp < before) {
        this.hits++;
        this.dmg += before - a.hp;
      }
      if (!a.alive && before > 0) {
        this.hits++;
        this.dmg += before;
      }
      this.lastHp.set(a, a.alive ? a.hp : 0);
      if (a.alive && before === 0) this.lastHp.set(a, a.hp);
    });
  }

  readonly over = false;
  winner(): -1 | 0 | 1 { return 0; }
  botGoal(): THREE.Vector3 | null { return null; }
  canRespawn(): boolean { return true; }

  objectives(): ObjectiveLine[] {
    return [
      { text: 'Shooting range · ❚❚ to leave', done: false, active: true },
      { text: `Hits: ${this.hits}`, done: false, active: false },
      { text: `Damage: ${Math.round(this.dmg)}`, done: false, active: false },
      { text: `Eliminated: ${this.kills}`, done: false, active: false },
    ];
  }
}

export function createMode(id: string, mission?: unknown, size?: number): GameMode {
  switch (id) {
    case 'range': return new ShootingRange();
    case 'flag': return new CaptureFlag();
    case 'zone': return new ZoneControl();
    case 'ladder': return new GunLadder();
    case 'last': return new Showdown();
    case 'yard': return new Clash(size);
    case 'mission': return new MissionMode(mission as MissionSpec);
    default: return new TeamDeathmatch();
  }
}
