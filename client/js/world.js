// The station as an engineering drawing: hatched cut walls, outlined fixtures,
// stencilled room names and dimension lines. Pre-rendered once per session.
(function () {
  const { MAP } = window.SB;
  const T = MAP.TILE;

  const INK = '#eaf1f7';
  const FLOOR = '#1c4475';
  const VOID = '#0f2a50';

  function hexToRgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  function ink(a) {
    return `rgba(234,241,247,${a})`;
  }

  const ROOM_BY_ID = Object.fromEntries(MAP.ROOMS.map(r => [r.id, r]));

  function isWallTile(tx, ty) {
    if (MAP.isFloorTile(tx, ty)) return false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dy) && MAP.isFloorTile(tx + dx, ty + dy)) return true;
      }
    }
    return false;
  }

  function drawFloor(ctx) {
    ctx.fillStyle = FLOOR;
    for (let ty = 0; ty < MAP.HEIGHT; ty++) {
      for (let tx = 0; tx < MAP.WIDTH; tx++) {
        if (MAP.isFloorTile(tx, ty)) ctx.fillRect(tx * T, ty * T, T, T);
      }
    }
    // Floor grid: one line per tile, a fainter one at half tiles.
    ctx.lineWidth = 1;
    for (let ty = 0; ty < MAP.HEIGHT; ty++) {
      for (let tx = 0; tx < MAP.WIDTH; tx++) {
        if (!MAP.isFloorTile(tx, ty)) continue;
        const x = tx * T;
        const y = ty * T;
        ctx.strokeStyle = ink(0.1);
        ctx.strokeRect(x + 0.5, y + 0.5, T, T);
        ctx.strokeStyle = ink(0.04);
        ctx.beginPath();
        ctx.moveTo(x + T / 2, y);
        ctx.lineTo(x + T / 2, y + T);
        ctx.moveTo(x, y + T / 2);
        ctx.lineTo(x + T, y + T / 2);
        ctx.stroke();
      }
    }
  }

  /** Section hatching on cut walls, the drafting convention for "solid, sliced through". */
  function drawWalls(ctx) {
    ctx.save();
    ctx.beginPath();
    for (let ty = 0; ty < MAP.HEIGHT; ty++) {
      for (let tx = 0; tx < MAP.WIDTH; tx++) {
        if (isWallTile(tx, ty)) ctx.rect(tx * T, ty * T, T, T);
      }
    }
    ctx.fillStyle = '#16365f';
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = ink(0.32);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const span = (MAP.WIDTH + MAP.HEIGHT) * T;
    for (let d = -MAP.HEIGHT * T; d < span; d += 12) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d + MAP.HEIGHT * T, MAP.HEIGHT * T);
    }
    ctx.stroke();
    ctx.restore();

    // Wall faces: a heavy line wherever floor meets wall.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.lineCap = 'square';
    ctx.beginPath();
    for (let ty = 0; ty <= MAP.HEIGHT; ty++) {
      for (let tx = 0; tx <= MAP.WIDTH; tx++) {
        const here = MAP.isFloorTile(tx, ty);
        if (here !== MAP.isFloorTile(tx, ty - 1)) {
          ctx.moveTo(tx * T, ty * T);
          ctx.lineTo((tx + 1) * T, ty * T);
        }
        if (here !== MAP.isFloorTile(tx - 1, ty)) {
          ctx.moveTo(tx * T, ty * T);
          ctx.lineTo(tx * T, (ty + 1) * T);
        }
      }
    }
    ctx.stroke();
    // Thin outer line one hatch-width out, so walls read as double lines.
    ctx.strokeStyle = ink(0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let ty = 0; ty <= MAP.HEIGHT; ty++) {
      for (let tx = 0; tx <= MAP.WIDTH; tx++) {
        const wallHere = isWallTile(tx, ty);
        const above = isWallTile(tx, ty - 1);
        const left = isWallTile(tx - 1, ty);
        if (wallHere !== above && !MAP.isFloorTile(tx, ty) && !MAP.isFloorTile(tx, ty - 1)) {
          ctx.moveTo(tx * T, ty * T);
          ctx.lineTo((tx + 1) * T, ty * T);
        }
        if (wallHere !== left && !MAP.isFloorTile(tx, ty) && !MAP.isFloorTile(tx - 1, ty)) {
          ctx.moveTo(tx * T, ty * T);
          ctx.lineTo(tx * T, (ty + 1) * T);
        }
      }
    }
    ctx.stroke();
  }

  function label(ctx, text, x, y, size = 11, alpha = 0.55) {
    ctx.save();
    ctx.font = `700 ${size}px 'Big Shoulders Stencil Display', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink(alpha);
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function drawBlocker(ctx, b) {
    const x = b.x * T + 4;
    const y = b.y * T + 4;
    const w = b.w * T - 8;
    const h = b.h * T - 8;
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(15,42,80,0.6)';
    switch (b.type) {
      case 'table':
        ctx.beginPath();
        ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.ellipse(cx, cy, w / 2 - 14, h / 2 - 12, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        break;
      case 'core':
        for (const r of [w / 2, w / 2 - 12, w / 2 - 26]) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          if (r === w / 2) ctx.fill();
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(cx - w / 2 - 8, cy);
        ctx.lineTo(cx + w / 2 + 8, cy);
        ctx.moveTo(cx, cy - h / 2 - 8);
        ctx.lineTo(cx, cy + h / 2 + 8);
        ctx.lineWidth = 1;
        ctx.stroke();
        break;
      case 'crate':
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + w, y + h);
        ctx.moveTo(x + w, y);
        ctx.lineTo(x, y + h);
        ctx.stroke();
        break;
      case 'planter':
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.lineWidth = 1;
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 4; j++) {
            ctx.beginPath();
            ctx.arc(x + (i + 0.5) * (w / 3), y + (j + 0.5) * (h / 4), 7, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        break;
      case 'bed':
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.strokeRect(x + 6, y + 6, 22, h - 12);
        ctx.beginPath();
        ctx.moveTo(x + 40, y);
        ctx.lineTo(x + 40, y + h);
        ctx.lineWidth = 1;
        ctx.stroke();
        break;
      case 'bunk':
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.strokeRect(x + 6, y + 6, w - 12, 18);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + w, y + h);
        ctx.stroke();
        break;
      case 'engine':
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        for (let i = 1; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(x, y + (i * h) / 4);
          ctx.lineTo(x + w, y + (i * h) / 4);
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(cx, y + h + 10, 10, 0, Math.PI);
        ctx.stroke();
        break;
      case 'dish':
        ctx.beginPath();
        ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.lineWidth = 1;
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a) * (w / 2), cy + Math.sin(a) * (h / 2));
          ctx.stroke();
        }
        break;
      case 'server':
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.lineWidth = 1;
        for (let i = 1; i < 8; i++) {
          ctx.beginPath();
          ctx.moveTo(x, y + (i * h) / 8);
          ctx.lineTo(x + w, y + (i * h) / 8);
          ctx.stroke();
        }
        break;
      case 'generator':
        ctx.beginPath();
        ctx.arc(cx, cy, w / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = "900 22px 'Big Shoulders Stencil Display', sans-serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = INK;
        ctx.fillText('G', cx, cy + 1);
        break;
      default:
        ctx.strokeRect(x, y, w, h);
    }
    ctx.restore();
  }

  /** Repair panels sit on the wall line: a small terminal symbol with a leader. */
  function drawStation(ctx, s) {
    const cx = s.x * T;
    const wallY = Math.floor(s.y) * T;
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.fillStyle = VOID;
    ctx.lineWidth = 2;
    ctx.fillRect(cx - 14, wallY - 14, 28, 20);
    ctx.strokeRect(cx - 14, wallY - 14, 28, 20);
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 9, wallY - 10, 18, 9);
    ctx.beginPath();
    ctx.moveTo(cx, wallY + 6);
    ctx.lineTo(cx, wallY + 14);
    ctx.stroke();
    ctx.restore();
  }

  function drawPad(ctx, p, text) {
    const x = p.x * T;
    const y = p.y * T;
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(x - 20, y - 20, 40, 40);
    ctx.setLineDash([]);
    ctx.restore();
    label(ctx, text, x, y + 1, 18, 0.8);
  }

  function drawVent(ctx, v) {
    const x = v.x * T;
    const y = v.y * T;
    ctx.save();
    ctx.strokeStyle = ink(0.75);
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 18, y - 12, 36, 24);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      ctx.moveTo(x - 18, y - 12 + i * 6);
      ctx.lineTo(x + 18, y - 12 + i * 6);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawVitals(ctx) {
    const x = MAP.VITALS.x * T;
    const y = MAP.VITALS.y * T;
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x - 10, y);
    ctx.lineTo(x + 10, y);
    ctx.moveTo(x, y - 10);
    ctx.lineTo(x, y + 10);
    ctx.stroke();
    ctx.restore();
    label(ctx, 'Vitals scanner', x, y + 34, 12, 0.7);
  }

  function drawLogConsole(ctx) {
    const x = MAP.LOG_CONSOLE.x * T;
    const y = MAP.LOG_CONSOLE.y * T;
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.fillStyle = VOID;
    ctx.lineWidth = 2;
    ctx.fillRect(x - 22, y - 16, 44, 32);
    ctx.strokeRect(x - 22, y - 16, 44, 32);
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(x - 14, y - 8 + i * 6);
      ctx.lineTo(x + (i === 3 ? 2 : 14), y - 8 + i * 6);
      ctx.stroke();
    }
    ctx.restore();
    label(ctx, 'Signal log', x, y + 28, 12, 0.7);
  }

  /** Room name and a dimension line across the top of each room. */
  function drawAnnotations(ctx) {
    for (const room of MAP.ROOMS) {
      const cx = (room.x + room.w / 2) * T;
      label(ctx, room.name, cx, (room.y + room.h - 0.9) * T, Math.min(30, room.w * 2.6), 0.42);
      const y = (room.y + 0.35) * T;
      const x1 = room.x * T + 8;
      const x2 = (room.x + room.w) * T - 8;
      ctx.save();
      ctx.strokeStyle = ink(0.28);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x1, y);
      ctx.lineTo(x2, y);
      ctx.moveTo(x1, y - 5);
      ctx.lineTo(x1, y + 5);
      ctx.moveTo(x2, y - 5);
      ctx.lineTo(x2, y + 5);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.font = "400 11px 'Atkinson Hyperlegible', sans-serif";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const text = `${(room.w * 2.4).toFixed(1)} m`;
      const tw = ctx.measureText(text).width + 8;
      ctx.fillStyle = FLOOR;
      ctx.fillRect(cx - tw / 2, y - 7, tw, 14);
      ctx.fillStyle = ink(0.4);
      ctx.fillText(text, cx, y);
      ctx.restore();
    }
  }

  let cache = null;

  function build() {
    const canvas = document.createElement('canvas');
    canvas.width = MAP.WIDTH * T;
    canvas.height = MAP.HEIGHT * T;
    const ctx = canvas.getContext('2d');
    drawFloor(ctx);
    drawAnnotations(ctx);
    drawWalls(ctx);
    MAP.BLOCKERS.forEach(b => drawBlocker(ctx, b));
    MAP.STATIONS.forEach(s => drawStation(ctx, s));
    MAP.FIXES.forEach(f => {
      if (f.mount === 'pad') drawPad(ctx, f, f.id.endsWith('_a') ? 'A' : 'B');
      else drawStation(ctx, f);
    });
    MAP.VENTS.forEach(v => drawVent(ctx, v));
    drawVitals(ctx);
    drawLogConsole(ctx);
    cache = canvas;
    return canvas;
  }

  /** Simplified plan for the map overlay. */
  function buildMinimap(scale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(MAP.WIDTH * scale);
    canvas.height = Math.ceil(MAP.HEIGHT * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = FLOOR;
    for (let ty = 0; ty < MAP.HEIGHT; ty++) {
      for (let tx = 0; tx < MAP.WIDTH; tx++) {
        if (MAP.isFloorTile(tx, ty)) ctx.fillRect(tx * scale, ty * scale, scale + 0.5, scale + 0.5);
      }
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let ty = 0; ty <= MAP.HEIGHT; ty++) {
      for (let tx = 0; tx <= MAP.WIDTH; tx++) {
        const here = MAP.isFloorTile(tx, ty);
        if (here !== MAP.isFloorTile(tx, ty - 1)) {
          ctx.moveTo(tx * scale, ty * scale);
          ctx.lineTo((tx + 1) * scale, ty * scale);
        }
        if (here !== MAP.isFloorTile(tx - 1, ty)) {
          ctx.moveTo(tx * scale, ty * scale);
          ctx.lineTo(tx * scale, (ty + 1) * scale);
        }
      }
    }
    ctx.stroke();
    ctx.font = `700 ${Math.max(12, scale * 1.2)}px 'Big Shoulders Stencil Display', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink(0.8);
    for (const room of MAP.ROOMS) ctx.fillText(room.name, (room.x + room.w / 2) * scale, (room.y + room.h / 2) * scale);
    return canvas;
  }

  window.World = {
    build,
    get canvas() {
      return cache || build();
    },
    buildMinimap,
    hexToRgba,
    roomById: ROOM_BY_ID,
    VOID,
  };
})();
