import './style.css';
import * as THREE from 'three';
import { Game, MatchResult } from './game/Game';
import { Input } from './game/input';
import { Sfx } from './game/audio';
import { Hud } from './ui/hud';
import { DIFFICULTIES } from './game/bot';
import { WEAPONS } from './game/weapons';
import { levelInfo, loadSave, writeSave } from './save';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

const MODES = [
  { id: 'tdm', name: 'Team-Deathmatch', desc: 'Erstes Team mit 30 Kills', icon: '⚔️', ready: true },
  { id: 'sabotage', name: 'Sabotage', desc: 'Bombe legen oder entschärfen', icon: '💣', ready: false },
  { id: 'flag', name: 'Flaggenangriff', desc: 'Flagge klauen, heimbringen', icon: '🚩', ready: false },
  { id: 'loot', name: 'Goldrausch', desc: 'Sammle und halte 10 Goldblöcke', icon: '🟨', ready: false },
  { id: 'zone', name: 'Zonenkontrolle', desc: 'Halte die Zone, sammle Punkte', icon: '⭕', ready: false },
  { id: 'last', name: 'Letzter Block', desc: 'Die Zone schrumpft', icon: '🧱', ready: false },
  { id: 'ladder', name: 'Waffenleiter', desc: 'Jeder Kill: nächste Waffe', icon: '🔫', ready: false },
  { id: 'lava', name: 'Boden ist Lava', desc: 'Blöcke verschwinden', icon: '🌋', ready: false },
];

// ---------------------------------------------------------------- setup

const canvas = $('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const input = new Input($('touch'), $('stickL'), $('stickR'), $('reloadBtn'));
const hud = new Hud();
const sfx = new Sfx();
const save = loadSave();
let game: Game | null = null;

document.body.classList.toggle('touch', input.isTouch);
$('controlsHint').textContent = input.isTouch
  ? 'Linker Daumen: laufen · Rechter Daumen: zielen & schießen · Kurz tippen: Auto-Schuss'
  : 'WASD laufen · Maus zielen · Klick schießen · R nachladen · Esc Pause';

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  game?.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- menu

function renderMenu() {
  const { level, progress } = levelInfo(save.xp);
  $('pLevel').textContent = String(level);
  $('pXp').style.width = `${progress * 100}%`;
  $('pCoins').textContent = String(save.coins);

  const modes = $('modes');
  modes.innerHTML = '';
  for (const m of MODES) {
    const el = document.createElement('button');
    el.className = 'card' + (m.ready ? '' : ' locked') + (save.mode === m.id ? ' selected' : '');
    el.innerHTML = `<div class="icon">${m.icon}</div><div><b></b><small></small></div>${m.ready ? '' : '<span class="badge">Bald</span>'}`;
    el.querySelector('b')!.textContent = m.name;
    el.querySelector('small')!.textContent = m.desc;
    if (m.ready) el.onclick = () => { save.mode = m.id; sfx.unlock(); sfx.ui(); renderMenu(); };
    modes.appendChild(el);
  }

  const diffs = $('diffs');
  diffs.innerHTML = '';
  for (const d of DIFFICULTIES) {
    const el = document.createElement('button');
    el.textContent = d.name;
    el.className = save.difficulty === d.id ? 'selected' : '';
    el.onclick = () => { save.difficulty = d.id; sfx.unlock(); sfx.ui(); renderMenu(); };
    diffs.appendChild(el);
  }

  const weapons = $('weapons');
  weapons.innerHTML = '';
  const maxDps = Math.max(...WEAPONS.map((w) => w.damage * w.pellets * w.fireRate));
  for (const w of WEAPONS) {
    const el = document.createElement('button');
    el.className = 'card weapon' + (save.weapon === w.id ? ' selected' : '');
    const stat = (label: string, v: number) =>
      `<div class="stat"><span>${label}</span><i><u style="width:${Math.round(Math.min(1, v) * 100)}%"></u></i></div>`;
    el.innerHTML = `<b></b><small></small>` +
      stat('Schaden', (w.damage * w.pellets) / 100) +
      stat('Tempo', (w.damage * w.pellets * w.fireRate) / maxDps) +
      stat('Reichweite', w.range / 55);
    el.querySelector('b')!.textContent = w.name;
    el.querySelector('small')!.textContent = w.desc;
    el.onclick = () => { save.weapon = w.id; sfx.unlock(); sfx.ui(); renderMenu(); };
    weapons.appendChild(el);
  }
  writeSave(save);
}

function show(id: 'menu' | 'pause' | 'end' | null) {
  for (const s of ['menu', 'pause', 'end']) $(s).classList.toggle('hidden', s !== id);
}

// ---------------------------------------------------------------- match

function play() {
  sfx.unlock();
  sfx.ui();
  game?.dispose();
  input.reset();
  show(null);
  hud.show();
  game = new Game(renderer, input, hud, sfx, { mode: save.mode, difficulty: save.difficulty, weapon: save.weapon }, onEnd);
  resize();
}

function onEnd(r: MatchResult) {
  const before = levelInfo(save.xp).level;
  save.coins += r.coins;
  save.xp += r.xp;
  save.matches++;
  if (r.winner === 0) save.wins++;
  writeSave(save);

  $('endTitle').textContent = r.winner === 0 ? 'SIEG!' : r.winner === 1 ? 'NIEDERLAGE' : 'UNENTSCHIEDEN';
  $('endTitle').className = r.winner === 0 ? 'win' : r.winner === 1 ? 'lose' : '';
  $('endScore').innerHTML = `<span class="blue">${r.scores[0]}</span> : <span class="red">${r.scores[1]}</span>`;
  $('endKills').textContent = String(r.kills);
  $('endDeaths').textContent = String(r.deaths);
  countUp($('endCoins'), r.coins);
  countUp($('endXp'), r.xp);
  $('levelUp').classList.toggle('hidden', levelInfo(save.xp).level === before);
  show('end');
}

function countUp(el: HTMLElement, to: number) {
  const start = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - start) / 900);
    el.textContent = `+${Math.round(to * (1 - (1 - k) ** 3))}`;
    if (k < 1) requestAnimationFrame(step);
    else sfx.ui();
  };
  requestAnimationFrame(step);
}

function toMenu() {
  game?.dispose();
  game = null;
  hud.hide();
  renderMenu();
  show('menu');
}

function setPaused(p: boolean) {
  if (!game) return;
  game.paused = p;
  input.reset();
  show(p ? 'pause' : null);
}

input.onPause = () => {
  if (game && $('end').classList.contains('hidden')) setPaused(!game.paused);
};
$('pauseBtn').addEventListener('click', () => setPaused(true));
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('quitBtn').addEventListener('click', toMenu);
$('playBtn').addEventListener('click', play);
$('againBtn').addEventListener('click', play);
$('menuBtn').addEventListener('click', toMenu);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && !game.paused && $('end').classList.contains('hidden')) setPaused(true);
});

// ---------------------------------------------------------------- loop

let last = performance.now();
function tick(t: number) {
  const dt = (t - last) / 1000;
  last = t;
  if (game) {
    game.frame(dt);
    hud.crosshairAt(input.mouseX, input.mouseY, input.mouseActive && !game.paused);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

renderMenu();
show('menu');

// Debug hook for automated testing in the browser console.
(window as unknown as { __shoot: () => Game | null }).__shoot = () => game;
