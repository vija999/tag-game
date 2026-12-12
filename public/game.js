const socket = io({ transports: ['websocket'] });
let pingMs = 0;
setInterval(() => {
  const t = performance.now();
  socket.emit('pingCheck', () => { pingMs = Math.round(performance.now() - t); });
}, 2000);
const others = {};
let me = null;
let cursors;
let jumpKey;
let wasd;
let itId = null;
let immuneEnd = 0;
let gameState = { phase: 'lobby', timeLeft: 0 };
let countEnd = 0;   // when the 3-2-1 countdown ends (browser clock)
let results = null;
let gameScene = null;       // the Phaser scene (exists after the first round starts)
let phaserGame = null;
let pendingRound = null;    // round data waiting for the scene to finish loading
let lobby = null;           // latest lobby info from the server
let currentScreen = 'title';

const FRAMES_PER_SKIN = 6;   // idle, run x4, jump
const CHAR_SCALE = 0.45;     // size of the character on screen
const SLOPE_TILT = 0.85;     // how much the character leans to match a slope (1 = fully)
const GAME_W = GAME_DATA.width;     // 1600
const GAME_H = GAME_DATA.height;    // 900
const SKY_H = GAME_DATA.skyHeight;  // how far the invisible top limit is above the level
const SKY_TOTAL = SKY_H + 1200;     // height of the sky picture (keep under 4096)
const VIEW_TOP = -240;              // when fully zoomed out, we see this much sky above the level
const VIEW_BOTTOM = GAME_H + 20;
const VIEW_H = VIEW_BOTTOM - VIEW_TOP;
const RUN_SPEED = 250;
const INTERP_MS = 100;       // other players are shown this many ms in the past (smoother)
const SEND_MS = 33;          // send my position at most this often (about 30 times a second)
const LEAD_MS = 70;          // how far ahead (in ms of running) other players are drawn
const EMOTE_COUNT = 11;      // emotes 0 to 10 (pictures are drawn in makeEmoteTextures)
const EMOTE_GAP = 800;       // ms between two emotes from me

// Camera: zooms in when players are close, zooms out when they are far apart
const CAM_PAD_X = 300;       // extra space shown around the players (sideways)
const CAM_PAD_Y = 220;       // extra space shown around the players (up/down)
const CAM_MAX_ZOOM = 1.6;    // how far it may zoom in (1 = whole level)
const WALL_SHOW = 70;        // how much of the side walls the camera shows past the level edge
const FEET_OFFSET = 23;      // distance from the sprite centre down to the feet
const PUFF_POOL = 30;        // max dust puffs on screen at once
const BODY_H = 34;           // height of the player's body
// Eye spots for each picture of the character: [forward, down] for eye 1, then eye 2.
// Order of pictures: idle, run 1, run 2, run 3, run 4, jump
const EYE_SPOTS = [
  [[5, 13], [29, 13]],
  [[5, 14], [30, 14]],
  [[5, 12], [30, 12]],
  [[5, 13], [29, 12]],
  [[6, 12], [30, 12]],
  [[4, 8], [29, 8]],
];
const PAD_VY = -860;         // how hard a jump pad throws you up
const PORTAL_COLORS = [0xff8a3c, 0x3fd8f0, 0xff5ac8, 0x7dff7a];   // one color per portal pair

// ----- Decoration lists. k = picture, wt = how common, min = smallest platform width -----
const MEADOW_DECO = [
  { k: 'flower0', wt: 11, min: 0 }, { k: 'flower1', wt: 11, min: 0 }, { k: 'flower2', wt: 11, min: 0 },
  { k: 'bush', wt: 20, min: 0 }, { k: 'tuft', wt: 12, min: 0 }, { k: 'rock', wt: 8, min: 0 },
  { k: 'mushroom', wt: 7, min: 0 }, { k: 'tree', wt: 12, min: 220 }, { k: 'pine', wt: 8, min: 220 },
];
const SNOW_DECO = [
  { k: 'sPile', wt: 30, min: 0 }, { k: 'sman', wt: 14, min: 0 }, { k: 'cane', wt: 14, min: 0 },
  { k: 'sTree', wt: 16, min: 220 }, { k: 'sFir', wt: 16, min: 220 },
];
const DESERT_DECO = [
  { k: 'cactus', wt: 28, min: 0 }, { k: 'sandRock', wt: 16, min: 0 }, { k: 'dTuft', wt: 18, min: 0 },
  { k: 'column', wt: 10, min: 0 }, { k: 'palm', wt: 18, min: 220 }, { k: 'pyramid', wt: 8, min: 300 },
];
const SPACE_DECO = [
  { k: 'crystal', wt: 34, min: 0 }, { k: 'aRock', wt: 24, min: 0 }, { k: 'dish', wt: 14, min: 0 },
  { k: 'flag', wt: 12, min: 0 }, { k: 'dome', wt: 10, min: 260 },
];

// ----- Themes: every color of a world lives here -----
// layers = [picture, tint, see-through, bottom y] for far, middle and near backgrounds
const THEMES = {
  afternoon: {
    top: '#2e7fe8', bot: '#bde8ff', overlay: 0xffffff, overlayAlpha: 0, stars: 0, cloud: 0.95,
    sun: { x: 1250, y: 190, tint: 0xffffff }, moon: null,
    layers: [['hillsFar', 0x86c6f5, 0.9, 860], ['ruins', 0x6aa8ea, 0.75, 860], ['hillsNear', 0x56a0e6, 1, 880]],
    wall: 0x6a45d0, fg: 0x58e08a,
    plat: { grass: 0x6be06a, grassDark: 0x3fae4d, body: 0x8662e8, bodyDark: 0x5e3fc0, dot: 0xa688f5 },
    deco: MEADOW_DECO,
  },
  sunset: {
    top: '#40307f', bot: '#ff9560', overlay: 0xff7a3c, overlayAlpha: 0.12, stars: 0.12, cloud: 0.6,
    sun: { x: 1180, y: 640, tint: 0xff8a3c }, moon: null,
    layers: [['hillsFar', 0xd0698a, 0.9, 860], ['ruins', 0xa84e80, 0.75, 860], ['hillsNear', 0x853c78, 1, 880]],
    wall: 0x4d2a6e, fg: 0x58e08a,
    plat: { grass: 0xd6e24f, grassDark: 0x93ac36, body: 0xc2527a, bodyDark: 0x8c3560, dot: 0xe27a9a },
    deco: MEADOW_DECO,
  },
  night: {
    top: '#060b24', bot: '#1f2f78', overlay: 0x0a1850, overlayAlpha: 0.28, stars: 1, cloud: 0.15,
    sun: null, moon: { x: 1250, y: 170 },
    layers: [['hillsFar', 0x27388a, 0.9, 860], ['ruins', 0x1f2e78, 0.75, 860], ['hillsNear', 0x182663, 1, 880]],
    wall: 0x121a48, fg: 0x58e08a,
    plat: { grass: 0x45d9b0, grassDark: 0x249c80, body: 0x3f4fa8, bodyDark: 0x27327a, dot: 0x5f70cc },
    deco: MEADOW_DECO,
  },
  snow: {
    top: '#b3b8ff', bot: '#8e9cf2', overlay: 0xffffff, overlayAlpha: 0, stars: 0, cloud: 0.9,
    sun: null, moon: null,
    layers: [['peaks', 0x9aa3f0, 0.85, 860], ['hillsFar', 0x8e97e6, 0.9, 860], ['hillsNear', 0x7f89dd, 1, 880]],
    wall: 0x8791ea, fg: 0xffffff,
    plat: { grass: 0xffffff, grassDark: 0xcfd8ff, body: 0x9aa6f5, bodyDark: 0x7480e0, dot: 0xb9c3fb, kind: 'snow' },
    deco: SNOW_DECO,
  },
  desert: {
    top: '#2ee6a8', bot: '#ffa88a', overlay: 0xffffff, overlayAlpha: 0, stars: 0, cloud: 0.55,
    sun: { x: 1200, y: 300, tint: 0xfff2a8 }, moon: null,
    layers: [['hillsFar', 0x7fd08f, 0.9, 860], ['dunes', 0xf0b36e, 0.85, 880], ['hillsNear', 0xf59a78, 1, 890]],
    wall: 0xffd36e, fg: 0xffc060,
    plat: { grass: 0xffe08f, grassDark: 0xf0b560, body: 0xf2a65a, bodyDark: 0xd9803a, dot: 0xf9c27f, kind: 'sand' },
    deco: DESERT_DECO,
  },
  space: {
    top: '#05061a', bot: '#2b2f78', overlay: 0x000000, overlayAlpha: 0, stars: 1, cloud: 0,
    sun: null, moon: { x: 1280, y: 140 },
    layers: [['orbs', 0x5b45c4, 0.6, 700], ['hillsFar', 0x1c2260, 0.8, 860], ['hillsNear', 0x141a4c, 1, 880]],
    wall: 0x14173f, fg: 0x6df0ff,
    plat: { grass: 0x6df0ff, grassDark: 0x2fb5d6, body: 0x3b4468, bodyDark: 0x232a4a, dot: 0x5a6591, kind: 'metal' },
    deco: SPACE_DECO,
  },
};

// =====================================================================
//  Settings (saved in the browser)
// =====================================================================
const $ = (id) => document.getElementById(id);
function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function load(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }

const settings = {
  music: load('tagMusic', 'on'),
  sfx: load('tagSfx', 'on'),
  scene: load('tagScene2', 'afternoon'),
  keys: load('tagKeys', 'both'),
};
// The Scene setting only changes the green (meadow) maps
if (!['afternoon', 'sunset', 'night'].includes(settings.scene)) settings.scene = 'afternoon';
if (!['arrows', 'wasd', 'both'].includes(settings.keys)) settings.keys = 'both';
const touch = { left: false, right: false, jump: false };
function keyLeft() { return touch.left || (settings.keys !== 'wasd' && cursors.left.isDown) || (settings.keys !== 'arrows' && wasd.left.isDown); }
function keyRight() { return touch.right || (settings.keys !== 'wasd' && cursors.right.isDown) || (settings.keys !== 'arrows' && wasd.right.isDown); }
function keyJump() { return touch.jump || jumpKey.isDown || (settings.keys !== 'wasd' && cursors.up.isDown) || (settings.keys !== 'arrows' && wasd.up.isDown); }

// On-screen buttons: each finger works on its own, so you can run and jump together
const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
[['tLeft', 'left'], ['tRight', 'right'], ['tJump', 'jump']].forEach(([id, name]) => {
  const el = document.getElementById(id);
  const set = (v) => { touch[name] = v; el.classList.toggle('down', v); };
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); set(true); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => el.addEventListener(ev, () => set(false)));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
});
// Fullscreen button in Settings (touch devices only, and only if the browser allows it)
if (isTouchDevice && document.documentElement.requestFullscreen) $('fsRow').style.display = 'flex';
$('fsBtn').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
});
Sfx.setMusic(settings.music === 'on');
Sfx.setSfx(settings.sfx === 'on');

// Which theme a map uses
function themeKeyFor(index, custom) {
  if (custom) return custom.world && custom.world !== 'meadow' && THEMES[custom.world] ? custom.world : settings.scene;
  const m = GAME_DATA.maps[index] || GAME_DATA.maps[0];
  return !m.world || m.world === 'meadow' ? settings.scene : m.world;
}

// =====================================================================
//  HUD (timer and messages). Plain HTML on top of the game, so it stays
//  put while the camera zooms and moves.
// =====================================================================
const hud = (() => {
  const css = document.createElement('style');
  css.textContent = '@keyframes tagPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.18)}}' +
    '@keyframes tagPopA{0%{transform:scale(1.8);opacity:0}25%{opacity:1}100%{transform:scale(1);opacity:1}}' +
    '@keyframes tagPopB{0%{transform:scale(1.8);opacity:0}25%{opacity:1}100%{transform:scale(1);opacity:1}}';
  document.head.appendChild(css);

  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:10;pointer-events:none;display:none;' +
    'font-family:"Trebuchet MS","Segoe UI",Arial,sans-serif;color:#fff;';

  const status = document.createElement('div');
  status.style.cssText = 'position:absolute;top:14px;left:14px;display:none;font-size:18px;font-weight:bold;' +
    'padding:8px 18px;border-radius:999px;box-shadow:0 3px 0 rgba(0,0,0,0.3);';

  const timer = document.createElement('div');
  timer.style.cssText = 'position:absolute;top:2px;left:0;right:0;text-align:center;line-height:1;' +
    'font:italic 900 clamp(44px,7vw,80px)/1.1 "Arial Black",Impact,"Trebuchet MS",sans-serif;' +
    'letter-spacing:2px;text-shadow:4px 5px 0 rgba(15,25,90,0.75);';

  const center = document.createElement('div');
  center.style.cssText = 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);display:none;' +
    'font-size:34px;font-weight:bold;text-align:center;white-space:pre-line;background:rgba(10,16,50,0.88);' +
    'padding:20px 34px;border-radius:22px;border:4px solid #fff;box-shadow:0 8px 0 rgba(0,0,0,0.3);';

  wrap.appendChild(status);
  wrap.appendChild(timer);
  wrap.appendChild(center);
  const count = document.createElement('div');
  count.style.cssText = 'position:absolute;top:28%;left:0;right:0;text-align:center;display:none;color:#fff;' +
    'font:italic 900 clamp(110px,22vw,260px)/1 "Arial Black",Impact,"Trebuchet MS",sans-serif;';
  wrap.appendChild(count);
  document.body.appendChild(wrap);

  return { wrap, status, timer, center, count };
})();

// Only touch the page when something actually changed
function setText(el, text) { if (el._t !== text) { el._t = text; el.textContent = text; } }
function setColor(el, c) { if (el._c !== c) { el._c = c; el.style.color = c; } }
function setBg(el, c) { if (el._b !== c) { el._b = c; el.style.background = c; } }
function setAnim(el, a) { if (el._a !== a) { el._a = a; el.style.animation = a; } }
function setShown(el, shown) { if (el._s !== shown) { el._s = shown; el.style.display = shown ? 'block' : 'none'; } }
// Countdown colors: [inner outline, outer outline] for 3, 2, 1 and GO
const COUNT_COLORS = { 3: ['#ff3d6e', '#ffd23f'], 2: ['#19b3a6', '#7b5cff'], 1: ['#7dff7a', '#3fd8f0'], 0: ['#ff7a3c', '#ffd23f'] };
function ringShadow(color, r) {
  const out = [];
  for (let a = 0; a < 16; a++) out.push((Math.cos(a * Math.PI / 8) * r).toFixed(1) + 'px ' + (Math.sin(a * Math.PI / 8) * r).toFixed(1) + 'px 0 ' + color);
  return out.join(',');
}
function countShadow(n) {
  const c = COUNT_COLORS[n];
  return ringShadow(c[0], 6) + ',' + ringShadow(c[1], 13) + ',10px 16px 0 rgba(15,25,90,0.55)';
}

// Buttons that stay focused would react to the Space bar, so let go of them
document.addEventListener('click', (e) => { if (e.target && e.target.blur) e.target.blur(); });

// "Play again" button on the results screen (host only)
const restartBtn = document.createElement('button');
restartBtn.textContent = 'PLAY AGAIN';
restartBtn.style.cssText = 'position:absolute;left:50%;top:calc(50% + 120px);transform:translateX(-50%);display:none;' +
  'pointer-events:auto;cursor:pointer;font:bold 26px "Trebuchet MS","Segoe UI",Arial,sans-serif;color:#fff;' +
  'background:#ff7a3c;border:none;border-radius:40px;padding:12px 44px;box-shadow:0 6px 0 rgba(0,0,0,0.4);';
restartBtn.addEventListener('click', () => socket.emit('restartGame'));
hud.wrap.appendChild(restartBtn);

