"""Checks the bench, brings its arm up on the real drives, homes it, and parks it before the drives are disabled."""

import sys

import anvil.control
import anvil.hw
import anvil.workcell

# The preset that is the bench: the arms, their variant and how they stand.
workcell = anvil.workcell.WorkcellConfig.OPENYAM_V2_SINGLE
robot = workcell.robot

# Read-only: brings the CAN links up, asks every drive and camera what it is, and moves nothing.
report = anvil.hw.check_readiness(workcell=workcell)
print(report.render())
if not report.ok:
    sys.exit("the bench is not ready: fix each failed line above and run again")

hw = anvil.hw.DamiaoHw(buses=anvil.hw.buses(robot=robot))
hw.enable()

stop = anvil.control.CollisionStop(workcell=workcell)
trajectory_controller = anvil.control.JointTrajectoryController(robot=robot, collision_stop=stop)
with anvil.control.Runtime(hw=hw, controllers=[trajectory_controller]) as runtime:
    runtime.start()
    if runtime.realtime_refusal is not None:
        print(f"the loop is not real-time: {runtime.realtime_refusal}")
    handle = runtime.controller(kind=anvil.control.JointTrajectoryController)
    runtime.activate(controller=handle)
    try:
        handle.play(trajectory=robot.home_trajectory(from_q=runtime.latest().q), timeout_s=30.0)
        print(f"homed: {robot.actuator_summary}")
        # The work goes here.
    finally:
        # Leaving the with block disables the drives, so park the arm where it can rest limp first. A faulted loop
        # moves nothing more: support the arm by hand before the block ends.
        if runtime.fault() is None:
            runtime.activate(controller=handle)
            handle.play(trajectory=robot.dehome_trajectory(from_q=runtime.latest().q), timeout_s=30.0)
