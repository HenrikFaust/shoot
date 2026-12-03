import './style.css';
import * as THREE from 'three';
import gsap from 'gsap';
import { BOT_NAMES, Game, MatchOptions, MatchResult } from './game/Game';
import { Input } from './game/input';
import { Sfx } from './game/audio';
import { Hud } from './ui/hud';
import { MenuScene } from './ui/menuScene';
import { loadAssets } from './game/assets';
import { makeWeaponIcons, weaponIcon } from './ui/weaponIcons';
import { PostFX } from './game/postfx';
import { MODE_COLORS, modeArt } from './ui/modeArt';
import { mapThumb, renderMapThumbs } from './ui/mapThumbs';
import { DIFFICULTIES } from './game/bot';
import { CLASSES, WEAPONS, WeaponClass, dps, levelStats, slotOf, weaponById } from './game/weapons';
import { MAPS, mapById } from './game/maps';
import { MODES, SHOWDOWN_SQUADS, createMode } from './game/modes';
import { BroadcastRoom } from './net/link';
import { Member, PARTY_MODES, Party, StartInfo } from './net/party';
import type { NetPort } from './net/protocol';
import { Social } from './net/social';
import { loadSave, rankInfo, writeSave } from './save';
import { ACCESSORIES, COSTUMES, FACES, HAIR_COLORS, HATS, Look, PANTS_COLORS, SKIN_TONES } from './game/looks';
import { measureViewport, toLocal, viewport } from './viewport';
import {
  EMOTES, VICTORIES, NEWS, PASS, QUEST_CASH, QUEST_XP, Reward, SKINS, TIERS, XP_PER_TIER, applyMatch, favouriteWeapon,
  refreshQuests, rewardName, tierOf, tierProgress,
} from './progress';
import {
  CAMPAIGN_INTRO, CAMPAIGN_TITLE, HP_PER_LEVEL, MAX_LEVEL, MISSIONS, Mission, SPEED_PER_LEVEL, WEAPON_PRICES,
  applyOutcome, missionOutcome, missionUnlocked, starTexts, upgradeCost, weaponUpgradeCost,
} from './campaign';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** home = Spielen tab; the shell (top tabs) is visible on every screen but the weapon showroom */
type Screen = 'home' | 'campaign' | 'armory' | 'skins' | 'pass' | 'weaponPage';
const PANES: Screen[] = ['home', 'campaign', 'armory', 'skins', 'pass'];
const MODALS = ['pause', 'end', 'settings', 'profile', 'friends'];

// ---------------------------------------------------------------- setup

const canvas = $('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const input = new Input($('touch'), $('stickL'), $('stickR'), $('reloadBtn'));
input.bindSuperButton($('superBtn'));
input.bindGrenadeButton($('grenadeBtn'));
input.bindSwapControl($('weaponSwitch'));
$('rbSkip').addEventListener('click', () => { sfx.ui(); game?.skipReplay(); });
const postfx = new PostFX(renderer);
const hud = new Hud();
const sfx = new Sfx();

// iPhone home-screen apps and Safari like to keep an old build around: whenever the page
// opens or comes back to the front, ask the server for the current index.html and reload
// if it points to a newer bundle (never mid-match)
function checkForUpdate(): void {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src*="assets/index-"]')?.getAttribute('src');
  if (!mine) return;
  fetch(`${location.pathname}?v=${Date.now()}`, { cache: 'no-store' })
    .then((r) => r.text())
    .then((html) => {
      const live = html.match(/assets\/index-[^"']+\.js/)?.[0];
      if (live && !mine.endsWith(live) && document.getElementById('hud')?.classList.contains('hidden')) location.reload();
    })
    .catch(() => {});
}
checkForUpdate();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkForUpdate();
});

// load the 3D models before the first menu is built
await loadAssets((done, total) => {
  const el = document.getElementById('loadingBar');
  if (el) el.style.width = `${(done / total) * 100}%`;
});
makeWeaponIcons();
document.getElementById('loading')?.remove();
const menu = new MenuScene();
const save = loadSave();
const camp = save.campaign;
const settings = save.settings;
const prog = save.progress;
refreshQuests(prog);
menu.weaponSkins = prog.weaponSkins;
menu.setHeroLook(save.look);
// the lobby scenery shows the map you are about to play
menu.setBackdrop(save.quick.map);
menu.setMode(save.quick.mode);

let game: Game | null = null;
let screen: Screen = 'home';
/** quick play picks any weapon; the campaign buys and levels them */
let armoryCtx: 'quick' | 'campaign' = 'quick';
let weaponId = '';
let briefMission = -1;
/** the weapon the hero holds in the menu: your primary (or the secondary if there is none) */
const heroWeapon = () => (armoryCtx === 'campaign' ? camp.equipped || camp.secondary : save.quick.weapon);
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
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
  measureViewport(input.isTouch);
  // phones (sideways, or upright and turned by CSS) get the Brawl-Stars-like layout
  document.body.classList.toggle('phone', viewport.h <= 520 && viewport.w > viewport.h);
  const { w, h } = viewport;
  renderer.setSize(w, h, false);
  postfx.setSize(w, h);
  menu.resize(w / h);
  game?.resize(w, h);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
// Android can lock the orientation once the game runs fullscreen; iOS relies on the CSS turn
document.addEventListener('fullscreenchange', () => {
  const o = window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  if (document.fullscreenElement) o.lock?.('landscape').catch(() => {});
});
applySettings();

function persist() {
  writeSave(save);
  renderChips();
}

// ---------------------------------------------------------------- navigation

const SCREEN_TITLES: Record<Screen, string> = { home: '', campaign: 'Campaign', armory: 'Weapons', skins: 'Skins', pass: 'Pass', weaponPage: '' };

