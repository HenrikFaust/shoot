import * as THREE from 'three';
import { toon } from './toon';
import { GameMap } from './map';
import { Actor, GUN_Y, RADIUS, TEAM_COLORS } from './actor';
import { BotBrain, DIFFICULTIES, Difficulty, angleDiff } from './bot';
import { Effects } from './effects';
import { Input } from './input';
import { Sfx } from './audio';
import { Hud } from '../ui/hud';
import { GameMode, MODES, createMode } from './modes';
import type { LayoutPiece } from './map';
import { WEAPONS, WeaponDef, WeaponState, weaponById } from './weapons';
import { clashArena, mapById } from './maps';
import { Pickup, PickupKind, animatePickup, buildPickupMesh, showRespawn } from './pickups';
import { Minimap } from '../ui/minimap';
import type { Look } from './looks';
import { Vfx } from './vfx';
import { BestPlay, Recorder } from './replay';
import type { ActorSnap, GameMsg, NetPort, RosterEntry, Snapshot } from '../net/protocol';
import { seedRandom } from '../net/seed';

export interface MatchOptions {
  mode: string;
  map: string;
  /** Clash: players per team (1-3) */
  teamSize?: number;
  difficulty: string;
  weapon: string;
  /** second weapon, swapped with 1/2 or the switcher at the top */
  secondary?: string;
  /** campaign upgrades; quick play uses the defaults */
  weaponLevel?: number;
  secondaryLevel?: number;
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
  /** the name the player typed in their profile */
  playerName?: string;
  /** weapon id -> pass skin id for the player */
  weaponSkins?: Record<string, string>;
  /** friends match: everyone in the same order on every device, plus which one is you */
  roster?: RosterEntry[];
  localIndex?: number;
  /** friends match: same random numbers everywhere so map, bots and pickups match */
  seed?: number;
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

type Sound = 'chime' | 'grab' | 'stolen' | 'capture' | 'lost' | 'return' | 'none';

const STREAK_NAMES: Record<number, string> = { 3: 'KILLING SPREE', 5: 'UNSTOPPABLE', 8: 'RAMPAGE', 12: 'LEGENDARY' };
const MULTI_NAMES = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'MEGA KILL'];
/** gold, orange, red, purple: matches the banner colours in style.css */
const MULTI_COLORS = [0, 0, 0xffd23f, 0xff8a1f, 0xff4a4a, 0xc86bff];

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
  /** everyone, best first; board[0] is the MVP */
  board: BoardRow[];
  /** Showdown finishing place */
  placement?: number;
}

