"""`WS /api/v1/sim/view`: the sim's world through its free camera, the view the Sim tab drives the robot in.

A page connects with `?width_px=&height_px=`, the size it shows the view at, and is sent a text message `{"free_camera":
{lookat_m, distance_m, azimuth_deg, elevation_deg}, "fovy_deg", "robot_pose": {position, orientation}}`: where the
camera looks from now, how wide it sees vertically, and where the robot's own frame, its targets', sits in the world
frame the camera and picks are in, orientation x y z w. Then every frame as one binary message, the JPEG alone, after a
text message `{"shows": {lookat_m, distance_m, azimuth_deg, elevation_deg}}` wherever the camera that frame was rendered
from is not the last one's, so what the page draws over a frame lines up with it however far the picture trails the
mouse. It moves the camera by sending `{"free_camera"}` back, as often as a mouse drags, and asks what is at a point of
the picture with `{"pick": {x, y}}`, each 0 to 1 from the top left, answered by `{"picked": {point_m, body}}`, or
`{"picked": null}` where only sky is there. A text message `{"error"}` says why the view stopped, and the socket closes:
the world was replaced or closed, the hardware is chosen, or a move was no place to look from. The world has one free
camera, so two pages orbit the same one, as two people at MuJoCo's window would, though each says only its own moves in
`shows`.

The camera is opened for the socket and closed with it, so a view nobody watches renders nothing. Its frames are read on
a thread of its own into a one-frame slot, so a slow page sees fewer frames, never older ones, and a frame that shows
what the last did is not sent: a world at rest costs the page nothing to decode.
"""

import asyncio
import contextlib
import json
import threading
from collections.abc import Callable
from dataclasses import asdict

import anvil.sim
from anvil.camera import FrameReader, Mode, SimFreeCamera
from fastapi import WebSocket, WebSocketDisconnect

from .cameras import FRAME_TIMEOUT_S
from .models import ApiError

# The view's frame rate: smooth to orbit and to watch an arm move, at a fraction of a full-rate render's cost.
FPS = 30
# The sizes a page may ask for, pixels: past the largest a render costs more than any screen shows.
MIN_SIZE_PX = 64
MAX_WIDTH_PX = 1920
MAX_HEIGHT_PX = 1200


class _View:
    """One socket's view: its camera's newest frame, the moves that frames may show, and what wakes its sender."""

    def __init__(self, loop: asyncio.AbstractEventLoop, free_camera: anvil.sim.FreeCamera) -> None:
        self.loop = loop
        self.ready = asyncio.Event()
        self.lock = threading.Lock()
        self.frame: tuple[bytes, int] | None = None
        self.error: str | None = None
        self.notes: list[str] = []
        self.stopped = threading.Event()
        # Where this socket put the camera and the tick it moved at, oldest first: a frame shows the newest put before
        # it. Only the event loop touches it.
        self.moves: list[tuple[int, dict]] = [(-1, asdict(free_camera))]

    def wake(self) -> None:
        """Wakes the sender, from any thread. A loop already closed is a socket gone."""
        with contextlib.suppress(RuntimeError):
            self.loop.call_soon_threadsafe(self.ready.set)

    def read(self, reader: FrameReader) -> None:
        """Puts each frame in the slot until the socket goes or the camera stops, saying why."""
        sent = b""
        try:
            while not self.stopped.is_set():
                frame = reader.frame(timeout_s=FRAME_TIMEOUT_S)
                if frame is None or frame.jpeg == sent:
                    continue
                sent = frame.jpeg
                with self.lock:
                    self.frame = (frame.jpeg, frame.t_ns)
                self.wake()
        except RuntimeError as stopped:
            self.error = str(stopped)
            self.wake()