function go(to: Screen) {
  screen = to;
  $('shell').dataset.screen = to;
  $('phoneTitle').textContent = SCREEN_TITLES[to];
  $('pane-home').classList.remove('picking');
  $('emoteBar').classList.remove('show');
  $('shell').classList.toggle('hidden', to === 'weaponPage');
  $('weaponPage').classList.toggle('hidden', to !== 'weaponPage');
  for (const p of PANES) $(`pane-${p}`).classList.toggle('hidden', p !== to);
  document.querySelectorAll<HTMLElement>('.tab').forEach((t) => t.classList.toggle('active', t.dataset.go === to));
  for (const m of MODALS) $(m).classList.add('hidden');
  if (to === 'armory' && !weaponId) weaponId = heroWeapon();
  menu.setView(to === 'armory' || to === 'weaponPage' ? 'weapon' : to === 'skins' ? 'wardrobe' : to === 'campaign' ? 'campaign' : 'lobby', weaponId);
  menu.hovered = null;
  menu.setHeroWeapon(heroWeapon());
  sfx.music.play('menu');
  renderChips();
  if (to === 'home') {
    renderPlay();
    renderDaily();
    renderDailyExtras();
  }
  if (to === 'pass') {
    renderPass();
    renderQuests($('passQuests'));
  }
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
  $('pcName').textContent = prog.name;
  $('pcAvatar').textContent = (prog.name[0] ?? 'P').toUpperCase();
  $('pcTier').textContent = String(tierOf(prog.xp));
  const claimable = Array.from({ length: tierOf(prog.xp) }, (_, i) => i + 1).some((t) => !prog.claimed.includes(t));
  document.querySelector('.tab[data-go="pass"]')?.classList.toggle('dot', claimable);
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

/** The menu backdrop for a map (the container yard borrows the harbour scenery). */
const backdropOf = (mapId: string) => (mapId === 'yard' ? 'hafen' : mapId);

function renderPlay() {
  const q = save.quick;
  const list = $('playModes');
  list.innerHTML = '';
  $('playSoon').textContent = `Coming soon: ${MODES.filter((m) => !m.ready).map((m) => m.name).join(' · ')}`;
  for (const m of MODES.filter((x) => x.ready)) {
    const b = document.createElement('button');
    b.className = 'row-item' + (q.mode === m.id ? ' selected' : '');
    b.style.setProperty('--mc', MODE_COLORS[m.id]);
    b.innerHTML = `<span class="ri-icon" style="background:${MODE_COLORS[m.id]}">${modeArt(m.id, 26)}</span><span class="ri-name">${esc(m.name)}<small class="ri-desc">${esc(m.desc)}</small></span>${m.ready ? '' : '<span class="ri-tag">Soon</span>'}`;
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
    b.innerHTML = `<span class="mc-img" style="background-image:${img ? `url(${img})` : m.preview}"></span><span class="mc-name">${esc(m.name)}</span><span class="mc-check">✓</span>`;
    b.onclick = () => { sfx.select(); q.map = m.id; persist(); renderPlay(); };
    maps.appendChild(b);
  }
  seg($('playDiffs'), DIFFICULTIES.map((d) => ({ id: d.id, label: d.name })), q.difficulty, (id) => { q.difficulty = id; persist(); renderPlay(); });
  // Clash: 1 vs 1, 2 vs 2 or 3 vs 3
  seg($('playSizes'), [1, 2, 3].map((n) => ({ id: String(n), label: `${n} vs ${n}` })), String(q.size ?? 2), (id) => { q.size = Number(id); persist(); renderPlay(); });
  document.body.classList.toggle('clash-mode', q.mode === 'yard');
  const mode = MODES.find((m) => m.id === q.mode) ?? MODES[0];
  // modes with their own arena: the map picker does not apply
  const map = mapById(mode.map ?? q.map);
  document.body.classList.toggle('fixed-map', !!mode.map);
  menu.setBackdrop(backdropOf(map.id));
  $('playMapInfo').innerHTML = `<b>${esc(map.name)}</b> ${esc(map.desc)}`;
  menu.setMode(mode.id);
  $('playModeName').textContent = mode.name;
  $('playModeDesc').textContent = mode.id === 'yard' ? `${q.size ?? 2} vs ${q.size ?? 2} · new arena and gun every round · ${map.name}` : `${mode.desc} · ${map.name}`;
  // Container Clash hands everyone the same random gun each round
  $('playWeapon').textContent = mode.id === 'yard' ? 'Random gun every round' : `${weaponById(q.weapon).name} + ${weaponById(q.secondary).name}`;
  const start = $('playStart') as HTMLButtonElement;
  start.disabled = false;
  start.textContent = 'Play';
  if (party) {
    syncParty();
    if (!party.isHost) {
      // a friend sees what the host picked
      const st = party.state.settings;
      const hm = MODES.find((m) => m.id === st.mode) ?? MODES[0];
      $('playModeName').textContent = hm.name;
      const hs = st.size ?? 2;
      $('playModeDesc').textContent = hm.id === 'yard' ? `${hs} vs ${hs} · new arena and gun every round · ${mapById(st.map).name}` : `${hm.desc} · ${mapById(hm.map ?? st.map).name}`;
      menu.setBackdrop(backdropOf(hm.map ?? st.map));
      menu.setMode(hm.id);
      start.disabled = true;
      start.textContent = party.state.inMatch ? 'Match running…' : 'Waiting for host';
    } else if (party.state.members.length > 1) {
      start.textContent = 'Play together';
    }
  }
}

$('playStart').addEventListener('click', () => {
  const q = save.quick;
  if (party && party.state.members.length > 1) {
    if (!party.isHost) return;
    if (!PARTY_MODES.includes(q.mode)) {
      toast(`${MODES.find((m) => m.id === q.mode)?.name ?? 'This mode'} can't be played with friends yet`);
      return;
    }
    syncParty();
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    const pm = createMode(q.mode, undefined, q.size ?? 2);
    const info = party.start(names, pm.botWeapons ?? WEAPONS.map((w) => w.id), pm.teamSizes?.[0] ?? 3);
    if (info) startPartyMatch(info);
    return;
  }
  startMatch({ mode: q.mode, map: q.map, difficulty: q.difficulty, weapon: q.weapon, secondary: q.secondary, teamSize: q.size ?? 2 }, null);
});

// ---------------------------------------------------------------- friends party

let party: Party | null = null;

function toast(text: string) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.remove('on');
  void el.offsetWidth;
  el.classList.add('on');
}

function partyMe(): Member {
  return { id: social.user?.id ?? '', name: social.user?.name ?? prog.name, look: save.look, weapon: save.quick.weapon, secondary: save.quick.secondary };
}

let sentMe = '';
let sentSettings = '';
/** Keep the party up to date with my weapons and (as host) the chosen mode and map. */
function syncParty() {
  if (!party) return;
  const me = partyMe();
  const key = JSON.stringify([me.name, me.look, me.weapon, me.secondary]);
  if (key !== sentMe) {
    sentMe = key;
    party.updateMe({ name: me.name, look: me.look, weapon: me.weapon, secondary: me.secondary });
  }
  if (party.isHost) {
    const q = save.quick;
    const st = JSON.stringify([q.mode, q.map, q.difficulty, q.size ?? 2]);
    if (st !== sentSettings) {
      sentSettings = st;
      party.setSettings({ mode: q.mode, map: q.map, difficulty: q.difficulty, size: q.size ?? 2 });
    }
  }
}

function attachParty(p: Party) {
  party = p;
  sentMe = '';
  sentSettings = '';
  p.onChange = () => {
    renderParty();
    if (screen === 'home' && !game) renderPlay();
    social.setStatus(p.hostId, p.state.inMatch);
    renderFriends();
  };
  p.onGame = (m, from) => game?.onNet(m, from);
  p.onStart = (info) => startPartyMatch(info);
  p.onPeerGone = (id) => game?.dropPeer(id);
  p.onClosed = (why) => {
    if (party === p) party = null;
    social.setStatus(null, false);
    renderFriends();
    if (why) toast(why);
    // the host is gone: nothing will move any more
    if (game?.isClient && $('end').classList.contains('hidden')) leaveMatch();
    renderParty();
    if (screen === 'home' && !game) renderPlay();
  };
  syncParty();
  renderParty();
  renderPlay();
  social.setStatus(p.hostId, false);
}

