import math
import random

import pygame

from config import (
    HALF_WIDTH,
    HEIGHT,
    MAGE_RADIUS,
    MAX_OCEAN_SLIDE,
    MAX_PARTICLES,
    WAVE_EDGE_LAG_SECONDS,
    WIDTH,
)

SEAM_FADE_OUT_DURATION = 0.75
SEAM_LINE_FADE_OUT_DURATION = 0.325
SEAM_FADE_IN_DURATION = 0.20
DETACHED_BUBBLE_FADE_DURATION = 0.50
OCEAN_SIDE_FADE_OUT_DURATION = 1.00  # 1.0s fade out when waves reach left/right sides
OCEAN_CENTER_FADE_IN_DURATION = 1.00 # 1.0s fade in as waves travel back to center


def clamp(value: float, lo: float, hi: float) -> float:
    return lo if value < lo else hi if value > hi else value


def lerp_color(a, b, t):
    t = clamp(t, 0.0, 1.0)
    return (
        int(a[0] + (b[0] - a[0]) * t),
        int(a[1] + (b[1] - a[1]) * t),
        int(a[2] + (b[2] - a[2]) * t),
    )


def vertical_gradient(w, h, stops):
    surf = pygame.Surface((w, h))
    for y in range(h):
        t = y / max(1, h - 1)
        color = stops[-1][1]
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]
            t1, c1 = stops[i + 1]
            if t0 <= t <= t1:
                f = (t - t0) / max(1e-6, t1 - t0)
                color = lerp_color(c0, c1, f)
                break
        pygame.draw.line(surf, color, (0, y), (w - 1, y))
    return surf


def build_background() -> pygame.Surface:
    s = vertical_gradient(
        WIDTH, HEIGHT,
        [(0.0, (7, 17, 36)), (0.5, (4, 10, 24)), (1.0, (2, 5, 13))],
    )
    for _ in range(90):
        x = random.randrange(WIDTH)
        y = random.randrange(int(HEIGHT * 0.7))
        col = random.choice(((34, 62, 104), (46, 82, 128), (64, 104, 152)))
        pygame.draw.circle(s, col, (x, y), 1)
    return s


def build_ocean_half(inner_on_right: bool) -> pygame.Surface:
    s = vertical_gradient(
        HALF_WIDTH, HEIGHT,
        [(0.00, (20, 62, 116)), (0.45, (11, 36, 80)), (1.00, (5, 14, 36))],
    )
    shade = pygame.Surface((HALF_WIDTH, HEIGHT), pygame.SRCALPHA)
    for x in range(HALF_WIDTH):
        d = (HALF_WIDTH - 1 - x) / (HALF_WIDTH - 1) if inner_on_right else x / (HALF_WIDTH - 1)
        pygame.draw.line(shade, (2, 6, 16, int(72 * d ** 1.4)), (x, 0), (x, HEIGHT))
    s.blit(shade, (0, 0))
    for _ in range(150):
        pygame.draw.circle(
            s, (30, 62, 108),
            (random.randrange(HALF_WIDTH), random.randrange(HEIGHT)),
            random.choice((1, 1, 1, 2)),
        )
    return s


def build_seam_glow_strip(inner_on_right: bool) -> pygame.Surface:
    glow = pygame.Surface((HALF_WIDTH, HEIGHT), pygame.SRCALPHA)
    for x in range(HALF_WIDTH):
        d = (HALF_WIDTH - 1 - x) / (HALF_WIDTH - 1) if inner_on_right else x / (HALF_WIDTH - 1)
        near = max(0.0, 1.0 - d * 6.0)
        if near > 0.0:
            pygame.draw.line(glow, (92, 192, 255, int(46 * near)), (x, 0), (x, HEIGHT))
    return glow


def build_vignette() -> pygame.Surface:
    # OPTIMIZED: computed at half resolution (4x fewer Python pixels), then
    # upscaled with a C-speed smoothscale. Visually identical soft radial falloff.
    sw, sh = WIDTH // 2, HEIGHT // 2
    buf = bytearray(sw * sh * 4)
    cx = (sw - 1) * 0.5
    cy = (sh - 1) * 0.5
    inv_cx = 1.0 / cx
    inv_cy = 1.0 / cy
    dx2_list = [((x - cx) * inv_cx) ** 2 for x in range(sw)]
    idx = 0
    sqrt = math.sqrt
    for y in range(sh):
        ny = (y - cy) * inv_cy
        ny2 = ny * ny
        for x in range(sw):
            r = sqrt(dx2_list[x] + ny2)
            t = clamp((r - 0.62) / 0.78, 0.0, 1.0)
            smooth_t = t * t * (3.0 - 2.0 * t)
            a = int(145.0 * (smooth_t ** 1.35))
            if a > 0:
                buf[idx] = 2
                buf[idx + 1] = 4
                buf[idx + 2] = 12
                buf[idx + 3] = min(255, a)
            idx += 4
    small = pygame.image.frombuffer(buf, (sw, sh), "RGBA")
    return pygame.transform.smoothscale(small, (WIDTH, HEIGHT))


