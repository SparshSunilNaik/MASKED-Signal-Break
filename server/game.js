// Authoritative match logic for MASKED: Signal Break.
// The Game class is transport-agnostic: server.js feeds it commands and ticks,
// then drains `game.takeEvents()` to forward one-off events over Socket.IO.
const crypto = require('crypto');
const { GAME_CONFIG: C, SETTINGS_SCHEMA, ROLES, COLORS, MASKS, SABOTAGES } = require('../shared/constants');
const MAP = require('../shared/map');

const T = MAP.TILE;
const BASE_VISION_TILES = 6.5;

function defaultSettings() {
  const settings = {};
  for (const [key, spec] of Object.entries(SETTINGS_SCHEMA)) settings[key] = spec.default;
  return settings;
}

function shuffle(list, random) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

class Game {
  constructor({ clock = Date.now, random = Math.random, debugRoles = null } = {}) {
    this.clock = clock;
    // Development aid: { playerName: role } forced at match start (see SB_DEBUG_ROLES).
    this.debugRoles = debugRoles;
    this.random = random;
    this.players = new Map(); // playerId -> player
    this.sessions = new Map(); // token -> playerId
    this.sockets = new Map(); // socketId -> playerId
    this.hostId = null;
    this.settings = defaultSettings();
    this.events = [];
    this.joinUrls = [];
    this.resetMatch();
    this.phase = 'lobby';
  }

  // ---------------------------------------------------------------------------
  // Helpers
  now() {
    return this.clock();
  }

  ok(extra) {
    return Object.assign({ ok: true }, extra);
  }

  fail(error) {
    return { ok: false, error };
  }

  emit(type, data = {}, to = null) {
    this.events.push({ type, data, to });
  }

  takeEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  playerBySocket(socketId) {
    const id = this.sockets.get(socketId);
    return id ? this.players.get(id) : null;
  }

  connectedPlayers() {
    return [...this.players.values()].filter(p => p.connected);
  }

  alivePlayers() {
    return [...this.players.values()].filter(p => p.alive);
  }

  resetMatch() {
    this.bodies = [];
    this.sabotage = null;
    this.sabotageReadyAt = 0;
    this.meeting = null;
    this.result = null;
    this.roundStartedAt = 0;
    this.phaseEndsAt = 0;
    this.matchStartedAt = 0;
    this.timeline = [];
    this.nextFaultAt = 0;
    this.charges = new Map(); // stationId -> { sourceId, storedAt }
    this.evidence = []; // anonymous signal log readable at the Comms console
    this.sealedDoors = null; // { roomId, until, tiles }
    this.doorsReadyAt = 0;
    MAP.setSealed([]);
  }

  /** Add a nameless line to the Comms signal log. */
  record(kind, point) {
    if (!this.matchStartedAt) return;
    const room = MAP.roomAtPx(point.x, point.y);
    this.evidence.push({ t: Math.round((this.now() - this.matchStartedAt) / 1000), kind, room: room ? room.name : 'a corridor' });
    if (this.evidence.length > 60) this.evidence.shift();
  }

  /**
   * Record what really happened. The timeline is only revealed on the end screen,
   * so it can name names. `kind` lets the client style each line.
   */
  log(text, kind = 'event') {
    if (!this.matchStartedAt) return;
    this.timeline.push({ t: Math.round((this.now() - this.matchStartedAt) / 1000), text, kind });
    if (this.timeline.length > 200) this.timeline.shift();
  }

  // ---------------------------------------------------------------------------
  // Lobby & sessions

  join(socketId, { name, color, mask } = {}) {
    // Joining mid-match makes you a spectator until the host returns to the lobby.
    this.cleanupDisconnected();
    if (this.players.size >= C.MAX_PLAYERS) return this.fail('The station is full (12 crew max).');
    const cleanName =
      typeof name === 'string'
        ? name
            // eslint-disable-next-line no-control-regex -- stripping control characters from names is the point
            .replace(/[\u0000-\u001f<>]/g, '')
            .trim()
            .slice(0, C.MAX_PLAYER_NAME_LENGTH)
        : '';
    if (!cleanName) return this.fail('Pick a callsign first.');
    if ([...this.players.values()].some(p => p.name.toLowerCase() === cleanName.toLowerCase())) {
      return this.fail('That callsign is taken.');
    }
    if (this.sockets.has(socketId)) return this.fail('Already joined.');

    const id = crypto.randomBytes(6).toString('hex');
    const token = crypto.randomBytes(24).toString('hex');
    const player = {
      id,
      token,
      socketId,
      name: cleanName,
      color: this.pickColor(color),
      mask: Number.isInteger(mask) && mask >= 0 && mask < MASKS.length ? mask : Math.floor(this.random() * MASKS.length),
      connected: true,
      disconnectedAt: 0,
      joinedAt: this.now(),
    };
    this.resetPlayerForLobby(player);
    if (this.phase !== 'lobby') {
      player.spectator = true;
      player.alive = false;
      player.x = MAP.SPAWN_CENTER.x * T;
      player.y = (MAP.SPAWN_CENTER.y + 3) * T;
    }
    this.players.set(id, player);
    this.sessions.set(token, id);
    this.sockets.set(socketId, id);
    if (!this.hostId || !this.players.has(this.hostId)) this.hostId = id;
    return this.ok({ player, token });
  }

  resume(socketId, token) {
    const id = typeof token === 'string' ? this.sessions.get(token) : null;
    const player = id && this.players.get(id);
    if (!player) return this.fail('Session expired.');
    if (player.connected && player.socketId && player.socketId !== socketId) {
      // The same browser reconnected before the old socket timed out; take over.
      this.sockets.delete(player.socketId);
    }
    player.socketId = socketId;
    player.connected = true;
    player.disconnectedAt = 0;
    this.sockets.set(socketId, id);
    return this.ok({ player });
  }

  disconnect(socketId) {
    const player = this.playerBySocket(socketId);
    this.sockets.delete(socketId);
    if (!player || player.socketId !== socketId) return;
    player.connected = false;
    player.disconnectedAt = this.now();
    player.socketId = null;
    if (player.reactorHold) this.releaseReactor(player);
  }

