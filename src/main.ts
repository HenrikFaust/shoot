import './style.css';
import * as THREE from 'three';
import gsap from 'gsap';
import { Game, MatchOptions, MatchResult } from './game/Game';
import { Input } from './game/input';
import { Sfx } from './game/audio';
import { Hud } from './ui/hud';
import { MenuScene, WEAPON_COLORS } from './ui/menuScene';
import { loadAssets } from './game/assets';
import { PostFX } from './game/postfx';
import { MODE_COLORS, modeArt } from './ui/modeArt';
import { mapThumb, renderMapThumbs } from './ui/mapThumbs';
import { DIFFICULTIES } from './game/bot';
import { WEAPONS, levelStats, weaponById } from './game/weapons';
import { MAPS, mapById } from './game/maps';
import { MODES } from './game/modes';
import { loadSave, rankInfo, writeSave } from './save';
import { ACCESSORIES, COSTUMES, FACES, HAIR_COLORS, HATS, Look, PANTS_COLORS, SKIN_TONES } from './game/looks';
import {
  CAMPAIGN_INTRO, CAMPAIGN_TITLE, HP_PER_LEVEL, MAX_LEVEL, MISSIONS, Mission, SPEED_PER_LEVEL, WEAPON_PRICES,
  applyOutcome, missionOutcome, missionUnlocked, starTexts, upgradeCost, weaponUpgradeCost,
} from './campaign';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** home = Spielen tab; the shell (top tabs) is visible on every screen but the weapon showroom */
type Screen = 'home' | 'campaign' | 'armory' | 'skins' | 'weaponPage';
const PANES: Screen[] = ['home', 'campaign', 'armory', 'skins'];
const MODALS = ['pause', 'end', 'settings'];

// ---------------------------------------------------------------- setup

const canvas = $('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const input = new Input($('touch'), $('stickL'), $('stickR'), $('reloadBtn'));
input.bindSuperButton($('superBtn'));
const postfx = new PostFX(renderer);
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
const settings = save.settings;
menu.setHeroLook(save.look);

let game: Game | null = null;
let screen: Screen = 'home';
/** quick play picks any weapon; the campaign buys and levels them */
let armoryCtx: 'quick' | 'campaign' = 'quick';
let weaponId = 'pistol';
let briefMission = -1;
let lastMatch: { opts: MatchOptions; mission: Mission | null; returnTo?: Screen } | null = null;

document.body.classList.toggle('touch', input.isTouch);

function applySettings() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * settings.quality);
  renderer.shadowMap.enabled = settings.shadows;
  postfx.enabled = settings.post;
  sfx.setVolume(settings.sfx);
  sfx.music.setVolume(settings.music);
  resize();
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  postfx.setSize(window.innerWidth, window.innerHeight);
  menu.resize(window.innerWidth / window.innerHeight);
  game?.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
applySettings();

function persist() {
  writeSave(save);
  renderChips();
}

// ---------------------------------------------------------------- navigation

function go(to: Screen) {
  screen = to;
  $('shell').classList.toggle('hidden', to === 'weaponPage');
  $('weaponPage').classList.toggle('hidden', to !== 'weaponPage');
  for (const p of PANES) $(`pane-${p}`).classList.toggle('hidden', p !== to);
  document.querySelectorAll<HTMLElement>('.tab').forEach((t) => t.classList.toggle('active', t.dataset.go === to));
  for (const m of MODALS) $(m).classList.add('hidden');
  menu.setView(to === 'armory' ? 'armory' : to === 'weaponPage' ? 'weapon' : to === 'skins' ? 'wardrobe' : to === 'campaign' ? 'campaign' : 'lobby', weaponId);
  menu.hovered = null;
  menu.setHeroWeapon(armoryCtx === 'campaign' ? camp.equipped : save.quick.weapon);
  sfx.music.play('menu');
  renderChips();
  if (to === 'home') renderPlay();
  if (to === 'campaign') renderCampaign();
  if (to === 'armory') renderArmory();
  if (to === 'skins') renderWardrobe();
  animateIn(to);
  if (to === 'weaponPage') renderWeaponPage();
}

