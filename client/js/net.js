// Socket.IO wrapper: session resume, acked commands and event fan-out.
(function () {
  const socket = io({ transports: ['websocket', 'polling'] });
  const listeners = {};
  let token = null;
  try {
    token = sessionStorage.getItem('sb-token');
  } catch (e) {
    /* ignore */
  }

  function emitLocal(type, data) {
    (listeners[type] || []).forEach(fn => fn(data));
  }

  function on(type, fn) {
    (listeners[type] = listeners[type] || []).push(fn);
  }

  /** Send a command and resolve with the server's {ok, error} reply. */
  function call(type, payload = {}) {
    return new Promise(resolve => {
      if (!socket.connected) {
        resolve({ ok: false, error: "You're not connected to the station." });
        return;
      }
      const timer = setTimeout(() => resolve({ ok: false, error: "The station didn't answer. Check your Wi-Fi." }), 4000);
      socket.emit(type, payload, reply => {
        clearTimeout(timer);
        resolve(reply || { ok: false, error: 'No reply.' });
      });
    });
  }

  socket.on('connect', async () => {
    emitLocal('connection', { connected: true });
    if (token) {
      const reply = await call('resume', { token });
      if (reply.ok) {
        emitLocal('session', { playerId: reply.playerId, resumed: true });
      } else {
        setToken(null);
        emitLocal('session', null);
      }
    } else {
      emitLocal('session', null);
    }
  });
  socket.on('disconnect', () => emitLocal('connection', { connected: false }));
  socket.on('connect_error', () => emitLocal('connection', { connected: false, error: true }));

  [
    'state',
    'correction',
    'shocked',
    'shockFx',
    'panelFlash',
    'flatlined',
    'awakened',
    'sabotage',
    'sabotageFixed',
    'meetingCalled',
    'voteCast',
    'ventPuff',
    'gameOver',
    'kicked',
    'doorsSealed',
    'doorsOpened',
  ].forEach(type => socket.on(type, data => emitLocal(type, data)));

  function setToken(value) {
    token = value;
    try {
      if (value) sessionStorage.setItem('sb-token', value);
      else sessionStorage.removeItem('sb-token');
    } catch (e) {
      /* ignore */
    }
  }

  async function join(profile) {
    const reply = await call('join', profile);
    if (reply.ok) {
      setToken(reply.token);
      emitLocal('session', { playerId: reply.playerId, resumed: false });
    }
    return reply;
  }

  async function leave() {
    await call('leave');
    setToken(null);
    emitLocal('session', null);
  }

  let lastMoveAt = 0;
  function sendMove(x, y, moving, force) {
    const now = performance.now();
    if (!force && now - lastMoveAt < 50) return;
    lastMoveAt = now;
    if (socket.connected) socket.volatile.emit('move', { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, moving });
  }

  window.Net = {
    on,
    call,
    join,
    leave,
    sendMove,
    setToken,
    get connected() {
      return socket.connected;
    },
  };
})();
