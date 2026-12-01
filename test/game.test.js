const assert = require('node:assert/strict');
const test = require('node:test');
const { Game } = require('../server/game');
const MAP = require('../shared/map');
const { GAME_CONFIG: C, ROLES } = require('../shared/constants');

const T = MAP.TILE;

function setup(count = 4, settings = {}) {
  let now = 1_000_000;
  const clock = { now: () => now, advance: ms => { now += ms; } };
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const game = new Game({ clock: clock.now, random });
  const sockets = [];
  for (let i = 0; i < count; i++) {
    const socketId = `s${i}`;
    const result = game.join(socketId, { name: `P${i}` });
    assert.equal(result.ok, true, result.error);
    sockets.push(socketId);
  }
  game.updateSettings('s0', settings);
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

test('lobby join validates names and assigns unique colours and a host', () => {
  const { game } = setup(3);
  assert.equal(game.join('x', { name: 'p0' }).ok, false, 'duplicate names are rejected case-insensitively');
  assert.equal(game.join('y', { name: '   ' }).ok, false);
  const colors = new Set([...game.players.values()].map(p => p.color));
  assert.equal(colors.size, 3);
  assert.equal(game.hostId, game.playerBySocket('s0').id);
  assert.equal(game.setProfile('s1', { color: game.playerBySocket('s0').color }).ok, false);
});

test('only the host can start and at least three players are required', () => {
  const small = setup(2);
  assert.equal(small.game.start('s0').ok, false);
  const ctx = setup(4);
  assert.equal(ctx.game.start('s1').ok, false);
  assert.equal(ctx.game.start('s0').ok, true);
  assert.equal(ctx.game.phase, 'intro');
  assert.equal(byRole(ctx, ROLES.INFILTRATOR).length, 1);
  assert.equal(byRole(ctx, ROLES.MASKED).length, 0, 'masked needs five players');
});

test('the masked player is told they are crew and their tasks do not count', () => {
  const ctx = setup(6, { masked: true });
  startPlaying(ctx);
  const [masked] = byRole(ctx, ROLES.MASKED);
  assert.ok(masked);
  const state = ctx.game.stateFor(ctx.player(masked).id);
  assert.equal(state.self.role, ROLES.CREW);
  const [inf] = byRole(ctx, ROLES.INFILTRATOR);
  const infView = ctx.game.stateFor(ctx.player(inf).id);
  assert.equal(infView.roster.find(r => r.id === ctx.player(masked).id).role, ROLES.MASKED);
  const before = ctx.game.taskProgress().total;
  const totalCrewTasks = byRole(ctx, ROLES.CREW).length * ctx.game.settings.tasksPerPlayer;
  assert.equal(before, totalCrewTasks);
});

test('tasks need proximity and a minimum open time', () => {
  const ctx = setup(4);
  startPlaying(ctx);
  const [crew] = byRole(ctx, ROLES.CREW);
  const p = ctx.player(crew);
  const task = p.tasks[0];
  assert.equal(ctx.game.startTask(crew, task.id).ok, false, 'too far away');
  const station = MAP.stationById[task.stationId];
  p.x = station.x * T;
  p.y = (station.y + 0.6) * T;
  assert.equal(ctx.game.startTask(crew, task.id).ok, true);
  assert.equal(ctx.game.completeTask(crew, task.id).ok, false, 'too fast');
  ctx.clock.advance(C.MIN_TASK_DURATION + 1);
  assert.equal(ctx.game.completeTask(crew, task.id).ok, true);
  assert.equal(ctx.game.taskProgress().done, 1);
});

test('infiltrators can sever nearby crew, then a report opens a meeting', () => {
  const ctx = setup(5);
  startPlaying(ctx);
  const [inf] = byRole(ctx, ROLES.INFILTRATOR);
  const crew = byRole(ctx, ROLES.CREW);
  const killer = ctx.player(inf);
  const victim = ctx.player(crew[0]);
  killer.x = victim.x + 20;
  killer.y = victim.y;
  assert.equal(ctx.game.kill(inf, victim.id).ok, false, 'cooldown at round start');
  ctx.clock.advance(20000);
  assert.equal(ctx.game.kill(crew[1], victim.id).ok, false, 'crew cannot sever');
  assert.equal(ctx.game.kill(inf, victim.id).ok, true);
  assert.equal(victim.alive, false);
  assert.equal(ctx.game.bodies.length, 1);
  assert.equal(ctx.game.kill(inf, ctx.player(crew[1]).id).ok, false, 'cooldown after kill');

  // Living crew can't see the death in the roster yet.
  const view = ctx.game.stateFor(ctx.player(crew[1]).id);
  assert.equal(view.roster.find(r => r.id === victim.id).dead, false);

  const reporter = ctx.player(crew[1]);
  reporter.x = ctx.game.bodies[0].x + 30;
  reporter.y = ctx.game.bodies[0].y;
  assert.equal(ctx.game.report(crew[1], ctx.game.bodies[0].id).ok, true);
  assert.equal(ctx.game.phase, 'meeting');
  assert.equal(ctx.game.stateFor(reporter.id).roster.find(r => r.id === victim.id).dead, true);
});

test('voting out the last infiltrator wins for the crew', () => {
  const ctx = setup(4, { discussionTime: 0 });
  startPlaying(ctx);
  const [inf] = byRole(ctx, ROLES.INFILTRATOR);
  const caller = byRole(ctx, ROLES.CREW)[0];
  const p = ctx.player(caller);
  p.x = MAP.EMERGENCY_BUTTON.x * T;
  p.y = (MAP.EMERGENCY_BUTTON.y + 2) * T;
  assert.equal(ctx.game.emergency(caller).ok, false, 'button locked at round start');
  ctx.clock.advance(C.EMERGENCY_START_COOLDOWN * 1000 + 1);
  assert.equal(ctx.game.emergency(caller).ok, true);
  assert.equal(ctx.game.meeting.stage, 'voting');
  const target = ctx.player(inf).id;
  ctx.sockets.forEach(s => assert.equal(ctx.game.vote(s, s === inf ? 'skip' : target).ok, true));
  assert.equal(ctx.game.meeting.stage, 'results');
  assert.equal(ctx.game.meeting.result.ejectedId, target);
  ctx.clock.advance(C.MEETING_RESULTS_TIME * 1000 + 1);
  ctx.game.tick();
  assert.equal(ctx.game.meeting.stage, 'ejection');
  ctx.clock.advance(C.EJECTION_TIME * 1000 + 1);
  ctx.game.tick();
  assert.equal(ctx.game.phase, 'ended');
  assert.equal(ctx.game.result.winner, 'crew');
});

test('a tied vote ejects no one', () => {
  const ctx = setup(4, { discussionTime: 0 });
  startPlaying(ctx);
  ctx.clock.advance(C.EMERGENCY_START_COOLDOWN * 1000 + 1);
  const p = ctx.player('s0');
  p.x = MAP.EMERGENCY_BUTTON.x * T;
  p.y = (MAP.EMERGENCY_BUTTON.y + 2) * T;
  assert.equal(ctx.game.emergency('s0').ok, true);
  const ids = ctx.sockets.map(s => ctx.player(s).id);
  ctx.game.vote('s0', ids[1]);
  ctx.game.vote('s1', ids[0]);
  ctx.game.vote('s2', 'skip');
  ctx.game.vote('s3', ids[2]);
  ctx.clock.advance(1);
  assert.equal(ctx.game.meeting.result.ejectedId, null);
});

test('infiltrators win on parity', () => {
  const ctx = setup(3);
  startPlaying(ctx);
  const [inf] = byRole(ctx, ROLES.INFILTRATOR);
  const victim = ctx.player(byRole(ctx, ROLES.CREW)[0]);
  ctx.clock.advance(20000);
  const killer = ctx.player(inf);
  killer.x = victim.x;
  killer.y = victim.y + 10;
  assert.equal(ctx.game.kill(inf, victim.id).ok, true);
  assert.equal(ctx.game.phase, 'ended');
  assert.equal(ctx.game.result.winner, 'infiltrators');
});

test('reactor meltdown needs two players on separate pads', () => {
  const ctx = setup(5);
  startPlaying(ctx);
  const [inf] = byRole(ctx, ROLES.INFILTRATOR);
  ctx.clock.advance(30000);
  assert.equal(ctx.game.sabotageAction(inf, 'reactor').ok, true);
  const [a, b] = byRole(ctx, ROLES.CREW);
  const padA = MAP.fixById.fix_reactor_a;
  const padB = MAP.fixById.fix_reactor_b;
  Object.assign(ctx.player(a), { x: padA.x * T, y: padA.y * T });
  Object.assign(ctx.player(b), { x: padB.x * T, y: padB.y * T });
  assert.equal(ctx.game.holdReactor(a, 'fix_reactor_a', true).ok, true);
  for (let i = 0; i < 10; i++) { ctx.clock.advance(200); ctx.game.tick(); }
  assert.ok(ctx.game.sabotage, 'one pad is not enough');
  assert.equal(ctx.game.holdReactor(b, 'fix_reactor_b', true).ok, true);
  for (let i = 0; i < 10; i++) { ctx.clock.advance(200); ctx.game.tick(); }
  assert.equal(ctx.game.sabotage, null);
});

test('unfixed reactor ends the match for the infiltrators', () => {
  const ctx = setup(4);
  startPlaying(ctx);
  const [inf] = byRole(ctx, ROLES.INFILTRATOR);
  ctx.clock.advance(30000);
  ctx.game.sabotageAction(inf, 'reactor');
  ctx.clock.advance(C.REACTOR_COUNTDOWN * 1000 + 50);
  ctx.game.tick();
  assert.equal(ctx.game.result.winner, 'infiltrators');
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

test('state for living players hides out-of-vision players and roles', () => {
  const ctx = setup(4);
  startPlaying(ctx);
  const [crew] = byRole(ctx, ROLES.CREW);
  const far = ctx.sockets.find(s => s !== crew);
  Object.assign(ctx.player(far), { x: 6 * T, y: 40 * T });
  const view = ctx.game.stateFor(ctx.player(crew).id);
  assert.ok(!view.entities.some(e => e.id === ctx.player(far).id));
  assert.ok(view.roster.every(r => r.id === ctx.player(crew).id || r.role === null));
});

test('return to lobby keeps connected players', () => {
  const ctx = setup(3);
  startPlaying(ctx);
  assert.equal(ctx.game.abort('s0').ok, true);
  ctx.game.disconnect('s2');
  assert.equal(ctx.game.returnToLobby('s0').ok, true);
  assert.equal(ctx.game.phase, 'lobby');
  assert.equal(ctx.game.players.size, 2);
  assert.ok([...ctx.game.players.values()].every(p => p.role === null));
});
