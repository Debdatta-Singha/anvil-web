"""A drive reporting a fault, as the robot's status says it: the robot stays up and names the joint. The sim's drives
never fault, so the snapshot here is a stand-in carrying what a real one reads."""

from types import SimpleNamespace

import pytest

from anvil_web import robot as robot_module
from anvil_web.models import Phase

SNAPSHOT = SimpleNamespace(
    active="joint",
    rate_hz=500,
    achieved_hz=500.0,
    guards_fired_since_activation=0,
    timing=SimpleNamespace(late_us=0, total_us=0),
    most_late=SimpleNamespace(late_us=0),
    status_names=["Enabled", "CommunicationLoss", "Overcurrent"],
    status_faults=[False, True, True],
)


def test_each_faulted_drive_is_named_by_its_arm_and_joint(monkeypatch: pytest.MonkeyPatch) -> None:
    robot = robot_module.Robot(recording=None, live=None, hub=None, headset=None)
    robot.phase = Phase.UP
    robot.joints = [("left", "joint_1"), ("left", "joint_2"), ("left", "gripper")]
    monkeypatch.setattr(robot, "snapshot", lambda: SNAPSHOT)
    status = robot.status()
    assert status.phase == Phase.UP
    assert [(fault.actuator, fault.arm, fault.joint, fault.status) for fault in status.faults] == [
        (1, "left", "joint_2", "CommunicationLoss"),
        (2, "left", "gripper", "Overcurrent"),
    ]


def test_a_drive_that_stops_answering_is_named_by_the_failed_robot(monkeypatch: pytest.MonkeyPatch) -> None:
    """The loop faults on the tick a drive drops out and reads nothing true after, so that tick is what a failed robot
    shows: without it the page never learns which drive to draw red."""
    robot = robot_module.Robot(recording=None, live=None, hub=SimpleNamespace(event=lambda **_: None), headset=None)
    robot.phase = Phase.UP
    robot.joints = [("left", "joint_1"), ("left", "joint_2"), ("left", "gripper")]

    def latest() -> None:
        message = "follower_l gripper reads CommunicationLoss"
        raise robot_module.anvil.control.HwFaultError(message)

    robot.runtime = SimpleNamespace(latest=latest, fault_snapshot=lambda: SNAPSHOT)
    monkeypatch.setattr(robot_module, "track", lambda **_: None)
    assert robot.snapshot() is SNAPSHOT
    assert robot.phase == Phase.FAILED
    assert [fault.joint for fault in robot.status().faults] == ["joint_2", "gripper"]