def smootherstep_quintic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)


def step_critically_damped_spring(current, velocity, target, omega, dt):
    if dt <= 0.0:
        return current, velocity
    x = current - target
    exp_term = math.exp(-omega * dt)
    new_x = (x + (velocity + omega * x) * dt) * exp_term
    new_vel = (velocity - (velocity + omega * x) * omega * dt) * exp_term
    return target + new_x, new_vel


def get_wave_open_factor_at_y(mode, elapsed, total_duration, y_norm):
    if mode == "CLOSED":
        return 0.0
    if mode == "OPEN":
        return 1.0
    lag = WAVE_EDGE_LAG_SECONDS * (y_norm * y_norm)
    effective_span = max(0.05, total_duration - WAVE_EDGE_LAG_SECONDS)
    local_t = (elapsed - lag) / effective_span
    if mode == "OPENING":
        return smootherstep_quintic(local_t)
    if mode == "CLOSING":
        return 1.0 - smootherstep_quintic(local_t)
    return 0.0


# ---------------------------------------------------------------------------
# Shared scratch surface — eliminates per-frame full-screen Surface allocations
# ---------------------------------------------------------------------------
_SCRATCH: pygame.Surface | None = None


def get_scratch() -> pygame.Surface:
    global _SCRATCH
    if _SCRATCH is None:
        _SCRATCH = pygame.Surface((WIDTH, HEIGHT), pygame.SRCALPHA).convert_alpha()
    return _SCRATCH


def _scratch_region(rect: pygame.Rect) -> pygame.Rect:
    return rect.clip(pygame.Rect(0, 0, WIDTH, HEIGHT))


# ---------------------------------------------------------------------------
# OPTIMIZED orb renderer: the per-pixel Python profile is baked ONCE per
# palette into a template, then cached smoothscaled sprites are reused.
# Steady-state cost = dict lookup + set_alpha + blit (was ~21k Python px/star/frame).
# ---------------------------------------------------------------------------
_ORB_REF_RADIUS = 48.0
_ORB_TEMPLATES: dict = {}
_ORB_SCALED: dict = {}


def _build_orb_template(radius: float, core_color, glow_color, solid_outer_ring: bool) -> pygame.Surface:
    outer_limit = radius * 1.75
    outer_limit_sq = outer_limit * outer_limit
    half_size = int(math.ceil(outer_limit)) + 2
    size = half_size * 2 + 1
    buf = bytearray(size * size * 4)

    core_r = radius * 0.54
    core_inner = core_r * 0.85
    core_outer = core_r * 1.15
    core_span = max(0.001, core_outer - core_inner)
    body_r = radius
    ring_span = max(0.001, body_r - core_r)
    feather = 1.4
    body_inner = body_r - feather
    body_outer = body_r + feather
    body_span = 2.0 * feather
    halo_span = max(0.001, outer_limit - body_r)

    r_body, g_body, b_body = glow_color
    dr = core_color[0] - r_body
    dg = core_color[1] - g_body
    db = core_color[2] - b_body

    dx2_list = [(ix - half_size) ** 2 for ix in range(size)]
    sqrt = math.sqrt
    idx = 0
    for iy in range(size):
        dy = iy - half_size
        dy2 = dy * dy
        for ix in range(size):
            dist_sq = dx2_list[ix] + dy2
            if dist_sq >= outer_limit_sq:
                idx += 4
                continue
            dist = sqrt(dist_sq)
            if solid_outer_ring or dist <= core_r:
                ring_opacity = 1.0
            elif dist < body_r:
                ring_opacity = 1.0 - 0.75 * ((dist - core_r) / ring_span)
            else:
                ring_opacity = 0.25

            if dist <= body_inner:
                body_alpha = ring_opacity
            elif dist < body_outer:
                t = (dist - body_inner) / body_span
                smooth_t = t * t * (3.0 - 2.0 * t)
                halo_t = max(0.0, 1.0 - (dist - body_r) / halo_span)
                halo_alpha = 0.22 * (halo_t * halo_t * halo_t)
                body_alpha = ring_opacity * (1.0 - smooth_t) + smooth_t * halo_alpha
            else:
                halo_t = 1.0 - (dist - body_r) / halo_span
                body_alpha = 0.22 * (halo_t * halo_t * halo_t)

            if dist <= core_inner:
                core_mix = 1.0
            elif dist < core_outer:
                ct = (dist - core_inner) / core_span
                core_mix = 1.0 - (ct * ct * (3.0 - 2.0 * ct))
            else:
                core_mix = 0.0

            a = int(255.0 * body_alpha)
            if a > 0:
                buf[idx] = int(r_body + dr * core_mix)
                buf[idx + 1] = int(g_body + dg * core_mix)
                buf[idx + 2] = int(b_body + db * core_mix)
                buf[idx + 3] = min(255, a)
            idx += 4
    return pygame.image.frombuffer(buf, (size, size), "RGBA").convert_alpha()


