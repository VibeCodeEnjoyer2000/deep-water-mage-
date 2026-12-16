/* ---------------------------------------------------------------------------
   TIDEBOUND · Visual systems  (port of visuals.py)
   Cached orb templates, curved sliding ocean halves, seam foam, detached
   bubbles, plankton, splash particles, press ripples, vignette, grain and the
   closing timeout shadow ring.

   Centre-seam fidelity: the two ocean halves are opaque, and their inner edges
   meet at the same x. Under a fractional device scale that shared column was
   antialiased twice at partial coverage, letting the background bleed through
   as a hairline down the middle. Each half now overdraws the seam by a sub-
   pixel epsilon, and half-local bubbles are clipped to their own half exactly
   as the original composite did, so nothing spills into the open centre.
--------------------------------------------------------------------------- */
(function (TB) {
  'use strict';
  const C = TB.C;
  const W = C.WIDTH, H = C.HEIGHT, HW = C.HALF_WIDTH;
  const TAU = Math.PI * 2;

  /* ---------------- math helpers ---------------- */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerpColor(a, b, t) {
    t = clamp(t, 0, 1);
    return [Math.round(a[0] + (b[0] - a[0]) * t),
            Math.round(a[1] + (b[1] - a[1]) * t),
            Math.round(a[2] + (b[2] - a[2]) * t)];
  }
  function rgb(c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + clamp(a, 0, 1) + ')'; }
  function smootherstep(t) { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); }
  function smoothstep(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function stepSpring(cur, vel, target, omega, dt) {
    if (dt <= 0) return [cur, vel];
    const x = cur - target, e = Math.exp(-omega * dt);
    return [target + (x + (vel + omega * x) * dt) * e,
            (vel - (vel + omega * x) * omega * dt) * e];
  }
  function waveOpenFactor(mode, elapsed, duration, yNorm) {
    if (mode === 'CLOSED') return 0;
    if (mode === 'OPEN') return 1;
    const lag = C.WAVE_EDGE_LAG_SECONDS * (yNorm * yNorm);
    const span = Math.max(0.05, duration - C.WAVE_EDGE_LAG_SECONDS);
    const lt = (elapsed - lag) / span;
    if (mode === 'OPENING') return smootherstep(lt);
    if (mode === 'CLOSING') return 1 - smootherstep(lt);
    return 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function makeCanvas(w, h) {
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w));
    cv.height = Math.max(1, Math.round(h));
    return cv;
  }
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  /* ---------------- cached layers ---------------- */
  function buildBackground(res) {
    const cv = makeCanvas(W * res, H * res), g = cv.getContext('2d');
    g.scale(res, res);
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgb(7,17,36)');
    grad.addColorStop(0.5, 'rgb(4,10,24)');
    grad.addColorStop(1, 'rgb(2,5,13)');
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    const rnd = mulberry32(31337);
    const cols = ['rgb(34,62,104)', 'rgb(46,82,128)', 'rgb(64,104,152)'];
    for (let i = 0; i < 90; i++) {
      g.fillStyle = cols[(rnd() * 3) | 0];
      g.beginPath(); g.arc(rnd() * W, rnd() * H * 0.7, 1, 0, TAU); g.fill();
    }
    return cv;
  }

  function buildOceanHalf(innerOnRight, res) {
    const w = HW * res, h = H * res;
    const cv = makeCanvas(w, h), g = cv.getContext('2d');
    g.scale(res, res);
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgb(20,62,116)');
    grad.addColorStop(0.45, 'rgb(11,36,80)');
    grad.addColorStop(1, 'rgb(5,14,36)');
    g.fillStyle = grad; g.fillRect(0, 0, HW, H);

    const sg = g.createLinearGradient(innerOnRight ? HW : 0, 0, innerOnRight ? 0 : HW, 0);
    for (let i = 0; i <= 12; i++) {
      const d = i / 12;
      sg.addColorStop(d, 'rgba(2,6,16,' + ((72 / 255) * Math.pow(d, 1.4)).toFixed(4) + ')');
    }
    g.fillStyle = sg; g.fillRect(0, 0, HW, H);

    const rnd = mulberry32(innerOnRight ? 5150 : 6260);
    g.fillStyle = 'rgb(30,62,108)';
    for (let i = 0; i < 150; i++) {
      const r = rnd() < 0.75 ? 1 : 2;
      g.beginPath(); g.arc(rnd() * HW, rnd() * H, r, 0, TAU); g.fill();
    }
    return cv;
  }

  function buildSeamGlow(innerOnRight, res) {
    const cv = makeCanvas(HW * res, H * res), g = cv.getContext('2d');
    g.scale(res, res);
    const x0 = innerOnRight ? HW : 0;
    const x1 = innerOnRight ? HW - HW / 6 : HW / 6;
    const sg = g.createLinearGradient(x0, 0, x1, 0);
    sg.addColorStop(0, 'rgba(92,192,255,' + (46 / 255).toFixed(4) + ')');
    sg.addColorStop(1, 'rgba(92,192,255,0)');
    g.fillStyle = sg; g.fillRect(0, 0, HW, H);
    return cv;
  }

  function buildVignette(res) {
    const cv = makeCanvas(W * res, H * res), g = cv.getContext('2d');
    g.translate(W * res / 2, H * res / 2);
    g.scale(W * res / 2, H * res / 2);
    const R = 1.46;
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, R);
    for (let i = 0; i <= 36; i++) {
      const u = i / 36, r = u * R;
      const t = clamp((r - 0.62) / 0.78, 0, 1);
      const a = (145 / 255) * Math.pow(smoothstep(t), 1.35);
      grad.addColorStop(u, 'rgba(2,4,12,' + a.toFixed(4) + ')');
    }
    g.fillStyle = grad; g.fillRect(-1.5, -1.5, 3, 3);
    return cv;
  }

  function buildGrain() {
    const n = 96, cv = makeCanvas(n, n), g = cv.getContext('2d');
    const img = g.createImageData(n, n), d = img.data, rnd = mulberry32(9091);
    for (let i = 0; i < n * n; i++) {
      const bright = rnd() > 0.5;
      const a = Math.floor(rnd() * 13);
      d[i * 4] = bright ? 190 : 0;
      d[i * 4 + 1] = bright ? 225 : 0;
      d[i * 4 + 2] = bright ? 255 : 6;
      d[i * 4 + 3] = a;
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  /* ---------------- orb templates ---------------- */
  const ORB_REF = 96;
  const orbCache = new Map();

  function orbKey(core, glow, solid) {
    return core.join(',') + '|' + glow.join(',') + '|' + (solid ? 1 : 0);
  }

  function buildOrbTemplate(radius, core, glow, solid) {
    const outer = radius * 1.75, outerSq = outer * outer;
    const half = Math.ceil(outer) + 2, size = half * 2 + 1;
    const cv = makeCanvas(size, size), g = cv.getContext('2d');
    const img = g.createImageData(size, size), buf = img.data;

    const coreR = radius * 0.54;
    const coreIn = coreR * 0.85, coreOut = coreR * 1.15;
    const coreSpan = Math.max(0.001, coreOut - coreIn);
    const bodyR = radius, ringSpan = Math.max(0.001, bodyR - coreR);
    const feather = 1.4 * (radius / 48);
    const bodyIn = bodyR - feather, bodyOut = bodyR + feather, bodySpan = 2 * feather;
    const haloSpan = Math.max(0.001, outer - bodyR);
    const gr = glow[0], gg = glow[1], gb = glow[2];
    const dr = core[0] - gr, dg = core[1] - gg, db = core[2] - gb;

    const dx2 = new Float64Array(size);
    for (let x = 0; x < size; x++) { const d = x - half; dx2[x] = d * d; }

    let idx = 0;
    for (let iy = 0; iy < size; iy++) {
      const dy = iy - half, dy2 = dy * dy;
      for (let ix = 0; ix < size; ix++, idx += 4) {
        const dsq = dx2[ix] + dy2;
        if (dsq >= outerSq) continue;
        const dist = Math.sqrt(dsq);

        let ringOpacity;
        if (solid || dist <= coreR) ringOpacity = 1;
        else if (dist < bodyR) ringOpacity = 1 - 0.75 * ((dist - coreR) / ringSpan);
        else ringOpacity = 0.25;

        let bodyAlpha;
        if (dist <= bodyIn) bodyAlpha = ringOpacity;
        else if (dist < bodyOut) {
          const t = (dist - bodyIn) / bodySpan, s = t * t * (3 - 2 * t);
          const ht = Math.max(0, 1 - (dist - bodyR) / haloSpan);
          bodyAlpha = ringOpacity * (1 - s) + s * (0.22 * ht * ht * ht);
        } else {
          const ht = 1 - (dist - bodyR) / haloSpan;
          bodyAlpha = 0.22 * ht * ht * ht;
        }

        let mix;
        if (dist <= coreIn) mix = 1;
        else if (dist < coreOut) { const ct = (dist - coreIn) / coreSpan; mix = 1 - ct * ct * (3 - 2 * ct); }
        else mix = 0;

        const a = Math.min(255, Math.round(255 * bodyAlpha));
        if (a <= 0) continue;
        buf[idx] = gr + dr * mix;
        buf[idx + 1] = gg + dg * mix;
        buf[idx + 2] = gb + db * mix;
        buf[idx + 3] = a;
      }
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  function getOrb(core, glow, solid) {
    const k = orbKey(core, glow, solid);
    let t = orbCache.get(k);
    if (!t) { t = buildOrbTemplate(ORB_REF, core, glow, solid); orbCache.set(k, t); }
    return t;
  }

  function orbTasks() {
    return [
      ['kindling starlight', () => getOrb(C.STAR_CORE_COLOR, C.STAR_COLOR, false)],
      ['cooling the harvest', () => getOrb(C.STAR_COLLECTED_CORE, C.STAR_COLLECTED_COLOR, false)],
      ['arming the echo', () => getOrb(C.STAR_EXPLODE_CORE, C.STAR_EXPLODE_COLOR, false)],
      ['waking the mage', () => getOrb(C.MAGE_CORE_COLOR, C.MAGE_COLOR, true)],
      ['weathering the mage', () => getOrb(C.MAGE_WASHED_CORE_COLOR, C.MAGE_WASHED_GLOW_COLOR, true)],
      ['growing the green', () => getOrb(C.GREEN_STAR_CORE, C.GREEN_STAR_COLOR, false)],
      ['whitening the echo', () => getOrb(C.SEED_ECHO_CORE, C.SEED_ECHO_COLOR, false)],
      ['chilling the blue', () => getOrb(C.BLUE_STAR_CORE, C.BLUE_STAR_COLOR, false)],
      ['embodying the mirror', () => getOrb(C.MIRROR_CORE_COLOR, C.MIRROR_COLOR, true)],
      ['kindling the red', () => getOrb(C.RED_STAR_CORE, C.RED_STAR_COLOR, false)]
    ];
  }

  function drawOrb(ctx, cx, cy, r, core, glow, alpha, solid) {
    if (r <= 0.2 || alpha <= 0) return;
    const tpl = getOrb(core, glow, !!solid);
    const size = Math.max(3, tpl.width * (r / ORB_REF));
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.drawImage(tpl, cx - size * 0.5, cy - size * 0.5, size, size);
    ctx.restore();
  }

  /* ---------------- rings ---------------- */
  function drawShockwaveRing(ctx, cx, cy, r, anim, color, alphaScale, thickness) {
    if (anim <= 0 || anim >= 1 || alphaScale <= 0) return;
    const a = (1 - anim) * alphaScale;
    if (a <= 0.004) return;
    ctx.save();
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.strokeStyle = rgb(color);
    ctx.lineWidth = thickness;
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(1, r), 0, TAU); ctx.stroke();
    ctx.restore();
  }

  function subtractInterval(arcs, start, end) {
    const out = [];
    for (let i = 0; i < arcs.length; i++) {
      const a0 = arcs[i][0], a1 = arcs[i][1];
      if (end <= a0 || start >= a1) { out.push([a0, a1]); continue; }
      if (start > a0) out.push([a0, start]);
      if (end < a1) out.push([end, a1]);
    }
    return out;
  }

  function drawCancelingEchoRing(ctx, cx, cy, r, anim, others, color, alphaScale, thickness) {
    if (anim <= 0 || anim >= 1 || alphaScale <= 0 || r <= 1) return;
    const a = (1 - anim) * alphaScale;
    if (a <= 0.008) return;
    if (!others || !others.length) {
      drawShockwaveRing(ctx, cx, cy, r, anim, color, alphaScale, thickness);
      return;
    }
    let arcs = [[0, TAU]];
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      const dx = o.x - cx, dy = o.y - cy, d = Math.hypot(dx, dy);
      if (d <= 0.001) { if (o.r >= r) return; continue; }
      if (d + r <= o.r) return;
      if (d >= r + o.r || d <= Math.abs(r - o.r)) continue;
      let cosA = (r * r + d * d - o.r * o.r) / (2 * r * d);
      cosA = clamp(cosA, -1, 1);
      const halfSpan = Math.acos(cosA);
      let base = Math.atan2(dy, dx) % TAU; if (base < 0) base += TAU;
      const s = ((base - halfSpan) % TAU + TAU) % TAU;
      const e = ((base + halfSpan) % TAU + TAU) % TAU;
      if (s < e) arcs = subtractInterval(arcs, s, e);
      else { arcs = subtractInterval(arcs, s, TAU); arcs = subtractInterval(arcs, 0, e); }
      if (!arcs.length) return;
    }
    ctx.save();
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.strokeStyle = rgb(color);
    ctx.lineWidth = thickness;
    ctx.lineCap = 'butt';
    for (let i = 0; i < arcs.length; i++) {
      const s = arcs[i][0], e = arcs[i][1];
      if (e - s <= 0.002) continue;
      ctx.beginPath(); ctx.arc(cx, cy, r, s, e); ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- particles ---------------- */
  class Particle {
    constructor(x, y, vx, vy, life, r0, color, gravity, drag) {
      this.x = x; this.y = y; this.vx = vx; this.vy = vy;
      this.life = life; this.maxLife = life; this.r0 = r0;
      this.color = color; this.gravity = gravity || 0; this.drag = drag || 0;
    }
  }

  /* ---------------- ocean ---------------- */
  class OceanVisuals {
    constructor(res) {
      this.slices = 80;
      this.particles = []; this.detached = []; this.ripples = [];
      this.seamState = 'VISIBLE'; this.seamAlpha = 1; this.seamLineAlpha = 1;
      this.seamFoamAttached = true; this.oceanAlpha = 1;
      this.bubbleShakePhase = 0; this.bubbleShakeOffset = 0;
      this.shadowActive = false; this.shadowAlpha = 0;
      this.shadowInnerR = Math.max(W, H);
      this.shadowCenter = { x: W * 0.5, y: H * 0.5 };
      this._compQuant = -1;
      this.grain = buildGrain();
      this._grainPattern = null;

      const rnd = mulberry32(4242);
      const pcols = [[38, 72, 118], [56, 98, 146], [78, 124, 174]];
      this.plankton = [];
      for (let i = 0; i < 42; i++) {
        this.plankton.push({
          x: rnd() * W, y: rnd() * H, spd: 6 + rnd() * 14,
          ph: rnd() * TAU, r: rnd() < 0.7 ? 1 : 2,
          col: rgb(pcols[(rnd() * 3) | 0])
        });
      }
      this.bubbles = [this._newBubbles(true, rnd), this._newBubbles(false, rnd)];
      this.buildLayers(res);
    }

    _spawnBubbleX(innerOnRight, rnd) {
      const u = Math.pow(rnd(), 1.7);
      return innerOnRight ? (HW - 6) - u * (HW - 12) : 6 + u * (HW - 12);
    }
    _newBubbles(innerOnRight, rnd) {
      const r = rnd || Math.random;
      const out = [];
      for (let i = 0; i < 28; i++) {
        out.push({
          x: this._spawnBubbleX(innerOnRight, r), y: r() * H,
          r: [2, 2, 3, 3, 4][(r() * 5) | 0], vy: -(16 + r() * 30),
          ph: r() * TAU, a: 65 + Math.floor(r() * 61)
        });
      }
      return out;
    }

    buildLayers(res) {
      this.res = res;
      this.bg = buildBackground(res);
      this.vignette = buildVignette(res);
      this.oceanBase = [buildOceanHalf(true, res), buildOceanHalf(false, res)];
      this.seamGlow = [buildSeamGlow(true, res), buildSeamGlow(false, res)];
      this.layer = makeCanvas(W * res, H * res);
      this.layerCtx = this.layer.getContext('2d');
      this.comp = [makeCanvas(HW * res, H * res), makeCanvas(HW * res, H * res)];
      this.compCtx = [this.comp[0].getContext('2d'), this.comp[1].getContext('2d')];
      this._compQuant = -1;
      this._grainPattern = null;
      this._refreshComposite();
    }

    _refreshComposite() {
      const q = Math.round(this.seamAlpha * 24);
      if (q === this._compQuant) return;
      this._compQuant = q;
      const a = q / 24;
      for (let i = 0; i < 2; i++) {
        const g = this.compCtx[i], cv = this.comp[i];
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = 1;
        g.clearRect(0, 0, cv.width, cv.height);
        g.drawImage(this.oceanBase[i], 0, 0);
        if (a > 0.004) { g.globalAlpha = a; g.drawImage(this.seamGlow[i], 0, 0); g.globalAlpha = 1; }
      }
    }

    reset() {
      this.particles.length = 0; this.detached.length = 0; this.ripples.length = 0;
      this.seamState = 'VISIBLE'; this.seamAlpha = 1; this.seamLineAlpha = 1;
      this.seamFoamAttached = true; this.oceanAlpha = 1;
      this.bubbleShakePhase = 0; this.bubbleShakeOffset = 0;
      this.shadowActive = false; this.shadowAlpha = 0;
      this.seamSplash(24, true);
    }

    resetTimeoutCues(magePos) {
      this.bubbleShakePhase = 0; this.bubbleShakeOffset = 0;
      this.shadowActive = false; this.shadowAlpha = 0;
      this.shadowCenter.x = magePos.x; this.shadowCenter.y = magePos.y;
    }

    detachSeamBubbles(totalTime) {
      this.detached.length = 0;
      const n = this.slices, sh = H / n;
      for (let side = 0; side < 2; side++) {
        const innerOnRight = side === 0;
        const dir = innerOnRight ? 1 : -1;
        for (let i = 0; i <= n; i++) {
          if (i % 2 !== 0) continue;
          const ey = i * sh;
          const wob = Math.sin(ey * 0.045 + totalTime * 3 + (innerOnRight ? 0 : 2.1)) * 2.4;
          const fx = clamp(HW + wob, 0, W - 1);
          this.detached.push({
            x: fx, y: ey,
            vx: dir * (28 + Math.random() * 67), vy: -42 + Math.random() * 60,
            r: 2 + ((i >> 1) % 3), alpha0: Math.max(40, 165 - ((i >> 1) % 2) * 45),
            life: C.DETACHED_BUBBLE_FADE_DURATION, maxLife: C.DETACHED_BUBBLE_FADE_DURATION
          });
        }
      }
    }

    startSeamFade(totalTime) {
      this.detachSeamBubbles(totalTime || 0);
      this.seamFoamAttached = false;
      this.seamState = 'FADING_OUT';
      this.seamAlpha = 1; this.seamLineAlpha = 1;
    }
    startSeamFadeIn() { this.seamFoamAttached = true; this.seamState = 'FADING_IN'; }

    seamSplash(n, gentle) {
      for (let i = 0; i < n; i++) {
        const y = 35 + Math.random() * (H - 80);
        const speed = 45 + Math.random() * ((gentle ? 165 : 315) - 45);
        const dir = Math.random() < 0.5 ? -1 : 1;
        const cols = [[170, 230, 255], [225, 250, 255], [120, 190, 240], [200, 244, 255]];
        this.particles.push(new Particle(
          HW + (Math.random() * 8 - 4), y,
          dir * speed, -(25 + Math.random() * ((gentle ? 135 : 235) - 25)),
          0.45 + Math.random() * 0.5, 1.6 + Math.random() * 2.7,
          cols[(Math.random() * 4) | 0], 430, 0.45
        ));
      }
    }

    onPress(x, y) {
      this.ripples.push({ x: x, y: y, r: 6, life: 0.55, max: 0.55 });
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * TAU, sp = 20 + Math.random() * 50;
        this.particles.push(new Particle(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 30,
          0.35, 2, [170, 230, 255], 160, 1.2));
      }
    }

    pickupBurst(x, y) {
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * TAU, sp = 55 + Math.random() * 135;
        this.particles.push(new Particle(x, y, Math.cos(a) * sp, Math.sin(a) * sp,
          0.34 + Math.random() * 0.3, 1.5 + Math.random() * 2.2,
          Math.random() < 0.5 ? C.STAR_COLLECTED_COLOR : C.STAR_COLLECTED_CORE, 40, 2.1));
      }
      this.ripples.push({ x: x, y: y, r: 8, life: 0.4, max: 0.4 });
    }

    update(dt, totalTime, camDeltaY, magePos, timeoutRemaining) {
      if (this.seamState === 'FADING_OUT') {
        if (this.seamAlpha > 0) this.seamAlpha = Math.max(0, this.seamAlpha - dt / C.SEAM_FADE_OUT_DURATION);
        if (this.seamLineAlpha > 0) this.seamLineAlpha = Math.max(0, this.seamLineAlpha - dt / C.SEAM_LINE_FADE_OUT_DURATION);
      } else if (this.seamState === 'FADING_IN') {
        const s = dt / C.SEAM_FADE_IN_DURATION;
        this.seamAlpha = Math.min(1, this.seamAlpha + s);
        this.seamLineAlpha = Math.min(1, this.seamLineAlpha + s);
        if (this.seamAlpha >= 1 && this.seamLineAlpha >= 1) this.seamState = 'VISIBLE';
      }

      if (timeoutRemaining !== null && timeoutRemaining !== undefined &&
          timeoutRemaining <= 6 && magePos) {
        const u = clamp((6 - timeoutRemaining) / 6, 0, 1);
        const period = 0.5 * Math.pow(0.01 / 0.5, u);
        this.bubbleShakePhase += (TAU * dt) / Math.max(0.005, period);
        this.bubbleShakeOffset = 3 * Math.sin(this.bubbleShakePhase);
        if (!this.shadowActive) {
          this.shadowActive = true;
          this.shadowCenter.x = magePos.x; this.shadowCenter.y = magePos.y;
        } else {
          this.shadowCenter.y += camDeltaY;
        }
        const lagTau = Math.max(0.02, 0.5 * (1 - u));
        const fa = 1 - Math.exp(-dt / lagTau);
        this.shadowCenter.x += (magePos.x - this.shadowCenter.x) * fa;
        this.shadowCenter.y += (magePos.y - this.shadowCenter.y) * fa;
        const eased = 1 - Math.pow(1 - u, 1.55);
        const startR = Math.hypot(W, H) * 0.62;
        this.shadowInnerR = startR - eased * (startR - C.MAGE_RADIUS);
        this.shadowAlpha = 245 * clamp(u / 0.12, 0, 1);
      } else {
        this.bubbleShakePhase = 0; this.bubbleShakeOffset = 0;
        this.shadowActive = false; this.shadowAlpha = 0;
        if (magePos) { this.shadowCenter.x = magePos.x; this.shadowCenter.y = magePos.y; }
      }

      for (let i = this.detached.length - 1; i >= 0; i--) {
        const b = this.detached[i];
        b.life -= dt;
        if (b.life <= 0) { this.detached.splice(i, 1); continue; }
        const damp = Math.max(0, 1 - 1.4 * dt);
        b.vx *= damp; b.vy = b.vy * damp - 18 * dt;
        b.x += b.vx * dt; b.y += camDeltaY * 0.65 + b.vy * dt;
      }

      for (let i = 0; i < this.plankton.length; i++) {
        const p = this.plankton[i];
        p.y += camDeltaY - p.spd * dt;
        p.x += Math.sin(totalTime * 0.7 + p.ph) * 6 * dt;
        if (p.y < -4) { p.y += H + 8; p.x = Math.random() * W; }
        else if (p.y > H + 4) { p.y -= H + 8; }
      }

      for (let s = 0; s < 2; s++) {
        const inner = s === 0;
        const half = this.bubbles[s];
        for (let i = 0; i < half.length; i++) {
          const b = half[i];
          b.y += camDeltaY * 0.65 + b.vy * dt;
          if (b.y < -8) { b.y += H + 16; b.x = this._spawnBubbleX(inner, Math.random); }
          else if (b.y > H + 8) { b.y -= H + 16; }
        }
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) { this.particles.splice(i, 1); continue; }
        const damp = Math.max(0, 1 - p.drag * dt);
        p.vx *= damp; p.vy *= damp; p.vy += p.gravity * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      if (this.particles.length > C.MAX_PARTICLES) {
        this.particles.splice(0, this.particles.length - C.MAX_PARTICLES);
      }

      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const r = this.ripples[i];
        r.r += 150 * dt; r.life -= dt;
        if (r.life <= 0) this.ripples.splice(i, 1);
      }
    }

    /* ---------------- drawing ---------------- */
    drawBackground(ctx, t) {
      ctx.drawImage(this.bg, -6, -6, W + 12, H + 12);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const ph = t * 0.035 + i * 2.1;
        const x = W * 0.5 + Math.sin(ph) * W * 0.55;
        const bw = 80 + 38 * Math.sin(ph * 0.7 + i);
        ctx.save();
        ctx.translate(x, -70);
        ctx.rotate(0.2 + 0.05 * Math.sin(ph * 0.5));
        const g = ctx.createLinearGradient(-bw, 0, bw, 0);
        const a = 0.05 + 0.022 * Math.sin(ph * 1.3);
        g.addColorStop(0, 'rgba(60,140,220,0)');
        g.addColorStop(0.5, 'rgba(78,158,238,' + Math.max(0.012, a).toFixed(4) + ')');
        g.addColorStop(1, 'rgba(60,140,220,0)');
        ctx.fillStyle = g;
        ctx.fillRect(-bw, 0, bw * 2, H + 220);
        ctx.restore();
      }
      ctx.restore();
      for (let i = 0; i < this.plankton.length; i++) {
        const p = this.plankton[i];
        ctx.fillStyle = p.col;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      }
    }

    _drawHalf(g, side, pts, t, moving) {
      const innerOnRight = side === 0;
      const comp = this.comp[side], res = this.res;
      const n = this.slices, sh = H / n, srcW = HW * res;
      const eps = C.SEAM_COVER_EPS;

      for (let i = 0; i < n; i++) {
        const y0 = i * sh;
        const edgeX = 0.5 * (pts[i][0] + pts[i + 1][0]);
        const dx = innerOnRight ? (edgeX - HW) : edgeX;
        g.drawImage(comp, 0, y0 * res, srcW, sh * res, dx, y0, HW + eps, sh + 0.02);
      }

      const shake = this.bubbleShakeOffset;
      const bubbles = this.bubbles[side];
      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        const bi = clamp(Math.floor(b.y / sh), 0, n - 1);
        const edgeX = 0.5 * (pts[bi][0] + pts[bi + 1][0]);
        const off = innerOnRight ? (edgeX - HW) : edgeX;
        const bx = b.x + Math.sin(t * 2 + b.ph) * 3 + shake + off;

        g.save();
        g.beginPath(); g.rect(off, 0, HW, H); g.clip();
        g.fillStyle = 'rgba(176,224,255,' + (b.a / 255).toFixed(3) + ')';
        g.beginPath(); g.arc(bx, b.y, b.r, 0, TAU); g.fill();
        g.fillStyle = 'rgba(235,250,255,' + (Math.min(255, b.a + 50) / 255).toFixed(3) + ')';
        g.beginPath();
        g.arc(bx - b.r * 0.35, b.y - b.r * 0.35, Math.max(1, b.r >> 1), 0, TAU); g.fill();
        g.restore();
      }

      const effSeam = this.seamAlpha, effLine = this.seamLineAlpha;
      if (effSeam > 0.005 || effLine > 0.005) {
        const foamBase = Math.round((moving ? 165 : 95) * effSeam);
        const lineBase = Math.round((moving ? 165 : 95) * effLine);
        const curved = [];
        for (let i = 0; i < pts.length; i++) {
          const ex = pts[i][0], ey = pts[i][1];
          const wob = Math.sin(ey * 0.045 + t * 3 + (innerOnRight ? 0 : 2.1)) * 2.4;
          const fx = clamp(ex + wob, 0, W - 1);
          curved.push(fx, ey);
          if (this.seamFoamAttached && i % 2 === 0 && foamBase > 0) {
            const rr = 2 + ((i >> 1) % 3);
            const a = Math.max(0, foamBase - ((i >> 1) % 2) * Math.round(45 * effSeam));
            if (a > 0) {
              g.fillStyle = 'rgba(200,242,255,' + (a / 255).toFixed(3) + ')';
              g.beginPath(); g.arc(fx, ey, rr, 0, TAU); g.fill();
            }
          }
        }
        if (lineBase > 1) {
          g.strokeStyle = 'rgba(170,230,255,' + ((lineBase >> 1) / 255).toFixed(3) + ')';
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(curved[0], curved[1]);
          for (let i = 2; i < curved.length; i += 2) g.lineTo(curved[i], curved[i + 1]);
          g.stroke();
        }
      }
    }

    drawWaves(ctx, mode, elapsed, duration, t) {
      if (this.oceanAlpha > 0.004) {
        this._refreshComposite();
        const g = this.layerCtx, res = this.res;
        g.setTransform(res, 0, 0, res, 0, 0);
        g.globalAlpha = 1;
        g.clearRect(0, 0, W, H);
        g.lineJoin = 'round'; g.lineCap = 'round';

        const n = this.slices, sh = H / n, halfH = H * 0.5;
        const left = [], right = [];
        for (let i = 0; i <= n; i++) {
          const y = i * sh;
          const yn = (y - halfH) / halfH;
          const f = waveOpenFactor(mode, elapsed, duration, yn);
          const slide = f * C.MAX_OCEAN_SLIDE;
          left.push([HW - slide, y]);
          right.push([HW + slide, y]);
        }
        const moving = (mode === 'OPENING' || mode === 'CLOSING');
        this._drawHalf(g, 0, left, t, moving);
        this._drawHalf(g, 1, right, t, moving);

        ctx.save();
        ctx.globalAlpha = clamp(this.oceanAlpha, 0, 1);
        ctx.drawImage(this.layer, 0, 0, W, H);
        ctx.restore();
      }
      this._drawFx(ctx);
    }

    _drawFx(ctx) {
      for (let i = 0; i < this.detached.length; i++) {
        const b = this.detached[i];
        const frac = Math.max(0, b.life / b.maxLife);
        const a = (b.alpha0 * frac) / 255;
        if (a <= 0.004) continue;
        ctx.fillStyle = 'rgba(200,242,255,' + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(240,252,255,' + Math.min(1, a * 1.2).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, Math.max(1, b.r >> 1), 0, TAU); ctx.fill();
      }
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const frac = Math.max(0, p.life / p.maxLife);
        const r = Math.max(1, p.r0 * frac);
        ctx.fillStyle = rgba(p.color, (230 * frac) / 255);
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
      }
      for (let i = 0; i < this.ripples.length; i++) {
        const r = this.ripples[i];
        const frac = r.life / r.max;
        ctx.strokeStyle = 'rgba(160,232,255,' + ((170 * frac) / 255).toFixed(3) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(1, r.r), 0, TAU); ctx.stroke();
      }
    }

    drawTimeoutShadowRing(ctx) {
      if (!this.shadowActive || this.shadowAlpha <= 2) return;
      const A = this.shadowAlpha / 255;
      const cx = this.shadowCenter.x, cy = this.shadowCenter.y;
      const inner = Math.max(1, this.shadowInnerR);
      const g = ctx.createRadialGradient(cx, cy, inner, cx, cy, inner + 60);
      g.addColorStop(0, 'rgba(3,6,16,0)');
      g.addColorStop(25 / 60, 'rgba(3,6,16,' + (A * 0.5).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(3,6,16,' + A.toFixed(3) + ')');
      ctx.save();
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    drawVignette(ctx) { ctx.drawImage(this.vignette, 0, 0, W, H); }

    drawGrain(ctx, t) {
      if (!this._grainPattern) this._grainPattern = ctx.createPattern(this.grain, 'repeat');
      if (!this._grainPattern) return;
      const ox = Math.floor((t * 17) % 96), oy = Math.floor((t * 11) % 96);
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.translate(-ox, -oy);
      ctx.fillStyle = this._grainPattern;
      ctx.fillRect(ox, oy, W, H);
      ctx.restore();
    }
  }

  TB.V = {
    clamp, lerpColor, rgb, rgba, smootherstep, smoothstep, stepSpring,
    waveOpenFactor, mulberry32, makeCanvas, roundRectPath,
    drawOrb, drawShockwaveRing, drawCancelingEchoRing, orbTasks, Particle
  };
  TB.OceanVisuals = OceanVisuals;
})(window.TB);
