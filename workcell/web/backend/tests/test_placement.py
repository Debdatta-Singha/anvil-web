"""Moving the saved workcell's unit and swapping its fingers from the page, and the robot exported as it then stands."""

import io
import re
import zipfile

from fastapi.testclient import TestClient

PLACEMENT = "/api/v1/workcell/placement"


def test_moving_and_tilting_a_unit_and_swapping_fingers_is_saved_into_the_urdf_and_the_export_carries_every_mesh(
    client: TestClient,
) -> None:
    before = client.get(PLACEMENT).json()
    [mount] = before["mounts"]
    [arm] = before["fingers"]
    assert arm["fingers"] in arm["sets"], arm
    other = next(name for name in arm["sets"] if name != arm["fingers"])
    moved = {"prefix": mount["prefix"], "xyz_m": [0.1, -0.2, 1.0], "yaw_rad": 1.5, "roll_rad": 3.0, "pitch_rad": 0.0}
    after = client.patch(PLACEMENT, json={"mounts": [moved], "fingers": {arm["arm"]: other}}).json()
    assert after["mounts"][0] == {**moved, "joint": mount["joint"]}
    assert after["fingers"][0]["fingers"] == other
    turned = client.patch(PLACEMENT, json={"mounts": [{"prefix": mount["prefix"], "yaw_rad": 1.5}]}).json()
    assert turned["mounts"][0] == after["mounts"][0], "what a mount change leaves out stays"

    urdf = client.get("/api/v1/workcell/urdf").text
    assert re.search(rf'<joint name="{mount["joint"]}" type="fixed">\s*<origin xyz="0.1 -0.2 1" rpy="3 0 1.5"', urdf)
    assert f"/fingers/{other}/" in urdf

    refused = client.patch(PLACEMENT, json={"fingers": {arm["arm"]: "nothing"}})
    assert refused.status_code == 422
    assert other in refused.json()["message"]

    exported = client.get("/api/v1/workcell/export")
    assert exported.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(exported.content)) as zipped:
        names = set(zipped.namelist())
        assert zipped.read("anvil-workcell/robot.urdf").decode() == urdf
    named = {f"anvil-workcell/{filename}" for filename in re.findall(r'filename="([^"]+)"', urdf)}
    assert named == names - {"anvil-workcell/robot.urdf"}


def test_an_arm_carrying_an_external_gripper_has_no_fingers_to_list_or_swap(client: TestClient) -> None:
    workcell = client.get("/api/v1/workcell").json()
    [arm] = workcell["robot"]["arms"]
    arm["description"]["gripper"] = {"external": {"can_ids": [0x30]}}
    client.put("/api/v1/workcell", json=workcell).raise_for_status()
    assert client.get(PLACEMENT).json()["fingers"] == []
    refused = client.patch(PLACEMENT, json={"fingers": {arm["name"]: "fine_tip"}})
    assert refused.status_code == 422
    assert "external gripper" in refused.json()["message"]
