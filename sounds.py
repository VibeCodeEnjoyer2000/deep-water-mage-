import array
import math
import random

import pygame

TIDE_VOLUME = 0.68
UNDERWATER_VOLUME = TIDE_VOLUME * 0.25
STAR_PICKUP_VOLUME = 0.66
STAR_CHAIN_WINDOW = 0.50
EXPLOSION_VOLUME = 0.64
EXPLOSION_STAGGER_DELAY = 0.10
HUM_MAX_VOLUME = 0.72


def _to_i16(v: float) -> int:
    if v > 1.0:
        v = 1.0
    elif v < -1.0:
        v = -1.0
    return int(v * 32767.0)


class SoundEngine:
    """Procedural audio synthesizer with pre-built buffers for zero mid-game stalls."""

    SAMPLE_RATE = 22050

    def __init__(self) -> None:
        self.enabled = False
        self.muted = False
        self.master_volume = 1.0
        self.underwater_channel: pygame.mixer.Channel | None = None
        self.hum_channel: pygame.mixer.Channel | None = None
        self.hum_active = False
        self.hum_target_vol = 0.0
        self.time_since_last_star = 999.0
        self.star_combo_step = 0
        self.pending_explosions: list[tuple[float, float]] = []
        try:
            if not pygame.mixer.get_init():
                pygame.mixer.init(frequency=self.SAMPLE_RATE, size=-16,
                                  channels=2, buffer=512)
            pygame.mixer.set_num_channels(24)
            self.enabled = True
        except pygame.error:
            self.enabled = False
            return

        tide_l, tide_r = self._generate_tide_crash_buffers(seed=0)
        self.tide_crash_sounds = [self._samples_to_sound(tide_l, tide_r)]
        rev_l = tide_l[::-1]
        rev_r = tide_r[::-1]
        n_rev = len(rev_l)
        for i in range(n_rev):
            u = i / max(1, n_rev - 1)
            # Soft 12ms start + immediate continuous fade down to 0% at the end
            atk = min(1.0, i / (self.SAMPLE_RATE * 0.012))
            fade = atk * ((1.0 - u) ** 1.35)
            rev_l[i] *= fade
            rev_r[i] *= fade

        # Extend buffer by +3.0s for a smooth stereo echo tail fading to 0%
        extra_samples = int(self.SAMPLE_RATE * 3.0)
        total_len = n_rev + extra_samples
        echo_l = rev_l + [0.0] * extra_samples
        echo_r = rev_r + [0.0] * extra_samples
        echo_taps = [
            (0.38, 0.44, -0.32),
            (0.78, 0.26, 0.32),
            (1.22, 0.15, -0.24),
            (1.70, 0.085, 0.24),
            (2.22, 0.045, -0.16),
            (2.78, 0.020, 0.16),
        ]
        for delay_s, gain, pan in echo_taps:
            d_idx = int(delay_s * self.SAMPLE_RATE)
            pan_l = math.sqrt(0.5 * (1.0 - pan))
            pan_r = math.sqrt(0.5 * (1.0 + pan))
            limit = min(n_rev, total_len - d_idx)
            for k in range(limit):
                echo_l[d_idx + k] += rev_l[k] * gain * pan_l
                echo_r[d_idx + k] += rev_r[k] * gain * pan_r

        # Smooth tail fade-out over the final 0.8s down to exact 0% volume
        tail_fade_len = int(self.SAMPLE_RATE * 0.80)
        fade_start = total_len - tail_fade_len
        for i in range(fade_start, total_len):
            tu = (i - fade_start) / max(1, tail_fade_len - 1)
            tf = (1.0 - tu) ** 1.6
            echo_l[i] *= tf
            echo_r[i] *= tf

        self.tide_recede_sounds = [self._samples_to_sound(echo_l, echo_r)]
        self.star_pickup_sounds = [self._build_star_pickup_sound(combo_step=s) for s in range(8)]
        self.plate_explosion_sound = self._build_plate_explosion_sound(seed=0)
        self.blunt_hum_loop = self._build_blunt_hum_loop()
        self.blunt_hum_echo = self._build_blunt_hum_echo()
        self.underwater_loop = self._build_underwater_loop()
        self.start_underwater_ambience()

    # -- mute control ---------------------------------------------------------
    def _eff_vol(self, base_vol: float) -> float:
        return 0.0 if self.muted else max(0.0, min(1.0, base_vol * self.master_volume))

    def set_master_volume(self, volume: float) -> float:
        self.master_volume = max(0.0, min(1.0, volume))
        if self.enabled:
            if self.underwater_channel is not None:
                self.underwater_channel.set_volume(self._eff_vol(UNDERWATER_VOLUME))
            if self.hum_channel is not None and self.hum_active:
                self.hum_channel.set_volume(self._eff_vol(self.hum_target_vol))
        return self.master_volume

    def toggle_mute(self) -> bool:
        self.muted = not self.muted
        if self.enabled:
            if self.underwater_channel is not None:
                self.underwater_channel.set_volume(self._eff_vol(UNDERWATER_VOLUME))
            if self.hum_channel is not None and self.hum_active:
                self.hum_channel.set_volume(self._eff_vol(self.hum_target_vol))
        return self.muted

    def _samples_to_sound(self, left, right) -> pygame.mixer.Sound:
        # OPTIMIZED: C-level map + extended-slice assignment instead of a
        # per-sample Python append loop.
        n = len(left)
        interleaved = array.array("h", [0]) * (n * 2)
        interleaved[0::2] = array.array("h", map(_to_i16, left))
        interleaved[1::2] = array.array("h", map(_to_i16, right))
        return pygame.mixer.Sound(buffer=interleaved.tobytes())

    def _generate_tide_crash_buffers(self, seed: int) -> tuple[list[float], list[float]]:
        """Synthesize a 3.6s (+1s extended) shoreline tide crash fading smoothly down to 0%."""
        rng = random.Random(100 + seed)
        uniform = rng.uniform
        exp = math.exp
        duration = 3.60
        sr = self.SAMPLE_RATE
        n_samples = int(sr * duration)
        left = [0.0] * n_samples
        right = [0.0] * n_samples
        lp_l = lp_r = sub_l = sub_r = 0.0
        inv_sr = 1.0 / sr
        for i in range(n_samples):
            t = i * inv_sr
            u = t / duration
            if u < 0.16:
                rise = u / 0.16
                swell = (rise * rise * (3.0 - 2.0 * rise)) * 0.80
            else:
                tail_u = (u - 0.16) / 0.84
                crest_boost = 0.80 + 0.20 * min(1.0, tail_u / 0.14)
                # Extended exponential wash-out multiplied by smooth fade-to-zero endpoint
                swell = crest_boost * exp(-2.45 * tail_u) * ((1.0 - tail_u) ** 1.35)
            cutoff = 0.018 + 0.11 * exp(-4.8 * abs(u - 0.18))
            wl = uniform(-1.0, 1.0)
            wr = uniform(-1.0, 1.0)
            lp_l += cutoff * (wl - lp_l)
            lp_r += cutoff * (wr - lp_r)
            sub_l += 0.009 * (wl - sub_l)
            sub_r += 0.009 * (wr - sub_r)
            if u < 0.14:
                fizz_env = ((u / 0.14) ** 2) * 0.65
            else:
                fizz_env = 0.65 * exp(-5.6 * (u - 0.14)) * (1.0 - u)
            fizz_l = (wl - lp_l) * 0.14 * fizz_env
            fizz_r = (wr - lp_r) * 0.14 * fizz_env
            left[i] = (lp_l * 0.65 + sub_l * 1.25 + fizz_l) * swell * 0.62
            right[i] = (lp_r * 0.65 + sub_r * 1.25 + fizz_r) * swell * 0.62
        return left, right

    def _build_star_pickup_sound(self, combo_step: int) -> pygame.mixer.Sound:
        """Synthesize a warm hollow-cavity resonance pulse with 4 diminishing stereo echoes."""
        exp = math.exp
        sin = math.sin
        pi2 = 2.0 * math.pi
        duration = 2.00
        sr = self.SAMPLE_RATE
        n_samples = int(sr * duration)
        left = [0.0] * n_samples
        right = [0.0] * n_samples

        # Consecutive pickups within 0.5s shift the hollow cavity pitch up by 2 semitones
        pitch_mult = 2.0 ** ((combo_step * 2.0) / 12.0)
        f_cavity = 156.0 * pitch_mult        # Warm hollow chamber fundamental
        f_fifth = f_cavity * 1.50            # Open fifth hollow tube harmonic
        f_air = f_cavity * 2.98              # Soft resonant air-column overtone

        inv_sr = 1.0 / sr
        smooth_alpha = 1.0 - exp(-2400.0 * inv_sr)

        # Main hollow pulse + 4 diminishing spatial echoes
        taps = [
            (0.00, 1.00, 0.00),   # Main hollow resonance
            (0.22, 0.46, -0.34),  # Echo 1
            (0.46, 0.22, 0.34),   # Echo 2
            (0.72, 0.10, -0.24),  # Echo 3
            (1.00, 0.04, 0.24),   # Echo 4
        ]

        pulse_dur = 0.72
        pulse_samples = int(pulse_dur * sr)

        for start_t, gain, pan in taps:
            start_idx = int(start_t * sr)
            pan_l = math.sqrt(0.5 * (1.0 - pan))
            pan_r = math.sqrt(0.5 * (1.0 + pan))

            ph1 = 0.0
            ph2 = 0.0
            ph3 = 0.0

            for k in range(pulse_samples):
                idx = start_idx + k
                if idx >= n_samples:
                    break
                lt = k * inv_sr
                u = lt / pulse_dur

                # Gentle upward cavity bloom as air column excites
                bloom_pitch = 1.0 - 0.045 * exp(-14.0 * lt)
                ph1 += (pi2 * f_cavity * bloom_pitch) * inv_sr
                ph2 += (pi2 * f_fifth * bloom_pitch) * inv_sr
                ph3 += (pi2 * f_air * bloom_pitch) * inv_sr

                # Smooth 28ms rounded onset so there is zero sharp transient
                atk = min(1.0, lt / 0.028)
                atk = atk * atk * (3.0 - 2.0 * atk)
                dec = ((1.0 - u) ** 1.5) * exp(-4.6 * u)
                env = atk * dec

                # Layered hollow chamber modes (fundamental + open fifth + damped air mode)
                cavity_sig = (
                    0.68 * sin(ph1)
                    + 0.34 * sin(ph2) * exp(-1.8 * lt)
                    + 0.14 * sin(ph3) * exp(-6.5 * lt)
                ) * env * gain * 0.76

                left[idx] += cavity_sig * pan_l
                right[idx] += cavity_sig * pan_r

        # Post-process through dual-stage low-pass smoothing + clean fade to 0% at 2.0s
        smooth_l = smooth2_l = 0.0
        smooth_r = smooth2_r = 0.0
        for i in range(n_samples):
            u = i / n_samples
            tail_fade = 1.0 if u < 0.85 else max(0.0, (1.0 - u) / 0.15)
            smooth_l += smooth_alpha * (left[i] - smooth_l)
            smooth2_l += smooth_alpha * (smooth_l - smooth2_l)
            smooth_r += smooth_alpha * (right[i] - smooth_r)
            smooth2_r += smooth_alpha * (smooth_r - smooth2_r)
            left[i] = smooth2_l * tail_fade
            right[i] = smooth2_r * tail_fade

        return self._samples_to_sound(left, right)

    def _build_plate_explosion_sound(self, seed: int = 0) -> pygame.mixer.Sound:
        rng = random.Random(900 + seed)
        uniform = rng.uniform
        exp = math.exp
        sin = math.sin
        tanh = math.tanh
        pi2 = 2.0 * math.pi
        duration = 6.00
        sr = self.SAMPLE_RATE
        n_samples = int(sr * duration)
        left = [0.0] * n_samples
        right = [0.0] * n_samples
        blast_phase = deep_sub_phase = grind_phase1 = grind_phase2 = 0.0
        blast_lp = 0.0
        lp1_l = lp2_l = 0.0
        lp1_r = lp2_r = 0.0
        norm_drive = 1.0 / tanh(2.2)
        f1_base = 27.5
        f2_base = f1_base * 1.44
        inv_sr = 1.0 / sr
        for i in range(n_samples):
            t = i * inv_sr
            u = t / duration
            if t < 0.95:
                bu = t / 0.95
                blast_freq = 24.0 + 52.0 * exp(-7.5 * bu)
                blast_phase += (pi2 * blast_freq) * inv_sr
                if t < 0.085:
                    a_t = t / 0.085
                    blast_atk = a_t * a_t * a_t * (a_t * (a_t * 6.0 - 15.0) + 10.0)
                else:
                    blast_atk = 1.0
                blast_env = blast_atk * ((1.0 - bu) ** 1.68) * exp(-3.7 * bu)
                raw_blast = tanh(sin(blast_phase) * 2.4) * norm_drive * blast_env * 0.63
                blast_lp += 0.12 * (raw_blast - blast_lp)
                blast_sig = blast_lp
            else:
                blast_sig = 0.0
            shift = 1.0 - 0.16 * u + 0.045 * sin(pi2 * 0.42 * t)
            grind_phase1 += (pi2 * (f1_base * shift)) * inv_sr
            grind_phase2 += (pi2 * (f2_base * shift)) * inv_sr
            deep_sub_phase += (pi2 * (f1_base * 0.68 * shift)) * inv_sr
            plate_osc = (0.52 * sin(grind_phase1) + 0.34 * sin(grind_phase2)
                         + 0.28 * sin(deep_sub_phase))
            plate_groan = tanh(plate_osc * 2.1) * norm_drive
            wl = uniform(-1.0, 1.0)
            wr = uniform(-1.0, 1.0)
            cutoff = 0.0072 + 0.028 * exp(-3.3 * u)
            lp1_l += cutoff * (wl - lp1_l)
            lp2_l += (cutoff * 1.38) * (lp1_l - lp2_l)
            lp1_r += cutoff * (wr - lp1_r)
            lp2_r += (cutoff * 1.38) * (lp1_r - lp2_r)
            if t < 0.150:
                r_t = t / 0.150
                rumble_atk = r_t * r_t * r_t * (r_t * (r_t * 6.0 - 15.0) + 10.0)
            else:
                rumble_atk = 1.0
            fade_to_zero = ((1.0 - u) ** 1.65) * exp(-1.20 * u)
            rumble_env = rumble_atk * fade_to_zero
            pan_mod = 0.14 * sin(pi2 * 0.35 * t)
            sig_l = blast_sig + (lp2_l * 2.25 * (1.0 - pan_mod) + plate_groan * 0.48) * rumble_env * 0.64
            sig_r = blast_sig + (lp2_r * 2.25 * (1.0 + pan_mod) + plate_groan * 0.48) * rumble_env * 0.64
            left[i] = sig_l
            right[i] = sig_r
        return self._samples_to_sound(left, right)

    def _build_blunt_hum_loop(self) -> pygame.mixer.Sound:
        duration = 2.00
        n_samples = int(self.SAMPLE_RATE * duration)
        left = [0.0] * n_samples
        right = [0.0] * n_samples
        f_fund = 58.0
        f_oct = 116.0
        lp_l = lp_r = 0.0
        norm_drive = 1.0 / math.tanh(1.8)
        for i in range(n_samples):
            t = i / self.SAMPLE_RATE
            wobble = 0.015 * math.sin(2.0 * math.pi * 2.0 * t)
            raw = (0.78 * math.sin(2.0 * math.pi * f_fund * t + wobble)
                   + 0.28 * math.sin(2.0 * math.pi * f_oct * t - wobble))
            blunt = math.tanh(raw * 1.8) * norm_drive
            lp_l += 0.026 * (blunt - lp_l)
            lp_r += 0.026 * (blunt - lp_r)
            left[i] = lp_l * 0.88
            right[i] = lp_r * 0.88
        return self._samples_to_sound(left, right)

    def _build_blunt_hum_echo(self) -> pygame.mixer.Sound:
        duration = 0.65
        n_samples = int(self.SAMPLE_RATE * duration)
        left = [0.0] * n_samples
        right = [0.0] * n_samples
        echo_delay = 0.20
        echo_dur = 0.42
        start_idx = int(echo_delay * self.SAMPLE_RATE)
        echo_samples = int(echo_dur * self.SAMPLE_RATE)
        f_fund = 58.0
        f_oct = 116.0
        lp = 0.0
        norm_drive = 1.0 / math.tanh(1.8)
        for k in range(echo_samples):
            idx = start_idx + k
            if idx >= n_samples:
                break
            lt = k / self.SAMPLE_RATE
            u = lt / echo_dur
            raw = (0.78 * math.sin(2.0 * math.pi * f_fund * lt)
                   + 0.28 * math.sin(2.0 * math.pi * f_oct * lt))
            blunt = math.tanh(raw * 1.8) * norm_drive
            lp += 0.022 * (blunt - lp)
            atk = min(1.0, lt / 0.025)
            dec = ((1.0 - u) ** 1.6) * math.exp(-3.4 * u)
            sig = lp * atk * dec * 0.46
            left[idx] = sig * 0.88
            right[idx] = sig * 1.00
        return self._samples_to_sound(left, right)

    def _build_underwater_loop(self) -> pygame.mixer.Sound:
        rng = random.Random(777)
        uniform = rng.uniform
        sin = math.sin
        pi2 = 2.0 * math.pi
        duration = 6.0
        sr = self.SAMPLE_RATE
        n_samples = int(sr * duration)
        out_l = [0.0] * n_samples
        out_r = [0.0] * n_samples
        lp1_l = lp2_l = 0.0
        lp1_r = lp2_r = 0.0
        inv_sr = 1.0 / sr
        for i in range(n_samples):
            t = i * inv_sr
            mod = 0.5 + 0.5 * sin(pi2 * (t / 3.0))
            cutoff1 = 0.014 + 0.010 * mod
            cutoff2 = 0.022
            wl = uniform(-1.0, 1.0)
            wr = uniform(-1.0, 1.0)
            lp1_l += cutoff1 * (wl - lp1_l)
            lp2_l += cutoff2 * (lp1_l - lp2_l)
            lp1_r += cutoff1 * (wr - lp1_r)
            lp2_r += cutoff2 * (lp1_r - lp2_r)
            swell_l = 0.08 * sin(pi2 * 1.0 * t) + 0.04 * sin(pi2 * 2.0 * t + 0.7)
            swell_r = 0.08 * sin(pi2 * 1.0 * t + 0.4) + 0.04 * sin(pi2 * 2.0 * t + 1.9)
            env = 0.78 + 0.22 * sin(pi2 * (t / 6.0))
            out_l[i] = (lp2_l * 2.8 + swell_l) * env * 0.55
            out_r[i] = (lp2_r * 2.8 + swell_r) * env * 0.55
        return self._samples_to_sound(out_l, out_r)

    def reset_combo(self) -> None:
        self.time_since_last_star = 999.0
        self.star_combo_step = 0
        self.pending_explosions.clear()
        self.stop_timeout_hum(play_echo=False)

    def start_underwater_ambience(self) -> None:
        if not self.enabled:
            return
        self.underwater_loop.set_volume(self._eff_vol(UNDERWATER_VOLUME))
        if self.underwater_channel is None or not self.underwater_channel.get_busy():
            self.underwater_channel = self.underwater_loop.play(loops=-1, fade_ms=400)

    def update_timeout_hum(self, remaining_seconds: float) -> None:
        if not self.enabled:
            return
        if remaining_seconds > 4.0 or remaining_seconds <= 0.0:
            if self.hum_active:
                self.stop_timeout_hum(play_echo=(remaining_seconds <= 0.0))
            return
        u = max(0.0, min(1.0, (4.0 - remaining_seconds) / 4.0))
        loudness_frac = 0.25 + 0.75 * u
        self.hum_target_vol = HUM_MAX_VOLUME * loudness_frac
        applied = self._eff_vol(self.hum_target_vol)
        if not self.hum_active or self.hum_channel is None or not self.hum_channel.get_busy():
            self.blunt_hum_loop.set_volume(applied)
            self.hum_channel = self.blunt_hum_loop.play(loops=-1, fade_ms=80)
            self.hum_active = True
        else:
            self.hum_channel.set_volume(applied)

    def stop_timeout_hum(self, play_echo: bool = False) -> None:
        if not self.enabled:
            return
        if self.hum_channel is not None and self.hum_channel.get_busy():
            self.hum_channel.stop()
        self.hum_active = False
        if play_echo and not self.muted and self.master_volume > 0.001:
            self.blunt_hum_echo.set_volume(self._eff_vol(HUM_MAX_VOLUME))
            self.blunt_hum_echo.play()

    def play_tide_collision(self) -> None:
        if not self.enabled or self.muted or self.master_volume <= 0.001:
            return
        snd = random.choice(self.tide_crash_sounds)
        snd.set_volume(self._eff_vol(TIDE_VOLUME))
        snd.play()

    def play_tide_recede(self) -> None:
        """Play reversed tide wave swell as ocean halves part toward left and right sides."""
        if not self.enabled or self.muted or self.master_volume <= 0.001:
            return
        snd = random.choice(self.tide_recede_sounds)
        snd.set_volume(self._eff_vol(TIDE_VOLUME * 0.85))
        snd.play()

    def play_star_pickup(self) -> None:
        if not self.enabled or self.muted or self.master_volume <= 0.001:
            return
        if self.time_since_last_star <= STAR_CHAIN_WINDOW:
            self.star_combo_step = min(len(self.star_pickup_sounds) - 1, self.star_combo_step + 1)
        else:
            self.star_combo_step = 0
        self.time_since_last_star = 0.0
        snd = self.star_pickup_sounds[self.star_combo_step]
        snd.set_volume(self._eff_vol(STAR_PICKUP_VOLUME))
        snd.play()

    def play_star_explosion(self, simultaneous_count: int = 1) -> None:
        if not self.enabled or self.muted or self.master_volume <= 0.001 or simultaneous_count <= 0:
            return
        total_vol = min(1.0, EXPLOSION_VOLUME * (1.0 + 0.05 * (simultaneous_count - 1)))
        layer_vol = min(1.0, total_vol / (1.0 + 0.35 * (simultaneous_count - 1)))
        self.plate_explosion_sound.set_volume(self._eff_vol(layer_vol))
        self.plate_explosion_sound.play()
        for idx in range(1, simultaneous_count):
            delay = idx * EXPLOSION_STAGGER_DELAY
            self.pending_explosions.append((delay, layer_vol))

    def update(self, dt: float) -> None:
        self.time_since_last_star += dt
        if self.enabled:
            if self.pending_explosions:
                remaining = []
                for delay, vol in self.pending_explosions:
                    new_delay = delay - dt
                    if new_delay <= 0.0:
                        if not self.muted and self.master_volume > 0.001:
                            self.plate_explosion_sound.set_volume(self._eff_vol(vol))
                            self.plate_explosion_sound.play()
                    else:
                        remaining.append((new_delay, vol))
                self.pending_explosions = remaining
            if self.underwater_channel is None or not self.underwater_channel.get_busy():
                self.start_underwater_ambience()
