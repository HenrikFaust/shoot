import './style.css';
import * as THREE from 'three';
import { Game, MatchOptions, MatchResult } from './game/Game';
import { Input } from './game/input';
import { Sfx } from './game/audio';
import { Hud } from './ui/hud';
import { MenuScene, WEAPON_COLORS } from './ui/menuScene';
import { loadAssets } from './game/assets';
import { MODE_COLORS, modeArt } from './ui/modeArt';
import { mapThumb, renderMapThumbs } from './ui/mapThumbs';
import { DIFFICULTIES } from './game/bot';
import { WEAPONS, levelStats, weaponById } from './game/weapons';
import { MAPS, mapById } from './game/maps';
import { MODES } from './game/modes';
import { loadSave, rankInfo, writeSave } from './save';
import {
  CAMPAIGN_INTRO, CAMPAIGN_TITLE, HP_PER_LEVEL, MAX_LEVEL, MISSIONS, Mission, SPEED_PER_LEVEL, WEAPON_PRICES,
  applyOutcome, missionOutcome, missionUnlocked, starTexts, upgradeCost, weaponUpgradeCost,
} from './campaign';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

type Screen = 'home' | 'quick' | 'campaign' | 'armory' | 'weaponPage';
const PAGES: Screen[] = ['home', 'quick', 'campaign', 'armory', 'weaponPage'];
const MODALS = ['brief', 'pause', 'end'];

// ---------------------------------------------------------------- setup

const canvas = $('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const input = new Input($('touch'), $('stickL'), $('stickR'), $('reloadBtn'));
const hud = new Hud();
const sfx = new Sfx();
// load the 3D models before the first menu is built
await loadAssets((done, total) => {
  const el = document.getElementById('loadingBar');
  if (el) el.style.width = `${(done / total) * 100}%`;
});
document.getElementById('loading')?.remove();
const menu = new MenuScene();
const save = loadSave();
const camp = save.campaign;

let game: Game | null = null;
let screen: Screen = 'home';
let armoryFrom: Screen = 'home';
/** quick play picks any weapon; the campaign buys and levels them */
let armoryCtx: 'quick' | 'campaign' = 'campaign';
let weaponId = 'pistol';
let briefMission = 0;
let lastMatch: { opts: MatchOptions; mission: Mission | null; returnTo?: Screen } | null = null;

document.body.classList.toggle('touch', input.isTouch);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  const aspect = window.innerWidth / window.innerHeight;
  menu.resize(aspect);
  game?.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

function persist() {
  writeSave(save);
  renderChips();
}

// ---------------------------------------------------------------- navigation

function go(to: Screen) {
  screen = to;
  for (const p of PAGES) $(p).classList.toggle('hidden', p !== to);
  for (const m of MODALS) $(m).classList.add('hidden');
  menu.setView(to === 'armory' ? 'armory' : to === 'weaponPage' ? 'weapon' : 'lobby', weaponId);
  menu.hovered = null;
  menu.setHeroWeapon(camp.equipped);
  renderChips();
  if (to === 'quick') renderQuick();
  if (to === 'home') renderHome();
  if (to === 'campaign') renderCampaign();
  if (to === 'armory') {
    renderArmoryLabels(true);
    $('armoryTag').textContent = armoryCtx === 'quick' ? 'Schnelles Spiel · alles frei' : 'Kampagne · kaufen & verbessern';
    $('armoryMoney').classList.toggle('hidden', armoryCtx === 'quick');
  }
  if (to === 'weaponPage') renderWeaponPage();
}

document.querySelectorAll<HTMLElement>('[data-go]').forEach((el) => {
  el.addEventListener('click', () => {
    sfx.unlock();
    const to = el.dataset.go as Screen;
    if (el.classList.contains('back')) sfx.back();
    else sfx.ui();
    if (to === 'armory' && screen !== 'weaponPage') {
      armoryFrom = screen;
      armoryCtx = el.dataset.ctx === 'quick' || screen === 'quick' || screen === 'home' ? 'quick' : 'campaign';
    }
    go(to);
  });
});
$('armoryBack').addEventListener('click', () => {
  sfx.back();
  go(armoryFrom === 'armory' || armoryFrom === 'weaponPage' ? 'home' : armoryFrom);
});

function renderChips() {
  const { rank } = rankInfo(camp.xp);
  document.querySelectorAll('.cRank').forEach((e) => (e.textContent = String(rank)));
  document.querySelectorAll('.cMoney').forEach((e) => (e.textContent = String(camp.money)));
  const done = MISSIONS.filter((m) => (camp.stars[m.id] ?? 0) > 0).length;
  $('navCampaign').textContent = `Mission ${Math.min(done + 1, MISSIONS.length)} von ${MISSIONS.length} · Geld · Upgrades`;
}

function seg(el: HTMLElement, items: { id: string; label: string }[], current: string, pick: (id: string) => void) {
  el.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.textContent = it.label;
    b.className = it.id === current ? 'selected' : '';
    b.onclick = () => { sfx.select(); pick(it.id); };
    el.appendChild(b);
  }
}

