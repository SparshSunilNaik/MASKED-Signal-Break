const { SYSTEMS, MAP_CONFIG } = require('../shared/constants');

/**
 * Station system definitions with positions on the map
 */
const STATION_SYSTEMS = [
    // Bridge
    { id: 'bridge_console_1', type: SYSTEMS.CONSOLE, x: 20, y: 5, room: 'bridge', state: 'normal' },
    { id: 'bridge_console_2', type: SYSTEMS.CONSOLE, x: 22, y: 5, room: 'bridge', state: 'normal' },

    // Engineering
    { id: 'eng_power_1', type: SYSTEMS.POWER, x: 5, y: 20, room: 'engineering', state: 'normal' },
    { id: 'eng_power_2', type: SYSTEMS.POWER, x: 8, y: 20, room: 'engineering', state: 'normal' },

    // Life Support
    { id: 'life_support_1', type: SYSTEMS.LIFE_SUPPORT, x: 35, y: 10, room: 'life_support', state: 'normal' },

    // Comms Array
    { id: 'comms_1', type: SYSTEMS.COMMS, x: 35, y: 25, room: 'comms', state: 'normal' },

    // Doors (distributed)
    { id: 'door_bridge_hall', type: SYSTEMS.DOOR, x: 20, y: 10, room: 'hallway', state: 'open' },
    { id: 'door_eng_hall', type: SYSTEMS.DOOR, x: 10, y: 20, room: 'hallway', state: 'open' },
    { id: 'door_life_hall', type: SYSTEMS.DOOR, x: 30, y: 10, room: 'hallway', state: 'open' },
    { id: 'door_comms_hall', type: SYSTEMS.DOOR, x: 30, y: 25, room: 'hallway', state: 'open' },

    // Alarms
    { id: 'alarm_bridge', type: SYSTEMS.ALARM, x: 20, y: 3, room: 'bridge', state: 'off' },
    { id: 'alarm_eng', type: SYSTEMS.ALARM, x: 5, y: 18, room: 'engineering', state: 'off' },

    // Airlock
    { id: 'airlock_1', type: SYSTEMS.AIRLOCK, x: 15, y: 28, room: 'airlock', state: 'sealed' },
];

/**
 * Initialize station systems
 */
function initializeSystems() {
    return STATION_SYSTEMS.map(system => ({
        ...system,
        malfunctionLevel: 0, // 0 = normal, 1 = glitching, 2 = broken
        lastInteraction: null,
    }));
}

/**
 * Apply environmental effects based on player instability
 * Systems near unstable players malfunction
 */
function applyInstabilityEffects(systems, players) {
    const updatedSystems = [...systems];

    players.forEach(player => {
        if (player.instabilityLevel >= 3) {
            // Find nearby systems
            updatedSystems.forEach(system => {
                const distance = Math.sqrt(
                    Math.pow(system.x - player.x, 2) + Math.pow(system.y - player.y, 2)
                );

                if (distance < 5) { // within 5 tiles
                    // Increase malfunction chance
                    if (Math.random() < 0.3) {
                        system.malfunctionLevel = Math.min(2, system.malfunctionLevel + 1);

                        // Apply specific effects based on system type
                        if (system.type === SYSTEMS.DOOR && system.state === 'open') {
                            system.state = Math.random() < 0.5 ? 'stuck' : 'flickering';
                        } else if (system.type === SYSTEMS.LIGHT) {
                            system.state = 'flickering';
                        } else if (system.type === SYSTEMS.CONSOLE) {
                            system.state = 'glitching';
                        }
                    }
                }
            });
        }
    });

    return updatedSystems;
}

/**
 * Update system states based on stability and time
 */
function updateSystems(systems, stability, deltaTime) {
    return systems.map(system => {
        const updated = { ...system };

        // Low stability causes random malfunctions
        if (stability < 30 && Math.random() < 0.05) {
            updated.malfunctionLevel = Math.min(2, updated.malfunctionLevel + 1);
        }

        // High stability slowly repairs systems
        if (stability > 70 && updated.malfunctionLevel > 0 && Math.random() < 0.02) {
            updated.malfunctionLevel = Math.max(0, updated.malfunctionLevel - 1);
            updated.state = 'normal';
        }

        // Flickering lights
        if (updated.type === SYSTEMS.LIGHT && updated.state === 'flickering') {
            // Random flicker pattern
            if (Math.random() < 0.1) {
                updated.state = Math.random() < 0.5 ? 'off' : 'on';
            }
        }

        return updated;
    });
}

/**
 * Interact with a system
 */
function interactWithSystem(systemId, systems) {
    const systemIndex = systems.findIndex(s => s.id === systemId);
    if (systemIndex === -1) return systems;

    const updatedSystems = [...systems];
    const system = { ...updatedSystems[systemIndex] };

    // Basic interactions
    if (system.type === SYSTEMS.DOOR) {
        if (system.state === 'open') {
            system.state = 'closed';
        } else if (system.state === 'closed') {
            system.state = 'open';
        }
        // Stuck doors don't respond
    }

    system.lastInteraction = Date.now();
    updatedSystems[systemIndex] = system;

    return updatedSystems;
}

module.exports = {
    STATION_SYSTEMS,
    initializeSystems,
    applyInstabilityEffects,
    updateSystems,
    interactWithSystem,
};
