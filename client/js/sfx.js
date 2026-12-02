// Tiny WebAudio synth for UI and game sounds — no audio files needed.
(function () {
  let ac = null;
  let master = null;
  let muted = false;
  let hum = null;
  try {
    muted = localStorage.getItem('sb-muted') === '1';
  } catch (e) { /* storage unavailable */ }

  function ensure() {
    if (ac) return ac;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    ac = new Ctor();
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ac.destination);
    return ac;
  }

  // Browsers only allow audio after a user gesture.
  ['pointerdown', 'keydown', 'touchstart'].forEach(evt => window.addEventListener(evt, () => {
    const a = ensure();
    if (a && a.state === 'suspended') a.resume();
  }, { passive: true }));

  function tone({ freq = 440, to = null, type = 'sine', dur = 0.15, vol = 0.3, delay = 0, attack = 0.005 }) {
    const a = ensure();
    if (!a || muted) return;
    const t0 = a.currentTime + delay;
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noise({ dur = 0.3, vol = 0.3, delay = 0, filter = 1200, q = 1, sweepTo = null }) {
    const a = ensure();
    if (!a || muted) return;
    const t0 = a.currentTime + delay;
    const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource();
    src.buffer = buffer;
    const bp = a.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(filter, t0);
    if (sweepTo) bp.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
    bp.Q.value = q;
    const gain = a.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp).connect(gain).connect(master);
    src.start(t0);
  }

  const SOUNDS = {
    click: () => tone({ freq: 900, to: 600, type: 'square', dur: 0.05, vol: 0.08 }),
    hover: () => tone({ freq: 1400, type: 'sine', dur: 0.03, vol: 0.03 }),
    tick: () => tone({ freq: 1200, type: 'triangle', dur: 0.04, vol: 0.06 }),
    error: () => { tone({ freq: 220, type: 'square', dur: 0.12, vol: 0.1 }); tone({ freq: 160, type: 'square', dur: 0.16, vol: 0.1, delay: 0.1 }); },
    success: () => [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.18, vol: 0.12, delay: i * 0.07 })),
    join: () => { tone({ freq: 440, to: 880, type: 'sine', dur: 0.2, vol: 0.12 }); },
    start: () => {
      tone({ freq: 110, to: 55, type: 'sawtooth', dur: 1.6, vol: 0.18 });
      noise({ dur: 1.4, vol: 0.12, filter: 400, sweepTo: 3000 });
      [392, 523, 659].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.6, vol: 0.08, delay: 0.5 + i * 0.12 }));
    },
    reveal: () => { tone({ freq: 70, type: 'sine', dur: 1.8, vol: 0.35, attack: 0.02 }); noise({ dur: 0.8, vol: 0.15, filter: 200, sweepTo: 80 }); },
    // Arc of current through your own suit.
    zap: () => {
      noise({ dur: 0.35, vol: 0.45, filter: 3200, sweepTo: 900, q: 3 });
      tone({ freq: 60, type: 'sawtooth', dur: 0.4, vol: 0.25 });
      tone({ freq: 1800, to: 300, type: 'square', dur: 0.12, vol: 0.06 });
    },
    // Somebody else got hit nearby.
    zapFar: () => noise({ dur: 0.25, vol: 0.16, filter: 2600, sweepTo: 1200, q: 4 }),
    kill: () => { noise({ dur: 0.35, vol: 0.4, filter: 2500, sweepTo: 300, q: 0.7 }); tone({ freq: 180, to: 40, type: 'sawtooth', dur: 0.4, vol: 0.25 }); },
    killed: () => {
      noise({ dur: 1.2, vol: 0.4, filter: 5000, sweepTo: 200, q: 0.4 });
      tone({ freq: 880, to: 30, type: 'sawtooth', dur: 1.1, vol: 0.2 });
    },
    meeting: () => {
      for (let i = 0; i < 3; i++) {
        tone({ freq: 740, type: 'square', dur: 0.18, vol: 0.12, delay: i * 0.36 });
        tone({ freq: 554, type: 'square', dur: 0.18, vol: 0.12, delay: i * 0.36 + 0.18 });
      }
    },
    body: () => { tone({ freq: 300, to: 900, type: 'sawtooth', dur: 0.5, vol: 0.18 }); noise({ dur: 0.6, vol: 0.2, filter: 1500 }); },
    vote: () => tone({ freq: 660, to: 990, type: 'triangle', dur: 0.12, vol: 0.12 }),
    voteOther: () => tone({ freq: 520, type: 'sine', dur: 0.06, vol: 0.05 }),
    eject: () => { noise({ dur: 2.5, vol: 0.25, filter: 300, sweepTo: 2400, q: 0.5 }); tone({ freq: 90, to: 30, type: 'sine', dur: 2.5, vol: 0.3 }); },
    sabotage: () => { for (let i = 0; i < 4; i++) tone({ freq: i % 2 ? 330 : 440, type: 'sawtooth', dur: 0.22, vol: 0.12, delay: i * 0.24 }); },
    alarm: () => { tone({ freq: 880, to: 440, type: 'sawtooth', dur: 0.45, vol: 0.09 }); },
    fixed: () => [659, 880].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.2, vol: 0.12, delay: i * 0.1 })),
    vent: () => { noise({ dur: 0.25, vol: 0.25, filter: 900, sweepTo: 200 }); tone({ freq: 140, to: 70, type: 'square', dur: 0.12, vol: 0.12 }); },
    victory: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.5, vol: 0.12, delay: i * 0.12 })),
    defeat: () => [392, 349, 311, 233].forEach((f, i) => tone({ freq: f, type: 'sawtooth', dur: 0.5, vol: 0.08, delay: i * 0.22 })),
    step: () => noise({ dur: 0.05, vol: 0.04, filter: 600 + Math.random() * 300, q: 2 }),
  };

  function play(name) {
    const fn = SOUNDS[name];
    if (fn) {
      try { fn(); } catch (e) { /* ignore audio glitches */ }
    }
  }

  /** Low engine hum while in a match. */
  function setHum(on) {
    const a = ensure();
    if (!a) return;
    if (on && !hum) {
      const osc = a.createOscillator();
      const osc2 = a.createOscillator();
      const gain = a.createGain();
      const lp = a.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 180;
      osc.type = 'sawtooth';
      osc.frequency.value = 48;
      osc2.type = 'sine';
      osc2.frequency.value = 72.3;
      gain.gain.value = 0.05;
      osc.connect(lp);
      osc2.connect(lp);
      lp.connect(gain).connect(master);
      osc.start();
      osc2.start();
      hum = { osc, osc2, gain };
    } else if (!on && hum) {
      hum.osc.stop();
      hum.osc2.stop();
      hum = null;
    }
  }

  function setMuted(value) {
    muted = value;
    try { localStorage.setItem('sb-muted', value ? '1' : '0'); } catch (e) { /* ignore */ }
    if (master) master.gain.value = muted ? 0 : 0.5;
  }

  window.SFX = { play, setHum, setMuted, get muted() { return muted; } };
})();