document.querySelectorAll<HTMLElement>('[data-go]').forEach((el) => {
  el.addEventListener('click', () => {
    sfx.unlock();
    const to = el.dataset.go as Screen;
    if (el.classList.contains('back')) sfx.back();
    else sfx.ui();
    if (el.dataset.ctx === 'quick' || el.dataset.ctx === 'campaign') armoryCtx = el.dataset.ctx;
    go(to);
  });
});

/** Panels slide in, list rows follow one after another. */
function animateIn(to: Screen) {
  const root = to === 'weaponPage' ? $('weaponPage') : $(`pane-${to}`);
  const rows = root.querySelectorAll('.row-item, .mapcard, .seg-s, .opt, .sw, .lbl, .soonline');
  const cards = root.querySelectorAll('.infocard, .briefcard, .subbar, .wcard, .wpanel');
  gsap.killTweensOf([...rows, ...cards]);
  gsap.fromTo(rows, { x: -28, opacity: 0 }, { x: 0, opacity: 1, duration: 0.45, stagger: 0.03, ease: 'power3.out', clearProps: 'transform,opacity' });
  gsap.fromTo(cards, { y: 26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.55, delay: 0.1, ease: 'back.out(1.4)', clearProps: 'transform,opacity' });
}

// springy buttons: grow on hover, squash on press, bounce back
const SPRING = '.row-item, .btn-primary, .tab, .opt, .sw, .mapcard, .btn-line, .cta, .iconbtn, .warrow, .btn, .back';
let springEl: Element | null = null;
document.addEventListener('pointerover', (e) => {
  const el = (e.target as Element).closest?.(SPRING);
  if (el === springEl) return;
  if (springEl) gsap.to(springEl, { scale: 1, duration: 0.25, ease: 'power2.out' });
  springEl = el;
  if (el && !el.classList.contains('soon')) gsap.to(el, { scale: 1.04, duration: 0.5, ease: 'elastic.out(1, 0.45)' });
});
document.addEventListener('pointerdown', (e) => {
  const el = (e.target as Element).closest?.(SPRING);
  if (el) gsap.to(el, { scale: 0.93, duration: 0.08, ease: 'power2.out' });
});
document.addEventListener('pointerup', (e) => {
  const el = (e.target as Element).closest?.(SPRING);
  if (el) gsap.to(el, { scale: 1.04, duration: 0.6, ease: 'elastic.out(1.2, 0.35)' });
});