function startPartyMatch(info: StartInfo) {
  if (!party) return;
  const idx = info.roster.findIndex((r) => r.peer === party!.myId);
  if (idx < 0) return;
  const r = info.roster[idx];
  const s = info.settings;
  startMatch({
    mode: s.mode, map: s.map, difficulty: s.difficulty, weapon: r.weapon, secondary: r.secondary, teamSize: s.size,
    roster: info.roster, localIndex: idx, seed: info.seed,
  }, null, 'home', party.port());
}

/** The party strip at the top of the home screen, and the party members standing in the lobby. */
function renderParty() {
  let el = document.getElementById('partyBar');
  if (!party) {
    el?.remove();
    document.body.classList.remove('in-party');
    menu.setParty(null, []);
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'partyBar';
    $('pane-home').appendChild(el);
  }
  document.body.classList.add('in-party');
  const p = party;
  const me = p.state.members.find((m) => m.id === p.myId);
  menu.setParty(me?.name ?? partyMe().name, p.state.members.filter((m) => m.id !== p.myId && p.connected(m.id)));
  const members = p.state.members.map((m) => {
    const on = p.connected(m.id);
    const host = m.id === p.state.host;
    return `<div class="pm${on ? ' on' : ''}${m.id === p.myId ? ' me' : ''}"><span class="pm-av">${host ? '♛' : esc((m.name[0] ?? '?').toUpperCase())}</span>` +
      `<span class="pm-name">${esc(m.name)}</span></div>`;
  }).join('');
  el.innerHTML = `<span class="pb-title">Party <b>${p.state.members.length}/4</b></span>${members}<button class="pb-leave" id="partyLeave" aria-label="Leave party">Leave</button>`;
  $('partyLeave').onclick = () => {
    sfx.ui();
    p.leave();
  };
}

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
    b.innerHTML = `<span class="ri-no">${String(i + 1).padStart(2, '0')}</span><span class="ri-name">${unlocked ? esc(m.name) : 'Locked'}</span><span class="ri-stars">${stars(camp.stars[m.id] ?? 0)}</span>`;
    if (unlocked) b.onclick = () => { sfx.select(); briefMission = i; renderCampaign(); };
    list.appendChild(b);
  });

  const m = MISSIONS[briefMission];
  const got = camp.stars[m.id] ?? 0;
  $('briefNo').textContent = `Mission ${briefMission + 1} of ${MISSIONS.length}`;
  $('campTitle').title = CAMPAIGN_INTRO;
  $('briefName').textContent = m.name;
  $('briefStory').textContent = m.story;
  $('briefFacts').innerHTML = [mapById(m.map).name, `Enemies: ${DIFFICULTIES.find((d) => d.id === m.difficulty)!.name}`,
    `${m.spec.lives} lives`, `${m.reward} $`].map((t) => `<span>${esc(t)}</span>`).join('');
  $('briefObjectives').innerHTML = m.spec.objectives.map((o) => `<li>${esc(o.label)}</li>`).join('');
  $('briefTasks').innerHTML = starTexts(m).map((t, k) => `<li class="${k < got ? 'done' : ''}">${esc(t)}</li>`).join('');
  $('briefWeapon').textContent = [camp.equipped, camp.secondary].filter(Boolean)
    .map((id) => `${weaponById(id).name} Lv ${camp.weapons[id]}`).join(' + ');

  const ups = $('upgrades');
  ups.innerHTML = '';
  const rows: { key: 'hpLvl' | 'speedLvl'; name: string; desc: string }[] = [
    { key: 'hpLvl', name: 'Health', desc: `+${HP_PER_LEVEL} per level` },
    { key: 'speedLvl', name: 'Speed', desc: `+${Math.round(SPEED_PER_LEVEL * 100)}% per level` },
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
    weapon: camp.equipped || camp.secondary,
    weaponLevel: camp.weapons[camp.equipped || camp.secondary],
    secondary: camp.equipped ? camp.secondary : undefined,
    secondaryLevel: camp.weapons[camp.secondary],
    maxHp: 100 + camp.hpLvl * HP_PER_LEVEL,
    speedMul: 1 + camp.speedLvl * SPEED_PER_LEVEL,
    campaign: true,
  }, m);
});

// ---------------------------------------------------------------- weapons tab

let armFilter: WeaponClass | 'all' = 'all';

function renderArmory() {
  seg($('armoryCtx'), [{ id: 'quick', label: 'Quick play' }, { id: 'campaign', label: 'Campaign' }], armoryCtx, (id) => {
    armoryCtx = id as 'quick' | 'campaign';
    menu.setHeroWeapon(heroWeapon());
    renderArmory();
  });
  const quick = armoryCtx === 'quick';
  const slots = quick ? { primary: save.quick.weapon, secondary: save.quick.secondary } : { primary: camp.equipped, secondary: camp.secondary };
  for (const [key, el] of [['primary', $('loPrimary')], ['secondary', $('loSecondary')]] as const) {
    const id = slots[key];
    const label = key === 'primary' ? 'Primary' : 'Secondary';
    if (!id) {
      el.style.setProperty('--wc', '#3a4560');
      el.innerHTML = `<small>${label}</small><b>Empty</b><span class="lo-sub">Buy a rifle, shotgun or sniper</span>`;
    } else {
      const w = weaponById(id);
      el.innerHTML = `<small>${label}</small><img src="${weaponIcon(id)}" alt=""><b>${esc(w.name)}</b><span class="lo-sub">${quick ? CLASSES.find((c) => c.id === w.cls)!.name : `Level ${camp.weapons[id]}`}</span>`;
    }
    el.onclick = () => {
      sfx.select();
      armFilter = CLASSES.find((c) => c.slot === key)!.id;
      renderArmory();
    };
  }
  // no tiers: just how many weapons there are in each class
  const count = (id: string) => WEAPONS.filter((w) => id === 'all' || w.cls === id).length;
  const chips = [{ id: 'all', label: `All <i>${count('all')}</i>` }, ...CLASSES.map((c) => ({ id: c.id, label: `${c.icon} ${c.plural} <i>${count(c.id)}</i>` }))];
  $('armFilter').innerHTML = chips.map((c) => `<button class="af-chip${armFilter === c.id ? ' on' : ''}" data-f="${c.id}">${c.label}</button>`).join('');
  $('armFilter').querySelectorAll<HTMLElement>('.af-chip').forEach((b) => (b.onclick = () => {
    sfx.select();
    armFilter = b.dataset.f as WeaponClass | 'all';
    renderArmory();
  }));
  const grid = $('armGrid');
  grid.innerHTML = '';
  for (const w of WEAPONS) {
    if (armFilter !== 'all' && w.cls !== armFilter) continue;
    const lvl = camp.weapons[w.id] ?? 0;
    const locked = !quick && lvl === 0;
    const eq = slots.primary === w.id ? 'Primary' : slots.secondary === w.id ? 'Secondary' : '';
    const meta = quick ? CLASSES.find((c) => c.id === w.cls)!.name : locked ? `🔒 ${WEAPON_PRICES[w.id]} $` : `Level ${lvl}`;
    const card = document.createElement('button');
    card.className = `wc2${locked ? ' locked' : ''}${eq ? ' eq' : ''}`;
    card.innerHTML = `<span class="wc2-cls">${CLASSES.find((c) => c.id === w.cls)!.icon}</span>${eq ? `<span class="wc2-eq">${eq}</span>` : ''}
      <img src="${weaponIcon(w.id)}" alt=""><span class="wc2-name">${esc(w.name)}</span><span class="wc2-meta">${meta}</span>`;
    card.onclick = () => {
      sfx.unlock();
      sfx.ui();
      weaponId = w.id;
      go('weaponPage');
    };
    grid.appendChild(card);
  }
}

