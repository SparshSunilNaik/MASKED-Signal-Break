// HTTP + Socket.IO host for MASKED: Signal Break.
const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { Game } = require('./game');
const { GAME_CONFIG } = require('../shared/constants');

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new Error('PORT must be an integer between 0 and 65535');
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 16 * 1024, pingInterval: 5000, pingTimeout: 8000 });
// SB_DEBUG_ROLES="Alice=corrupted,Bob=awakened" forces roles for local testing only.
// "awakened" means Corrupted and already aware of it.
function parseDebugRoles(value) {
  if (!value) return null;
  const roles = {};
  value.split(',').forEach(pair => {
    const [name, role] = pair.split('=').map(part => (part || '').trim());
    if (name && role) roles[name] = role;
  });
  return Object.keys(roles).length ? roles : null;
}
const debugRoles = parseDebugRoles(process.env.SB_DEBUG_ROLES);
if (debugRoles) console.warn('SB_DEBUG_ROLES is set — roles are not random. Do not use for real matches.');
const game = new Game({ debugRoles });

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.get('/healthz', (req, res) => {
  res.json({
    status: 'ok',
    phase: game.phase,
    players: game.connectedPlayers().length,
    uptime: Math.floor(process.uptime()),
  });
});

// QR code for the address players should open. Only ever encodes this server's own
// LAN address, never a caller-supplied string.
app.get('/join-qr.svg', async (req, res) => {
  const url = game.joinUrls[0];
  if (!url) {
    res.status(404).end();
    return;
  }
  try {
    const svg = await QRCode.toString(url, {
      type: 'svg',
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#10294a', light: '#eaf1f7' },
    });
    res.type('image/svg+xml').set('Cache-Control', 'no-cache').send(svg);
  } catch (error) {
    res.status(500).end();
  }
});

const root = path.join(__dirname, '..');
app.use(express.static(path.join(root, 'client')));
app.use('/shared', express.static(path.join(root, 'shared')));
// Webfonts are bundled through npm so the game works on an offline LAN.
app.use('/fonts', express.static(path.join(root, 'node_modules', '@fontsource'), { maxAge: '7d' }));
// Old bookmarks from the previous two-page client.
app.get(['/lobby.html'], (req, res) => res.redirect('/'));

function lanAddresses(port) {
  const urls = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) urls.push(`http://${net.address}:${port}`);
    }
  }
  // Home/office Wi-Fi ranges first; VPN or virtual adapters (e.g. 100.x, 172.x) last.
  const rank = url => (url.includes('//192.168.') ? 0 : url.includes('//10.') ? 1 : /\/\/172\.(1[6-9]|2\d|3[01])\./.test(url) ? 2 : 3);
  return urls.sort((a, b) => rank(a) - rank(b));
}

// ---------------------------------------------------------------------------
// Socket handling

const RATE_LIMIT = { perSecond: 60, burst: 90 };

function allow(socket) {
  const now = Date.now();
  const bucket = socket.data.bucket || { tokens: RATE_LIMIT.burst, at: now };
  bucket.tokens = Math.min(RATE_LIMIT.burst, bucket.tokens + ((now - bucket.at) / 1000) * RATE_LIMIT.perSecond);
  bucket.at = now;
  socket.data.bucket = bucket;
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}

/** Register a command handler that replies through the Socket.IO ack callback. */
function command(socket, name, handler) {
  socket.on(name, (payload, ack) => {
    if (!allow(socket)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Slow down.' });
      return;
    }
    let result;
    try {
      result = handler(payload && typeof payload === 'object' ? payload : {}) || { ok: true };
    } catch (error) {
      console.error(`Command ${name} failed`, error);
      result = { ok: false, error: 'Server error.' };
    }
    if (typeof ack === 'function') ack(result);
    flush();
  });
}

