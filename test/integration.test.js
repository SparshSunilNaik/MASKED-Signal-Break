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

function call(socket, event, payload = {}) {
    return new Promise(resolve => socket.emit(event, payload, resolve));
}

test('supports lobby, private state, reconnect, and return to lobby', async t => {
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

    const page = await fetch(`${baseUrl}/`);
    assert.equal(page.status, 200);
    const font = await fetch(`${baseUrl}/fonts/big-shoulders-stencil-display/latin-700.css`);
    assert.equal(font.status, 200, 'bundled fonts are served for offline play');

    // The join QR exists whenever the machine has a LAN address (CI runners may not).
    const qr = await fetch(`${baseUrl}/join-qr.svg`);
    assert.ok([200, 404].includes(qr.status));
    if (qr.status === 200) assert.match(qr.headers.get('content-type'), /image\/svg\+xml/);

    const joined = [];
    for (const name of ['Host', 'Bravo', 'Charlie']) {
        const socket = await connectClient(baseUrl);
        sockets.push(socket);
        const result = await call(socket, 'join', { name });
        assert.equal(result.ok, true, result.error);
        assert.match(result.token, /^[a-f0-9]{48}$/);
        joined.push({ socket, ...result });
    }
    const [host, bravo] = joined;

    const lobby = await waitForEvent(host.socket, 'state', s => s.roster.length === 3);
    assert.equal(lobby.phase, 'lobby');
    assert.equal(lobby.hostId, host.playerId);

    assert.equal((await call(bravo.socket, 'start')).ok, false, 'non-host cannot start');
    assert.equal((await call(host.socket, 'start')).ok, true);

    const intro = await waitForEvent(bravo.socket, 'state', s => s.phase === 'intro');
    assert.equal(intro.self.role, 'crew', 'everyone starts believing they are crew');
    const othersWithRoles = intro.roster.filter(r => r.id !== bravo.playerId && r.role);
    if (intro.self.role === 'crew') assert.equal(othersWithRoles.length, 0, 'crew never see other roles');

    // Reconnect with the session token and get the same seat back.
    bravo.socket.disconnect();
    const again = await connectClient(baseUrl);
    sockets.push(again);
    const resumed = await call(again, 'resume', { token: bravo.token });
    assert.equal(resumed.ok, true);
    assert.equal(resumed.playerId, bravo.playerId);
    const resumedState = await waitForEvent(again, 'state', s => s.phase === 'intro' || s.phase === 'playing');
    assert.equal(resumedState.you, bravo.playerId);

    assert.equal((await call(again, 'resume', { token: 'nope' })).ok, false);

    const over = waitForEvent(host.socket, 'gameOver');
    assert.equal((await call(host.socket, 'abort')).ok, true);
    await over;
    const ended = await waitForEvent(host.socket, 'state', s => s.phase === 'ended');
    assert.equal(ended.result.players.length, 3);
    assert.ok(ended.result.players.every(p => p.role));

    assert.equal((await call(host.socket, 'returnToLobby')).ok, true);
    await waitForEvent(again, 'state', s => s.phase === 'lobby');
});