// ---------------------------------------------------------------- wardrobe

type WardCat = 'costume' | 'hat' | 'face' | 'skin' | 'hatColor' | 'accessory' | 'pants' | 'victory';
const WARD_CATS: { id: WardCat; name: string }[] = [
  { id: 'costume', name: 'Costume' }, { id: 'hat', name: 'Head' }, { id: 'face', name: 'Face' },
  { id: 'skin', name: 'Skin' }, { id: 'hatColor', name: 'Hair & hat' }, { id: 'accessory', name: 'Extras' },
  { id: 'pants', name: 'Trousers' }, { id: 'victory', name: 'Victory move' },
];
let wardCat: WardCat = 'costume';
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
      b.title = c === 0 ? 'Team colour' : '';
      b.onclick = () => setLook({ [key]: c } as Partial<Look>);
      box.appendChild(b);
    }
  };
  box.classList.remove('swatches');
  let hint = '';
  switch (wardCat) {
    case 'costume':
      chip('No costume', !L.costume, () => setLook({ costume: null }));
      for (const c of COSTUMES) {
        const open = stars >= c.stars;
        chip(c.name, L.costume === c.id, () => setLook({ costume: c.id }), `<small>${open ? 'unlocked' : `🔒 ${c.stars} ★`}</small>`, !open);
      }
      hint = 'Costumes unlock with campaign stars. Your team colour stays visible as a stripe.';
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
      hint = 'Applies to hair, beanie and headband.';
      break;
    case 'pants':
      swatch(PANTS_COLORS, L.pants, 'pants');
      hint = 'The split swatch uses your dark team colour.';
      break;
    case 'victory': {
      const tier = tierOf(prog.xp);
      const cur = prog.victory ?? 'cheer';
      for (const v of VICTORIES) {
        const open = tier >= v.tier;
        chip(`${v.icon} ${v.name}`, cur === v.id, () => {
          prog.victory = v.id;
          persist();
          sfx.select();
          menu.playEmote(v.id);
          renderWardrobe();
        }, `<small>${open ? (cur === v.id ? 'equipped' : 'tap to try') : `🔒 Pass tier ${v.tier}`}</small>`, !open);
      }
      hint = 'Your hero does this on the podium after every win.';
      break;
    }
  }
  if (L.costume && wardCat !== 'costume' && wardCat !== 'hatColor' && wardCat !== 'victory') hint = 'You are wearing a costume that covers head and face. Take it off under Costume.';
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
let dragT = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (game || (screen !== 'skins' && screen !== 'home')) return;
  dragX = toLocal(e.clientX, e.clientY)[0];
  dragT = performance.now();
  menu.dragging = true;
  menu.spinVel = 0;
});
window.addEventListener('pointermove', (e) => {
  if (dragX === null) return;
  const x = toLocal(e.clientX, e.clientY)[0];
  const now = performance.now();
  const d = (x - dragX) * 0.012;
  menu.heroSpin += d;
  menu.spinVel = menu.spinVel * 0.5 + (d / Math.max(0.008, (now - dragT) / 1000)) * 0.5;
  dragX = x;
  dragT = now;
});
const endDrag = () => {
  if (dragX !== null && performance.now() - dragT > 80) menu.spinVel = 0;
  dragX = null;
  menu.dragging = false;
};
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);

// ---------------------------------------------------------------- pass, quests, profile, emotes

function grant(r: Reward) {
  if (r.kind === 'cash') camp.money += r.amount;
  if (r.kind === 'skin' && !prog.skins.includes(r.id)) prog.skins.push(r.id);
  if (r.kind === 'emote' && !prog.emotes.includes(r.id)) prog.emotes.push(r.id);
}

function claimTier(t: number) {
  if (prog.claimed.includes(t) || tierOf(prog.xp) < t) return;
  prog.claimed.push(t);
  grant(PASS[t - 1]);
  sfx.buy();
  persist();
}

const rewardIcon = (r: Reward) => {
  if (r.kind === 'cash') return '<span class="ri-cash">$</span>';
  if (r.kind === 'emote') return '<span class="ri-emote">♪</span>';
  const s = SKINS.find((x) => x.id === r.id)!;
  const c = `#${s.color.toString(16).padStart(6, '0')}`;
  return `<span class="ri-skin" style="background:${c};box-shadow:0 0 ${s.glow * 18}px ${c}"></span>`;
};

function renderPass() {
  const tier = tierOf(prog.xp);
  $('passTier').textContent = String(tier);
  $('passBar').style.width = `${tierProgress(prog.xp) * 100}%`;
  $('passXp').textContent = tier >= TIERS ? 'Max tier' : `${prog.xp % XP_PER_TIER} / ${XP_PER_TIER} XP`;
  const track = $('passTrack');
  track.innerHTML = '';
  PASS.forEach((r, i) => {
    const t = i + 1;
    const got = prog.claimed.includes(t), open = tier >= t;
    const card = document.createElement('button');
    card.className = 'tiercard' + (got ? ' got' : open ? ' open' : '') + (r.kind !== 'cash' ? ' special' : '');
    card.innerHTML = `<span class="tc-n">${t}</span>${rewardIcon(r)}<span class="tc-name">${esc(rewardName(r))}</span><span class="tc-state">${got ? '✔ Claimed' : open ? 'Claim' : '🔒'}</span>`;
    if (open && !got) card.onclick = () => { claimTier(t); renderPass(); };
    track.appendChild(card);
  });
  const cur = track.children[Math.max(0, tier - 2)] as HTMLElement | undefined;
  cur?.scrollIntoView({ inline: 'start', block: 'nearest' });
  ($('passClaimAll') as HTMLButtonElement).disabled = !PASS.some((_, i) => tier >= i + 1 && !prog.claimed.includes(i + 1));
}
$('passClaimAll').addEventListener('click', () => {
  for (let t = 1; t <= tierOf(prog.xp); t++) claimTier(t);
  renderPass();
});

