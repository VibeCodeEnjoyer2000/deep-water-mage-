/* ---------------------------------------------------------------------------
   TIDEBOUND · Procedural audio  (port of sounds.py)

   The tide wash is driven by the simulation: its gain is the measured speed of
   the wave edge and its stereo spread is the measured openness, so it can never
   land ahead of or behind the water travelling to the sides.

   Onset is now deliberately gentle:
     • the wash bed is double low-passed with the fizz layer pulled far down,
     • a live lowpass opens from 520 Hz toward 2.7 kHz only as motion builds,
     • a 340 ms smootherstep onset gate multiplies the level,
     • asymmetric smoothing: 130 ms attack, 100 ms release.
   Four diminishing, stereo-alternating echoes (0.21 / 0.44 / 0.70 / 1.00 s)
   ring out behind it through a darkened send.

   The wash graph is built once and kept alive at zero gain when idle — no
   repeated source creation, stopping, or teardown, so nothing can duplicate or
   leak across waves, pauses, mute toggles and restarts.
--------------------------------------------------------------------------- */
(function (TB) {
  'use strict';
  const C = TB.C;
  const SR = 22050, TAU = Math.PI * 2;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ---------------- synthesis ---------------- */
  function genTideCrash() {
    const rnd = mulberry32(100), dur = 3.6, n = Math.floor(SR * dur);
    const L = new Float32Array(n), R = new Float32Array(n);
    let lpL = 0, lpR = 0, suL = 0, suR = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, u = t / dur;
      let swell;
      if (u < 0.16) { const rise = u / 0.16; swell = (rise * rise * (3 - 2 * rise)) * 0.80; }
      else {
        const tu = (u - 0.16) / 0.84;
        const crest = 0.80 + 0.20 * Math.min(1, tu / 0.14);
        swell = crest * Math.exp(-2.45 * tu) * Math.pow(Math.max(0, 1 - tu), 1.35);
      }
      const cutoff = 0.018 + 0.11 * Math.exp(-4.8 * Math.abs(u - 0.18));
      const wl = rnd() * 2 - 1, wr = rnd() * 2 - 1;
      lpL += cutoff * (wl - lpL); lpR += cutoff * (wr - lpR);
      suL += 0.009 * (wl - suL); suR += 0.009 * (wr - suR);
      const fizz = u < 0.14 ? Math.pow(u / 0.14, 2) * 0.65
                            : 0.65 * Math.exp(-5.6 * (u - 0.14)) * (1 - u);
      const fl = (wl - lpL) * 0.14 * fizz, fr = (wr - lpR) * 0.14 * fizz;
      L[i] = (lpL * 0.65 + suL * 1.25 + fl) * swell * 0.62;
      R[i] = (lpR * 0.65 + suR * 1.25 + fr) * swell * 0.62;
    }
    return { L: L, R: R };
  }

  /* Seamless 3s stereo wash bed — dark, rounded, no bite in the upper band. */
  function genTideWash() {
    const rnd = mulberry32(1471), dur = 3.0;
    const n = Math.floor(SR * dur), f = Math.floor(SR * 0.25), N = n + f;
    const gl = new Float32Array(N), gr = new Float32Array(N);
    let lpL = 0, lpR = 0, l2L = 0, l2R = 0, suL = 0, suR = 0;
    for (let i = 0; i < N; i++) {
      const t = i / SR;
      const m1 = 0.5 + 0.5 * Math.sin(TAU * (t / dur));
      const m2 = 0.5 + 0.5 * Math.sin(TAU * 2 * (t / dur) + 1.1);
      const cut = 0.016 + 0.050 * m1;
      const wl = rnd() * 2 - 1, wr = rnd() * 2 - 1;
      lpL += cut * (wl - lpL); lpR += cut * (wr - lpR);
      l2L += 0.30 * (lpL - l2L); l2R += 0.30 * (lpR - l2R);
      suL += 0.010 * (wl - suL); suR += 0.010 * (wr - suR);
      const fizz = 0.045 + 0.060 * m2;
      const env = 0.74 + 0.26 * m1;
      gl[i] = (l2L * 1.90 + suL * 1.30 + (wl - lpL) * fizz) * env * 0.62;
      gr[i] = (l2R * 1.90 + suR * 1.30 + (wr - lpR) * fizz) * env * 0.62;
    }
    const L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) { L[i] = gl[i]; R[i] = gr[i]; }
    for (let i = 0; i < f; i++) {
      const w = i / f;
      L[i] = gl[i] * w + gl[n + i] * (1 - w);
      R[i] = gr[i] * w + gr[n + i] * (1 - w);
    }
    return { L: L, R: R };
  }

  function genPickup(step) {
    const dur = 2.0, n = Math.floor(SR * dur);
    const L = new Float32Array(n), R = new Float32Array(n);
    const pm = Math.pow(2, (step * 2) / 12);
    const f1 = 156 * pm, f2 = f1 * 1.5, f3 = f1 * 2.98;
    const sa = 1 - Math.exp(-2400 / SR);
    const taps = [[0, 1, 0], [0.22, 0.46, -0.34], [0.46, 0.22, 0.34],
                  [0.72, 0.10, -0.24], [1.00, 0.04, 0.24]];
    const pd = 0.72, ps = Math.floor(pd * SR);
    for (let k = 0; k < taps.length; k++) {
      const si = Math.floor(taps[k][0] * SR), g = taps[k][1], pan = taps[k][2];
      const pl = Math.sqrt(0.5 * (1 - pan)), pr = Math.sqrt(0.5 * (1 + pan));
      let p1 = 0, p2 = 0, p3 = 0;
      for (let i = 0; i < ps; i++) {
        const idx = si + i; if (idx >= n) break;
        const lt = i / SR, u = lt / pd;
        const bloom = 1 - 0.045 * Math.exp(-14 * lt);
        p1 += TAU * f1 * bloom / SR; p2 += TAU * f2 * bloom / SR; p3 += TAU * f3 * bloom / SR;
        let atk = Math.min(1, lt / 0.028); atk = atk * atk * (3 - 2 * atk);
        const env = atk * Math.pow(1 - u, 1.5) * Math.exp(-4.6 * u);
        const sig = (0.68 * Math.sin(p1) +
                     0.34 * Math.sin(p2) * Math.exp(-1.8 * lt) +
                     0.14 * Math.sin(p3) * Math.exp(-6.5 * lt)) * env * g * 0.76;
        L[idx] += sig * pl; R[idx] += sig * pr;
      }
    }
    let s1l = 0, s2l = 0, s1r = 0, s2r = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const tf = u < 0.85 ? 1 : Math.max(0, (1 - u) / 0.15);
      s1l += sa * (L[i] - s1l); s2l += sa * (s1l - s2l);
      s1r += sa * (R[i] - s1r); s2r += sa * (s1r - s2r);
      L[i] = s2l * tf; R[i] = s2r * tf;
    }
    return { L: L, R: R };
  }

  function genPlate() {
    const rnd = mulberry32(900), dur = 6.0, n = Math.floor(SR * dur);
    const L = new Float32Array(n), R = new Float32Array(n);
    let bp = 0, sp = 0, g1 = 0, g2 = 0, blp = 0, l1l = 0, l2l = 0, l1r = 0, l2r = 0;
    const nd = 1 / Math.tanh(2.2), f1 = 27.5, f2 = f1 * 1.44;
    for (let i = 0; i < n; i++) {
      const t = i / SR, u = t / dur;
      let blast = 0;
      if (t < 0.95) {
        const bu = t / 0.95;
        bp += TAU * (24 + 52 * Math.exp(-7.5 * bu)) / SR;
        let atk = 1;
        if (t < 0.085) { const a = t / 0.085; atk = a * a * a * (a * (a * 6 - 15) + 10); }
        const env = atk * Math.pow(1 - bu, 1.68) * Math.exp(-3.7 * bu);
        const raw = Math.tanh(Math.sin(bp) * 2.4) * nd * env * 0.63;
        blp += 0.12 * (raw - blp);
        blast = blp;
      }
      const shift = 1 - 0.16 * u + 0.045 * Math.sin(TAU * 0.42 * t);
      g1 += TAU * (f1 * shift) / SR;
      g2 += TAU * (f2 * shift) / SR;
      sp += TAU * (f1 * 0.68 * shift) / SR;
      const osc = 0.52 * Math.sin(g1) + 0.34 * Math.sin(g2) + 0.28 * Math.sin(sp);
      const groan = Math.tanh(osc * 2.1) * nd;
      const wl = rnd() * 2 - 1, wr = rnd() * 2 - 1;
      const cut = 0.0072 + 0.028 * Math.exp(-3.3 * u);
      l1l += cut * (wl - l1l); l2l += cut * 1.38 * (l1l - l2l);
      l1r += cut * (wr - l1r); l2r += cut * 1.38 * (l1r - l2r);
      let ratk = 1;
      if (t < 0.150) { const r = t / 0.150; ratk = r * r * r * (r * (r * 6 - 15) + 10); }
      const re = ratk * Math.pow(1 - u, 1.65) * Math.exp(-1.20 * u);
      const pmod = 0.14 * Math.sin(TAU * 0.35 * t);
      L[i] = blast + (l2l * 2.25 * (1 - pmod) + groan * 0.48) * re * 0.64;
      R[i] = blast + (l2r * 2.25 * (1 + pmod) + groan * 0.48) * re * 0.64;
    }
    return { L: L, R: R };
  }

  function genHumLoop() {
    const n = Math.floor(SR * 2.0);
    const L = new Float32Array(n), R = new Float32Array(n);
    let lpL = 0, lpR = 0;
    const nd = 1 / Math.tanh(1.8);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const wob = 0.015 * Math.sin(TAU * 2 * t);
      const raw = 0.78 * Math.sin(TAU * 58 * t + wob) + 0.28 * Math.sin(TAU * 116 * t - wob);
      const blunt = Math.tanh(raw * 1.8) * nd;
      lpL += 0.026 * (blunt - lpL); lpR += 0.026 * (blunt - lpR);
      L[i] = lpL * 0.88; R[i] = lpR * 0.88;
    }
    return { L: L, R: R };
  }

  function genHumEcho() {
    const n = Math.floor(SR * 0.65);
    const L = new Float32Array(n), R = new Float32Array(n);
    const si = Math.floor(0.20 * SR), es = Math.floor(0.42 * SR), ed = 0.42;
    let lp = 0; const nd = 1 / Math.tanh(1.8);
    for (let k = 0; k < es; k++) {
      const idx = si + k; if (idx >= n) break;
      const lt = k / SR, u = lt / ed;
      const raw = 0.78 * Math.sin(TAU * 58 * lt) + 0.28 * Math.sin(TAU * 116 * lt);
      const blunt = Math.tanh(raw * 1.8) * nd;
      lp += 0.022 * (blunt - lp);
      const atk = Math.min(1, lt / 0.025);
      const sig = lp * atk * Math.pow(1 - u, 1.6) * Math.exp(-3.4 * u) * 0.46;
      L[idx] = sig * 0.88; R[idx] = sig * 1.00;
    }
    return { L: L, R: R };
  }

  function genUnderwater() {
    const rnd = mulberry32(777), dur = 6.0, n = Math.floor(SR * dur);
    const L = new Float32Array(n), R = new Float32Array(n);
    let l1l = 0, l2l = 0, l1r = 0, l2r = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const mod = 0.5 + 0.5 * Math.sin(TAU * (t / 3));
      const c1 = 0.014 + 0.010 * mod, c2 = 0.022;
      const wl = rnd() * 2 - 1, wr = rnd() * 2 - 1;
      l1l += c1 * (wl - l1l); l2l += c2 * (l1l - l2l);
      l1r += c1 * (wr - l1r); l2r += c2 * (l1r - l2r);
      const swl = 0.08 * Math.sin(TAU * t) + 0.04 * Math.sin(TAU * 2 * t + 0.7);
      const swr = 0.08 * Math.sin(TAU * t + 0.4) + 0.04 * Math.sin(TAU * 2 * t + 1.9);
      const env = 0.78 + 0.22 * Math.sin(TAU * (t / 6));
      L[i] = (l2l * 2.8 + swl) * env * 0.55;
      R[i] = (l2r * 2.8 + swr) * env * 0.55;
    }
    return { L: L, R: R };
  }

  function genSeedChime() {
    const rnd = mulberry32(2024), dur = 1.5, n = Math.floor(SR * dur);
    const L = new Float32Array(n), R = new Float32Array(n);
    let p1 = 0, p2 = 0, p3 = 0, lpL = 0, lpR = 0;
    const f0 = 392;
    for (let i = 0; i < n; i++) {
      const t = i / SR, u = t / dur;
      const rise = 1 + 0.18 * (1 - Math.exp(-9 * t));
      p1 += TAU * f0 * rise / SR;
      p2 += TAU * f0 * 1.5 * rise / SR;
      p3 += TAU * f0 * 2.02 * rise / SR;
      let atk = Math.min(1, t / 0.020); atk = atk * atk * (3 - 2 * atk);
      const env = atk * Math.pow(1 - u, 2.1) * Math.exp(-3.2 * u);
      const tone = (0.62 * Math.sin(p1) +
                    0.26 * Math.sin(p2) * Math.exp(-2.2 * t) +
                    0.16 * Math.sin(p3) * Math.exp(-5.0 * t)) * env;
      const wl = rnd() * 2 - 1, wr = rnd() * 2 - 1;
      lpL += 0.09 * (wl - lpL); lpR += 0.09 * (wr - lpR);
      const bloom = Math.exp(-7 * t) * Math.min(1, t / 0.03) * 0.22;
      L[i] = tone * 0.50 + lpL * bloom * 0.9;
      R[i] = tone * 0.50 + lpR * bloom * 0.9;
    }
    const d = Math.floor(0.19 * SR);
    for (let i = n - 1; i >= d; i--) { L[i] += L[i - d] * 0.21; R[i] += R[i - d] * 0.26; }
    const tail = Math.floor(0.25 * SR), fs = n - tail;
    for (let i = fs; i < n; i++) {
      const tf = 1 - (i - fs) / Math.max(1, tail - 1);
      L[i] *= tf; R[i] *= tf;
    }
    return { L: L, R: R };
  }

  /* ---------------- engine ---------------- */
  class SoundEngine {
    constructor() {
      this.enabled = false; this.ready = false;
      this.muted = false; this.masterVolume = 1;
      this.ctx = null; this.master = null; this.limiter = null;
      this.buffers = { pickup: [] };
      this.underwater = null; this.hum = null; this.wash = null;
      this.humActive = false;
      this.timeSinceLastStar = 999; this.comboStep = 0;
      this.pending = [];
      this._resuming = false;
      this._warmed = false;
      this._washOnset = 0;
      this._washLvl = 0;
      this._washT = null;
    }

    initContext() {
      if (this.ctx) return true;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { this.enabled = false; return false; }
        this.ctx = new AC({ latencyHint: 'interactive' });
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.masterVolume;

        const shaper = this.ctx.createWaveShaper();
        const N = 2048, curve = new Float32Array(N);
        for (let i = 0; i < N; i++) curve[i] = Math.tanh((i / (N - 1)) * 2 - 1);
        shaper.curve = curve;
        shaper.oversample = 'none';

        this.master.connect(shaper);
        shaper.connect(this.ctx.destination);
        this.limiter = shaper;
        this.enabled = true;
        return true;
      } catch (e) { this.enabled = false; return false; }
    }

    _buf(pair) {
      const b = this.ctx.createBuffer(2, pair.L.length, SR);
      b.copyToChannel(pair.L, 0);
      b.copyToChannel(pair.R, 1);
      return b;
    }

    buildSteps() {
      const self = this;
      return [
        ['summoning the tide', function () { self.buffers.tide = self._buf(genTideCrash()); }],
        ['drawing the undertow', function () { self.buffers.wash = self._buf(genTideWash()); }],
        ['hollowing starlight', function () {
          for (let s = 0; s < 4; s++) self.buffers.pickup.push(self._buf(genPickup(s)));
        }],
        ['tuning the chain', function () {
          for (let s = 4; s < 8; s++) self.buffers.pickup.push(self._buf(genPickup(s)));
        }],
        ['casting the plate', function () { self.buffers.plate = self._buf(genPlate()); }],
        ['settling the hum', function () {
          self.buffers.hum = self._buf(genHumLoop());
          self.buffers.humEcho = self._buf(genHumEcho());
        }],
        ['seeding the green', function () { self.buffers.seed = self._buf(genSeedChime()); }],
        ['flooding the deep', function () { self.buffers.underwater = self._buf(genUnderwater()); }]
      ];
    }

    running() { return !!this.ctx && this.ctx.state === 'running'; }

    unlock() {
      if (!this.enabled || !this.ctx) return;
      if (this.ctx.state === 'running') {
        if (this.ready) this.startUnderwater();
        return;
      }
      if (this._resuming) return;
      this._resuming = true;
      const self = this;
      const done = function () {
        self._resuming = false;
        if (self.running()) { self._prewarm(); if (self.ready) self.startUnderwater(); }
      };
      try {
        const p = this.ctx.resume();
        if (p && p.then) p.then(done).catch(function () { self._resuming = false; });
        else done();
      } catch (e) { this._resuming = false; }
    }

    _prewarm() {
      if (this._warmed || !this.running()) return;
      this._warmed = true;
      try {
        const b = this.ctx.createBuffer(1, 1, SR);
        const s = this.ctx.createBufferSource();
        s.buffer = b; s.connect(this.master);
        s.start(this.ctx.currentTime);
        s.onended = function () { try { s.disconnect(); } catch (e) {} };
      } catch (e) {}
    }

    _now() { return this.ctx.currentTime; }

    _canPlay() {
      if (!this.enabled || !this.ready || this.muted || this.masterVolume <= 0.001) return false;
      if (!this.running()) { this.unlock(); return false; }
      return true;
    }

    _voice(buffer, vol, loop, rate) {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer; src.loop = !!loop;
      if (rate && rate !== 1) src.playbackRate.value = clamp(rate, 0.25, 4);
      const g = this.ctx.createGain(); g.gain.value = vol;
      src.connect(g); g.connect(this.master);
      src.start(this.ctx.currentTime);
      src.onended = function () { try { src.disconnect(); g.disconnect(); } catch (e) {} };
      return { src: src, g: g };
    }

    _ramp(param, value, time) {
      const n = this._now();
      try {
        param.cancelScheduledValues(n);
        param.setValueAtTime(param.value, n);
        param.linearRampToValueAtTime(value, n + time);
      } catch (e) { param.value = value; }
    }

    /* ---- persistent, simulation-driven tide wash with four echoes ---- */
    _ensureWash() {
      if (this.wash || !this.running() || !this.ready) return;
      const ctx = this.ctx;
      const canPan = !!ctx.createStereoPanner;

      const src = ctx.createBufferSource();
      src.buffer = this.buffers.wash;
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = C.TIDE_WASH_CUTOFF_MIN;
      lp.Q.value = 0.6;

      const g = ctx.createGain();
      g.gain.value = 0;

      src.connect(lp);
      lp.connect(g);

      let split = null, pl = null, pr = null;
      if (canPan) {
        split = ctx.createChannelSplitter(2);
        pl = ctx.createStereoPanner();
        pr = ctx.createStereoPanner();
        pl.pan.value = 0; pr.pan.value = 0;
        g.connect(split);
        split.connect(pl, 0);
        split.connect(pr, 1);
        pl.connect(this.master);
        pr.connect(this.master);
      } else {
        g.connect(this.master);
      }

      const echoLP = ctx.createBiquadFilter();
      echoLP.type = 'lowpass';
      echoLP.frequency.value = C.TIDE_WASH_ECHO_CUTOFF;
      echoLP.Q.value = 0.5;
      const send = ctx.createGain();
      send.gain.value = C.TIDE_WASH_ECHO_SEND;
      g.connect(echoLP);
      echoLP.connect(send);

      const taps = [];
      for (let i = 0; i < C.TIDE_WASH_ECHOES.length; i++) {
        const spec = C.TIDE_WASH_ECHOES[i];
        const d = ctx.createDelay(1.6);
        d.delayTime.value = spec[0];
        const tg = ctx.createGain();
        tg.gain.value = spec[1];
        send.connect(d);
        d.connect(tg);
        let p = null;
        if (canPan) {
          p = ctx.createStereoPanner();
          p.pan.value = spec[2];
          tg.connect(p);
          p.connect(this.master);
        } else {
          tg.connect(this.master);
        }
        taps.push({ d: d, g: tg, p: p });
      }

      src.start(ctx.currentTime);
      this.wash = { src: src, lp: lp, g: g, pl: pl, pr: pr, taps: taps };
    }

    /* motion 0..1 = measured wave-edge speed, spread 0..1 = measured openness */
    driveTide(motion, spread, closing) {
      if (!this.enabled || !this.ready) return;
      const active = motion > 0.012 && !this.muted &&
                     this.masterVolume > 0.001 && this.running();
      if (active) this._ensureWash();
      const w = this.wash;
      if (!w) return;

      const now = this._now();
      const prevT = (this._washT === null) ? now : this._washT;
      const adt = clamp(now - prevT, 0, 0.1);
      this._washT = now;

      if (active) this._washOnset = Math.min(1, this._washOnset + adt / C.TIDE_WASH_ONSET);
      else this._washOnset = Math.max(0, this._washOnset - adt / 0.22);

      const m = clamp(motion, 0, 1);
      const gate = smooth(this._washOnset);
      const target = active
        ? C.TIDE_WASH_VOLUME * (closing ? C.TIDE_WASH_CLOSE_SCALE : 1) * m * gate
        : 0;
      const tau = target > this._washLvl ? C.TIDE_WASH_ATTACK : C.TIDE_WASH_RELEASE;
      this._washLvl = target;

      try {
        w.g.gain.setTargetAtTime(target, now, tau);
        const cutoff = C.TIDE_WASH_CUTOFF_MIN +
          (C.TIDE_WASH_CUTOFF_MAX - C.TIDE_WASH_CUTOFF_MIN) * m * gate;
        w.lp.frequency.setTargetAtTime(cutoff, now, 0.09);
        if (w.pl) {
          const s = clamp(spread, 0, 1);
          w.pl.pan.setTargetAtTime(-s, now, 0.06);
          w.pr.pan.setTargetAtTime(s, now, 0.06);
        }
      } catch (e) {}
    }

    stopTideMotion() {
      this._washOnset = 0;
      this._washLvl = 0;
      if (!this.wash || !this.enabled) return;
      try {
        const now = this._now();
        this.wash.g.gain.cancelScheduledValues(now);
        this.wash.g.gain.setValueAtTime(this.wash.g.gain.value, now);
        this.wash.g.gain.linearRampToValueAtTime(0, now + 0.16);
        this.wash.lp.frequency.setTargetAtTime(C.TIDE_WASH_CUTOFF_MIN, now, 0.08);
      } catch (e) {}
    }

    setMasterVolume(v) {
      this.masterVolume = clamp(v, 0, 1);
      if (this.enabled) this._ramp(this.master.gain, this.muted ? 0 : this.masterVolume, 0.05);
      return this.masterVolume;
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.enabled) {
        this._ramp(this.master.gain, this.muted ? 0 : this.masterVolume, 0.06);
        if (this.muted) this.stopTideMotion();
        else this.unlock();
      }
      return this.muted;
    }

    startUnderwater() {
      if (!this.enabled || !this.ready || this.underwater || !this.running()) return;
      const v = this._voice(this.buffers.underwater, 0, true);
      this._ramp(v.g.gain, C.UNDERWATER_VOLUME, 0.4);
      this.underwater = v;
    }

    resetCombo() {
      this.timeSinceLastStar = 999; this.comboStep = 0;
      this.pending.length = 0;
      this.stopTideMotion();
      this.stopTimeoutHum(false);
    }

    updateTimeoutHum(remaining) {
      if (!this.enabled || !this.ready) return;
      if (remaining > 4 || remaining <= 0) {
        if (this.humActive) this.stopTimeoutHum(remaining <= 0);
        return;
      }
      if (!this.running()) { this.unlock(); return; }
      const u = clamp((4 - remaining) / 4, 0, 1);
      const vol = C.HUM_MAX_VOLUME * (0.25 + 0.75 * u);
      if (!this.humActive || !this.hum) {
        this.hum = this._voice(this.buffers.hum, 0, true);
        this._ramp(this.hum.g.gain, vol, 0.08);
        this.humActive = true;
      } else {
        try { this.hum.g.gain.setTargetAtTime(vol, this._now(), 0.05); }
        catch (e) { this.hum.g.gain.value = vol; }
      }
    }

    stopTimeoutHum(playEcho) {
      if (!this.enabled) { this.humActive = false; return; }
      if (this.hum) {
        const n = this._now();
        try {
          this.hum.g.gain.cancelScheduledValues(n);
          this.hum.g.gain.setValueAtTime(this.hum.g.gain.value, n);
          this.hum.g.gain.linearRampToValueAtTime(0, n + 0.05);
          this.hum.src.stop(n + 0.09);
        } catch (e) {}
        this.hum = null;
      }
      this.humActive = false;
      if (playEcho && this._canPlay()) this._voice(this.buffers.humEcho, C.HUM_MAX_VOLUME, false);
    }

    playTideCollision(rate) {
      if (this._canPlay()) this._voice(this.buffers.tide, C.TIDE_VOLUME, false, rate || 1);
    }

    playStarPickup() {
      if (!this._canPlay()) return;
      if (this.timeSinceLastStar <= C.STAR_CHAIN_WINDOW) {
        this.comboStep = Math.min(this.buffers.pickup.length - 1, this.comboStep + 1);
      } else this.comboStep = 0;
      this.timeSinceLastStar = 0;
      this._voice(this.buffers.pickup[this.comboStep], C.STAR_PICKUP_VOLUME, false);
    }

    playSeedEcho() {
      if (!this._canPlay()) return;
      this._voice(this.buffers.seed, C.SEED_VOLUME, false);
    }

    playStarExplosion(count) {
      if (!this._canPlay() || count <= 0) return;
      const total = Math.min(1, C.EXPLOSION_VOLUME * (1 + 0.05 * (count - 1)));
      const layer = Math.min(1, total / (1 + 0.35 * (count - 1)));
      this._voice(this.buffers.plate, layer, false);
      for (let i = 1; i < count; i++) this.pending.push([i * C.EXPLOSION_STAGGER_DELAY, layer]);
    }

    update(dt) {
      this.timeSinceLastStar += dt;
      if (!this.enabled || !this.ready) return;
      if (this.pending.length) {
        const keep = [];
        for (let i = 0; i < this.pending.length; i++) {
          const d = this.pending[i][0] - dt, v = this.pending[i][1];
          if (d <= 0) { if (this._canPlay()) this._voice(this.buffers.plate, v, false); }
          else keep.push([d, v]);
        }
        this.pending = keep;
      }
    }
  }

  TB.SoundEngine = SoundEngine;
})(window.TB);
