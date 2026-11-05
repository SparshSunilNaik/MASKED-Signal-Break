const { GAME_CONFIG, ROLES } = require('../shared/constants');
const crypto = require('crypto');
const { assignRoles, assignAbilities, executeAbility } = require('./roleSystem');
const { initializeSystems, applyInstabilityEffects, updateSystems, interactWithSystem } = require('./stationSystems');

class GameState {
    constructor() {
        this.reset();
    }

    reset() {
        this.players = new Map(); // socketId -> player data
        this.systems = initializeSystems();
        this.stability = GAME_CONFIG.INITIAL_STABILITY;
        this.gameStarted = false;
        this.gameEnded = false;
        this.startTime = null;
        this.elapsedTime = 0;
        this.winner = null;
        this.eventLog = []; // Track major events for end screen
        this.lastAccusations = new Map();
        this.lastAbilityUse = new Map();
        this.lastMovement = new Map();
        this.reconnectTokens = new Map();
    }

    /**
     * Add a player to the lobby
     */
    addPlayer(socketId, playerName) {
        this.cleanupExpiredPlayers();
        if (this.players.size >= GAME_CONFIG.MAX_PLAYERS) {
            return { success: false, error: 'Lobby is full' };
        }

        if (this.gameStarted) {
            return { success: false, error: 'Game already in progress' };
        }

        const normalizedName = typeof playerName === 'string' ? playerName.trim() : '';
        if (normalizedName.length > GAME_CONFIG.MAX_PLAYER_NAME_LENGTH) {
            return { success: false, error: 'Name is too long' };
        }

        const name = normalizedName || `Player ${this.players.size + 1}`;
        if (Array.from(this.players.values()).some(player => player.name.toLowerCase() === name.toLowerCase())) {
            return { success: false, error: 'That name is already in use' };
        }

        const playerColor = this.getAvailableColor();

        this.players.set(socketId, {
            id: socketId,
            name,
            color: playerColor,
            x: 20, // spawn position (will be randomized on game start)
            y: 15,
            role: null, // assigned on game start
            abilities: [], // assigned on game start
            instabilityLevel: 0, // accusations against this player
            abilityUsageLog: [], // track for end screen
            connected: true,
            reconnectToken: crypto.randomBytes(24).toString('hex'),
            reconnectExpiresAt: null,
        });
        this.reconnectTokens.set(this.players.get(socketId).reconnectToken, socketId);

        return { success: true, reconnectToken: this.players.get(socketId).reconnectToken };
    }

    rebindPlayer(reconnectToken, socketId) {
        this.cleanupExpiredPlayers();
        const oldSocketId = this.reconnectTokens.get(reconnectToken);
        const player = oldSocketId ? this.players.get(oldSocketId) : null;
        if (!player || player.connected || player.reconnectExpiresAt < Date.now()) {
            return { success: false, error: 'Reconnect session is invalid or already active' };
        }

        this.players.delete(oldSocketId);
        player.id = socketId;
        player.connected = true;
        player.reconnectExpiresAt = null;
        this.players.set(socketId, player);
        this.reconnectTokens.set(reconnectToken, socketId);
        return { success: true, player, oldSocketId };
    }

    /**
     * Remove a player
     */
    removePlayer(socketId) {
        const player = this.players.get(socketId);
        if (player && this.gameStarted && !this.gameEnded) {
            player.connected = false;
            player.reconnectExpiresAt = Date.now() + GAME_CONFIG.RECONNECT_GRACE_PERIOD;
        } else {
            if (player) this.reconnectTokens.delete(player.reconnectToken);
            this.players.delete(socketId);
        }

        // End game if too few players remain
        if (this.gameStarted && Array.from(this.players.values()).filter(player => player.connected).length < GAME_CONFIG.MIN_PLAYERS) {
            this.endGame('insufficient_players');
        }
    }

