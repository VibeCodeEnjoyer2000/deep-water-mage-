/* ---------------------------------------------------------------------------
   TIDEBOUND · Configuration & Constants  (port of config.py)
--------------------------------------------------------------------------- */
window.TB = window.TB || {};
(function (TB) {
  'use strict';

  const WIDTH = 450, HEIGHT = 800;

  const C = {
    WIDTH: WIDTH, HEIGHT: HEIGHT, FPS: 60,

    // Colors
    BG_COLOR: [12, 16, 32],
    OCEAN_COLOR: [15, 55, 115],
    OCEAN_EDGE_COLOR: [30, 95, 165],
    STAR_COLOR: [255, 225, 65],
    STAR_CORE_COLOR: [255, 250, 210],
    STAR_COLLECTED_COLOR: [110, 255, 175],
    STAR_COLLECTED_CORE: [235, 255, 245],
    STAR_EXPLODE_COLOR: [255, 65, 80],
    STAR_EXPLODE_CORE: [255, 205, 210],
    MAGE_COLOR: [165, 65, 255],
    MAGE_CORE_COLOR: [230, 190, 255],
    MAGE_WASHED_CORE_COLOR: [156, 162, 172],
    MAGE_WASHED_GLOW_COLOR: [92, 98, 108],
    FOAM_COLOR: [200, 242, 255],
    FOAM_LINE_COLOR: [170, 230, 255],
    WHITE: [255, 255, 255],
    INK: [4, 8, 20],
    HUD_INK: [6, 10, 26],

    // Difficulty
    DEFAULT_DIFFICULTY: 1.0,
    MIN_DIFFICULTY: 0.5,
    MAX_DIFFICULTY: 10.0,
    DIFFICULTY_LEVEL_STEP: 0.1,

    // Mage
    MAGE_START_X: 225.0,
    MAGE_START_Y: 700.0,
    MAGE_RADIUS: 18,
    MAGE_MAX_SPEED: 450.0,
    MAGE_ACCEL: 1800.0,
    MAGE_DECEL: 2200.0,
    MAGE_SLOW_RADIUS: 75.0,
    FIRST_LEVEL_MEMORIZE_SCALE: 0.20,
    MAGE_ATTRACT_PERIOD: 5.0,
    MAGE_DROWN_COLOR_DURATION: 2.0,

    // Stars
    BASE_NUM_STARS: 5,
    BASE_STAR_RADIUS: 40.0,
    STAR_MIN_X: 60, STAR_MAX_X: 390,
    STAR_MIN_Y: 95, STAR_MAX_Y: 520,
    BASE_MIN_STAR_DIST: 95.0,
    STAR_PULSE_PERIOD: 4.0,
    STAR_PULSE_MIN: 0.90,
    STAR_PULSE_MAX: 1.10,
    STAR_FADE_DURATION: 2.5,
    STAR_MIN_SHRINK_SCALE: 0.20,
    STAR_EXPLODE_DURATION: 3.5,
    STAR_EXPLODE_WAVE_RANGE: 340.0,

    // Ocean / wave timing
    OPEN_SLIDE_DURATION: 0.8,
    HOLD_OPEN_DURATION: 1.0,
    CLOSE_SLIDE_DURATION: 1.0,
    WAVE_EDGE_LAG_SECONDS: 0.05,
    HALF_WIDTH: WIDTH >> 1,
    OCEAN_EDGE_REST_WIDTH: 12,
    MAX_OCEAN_SLIDE: (WIDTH >> 1) - 12,
    PRE_SCROLL_DELAY: 1.0,

    SEAM_FADE_OUT_DURATION: 0.75,
    SEAM_LINE_FADE_OUT_DURATION: 0.325,
    SEAM_FADE_IN_DURATION: 0.20,
    DETACHED_BUBBLE_FADE_DURATION: 0.50,
    OCEAN_SIDE_FADE_OUT_DURATION: 1.00,
    OCEAN_CENTER_FADE_IN_DURATION: 1.00,

    // Camera
    CAMERA_OMEGA: 3.4,
    CAMERA_SETTLE_DIST: 18.0,
    IDLE_DRIFT_AMP: 14.0,
    IDLE_DRIFT_PERIOD: 6.5,

    MAX_PARTICLES: 420,

    // Round / loss
    BASE_ROUND_TIME_LIMIT: 20.0,
    GAME_OVER_FADE_DURATION: 1.5,
    DROWNING_TIME_FROM_TOP: 4.0,

    // Audio
    TIDE_VOLUME: 0.68,
    STAR_PICKUP_VOLUME: 0.66,
    STAR_CHAIN_WINDOW: 0.50,
    EXPLOSION_VOLUME: 0.64,
    EXPLOSION_STAGGER_DELAY: 0.10,
    HUM_MAX_VOLUME: 0.72
  };

  C.MAGE_ATTRACT_START_RADIUS = Math.max(WIDTH, HEIGHT) * 0.95;
  C.DROWNING_SPEED = HEIGHT / C.DROWNING_TIME_FROM_TOP;
  C.UNDERWATER_VOLUME = C.TIDE_VOLUME * 0.25;

  // Essential play presets (difficulty is otherwise behind the scenes)
  C.PRESETS = {
    calm:     { label: 'CALM',     base: 27.0, start: 1.0, blurb: 'Longer breaths' },
    standard: { label: 'STANDARD', base: 20.0, start: 1.0, blurb: 'The original tide' },
    abyss:    { label: 'ABYSS',    base: 16.0, start: 1.4, blurb: 'Deeper, faster' }
  };
  C.PRESET_ORDER = ['calm', 'standard', 'abyss'];

  TB.C = C;
})(window.TB);
