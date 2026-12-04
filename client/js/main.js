// Client orchestration: screens, prediction, interactions and the render loop.
(function () {
  const { MAP, GAME_CONFIG: C } = window.SB;
  const T = MAP.TILE;
  const Net = window.Net;
  const Hud = window.Hud;
  const Menus = window.Menus;
  const TaskUI = window.TaskUI;
  const SFX = window.SFX;
  const Input = window.Input;

  let playerId = null;
  let state = null;
  let phase = null;
  let rosterById = {};
  const me = { x: 0, y: 0, facing: 1, moving: false, walk: 0, ready: false };
  const others = new Map(); // id -> smoothed entity
  let snapCamera = true;
  let openPanel = null; // { type: 'task'|'fix', id }
  let sabotageMenuOpen = false;
  let lastVentId = null;
  let deathSeen = false;
  let stepTimer = 0;
  let worldReady = false;
  let lastTime = performance.now();
  let interactions = {};
  let lastAlarmAt = 0;

  window.Renderer.init(document.getElementById('game'));
  Input.bindJoystick(
    document.getElementById('joystick-zone'),
    document.getElementById('joystick'),
    document.getElementById('joystick-knob'),
  );

  // Build the station once fonts are ready so floor stencils use the display face.
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    window.World.build();
    worldReady = true;
  });

  function toast(text, kind) {
    Menus.toast(text, kind);
  }

  // ---------------------------------------------------------------------------
  // Network events

  Net.on('connection', ({ connected }) => {
    document.getElementById('connection').classList.toggle('hidden', connected || !playerId);
  });

  Net.on('session', session => {
    playerId = session ? session.playerId : null;
    if (!playerId) {
      state = null;
      setPhase(null);
    }
  });

  Net.on('state', s => {
    if (!playerId || s.you !== playerId) return;
    state = s;
    rosterById = Object.fromEntries(s.roster.map(r => [r.id, r]));
    if (s.phase !== phase) setPhase(s.phase);
    onState();
  });

  Net.on('correction', pos => {
    me.x = pos.x;
    me.y = pos.y;
  });

  // You were hit by a surge: from a Corrupted repair or a station fault — you can't tell which.
  Net.on('shocked', data => {
    window.Renderer.shake(12);
    SFX.play('zap');
    Hud.flashDamage(data.signal);
  });

  // Someone near you was hit. Everyone in view sees the arc, nobody sees its source.
  Net.on('shockFx', data => {
    window.Renderer.shock(data.playerId, data.x, data.y);
    if (data.playerId !== playerId) SFX.play('zapFar');
  });

  // A repair panel nearby just finished — the only clue tying a shock to a person.
  Net.on('panelFlash', data => window.Renderer.flashStation(data.stationId));

  Net.on('flatlined', () => {
    TaskUI.close();
    const mine = rosterById[playerId];
    Hud.playFlatline(mine || { color: 'bone', mask: 0 });
    deathSeen = true;
  });

  // The private moment: your own repair just hurt someone.
  Net.on('awakened', data => {
    SFX.play('reveal');
    Hud.showAwakening(data.victimName, data.stationName, data.delayed);
  });

  Net.on('sabotage', ({ type }) => {
    SFX.play('sabotage');
    window.Renderer.shake(6);
    const text = { lights: 'Lights out', comms: 'Comms jammed', reactor: 'Reactor overheating' }[type];
    toast(text, 'error big');
  });

  Net.on('sabotageFixed', ({ type }) => {
    SFX.play('fixed');
    toast(`${{ lights: 'Lights', comms: 'Comms', reactor: 'Reactor' }[type]} restored.`, 'good');
    if (openPanel && openPanel.type === 'fix') TaskUI.close();
  });

  let meetingSplashAt = -1e9;
  Net.on('meetingCalled', data => {
    meetingSplashAt = performance.now();
    TaskUI.close();
    closeSabotageMenu();
    Hud.toggleMap(false);
    Hud.hideLog();
    SFX.play(data.reason === 'body' ? 'body' : 'meeting');
    Hud.splash(
      data.reason === 'body' ? 'Body reported' : 'Emergency meeting',
      `Called by ${data.callerName}`,
      data.reason === 'body' ? 'body' : '',
    );
  });

  Net.on('voteCast', () => SFX.play('voteOther'));

  Net.on('doorsSealed', data => {
    SFX.play('sabotage');
    toast(`Doors sealed: ${data.roomName}`, 'error');
  });
  Net.on('doorsOpened', () => SFX.play('fixed'));

  Net.on('ventPuff', pos => {
    window.Renderer.ventPuff(pos.x, pos.y);
    SFX.play('vent');
  });

  Net.on('kicked', () => {
    toast('The host removed you from the lobby.', 'error');
    Net.setToken(null);
    playerId = null;
    setPhase(null);
  });

  // ---------------------------------------------------------------------------
  // Phase transitions

  function setPhase(next) {
    const prev = phase;
    phase = next;
    const inMatch = next && next !== 'lobby';
    document.body.classList.toggle('in-match', Boolean(inMatch));
    SFX.setHum(Boolean(inMatch) && next !== 'ended');
    if (!inMatch && SFX.setRoom) SFX.setRoom(null);

    if (!next) {
      Menus.show('title');
      Hud.showHud(false);
      hideMatchOverlays();
      return;
    }
    if (next === 'lobby') {
      MAP.setSealed([]);
      TaskUI.close();
      hideMatchOverlays();
      Hud.showHud(false);
      Menus.show('lobby', state, playerId);
      others.clear();
      me.ready = false;
      deathSeen = false;
      return;
    }
    Menus.show('none');
    if (next === 'intro') {
      hideMatchOverlays();
      snapToServer();
      if (state.self && state.self.role === 'spectator') {
        Hud.showHud(true);
        return;
      }
      Hud.showHud(false);
      Hud.showIntro(state);
      SFX.play('start');
    } else if (next === 'playing') {
      Hud.hideIntro();
      Hud.hideMeeting();
      Hud.hideEjection();
      Hud.hideEnd();
      Hud.showHud(true);
      snapToServer();
      if (prev === 'meeting') others.clear();
      if (prev === 'intro' && state.self && state.self.role !== 'spectator') Hud.showTutorial(Input.touchMode);
    } else if (next === 'meeting') {
      Hud.hideTutorial();
      TaskUI.close();
      Hud.showHud(false);
      Hud.hideIntro();
    } else if (next === 'ended') {
      TaskUI.close();
      Hud.showHud(false);
      Hud.hideIntro();
      Hud.hideMeeting();
      Hud.hideEjection();
      Hud.showEnd(state);
    }
  }

  function hideMatchOverlays() {
    Hud.hideIntro();
    Hud.hideAwakening();
    Hud.hideMeeting();
    Hud.hideEjection();
    Hud.hideEnd();
    Hud.toggleMap(false);
    Hud.showVentNav(null);
    closeSabotageMenu();
  }

  function snapToServer() {
    if (!state || !state.self) return;
    me.x = state.self.x;
    me.y = state.self.y;
    me.ready = true;
    snapCamera = true;
  }

  function onState() {
    if (phase === 'lobby') {
      Menus.show('lobby', state, playerId);
      return;
    }
    if (!state.self) return;
    const self = state.self;
    // Sealed doors are walls for prediction and line of sight too.
    MAP.setSealed(state.sealedDoors ? state.sealedDoors.tiles : []);
    // Server-driven teleports (vent hops, meeting respawn) override prediction.
    if (!me.ready || Math.hypot(self.x - me.x, self.y - me.y) > T * 3 || self.inVent) {
      me.x = self.x;
      me.y = self.y;
      me.ready = true;
    }
    const currentVent = self.inVent ? self.ventId : null;
    if (currentVent !== lastVentId) {
      lastVentId = currentVent;
      Hud.showVentNav(lastVentId, ventId => act('ventMove', ventId));
    }
    // Entities
    const seen = new Set();
    for (const e of state.entities) {
      if (e.id === playerId) continue;
      seen.add(e.id);
      let o = others.get(e.id);
      if (!o) {
        o = { id: e.id, x: e.x, y: e.y, walk: 0, seed: Math.random() * 10 };
        others.set(e.id, o);
      }
      // Big jumps (respawn) snap instead of sliding across the map.
      if (Math.hypot(e.x - o.x, e.y - o.y) > T * 4) {
        o.x = e.x;
        o.y = e.y;
      }
      o.tx = e.x;
      o.ty = e.y;
      o.facing = e.facing;
      o.moving = e.moving;
      o.alive = e.alive;
    }
    for (const id of others.keys()) if (!seen.has(id)) others.delete(id);

    if (phase === 'playing') Hud.updateHud(state);
    if (phase === 'meeting' && state.meeting) {
      if (state.meeting.stage === 'ejection' && state.meeting.result) {
        Hud.hideMeeting();
        const ej = state.meeting.result.ejectedId ? rosterById[state.meeting.result.ejectedId] : null;
        Hud.showEjection(state.meeting.result.text || '', ej);
      } else {
        // Skip the entrance delay when we joined a meeting already in progress (e.g. after a reload).
        document.getElementById('meeting').classList.toggle('resumed', performance.now() - meetingSplashAt > 3000);
        Hud.showMeeting(state);
      }
    }
    if (phase === 'ended') Hud.showEnd(state);
    if (openPanel && openPanel.type === 'fix' && openPanel.reactor && state.sabotage) {
      const held = state.sabotage.held.length;
      TaskUI.setReactorStatus(`${held}/2 stabilizers held · ${Math.ceil(state.sabotage.timeLeft)}s`);
    }
    if (!self.alive && !deathSeen && phase === 'playing') deathSeen = true;
    // Klaxon every 1.2s while the reactor is melting down.
    if (phase === 'playing' && state.sabotage && state.sabotage.type === 'reactor') {
      const now = performance.now();
      if (now - lastAlarmAt > 1200) {
        lastAlarmAt = now;
        SFX.play('alarm');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Interactions

  function dist(ax, ay, bx, by) {
    return Math.hypot(ax - bx, ay - by);
  }

  function computeInteractions() {
    const res = { use: null, report: null, vent: null };
    if (!state || !state.self || phase !== 'playing' || state.self.role === 'spectator') return res;
    const self = state.self;
    const awakened = self.role === 'corrupted' && self.alive;
    const range = C.USE_RANGE * T;

    if (!self.inVent) {
      // Sabotage repairs first: they matter most.
      if (state.sabotage && self.alive) {
        for (const f of MAP.FIXES) {
          if (f.sabotage !== state.sabotage.type) continue;
          if (dist(me.x, me.y, f.x * T, f.y * T) <= range) {
            res.use = { kind: 'fix', fix: f, label: f.sabotage === 'reactor' ? 'Hold' : 'Repair', icon: 'wrench' };
            break;
          }
        }
      }
      if (!res.use && !self.tasks.some(t => t.hidden)) {
        let best = null;
        for (const t of self.tasks) {
          if (t.done) continue;
          const s = MAP.stationById[t.stationId];
          const d = dist(me.x, me.y, s.x * T, s.y * T);
          if (d <= range && (!best || d < best.d)) best = { d, task: t, station: s };
        }
        if (best) res.use = { kind: 'task', task: best.task, station: best.station, label: 'Repair', icon: 'hand' };
      }
      if (!res.use && self.alive && dist(me.x, me.y, MAP.VITALS.x * T, MAP.VITALS.y * T) <= range) {
        const full = self.signal >= self.signalMax;
        res.use = { kind: 'heal', label: 'Scan', icon: 'pulse', disabled: full || self.healCooldown > 0, cd: self.healCooldown };
      }
      if (!res.use && dist(me.x, me.y, MAP.LOG_CONSOLE.x * T, MAP.LOG_CONSOLE.y * T) <= range) {
        res.use = { kind: 'log', label: 'Read log', icon: 'log', disabled: Boolean(state.sabotage && state.sabotage.type === 'comms') };
      }
      if (!res.use && self.alive && dist(me.x, me.y, MAP.EMERGENCY_BUTTON.x * T, MAP.EMERGENCY_BUTTON.y * T) <= C.BUTTON_RANGE * T) {
        res.use = {
          kind: 'button',
          label: 'Meeting',
          icon: 'siren',
          disabled: self.emergencyLeft <= 0 || self.emergencyCooldown > 0,
          cd: self.emergencyCooldown,
        };
      }
      if (self.alive) {
        for (const b of state.bodies) {
          if (dist(me.x, me.y, b.x, b.y) <= C.REPORT_RANGE * T && window.Renderer.hasLineOfSight(me.x, me.y - 10, b.x, b.y - 10)) {
            res.report = b;
            break;
          }
        }
      }
      if (awakened) {
        for (const v of MAP.VENTS) {
          if (dist(me.x, me.y, v.x * T, v.y * T) <= C.VENT_RANGE * T) {
            res.vent = v;
            break;
          }
        }
      }
    }
    return res;
  }

  async function act(action, arg) {
    if (!state || phase !== 'playing') return;
    const self = state.self;
    let reply;
    switch (action) {
      case 'use': {
        const u = interactions.use;
        if (!u || TaskUI.isOpen()) return;
        if (u.kind === 'task') {
          reply = await Net.call('startTask', { taskId: u.task.id });
          if (reply.ok) openTask(u.task, u.station);
        } else if (u.kind === 'log') {
          reply = await Net.call('readLog');
          if (reply.ok) Hud.showLog(reply.entries);
        } else if (u.kind === 'heal') {
          reply = await Net.call('startHeal');
          if (reply.ok) openHeal();
        } else if (u.kind === 'fix') {
          openFix(u.fix);
          return;
        } else if (u.kind === 'button') {
          reply = await Net.call('emergency');
        }
        break;
      }
      case 'report':
        if (!interactions.report) return;
        reply = await Net.call('report', { bodyId: interactions.report.id });
        break;
      case 'vent':
        if (self.inVent) reply = await Net.call('vent', { action: 'exit' });
        else if (interactions.vent) reply = await Net.call('vent', { action: 'enter', ventId: interactions.vent.id });
        else return;
        if (reply.ok) SFX.play('vent');
        break;
      case 'ventMove':
        reply = await Net.call('vent', { action: 'move', ventId: arg });
        if (reply.ok) {
          SFX.play('vent');
          snapCamera = true;
        }
        break;
      case 'sabotage':
        if (self.role !== 'corrupted' || !self.alive) return;
        sabotageMenuOpen = !sabotageMenuOpen;
        SFX.play('click');
        renderSabotageMenu();
        return;
      default:
        return;
    }
    if (reply && !reply.ok) {
      toast(reply.error, 'error');
      SFX.play('error');
    }
  }

  function renderSabotageMenu() {
    const self = state && state.self;
    Hud.showSabotageMenu(
      sabotageMenuOpen,
      self ? self.sabotageCooldown : 0,
      async (type, room) => {
        const reply = await Net.call('sabotage', { type, room });
        if (!reply.ok) {
          toast(reply.error, 'error');
          SFX.play('error');
        }
        closeSabotageMenu();
      },
      self ? self.doorsCooldown : 0,
    );
  }

  function closeSabotageMenu() {
    sabotageMenuOpen = false;
    Hud.showSabotageMenu(false);
  }

  function openTask(task, station) {
    const room = window.World.roomById[station.room];
    openPanel = { type: 'task', id: task.id };
    Input.setEnabled(false);
    TaskUI.open(task.kind, {
      title: task.name,
      location: room ? room.name : '',
      onComplete: async () => {
        const reply = await Net.call('completeTask', { taskId: task.id });
        if (reply.ok) {
          toast(`${task.name} complete`, 'good');
        } else {
          toast(reply.error, 'error');
        }
      },
      onClose: () => {
        openPanel = null;
        Input.setEnabled(true);
      },
    });
  }

  function openHeal() {
    openPanel = { type: 'heal' };
    Input.setEnabled(false);
    TaskUI.open(MAP.VITALS.kind, {
      title: MAP.VITALS.name,
      location: 'Med Bay',
      onComplete: async () => {
        const reply = await Net.call('completeHeal');
        if (reply.ok) {
          SFX.play('fixed');
          toast(`Signal restored · ${reply.signal}/${state.self.signalMax}`, 'good');
        } else {
          toast(reply.error, 'error');
        }
      },
      onClose: () => {
        openPanel = null;
        Input.setEnabled(true);
      },
    });
  }

  async function openFix(fix) {
    const reactor = fix.sabotage === 'reactor';
    if (!reactor) {
      const reply = await Net.call('startFix', { fixId: fix.id });
      if (!reply.ok) {
        toast(reply.error, 'error');
        return;
      }
    }
    openPanel = { type: 'fix', id: fix.id, reactor };
    Input.setEnabled(false);
    TaskUI.open(fix.kind, {
      title: fix.name,
      location: window.World.roomById[fix.room].name,
      onComplete: async () => {
        if (reactor) return;
        const reply = await Net.call('completeFix', { fixId: fix.id });
        if (!reply.ok) toast(reply.error, 'error');
      },
      onHoldChange: holding => {
        Net.call('holdReactor', { fixId: fix.id, holding }).then(reply => {
          if (!reply.ok && holding) toast(reply.error, 'error');
        });
      },
      onClose: () => {
        openPanel = null;
        Input.setEnabled(true);
      },
    });
  }

  Input.on('use', () => act('use'));
  Input.on('report', () => act('report'));
  Input.on('vent', () => act('vent'));
  Input.on('sabotage', () => act('sabotage'));
  Input.on('map', () => {
    if (phase === 'playing' && !TaskUI.isOpen()) Hud.toggleMap();
  });
  Input.on('escape', () => {
    if (Hud.logOpen) Hud.hideLog();
    if (Hud.mapOpen) Hud.toggleMap(false);
    if (sabotageMenuOpen) closeSabotageMenu();
  });
  document.querySelectorAll('#actions .action').forEach(btn => {
    btn.addEventListener('click', () => act(btn.dataset.action));
  });
  document.getElementById('map-btn').addEventListener('click', () => Hud.toggleMap());
  document.getElementById('mute-btn').addEventListener('click', () => Menus.toggleMute());
  document.getElementById('abort-btn').addEventListener('click', async () => {
    if (!window.confirm('End this match for everyone and show the results?')) return;
    const reply = await Net.call('abort');
    if (!reply.ok) toast(reply.error, 'error');
  });
  document.getElementById('lobby-btn').addEventListener('click', async () => {
    const reply = await Net.call('returnToLobby');
    if (!reply.ok) toast(reply.error, 'error');
  });
  Hud.setVoteHandler(async target => {
    const reply = await Net.call('vote', { targetId: target });
    if (reply.ok) SFX.play('vote');
    else toast(reply.error, 'error');
  });

  // ---------------------------------------------------------------------------
  // Frame loop

  function frame(now) {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    requestAnimationFrame(frame);
    if (!state || !state.self || !phase || phase === 'lobby' || !worldReady) return;
    const self = state.self;
    const time = now / 1000;

    // Local movement prediction
    const canMove = phase === 'playing' && !self.inVent && !TaskUI.isOpen() && !Hud.mapOpen && !Hud.logOpen;
    const v = canMove ? Input.vector() : { x: 0, y: 0 };
    const speed = C.BASE_SPEED * state.settings.playerSpeed;
    const moving = Math.hypot(v.x, v.y) > 0.05;
    if (moving) {
      const dx = v.x * speed * dt;
      const dy = v.y * speed * dt;
      if (self.alive) {
        const next = MAP.moveWithCollision(me.x, me.y, dx, dy, C.PLAYER_RADIUS);
        me.x = next.x;
        me.y = next.y;
      } else {
        me.x = Math.max(T, Math.min((MAP.WIDTH - 1) * T, me.x + dx));
        me.y = Math.max(T, Math.min((MAP.HEIGHT - 1) * T, me.y + dy));
      }
      if (Math.abs(v.x) > 0.1) me.facing = v.x > 0 ? 1 : -1;
      me.walk += dt * 11;
      stepTimer -= dt;
      if (stepTimer <= 0 && self.alive) {
        SFX.play('step');
        stepTimer = 0.28;
      }
      if (sabotageMenuOpen) closeSabotageMenu();
    }
    if (phase === 'playing') Net.sendMove(me.x, me.y, moving, me.moving !== moving);
    me.moving = moving;

    // Smooth remote players
    for (const o of others.values()) {
      const k = 1 - Math.exp(-dt * 14);
      const px = o.x;
      o.x += (o.tx - o.x) * k;
      o.y += (o.ty - o.y) * k;
      if (o.moving || Math.abs(o.x - px) > 0.3) o.walk += dt * 11;
    }

    interactions = computeInteractions();
    updateActions();
    if (sabotageMenuOpen) renderSabotageMenu();
    const room = MAP.roomAtPx(me.x, me.y);
    Hud.setRoom(room ? room.name : 'Corridor');
    if (SFX.setRoom) SFX.setRoom(room ? room.id : null);

    // Assemble the render view
    const iAmCorrupted = self.role === 'corrupted';
    const players = [];
    const myRoster = rosterById[playerId];
    if (myRoster && !myRoster.spectator) {
      players.push({
        id: playerId,
        isMe: true,
        x: me.x,
        y: me.y,
        facing: me.facing,
        moving: me.moving,
        walk: me.walk,
        color: myRoster.color,
        mask: myRoster.mask,
        name: myRoster.name,
        ghost: !self.alive,
        inVent: self.inVent,
        seed: 0,
        tagColor: null,
        glow: iAmCorrupted ? '#ff5a36' : undefined,
      });
    }
    for (const o of others.values()) {
      const r = rosterById[o.id];
      if (!r) continue;
      const ally = iAmCorrupted && r.role === 'corrupted';
      players.push({
        id: o.id,
        x: o.x,
        y: o.y,
        facing: o.facing,
        moving: o.moving,
        walk: o.walk,
        color: r.color,
        mask: r.mask,
        name: r.name,
        ghost: !o.alive,
        seed: o.seed,
        ally,
        glow: ally ? '#ff5a36' : undefined,
      });
    }
    window.Renderer.render({
      time,
      dt,
      me: { x: me.x, y: me.y, alive: self.alive, vision: self.vision },
      players,
      bodies: state.bodies,
      sabotage: state.sabotage,
      sealedDoors: state.sealedDoors,
      taskStations: self.tasks.some(t => t.hidden) ? [] : self.tasks.filter(t => !t.done).map(t => t.stationId),
      showVents: iAmCorrupted && self.alive,
      charges: self.charges || [],
      reportTarget: interactions.report ? interactions.report.id : null,
      snapCamera,
    });
    snapCamera = false;
    Hud.drawMap(state, me, time);
  }
  requestAnimationFrame(frame);

  function updateActions() {
    const self = state.self;
    const awakened = self.role === 'corrupted' && self.alive;
    const u = interactions.use;
    const playing = phase === 'playing';
    Hud.setActions({
      use: {
        show: true,
        enabled: playing && Boolean(u) && !u.disabled,
        highlight: Boolean(u),
        label: u ? u.label : 'Repair',
        icon: u ? u.icon : 'hand',
        cd: u && (u.kind === 'button' || u.kind === 'heal') ? u.cd : 0,
      },
      report: { show: self.alive, enabled: playing && Boolean(interactions.report), highlight: Boolean(interactions.report) },
      sabotage: { show: awakened, enabled: playing && !state.sabotage, cd: self.sabotageCooldown },
      vent: {
        show: awakened,
        enabled: playing && (self.inVent || Boolean(interactions.vent)),
        highlight: Boolean(interactions.vent) && !self.inVent,
        label: self.inVent ? 'Exit' : 'Conduit',
      },
    });
  }

  Menus.show('title');
})();
