"""Brings an arm up in the sim, homes it, and says where its gripper ended up."""

import anvil.control
import anvil.hw
import anvil.sim
import anvil.workcell

# The single-arm yam, as Anvil ships it.
workcell = anvil.workcell.WorkcellConfig.OPENYAM_V1_SINGLE
robot = workcell.robot

# The sim stands in for the bench: a world with the arm bolted onto a lift, its drives enabled as real ones would be.
with anvil.sim.World(robot=robot, scene="lift") as world:
    hw = anvil.hw.SimHw(world=world)
    hw.enable()

    # The control loop, holding the one controller this script needs, ticking at 500 Hz on a thread of its own.
    trajectory_controller = anvil.control.JointTrajectoryController(robot=robot)
    with anvil.control.Runtime(hw=hw, controllers=[trajectory_controller], rate_hz=500) as runtime:
        runtime.start()
        handle = runtime.controller(kind=anvil.control.JointTrajectoryController)
        runtime.activate(controller=handle)

        # Home the arm from wherever it stands, and wait for the move to finish.
        home = robot.home_trajectory(from_q=runtime.latest().q)
        handle.play(trajectory=home, timeout_s=30.0)

        arm = anvil.control.control_arms(robot=robot, kind=anvil.control.JointTrajectoryController)[0]
        tip = arm.tip_pose(q=runtime.latest().q)
        print(f"homed: the gripper is at {[round(x, 3) for x in tip.position]} m")

        # The same arm by name: a joint by the name its description gives it, and how far the jaws are open.
        follower = runtime.latest().arm(name="follower")
        joint_3_rad = follower.joint(name="joint_3").q_rad
        print(f"joint_3 is at {joint_3_rad:.2f} rad, the jaws open {follower.gripper.opening_m * 1000:.0f} mm")
