import os
import sys
import pygame
from config import HEIGHT, WIDTH

_WINDOWSIZECHANGED = getattr(pygame, "WINDOWSIZECHANGED", None)


def _is_mobile() -> bool:
    return sys.platform == "android" or "ANDROID_ARGUMENT" in os.environ


class DisplayManager:
    def __init__(self, caption: str = "Ocean & Stars Prototype") -> None:
        pygame.display.set_caption(caption)
        if _is_mobile():
            self._flags = pygame.FULLSCREEN
            self.window = pygame.display.set_mode((0, 0), self._flags)
        else:
            self._flags = pygame.RESIZABLE
            info = pygame.display.Info()
            dw = info.current_w if info.current_w > 0 else WIDTH
            dh = info.current_h if info.current_h > 0 else HEIGHT
            fit = min(dw / WIDTH, dh / HEIGHT) * 0.92
            win_size = (max(1, int(WIDTH * fit)), max(1, int(HEIGHT * fit)))
            self.window = pygame.display.set_mode(win_size, self._flags)

        self.canvas = pygame.Surface((WIDTH, HEIGHT)).convert()

        self._scale = 1.0
        self._offset = (0, 0)
        self._scaled_size = (WIDTH, HEIGHT)
        self._scaled_surface: pygame.Surface | None = None
        self._letterboxed = False

        self._finger_pos: dict[int, tuple[float, float]] = {}
        self._primary_finger: int | None = None

        self._recompute_fit()

    @property
    def window_size(self) -> tuple[int, int]:
        return self.window.get_size()

    def _recompute_fit(self) -> None:
        win_w, win_h = self.window.get_size()
        win_w, win_h = max(1, win_w), max(1, win_h)
        self._scale = min(win_w / WIDTH, win_h / HEIGHT)
        sw = max(1, int(round(WIDTH * self._scale)))
        sh = max(1, int(round(HEIGHT * self._scale)))
        self._scaled_size = (sw, sh)
        self._offset = ((win_w - sw) // 2, (win_h - sh) // 2)
        self._letterboxed = (sw < win_w) or (sh < win_h)
        if self._scaled_size == (WIDTH, HEIGHT):
            self._scaled_surface = None
        else:
            self._scaled_surface = pygame.Surface(self._scaled_size).convert()

    def handle_resize(self, size) -> None:
        if self._flags & pygame.FULLSCREEN:
            self.window = pygame.display.set_mode((0, 0), self._flags)
        else:
            w, h = max(1, int(size[0])), max(1, int(size[1]))
            if (w, h) == self.window.get_size():
                return
            self.window = pygame.display.set_mode((w, h), self._flags)
        self._recompute_fit()

    def to_virtual(self, pos) -> tuple[float, float]:
        x = (pos[0] - self._offset[0]) / self._scale
        y = (pos[1] - self._offset[1]) / self._scale
        x = 0.0 if x < 0.0 else (WIDTH - 1.0 if x > WIDTH - 1.0 else x)
        y = 0.0 if y < 0.0 else (HEIGHT - 1.0 if y > HEIGHT - 1.0 else y)
        return (x, y)

    def to_screen(self, pos) -> tuple[int, int]:
        return (
            int(round(pos[0] * self._scale + self._offset[0])),
            int(round(pos[1] * self._scale + self._offset[1])),
        )

    def pointer_held(self) -> bool:
        return bool(self._finger_pos) or bool(pygame.mouse.get_pressed()[0])

    def pointer_pos(self) -> tuple[float, float]:
        if self._primary_finger is not None:
            raw = self._finger_pos.get(self._primary_finger)
            if raw is not None:
                return self.to_virtual(raw)
        return self.to_virtual(pygame.mouse.get_pos())

    def poll_events(self):
        win_w, win_h = self.window.get_size()
        for event in pygame.event.get():
            if event.type == pygame.VIDEORESIZE:
                self.handle_resize(event.size)
                continue
            if _WINDOWSIZECHANGED is not None and event.type == _WINDOWSIZECHANGED:
                self.handle_resize((event.x, event.y))
                continue

            if event.type == pygame.FINGERDOWN:
                self._finger_pos[event.finger_id] = (event.x * win_w, event.y * win_h)
                if self._primary_finger is None:
                    self._primary_finger = event.finger_id
                    yield pygame.event.Event(
                        pygame.MOUSEBUTTONDOWN,
                        pos=self.to_virtual(self._finger_pos[event.finger_id]),
                        button=1,
                    )
                continue
            if event.type == pygame.FINGERUP:
                self._finger_pos.pop(event.finger_id, None)
                if event.finger_id == self._primary_finger:
                    self._primary_finger = next(iter(self._finger_pos), None)
                    yield pygame.event.Event(
                        pygame.MOUSEBUTTONUP,
                        pos=self.to_virtual((event.x * win_w, event.y * win_h)),
                        button=1,
                    )
                continue
            if event.type == pygame.FINGERMOTION:
                if event.finger_id in self._finger_pos:
                    self._finger_pos[event.finger_id] = (event.x * win_w, event.y * win_h)
                if event.finger_id == self._primary_finger:
                    yield pygame.event.Event(
                        pygame.MOUSEMOTION,
                        pos=self.to_virtual(self._finger_pos[event.finger_id]),
                        rel=(0, 0),
                        buttons=(1, 0, 0),
                    )
                continue

            if event.type in (pygame.MOUSEBUTTONDOWN, pygame.MOUSEBUTTONUP, pygame.MOUSEMOTION):
                if getattr(event, "touch", False):
                    continue
                vpos = self.to_virtual(event.pos)
                if event.type == pygame.MOUSEMOTION:
                    event = pygame.event.Event(event.type, pos=vpos, rel=(0, 0), buttons=event.buttons)
                else:
                    event = pygame.event.Event(event.type, pos=vpos, button=event.button)
            yield event

    def present(self) -> None:
        win_w, win_h = self.window.get_size()
        if win_w <= 0 or win_h <= 0:
            return
        if self._letterboxed:
            self.window.fill((0, 0, 0))
        if self._scaled_surface is None:
            self.window.blit(self.canvas, self._offset)
        else:
            pygame.transform.smoothscale(self.canvas, self._scaled_size, self._scaled_surface)
            self.window.blit(self._scaled_surface, self._offset)
        pygame.display.flip()
