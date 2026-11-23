"""The burn-in over HTTP, in the sim: it goes from rest to the poses it was asked for and straight back, a pause brakes
to rest and holds and a resume finishes the pose, a joint off target is said and the run goes on unless the run was
asked to freeze on it, and every robot gets its sequence or a refusal that says why."""

import math
import threading
import time
from pathlib import Path

import anvil.workcell
import pytest
from conftest import HOMING_TIMEOUT_S, POLL_S, PRESET, ROBOT, wait_for_phase
from fastapi.testclient import TestClient

from anvil_web import app, burn_in
from anvil_web.models import ApiError

BURN_IN = "/api/v1/burn-in"
# The fastest a run goes, so a test is seconds; slow enough that the J1 swing to -225° outlasts a pause pressed a second
# in.
JOINT_SPEED_DPS = 60.0
# The pose from neutral to J1 at -225° on a yam at a table, and the last of its 27.
LONG_POSE = 1
LAST_POSE = 26
# A braked joint's commanded velocity.
REST_RADPS = 1e-3
# Where the way back leaves a joint against rest.
REST_TOLERANCE_RAD = 0.01

# What each yam mount keeps the arms out of, in the robot's root frame: the table top and the frame's crossbar 10 mm
# under the root, 2 mm under the base plates, and the pole standing between two yams, 2 cm of margin drawn in and
# taller than they reach.
TABLE = anvil.workcell.KeepOutBox(name="table", center_m=(0.0, 0.0, -0.26), size_m=(4.0, 4.0, 0.5))
CROSSBAR = anvil.workcell.KeepOutBox(name="crossbar", center_m=(0.0, 0.0, -0.06), size_m=(0.14, 0.84, 0.1))
POLE = anvil.workcell.KeepOutBox(name="pole", center_m=(0.0, 0.0, 0.5), size_m=(0.2, 0.2, 3.0))
KEEP_OUTS = {
    ("OPENARM_V1_BIMANUAL", None): (),
    ("OPENARM_V2_BIMANUAL", None): (),
    **{
        (f"OPENYAM_{version}_{arms}", mount): keep_outs
        for version in ("V1", "V2")
        for arms, mount, keep_outs in (
            ("SINGLE", "table", (TABLE,)),
            ("SINGLE", "stand", ()),
            ("BIMANUAL", "table", (TABLE, POLE)),
            ("BIMANUAL", "stand", (CROSSBAR, POLE)),
        )
    },
}
# Samples along each straight line in joint space a run moves the arms along, and the points along each leg the way
# back to rest is checked from.
SAMPLES_PER_LINE = 8
EXITS_PER_LEG = 2


def started(client: TestClient, **start: object) -> None:
    """The robot up in the sim, not homed, and a burn-in started on it."""
    assert client.post(ROBOT).status_code == 200
    reply = client.post(BURN_IN, json={"joint_speed_dps": JOINT_SPEED_DPS, **start})
    assert reply.status_code == 202, reply.text


def status_when(client: TestClient, done: object, timeout_s: float = HOMING_TIMEOUT_S) -> dict:
    deadline_s = time.monotonic() + timeout_s
    while not done(status := client.get(BURN_IN).json()):
        assert time.monotonic() < deadline_s, f"timed out: {status['lines'][-5:]}"
        time.sleep(POLL_S)
    return status


def wire_radps() -> list[float]:
    return [motor_cmd.velocity for motor_cmd in app.robot.runtime.latest().robot_command.actuators]


def test_a_short_run_plays_its_cycle_says_each_joint_off_target_once_a_pose_and_returns_to_rest(
    client: TestClient,
) -> None:
    # A limit no moving arm tracks inside, so every leg trips it and the run goes on regardless.
    started(client=client, start_pose=LAST_POSE - 2, cycles=1, max_error_deg=0.01)
    assert client.get(ROBOT).json()["phase"] == "burning_in"
    status = status_when(client=client, done=lambda status: not status["running"])
    assert status["error"] is None, status["lines"]
    poses = [line.split("  ", 1)[1].split(" · ")[0] for line in status["lines"] if "  pose " in line]
    assert poses == [f"pose {pose + 1} of {LAST_POSE + 1} cycle 1" for pose in range(LAST_POSE - 2, LAST_POSE + 1)]
    assert status["poses_done"] == 3
    assert any(line.endswith("1 cycles done") for line in status["lines"])
    off = [line for line in status["lines"] if "OFF TARGET at" in line]
    assert off
    # Once per actuator per pose, however many polls it stays off.
    said = [(line.split(" · ")[0], line.split(" · ")[1].split(" Enabled")[0]) for line in off]
    assert len(said) == len(set(said)), said
    assert status["first_fault"].startswith(f"pose {LAST_POSE - 1} of {LAST_POSE + 1} cycle 1 · follower ")
    assert {actuator["name"] for actuator in status["actuators"]} >= {"follower joint_1", "follower gripper"}
    robot = wait_for_phase(client=client, phase="up")
    assert not robot["homed"]
    # The way back ran: the arms rest where a homing starts.
    runtime, robot_config = app.robot.runtime, app.robot.robot_config
    rest = robot_config.home_trajectory(from_q=runtime.latest().q).points[0].q
    for arm in robot_config.arms:
        for actuator in arm.chain_actuators:
            assert runtime.latest().robot_command.actuators[actuator].position == pytest.approx(
                rest[actuator], abs=REST_TOLERANCE_RAD
            )