    /**
     * Start the game
     */
    startGame() {
        if (this.players.size < GAME_CONFIG.MIN_PLAYERS) {
            return { success: false, error: `Need at least ${GAME_CONFIG.MIN_PLAYERS} players` };
        }

        if (this.players.size > GAME_CONFIG.MAX_PLAYERS) {
            return { success: false, error: `Maximum ${GAME_CONFIG.MAX_PLAYERS} players` };
        }

        // Assign roles
        const roles = assignRoles(this.players.size);
        let roleIndex = 0;

        // Randomize spawn positions
        const spawnPoints = this.generateSpawnPoints(this.players.size);
        let spawnIndex = 0;

        this.players.forEach((player, socketId) => {
            player.role = roles[roleIndex++];
            player.abilities = assignAbilities();
            player.x = spawnPoints[spawnIndex].x;
            player.y = spawnPoints[spawnIndex].y;
            spawnIndex++;
        });

        this.gameStarted = true;
        this.startTime = Date.now();
        this.stability = GAME_CONFIG.INITIAL_STABILITY;
        this.logEvent({ time: 0, event: 'Game started', type: 'system' });

        return { success: true };
    }

    /**
     * Update game state (called every server tick)
     */
    update(deltaTime) {
        if (!this.gameStarted || this.gameEnded) return;

        this.cleanupExpiredPlayers();
        this.elapsedTime += deltaTime;

        // Update systems
        const playersArray = Array.from(this.players.values());
        this.systems = updateSystems(this.systems, this.stability, deltaTime);
        this.systems = applyInstabilityEffects(this.systems, playersArray);

        // Check win conditions
        this.checkWinConditions();

        // Check time limit
        if (this.elapsedTime >= GAME_CONFIG.MATCH_DURATION) {
            this.endGame('time_limit');
        }
    }

    cleanupExpiredPlayers(now = Date.now()) {
        for (const [socketId, player] of this.players) {
            if (!player.connected && player.reconnectExpiresAt <= now) {
                this.reconnectTokens.delete(player.reconnectToken);
                this.players.delete(socketId);
            }
        }
    }

    logEvent(event) {
        this.eventLog.push(event);
        if (this.eventLog.length > GAME_CONFIG.MAX_EVENT_LOG_ENTRIES) {
            this.eventLog.splice(0, this.eventLog.length - GAME_CONFIG.MAX_EVENT_LOG_ENTRIES);
        }
    }

    /**
     * Move a player
     */
    movePlayer(socketId, x, y) {
        const player = this.players.get(socketId);
        if (!player || !this.gameStarted || this.gameEnded) {
            return { success: false, error: 'Game is not active' };
        }
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return { success: false, error: 'Invalid movement coordinates' };
        }
        const now = Date.now();
        const lastMovement = this.lastMovement.get(socketId) || 0;
        if (now - lastMovement < 40) {
            return { success: false, error: 'Movement updates are too frequent' };
        }
        this.lastMovement.set(socketId, now);
        if (Math.hypot(x - player.x, y - player.y) > GAME_CONFIG.MAX_MOVEMENT_STEP) {
            return { success: false, error: 'Movement step is too large' };
        }