  /** Leave voluntarily (lobby "leave" button). */
  leave(socketId) {
    const player = this.playerBySocket(socketId);
    if (!player) return;
    if (this.phase === 'lobby' || this.phase === 'ended') {
      this.removePlayer(player);
    } else {
      this.disconnect(socketId);
      player.disconnectedAt = this.now() - C.RECONNECT_GRACE_PERIOD; // expire on next tick
    }
    this.sockets.delete(socketId);
  }

  removePlayer(player) {
    this.players.delete(player.id);
    this.sessions.delete(player.token);
    if (player.socketId) this.sockets.delete(player.socketId);
    if (this.hostId === player.id) this.pickNewHost();
  }

  pickNewHost() {
    const candidates = this.connectedPlayers().sort((a, b) => a.joinedAt - b.joinedAt);
    this.hostId = candidates.length ? candidates[0].id : [...this.players.keys()][0] || null;
  }

  cleanupDisconnected() {
    const now = this.now();
    for (const player of [...this.players.values()]) {
      if (player.connected) continue;
      const inLobby = this.phase === 'lobby' || this.phase === 'ended';
      const grace = inLobby ? C.LOBBY_RECONNECT_GRACE : C.RECONNECT_GRACE_PERIOD;
      if (now - player.disconnectedAt < grace) continue;
      if (inLobby) {
        this.removePlayer(player);
      } else if (player.alive) {
        // Abandoned mid-match: they quietly drop out of the round.
        player.alive = false;
        player.deathPublic = true;
        player.left = true;
        this.log(`${player.name} lost connection`);
        if (player.reactorHold) this.releaseReactor(player);
        this.checkWin();
      }
    }
    const host = this.players.get(this.hostId);
    if (!host || (!host.connected && now - host.disconnectedAt > 5000)) this.pickNewHost();
  }

  pickColor(requested) {
    const taken = new Set([...this.players.values()].map(p => p.color));
    if (COLORS.some(c => c.id === requested) && !taken.has(requested)) return requested;
    const free = COLORS.find(c => !taken.has(c.id));
    return free ? free.id : COLORS[0].id;
  }

  setProfile(socketId, { color, mask } = {}) {
    const player = this.playerBySocket(socketId);
    if (!player) return this.fail('Not in the lobby.');
    if (this.phase !== 'lobby' && this.phase !== 'ended') return this.fail('You can only change your look between matches.');
    if (color !== undefined) {
      if (!COLORS.some(c => c.id === color)) return this.fail('Unknown colour.');
      const owner = [...this.players.values()].find(p => p.color === color);
      if (owner && owner !== player) return this.fail(`${owner.name} is wearing that colour.`);
      player.color = color;
    }
    if (mask !== undefined) {
      if (!Number.isInteger(mask) || mask < 0 || mask >= MASKS.length) return this.fail('Unknown mask.');
      player.mask = mask;
    }
    return this.ok();
  }

  updateSettings(socketId, patch) {
    const player = this.playerBySocket(socketId);
    if (!player || player.id !== this.hostId) return this.fail('Only the host can change settings.');
    if (this.phase !== 'lobby') return this.fail('Settings are locked during a match.');
    if (!patch || typeof patch !== 'object') return this.fail('Invalid settings.');
    for (const [key, value] of Object.entries(patch)) {
      const spec = SETTINGS_SCHEMA[key];
      if (!spec) continue;
      if (spec.type === 'bool') {
        this.settings[key] = Boolean(value);
      } else if (typeof value === 'number' && Number.isFinite(value)) {
        const stepped = Math.round((value - spec.min) / spec.step) * spec.step + spec.min;
        this.settings[key] = Math.min(spec.max, Math.max(spec.min, Number(stepped.toFixed(2))));
      }
    }
    return this.ok();
  }

  kick(socketId, targetId) {
    const host = this.playerBySocket(socketId);
    if (!host || host.id !== this.hostId) return this.fail('Only the host can remove players.');
    if (this.phase !== 'lobby') return this.fail('You can only remove players in the lobby.');
    const target = this.players.get(targetId);
    if (!target || target === host) return this.fail('Unknown player.');
    const targetSocket = target.socketId;
    this.removePlayer(target);
    if (targetSocket) this.events.push({ type: 'kicked', data: {}, to: null, socketIds: [targetSocket] });
    return this.ok();
  }

  resetPlayerForLobby(player) {
    Object.assign(player, {
      role: null,
      alive: true,
      deathPublic: false,
      spectator: false, // joined mid-match: watches until the next round
      left: false,
      x: 0,
      y: 0,
      facing: 1,
      moving: false,
      lastMoveAt: 0,
      inVent: false,
      ventId: null,
      lastVentAt: 0,
      tasks: [],
      activeTask: null,
      activeFix: null,
      reactorHold: null,
      awakened: false, // a Corrupted player who has learned the truth
      signal: C.SIGNAL_MAX,
      healReadyAt: 0,
      activeHeal: null,
      emergencyLeft: 0,
      votedFor: undefined,
      shocksCaused: 0,
      tasksDone: 0,
    });
  }

  // ---------------------------------------------------------------------------
  // Match flow

  corruptedCountFor(playerCount) {
    const maxAllowed = Math.max(1, Math.floor((playerCount - 1) / 2));
    return Math.min(this.settings.corrupted, maxAllowed);
  }

