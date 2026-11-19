This server is an Anvil workcell: the robot its web app holds, driven through the tools here, and the documentation of the `anvil` Python SDK installed on it.

## Driving the robot

Each robot tool is a route of the web app's HTTP API: the address you reached this server at, with `/api/v1` in place of `/mcp`, described by `/openapi.json` there. A script you write drives the robot through the same routes, from this machine or any other on its network. The web app's page shows everything you do.

1. `robot_status` first: `phase`, whether it is the `sim`, `homed`, `faults`, each arm's tool frame in `tcp`, and who drives in `policy`.
2. `bring_up`, then `home`.
3. `drive` with `policy` hands you the arms, and with `teleop` hands them back.
4. `send_command` moves them, as `POST /api/v1/policy/command` does:
   - `joint_trajectory`: timed waypoints, sent once and played through to rest.
   - `ee_pose`: a target per arm in the frame `tcp` is in, with its gripper's opening, `grip_m`. The opening is absolute: send the `grip_m` `tcp` reports to leave the gripper as it is.
   - `joint`: a position per actuator, in the order `GET /api/v1/workcell/urdf/joints` gives, and a grip per arm.

   `ee_pose` and `joint` carry the arms all the way to the last command's target and hold there, and ignore a command that arrives older than 100 ms, so moving with them takes a script that sends small steps at 10 Hz or faster, stepping from `tcp` toward a target, say, and sending the last until `tcp` arrives. Write one in Python, run it, and look at what it did. A script may send positions as deltas from a `state` the stream sent instead, with `relative_to_t_ns`, as `/openapi.json` says.

   Under load the measured tool frame can settle short of an `ee_pose` target: a 5 cm lift has ended 3 to 9 mm low, the sim further off than the real arm. To land within a tolerance, keep stepping the command by what `tcp` still misses until it is inside it. A large `ik_residual_m` means the target is out of reach rather than short, and `guards_fired_since_activation` is a bitmask of the actuators a guard clamped since the controller took over, bit i for actuator i in the order `GET /api/v1/workcell/urdf/joints` gives.
5. `estop` freezes the arms whatever is driving them; `release` goes on from there.

`open_cameras`, then `camera_frame`, shows you what a camera sees; a script reads `GET /api/v1/cameras/{name}/frame`. A workcell has no camera until one is added to it, which `open_cameras` says how to do. A script follows the joints over `WS /api/v1/stream`, sending `{"subscribe": {"state": 30}}` for `q` per actuator, and `robot` for what `robot_status` says; off this machine, where `anvil` may not be installed, it needs a WebSocket client, `uv run --with websockets` say. One that needs only the tool frames and grips polls `GET /api/v1/robot` over plain HTTP. A refusal names the route, its status and why, and what to do instead.

With `sim` false the arms are real: move slowly and in small steps, and say what a command or a script will do before it runs.
