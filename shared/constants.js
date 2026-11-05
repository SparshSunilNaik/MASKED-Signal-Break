// Shared game constants between server and client

const GAME_CONFIG = {
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 8,
  MATCH_DURATION: 600, // 10 minutes in seconds
  SERVER_TICK_RATE: 20, // 20 Hz server updates
  CLIENT_FPS: 60,

  PLAYER_SPEED: 150, // pixels per second
  INTERACTION_RANGE: 80, // pixels
  MAX_MOVEMENT_STEP: 2, // tiles per client command
  ACCUSATION_RANGE: 5, // tiles
  ACCUSATION_COOLDOWN: 3000, // milliseconds
  ABILITY_COOLDOWN: 1000, // milliseconds
  MAX_PLAYER_NAME_LENGTH: 20,
  RECONNECT_GRACE_PERIOD: 5 * 60 * 1000,
  MAX_EVENT_LOG_ENTRIES: 200,

  INITIAL_STABILITY: 100,
  MAX_STABILITY: 100,
  MIN_STABILITY: 0,

  INSTABILITY_THRESHOLD: 3, // accusations needed for environmental effects
};

const ROLES = {
  SABOTEUR: 'saboteur',
  ENGINEER: 'engineer',
  OBSERVER: 'observer',
  CHAOS_VARIABLE: 'chaos_variable'
};

const ABILITIES = {
  OVERLOAD_PANEL: 'overload_panel',
  REROUTE_POWER: 'reroute_power',
  SEAL_BULKHEAD: 'seal_bulkhead',
  SCAN_RESIDUE: 'scan_residue',
  TRIGGER_ALARM: 'trigger_alarm',
  VENT_ATMOSPHERE: 'vent_atmosphere',
  BOOST_SYSTEMS: 'boost_systems',
  EMERGENCY_LOCKDOWN: 'emergency_lockdown',
};

const SYSTEMS = {
  DOOR: 'door',
  LIGHT: 'light',
  CONSOLE: 'console',
  POWER: 'power',
  COMMS: 'comms',
  LIFE_SUPPORT: 'life_support',
  ALARM: 'alarm',
  AIRLOCK: 'airlock',
};

const MAP_CONFIG = {
  TILE_SIZE: 32,
  MAP_WIDTH: 40, // tiles
  MAP_HEIGHT: 30, // tiles
};

const COLORS = {
  PLAYER_COLORS: [
    '#FF6B6B', // red
    '#4ECDC4', // cyan
    '#FFE66D', // yellow
    '#95E1D3', // mint
    '#F38181', // pink
    '#AA96DA', // purple
    '#FCBAD3', // light pink
    '#A8E6CF', // light green
  ],
  EMERGENCY_RED: '#FF0000',
  ALARM_YELLOW: '#FFFF00',
  SYSTEM_BLUE: '#00FFFF',
};

// Export for both Node.js and browser
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GAME_CONFIG,
    ROLES,
    ABILITIES,
    SYSTEMS,
    MAP_CONFIG,
    COLORS,
  };
}
