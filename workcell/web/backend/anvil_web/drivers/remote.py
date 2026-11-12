"""The remote driver: a client off the box, a policy say, sends the chosen controller's command to `POST
/driver/command`.

Nothing runs here between commands. Each one goes to the loop as it arrives. `ee_pose` and `joint` are streamed: one
older than the controllers' staleness bound, 100 ms, has the arms hold where they are, so a client sends at 10 Hz or
faster. A `joint_trajectory` is sent once and played through, ending at rest.
"""

import queue
import threading
from enum import StrEnum
from typing import Any, Literal

import anvil.control
import anvil.kinematics
import anvil.workcell
from pydantic import BaseModel, Field

from anvil_web.headset import Headset
from anvil_web.models import ApiError, RobotStatus
from anvil_web.recorder import Recording

NAME = "remote"
TITLE = "Remote client"
# By the controller the client picks, the class it drives through.
CONTROLLERS = {
    "ee_pose": anvil.control.EePoseController,
    "joint": anvil.control.JointController,
    "joint_trajectory": anvil.control.JointTrajectoryController,
}


class RemoteController(StrEnum):
    """What a remote client commands: end-effector poses through IK, paced; joint positions, tracked as sent; or timed
    joint waypoints, played through."""

    EE_POSE = "ee_pose"
    JOINT = "joint"
    JOINT_TRAJECTORY = "joint_trajectory"


class Options(BaseModel, extra="forbid"):
    """`client` is who sends the commands, e.g. a policy and its checkpoint: every episode recorded while it drives
    says so, which tells its rollouts from an operator's demonstrations."""

    controller: RemoteController = RemoteController.EE_POSE
    client: str | None = None


class GripTarget(BaseModel, extra="forbid"):
    """One arm's gripper: how far open, in meters, and how fast to get there, 0 for its own pace."""

    opening_m: float
    speed_mps: float = 0.0


class JointTarget(BaseModel, extra="forbid"):
    """`joint`'s command: a position per actuator of the robot, as `GET /workcell/urdf/joints` orders them, an optional
    velocity per actuator, and one grip per arm in the workcell's arm order. A gripper's actuator in `q_rad` and
    `qd_radps` is not read: its arm's grip says where it goes."""

    controller: Literal["joint"] = "joint"
    q_rad: list[float]
    qd_radps: list[float] | None = None
    grips: list[GripTarget]


class Waypoint(BaseModel, extra="forbid"):
    """Where every actuator is `time_from_start_ns` after the trajectory starts, and how fast it passes, at rest if left
    out."""

    time_from_start_ns: int
    q_rad: list[float]
    qd_radps: list[float] | None = None


class TrajectoryTarget(BaseModel, extra="forbid"):
    """`joint_trajectory`'s command: waypoints in time order, at most as many as the controller holds, actuators as
    `joint`'s, the first after zero and the last at rest."""

    controller: Literal["joint_trajectory"] = "joint_trajectory"
    points: list[Waypoint] = Field(min_length=1, max_length=anvil.control.MAX_WAYPOINTS)


class ArmPoseTarget(BaseModel, extra="forbid"):
    """One arm's end-effector target in the world frame: `position_m` x y z, `orientation` a unit quaternion x y z w,
    and the gripper's opening. `hand_speed_mps` is how fast the target is moving, which the controller lets the links
    keep up with; `hold` stops the arm where it is."""

    position_m: list[float]
    orientation: list[float]
    grip_m: float
    hand_speed_mps: float = 0.0
    hold: bool = False


class EePoseTarget(BaseModel, extra="forbid"):
    """`ee_pose`'s command: one target per arm, in the workcell's arm order."""

    controller: Literal["ee_pose"] = "ee_pose"
    arms: list[ArmPoseTarget]


def fits(workcell: anvil.workcell.WorkcellConfig) -> list[str]:  # noqa: ARG001  any workcell takes commands
    return []


def preconditions(robot_status: RobotStatus) -> list[str]:
    """Homed, as the other drivers, so IK starts from a known pose."""
    return [] if robot_status.homed else ["the robot is not homed; POST /robot/home first"]


