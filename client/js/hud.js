// In-match interface: HUD, intro, Corrupted reveal, meetings, ejection, flatline and end screens.
(function () {
  const { MAP } = window.SB;
  const $ = id => document.getElementById(id);
  const Art = window.Art;
  const T = MAP.TILE;

  function esc(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function secs(s) {
    return String(Math.max(0, Math.ceil(s)));
  }

  function initials(name) {
    return name.slice(0, 2);
  }

  // ---------------------------------------------------------------------------
  // HUD

  const hud = $('hud');
  const hudBlock = document.querySelector('.hud-block');
  const toggleBtn = $('tasklist-toggle');
  toggleBtn.addEventListener('click', () => {
    const collapsed = hudBlock.classList.toggle('collapsed');
    toggleBtn.setAttribute('aria-expanded', String(!collapsed));
  });
  if (window.innerHeight < 500) {
    hudBlock.classList.add('collapsed');
    toggleBtn.setAttribute('aria-expanded', 'false');
  }

  let lastTaskKey = '';
  let lastSignal = null;
  function updateHud(state) {
    const self = state.self;
    const bar = $('taskbar');
    const jammed = state.taskBar === null;
    bar.classList.toggle('jammed', jammed);
    const pct = jammed ? null : Math.round(state.taskBar * 100);
    if (!jammed) $('taskbar-fill').style.width = `${pct}%`;
    $('taskbar-value').textContent = jammed ? '??' : `${pct}%`;
    bar.setAttribute('aria-valuenow', jammed ? '0' : String(pct));

    const sab = state.sabotage;
    const corrupted = self.role === 'corrupted';
    const key = JSON.stringify([self.tasks.map(t => [t.id, t.done, t.hidden]), sab && sab.type, self.role, self.alive]);
    if (key !== lastTaskKey) {
      lastTaskKey = key;
      const ul = $('tasklist-items');
      ul.innerHTML = '';
      if (sab && self.alive) {
        const li = document.createElement('li');
        li.className = 'sab';
        li.textContent = {
          lights: 'Lights are out. Restore them in Power Junction.',
          comms: 'Comms are jammed. Reboot them in Comms.',
          reactor: 'Reactor overheating. Two people must hold the pads in Reactor.',
        }[sab.type];
        ul.appendChild(li);
      }
      if (corrupted && self.alive) {
        const li = document.createElement('li');
        li.className = 'note';
        li.textContent =
          'Your repairs shock whoever is within a few steps. With nobody near, the panel stays charged until someone touches it.';
        ul.appendChild(li);
      }
      if (self.tasks.some(t => t.hidden)) {
        const li = document.createElement('li');
        li.className = 'jam';
        li.textContent = 'Comms are down, so your repair list is unavailable.';
        ul.appendChild(li);
      } else {
        for (const t of self.tasks) {
          const li = document.createElement('li');
          if (t.done) li.className = 'done';
          const room = window.World.roomById[t.room];
          li.innerHTML = `<span>${esc(t.name)}</span><span class="room">${esc(room ? room.name : '')}</span>`;
          ul.appendChild(li);
        }
      }
      const done = self.tasks.filter(t => t.done).length;
      $('tasklist-title').textContent = `Repairs ${done} of ${self.tasks.length}`;
    }

    // Signal meter
    if (self.signal !== lastSignal) {
      const cells = $('signal-cells');
      cells.innerHTML = '';
      for (let i = 0; i < self.signalMax; i++) {
        const c = document.createElement('span');
        c.className = `signal-cell${i < self.signal ? ' on' : ''}`;
        cells.appendChild(c);
      }
      const sig = $('signal');
      sig.classList.toggle('low', self.signal <= 1);
      sig.setAttribute('aria-label', `Your signal: ${self.signal} of ${self.signalMax}`);
      lastSignal = self.signal;
    }
    $('signal').classList.toggle('hidden', !self.alive);

    const watching = self.role === 'spectator';
    const chip = $('role-chip');
    chip.className = `role-chip ${!self.alive ? 'ghost' : corrupted ? 'corrupted' : ''}`;
    chip.textContent = watching ? 'Watching' : !self.alive ? 'Ghost' : corrupted ? 'Corrupted' : 'Crew';

    const ghostBanner = $('ghost-banner');
    ghostBanner.textContent = watching
      ? "You joined mid-match. Watch this round; you'll play the next one."
      : "You're a ghost now. Your repairs still count.";
    ghostBanner.classList.toggle('hidden', self.alive || state.phase !== 'playing');

    const banner = $('alert-banner');
    if (sab && state.phase === 'playing') {
      banner.classList.remove('hidden');
      if (sab.type === 'reactor') {
        banner.innerHTML = `Reactor overheating<b>${secs(sab.timeLeft)}</b><small>${sab.held.length} of 2 stabilizer pads held</small>`;
      } else if (sab.type === 'lights') {
        banner.textContent = 'Lights out. Restore them in Power Junction.';
      } else {
        banner.textContent = 'Comms jammed. Reboot them in Comms.';
      }
    } else {
      banner.classList.add('hidden');
    }

    const isHost = state.hostId === state.you;
    document.querySelectorAll('.host-only').forEach(el => el.classList.toggle('hidden', !isHost));
  }

  function flashDamage(signal) {
    const f = $('damage-flash');
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
    const sig = $('signal');
    sig.classList.remove('hit');
    void sig.offsetWidth;
    sig.classList.add('hit');
    const text =
      signal <= 0 ? 'Your signal is gone.' : signal === 1 ? 'Shocked. One bar left. Get to Med Bay.' : `Shocked. Signal ${signal} of 3.`;
    window.Menus.toast(text, 'error');
  }

  const actionEls = {
    use: $('act-use'),
    report: $('act-report'),
    sabotage: $('act-sabotage'),
    vent: $('act-vent'),
  };
  function setActions(a) {
    for (const [name, el] of Object.entries(actionEls)) {
      const s = a[name] || { show: false };
      el.classList.toggle('hidden-role', !s.show);
      el.classList.toggle('disabled', !s.enabled);
      el.setAttribute('aria-disabled', String(!s.enabled));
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
        const use = el.querySelector('.action-icon use');
        const href = `#i-${s.icon}`;
        if (use.getAttribute('href') !== href) use.setAttribute('href', href);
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
    el.style.opacity = '0.85';
    clearTimeout(roomTimer);
    roomTimer = setTimeout(() => {
      el.style.opacity = '0.4';
    }, 2500);
  }

  // ---------------------------------------------------------------------------
  // Conduit arrows

  function showVentNav(currentVentId, onPick) {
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
      const where = room ? room.name : 'Corridor';
      b.setAttribute('aria-label', `Crawl to ${where}`);
      b.innerHTML = `<span style="transform:rotate(${angle}rad)" aria-hidden="true">➜</span><small>${esc(where)}</small>`;
      b.addEventListener('click', () => onPick(v.id));
      nav.appendChild(b);
    });
  }

  // ---------------------------------------------------------------------------
  // Sabotage menu

  let pickingRoom = false;
  let sabotageKey = '';
  function showSabotageMenu(show, cooldown, onPick, doorsCooldown = 0) {
    const menu = $('sabotage-menu');
    if (!show) {
      menu.classList.add('hidden');
      pickingRoom = false;
      sabotageKey = '';
      return;
    }
    menu.classList.remove('hidden');
    // Rebuild only when something visible changes, so clicks never land on a replaced button.
    const key = `${pickingRoom}|${Math.ceil(cooldown)}|${Math.ceil(doorsCooldown)}`;
    if (key === sabotageKey) return;
    sabotageKey = key;
    if (pickingRoom) {
      menu.innerHTML = '<div class="sm-title">Seal which room?</div>';
      MAP.ROOMS.forEach(room => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = room.name;
        b.addEventListener('click', () => {
          pickingRoom = false;
          onPick('doors', room.id);
        });
        menu.appendChild(b);
      });
      const back = document.createElement('button');
      back.type = 'button';
      back.textContent = 'Back';
      back.addEventListener('click', () => {
        pickingRoom = false;
        sabotageKey = '';
        showSabotageMenu(true, cooldown, onPick, doorsCooldown);
      });
      menu.appendChild(back);
      return;
    }
    menu.innerHTML = `<div class="sm-title">${cooldown > 0 ? `Sabotage ready in ${Math.ceil(cooldown)}s` : 'Sabotage'}</div>`;
    const doors = document.createElement('button');
    doors.type = 'button';
    doors.innerHTML = `Seal a room<small>${doorsCooldown > 0 ? `Ready in ${Math.ceil(doorsCooldown)}s` : 'Locks every door to one room for 10 seconds.'}</small>`;
    doors.disabled = doorsCooldown > 0;
    doors.addEventListener('click', () => {
      pickingRoom = true;
      sabotageKey = '';
      showSabotageMenu(true, cooldown, onPick, doorsCooldown);
    });
    menu.appendChild(doors);
    [
      ['lights', 'Cut the lights', 'Crew can barely see.'],
      ['comms', 'Jam comms', 'Hides repair lists and the station bar.'],
      ['reactor', 'Overheat the reactor', 'Two crew must hold the pads, or the station is lost.'],
    ].forEach(([type, label, desc]) => {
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
      ctx.fillStyle = '#ffd21f';
      for (const t of state.self.tasks) {
        if (t.done) continue;
        const s = MAP.stationById[t.stationId];
        ctx.fillRect(s.x * scale - 5, s.y * scale - 5, 10, 10);
      }
    }
    ctx.strokeStyle = '#eaf1f7';
    ctx.lineWidth = 2;
    ctx.strokeRect(MAP.VITALS.x * scale - 6, MAP.VITALS.y * scale - 6, 12, 12);
    if (state.sabotage) {
      for (const f of MAP.FIXES) {
        if (f.sabotage !== state.sabotage.type) continue;
        ctx.strokeStyle = '#ff5a4e';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(f.x * scale, f.y * scale, 8 + pulse * 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (state.self && state.self.role === 'corrupted') {
      ctx.strokeStyle = '#ff5a4e';
      ctx.lineWidth = 2;
      for (const v of MAP.VENTS) ctx.strokeRect(v.x * scale - 4, v.y * scale - 3, 8, 6);
    }
    ctx.fillStyle = '#eaf1f7';
    ctx.beginPath();
    ctx.arc((me.x / T) * scale, (me.y / T) * scale, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------------------------------------------------------------------------
  // Intro: every player sees exactly this.

  function showIntro(state) {
    $('intro').classList.remove('hidden');
    $('intro-role').textContent = 'You are crew.';
    const n = Math.min(state.settings.corrupted, Math.max(1, Math.floor((state.roster.length - 1) / 2)));
    $('intro-desc').textContent =
      `So is everyone else, as far as they know. ${n === 1 ? 'One of you is' : `${n} of you are`} Corrupted and won't find out until a repair goes wrong.`;
    const lineup = $('intro-lineup');
    lineup.innerHTML = '';
    state.roster
      .filter(r => !r.spectator)
      .forEach(r => {
        const slot = document.createElement('div');
        slot.className = 'slot';
        const c = document.createElement('canvas');
        const lbl = document.createElement('div');
        lbl.className = 'lbl';
        lbl.textContent = r.id === state.you ? `${r.name} (you)` : r.name;
        slot.append(c, lbl);
        lineup.appendChild(slot);
        requestAnimationFrame(() => Art.drawPortrait(c, r.color, r.mask, { feet: 0.97 }));
      });
    window.SFX.play('reveal');
  }

  function hideIntro() {
    $('intro').classList.add('hidden');
  }

  // ---------------------------------------------------------------------------
  // The private reveal

  function showAwakening(victimName, stationName, delayed) {
    $('awaken-title').textContent = delayed
      ? `${victimName} just touched ${stationName}, the panel you repaired, and got shocked.`
      : `Your repair just shocked ${victimName}.`;
    $('awaken').classList.remove('hidden');
    setTimeout(() => $('awaken-ok').focus(), 50);
  }
  $('awaken-ok').addEventListener('click', () => $('awaken').classList.add('hidden'));
  function hideAwakening() {
    $('awaken').classList.add('hidden');
  }

  // ---------------------------------------------------------------------------
  // Meeting: incident report sheet

  const meetingEl = $('meeting');
  let meetingKey = null;
  let pendingVote = null;
  let onVote = null;
  let lastState = null;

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
      title.textContent = m.reason === 'body' ? 'Body reported' : 'Emergency meeting';
      title.classList.toggle('body', m.reason === 'body');
      $('meeting-sub').textContent =
        m.reason === 'body'
          ? `${caller ? caller.name : 'Someone'} found ${m.victimName || 'a body'}. Who was near them, and who just finished a repair?`
          : `${caller ? caller.name : 'Someone'} pressed the emergency button.`;
      buildCards(state);
    }
    updateCards(state);
  }

  function buildCards(state) {
    const grid = $('meeting-grid');
    grid.innerHTML = '';
    const players = state.roster.filter(r => !r.spectator);
    const living = players.filter(r => !r.dead);
    const dead = players.filter(r => r.dead);
    [...living, ...dead].forEach(r => {
      const card = document.createElement('div');
      card.className = 'vote-card';
      card.dataset.id = r.id;
      card.innerHTML =
        '<canvas aria-hidden="true"></canvas><div class="who"><div class="nm"></div><div class="sub"></div><div class="chips"></div></div><div class="confirm hidden"><button type="button" class="yes">Vote</button><button type="button" class="no" aria-label="Cancel"><svg aria-hidden="true"><use href="#i-close"/></svg></button></div>';
      card.querySelector('.nm').textContent = r.name;
      card.querySelector('.yes').setAttribute('aria-label', `Vote to eject ${r.name}`);
      card.addEventListener('click', e => {
        if (e.target.closest('.confirm') || !card.classList.contains('can-vote')) return;
        pendingVote = r.id;
        window.SFX.play('click');
        updateCards(lastState);
      });
      card.addEventListener('keydown', e => {
        if ((e.key === 'Enter' || e.key === ' ') && card.classList.contains('can-vote') && e.target === card) {
          e.preventDefault();
          card.click();
        }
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
      requestAnimationFrame(() => Art.drawPortrait(canvas, r.color, r.mask, { dead: r.dead, feet: 0.98 }));
    });
  }

  function chipFor(voter) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.style.borderLeftColor = voter ? Art.palette(voter.color).hex : '#777';
    chip.textContent = voter ? initials(voter.name) : '?';
    chip.title = voter ? voter.name : '';
    return chip;
  }

  function updateCards(state) {
    lastState = state;
    const m = state.meeting;
    const iAmAlive = state.self.alive;
    const myVote = state.self.votedFor;
    const voting = m.stage === 'voting';
    const results = m.result;
    $('meeting-stage').textContent = { discussion: 'Discussion', voting: 'Voting', results: 'Result', ejection: 'Result' }[m.stage];
    $('meeting-time').textContent = m.stage === 'results' || m.stage === 'ejection' ? '' : secs(m.timeLeft);
    $('meeting-hint').textContent = !iAmAlive
      ? "You're a ghost. Watch, but you can't vote."
      : m.stage === 'discussion'
        ? 'Talk it through. Voting opens when the timer runs out.'
        : voting
          ? myVote
            ? 'Vote cast. Waiting for the others.'
            : 'Pick someone to eject, or skip.'
          : 'The votes are in.';
    const skipBtn = $('skip-btn');
    skipBtn.disabled = !(voting && iAmAlive && !myVote);
    skipBtn.classList.toggle('hidden', !iAmAlive);

    const votesFor = {};
    if (results) {
      for (const [voter, target] of Object.entries(results.votes)) {
        (votesFor[target || 'skip'] = votesFor[target || 'skip'] || []).push(voter);
      }
    }
    for (const card of $('meeting-grid').children) {
      const id = card.dataset.id;
      const r = state.roster.find(q => q.id === id);
      if (!r) continue;
      const ally = state.self.role === 'corrupted' && r.role === 'corrupted' && id !== state.you;
      card.classList.toggle('dead', r.dead);
      card.classList.toggle('ally', ally);
      const canVote = voting && iAmAlive && !myVote && !r.dead;
      card.classList.toggle('can-vote', canVote);
      card.tabIndex = canVote ? 0 : -1;
      card.setAttribute('role', canVote ? 'button' : 'group');
      card.setAttribute('aria-label', r.name);
      card.classList.toggle('picked', pendingVote === id || myVote === id);
      card.querySelector('.confirm').classList.toggle('hidden', !(canVote && pendingVote === id));
      const notes = [];
      if (id === state.you) notes.push('You');
      if (id === m.callerId) notes.push(m.reason === 'body' ? 'Reported' : 'Called it');
      if (r.dead) notes.push('Dead');
      else if (!r.connected) notes.push('Disconnected');
      if (ally) notes.push('Corrupted, like you');
      card.querySelector('.sub').textContent = notes.map((n, i) => (i ? n.charAt(0).toLowerCase() + n.slice(1) : n)).join(', ');
      const hasVoted = m.voted.includes(id);
      let badge = card.querySelector('.voted-badge');
      if (hasVoted && !results && !badge) {
        badge = document.createElement('div');
        badge.className = 'voted-badge';
        badge.textContent = 'Voted';
        card.appendChild(badge);
      } else if ((!hasVoted || results) && badge) {
        badge.remove();
      }
      const chips = card.querySelector('.chips');
      const want = results ? votesFor[id] || [] : [];
      if (chips.childElementCount !== want.length) {
        chips.innerHTML = '';
        want.forEach(voterId => chips.appendChild(chipFor(state.roster.find(q => q.id === voterId))));
      }
    }
    const skipWrap = $('skip-votes');
    const skips = results ? votesFor.skip || [] : [];
    if (skipWrap.childElementCount !== skips.length) {
      skipWrap.innerHTML = '';
      skips.forEach(voterId => skipWrap.appendChild(chipFor(state.roster.find(q => q.id === voterId))));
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
  // Ejection

  const ejectEl = $('ejection');
  const ejectCanvas = $('eject-canvas');
  let ejectRaf = null;
  function showEjection(text, ejected) {
    if (!ejectEl.classList.contains('hidden')) return;
    ejectEl.classList.remove('hidden');
    window.SFX.play('eject');
    const textEl = $('eject-text');
    textEl.textContent = '';
    const start = performance.now();
    const stars = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() }));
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
      ctx.fillStyle = '#0a1e3b';
      ctx.fillRect(0, 0, w, h);
      for (const s of stars) {
        const x = (((s.x - el * (0.06 + s.z * 0.3)) % 1) + 1) % 1;
        ctx.fillStyle = `rgba(234,241,247,${0.25 + s.z * 0.6})`;
        ctx.fillRect(x * w, s.y * h, 1 + s.z * 10, 1);
      }
      if (ejected) {
        const p = Math.min(1, el / 5.2);
        ctx.save();
        ctx.translate(-80 + p * (w + 160), h * 0.32 + Math.sin(el * 1.3) * 20);
        ctx.rotate(el * 2.2);
        Art.drawCharacter(ctx, 0, 30, ejected.color, ejected.mask, {
          scale: Math.min(2.2, Math.max(1.2, h / 380)),
          time: el,
          glow: '#557',
        });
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
  // Flatline: your own signal trace dies.

  function playFlatline(me) {
    const el = $('killed');
    const canvas = $('killed-canvas');
    el.classList.remove('hidden');
    window.SFX.play('killed');
    const start = performance.now();
    const loop = t => {
      const e = (t - start) / 1000;
      if (e > 2.6) {
        el.classList.add('hidden');
        return;
      }
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== w) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = e < 0.1 ? '#ffd21f' : '#0a1e3b';
      ctx.fillRect(0, 0, w, h);
      // Heartbeat trace that stutters, spikes, then goes flat.
      ctx.strokeStyle = '#ffd21f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      const mid = h * 0.4;
      const head = Math.min(1, e / 1.6) * w;
      for (let x = 0; x <= head; x += 4) {
        const k = x / w;
        let y = mid;
        if (k < 0.55) {
          const beat = (k * 5) % 1;
          if (beat > 0.45 && beat < 0.5) y -= h * 0.12;
          else if (beat > 0.5 && beat < 0.55) y += h * 0.06;
          y += Math.sin(x * 0.7 + e * 30) * (k > 0.35 ? 10 : 2);
        }
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - e);
      Art.drawCharacter(ctx, w * 0.5, h * 0.9, me.color, me.mask, { scale: Math.min(4, h / 160), time: e, glow: '#ffd21f' });
      ctx.restore();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------------------
  // End screen

  const REASONS = {
    tasks: 'The station is repaired. The crew made it.',
    ejected: 'Every Corrupted crewmate was voted off.',
    parity: 'The Corrupted outnumber the crew. Kestrel is theirs.',
    meltdown: 'The reactor melted down.',
    aborted: 'The host ended the match early.',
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
      title.textContent = 'Match ended';
      title.className = 'end-title';
    } else {
      const won = me && me.won;
      const side = res.winner === 'crew' ? 'The crew' : 'The Corrupted';
      title.textContent = won ? `${side} won. So did you.` : `${side} won.`;
      title.className = `end-title ${won ? '' : 'lose'}`;
      window.SFX.play(won ? 'victory' : 'defeat');
    }
    let reason = REASONS[res.reason] || '';
    if (me && me.role === 'corrupted')
      reason += me.awakened ? ' You were Corrupted.' : ' You were Corrupted all along and never found out.';
    $('end-reason').textContent = reason;

    const lineup = $('end-lineup');
    lineup.innerHTML = '';
    const shown = res.players.filter(p => p.won);
    (shown.length ? shown : res.players).forEach(p => {
      const slot = document.createElement('div');
      slot.className = 'slot';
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
      const role = p.role === 'corrupted' ? (p.awakened ? 'Corrupted, found out' : 'Corrupted, never knew') : 'Crew';
      const stat =
        p.role === 'corrupted'
          ? `${p.shocksCaused} ${p.shocksCaused === 1 ? 'shock' : 'shocks'} caused`
          : `${p.tasksDone} of ${p.tasksTotal} repairs`;
      row.innerHTML = `<canvas aria-hidden="true"></canvas><div><div class="nm">${esc(p.name)}</div><div class="rl ${p.role}">${role}${p.alive ? '' : ', dead'}</div></div><div class="st">${stat}</div>`;
      table.appendChild(row);
      const c = row.querySelector('canvas');
      requestAnimationFrame(() => Art.drawPortrait(c, p.color, p.mask, { dead: !p.alive, feet: 0.98 }));
    });
    renderTimeline(res.timeline || []);
    updateEndHost(state);
  }

  // Crew repairs are routine; the story is in shocks, charges, deaths and votes.
  const TIMELINE_KINDS = new Set(['charge', 'shock', 'fault', 'awaken', 'death', 'meeting', 'vote', 'sabotage', 'fix']);

  function renderTimeline(lines) {
    const list = $('end-timeline');
    list.innerHTML = '';
    const story = lines.filter(l => TIMELINE_KINDS.has(l.kind));
    if (!story.length) {
      const li = document.createElement('li');
      li.className = 'truth-empty';
      li.textContent = 'Nothing went wrong this round. Nobody shocked anyone.';
      list.appendChild(li);
      return;
    }
    story.forEach(l => {
      const li = document.createElement('li');
      li.className = `truth-${l.kind}`;
      const time = document.createElement('time');
      time.textContent = `${Math.floor(l.t / 60)}:${String(l.t % 60).padStart(2, '0')}`;
      const text = document.createElement('span');
      text.textContent = l.text;
      li.append(time, text);
      list.appendChild(li);
    });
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

  // Comms signal log: anonymous evidence.
  const logOverlay = $('log-overlay');
  function showLog(entries) {
    const list = $('log-list');
    list.innerHTML = '';
    if (!entries.length) {
      const li = document.createElement('li');
      li.className = 'truth-empty';
      li.textContent = 'Nothing logged yet.';
      list.appendChild(li);
    }
    entries
      .slice()
      .reverse()
      .forEach(e => {
        const li = document.createElement('li');
        li.className = e.kind === 'shock' ? 'truth-shock' : 'truth-repair';
        const time = document.createElement('time');
        time.textContent = `${Math.floor(e.t / 60)}:${String(e.t % 60).padStart(2, '0')}`;
        const text = document.createElement('span');
        text.textContent = e.kind === 'shock' ? `Shock registered in ${e.room}` : `Repair finished in ${e.room}`;
        li.append(time, text);
        list.appendChild(li);
      });
    logOverlay.classList.remove('hidden');
    $('log-close').focus();
  }
  function hideLog() {
    logOverlay.classList.add('hidden');
  }
  $('log-close').addEventListener('click', hideLog);
  logOverlay.addEventListener('click', e => {
    if (e.target === logOverlay) hideLog();
  });

  // First-match coaching: four short cards, then never again on this device.
  const coach = $('coach');
  let coachSteps = [];
  let coachIndex = 0;
  function finishTutorial() {
    coach.classList.add('hidden');
    try {
      localStorage.setItem('sb-tutorial', 'done');
    } catch (e) {
      /* ignore */
    }
  }
  function renderCoach() {
    $('coach-text').textContent = coachSteps[coachIndex];
    $('coach-step').textContent = `${coachIndex + 1} of ${coachSteps.length}`;
    $('coach-next').textContent = coachIndex === coachSteps.length - 1 ? 'Got it' : 'Next';
  }
  function showTutorial(touch) {
    let done = false;
    try {
      done = localStorage.getItem('sb-tutorial') === 'done';
    } catch (e) {
      /* ignore */
    }
    if (done) return;
    coachSteps = [
      touch ? 'Drag anywhere on the left half of the screen to walk.' : 'Walk with WASD or the arrow keys.',
      touch
        ? 'Panels in yellow brackets are your repairs. Walk up to one and tap Repair.'
        : 'Panels in yellow brackets are your repairs. Walk up to one and press E.',
      'Top right is your signal. Three shocks and you flatline. The Vitals Scanner in Med Bay restores a bar.',
      'Found a body? Report it. Suspicious? The red button in the Command Deck calls a meeting. The Signal Log in Comms shows where things happened.',
    ];
    coachIndex = 0;
    renderCoach();
    coach.classList.remove('hidden');
  }
  $('coach-next').addEventListener('click', () => {
    if (coachIndex >= coachSteps.length - 1) {
      finishTutorial();
      return;
    }
    coachIndex += 1;
    renderCoach();
  });
  $('coach-skip').addEventListener('click', finishTutorial);
  function hideTutorial() {
    coach.classList.add('hidden');
  }

  let splashTimer = null;
  function splash(text, sub, kind) {
    const el = $('splash');
    $('splash-text').textContent = text;
    $('splash-sub').textContent = sub || '';
    el.className = `splash ${kind || ''}`;
    void el.offsetWidth;
    clearTimeout(splashTimer);
    splashTimer = setTimeout(() => el.classList.add('hidden'), 1900);
  }

  window.Hud = {
    splash,
    updateHud,
    setActions,
    setRoom,
    showVentNav,
    showSabotageMenu,
    toggleMap,
    drawMap,
    showIntro,
    hideIntro,
    showAwakening,
    hideAwakening,
    showMeeting,
    hideMeeting,
    setVoteHandler,
    showEjection,
    hideEjection,
    playFlatline,
    flashDamage,
    showEnd,
    hideEnd,
    showHud,
    showLog,
    hideLog,
    showTutorial,
    hideTutorial,
    get logOpen() {
      return !logOverlay.classList.contains('hidden');
    },
    get mapOpen() {
      return !mapOverlay.classList.contains('hidden');
    },
  };
})();