function renderDaily() {
  renderQuests($('dailyList'));
  renderQuests($('passQuests'));
  const qs = prog.quests.list;
  $('questCount').textContent = `${qs.filter((q) => q.progress >= q.goal).length}/${qs.length}`;
  $('questChip').classList.toggle('dot', qs.some((q) => q.progress >= q.goal && !q.claimed));
}

function renderQuests(list: HTMLElement) {
  refreshQuests(prog);
  list.innerHTML = '';
  for (const q of prog.quests.list) {
    const done = q.progress >= q.goal;
    const row = document.createElement('div');
    row.className = 'quest' + (q.claimed ? ' claimed' : done ? ' done' : '');
    row.innerHTML = `<div class="q-top"><span>${esc(q.text)}</span><b>${q.progress}/${q.goal}</b></div><div class="q-bar"><div style="width:${(q.progress / q.goal) * 100}%"></div></div>`;
    if (done && !q.claimed) {
      const b = document.createElement('button');
      b.className = 'btn-line q-claim';
      b.textContent = `Claim +${QUEST_XP} XP · ${QUEST_CASH} $`;
      b.onclick = () => {
        q.claimed = true;
        prog.xp += QUEST_XP;
        camp.money += QUEST_CASH;
        sfx.buy();
        persist();
        renderDaily();
        if (screen === 'pass') renderPass();
      };
      row.appendChild(b);
    }
    list.appendChild(row);
  }
}

function renderDailyExtras() {
  const hrs = 24 - new Date().getUTCHours();
  $('dailyReset').textContent = `new in ${hrs} h`;
  $('dcTier').textContent = String(tierOf(prog.xp));
  $('dcBar').style.width = `${tierProgress(prog.xp) * 100}%`;
  const n = NEWS[Math.floor(Date.now() / 86400000) % NEWS.length];
  $('newsLine').innerHTML = `<b>NEW</b> ${esc(n.title)} · <span>${esc(n.text)}</span>`;
  const bar = $('emoteBar');
  bar.innerHTML = '';
  for (const e of EMOTES) {
    const b = document.createElement('button');
    const owned = prog.emotes.includes(e.id);
    b.className = 'emote' + (owned ? '' : ' locked');
    b.innerHTML = `<i>${owned ? e.icon : '🔒'}</i><span>${esc(e.name)}</span>`;
    b.title = owned ? 'Play emote' : 'Unlock it in the pass';
    if (owned) b.onclick = () => {
      sfx.select();
      menu.playEmote(e.id);
      bar.classList.remove('show');
      const bub = $('emoteBubble');
      bub.innerHTML = `<i>${e.icon}</i><b>${esc(e.name)}!</b>`;
      bub.classList.remove('pop');
      void bub.offsetWidth;
      bub.classList.add('pop');
    };
    bar.appendChild(b);
  }
}

$('playPick').addEventListener('click', () => {
  if (!document.body.classList.contains('phone')) return;
  sfx.ui();
  $('pane-home').classList.add('picking');
  animateIn('home');
});
$('pickDone').addEventListener('click', () => {
  sfx.select();
  $('pane-home').classList.remove('picking');
});
$('emoteToggle').addEventListener('click', () => {
  sfx.ui();
  $('emoteBar').classList.toggle('show');
});

function openProfile() {
  sfx.ui();
  ($('profName') as HTMLInputElement).value = prog.name;
  const s = prog.stats;
  const fav = favouriteWeapon(prog);
  const kd = s.deaths ? (s.kills / s.deaths).toFixed(2) : String(s.kills);
  const cells: [string, string][] = [
    ['Pass tier', `${tierOf(prog.xp)} / ${TIERS}`], ['Matches', String(s.matches)], ['Wins', String(s.wins)],
    ['Win rate', s.matches ? `${Math.round((s.wins / s.matches) * 100)}%` : '–'], ['Kills', String(s.kills)], ['K/D', kd],
    ['Crits', String(s.crits)], ['Favourite', fav ? weaponById(fav).name : '–'], ['Campaign stars', `${totalStars()} ★`],
  ];
  $('profStats').innerHTML = cells.map(([k, v]) => `<div><small>${k}</small><b>${esc(v)}</b></div>`).join('');
  $('profile').classList.remove('hidden');
  popIn('profile');
}
$('profileBtn').addEventListener('click', () => { sfx.unlock(); openProfile(); });
$('profileClose').addEventListener('click', () => { sfx.ui(); $('profile').classList.add('hidden'); });
$('profName').addEventListener('input', () => {
  prog.name = (($('profName') as HTMLInputElement).value.trim() || 'Player').slice(0, 14);
  persist();
});

