"""The live view resource: the robot and its cameras served to Foxglove as they run, while the preferences turn it on
and the robot is up.

It serves on the interfaces the page is served on, at Foxglove's own port, so a viewer that reaches the page reaches it
too. It holds the cameras open while it serves, as a page watching them does.
"""

import logging
import threading
from typing import Any

import anvil
import anvil.control
import anvil.recorder
import anvil.workcell

from . import config
from .cameras import Cameras
from .models import LiveStatus

# The port Foxglove's Open connection offers first, so a viewer gives only the box's address.
PORT = 8765

logger = logging.getLogger(__name__)


class Live:
    """The live view being served, or none, and why the last start failed."""

    def __init__(self, cameras: Cameras) -> None:
        self._cameras = cameras
        # Held by a start and a stop, so a preference change and the robot going down never cross.
        self._lock = threading.Lock()
        self._view: anvil.recorder.LiveView | None = None
        self._error: str | None = None
        # The runtime the last start failed for, which is not tried again until the live view is turned off and on or
        # the robot comes up again: a port taken stays taken, and each try opens the cameras.
        self._failed_for: anvil.control.Runtime | None = None

    def follow(self, runtime: anvil.control.Runtime | None, workcell: anvil.workcell.WorkcellConfig | None) -> None:
        """Serves `runtime` while the preferences turn the live view on, and stops serving while they do not; `None` for
        a robot that is not up. A start that failed is tried again only for another runtime, or once turned off and
        on."""
        wanted = config.load_preferences().foxglove_live and runtime is not None and workcell is not None
        with self._lock:
            if not wanted:
                self._stop()
                self._error = self._failed_for = None
                return
            if self._view is not None or runtime is self._failed_for:
                return
            self._cameras.hold()
            self._cameras.open()
            view = anvil.recorder.LiveView(
                workcell=workcell, runtime=runtime, cameras=self._cameras.cameras, address=f"{config.HOST}:{PORT}"
            )
            try:
                view.start()
            except anvil.Error as error:
                self._cameras.release()
                self._error, self._failed_for = f"the live view did not start: {error}", runtime
                logger.warning("%s", self._error)
                return
            self._view, self._error = view, None

    def stop(self) -> None:
        """Stops serving, ahead of the runtime it reads going down."""
        with self._lock:
            self._stop()

    def _stop(self) -> None:
        if self._view is None:
            return
        self._view.stop()
        self._view = None
        self._cameras.release()

    def status(self) -> LiveStatus:
        view = self._view
        return LiveStatus(port=None if view is None else view.port, error=self._error)

    def layout(self) -> dict[str, Any] | None:
        """The Foxglove layout that draws what is served; `None` while nothing is."""
        view = self._view
        return None if view is None else view.layout
