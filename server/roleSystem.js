const { ROLES, ABILITIES } = require('../shared/constants');

// Role definitions with their win conditions
const ROLE_DEFINITIONS = {
    [ROLES.SABOTEUR]: {
        name: 'Saboteur',
        alignment: 'chaos',
        description: 'Destabilizes station systems',
        winCondition: 'stability_zero'
    },
    [ROLES.ENGINEER]: {
        name: 'Engineer',
        alignment: 'crew',
        description: 'Restores station stability',
        winCondition: 'stability_maintained'
    },
    [ROLES.OBSERVER]: {
        name: 'Observer',
        alignment: 'crew',
        description: 'Gains indirect information',
        winCondition: 'stability_maintained'
    },
    [ROLES.CHAOS_VARIABLE]: {
        name: 'Chaos Variable',
        alignment: 'neutral',
        description: 'Unpredictable wildcard',
        winCondition: 'chaos_threshold'
    }
};

// Ability pool - each player gets 2 random abilities
const ABILITY_POOL = [
    ABILITIES.OVERLOAD_PANEL,
    ABILITIES.REROUTE_POWER,
    ABILITIES.SEAL_BULKHEAD,
    ABILITIES.SCAN_RESIDUE,
    ABILITIES.TRIGGER_ALARM,
    ABILITIES.VENT_ATMOSPHERE,
    ABILITIES.BOOST_SYSTEMS,
    ABILITIES.EMERGENCY_LOCKDOWN,
];

// Ability effects based on role - SUBTLE and AMBIGUOUS
const ABILITY_EFFECTS = {
    [ABILITIES.OVERLOAD_PANEL]: {
        [ROLES.SABOTEUR]: { stability: -3, systemGlitch: 0.6, description: 'Panel sparks violently' },
        [ROLES.ENGINEER]: { stability: 2, systemGlitch: 0.1, description: 'Panel flickers briefly' },
        [ROLES.OBSERVER]: { stability: -1, systemGlitch: 0.3, description: 'Panel hums loudly' },
        [ROLES.CHAOS_VARIABLE]: { stability: 0, systemGlitch: 0.8, description: 'Panel behavior unpredictable' },
    },
    [ABILITIES.REROUTE_POWER]: {
        [ROLES.SABOTEUR]: { stability: -2, lightsFlicker: 0.7, description: 'Lights dim across station' },
        [ROLES.ENGINEER]: { stability: 3, lightsFlicker: 0.2, description: 'Power stabilizes momentarily' },
        [ROLES.OBSERVER]: { stability: 0, lightsFlicker: 0.4, description: 'Power fluctuates' },
        [ROLES.CHAOS_VARIABLE]: { stability: -1, lightsFlicker: 0.9, description: 'Erratic power surge' },
    },
    [ABILITIES.SEAL_BULKHEAD]: {
        [ROLES.SABOTEUR]: { stability: -1, doorMalfunction: 0.5, description: 'Door jams partially' },
        [ROLES.ENGINEER]: { stability: 1, doorMalfunction: 0.1, description: 'Door seals smoothly' },
        [ROLES.OBSERVER]: { stability: 0, doorMalfunction: 0.2, description: 'Door mechanism clicks' },
        [ROLES.CHAOS_VARIABLE]: { stability: 0, doorMalfunction: 0.6, description: 'Door behaves oddly' },
    },
    [ABILITIES.SCAN_RESIDUE]: {
        [ROLES.SABOTEUR]: { stability: 0, revealInfo: false, description: 'Scanner shows static' },
        [ROLES.ENGINEER]: { stability: 1, revealInfo: false, description: 'Scanner beeps softly' },
        [ROLES.OBSERVER]: { stability: 0, revealInfo: true, description: 'Scanner displays data' },
        [ROLES.CHAOS_VARIABLE]: { stability: 0, revealInfo: false, description: 'Scanner glitches' },
    },
    [ABILITIES.TRIGGER_ALARM]: {
        [ROLES.SABOTEUR]: { stability: -2, alarmIntensity: 0.8, description: 'Alarm blares loudly' },
        [ROLES.ENGINEER]: { stability: 0, alarmIntensity: 0.3, description: 'Alarm chirps briefly' },
        [ROLES.OBSERVER]: { stability: 0, alarmIntensity: 0.5, description: 'Alarm sounds normally' },
        [ROLES.CHAOS_VARIABLE]: { stability: -1, alarmIntensity: 1.0, description: 'Alarm screams erratically' },
    },
    [ABILITIES.VENT_ATMOSPHERE]: {
        [ROLES.SABOTEUR]: { stability: -4, ventEffect: 0.9, description: 'Violent decompression' },
        [ROLES.ENGINEER]: { stability: 1, ventEffect: 0.2, description: 'Controlled pressure release' },
        [ROLES.OBSERVER]: { stability: -1, ventEffect: 0.4, description: 'Air hisses out' },
        [ROLES.CHAOS_VARIABLE]: { stability: -2, ventEffect: 0.7, description: 'Chaotic venting' },
    },
    [ABILITIES.BOOST_SYSTEMS]: {
        [ROLES.SABOTEUR]: { stability: -1, systemBoost: 0.3, description: 'Systems strain' },
        [ROLES.ENGINEER]: { stability: 4, systemBoost: 0.9, description: 'Systems optimize' },
        [ROLES.OBSERVER]: { stability: 1, systemBoost: 0.5, description: 'Systems respond' },
        [ROLES.CHAOS_VARIABLE]: { stability: 2, systemBoost: 0.4, description: 'Systems fluctuate wildly' },
    },
    [ABILITIES.EMERGENCY_LOCKDOWN]: {
        [ROLES.SABOTEUR]: { stability: -3, lockdownEffect: 0.8, description: 'Lockdown traps players' },
        [ROLES.ENGINEER]: { stability: 2, lockdownEffect: 0.4, description: 'Lockdown contains issue' },
        [ROLES.OBSERVER]: { stability: 0, lockdownEffect: 0.6, description: 'Lockdown activates' },
        [ROLES.CHAOS_VARIABLE]: { stability: 0, lockdownEffect: 1.0, description: 'Lockdown malfunctions' },
    },
};