function renderSkinRow(w: string) {
  const row = $('wpSkins');
  row.innerHTML = '';
  const current = prog.weaponSkins[w] ?? 'default';
  for (const s of SKINS) {
    const owned = prog.skins.includes(s.id);
    const b = document.createElement('button');
    const c = `#${s.color.toString(16).padStart(6, '0')}`;
    b.className = 'skin-sw' + (current === s.id ? ' selected' : '') + (owned ? '' : ' locked');
    b.style.background = s.id === 'default' ? 'linear-gradient(135deg,#4a505e,#8d96a8)' : c;
    if (s.glow > 0.5) b.style.boxShadow = `0 0 12px ${c}`;
    b.title = owned ? s.name : `${s.name} · unlock in the pass`;
    b.innerHTML = owned ? '' : '🔒';
    if (owned) b.onclick = () => {
      prog.weaponSkins[w] = s.id;
      sfx.select();
      persist();
      menu.refreshViewer();
      menu.setHeroWeapon(heroWeapon(), true);
      renderSkinRow(w);
    };
    row.appendChild(b);
  }
}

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
  renderSkinRow(w.id);
  const quick = armoryCtx === 'quick';
  const lvl = quick ? 1 : camp.weapons[w.id];
  $('wpName').textContent = w.name;
  const cls = CLASSES.find((c) => c.id === w.cls)!;
  $('wpClass').innerHTML = `${cls.icon} ${cls.name} · ${cls.slot}`;
  const shown = quick ? 0 : lvl;
  $('wpLevels').innerHTML = Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < shown ? 'on' : ''}"></i>`).join('');
  $('wpLvlText').textContent = quick ? 'Quick play · unlocked' : lvl > 0 ? `Level ${lvl}` : `🔒 ${WEAPON_PRICES[w.id]} $`;
  $('wpDesc').innerHTML = `${esc(w.desc)}<br><b class="super-line">⚡ ${esc(w.superName)}</b> · ${esc(w.superDesc)}`;
  const base = levelStats(w, 1);
  const up = levelStats(w, Math.max(1, lvl));
  const bars: [string, number, number, string][] = [
    ['Damage', (base.damage * w.pellets) / 100, (up.damage * w.pellets) / 100, `${Math.round(up.damage * w.pellets)}`],
    ['DPS', dps(w) / 140, (dps(w) * up.damage) / base.damage / 140, `${Math.round((dps(w) * up.damage) / base.damage)}`],
    ['Fire rate', (w.fireRate * (w.burst ?? 1)) / 15, (w.fireRate * (w.burst ?? 1)) / 15, w.burst ? `${w.fireRate}×${w.burst}/s` : `${w.fireRate}/s`],
    ['Magazine', base.mag / 60, up.mag / 60, `${up.mag}`],
    ['Reload', 1 - base.reload / 3, 1 - up.reload / 3, `${up.reload.toFixed(1)} s`],
    ['Range', w.range / 60, w.range / 60, `${w.range} m`],
    ['Mobility', (w.moveMul - 0.8) / 0.3, (w.moveMul - 0.8) / 0.3, `${Math.round(w.moveMul * 100)} %`],
  ];
  $('wpStats').innerHTML = bars.map(([n, b, u, v]) => {
    const pb = Math.round(Math.min(1, b) * 100), pu = Math.round(Math.min(1, u) * 100);
    return `<div class="wstat"><span>${n}</span><div class="wbar"><u class="bonus" style="width:${pu}%"></u><u style="width:${pb}%"></u></div><em>${v}</em></div>`;
  }).join('');

  const box = $('wpCampaign');
  if (quick) {
    const slot = slotOf(w);
    const sel = (slot === 'primary' ? save.quick.weapon : save.quick.secondary) === w.id;
    box.innerHTML = `<b>Quick play</b><small>All weapons unlocked, no levels.</small>`;
    const b = document.createElement('button');
    b.className = 'btn ok';
    b.style.marginTop = '10px';
    b.style.width = '100%';
    b.textContent = sel ? `✔ Your ${slot}` : `Equip as ${slot}`;
    b.disabled = sel;
    b.onclick = () => {
      if (slot === 'primary') save.quick.weapon = w.id;
      else save.quick.secondary = w.id;
      menu.setHeroWeapon(heroWeapon());
      sfx.ui();
      persist();
      renderWeaponPage();
    };
    box.appendChild(b);
    return;
  }
  box.innerHTML = `<b>Campaign</b><small>Buy and upgrade with cash from missions.</small>`;
  const row = document.createElement('div');
  row.className = 'row';
  const info = document.createElement('div');
  const action = document.createElement('button');
  action.className = 'btn';
  if (lvl === 0) {
    const price = WEAPON_PRICES[w.id];
    info.innerHTML = `<small>Not owned yet</small>`;
    action.textContent = `Buy · ${price} $`;
    action.disabled = camp.money < price;
    action.onclick = () => {
      camp.money -= price;
      camp.weapons[w.id] = 1;
      sfx.buy();
      persist();
      renderWeaponPage();
    };
  } else {
    info.innerHTML = `<small>Level ${lvl} of ${MAX_LEVEL}</small><div class="pips">${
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
    const slot = slotOf(w);
    const isEq = (slot === 'primary' ? camp.equipped : camp.secondary) === w.id;
    equip.className = 'btn ok';
    equip.style.marginTop = '10px';
    equip.style.width = '100%';
    equip.textContent = isEq ? `✔ Your ${slot}` : `Equip as ${slot}`;
    equip.disabled = isEq;
    equip.onclick = () => {
      if (slot === 'primary') camp.equipped = w.id;
      else camp.secondary = w.id;
      sfx.ui();
      persist();
      menu.setHeroWeapon(heroWeapon());
      renderWeaponPage();
    };
    box.appendChild(equip);
  }
}

// ---------------------------------------------------------------- match

function startMatch(opts: MatchOptions, mission: Mission | null, returnTo?: Screen, net?: NetPort) {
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
  game = new Game(renderer, input, hud, sfx, { ...opts, settings, look: save.look, weaponSkins: prog.weaponSkins, playerName: prog.name === 'Player' ? undefined : prog.name }, onEnd, net ?? null);
  if (opts.mode !== 'range') playIntro(game, opts, mission);
  game.renderFn = (s, c, d) => {
    postfx.focus = 0;
    postfx.menu = false;
    postfx.render(s, c, d);
  };
  sfx.music.play(opts.mode === 'range' ? 'off' : 'battle');
  resize();
}

const TIPS = [
  'Bushes hide you until you shoot or someone stands right next to you.',
  'Dead-centre hits are crits and deal 50% more damage.',
  'Jump pads launch you across the map. You can shoot mid-air.',
  'Your super charges as you deal damage. Fire it with E.',
  'Crates can be shot to pieces to open new paths.',
  'Vests soak 50 damage before your health takes a hit.',
  'Rustling bushes give away someone moving inside.',
  'Pick up grenades and throw them with G.',
  'A shield bubble blocks all damage for a few seconds.',
];
let introRunning = false;

/** CoD-style versus screen: map, both teams, a tip, then the match starts. */
function playIntro(g: Game, opts: MatchOptions, mission: Mission | null) {
  introRunning = true;
  g.paused = true;
  hud.hide();
  const mode = MODES.find((m) => m.id === opts.mode);
  $('miMode').textContent = mission ? `Mission · ${mission.name}` : mode?.name ?? '';
  $('miMap').textContent = mapById(mode?.map ?? opts.map).name;
  const names = (team: 0 | 1) => g.actors.filter((a) => a.team === team)
    .map((a) => `<span class="${a.isPlayer ? 'me' : ''}">${esc(a.name)}</span>`).join('');
  $('miBlue').innerHTML = names(0);
  $('miRed').innerHTML = names(1) || '<span>Red Brick Gang</span>';
  $('miTip').textContent = `Tip: ${TIPS[(Math.random() * TIPS.length) | 0]}`;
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
  if (party?.isHost && game?.net) party.setInMatch(false);
  // pass XP, stats and daily quests for every real match
  if (lastMatch && lastMatch.opts.mode !== 'range') {
    const mp = applyMatch(prog, {
      won: r.winner === 0, kills: r.kills, deaths: r.deaths, weapon: lastMatch.opts.weapon, mode: lastMatch.opts.mode, ...r.stats,
    });
    persist();
    const tierUp = mp.tierAfter > mp.tierBefore;
    $('endPass').innerHTML = `<div class="ep-row"><span>Pass XP</span><b>+${mp.xp}</b></div>` +
      `<div class="ep-bar"><div style="width:${tierProgress(prog.xp) * 100}%"></div></div>` +
      `<div class="ep-tier">Tier ${tierOf(prog.xp)}${tierUp ? ' · <em>TIER UP!</em>' : ''}</div>` +
      mp.questsDone.map((q) => `<div class="ep-quest">✔ Quest done: ${esc(q)}</div>`).join('');
  } else {
    $('endPass').innerHTML = '';
  }
  // winners for the podium: best of the winning team (you alone in missions); the MVP gets a sign
  if (game) {
    const team = r.winner === 1 ? 1 : 0;
    const mvp = r.board[0];
    const pool = mission ? r.board.filter((b) => b.isPlayer) : r.board.filter((b) => b.team === team);
    const top = pool.slice(0, 3);
    // after a win you always stand on the podium, so your victory move is seen
    const me = pool.find((b) => b.isPlayer);
    if (me && !top.includes(me) && top.length === 3) top[2] = me;
    const podium = top.map((b) => ({
      look: b.look, team: b.team, weapon: b.weapon, mvp: !mission && b === mvp,
      // you celebrate with your own victory move
      move: b.isPlayer && (r.winner === 0 || r.placement === 1) ? (prog.victory ?? 'cheer') : undefined,
    }));
    setTimeout(() => {
      game?.dispose();
      game = null;
      hud.hide();
      $('end').classList.add('podium');
      menu.showPodium(podium);
    }, 0);
  }
  $('endTitle').textContent = r.winner === 0 ? 'VICTORY!' : r.winner === 1 ? 'DEFEAT' : 'DRAW';
  $('endTitle').className = r.winner === 0 ? 'win' : r.winner === 1 ? 'lose' : '';
  $('endScore').innerHTML = `<span class="blue">${r.scores[0]}</span> : <span class="red">${r.scores[1]}</span>`;
  if (r.placement !== undefined) {
    $('endTitle').textContent = r.placement === 1 ? 'SHOWDOWN WON!' : `#${r.placement} OF ${SHOWDOWN_SQUADS}`;
    $('endTitle').className = r.placement <= 2 ? 'win' : 'lose';
    $('endScore').innerHTML = `<span class="blue">Your duo finished #${r.placement}</span>`;
  }
  renderBoard(r, !!mission);
  $('endKillsLabel').textContent = 'Kills';
  $('endDeathsLabel').textContent = 'Deaths';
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
    $('endKillsLabel').textContent = 'Time';
    $('endKills').textContent = `${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`;
    $('endDeathsLabel').textContent = 'Kills';
    $('endDeaths').textContent = String(r.kills);
    $('endTitle').textContent = r.winner === 0 ? 'MISSION COMPLETE' : 'MISSION FAILED';
    countUp($('endXp'), o.xp);
    $('levelUp').classList.toggle('hidden', rankInfo(camp.xp).rank === before);
  }
  $('end').classList.remove('hidden');
  sfx.music.play('menu');
}

