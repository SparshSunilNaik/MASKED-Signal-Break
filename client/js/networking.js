// Networking client-side logic
const socket = io();

let gameState = null;
let myId = null;
let lastMovementSentAt = 0;

// Socket events
socket.on('connect', () => {
    console.log('Connected to server');

    // If we're on game page (index.html), re-identify ourselves
    const reconnectToken = sessionStorage.getItem('reconnectToken');
    const isGamePage = window.location.pathname.endsWith('index.html') ||
        window.location.pathname === '/' ||
        document.getElementById('gameCanvas') !== null;

    if (reconnectToken && isGamePage) {
        socket.emit('rejoinGame', { reconnectToken });
    }
});

socket.on('disconnect', () => {
    console.log('Disconnected from server');
    if (window.showConnectionStatus) window.showConnectionStatus('Connection lost. Reconnecting...');
});

socket.on('connect_error', () => {
    if (window.showConnectionStatus) window.showConnectionStatus('Unable to connect to the server.');
});

socket.on('rejoinError', (data) => {
    if (window.showCommandError) {
        window.showCommandError(data.error);
    }
});

socket.on('youAreHost', () => {
    sessionStorage.setItem('isHost', 'true');
    if (window.showResetControl) window.showResetControl();
});

socket.on('commandError', (data) => {
    if (window.showCommandError) {
        window.showCommandError(data.error);
    }
});

let hasStartedRenderLoop = false; // Track if we've started the loop

socket.on('gameState', (states) => {
    // Server sends personalized state for each player
    if (states[socket.id]) {
        gameState = states[socket.id];
        myId = gameState.myId;
        if (window.reconcileLocalPlayer) {
            const localPlayer = gameState.players.find(player => player.id === gameState.myId);
            window.reconcileLocalPlayer(localPlayer);
        }

        // Start render loop ONCE when we receive first game state
        if (!hasStartedRenderLoop && gameState.gameStarted) {
            console.log('First game state received, starting render loop');
            hasStartedRenderLoop = true;
            if (window.startRenderLoop) {
                window.startRenderLoop();
            }
        }

        // Update UI
        if (window.updateUI) {
            window.updateUI(gameState);
        }
    }
});

socket.on('gameStarted', () => {
    console.log('Game started!');
});

socket.on('abilityEffect', (data) => {
    // Show ability feedback
    if (window.showAbilityFeedback) {
        window.showAbilityFeedback(data.description);
    }
});

socket.on('environmentalChange', (data) => {
    // Trigger environmental effects (screen shake, flicker, etc.)
    if (window.triggerEnvironmentalEffect) {
        window.triggerEnvironmentalEffect(data.type, data.intensity);
    }
});

socket.on('endGameData', (data) => {
    // Show end game screen
    if (window.showEndScreen) {
        window.showEndScreen(data);
    }
});

socket.on('gameReset', () => {
    sessionStorage.removeItem('reconnectToken');
    window.location.href = 'lobby.html';
});

// Send player movement
function sendMovement(x, y) {
    const now = Date.now();
    if (now - lastMovementSentAt < 50) return;
    lastMovementSentAt = now;
    socket.emit('move', { x, y });
}

// Use ability
function useAbility(abilityIndex) {
    socket.emit('useAbility', { abilityIndex });
}

// Accuse player
function accusePlayer(targetId) {
    socket.emit('accusePlayer', { targetId });
}

// Interact with system
function interactSystem(systemId) {
    socket.emit('interactSystem', { systemId });
}

// Request end game data
function requestEndGameData() {
    socket.emit('requestEndGameData');
}

function resetGame() {
    socket.emit('resetGame');
}