function bindSeg(id, current, onPick) {
  const btns = $(id).querySelectorAll('button');
  const mark = (v) => btns.forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  btns.forEach((b) => b.addEventListener('click', () => { mark(b.dataset.v); onPick(b.dataset.v); }));
  mark(current);
}

bindSeg('segMusic', settings.music, (v) => {
  settings.music = v; store('tagMusic', v); Sfx.setMusic(v === 'on');
});
bindSeg('segSfx', settings.sfx, (v) => {
  settings.sfx = v; store('tagSfx', v); Sfx.setSfx(v === 'on');
});
bindSeg('segScene', settings.scene, (v) => {
  settings.scene = v; store('tagScene2', v);
  if (gameScene) gameScene.refreshTheme();
});
bindSeg('segKeys', settings.keys, (v) => { settings.keys = v; store('tagKeys', v); });

function openSettings() {
  $('leaveBtn').style.display = lobby ? 'inline-block' : 'none';
  $('settingsModal').classList.add('show');
}
function closeSettings() { $('settingsModal').classList.remove('show'); }

// =====================================================================
//  Menu screens
// =====================================================================
function showScreen(name) {
  currentScreen = name;
  $('menu').classList.toggle('hidden', name === 'game');
  $('gearBtn').style.display = name === 'game' ? 'block' : 'none';
  hud.wrap.style.display = name === 'game' ? 'block' : 'none';
  $('touchUI').classList.toggle('show', name === 'game' && isTouchDevice);
  if (name !== 'game') { touch.left = touch.right = touch.jump = false; }
  $('emoteBtn').style.display = name === 'game' && isTouchDevice ? 'block' : 'none';
  if (name !== 'game') closeEmoteWheel();
  ['title', 'join', 'lobby'].forEach((s) => {
    $('screen-' + s).classList.toggle('show', s === name);
  });
  if (gameScene) {
    gameScene.input.keyboard.enabled = name === 'game';
    gameScene.cameras.main.setVisible(name === 'game');   // no drawing while a menu is up
  }
}

function leaveLobby() {
  socket.emit('leaveLobby');
  lobby = null;
  Sfx.stopMusic();
  closeSettings();
  showScreen('title');
}

// Build the map and time buttons once (the map buttons wrap onto more lines if needed)
$('mapBtns').style.flexWrap = 'wrap';
$('mapBtns').style.justifyContent = 'center';
$('mapBtns').style.maxWidth = '640px';
GAME_DATA.maps.forEach((m, i) => {
  const b = document.createElement('button');
  b.textContent = m.name;
  b.dataset.v = String(i);
  b.addEventListener('click', () => {
    if (lobby && lobby.hostId === socket.id) socket.emit('setOptions', { map: i });
  });
  $('mapBtns').appendChild(b);
});
GAME_DATA.times.forEach((t) => {
  const b = document.createElement('button');
  b.textContent = t + 's';
  b.dataset.v = String(t);
  b.addEventListener('click', () => {
    if (lobby && lobby.hostId === socket.id) socket.emit('setOptions', { time: t });
  });
  $('timeBtns').appendChild(b);
});

function renderLobby() {
  if (!lobby) return;
  const isHost = lobby.hostId === socket.id;
  const ids = Object.keys(lobby.players);

  $('lobbyCode').textContent = lobby.code;
  $('lobbyPlayers').innerHTML = ids.map((id) =>
    '<div class="pl' + (id === socket.id ? ' me' : '') + '">' +
    '<div class="cat small" style="background-position: 0 -' + (lobby.players[id].skin * 64) + 'px"></div>' +
    (id === lobby.hostId ? '<span class="crown">HOST</span>' : '') +
    '</div>'
  ).join('');

  // Colour picker: your colour is outlined, colours other players use are greyed out
  const taken = {};
  ids.forEach((id) => { taken[lobby.players[id].skin] = id; });
  let skinHtml = '';
  for (let i = 0; i < 8; i++) {
    const mine = taken[i] === socket.id;
    const used = taken[i] && !mine;
    skinHtml += '<button class="skin' + (mine ? ' on' : '') + (used ? ' taken' : '') + '" data-skin="' + i + '">' +
      '<div class="cat small" style="background-position: 0 -' + (i * 64) + 'px"></div></button>';
  }
  $('skinBtns').innerHTML = skinHtml;

  // A custom map (from the editor) replaces the highlighted map button
  $('mapBtns').querySelectorAll('button').forEach((b) =>
    b.classList.toggle('on', !lobby.custom && Number(b.dataset.v) === lobby.map));
  $('timeBtns').querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === lobby.time));
  $('mapBtns').classList.toggle('locked', !isHost);
  $('timeBtns').classList.toggle('locked', !isHost);

  let hint = isHost ? '' : 'Only the host can change these.';
  if (lobby.custom) {
    hint = 'Custom map: ' + lobby.custom + (isHost ? ' (pick a map button to go back)' : '');
  }
  $('hostHint').textContent = hint;

  const start = $('startBtn');
  if (isHost) {
    start.disabled = ids.length < 2;
    start.textContent = ids.length < 2 ? 'NEED 2+ PLAYERS' : 'START';
  } else {
    start.disabled = true;
    start.textContent = 'WAITING FOR HOST...';
  }
}

$('skinBtns').addEventListener('click', (e) => {
  const b = e.target.closest('.skin');
  if (b && !b.classList.contains('taken')) socket.emit('setSkin', Number(b.dataset.skin));
});

$('createBtn').addEventListener('click', () => { $('titleMsg').textContent = ''; socket.emit('createLobby'); });
$('joinOpenBtn').addEventListener('click', () => {
  $('joinError').textContent = '';
  $('codeInput').value = '';
  showScreen('join');
  $('codeInput').focus();
});
$('joinBackBtn').addEventListener('click', () => showScreen('title'));
$('settingsBtn1').addEventListener('click', openSettings);
$('settingsBtn2').addEventListener('click', openSettings);
$('gearBtn').addEventListener('click', openSettings);
$('closeSettingsBtn').addEventListener('click', closeSettings);
$('leaveBtn').addEventListener('click', leaveLobby);
$('leaveBtn2').addEventListener('click', leaveLobby);
$('startBtn').addEventListener('click', () => socket.emit('startGame'));