io.on('connection', socket => {
  command(socket, 'join', data => {
    const result = game.join(socket.id, data);
    if (!result.ok) return result;
    return { ok: true, token: result.token, playerId: result.player.id };
  });

  command(socket, 'resume', data => {
    const result = game.resume(socket.id, data.token);
    if (!result.ok) return result;
    return { ok: true, playerId: result.player.id };
  });

  command(socket, 'leave', () => game.leave(socket.id));
  command(socket, 'profile', data => game.setProfile(socket.id, data));
  command(socket, 'settings', data => game.updateSettings(socket.id, data));
  command(socket, 'kick', data => game.kick(socket.id, data.playerId));
  command(socket, 'start', () => game.start(socket.id));
  command(socket, 'abort', () => game.abort(socket.id));
  command(socket, 'returnToLobby', () => game.returnToLobby(socket.id));

  // Movement is high-frequency and fire-and-forget.
  socket.on('move', data => {
    if (!allow(socket)) return;
    game.move(socket.id, data);
  });

  command(socket, 'startTask', data => game.startTask(socket.id, data.taskId));
  command(socket, 'completeTask', data => game.completeTask(socket.id, data.taskId));
  command(socket, 'startHeal', () => game.startHeal(socket.id));
  command(socket, 'readLog', () => game.readLog(socket.id));
  command(socket, 'completeHeal', () => game.completeHeal(socket.id));
  command(socket, 'report', data => game.report(socket.id, data.bodyId));
  command(socket, 'emergency', () => game.emergency(socket.id));
  command(socket, 'vote', data => game.vote(socket.id, data.targetId));
  command(socket, 'sabotage', data => game.sabotageAction(socket.id, data.type, data.room));
  command(socket, 'startFix', data => game.startFix(socket.id, data.fixId));
  command(socket, 'completeFix', data => game.completeFix(socket.id, data.fixId));
  command(socket, 'holdReactor', data => game.holdReactor(socket.id, data.fixId, Boolean(data.holding)));
  command(socket, 'vent', data => game.vent(socket.id, data.action, data.ventId));

  socket.on('disconnect', () => {
    game.disconnect(socket.id);
    flush();
  });
});

// ---------------------------------------------------------------------------
// Broadcasting

function flush() {
  for (const event of game.takeEvents()) {
    if (event.socketIds) {
      event.socketIds.forEach(id => io.to(id).emit(event.type, event.data));
    } else if (event.to) {
      event.to.forEach(playerId => {
        const player = game.players.get(playerId);
        if (player && player.socketId) io.to(player.socketId).emit(event.type, event.data);
      });
    } else {
      io.emit(event.type, event.data);
    }
  }
}

function broadcastState() {
  for (const player of game.players.values()) {
    if (!player.connected || !player.socketId) continue;
    const socket = io.sockets.sockets.get(player.socketId);
    if (socket) socket.volatile.emit('state', game.stateFor(player.id));
  }
}

let tickCount = 0;
const TICK_MS = 1000 / GAME_CONFIG.SERVER_TICK_RATE;
const loop = setInterval(() => {
  tickCount += 1;
  game.tick();
  flush();
  // Lobby/end screens change rarely; matches need full-rate updates.
  const calm = game.phase === 'lobby' || game.phase === 'ended';
  if (!calm || tickCount % 4 === 0) broadcastState();
}, TICK_MS);

const shutdown = signal => {
  console.log(`Received ${signal}; shutting down server`);
  clearInterval(loop);
  io.close(() => server.close(() => process.exit(0)));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

server.listen(PORT, () => {
  const address = server.address();
  const port = address && typeof address === 'object' ? address.port : PORT;
  game.joinUrls = lanAddresses(port);
  const line = '='.repeat(60);
  console.log(line);
  console.log('MASKED: Signal Break — LAN server');
  console.log(line);
  console.log(`Server running on port ${port}`);
  console.log('');
  console.log('Players on the same Wi-Fi can join at:');
  if (game.joinUrls.length) game.joinUrls.forEach(url => console.log(`  ${url}`));
  else console.log(`  http://[THIS_COMPUTER_IP]:${port}`);
  console.log(`  (this computer: http://localhost:${port})`);
  console.log(line);
});