  start(socketId) {
    const player = this.playerBySocket(socketId);
    if (!player || player.id !== this.hostId) return this.fail('Only the host can launch the match.');
    if (this.phase !== 'lobby') return this.fail('A match is already running.');
    this.cleanupDisconnected();
    const roster = [...this.players.values()];
    if (roster.length < C.MIN_PLAYERS) return this.fail(`Need at least ${C.MIN_PLAYERS} crew to launch.`);

    this.resetMatch();
    const order = shuffle(roster, this.random);
    const corrupted = this.corruptedCountFor(roster.length);
    if (this.debugRoles) {
      // Move forced players to the front of the order so they take the forced role's slot.
      const want = Object.entries(this.debugRoles);
      order.sort((a, b) => {
        const ra = want.find(([n]) => n.toLowerCase() === a.name.toLowerCase());
        const rb = want.find(([n]) => n.toLowerCase() === b.name.toLowerCase());
        const rank = r => (!r ? 1 : r[1] === ROLES.CORRUPTED || r[1] === 'awakened' ? 0 : 2);
        return rank(ra) - rank(rb);
      });
    }
    order.forEach((p, i) => {
      this.resetPlayerForLobby(p);
      p.role = i < corrupted ? ROLES.CORRUPTED : ROLES.CREW;
      // Debug only: "Name=awakened" starts a Corrupted player already aware.
      if (this.debugRoles && p.role === ROLES.CORRUPTED) {
        const forced = Object.entries(this.debugRoles).find(([n]) => n.toLowerCase() === p.name.toLowerCase());
        if (forced && forced[1] === 'awakened') p.awakened = true;
      }
    });

    // Tasks: everyone gets an identical-looking list. Nobody can tell from it who is Corrupted.
    roster.forEach(p => {
      const stations = shuffle(MAP.STATIONS, this.random).slice(0, this.settings.tasksPerPlayer);
      p.tasks = stations.map((s, index) => ({
        id: `${p.id}-${index}`,
        stationId: s.id,
        done: false,
      }));
    });

    this.placeAtSpawn();
    const now = this.now();
    this.matchStartedAt = now;
    roster.forEach(p => {
      p.emergencyLeft = this.settings.emergencyMeetings;
    });
    this.scheduleFault(now + (C.ROLE_REVEAL_TIME + C.FIRST_FAULT_DELAY) * 1000);
    this.sabotageReadyAt = now + (C.ROLE_REVEAL_TIME + 15) * 1000;
    this.phase = 'intro';
    this.phaseEndsAt = now + C.ROLE_REVEAL_TIME * 1000;
    this.log('Match started');
    return this.ok();
  }

  placeAtSpawn() {
    const living = [...this.players.values()].filter(p => !p.spectator);
    const points = MAP.spawnPoints(living.length);
    living.forEach((p, i) => {
      p.x = points[i].x;
      p.y = points[i].y;
      p.facing = p.x < MAP.SPAWN_CENTER.x * T ? 1 : -1;
      p.moving = false;
      p.inVent = false;
      p.ventId = null;
      p.activeTask = null;
      p.activeFix = null;
      p.activeHeal = null;
      p.reactorHold = null;
      p.lastMoveAt = 0;
    });
  }

  returnToLobby(socketId) {
    const player = this.playerBySocket(socketId);
    if (!player || player.id !== this.hostId) return this.fail('Only the host can do that.');
    if (this.phase !== 'ended') return this.fail('The match is still running.');
    this.phase = 'lobby';
    this.resetMatch();
    for (const p of [...this.players.values()]) {
      if (!p.connected) this.removePlayer(p);
      else this.resetPlayerForLobby(p);
    }
    if (!this.players.has(this.hostId)) this.pickNewHost();
    return this.ok();
  }

  /** Host-only escape hatch to stop a match early. */
  abort(socketId) {
    const player = this.playerBySocket(socketId);
    if (!player || player.id !== this.hostId) return this.fail('Only the host can end the match.');
    if (this.phase === 'lobby' || this.phase === 'ended') return this.fail('No match is running.');
    this.endMatch('none', 'aborted');
    return this.ok();
  }

  tick() {
    const now = this.now();
    this.cleanupDisconnected();
    if (this.phase === 'intro' && now >= this.phaseEndsAt) {
      this.phase = 'playing';
      this.roundStartedAt = now;
    }
    if (this.phase === 'playing') {
      this.tickSabotage(now);
      this.tickFaults(now);
      this.tickCharges();
      this.tickDoors(now);
    }
    if (this.phase === 'meeting') this.tickMeeting(now);
  }

  // ---------------------------------------------------------------------------
  // Movement

  speed() {
    return C.BASE_SPEED * this.settings.playerSpeed;
  }

