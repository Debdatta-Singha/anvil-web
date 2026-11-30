# Run on real arms

Take a script that works in the sim, as the [quickstart](../tutorials/quickstart.md) does, to the arms on your bench:
check the bench, bring the drives up, and take them down again without dropping an arm. Real arms need a Linux machine;
[`anvil.hw.host_unsupported()`][anvil.hw.host_unsupported] says why when this one cannot drive them.

```python
--8<-- "hardware/run_on_arms.py"
```

## 1. Pick the workcell that is your bench

Each shipped bench is a class attribute of [`WorkcellConfig`][anvil.workcell.WorkcellConfig], named for the arms'
variant and how many stand there: `OPENYAM_V2_SINGLE`, `OPENARM_V2_BIMANUAL`, `OPENYAM_V2_LEADER_FOLLOWER`.
[`WorkcellConfig.preset_shapes()`][anvil.workcell.WorkcellConfig.preset_shapes] lists them all with their variant and
shape. If you do not know which your bench is, ask it: [`anvil.hw.Survey().detect()`][anvil.hw.Survey.detect] reads
every drive on the machine, moving nothing, and names the presets the drives could be.

A bench with cameras or a table is the preset with those added: append a [`CameraConfig`][anvil.workcell.CameraConfig]
per camera and a [`KeepOutBox`][anvil.workcell.KeepOutBox] per obstacle, [`save`][anvil.workcell.WorkcellConfig.save]
it, and [`load`][anvil.workcell.WorkcellConfig.load] it in every script after.

## 2. Check the bench

[`check_readiness`][anvil.hw.check_readiness] brings every CAN link up, then asks each drive and camera what it is.
It writes nothing and moves nothing, and takes about half a second. Bringing the links up runs `sudo ip link set`,
which `anvil-robotics setup` lets run without a password: run it once on a Linux machine that drives the arms, and it
also grants the control loop its real-time priority and installs a real-time kernel where the machine takes one. An
Anvil box arrives set up.

Print [`render()`][anvil.hw.Report.render]: one line per finding, each `pass`, `warn`, `missing` or `fail`. Go on only
when [`Report.ok`][anvil.hw.Report.ok] is true:

- **fail**: the bench is not this workcell: a drive is another motor model than the description says, or not on
  Anvil firmware, or an arm's drives say it is the other side. The line says what was found, where, and what to do.
- **missing**: a drive, bus or camera did not answer. By default that holds the run up too. To run without it, check
  with `strict=False` and enable with `hw.enable(require_enabled=False)`; the arm comes up without that part. A drive
  that did not enable is not driven, as each snapshot's [`driven`][anvil.control.Snapshot.driven] says, and a trajectory
  of the rest plays without it. An arm none of whose drives answered is a **fail** either way: there is no arm to bring
  up. A gripper's drive is never required: one that did not answer is a **warn**, and the arm comes up without its
  gripper.
- **warn**: worth reading, and does not hold the run up. A motor that answers where the arm has none is one: the arm
  comes up as the workcell declares it, and that motor is left undriven.

It does not matter what the CAN links are called. [`buses`][anvil.hw.buses] finds each arm on the link its drives
answer on, by the identity record each drive carries.

## 3. Bring the drives up

[`DamiaoHw`][anvil.hw.DamiaoHw] opens each arm's bus and [`enable`][anvil.hw.DamiaoHw.enable] switches the drives on.
From there, build the controllers and the [`Runtime`][anvil.control.Runtime] as in the sim. Hand each controller the
one [`CollisionStop`][anvil.control.CollisionStop]: a controller built without one sends its targets into a collision.
[Collision stop and speed limits](../explanation/collision-stop-and-speed-limits.md) says what it does and does not
catch.

If [`Runtime.realtime_refusal`][anvil.control.Runtime.realtime_refusal] is not `None`, the loop thread is not real-time
and may run late; the message says what would fix it.

## 4. Park the arms before the drives go off

Leaving the runtime's `with` block disables every drive, however the block is left: at its end, on an exception, on
Ctrl-C. A disabled arm is limp and falls under gravity. Bring the arms somewhere they can rest limp before the block
ends, in a `finally` so an exception cannot skip it.
[`RobotConfig.dehome_trajectory`][anvil.workcell.RobotConfig.dehome_trajectory] runs the homing run backwards, ending
at the row the homing starts from, the pose the arm's description gives a limp arm to settle in.

To stop the arms in place instead, [`Runtime.freeze`][anvil.control.Runtime.freeze] holds each joint where it is, with
torque on, and refuses every activation until [`Runtime.release`][anvil.control.Runtime.release].

## 5. When a drive drops out

A drive that loses power or faults stops reading `Enabled`, and one that goes unanswered for five ticks in a row reads
`CommunicationLoss` instead. By default the loop drives on: every other drive keeps following its controller, and the
dropped drive's actuator says what it reads in each snapshot's `status_names` and `status_faults`, so a gripper that
browns out leaves both arms working and says so. Its joint's position is the last one it reported, and a controller
goes on using it; the snapshot's [`measured`][anvil.control.Snapshot.measured] reads `False` for it, as it does for a
drive that has not answered since the robot came up, whose position is a zero nothing measured. While any actuator
reads so, [`play`][anvil.control.JointTrajectoryHandle.play] refuses to run a trajectory from it.

To stop instead, enable with `hw.enable(stop_on_dropout=True)`. Then the loop faults on the tick that finds a dropped
drive and writes nothing more: every drive still answering holds its last command, torque on. From then on, every
runtime call that drives the arms or reads their state, such as `latest`, `activate`, `play` and `freeze`, raises
[`HwFaultError`][anvil.control.HwFaultError], its message naming the drive and what it reads.
[`Runtime.fault()`][anvil.control.Runtime.fault] returns the same message without raising, and
[`Runtime.fault_snapshot()`][anvil.control.Runtime.fault_snapshot] what the loop read on that tick, whose
`status_faults` say which drive dropped out.

That fault lasts the runtime's life, and nothing moves the arms again. Support the arm by hand, then let the script
leave the `with` block, which disables the drives that are still holding. Fix what dropped out, then run the script
again: a new [`DamiaoHw`][anvil.hw.DamiaoHw] and a new runtime.
