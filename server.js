const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const GAME_DATA = require('./public/maps.js');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const PLAYER_SIZE = 34;
const TAG_COOLDOWN = 500;    // ms of immunity after a tag
const RESULTS_TIME = 10000;   // ms to show results
const COUNTDOWN = 3000;      // ms of "3, 2, 1" before a round starts
const START_GRACE = 1000;    // ms after GO before "it" can tag
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;
const SKIN_COUNT = 8;        // number of colors in ninja.png
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_CUSTOM_PLATFORMS = 40;
const EMOTE_COUNT = 11;      // emotes 0 to 10 (the pictures live in game.js)
const EMOTE_GAP = 800;       // ms between two emotes from the same player

// Every lobby is a "room": { code, hostId, players, itId, immuneUntil, phase, phaseEnd, map, time, customMap }
// phase: 'lobby' | 'playing' | 'results'
// customMap: null, or { name, platforms, slopes, pads, portals } sent from the map editor (kept in memory only)
const rooms = {};

function makeCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 4; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  } while (rooms[code]);
  return code;
}

function spawnPoint() {
  return { x: 100 + Math.random() * (GAME_DATA.width - 200), y: GAME_DATA.spawnY };
}

function freeSkin(room) {
  const used = Object.values(room.players).map((p) => p.skin);
  for (let i = 0; i < SKIN_COUNT; i++) if (!used.includes(i)) return i;
  return Math.floor(Math.random() * SKIN_COUNT);
}

function lobbyInfo(room) {
  const players = {};
  for (const id in room.players) players[id] = { skin: room.players[id].skin };
  return {
    code: room.code,
    hostId: room.hostId,
    map: room.map,
    custom: room.customMap ? room.customMap.name : null,
    time: room.time,
    phase: room.phase,
    players,
  };
}

function emitLobby(room) {
  io.to(room.code).emit('lobbyUpdate', lobbyInfo(room));
}

// Check a map that came from the editor. Returns a clean copy, or null if it is not OK.
function cleanMap(data) {
  if (!data || !Array.isArray(data.platforms)) return null;
  const free = data.free === true;   // free mode in the editor: much higher limits
  const styleOf = [];
  const list = [];
  for (const q of data.platforms) {
    if (Array.isArray(q) && q.length === 5) { list.push(q.slice(0, 4)); styleOf.push(Math.round(Number(q[4]))); }
    else { list.push(q); styleOf.push(0); }
  }
  if (list.length < 1 || list.length > (free ? 300 : MAX_CUSTOM_PLATFORMS)) return null;
  const platforms = [];
  for (const p of list) {
    if (!Array.isArray(p) || p.length !== 4) return null;
    const [x, y, w, h] = p.map((v) => Math.round(Number(v)));
    if (![x, y, w, h].every(Number.isFinite)) return null;
    if (x < 0 || x > GAME_DATA.width || y < 0 || y > GAME_DATA.height) return null;
    if (free ? (w < 4 || w > GAME_DATA.width || h < 4 || h > 300) : (w < 20 || w > GAME_DATA.width || h < 10 || h > 40)) return null;
    const st = styleOf[platforms.length];
    if (!Number.isInteger(st) || st < 0 || st >= GAME_DATA.styles.length) return null;
    platforms.push(st > 0 ? [x, y, w, h, st] : [x, y, w, h]);
  }
  const name = String(data.name || 'Custom').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 16) || 'Custom';
  const num = (v) => Math.round(Number(v));
  const inLevel = (x, y) => x >= 0 && x <= GAME_DATA.width && y >= 0 && y <= GAME_DATA.height;
  const slopes = [];
  for (const s of (Array.isArray(data.slopes) ? data.slopes : [])) {
    if (!Array.isArray(s) || (s.length !== 4 && s.length !== 5)) return null;
    const [x1, y1, x2, y2, st = 0] = s.map(num);
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    if (!inLevel(x1, y1) || !inLevel(x2, y2)) return null;
    if (free ? (x2 - x1 < 4 || Math.abs(y2 - y1) > (x2 - x1) * 6) : (x2 - x1 < 20 || Math.abs(y2 - y1) > (x2 - x1) * 1.2)) return null;
    if (!Number.isInteger(st) || st < 0 || st >= GAME_DATA.styles.length) return null;
    slopes.push(st > 0 ? [x1, y1, x2, y2, st] : [x1, y1, x2, y2]);
  }
  const pads = [];
  for (const p of (Array.isArray(data.pads) ? data.pads : [])) {
    if (!Array.isArray(p) || p.length !== 2) return null;
    const [x, y] = p.map(num);
    if (![x, y].every(Number.isFinite) || !inLevel(x, y)) return null;
    pads.push([x, y]);
  }
  const portals = [];
  for (const p of (Array.isArray(data.portals) ? data.portals : [])) {
    if (!Array.isArray(p) || p.length !== 4) return null;
    const [x1, y1, x2, y2] = p.map(num);
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    if (!inLevel(x1, y1) || !inLevel(x2, y2)) return null;
    portals.push([x1, y1, x2, y2]);
  }
  if (free ? (slopes.length > 100 || pads.length > 60 || portals.length > 16) : (slopes.length > 20 || pads.length > 10 || portals.length > 4)) return null;
  const world = GAME_DATA.worlds.includes(data.world) ? data.world : 'meadow';
  return { name, platforms, slopes, pads, portals, world };
}

