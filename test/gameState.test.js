const assert = require('node:assert/strict');
const test = require('node:test');
const GameState = require('../server/gameState');
const { GAME_CONFIG, ROLES } = require('../shared/constants');
const { assignRoles } = require('../server/roleSystem');

function createStartedGame() {
    const game = new GameState();
    game.addPlayer('one', 'One');
    game.addPlayer('two', 'Two');
    assert.equal(game.startGame().success, true);
    return game;
}

test('assigns the required roles for a two-player game', () => {
    const roles = assignRoles(2);
    assert.deepEqual(new Set(roles), new Set([ROLES.SABOTEUR, ROLES.ENGINEER]));
});

test('rejects duplicate names and oversized movement', () => {
    const game = new GameState();
    assert.equal(game.addPlayer('one', 'Pilot').success, true);
    assert.equal(game.addPlayer('two', 'pilot').success, false);
    game.addPlayer('two', 'Crew');
    game.startGame();
    assert.equal(game.movePlayer('one', 999, 999).success, false);
});

test('keeps stability within configured bounds', () => {
    const game = createStartedGame();
    for (let index = 0; index < 100; index += 1) {
        game.useAbility('one', 0);
        game.lastAbilityUse.set('one', 0);
    }
    assert.ok(game.stability >= GAME_CONFIG.MIN_STABILITY);
    assert.ok(game.stability <= GAME_CONFIG.MAX_STABILITY);
});

test('reconnects only with a valid inactive token', () => {
    const game = new GameState();
    const result = game.addPlayer('one', 'Pilot');
    game.addPlayer('two', 'Crew');
    game.startGame();
    game.removePlayer('one');
    assert.equal(game.rebindPlayer(result.reconnectToken, 'replacement').success, true);
    assert.equal(game.rebindPlayer('invalid-token', 'other').success, false);
});

test('rejects expired reconnect tokens', () => {
    const game = new GameState();
    const result = game.addPlayer('one', 'Pilot');
    game.addPlayer('two', 'Crew');
    game.startGame();
    game.removePlayer('one');
    game.players.get('one').reconnectExpiresAt = Date.now() - 1;
    assert.equal(game.rebindPlayer(result.reconnectToken, 'replacement').success, false);
});

test('enforces ability cooldowns', () => {
    const game = createStartedGame();
    assert.equal(game.useAbility('one', 0).success, true);
    const secondUse = game.useAbility('one', 0);
    assert.equal(secondUse.success, false);
    assert.equal(secondUse.error, 'Ability is on cooldown');
});

test('resets all match state for a rematch', () => {
    const game = createStartedGame();
    game.endGame('time_limit');
    game.reset();
    assert.equal(game.gameStarted, false);
    assert.equal(game.gameEnded, false);
    assert.equal(game.players.size, 0);
    assert.equal(game.stability, GAME_CONFIG.INITIAL_STABILITY);
});

test('rejects accusations outside the configured range', () => {
    const game = createStartedGame();
    const one = game.players.get('one');
    const two = game.players.get('two');
    two.x = one.x + GAME_CONFIG.ACCUSATION_RANGE + 1;
    assert.equal(game.accusePlayer('one', 'two').success, false);
});

test('removes expired disconnected players before accepting new joins', () => {
    const game = new GameState();
    const result = game.addPlayer('one', 'Pilot');
    game.addPlayer('two', 'Crew');
    game.startGame();
    game.removePlayer('one');
    game.players.get('one').reconnectExpiresAt = Date.now() - 1;
    game.gameStarted = false;
    assert.equal(game.addPlayer('three', 'New Crew').success, true);
    assert.equal(game.players.has('one'), false);
    assert.equal(game.reconnectTokens.has(result.reconnectToken), false);
});

test('bounds the event log to the configured maximum', () => {
    const game = new GameState();
    for (let index = 0; index < GAME_CONFIG.MAX_EVENT_LOG_ENTRIES + 10; index += 1) {
        game.logEvent({ time: index, event: 'test', type: 'system' });
    }
    assert.equal(game.eventLog.length, GAME_CONFIG.MAX_EVENT_LOG_ENTRIES);
    assert.equal(game.eventLog[0].time, 10);
});

test('keeps roles out of public client state while exposing own abilities', () => {
    const game = createStartedGame();
    const state = game.getClientState('one');
    assert.equal(Object.hasOwn(state.players[0], 'role'), false);
    assert.deepEqual(state.myAbilities, game.players.get('one').abilities);
});
