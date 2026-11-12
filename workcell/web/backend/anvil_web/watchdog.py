"""systemd's view of the backend: told once it serves, then fed for as long as it can answer a request, so a backend
that hangs rather than exits is restarted as one that crashed is. Off unless systemd asked for it, as the installed
service does: a backend run by hand has no `NOTIFY_SOCKET` and nothing here runs."""

import asyncio
import logging
import os
import socket
import threading
import time

import anyio.to_thread

logger = logging.getLogger(__name__)

# Feeds a period, as a share of the watchdog's timeout: two missed in a row still leave one before systemd acts.
FEEDS_PER_TIMEOUT = 3
# Taken out of the environment as it is read, so no child the backend starts inherits it: `systemctl` writes its exit
# status there, which systemd refuses from anything but the main process and logs a warning for.
_NOTIFY_SOCKET = os.environ.pop("NOTIFY_SOCKET", None)


def ready(loop: asyncio.AbstractEventLoop) -> None:
    """Tells systemd the backend serves, and starts feeding its watchdog when it has one."""
    if _notify(state="READY=1") and (timeout_us := os.environ.get("WATCHDOG_USEC")):
        period_s = int(timeout_us) / 1e6 / FEEDS_PER_TIMEOUT
        threading.Thread(
            target=_feed, kwargs={"loop": loop, "period_s": period_s}, name="watchdog", daemon=True
        ).start()


def _feed(loop: asyncio.AbstractEventLoop, period_s: float) -> None:
    """Feeds the watchdog each period the event loop and the threadpool every route runs on both take a call within
    it: a backend that cannot is not answering the page either."""
    # Feeds missed in a row, and when the first was: a stall is said as it starts and as it ends, with how long it was.
    missed, stalled_at_s = 0, 0.0
    while True:
        try:
            asyncio.run_coroutine_threadsafe(anyio.to_thread.run_sync(lambda: None), loop).result(timeout=period_s)
        except TimeoutError:
            if missed == 0:
                stalled_at_s = time.monotonic()
                logger.warning(
                    "the backend did not answer within %.0f s; systemd restarts it if that goes on", period_s
                )
            missed += 1
        except RuntimeError:
            return  # the event loop closed: the backend is shutting down
        else:
            _notify(state="WATCHDOG=1")
            if missed > 0:
                stalled_s = time.monotonic() - stalled_at_s
                logger.warning("the backend answers again after %.0f s, %d watchdog feeds missed", stalled_s, missed)
            missed = 0
        time.sleep(period_s)


def _notify(state: str) -> bool:
    """Sends `state` to systemd; whether there is a systemd to send it to."""
    address = _NOTIFY_SOCKET
    if not address:
        return False
    # An abstract socket is named with a leading @, which the kernel spells as a NUL.
    if address.startswith("@"):
        address = "\0" + address[1:]
    with socket.socket(family=socket.AF_UNIX, type=socket.SOCK_DGRAM) as notify:
        notify.sendto(state.encode(), address)
    return True