// ---------------------------------------------------------------- quick play

function renderHome() {
  const q = save.quick;
  const mode = MODES.find((m) => m.id === q.mode) ?? MODES[0];
  $('homeModeArt').innerHTML = modeArt(mode.id, 64);
  $('homeModeArt').style.background = MODE_COLORS[mode.id];
  $('homeMode').textContent = mode.name;
  $('homeMap').textContent = `${mapById(q.map).name} · Gegner ${DIFFICULTIES.find((d) => d.id === q.difficulty)?.name ?? ''}`;
  $('homeWeapon').textContent = weaponById(q.weapon).name;
}

function startQuick() {
  const q = save.quick;
  startMatch({ mode: q.mode, map: q.map, difficulty: q.difficulty, weapon: q.weapon }, null);
}
$('homePlay').addEventListener('click', startQuick);
$('quickDone').addEventListener('click', () => { sfx.ui(); go('home'); });

function renderQuick() {
  const q = save.quick;
  const tiles = $('qModes');
  tiles.innerHTML = '';
  for (const m of MODES) {
    const b = document.createElement('button');
    b.className = 'tile' + (m.ready ? '' : ' soon') + (q.mode === m.id ? ' selected' : '');
    b.style.setProperty('--tile', MODE_COLORS[m.id]);
    b.innerHTML = `<span class="tile-art">${modeArt(m.id, 92)}</span><b>${esc(m.name)}</b><small>${esc(m.ready ? m.desc : 'Kommt bald')}</small>`;
    if (m.ready) b.onclick = () => { sfx.select(); q.mode = m.id; persist(); renderQuick(); };
    tiles.appendChild(b);
  }
  renderMapThumbs();
  const maps = $('qMaps');
  maps.innerHTML = '';
  for (const m of MAPS) {
    const b = document.createElement('button');
    b.className = 'maptile' + (q.map === m.id ? ' selected' : '');
    const img = mapThumb(m.id);
    b.innerHTML = `<span class="mt-img" style="background-image:${img ? `url(${img})` : m.preview}"></span><span class="mt-cap"><b>${esc(m.name)}</b><small>${esc(m.desc)}</small></span>`;
    b.onclick = () => { sfx.select(); q.map = m.id; persist(); renderQuick(); };
    maps.appendChild(b);
  }
  seg($('qDiffs'), DIFFICULTIES.map((d) => ({ id: d.id, label: d.name })), q.difficulty, (id) => { q.difficulty = id; persist(); renderQuick(); });
}


// ---------------------------------------------------------------- campaign