  move(socketId, data) {
    const p = this.playerBySocket(socketId);
    if (!p || !data) return;
    if (this.phase !== 'playing' || p.inVent) return;
    const x = Number(data.x);
    const y = Number(data.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = this.now();
    const elapsed = Math.min(600, Math.max(45, now - (p.lastMoveAt || now - 100)));
    const maxStep = this.speed() * (elapsed / 1000) * 1.45 + 14;
    const step = Math.hypot(x - p.x, y - p.y);
    const valid = step <= maxStep && (p.alive ? MAP.circleFits(x, y, C.PLAYER_RADIUS - 2) : this.inBounds(x, y));
    if (!valid) {
      this.emit('correction', { x: p.x, y: p.y }, [p.id]);
      p.lastMoveAt = now;
      return;
    }
    if (step > 0.5) p.facing = x > p.x ? 1 : x < p.x ? -1 : p.facing;
    p.x = x;
    p.y = y;
    p.moving = Boolean(data.moving);
    p.lastMoveAt = now;
    if (step > 1 && p.activeTask) p.activeTask = null;
  }

  inBounds(x, y) {
    return x > 0 && y > 0 && x < MAP.WIDTH * T && y < MAP.HEIGHT * T;
  }

  withinTiles(p, point, rangeTiles) {
    return Math.hypot(p.x - point.x * T, p.y - point.y * T) <= rangeTiles * T;
  }

  // ---------------------------------------------------------------------------
  // Tasks

  startTask(socketId, taskId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing') return this.fail('No active match.');
    if (p.inVent) return this.fail('You are inside a conduit.');
    const task = p.tasks.find(t => t.id === taskId);
    if (!task) return this.fail('Unknown task.');
    if (task.done) return this.fail('Already done.');
    const station = MAP.stationById[task.stationId];
    if (!this.withinTiles(p, station, C.USE_RANGE + 0.3)) return this.fail('Move closer to the panel.');
    p.activeTask = { taskId, startedAt: this.now() };
    return this.ok();
  }

  completeTask(socketId, taskId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing') return this.fail('No active match.');
    const task = p.tasks.find(t => t.id === taskId);
    if (!task || task.done) return this.fail('Task cannot be completed.');
    if (!p.activeTask || p.activeTask.taskId !== taskId) return this.fail('Open the panel first.');
    if (this.now() - p.activeTask.startedAt < C.MIN_TASK_DURATION) return this.fail('Too fast — finish the panel properly.');
    const station = MAP.stationById[task.stationId];
    if (!this.withinTiles(p, station, C.USE_RANGE + 0.6)) return this.fail('You walked away from the panel.');
    task.done = true;
    p.tasksDone += 1;
    p.activeTask = null;
    this.record('repair', this.panelPoint(station));
    // Everyone nearby sees the panel flash, whoever finished it and whatever it did.
    this.emit('panelFlash', { stationId: station.id }, this.nearbyIds({ x: station.x * T, y: station.y * T }, 8));
    if (p.role === ROLES.CORRUPTED && p.alive) {
      // The repair backfires. The surge reaches the nearest living player within range
      // of the panel; with nobody close, the panel holds the charge for the next visitor.
      const point = this.panelPoint(station);
      const victim = this.nearestVictim(p, point, C.SHOCK_RANGE * T);
      if (victim) {
        this.discharge(p, victim, station, false);
      } else {
        this.charges.set(station.id, { sourceId: p.id, storedAt: this.now() });
        this.log(`${p.name} repaired ${station.name}. Nobody was near, so the panel stored the charge.`, 'charge');
      }
    } else {
      this.log(`${p.name} repaired ${station.name}`, 'repair');
    }
    this.checkWin();
    return this.ok();
  }

  /** Where a player stands to use a wall panel. */
  panelPoint(station) {
    return { x: station.x * T, y: (station.y + 0.6) * T };
  }

  nearestVictim(source, point, maxDist) {
    let best = null;
    let bestDist = maxDist;
    for (const q of this.players.values()) {
      if (q === source || !q.alive || q.inVent) continue;
      const d = dist(point, q);
      if (d <= bestDist) {
        best = q;
        bestDist = d;
      }
    }
    return best;
  }

  /** A Corrupted repair's surge lands on someone, either at once or later from a charged panel. */
  discharge(source, victim, station, delayed) {
    source.shocksCaused += 1;
    this.shock(victim, source, station, delayed);
    // In hard mode the Corrupted are never told; they have to work it out themselves.
    if (!source.awakened && this.settings.tellCorrupted) {
      source.awakened = true;
      this.emit('awakened', { victimName: victim.name, victimColor: victim.color, stationName: station.name, delayed }, [source.id]);
      this.log(`${source.name} found out they were Corrupted`, 'awaken');
    }
  }

  /** Charged panels go off when anyone but the person who charged them comes close. */
  tickCharges() {
    for (const [stationId, charge] of this.charges) {
      const station = MAP.stationById[stationId];
      const source = this.players.get(charge.sourceId);
      if (!source) {
        this.charges.delete(stationId);
        continue;
      }
      const point = this.panelPoint(station);
      const victim = this.nearestVictim(source, point, C.CHARGE_TRIGGER_RANGE * T);
      if (!victim) continue;
      this.charges.delete(stationId);
      this.emit('panelFlash', { stationId }, this.nearbyIds(point, 8));
      this.discharge(source, victim, station, true);
      this.checkWin();
      if (this.phase !== 'playing') return;
    }
  }

  /**
   * Remove one signal bar. `source` is the Corrupted player, or null for a station fault.
   * Faults never finish anyone off, so every death traces back to a Corrupted repair.
   */
  shock(victim, source, station = null, delayed = false) {
    victim.signal = Math.max(source ? 0 : 1, victim.signal - 1);
    this.record('shock', victim);
    this.emit('shocked', { signal: victim.signal }, [victim.id]);
    this.emit('shockFx', { x: victim.x, y: victim.y, playerId: victim.id }, this.nearbyIds(victim, 8));
    const left = victim.signal === 1 ? '1 bar left' : `${victim.signal} bars left`;
    if (!source) this.log(`A station fault shocked ${victim.name} (${left})`, 'fault');
    else if (delayed)
      this.log(`${victim.name} walked up to ${station.name}, the panel ${source.name} had charged, and took the shock (${left})`, 'shock');
    else this.log(`${source.name} finished ${station.name} and the surge hit ${victim.name} (${left})`, 'shock');
    if (victim.signal <= 0) this.flatline(victim);
  }

  flatline(victim) {
    victim.alive = false;
    victim.activeTask = null;
    victim.activeHeal = null;
    if (victim.reactorHold) this.releaseReactor(victim);
    this.bodies.push({
      id: crypto.randomBytes(4).toString('hex'),
      victimId: victim.id,
      x: victim.x,
      y: victim.y,
      color: victim.color,
      mask: victim.mask,
      facing: victim.facing,
    });
    this.emit('flatlined', {}, [victim.id]);
    this.log(`${victim.name} flatlined`, 'death');
  }

  scheduleFault(from) {
    const gap = C.FAULT_MIN_GAP + this.random() * (C.FAULT_MAX_GAP - C.FAULT_MIN_GAP);
    this.nextFaultAt = from + gap * 1000;
  }

  /** The station is failing on its own too, which muddies who caused which shock. */
  tickFaults(now) {
    if (!this.settings.faults || !this.nextFaultAt || now < this.nextFaultAt) return;
    this.scheduleFault(now);
    const candidates = this.alivePlayers().filter(q => !q.inVent && q.signal > 1);
    if (!candidates.length) return;
    this.shock(candidates[Math.floor(this.random() * candidates.length)], null);
  }

  startHeal(socketId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing' || !p.alive || p.inVent) return this.fail('You cannot do that.');
    if (p.signal >= C.SIGNAL_MAX) return this.fail('Your signal is already full.');
    const now = this.now();
    if (now < p.healReadyAt) return this.fail(`Scanner recharging (${Math.ceil((p.healReadyAt - now) / 1000)}s).`);
    if (!this.withinTiles(p, MAP.VITALS, C.USE_RANGE + 0.3)) return this.fail('Move closer to the scanner.');
    p.activeHeal = { startedAt: now };
    return this.ok();
  }

  /** Read the Comms signal log. Jammed comms take it offline. */
  readLog(socketId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing') return this.fail('No active match.');
    if (p.spectator) return this.fail("You're watching this round.");
    if (p.inVent) return this.fail('You are inside a conduit.');
    if (!this.withinTiles(p, MAP.LOG_CONSOLE, C.USE_RANGE + 0.3)) return this.fail('Move closer to the console.');
    if (this.sabotage && this.sabotage.type === 'comms') return this.fail('Comms are jammed. The log is offline.');
    return this.ok({ entries: this.evidence.slice(-20) });
  }

  completeHeal(socketId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing' || !p.alive) return this.fail('You cannot do that.');
    if (!p.activeHeal || this.now() - p.activeHeal.startedAt < 900) return this.fail('Finish the scan.');
    if (!this.withinTiles(p, MAP.VITALS, C.USE_RANGE + 0.6)) return this.fail('You walked away from the scanner.');
    p.activeHeal = null;
    p.signal = Math.min(C.SIGNAL_MAX, p.signal + 1);
    p.healReadyAt = this.now() + C.HEAL_COOLDOWN * 1000;
    return this.ok({ signal: p.signal });
  }

  taskProgress() {
    let total = 0;
    let done = 0;
    for (const p of this.players.values()) {
      if (p.role !== ROLES.CREW) continue; // Corrupted repairs never fill the bar
      total += p.tasks.length;
      done += p.tasks.filter(t => t.done).length;
    }
    return { total, done, ratio: total ? done / total : 0 };
  }

  // ---------------------------------------------------------------------------
  // Infiltrator actions

  /** Only a Corrupted player who has seen their own repair hurt someone gets the extra kit. */
  isAwakened(p) {
    return p.role === ROLES.CORRUPTED && p.awakened && p.alive;
  }

  nearbyIds(point, rangeTiles) {
    return [...this.players.values()].filter(q => !q.alive || dist(q, point) <= rangeTiles * T).map(q => q.id);
  }

  sabotageAction(socketId, type, roomId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing') return this.fail('No active match.');
    if (!this.isAwakened(p)) return this.fail('You cannot do that.');
    if (type === 'doors') return this.sealDoors(p, roomId);
    if (!SABOTAGES[type]) return this.fail('Unknown sabotage.');
    if (this.sabotage) return this.fail('A sabotage is already active.');
    const now = this.now();
    if (now < this.sabotageReadyAt) return this.fail('Sabotage is recharging.');
    this.sabotage = {
      type,
      startedAt: now,
      endsAt: type === 'reactor' ? now + C.REACTOR_COUNTDOWN * 1000 : 0,
      holds: {},
      bothHeldFor: 0,
      lastTickAt: now,
    };
    this.sabotageReadyAt = now + C.SABOTAGE_COOLDOWN * 1000;
    this.emit('sabotage', { type });
    this.log(`${p.name} sabotaged the station: ${SABOTAGES[type].label.toLowerCase()}`, 'sabotage');
    return this.ok();
  }

  /** Shut every entrance to one room for a few seconds. Runs alongside other sabotage. */
  sealDoors(p, roomId) {
    const room = MAP.ROOMS.find(r => r.id === roomId);
    if (!room) return this.fail('Pick a room to seal.');
    const now = this.now();
    if (now < this.doorsReadyAt) return this.fail(`Doors are recharging (${Math.ceil((this.doorsReadyAt - now) / 1000)}s).`);
    // Never close a door on top of somebody: skip any tile a player is touching.
    const tiles = MAP.DOOR_TILES[roomId].filter(
      ([tx, ty]) =>
        ![...this.players.values()].some(
          q =>
            q.alive && Math.abs(q.x - (tx + 0.5) * T) < T / 2 + C.PLAYER_RADIUS && Math.abs(q.y - (ty + 0.5) * T) < T / 2 + C.PLAYER_RADIUS,
        ),
    );
    this.sealedDoors = { roomId, until: now + C.DOOR_SEAL_TIME * 1000, tiles };
    MAP.setSealed(tiles);
    this.doorsReadyAt = now + C.DOOR_COOLDOWN * 1000;
    this.emit('doorsSealed', { roomName: room.name });
    this.log(`${p.name} sealed the doors to ${room.name}`, 'sabotage');
    return this.ok();
  }

  openDoors() {
    if (!this.sealedDoors) return;
    this.sealedDoors = null;
    MAP.setSealed([]);
    this.emit('doorsOpened', {});
  }

  tickDoors(now) {
    if (this.sealedDoors && now >= this.sealedDoors.until) this.openDoors();
  }

  startFix(socketId, fixId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing' || !p.alive) return this.fail('You cannot do that.');
    const fix = MAP.fixById[fixId];
    if (!fix || !this.sabotage || this.sabotage.type !== fix.sabotage) return this.fail('Nothing to repair here.');
    if (!this.withinTiles(p, fix, C.USE_RANGE + 0.3)) return this.fail('Move closer.');
    p.activeFix = { fixId, startedAt: this.now() };
    return this.ok();
  }

  completeFix(socketId, fixId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing' || !p.alive) return this.fail('You cannot do that.');
    const fix = MAP.fixById[fixId];
    if (!fix || fix.sabotage === 'reactor') return this.fail('Invalid repair.');
    if (!this.sabotage || this.sabotage.type !== fix.sabotage) return this.fail('Already repaired.');
    if (!p.activeFix || p.activeFix.fixId !== fixId || this.now() - p.activeFix.startedAt < 900) return this.fail('Finish the repair.');
    if (!this.withinTiles(p, fix, C.USE_RANGE + 0.6)) return this.fail('Move closer.');
    p.activeFix = null;
    this.clearSabotage(p);
    return this.ok();
  }

  holdReactor(socketId, fixId, holding) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing' || !p.alive) return this.fail('You cannot do that.');
    const fix = MAP.fixById[fixId];
    if (!fix || fix.sabotage !== 'reactor') return this.fail('Invalid repair.');
    if (!this.sabotage || this.sabotage.type !== 'reactor') return this.fail('Reactor is stable.');
    if (!holding) {
      this.releaseReactor(p);
      return this.ok();
    }
    if (!this.withinTiles(p, fix, C.USE_RANGE + 0.3)) return this.fail('Move closer.');
    const holder = this.sabotage.holds[fixId];
    if (holder && holder !== p.id) return this.fail('Someone is already on this pad.');
    this.releaseReactor(p);
    this.sabotage.holds[fixId] = p.id;
    p.reactorHold = fixId;
    return this.ok();
  }

