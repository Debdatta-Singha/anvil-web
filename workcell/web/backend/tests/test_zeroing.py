"""Zeroing from Settings, over a bus that is a stand-in: there is no CAN here, and the runs are the library's,
tested in Rust. What is held here is the backend's part: one run at a time, the robot down for as long as it lasts, the
automatic run polled until it is committed, and committing or aborting giving the robot back."""

import math
import threading
import time
from typing import Any

import anvil.workcell
import pytest
from conftest import ROBOT
from fastapi.testclient import TestClient

from anvil_web import config

ZEROING = "/api/v1/zeroing"
POLLED_TIMEOUT_S = 5.0


class _FakeAuto:
    def __init__(self) -> None:
        self.polls = 0
        self.ended: str | None = None
        # What committing does to joint 1, as the library reports it.
        self.j1 = {"outcome": "zeroed"}
        # Whether it let go of its bus, which nothing else can open until it does.
        self.closed = False
        # The zero it was committed as.
        self.kind: str | None = None

    def start(self) -> None:
        pass

    def gripper_left_out(self) -> str | None:
        return None

    def poll(self) -> dict[str, Any]:
        self.polls += 1
        # A run paces itself, one tick a poll.
        time.sleep(0.01)
        return {"phase": "running", "step": self.polls, "steps": 99, "found": []}

    def commit(self, kind: str) -> list[dict[str, Any]]:
        self.ended, self.kind = "commit", kind
        return [{"joint": "joint_1", "outcome": self.j1}]

    def hold(self) -> None:
        self.ended = "hold"

    def close(self) -> None:
        self.closed = True

    def abort(self) -> None:
        self.ended = "abort"


class _FakeBus:
    run = _FakeAuto()
    asked: dict[str, Any] = {}  # noqa: RUF012  what the last run was asked for, read by the test
    stamped: list[str] = []  # noqa: RUF012  each variant stamped, read by the test

    def __init__(self, interface: str) -> None:
        self.interface = interface

    def zero_auto(
        self,
        description: anvil.workcell.ArmDescription,
        side: str | None,  # noqa: ARG002  as the SDK's
        joints: list[str] | None,
    ) -> _FakeAuto:
        _FakeBus.asked = {"variant": description.variant, "joints": joints}
        return self.run

    def stamp_version(self, description: anvil.workcell.ArmDescription) -> list[dict[str, Any]]:
        assert self.run.closed, "the run still held the bus the stamp opens"
        _FakeBus.stamped.append(description.variant)
        return [{"joint": "joint_1", "outcome": "stamped", "from": 1}]


@pytest.fixture
def auto(monkeypatch: pytest.MonkeyPatch) -> _FakeAuto:
    from anvil_web import zeroing  # noqa: PLC0415  imported once the test home is in place

    _FakeBus.run = _FakeAuto()
    _FakeBus.stamped = []
    monkeypatch.setattr(zeroing, "DamiaoBus", _FakeBus)
    monkeypatch.setattr(zeroing, "ZeroAuto", _FakeAuto)
    return _FakeBus.run


def _arm(client: TestClient) -> str:
    return client.get("/api/v1/workcell").json()["robot"]["arms"][0]["name"]


def test_an_automatic_run_holds_the_robot_down_is_polled_once_started_and_gives_it_back(
    client: TestClient, auto: _FakeAuto
) -> None:
    """Connected, nothing polls it; started, it is polled until committed; meanwhile the robot will not come up. The
    bus is the fake's, zeroed with the sim chosen, which the robot comes up in once the run is over."""
    begun = client.post(ZEROING, json={"arm": _arm(client=client), "interface": "can0", "run": "auto"})
    assert begun.status_code == 200, begun.text
    assert (begun.json()["run"], begun.json()["polling"]) == ("auto", False)
    assert client.post(ROBOT).status_code == 409
    assert client.post(ZEROING, json={"arm": _arm(client=client), "run": "auto"}).status_code == 409

    assert client.post(f"{ZEROING}/start").status_code == 200
    deadline_s = time.monotonic() + POLLED_TIMEOUT_S
    while auto.polls < 3:
        assert time.monotonic() < deadline_s, "the started run was not polled"
        time.sleep(0.01)

    committed = client.post(f"{ZEROING}/commit")
    assert committed.status_code == 200, committed.text
    assert committed.json()["run"] is None
    assert committed.json()["result"] == [{"joint": "joint_1", "outcome": {"outcome": "zeroed"}}]
    assert _FakeBus.stamped == [], "a run against the saved build stamped the records"
    assert auto.ended == "commit"
    assert auto.kind == "working", "the page wrote the factory zero, which is the factory's alone"
    polls = auto.polls
    time.sleep(0.1)
    assert auto.polls == polls, "a committed run was still polled"
    assert not any(thread.name == "zeroing" for thread in threading.enumerate())
    assert client.post(ROBOT).status_code == 200


def test_aborting_lets_the_arm_go_and_the_robot_up(client: TestClient, auto: _FakeAuto) -> None:
    begun = client.post(ZEROING, json={"arm": _arm(client=client), "interface": "can0", "run": "auto"})
    assert begun.status_code == 200, begun.text
    assert client.post(f"{ZEROING}/start").status_code == 200
    assert client.delete(ZEROING).json()["run"] is None
    assert auto.ended == "abort"
    assert client.post(ROBOT).status_code == 200


