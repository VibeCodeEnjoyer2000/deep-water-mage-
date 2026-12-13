import math
import random

import pygame

from config import (
    HEIGHT,
    MAGE_ACCEL,
    MAGE_COLOR,
    MAGE_CORE_COLOR,
    MAGE_DECEL,
    MAGE_MAX_SPEED,
    MAGE_RADIUS,
    MAGE_SLOW_RADIUS,
    MAGE_START_X,
    MAGE_START_Y,
    STAR_COLLECTED_COLOR,
    STAR_COLLECTED_CORE,
    STAR_COLOR,
    STAR_CORE_COLOR,
    STAR_EXPLODE_COLOR,
    STAR_EXPLODE_CORE,
    STAR_EXPLODE_DURATION,
    STAR_EXPLODE_WAVE_RANGE,
    STAR_FADE_DURATION,
    STAR_MAX_X,
    STAR_MAX_Y,
    STAR_MIN_SHRINK_SCALE,
    STAR_MIN_X,
    STAR_MIN_Y,
    WIDTH,
)
from visuals import (
    draw_canceling_echo_ring,
    draw_shockwave_ring,
    draw_subpixel_orb,
    get_scratch,
    lerp_color,
)

MAGE_ATTRACT_PERIOD = 5.0
MAGE_ATTRACT_START_RADIUS = max(WIDTH, HEIGHT) * 0.95
MAGE_DROWN_COLOR_DURATION = 2.0
MAGE_WASHED_CORE_COLOR = (156, 162, 172)
MAGE_WASHED_GLOW_COLOR = (92, 98, 108)