def draw_subpixel_orb(surface, center, float_radius, core_color, glow_color,
                      alpha_scale: float = 1.0, solid_outer_ring: bool = False) -> None:
    if float_radius <= 0.2 or alpha_scale <= 0.0:
        return
    tkey = (core_color, glow_color, solid_outer_ring)
    template = _ORB_TEMPLATES.get(tkey)
    if template is None:
        template = _build_orb_template(_ORB_REF_RADIUS, core_color, glow_color, solid_outer_ring)
        if len(_ORB_TEMPLATES) > 24:
            _ORB_TEMPLATES.clear()
        _ORB_TEMPLATES[tkey] = template

    size = max(3, int(round(template.get_width() * (float_radius / _ORB_REF_RADIUS))))
    skey = (tkey, size)
    scaled = _ORB_SCALED.get(skey)
    if scaled is None:
        scaled = pygame.transform.smoothscale(template, (size, size))
        if len(_ORB_SCALED) > 400:
            _ORB_SCALED.pop(next(iter(_ORB_SCALED)))
        _ORB_SCALED[skey] = scaled

    scaled.set_alpha(255 if alpha_scale >= 1.0 else int(255 * alpha_scale))
    surface.blit(scaled, (int(round(center[0] - size * 0.5)),
                          int(round(center[1] - size * 0.5))))


def draw_shockwave_ring(surface, center, ring_radius, anim, color,
                        alpha_scale: float = 1.0, thickness: int = 2) -> None:
    if anim <= 0.0 or anim >= 1.0 or alpha_scale <= 0.0:
        return
    r_int = max(1, int(round(ring_radius)))
    ring_alpha = int(255 * (1.0 - anim) * alpha_scale)
    if ring_alpha <= 0:
        return
    cx, cy = int(round(center[0])), int(round(center[1]))
    pad = thickness + 4
    rect = _scratch_region(pygame.Rect(cx - r_int - pad, cy - r_int - pad,
                                       (r_int + pad) * 2, (r_int + pad) * 2))
    if rect.width <= 0 or rect.height <= 0:
        return
    scratch = get_scratch()
    scratch.fill((0, 0, 0, 0), rect)
    pygame.draw.circle(scratch, (*color, min(255, ring_alpha)), (cx, cy), r_int, thickness)
    surface.blit(scratch, rect.topleft, rect)


def _subtract_angle_interval(arcs, start, end):
    updated = []
    for a_start, a_end in arcs:
        if end <= a_start or start >= a_end:
            updated.append((a_start, a_end))
        else:
            if start > a_start:
                updated.append((a_start, start))
            if end < a_end:
                updated.append((end, a_end))
    return updated


