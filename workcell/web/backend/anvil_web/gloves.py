"""UDCap gloves driving the RealHand L6 bolted to each arm, beside the robot and apart from it: an experimental feature.

`Gloves` holds the glove receiver and the hands found on the CAN links, each through the SDK, and a thread that reads
the gloves and sends each hand its glove's angles in the mode its glove's B or the page sets, every hand starting off.
Each hand found is opened as soon as it is found, and opened again while it cannot be. It never touches the robot: a
hand rides its arm's link as an external gripper the arm's loop knows nothing of, and the only thing the gloves reach
past themselves is the Quest's switch per side, which a glove's A button flips. Pairing and calibrating are jobs on
threads of their own, which the page follows through `status`.
"""

import logging
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Protocol

import anvil.apps
import anvil.hw
import anvil.workcell

from . import config
from .models import ApiError

# How often the gloves are read and the hands sent their angles.
POLL_HZ = 60.0
# How long a glove may send nothing before its side counts as quiet, and its Quest controller and its hand are switched
# off if the hand was not: a few of its frames, well under a human reaction.
QUIET_S = 0.25
# Every motor's speed, 0-100.
SPEED = 25.0
# How often a receiver or a hand that is not open, or stopped answering, is opened again: a receiver unplugged and
# plugged back in, or probed by another program as it appears, answers again within seconds, and a hand whose link
# Activate took down and up as soon as the link is up.
REOPEN_S = 5.0

log = logging.getLogger(__name__)


class SwitchQuest(Protocol):
    """Sets the Quest controller on `side` on or off, or flips it for `None`."""

    def __call__(self, side: anvil.workcell.Side, on: bool | None) -> None: ...


@dataclass
class _Job:
    """A pairing or a calibration under way, or the last one's outcome."""

    kind: str
    side: anvil.workcell.Side | None = None
    pose: anvil.apps.GlovePose | None = None
    ends_at: float | None = None
    error: str | None = None
    done: bool = False


@dataclass
class _Hand:
    """What a side last made of its glove."""

    last_reading: float | None = None
    sensors: list[float] = field(default_factory=list)
    angles: list[float] | None = None
    mode: anvil.apps.GloveMode = anvil.apps.GloveMode.OFF


