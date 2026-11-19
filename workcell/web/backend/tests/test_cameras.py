"""The cameras resource against stand-ins for the devices: one that died, or was missing, is opened again when asked."""

import json
import logging
import time
from typing import ClassVar

import anvil.camera
import anvil.workcell
import pytest
from anvil.camera import Mode
from conftest import POLL_S, ROBOT
from fastapi.testclient import TestClient

from anvil_web import app, cameras, viewers
from anvil_web.cameras import Cameras

MODE = Mode(width_px=160, height_px=120, fps=30)
JPEG_START = b"\xff\xd8"
# How many frames a socket may get after its cameras are made private, at most, before it is told.
FRAMES_IN_FLIGHT = 20


class _Camera:
    def __init__(self) -> None:
        self.device = "/dev/video0"
        self.mode = MODE
        self.stopped: str | None = None

    def error(self) -> str | None:
        return self.stopped

    def counts(self) -> anvil.camera.FrameCounts:
        return anvil.camera.FrameCounts(frames=0, dropped=0)


class _Opened(dict):
    """Stands in for `anvil.camera.Cameras`: refuses a camera named in `unplugged`, and keeps every one it opened."""

    unplugged: ClassVar[set[str]] = set()
    made: ClassVar[list["_Opened"]] = []

    def __init__(self, workcell: anvil.workcell.WorkcellConfig, world: object) -> None:  # noqa: ARG002  the real one's signature
        [camera] = workcell.cameras
        if camera.name in _Opened.unplugged:
            message = f"the workcell's {camera.name} camera did not open: cannot open {camera.device}"
            raise RuntimeError(message)
        super().__init__({camera.name: _Camera()})
        self.closed = False
        _Opened.made.append(self)

    def close(self) -> None:
        self.closed = True