def draw_canceling_echo_ring(surface, center, ring_radius, anim, other_echoes,
                             color, alpha_scale: float = 1.0, thickness: int = 2) -> None:
    if anim <= 0.0 or anim >= 1.0 or alpha_scale <= 0.0 or ring_radius <= 1.0:
        return
    ring_alpha = int(255 * (1.0 - anim) * alpha_scale)
    if ring_alpha <= 2:
        return
    if not other_echoes:
        draw_shockwave_ring(surface, (center.x, center.y), ring_radius, anim, color,
                            alpha_scale=alpha_scale, thickness=thickness)
        return

    two_pi = 2.0 * math.pi
    visible_arcs = [(0.0, two_pi)]
    for other_center, other_radius in other_echoes:
        dx = other_center.x - center.x
        dy = other_center.y - center.y
        d = math.hypot(dx, dy)
        if d <= 0.001:
            if other_radius >= ring_radius:
                return
            continue
        if d + ring_radius <= other_radius:
            return
        if d >= ring_radius + other_radius or d <= abs(ring_radius - other_radius):
            continue
        cos_alpha = (ring_radius * ring_radius + d * d - other_radius * other_radius) / (
            2.0 * ring_radius * d
        )
        cos_alpha = max(-1.0, min(1.0, cos_alpha))
        half_span = math.acos(cos_alpha)
        base_angle = math.atan2(dy, dx) % two_pi
        clip_start = (base_angle - half_span) % two_pi
        clip_end = (base_angle + half_span) % two_pi
        if clip_start < clip_end:
            visible_arcs = _subtract_angle_interval(visible_arcs, clip_start, clip_end)
        else:
            visible_arcs = _subtract_angle_interval(visible_arcs, clip_start, two_pi)
            visible_arcs = _subtract_angle_interval(visible_arcs, 0.0, clip_end)
        if not visible_arcs:
            return

    r_int = max(1, int(round(ring_radius)))
    cx, cy = center.x, center.y
    pad = thickness + 6
    rect = _scratch_region(pygame.Rect(int(cx - r_int - pad), int(cy - r_int - pad),
                                       int((r_int + pad) * 2), int((r_int + pad) * 2)))
    if rect.width <= 0 or rect.height <= 0:
        return
    scratch = get_scratch()
    scratch.fill((0, 0, 0, 0), rect)
    rgba = (*color, max(0, min(255, ring_alpha)))
    for a_start, a_end in visible_arcs:
        span = a_end - a_start
        if span <= 0.002:
            continue
        steps = max(4, int(math.ceil((span * ring_radius) / 2.5)))
        pts = [
            (cx + ring_radius * math.cos(a_start + span * (k / steps)),
             cy + ring_radius * math.sin(a_start + span * (k / steps)))
            for k in range(steps + 1)
        ]
        pygame.draw.lines(scratch, rgba, False, pts, thickness)
    surface.blit(scratch, rect.topleft, rect)


class Particle:
    __slots__ = ("x", "y", "vx", "vy", "life", "max_life",
                 "r0", "color", "gravity", "drag")

    def __init__(self, x, y, vx, vy, life, r0, color, gravity=0.0, drag=0.0):
        self.x = x
        self.y = y
        self.vx = vx
        self.vy = vy
        self.life = self.max_life = life
        self.r0 = r0
        self.color = color
        self.gravity = gravity
        self.drag = drag


