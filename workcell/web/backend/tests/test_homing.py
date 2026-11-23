"""Teaching the saved workcell's homing run from where the arms stand, in the sim."""

import math

import pytest
from conftest import ROBOT, off_target, wait_for_phase
from fastapi.testclient import TestClient

from anvil_web import app

HOMING = "/api/v1/workcell/homing"
# How near the arms come to a taught row, radians: a v1 joint rests up to 0.03 rad short, held by its friction.
AT_ROW_RAD = 0.035


def test_a_park_pose_taught_where_the_arms_stand_is_where_the_robot_up_next_parks(client: TestClient) -> None:
    """Taught with the robot up, a row is saved and played from the next motion; waypoints go in and out between the
    park pose and the home pose, which stay; and the shipped run comes back."""
    shipped = client.get(HOMING).json()
    assert shipped["shipped"]
    assert client.put(f"{HOMING}/rows/0").json()["code"] == "no_robot"

    assert client.post(ROBOT).status_code == 200
    assert client.post(f"{ROBOT}/home").status_code == 202
    wait_for_phase(client=client, phase="up")
    home_q = app.robot.snapshot().q
    taught = client.put(f"{HOMING}/rows/0").json()
    assert not taught["shipped"]
    [park], [home] = taught["rows"][0]["arms"], taught["rows"][-1]["arms"]
    assert park["q_deg"] == pytest.approx(home["q_deg"], abs=math.degrees(AT_ROW_RAD)), (
        "the park pose is where the home pose is"
    )
    assert client.post(f"{ROBOT}/dehome").status_code == 202
    wait_for_phase(client=client, phase="up")
    assert not off_target(q=app.robot.snapshot().q, target_q=home_q, abs_rad=AT_ROW_RAD, layout=app.robot.layout)

    rows = len(taught["rows"])
    assert len(client.post(f"{HOMING}/rows/1").json()["rows"]) == rows + 1
    assert len(client.delete(f"{HOMING}/rows/1").json()["rows"]) == rows
    assert client.delete(f"{HOMING}/rows/0").status_code == 422
    assert client.post(f"{HOMING}/restore").json() == shipped
    assert client.request("DELETE", ROBOT, json={"dehome": False}).status_code == 202
    wait_for_phase(client=client, phase="down")
