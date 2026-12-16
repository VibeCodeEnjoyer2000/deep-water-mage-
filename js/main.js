/* ---------------------------------------------------------------------------
   TIDEBOUND · Bootstrap & run loop  (port of main.py :: run)
--------------------------------------------------------------------------- */
(function (TB) {
  'use strict';
  const C = TB.C;

  function boot() {
    const canvas = document.getElementById('game');
    if (!canvas || !canvas.getContext) return;

    const display = new TB.DisplayManager(canvas);
    const scenes = new TB.SceneManager();
    scenes.setRes(display.res);
    const ocean = new TB.OceanVisuals(display.res);
    const sounds = new TB.SoundEngine();

    const cfg = TB.Storage.loadConfig();
    sounds.masterVolume = cfg.master_volume;
    sounds.muted = cfg.muted;
    sounds.initContext();

    // Every gesture re-checks the context; a suspended context is resumed
    // BEFORE any tide voice is scheduled, so nothing plays late.
    display.onGesture = function () { sounds.unlock(); };

    const warmCanvas = document.createElement('canvas');
    warmCanvas.width = 8; warmCanvas.height = 8;
    const warmCtx = warmCanvas.getContext('2d');

    const queue = TB.V.orbTasks().map(function (t) { return { label: t[0], fn: t[1] }; });
    queue.push({ label: 'growing the green', fn: function () {
      TB.V.drawOrb(warmCtx, 4, 4, 96, C.GREEN_STAR_CORE, C.GREEN_STAR_COLOR, 1, false);
    }});
    queue.push({ label: 'whitening the echo', fn: function () {
      TB.V.drawOrb(warmCtx, 4, 4, 96, C.SEED_ECHO_CORE, C.SEED_ECHO_COLOR, 1, false);
    }});
    if (sounds.enabled) {
      const steps = sounds.buildSteps();
      for (let i = 0; i < steps.length; i++) queue.push({ label: steps[i][0], fn: steps[i][1] });
    }
    queue.push({ label: 'waking the current', fn: function () { sounds.ready = true; sounds.unlock(); } });

    let taskIndex = 0;
    let game = null;
    let phase = 'boot';
    let last = performance.now();
    let veilRemoved = false;
    let resizeTimer = 0;
    let slowFrames = 0;
    let downgraded = false;
    let currentLabel = 'charting the deep';

    function removeVeil() {
      if (veilRemoved) return;
      veilRemoved = true;
      const v = document.getElementById('veil');
      if (!v) return;
      v.classList.add('gone');
      setTimeout(function () { if (v.parentNode) v.parentNode.removeChild(v); }, 520);
    }

    function onResize() {
      display.resize();
      scenes.setRes(display.res);
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { ocean.buildLayers(display.res); }, 140);
    }
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', function () { setTimeout(onResize, 220); });

    window.addEventListener('keydown', function (e) {
      const k = e.key;
      if (k === ' ' || k === 'ArrowUp' || k === 'ArrowDown') e.preventDefault();
      if (game) game.onKey(k);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (game && game.canPause()) {
          game.paused = true;
          game.pausePage = 'PAUSE';
          game.sounds.stopTimeoutHum(false);
        }
      } else {
        sounds.unlock();
        last = performance.now();
      }
    });
    window.addEventListener('focus', function () { sounds.unlock(); last = performance.now(); });
    window.addEventListener('pageshow', function () { sounds.unlock(); last = performance.now(); });
    window.addEventListener('blur', function () {
      if (game && game.canPause() && !game.paused) {
        game.paused = true; game.pausePage = 'PAUSE';
        game.sounds.stopTimeoutHum(false);
      }
    });

    function frame(now) {
      requestAnimationFrame(frame);
      const rawDt = Math.min((now - last) / 1000, 0.05);
      last = now;

      if (phase === 'boot') {
        const t0 = performance.now();
        while (taskIndex < queue.length && performance.now() - t0 < 26) {
          const task = queue[taskIndex];
          currentLabel = task.label;
          try { task.fn(); } catch (err) { /* degrade gracefully; keep booting */ }
          taskIndex++;
        }
        const ctx = display.beginFrame(now / 1000);
        scenes.drawBootSplash(ctx, ocean, taskIndex / queue.length, currentLabel);
        display.endFrame();
        removeVeil();
        if (taskIndex >= queue.length) {
          game = new TB.Game(display, scenes, ocean, sounds);
          phase = 'play';
          last = performance.now();
        }
        return;
      }

      const speed = TB.difficultyParams(game.gameDifficulty).speedMult;
      const dt = rawDt * speed;

      game.handleEvents();
      game.update(dt, rawDt);

      const ctx = display.beginFrame(game.totalTime);
      game.draw(ctx);
      display.endFrame();

      if (!downgraded) {
        if (rawDt > 0.032) slowFrames++; else slowFrames = Math.max(0, slowFrames - 1);
        if (slowFrames > 90) {
          downgraded = true;
          ocean.slices = 52;
          C.MAX_PARTICLES = 240;
        }
      }
    }

    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.TB);
