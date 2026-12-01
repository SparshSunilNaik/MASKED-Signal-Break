// Canvas renderer: starfield, station, characters, line-of-sight lighting and effects.
(function () {
  const { MAP } = window.SB;
  const T = MAP.TILE;
  const { drawCharacter, drawBody, roundRect } = window.Art;
  const hexToRgba = window.World.hexToRgba;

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
  const stars = [];
  const ventPuffs = [];

  function init(el) {
    canvas = el;
    ctx = canvas.getContext('2d');
    fog = document.createElement('canvas');
    fctx = fog.getContext('2d');
    for (let i = 0; i < 260; i++) {
      stars.push({ x: Math.random(), y: Math.random(), z: 0.15 + Math.random() * 0.85, tw: Math.random() * Math.PI * 2 });
    }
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
    // Fog at reduced resolution — it's a soft gradient so this is invisible and much cheaper.
    fog.width = Math.ceil(width / 2);
    fog.height = Math.ceil(height / 2);
    // Show roughly 14 tiles vertically on desktop, a little more on small phones.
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

  /** Distance a ray travels from (ox, oy) along angle before hitting a wall (pixels). */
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
      if (MAP.blocksSight(tx, ty)) {
        // Let light spill a little onto the wall face so walls read clearly.
        return Math.min(maxDist, travelled + 14);
      }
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

  function shake(amount) {
    shakeAmount = Math.max(shakeAmount, amount);
  }

  function burst(x, y, color, count = 18, speed = 160) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random());
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0, max: 0.5 + Math.random() * 0.6, color, size: 2 + Math.random() * 3 });
    }
  }

  function ventPuff(x, y) {
    ventPuffs.push({ x, y, t: 0 });
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      particles.push({ x, y, vx: Math.cos(a) * 70, vy: Math.sin(a) * 40 - 30, life: 0, max: 0.8, color: 'rgba(180,190,210,0.7)', size: 5 + Math.random() * 5, smoke: true });
    }
  }

  function updateParticles(dt) {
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
    for (let i = ventPuffs.length - 1; i >= 0; i--) {
      ventPuffs[i].t += dt;
      if (ventPuffs[i].t > 0.6) ventPuffs.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------------------
  // Drawing

  function drawStars(time) {
    const g = ctx.createRadialGradient(width * 0.3, height * 0.2, 0, width * 0.5, height * 0.5, Math.max(width, height));
    g.addColorStop(0, '#111a33');
    g.addColorStop(0.5, '#070a14');
    g.addColorStop(1, '#03040a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    const spanX = width + 200;
    const spanY = height + 200;
    for (const s of stars) {
      const px = ((s.x * spanX - camera.x * s.z * 0.15) % spanX + spanX) % spanX - 100;
      const py = ((s.y * spanY - camera.y * s.z * 0.15) % spanY + spanY) % spanY - 100;
      const a = 0.35 + 0.4 * s.z + 0.25 * Math.sin(time * 1.5 + s.tw);
      ctx.fillStyle = `rgba(210,225,255,${a})`;
      const size = s.z > 0.85 ? 2 : 1;
      ctx.fillRect(px, py, size, size);
    }
  }

  function drawDynamicProps(view, time) {
    // Reactor core glow
    const core = MAP.BLOCKERS.find(b => b.type === 'core');
    const cx = (core.x + core.w / 2) * T;
    const cy = (core.y + core.h / 2) * T;
    const critical = view.sabotage && view.sabotage.type === 'reactor';
    const pulse = 0.5 + 0.5 * Math.sin(time * (critical ? 9 : 2.2));
    const coreColor = critical ? '255,60,80' : '255,138,61';
    let g = ctx.createRadialGradient(cx, cy, 6, cx, cy, 70 + pulse * 14);
    g.addColorStop(0, `rgba(255,240,220,${0.95})`);
    g.addColorStop(0.3, `rgba(${coreColor},${0.75 + pulse * 0.2})`);
    g.addColorStop(1, `rgba(${coreColor},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 90, 0, Math.PI * 2);
    ctx.fill();

    // Engine exhaust glow
    for (const b of MAP.BLOCKERS) {
      if (b.type === 'engine') {
        const ex = (b.x + b.w / 2) * T;
        const ey = (b.y + b.h) * T;
        g = ctx.createRadialGradient(ex, ey, 2, ex, ey, 40);
        g.addColorStop(0, `rgba(120,220,255,${0.7 + 0.3 * Math.sin(time * 14 + b.x)})`);
        g.addColorStop(1, 'rgba(120,220,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(ex - 40, ey - 40, 80, 80);
      } else if (b.type === 'server') {
        for (let i = 0; i < 10; i++) {
          const on = Math.sin(time * 3 + i * 1.7 + b.y) > 0.2;
          ctx.fillStyle = on ? (i % 3 ? '#4dff9c' : '#3ef0ff') : '#1f2a33';
          ctx.fillRect(b.x * T + 14, b.y * T + 12 + i * 13, 4, 4);
        }
      }
    }

    // Emergency button
    const bx = MAP.EMERGENCY_BUTTON.x * T;
    const by = MAP.EMERGENCY_BUTTON.y * T - 6;
    g = ctx.createRadialGradient(bx, by, 4, bx, by, 46);
    g.addColorStop(0, `rgba(255,77,94,${0.5 + 0.25 * Math.sin(time * 3)})`);
    g.addColorStop(1, 'rgba(255,77,94,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a3042';
    ctx.beginPath();
    ctx.ellipse(bx, by + 6, 20, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    const dome = ctx.createRadialGradient(bx - 5, by - 6, 2, bx, by, 16);
    dome.addColorStop(0, '#ffb0ba');
    dome.addColorStop(0.4, '#ff3b5c');
    dome.addColorStop(1, '#8c1428');
    ctx.fillStyle = dome;
    ctx.beginPath();
    ctx.ellipse(bx, by, 15, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // My task markers: pulsing amber outline + bobbing arrow
    if (view.taskStations) {
      for (const id of view.taskStations) {
        const s = MAP.stationById[id];
        if (!s) continue;
        const sx = s.x * T;
        const wallY = (Math.floor(s.y) - 1) * T;
        const a = 0.55 + 0.45 * Math.sin(time * 4);
        ctx.strokeStyle = `rgba(255,210,63,${a})`;
        ctx.lineWidth = 3;
        roundRect(ctx, sx - 21, wallY + 7, 42, 36, 6);
        ctx.stroke();
      }
    }

    // Sabotage repair points flash red
    if (view.sabotage) {
      for (const f of MAP.FIXES) {
        if (f.sabotage !== view.sabotage.type) continue;
        const fx = f.x * T;
        const fy = f.mount === 'pad' ? f.y * T : (Math.floor(f.y) - 0.5) * T;
        const held = view.sabotage.held && view.sabotage.held.includes(f.id);
        const a = held ? 0.9 : 0.4 + 0.4 * Math.sin(time * 8);
        g = ctx.createRadialGradient(fx, fy, 2, fx, fy, 50);
        g.addColorStop(0, held ? `rgba(77,255,156,${a})` : `rgba(255,59,92,${a})`);
        g.addColorStop(1, 'rgba(255,59,92,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(fx, fy, 50, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Vents highlighted for infiltrators
    if (view.showVents) {
      for (const v of MAP.VENTS) {
        ctx.strokeStyle = `rgba(255,77,94,${0.25 + 0.2 * Math.sin(time * 3 + v.x)})`;
        ctx.lineWidth = 2;
        roundRect(ctx, v.x * T - 23, v.y * T - 17, 46, 34, 7);
        ctx.stroke();
      }
    }
    for (const puff of ventPuffs) {
      const v = MAP.VENTS.find(q => Math.hypot(q.x * T - puff.x, q.y * T - puff.y) < 10);
      if (!v) continue;
      const lift = Math.sin(Math.min(1, puff.t / 0.6) * Math.PI) * 10;
      ctx.fillStyle = '#4b566f';
      roundRect(ctx, v.x * T - 20, v.y * T - 14 - lift, 40, 28, 5);
      ctx.fill();
    }
  }

  function drawTargetRing(x, y, color, time) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -time * 30;
    ctx.beginPath();
    ctx.ellipse(x, y, 26, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawNameTag(p, sx, sy) {
    const label = p.name;
    ctx.font = `600 ${Math.round(13 * Math.max(0.85, zoom))}px 'Chakra Petch', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(label).width + 14;
    const h = 20 * Math.max(0.85, zoom);
    ctx.fillStyle = 'rgba(5,8,15,0.6)';
    roundRect(ctx, sx - w / 2, sy - h / 2, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = p.tagColor || '#e6edf7';
    ctx.fillText(label, sx, sy + 1);
    if (p.tagNote) {
      ctx.font = `700 ${Math.round(9 * Math.max(0.85, zoom))}px 'Chakra Petch', sans-serif`;
      ctx.fillStyle = p.tagColor || '#e6edf7';
      ctx.fillText(p.tagNote, sx, sy - h * 0.9);
    }
  }

  function render(view) {
    if (!ctx) return;
    const { time, dt } = view;
    updateParticles(dt);

    // Camera follows the local player smoothly.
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

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStars(time);

    // World space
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
    const canSee = (x, y) => ghostView || (Math.hypot(x - view.me.x, y - view.me.y) <= visionPx + 10 && hasLineOfSight(view.me.x, view.me.y - 10, x, y - 10));

    // Bodies
    for (const b of view.bodies) {
      if (!canSee(b.x, b.y)) continue;
      drawBody(ctx, b.x, b.y, b.color, b.mask, { time, facing: b.facing });
      if (view.reportTarget === b.id) drawTargetRing(b.x, b.y, 'rgba(255,181,71,0.9)', time);
    }

    // Characters, back to front
    const visible = view.players.filter(p => p.isMe || canSee(p.x, p.y));
    visible.sort((a, b) => a.y - b.y);
    for (const p of visible) {
      if (p.inVent) continue;
      if (view.killTarget === p.id) drawTargetRing(p.x, p.y, 'rgba(255,59,92,0.95)', time);
      drawCharacter(ctx, p.x, p.y, p.color, p.mask, {
        facing: p.facing,
        walk: p.walk,
        moving: p.moving,
        ghost: p.ghost,
        time: time + p.seed,
        glow: p.glow,
      });
    }

    // Particles
    for (const p of particles) {
      const a = 1 - p.life / p.max;
      ctx.globalAlpha = a;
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

    // Fog of war / lighting
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawFog(view, sx, sy, time);

    // Name tags on top of the fog, only for players we can see
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of visible) {
      if (p.inVent) continue;
      const s = worldToScreen(p.x + sx / zoom, p.y + sy / zoom);
      drawNameTag(p, s.x, s.y - 68 * zoom);
    }

    drawScreenEffects(view, time);
  }

  function drawFog(view, sx, sy, time) {
    const fw = fog.width;
    const fh = fog.height;
    const fs = fw / width; // fog scale relative to CSS pixels
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.globalCompositeOperation = 'source-over';
    fctx.clearRect(0, 0, fw, fh);
    if (!view.me.alive) {
      fctx.fillStyle = 'rgba(10,14,30,0.18)';
      fctx.fillRect(0, 0, fw, fh);
    } else {
      const lightsOut = view.sabotage && view.sabotage.type === 'lights';
      fctx.fillStyle = lightsOut ? 'rgba(2,3,8,0.97)' : 'rgba(3,5,12,0.86)';
      fctx.fillRect(0, 0, fw, fh);
      const radius = view.me.vision * T;
      const flicker = lightsOut ? 1 + Math.sin(time * 23) * 0.03 : 1;
      const ox = view.me.x;
      const oy = view.me.y - 10;
      const poly = visibilityPolygon(ox, oy, radius * flicker);
      fctx.setTransform(fs * zoom, 0, 0, fs * zoom, fs * (width / 2 - camera.x * zoom + sx), fs * (height / 2 - camera.y * zoom + sy));
      fctx.globalCompositeOperation = 'destination-out';
      const g = fctx.createRadialGradient(ox, oy, radius * 0.15, ox, oy, radius * flicker);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.92)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      fctx.fillStyle = g;
      fctx.beginPath();
      fctx.moveTo(poly[0], poly[1]);
      for (let i = 2; i < poly.length; i += 2) fctx.lineTo(poly[i], poly[i + 1]);
      fctx.closePath();
      fctx.fill();
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fog, 0, 0, fw, fh, 0, 0, width * dpr, height * dpr);
  }

  function drawScreenEffects(view, time) {
    if (view.sabotage) {
      const critical = view.sabotage.type === 'reactor';
      const pulse = 0.5 + 0.5 * Math.sin(time * (critical ? 6 : 3));
      const a = critical ? 0.22 + pulse * 0.25 : 0.08 + pulse * 0.08;
      const g = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.3, width / 2, height / 2, Math.max(width, height) * 0.75);
      g.addColorStop(0, 'rgba(255,40,70,0)');
      g.addColorStop(1, `rgba(255,40,70,${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }
    // Subtle vignette + scanlines for the CRT-console vibe
    const v = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.45, width / 2, height / 2, Math.max(width, height) * 0.8);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, width, height);
    if (!view.me.alive) {
      ctx.fillStyle = 'rgba(120,160,255,0.05)';
      for (let y = (time * 40) % 4; y < height; y += 4) ctx.fillRect(0, y, width, 1);
    }
  }

  window.Renderer = { init, render, resize, shake, burst, ventPuff, worldToScreen, screenToWorld, hasLineOfSight, get zoom() { return zoom; } };
})();
