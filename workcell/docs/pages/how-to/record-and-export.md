# Record episodes and export a dataset

Record what a running workcell does into episodes, then turn finished episodes into a LeRobot dataset to train a
policy on. This runs in the sim as it is; on a bench, the runtime and the cameras are the ones your script already
has.

```python
--8<-- "record_and_export.py"
```

## Record

1. **Open a session.** A [`Session`][anvil.recorder.Session] is a directory under a data root you choose, under a name
   you give or one generated for it. Every episode recorded into it is its next file, `0001.mcap`, `0002.mcap`, each with the task
   written into it.
2. **Build a recorder** over the workcell, the running runtime and the cameras to record, as
   [`Cameras`][anvil.camera.Cameras] opens them. On real arms, pass the [`Report`][anvil.hw.Report] the bench came up
   on as `readiness`, so each episode says which physical drives it was recorded on.
3. **Start, do the task, stop.** [`start`][anvil.recorder.Recorder.start] returns at once and records on threads of
   its own; the loop never waits on it. [`stop`][anvil.recorder.Recorder.stop] finishes the file and returns what it
   counted. Say how it went as you stop it, or [`label`][anvil.recorder.label] it later; a failed episode is kept,
   labeled, not deleted. [`Session.discard_last_episode`][anvil.recorder.Session.discard_last_episode] deletes one
   you do not want, and [`Session.take_episode`][anvil.recorder.Session.take_episode] moves one in from another
   session, so the episodes you mean to export together can sit in one.

By default each source is recorded at its own rate, the loop at 100 Hz and each camera at its frame rate;
[`RecorderConfig`][anvil.recorder.RecorderConfig] says otherwise. An episode opens in Foxglove as it is, with the
layout written beside it.

## Export

[`DatasetExport`][anvil.recorder.DatasetExport] writes the episodes, in the order given, into a new dataset directory
that LeRobot opens with `LeRobotDataset(root=...)`. The episodes must be of one robot, the same arms with the same
cameras at the same rates; a retune or a homing run taught between them is no matter. The dataset runs at the anchor
camera's rate, the first camera by name unless you name one, or the rate the state was recorded at for episodes with
no camera: each frame is the anchor's, carrying each actuator's measured position as `observation.state` and its
commanded position as `action`, or its measured one where it was commanded with no position gain, as an arm floating
under the hand. Frames where the loop was idle, as while no controller is active, are left out. To put a sensor of your
own in, or change what any of those features is made of, [choose what the dataset holds](choose-dataset-features.md).

Encoding the video is the slow part, several core-seconds per second of video per camera, and needs `ffmpeg` on `PATH`.
It runs at the lowest priority; on the robot, call [`cancel`][anvil.recorder.DatasetExport.cancel] from another thread
the moment the robot needs the CPU, or export on another machine.
