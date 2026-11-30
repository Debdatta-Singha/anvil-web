"""Zeroing an arm from Settings and the setup guide: every joint zeroed where it stands, a hand sweep, or the
automatic run, each the library's own procedure over `anvil.hw`, which a script can run as well; and stamping the
version an arm's records carry, which a run zeroing against another version does as it commits, so an OpenYAM
switching mount is never left zeroed as one build and recorded as the other.

Every zero written here is the working zero, or the working zero put back to the factory one. The factory zero and the
fingerprint over it are Anvil's to write, with its own tools, and nothing here writes them.

One run at a time, and the robot held down for as long as it lasts, since a run owns the arm's bus. A sweep is read ten
times a second for the page; the automatic run is polled without a pause, since each poll is one tick of it and a run
that is not polled stops moving and holds. A run lets go of the arm only when asked: `DELETE /zeroing`.
"""

import logging
import math
import threading
import time
from collections.abc import Iterator
from contextlib import ExitStack, contextmanager
from datetime import UTC, datetime
from typing import Any

import anvil.workcell
from anvil.hw import DamiaoBus, DamiaoMotor, NoAutoRunError, ZeroAuto, ZeroLimitSweep

from . import config, stalls
from .models import ApiError, ZeroingStatus
from .robot import Robot

logger = logging.getLogger(__name__)

# How often a hand sweep is read for the page.
SWEEP_POLL_S = 0.1


@contextmanager
def api_words() -> Iterator[None]:
    """Says the library's zeroing refusals in the API's words: a link the host lacks as unreachable rather than a
    route not found, and the sweep a refused automatic run points to as the route that runs it."""
    try:
        yield
    except anvil.NotFoundError as error:
        raise ApiError(status_code=503, code="unreachable", message=str(error)) from error
    except NoAutoRunError as error:
        message = f'{error}: POST /zeroing {{"run": "sweep"}} (Hand sweep)'
        raise ApiError(status_code=422, code="refused", message=message) from error
    except anvil.InvalidArgumentError as error:
        raise ApiError(status_code=422, code="refused", message=str(error)) from error


def _arm(workcell: anvil.workcell.WorkcellConfig, name: str) -> tuple[int, anvil.workcell.ArmConfig]:
    for index, arm in enumerate(workcell.robot.arms):
        if arm.name == name:
            return index, arm
    names = ", ".join(arm.name for arm in workcell.robot.arms)
    raise ApiError(status_code=422, code="refused", message=f"no arm {name} in the workcell; it has {names}")


def _refuse_tilted(workcell: anvil.workcell.WorkcellConfig) -> None:
    """The automatic run plans its moves, and the gravity it carries the arm with, for an arm standing upright on its
    stand: it is refused while the workcell stands a unit tilted."""
    for mount in workcell.robot.mounts:
        if mount.roll_rad or mount.pitch_rad:
            message = (
                f"the workcell stands {mount.prefix or 'its unit'} tilted, rolled {math.degrees(mount.roll_rad):.0f}° "
                f"and pitched {math.degrees(mount.pitch_rad):.0f}°, and the automatic run moves an arm as if upright; "
                "zero it with the hand sweep, or automatically while it stands upright"
            )
            raise ApiError(status_code=422, code="refused", message=message)


def _interface(workcell: anvil.workcell.WorkcellConfig, index: int, interface: str | None) -> str:
    """The link given, else the one the arm is on, as bringing the robot up would find it."""
    return interface or anvil.hw.buses(robot=workcell.robot)[index].interface


def _description(arm_config: anvil.workcell.ArmConfig, version: int | None) -> anvil.workcell.ArmDescription:
    """The arm's description, or the shipped one of `version` of its family: what a mount switch zeroes and stamps
    against, the build the arm is becoming."""
    if version is None:
        return arm_config.description
    return anvil.workcell.ArmDescription.shipped(variant=f"{arm_config.description.family}/v{version}")


