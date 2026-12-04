/*
 * MASKED: Signal Break — Task mini-games
 * ---------------------------------------
 * Self-contained, dependency-free module. Plain script (no imports): defines
 * `window.TaskUI`. Styles live in css/tasks.css (every selector is `.tk-`).
 *
 *   TaskUI.open(kind, { title, location, onComplete, onClose, onHoldChange })
 *   TaskUI.close()               programmatic close (never calls onComplete)
 *   TaskUI.isOpen()              -> boolean
 *   TaskUI.kinds                 -> array of supported kinds
 *   TaskUI.setReactorStatus(t)   update the status line of 'stabilize_reactor'
 *   TaskUI.currentKind()         -> kind string of the open panel, or null
 *
 * Every listener, timer and animation frame a game creates goes through the
 * session context (ctx.on / ctx.later / ctx.loop), so close() can tear all of
 * it down in one place and repeated open/close cycles never leak.
 */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var BUILDERS = {}; // kind -> function (ctx) that builds the game into ctx.body
  var cur = null; // the active session, or null

  var DEFAULT_TITLES = {
    calibrate_dial: 'Calibrate dial',
    reroute_wires: 'Reroute wiring',
    sequence_pad: 'Unlock sequence',
    tune_signal: 'Tune signal',
    purge_coolant: 'Purge coolant',
    swap_fuses: 'Swap fuses',
    align_array: 'Align array',
    fix_lights: 'Restore lights',
    stabilize_reactor: 'Stabilize reactor',
  };

  /* ------------------------------------------------------------------ */
  /* Small utilities                                                     */
  /* ------------------------------------------------------------------ */

  /** Optional sound hook provided by the host app. */
  function sfx(name) {
    if (window.SFX && typeof window.SFX.play === 'function') {
      try {
        window.SFX.play(name);
      } catch (e) {
        /* sound must never break a task */
      }
    }
  }

  /** Create an HTML element. */
  function el(tag, cls, parent, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  /** Create an SVG element with attributes. */
  function svgEl(tag, attrs, parent) {
    var e = document.createElementNS(SVG_NS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function rand(a, b) {
    return a + Math.random() * (b - a);
  }
  function randInt(a, b) {
    return Math.floor(rand(a, b + 1));
  }
  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }
  /** Signed smallest difference a-b in degrees, in [-180, 180). */
  function angDiff(a, b) {
    return ((((a - b) % 360) + 540) % 360) - 180;
  }
  /** Point on a circle; 0deg = up, clockwise. */
  function polar(cx, cy, r, deg) {
    var rad = (deg * Math.PI) / 180;
    return [cx + r * Math.sin(rad), cy - r * Math.cos(rad)];
  }
  function arcPath(cx, cy, r, a0, a1) {
    var p0 = polar(cx, cy, r, a0),
      p1 = polar(cx, cy, r, a1);
    var large = a1 - a0 > 180 ? 1 : 0;
    return (
      'M' +
      p0[0].toFixed(2) +
      ' ' +
      p0[1].toFixed(2) +
      ' A' +
      r +
      ' ' +
      r +
      ' 0 ' +
      large +
      ' 1 ' +
      p1[0].toFixed(2) +
      ' ' +
      p1[1].toFixed(2)
    );
  }
  /** Random value in [lo, hi] that is at least `min` away from `v`. */
  function farFrom(v, min, lo, hi) {
    for (var i = 0; i < 50; i++) {
      var x = rand(lo, hi);
      if (Math.abs(x - v) >= min) return x;
    }
    return v > (lo + hi) / 2 ? lo : hi;
  }
  /** Call a host callback without letting its errors break our cleanup. */
  function safeCall(fn, arg) {
    if (typeof fn !== 'function') return;
    try {
      fn(arg);
    } catch (e) {
      console.error('[TaskUI] callback error:', e);
    }
  }
  /** Re-trigger a one-shot CSS animation class (works for HTML and SVG). */
  function restartAnim(node, cls) {
    node.classList.remove(cls);
    node.getBoundingClientRect(); // force reflow
    node.classList.add(cls);
  }
  function capture(node, e) {
    try {
      node.setPointerCapture(e.pointerId);
    } catch (_) {
      /* pointer already gone */
    }
  }

  /* ------------------------------------------------------------------ */
  /* Session context handed to each game builder                        */
  /* ------------------------------------------------------------------ */

  function makeCtx(ses) {
    return {
      body: ses.body,
      opts: ses.opts,
      ses: ses,
      /** addEventListener that is removed automatically on close. */
      on: function (target, type, fn, o) {
        target.addEventListener(type, fn, o);
        ses.cleanups.push(function () {
          target.removeEventListener(type, fn, o);
        });
      },
      /** setTimeout that is cleared on close and never fires afterwards. */
      later: function (fn, ms) {
        var id = setTimeout(function () {
          ses.timers.delete(id);
          if (ses.alive) fn();
        }, ms);
        ses.timers.add(id);
        return id;
      },
      /** rAF loop; fn(dtSeconds) returns false to stop. Cancelled on close. */
      loop: function (fn) {
        var handle = { id: 0 };
        var last = performance.now();
        function step(t) {
          if (!ses.alive) return;
          var dt = Math.min(0.05, Math.max(0, (t - last) / 1000));
          last = t;
          if (fn(dt) === false) {
            ses.loops.delete(handle);
            return;
          }
          handle.id = requestAnimationFrame(step);
        }
        handle.id = requestAnimationFrame(step);
        ses.loops.add(handle);
        return handle;
      },
      cleanup: function (fn) {
        ses.cleanups.push(fn);
      },
      hint: function (text) {
        ses.hintEl.textContent = text;
      },
      shake: function () {
        restartAnim(ses.panel, 'tk-shake');
      },
      complete: function () {
        complete(ses);
      },
      isDone: function () {
        return ses.done;
      },
    };
  }

  /** Row of round/progress lights. */
  function makeLights(parent, n) {
    var row = el('div', 'tk-lights', parent);
    var lights = [];
    for (var i = 0; i < n; i++) lights.push(el('span', 'tk-light', row));
    return {
      set: function (k) {
        lights.forEach(function (l, j) {
          l.classList.toggle('tk-on', j < k);
        });
      },
    };
  }

  /** Top strip used by most games: a readout on the left, lights on the right. */
  function makeTopRow(ctx, text, nLights) {
    var row = el('div', 'tk-row', ctx.body);
    var readout = el('div', 'tk-readout', row, text);
    var lights = nLights ? makeLights(row, nLights) : null;
    return { readout: readout, lights: lights };
  }

  /**
   * Pointer-driven slider (horizontal or vertical). The whole track is the hit
   * target (>= 44px across); grabbing the thumb keeps its offset so it never
   * jumps. Keyboard arrows also work. Value range is 0..1.
   */
  function makeSlider(ctx, parent, o) {
    var vert = !!o.vertical;
    var track = el('div', 'tk-slider ' + (vert ? 'tk-slider-v' : 'tk-slider-h'), parent);
    track.tabIndex = 0;
    track.setAttribute('role', 'slider');
    track.setAttribute('aria-label', o.label || 'Slider');
    track.setAttribute('aria-orientation', vert ? 'vertical' : 'horizontal');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    el('span', 'tk-slider-rail', track);
    el('span', 'tk-slider-fill', track);
    var thumb = el('span', 'tk-slider-thumb', track);

    var value = clamp(o.value || 0, 0, 1);
    var locked = false,
      pid = null,
      grab = 0;

    function render() {
      track.style.setProperty('--p', value.toFixed(4));
      track.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    }
    function set(v, fromUser) {
      v = clamp(v, 0, 1);
      if (v === value) return;
      value = v;
      render();
      if (fromUser && o.onChange) o.onChange(value);
    }
    function valFromPoint(e) {
      var r = track.getBoundingClientRect();
      var ts = vert ? thumb.offsetHeight : thumb.offsetWidth;
      var span = (vert ? r.height : r.width) - ts;
      if (span <= 0) return value;
      var pos = vert ? r.bottom - e.clientY : e.clientX - r.left;
      return clamp((pos - ts / 2 - grab) / span, 0, 1);
    }

    ctx.on(track, 'pointerdown', function (e) {
      if (locked || pid !== null || ctx.isDone()) return;
      e.preventDefault();
      pid = e.pointerId;
      capture(track, e);
      grab = 0;
      if (e.target === thumb) {
        var tr = thumb.getBoundingClientRect();
        grab = vert ? tr.top + tr.height / 2 - e.clientY : e.clientX - (tr.left + tr.width / 2);
      }
      track.classList.add('tk-dragging');
      sfx('click');
      set(valFromPoint(e), true);
    });
    ctx.on(track, 'pointermove', function (e) {
      if (e.pointerId !== pid || locked) return;
      set(valFromPoint(e), true);
    });
    function end(e) {
      if (e.pointerId !== pid) return;
      pid = null;
      track.classList.remove('tk-dragging');
      if (!locked && o.onRelease) o.onRelease(value);
    }
    ctx.on(track, 'pointerup', end);
    ctx.on(track, 'pointercancel', end);
    ctx.on(track, 'lostpointercapture', end);
    ctx.on(track, 'keydown', function (e) {
      if (locked) return;
      var step = e.shiftKey ? 0.05 : 0.01,
        d;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') d = step;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') d = -step;
      else return;
      e.preventDefault();
      set(value + d, true);
      if (o.onRelease) o.onRelease(value);
    });

    render();
    return {
      el: track,
      thumb: thumb,
      get: function () {
        return value;
      },
      set: function (v) {
        set(v, false);
      },
      lock: function () {
        locked = true;
        pid = null;
        track.classList.remove('tk-dragging');
        track.classList.add('tk-locked');
        track.setAttribute('aria-disabled', 'true');
      },
    };
  }

  /** Register both pointer (instant) and keyboard (click with detail 0) activation. */
  function onTap(ctx, node, fn) {
    ctx.on(node, 'pointerdown', function (e) {
      if (e.button > 0) return;
      e.preventDefault();
      fn(e);
    });
    ctx.on(node, 'click', function (e) {
      if (e.detail === 0) fn(e);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 1. calibrate_dial — rotate a dial; hold the needle in 3 target arcs */
  /* ------------------------------------------------------------------ */
  BUILDERS.calibrate_dial = function (ctx) {
    var STAGES = 3,
      HALF = 13,
      HOLD = 0.8,
      R_ARC = 79;
    ctx.hint('Turn the dial · hold the needle inside the lit arc');
    var top = makeTopRow(ctx, 'Target 1/' + STAGES, STAGES);

    var g = svgEl(
      'svg',
      {
        viewBox: '0 0 200 200',
        class: 'tk-dial',
        tabindex: '0',
        role: 'slider',
        'aria-label': 'Calibration dial',
      },
      ctx.body,
    );
    svgEl('circle', { cx: 100, cy: 100, r: 97, class: 'tk-dial-bezel' }, g);
    for (var i = 0; i < 72; i++) {
      var major = i % 6 === 0;
      var p0 = polar(100, 100, major ? 86 : 89, i * 5),
        p1 = polar(100, 100, 94, i * 5);
      svgEl('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], class: major ? 'tk-tick tk-major' : 'tk-tick' }, g);
    }
    var target = svgEl('path', { class: 'tk-dial-target' }, g);
    var holdArc = svgEl('path', { class: 'tk-dial-holdarc' }, g);

    // The knob group rotates as a whole; the needle is part of it.
    var knob = svgEl('g', null, g);
    svgEl('circle', { cx: 100, cy: 100, r: 71, class: 'tk-dial-face' }, knob);
    for (i = 0; i < 24; i++) {
      var q0 = polar(100, 100, 61, i * 15),
        q1 = polar(100, 100, 67, i * 15);
      svgEl('line', { x1: q0[0], y1: q0[1], x2: q1[0], y2: q1[1], class: 'tk-grip' }, knob);
    }
    svgEl('path', { d: 'M100 19 L104.5 96 L95.5 96 Z', class: 'tk-dial-needle' }, knob);
    svgEl('circle', { cx: 100, cy: 100, r: 14, class: 'tk-dial-cap' }, knob);

    var angle = rand(0, 360),
      tgt = 0,
      stage = 0,
      hold = 0,
      pause = 0,
      inside = false;

    function newTarget() {
      do {
        tgt = rand(0, 360);
      } while (Math.abs(angDiff(tgt, angle)) < 75);
      target.setAttribute('d', arcPath(100, 100, R_ARC, tgt - HALF, tgt + HALF));
      holdArc.setAttribute('d', '');
    }
    newTarget();

    // Relative drag: grab anywhere and turn; the delta of the pointer angle
    // around the dial centre is applied to the knob.
    var drag = null,
      last = 0;
    function ptAngle(e) {
      var r = g.getBoundingClientRect();
      var dx = e.clientX - (r.left + r.width / 2),
        dy = e.clientY - (r.top + r.height / 2);
      return { a: (Math.atan2(dx, -dy) * 180) / Math.PI, d: Math.sqrt(dx * dx + dy * dy) / (r.width / 2) };
    }
    ctx.on(g, 'pointerdown', function (e) {
      if (drag !== null || ctx.isDone()) return;
      e.preventDefault();
      drag = e.pointerId;
      capture(g, e);
      last = ptAngle(e).a;
      g.classList.add('tk-grabbing');
    });
    ctx.on(g, 'pointermove', function (e) {
      if (e.pointerId !== drag) return;
      var p = ptAngle(e);
      // Near the centre the angle is unstable; just track it without turning.
      if (p.d > 0.12) angle = (angle + angDiff(p.a, last) + 360) % 360;
      last = p.a;
    });
    function endDrag(e) {
      if (e.pointerId !== drag) return;
      drag = null;
      g.classList.remove('tk-grabbing');
    }
    ctx.on(g, 'pointerup', endDrag);
    ctx.on(g, 'pointercancel', endDrag);
    ctx.on(g, 'lostpointercapture', endDrag);
    ctx.on(g, 'keydown', function (e) {
      var step = e.shiftKey ? 10 : 2;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') angle = (angle + step) % 360;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') angle = (angle - step + 360) % 360;
      else return;
      e.preventDefault();
    });

    ctx.loop(function (dt) {
      knob.setAttribute('transform', 'rotate(' + angle.toFixed(2) + ' 100 100)');
      g.setAttribute('aria-valuenow', String(Math.round(angle)));
      if (pause > 0) {
        pause -= dt;
        return;
      }

      var now = Math.abs(angDiff(angle, tgt)) <= HALF;
      if (now && !inside) sfx('tick');
      inside = now;
      g.classList.toggle('tk-in', now);
      hold = now ? hold + dt : Math.max(0, hold - dt * 2);
      var f = clamp(hold / HOLD, 0, 1);
      holdArc.setAttribute('d', f > 0.02 ? arcPath(100, 100, R_ARC, tgt - HALF, tgt - HALF + 2 * HALF * f) : '');

      if (hold >= HOLD) {
        stage++;
        hold = 0;
        inside = false;
        top.lights.set(stage);
        restartAnim(g, 'tk-flash');
        if (stage >= STAGES) {
          top.readout.textContent = 'Calibrated';
          ctx.complete();
          return false;
        }
        sfx('click');
        top.readout.textContent = 'Target ' + (stage + 1) + '/' + STAGES;
        g.classList.remove('tk-in');
        newTarget();
        pause = 0.3;
      }
    });
  };

  /* ------------------------------------------------------------------ */
  /* 2. reroute_wires — drag each left wire to its matching terminal     */
  /* ------------------------------------------------------------------ */
  // Colours are the blueprint tokens from tasks.css (fault red, voltage yellow,
  // ink white, locked green); each wire also has its own terminal shape.
  var WIRES = [
    { id: 'red', color: '#ff5a4e', shape: 'circle', name: 'red circle' },
    { id: 'yel', color: '#ffd21f', shape: 'triangle', name: 'yellow triangle' },
    { id: 'wht', color: '#eaf1f7', shape: 'square', name: 'white square' },
    { id: 'grn', color: '#8be3b0', shape: 'diamond', name: 'green diamond' },
  ];

  /** Draw a terminal cap in the wire's shape (colour + shape for accessibility). */
  function drawShape(parent, shape, x, y, r, color) {
    var a = { class: 'tk-term', fill: color };
    if (shape === 'circle') {
      a.cx = x;
      a.cy = y;
      a.r = r;
      return svgEl('circle', a, parent);
    }
    if (shape === 'square') {
      a.x = x - r * 0.9;
      a.y = y - r * 0.9;
      a.width = r * 1.8;
      a.height = r * 1.8;
      return svgEl('rect', a, parent);
    }
    var pts =
      shape === 'triangle'
        ? [
            [x, y - r * 1.1],
            [x + r * 1.05, y + r * 0.8],
            [x - r * 1.05, y + r * 0.8],
          ]
        : [
            [x, y - r * 1.25],
            [x + r * 1.1, y],
            [x, y + r * 1.25],
            [x - r * 1.1, y],
          ];
    a.points = pts
      .map(function (p) {
        return p[0].toFixed(1) + ',' + p[1].toFixed(1);
      })
      .join(' ');
    return svgEl('polygon', a, parent);
  }

  BUILDERS.reroute_wires = function (ctx) {
    var N = WIRES.length;
    ctx.hint('Drag each wire to the terminal with the same colour and symbol');
    var top = makeTopRow(ctx, 'Links 0/' + N, N);
    var g = svgEl('svg', { viewBox: '0 0 300 300', class: 'tk-wires' }, ctx.body);

    var leftOrder = shuffle(WIRES.slice());
    var rightOrder;
    do {
      rightOrder = shuffle(WIRES.slice());
    } while (
      rightOrder.every(function (w, i) {
        return w === leftOrder[i];
      })
    );

    var Y = [42, 114, 186, 258];
    svgEl('rect', { x: 2, y: 4, width: 50, height: 292, class: 'tk-wire-plate' }, g);
    svgEl('rect', { x: 248, y: 4, width: 50, height: 292, class: 'tk-wire-plate' }, g);
    var layer = svgEl('g', null, g); // wires sit under the terminals
    var fx = svgEl('g', null, g); // sparks on top

    function buildSide(order, isLeft) {
      return order.map(function (w, i) {
        var y = Y[i],
          x = isLeft ? 52 : 248;
        var grp = svgEl('g', { class: 'tk-stub' }, g);
        svgEl('line', { x1: isLeft ? 8 : 292, y1: y, x2: x, y2: y, stroke: w.color, class: 'tk-stub-wire' }, grp);
        drawShape(grp, w.shape, x, y, 11, w.color);
        var hit = svgEl('rect', { x: isLeft ? 0 : 200, y: y - 36, width: 100, height: 72, class: 'tk-hit' }, grp);
        svgEl('title', null, grp).textContent = w.name;
        return { w: w, x: x, y: y, grp: grp, hit: hit, done: false };
      });
    }
    var left = buildSide(leftOrder, true);
    var right = buildSide(rightOrder, false);
    var linked = 0,
      drag = null;

    function toSvg(e) {
      var m = g.getScreenCTM();
      if (!m) return { x: 0, y: 0 };
      var p = g.createSVGPoint();
      p.x = e.clientX;
      p.y = e.clientY;
      return p.matrixTransform(m.inverse());
    }
    function wirePath(x1, y1, x2, y2) {
      var dx = Math.max(30, Math.abs(x2 - x1) * 0.5);
      var sag = Math.min(30, Math.abs(x2 - x1) * 0.12); // a little droop
      return (
        'M' +
        x1 +
        ' ' +
        y1 +
        ' C' +
        (x1 + dx) +
        ' ' +
        (y1 + sag) +
        ' ' +
        (x2 - dx) +
        ' ' +
        (y2 + sag) +
        ' ' +
        x2.toFixed(1) +
        ' ' +
        y2.toFixed(1)
      );
    }
    /** Right terminal nearest to a point, if close enough. */
    function pick(x, y) {
      if (x < 165) return null;
      var best = null,
        bd = 1e9;
      right.forEach(function (R) {
        var d = Math.abs(R.y - y);
        if (d < bd) {
          bd = d;
          best = R;
        }
      });
      return bd <= 36 ? best : null;
    }

    left.forEach(function (L) {
      ctx.on(L.hit, 'pointerdown', function (e) {
        if (drag || L.done || ctx.isDone()) return;
        e.preventDefault();
        capture(g, e);
        var path = svgEl('path', { class: 'tk-wire', stroke: L.w.color, d: wirePath(L.x, L.y, L.x, L.y) }, layer);
        drag = { src: L, path: path, pid: e.pointerId, x: L.x, y: L.y };
        L.grp.classList.add('tk-active');
        sfx('click');
      });
    });

    ctx.on(g, 'pointermove', function (e) {
      if (!drag || e.pointerId !== drag.pid) return;
      var p = toSvg(e);
      drag.x = clamp(p.x, 0, 300);
      drag.y = clamp(p.y, 0, 300);
      drag.path.setAttribute('d', wirePath(drag.src.x, drag.src.y, drag.x, drag.y));
      var hov = pick(drag.x, drag.y);
      right.forEach(function (R) {
        R.grp.classList.toggle('tk-hover', R === hov && !R.done);
      });
    });

    function drop(e) {
      if (!drag || e.pointerId !== drag.pid) return;
      var d = drag;
      drag = null;
      d.src.grp.classList.remove('tk-active');
      right.forEach(function (R) {
        R.grp.classList.remove('tk-hover');
      });
      var R = e.type === 'pointerup' ? pick(d.x, d.y) : null;
      if (R && !R.done && R.w.id === d.src.w.id) {
        connect(d, R);
      } else {
        if (R && !R.done) {
          sfx('error');
          restartAnim(R.grp, 'tk-reject');
        }
        snapBack(d);
      }
    }
    ctx.on(g, 'pointerup', drop);
    ctx.on(g, 'pointercancel', drop);
    ctx.on(g, 'lostpointercapture', drop);

    function connect(d, R) {
      var L = d.src;
      d.path.setAttribute('d', wirePath(L.x, L.y, R.x, R.y));
      d.path.classList.add('tk-wire-done');
      L.done = R.done = true;
      L.grp.classList.add('tk-linked');
      R.grp.classList.add('tk-linked');
      spark(R.x, R.y, L.w.color);
      linked++;
      top.readout.textContent = 'Links ' + linked + '/' + N;
      top.lights.set(linked);
      if (linked >= N) ctx.complete();
      else sfx('click');
    }

    /** Short spark burst where a wire lands. */
    function spark(x, y, color) {
      var s = svgEl('g', { class: 'tk-spark' }, fx);
      svgEl('circle', { cx: x, cy: y, r: 9, stroke: color }, s);
      for (var i = 0; i < 6; i++) {
        var a = i * 60 + 15,
          p0 = polar(x, y, 12, a),
          p1 = polar(x, y, 22, a);
        svgEl('line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1] }, s);
      }
      ctx.later(function () {
        s.remove();
      }, 600);
    }

    /** Animate the loose end back to its stub, then remove the wire. */
    function snapBack(d) {
      var sx = d.x,
        sy = d.y,
        t = 0;
      ctx.loop(function (dt) {
        t = Math.min(1, t + dt / 0.18);
        var k = 1 - Math.pow(1 - t, 3);
        d.path.setAttribute('d', wirePath(d.src.x, d.src.y, sx + (d.src.x - sx) * k, sy + (d.src.y - sy) * k));
        if (t >= 1) {
          d.path.remove();
          return false;
        }
      });
    }
  };

  /* ------------------------------------------------------------------ */
  /* 3. sequence_pad — watch & repeat 3 rounds (3, 4, 5 steps)           */
  /* ------------------------------------------------------------------ */
  BUILDERS.sequence_pad = function (ctx) {
    var LENGTHS = [3, 4, 5],
      STEP_MS = 560,
      ON_MS = 380;
    ctx.hint('Watch the pattern, then repeat it');
    var top = makeTopRow(ctx, 'Standby', LENGTHS.length);
    var dotsRow = el('div', 'tk-seqdots', ctx.body);
    var grid = el('div', 'tk-pad tk-locked', ctx.body);
    var pads = [];
    for (var i = 0; i < 9; i++) {
      var b = el('button', 'tk-pad-btn', grid);
      b.type = 'button';
      b.setAttribute('aria-label', 'Pad ' + (i + 1));
      pads.push(b);
      (function (idx) {
        onTap(ctx, b, function () {
          press(idx);
        });
      })(i);
    }

    var round = 0,
      seq = [],
      pos = 0,
      accepting = false;

    function gen(n) {
      var a = [];
      while (a.length < n) {
        var v = randInt(0, 8);
        if (a.length && a[a.length - 1] === v) continue; // no back-to-back repeats
        a.push(v);
      }
      return a;
    }
    function renderDots() {
      dotsRow.textContent = '';
      for (var k = 0; k < seq.length; k++) el('span', 'tk-seqdot' + (k < pos ? ' tk-on' : ''), dotsRow);
    }
    function flash(i, ms, cls) {
      var p = pads[i];
      cls = cls || 'tk-lit';
      p.classList.add(cls);
      ctx.later(function () {
        p.classList.remove(cls);
      }, ms);
    }
    function setAccepting(on) {
      accepting = on;
      grid.classList.toggle('tk-locked', !on);
      top.readout.textContent = on ? 'Repeat' : 'Watch';
    }
    /** Play the current sequence, then hand control to the player. */
    function play() {
      setAccepting(false);
      pos = 0;
      renderDots();
      var lead = 450;
      seq.forEach(function (v, k) {
        ctx.later(
          function () {
            flash(v, ON_MS);
            sfx('tick');
          },
          lead + k * STEP_MS,
        );
      });
      ctx.later(
        function () {
          setAccepting(true);
        },
        lead + seq.length * STEP_MS - 100,
      );
    }
    function startRound() {
      seq = gen(LENGTHS[round]);
      play();
    }
    function press(i) {
      if (!accepting || ctx.isDone()) return;
      if (seq[pos] === i) {
        flash(i, 200);
        pos++;
        renderDots();
        sfx('click');
        if (pos === seq.length) {
          setAccepting(false);
          round++;
          top.lights.set(round);
          if (round >= LENGTHS.length) {
            top.readout.textContent = 'Unlocked';
            ctx.complete();
          } else {
            top.readout.textContent = 'Round ' + (round + 1);
            ctx.later(startRound, 700);
          }
        }
      } else {
        // Mistake: show it, then replay the same round.
        flash(i, 450, 'tk-wrong');
        sfx('error');
        ctx.shake();
        setAccepting(false);
        top.readout.textContent = 'Error';
        ctx.later(play, 900);
      }
    }
    ctx.later(startRound, 250);
  };

  /* ------------------------------------------------------------------ */
  /* 4. tune_signal — match frequency + amplitude on an oscilloscope     */
  /* ------------------------------------------------------------------ */
  BUILDERS.tune_signal = function (ctx) {
    var TOL = 0.035,
      HOLD = 0.7;
    ctx.hint('Match your signal (solid yellow) to the carrier (dashed)');
    var scope = el('div', 'tk-scope', ctx.body);
    var cv = el('canvas', 'tk-scope-cv', scope);
    var c2 = cv.getContext('2d');
    var tag = el('div', 'tk-scope-tag', scope, 'No lock');
    var meter = el('div', 'tk-meter', ctx.body);
    var meterFill = el('div', 'tk-meter-fill', meter);
    var ctrls = el('div', 'tk-ctrls', ctx.body);
    function ctrlRow(name) {
      var r = el('div', 'tk-ctrl', ctrls);
      el('span', 'tk-ctrl-label', r, name);
      return r;
    }

    var tF = rand(0.15, 0.85),
      tA = rand(0.2, 0.85);
    var fS = makeSlider(ctx, ctrlRow('Freq'), { value: farFrom(tF, 0.3, 0.04, 0.96), label: 'Frequency' });
    var aS = makeSlider(ctx, ctrlRow('Amp'), { value: farFrom(tA, 0.3, 0.04, 0.96), label: 'Amplitude' });

    var hold = 0,
      time = 0,
      wasOk = false;
    // Trace colours follow the blueprint tokens on .tk-overlay.
    var css = getComputedStyle(scope);
    function tok(name, fb) {
      return (css.getPropertyValue(name) || '').trim() || fb;
    }
    var GREEN = tok('--tk-green', '#8be3b0'),
      AMBER = tok('--tk-amber', '#ffd21f'),
      INK = tok('--tk-cyan', '#eaf1f7');

    function wave(w, h, fv, av, noise, color, dashed) {
      var cycles = 1 + fv * 4;
      var amp = (0.12 + av * 0.8) * h * 0.45;
      c2.beginPath();
      for (var x = 0; x <= w; x += 2) {
        var u = x / w;
        var y = h / 2 + Math.sin((u * cycles - time * 0.6) * Math.PI * 2) * amp;
        if (noise) y += noise * h * 0.1 * (Math.sin(u * 97 + time * 31) + Math.sin(u * 53 - time * 17)) * 0.5;
        if (x === 0) c2.moveTo(x, y);
        else c2.lineTo(x, y);
      }
      c2.strokeStyle = color;
      c2.lineWidth = dashed ? 2 : 3;
      c2.lineJoin = 'miter';
      c2.lineCap = 'butt';
      c2.setLineDash(dashed ? [8, 6] : []);
      c2.stroke();
    }

    ctx.loop(function (dt) {
      time += dt;
      var w = cv.clientWidth,
        h = cv.clientHeight;
      if (!w || !h) return;
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      var bw = Math.round(w * dpr),
        bh = Math.round(h * dpr);
      if (cv.width !== bw || cv.height !== bh) {
        cv.width = bw;
        cv.height = bh;
      }
      c2.setTransform(dpr, 0, 0, dpr, 0, 0);
      c2.clearRect(0, 0, w, h);

      // graticule: faint ruled grid plus a stronger centre axis, like drawing paper
      c2.setLineDash([]);
      c2.lineWidth = 1;
      c2.strokeStyle = 'rgba(234,241,247,0.14)';
      c2.beginPath();
      for (var gx = 1; gx < 10; gx++) {
        c2.moveTo((gx * w) / 10, 0);
        c2.lineTo((gx * w) / 10, h);
      }
      for (var gy = 1; gy < 6; gy++) {
        if (gy !== 3) {
          c2.moveTo(0, (gy * h) / 6);
          c2.lineTo(w, (gy * h) / 6);
        }
      }
      c2.stroke();
      c2.strokeStyle = 'rgba(234,241,247,0.35)';
      c2.beginPath();
      c2.moveTo(0, h / 2);
      c2.lineTo(w, h / 2);
      c2.stroke();

      var f = fS.get(),
        a = aS.get();
      var ef = Math.abs(f - tF),
        ea = Math.abs(a - tA);
      var ok = ef <= TOL && ea <= TOL;
      wave(w, h, tF, tA, 0, ok ? GREEN : INK, true);
      wave(w, h, f, a, Math.min(1, (ef + ea) * 2), ok ? GREEN : AMBER, false);

      if (ok && !wasOk) sfx('tick');
      wasOk = ok;
      hold = ok ? hold + dt : Math.max(0, hold - dt * 1.5);
      meterFill.style.width = (clamp(hold / HOLD, 0, 1) * 100).toFixed(1) + '%';
      scope.classList.toggle('tk-ok', ok);
      tag.textContent = ok ? 'Locking…' : ef <= TOL || ea <= TOL ? 'Partial' : 'No lock';

      if (hold >= HOLD && !ctx.isDone()) {
        fS.lock();
        aS.lock();
        tag.textContent = 'Signal locked';
        meterFill.style.width = '100%';
        ctx.complete();
        // keep drawing (no return false) so the locked wave stays animated
        // until the panel closes; the loop is cancelled on close.
      }
    });
  };

  /* ------------------------------------------------------------------ */
  /* 5. purge_coolant — hold to fill, release inside the green band      */
  /* ------------------------------------------------------------------ */
  BUILDERS.purge_coolant = function (ctx) {
    var RATE = 0.4,
      BAND = 0.13;
    ctx.hint('Hold to fill · release inside the yellow band');
    var wrap = el('div', 'tk-purge', ctx.body);
    var gauge = el('div', 'tk-gauge', wrap);
    var band = el('div', 'tk-gauge-band', gauge);
    var fill = el('div', 'tk-gauge-fill', gauge);
    for (var i = 1; i < 10; i++) el('span', 'tk-gauge-tick' + (i === 5 ? ' tk-major' : ''), gauge).style.bottom = i * 10 + '%';
    var side = el('div', 'tk-purge-side', wrap);
    var read = el('div', 'tk-readout tk-big', side, '0%');
    var btn = el('button', 'tk-purge-btn', side);
    btn.type = 'button';
    el('span', null, btn, 'Hold to purge');
    var msg = el('div', 'tk-purge-msg', side, 'Release in band');

    var lo = rand(0.4, 0.78);
    band.style.bottom = (lo * 100).toFixed(1) + '%';
    band.style.height = BAND * 100 + '%';

    var level = 0,
      holding = false,
      pid = null,
      draining = false,
      finished = false;
    function inBand() {
      return level >= lo && level <= lo + BAND;
    }

    function fail(text) {
      holding = false;
      draining = true;
      btn.classList.remove('tk-pressed');
      gauge.classList.add('tk-fail');
      msg.textContent = text;
      msg.classList.add('tk-bad');
      sfx('error');
      ctx.shake();
    }
    function press(id) {
      if (draining || finished || pid !== null || ctx.isDone()) return false;
      pid = id;
      holding = true;
      btn.classList.add('tk-pressed');
      msg.textContent = 'Purging…';
      msg.classList.remove('tk-bad');
      sfx('click');
      return true;
    }
    function release(id) {
      if (id !== pid) return;
      pid = null;
      btn.classList.remove('tk-pressed');
      if (!holding) return;
      holding = false;
      if (level < 0.03) {
        level = 0;
        msg.textContent = 'Release in band';
        return;
      } // just a tap
      if (inBand()) {
        finished = true;
        gauge.classList.add('tk-success');
        msg.textContent = 'Coolant purged';
        ctx.complete();
      } else {
        fail(level < lo ? 'Too low — reset' : 'Too high — reset');
      }
    }

    ctx.on(btn, 'pointerdown', function (e) {
      if (e.button > 0) return;
      e.preventDefault();
      if (press(e.pointerId)) capture(btn, e);
    });
    ctx.on(btn, 'pointerup', function (e) {
      release(e.pointerId);
    });
    ctx.on(btn, 'pointercancel', function (e) {
      release(e.pointerId);
    });
    ctx.on(btn, 'lostpointercapture', function (e) {
      release(e.pointerId);
    });
    ctx.on(btn, 'keydown', function (e) {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        press('key');
      }
    });
    ctx.on(btn, 'keyup', function (e) {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        release('key');
      }
    });
    ctx.on(btn, 'click', function (e) {
      e.preventDefault();
    });

    ctx.loop(function (dt) {
      if (holding) {
        level += RATE * dt;
        if (level >= 1) {
          level = 1;
          fail('Overpressure — reset');
        }
      } else if (draining) {
        level -= 1.6 * dt;
        if (level <= 0) {
          level = 0;
          draining = false;
          gauge.classList.remove('tk-fail');
          msg.textContent = 'Release in band';
          msg.classList.remove('tk-bad');
        }
      }
      fill.style.height = (level * 100).toFixed(2) + '%';
      gauge.classList.toggle('tk-inband', inBand() && !draining);
      read.textContent = Math.round(level * 100) + '%';
      if (finished) return false;
    });
  };

  /* ------------------------------------------------------------------ */
  /* 6. swap_fuses — tap each burnt fuse to pull & replace it            */
  /* ------------------------------------------------------------------ */
  BUILDERS.swap_fuses = function (ctx) {
    ctx.hint('Tap each burnt fuse to pull and replace it');
    var n = randInt(3, 4);
    var top = makeTopRow(ctx, 'Replaced 0/' + n, n);
    var grid = el('div', 'tk-fuses', ctx.body);
    var burntIdx = shuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, n);
    var fixedCount = 0;

    for (var i = 0; i < 8; i++) {
      (function (i) {
        var burnt = burntIdx.indexOf(i) >= 0;
        var b = el('button', 'tk-fuse' + (burnt ? ' tk-burnt' : ''), grid);
        b.type = 'button';
        b.setAttribute('aria-label', 'Fuse F' + (i + 1) + (burnt ? ', burnt' : ', OK'));
        var body = el('span', 'tk-fuse-body', b);
        el('span', 'tk-fuse-cap', body);
        var glass = el('span', 'tk-fuse-glass', body);
        var s = svgEl('svg', { viewBox: '0 0 20 60', preserveAspectRatio: 'none' }, glass);
        svgEl('polyline', { points: '10,0 10,10 5,16 15,24 5,32 15,40 5,46 10,50 10,60', class: 'tk-filament' }, s);
        svgEl('polyline', { points: '3,8 9,20 6,27 13,36 10,44 16,55', class: 'tk-crack' }, s);
        el('span', 'tk-fuse-cap', body);
        el('span', 'tk-fuse-tag', b, 'F' + (i + 1));
        var state = burnt ? 'burnt' : 'ok';

        onTap(ctx, b, function () {
          if (ctx.isDone()) return;
          if (state === 'burnt') {
            state = 'pulling';
            b.classList.add('tk-pulling');
            sfx('click');
            ctx.later(function () {
              b.classList.remove('tk-burnt', 'tk-pulling');
              b.classList.add('tk-fresh');
              b.setAttribute('aria-label', 'Fuse F' + (i + 1) + ', replaced');
              state = 'ok';
              fixedCount++;
              top.readout.textContent = 'Replaced ' + fixedCount + '/' + n;
              top.lights.set(fixedCount);
              if (fixedCount >= n) ctx.later(ctx.complete, 250);
              else sfx('tick');
            }, 380);
          } else if (state === 'ok') {
            restartAnim(b, 'tk-nudge'); // healthy fuse: just a wiggle
          }
        });
      })(i);
    }
  };

  /* ------------------------------------------------------------------ */
  /* 7. align_array — three vertical sliders onto their markers          */
  /* ------------------------------------------------------------------ */
  BUILDERS.align_array = function (ctx) {
    var TOL = 0.04,
      N = 3;
    ctx.hint('Slide each emitter onto its marker and let go');
    var top = makeTopRow(ctx, 'Aligned 0/' + N, N);
    var cols = el('div', 'tk-array', ctx.body);
    var lockedCount = 0;

    [0, 1, 2].forEach(function (i) {
      var col = el('div', 'tk-array-col', cols);
      el('span', 'tk-lamp', col);
      var t = rand(0.12, 0.88);
      var slider = makeSlider(ctx, col, {
        vertical: true,
        value: farFrom(t, 0.3, 0.04, 0.96),
        label: 'Emitter ' + (i + 1),
        onChange: function (v) {
          col.classList.toggle('tk-near', Math.abs(v - t) <= TOL);
        },
        onRelease: function (v) {
          if (Math.abs(v - t) > TOL) return;
          slider.set(t);
          slider.lock();
          col.classList.add('tk-locked');
          lockedCount++;
          top.readout.textContent = 'Aligned ' + lockedCount + '/' + N;
          top.lights.set(lockedCount);
          if (lockedCount >= N) ctx.complete();
          else sfx('click');
        },
      });
      var marker = el('span', 'tk-slider-target');
      marker.style.setProperty('--t', t.toFixed(4));
      slider.el.insertBefore(marker, slider.thumb);
      el('span', 'tk-array-tag', col, 'E' + (i + 1));
    });
  };

  /* ------------------------------------------------------------------ */
  /* 8. fix_lights — flip all breakers to ON                             */
  /* ------------------------------------------------------------------ */
  BUILDERS.fix_lights = function (ctx) {
    var N = 5;
    ctx.hint('Flip every breaker to on');
    var states;
    do {
      states = [];
      for (var k = 0; k < N; k++) states.push(Math.random() < 0.5);
    } while (
      states.filter(function (s) {
        return !s;
      }).length < 2
    );

    var top = makeTopRow(ctx, '', 0);
    var bank = el('div', 'tk-breakers', ctx.body);
    var cols = [];

    function onCount() {
      return states.filter(Boolean).length;
    }
    function render(i) {
      var c = cols[i];
      c.btn.classList.toggle('tk-on', states[i]);
      c.btn.setAttribute('aria-checked', String(states[i]));
      c.txt.textContent = states[i] ? 'On' : 'Off';
    }
    function renderCount() {
      top.readout.textContent = 'Circuits ' + onCount() + '/' + N;
    }

    for (var i = 0; i < N; i++) {
      (function (i) {
        var b = el('button', 'tk-breaker', bank);
        b.type = 'button';
        b.setAttribute('role', 'switch');
        b.setAttribute('aria-label', 'Breaker L' + (i + 1));
        var lamp = el('span', 'tk-lamp', b);
        var sw = el('span', 'tk-switch', b);
        el('span', 'tk-switch-lever', sw);
        var txt = el('span', 'tk-switch-txt', b);
        el('span', 'tk-array-tag', b, 'L' + (i + 1));
        cols.push({ btn: b, lamp: lamp, txt: txt });
        render(i);
        onTap(ctx, b, function () {
          if (ctx.isDone()) return;
          states[i] = !states[i];
          render(i);
          renderCount();
          restartAnim(lamp, 'tk-blink');
          if (onCount() === N) ctx.complete();
          else sfx('click');
        });
      })(i);
    }
    renderCount();
  };

  /* ------------------------------------------------------------------ */
  /* 9. stabilize_reactor — hold the hand scanner (server decides)       */
  /* ------------------------------------------------------------------ */
  BUILDERS.stabilize_reactor = function (ctx) {
    ctx.hint('Keep holding until both scanners are held');
    var status = el('div', 'tk-reactor-status', ctx.body, 'Core unstable · awaiting operators');
    status.setAttribute('aria-live', 'polite');
    ctx.ses.reactorStatusEl = status;

    var pad = el('div', 'tk-handpad', ctx.body);
    pad.tabIndex = 0;
    pad.setAttribute('role', 'button');
    pad.setAttribute('aria-pressed', 'false');
    pad.setAttribute('aria-label', 'Hand scanner, press and hold');
    el('span', 'tk-ring', pad);
    el('span', 'tk-ring tk-ring-2', pad);
    var s = svgEl('svg', { viewBox: '0 0 100 110', class: 'tk-hand' }, pad);
    // Simple stylised hand: four fingers + thumb, then the palm on top.
    svgEl('rect', { x: 27, y: 20, width: 11, height: 40, rx: 5.5 }, s);
    svgEl('rect', { x: 40, y: 10, width: 11, height: 46, rx: 5.5 }, s);
    svgEl('rect', { x: 53, y: 12, width: 11, height: 44, rx: 5.5 }, s);
    svgEl('rect', { x: 66, y: 22, width: 11, height: 38, rx: 5.5 }, s);
    svgEl('rect', { x: 10, y: 52, width: 11, height: 34, rx: 5.5, transform: 'rotate(-32 15.5 69)' }, s);
    // palm last so it covers the finger roots (the plate is filled, not see-through)
    svgEl('rect', { x: 26, y: 50, width: 52, height: 50, rx: 18 }, s);
    el('span', 'tk-handscan', pad);

    var state = el('div', 'tk-reactor-state', ctx.body, 'Place hand on scanner');
    var pointers = new Set(),
      keyHeld = false,
      holding = false;

    function update() {
      var now = pointers.size > 0 || keyHeld;
      if (now === holding) return;
      holding = now;
      pad.classList.toggle('tk-holding', now);
      pad.setAttribute('aria-pressed', String(now));
      state.classList.toggle('tk-active', now);
      state.textContent = now ? 'Holding — waiting for second operator' : 'Place hand on scanner';
      sfx(now ? 'click' : 'tick');
      safeCall(ctx.opts.onHoldChange, now);
    }
    ctx.on(pad, 'pointerdown', function (e) {
      if (e.button > 0) return;
      e.preventDefault();
      capture(pad, e);
      pointers.add(e.pointerId);
      update();
    });
    function up(e) {
      if (pointers.delete(e.pointerId)) update();
    }
    ctx.on(pad, 'pointerup', up);
    ctx.on(pad, 'pointercancel', up);
    ctx.on(pad, 'lostpointercapture', up);
    ctx.on(pad, 'keydown', function (e) {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        keyHeld = true;
        update();
      }
    });
    ctx.on(pad, 'keyup', function (e) {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        keyHeld = false;
        update();
      }
    });
    // Switching apps / tabs mid-hold must not leave the server thinking we hold.
    ctx.on(window, 'blur', function () {
      pointers.clear();
      keyHeld = false;
      update();
    });
    // Closing while held always reports a release.
    ctx.cleanup(function () {
      if (holding) {
        holding = false;
        safeCall(ctx.opts.onHoldChange, false);
      }
    });
  };

  /* ------------------------------------------------------------------ */
  /* Panel lifecycle                                                     */
  /* ------------------------------------------------------------------ */

  function complete(ses) {
    if (!ses.alive || ses.done) return;
    ses.done = true;
    ses.panel.classList.add('tk-is-done');
    var stamp = el('div', 'tk-stamp', ses.panel);
    el('span', null, stamp, 'Done');
    sfx('success');
    safeCall(ses.opts.onComplete);
    // onComplete may itself have closed or replaced the panel.
    if (ses.alive) {
      setTimeoutTracked(
        ses,
        function () {
          if (cur === ses) close();
        },
        650,
      );
    }
  }

  function setTimeoutTracked(ses, fn, ms) {
    var id = setTimeout(function () {
      ses.timers.delete(id);
      if (ses.alive) fn();
    }, ms);
    ses.timers.add(id);
  }

  function open(kind, opts) {
    if (!Object.prototype.hasOwnProperty.call(BUILDERS, kind)) {
      console.warn('[TaskUI] Unknown task kind: ' + kind);
      return false;
    }
    if (cur) close();
    opts = opts || {};

    var ses = {
      kind: kind,
      opts: opts,
      alive: true,
      done: false,
      cleanups: [],
      timers: new Set(),
      loops: new Set(),
      reactorStatusEl: null,
      prevFocus: document.activeElement,
    };

    // ----- DOM skeleton -----
    var overlay = el('div', 'tk-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    var panel = el('div', 'tk-panel', overlay);
    panel.tabIndex = -1;

    var head = el('div', 'tk-head', panel);
    var titles = el('div', 'tk-titles', head);
    var titleEl = el('div', 'tk-title', titles, opts.title || DEFAULT_TITLES[kind] || kind);
    titleEl.id = 'tk-title';
    overlay.setAttribute('aria-labelledby', 'tk-title');
    if (opts.location) el('div', 'tk-loc', titles, opts.location);
    var xBtn = el('button', 'tk-x', head);
    xBtn.type = 'button';
    xBtn.setAttribute('aria-label', 'Close task');
    xBtn.innerHTML = '<span aria-hidden="true">&times;</span>';

    var body = el('div', 'tk-body tk-k-' + kind, panel);
    var foot = el('div', 'tk-foot', panel);
    el('span', 'tk-led', foot);
    var hintEl = el('span', 'tk-hint', foot);

    ses.root = overlay;
    ses.panel = panel;
    ses.body = body;
    ses.hintEl = hintEl;

    var ctx = makeCtx(ses);
    cur = ses;
    document.body.appendChild(overlay);

    // ----- global close handlers -----
    ctx.on(xBtn, 'click', function () {
      close();
    });
    var downOnBackdrop = false;
    ctx.on(overlay, 'pointerdown', function (e) {
      downOnBackdrop = e.target === overlay;
    });
    ctx.on(overlay, 'click', function (e) {
      if (e.target === overlay && downOnBackdrop) close();
      downOnBackdrop = false;
    });
    ctx.on(document, 'keydown', function (e) {
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        close();
      }
    });
    ctx.on(overlay, 'contextmenu', function (e) {
      e.preventDefault();
    }); // long-press menus on touch

    try {
      BUILDERS[kind](ctx);
    } catch (err) {
      close();
      throw err;
    }
    try {
      panel.focus({ preventScroll: true });
    } catch (_) {
      panel.focus();
    }
    return true;
  }

  function close() {
    var ses = cur;
    if (!ses) return false;
    cur = null;
    ses.alive = false;
    ses.loops.forEach(function (h) {
      cancelAnimationFrame(h.id);
    });
    ses.loops.clear();
    ses.timers.forEach(function (id) {
      clearTimeout(id);
    });
    ses.timers.clear();
    // Run cleanups newest-first (they may report state, e.g. hold released).
    for (var i = ses.cleanups.length - 1; i >= 0; i--) {
      try {
        ses.cleanups[i]();
      } catch (e) {
        console.error('[TaskUI] cleanup error:', e);
      }
    }
    ses.cleanups.length = 0;
    if (ses.root && ses.root.parentNode) ses.root.parentNode.removeChild(ses.root);
    ses.reactorStatusEl = null;
    var pf = ses.prevFocus;
    if (pf && pf !== document.body && typeof pf.focus === 'function' && document.contains(pf)) {
      try {
        pf.focus({ preventScroll: true });
      } catch (_) {
        /* ignore */
      }
    }
    safeCall(ses.opts.onClose);
    return true;
  }

  function setReactorStatus(text) {
    if (!cur || !cur.reactorStatusEl) return false;
    cur.reactorStatusEl.textContent = text == null ? '' : String(text);
    return true;
  }

  window.TaskUI = {
    open: open,
    close: close,
    isOpen: function () {
      return cur !== null;
    },
    kinds: Object.keys(BUILDERS),
    setReactorStatus: setReactorStatus,
    currentKind: function () {
      return cur ? cur.kind : null;
    },
  };
})();