        player.x = Math.max(0, Math.min(GAME_CONFIG.MAP_WIDTH, x));
        player.y = Math.max(0, Math.min(GAME_CONFIG.MAP_HEIGHT, y));
        return { success: true };
    }

    /**
     * Use an ability
     */
    useAbility(socketId, abilityIndex) {
        const player = this.players.get(socketId);
        if (!player || !this.gameStarted || this.gameEnded) {
            return { success: false, error: 'Game is not active' };
        }
        if (!Number.isInteger(abilityIndex) || abilityIndex < 0 || abilityIndex >= player.abilities.length) {
            return { success: false, error: 'Invalid ability' };
        }

        const abilityId = player.abilities[abilityIndex];
        if (!abilityId) return { success: false, error: 'Invalid ability' };
        const now = Date.now();
        const lastUse = this.lastAbilityUse.get(socketId) || 0;
        if (now - lastUse < GAME_CONFIG.ABILITY_COOLDOWN) {
            return { success: false, error: 'Ability is on cooldown' };
        }
        this.lastAbilityUse.set(socketId, now);

        // Execute ability based on player's hidden role
        const effect = executeAbility(abilityId, player.role);

        // Apply stability change
        this.stability = Math.max(
            GAME_CONFIG.MIN_STABILITY,
            Math.min(GAME_CONFIG.MAX_STABILITY, this.stability + effect.stability)
        );
        this.applyAbilityEffect(player, effect);

        // Log ability usage
        player.abilityUsageLog.push({
            time: this.elapsedTime,
            ability: abilityId,
            effect: effect.description,
            stabilityChange: effect.stability,
        });

        this.logEvent({
            time: this.elapsedTime,
            event: `${player.name} used an ability`,
            type: 'ability',
            player: player.name,
        });

        return { success: true, effect };
    }

    applyAbilityEffect(player, effect) {
        const nearbySystems = this.systems
            .map((system, index) => ({
                system,
                index,
                distance: Math.hypot(system.x - player.x, system.y - player.y),
            }))
            .sort((a, b) => a.distance - b.distance);
        const updateNearest = (types, state, malfunctionLevel) => {
            const candidate = nearbySystems.find(item => types.includes(item.system.type));
            if (!candidate) return;
            const updated = { ...candidate.system };
            if (state) updated.state = state;
            if (malfunctionLevel !== undefined) {
                updated.malfunctionLevel = Math.max(updated.malfunctionLevel, malfunctionLevel);
            }
            updated.lastInteraction = Date.now();
            this.systems[candidate.index] = updated;
        };

        if (effect.systemGlitch !== undefined) {
            updateNearest(['console', 'power', 'comms'], 'glitching', effect.systemGlitch > 0.5 ? 2 : 1);
        }
        if (effect.lightsFlicker !== undefined) {
            updateNearest(['light', 'alarm'], 'flickering', effect.lightsFlicker > 0.5 ? 2 : 1);
        }
        if (effect.doorMalfunction !== undefined) {
            updateNearest(['door'], effect.doorMalfunction > 0.5 ? 'stuck' : 'flickering', effect.doorMalfunction > 0.5 ? 2 : 1);
        }
        if (effect.alarmIntensity !== undefined) {
            updateNearest(['alarm'], effect.alarmIntensity > 0.5 ? 'on' : 'flickering', effect.alarmIntensity > 0.5 ? 2 : 1);
        }
        if (effect.ventEffect !== undefined) {
            updateNearest(['life_support', 'airlock'], effect.ventEffect > 0.5 ? 'malfunctioning' : 'flickering', effect.ventEffect > 0.5 ? 2 : 1);
        }
        if (effect.systemBoost !== undefined) {
            updateNearest(['power', 'life_support', 'comms'], effect.systemBoost > 0.5 ? 'optimized' : 'active', effect.systemBoost > 0.5 ? 0 : 1);
        }
        if (effect.lockdownEffect !== undefined) {
            updateNearest(['door', 'airlock'], effect.lockdownEffect > 0.5 ? 'locked' : 'sealed', effect.lockdownEffect > 0.5 ? 2 : 1);
        }
    }

    /**
     * Accuse a player (mark as unstable)
     */
    accusePlayer(accuserSocketId, targetSocketId) {
        const accuser = this.players.get(accuserSocketId);
        const target = this.players.get(targetSocketId);

        if (!accuser || !target || accuserSocketId === targetSocketId || !this.gameStarted || this.gameEnded) {
            return { success: false, error: 'Invalid accusation' };
        }
        if (Math.hypot(accuser.x - target.x, accuser.y - target.y) > GAME_CONFIG.ACCUSATION_RANGE) {
            return { success: false, error: 'Target is out of range' };
        }
        const accusationKey = `${accuserSocketId}:${targetSocketId}`;
        const lastAccusation = this.lastAccusations.get(accusationKey) || 0;
        if (Date.now() - lastAccusation < GAME_CONFIG.ACCUSATION_COOLDOWN) {
            return { success: false, error: 'Accusation is on cooldown' };
        }
        this.lastAccusations.set(accusationKey, Date.now());

        target.instabilityLevel += 1;

        this.logEvent({
            time: this.elapsedTime,
            event: `${accuser.name} marked ${target.name} as unstable`,
            type: 'accusation',
            accuser: accuser.name,
            target: target.name,
        });
        return { success: true };
    }

    /**
     * Interact with a system
     */
    interactSystem(socketId, systemId) {
        const player = this.players.get(socketId);
        if (!player || !this.gameStarted || this.gameEnded) {
            return { success: false, error: 'Game is not active' };
        }
        const system = this.systems.find(candidate => candidate.id === systemId);
        if (!system || !Number.isFinite(system.x) || !Number.isFinite(system.y)) {
            return { success: false, error: 'Invalid system' };
        }
        if (Math.hypot(player.x - system.x, player.y - system.y) * 32 > GAME_CONFIG.INTERACTION_RANGE) {
            return { success: false, error: 'System is out of range' };
        }

        this.systems = interactWithSystem(systemId, this.systems);
        return { success: true };
    }

    /**
     * Check win conditions
     */
    checkWinConditions() {
        // Saboteur wins if stability reaches zero
        if (this.stability <= GAME_CONFIG.MIN_STABILITY) {
            this.endGame('stability_zero');
            return;
        }

        // Crew wins if stability is maintained above 70 for last 2 minutes
        const timeRemaining = GAME_CONFIG.MATCH_DURATION - this.elapsedTime;
        if (this.stability >= 70 && timeRemaining <= 120) {
            this.endGame('stability_maintained');
            return;
        }
    }

    /**
     * End the game
     */
    endGame(reason) {
        if (this.gameEnded) return;

        this.gameEnded = true;
        this.winner = this.determineWinner(reason);

        this.logEvent({
            time: this.elapsedTime,
            event: `Game ended: ${reason}`,
            type: 'system',
        });
    }

    /**
     * Determine winner based on end reason
     */
    determineWinner(reason) {
        if (reason === 'stability_zero') {
            return 'chaos'; // Saboteur and Chaos Variable win
        } else if (reason === 'stability_maintained') {
            return 'crew'; // Engineer and Observer win
        } else {
            // Time limit or insufficient players - determine by current stability
            return this.stability >= 50 ? 'crew' : 'chaos';
        }
    }

    /**
     * Get game state for clients (with role hidden)
     */
    getClientState(socketId) {
        const player = this.players.get(socketId);

        return {
            players: Array.from(this.players.values()).map(p => ({
                id: p.id,
                name: p.name,
                color: p.color,
                x: p.x,
                y: p.y,
                instabilityLevel: p.instabilityLevel,
                // Role is NEVER sent to client
            })),
            systems: this.systems,
            stability: this.stability,
            gameStarted: this.gameStarted,
            gameEnded: this.gameEnded,
            elapsedTime: this.elapsedTime,
            // Send player's own abilities (without role)
            myAbilities: player ? player.abilities : [],
            myId: socketId,
        };
    }

    /**
     * Get end game reveal data
     */
    getEndGameData() {
        return {
            winner: this.winner,
            players: Array.from(this.players.values()).map(p => ({
                name: p.name,
                role: p.role, // NOW we reveal roles
                color: p.color,
                abilityUsageLog: p.abilityUsageLog,
                instabilityLevel: p.instabilityLevel,
            })),
            eventLog: this.eventLog,
            finalStability: this.stability,
            duration: this.elapsedTime,
        };
    }

    /**
     * Generate random spawn points
     */
    generateSpawnPoints(count) {
        const points = [];
        const rooms = [
            { x: 20, y: 5 },   // Bridge
            { x: 5, y: 20 },   // Engineering
            { x: 35, y: 10 },  // Life Support
            { x: 35, y: 25 },  // Comms
            { x: 15, y: 15 },  // Central Hall
            { x: 25, y: 15 },  // Central Hall
            { x: 15, y: 25 },  // Lower Hall
            { x: 25, y: 25 },  // Lower Hall
        ];

        for (let i = 0; i < count; i++) {
            points.push(rooms[i % rooms.length]);
        }

        return points;
    }

    /**
     * Get available player color
     */
    getAvailableColor() {
        const usedColors = new Set(Array.from(this.players.values()).map(p => p.color));
        const { COLORS } = require('../shared/constants');

        for (const color of COLORS.PLAYER_COLORS) {
            if (!usedColors.has(color)) {
                return color;
            }
        }

        return COLORS.PLAYER_COLORS[0]; // fallback
    }
}

module.exports = GameState;
