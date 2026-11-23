"""Tuning profiles and the arm and gripper presets they are made of, over HTTP, in the sim: the presets saved from what
a controller runs, combined into profiles, switched to by a click and by a headset button, kept for the next robot up,
and judged against the robot's arms."""

import copy
import time

import anvil.workcell
from conftest import HOMING_TIMEOUT_S, POLL_S, ROBOT, wait_for_phase
from fastapi.testclient import TestClient

from anvil_web import app, config, tuning
from anvil_web.robot import held_controllers

PROFILES = "/api/v1/tuning/profiles"
ARM_PRESETS = "/api/v1/tuning/arm-presets"
PRESETS = "/api/v1/tuning/gripper-presets"
SETTINGS = "/api/v1/controllers/joint/settings"


def _restart(client: TestClient) -> None:
    assert client.request("DELETE", ROBOT, json={"dehome": False}).status_code == 202
    wait_for_phase(client=client, phase="down")
    assert client.post(ROBOT).status_code == 200


def _softened(at_up: dict) -> dict:
    """`at_up` with the first joint's kp and speed halved, the tool frame slowed and the grip assist eased: what an arm
    preset and a gripper preset hold."""
    soft = copy.deepcopy(at_up)
    soft["tuning"][0]["joints"][0]["kp"] = at_up["tuning"][0]["joints"][0]["kp"] / 2
    soft["tuning"][0]["speed"]["max_dps"][0] = at_up["tuning"][0]["speed"]["max_dps"][0] / 2
    soft["tuning"][0]["speed"]["tcp_max_mps"] = 0.5
    soft["tuning"][0]["gripper"]["assist"]["max_torque_nm"] = 0.5
    return soft


def _soft_profile(client: TestClient) -> tuple[dict, dict, dict]:
    """The `soft` profile, made of a `soft` arm preset and a `gentle` gripper preset saved from what runs now."""
    arms = client.post(ARM_PRESETS, json={"name": " soft ", "controller": "joint"})
    assert arms.status_code == 200, arms.text
    grip = client.post(PRESETS, json={"name": "gentle", "controller": "joint"})
    assert grip.status_code == 200, grip.text
    arm_preset, gripper_preset = arms.json(), grip.json()
    parts = {"arm_preset": arm_preset["id"], "gripper_preset": gripper_preset["id"]}
    made = client.post(PROFILES, json={"name": "soft", "controller": "joint", **parts})
    assert made.status_code == 200, made.text
    return made.json(), arm_preset, gripper_preset


def _wait_for_event(client: TestClient, text: str) -> None:
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while not any(text in event["message"] for event in client.get("/api/v1/events").json()):
        assert time.monotonic() < deadline_s, f"no event saying {text!r}"
        time.sleep(POLL_S)


def test_a_profile_is_made_of_presets_switched_to_and_kept_for_the_next_robot_up(client: TestClient) -> None:
    assert client.post(ROBOT).status_code == 200
    at_up = client.get(SETTINGS).json()
    soft = _softened(at_up)
    assert client.patch(SETTINGS, json=soft).status_code == 200

    profile, arm_preset, gripper_preset = _soft_profile(client=client)
    assert (profile["name"], profile["controller"], profile["active"], profile["unfit"]) == (
        "soft",
        "joint",
        False,
        None,
    )
    assert arm_preset["name"] == "soft"
    assert arm_preset["arms"] == [
        {
            "variant": "openyam/v1",
            "role": "follower",
            "arm": None,
            "joints": [
                {"kp": joint["kp"], "kd": joint["kd"], "max_dps": max_dps}
                for joint, max_dps in zip(
                    soft["tuning"][0]["joints"], soft["tuning"][0]["speed"]["max_dps"], strict=True
                )
            ],
            "tcp_max_mps": 0.5,
        }
    ]
    assert (gripper_preset["name"], gripper_preset["gripper"], gripper_preset["fits"]) == (
        "gentle",
        "anvil-gripper/v1",
        True,
    )
    assert gripper_preset["assist"] == soft["tuning"][0]["gripper"]["assist"]
    listed = client.get(PROFILES).json()
    assert (listed["arm_presets"][0]["profiles"], listed["gripper_presets"][0]["profiles"]) == (
        [profile["id"]],
        [profile["id"]],
    )
    body = {"name": "soft", "controller": "joint", "arm_preset": arm_preset["id"]}
    refused = client.post(PROFILES, json=body)
    assert refused.status_code == 422, refused.text
    assert "soft is taken" in refused.json()["message"]

    # A retune by hand leaves the controller on no profile; a switch brings the profile's gains back.
    assert client.post(f"{SETTINGS}/reset").json() == at_up
    applied = client.post(f"{PROFILES}/{profile['id']}/apply")
    assert applied.status_code == 200, applied.text
    assert applied.json() == {**profile, "active": True}
    assert client.get(SETTINGS).json() == soft

    # The next robot up starts the controller on the profile; a reset goes back to the workcell's own tuning.
    _restart(client=client)
    assert client.get(SETTINGS).json() == soft
    assert client.get(PROFILES).json()["profiles"][0]["active"] is True
    assert client.post(f"{SETTINGS}/reset").json() == at_up
    assert client.get(PROFILES).json()["profiles"][0]["active"] is False

    # Switched to with the robot down, the profile is kept for the next robot up to start on.
    assert client.request("DELETE", ROBOT, json={"dehome": False}).status_code == 202
    wait_for_phase(client=client, phase="down")
    assert client.post(f"{PROFILES}/{profile['id']}/apply").json() == {**profile, "active": True}
    assert client.post(ROBOT).status_code == 200
    assert client.get(SETTINGS).json() == soft
    assert client.post(f"{SETTINGS}/reset").json() == at_up

    # A preset a profile is made of stays until the profile goes, which leaves its presets.
    refused = client.delete(f"{PRESETS}/{gripper_preset['id']}")
    assert refused.status_code == 422, refused.text
    assert "in the soft profile" in refused.json()["message"]
    assert client.delete(f"{PROFILES}/{profile['id']}").status_code == 204
    kept = client.get(PROFILES).json()
    assert (kept["profiles"], len(kept["arm_presets"]), len(kept["gripper_presets"])) == ([], 1, 1)
    assert client.delete(f"{ARM_PRESETS}/{arm_preset['id']}").status_code == 204
    assert client.get(PROFILES).json()["arm_presets"] == []
    assert client.post(f"{PROFILES}/{profile['id']}/apply").json()["code"] == "not_found"