class OceanVisuals:
    def __init__(self) -> None:
        self.bg = build_background().convert()
        self.vignette = build_vignette().convert_alpha()
        self.ocean_left = build_ocean_half(inner_on_right=True).convert()
        self.ocean_right = build_ocean_half(inner_on_right=False).convert()
        self.seam_glow_left = build_seam_glow_strip(inner_on_right=True).convert_alpha()
        self.seam_glow_right = build_seam_glow_strip(inner_on_right=False).convert_alpha()
        self.half_composite = pygame.Surface((HALF_WIDTH, HEIGHT), pygame.SRCALPHA).convert_alpha()
        self.fx = pygame.Surface((WIDTH, HEIGHT), pygame.SRCALPHA).convert_alpha()
        # OPTIMIZED: persistent foam layer (was a fresh 450x800 Surface per half per frame)
        self.foam_layer = pygame.Surface((WIDTH, HEIGHT), pygame.SRCALPHA).convert_alpha()

        self.seam_state = "VISIBLE"
        self.seam_alpha = 1.0
        self.seam_line_alpha = 1.0
        self.seam_foam_attached = True
        self.ocean_alpha = 1.0
        self.ocean_alpha = 1.0

        self.bubble_shake_phase = 0.0
        self.bubble_shake_offset = 0.0
        self.shadow_ring_center = pygame.Vector2(WIDTH * 0.5, HEIGHT * 0.5)
        self.shadow_ring_active = False
        self.shadow_ring_inner_r = float(max(WIDTH, HEIGHT))
        self.shadow_ring_alpha = 0
        # OPTIMIZED: shadow ring rebuilt with C-speed concentric circles at half-res
        self._shadow_small = pygame.Surface((WIDTH // 2, HEIGHT // 2), pygame.SRCALPHA).convert_alpha()
        self._shadow_cache: dict = {}

        self.particles: list[Particle] = []
        self.detached_bubbles: list[dict] = []
        self.ripples: list[dict] = []
        self.plankton = [
            {
                "x": random.uniform(0, WIDTH),
                "y": random.uniform(0, HEIGHT),
                "spd": random.uniform(6, 20),
                "ph": random.uniform(0, math.tau),
                "r": random.choice((1, 1, 2)),
                "col": random.choice(((38, 72, 118), (56, 98, 146), (78, 124, 174))),
            }
            for _ in range(42)
        ]
        self.bubbles = [
            self._new_bubbles(inner_on_right=True),
            self._new_bubbles(inner_on_right=False),
        ]

    def _spawn_bubble_x(self, inner_on_right: bool) -> float:
        u = random.random() ** 1.7
        if inner_on_right:
            return (HALF_WIDTH - 6.0) - u * (HALF_WIDTH - 12.0)
        return 6.0 + u * (HALF_WIDTH - 12.0)

    def _new_bubbles(self, inner_on_right: bool) -> list[dict]:
        return [
            {
                "x": self._spawn_bubble_x(inner_on_right),
                "y": random.uniform(0, HEIGHT),
                "r": random.choice((2, 2, 3, 3, 4)),
                "vy": -random.uniform(16, 46),
                "ph": random.uniform(0, math.tau),
                "a": random.randint(65, 125),
            }
            for _ in range(28)
        ]

    def reset(self) -> None:
        self.particles.clear()
        self.detached_bubbles.clear()
        self.ripples.clear()
        self.seam_state = "VISIBLE"
        self.seam_alpha = 1.0
        self.seam_line_alpha = 1.0
        self.seam_foam_attached = True
        self.bubble_shake_phase = 0.0
        self.bubble_shake_offset = 0.0
        self.shadow_ring_active = False
        self.shadow_ring_alpha = 0
        self._shadow_cache.clear()
        self.seam_splash(24, gentle=True)

    def reset_timeout_cues(self, mage_pos: pygame.Vector2) -> None:
        self.bubble_shake_phase = 0.0
        self.bubble_shake_offset = 0.0
        self.shadow_ring_active = False
        self.shadow_ring_alpha = 0
        self.shadow_ring_center = mage_pos.copy()
        self._shadow_cache.clear()

    def detach_seam_bubbles(self, total_time: float) -> None:
        self.detached_bubbles.clear()
        num_slices = 80
        slice_h = HEIGHT / num_slices
        for inner_on_right in (True, False):
            dir_x = 1.0 if inner_on_right else -1.0
            for idx in range(num_slices + 1):
                if idx % 2 != 0:
                    continue
                ey = idx * slice_h
                wobble = math.sin(
                    ey * 0.045 + total_time * 3.0 + (0.0 if inner_on_right else 2.1)
                ) * 2.4
                fx = clamp(float(HALF_WIDTH) + wobble, 0.0, float(WIDTH - 1))
                rr = 2 + (idx // 2) % 3
                base_a = max(40, 165 - ((idx // 2) % 2) * 45)
                self.detached_bubbles.append(
                    {
                        "x": fx, "y": ey,
                        "vx": dir_x * random.uniform(28.0, 95.0),
                        "vy": random.uniform(-42.0, 18.0),
                        "r": rr, "alpha0": base_a,
                        "life": DETACHED_BUBBLE_FADE_DURATION,
                        "max_life": DETACHED_BUBBLE_FADE_DURATION,
                    }
                )

    def start_seam_fade(self, total_time: float = 0.0) -> None:
        self.detach_seam_bubbles(total_time)
        self.seam_foam_attached = False
        self.seam_state = "FADING_OUT"
        self.seam_alpha = 1.0
        self.seam_line_alpha = 1.0

    def start_seam_fade_in(self) -> None:
        self.seam_foam_attached = True
        self.seam_state = "FADING_IN"

    def seam_splash(self, n: int, gentle: bool = False) -> None:
        for _ in range(n):
            y = random.uniform(35, HEIGHT - 45)
            speed = random.uniform(45, 165 if gentle else 315)
            dirn = random.choice((-1, 1))
            self.particles.append(
                Particle(
                    HALF_WIDTH + random.uniform(-4, 4), y,
                    dirn * speed,
                    -random.uniform(25, 135 if gentle else 235),
                    random.uniform(0.45, 0.95),
                    random.uniform(1.6, 4.3),
                    random.choice(((170, 230, 255), (225, 250, 255),
                                   (120, 190, 240), (200, 244, 255))),
                    gravity=430.0, drag=0.45,
                )
            )

    def on_press(self, pos) -> None:
        x, y = pos
        self.ripples.append({"x": float(x), "y": float(y), "r": 6.0, "life": 0.55, "max": 0.55})
        for _ in range(4):
            a = random.uniform(0, math.tau)
            sp = random.uniform(20, 70)
            self.particles.append(
                Particle(float(x), float(y),
                         math.cos(a) * sp, math.sin(a) * sp - 30.0,
                         0.35, 2.0, (170, 230, 255),
                         gravity=160.0, drag=1.2)
            )

    def update(self, dt, total_time, cam_delta_y, mage_pos=None, timeout_remaining=None) -> None:
        if self.seam_state == "FADING_OUT":
            if self.seam_alpha > 0.0:
                self.seam_alpha = max(0.0, self.seam_alpha - dt / SEAM_FADE_OUT_DURATION)
            if self.seam_line_alpha > 0.0:
                self.seam_line_alpha = max(0.0, self.seam_line_alpha - dt / SEAM_LINE_FADE_OUT_DURATION)
        elif self.seam_state == "FADING_IN":
            step_in = dt / SEAM_FADE_IN_DURATION
            self.seam_alpha = min(1.0, self.seam_alpha + step_in)
            self.seam_line_alpha = min(1.0, self.seam_line_alpha + step_in)
            if self.seam_alpha >= 1.0 and self.seam_line_alpha >= 1.0:
                self.seam_state = "VISIBLE"

        if timeout_remaining is not None and timeout_remaining <= 6.0 and mage_pos is not None:
            u = clamp((6.0 - timeout_remaining) / 6.0, 0.0, 1.0)
            loop_period = 0.5 * ((0.01 / 0.5) ** u)
            self.bubble_shake_phase += (2.0 * math.pi * dt) / max(0.005, loop_period)
            self.bubble_shake_offset = 3.0 * math.sin(self.bubble_shake_phase)
            if not self.shadow_ring_active:
                self.shadow_ring_active = True
                self.shadow_ring_center = mage_pos.copy()
            else:
                self.shadow_ring_center.y += cam_delta_y
                lag_tau = max(0.02, 0.5 * (1.0 - u))
                follow_alpha = 1.0 - math.exp(-dt / lag_tau)
                self.shadow_ring_center += (mage_pos - self.shadow_ring_center) * follow_alpha
            eased_ring_u = 1.0 - (1.0 - u) ** 1.55
            start_inner_r = math.hypot(WIDTH, HEIGHT) * 0.62
            end_inner_r = float(MAGE_RADIUS)
            self.shadow_ring_inner_r = start_inner_r - eased_ring_u * (start_inner_r - end_inner_r)
            fade_in = clamp(u / 0.12, 0.0, 1.0)
            self.shadow_ring_alpha = int(245 * fade_in)
        else:
            self.bubble_shake_phase = 0.0
            self.bubble_shake_offset = 0.0
            self.shadow_ring_active = False
            self.shadow_ring_alpha = 0
            if mage_pos is not None:
                self.shadow_ring_center = mage_pos.copy()

        for db in self.detached_bubbles:
            db["life"] -= dt
            damp = max(0.0, 1.0 - 1.4 * dt)
            db["vx"] *= damp
            db["vy"] = db["vy"] * damp - 18.0 * dt
            db["x"] += db["vx"] * dt
            db["y"] += cam_delta_y * 0.65 + db["vy"] * dt
        self.detached_bubbles = [db for db in self.detached_bubbles if db["life"] > 0.0]

        for p in self.plankton:
            p["y"] += cam_delta_y - p["spd"] * dt
            p["x"] += math.sin(total_time * 0.7 + p["ph"]) * 6.0 * dt
            if p["y"] < -4:
                p["y"] += HEIGHT + 8
                p["x"] = random.uniform(0, WIDTH)
            elif p["y"] > HEIGHT + 4:
                p["y"] -= HEIGHT + 8

        for idx, half in enumerate(self.bubbles):
            inner_on_right = idx == 0
            for b in half:
                b["y"] += cam_delta_y * 0.65 + b["vy"] * dt
                if b["y"] < -8:
                    b["y"] += HEIGHT + 16
                    b["x"] = self._spawn_bubble_x(inner_on_right)
                elif b["y"] > HEIGHT + 8:
                    b["y"] -= HEIGHT + 16

        for p in self.particles:
            p.life -= dt
            damp = max(0.0, 1.0 - p.drag * dt)
            p.vx *= damp
            p.vy *= damp
            p.vy += p.gravity * dt
            p.x += p.vx * dt
            p.y += p.vy * dt
        self.particles = [p for p in self.particles if p.life > 0]
        if len(self.particles) > MAX_PARTICLES:
            self.particles = self.particles[-MAX_PARTICLES:]

        for r in self.ripples:
            r["r"] += 150.0 * dt
            r["life"] -= dt
        self.ripples = [r for r in self.ripples if r["life"] > 0]

    def draw_background(self, screen: pygame.Surface) -> None:
        screen.blit(self.bg, (0, 0))
        for p in self.plankton:
            pygame.draw.circle(screen, p["col"], (int(p["x"]), int(p["y"])), p["r"])

    def _draw_curved_half(self, screen, base, seam_glow, edge_pts,
                          inner_on_right, bubbles, t, moving) -> None:
        if self.ocean_alpha <= 0.004:
            return
        half_surf = self.half_composite
        half_surf.fill((0, 0, 0, 0))
        half_surf.blit(base, (0, 0))
        if self.seam_alpha > 0.005:
            seam_glow.set_alpha(int(255 * self.seam_alpha))
            half_surf.blit(seam_glow, (0, 0))
            seam_glow.set_alpha(255)

        shake_x = self.bubble_shake_offset
        for b in bubbles:
            bx = b["x"] + math.sin(t * 2.0 + b["ph"]) * 3.0 + shake_x
            pygame.draw.circle(half_surf, (176, 224, 255, b["a"]),
                               (int(round(bx)), int(b["y"])), b["r"])
            pygame.draw.circle(half_surf, (235, 250, 255, min(255, b["a"] + 50)),
                               (int(round(bx - b["r"] * 0.35)), int(b["y"] - b["r"] * 0.35)),
                               max(1, b["r"] // 2))

        if self.ocean_alpha < 0.999:
            half_surf.set_alpha(int(round(255 * self.ocean_alpha)))
        else:
            half_surf.set_alpha(255)

        num_slices = len(edge_pts) - 1
        slice_h = HEIGHT / num_slices
        for i in range(num_slices):
            y0 = int(round(i * slice_h))
            y1 = int(round((i + 1) * slice_h))
            sh = max(1, y1 - y0)
            edge_x = 0.5 * (edge_pts[i][0] + edge_pts[i + 1][0])
            row_x_off = (edge_x - float(HALF_WIDTH)) if inner_on_right else edge_x
            screen.blit(half_surf, (int(round(row_x_off)), y0),
                        area=pygame.Rect(0, y0, HALF_WIDTH, sh))
        half_surf.set_alpha(255)

        # Foam is accumulated onto the shared persistent layer; blitted once in draw_waves.
        eff_seam_a = self.seam_alpha * self.ocean_alpha
        eff_line_a = self.seam_line_alpha * self.ocean_alpha
        if eff_seam_a > 0.005 or eff_line_a > 0.005:
            foam_base_a = int((165 if moving else 95) * eff_seam_a)
            line_base_a = int((165 if moving else 95) * eff_line_a)
            foam_layer = self.foam_layer
            curved_pts = []
            for idx, (ex, ey) in enumerate(edge_pts):
                wobble = math.sin(ey * 0.045 + t * 3.0 + (0.0 if inner_on_right else 2.1)) * 2.4
                fx = clamp(ex + wobble, 0.0, float(WIDTH - 1))
                curved_pts.append((fx, ey))
                if self.seam_foam_attached and idx % 2 == 0 and foam_base_a > 0:
                    rr = 2 + (idx // 2) % 3
                    a = max(0, foam_base_a - ((idx // 2) % 2) * int(45 * eff_seam_a))
                    if a > 0:
                        pygame.draw.circle(foam_layer, (200, 242, 255, a),
                                           (int(fx), int(ey)), rr)
            if len(curved_pts) >= 2 and line_base_a > 1:
                pygame.draw.aalines(foam_layer, (170, 230, 255, line_base_a // 2),
                                    False, curved_pts)

    def draw_waves(self, screen, wave_mode, wave_elapsed, wave_duration, total_time) -> None:
        half_h = HEIGHT * 0.5
        num_slices = 80
        slice_h = HEIGHT / num_slices
        left_pts = []
        right_pts = []
        for i in range(num_slices + 1):
            y = i * slice_h
            y_norm = (y - half_h) / half_h
            open_f = get_wave_open_factor_at_y(wave_mode, wave_elapsed, wave_duration, y_norm)
            slide = open_f * MAX_OCEAN_SLIDE
            left_pts.append((float(HALF_WIDTH) - slide, y))
            right_pts.append((float(HALF_WIDTH) + slide, y))

        moving = wave_mode in ("OPENING", "CLOSING")
        self.foam_layer.fill((0, 0, 0, 0))
        self._draw_curved_half(screen, self.ocean_left, self.seam_glow_left,
                               left_pts, True, self.bubbles[0], total_time, moving)
        self._draw_curved_half(screen, self.ocean_right, self.seam_glow_right,
                               right_pts, False, self.bubbles[1], total_time, moving)
        screen.blit(self.foam_layer, (0, 0))

        self.fx.fill((0, 0, 0, 0))
        for db in self.detached_bubbles:
            frac = max(0.0, db["life"] / db["max_life"])
            a = int(db["alpha0"] * frac)
            if a > 0:
                bx = int(round(db["x"]))
                by = int(round(db["y"]))
                rr = db["r"]
                pygame.draw.circle(self.fx, (200, 242, 255, a), (bx, by), rr)
                pygame.draw.circle(self.fx, (240, 252, 255, min(255, int(a * 1.2))),
                                   (int(bx - rr * 0.3), int(by - rr * 0.3)), max(1, rr // 2))
        for p in self.particles:
            frac = max(0.0, p.life / p.max_life)
            r = max(1, int(p.r0 * frac))
            pygame.draw.circle(self.fx, (*p.color, int(230 * frac)), (int(p.x), int(p.y)), r)
        for r in self.ripples:
            frac = r["life"] / r["max"]
            pygame.draw.circle(self.fx, (160, 232, 255, int(170 * frac)),
                               (int(r["x"]), int(r["y"])), int(r["r"]), 2)
        screen.blit(self.fx, (0, 0))

    def draw_timeout_shadow_ring(self, screen: pygame.Surface) -> None:
        # OPTIMIZED: was a 90,000-iteration Python sqrt loop EVERY frame.
        # Now: ~30 C-speed concentric circle draws at half-res + smoothscale,
        # with a small LRU cache keyed on quantized radius/alpha/center.
        if not self.shadow_ring_active or self.shadow_ring_alpha <= 2:
            return
        cx = self.shadow_ring_center.x
        cy = self.shadow_ring_center.y
        inner_r = max(1.0, self.shadow_ring_inner_r)
        max_alpha = float(self.shadow_ring_alpha)

        key = (int(inner_r), int(max_alpha) // 6, int(cx) // 3, int(cy) // 3)
        cached = self._shadow_cache.get(key)
        if cached is not None:
            screen.blit(cached, (0, 0))
            return

        small = self._shadow_small
        sw, sh = small.get_size()
        small.fill((3, 6, 16, int(max_alpha)))
        cxh, cyh = int(round(cx * 0.5)), int(round(cy * 0.5))
        inner_h = inner_r * 0.5
        outer_h = (inner_r + 60.0) * 0.5
        r = outer_h
        while r > inner_h:
            offset_px = (r - inner_h) * 2.0
            if offset_px <= 25.0:
                opacity_frac = 0.50 * (offset_px / 25.0)
            else:
                opacity_frac = 0.50 + 0.50 * ((offset_px - 25.0) / 35.0)
            a = int(max_alpha * opacity_frac)
            pygame.draw.circle(small, (3, 6, 16, a), (cxh, cyh), int(r), 2)
            r -= 1.0
        hole_surf = pygame.Surface((sw, sh), pygame.SRCALPHA)
        hole_surf.fill((255, 255, 255, 255))
        pygame.draw.circle(hole_surf, (255, 255, 255, 0), (cxh, cyh), int(inner_h))
        small.blit(hole_surf, (0, 0), special_flags=pygame.BLEND_RGBA_MIN)
        full = pygame.transform.smoothscale(small, (WIDTH, HEIGHT))
        if len(self._shadow_cache) > 10:
            self._shadow_cache.pop(next(iter(self._shadow_cache)))
        self._shadow_cache[key] = full
        screen.blit(full, (0, 0))

    def draw_vignette(self, screen: pygame.Surface) -> None:
        screen.blit(self.vignette, (0, 0))