  releaseReactor(p) {
    if (this.sabotage && p.reactorHold && this.sabotage.holds[p.reactorHold] === p.id) {
      delete this.sabotage.holds[p.reactorHold];
    }
    p.reactorHold = null;
  }

  clearSabotage(fixer) {
    if (!this.sabotage) return;
    const type = this.sabotage.type;
    for (const p of this.players.values()) p.reactorHold = null;
    this.sabotage = null;
    this.emit('sabotageFixed', { type, by: fixer ? fixer.name : null });
    this.log(`${fixer ? fixer.name : 'The crew'} undid the sabotage: ${SABOTAGES[type].label.toLowerCase()}`, 'fix');
  }

  tickSabotage(now) {
    const s = this.sabotage;
    if (!s || s.type !== 'reactor') return;
    const dt = (now - s.lastTickAt) / 1000;
    s.lastTickAt = now;
    // Drop holders who walked away or died.
    for (const [fixId, pid] of Object.entries(s.holds)) {
      const holder = this.players.get(pid);
      if (!holder || !holder.alive || !this.withinTiles(holder, MAP.fixById[fixId], C.USE_RANGE + 0.8)) {
        delete s.holds[fixId];
        if (holder) holder.reactorHold = null;
      }
    }
    const holders = new Set(Object.values(s.holds));
    if (Object.keys(s.holds).length === 2 && holders.size === 2) {
      s.bothHeldFor += dt;
      if (s.bothHeldFor >= C.REACTOR_HOLD_TIME) {
        this.clearSabotage(null);
        return;
      }
    } else {
      s.bothHeldFor = 0;
    }
    if (now >= s.endsAt) {
      this.log('The reactor melted down', 'sabotage');
      this.endMatch('infiltrators', 'meltdown');
    }
  }

