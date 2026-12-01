// Title screen, lobby, and the animated menu backdrop.
(function () {
  const { COLORS, MASKS, SETTINGS_SCHEMA } = window.SB;
  const $ = id => document.getElementById(id);

  const titleScreen = $('screen-title');
  const lobbyScreen = $('screen-lobby');
  const joinForm = $('join-form');
  const nameInput = $('name-input');
  const joinStatus = $('join-status');
  const joinBtn = $('join-btn');

  let state = null;
  let myId = null;
  let localColor = null;
  let localMask = null;
  const portraitCanvases = new Map();

  try { nameInput.value = localStorage.getItem('sb-name') || ''; } catch (e) { /* ignore */ }

  function toast(text, kind = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 2700);
  }

  // ---------------------------------------------------------------------------
  // Title

  joinForm.addEventListener('submit', async e => {
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) {
      setStatus('Pick a callsign first.', true);
      nameInput.focus();
      return;
    }
    try { localStorage.setItem('sb-name', name); } catch (err) { /* ignore */ }
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem('sb-look') || '{}'); } catch (err) { /* ignore */ }
    joinBtn.disabled = true;
    setStatus('Docking…');
    const reply = await window.Net.join({ name, color: prefs.color, mask: prefs.mask });
    joinBtn.disabled = false;
    if (!reply.ok) {
      setStatus(reply.error, true);
      window.SFX.play('error');
    } else {
      setStatus('');
      window.SFX.play('join');
    }
  });

  function setStatus(text, error = false) {
    joinStatus.textContent = text;
    joinStatus.classList.toggle('error', error);
  }

  // ---------------------------------------------------------------------------
  // Lobby: locker (colour + mask)

  const swatches = $('swatches');
  COLORS.forEach(c => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.background = `linear-gradient(160deg, ${c.hex}, ${c.dark})`;
    b.title = c.name;
    b.setAttribute('aria-label', c.name);
    b.dataset.color = c.id;
    b.addEventListener('click', () => pickProfile({ color: c.id }));
    swatches.appendChild(b);
  });

  const masks = $('masks');
  MASKS.forEach((name, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mask-opt';
    b.title = name;
    b.setAttribute('aria-label', `${name} mask`);
    b.dataset.mask = String(i);
    const c = document.createElement('canvas');
    b.appendChild(c);
    b.addEventListener('click', () => pickProfile({ mask: i }));
    masks.appendChild(b);
  });

  function drawMaskIcons() {
    masks.querySelectorAll('canvas').forEach((c, i) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth || 40;
      const h = c.clientHeight || 40;
      c.width = w * dpr;
      c.height = h * dpr;
      const ctx = c.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(w / 2, h / 2 + 1);
      const s = Math.min(w, h) / 30;
      ctx.scale(s, s);
      window.Art.drawMask(ctx, i, '#7ff4ff', false);
    });
  }

  async function pickProfile(change) {
    window.SFX.play('click');
    const reply = await window.Net.call('profile', change);
    if (!reply.ok) {
      toast(reply.error, 'error');
      window.SFX.play('error');
      return;
    }
    if (change.color) localColor = change.color;
    if (change.mask !== undefined) localMask = change.mask;
    try {
      const prefs = JSON.parse(localStorage.getItem('sb-look') || '{}');
      localStorage.setItem('sb-look', JSON.stringify(Object.assign(prefs, change)));
    } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------------------
  // Lobby: settings

  const settingsEl = $('settings');
  const settingRows = {};
  Object.entries(SETTINGS_SCHEMA).forEach(([key, spec]) => {
    const row = document.createElement('div');
    row.className = 'setting';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = spec.label;
    row.appendChild(lbl);
    if (spec.type === 'bool') {
      const t = document.createElement('button');
      t.type = 'button';
      t.className = 'toggle';
      t.setAttribute('aria-label', spec.label);
      t.addEventListener('click', () => changeSetting(key, !state.settings[key]));
      row.appendChild(t);
      settingRows[key] = { toggle: t };
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'stepper';
      const minus = document.createElement('button');
      minus.type = 'button';
      minus.textContent = '−';
      minus.setAttribute('aria-label', `Decrease ${spec.label}`);
      const val = document.createElement('span');
      val.className = 'val';
      const plus = document.createElement('button');
      plus.type = 'button';
      plus.textContent = '+';
      plus.setAttribute('aria-label', `Increase ${spec.label}`);
      minus.addEventListener('click', () => changeSetting(key, +(state.settings[key] - spec.step).toFixed(2)));
      plus.addEventListener('click', () => changeSetting(key, +(state.settings[key] + spec.step).toFixed(2)));
      wrap.append(minus, val, plus);
      row.appendChild(wrap);
      settingRows[key] = { minus, plus, val };
    }
    settingsEl.appendChild(row);
  });

  async function changeSetting(key, value) {
    window.SFX.play('tick');
    const reply = await window.Net.call('settings', { [key]: value });
    if (!reply.ok) toast(reply.error, 'error');
  }

  function renderSettings(isHost) {
    settingsEl.classList.toggle('locked', !isHost);
    $('settings-lock').textContent = isHost ? 'You are host' : 'Host only';
    for (const [key, spec] of Object.entries(SETTINGS_SCHEMA)) {
      const row = settingRows[key];
      const value = state.settings[key];
      if (row.toggle) {
        row.toggle.classList.toggle('on', Boolean(value));
      } else {
        row.val.textContent = `${value}${spec.unit || ''}`;
        row.minus.disabled = value <= spec.min;
        row.plus.disabled = value >= spec.max;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Lobby: crew list

  const crewList = $('crew-list');
  function renderCrew(isHost) {
    const roster = state.roster;
    $('crew-count').textContent = `${roster.length}/12`;
    const ids = roster.map(r => r.id);
    // Remove departed
    for (const el of [...crewList.children]) {
      if (!ids.includes(el.dataset.id)) el.remove();
    }
    roster.forEach((r, index) => {
      let el = crewList.querySelector(`[data-id="${r.id}"]`);
      if (!el) {
        el = document.createElement('li');
        el.className = 'crew-item';
        el.dataset.id = r.id;
        el.innerHTML = '<canvas></canvas><div class="who"><div class="nm"></div><div class="tag"></div></div>';
        const kick = document.createElement('button');
        kick.type = 'button';
        kick.className = 'kick';
        kick.textContent = '✕';
        kick.title = `Remove ${r.name}`;
        kick.addEventListener('click', async () => {
          const reply = await window.Net.call('kick', { playerId: r.id });
          if (!reply.ok) toast(reply.error, 'error');
        });
        el.appendChild(kick);
        crewList.appendChild(el);
      }
      if (crewList.children[index] !== el) crewList.insertBefore(el, crewList.children[index]);
      el.classList.toggle('me', r.id === myId);
      el.classList.toggle('offline', !r.connected);
      el.querySelector('.nm').textContent = r.name;
      const tag = el.querySelector('.tag');
      tag.textContent = r.id === state.hostId ? 'Host' : r.connected ? (r.id === myId ? 'You' : 'Ready') : 'Reconnecting';
      tag.classList.toggle('host', r.id === state.hostId);
      el.querySelector('.kick').classList.toggle('hidden', !isHost || r.id === myId);
      const canvas = el.querySelector('canvas');
      const key = `${r.color}|${r.mask}`;
      if (canvas.dataset.key !== key) {
        canvas.dataset.key = key;
        portraitCanvases.set(r.id, canvas);
        window.Art.drawPortrait(canvas, r.color, r.mask, { feet: 0.95 });
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Lobby: preview animation

  const preview = $('preview-canvas');
  let previewRaf = null;
  function animatePreview(t) {
    if (lobbyScreen.classList.contains('hidden')) {
      previewRaf = null;
      return;
    }
    const me = state && state.roster.find(r => r.id === myId);
    if (me) {
      const time = t / 1000;
      const walking = Math.sin(time * 0.6) > 0.3;
      window.Art.drawPortrait(preview, localColor || me.color, localMask !== null ? localMask : me.mask, {
        time,
        zoom: 0.62,
        feet: 0.88,
        moving: walking,
        walk: time * 9,
        facing: Math.sin(time * 0.3) > 0 ? 1 : -1,
      });
    }
    previewRaf = requestAnimationFrame(animatePreview);
  }

  $('leave-btn').addEventListener('click', async () => {
    window.SFX.play('click');
    await window.Net.leave();
  });

  $('start-btn').addEventListener('click', async () => {
    const reply = await window.Net.call('start');
    if (!reply.ok) {
      toast(reply.error, 'error');
      window.SFX.play('error');
    }
  });

  $('lobby-mute').addEventListener('click', toggleMute);
  function toggleMute() {
    window.SFX.setMuted(!window.SFX.muted);
    document.querySelectorAll('#lobby-mute, #mute-btn').forEach(b => b.classList.toggle('off', window.SFX.muted));
  }
  document.querySelectorAll('#lobby-mute, #mute-btn').forEach(b => b.classList.toggle('off', window.SFX.muted));

  function renderLobby(newState, playerId) {
    state = newState;
    myId = playerId;
    const me = state.roster.find(r => r.id === myId);
    if (!me) return;
    if (localColor !== me.color) localColor = me.color;
    if (localMask !== me.mask) localMask = me.mask;
    const isHost = state.hostId === myId;
    $('preview-name').textContent = me.name;
    const taken = new Set(state.roster.filter(r => r.id !== myId).map(r => r.color));
    swatches.querySelectorAll('.swatch').forEach(s => {
      s.classList.toggle('selected', s.dataset.color === me.color);
      s.classList.toggle('taken', taken.has(s.dataset.color));
    });
    masks.querySelectorAll('.mask-opt').forEach(m => m.classList.toggle('selected', Number(m.dataset.mask) === me.mask));
    renderCrew(isHost);
    renderSettings(isHost);
    const url = state.joinUrls && state.joinUrls[0];
    $('join-url').innerHTML = url ? `Join on the same Wi-Fi: <b>${url.replace(/[<>&]/g, '')}</b>` : '';
    const startBtn = $('start-btn');
    const enough = state.roster.length >= state.minPlayers;
    startBtn.classList.toggle('hidden', !isHost);
    startBtn.disabled = !enough;
    const hint = $('lobby-hint');
    if (!enough) hint.textContent = `Waiting for crew — need ${state.minPlayers - state.roster.length} more to launch.`;
    else if (isHost) hint.textContent = state.roster.length < 5 && state.settings.masked ? 'Tip: the Masked joins at 5+ players.' : 'Everyone aboard? Launch when ready.';
    else hint.textContent = 'Waiting for the host to launch…';
  }

  // ---------------------------------------------------------------------------
  // Animated backdrop for menus: drifting stars and floating operatives

  const bg = $('menu-bg');
  const bctx = bg.getContext('2d');
  const bgStars = Array.from({ length: 220 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() }));
  const floaters = Array.from({ length: 5 }, (_, i) => ({
    color: COLORS[(i * 5) % COLORS.length].id,
    mask: i % MASKS.length,
    x: Math.random(),
    y: Math.random(),
    vx: (Math.random() - 0.5) * 0.012,
    vy: (Math.random() - 0.5) * 0.008,
    rot: Math.random() * 6,
    vr: (Math.random() - 0.5) * 0.4,
    scale: 0.7 + Math.random() * 0.8,
  }));
  let bgVisible = true;
  let last = performance.now();
  function drawBg(t) {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (bgVisible) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (bg.width !== Math.round(w * dpr)) {
        bg.width = Math.round(w * dpr);
        bg.height = Math.round(h * dpr);
      }
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g = bctx.createRadialGradient(w * 0.7, h * 0.2, 0, w * 0.5, h * 0.6, Math.max(w, h));
      g.addColorStop(0, '#1a1440');
      g.addColorStop(0.35, '#0b1430');
      g.addColorStop(1, '#03050b');
      bctx.fillStyle = g;
      bctx.fillRect(0, 0, w, h);
      // nebula wisps
      const n = bctx.createRadialGradient(w * 0.15, h * 0.85, 0, w * 0.15, h * 0.85, w * 0.5);
      n.addColorStop(0, 'rgba(255,59,92,0.12)');
      n.addColorStop(1, 'rgba(255,59,92,0)');
      bctx.fillStyle = n;
      bctx.fillRect(0, 0, w, h);
      for (const s of bgStars) {
        s.x -= dt * 0.004 * (0.3 + s.z);
        if (s.x < 0) s.x += 1;
        const a = 0.3 + s.z * 0.7;
        bctx.fillStyle = `rgba(220,230,255,${a})`;
        bctx.fillRect(s.x * w, s.y * h, s.z > 0.9 ? 2 : 1, s.z > 0.9 ? 2 : 1);
      }
      const time = t / 1000;
      for (const f of floaters) {
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.rot += f.vr * dt;
        if (f.x < -0.15) f.x = 1.15;
        if (f.x > 1.15) f.x = -0.15;
        if (f.y < -0.15) f.y = 1.15;
        if (f.y > 1.15) f.y = -0.15;
        bctx.save();
        bctx.globalAlpha = 0.35;
        bctx.translate(f.x * w, f.y * h);
        bctx.rotate(f.rot);
        window.Art.drawCharacter(bctx, 0, 30 * f.scale, f.color, f.mask, { scale: f.scale, time, ghost: false });
        bctx.restore();
      }
    }
    requestAnimationFrame(drawBg);
  }
  requestAnimationFrame(drawBg);

  // ---------------------------------------------------------------------------

  function show(which, newState, playerId) {
    titleScreen.classList.toggle('hidden', which !== 'title');
    lobbyScreen.classList.toggle('hidden', which !== 'lobby');
    bgVisible = which === 'title' || which === 'lobby';
    bg.classList.toggle('hidden', !bgVisible);
    if (which === 'lobby') {
      renderLobby(newState, playerId);
      if (!previewRaf) previewRaf = requestAnimationFrame(animatePreview);
      requestAnimationFrame(drawMaskIcons);
    }
    if (which === 'title') setTimeout(() => nameInput.focus(), 50);
  }

  window.addEventListener('resize', () => {
    if (!lobbyScreen.classList.contains('hidden')) drawMaskIcons();
  });

  window.Menus = { show, toast, toggleMute, setStatus };
})();
