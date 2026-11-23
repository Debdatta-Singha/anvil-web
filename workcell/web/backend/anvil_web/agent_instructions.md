This server is an Anvil workcell: the robot its web app holds, driven through the tools here, and the documentation of the `anvil` Python SDK installed on it.

## Driving the robot

Each robot tool is a route of the web app's HTTP API, which `workcell_address` says where to reach, described by `/openapi.json` there. `call_api` calls any other route, saving the workcell or choosing the sim's scene say, and `api_routes` lists them. A script you write drives the robot through the same routes, from this machine or any other on its network. The web app's page shows everything you do.

1. `robot_status` first: `phase`, whether it is the `sim`, `homed`, `faults`, each arm's tool frame in `tcp`, each actuator's position in `q_rad` (`null` for a drive that is not answering, and its arm's `tcp` too), and who drives in `policy`.
2. `bring_up`, then `home`, which answers once the arms are home.
3. `drive` with `policy` hands you the arms, and with `teleop` hands them back.
4. `send_command` moves them, as `POST /api/v1/policy/command` does, and answers what `robot_status` says once they have stopped:
   - `joint_trajectory`: timed waypoints, sent once and played through to rest.
   - `ee_pose`: a target per arm in the frame `tcp` is in, with its gripper's opening, `grip_m`. The tool frame sits between the jaws just back from the fingertips, its z out along the fingers and the jaws closing along its y: to grasp something, put it where the thing is to be held. The opening is absolute: send the `grip_m` `tcp` reports to leave the gripper as it is.
   - `joint`: a position per actuator, in actuator order, as `GET /api/v1/robot`'s `q_rad` lists them (`GET /api/v1/workcell/urdf/joints` names each joint's `actuator`; a gripper's finger joints share one), and a grip per arm.

   `move_by` sends the same `ee_pose` written as a move from where the last `ee_pose` sent each tool frame, else from where it is now, along and about the world's axes or the gripper's own: reach 2 cm further along the fingers, or pitch them down, with no quaternion to work out.

   `ee_pose` and `joint` carry the arms all the way to the last command's target and hold there, so a few, sent one at a time, move the arms from here, and a script streaming small steps at 10 Hz or faster makes a smooth path. Write one in Python, run it, and look at what it did. A script may send positions as deltas from a `state` the stream sent instead, with `relative_to_t_ns`, as `/openapi.json` says.

   The measured tool frame settles short of an `ee_pose` target, by a few millimeters to a centimeter, the sim further off than the real arm: the arm's friction against its gains. `move_by` steps on from the target rather than from where the arm settled, so its steps add up as asked, but each lands that little short. So the tools suit setting up, looking and coarse moves, and precise work, a grasp above all, suits a script: one that sends `ee_pose` at 10 Hz, steps its target toward the goal no more than a centimeter at a time, and adds what `tcp` still misses to the target until the hand is within a few millimeters, then closes the gripper and checks `grip_m` stopped short of shut. `workcell_address` says where the script sends. A large `ik_residual_m` means the target is out of reach rather than short, and `guards_fired_since_activation_joints` names each joint a guard clamped since the controller took over.
5. `estop` freezes the arms whatever is driving them; `release` goes on from there.

`open_cameras`, then `camera_frame`, shows you what a camera sees; a script reads `GET /api/v1/cameras/{name}/frame`. A workcell has no camera until one is added to it, which `open_cameras` says how to do. In the sim, `sim_view` shows the whole world through its free camera, moved wherever you ask, and `sim_pick` says what is at a pixel of that picture and where, in the frame `tcp` is in: how to find a thing to reach for. A script follows the joints over `WS /api/v1/stream`, sending `{"subscribe": {"state": 30}}` for `q` per actuator, and `robot` for what `robot_status` says; off this machine, where `anvil` may not be installed, it needs a WebSocket client, `uv run --with websockets` say. One that needs only the tool frames, grips and joint positions polls `GET /api/v1/robot` over plain HTTP. A refusal names the route, its status and why, and what to do instead.

With `sim` false the arms are real: move slowly and in small steps, and say what a command or a script will do before it runs.
