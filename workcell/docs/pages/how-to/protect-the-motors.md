# Protect the motors from heat and overload

A drive that overheats, or is loaded past what it can deliver for too long, protects itself by letting go of its joint,
and the arm drops. A [`MotorWatch`][anvil.control.MotorWatch] tells your program some way short of that, so it can stop
on its own terms: warn, hold the arms, or play them back to their park pose. This runs in the sim as it is.

```python
--8<-- "protect_the_motors.py"
```

1. **Choose the levels.** [`ProtectionLimits()`][anvil.control.ProtectionLimits] is the shipped setup. A
   [`TemperatureLevel`][anvil.control.TemperatureLevel] trips a number of degrees under the cutoff each drive states
   for itself, on its windings or its driver stage; a [`TorqueLevel`][anvil.control.TorqueLevel] trips once a motor has
   pulled a share of its torque full scale for a time on end. Each level names the
   [`ProtectionAction`][anvil.control.ProtectionAction] it asks for, and a kind with no levels is not watched.
2. **Build the watch for the robot**, whose description states each motor's torque full scale.
3. **Show it the loop** with [`look`][anvil.control.MotorWatch.look], some ten times a second: a torque level's time is
   counted from one look to the next. It returns a [`ProtectionStatus`][anvil.control.ProtectionStatus]: the most
   severe action any motor is over a level for, and each motor that is, by actuator.
4. **Act on it.** The watch moves nothing. To hold the arms where they are, stop sending commands and call
   [`Runtime.freeze`][anvil.control.Runtime.freeze]; to park them, play
   [`RobotConfig.dehome_trajectory`][anvil.workcell.RobotConfig.dehome_trajectory] on the
   [`JointTrajectoryController`][anvil.control.JointTrajectoryController]; to take the current off the motors
   altogether, park and then stop the runtime, which disables the drives.

A level lets go only once the motor is some way back under it, so `action` stays set while a hot motor cools: keep
whatever drove the arms from starting again until it is `None`. A motor held in place still carries the arm, so holding
does not cool a motor that is hot from holding; parking does.

The sim's motors report no temperature and its drives state no cutoff, so a temperature level never trips there. On real
drives, [`Snapshot.temp_rotor_cutoff_c`][anvil.control.Snapshot.temp_rotor_cutoff_c] and
[`Snapshot.temp_mos_cutoff_c`][anvil.control.Snapshot.temp_mos_cutoff_c] say where each one lets go.
