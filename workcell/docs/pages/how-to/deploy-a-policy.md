# Deploy a policy

Run a trained policy on the arms: send what it outputs as the command of the controller its actions are for, as
absolute targets or as deltas from what it observed. From a script that imports `anvil`, that is the code below. A
program that cannot import `anvil`, such as a policy server on another machine, sends the same commands to the web app
instead, which [does the delta arithmetic for it](#over-http-through-the-web-app). This runs in the sim as it is, with a
stand-in for the policy.

```python
--8<-- "deploy_a_policy.py"
```

1. **Hold the controller the actions are for.** Joint positions streamed at the policy's pace go to the
   [`JointController`][anvil.control.JointController], gripper poses to the
   [`EePoseController`][anvil.control.EePoseController]. Both hold the arms where they are once a command is 100 ms old,
   so act at 10 Hz or faster. Joint waypoints played out over seconds go to the
   [`JointTrajectoryController`][anvil.control.JointTrajectoryController].
2. **Read the observation** from [`Runtime.latest`][anvil.control.Runtime.latest]: its `q` is what the arms measured.
   Feed the policy the same observation it was trained on.
3. **Turn each action into a command.** An absolute action is the command as it is: `q` is the action, or the pose is.
   A delta action is added to the observation the policy inferred it from, the same observation for every step of a
   chunk, never one read since: [Absolute and delta actions](../explanation/absolute-and-delta-actions.md) says why.
4. **Send it** with [`Runtime.send_command`][anvil.control.Runtime.send_command], one action per tick of the policy's
   pace.

## Gripper pose deltas

[`ControlArm.tip_pose`][anvil.control.ControlArm.tip_pose] at the observed `q` is where the observation put the
arm's tool frame, in the world frame. A delta is a move `d` in meters and a turn `r`, often a rotation vector, applied
to that pose in the frame the policy was trained in.
[`Pose.from_rotation_vector`][anvil.kinematics.Pose.from_rotation_vector] builds the delta as a pose, and
[`Pose.compose`][anvil.kinematics.Pose.compose] applies it:

| frame | the target |
|---|---|
| gripper | `observed.compose(other=Pose.from_rotation_vector(position=d, rotation_rad=r))` |
| world | `Pose.from_rotation_vector(position=p, rotation_rad=r).compose(other=Pose(position=[0, 0, 0], orientation=observed.orientation))`, `p` being the observed position plus `d`, entry by entry: moved along the world's axes, turned about them through the tool frame's origin |

The world frame is the workcell's, the `world` link the arms are mounted in, not an arm's base. A policy trained in
one arm's base frame needs that arm's mount turned into its moves.

## Over HTTP, through the web app

A program that cannot import `anvil` drives the arms through the web app: choose Policy, or Policy + teleop to take
over and correct it, as what drives the arms, and Activate. It then sends each action to `POST /api/v1/policy/command` on
the box, at the same pace. Each command names its controller, which the web app makes active when it changes. The web
app shows each controller's command, and `/openapi.json` on the box describes every field. While teleop has taken the
arms over, a command is answered 202 and not applied, so the program keeps running through the intervention and drives
again with its first command once the arms are handed back.

For delta actions, it also subscribes to the `state` topic of `WS /api/v1/stream`. Each `state` message is an
observation, its `t_ns` the stamp of the tick it was measured on. A command whose `relative_to_t_ns` names a `state`'s
`t_ns` is a delta from that state, which the web app makes absolute before the loop sees it:

- **`joint` and `joint_trajectory`**: `q_rad` is how far each joint moves from the state's `q`.
- **`ee_pose`**: each arm's `position_m` is how far its tool frame moves, in meters, and `rotation_rad` how it turns, a
  rotation vector: about its direction, by its length in radians. `frame` says which axes both are along, `world` or
  `gripper`, as in the table above, and `orientation` is left out.

A state is kept for a few seconds; a command naming an older one, or one the stream never sent, is refused. Grips stay
absolute, and so do the velocities of a `joint` command.
