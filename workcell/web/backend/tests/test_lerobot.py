"""The LeRobot export over HTTP, in the sim: an episode exported on the box into a dataset that downloads as a tar of
it, and an export stepping aside, nothing kept, for a recording."""

import io
import tarfile
import threading
import time
from collections.abc import Callable
from pathlib import Path

import anvil.recorder
import anvil.workcell
import pytest
from anvil.camera import Mode
from conftest import HOMING_TIMEOUT_S, POLL_S, ROBOT
from fastapi.testclient import TestClient

from anvil_web import config

# A lone openyam's camera link, rendered small.
CAMERA = "wrist_cam"
MODE = Mode(width_px=160, height_px=120, fps=30)
RECORD_S = 0.5
DATASETS = "/api/v1/lerobot/datasets"


@pytest.fixture
def session(client: TestClient) -> str:
    """The robot up in the sim, held by a controller so its ticks command a position, its camera open, and one
    episode of it finished: the robot idle again. The session's name."""
    workcell = anvil.workcell.WorkcellConfig.presets()["OPENYAM_V1_SINGLE"]
    workcell.cameras = [
        anvil.workcell.CameraConfig(name=CAMERA, device=f"/dev/v4l/by-id/{CAMERA}", mode=MODE, link=CAMERA)
    ]
    workcell.save(path=config.WORKCELL_PATH)
    assert client.post(ROBOT).status_code == 200
    assert client.post("/api/v1/cameras").status_code == 200
    _record(client=client)
    time.sleep(RECORD_S)
    assert client.request("DELETE", "/api/v1/recording", json={"discard": False}).status_code == 200
    [recorded] = client.get("/api/v1/sessions").json()
    return recorded["name"]


def _record(client: TestClient) -> None:
    assert client.post("/api/v1/recording").status_code == 202
    _until(lambda: client.get("/api/v1/recording").json()["recording"], "recording")


def _until[T](condition: Callable[[], T], what: str) -> T:
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while not (met := condition()):
        assert time.monotonic() < deadline_s, f"never {what}"
        time.sleep(POLL_S)
    return met


def _said(client: TestClient, text: str) -> list[str]:
    return [event["message"] for event in client.get("/api/v1/events").json() if text in event["message"]]


def test_an_exported_session_downloads_as_a_dataset_and_deletes(client: TestClient, session: str) -> None:
    started = client.post(DATASETS, json={"sessions": [session]})
    assert started.status_code == 202, started.text
    name = started.json()["name"]
    [listed] = _until(lambda: [one for one in client.get(DATASETS).json() if not one["exporting"]], "exported")
    assert (listed["name"], listed["episodes"], listed["fps"]) == (name, 1, MODE.fps), _said(client=client, text=name)

    with tarfile.open(fileobj=io.BytesIO(client.get(f"{DATASETS}/{name}/archive").content)) as tar:
        names = tar.getnames()
    assert f"{name}/meta/info.json" in names
    assert any(path.startswith(f"{name}/videos/observation.images.{CAMERA}/") for path in names)

    assert client.delete(f"{DATASETS}/{name}").status_code == 200
    assert client.get(DATASETS).json() == []


def test_an_export_steps_aside_for_a_recording_and_keeps_nothing(
    client: TestClient, session: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    canceled = threading.Event()

    class Held:
        """An export of many minutes: it runs until canceled."""

        def __init__(self, **_: object) -> None:
            pass

        def run(self) -> None:
            canceled.wait()

        def cancel(self) -> None:
            canceled.set()

    monkeypatch.setattr(anvil.recorder, "DatasetExport", Held)
    name = client.post(DATASETS, json={"sessions": [session]}).json()["name"]
    assert client.post(DATASETS, json={"sessions": [session]}).json()["code"] == "exporting"

    _record(client=client)
    _until(lambda: _said(client=client, text=f"{name} stopped, nothing kept: an episode is being recorded"), "stopped")
    assert client.get(DATASETS).json() == []
    assert client.post(DATASETS, json={"sessions": [session]}).json()["code"] == "not_idle"
    assert not (config.load_preferences().lerobot_exports_root / name).exists()


def test_the_exports_folders_parent_is_no_dataset(client: TestClient, tmp_path: Path) -> None:
    (tmp_path / "meta").mkdir()
    (tmp_path / "meta" / "info.json").write_text("{}")
    (tmp_path / "exports").mkdir()
    patched = client.patch("/api/v1/preferences", json={"lerobot_exports_root": str(tmp_path / "exports")})
    assert patched.status_code == 200, patched.text
    assert client.delete(f"{DATASETS}/%2E%2E").status_code == 404
    assert (tmp_path / "exports").is_dir()
