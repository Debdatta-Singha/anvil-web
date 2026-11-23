"""One motor's details over a bus that is a stand-in: there is no CAN here, and the reads are the library's, tested in
Rust. What is held here is the backend's part: read while the robot is down, kept for while it is up, the live
registers left out."""

from typing import Any, Self

import pytest
from conftest import ROBOT, wait_for_phase
from fastapi.testclient import TestClient

MOTORS = "/api/v1/motors"


class _FakeBus:
    reads = 0

    def __init__(self, interface: str) -> None:
        self.interface = interface

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        pass

    def versions(self, motor: object) -> dict[str, str]:  # noqa: ARG002  as the SDK's
        return {"software": "5017", "sub": "81", "hardware": "300V"}

    def identity(self, motor: object) -> dict[str, Any]:  # noqa: ARG002  as the SDK's
        return {"outcome": "stock_firmware"}

    def registers(self, motor: object) -> list[dict[str, Any]]:  # noqa: ARG002  as the SDK's
        _FakeBus.reads += 1
        return [
            {"name": "position_limit", "wire_name": "PMAX", "writable": True, "value": {"ok": 12.5}},
            {"name": "output_shaft_position", "wire_name": "XOUT", "writable": False, "value": {"ok": 0.3}},
        ]


@pytest.fixture
def bus(monkeypatch: pytest.MonkeyPatch) -> None:
    from anvil_web import motors  # noqa: PLC0415  imported once the test home is in place

    _FakeBus.reads = 0
    monkeypatch.setattr(motors, "DamiaoBus", _FakeBus)


def _url(client: TestClient, joint: str) -> str:
    arm = client.get("/api/v1/workcell").json()["robot"]["arms"][0]["name"]
    return f"{MOTORS}/{arm}/{joint}"


@pytest.mark.usefixtures("bus")
def test_a_motor_read_while_down_is_kept_for_while_the_robot_is_up(client: TestClient) -> None:
    """Down, the bus is read and the shaft's position left out; up, that reading is what comes back, and a motor never
    read says to bring the robot down. The bus is the fake's, read with the sim chosen, and the robot the sim's."""
    read = client.get(_url(client=client, joint="joint_1"))
    assert read.status_code == 200, read.text
    assert read.json()["kept"] is False
    assert [register["wire_name"] for register in read.json()["registers"]] == ["PMAX"]

    assert client.post(ROBOT).status_code == 200
    wait_for_phase(client=client, phase="up")
    kept = client.get(_url(client=client, joint="joint_1"))
    assert kept.status_code == 200, kept.text
    assert kept.json()["kept"] is True
    assert kept.json()["read_at"] == read.json()["read_at"]
    assert _FakeBus.reads == 1

    unread = client.get(_url(client=client, joint="joint_2"))
    assert (unread.status_code, unread.json()["code"]) == (409, "robot_up")
