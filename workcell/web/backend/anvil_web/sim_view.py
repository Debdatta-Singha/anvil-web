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

The camera is opened for the first socket viewing at its size and shared by every other, as a still snapshot of that
size reads it too, and closed with the last, so a view nobody watches renders nothing and ten pages cost one render.
Its frames are read on a thread per socket into a one-frame slot, so a slow page sees fewer frames, never older ones,
and a frame that shows what the last did is not sent: a world at rest costs the page nothing to decode.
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
from pydantic import TypeAdapter

from .cameras import FRAME_TIMEOUT_S
from .models import ApiError

# The view's frame rate: smooth to orbit and to watch an arm move, at a fraction of a full-rate render's cost.
FPS = 30
# The sizes a page may ask for, pixels: past the largest a render costs more than any screen shows.
MIN_SIZE_PX = 64
MAX_WIDTH_PX = 1920
MAX_HEIGHT_PX = 1200
# A move as the page sends it, checked as `PUT /robot/sim/free-camera` checks one.
FREE_CAMERA = TypeAdapter(anvil.sim.FreeCamera)


class _FreeCameras:
    """The free cameras open, one per world and size, each shared by whoever views the world at that size and closed as
    the last lets go."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        # The camera a new viewer of a world at a size shares, by the world's address and the size.
        self._sharing: dict[tuple[str, int, int], SimFreeCamera] = {}
        # How many hold each camera, one replaced after it stopped among them until its last lets go.
        self._holders: dict[SimFreeCamera, int] = {}
        # Taken while a camera opens, which takes as long as the sim does to answer: one per world and size, so a
        # viewer waits for the camera it will share, never for another size's.
        self._opening: dict[tuple[str, int, int], threading.Lock] = {}

    def hold(self, world: anvil.sim.World, mode: Mode) -> SimFreeCamera:
        """The free camera of `world` at `mode`, held until `release`: opened for the first to hold it, or again once it
        has stopped, as it does when the world is replaced."""
        key = (world.address, mode.width_px, mode.height_px)
        with self._lock:
            opening = self._opening.setdefault(key, threading.Lock())
        with opening:
            with self._lock:
                camera = self._sharing.get(key)
                if camera is not None and camera.error() is None:
                    self._holders[camera] += 1
                    return camera
            camera = SimFreeCamera(world=world, mode=mode)
            with self._lock:
                self._sharing[key] = camera
                self._holders[camera] = 1
                return camera

    def release(self, camera: SimFreeCamera) -> None:
        """Lets go of a `hold`; the last to let go closes the camera."""
        with self._lock:
            self._holders[camera] -= 1
            if self._holders[camera] > 0:
                return
            del self._holders[camera]
            self._sharing = {key: shared for key, shared in self._sharing.items() if shared is not camera}
        camera.close()


_FREE_CAMERAS = _FreeCameras()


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
        camera = await asyncio.to_thread(_FREE_CAMERAS.hold, world=sim_world, mode=mode)
    except ApiError as refused:
        await _close(websocket=websocket, error=refused.body.message)
        return
    except (RuntimeError, ValueError) as refused:
        await _close(websocket=websocket, error=str(refused))
        return
    try:
        await _view(websocket=websocket, world=sim_world, camera=camera, aspect_ratio=width_px / height_px)
    finally:
        await asyncio.to_thread(_FREE_CAMERAS.release, camera=camera)


async def _view(websocket: WebSocket, world: anvil.sim.World, camera: SimFreeCamera, aspect_ratio: float) -> None:
    """Runs one socket's view of `world` through `camera` until it closes."""
    try:
        free_camera = await asyncio.to_thread(world.free_camera)
    except RuntimeError as refused:
        await _close(websocket=websocket, error=str(refused))
        return
    robot_pose, fovy_deg = world.robot_pose, world.free_camera_fovy_deg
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
        await _receive(websocket=websocket, world=world, view=view, aspect_ratio=aspect_ratio)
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


def snapshot(world: anvil.sim.World, width_px: int, height_px: int) -> bytes:
    """One JPEG of `world` through its free camera, at the size asked held to what a render is worth."""
    width_px = max(MIN_SIZE_PX, min(width_px, MAX_WIDTH_PX))
    height_px = max(MIN_SIZE_PX, min(height_px, MAX_HEIGHT_PX))
    camera = _FREE_CAMERAS.hold(world=world, mode=Mode(width_px=width_px, height_px=height_px, fps=FPS))
    try:
        with camera.reader() as reader:
            frame = reader.frame(timeout_s=FRAME_TIMEOUT_S)
    finally:
        _FREE_CAMERAS.release(camera=camera)
    if frame is None:
        message = f"the sim's free camera sent no frame in {FRAME_TIMEOUT_S} s"
        raise ApiError(status_code=504, code="no_frame", message=message)
    return frame.jpeg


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
        free_camera = FREE_CAMERA.validate_python(message["free_camera"])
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
