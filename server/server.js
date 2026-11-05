const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const path = require('path');
const GameState = require('./gameState');
const { GAME_CONFIG } = require('../shared/constants');

const app = express();
const server = http.createServer(app);
const io = socketIO(server);

const PORT = 3000;
const TICK_RATE = GAME_CONFIG.SERVER_TICK_RATE; // 20 Hz
const TICK_INTERVAL = 1000 / TICK_RATE;

// Game phase: 'lobby' | 'starting' | 'inGame'
let gamePhase = 'lobby';

// Redirect root to lobby.html (must be BEFORE static middleware)
app.get('/', (req, res) => {
    res.redirect('/lobby.html');
});

// Serve static files from client directory
app.use(express.static(path.join(__dirname, '../client')));

// Game state instance
const gameState = new GameState();
let hostSocketId = null;

// Game loop
let lastTickTime = Date.now();
setInterval(() => {
    const now = Date.now();
    const deltaTime = (now - lastTickTime) / 1000; // seconds
    lastTickTime = now;

    // Only update game when in game phase
    if (gamePhase === 'inGame') {
        gameState.update(deltaTime);

        // Broadcast game state to all clients ONLY when in game
        io.emit('gameState', getGameStateForClients());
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
            });
        } else {
            socket.emit('joinError', { error: result.error });
        }
    });

    /**
     * Player rejoins on game page (after navigation)
     */
    socket.on('rejoinGame', (data) => {
        console.log(`Player rejoining: ${data.playerName} with socket ${socket.id}`);

        // Find player by name and update their socket id
        let foundPlayer = null;
        let oldSocketId = null;

        gameState.players.forEach((player, socketId) => {
            if (player.name === data.playerName) {
                foundPlayer = player;
                oldSocketId = socketId;
            }
        });

        if (foundPlayer && oldSocketId) {
            // Remove old entry and add with new socket id
            gameState.players.delete(oldSocketId);
            foundPlayer.id = socket.id;
            gameState.players.set(socket.id, foundPlayer);

            // Update host if needed
            if (oldSocketId === hostSocketId) {
                hostSocketId = socket.id;
            }

            console.log(`Player ${data.playerName} rejoined with new socket ${socket.id}`);

            // Send immediate game state to this player
            socket.emit('gameState', { [socket.id]: gameState.getClientState(socket.id) });
        } else {
            console.log(`Player ${data.playerName} not found in game, they may need to rejoin lobby`);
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
            io.emit('gameState', getGameStateForClients());
        } else {
            socket.emit('error', { message: result.error });
        }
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
        if (gameState.gameEnded) {
            socket.emit('endGameData', gameState.getEndGameData());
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
            const remainingPlayers = Array.from(gameState.players.keys());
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
function getGameStateForClients() {
    const states = {};

    gameState.players.forEach((player, socketId) => {
        states[socketId] = gameState.getClientState(socketId);
    });

    return states;
}

/**
 * Start server
 */
server.listen(PORT, () => {
    console.log('='.repeat(60));
    console.log('MASKED: Signal Break - LAN Server');
    console.log('='.repeat(60));
    console.log(`Server running on port ${PORT}`);
    console.log('');
    console.log('To join this game:');
    console.log(`1. Connect to the same Wi-Fi network`);
    console.log(`2. Open a browser and go to: http://[HOST_IP]:${PORT}`);
    console.log('');
    console.log('To find your IP address:');
    console.log('  Windows: ipconfig');
    console.log('  Mac/Linux: ifconfig');
    console.log('');
    console.log('Look for your local IP (usually 192.168.x.x)');
    console.log('='.repeat(60));
});
