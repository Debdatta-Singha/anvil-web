"""The cameras resource: every camera the workcell states, opened once and read by whoever asks, each viewer and the
recorder through a reader of its own, and the rate each delivers worked out from the frames it has counted.

The cameras live apart from the robot, held open by whoever reads them: each page watching one, an episode being
recorded, a request for a frame. With nobody holding them they close, after `LINGER_S`, so the devices, their buffers
and their capture threads are free while no page is open. On metal they are the devices, and asking again is how one
that stopped, or was plugged in late, is opened. In the sim they are the robot's camera links rendered by the sim's
world, which stands the robot for them before anything drives it, as a bench stands an arm switched off.
"""

import contextlib
import logging
import threading
import time
from collections import deque
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor

import anvil.camera
import anvil.hw
import anvil.sim
import anvil.workcell

from . import config
from .models import ApiError, CameraStatus
from .sim import Sim

# How long a reader waits for a frame before asking again, or before a single frame is called missing.
FRAME_TIMEOUT_S = 1.0
# The window a camera's achieved rate is counted over.
RATE_WINDOW_NS = 2_000_000_000
# How long a device opened for one preview frame gets to hand it over: a camera's first frame takes about a second.
PREVIEW_TIMEOUT_S = 3.0
# How long the cameras stay open after the last holder lets go: a page reloading, or a check followed by a view, finds
# them still open rather than waiting out a second camera start.
LINGER_S = 5.0

logger = logging.getLogger(__name__)


