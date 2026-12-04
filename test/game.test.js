const assert = require('node:assert/strict');
const test = require('node:test');
const { Game } = require('../server/game');
const MAP = require('../shared/map');
const { GAME_CONFIG: C, ROLES } = require('../shared/constants');

const T = MAP.TILE;

function setup(count = 4, settings = {}, debugRoles = null) {
  let now = 1_000_000;
  const clock = {
    now: () => now,
    advance: ms => {
      now += ms;
    },
  };
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const game = new Game({ clock: clock.now, random, debugRoles });
  const sockets = [];
  for (let i = 0; i < count; i++) {
    const socketId = `s${i}`;
    const result = game.join(socketId, { name: `P${i}` });
    assert.equal(result.ok, true, result.error);
    sockets.push(socketId);
  }
  game.updateSettings('s0', { faults: false, ...settings });
  return { game, clock, sockets, player: s => game.playerBySocket(s) };
}

function startPlaying(ctx) {
  assert.equal(ctx.game.start('s0').ok, true);
  ctx.clock.advance(C.ROLE_REVEAL_TIME * 1000 + 10);
  ctx.game.tick();
  assert.equal(ctx.game.phase, 'playing');
}

function byRole(ctx, role) {
  return ctx.sockets.filter(s => ctx.player(s).role === role);
}

/** Stand a player at their first task's panel and finish it. */
function finishTask(ctx, socketId, index = 0) {
  const p = ctx.player(socketId);
  const task = p.tasks[index];
  const station = MAP.stationById[task.stationId];
  p.x = station.x * T;
  p.y = (station.y + 0.6) * T;
  assert.equal(ctx.game.startTask(socketId, task.id).ok, true);
  ctx.clock.advance(C.MIN_TASK_DURATION + 1);
  return ctx.game.completeTask(socketId, task.id);
}

test('lobby join validates names and assigns unique colours and a host', () => {
  const { game } = setup(3);
  assert.equal(game.join('x', { name: 'p0' }).ok, false, 'duplicate names are rejected case-insensitively');
  assert.equal(game.join('y', { name: '   ' }).ok, false);
  assert.equal(new Set([...game.players.values()].map(p => p.color)).size, 3);
  assert.equal(game.hostId, game.playerBySocket('s0').id);
  assert.equal(game.setProfile('s1', { color: game.playerBySocket('s0').color }).ok, false);
});

test('only the host can start and at least three players are required', () => {
  assert.equal(setup(2).game.start('s0').ok, false);
  const ctx = setup(4);
  assert.equal(ctx.game.start('s1').ok, false);
  assert.equal(ctx.game.start('s0').ok, true);
  assert.equal(ctx.game.phase, 'intro');
  assert.equal(byRole(ctx, ROLES.CORRUPTED).length, 1);
});

test('everyone, including the Corrupted, is told they are crew', () => {
  const ctx = setup(5);
  startPlaying(ctx);
  for (const s of ctx.sockets) {
    const view = ctx.game.stateFor(ctx.player(s).id);
    assert.equal(view.self.role, ROLES.CREW);
    assert.ok(view.roster.every(r => r.role === null || r.id === view.you));
    assert.equal(view.self.sabotageCooldown, 0);
  }
  const [corrupted] = byRole(ctx, ROLES.CORRUPTED);
  assert.equal(ctx.game.sabotageAction(corrupted, 'lights').ok, false, 'no sabotage before awakening');
  assert.equal(ctx.game.vent(corrupted, 'enter', 'v_eng').ok, false, 'no conduits before awakening');
});

test('crew repairs fill the bar and shock nobody', () => {
  const ctx = setup(4);
  startPlaying(ctx);
  const [crew] = byRole(ctx, ROLES.CREW);
  assert.equal(finishTask(ctx, crew).ok, true);
  assert.equal(ctx.game.taskProgress().done, 1);
  assert.ok([...ctx.game.players.values()].every(p => p.signal === C.SIGNAL_MAX));
});

