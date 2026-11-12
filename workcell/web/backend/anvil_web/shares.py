"""The `shares` topic: how much of what the drives and the cameras sent got through, over the window the preferences
name. Under `episode` it is the episode being recorded's, as the recorder counted it; over the last few seconds, it is
read off the counts the loop and the cameras keep since they opened, sampled each time the topic is."""

import threading
from collections import deque
from collections.abc import Mapping

import anvil.camera
import anvil.control

from .config import HealthWindow
from .models import GoodShares, RecordingStatus

WINDOWS_S = {HealthWindow.LAST_10_S: 10.0, HealthWindow.LAST_60_S: 60.0}
# Readings older than the longest window are of no use to any.
KEPT_S = max(WINDOWS_S.values())


class _Rolling:
    """Readings of two running counts, what got through and what was sent, as a share over the last few seconds."""

    def __init__(self) -> None:
        self._readings: deque[tuple[float, int, int]] = deque()

    def share(self, through: int, sent: int, window_s: float, now_s: float) -> float | None:
        """The share of what was sent over the last `window_s` that got through, as a percentage, from the readings
        since the oldest still inside it; `None` until something was sent over it."""
        if self._readings and sent < self._readings[-1][2]:
            # Counted again from zero: the robot came up again, or the camera opened again.
            self._readings.clear()
        self._readings.append((now_s, through, sent))
        while len(self._readings) > 1 and self._readings[1][0] <= now_s - KEPT_S:
            self._readings.popleft()
        _, through_then, sent_then = next(
            (reading for reading in reversed(self._readings) if reading[0] <= now_s - window_s), self._readings[0]
        )
        return 100 * (through - through_then) / (sent - sent_then) if sent > sent_then else None


class Shares:
    """The rolling shares, one count for the drives' link and one for each camera, read by the stream's thread."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._can = _Rolling()
        self._cameras: dict[str, _Rolling] = {}

    def read(
        self,
        window: HealthWindow,
        recording: RecordingStatus,
        snapshot: anvil.control.Snapshot | None,
        cameras: Mapping[str, anvil.camera.FrameCounts],
        now_s: float,
    ) -> GoodShares:
        """The shares over `window`: the episode's from `recording`, else from the loop's latest `snapshot` and each
        open camera's `cameras` counts as of `now_s`, on the monotonic clock."""
        if window == HealthWindow.EPISODE:
            return GoodShares(
                window=window, can_good_pct=recording.can_good_pct, frames_good_pct=recording.frames_good_pct
            )
        window_s = WINDOWS_S[window]
        with self._lock:
            can_good_pct = None
            if snapshot is None:
                self._can = _Rolling()
            else:
                link = snapshot.link
                can_good_pct = self._can.share(
                    through=sum(link.answered), sent=sum(link.sent), window_s=window_s, now_s=now_s
                )
            self._cameras = {name: self._cameras.get(name) or _Rolling() for name in cameras}
            camera_pcts = [
                self._cameras[name].share(
                    through=counts.frames, sent=counts.frames + counts.dropped, window_s=window_s, now_s=now_s
                )
                for name, counts in cameras.items()
            ]
        return GoodShares(
            window=window,
            can_good_pct=can_good_pct,
            frames_good_pct=min((pct for pct in camera_pcts if pct is not None), default=None),
        )