function tryJoin() {
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length !== 4) { $('joinError').textContent = 'Type the 4-letter code.'; return; }
  $('joinError').textContent = '';
  socket.emit('joinLobby', code);
}
$('joinBtn').addEventListener('click', tryJoin);
$('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryJoin(); });
$('codeInput').addEventListener('input', () => {
  $('codeInput').value = $('codeInput').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

$('lobbyCode').addEventListener('click', () => {
  if (!lobby) return;
  try {
    navigator.clipboard.writeText(lobby.code);
    $('copyMsg').textContent = 'Copied!';
    setTimeout(() => { $('copyMsg').textContent = ''; }, 1500);
  } catch (e) {}
});

// =====================================================================
//  Art (all drawn with code, no image files)
// =====================================================================

// Small seeded random generator: the same map always gets the same decorations,
// so every player sees the same flowers and trees.
function makeRng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function newG(scene) { return scene.make.graphics({ x: 0, y: 0, add: false }); }

// Make one picture: fn draws it, then it is stored under "key"
function mk(scene, key, w, h, fn) {
  const g = newG(scene);
  fn(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

// One repeating tile: colored top edge with a wavy underside, colored body below
function drawTile(g, pal, h) {
  g.fillStyle(pal.body, 1); g.fillRect(0, 0, 32, h);
  g.fillStyle(pal.bodyDark, 1); g.fillRect(0, h - 3, 32, 3);
  g.fillStyle(pal.dot, 1);
  if (h <= 20) {
    g.fillRect(7, 10, 3, 2); g.fillRect(22, 9, 3, 2);
  } else {
    g.fillRect(6, 14, 4, 4); g.fillRect(21, 20, 4, 4); g.fillRect(13, 31, 3, 3); g.fillRect(27, 12, 3, 3);
  }
  g.fillStyle(pal.grassDark, 1); g.fillRect(0, 0, 32, 6);
  for (let k = 0; k < 4; k++) g.fillTriangle(k * 8, 5, k * 8 + 8, 5, k * 8 + 4, 10);
  g.fillStyle(pal.grass, 1); g.fillRect(0, 0, 32, 3);
}

// Block pictures. Body colors are used when a platform is thicker than a normal tile (free mode).
const BLOCK_BODY = { grass: 0x8662e8, snow: 0x9aa6f5, sand: 0xf2a65a, metal: 0x3b4468, stone: 0x7a8091, wood: 0x9a6236, ice: 0x8fd8f8, candy: 0xff7fb0, crystal: 0x6a3fd0 };

// One repeating 32-wide block picture of a given kind (h is 16 for platforms, 40 for the ground).
function drawBlock(g, kind, pal, h) {
  const big = h > 20;
  if (kind === 'snow') {
    g.fillStyle(0x9aa6f5, 1); g.fillRect(0, 0, 32, h);
    g.fillStyle(0x7480e0, 1); g.fillRect(0, h - 3, 32, 3);
    g.fillStyle(0xb2bcff, 1);
    for (let y = 12; y < h - 3; y += 12) g.fillRect(0, y, 32, 1);
    g.fillRect(big ? 10 : 16, big ? 12 : 9, 1, big ? 12 : 4);
    if (big) g.fillRect(26, 24, 1, 12);
    g.fillStyle(0xdbe3ff, 1);
    g.fillTriangle(2, 8, 9, 8, 5, big ? 22 : 15);
    g.fillTriangle(19, 8, 24, 8, 21, big ? 17 : 13);
    g.fillStyle(0xcfd8ff, 1); g.fillRect(0, 4, 32, 4);
    g.fillStyle(0xffffff, 1); g.fillRect(0, 0, 32, 5);
    g.fillCircle(7, 5, 4); g.fillCircle(17, 6, 4); g.fillCircle(27, 5, 4);
  } else if (kind === 'sand') {
    g.fillStyle(0xf2a65a, 1); g.fillRect(0, 0, 32, h);
    g.fillStyle(0xf7bd7e, 1);
    for (let y = 9; y < h - 3; y += 10) g.fillRect(0, y, 32, 3);
    g.fillStyle(0xd9803a, 1); g.fillRect(0, h - 3, 32, 3);
    for (let y = 14; y < h - 3; y += 10) g.fillRect(0, y, 32, 1);
    g.fillStyle(0xc96f2c, 1); g.fillRect(6, big ? 20 : 10, 3, 2); g.fillRect(22, big ? 31 : 11, 4, 2);
    g.fillStyle(0xf0b560, 1); g.fillRect(0, 0, 32, 6);
    g.fillStyle(0xffe08f, 1); g.fillRect(0, 0, 32, 5);
    g.fillStyle(0xfff0c0, 1); g.fillRect(0, 0, 32, 2); g.fillEllipse(8, 5, 14, 5); g.fillEllipse(24, 5, 14, 5);
  } else if (kind === 'metal') {
    g.fillStyle(0x3b4468, 1); g.fillRect(0, 0, 32, h);
    g.fillStyle(0x232a4a, 1); g.fillRect(0, h - 3, 32, 3); g.fillRect(0, 0, 1, h);
    g.fillStyle(0x5a6591, 1); g.fillRect(6, big ? 14 : 7, 20, 3);
    if (big) g.fillRect(6, 28, 20, 3);
    g.fillStyle(0x9aa6d8, 1);
    g.fillRect(3, big ? 12 : 6, 2, 2); g.fillRect(28, big ? 12 : 6, 2, 2);
    if (big) { g.fillRect(3, 30, 2, 2); g.fillRect(28, 30, 2, 2); }
    g.fillStyle(0x2fb5d6, 1); g.fillRect(0, 0, 32, 4);
    g.fillStyle(0x6df0ff, 1); g.fillRect(0, 0, 32, 2);
    g.fillStyle(0xffffff, 0.9); g.fillRect(4, 0, 7, 1); g.fillRect(20, 0, 7, 1);
  } else if (kind === 'stone') {
    g.fillStyle(0x7a8091, 1); g.fillRect(0, 0, 32, h);
    const rows = big ? 4 : 2, rh = h / rows;
    g.fillStyle(0x5e6475, 1);
    for (let r = 0; r < rows; r++) {
      g.fillRect(0, r * rh, 32, 1);
      const j = r % 2 ? [8, 24] : [0, 16];
      g.fillRect(j[0], r * rh, 1, rh); g.fillRect(j[1], r * rh, 1, rh);
    }
    g.fillStyle(0x4b5062, 1); g.fillRect(0, h - 3, 32, 3);
    g.fillStyle(0x9aa0b0, 1); g.fillRect(0, 0, 32, 4);
    g.fillStyle(0xc4c9d6, 1); g.fillRect(0, 0, 32, 2);
    g.fillStyle(0x5aa15a, 1); g.fillRect(4, 3, 7, 3); g.fillRect(21, 3, 5, 2);
  } else if (kind === 'wood') {
    g.fillStyle(0x9a6236, 1); g.fillRect(0, 0, 32, h);
    for (let y = 8; y < h; y += 8) {
      g.fillStyle(0x6c4128, 1); g.fillRect(0, y, 32, 1);
      g.fillStyle(0x7f4d2a, 1); g.fillRect(5, y - 5, 10, 1); g.fillRect(18, y - 3, 9, 1);
      g.fillStyle(0x3a2a14, 1); g.fillRect(2, y - 4, 2, 2); g.fillRect(28, y - 4, 2, 2);
    }
    g.fillStyle(0x6c4128, 1); g.fillRect(0, h - 3, 32, 3);
    g.fillStyle(0xc98d52, 1); g.fillRect(0, 0, 32, 3);
  } else if (kind === 'ice') {
    g.fillStyle(0x8fd8f8, 1); g.fillRect(0, 0, 32, h);
    g.fillStyle(0xb9ecff, 1); g.fillRect(0, 0, 32, Math.floor(h * 0.55));
    g.fillStyle(0xffffff, 0.55);
    g.fillTriangle(10, 3, 16, 3, 6, h - 3); g.fillTriangle(24, 3, 28, 3, 21, h - 3);
    g.fillRect(14, big ? 20 : 8, 6, 1);
    g.fillStyle(0x5fb4e8, 1); g.fillRect(0, h - 3, 32, 3);
    g.fillStyle(0xf2fdff, 1); g.fillRect(0, 0, 32, 3);
  } else if (kind === 'candy') {
    g.fillStyle(0xff7fb0, 1); g.fillRect(0, 0, 32, h);
    g.fillStyle(0xffd3e6, 1);
    for (let x0 = -16; x0 <= 48; x0 += 16) {
      g.fillTriangle(x0, 0, x0 + 6, 0, x0 + 6 - h * 0.6, h);
      g.fillTriangle(x0, 0, x0 + 6 - h * 0.6, h, x0 - h * 0.6, h);
    }
    g.fillStyle(0xd9548a, 1); g.fillRect(0, h - 3, 32, 3);
    g.fillStyle(0xffffff, 1); g.fillRect(0, 0, 32, 5);
    g.fillCircle(7, 5, 4); g.fillCircle(19, 6, 4); g.fillCircle(29, 5, 3);
    g.fillStyle(0x3fd8f0, 1); g.fillRect(4, 2, 3, 1);
    g.fillStyle(0xffd23f, 1); g.fillRect(14, 2, 3, 1);
    g.fillStyle(0xff5252, 1); g.fillRect(24, 2, 3, 1);
  } else if (kind === 'crystal') {
    g.fillStyle(0x6a3fd0, 1); g.fillRect(0, 0, 32, h);
    g.fillStyle(0x8d63f0, 1); g.fillTriangle(0, h, 10, 3, 20, h);
    g.fillStyle(0x4a2a9a, 1); g.fillTriangle(14, h, 24, 3, 32, h);
    g.fillStyle(0x3a1f7a, 1); g.fillRect(0, h - 3, 32, 3);
    g.fillStyle(0xa56bff, 1); g.fillRect(0, 0, 32, 4);
    g.fillStyle(0xd9a8ff, 1); g.fillRect(0, 0, 32, 2);
    g.fillStyle(0xffffff, 1); g.fillRect(8, 7, 2, 2); g.fillRect(24, 9, 2, 2);
    if (big) g.fillRect(14, 24, 2, 2);
  } else {
    drawTile(g, pal, h);
  }
}

// Smooth rolling hills (white, so they can be tinted any color). The wave repeats
// cleanly, so copies placed side by side join without a seam.
function hillTexture(scene, key, w, h, base, a1, p1, a2, p2) {
  mk(scene, key, w, h, (g) => {
    g.fillStyle(0xffffff, 1);
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 16) {
      const t = (x / w) * Math.PI * 2;
      g.lineTo(x, base + Math.sin(t * p1) * a1 + Math.sin(t * p2 + 1) * a2);
    }
    g.lineTo(w, h);
    g.closePath();
    g.fillPath();
  });
}

function makeBackgroundTextures(scene) {
  hillTexture(scene, 'hillsFar', 1600, 260, 130, 50, 2, 18, 5);
  hillTexture(scene, 'hillsNear', 1600, 200, 100, 30, 3, 12, 7);
  hillTexture(scene, 'dunes', 1600, 300, 150, 60, 2, 20, 3);

  // Far-away towers and colonnades
  mk(scene, 'ruins', 1600, 420, (g) => {
    const H = 420;
    g.fillStyle(0xffffff, 1);
    [[60, 150, 300], [420, 120, 220], [820, 170, 340], [1220, 130, 250], [1470, 100, 200]].forEach(([x, w, h]) => {
      g.fillRect(x, H - h, w, h);
      g.fillRect(x - 10, H - h - 14, w + 20, 14);
    });
    [[215, 415], [545, 815], [995, 1215], [1355, 1465]].forEach(([a, b]) => {
      for (let x = a; x < b - 12; x += 26) g.fillRect(x, H - 120, 12, 120);
      g.fillRect(a, H - 134, b - a, 14);
    });
  });

  // Far-away mountains
  mk(scene, 'peaks', 1600, 420, (g) => {
    const H = 420;
    [[240, 440, 300], [600, 520, 390], [980, 560, 330], [1320, 480, 400], [1450, 280, 250]].forEach(([x, w, h]) => {
      g.fillStyle(0xffffff, 1);
      g.fillTriangle(x - w / 2, H, x, H - h, x + w / 2, H);
      g.fillStyle(0x000000, 0.10);
      g.fillTriangle(x, H - h, x + w / 2, H, x + w * 0.08, H);
    });
  });

  // Far-away planets
  mk(scene, 'orbs', 1600, 420, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(330, 230, 110); g.fillCircle(1000, 130, 58); g.fillCircle(1380, 300, 82);
    g.fillStyle(0x000000, 0.14);
    g.fillCircle(362, 252, 80);
    g.lineStyle(9, 0xffffff, 0.8);
    g.strokeEllipse(330, 230, 340, 64);
  });

  // Wall pattern (soft diamonds)
  mk(scene, 'wallpat', 160, 160, (g) => {
    g.fillStyle(0xffffff, 0.10);
    g.fillTriangle(80, 10, 150, 80, 10, 80);
    g.fillTriangle(10, 80, 150, 80, 80, 150);
  });

  // Stars (shown only at night and in space)
  mk(scene, 'stars', 1024, 512, (g) => {
    for (let i = 0; i < 160; i++) {
      g.fillStyle(0xffffff, 0.35 + Math.random() * 0.65);
      const s = Math.random() < 0.15 ? 2 : 1;
      g.fillRect(Math.random() * 1024, Math.random() * 512, s, s);
    }
  });

  mk(scene, 'sun', 140, 140, (g) => {
    g.fillStyle(0xffe27a, 0.10); g.fillCircle(70, 70, 70);
    g.fillStyle(0xffe27a, 0.14); g.fillCircle(70, 70, 52);
    g.fillStyle(0xffe27a, 0.22); g.fillCircle(70, 70, 38);
    g.fillStyle(0xfff0a0, 1);    g.fillCircle(70, 70, 26);
    g.fillStyle(0xffffff, 0.8);  g.fillCircle(70, 70, 16);
  });

  mk(scene, 'moon', 80, 80, (g) => {
    g.fillStyle(0xfff3c4, 0.12); g.fillCircle(40, 40, 40);
    g.fillStyle(0xfff3c4, 1);    g.fillCircle(40, 40, 28);
    g.fillStyle(0xc9bf94, 0.5);
    g.fillCircle(32, 32, 6); g.fillCircle(50, 46, 5); g.fillCircle(36, 50, 3);
  });

  mk(scene, 'cloud', 125, 50, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(35, 32, 18); g.fillCircle(62, 24, 22); g.fillCircle(90, 32, 17);
    g.fillRoundedRect(20, 30, 85, 20, 10);
  });
}

function makeGameTextures(scene) {
  // Sword (hilt at the top, blade pointing down). 24 x 64.
  mk(scene, 'sword', 24, 64, (g) => {
    g.fillStyle(0x3a2a14, 1); g.fillCircle(12, 3, 3.5);
    g.fillStyle(0xd9a93a, 1); g.fillCircle(12, 3, 2.2);
    g.fillStyle(0x2a1a2e, 1); g.fillRect(9, 5, 6, 11);
    g.fillStyle(0x7a2c3c, 1); g.fillRect(10, 6, 4, 2); g.fillRect(10, 10, 4, 2); g.fillRect(10, 14, 4, 1);
    g.fillStyle(0x3a2a14, 1); g.fillRoundedRect(1, 15, 22, 6, 3);
    g.fillStyle(0xe8bb48, 1); g.fillRoundedRect(2, 16, 20, 4, 2);
    g.fillStyle(0x4a5368, 1); g.fillTriangle(7, 21, 17, 21, 12, 64); g.fillRect(7, 21, 10, 30);
    g.fillStyle(0xdfe6f5, 1); g.fillTriangle(8, 21, 16, 21, 12, 62); g.fillRect(8, 21, 8, 29);
    g.fillStyle(0xffffff, 1); g.fillRect(9, 22, 2, 28);
    g.fillStyle(0xaab4cc, 1); g.fillRect(13, 22, 3, 28); g.fillTriangle(13, 50, 16, 50, 12, 61);
  });

    // Red glowing eye (for whoever is IT)
  mk(scene, 'redEye', 10, 10, (g) => {
    g.fillStyle(0xff0000, 0.3); g.fillCircle(5, 5, 5);
    g.fillStyle(0xff2a2a, 1); g.fillCircle(5, 5, 3);
    g.fillStyle(0xffb0b0, 1); g.fillCircle(4, 4, 1);
  });

  // Arrow that floats above your own character
  mk(scene, 'arrow', 20, 16, (g) => {
    g.fillStyle(0x000000, 0.35); g.fillTriangle(1, 1, 19, 1, 10, 15);
    g.fillStyle(0xffffff, 1);    g.fillTriangle(2, 0, 18, 0, 10, 13);
  });

  // Jump pad (60 x 32): metal base, coil spring, glossy pink plate with an arrow
  mk(scene, 'padB', 60, 32, (g) => {
    g.fillStyle(0x1d2340, 1); g.fillRoundedRect(4, 23, 52, 9, 3);
    g.fillStyle(0x4a557f, 1); g.fillRect(8, 24, 44, 2);
    g.fillStyle(0x9aa6d8, 1); g.fillCircle(10, 28, 2); g.fillCircle(50, 28, 2);
    g.lineStyle(5, 0x7d89b8, 1);
    g.lineBetween(14, 22, 46, 17); g.lineBetween(46, 17, 14, 12); g.lineBetween(14, 12, 46, 8);
    g.lineStyle(2, 0xe3e8ff, 1);
    g.lineBetween(14, 21, 46, 16); g.lineBetween(46, 16, 14, 11); g.lineBetween(14, 11, 46, 7);
    g.fillStyle(0xc23a68, 1); g.fillRoundedRect(2, 2, 56, 9, 4);
    g.fillStyle(0xff5a8a, 1); g.fillRoundedRect(2, 0, 56, 8, 4);
    g.fillStyle(0xffa0bc, 1); g.fillRoundedRect(7, 1, 46, 2, 1);
    g.lineStyle(2, 0xffffff, 0.95); g.lineBetween(21, 6, 30, 2); g.lineBetween(30, 2, 39, 6);
  });
  // Chevron that floats up above a pad
  mk(scene, 'chev', 28, 18, (g) => {
    g.lineStyle(4, 0xffffff, 1); g.lineBetween(2, 15, 14, 3); g.lineBetween(14, 3, 26, 15);
  });

  // Portal: 8 frames of a spinning spiral inside an oval (white, tinted per pair; the dark core stays dark)
  for (let f = 0; f < 8; f++) {
    mk(scene, 'portal' + f, 64, 96, (g) => {
      g.fillStyle(0x000000, 0.35); g.fillEllipse(32, 48, 58, 92);
      g.fillStyle(0x000000, 0.4); g.fillEllipse(32, 48, 42, 70);
      g.fillStyle(0x000000, 0.5); g.fillEllipse(32, 48, 24, 42);
      const phase = (f / 8) * (Math.PI * 2 / 3);
      for (let a = 0; a < 3; a++) {
        for (let s = 0; s < 36; s++) {
          const t = s / 36;
          const ang = a * (Math.PI * 2 / 3) + t * 3.4 + phase;
          const r = 0.1 + 0.9 * t;
          g.fillStyle(0xffffff, 0.2 + 0.8 * t);
          g.fillCircle(32 + Math.cos(ang) * 27 * r, 48 + Math.sin(ang) * 44 * r, 1 + 2.8 * t);
        }
      }
      g.lineStyle(2, 0xffffff, 0.4); g.strokeEllipse(32, 48, 46, 78);
      g.lineStyle(4, 0xffffff, 1); g.strokeEllipse(32, 48, 55, 90);
    });
  }
  mk(scene, 'portalGlow', 120, 160, (g) => {
    for (let i = 0; i < 8; i++) { g.fillStyle(0xffffff, 0.07); g.fillEllipse(60, 80, 120 - i * 13, 160 - i * 17); }
  });
  mk(scene, 'spark', 12, 12, (g) => {
    g.fillStyle(0xffffff, 0.3); g.fillCircle(6, 6, 6);
    g.fillStyle(0xffffff, 1); g.fillCircle(6, 6, 3);
  });

  // Soft foreground pillar (drawn see-through in front of the ground)
  mk(scene, 'fgPillar', 60, 200, (g) => {
    g.fillStyle(0xffffff, 1); g.fillRoundedRect(0, 0, 60, 200, 30);
  });

  // Soft dust puff
  mk(scene, 'puff', 20, 20, (g) => {
    g.fillStyle(0xffffff, 0.5); g.fillCircle(10, 10, 10);
    g.fillStyle(0xffffff, 0.9); g.fillCircle(10, 10, 6);
  });
}

// Decorations (no physics: players walk straight through them)
function makeDecoTextures(scene) {
  // ---------- Meadow ----------
  [0xff7aa8, 0xffc24a, 0xb48cff].forEach((color, i) => {
    mk(scene, 'flower' + i, 28, 44, (g) => {
      g.fillStyle(0x2f8a4d, 1); g.fillRect(13, 16, 3, 28); g.fillTriangle(14, 36, 5, 27, 14, 32);
      g.fillStyle(color, 1);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        g.fillCircle(14 + Math.cos(a) * 7.5, 13 + Math.sin(a) * 7.5, 5);
      }
      g.fillStyle(0xfff6c8, 1); g.fillCircle(14, 13, 4.5);
    });
  });

  mk(scene, 'bush', 72, 38, (g) => {
    g.fillStyle(0x2a9d55, 1); g.fillCircle(20, 24, 14); g.fillCircle(38, 18, 18); g.fillCircle(56, 24, 14); g.fillRect(8, 24, 56, 14);
    g.fillStyle(0x238a49, 1); g.fillRect(8, 33, 56, 5);
    g.fillStyle(0x58d681, 1); g.fillCircle(32, 12, 6); g.fillCircle(14, 20, 4);
  });

  mk(scene, 'tuft', 36, 22, (g) => {
    g.fillStyle(0x2f9e55, 1); g.fillTriangle(2, 22, 12, 22, 7, 4); g.fillTriangle(12, 22, 24, 22, 18, 0); g.fillTriangle(24, 22, 34, 22, 30, 6);
    g.fillStyle(0x58d681, 1); g.fillTriangle(12, 22, 18, 22, 18, 0);
  });

  mk(scene, 'tree', 96, 128, (g) => {
    g.fillStyle(0x8a5a3a, 1); g.fillRect(42, 66, 12, 62);
    g.fillStyle(0x6c4128, 1); g.fillRect(49, 66, 5, 62);
    g.fillStyle(0x2a9d55, 1); g.fillCircle(48, 46, 34); g.fillCircle(24, 66, 22); g.fillCircle(72, 66, 22);
    g.fillStyle(0x238a49, 1); g.fillCircle(62, 70, 16); g.fillCircle(78, 70, 12);
    g.fillStyle(0x58d681, 1); g.fillCircle(38, 34, 14); g.fillCircle(20, 60, 6);
  });

  mk(scene, 'pine', 72, 120, (g) => {
    g.fillStyle(0x8a5a3a, 1); g.fillRect(31, 92, 10, 28);
    g.fillStyle(0x2aa36b, 1); g.fillTriangle(36, 6, 12, 46, 60, 46); g.fillTriangle(36, 26, 8, 70, 64, 70); g.fillTriangle(36, 48, 4, 98, 68, 98);
    g.fillStyle(0x4fd08c, 1); g.fillTriangle(36, 6, 12, 46, 36, 46); g.fillTriangle(36, 26, 8, 70, 36, 70); g.fillTriangle(36, 48, 4, 98, 36, 98);
  });

  mk(scene, 'mushroom', 28, 28, (g) => {
    g.fillStyle(0xf4e9d8, 1); g.fillRect(10, 14, 8, 14);
    g.fillStyle(0xe5484d, 1); g.fillEllipse(14, 12, 28, 18);
    g.fillStyle(0xffffff, 1); g.fillCircle(8, 10, 2.5); g.fillCircle(17, 7, 2.5); g.fillCircle(21, 13, 2);
  });

  mk(scene, 'rock', 40, 24, (g) => {
    g.fillStyle(0x7f89ad, 1); g.fillEllipse(20, 16, 38, 22);
    g.fillStyle(0xaab3d6, 1); g.fillEllipse(14, 11, 14, 8);
  });

  // ---------- Snow ----------
  mk(scene, 'sTree', 84, 120, (g) => {
    g.fillStyle(0x7a84d6, 1); g.fillRect(37, 60, 10, 60);
    g.fillStyle(0x626cc0, 1); g.fillRect(43, 60, 4, 60);
    g.fillStyle(0xdfe5ff, 1); g.fillCircle(42, 38, 30); g.fillCircle(20, 58, 18); g.fillCircle(64, 58, 18);
    g.fillStyle(0xc2cbf7, 1); g.fillCircle(56, 62, 14); g.fillCircle(70, 60, 10);
    g.fillStyle(0xffffff, 1); g.fillCircle(34, 28, 13); g.fillCircle(18, 52, 6);
  });

  mk(scene, 'sFir', 64, 112, (g) => {
    g.fillStyle(0x7a84d6, 1); g.fillRect(28, 92, 8, 20);
    g.fillStyle(0xaab4f2, 1); g.fillTriangle(32, 4, 10, 44, 54, 44); g.fillTriangle(32, 24, 6, 66, 58, 66); g.fillTriangle(32, 46, 2, 96, 62, 96);
    g.fillStyle(0xffffff, 1); g.fillTriangle(32, 4, 20, 26, 44, 26); g.fillTriangle(32, 24, 17, 48, 47, 48); g.fillTriangle(32, 46, 12, 76, 52, 76);
  });

  mk(scene, 'sman', 44, 66, (g) => {
    g.fillStyle(0xdbe3ff, 1); g.fillCircle(22, 48, 17); g.fillCircle(22, 26, 13);
    g.fillStyle(0xffffff, 1); g.fillCircle(20, 46, 15); g.fillCircle(20, 24, 11.5);
    g.fillStyle(0x2a2f55, 1); g.fillRect(10, 10, 22, 4); g.fillRect(14, 0, 14, 12);
    g.fillStyle(0x1b1e3a, 1); g.fillCircle(17, 24, 1.6); g.fillCircle(24, 24, 1.6); g.fillCircle(20, 46, 1.6); g.fillCircle(20, 53, 1.6);
    g.fillStyle(0xff8a3c, 1); g.fillTriangle(21, 27, 21, 30, 31, 29);
    g.fillStyle(0xe8404f, 1); g.fillRect(9, 33, 22, 5); g.fillRect(24, 36, 6, 12);
  });

  mk(scene, 'cane', 32, 72, (g) => {
    for (let i = 0; i < 7; i++) { g.fillStyle(i % 2 ? 0xffffff : 0xe8404f, 1); g.fillRect(4, 20 + i * 7, 7, 7); }
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI + (i / 6) * Math.PI;
      g.fillStyle(i % 2 ? 0xffffff : 0xe8404f, 1);
      g.fillCircle(15.5 + Math.cos(a) * 8, 20 + Math.sin(a) * 8, 4);
    }
  });

  mk(scene, 'sPile', 64, 26, (g) => {
    g.fillStyle(0xd3dcff, 1); g.fillEllipse(32, 22, 62, 26);
    g.fillStyle(0xffffff, 1); g.fillEllipse(30, 19, 56, 22);
  });

  // ---------- Desert ----------
  mk(scene, 'palm', 96, 128, (g) => {
    g.fillStyle(0xa8643c, 1);
    for (let i = 0; i < 10; i++) g.fillRect(44 + Math.sin(i * 0.35) * 5 + i * 0.8, 126 - i * 9 - 9, 9 - i * 0.3, 10);
    g.fillStyle(0x2fbf86, 1);
    g.fillTriangle(50, 34, 2, 52, 36, 40); g.fillTriangle(50, 34, 94, 52, 62, 40);
    g.fillTriangle(50, 34, 14, 16, 40, 30); g.fillTriangle(50, 34, 84, 16, 60, 30); g.fillTriangle(50, 34, 40, 6, 58, 28);
    g.fillStyle(0x1f9a6c, 1); g.fillTriangle(50, 34, 2, 52, 40, 46); g.fillTriangle(50, 34, 94, 52, 60, 46);
    g.fillStyle(0x8a4e2e, 1); g.fillCircle(46, 38, 4); g.fillCircle(55, 38, 4);
  });

  mk(scene, 'cactus', 40, 64, (g) => {
    g.fillStyle(0x1f9e6e, 1);
    g.fillRoundedRect(14, 2, 12, 62, 6);
    g.fillRoundedRect(2, 22, 8, 22, 4); g.fillRect(6, 38, 10, 7);
    g.fillRoundedRect(30, 12, 8, 24, 4); g.fillRect(24, 30, 10, 7);
    g.fillStyle(0x3acf95, 1); g.fillRect(18, 8, 3, 50); g.fillRect(4, 26, 2, 14); g.fillRect(33, 16, 2, 16);
  });

  mk(scene, 'pyramid', 120, 80, (g) => {
    g.fillStyle(0xf3c96e, 1); g.fillTriangle(60, 2, 2, 78, 118, 78);
    g.fillStyle(0xd9a64a, 1); g.fillTriangle(60, 2, 60, 78, 118, 78);
    g.fillStyle(0xb98532, 0.5);
    for (let i = 1; i < 5; i++) { const y = 2 + i * 15; const half = ((y - 2) / 76) * 58; g.fillRect(60 - half, y, half * 2, 1.5); }
  });

  mk(scene, 'sandRock', 44, 26, (g) => {
    g.fillStyle(0xd49256, 1); g.fillEllipse(22, 17, 42, 24);
    g.fillStyle(0xe8b077, 1); g.fillEllipse(16, 12, 16, 9);
  });

  mk(scene, 'dTuft', 30, 24, (g) => {
    g.fillStyle(0xc9a04a, 1); g.fillTriangle(2, 24, 10, 24, 5, 6); g.fillTriangle(10, 24, 20, 24, 15, 0); g.fillTriangle(20, 24, 28, 24, 25, 8);
    g.fillStyle(0xe2c273, 1); g.fillTriangle(10, 24, 15, 24, 15, 0);
  });

  mk(scene, 'column', 30, 72, (g) => {
    g.fillStyle(0xf1d9a0, 1); g.fillRect(6, 18, 18, 54); g.fillRect(3, 64, 24, 8);
    g.fillTriangle(6, 18, 15, 6, 24, 18);
    g.fillStyle(0xd9bd7a, 1); g.fillRect(11, 20, 2, 44); g.fillRect(17, 20, 2, 44);
  });

  // ---------- Space ----------
  mk(scene, 'crystal', 44, 56, (g) => {
    g.fillStyle(0x3fd8f0, 1); g.fillTriangle(22, 0, 10, 56, 34, 56);
    g.fillStyle(0xbdf8ff, 1); g.fillTriangle(22, 0, 10, 56, 22, 56);
    g.fillStyle(0xa56bff, 1); g.fillTriangle(8, 22, 0, 56, 16, 56); g.fillTriangle(36, 28, 28, 56, 44, 56);
    g.fillStyle(0xd4b4ff, 1); g.fillTriangle(8, 22, 0, 56, 8, 56);
  });

  mk(scene, 'aRock', 46, 28, (g) => {
    g.fillStyle(0x6d7599, 1); g.fillEllipse(23, 19, 44, 26);
    g.fillStyle(0x9aa3cc, 1); g.fillEllipse(17, 13, 16, 9);
    g.fillStyle(0x4a5173, 1); g.fillCircle(32, 20, 3);
  });

  mk(scene, 'dish', 52, 64, (g) => {
    g.fillStyle(0x8892b8, 1); g.fillRect(24, 26, 4, 38); g.fillRect(16, 60, 20, 4);
    g.fillStyle(0xc9d0ee, 1); g.fillEllipse(26, 22, 44, 16);
    g.fillStyle(0xaab3d6, 1); g.fillEllipse(26, 24, 36, 8);
    g.fillStyle(0xcfd6f2, 1); g.fillRect(25, 6, 2, 16);
    g.fillStyle(0xff5a8a, 1); g.fillCircle(26, 6, 3);
  });

  mk(scene, 'flag', 30, 72, (g) => {
    g.fillStyle(0xcfd6f2, 1); g.fillRect(6, 6, 3, 66); g.fillRect(2, 68, 12, 4);
    g.fillStyle(0xff5a8a, 1); g.fillTriangle(9, 8, 28, 16, 9, 26);
  });

  mk(scene, 'dome', 100, 70, (g) => {
    g.fillStyle(0x4a557f, 1); g.fillRect(2, 60, 96, 10);
    g.fillStyle(0x7de9ff, 0.55);
    g.beginPath(); g.arc(50, 62, 46, Math.PI, 0, false); g.closePath(); g.fillPath();
    g.fillStyle(0xffffff, 0.5); g.fillEllipse(34, 34, 10, 18);
    g.lineStyle(3, 0xbdf8ff, 0.9);
    g.beginPath(); g.arc(50, 62, 46, Math.PI, 0, false); g.strokePath();
  });
}

