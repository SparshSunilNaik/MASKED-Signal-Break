// Relay Station Kestrel — the shared station layout.
// Everything here is in tile units unless a name says "Px". Server uses it for
// authoritative collision and range checks; the browser uses it for prediction
// and rendering, so both always agree on the geometry.
(function (root) {
  const TILE = 48;
  const WIDTH = 70;
  const HEIGHT = 47;

  // Rooms (named spaces) — floor tint and accent drive the renderer.
  const ROOMS = [
    { id: 'engine', name: 'Engine Room', x: 5, y: 3, w: 12, h: 9, floor: '#232c3f', accent: '#ff8a3d' },
    { id: 'signal', name: 'Signal Array', x: 29, y: 2, w: 12, h: 8, floor: '#1f2c42', accent: '#3ef0ff' },
    { id: 'comms', name: 'Comms', x: 53, y: 3, w: 11, h: 9, floor: '#232a42', accent: '#8f5bff' },
    { id: 'reactor', name: 'Reactor', x: 3, y: 15, w: 12, h: 14, floor: '#2b2733', accent: '#ff4d5e' },
    { id: 'command', name: 'Command Deck', x: 27, y: 15, w: 16, h: 13, floor: '#212f45', accent: '#3ef0ff' },
    { id: 'medbay', name: 'Med Bay', x: 55, y: 16, w: 11, h: 11, floor: '#20333a', accent: '#4dff9c' },
    { id: 'power', name: 'Power Junction', x: 17, y: 27, w: 7, h: 6, floor: '#2e2b22', accent: '#ffd23f' },
    { id: 'hydro', name: 'Hydroponics', x: 5, y: 34, w: 14, h: 10, floor: '#1f342b', accent: '#9be35b' },
    { id: 'cargo', name: 'Cargo Hold', x: 26, y: 33, w: 18, h: 11, floor: '#2c2c31', accent: '#ffb547' },
    { id: 'quarters', name: 'Crew Quarters', x: 50, y: 33, w: 13, h: 10, floor: '#2a2637', accent: '#e05bd6' },
  ];

  // Corridors join rooms. They have no room id ("Corridor").
  const CORRIDORS = [
    { x: 17, y: 5, w: 12, h: 3 }, // engine -> signal
    { x: 41, y: 5, w: 12, h: 3 }, // signal -> comms
    { x: 8, y: 12, w: 4, h: 3 }, // engine -> reactor
    { x: 33, y: 10, w: 4, h: 5 }, // signal -> command
    { x: 15, y: 20, w: 12, h: 4 }, // reactor -> command
    { x: 43, y: 20, w: 12, h: 4 }, // command -> medbay
    { x: 57, y: 12, w: 4, h: 4 }, // comms -> medbay
    { x: 19, y: 24, w: 3, h: 3 }, // west corridor -> power
    { x: 8, y: 29, w: 4, h: 5 }, // reactor -> hydro
    { x: 33, y: 28, w: 4, h: 5 }, // command -> cargo
    { x: 19, y: 37, w: 7, h: 3 }, // hydro -> cargo
    { x: 44, y: 37, w: 6, h: 3 }, // cargo -> quarters
    { x: 58, y: 27, w: 4, h: 6 }, // medbay -> quarters
  ];

  // Solid furniture. Players collide with these; the renderer draws them.
  const BLOCKERS = [
    { type: 'table', x: 33, y: 20, w: 4, h: 3 },
    { type: 'core', x: 7, y: 20, w: 4, h: 4 },
    { type: 'crate', x: 30, y: 36, w: 2, h: 2 },
    { type: 'crate', x: 38, y: 39, w: 3, h: 2 },
    { type: 'crate', x: 27, y: 41, w: 2, h: 2 },
    { type: 'planter', x: 8, y: 37, w: 3, h: 4 },
    { type: 'planter', x: 13, y: 37, w: 3, h: 4 },
    { type: 'bed', x: 61, y: 18, w: 3, h: 2 },
    { type: 'bed', x: 61, y: 22, w: 3, h: 2 },
    { type: 'bunk', x: 52, y: 36, w: 2, h: 3 },
    { type: 'bunk', x: 59, y: 36, w: 2, h: 3 },
    { type: 'engine', x: 7, y: 6, w: 3, h: 3 },
    { type: 'engine', x: 12, y: 6, w: 3, h: 3 },
    { type: 'dish', x: 33, y: 4, w: 4, h: 3 },
    { type: 'server', x: 55, y: 8, w: 2, h: 3 },
    { type: 'generator', x: 18, y: 30, w: 2, h: 2 },
  ];

  // Task stations. `wall` panels sit on the top wall of a room; `pad` sits on the floor.
  const STATIONS = [
    { id: 'eng_align', room: 'engine', x: 8.5, y: 3.5, kind: 'align_array', name: 'Align Thrusters' },
    { id: 'eng_coolant', room: 'engine', x: 14.5, y: 3.5, kind: 'purge_coolant', name: 'Purge Coolant' },
    { id: 'sig_tune', room: 'signal', x: 30.5, y: 2.5, kind: 'tune_signal', name: 'Tune Relay' },
    { id: 'sig_dial', room: 'signal', x: 39.5, y: 2.5, kind: 'calibrate_dial', name: 'Calibrate Dish' },
    { id: 'com_wires', room: 'comms', x: 55.5, y: 3.5, kind: 'reroute_wires', name: 'Patch Uplink' },
    { id: 'com_seq', room: 'comms', x: 58.5, y: 3.5, kind: 'sequence_pad', name: 'Decrypt Transmission' },
    { id: 'rea_seq', room: 'reactor', x: 5.5, y: 15.5, kind: 'sequence_pad', name: 'Core Start Sequence' },
    { id: 'rea_dial', room: 'reactor', x: 12.5, y: 15.5, kind: 'calibrate_dial', name: 'Balance Core Output' },
    { id: 'cmd_fuses', room: 'command', x: 29.5, y: 15.5, kind: 'swap_fuses', name: 'Replace Nav Fuses' },
    { id: 'cmd_seq', room: 'command', x: 40.5, y: 15.5, kind: 'sequence_pad', name: 'Sync Navigation' },
    { id: 'med_dial', room: 'medbay', x: 55.5, y: 16.5, kind: 'calibrate_dial', name: 'Calibrate Scanner' },
    { id: 'med_wires', room: 'medbay', x: 63.5, y: 16.5, kind: 'reroute_wires', name: 'Rewire Monitors' },
    { id: 'pow_wires', room: 'power', x: 17.5, y: 27.5, kind: 'reroute_wires', name: 'Reroute Power' },
    { id: 'hyd_align', room: 'hydro', x: 6.5, y: 34.5, kind: 'align_array', name: 'Mix Nutrients' },
    { id: 'hyd_fuses', room: 'hydro', x: 16.5, y: 34.5, kind: 'swap_fuses', name: 'Replace Grow Lamps' },
    { id: 'car_wires', room: 'cargo', x: 28.5, y: 33.5, kind: 'reroute_wires', name: 'Wire Cargo Lift' },
    { id: 'car_align', room: 'cargo', x: 38.5, y: 33.5, kind: 'align_array', name: 'Balance Load' },
    { id: 'car_coolant', room: 'cargo', x: 41.5, y: 33.5, kind: 'purge_coolant', name: 'Pressurize Hold' },
    { id: 'qua_fuses', room: 'quarters', x: 52.5, y: 33.5, kind: 'swap_fuses', name: 'Life Support Fuses' },
    { id: 'qua_dial', room: 'quarters', x: 55.5, y: 33.5, kind: 'calibrate_dial', name: 'Set Thermostat' },
  ];

  // Sabotage repair points.
  const FIXES = [
    { id: 'fix_lights', room: 'power', x: 22.5, y: 27.5, sabotage: 'lights', kind: 'fix_lights', name: 'Restore Lights', mount: 'wall' },
    { id: 'fix_comms', room: 'comms', x: 61.5, y: 3.5, sabotage: 'comms', kind: 'tune_signal', name: 'Reboot Comms', mount: 'wall' },
    {
      id: 'fix_reactor_a',
      room: 'reactor',
      x: 4.5,
      y: 18.5,
      sabotage: 'reactor',
      kind: 'stabilize_reactor',
      name: 'Reactor Stabilizer A',
      mount: 'pad',
    },
    {
      id: 'fix_reactor_b',
      room: 'reactor',
      x: 12.5,
      y: 26.5,
      sabotage: 'reactor',
      kind: 'stabilize_reactor',
      name: 'Reactor Stabilizer B',
      mount: 'pad',
    },
  ];

  // Med Bay scanner: restores one signal bar. Not a task, so it never shocks anyone.
  const VITALS = { id: 'med_vitals', room: 'medbay', x: 58.5, y: 21.5, kind: 'align_array', name: 'Vitals Scanner', mount: 'pad' };

  // Comms console that prints the station's signal log: where repairs finished and
  // where shocks landed, with times but no names. Evidence, not answers.
  const LOG_CONSOLE = { id: 'com_log', room: 'comms', x: 60.5, y: 8.5, name: 'Signal Log', mount: 'pad' };

  // Conduits (vents) for infiltrators. Each links to every other vent in its group.
  const VENTS = [
    { id: 'v_eng', x: 15.5, y: 10.5, group: 'west' },
    { id: 'v_rea', x: 12.5, y: 18.5, group: 'west' },
    { id: 'v_pow', x: 22.5, y: 31.5, group: 'west' },
    { id: 'v_sig', x: 39.5, y: 8.5, group: 'east' },
    { id: 'v_com', x: 62.5, y: 10.5, group: 'east' },
    { id: 'v_med', x: 56.5, y: 25.5, group: 'east' },
    { id: 'v_hyd', x: 17.5, y: 42.5, group: 'south' },
    { id: 'v_car', x: 42.5, y: 42.5, group: 'south' },
    { id: 'v_qua', x: 61.5, y: 41.5, group: 'south' },
  ];

  const EMERGENCY_BUTTON = { x: 35, y: 21.5 };
  const SPAWN_CENTER = { x: 35, y: 21.5 };
  const SPAWN_RADIUS = 3.6;

  // ---------------------------------------------------------------------------
  // Grid construction
  // grid[y][x]: 0 = void/wall, 1 = floor. roomGrid holds the room index or -1.
  const grid = [];
  const roomGrid = [];
  for (let y = 0; y < HEIGHT; y++) {
    grid.push(new Uint8Array(WIDTH));
    roomGrid.push(new Int8Array(WIDTH).fill(-1));
  }
  function fill(rect, value) {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) grid[y][x] = value;
    }
  }
  ROOMS.forEach((room, index) => {
    fill(room, 1);
    for (let y = room.y; y < room.y + room.h; y++) {
      for (let x = room.x; x < room.x + room.w; x++) roomGrid[y][x] = index;
    }
  });
  CORRIDORS.forEach(c => fill(c, 1));
  // Solid furniture is tracked separately so the renderer still draws floor under it.
  const solid = [];
  for (let y = 0; y < HEIGHT; y++) solid.push(new Uint8Array(WIDTH));
  BLOCKERS.forEach(b => {
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) solid[y][x] = 1;
    }
  });

  function isFloorTile(tx, ty) {
    return tx >= 0 && ty >= 0 && tx < WIDTH && ty < HEIGHT && grid[ty][tx] === 1;
  }
  // Door tiles: the corridor tiles touching each room's edge. Sealing a room closes them all.
  const DOOR_TILES = {};
  ROOMS.forEach((room, index) => {
    const tiles = [];
    for (let ty = 0; ty < HEIGHT; ty++) {
      for (let tx = 0; tx < WIDTH; tx++) {
        if (grid[ty][tx] !== 1 || roomGrid[ty][tx] !== -1) continue;
        const touches = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dy]) => {
          const nx = tx + dx;
          const ny = ty + dy;
          return nx >= 0 && ny >= 0 && nx < WIDTH && ny < HEIGHT && roomGrid[ny][nx] === index;
        });
        if (touches) tiles.push([tx, ty]);
      }
    }
    DOOR_TILES[room.id] = tiles;
  });

  // Currently sealed door tiles ("x,y"). Server and client each keep their own copy in step.
  const sealed = new Set();
  function setSealed(tiles) {
    sealed.clear();
    (tiles || []).forEach(([tx, ty]) => sealed.add(`${tx},${ty}`));
  }
  function isSealed(tx, ty) {
    return sealed.size > 0 && sealed.has(`${tx},${ty}`);
  }

  function isWalkableTile(tx, ty) {
    return isFloorTile(tx, ty) && solid[ty][tx] === 0 && !isSealed(tx, ty);
  }
  /** True when a light ray should stop at this tile (walls only — furniture is low). */
  function blocksSight(tx, ty) {
    return !isFloorTile(tx, ty) || isSealed(tx, ty);
  }
  function isWalkablePx(px, py) {
    return isWalkableTile(Math.floor(px / TILE), Math.floor(py / TILE));
  }

  const SAMPLE_ANGLES = [];
  for (let i = 0; i < 8; i++) SAMPLE_ANGLES.push([Math.cos((i / 8) * Math.PI * 2), Math.sin((i / 8) * Math.PI * 2)]);

  /** Whether a circle of radius r centred at (px, py) fits entirely on walkable floor. */
  function circleFits(px, py, r) {
    if (!isWalkablePx(px, py)) return false;
    for (const [cx, cy] of SAMPLE_ANGLES) {
      if (!isWalkablePx(px + cx * r, py + cy * r)) return false;
    }
    return true;
  }

  /**
   * Move a circle by (dx, dy) pixels with wall sliding. Returns the new position.
   * Uses small sub-steps so fast frames can't tunnel through thin walls.
   */
  function moveWithCollision(px, py, dx, dy, r) {
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist / (r * 0.5)));
    const sx = dx / steps;
    const sy = dy / steps;
    let x = px;
    let y = py;
    for (let i = 0; i < steps; i++) {
      if (circleFits(x + sx, y, r)) x += sx;
      if (circleFits(x, y + sy, r)) y += sy;
    }
    return { x, y };
  }

  function roomAtPx(px, py) {
    const tx = Math.floor(px / TILE);
    const ty = Math.floor(py / TILE);
    if (tx < 0 || ty < 0 || tx >= WIDTH || ty >= HEIGHT) return null;
    const index = roomGrid[ty][tx];
    return index >= 0 ? ROOMS[index] : null;
  }

  function spawnPoints(count) {
    const points = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 - Math.PI / 2;
      points.push({
        x: (SPAWN_CENTER.x + Math.cos(angle) * SPAWN_RADIUS) * TILE,
        y: (SPAWN_CENTER.y + Math.sin(angle) * SPAWN_RADIUS * 0.8) * TILE,
      });
    }
    return points;
  }

  function toPx(point) {
    return { x: point.x * TILE, y: point.y * TILE };
  }

  const MAP = {
    TILE,
    WIDTH,
    HEIGHT,
    ROOMS,
    CORRIDORS,
    BLOCKERS,
    STATIONS,
    FIXES,
    VENTS,
    VITALS,
    LOG_CONSOLE,
    EMERGENCY_BUTTON,
    SPAWN_CENTER,
    grid,
    solid,
    roomGrid,
    isFloorTile,
    isWalkableTile,
    isWalkablePx,
    blocksSight,
    circleFits,
    moveWithCollision,
    DOOR_TILES,
    setSealed,
    isSealed,
    roomAtPx,
    spawnPoints,
    toPx,
    stationById: Object.fromEntries(STATIONS.map(s => [s.id, s])),
    fixById: Object.fromEntries(FIXES.map(f => [f.id, f])),
    ventById: Object.fromEntries(VENTS.map(v => [v.id, v])),
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MAP;
  } else {
    root.SB = Object.assign(root.SB || {}, { MAP });
  }
})(typeof window !== 'undefined' ? window : globalThis);
