// Main game loop
const FPS = GAME_CONFIG.CLIENT_FPS;
const FRAME_TIME = 1000 / FPS;

let lastFrameTime = Date.now();
let localPlayerX = 20;
let localPlayerY = 15;
let isRenderLoopRunning = false; // Prevent multiple loops
let localPositionInitialized = false;

/**
 * Main game loop (60 FPS client-side)
 */
function gameLoop() {
    const now = Date.now();
    const deltaTime = (now - lastFrameTime) / 1000;
    lastFrameTime = now;

    // Update local player position based on input
    updateLocalPlayer(deltaTime);
    applyPredictedPosition();

    // Render game
    if (window.renderGame && gameState) {
        window.renderGame(gameState);
    }

    // Continue loop only if still running
    if (isRenderLoopRunning) {
        requestAnimationFrame(gameLoop);
    }
}

/**
 * Start the render loop (called once when game state is received)
 */
function startRenderLoop() {
    if (isRenderLoopRunning) {
        console.warn('Render loop already running, skipping start');
        return;
    }

    console.log('Starting render loop');
    isRenderLoopRunning = true;
    lastFrameTime = Date.now();
    requestAnimationFrame(gameLoop);
}

/**
 * Stop the render loop
 */
function stopRenderLoop() {
    console.log('Stopping render loop');
    isRenderLoopRunning = false;
}

/**
 * Update local player position (client-side prediction)
 */
function updateLocalPlayer(deltaTime) {
    if (!gameState) return;
    const serverPlayer = gameState.players.find(player => player.id === gameState.myId);
    if (!localPositionInitialized && serverPlayer) {
        localPlayerX = serverPlayer.x;
        localPlayerY = serverPlayer.y;
        localPositionInitialized = true;
    }

    const input = getMovementInput();

    if (input.dx !== 0 || input.dy !== 0) {
        const PLAYER_SPEED = GAME_CONFIG.PLAYER_SPEED;
        const moveDistance = PLAYER_SPEED * deltaTime;

        localPlayerX += input.dx * moveDistance / 32; // convert to tiles
        localPlayerY += input.dy * moveDistance / 32;

        // Bounds checking
        localPlayerX = Math.max(0, Math.min(MAP_CONFIG.MAP_WIDTH, localPlayerX));
        localPlayerY = Math.max(0, Math.min(MAP_CONFIG.MAP_HEIGHT, localPlayerY));

        // Send to server
        sendMovement(localPlayerX, localPlayerY);
    }
}

function reconcileLocalPlayer(serverPlayer) {
    if (!serverPlayer) return;
    if (!localPositionInitialized) {
        localPlayerX = serverPlayer.x;
        localPlayerY = serverPlayer.y;
        localPositionInitialized = true;
        return;
    }

    const correctionX = serverPlayer.x - localPlayerX;
    const correctionY = serverPlayer.y - localPlayerY;
    if (Math.hypot(correctionX, correctionY) > GAME_CONFIG.MAX_MOVEMENT_STEP * 2) {
        localPlayerX = serverPlayer.x;
        localPlayerY = serverPlayer.y;
        return;
    }

    localPlayerX += correctionX * 0.25;
    localPlayerY += correctionY * 0.25;
}

function applyPredictedPosition() {
    if (!gameState || !localPositionInitialized) return;
    const localPlayer = gameState.players.find(player => player.id === gameState.myId);
    if (localPlayer) {
        localPlayer.x = localPlayerX;
        localPlayer.y = localPlayerY;
    }
}

/**
 * Initialize game
 */
function init() {
    console.log('MASKED: Signal Break - Game page initialized');

    // DO NOT redirect back to lobby - we are on the game page intentionally
    // The socket will reconnect automatically if needed
    // Just wait for game state to arrive

    console.log('Waiting for game state before starting render loop...');
    console.log('Socket connected:', socket.connected);
}

// Start when page loads
window.addEventListener('load', init);

// Export functions
window.startRenderLoop = startRenderLoop;
window.stopRenderLoop = stopRenderLoop;
window.reconcileLocalPlayer = reconcileLocalPlayer;
