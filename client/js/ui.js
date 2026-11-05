// UI management
const stabilityFill = document.getElementById('stabilityFill');
const stabilityValue = document.getElementById('stabilityValue');
const timeValue = document.getElementById('timeValue');
const abilityName0 = document.getElementById('abilityName0');
const abilityName1 = document.getElementById('abilityName1');
const abilityFeedback = document.getElementById('abilityFeedback');
const endScreen = document.getElementById('endScreen');
const endTitle = document.getElementById('endTitle');
const roleReveals = document.getElementById('roleReveals');
const eventLog = document.getElementById('eventLog');
const resetGameBtn = document.getElementById('resetGameBtn');

// Ability names (formatted for display)
const ABILITY_NAMES = {
    'overload_panel': 'Overload Panel',
    'reroute_power': 'Reroute Power',
    'seal_bulkhead': 'Seal Bulkhead',
    'scan_residue': 'Scan Residue',
    'trigger_alarm': 'Trigger Alarm',
    'vent_atmosphere': 'Vent Atmosphere',
    'boost_systems': 'Boost Systems',
    'emergency_lockdown': 'Emergency Lockdown',
};

/**
 * Update UI based on game state
 */
function updateUI(state) {
    if (!state) return;

    // Update stability
    const stabilityPercent = Math.max(0, Math.min(100, state.stability));
    stabilityFill.style.width = `${stabilityPercent}%`;
    stabilityValue.textContent = `${Math.round(stabilityPercent)}%`;

    // Color based on stability
    if (stabilityPercent < 30) {
        stabilityFill.style.background = '#ff0000';
    } else if (stabilityPercent < 70) {
        stabilityFill.style.background = 'linear-gradient(90deg, #ff0000 0%, #ffff00 100%)';
    } else {
        stabilityFill.style.background = 'linear-gradient(90deg, #ffff00 0%, #00ff00 100%)';
    }

    // Update timer
    const timeRemaining = GAME_CONFIG.MATCH_DURATION - state.elapsedTime;
    const minutes = Math.floor(timeRemaining / 60);
    const seconds = Math.floor(timeRemaining % 60);
    timeValue.textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;

    // Update abilities (only once when they're first received)
    if (state.myAbilities && state.myAbilities.length > 0) {
        if (abilityName0.textContent === '???') {
            abilityName0.textContent = ABILITY_NAMES[state.myAbilities[0]] || state.myAbilities[0];
        }
        if (state.myAbilities[1] && abilityName1.textContent === '???') {
            abilityName1.textContent = ABILITY_NAMES[state.myAbilities[1]] || state.myAbilities[1];
        }
    }

    // Check if game ended
    if (state.gameEnded && endScreen.classList.contains('hidden')) {
        requestEndGameData();
    }
}

/**
 * Show ability feedback
 */
function showAbilityFeedback(description) {
    abilityFeedback.textContent = description;
    abilityFeedback.classList.remove('hidden');

    setTimeout(() => {
        abilityFeedback.classList.add('hidden');
    }, 2000);
}

function showCommandError(message) {
    showAbilityFeedback(message);
}

function showConnectionStatus(message) {
    showAbilityFeedback(message);
}

function showResetControl() {
    resetGameBtn.classList.remove('hidden');
}

/**
 * Trigger environmental effect
 */
function triggerEnvironmentalEffect(type, intensity) {
    if (type === 'ability_used') {
        // Screen shake
        if (window.screenShake) {
            window.screenShake(intensity);
        }

        // Spawn particles
        if (window.addParticle && gameState) {
            const myPlayer = gameState.players.find(p => p.id === gameState.myId);
            if (myPlayer) {
                for (let i = 0; i < 5; i++) {
                    window.addParticle(
                        myPlayer.x * MAP_CONFIG.TILE_SIZE + (Math.random() - 0.5) * 20,
                        myPlayer.y * MAP_CONFIG.TILE_SIZE + (Math.random() - 0.5) * 20,
                        '#00ffff'
                    );
                }
            }
        }
    }
}

/**
 * Show end game screen
 */
function showEndScreen(data) {
    endScreen.classList.remove('hidden');
    if (sessionStorage.getItem('isHost') === 'true') {
        showResetControl();
    }

    // Set title based on winner
    if (data.winner === 'chaos') {
        endTitle.textContent = 'STATION LOST';
        endTitle.style.color = '#ff0000';
    } else if (data.winner === 'crew') {
        endTitle.textContent = 'STATION SAVED';
        endTitle.style.color = '#00ff00';
    } else {
        endTitle.textContent = 'GAME OVER';
    }

    // Role reveals
    roleReveals.innerHTML = '<h3 style="color: #00ffff; text-align: center; margin-bottom: 1rem;">Role Reveals</h3>';

    data.players.forEach(player => {
        const item = document.createElement('div');
        item.className = 'role-reveal-item';

        const header = document.createElement('div');
        header.className = 'role-reveal-header';

        const colorDiv = document.createElement('div');
        colorDiv.className = 'role-reveal-color';
        colorDiv.style.backgroundColor = player.color;

        const nameSpan = document.createElement('span');
        nameSpan.className = 'role-reveal-name';
        nameSpan.textContent = player.name;

        const roleSpan = document.createElement('span');
        roleSpan.className = 'role-reveal-role';
        roleSpan.textContent = formatRole(player.role);

        header.appendChild(colorDiv);
        header.appendChild(nameSpan);
        header.appendChild(roleSpan);

        item.appendChild(header);

        // Ability usage
        if (player.abilityUsageLog && player.abilityUsageLog.length > 0) {
            const usageDiv = document.createElement('div');
            usageDiv.style.marginTop = '0.5rem';
            usageDiv.style.fontSize = '0.8rem';
            usageDiv.style.color = '#888';
            usageDiv.textContent = `Used abilities ${player.abilityUsageLog.length} times`;
            item.appendChild(usageDiv);
        }

        roleReveals.appendChild(item);
    });

    // Event log
    eventLog.innerHTML = '';

    data.eventLog.slice(-20).forEach(event => {
        const item = document.createElement('div');
        item.className = `event-item ${event.type}`;

        const timeStr = formatTime(event.time);
        item.textContent = `[${timeStr}] ${event.event}`;

        eventLog.appendChild(item);
    });
}

/**
 * Format role name
 */
function formatRole(role) {
    return role.split('_').map(word =>
        word.charAt(0).toUpperCase() + word.slice(1)
    ).join(' ');
}

/**
 * Format time
 */
function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// Export functions
window.updateUI = updateUI;
window.showAbilityFeedback = showAbilityFeedback;
window.showCommandError = showCommandError;
window.showConnectionStatus = showConnectionStatus;
window.showResetControl = showResetControl;
window.triggerEnvironmentalEffect = triggerEnvironmentalEffect;
window.showEndScreen = showEndScreen;