async def serve(websocket: WebSocket, world: Callable[[], anvil.sim.World]) -> None:
    """Runs one socket until it closes: the world from `world()` through its free camera, moved as the page asks."""
    await websocket.accept()
    width_px = _size(websocket=websocket, name="width_px", largest_px=MAX_WIDTH_PX)
    height_px = _size(websocket=websocket, name="height_px", largest_px=MAX_HEIGHT_PX)
    mode = Mode(width_px=width_px, height_px=height_px, fps=FPS)
    try:
        # Setting a world up, and the camera's first frame, take the SDK, which the event loop never calls.
        sim_world = await asyncio.to_thread(world)
        camera = await asyncio.to_thread(SimFreeCamera, world=sim_world, mode=mode)
        free_camera = await asyncio.to_thread(sim_world.free_camera)
        robot_pose = sim_world.robot_pose
        fovy_deg = sim_world.free_camera_fovy_deg
    except ApiError as refused:
        await _close(websocket=websocket, error=refused.body.message)
        return
    except (RuntimeError, ValueError) as refused:
        await _close(websocket=websocket, error=str(refused))
        return
    view = _View(loop=asyncio.get_running_loop(), free_camera=free_camera)
    reader = camera.reader()
    thread = threading.Thread(target=view.read, kwargs={"reader": reader}, name="sim-view", daemon=True)
    thread.start()
    sending = asyncio.create_task(_send(websocket=websocket, view=view))
    try:
        greeting = {
            "free_camera": asdict(free_camera),
            "fovy_deg": fovy_deg,
            "robot_pose": {"position": list(robot_pose.position), "orientation": list(robot_pose.orientation)},
        }
        await websocket.send_text(json.dumps(greeting))
        await _receive(websocket=websocket, world=sim_world, view=view, aspect_ratio=width_px / height_px)
    except WebSocketDisconnect:
        pass
    except (RuntimeError, ValueError, KeyError, TypeError) as refused:
        await _close(websocket=websocket, error=f"the view stopped: {refused!r}")
    finally:
        view.stopped.set()
        sending.cancel()
        await asyncio.gather(sending, return_exceptions=True)
        await asyncio.to_thread(thread.join)
        reader.close()
        camera.close()


def _size(websocket: WebSocket, name: str, largest_px: int) -> int:
    """The size the page asked for, held to what a render is worth."""
    try:
        asked_px = int(websocket.query_params.get(name, ""))
    except ValueError:
        asked_px = largest_px
    return max(MIN_SIZE_PX, min(asked_px, largest_px))


async def _receive(websocket: WebSocket, world: anvil.sim.World, view: _View, aspect_ratio: float) -> None:
    """Moves the camera, and says what is at a point of the picture, as the page asks until the socket closes."""
    while True:
        message = json.loads(await websocket.receive_text())
        if "pick" in message:
            asked = message["pick"]
            picked = await asyncio.to_thread(
                world.pick, x_frac=float(asked["x"]), y_frac=float(asked["y"]), aspect_ratio=aspect_ratio
            )
            with view.lock:
                view.notes.append(json.dumps({"picked": None if picked is None else asdict(picked)}))
            view.wake()
            continue
        received = message["free_camera"]
        free_camera = anvil.sim.FreeCamera(
            lookat_m=tuple(float(value) for value in received["lookat_m"]),
            distance_m=float(received["distance_m"]),
            azimuth_deg=float(received["azimuth_deg"]),
            elevation_deg=float(received["elevation_deg"]),
        )
        moved_t_ns = await asyncio.to_thread(world.set_free_camera, free_camera=free_camera)
        view.moves.append((moved_t_ns, asdict(free_camera)))


async def _send(websocket: WebSocket, view: _View) -> None:
    """Sends the newest frame whenever one arrives, after the camera it shows, and why the camera stopped."""
    shown: dict | None = None
    while True:
        await view.ready.wait()
        view.ready.clear()
        with view.lock:
            frame, view.frame = view.frame, None
            notes, view.notes = view.notes, []
        for note in notes:
            await websocket.send_text(note)
        if frame is not None:
            jpeg, t_ns = frame
            moves = view.moves
            while len(moves) > 1 and moves[1][0] < t_ns:
                moves.pop(0)
            if moves[0][1] != shown:
                shown = moves[0][1]
                await websocket.send_text(json.dumps({"shows": shown}))
            await websocket.send_bytes(jpeg)
        if view.error is not None:
            await _close(websocket=websocket, error=view.error)
            return


async def _close(websocket: WebSocket, error: str) -> None:
    with contextlib.suppress(RuntimeError, WebSocketDisconnect):
        await websocket.send_text(json.dumps({"error": error}))
        await websocket.close()