def zero_in_place(
    robot: Robot, workcell: anvil.workcell.WorkcellConfig, arm: str, interface: str | None, kind: str
) -> Any:  # noqa: ANN401  the library's own report
    """Gives every joint of `arm` that answers where its description puts it the zero `kind` names, `working` where it
    stands or `restore` back to its factory zero, and saves it; refused when no joint answers."""
    with robot.held_down(doing=f"the {arm} arm is being zeroed"), api_words():
        index, arm_config = _arm(workcell=workcell, name=arm)
        with DamiaoBus(interface=_interface(workcell=workcell, index=index, interface=interface)) as bus:
            binding = bus.bind(description=arm_config.description)
            if binding["stopped_by"] is not None:
                message = f"{bus.interface} stopped accepting frames: {binding['stopped_by']}"
                raise ApiError(status_code=422, code="refused", message=message)
            if all(joint["answered"] != joint["master"] for joint in binding["joints"]):
                message = f"nothing answers on {bus.interface}; check the {arm} arm is powered"
                raise ApiError(status_code=422, code="refused", message=message)
            outcomes = []
            for joint in binding["joints"]:
                if joint["answered"] != joint["master"]:
                    outcomes.append({"joint": joint["joint"], "outcome": "unanswered", "answered": joint["answered"]})
                    continue
                motor = DamiaoMotor(slave_id=joint["slave"], master_id=joint["master"])
                outcomes.append({"joint": joint["joint"], **bus.zero(motor=motor, kind=kind)})
            return outcomes


def _zeroed_j1(result: list[dict[str, Any]]) -> bool:
    """Whether a commit's report zeroed joint 1: an automatic run reports it under `outcome`, a sweep under `zeroed`."""
    return any(
        entry["joint"] == "joint_1" and (entry.get("outcome") or entry.get("zeroed") or {}).get("outcome") == "zeroed"
        for entry in result
    )


