"""Serves an arm in the sim, with its wrist camera, to Foxglove as it runs, and writes the layout that draws it."""

import json
import tempfile
import time
from pathlib import Path

import anvil.camera
import anvil.control
import anvil.hw
import anvil.recorder
import anvil.sim
import anvil.workcell

# How long this example serves; a script of your own serves for as long as it runs.
SERVE_S = 3.0

workcell = anvil.workcell.WorkcellConfig.OPENYAM_V1_SINGLE
workcell.cameras.append(
    anvil.workcell.CameraConfig(
        name="wrist",
        device="",
        mode=anvil.camera.Mode(width_px=640, height_px=480, fps=30),
        link="wrist_cam",
    )
)
robot = workcell.robot

with (
    anvil.sim.World(robot=robot, scene="table") as world,
    anvil.camera.Cameras(workcell=workcell, world=world) as cameras,
):
    hw = anvil.hw.SimHw(world=world)
    hw.enable()
    trajectory_controller = anvil.control.JointTrajectoryController(robot=robot)
    with anvil.control.Runtime(hw=hw, controllers=[trajectory_controller]) as runtime:
        runtime.start()
        handle = runtime.controller(kind=anvil.control.JointTrajectoryController)
        runtime.activate(controller=handle)

        # This machine alone; address="0.0.0.0:8765" serves every interface, for a laptop on the same network.
        live = anvil.recorder.LiveView(workcell=workcell, runtime=runtime, cameras=cameras)
        live.start()
        layout_path = Path(tempfile.mkdtemp()) / "live.foxglove-layout.json"
        layout_path.write_text(json.dumps(live.layout))
        print(f"open ws://localhost:{live.port} in Foxglove, and import the layout {layout_path}")

        handle.play(trajectory=robot.home_trajectory(from_q=runtime.latest().q), timeout_s=30.0)
        time.sleep(SERVE_S)
        live.stop()
