// Canvas rendering
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const TILE_SIZE = 32;
const MAP_WIDTH = 40;
const MAP_HEIGHT = 30;

// Set canvas size
canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

// Resize handler
window.addEventListener('resize', () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
});

// Camera
const camera = {
    x: 0,
    y: 0,
    zoom: 1,
};

// Particle effects
const particles = [];

// Track if canvas has been initialized
let isCanvasInitialized = false;

/**
 * Initialize canvas (called once)
 */
function initializeCanvas() {
    if (isCanvasInitialized) return;

    console.log('Initializing canvas');
    // Clear canvas once
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    isCanvasInitialized = true;
}

/**
 * Main render loop
 */
function render(state) {
    if (!state) {
        console.warn('Render called with no state');
        return;
    }

    // Debug: Log state once
    if (!window._hasLoggedState) {
        console.log('=== RENDER DEBUG ===');
        console.log('Canvas size:', canvas.width, 'x', canvas.height);
        console.log('Players:', state.players?.length || 0);
        console.log('Systems:', state.systems?.length || 0);
        console.log('My ID:', state.myId);
        console.log('Players data:', state.players);
        window._hasLoggedState = true;
    }

    // Initialize canvas on first render
    if (!isCanvasInitialized) {
        initializeCanvas();
    }

    // Clear canvas
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Validate state data
    if (!state.players || !Array.isArray(state.players)) {
        console.error('No players array in state');
        return;
    }

    // Update camera to follow local player
    updateCamera(state);

    // Debug: Validate camera
    if (isNaN(camera.x) || isNaN(camera.y)) {
        console.error('Camera has NaN values, resetting');
        camera.x = 640; // center of map
        camera.y = 480;
    }

    // Save context
    ctx.save();

    // Apply camera transform - FIXED SCALE
    const scale = Math.min(canvas.width, canvas.height) / (MAP_HEIGHT * TILE_SIZE) * camera.zoom;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-camera.x, -camera.y);

    // Render station background
    renderStation(state);

    // Render systems
    if (state.systems && Array.isArray(state.systems)) {
        renderSystems(state.systems);
    }

    // Render players
    renderPlayers(state.players, state.myId);

    // Render particles
    renderParticles();

    // Restore context
    ctx.restore();
}

/**
 * Update camera position
 */
function updateCamera(state) {
    const myPlayer = state.players.find(p => p.id === state.myId);
    if (myPlayer) {
        camera.x = myPlayer.x * TILE_SIZE;
        camera.y = myPlayer.y * TILE_SIZE;
    }
}

/**
 * Render station background
 */
function renderStation(state) {
    // Emergency red lighting overlay
    const redIntensity = Math.max(0.2, 1 - state.stability / 100);

    // Grid floor
    ctx.strokeStyle = `rgba(255, 0, 0, ${redIntensity * 0.3})`;
    ctx.lineWidth = 1;

    for (let x = 0; x <= MAP_WIDTH; x++) {
        ctx.beginPath();
        ctx.moveTo(x * TILE_SIZE, 0);
        ctx.lineTo(x * TILE_SIZE, MAP_HEIGHT * TILE_SIZE);
        ctx.stroke();
    }

    for (let y = 0; y <= MAP_HEIGHT; y++) {
        ctx.beginPath();
        ctx.moveTo(0, y * TILE_SIZE);
        ctx.lineTo(MAP_WIDTH * TILE_SIZE, y * TILE_SIZE);
        ctx.stroke();
    }

    // Rooms (simple rectangles for MVP)
    const rooms = [
        { x: 15, y: 2, w: 10, h: 8, name: 'Bridge' },
        { x: 2, y: 15, w: 10, h: 10, name: 'Engineering' },
        { x: 30, y: 5, w: 8, h: 10, name: 'Life Support' },
        { x: 30, y: 20, w: 8, h: 10, name: 'Comms' },
        { x: 10, y: 25, w: 8, h: 5, name: 'Airlock' },
    ];

    rooms.forEach(room => {
        ctx.fillStyle = 'rgba(20, 20, 30, 0.8)';
        ctx.fillRect(room.x * TILE_SIZE, room.y * TILE_SIZE, room.w * TILE_SIZE, room.h * TILE_SIZE);

        ctx.strokeStyle = `rgba(255, 0, 0, ${redIntensity})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(room.x * TILE_SIZE, room.y * TILE_SIZE, room.w * TILE_SIZE, room.h * TILE_SIZE);

        // Room label
        ctx.fillStyle = '#00ffff';
        ctx.font = '12px "Courier New"';
        ctx.textAlign = 'center';
        ctx.fillText(room.name, (room.x + room.w / 2) * TILE_SIZE, (room.y + 1) * TILE_SIZE);
    });
}

/**
 * Render station systems
 */
function renderSystems(systems) {
    systems.forEach(system => {
        const x = system.x * TILE_SIZE;
        const y = system.y * TILE_SIZE;

        // System color based on type
        let color = '#00ffff';
        if (system.type === 'power') color = '#ffff00';
        if (system.type === 'door') color = '#00ff00';
        if (system.type === 'alarm') color = '#ff0000';

        // Malfunction effect
        if (system.malfunctionLevel > 0) {
            color = '#ff0000';

            // Sparks
            if (Math.random() < 0.1) {
                addParticle(x, y, '#ffff00');
            }
        }

        // Draw system
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.fill();

        // Flickering effect
        if (system.state === 'flickering' && Math.random() < 0.3) {
            ctx.globalAlpha = 0.3;
            ctx.fill();
            ctx.globalAlpha = 1;
        }
    });
}

/**
 * Render players
 */
function renderPlayers(players, myId) {
    players.forEach(player => {
        const x = player.x * TILE_SIZE;
        const y = player.y * TILE_SIZE;

        // Player circle
        ctx.fillStyle = player.color;
        ctx.beginPath();
        ctx.arc(x, y, 12, 0, Math.PI * 2);
        ctx.fill();

        // Outline for local player
        if (player.id === myId) {
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 3;
            ctx.stroke();
        }

        // Instability indicator
        if (player.instabilityLevel >= 3) {
            ctx.strokeStyle = '#ff0000';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(x, y, 18, 0, Math.PI * 2);
            ctx.stroke();

            // Glitch effect
            if (Math.random() < 0.2) {
                ctx.strokeStyle = '#ffff00';
                ctx.stroke();
            }
        }

        // Player name
        ctx.fillStyle = '#fff';
        ctx.font = '10px "Courier New"';
        ctx.textAlign = 'center';
        ctx.fillText(player.name, x, y - 20);
    });
}

/**
 * Render particles
 */
function renderParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];

        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.life;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        // Update particle
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.02;

        if (p.life <= 0) {
            particles.splice(i, 1);
        }
    }
}

/**
 * Add particle effect
 */
function addParticle(x, y, color) {
    particles.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 2,
        vy: (Math.random() - 0.5) * 2,
        size: Math.random() * 3 + 1,
        color,
        life: 1,
    });
}

/**
 * Screen shake effect
 */
function screenShake(intensity) {
    const shakeAmount = intensity * 10;
    camera.x += (Math.random() - 0.5) * shakeAmount;
    camera.y += (Math.random() - 0.5) * shakeAmount;
}

// Export for use in main.js
window.renderGame = render;
window.addParticle = addParticle;
window.screenShake = screenShake;