function makeSceneryTextures(scene) {
  // Platform and ground tiles, one set per theme
  Object.keys(THEMES).forEach((name) => {
    const pal = THEMES[name].plat;
    [['tile_', 16], ['ground_', 40]].forEach(([prefix, h]) => {
      mk(scene, prefix + name, 32, h, (g) => drawBlock(g, pal.kind || 'grass', pal, h));
    });
  });
  // One set of tiles for every block style the editor offers
  GAME_DATA.styles.forEach((kind, i) => {
    if (i === 0) return;
    [['tile_k_', 16], ['ground_k_', 40]].forEach(([prefix, h]) => {
      mk(scene, prefix + kind, 32, h, (g) => drawBlock(g, kind, THEMES.afternoon.plat, h));
    });
  });
  makeBackgroundTextures(scene);
  makeGameTextures(scene);
  makeDecoTextures(scene);
  makeEmoteTextures(scene);
}

// =====================================================================
//  Emote pictures (72 x 78, a round speech bubble with a picture inside)
// =====================================================================
function emoteStar(g, cx, cy, ro, ri, n, rot) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? ri : ro, a = rot + (i * Math.PI) / n;
    const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath(); g.fillPath();
}
function emoteFace(g, fill, edge) {
  g.fillStyle(edge, 1); g.fillCircle(36, 36, 24);
  g.fillStyle(fill, 1); g.fillCircle(36, 36, 22);
}
function makeEmoteTextures(scene) {
  const UP = Math.PI * 1.15, UP2 = Math.PI * 1.85;
  const draws = [
    // 0 Laugh
    (g) => {
      emoteFace(g, 0xffd23f, 0xe0a800);
      g.lineStyle(3, 0x5a3a00, 1);
      g.beginPath(); g.arc(27, 33, 5, Math.PI, 0, false); g.strokePath();
      g.beginPath(); g.arc(45, 33, 5, Math.PI, 0, false); g.strokePath();
      g.fillStyle(0x7a2a1a, 1); g.beginPath(); g.arc(36, 39, 12, 0, Math.PI, false); g.closePath(); g.fillPath();
      g.fillStyle(0xff7a8a, 1); g.fillEllipse(36, 48, 12, 6);
    },
    // 1 Angry
    (g) => {
      emoteFace(g, 0xff5a4a, 0xc22a1f);
      g.lineStyle(4, 0x3a0a0a, 1);
      g.lineBetween(21, 28, 32, 33); g.lineBetween(51, 28, 40, 33);
      g.fillStyle(0x3a0a0a, 1); g.fillCircle(29, 38, 3); g.fillCircle(43, 38, 3);
      g.lineStyle(3, 0x3a0a0a, 1);
      g.beginPath(); g.arc(36, 53, 9, UP, UP2, false); g.strokePath();
      g.fillStyle(0xb8c0d8, 1);
      g.fillCircle(12, 20, 4); g.fillCircle(8, 26, 3); g.fillCircle(60, 20, 4); g.fillCircle(64, 26, 3);
    },
    // 2 Sweat
    (g) => {
      emoteFace(g, 0xffe9c2, 0xe0b878);
      g.fillStyle(0xffffff, 1); g.fillCircle(28, 34, 6); g.fillCircle(44, 34, 6);
      g.lineStyle(2, 0x5a4a30, 1); g.strokeCircle(28, 34, 6); g.strokeCircle(44, 34, 6);
      g.fillStyle(0x2a2f55, 1); g.fillCircle(28, 35, 2.5); g.fillCircle(44, 35, 2.5);
      g.lineStyle(3, 0x5a4a30, 1);
      g.beginPath(); g.moveTo(27, 50); g.lineTo(31, 47); g.lineTo(36, 50); g.lineTo(41, 47); g.lineTo(45, 50); g.strokePath();
      g.fillStyle(0x4fb4ff, 1); g.fillTriangle(56, 12, 51, 23, 61, 23); g.fillCircle(56, 25, 5.5);
      g.fillStyle(0xffffff, 0.8); g.fillCircle(54, 25, 1.6);
    },
    // 3 Thumbs up
    (g) => {
      g.fillStyle(0x3f9bff, 1); g.fillRoundedRect(14, 36, 9, 22, 3);
      g.fillStyle(0xffc83a, 1); g.fillRoundedRect(24, 36, 28, 22, 6); g.fillRoundedRect(27, 17, 10, 24, 5);
      g.fillStyle(0xffe27a, 1); g.fillRect(29, 20, 3, 14);
      g.lineStyle(2, 0xc98a00, 1);
      g.lineBetween(40, 42, 51, 42); g.lineBetween(40, 47, 51, 47); g.lineBetween(40, 52, 51, 52);
    },
    // 4 Star eyes
    (g) => {
      emoteFace(g, 0xffd23f, 0xe0a800);
      g.fillStyle(0xff7a00, 1);
      emoteStar(g, 27, 32, 8, 3.5, 5, -Math.PI / 2); emoteStar(g, 45, 32, 8, 3.5, 5, -Math.PI / 2);
      g.fillStyle(0x7a2a1a, 1); g.beginPath(); g.arc(36, 40, 10, 0, Math.PI, false); g.closePath(); g.fillPath();
      g.fillStyle(0xff7a8a, 1); g.fillEllipse(36, 48, 9, 5);
      g.fillStyle(0xffb300, 1);
      emoteStar(g, 56, 16, 4, 1.5, 4, 0); emoteStar(g, 15, 18, 4, 1.5, 4, 0);
    },
    // 5 Skull
    (g) => {
      g.fillStyle(0x2a2f55, 1); g.fillCircle(36, 36, 25);
      g.fillStyle(0xffffff, 1); g.fillCircle(36, 32, 15); g.fillRoundedRect(27, 38, 18, 14, 3);
      g.fillStyle(0x2a2f55, 1); g.fillCircle(30, 33, 4.5); g.fillCircle(42, 33, 4.5);
      g.fillTriangle(36, 38, 33, 43, 39, 43);
      g.lineStyle(1.5, 0x2a2f55, 1);
      g.lineBetween(31, 47, 31, 52); g.lineBetween(36, 47, 36, 52); g.lineBetween(41, 47, 41, 52);
    },
    // 6 Cool
    (g) => {
      emoteFace(g, 0xffd23f, 0xe0a800);
      g.fillStyle(0x15182e, 1);
      g.fillRoundedRect(14, 28, 20, 12, 4); g.fillRoundedRect(38, 28, 20, 12, 4); g.fillRect(33, 30, 6, 3);
      g.fillStyle(0xffffff, 0.6); g.fillRect(17, 30, 6, 2); g.fillRect(41, 30, 6, 2);
      g.lineStyle(3, 0x5a3a00, 1);
      g.beginPath(); g.moveTo(28, 48); g.lineTo(40, 50); g.lineTo(46, 45); g.strokePath();
    },
    // 7 Fire
    (g) => {
      g.fillStyle(0xff7a1a, 1);
      g.fillCircle(36, 44, 16); g.fillTriangle(22, 40, 36, 6, 50, 40);
      g.fillTriangle(20, 42, 26, 22, 34, 40); g.fillTriangle(38, 40, 48, 20, 52, 42);
      g.fillStyle(0xffc83a, 1); g.fillCircle(36, 47, 10); g.fillTriangle(28, 44, 36, 22, 44, 44);
      g.fillStyle(0xfff3b0, 1); g.fillCircle(36, 50, 5);
    },
    // 8 Cry
    (g) => {
      emoteFace(g, 0x8fc8ff, 0x5fa6e8);
      g.lineStyle(3, 0x1d3a7a, 1);
      g.lineBetween(21, 29, 32, 24); g.lineBetween(51, 29, 40, 24);
      g.fillStyle(0x1d3a7a, 1); g.fillEllipse(28, 35, 6, 8); g.fillEllipse(44, 35, 6, 8);
      g.fillStyle(0xffffff, 1); g.fillCircle(27, 33, 1.5); g.fillCircle(43, 33, 1.5);
      g.fillStyle(0x2f80ff, 1); g.fillRect(26, 40, 4, 12); g.fillCircle(28, 52, 3.5); g.fillRect(42, 40, 4, 12); g.fillCircle(44, 52, 3.5);
      g.lineStyle(3, 0x1d3a7a, 1);
      g.beginPath(); g.arc(36, 56, 8, UP, UP2, false); g.strokePath();
    },
    // 9 Sneaky
    (g) => {
      emoteFace(g, 0xffd23f, 0xe0a800);
      g.fillStyle(0xffffff, 1); g.fillEllipse(27, 35, 13, 9); g.fillEllipse(45, 35, 13, 9);
      g.lineStyle(2, 0x5a3a00, 1); g.strokeEllipse(27, 35, 13, 9); g.strokeEllipse(45, 35, 13, 9);
      g.fillStyle(0x2a2f55, 1); g.fillCircle(23, 36, 3); g.fillCircle(41, 36, 3);
      g.fillStyle(0xe0a800, 1); g.fillRect(20, 29, 14, 5); g.fillRect(38, 29, 14, 5);
      g.lineStyle(3, 0x5a3a00, 1);
      g.lineBetween(19, 26, 34, 28); g.lineBetween(38, 28, 53, 26);
      g.beginPath(); g.moveTo(29, 48); g.lineTo(41, 47); g.lineTo(46, 43); g.strokePath();
    },
    // 10 Ninja star
    (g) => {
      g.fillStyle(0x6f7a99, 1); emoteStar(g, 36, 36, 29, 9, 4, -Math.PI / 2);
      g.fillStyle(0xaab3cf, 1); emoteStar(g, 36, 36, 25, 6, 4, -Math.PI / 2);
      g.fillStyle(0x2a2f55, 1); g.fillCircle(36, 36, 6);
      g.fillStyle(0xffffff, 1); g.fillCircle(36, 36, 3);
    },
  ];
  draws.forEach((fn, i) => mk(scene, 'emote' + i, 72, 78, (g) => {
    g.fillStyle(0x1b2250, 1); g.fillCircle(36, 36, 35); g.fillTriangle(26, 62, 46, 62, 36, 77);
    g.fillStyle(0xffffff, 1); g.fillCircle(36, 36, 32); g.fillTriangle(29, 61, 43, 61, 36, 72);
    fn(g);
  }));

  // Small white pieces the character emotes use (tinted when shown)
  mk(scene, 'emDrop', 10, 14, (g) => {
    g.fillStyle(0xffffff, 1); g.fillTriangle(5, 0, 0, 9, 10, 9); g.fillCircle(5, 9, 5);
  });
  mk(scene, 'emFlame', 18, 26, (g) => {
    g.fillStyle(0xffffff, 1); g.fillTriangle(9, 0, 0, 18, 18, 18); g.fillCircle(9, 18, 9);
  });
  mk(scene, 'emGlove', 30, 34, (g) => {
    g.fillStyle(0x2d3a63, 1); g.fillRoundedRect(4, 14, 22, 18, 5); g.fillRoundedRect(9, 1, 8, 18, 4);
    g.lineStyle(2, 0x8aa0e8, 1); g.strokeRoundedRect(4, 14, 22, 18, 5); g.strokeRoundedRect(9, 1, 8, 18, 4);
    g.fillStyle(0x2d3a63, 1); g.fillRect(10, 15, 6, 6);
    g.fillStyle(0xff5252, 1); g.fillRect(2, 29, 26, 5);
    g.lineStyle(2, 0x6f86d0, 1); g.lineBetween(18, 21, 24, 21); g.lineBetween(18, 25, 24, 25);
  });
  mk(scene, 'emStarEye', 16, 16, (g) => {
    g.fillStyle(0xffb300, 1); emoteStar(g, 8, 8, 8, 3.4, 5, -Math.PI / 2);
    g.fillStyle(0xfff3a0, 1); emoteStar(g, 8, 8, 4, 1.8, 5, -Math.PI / 2);
  });
  mk(scene, 'emX', 14, 14, (g) => {
    g.lineStyle(3, 0x2a1020, 1); g.lineBetween(2, 2, 12, 12); g.lineBetween(12, 2, 2, 12);
  });
  mk(scene, 'emShades', 44, 16, (g) => {
    g.fillStyle(0x0d1020, 1); g.fillRoundedRect(0, 2, 19, 12, 4); g.fillRoundedRect(25, 2, 19, 12, 4); g.fillRect(18, 5, 8, 3);
    g.fillStyle(0xffffff, 0.55); g.fillRect(3, 4, 6, 2); g.fillRect(28, 4, 6, 2);
  });
  mk(scene, 'emShuriken', 30, 30, (g) => {
    g.fillStyle(0x6f7a99, 1); emoteStar(g, 15, 15, 15, 4.5, 4, -Math.PI / 2);
    g.fillStyle(0xaab3cf, 1); emoteStar(g, 15, 15, 12, 3.5, 4, -Math.PI / 2);
    g.fillStyle(0x2a2f55, 1); g.fillCircle(15, 15, 3);
  });
}