function randomPlayerId(room) {
  const ids = Object.keys(room.players);
  return ids.length ? ids[Math.floor(Math.random() * ids.length)] : null;
}

function pickNewIt(room) {
  room.itId = randomPlayerId(room);
  room.immuneUntil = Date.now() + TAG_COOLDOWN;
  io.to(room.code).emit('itChanged', { itId: room.itId, immune: TAG_COOLDOWN });
}

function goLobby(room) {
  room.phase = 'lobby';
  room.itId = null;
  io.to(room.code).emit('backToLobby', lobbyInfo(room));
}

function startRound(room) {
  room.phase = 'playing';
  room.startAt = Date.now() + COUNTDOWN;
  room.phaseEnd = room.startAt + room.time * 1000;
  // everybody starts in a small group, side by side
  const ids = Object.keys(room.players);
  const baseX = 250 + Math.random() * (GAME_DATA.width - 500);
  ids.forEach((id, i) => {
    room.players[id].x = baseX + (i - (ids.length - 1) / 2) * 45;
    room.players[id].y = GAME_DATA.spawnY;
  });
  room.itId = randomPlayerId(room);
  room.immuneUntil = room.startAt + START_GRACE;
  io.to(room.code).emit('roundStart', {
    map: room.map,
    custom: room.customMap ? { platforms: room.customMap.platforms, slopes: room.customMap.slopes, pads: room.customMap.pads, portals: room.customMap.portals, world: room.customMap.world } : null,
    players: room.players,
    itId: room.itId,
    immune: TAG_COOLDOWN,
    countdown: COUNTDOWN,
  });
}

function endRound(room) {
  room.phase = 'results';
  room.phaseEnd = Date.now() + RESULTS_TIME;
  // Whoever is "it" when time runs out loses; everyone else wins
  const loserId = room.itId && room.players[room.itId] ? room.itId : null;
  room.itId = null;
  io.to(room.code).emit('itChanged', { itId: null, immune: 0 });
  io.to(room.code).emit('roundOver', { loserId });
}

function checkTag(room) {
  if (room.phase !== 'playing') return;
  if (!room.itId || !room.players[room.itId]) return;
  const now = Date.now();
  if (now < room.immuneUntil) return;

  const it = room.players[room.itId];
  for (const id in room.players) {
    if (id === room.itId) continue;
    const p = room.players[id];
    if (
      Math.abs(p.x - it.x) < PLAYER_SIZE &&
      Math.abs(p.y - it.y) < PLAYER_SIZE
    ) {
      room.itId = id;
      room.immuneUntil = now + TAG_COOLDOWN;
      io.to(room.code).emit('itChanged', { itId: id, immune: TAG_COOLDOWN });
      return;
    }
  }
}

function joinRoom(socket, room) {
  socket.join(room.code);
  socket.roomCode = room.code;
  const s = spawnPoint();
  room.players[socket.id] = { x: s.x, y: s.y, skin: freeSkin(room) };
  emitLobby(room);
}

function removePlayer(socket) {
  const code = socket.roomCode;
  socket.roomCode = null;
  const room = rooms[code];
  if (!room) return;

  socket.leave(code);
  delete room.players[socket.id];
  const ids = Object.keys(room.players);
  if (!ids.length) {
    delete rooms[code];
    return;
  }
  if (room.hostId === socket.id) room.hostId = ids[0];
  io.to(code).emit('playerLeft', socket.id);
  if (room.itId === socket.id) {
    if (room.phase === 'playing') pickNewIt(room);
    else room.itId = null;
  }
  emitLobby(room);
}

// Game loop: runs 5 times per second, for every lobby
setInterval(() => {
  const now = Date.now();
  for (const code in rooms) {
    const room = rooms[code];
    const count = Object.keys(room.players).length;

    if (room.phase === 'playing') {
      if (count < MIN_PLAYERS) goLobby(room);
      else if (now >= room.phaseEnd) endRound(room);
    } else if (room.phase === 'results') {
      if (now >= room.phaseEnd) goLobby(room);
    }

    if (room.phase !== 'lobby') {
      io.to(code).emit('state', {
        phase: room.phase,
        timeLeft: Math.max(0, room.phaseEnd - Math.max(now, room.startAt || 0)),
      });
    }
  }
}, 200);

