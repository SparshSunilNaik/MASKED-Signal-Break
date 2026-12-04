// Character art for Masked: Signal Break — hooded operatives with face masks,
// drawn in the same flat, inked style as the station blueprint: solid suit colour,
// one flat shade band, a dark ink outline, no gradients or glows.
(function () {
  const { COLORS } = window.SB;
  const colorById = Object.fromEntries(COLORS.map(c => [c.id, c]));

  const INK = '#0a1e3b';
  const PLATE = '#eaf1f7';
  const ANTENNA_TIP = '#ff5a4e';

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

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** Face plate outline for each mask style, centred on (0, 0). */
  function maskPath(ctx, mask) {
    ctx.beginPath();
    if (mask === 2) {
      // Fox: pointed ears and chin
      ctx.moveTo(-9, -8);
      ctx.lineTo(-11, -15);
      ctx.lineTo(-4, -10);
      ctx.lineTo(4, -10);
      ctx.lineTo(11, -15);
      ctx.lineTo(9, -8);
      ctx.lineTo(0, 10);
      ctx.closePath();
    } else if (mask === 1) {
      // Oni: horns and a wide jaw
      ctx.moveTo(-10, -7);
      ctx.lineTo(-12, -15);
      ctx.lineTo(-5, -10);
      ctx.lineTo(5, -10);
      ctx.lineTo(12, -15);
      ctx.lineTo(10, -7);
      ctx.lineTo(8, 8);
      ctx.lineTo(-8, 8);
      ctx.closePath();
    } else if (mask === 4) {
      // Glyph: a squared plate
      ctx.rect(-9, -11, 18, 21);
    } else {
      ctx.ellipse(0, -1, 10, 11, 0, 0, Math.PI * 2);
    }
  }

  /**
   * Draws the mask face plate. Coordinates are relative to the face centre,
   * already mirrored for facing direction. `glow` colours the eye lights (flat).
   */
  function drawMask(ctx, mask, glow, cracked) {
    ctx.save();
    maskPath(ctx, mask);
    ctx.fillStyle = PLATE;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    ctx.fillStyle = glow;
    ctx.strokeStyle = glow;
    ctx.lineCap = 'butt';
    switch (mask) {
      case 0: // Visor: one slit
        ctx.fillStyle = INK;
        ctx.fillRect(-8, -5, 16, 5);
        ctx.fillStyle = glow;
        ctx.fillRect(-6, -4, 12, 3);
        break;
      case 1: // Oni: slanted eyes, teeth
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.moveTo(-7, -5);
        ctx.lineTo(-2, -2.5);
        ctx.lineTo(-7, -1.5);
        ctx.closePath();
        ctx.moveTo(7, -5);
        ctx.lineTo(2, -2.5);
        ctx.lineTo(7, -1.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(-5, 3, 10, 2.4);
        ctx.fillStyle = PLATE;
        ctx.beginPath();
        ctx.moveTo(-4, 3);
        ctx.lineTo(-3, 5.4);
        ctx.lineTo(-2, 3);
        ctx.moveTo(4, 3);
        ctx.lineTo(3, 5.4);
        ctx.lineTo(2, 3);
        ctx.fill();
        break;
      case 2: // Fox: narrow eyes and cheek marks
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-7, -3);
        ctx.lineTo(-2.5, -1.5);
        ctx.moveTo(7, -3);
        ctx.lineTo(2.5, -1.5);
        ctx.stroke();
        ctx.strokeStyle = ANTENNA_TIP;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-7, 1);
        ctx.lineTo(-4.5, 2);
        ctx.moveTo(7, 1);
        ctx.lineTo(4.5, 2);
        ctx.stroke();
        break;
      case 3: // Ghost: round eyes and mouth
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(-4, -3, 2.6, 0, Math.PI * 2);
        ctx.arc(4, -3, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(0, 4.5, 2, 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 4: // Glyph: dot eyes and a sigil
        ctx.fillStyle = INK;
        ctx.fillRect(-6, -4.5, 3, 3);
        ctx.fillRect(3, -4.5, 3, 3);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -9);
        ctx.lineTo(0, 6);
        ctx.moveTo(-3, 3);
        ctx.lineTo(0, 6);
        ctx.lineTo(3, 3);
        ctx.stroke();
        break;
      case 5: // Cyclops: one lens
      default:
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(0, -2, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, -2, 3, 0, Math.PI * 2);
        ctx.fill();
        break;
    }
    if (cracked) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-2, -11);
      ctx.lineTo(1, -4);
      ctx.lineTo(-2, 0);
      ctx.lineTo(2, 6);
      ctx.lineTo(0, 10);
      ctx.moveTo(1, -4);
      ctx.lineTo(6, -6);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The cloak silhouette, feet at (0, 0), facing right. */
  function cloakPath(ctx, sway, ghost, time) {
    ctx.beginPath();
    ctx.moveTo(-8, -46);
    ctx.quadraticCurveTo(0, -54, 9, -46);
    ctx.quadraticCurveTo(16, -34, 15, -20);
    ctx.lineTo(17 + sway, -8);
    if (ghost) {
      for (let i = 0; i <= 6; i++) {
        const px = 17 - (i / 6) * 34;
        const py = -8 + (i % 2 ? 5 : 0) + Math.sin(time * 6 + i * 1.3) * 2;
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
  }

  /**
   * Draw a standing or walking operative. (x, y) is the feet position.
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
    const glow = opts.glow || '#ffd21f';

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    const bob = ghost ? Math.sin(time * 2.4) * 3 - 6 : moving ? -Math.abs(Math.sin(walk)) * 3 : 0;

    if (!ghost) {
      ctx.fillStyle = 'rgba(10,30,59,0.45)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 15, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.scale(facing, 1);
    ctx.translate(0, bob);
    ctx.lineJoin = 'round';

    // Legs and boots
    if (!ghost) {
      const swing = moving ? Math.sin(walk) * 5 : 0;
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      for (const [lx, s] of [
        [-9, swing],
        [2, -swing],
      ]) {
        ctx.fillStyle = pal.dark;
        ctx.fillRect(lx + s, -10, 7, 9);
        ctx.strokeRect(lx + s, -10, 7, 9);
        ctx.fillStyle = INK;
        ctx.fillRect(lx + s - 1, -3, 9, 4);
      }
    }

    const sway = moving ? Math.sin(walk * 2) * 1.5 : 0;

    // Cloak: flat colour, then a flat shade band clipped to the back half.
    ctx.save();
    if (ghost) ctx.globalAlpha *= 0.45;
    cloakPath(ctx, sway, ghost, time);
    ctx.fillStyle = pal.hex;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = pal.dark;
    ctx.fillRect(-20, -60, 13, 60);
    ctx.restore();
    ctx.restore();
    cloakPath(ctx, sway, ghost, time);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    if (ghost) ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (!ghost) {
      // Belt with a status light
      ctx.fillStyle = INK;
      ctx.fillRect(-14, -21, 29, 4);
      ctx.fillStyle = glow;
      ctx.fillRect(5, -20.5, 4, 3);
    }

    // Hood opening and mask
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(4, -37, 10.5, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(5, -37);
    ctx.scale(0.86, 0.86);
    if (ghost) ctx.globalAlpha *= 0.6;
    drawMask(ctx, mask, glow, false);
    ctx.restore();

    // Antenna; the tip blinks between two flat states.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-3, -50);
    ctx.lineTo(-7, -58);
    ctx.stroke();
    const on = Math.sin(time * 5 + (colorId || '').length) > -0.2;
    ctx.fillStyle = on ? ANTENNA_TIP : INK;
    ctx.fillRect(-9.5, -61, 5, 5);
    ctx.restore();
  }

  /** A flatlined operative: slumped cloak, cracked mask knocked aside, a few sparks. */
  function drawBody(ctx, x, y, colorId, mask, opts = {}) {
    const pal = palette(colorId);
    const time = opts.time || 0;
    const facing = opts.facing || 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing, 1);
    ctx.fillStyle = 'rgba(10,30,59,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 2, 26, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-24, 2);
    ctx.quadraticCurveTo(-22, -14, -4, -16);
    ctx.quadraticCurveTo(14, -18, 22, -6);
    ctx.quadraticCurveTo(26, 2, 18, 4);
    ctx.lineTo(-20, 5);
    ctx.closePath();
    ctx.fillStyle = pal.hex;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = pal.dark;
    ctx.fillRect(-30, -4, 60, 12);
    ctx.restore();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(14, -8, 7, 6, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(-30, -2);
    ctx.rotate(-0.9);
    ctx.scale(0.75, 0.75);
    drawMask(ctx, mask, '#a9c0d9', true);
    ctx.restore();
    // Residual sparks
    ctx.fillStyle = '#ffd21f';
    for (let i = 0; i < 3; i++) {
      const t = (time * 1.4 + i * 0.37) % 1;
      if (t > 0.6) continue;
      ctx.fillRect(-8 + i * 8, -14 - t * 18, 2.5, 2.5);
    }
    ctx.restore();
  }

  /** Render a full-figure portrait into a canvas (lobby, meeting cards, end screen). */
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