// =====================================================================
//  What the CHARACTER does for each emote (same order as the wheel)
//  dur = how long (ms). pose(t, dir) = how the body moves (t in seconds, dir 1 = facing right):
//    x, y = shift, r = turn (radians), sx, sy = stretch, a = see-through. tint = body color.
//  emit(c) = flying bits (called every "gap" ms). place(c) = things stuck to the body.
// =====================================================================
const rnd1 = () => Math.random() - 0.5;
const EMOTE_DEFS = [
  // 0 Laugh: bounces and shakes with laughter
  { dur: 1800, gap: 150,
    pose: (t) => ({ y: -Math.abs(Math.sin(t * 13)) * 8, r: Math.sin(t * 13) * 0.14, sy: 1 + Math.sin(t * 26) * 0.05 }),
    emit: (c) => c.fx('spark', c.cx + rnd1() * 30, c.top, { vx: rnd1() * 160, vy: -90 - Math.random() * 60, g: 200, life: 600, s0: 0.8, s1: 0.2, tint: 0xffe27a, add: true }) },
  // 1 Angry: shakes, turns red, steam from the head
  { dur: 1800, gap: 130, tint: 0xff5a4a,
    pose: (t) => ({ x: Math.sin(t * 55) * 3, r: Math.sin(t * 41) * 0.05, sy: 1 + Math.sin(t * 30) * 0.03 }),
    emit: (c) => { const side = Math.random() < 0.5 ? -1 : 1; c.fx('puff', c.cx + side * 10, c.top + 2, { vx: side * 30, vy: -60, life: 700, s0: 0.35, s1: 0.8, tint: 0xe8e8f0, a0: 0.8 }); } },
  // 2 Sweat: trembles, drops of sweat run off the head
  { dur: 2000, gap: 220, tint: 0xdde8ff,
    pose: (t) => ({ x: Math.sin(t * 45) * 1.4, sy: 1 + Math.sin(t * 9) * 0.02 }),
    emit: (c) => c.fx('emDrop', c.cx + rnd1() * 16, c.top + 4, { vy: 10, g: 380, life: 700, s0: 0.7, s1: 0.7, tint: 0x4fb4ff }) },
  // 3 Thumbs up: happy hops and a thumbs-up glove pops out in front
  { dur: 1800, overlay: ['emGlove'],
    pose: (t) => ({ y: -Math.abs(Math.sin(t * 7)) * 5 }),
    place: (c) => { c.ov[0].setPosition(c.cx + c.dir * 26, c.cy - 3 - Math.abs(Math.sin(c.t * 7)) * 3).setFlipX(c.dir < 0).setScale(0.9 * c.env * (1 + 0.1 * Math.sin(c.t * 14))); } },
  // 4 Star eyes: wiggles with stars for eyes and sparkles around
  { dur: 2000, gap: 120, overlay: ['emStarEye', 'emStarEye'],
    pose: (t) => ({ y: -Math.abs(Math.sin(t * 8)) * 5, r: Math.sin(t * 8) * 0.07 }),
    place: (c) => { for (let k = 0; k < 2; k++) { const e = c.eye(k); c.ov[k].setPosition(e.x, e.y).setScale(0.55 * Math.min(1, c.env * 2) * (1 + 0.2 * Math.sin(c.t * 14 + k))).setRotation(c.t * 3); } },
    emit: (c) => c.fx('spark', c.cx + rnd1() * 50, c.cy - 5 + rnd1() * 50, { vy: -40, life: 500, s0: 0.9, s1: 0.2, tint: 0xffd23f, add: true }) },
  // 5 Skull: falls over backwards and plays dead with X eyes
  { dur: 2400, gap: 500, tint: 0x9aa3b8, overlay: ['emX', 'emX'],
    pose: (t, dir) => { const k = Math.min(1, t / 0.3); return { r: -dir * 1.5 * k * k }; },
    place: (c) => { for (let k = 0; k < 2; k++) { const e = c.eye(k); c.ov[k].setPosition(e.x, e.y).setRotation(c.p.rotation).setScale(0.6 * Math.min(1, c.env * 3)); } },
    emit: (c) => { if (c.t > 0.4) c.fx('puff', c.cx, c.cy - 15, { vy: -50, life: 900, s0: 0.3, s1: 0.7, tint: 0xdfe6ff, a0: 0.7 }); } },
  // 6 Cool: leans back with sunglasses, a shine now and then
  { dur: 2200, gap: 900, overlay: ['emShades'],
    pose: (t, dir) => ({ r: -dir * 0.12, y: Math.sin(t * 3) }),
    place: (c) => { const a = c.eye(0), b = c.eye(1); c.ov[0].setPosition((a.x + b.x) / 2, (a.y + b.y) / 2).setRotation(c.p.rotation).setScale(0.52 * Math.min(1, c.env * 4)); },
    emit: (c) => { const a = c.eye(0), b = c.eye(1); c.fx('spark', (a.x + b.x) / 2 + c.dir * 3, (a.y + b.y) / 2 - 3, { life: 380, s0: 1.2, s1: 0.2, tint: 0xffffff, add: true, depth: 8 }); } },
  // 7 Fire: hops while flames burn around the body
  { dur: 2200, gap: 45, tint: 0xffb98a,
    pose: (t) => ({ y: -Math.abs(Math.sin(t * 9)) * 4 }),
    emit: (c) => { for (let i = 0; i < 2; i++) c.fx('emFlame', c.cx + rnd1() * 30, c.cy + 12 - Math.random() * 8, { vx: rnd1() * 30, vy: -90 - Math.random() * 70, life: 520, s0: 0.9, s1: 0.2, tint: Math.random() < 0.5 ? 0xff7a1a : 0xffd23f, add: true, a0: 0.9 }); } },
  // 8 Cry: sobs, bows forward, tears run from the eyes
  { dur: 2400, gap: 80, tint: 0xb0c8ff,
    pose: (t, dir) => ({ y: Math.sin(t * 15) * 1.5, r: dir * 0.1, sy: 1 - 0.03 * (1 + Math.sin(t * 15)) }),
    emit: (c) => { for (let k = 0; k < 2; k++) { const e = c.eye(k); c.fx('emDrop', e.x, e.y + 2, { vx: c.dir * Math.random() * 20, vy: 20, g: 420, life: 650, s0: 0.6, s1: 0.6, tint: 0x4fb4ff }); } } },
  // 9 Sneaky: crouches low, almost see-through, creeps side to side
  { dur: 2000,
    pose: (t, dir) => ({ sy: 0.72, sx: 1.12, r: dir * 0.15, x: Math.sin(t * 3.5) * 3, a: 0.4 }) },
  // 10 Ninja star: spins in the air and throws a star ahead
  { dur: 1400, center: true,
    pose: (t, dir) => { const k = Math.min(1, t / 0.5); return { r: t < 0.5 ? dir * k * Math.PI * 2 : 0, y: -Math.sin(k * Math.PI) * 28 }; },
    emit: (c) => { if (c.age > 420 && !c.em.done) { c.em.done = true; c.fx('emShuriken', c.cx + c.dir * 14, c.cy, { vx: c.dir * 520, vy: -10, life: 650, s0: 0.9, s1: 0.9, spin: c.dir * 30 }); } } },
];

// =====================================================================
//  The game scene
// =====================================================================
class MainScene extends Phaser.Scene {
  preload() {
    this.load.spritesheet('ninja', 'ninja.png', { frameWidth: 128, frameHeight: 128 });
  }

  create() {
    gameScene = this;
    cursors = this.input.keyboard.createCursorKeys();
    jumpKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    wasd = this.input.keyboard.addKeys({ up: 'W', left: 'A', right: 'D' }, false);
    this.prevVy = 0;
    this.wasOnGround = false;
    this.onSlope = false;
    this.lastSecs = null;
    this.last = null;
    this.meCollider = null;
    this.decor = [];
    this.slopes = [];
    this.curList = [];
    this.pads = [];          // jump pads of this map
    this.portalEnds = [];    // every portal end: { x, y, to } (to = index of its partner)
    this.portalFx = [];      // the pulsing rings of each portal end
    this.reserved = [];      // spots kept free of decoration
    this.portalArmed = true; // false right after a teleport, until I step out of the portal
    this.pTop = 0;           // my head and feet height at the end of the last frame
    this.pBottom = 0;
    this.slopeT = -1000;    // last time I stood on a slope
    this.stepT = -1000;     // last time I stepped up off a slope onto a platform
    this.dustAt = 0;
    this.camSnap = true;
    this.curMap = null;
    this.themeKey = 'afternoon';

    // The play area is 1600 x 900, with a very tall empty sky above it
    this.physics.world.setBounds(0, -SKY_H, GAME_W, GAME_H + SKY_H);

    this.emotes = {};   // emotes being played: player id -> { e, t0, perf, ov, last }
    this.fx = [];       // little flying pieces made by emotes (drops, flames, stars...)
    makeSceneryTextures(this);
    buildEmoteWheel(this);

    // ----- Sky (drawn once per theme) -----
    this.skyTex = this.textures.createCanvas('sky', 4, SKY_TOTAL);
    this.sky = this.add.image(800, -SKY_H, 'sky')
      .setOrigin(0.5, 0).setDisplaySize(8000, SKY_TOTAL).setDepth(-20);

    this.stars = this.add.tileSprite(800, -900, 6000, 3400, 'stars').setDepth(-19).setAlpha(0);
    this.sun = this.add.image(0, 0, 'sun').setDepth(-18);
    this.moon = this.add.image(0, 0, 'moon').setDepth(-18);

    // Clouds drift around in the big empty sky
    this.clouds = [];
    const cr = makeRng(5);
    for (let i = 0; i < 16; i++) {
      const high = i >= 11;
      const c = this.add.image(-400 + cr() * 2400, high ? -1300 + cr() * 900 : -340 + cr() * 420, 'cloud')
        .setDepth(-17).setScale(1.2 + cr() * 1.6);
      c.speed = 6 + cr() * 14;
      this.clouds.push(c);
    }

    // ----- Background layers that slide a little when the camera moves -----
    this.layers = [0, 1, 2].map((i) => {
      const imgs = [-1, 0, 1].map((k) =>
        this.add.image(800 + k * 1600, 860, 'hillsFar').setOrigin(0.5, 1).setDepth(-16 + i));
      return { imgs, f: [0.85, 0.7, 0.55][i] };
    });

    // ----- Ground below the level, and the side walls that mark its edges -----
    this.below = this.add.rectangle(800, 1500, 8000, 1200, 0x000000).setDepth(-1);
    this.wallL = this.add.rectangle(-1000, -500, 2000, 6000, 0x000000).setDepth(3);
    this.wallR = this.add.rectangle(GAME_W + 1000, -500, 2000, 6000, 0x000000).setDepth(3);
    this.add.tileSprite(-1000, -500, 2000, 6000, 'wallpat').setDepth(3);
    this.add.tileSprite(GAME_W + 1000, -500, 2000, 6000, 'wallpat').setDepth(3);
    this.add.rectangle(-6, -500, 12, 6000, 0xffffff, 0.25).setDepth(3);
    this.add.rectangle(GAME_W + 6, -500, 12, 6000, 0xffffff, 0.25).setDepth(3);

    // Color tint over the scene (sunset and night)
    this.overlay = this.add.rectangle(800, -500, 8000, 6000, 0x000000, 0)
      .setDepth(15).setVisible(false);

    this.platforms = this.add.group();   // filled by buildMap() at the start of each round

    // ----- Dust puffs (a small fixed set that gets reused) -----
    this.puffs = [];
    for (let i = 0; i < PUFF_POOL; i++) {
      const p = this.add.image(0, 0, 'puff').setDepth(4).setVisible(false);
      p.vx = 0; p.vy = 0; p.age = 0; p.life = 1; p.size = 1;
      this.puffs.push(p);
    }
    this.puffIdx = 0;

    // The sword on the back of whoever is IT (drawn behind the character)
    // Red eyes for whoever is IT
    this.eyes = [0, 1].map(() => this.add.image(0, 0, 'redEye').setDepth(6).setScale(0.7).setVisible(false));
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, () => { this.placeEmotes(); this.placeEyes(); this.placeSword(); });
    this.sword = this.add.image(0, 0, 'sword').setDepth(4).setOrigin(0.5, 0.3).setVisible(false);
    this.glint = this.add.image(0, 0, 'spark').setDepth(6).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
    this.swordOwner = null;
    this.swordPopT = 0;