io.on('connection', (socket) => {
  socket.on('createLobby', () => {
    removePlayer(socket);
    const code = makeCode();
    const room = {
      code,
      hostId: socket.id,
      players: {},
      itId: null,
      immuneUntil: 0,
      phase: 'lobby',
      phaseEnd: 0,
      map: 0,
      time: 60,
      customMap: null,
    };
    rooms[code] = room;
    joinRoom(socket, room);
  });

  socket.on('joinLobby', (raw) => {
    const code = String(raw || '').trim().toUpperCase();
    const room = rooms[code];
    if (!room) return socket.emit('lobbyError', 'No lobby with that code.');
    if (socket.roomCode === code) return;
    if (room.phase !== 'lobby') {
      return socket.emit('lobbyError', 'That game is in progress. Try again in a moment.');
    }
    if (Object.keys(room.players).length >= MAX_PLAYERS) {
      return socket.emit('lobbyError', 'That lobby is full.');
    }
    removePlayer(socket);
    joinRoom(socket, room);
  });

  // Host picks a built-in map and/or a time. Picking a built-in map removes the custom map.
  socket.on('setOptions', (opts) => {
    const room = rooms[socket.roomCode];
    if (!room || room.hostId !== socket.id || room.phase !== 'lobby') return;
    if (opts && opts.map !== undefined) {
      const map = Number(opts.map);
      if (Number.isInteger(map) && map >= 0 && map < GAME_DATA.maps.length) {
        room.map = map;
        room.customMap = null;
      }
    }
    if (opts && opts.time !== undefined) {
      const time = Number(opts.time);
      if (GAME_DATA.times.includes(time)) room.time = time;
    }
    emitLobby(room);
  });

  // A map sent from the editor page (editor.html), by lobby code
  socket.on('uploadMap', (data) => {
    const reply = (ok, msg) => socket.emit('mapResult', { ok, msg });
    const now = Date.now();
    if (socket.lastUpload && now - socket.lastUpload < 1000) return reply(false, 'Slow down a little.');
    socket.lastUpload = now;

    const code = String((data && data.code) || '').trim().toUpperCase();
    const room = rooms[code];
    if (!room) return reply(false, 'No lobby with that code.');
    if (room.phase !== 'lobby') return reply(false, 'That game is in progress. Try again when the lobby is back.');
    const map = cleanMap(data);
    if (!map) return reply(false, 'That map is not valid (1 to 40 platforms, up to 20 slopes, 10 pads, 4 portal pairs).');

    room.customMap = map;
    emitLobby(room);
    reply(true, 'Sent! The lobby will use "' + map.name + '" in the next round.');
  });

  socket.on('startGame', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.hostId !== socket.id || room.phase !== 'lobby') return;
    if (Object.keys(room.players).length < MIN_PLAYERS) return;
    startRound(room);
  });

  // Pick a colour while waiting in the lobby (not one another player already has)
  socket.on('setSkin', (n) => {
    const room = rooms[socket.roomCode];
    if (!room || !room.players[socket.id] || room.phase !== 'lobby') return;
    const skin = Number(n);
    if (!Number.isInteger(skin) || skin < 0 || skin >= SKIN_COUNT) return;
    for (const id in room.players) if (id !== socket.id && room.players[id].skin === skin) return;
    room.players[socket.id].skin = skin;
    emitLobby(room);
  });

  // Host presses PLAY AGAIN on the results screen
  socket.on('restartGame', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.hostId !== socket.id || room.phase !== 'results') return;
    if (Object.keys(room.players).length < MIN_PLAYERS) return;
    startRound(room);
  });

  // A player shows an emote above their head. Everyone in the lobby gets it.
  socket.on('emote', (n) => {
    const room = rooms[socket.roomCode];
    if (!room || !room.players[socket.id] || room.phase === 'lobby') return;
    const e = Number(n);
    if (!Number.isInteger(e) || e < 0 || e >= EMOTE_COUNT) return;
    const now = Date.now();
    if (socket.lastEmote && now - socket.lastEmote < EMOTE_GAP) return;
    socket.lastEmote = now;
    io.to(room.code).emit('emote', { id: socket.id, e });
  });

  socket.on('leaveLobby', () => removePlayer(socket));
  socket.on('pingCheck', (cb) => { if (typeof cb === 'function') cb(); });

  socket.on('move', (pos) => {
    const room = rooms[socket.roomCode];
    if (!room || !room.players[socket.id]) return;
    // Ignore broken messages (they used to be able to crash the server)
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return;
    const x = Math.max(0, Math.min(GAME_DATA.width, pos.x));
    const y = Math.max(-GAME_DATA.skyHeight - 200, Math.min(GAME_DATA.height + 200, pos.y));
    room.players[socket.id].x = x;
    room.players[socket.id].y = y;
    socket.to(room.code).emit('playerMoved', { id: socket.id, x, y });
    checkTag(room);
  });

  socket.on('disconnect', () => removePlayer(socket));
});

// On your laptop this is port 3000. On alwaysdata, the host tells us the
// port (and sometimes the address) to use through environment variables.
const PORT = process.env.ALWAYSDATA_HTTPD_PORT || process.env.PORT || 3000;
const HOST = process.env.ALWAYSDATA_HTTPD_IP || process.env.IP;

if (HOST) {
  server.listen(PORT, HOST, () => console.log('Server running on ' + HOST + ':' + PORT));
} else {
  server.listen(PORT, () => console.log('Server running on port ' + PORT));
}