def test_a_camera_that_died_or_was_missing_is_opened_again_when_asked(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(anvil.camera, "Cameras", _Opened)
    _Opened.unplugged, _Opened.made = {"wrist"}, []
    workcell = anvil.workcell.WorkcellConfig.presets()["OPENYAM_V1_SINGLE"]
    workcell.cameras = [
        anvil.workcell.CameraConfig(name=name, device=f"/dev/{name}", mode=MODE) for name in ("head", "wrist")
    ]
    cameras = Cameras(workcell=lambda: workcell, in_sim=lambda: False)

    opened = cameras.open()
    assert [(status.name, status.error) for status in opened] == [
        ("head", None),
        ("wrist", "the workcell's wrist camera did not open: cannot open /dev/wrist"),
    ]
    cameras.open()
    warned = [record for record in caplog.records if record.levelno >= logging.WARNING]
    assert len(warned) == 1, "a camera still out is said as it fails, not on every retry"
    [head] = _Opened.made
    head["head"].stopped = "head: stopped delivering: No such device"
    assert cameras.status()[0].error == "head: stopped delivering: No such device"

    _Opened.unplugged = set()
    reopened = cameras.open()
    assert [(status.name, status.error) for status in reopened] == [("head", None), ("wrist", None)]
    assert head.closed, "the dead one was let go before it was opened again"
    cameras.open()
    assert len(_Opened.made) == 3, "a camera that streams is left open"


def test_a_camera_on_a_link_of_the_robot_opens_in_the_sim_with_the_robot_down(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A lone openyam has one camera link, `wrist_cam`: a camera riding on it opens there under a name of the
    workcell's, its device left alone, the robot stood in the sim for it before anything drives it. With the robot up,
    one saved while the cameras are closed is the one the next open opens, and the robot itself is not changed."""
    assert client.get("/api/v1/workcell/camera-links").json() == ["wrist_cam"]
    workcell = client.get("/api/v1/workcell").json()
    workcell["cameras"] = [
        {"name": "front", "device": "/dev/v4l/by-id/front", "link": "wrist_cam", "mode": MODE.__dict__}
    ]
    assert client.put("/api/v1/workcell", json=workcell).status_code == 200

    opened = client.post("/api/v1/cameras").json()
    assert [(camera["name"], camera["link"], camera["error"]) for camera in opened] == [("front", "wrist_cam", None)]
    assert client.get("/api/v1/cameras/front/frame").content.startswith(JPEG_START)

    # Saved again while open, the cameras follow at once: this one under another name, then one on no link, then none.
    workcell["cameras"] = [
        {"name": "hand", "device": "/dev/v4l/by-id/front", "link": "wrist_cam", "mode": MODE.__dict__}
    ]
    assert client.put("/api/v1/workcell", json=workcell).status_code == 200
    assert [camera["name"] for camera in client.get("/api/v1/cameras").json()] == ["hand"]
    workcell["cameras"] = [{"name": "tripod", "device": "/dev/v4l/by-id/tripod", "mode": MODE.__dict__}]
    assert client.put("/api/v1/workcell", json=workcell).status_code == 200
    [tripod] = client.get("/api/v1/cameras").json()
    assert tripod["name"] == "tripod"
    assert "no link of the robot" in tripod["error"]
    monkeypatch.setattr(cameras, "LINGER_S", 0.0)
    workcell["cameras"] = []
    assert client.put("/api/v1/workcell", json=workcell).status_code == 200
    assert client.get("/api/v1/cameras").json() == []

    assert client.post(ROBOT).status_code == 200
    while app.cameras.cameras is not None:
        time.sleep(POLL_S)
    workcell["cameras"] = [
        {"name": "front", "device": "/dev/v4l/by-id/front", "link": "wrist_cam", "mode": MODE.__dict__}
    ]
    assert client.put("/api/v1/workcell", json=workcell).status_code == 200
    assert [camera["name"] for camera in client.post("/api/v1/cameras").json()] == ["front"]
    swapped = client.put("/api/v1/workcell/version", json={"version": 2})
    assert (swapped.status_code, swapped.json()["code"]) == (409, "robot_up"), swapped.text


def test_cameras_kept_to_the_box_are_shown_on_its_screen_alone_and_only_it_says_so(client: TestClient) -> None:
    """The cameras kept to the box's own screen: a page anywhere else, the LAN's or remote support's, loses the frame
    it was being sent at once and is refused the next, while the box's screen still sees them; and only that screen
    changes who sees them."""
    workcell = client.get("/api/v1/workcell").json()
    workcell["cameras"] = [
        {"name": "front", "device": "/dev/v4l/by-id/front", "link": "wrist_cam", "mode": MODE.__dict__}
    ]
    assert client.put("/api/v1/workcell", json=workcell).status_code == 200
    client.post("/api/v1/cameras")
    # Opened at localhost from the box itself; the test client's own is a page from elsewhere.
    box = TestClient(app=app.app, base_url="http://localhost:8000", client=("127.0.0.1", 50000))
    assert box.get("/api/v1/viewer").json() == {"on_the_box": True}
    assert client.get("/api/v1/viewer").json() == {"on_the_box": False}

    elsewhere = client.patch("/api/v1/preferences", json={"cameras_on_box_only": True})
    assert (elsewhere.status_code, elsewhere.json()["code"]) == (403, "cameras_private"), elsewhere.text
    with client.websocket_connect("/api/v1/cameras/stream") as socket:
        socket.send_text(json.dumps({"subscribe": {"front": 10}}))
        socket.receive_bytes()
        assert box.patch("/api/v1/preferences", json={"cameras_on_box_only": True}).status_code == 200
        # Frames already on their way may arrive first, a few at 10 Hz, never this many.
        said = next((said for _ in range(FRAMES_IN_FLIGHT) if "text" in (said := socket.receive())), None)
        assert said is not None, "frames went on being sent"
        assert json.loads(said["text"]) == {"camera": "front", "error": viewers.CAMERAS_PRIVATE}
    refused = client.get("/api/v1/cameras/front/frame")
    assert (refused.status_code, refused.json()["code"]) == (403, "cameras_private"), refused.text
    assert box.get("/api/v1/cameras/front/frame").content.startswith(JPEG_START)


def test_a_device_is_streamed_by_its_path_through_the_workcell_camera_on_it(client: TestClient) -> None:
    """A page telling cameras apart asks for a device by its path: one the workcell has open is read through that
    camera, and one that is not there says why rather than staying silent."""
    workcell = client.get("/api/v1/workcell").json()
    workcell["cameras"] = [
        {"name": "front", "device": "/dev/v4l/by-id/front", "link": "wrist_cam", "mode": MODE.__dict__}
    ]
    assert client.put("/api/v1/workcell", json=workcell).status_code == 200
    with client.websocket_connect("/api/v1/cameras/stream") as socket:
        socket.send_text(json.dumps({"subscribe": {"/dev/v4l/by-id/front": 10, "/dev/v4l/by-id/nothing": 10}}))
        said: dict[str, str] = {}
        seen: set[str] = set()
        while "/dev/v4l/by-id/front" not in seen or "/dev/v4l/by-id/nothing" not in said:
            message = socket.receive()
            if "text" in message:
                note = json.loads(message["text"])
                said[note["camera"]] = note["error"]
            else:
                header_length = int.from_bytes(message["bytes"][:4], "big")
                seen.add(json.loads(message["bytes"][4 : 4 + header_length])["camera"])
    assert "/dev/v4l/by-id/front" not in said
    assert "/dev/v4l/by-id/nothing" in said["/dev/v4l/by-id/nothing"]
