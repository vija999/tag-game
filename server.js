const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const PLAYER_SIZE = 34;
const TAG_COOLDOWN = 500;    // ms of immunity after a tag
const ROUND_TIME = 60000;    // ms per round
const RESULTS_TIME = 6000;   // ms to show results
const MIN_PLAYERS = 2;
const SKIN_COUNT = 8;        // number of colors in ninja.png

const players = {};
let playerCounter = 0;
let itId = null;
let immuneUntil = 0;
let phase = 'waiting';       // 'waiting' | 'playing' | 'results'
let phaseEnd = 0;

function spawnPoint() {
  return { x: 100 + Math.random() * 600, y: 500 };
}

function freeSkin() {
  const used = Object.values(players).map((p) => p.skin);
  for (let i = 0; i < SKIN_COUNT; i++) if (!used.includes(i)) return i;
  return Math.floor(Math.random() * SKIN_COUNT);
}

function pickNewIt() {
  const ids = Object.keys(players);
  itId = ids.length ? ids[Math.floor(Math.random() * ids.length)] : null;
  immuneUntil = Date.now() + TAG_COOLDOWN;
  io.emit('itChanged', { itId, immune: TAG_COOLDOWN });
}

function goWaiting() {
  phase = 'waiting';
  itId = null;
  io.emit('itChanged', { itId: null, immune: 0 });
}

function startRound() {
  phase = 'playing';
  phaseEnd = Date.now() + ROUND_TIME;
  const spawns = {};
  for (const id in players) {
    const s = spawnPoint();
    players[id].x = s.x;
    players[id].y = s.y;
    spawns[id] = s;
  }
  io.emit('respawn', spawns);
  pickNewIt();
}

function endRound() {
  phase = 'results';
  phaseEnd = Date.now() + RESULTS_TIME;
  // Whoever is "it" when time runs out loses; everyone else wins
  const loser = itId && players[itId]
    ? { id: itId, name: players[itId].name }
    : null;
  itId = null;
  io.emit('itChanged', { itId: null, immune: 0 });
  io.emit('roundOver', { loser });
}

function checkTag() {
  if (phase !== 'playing') return;
  if (!itId || !players[itId]) return;
  const now = Date.now();
  if (now < immuneUntil) return;

  const it = players[itId];
  for (const id in players) {
    if (id === itId) continue;
    const p = players[id];
    if (
      Math.abs(p.x - it.x) < PLAYER_SIZE &&
      Math.abs(p.y - it.y) < PLAYER_SIZE
    ) {
      itId = id;
      immuneUntil = now + TAG_COOLDOWN;
      io.emit('itChanged', { itId, immune: TAG_COOLDOWN });
      return;
    }
  }
}

// Game loop: runs 5 times per second
setInterval(() => {
  const now = Date.now();
  const count = Object.keys(players).length;

  if (phase === 'waiting') {
    if (count >= MIN_PLAYERS) startRound();
  } else if (phase === 'playing') {
    if (count < MIN_PLAYERS) goWaiting();
    else if (now >= phaseEnd) endRound();
  } else if (phase === 'results') {
    if (now >= phaseEnd) {
      if (count >= MIN_PLAYERS) startRound();
      else goWaiting();
    }
  }

  io.emit('state', {
    phase,
    timeLeft: phase === 'waiting' ? 0 : Math.max(0, phaseEnd - now),
  });
}, 200);

io.on('connection', (socket) => {
  socket.on('ready', () => {
    const s = spawnPoint();
    players[socket.id] = {
      x: s.x,
      y: s.y,
      skin: freeSkin(),
      name: 'Player ' + ++playerCounter,
    };
    socket.emit('currentPlayers', players);
    socket.broadcast.emit('playerJoined', { id: socket.id, ...players[socket.id] });

    if (itId) {
      socket.emit('itChanged', {
        itId,
        immune: Math.max(0, immuneUntil - Date.now()),
      });
    }
  });

  socket.on('move', (pos) => {
    if (!players[socket.id]) return;
    players[socket.id].x = pos.x;
    players[socket.id].y = pos.y;
    socket.broadcast.emit('playerMoved', { id: socket.id, x: pos.x, y: pos.y });
    checkTag();
  });

  socket.on('disconnect', () => {
    delete players[socket.id];
    io.emit('playerLeft', socket.id);
    if (socket.id === itId) {
      if (phase === 'playing' && Object.keys(players).length) pickNewIt();
      else itId = null;
    }
  });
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