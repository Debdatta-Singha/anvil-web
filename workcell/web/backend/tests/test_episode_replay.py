"""The episode replay driver over HTTP, in the sim: an episode recorded here and replayed by its joint angles ends
holding where it ended; one is refused on a workcell it was not recorded on, and its commands are refused when the
leader arms drove it."""

import time
from collections.abc import Callable
from pathlib import Path

import anvil.workcell
from conftest import HOMING_TIMEOUT_S, POLL_S, ROBOT, off_target, wait_for_phase
from fastapi.testclient import TestClient

from anvil_web import app, config
from anvil_web.drivers.episode_replay import hardware_warnings

DRIVER = "/api/v1/driver"
DRIVING = "/api/v1/driving"
COMMAND = "/api/v1/policy/command"
CHECK = "/api/v1/driver/replay-check"
RECORDING = "/api/v1/recording"
# How far the recorded move takes the first joint from the home pose: enough to see, safe anywhere near home.
STEP_RAD = 0.3
# How near its target the recorded move settles before the episode stops, and how long it holds there on the record.
SETTLED_RAD = 0.01
HELD_ON_RECORD_S = 0.3
# How near the pose the episode ended in the replay holds each actuator: the joint controller's error at rest, measured
# at 3 mrad on the worst actuator.
HELD_TOLERANCE_RAD = 0.02


def _save(preset: str) -> None:
    anvil.workcell.WorkcellConfig.presets()[preset].save(path=config.WORKCELL_PATH)


def _up_and_homed(client: TestClient) -> None:
    assert client.post(ROBOT).status_code == 200
    assert client.post(f"{ROBOT}/home").status_code == 202
    wait_for_phase(client=client, phase="up")


def _recorded(client: TestClient, drive: Callable[[], None]) -> dict[str, object]:
    """An episode of whatever `drive` does to the arms, as the replay driver's options name it."""
    assert client.post(RECORDING, json={}).status_code == 202
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while not (status := client.get(RECORDING).json())["recording"]:
        assert status["error"] is None, status
        assert time.monotonic() < deadline_s, "the recording never started"
        time.sleep(POLL_S)
    drive()
    assert client.request("DELETE", RECORDING, json={"discard": False}).status_code == 200
    return {"session": status["session"], "index": int(Path(status["path"]).stem)}


def test_an_episode_replayed_by_its_joint_angles_holds_where_it_ended_and_another_workcell_is_refused(
    client: TestClient,
) -> None:
    _up_and_homed(client=client)
    assert client.put(DRIVING, json={"by": "policy"}).status_code == 200
    num_actuators = app.robot.layout.num_actuators
    q_rad = list(app.robot.snapshot().q[:num_actuators])
    q_rad[0] += STEP_RAD
    target = {"controller": "joint", "q_rad": q_rad, "grips": [{"opening_m": 0.0}]}
    ended: list[float] = []

    def move_and_hold() -> None:
        deadline_s = time.monotonic() + HOMING_TIMEOUT_S
        while abs(app.robot.snapshot().q[0] - q_rad[0]) > SETTLED_RAD:
            assert time.monotonic() < deadline_s, f"joint 1 at {app.robot.snapshot().q[0]}, sent {q_rad[0]}"
            assert client.post(COMMAND, json=target).status_code == 204
            time.sleep(POLL_S)
        held_until_s = time.monotonic() + HELD_ON_RECORD_S
        while time.monotonic() < held_until_s:
            assert client.post(COMMAND, json=target).status_code == 204
            time.sleep(POLL_S)
        ended.extend(app.robot.snapshot().q[:num_actuators])

    options = {"mode": "joint_angles", **_recorded(client=client, drive=move_and_hold)}
    assert client.put(DRIVING, json={"by": "teleop"}).status_code == 200
    # Home again, so the replay has the move to make.
    assert client.post(f"{ROBOT}/home").status_code == 202
    wait_for_phase(client=client, phase="up")
    assert abs(app.robot.snapshot().q[0] - ended[0]) > STEP_RAD / 2

    checked = client.post(CHECK, json=options).json()
    assert (checked["refusals"], checked["warnings"]) == ([], []), checked
    assert f"{checked['duration_s']:.1f} s" in checked["plan"]
    attached = client.put(DRIVER, json={"name": "episode_replay", "options": options})
    assert attached.status_code == 200, attached.text
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while (status := client.get(DRIVER).json()["status"])["phase"] != "holding":
        assert status["error"] is None, status
        assert time.monotonic() < deadline_s, f"the replay never ended: {status}"
        time.sleep(POLL_S)
    assert client.get(ROBOT).json()["active"] == "joint"
    # The last command goes out at rest; the arm may still be on its way there.
    while off := off_target(
        q=app.robot.snapshot().q, target_q=ended, abs_rad=HELD_TOLERANCE_RAD, layout=app.robot.layout
    ):
        assert time.monotonic() < deadline_s, f"the replay holds off where the episode ended: {off}"
        time.sleep(POLL_S)
    assert client.delete(DRIVER).status_code == 200

    assert client.request("DELETE", ROBOT, json={"dehome": False}).status_code == 202
    wait_for_phase(client=client, phase="down")
    _save(preset="OPENYAM_V1_BIMANUAL")
    assert client.post(ROBOT).status_code == 200
    refusals = client.post(CHECK, json=options).json()["refusals"]
    assert any("recorded on" in refusal for refusal in refusals), refusals
    assert client.request("DELETE", ROBOT, json={"dehome": False}).status_code == 202
    wait_for_phase(client=client, phase="down")


def test_a_leader_follower_episode_is_refused_its_commands_and_replays_its_joints(client: TestClient) -> None:
    _save(preset="OPENYAM_V1_LEADER_FOLLOWER")
    _up_and_homed(client=client)
    assert client.put(DRIVER, json={"name": "leader_follower"}).status_code == 200
    episode = _recorded(client=client, drive=lambda: time.sleep(HELD_ON_RECORD_S))
    assert client.delete(DRIVER).status_code == 200

    commands = {"mode": "commands", **episode}
    refusals = client.post(CHECK, json=commands).json()["refusals"]
    assert any("replay its joint angles" in refusal for refusal in refusals), refusals
    refused = client.put(DRIVER, json={"name": "episode_replay", "options": commands})
    assert (refused.status_code, refused.json()["code"]) == (422, "refused")
    checked = client.post(CHECK, json={"mode": "joint_angles", **episode}).json()
    assert checked["refusals"] == [], checked
    assert any("leader arms" in warning for warning in checked["warnings"]), checked
    assert client.request("DELETE", ROBOT, json={"dehome": False}).status_code == 202
    wait_for_phase(client=client, phase="down")


def test_another_physical_robot_is_a_warning_for_each_arm_whose_drives_differ() -> None:
    recorded = [{"arm": "left", "motors": [{"uuid": "a"}, {"uuid": "b"}]}, {"arm": "right", "motors": [{"uuid": "c"}]}]
    assert hardware_warnings(recorded=recorded, running=recorded) == []
    swapped = [recorded[0], {"arm": "right", "motors": [{"uuid": "d"}]}]
    warnings = hardware_warnings(recorded=recorded, running=swapped)
    assert len(warnings) == 1
    assert warnings[0].startswith("right's drives")
    assert hardware_warnings(recorded=None, running=swapped) == [], "nothing recorded to compare"
    assert len(hardware_warnings(recorded=recorded, running=None)) == 1, "recorded on drives, replayed in the sim"