class Cameras:
    """The open cameras, or none, why each the workcell states that did not open did not, and who holds them open."""

    def __init__(self, workcell: Callable[[], anvil.workcell.WorkcellConfig], in_sim: Callable[[], bool]) -> None:
        # The workcell the cameras open from: the robot's while it is up, else the saved one.
        self._workcell = workcell
        # Whether they are the robot's links rendered in the sim's world rather than the devices.
        self._in_sim = in_sim
        self._lock = threading.Lock()
        # Taken across closing cameras and opening them, before `_lock` and never by a reader: a device is free only
        # once closed, so what replaces it waits for that, and one whose sim stopped answering holds up no route but
        # another open or close.
        self._turnover = threading.Lock()
        # The cameras open, whether or not each still delivers: what a viewer or a recording reads.
        self.cameras: dict[str, anvil.camera.Camera] | None = None
        # What opened each open camera, one per camera since each opens alone, with the config it was opened from.
        self._opened: dict[str, tuple[anvil.camera.Cameras, anvil.workcell.CameraConfig]] = {}
        # Each camera the last open could not open, with why.
        self._unopened: dict[str, tuple[anvil.workcell.CameraConfig, str]] = {}
        # Each camera that has not opened since it last failed to: said once as it fails, not on every retry.
        self._failing: set[str] = set()
        self._rates: dict[str, _Rate] = {}
        # The robot the open sim cameras watch, as its wire: another stood in its place takes them with it.
        self._standing: str | None = None
        self._holders = 0
        # An episode is reading the cameras: none is opened again or closed under it, or it would be missing from it.
        self._recording = False
        self._linger: threading.Timer | None = None

    def hold(self) -> None:
        """Keeps the cameras open until `release`, opening none: `open` does."""
        with self._lock:
            self._holders += 1
            if self._linger is not None:
                self._linger.cancel()
                self._linger = None

    def release(self) -> None:
        """Lets go of a `hold`; the last to let go closes the cameras `LINGER_S` later, unless another holds them by
        then."""
        with self._lock:
            self._holders -= 1
            self._close_later()

    def hold_for_episode(self) -> tuple[dict[str, anvil.camera.Camera] | None, dict[str, str]]:
        """Holds the cameras open for an episode and hands over the ones open, which stay as they are until
        `release_episode`, and why each the workcell states that did not open did not, by name."""
        self.hold()
        self.open()
        with self._lock:
            self._recording = True
            return self.cameras, {name: reason for name, (_, reason) in self._unopened.items()}

    def release_episode(self) -> None:
        """Lets go of the episode's hold; a camera change saved while it read them applies now."""
        with self._lock:
            self._recording = False
        # The episode is over whether or not they open again, as when the sim is gone; the next open says why.
        with contextlib.suppress(anvil.Error):
            self.follow()
        self.release()

    def _close_later(self) -> None:
        """Closes the cameras `LINGER_S` from now, not when an earlier call said, unless someone holds them by then;
        holding the lock, so an earlier timer waiting on it finds itself replaced."""
        if self._linger is not None:
            self._linger.cancel()
            self._linger = None
        if self._holders > 0:
            return
        self._linger = threading.Timer(interval=LINGER_S, function=self._close_unheld)
        self._linger.daemon = True
        self._linger.start()

    def _close_unheld(self) -> None:
        with self._turnover:
            with self._lock:
                # A timer that fired as it was replaced waits here for the lock, and is no longer the one to close them.
                if threading.current_thread() is not self._linger or self._holders > 0:
                    return
                self._linger = None
                closing = [opened for opened, _ in self._opened.values()]
                self._opened, self._unopened, self._rates, self.cameras = {}, {}, {}, None
            _close(closing=closing)

    def open(self) -> list[CameraStatus]:
        """Opens every camera the workcell states that is not open already, from its robot stood in the sim when the
        robot is in the sim, else the devices, each alone, one that will not left out, saying why: whether a run may go
        ahead without it is the readiness check's question, asked as the robot comes up. One that stopped delivering,
        or that the workcell now states otherwise, is opened again, and one it no longer states is closed, so asking
        again is how a camera plugged in late, or back in, is picked up. While an episode reads them, nothing changes.
        Opened with nobody holding them, they close `LINGER_S` later."""
        self._open()
        with self._lock:
            self._close_later()
        return self.status()

    def follow(self) -> None:
        """Opens the open cameras again from where they come from now, the sim's world or the devices, so none is left
        rendering a world being closed; none is opened while none is open."""
        if self.cameras is not None:
            self._open()

    def _open(self) -> None:
        """`open`. What goes is closed outside the lock, since one whose sim stopped answering takes as long to close as
        the sim takes to answer, and before what replaces it opens, since a device is free only once closed: the
        turnover lock keeps another open or close from coming between."""
        with self._turnover:
            workcell, sim = self._workcell(), config.SIM_WORLD if self._in_sim() else None
            standing = None if sim is None else workcell.robot.to_json()
            wanted = {camera.name: camera for camera in workcell.cameras}
            with self._lock:
                if self._recording:
                    return
                going = [
                    name
                    for name, (opened, camera_config) in self._opened.items()
                    if wanted.get(name) != camera_config
                    or opened[name].error() is not None
                    or standing != self._standing
                ]
                # Out of what readers find before it is closed, so none takes a reader of a camera being closed.
                self.cameras = {name: camera for name, camera in (self.cameras or {}).items() if name not in going}
                closing = [self._opened.pop(name)[0] for name in going]
                for name in going:
                    self._rates.pop(name, None)
                self._standing = standing
            _close(closing=closing)
            with self._lock:
                if not self._recording:
                    self._open_missing(workcell=workcell, sim=sim, wanted=wanted)

    def _open_missing(
        self,
        workcell: anvil.workcell.WorkcellConfig,
        sim: Sim | None,
        wanted: dict[str, anvil.workcell.CameraConfig],
    ) -> None:
        """Opens each camera `wanted` that is not open, holding the lock."""
        missing = [camera for name, camera in wanted.items() if name not in self._opened]
        unopened: dict[str, tuple[anvil.workcell.CameraConfig, str]] = {}
        if missing:
            try:
                # Stood only for a camera to render it: a world takes most of a second to start.
                world = None if sim is None else sim.world(robot=workcell.robot)
            except anvil.Error as error:
                self._unopened = {
                    camera.name: (camera, f"the sim's world did not set up: {error}") for camera in missing
                }
                self.cameras = {name: opened[name] for name, (opened, _) in self._opened.items()}
                raise
            # All at once: each waits for its first frame, about a second for a UVC camera.
            with ThreadPoolExecutor(max_workers=len(missing)) as pool:
                opened_alone = list(
                    pool.map(lambda camera: _open_alone(workcell=workcell, camera=camera, world=world), missing)
                )
            for camera, opened in zip(missing, opened_alone, strict=True):
                if isinstance(opened, str):
                    if camera.name not in self._failing:
                        logger.warning(
                            "the %s camera did not open; the others open without it, and it is tried again each time "
                            "the cameras are opened: %s",
                            camera.name,
                            opened,
                        )
                    self._failing.add(camera.name)
                    unopened[camera.name] = (camera, opened)
                    continue
                if camera.name in self._failing:
                    self._failing.discard(camera.name)
                    logger.info("the %s camera opened, after failing to", camera.name)
                self._opened[camera.name] = (opened, camera)
                self._rates[camera.name] = _Rate(camera=opened[camera.name])
        self._unopened = unopened
        self._opened = {name: self._opened[name] for name in wanted if name in self._opened}
        self.cameras = {name: opened[name] for name, (opened, _) in self._opened.items()}

    def status(self) -> list[CameraStatus]:
        """Every camera the last open was asked for: each open one, delivering or with why it stopped, and each that
        did not open, with why."""
        statuses = [
            _status(name=name, camera=opened[name], camera_config=camera_config, rate=self._rates.get(name))
            for name, (opened, camera_config) in dict(self._opened).items()
        ]
        statuses += [
            CameraStatus(
                name=name,
                role=camera_config.role,
                link=camera_config.link,
                device=camera_config.device,
                width_px=camera_config.mode.width_px,
                height_px=camera_config.mode.height_px,
                fps=camera_config.mode.fps,
                lens=camera_config.lens,
                achieved_fps=None,
                frames_dropped=0,
                error=reason,
            )
            for name, (camera_config, reason) in dict(self._unopened).items()
        ]
        return statuses

    def counts(self) -> dict[str, anvil.camera.FrameCounts]:
        """What each open camera that still delivers has delivered and dropped since it opened."""
        counted = {}
        for name, (opened, _) in dict(self._opened).items():
            try:
                camera = opened[name]
                if camera.error() is None:
                    counted[name] = camera.counts()
            except RuntimeError:  # closed as it is read, by an open or a close on another thread
                continue
        return counted

    def frame(self, name: str) -> bytes:
        """The camera `name`'s next frame, as its JPEG, opening it when it is not open or has stopped. Its newest is
        taken while no older than `FRAME_TIMEOUT_S`, else the next it sends."""
        self.hold()
        try:
            if _stopped(camera=(self.cameras or {}).get(name)):
                self.open()
            with self.camera(name=name).reader() as reader:
                frame = reader.frame(timeout_s=FRAME_TIMEOUT_S)
                if frame is not None and time.monotonic_ns() - frame.stamps.published_ns > FRAME_TIMEOUT_S * 1e9:
                    frame = reader.frame(timeout_s=FRAME_TIMEOUT_S)
        finally:
            self.release()
        if frame is None:
            message = f"the {name} camera sent no frame in {FRAME_TIMEOUT_S} s"
            raise ApiError(status_code=504, code="no_frame", message=message)
        return frame.jpeg

    def device_frame(self, device: str) -> bytes:
        """One JPEG of what `device` sees, read as `device_reader` reads it."""
        with self.device_reader(device=device) as reader:
            frame = reader.frame(timeout_s=PREVIEW_TIMEOUT_S)
        if frame is None:
            message = f"{device} sent no frame in {PREVIEW_TIMEOUT_S} s"
            raise ApiError(status_code=504, code="no_frame", message=message)
        return frame.jpeg

    @contextlib.contextmanager
    def device_reader(self, device: str) -> Iterator[anvil.camera.FrameReader]:
        """A reader of what `device` sees, so a camera can be told apart before it is named: through the workcell's
        camera on it while that is open, held open meanwhile, else the device opened at its smallest mode for as long
        as it is read."""
        self.hold()
        try:
            for name, (opened, camera_config) in dict(self._opened).items():
                # One that stopped is no longer reading the device, which may be back and streaming.
                if camera_config.device == device and opened[name].error() is None:
                    with opened[name].reader() as reader:
                        yield reader
                    return
            offered = anvil.camera.modes(device=device)
            if not offered:
                message = f"{device} offers no mode, so it cannot be previewed"
                raise ApiError(status_code=422, code="no_mode", message=message)
            smallest = min(offered, key=lambda mode: mode.width_px * mode.height_px)
            with anvil.camera.Camera(device=device, mode=smallest) as camera, camera.reader() as reader:
                yield reader
        finally:
            self.release()

    def camera(self, name: str) -> anvil.camera.Camera:
        """The open camera `name`; refused naming the open ones when it is not one of them."""
        cameras = self.cameras
        if cameras is None:
            raise ApiError(status_code=409, code="no_cameras", message="no cameras are open; open them first")
        if name not in cameras:
            if (unopened := self._unopened.get(name)) is not None:
                message = f"the {name} camera did not open: {unopened[1]}"
                raise ApiError(status_code=503, code="camera_not_open", message=message)
            message = f"no {name} camera is open; the open ones are {', '.join(cameras) or 'none'}"
            raise ApiError(status_code=404, code="not_found", message=message)
        return cameras[name]


