/* ---------------------------------------------------------------------------
   TIDEBOUND · Game state machine  (port of main.py :: Game)
--------------------------------------------------------------------------- */
(function (TB) {
  'use strict';
  const C = TB.C, V = TB.V;
  const W = C.WIDTH, H = C.HEIGHT, TAU = Math.PI * 2;
  const clamp = V.clamp;
  const hit = TB.hitRect;

  function round4(v) { return Math.round(v * 10000) / 10000; }

  function difficultyParams(d) {
    const above = Math.max(0, round4(d - 1));
    const tiers = Math.floor((above + 1e-6) / 0.3);
    const count = C.BASE_NUM_STARS + tiers;
    const sizeScale = Math.pow(0.9, tiers);
    const radius = Math.max(8, C.BASE_STAR_RADIUS * sizeScale);
    const minDist = Math.max(radius * 2.15, C.BASE_MIN_STAR_DIST * sizeScale);
    const speedMult = 1 + 0.1 * (above / 0.2);

    const aboveGreen = Math.max(0, round4(d - C.GREEN_DIFFICULTY_START));
    const green = Math.floor((aboveGreen + 1e-6) / C.GREEN_DIFFICULTY_STEP);

    const aboveSpecial = round4(d - C.SPECIAL_DIFFICULTY_START);
    const special = aboveSpecial >= -1e-6
      ? Math.floor(aboveSpecial + 1e-6) + 1
      : 0;

    return {
      count: count, radius: radius, minDist: minDist, speedMult: speedMult,
      green: green, blue: special, red: special
    };
  }
  function timerTier(d) {
    const above = Math.max(0, round4(d - 1));
    return Math.floor((above + 1e-6) / 0.5);
  }

  class Game {
    constructor(display, scenes, ocean, sounds) {
      this.display = display;
      this.scenes = scenes;
      this.ocean = ocean;
      this.sounds = sounds;

      const cfg = TB.Storage.loadConfig();
      const scores = TB.Storage.loadScores();

      this.blinkMode = cfg.blink_mode;
      this.blinkTapGuard = cfg.blink_tap_guard;
      this.preset = cfg.preset;
      this.bestStars = scores.best_stars;
      this.bestWave = scores.best_wave;
      this.newBest = false;

      this.mage = new TB.Mage();
      this.paused = false;
      this.pausePage = 'PAUSE';
      this.draggingVolume = false;
      this.pressStartTime = null;
      this.lastValidTapTime = -999;
      this.ignoreUntilRelease = false;
      this.overlayTime = 0;
      this.shake = 0;
      this.hudFlash = 0;
      this.toasts = [];
      this.seededCount = 0;
      this.specialRemaining = { green: 0, blue: 0, red: 0 };
      this.mirror = null;
      this.audioRate = 1;
      this._prevOpenF = 0;
      this.reducedMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      this.stars = [];
      this.reset();
      this.state = 'START';
    }

    get presetDef() { return C.PRESETS[this.preset] || C.PRESETS.standard; }

    reset() {
      const pd = this.presetDef;
      this.state = 'INITIAL_MEMORIZE';
      this.paused = false;
      this.pausePage = 'PAUSE';
      this.draggingVolume = false;
      this.gameDifficulty = pd.start;
      this.phaseTimer = 0;
      this.totalTime = 0;
      this.roundTimeLimit = pd.base;
      this.roundTimer = this.roundTimeLimit;
      this.lastTimerTier = timerTier(this.gameDifficulty);
      this.cameraBaseY = 0; this.cameraY = 0; this.cameraVelY = 0; this.cameraZoom = 1;
      this.shake = 0;
      this.hudFlash = 0;
      this.toasts.length = 0;
      this.seededCount = 0;
      this.mirror = null;
      this._prevOpenF = 0;
      this.msgSeed = false;
      this.msgRed = false;
      this.msgBlue = false;

      const p = difficultyParams(this.gameDifficulty);
      this.waveStarRadius = p.radius;
      this.waveMinDist = p.minDist;
      this.audioRate = clamp(p.speedMult, 1, C.TIDE_RATE_MAX);

      this.sounds.resetCombo();
      this.mage.reset();
      this.ocean.reset();
      this.ocean.resetTimeoutCues(this.mage.pos);
      this.stars = TB.spawnStars(p.count, p.radius, p.minDist, 0, p.green, p.blue, p.red);
      this.waveStarCount = this.stars.length;
      this._refreshSpecials();

      this.collectedCount = 0;
      this.totalCollected = 0;
      this.currentWave = 1;
      this.newBest = false;
      this.waveMode = 'CLOSED';
      this.waveElapsed = 0;
      this.waveDuration = 1;
      this.pressStartTime = null;
      this.lastValidTapTime = -999;
      this.ignoreUntilRelease = false;
    }

    _refreshSpecials() {
      let g = 0, b = 0, r = 0;
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        if (s.collected) continue;
        if (s.isGreen) g++;
        else if (s.isBlue) b++;
        else if (s.isRed) r++;
      }
      this.specialRemaining.green = g;
      this.specialRemaining.blue = b;
      this.specialRemaining.red = r;
    }

    canPause() { return this.state !== 'START' && this.state !== 'GAME_OVER'; }

    togglePause() {
      if (!this.canPause()) return;
      this.paused = !this.paused;
      this.draggingVolume = false;
      if (this.paused) {
        this.pausePage = 'PAUSE';
        this.sounds.stopTideMotion();
        this.sounds.stopTimeoutHum(false);
      }
    }

    quitToTitle() {
      this.sounds.stopTideMotion();
      this.sounds.stopTimeoutHum(false);
      this.reset();
      this.state = 'START';
      this.paused = false;
    }

    saveConfig() {
      TB.Storage.saveConfig({
        master_volume: this.sounds.masterVolume,
        muted: this.sounds.muted,
        blink_mode: this.blinkMode,
        blink_tap_guard: this.blinkTapGuard,
        preset: this.preset
      });
    }

    recordPersonalBest() {
      let updated = false;
      if (this.totalCollected > this.bestStars) {
        this.bestStars = this.totalCollected; this.newBest = true; updated = true;
      }
      if (this.currentWave > this.bestWave) { this.bestWave = this.currentWave; updated = true; }
      if (updated) TB.Storage.saveScores(this.bestStars, this.bestWave);
    }

    syncRoundTimer() {
      const tier = timerTier(this.gameDifficulty);
      const base = this.presetDef.base;
      if (tier > this.lastTimerTier) {
        for (let i = this.lastTimerTier; i < tier; i++) this.roundTimeLimit *= 0.9;
        this.lastTimerTier = tier;
      } else if (tier < this.lastTimerTier) {
        this.roundTimeLimit = base * Math.pow(0.9, tier);
        this.lastTimerTier = tier;
      }
    }

    applySliderX(x) {
      const tw = 270, tx = W / 2 - tw / 2;
      const vol = clamp((x - tx) / tw, 0, 1);
      if (this.sounds.muted && vol > 0) this.sounds.toggleMute();
      this.sounds.setMasterVolume(vol);
      this.saveConfig();
    }

    toggleMute() { this.sounds.toggleMute(); this.saveConfig(); }

    addShake(amount) {
      if (this.reducedMotion) return;
      this.shake = Math.min(4, this.shake + amount);
    }

    pushToast(text, color) {
      this.toasts.push({ text: text, color: color, life: 2.4, max: 2.4 });
      if (this.toasts.length > 3) this.toasts.shift();
    }

    /* ---------------- seeding & mirror ---------------- */
    _burst(x, y, colorA, colorB, n) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, sp = 60 + Math.random() * 165;
        this.ocean.particles.push(new V.Particle(
          x, y, Math.cos(a) * sp, Math.sin(a) * sp,
          0.38 + Math.random() * 0.34, 1.4 + Math.random() * 2.4,
          Math.random() < 0.45 ? colorA : colorB, 30, 2.0));
      }
      this.ocean.ripples.push({ x: x, y: y, r: 7, life: 0.45, max: 0.45 });
      if (this.ocean.particles.length > C.MAX_PARTICLES) {
        this.ocean.particles.splice(0, this.ocean.particles.length - C.MAX_PARTICLES);
      }
    }

    _spawnChild(kind) {
      const spot = TB.findSpawnSpot(this.stars, this.waveStarRadius, this.waveMinDist,
        this.mage.pos, C.SEED_MIN_MAGE_DIST);
      const child = new TB.Star(spot.x, spot.y, this.waveStarRadius, kind);
      child.markSeeded();
      this.stars.push(child);
      this.waveStarCount++;
      this.seededCount++;
      this.hudFlash = 1;
      this._burst(spot.x, spot.y,
        kind === 'green' ? C.GREEN_STAR_RING : C.GREEN_STAR_CORE, C.SEED_ECHO_COLOR, 16);
      this.sounds.playSeedEcho();
      this.addShake(1.1);
    }

    _resolveGreen() {
      this._spawnChild('base');
      if (!this.msgSeed) {
        this.msgSeed = true;
        this.pushToast('GREEN STAR — NEW STAR SEEDED', C.GREEN_STAR_RING);
      }
    }

    _resolveRed() {
      for (let i = 0; i < C.RED_SEED_COUNT; i++) this._spawnChild('green');
      if (!this.msgRed) {
        this.msgRed = true;
        this.pushToast('RED STAR — TWO GREEN STARS SEEDED', C.RED_STAR_RING);
      }
    }

    _resolveBlue() {
      const fresh = !this.mirror;
      this.mirror = {
        life: C.MIRROR_DURATION, max: C.MIRROR_DURATION,
        x: W - this.mage.pos.x, y: this.mage.pos.y,
        trail: []
      };
      this._burst(this.mirror.x, this.mirror.y, C.MIRROR_CORE_COLOR, C.BLUE_STAR_COLOR, 18);
      this.hudFlash = 1;
      this.addShake(1.2);
      if (!this.msgBlue) {
        this.msgBlue = true;
        this.pushToast('BLUE STAR — MIRROR MAGE FOR 5s', C.BLUE_STAR_RING);
      } else if (!fresh) {
        this.pushToast('MIRROR REFRESHED', C.BLUE_STAR_RING);
      }
    }

    _updateMirror(dt) {
      const m = this.mirror;
      if (!m) return;
      m.life -= dt;
      if (m.life <= 0) {
        this._burst(m.x, m.y, C.MIRROR_CORE_COLOR, C.MIRROR_COLOR, 10);
        this.mirror = null;
        return;
      }
      m.x = W - this.mage.pos.x;
      m.y = this.mage.pos.y;
      m.trail.push({ x: m.x, y: m.y });
      while (m.trail.length > C.MIRROR_TRAIL) m.trail.shift();
    }

    tryTeleport() {
      if (!this.mage.hasCharge || this.state !== 'COLLECT' || this.paused) return false;
      let best = null, bestD = Infinity;
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        if (s.collected) continue;
        const dx = s.pos.x - this.mage.pos.x, dy = s.pos.y - this.mage.pos.y;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = s; }
      }
      if (!best) return false;
      const ox = this.mage.pos.x, oy = this.mage.pos.y;
      this.mage.consumeTeleportTo(best.pos);
      this.ocean.onPress(ox, oy);
      this.ocean.onPress(best.pos.x, best.pos.y);
      if (this.mirror) {
        this.mirror.x = W - this.mage.pos.x;
        this.mirror.y = this.mage.pos.y;
        this.mirror.trail.length = 0;
      }
      return true;
    }

    _blinkInput() {
      if (this.blinkMode === 'tap') this.tryTeleport();
      else {
        if (this.totalTime - this.lastValidTapTime <= 0.32) {
          this.lastValidTapTime = -999; this.tryTeleport();
        } else this.lastValidTapTime = this.totalTime;
      }
    }

    /* ---------------- events ---------------- */
    handleEvents() {
      const evs = this.display.pollEvents();
      for (let i = 0; i < evs.length; i++) {
        const e = evs[i], p = e.pos;
        if (e.type === 'down') this._onDown(p);
        else if (e.type === 'up') this._onUp(p);
        else if (e.type === 'move') {
          if (this.paused && this.pausePage === 'SETTINGS' && this.draggingVolume) this.applySliderX(p.x);
        }
      }
    }

    _onDown(p) {
      const S = this.scenes;
      if (hit(S.muteRect, p)) { this.ignoreUntilRelease = true; this.toggleMute(); return; }
      if (hit(S.pauseRect, p) && this.canPause()) { this.ignoreUntilRelease = true; this.togglePause(); return; }

      if (this.paused) {
        this.ignoreUntilRelease = true;
        if (this.pausePage === 'PAUSE') {
          if (hit(S.menuBtnRect, p)) this.pausePage = 'MENU';
          else this.paused = false;
        } else if (this.pausePage === 'MENU') {
          if (hit(S.menuTutorialRect, p)) this.pausePage = 'TUTORIAL';
          else if (hit(S.menuSettingsRect, p)) this.pausePage = 'SETTINGS';
          else if (hit(S.menuRestartRect, p)) this.reset();
          else if (hit(S.menuQuitRect, p)) this.quitToTitle();
          else if (hit(S.menuBackRect, p)) this.pausePage = 'PAUSE';
        } else if (this.pausePage === 'TUTORIAL') {
          this.pausePage = 'MENU';
        } else if (this.pausePage === 'SETTINGS') {
          if (hit(S.settingsSliderRect, p)) { this.draggingVolume = true; this.applySliderX(p.x); }
          else if (hit(S.settingsMuteRect, p)) this.toggleMute();
          else if (hit(S.settingsBlinkRect, p)) {
            this.blinkMode = this.blinkMode === 'tap' ? 'double_tap' : 'tap';
            this.lastValidTapTime = -999; this.saveConfig();
          } else if (hit(S.settingsGuardRect, p)) {
            this.blinkTapGuard = !this.blinkTapGuard;
            this.lastValidTapTime = -999; this.saveConfig();
          } else if (hit(S.settingsBackRect, p)) { this.draggingVolume = false; this.pausePage = 'MENU'; }
          else {
            for (let k = 0; k < S.settingsPresetRects.length; k++) {
              if (hit(S.settingsPresetRects[k], p)) { this.preset = C.PRESET_ORDER[k]; this.saveConfig(); break; }
            }
          }
        }
        return;
      }

      if (this.state === 'START') { this.ignoreUntilRelease = true; this.reset(); return; }
      if (this.state === 'GAME_OVER') {
        this.ignoreUntilRelease = true;
        if (hit(S.gameoverQuitRect, p)) this.quitToTitle();
        else this.reset();
        return;
      }

      if (!this.ignoreUntilRelease) {
        this.pressStartTime = this.totalTime;
        this.ocean.onPress(p.x, p.y);
        if (!this.blinkTapGuard) this._blinkInput();
        else this.lastValidTapTime = this.totalTime;
      }
    }

    _onUp(p) {
      if (this.blinkTapGuard && this.pressStartTime !== null &&
          !this.ignoreUntilRelease && !this.paused && this.state === 'COLLECT') {
        if (this.totalTime - this.pressStartTime <= 0.18) this._blinkInput();
      }
      this.pressStartTime = null;
      this.draggingVolume = false;
      this.ignoreUntilRelease = false;
    }

    onKey(key) {
      const k = key.toLowerCase();
      if (k === 'm') { this.toggleMute(); return; }
      if (k === 'escape' || k === 'p') {
        if (this.paused && this.pausePage !== 'PAUSE') { this.pausePage = 'PAUSE'; return; }
        this.togglePause(); return;
      }
      if (k === 'r') {
        if (this.paused || this.state === 'GAME_OVER') this.reset();
        return;
      }
      if (k === 'enter' || k === ' ') {
        if (this.state === 'START' || this.state === 'GAME_OVER') this.reset();
        else if (this.paused) this.paused = false;
      }
    }

    /* ---------------- update ---------------- */
    update(dt, rawDt) {
      this.overlayTime += rawDt;
      const mouseDown = this.display.pointerHeld();
      if (!mouseDown) this.ignoreUntilRelease = false;

      for (let i = this.toasts.length - 1; i >= 0; i--) {
        this.toasts[i].life -= rawDt;
        if (this.toasts[i].life <= 0) this.toasts.splice(i, 1);
      }
      this.hudFlash = Math.max(0, this.hudFlash - rawDt * 1.7);

      if (this.paused) {
        this.sounds.driveTide(0, 0, false);
        this.sounds.update(0);
        return;
      }

      const target = this.display.pointerPos();
      this.totalTime += dt;
      this.sounds.update(dt);
      this.shake = Math.max(0, this.shake - rawDt * 22);

      let exploded = 0;
      for (let i = 0; i < this.stars.length; i++) if (this.stars[i].update(dt)) exploded++;
      if (exploded > 0) { this.sounds.playStarExplosion(exploded); this.addShake(1.1 + 0.25 * exploded); }

      const idle = C.IDLE_DRIFT_AMP * (
        0.72 * Math.sin((TAU * this.totalTime) / C.IDLE_DRIFT_PERIOD) +
        0.28 * Math.sin((TAU * this.totalTime) / (C.IDLE_DRIFT_PERIOD * 0.43))
      );
      const desiredCamY = this.cameraBaseY + idle;
      const prevCamY = this.cameraY;
      const sp = V.stepSpring(this.cameraY, this.cameraVelY, desiredCamY, C.CAMERA_OMEGA, dt);
      this.cameraY = sp[0]; this.cameraVelY = sp[1];
      const camDelta = this.cameraY - prevCamY;

      for (let i = 0; i < this.stars.length; i++) this.stars[i].pos.y += camDelta;

      if (this.state !== 'GAME_OVER' && this.state !== 'START') {
        this.mage.pos.y = clamp(this.mage.pos.y + camDelta, this.mage.radius, H - this.mage.radius);
        this.mage.ringCenter.y += camDelta;
        if (this.mage.blinkOrigin) this.mage.blinkOrigin.y += camDelta;
      }

      this.waveMode = 'CLOSED';
      this.waveElapsed = 0;
      this.waveDuration = 1;
      const holding = mouseDown && !this.ignoreUntilRelease;

      switch (this.state) {
        case 'START':
          this.cameraZoom = 1;
          break;

        case 'INITIAL_MEMORIZE': {
          this.cameraZoom = 1;
          this.mage.update(holding, dt, C.FIRST_LEVEL_MEMORIZE_SCALE, target);
          this.phaseTimer += dt;
          const t = this.phaseTimer;
          if (t < C.OPEN_SLIDE_DURATION) {
            this.waveMode = 'OPENING'; this.waveElapsed = t;
            this.waveDuration = C.OPEN_SLIDE_DURATION; this.ocean.oceanAlpha = 1;
          } else if (t < C.OPEN_SLIDE_DURATION + C.HOLD_OPEN_DURATION) {
            this.waveMode = 'OPEN';
            this.ocean.oceanAlpha = 1 - V.smootherstep((t - C.OPEN_SLIDE_DURATION) / C.OCEAN_SIDE_FADE_OUT_DURATION);
          } else if (t < C.OPEN_SLIDE_DURATION + C.HOLD_OPEN_DURATION + C.CLOSE_SLIDE_DURATION) {
            this.waveMode = 'CLOSING';
            this.waveElapsed = t - (C.OPEN_SLIDE_DURATION + C.HOLD_OPEN_DURATION);
            this.waveDuration = C.CLOSE_SLIDE_DURATION;
            this.ocean.oceanAlpha = V.smootherstep(this.waveElapsed / C.OCEAN_CENTER_FADE_IN_DURATION);
          } else {
            this._enterCollect();
          }
          break;
        }

        case 'COLLECT': {
          this.waveMode = 'CLOSED';
          this.mage.update(holding, dt, 1, target);
          this._updateMirror(dt);
          this.roundTimer = Math.max(0, this.roundTimer - dt);
          this.sounds.updateTimeoutHum(this.roundTimer);

          if (this.roundTimer <= 6) {
            const u = clamp((6 - this.roundTimer) / 4, 0, 1);
            this.cameraZoom = 1 + 0.25 * (u * u * (3 - 2 * u));
          } else this.cameraZoom = 1;

          const picked = [];
          const grab = function (px, py) {
            for (let i = 0; i < this.stars.length; i++) {
              const s = this.stars[i];
              if (s.collected) continue;
              if (Math.hypot(px - s.pos.x, py - s.pos.y) <= this.mage.radius + s.radius) {
                s.collect();
                this.mage.advanceBlinkCooldown(0.25);
                this.sounds.playStarPickup();
                this.ocean.pickupBurst(s.pos.x, s.pos.y);
                this.collectedCount++; this.totalCollected++;
                picked.push(s);
                this.recordPersonalBest();
              }
            }
          }.bind(this);

          grab(this.mage.pos.x, this.mage.pos.y);
          if (this.mirror) grab(this.mirror.x, this.mirror.y);

          for (let i = 0; i < picked.length; i++) {
            const s = picked[i];
            if (s.isGreen) this._resolveGreen();
            else if (s.isRed) this._resolveRed();
            else if (s.isBlue) this._resolveBlue();
          }
          if (picked.length) this._refreshSpecials();

          if (this.collectedCount >= this.waveStarCount) {
            let forced = 0;
            for (let i = 0; i < this.stars.length; i++) if (this.stars[i].forceExplode()) forced++;
            if (forced > 0) { this.sounds.playStarExplosion(forced); this.addShake(1.6); }
            this.currentWave++;
            this.recordPersonalBest();
            this.gameDifficulty = Math.min(C.MAX_DIFFICULTY,
              Math.round((this.gameDifficulty + C.DIFFICULTY_LEVEL_STEP) * 100) / 100);
            this.syncRoundTimer();
            this.audioRate = clamp(difficultyParams(this.gameDifficulty).speedMult, 1, C.TIDE_RATE_MAX);
            this.sounds.stopTimeoutHum(false);
            this.ocean.resetTimeoutCues(this.mage.pos);
            this.state = 'PRE_SCROLL_WAIT';
            this.phaseTimer = 0;
            this.waveMode = 'OPENING'; this.waveElapsed = 0;
            this.waveDuration = C.OPEN_SLIDE_DURATION;
            this.ocean.startSeamFadeIn();
            this.ocean.seamSplash(24, true);
          } else if (this.roundTimer <= 0) {
            this.state = 'GAME_OVER';
            this.phaseTimer = 0;
            this.waveMode = 'CLOSED';
            this.mirror = null;
            this.sounds.stopTimeoutHum(true);
            this.mage.startDrowning();
            this.mage.vel.x *= 0.35;
            this.mage.vel.y = C.DROWNING_SPEED;
            this.addShake(2.2);
          }
          break;
        }

        case 'PRE_SCROLL_WAIT': {
          this.cameraZoom += (1 - this.cameraZoom) * Math.min(1, dt * 8);
          this.mage.update(holding, dt, 1, target);
          this._updateMirror(dt);
          this.phaseTimer += dt;
          if (this.phaseTimer < C.OPEN_SLIDE_DURATION) {
            this.waveMode = 'OPENING'; this.waveElapsed = this.phaseTimer;
            this.waveDuration = C.OPEN_SLIDE_DURATION; this.ocean.oceanAlpha = 1;
          } else {
            this.waveMode = 'OPEN';
            this.ocean.oceanAlpha = 1 - V.smootherstep((this.phaseTimer - C.OPEN_SLIDE_DURATION) / C.OCEAN_SIDE_FADE_OUT_DURATION);
          }
          if (this.phaseTimer >= C.PRE_SCROLL_DELAY) {
            this.waveMode = 'OPEN';
            this.phaseTimer = 0;
            const scroll = Math.max(240, C.MAGE_START_Y - this.mage.pos.y);
            this.cameraBaseY += scroll;
            const p = difficultyParams(this.gameDifficulty);
            this.waveStarRadius = p.radius;
            this.waveMinDist = p.minDist;
            const next = TB.spawnStars(p.count, p.radius, p.minDist, -scroll + idle,
              p.green, p.blue, p.red);
            this.stars = this.stars.filter(function (s) { return s.collected; }).concat(next);
            this.waveStarCount = next.length;
            this._refreshSpecials();
            this.collectedCount = 0;
            this.state = 'SCROLL_NEXT_WAVE';
          }
          break;
        }

        case 'SCROLL_NEXT_WAVE': {
          this.cameraZoom = 1;
          this.waveMode = 'OPEN';
          this.mage.update(holding, dt, 1, target);
          this._updateMirror(dt);
          this.ocean.oceanAlpha = Math.max(0, this.ocean.oceanAlpha - dt / C.OCEAN_SIDE_FADE_OUT_DURATION);
          if (Math.abs(desiredCamY - this.cameraY) <= C.CAMERA_SETTLE_DIST) {
            this.stars = this.stars.filter(function (s) { return !s.collected; });
            this.waveStarCount = this.stars.length;
            this._refreshSpecials();
            this.phaseTimer = 0;
            this.state = 'MEMORIZE_HOLD_CLOSE';
          }
          break;
        }

        case 'MEMORIZE_HOLD_CLOSE': {
          this.cameraZoom = 1;
          this.mage.update(holding, dt, 1, target);
          this._updateMirror(dt);
          this.phaseTimer += dt;
          if (this.phaseTimer < C.HOLD_OPEN_DURATION) {
            this.waveMode = 'OPEN'; this.ocean.oceanAlpha = 0;
          } else if (this.phaseTimer < C.HOLD_OPEN_DURATION + C.CLOSE_SLIDE_DURATION) {
            this.waveMode = 'CLOSING';
            this.waveElapsed = this.phaseTimer - C.HOLD_OPEN_DURATION;
            this.waveDuration = C.CLOSE_SLIDE_DURATION;
            this.ocean.oceanAlpha = V.smootherstep(this.waveElapsed / C.OCEAN_CENTER_FADE_IN_DURATION);
          } else {
            this._enterCollect();
          }
          break;
        }

        case 'GAME_OVER': {
          this.waveMode = 'CLOSED';
          this.mirror = null;
          this.phaseTimer += dt;
          const fadeT = V.smootherstep(this.phaseTimer / C.GAME_OVER_FADE_DURATION);
          this.cameraZoom = 1.25 - 0.25 * fadeT;
          this.mage.updateDrowning(dt);
          if (this.mage.blinkFlash > 0) this.mage.blinkFlash = Math.max(0, this.mage.blinkFlash - dt);
          this.mage.vel.x *= Math.max(0, 1 - 3.5 * dt);
          this.mage.vel.y = C.DROWNING_SPEED;
          const sinkLimit = H + C.MAGE_RADIUS + 40;
          if (this.mage.pos.y < sinkLimit) {
            this.mage.pos.x = clamp(this.mage.pos.x + this.mage.vel.x * dt, C.MAGE_RADIUS, W - C.MAGE_RADIUS);
            this.mage.pos.y = Math.min(sinkLimit, this.mage.pos.y + C.DROWNING_SPEED * dt);
          }
          break;
        }
      }

      const openF = V.waveOpenFactor(this.waveMode, this.waveElapsed, this.waveDuration, 0);
      const moving = (this.waveMode === 'OPENING' || this.waveMode === 'CLOSING');
      let motion = 0;
      if (moving && dt > 0) {
        const span = Math.max(0.05, this.waveDuration - C.WAVE_EDGE_LAG_SECONDS);
        const peakRate = 1.875 / span;
        motion = clamp(Math.abs(openF - this._prevOpenF) / (dt * peakRate), 0, 1);
      }
      this._prevOpenF = openF;
      this.sounds.driveTide(motion, openF, this.waveMode === 'CLOSING');

      let timeoutRem = null;
      if (this.state === 'COLLECT') timeoutRem = this.roundTimer;
      else if (this.state === 'GAME_OVER') timeoutRem = 0;
      this.ocean.update(dt, this.totalTime, camDelta, this.mage.pos, timeoutRem);
    }

    _enterCollect() {
      this.waveMode = 'CLOSED';
      this.ocean.oceanAlpha = 1;
      this.state = 'COLLECT';
      this.phaseTimer = 0;
      this.roundTimer = this.roundTimeLimit;
      this.ocean.seamSplash(95, false);
      this.ocean.startSeamFade(this.totalTime);
      this.sounds.playTideCollision(this.audioRate);
      this.addShake(1.8);
    }

    /* ---------------- draw ---------------- */
    draw(ctx) {
      const o = this.ocean, S = this.scenes;
      ctx.save();
      let sx = 0, sy = 0;
      if (this.shake > 0.01) {
        sx = (Math.random() * 2 - 1) * this.shake;
        sy = (Math.random() * 2 - 1) * this.shake;
      }
      const z = this.cameraZoom;
      if (z > 1.001) {
        const ox = clamp(this.mage.pos.x * (1 - z), W - W * z, 0);
        const oy = clamp(this.mage.pos.y * (1 - z), H - H * z, 0);
        ctx.translate(ox + sx, oy + sy);
        ctx.scale(z, z);
      } else if (sx || sy) ctx.translate(sx, sy);

      o.drawBackground(ctx, this.totalTime);

      const pulse = 0.5 * (1 - Math.cos((TAU * this.totalTime) / C.STAR_PULSE_PERIOD));
      const scale = C.STAR_PULSE_MIN + (C.STAR_PULSE_MAX - C.STAR_PULSE_MIN) * pulse;
      if (this.waveMode !== 'CLOSED') {
        for (let i = 0; i < this.stars.length; i++) this.stars[i].drawUncollected(ctx, scale, this.totalTime);
      }

      o.drawWaves(ctx, this.waveMode, this.waveElapsed, this.waveDuration, this.totalTime);

      for (let i = 0; i < this.stars.length; i++) {
        if (this.stars[i].collected) this.stars[i].drawCollected(ctx, this.totalTime);
      }
      for (let i = 0; i < this.stars.length; i++) this.stars[i].drawSeedFlash(ctx);

      const echoes = [];
      for (let i = 0; i < this.stars.length; i++) this.stars[i].collectEchoes(echoes, i);
      for (let k = 0; k < echoes.length; k++) {
        const e = echoes[k];
        const others = [];
        for (let j = 0; j < echoes.length; j++) if (j !== k) others.push(echoes[j]);
        V.drawCancelingEchoRing(ctx, e.x, e.y, e.r, e.anim, others, e.color, 1, e.width);
      }

      if (this.mirror && this.state !== 'START' && this.state !== 'GAME_OVER') {
        TB.drawMirrorMage(ctx, this.mirror.x, this.mirror.y, this.mage.radius,
          this.mirror.life / this.mirror.max, this.totalTime, this.mirror.trail);
      }

      this.mage.draw(ctx);
      o.drawTimeoutShadowRing(ctx);
      ctx.restore();

      o.drawVignette(ctx);
      o.drawGrain(ctx, this.totalTime);

      if (this.state !== 'START') S.drawHud(ctx, this);
      if (this.state !== 'START' && !this.paused) S.drawToasts(ctx, this);

      if (this.state === 'GAME_OVER') S.drawGameOverScreen(ctx, this);
      else if (this.state === 'START') S.drawStartScreen(ctx, this);
      else if (this.paused) {
        if (this.pausePage === 'MENU') S.drawMenuScreen(ctx, this);
        else if (this.pausePage === 'TUTORIAL') S.drawStartScreen(ctx, this);
        else if (this.pausePage === 'SETTINGS') S.drawSettingsScreen(ctx, this);
        else S.drawPauseScreen(ctx, this);
      }

      S.drawTopButtons(ctx, this);
    }
  }

  TB.Game = Game;
  TB.difficultyParams = difficultyParams;
})(window.TB);
