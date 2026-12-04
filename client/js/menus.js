// Title screen, lobby, and the blueprint backdrop behind them.
(function () {
  const { COLORS, MASKS, SETTINGS_SCHEMA, MAP } = window.SB;
  const $ = id => document.getElementById(id);

  const titleScreen = $('screen-title');
  const lobbyScreen = $('screen-lobby');
  const joinForm = $('join-form');
  const nameInput = $('name-input');
  const joinStatus = $('join-status');
  const joinBtn = $('join-btn');

  let state = null;
  let myId = null;

  try {
    nameInput.value = localStorage.getItem('sb-name') || '';
  } catch (e) {
    /* storage unavailable */
  }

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
      setStatus('Write a callsign in the "Drawn by" box first.', true);
      nameInput.focus();
      return;
    }
    try {
      localStorage.setItem('sb-name', name);
    } catch (err) {
      /* ignore */
    }
    let prefs = {};
    try {
      prefs = JSON.parse(localStorage.getItem('sb-look') || '{}');
    } catch (err) {
      /* ignore */
    }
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
  // Lobby: suit and mask

  const swatches = $('swatches');
  COLORS.forEach(c => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.background = c.hex;
    b.title = c.name;
    b.setAttribute('aria-label', c.name);
    b.setAttribute('aria-pressed', 'false');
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
    b.setAttribute('aria-pressed', 'false');
    b.dataset.mask = String(i);
    b.appendChild(document.createElement('canvas'));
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
      window.Art.drawMask(ctx, i, '#ffd21f', false);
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
    try {
      const prefs = JSON.parse(localStorage.getItem('sb-look') || '{}');
      localStorage.setItem('sb-look', JSON.stringify(Object.assign(prefs, change)));
    } catch (e) {
      /* ignore */
    }
  }

  // ---------------------------------------------------------------------------
  // Lobby: match settings (a spec table)

  const settingsEl = $('settings');
  const settingRows = {};
  Object.entries(SETTINGS_SCHEMA).forEach(([key, spec]) => {
    const row = document.createElement('div');
    row.className = 'setting';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = spec.label;
    lbl.id = `setting-${key}`;
    row.appendChild(lbl);
    if (spec.type === 'bool') {
      const t = document.createElement('button');
      t.type = 'button';
      t.className = 'toggle';
      t.setAttribute('aria-labelledby', lbl.id);
      t.setAttribute('aria-pressed', 'false');
      t.addEventListener('click', () => changeSetting(key, !state.settings[key]));
      row.appendChild(t);
      settingRows[key] = { toggle: t };
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'stepper';
      const minus = document.createElement('button');
      minus.type = 'button';
      minus.textContent = '−';
      minus.setAttribute('aria-label', `Less ${spec.label.toLowerCase()}`);
      const val = document.createElement('output');
      val.className = 'val';
      val.setAttribute('aria-labelledby', lbl.id);
      const plus = document.createElement('button');
      plus.type = 'button';
      plus.textContent = '+';
      plus.setAttribute('aria-label', `More ${spec.label.toLowerCase()}`);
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
    const lock = $('settings-lock');
    lock.textContent = isHost ? "You're the host" : 'Host only';
    lock.classList.toggle('mine', isHost);
    for (const [key, spec] of Object.entries(SETTINGS_SCHEMA)) {
      const row = settingRows[key];
      const value = state.settings[key];
      if (row.toggle) {
        row.toggle.setAttribute('aria-pressed', String(Boolean(value)));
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
    $('crew-count').textContent = `${roster.length} of 12`;
    const ids = roster.map(r => r.id);
    for (const el of [...crewList.children]) {
      if (!ids.includes(el.dataset.id)) el.remove();
    }
    roster.forEach((r, index) => {
      let el = crewList.querySelector(`[data-id="${r.id}"]`);
      if (!el) {
        el = document.createElement('li');
        el.className = 'crew-item';
        el.dataset.id = r.id;
        el.innerHTML = '<canvas aria-hidden="true"></canvas><div class="who"><div class="nm"></div><div class="tag"></div></div>';
        const kick = document.createElement('button');
        kick.type = 'button';
        kick.className = 'kick';
        kick.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>';
        kick.setAttribute('aria-label', `Remove ${r.name}`);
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
      tag.textContent = r.id === state.hostId ? 'Host' : r.connected ? 'Aboard' : 'Reconnecting';
      tag.classList.toggle('host', r.id === state.hostId);
      el.querySelector('.kick').classList.toggle('hidden', !isHost || r.id === myId);
      const canvas = el.querySelector('canvas');
      const key = `${r.color}|${r.mask}`;
      if (canvas.dataset.key !== key) {
        canvas.dataset.key = key;
        window.Art.drawPortrait(canvas, r.color, r.mask, { feet: 0.95 });
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Lobby: animated preview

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
      window.Art.drawPortrait(preview, me.color, me.mask, {
        time,
        zoom: 0.62,
        feet: 0.9,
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

  function syncMuteButtons() {
    document.querySelectorAll('#lobby-mute, #mute-btn').forEach(b => b.setAttribute('aria-pressed', String(window.SFX.muted)));
  }
  function toggleMute() {
    window.SFX.setMuted(!window.SFX.muted);
    syncMuteButtons();
  }
  $('lobby-mute').addEventListener('click', toggleMute);

  // Big scannable code for the people across the table.
  const qrOverlay = $('qr-overlay');
  function closeQr() {
    qrOverlay.classList.add('hidden');
    $('qr-btn').focus();
  }
  $('qr-btn').addEventListener('click', () => {
    const img = $('qr-img');
    img.src = `/join-qr.svg?t=${Date.now()}`;
    img.alt = `QR code for ${$('qr-url').textContent}`;
    qrOverlay.classList.remove('hidden');
    $('qr-close').focus();
  });
  $('qr-close').addEventListener('click', closeQr);
  qrOverlay.addEventListener('click', e => {
    if (e.target === qrOverlay) closeQr();
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !qrOverlay.classList.contains('hidden')) closeQr();
  });
  syncMuteButtons();

  function renderLobby(newState, playerId) {
    state = newState;
    myId = playerId;
    const me = state.roster.find(r => r.id === myId);
    if (!me) return;
    const isHost = state.hostId === myId;
    $('preview-name').textContent = me.name;
    const taken = new Set(state.roster.filter(r => r.id !== myId).map(r => r.color));
    swatches.querySelectorAll('.swatch').forEach(s => {
      s.setAttribute('aria-pressed', String(s.dataset.color === me.color));
      s.disabled = taken.has(s.dataset.color);
    });
    masks.querySelectorAll('.mask-opt').forEach(m => m.setAttribute('aria-pressed', String(Number(m.dataset.mask) === me.mask)));
    renderCrew(isHost);
    renderSettings(isHost);
    const url = state.joinUrls && state.joinUrls[0];
    const urlEl = $('join-url');
    urlEl.textContent = url ? 'Others on your Wi-Fi join at' : '';
    if (url) {
      const b = document.createElement('b');
      b.textContent = url;
      urlEl.appendChild(b);
    }
    $('qr-btn').classList.toggle('hidden', !url);
    if (url) $('qr-url').textContent = url;
    const startBtn = $('start-btn');
    const enough = state.roster.length >= state.minPlayers;
    startBtn.classList.toggle('hidden', !isHost);
    startBtn.disabled = !enough;
    const missing = state.minPlayers - state.roster.length;
    $('lobby-hint').textContent = !enough
      ? `${missing} more ${missing === 1 ? 'player' : 'players'} needed to launch.`
      : isHost
        ? 'Launch when everyone is aboard.'
        : 'Waiting for the host to launch.';
  }

  // ---------------------------------------------------------------------------
  // Backdrop: the deck plan draws itself once, then holds still.

  const bg = $('menu-bg');
  const bctx = bg.getContext('2d');
  let bgVisible = true;
  let drawStart = null;
  let lastSize = '';
  let edges = null;

  function wallEdges() {
    // Every boundary segment between floor and wall, as one ink stroke each.
    const list = [];
    for (let y = 0; y <= MAP.HEIGHT; y++) {
      for (let x = 0; x <= MAP.WIDTH; x++) {
        const here = MAP.isFloorTile(x, y);
        if (here !== MAP.isFloorTile(x, y - 1)) list.push([x, y, x + 1, y]);
        if (here !== MAP.isFloorTile(x - 1, y)) list.push([x, y, x, y + 1]);
      }
    }
    // Draw roughly left to right like a pen sweeping the sheet.
    return list.sort((a, b) => a[0] + a[1] * 0.3 - (b[0] + b[1] * 0.3));
  }

  function drawBackdrop(t) {
    if (bgVisible) {
      if (drawStart === null) drawStart = t;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = window.innerWidth;
      const h = window.innerHeight;
      const size = `${w}x${h}`;
      if (size !== lastSize) {
        lastSize = size;
        bg.width = Math.round(w * dpr);
        bg.height = Math.round(h * dpr);
      }
      if (!edges) edges = wallEdges();
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const progress = reduce ? 1 : Math.min(1, (t - drawStart) / 2600);
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.fillStyle = '#173a6b';
      bctx.fillRect(0, 0, w, h);
      // Drafting grid
      bctx.strokeStyle = 'rgba(234,241,247,0.07)';
      bctx.lineWidth = 1;
      bctx.beginPath();
      for (let x = 0; x < w; x += 24) {
        bctx.moveTo(x + 0.5, 0);
        bctx.lineTo(x + 0.5, h);
      }
      for (let y = 0; y < h; y += 24) {
        bctx.moveTo(0, y + 0.5);
        bctx.lineTo(w, y + 0.5);
      }
      bctx.stroke();
      // Plan, fitted to the upper right of the sheet
      // Wide screens: plan sits to the right of the wordmark. Narrow: it fills the top.
      const wide = w > 900;
      const scale = wide
        ? Math.min((w * 0.58) / MAP.WIDTH, (h * 0.62) / MAP.HEIGHT)
        : Math.min((w * 0.92) / MAP.WIDTH, (h * 0.42) / MAP.HEIGHT);
      const ox = w - MAP.WIDTH * scale - w * 0.04;
      const oy = h * 0.05;
      const count = Math.floor(edges.length * progress);
      bctx.strokeStyle = 'rgba(234,241,247,0.26)';
      bctx.lineWidth = 1.5;
      bctx.beginPath();
      for (let i = 0; i < count; i++) {
        const [x1, y1, x2, y2] = edges[i];
        bctx.moveTo(ox + x1 * scale, oy + y1 * scale);
        bctx.lineTo(ox + x2 * scale, oy + y2 * scale);
      }
      bctx.stroke();
      if (progress >= 1) {
        bctx.fillStyle = 'rgba(234,241,247,0.3)';
        bctx.font = `700 ${Math.max(11, scale * 0.9)}px 'Big Shoulders Stencil Display', sans-serif`;
        bctx.textAlign = 'center';
        for (const room of MAP.ROOMS) bctx.fillText(room.name, ox + (room.x + room.w / 2) * scale, oy + (room.y + room.h / 2) * scale);
      }
      if (progress < 1 || size !== lastSize) requestAnimationFrame(drawBackdrop);
    }
  }

  function startBackdrop() {
    requestAnimationFrame(drawBackdrop);
  }
  window.addEventListener('resize', () => {
    if (bgVisible) startBackdrop();
    if (!lobbyScreen.classList.contains('hidden')) drawMaskIcons();
  });
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(startBackdrop);

  // ---------------------------------------------------------------------------

  function show(which, newState, playerId) {
    titleScreen.classList.toggle('hidden', which !== 'title');
    lobbyScreen.classList.toggle('hidden', which !== 'lobby');
    const wasVisible = bgVisible;
    bgVisible = which === 'title' || which === 'lobby';
    bg.classList.toggle('hidden', !bgVisible);
    if (bgVisible && !wasVisible) startBackdrop();
    if (which === 'lobby') {
      renderLobby(newState, playerId);
      if (!previewRaf) previewRaf = requestAnimationFrame(animatePreview);
      requestAnimationFrame(drawMaskIcons);
    }
    if (which === 'title') setTimeout(() => nameInput.focus(), 50);
  }

  window.Menus = { show, toast, toggleMute, setStatus, syncMuteButtons };
})();
