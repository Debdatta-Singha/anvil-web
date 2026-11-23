"""Exporting episodes on the box into LeRobot datasets, one at a time and only while the robot is idle, like a
compression: one under way when the robot stops being idle is canceled, its dataset removed, and said why.

The datasets go under the `lerobot_exports_root` preference, a directory each, and download as a tar of it, which
LeRobot opens as it is once unpacked. The episodes an export reads are kept from being compressed until it is done,
since a compression renames over the file it is reading.
"""

import concurrent.futures
import json
import logging
import shutil
import threading
from contextlib import ExitStack
from datetime import UTC, datetime
from pathlib import Path

import anvil
import anvil.recorder

from . import config, recorder
from .compression import IDLE_POLL_S, Compressor
from .models import ApiError, Dataset
from .stream import Hub

logger = logging.getLogger(__name__)

# What the export writes the dataset's summary into, which only a finished one has.
INFO_FILE = Path("meta") / "info.json"


class Exporter:
    """The export under way, if any, and the datasets already written."""

    def __init__(self, hub: Hub, compressor: Compressor) -> None:
        self._hub = hub
        self._compressor = compressor
        self._lock = threading.Lock()
        # The dataset being written and the export writing it, while one is.
        self.exporting: str | None = None
        self._export: anvil.recorder.DatasetExport | None = None
        # The episodes it reads, which nothing deletes, renames or moves under it.
        self._episodes: list[Path] = []
        self._stopping = threading.Event()
        self._worker: threading.Thread | None = None

    def start(self, episodes: list[Path], codec: anvil.recorder.VideoCodec, cut_off: list[Path]) -> str:
        """Starts exporting `episodes` into a new dataset named for the first one's session and the time, saying it
        leaves out the episodes `cut_off`; its name. Refused unless the robot is idle and no other export is under
        way."""
        if (reason := self._compressor.busy()) is not None:
            message = f"{reason}, and exporting steps aside for it; export once the robot is idle"
            raise ApiError(status_code=409, code="not_idle", message=message)
        name = f"{episodes[0].parent.name}-{datetime.now(tz=UTC):%Y%m%d-%H%M%S}"
        with self._lock:
            if self.exporting is not None:
                message = f"the dataset {self.exporting} is being exported; one at a time"
                raise ApiError(status_code=409, code="exporting", message=message)
            # Made first: what the episodes' summaries say cannot export is refused here, in moments.
            self._export = anvil.recorder.DatasetExport(
                episodes=episodes, out_dir=config.load_preferences().lerobot_exports_root / name, codec=codec
            )
            self.exporting, self._episodes = name, episodes
        self._stopping.clear()
        self._worker = threading.Thread(
            target=self._run,
            kwargs={"name": name, "episodes": episodes, "cut_off": cut_off},
            name="lerobot-export",
            daemon=True,
        )
        self._worker.start()
        return name

    def cancel(self, name: str) -> None:
        """Cancels the export of `name`, refused when it is not the one under way."""
        with self._lock:
            if self.exporting != name:
                message = f"{name} is not being exported; {self.exporting or 'nothing'} is"
                raise ApiError(status_code=404, code="not_exporting", message=message)
            self._export.cancel()

    def refuse_reading(self, within: Path, doing: str) -> None:
        """Refuses `doing` to `within`, an episode, a session or a root, while the export under way reads an episode
        there."""
        with self._lock:
            if not any(path.is_relative_to(within) for path in self._episodes):
                return
            message = f"the LeRobot dataset {self.exporting} is being exported from {within}; {doing} once it is done"
        raise ApiError(status_code=409, code="exporting", message=message)

    def stop(self) -> None:
        """Cancels any export under way as the backend shuts down, and waits it out."""
        self._stopping.set()
        if self._worker is not None:
            self._worker.join()

    def datasets(self) -> list[Dataset]:
        """Every dataset written, the newest first, and the one being written."""
        listed = [] if self.exporting is None else [Dataset(name=self.exporting, exporting=True)]
        root = config.load_preferences().lerobot_exports_root
        if not root.is_dir():
            return listed
        written = sorted(
            (path for path in root.iterdir() if (path / INFO_FILE).is_file()),
            key=lambda path: path.stat().st_mtime,
            reverse=True,
        )
        return listed + [_written(path=path) for path in written if path.name != self.exporting]

    def path(self, name: str) -> Path:
        """The directory of the dataset `name`, refused unless it is one written and not being written."""
        root = config.load_preferences().lerobot_exports_root
        path = root / name
        if name == ".." or path.parent != root or name == self.exporting or not (path / INFO_FILE).is_file():
            message = f"no LeRobot dataset {name!r} in {root}; Data lists the ones there are"
            raise ApiError(status_code=404, code="not_found", message=message)
        return path

    def delete(self, name: str) -> None:
        shutil.rmtree(self.path(name=name))
        # The page reloads the list on this event.
        self._hub.event(kind="lerobot", message=f"deleted the LeRobot dataset {name}")

    def _run(self, name: str, episodes: list[Path], cut_off: list[Path]) -> None:
        left_out = "".join(
            f"; {recorder.episode_named(path=path)} is left out, cut off by a crash or a power cut" for path in cut_off
        )
        message = f"exporting {len(episodes)} episodes into the LeRobot dataset {name}{left_out}"
        self._hub.event(kind="lerobot", message=message)
        try:
            message = self._export_held(name=name, episodes=episodes)
        finally:
            with self._lock:
                self.exporting = self._export = None
                self._episodes = []
        # Only once it is cleared: the page reloads the list on this event, and none comes after it.
        self._hub.event(kind="lerobot", message=message)

    def _export_held(self, name: str, episodes: list[Path]) -> str:
        """Runs the export with its episodes kept from compression, canceling it once the robot is busy or the backend
        is shutting down; what to say of how it went."""
        export = self._export
        stopped_for = None
        with (
            ExitStack() as held,
            concurrent.futures.ThreadPoolExecutor(max_workers=1, thread_name_prefix="lerobot") as runner,
        ):
            for episode in episodes:
                held.enter_context(self._compressor.set_aside(within=episode))
            running = runner.submit(export.run)
            while not concurrent.futures.wait([running], timeout=IDLE_POLL_S).done:
                reason = "the backend is shutting down" if self._stopping.is_set() else self._compressor.busy()
                if reason is not None and stopped_for is None:
                    stopped_for = reason
                    export.cancel()
            try:
                exported = running.result()
            except Exception as error:
                # What `anvil` raises is a refusal, not a bug, so it goes without a traceback or a report.
                if isinstance(error, anvil.Error):
                    logger.warning("the LeRobot dataset %s was not exported: %s", name, error)
                else:
                    logger.exception("the LeRobot dataset %s was not exported", name)
                return f"the LeRobot dataset {name} was not exported: {error}"
        if exported is None:
            return f"exporting the LeRobot dataset {name} stopped, nothing kept: {stopped_for or 'it was canceled'}"
        return (
            f"exported the LeRobot dataset {name}: {exported.num_episodes} episodes, {exported.num_frames} frames at "
            f"{exported.fps} fps, cameras {', '.join(exported.cameras) or 'none'}"
        )


def _written(path: Path) -> Dataset:
    """The dataset at `path`, as its `meta/info.json` says it."""
    info = json.loads((path / INFO_FILE).read_text())
    return Dataset(
        name=path.name,
        exporting=False,
        episodes=info["total_episodes"],
        frames=info["total_frames"],
        fps=info["fps"],
        size_bytes=sum(file.stat().st_size for file in path.rglob("*") if file.is_file()),
        modified_at=datetime.fromtimestamp(path.stat().st_mtime, tz=UTC),
    )
