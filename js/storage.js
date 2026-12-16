/* ---------------------------------------------------------------------------
   TIDEBOUND · Persistent storage  (port of storage.py)
   localStorage replaces the atomic JSON writes; the shipped config.json and
   score.json are migrated in on first run so the player keeps their record.
--------------------------------------------------------------------------- */
(function (TB) {
  'use strict';

  const K_CFG = 'tidebound.config.v1';
  const K_SCORE = 'tidebound.scores.v1';

  // Migrated from the original project files.
  const LEGACY_CONFIG = {
    master_volume: 1.0, muted: false, blink_mode: 'tap', blink_tap_guard: true
  };
  const LEGACY_SCORE = { best_stars: 87, best_wave: 14 };

  const DEFAULT_CONFIG = {
    master_volume: 1.0, muted: false, blink_mode: 'tap', blink_tap_guard: true,
    preset: 'standard'
  };
  const DEFAULT_SCORE = { best_stars: 0, best_wave: 1 };

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function read(key) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function write(key, payload) {
    try { window.localStorage.setItem(key, JSON.stringify(payload)); } catch (e) {}
  }

  function loadConfig() {
    const raw = read(K_CFG);
    const d = Object.assign({}, DEFAULT_CONFIG);
    const src = (raw && typeof raw === 'object') ? raw : LEGACY_CONFIG;

    const vol = parseFloat(src.master_volume);
    if (isFinite(vol)) d.master_volume = clamp(vol, 0, 1);
    d.muted = !!src.muted;
    if (src.blink_mode === 'tap' || src.blink_mode === 'double_tap') d.blink_mode = src.blink_mode;
    if (typeof src.blink_tap_guard === 'boolean') d.blink_tap_guard = src.blink_tap_guard;
    if (TB.C.PRESETS[src.preset]) d.preset = src.preset;

    saveConfig(d);
    return d;
  }

  function saveConfig(cfg) {
    write(K_CFG, {
      master_volume: Math.round(clamp(parseFloat(cfg.master_volume) || 0, 0, 1) * 10000) / 10000,
      muted: !!cfg.muted,
      blink_mode: (cfg.blink_mode === 'double_tap') ? 'double_tap' : 'tap',
      blink_tap_guard: !!cfg.blink_tap_guard,
      preset: TB.C.PRESETS[cfg.preset] ? cfg.preset : 'standard'
    });
  }

  function loadScores() {
    const raw = read(K_SCORE);
    const d = Object.assign({}, DEFAULT_SCORE);
    const src = (raw && typeof raw === 'object') ? raw : LEGACY_SCORE;
    const bs = parseInt(src.best_stars, 10), bw = parseInt(src.best_wave, 10);
    if (isFinite(bs)) d.best_stars = Math.max(0, bs);
    if (isFinite(bw)) d.best_wave = Math.max(1, bw);
    saveScores(d.best_stars, d.best_wave);
    return d;
  }

  function saveScores(bestStars, bestWave) {
    write(K_SCORE, {
      best_stars: Math.max(0, parseInt(bestStars, 10) || 0),
      best_wave: Math.max(1, parseInt(bestWave, 10) || 1)
    });
  }

  TB.Storage = { loadConfig, saveConfig, loadScores, saveScores };
})(window.TB);
