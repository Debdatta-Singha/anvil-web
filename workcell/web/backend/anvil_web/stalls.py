"""Work the backend started that stopped making progress: a request not yet answered, or a step of a thread's loop
still going, long past the longest the backend waits on anything on purpose. The watchdog restarts a backend that
stops answering as a whole; one stuck request or thread leaves the rest answering, so it is said here instead, as a
warning and to Sentry as it stalls, and as a warning if it goes on. The work is left alone: a thread cannot be stopped
safely mid-call."""

import logging
import sys
import threading
import time
import traceback
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field

from anvil._telemetry import report

from . import host

logger = logging.getLogger(__name__)

# How long work goes on before it is said to have stalled: past the longest a route waits on purpose, the host's setup.
STALLED_S = host.SETUP_TIMEOUT_S + 5 * 60.0


@dataclass(eq=False)
class Work:
    """Something the backend started and has not finished, by what it is and when it started, on `time.monotonic()`."""

    on: str
    started_s: float = field(default_factory=time.monotonic)
    stalled: bool = False


_working: set[Work] = set()
# Notified as work starts, so the watcher waits on the earliest that could stall rather than polling.
_changed = threading.Condition()
_watcher: threading.Thread | None = None


def watch() -> None:
    """Starts saying the work that stalls, once per process."""
    global _watcher  # noqa: PLW0603  the one watcher a process has
    with _changed:
        if _watcher is None:
            _watcher = threading.Thread(target=_watch, name="stalls", daemon=True)
            _watcher.start()


def start(on: str) -> Work:
    """Starts watching work, `on` saying what it is; `finish` ends it."""
    work = Work(on=on)
    with _changed:
        _working.add(work)
        _changed.notify_all()
    return work


def finish(work: Work) -> None:
    """Stops watching `work`, saying it went on if it had stalled; once is enough, and more do nothing."""
    with _changed:
        if work not in _working:
            return
        _working.discard(work)
    if work.stalled:
        logger.warning("%s went on after %.0f s", work.on, time.monotonic() - work.started_s)


@contextmanager
def working(on: str) -> Iterator[None]:
    """Watches the block as work, `on` saying what it is."""
    work = start(on=on)
    try:
        yield
    finally:
        finish(work=work)


def _watch() -> None:
    while True:
        with _changed:
            now_s = time.monotonic()
            stalled = [work for work in _working if not work.stalled and now_s - work.started_s >= STALLED_S]
            for work in stalled:
                work.stalled = True
            if not stalled:
                due_s = [work.started_s + STALLED_S for work in _working if not work.stalled]
                _changed.wait(timeout=min(due_s) - now_s if due_s else None)
                continue
        for work in stalled:
            _say(work=work)


def _say(work: Work) -> None:
    """Says `work` stalled, with every thread's stack: a request's runs on a worker thread its own does not name."""
    names = {thread.ident: thread.name for thread in threading.enumerate()}
    stacks = {
        f"{names.get(ident, 'unnamed')} ({ident})": "".join(traceback.format_stack(frame))
        for ident, frame in sys._current_frames().items()  # noqa: SLF001  the one way to read another thread's stack
    }
    minutes = f"{STALLED_S / 60:.0f} minutes"
    logger.warning("%s has not finished after %s; it is left running, and said again if it does", work.on, minutes)
    report(
        exceptions=[
            {"type": "Stalled", "module": None, "value": f"{work.on} has not finished after {minutes}", "frames": []}
        ],
        mechanism="stall",
        handled=True,
        message=None,
        thread=None,
        contexts={"stall": {"on": work.on, "threads": stacks}},
    )
