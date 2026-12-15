/* ---------------------------------------------------------------------------
   TIDEBOUND · Entities  (port of entities.py)
--------------------------------------------------------------------------- */
(function (TB) {
  'use strict';
  const C = TB.C, V = TB.V;
  const W = C.WIDTH, H = C.HEIGHT, TAU = Math.PI * 2;
  const clamp = V.clamp;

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
    constructor(x, y, radius) {
      this.pos = { x: x, y: y };
      this.radius = radius;
      this.collected = false;
      this.collectAnim = 0;
      this.fadeTimer = 0;
      this.explodeAnim = 0;
    }
    collect() {
      this.collected = true; this.collectAnim = 0.01;
      this.fadeTimer = 0; this.explodeAnim = 0;
    }
    forceExplode() {
      if (this.collected && this.fadeTimer < C.STAR_FADE_DURATION) {
        this.fadeTimer = C.STAR_FADE_DURATION;
        this.explodeAnim = 0.01;
        return true;
      }
      return false;
    }
    update(dt) {
      let started = false;
      if (this.collected) {
        if (this.collectAnim < 1) this.collectAnim = Math.min(1, this.collectAnim + dt * 3.5);
        if (this.fadeTimer < C.STAR_FADE_DURATION) {
          this.fadeTimer = Math.min(C.STAR_FADE_DURATION, this.fadeTimer + dt);
          if (this.fadeTimer >= C.STAR_FADE_DURATION) { this.explodeAnim = 0.01; started = true; }
        } else if (this.explodeAnim > 0 && this.explodeAnim < 1) {
          this.explodeAnim = Math.min(1, this.explodeAnim + dt / C.STAR_EXPLODE_DURATION);
        }
      }
      return started;
    }
    getActiveEcho() {
      if (this.collected && this.explodeAnim > 0 && this.explodeAnim < 1) {
        const base = this.radius * C.STAR_MIN_SHRINK_SCALE;
        return { x: this.pos.x, y: this.pos.y, r: base + this.explodeAnim * C.STAR_EXPLODE_WAVE_RANGE };
      }
      return null;
    }
    drawUncollected(ctx, pulseScale) {
      if (this.collected) return;
      V.drawOrb(ctx, this.pos.x, this.pos.y, this.radius * pulseScale,
        C.STAR_CORE_COLOR, C.STAR_COLOR, 1, false);
    }
    drawCollected(ctx, others) {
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
        V.drawOrb(ctx, px, py, R * shrink * pop,
          C.STAR_COLLECTED_CORE, C.STAR_COLLECTED_COLOR, alpha, false);
        V.drawShockwaveRing(ctx, px, py, R * shrink + anim * 36, anim,
          C.STAR_COLLECTED_COLOR, alpha, 2);
      } else if (this.explodeAnim > 0 && this.explodeAnim < 1) {
        const exp = this.explodeAnim;
        const coreAnim = Math.min(1, exp * 10);
        if (coreAnim < 1) {
          const pop = 1 + 0.55 * (1 - Math.abs(2 * coreAnim - 1));
          V.drawOrb(ctx, px, py, finalBase * pop,
            C.STAR_EXPLODE_CORE, C.STAR_EXPLODE_COLOR, 1 - coreAnim, false);
        }
        const waveR = finalBase + exp * C.STAR_EXPLODE_WAVE_RANGE;
        V.drawCancelingEchoRing(ctx, px, py, waveR, exp, others,
          C.STAR_EXPLODE_COLOR, 1, 2);
      }
    }
  }

  function spawnStars(count, starRadius, minDist, yOffset) {
    yOffset = yOffset || 0;
    const stars = [];
    const maxAttempts = 1500;
    const marginX = Math.max(28, starRadius + 16);
    const minX = Math.min(C.STAR_MIN_X, marginX);
    const maxX = Math.max(C.STAR_MAX_X, W - marginX);
    const minY = C.STAR_MIN_Y + yOffset;
    const maxY = C.STAR_MAX_Y + yOffset;

    function farFromAll(x, y, d) {
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i].pos;
        if (Math.hypot(x - s.x, y - s.y) < d) return false;
      }
      return true;
    }

    for (let idx = 0; idx < count; idx++) {
      let placed = false;
      for (let a = 0; a < maxAttempts && !placed; a++) {
        const x = minX + Math.random() * (maxX - minX);
        const y = minY + Math.random() * (maxY - minY);
        if (farFromAll(x, y, minDist)) { stars.push(new Star(x, y, starRadius)); placed = true; }
      }
      for (let a = 0; a < maxAttempts && !placed; a++) {
        const x = minX + Math.random() * (maxX - minX);
        const y = minY + Math.random() * (maxY - minY);
        if (farFromAll(x, y, starRadius * 2.02)) { stars.push(new Star(x, y, starRadius)); placed = true; }
      }
      if (!placed) {
        const cols = 4, rows = Math.max(1, Math.ceil(count / cols));
        let gx = minX + ((idx % cols) + 0.5) * (maxX - minX) / cols;
        let gy = minY + (Math.floor(idx / cols) + 0.5) * (maxY - minY) / rows;
        gx += Math.random() * 12 - 6; gy += Math.random() * 12 - 6;
        stars.push(new Star(gx, gy, starRadius));
      }
    }
    return stars;
  }

  TB.Mage = Mage;
  TB.Star = Star;
  TB.spawnStars = spawnStars;
})(window.TB);
