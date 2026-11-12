"""`WS /api/v1/cameras/stream`: the open cameras' frames, each the camera's own JPEG, to every page that asks.

A client sends `{"subscribe": {"chest_cam": 30, "left_wrist_cam": 10}}`, a rate in hertz per camera, and may send it
again to change; a camera left out, or at 0, is no longer sent. Each frame is one binary message: a 4-byte big-endian
length, that many bytes of a JSON header `{camera, t_ns, sequence, width_px, height_px}`, then the JPEG. A text message
`{camera, error}` says a camera cannot be sent, or has stopped. A client asking for any camera holds them all open, and
asking for one that is not open, or has stopped, opens it, so a page showing the cameras is what opens them. A socket
given `private` sends no frame while it is set: each camera's feed stops, saying why, and nothing is started again.
A name that is a device's path, `/dev/v4l/by-id/...`, is that device as `GET /cameras/devices/frame` reads it, so a
camera no workcell names yet can be watched live while it is told apart from the others.

Each camera a client asks for is read on a thread of its own, through a reader of its own, into a one-frame slot. A
client that has not taken the last frame gets the newest in its place, so a slow page sees fewer frames, never older
ones, and never holds up the recorder or another page. The async side only forwards; it never calls the SDK.
"""

import asyncio
import contextlib
import json
import threading
import time
from collections.abc import Callable

from anvil.camera import Frame, FrameReader
from fastapi import WebSocket, WebSocketDisconnect

from .cameras import FRAME_TIMEOUT_S, Cameras
from .models import ApiError
from .viewers import CAMERAS_PRIVATE

# How early a frame may be taken against the rate asked for, as a share of its period: the camera's own timing
# jitters, and a page asking for the camera's rate should get every frame.
EARLY_SHARE = 0.25
HEADER_LENGTH_BYTES = 4
# What a subscription's name starts with when it is a device rather than one of the workcell's cameras.
DEVICE_PREFIX = "/dev/"


def message(name: str, frame: Frame) -> bytes:
    """One binary message: the header's length, the header, and the camera's JPEG as it came."""
    header = json.dumps(
        {
            "camera": name,
            "t_ns": frame.t_ns,
            "sequence": frame.sequence,
            "width_px": frame.width_px,
            "height_px": frame.height_px,
        }
    ).encode()
    return len(header).to_bytes(HEADER_LENGTH_BYTES, "big") + header + frame.jpeg


class _Feed:
    """One camera for one client: its reader's thread, the rate it is sent at, the slot its newest frame waits in."""

    def __init__(
        self,
        name: str,
        reader: contextlib.AbstractContextManager[FrameReader],
        rate_hz: float,
        wake: Callable[[], None],
    ) -> None:
        self.name = name
        self.rate_hz = rate_hz
        self.error: str | None = None
        self.error_said = False
        self._wake = wake
        self._lock = threading.Lock()
        self._slot: bytes | None = None
        self._stopped = threading.Event()
        self._thread = threading.Thread(target=self._run, kwargs={"reader": reader}, name=f"camera-{name}", daemon=True)
        self._thread.start()

    def take(self) -> bytes | None:
        """The newest frame not yet taken, and the slot emptied."""
        with self._lock:
            slot, self._slot = self._slot, None
        return slot

    def stop(self) -> None:
        """Ends the thread within a frame timeout, closing its reader; the camera streams on for its others."""
        self._stopped.set()

    def _run(self, reader: contextlib.AbstractContextManager[FrameReader]) -> None:
        try:
            with reader as frames:
                self._forward(reader=frames)
        except (RuntimeError, ValueError) as stopped:
            # A camera closed, or a device that would not open; the page asks again.
            self.error = str(stopped)
        except ApiError as refused:
            self.error = refused.body.message
        else:
            return
        self._wake()

    def _forward(self, reader: FrameReader) -> None:
        due_s = 0.0
        while not self._stopped.is_set():
            frame = reader.frame(timeout_s=FRAME_TIMEOUT_S)
            if frame is None:
                continue
            period_s = 1.0 / self.rate_hz
            now_s = time.monotonic()
            if now_s < due_s - EARLY_SHARE * period_s:
                continue
            # Behind by more than a period, carry on from now rather than count frames owed.
            due_s = max(due_s, now_s - EARLY_SHARE * period_s) + period_s
            packed = message(name=self.name, frame=frame)
            with self._lock:
                self._slot = packed
            self._wake()


