// Character art for MASKED: Signal Break — hooded operatives with face masks.
// Everything is drawn procedurally so there are no image assets to load.
(function () {
  const { COLORS } = window.SB;
  const colorById = Object.fromEntries(COLORS.map(c => [c.id, c]));

  function palette(colorId) {
    return colorById[colorId] || COLORS[0];
  }

  function shade(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255;
    let g = (n >> 8) & 255;
    let b = n & 255;
    const t = amount < 0 ? 0 : 255;
    const p = Math.abs(amount);
    r = Math.round((t - r) * p + r);
    g = Math.round((t - g) * p + g);
    b = Math.round((t - b) * p + b);
    return `rgb(${r},${g},${b})`;
  }

  /**
   * Draws the mask face plate. Coordinates are relative to the face centre,
   * already mirrored for facing direction. `glow` colours the eye lights.
   */
  function drawMask(ctx, mask, glow, cracked) {
    const plate = '#ece6da';
    const plateShade = '#b9b2a6';
    ctx.save();
    // Face plate silhouette varies per mask.
    ctx.beginPath();
    if (mask === 2) {
      // Fox: pointed chin and ears
      ctx.moveTo(-9, -8);
      ctx.lineTo(-11, -15);
      ctx.lineTo(-4, -10);
      ctx.lineTo(4, -10);
      ctx.lineTo(11, -15);
      ctx.lineTo(9, -8);
      ctx.quadraticCurveTo(10, 2, 0, 10);
      ctx.quadraticCurveTo(-10, 2, -9, -8);
    } else if (mask === 1) {
      // Oni: wide jaw with horns
      ctx.moveTo(-10, -7);
      ctx.lineTo(-12, -15);
      ctx.lineTo(-5, -10);
      ctx.lineTo(5, -10);
      ctx.lineTo(12, -15);
      ctx.lineTo(10, -7);
      ctx.quadraticCurveTo(11, 8, 0, 9);
      ctx.quadraticCurveTo(-11, 8, -10, -7);
    } else {
      ctx.ellipse(0, -1, 10, 11, 0, 0, Math.PI * 2);
    }
    const grad = ctx.createLinearGradient(0, -12, 0, 10);
    grad.addColorStop(0, plate);
    grad.addColorStop(1, plateShade);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(20,24,34,0.55)';
    ctx.stroke();

    ctx.shadowColor = glow;
    ctx.shadowBlur = 8;
    ctx.fillStyle = glow;
    ctx.strokeStyle = glow;
    ctx.lineCap = 'round';
    switch (mask) {
      case 0: // Visor: one glowing slit
        roundRect(ctx, -8, -4, 16, 4, 2);
        ctx.fill();
        break;
      case 1: // Oni: angry slanted eyes and fangs
        ctx.beginPath();
        ctx.moveTo(-7, -5); ctx.lineTo(-2, -2.5); ctx.lineTo(-7, -1.5); ctx.closePath();
        ctx.moveTo(7, -5); ctx.lineTo(2, -2.5); ctx.lineTo(7, -1.5); ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#2a1d24';
        ctx.fillRect(-5, 3, 10, 2.4);
        ctx.fillStyle = plate;
        ctx.beginPath();
        ctx.moveTo(-4, 3); ctx.lineTo(-3, 6); ctx.lineTo(-2, 3);
        ctx.moveTo(4, 3); ctx.lineTo(3, 6); ctx.lineTo(2, 3);
        ctx.fill();
        break;
      case 2: // Fox: narrow eyes, cheek marks
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-7, -3); ctx.lineTo(-2.5, -1.5);
        ctx.moveTo(7, -3); ctx.lineTo(2.5, -1.5);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#e0475c';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(-8, 1); ctx.lineTo(-5, 2);
        ctx.moveTo(-8, 3); ctx.lineTo(-5, 3.6);
        ctx.moveTo(8, 1); ctx.lineTo(5, 2);
        ctx.moveTo(8, 3); ctx.lineTo(5, 3.6);
        ctx.stroke();
        break;
      case 3: // Ghost: hollow round eyes and mouth
        ctx.beginPath();
        ctx.arc(-4, -3, 2.6, 0, Math.PI * 2);
        ctx.arc(4, -3, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#1c2130';
        ctx.beginPath();
        ctx.ellipse(0, 4.5, 2, 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 4: // Glyph: dot eyes and a vertical sigil
        ctx.beginPath();
        ctx.arc(-4.5, -3, 1.7, 0, Math.PI * 2);
        ctx.arc(4.5, -3, 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -9); ctx.lineTo(0, 6);
        ctx.moveTo(-3, 3); ctx.lineTo(0, 6); ctx.lineTo(3, 3);
        ctx.stroke();
        break;
      case 5: // Cyclops: one large lens
      default:
        ctx.beginPath();
        ctx.arc(0, -2, 4.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(1.4, -3.4, 1.3, 0, Math.PI * 2);
        ctx.fill();
        break;
    }
    if (cracked) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(25,20,30,0.85)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-2, -11); ctx.lineTo(1, -4); ctx.lineTo(-2, 0); ctx.lineTo(2, 6); ctx.lineTo(0, 10);
      ctx.moveTo(1, -4); ctx.lineTo(6, -6);
      ctx.stroke();
    }
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /**
   * Draw a standing/walking operative. (x, y) is the feet position.
   * opts: facing (1|-1), walk (phase in radians), moving, ghost, scale, glow, time
   */
  function drawCharacter(ctx, x, y, colorId, mask, opts = {}) {
    const pal = palette(colorId);
    const facing = opts.facing || 1;
    const scale = opts.scale || 1;
    const time = opts.time || 0;
    const moving = Boolean(opts.moving);
    const walk = opts.walk || 0;
    const ghost = Boolean(opts.ghost);
    const glow = opts.glow || '#bdf7ff';

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    const bob = ghost ? Math.sin(time * 2.4) * 3 - 6 : moving ? -Math.abs(Math.sin(walk)) * 3 : Math.sin(time * 2) * 0.6;
    if (ghost) ctx.globalAlpha *= 0.55;

    // Ground shadow
    if (!ghost) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 15, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.scale(facing, 1);
    ctx.translate(0, bob);

    // Legs
    if (!ghost) {
      const swing = moving ? Math.sin(walk) * 5 : 0;
      ctx.fillStyle = pal.dark;
      roundRect(ctx, -9 + swing, -10, 7, 10, 3);
      ctx.fill();
      roundRect(ctx, 2 - swing, -10, 7, 10, 3);
      ctx.fill();
      ctx.fillStyle = '#1b2030';
      roundRect(ctx, -10 + swing, -3, 9, 4, 2);
      ctx.fill();
      roundRect(ctx, 1 - swing, -3, 9, 4, 2);
      ctx.fill();
    }

    // Cloak body
    const sway = moving ? Math.sin(walk * 2) * 1.5 : Math.sin(time * 1.6) * 0.8;
    ctx.beginPath();
    ctx.moveTo(-8, -46);
    ctx.quadraticCurveTo(0, -54, 9, -46);
    ctx.quadraticCurveTo(16, -34, 15, -20);
    ctx.lineTo(17 + sway, -8);
    if (ghost) {
      // Wavy spectral hem
      for (let i = 0; i <= 6; i++) {
        const px = 17 - (i / 6) * 34;
        const py = -8 + Math.sin(time * 6 + i * 1.3) * 3 + (i % 2 ? 4 : 0);
        ctx.lineTo(px, py);
      }
    } else {
      ctx.lineTo(9 + sway, -6);
      ctx.lineTo(4, -9);
      ctx.lineTo(-2, -6);
      ctx.lineTo(-9, -9);
      ctx.lineTo(-16 + sway, -7);
    }
    ctx.quadraticCurveTo(-16, -30, -8, -46);
    ctx.closePath();
    const body = ctx.createLinearGradient(-16, -50, 16, -6);
    body.addColorStop(0, shade(pal.hex, 0.25));
    body.addColorStop(0.45, pal.hex);
    body.addColorStop(1, pal.dark);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(8,10,18,0.75)';
    ctx.stroke();

    // Cloak fold highlight + belt with signal light
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-10, -38);
    ctx.quadraticCurveTo(-12, -26, -11, -14);
    ctx.stroke();
    ctx.fillStyle = 'rgba(10,12,20,0.55)';
    ctx.fillRect(-14, -21, 29, 4);
    ctx.fillStyle = glow;
    ctx.shadowColor = glow;
    ctx.shadowBlur = 6;
    ctx.fillRect(5, -20.5, 4, 3);
    ctx.shadowBlur = 0;

    // Hood opening (dark) and mask
    ctx.fillStyle = '#0b0e17';
    ctx.beginPath();
    ctx.ellipse(4, -37, 10.5, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(5, -37);
    ctx.scale(0.86, 0.86);
    drawMask(ctx, mask, glow, false);
    ctx.restore();

    // Hood antenna with blinking tip
    ctx.strokeStyle = pal.dark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-3, -50);
    ctx.lineTo(-7, -58);
    ctx.stroke();
    const blink = 0.5 + 0.5 * Math.sin(time * 5 + (colorId || '').length);
    ctx.fillStyle = `rgba(255,90,110,${0.4 + blink * 0.6})`;
    ctx.shadowColor = '#ff5a6e';
    ctx.shadowBlur = 8 * blink;
    ctx.beginPath();
    ctx.arc(-7, -58.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** A severed operative: collapsed cloak, cracked mask knocked aside, static sparks. */
  function drawBody(ctx, x, y, colorId, mask, opts = {}) {
    const pal = palette(colorId);
    const time = opts.time || 0;
    const facing = opts.facing || 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(0, 2, 26, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    // Slumped cloak
    ctx.beginPath();
    ctx.moveTo(-24, 2);
    ctx.quadraticCurveTo(-22, -14, -4, -16);
    ctx.quadraticCurveTo(14, -18, 22, -6);
    ctx.quadraticCurveTo(26, 2, 18, 4);
    ctx.lineTo(-20, 5);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -18, 0, 5);
    g.addColorStop(0, pal.hex);
    g.addColorStop(1, pal.dark);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(8,10,18,0.8)';
    ctx.stroke();
    // Empty hood
    ctx.fillStyle = '#0b0e17';
    ctx.beginPath();
    ctx.ellipse(14, -8, 7, 6, -0.4, 0, Math.PI * 2);
    ctx.fill();
    // Cracked mask lying beside the body
    ctx.save();
    ctx.translate(-30, -2);
    ctx.rotate(-0.9);
    ctx.scale(0.75, 0.75);
    drawMask(ctx, mask, 'rgba(120,130,150,0.5)', true);
    ctx.restore();
    // Signal static
    for (let i = 0; i < 4; i++) {
      const t = (time * 1.7 + i * 0.37) % 1;
      ctx.fillStyle = `rgba(160,240,255,${(1 - t) * 0.8})`;
      ctx.fillRect(-10 + i * 7 + Math.sin(i * 9 + time) * 4, -14 - t * 22, 2, 2);
    }
    ctx.restore();
  }

  /** Render a portrait (head & shoulders) into a canvas, e.g. for meeting cards. */
  function drawPortrait(canvas, colorId, mask, opts = {}) {
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const scale = (h / 62) * (opts.zoom || 1);
    if (opts.dead) ctx.globalAlpha = 0.45;
    drawCharacter(ctx, w / 2 - 2 * scale, h * (opts.feet || 0.98), colorId, mask, {
      scale,
      facing: opts.facing || 1,
      time: opts.time || 0,
      moving: opts.moving,
      walk: opts.walk,
      glow: opts.glow,
    });
    ctx.globalAlpha = 1;
  }

  window.Art = { drawCharacter, drawBody, drawMask, drawPortrait, palette, shade, roundRect };
})();
