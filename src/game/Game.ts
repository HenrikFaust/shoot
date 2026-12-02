import * as THREE from 'three';
import { toon } from './toon';
import { GameMap } from './map';
import { Actor, GUN_Y, RADIUS, TEAM_COLORS } from './actor';
import { BotBrain, DIFFICULTIES, Difficulty, angleDiff } from './bot';
import { Effects } from './effects';
import { Input } from './input';
import { Sfx } from './audio';
import { Hud } from '../ui/hud';
import { GameMode, createMode } from './modes';
import { WEAPONS, WeaponDef, WeaponState, weaponById } from './weapons';
import { mapById } from './maps';
import { Pickup, PickupKind, animatePickup, buildPickupMesh, showRespawn } from './pickups';
import { Minimap } from '../ui/minimap';
import type { Look } from './looks';
import { Vfx } from './vfx';

export interface MatchOptions {
  mode: string;
  map: string;
  difficulty: string;
  weapon: string;
  /** campaign upgrades; quick play uses the defaults */
  weaponLevel?: number;
  maxHp?: number;
  speedMul?: number;
  /** show money popups (campaign only) */
  campaign?: boolean;
  /** team sizes (default 5 vs 5) */
  blue?: number;
  red?: number;
  /** extra data for the mission mode */
  mission?: unknown;
  settings?: GameSettings;
  /** the player's wardrobe look */
  look?: Look;
  /** weapon id -> pass skin id for the player */
  weaponSkins?: Record<string, string>;
}

export interface GameSettings {
  shake: boolean;
  damageNumbers: boolean;
  minimap: boolean;
  shadows: boolean;
  /** 0 = off, 1 = strong (touch aiming) */
  aimAssist?: number;
  vibrate?: boolean;
}

const STREAK_NAMES: Record<number, string> = { 3: 'KILLING SPREE', 5: 'UNSTOPPABLE', 8: 'RAMPAGE', 12: 'LEGENDARY' };
const MULTI_NAMES = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'MEGA KILL'];

export interface MatchResult {
  winner: -1 | 0 | 1;
  scores: [number, number];
  kills: number;
  deaths: number;
  /** money from kills and pickups (campaign only) */
  money: number;
  time: number;
  allMoney: boolean;
  stats: PlayerStats;
}

export interface PlayerStats {
  crits: number;
  supers: number;
  pickups: number;
  grenadeKills: number;
  captures: number;
}

const BASE_SPEED = 7;
const TEAM_SIZE = 3;
const RESPAWN_TIME = 5;
export const MONEY_PER_KILL = 10;
const BOT_NAMES = [
  'Blocky', 'Pixel', 'Clunk', 'Voxel', 'Brick', 'Byte', 'Pebble', 'Rusty', 'Zappy', 'Cubo',
  'Noob42', 'Tetra', 'Bolt', 'Nugget', 'Turbo', 'Boomer', 'Chunk', 'Cuboid',
];

interface Projectile {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
  life: number;
  owner: Actor;
  damage: number;
  color: number;
  def: WeaponDef;
  /** enemies a piercing bolt already went through */
  hit?: Set<Actor>;
}

interface Grenade {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  owner: Actor;
  radius: number;
  dmg: number;
  /** split into bomblets after the main blast (rifle super) */
  cluster?: boolean;
  /** red circle where it will land, so you can get out of the way */
  warn: THREE.Mesh;
}

