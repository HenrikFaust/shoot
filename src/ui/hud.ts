import * as THREE from 'three';
import { viewport } from '../viewport';
import { Actor, TEAM_CSS } from '../game/actor';
import type { WeaponDef } from '../game/weapons';
import { weaponIcon } from './weaponIcons';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

interface Floater {
  el: HTMLElement;
  pos: THREE.Vector3;
  t: number;
  dur: number;
  rise: number;
}

/** DOM overlay: scores, health, ammo, kill feed, damage numbers. */
export class Hud {
  private root = $('hud');
  private scoreA = $('scoreA');
  private scoreB = $('scoreB');
  private timer = $('timer');
  private goal = $('goal');
  private feed = $('killfeed');
  private center = $('center');
  private centerTitle = $('centerTitle');
  private centerSub = $('centerSub');
  private hpFill = $('hpFill');
  private hpText = $('hpText');
  private armorEl = $('armor');
  private armorFill = $('armorFill');
  private weaponName = $('weaponName');
  private switcher = $('weaponSwitch');
  private ammo = $('ammo');
  private reloadBar = $('reloadBar');
  private weaponEl = $('weapon');
  private reloadBtn = $('reloadBtn');
  private wasReloading = false;
  private floaters = $('floaters');
  private crosshair = $('crosshair');
  private vignette = $('vignette');
  private poisonFx = $('poisonFx');

  private objectives = $('objectives');
  readonly minimapCanvas = $('minimap') as HTMLCanvasElement;
  private streakEl = $('streak');
  private streakT = 0;
  private superBtn = $('superBtn');
  private grenadeBtn = $('grenadeBtn');
  private scorebar = $('scorebar');
  private floats: Floater[] = [];
  private last: Record<string, string> = {};
  private bannerT = 0;
  private hurtT = 0;
  private hitT = 0;
  private lowHp = false;
  private v = new THREE.Vector3();

