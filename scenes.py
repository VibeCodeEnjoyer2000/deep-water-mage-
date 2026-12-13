import math
import pygame
from config import (
    HEIGHT,
    STAR_COLOR,
    STAR_CORE_COLOR,
    STAR_EXPLODE_COLOR,
    WIDTH,
)
from visuals import clamp, smootherstep_quintic

WHITE = (255, 255, 255)
BLACK = (0, 0, 0)

FRAME_LEFT = 8
FRAME_TOP = 10
FRAME_W = WIDTH - FRAME_LEFT * 2
FRAME_H = HEIGHT - FRAME_TOP * 2

_TEXT_CACHE: dict = {}


def render_outlined_text(
    font: pygame.font.Font,
    text: str,
    fg_color: tuple[int, int, int],
    outline_color: tuple[int, int, int] = (4, 8, 20),
    outline_px: int = 2,
) -> pygame.Surface:
    """Render cached crisp text with a solid dark perimeter outline."""
    key = (id(font), text, fg_color, outline_color, outline_px)
    cached = _TEXT_CACHE.get(key)
    if cached is not None:
        return cached
    base = font.render(text, True, fg_color)
    outline = font.render(text, True, outline_color)
    w, h = base.get_size()
    pad = outline_px + 1
    out_surf = pygame.Surface((w + pad * 2, h + pad * 2), pygame.SRCALPHA)
    for dx in range(-outline_px, outline_px + 1):
        for dy in range(-outline_px, outline_px + 1):
            if dx == 0 and dy == 0:
                continue
            if dx * dx + dy * dy <= outline_px * outline_px + 1:
                out_surf.blit(outline, (pad + dx, pad + dy))
    out_surf.blit(base, (pad, pad))
    if len(_TEXT_CACHE) > 160:
        _TEXT_CACHE.pop(next(iter(_TEXT_CACHE)))
    _TEXT_CACHE[key] = out_surf
    return out_surf


def _dashed_line(
    surf: pygame.Surface,
    color: tuple[int, int, int, int],
    p0: tuple[float, float],
    p1: tuple[float, float],
    dash: float = 6,
    gap: float = 5,
    width: int = 2,
) -> None:
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    length = math.hypot(dx, dy)
    if length < 1.0:
        return
    ux, uy = dx / length, dy / length
    d = 0.0
    while d < length:
        e = min(length, d + dash)
        pygame.draw.line(
            surf,
            color,
            (p0[0] + ux * d, p0[1] + uy * d),
            (p0[0] + ux * e, p0[1] + uy * e),
            width,
        )
        d = e + gap


def _line_star(
    surf: pygame.Surface,
    color: tuple[int, int, int, int],
    center: tuple[float, float],
    outer_r: float,
    inner_r: float,
    width: int = 2,
    rot: float = -math.pi / 2,
) -> None:
    pts = []
    for k in range(10):
        r = outer_r if k % 2 == 0 else inner_r
        a = rot + k * math.pi / 5
        pts.append((center[0] + math.cos(a) * r, center[1] + math.sin(a) * r))
    pygame.draw.polygon(surf, color, pts, width)


