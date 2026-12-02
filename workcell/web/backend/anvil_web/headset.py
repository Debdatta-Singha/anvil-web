"""The Quest headset as a device of its own, apart from the driver: its manager watching it over adb, held while a page
watches it or the Quest driver drives with it, and released otherwise, so an idle backend holds neither adb nor the
headset and a dev script can take them.

Watched, the headset is left its own: nothing on it is stopped, started, woken or set. It is taken over, set up and
running the teleop app, only while the Quest driver drives with it or a page asks for it prepared, as the page does
from Activate on and where an operator sets the headset up.

A page's watch is a lease: it lapses once nobody has read the checks for `LEASE_S`, so a closed tab does not keep the
headset held. Its asking for the headset prepared is a shorter one, `PREPARE_LEASE_S`, so a headset is not kept taken
over for a page that has gone.
"""

import threading
import time

import anvil.apps

from .models import HeadsetStatus

# How long a page's watch lasts with nobody reading the checks, and how often a lapsed one is looked for.
LEASE_S = 30.0
# How long a page's asking for the headset prepared lasts with nobody asking again; a page in sight asks every second.
PREPARE_LEASE_S = 10.0
LAPSE_POLL_S = 1.0


class Headset:
    """The one `QuestDevice` there is, or none."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._device: anvil.apps.QuestDevice | None = None
        # When a page last read the checks, while one is watching.
        self._watched_at_s: float | None = None
        # When a page last asked for the headset prepared, while one is.
        self._prepared_at_s: float | None = None
        self._driving = False
        self._lapses: threading.Thread | None = None

    def watch(self, prepare: bool) -> HeadsetStatus:
        """Starts the manager, if nothing has, and holds it for a page until the lease lapses or `unwatch`; with
        `prepare`, taking the headset over for as long as a page keeps asking."""
        with self._lock:
            self._watched_at_s = time.monotonic()
            if prepare:
                self._prepared_at_s = self._watched_at_s
            self._start()
            self._prepare()
            if self._lapses is None or not self._lapses.is_alive():
                self._lapses = threading.Thread(target=self._lapse, name="headset", daemon=True)
                self._lapses.start()
        return self.status(prepare=prepare)

    def unwatch(self) -> bool:
        """Ends a page's watch; `False` where none was watching."""
        with self._lock:
            watched = self._watched_at_s is not None
            self._watched_at_s = self._prepared_at_s = None
            self._prepare()
            self._release()
        return watched

    def acquire(self) -> anvil.apps.QuestDevice:
        """The manager for the Quest driver, the one a page is watching if one is."""
        with self._lock:
            self._driving = True
            device = self._start()
            self._prepare()
            return device

    def release(self) -> None:
        """The Quest driver is done with the manager; it goes unless a page is watching."""
        with self._lock:
            self._driving = False
            self._prepare()
            self._release()

    def status(self, prepare: bool) -> HeadsetStatus:
        """What every check last reported, renewing a page's lease, and with `prepare` its asking for the headset
        prepared; nothing while no manager runs."""
        with self._lock:
            if self._watched_at_s is not None:
                self._watched_at_s = time.monotonic()
                if prepare:
                    self._prepared_at_s = self._watched_at_s
                    self._prepare()
            device = self._device
            watched, driving = self._watched_at_s is not None, self._driving
            prepared = driving or self._prepared_at_s is not None
        if device is None:
            return HeadsetStatus(
                watched=False, driving=False, prepared=False, ready=False, checks=[], batteries=None, about=None
            )
        return HeadsetStatus(
            watched=watched,
            driving=driving,
            prepared=prepared,
            ready=device.ready(),
            checks=device.status(),
            batteries=device.batteries(),
            about=device.about(),
        )

    def _start(self) -> anvil.apps.QuestDevice:
        if self._device is None:
            self._device = anvil.apps.QuestDevice(config=anvil.apps.QuestDeviceConfig(apk=anvil.apps.quest_streamer()))
        return self._device

    def _prepare(self) -> None:
        """Has the manager take the headset over while the driver or a page wants it, and let it go otherwise."""
        if self._device is not None:
            self._device.prepare(prepared=self._driving or self._prepared_at_s is not None)

    def _release(self) -> None:
        """Drops the manager once neither a page nor the driver holds it; the library stops its thread then."""
        if self._watched_at_s is None and not self._driving:
            self._device = None

    def _lapse(self) -> None:
        while True:
            time.sleep(LAPSE_POLL_S)
            with self._lock:
                if self._watched_at_s is None:
                    return
                now_s = time.monotonic()
                if self._prepared_at_s is not None and now_s - self._prepared_at_s > PREPARE_LEASE_S:
                    self._prepared_at_s = None
                    self._prepare()
                if now_s - self._watched_at_s > LEASE_S:
                    self._watched_at_s = self._prepared_at_s = None
                    self._prepare()
                    self._release()
                    return