  vent(socketId, action, ventId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing') return this.fail('No active match.');
    if (!this.isAwakened(p)) return this.fail('You cannot do that.');
    const now = this.now();
    if (now - p.lastVentAt < C.VENT_COOLDOWN * 1000) return this.fail('Too fast.');
    if (action === 'enter') {
      if (p.inVent) return this.fail('Already inside.');
      const v = MAP.ventById[ventId];
      if (!v || !this.withinTiles(p, v, C.VENT_RANGE + 0.3)) return this.fail('No conduit nearby.');
      p.inVent = true;
      p.ventId = v.id;
      p.x = v.x * T;
      p.y = v.y * T;
      p.activeTask = null;
      this.emit('ventPuff', { x: p.x, y: p.y }, this.nearbyIds(p, 9));
    } else if (action === 'move') {
      const from = MAP.ventById[p.ventId];
      const to = MAP.ventById[ventId];
      if (!p.inVent || !to || !from || to.group !== from.group || to === from) return this.fail('Conduits are not linked.');
      p.ventId = to.id;
      p.x = to.x * T;
      p.y = to.y * T;
    } else if (action === 'exit') {
      if (!p.inVent) return this.fail('Not in a conduit.');
      p.inVent = false;
      this.emit('ventPuff', { x: p.x, y: p.y }, this.nearbyIds(p, 9));
    } else {
      return this.fail('Unknown action.');
    }
    p.lastVentAt = now;
    p.lastMoveAt = now;
    return this.ok();
  }

  // ---------------------------------------------------------------------------
  // Meetings

  report(socketId, bodyId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing' || !p.alive || p.inVent) return this.fail('You cannot report now.');
    const body = this.bodies.find(b => b.id === bodyId);
    if (!body || dist(p, body) > C.REPORT_RANGE * T) return this.fail('No body in range.');
    this.startMeeting(p, 'body', body);
    return this.ok();
  }

