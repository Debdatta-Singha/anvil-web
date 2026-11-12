"""Records two episodes of an arm in the sim, with its wrist camera, and exports them as one LeRobot dataset."""

import tempfile
from pathlib import Path

import anvil.camera
import anvil.control
import anvil.hw
import anvil.recorder
import anvil.sim
import anvil.workcell

# The single-arm yam with the camera on its wrist, as a bench that has one would save it.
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
# Where the episodes go: a scratch directory here, wherever your data lives on a bench.
data_root = Path(tempfile.mkdtemp())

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

        session = anvil.recorder.Session(root=data_root, task="home the arm and fold it back")
        recorder = anvil.recorder.Recorder(workcell=workcell, runtime=runtime, cameras=cameras)
        for _ in range(2):
            recorder.start(session=session)
            handle.play(trajectory=robot.home_trajectory(from_q=runtime.latest().q), timeout_s=30.0)
            handle.play(trajectory=robot.dehome_trajectory(from_q=runtime.latest().q), timeout_s=30.0)
            stats = recorder.stop(outcome=anvil.recorder.Outcome.SUCCESS)
            print(f"recorded an episode: {stats.frames_received['wrist']} frames, {stats.ticks_missed} ticks missed")

# Encoding the video is the slow part; H.264 is several times faster than LeRobot's default AV1.
episodes = sorted(session.path.glob("*.mcap"))
export = anvil.recorder.DatasetExport(
    episodes=episodes, out_dir=data_root / "dataset", codec=anvil.recorder.VideoCodec.H264
)
dataset = export.run()
print(f"exported {dataset.num_episodes} episodes, {dataset.num_frames} frames at {dataset.fps} fps to {dataset.path}")
