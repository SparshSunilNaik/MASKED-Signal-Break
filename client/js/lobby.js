// Lobby client-side logic
const socket = io();

let isHost = false;
let myPlayerId = null;
let hasNavigatedToGame = false; // CRITICAL: Prevent multiple navigations

const connectionSection = document.getElementById('connectionSection');
const lobbySection = document.getElementById('lobbySection');
const playerNameInput = document.getElementById('playerName');
const joinBtn = document.getElementById('joinBtn');
const connectionStatus = document.getElementById('connectionStatus');
const playerList = document.getElementById('playerList');
const playerCount = document.getElementById('playerCount');
const startGameBtn = document.getElementById('startGameBtn');

/**
 * Navigate to game page ONCE only
 */
function navigateToGame() {
    if (hasNavigatedToGame) {
        console.warn('Already navigating to game, ignoring duplicate request');
        return;
    }

    console.log('Navigating to game page (one-time)');
    hasNavigatedToGame = true;

    // Save player name to sessionStorage so game page can re-identify
    const playerName = sessionStorage.getItem('playerName');
    console.log('Saved player name for game page:', playerName);

    // Navigate after a brief delay
    setTimeout(() => {
        window.location.href = 'index.html';
    }, 50);
}

// Join lobby
joinBtn.addEventListener('click', () => {
    const playerName = playerNameInput.value.trim();

    if (!playerName) {
        showStatus('Please enter your name', 'error');
        return;
    }

    // Save name to sessionStorage for game page to use
    sessionStorage.setItem('playerName', playerName);

    socket.emit('joinLobby', { playerName });
    showStatus('Connecting...', 'info');
});

// Enter key to join
playerNameInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        joinBtn.click();
    }
});

// Start game (host only)
startGameBtn.addEventListener('click', () => {
    socket.emit('startGame');
});

// Socket events
socket.on('youAreHost', () => {
    isHost = true;
    if (lobbySection.classList.contains('hidden') === false) {
        startGameBtn.classList.remove('hidden');
        document.querySelector('.lobby-hint').classList.add('hidden');
    }
});

socket.on('joinSuccess', (data) => {
    myPlayerId = data.playerId;
    sessionStorage.setItem('reconnectToken', data.reconnectToken);
    sessionStorage.setItem('isHost', String(data.isHost));
    connectionSection.classList.add('hidden');
    lobbySection.classList.remove('hidden');

    if (data.isHost) {
        isHost = true;
        startGameBtn.classList.remove('hidden');
        document.querySelector('.lobby-hint').classList.add('hidden');
    }
});

socket.on('joinError', (data) => {
    showStatus(data.error, 'error');
});

socket.on('playerJoined', (data) => {
    updatePlayerList(data.players);
});

socket.on('playerLeft', (data) => {
    updatePlayerList(data.players);
});

socket.on('lobbyState', (data) => {
    // Only update player list, NEVER navigate based on lobbyState
    // Navigation ONLY happens via the 'gameStarted' event
    updatePlayerList(data.players);
});

// Primary navigation trigger - only fires once from server when host starts game
socket.on('gameStarted', () => {
    console.log('Received gameStarted event');
    navigateToGame();
});

socket.on('error', (data) => {
    showStatus(data.message, 'error');
});

// Helper functions
function showStatus(message, type) {
    connectionStatus.textContent = message;
    connectionStatus.style.color = type === 'error' ? '#ff0000' : '#00ffff';
}

function updatePlayerList(players) {
    playerCount.textContent = players.length;

    playerList.innerHTML = '';

    players.forEach(player => {
        const item = document.createElement('div');
        item.className = 'player-item';

        const colorDiv = document.createElement('div');
        colorDiv.className = 'player-color';
        colorDiv.style.backgroundColor = player.color;

        const nameSpan = document.createElement('span');
        nameSpan.className = 'player-name';
        nameSpan.textContent = player.name;

        item.appendChild(colorDiv);
        item.appendChild(nameSpan);

        playerList.appendChild(item);
    });
}