  emergency(socketId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'playing' || !p.alive || p.inVent) return this.fail('You cannot call a meeting now.');
    if (p.emergencyLeft <= 0) return this.fail('You have no emergency meetings left.');
    const now = this.now();
    const readyAt = this.roundStartedAt + C.EMERGENCY_START_COOLDOWN * 1000;
    if (now < readyAt) return this.fail(`Button unlocks in ${Math.ceil((readyAt - now) / 1000)}s.`);
    if (this.sabotage && SABOTAGES[this.sabotage.type].critical) return this.fail('Fix the reactor first!');
    if (!this.withinTiles(p, MAP.EMERGENCY_BUTTON, C.BUTTON_RANGE + 0.3)) return this.fail('Get to the button.');
    p.emergencyLeft -= 1;
    this.startMeeting(p, 'emergency', null);
    return this.ok();
  }

  startMeeting(caller, reason, body) {
    const now = this.now();
    if (this.sabotage) this.clearSabotage(null);
    this.openDoors();
    for (const p of this.players.values()) {
      p.activeTask = null;
      p.activeFix = null;
      p.reactorHold = null;
      p.inVent = false;
      p.votedFor = undefined;
      if (!p.alive) p.deathPublic = true;
    }
    const victim = body ? this.players.get(body.victimId) : null;
    this.bodies = [];
    const discussion = this.settings.discussionTime;
    this.meeting = {
      reason,
      callerId: caller.id,
      bodyColor: body ? body.color : null,
      victimName: victim ? victim.name : null,
      stage: discussion > 0 ? 'discussion' : 'voting',
      stageEndsAt: now + (discussion > 0 ? discussion : this.settings.votingTime) * 1000,
      result: null,
    };
    this.phase = 'meeting';
    this.emit('meetingCalled', { reason, callerName: caller.name, callerColor: caller.color, bodyColor: this.meeting.bodyColor });
    this.log(
      reason === 'body' ? `${caller.name} reported ${victim ? victim.name : 'a body'}` : `${caller.name} called an emergency meeting`,
      'meeting',
    );
  }

  vote(socketId, targetId) {
    const p = this.playerBySocket(socketId);
    if (!p || this.phase !== 'meeting' || !this.meeting) return this.fail('No vote is running.');
    if (this.meeting.stage !== 'voting') return this.fail('Voting has not opened yet.');
    if (!p.alive) return this.fail('Ghosts cannot vote.');
    if (p.votedFor !== undefined) return this.fail('You already voted.');
    if (targetId !== 'skip') {
      const target = this.players.get(targetId);
      if (!target || !target.alive) return this.fail('Invalid vote.');
    }
    p.votedFor = targetId;
    this.emit('voteCast', { voterId: p.id });
    const voters = this.alivePlayers().filter(q => q.connected);
    if (voters.every(q => q.votedFor !== undefined)) this.tallyVotes();
    return this.ok();
  }

  tickMeeting(now) {
    const m = this.meeting;
    if (!m || now < m.stageEndsAt) return;
    if (m.stage === 'discussion') {
      m.stage = 'voting';
      m.stageEndsAt = now + this.settings.votingTime * 1000;
    } else if (m.stage === 'voting') {
      this.tallyVotes();
    } else if (m.stage === 'results') {
      m.stage = 'ejection';
      m.stageEndsAt = now + C.EJECTION_TIME * 1000;
      if (m.result.ejectedId) {
        const ejected = this.players.get(m.result.ejectedId);
        if (ejected) {
          ejected.alive = false;
          ejected.deathPublic = true;
          ejected.activeTask = null;
        }
      }
    } else if (m.stage === 'ejection') {
      this.endMeeting();
    }
  }

  tallyVotes() {
    const m = this.meeting;
    const counts = new Map();
    for (const p of this.alivePlayers()) {
      const target = p.votedFor === undefined ? 'skip' : p.votedFor;
      counts.set(target, (counts.get(target) || 0) + 1);
    }
    let top = null;
    let topCount = 0;
    let tie = false;
    for (const [target, count] of counts) {
      if (count > topCount) {
        top = target;
        topCount = count;
        tie = false;
      } else if (count === topCount) {
        tie = true;
      }
    }
    const ejectedId = !tie && top && top !== 'skip' ? top : null;
    const ejected = ejectedId ? this.players.get(ejectedId) : null;
    let text;
    if (!ejected) text = tie ? 'Tied vote. No one was ejected.' : 'No one was ejected. (Skipped)';
    else if (!this.settings.confirmEjects) text = `${ejected.name} was ejected.`;
    else if (ejected.role === ROLES.CORRUPTED) {
      const left = this.alivePlayers().filter(q => q.role === ROLES.CORRUPTED && q !== ejected).length;
      const knew = ejected.awakened ? '' : ' They never found out.';
      text =
        left === 0
          ? `${ejected.name} was Corrupted.${knew} The station is clean.`
          : `${ejected.name} was Corrupted.${knew} ${left} still aboard.`;
    } else text = `${ejected.name} was not Corrupted.`;

    m.result = {
      ejectedId,
      tie,
      text,
      votes: Object.fromEntries([...this.alivePlayers()].map(p => [p.id, p.votedFor === undefined ? null : p.votedFor])),
    };
    m.stage = 'results';
    m.stageEndsAt = this.now() + C.MEETING_RESULTS_TIME * 1000;
    if (ejected) this.log(`${ejected.name} was voted off. They were ${ejected.role === ROLES.CORRUPTED ? 'Corrupted' : 'crew'}.`, 'vote');
    else this.log('The vote ejected no one', 'vote');
  }

  endMeeting() {
    this.meeting = null;
    this.phase = 'playing';
    const now = this.now();
    this.roundStartedAt = now;
    this.placeAtSpawn();
    for (const p of this.players.values()) p.votedFor = undefined;
    this.scheduleFault(now + C.FIRST_FAULT_DELAY * 1000);
    this.sabotageReadyAt = Math.max(this.sabotageReadyAt, now + 10000);
    this.checkWin();
  }

  // ---------------------------------------------------------------------------
  // Win conditions

  checkWin() {
    if (this.phase === 'ended' || this.phase === 'lobby') return;
    if (this.phase === 'meeting') return; // resolved after the ejection scene
    const progress = this.taskProgress();
    if (progress.total > 0 && progress.done >= progress.total) return this.endMatch('crew', 'tasks');
    const alive = this.alivePlayers();
    const corrupted = alive.filter(p => p.role === ROLES.CORRUPTED).length;
    const others = alive.length - corrupted;
    if (corrupted === 0) return this.endMatch('crew', 'ejected');
    if (corrupted >= others) return this.endMatch('corrupted', 'parity');
  }

  endMatch(winner, reason) {
    this.phase = 'ended';
    this.sealedDoors = null;
    MAP.setSealed([]);
    this.meeting = null;
    this.sabotage = null;
    this.result = {
      winner,
      reason,
      players: [...this.players.values()]
        .filter(p => !p.spectator)
        .map(p => ({
          id: p.id,
          name: p.name,
          color: p.color,
          mask: p.mask,
          role: p.role,
          alive: p.alive,
          awakened: p.awakened,
          shocksCaused: p.shocksCaused,
          tasksDone: p.tasksDone,
          tasksTotal: p.tasks.length,
          won: winner === 'crew' ? p.role === ROLES.CREW : winner === 'corrupted' ? p.role === ROLES.CORRUPTED : false,
        })),
      timeline: this.timeline.slice(),
    };
    this.emit('gameOver', { winner, reason });
  }

  // ---------------------------------------------------------------------------
  // Per-player view

  visionTiles(p) {
    if (!p.alive) return Infinity;
    if (this.isAwakened(p)) return BASE_VISION_TILES * 1.25;
    const lights = this.sabotage && this.sabotage.type === 'lights' ? C.LIGHTS_VISION : 1;
    return BASE_VISION_TILES * this.settings.crewVision * lights;
  }

  publicRole(viewer, p) {
    if (p.spectator) return 'spectator';
    if (this.phase === 'ended') return p.role;
    // Until it happens to them, a Corrupted player is told — and believes — they are crew.
    if (p === viewer) return p.role === ROLES.CORRUPTED && p.awakened ? ROLES.CORRUPTED : ROLES.CREW;
    // Awakened Corrupted recognise each other, but only those who have also awakened.
    if (viewer.role === ROLES.CORRUPTED && viewer.awakened && p.role === ROLES.CORRUPTED && p.awakened) return ROLES.CORRUPTED;
    return null;
  }

  stateFor(playerId) {
    const me = this.players.get(playerId);
    if (!me) return null;
    const now = this.now();
    const inMatch = this.phase !== 'lobby';
    const roster = [...this.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      color: p.color,
      mask: p.mask,
      connected: p.connected,
      // Deaths are private until a meeting or the end; ghosts see everything.
      dead: inMatch && !p.spectator ? !p.alive && (p.deathPublic || !me.alive || p === me || this.phase === 'ended') : false,
      spectator: Boolean(p.spectator),
      role: inMatch ? this.publicRole(me, p) : null,
    }));

    const state = {
      phase: this.phase,
      serverTime: now,
      hostId: this.hostId,
      you: me.id,
      settings: this.settings,
      roster,
      joinUrls: this.joinUrls,
      minPlayers: C.MIN_PLAYERS,
    };
    if (!inMatch) return state;

    const viewRange = this.visionTiles(me);
    const range = viewRange === Infinity ? Infinity : (viewRange + 2) * T;
    const entities = [];
    for (const p of this.players.values()) {
      if (p !== me) {
        if (p.inVent || p.spectator) continue;
        if (!p.alive && me.alive) continue; // ghosts are invisible to the living
        if (dist(me, p) > range) continue;
      }
      entities.push({
        id: p.id,
        x: Math.round(p.x),
        y: Math.round(p.y),
        facing: p.facing,
        moving: p.moving,
        alive: p.alive,
        inVent: p === me ? p.inVent : false,
      });
    }

    const tasks = me.tasks.map(t => {
      const s = MAP.stationById[t.stationId];
      return { id: t.id, stationId: t.stationId, kind: s.kind, name: s.name, room: s.room, done: t.done };
    });
    const commsDown = this.sabotage && this.sabotage.type === 'comms' && me.alive;
    const progress = this.taskProgress();

    Object.assign(state, {
      self: {
        role: this.publicRole(me, me),
        alive: me.alive,
        x: me.x,
        y: me.y,
        inVent: me.inVent,
        ventId: me.ventId,
        tasks: commsDown ? tasks.map(t => ({ ...t, hidden: true })) : tasks,
        signal: me.signal,
        signalMax: C.SIGNAL_MAX,
        healCooldown: Math.max(0, (me.healReadyAt - now) / 1000),
        sabotageCooldown: this.isAwakened(me) ? Math.max(0, (this.sabotageReadyAt - now) / 1000) : 0,
        doorsCooldown: this.isAwakened(me) ? Math.max(0, (this.doorsReadyAt - now) / 1000) : 0,
        charges: this.isAwakened(me) ? [...this.charges].filter(([, c]) => c.sourceId === me.id).map(([id]) => id) : [],
        emergencyLeft: me.emergencyLeft,
        emergencyCooldown:
          this.phase === 'playing' ? Math.max(0, (this.roundStartedAt + C.EMERGENCY_START_COOLDOWN * 1000 - now) / 1000) : 0,
        vision: viewRange === Infinity ? 99 : viewRange,
        reactorHold: me.reactorHold,
        votedFor: me.votedFor === undefined ? null : me.votedFor,
      },
      entities,
      bodies: this.bodies
        .filter(b => !me.alive || dist(me, b) <= range)
        .map(b => ({ id: b.id, x: Math.round(b.x), y: Math.round(b.y), color: b.color, mask: b.mask, facing: b.facing })),
      taskBar: commsDown ? null : progress.ratio,
      sealedDoors: this.sealedDoors
        ? {
            roomId: this.sealedDoors.roomId,
            tiles: this.sealedDoors.tiles,
            timeLeft: Math.max(0, (this.sealedDoors.until - now) / 1000),
          }
        : null,
      sabotage: this.sabotage
        ? {
            type: this.sabotage.type,
            timeLeft: this.sabotage.endsAt ? Math.max(0, (this.sabotage.endsAt - now) / 1000) : null,
            held: Object.keys(this.sabotage.holds),
          }
        : null,
      phaseTimeLeft: this.phase === 'intro' ? Math.max(0, (this.phaseEndsAt - now) / 1000) : null,
    });

    if (this.meeting) {
      const m = this.meeting;
      state.meeting = {
        reason: m.reason,
        callerId: m.callerId,
        bodyColor: m.bodyColor,
        victimName: m.victimName,
        stage: m.stage,
        timeLeft: Math.max(0, (m.stageEndsAt - now) / 1000),
        voted: [...this.players.values()].filter(p => p.alive && p.votedFor !== undefined).map(p => p.id),
        result: m.result && (m.stage === 'results' || m.stage === 'ejection') ? m.result : null,
      };
      if (state.meeting.result && m.stage === 'results') {
        // Keep the ejection text secret until the ejection scene.
        state.meeting.result = { ...m.result, text: null };
      }
    }
    if (this.phase === 'ended') state.result = this.result;
    return state;
  }
}

module.exports = { Game, defaultSettings };
