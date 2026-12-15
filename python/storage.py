import json
import os
import sys
from pathlib import Path


def _get_save_dir() -> Path:
    """Return a writable, persistent save directory across Android, iOS, and desktop."""
    android_private = os.environ.get("ANDROID_PRIVATE")
    if android_private:
        base = Path(android_private)
    elif sys.platform == "android":
        base = Path.cwd()
    else:
        base = Path.home() / ".tidebound"
    try:
        base.mkdir(parents=True, exist_ok=True)
        return base
    except OSError:
        return Path.cwd()


SAVE_DIR = _get_save_dir()
CONFIG_PATH = SAVE_DIR / "config.json"
SCORE_PATH = SAVE_DIR / "score.json"

DEFAULT_CONFIG = {
    "master_volume": 1.0,
    "muted": False,
    "blink_mode": "tap",
    "blink_tap_guard": True,
}

DEFAULT_SCORE = {
    "best_stars": 0,
    "best_wave": 1,
}


def _atomic_write_json(target_path: Path, payload: dict) -> None:
    """Write JSON via a temp file + os.replace so interrupted writes never corrupt saves."""
    tmp_path = target_path.with_suffix(".tmp")
    try:
        target_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp_path, target_path)
    except OSError:
        try:
            if tmp_path.exists():
                tmp_path.unlink()
        except OSError:
            pass


def _migrate_legacy_file(legacy_name: str, target_path: Path) -> None:
    """Copy existing local config.json/score.json into SAVE_DIR on first run."""
    legacy_path = Path(legacy_name)
    if legacy_path.resolve() != target_path.resolve() and legacy_path.exists() and not target_path.exists():
        try:
            target_path.parent.mkdir(parents=True, exist_ok=True)
            target_path.write_text(legacy_path.read_text(encoding="utf-8"), encoding="utf-8")
        except OSError:
            pass


def load_config() -> dict:
    """Load saved settings from persistent storage, falling back to defaults."""
    _migrate_legacy_file("config.json", CONFIG_PATH)
    data = dict(DEFAULT_CONFIG)
    if CONFIG_PATH.exists():
        try:
            raw = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                vol = float(raw.get("master_volume", data["master_volume"]))
                data["master_volume"] = max(0.0, min(1.0, vol))
                data["muted"] = bool(raw.get("muted", data["muted"]))
                mode = raw.get("blink_mode", data["blink_mode"])
                if mode in ("tap", "double_tap"):
                    data["blink_mode"] = mode
                data["blink_tap_guard"] = bool(
                    raw.get("blink_tap_guard", data["blink_tap_guard"])
                )
        except (OSError, ValueError, TypeError):
            pass
    save_config(
        data["master_volume"],
        data["muted"],
        data["blink_mode"],
        data["blink_tap_guard"],
    )
    return data


def save_config(
    master_volume: float,
    muted: bool,
    blink_mode: str = "tap",
    blink_tap_guard: bool = True,
) -> None:
    """Persist settings atomically."""
    payload = {
        "master_volume": round(max(0.0, min(1.0, float(master_volume))), 4),
        "muted": bool(muted),
        "blink_mode": blink_mode if blink_mode in ("tap", "double_tap") else "tap",
        "blink_tap_guard": bool(blink_tap_guard),
    }
    _atomic_write_json(CONFIG_PATH, payload)


def load_scores() -> dict:
    """Load saved personal bests from persistent storage, falling back to defaults."""
    _migrate_legacy_file("score.json", SCORE_PATH)
    data = dict(DEFAULT_SCORE)
    if SCORE_PATH.exists():
        try:
            raw = json.loads(SCORE_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                data["best_stars"] = max(0, int(raw.get("best_stars", data["best_stars"])))
                data["best_wave"] = max(1, int(raw.get("best_wave", data["best_wave"])))
        except (OSError, ValueError, TypeError):
            pass
    save_scores(data["best_stars"], data["best_wave"])
    return data


def save_scores(best_stars: int, best_wave: int) -> None:
    """Persist personal bests atomically."""
    payload = {
        "best_stars": max(0, int(best_stars)),
        "best_wave": max(1, int(best_wave)),
    }
    _atomic_write_json(SCORE_PATH, payload)
