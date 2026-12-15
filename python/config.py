# ---------------------------------------------------------------------------
# TIDEBOUND · Configuration & Constants
# ---------------------------------------------------------------------------
WIDTH = 450
HEIGHT = 800
FPS = 60

# Colors
BG_COLOR = (12, 16, 32)
OCEAN_COLOR = (15, 55, 115)
OCEAN_EDGE_COLOR = (30, 95, 165)
STAR_COLOR = (255, 225, 65)
STAR_CORE_COLOR = (255, 250, 210)
STAR_COLLECTED_COLOR = (110, 255, 175)
STAR_COLLECTED_CORE = (235, 255, 245)
STAR_EXPLODE_COLOR = (255, 65, 80)
STAR_EXPLODE_CORE = (255, 205, 210)
MAGE_COLOR = (165, 65, 255)
MAGE_CORE_COLOR = (230, 190, 255)

# Game Difficulty Modifier Settings (behind the scenes)
DEFAULT_DIFFICULTY = 1.0
MIN_DIFFICULTY = 0.5
MAX_DIFFICULTY = 10.0
DIFFICULTY_LEVEL_STEP = 0.1        # +0.1 per completed level
DIFFICULTY_DEBUG_STEP = 0.1

# Player ("Mage") Settings
MAGE_START_X = 225.0
MAGE_START_Y = 700.0
MAGE_RADIUS = 18
MAGE_MAX_SPEED = 450.0             # Pixels per second
MAGE_ACCEL = 1800.0                # Pixels per second^2
MAGE_DECEL = 2200.0                # Braking deceleration when released
MAGE_SLOW_RADIUS = 75.0            # Distance to start tapering speed near target
FIRST_LEVEL_MEMORIZE_SCALE = 0.20  # 20% Mage speed ONLY during Level 1 INITIAL_MEMORIZE

# Base Star Settings (scaled dynamically by game_difficulty)
BASE_NUM_STARS = 5
BASE_STAR_RADIUS = 40.0
STAR_MIN_X = 60
STAR_MAX_X = 390
STAR_MIN_Y = 95
STAR_MAX_Y = 520
BASE_MIN_STAR_DIST = 95.0          # Base non-overlapping spacing for radius-40 stars
STAR_PULSE_PERIOD = 4.0            # Full 90% -> 110% -> 90% cycle in 4 seconds
STAR_PULSE_MIN = 0.90
STAR_PULSE_MAX = 1.10
STAR_FADE_DURATION = 2.5           # Fade & shrink duration in seconds
STAR_MIN_SHRINK_SCALE = 0.20
STAR_EXPLODE_DURATION = 3.5        # Shockwave travel duration
STAR_EXPLODE_WAVE_RANGE = 340.0    # Range for final red explosion wave

# Ocean & Wave Transition Timing
OPEN_SLIDE_DURATION = 0.8
HOLD_OPEN_DURATION = 1.0
CLOSE_SLIDE_DURATION = 1.0         # Continuous 1.0s smooth closing window
WAVE_EDGE_LAG_SECONDS = 0.05       # Upper and lower wave edges lag 0.05s behind vertical middle
HALF_WIDTH = WIDTH // 2
OCEAN_EDGE_REST_WIDTH = 12         # 12px side ocean strips remain at left/right edges when open
MAX_OCEAN_SLIDE = HALF_WIDTH - OCEAN_EDGE_REST_WIDTH
PRE_SCROLL_DELAY = 1.0             # 1-second pause after last star before camera pans up

# Dota-Style Spectator Auto-Camera Physics (Critically Damped Spring-Damper)
CAMERA_OMEGA = 3.4                 # Natural frequency (lower = longer, silkier exponential tail)
CAMERA_SETTLE_DIST = 18.0          # Distance threshold (px) where camera is settled enough for memorize
IDLE_DRIFT_AMP = 14.0              # Gentle organic spectator camera hover amplitude (px)
IDLE_DRIFT_PERIOD = 6.5            # Seconds per slow spectator camera hover cycle

MAX_PARTICLES = 420