def test_the_estop_holds_an_automatic_run_where_the_arm_stands(client: TestClient, auto: _FakeAuto) -> None:
    """The run drives the arm under power with the robot down, and the header's e-stop is the operator's stop."""
    begun = client.post(ZEROING, json={"arm": _arm(client=client), "interface": "can0", "run": "auto"})
    assert begun.status_code == 200, begun.text
    assert client.post(f"{ZEROING}/start").status_code == 200
    assert client.get(ROBOT).json()["estoppable"] is True
    stopped = client.post(f"{ROBOT}/estop")
    assert stopped.status_code == 200, stopped.text
    assert auto.ended == "hold", "held where it stands, not let go"
    assert client.get(ZEROING).json()["run"] == "auto", "and the run is still there to commit or let go"
    client.delete(ZEROING)


def test_shutting_down_holds_a_started_automatic_run_rather_than_dropping_its_arm(
    client: TestClient, auto: _FakeAuto
) -> None:
    """Its motors go on holding once the process is gone, and the next backend is told to take them back."""
    from anvil_web import app  # noqa: PLC0415  imported once the test home is in place

    begun = client.post(ZEROING, json={"arm": _arm(client=client), "interface": "can0", "run": "auto"})
    assert begun.status_code == 200, begun.text
    assert client.post(f"{ZEROING}/start").status_code == 200
    app.zeroings.close()
    assert auto.ended == "hold"
    assert config.UP_MARKER_PATH.exists()
    config.UP_MARKER_PATH.unlink()
    app.zeroings.abort()


def test_the_automatic_run_is_refused_on_a_unit_standing_tilted(client: TestClient, auto: _FakeAuto) -> None:
    workcell = anvil.workcell.WorkcellConfig.load(path=config.WORKCELL_PATH)
    [mount] = workcell.robot.mounts
    workcell.robot.mounts = [
        anvil.workcell.Mount(prefix=mount.prefix, xyz_m=(0.0, 0.0, 1.5), yaw_rad=0.0, roll_rad=math.pi)
    ]
    workcell.save(path=config.WORKCELL_PATH)
    refused = client.post(ZEROING, json={"arm": _arm(client=client), "interface": "can0", "run": "auto"})
    assert refused.status_code == 422, refused.text
    assert "hand sweep" in refused.json()["message"]
    assert auto.ended is None


def test_an_arm_with_no_automatic_run_is_pointed_at_the_route_of_the_hand_sweep(client: TestClient) -> None:
    """The library's own refusal, carried by its kind through the SDK: the route is the web layer's to name."""
    refused = client.get(f"{ZEROING}/plan", params={"variant": "openarm/v1", "joints": ["joint_1"]})
    assert refused.status_code == 422, refused.text
    assert refused.json()["message"].endswith('POST /zeroing {"run": "sweep"} (Hand sweep)')


def test_a_mount_switch_zeroes_j1_alone_against_the_build_the_arm_becomes(client: TestClient, auto: _FakeAuto) -> None:
    body = {"arm": _arm(client=client), "interface": "can0", "run": "auto", "joints": ["joint_1"], "version": 2}
    begun = client.post(ZEROING, json=body)
    assert begun.status_code == 200, begun.text
    assert _FakeBus.asked == {"variant": "openyam/v2", "joints": ["joint_1"]}
    client.delete(ZEROING)
    assert auto.ended == "abort"
    assert _FakeBus.stamped == [], "a switch let go of stamped the records"


@pytest.mark.parametrize(("j1", "stamped"), [({"outcome": "zeroed"}, ["openyam/v2"]), ({"outcome": "blocked"}, [])])
def test_a_mount_switch_stamps_the_records_as_it_commits_only_once_j1_is_zeroed(
    client: TestClient, auto: _FakeAuto, j1: dict[str, str], stamped: list[str]
) -> None:
    """Records stamped over a J1 left as it was would have detection read the new mount off an arm zeroed as the old
    one, a quarter turn off; stamped apart from the zero, an interrupted switch leaves the two disagreeing."""
    auto.j1 = j1
    body = {"arm": _arm(client=client), "interface": "can0", "run": "auto", "joints": ["joint_1"], "version": 2}
    assert client.post(ZEROING, json=body).status_code == 200
    committed = client.post(f"{ZEROING}/commit")
    assert committed.status_code == 200, committed.text
    assert _FakeBus.stamped == stamped
    assert (committed.json()["stamped"] is not None) == bool(stamped)


def test_the_workcell_saved_as_another_version_keeps_everything_else(client: TestClient) -> None:
    """The grippers too, as changed: each is a unit of its own, the same on either build, a leader's handle among
    them."""
    leader_follower = anvil.workcell.WorkcellConfig.presets()["OPENYAM_V1_SINGLE_LEADER_FOLLOWER"]
    leader_follower.robot.arms[0].description.gripper.kp = 0.2
    leader_follower.save(path=config.WORKCELL_PATH)
    before = client.get("/api/v1/workcell").json()
    saved = client.put("/api/v1/workcell/version", json={"version": 2})
    assert saved.status_code == 200, saved.text
    after = client.get("/api/v1/workcell").json()
    assert [arm["description"]["version"] for arm in after["robot"]["arms"]] == [2, 2]
    assert after["robot"]["arms"][0]["description"]["joints"][0]["limits_deg"] == [-150.0, 180.0]
    grippers = [[arm["description"]["gripper"] for arm in wire["robot"]["arms"]] for wire in (before, after)]
    assert grippers[1] == grippers[0]
    for wire in (before, after):
        for arm in wire["robot"]["arms"]:
            del arm["description"]
    assert after == before
