// Canvas renderer: blueprint sheet, characters, line-of-sight lighting, shocks.
(function () {
  const { MAP } = window.SB;
  const T = MAP.TILE;
  const { drawCharacter, drawBody } = window.Art;

  const VOLTAGE = '#ffd21f';
  const FAULT = '#ff5a4e';

  let canvas;
  let ctx;
  let fog;
  let fctx;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let zoom = 1;
  const camera = { x: 0, y: 0, ready: false };
  let shakeAmount = 0;
  const particles = [];
  const ventPuffs = [];
  const shocks = []; // { playerId, x, y, t }
  const flashes = []; // { stationId, t }

  function init(el) {
    canvas = el;
    ctx = canvas.getContext('2d');
    fog = document.createElement('canvas');
    fctx = fog.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }

  function resize() {
    if (!canvas) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    fog.width = Math.ceil(width / 2);
    fog.height = Math.ceil(height / 2);
    const short = Math.min(width, height);
    const long = Math.max(width, height);
    zoom = Math.max(0.42, Math.min(1.5, Math.min(height / (13.5 * T), width / (19 * T), long / (20 * T))));
    if (short < 500) zoom = Math.max(0.42, Math.min(zoom, short / (9.5 * T)));
  }

  function worldToScreen(x, y) {
    return { x: (x - camera.x) * zoom + width / 2, y: (y - camera.y) * zoom + height / 2 };
  }

  function screenToWorld(x, y) {
    return { x: (x - width / 2) / zoom + camera.x, y: (y - height / 2) / zoom + camera.y };
  }

  // ---------------------------------------------------------------------------
  // Line of sight

  function castRay(ox, oy, angle, maxDist) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let tx = Math.floor(ox / T);
    let ty = Math.floor(oy / T);
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const tDeltaX = Math.abs(T / (dx || 1e-9));
    const tDeltaY = Math.abs(T / (dy || 1e-9));
    let tMaxX = dx > 0 ? ((tx + 1) * T - ox) / dx : (ox - tx * T) / (-dx || 1e-9);
    let tMaxY = dy > 0 ? ((ty + 1) * T - oy) / dy : (oy - ty * T) / (-dy || 1e-9);
    let travelled = 0;
    while (travelled < maxDist) {
      if (tMaxX < tMaxY) {
        travelled = tMaxX;
        tMaxX += tDeltaX;
        tx += stepX;
      } else {
        travelled = tMaxY;
        tMaxY += tDeltaY;
        ty += stepY;
      }
      if (MAP.blocksSight(tx, ty)) return Math.min(maxDist, travelled + 14);
    }
    return maxDist;
  }

  function hasLineOfSight(ax, ay, bx, by) {
    const d = Math.hypot(bx - ax, by - ay);
    if (d < 1) return true;
    return castRay(ax, ay, Math.atan2(by - ay, bx - ax), d) >= d - 1;
  }

  function visibilityPolygon(ox, oy, radius) {
    const rays = 220;
    const pts = [];
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2;
      const d = castRay(ox, oy, a, radius);
      pts.push(ox + Math.cos(a) * d, oy + Math.sin(a) * d);
    }
    return pts;
  }

  // ---------------------------------------------------------------------------
  // Effects

  const reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  function shake(amount) {
    if (reducedMotion.matches) return;
    shakeAmount = Math.max(shakeAmount, amount);
  }

  function burst(x, y, color, count = 18, speed = 160) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random());
      particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 40,
        life: 0,
        max: 0.4 + Math.random() * 0.5,
        color,
        size: 2 + Math.random() * 2,
      });
    }
  }

  function shock(playerId, x, y) {
    shocks.push({ playerId, x, y, t: 0 });
    burst(x, y - 30, VOLTAGE, 22, 200);
  }

  function flashStation(stationId) {
    flashes.push({ stationId, t: 0 });
  }

  function ventPuff(x, y) {
    ventPuffs.push({ x, y, t: 0 });
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * 70,
        vy: Math.sin(a) * 40 - 30,
        life: 0,
        max: 0.7,
        color: 'rgba(234,241,247,0.5)',
        size: 4 + Math.random() * 4,
        smoke: true,
      });
    }
  }

  function updateEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.max) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - dt * 2.5;
      p.vy = p.vy * (1 - dt * 2.5) + (p.smoke ? -20 : 120) * dt;
    }
    for (const list of [ventPuffs, shocks, flashes]) {
      for (let i = list.length - 1; i >= 0; i--) {
        list[i].t += dt;
        if (list[i].t > 0.9) list.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Drawing

  function drawSheet() {
    // Off-plan area: deep sheet with a drafting grid locked to world space.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = window.World.VOID;
    ctx.fillRect(0, 0, width, height);
    const step = T * zoom;
    const offX = (((width / 2 - camera.x * zoom) % step) + step) % step;
    const offY = (((height / 2 - camera.y * zoom) % step) + step) % step;
    ctx.strokeStyle = 'rgba(234,241,247,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = offX; x < width; x += step) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, height);
    }
    for (let y = offY; y < height; y += step) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(width, Math.round(y) + 0.5);
    }
    ctx.stroke();
  }

  function jaggedLine(x1, y1, x2, y2, jitter) {
    ctx.moveTo(x1, y1);
    const segs = 6;
    for (let i = 1; i < segs; i++) {
      const k = i / segs;
      ctx.lineTo(x1 + (x2 - x1) * k + (Math.random() - 0.5) * jitter, y1 + (y2 - y1) * k + (Math.random() - 0.5) * jitter);
    }
    ctx.lineTo(x2, y2);
  }

  function drawDynamicProps(view, time) {
    // Reactor core: a slow rotating dashed ring; red and fast when overheating.
    const core = MAP.BLOCKERS.find(b => b.type === 'core');
    const cx = (core.x + core.w / 2) * T;
    const cy = (core.y + core.h / 2) * T;
    const critical = view.sabotage && view.sabotage.type === 'reactor';
    ctx.save();
    ctx.strokeStyle = critical ? FAULT : VOLTAGE;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -time * (critical ? 120 : 20);
    ctx.beginPath();
    ctx.arc(cx, cy, (core.w * T) / 2 - 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Emergency button
    const bx = MAP.EMERGENCY_BUTTON.x * T;
    const by = MAP.EMERGENCY_BUTTON.y * T;
    ctx.fillStyle = FAULT;
    ctx.beginPath();
    ctx.arc(bx, by, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#eaf1f7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, 19, 0, Math.PI * 2);
    ctx.stroke();

    // Your repairs: yellow brackets around the panel symbol.
    if (view.taskStations) {
      ctx.strokeStyle = VOLTAGE;
      ctx.lineWidth = 3;
      const pulse = 3 + Math.sin(time * 4) * 2;
      for (const id of view.taskStations) {
        const s = MAP.stationById[id];
        if (!s) continue;
        const x = s.x * T;
        const y = Math.floor(s.y) * T - 4;
        const r = 20 + pulse;
        ctx.beginPath();
        ctx.moveTo(x - r, y - r + 8);
        ctx.lineTo(x - r, y - r);
        ctx.lineTo(x - r + 8, y - r);
        ctx.moveTo(x + r - 8, y - r);
        ctx.lineTo(x + r, y - r);
        ctx.lineTo(x + r, y - r + 8);
        ctx.moveTo(x + r, y + r - 8);
        ctx.lineTo(x + r, y + r);
        ctx.lineTo(x + r - 8, y + r);
        ctx.moveTo(x - r + 8, y + r);
        ctx.lineTo(x - r, y + r);
        ctx.lineTo(x - r, y + r - 8);
        ctx.stroke();
      }
    }

    // A panel just finished nearby: white flash on its symbol.
    for (const f of flashes) {
      const s = MAP.stationById[f.stationId];
      if (!s) continue;
      const k = 1 - f.t / 0.9;
      ctx.fillStyle = `rgba(234,241,247,${k * 0.9})`;
      ctx.fillRect(s.x * T - 14, Math.floor(s.y) * T - 14, 28, 20);
      ctx.strokeStyle = `rgba(234,241,247,${k})`;
      ctx.lineWidth = 2;
      const grow = 14 + f.t * 40;
      ctx.strokeRect(s.x * T - grow, Math.floor(s.y) * T - 4 - grow, grow * 2, grow * 2);
    }

    // Sabotage repair points
    if (view.sabotage) {
      for (const f of MAP.FIXES) {
        if (f.sabotage !== view.sabotage.type) continue;
        const held = view.sabotage.held && view.sabotage.held.includes(f.id);
        const x = f.x * T;
        const y = f.mount === 'pad' ? f.y * T : Math.floor(f.y) * T - 4;
        ctx.strokeStyle = held ? VOLTAGE : FAULT;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, 26 + Math.sin(time * 8) * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Panels you charged (only you can see these): a red zigzag over the symbol.
    if (view.charges && view.charges.length) {
      ctx.strokeStyle = FAULT;
      ctx.lineWidth = 2.5;
      for (const id of view.charges) {
        const s = MAP.stationById[id];
        if (!s) continue;
        const x = s.x * T;
        const y = Math.floor(s.y) * T - 4;
        ctx.strokeRect(x - 22, y - 18, 44, 30);
        ctx.beginPath();
        jaggedLine(x - 16, y - 4, x + 16, y - 4, 10);
        ctx.stroke();
      }
    }

    // Sealed doors: hatched blast shutters across the doorway.
    if (view.sealedDoors) {
      for (const [tx, ty] of view.sealedDoors.tiles) {
        const x = tx * T;
        const y = ty * T;
        ctx.fillStyle = '#0a1e3b';
        ctx.fillRect(x, y, T, T);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, T, T);
        ctx.clip();
        ctx.strokeStyle = FAULT;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let d = -T; d < T * 2; d += 10) {
          ctx.moveTo(x + d, y);
          ctx.lineTo(x + d - T, y + T);
        }
        ctx.stroke();
        ctx.restore();
        ctx.strokeStyle = FAULT;
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1.5, y + 1.5, T - 3, T - 3);
      }
    }

    if (view.showVents) {
      ctx.strokeStyle = FAULT;
      ctx.lineWidth = 2;
      for (const v of MAP.VENTS) ctx.strokeRect(v.x * T - 22, v.y * T - 16, 44, 32);
    }
    for (const puff of ventPuffs) {
      const lift = Math.sin(Math.min(1, puff.t / 0.6) * Math.PI) * 8;
      ctx.strokeStyle = '#eaf1f7';
      ctx.lineWidth = 2;
      ctx.strokeRect(puff.x - 18, puff.y - 12 - lift, 36, 24);
    }
  }

  function drawShockArcs(positions) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const s of shocks) {
      const p = positions.get(s.playerId) || s;
      const k = 1 - s.t / 0.9;
      ctx.strokeStyle = `rgba(255,210,31,${k})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = 26 + Math.random() * 22;
        jaggedLine(p.x, p.y - 30, p.x + Math.cos(a) * r, p.y - 30 + Math.sin(a) * r, 12);
      }
      ctx.stroke();
      // A bolt from above the head
      ctx.lineWidth = 4;
      ctx.beginPath();
      jaggedLine(p.x + (Math.random() - 0.5) * 20, p.y - 110, p.x, p.y - 45, 22);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawNameTag(p, sx, sy) {
    const size = Math.round(14 * Math.max(0.85, zoom));
    ctx.font = `700 ${size}px 'Atkinson Hyperlegible', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(10,30,59,0.9)';
    ctx.strokeText(p.name, sx, sy);
    ctx.fillStyle = p.ally ? FAULT : p.ghost ? '#a9c0d9' : '#eaf1f7';
    ctx.fillText(p.name, sx, sy);
  }

  function render(view) {
    if (!ctx) return;
    const { time, dt } = view;
    updateEffects(dt);

    if (!camera.ready || view.snapCamera) {
      camera.x = view.me.x;
      camera.y = view.me.y - 20;
      camera.ready = true;
    } else {
      const k = 1 - Math.exp(-dt * 10);
      camera.x += (view.me.x - camera.x) * k;
      camera.y += (view.me.y - 20 - camera.y) * k;
    }
    shakeAmount = Math.max(0, shakeAmount - dt * 30);
    const sx = (Math.random() - 0.5) * shakeAmount;
    const sy = (Math.random() - 0.5) * shakeAmount;

    drawSheet();

    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * (width / 2 - camera.x * zoom + sx), dpr * (height / 2 - camera.y * zoom + sy));
    const world = window.World.canvas;
    const viewW = width / zoom;
    const viewH = height / zoom;
    const left = Math.max(0, Math.floor(camera.x - viewW / 2 - T));
    const top = Math.max(0, Math.floor(camera.y - viewH / 2 - T));
    const w = Math.min(world.width - left, Math.ceil(viewW + T * 2));
    const h = Math.min(world.height - top, Math.ceil(viewH + T * 2));
    if (w > 0 && h > 0) ctx.drawImage(world, left, top, w, h, left, top, w, h);

    drawDynamicProps(view, time);

    const ghostView = !view.me.alive;
    const visionPx = view.me.vision * T;
    const canSee = (x, y) =>
      ghostView || (Math.hypot(x - view.me.x, y - view.me.y) <= visionPx + 10 && hasLineOfSight(view.me.x, view.me.y - 10, x, y - 10));

    for (const b of view.bodies) {
      if (!canSee(b.x, b.y)) continue;
      drawBody(ctx, b.x, b.y, b.color, b.mask, { time, facing: b.facing });
      if (view.reportTarget === b.id) {
        ctx.strokeStyle = VOLTAGE;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.lineDashOffset = -time * 30;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, 34, 13, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    const visible = view.players.filter(p => p.isMe || canSee(p.x, p.y));
    visible.sort((a, b) => a.y - b.y);
    const positions = new Map(view.players.map(p => [p.id, p]));
    for (const p of visible) {
      if (p.inVent) continue;
      drawCharacter(ctx, p.x, p.y, p.color, p.mask, {
        facing: p.facing,
        walk: p.walk,
        moving: p.moving,
        ghost: p.ghost,
        time: time + p.seed,
        glow: p.glow,
      });
    }
    drawShockArcs(positions);

    for (const p of particles) {
      ctx.globalAlpha = 1 - p.life / p.max;
      ctx.fillStyle = p.color;
      if (p.smoke) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + p.life * 2), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawFog(view, sx, sy, time);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of visible) {
      if (p.inVent) continue;
      const s = worldToScreen(p.x + sx / zoom, p.y + sy / zoom);
      drawNameTag(p, s.x, s.y - 70 * zoom);
    }

    drawScreenEffects(view, time);
  }

  function drawFog(view, sx, sy, time) {
    const fw = fog.width;
    const fh = fog.height;
    const fs = fw / width;
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.globalCompositeOperation = 'source-over';
    fctx.clearRect(0, 0, fw, fh);
    if (!view.me.alive) return;
    const lightsOut = view.sabotage && view.sabotage.type === 'lights';
    // Outside your sight the plan stays readable but people vanish.
    fctx.fillStyle = lightsOut ? 'rgba(8,22,44,0.94)' : 'rgba(10,30,59,0.7)';
    fctx.fillRect(0, 0, fw, fh);
    const radius = view.me.vision * T * (lightsOut ? 1 + Math.sin(time * 23) * 0.03 : 1);
    const ox = view.me.x;
    const oy = view.me.y - 10;
    const poly = visibilityPolygon(ox, oy, radius);
    fctx.setTransform(fs * zoom, 0, 0, fs * zoom, fs * (width / 2 - camera.x * zoom + sx), fs * (height / 2 - camera.y * zoom + sy));
    fctx.globalCompositeOperation = 'destination-out';
    const g = fctx.createRadialGradient(ox, oy, radius * 0.2, ox, oy, radius);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.75, 'rgba(0,0,0,0.95)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    fctx.fillStyle = g;
    fctx.beginPath();
    fctx.moveTo(poly[0], poly[1]);
    for (let i = 2; i < poly.length; i += 2) fctx.lineTo(poly[i], poly[i + 1]);
    fctx.closePath();
    fctx.fill();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fog, 0, 0, fw, fh, 0, 0, width * dpr, height * dpr);
  }

  function drawScreenEffects(view, time) {
    if (view.sabotage && view.sabotage.type === 'reactor') {
      // Hazard frame that pulses while the reactor overheats.
      const a = 0.35 + 0.35 * Math.sin(time * 6);
      ctx.strokeStyle = `rgba(255,90,78,${a})`;
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, width - 10, height - 10);
    }
    if (!view.me.alive) {
      ctx.strokeStyle = 'rgba(169,192,217,0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 10]);
      ctx.strokeRect(10, 10, width - 20, height - 20);
      ctx.setLineDash([]);
    }
  }

  window.Renderer = {
    init,
    render,
    resize,
    shake,
    burst,
    shock,
    flashStation,
    ventPuff,
    worldToScreen,
    screenToWorld,
    hasLineOfSight,
    get zoom() {
      return zoom;
    },
  };
})();
