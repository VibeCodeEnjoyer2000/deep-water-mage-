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

    // Green star — two tangent half-sized orbs spinning around their contact
    // point. Collecting it seeds one base star announced by a WHITE echo.
    GREEN_STAR_COLOR: [46, 224, 96],
    GREEN_STAR_CORE: [214, 255, 224],
    GREEN_STAR_RING: [150, 255, 190],
    GREEN_PULSE_PERIOD: 2.6,
    GREEN_SPIN_PERIOD: 3.2,
    GREEN_PAIR_OFFSET: 0.50,
    GREEN_PAIR_SCALE: 0.50,
    GREEN_DIFFICULTY_START: 1.5,
    GREEN_DIFFICULTY_STEP: 0.3,
    SEED_ECHO_COLOR: [236, 248, 255],
    SEED_ECHO_CORE: [255, 255, 255],
    SEED_MIN_MAGE_DIST: 96.0,
    SEED_VOLUME: 0.50,

    // Blue star — identical build to the amber star, blue palette. Collecting
    // it summons an uncontrollable mirror Mage across the vertical centre axis.
    BLUE_STAR_COLOR: [56, 146, 255],
    BLUE_STAR_CORE: [216, 240, 255],
    BLUE_STAR_RING: [150, 205, 255],
    MIRROR_COLOR: [72, 160, 255],
    MIRROR_CORE_COLOR: [206, 234, 255],
    MIRROR_DURATION: 5.0,
    MIRROR_TRAIL: 7,

    // Red star — four tangent orbs (the green pair's logic, four-fold).
    // Collecting it seeds two green stars.
    RED_STAR_COLOR: [255, 58, 72],
    RED_STAR_CORE: [255, 212, 216],
    RED_STAR_RING: [255, 150, 158],
    RED_PULSE_PERIOD: 2.2,
    RED_SPIN_PERIOD: 6.0,
    RED_QUAD_SCALE: 0.4142136,
    RED_QUAD_OFFSET: 0.5857864,
    RED_SEED_COUNT: 2,

    // Shared cluster halo — same reach and falloff as a single star's orb.
    CLUSTER_GLOW_OUTER: 1.80,
    CLUSTER_GLOW_ALPHA: 0.26,
    GREEN_GLOW_OUTER: 1.80,
    GREEN_GLOW_ALPHA: 0.26,

    // Blue + red appear from difficulty 2.0 inclusive, one more per +1.0.
    SPECIAL_DIFFICULTY_START: 2.0,
    SPECIAL_DIFFICULTY_STEP: 1.0,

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
    SEAM_COVER_EPS: 0.06,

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
    HUM_MAX_VOLUME: 0.72,
    TIDE_RATE_MAX: 2.5,

    TIDE_WASH_VOLUME: 0.78,
    TIDE_WASH_CLOSE_SCALE: 0.55,
    TIDE_WASH_ONSET: 0.34,
    TIDE_WASH_ATTACK: 0.13,
    TIDE_WASH_RELEASE: 0.10,
    TIDE_WASH_CUTOFF_MIN: 520,
    TIDE_WASH_CUTOFF_MAX: 2720,
    TIDE_WASH_ECHO_SEND: 0.55,
    TIDE_WASH_ECHO_CUTOFF: 1500,
    TIDE_WASH_ECHOES: [
      [0.21, 0.400, -0.38],
      [0.44, 0.240,  0.38],
      [0.70, 0.130, -0.24],
      [1.00, 0.065,  0.24]
    ]
  };

  C.MAGE_ATTRACT_START_RADIUS = Math.max(WIDTH, HEIGHT) * 0.95;
  C.DROWNING_SPEED = HEIGHT / C.DROWNING_TIME_FROM_TOP;
  C.UNDERWATER_VOLUME = C.TIDE_VOLUME * 0.25;

  C.PRESETS = {
    calm:     { label: 'CALM',     base: 27.0, start: 1.0, blurb: 'Longer breaths' },
    standard: { label: 'STANDARD', base: 20.0, start: 1.0, blurb: 'The original tide' },
    abyss:    { label: 'ABYSS',    base: 16.0, start: 1.4, blurb: 'Deeper, faster' }
  };
  C.PRESET_ORDER = ['calm', 'standard', 'abyss'];

  TB.C = C;
})(window.TB);