test('a Corrupted repair shocks the nearest player and awakens them', () => {
  const ctx = setup(5);
  startPlaying(ctx);
  const [bad] = byRole(ctx, ROLES.CORRUPTED);
  const [near, far] = byRole(ctx, ROLES.CREW);
  const p = ctx.player(bad);
  const station = MAP.stationById[p.tasks[0].stationId];
  // Put one crewmate right beside the panel and push everyone else away.
  for (const s of ctx.sockets) Object.assign(ctx.player(s), { x: 35 * T, y: 38 * T });
  Object.assign(ctx.player(near), { x: station.x * T + 30, y: (station.y + 0.6) * T });
  ctx.game.takeEvents();

  assert.equal(finishTask(ctx, bad).ok, true);
  assert.equal(ctx.player(near).signal, C.SIGNAL_MAX - 1);
  assert.equal(ctx.player(far).signal, C.SIGNAL_MAX);
  assert.equal(ctx.game.taskProgress().done, 0, 'Corrupted repairs never fill the bar');
  assert.equal(p.awakened, true);
  const events = ctx.game.takeEvents();
  assert.ok(events.some(e => e.type === 'awakened' && e.to.includes(p.id)));
  assert.ok(events.some(e => e.type === 'shocked' && e.to.includes(ctx.player(near).id)));

  const view = ctx.game.stateFor(p.id);
  assert.equal(view.self.role, ROLES.CORRUPTED);
  assert.equal(ctx.game.stateFor(ctx.player(near).id).self.role, ROLES.CREW);
});

test('a surge only reaches players near the panel; otherwise the panel holds the charge', () => {
  const ctx = setup(5);
  startPlaying(ctx);
  const [bad] = byRole(ctx, ROLES.CORRUPTED);
  const [visitor, source2] = byRole(ctx, ROLES.CREW);
  const p = ctx.player(bad);
  // Use a panel well outside shock range of the Command Deck, where everyone else waits.
  p.tasks[0].stationId = 'eng_coolant';
  const station = MAP.stationById.eng_coolant;
  for (const s of ctx.sockets) Object.assign(ctx.player(s), { x: 35 * T, y: 24.5 * T });

  assert.equal(finishTask(ctx, bad).ok, true);
  assert.ok(
    [...ctx.game.players.values()].every(q => q.signal === C.SIGNAL_MAX),
    'nobody in range, nobody shocked',
  );
  assert.equal(p.awakened, false, 'still unaware until the charge goes off');
  assert.ok(ctx.game.charges.has(station.id));

  // The Corrupted player can stand at their own charged panel safely.
  ctx.game.tick();
  assert.ok(ctx.game.charges.has(station.id));

  // Somebody else walks up to it later.
  Object.assign(p, { x: 35 * T, y: 24.5 * T });
  Object.assign(ctx.player(visitor), { x: station.x * T, y: (station.y + 0.6) * T });
  ctx.game.takeEvents();
  ctx.game.tick();
  assert.equal(ctx.player(visitor).signal, C.SIGNAL_MAX - 1);
  assert.equal(ctx.game.charges.has(station.id), false);
  assert.equal(p.awakened, true);
  const awakened = ctx.game.takeEvents().find(e => e.type === 'awakened');
  assert.equal(awakened.data.delayed, true);
  assert.equal(ctx.player(source2).signal, C.SIGNAL_MAX);
});

test('the end-of-round timeline names who shocked whom', () => {
  const ctx = setup(4);
  startPlaying(ctx);
  const [bad] = byRole(ctx, ROLES.CORRUPTED);
  const [victim] = byRole(ctx, ROLES.CREW);
  const station = MAP.stationById[ctx.player(bad).tasks[0].stationId];
  for (const s of ctx.sockets) Object.assign(ctx.player(s), { x: 35 * T, y: 38 * T });
  Object.assign(ctx.player(victim), { x: station.x * T + 25, y: (station.y + 0.6) * T });
  assert.equal(finishTask(ctx, bad).ok, true);
  assert.equal(ctx.game.stateFor(ctx.player(victim).id).result, undefined, 'no timeline mid-match');
  assert.equal(ctx.game.abort('s0').ok, true);
  const lines = ctx.game.result.timeline;
  assert.ok(lines.some(l => l.kind === 'shock' && l.text.includes(ctx.player(bad).name) && l.text.includes(ctx.player(victim).name)));
  assert.ok(lines.some(l => l.kind === 'awaken'));
});