/** MVP card and a compact scoreboard: kills, deaths, damage for everyone. */
function renderBoard(r: MatchResult, mission: boolean) {
  const mvpEl = $('endMvp'), board = $('endBoard');
  mvpEl.classList.toggle('hidden', mission || !r.board.length);
  board.classList.toggle('hidden', mission || !r.board.length);
  if (mission || !r.board.length) return;
  const m = r.board[0];
  mvpEl.innerHTML = `<span class="mvp-tag">★ MVP</span><img src="${weaponIcon(m.weapon)}" alt=""><b class="t${m.team}">${esc(m.isPlayer ? 'You' : m.name)}</b>` +
    `<span class="mvp-stats"><em>${m.kills}</em> kills · <em>${m.damage}</em> damage</span>`;
  const rows = r.board.slice(0, 6);
  if (!rows.some((b) => b.isPlayer)) {
    const me = r.board.find((b) => b.isPlayer);
    if (me) rows[rows.length - 1] = me;
  }
  board.innerHTML = `<div class="br head"><span>#</span><span>Player</span><span>K</span><span>D</span><span>DMG</span></div>` +
    rows.map((b) => `<div class="br${b.isPlayer ? ' me' : ''}"><span>${r.board.indexOf(b) + 1}</span>` +
      `<span class="t${b.team}"><img src="${weaponIcon(b.weapon)}" alt="">${esc(b.isPlayer ? 'You' : b.name)}${b === m ? ' ★' : ''}</span>` +
      `<span>${b.kills}</span><span>${b.deaths}</span><span>${b.damage}</span></div>`).join('');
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
  // walking out of a running friends match: the host ends it for everyone, a friend hands over to a bot
  if (game?.net && $('end').classList.contains('hidden')) {
    if (game.isClient) game.net.send({ t: 'quit' });
    else game.net.send({ t: 'end', w: -1 });
  }
  if (party?.isHost) party.setInMatch(false);
  $('end').classList.remove('podium');
  game?.dispose();
  game = null;
  hud.hide();
  go(lastMatch?.returnTo ?? (lastMatch?.mission ? 'campaign' : 'home'));
}

function setPaused(p: boolean) {
  if (!game) return;
  // friends match: the menu opens, but the match keeps running for everyone
  if (!game.net) game.paused = p;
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
$('menuBtn').addEventListener('click', leaveMatch);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && !game.net && !game.paused && !introRunning && $('end').classList.contains('hidden')) setPaused(true);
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
    postfx.menu = true;
    postfx.render(menu.scene, menu.camera, dt);
    const head = menu.heroHeadScreen(viewport.w, viewport.h);
    const bub = $('emoteBubble');
    bub.classList.toggle('on', head.on && screen === 'home');
    if (head.on) bub.style.transform = `translate(${head.x}px, ${Math.max(84, head.y)}px)`;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------------------------------------------------------------- friends

const social = new Social();
let friendsMode: 'signup' | 'login' = 'signup';
let friendsMsg = '';

social.onChange = () => {
  renderFriends();
  renderFriendsBadge();
};
social.onInvite = (from, host) => showInvite(from.name, host);
void social.init().then(renderFriendsBadge);

function renderFriendsBadge() {
  const b = $('friendsBadge');
  const incoming = social.friends.filter((f) => f.status === 'incoming').length;
  const online = social.friends.filter((f) => f.status === 'accepted' && f.online).length;
  b.classList.toggle('hidden', !incoming && !online);
  b.className = incoming ? 'alert' : online ? 'online' : 'hidden';
  b.textContent = incoming ? String(incoming) : String(online);
}

/** Open your own party (if needed) and invite a friend into it. */
function inviteFriend(id: string, name: string) {
  if (!social.user) return;
  if (party && !party.isHost) {
    toast('Only the party host can invite');
    return;
  }
  if (!party) {
    const q = save.quick;
    attachParty(Party.host(social.room(social.user.id), partyMe(), { mode: q.mode, map: q.map, difficulty: q.difficulty }));
  }
  social.invite(id, party!.hostId);
  toast(`Invite sent to ${name}`);
}

function joinParty(hostId: string) {
  if (!social.user || party?.hostId === hostId) return;
  party?.leave();
  attachParty(Party.join(social.room(hostId), partyMe(), hostId));
  $('friends').classList.add('hidden');
  go('home');
}

let inviteTimer = 0;
function showInvite(name: string, hostId: string) {
  const card = $('inviteCard');
  card.innerHTML = `<span class="iv-icon">🎮</span><div class="iv-text"><b>${esc(name)}</b><small>invites you to play</small></div>` +
    '<button class="iv-join" id="ivJoin">JOIN</button><button class="iv-no" id="ivNo" aria-label="Dismiss">✕</button>';
  card.classList.remove('hidden');
  sfx.select();
  const hide = () => card.classList.add('hidden');
  $('ivJoin').onclick = () => {
    hide();
    if (game) {
      toast('Finish your match first');
      return;
    }
    sfx.ui();
    joinParty(hostId);
  };
  $('ivNo').onclick = () => { sfx.ui(); hide(); };
  window.clearTimeout(inviteTimer);
  inviteTimer = window.setTimeout(hide, 25000);
}

