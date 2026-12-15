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
- **Memorize** the star field while the tide is open; when it closes the stars
  are hidden and the round timer starts.
- Collect the whole field to pan up to the next wave. Each wave adds stars,
  shrinks them, speeds the world up and tightens the timer.
- At 0.0s the shadow ring closes, the hum peaks and the Mage drowns.

Keys: `P` / `Esc` pause · `M` mute · `R` restart · `Enter` / `Space` confirm.
The speaker button at the top mutes everything in one action, in every screen.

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

- All audio is synthesised at load from the original algorithms: tide crash,
  reversed recede with six stereo echo taps, eight-step hollow-cavity pickup
  ladder, plate explosion, blunt timeout hum + echo, underwater ambience.
  Browsers require one gesture before sound starts; the first tap unlocks it.
- Settings persist: volume, mute, blink mode, anti-misclick guard, starting depth.
- Personal bests persist (`87 stars / wave 14` carried over from `score.json`).
- `QUIT GAME` returns to the title screen — browsers cannot close their own tab.