class Remote:
    """The active controller, fed whatever the client last sent."""

    def __init__(self, runtime: anvil.control.Runtime, controller: RemoteController) -> None:
        self._runtime = runtime
        self.controller = controller
        self.kind = CONTROLLERS[controller]
        self._lock = threading.Lock()
        self._paused = False
        self._detached = False
        self._commands = 0
        runtime.activate(controller=runtime.controller(kind=self.kind))

    def send(self, target: JointTarget | EePoseTarget | TrajectoryTarget) -> None:
        """Hands `target` to the loop, refused while paused or when it is not the attached controller's."""
        if target.controller != self.controller:
            message = (
                f"the remote driver drives {self.controller}; send its command, or attach it for {target.controller}"
            )
            raise ApiError(status_code=422, code="wrong_controller", message=message)
        ctrl_cmd = _command(target=target)
        with self._lock:
            if self._detached:
                message = 'the remote driver is detached; PUT /driver {"name": "remote"} to send again'
                raise ApiError(status_code=409, code="no_remote_driver", message=message)
            if self._paused:
                raise ApiError(
                    status_code=409, code="paused", message="the robot is moving on its own; send again after"
                )
            self._runtime.send_command(command=ctrl_cmd)
            self._commands += 1

    def detach(self) -> None:
        """Refuses every send from now, so one that read the driver before it was dropped cannot move the arms after
        whatever dropped it holds them."""
        with self._lock:
            self._detached = True
        self._runtime.activate(controller=self._runtime.controller(kind=anvil.control.JointController))

    def pause(self) -> None:
        with self._lock:
            self._paused = True

    def resume(self) -> None:
        with self._lock:
            self._paused = False

    def reset(self) -> None:
        """Nothing is kept between commands to reset."""

    def status(self) -> dict[str, Any]:
        with self._lock:
            return {"controller": self.controller, "commands": self._commands, "paused": self._paused}


def _command(
    target: JointTarget | EePoseTarget | TrajectoryTarget,
) -> anvil.control.JointCommand | anvil.control.EePoseCommand | anvil.control.JointTrajectoryCommand:
    """The SDK's command for `target`; its constructor refuses one the controller could not drive, naming why."""
    try:
        if isinstance(target, JointTarget):
            return anvil.control.JointCommand(
                q=target.q_rad,
                qd=target.qd_radps if target.qd_radps is not None else [0.0] * len(target.q_rad),
                grips=[
                    anvil.control.GripperCommand(opening_m=grip.opening_m, speed_mps=grip.speed_mps)
                    for grip in target.grips
                ],
            )
        if isinstance(target, TrajectoryTarget):
            points = [
                anvil.control.Waypoint(
                    time_from_start_s=point.time_from_start_ns / 1e9, q=point.q_rad, qd=point.qd_radps
                )
                for point in target.points
            ]
            return anvil.control.JointTrajectoryCommand(num_actuators=len(target.points[0].q_rad), points=points)
        return anvil.control.EePoseCommand(
            targets=[
                anvil.control.ArmTarget(
                    pose=anvil.kinematics.Pose(position=arm.position_m, orientation=arm.orientation),
                    grip_m=arm.grip_m,
                    hand_speed_mps=arm.hand_speed_mps,
                    hold=arm.hold,
                )
                for arm in target.arms
            ]
        )
    except (ValueError, RuntimeError) as refused:
        raise ApiError(status_code=422, code="refused", message=str(refused)) from refused


def attach(  # noqa: PLR0913, PLR0917  every driver is attached with the same parts
    runtime: anvil.control.Runtime,
    robot_config: anvil.workcell.RobotConfig,  # noqa: ARG001  every driver is attached with the robot
    options: Options,
    requests: queue.SimpleQueue,  # noqa: ARG001  a remote client asks the backend through its routes
    headset: Headset,  # noqa: ARG001  nothing here drives the headset
    recording: Recording,  # noqa: ARG001  nothing here sees more than the loop does
) -> Remote:
    return Remote(runtime=runtime, controller=options.controller)