def _close(closing: list[anvil.camera.Cameras]) -> None:
    for cameras in closing:
        cameras.close()


def _stopped(camera: anvil.camera.Camera | None) -> bool:
    """Whether `camera` is none, or has stopped or been closed, as one is on another thread as it is read."""
    try:
        return camera is None or camera.error() is not None
    except RuntimeError:
        return True


def _open_alone(
    workcell: anvil.workcell.WorkcellConfig, camera: anvil.workcell.CameraConfig, world: anvil.sim.World | None
) -> anvil.camera.Cameras | str:
    """`camera` opened on its own, or why it did not open, so one that will not leaves the others open."""
    alone = anvil.workcell.WorkcellConfig.from_json(wire=workcell.to_json())
    alone.cameras = [camera]
    try:
        return anvil.camera.Cameras(workcell=alone, world=world)
    except (RuntimeError, ValueError) as error:
        return str(error)


def _status(
    name: str, camera: anvil.camera.Camera, camera_config: anvil.workcell.CameraConfig, rate: "_Rate | None"
) -> CameraStatus:
    """An open camera's status; one closed as it is read, by an open or a close on another thread, says so."""
    try:
        error, achieved_fps = camera.error(), None if rate is None else rate.fps()
    except RuntimeError as closed:
        error, achieved_fps = str(closed), None
    return CameraStatus(
        name=name,
        role=camera_config.role,
        link=camera_config.link,
        device=camera.device,
        width_px=camera.mode.width_px,
        height_px=camera.mode.height_px,
        fps=camera.mode.fps,
        lens=camera_config.lens,
        achieved_fps=achieved_fps,
        frames_dropped=0 if rate is None else rate.dropped,
        error=error,
    )


class _Rate:
    """One open camera's achieved rate, from the frames it has counted: over the last `RATE_WINDOW_NS`, or since it
    opened if that is shorter. Read when asked, so nothing reads every frame to count it."""

    def __init__(self, camera: anvil.camera.Camera) -> None:
        self._camera = camera
        self._lock = threading.Lock()
        # (when, frames delivered by then): the oldest at or before the window's start, then every reading since.
        self._readings: deque[tuple[int, int]] = deque([(time.monotonic_ns(), camera.counts().frames)])
        self.dropped = 0

    def fps(self) -> float | None:
        """Frames a second; `None` until the camera has delivered a frame since it opened or the window has passed."""
        counts = self._camera.counts()
        now_ns = time.monotonic_ns()
        with self._lock:
            self.dropped = counts.dropped
            self._readings.append((now_ns, counts.frames))
            while len(self._readings) > 1 and self._readings[1][0] <= now_ns - RATE_WINDOW_NS:
                self._readings.popleft()
            since_ns, frames = self._readings[0]
        if counts.frames == frames and now_ns - since_ns < RATE_WINDOW_NS:
            return None
        return (counts.frames - frames) * 1e9 / (now_ns - since_ns)