function stars(n: number) {
  return [0, 1, 2].map((i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('');
}

function renderCampaign() {
  const { progress } = rankInfo(camp.xp);
  $('rankFill').style.width = `${progress * 100}%`;
  $('campTitle').textContent = CAMPAIGN_TITLE;
  $('campIntro').textContent = CAMPAIGN_INTRO;
  const list = $('missions');
  list.innerHTML = '';
  let nextMarked = false;
  MISSIONS.forEach((m, i) => {
    const unlocked = missionUnlocked(camp, i);
    const got = camp.stars[m.id] ?? 0;
    const b = document.createElement('button');
    const isNext = unlocked && got === 0 && !nextMarked;
    if (isNext) nextMarked = true;
    b.className = 'mission' + (unlocked ? '' : ' locked') + (isNext ? ' next' : '');
    b.innerHTML = `<div class="no">${i + 1}</div><div class="mi"><b>${unlocked ? esc(m.name) : '🔒 Gesperrt'}</b>` +
      `<small>${unlocked ? esc(m.spec.objectives[0].label) + ' · ' : ''}${esc(mapById(m.map).name)} · ${esc(DIFFICULTIES.find((d) => d.id === m.difficulty)!.name)}</small></div>` +
      `<div class="stars">${stars(got)}</div>`;
    if (unlocked) b.onclick = () => { sfx.ui(); openBrief(i); };
    list.appendChild(b);
  });

  const eq = weaponById(camp.equipped);
  $('equipName').textContent = eq.name;
  $('equipLvl').textContent = `Level ${camp.weapons[eq.id]} von ${MAX_LEVEL}`;

  const ups = $('upgrades');
  ups.innerHTML = '';
  const rows: { key: 'hpLvl' | 'speedLvl'; name: string; desc: string }[] = [
    { key: 'hpLvl', name: '❤️ Leben', desc: `+${HP_PER_LEVEL} Lebenspunkte pro Stufe` },
    { key: 'speedLvl', name: '👟 Tempo', desc: `+${Math.round(SPEED_PER_LEVEL * 100)} % Laufgeschwindigkeit pro Stufe` },
  ];
  for (const r of rows) {
    const lvl = camp[r.key];
    const cost = upgradeCost(lvl);
    const div = document.createElement('div');
    div.className = 'box upg';
    div.innerHTML = `<div class="ui"><b>${r.name}</b><small>${r.desc}</small><div class="pips">${
      Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div></div>`;
    const btn = document.createElement('button');
    btn.className = 'btn';
    if (lvl >= MAX_LEVEL) {
      btn.textContent = 'MAX';
      btn.disabled = true;
    } else {
      btn.textContent = `${cost} $`;
      btn.disabled = camp.money < cost;
      btn.onclick = () => {
        camp.money -= cost;
        camp[r.key]++;
        sfx.buy();
        persist();
        renderCampaign();
      };
    }
    div.appendChild(btn);
    ups.appendChild(div);
  }
}

function openBrief(i: number) {
  briefMission = i;
  const m = MISSIONS[i];
  const got = camp.stars[m.id] ?? 0;
  $('briefNo').textContent = `Mission ${i + 1}`;
  $('briefName').textContent = m.name;
  $('briefStory').textContent = m.story;
  $('briefFacts').innerHTML = [`📍 ${mapById(m.map).name}`, `Gegner: ${DIFFICULTIES.find((d) => d.id === m.difficulty)!.name}`,
    `❤ ${m.spec.lives} Leben`, `Belohnung: ${m.reward} $`].map((t) => `<span>${esc(t)}</span>`).join('');
  $('briefObjectives').innerHTML = m.spec.objectives.map((o, k) => `<li>${k + 1}. ${esc(o.label)}</li>`).join('');
  $('briefTasks').innerHTML = starTexts(m).map((t, k) => `<li class="${k < got ? 'done' : ''}">${esc(t)}</li>`).join('');
  $('briefWeapon').textContent = `Ausrüstung: ${weaponById(camp.equipped).name} (Lv ${camp.weapons[camp.equipped]})`;
  $('brief').classList.remove('hidden');
}
$('briefBack').addEventListener('click', () => { sfx.back(); $('brief').classList.add('hidden'); });
$('briefStart').addEventListener('click', () => {
  const m = MISSIONS[briefMission];
  startMatch({
    mode: 'mission', map: m.map, difficulty: m.difficulty, blue: 1, red: 0, mission: m.spec,
    weapon: camp.equipped,
    weaponLevel: camp.weapons[camp.equipped],
    maxHp: 100 + camp.hpLvl * HP_PER_LEVEL,
    speedMul: 1 + camp.speedLvl * SPEED_PER_LEVEL,
    campaign: true,
  }, m);
});

// ---------------------------------------------------------------- armory

let labelEls: Record<string, HTMLElement> = {};

function renderArmoryLabels(rebuild = false) {
  const box = $('rackLabels');
  if (rebuild) {
    box.innerHTML = '';
    labelEls = {};
    for (const w of WEAPONS) {
      const el = document.createElement('div');
      el.className = 'plate';
      const lvl = camp.weapons[w.id];
      const sub = armoryCtx === 'quick'
        ? (save.quick.weapon === w.id ? '✔ ausgewählt' : 'frei')
        : lvl > 0 ? `Lv ${lvl}${camp.equipped === w.id ? ' · ausgerüstet' : ''}` : `<span class="lock">🔒 ${WEAPON_PRICES[w.id]} $</span>`;
      el.innerHTML = `${esc(w.name)}<small>${sub}</small>`;
      box.appendChild(el);
      labelEls[w.id] = el;
    }
  }
  for (const l of menu.rackLabels(window.innerWidth, window.innerHeight)) {
    const el = labelEls[l.id];
    if (!el) continue;
    el.style.left = `${l.x}px`;
    el.style.top = `${l.y}px`;
    el.classList.toggle('hot', menu.hovered === l.id);
  }
}

const ndc = new THREE.Vector2();
function toNdc(e: MouseEvent) {
  return ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
}
canvas.addEventListener('click', (e) => {
  if (game || screen !== 'armory') return;
  const id = menu.pick(toNdc(e));
  if (id) {
    sfx.unlock();
    sfx.ui();
    weaponId = id;
    go('weaponPage');
  }
});
canvas.addEventListener('mousemove', (e) => {
  if (game || screen !== 'armory') return;
  menu.hovered = menu.pick(toNdc(e));
  canvas.style.cursor = menu.hovered ? 'pointer' : 'default';
});

const WEAPON_CLASS: Record<string, string> = { pistol: 'Seitenwaffe', smg: 'Maschinenpistole', rifle: 'Sturmgewehr', shotgun: 'Nahkampf', sniper: 'Präzision' };

function stepWeapon(dir: number) {
  const i = WEAPONS.findIndex((w) => w.id === weaponId);
  weaponId = WEAPONS[(i + dir + WEAPONS.length) % WEAPONS.length].id;
  sfx.select();
  menu.setView('weapon', weaponId);
  renderWeaponPage();
}
$('wpPrev').addEventListener('click', () => stepWeapon(-1));
$('wpNext').addEventListener('click', () => stepWeapon(1));
$('wpRange').addEventListener('click', () => {
  const lvl = armoryCtx === 'campaign' ? Math.max(1, camp.weapons[weaponId]) : 1;
  startMatch({ mode: 'range', map: 'range', difficulty: 'easy', weapon: weaponId, weaponLevel: lvl, blue: 1, red: 0 }, null, 'weaponPage');
});

function renderWeaponPage() {
  const w = weaponById(weaponId);
  const quick = armoryCtx === 'quick';
  const lvl = quick ? 1 : camp.weapons[w.id];
  $('wpName').textContent = w.name;
  $('wpClass').textContent = WEAPON_CLASS[w.id] ?? 'Waffe';
  document.querySelector<HTMLElement>('.wcard')!.style.setProperty('--wc', `#${(WEAPON_COLORS[w.id] ?? 0x2f6fe4).toString(16).padStart(6, '0')}`);
  const shown = quick ? 0 : lvl;
  $('wpLevels').innerHTML = Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < shown ? 'on' : ''}"></i>`).join('');
  $('wpLvlText').textContent = quick ? 'Schnelles Spiel · frei' : lvl > 0 ? `Level ${lvl}` : `🔒 ${WEAPON_PRICES[w.id]} $`;
  $('wpDesc').textContent = w.desc;
  const base = levelStats(w, 1);
  const up = levelStats(w, Math.max(1, lvl));
  const bars: [string, number, number, string][] = [
    ['Schaden', (base.damage * w.pellets) / 100, (up.damage * w.pellets) / 100, `${Math.round(up.damage * w.pellets)}`],
    ['Feuerrate', w.fireRate / 12, w.fireRate / 12, `${w.fireRate}/s`],
    ['Magazin', base.mag / 45, up.mag / 45, `${up.mag}`],
    ['Nachladen', 1 - base.reload / 3, 1 - up.reload / 3, `${up.reload.toFixed(1)} s`],
    ['Reichweite', w.range / 55, w.range / 55, `${w.range} m`],
    ['Beweglichkeit', (w.moveMul - 0.8) / 0.3, (w.moveMul - 0.8) / 0.3, `${Math.round(w.moveMul * 100)} %`],
  ];
  $('wpStats').innerHTML = bars.map(([n, b, u, v]) => {
    const pb = Math.round(Math.min(1, b) * 100), pu = Math.round(Math.min(1, u) * 100);
    return `<div class="wstat"><span>${n}</span><div class="wbar"><u class="bonus" style="width:${pu}%"></u><u style="width:${pb}%"></u></div><em>${v}</em></div>`;
  }).join('');

  const box = $('wpCampaign');
  if (quick) {
    const sel = save.quick.weapon === w.id;
    box.innerHTML = `<b>Schnelles Spiel</b><small>Alle Waffen sind frei, ohne Level.</small>`;
    const b = document.createElement('button');
    b.className = 'btn ok';
    b.style.marginTop = '10px';
    b.style.width = '100%';
    b.textContent = sel ? '✔ Ausgewählt' : 'Für das Match wählen';
    b.disabled = sel;
    b.onclick = () => {
      save.quick.weapon = w.id;
      sfx.ui();
      persist();
      renderWeaponPage();
    };
    box.appendChild(b);
    return;
  }
  box.innerHTML = `<b>Kampagne</b><small>Kaufen und verbessern mit Geld aus den Missionen.</small>`;
  const row = document.createElement('div');
  row.className = 'row';
  const info = document.createElement('div');
  const action = document.createElement('button');
  action.className = 'btn';
  if (lvl === 0) {
    const price = WEAPON_PRICES[w.id];
    info.innerHTML = `<small>Noch nicht gekauft</small>`;
    action.textContent = `Kaufen · ${price} $`;
    action.disabled = camp.money < price;
    action.onclick = () => {
      camp.money -= price;
      camp.weapons[w.id] = 1;
      sfx.buy();
      persist();
      renderWeaponPage();
    };
  } else {
    info.innerHTML = `<small>Level ${lvl} von ${MAX_LEVEL}</small><div class="pips">${
      Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>`;
    if (lvl >= MAX_LEVEL) {
      action.textContent = 'MAX';
      action.disabled = true;
    } else {
      const cost = weaponUpgradeCost(lvl);
      action.textContent = `Lv ${lvl + 1} · ${cost} $`;
      action.disabled = camp.money < cost;
      action.onclick = () => {
        camp.money -= cost;
        camp.weapons[w.id]++;
        sfx.buy();
        persist();
        renderWeaponPage();
      };
    }
  }
  row.append(info, action);
  box.appendChild(row);
  if (lvl > 0) {
    const equip = document.createElement('button');
    const isEq = camp.equipped === w.id;
    equip.className = 'btn ok';
    equip.style.marginTop = '10px';
    equip.style.width = '100%';
    equip.textContent = isEq ? '✔ Ausgerüstet' : 'Ausrüsten';
    equip.disabled = isEq;
    equip.onclick = () => {
      camp.equipped = w.id;
      sfx.ui();
      persist();
      menu.setHeroWeapon(w.id);
      renderWeaponPage();
    };
    box.appendChild(equip);
  }
}

// ---------------------------------------------------------------- match

function startMatch(opts: MatchOptions, mission: Mission | null, returnTo?: Screen) {
  sfx.unlock();
  sfx.ui();
  game?.dispose();
  input.reset();
  for (const p of PAGES) $(p).classList.add('hidden');
  for (const m of MODALS) $(m).classList.add('hidden');
  hud.show();
  lastMatch = { opts, mission, returnTo };
  game = new Game(renderer, input, hud, sfx, opts, onEnd);
  resize();
}

function onEnd(r: MatchResult) {
  const mission = lastMatch?.mission ?? null;
  $('endTitle').textContent = r.winner === 0 ? 'SIEG!' : r.winner === 1 ? 'NIEDERLAGE' : 'UNENTSCHIEDEN';
  $('endTitle').className = r.winner === 0 ? 'win' : r.winner === 1 ? 'lose' : '';
  $('endScore').innerHTML = `<span class="blue">${r.scores[0]}</span> : <span class="red">${r.scores[1]}</span>`;
  $('endKillsLabel').textContent = 'Kills';
  $('endDeathsLabel').textContent = 'Tode';
  $('endKills').textContent = String(r.kills);
  $('endDeaths').textContent = String(r.deaths);
  document.querySelectorAll<HTMLElement>('.campOnly').forEach((e) => e.classList.toggle('hidden', !mission));
  $('endStars').classList.toggle('hidden', !mission);
  $('levelUp').classList.add('hidden');

  if (mission) {
    const before = rankInfo(camp.xp).rank;
    const o = missionOutcome(camp, mission, r);
    applyOutcome(camp, mission, o);
    persist();
    $('endStars').innerHTML = o.stars.map((on, i) => `<i class="${on ? 'on' : ''}" style="animation-delay:${0.3 + i * 0.25}s">★</i>`).join('');
    countUp($('endMoney'), o.money);
    $('endKillsLabel').textContent = 'Zeit';
    $('endKills').textContent = `${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`;
    $('endDeathsLabel').textContent = 'Kills';
    $('endDeaths').textContent = String(r.kills);
    $('endTitle').textContent = r.winner === 0 ? 'MISSION ERFÜLLT' : 'GESCHEITERT';
    countUp($('endXp'), o.xp);
    $('levelUp').classList.toggle('hidden', rankInfo(camp.xp).rank === before);
  }
  $('end').classList.remove('hidden');
}

function countUp(el: HTMLElement, to: number) {
  const start = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - start) / 900);
    el.textContent = `+${Math.round(to * (1 - (1 - k) ** 3))}`;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function leaveMatch() {
  game?.dispose();
  game = null;
  hud.hide();
  go(lastMatch?.returnTo ?? (lastMatch?.mission ? 'campaign' : 'home'));
}

function setPaused(p: boolean) {
  if (!game) return;
  game.paused = p;
  input.reset();
  $('pause').classList.toggle('hidden', !p);
}

input.onPause = () => {
  if (game && $('end').classList.contains('hidden')) setPaused(!game.paused);
};
$('pauseBtn').addEventListener('click', () => setPaused(true));
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('quitBtn').addEventListener('click', leaveMatch);
$('againBtn').addEventListener('click', () => lastMatch && startMatch(lastMatch.opts, lastMatch.mission, lastMatch.returnTo));
$('menuBtn').addEventListener('click', leaveMatch);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && !game.paused && $('end').classList.contains('hidden')) setPaused(true);
});

// ---------------------------------------------------------------- loop

let last = performance.now();
function tick(t: number) {
  const dt = Math.min(0.1, (t - last) / 1000);
  last = t;
  if (game) {
    game.frame(dt);
    hud.crosshairAt(input.mouseX, input.mouseY, input.mouseActive && !game.paused);
  } else {
    menu.update(dt);
    renderer.render(menu.scene, menu.camera);
    if (screen === 'armory') renderArmoryLabels();
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

go('home');

// Debug hook for automated testing in the browser console.
(window as unknown as { __shoot: () => Game | null }).__shoot = () => game;