function popIn(id: string) {
  gsap.fromTo(`#${id} .panel`, { scale: 0.7, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(1.8)' });
}

function renderChips() {
  const { rank } = rankInfo(camp.xp);
  document.querySelectorAll('.cRank').forEach((e) => (e.textContent = String(rank)));
  document.querySelectorAll('.cMoney').forEach((e) => (e.textContent = String(camp.money)));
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

// ---------------------------------------------------------------- play tab

function renderPlay() {
  const q = save.quick;
  const list = $('playModes');
  list.innerHTML = '';
  $('playSoon').textContent = `Bald: ${MODES.filter((m) => !m.ready).map((m) => m.name).join(' · ')}`;
  for (const m of MODES.filter((x) => x.ready)) {
    const b = document.createElement('button');
    b.className = 'row-item' + (q.mode === m.id ? ' selected' : '');
    b.innerHTML = `<span class="ri-icon" style="background:${MODE_COLORS[m.id]}">${modeArt(m.id, 26)}</span><span class="ri-name">${esc(m.name)}</span>${m.ready ? '' : '<span class="ri-tag">Bald</span>'}`;
    if (m.ready) b.onclick = () => { sfx.select(); q.mode = m.id; persist(); renderPlay(); };
    list.appendChild(b);
  }
  renderMapThumbs();
  const maps = $('playMaps');
  maps.innerHTML = '';
  for (const m of MAPS) {
    const b = document.createElement('button');
    b.className = 'mapcard' + (q.map === m.id ? ' selected' : '');
    const img = mapThumb(m.id);
    b.innerHTML = `<span class="mc-img" style="background-image:${img ? `url(${img})` : m.preview}"></span><span class="mc-name">${esc(m.name)}</span>`;
    b.onclick = () => { sfx.select(); q.map = m.id; persist(); renderPlay(); };
    maps.appendChild(b);
  }
  seg($('playDiffs'), DIFFICULTIES.map((d) => ({ id: d.id, label: d.name })), q.difficulty, (id) => { q.difficulty = id; persist(); renderPlay(); });
  const mode = MODES.find((m) => m.id === q.mode) ?? MODES[0];
  $('playModeName').textContent = mode.name;
  $('playModeDesc').textContent = `${mode.desc} · ${mapById(q.map).name}`;
  $('playWeapon').textContent = weaponById(q.weapon).name;
}

$('playStart').addEventListener('click', () => {
  const q = save.quick;
  startMatch({ mode: q.mode, map: q.map, difficulty: q.difficulty, weapon: q.weapon }, null);
});

// ---------------------------------------------------------------- campaign tab

function stars(n: number) {
  return [0, 1, 2].map((i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('');
}

function renderCampaign() {
  $('rankFill').style.width = `${rankInfo(camp.xp).progress * 100}%`;
  $('campTitle').textContent = CAMPAIGN_TITLE;
  if (briefMission < 0) {
    // default to the first mission that hasn't been beaten yet
    const next = MISSIONS.findIndex((m, i) => missionUnlocked(camp, i) && !(camp.stars[m.id] > 0));
    briefMission = next < 0 ? 0 : next;
  }
  const list = $('missions');
  list.innerHTML = '';
  MISSIONS.forEach((m, i) => {
    const unlocked = missionUnlocked(camp, i);
    const b = document.createElement('button');
    b.className = 'row-item mission-row' + (i === briefMission ? ' selected' : '') + (unlocked ? '' : ' soon');
    b.innerHTML = `<span class="ri-no">${String(i + 1).padStart(2, '0')}</span><span class="ri-name">${unlocked ? esc(m.name) : 'Gesperrt'}</span><span class="ri-stars">${stars(camp.stars[m.id] ?? 0)}</span>`;
    if (unlocked) b.onclick = () => { sfx.select(); briefMission = i; renderCampaign(); };
    list.appendChild(b);
  });

  const m = MISSIONS[briefMission];
  const got = camp.stars[m.id] ?? 0;
  $('briefNo').textContent = `Mission ${briefMission + 1} von ${MISSIONS.length}`;
  $('campTitle').title = CAMPAIGN_INTRO;
  $('briefName').textContent = m.name;
  $('briefStory').textContent = m.story;
  $('briefFacts').innerHTML = [mapById(m.map).name, `Gegner ${DIFFICULTIES.find((d) => d.id === m.difficulty)!.name}`,
    `${m.spec.lives} Leben`, `${m.reward} $`].map((t) => `<span>${esc(t)}</span>`).join('');
  $('briefObjectives').innerHTML = m.spec.objectives.map((o) => `<li>${esc(o.label)}</li>`).join('');
  $('briefTasks').innerHTML = starTexts(m).map((t, k) => `<li class="${k < got ? 'done' : ''}">${esc(t)}</li>`).join('');
  $('briefWeapon').textContent = `${weaponById(camp.equipped).name} · Lv ${camp.weapons[camp.equipped]}`;

  const ups = $('upgrades');
  ups.innerHTML = '';
  const rows: { key: 'hpLvl' | 'speedLvl'; name: string; desc: string }[] = [
    { key: 'hpLvl', name: 'Leben', desc: `+${HP_PER_LEVEL} pro Stufe` },
    { key: 'speedLvl', name: 'Tempo', desc: `+${Math.round(SPEED_PER_LEVEL * 100)} % pro Stufe` },
  ];
  for (const r of rows) {
    const lvl = camp[r.key];
    const cost = upgradeCost(lvl);
    const div = document.createElement('div');
    div.className = 'ic-row upg-row';
    div.innerHTML = `<span>${r.name}</span><b>${r.desc}</b><span class="pips">${
      Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span>`;
    const btn = document.createElement('button');
    btn.className = 'btn-line';
    if (lvl >= MAX_LEVEL) {
      btn.textContent = 'Max';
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

// ---------------------------------------------------------------- weapons tab

function renderArmory() {
  seg($('armoryCtx'), [{ id: 'quick', label: 'Schnelles Spiel' }, { id: 'campaign', label: 'Kampagne' }], armoryCtx, (id) => {
    armoryCtx = id as 'quick' | 'campaign';
    menu.setHeroWeapon(armoryCtx === 'campaign' ? camp.equipped : save.quick.weapon);
    renderArmory();
  });
  $('armoryHint').textContent = armoryCtx === 'quick' ? 'Alle Waffen frei · tippe eine an' : 'Kaufen und verbessern mit Missionsgeld';
  renderArmoryLabels(true);
}

// ---------------------------------------------------------------- wardrobe

type WardCat = 'costume' | 'hat' | 'face' | 'skin' | 'hatColor' | 'accessory' | 'pants';
const WARD_CATS: { id: WardCat; name: string }[] = [
  { id: 'costume', name: 'Kostüm' }, { id: 'hat', name: 'Kopf' }, { id: 'face', name: 'Gesicht' },
  { id: 'skin', name: 'Haut' }, { id: 'hatColor', name: 'Haar & Mütze' }, { id: 'accessory', name: 'Zubehör' },
  { id: 'pants', name: 'Hose' },
];
let wardCat: WardCat = 'costume';
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const totalStars = () => Object.values(camp.stars).reduce((a, b) => a + b, 0);

function setLook(patch: Partial<Look>) {
  Object.assign(save.look, patch);
  sfx.select();
  persist();
  menu.setHeroLook(save.look);
  renderWardrobe();
}

function renderWardrobe() {
  const stars = totalStars();
  $('wardStars').textContent = `${stars} ★`;
  const cats = $('wardCats');
  cats.innerHTML = '';
  for (const c of WARD_CATS) {
    const b = document.createElement('button');
    b.className = 'row-item' + (c.id === wardCat ? ' selected' : '');
    b.innerHTML = `<span class="ri-name">${c.name}</span>`;
    b.onclick = () => { sfx.select(); wardCat = c.id; renderWardrobe(); };
    cats.appendChild(b);
  }
  $('wardCatName').textContent = WARD_CATS.find((c) => c.id === wardCat)!.name;
  const box = $('wardOpts');
  box.innerHTML = '';
  const L = save.look;
  const chip = (label: string, on: boolean, click: () => void, extra = '', locked = false) => {
    const b = document.createElement('button');
    b.className = 'opt' + (on ? ' selected' : '') + (locked ? ' locked' : '');
    b.innerHTML = `<span>${esc(label)}</span>${extra}`;
    if (!locked) b.onclick = click;
    box.appendChild(b);
  };
  const swatch = (colors: number[], current: number, key: 'skin' | 'hatColor' | 'pants') => {
    box.classList.add('swatches');
    for (const c of colors) {
      const b = document.createElement('button');
      b.className = 'sw' + (c === current ? ' selected' : '');
      b.style.background = c === 0 ? 'linear-gradient(135deg, #1e3a8a 50%, #7f1d1d 50%)' : hex(c);
      b.title = c === 0 ? 'Teamfarbe' : '';
      b.onclick = () => setLook({ [key]: c } as Partial<Look>);
      box.appendChild(b);
    }
  };
  box.classList.remove('swatches');
  let hint = '';
  switch (wardCat) {
    case 'costume':
      chip('Kein Kostüm', !L.costume, () => setLook({ costume: null }));
      for (const c of COSTUMES) {
        const open = stars >= c.stars;
        chip(c.name, L.costume === c.id, () => setLook({ costume: c.id }), `<small>${open ? 'frei' : `🔒 ${c.stars} ★`}</small>`, !open);
      }
      hint = 'Kostüme schaltest du mit Sternen aus der Kampagne frei. Die Teamfarbe bleibt als Streifen sichtbar.';
      break;
    case 'hat':
      for (const o of HATS) chip(o.name, L.hat === o.id, () => setLook({ hat: o.id }));
      break;
    case 'face':
      for (const o of FACES) chip(o.name, L.face === o.id, () => setLook({ face: o.id }));
      break;
    case 'accessory':
      for (const o of ACCESSORIES) chip(o.name, L.accessory === o.id, () => setLook({ accessory: o.id }));
      break;
    case 'skin':
      swatch(SKIN_TONES, L.skin, 'skin');
      break;
    case 'hatColor':
      swatch(HAIR_COLORS, L.hatColor, 'hatColor');
      hint = 'Gilt für Haare, Mütze und Stirnband.';
      break;
    case 'pants':
      swatch(PANTS_COLORS, L.pants, 'pants');
      hint = 'Das geteilte Feld nimmt die dunkle Teamfarbe.';
      break;
  }
  if (L.costume && wardCat !== 'costume' && wardCat !== 'hatColor') hint = 'Du trägst gerade ein Kostüm, das Kopf und Gesicht überdeckt. Unter „Kostüm“ kannst du es ablegen.';
  $('wardHint').textContent = hint;
}

$('wardRandom').addEventListener('click', () => {
  const pick = <T,>(a: readonly T[]) => a[(Math.random() * a.length) | 0];
  const open = COSTUMES.filter((c) => totalStars() >= c.stars);
  setLook({
    hat: pick(HATS).id, face: pick(FACES).id, accessory: pick(ACCESSORIES).id,
    skin: pick(SKIN_TONES), hatColor: pick(HAIR_COLORS), pants: pick(PANTS_COLORS),
    costume: open.length && Math.random() < 0.3 ? pick(open).id : null,
  });
});

// drag to turn the character in the wardrobe
let dragX: number | null = null;
canvas.addEventListener('pointerdown', (e) => { if (!game && screen === 'skins') dragX = e.clientX; });
window.addEventListener('pointermove', (e) => {
  if (dragX === null) return;
  menu.heroSpin += (e.clientX - dragX) * 0.01;
  dragX = e.clientX;
});
window.addEventListener('pointerup', () => (dragX = null));

// ---------------------------------------------------------------- settings

function openSettings() {
  sfx.ui();
  ($('setMusic') as HTMLInputElement).value = String(settings.music);
  ($('setSfx') as HTMLInputElement).value = String(settings.sfx);
  ($('setShadows') as HTMLInputElement).checked = settings.shadows;
  ($('setShake') as HTMLInputElement).checked = settings.shake;
  ($('setDmg') as HTMLInputElement).checked = settings.damageNumbers;
  ($('setMinimap') as HTMLInputElement).checked = settings.minimap;
  ($('setQuality') as HTMLSelectElement).value = String(settings.quality);
  ($('setPost') as HTMLInputElement).checked = settings.post;
  ($('setAim') as HTMLInputElement).value = String(settings.aimAssist);
  ($('setVibrate') as HTMLInputElement).checked = settings.vibrate;
  $('settings').classList.remove('hidden');
  popIn('settings');
}
function readSettings() {
  settings.music = Number(($('setMusic') as HTMLInputElement).value);
  settings.sfx = Number(($('setSfx') as HTMLInputElement).value);
  settings.shadows = ($('setShadows') as HTMLInputElement).checked;
  settings.shake = ($('setShake') as HTMLInputElement).checked;
  settings.damageNumbers = ($('setDmg') as HTMLInputElement).checked;
  settings.minimap = ($('setMinimap') as HTMLInputElement).checked;
  settings.quality = Number(($('setQuality') as HTMLSelectElement).value);
  settings.post = ($('setPost') as HTMLInputElement).checked;
  settings.aimAssist = Number(($('setAim') as HTMLInputElement).value);
  settings.vibrate = ($('setVibrate') as HTMLInputElement).checked;
  applySettings();
  game?.applySettings(settings);
  persist();
}
for (const id of ['setMusic', 'setSfx', 'setShadows', 'setShake', 'setDmg', 'setMinimap', 'setQuality', 'setPost', 'setAim', 'setVibrate']) {
  $(id).addEventListener('input', readSettings);
}
$('settingsBtn').addEventListener('click', () => { sfx.unlock(); openSettings(); });
$('pauseSettings').addEventListener('click', openSettings);
$('settingsClose').addEventListener('click', () => { sfx.ui(); $('settings').classList.add('hidden'); });

// ---------------------------------------------------------------- armory 3D wall & weapon showroom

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

const WEAPON_CLASS: Record<string, string> = {
  pistol: 'Seitenwaffe', smg: 'Maschinenpistole', rifle: 'Sturmgewehr', shotgun: 'Nahkampf', sniper: 'Präzision',
  rocket: 'Explosiv', minigun: 'Schwer', crossbow: 'Durchschlag', water: 'Spaß',
};

function stepWeapon(dir: number) {
  const i = WEAPONS.findIndex((w) => w.id === weaponId);
  weaponId = WEAPONS[(i + dir + WEAPONS.length) % WEAPONS.length].id;
  sfx.select();
  menu.setView('weapon', weaponId);
  renderWeaponPage();
}
$('wpPrev').addEventListener('click', () => stepWeapon(-1));
$('wpNext').addEventListener('click', () => stepWeapon(1));
$('wpBack').addEventListener('click', () => { sfx.back(); go('armory'); });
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
  $('wpDesc').innerHTML = `${esc(w.desc)}<br><b class="super-line">⚡ ${esc(w.superName)}</b> · ${esc(w.superDesc)}`;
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
  $('shell').classList.add('hidden');
  $('weaponPage').classList.add('hidden');
  $('end').classList.remove('podium');
  for (const m of MODALS) $(m).classList.add('hidden');
  hud.show();
  lastMatch = { opts, mission, returnTo };
  game = new Game(renderer, input, hud, sfx, { ...opts, settings, look: save.look }, onEnd);
  if (opts.mode !== 'range') playIntro(game, opts, mission);
  game.renderFn = (s, c, d) => {
    postfx.focus = 0;
    postfx.render(s, c, d);
  };
  sfx.music.play(opts.mode === 'range' ? 'off' : 'battle');
  resize();
}

const TIPS = [
  'Büsche verstecken dich, bis du schießt oder jemand direkt neben dir steht.',
  'Treffer genau in die Mitte sind Volltreffer und machen 50 % mehr Schaden.',
  'Sprungpads werfen dich quer über die Map. In der Luft kannst du schießen.',
  'Deine Superfähigkeit lädt sich durch Treffer auf. Auslösen mit E.',
  'Kisten lassen sich zerschießen und öffnen neue Wege.',
  'Westen fangen 50 Schaden ab, bevor es an dein Leben geht.',
  'Raschelnde Büsche verraten, dass sich dort jemand bewegt.',
];
let introRunning = false;

/** CoD-style versus screen: map, both teams, a tip, then the match starts. */
function playIntro(g: Game, opts: MatchOptions, mission: Mission | null) {
  introRunning = true;
  g.paused = true;
  hud.hide();
  const mode = MODES.find((m) => m.id === opts.mode);
  $('miMode').textContent = mission ? `Mission · ${mission.name}` : mode?.name ?? '';
  $('miMap').textContent = mapById(opts.map).name;
  const names = (team: 0 | 1) => g.actors.filter((a) => a.team === team)
    .map((a) => `<span class="${a.isPlayer ? 'me' : ''}">${esc(a.name)}</span>`).join('');
  $('miBlue').innerHTML = names(0);
  $('miRed').innerHTML = names(1) || '<span>Rote Ziegel-Bande</span>';
  $('miTip').textContent = `Tipp: ${TIPS[(Math.random() * TIPS.length) | 0]}`;
  $('matchIntro').classList.remove('hidden');
  sfx.streak(2);
  const tl = gsap.timeline({
    onComplete: () => {
      $('matchIntro').classList.add('hidden');
      introRunning = false;
      if (game === g) {
        g.paused = false;
        hud.show();
      }
    },
  });
  tl.fromTo('#matchIntro', { opacity: 0 }, { opacity: 1, duration: 0.25 })
    .fromTo('.mi-top', { y: -40, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: 'back.out(1.6)' }, 0.1)
    .fromTo('.mi-team.blue', { x: -120, opacity: 0 }, { x: 0, opacity: 1, duration: 0.5, ease: 'power3.out' }, 0.2)
    .fromTo('.mi-team.red', { x: 120, opacity: 0 }, { x: 0, opacity: 1, duration: 0.5, ease: 'power3.out' }, 0.2)
    .fromTo('.mi-vs', { scale: 3, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.45, ease: 'back.out(2.2)' }, 0.45)
    .fromTo('#miBarFill', { width: '0%' }, { width: '100%', duration: 2.1, ease: 'none' }, 0.3)
    .to('#matchIntro', { opacity: 0, duration: 0.25 }, 2.4);
}

function onEnd(r: MatchResult) {
  const mission = lastMatch?.mission ?? null;
  // winners for the podium: best of the winning team (you alone in missions)
  if (game) {
    const team = r.winner === 1 ? 1 : 0;
    const pool = mission ? [game.player] : game.actors.filter((a) => a.team === team && a.name !== 'Dummy' && a.name !== 'Zielscheibe');
    const top = [...pool].sort((a, b) => b.kills - a.kills || (a.isPlayer ? -1 : 1)).slice(0, 3);
    const podium = top.map((a) => ({ look: a.look, team: a.team, weapon: a.weapon.def.id }));
    setTimeout(() => {
      game?.dispose();
      game = null;
      hud.hide();
      $('end').classList.add('podium');
      menu.showPodium(podium);
    }, 0);
  }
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
  sfx.music.play('menu');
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
  $('end').classList.remove('podium');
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
  if (p) popIn('pause');
}

input.onPause = () => {
  if (introRunning) return;
  if (game && $('end').classList.contains('hidden')) setPaused(!game.paused);
};
$('pauseBtn').addEventListener('click', () => setPaused(true));
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('quitBtn').addEventListener('click', leaveMatch);
$('againBtn').addEventListener('click', () => lastMatch && startMatch(lastMatch.opts, lastMatch.mission, lastMatch.returnTo));
$('menuBtn').addEventListener('click', leaveMatch);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && !game.paused && !introRunning && $('end').classList.contains('hidden')) setPaused(true);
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
    postfx.focus = menu.focusDistance;
    postfx.render(menu.scene, menu.camera, dt);
    if (screen === 'armory') renderArmoryLabels();
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

go('home');

// Debug hook for automated testing in the browser console.
(window as unknown as { __shoot: () => Game | null }).__shoot = () => game;