/** flight time of a thrown grenade: long enough to react to the warning circle */
const GRENADE_FLIGHT = 0.95;

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.5, 250);
  readonly map: GameMap;
  readonly actors: Actor[] = [];
  readonly player: Actor;
  readonly mode: GameMode;
  time = 0;
  paused = false;

  private fx: Effects;
  private difficulty: Difficulty;
  private projectiles: Projectile[] = [];
  private projPool: THREE.Mesh[] = [];
  private projGeo = new THREE.BoxGeometry(0.14, 0.14, 1.1);
  private projMats = new Map<number, THREE.MeshBasicMaterial>();
  private playerRing: THREE.Mesh;
  private shake = 0;
  private timeScale = 1;
  private endTimer = -1;
  private finished = false;
  private money = 0;
  private campaign: boolean;
  private envHurtAt = 0;
  private stepT = 0;
  private aimPoint = new THREE.Vector3();
  /** what the player did this match, for quests and the pass */
  readonly stats: PlayerStats = { crits: 0, supers: 0, pickups: 0, grenadeKills: 0, captures: 0 };
  private exploding = false;
  private skins: Record<string, string> = {};
  private settings: GameSettings = { shake: true, damageNumbers: true, minimap: true, shadows: true };
  private sun!: THREE.DirectionalLight;
  private minimap: Minimap | null = null;
  private vfx: Vfx;
  private grenades: Grenade[] = [];
  private beams: { mesh: THREE.Mesh; t: number }[] = [];
  /** delayed actions (second volleys of supers, bomblets) */
  private later: { at: number; fn: () => void }[] = [];
  /** set by main.ts to draw through the post-processing chain */
  renderFn: ((scene: THREE.Scene, cam: THREE.Camera, dt: number) => void) | null = null;
  private streak = 0;
  private multi = 0;
  private multiAt = 0;
  /** brief freeze-frame on kills */
  private hitstop = 0;
  readonly pickups: Pickup[] = [];
  readonly difficultyId: string;
  private camTarget = new THREE.Vector3();
  private raycaster = new THREE.Raycaster();
  private aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GUN_Y);
  private v3 = new THREE.Vector3();
  private v2 = new THREE.Vector2();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private input: Input,
    private hud: Hud,
    private sfx: Sfx,
    opts: MatchOptions,
    private onEnd: (r: MatchResult) => void,
  ) {
    this.difficulty = DIFFICULTIES.find((d) => d.id === opts.difficulty) ?? DIFFICULTIES[1];
    this.campaign = !!opts.campaign;
    this.map = new GameMap(mapById(opts.map));
    this.mode = createMode(opts.mode, opts.mission);
    if (opts.settings) this.settings = { ...opts.settings };
    this.difficultyId = this.difficulty.id;
    this.setupScene();
    this.fx = new Effects(this.scene);
    this.vfx = new Vfx(this.scene);

    const names = shuffle([...BOT_NAMES]);
    const sizes = [opts.blue ?? TEAM_SIZE, opts.red ?? TEAM_SIZE];
    for (let team = 0; team < 2; team++) {
      for (let i = 0; i < sizes[team]; i++) {
        const isPlayer = team === 0 && i === 0;
        // every bot gets its own weapon, drawn from what suits the mode
        const pool = this.mode.botWeapons ?? WEAPONS.map((w) => w.id);
        const def = isPlayer ? weaponById(opts.weapon) : weaponById(pool[(i + team * 2) % pool.length]);
        const a = new Actor(isPlayer ? 'You' : names.pop()!, team as 0 | 1, isPlayer, def, isPlayer ? opts.weaponLevel ?? 1 : 1, isPlayer ? opts.look : undefined);
        if (isPlayer) {
          a.maxHp = opts.maxHp ?? 100;
          a.speedMul = opts.speedMul ?? 1;
        } else {
          a.brain = new BotBrain(a, this.difficulty);
        }
        this.actors.push(a);
        this.scene.add(a.model.root, a.hpBar.root);
      }
    }
    this.player = this.actors[0];
    this.skins = opts.weaponSkins ?? {};
    this.player.model.setWeapon(this.player.weapon.def, this.skins[this.player.weapon.def.id]);
    for (const a of this.actors) this.respawn(a, true);
    this.mode.init(this);
    this.placeHealthPacks(this.mode.healthPairs);
    this.placeArmor(this.mode.armorPairs ?? 0);
    if (this.mode.healthPairs > 0) this.placeExtras();

    this.playerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.95, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85 }),
    );
    this.playerRing.rotation.x = -Math.PI / 2;
    this.scene.add(this.playerRing);

    this.camTarget.copy(this.player.pos);
    this.hud.reset();
    this.hud.setWeapon(this.player.weapon.def.name);
    this.hud.banner(this.mode.name, this.mode.goalText, 2.2);
    this.minimap = new Minimap(this.hud.minimapCanvas, this);
    this.hud.showMinimap(this.settings.minimap);
  }

  private setupScene(): void {
    const s = this.scene;
    const sky = this.map.def.theme.sky;
    s.background = new THREE.Color(sky);
    s.fog = new THREE.Fog(sky, 60, 140);
    s.add(new THREE.HemisphereLight(0xffffff, 0x8a7f70, 1.9));
    const sun = new THREE.DirectionalLight(0xfff4e0, 2.2);
    const cx = this.map.worldW / 2, cz = this.map.worldH / 2;
    sun.position.set(cx - 22, 45, cz + 28);
    sun.target.position.set(cx, 0, cz);
    sun.castShadow = this.settings.shadows;
    this.sun = sun;
    const size = this.input.isTouch ? 1024 : 2048;
    sun.shadow.mapSize.set(size, size);
    const sc = sun.shadow.camera;
    sc.left = -48; sc.right = 48; sc.top = 42; sc.bottom = -42; sc.near = 1; sc.far = 140;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    s.add(sun, sun.target);
    this.map.build(s);
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Called once per animation frame. */
  frame(dtReal: number): void {
    dtReal = Math.min(dtReal, 0.05);
    if (!this.paused && !this.finished) {
      let dt = dtReal * this.timeScale;
      if (this.hitstop > 0) {
        this.hitstop -= dtReal;
        dt *= 0.05;
      }
      this.time += dt;
      this.update(dt, dtReal);
    }
    this.minimap?.draw();
    this.updateCamera(dtReal);
    for (const a of this.actors) a.hpBar.update(a, this.camera);
    this.hud.update(dtReal, this.camera);
    if (this.renderFn) this.renderFn(this.scene, this.camera, dtReal);
    else this.renderer.render(this.scene, this.camera);
  }

  private update(dt: number, dtReal: number): void {
    const now = this.time;
    this.handlePlayerInput(now);
    for (const a of this.actors) this.updateActor(a, dt, now);
    this.separate();
    this.updateVisibility();
    this.updateProjectiles(dt);
    this.updatePickups();
    this.map.updateBushes(this.time, dt, this.actors, this.player);
    this.map.updateCrates(this.time, dt);
    this.map.updateScenery(this.time, dt);
    this.updateGrenades(dt);
    for (let i = this.later.length - 1; i >= 0; i--) {
      if (now < this.later[i].at) continue;
      const fn = this.later[i].fn;
      this.later.splice(i, 1);
      fn();
    }
    this.fx.update(dt);
    this.vfx.update(dt);
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.t -= dt;
      b.mesh.scale.y = b.mesh.scale.x = Math.max(0.01, b.t * 2.5);
      if (b.t <= 0) { this.scene.remove(b.mesh); this.beams.splice(i, 1); }
    }

    const p = this.player;
    this.playerRing.visible = p.alive;
    this.playerRing.position.set(p.pos.x, 0.05, p.pos.z);

    if (this.endTimer < 0) {
      this.mode.update(this, dt);
      if (this.mode.over) this.startEnding();
    } else {
      this.timeScale = Math.min(1, this.timeScale + dtReal * 0.5);
      this.endTimer -= dtReal;
      if (this.endTimer <= 0) this.finish();
    }
    this.updateHud(now);
  }

  // ---------------------------------------------------------------- player

  private handlePlayerInput(now: number): void {
    const p = this.player, inp = this.input;
    p.move.copy(inp.readMove(this.v2));
    p.wantFire = false;
    if (inp.consumeReload()) p.wantReload = true;
    if (inp.consumeSuper() && p.alive) p.wantSuper = true;
    if (inp.consumeGrenade() && p.alive) p.wantGrenade = true;
    if (!p.alive || this.endTimer >= 0) {
      p.move.set(0, 0);
      inp.consumeTapFire();
      return;
    }

    if (inp.aimActive) {
      const len = inp.aimStick.length();
      if (len > 0.15) {
        p.facing = this.aimAssist(p, Math.atan2(inp.aimStick.x, inp.aimStick.y), 0.04 + 0.36 * (this.settings.aimAssist ?? 0.5));
        p.wantFire = len > 0.55;
      }
    } else if (inp.isTouch && !inp.mouseActive) {
      if (p.move.lengthSq() > 0.01) p.facing = Math.atan2(p.move.x, p.move.y);
    } else if (inp.mouseActive) {
      this.raycaster.setFromCamera(inp.mouseNdc(this.v2), this.camera);
      if (this.raycaster.ray.intersectPlane(this.aimPlane, this.v3)) {
        p.facing = Math.atan2(this.v3.x - p.pos.x, this.v3.z - p.pos.z);
        this.aimPoint.set(this.v3.x, 0, this.v3.z);
      }
      p.wantFire = inp.mouseDown;
    }

    if (inp.consumeTapFire()) {
      const t = this.nearestVisibleEnemy(p, p.weapon.def.range);
      if (t) p.facing = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
      this.tryFire(p, now);
    }
  }

  /** Snap the aim to an enemy inside a small cone (touch only). */
  private aimAssist(p: Actor, ang: number, cone: number): number {
    let best = ang, bestD = cone;
    for (const o of this.actors) {
      if (!o.alive || o.team === p.team || !o.visible[p.team]) continue;
      const dist = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
      if (dist > p.weapon.def.range) continue;
      const a = Math.atan2(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
      const d = Math.abs(angleDiff(ang, a));
      if (d < bestD && this.map.lineOfSight(p.pos.x, p.pos.z, o.pos.x, o.pos.z)) {
        best = a;
        bestD = d;
      }
    }
    return best;
  }

  private nearestVisibleEnemy(p: Actor, range: number): Actor | null {
    let best: Actor | null = null, bestD = range;
    for (const o of this.actors) {
      if (!o.alive || o.team === p.team || !o.visible[p.team]) continue;
      const dist = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
      if (dist < bestD && this.map.lineOfSight(p.pos.x, p.pos.z, o.pos.x, o.pos.z)) {
        best = o;
        bestD = dist;
      }
    }
    return best;
  }

  /** Where bots wander when they see nobody. */
  pickBotGoal(a: Actor): THREE.Vector3 {
    const fromMode = this.mode.botGoal(this, a);
    if (fromMode) return fromMode;
    const w = this.map.worldW;
    if (Math.random() < 0.7) {
      return this.map.randomOpen((p) => (a.team === 0 ? p.x > w * 0.4 : p.x < w * 0.6));
    }
    return this.map.randomOpen();
  }

  // ---------------------------------------------------------------- actors

  private updateActor(a: Actor, dt: number, now: number): void {
    if (a.weapon.update(now) && a.isPlayer) this.sfx.reloadDone();
    if (!a.alive) {
      if (now >= a.respawnAt && this.endTimer < 0 && this.mode.canRespawn(this, a)) this.respawn(a, false);
      return;
    }
    if (a.brain) a.brain.update(dt, now, this);
    a.jumpCooldown = Math.max(0, a.jumpCooldown - dt);
    if (a.jump) {
      this.updateJump(a, dt, now);
      return;
    }

    const w = a.weapon;
    const speed = BASE_SPEED * a.speedMul * (a.brain ? a.brain.d.speedMul : 1) * w.def.moveMul * (w.isReloading() ? 0.85 : 1) * (now < a.slowUntil ? 0.6 : 1);
    let mx = a.move.x, mz = a.move.y;
    const l = Math.hypot(mx, mz);
    if (l > 1) {
      mx /= l;
      mz /= l;
    }
    const k = 1 - Math.exp(-14 * dt);
    a.vel.x += (mx * speed - a.vel.x) * k;
    a.vel.z += (mz * speed - a.vel.z) * k;
    if (a.dash) {
      a.vel.set(a.dash.dx * 30, 0, a.dash.dz * 30);
      a.dash.t -= dt;
      if (a.dash.t <= 0) {
        a.dash = null;
        this.explode(a.pos, 4.4, 95, a, 0x9fc4ff, 7);
      }
    }
    a.pos.x += a.vel.x * dt;
    a.pos.z += a.vel.z * dt;
    this.map.collideCircle(a.pos, RADIUS);
    // supers: 'rapid' wears off, charged supers fire on request
    if (now > a.rapidUntil && w.rateMul !== 1) {
      w.rateMul = 1;
      w.freeAmmo = false;
    }
    if (a.wantSuper) {
      a.wantSuper = false;
      if (a.superCharge >= 1) this.useSuper(a, now);
    }
    if (a.wantGrenade) {
      a.wantGrenade = false;
      if (a.grenades > 0) this.throwGrenade(a);
    }
    if (a.shieldMesh) {
      const on = now < a.shieldUntil && a.shieldHp > 0;
      a.shieldMesh.visible = on && a.alive;
      a.shieldMesh.position.set(a.pos.x, 1.5, a.pos.z);
      a.shieldMesh.scale.setScalar(1 + Math.sin(now * 6) * 0.03);
      (a.shieldMesh.material as THREE.MeshBasicMaterial).opacity = on && a.shieldUntil - now < 1.5 ? 0.15 + 0.15 * Math.sin(now * 20) : 0.3;
    }
    let target = a.jumpCooldown <= 0 ? this.map.jumpAt(a.pos.x, a.pos.z) : null;
    // bots only take a pad when it brings them closer to where they are going
    const dest = a.brain?.destination;
    if (target && !a.isPlayer && (!dest || target.distanceTo(dest) > a.pos.distanceTo(dest) - 4)) target = null;
    if (target) {
      a.jump = { from: a.pos.clone(), to: target.clone(), t: 0, dur: 0.75 };
      this.vfx.smoke(a.pos, 0.7, 6);
      if (a.isPlayer) this.sfx.jump();
      this.fx.sparkle(a.pos, 0xffd23f);
    }

    if (a.wantReload) {
      if (w.startReload(now) && a.isPlayer) this.sfx.reload();
      a.wantReload = false;
    }
    if (w.ammo === 0 && w.startReload(now) && a.isPlayer) this.sfx.reload();
    if (a.wantFire) this.tryFire(a, now);

    a.model.root.position.copy(a.pos);
    a.model.root.rotation.y = a.facing;
    const speed01 = Math.hypot(a.vel.x, a.vel.z) / BASE_SPEED;
    a.model.reloading = w.isReloading();
    a.model.update(dt, speed01);
    if (a.isPlayer && speed01 > 0.35) {
      this.stepT -= dt * speed01;
      if (this.stepT <= 0) {
        this.stepT = 0.3;
        this.sfx.step();
      }
    }
    a.model.root.visible = now > a.invulnUntil || Math.floor(now * 14) % 2 === 0;
  }

  /** Keep characters from standing inside each other. */
  private separate(): void {
    const min = RADIUS * 2;
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.actors.length; j++) {
        const b = this.actors[j];
        if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = (min - d) / 2;
        a.pos.x -= (dx / d) * push;
        a.pos.z -= (dz / d) * push;
        b.pos.x += (dx / d) * push;
        b.pos.z += (dz / d) * push;
      }
    }
  }

  private respawn(a: Actor, initial: boolean): void {
    let best = this.map.spawns[a.team][0];
    let bestScore = -Infinity;
    for (const s of this.map.spawns[a.team]) {
      let minD = 999;
      for (const o of this.actors) {
        if (o.alive && o.team !== a.team && o !== a) minD = Math.min(minD, o.pos.distanceTo(s));
      }
      const score = minD + Math.random() * 6;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    a.pos.set(best.x + (Math.random() - 0.5) * 1.2, 0, best.z + (Math.random() - 0.5) * 1.2);
    a.vel.set(0, 0, 0);
    a.hp = a.maxHp;
    a.armor = 0;
    a.shieldUntil = 0;
    a.grenades = Math.min(a.grenades, 1);
    a.alive = true;
    a.invulnUntil = initial ? 0 : this.time + 1.5;
    a.weapon.refill();
    a.facing = a.team === 0 ? Math.PI / 2 : -Math.PI / 2;
    a.model.root.visible = true;
    a.model.root.position.copy(a.pos);
    a.model.root.rotation.y = a.facing;
    a.brain?.reset();
    if (!initial) this.fx.sparkle(a.pos, TEAM_COLORS[a.team]);
  }

  // ---------------------------------------------------------------- shooting

  private tryFire(a: Actor, now: number): void {
    const w = a.weapon;
    if (!w.canFire(now)) return;
    w.fire(now);
    a.lastShot = now;
    const def = w.def;
    const f = a.facing, sx = Math.sin(f), sz = Math.cos(f);
    const fwd = a.model.muzzleForward, side = 0.34;
    let mx = a.pos.x + sx * fwd + sz * side;
    let mz = a.pos.z + sz * fwd - sx * side;
    if (!this.map.lineOfSight(a.pos.x, a.pos.z, mx, mz)) {
      mx = a.pos.x;
      mz = a.pos.z;
    }
    const moving = Math.hypot(a.vel.x, a.vel.z) / BASE_SPEED;
    const spread = def.spread * (1 + moving * 0.6) * (now < a.rapidUntil ? 0.15 : 1);
    for (let i = 0; i < def.pellets; i++) {
      this.spawnProjectile(a, mx, mz, f + (Math.random() * 2 - 1) * spread, def, def.damage * w.dmgMul * (now < a.rapidUntil ? 1.3 : 1));
    }
    this.fx.muzzle(mx, GUN_Y, mz, f, def.color);
    a.model.kick();
    this.sfx.shot(def.pitch, this.volumeAt(a.pos), def.id);
    if (a.isPlayer) this.addShake(def.shake);
  }

  private volumeAt(pos: THREE.Vector3): number {
    const d = pos.distanceTo(this.player.pos);
    return d < 1 ? 1 : Math.max(0, 1 - d / 34) * 0.55;
  }

  private spawnProjectile(owner: Actor, x: number, z: number, ang: number, def: WeaponDef, damage: number): void {
    const mesh = this.projPool.pop() ?? new THREE.Mesh(this.projGeo);
    let mat = this.projMats.get(def.color);
    if (!mat) {
      // brighter than 1.0 so the bloom pass makes tracers glow
      mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(3) });
      this.projMats.set(def.color, mat);
    }
    mesh.material = mat;
    const sz = def.size ?? 0.14;
    mesh.scale.set(sz / 0.14, sz / 0.14, def.explode ? 0.8 : 1);
    mesh.rotation.y = ang;
    mesh.position.set(x, GUN_Y, z);
    mesh.visible = true;
    if (!mesh.parent) this.scene.add(mesh);
    this.projectiles.push({
      mesh, x, z, dx: Math.sin(ang), dz: Math.cos(ang), speed: def.speed, life: def.range,
      owner, damage, color: def.color, def, hit: def.pierce ? new Set() : undefined,
    });
  }

  private updateProjectiles(dt: number): void {
    const hitR2 = (RADIUS + 0.15) ** 2;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      let dist = p.speed * dt;
      let dead = false;
      while (dist > 0 && !dead) {
        const s = Math.min(0.35, dist);
        p.x += p.dx * s;
        p.z += p.dz * s;
        dist -= s;
        p.life -= s;
        if (this.map.solidAt(p.x, p.z)) {
          const broke = this.map.damageCrate(p.x, p.z, p.damage);
          if (broke) {
            const c = new THREE.Vector3(Math.floor(p.x / 2) * 2 + 1, 0, Math.floor(p.z / 2) * 2 + 1);
            this.fx.burst(c, [this.map.def.theme.crate, 0x8b5a2b, 0xe8b56f], 30, 6);
            this.sfx.death(this.volumeAt(c));
          }
          this.fx.sparks(p.x - p.dx * 0.2, GUN_Y, p.z - p.dz * 0.2, p.color, 5);
          if (p.def.explode) this.explode(new THREE.Vector3(p.x - p.dx * 0.4, 0, p.z - p.dz * 0.4), p.def.explode, p.damage, p.owner);
          if (p.owner.isPlayer || Math.random() < 0.3) this.sfx.wallHit(this.volumeAt(new THREE.Vector3(p.x, 0, p.z)) * (p.owner.isPlayer ? 1.4 : 1));
          dead = true;
          break;
        }
        for (const o of this.actors) {
          if (!o.alive || o.team === p.owner.team || p.hit?.has(o)) continue;
          const dx = o.pos.x - p.x, dz = o.pos.z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < hitR2) {
            // dead-centre hits are crits: +50 % damage
            const crit = d2 < 0.32 * 0.32 && !p.def.explode && p.def.pellets === 1;
            this.fx.sparks(p.x, GUN_Y, p.z, crit ? 0xffd23f : 0xffffff, crit ? 8 : 4);
            if (p.def.explode) {
              this.explode(o.pos, p.def.explode, p.damage, p.owner);
            } else {
              this.damage(o, p.damage * (crit ? 1.5 : 1), p.owner, p.dx * (1 + (p.def.knock ?? 0)), p.dz * (1 + (p.def.knock ?? 0)), crit);
              if (p.def.slow) o.slowUntil = this.time + 1;
            }
            if (p.hit) {
              p.hit.add(o);
              continue;
            }
            dead = true;
            break;
          }
        }
        if (p.life <= 0) {
          if (p.def.explode) this.explode(new THREE.Vector3(p.x, 0, p.z), p.def.explode, p.damage, p.owner);
          dead = true;
        }
      }
      if (dead) {
        p.mesh.visible = false;
        this.projPool.push(p.mesh);
        this.projectiles[i] = this.projectiles[this.projectiles.length - 1];
        this.projectiles.pop();
      } else {
        p.mesh.position.set(p.x, GUN_Y, p.z);
      }
    }
  }

  // ---------------------------------------------------------------- supers & explosions

  /** Area damage with falloff; breaks crates; glowing fireball. */
  explode(pos: THREE.Vector3, radius: number, dmg: number, owner: Actor, color = 0xff8a1f, knock = 4): void {
    this.vfx.explosion(pos, radius, color);
    this.fx.burst(pos, [color, 0xffd23f, 0x444444], 18, 8);
    this.sfx.boom(this.volumeAt(pos) + 0.2);
    const d = this.player.pos.distanceTo(pos);
    if (d < 14) this.addShake(0.6 * (1 - d / 14));
    this.exploding = true;
    for (const o of this.actors) {
      if (!o.alive || o.team === owner.team) continue;
      const dist = Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z);
      if (dist > radius + RADIUS) continue;
      const k = 1 - Math.min(1, dist / (radius + RADIUS)) * 0.6;
      const dx = (o.pos.x - pos.x) / (dist || 1), dz = (o.pos.z - pos.z) / (dist || 1);
      this.damage(o, dmg * k, owner, dx * knock, dz * knock);
    }
    this.exploding = false;
    for (let x = -1; x <= 1; x++) {
      for (let z = -1; z <= 1; z++) {
        const wx = pos.x + x * 2, wz = pos.z + z * 2;
        if (Math.hypot(x * 2, z * 2) > radius) continue;
        if (this.map.damageCrate(wx, wz, dmg * 2)) {
          this.fx.burst(new THREE.Vector3(Math.floor(wx / 2) * 2 + 1, 0, Math.floor(wz / 2) * 2 + 1), [this.map.def.theme.crate, 0x8b5a2b], 20, 6);
        }
      }
    }
  }

  private useSuper(a: Actor, now: number): void {
    const def = a.weapon.def;
    a.superCharge = 0;
    a.superReadyShown = false;
    if (a.isPlayer) this.stats.supers++;
    this.vfx.sparkleRing(a.pos, def.color);
    if (a.isPlayer) {
      this.hud.streak(def.superName.toUpperCase(), def.superDesc);
      this.sfx.superUse();
      this.addShake(0.4);
      this.buzz([30, 30, 60]);
    } else if (this.volumeAt(a.pos) > 0.2) this.sfx.superUse();
    const f = a.facing;
    const fx = Math.sin(f), fz = Math.cos(f);
    // later volleys only fire while the owner is still alive
    const after = (sec: number, fn: () => void) => this.later.push({ at: now + sec, fn: () => a.alive && fn() });
    switch (def.super) {
      case 'rapid':
        // pistol: Deadeye · minigun: Overdrive (plus a vest)
        a.rapidUntil = now + (def.id === 'minigun' ? 6 : 5);
        a.weapon.rateMul = def.id === 'minigun' ? 2 : 2.5;
        a.weapon.freeAmmo = true;
        if (def.id === 'minigun') a.armor = Math.max(a.armor, 50);
        break;
      case 'ring':
        // three spinning rings of bullets
        for (let r = 0; r < 3; r++) {
          after(r * 0.18, () => {
            for (let i = 0; i < 24; i++) this.spawnProjectile(a, a.pos.x, a.pos.z, (i / 24 + r / 72) * Math.PI * 2, def, def.damage * 1.4);
            this.sfx.shot(def.pitch, this.volumeAt(a.pos), def.id);
          });
        }
        break;
      case 'fan':
        for (let v = 0; v < 2; v++) {
          after(v * 0.3, () => {
            const ff = a.facing;
            for (let i = -6; i <= 6; i++) this.spawnProjectile(a, a.pos.x, a.pos.z, ff + i * 0.13, def, def.damage * 1.4);
            this.sfx.shot(def.pitch, this.volumeAt(a.pos), def.id);
          });
        }
        break;
      case 'barrage':
        for (let v = 0; v < 2; v++) {
          after(v * 0.35, () => {
            const ff = a.facing;
            for (let i = -3; i <= 3; i++) this.spawnProjectile(a, a.pos.x, a.pos.z, ff + i * 0.11, def, def.damage);
            this.sfx.shot(def.pitch, this.volumeAt(a.pos), def.id);
          });
        }
        break;
      case 'grenade': {
        const t = this.nearestVisibleEnemy(a, 16);
        const to = t ? t.pos.clone() : new THREE.Vector3(a.pos.x + fx * 10, 0, a.pos.z + fz * 10);
        this.lob(a, to, 0.34, 4.6, 130, true);
        break;
      }
      case 'dash':
        a.dash = { dx: fx, dz: fz, t: 0.38 };
        a.invulnUntil = Math.max(a.invulnUntil, now + 0.4);
        this.vfx.smoke(a.pos, 0.8, 6);
        break;
      case 'beam': {
        let len = 0;
        while (len < 60 && !this.map.solidAt(a.pos.x + fx * len, a.pos.z + fz * len)) len += 0.5;
        for (const o of this.actors) {
          if (!o.alive || o.team === a.team) continue;
          const rx = o.pos.x - a.pos.x, rz = o.pos.z - a.pos.z;
          const along = rx * fx + rz * fz;
          if (along < 0 || along > len) continue;
          if (Math.abs(rx * fz - rz * fx) < 1.5) this.damage(o, 220, a, fx * 6, fz * 6);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, len), new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(4) }));
        beam.position.set(a.pos.x + fx * len / 2, GUN_Y, a.pos.z + fz * len / 2);
        beam.rotation.y = f;
        this.scene.add(beam);
        this.beams.push({ mesh: beam, t: 0.5 });
        if (a.isPlayer) {
          this.addShake(0.9);
          this.hitstop = 0.12;
        }
        break;
      }
      case 'wave':
        for (const o of this.actors) {
          if (!o.alive || o.team === a.team) continue;
          const rx = o.pos.x - a.pos.x, rz = o.pos.z - a.pos.z;
          const dist = Math.hypot(rx, rz);
          if (dist > 13 || (rx * fx + rz * fz) / (dist || 1) < 0.3) continue;
          this.damage(o, 60, a, (rx / dist) * 24, (rz / dist) * 24);
          o.slowUntil = now + 3;
        }
        for (let i = 0; i < 50; i++) {
          const ang = f + (Math.random() - 0.5) * 2, sp = 9 + Math.random() * 12;
          this.fx.spawn(a.pos.x, 1, a.pos.z, 0x4fc3ff, Math.sin(ang) * sp, 2 + Math.random() * 3, Math.cos(ang) * sp, 0.7, 0.28);
        }
        break;
    }
  }

  /** Throw something explosive in an arc; a red circle marks the landing spot. */
  private lob(a: Actor, to: THREE.Vector3, size: number, radius: number, dmg: number, cluster = false): void {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8), toon({ color: cluster ? 0x3a4a2a : 0x4a5a2a }));
    mesh.castShadow = true;
    const warn = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.35, radius, 40),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3b30).multiplyScalar(1.4), transparent: true, opacity: 0.6, depthWrite: false }),
    );
    warn.rotation.x = -Math.PI / 2;
    warn.position.set(to.x, 0.06, to.z);
    // faint red fill inside the ring
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(radius - 0.35, 40),
      new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.18, depthWrite: false }),
    );
    disc.position.z = -0.01;
    warn.add(disc);
    this.scene.add(mesh, warn);
    this.grenades.push({ mesh, from: a.pos.clone(), to, t: 0, owner: a, radius, dmg, cluster, warn });
  }

  private updateGrenades(dt: number): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.t += dt / GRENADE_FLIGHT;
      const k = Math.min(1, g.t);
      g.mesh.position.lerpVectors(g.from, g.to, k);
      g.mesh.position.y = 1.4 + Math.sin(k * Math.PI) * 4;
      g.mesh.rotation.x += dt * 12;
      const wm = g.warn.material as THREE.MeshBasicMaterial;
      wm.opacity = 0.55 + 0.4 * Math.abs(Math.sin(k * 14));
      g.warn.scale.setScalar(0.6 + 0.4 * k);
      if (k >= 1) {
        this.scene.remove(g.mesh, g.warn);
        g.mesh.geometry.dispose();
        g.warn.geometry.dispose();
        wm.dispose();
        for (const c of g.warn.children as THREE.Mesh[]) {
          c.geometry.dispose();
          (c.material as THREE.Material).dispose();
        }
        this.grenades.splice(i, 1);
        this.explode(g.to, g.radius, g.dmg, g.owner);
        if (g.cluster) {
          // five bomblets pop around the main blast
          for (let b = 0; b < 5; b++) {
            const ang = (b / 5) * Math.PI * 2 + Math.random() * 0.5, r = 2.5 + Math.random() * 1.5;
            const at = new THREE.Vector3(g.to.x + Math.sin(ang) * r, 0, g.to.z + Math.cos(ang) * r);
            if (this.map.solidAt(at.x, at.z)) continue;
            const owner = g.owner;
            this.later.push({ at: this.time + 0.25 + b * 0.07, fn: () => this.explode(at, 2.4, 45, owner, 0xffd23f, 3) });
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- feel & visibility

  applySettings(s: GameSettings): void {
    this.settings = { ...s };
    this.sun.castShadow = s.shadows;
    this.hud.showMinimap(s.minimap);
  }

  /** Phone vibration (Android; iOS Safari ignores it). */
  private buzz(pattern: number | number[]): void {
    if (this.settings.vibrate !== false && this.input.isTouch && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(pattern);
  }

  private addShake(v: number): void {
    if (this.settings.shake) this.shake = Math.min(1.2, this.shake + v);
  }

  /** Multi-kills within 3 s and kill streaks without dying. */
  private countStreak(): void {
    this.streak++;
    this.multi = this.time - this.multiAt < 3 ? this.multi + 1 : 1;
    this.multiAt = this.time;
    const text = this.multi >= 2 ? MULTI_NAMES[Math.min(this.multi, 5)] : STREAK_NAMES[this.streak];
    if (!text) return;
    const sub = this.multi >= 2 ? `${this.streak} kills in a row` : `${this.streak} kills without dying`;
    this.hud.streak(text, sub);
    this.sfx.streak(Math.min(this.multi >= 2 ? this.multi : 2, 5));
  }

  /** Bushes hide you unless you shoot or an enemy stands right next to you. */
  private updateVisibility(): void {
    for (const a of this.actors) {
      a.inBush = a.alive && !a.jump && this.map.bushAt(a.pos.x, a.pos.z);
      const revealed = this.time - a.lastShot < 1;
      for (const team of [0, 1] as const) {
        if (a.team === team || !a.inBush || revealed) {
          a.visible[team] = true;
          continue;
        }
        a.visible[team] = this.actors.some((o) => o.alive && o.team === team && o.pos.distanceTo(a.pos) < 2.8);
      }
      a.model.setGhost(a.team === 0 && a.inBush);
      if (a.team === 1 && a.alive) a.model.root.visible = a.model.root.visible && a.visible[0];
    }
  }

  private updateJump(a: Actor, dt: number, now: number): void {
    const j = a.jump!;
    j.t += dt / j.dur;
    const k = Math.min(1, j.t);
    a.pos.lerpVectors(j.from, j.to, k);
    a.vel.set(0, 0, 0);
    if (a.wantFire) this.tryFire(a, now);
    a.model.root.position.set(a.pos.x, Math.sin(k * Math.PI) * 3.2, a.pos.z);
    a.model.root.rotation.y = a.facing;
    a.model.update(dt, 0);
    if (k >= 1) {
      a.jump = null;
      a.jumpCooldown = 1;
      a.brain?.clearPath();
      if (a.isPlayer) this.sfx.land();
      a.model.root.position.y = 0;
      this.fx.sparkle(a.pos, 0xffd23f);
      this.vfx.smoke(a.pos, 0.9, 8);
    }
  }

  // ---------------------------------------------------------------- pickups & spawning

  addPickup(kind: PickupKind, pos: THREE.Vector3, respawn = 0, value = 0): Pickup {
    const mesh = buildPickupMesh(kind);
    mesh.position.set(pos.x, 0, pos.z);
    this.scene.add(mesh);
    const p: Pickup = { kind, pos: pos.clone(), mesh, active: true, respawn, respawnAt: 0, value };
    this.pickups.push(p);
    return p;
  }

  /** Mirrored pairs of health packs, away from the spawns. */
  private placeHealthPacks(pairs: number): void {
    const W = this.map.worldW;
    for (let i = 0; i < pairs; i++) {
      const p = this.map.randomOpen((v) => v.x > W * 0.15 && v.x < W * 0.45 &&
        this.pickups.every((q) => q.pos.distanceTo(v) > 8));
      this.addPickup('health', p, 18, 50);
      this.addPickup('health', new THREE.Vector3(W - p.x, 0, p.z), 18, 50);
    }
  }

  /** One mirrored pair of grenades and one of shields. */
  private placeExtras(): void {
    const W = this.map.worldW;
    for (const [kind, respawn] of [['grenade', 30], ['shield', 35]] as const) {
      const p = this.map.randomOpen((v) => v.x > W * 0.22 && v.x < W * 0.45 && this.pickups.every((q) => q.pos.distanceTo(v) > 6));
      this.addPickup(kind, p, respawn, 0);
      this.addPickup(kind, new THREE.Vector3(W - p.x, 0, p.z), respawn, 0);
    }
  }

  giveShield(a: Actor): void {
    a.shieldUntil = this.time + 6;
    a.shieldHp = 150;
    if (!a.shieldMesh) {
      a.shieldMesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.45, 2),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7ff0ff).multiplyScalar(1.3), transparent: true, opacity: 0.3, depthWrite: false }),
      );
      this.scene.add(a.shieldMesh);
    }
    this.vfx.sparkleRing(a.pos, 0x7ff0ff);
  }

  /** Lob a grenade at the aim point (mouse), the nearest enemy, or straight ahead. */
  throwGrenade(a: Actor): void {
    if (this.time < a.grenadeReadyAt) return;
    a.grenadeReadyAt = this.time + 2;
    a.grenades--;
    let to: THREE.Vector3;
    if (a.isPlayer && this.input.mouseActive && !this.input.isTouch) {
      to = this.aimPoint.clone();
      const d = to.distanceTo(a.pos);
      if (d > 13) to.sub(a.pos).multiplyScalar(13 / d).add(a.pos);
    } else {
      const t = this.nearestVisibleEnemy(a, 14);
      to = t ? t.pos.clone() : new THREE.Vector3(a.pos.x + Math.sin(a.facing) * 9, 0, a.pos.z + Math.cos(a.facing) * 9);
    }
    this.lob(a, to, 0.26, 3.8, 95);
    if (a.isPlayer) this.sfx.grenadeThrow();
  }

  private placeArmor(pairs: number): void {
    const W = this.map.worldW;
    for (let i = 0; i < pairs; i++) {
      const p = this.map.randomOpen((v) => v.x > W * 0.2 && v.x < W * 0.42 &&
        this.pickups.every((q) => q.pos.distanceTo(v) > 7));
      this.addPickup('armor', p, 25, 50);
      this.addPickup('armor', new THREE.Vector3(W - p.x, 0, p.z), 25, 50);
    }
  }

  nearestPickup(kind: PickupKind, from: THREE.Vector3): THREE.Vector3 | null {
    let best: Pickup | null = null, bd = Infinity;
    for (const p of this.pickups) {
      if (!p.active || p.kind !== kind) continue;
      const d = p.pos.distanceToSquared(from);
      if (d < bd) { bd = d; best = p; }
    }
    return best ? best.pos : null;
  }

  private updatePickups(): void {
    for (const p of this.pickups) {
      if (!p.active) {
        if (p.respawn > 0 && this.time >= p.respawnAt) {
          p.active = true;
          p.mesh.visible = true;
          p.spawnT = this.time;
          showRespawn(p, this.time);
        } else if (p.respawn > 0) showRespawn(p, this.time);
        continue;
      }
      animatePickup(p, this.time);
      for (const a of this.actors) {
        if (!a.alive || Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) > 1.1) continue;
        if (p.kind === 'grenade') {
          if (a.grenades >= 2) continue;
          a.grenades++;
          if (a.isPlayer) {
            this.hud.popup(a.pos, '+1 💣');
            this.sfx.pickup('grenade');
          }
        } else if (p.kind === 'shield') {
          if (this.time < a.shieldUntil) continue;
          this.giveShield(a);
          if (a.isPlayer) {
            this.hud.popup(a.pos, 'SHIELD');
            this.sfx.pickup('shield');
          }
        } else if (p.kind === 'armor') {
          if (a.armor >= 50) continue;
          a.armor = 50;
          if (a.isPlayer) {
            this.hud.popup(a.pos, '+50 🛡');
            this.sfx.pickup('armor');
          }
        } else if (p.kind === 'health') {
          if (a.hp >= a.maxHp) continue;
          a.hp = Math.min(a.maxHp, a.hp + p.value);
          if (a.isPlayer) {
            this.hud.popup(a.pos, `+${p.value} ❤`);
            this.sfx.pickup('health');
          }
        } else {
          if (!a.isPlayer) continue;
          if (p.kind === 'money') {
            this.money += p.value;
            this.hud.popup(a.pos, `+${p.value} $`);
          }
          this.sfx.pickup(p.kind);
          this.mode.onPickup?.(this, a, p);
        }
        if (a.isPlayer) this.stats.pickups++;
        this.fx.sparkle(p.pos, p.kind === 'health' ? 0x5fe08a : p.kind === 'armor' ? 0x4f93ff : 0xffd23f);
        p.active = false;
        p.respawnAt = this.time + p.respawn;
        // one-shot pickups vanish, the others leave a timer behind
        if (p.respawn > 0) showRespawn(p, this.time);
        else p.mesh.visible = false;
        break;
      }
    }
  }

  /** Add a bot mid-match (mission guards, waves, bosses). */
  spawnBot(team: 0 | 1, pos: THREE.Vector3, weaponId: string, o: { hp?: number; scale?: number; name?: string; dummy?: boolean; look?: Look } = {}): Actor {
    const a = new Actor(o.name ?? BOT_NAMES[(Math.random() * BOT_NAMES.length) | 0], team, false, weaponById(weaponId), 1, o.look);
    if (o.scale) a.model.root.scale.setScalar(o.scale);
    a.maxHp = o.hp ?? 100;
    if (!o.dummy) a.brain = new BotBrain(a, this.difficulty);
    this.actors.push(a);
    this.scene.add(a.model.root, a.hpBar.root);
    this.respawn(a, true);
    a.pos.set(pos.x, 0, pos.z);
    a.facing = Math.random() * Math.PI * 2;
    a.model.root.position.copy(a.pos);
    return a;
  }

  /** Damage from the environment (shrinking zone etc.). */
  envDamage(v: Actor, amount: number): void {
    if (!v.alive) return;
    v.hp -= amount;
    if (v.isPlayer && this.time > this.envHurtAt) {
      this.envHurtAt = this.time + 0.6;
      this.hud.hurt();
      this.sfx.hurt();
    }
    if (v.hp <= 0) this.kill(v, null);
  }

  /** Swap a character's weapon (used by game modes). */
  setWeapon(a: Actor, def: WeaponDef): void {
    a.weapon = new WeaponState(def, a.isPlayer ? a.weapon.level : 1);
    a.model.setWeapon(def, a.isPlayer ? this.skins[def.id] : undefined);
    if (a.isPlayer) this.hud.setWeapon(def.name);
  }

  announce(title: string, sub: string, sound: 'chime' | 'grab' | 'stolen' | 'capture' | 'lost' | 'return' | 'none' = 'chime'): void {
    this.hud.banner(title, sub, 1.6);
    if (sound === 'chime') this.sfx.chime();
    else if (sound !== 'none') this.sfx.flag(sound);
  }

  private damage(v: Actor, amount: number, by: Actor, dx: number, dz: number, crit = false): void {
    if (!v.alive || this.time < v.invulnUntil) return;
    // an active shield bubble eats damage first, then the vest
    if (this.time < v.shieldUntil && v.shieldHp > 0) {
      const s = Math.min(v.shieldHp, amount);
      v.shieldHp -= s;
      amount -= s;
      if (v.shieldHp <= 0 && (v.isPlayer || by.isPlayer)) {
        this.sfx.shieldBreak();
        this.fx.burst(v.pos, [0x7ff0ff, 0xffffff], 16, 5);
      }
      this.fx.sparks(v.pos.x, 1.5, v.pos.z, 0x7ff0ff, 4);
      if (amount <= 0) return;
    }
    const soak = Math.min(v.armor, amount);
    v.armor -= soak;
    v.hp -= amount - soak;
    if (by !== v && by.alive) {
      by.superCharge = Math.min(1, by.superCharge + amount / by.weapon.def.superCost);
      if (by.isPlayer && by.superCharge >= 1 && !by.superReadyShown) {
        by.superReadyShown = true;
        this.sfx.superReady();
        this.hud.popup(by.pos, 'SUPER READY');
        this.buzz(40);
      }
    }
    v.model.hitFlash();
    v.model.flinch();
    v.vel.x += dx * 3;
    v.vel.z += dz * 3;
    if (by.isPlayer) {
      if (this.settings.damageNumbers) this.hud.damageNumber(v.pos, amount, v.hp <= 0, crit);
      this.hud.hitMarker();
      if (crit) {
        this.sfx.crit();
        this.stats.crits++;
      }
      else this.sfx.hit();
    }
    if (v.isPlayer) {
      this.hud.hurt();
      this.addShake(0.35);
      this.buzz(35);
      this.sfx.hurt();
    }
    v.brain?.alert(by.pos);
    if (v.hp <= 0) this.kill(v, by);
  }

  private kill(v: Actor, by: Actor | null): void {
    v.alive = false;
    v.hp = 0;
    v.deaths++;
    if (v.isPlayer) this.streak = 0;
    v.respawnAt = this.time + RESPAWN_TIME;
    v.model.root.visible = false;
    this.fx.burst(v.pos, [TEAM_COLORS[v.team], TEAM_COLORS[v.team], 0x2a2f45, 0xffd7a8]);
    this.sfx.death(this.volumeAt(v.pos), v.model.root.scale.x > 1.2);
    if (by) by.kills++;
    if (this.endTimer < 0) this.mode.onKill(this, by, v);
    this.hud.killfeed(by, v, by ? by.weapon.def.name : 'Zone');
    if (by?.isPlayer && this.exploding) this.stats.grenadeKills++;
    if (by?.isPlayer) {
      if (this.campaign) {
        this.money += MONEY_PER_KILL;
        this.hud.popup(v.pos, `+${MONEY_PER_KILL} $`);
      }
      this.countStreak();
      this.sfx.kill(this.multi);
      this.addShake(0.25);
      this.hitstop = 0.07;
      this.buzz([25, 40, 45]);
    }
  }

  // ---------------------------------------------------------------- match flow

  private startEnding(): void {
    this.endTimer = 2.6;
    this.timeScale = 0.25;
    const w = this.mode.winner();
    if (this.mode.name === 'Mission') {
      if (w === 0) {
        this.hud.banner('MISSION COMPLETE', 'Good work, soldier!', 3);
        this.sfx.win();
      } else {
        this.hud.banner('MISSION FAILED', 'No lives left', 3);
        this.sfx.lose();
      }
    } else if (w === 0) {
      this.hud.banner('VICTORY!', 'Your team won', 3);
      this.sfx.win();
    } else if (w === 1) {
      this.hud.banner('DEFEAT', 'The red team was stronger', 3);
      this.sfx.lose();
    } else {
      this.hud.banner('DRAW', 'Time is up', 3);
    }
  }

  private finish(): void {
    this.finished = true;
    const w = this.mode.winner();
    const p = this.player;
    this.onEnd({
      winner: w,
      scores: [...this.mode.scores] as [number, number],
      kills: p.kills,
      deaths: p.deaths,
      money: this.money,
      time: this.time,
      allMoney: this.mode.allMoney?.() ?? false,
      stats: { ...this.stats },
    });
  }

  private updateHud(now: number): void {
    const p = this.player, w = p.weapon;
    this.hud.setScores(this.mode.scores, this.mode.goalText);
    this.hud.setObjectives(this.mode.objectives?.(this) ?? null);
    this.hud.setTimer(this.mode.timeLeft, this.mode.name !== 'Mission');
    this.hud.setHp(p.hp, p.maxHp);
    this.hud.setArmor(p.armor);
    this.hud.setSuper(p.superCharge, w.def.superName);
    this.hud.setGrenades(p.grenades);
    this.hud.setAmmo(w.ammo, w.mag, w.isReloading() ? w.reloadProgress(now) : -1);
    if (!p.alive && this.endTimer < 0) {
      const back = this.mode.canRespawn(this, p);
      this.hud.status('Eliminated', back ? `Back in ${Math.max(1, Math.ceil(p.respawnAt - now))}…` : 'Spectating your team');
    } else {
      this.hud.status('', '');
    }
  }

  private updateCamera(dt: number): void {
    let p = this.player;
    if (!p.alive && !this.mode.canRespawn(this, p)) p = this.actors.find((a) => a.alive && a.team === 0) ?? p;
    const lead = this.input.isTouch ? 1.5 : 3;
    const tx = p.pos.x + Math.sin(p.facing) * lead;
    const tz = p.pos.z + Math.cos(p.facing) * lead;
    const k = 1 - Math.exp(-6 * dt);
    this.camTarget.x += (tx - this.camTarget.x) * k;
    this.camTarget.z += (tz - this.camTarget.z) * k;
    // portrait screens need more height to see enough around the player
    const zoom = this.camera.aspect < 1 ? 1.55 : 1;
    const c = this.camera;
    // tilted a bit more than straight down so walls and islands read as 3D
    // zoomed out so you see more of the arena around you
    const far = this.input.isTouch ? 1.12 : 1;
    c.position.set(this.camTarget.x, 25 * zoom * far, this.camTarget.z + 16 * zoom * far);
    c.lookAt(this.camTarget.x, 0, this.camTarget.z);
    if (this.shake > 0) {
      const s = this.shake * 0.35;
      c.position.x += (Math.random() - 0.5) * s;
      c.position.y += (Math.random() - 0.5) * s;
      c.position.z += (Math.random() - 0.5) * s;
      this.shake = Math.max(0, this.shake - dt * 4);
    }
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.fx.dispose();
    this.vfx.dispose();
    this.projMats.forEach((m) => m.dispose());
  }
}
