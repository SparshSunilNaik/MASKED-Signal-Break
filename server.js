const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = 3000;

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// Game state
let gamePhase = 'lobby'; // 'lobby' or 'playing'
const players = new Map(); // socketId -> player data

const COLORS = ['#FF6B6B', '#4ECDC4', '#FFE66D', '#95E1D3', '#F38181', '#AA96DA', '#FCBAD3', '#A8E6CF'];
let colorIndex = 0;

// Game loop - 20 ticks per second
setInterval(() => {
    if (gamePhase === 'playing') {
        // Broadcast game state to all players
        const playerList = Array.from(players.values());
        io.emit('gameState', {
            phase: gamePhase,
            players: playerList
        });
    }
}, 50);

io.on('connection', (socket) => {
    console.log(`Player connected: ${socket.id}`);

    // Send current state to new player
    socket.emit('currentState', {
        phase: gamePhase,
        players: Array.from(players.values())
    });

    // Player joins
    socket.on('join', (data) => {
        const player = {
            id: socket.id,
            name: data.name || `Player${players.size + 1}`,
            x: 100 + Math.random() * 600,
            y: 100 + Math.random() * 400,
            color: COLORS[colorIndex % COLORS.length]
        };
        colorIndex++;

        players.set(socket.id, player);
        console.log(`${player.name} joined (${players.size} players)`);

        // Notify all players
        io.emit('playerJoined', {
            players: Array.from(players.values()),
            phase: gamePhase
        });
    });

    // Host starts game
    socket.on('startGame', () => {
        if (players.size >= 1) { // Allow 1+ for testing
            gamePhase = 'playing';
            console.log('Game started!');
            io.emit('gameStarted', {
                phase: gamePhase,
                players: Array.from(players.values())
            });
        }
    });

    // Player movement
    socket.on('move', (data) => {
        const player = players.get(socket.id);
        if (player && gamePhase === 'playing') {
            player.x = Math.max(20, Math.min(780, data.x));
            player.y = Math.max(20, Math.min(580, data.y));
        }
    });

    // Player disconnects
    socket.on('disconnect', () => {
        const player = players.get(socket.id);
        if (player) {
            console.log(`${player.name} disconnected`);
            players.delete(socket.id);
            io.emit('playerLeft', {
                players: Array.from(players.values()),
                phase: gamePhase
            });
        }
    });
});

server.listen(PORT, () => {
    console.log('');
    console.log('='.repeat(50));
    console.log('MASKED: Signal Break - MVP Server');
    console.log('='.repeat(50));
    console.log(`Server running at http://localhost:${PORT}`);
    console.log('');
    console.log('Open multiple tabs to test multiplayer!');
    console.log('='.repeat(50));
});
