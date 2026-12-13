import math
import sys

import pygame

from display import DisplayManager
from config import (
    BASE_MIN_STAR_DIST,
    BASE_NUM_STARS,
    BASE_STAR_RADIUS,
    CAMERA_OMEGA,
    CAMERA_SETTLE_DIST,
    CLOSE_SLIDE_DURATION,
    DEFAULT_DIFFICULTY,
    DIFFICULTY_LEVEL_STEP,
    FIRST_LEVEL_MEMORIZE_SCALE,
    FPS,
    HEIGHT,
    HOLD_OPEN_DURATION,
    IDLE_DRIFT_AMP,
    IDLE_DRIFT_PERIOD,
    MAGE_RADIUS,
    MAGE_START_Y,
    MAX_DIFFICULTY,
    OPEN_SLIDE_DURATION,
    PRE_SCROLL_DELAY,
    STAR_PULSE_MAX,
    STAR_PULSE_MIN,
    STAR_PULSE_PERIOD,
    WIDTH,
)
from entities import Mage, Star, spawn_stars
from scenes import SceneManager
from sounds import SoundEngine
from storage import load_config, load_scores, save_config, save_scores
from visuals import (
    OCEAN_CENTER_FADE_IN_DURATION,
    OCEAN_SIDE_FADE_OUT_DURATION,
    OceanVisuals,
    clamp,
    smootherstep_quintic,
    step_critically_damped_spring,
)

BASE_ROUND_TIME_LIMIT = 20.0
GAME_OVER_FADE_DURATION = 1.5
DROWNING_TIME_FROM_TOP = 4.0
DROWNING_SPEED = float(HEIGHT) / DROWNING_TIME_FROM_TOP


def get_difficulty_params(difficulty: float):
    above_one = max(0.0, round(difficulty - 1.0, 4))
    star_tiers = int(math.floor((above_one + 1e-6) / 0.3))
    star_count = BASE_NUM_STARS + star_tiers
    size_scale = 0.9 ** star_tiers
    star_radius = max(8.0, BASE_STAR_RADIUS * size_scale)
    min_star_dist = max(star_radius * 2.15, BASE_MIN_STAR_DIST * size_scale)
    speed_steps = above_one / 0.2
    global_speed_mult = 1.0 + 0.1 * speed_steps
    return star_count, star_radius, min_star_dist, global_speed_mult


def get_timer_tier(difficulty: float) -> int:
    above_one = max(0.0, round(difficulty - 1.0, 4))
    return int(math.floor((above_one + 1e-6) / 0.5))


