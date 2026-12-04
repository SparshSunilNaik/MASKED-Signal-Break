// Procedural sound for a failing relay station — WebAudio only, no audio files.
//
// Everything is built from a few primitives: noise bursts (relay contacts,
// air, arcs), damped sine partials (metal, bells), detuned saws through a
// soft clipper (klaxons, buzzers, transformer hum) and slow pads (stingers).
//
// Public API:
//   SFX.play(name)      one-shot effect (see SOUNDS below)
//   SFX.setHum(on)      fade the station ambience in/out
//   SFX.setRoom(id)     tint the ambience for a room id, or null for corridors
//   SFX.setMuted(bool)  persisted mute
//   SFX.muted           current mute state
(function () {
  const MASTER = 0.5;
  const AMB_LEVEL = 0.7; // ambience sits well under effects
  const ROOMS = ['engine', 'signal', 'comms', 'reactor', 'command', 'medbay', 'power', 'hydro', 'cargo', 'quarters'];

  let ac = null; // AudioContext
  let master = null; // final volume (mute)
  let sfxBus = null; // one-shot effects
  let ambBus = null; // station ambience (fades with setHum)
  let muted = false;
  let whiteBuf = null; // 2 s of white noise, looped with random offsets
  let brownBuf = null; // 2 s of brown noise for rumbles
  let crackleBuf = null; // sparse impulses over hiss: the texture of an arc
  let softClip = null; // tanh waveshaper curve
  try {
    muted = localStorage.getItem('sb-muted') === '1';
  } catch (e) {
    /* storage unavailable */
  }

  // ---------------------------------------------------------------------------
  // Setup
  // ---------------------------------------------------------------------------

  function ensure() {
    if (ac) return ac;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      ac = new Ctor();
      master = ac.createGain();
      master.gain.value = muted ? 0 : MASTER;
      // A gentle compressor keeps stacked alarms + arcs from clipping.
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.25;
      comp.connect(master);
      master.connect(ac.destination);
      sfxBus = ac.createGain();
      sfxBus.connect(comp);
      ambBus = ac.createGain();
      ambBus.gain.value = 0;
      ambBus.connect(comp);
      buildBuffers();
    } catch (e) {
      ac = null;
      return null;
    }
    return ac;
  }

  function buildBuffers() {
    const len = Math.ceil(ac.sampleRate * 2);
    whiteBuf = ac.createBuffer(1, len, ac.sampleRate);
    brownBuf = ac.createBuffer(1, len, ac.sampleRate);
    crackleBuf = ac.createBuffer(1, len, ac.sampleRate);
    const w = whiteBuf.getChannelData(0);
    const b = brownBuf.getChannelData(0);
    const c = crackleBuf.getChannelData(0);
    let last = 0;
    let pop = 0;
    for (let i = 0; i < len; i++) {
      const r = Math.random() * 2 - 1;
      w[i] = r;
      last = (last + 0.02 * r) / 1.02;
      b[i] = last * 3.5;
      // Crackle: a bed of hiss plus random sharp pops that decay in ~1 ms.
      if (Math.random() < 0.004) pop = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5);
      pop *= 0.93;
      c[i] = r * 0.28 + pop;
    }
    softClip = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      softClip[i] = Math.tanh(x * 3) / Math.tanh(3);
    }
  }

  // Browsers only allow audio after a user gesture.
  ['pointerdown', 'keydown', 'touchstart'].forEach(evt =>
    window.addEventListener(
      evt,
      () => {
        const a = ensure();
        if (a && a.state === 'suspended') a.resume().catch(() => {});
      },
      { passive: true },
    ),
  );

  // ---------------------------------------------------------------------------
  // Primitives. All envelopes start from 0 and ramp, so nothing pops.
  // ---------------------------------------------------------------------------

  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  /** Attack to `peak`, then exponential decay to silence over `decay` seconds. */
  function env(param, t, peak, attack, decay) {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    param.linearRampToValueAtTime(0, t + attack + decay + 0.02);
  }

  /** Smoothly move a live parameter to `value` (time constant `tc`). */
  function glide(param, value, tc) {
    const t = ac.currentTime;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
    else {
      param.cancelScheduledValues(t);
      param.setValueAtTime(param.value, t);
    }
    param.setTargetAtTime(value, t, tc);
  }

  function gainTo(dest, value = 0) {
    const g = ac.createGain();
    g.gain.value = value;
    g.connect(dest);
    return g;
  }

  function filter(type, freq, q, dest) {
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    if (dest) f.connect(dest);
    return f;
  }

  function shaper(dest) {
    const s = ac.createWaveShaper();
    s.curve = softClip;
    s.connect(dest);
    return s;
  }

  /** Looping noise source starting at a random point in the buffer. */
  function noiseSrc(buf, t, dur, dest) {
    const s = ac.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.connect(dest);
    s.start(t, Math.random() * (buf.duration - 0.1));
    s.stop(t + dur + 0.05);
    return s;
  }

  function osc(type, freq, t, dur, dest) {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  /** Filtered noise burst with an attack/decay envelope. */
  function burst(
    t,
    { dur = 0.1, vol = 0.1, type = 'bandpass', freq = 1000, to = null, q = 1, attack = 0.002, buf = whiteBuf, dest = sfxBus },
  ) {
    const g = gainTo(dest);
    const f = filter(type, freq, q, g);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + attack + dur);
    noiseSrc(buf, t, attack + dur, f);
    env(g.gain, t, vol, attack, dur);
  }

  /** Damped sine partial (metal ring, bell, thump). Optional pitch glide. */
  function partial(t, { freq, to = null, dur = 0.2, vol = 0.1, attack = 0.002, type = 'sine', dest = sfxBus }) {
    const g = gainTo(dest);
    const o = osc(type, freq, t, attack + dur, g);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + attack + dur);
    env(g.gain, t, vol, attack, dur);
  }

  /** A relay or switch contact: a tiny bright snap plus a little body resonance. */
  function snap(t, vol, bright = 3200, body = 0, dest = sfxBus) {
    burst(t, { dur: 0.006, vol, type: 'bandpass', freq: bright * rand(0.9, 1.1), q: 2.5, attack: 0.0005, dest });
    burst(t, { dur: 0.012, vol: vol * 0.5, type: 'highpass', freq: 5000, q: 0.7, attack: 0.0005, dest });
    if (body) partial(t, { freq: body * rand(0.95, 1.05), dur: 0.03, vol: vol * 0.6, attack: 0.001, dest });
  }

  /** A heavier relay: contact closes, armature bounces once, coil thunks. */
  function clunk(t, vol, dest = sfxBus) {
    snap(t, vol, 2200, 140, dest);
    snap(t + rand(0.006, 0.011), vol * 0.45, 2600, 0, dest);
    burst(t, { dur: 0.06, vol: vol * 0.5, type: 'lowpass', freq: 400, q: 1.5, attack: 0.001, dest });
  }

  /** Struck metal: a few inharmonic partials, each decaying at its own rate. */
  function metal(t, base, vol, decay, dest = sfxBus) {
    [
      [1, 1],
      [2.41, 0.55],
      [3.93, 0.35],
      [5.8, 0.2],
    ].forEach(([r, a], i) => {
      partial(t, { freq: base * r * rand(0.99, 1.01), dur: decay / (1 + i * 0.6), vol: vol * a, attack: 0.001, dest });
    });
    burst(t, { dur: 0.015, vol: vol * 0.6, type: 'bandpass', freq: base * 6, q: 1, attack: 0.0005, dest });
  }

  /**
   * Electrical arc: sputtering crackle gated into random bursts and gaps,
   * a mains buzz underneath, and a hard transient at strike.
   */
  function arc(t0, { dur = 0.6, vol = 0.4, bright = 7000, gapMax = 0.04, buzz = 0.15, hit = 0.5, dest = sfxBus }) {
    // Strike: a broadband crack and a low thump of the discharge.
    burst(t0, { dur: 0.03, vol: hit, type: 'highpass', freq: 900, q: 0.5, attack: 0.0006, buf: crackleBuf, dest });
    partial(t0, { freq: 150, to: 45, dur: 0.12, vol: hit * 0.7, attack: 0.001, dest });

    // Crackle: one noise source, gate automated with random bursts.
    const g = gainTo(dest);
    const lp = filter('lowpass', bright, 0.8, g);
    const hp = filter('highpass', 500, 0.7, lp);
    noiseSrc(crackleBuf, t0, dur + 0.1, hp);
    g.gain.setValueAtTime(0, t0);
    let t = t0 + 0.01;
    while (t < t0 + dur) {
      const fade = 1 - ((t - t0) / dur) * 0.65;
      const len = rand(0.004, 0.04);
      lp.frequency.setValueAtTime(bright * rand(0.45, 1), t);
      g.gain.setTargetAtTime(vol * fade * rand(0.3, 1), t, 0.0008);
      g.gain.setTargetAtTime(0, t + len, 0.003);
      // Mostly short gaps, sometimes a longer dropout as the arc re-strikes.
      t += len + (Math.random() < 0.15 ? rand(0.04, 0.1) : rand(0.002, gapMax));
    }
    g.gain.setTargetAtTime(0, t0 + dur, 0.01);

    // 50 Hz buzz: saw through a soft clipper, swells in, dies with the arc.
    if (buzz > 0) {
      const bg = gainTo(dest);
      const blp = filter('lowpass', 1400, 0.7, bg);
      const sh = shaper(blp);
      const o = osc('sawtooth', 50, t0, dur + 0.25, sh);
      o.frequency.linearRampToValueAtTime(47, t0 + dur + 0.2); // sags as it fails
      bg.gain.setValueAtTime(0, t0);
      bg.gain.linearRampToValueAtTime(buzz, t0 + 0.02);
      bg.gain.setTargetAtTime(buzz * 0.7, t0 + 0.05, 0.1);
      bg.gain.setTargetAtTime(0, t0 + dur, 0.05);
    }
  }

  /** Electric alarm bell: a hammer striking ~18 times a second, ringing out at the end. */
  function bell(t0, dur, vol, base = 720, dest = sfxBus) {
    const g = gainTo(dest);
    [
      [1, 1],
      [2.76, 0.45],
      [5.4, 0.22],
    ].forEach(([r, a]) => {
      const pg = gainTo(g, a);
      osc('sine', base * r, t0, dur + 0.8, pg);
    });
    const p = g.gain;
    p.setValueAtTime(0, t0);
    for (let t = t0; t < t0 + dur; t += 1 / 18) {
      p.setTargetAtTime(vol, t, 0.0015);
      p.setTargetAtTime(vol * 0.35, t + 0.006, 0.02);
    }
    p.setTargetAtTime(0, t0 + dur, 0.16); // free ring-out
    // Hammer rattle on the gong.
    burst(t0, { dur, vol: vol * 0.12, type: 'bandpass', freq: base * 4, q: 3, attack: 0.01, dest });
  }

  /** Klaxon horn: detuned saws, clipped, through a horn-shaped band. */
  function klaxon(t0, { dur = 0.7, vol = 0.12, from = 170, to = 210, spin = 0.15, band = 800, dest = sfxBus }) {
    const g = gainTo(dest);
    const lp = filter('lowpass', 2800, 0.7, g);
    const bp = filter('bandpass', band, 1.4, lp);
    const sh = shaper(bp);
    [1, 1.012, 0.5].forEach((m, i) => {
      const o = osc(i === 2 ? 'square' : 'sawtooth', from * m, t0, dur + 0.15, sh);
      o.frequency.exponentialRampToValueAtTime(to * m, t0 + spin);
    });
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.04);
    g.gain.setValueAtTime(vol, t0 + dur - 0.08);
    g.gain.linearRampToValueAtTime(0, t0 + dur);
  }

  /** Slow pad chord for stingers: detuned triangles under a lowpass. */
  function pad(t0, freqs, { dur = 2, vol = 0.08, attack = 0.3, cutoff = 1600, closeTo = null, sag = 0, type = 'triangle', dest = sfxBus }) {
    const g = gainTo(dest);
    const lp = filter('lowpass', cutoff, 0.6, g);
    if (closeTo) lp.frequency.exponentialRampToValueAtTime(closeTo, t0 + dur);
    freqs.forEach(f => {
      [-4, 4].forEach(cents => {
        const o = osc(type, f, t0, dur + 0.1, lp);
        o.detune.setValueAtTime(cents, t0);
        if (sag) o.detune.linearRampToValueAtTime(cents + sag, t0 + dur);
      });
    });
    const per = vol / Math.sqrt(freqs.length * 2);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(per, t0 + attack);
    g.gain.setTargetAtTime(0, t0 + attack + 0.1, (dur - attack) / 6);
  }

  /** Short buzzer for "rejected": a rough low saw gated on and off. */
  function buzzer(t0, len, vol) {
    const g = gainTo(sfxBus);
    const lp = filter('lowpass', 900, 0.8, g);
    const sh = shaper(lp);
    osc('sawtooth', 118, t0, len + 0.05, sh);
    osc('square', 59, t0, len + 0.05, sh);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    g.gain.setValueAtTime(vol, t0 + len - 0.015);
    g.gain.linearRampToValueAtTime(0, t0 + len);
  }

  // ---------------------------------------------------------------------------
  // Sounds
  // ---------------------------------------------------------------------------

  const SOUNDS = {
    // UI: a toggle switch / relay contact.
    click: t => {
      snap(t, 0.24, 2800, 180);
      snap(t + rand(0.007, 0.012), 0.08, 3400);
    },
    // Hover: the faintest contact tick.
    hover: t => snap(t, 0.06, 4200),
    // Typewriter / dial detent: called rapidly, so one tiny snap.
    tick: t => snap(t, 0.13, rand(3800, 4600)),
    // Rejected: two short bursts of a rough panel buzzer.
    error: t => {
      buzzer(t, 0.11, 0.09);
      buzzer(t + 0.15, 0.17, 0.09);
    },
    // Task complete: relay latches, then a soft two-partial status chime.
    success: t => {
      clunk(t, 0.12);
      partial(t + 0.05, { freq: 659, dur: 0.6, vol: 0.06, attack: 0.004 });
      partial(t + 0.05, { freq: 1318, dur: 0.3, vol: 0.02, attack: 0.004 });
      partial(t + 0.17, { freq: 988, dur: 0.8, vol: 0.06, attack: 0.004 });
      partial(t + 0.17, { freq: 1976, dur: 0.35, vol: 0.015, attack: 0.004 });
    },
    // Someone joined: breaker clunk and a rising indicator tone.
    join: t => {
      clunk(t, 0.16);
      partial(t + 0.03, { freq: 330, to: 660, dur: 0.25, vol: 0.08, attack: 0.02 });
    },
    // Match start: bank of relays cascade, generator spins up under an open-fifth pad.
    start: t => {
      for (let i = 0; i < 6; i++) clunk(t + 0.45 * (1 - Math.pow(0.75, i)) * 2, 0.07 + i * 0.01);
      const g = gainTo(sfxBus);
      const lp = filter('lowpass', 90, 1.2, g);
      lp.frequency.exponentialRampToValueAtTime(900, t + 1.3);
      const o = osc('sawtooth', 30, t, 2.2, lp);
      o.frequency.exponentialRampToValueAtTime(55, t + 1.3);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.12, t + 1.1);
      g.gain.setTargetAtTime(0, t + 1.4, 0.15);
      burst(t + 0.2, { dur: 1.3, vol: 0.05, type: 'bandpass', freq: 300, to: 2400, q: 0.7, attack: 0.9 });
      pad(t + 0.6, [55, 82.4, 110, 164.8], { dur: 1.7, vol: 0.13, attack: 0.5, cutoff: 1200 });
    },
    // Private reveal (you are Corrupted / your repair hurt someone): sub drone, dark minor colour.
    reveal: t => {
      pad(t, [36.7, 55, 73.4], { dur: 2.2, vol: 0.22, attack: 0.25, cutoff: 500, type: 'sine' });
      pad(t + 0.3, [174.6, 220], { dur: 1.8, vol: 0.04, attack: 0.6, cutoff: 900 });
      burst(t, { dur: 1.2, vol: 0.08, type: 'lowpass', freq: 400, to: 70, q: 1, attack: 0.15, buf: brownBuf });
    },
    // You were shocked: the signature full-strength arc through your suit.
    zap: t => arc(t, { dur: rand(0.6, 0.8), vol: 0.5, bright: 8000, gapMax: 0.025, buzz: 0.2, hit: 0.6 }),
    // Someone near you was shocked: shorter, sparser, muffled by distance.
    zapFar: t => arc(t + 0.02, { dur: rand(0.32, 0.48), vol: 0.16, bright: 2600, gapMax: 0.06, buzz: 0.05, hit: 0.14 }),
    // (Corrupted-side discharge) a quick heavy arc.
    kill: t => arc(t, { dur: 0.3, vol: 0.35, bright: 5000, gapMax: 0.02, buzz: 0.12, hit: 0.5 }),
    // You died: a long arc, then your suit powers down.
    killed: t => {
      arc(t, { dur: 0.9, vol: 0.45, bright: 7000, gapMax: 0.03, buzz: 0.18, hit: 0.6 });
      const g = gainTo(sfxBus);
      const lp = filter('lowpass', 2400, 1, g);
      lp.frequency.exponentialRampToValueAtTime(120, t + 1.6);
      const o = osc('sawtooth', 240, t + 0.2, 1.5, lp);
      o.frequency.exponentialRampToValueAtTime(28, t + 1.7);
      env(g.gain, t + 0.2, 0.1, 0.05, 1.4);
      partial(t + 1.5, { freq: 70, to: 40, dur: 0.4, vol: 0.15, attack: 0.003 });
    },
    // Emergency meeting: the station's alarm bell, two rings.
    meeting: t => {
      bell(t, 0.9, 0.1, 720);
      bell(t + 1.15, 0.6, 0.08, 720);
    },
    // Body reported: a harsh two-blast klaxon over a short bell.
    body: t => {
      klaxon(t, { dur: 0.5, vol: 0.13, from: 150, to: 230, spin: 0.08, band: 950 });
      klaxon(t + 0.6, { dur: 0.7, vol: 0.13, from: 150, to: 230, spin: 0.08, band: 950 });
      bell(t + 0.05, 1.1, 0.04, 860);
    },
    // Your vote locks in: firm latch with a coil thunk.
    vote: t => {
      clunk(t, 0.22);
      partial(t, { freq: 110, to: 80, dur: 0.06, vol: 0.12 });
    },
    // Someone else voted: a distant, softer relay.
    voteOther: t => snap(t, 0.1, 1800, 120),
    // Airlock: heavy latch, pressure screams out, a dull thud in the dark.
    eject: t => {
      metal(t, 95, 0.14, 0.6);
      clunk(t, 0.18);
      burst(t + 0.08, { dur: 1.9, vol: 0.2, type: 'bandpass', freq: 2600, to: 350, q: 0.6, attack: 0.25 });
      burst(t + 0.08, { dur: 2.2, vol: 0.18, type: 'lowpass', freq: 300, to: 60, q: 0.7, attack: 0.3, buf: brownBuf });
      partial(t + 0.1, { freq: 70, to: 25, dur: 2.2, vol: 0.12, attack: 0.2 });
    },
    // Sabotage triggered: two rising siren whoops while the power sags.
    sabotage: t => {
      klaxon(t, { dur: 0.55, vol: 0.12, from: 140, to: 330, spin: 0.45, band: 900 });
      klaxon(t + 0.62, { dur: 0.55, vol: 0.12, from: 140, to: 330, spin: 0.45, band: 900 });
      partial(t, { freq: 100, to: 60, dur: 0.8, vol: 0.08, type: 'sawtooth', attack: 0.02 });
      clunk(t, 0.12);
    },
    // Reactor meltdown, repeats every ~1.2 s: one deep horn blast.
    alarm: t => klaxon(t, { dur: 0.7, vol: 0.1, from: 160, to: 205, spin: 0.12, band: 700 }),
    // Sabotage cleared: breaker resets and the circuit whines back up.
    fixed: t => {
      clunk(t, 0.14);
      partial(t + 0.02, { freq: 160, to: 560, dur: 0.45, vol: 0.05, type: 'triangle', attack: 0.08 });
      partial(t + 0.3, { freq: 880, dur: 0.7, vol: 0.05, attack: 0.004 });
      partial(t + 0.3, { freq: 1320, dur: 0.5, vol: 0.025, attack: 0.004 });
    },
    // Conduit hatch: metal lid clanks, a puff of air through the duct.
    vent: t => {
      metal(t, rand(210, 240), 0.13, 0.25);
      burst(t, { dur: 0.35, vol: 0.28, type: 'lowpass', freq: 1200, to: 180, q: 0.8, attack: 0.01 });
    },
    // Crew wins: a warm sustained major chord with a soft bell on top.
    victory: t => {
      pad(t, [73.4, 110, 146.8, 185, 220], { dur: 2.6, vol: 0.16, attack: 0.35, cutoff: 1800 });
      partial(t + 0.35, { freq: 740, dur: 1.6, vol: 0.035, attack: 0.01 });
      partial(t + 0.35, { freq: 1480, dur: 0.8, vol: 0.01, attack: 0.01 });
    },
    // Crew loses: a minor chord that sags and darkens as the station dies.
    defeat: t => {
      pad(t, [73.4, 110, 146.8, 174.6], { dur: 2.6, vol: 0.15, attack: 0.15, cutoff: 1100, closeTo: 150, sag: -70, type: 'sawtooth' });
      partial(t + 0.2, { freq: 220, to: 40, dur: 2.2, vol: 0.04, type: 'sawtooth', attack: 0.1 });
    },
    // Footstep on a metal grate: muffled thud plus a faint grate rattle.
    step: t => {
      burst(t, { dur: rand(0.04, 0.06), vol: rand(0.22, 0.3), type: 'lowpass', freq: rand(380, 520), q: 1.2, attack: 0.002 });
      partial(t, { freq: rand(85, 110), to: 60, dur: 0.05, vol: rand(0.03, 0.045), attack: 0.002 });
      burst(t + 0.004, { dur: 0.05, vol: rand(0.04, 0.06), type: 'bandpass', freq: rand(1500, 2300), q: 9, attack: 0.001 });
    },
  };

  function play(name) {
    const fn = SOUNDS[name];
    if (!fn) return;
    const a = ensure();
    if (!a || muted || a.state === 'closed') return;
    try {
      fn(a.currentTime + 0.005);
    } catch (e) {
      /* ignore audio glitches */
    }
  }

  // ---------------------------------------------------------------------------
  // Station ambience: mains hum, per-room tint, occasional distant events.
  // A fixed set of nodes is built once per setHum(true); setRoom only glides
  // their parameters, so it costs nothing per frame.
  // ---------------------------------------------------------------------------

  // Per-room levels. rumble/hiss: [gain, freq(, q)]; throb: [gain, depth, rate, freq].
  const ROOM_MIX = {
    corridor: { hum: 1.0, rumble: [0.02, 120], hiss: [0.004, 2500, 0.7], throb: [0, 0, 1, 40], buzz: 0, echo: 0.3 },
    engine: { hum: 1.0, rumble: [0.07, 170], hiss: [0.007, 1100, 0.5], throb: [0.012, 0.008, 4.6, 46], buzz: 0.003, echo: 0.3 },
    reactor: { hum: 1.1, rumble: [0.05, 90], hiss: [0.004, 1800, 0.7], throb: [0.024, 0.02, 0.9, 36], buzz: 0.004, echo: 0.3 },
    power: { hum: 1.4, rumble: [0.02, 120], hiss: [0.004, 2500, 0.7], throb: [0, 0, 1, 40], buzz: 0.018, echo: 0.25 },
    comms: { hum: 0.9, rumble: [0.015, 120], hiss: [0.012, 3000, 1.2], throb: [0, 0, 1, 40], buzz: 0.002, echo: 0.25 },
    signal: { hum: 0.9, rumble: [0.015, 120], hiss: [0.012, 4000, 1.4], throb: [0, 0, 1, 40], buzz: 0.002, echo: 0.3 },
    medbay: { hum: 0.7, rumble: [0.01, 110], hiss: [0.003, 3000, 0.7], throb: [0, 0, 1, 40], buzz: 0, echo: 0.2 },
    hydro: { hum: 0.8, rumble: [0.015, 110], hiss: [0.016, 1600, 0.35], throb: [0, 0, 1, 40], buzz: 0, echo: 0.3 },
    cargo: { hum: 0.8, rumble: [0.05, 70], hiss: [0.003, 900, 0.7], throb: [0, 0, 1, 40], buzz: 0, echo: 0.55 },
    command: { hum: 0.6, rumble: [0.012, 110], hiss: [0.002, 2500, 0.7], throb: [0, 0, 1, 40], buzz: 0, echo: 0.2 },
    quarters: { hum: 0.5, rumble: [0.022, 95], hiss: [0.002, 1200, 0.7], throb: [0, 0, 1, 40], buzz: 0, echo: 0.15 },
  };

  let humOn = false;
  let amb = null; // live ambience nodes
  let ambTimer = null; // event scheduler interval
  let teardownTimer = null;
  let room = null; // current room id (null = corridor)
  let roomSince = 0; // ac time the room last changed (fades room events in)
  let nextEventAt = 0;
  let nextRoomEventAt = 0;

  function buildAmbience() {
    const t = ac.currentTime;
    const n = { sources: [], outs: [] };
    const start = node => {
      node.start(t);
      n.sources.push(node);
      return node;
    };

    // Mains hum: 50 Hz + 100 Hz sines and a dull saw, breathing slowly.
    n.humG = gainTo(ambBus, 1);
    const humLp = filter('lowpass', 260, 0.7);
    [
      ['sine', 50, 0.022],
      ['sine', 100, 0.012],
      ['sawtooth', 50, 0.006],
    ].forEach(([type, f, v]) => {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = gainTo(type === 'sawtooth' ? humLp : n.humG, v);
      o.connect(g);
      start(o);
    });
    humLp.connect(n.humG);
    const wob = ac.createOscillator();
    wob.frequency.value = 0.17;
    const wobG = gainTo(n.humG.gain, 0.08);
    wob.connect(wobG);
    start(wob);

    // Rumble: looping brown noise under a lowpass.
    n.rumbleG = gainTo(ambBus);
    n.rumbleF = filter('lowpass', 120, 0.7, n.rumbleG);
    const rs = ac.createBufferSource();
    rs.buffer = brownBuf;
    rs.loop = true;
    rs.connect(n.rumbleF);
    start(rs);

    // Hiss: looping white noise through a band (air, static, water).
    n.hissG = gainTo(ambBus);
    n.hissF = filter('bandpass', 2500, 0.7, n.hissG);
    const hs = ac.createBufferSource();
    hs.buffer = whiteBuf;
    hs.loop = true;
    hs.connect(n.hissF);
    start(hs);

    // Throb: a low sine whose level is pulsed by an LFO (reactor, engine).
    n.throbG = gainTo(ambBus);
    n.throbO = ac.createOscillator();
    n.throbO.frequency.value = 40;
    n.throbO.connect(n.throbG);
    start(n.throbO);
    n.throbL = ac.createOscillator();
    n.throbL.frequency.value = 1;
    n.throbDepth = gainTo(n.throbG.gain);
    n.throbL.connect(n.throbDepth);
    start(n.throbL);

    // Transformer buzz: clipped 100 Hz saw through a mid band.
    n.buzzG = gainTo(ambBus);
    const bbp = filter('bandpass', 420, 1.5, n.buzzG);
    const bsh = shaper(bbp);
    const bo = ac.createOscillator();
    bo.type = 'sawtooth';
    bo.frequency.value = 100;
    bo.connect(bsh);
    start(bo);

    // Distant events go through a dull filter and a metallic corridor echo.
    n.evt = ac.createGain();
    const evLp = filter('lowpass', 2200, 0.7, ambBus);
    n.evt.connect(evLp);
    const delay = ac.createDelay(1);
    delay.delayTime.value = 0.13;
    n.echoFb = gainTo(delay, 0.3);
    const echoLp = filter('lowpass', 1400, 0.7, n.echoFb);
    delay.connect(echoLp);
    const wet = gainTo(ambBus, 0.6);
    delay.connect(wet);
    n.evt.connect(delay);

    n.outs = [n.humG, n.rumbleG, n.hissG, n.throbG, n.buzzG, evLp, wet];
    amb = n;
    applyRoom(0.001);
  }

  function teardownAmbience() {
    if (!amb) return;
    amb.sources.forEach(s => {
      try {
        s.stop();
      } catch (e) {
        /* already stopped */
      }
    });
    amb.outs.forEach(o => {
      try {
        o.disconnect();
      } catch (e) {
        /* ignore */
      }
    });
    amb = null;
  }

  /** Glide every room-dependent parameter to the current room's mix. */
  function applyRoom(tc) {
    if (!amb) return;
    const m = ROOM_MIX[room || 'corridor'];
    glide(amb.humG.gain, m.hum, tc);
    glide(amb.rumbleG.gain, m.rumble[0], tc);
    glide(amb.rumbleF.frequency, m.rumble[1], tc);
    glide(amb.hissG.gain, m.hiss[0], tc);
    glide(amb.hissF.frequency, m.hiss[1], tc);
    glide(amb.hissF.Q, m.hiss[2], tc);
    glide(amb.throbG.gain, m.throb[0], tc);
    glide(amb.throbDepth.gain, m.throb[1], tc);
    glide(amb.throbL.frequency, m.throb[2], tc);
    glide(amb.throbO.frequency, m.throb[3], tc);
    glide(amb.buzzG.gain, m.buzz, tc);
    glide(amb.echoFb.gain, m.echo, tc);
  }

  // Distant one-shots, all routed to the quiet, echoing event bus.
  const AMB_EVENTS = {
    relay: (t, d) => clunk(t, 0.05, d),
    knock: (t, d) => {
      const base = rand(120, 200);
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) metal(t + i * rand(0.12, 0.2), base, 0.04, 0.18, d);
    },
    crackle: (t, d) => arc(t, { dur: rand(0.1, 0.25), vol: 0.035, bright: 3000, gapMax: 0.05, buzz: 0, hit: 0.02, dest: d }),
    creak: (t, d) => partial(t, { freq: rand(60, 90), to: rand(45, 70), dur: 0.9, vol: 0.03, type: 'sawtooth', attack: 0.3, dest: d }),
  };

  function scheduleAmbience() {
    if (!amb || !humOn || muted || ac.state !== 'running') return;
    const now = ac.currentTime;
    const ahead = now + 0.6;
    // Generic station events every few seconds.
    if (nextEventAt < now) nextEventAt = now + rand(1, 3);
    if (nextEventAt < ahead) {
      const keys = Object.keys(AMB_EVENTS);
      let pick = keys[Math.floor(Math.random() * keys.length)];
      if (room === 'power' && Math.random() < 0.5) pick = 'crackle';
      AMB_EVENTS[pick](nextEventAt, amb.evt);
      nextEventAt += rand(3, 8);
    }
    // Room-specific details, faded in over ~1 s after entering.
    if (nextRoomEventAt < now) nextRoomEventAt = now + 0.3;
    if (nextRoomEventAt < ahead) {
      const t = nextRoomEventAt;
      const k = Math.min(1, Math.max(0, (t - roomSince) / 1));
      let gap = 1;
      if (k > 0) {
        if (room === 'medbay') {
          // Vital-signs monitor.
          partial(t, { freq: 980, dur: 0.08, vol: 0.012 * k, attack: 0.004, dest: ambBus });
          gap = 1.5;
        } else if (room === 'comms' || room === 'signal') {
          // Radio static chatter, sometimes with a faint carrier whistle.
          arc(t, {
            dur: rand(0.2, 0.6),
            vol: 0.012 * k,
            bright: room === 'signal' ? 5000 : 3500,
            gapMax: 0.03,
            buzz: 0,
            hit: 0.002,
            dest: ambBus,
          });
          if (Math.random() < 0.3) partial(t, { freq: rand(1400, 2200), dur: 0.4, vol: 0.003 * k, attack: 0.1, dest: ambBus });
          gap = rand(1.5, 4);
        } else if (room === 'hydro') {
          // Water drip: a fast upward plink.
          partial(t, { freq: rand(700, 1000), to: rand(1500, 2000), dur: 0.05, vol: 0.012 * k, attack: 0.002, dest: amb.evt });
          gap = rand(1.2, 3.5);
        } else if (room === 'engine' && Math.random() < 0.4) {
          metal(t, rand(80, 110), 0.025 * k, 0.3, amb.evt);
          gap = rand(2, 4);
        }
      }
      nextRoomEventAt = t + gap;
    }
  }

  /** Fade the station ambience in (true) or out (false). */
  function setHum(on) {
    on = Boolean(on);
    if (on === humOn) return;
    humOn = on;
    const a = ensure();
    if (!a) return;
    try {
      if (on) {
        clearTimeout(teardownTimer);
        teardownTimer = null;
        if (!amb) buildAmbience();
        glide(ambBus.gain, AMB_LEVEL, 0.5); // ~1.5 s fade in
        nextEventAt = a.currentTime + rand(2, 4);
        if (!ambTimer)
          ambTimer = setInterval(() => {
            try {
              scheduleAmbience();
            } catch (e) {
              /* ignore */
            }
          }, 300);
      } else {
        glide(ambBus.gain, 0, 0.35); // ~1 s fade out
        clearInterval(ambTimer);
        ambTimer = null;
        clearTimeout(teardownTimer);
        teardownTimer = setTimeout(() => {
          teardownTimer = null;
          if (!humOn) teardownAmbience();
        }, 2500);
      }
    } catch (e) {
      /* ignore audio glitches */
    }
  }

  /**
   * Tint the ambience for the room the player stands in.
   * id: one of ROOMS, or null/undefined/unknown for corridors. Cheap to call
   * every frame: repeated calls with the same room do nothing.
   */
  function setRoom(id) {
    const next = ROOMS.indexOf(id) >= 0 ? id : null;
    if (next === room) return;
    room = next;
    if (!ac) return;
    roomSince = ac.currentTime;
    try {
      applyRoom(0.33);
    } catch (e) {
      /* ignore audio glitches */
    }
  }

  function setMuted(value) {
    muted = Boolean(value);
    try {
      localStorage.setItem('sb-muted', muted ? '1' : '0');
    } catch (e) {
      /* ignore */
    }
    if (master) {
      try {
        glide(master.gain, muted ? 0 : MASTER, 0.015);
      } catch (e) {
        master.gain.value = muted ? 0 : MASTER;
      }
    }
  }

  window.SFX = {
    play,
    setHum,
    setRoom,
    setMuted,
    get muted() {
      return muted;
    },
  };
})();
