"""The live view following the port the preferences give it, with a stand-in for the SDK's server."""

from typing import Any

import anvil
import anvil.recorder
import pytest

from anvil_web import config
from anvil_web.live import Live

# The port the stand-in refuses, as one something else listens on, and two it serves on.
TAKEN_PORT = 9101
FIRST_PORT = 9102
SECOND_PORT = 9103


class HeldCameras:
    """Stands in for the cameras resource: counts who holds it open."""

    def __init__(self) -> None:
        self.cameras: dict[str, Any] = {}
        self.holders = 0

    def hold(self) -> None:
        self.holders += 1

    def open(self) -> None:
        pass

    def release(self) -> None:
        self.holders -= 1


class StandInView:
    """Stands in for `anvil.recorder.LiveView`: serves on its address's port, unless that is `TAKEN_PORT`."""

    def __init__(self, workcell: object, runtime: object, cameras: object, address: str) -> None:  # noqa: ARG002  the real one's signature
        self.address = address
        self.port: int | None = None

    def start(self) -> None:
        port = int(self.address.rpartition(":")[2])
        if port == TAKEN_PORT:
            message = f"cannot serve the live view on {self.address}"
            raise anvil.OperationError(message)
        self.port = port

    def stop(self) -> None:
        self.port = None


def _move(port: int) -> None:
    config.update_preferences(change=lambda _: config.Preferences(foxglove_live=True, foxglove_live_port=port))


def test_the_live_view_moves_to_a_port_saved_while_it_serves_and_off_one_it_failed_on(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A port saved while the robot is up would otherwise wait for the next Activate, the page showing an address
    nothing serves; and one that failed, taken, would stay failed after the operator picked another."""
    monkeypatch.setattr(anvil.recorder, "LiveView", StandInView)
    cameras = HeldCameras()
    live, runtime, workcell = Live(cameras=cameras), object(), object()
    _move(port=FIRST_PORT)
    live.follow(runtime=runtime, workcell=workcell)
    assert live.status().port == FIRST_PORT
    _move(port=TAKEN_PORT)
    live.follow(runtime=runtime, workcell=workcell)
    status = live.status()
    assert status.port is None
    assert status.error is not None
    assert str(TAKEN_PORT) in status.error
    assert cameras.holders == 0, "a view that did not start holds no camera open"
    _move(port=SECOND_PORT)
    live.follow(runtime=runtime, workcell=workcell)
    assert (live.status().port, live.status().error, cameras.holders) == (SECOND_PORT, None, 1)
