// Input handling
const keys = {
    w: false,
    a: false,
    s: false,
    d: false,
    ArrowUp: false,
    ArrowLeft: false,
    ArrowDown: false,
    ArrowRight: false,
};

let selectedPlayerId = null;

// Keyboard input
document.addEventListener('keydown', (e) => {
    if (e.key in keys) {
        keys[e.key] = true;
        e.preventDefault();
    }

    // Ability hotkeys
    if (e.key === '1') {
        useAbility(0);
    } else if (e.key === '2') {
        useAbility(1);
    }
});

document.addEventListener('keyup', (e) => {
    if (e.key in keys) {
        keys[e.key] = false;
        e.preventDefault();
    }
});

// Mouse input for player selection
const canvas = document.getElementById('gameCanvas');
canvas.addEventListener('click', (e) => {
    if (!gameState) return;

    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    // Reverse the camera transform to get world (tile) coordinates
    const scale = Math.min(canvas.width, canvas.height) / (MAP_CONFIG.MAP_HEIGHT * MAP_CONFIG.TILE_SIZE);
    const worldX = ((clickX - canvas.width / 2) / scale + camera.x) / MAP_CONFIG.TILE_SIZE;
    const worldY = ((clickY - canvas.height / 2) / scale + camera.y) / MAP_CONFIG.TILE_SIZE;

    // Find clicked player
    let clickedPlayer = null;
    gameState.players.forEach(player => {
        const distance = Math.sqrt(
            Math.pow(player.x - worldX, 2) + Math.pow(player.y - worldY, 2)
        );

        if (distance < 1.5) { // within 1.5 tiles (generous hit area)
            clickedPlayer = player;
        }
    });

    if (clickedPlayer && clickedPlayer.id !== myId) {
        selectedPlayerId = clickedPlayer.id;
        console.log('Selected player:', clickedPlayer.name);
    } else {
        selectedPlayerId = null;
    }
});

// Ability slot click handlers
document.getElementById('ability0').addEventListener('click', () => {
    useAbility(0);
});
document.getElementById('ability1').addEventListener('click', () => {
    useAbility(1);
});

// Accusation button
document.getElementById('accuseBtn').addEventListener('click', () => {
    if (selectedPlayerId) {
        accusePlayer(selectedPlayerId);
        selectedPlayerId = null;
    }
});

document.getElementById('resetGameBtn').addEventListener('click', () => {
    resetGame();
});

// Get movement input
function getMovementInput() {
    let dx = 0;
    let dy = 0;

    if (keys.w || keys.ArrowUp) dy -= 1;
    if (keys.s || keys.ArrowDown) dy += 1;
    if (keys.a || keys.ArrowLeft) dx -= 1;
    if (keys.d || keys.ArrowRight) dx += 1;

    // Normalize diagonal movement
    if (dx !== 0 && dy !== 0) {
        dx *= 0.707;
        dy *= 0.707;
    }

    return { dx, dy };
}
