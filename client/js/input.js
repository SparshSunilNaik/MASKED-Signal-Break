// Keyboard + touch joystick input. Exposes a normalised movement vector and action callbacks.
(function () {
  const keys = new Set();
  const handlers = {};
  const stick = { active: false, id: null, ox: 0, oy: 0, dx: 0, dy: 0 };
  let enabled = true;
  let touchMode = false;

  const KEYMAP = {
    KeyE: 'use',
    Space: 'use',
    Enter: 'use',
    KeyR: 'report',
    KeyF: 'sabotage',
    KeyV: 'vent',
    KeyM: 'map',
    Tab: 'map',
    Escape: 'escape',
  };

  function isTyping(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  window.addEventListener('keydown', e => {
    if (isTyping(e)) return;
    keys.add(e.code);
    const action = KEYMAP[e.code];
    if (action && !e.repeat && handlers[action]) {
      if (action === 'map' || action === 'use') e.preventDefault();
      handlers[action]();
    }
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  });
  window.addEventListener('keyup', e => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  function on(action, fn) {
    handlers[action] = fn;
  }

  function vector() {
    if (!enabled) return { x: 0, y: 0 };
    let x = 0;
    let y = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
    if (stick.active) {
      x = stick.dx;
      y = stick.dy;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  /** Floating joystick: touch anywhere on the left half of the screen. */
  function bindJoystick(zone, base, knob) {
    const RADIUS = 56;
    zone.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      touchMode = true;
      document.body.classList.add('touch-mode');
      stick.active = true;
      stick.id = e.pointerId;
      stick.ox = e.clientX;
      stick.oy = e.clientY;
      stick.dx = 0;
      stick.dy = 0;
      zone.setPointerCapture(e.pointerId);
      base.style.left = `${e.clientX}px`;
      base.style.top = `${e.clientY}px`;
      base.classList.add('active');
      knob.style.transform = 'translate(-50%, -50%)';
    });
    zone.addEventListener('pointermove', e => {
      if (!stick.active || e.pointerId !== stick.id) return;
      let dx = e.clientX - stick.ox;
      let dy = e.clientY - stick.oy;
      const len = Math.hypot(dx, dy);
      if (len > RADIUS) {
        // Let the base follow the thumb so you never run out of stick.
        stick.ox += (dx / len) * (len - RADIUS);
        stick.oy += (dy / len) * (len - RADIUS);
        base.style.left = `${stick.ox}px`;
        base.style.top = `${stick.oy}px`;
        dx = e.clientX - stick.ox;
        dy = e.clientY - stick.oy;
      }
      const dead = 8;
      const mag = Math.hypot(dx, dy);
      stick.dx = mag > dead ? dx / RADIUS : 0;
      stick.dy = mag > dead ? dy / RADIUS : 0;
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    });
    const end = e => {
      if (e.pointerId !== stick.id) return;
      stick.active = false;
      stick.dx = 0;
      stick.dy = 0;
      base.classList.remove('active');
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  window.addEventListener(
    'pointerdown',
    e => {
      if (e.pointerType === 'touch' && !touchMode) {
        touchMode = true;
        document.body.classList.add('touch-mode');
      }
    },
    { passive: true },
  );
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
    touchMode = true;
    document.body.classList.add('touch-mode');
  }

  window.Input = {
    on,
    vector,
    bindJoystick,
    setEnabled(value) {
      enabled = value;
      if (!value) {
        keys.clear();
        stick.dx = 0;
        stick.dy = 0;
      }
    },
    get touchMode() {
      return touchMode;
    },
  };
})();