class Gloves:
    """The glove receiver, the hands found, and the thread between them; nothing is opened until `open`."""

    def __init__(self, switch_quest: SwitchQuest) -> None:
        """`switch_quest` is what a glove's A, and a glove gone quiet with its hand not off, switch the Quest's
        controllers through."""
        self._switch_quest = switch_quest
        self._lock = threading.Lock()
        self._teleop: anvil.apps.GloveTeleop | None = None
        self._error: str | None = None
        self._tried: float | None = None
        self._found: list[anvil.hw.FoundRealHand] = []
        self._scanned = False
        self._driven: dict[anvil.workcell.Side, anvil.hw.RealHand] = {}
        # Why each hand found and not driven could not be opened, and when it was last tried.
        self._hand_errors: dict[anvil.workcell.Side, str] = {}
        self._hand_tried: dict[anvil.workcell.Side, float] = {}
        self._hands = {side: _Hand() for side in anvil.workcell.Side}
        self._job: _Job | None = None
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._procedure = anvil.apps.glove_procedure()

    def open(self) -> None:
        """Starts reading the gloves: opens the receiver and applies the saved calibration of each glove paired, then
        scans for the hands once, if nothing has yet, and opens each one found. A receiver or a hand that does not
        open, or later stops answering, is said in `status` and opened again every `REOPEN_S`."""
        self._reopen()
        if self._thread is None:
            self._stop.clear()
            self._thread = threading.Thread(target=self._run, name="gloves", daemon=True)
            self._thread.start()

    def _reopen(self) -> None:
        """Opens the receiver if it is not open, outside the lock, since its handshake takes seconds."""
        with self._lock:
            if self._teleop is not None:
                return
            self._tried = time.monotonic()
        try:
            teleop = anvil.apps.GloveTeleop()
        except anvil.OperationError as error:
            with self._lock:
                said, self._error = self._error, str(error)
            if said != str(error):
                log.warning("the glove receiver did not open: %s; trying again every %.0f s", error, REOPEN_S)
            return
        with self._lock:
            self._teleop, self._error = teleop, None
            self._apply_calibrations()
        log.info("the glove receiver is open")

    def close(self) -> None:
        """Stops reading, and closes the receiver and the hands; the hands hold their last angles."""
        self._stop.set()
        thread, self._thread = self._thread, None
        if thread is not None:
            thread.join()
        with self._lock:
            self._close_hands()
            self._teleop = None

    def scan(self) -> None:
        """Finds which CAN links a hand answers on, asked without moving it; each one found is opened from the next
        tick on, on the link it was found on now."""
        found = anvil.hw.RealHand.scan()
        with self._lock:
            self._found = found
            self._scanned = True
            self._close_hands()
        log.info("found %s", ", ".join(f"the {hand.side} hand on {hand.link}" for hand in found) or "no RealHand")

    def _connect(self) -> None:
        """Opens each hand found and not driven, each tried at most every `REOPEN_S`, outside the lock."""
        now = time.monotonic()
        with self._lock:
            due = [
                found
                for found in self._found
                if found.side not in self._driven and now - self._hand_tried.get(found.side, now - REOPEN_S) >= REOPEN_S
            ]
            for found in due:
                self._hand_tried[found.side] = now
        for found in due:
            try:
                hand = anvil.hw.RealHand(link=found.link, side=found.side)
                hand.set_speed(speed=SPEED)
            except anvil.OperationError as error:
                with self._lock:
                    said, self._hand_errors[found.side] = self._hand_errors.get(found.side), str(error)
                if said != str(error):
                    log.warning(
                        "the %s hand on %s did not open: %s; trying again every %.0f s",
                        found.side,
                        found.link,
                        error,
                        REOPEN_S,
                    )
                continue
            with self._lock:
                self._driven[found.side] = hand
                self._hand_errors.pop(found.side, None)
            log.info("the %s hand on %s is open and follows its glove's mode", found.side, found.link)

    def set_mode(self, side: anvil.workcell.Side, mode: anvil.apps.GloveMode) -> None:
        """Puts `side`'s hand in `mode`, as its glove's B would."""
        teleop = self._idle_teleop()
        try:
            teleop.set_mode(side=side, mode=mode)
        except anvil.InvalidArgumentError as error:
            raise ApiError(status_code=409, code="gloves_not_ready", message=str(error)) from error
        with self._lock:
            self._hands[side].mode = mode

    def pair(self, side: anvil.workcell.Side) -> None:
        """Starts pairing a glove into `side`'s slot, on a thread; `status` follows it."""
        teleop = self._idle_teleop()
        if any(slot.side == side and slot.glove is not None for slot in teleop.slots()):
            raise ApiError(
                status_code=409, code="gloves_not_ready", message=f"the {side} slot has a glove; unpair first"
            )
        with self._lock:
            ends_at = time.monotonic() + self._procedure.pairing_s
            self._job = _Job(kind="pairing", side=side, ends_at=ends_at)
        threading.Thread(target=self._pair, args=(teleop, side), name="gloves-pair", daemon=True).start()

    def unpair(self) -> None:
        """Clears the receiver's pairings, both gloves at once."""
        self._idle_teleop().unpair()

    def calibrate(self) -> None:
        """Starts calibrating every paired glove, on a thread: each pose held in turn; `status` follows it."""
        teleop = self._idle_teleop()
        if not any(slot.glove for slot in teleop.slots()):
            raise ApiError(status_code=409, code="gloves_not_ready", message="no glove is paired; pair one first")
        with self._lock:
            self._job = _Job(kind="calibrating")
        threading.Thread(target=self._calibrate, args=(teleop,), name="gloves-calibrate", daemon=True).start()

    def status(self, workcell: anvil.workcell.WorkcellConfig) -> dict[str, Any]:
        """What the page shows: the receiver's slots, the hands found and their arms' setup, the job, and each side's
        last reading."""
        with self._lock:
            teleop, job = self._teleop, self._job
            now = time.monotonic()
            hands = {
                side: {
                    "streaming": hand.last_reading is not None and now - hand.last_reading < QUIET_S,
                    "angles": hand.angles,
                    "mode": hand.mode,
                }
                for side, hand in self._hands.items()
            }
            found = [(hand, hand.side in self._driven, self._hand_errors.get(hand.side)) for hand in self._found]
            scanned, error = self._scanned, self._error
        pairing = job is not None and job.kind == "pairing" and not job.done
        slots = [] if teleop is None or pairing else teleop.slots()
        calibrations = config.load_preferences().glove_calibrations
        return {
            "receiver_error": error,
            "slots": [
                {
                    "side": slot.side,
                    "glove": slot.glove,
                    "calibrated": slot.glove is not None and slot.glove in calibrations,
                    **hands[slot.side],
                }
                for slot in slots
            ],
            "scanned": scanned,
            "hands": [
                {
                    "side": hand.side,
                    "link": hand.link,
                    "driven": driven,
                    "error": hand_error,
                    **_mount(workcell=workcell, side=hand.side),
                }
                for hand, driven, hand_error in found
            ],
            "job": None if job is None else _job_wire(job=job, now=now),
            "procedure": {
                "poses": list(self._procedure.poses),
                "hold_s": self._procedure.hold_s,
                "pairing_s": self._procedure.pairing_s,
            },
        }

    def mount(self, workcell: anvil.workcell.WorkcellConfig) -> list[str]:
        """Sets each arm a hand was found on up as carrying it, as its description says, returning the arms changed."""
        with self._lock:
            found = list(self._found)
        changed = []
        for hand in found:
            arm = _arm(workcell=workcell, side=hand.side)
            if arm is None or _mount(workcell=workcell, side=hand.side)["mount"] != "differs":
                continue
            arm.description.gripper = anvil.workcell.realhand_gripper(
                family=arm.description.family, version=arm.description.version, side=hand.side
            )
            changed.append(f"the {hand.side} arm")
        return changed

    def _idle_teleop(self) -> anvil.apps.GloveTeleop:
        with self._lock:
            if self._teleop is None:
                raise ApiError(
                    status_code=409, code="gloves_not_ready", message=self._error or "the glove receiver is not open"
                )
            if self._job is not None and not self._job.done:
                raise ApiError(status_code=409, code="busy", message=f"the gloves are {self._job.kind}")
            return self._teleop

    def _close_hands(self) -> None:
        """Lets go of every hand driven, and forgets why any could not be opened. Called under the lock."""
        for hand in self._driven.values():
            hand.close()
        self._driven.clear()
        self._hand_errors.clear()
        self._hand_tried.clear()

    def _apply_calibrations(self) -> None:
        """Drives each paired glove's hand through its saved calibration, or none. Called under the lock."""
        if self._teleop is None:
            return
        calibrations = config.load_preferences().glove_calibrations
        for slot in self._teleop.slots():
            saved = calibrations.get(slot.glove) if slot.glove else None
            calibration = None if saved is None else anvil.apps.GloveCalibration(flat=saved.flat, bent=saved.bent)
            self._teleop.set_calibration(side=slot.side, calibration=calibration)

    def _pair(self, teleop: anvil.apps.GloveTeleop, side: anvil.workcell.Side) -> None:
        try:
            teleop.pair(side=side)
        except anvil.OperationError as error:
            self._finish(error=str(error))
            return
        with self._lock:
            self._apply_calibrations()
        self._finish(error=None)

    def _calibrate(self, teleop: anvil.apps.GloveTeleop) -> None:
        sides = [slot.side for slot in teleop.slots() if slot.glove]
        read: dict[anvil.apps.GlovePose, dict[anvil.workcell.Side, list[float]]] = {}
        for pose in self._procedure.poses:
            with self._lock:
                if self._job is not None:
                    self._job.pose = pose
                    self._job.ends_at = time.monotonic() + self._procedure.hold_s
            if self._stop.wait(timeout=self._procedure.hold_s):
                self._finish(error="the gloves were closed during calibration; nothing was saved")
                return
            with self._lock:
                read[pose] = {side: list(self._hands[side].sensors) for side in sides}
        names = {slot.side: slot.glove for slot in teleop.slots() if slot.glove}
        calibrations = {}
        for side in sides:
            poses = {pose: read[pose][side] for pose in read}
            if any(not sensors for sensors in poses.values()) or side not in names:
                self._finish(error=f"the {side} glove sent nothing during calibration; is it on? Nothing was saved")
                return
            try:
                calibrations[names[side]] = anvil.apps.GloveCalibration.from_poses(
                    fist=poses[anvil.apps.GlovePose.FIST],
                    flat=poses[anvil.apps.GlovePose.FLAT],
                    spread=poses[anvil.apps.GlovePose.SPREAD],
                )
            except anvil.InvalidArgumentError as error:
                self._finish(error=f"the {side} glove: {error}; nothing was saved")
                return

        def keep(preferences: config.Preferences) -> config.Preferences:
            saved = {
                name: config.GloveCalibration(flat=calibration.flat, bent=calibration.bent)
                for name, calibration in calibrations.items()
            }
            return preferences.model_copy(update={"glove_calibrations": {**preferences.glove_calibrations, **saved}})

        config.update_preferences(change=keep)
        with self._lock:
            self._apply_calibrations()
        self._finish(error=None)

    def _finish(self, error: str | None) -> None:
        with self._lock:
            if self._job is not None:
                self._job.error, self._job.done = error, True
                self._job.pose = self._job.ends_at = None

    def _run(self) -> None:
        """Scans for the hands if nothing has yet, then reads the gloves and sends each hand its angles, at `POLL_HZ`
        until closed."""
        with self._lock:
            scanned = self._scanned
        if not scanned:
            self.scan()
        period_s = 1 / POLL_HZ
        deadline = time.monotonic()
        while not self._stop.is_set():
            deadline += period_s
            self._tick()
            self._stop.wait(timeout=max(0.0, deadline - time.monotonic()))

    def _tick(self) -> None:
        self._connect()
        with self._lock:
            teleop, job, tried = self._teleop, self._job, self._tried
        if teleop is None:
            if tried is None or time.monotonic() - tried >= REOPEN_S:
                self._reopen()
            return
        # A pairing holds the receiver until a glove pairs, so nothing is read meanwhile.
        if job is not None and job.kind == "pairing" and not job.done:
            return
        try:
            polled = teleop.poll()
        except anvil.OperationError as error:
            log.warning("reading the gloves failed: %s; trying again next tick", error)
            return
        if not teleop.slots():
            with self._lock:
                self._teleop, self._tried = None, time.monotonic()
                self._error = "the glove receiver stopped answering, as one unplugged does; plug it back in"
            log.warning("%s", self._error)
            return
        with self._lock:
            pressed, quiet, failed = self._take(polled=polled, now=time.monotonic())
        for side, error in failed:
            log.warning("the %s hand stopped answering: %s; opening it again every %.0f s", side, error, REOPEN_S)
        for side in pressed:
            self._switch_quest(side=side, on=None)
        for side in quiet:
            self._switch_quest(side=side, on=False)
            teleop.set_mode(side=side, mode=anvil.apps.GloveMode.OFF)

    def _take(
        self, polled: list[anvil.apps.GloveHandPoll], now: float
    ) -> tuple[list[anvil.workcell.Side], list[anvil.workcell.Side], list[tuple[anvil.workcell.Side, str]]]:
        """Keeps what each glove sent and sends each driven hand not off its angles, returning the sides whose A was
        pressed, the ones not off whose glove has gone quiet, and the hands that failed, which are opened again after
        `REOPEN_S`. Called under the lock."""
        pressed, quiet, failed = [], [], []
        for hand_poll in polled:
            hand = self._hands[hand_poll.side]
            if hand_poll.readings:
                hand.last_reading = now
                hand.sensors = hand_poll.sensors
            hand.angles, hand.mode = hand_poll.angles, hand_poll.mode
            if hand_poll.a_pressed:
                pressed.append(hand_poll.side)
            if hand_poll.mode is anvil.apps.GloveMode.OFF:
                continue
            if hand.last_reading is None or now - hand.last_reading >= QUIET_S:
                quiet.append(hand_poll.side)
            driven = self._driven.get(hand_poll.side)
            if driven is None or hand_poll.angles is None or not hand_poll.readings:
                continue
            try:
                driven.send(angles=hand_poll.angles)
            except anvil.OperationError as error:
                failed.append((hand_poll.side, str(error)))
                self._driven.pop(hand_poll.side).close()
                self._hand_errors[hand_poll.side], self._hand_tried[hand_poll.side] = str(error), now
        return pressed, quiet, failed