class Mage:
    """Player-controlled orb with capped acceleration, 5s attract echo, blink charge, and drowning fade."""

    def __init__(self, x: float = MAGE_START_X, y: float = MAGE_START_Y) -> None:
        self.pos = pygame.Vector2(x, y)
        self.ring_center = pygame.Vector2(x, y)
        self.vel = pygame.Vector2(0.0, 0.0)
        self.radius = MAGE_RADIUS
        self.attract_timer = 0.0
        self.has_teleport_charge = False
        self.blink_flash_timer = 0.0
        self.blink_origin: pygame.Vector2 | None = None
        self.drowning = False
        self.drown_timer = 0.0

    def reset(self, x: float = MAGE_START_X, y: float = MAGE_START_Y) -> None:
        self.pos = pygame.Vector2(x, y)
        self.ring_center = pygame.Vector2(x, y)
        self.vel = pygame.Vector2(0.0, 0.0)
        self.attract_timer = 0.0
        self.has_teleport_charge = False
        self.blink_flash_timer = 0.0
        self.blink_origin = None
        self.drowning = False
        self.drown_timer = 0.0

    def start_drowning(self) -> None:
        self.drowning = True
        self.drown_timer = 0.0

    def update_drowning(self, dt: float) -> None:
        if self.drowning and self.drown_timer < MAGE_DROWN_COLOR_DURATION:
            self.drown_timer = min(MAGE_DROWN_COLOR_DURATION, self.drown_timer + dt)

    def advance_blink_cooldown(self, seconds: float = 0.25) -> None:
        """Advance blink cooldown progress by seconds (0.25s on 5s period) on star pickup."""
        if self.has_teleport_charge or self.drowning:
            return
        self.attract_timer = min(
            MAGE_ATTRACT_PERIOD,
            self.attract_timer + seconds,
        )
        if self.attract_timer >= MAGE_ATTRACT_PERIOD:
            self.attract_timer = MAGE_ATTRACT_PERIOD
            self.has_teleport_charge = True

    def consume_teleport_to(self, destination: pygame.Vector2) -> None:
        self.blink_origin = self.pos.copy()
        self.blink_flash_timer = 0.35
        self.pos = destination.copy()
        self.ring_center = destination.copy()
        self.vel = pygame.Vector2(0.0, 0.0)
        self.has_teleport_charge = False
        self.attract_timer = 0.0

    def update(self, is_holding: bool, dt: float, speed_scale_factor: float = 1.0, target_pos=None) -> None:
        if self.blink_flash_timer > 0.0:
            self.blink_flash_timer = max(0.0, self.blink_flash_timer - dt)

        if not self.has_teleport_charge and not self.drowning:
            self.attract_timer += dt
            if self.attract_timer >= MAGE_ATTRACT_PERIOD:
                self.attract_timer = MAGE_ATTRACT_PERIOD
                self.has_teleport_charge = True

        effective_max_speed = MAGE_MAX_SPEED * speed_scale_factor
        if is_holding and effective_max_speed > 0.0:
            if target_pos is None:
                target_pos = pygame.mouse.get_pos()
            target = pygame.Vector2(target_pos)
            target.x = max(self.radius, min(WIDTH - self.radius, target.x))
            target.y = max(self.radius, min(HEIGHT - self.radius, target.y))
            to_target = target - self.pos
            dist = to_target.length()
            if dist > 0.5:
                dist_scale = min(1.0, dist / MAGE_SLOW_RADIUS)
                desired_vel = to_target.normalize() * (effective_max_speed * dist_scale)
            else:
                desired_vel = pygame.Vector2(0.0, 0.0)
            vel_diff = desired_vel - self.vel
            max_dv = MAGE_ACCEL * dt
            if vel_diff.length() <= max_dv:
                self.vel = desired_vel
            else:
                self.vel += vel_diff.normalize() * max_dv
        else:
            speed = self.vel.length()
            if speed > 0.0:
                drop = MAGE_DECEL * dt
                if speed <= drop:
                    self.vel = pygame.Vector2(0.0, 0.0)
                else:
                    self.vel -= self.vel.normalize() * drop

        if self.vel.length() > effective_max_speed:
            if effective_max_speed > 0.0:
                self.vel.scale_to_length(effective_max_speed)
            else:
                self.vel = pygame.Vector2(0.0, 0.0)

        self.pos += self.vel * dt
        if self.pos.x < self.radius:
            self.pos.x = self.radius
            self.vel.x = max(0.0, self.vel.x)
        elif self.pos.x > WIDTH - self.radius:
            self.pos.x = WIDTH - self.radius
            self.vel.x = min(0.0, self.vel.x)
        if self.pos.y < self.radius:
            self.pos.y = self.radius
            self.vel.y = max(0.0, self.vel.y)
        elif self.pos.y > HEIGHT - self.radius:
            self.pos.y = HEIGHT - self.radius
            self.vel.y = min(0.0, self.vel.y)

        # 0.2s exponential drag for the blink cooldown indication ring center
        if dt > 0.0:
            drag_alpha = 1.0 - math.exp(-dt / 0.2)
            self.ring_center += (self.pos - self.ring_center) * drag_alpha

    def draw(self, surface: pygame.Surface) -> None:
        drown_t = min(1.0, self.drown_timer / MAGE_DROWN_COLOR_DURATION) if self.drowning else 0.0
        core_col = lerp_color(MAGE_CORE_COLOR, MAGE_WASHED_CORE_COLOR, drown_t)
        glow_col = lerp_color(MAGE_COLOR, MAGE_WASHED_GLOW_COLOR, drown_t)
        scratch = get_scratch()
        screen_rect = pygame.Rect(0, 0, WIDTH, HEIGHT)
        cx = int(round(self.pos.x))
        cy = int(round(self.pos.y))

        # 0. Blink afterimage & streak (shared scratch — no per-frame allocation)
        if self.blink_flash_timer > 0.0 and self.blink_origin is not None:
            frac = self.blink_flash_timer / 0.35
            ox = int(round(self.blink_origin.x))
            oy = int(round(self.blink_origin.y))
            pad = self.radius + 8
            rect = pygame.Rect(min(ox, cx) - pad, min(oy, cy) - pad,
                               abs(cx - ox) + pad * 2, abs(cy - oy) + pad * 2).clip(screen_rect)
            if rect.width > 0 and rect.height > 0:
                scratch.fill((0, 0, 0, 0), rect)
                pygame.draw.line(scratch, (*core_col, int(150 * frac)), (ox, oy), (cx, cy),
                                 max(1, int(round(5 * frac))))
                pygame.draw.circle(scratch, (*glow_col, int(140 * frac)), (ox, oy),
                                   max(2, int(round(self.radius * frac))))
                surface.blit(scratch, rect.topleft, rect)

        # 1. Smooth anti-aliased shrinking attract echo (0.5s drag) & charged blink indication ring
        ring_fade = 1.0 - min(1.0, drown_t * 2.5)
        if not self.has_teleport_charge and ring_fade > 0.01:
            progress = min(1.0, self.attract_timer / MAGE_ATTRACT_PERIOD)
            ring_radius = (MAGE_ATTRACT_START_RADIUS
                           - progress * (MAGE_ATTRACT_START_RADIUS - float(self.radius)))
            fade_in = min(1.0, progress / 0.12)
            absorb_out = min(1.0, (1.0 - progress) / 0.06)
            alpha = int(128 * fade_in * absorb_out * ring_fade)
            if alpha > 2 and ring_radius > float(self.radius):
                rcx = int(round(self.ring_center.x))
                rcy = int(round(self.ring_center.y))
                r_int = int(round(ring_radius))
                pad = 8
                rect = pygame.Rect(rcx - r_int - pad, rcy - r_int - pad,
                                   (r_int + pad) * 2, (r_int + pad) * 2).clip(screen_rect)
                if rect.width > 0 and rect.height > 0:
                    ss = 2
                    hi = pygame.Surface((rect.width * ss, rect.height * ss), pygame.SRCALPHA)
                    hcx = int(round((self.ring_center.x - rect.left) * ss))
                    hcy = int(round((self.ring_center.y - rect.top) * ss))
                    hr = int(round(ring_radius * ss))
                    if hr > 6 * ss:
                        pygame.draw.circle(hi, (*glow_col, max(1, alpha // 2)),
                                           (hcx, hcy), hr + 3 * ss, 2 * ss)
                    pygame.draw.circle(hi, (*core_col, alpha), (hcx, hcy), hr, 5 * ss)
                    smooth_ring = pygame.transform.smoothscale(hi, (rect.width, rect.height))
                    surface.blit(smooth_ring, rect.topleft)
        elif self.has_teleport_charge and ring_fade > 0.01:
            halo_r = float(self.radius + 6)
            pad = 6
            r_box = int(math.ceil(halo_r)) + pad
            rect = pygame.Rect(cx - r_box, cy - r_box, r_box * 2, r_box * 2).clip(screen_rect)
            if rect.width > 0 and rect.height > 0:
                ss = 4
                hi = pygame.Surface((rect.width * ss, rect.height * ss), pygame.SRCALPHA)
                hcx = int(round((self.pos.x - rect.left) * ss))
                hcy = int(round((self.pos.y - rect.top) * ss))
                hr = int(round(halo_r * ss))
                pygame.draw.circle(hi, (*glow_col, int(75 * ring_fade)),
                                   (hcx, hcy), hr + 2 * ss, int(2.5 * ss))
                pygame.draw.circle(hi, (*core_col, int(185 * ring_fade)),
                                   (hcx, hcy), hr, int(2.2 * ss))
                smooth_halo = pygame.transform.smoothscale(hi, (rect.width, rect.height))
                surface.blit(smooth_halo, rect.topleft)

        # 2. Mage orb. Drowning fade = crossfade of two cached orb sprites
        #    (avoids baking a new per-pixel palette every frame of the 2s fade).
        draw_subpixel_orb(surface, (self.pos.x, self.pos.y), float(self.radius),
                          MAGE_CORE_COLOR, MAGE_COLOR, alpha_scale=1.0, solid_outer_ring=True)
        if drown_t > 0.0:
            draw_subpixel_orb(surface, (self.pos.x, self.pos.y), float(self.radius),
                              MAGE_WASHED_CORE_COLOR, MAGE_WASHED_GLOW_COLOR,
                              alpha_scale=drown_t, solid_outer_ring=True)


class Star:
    """Collectible star with pulse, green shrink-fade, and red canceling echo shockwave."""

    def __init__(self, pos: pygame.Vector2, radius: float) -> None:
        self.pos = pos
        self.radius = radius
        self.collected = False
        self.collect_anim = 0.0
        self.fade_timer = 0.0
        self.explode_anim = 0.0

    def collect(self) -> None:
        self.collected = True
        self.collect_anim = 0.01
        self.fade_timer = 0.0
        self.explode_anim = 0.0

    def force_explode(self) -> bool:
        if self.collected and self.fade_timer < STAR_FADE_DURATION:
            self.fade_timer = STAR_FADE_DURATION
            self.explode_anim = 0.01
            return True
        return False

    def update(self, dt: float) -> bool:
        started_explosion = False
        if self.collected:
            if self.collect_anim < 1.0:
                self.collect_anim = min(1.0, self.collect_anim + dt * 3.5)
            if self.fade_timer < STAR_FADE_DURATION:
                self.fade_timer = min(STAR_FADE_DURATION, self.fade_timer + dt)
                if self.fade_timer >= STAR_FADE_DURATION:
                    self.explode_anim = 0.01
                    started_explosion = True
            elif 0.0 < self.explode_anim < 1.0:
                self.explode_anim = min(1.0, self.explode_anim + dt / STAR_EXPLODE_DURATION)
        return started_explosion

    def get_active_echo(self):
        if self.collected and 0.0 < self.explode_anim < 1.0:
            base_r = self.radius * STAR_MIN_SHRINK_SCALE
            r_wave = base_r + self.explode_anim * STAR_EXPLODE_WAVE_RANGE
            return (self.pos, r_wave)
        return None

    def draw_uncollected(self, surface: pygame.Surface, pulse_scale: float) -> None:
        if not self.collected:
            draw_subpixel_orb(surface, (self.pos.x, self.pos.y), self.radius * pulse_scale,
                              STAR_CORE_COLOR, STAR_COLOR, alpha_scale=1.0)

    def draw_collected(self, surface, other_echoes) -> None:
        if not self.collected:
            return
        s_radius = self.radius
        final_base_radius = s_radius * STAR_MIN_SHRINK_SCALE
        if self.fade_timer < STAR_FADE_DURATION:
            fade_progress = self.fade_timer / STAR_FADE_DURATION
            fade_alpha = 1.0 - fade_progress
            shrink_scale = 1.0 - fade_progress * (1.0 - STAR_MIN_SHRINK_SCALE)
            anim = self.collect_anim
            pop_scale = 1.0 + 0.35 * (1.0 - abs(2.0 * anim - 1.0))
            draw_subpixel_orb(surface, (self.pos.x, self.pos.y),
                              s_radius * shrink_scale * pop_scale,
                              STAR_COLLECTED_CORE, STAR_COLLECTED_COLOR, alpha_scale=fade_alpha)
            draw_shockwave_ring(surface, (self.pos.x, self.pos.y),
                                s_radius * shrink_scale + anim * 36.0, anim,
                                STAR_COLLECTED_COLOR, alpha_scale=fade_alpha, thickness=2)
        elif 0.0 < self.explode_anim < 1.0:
            exp = self.explode_anim
            core_anim = min(1.0, exp * 10.0)
            if core_anim < 1.0:
                pop_scale = 1.0 + 0.55 * (1.0 - abs(2.0 * core_anim - 1.0))
                exp_alpha = 1.0 - core_anim
                draw_subpixel_orb(surface, (self.pos.x, self.pos.y),
                                  final_base_radius * pop_scale,
                                  STAR_EXPLODE_CORE, STAR_EXPLODE_COLOR, alpha_scale=exp_alpha)
            wave_radius = final_base_radius + exp * STAR_EXPLODE_WAVE_RANGE
            draw_canceling_echo_ring(surface, self.pos, wave_radius, exp, other_echoes,
                                     STAR_EXPLODE_COLOR, alpha_scale=1.0, thickness=2)


def spawn_stars(count: int, star_radius: float, min_dist: float,
                y_offset: float = 0.0) -> list[Star]:
    """Generate non-overlapping random Star objects, optionally offset in world-Y.
    Guaranteed to return exactly `count` stars (jittered lattice fallback)."""
    stars: list[Star] = []
    max_attempts = 1500
    margin_x = max(28.0, star_radius + 16.0)
    min_x = min(float(STAR_MIN_X), margin_x)
    max_x = max(float(STAR_MAX_X), WIDTH - margin_x)
    min_y = float(STAR_MIN_Y) + y_offset
    max_y = float(STAR_MAX_Y) + y_offset

    for idx in range(count):
        placed = False
        for _ in range(max_attempts):
            candidate = pygame.Vector2(random.uniform(min_x, max_x),
                                       random.uniform(min_y, max_y))
            if all(candidate.distance_to(s.pos) >= min_dist for s in stars):
                stars.append(Star(candidate, star_radius))
                placed = True
                break
        if not placed:
            for _ in range(max_attempts):
                candidate = pygame.Vector2(random.uniform(min_x, max_x),
                                           random.uniform(min_y, max_y))
                if all(candidate.distance_to(s.pos) >= star_radius * 2.02 for s in stars):
                    stars.append(Star(candidate, star_radius))
                    placed = True
                    break
        if not placed:
            cols = 4
            rows = max(1, math.ceil(count / cols))
            gx = min_x + ((idx % cols) + 0.5) * (max_x - min_x) / cols
            gy = min_y + ((idx // cols) + 0.5) * (max_y - min_y) / rows
            gx += random.uniform(-6.0, 6.0)
            gy += random.uniform(-6.0, 6.0)
            stars.append(Star(pygame.Vector2(gx, gy), star_radius))
    return stars
