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
const RESULTS_TIME = 6000;   // ms to show results
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;
const SKIN_COUNT = 8;        // number of colors in ninja.png
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// Every lobby is a "room": { code, hostId, players, itId, immuneUntil, phase, phaseEnd, map, time }
// phase: 'lobby' | 'playing' | 'results'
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
  return { x: 80 + Math.random() * 640, y: 540 };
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
    time: room.time,
    phase: room.phase,
    players,
  };
}

function emitLobby(room) {
  io.to(room.code).emit('lobbyUpdate', lobbyInfo(room));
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
  room.phaseEnd = Date.now() + room.time * 1000;
  for (const id in room.players) {
    const s = spawnPoint();
    room.players[id].x = s.x;
    room.players[id].y = s.y;
  }
  room.itId = randomPlayerId(room);
  room.immuneUntil = Date.now() + TAG_COOLDOWN;
  io.to(room.code).emit('roundStart', {
    map: room.map,
    players: room.players,
    itId: room.itId,
    immune: TAG_COOLDOWN,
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
        timeLeft: Math.max(0, room.phaseEnd - now),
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

  socket.on('setOptions', (opts) => {
    const room = rooms[socket.roomCode];
    if (!room || room.hostId !== socket.id || room.phase !== 'lobby') return;
    const map = Number(opts && opts.map);
    const time = Number(opts && opts.time);
    if (Number.isInteger(map) && map >= 0 && map < GAME_DATA.maps.length) room.map = map;
    if (GAME_DATA.times.includes(time)) room.time = time;
    emitLobby(room);
  });

  socket.on('startGame', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.hostId !== socket.id || room.phase !== 'lobby') return;
    if (Object.keys(room.players).length < MIN_PLAYERS) return;
    startRound(room);
  });

  socket.on('leaveLobby', () => removePlayer(socket));

  socket.on('move', (pos) => {
    const room = rooms[socket.roomCode];
    if (!room || !room.players[socket.id]) return;
    room.players[socket.id].x = pos.x;
    room.players[socket.id].y = pos.y;
    socket.to(room.code).emit('playerMoved', { id: socket.id, x: pos.x, y: pos.y });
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