def test_a_pause_brakes_and_holds_a_resume_goes_on_and_a_stop_goes_back_to_rest(client: TestClient) -> None:
    started(client=client, start_pose=LONG_POSE)
    # A second from the first pose sent, which waits on the gains slewing in first.
    status_when(client=client, done=lambda status: status["pose"] is not None)
    time.sleep(1.0)
    assert max(abs(qd) for qd in wire_radps()) > 0.5, "the pose should be at speed a second in"
    assert client.post(f"{BURN_IN}/pause").status_code == 202
    status = status_when(client=client, done=lambda status: status["lines"][-1].split("  ", 1)[1].startswith("holding"))
    assert status["mode"] == "paused"
    assert max(abs(qd) for qd in wire_radps()) < REST_RADPS
    # Held: the paused time does not count as running, and a second pause is refused.
    run_s = status["run_s"]
    time.sleep(0.5)
    assert client.get(BURN_IN).json()["run_s"] == pytest.approx(run_s, abs=0.05)
    assert client.post(f"{BURN_IN}/pause").json()["code"] == "burn_in_paused"
    assert client.post(f"{BURN_IN}/resume").status_code == 202
    status_when(client=client, done=lambda status: status["pose"] == LONG_POSE + 1, timeout_s=10.0)
    # Deactivate is refused while a burn-in holds the robot; stopping it is the way out.
    assert client.request("DELETE", ROBOT, json={"dehome": False}).json()["code"] == "busy"
    assert client.delete(BURN_IN).status_code == 202
    status = status_when(client=client, done=lambda status: not status["running"])
    assert status["lines"][-2].endswith("at rest")
    assert " ended after " in status["lines"][-1], "the run's account comes last"
    wait_for_phase(client=client, phase="up")


def test_a_joint_off_its_target_freezes_the_run_where_the_arm_is_and_resume_goes_on(client: TestClient) -> None:
    # A limit no moving arm tracks inside, so the way in from rest trips it.
    started(client=client, start_pose=LONG_POSE, max_error_deg=0.01, freeze_on_error=True)
    status = status_when(client=client, done=lambda status: status["mode"] == "frozen", timeout_s=5.0)
    assert status["freezes"] == 1
    assert status["first_fault"].startswith(f"pose {LONG_POSE + 1} of {LAST_POSE + 1} cycle 1 · follower ")
    assert any("FROZEN at" in line for line in status["lines"])
    status_when(client=client, done=lambda status: status["lines"][-1].split("  ", 1)[1].startswith("holding"))
    assert max(abs(qd) for qd in wire_radps()) < REST_RADPS
    assert client.post(f"{BURN_IN}/resume").status_code == 202
    status_when(client=client, done=lambda status: status["freezes"] == 2, timeout_s=5.0)
    assert client.delete(BURN_IN).status_code == 202
    status_when(client=client, done=lambda status: not status["running"])


def test_an_estop_before_the_run_begins_ends_the_burn_in(client: TestClient) -> None:
    """Frozen on the dehome a burn-in starts with, the run never began: it is over, not left running for good."""
    assert client.post(ROBOT).status_code == 200
    assert client.post(f"{ROBOT}/home").status_code == 202
    wait_for_phase(client=client, phase="up")
    assert client.post(BURN_IN, json={"joint_speed_dps": JOINT_SPEED_DPS}).status_code == 202
    time.sleep(0.3)
    assert client.post(f"{ROBOT}/estop").json()["phase"] == "estopped"
    status = status_when(client=client, done=lambda status: not status["running"], timeout_s=5.0)
    assert status["error"].startswith("E-stop"), status["error"]


def test_a_burn_in_needs_the_robot_up(client: TestClient) -> None:
    assert client.post(BURN_IN, json={}).json()["code"] == "no_robot"
    assert client.get(BURN_IN).json()["mounts"] == ["table", "stand"]


