The documentation of the `anvil` Python SDK installed on this Anvil workcell; read it before writing code that imports `anvil`.

`anvil` is the Python SDK for an Anvil workcell: its arms, its cameras and the computer that drives them. The control
loop is Rust; Python composes it. These docs are of the exact version installed on the box serving them.

## Where to read

- `read_page` with no path is the index of every page; read the page you need rather than guessing a signature. A
  link in a page is relative to that page's directory.
- `tutorials/quickstart/index.md` is a whole working script, start to finish. Start from it.
- `reference/<module>/index.md` is each module, generated from the package: `workcell`, `hw`, `control`,
  `kinematics`, `camera`, `recorder`, `apps`, `sim`. These run to thousands of lines, and `read_page` returns 500 at a
  time: `search_docs` finds a name across every page with the line it is on, to read from with `offset`.

## The shape of a script

1. **A workcell.** A shipped preset, `anvil.workcell.WorkcellConfig.OPENYAM_V1_SINGLE`, or the one the web app saved,
   `anvil.workcell.WorkcellConfig.load(path=Path.home() / ".anvil" / "workcell.json")`. Its `.robot` is what the rest
   takes.
2. **A hw interface.** `anvil.sim.World` plus `anvil.hw.SimHw` in the sim; `anvil.hw.DamiaoHw` on the real drives.
   Swapping those lines is the only difference between the two. The sim ships inside `anvil`.
3. **A runtime.** `anvil.control.Runtime(hw=..., controllers=[...], rate_hz=500)` runs the loop on its own thread.
   `runtime.latest()` is the newest `Snapshot`.
4. **A controller.** Movement belongs to controllers, never to the runtime: get a handle with
   `runtime.controller(kind=...)`, `runtime.activate(controller=handle)`, then command it, e.g.
   `handle.play(trajectory=..., timeout_s=...)` on a `JointTrajectoryController`'s handle.

Use the `with` blocks the quickstart uses: leaving them stops the loop and closes the hardware.

## The web app

The web app serving these docs holds the robot while it is up, and this server's robot tools drive that robot through
its HTTP API, under `/api/v1/`, described by `/openapi.json`. A script that brings the robot up itself needs it
brought down there first. A program that cannot import `anvil`, such as a policy server, drives the arms through the
web app: `how-to/deploy-a-policy/index.md` says how, deltas included.

## Rules

- **Sim first.** Run a new script against the sim before real drives. On real drives, say what a script will do
  before running it.
- **One owner of the robot.** The web app holds the drives while its robot is up. Bring it down there before a script
  brings the robot up, so two programs never drive the same arm.
- **Keyword arguments**, as the SDK's own examples call it: `hw.enable()`, `Runtime(hw=hw, controllers=[...])`.
- **Units are in the names:** `q_rad`, `t_ns`, `timeout_s`, `rate_hz`. Positions are meters, angles radians.
- **Errors say what to do.** An `anvil.InvalidArgumentError` or a refused start names the value it saw; read it, fix
  that, don't wrap it in a retry.
- Run scripts with `uv run python <script>.py` inside the project, so the installed `anvil` is the one used.
