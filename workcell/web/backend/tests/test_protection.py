"""Motor protection over HTTP, in the sim: what the robot does as a motor goes over a level, and how its limits are
kept."""

import json
import time

import anvil.control
import pytest
from conftest import HOMING_TIMEOUT_S, POLL_S, ROBOT, off_target, wait_for_phase
from fastapi.testclient import TestClient

from anvil_web import app, config

DRIVER = "/api/v1/driver"
DRIVING = "/api/v1/driving"
PROTECTION = "/api/v1/protection"
# How near the park pose a park run leaves the arms: a v1 joint rests up to 0.03 rad short, held by its friction.
AT_REST_RAD = 0.035


class Heated:
    """Stands in for the SDK's motor watch, whose judging its own tests hold: actuator 0's windings at 81 C on a drive
    that cuts out at 100 C, over a level asking for `action`, and nothing over any while `action` is `None`. The sim's
    motors do not heat."""

    def __init__(self) -> None:
        self.action: anvil.control.ProtectionAction | None = None
        self.unwatched: list[anvil.control.UnwatchedMotor] = []
        # What the next look raises instead of answering, once.
        self.fails: Exception | None = None

    def look(self, snapshot: anvil.control.Snapshot) -> anvil.control.ProtectionStatus:  # noqa: ARG002  as the watch's
        if self.fails is not None:
            error, self.fails = self.fails, None
            raise error
        if self.action is None:
            return anvil.control.ProtectionStatus(action=None, hot=[], overloaded=[], unwatched=self.unwatched)
        hot = anvil.control.HotMotor(
            actuator=0,
            sensor=anvil.control.TemperatureSensor.WINDING,
            temp_c=81,
            trips_at_c=80.0,
            cutoff_c=100.0,
            action=self.action,
        )
        return anvil.control.ProtectionStatus(action=self.action, hot=[hot], overloaded=[], unwatched=self.unwatched)


@pytest.fixture
def heated(monkeypatch: pytest.MonkeyPatch) -> Heated:
    """The watch every robot brought up from here judges by."""
    watch = Heated()
    monkeypatch.setattr(anvil.control, "MotorWatch", lambda limits: watch)  # noqa: ARG005  as the watch's
    return watch


def protection_when(client: TestClient, action: str | None, phase: str) -> dict:
    """The robot's status once motor protection asks for `action` and the robot is in `phase`."""
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while ((status := client.get(ROBOT).json())["protection"]["action"], status["phase"]) != (action, phase):
        assert time.monotonic() < deadline_s, f"not {action} and {phase}: {status}"
        time.sleep(POLL_S)
    return status


def test_a_motor_over_a_park_level_takes_the_arms_from_what_drives_them_and_parks_them_until_it_cools(
    client: TestClient, heated: Heated
) -> None:
    assert client.post(ROBOT).status_code == 200
    assert client.post(f"{ROBOT}/home").status_code == 202
    wait_for_phase(client=client, phase="up")
    assert client.put(DRIVER, json={"name": "float"}).status_code == 200
    assert client.put(DRIVING, json={"by": "policy"}).is_success

    # A look that raises is said and the next one still looks; a motor the watch cannot judge is said too, by joint.
    heated.unwatched = [anvil.control.UnwatchedMotor(actuator=0, why=anvil.control.Unwatched.WINDING_CUTOFF_UNKNOWN)]
    heated.fails = RuntimeError("the watch broke")
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while not (unwatched := client.get(ROBOT).json()["protection"]["unwatched"]):
        assert time.monotonic() < deadline_s, "the watch stopped looking after a look that raised"
        time.sleep(POLL_S)
    arm, joint = app.robot.joints[0]
    assert unwatched == [{"actuator": 0, "arm": arm, "joint": joint, "why": "winding_cutoff_unknown"}]
    said = [event["message"] for event in client.get("/api/v1/events").json() if event["kind"] == "fault"]
    assert any("could not look at the motors" in message and "the watch broke" in message for message in said), said
    assert any(f"no level protects {arm} {joint}: its drive has not said" in message for message in said), said
    heated.unwatched = []

    heated.action = anvil.control.ProtectionAction.PARK
    protection_when(client=client, action="park", phase="homing")
    parked = protection_when(client=client, action="park", phase="up")
    assert parked["homed"] is False
    assert client.get(DRIVER).json()["name"] is None, "the driver was detached"
    assert parked["policy"]["driving"] == "teleop", "and the arms taken from the policy"
    q = app.robot.snapshot().q
    park_q = app.robot.robot_config.dehome_trajectory(from_q=q).points[-1].q
    assert off_target(q=q, target_q=park_q, abs_rad=AT_REST_RAD, layout=app.robot.layout) == []
    [hot] = parked["protection"]["hot"]
    assert (hot["arm"], hot["sensor"], hot["temp_c"]) == (app.robot.joints[0][0], "winding", 81)
    assert "81 °C, within 20 °C of the 100 °C" in parked["protection"]["why"]

    # While the level holds, nothing new drives the arms.
    for refused in (
        client.post(f"{ROBOT}/home"),
        client.put(DRIVER, json={"name": "float"}),
        client.put(DRIVING, json={"by": "policy"}),
    ):
        assert (refused.status_code, refused.json()["code"]) == (409, "motor_protection"), refused.text
    heated.action = None
    protection_when(client=client, action=None, phase="up")
    assert client.post(f"{ROBOT}/home").status_code == 202
    wait_for_phase(client=client, phase="up")


