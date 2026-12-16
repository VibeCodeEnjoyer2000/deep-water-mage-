# Tidebound · Deep Water Mage — HTML5

A complete browser port of the original Pygame project. No build step, no
dependencies, no network requests.

## Run

Open `index.html` directly, or serve the folder:

    python -m http.server 8000     # → http://localhost:8000
    npx serve .

## Play

- **Hold & drag** — steer the Mage (accelerating, capped, drifts to a stop on release).
- **Tap** — blink to the nearest uncollected star once the attract ring closes
  (5s cooldown, +0.25s per pickup). Double-tap mode is in Settings.
- **Memorize** the field while the tide is open; when it closes the stars are
  hidden and the round timer starts.
- Collect the whole field to pan up to the next wave. Each wave adds stars,
  shrinks them, speeds the world up and tightens the timer.
- At 0.0s the shadow ring closes, the hum peaks and the Mage drowns.

Keys: `P` / `Esc` pause · `M` mute · `R` restart · `Enter` / `Space` confirm.
The speaker button at the top mutes everything in one action, on every screen.

## Star kinds

| Star | Appears | Build | On collection |
|---|---|---|---|
| **Amber** | always | single orb | mint fade → red canceling echo |
| **Green** | +1 per 0.3 difficulty past 1.5 (first: wave 9) | two tangent half orbs spinning on their contact point | seeds **1 base star**, announced by a WHITE echo |
| **Blue** | +1 per 1.0 difficulty from 2.0 inclusive (first: wave 11) | single orb, identical build to amber, blue palette | summons a **mirror Mage for 5s**; also fades and echoes like amber |
| **Red** | +1 per 1.0 difficulty from 2.0 inclusive (first: wave 11) | four tangent orbs, the green pair's construction four-fold | seeds **2 green stars** |

Cluster geometry is exact tangency, so the orbs touch and nothing is drawn
between them:

- green — radius `0.50×`, orbit `0.50×` (2 orbs, 180° apart)
- red — radius `0.4142×`, orbit `0.5858×` (4 orbs, 90° apart; adjacent edges meet)

Both sit inside one shared halo reaching `1.80×` the star radius with the same
cubic falloff a single star's orb uses, so a formation glows exactly like any
other star. Footprint still matches pickup radius, and clusters keep spinning
and glowing through the collect fade.

**Mirror Mage.** Reflected across the vertical centre axis (`x → 450 − x`, same
`y`), uncontrollable, 5 seconds. It collects stars for you, follows blinks
instantly, and leaves a short blue trail. A ring around it drains as its time
runs out, and the HUD carries a live countdown. Collecting another blue star
while it is alive refreshes it to a full 5s rather than stacking copies.

**Seeding chain.** Red → 2 green → 1 base each. Bounded at depth two; every
seeded star raises the wave's required total, so the wave only ends when the
whole chain is collected. Seeded stars land at a random valid spot kept a fair
distance from the Mage, and their WHITE echo draws above the closed tide — the
ping is the only thing that reveals where they landed.

**Messages.** Each new mechanic explains itself exactly once per run, on first
collection: green seed, red seed, blue mirror. Nothing repeats.

The HUD carries live counts for the green / blue / red stars still in the field.

## Ocean centre seam

The two ocean halves are opaque and their inner edges meet at the same x. Under
a fractional device scale that shared column was antialiased twice at partial
coverage, letting the background bleed through as a hairline down the middle.
Each half now overdraws the seam by a sub-pixel epsilon (`SEAM_COVER_EPS`), and
half-local bubbles are clipped to their own half exactly as the original
composite did, so nothing spills into the open centre. Wave timing, slide
distance, foam, seam glow and fade durations are unchanged from `config.py`.

## Tide audio — motion-driven, soft onset, four echoes

The wash is fed **measured** values from the simulation every frame: `motion`
(actual change in the wave open factor per second, normalised against the
smootherstep peak rate for the phase duration) drives gain, and `openF` drives
stereo spread, so the left channel travels left and the right travels right as
the water parts. It swells exactly while the water moves and releases the
instant the motion stops, at every difficulty speed.

The start is deliberately un-sharp: the bed is double low-passed with the fizz
layer pulled down, a live lowpass opens from 520 Hz toward 2.7 kHz only as
motion builds, a 340 ms smootherstep onset gate ramps the level from zero, and
smoothing is asymmetric (130 ms attack, 100 ms release). Four diminishing
stereo echoes (0.21 / 0.44 / 0.70 / 1.00 s) ring out behind it through a
darkened send. The wash graph is built once and kept alive at zero gain when
idle. The impact crash still fires the moment the tide seals shut.

No voice is scheduled into a suspended context; every gesture, tab return and
focus re-resumes it; one-shots start at an explicit `ctx.currentTime`; the graph
is pre-warmed on unlock; a zero-latency `WaveShaperNode` soft-clipper replaces
the compressor on the master path.

## Module map

| Python | HTML5 |
|---|---|
| `config.py` | `js/config.js` |
| `storage.py`, `config.json`, `score.json` | `js/storage.js` (localStorage; your save is migrated on first run) |
| `display.py` | `js/display.js` |
| `visuals.py` | `js/visuals.js` |
| `entities.py` | `js/entities.js` |
| `sounds.py` | `js/sounds.js` (WebAudio, same 22.05 kHz procedural DSP) |
| `scenes.py` | `js/scenes.js` |
| `main.py` | `js/game.js` + `js/main.js` |
| `Deep water mage.spec` | not needed — the browser is the runtime |

## Notes

- All audio is synthesised at load. Browsers require one gesture before sound
  starts; the first tap unlocks it and every later gesture keeps it unlocked.
- Settings persist: volume, mute, blink mode, anti-misclick guard, starting depth.
- Personal bests persist (`87 stars / wave 14` carried over from `score.json`).
- `QUIT GAME` returns to the title screen — browsers cannot close their own tab.