def test_a_profile_is_judged_against_the_robots_arms(client: TestClient) -> None:
    assert client.post(ROBOT).status_code == 200
    profile, _, _ = _soft_profile(client=client)
    assert client.post(f"{PROFILES}/{profile['id']}/apply").status_code == 200
    assert client.request("DELETE", ROBOT, json={"dehome": False}).status_code == 202
    wait_for_phase(client=client, phase="down")

    anvil.workcell.WorkcellConfig.presets()["OPENARM_V2_BIMANUAL"].save(path=config.WORKCELL_PATH)
    [judged] = client.get(PROFILES).json()["profiles"]
    assert "follower openarm/v2" in judged["unfit"], judged
    assert client.post(ROBOT).status_code == 200
    _wait_for_event(client=client, text="its soft profile no longer fits")
    assert client.get(PROFILES).json()["profiles"][0]["active"] is False, "forgotten, so it is not applied again"
    refused = client.post(f"{PROFILES}/{profile['id']}/apply")
    assert refused.status_code == 422, refused.text
    assert refused.json()["code"] == "profile_doesnt_fit"

    # Two arms tuned apart are presets holding the second's own, and each is switched back to its own.
    at_up = client.get(SETTINGS).json()
    apart = copy.deepcopy(at_up)
    apart["tuning"][1]["joints"][0]["kp"] = apart["tuning"][1]["joints"][0]["kp"] / 2
    apart["tuning"][1]["gripper"]["assist"]["max_torque_nm"] = 0.5
    assert client.patch(SETTINGS, json=apart).status_code == 200
    lopsided = client.post(ARM_PRESETS, json={"name": "lopsided", "controller": "joint"}).json()
    assert [(gains["role"], gains["arm"]) for gains in lopsided["arms"]] == [("follower", None), ("follower", "right")]
    lopsided_grip = client.post(PRESETS, json={"name": "lopsided", "controller": "joint"}).json()
    assert list(lopsided_grip["arms"]) == ["right"]
    parts = {"arm_preset": lopsided["id"], "gripper_preset": lopsided_grip["id"]}
    made = client.post(PROFILES, json={"name": "lopsided", "controller": "joint", **parts})
    assert made.status_code == 200, made.text
    lopsided_profile = made.json()
    assert client.post(f"{SETTINGS}/reset").json() == at_up
    assert client.post(f"{PROFILES}/{lopsided_profile['id']}/apply").status_code == 200
    assert client.get(SETTINGS).json() == apart

    # The profile a controller is on keeps its preset when changed to one that does not fit.
    refused = client.patch(f"{PROFILES}/{lopsided_profile['id']}", json={"arm_preset": profile["arm_preset"]})
    assert (refused.status_code, refused.json()["code"]) == (422, "profile_doesnt_fit"), refused.text
    [kept] = [one for one in client.get(PROFILES).json()["profiles"] if one["id"] == lopsided_profile["id"]]
    assert (kept["arm_preset"], kept["active"]) == (lopsided["id"], True)


def test_a_headset_button_switches_profiles_on_the_requests_path(client: TestClient) -> None:
    assert client.post(ROBOT).status_code == 200
    at_up = client.get(SETTINGS).json()
    soft = _softened(at_up)
    assert client.patch(SETTINGS, json=soft).status_code == 200
    profile, _, _ = _soft_profile(client=client)
    assert client.post(f"{SETTINGS}/reset").json() == at_up

    app.robot.requests.put(f"switch_profile:{profile['id']}")
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while client.get(SETTINGS).json() != soft:
        assert time.monotonic() < deadline_s, "the button never switched the profile"
        time.sleep(POLL_S)
    app.robot.requests.put("switch_profile:999")
    _wait_for_event(client=client, text="no tuning profile 999")


def test_a_preset_for_a_controller_the_robot_does_not_hold_does_not_fit_it() -> None:
    workcell = anvil.workcell.WorkcellConfig.presets()["OPENARM_V2_BIMANUAL"]
    preset = config.ArmPreset(id=1, name="lf", controller="leader_follower", arms=[])
    reason = tuning.unfit(preset=preset, workcell=workcell, controllers=held_controllers(robot_config=workcell.robot))
    assert reason is not None
    assert "no leader_follower controller" in reason
