// Pre-renders the static station (floors, walls, furniture, panels) into an
// offscreen canvas once, so each frame is a single drawImage plus dynamic layers.
(function () {
  const { MAP } = window.SB;
  const T = MAP.TILE;
  const { roundRect, shade } = window.Art;

  // Deterministic pseudo-random so the station looks identical for everyone.
  function hash(x, y, salt = 0) {
    let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  const ROOM_BY_ID = Object.fromEntries(MAP.ROOMS.map(r => [r.id, r]));

  function floorColorAt(tx, ty) {
    const idx = MAP.roomGrid[ty][tx];
    return idx >= 0 ? MAP.ROOMS[idx].floor : '#151b27';
  }

  function hexToRgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function drawFloor(ctx) {
    for (let ty = 0; ty < MAP.HEIGHT; ty++) {
      for (let tx = 0; tx < MAP.WIDTH; tx++) {
        if (!MAP.isFloorTile(tx, ty)) continue;
        const x = tx * T;
        const y = ty * T;
        const base = floorColorAt(tx, ty);
        const inRoom = MAP.roomGrid[ty][tx] >= 0;
        const n = hash(tx, ty);
        ctx.fillStyle = shade(base, (n - 0.5) * 0.06);
        ctx.fillRect(x, y, T, T);
        // Bevelled plate seams
        ctx.fillStyle = 'rgba(255,255,255,0.035)';
        ctx.fillRect(x + 1, y + 1, T - 2, 1);
        ctx.fillRect(x + 1, y + 1, 1, T - 2);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(x, y + T - 1, T, 1);
        ctx.fillRect(x + T - 1, y, 1, T);
        // Rivets
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x + 4, y + 4, 2, 2);
        ctx.fillRect(x + T - 6, y + T - 6, 2, 2);
        if (inRoom && n > 0.86) {
          // Occasional vented floor plate
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          for (let i = 0; i < 4; i++) ctx.fillRect(x + 10, y + 12 + i * 7, T - 20, 3);
        }
        if (!inRoom) {
          // Corridor guide lights
          ctx.fillStyle = 'rgba(62,240,255,0.08)';
          if ((tx + ty) % 2 === 0) ctx.fillRect(x + T / 2 - 2, y + T / 2 - 2, 4, 4);
        }
      }
    }
  }

  function drawRoomDecor(ctx) {
    for (const room of MAP.ROOMS) {
      const cx = (room.x + room.w / 2) * T;
      const cy = (room.y + room.h / 2) * T;
      ctx.save();
      switch (room.id) {
        case 'command': {
          ctx.strokeStyle = hexToRgba(room.accent, 0.12);
          ctx.lineWidth = 3;
          const bx = MAP.EMERGENCY_BUTTON.x * T;
          const by = MAP.EMERGENCY_BUTTON.y * T;
          for (const r of [150, 190]) {
            ctx.beginPath();
            ctx.arc(bx, by, r, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.setLineDash([12, 10]);
          ctx.beginPath();
          ctx.arc(bx, by, 230, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          break;
        }
        case 'reactor': {
          const core = MAP.BLOCKERS.find(b => b.type === 'core');
          hazardRect(ctx, (core.x - 1) * T, (core.y - 1) * T, (core.w + 2) * T, (core.h + 2) * T, 14);
          break;
        }
        case 'medbay': {
          ctx.fillStyle = 'rgba(77,255,156,0.08)';
          ctx.fillRect(cx - 70, cy - 22, 140, 44);
          ctx.fillRect(cx - 22, cy - 70, 44, 140);
          break;
        }
        case 'cargo': {
          hazardRect(ctx, (room.x + 6) * T, (room.y + 6) * T, 6 * T, 4 * T, 10);
          ctx.fillStyle = 'rgba(255,181,71,0.07)';
          ctx.fillRect((room.x + 6) * T, (room.y + 6) * T, 6 * T, 4 * T);
          break;
        }
        case 'quarters': {
          ctx.fillStyle = 'rgba(224,91,214,0.10)';
          roundRect(ctx, (room.x + 4.5) * T, (room.y + 5) * T, 3.5 * T, 3 * T, 18);
          ctx.fill();
          ctx.strokeStyle = 'rgba(224,91,214,0.18)';
          ctx.lineWidth = 3;
          ctx.stroke();
          break;
        }
        case 'power': {
          ctx.strokeStyle = 'rgba(255,210,63,0.35)';
          ctx.lineWidth = 4;
          for (let i = 0; i < 3; i++) {
            ctx.beginPath();
            ctx.moveTo((room.x + 0.5) * T, (room.y + 2 + i) * T);
            ctx.bezierCurveTo((room.x + 3) * T, (room.y + 1 + i * 1.2) * T, (room.x + 4) * T, (room.y + 5) * T, (room.x + 6.5) * T, (room.y + 3 + i * 0.6) * T);
            ctx.stroke();
          }
          break;
        }
        case 'hydro': {
          ctx.fillStyle = 'rgba(155,227,91,0.05)';
          for (let i = 0; i < room.w; i += 2) ctx.fillRect((room.x + i) * T, room.y * T, T, room.h * T);
          break;
        }
        case 'signal': {
          ctx.strokeStyle = 'rgba(62,240,255,0.08)';
          ctx.lineWidth = 2;
          for (let r = 60; r < 300; r += 50) {
            ctx.beginPath();
            ctx.arc(cx, (room.y + 4) * T, r, 0, Math.PI * 2);
            ctx.stroke();
          }
          break;
        }
        default:
          break;
      }
      // Big stencilled room name on the floor
      ctx.font = `700 ${Math.min(42, room.w * 4)}px 'Chakra Petch', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fillText(room.name.toUpperCase(), cx, (room.y + room.h - 1.1) * T);
      ctx.restore();
    }
  }

  function hazardRect(ctx, x, y, w, h, stripe) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.rect(x + stripe, y + stripe, w - stripe * 2, h - stripe * 2);
    ctx.clip('evenodd');
    ctx.fillStyle = 'rgba(255,190,60,0.55)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(20,20,24,0.85)';
    for (let i = -h; i < w + h; i += stripe * 2) {
      ctx.beginPath();
      ctx.moveTo(x + i, y);
      ctx.lineTo(x + i + stripe, y);
      ctx.lineTo(x + i + stripe - h, y + h);
      ctx.lineTo(x + i - h, y + h);
      ctx.fill();
    }
    ctx.restore();
  }

  function accentAt(tx, ty) {
    // Find the room accent for the floor below a wall tile.
    const idx = MAP.isFloorTile(tx, ty + 1) ? MAP.roomGrid[ty + 1][tx] : -1;
    return idx >= 0 ? MAP.ROOMS[idx].accent : '#3ef0ff';
  }

  function drawWalls(ctx) {
    const isWall = (tx, ty) => !MAP.isFloorTile(tx, ty) && neighbourFloor(tx, ty);
    for (let ty = 0; ty < MAP.HEIGHT; ty++) {
      for (let tx = 0; tx < MAP.WIDTH; tx++) {
        if (!isWall(tx, ty)) continue;
        const x = tx * T;
        const y = ty * T;
        const frontFace = MAP.isFloorTile(tx, ty + 1);
        if (frontFace) {
          // South-facing wall face (what you see in a 3/4 top-down view)
          const g = ctx.createLinearGradient(0, y, 0, y + T);
          g.addColorStop(0, '#3b475f');
          g.addColorStop(0.15, '#2f3a50');
          g.addColorStop(1, '#1d2433');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, T, T);
          ctx.fillStyle = 'rgba(255,255,255,0.05)';
          ctx.fillRect(x, y + 16, T, 1);
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(x + T - 1, y + 6, 1, T - 6);
          // Accent light strip near the floor
          ctx.fillStyle = hexToRgba(accentAt(tx, ty), 0.55);
          ctx.fillRect(x, y + T - 6, T, 2);
          // Top cap lip
          ctx.fillStyle = '#4a5874';
          ctx.fillRect(x, y, T, 4);
          if (hash(tx, ty, 3) > 0.7) {
            // Pipes / vents on some wall segments
            ctx.fillStyle = 'rgba(0,0,0,0.25)';
            ctx.fillRect(x + 8, y + 22, T - 16, 12);
            ctx.fillStyle = 'rgba(255,255,255,0.05)';
            for (let i = 0; i < 4; i++) ctx.fillRect(x + 10, y + 24 + i * 3, T - 20, 1);
          }
        } else {
          // Wall cap
          ctx.fillStyle = '#242c3d';
          ctx.fillRect(x, y, T, T);
          ctx.fillStyle = 'rgba(255,255,255,0.03)';
          ctx.fillRect(x + 6, y + 6, T - 12, T - 12);
        }
        // Edge highlights where the wall meets floor on other sides
        ctx.fillStyle = '#56658a';
        if (MAP.isFloorTile(tx - 1, ty)) ctx.fillRect(x, y, 3, T);
        if (MAP.isFloorTile(tx + 1, ty)) ctx.fillRect(x + T - 3, y, 3, T);
        if (MAP.isFloorTile(tx, ty - 1)) ctx.fillRect(x, y, T, 3);
      }
    }
    // Soft contact shadow on floors under front walls
    for (let ty = 1; ty < MAP.HEIGHT; ty++) {
      for (let tx = 0; tx < MAP.WIDTH; tx++) {
        if (MAP.isFloorTile(tx, ty) && !MAP.isFloorTile(tx, ty - 1)) {
          const g = ctx.createLinearGradient(0, ty * T, 0, ty * T + 16);
          g.addColorStop(0, 'rgba(0,0,0,0.45)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(tx * T, ty * T, T, 16);
        }
      }
    }
  }

  function neighbourFloor(tx, ty) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dy) && MAP.isFloorTile(tx + dx, ty + dy)) return true;
      }
    }
    return false;
  }

  function drawBlocker(ctx, b) {
    const x = b.x * T;
    const y = b.y * T;
    const w = b.w * T;
    const h = b.h * T;
    ctx.save();
    // drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, x + 4, y + 8, w - 4, h - 4, 10);
    ctx.fill();
    switch (b.type) {
      case 'table': {
        const g = ctx.createLinearGradient(x, y, x, y + h);
        g.addColorStop(0, '#47557a');
        g.addColorStop(1, '#262f45');
        ctx.fillStyle = g;
        roundRect(ctx, x + 4, y + 4, w - 8, h - 10, 26);
        ctx.fill();
        ctx.strokeStyle = 'rgba(62,240,255,0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(62,240,255,0.08)';
        roundRect(ctx, x + 18, y + 16, w - 36, h - 34, 16);
        ctx.fill();
        break;
      }
      case 'core': {
        ctx.fillStyle = '#1a1d27';
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2, w / 2 - 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#3a4258';
        ctx.lineWidth = 8;
        ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          ctx.fillStyle = '#4a5370';
          ctx.fillRect(x + w / 2 + Math.cos(a) * (w / 2 - 6) - 5, y + h / 2 + Math.sin(a) * (h / 2 - 6) - 5, 10, 10);
        }
        break;
      }
      case 'crate': {
        ctx.fillStyle = '#6b5a3c';
        roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 4);
        ctx.fill();
        ctx.strokeStyle = '#3d331f';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.moveTo(x + 6, y + 6); ctx.lineTo(x + w - 6, y + h - 6);
        ctx.moveTo(x + w - 6, y + 6); ctx.lineTo(x + 6, y + h - 6);
        ctx.stroke();
        ctx.fillStyle = '#ffb547';
        ctx.fillRect(x + w / 2 - 12, y + h / 2 - 6, 24, 12);
        ctx.fillStyle = '#3d331f';
        ctx.font = "700 9px 'Chakra Petch', sans-serif";
        ctx.textAlign = 'center';
        ctx.fillText('K-7', x + w / 2, y + h / 2 + 3);
        break;
      }
      case 'planter': {
        ctx.fillStyle = '#3a3f4f';
        roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 8);
        ctx.fill();
        ctx.fillStyle = '#3b2a1f';
        roundRect(ctx, x + 8, y + 8, w - 16, h - 16, 5);
        ctx.fill();
        for (let i = 0; i < 9; i++) {
          const px = x + 16 + hash(b.x, i, 1) * (w - 32);
          const py = y + 16 + hash(b.y, i, 2) * (h - 32);
          const r = 8 + hash(i, b.x, 3) * 8;
          ctx.fillStyle = ['#3f9e4a', '#5cc45a', '#2f7d3c'][i % 3];
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.15)';
          ctx.beginPath();
          ctx.arc(px - r / 3, py - r / 3, r / 3, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'bed': {
        ctx.fillStyle = '#c9d4de';
        roundRect(ctx, x + 2, y + 6, w - 4, h - 10, 8);
        ctx.fill();
        ctx.fillStyle = '#7fd8c0';
        roundRect(ctx, x + 30, y + 10, w - 36, h - 18, 6);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        roundRect(ctx, x + 8, y + 14, 20, h - 28, 6);
        ctx.fill();
        break;
      }
      case 'bunk': {
        ctx.fillStyle = '#3c3550';
        roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 6);
        ctx.fill();
        ctx.fillStyle = '#b98fd1';
        roundRect(ctx, x + 8, y + 26, w - 16, h - 34, 5);
        ctx.fill();
        ctx.fillStyle = '#eee';
        roundRect(ctx, x + 10, y + 8, w - 20, 16, 5);
        ctx.fill();
        break;
      }
      case 'engine': {
        const g = ctx.createLinearGradient(x, 0, x + w, 0);
        g.addColorStop(0, '#2d3446');
        g.addColorStop(0.5, '#69748f');
        g.addColorStop(1, '#2d3446');
        ctx.fillStyle = g;
        roundRect(ctx, x + 6, y + 2, w - 12, h - 4, 18);
        ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        for (let i = 1; i < 4; i++) ctx.fillRect(x + 6, y + (i * h) / 4, w - 12, 4);
        break;
      }
      case 'dish': {
        ctx.fillStyle = '#2a3346';
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2 - 2, h / 2 - 2, 0, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createRadialGradient(x + w / 2 - 20, y + h / 2 - 14, 10, x + w / 2, y + h / 2, w / 2);
        g.addColorStop(0, '#c6d3e6');
        g.addColorStop(1, '#5a6884');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2 - 12, h / 2 - 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2a3346';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
          ctx.moveTo(x + w / 2, y + h / 2);
          ctx.lineTo(x + w / 2 + Math.cos(a) * (w / 2 - 14), y + h / 2 + Math.sin(a) * (h / 2 - 12));
        }
        ctx.stroke();
        break;
      }
      case 'server': {
        ctx.fillStyle = '#151a26';
        roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 4);
        ctx.fill();
        ctx.strokeStyle = '#3a4560';
        ctx.lineWidth = 2;
        ctx.stroke();
        for (let i = 0; i < 10; i++) {
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(x + 8, y + 10 + i * 13, w - 16, 8);
        }
        break;
      }
      case 'generator': {
        ctx.fillStyle = '#3e3a2a';
        roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 8);
        ctx.fill();
        ctx.strokeStyle = '#ffd23f';
        ctx.lineWidth = 3;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(x + w / 2, y + h / 2, 10 + i * 8, 0, Math.PI * 2);
          ctx.stroke();
        }
        break;
      }
      default:
        ctx.fillStyle = '#333';
        ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
  }

  function drawWallPanel(ctx, s, accent) {
    // Console mounted on the wall tile above the station tile.
    const cx = s.x * T;
    const wallY = (Math.floor(s.y) - 1) * T;
    ctx.save();
    ctx.fillStyle = '#151b29';
    roundRect(ctx, cx - 18, wallY + 10, 36, 30, 4);
    ctx.fill();
    ctx.strokeStyle = '#56658a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = hexToRgba(accent, 0.55);
    ctx.fillRect(cx - 13, wallY + 15, 26, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 3; i++) ctx.fillRect(cx - 10, wallY + 18 + i * 4, 6 + hash(i, s.x) * 14, 1.5);
    ctx.fillStyle = '#ffb547';
    ctx.fillRect(cx - 12, wallY + 33, 4, 3);
    ctx.fillStyle = '#4dff9c';
    ctx.fillRect(cx - 6, wallY + 33, 4, 3);
    ctx.restore();
  }

  function drawPad(ctx, f) {
    const x = f.x * T;
    const y = f.y * T;
    ctx.save();
    ctx.fillStyle = '#20242f';
    roundRect(ctx, x - 20, y - 20, 40, 40, 8);
    ctx.fill();
    ctx.strokeStyle = '#ff4d5e';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Hand silhouette
    ctx.fillStyle = 'rgba(255,77,94,0.4)';
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 8, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      roundRect(ctx, x - 8 + i * 4.2, y - 13 + Math.abs(i - 1.5) * 2, 3, 12, 1.5);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawVent(ctx, v) {
    const x = v.x * T;
    const y = v.y * T;
    ctx.save();
    ctx.fillStyle = '#0d1018';
    roundRect(ctx, x - 20, y - 14, 40, 28, 5);
    ctx.fill();
    ctx.strokeStyle = '#4b566f';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#39425a';
    for (let i = 0; i < 4; i++) ctx.fillRect(x - 15, y - 9 + i * 6, 30, 3);
    ctx.restore();
  }

  /** Baked ceiling-light pools: tinted by each room's accent so every room has its own mood. */
  function drawLighting(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const room of MAP.ROOMS) {
      const cols = Math.max(1, Math.round(room.w / 6));
      const rows = Math.max(1, Math.round(room.h / 6));
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const lx = (room.x + ((i + 0.5) / cols) * room.w) * T;
          const ly = (room.y + ((j + 0.5) / rows) * room.h) * T;
          const r = Math.min(room.w / cols, room.h / rows) * T * 0.95;
          const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
          g.addColorStop(0, hexToRgba(room.accent, 0.16));
          g.addColorStop(0.5, hexToRgba(room.accent, 0.06));
          g.addColorStop(1, hexToRgba(room.accent, 0));
          ctx.fillStyle = g;
          ctx.fillRect(lx - r, ly - r, r * 2, r * 2);
          const w = ctx.createRadialGradient(lx, ly, 0, lx, ly, r * 0.45);
          w.addColorStop(0, 'rgba(255,255,255,0.07)');
          w.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = w;
          ctx.fillRect(lx - r, ly - r, r * 2, r * 2);
        }
      }
    }
    // Corridor strip lights
    for (const c of MAP.CORRIDORS) {
      const horizontal = c.w > c.h;
      const steps = Math.max(1, Math.floor((horizontal ? c.w : c.h) / 3));
      for (let i = 0; i < steps; i++) {
        const lx = (c.x + (horizontal ? (i + 0.5) * (c.w / steps) : c.w / 2)) * T;
        const ly = (c.y + (horizontal ? c.h / 2 : (i + 0.5) * (c.h / steps))) * T;
        const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, T * 1.6);
        g.addColorStop(0, 'rgba(62,240,255,0.08)');
        g.addColorStop(1, 'rgba(62,240,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(lx - T * 2, ly - T * 2, T * 4, T * 4);
      }
    }
    ctx.restore();
  }

  let cache = null;

  function build() {
    const canvas = document.createElement('canvas');
    canvas.width = MAP.WIDTH * T;
    canvas.height = MAP.HEIGHT * T;
    const ctx = canvas.getContext('2d');
    drawFloor(ctx);
    drawRoomDecor(ctx);
    drawLighting(ctx);
    drawWalls(ctx);
    MAP.BLOCKERS.forEach(b => drawBlocker(ctx, b));
    MAP.STATIONS.forEach(s => drawWallPanel(ctx, s, ROOM_BY_ID[s.room].accent));
    MAP.FIXES.forEach(f => (f.mount === 'pad' ? drawPad(ctx, f) : drawWallPanel(ctx, f, '#ff4d5e')));
    MAP.VENTS.forEach(v => drawVent(ctx, v));
    cache = canvas;
    return canvas;
  }

  /** Simplified station plan for the map overlay. Returns a canvas sized w x h. */
  function buildMinimap(scale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(MAP.WIDTH * scale);
    canvas.height = Math.ceil(MAP.HEIGHT * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(62,240,255,0.12)';
    ctx.strokeStyle = 'rgba(62,240,255,0.6)';
    ctx.lineWidth = 1.5;
    for (let ty = 0; ty < MAP.HEIGHT; ty++) {
      for (let tx = 0; tx < MAP.WIDTH; tx++) {
        if (MAP.isFloorTile(tx, ty)) ctx.fillRect(tx * scale, ty * scale, scale + 0.5, scale + 0.5);
      }
    }
    ctx.fillStyle = 'rgba(62,240,255,0.65)';
    for (let ty = 0; ty < MAP.HEIGHT; ty++) {
      for (let tx = 0; tx < MAP.WIDTH; tx++) {
        if (!MAP.isFloorTile(tx, ty) && neighbourFloor(tx, ty)) ctx.fillRect(tx * scale, ty * scale, scale + 0.5, scale + 0.5);
      }
    }
    ctx.font = `600 ${Math.max(9, scale * 1.15)}px 'Chakra Petch', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const room of MAP.ROOMS) {
      ctx.fillStyle = 'rgba(230,237,247,0.85)';
      ctx.fillText(room.name.toUpperCase(), (room.x + room.w / 2) * scale, (room.y + room.h / 2) * scale);
    }
    return canvas;
  }

  window.World = {
    build,
    get canvas() { return cache || build(); },
    buildMinimap,
    hexToRgba,
    roomById: ROOM_BY_ID,
  };
})();