test('three shocks flatline a player and leave a body; a report opens a meeting', () => {
  const ctx = setup(6, { tasksPerPlayer: 4 });
  startPlaying(ctx);
  const [bad] = byRole(ctx, ROLES.CORRUPTED);
  const [victim, reporter] = byRole(ctx, ROLES.CREW);
  for (let i = 0; i < 3; i++) {
    const station = MAP.stationById[ctx.player(bad).tasks[i].stationId];
    for (const s of ctx.sockets) Object.assign(ctx.player(s), { x: 35 * T, y: 38 * T });
    Object.assign(ctx.player(victim), { x: station.x * T + 25, y: (station.y + 0.6) * T });
    assert.equal(finishTask(ctx, bad, i).ok, true);
  }
  const v = ctx.player(victim);
  assert.equal(v.alive, false);
  assert.equal(ctx.game.bodies.length, 1);
  const body = ctx.game.bodies[0];
  Object.assign(ctx.player(reporter), { x: body.x + 30, y: body.y });
  assert.equal(ctx.game.report(reporter, body.id).ok, true);
  assert.equal(ctx.game.phase, 'meeting');
});

test('station faults shock at random but are never lethal', () => {
  const ctx = setup(4, { faults: true });
  startPlaying(ctx);
  for (let i = 0; i < 40; i++) {
    ctx.clock.advance(10_000);
    ctx.game.tick();
  }
  const signals = [...ctx.game.players.values()].map(p => p.signal);
  assert.ok(
    signals.some(s => s < C.SIGNAL_MAX),
    'some fault happened',
  );
  assert.ok(
    signals.every(s => s >= 1),
    'faults never flatline anyone',
  );
  assert.equal(ctx.game.phase, 'playing');
});

test('the Med Bay scanner restores one bar with a cooldown', () => {
  const ctx = setup(4);
  startPlaying(ctx);
  const p = ctx.player('s1');
  p.signal = 1;
  Object.assign(p, { x: MAP.VITALS.x * T, y: (MAP.VITALS.y + 0.8) * T });
  assert.equal(ctx.game.startHeal('s1').ok, true);
  assert.equal(ctx.game.completeHeal('s1').ok, false, 'too fast');
  ctx.clock.advance(1000);
  assert.equal(ctx.game.completeHeal('s1').ok, true);
  assert.equal(p.signal, 2);
  assert.equal(ctx.game.startHeal('s1').ok, false, 'cooldown');
});

test('only awakened Corrupted can sabotage, and awakened allies see each other', () => {
  const ctx = setup(7, { corrupted: 2 }, { P1: 'awakened', P2: 'awakened' });
  startPlaying(ctx);
  const a = ctx.player('s1');
  const b = ctx.player('s2');
  assert.equal(a.role, ROLES.CORRUPTED);
  assert.equal(b.role, ROLES.CORRUPTED);
  const view = ctx.game.stateFor(a.id);
  assert.equal(view.self.role, ROLES.CORRUPTED);
  assert.equal(view.roster.find(r => r.id === b.id).role, ROLES.CORRUPTED);
  ctx.clock.advance(30_000);
  assert.equal(ctx.game.sabotageAction('s1', 'lights').ok, true);
  assert.equal(ctx.game.sabotageAction('s3', 'comms').ok, false);
});

test('voting out the last Corrupted wins for the crew', () => {
  const ctx = setup(4, { discussionTime: 0 });
  startPlaying(ctx);
  const [bad] = byRole(ctx, ROLES.CORRUPTED);
  const caller = byRole(ctx, ROLES.CREW)[0];
  Object.assign(ctx.player(caller), { x: MAP.EMERGENCY_BUTTON.x * T, y: (MAP.EMERGENCY_BUTTON.y + 2) * T });
  assert.equal(ctx.game.emergency(caller).ok, false, 'button locked at round start');
  ctx.clock.advance(C.EMERGENCY_START_COOLDOWN * 1000 + 1);
  assert.equal(ctx.game.emergency(caller).ok, true);
  const target = ctx.player(bad).id;
  ctx.sockets.forEach(s => assert.equal(ctx.game.vote(s, s === bad ? 'skip' : target).ok, true));
  assert.equal(ctx.game.meeting.result.ejectedId, target);
  assert.match(ctx.game.meeting.result.text, /was Corrupted\. They never found out\./);
  ctx.clock.advance(C.MEETING_RESULTS_TIME * 1000 + 1);
  ctx.game.tick();
  ctx.clock.advance(C.EJECTION_TIME * 1000 + 1);
  ctx.game.tick();
  assert.equal(ctx.game.phase, 'ended');
  assert.equal(ctx.game.result.winner, 'crew');
});

