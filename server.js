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
let stability = 100; // Station stability (0-100)

const COLORS = ['#FF6B6B', '#4ECDC4', '#FFE66D', '#95E1D3', '#F38181', '#AA96DA', '#FCBAD3', '#A8E6CF'];
const ROLES = ['engineer', 'saboteur'];
let colorIndex = 0;

// Assign roles when game starts
function assignRoles() {
    const playerList = Array.from(players.values());
    const shuffled = [...playerList].sort(() => Math.random() - 0.5);

    // At least one saboteur (roughly 1/3 of players)
    const saboteurCount = Math.max(1, Math.floor(shuffled.length / 3));

    shuffled.forEach((player, index) => {
        player.role = index < saboteurCount ? 'saboteur' : 'engineer';
        player.abilityCooldown = 0;
        console.log(`${player.name} is ${player.role}`);
    });
}

// Game loop - 20 ticks per second
setInterval(() => {
    if (gamePhase === 'playing') {
        // Decrease cooldowns and decay suspicion
        players.forEach(player => {
            if (player.abilityCooldown > 0) {
                player.abilityCooldown -= 50;
            }
            // Step 6: Decay suspicion slowly over time
            if (player.suspicion > 0) {
                player.suspicion = Math.max(0, player.suspicion - 0.1);
            }
        });

        // Broadcast game state to all players (without revealing roles)
        // Include suspicion LEVEL (not value) for environmental effects
        const playerList = Array.from(players.values()).map(p => {
            // Convert suspicion value to level: 0=none, 1=low, 2=medium, 3=high
            let suspicionLevel = 0;
            if (p.suspicion >= 60) suspicionLevel = 3;      // High
            else if (p.suspicion >= 30) suspicionLevel = 2; // Medium
            else if (p.suspicion >= 10) suspicionLevel = 1; // Low

            return {
                id: p.id,
                name: p.name,
                x: p.x,
                y: p.y,
                color: p.color,
                suspicionLevel: suspicionLevel  // For environmental effects only
                // Role is NOT sent to clients!
            };
        });

        io.emit('gameState', {
            phase: gamePhase,
            players: playerList,
            stability: stability
        });
    }
}, 50);

io.on('connection', (socket) => {
    console.log(`Player connected: ${socket.id}`);

    // Send current state to new player
    socket.emit('currentState', {
        phase: gamePhase,
        players: Array.from(players.values()).map(p => ({
            id: p.id, name: p.name, x: p.x, y: p.y, color: p.color
        })),
        stability: stability
    });

    // Player joins
    socket.on('join', (data) => {
        const player = {
            id: socket.id,
            name: data.name || `Player${players.size + 1}`,
            x: 100 + Math.random() * 600,
            y: 100 + Math.random() * 400,
            color: COLORS[colorIndex % COLORS.length],
            role: null,
            abilityCooldown: 0,
            suspicion: 0  // Step 6: Hidden suspicion value (0-100)
        };
        colorIndex++;

        players.set(socket.id, player);
        console.log(`${player.name} joined (${players.size} players)`);

        // Notify all players
        io.emit('playerJoined', {
            players: Array.from(players.values()).map(p => ({
                id: p.id, name: p.name, x: p.x, y: p.y, color: p.color
            })),
            phase: gamePhase
        });
    });

    // Host starts game
    socket.on('startGame', () => {
        if (players.size >= 1) {
            gamePhase = 'playing';
            stability = 100;
            assignRoles();

            console.log('Game started! Stability:', stability);

            io.emit('gameStarted', {
                phase: gamePhase,
                players: Array.from(players.values()).map(p => ({
                    id: p.id, name: p.name, x: p.x, y: p.y, color: p.color
                })),
                stability: stability
            });
        }
    });

    // Player uses ability (SPACE key)
    socket.on('useAbility', () => {
        const player = players.get(socket.id);
        if (!player || gamePhase !== 'playing') return;
        if (player.abilityCooldown > 0) return; // On cooldown

        let change = 0;

        if (player.role === 'engineer') {
            // Engineers increase stability
            change = +2;
            stability = Math.min(100, stability + change);
        } else if (player.role === 'saboteur') {
            // Saboteurs decrease stability
            change = -3;
            stability = Math.max(0, stability + change);
        }

        player.abilityCooldown = 3000; // 3 second cooldown

        // Step 6: Increase suspicion when using ability
        player.suspicion = Math.min(100, player.suspicion + 15);

        console.log(`${player.name} (${player.role}) used ability: ${change > 0 ? '+' : ''}${change} stability = ${stability}, suspicion = ${Math.round(player.suspicion)}`);

        // Broadcast stability change to ALL players (but not who caused it)
        io.emit('stabilityChange', {
            stability: stability,
            change: change
        });

        // Broadcast localized ability effect (Step 5)
        // Only sends position - NO identity, NO role indicator
        io.emit('abilityEffect', {
            x: player.x,
            y: player.y
        });

        // Check win/lose conditions
        if (stability <= 0) {
            io.emit('gameEnded', { winner: 'saboteurs', stability: 0 });
            gamePhase = 'lobby';
        } else if (stability >= 100) {
            // Optional: Engineers win if stability maxed for long enough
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
                players: Array.from(players.values()).map(p => ({
                    id: p.id, name: p.name, x: p.x, y: p.y, color: p.color
                })),
                phase: gamePhase
            });
        }
    });
});

server.listen(PORT, () => {
    console.log('');
    console.log('='.repeat(50));
    console.log('MASKED: Signal Break');
    console.log('='.repeat(50));
    console.log(`Server running at http://localhost:${PORT}`);
    console.log('');
    console.log('Open multiple tabs to test multiplayer!');
    console.log('Controls: WASD to move, SPACE to use ability');
    console.log('='.repeat(50));
});
