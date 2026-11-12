"""The backend's recent log lines, kept for `GET /logs`: what the errors view shows beside the events, without a shell
on the box to read `journalctl`; and the same lines mirrored to Sentry through `anvil._telemetry`, beside the errors
they lead up to."""

import logging
import threading
from collections import deque
from datetime import UTC, datetime

from anvil._telemetry import log

from .models import LogLine

# Lines kept, oldest dropped first.
RECENT_LINES = 500
# The loggers kept: the backend's own, the SDK's, and uvicorn's errors, a route that raised among them. Not its access
# log, which is every poll a page makes.
LOGGERS = ("anvil_web", "anvil", "uvicorn.error")
# A Python level as `anvil._telemetry.log` names it.
LEVELS = {
    logging.DEBUG: "debug",
    logging.INFO: "info",
    logging.WARNING: "warn",
    logging.ERROR: "error",
    logging.CRITICAL: "fatal",
}


class Recent(logging.Handler):
    """The last `RECENT_LINES` lines at INFO or above, from any thread."""

    def __init__(self) -> None:
        super().__init__(level=logging.INFO)
        self._lines: deque[LogLine] = deque(maxlen=RECENT_LINES)
        self._lines_lock = threading.Lock()

    def emit(self, record: logging.LogRecord) -> None:
        line = LogLine(
            at=datetime.fromtimestamp(record.created, tz=UTC),
            level=record.levelname,
            logger=record.name,
            message=_text(record=record),
        )
        with self._lines_lock:
            self._lines.append(line)

    def lines(self) -> list[LogLine]:
        """Oldest first."""
        with self._lines_lock:
            return list(self._lines)


class _Mirrored(logging.Handler):
    """Sends each line at INFO or above on to Sentry."""

    def __init__(self) -> None:
        super().__init__(level=logging.INFO)

    def emit(self, record: logging.LogRecord) -> None:
        try:
            log(
                level=LEVELS.get(record.levelno, "error"),
                logger=record.name,
                message=_text(record=record),
                thread=record.threadName,
            )
        except Exception:  # noqa: BLE001  a handler that raises would break the logging call it sits under
            self.handleError(record)


def _text(record: logging.LogRecord) -> str:
    """The line, with the traceback it was logged with after it."""
    message = record.getMessage()
    if record.exc_info is not None:
        message = f"{message}\n{logging.Formatter().formatException(record.exc_info)}"
    return message


_recent = Recent()
_mirrored = _Mirrored()
_printed = logging.StreamHandler()
_printed.setFormatter(logging.Formatter(fmt="%(levelname)s: %(name)s: %(message)s"))


def keep() -> Recent:
    """Starts keeping the backend's lines and mirroring them to Sentry, and printing its own and the SDK's at INFO and
    above beside uvicorn's, which the service's journal keeps across the restart that loses what is kept here. Called
    again once uvicorn has set up its loggers, which drops what they had; a logger that has the handlers already keeps
    just the one of each."""
    for name in LOGGERS:
        _add(logger=logging.getLogger(name), handler=_recent)
        _add(logger=logging.getLogger(name), handler=_mirrored)
    for name in ("anvil_web", "anvil"):
        logger = logging.getLogger(name)
        _add(logger=logger, handler=_printed)
        logger.setLevel(logging.INFO)
    return _recent


def _add(logger: logging.Logger, handler: logging.Handler) -> None:
    if handler not in logger.handlers:
        logger.addHandler(handler)
