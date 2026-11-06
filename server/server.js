const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const path = require('path');
const GameState = require('./gameState');
const { GAME_CONFIG } = require('../shared/constants');

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
    maxHttpBufferSize: 10 * 1024,
});

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
    throw new Error('PORT must be an integer between 0 and 65535');
}
const TICK_RATE = GAME_CONFIG.SERVER_TICK_RATE; // 20 Hz
const TICK_INTERVAL = 1000 / TICK_RATE;

// Game phase: 'lobby' | 'starting' | 'inGame'
let gamePhase = 'lobby';
app.disable('x-powered-by');
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
});

// Redirect root to lobby.html (must be BEFORE static middleware)
app.get('/', (req, res) => {
    res.redirect('/lobby.html');
});

app.get('/healthz', (req, res) => {
    res.json({
        status: 'ok',
        phase: gamePhase,
        players: Array.from(gameState.players.values()).filter(player => player.connected).length,
        uptime: Math.floor(process.uptime()),
    });
});

// Serve static files from client directory
app.use(express.static(path.join(__dirname, '../client')));
app.use('/shared', express.static(path.join(__dirname, '../shared')));

// Game state instance
const gameState = new GameState();
let hostSocketId = null;

// Game loop
let lastTickTime = Date.now();
const gameLoop = setInterval(() => {
    const now = Date.now();
    const deltaTime = (now - lastTickTime) / 1000; // seconds
    lastTickTime = now;

    // Only update game when in game phase
    if (gamePhase === 'inGame') {
        gameState.update(deltaTime);

        // Broadcast game state to all clients ONLY when in game
        broadcastGameState();
        if (gameState.gameEnded && gamePhase === 'inGame') {
            gamePhase = 'ended';
            io.emit('gameEnded');
        }
    }
}, TICK_INTERVAL);

/**
 * Socket.io connection handling
 */
