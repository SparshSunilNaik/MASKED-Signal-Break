const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const test = require('node:test');
const { io } = require('socket.io-client');

function waitForEvent(socket, event, predicate = () => true, timeout = 5000, label = event) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.off(event, onEvent);
            reject(new Error(`Timed out waiting for ${label}`));
        }, timeout);

        function onEvent(data) {
            if (!predicate(data)) return;
            clearTimeout(timer);
            socket.off(event, onEvent);
            resolve(data);
        }

        socket.on(event, onEvent);
    });
}

function connectClient(baseUrl) {
    return new Promise((resolve, reject) => {
        const socket = io(baseUrl, {
            autoConnect: false,
            reconnection: false,
        });
        const onError = error => {
            socket.close();
            reject(error);
        };
        socket.once('connect_error', onError);
        socket.once('connect', () => {
            socket.off('connect_error', onError);
            resolve(socket);
        });
        socket.connect();
    });
}

function startServer() {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['server/server.js'], {
            cwd: process.cwd(),
            env: { ...process.env, PORT: '0' },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let output = '';
        const onData = chunk => {
            output += chunk.toString();
            const portMatch = output.match(/Server running on port (\d+)/);
            if (portMatch) {
                child.stdout.off('data', onData);
                resolve({ child, port: Number(portMatch[1]) });
            }
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', chunk => {
            output += chunk.toString();
        });
        child.once('error', reject);
        child.once('exit', code => {
            if (code !== null) reject(new Error(`Server exited before startup: ${code}\n${output}`));
        });
    });
}

test('supports the lobby, private state, reconnect, and rematch flow', async t => {
    const server = await startServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;
    const sockets = [];
    t.after(() => {
        sockets.forEach(socket => socket.close());
        server.child.kill();
    });

    const health = await fetch(`${baseUrl}/healthz`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, 'ok');

    const host = await connectClient(baseUrl);
    sockets.push(host);
    const hostJoin = waitForEvent(host, 'joinSuccess');
    host.emit('joinLobby', { playerName: 'Host' });
    const hostData = await hostJoin;
    assert.equal(hostData.isHost, true);
    assert.match(hostData.reconnectToken, /^[a-f0-9]{48}$/);

    const player = await connectClient(baseUrl);
    sockets.push(player);
    const playerJoin = waitForEvent(player, 'joinSuccess');
    player.emit('joinLobby', { playerName: 'Player' });
    const playerData = await playerJoin;
    assert.equal(playerData.isHost, false);

    const hostStarted = waitForEvent(host, 'gameStarted');
    const playerStarted = waitForEvent(player, 'gameStarted');
    const hostState = waitForEvent(host, 'gameState', state => state.gameStarted);
    const playerState = waitForEvent(player, 'gameState', state => state.gameStarted);
    host.emit('startGame');
    await Promise.all([hostStarted, playerStarted, hostState, playerState]);

    const privateState = await waitForEvent(host, 'gameState');
    assert.equal(typeof privateState.myAbilities[0], 'string');
    assert.equal(Object.hasOwn(privateState.players[0], 'role'), false);

    const invalidCommand = waitForEvent(player, 'commandError', data => data.command === 'move', 5000, 'invalid move');
    player.emit('move', { x: 999, y: 999 });
    assert.equal((await invalidCommand).error, 'Movement step is too large');

    const reconnectToken = playerData.reconnectToken;
    const disconnectComplete = waitForEvent(player, 'disconnect');
    player.disconnect();
    await disconnectComplete;

    const reconnected = await connectClient(baseUrl);
    sockets.push(reconnected);
    const rejoinedState = waitForEvent(reconnected, 'gameState', state => state.gameStarted);
    reconnected.emit('rejoinGame', { reconnectToken });
    const stateAfterReconnect = await rejoinedState;
    assert.equal(stateAfterReconnect.myAbilities.length, 2);

    const endGameReveal = waitForEvent(host, 'endGameData');
    host.emit('requestEndGameData');
    const reveal = await endGameReveal;
    assert.equal(reveal.players.length, 2);
    assert.equal(reveal.players.some(player => player.role), true);

    const hostReset = waitForEvent(host, 'gameReset');
    const reconnectReset = waitForEvent(reconnected, 'gameReset');
    host.emit('resetGame');
    await Promise.all([hostReset, reconnectReset]);
});