test('a tied vote ejects no one', () => {
  const ctx = setup(4, { discussionTime: 0 });
  startPlaying(ctx);
  ctx.clock.advance(C.EMERGENCY_START_COOLDOWN * 1000 + 1);
  Object.assign(ctx.player('s0'), { x: MAP.EMERGENCY_BUTTON.x * T, y: (MAP.EMERGENCY_BUTTON.y + 2) * T });
  assert.equal(ctx.game.emergency('s0').ok, true);
  const ids = ctx.sockets.map(s => ctx.player(s).id);
  ctx.game.vote('s0', ids[1]);
  ctx.game.vote('s1', ids[0]);
  ctx.game.vote('s2', 'skip');
  ctx.game.vote('s3', ids[2]);
  assert.equal(ctx.game.meeting.result.ejectedId, null);
});

test('the Corrupted win when they equal the living crew', () => {
  const ctx = setup(3);
  startPlaying(ctx);
  const [bad] = byRole(ctx, ROLES.CORRUPTED);
  const [victim] = byRole(ctx, ROLES.CREW);
  ctx.player(victim).signal = 1;
  const station = MAP.stationById[ctx.player(bad).tasks[0].stationId];
  for (const s of ctx.sockets) Object.assign(ctx.player(s), { x: 35 * T, y: 38 * T });
  Object.assign(ctx.player(victim), { x: station.x * T + 25, y: (station.y + 0.6) * T });
  assert.equal(finishTask(ctx, bad).ok, true);
  assert.equal(ctx.game.phase, 'ended');
  assert.equal(ctx.game.result.winner, 'corrupted');
});

test('reactor meltdown needs two players on separate pads', () => {
  const ctx = setup(5, {}, { P1: 'awakened' });
  startPlaying(ctx);
  ctx.clock.advance(30000);
  assert.equal(ctx.game.sabotageAction('s1', 'reactor').ok, true);
  const [a, b] = byRole(ctx, ROLES.CREW);
  Object.assign(ctx.player(a), { x: MAP.fixById.fix_reactor_a.x * T, y: MAP.fixById.fix_reactor_a.y * T });
  Object.assign(ctx.player(b), { x: MAP.fixById.fix_reactor_b.x * T, y: MAP.fixById.fix_reactor_b.y * T });
  assert.equal(ctx.game.holdReactor(a, 'fix_reactor_a', true).ok, true);
  for (let i = 0; i < 10; i++) {
    ctx.clock.advance(200);
    ctx.game.tick();
  }
  assert.ok(ctx.game.sabotage, 'one pad is not enough');
  assert.equal(ctx.game.holdReactor(b, 'fix_reactor_b', true).ok, true);
  for (let i = 0; i < 10; i++) {
    ctx.clock.advance(200);
    ctx.game.tick();
  }
  assert.equal(ctx.game.sabotage, null);
});

test('movement is validated against speed and walls', () => {
  const ctx = setup(3);
  startPlaying(ctx);
  const p = ctx.player('s1');
  const start = { x: p.x, y: p.y };
  ctx.clock.advance(100);
  ctx.game.move('s1', { x: start.x + 15, y: start.y, moving: true });
  assert.equal(p.x, start.x + 15);
  ctx.clock.advance(100);
  ctx.game.move('s1', { x: start.x + 900, y: start.y });
  assert.equal(p.x, start.x + 15, 'teleport rejected');
  assert.ok(ctx.game.takeEvents().some(e => e.type === 'correction'));
  ctx.clock.advance(100);
  ctx.game.move('s1', { x: 2, y: 2 });
  assert.equal(p.x, start.x + 15);
});

test('return to lobby keeps connected players', () => {
  const ctx = setup(3);
  startPlaying(ctx);
  assert.equal(ctx.game.abort('s0').ok, true);
  ctx.game.disconnect('s2');
  assert.equal(ctx.game.returnToLobby('s0').ok, true);
  assert.equal(ctx.game.phase, 'lobby');
  assert.equal(ctx.game.players.size, 2);
  assert.ok([...ctx.game.players.values()].every(p => p.role === null && p.signal === C.SIGNAL_MAX));
});

