"""Watches an arm's motors while it holds its home pose, and parks it once one is over a level."""

import time

import anvil.control
import anvil.hw
import anvil.sim
import anvil.workcell

workcell = anvil.workcell.WorkcellConfig.OPENYAM_V1_SINGLE
robot = workcell.robot

# The shipped levels, and one more for the sake of the sim, where no motor heats and the arm lifts nothing: park once a
# motor has carried a fiftieth of its torque full scale for half a second, which the arm's own weight is enough for. A
# level lets go once the motor is `clear_share` under it, so that band is narrowed to sit under this one.
limits = anvil.control.ProtectionLimits()
limits.torque.levels.append(
    anvil.control.TorqueLevel(share=0.02, for_s=0.5, action=anvil.control.ProtectionAction.PARK)
)
limits.torque.clear_share = 0.01

with anvil.sim.World(robot=robot, scene="lift") as world:
    hw = anvil.hw.SimHw(world=world)
    hw.enable()

    trajectory_controller = anvil.control.JointTrajectoryController(robot=robot)
    with anvil.control.Runtime(hw=hw, controllers=[trajectory_controller], rate_hz=500) as runtime:
        runtime.start()
        handle = runtime.controller(kind=anvil.control.JointTrajectoryController)
        runtime.activate(controller=handle)
        handle.play(trajectory=robot.home_trajectory(from_q=runtime.latest().q), timeout_s=30.0)

        # The watch judges; it is shown the loop ten times a second, beside whatever else the program does.
        watch = anvil.control.MotorWatch(limits=limits)
        status = watch.look(snapshot=runtime.latest())
        deadline_s = time.monotonic() + 10.0
        while status.action is None and time.monotonic() < deadline_s:
            time.sleep(0.1)
            status = watch.look(snapshot=runtime.latest())

        names = robot.layout().actuator_motors
        for motor in status.overloaded:
            arm, joint = names[motor.actuator]
            over = f"at or over {motor.trips_at_nm:.1f} N·m for {motor.over_for_s:.1f} s"
            print(f"{arm} {joint}: {motor.tau_nm:.1f} N·m, {over}")
        for motor in status.hot:
            arm, joint = names[motor.actuator]
            print(f"{arm} {joint}: its {motor.sensor} at {motor.temp_c} °C, {motor.cutoff_c:g} °C is its cutoff")

        # Acting on it is the program's own: here, the arm played back to its park pose, where it rests.
        if status.action in {anvil.control.ProtectionAction.PARK, anvil.control.ProtectionAction.DISABLE}:
            handle.play(trajectory=robot.dehome_trajectory(from_q=runtime.latest().q), timeout_s=30.0)
            print(f"{status.action}: the arm is parked")
