"""The shares the header's CAN and camera health are judged by, over a rolling window."""

import anvil.camera

from anvil_web.config import HealthWindow
from anvil_web.models import RecordingStatus
from anvil_web.shares import Shares

NOT_RECORDING = RecordingStatus(
    recording=False,
    starting=False,
    path=None,
    session=None,
    started_at=None,
    elapsed_s=None,
    error=None,
    can_good_pct=None,
    frames_good_pct=None,
)


def test_a_rolling_share_counts_only_the_window_and_starts_over_when_the_counts_do() -> None:
    shares = Shares()

    def read(frames: int, dropped: int, now_s: float) -> float | None:
        counts = {"chest_cam": anvil.camera.FrameCounts(frames=frames, dropped=dropped)}
        return shares.read(
            window=HealthWindow.LAST_10_S, recording=NOT_RECORDING, snapshot=None, cameras=counts, now_s=now_s
        ).frames_good_pct

    assert read(frames=0, dropped=0, now_s=0.0) is None, "nothing sent yet"
    assert read(frames=100, dropped=0, now_s=5.0) == 100
    # Counted from the newest reading at or before the window's start, which here is the first.
    assert read(frames=240, dropped=50, now_s=12.0) == 100 * 240 / 290
    # Now from the one at 5 s: what went before it is out of the window.
    assert read(frames=300, dropped=50, now_s=20.0) == 80
    assert read(frames=10, dropped=0, now_s=21.0) is None, "a camera opened again counts from its opening"
