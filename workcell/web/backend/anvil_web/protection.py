"""Motor protection as the preferences keep it: the SDK's limits, laid over the shipped ones, and what a motor over a
level is called on the page. The judging is the SDK's `anvil.control.MotorWatch`, and carrying an action out is the
robot's."""

import json
import logging
from typing import Any

import anvil
import anvil.control

from . import config

logger = logging.getLogger(__name__)

# The actions that take the arms from whatever drives them, and of those the ones that park them first.
STOPS = frozenset(
    {anvil.control.ProtectionAction.HOLD, anvil.control.ProtectionAction.PARK, anvil.control.ProtectionAction.DISABLE}
)
PARKS = frozenset({anvil.control.ProtectionAction.PARK, anvil.control.ProtectionAction.DISABLE})
# What each action does, as an event says it once a level asks for it.
DOES = {
    anvil.control.ProtectionAction.WARN: "the robot goes on as it was",
    anvil.control.ProtectionAction.HOLD: "the arms are frozen where they are, as by the e-stop, until released",
    anvil.control.ProtectionAction.PARK: "the arms are taken from whatever drives them and go back to their park pose",
    anvil.control.ProtectionAction.DISABLE: "the arms go back to their park pose and the robot is deactivated",
}


def shipped() -> dict[str, Any]:
    """The limits the SDK ships, as its wire."""
    return json.loads(anvil.control.ProtectionLimits().to_json())


def limits() -> anvil.control.ProtectionLimits:
    """The limits the robot is held to: what the preferences keep, laid over the shipped ones. Kept ones this build no
    longer reads are passed over for the shipped ones, saying why."""
    kept = config.load_preferences().motor_protection
    try:
        return anvil.control.ProtectionLimits.from_json(wire=json.dumps(kept or {}))
    except anvil.InvalidArgumentError as error:
        logger.warning(
            "the motor protection kept in the preferences does not read (%s); the shipped limits hold", error
        )
        return anvil.control.ProtectionLimits()


def keep(limits: anvil.control.ProtectionLimits) -> None:
    """Keeps `limits` in the preferences, as the fields that differ from the shipped ones, for every robot to come up
    with."""
    differing = config.differences(shipped=shipped(), kept=json.loads(limits.to_json()))
    config.update_preferences(
        change=lambda preferences: preferences.model_copy(update={"motor_protection": differing or None})
    )


def said(over: anvil.control.HotMotor | anvil.control.OverloadedMotor, arm: str, joint: str) -> str:
    """One motor over a level, as a person reads it."""
    if isinstance(over, anvil.control.OverloadedMotor):
        return (
            f"{arm} {joint} has pulled {over.trips_at_nm:.1f} N·m or more for {over.over_for_s:.1f} s, "
            f"{over.trips_at_nm / over.full_scale_nm:.0%} of its {over.full_scale_nm:g} N·m full scale"
        )
    sensor = "driver stage" if over.sensor is anvil.control.TemperatureSensor.DRIVER else "windings"
    return (
        f"{arm} {joint}'s {sensor} read {over.temp_c} °C, within {over.cutoff_c - over.trips_at_c:g} °C of the "
        f"{over.cutoff_c:g} °C its drive lets go of the joint at"
    )


def more_severe(action: anvil.control.ProtectionAction, than: anvil.control.ProtectionAction | None) -> bool:
    """Whether `action` asks for more than `than` does, in the order the SDK lists them, least severe first; any
    action asks for more than none."""
    order = list(anvil.control.ProtectionAction)
    return than is None or order.index(action) > order.index(than)