class SceneManager:
    """Renders all UI scenes (Boot Splash, Start Tutorial, Pause Overlay, Game Over) and top-right pause button."""

    def __init__(self) -> None:
        self.hud_font = pygame.font.SysFont("dejavusans,segoeui,arial,helvetica,sans", 19, bold=True)
        self.title_font = pygame.font.SysFont("dejavusans,segoeui,arial,helvetica,sans", 34, bold=True)
        self.sub_font = pygame.font.SysFont("dejavusans,segoeui,arial,helvetica,sans", 17, bold=True)
        self.panel_font = pygame.font.SysFont("dejavusans,segoeui,arial,helvetica,sans", 16, bold=True)
        self.body_font = pygame.font.SysFont("dejavusans,segoeui,arial,helvetica,sans", 14)
        self.tiny_font = pygame.font.SysFont("dejavusans,segoeui,arial,helvetica,sans", 12)

        # Resized directly to fit the four corner ticks at (8, 10) .. (WIDTH - 8, HEIGHT - 10)
        self.overlay_layer = pygame.Surface((FRAME_W, FRAME_H), pygame.SRCALPHA).convert_alpha()
        self.gameover_layer = pygame.Surface((WIDTH, HEIGHT), pygame.SRCALPHA).convert_alpha()
        self.pause_rect = pygame.Rect(WIDTH - 44, 6, 38, 34)
        self.icon_layer = pygame.Surface((38, 34), pygame.SRCALPHA).convert_alpha()
        menu_sample = render_outlined_text(self.title_font, "MENU", WHITE, BLACK, 3)
        self.menu_btn_rect = menu_sample.get_rect(center=(WIDTH // 2, HEIGHT // 2 - 102)).inflate(24, 12)
        self.menu_tutorial_rect = pygame.Rect(0, 0, 10, 10)
        self.menu_settings_rect = pygame.Rect(0, 0, 10, 10)
        self.menu_quit_rect = pygame.Rect(0, 0, 10, 10)
        self.menu_back_rect = pygame.Rect(0, 0, 10, 10)
        self.settings_slider_rect = pygame.Rect(WIDTH // 2 - 135, 224, 270, 28)
        self.settings_mute_rect = pygame.Rect(WIDTH // 2 - 135, 276, 270, 42)
        self.settings_blink_mode_rect = pygame.Rect(WIDTH // 2 - 160, 324, 320, 44)
        self.settings_tap_guard_rect = pygame.Rect(WIDTH // 2 - 175, 392, 350, 84)
        self.settings_back_rect = pygame.Rect(WIDTH // 2 - 80, 520, 160, 48)
        self.gameover_quit_rect = pygame.Rect(WIDTH // 2 - 90, HEIGHT // 2 + 100, 180, 40)

    def _draw_corner_ticks(self, layer: pygame.Surface) -> None:
        tick = 18
        w, h = layer.get_size()
        for x, y, sx, sy in (
            (0, 0, 1, 1),
            (w - 1, 0, -1, 1),
            (0, h - 1, 1, -1),
            (w - 1, h - 1, -1, -1),
        ):
            pygame.draw.line(layer, (255, 255, 255, 180), (x, y), (x + sx * tick, y), 2)
            pygame.draw.line(layer, (255, 255, 255, 180), (x, y), (x, y + sy * tick), 2)

    def draw_boot_splash(self, screen: pygame.Surface, ocean) -> None:
        ocean.draw_background(screen)
        ocean.draw_vignette(screen)
        title = render_outlined_text(self.title_font, "OCEAN & STARS", WHITE, BLACK, 3)
        screen.blit(title, title.get_rect(center=(WIDTH // 2, HEIGHT // 2 - 20)))
        load = render_outlined_text(self.body_font, "loading the tide…", WHITE, BLACK, 2)
        screen.blit(load, load.get_rect(center=(WIDTH // 2, HEIGHT // 2 + 26)))

    def draw_hud(self, screen: pygame.Surface, collected: int, total_wave: int) -> None:
        count_surf = render_outlined_text(
            self.hud_font,
            f"STARS: {collected}/{total_wave}",
            STAR_CORE_COLOR,
            outline_color=(6, 10, 26),
            outline_px=2,
        )
        screen.blit(count_surf, (10, 10))

    def _diagram_drag(self, layer: pygame.Surface, cx: float, cy: float, t: float) -> None:
        c = (255, 255, 255, 230)
        p0 = (cx - 36, cy + 24)
        p1 = (cx + 36, cy - 22)
        ctrl = (cx - 4, cy - 38)
        pts = []
        for k in range(25):
            u = k / 24
            x = (1 - u) ** 2 * p0[0] + 2 * (1 - u) * u * ctrl[0] + u ** 2 * p1[0]
            y = (1 - u) ** 2 * p0[1] + 2 * (1 - u) * u * ctrl[1] + u ** 2 * p1[1]
            pts.append((x, y))
        for k in range(0, 23, 2):
            pygame.draw.line(layer, (255, 255, 255, 120), pts[k], pts[k + 1], 2)
        pygame.draw.circle(layer, c, (int(p0[0]), int(p0[1])), 9, 2)
        pygame.draw.circle(layer, c, (int(p1[0]), int(p1[1])), 10, 2)
        pygame.draw.line(layer, c, (p1[0] - 15, p1[1]), (p1[0] - 6, p1[1]), 2)
        pygame.draw.line(layer, c, (p1[0] + 6, p1[1]), (p1[0] + 15, p1[1]), 2)
        pygame.draw.line(layer, c, (p1[0], p1[1] - 15), (p1[0], p1[1] - 6), 2)
        pygame.draw.line(layer, c, (p1[0], p1[1] + 6), (p1[0], p1[1] + 15), 2)
        u = smootherstep_quintic((t % 2.4) / 2.4)
        idx = min(24, int(u * 24))
        pygame.draw.circle(layer, c, (int(pts[idx][0]), int(pts[idx][1])), 5)

    def _diagram_blink(self, layer: pygame.Surface, cx: float, cy: float, t: float) -> None:
        c = (255, 255, 255, 235)
        mage = (cx - 36, cy + 18)
        star = (cx + 34, cy - 16)
        _dashed_line(layer, (255, 255, 255, 110), mage, star, dash=5, gap=5, width=2)
        pygame.draw.circle(layer, c, (int(mage[0]), int(mage[1])), 8, 2)
        pulse = 1.0 + 0.12 * math.sin(t * 4.0)
        _line_star(layer, c, star, 15 * pulse, 6.2 * pulse, 2)
        p = (t % 2.0) / 2.0
        if p < 0.4:
            q = p / 0.4
            for ring in range(2):
                rr = 10 + 20 * clamp(q - ring * 0.18, 0.0, 1.0)
                a = int(200 * (1.0 - clamp(q - ring * 0.18, 0.0, 1.0)))
                if a > 4:
                    pygame.draw.circle(
                        layer, (255, 255, 255, a), (int(mage[0]), int(mage[1])), int(rr), 2
                    )
        travel = smootherstep_quintic(clamp((p - 0.4) / 0.3, 0.0, 1.0))
        dx = mage[0] + (star[0] - mage[0]) * travel
        dy = mage[1] + (star[1] - mage[1]) * travel
        if 0.0 < travel < 1.0:
            pygame.draw.line(layer, (255, 255, 255, 160), mage, (dx, dy), 3)
        pygame.draw.circle(layer, c, (int(dx), int(dy)), 5)
        if travel >= 1.0:
            a = int(200 * (1.0 - (p - 0.7) / 0.3))
            if a > 4:
                pygame.draw.circle(
                    layer, (255, 255, 255, a), (int(star[0]), int(star[1])), 20, 2
                )

    def _diagram_timeout(self, layer: pygame.Surface, cx: float, cy: float, t: float) -> None:
        c = (255, 255, 255, 235)
        dc = (cx - 4, cy - 16)
        r = 24
        pygame.draw.circle(layer, (255, 255, 255, 120), dc, r, 2)
        for k in range(12):
            a = k * math.pi / 6
            pygame.draw.line(
                layer,
                (255, 255, 255, 150),
                (dc[0] + math.cos(a) * (r - 4), dc[1] + math.sin(a) * (r - 4)),
                (dc[0] + math.cos(a) * r, dc[1] + math.sin(a) * r),
                2,
            )
        frac = 1.0 - ((t % 4.0) / 4.0)
        if frac > 0.02:
            rect = pygame.Rect(dc[0] - r + 5, dc[1] - r + 5, (r - 5) * 2, (r - 5) * 2)
            pygame.draw.arc(layer, c, rect, -math.pi / 2, -math.pi / 2 + math.tau * frac, 3)
        if frac < 0.08:
            flash = render_outlined_text(self.tiny_font, "0.0", WHITE, BLACK, 1)
            layer.blit(flash, flash.get_rect(center=dc))
        wave_y = cy + 30
        pts = [
            (cx - 44 + k * 4, wave_y + math.sin(k * 0.7 + t * 3.0) * 3)
            for k in range(23)
        ]
        pygame.draw.aalines(layer, (255, 255, 255, 200), False, pts)
        sink_p = (t % 4.0) / 4.0
        sy = wave_y + 4 + sink_p * 16
        a = int(230 * (1.0 - sink_p))
        if a > 4:
            pygame.draw.circle(layer, (255, 255, 255, a), (int(cx - 4), int(sy)), 5, 2)

    def draw_start_screen(self, screen: pygame.Surface, overlay_time: float, blink_mode: str = "tap") -> None:
        """Render full onboarding tutorial overlay on initial launch."""
        layer = self.overlay_layer
        layer.fill((3, 6, 16, 150))
        self._draw_corner_ticks(layer)

        cx = FRAME_W // 2
        title = render_outlined_text(self.title_font, "OCEAN & STARS", WHITE, BLACK, 3)
        layer.blit(title, title.get_rect(center=(cx, 62 - FRAME_TOP)))
        subtitle = render_outlined_text(
            self.body_font, "Memorize the stars. The tide hides them.", WHITE, BLACK, 2
        )
        layer.blit(subtitle, subtitle.get_rect(center=(cx, 102 - FRAME_TOP)))
        pygame.draw.line(
            layer, (255, 255, 255, 140), (60 - FRAME_LEFT, 128 - FRAME_TOP), (WIDTH - 60 - FRAME_LEFT, 128 - FRAME_TOP), 1
        )

        panels = (
            (
                "HOLD & DRAG",
                ("Steer the Mage through the dark.", "Release to let it drift and stop."),
                self._diagram_drag,
            ),
            (
                "DOUBLE-TAP = BLINK" if blink_mode == "double_tap" else "ONE TAP = BLINK",
                (
                    "When the ring closes in, double-tap"
                    if blink_mode == "double_tap"
                    else "When the ring closes in, one tap",
                    "blinks you to the nearest star.",
                ),
                self._diagram_blink,
            ),
            (
                "WHEN TIME RUNS OUT",
                ("It's game over — the Mage drowns.", "Grab every star before 0.0s."),
                self._diagram_timeout,
            ),
        )
        for i, (header, body, diagram) in enumerate(panels):
            rect = pygame.Rect(28 - FRAME_LEFT, 152 - FRAME_TOP + i * 158, 394, 142)
            pygame.draw.rect(layer, (6, 10, 24, 120), rect.inflate(-4, -4), border_radius=12)
            pygame.draw.rect(layer, (255, 255, 255, 205), rect, 2, border_radius=14)
            diagram(layer, rect.left + 66, rect.centery, overlay_time)
            pygame.draw.line(
                layer,
                (255, 255, 255, 70),
                (rect.left + 122, rect.top + 16),
                (rect.left + 122, rect.bottom - 16),
                1,
            )
            hsurf = render_outlined_text(self.panel_font, header, WHITE, BLACK, 2)
            layer.blit(hsurf, (rect.left + 136, rect.top + 20))
            for j, line in enumerate(body):
                bsurf = render_outlined_text(self.body_font, line, WHITE, BLACK, 2)
                layer.blit(bsurf, (rect.left + 136, rect.top + 54 + j * 22))

        pulse = 0.6 + 0.4 * math.sin(overlay_time * (3.2 / 3.0))
        prompt = render_outlined_text(self.sub_font, "TAP TO BEGIN", WHITE, BLACK, 2)
        prompt.set_alpha(int(255 * pulse))
        layer.blit(prompt, prompt.get_rect(center=(cx, 684 - FRAME_TOP)))
        prompt.set_alpha(255)
        screen.blit(layer, (FRAME_LEFT, FRAME_TOP))

    def draw_pause_screen(self, screen: pygame.Surface, overlay_time: float) -> None:
        """Render clean frozen-time pause overlay with MENU above PAUSE and PRESS TO CONTINUE below."""
        layer = self.overlay_layer
        layer.fill((3, 6, 16, 150))
        self._draw_corner_ticks(layer)

        cx = FRAME_W // 2
        menu_surf = render_outlined_text(self.title_font, "MENU", WHITE, BLACK, 3)
        menu_rect = menu_surf.get_rect(center=(cx, HEIGHT // 2 - 102 - FRAME_TOP))
        self.menu_btn_rect = menu_rect.move(FRAME_LEFT, FRAME_TOP).inflate(24, 12)
        layer.blit(menu_surf, menu_rect)

        title = render_outlined_text(self.title_font, "PAUSE", WHITE, BLACK, 3)
        layer.blit(title, title.get_rect(center=(cx, HEIGHT // 2 - 48 - FRAME_TOP)))

        pulse = 0.6 + 0.4 * math.sin(overlay_time * (3.2 / 3.0))
        prompt = render_outlined_text(self.sub_font, "PRESS TO CONTINUE", WHITE, BLACK, 2)
        prompt.set_alpha(int(255 * pulse))
        layer.blit(prompt, prompt.get_rect(center=(cx, HEIGHT // 2 + 4 - FRAME_TOP)))
        prompt.set_alpha(255)

        screen.blit(layer, (FRAME_LEFT, FRAME_TOP))

    def draw_menu_screen(self, screen: pygame.Surface, overlay_time: float) -> None:
        """Render the Menu scene with TUTORIAL, SETTINGS, QUIT GAME, and BACK buttons."""
        layer = self.overlay_layer
        layer.fill((3, 6, 16, 150))
        self._draw_corner_ticks(layer)

        cx = FRAME_W // 2
        tut_surf = render_outlined_text(self.title_font, "TUTORIAL", WHITE, BLACK, 3)
        tut_rect = tut_surf.get_rect(center=(cx, HEIGHT // 2 - 84 - FRAME_TOP))
        self.menu_tutorial_rect = tut_rect.move(FRAME_LEFT, FRAME_TOP).inflate(28, 14)
        layer.blit(tut_surf, tut_rect)

        set_surf = render_outlined_text(self.title_font, "SETTINGS", WHITE, BLACK, 3)
        set_rect = set_surf.get_rect(center=(cx, HEIGHT // 2 - 20 - FRAME_TOP))
        self.menu_settings_rect = set_rect.move(FRAME_LEFT, FRAME_TOP).inflate(28, 14)
        layer.blit(set_surf, set_rect)

        quit_surf = render_outlined_text(self.title_font, "QUIT GAME", WHITE, BLACK, 3)
        quit_rect = quit_surf.get_rect(center=(cx, HEIGHT // 2 + 44 - FRAME_TOP))
        self.menu_quit_rect = quit_rect.move(FRAME_LEFT, FRAME_TOP).inflate(28, 14)
        layer.blit(quit_surf, quit_rect)

        pulse = 0.65 + 0.35 * math.sin(overlay_time * (3.2 / 3.0))
        back_surf = render_outlined_text(self.title_font, "BACK", WHITE, BLACK, 3)
        back_rect = back_surf.get_rect(center=(cx, HEIGHT // 2 + 126 - FRAME_TOP))
        self.menu_back_rect = back_rect.move(FRAME_LEFT, FRAME_TOP).inflate(32, 16)
        back_surf.set_alpha(int(255 * pulse))
        layer.blit(back_surf, back_rect)
        back_surf.set_alpha(255)

        screen.blit(layer, (FRAME_LEFT, FRAME_TOP))

    def draw_settings_screen(
        self,
        screen: pygame.Surface,
        overlay_time: float,
        volume: float,
        muted: bool,
        blink_mode: str = "tap",
        blink_tap_guard: bool = True,
    ) -> None:
        """Render Settings scene with Sound Volume slider, Mute toggle, Blink mode switch, and Anti-Misclick Guard."""
        layer = self.overlay_layer
        layer.fill((3, 6, 16, 170))
        self._draw_corner_ticks(layer)

        cx = FRAME_W // 2
        title = render_outlined_text(self.title_font, "SETTINGS", WHITE, BLACK, 3)
        layer.blit(title, title.get_rect(center=(cx, 118 - FRAME_TOP)))

        # 1. Sound Volume Slider
        pct = 0 if muted else int(round(volume * 100))
        vol_label = render_outlined_text(
            self.sub_font, f"SOUND VOLUME: {pct}%", WHITE, BLACK, 2
        )
        layer.blit(vol_label, vol_label.get_rect(center=(cx, 184 - FRAME_TOP)))

        track_w = 270
        track_h = 8
        track_x = cx - track_w // 2
        track_y = 220 - FRAME_TOP
        self.settings_slider_rect = pygame.Rect(
            track_x + FRAME_LEFT - 14,
            track_y + FRAME_TOP - 14,
            track_w + 28,
            track_h + 28,
        )

        pygame.draw.rect(
            layer, (255, 255, 255, 70), pygame.Rect(track_x, track_y, track_w, track_h), border_radius=4
        )
        display_vol = 0.0 if muted else clamp(volume, 0.0, 1.0)
        fill_w = int(round(track_w * display_vol))
        if fill_w > 0:
            fill_col = (120, 210, 255, 235) if not muted else (150, 155, 165, 180)
            pygame.draw.rect(
                layer, fill_col, pygame.Rect(track_x, track_y, fill_w, track_h), border_radius=4
            )
        pygame.draw.rect(
            layer, (255, 255, 255, 190), pygame.Rect(track_x, track_y, track_w, track_h), 1, border_radius=4
        )

        knob_x = track_x + fill_w
        knob_y = track_y + track_h // 2
        pygame.draw.circle(layer, (6, 10, 24, 255), (knob_x, knob_y), 12)
        pygame.draw.circle(layer, (255, 255, 255, 255), (knob_x, knob_y), 10)

        # 2. Mute / Unmute Toggle Button
        toggle_rect = pygame.Rect(cx - 135, 258 - FRAME_TOP, 270, 42)
        self.settings_mute_rect = toggle_rect.move(FRAME_LEFT, FRAME_TOP)
        bg_col = (120, 36, 48, 175) if muted else (28, 86, 138, 175)
        border_col = (255, 120, 130, 230) if muted else (160, 230, 255, 230)
        pygame.draw.rect(layer, bg_col, toggle_rect, border_radius=12)
        pygame.draw.rect(layer, border_col, toggle_rect, 2, border_radius=12)

        toggle_text = "SOUND: MUTED" if muted else "SOUND: ON"
        toggle_surf = render_outlined_text(self.sub_font, toggle_text, WHITE, BLACK, 2)
        layer.blit(toggle_surf, toggle_surf.get_rect(center=toggle_rect.center))

        # 3. Blink Trigger Switch: "TAP TO BLINK" (left) -- [0/100 slider] -- "DOUBLE-TAP TO BLINK" (right)
        is_double = blink_mode == "double_tap"
        row_cy = 346 - FRAME_TOP
        b_track_w = 56
        b_track_h = 8
        b_track_x = cx - b_track_w // 2 - 22
        b_track_y = row_cy - b_track_h // 2

        left_col = (150, 160, 180) if is_double else WHITE
        right_col = WHITE if is_double else (150, 160, 180)
        left_surf = render_outlined_text(self.tiny_font, "TAP TO BLINK", left_col, BLACK, 2)
        right_surf = render_outlined_text(self.tiny_font, "DOUBLE-TAP TO BLINK", right_col, BLACK, 2)

        left_rect = left_surf.get_rect(midright=(b_track_x - 14, row_cy))
        right_rect = right_surf.get_rect(midleft=(b_track_x + b_track_w + 14, row_cy))
        layer.blit(left_surf, left_rect)
        layer.blit(right_surf, right_rect)

        self.settings_blink_mode_rect = pygame.Rect(
            left_rect.left + FRAME_LEFT - 8,
            row_cy + FRAME_TOP - 18,
            (right_rect.right - left_rect.left) + 16,
            36,
        )

        pygame.draw.rect(
            layer,
            (255, 255, 255, 70),
            pygame.Rect(b_track_x, b_track_y, b_track_w, b_track_h),
            border_radius=4,
        )
        if is_double:
            pygame.draw.rect(
                layer,
                (205, 165, 255, 235),
                pygame.Rect(b_track_x, b_track_y, b_track_w, b_track_h),
                border_radius=4,
            )
        pygame.draw.rect(
            layer,
            (255, 255, 255, 190),
            pygame.Rect(b_track_x, b_track_y, b_track_w, b_track_h),
            1,
            border_radius=4,
        )

        b_knob_x = (b_track_x + b_track_w) if is_double else b_track_x
        pygame.draw.circle(layer, (6, 10, 24, 255), (b_knob_x, row_cy), 12)
        pygame.draw.circle(layer, (255, 255, 255, 255), (b_knob_x, row_cy), 10)

        # 4. Anti-Misclick Guard Checkbox (+6px taller at bottom -> height 84px)
        guard_rect = pygame.Rect(cx - 175, 392 - FRAME_TOP, 350, 84)
        self.settings_tap_guard_rect = guard_rect.move(FRAME_LEFT, FRAME_TOP)
        pygame.draw.rect(layer, (14, 22, 46, 170), guard_rect, border_radius=12)
        pygame.draw.rect(layer, (255, 255, 255, 140), guard_rect, 1, border_radius=12)

        box_rect = pygame.Rect(guard_rect.left + 16, guard_rect.top + 14, 22, 22)
        pygame.draw.rect(layer, (255, 255, 255, 220), box_rect, 2, border_radius=5)
        if blink_tap_guard:
            pygame.draw.rect(layer, (120, 225, 175, 240), box_rect.inflate(-6, -6), border_radius=3)

        guard_title = render_outlined_text(
            self.panel_font, "ANTI-MISCLICK GUARD", WHITE, BLACK, 2
        )
        layer.blit(guard_title, (box_rect.right + 12, box_rect.top + 1))

        desc1 = render_outlined_text(
            self.tiny_font, "Requires release within 0.18s to blink,", WHITE, BLACK, 1
        )
        desc2 = render_outlined_text(
            self.tiny_font, "preventing accidental blinks while steering.", WHITE, BLACK, 1
        )
        layer.blit(desc1, (guard_rect.left + 16, box_rect.bottom + 8))
        layer.blit(desc2, (guard_rect.left + 16, box_rect.bottom + 24))

        # 5. Back Button (2x larger -> title_font)
        back_surf = render_outlined_text(self.title_font, "BACK", WHITE, BLACK, 3)
        back_rect = back_surf.get_rect(center=(cx, 536 - FRAME_TOP))
        self.settings_back_rect = back_rect.move(FRAME_LEFT, FRAME_TOP).inflate(32, 16)
        pulse = 0.65 + 0.35 * math.sin(overlay_time * (3.2 / 3.0))
        back_surf.set_alpha(int(255 * pulse))
        layer.blit(back_surf, back_rect)
        back_surf.set_alpha(255)

        screen.blit(layer, (FRAME_LEFT, FRAME_TOP))

    def draw_game_over_screen(
        self,
        screen: pygame.Surface,
        phase_timer: float,
        fade_duration: float,
        total_collected: int,
        best_stars: int = 0,
        is_new_best: bool = False,
    ) -> None:
        """Render smooth cross-fading GAME OVER overlay with personal best."""
        fade_alpha = smootherstep_quintic(phase_timer / fade_duration)
        alpha_byte = int(round(255 * fade_alpha))
        if alpha_byte <= 0:
            return
        layer = self.gameover_layer
        layer.fill((3, 6, 16, int(round(135 * fade_alpha))))
        title_surf = render_outlined_text(
            self.title_font, "GAME OVER", STAR_EXPLODE_COLOR, (6, 10, 26), 3
        )
        score_surf = render_outlined_text(
            self.sub_font, f"TOTAL STARS: {total_collected}", STAR_COLOR, (6, 10, 26), 2
        )
        best_label = (
            f"NEW BEST: {best_stars}" if is_new_best else f"PERSONAL BEST: {best_stars}"
        )
        best_surf = render_outlined_text(
            self.body_font, best_label, WHITE, (6, 10, 26), 2
        )
        retry_surf = render_outlined_text(
            self.sub_font, "Tap to Retry", STAR_CORE_COLOR, (6, 10, 26), 2
        )
        quit_surf = render_outlined_text(
            self.sub_font, "QUIT GAME", WHITE, (6, 10, 26), 2
        )
        title_surf.set_alpha(alpha_byte)
        score_surf.set_alpha(alpha_byte)
        best_surf.set_alpha(alpha_byte)
        retry_surf.set_alpha(alpha_byte)
        quit_surf.set_alpha(alpha_byte)
        layer.blit(title_surf, title_surf.get_rect(center=(WIDTH // 2, HEIGHT // 2 - 64)))
        layer.blit(score_surf, score_surf.get_rect(center=(WIDTH // 2, HEIGHT // 2 - 14)))
        layer.blit(best_surf, best_surf.get_rect(center=(WIDTH // 2, HEIGHT // 2 + 16)))
        layer.blit(retry_surf, retry_surf.get_rect(center=(WIDTH // 2, HEIGHT // 2 + 54)))
        quit_rect = quit_surf.get_rect(center=(WIDTH // 2, HEIGHT // 2 + 102))
        self.gameover_quit_rect = quit_rect.inflate(28, 14)
        layer.blit(quit_surf, quit_rect)
        screen.blit(layer, (0, 0))

    def draw_pause_icon(self, screen: pygame.Surface, paused: bool) -> None:
        """Render top-right pause/resume button with smooth filled pause/play symbols."""
        icon = self.icon_layer
        icon.fill((0, 0, 0, 0))
        c = (255, 255, 255, 235)
        x, y = 10, 9
        if paused:
            # 4x supersampled filled triangle with rounded corners for smooth anti-aliased edges
            scale = 4
            w, h = icon.get_size()
            hi = pygame.Surface((w * scale, h * scale), pygame.SRCALPHA)
            pts = [
                ((x + 3.5) * scale, (y + 2.2) * scale),
                ((x + 18.5) * scale, (y + 10.0) * scale),
                ((x + 3.5) * scale, (y + 17.8) * scale),
            ]
            pygame.draw.polygon(hi, c, pts)
            for p0, p1 in ((pts[0], pts[1]), (pts[1], pts[2]), (pts[2], pts[0])):
                pygame.draw.line(hi, c, p0, p1, 3 * scale // 2)
            for px, py in pts:
                pygame.draw.circle(hi, c, (int(round(px)), int(round(py))), scale)
            smooth_icon = pygame.transform.smoothscale(hi, (w, h))
            screen.blit(smooth_icon, self.pause_rect.topleft)
            return
        else:
            pygame.draw.rect(icon, c, pygame.Rect(x + 2, y + 2, 5, 16), border_radius=1)
            pygame.draw.rect(icon, c, pygame.Rect(x + 12, y + 2, 5, 16), border_radius=1)
        screen.blit(icon, self.pause_rect.topleft)