/** one line of the end-of-match scoreboard */
export interface BoardRow {
  name: string;
  team: 0 | 1;
  kills: number;
  deaths: number;
  damage: number;
  score: number;
  isPlayer: boolean;
  weapon: string;
  look: Look;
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
export const BOT_NAMES = [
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
/** furthest a dragged grenade lands */
const GRENADE_RANGE = 13;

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
  /** round modes: nobody moves or shoots yet (countdown before a round) */
  frozen = false;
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
  private rec = new Recorder();
  private replay: (BestPlay & { t: number; shotI: number; boomI: number; killI: number; shown: number; tracers: { mesh: THREE.Mesh; x: number; z: number; dx: number; dz: number; speed: number; life: number; owner: number }[] }) | null = null;
  readonly pickups: Pickup[] = [];
  readonly difficultyId: string;
  private camTarget = new THREE.Vector3();
  /** touch: the hero keeps looking where you last aimed for a while */
  private lastAimAt = -99;
  private grenadeDir: THREE.Vector2 | null = null;
  private aimGuide = new THREE.Group();
  private aimStrip!: THREE.Mesh;
  private throwRing!: THREE.Mesh;
  private throwDots: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GUN_Y);
  private v3 = new THREE.Vector3();
  private v2 = new THREE.Vector2();
  /** friends match: the host's verdict, so every device shows the same result */
  private netWinner: -1 | 0 | 1 | undefined;
  private netAcc = 0;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private input: Input,
    private hud: Hud,
    private sfx: Sfx,
    opts: MatchOptions,
    private onEnd: (r: MatchResult) => void,
    readonly net: NetPort | null = null,
  ) {
    const unseed = opts.seed !== undefined ? seedRandom(opts.seed) : null;
    this.difficulty = DIFFICULTIES.find((d) => d.id === opts.difficulty) ?? DIFFICULTIES[1];
    this.campaign = !!opts.campaign;
    // Clash builds an empty arena in the map's style; some modes bring their own map
    this.map = new GameMap(opts.mode === 'yard' ? clashArena(opts.map, opts.teamSize ?? 2)
      : mapById(MODES.find((m) => m.id === opts.mode)?.map ?? opts.map));
    this.mode = createMode(opts.mode, opts.mission, opts.teamSize);
    if (opts.settings) this.settings = { ...opts.settings };
    this.difficultyId = this.difficulty.id;
    this.setupScene();
    this.fx = new Effects(this.scene);
    this.vfx = new Vfx(this.scene);

    const me = opts.playerName?.trim() || 'You';
    const names = shuffle(BOT_NAMES.filter((n) => n.toLowerCase() !== me.toLowerCase()));
    const sizes = this.mode.teamSizes ?? [opts.blue ?? TEAM_SIZE, opts.red ?? TEAM_SIZE];
    if (opts.roster) {
      // friends match: the host decided who plays what
      opts.roster.forEach((r, i) => {
        const local = i === (opts.localIndex ?? 0);
        const a = new Actor(r.name, r.team, local, weaponById(r.weapon), 1, r.look);
        a.human = r.human;
        if (r.human) {
          if (!local) a.peer = r.peer;
          if (r.secondary && r.secondary !== r.weapon) a.loadout = [a.weapon, new WeaponState(weaponById(r.secondary), 1)];
        } else {
          a.brain = new BotBrain(a, this.difficulty);
        }
        this.actors.push(a);
        this.scene.add(a.model.root, a.hpBar.root);
      });
    }
    for (let team = 0; team < 2 && !opts.roster; team++) {
      for (let i = 0; i < sizes[team]; i++) {
        const isPlayer = team === 0 && i === 0;
        // every bot gets its own weapon, drawn from what suits the mode
        const pool = this.mode.botWeapons ?? WEAPONS.map((w) => w.id);
        const def = isPlayer ? weaponById(opts.weapon) : weaponById(pool[(i + team * 2) % pool.length]);
        const a = new Actor(isPlayer ? me : names.pop()!, team as 0 | 1, isPlayer, def, isPlayer ? opts.weaponLevel ?? 1 : 1, isPlayer ? opts.look : undefined);
        if (isPlayer) {
          a.maxHp = opts.maxHp ?? 100;
          a.speedMul = opts.speedMul ?? 1;
          if (opts.secondary && opts.secondary !== opts.weapon) {
            a.loadout = [a.weapon, new WeaponState(weaponById(opts.secondary), opts.secondaryLevel ?? opts.weaponLevel ?? 1)];
          }
        } else {
          a.brain = new BotBrain(a, this.difficulty);
        }
        this.actors.push(a);
        this.scene.add(a.model.root, a.hpBar.root);
      }
    }
    this.player = this.actors[opts.roster ? opts.localIndex ?? 0 : 0];
    this.player.human = true;
    // nobody stands anywhere yet: each spawn only sees the ones placed before it
    for (const a of this.actors) a.alive = false;
    for (const a of this.actors) this.respawn(a, true);
    this.mode.init(this);
    this.placeHealthPacks(this.mode.healthPairs);
    this.placeArmor(this.mode.armorPairs ?? 0);
    if (this.mode.healthPairs > 0) this.placeExtras();
    unseed?.();
    this.skins = opts.weaponSkins ?? {};
    this.player.model.setWeapon(this.player.weapon.def, this.skins[this.player.weapon.def.id]);
    // a friend's device only shows what the host simulates: no bot thinking there
    if (this.isClient) for (const a of this.actors) a.brain = null;

    this.playerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.95, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85 }),
    );
    this.playerRing.rotation.x = -Math.PI / 2;
    this.scene.add(this.playerRing);
    this.buildAimGuide();

    this.camTarget.copy(this.player.pos);
    this.hud.reset();
    this.hud.setLoadout(this.player.loadout.map((w) => w.def), this.player.slot);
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
    if (this.replay) {
      this.updateReplay(dtReal);
      if (this.renderFn) this.renderFn(this.scene, this.camera, dtReal);
      else this.renderer.render(this.scene, this.camera);
      return;
    }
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
    for (const a of this.actors) a.hpBar.update(a, this.camera, this.time);
    this.hud.update(dtReal, this.camera);
    if (this.renderFn) this.renderFn(this.scene, this.camera, dtReal);
    else this.renderer.render(this.scene, this.camera);
  }

  private update(dt: number, dtReal: number): void {
    const now = this.time;
    this.handlePlayerInput(now, dtReal);
    this.updateAimGuide();
    for (const a of this.actors) {
      if (this.isClient && a !== this.player) this.glide(a, dt);
      else if (a.peer) this.updateRemote(a, dt, now);
      else this.updateActor(a, dt, now);
    }
    if (!this.isClient) this.separate();
    this.updateVisibility();
    this.updateProjectiles(dt);
    this.updatePickups();
    this.map.updateBushes(this.time, dt, this.actors, this.player);
    this.map.updateCrates(this.time, dt);
    this.map.updateLayout(this.time);
    this.map.updateScenery(this.time, dt);
    if (this.map.powerBoxes.size) this.map.updatePowerBoxes(dt, this.time, this.camera);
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
      if (this.isClient) this.mode.netAnimate?.(this);
      else {
        this.mode.update(this, dt);
        if (this.mode.over) this.startEnding();
      }
    } else {
      this.timeScale = Math.min(1, this.timeScale + dtReal * 0.5);
      this.endTimer -= dtReal;
      if (this.endTimer <= 0) this.finish();
    }
    this.updateHud(now);
    this.rec.record(this.time, this.actors);
    if (this.net) this.netTick(dtReal);
  }

  // ---------------------------------------------------------------- player

  private handlePlayerInput(now: number, dt: number): void {
    const p = this.player, inp = this.input;
    p.move.copy(inp.readMove(this.v2));
    p.wantFire = false;
    if (inp.consumeReload()) p.wantReload = true;
    const sw = inp.consumeSwap();
    if (sw >= 0 && p.alive && (sw === 2 || sw !== p.slot)) this.swapWeapon(p, now);
    if (inp.consumeSuper() && p.alive) {
      p.wantSuper = true;
      const v = inp.takeAim('super');
      if (v) p.facing = Math.atan2(v.x, v.y);
      else if (inp.isTouch && !inp.mouseActive) {
        // tapped: aim at the closest enemy like Brawl Stars does
        const t = this.nearestVisibleEnemy(p, 16);
        if (t) p.facing = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
      }
      this.lastAimAt = now;
    }
    if (inp.consumeGrenade() && p.alive) {
      p.wantGrenade = true;
      this.grenadeDir = inp.takeAim('grenade');
    }
    if (!p.alive || this.endTimer >= 0) {
      p.move.set(0, 0);
      inp.consumeTapFire();
      return;
    }

    const btn = inp.btnAim.grenade.active ? inp.btnAim.grenade : inp.btnAim.super.active ? inp.btnAim.super : null;
    if (btn && btn.v.length() > 0.2) {
      // dragging the grenade or super button turns the hero towards the aim
      p.facing = Math.atan2(btn.v.x, btn.v.y);
      this.lastAimAt = now;
    } else if (inp.aimActive) {
      const len = inp.aimStick.length();
      if (len > 0.15) {
        p.facing = this.aimAssist(p, Math.atan2(inp.aimStick.x, inp.aimStick.y), 0.04 + 0.36 * (this.settings.aimAssist ?? 0.5));
        p.wantFire = len > 0.55;
        this.lastAimAt = now;
      }
    } else if (inp.isTouch && !inp.mouseActive) {
      // look where you walk; right after a shot or throw keep the aim a moment so it lands where you aimed
      if (p.move.lengthSq() > 0.01 && now - this.lastAimAt > 0.35) {
        const target = Math.atan2(p.move.x, p.move.y);
        p.facing += angleDiff(p.facing, target) * (1 - Math.exp(-10 * dt));
      }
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
      this.lastAimAt = now;
      this.tryFire(p, now);
    }
  }

  /** Snap the aim to an enemy inside a small cone (touch only). */
  private aimAssist(p: Actor, ang: number, cone: number): number {
    let best = ang, bestD = cone;
    for (const o of this.actors) {
      if (!o.alive || o.squad === p.squad || !o.visible[p.team]) continue;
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
      if (!o.alive || o.squad === p.squad || !o.visible[p.team]) continue;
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
      if (!this.isClient && now >= a.respawnAt && this.endTimer < 0 && this.mode.canRespawn(this, a)) this.respawn(a, false);
      return;
    }
    if (a.brain) {
      a.brain.update(dt, now, this);
      this.mode.botAssist?.(this, a);
    }
    if (this.frozen) {
      a.move.set(0, 0);
      a.wantFire = a.wantSuper = a.wantGrenade = false;
      a.burstLeft = 0;
    }
    a.jumpCooldown = Math.max(0, a.jumpCooldown - dt);
    if (a.jump) {
      this.updateJump(a, dt, now);
      return;
    }

    const w = a.weapon;
    const speed = BASE_SPEED * a.speedMul * (a.brain ? a.brain.d.speedMul : 1) * w.def.moveMul * (w.isReloading() ? 0.85 : 1) * (now < a.slowUntil ? 0.6 : 1) * (now < a.speedUntil ? 1.4 : 1);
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
    this.updateShieldMesh(a, now);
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
    if (a.burstLeft > 0 && now >= a.burstAt) {
      a.burstLeft--;
      a.burstAt = now + 0.075;
      if (w.ammo > 0 && !w.isReloading()) {
        if (!w.freeAmmo) w.ammo--;
        this.shoot(a, now);
      }
    }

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
    for (const a of this.actors) {
      // a broken position would spread to everyone through the push below: put it back on the map
      if (!Number.isFinite(a.pos.x) || !Number.isFinite(a.pos.z)) {
        const p = this.map.randomOpen();
        a.pos.set(p.x, 0, p.z);
        a.vel.set(0, 0, 0);
      }
    }
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.actors.length; j++) {
        const b = this.actors[j];
        if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (!(d2 < min * min) || d2 < 1e-6) continue;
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
      let crowd = 0;
      let mateD = 999;
      for (const o of this.actors) {
        if (!o.alive || o === a) continue;
        const d = o.pos.distanceTo(s);
        if (o.squad !== a.squad) minD = Math.min(minD, d);
        else {
          mateD = Math.min(mateD, d);
          // a teammate already stands on this spawn tile: pick another one
          if (d < 1.3) crowd++;
        }
      }
      // match start: the team stays together, side by side; later: far from enemies
      const score = initial
        ? Math.random() * 2 - crowd * 40 - (mateD < 999 ? mateD : 0)
        : minD + Math.random() * 6 - crowd * 40;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    a.pos.set(best.x + (Math.random() - 0.5) * 0.7, 0, best.z + (Math.random() - 0.5) * 0.7);
    // more players than free tiles: step to the side of whoever is already there
    for (let tries = 0; tries < 8; tries++) {
      const blocker = this.actors.find((o) => o !== a && o.alive && o.pos.distanceTo(a.pos) < 1.3);
      if (!blocker) break;
      const ang = Math.random() * Math.PI * 2;
      const nx = best.x + Math.sin(ang) * 1.8, nz = best.z + Math.cos(ang) * 1.8;
      if (!this.map.solidAt(nx, nz)) a.pos.set(nx, 0, nz);
    }
    a.vel.set(0, 0, 0);
    a.hp = a.maxHp;
    a.armor = 0;
    a.shieldUntil = 0;
    a.grenades = Math.min(a.grenades, 1);
    a.alive = true;
    a.life++;
    a.invulnUntil = initial ? 0 : this.time + 1.5;
    for (const w of a.loadout) w.refill();
    a.burstLeft = 0;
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
    if (now < a.swapReadyAt || a.burstLeft > 0 || !w.canFire(now)) return;
    w.fire(now);
    this.shoot(a, now);
    if (w.def.burst) {
      a.burstLeft = w.def.burst - 1;
      a.burstAt = now + 0.075;
    }
  }

  /** Swap between primary and secondary. */
  swapWeapon(a: Actor, now: number): void {
    if (a.loadout.length < 2) return;
    a.weapon.cancelReload();
    a.burstLeft = 0;
    a.slot = 1 - a.slot;
    a.weapon = a.loadout[a.slot];
    a.swapReadyAt = now + 0.28;
    a.model.setWeapon(a.weapon.def, a.isPlayer ? this.skins[a.weapon.def.id] : undefined);
    if (a.isPlayer) {
      this.sfx.swap();
      this.hud.setLoadout(a.loadout.map((x) => x.def), a.slot);
      if (this.isClient) this.net!.send({ t: 'swap', s: a.slot });
    }
  }

  /** One trigger pull worth of bullets (all pellets). */
  private shoot(a: Actor, now: number): void {
    const w = a.weapon;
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
    const angles: number[] = [];
    for (let i = 0; i < def.pellets; i++) angles.push(Math.round((f + (Math.random() * 2 - 1) * spread) * 1000) / 1000);
    this.volley(a, mx, mz, angles, def, this.shotDamage(a, w));
    mx = Math.round(mx * 100) / 100;
    mz = Math.round(mz * 100) / 100;
    if (this.isClient) this.net!.send({ t: 'shot', x: mx, z: mz, an: angles, w: def.id });
    else this.net?.send({ t: 'shot', a: this.actors.indexOf(a), x: mx, z: mz, an: angles, w: def.id }, { except: a.peer });
  }

  private shotDamage(a: Actor, w: WeaponState): number {
    return w.def.damage * w.dmgMul * (this.time < a.rapidUntil ? 1.3 : 1) * (1 + a.power * 0.1);
  }

  /** Bullets leave the muzzle: one per angle. */
  private volley(a: Actor, mx: number, mz: number, angles: number[], def: WeaponDef, damage: number): void {
    a.lastShot = this.time;
    for (const ang of angles) this.spawnProjectile(a, mx, mz, ang, def, damage);
    this.fx.muzzle(mx, GUN_Y, mz, angles[0] ?? a.facing, def.color);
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
    this.rec.shots.push({ t: this.time, x, z, ang, color: def.color, speed: def.speed, range: def.range, size: def.size ?? 0.14, owner: this.actors.indexOf(owner) });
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
          const broke = this.isClient ? null : this.map.damageCrate(p.x, p.z, p.damage);
          if (broke) this.crateBroke(p.x, p.z);
          this.fx.sparks(p.x - p.dx * 0.2, GUN_Y, p.z - p.dz * 0.2, p.color, 5);
          if (p.def.explode) this.explode(new THREE.Vector3(p.x - p.dx * 0.4, 0, p.z - p.dz * 0.4), p.def.explode, p.damage, p.owner);
          if (p.owner.isPlayer || Math.random() < 0.3) this.sfx.wallHit(this.volumeAt(new THREE.Vector3(p.x, 0, p.z)) * (p.owner.isPlayer ? 1.4 : 1));
          dead = true;
          break;
        }
        for (const o of this.actors) {
          if (!o.alive || o.squad === p.owner.squad || p.hit?.has(o)) continue;
          const dx = o.pos.x - p.x, dz = o.pos.z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < hitR2) {
            // dead-centre hits are crits: +50 % damage
            const crit = d2 < 0.32 * 0.32 && !p.def.explode && p.def.pellets === 1;
            this.fx.sparks(p.x, GUN_Y, p.z, crit ? 0xffd23f : 0xffffff, crit ? 8 : 4);
            if (this.isClient) {
              // only for show: the host decides what really hit
            } else if (p.def.explode) {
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
    if (this.isClient) return;
    this.net?.send({ t: 'boom', x: Math.round(pos.x * 100) / 100, z: Math.round(pos.z * 100) / 100, r: radius, c: color });
    this.boomFx(pos, radius, color);
    this.exploding = true;
    for (const o of this.actors) {
      if (!o.alive || o.squad === owner.squad) continue;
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
        if (this.map.damageCrate(wx, wz, dmg * 2)) this.crateBroke(wx, wz);
      }
    }
  }

  /** The fireball, sound and shake of an explosion (no damage). */
  private boomFx(pos: THREE.Vector3, radius: number, color: number): void {
    this.vfx.explosion(pos, radius, color);
    this.rec.booms.push({ t: this.time, x: pos.x, z: pos.z, r: radius, color });
    this.fx.burst(pos, [color, 0xffd23f, 0x444444], 18, 8);
    this.sfx.boom(this.volumeAt(pos) + 0.2);
    const d = this.player.pos.distanceTo(pos);
    if (d < 14) this.addShake(0.6 * (1 - d / 14));
  }

  /** A crate (or the cell at wx/wz) just broke: splinters, and friends hear about it. */
  private crateBroke(wx: number, wz: number): void {
    const c = new THREE.Vector3(Math.floor(wx / 2) * 2 + 1, 0, Math.floor(wz / 2) * 2 + 1);
    this.fx.burst(c, [this.map.def.theme.crate, 0x8b5a2b, 0xe8b56f], 30, 6);
    this.sfx.death(this.volumeAt(c));
    this.net?.send({ t: 'crate', x: c.x, z: c.z });
  }

  private useSuper(a: Actor, now: number): void {
    const def = a.weapon.def;
    if (this.isClient) {
      if (a === this.player) this.net!.send({ t: 'super', f: Math.round(a.facing * 1000) / 1000 });
    } else this.net?.send({ t: 'super', a: this.actors.indexOf(a), f: Math.round(a.facing * 1000) / 1000 }, { except: a.peer });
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
        // pistol: Deadeye · drum: Drum Roll · marksman: Focus · minigun: Overdrive (plus a light vest)
        a.rapidUntil = now + 5;
        a.weapon.rateMul = def.id === 'minigun' ? 1.6 : def.id === 'pistol' ? 2.5 : 2;
        a.weapon.freeAmmo = true;
        if (def.id === 'minigun') a.armor = Math.max(a.armor, 25);
        break;
      case 'shield':
        this.giveShield(a);
        break;
      case 'heal':
        a.hp = Math.min(a.maxHp, a.hp + 60);
        a.speedUntil = now + 4;
        this.fx.sparkle(a.pos, 0x5fe08a);
        if (a.isPlayer) this.hud.popup(a.pos, '+60 ❤');
        break;
      case 'airstrike':
        // five blasts walk forward from just in front of you
        for (let i = 0; i < 5; i++) {
          const d = 4 + i * 3;
          const at = new THREE.Vector3(a.pos.x + fx * d, 0, a.pos.z + fz * d);
          this.later.push({ at: now + 0.35 + i * 0.16, fn: () => this.explode(at, 2.8, 70, a, 0xffb347, 4) });
        }
        break;
      case 'ring':
        // three spinning rings of bullets
        for (let r = 0; r < 3; r++) {
          after(r * 0.18, () => {
            for (let i = 0; i < 24; i++) this.spawnProjectile(a, a.pos.x, a.pos.z, (i / 24 + r / 72) * Math.PI * 2, def, 16);
            this.sfx.shot(def.pitch, this.volumeAt(a.pos), def.id);
          });
        }
        break;
      case 'fan':
        for (let v = 0; v < 2; v++) {
          after(v * 0.3, () => {
            const ff = a.facing;
            for (let i = -6; i <= 6; i++) this.spawnProjectile(a, a.pos.x, a.pos.z, ff + i * 0.13, def, Math.min(60, def.damage * 1.4));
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
        // on a friend's device other people's grenades arrive as their own 'lob'
        if (this.isClient && a !== this.player) break;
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
          if (!o.alive || o.squad === a.squad) continue;
          const rx = o.pos.x - a.pos.x, rz = o.pos.z - a.pos.z;
          const along = rx * fx + rz * fz;
          if (along < 0 || along > len) continue;
          if (Math.abs(rx * fz - rz * fx) < 1.5) this.damage(o, def.id === 'sniper' ? 220 : 160, a, fx * 6, fz * 6);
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
      case 'wave': {
        // water: Tidal Wave · double barrel: Dragon Breath (short, hot) · rail gun: Shock Pulse
        const fire = def.id === 'double';
        const reach = fire ? 9 : 13, dmg = fire ? 90 : 60, push = fire ? 16 : 24;
        for (const o of this.actors) {
          if (!o.alive || o.squad === a.squad) continue;
          const rx = o.pos.x - a.pos.x, rz = o.pos.z - a.pos.z;
          const dist = Math.hypot(rx, rz);
          if (dist > reach || (rx * fx + rz * fz) / (dist || 1) < 0.3) continue;
          this.damage(o, dmg, a, (rx / dist) * push, (rz / dist) * push);
          if (!fire) o.slowUntil = now + 3;
        }
        const cols = fire ? [0xff6a1f, 0xffd23f, 0xff3b1f] : def.id === 'railgun' ? [0x5ff0ff, 0xffffff] : [0x4fc3ff];
        for (let i = 0; i < 50; i++) {
          const ang = f + (Math.random() - 0.5) * 2, sp = (fire ? 6 : 9) + Math.random() * 12;
          this.fx.spawn(a.pos.x, 1, a.pos.z, cols[i % cols.length], Math.sin(ang) * sp, 2 + Math.random() * 3, Math.cos(ang) * sp, 0.7, 0.28);
        }
        break;
      }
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
    if (!this.isClient) {
      this.net?.send({ t: 'lob', a: this.actors.indexOf(a), x: Math.round(to.x * 100) / 100, z: Math.round(to.z * 100) / 100, s: size, r: radius, c: cluster }, { except: a.peer });
    }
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
        if (this.isClient) continue;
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
    const tier = this.multi >= 2 ? Math.min(this.multi, 5) : 0;
    this.hud.streak(text, sub, tier, this.multi);
    this.sfx.streak(Math.min(this.multi >= 2 ? this.multi : 2, 5));
    if (tier) {
      // the bigger the multi-kill, the harder the screen punches
      this.addShake(0.12 * tier);
      if (!this.net) this.hitstop = Math.max(this.hitstop, 0.06 + 0.03 * tier);
      this.vfx.sparkleRing(this.player.pos, MULTI_COLORS[tier]);
      this.buzz([30, 30, 30, 30, 60 + tier * 15]);
    }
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
    this.ensureShieldMesh(a);
    this.vfx.sparkleRing(a.pos, 0x7ff0ff);
  }

  private ensureShieldMesh(a: Actor): void {
    if (!a.shieldMesh) {
      a.shieldMesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.45, 2),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7ff0ff).multiplyScalar(1.3), transparent: true, opacity: 0.3, depthWrite: false }),
      );
      this.scene.add(a.shieldMesh);
    }
  }

  private updateShieldMesh(a: Actor, now: number): void {
    if (!a.shieldMesh) return;
    const on = now < a.shieldUntil && a.shieldHp > 0;
    a.shieldMesh.visible = on && a.alive;
    a.shieldMesh.position.set(a.pos.x, 1.5, a.pos.z);
    a.shieldMesh.scale.setScalar(1 + Math.sin(now * 6) * 0.03);
    (a.shieldMesh.material as THREE.MeshBasicMaterial).opacity = on && a.shieldUntil - now < 1.5 ? 0.15 + 0.15 * Math.sin(now * 20) : 0.3;
  }

  /** Lob a grenade at the aim point (mouse), the nearest enemy, or straight ahead. */
  throwGrenade(a: Actor): void {
    if (this.time < a.grenadeReadyAt) return;
    a.grenadeReadyAt = this.time + 2;
    a.grenades--;
    let to: THREE.Vector3;
    if (a.isPlayer && this.grenadeDir) {
      // dragged on the grenade button: throw exactly there
      to = this.throwTarget(a, this.grenadeDir);
      this.grenadeDir = null;
    } else if (a.isPlayer && this.input.mouseActive && !this.input.isTouch) {
      to = this.aimPoint.clone();
      const d = to.distanceTo(a.pos);
      if (d > 13) to.sub(a.pos).multiplyScalar(13 / d).add(a.pos);
    } else if (a.grenadeAt) {
      // bots pick their spot: behind cover, into a group, where someone will run to
      to = a.grenadeAt.clone();
      a.grenadeAt = null;
      const d = to.distanceTo(a.pos);
      if (d > GRENADE_RANGE) to.sub(a.pos).multiplyScalar(GRENADE_RANGE / d).add(a.pos);
    } else {
      const t = this.nearestVisibleEnemy(a, 14);
      to = t ? t.pos.clone() : new THREE.Vector3(a.pos.x + Math.sin(a.facing) * 9, 0, a.pos.z + Math.cos(a.facing) * 9);
    }
    this.lob(a, to, 0.26, 3.8, 95);
    if (a.isPlayer) this.sfx.grenadeThrow();
    if (this.isClient) this.net!.send({ t: 'gren', x: Math.round(to.x * 100) / 100, z: Math.round(to.z * 100) / 100 });
  }

  private throwTarget(a: Actor, v: THREE.Vector2): THREE.Vector3 {
    const len = 3 + Math.min(1, v.length()) * (GRENADE_RANGE - 3);
    const ang = Math.atan2(v.x, v.y);
    return new THREE.Vector3(a.pos.x + Math.sin(ang) * len, 0, a.pos.z + Math.cos(ang) * len);
  }

  /** Ground hints while aiming on touch: a strip for shots and supers, an arc for grenades. */
  private buildAimGuide(): void {
    const strip = new THREE.BoxGeometry(1, 0.02, 1);
    strip.translate(0, 0, 0.5);
    this.aimStrip = new THREE.Mesh(strip, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, depthWrite: false }));
    this.throwRing = new THREE.Mesh(
      new THREE.RingGeometry(3.4, 3.8, 40),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }),
    );
    this.throwRing.rotation.x = -Math.PI / 2;
    const fill = new THREE.Mesh(new THREE.CircleGeometry(3.4, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false }));
    fill.position.z = -0.01;
    this.throwRing.add(fill);
    const dotGeo = new THREE.SphereGeometry(0.13, 8, 6);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 11; i++) {
      const d = new THREE.Mesh(dotGeo, dotMat);
      this.throwDots.push(d);
      this.aimGuide.add(d);
    }
    this.aimGuide.add(this.aimStrip, this.throwRing);
    this.aimGuide.visible = false;
    this.scene.add(this.aimGuide);
  }

  private updateAimGuide(): void {
    const p = this.player, inp = this.input;
    const g = inp.btnAim.grenade, su = inp.btnAim.super;
    let mode: 'none' | 'shot' | 'super' | 'throw' = 'none';
    if (p.alive && this.endTimer < 0) {
      if (g.active && g.v.length() > 0.2 && p.grenades > 0) mode = 'throw';
      else if (su.active && su.v.length() > 0.2 && p.superCharge >= 1) mode = 'super';
      else if (inp.aimActive && inp.aimStick.length() > 0.15) mode = 'shot';
    }
    this.aimGuide.visible = mode !== 'none';
    if (mode === 'none') return;
    this.aimStrip.visible = mode !== 'throw';
    this.throwRing.visible = mode === 'throw';
    for (const d of this.throwDots) d.visible = mode === 'throw';
    if (mode === 'throw') {
      const to = this.throwTarget(p, g.v);
      this.throwRing.position.set(to.x, 0.07, to.z);
      for (let i = 0; i < this.throwDots.length; i++) {
        const k = (i + 1) / (this.throwDots.length + 1);
        this.throwDots[i].position.set(p.pos.x + (to.x - p.pos.x) * k, 1.4 + Math.sin(k * Math.PI) * 4 - k * 1.4, p.pos.z + (to.z - p.pos.z) * k);
      }
      return;
    }
    const sup = mode === 'super';
    const def = p.weapon.def;
    const len = sup ? (def.super === 'wave' ? 13 : def.super === 'dash' ? 11 : 18) : Math.min(def.range, 22);
    this.aimStrip.scale.set(sup ? 1.6 : 0.5, 1, len);
    this.aimStrip.position.set(p.pos.x, 0.06, p.pos.z);
    this.aimStrip.rotation.y = p.facing;
    (this.aimStrip.material as THREE.MeshBasicMaterial).color.setHex(sup ? 0xffd23f : 0xffffff);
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
    if (this.isClient) {
      for (const p of this.pickups) {
        if (p.active) animatePickup(p, this.time);
        else if (p.respawn > 0) showRespawn(p, this.time);
      }
      return;
    }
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
        } else if (p.kind === 'power') {
          // Showdown power cube: +10 % damage, +10 max HP (and heals that much)
          a.power++;
          a.maxHp += 10;
          a.hp += 10;
          if (a.isPlayer) {
            this.hud.popup(a.pos, `⚡ POWER ${a.power}`);
            this.sfx.pickup('power');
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
        this.net?.send({ t: 'pick', i: this.pickups.indexOf(p), a: this.actors.indexOf(a) });
        this.fx.sparkle(p.pos, p.kind === 'health' ? 0x5fe08a : p.kind === 'armor' ? 0x4f93ff : p.kind === 'power' ? 0x7dff4a : 0xffd23f);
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

  /** Confetti-like burst of blocks (modes use it for broken boxes). */
  burst(pos: THREE.Vector3, colors: number[]): void {
    this.fx.burst(pos, colors, 26, 7);
    this.sfx.death(this.volumeAt(pos));
  }

  /** Green screen edge while the player stands in poison gas. */
  setPoisoned(on: boolean): void {
    this.hud.setPoison(on);
  }

  private envSource = 'Zone';

  /** Damage from the environment (shrinking zone, poison gas). */
  envDamage(v: Actor, amount: number, source = 'Zone'): void {
    if (!v.alive) return;
    this.envSource = source;
    v.hp -= amount;
    if (v.isPlayer && this.time > this.envHurtAt) {
      this.envHurtAt = this.time + 0.6;
      this.hud.hurt();
      this.sfx.hurt();
    }
    if (v.hp <= 0) this.kill(v, null);
  }

  /** Swap a character's weapon (used by game modes); `level` forces an upgrade level (fair rounds). */
  setWeapon(a: Actor, def: WeaponDef, level?: number): void {
    a.weapon = new WeaponState(def, level ?? (a.isPlayer ? a.weapon.level : 1));
    a.loadout = [a.weapon];
    a.slot = 0;
    a.burstLeft = 0;
    a.model.setWeapon(def, a.isPlayer ? this.skins[def.id] : undefined);
    if (a.isPlayer) this.hud.setLoadout([def], 0);
  }

  /** Round modes: everyone back to the spawns with full health, shots in flight are gone. */
  respawnAll(): void {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles = [];
    for (const g of this.grenades) this.scene.remove(g.mesh, g.warn);
    this.grenades = [];
    for (const a of this.actors) {
      a.alive = false;
      a.dash = null;
      a.jump = null;
      a.superCharge = 0;
      a.power = 0;
    }
    for (const a of this.actors) this.respawn(a, true);
  }

  /** Round modes: a new set of containers drops into the arena. */
  setLayout(pieces: LayoutPiece[]): void {
    this.map.onLand ??= (pos, big) => {
      this.vfx.smoke(pos, big ? 1.4 : 0.8, big ? 10 : 5);
      this.addShake(big ? 0.12 : 0.05);
      if (big) this.sfx.land();
    };
    this.map.setLayout(this.scene, pieces, this.time);
    this.minimap?.rebake();
    for (const a of this.actors) a.brain?.reset();
  }

  announce(title: string, sub: string, sound: Sound = 'chime'): void {
    this.hud.banner(title, sub, 1.6);
    if (sound === 'chime') this.sfx.chime();
    else if (sound !== 'none') this.sfx.flag(sound);
    if (!this.isClient) this.net?.send({ t: 'say', title, sub, sound });
  }

  /** A flag capture counts for the quests of whoever made it. */
  creditCapture(a: Actor): void {
    if (a.isPlayer) this.stats.captures++;
    else if (a.peer) this.net?.send({ t: 'cap' }, { to: a.peer });
  }

  /** A message for one person only (you, or the friend who plays `a`). */
  announceFor(a: Actor, title: string, sub: string, sound: Sound = 'chime'): void {
    if (a.isPlayer) {
      this.hud.banner(title, sub, 1.6);
      if (sound === 'chime') this.sfx.chime();
      else if (sound !== 'none') this.sfx.flag(sound);
    } else if (a.peer) this.net?.send({ t: 'say', title, sub, sound }, { to: a.peer });
  }

  private damage(v: Actor, amount: number, by: Actor, dx: number, dz: number, crit = false): void {
    if (this.isClient || !v.alive || this.time < v.invulnUntil) return;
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
    if (by !== v) by.damageDealt += amount;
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
    v.lastAttacker = by;
    v.lastHurtAt = this.time;
    this.net?.send({ t: 'hit', v: this.actors.indexOf(v), by: this.actors.indexOf(by), n: Math.round(amount), c: crit, dx: Math.round(dx * 100) / 100, dz: Math.round(dz * 100) / 100, s: false });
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
    this.rec.kills.push({ t: this.time, by: by ? this.actors.indexOf(by) : -1, v: this.actors.indexOf(v) });
    if (this.endTimer < 0) this.mode.onKill(this, by, v);
    this.hud.killfeed(by, v, by ? by.weapon.def.name : this.envSource);
    this.net?.send({ t: 'kill', v: this.actors.indexOf(v), by: by ? this.actors.indexOf(by) : -1, w: by ? by.weapon.def.name : this.envSource });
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
    const w = this.netWinner ?? this.mode.winner();
    if (!this.isClient) this.net?.send({ t: 'end', w });
    const place = this.mode.placement?.();
    if (place !== undefined) {
      this.hud.banner(place === 1 ? 'SHOWDOWN WON!' : `#${place}`, place === 1 ? 'Your duo is the last one standing' : `Your duo finished #${place} of 5`, 3);
      if (place <= 2) this.sfx.win();
      else this.sfx.lose();
    } else if (this.mode.name === 'Mission') {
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
    // show the best multi-kill of the match before the results (not in missions)
    const best = this.mode.name === 'Mission' ? null : this.rec.bestPlay(this.actors.indexOf(this.player));
    if (best) this.startReplay(best);
    else this.sendResult();
  }

  /** MVP score: kills count most, damage and staying alive help. */
  private mvpScore(a: Actor): number {
    return a.kills * 100 + a.damageDealt * 0.5 - a.deaths * 30;
  }

  private sendResult(): void {
    this.replay = null;
    const w = this.netWinner ?? this.mode.winner();
    const p = this.player;
    const board: BoardRow[] = this.actors
      .filter((a) => this.net || a.brain || a.isPlayer)
      .map((a) => ({
        name: a.name, team: a.team, kills: a.kills, deaths: a.deaths, damage: Math.round(a.damageDealt),
        score: Math.round(this.mvpScore(a)), isPlayer: a.isPlayer, weapon: a.weapon.def.id, look: a.look,
      }))
      .sort((x, y) => y.score - x.score);
    this.onEnd({
      board,
      placement: this.mode.placement?.(),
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

  // ---------------------------------------------------------------- best-play replay

  private startReplay(best: BestPlay): void {
    for (const p of this.projectiles) p.mesh.visible = false;
    for (const g of this.grenades) this.scene.remove(g.mesh, g.warn);
    this.aimGuide.visible = false;
    this.playerRing.visible = false;
    const k = this.rec;
    const first = (arr: { t: number }[]) => Math.max(0, arr.findIndex((e) => e.t >= best.t0));
    this.replay = { ...best, t: best.t0, shotI: first(k.shots), boomI: first(k.booms), killI: first(k.kills), shown: 0, tracers: [] };
    if (k.shots.every((e) => e.t < best.t0)) this.replay.shotI = k.shots.length;
    if (k.booms.every((e) => e.t < best.t0)) this.replay.boomI = k.booms.length;
    const who = this.actors[best.by];
    this.hud.hide();
    this.hud.replay(true, who.isPlayer ? 'Your best play' : `Best play: ${who.name}`, `${who.weapon.def.name}`);
    this.camTarget.copy(who.pos);
    this.timeScale = 1;
  }

  skipReplay(): void {
    if (!this.replay) return;
    this.endReplay();
  }

  private endReplay(): void {
    for (const t of this.replay?.tracers ?? []) {
      t.mesh.visible = false;
      this.projPool.push(t.mesh);
    }
    this.hud.replay(false, '', '');
    this.sendResult();
  }

  private updateReplay(dtReal: number): void {
    const r = this.replay!;
    const dt = dtReal * 0.75;
    r.t += dt;
    const rec = this.rec;
    this.actors.forEach((a, i) => {
      a.hpBar.root.visible = false;
      if (a.shieldMesh) a.shieldMesh.visible = false;
      const s = rec.sample(r.t, i);
      if (!s) {
        a.model.root.visible = false;
        return;
      }
      const moved = Math.hypot(s.x - a.pos.x, s.z - a.pos.z) / Math.max(1e-4, dt);
      a.pos.set(s.x, 0, s.z);
      a.facing = s.f;
      a.alive = s.alive;
      a.model.root.visible = s.alive;
      a.model.root.position.set(s.x, s.y, s.z);
      a.model.root.rotation.y = s.f;
      a.model.update(dt, Math.min(1.2, moved / BASE_SPEED));
    });
    const focus = this.actors[r.by];
    // shots, explosions and kills from the recording
    while (r.shotI < rec.shots.length && rec.shots[r.shotI].t <= r.t) {
      const e = rec.shots[r.shotI++];
      const mesh = this.projPool.pop() ?? new THREE.Mesh(this.projGeo);
      let mat = this.projMats.get(e.color);
      if (!mat) {
        mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(e.color).multiplyScalar(3) });
        this.projMats.set(e.color, mat);
      }
      mesh.material = mat;
      mesh.scale.set(e.size / 0.14, e.size / 0.14, 1);
      mesh.rotation.y = e.ang;
      mesh.position.set(e.x, GUN_Y, e.z);
      mesh.visible = true;
      if (!mesh.parent) this.scene.add(mesh);
      r.tracers.push({ mesh, x: e.x, z: e.z, dx: Math.sin(e.ang), dz: Math.cos(e.ang), speed: e.speed, life: e.range, owner: e.owner });
      if (e.owner === r.by) {
        this.fx.muzzle(e.x, GUN_Y, e.z, e.ang, e.color);
        this.sfx.shot(1, 0.5, this.actors[e.owner]?.weapon.def.id ?? 'rifle');
      }
    }
    for (let i = r.tracers.length - 1; i >= 0; i--) {
      const t = r.tracers[i];
      const step = t.speed * dt;
      t.x += t.dx * step;
      t.z += t.dz * step;
      t.life -= step;
      let dead = t.life <= 0 || this.map.solidAt(t.x, t.z);
      if (!dead) {
        for (let j = 0; j < this.actors.length; j++) {
          const o = this.actors[j];
          if (j === t.owner || !o.alive || o.squad === this.actors[t.owner]?.squad) continue;
          if (Math.hypot(o.pos.x - t.x, o.pos.z - t.z) < RADIUS + 0.15) {
            this.fx.sparks(t.x, GUN_Y, t.z, 0xffffff, 4);
            o.model.hitFlash();
            dead = true;
            break;
          }
        }
      }
      if (dead) {
        t.mesh.visible = false;
        this.projPool.push(t.mesh);
        r.tracers.splice(i, 1);
      } else t.mesh.position.set(t.x, GUN_Y, t.z);
    }
    while (r.boomI < rec.booms.length && rec.booms[r.boomI].t <= r.t) {
      const b = rec.booms[r.boomI++];
      const at = new THREE.Vector3(b.x, 0, b.z);
      this.vfx.explosion(at, b.r, b.color);
      this.sfx.boom(0.6);
      this.shake = Math.min(1, this.shake + 0.4);
    }
    while (r.killI < rec.kills.length && rec.kills[r.killI].t <= r.t) {
      const k = rec.kills[r.killI++];
      const v = this.actors[k.v];
      if (v) this.fx.burst(v.pos, [TEAM_COLORS[v.team], TEAM_COLORS[v.team], 0x2a2f45, 0xffd7a8]);
      if (k.by === r.by) {
        r.shown++;
        this.hud.replayKill(r.shown >= 2 ? MULTI_NAMES[Math.min(r.shown, 5)] : 'KILL');
        this.sfx.kill(r.shown);
        this.hitstop = 0.08;
        this.shake = Math.min(1, this.shake + 0.3);
      }
    }
    this.fx.update(dt);
    this.vfx.update(dt);
    // cinematic camera: low and close behind the star of the replay
    const k = 1 - Math.exp(-4 * dtReal);
    this.camTarget.x += (focus.pos.x - this.camTarget.x) * k;
    this.camTarget.z += (focus.pos.z - this.camTarget.z) * k;
    const c = this.camera;
    const orbit = Math.sin(r.t * 0.35) * 3;
    c.position.set(this.camTarget.x + orbit, 15, this.camTarget.z + 11);
    c.lookAt(this.camTarget.x, 1, this.camTarget.z);
    if (this.shake > 0) {
      c.position.x += (Math.random() - 0.5) * this.shake * 0.3;
      c.position.y += (Math.random() - 0.5) * this.shake * 0.3;
      this.shake = Math.max(0, this.shake - dtReal * 4);
    }
    if (r.t >= r.t1) this.endReplay();
  }

  private updateHud(now: number): void {
    const p = this.player, w = p.weapon;
    this.hud.setScores(this.mode.scores, this.mode.goalText, this.mode.scoreLabels);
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

  // ---------------------------------------------------------------- friends match

  /** This device only shows the match; a friend's phone (the host) simulates it. */
  get isClient(): boolean {
    return this.net?.role === 'client';
  }

  private actorOf(peer: string): Actor | undefined {
    return this.actors.find((a) => a.peer === peer);
  }

  /** Smoothly move a character towards where the network says it is. */
  private glide(a: Actor, dt: number): void {
    const now = this.time;
    a.weapon.update(now);
    this.updateShieldMesh(a, now);
    if (!a.alive || !a.netTo) return;
    a.dash = null;
    const t = a.netTo;
    const dx = t.x - a.pos.x, dz = t.z - a.pos.z;
    const k = dx * dx + dz * dz > 36 ? 1 : 1 - Math.exp(-16 * dt);
    a.pos.x += dx * k;
    a.pos.z += dz * k;
    if (dt > 0) a.vel.set((dx * k) / dt, 0, (dz * k) / dt);
    a.facing += angleDiff(a.facing, t.f) * (1 - Math.exp(-20 * dt));
    const speed01 = Math.min(1.2, Math.hypot(a.vel.x, a.vel.z) / BASE_SPEED);
    a.model.root.position.set(a.pos.x, t.y, a.pos.z);
    a.model.root.rotation.y = a.facing;
    a.model.reloading = a.weapon.isReloading();
    a.model.update(dt, t.y > 0.05 ? 0 : speed01);
    a.model.root.visible = now > a.invulnUntil || Math.floor(now * 14) % 2 === 0;
  }

  /** Host: a friend's hero. They move it themselves; we keep score, respawns and supers. */
  private updateRemote(a: Actor, dt: number, now: number): void {
    if (!a.alive) {
      a.weapon.update(now);
      if (now >= a.respawnAt && this.endTimer < 0 && this.mode.canRespawn(this, a)) this.respawn(a, false);
      return;
    }
    if (now > a.rapidUntil && a.weapon.rateMul !== 1) {
      a.weapon.rateMul = 1;
      a.weapon.freeAmmo = false;
    }
    if (a.dash) {
      a.dash.t -= dt;
      if (a.dash.t <= 0) {
        a.dash = null;
        this.explode(a.pos, 4.4, 95, a, 0x9fc4ff, 7);
      }
    }
    this.glide(a, dt);
  }

  /** Host: send the world; friend: send where my hero is. */
  private netTick(dtReal: number): void {
    this.netAcc += dtReal;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    if (this.isClient) {
      if (this.netAcc < 1 / 30) return;
      this.netAcc = 0;
      const p = this.player;
      if (!p.alive) return;
      this.net!.send({ t: 'in', x: r2(p.pos.x), z: r2(p.pos.z), f: r2(p.facing), vx: r2(p.vel.x), vz: r2(p.vel.z), y: r2(p.model.root.position.y), l: p.life }, { fast: true });
      return;
    }
    if (this.netAcc < 0.05) return;
    this.netAcc = 0;
    const now = this.time;
    const snap: Snapshot = {
      t: 'snap',
      time: r2(now),
      scores: [...this.mode.scores] as [number, number],
      left: r2(this.mode.timeLeft),
      actors: this.actors.map((a): ActorSnap => {
        const sh = now < a.shieldUntil ? Math.ceil(a.shieldHp) : 0;
        return [
          r2(a.pos.x), r2(a.pos.z), r2(a.facing), r2(a.model.root.position.y), a.alive ? 1 : 0,
          Math.ceil(a.hp), a.maxHp, Math.ceil(a.armor), sh, sh ? r2(a.shieldUntil - now) : 0,
          a.weapon.def.id, a.kills, a.deaths, Math.round(a.damageDealt), r2(a.superCharge),
          a.grenades, a.life, a.alive ? 0 : r2(Math.max(0, a.respawnAt - now)), a.power, r2(Math.max(0, a.slowUntil - now)),
        ];
      }),
      pk: this.pickups.map((p) => (p.active ? '1' : '0')).join(''),
      mode: this.mode.netWrite?.(this),
    };
    this.net!.send(snap, { fast: true });
  }

  /** Something arrived from the party. `from` is the sender's party id (host side). */
  onNet(m: GameMsg, from = ''): void {
    if (this.isClient) this.clientMsg(m);
    else this.hostMsg(m, from);
  }

  private hostMsg(m: GameMsg, from: string): void {
    const a = this.actorOf(from);
    if (!a) return;
    const now = this.time;
    switch (m.t) {
      case 'in':
        if (m.l !== a.life || !a.alive) return;
        a.netTo = { x: m.x, z: m.z, f: m.f, y: m.y };
        a.facing = m.f;
        break;
      case 'shot': {
        if (!a.alive || this.endTimer >= 0 || this.frozen) return;
        const w = a.loadout.find((x) => x.def.id === m.w) ?? a.weapon;
        this.volley(a, m.x, m.z, m.an.slice(0, 12), w.def, this.shotDamage(a, w));
        this.net!.send({ t: 'shot', a: this.actors.indexOf(a), x: m.x, z: m.z, an: m.an, w: w.def.id }, { except: from });
        break;
      }
      case 'super':
        if (!a.alive || a.superCharge < 0.95 || this.frozen) return;
        a.facing = m.f;
        this.useSuper(a, now);
        break;
      case 'gren':
        if (!a.alive || a.grenades <= 0 || now < a.grenadeReadyAt - 0.5 || this.frozen) return;
        a.grenadeReadyAt = now + 2;
        a.grenades--;
        this.lob(a, new THREE.Vector3(m.x, 0, m.z), 0.26, 3.8, 95);
        break;
      case 'quit':
        this.dropPeer(from);
        break;
      case 'swap':
        if (a.loadout.length < 2 || m.s === a.slot || !a.loadout[m.s]) return;
        a.slot = m.s;
        a.weapon = a.loadout[m.s];
        a.burstLeft = 0;
        a.model.setWeapon(a.weapon.def);
        break;
    }
  }

  /** Host: a friend left mid-match, a bot takes over their hero. */
  dropPeer(peer: string): void {
    const a = this.actorOf(peer);
    if (!a) return;
    a.peer = undefined;
    a.human = false;
    a.netTo = null;
    a.brain = new BotBrain(a, this.difficulty);
    this.hud.banner(`${a.name} left`, 'A bot takes over', 1.6);
  }

  private clientMsg(m: GameMsg): void {
    const A = (i: number | undefined) => (i === undefined || i < 0 ? undefined : this.actors[i]);
    switch (m.t) {
      case 'snap':
        this.applySnap(m);
        break;
      case 'shot': {
        const a = A(m.a);
        if (a && a !== this.player) this.volley(a, m.x, m.z, m.an, weaponById(m.w), 0);
        break;
      }
      case 'super': {
        const a = A(m.a);
        if (!a || a === this.player) return;
        a.facing = m.f;
        this.useSuper(a, this.time);
        break;
      }
      case 'lob': {
        const a = A(m.a);
        if (a) this.lob(a, new THREE.Vector3(m.x, 0, m.z), m.s, m.r, 0, m.c);
        break;
      }
      case 'boom':
        this.boomFx(new THREE.Vector3(m.x, 0, m.z), m.r, m.c);
        break;
      case 'crate':
        if (this.map.damageCrate(m.x, m.z, 1e6)) {
          this.fx.burst(new THREE.Vector3(m.x, 0, m.z), [this.map.def.theme.crate, 0x8b5a2b, 0xe8b56f], 30, 6);
          this.sfx.death(this.volumeAt(new THREE.Vector3(m.x, 0, m.z)));
        }
        break;
      case 'hit': {
        const v = A(m.v), by = A(m.by);
        if (!v) return;
        v.model.hitFlash();
        v.model.flinch();
        if (by === this.player && v !== this.player) {
          if (this.settings.damageNumbers) this.hud.damageNumber(v.pos, m.n, v.hp - m.n <= 0, m.c);
          this.hud.hitMarker();
          if (m.c) {
            this.sfx.crit();
            this.stats.crits++;
          } else this.sfx.hit();
        }
        if (v === this.player) {
          this.hud.hurt();
          this.addShake(0.35);
          this.buzz(35);
          this.sfx.hurt();
          v.vel.x += m.dx * 3;
          v.vel.z += m.dz * 3;
        }
        break;
      }
      case 'kill': {
        const v = A(m.v), by = A(m.by) ?? null;
        if (!v) return;
        v.alive = false;
        v.hp = 0;
        v.model.root.visible = false;
        if (v.shieldMesh) v.shieldMesh.visible = false;
        this.fx.burst(v.pos, [TEAM_COLORS[v.team], TEAM_COLORS[v.team], 0x2a2f45, 0xffd7a8]);
        this.sfx.death(this.volumeAt(v.pos), v.model.root.scale.x > 1.2);
        this.rec.kills.push({ t: this.time, by: m.by, v: m.v });
        this.hud.killfeed(by, v, m.w);
        if (v === this.player) this.streak = 0;
        if (by === this.player) {
          this.countStreak();
          this.sfx.kill(this.multi);
          this.addShake(0.25);
          this.hitstop = 0.07;
          this.buzz([25, 40, 45]);
        }
        break;
      }
      case 'pick': {
        const p = this.pickups[m.i], a = A(m.a);
        if (!p) return;
        p.active = false;
        p.respawnAt = this.time + p.respawn;
        if (p.respawn > 0) showRespawn(p, this.time);
        else p.mesh.visible = false;
        this.fx.sparkle(p.pos, p.kind === 'health' ? 0x5fe08a : p.kind === 'armor' ? 0x4f93ff : p.kind === 'power' ? 0x7dff4a : 0xffd23f);
        if (a === this.player) {
          const text = p.kind === 'health' ? `+${p.value} ❤` : p.kind === 'armor' ? '+50 🛡' : p.kind === 'grenade' ? '+1 💣' : p.kind === 'shield' ? 'SHIELD' : p.kind === 'power' ? '⚡ POWER' : '';
          if (text) this.hud.popup(a.pos, text);
          if (p.kind === 'shield') this.giveShield(a);
          this.sfx.pickup(p.kind);
          this.stats.pickups++;
        }
        break;
      }
      case 'say':
        this.hud.banner(m.title, m.sub, 1.6);
        if (m.sound === 'chime') this.sfx.chime();
        else if (m.sound !== 'none') this.sfx.flag(m.sound as Parameters<Sfx['flag']>[0]);
        break;
      case 'cap':
        this.stats.captures++;
        break;
      case 'end':
        if (this.endTimer >= 0 || this.finished) return;
        this.netWinner = m.w;
        this.startEnding();
        break;
    }
  }

  /** Friend: take over the host's view of the world. */
  private applySnap(s: Snapshot): void {
    const now = this.time;
    this.mode.scores = s.scores;
    this.mode.timeLeft = s.left;
    s.actors.forEach((d, i) => {
      const a = this.actors[i];
      if (!a) return;
      const [x, z, f, y, alive, hp, maxHp, armor, sh, shT, w, kills, deaths, dmg, sc, gren, life, respIn, power, slow] = d;
      a.hp = hp;
      a.maxHp = maxHp;
      a.armor = armor;
      a.shieldHp = sh;
      a.shieldUntil = sh > 0 ? now + shT : 0;
      if (sh > 0) this.ensureShieldMesh(a);
      a.kills = kills;
      a.deaths = deaths;
      a.damageDealt = dmg;
      a.power = power;
      // weapon changed on the host (Gun Game, or a friend swapped)
      if (w !== a.weapon.def.id) {
        const slot = a.loadout.findIndex((x) => x.def.id === w);
        if (slot < 0) this.setWeapon(a, weaponById(w));
        else if (a !== this.player) {
          a.slot = slot;
          a.weapon = a.loadout[slot];
          a.model.setWeapon(a.weapon.def);
        }
      }
      if (a === this.player) {
        a.superCharge = sc;
        if (sc >= 1 && !a.superReadyShown) {
          a.superReadyShown = true;
          this.sfx.superReady();
          this.hud.popup(a.pos, 'SUPER READY');
          this.buzz(40);
        }
        a.grenades = gren;
        a.slowUntil = slow > 0 ? now + slow : 0;
        if (!alive) {
          a.alive = false;
          a.model.root.visible = false;
          a.respawnAt = now + respIn;
        } else if (life !== a.life || !a.alive) {
          // the host respawned us: jump to the spawn point
          a.life = life;
          a.alive = true;
          a.pos.set(x, 0, z);
          a.vel.set(0, 0, 0);
          a.facing = f;
          a.invulnUntil = now + 1.5;
          a.burstLeft = 0;
          for (const ws of a.loadout) ws.refill();
          a.model.root.visible = true;
          a.model.root.position.copy(a.pos);
          this.fx.sparkle(a.pos, TEAM_COLORS[a.team]);
        }
        return;
      }
      a.netTo = { x, z, f, y };
      if (alive && !a.alive) {
        a.alive = true;
        a.pos.set(x, 0, z);
        a.facing = f;
        a.invulnUntil = now + 1.5;
        a.model.root.visible = true;
        if (life > 1) this.fx.sparkle(a.pos, TEAM_COLORS[a.team]);
      } else if (!alive && a.alive) {
        a.alive = false;
        a.model.root.visible = false;
      }
      a.life = life;
    });
    for (let i = 0; i < this.pickups.length && i < s.pk.length; i++) {
      const p = this.pickups[i], on = s.pk[i] === '1';
      if (on && !p.active) {
        p.active = true;
        p.mesh.visible = true;
        p.spawnT = now;
        showRespawn(p, now);
      } else if (!on && p.active) {
        p.active = false;
        p.respawnAt = now + p.respawn;
        if (p.respawn <= 0) p.mesh.visible = false;
      }
    }
    if (s.mode !== undefined) this.mode.netRead?.(this, s.mode);
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      // shared, cached materials (containers, crates ...) are still used by the menu and the next match
      for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) if (!x.userData.shared) x.dispose();
    });
    this.fx.dispose();
    this.vfx.dispose();
    this.projMats.forEach((m) => m.dispose());
  }
}