    this.youArrow = this.add.image(0, 0, 'arrow').setDepth(6).setVisible(false);
    this.input.keyboard.on('keydown-M', () => { Sfx.toggleMute(); });
    this.input.keyboard.on('keydown-F', () => { this.scale.toggleFullscreen(); });

    // ----- Camera starts showing the whole level -----
    this.camZoom = Math.min(this.scale.width / (GAME_W + WALL_SHOW * 2), this.scale.height / VIEW_H);
    this.camX = GAME_W / 2;
    this.camY = (VIEW_TOP + VIEW_BOTTOM) / 2;
    this.cameras.main.setZoom(this.camZoom);
    this.cameras.main.centerOn(this.camX, this.camY);

    this.applyTheme(settings.scene);

    // The first round may have started while this scene was still loading
    if (pendingRound) {
      this.beginRound(pendingRound);
      pendingRound = null;
    }
  }

  // Colors the sky, background and walls for one theme
  applyTheme(key) {
    const sc = THEMES[key] || THEMES.afternoon;
    this.themeKey = THEMES[key] ? key : 'afternoon';

    // Sky: one color up high, blending into the lower color around the level
    const ctx = this.skyTex.getContext();
    const grad = ctx.createLinearGradient(0, 0, 0, SKY_TOTAL);
    grad.addColorStop(0, sc.top);
    grad.addColorStop((SKY_H - 420) / SKY_TOTAL, sc.top);
    grad.addColorStop((SKY_H + 840) / SKY_TOTAL, sc.bot);
    grad.addColorStop(1, sc.bot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 4, SKY_TOTAL);
    this.skyTex.refresh();

    if (sc.overlayAlpha > 0) {
      this.overlay.setFillStyle(sc.overlay, sc.overlayAlpha).setVisible(true);
    } else {
      this.overlay.setVisible(false);
    }

    this.stars.setAlpha(sc.stars);
    for (const c of this.clouds) c.setAlpha(sc.cloud);

    if (sc.sun) this.sun.setVisible(true).setPosition(sc.sun.x, sc.sun.y).setTint(sc.sun.tint);
    else this.sun.setVisible(false);
    if (sc.moon) this.moon.setVisible(true).setPosition(sc.moon.x, sc.moon.y);
    else this.moon.setVisible(false);

    this.layers.forEach((L, i) => {
      const [tex, tint, alpha, by] = sc.layers[i];
      L.imgs.forEach((img) => img.setTexture(tex).setTint(tint).setAlpha(alpha).setY(by));
    });

    this.wallL.setFillStyle(sc.wall, 1);
    this.wallR.setFillStyle(sc.wall, 1);
    this.below.setFillStyle(sc.plat.bodyDark, 1);
  }

  // Called when the Scene setting changes
  refreshTheme() {
    if (this.curMap) this.buildMap(this.curMap.index, this.curMap.custom);
    else this.applyTheme(settings.scene);
  }

  // index = built-in map number. custom = a platform list from the map editor (or null)
  buildMap(index, custom) {
    this.curMap = { index, custom };
    const key = themeKeyFor(index, custom);
    this.applyTheme(key);
    const th = THEMES[this.themeKey];

    this.platforms.clear(true, true);
    for (const d of this.decor) d.destroy();
    this.decor = [];
    this.slopes = [];

    this.pads = [];
    this.portalEnds = [];
    this.portalFx = [];
    this.reserved = [];

    const map = GAME_DATA.maps[index] || GAME_DATA.maps[0];
    const list = custom ? custom.platforms : map.platforms;
    this.curList = list;
    const slopeList = custom ? (custom.slopes || []) : (map.slopes || []);
    const seed = custom ? 77 : index;
    const padList = custom ? (custom.pads || []) : (map.pads || []);
    const portalList = custom ? (custom.portals || []) : (map.portals || []);
    for (const [x, y] of padList) this.reserved.push([x, y]);
    for (const [x1, y1, x2, y2] of portalList) { this.reserved.push([x1, y1]); this.reserved.push([x2, y2]); }

    // Slopes: a tilted strip. The player code below makes them walkable.
    slopeList.forEach(([x1, y1, x2, y2, st]) => {
      // vt = how thick the strip is when measured straight up and down
      this.slopes.push({ x1, y1, x2, y2, vt: 16 * Math.hypot(x2 - x1, y2 - y1) / (x2 - x1) });
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      const cx = (x1 + x2) / 2 + (-dy / len) * 8;
      const cy = (y1 + y2) / 2 + (dx / len) * 8;
      const kind = st > 0 && GAME_DATA.styles[st] ? GAME_DATA.styles[st] : null;
      const s = this.add.tileSprite(cx, cy, len, 16, 'tile_' + (kind ? 'k_' + kind : this.themeKey))
        .setRotation(Math.atan2(dy, dx)).setDepth(0);
      this.decor.push(s);
    });

    list.forEach(([x, y, w, h, st], i) => {
      const ground = h > 24;
      const kind = st > 0 && GAME_DATA.styles[st] ? GAME_DATA.styles[st] : null;
      const tex = kind ? 'k_' + kind : this.themeKey;
      let p;
      if (h === 16 || h === 40 || h < 16) {
        p = this.add.tileSprite(x, y, w, h, (ground ? 'ground_' : 'tile_') + tex).setDepth(0);
      } else {
        // odd thickness (free mode): a plain body with a picture strip on top
        const bodyCol = BLOCK_BODY[kind || th.plat.kind || 'grass'] || th.plat.body;
        p = this.add.rectangle(x, y, w, h, bodyCol).setDepth(0);
        const capH = h >= 40 ? 40 : 16;
        this.decor.push(this.add.tileSprite(x, y - h / 2 + capH / 2, w, capH, (capH === 40 ? 'ground_' : 'tile_') + tex).setDepth(0));
      }
      this.physics.add.existing(p, true);
      this.platforms.add(p);
      this.decorate(th, seed, i, x, y, w, h, list);
    });

    // Jump pads
    for (const [x, y] of padList) {
      const img = this.add.image(x, y, 'padB').setOrigin(0.5, 1).setDepth(2);
      this.decor.push(img);
      const chev = this.add.image(x, y - 30, 'chev').setDepth(3).setTint(0xff7aa8).setBlendMode(Phaser.BlendModes.ADD);
      this.decor.push(chev);
      this.pads.push({ x, y, img, chev, t: -1000 });
    }

    // Portals come in pairs, one color per pair
    portalList.forEach(([x1, y1, x2, y2], i) => {
      const col = PORTAL_COLORS[i % PORTAL_COLORS.length];
      const base = this.portalEnds.length;
      [{ x: x1, y: y1 }, { x: x2, y: y2 }].forEach((e, k) => {
        const cy = e.y - 48;
        const glow = this.add.image(e.x, cy, 'portalGlow').setDepth(2).setTint(col).setBlendMode(Phaser.BlendModes.ADD);
        const body = this.add.image(e.x, cy, 'portal0').setDepth(2).setTint(col);
        const sparks = [0, 1, 2, 3].map(() => this.add.image(e.x, cy, 'spark').setDepth(3).setBlendMode(Phaser.BlendModes.ADD));
        this.decor.push(glow, body, ...sparks);
        this.portalFx.push({ x: e.x, y: cy, glow, body, sparks, ph: Math.random() * 6 });
        this.portalEnds.push({ x: e.x, y: e.y, to: base + (1 - k) });
      });
    });

    // See-through shapes in front of the ground
    const rnd = makeRng(seed * 7 + 5);
    for (let i = 0; i < 5; i++) {
      const s = 0.4 + rnd() * 0.5;
      const d = this.add.image(100 + rnd() * 1400, GAME_H, 'fgPillar')
        .setOrigin(0.5, 1).setScale(s).setDepth(6).setTint(th.fg).setAlpha(0.26);
      this.decor.push(d);
    }
  }

  // How much free space there is above a spot (platforms and slopes in the way)
  headroom(px, top, list) {
    let room = 4000;
    for (const [x, y, w, h] of list) {
      const bottom = y + h / 2;
      if (bottom < top - 2 && px > x - w / 2 - 24 && px < x + w / 2 + 24) room = Math.min(room, top - bottom);
    }
    for (const s of this.slopes) {
      if (px < s.x1 - 24 || px > s.x2 + 24) continue;
      const t = Phaser.Math.Clamp((px - s.x1) / (s.x2 - s.x1), 0, 1);
      const sy = s.y1 + (s.y2 - s.y1) * t;
      if (sy < top - 2) room = Math.min(room, top - sy);
    }
    return room;
  }

  // Put a few decorations on a platform (just for looks). Few and spread out on purpose.
  decorate(th, seed, i, x, y, w, h, list) {
    const rnd = makeRng(seed * 1000 + i * 37 + 11);
    const top = y - h / 2;
    let count;
    if (w < 150) count = rnd() < 0.4 ? 1 : 0;
    else if (w < 300) count = rnd() < 0.75 ? 1 : 0;
    else count = Math.min(6, Math.floor(w / 270));
    if (!count) return;

    let bigLeft = w >= 800 ? 2 : 1;
    const slot = (w - 50) / count;

    for (let k = 0; k < count; k++) {
      const px = x - w / 2 + 25 + slot * (k + 0.2 + 0.6 * rnd());
      const pool = th.deco.filter((d) => w >= d.min && (d.min < 220 || bigLeft > 0));
      let total = 0;
      for (const d of pool) total += d.wt;
      let r = rnd() * total;
      let pick = pool[0];
      for (const d of pool) { r -= d.wt; if (r <= 0) { pick = d; break; } }
      // Keep pads and portals clear of decoration
      if (this.reserved.some(([rx, ry]) => Math.abs(ry - top) < 4 && Math.abs(rx - px) < 70)) continue;
      const scale = 0.85 + rnd() * 0.3;

      // Shrink to fit under whatever is above, or skip it
      const room = this.headroom(px, top, list);
      const img = this.add.image(px, top + 2, pick.k).setOrigin(0.5, 1).setDepth(1);
      let s = scale;
      if (img.height * s > room - 4) s = (room - 4) / img.height;
      if (s < 0.55) { img.destroy(); continue; }
      img.setScale(s);
      if (pick.min >= 220) bigLeft--;
      this.decor.push(img);
    }
  }

  // Height of the nearest slope surface under x, if the feet are close to it
  slopeHit(x, feet, up, down, prev) {
    let best = null;
    for (const s of this.slopes) {
      if (x < s.x1 || x > s.x2) continue;
      const y = s.y1 + (s.y2 - s.y1) * (x - s.x1) / (s.x2 - s.x1);
      if (feet >= y - up && feet <= y + down && (prev === undefined || prev <= y + 6) && (best === null || y < best.y)) {
        best = { y, angle: Math.atan2(s.y2 - s.y1, s.x2 - s.x1) };
      }
    }
    return best;
  }

  // Is my body stuck under a slope (the space below it is too low)? Slopes are solid from underneath.
  underSlope(x, y) {
    const bottom = y + FEET_OFFSET;
    const top = bottom - BODY_H;
    for (const s of this.slopes) {
      if (x < s.x1 || x > s.x2) continue;
      const surf = s.y1 + (s.y2 - s.y1) * (x - s.x1) / (s.x2 - s.x1);
      if (bottom <= surf + 8) continue;   // standing on it, or above it
      for (const sx of [x - 12, x, x + 12]) {
        if (sx < s.x1 || sx > s.x2) continue;
        const under = s.y1 + (s.y2 - s.y1) * (sx - s.x1) / (s.x2 - s.x1) + s.vt;
        if (top < under) return true;
      }
    }
    return false;
  }

  slopeAt(x, feet, up, down) {
    const h = this.slopeHit(x, feet, up, down);
    return h ? h.y : null;
  }

  // Shoot one dust puff (taken from the reusable set)
  spawnPuff(x, y, vx, vy, size) {
    const p = this.puffs[this.puffIdx];
    this.puffIdx = (this.puffIdx + 1) % this.puffs.length;
    p.setPosition(x, y).setVisible(true).setScale(size).setAlpha(0.6);
    p.vx = vx; p.vy = vy; p.age = 0;
    p.life = 350 + Math.random() * 150;
    p.size = size;
  }

  updatePuffs(delta) {
    for (const p of this.puffs) {
      if (!p.visible) continue;
      p.age += delta;
      const t = p.age / p.life;
      if (t >= 1) { p.setVisible(false); continue; }
      p.x += (p.vx * delta) / 1000;
      p.y += (p.vy * delta) / 1000;
      p.setScale(p.size * (1 + t * 1.2));
      p.setAlpha(0.6 * (1 - t));
    }
  }

  landingPuffs(x, y) {
    this.spawnPuff(x - 10, y, -45, -8, 0.4);
    this.spawnPuff(x + 10, y, 45, -8, 0.4);
    this.spawnPuff(x, y - 2, 0, -14, 0.3);
  }

  // Dust burst around a player who just got tagged
  tagBurst(x, y) {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      const sp = 90 + Math.random() * 90;
      this.spawnPuff(x + Math.cos(a) * 8, y + Math.sin(a) * 8, Math.cos(a) * sp, Math.sin(a) * sp, 0.55);
    }
  }

  makeOther(p) {
    const s = this.add.image(p.x, p.y, 'ninja', p.skin * FRAMES_PER_SKIN)
      .setScale(CHAR_SCALE).setDepth(5);
    s.skin = p.skin;
    s.movedAt = 0;
    s.air = false;
    s.tilt = 0;
    s.wasAir = false;
    s.dustAt = 0;
    s.tx = p.x;   // where the server says they are; the picture glides there
    s.ty = p.y;
    s.buf = [];   // recent positions: { t, x, y }
    return s;
  }

  // Called when the server starts a round: build the map and all the players
  beginRound(data) {
    this.buildMap(data.map, data.custom);

    if (this.meCollider) { this.meCollider.destroy(); this.meCollider = null; }
    if (me) { me.destroy(); me = null; }
    for (const id in others) { others[id].destroy(); delete others[id]; }
    this.clearEmotes();
    this.portalArmed = true;
    this.onSlope = false;

    for (const id in data.players) {
      const p = data.players[id];
      if (id === socket.id) {
        me = this.physics.add.sprite(p.x, p.y, 'ninja', p.skin * FRAMES_PER_SKIN)
          .setScale(CHAR_SCALE).setDepth(5);
        me.skin = p.skin;
        me.body.setSize(70, 76);
        me.body.setOffset(29, 40);
        me.body.setCollideWorldBounds(true);
        this.meCollider = this.physics.add.collider(me, this.platforms);
      } else {
        others[id] = this.makeOther(p);
      }
    }

    itId = data.itId;
    immuneEnd = this.time.now + data.immune;
    results = null;
    this.last = null;
    this.lastSecs = null;
    this.camSnap = true;
  }

  onPlayerMoved(p) {
    const s = others[p.id];
    if (!s) return;
    // Compare with the last known spot (the picture itself is still gliding)
    if (p.x < s.tx - 0.5) s.setFlipX(true);
    else if (p.x > s.tx + 0.5) s.setFlipX(false);
    // Walking on a slope changes the height too, so that does not count as being in the air
    const hit = this.slopeHit(p.x, p.y + FEET_OFFSET, 8, 8);
    s.air = Math.abs(p.y - s.ty) > 0.5 && !hit;
    s.tilt = hit ? hit.angle * SLOPE_TILT : 0;
    s.movedAt = this.time.now;
    s.runningX = Math.abs(p.x - s.tx) > 0.5;
    // Big jump (portal): appear there at once and forget the old path
    if (Math.abs(p.x - s.tx) > 150 || Math.abs(p.y - s.ty) > 150) { s.setPosition(p.x, p.y); s.buf = []; }
    s.buf.push({ t: performance.now(), x: p.x, y: p.y });
    if (s.buf.length > 30) s.buf.shift();
    const dtm = performance.now() - (s.lastMsgT || 0);
    s.vx = (dtm > 5 && dtm < 120 && Math.abs(p.x - s.tx) < 150) ? Math.max(-300, Math.min(300, (p.x - s.tx) / dtm * 1000)) : 0;
    s.lastMsgT = performance.now();
    s.tx = p.x;
    s.ty = p.y;
  }

  onPlayerLeft(id) {
    this.endEmote(id);
    if (others[id]) {
      others[id].destroy();
      delete others[id];
    }
  }

  spriteFor(id) {
    return id === socket.id ? me : others[id];
  }

  // Zoom in when players are close together, zoom out when they are far apart.
  // The ground stays at the bottom of the screen, and the sky fills the space above.
  updateCamera(delta, snap) {
    const w = this.scale.width;
    const h = this.scale.height;
    const baseZoom = Math.min(w / (GAME_W + WALL_SHOW * 2), h / VIEW_H);   // zoom that shows the whole level plus a strip of wall

    let minX = me.x, maxX = me.x, minY = me.y, maxY = me.y;
    for (const id in others) {
      const s = others[id];
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
    }

    const needW = (maxX - minX) + CAM_PAD_X * 2;
    const needH = (maxY - minY) + CAM_PAD_Y * 2;
    let targetZoom = Math.min(w / needW, h / needH);
    targetZoom = Math.max(baseZoom, Math.min(baseZoom * CAM_MAX_ZOOM, targetZoom));

    const k = snap ? 1 : Math.min(1, delta * 0.005);
    this.camZoom += (targetZoom - this.camZoom) * k;
    if (this.camZoom < baseZoom) this.camZoom = baseZoom;

    // Aim at the middle of the players, but never show beyond the level edges
    const halfW = w / this.camZoom / 2;
    const halfH = h / this.camZoom / 2;
    let tx = (minX + maxX) / 2;
    let ty = (minY + maxY) / 2;
    tx = halfW >= GAME_W / 2 + WALL_SHOW ? GAME_W / 2 : Phaser.Math.Clamp(tx, halfW - WALL_SHOW, GAME_W - halfW + WALL_SHOW);
    const lowY = -SKY_H + halfH;           // highest the camera can go
    const highY = VIEW_BOTTOM - halfH;     // lowest the camera can go
    ty = lowY > highY ? (lowY + highY) / 2 : Phaser.Math.Clamp(ty, lowY, highY);

    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;

    this.cameras.main.setZoom(this.camZoom);
    this.cameras.main.centerOn(this.camX, this.camY);
  }

  // Far layers slide less than near ones, which gives the feeling of depth
  updateParallax() {
    const dx = this.camX - GAME_W / 2;
    for (const L of this.layers) {
      const shift = dx * L.f;
      L.imgs[0].x = 800 - 1600 + shift;
      L.imgs[1].x = 800 + shift;
      L.imgs[2].x = 800 + 1600 + shift;
    }
  }

  // Puts the red eyes on whoever is IT. Runs after physics, so they never lag behind.
  // ----- Emotes: the character itself acts them out -----
  // While an emote plays, a copy of the character does the moves and the real one is hidden.
  showEmote(id, e) {
    const s = this.spriteFor(id);
    if (!s || !s.frame || !Number.isInteger(e) || e < 0 || e >= EMOTE_COUNT) return;
    this.endEmote(id);
    const d = EMOTE_DEFS[e];
    const perf = this.add.image(s.x, s.y, 'ninja', Number(s.frame.name)).setScale(CHAR_SCALE).setDepth(5);
    const ov = (d.overlay || []).map((tex) => this.add.image(0, 0, tex).setDepth(7).setVisible(false));
    this.emotes[id] = { e, t0: this.time.now, perf, ov, last: -9999, done: false };
  }

  endEmote(id) {
    const em = this.emotes[id];
    if (!em) return;
    em.perf.destroy();
    em.ov.forEach((o) => o.destroy());
    delete this.emotes[id];
  }

  clearEmotes() {
    for (const id in this.emotes) this.endEmote(id);
    for (const f of this.fx) f.img.destroy();
    this.fx = [];
  }

  // The picture to use for a player: the acting copy during an emote, otherwise the real one
  visualFor(id) {
    const em = this.emotes[id];
    return em && em.perf.active ? em.perf : this.spriteFor(id);
  }

  // Where an eye of this character is on screen (same spots as the red eyes)
  eyeAt(p, k, sx, sy) {
    const spots = EYE_SPOTS[Number(p.frame.name) % FRAMES_PER_SKIN] || EYE_SPOTS[0];
    const dir = p.flipX ? -1 : 1;
    const lx = dir * spots[k][0] * CHAR_SCALE * sx, ly = spots[k][1] * CHAR_SCALE * sy;
    const cos = Math.cos(p.rotation), sin = Math.sin(p.rotation);
    return { x: p.x + lx * cos - ly * sin, y: p.y + lx * sin + ly * cos };
  }

  spawnFx(tex, x, y, o) {
    if (this.fx.length > 90) return;
    const img = this.add.image(x, y, tex).setDepth(o.depth || 7);
    if (o.tint !== undefined) img.setTint(o.tint);
    if (o.add) img.setBlendMode(Phaser.BlendModes.ADD);
    this.fx.push({ img, vx: o.vx || 0, vy: o.vy || 0, g: o.g || 0, life: o.life || 600, age: 0,
      s0: o.s0 || 1, s1: o.s1 === undefined ? (o.s0 || 1) : o.s1, a0: o.a0 === undefined ? 1 : o.a0, spin: o.spin || 0 });
  }

  updateFx(dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.age += dt * 1000;
      const k = f.age / f.life;
      if (k >= 1) { f.img.destroy(); this.fx.splice(i, 1); continue; }
      f.vy += f.g * dt;
      f.img.x += f.vx * dt;
      f.img.y += f.vy * dt;
      f.img.rotation += f.spin * dt;
      f.img.setScale(f.s0 + (f.s1 - f.s0) * k).setAlpha(f.a0 * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4));
    }
  }

  // Runs after physics, like the eyes, so the copy never lags behind.
  placeEmotes() {
    this.updateFx(Math.min(0.05, this.game.loop.delta / 1000));
    const t = this.time.now;
    for (const id in this.emotes) {
      const em = this.emotes[id], d = EMOTE_DEFS[em.e];
      const s = this.spriteFor(id);
      const age = t - em.t0;
      if (!s || !s.frame || age >= d.dur || currentScreen !== 'game') { this.endEmote(id); continue; }

      const dir = s.flipX ? -1 : 1, sec = age / 1000;
      const env = Math.max(0, Math.min(1, age / 150, (d.dur - age) / 250));   // eases in and out
      const P = d.pose(sec, dir);
      const x = (P.x || 0) * env, y = (P.y || 0) * env, r = (P.r || 0) * env;
      const sx = 1 + ((P.sx === undefined ? 1 : P.sx) - 1) * env, sy = 1 + ((P.sy === undefined ? 1 : P.sy) - 1) * env;
      const a = 1 + ((P.a === undefined ? 1 : P.a) - 1) * env;

      // feet stay on the ground when squashing, and turns happen around the feet (or the middle)
      const piv = d.center ? 0 : FEET_OFFSET;
      const p = em.perf;
      p.setPosition(s.x + x + piv * Math.sin(r), s.y + y + FEET_OFFSET * (1 - sy) + piv * (1 - Math.cos(r)))
        .setRotation(s.rotation + r).setScale(CHAR_SCALE * sx, CHAR_SCALE * sy)
        .setFlipX(s.flipX).setFrame(Number(s.frame.name)).setAlpha(a);
      if (d.tint) {
        const k = env, c = d.tint;
        const ch = (v) => Math.round(255 + (v - 255) * k);
        p.setTint((ch((c >> 16) & 255) << 16) | (ch((c >> 8) & 255) << 8) | ch(c & 255));
      }
      s.setAlpha(0);   // hide the real one (it is shown again by the next update)

      const c = { em, p, cx: p.x, cy: p.y, top: p.y - 20, dir, age, t: sec, env, ov: em.ov,
        fx: (tex, fx, fy, o) => this.spawnFx(tex, fx, fy, o),
        eye: (k) => this.eyeAt(p, k, sx, sy) };
      if (d.place) { d.place(c); em.ov.forEach((o) => o.setVisible(true)); }
      if (d.emit && (!d.gap || age - em.last >= d.gap)) { em.last = age; d.emit(c); }
    }
  }

  // Puts the sword on the back of whoever is IT, with a little sway. Runs after physics, like the eyes.
  placeSword() {
    const s = currentScreen === 'game' && itId ? this.visualFor(itId) : null;
    if (!s || !s.frame) { this.sword.setVisible(false); this.glint.setVisible(false); return; }
    const t = this.time.now;
    if (this.swordOwner !== itId) { this.swordOwner = itId; this.swordPopT = t; }

    const f = Number(s.frame.name) % FRAMES_PER_SKIN;   // 0 idle, 1-4 run, 5 jump
    const dir = s.flipX ? -1 : 1;
    const running = f >= 1 && f <= 4;
    const sway = Math.sin(t / 380) * 0.05 + (running ? Math.sin(t / 80) * 0.09 : 0) + (f === 5 ? -0.18 : 0);
    const bob = Math.sin(t / 300) * 0.8 - (running ? Math.abs(Math.sin(t / 80)) * 1.5 : 0);

    // spot on the back, turned with the character (so it follows slopes too)
    const lx = -dir * 18, ly = -4 + bob;
    const cos = Math.cos(s.rotation), sin = Math.sin(s.rotation);
    const ang = s.rotation + dir * 0.45 + sway;   // blade sticks out behind the back
    const age = t - this.swordPopT;
    this.sword.setPosition(s.x + lx * cos - ly * sin, s.y + lx * sin + ly * cos)
      .setRotation(ang).setScale(0.8 * (1 + 0.5 * Math.exp(-age / 120))).setVisible(true);

    // tiny sparkle on the handle every couple of seconds
    const ph = (t % 2600) / 2600;
    const a = ph < 0.15 ? Math.sin((ph / 0.15) * Math.PI) : 0;
    this.glint.setVisible(a > 0).setAlpha(a).setScale(0.3 + 0.5 * a)
      .setPosition(this.sword.x + Math.sin(ang) * 15, this.sword.y - Math.cos(ang) * 15);
  }
  placeEyes() {
    const s = currentScreen === 'game' && itId ? this.visualFor(itId) : null;
    if (!s || !s.frame) { this.eyes.forEach((e) => e.setVisible(false)); return; }
    const spots = EYE_SPOTS[Number(s.frame.name) % FRAMES_PER_SKIN] || EYE_SPOTS[0];
    const dir = s.flipX ? -1 : 1;
    const cos = Math.cos(s.rotation), sin = Math.sin(s.rotation);
    this.eyes.forEach((eye, k) => {
      const lx = dir * spots[k][0] * CHAR_SCALE;
      const ly = spots[k][1] * CHAR_SCALE;
      eye.setVisible(true).setPosition(s.x + lx * cos - ly * sin, s.y + lx * sin + ly * cos);
    });
  }

  update(time, delta) {
    if (currentScreen !== 'game') return;

    // Drifting clouds
    for (const c of this.clouds) {
      c.x += (c.speed * delta) / 1000;
      if (c.x > 2300) c.x = -500;
    }

    this.updatePuffs(delta);
    if (time - (this.fpsT || 0) > 500) { this.fpsT = time; document.title = Math.round(this.game.loop.actualFps) + ' fps ' + pingMs + ' ms ping ' + (this.game.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas'); }

    if (!me) return;

    // ----- Movement -----
    const frozen = performance.now() < countEnd;   // 3-2-1: nobody can move yet
    if (frozen) me.body.setVelocityX(0);
    else if (keyLeft()) { me.body.setVelocityX(-RUN_SPEED); me.setFlipX(true); }
    else if (keyRight()) { me.body.setVelocityX(RUN_SPEED); me.setFlipX(false); }
    else me.body.setVelocityX(0);

    // Slopes are solid from underneath: you cannot walk into the space under one that is too low
    if (this.slopes.length && !this.onSlope && this.pX !== undefined && me.x !== this.pX) {
      if (this.underSlope(me.x, me.y) && !this.underSlope(this.pX, this.pBottom - FEET_OFFSET)) me.x = this.pX;
    }

    // Slopes: when the feet reach a slope surface, stand on it like a floor.
    // Going up (jumping) passes through, so slopes work like one-way platforms.
    let onSlope = false;
    let tiltTarget = 0;
    if (this.slopes.length && me.body.velocity.y >= 0 && time - this.stepT > 150) {
      const feet = me.body.bottom;
      const hit = this.slopeHit(me.x, feet, this.onSlope ? 12 : 3, 14 + me.body.velocity.y / 30, this.onSlope ? undefined : this.pBottom);
      if (hit) {
        me.y += hit.y - feet;
        me.body.setVelocityY(0);
        onSlope = true;
        this.slopeT = time;
        tiltTarget = hit.angle * SLOPE_TILT;
      }
    }
    this.onSlope = onSlope;

    // Slopes block you from below: you cannot jump up through them
    if (this.slopes.length && me.body.velocity.y < 0) {
      const bottom = me.y + FEET_OFFSET;
      const top = bottom - BODY_H;
      let push = 0;
      for (const sx of [me.x - 12, me.x, me.x + 12]) {
        for (const s of this.slopes) {
          if (sx < s.x1 || sx > s.x2) continue;
          const under = s.y1 + (s.y2 - s.y1) * (sx - s.x1) / (s.x2 - s.x1) + s.vt;
          if (this.pTop > under - 1 && top <= under) push = Math.max(push, under - top);
          else if (this.pBottom > under - 1 && bottom <= under) push = Math.max(push, under - bottom);
        }
      }
      if (push > 0) {
        me.y += push + 0.5;
        me.body.setVelocityY(0);
      }
    }

    // Top of a slope: my body bumps the side of the platform it joins.
    // If that happens just after walking on a slope, step up onto the platform.
    let stepped = false;
    const want = keyLeft() ? -1 : keyRight() ? 1 : 0;
    const bumped = (want < 0 && me.body.blocked.left) || (want > 0 && me.body.blocked.right);
    if (bumped && time - this.slopeT < 200) {
      const feet = me.y + FEET_OFFSET;
      const edge = me.x + want * me.body.halfWidth;
      for (const [px, py, pw, ph] of this.curList) {
        const top = py - ph / 2;
        const side = want < 0 ? px + pw / 2 : px - pw / 2;
        if (Math.abs(edge - side) <= 6 && top <= feet + 1 && top >= feet - 30) {
          me.y = top - FEET_OFFSET - 0.5;
          me.x += want * 4;
          me.body.setVelocityY(0);
          stepped = true;
          this.stepT = time;
          break;
        }
      }
    }
    // Pushing against a wall does not count as running
    const running = Math.abs(me.body.velocity.x) > 10 && !(bumped && !stepped);

    // Lean along the slope (smoothly)
    me.rotation += (tiltTarget - me.rotation) * Math.min(1, delta * 0.02);

    // Safety net: if this frame put my body inside a slope when last frame it was not, undo the move
    if (this.slopes.length && !onSlope && !stepped && this.pX !== undefined) {
      const prevY = this.pBottom - FEET_OFFSET;
      if (this.underSlope(me.x, me.y) && !this.underSlope(this.pX, prevY)) {
        me.x = this.pX;                        // first undo only the sideways move
        if (this.underSlope(me.x, me.y)) {     // still inside: undo the up/down move too
          me.y = prevY;
          if (me.body.velocity.y < 0) me.body.setVelocityY(0);
        }
      }
    }

    const feetY = me.y + FEET_OFFSET;
    let onGround = me.body.blocked.down || me.body.touching.down || onSlope || stepped;

    // Jump pads: touch one with your feet and you are thrown high
    if (this.pads.length && me.body.velocity.y >= 0) {
      for (const p of this.pads) {
        if (Math.abs(me.x - p.x) < 26 && feetY >= p.y - 8 && feetY <= p.y + 14) {
          me.body.setVelocityY(PAD_VY);
          p.t = time;
          onGround = false;
          Sfx.pad();
          this.spawnPuff(me.x - 10, feetY, -40, -12, 0.4);
          this.spawnPuff(me.x + 10, feetY, 40, -12, 0.4);
          break;
        }
      }
    }

    // Portals: walk into one and you come out of its partner
    if (this.portalEnds.length) {
      let zone = -1;
      for (let i = 0; i < this.portalEnds.length; i++) {
        const e = this.portalEnds[i];
        if (Math.abs(me.x - e.x) < 22 && Math.abs(me.y - (e.y - 48)) < 50) { zone = i; break; }
      }
      if (zone === -1) {
        this.portalArmed = true;
      } else if (this.portalArmed) {
        const to = this.portalEnds[this.portalEnds[zone].to];
        this.spawnPuff(me.x, me.y, 0, -30, 0.5);
        me.x = to.x;
        me.y = to.y - FEET_OFFSET - 1;
        me.body.setVelocityY(0);
        this.portalArmed = false;
        Sfx.portal();
        this.spawnPuff(to.x, to.y - 20, 0, -30, 0.5);
      }
    }
    if (!frozen && keyJump() && onGround) {
      me.body.setVelocityY(-580);
      Sfx.jump();
      this.spawnPuff(me.x - 8, feetY, -35, -10, 0.35);
      this.spawnPuff(me.x + 8, feetY, 35, -10, 0.35);
    }
    if (onGround && !this.wasOnGround && this.prevVy > 250) {
      Sfx.land();
      this.landingPuffs(me.x, feetY);
    }
    this.wasOnGround = onGround;
    this.prevVy = me.body.velocity.y;

    // Dust behind my feet while running
    if (onGround && running && time > this.dustAt) {
      const dir = me.flipX ? -1 : 1;
      this.spawnPuff(me.x - dir * 10, feetY, -dir * 25, -12, 0.3);
      this.dustAt = time + 110;
    }

    this.pBottom = me.y + FEET_OFFSET;
    this.pTop = this.pBottom - BODY_H;
    this.pX = me.x;

    if ((!this.last || this.last.x !== me.x || this.last.y !== me.y) && time - (this.sentAt || 0) >= SEND_MS) {
      this.sentAt = time;
      socket.emit('move', { x: me.x, y: me.y });
      this.last = { x: me.x, y: me.y };
    }

    // ----- Animation frames -----
    // frame 0 = idle, 1-4 = run, 5 = jump
    let f = 0;
    if (!onGround) f = 5;
    else if (running) f = 1 + (Math.floor(time / 80) % 4);
    me.setFrame(me.skin * FRAMES_PER_SKIN + f);

    for (const id in others) {
      const s = others[id];
      // Show them a little in the past, between the two positions we know around that moment
      const rt = performance.now() - INTERP_MS;
      const b = s.buf;
      while (b.length > 2 && b[1].t <= rt) b.shift();
      if (b.length >= 2 && rt >= b[0].t) {
        const k = Math.min(1, (rt - b[0].t) / Math.max(1, b[1].t - b[0].t));
        s.x = b[0].x + (b[1].x - b[0].x) * k;
        s.y = b[0].y + (b[1].y - b[0].y) * k;
        if (s.vx && time - s.movedAt < 150) s.x += s.vx * LEAD_MS / 1000;
      } else {
        // not enough history yet: glide to the newest spot
        const glide = Math.min(1, delta * 0.02);
        s.x += (s.tx - s.x) * glide;
        s.y += (s.ty - s.y) * glide;
      }
      // Smooth out bursts: slide to the new spot instead of jumping (portals still snap)
      if (s.rx === undefined || Math.abs(s.x - s.rx) > 150 || Math.abs(s.y - s.ry) > 150) { s.rx = s.x; s.ry = s.y; }
      const sm = Math.min(1, delta * 0.03);
      s.rx += (s.x - s.rx) * sm; s.ry += (s.y - s.ry) * sm;
      s.x = s.rx; s.y = s.ry;
      const moving = time - s.movedAt < 150;
      let of = 0;
      if (moving) {
        if (s.air) of = 5;
        else if (s.runningX) of = 1 + (Math.floor(time / 80) % 4);
      }
      s.setFrame(s.skin * FRAMES_PER_SKIN + of);
      s.rotation += ((s.tilt || 0) - s.rotation) * Math.min(1, delta * 0.02);

      // Dust for other players too
      const sFeet = s.y + FEET_OFFSET;
      if (moving && !s.air && s.runningX && time > s.dustAt) {
        const dir = s.flipX ? -1 : 1;
        this.spawnPuff(s.x - dir * 10, sFeet, -dir * 25, -12, 0.3);
        s.dustAt = time + 110;
      }
      if (s.wasAir && !s.air) this.landingPuffs(s.x, sFeet);
      s.wasAir = s.air;
    }

    // ----- Camera and background -----
    this.updateCamera(delta, this.camSnap);
    this.camSnap = false;
    this.updateParallax();

    // Pads bounce when used and float little arrows; portals spin and sparkle
    for (const p of this.pads) {
      const s = (time - p.t) / 1000;
      const sy = s < 0.7 ? 1 - 0.5 * Math.exp(-7 * s) * Math.cos(s * 24) : 1;
      p.img.setScale(0.8 * (1 + (1 - sy) * 0.35), 0.8 * sy);
      const f = ((time / 900) + p.x * 0.01) % 1;
      p.chev.setPosition(p.x, p.y - 26 - f * 36).setAlpha(Math.sin(f * Math.PI) * 0.8);
    }
    for (const f of this.portalFx) {
      f.body.setTexture('portal' + (Math.floor(time / 70) % 8));
      f.glow.setAlpha(0.45 + 0.2 * Math.sin(time / 260 + f.ph)).setScale(1 + 0.04 * Math.sin(time / 300 + f.ph));
      f.sparks.forEach((s, k) => {
        const a = time / 520 + f.ph + k * Math.PI / 2;
        s.setPosition(f.x + Math.cos(a) * 31, f.y + Math.sin(a) * 49).setScale(0.7 + 0.4 * Math.sin(a * 2));
      });
    }

    // ----- Who is "it" -----
    for (const s of [me, ...Object.values(others)]) s.setAlpha(1);



    // ----- HUD -----
        // Countdown: arrow over my head and a big number in the middle
    const cdMs = countEnd - performance.now();
    this.youArrow.setVisible(cdMs > 0).setPosition(me.x, me.y - 44 + Math.sin(time / 120) * 4);
    let cn = -1;
    if (cdMs > 0) cn = Math.ceil(cdMs / 1000);
    else if (countEnd > 0 && -cdMs < 700) cn = 0;
    if (cn >= 0 && gameState.phase === 'playing') {
      if (hud.count._n !== cn) {
        hud.count._n = cn;
        hud.count.textContent = cn === 0 ? 'GO!' : String(cn);
        hud.count.style.textShadow = countShadow(cn);
        hud.count.style.animation = 'tagPop' + (cn % 2 ? 'A' : 'B') + ' 0.9s ease-out';
        if (cn > 0) Sfx.tick(); else Sfx.roundStart();
      }
      setShown(hud.count, true);
    } else {
      hud.count._n = -1;
      setShown(hud.count, false);
    }
    const phase = gameState.phase;

    if (phase === 'playing') {
      const secs = Math.ceil(gameState.timeLeft / 1000);
      const low = secs <= 5;
      setText(hud.timer, String(secs));
      setColor(hud.timer, low ? '#ff6b6b' : '#ffffff');
      setAnim(hud.timer, low ? 'tagPulse 0.5s ease-in-out infinite' : '');
      if (secs !== this.lastSecs && low && secs > 0) Sfx.tick();
      this.lastSecs = secs;

      const iAmIt = itId === socket.id;
      setShown(hud.status, false);
    } else {
      setText(hud.timer, '');
      setAnim(hud.timer, '');
      setShown(hud.status, false);
      this.lastSecs = null;
    }

    if (phase === 'results' && results) {
      const text = ['ROUND OVER', ''];
      if (!results.loserId) {
        text.push('No loser this round.');
      } else if (results.loserId === socket.id) {
        text.push('You were IT. You lose!');
      } else {
        text.push('You win!');
        text.push('Someone else was IT and loses.');
      }
      text.push('', 'Back to the lobby soon...');
      setText(hud.center, text.join('\n'));
      setShown(hud.center, true);
      setShown(restartBtn, !!lobby && lobby.hostId === socket.id);
    } else {
      setShown(hud.center, false);
      setShown(restartBtn, false);
    }
  }
}

// =====================================================================
//  Messages from the server
// =====================================================================
socket.on('lobbyUpdate', (info) => {
  lobby = info;
  if (currentScreen === 'title' || currentScreen === 'join') showScreen('lobby');
  if (currentScreen === 'lobby') renderLobby();
});

socket.on('lobbyError', (msg) => {
  $('joinError').textContent = msg;
});

socket.on('roundStart', (data) => {
  countEnd = performance.now() + (data.countdown || 0);
  results = null;
  gameState = { phase: 'playing', timeLeft: 0 };
  closeSettings();
  showScreen('game');
  if (!phaserGame) {
    pendingRound = data;
    phaserGame = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game',
      backgroundColor: '#0b1030',
      render: { antialias: false, powerPreference: 'high-performance' },
      scale: {
        mode: Phaser.Scale.RESIZE,
        width: window.innerWidth,
        height: window.innerHeight,
      },
      physics: {
        default: 'arcade',
        arcade: { gravity: { y: 1200 }, debug: false },
      },
      scene: MainScene,
    });
  } else if (gameScene) {
    gameScene.beginRound(data);
  }
});