def test_new_faults_are_the_drives_down_then_the_joints_off_target_not_yet_said() -> None:
    enabled = ["Enabled"] * 4
    quiet = burn_in.new_faults(
        status_names=enabled, q_error_rad=[0.0, 0.1, -0.1, 0.0], max_error_rad=[0.2] * 4, down=set(), over=set()
    )
    assert quiet == []
    faults = burn_in.new_faults(
        status_names=["Enabled", "Enabled", "CommunicationLoss", "Overcurrent"],
        q_error_rad=[0.5, 0.0, 0.0, 0.0],
        max_error_rad=[0.2] * 4,
        down=set(),
        over=set(),
    )
    assert faults == [
        burn_in.Fault(actuator=2, status="CommunicationLoss", error_rad=0.0),
        burn_in.Fault(actuator=3, status="Overcurrent", error_rad=0.0),
        burn_in.Fault(actuator=0, status="Enabled", error_rad=0.5),
    ]
    # A drive that is down is said as down, not again as off target, and nothing said already is said twice.
    again = burn_in.new_faults(
        status_names=["Enabled", "Enabled", "CommunicationLoss", "Enabled"],
        q_error_rad=[0.5, -0.3, 0.9, 0.0],
        max_error_rad=[0.2] * 4,
        down={2},
        over={0},
    )
    assert again == [burn_in.Fault(actuator=1, status="Enabled", error_rad=-0.3)]


@pytest.mark.parametrize(
    ("preset", "mount", "name"),
    [
        ("OPENYAM_V1_BIMANUAL", None, "two yams at a table"),
        ("OPENYAM_V1_SINGLE", None, "a yam at a table"),
        ("OPENYAM_V1_BIMANUAL", "stand", "two yams on a stand"),
        ("OPENARM_V2_BIMANUAL", None, "openarm v2"),
    ],
)
def test_the_robot_and_the_mount_pick_the_sequence(preset: str, mount: str | None, name: str) -> None:
    robot_config = anvil.workcell.WorkcellConfig.presets()[preset].robot
    sequence = burn_in.sequence_for(robot_config=robot_config, mount=mount)
    assert sequence.name == name
    # Every one fits its robot and stays inside the limits its descriptions state.
    assert len(burn_in.pose_targets(sequence=sequence, robot_config=robot_config)) == len(sequence.poses_deg)


@pytest.mark.parametrize(
    ("preset", "mount", "said"),
    [
        ("OPENARM_V1_BIMANUAL", "table", "the mount is for a yam"),
        ("OPENYAM_V1_LEADER_FOLLOWER", None, "burn-in runs on follower arms only"),
    ],
)
def test_a_robot_or_mount_with_no_sequence_is_refused(preset: str, mount: str | None, said: str) -> None:
    with pytest.raises(ApiError, match=said):
        burn_in.sequence_for(robot_config=anvil.workcell.WorkcellConfig.presets()[preset].robot, mount=mount)


def test_a_sequence_past_an_arms_limits_is_refused_before_anything_moves() -> None:
    robot_config = anvil.workcell.WorkcellConfig.presets()["OPENYAM_V1_SINGLE"].robot
    past = burn_in.Sequence(name="past", poses_deg=[((999, 57.3, 68.8, 0, 0, 0),)], opens_on=(1,))
    with pytest.raises(ApiError, match=r"past pose 0 asks follower joint_1 for 999°, outside its \["):
        burn_in.pose_targets(sequence=past, robot_config=robot_config)


def _clashes(clearance: anvil.workcell.Clearance, q: list[float], keep_outs: tuple) -> list[str]:
    """What the robot at `q` touches that it may not: itself, or a keep-out with a link other than a base plate."""
    found = []
    if (pair := clearance.nearest(q=q)) is not None and pair.distance_m <= 0.0:
        found.append(f"{pair.link_a} ~ {pair.link_b}")
    for keep_out in keep_outs:
        near = clearance.nearest_to(q=q, keep_out=keep_out)
        if near is not None and near.distance_m <= 0.0 and not near.link.endswith("base_link"):
            found.append(f"{near.link} ~ {keep_out.name}")
    return found


def _first_clash(
    clearance: anvil.workcell.Clearance, from_q: list[float], to_q: list[float], keep_outs: tuple
) -> str | None:
    """The first clash along the straight line in joint space from `from_q` to `to_q`, if there is one."""
    for step in range(SAMPLES_PER_LINE + 1):
        fraction = step / SAMPLES_PER_LINE
        q = [a + (b - a) * fraction for a, b in zip(from_q, to_q, strict=True)]
        if found := _clashes(clearance=clearance, q=q, keep_outs=keep_outs):
            return f"{fraction:.2f} of the way: {', '.join(found)}"
    return None