io.on('connection', (socket) => {
    console.log(`Player connected: ${socket.id}`);

    // Set first player as host (only if game hasn't started)
    if (!hostSocketId && !gameState.gameStarted) {
        hostSocketId = socket.id;
        socket.emit('youAreHost');
    }

    // Only send lobby state if game hasn't started
    // This prevents reconnection loops during gameplay
    if (!gameState.gameStarted) {
        socket.emit('lobbyState', {
            players: Array.from(gameState.players.values()).map(p => ({
                id: p.id,
                name: p.name,
                color: p.color,
            })),
            isHost: socket.id === hostSocketId,
            gameStarted: false,
        });
    }

    /**
     * Player joins lobby
     */
    socket.on('joinLobby', (data) => {
        const result = gameState.addPlayer(socket.id, data && data.playerName);

        if (result.success) {
            // Notify all players of new player
            io.emit('playerJoined', {
                players: Array.from(gameState.players.values()).map(p => ({
                    id: p.id,
                    name: p.name,
                    color: p.color,
                })),
            });

            socket.emit('joinSuccess', {
                playerId: socket.id,
                isHost: socket.id === hostSocketId,
                reconnectToken: result.reconnectToken,
            });
        } else {
            socket.emit('joinError', { error: result.error });
        }
    });

    /**
     * Player rejoins on game page (after navigation)
     */
    socket.on('rejoinGame', (data) => {
        const result = gameState.rebindPlayer(data && data.reconnectToken, socket.id);
        if (result.success) {
            if (result.oldSocketId === hostSocketId) {
                hostSocketId = socket.id;
            }
            if (socket.id === hostSocketId) {
                socket.emit('youAreHost');
            }
            socket.emit('gameState', gameState.getClientState(socket.id));
        } else {
            socket.emit('rejoinError', { error: result.error });
        }
    });

    /**
     * Host starts the game
     */
    socket.on('startGame', () => {
        if (socket.id !== hostSocketId) {
            socket.emit('error', { message: 'Only host can start the game' });
            return;
        }

        const result = gameState.startGame();

        if (result.success) {
            // Set game phase to starting, then inGame
            gamePhase = 'starting';
            console.log('Game phase: starting');

            // Notify all players that game has started (ONE TIME)
            io.emit('gameStarted');

            // Transition to inGame phase after emit
            gamePhase = 'inGame';
            console.log('Game phase: inGame');

            // Send initial game state
            broadcastGameState();
        } else {
            socket.emit('error', { message: result.error });
        }
    });

    socket.on('resetGame', () => {
        if (socket.id !== hostSocketId) {
            socket.emit('error', { message: 'Only host can reset the game' });
            return;
        }
        gameState.reset();
        gamePhase = 'lobby';
        hostSocketId = socket.id;
        io.emit('lobbyState', {
            players: [],
            isHost: true,
            gameStarted: false,
        });
        io.emit('gameReset');
    });

    /**
     * Player movement
     */
    socket.on('move', (data) => {
        const result = gameState.movePlayer(socket.id, data && data.x, data && data.y);
        if (!result.success) socket.emit('commandError', { command: 'move', error: result.error });
    });

    /**
     * Player uses ability
     */
    socket.on('useAbility', (data) => {
        const result = gameState.useAbility(socket.id, data && data.abilityIndex);

        if (result.success) {
            const effect = result.effect;
            // Send feedback to the player who used the ability
            socket.emit('abilityEffect', {
                description: effect.description,
                abilityIndex: data.abilityIndex,
            });

            // Broadcast subtle environmental changes to all players
            io.emit('environmentalChange', {
                type: 'ability_used',
                intensity: Math.abs(effect.stability) / 10, // 0-1 scale
            });
        } else {
            socket.emit('commandError', { command: 'useAbility', error: result.error });
        }
    });

    /**
     * Player accuses another player
     */
    socket.on('accusePlayer', (data) => {
        const result = gameState.accusePlayer(socket.id, data && data.targetId);
        if (!result.success) socket.emit('commandError', { command: 'accusePlayer', error: result.error });
    });

    /**
     * Player interacts with system
     */
    socket.on('interactSystem', (data) => {
        const result = gameState.interactSystem(socket.id, data && data.systemId);
        if (!result.success) socket.emit('commandError', { command: 'interactSystem', error: result.error });
    });

    /**
     * Request end game data (for reveal screen)
     */
    socket.on('requestEndGameData', () => {
        if (gameState.gameEnded && gameState.players.has(socket.id)) {
            socket.emit('endGameData', gameState.getEndGameData());
        } else {
            socket.emit('commandError', { command: 'requestEndGameData', error: 'End game data is unavailable' });
        }
    });

    /**
     * Player disconnects
     */
    socket.on('disconnect', () => {
        console.log(`Player disconnected: ${socket.id}`);

        gameState.removePlayer(socket.id);

        // If host disconnects, assign new host
        if (socket.id === hostSocketId) {
            const remainingPlayers = Array.from(gameState.players.values())
                .filter(player => player.connected)
                .map(player => player.id);
            hostSocketId = remainingPlayers.length > 0 ? remainingPlayers[0] : null;

            if (hostSocketId) {
                io.to(hostSocketId).emit('youAreHost');
            }
        }

        // Notify remaining players
        io.emit('playerLeft', {
            players: Array.from(gameState.players.values()).map(p => ({
                id: p.id,
                name: p.name,
                color: p.color,
            })),
        });
    });
});

/**
 * Get game state formatted for all clients
 */
function broadcastGameState() {
    gameState.players.forEach((player, socketId) => {
        const client = io.sockets.sockets.get(socketId);
        if (client) {
            client.emit('gameState', gameState.getClientState(socketId));
        }
    });
}

/**
 * Start server
 */
const shutdown = (signal) => {
    console.log(`Received ${signal}; shutting down server`);
    clearInterval(gameLoop);
    io.close(() => {
        server.close(() => process.exit(0));
    });
};

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

server.listen(PORT, () => {
    const address = server.address();
    const listeningPort = address && typeof address === 'object' ? address.port : PORT;
    console.log('='.repeat(60));
    console.log('MASKED: Signal Break - LAN Server');
    console.log('='.repeat(60));
    console.log(`Server running on port ${listeningPort}`);
    console.log('');
    console.log('To join this game:');
    console.log(`1. Connect to the same Wi-Fi network`);
    console.log(`2. Open a browser and go to: http://[HOST_IP]:${listeningPort}`);
    console.log('');
    console.log('To find your IP address:');
    console.log('  Windows: ipconfig');
    console.log('  Mac/Linux: ifconfig');
    console.log('');
    console.log('Look for your local IP (usually 192.168.x.x)');
    console.log('='.repeat(60));
});