socket.on('backToLobby', (info) => {
  lobby = info;
  Sfx.stopMusic();
  showScreen('lobby');
  renderLobby();
});

socket.on('playerMoved', (p) => { if (gameScene) gameScene.onPlayerMoved(p); });
socket.on('playerLeft', (id) => { if (gameScene) gameScene.onPlayerLeft(id); });
socket.on('emote', (d) => {
  if (!gameScene || currentScreen !== 'game' || !d) return;
  gameScene.showEmote(d.id, d.e);
  Sfx.emote();
});

socket.on('itChanged', (data) => {
  if (!gameScene) return;
  const prev = itId;
  itId = data.itId;
  immuneEnd = gameScene.time.now + data.immune;
  if (prev && itId) {
    if (itId === socket.id) Sfx.gotTagged();      // you just got tagged
    else if (prev === socket.id) Sfx.tag();       // you tagged someone
    else Sfx.blip();                              // other players
    const tagged = gameScene.spriteFor(itId);
    if (tagged) gameScene.tagBurst(tagged.x, tagged.y);
  }
});

socket.on('state', (s) => {
  gameState = s;
  if (s.phase === 'playing') Sfx.startMusic();
  else Sfx.stopMusic();
});

socket.on('roundOver', (r) => {
  results = r;
  if (r.loserId && r.loserId === socket.id) Sfx.lose();
  else Sfx.win();
});

