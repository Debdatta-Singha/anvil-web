# Watch a robot live in Foxglove

See what a running workcell is doing as it happens, in [Foxglove](https://foxglove.dev): the robot posed in 3D, each
camera's images, and a plot of every joint, the same channels an episode records. This runs in the sim as it is.

```python
--8<-- "watch_live_in_foxglove.py"
```

1. **Start a live view** with [`LiveView`][anvil.recorder.LiveView], given the workcell, the runtime and the cameras to
   show. It reads them the way a recorder does, so the loop never waits on it and a
   [`Recorder`][anvil.recorder.Recorder] can record beside it. [`start`][anvil.recorder.LiveView.start] returns once
   it listens; [`port`][anvil.recorder.LiveView.port] says where.
2. **Choose who can connect.** By default only this machine can. To watch from a laptop, pass
   `address="0.0.0.0:8765"`, which serves every interface; nothing it serves is encrypted or authenticated, so do that
   only on a network you trust.
3. **Connect from Foxglove.** In the desktop app, Open connection, Foxglove WebSocket, and give
   `ws://<machine>:<port>`.
4. **Import the layout once.** Write [`layout`][anvil.recorder.LiveView.layout] to a file as JSON and import it with
   Layouts, Import from file. Foxglove keeps it, so the next connection opens drawn.

Each viewer is sent only what its open panels show, at the rates a rated recording keeps by default: the loop at
100 Hz, or its own rate if slower, and each camera at its fps. A viewer on a slow link loses messages until it keeps
up, and never slows the loop, the other viewers or a recording. Cameras are most of the traffic, around a megabyte
a second each at 640 by 480, so close the image panels a viewer does not need.