class Game:
    """State machine, camera physics, difficulty progression, loss timer, audio, rendering."""

    def __init__(self) -> None:
        pygame.mixer.pre_init(frequency=22050, size=-16, channels=2, buffer=512)
        pygame.init()
        self.display = DisplayManager()
        self.screen = self.display.canvas
        self.world_surface = pygame.Surface((WIDTH, HEIGHT)).convert()
        self.clock = pygame.time.Clock()
        self.running = True
        self.paused = False
        self.pause_page = "PAUSE"  # "PAUSE" | "MENU" | "TUTORIAL" | "SETTINGS"
        self.dragging_volume = False
        self.press_start_time = None
        self.last_valid_tap_time = -999.0
        self.ignore_until_release = False
        self.overlay_time = 0.0

        cfg = load_config()
        scores = load_scores()
        self.blink_mode = cfg.get("blink_mode", "tap")
        self.blink_tap_guard = cfg.get("blink_tap_guard", True)
        self.best_stars = scores["best_stars"]
        self.best_wave = scores["best_wave"]
        self.new_best_achieved = False

        self.scenes = SceneManager()
        self.sounds = None
        self.mage = Mage()
        self.ocean = OceanVisuals()
        self.reset()

        self.scenes.draw_boot_splash(self.screen, self.ocean)
        self.display.present()
        self.sounds = SoundEngine()
        self.sounds.set_master_volume(cfg["master_volume"])
        if cfg["muted"] != self.sounds.muted:
            self.sounds.toggle_mute()
        self.state = "START"

    # ------------------------------------------------------------------ reset
    def reset(self) -> None:
        self.state = "INITIAL_MEMORIZE"
        self.paused = False
        self.pause_page = "PAUSE"
        self.dragging_volume = False
        self.game_difficulty = DEFAULT_DIFFICULTY
        self.phase_timer = 0.0
        self.total_time = 0.0
        self.round_time_limit = BASE_ROUND_TIME_LIMIT
        self.round_timer = self.round_time_limit
        self.last_timer_tier = get_timer_tier(self.game_difficulty)
        self.camera_base_y = 0.0
        self.camera_y = 0.0
        self.camera_vel_y = 0.0
        self.camera_zoom = 1.0
        (
            self.wave_star_count,
            self.wave_star_radius,
            self.wave_min_dist,
            _,
        ) = get_difficulty_params(self.game_difficulty)
        if self.sounds is not None:
            self.sounds.reset_combo()
        self.mage.reset()
        self.ocean.reset()
        self.ocean.reset_timeout_cues(self.mage.pos)
        self.stars: list[Star] = spawn_stars(
            self.wave_star_count, self.wave_star_radius, self.wave_min_dist
        )
        self.collected_count = 0
        self.total_collected = 0
        self.current_wave = 1
        self.new_best_achieved = False
        self.wave_mode = "CLOSED"
        self.wave_elapsed = 0.0
        self.wave_duration = 1.0

    def _can_pause(self) -> bool:
        return self.state not in ("START", "GAME_OVER")

    def toggle_pause(self) -> None:
        if not self._can_pause():
            return
        self.paused = not self.paused
        self.dragging_volume = False
        if self.paused:
            self.pause_page = "PAUSE"
            if self.sounds is not None:
                self.sounds.stop_timeout_hum(play_echo=False)

    def _save_audio_config(self) -> None:
        vol = self.sounds.master_volume if self.sounds is not None else 1.0
        muted = self.sounds.muted if self.sounds is not None else False
        save_config(vol, muted, self.blink_mode, self.blink_tap_guard)

    def _record_personal_best(self) -> None:
        updated = False
        if self.total_collected > self.best_stars:
            self.best_stars = self.total_collected
            self.new_best_achieved = True
            updated = True
        if self.current_wave > self.best_wave:
            self.best_wave = self.current_wave
            updated = True
        if updated:
            save_scores(self.best_stars, self.best_wave)

    def _apply_slider_x(self, mouse_x: int) -> None:
        if self.sounds is None:
            return
        track_w = 270
        track_x = WIDTH // 2 - track_w // 2
        vol = clamp((mouse_x - track_x) / float(track_w), 0.0, 1.0)
        if self.sounds.muted and vol > 0.0:
            self.sounds.toggle_mute()
        self.sounds.set_master_volume(vol)
        self._save_audio_config()

    def _sync_round_timer_with_difficulty(self) -> None:
        current_tier = get_timer_tier(self.game_difficulty)
        if current_tier > self.last_timer_tier:
            steps = current_tier - self.last_timer_tier
            for _ in range(steps):
                self.round_time_limit *= 0.9
            self.last_timer_tier = current_tier
        elif current_tier < self.last_timer_tier:
            self.round_time_limit = BASE_ROUND_TIME_LIMIT * (0.9 ** current_tier)
            self.last_timer_tier = current_tier

    def try_teleport_to_closest_star(self) -> bool:
        if not self.mage.has_teleport_charge or self.state != "COLLECT" or self.paused:
            return False
        uncollected = [s for s in self.stars if not s.collected]
        if not uncollected:
            return False
        closest_star = min(uncollected, key=lambda s: self.mage.pos.distance_squared_to(s.pos))
        origin = self.mage.pos.copy()
        dest = closest_star.pos.copy()
        self.mage.consume_teleport_to(dest)
        self.ocean.on_press((int(round(origin.x)), int(round(origin.y))))
        self.ocean.on_press((int(round(dest.x)), int(round(dest.y))))
        return True

    # ----------------------------------------------------------------- events
    def handle_events(self) -> None:
        for event in self.display.poll_events():
            if event.type == pygame.QUIT:
                self.running = False
            elif event.type == pygame.MOUSEBUTTONDOWN and event.button == 1:
                if self.scenes.pause_rect.collidepoint(event.pos) and self._can_pause():
                    self.ignore_until_release = True
                    self.toggle_pause()
                elif self.paused:
                    self.ignore_until_release = True
                    if self.pause_page == "PAUSE":
                        if self.scenes.menu_btn_rect.collidepoint(event.pos):
                            self.pause_page = "MENU"
                        else:
                            self.paused = False
                    elif self.pause_page == "MENU":
                        if self.scenes.menu_tutorial_rect.collidepoint(event.pos):
                            self.pause_page = "TUTORIAL"
                        elif self.scenes.menu_settings_rect.collidepoint(event.pos):
                            self.pause_page = "SETTINGS"
                        elif self.scenes.menu_quit_rect.collidepoint(event.pos):
                            self.running = False
                        else:
                            self.pause_page = "PAUSE"
                    elif self.pause_page == "TUTORIAL":
                        self.pause_page = "MENU"
                    elif self.pause_page == "SETTINGS":
                        if self.scenes.settings_slider_rect.collidepoint(event.pos):
                            self.dragging_volume = True
                            self._apply_slider_x(event.pos[0])
                        elif self.scenes.settings_mute_rect.collidepoint(event.pos):
                            if self.sounds:
                                self.sounds.toggle_mute()
                                self._save_audio_config()
                        elif self.scenes.settings_blink_mode_rect.collidepoint(event.pos):
                            self.blink_mode = (
                                "double_tap" if self.blink_mode == "tap" else "tap"
                            )
                            self.last_valid_tap_time = -999.0
                            self._save_audio_config()
                        elif self.scenes.settings_tap_guard_rect.collidepoint(event.pos):
                            self.blink_tap_guard = not self.blink_tap_guard
                            self.last_valid_tap_time = -999.0
                            self._save_audio_config()
                        elif self.scenes.settings_back_rect.collidepoint(event.pos):
                            self.dragging_volume = False
                            self.pause_page = "MENU"
                elif self.state == "START":
                    self.ignore_until_release = True
                    self.reset()
                    if self.sounds:
                        self.sounds.play_tide_recede()
                elif self.state == "GAME_OVER":
                    self.ignore_until_release = True
                    if self.scenes.gameover_quit_rect.collidepoint(event.pos):
                        self.running = False
                    else:
                        self.reset()
                elif not self.ignore_until_release:
                    self.press_start_time = self.total_time
                    self.ocean.on_press(event.pos)
                    if not self.blink_tap_guard:
                        if self.blink_mode == "tap":
                            self.try_teleport_to_closest_star()
                        else:
                            if (self.total_time - self.last_valid_tap_time) <= 0.32:
                                self.last_valid_tap_time = -999.0
                                self.try_teleport_to_closest_star()
                            else:
                                self.last_valid_tap_time = self.total_time
            elif event.type == pygame.MOUSEBUTTONUP and event.button == 1:
                if (
                    self.blink_tap_guard
                    and self.press_start_time is not None
                    and not self.ignore_until_release
                    and not self.paused
                    and self.state == "COLLECT"
                ):
                    hold_dur = self.total_time - self.press_start_time
                    if hold_dur <= 0.18:
                        if self.blink_mode == "tap":
                            self.try_teleport_to_closest_star()
                        else:
                            if (self.total_time - self.last_valid_tap_time) <= 0.32:
                                self.last_valid_tap_time = -999.0
                                self.try_teleport_to_closest_star()
                            else:
                                self.last_valid_tap_time = self.total_time
                self.press_start_time = None
                self.dragging_volume = False
                self.ignore_until_release = False
            elif event.type == pygame.MOUSEMOTION:
                if self.paused and self.pause_page == "SETTINGS" and self.dragging_volume:
                    self._apply_slider_x(event.pos[0])

    # ----------------------------------------------------------------- update
    def update(self, dt: float, raw_dt: float) -> None:
        self.overlay_time += raw_dt

        mouse_down = self.display.pointer_held()
        if not mouse_down:
            self.ignore_until_release = False

        if self.paused:
            if self.sounds:
                self.sounds.update(0.0)
            return

        virtual_mouse = self.display.pointer_pos()
        self.total_time += dt
        if self.sounds:
            self.sounds.update(dt)

        exploded_this_frame = 0
        for star in self.stars:
            if star.update(dt):
                exploded_this_frame += 1
        if exploded_this_frame > 0 and self.sounds:
            self.sounds.play_star_explosion(exploded_this_frame)

        idle_hover = IDLE_DRIFT_AMP * (
            0.72 * math.sin((2.0 * math.pi * self.total_time) / IDLE_DRIFT_PERIOD)
            + 0.28 * math.sin((2.0 * math.pi * self.total_time) / (IDLE_DRIFT_PERIOD * 0.43))
        )
        desired_cam_y = self.camera_base_y + idle_hover
        prev_camera_y = self.camera_y
        self.camera_y, self.camera_vel_y = step_critically_damped_spring(
            self.camera_y, self.camera_vel_y, desired_cam_y, CAMERA_OMEGA, dt
        )
        cam_delta_y = self.camera_y - prev_camera_y
        for star in self.stars:
            star.pos.y += cam_delta_y
        if self.state not in ("GAME_OVER", "START"):
            self.mage.pos.y = max(
                float(self.mage.radius),
                min(float(HEIGHT - self.mage.radius), self.mage.pos.y + cam_delta_y),
            )
            self.mage.ring_center.y += cam_delta_y
        if self.mage.blink_origin is not None:
            self.mage.blink_origin.y += cam_delta_y

        self.wave_mode = "CLOSED"
        self.wave_elapsed = 0.0
        self.wave_duration = 1.0
        is_holding = mouse_down and not self.ignore_until_release

        if self.state == "START":
            self.camera_zoom = 1.0

        elif self.state == "INITIAL_MEMORIZE":
            self.camera_zoom = 1.0
            self.mage.update(is_holding, dt, speed_scale_factor=FIRST_LEVEL_MEMORIZE_SCALE, target_pos=virtual_mouse)
            self.phase_timer += dt
            if self.phase_timer < OPEN_SLIDE_DURATION:
                self.wave_mode = "OPENING"
                self.wave_elapsed = self.phase_timer
                self.wave_duration = OPEN_SLIDE_DURATION
                self.ocean.ocean_alpha = 1.0
            elif self.phase_timer < OPEN_SLIDE_DURATION + HOLD_OPEN_DURATION:
                self.wave_mode = "OPEN"
                hold_elapsed = self.phase_timer - OPEN_SLIDE_DURATION
                self.ocean.ocean_alpha = 1.0 - smootherstep_quintic(
                    hold_elapsed / OCEAN_SIDE_FADE_OUT_DURATION
                )
            elif self.phase_timer < OPEN_SLIDE_DURATION + HOLD_OPEN_DURATION + CLOSE_SLIDE_DURATION:
                self.wave_mode = "CLOSING"
                self.wave_elapsed = self.phase_timer - (OPEN_SLIDE_DURATION + HOLD_OPEN_DURATION)
                self.wave_duration = CLOSE_SLIDE_DURATION
                self.ocean.ocean_alpha = smootherstep_quintic(
                    self.wave_elapsed / OCEAN_CENTER_FADE_IN_DURATION
                )
            else:
                self.wave_mode = "CLOSED"
                self.ocean.ocean_alpha = 1.0
                self.state = "COLLECT"
                self.phase_timer = 0.0
                self.round_timer = self.round_time_limit
                self.ocean.seam_splash(95)
                self.ocean.start_seam_fade(self.total_time)
                if self.sounds:
                    self.sounds.play_tide_collision()

        elif self.state == "COLLECT":
            self.wave_mode = "CLOSED"
            self.mage.update(is_holding, dt, speed_scale_factor=1.0, target_pos=virtual_mouse)
            self.round_timer = max(0.0, self.round_timer - dt)
            if self.sounds:
                self.sounds.update_timeout_hum(self.round_timer)
            if self.round_timer <= 6.0:
                zoom_u = clamp((6.0 - self.round_timer) / 4.0, 0.0, 1.0)
                smooth_zoom_u = zoom_u * zoom_u * (3.0 - 2.0 * zoom_u)
                self.camera_zoom = 1.0 + 0.25 * smooth_zoom_u
            else:
                self.camera_zoom = 1.0
            for star in self.stars:
                if not star.collected:
                    pickup_dist = self.mage.radius + star.radius
                    if self.mage.pos.distance_to(star.pos) <= pickup_dist:
                        star.collect()
                        self.mage.advance_blink_cooldown(0.25)
                        if self.sounds:
                            self.sounds.play_star_pickup()
                        self.collected_count += 1
                        self.total_collected += 1
                        self._record_personal_best()
            if self.collected_count >= self.wave_star_count:
                forced_explosions = 0
                for star in self.stars:
                    if star.force_explode():
                        forced_explosions += 1
                if forced_explosions > 0 and self.sounds:
                    self.sounds.play_star_explosion(forced_explosions)
                self.current_wave += 1
                self._record_personal_best()
                self.game_difficulty = min(
                    MAX_DIFFICULTY, round(self.game_difficulty + DIFFICULTY_LEVEL_STEP, 2)
                )
                self._sync_round_timer_with_difficulty()
                if self.sounds:
                    self.sounds.stop_timeout_hum(play_echo=False)
                self.ocean.reset_timeout_cues(self.mage.pos)
                self.state = "PRE_SCROLL_WAIT"
                self.phase_timer = 0.0
                self.wave_mode = "OPENING"
                self.wave_elapsed = 0.0
                self.wave_duration = OPEN_SLIDE_DURATION
                self.ocean.start_seam_fade_in()
                self.ocean.seam_splash(24, gentle=True)
                if self.sounds:
                    self.sounds.play_tide_recede()
            elif self.round_timer <= 0.0:
                self.state = "GAME_OVER"
                self.phase_timer = 0.0
                self.wave_mode = "CLOSED"
                if self.sounds:
                    self.sounds.stop_timeout_hum(play_echo=True)
                self.mage.start_drowning()
                self.mage.vel.x *= 0.35
                self.mage.vel.y = DROWNING_SPEED

        elif self.state == "PRE_SCROLL_WAIT":
            self.camera_zoom += (1.0 - self.camera_zoom) * min(1.0, dt * 8.0)
            self.mage.update(is_holding, dt, speed_scale_factor=1.0, target_pos=virtual_mouse)
            self.phase_timer += dt
            if self.phase_timer < OPEN_SLIDE_DURATION:
                self.wave_mode = "OPENING"
                self.wave_elapsed = self.phase_timer
                self.wave_duration = OPEN_SLIDE_DURATION
                self.ocean.ocean_alpha = 1.0
            else:
                self.wave_mode = "OPEN"
                side_elapsed = self.phase_timer - OPEN_SLIDE_DURATION
                self.ocean.ocean_alpha = 1.0 - smootherstep_quintic(
                    side_elapsed / OCEAN_SIDE_FADE_OUT_DURATION
                )
            if self.phase_timer >= PRE_SCROLL_DELAY:
                self.wave_mode = "OPEN"
                self.phase_timer = 0.0
                scroll_distance = max(240.0, MAGE_START_Y - self.mage.pos.y)
                self.camera_base_y += scroll_distance
                (
                    self.wave_star_count,
                    self.wave_star_radius,
                    self.wave_min_dist,
                    _,
                ) = get_difficulty_params(self.game_difficulty)
                next_stars = spawn_stars(
                    self.wave_star_count,
                    self.wave_star_radius,
                    self.wave_min_dist,
                    y_offset=-scroll_distance + idle_hover,
                )
                self.stars = [s for s in self.stars if s.collected] + next_stars
                self.collected_count = 0
                self.state = "SCROLL_NEXT_WAVE"

        elif self.state == "SCROLL_NEXT_WAVE":
            self.camera_zoom = 1.0
            self.wave_mode = "OPEN"
            self.mage.update(is_holding, dt, speed_scale_factor=1.0, target_pos=virtual_mouse)
            self.ocean.ocean_alpha = max(
                0.0, self.ocean.ocean_alpha - dt / OCEAN_SIDE_FADE_OUT_DURATION
            )
            remaining_pan = abs(desired_cam_y - self.camera_y)
            if remaining_pan <= CAMERA_SETTLE_DIST:
                self.stars = [s for s in self.stars if not s.collected]
                self.phase_timer = 0.0
                self.state = "MEMORIZE_HOLD_CLOSE"

        elif self.state == "MEMORIZE_HOLD_CLOSE":
            self.camera_zoom = 1.0
            self.mage.update(is_holding, dt, speed_scale_factor=1.0, target_pos=virtual_mouse)
            self.phase_timer += dt
            if self.phase_timer < HOLD_OPEN_DURATION:
                self.wave_mode = "OPEN"
                self.ocean.ocean_alpha = 0.0
            elif self.phase_timer < HOLD_OPEN_DURATION + CLOSE_SLIDE_DURATION:
                self.wave_mode = "CLOSING"
                self.wave_elapsed = self.phase_timer - HOLD_OPEN_DURATION
                self.wave_duration = CLOSE_SLIDE_DURATION
                self.ocean.ocean_alpha = smootherstep_quintic(
                    self.wave_elapsed / OCEAN_CENTER_FADE_IN_DURATION
                )
            else:
                self.wave_mode = "CLOSED"
                self.ocean.ocean_alpha = 1.0
                self.state = "COLLECT"
                self.phase_timer = 0.0
                self.round_timer = self.round_time_limit
                self.ocean.seam_splash(95)
                self.ocean.start_seam_fade(self.total_time)
                if self.sounds:
                    self.sounds.play_tide_collision()

        elif self.state == "GAME_OVER":
            self.wave_mode = "CLOSED"
            self.phase_timer += dt
            fade_t = smootherstep_quintic(self.phase_timer / GAME_OVER_FADE_DURATION)
            self.camera_zoom = 1.25 - 0.25 * fade_t
            self.mage.update_drowning(dt)
            if self.mage.blink_flash_timer > 0.0:
                self.mage.blink_flash_timer = max(0.0, self.mage.blink_flash_timer - dt)
            self.mage.vel.x *= max(0.0, 1.0 - 3.5 * dt)
            self.mage.vel.y = DROWNING_SPEED
            sink_limit_y = float(HEIGHT + MAGE_RADIUS + 40)
            if self.mage.pos.y < sink_limit_y:
                self.mage.pos.x = clamp(
                    self.mage.pos.x + self.mage.vel.x * dt,
                    float(MAGE_RADIUS),
                    float(WIDTH - MAGE_RADIUS),
                )
                self.mage.pos.y = min(sink_limit_y, self.mage.pos.y + DROWNING_SPEED * dt)

        if self.state == "COLLECT":
            timeout_rem = self.round_timer
        elif self.state == "GAME_OVER":
            timeout_rem = 0.0
        else:
            timeout_rem = None
        self.ocean.update(dt, self.total_time, cam_delta_y, self.mage.pos, timeout_rem)

    # ------------------------------------------------------------------- draw
    def draw(self) -> None:
        target = self.world_surface
        self.ocean.draw_background(target)

        pulse_wave = 0.5 * (1.0 - math.cos((2.0 * math.pi * self.total_time) / STAR_PULSE_PERIOD))
        uncollected_scale = STAR_PULSE_MIN + (STAR_PULSE_MAX - STAR_PULSE_MIN) * pulse_wave
        if self.wave_mode != "CLOSED":
            for star in self.stars:
                star.draw_uncollected(target, uncollected_scale)

        self.ocean.draw_waves(
            target,
            self.wave_mode,
            self.wave_elapsed,
            self.wave_duration,
            self.total_time,
        )

        active_echoes = []
        for idx, star in enumerate(self.stars):
            echo = star.get_active_echo()
            if echo is not None:
                active_echoes.append((idx, echo[0], echo[1]))
        for idx, star in enumerate(self.stars):
            if star.collected:
                other_echoes = [(pos, rad) for oi, pos, rad in active_echoes if oi != idx]
                star.draw_collected(target, other_echoes)

        self.mage.draw(target)
        self.ocean.draw_timeout_shadow_ring(target)

        if self.camera_zoom > 1.001:
            zoom_w = int(round(WIDTH * self.camera_zoom))
            zoom_h = int(round(HEIGHT * self.camera_zoom))
            zoomed = pygame.transform.smoothscale(target, (zoom_w, zoom_h))
            offset_x = int(round(clamp(self.mage.pos.x * (1.0 - self.camera_zoom), WIDTH - zoom_w, 0)))
            offset_y = int(round(clamp(self.mage.pos.y * (1.0 - self.camera_zoom), HEIGHT - zoom_h, 0)))
            self.screen.blit(zoomed, (offset_x, offset_y))
        else:
            self.screen.blit(target, (0, 0))

        self.ocean.draw_vignette(self.screen)

        if self.state != "START":
            self.scenes.draw_hud(self.screen, self.collected_count, self.wave_star_count)

        if self.state == "GAME_OVER":
            self.scenes.draw_game_over_screen(
                self.screen,
                self.phase_timer,
                GAME_OVER_FADE_DURATION,
                self.total_collected,
                self.best_stars,
                self.new_best_achieved,
            )

        if self.state == "START":
            self.scenes.draw_start_screen(self.screen, self.overlay_time, self.blink_mode)
        elif self.paused:
            if self.pause_page == "MENU":
                self.scenes.draw_menu_screen(self.screen, self.overlay_time)
            elif self.pause_page == "TUTORIAL":
                self.scenes.draw_start_screen(self.screen, self.overlay_time, self.blink_mode)
            elif self.pause_page == "SETTINGS":
                vol = self.sounds.master_volume if self.sounds else 1.0
                muted = (self.sounds is None) or (not self.sounds.enabled) or self.sounds.muted
                self.scenes.draw_settings_screen(
                    self.screen,
                    self.overlay_time,
                    vol,
                    muted,
                    self.blink_mode,
                    self.blink_tap_guard,
                )
            else:
                self.scenes.draw_pause_screen(self.screen, self.overlay_time)

        if self._can_pause():
            self.scenes.draw_pause_icon(self.screen, self.paused)

        self.display.present()

    # -------------------------------------------------------------------- run
    def run(self) -> None:
        while self.running:
            raw_dt = min(self.clock.tick(FPS) / 1000.0, 0.05)
            _, _, _, global_game_speed = get_difficulty_params(self.game_difficulty)
            dt = raw_dt * global_game_speed
            self.handle_events()
            self.update(dt, raw_dt)
            self.draw()
        pygame.quit()
        sys.exit()


if __name__ == "__main__":
    Game().run()