socket.on('disconnect', () => {
  lobby = null;
  Sfx.stopMusic();
  closeSettings();
  showScreen('title');
  $('titleMsg').textContent = 'Lost connection to the server. Please try again.';
});

// =====================================================================
//  Emote wheel (button on touch screens, key E on a computer) and number keys
// =====================================================================
let lastEmoteSent = 0;
const wheelBtns = [];

function sendEmote(n) {
  if (currentScreen !== 'game' || gameState.phase === 'lobby') return false;
  const now = performance.now();
  if (now - lastEmoteSent < EMOTE_GAP) return false;
  lastEmoteSent = now;
  socket.emit('emote', n);
  return true;
}

function buildEmoteWheel(scene) {
  if (wheelBtns.length) return;
  const wheel = $('emoteWheel');
  for (let i = 0; i < EMOTE_COUNT; i++) {
    const b = document.createElement('button');
    b.className = 'ebtn';
    const c = document.createElement('canvas');
    c.width = 72; c.height = 78;
    c.getContext('2d').drawImage(scene.textures.get('emote' + i).getSourceImage(), 0, 0);
    b.appendChild(c);
    b.addEventListener('click', () => { if (sendEmote(i)) closeEmoteWheel(); });
    wheel.appendChild(b);
    wheelBtns.push(b);
  }
}

function layoutEmoteWheel() {
  const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
  const R = Math.min(m * 0.34, 170), size = Math.min(R * 0.5, 76);
  wheelBtns.forEach((b, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / EMOTE_COUNT;
    b.style.width = size + 'px'; b.style.height = size + 'px';
    b.style.left = (w / 2 + Math.cos(a) * R - size / 2) + 'px';
    b.style.top = (h / 2 + Math.sin(a) * R - size / 2) + 'px';
  });
  const cs = Math.min(size * 0.8, 56), x = $('eClose');
  x.style.width = cs + 'px'; x.style.height = cs + 'px';
  x.style.left = (w / 2 - cs / 2) + 'px'; x.style.top = (h / 2 - cs / 2) + 'px';
}

function emoteWheelOpen() { return $('emoteWheel').classList.contains('show'); }
function openEmoteWheel() {
  if (currentScreen !== 'game') return;
  layoutEmoteWheel();
  $('emoteWheel').classList.add('show');
}
function closeEmoteWheel() { $('emoteWheel').classList.remove('show'); }

$('emoteBtn').addEventListener('click', () => { emoteWheelOpen() ? closeEmoteWheel() : openEmoteWheel(); });
$('eClose').addEventListener('click', closeEmoteWheel);
$('emoteWheel').addEventListener('click', (e) => { if (e.target === $('emoteWheel')) closeEmoteWheel(); });
window.addEventListener('resize', () => { if (emoteWheelOpen()) layoutEmoteWheel(); });

window.addEventListener('keydown', (e) => {
  if (currentScreen !== 'game' || $('settingsModal').classList.contains('show')) return;
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.key === 'e' || e.key === 'E') { if (!e.repeat) { emoteWheelOpen() ? closeEmoteWheel() : openEmoteWheel(); } return; }
  if (e.key === 'Escape' && emoteWheelOpen()) { closeEmoteWheel(); return; }
  const n = '1234567890'.indexOf(e.key);
  if (n >= 0 && !e.repeat) sendEmote(n);   // keys 1 to 9 and 0 are emotes 0 to 9
});