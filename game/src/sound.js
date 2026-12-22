'use strict';
/* Synthesized audio: engine hum, countdown, pickups, drift charge and a
   dusty little banjo-ish arpeggio. No audio files, everything is oscillators. */
const Sound = (() => {
  let ctx = null, master = null, engine = null, engineGain = null, muted = false, noteTimer = 0, step = 0;
  const scale = [220, 261.63, 329.63, 392, 440, 523.25, 659.25, 783.99];
  const tune = [0, 2, 4, 2, 5, 4, 2, 1, 0, 2, 4, 7, 5, 4, 2, 1];
  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
    engine = ctx.createOscillator(); engine.type = 'sawtooth'; engine.frequency.value = 55;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engine.connect(filter); filter.connect(engineGain); engineGain.connect(master); engine.start();
    return true;
  }
  function tone(freq, dur = 0.15, type = 'sine', vol = 0.18, when = 0, slide = 0) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur = 0.2, vol = 0.12, freq = 900) {
    if (!ctx || muted) return;
    const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(master); src.start();
  }
  return {
    unlock: ensure,
    get muted() { return muted; },
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.5; return muted; },
    engine(speedRatio, racing) {
      if (!ctx) return;
      const target = racing && !muted ? 0.035 + speedRatio * 0.05 : 0;
      engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
      engine.frequency.setTargetAtTime(52 + speedRatio * 135, ctx.currentTime, 0.06);
    },
    music(dt, racing) {
      if (!ctx || muted || !racing) return;
      noteTimer -= dt;
      if (noteTimer <= 0) {
        noteTimer = 0.21;
        const idx = tune[step % tune.length]; step++;
        tone(scale[idx], 0.19, 'triangle', 0.055);
        if (step % 4 === 0) tone(scale[idx] / 2, 0.34, 'sine', 0.07);
        if (step % 8 === 4) noise(0.05, 0.025, 3200);
      }
    },
    beep(final) { tone(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.12); },
    pickup() { tone(660, .1, 'triangle', .16); tone(990, .14, 'triangle', .16, .07); tone(1320, .2, 'sine', .14, .14); },
    boost() { noise(.45, .16, 700); tone(220, .45, 'sawtooth', .08, 0, 660); },
    shield() { tone(523, .25, 'sine', .14); tone(784, .3, 'sine', .12, .08); },
    thud() { noise(.16, .2, 240); tone(90, .18, 'sine', .2, 0, -40); },
    spin() { tone(700, .55, 'square', .08, 0, -560); },
    driftReady() { tone(1175, .12, 'triangle', .12); tone(1568, .18, 'triangle', .12, .06); },
    lap() { [523, 659, 784].forEach((f, i) => tone(f, .18, 'triangle', .15, i * .09)); },
    fanfare() { [392, 523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, .32, 'triangle', .16, i * .14)); },
    click() { tone(740, .06, 'triangle', .1); }
  };
})();