class Zeroing:
    """The one sweep or automatic run under way, the robot held down for it, and the thread reading it."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._held: ExitStack | None = None
        self._run: ZeroLimitSweep | ZeroAuto | None = None
        self._arm: str | None = None
        self._interface: str | None = None
        self._polling = threading.Event()
        self._poller: threading.Thread | None = None
        self._progress: Any = None
        self._result: Any = None
        self._error: str | None = None
        # The build a run zeroing against another version stamps into the arm's records as it commits, and what it did.
        self._stamp_as: anvil.workcell.ArmDescription | None = None
        self._stamped: Any = None
        # Whether the automatic run's motors were enabled.
        self._started = False

    def status(self) -> ZeroingStatus:
        run = self._run
        return ZeroingStatus(
            run=None if run is None else "sweep" if isinstance(run, ZeroLimitSweep) else "auto",
            arm=self._arm,
            interface=self._interface,
            armed=run.armed() if isinstance(run, ZeroLimitSweep) else None,
            gripper_left_out=run.gripper_left_out() if isinstance(run, ZeroAuto) else None,
            polling=self._polling.is_set(),
            progress=self._progress,
            result=self._result,
            stamped=self._stamped,
            error=self._error,
        )

    @property
    def running(self) -> bool:
        return self._run is not None

    def begin(  # noqa: PLR0913, PLR0917  each is a separate thing a run is asked with
        self,
        robot: Robot,
        workcell: anvil.workcell.WorkcellConfig,
        arm: str,
        interface: str | None,
        run: str,
        joints: list[str] | None,
        allow_missing: bool,
        version: int | None = None,
    ) -> None:
        """A sweep arms the joints passive and starts being read; an automatic run connects and waits for `start`.
        `version` zeroes against that build of the arm's family rather than the saved one, as a mount switch does, and
        stamps it into the arm's records when the run commits."""
        with self._lock:
            if self._run is not None:
                message = (
                    f"a {self.status().run} of {self._arm} is under way; POST /zeroing/commit or DELETE /zeroing first"
                )
                raise ApiError(status_code=409, code="busy", message=message)
            if run == "auto":
                _refuse_tilted(workcell=workcell)
            held = ExitStack()
            held.enter_context(
                robot.held_down(
                    doing=f"a zeroing run holds the {arm} arm; commit or abort it first",
                    # A sweep leaves the arm passive in the operator's hands, so it has nothing to stop.
                    estop=self.hold if run == "auto" else None,
                )
            )
            try:
                with api_words():
                    index, arm_config = _arm(workcell=workcell, name=arm)
                    link = _interface(workcell=workcell, index=index, interface=interface)
                    bus = DamiaoBus(interface=link)
                    side = None if arm_config.side is None else str(arm_config.side)
                    description = _description(arm_config=arm_config, version=version)
                    if run == "sweep":
                        self._run = bus.zero_limit_sweep(
                            description=description, allow_missing=allow_missing, side=side, joints=joints
                        )
                    else:
                        self._run = bus.zero_auto(description=description, side=side, joints=joints)
            except BaseException:
                held.close()
                raise
            self._held, self._arm, self._interface = held, arm, link
            self._stamp_as = None if version is None else description
            self._progress = self._result = self._stamped = self._error = None
            if run == "sweep":
                self._poll_on()
            else:
                # Ticks nothing before start: what the arm reads parked, for the page to show.
                self._progress = self._run.poll()

    def start(self) -> None:
        """Enables the automatic run's motors where they stand; it moves from the first poll, which starts here."""
        with self._lock:
            run = self._auto()
            run.start()
            self._started = True
            self._poll_on()

    def hold(self) -> None:
        """Stops the automatic run and holds the arm where it stands, torque on; one not started holds nothing."""
        with self._lock:
            self._auto().hold()

    def commit(self, joint: str | None) -> None:
        """Zeroes what is ready: one joint of a sweep that carries on, else the whole run, which ends with every motor
        disabled and lets the robot come up again. A run against another version that zeroed joint 1 stamps that version
        into the arm's records before letting the robot up; one that did not zero joint 1 stamps nothing."""
        with self._lock:
            run = self._run
            if run is None:
                raise ApiError(status_code=409, code="no_run", message="nothing is being zeroed")
            if joint is not None:
                if not isinstance(run, ZeroLimitSweep):
                    message = "only a sweep zeroes one joint at a time; commit the automatic run whole"
                    raise ApiError(status_code=422, code="refused", message=message)
                self._result = [run.commit_joint(joint=joint, kind="working")]
                return
            self._poll_off()
            self._result = run.commit(kind="working")
            # Committed, every motor disabled: its bus is let go here, since stamping opens it again.
            run.close()
            try:
                if self._stamp_as is not None and _zeroed_j1(result=self._result):
                    self._stamped = self._stamp()
            finally:
                self._end()

    def abort(self) -> bool:
        """Lets the arm go wherever it is, every motor disabled, zeroing nothing. The automatic run's arm falls. `False`
        with no run to let go of."""
        with self._lock:
            if self._run is None:
                return False
            self._poll_off()
            self._run.abort()
            self._end()
        return True

    def close(self) -> None:
        """As the backend shuts down: an automatic run that has started is held where the arm stands and left so, its
        motors holding it once nothing polls, since letting go would drop it; marked as a robot left up, so the next
        backend takes those drives back. Anything else is let go, which drops nothing."""
        with self._lock:
            run = self._run
            if run is None:
                return
            if not isinstance(run, ZeroAuto) or not self._started:
                self._poll_off()
                run.abort()
                self._end()
                return
            run.hold()
            self._poll_off()
            config.UP_MARKER_PATH.parent.mkdir(parents=True, exist_ok=True)
            config.UP_MARKER_PATH.write_text(datetime.now(tz=UTC).isoformat())
            logger.warning(
                "shutting down during an automatic zeroing run of the %s arm on %s: it is held where it stands and "
                "its motors go on holding it with nothing driving them, zeroing nothing; the next backend takes them "
                "back, or support the arm and switch its motors off",
                self._arm,
                self._interface,
            )

    def _stamp(self) -> Any:  # noqa: ANN401  the library's own report
        """Stamps the build the run zeroed against into the arm's records, on a bus of its own: the run took its own."""
        try:
            return DamiaoBus(interface=self._interface).stamp_version(description=self._stamp_as)
        except anvil.Error as error:
            built = f"{self._stamp_as.family} v{self._stamp_as.version}"
            message = (
                f"joint 1 of the {self._arm} arm was zeroed as {built}, but its motors' records were not stamped "
                f"to say so: {error}. Run the switch again: zeroing and stamping again finishes it"
            )
            raise ApiError(status_code=422, code="refused", message=message) from error

    def _auto(self) -> ZeroAuto:
        if not isinstance(self._run, ZeroAuto):
            raise ApiError(status_code=409, code="no_run", message="no automatic run is connected")
        return self._run

    def _end(self) -> None:
        self._run, self._started = None, False
        if self._held is not None:
            self._held.close()
            self._held = None

    def _poll_on(self) -> None:
        self._polling.set()
        self._poller = threading.Thread(target=self._poll, args=(self._run,), name="zeroing", daemon=True)
        self._poller.start()

    def _poll_off(self) -> None:
        self._polling.clear()
        if self._poller is not None:
            self._poller.join()
            self._poller = None

    def _poll(self, run: ZeroLimitSweep | ZeroAuto) -> None:
        """Reads the run until told to stop. A failed read stops the reading, and says why; the run is the page's to
        abort, since letting go of an arm is a decision someone makes with a hand on it."""
        while self._polling.is_set():
            try:
                with stalls.working(on="zeroing's poll of its run"):
                    self._progress = run.poll()
            except (RuntimeError, ValueError) as error:
                self._error = str(error)
                self._polling.clear()
                return
            if isinstance(run, ZeroLimitSweep):
                time.sleep(SWEEP_POLL_S)