@pytest.mark.parametrize(("preset", "mount"), list(KEEP_OUTS), ids=str)
def test_every_way_a_burn_in_moves_the_arms_is_clear_of_the_robot_and_its_mount(preset: str, mount: str | None) -> None:
    """Kinematic: a pose is one trajectory to rest, a straight line in joint space, so each is sampled along it: the leg
    from one pose to the next, the way in from rest to any start pose, and the way out from along any leg straight back
    to rest. Not the way a run lags behind those lines at speed, which the joint speed's ceiling bounds."""
    robot_config = anvil.workcell.WorkcellConfig.presets()[preset].robot
    sequence = burn_in.sequence_for(robot_config=robot_config, mount=mount)
    clearance = anvil.workcell.Clearance(robot=robot_config)
    keep_outs = KEEP_OUTS[preset, mount]
    poses = burn_in.pose_targets(sequence=sequence, robot_config=robot_config)
    rest = [0.0] * robot_config.num_actuators
    lines = [(rest, pose, f"rest to pose {index}") for index, pose in enumerate(poses)]
    for index, pose in enumerate(poses):
        after = poses[(index + 1) % len(poses)]
        lines.append((pose, after, f"pose {index} to the next"))
        for exit_index in range(1, EXITS_PER_LEG + 1):
            fraction = exit_index / (EXITS_PER_LEG + 1)
            stopped = [a + (b - a) * fraction for a, b in zip(pose, after, strict=True)]
            lines.append((stopped, rest, f"back to rest from {fraction:.2f} of pose {index} to the next"))
    clashes = [
        f"{label}, {clash}"
        for from_q, to_q, label in lines
        if (clash := _first_clash(clearance=clearance, from_q=from_q, to_q=to_q, keep_outs=keep_outs))
    ]
    assert not clashes, "\n".join(clashes)


def test_the_clearance_check_sees_a_reach_below_the_table_and_across_the_pole() -> None:
    """What the keep-outs are there to catch: a yam at a table reaching below it, two on a stand reaching inward."""
    single = anvil.workcell.WorkcellConfig.presets()["OPENYAM_V1_SINGLE"].robot
    below = [math.radians(deg) for deg in (0, 180, 90, 0, 0, 0)] + [0.0] * (single.num_actuators - 6)
    assert _clashes(clearance=anvil.workcell.Clearance(robot=single), q=below, keep_outs=(TABLE,))
    pair = anvil.workcell.WorkcellConfig.presets()["OPENYAM_V1_BIMANUAL"].robot
    inward = burn_in.Sequence(
        name="inward", poses_deg=[((-90, 180, 90, 0, 0, 0), (90, 180, 90, 0, 0, 0))], opens_on=(1, 1)
    )
    (q,) = burn_in.pose_targets(sequence=inward, robot_config=pair)
    assert _clashes(clearance=anvil.workcell.Clearance(robot=pair), q=q, keep_outs=(POLE,))
    presets = anvil.workcell.WorkcellConfig.presets()
    picked = {burn_in.sequence_for(robot_config=presets[preset].robot, mount=mount).name for preset, mount in KEEP_OUTS}
    assert picked == {sequence.name for sequence in burn_in.SEQUENCES.values()}, "every sequence is checked"


def test_the_grippers_cycle_every_pose_the_openarm_hands_in_opposite_phase() -> None:
    robot_config = anvil.workcell.WorkcellConfig.presets()["OPENARM_V1_BIMANUAL"].robot
    sequence = burn_in.sequence_for(robot_config=robot_config, mount=None)
    targets = burn_in.pose_targets(sequence=sequence, robot_config=robot_config)
    left, right = robot_config.arms
    gripper_map = left.description.gripper_map
    assert targets[0][left.gripper_actuator] == gripper_map.closed_rad
    assert targets[0][right.gripper_actuator] == gripper_map.open_rad
    assert targets[1][left.gripper_actuator] == gripper_map.open_rad
    assert targets[1][right.gripper_actuator] == gripper_map.closed_rad


def test_shutting_down_stops_a_running_burn_in_and_brings_the_robot_down(tmp_path: Path) -> None:
    """A `systemctl restart` mid-run: the burn-in holds the robot until it is stopped, so the shutdown stops it, or it
    would wait on the robot forever."""
    from anvil_web import config  # noqa: PLC0415  as conftest does, once the test's home is in place

    anvil.workcell.WorkcellConfig.presets()[PRESET].save(path=config.WORKCELL_PATH)
    config.update_preferences(change=lambda _: config.Preferences(episodes_root=tmp_path / "episodes", sim=True))
    finished = threading.Event()

    def run_app() -> None:
        with TestClient(app=app.app) as client:
            started(client=client, start_pose=LONG_POSE)
            status_when(client=client, done=lambda status: status["pose"] is not None)
        finished.set()

    threading.Thread(target=run_app, daemon=True).start()
    assert finished.wait(timeout=HOMING_TIMEOUT_S), "the shutdown is still waiting on the burn-in"
    assert app.robot.phase == "down"
    assert not app.burn_ins.running
