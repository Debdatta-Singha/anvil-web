"""Plays a stand-in policy's delta actions on an arm in the sim: joint deltas, then gripper pose deltas in each
frame.
"""

import time

import anvil.control
import anvil.hw
import anvil.kinematics
import anvil.sim
import anvil.workcell

# How often the policy acts. A streamed command older than 100 ms holds the arm, so it acts at 10 Hz or faster.
ACTION_HZ = 10
# Actions the policy infers from one observation.
CHUNK = 10

workcell = anvil.workcell.WorkcellConfig.OPENYAM_V1_SINGLE
robot = workcell.robot


def policy(observed_q: list[float]) -> list[list[float]]:
    """A stand-in for a trained policy: a chunk of joint deltas from `observed_q`, turning the first joint 0.2 rad."""
    return [[0.02 * (step + 1)] + [0.0] * (len(observed_q) - 1) for step in range(CHUNK)]


with anvil.sim.World(robot=robot, scene="lift") as world:
    hw = anvil.hw.SimHw(world=world)
    hw.enable()
    controllers = [
        anvil.control.JointTrajectoryController(robot=robot),
        anvil.control.JointController(robot=robot),
        anvil.control.EePoseController(robot=robot),
    ]
    with anvil.control.Runtime(hw=hw, controllers=controllers, rate_hz=500) as runtime:
        runtime.start()
        homing = runtime.controller(kind=anvil.control.JointTrajectoryController)
        runtime.activate(controller=homing)
        homing.play(trajectory=robot.home_trajectory(from_q=runtime.latest().q), timeout_s=30.0)
        grips = [anvil.control.GripperCommand(opening_m=0.02)]

        # Joint deltas: every step of the chunk counts from the observation it was inferred from, never from where the
        # arm has got to since.
        runtime.activate(controller=runtime.controller(kind=anvil.control.JointController))
        observed_q = runtime.latest().q
        for delta_q in policy(observed_q=observed_q):
            q = [at_rad + by_rad for at_rad, by_rad in zip(observed_q, delta_q, strict=True)]
            runtime.send_command(command=anvil.control.JointCommand(q=q, qd=[0.0] * len(q), grips=grips))
            time.sleep(1 / ACTION_HZ)
        print(f"joint 1 went from {observed_q[0]:.2f} to {runtime.latest().q[0]:.2f} rad")

        # A gripper pose delta in the world frame: 3 cm up from where the observation put the tool frame, turned as
        # it was.
        runtime.activate(controller=runtime.controller(kind=anvil.control.EePoseController))
        arm = anvil.control.control_arms(robot=robot, kind=anvil.control.EePoseController)[0]
        observed = arm.tip_pose(q=runtime.latest().q)
        x_m, y_m, z_m = observed.position
        up = anvil.kinematics.Pose(position=[x_m, y_m, z_m + 0.03], orientation=observed.orientation)
        for _ in range(CHUNK):
            target = anvil.control.ArmTarget(pose=up, grip_m=0.02)
            runtime.send_command(command=anvil.control.EePoseCommand(targets=[target]))
            time.sleep(1 / ACTION_HZ)
        risen_m = arm.tip_pose(q=runtime.latest().q).position[2] - z_m
        print(f"the gripper rose {risen_m * 1000:.0f} mm")

        # A gripper pose delta in the gripper's own frame: 2 cm along its z and 0.3 rad about it, from where the
        # observation put it. Composing carries the delta into the world frame the controller takes.
        observed = arm.tip_pose(q=runtime.latest().q)
        delta = anvil.kinematics.Pose.from_rotation_vector(position=[0.0, 0.0, 0.02], rotation_rad=[0.0, 0.0, 0.3])
        ahead = observed.compose(other=delta)
        for _ in range(CHUNK):
            target = anvil.control.ArmTarget(pose=ahead, grip_m=0.02)
            runtime.send_command(command=anvil.control.EePoseCommand(targets=[target]))
            time.sleep(1 / ACTION_HZ)
        turned_rad = arm.tip_pose(q=runtime.latest().q).angle_rad(other=observed)
        print(f"the gripper turned {turned_rad:.2f} rad")