class _Client:
    """One open socket: its feeds, the notes waiting to be said, and what wakes its sender."""

    def __init__(self, loop: asyncio.AbstractEventLoop, cameras: Cameras) -> None:
        self.loop = loop
        self.cameras = cameras
        # Whether it holds the cameras open: while it asks for any.
        self.holding = False
        self.ready = asyncio.Event()
        self.lock = threading.Lock()
        self.feeds: dict[str, _Feed] = {}
        self.notes: list[str] = []

    def wake(self) -> None:
        """Wakes the sender, from any thread. A loop already closed is a client gone."""
        with contextlib.suppress(RuntimeError):
            self.loop.call_soon_threadsafe(self.ready.set)

    def note(self, camera: str | None, error: str) -> None:
        with self.lock:
            self.notes.append(json.dumps({"camera": camera, "error": error}))
        self.wake()

    def stop(self) -> list[str]:
        """Stops every feed and lets the cameras go: the cameras it was sending, by name."""
        with self.lock:
            feeds, self.feeds = list(self.feeds.values()), {}
        for feed in feeds:
            feed.stop()
        self.let_go()
        return [feed.name for feed in feeds]

    def hold(self) -> None:
        if not self.holding:
            self.holding = True
            self.cameras.hold()

    def let_go(self) -> None:
        if self.holding:
            self.holding = False
            self.cameras.release()


async def serve(websocket: WebSocket, cameras: Cameras, private: threading.Event | None) -> None:
    """Runs one socket until it closes: its subscriptions in, its frames out, none while `private` is set."""
    await websocket.accept()
    client = _Client(loop=asyncio.get_running_loop(), cameras=cameras)
    sending = asyncio.create_task(_send(websocket=websocket, client=client, private=private))
    try:
        while True:
            text = await websocket.receive_text()
            # Starting a feed takes a reader from the SDK, which the event loop never calls.
            subscribe = _refuse if private is not None and private.is_set() else _subscribe
            await asyncio.to_thread(subscribe, client=client, cameras=cameras, text=text)
    except WebSocketDisconnect:
        pass
    finally:
        client.stop()
        sending.cancel()
        await asyncio.gather(sending, return_exceptions=True)


def _refuse(client: _Client, cameras: Cameras, text: str) -> None:  # noqa: ARG001  as `_subscribe`, which it stands in for
    """Takes a client's subscription while the cameras are private: every feed stopped, and each camera asked for
    refused, saying why."""
    wanted = _wanted(client=client, text=text)
    client.stop()
    for name in wanted or {}:
        client.note(camera=name, error=CAMERAS_PRIVATE)


def _subscribe(client: _Client, cameras: Cameras, text: str) -> None:
    """Takes a client's subscription, replacing the last: a feed started, retimed or stopped per camera."""
    wanted = _wanted(client=client, text=text)
    if wanted is None:
        return
    with client.lock:
        dropped = [feed for name, feed in client.feeds.items() if name not in wanted or feed.error is not None]
        for feed in dropped:
            del client.feeds[feed.name]
        for name, rate_hz in wanted.items():
            if name in client.feeds:
                client.feeds[name].rate_hz = rate_hz
        missing = [name for name in wanted if name not in client.feeds]
    for feed in dropped:
        feed.stop()
    if not wanted:
        client.let_go()
        return
    client.hold()
    if missing:
        try:
            cameras.open()
        except ApiError as refused:
            client.note(camera=None, error=refused.body.message)
            return
    for name in missing:
        _start(client=client, cameras=cameras, name=name, rate_hz=wanted[name])


def _wanted(client: _Client, text: str) -> dict[str, float] | None:
    """The rate a subscription asks for, by camera, those at 0 left out; `None`, told to the client, for one that is
    not a subscription."""
    try:
        rates_hz = {str(name): float(rate) for name, rate in json.loads(text)["subscribe"].items()}
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        client.note(camera=None, error=f'not a subscription, {{"subscribe": {{"chest_cam": 30}}}}: {text!r} ({error})')
        return None
    return {name: rate_hz for name, rate_hz in rates_hz.items() if rate_hz > 0}


def _start(client: _Client, cameras: Cameras, name: str, rate_hz: float) -> None:
    """Starts the client's feed of the camera `name`, or tells it why it cannot."""
    try:
        reader = (
            cameras.device_reader(device=name) if name.startswith(DEVICE_PREFIX) else cameras.camera(name=name).reader()
        )
        feed = _Feed(name=name, reader=reader, rate_hz=rate_hz, wake=client.wake)
    except ApiError as refused:
        client.note(camera=name, error=refused.body.message)
        return
    except RuntimeError as closed:
        # Closed between the lookup and the reader, as one being opened again is: the page asks again.
        client.note(camera=name, error=str(closed))
        return
    with client.lock:
        client.feeds[name] = feed


async def _send(websocket: WebSocket, client: _Client, private: threading.Event | None) -> None:
    """Forwards each feed's newest frame, and every note, whenever a feed or a note wakes it; while `private` is set,
    stops every feed instead, saying why."""
    while True:
        await client.ready.wait()
        client.ready.clear()
        if private is not None and private.is_set():
            for name in await asyncio.to_thread(client.stop):
                await websocket.send_text(json.dumps({"camera": name, "error": CAMERAS_PRIVATE}))
        with client.lock:
            notes, client.notes = client.notes, []
            feeds = list(client.feeds.values())
        for note in notes:
            await websocket.send_text(note)
        for feed in feeds:
            if (packed := feed.take()) is not None:
                await websocket.send_bytes(packed)
            if feed.error is not None and not feed.error_said:
                feed.error_said = True
                await websocket.send_text(json.dumps({"camera": feed.name, "error": feed.error}))