  show(): void {
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  reset(): void {
    this.feed.innerHTML = '';
    this.floaters.innerHTML = '';
    this.floats = [];
    this.last = {};
    this.bannerT = 0;
    this.center.className = '';
  }

  private text(el: HTMLElement, key: string, value: string): void {
    if (this.last[key] !== value) {
      this.last[key] = value;
      el.textContent = value;
    }
  }

  setScores(s: [number, number], goal: string, labels?: [string, string]): void {
    const a = String(s[0]), b = String(s[1]);
    const lk = labels ? labels.join('|') : '';
    if (this.last.labels !== lk) {
      this.last.labels = lk;
      this.scorebar.classList.toggle('labelled', !!labels);
      this.scoreA.dataset.label = labels?.[0] ?? '';
      this.scoreB.dataset.label = labels?.[1] ?? '';
    }
    if (this.last.sa !== a && this.last.sa !== undefined) this.bump(this.scoreA);
    if (this.last.sb !== b && this.last.sb !== undefined) this.bump(this.scoreB);
    this.text(this.scoreA, 'sa', a);
    this.text(this.scoreB, 'sb', b);
    this.text(this.goal, 'goal', goal);
  }

  private bump(el: HTMLElement): void {
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  setObjectives(list: { text: string; done: boolean; active: boolean }[] | null): void {
    const key = list ? list.map((o) => `${o.text}|${o.done}|${o.active}`).join(';') : '';
    if (this.last.obj === key) return;
    this.last.obj = key;
    this.objectives.classList.toggle('hidden', !list);
    this.scorebar.classList.toggle('hidden', !!list);
    this.goal.classList.toggle('hidden', !!list);
    if (!list) return;
    this.objectives.innerHTML = '';
    for (const o of list) {
      const li = document.createElement('div');
      li.className = 'obj' + (o.done ? ' done' : '') + (o.active ? ' active' : '');
      li.textContent = o.text;
      this.objectives.appendChild(li);
    }
  }

  setSuper(charge: number, name: string): void {
    const pct = Math.round(charge * 100);
    const key = `${pct}|${name}`;
    if (this.last.super === key) return;
    this.last.super = key;
    this.superBtn.style.setProperty('--p', `${pct}%`);
    this.superBtn.classList.toggle('ready', charge >= 1);
    this.superBtn.title = name;
    this.superBtn.querySelector('small')!.textContent = charge >= 1 ? name : `${pct}%`;
  }

  setGrenades(n: number): void {
    if (this.last.gren === String(n)) return;
    this.last.gren = String(n);
    this.grenadeBtn.querySelector('b')!.textContent = String(n);
    this.grenadeBtn.classList.toggle('empty', n === 0);
  }

  showMinimap(on: boolean): void {
    this.minimapCanvas.classList.toggle('hidden', !on);
    document.body.classList.toggle('has-minimap', on);
  }

  streak(title: string, sub: string, tier = 0, count = 0): void {
    const el = this.streakEl;
    el.className = tier ? `t${tier}` : '';
    // multi-kills: rays behind the words and one pip per kill
    const pips = tier ? `<div class="sk-pips">${'<i></i>'.repeat(Math.min(count, 6))}</div>` : '';
    el.innerHTML = `${tier ? '<div class="sk-rays"></div>' : ''}<b></b>${pips}<small></small>`;
    el.querySelector('b')!.textContent = title;
    el.querySelector('small')!.textContent = sub;
    void el.offsetWidth;
    el.classList.add('show');
    if (tier) {
      this.root.classList.remove('multiflash');
      void this.root.offsetWidth;
      this.root.classList.add('multiflash');
    }
    this.streakT = 2;
  }

  setTimer(sec: number, countdown = true): void {
    const s = Math.ceil(sec);
    this.text(this.timer, 'timer', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    this.timer.classList.toggle('urgent', countdown && s <= 30);
  }

  setArmor(v: number): void {
    const key = String(Math.ceil(v));
    if (this.last.armor === key) return;
    this.last.armor = key;
    this.armorEl.classList.toggle('hidden', v <= 0);
    this.armorFill.style.width = `${(v / 50) * 100}%`;
  }

  setHp(hp: number, max: number): void {
    const v = Math.max(0, Math.ceil(hp));
    const pct = (v / max) * 100;
    if (this.last.hp !== String(v)) {
      this.hpFill.style.width = `${pct}%`;
      this.text(this.hpText, 'hp', String(v));
      this.hpFill.classList.toggle('low', pct <= 35);
    }
    this.lowHp = v > 0 && pct <= 35;
  }

  /** Letterboxed "best play" overlay shown before the results. */
  replay(on: boolean, title: string, sub: string): void {
    const el = $('replayBar');
    el.classList.toggle('hidden', !on);
    if (!on) return;
    $('rbTitle').textContent = title;
    $('rbSub').textContent = sub;
    $('rbKill').textContent = '';
  }

  replayKill(text: string): void {
    const el = $('rbKill');
    el.textContent = text;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }

  setPoison(on: boolean): void {
    if (this.last.poison === String(on)) return;
    this.last.poison = String(on);
    this.poisonFx.classList.toggle('on', on);
  }

  setWeapon(name: string): void {
    this.text(this.weaponName, 'wn', name);
  }

  /** Weapon switcher at the top: current weapon big, the other one small next to it. */
  setLoadout(defs: WeaponDef[], slot: number): void {
    this.setWeapon(defs[slot].name);
    const el = this.switcher;
    el.classList.toggle('hidden', defs.length < 2);
    if (defs.length < 2) return;
    el.innerHTML = defs.map((d, i) => `<div class="ws-slot${i === slot ? ' on' : ''}"">
      <img src="${weaponIcon(d.id)}" alt=""><span>${d.name}</span><em>${i === 0 ? 'Primary' : 'Secondary'}</em></div>`).join('') + '<i class="ws-hint">⇆</i>';
    el.classList.remove('swapped');
    void el.offsetWidth;
    el.classList.add('swapped');
  }

  /** reload < 0 means not reloading, otherwise progress 0..1 */
  setAmmo(ammo: number, mag: number, reload: number): void {
    const reloading = reload >= 0;
    this.text(this.ammo, 'ammo', reloading ? 'RELOAD' : `${ammo} / ${mag}`);
    this.ammo.classList.toggle('empty', ammo === 0 || reloading);
    this.reloadBar.style.width = reloading ? `${reload * 100}%` : '0%';
    if (reloading !== this.wasReloading) {
      this.wasReloading = reloading;
      this.weaponEl.classList.toggle('reloading', reloading);
      if (!reloading && ammo > 0) {
        // fresh magazine: the ammo count pops
        this.weaponEl.classList.remove('reloaded');
        void this.weaponEl.offsetWidth;
        this.weaponEl.classList.add('reloaded');
      }
    }
    if (reloading) this.reloadBtn.style.setProperty('--rl', `${Math.round(reload * 360)}deg`);
    this.reloadBtn.classList.toggle('busy', reloading);
  }

  killfeed(by: Actor | null, victim: Actor, weapon: string): void {
    const row = document.createElement('div');
    row.className = 'kf' + (by?.isPlayer || victim.isPlayer ? ' mine' : '');
    const k = document.createElement('b');
    k.textContent = by ? by.name : '☠';
    k.style.color = by ? TEAM_CSS[by.team] : '#ffd23f';
    const w = document.createElement('span');
    w.textContent = ` ${weapon} `;
    const vi = document.createElement('b');
    vi.textContent = victim.name;
    vi.style.color = TEAM_CSS[victim.team];
    row.append(k, w, vi);
    this.feed.prepend(row);
    while (this.feed.children.length > 5) this.feed.lastElementChild!.remove();
    setTimeout(() => row.classList.add('out'), 4000);
    setTimeout(() => row.remove(), 4400);
  }

  /** Big temporary message in the middle of the screen. */
  banner(title: string, sub: string, dur: number): void {
    this.bannerT = dur;
    this.centerTitle.textContent = title;
    this.centerSub.textContent = sub;
    this.center.className = 'banner';
  }

  /** Persistent status line (e.g. respawn countdown); ignored while a banner shows. */
  status(title: string, sub: string): void {
    if (this.bannerT > 0) return;
    if (!title) {
      if (this.center.className) this.center.className = '';
      return;
    }
    this.text(this.centerTitle, 'ct', title);
    this.text(this.centerSub, 'cs', sub);
    this.center.className = 'status';
  }

  damageNumber(pos: THREE.Vector3, amount: number, lethal: boolean, crit = false): void {
    this.float(pos, `${Math.round(amount)}${crit ? '!' : ''}`, lethal ? 'dmg lethal' : crit ? 'dmg crit' : 'dmg', crit ? 0.9 : 0.75, crit ? 2.8 : 2.2);
  }

  popup(pos: THREE.Vector3, text: string): void {
    this.float(pos, text, 'coin', 1.1, 3.4);
  }

  private float(pos: THREE.Vector3, text: string, cls: string, dur: number, rise: number): void {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    this.floaters.appendChild(el);
    const jitter = new THREE.Vector3((Math.random() - 0.5) * 0.8, 2.6, (Math.random() - 0.5) * 0.4);
    this.floats.push({ el, pos: pos.clone().add(jitter), t: 0, dur, rise });
  }

  hitMarker(): void {
    this.hitT = 0.12;
  }

  hurt(): void {
    this.hurtT = 0.35;
  }

  crosshairAt(x: number, y: number, show: boolean): void {
    this.crosshair.style.display = show ? 'block' : 'none';
    if (show) this.crosshair.style.transform = `translate(${x}px, ${y}px)`;
  }

  update(dt: number, camera: THREE.Camera): void {
    const W = viewport.w, H = viewport.h;
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      if (f.t >= f.dur) {
        f.el.remove();
        this.floats.splice(i, 1);
        continue;
      }
      const k = f.t / f.dur;
      this.v.copy(f.pos);
      this.v.y += f.rise * (1 - (1 - k) * (1 - k));
      this.v.project(camera);
      const x = ((this.v.x + 1) / 2) * W;
      const y = ((1 - this.v.y) / 2) * H;
      const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.7 : 1.3 - Math.min(0.3, (k - 0.15) * 1.5);
      f.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${pop})`;
      f.el.style.opacity = String(k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1);
    }

    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.center.className = '';
    }

    this.streakT -= dt;
    if (this.streakT <= 0) this.streakEl.classList.remove('show');
    this.hurtT = Math.max(0, this.hurtT - dt);
    const vig = Math.max(this.hurtT / 0.35, this.lowHp ? 0.35 + Math.sin(performance.now() / 180) * 0.1 : 0);
    this.vignette.style.opacity = String(vig);

    this.hitT = Math.max(0, this.hitT - dt);
    this.crosshair.classList.toggle('hit', this.hitT > 0);
  }
}
