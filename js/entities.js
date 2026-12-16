/* ---------------------------------------------------------------------------
   TIDEBOUND · Entities  (port of entities.py)
   Star kinds:
     base  — amber orb; collected → mint fade → red canceling echo
     blue  — identical build, blue palette; collected → mint fade → red echo,
             and summons a 5s mirror Mage across the vertical centre axis
     green — two tangent half orbs spinning on their contact point; collected
             → seeds ONE base star announced by a WHITE echo
     red   — four tangent orbs, same construction four-fold; collected
             → seeds TWO green stars
--------------------------------------------------------------------------- */
(function (TB) {
  'use strict';
  const C = TB.C, V = TB.V;
  const W = C.WIDTH, H = C.HEIGHT, TAU = Math.PI * 2;
  const clamp = V.clamp;

  /* Tangent orbiting cluster inside one star-grade halo. count = 2 or 4. */
  function drawCluster(ctx, cx, cy, radius, angle, alpha, core, glow, count) {
    if (radius <= 0.3 || alpha <= 0) return;
    alpha = clamp(alpha, 0, 1);

    const quad = count >= 4;
    const scale = quad ? C.RED_QUAD_SCALE : C.GREEN_PAIR_SCALE;
    const off = quad ? C.RED_QUAD_OFFSET : C.GREEN_PAIR_OFFSET;
    const n = quad ? 4 : 2;
    const half = radius * scale;
    const orbit = radius * off;

    const outer = radius * C.CLUSTER_GLOW_OUTER;
    const knee = 1 / C.CLUSTER_GLOW_OUTER;
    const peak = C.CLUSTER_GLOW_ALPHA;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, outer);
    grad.addColorStop(0, V.rgba(glow, peak * 0.62 * alpha));
    grad.addColorStop(knee * 0.62, V.rgba(glow, peak * 0.86 * alpha));
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const s = Math.min(1, knee + (1 - knee) * t);
      grad.addColorStop(s, V.rgba(glow, peak * Math.pow(1 - t, 3) * alpha));
    }
    ctx.save();
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(cx, cy, outer, 0, TAU); ctx.fill();
    ctx.restore();

    const step = TAU / n;
    for (let i = 0; i < n; i++) {
      const a = angle + i * step;
      V.drawOrb(ctx, cx + Math.cos(a) * orbit, cy + Math.sin(a) * orbit,
        half, core, glow, alpha, false);
    }
  }

  function drawGreenPair(ctx, cx, cy, radius, angle, alpha, core, glow) {
    drawCluster(ctx, cx, cy, radius, angle, alpha,
      core || C.GREEN_STAR_CORE, glow || C.GREEN_STAR_COLOR, 2);
  }

  function drawRedQuad(ctx, cx, cy, radius, angle, alpha, core, glow) {
    drawCluster(ctx, cx, cy, radius, angle, alpha,
      core || C.RED_STAR_CORE, glow || C.RED_STAR_COLOR, 4);
  }

  /* Uncontrollable mirror of the Mage, reflected across the vertical centre. */
  function drawMirrorMage(ctx, x, y, radius, frac, t, trail) {
    const core = C.MIRROR_CORE_COLOR, glow = C.MIRROR_COLOR;
    const fade = clamp(frac / 0.18, 0, 1);
    const alpha = 0.82 * fade;

    if (trail && trail.length) {
      for (let i = 0; i < trail.length; i++) {
        const p = trail[i];
        const k = (i + 1) / (trail.length + 1);
        V.drawOrb(ctx, p.x, p.y, radius * (0.30 + 0.42 * k), core, glow,
          0.20 * k * fade, true);
      }
    }

    const pulse = 1 + 0.045 * Math.sin(t * 6.2);
    const outer = radius * 2.3;
    const g = ctx.createRadialGradient(ctx === null ? 0 : x, y, 0, x, y, outer);
    g.addColorStop(0, V.rgba(glow, 0.34 * fade));
    g.addColorStop(0.48, V.rgba(glow, 0.20 * fade));
    g.addColorStop(1, V.rgba(glow, 0));
    ctx.save();
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, outer, 0, TAU); ctx.fill();
    ctx.restore();

    V.drawOrb(ctx, x, y, radius * pulse, core, glow, alpha, true);

    const rr = radius + 7;
    ctx.save();
    ctx.strokeStyle = V.rgba(glow, 0.26 * fade);
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.stroke();
    if (frac > 0.002) {
      ctx.strokeStyle = V.rgba(core, 0.9 * fade);
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x, y, rr, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(frac, 0, 1)); ctx.stroke();
    }
    ctx.restore();
  }

  class Mage {
    constructor() {
      this.pos = { x: C.MAGE_START_X, y: C.MAGE_START_Y };
      this.ringCenter = { x: C.MAGE_START_X, y: C.MAGE_START_Y };
      this.vel = { x: 0, y: 0 };
      this.radius = C.MAGE_RADIUS;
      this.attractTimer = 0;
      this.hasCharge = false;
      this.blinkFlash = 0;
      this.blinkOrigin = null;
      this.drowning = false;
      this.drownTimer = 0;
    }

    reset() {
      this.pos.x = C.MAGE_START_X; this.pos.y = C.MAGE_START_Y;
      this.ringCenter.x = C.MAGE_START_X; this.ringCenter.y = C.MAGE_START_Y;
      this.vel.x = 0; this.vel.y = 0;
      this.attractTimer = 0; this.hasCharge = false;
      this.blinkFlash = 0; this.blinkOrigin = null;
      this.drowning = false; this.drownTimer = 0;
    }

    startDrowning() { this.drowning = true; this.drownTimer = 0; }

    updateDrowning(dt) {
      if (this.drowning && this.drownTimer < C.MAGE_DROWN_COLOR_DURATION) {
        this.drownTimer = Math.min(C.MAGE_DROWN_COLOR_DURATION, this.drownTimer + dt);
      }
    }

    advanceBlinkCooldown(seconds) {
      if (this.hasCharge || this.drowning) return;
      this.attractTimer = Math.min(C.MAGE_ATTRACT_PERIOD, this.attractTimer + seconds);
      if (this.attractTimer >= C.MAGE_ATTRACT_PERIOD) {
        this.attractTimer = C.MAGE_ATTRACT_PERIOD;
        this.hasCharge = true;
      }
    }

    consumeTeleportTo(dest) {
      this.blinkOrigin = { x: this.pos.x, y: this.pos.y };
      this.blinkFlash = 0.35;
      this.pos.x = dest.x; this.pos.y = dest.y;
      this.ringCenter.x = dest.x; this.ringCenter.y = dest.y;
      this.vel.x = 0; this.vel.y = 0;
      this.hasCharge = false; this.attractTimer = 0;
    }

    update(isHolding, dt, speedScale, target) {
      if (this.blinkFlash > 0) this.blinkFlash = Math.max(0, this.blinkFlash - dt);

      if (!this.hasCharge && !this.drowning) {
        this.attractTimer += dt;
        if (this.attractTimer >= C.MAGE_ATTRACT_PERIOD) {
          this.attractTimer = C.MAGE_ATTRACT_PERIOD;
          this.hasCharge = true;
        }
      }

      const maxSpd = C.MAGE_MAX_SPEED * speedScale;
      const r = this.radius;

      if (isHolding && maxSpd > 0) {
        const tx = clamp(target.x, r, W - r), ty = clamp(target.y, r, H - r);
        const dx = tx - this.pos.x, dy = ty - this.pos.y;
        const dist = Math.hypot(dx, dy);
        let dvx = 0, dvy = 0;
        if (dist > 0.5) {
          const s = maxSpd * Math.min(1, dist / C.MAGE_SLOW_RADIUS);
          dvx = dx / dist * s; dvy = dy / dist * s;
        }
        const ex = dvx - this.vel.x, ey = dvy - this.vel.y;
        const el = Math.hypot(ex, ey), maxDv = C.MAGE_ACCEL * dt;
        if (el <= maxDv) { this.vel.x = dvx; this.vel.y = dvy; }
        else { this.vel.x += ex / el * maxDv; this.vel.y += ey / el * maxDv; }
      } else {
        const sp = Math.hypot(this.vel.x, this.vel.y);
        if (sp > 0) {
          const drop = C.MAGE_DECEL * dt;
          if (sp <= drop) { this.vel.x = 0; this.vel.y = 0; }
          else { this.vel.x -= this.vel.x / sp * drop; this.vel.y -= this.vel.y / sp * drop; }
        }
      }

      const vl = Math.hypot(this.vel.x, this.vel.y);
      if (vl > maxSpd) {
        if (maxSpd > 0) { this.vel.x = this.vel.x / vl * maxSpd; this.vel.y = this.vel.y / vl * maxSpd; }
        else { this.vel.x = 0; this.vel.y = 0; }
      }

      this.pos.x += this.vel.x * dt;
      this.pos.y += this.vel.y * dt;

      if (this.pos.x < r) { this.pos.x = r; this.vel.x = Math.max(0, this.vel.x); }
      else if (this.pos.x > W - r) { this.pos.x = W - r; this.vel.x = Math.min(0, this.vel.x); }
      if (this.pos.y < r) { this.pos.y = r; this.vel.y = Math.max(0, this.vel.y); }
      else if (this.pos.y > H - r) { this.pos.y = H - r; this.vel.y = Math.min(0, this.vel.y); }

      if (dt > 0) {
        const a = 1 - Math.exp(-dt / 0.2);
        this.ringCenter.x += (this.pos.x - this.ringCenter.x) * a;
        this.ringCenter.y += (this.pos.y - this.ringCenter.y) * a;
      }
    }

    draw(ctx) {
      const drownT = this.drowning ? Math.min(1, this.drownTimer / C.MAGE_DROWN_COLOR_DURATION) : 0;
      const core = V.lerpColor(C.MAGE_CORE_COLOR, C.MAGE_WASHED_CORE_COLOR, drownT);
      const glow = V.lerpColor(C.MAGE_COLOR, C.MAGE_WASHED_GLOW_COLOR, drownT);
      const cx = this.pos.x, cy = this.pos.y;

      if (this.blinkFlash > 0 && this.blinkOrigin) {
        const frac = this.blinkFlash / 0.35;
        ctx.save();
        ctx.strokeStyle = V.rgba(core, (150 / 255) * frac);
        ctx.lineWidth = Math.max(1, 5 * frac);
        ctx.beginPath();
        ctx.moveTo(this.blinkOrigin.x, this.blinkOrigin.y);
        ctx.lineTo(cx, cy); ctx.stroke();
        ctx.fillStyle = V.rgba(glow, (140 / 255) * frac);
        ctx.beginPath();
        ctx.arc(this.blinkOrigin.x, this.blinkOrigin.y, Math.max(2, this.radius * frac), 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      const ringFade = 1 - Math.min(1, drownT * 2.5);
      if (!this.hasCharge && ringFade > 0.01) {
        const p = Math.min(1, this.attractTimer / C.MAGE_ATTRACT_PERIOD);
        const rr = C.MAGE_ATTRACT_START_RADIUS - p * (C.MAGE_ATTRACT_START_RADIUS - this.radius);
        const fadeIn = Math.min(1, p / 0.12);
        const absorbOut = Math.min(1, (1 - p) / 0.06);
        const a = (128 / 255) * fadeIn * absorbOut * ringFade;
        if (a > 0.008 && rr > this.radius) {
          ctx.save();
          ctx.strokeStyle = V.rgba(glow, a * 0.5);
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(this.ringCenter.x, this.ringCenter.y, rr + 3, 0, TAU); ctx.stroke();
          ctx.strokeStyle = V.rgba(core, a);
          ctx.lineWidth = 5;
          ctx.beginPath(); ctx.arc(this.ringCenter.x, this.ringCenter.y, rr, 0, TAU); ctx.stroke();
          ctx.restore();
        }
      } else if (this.hasCharge && ringFade > 0.01) {
        const hr = this.radius + 6;
        ctx.save();
        ctx.strokeStyle = V.rgba(glow, (75 / 255) * ringFade);
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(cx, cy, hr + 2, 0, TAU); ctx.stroke();
        ctx.strokeStyle = V.rgba(core, (185 / 255) * ringFade);
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(cx, cy, hr, 0, TAU); ctx.stroke();
        ctx.restore();
      }

      V.drawOrb(ctx, cx, cy, this.radius, C.MAGE_CORE_COLOR, C.MAGE_COLOR, 1, true);
      if (drownT > 0) {
        V.drawOrb(ctx, cx, cy, this.radius, C.MAGE_WASHED_CORE_COLOR, C.MAGE_WASHED_GLOW_COLOR, drownT, true);
      }
    }
  }

  class Star {
    constructor(x, y, radius, kind) {
      this.pos = { x: x, y: y };
      this.radius = radius;
      this.kind = (kind === 'green' || kind === 'blue' || kind === 'red') ? kind : 'base';
      this.collected = false;
      this.collectAnim = 0;
      this.fadeTimer = 0;
      this.explodeAnim = 0;
      this.spent = false;
      this.seedEcho = 0;
      this.seedFlash = 0;
      this.spawnAnim = 1;
      this.spin = Math.random() * TAU;
    }

    get isGreen() { return this.kind === 'green'; }
    get isBlue() { return this.kind === 'blue'; }
    get isRed() { return this.kind === 'red'; }
    get isCluster() { return this.kind === 'green' || this.kind === 'red'; }
    get spendsItself() { return this.isCluster; }

    spinAngle(t) {
      const period = this.isRed ? C.RED_SPIN_PERIOD : C.GREEN_SPIN_PERIOD;
      return this.spin + (t || 0) * (TAU / period);
    }

    collect() {
      this.collected = true; this.collectAnim = 0.01;
      this.fadeTimer = 0; this.explodeAnim = 0;
    }

    markSeeded() {
      this.seedEcho = 0.01;
      this.seedFlash = 1;
      this.spawnAnim = 0;
    }

    forceExplode() {
      if (this.spendsItself || this.spent) return false;
      if (this.collected && this.fadeTimer < C.STAR_FADE_DURATION) {
        this.fadeTimer = C.STAR_FADE_DURATION;
        this.explodeAnim = 0.01;
        return true;
      }
      return false;
    }

    update(dt) {
      let started = false;

      if (this.spawnAnim < 1) this.spawnAnim = Math.min(1, this.spawnAnim + dt * 2.6);
      if (this.seedFlash > 0) this.seedFlash = Math.max(0, this.seedFlash - dt * 2.2);
      if (this.seedEcho > 0 && this.seedEcho < 1) {
        this.seedEcho = Math.min(1, this.seedEcho + dt / C.STAR_EXPLODE_DURATION);
      }

      if (this.collected) {
        if (this.collectAnim < 1) this.collectAnim = Math.min(1, this.collectAnim + dt * 3.5);
        if (this.fadeTimer < C.STAR_FADE_DURATION) {
          this.fadeTimer = Math.min(C.STAR_FADE_DURATION, this.fadeTimer + dt);
          if (this.fadeTimer >= C.STAR_FADE_DURATION) {
            if (this.spendsItself) { this.spent = true; this.explodeAnim = 0; }
            else { this.explodeAnim = 0.01; started = true; }
          }
        } else if (this.explodeAnim > 0 && this.explodeAnim < 1) {
          this.explodeAnim = Math.min(1, this.explodeAnim + dt / C.STAR_EXPLODE_DURATION);
        }
      }
      return started;
    }

    collectEchoes(out, idx) {
      if (this.seedEcho > 0 && this.seedEcho < 1) {
        const base = this.radius * C.STAR_MIN_SHRINK_SCALE;
        out.push({
          i: idx, x: this.pos.x, y: this.pos.y,
          r: base + this.seedEcho * C.STAR_EXPLODE_WAVE_RANGE,
          anim: this.seedEcho, color: C.SEED_ECHO_COLOR, width: 2
        });
      }
      if (!this.spendsItself && this.collected && this.explodeAnim > 0 && this.explodeAnim < 1) {
        const base = this.radius * C.STAR_MIN_SHRINK_SCALE;
        out.push({
          i: idx, x: this.pos.x, y: this.pos.y,
          r: base + this.explodeAnim * C.STAR_EXPLODE_WAVE_RANGE,
          anim: this.explodeAnim, color: C.STAR_EXPLODE_COLOR, width: 2
        });
      }
    }

    _spawnPop() {
      const a = this.spawnAnim;
      if (a >= 1) return 1;
      return (0.35 + 0.65 * V.smootherstep(a)) * (1 + 0.45 * (1 - Math.abs(2 * a - 1)));
    }

    _clusterColors() {
      return this.isRed
        ? [C.RED_STAR_CORE, C.RED_STAR_COLOR, 4]
        : [C.GREEN_STAR_CORE, C.GREEN_STAR_COLOR, 2];
    }

    drawUncollected(ctx, pulseScale, t) {
      if (this.collected) return;
      const pop = this._spawnPop();

      if (this.isCluster) {
        const period = this.isRed ? C.RED_PULSE_PERIOD : C.GREEN_PULSE_PERIOD;
        const gp = 0.5 * (1 - Math.cos((TAU * t) / period));
        const gs = 0.92 + 0.16 * gp;
        const cc = this._clusterColors();
        drawCluster(ctx, this.pos.x, this.pos.y, this.radius * gs * pop,
          this.spinAngle(t), 1, cc[0], cc[1], cc[2]);
      } else if (this.isBlue) {
        V.drawOrb(ctx, this.pos.x, this.pos.y, this.radius * pulseScale * pop,
          C.BLUE_STAR_CORE, C.BLUE_STAR_COLOR, 1, false);
      } else {
        V.drawOrb(ctx, this.pos.x, this.pos.y, this.radius * pulseScale * pop,
          C.STAR_CORE_COLOR, C.STAR_COLOR, 1, false);
      }
    }

    drawSeedFlash(ctx) {
      if (this.seedFlash <= 0) return;
      const f = this.seedFlash;
      const base = this.radius * C.STAR_MIN_SHRINK_SCALE;
      V.drawOrb(ctx, this.pos.x, this.pos.y, base * (1.1 + 2.0 * f),
        C.SEED_ECHO_CORE, C.SEED_ECHO_COLOR, f, false);
      V.drawShockwaveRing(ctx, this.pos.x, this.pos.y,
        base + (1 - f) * 46, 1 - f, C.SEED_ECHO_COLOR, f, 2);
    }

    drawCollected(ctx, t) {
      if (!this.collected) return;
      const R = this.radius;
      const finalBase = R * C.STAR_MIN_SHRINK_SCALE;
      const px = this.pos.x, py = this.pos.y;

      if (this.fadeTimer < C.STAR_FADE_DURATION) {
        const fp = this.fadeTimer / C.STAR_FADE_DURATION;
        const alpha = 1 - fp;
        const shrink = 1 - fp * (1 - C.STAR_MIN_SHRINK_SCALE);
        const anim = this.collectAnim;
        const pop = 1 + 0.35 * (1 - Math.abs(2 * anim - 1));

        if (this.isCluster) {
          const cc = this._clusterColors();
          drawCluster(ctx, px, py, R * shrink * pop, this.spinAngle(t), alpha, cc[0], cc[1], cc[2]);
          V.drawShockwaveRing(ctx, px, py, R * shrink + anim * 36, anim, cc[1], alpha, 2);
        } else {
          V.drawOrb(ctx, px, py, R * shrink * pop,
            C.STAR_COLLECTED_CORE, C.STAR_COLLECTED_COLOR, alpha, false);
          V.drawShockwaveRing(ctx, px, py, R * shrink + anim * 36, anim,
            C.STAR_COLLECTED_COLOR, alpha, 2);
        }
      } else if (!this.spendsItself && this.explodeAnim > 0 && this.explodeAnim < 1) {
        const coreAnim = Math.min(1, this.explodeAnim * 10);
        if (coreAnim < 1) {
          const pop = 1 + 0.55 * (1 - Math.abs(2 * coreAnim - 1));
          V.drawOrb(ctx, px, py, finalBase * pop,
            C.STAR_EXPLODE_CORE, C.STAR_EXPLODE_COLOR, 1 - coreAnim, false);
        }
      }
    }
  }

  function spawnBounds(starRadius, yOffset) {
    const marginX = Math.max(28, starRadius + 16);
    return {
      minX: Math.min(C.STAR_MIN_X, marginX),
      maxX: Math.max(C.STAR_MAX_X, W - marginX),
      minY: C.STAR_MIN_Y + (yOffset || 0),
      maxY: C.STAR_MAX_Y + (yOffset || 0)
    };
  }

  function spawnStars(count, starRadius, minDist, yOffset, greenCount, blueCount, redCount) {
    yOffset = yOffset || 0;
    const stars = [];
    const maxAttempts = 1500;
    const b = spawnBounds(starRadius, yOffset);

    const kinds = [];
    for (let i = 0; i < count; i++) kinds.push('base');
    for (let i = 0; i < Math.max(0, greenCount | 0); i++) kinds.push('green');
    for (let i = 0; i < Math.max(0, blueCount | 0); i++) kinds.push('blue');
    for (let i = 0; i < Math.max(0, redCount | 0); i++) kinds.push('red');
    for (let i = kinds.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = kinds[i]; kinds[i] = kinds[j]; kinds[j] = tmp;
    }

    function farFromAll(x, y, d) {
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i].pos;
        if (Math.hypot(x - s.x, y - s.y) < d) return false;
      }
      return true;
    }

    for (let idx = 0; idx < kinds.length; idx++) {
      let placed = false;
      for (let a = 0; a < maxAttempts && !placed; a++) {
        const x = b.minX + Math.random() * (b.maxX - b.minX);
        const y = b.minY + Math.random() * (b.maxY - b.minY);
        if (farFromAll(x, y, minDist)) { stars.push(new Star(x, y, starRadius, kinds[idx])); placed = true; }
      }
      for (let a = 0; a < maxAttempts && !placed; a++) {
        const x = b.minX + Math.random() * (b.maxX - b.minX);
        const y = b.minY + Math.random() * (b.maxY - b.minY);
        if (farFromAll(x, y, starRadius * 2.02)) { stars.push(new Star(x, y, starRadius, kinds[idx])); placed = true; }
      }
      if (!placed) {
        const cols = 4, rows = Math.max(1, Math.ceil(kinds.length / cols));
        let gx = b.minX + ((idx % cols) + 0.5) * (b.maxX - b.minX) / cols;
        let gy = b.minY + (Math.floor(idx / cols) + 0.5) * (b.maxY - b.minY) / rows;
        gx += Math.random() * 12 - 6; gy += Math.random() * 12 - 6;
        stars.push(new Star(gx, gy, starRadius, kinds[idx]));
      }
    }
    return stars;
  }

  function findSpawnSpot(stars, starRadius, minDist, avoid, avoidDist) {
    const b = spawnBounds(starRadius, 0);
    const spanX = b.maxX - b.minX, spanY = b.maxY - b.minY;

    function clear(x, y, d, skipAvoid) {
      if (!skipAvoid && avoid && Math.hypot(x - avoid.x, y - avoid.y) < avoidDist) return false;
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i].pos;
        if (Math.hypot(x - s.x, y - s.y) < d) return false;
      }
      return true;
    }

    for (let a = 0; a < 900; a++) {
      const x = b.minX + Math.random() * spanX, y = b.minY + Math.random() * spanY;
      if (clear(x, y, minDist, false)) return { x: x, y: y };
    }
    for (let a = 0; a < 900; a++) {
      const x = b.minX + Math.random() * spanX, y = b.minY + Math.random() * spanY;
      if (clear(x, y, starRadius * 2.02, false)) return { x: x, y: y };
    }
    for (let a = 0; a < 600; a++) {
      const x = b.minX + Math.random() * spanX, y = b.minY + Math.random() * spanY;
      if (clear(x, y, starRadius * 2.02, true)) return { x: x, y: y };
    }

    let best = { x: b.minX + spanX * 0.5, y: b.minY + spanY * 0.5 }, bestScore = -1;
    for (let a = 0; a < 160; a++) {
      const x = b.minX + Math.random() * spanX, y = b.minY + Math.random() * spanY;
      let nearest = Infinity;
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i].pos;
        const d = Math.hypot(x - s.x, y - s.y);
        if (d < nearest) nearest = d;
      }
      if (avoid) nearest = Math.min(nearest, Math.hypot(x - avoid.x, y - avoid.y));
      if (nearest > bestScore) { bestScore = nearest; best = { x: x, y: y }; }
    }
    return best;
  }

  TB.Mage = Mage;
  TB.Star = Star;
  TB.spawnStars = spawnStars;
  TB.findSpawnSpot = findSpawnSpot;
  TB.drawCluster = drawCluster;
  TB.drawGreenPair = drawGreenPair;
  TB.drawRedQuad = drawRedQuad;
  TB.drawMirrorMage = drawMirrorMage;
})(window.TB);
