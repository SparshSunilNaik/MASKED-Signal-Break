// Shared game constants between server and browser.
// Loaded with require() on the server and with a plain <script> tag in the browser.
(function (root) {
  const GAME_CONFIG = {
    MIN_PLAYERS: 3,
    MAX_PLAYERS: 12,
    SERVER_TICK_RATE: 20,
    MAX_PLAYER_NAME_LENGTH: 16,
    RECONNECT_GRACE_PERIOD: 60 * 1000, // ms a disconnected player keeps their seat mid-match
    LOBBY_RECONNECT_GRACE: 15 * 1000,

    TILE: 48, // world pixels per map tile
    PLAYER_RADIUS: 15, // collision radius in pixels
    BASE_SPEED: 230, // pixels per second at speed multiplier 1

    USE_RANGE: 1.6, // tiles
    REPORT_RANGE: 3.2, // tiles
    VENT_RANGE: 1.3, // tiles
    BUTTON_RANGE: 2.6, // tiles

    MIN_TASK_DURATION: 1800, // ms a task must stay open before the server accepts completion
    SABOTAGE_COOLDOWN: 30, // seconds
    REACTOR_COUNTDOWN: 45, // seconds before a reactor meltdown ends the match
    REACTOR_HOLD_TIME: 1.2, // seconds both pads must be held together
    EMERGENCY_START_COOLDOWN: 15, // seconds after a round starts before the button works
    MEETING_RESULTS_TIME: 5, // seconds the vote tally is shown
    EJECTION_TIME: 6, // seconds the ejection scene plays
    ROLE_REVEAL_TIME: 5, // seconds the role intro is shown
    VENT_COOLDOWN: 0.6, // seconds between vent actions
    LIGHTS_VISION: 0.35, // crew vision multiplier while lights are sabotaged

    SIGNAL_MAX: 3, // health bars; a shock removes one, zero means flatlined
    DOOR_SEAL_TIME: 10, // seconds a sealed room stays shut
    DOOR_COOLDOWN: 25, // seconds between door seals
    SHOCK_RANGE: 6, // tiles from the panel a Corrupted repair can reach
    CHARGE_TRIGGER_RANGE: 1.4, // tiles: walking this close to a charged panel sets it off
    HEAL_COOLDOWN: 20, // seconds between Med Bay vitals scans per player
    FAULT_MIN_GAP: 35, // seconds between random station faults
    FAULT_MAX_GAP: 60,
    FIRST_FAULT_DELAY: 25, // seconds into a round before faults can start
  };

  // Host-tunable match settings: default value and allowed range.
  const SETTINGS_SCHEMA = {
    corrupted: { label: 'Corrupted', min: 1, max: 3, step: 1, default: 1 },
    faults: { label: 'Station faults', type: 'bool', default: true },
    tellCorrupted: { label: 'Tell the Corrupted when they find out', type: 'bool', default: true },
    tasksPerPlayer: { label: 'Tasks per player', min: 2, max: 8, step: 1, default: 5 },
    discussionTime: { label: 'Discussion time', min: 0, max: 120, step: 15, default: 30, unit: 's' },
    votingTime: { label: 'Voting time', min: 15, max: 180, step: 15, default: 60, unit: 's' },
    emergencyMeetings: { label: 'Emergency meetings', min: 0, max: 3, step: 1, default: 1 },
    playerSpeed: { label: 'Player speed', min: 0.75, max: 1.5, step: 0.25, default: 1, unit: 'x' },
    crewVision: { label: 'Crew vision', min: 0.5, max: 1.5, step: 0.25, default: 1, unit: 'x' },
    confirmEjects: { label: 'Confirm ejects', type: 'bool', default: true },
  };

  // Everyone is told they are crew. The Corrupted only learn the truth when one
  // of their repairs shocks somebody.
  const ROLES = {
    CREW: 'crew',
    CORRUPTED: 'corrupted',
  };

  // Twelve original suit colours. `dark` is used for shading.
  const COLORS = [
    { id: 'crimson', name: 'Crimson', hex: '#ff4d5e', dark: '#a8243a' },
    { id: 'ember', name: 'Ember', hex: '#ff8a3d', dark: '#b4501a' },
    { id: 'solar', name: 'Solar', hex: '#ffd23f', dark: '#b28a12' },
    { id: 'lime', name: 'Lime', hex: '#9be35b', dark: '#5a9a2a' },
    { id: 'jade', name: 'Jade', hex: '#2ed396', dark: '#16875d' },
    { id: 'teal', name: 'Teal', hex: '#22c3c9', dark: '#11797e' },
    { id: 'azure', name: 'Azure', hex: '#3d8bff', dark: '#1d4fae' },
    { id: 'violet', name: 'Violet', hex: '#8f5bff', dark: '#5130b0' },
    { id: 'orchid', name: 'Orchid', hex: '#e05bd6', dark: '#932a8b' },
    { id: 'rose', name: 'Rose', hex: '#ff9cc2', dark: '#c25b84' },
    { id: 'bone', name: 'Bone', hex: '#e8e1d4', dark: '#9c9385' },
    { id: 'graphite', name: 'Graphite', hex: '#6b7588', dark: '#3a4150' },
  ];

  // Mask face plates players can choose in the lobby.
  const MASKS = ['Visor', 'Oni', 'Fox', 'Ghost', 'Glyph', 'Cyclops'];

  const SABOTAGES = {
    lights: { label: 'Cut the lights', critical: false },
    comms: { label: 'Jam comms', critical: false },
    reactor: { label: 'Reactor meltdown', critical: true },
  };

  const exported = { GAME_CONFIG, SETTINGS_SCHEMA, ROLES, COLORS, MASKS, SABOTAGES };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    root.SB = Object.assign(root.SB || {}, exported);
  }
})(typeof window !== 'undefined' ? window : globalThis);