/**
 * Assign roles to players randomly
 * Ensures balanced distribution
 * Works with 2-8 players
 */
function assignRoles(playerCount) {
    const roles = [];

    // For 2 players: 1 Saboteur, 1 Engineer
    if (playerCount === 2) {
        roles.push(ROLES.SABOTEUR);
        roles.push(ROLES.ENGINEER);
        return shuffleArray(roles);
    }

    // For 3 players: 1 Saboteur, 1 Engineer, 1 Observer/Chaos
    if (playerCount === 3) {
        roles.push(ROLES.SABOTEUR);
        roles.push(ROLES.ENGINEER);
        roles.push(Math.random() < 0.5 ? ROLES.OBSERVER : ROLES.CHAOS_VARIABLE);
        return shuffleArray(roles);
    }

    // For 4+ players: Always include at least 1 Saboteur and 1 Engineer
    roles.push(ROLES.SABOTEUR);
    roles.push(ROLES.ENGINEER);

    // Fill remaining slots
    const remainingRoles = [ROLES.OBSERVER, ROLES.CHAOS_VARIABLE];
    for (let i = 2; i < playerCount; i++) {
        // Add more saboteurs/engineers for balance
        if (i % 3 === 0) {
            roles.push(ROLES.SABOTEUR);
        } else if (i % 3 === 1) {
            roles.push(ROLES.ENGINEER);
        } else {
            roles.push(remainingRoles[Math.floor(Math.random() * remainingRoles.length)]);
        }
    }

    // Shuffle roles
    return shuffleArray(roles);
}

/**
 * Assign 2 random abilities to a player
 */
function assignAbilities() {
    const shuffled = shuffleArray([...ABILITY_POOL]);
    return shuffled.slice(0, 2);
}

/**
 * Execute an ability and return its effects based on the player's role
 * Effects are SUBTLE and AMBIGUOUS
 */
function executeAbility(abilityId, playerRole) {
    if (!ABILITY_EFFECTS[abilityId] || !ABILITY_EFFECTS[abilityId][playerRole]) {
        return { stability: 0, description: 'Nothing happens' };
    }

    return ABILITY_EFFECTS[abilityId][playerRole];
}

/**
 * Shuffle array using Fisher-Yates algorithm
 */
function shuffleArray(array) {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

module.exports = {
    ROLE_DEFINITIONS,
    ABILITY_POOL,
    ABILITY_EFFECTS,
    assignRoles,
    assignAbilities,
    executeAbility,
};
