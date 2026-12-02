// In-match interface: HUD, role intro, meetings, ejection, death and end screens.
(function () {
  const { MAP, SABOTAGES } = window.SB;
  const $ = id => document.getElementById(id);
  const Art = window.Art;
  const T = MAP.TILE;

  const ROLE_TEXT = {
    crew: { title: 'CREW', desc: 'Complete your tasks and find the Infiltrators. Report bodies. Trust carefully.' },
    infiltrator: { title: 'INFILTRATOR', desc: 'Sever the crew without being caught. Sabotage systems and slip through conduits.' },
  };

  function esc(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fmtTime(s) {
    return String(Math.max(0, Math.ceil(s)));
  }

  // ---------------------------------------------------------------------------
  // HUD

  const hud = $('hud');
  const tasklist = $('tasklist');
  $('tasklist-toggle').addEventListener('click', () => tasklist.classList.toggle('collapsed'));
  if (window.innerHeight < 500) tasklist.classList.add('collapsed');

  let lastTaskKey = '';
  function updateHud(state, view) {
    const self = state.self;
    const rosterMe = state.roster.find(r => r.id === state.you);
    // Task bar
    const bar = $('taskbar');
    bar.classList.toggle('jammed', state.taskBar === null);
    if (state.taskBar !== null) $('taskbar-fill').style.width = `${Math.round(state.taskBar * 100)}%`;

    // Task list
    const sab = state.sabotage;
    const key = JSON.stringify([self.tasks.map(t => [t.id, t.done, t.hidden]), sab && sab.type, self.role, self.alive]);
    if (key !== lastTaskKey) {
      lastTaskKey = key;
      const ul = $('tasklist-items');
      ul.innerHTML = '';
      if (sab && self.alive) {
        const li = document.createElement('li');
        li.className = 'sab';
        const where = { lights: 'Power Junction', comms: 'Comms', reactor: 'Reactor (2 people)' }[sab.type];
        li.textContent = `⚠ ${SABOTAGES[sab.type].label.replace('Cut the lights', 'Lights out').replace('Jam comms', 'Comms jammed')} — fix at ${where}`;
        ul.appendChild(li);
      }
      if (self.role === 'infiltrator') {
        const note = document.createElement('li');
        note.className = 'fake-note';
        note.textContent = 'Decoy tasks — stand at them to blend in.';
        ul.appendChild(note);
      }
      if (self.tasks.some(t => t.hidden)) {
        const li = document.createElement('li');
        li.className = 'jam';
        li.textContent = 'Comms jammed — task list unavailable.';
        ul.appendChild(li);
      } else {
        for (const t of self.tasks) {
          const li = document.createElement('li');
          li.className = `${t.done ? 'done' : ''} ${t.fake ? 'fake' : ''}`;
          const room = window.World.roomById[t.room];
          li.innerHTML = `<span>${esc(t.name)}</span><span class="room">${esc(room ? room.name : '')}</span>`;
          ul.appendChild(li);
        }
      }
      const done = self.tasks.filter(t => t.done).length;
      $('tasklist-title').textContent = self.role === 'infiltrator' ? 'Cover story' : `Tasks ${done}/${self.tasks.length}`;
    }

    // Role chip
    const chip = $('role-chip');
    const roleClass = !self.alive ? 'ghost' : self.role;
    chip.className = `role-chip ${roleClass}`;
    chip.textContent = !self.alive ? 'Ghost' : self.role === 'infiltrator' ? 'Infiltrator' : 'Crew';

    $('ghost-banner').classList.toggle('hidden', self.alive || state.phase !== 'playing');

    // Sabotage banner
    const banner = $('alert-banner');
    if (sab && state.phase === 'playing') {
      banner.classList.remove('hidden');
      if (sab.type === 'reactor') {
        banner.innerHTML = `Reactor meltdown <b>${fmtTime(sab.timeLeft)}</b><br><small>${sab.held.length}/2 stabilizers held</small>`;
      } else if (sab.type === 'lights') {
        banner.textContent = 'Lights sabotaged — Power Junction';
      } else {
        banner.textContent = 'Comms jammed — repair at Comms';
      }
    } else {
      banner.classList.add('hidden');
    }

    const isHost = state.hostId === state.you;
    document.querySelectorAll('.host-only').forEach(el => el.classList.toggle('hidden', !isHost));
    void rosterMe;
    void view;
  }

  /** Per-frame action-button state. `a` maps action -> {show, enabled, cd, label} */
  const actionEls = {
    use: $('act-use'),
    report: $('act-report'),
    kill: $('act-kill'),
    sabotage: $('act-sabotage'),
    vent: $('act-vent'),
  };
  function setActions(a) {
    for (const [name, el] of Object.entries(actionEls)) {
      const s = a[name] || { show: false };
      el.classList.toggle('hidden-role', !s.show);
      el.classList.toggle('disabled', !s.enabled);
      el.classList.toggle('ready', Boolean(s.enabled && s.highlight));
      const cooling = s.cd > 0.05;
      el.classList.toggle('cooling', cooling);
      const cd = el.querySelector('.cd');
      if (cd) cd.textContent = cooling ? Math.ceil(s.cd) : '';
      if (s.label) {
        const lbl = el.querySelector('.action-label');
        if (lbl.textContent !== s.label) lbl.textContent = s.label;
      }
      if (s.icon) {
        const icon = el.querySelector('.action-icon');
        if (icon.textContent !== s.icon) icon.textContent = s.icon;
      }
    }
  }

  let roomTimer = null;
  let lastRoom = null;
  function setRoom(name) {
    if (name === lastRoom) return;
    lastRoom = name;
    const el = $('room-label');
    el.textContent = name || '';
    el.style.opacity = '1';
    clearTimeout(roomTimer);
    roomTimer = setTimeout(() => { el.style.opacity = '0.35'; }, 2500);
  }

  // ---------------------------------------------------------------------------
  // Vent navigation arrows (screen-space, pointing to linked conduits)

  function showVentNav(currentVentId, onPick, onExit) {
    const nav = $('vent-nav');
    nav.innerHTML = '';
    if (!currentVentId) {
      nav.classList.add('hidden');
      return;
    }
    nav.classList.remove('hidden');
    const here = MAP.ventById[currentVentId];
    const links = MAP.VENTS.filter(v => v.group === here.group && v.id !== here.id);
    const w = window.innerWidth;
    const h = window.innerHeight;
    links.forEach(v => {
      const angle = Math.atan2(v.y - here.y, v.x - here.x);
      const r = Math.min(w, h) * 0.2 + 30;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vent-arrow';
      b.style.left = `${w / 2 + Math.cos(angle) * r}px`;
      b.style.top = `${h / 2 + Math.sin(angle) * r}px`;
      const room = MAP.roomAtPx(v.x * T, v.y * T);
      b.innerHTML = `<span style="transform:rotate(${angle}rad)">➜</span><small>${esc(room ? room.name : 'Corridor')}</small>`;
      b.addEventListener('click', () => onPick(v.id));
      nav.appendChild(b);
    });
    void onExit;
  }

  // ---------------------------------------------------------------------------
  // Sabotage menu

  function showSabotageMenu(show, cooldown, onPick) {
    const menu = $('sabotage-menu');
    if (!show) {
      menu.classList.add('hidden');
      return;
    }
    menu.classList.remove('hidden');
    menu.innerHTML = `<div class="sm-title">SABOTAGE${cooldown > 0 ? ` · ${Math.ceil(cooldown)}s` : ''}</div>`;
    const options = [
      ['lights', 'Cut the lights', 'Crew vision drops to almost nothing.'],
      ['comms', 'Jam comms', 'Hides task lists and the integrity bar.'],
      ['reactor', 'Reactor meltdown', 'Two crew must hold the pads or you win.'],
    ];
    options.forEach(([type, label, desc]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `${label}<small>${desc}</small>`;
      b.disabled = cooldown > 0;
      b.addEventListener('click', () => onPick(type));
      menu.appendChild(b);
    });
  }

  // ---------------------------------------------------------------------------
  // Map overlay

  const mapOverlay = $('map-overlay');
  const mapCanvas = $('map-canvas');
  let mapBase = null;
  function toggleMap(force) {
    const show = force !== undefined ? force : mapOverlay.classList.contains('hidden');
    mapOverlay.classList.toggle('hidden', !show);
    return show;
  }
  $('map-close').addEventListener('click', () => toggleMap(false));
  mapOverlay.addEventListener('click', e => {
    if (e.target === mapOverlay) toggleMap(false);
  });
  function drawMap(state, me, time) {
    if (mapOverlay.classList.contains('hidden')) return;
    const scale = 14;
    if (!mapBase) mapBase = window.World.buildMinimap(scale);
    if (mapCanvas.width !== mapBase.width) {
      mapCanvas.width = mapBase.width;
      mapCanvas.height = mapBase.height;
    }
    const ctx = mapCanvas.getContext('2d');
    ctx.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
    ctx.drawImage(mapBase, 0, 0);
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    if (state.self && !state.self.tasks.some(t => t.hidden)) {
      for (const t of state.self.tasks) {
        if (t.done || t.fake) continue;
        const s = MAP.stationById[t.stationId];
        ctx.fillStyle = `rgba(255,181,71,${0.6 + pulse * 0.4})`;
        ctx.beginPath();
        ctx.arc(s.x * scale, s.y * scale, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (state.sabotage) {
      for (const f of MAP.FIXES) {
        if (f.sabotage !== state.sabotage.type) continue;
        ctx.strokeStyle = `rgba(255,59,92,${0.5 + pulse * 0.5})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(f.x * scale, f.y * scale, 8 + pulse * 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (state.self && state.self.role === 'infiltrator') {
      ctx.fillStyle = 'rgba(255,59,92,0.7)';
      for (const v of MAP.VENTS) ctx.fillRect(v.x * scale - 3, v.y * scale - 3, 6, 6);
    }
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc((me.x / T) * scale, (me.y / T) * scale, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // ---------------------------------------------------------------------------
  // Role intro

  function showIntro(state) {
    const el = $('intro');
    el.classList.remove('hidden');
    const role = state.self.role;
    const roleEl = $('intro-role');
    roleEl.textContent = ROLE_TEXT[role].title;
    roleEl.className = `intro-role ${role}`;
    const lineup = $('intro-lineup');
    lineup.innerHTML = '';
    let shown;
    if (role === 'infiltrator') {
      shown = state.roster.filter(r => r.role === 'infiltrator' || r.role === 'masked');
      const allies = shown.filter(r => r.role === 'infiltrator' && r.id !== state.you).length;
      const masked = shown.find(r => r.role === 'masked');
      let desc = ROLE_TEXT.infiltrator.desc;
      if (allies) desc += ` Your partner${allies > 1 ? 's are' : ' is'} shown below.`;
      if (masked) desc += ` ${masked.name} is the Masked — on your side, but they don't know it.`;
      $('intro-desc').textContent = desc;
    } else {
      shown = state.roster.slice();
      $('intro-desc').textContent = `${ROLE_TEXT.crew.desc} There ${state.settings.infiltrators === 1 ? 'is 1 Infiltrator' : `are up to ${state.settings.infiltrators} Infiltrators`} among you.`;
    }
    // Put yourself in the middle.
    shown.sort((a, b) => (a.id === state.you ? -1 : b.id === state.you ? 1 : 0));
    const ordered = [];
    shown.forEach((r, i) => (i % 2 ? ordered.push(r) : ordered.unshift(r)));
    ordered.forEach((r, i) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.style.animationDelay = `${0.4 + i * 0.08}s`;
      const c = document.createElement('canvas');
      const lbl = document.createElement('div');
      lbl.className = `lbl ${r.role === 'masked' ? 'masked' : ''}`;
      lbl.textContent = r.role === 'masked' ? `${r.name} · MASKED` : r.name;
      if (role === 'infiltrator' && r.role === 'infiltrator') lbl.style.color = '#ff3b5c';
      slot.append(c, lbl);
      lineup.appendChild(slot);
      const scale = r.id === state.you ? 1 : 0.82;
      c.style.transform = `scale(${scale})`;
      c.style.transformOrigin = 'bottom center';
      requestAnimationFrame(() => Art.drawPortrait(c, r.color, r.mask, { feet: 0.97, glow: role === 'infiltrator' ? '#ff6b80' : undefined }));
    });
    window.SFX.play('reveal');
  }

  function hideIntro() {
    $('intro').classList.add('hidden');
  }

  // ---------------------------------------------------------------------------
  // Meeting

  const meetingEl = $('meeting');
  let meetingKey = null;
  let pendingVote = null;
  let onVote = null;
  const cardCanvases = new Map();

  function setVoteHandler(fn) {
    onVote = fn;
  }

  function showMeeting(state) {
    const m = state.meeting;
    const key = `${m.callerId}|${m.reason}|${state.roster.length}`;
    meetingEl.classList.remove('hidden');
    const caller = state.roster.find(r => r.id === m.callerId);
    if (key !== meetingKey) {
      meetingKey = key;
      pendingVote = null;
      const title = $('meeting-title');
      title.textContent = m.reason === 'body' ? 'BODY REPORTED' : 'EMERGENCY MEETING';
      title.classList.toggle('body', m.reason === 'body');
      $('meeting-sub').textContent = m.reason === 'body'
        ? `${caller ? caller.name : 'Someone'} found ${m.victimName || 'a body'}.`
        : `${caller ? caller.name : 'Someone'} hit the emergency button.`;
      buildCards(state);
    }
    updateCards(state);
  }

  function buildCards(state) {
    const grid = $('meeting-grid');
    grid.innerHTML = '';
    cardCanvases.clear();
    const living = state.roster.filter(r => !r.dead);
    const dead = state.roster.filter(r => r.dead);
    [...living, ...dead].forEach((r, i) => {
      const card = document.createElement('div');
      card.className = 'vote-card';
      card.dataset.id = r.id;
      card.style.animationDelay = `${i * 0.04}s`;
      card.innerHTML = '<canvas></canvas><div class="who"><div class="nm"></div><div class="sub"></div><div class="chips"></div></div><div class="confirm hidden"><button type="button" class="yes" aria-label="Confirm vote">✓</button><button type="button" class="no" aria-label="Cancel">✕</button></div>';
      card.querySelector('.nm').textContent = r.name;
      card.addEventListener('click', e => {
        if (e.target.closest('.confirm')) return;
        if (!card.classList.contains('can-vote')) return;
        pendingVote = r.id;
        window.SFX.play('click');
        updateCards(lastState);
      });
      card.querySelector('.yes').addEventListener('click', () => {
        if (onVote) onVote(r.id);
        pendingVote = null;
      });
      card.querySelector('.no').addEventListener('click', () => {
        pendingVote = null;
        updateCards(lastState);
      });
      grid.appendChild(card);
      const canvas = card.querySelector('canvas');
      cardCanvases.set(r.id, canvas);
      requestAnimationFrame(() => Art.drawPortrait(canvas, r.color, r.mask, { dead: r.dead, feet: 0.98 }));
    });
  }

  let lastState = null;
  function updateCards(state) {
    lastState = state;
    const m = state.meeting;
    const me = state.roster.find(r => r.id === state.you);
    const iAmAlive = state.self.alive;
    const myVote = state.self.votedFor;
    const voting = m.stage === 'voting';
    const results = m.result;
    $('meeting-stage').textContent = { discussion: 'Discussion', voting: 'Voting', results: 'Results', ejection: 'Results' }[m.stage];
    $('meeting-time').textContent = m.stage === 'results' || m.stage === 'ejection' ? '—' : fmtTime(m.timeLeft);
    $('meeting-hint').textContent = !iAmAlive ? 'Ghosts can watch, but not vote.'
      : m.stage === 'discussion' ? 'Talk it out — voting opens soon.'
      : voting ? (myVote ? 'Vote locked in. Waiting for others…' : 'Tap a crewmate to vote, or skip.')
      : results && results.ejectedId ? 'The station has decided.' : 'The vote is in.';
    const skipBtn = $('skip-btn');
    skipBtn.disabled = !(voting && iAmAlive && !myVote);
    skipBtn.classList.toggle('hidden', !iAmAlive);

    const votesFor = {};
    if (results) {
      for (const [voter, target] of Object.entries(results.votes)) {
        const t = target || 'skip';
        (votesFor[t] = votesFor[t] || []).push(voter);
      }
    }
    for (const card of $('meeting-grid').children) {
      const id = card.dataset.id;
      const r = state.roster.find(q => q.id === id);
      if (!r) continue;
      card.classList.toggle('dead', r.dead);
      card.classList.toggle('caller', id === m.callerId);
      card.classList.toggle('ally', me && state.self.role === 'infiltrator' && r.role === 'infiltrator');
      card.classList.toggle('masked-ally', r.role === 'masked');
      const canVote = voting && iAmAlive && !myVote && !r.dead;
      card.classList.toggle('can-vote', canVote);
      card.classList.toggle('picked', pendingVote === id || myVote === id);
      card.querySelector('.confirm').classList.toggle('hidden', !(canVote && pendingVote === id));
      const sub = card.querySelector('.sub');
      sub.textContent = r.dead ? 'Dead' : id === state.you ? 'You' : r.role === 'infiltrator' && state.self.role === 'infiltrator' ? 'Infiltrator' : r.role === 'masked' ? 'Masked' : !r.connected ? 'Disconnected' : '';
      const hasVoted = m.voted.includes(id);
      let badge = card.querySelector('.voted-badge');
      if (hasVoted && !results && !badge) {
        badge = document.createElement('div');
        badge.className = 'voted-badge';
        badge.textContent = 'VOTED';
        card.appendChild(badge);
      } else if ((!hasVoted || results) && badge) {
        badge.remove();
      }
      const chips = card.querySelector('.chips');
      const want = results ? (votesFor[id] || []) : [];
      if (chips.childElementCount !== want.length) {
        chips.innerHTML = '';
        want.forEach((voterId, i) => {
          const voter = state.roster.find(q => q.id === voterId);
          const chip = document.createElement('span');
          chip.className = 'chip';
          chip.style.background = voter ? Art.palette(voter.color).hex : '#888';
          chip.style.animationDelay = `${i * 0.15}s`;
          chip.title = voter ? voter.name : '';
          chips.appendChild(chip);
        });
      }
    }
    const skipWrap = $('skip-votes');
    const skips = results ? (votesFor.skip || []) : [];
    if (skipWrap.childElementCount !== skips.length) {
      skipWrap.innerHTML = '';
      skips.forEach(voterId => {
        const voter = state.roster.find(q => q.id === voterId);
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.style.background = voter ? Art.palette(voter.color).hex : '#888';
        skipWrap.appendChild(chip);
      });
    }
  }

  $('skip-btn').addEventListener('click', () => {
    if (onVote) onVote('skip');
  });

  function hideMeeting() {
    meetingEl.classList.add('hidden');
    meetingKey = null;
  }

  // ---------------------------------------------------------------------------
  // Ejection scene

  const ejectEl = $('ejection');
  const ejectCanvas = $('eject-canvas');
  let ejectRaf = null;
  function showEjection(text, ejected) {
    if (!ejectEl.classList.contains('hidden')) return;
    ejectEl.classList.remove('hidden');
    window.SFX.play('eject');
    const textEl = $('eject-text');
    textEl.innerHTML = '';
    const start = performance.now();
    const stars = Array.from({ length: 200 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() }));
    const typeDelay = 1600;
    const loop = t => {
      const el = (t - start) / 1000;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (ejectCanvas.width !== Math.round(w * dpr)) {
        ejectCanvas.width = Math.round(w * dpr);
        ejectCanvas.height = Math.round(h * dpr);
      }
      const ctx = ejectCanvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#02030a';
      ctx.fillRect(0, 0, w, h);
      for (const s of stars) {
        const speed = 0.08 + s.z * 0.35;
        const x = ((s.x - el * speed) % 1 + 1) % 1;
        ctx.fillStyle = `rgba(220,230,255,${0.3 + s.z * 0.7})`;
        ctx.fillRect(x * w, s.y * h, 1 + s.z * 14, 1 + (s.z > 0.9 ? 1 : 0));
      }
      if (ejected) {
        const p = Math.min(1, el / 5.2);
        const x = -80 + p * (w + 160);
        const y = h * 0.34 + Math.sin(el * 1.3) * 24;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(el * 2.2);
        Art.drawCharacter(ctx, 0, 30, ejected.color, ejected.mask, { scale: Math.min(2.2, Math.max(1.2, h / 380)), time: el, glow: '#557' });
        ctx.restore();
      }
      const chars = Math.max(0, Math.floor((t - start - typeDelay) / 45));
      const shown = text.slice(0, chars);
      if (textEl.dataset.shown !== shown) {
        textEl.dataset.shown = shown;
        textEl.innerHTML = `${esc(shown)}<span class="cursor"></span>`;
        if (chars > 0 && chars <= text.length) window.SFX.play('tick');
      }
      ejectRaf = requestAnimationFrame(loop);
    };
    ejectRaf = requestAnimationFrame(loop);
  }

  function hideEjection() {
    if (ejectEl.classList.contains('hidden')) return;
    ejectEl.classList.add('hidden');
    cancelAnimationFrame(ejectRaf);
    $('eject-text').dataset.shown = '';
  }

  // ---------------------------------------------------------------------------
  // Death scene

  function playKilled(killerColor, killerMask, me) {
    const el = $('killed');
    const canvas = $('killed-canvas');
    el.classList.remove('hidden');
    window.SFX.play('killed');
    const start = performance.now();
    const loop = t => {
      const e = (t - start) / 1000;
      if (e > 2.4) {
        el.classList.add('hidden');
        return;
      }
      const dpr = 1;
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== w) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = e < 0.12 ? '#fff' : '#05070d';
      ctx.fillRect(0, 0, w, h);
      // Red slash
      if (e > 0.1 && e < 0.9) {
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.rotate(-0.5);
        const k = Math.min(1, (e - 0.1) / 0.15);
        ctx.fillStyle = 'rgba(255,59,92,0.9)';
        ctx.fillRect(-w * k, -6, w * 2 * k, 12);
        ctx.restore();
      }
      // Killer looms in
      const s = Math.min(h / 120, 6) * (0.6 + Math.min(0.6, e * 0.8));
      ctx.save();
      ctx.globalAlpha = Math.min(1, e * 3);
      Art.drawCharacter(ctx, w * 0.5 + Math.sin(e * 40) * (e < 0.6 ? 6 : 0), h * 0.5 + 40 * s, killerColor, killerMask, { scale: s, time: e, glow: '#ff3b5c' });
      ctx.restore();
      // Victim mask shatters off to the side
      ctx.save();
      ctx.translate(w * 0.2 + e * 60, h * 0.7 + e * e * 120);
      ctx.rotate(e * 3);
      ctx.scale(3, 3);
      Art.drawMask(ctx, me.mask, '#445', true);
      ctx.restore();
      // Static
      const img = ctx.getImageData(0, 0, w, Math.min(h, 4));
      void img;
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.25})`;
        ctx.fillRect(Math.random() * w, Math.random() * h, Math.random() * 80, 2);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------------------
  // End screen

  const REASONS = {
    tasks: 'The crew restored the station.',
    ejected: 'Every Infiltrator was ejected.',
    parity: 'The Infiltrators took control of the station.',
    meltdown: 'The reactor melted down.',
    aborted: 'The host ended the match.',
  };

  function showEnd(state) {
    const el = $('end');
    if (!el.classList.contains('hidden') && el.dataset.shown === '1') {
      updateEndHost(state);
      return;
    }
    el.dataset.shown = '1';
    el.classList.remove('hidden');
    const res = state.result;
    const me = res.players.find(p => p.id === state.you);
    const title = $('end-title');
    if (res.winner === 'none') {
      title.textContent = 'ABORTED';
      title.className = 'end-title neutral';
    } else {
      const won = me && me.won;
      title.textContent = won ? 'VICTORY' : 'DEFEAT';
      title.className = `end-title ${won ? 'win' : 'lose'}`;
      window.SFX.play(won ? 'victory' : 'defeat');
    }
    $('end-kicker').textContent = res.winner === 'crew' ? 'CREW WINS' : res.winner === 'infiltrators' ? 'INFILTRATORS WIN' : 'MATCH ENDED';
    let reason = REASONS[res.reason] || '';
    if (me && me.role === 'masked') reason += ' Surprise — you were the Masked all along.';
    $('end-reason').textContent = reason;

    const lineup = $('end-lineup');
    lineup.innerHTML = '';
    const winners = res.players.filter(p => p.won);
    (winners.length ? winners : res.players).forEach((p, i) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.style.animationDelay = `${0.3 + i * 0.1}s`;
      const c = document.createElement('canvas');
      const lbl = document.createElement('div');
      lbl.className = 'lbl';
      lbl.textContent = p.name;
      slot.append(c, lbl);
      lineup.appendChild(slot);
      requestAnimationFrame(() => Art.drawPortrait(c, p.color, p.mask, { dead: !p.alive, feet: 0.97 }));
    });

    const table = $('end-table');
    table.innerHTML = '';
    res.players.forEach(p => {
      const row = document.createElement('div');
      row.className = 'end-row';
      const roleName = { crew: 'Crew', infiltrator: 'Infiltrator', masked: 'Masked' }[p.role] || '';
      const stat = p.role === 'infiltrator' ? `${p.kills} severed` : `${p.tasksDone}/${p.tasksTotal} tasks${p.role === 'masked' ? ' (void)' : ''}`;
      row.innerHTML = `<canvas></canvas><div><div class="nm">${esc(p.name)}</div><div class="rl ${p.role}">${roleName}${p.alive ? '' : ' · dead'}</div></div><div class="st">${stat}</div>`;
      table.appendChild(row);
      const c = row.querySelector('canvas');
      requestAnimationFrame(() => Art.drawPortrait(c, p.color, p.mask, { dead: !p.alive, feet: 0.98 }));
    });
    updateEndHost(state);
  }

  function updateEndHost(state) {
    const isHost = state.hostId === state.you;
    $('lobby-btn').classList.toggle('hidden', !isHost);
    $('end-wait').classList.toggle('hidden', isHost);
  }

  function hideEnd() {
    const el = $('end');
    el.classList.add('hidden');
    el.dataset.shown = '';
  }

  function showHud(show) {
    hud.classList.toggle('hidden', !show);
  }

  let splashTimer = null;
  function splash(text, sub, kind) {
    const el = $('splash');
    $('splash-text').textContent = text;
    $('splash-sub').textContent = sub || '';
    el.className = `splash ${kind || ''}`;
    // Restart the CSS animation.
    void el.offsetWidth;
    clearTimeout(splashTimer);
    splashTimer = setTimeout(() => el.classList.add('hidden'), 1900);
  }

  window.Hud = {
    splash,
    updateHud, setActions, setRoom, showVentNav, showSabotageMenu, toggleMap, drawMap,
    showIntro, hideIntro, showMeeting, hideMeeting, setVoteHandler, showEjection, hideEjection,
    playKilled, showEnd, hideEnd, showHud,
    get mapOpen() { return !mapOverlay.classList.contains('hidden'); },
  };
})();