def _arm(workcell: anvil.workcell.WorkcellConfig, side: anvil.workcell.Side) -> anvil.workcell.ArmConfig | None:
    """The follower on `side`, which a hand found on that side is bolted to."""
    return next(
        (arm for arm in workcell.robot.arms if arm.side == side and arm.role == anvil.workcell.Role.FOLLOWER), None
    )


def _mount(workcell: anvil.workcell.WorkcellConfig, side: anvil.workcell.Side) -> dict[str, Any]:
    """Whether the arm on `side` is set up as carrying the RealHand: what differs from its description, if anything."""
    arm = _arm(workcell=workcell, side=side)
    if arm is None:
        return {"arm": None, "mount": "no_arm", "differs": []}
    try:
        expected = anvil.workcell.realhand_gripper(
            family=arm.description.family, version=arm.description.version, side=side
        )
    except anvil.InvalidArgumentError:
        return {"arm": arm.description.family, "mount": "unsupported", "differs": []}
    current = arm.description.gripper
    if not isinstance(current, anvil.workcell.ExternalGripper):
        return {"arm": arm.description.family, "mount": "differs", "differs": ["its gripper is not external"]}
    differs = [
        what
        for what, same in (
            ("CAN ID", current.can_ids == expected.can_ids),
            ("mass", current.mass_kg == expected.mass_kg),
            ("center of mass", list(current.com_m) == list(expected.com_m)),
            ("inertia", list(current.inertia_kgm2) == list(expected.inertia_kgm2)),
        )
        if not same
    ]
    return {"arm": arm.description.family, "mount": "differs" if differs else "ok", "differs": differs}


def _job_wire(job: _Job, now: float) -> dict[str, Any]:
    return {
        "kind": job.kind,
        "side": job.side,
        "pose": job.pose,
        "seconds_left": None if job.ends_at is None else max(0.0, job.ends_at - now),
        "error": job.error,
        "done": job.done,
    }
