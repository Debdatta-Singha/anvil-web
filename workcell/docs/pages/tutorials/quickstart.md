# Quickstart

Bring an arm up in the sim, move it home, and read back where its gripper is. Nothing here needs a robot: the sim
stands in for the drives, so the same script runs against a real arm by swapping one line.

## Install

The SDK is the `anvil` package, which PyPI holds as `anvil-robotics`; its `sim` extra brings the sim:

```sh
pip install 'anvil-robotics[sim]'
```

The script below then runs as it is.

## The script

```python
--8<-- "quickstart.py"
```

Run it with `python quickstart.py`. It prints where the gripper ended up, in meters, in the world frame, then one
joint's angle and how far the jaws are open:

```text
homed: the gripper is at [0.28, 0.0, 0.299] m
joint_3 is at 0.57 rad, the jaws open 98 mm
```

## What it did

1. **Picked a workcell.** `anvil.workcell.WorkcellConfig.OPENYAM_V1_SINGLE` is the single-arm yam as Anvil ships it:
   the arm, its gripper, its tuning and where it stands.
2. **Stood it in the sim.** `anvil.sim.World` starts a sim and stands the arm in it, on a lift, its drives off;
   `anvil.hw.SimHw` takes the arm over and drives it the way the real drives are driven. `enable()` switches the
   drives on.
3. **Started the control loop.** `anvil.control.Runtime` runs the loop on a thread of its own at 500 Hz, ticking
   the active controller each time. Here it holds one, the `anvil.control.JointTrajectoryController`, which plays
   timed joint trajectories.
4. **Moved the arm.** `anvil.workcell.RobotConfig.home_trajectory` plans the homing run the arm's description
   states, from where the arm stands, and `play` runs it, returning once the arm is home.
5. **Read where it is.** `tip_pose` turns the measured joint positions into the gripper's pose.
6. **Read it by name.** [`Snapshot.arm`][anvil.control.Snapshot.arm] gives the arm as the loop last measured it,
   each joint by the name its description gives it and the gripper as a jaw opening.
   [Actuators, joints and arms](../explanation/actuators-joints-and-arms.md) says how that relates to the lists a
   snapshot holds.

Leaving the `with` blocks stops the loop and closes the sim.

## On a real arm

The same script drives real drives with [`anvil.hw.DamiaoHw`](../reference/hw.md#anvil.hw.DamiaoHw) in place of the
sim, once the bench passes its readiness check. [Run on real arms](../how-to/run-on-real-arms.md) takes it there, and
says how to take the drives down without dropping an arm: leaving the `with` blocks disables them.

## Next

- [`anvil.control.Runtime`](../reference/control.md#anvil.control.Runtime): the loop, and switching controllers.
- [`anvil.control`](../reference/control.md): the other controllers, which follow streamed joint targets or
  end-effector poses.