def test_a_disable_level_parks_and_deactivates_the_robot_and_an_estopped_one_is_left_as_it_is(
    client: TestClient, heated: Heated
) -> None:
    assert client.post(ROBOT).status_code == 200
    assert client.post(f"{ROBOT}/home").status_code == 202
    wait_for_phase(client=client, phase="up")
    assert client.post(f"{ROBOT}/estop").status_code == 200
    heated.action = anvil.control.ProtectionAction.DISABLE
    protection_when(client=client, action="disable", phase="estopped")
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while not any("left as it is" in event["message"] for event in client.get("/api/v1/events").json()):
        assert time.monotonic() < deadline_s, "the watch never said it passed the e-stopped robot over"
        time.sleep(POLL_S)
    # Released, the arms stay where the operator froze them: nothing moves them unasked.
    assert client.post(f"{ROBOT}/release").json()["phase"] == "up"
    assert client.post(f"{ROBOT}/rehome").json()["code"] == "motor_protection"

    heated.action = None
    protection_when(client=client, action=None, phase="up")
    # Tripped during a run, it is carried out once the run rests, though the motor is back under the level by then.
    assert client.post(f"{ROBOT}/home").status_code == 202
    heated.action = anvil.control.ProtectionAction.DISABLE
    protection_when(client=client, action="disable", phase="homing")
    heated.action = None
    wait_for_phase(client=client, phase="down")


def test_a_motor_held_over_a_torque_level_freezes_the_arms_as_the_estop_does_until_released(client: TestClient) -> None:
    """The SDK's own watch over the sim, whose motors carry the arm: the shipped levels sit over a homing run's torques,
    and a level a hair over nothing trips on the arm's own weight."""
    assert client.post(ROBOT).status_code == 200
    assert client.post(f"{ROBOT}/home").status_code == 202
    assert wait_for_phase(client=client, phase="up")["protection"]["action"] is None

    # Under its own clearing band a level would never let go, so it has none.
    levels = [{"share": 0.01, "for_s": 0.3, "action": "hold"}]
    assert client.patch(PROTECTION, json={"torque": {"levels": levels, "clear_share": 0.0}}).status_code == 200
    held = protection_when(client=client, action="hold", phase="estopped")
    assert held["homed"] is True, "frozen where they are, not parked"
    overloaded = held["protection"]["overloaded"][0]
    assert abs(overloaded["tau_nm"]) >= overloaded["trips_at_nm"] == pytest.approx(0.01 * overloaded["full_scale_nm"])
    assert f"{overloaded['arm']} {overloaded['joint']} has pulled" in held["protection"]["why"]
    assert held["error"].startswith(f"E-stop, on motor protection: {held['protection']['why']}")

    # Released, the arms still carry their weight, so the level holds and nothing new drives them.
    assert client.post(f"{ROBOT}/release").json()["phase"] == "up"
    refused = client.put(DRIVER, json={"name": "float"})
    assert (refused.status_code, refused.json()["code"]) == (409, "motor_protection"), refused.text
    assert client.patch(PROTECTION, json={"torque": None}).status_code == 200
    protection_when(client=client, action=None, phase="up")
    assert client.put(DRIVER, json={"name": "float"}).status_code == 200


def test_the_protection_limits_are_patched_checked_by_the_sdk_and_kept_as_what_differs_from_the_shipped(
    client: TestClient,
) -> None:
    shipped = client.get(PROTECTION).json()
    assert shipped["limits"] == shipped["shipped"]
    levels = [{"below_cutoff_c": 12.5, "action": "hold"}]
    patched = client.patch(PROTECTION, json={"temperature": {"levels": levels}})
    assert patched.status_code == 200, patched.text
    assert patched.json()["limits"]["temperature"] == {
        "levels": levels,
        "clear_c": shipped["shipped"]["temperature"]["clear_c"],
    }
    kept = json.loads(config.PREFERENCES_PATH.read_text())["motor_protection"]
    assert kept == {"temperature": patched.json()["limits"]["temperature"]}

    refused = client.patch(PROTECTION, json={"temperature": {"levels": [{"below_cutoff_c": 0, "action": "park"}]}})
    assert (refused.status_code, refused.json()["code"]) == (422, "refused")
    assert "below_cutoff_c is 0" in refused.json()["message"]
    assert client.patch(PROTECTION, json={"temperature": None}).json()["limits"] == shipped["shipped"]
    assert "motor_protection" not in json.loads(config.PREFERENCES_PATH.read_text())