function renderFriends() {
  const body = $('friendsBody');
  if (!body || $('friends').classList.contains('hidden')) return;
  if (!social.enabled) {
    body.innerHTML = '<p class="fr-note">Online friends are not switched on yet.</p>';
    return;
  }
  const msg = friendsMsg ? `<div class="fr-msg">${esc(friendsMsg)}</div>` : '';
  if (!social.user) {
    const signup = friendsMode === 'signup';
    body.innerHTML = `<div class="seg-s fr-tabs"><button class="${signup ? 'on' : ''}" data-fm="signup">Create account</button><button class="${signup ? '' : 'on'}" data-fm="login">Log in</button></div>` +
      `<p class="fr-note">${signup ? 'Pick a name your friends can find you by.' : 'Welcome back!'}</p>` +
      '<input class="fr-in" id="frName" maxlength="14" placeholder="Name" autocomplete="username" spellcheck="false">' +
      `<input class="fr-in" id="frPass" type="password" placeholder="Password" autocomplete="${signup ? 'new-password' : 'current-password'}">` +
      `${msg}<button class="btn fr-go" id="frGo">${signup ? 'Create account' : 'Log in'}</button>`;
    body.querySelectorAll<HTMLButtonElement>('[data-fm]').forEach((b) => (b.onclick = () => {
      friendsMode = b.dataset.fm as 'signup' | 'login';
      friendsMsg = '';
      renderFriends();
    }));
    const go = async () => {
      const name = ($('frName') as HTMLInputElement).value, pass = ($('frPass') as HTMLInputElement).value;
      ($('frGo') as HTMLButtonElement).disabled = true;
      friendsMsg = (await (friendsMode === 'signup' ? social.signUp(name, pass) : social.signIn(name, pass))) ?? '';
      renderFriends();
      if (!friendsMsg) sfx.select();
    };
    $('frGo').onclick = () => void go();
    $('frPass').onkeydown = (e) => { if (e.key === 'Enter') void go(); };
    return;
  }
  const row = (f: typeof social.friends[number], extra: string) =>
    `<div class="fr-row"><span class="fr-dot${f.online ? ' on' : ''}"></span><span class="fr-name">${esc(f.name)}<small>${extra}</small></span>`;
  const accepted = social.friends.filter((f) => f.status === 'accepted').sort((a, b) => Number(b.online) - Number(a.online));
  const incoming = social.friends.filter((f) => f.status === 'incoming');
  const outgoing = social.friends.filter((f) => f.status === 'outgoing');
  const inMyParty = (id: string) => !!party?.state.members.some((m) => m.id === id);
  const friendRow = (f: typeof accepted[number]) => {
    const state = !f.online ? 'Offline' : f.inMatch ? 'In a match' : inMyParty(f.id) ? 'In your party' : f.party ? 'In a party' : 'Online';
    let btn = '';
    if (f.online && !inMyParty(f.id)) {
      btn = f.party && f.party !== social.user!.id && !f.inMatch
        ? `<button class="btn fr-act" data-join="${f.party}">Join</button>`
        : `<button class="btn fr-act" data-invite="${f.id}" data-name="${esc(f.name)}">Invite</button>`;
    }
    return `${row(f, state)}${btn}<button class="fr-x" data-remove="${f.id}" aria-label="Remove">✕</button></div>`;
  };
  body.innerHTML = `<div class="fr-me">You are <b>${esc(social.user.name)}</b><button class="fr-out" id="frOut">Log out</button></div>` +
    '<div class="fr-add"><input class="fr-in" id="frAdd" maxlength="14" placeholder="Friend\'s name" spellcheck="false"><button class="btn" id="frAddGo">Add</button></div>' + msg +
    (incoming.length ? `<div class="lbl">Requests</div>${incoming.map((f) => `${row(f, 'wants to be friends')}<button class="btn ok fr-act" data-accept="${f.id}">Accept</button><button class="fr-x" data-remove="${f.id}" aria-label="Decline">✕</button></div>`).join('')}` : '') +
    `<div class="lbl">Friends</div>${accepted.length ? accepted.map(friendRow).join('') : '<p class="fr-note">No friends yet. Add someone by their name.</p>'}` +
    (outgoing.length ? `<div class="lbl">Sent</div>${outgoing.map((f) => `${row(f, 'request sent')}<button class="fr-x" data-remove="${f.id}" aria-label="Cancel">✕</button></div>`).join('')}` : '');
  const add = async () => {
    const v = ($('frAdd') as HTMLInputElement).value;
    if (!v.trim()) return;
    friendsMsg = (await social.addFriend(v)) ?? 'Request sent!';
    renderFriends();
  };
  $('frAddGo').onclick = () => void add();
  $('frAdd').onkeydown = (e) => { if (e.key === 'Enter') void add(); };
  $('frOut').onclick = () => { party?.leave(); void social.signOut(); };
  body.querySelectorAll<HTMLElement>('[data-invite]').forEach((b) => (b.onclick = () => { sfx.ui(); inviteFriend(b.dataset.invite!, b.dataset.name!); }));
  body.querySelectorAll<HTMLElement>('[data-join]').forEach((b) => (b.onclick = () => { sfx.ui(); joinParty(b.dataset.join!); }));
  body.querySelectorAll<HTMLElement>('[data-accept]').forEach((b) => (b.onclick = () => { sfx.ui(); void social.accept(b.dataset.accept!); }));
  body.querySelectorAll<HTMLElement>('[data-remove]').forEach((b) => (b.onclick = () => { sfx.ui(); void social.remove(b.dataset.remove!); }));
}

$('friendsBtn').addEventListener('click', () => {
  sfx.unlock();
  sfx.ui();
  friendsMsg = '';
  $('friends').classList.remove('hidden');
  popIn('friends');
  renderFriends();
  void social.refreshFriends();
});
$('friendsClose').addEventListener('click', () => { sfx.ui(); $('friends').classList.add('hidden'); });

go('home');

// dev: two tabs of the same browser play together without accounts: ?devparty=CODE (&host)
{
  const qs = new URLSearchParams(location.search);
  const code = qs.get('devparty');
  if (code) {
    const host = qs.has('host');
    const id = host ? `host-${code}` : `p-${Math.random().toString(36).slice(2, 8)}`;
    const room = new BroadcastRoom(code, id);
    const me = { ...partyMe(), id };
    attachParty(host ? Party.host(room, me, { mode: save.quick.mode, map: save.quick.map, difficulty: save.quick.difficulty }) : Party.join(room, me, `host-${code}`));
  }
}

// Debug hook for automated testing in the browser console.
(window as unknown as { __shoot: () => Game | null }).__shoot = () => game;
(window as unknown as { __party: () => Party | null }).__party = () => party;