test('the Comms signal log shows where repairs and shocks happened, never who', () => {
  const ctx = setup(4);
  startPlaying(ctx);
  const [bad] = byRole(ctx, ROLES.CORRUPTED);
  const [victim, reader] = byRole(ctx, ROLES.CREW);
  const station = MAP.stationById[ctx.player(bad).tasks[0].stationId];
  for (const s of ctx.sockets) Object.assign(ctx.player(s), { x: 35 * T, y: 38 * T });
  Object.assign(ctx.player(victim), { x: station.x * T + 25, y: (station.y + 0.6) * T });
  assert.equal(finishTask(ctx, bad).ok, true);

  assert.equal(ctx.game.readLog(reader).ok, false, 'must stand at the console');
  Object.assign(ctx.player(reader), { x: MAP.LOG_CONSOLE.x * T, y: (MAP.LOG_CONSOLE.y + 0.8) * T });
  const log = ctx.game.readLog(reader);
  assert.equal(log.ok, true);
  assert.deepEqual(
    log.entries.map(e => e.kind),
    ['repair', 'shock'],
  );
  const names = [...ctx.game.players.values()].map(p => p.name);
  assert.ok(
    log.entries.every(e => !names.some(n => JSON.stringify(e).includes(n))),
    'no names in the log',
  );
});

test('in hard mode the Corrupted are never told', () => {
  const ctx = setup(4, { tellCorrupted: false });
  startPlaying(ctx);
  const [bad] = byRole(ctx, ROLES.CORRUPTED);
  const [victim] = byRole(ctx, ROLES.CREW);
  const station = MAP.stationById[ctx.player(bad).tasks[0].stationId];
  for (const s of ctx.sockets) Object.assign(ctx.player(s), { x: 35 * T, y: 38 * T });
  Object.assign(ctx.player(victim), { x: station.x * T + 25, y: (station.y + 0.6) * T });
  ctx.game.takeEvents();
  assert.equal(finishTask(ctx, bad).ok, true);
  assert.equal(ctx.player(victim).signal, C.SIGNAL_MAX - 1);
  assert.equal(ctx.player(bad).awakened, false);
  assert.ok(!ctx.game.takeEvents().some(e => e.type === 'awakened'));
  assert.equal(ctx.game.stateFor(ctx.player(bad).id).self.role, ROLES.CREW);
});

test('joining mid-match makes you a spectator who plays from the next round', () => {
  const ctx = setup(3);
  startPlaying(ctx);
  const joined = ctx.game.join('late', { name: 'Late' });
  assert.equal(joined.ok, true);
  const late = joined.player;
  assert.equal(late.spectator, true);
  assert.equal(late.alive, false);
  const view = ctx.game.stateFor(late.id);
  assert.equal(view.self.role, 'spectator');
  assert.equal(view.self.tasks.length, 0);
  // Nobody else can see the spectator, and they never count towards a win.
  const other = ctx.game.stateFor(ctx.player('s1').id);
  assert.ok(!other.entities.some(e => e.id === late.id));
  assert.equal(ctx.game.vote('late', 'skip').ok, false);
  ctx.game.abort('s0');
  assert.ok(!ctx.game.result.players.some(p => p.id === late.id));
  ctx.game.returnToLobby('s0');
  assert.equal(late.spectator, false);
  assert.equal(late.alive, true);
});

test('sealed doors block a room for a few seconds, then reopen', () => {
  const ctx = setup(4, {}, { P1: 'awakened' });
  startPlaying(ctx);
  assert.equal(ctx.game.sabotageAction('s2', 'doors', 'command').ok, false, 'crew cannot seal doors');
  assert.equal(ctx.game.sabotageAction('s1', 'doors', 'command').ok, true);
  const tiles = ctx.game.sealedDoors.tiles;
  assert.ok(tiles.length > 0);
  const [tx, ty] = tiles[0];
  assert.equal(MAP.isWalkableTile(tx, ty), false);
  assert.equal(MAP.blocksSight(tx, ty), true);
  assert.equal(ctx.game.sabotageAction('s1', 'doors', 'cargo').ok, false, 'cooldown');
  // A player trying to step into a sealed doorway is corrected.
  const p = ctx.player('s3');
  Object.assign(p, { x: (tx + 0.5) * T, y: (ty + 0.5) * T + T * 1.2, lastMoveAt: 0 });
  ctx.clock.advance(100);
  ctx.game.move('s3', { x: (tx + 0.5) * T, y: (ty + 0.5) * T });
  assert.notEqual(p.y, (ty + 0.5) * T);
  ctx.clock.advance(C.DOOR_SEAL_TIME * 1000 + 10);
  ctx.game.tick();
  assert.equal(ctx.game.sealedDoors, null);
  assert.equal(MAP.isWalkableTile(tx, ty), true);
});
