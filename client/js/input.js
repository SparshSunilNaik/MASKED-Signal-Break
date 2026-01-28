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

    // Convert to world coordinates
    const worldX = (clickX / canvas.width) * 40;
    const worldY = (clickY / canvas.height) * 30;

    // Find clicked player
    let clickedPlayer = null;
    gameState.players.forEach(player => {
        const distance = Math.sqrt(
            Math.pow(player.x - worldX, 2) + Math.pow(player.y - worldY, 2)
        );

        if (distance < 1) { // within 1 tile
            clickedPlayer = player;
        }
    });

    if (clickedPlayer && clickedPlayer.id !== myId) {
        selectedPlayerId = clickedPlayer.id;
        console.log('Selected player:', clickedPlayer.name);
    }
});

// Accusation button
document.getElementById('accuseBtn').addEventListener('click', () => {
    if (selectedPlayerId) {
        accusePlayer(selectedPlayerId);
        selectedPlayerId = null;
    }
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
