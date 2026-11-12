"""What the Quest's buttons do to episodes, over HTTP, in the sim, from a stand-in headset on the driver's socket."""

import socket
import struct
import threading
import time
from collections.abc import Callable, Iterator

import pytest
from conftest import HOMING_TIMEOUT_S, POLL_S, ROBOT, wait_for_phase
from fastapi.testclient import TestClient

DRIVER = "/api/v1/driver"
QUEST_CONFIG = "/api/v1/quest/config"
# The wire's button bits, per hand: A and X are the first, B and Y the second.
FIRST, SECOND = 1 << 0, 1 << 1
# How long a press is held down, and how long the buttons stay up after it, in frames at the headset's rate.
HEADSET_HZ = 72
FRAMES_PER_EDGE = 6


class Headset:
    """Streams the driver frames at the headset's rate from a thread of its own, both controllers tracked and at rest,
    with whichever buttons a press holds down."""

    def __init__(self, port: int) -> None:
        self._socket = socket.create_connection(address=("127.0.0.1", port))
        self._held = (0, 0)
        self._closed = threading.Event()
        self._thread = threading.Thread(target=self._stream, daemon=True)
        self._thread.start()

    def close(self) -> None:
        self._closed.set()
        self._thread.join()
        self._socket.close()

    def press(self, right: int = 0, left: int = 0) -> None:
        """Lets every button go for a few frames, holds these down for a few more, then lets them go again."""
        for held in ((0, 0), (right, left), (0, 0)):
            self._held = held
            time.sleep(FRAMES_PER_EDGE / HEADSET_HZ)

    def _stream(self) -> None:
        stamp_us = 0
        while not self._closed.wait(timeout=1 / HEADSET_HZ):
            stamp_us += 1_000_000 // HEADSET_HZ
            right, left = self._held
            self._socket.sendall(struct.pack("<q", stamp_us) + _block(buttons=right) + _block(buttons=left))


def _block(buttons: int) -> bytes:
    """One controller's 52 bytes: its pose at the origin, triggers released, the buttons, tracked, protocol 1."""
    return struct.pack("<7f4f I B3x", 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, buttons, 1)


@pytest.fixture
def headset(client: TestClient) -> Iterator[Headset]:
    """The robot up and homed, the Quest driver attached with `bindings` patched over the shipped ones, and a headset on
    its socket."""
    assert client.post(ROBOT).status_code == 200
    assert client.post(f"{ROBOT}/home").status_code == 202
    wait_for_phase(client=client, phase="up")
    # Any free port, not the headset's: CI's runners share one host, and another job's driver may hold that one.
    bindings = {"right_a": "record_start", "right_b": "mark_success", "left_x": "mark_failure"}
    patched = client.patch(QUEST_CONFIG, json={"address": "127.0.0.1:0", "bindings": bindings})
    assert patched.status_code == 200, patched.text
    assert client.put(DRIVER, json={"name": "quest"}).status_code == 200
    port = int(client.get(QUEST_CONFIG).json()["config"]["address"].rsplit(":", 1)[1])
    stand_in = Headset(port=port)
    yield stand_in
    stand_in.close()
    client.delete(DRIVER)


def _until(client: TestClient, what: str, check: Callable[[dict], bool]) -> dict:
    """The newest episode once `check` holds of it with nothing recording, failing after a homing's ceiling."""
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while True:
        episodes = client.get("/api/v1/episodes").json()
        if episodes and not client.get("/api/v1/recording").json()["recording"] and check(episodes[-1]):
            return episodes[-1]
        assert time.monotonic() < deadline_s, f"never {what}: {episodes}"
        time.sleep(POLL_S)


def test_the_buttons_pin_annotations_as_it_records_then_stop_it_as_marked_or_relabel_the_last(
    client: TestClient, headset: Headset
) -> None:
    """An annotation defined ahead is pinned where its button is pressed, and refused with nothing recording; Mark
    success stops the episode recording as a success; with none recording, Mark failure relabels the one just recorded;
    each says so on the page."""
    [preset] = client.put("/api/v1/annotation-presets", json=[{"key": "phase", "value": "grasp"}]).json()
    patched = client.patch(QUEST_CONFIG, json={"bindings": {"left_y": f"annotate:{preset['id']}"}})
    assert patched.status_code == 200, patched.text
    headset.press(left=SECOND)
    headset.press(right=FIRST)
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while not client.get("/api/v1/recording").json()["recording"]:
        assert time.monotonic() < deadline_s, "A never started a recording"
        time.sleep(POLL_S)
    headset.press(left=SECOND)
    headset.press(right=SECOND)
    episode = _until(client=client, what="stopped as a success", check=lambda episode: episode["outcome"] == "success")
    url = f"/api/v1/episodes/{episode['session']}/{episode['index']}"
    [pinned] = client.get(f"{url}/annotations").json()
    assert (pinned["key"], pinned["value"]) == ("phase", "grasp")
    assert pinned["t_s"] > 0, "pinned into the episode, not on the whole of it"

    headset.press(left=FIRST)
    _until(client=client, what="relabeled a failure", check=lambda episode: episode["outcome"] == "failure")
    events = client.get("/api/v1/events").json()
    said = [event["message"] for event in events if event["kind"] == "headset"]
    marked = f"episode {episode['index']:04d} of {episode['session']} marked"
    assert said == [
        f"phase=grasp pinned to episode {episode['index']:04d} at 0:00",
        f"{marked} success",
        f"{marked} failure",
    ]
    refused = [event["message"] for event in events if event["kind"] == "refused"]
    assert refused == [
        f"annotate:{preset['id']}: nothing is being recorded; an annotation is pinned into an episode as it records"
    ]
