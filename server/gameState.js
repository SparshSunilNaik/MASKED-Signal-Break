const { GAME_CONFIG, ROLES } = require('../shared/constants');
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
    }

    /**
     * Add a player to the lobby
     */
    addPlayer(socketId, playerName) {
        if (this.players.size >= GAME_CONFIG.MAX_PLAYERS) {
            return { success: false, error: 'Lobby is full' };
        }

        if (this.gameStarted) {
            return { success: false, error: 'Game already in progress' };
        }

        const playerColor = this.getAvailableColor();

        this.players.set(socketId, {
            id: socketId,
            name: playerName || `Player ${this.players.size + 1}`,
            color: playerColor,
            x: 20, // spawn position (will be randomized on game start)
            y: 15,
            role: null, // assigned on game start
            abilities: [], // assigned on game start
            instabilityLevel: 0, // accusations against this player
            abilityUsageLog: [], // track for end screen
            connected: true,
        });

        return { success: true };
    }

    /**
     * Remove a player
     */
    removePlayer(socketId) {
        this.players.delete(socketId);

        // End game if too few players remain
        if (this.gameStarted && this.players.size < GAME_CONFIG.MIN_PLAYERS) {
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
        this.eventLog.push({ time: 0, event: 'Game started', type: 'system' });

        return { success: true };
    }

    /**
     * Update game state (called every server tick)
     */
    update(deltaTime) {
        if (!this.gameStarted || this.gameEnded) return;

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

    /**
     * Move a player
     */
    movePlayer(socketId, x, y) {
        const player = this.players.get(socketId);
        if (!player) return;

        // Simple bounds checking
        player.x = Math.max(0, Math.min(40, x));
        player.y = Math.max(0, Math.min(30, y));
    }

    /**
     * Use an ability
     */
    useAbility(socketId, abilityIndex) {
        const player = this.players.get(socketId);
        if (!player || !this.gameStarted || this.gameEnded) return null;

        const abilityId = player.abilities[abilityIndex];
        if (!abilityId) return null;

        // Execute ability based on player's hidden role
        const effect = executeAbility(abilityId, player.role);

        // Apply stability change
        this.stability = Math.max(
            GAME_CONFIG.MIN_STABILITY,
            Math.min(GAME_CONFIG.MAX_STABILITY, this.stability + effect.stability)
        );

        // Log ability usage
        player.abilityUsageLog.push({
            time: this.elapsedTime,
            ability: abilityId,
            effect: effect.description,
            stabilityChange: effect.stability,
        });

        this.eventLog.push({
            time: this.elapsedTime,
            event: `${player.name} used an ability`,
            type: 'ability',
            player: player.name,
        });

        return effect;
    }

    /**
     * Accuse a player (mark as unstable)
     */
    accusePlayer(accuserSocketId, targetSocketId) {
        const accuser = this.players.get(accuserSocketId);
        const target = this.players.get(targetSocketId);

        if (!accuser || !target || accuserSocketId === targetSocketId) return;

        target.instabilityLevel += 1;

        this.eventLog.push({
            time: this.elapsedTime,
            event: `${accuser.name} marked ${target.name} as unstable`,
            type: 'accusation',
            accuser: accuser.name,
            target: target.name,
        });
    }

    /**
     * Interact with a system
     */
    interactSystem(socketId, systemId) {
        const player = this.players.get(socketId);
        if (!player) return;

        this.systems = interactWithSystem(systemId, this.systems);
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

        this.eventLog.push({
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
