"""The saved workcell's homing run, taught by hand: the park pose, the home pose or a waypoint set to where the arms
stand, a waypoint added there or taken out, or the run each arm ships with put back.

Every arm's run is edited together, a row at a time, so the arms keep homing through the same number of rows.
"""

from collections.abc import Callable
from typing import Any

import anvil.workcell

from .models import ApiError, ArmHomeRow, Homing, HomingRow


def homing(workcell: anvil.workcell.WorkcellConfig) -> Homing:
    """Every row of the saved run with where it stands each arm, and whether each arm runs the run it ships with."""
    arms = workcell.robot.arms
    homes = [arm.description.home for arm in arms]
    if any(home is None for home in homes):
        return Homing(rows=[], shipped=True)
    rows = [
        HomingRow(
            arms=[
                ArmHomeRow(arm=arm.name, q_deg=home["rows"][index]["q_deg"], grip_m=home["rows"][index]["grip_m"])
                for arm, home in zip(arms, homes, strict=True)
            ]
        )
        for index in range(len(homes[0]["rows"]))
    ]
    shipped = all(arm.description.home == arm.description.shipped_home() for arm in arms)
    return Homing(rows=rows, shipped=shipped)


def set_row(workcell: anvil.workcell.WorkcellConfig, index: int, q: list[float]) -> anvil.workcell.WorkcellConfig:
    """`workcell` with row `index` of every arm's run standing the arms where `q` has them."""

    def change(rows: list[dict[str, Any]], row: dict[str, Any]) -> None:
        rows[_existing(rows=rows, index=index)] = row

    return _taught(workcell=workcell, q=q, change=change)


def insert_row(workcell: anvil.workcell.WorkcellConfig, index: int, q: list[float]) -> anvil.workcell.WorkcellConfig:
    """`workcell` with a waypoint where `q` stands the arms put before row `index` of every arm's run, between the park
    pose and the home pose, which stay."""

    def change(rows: list[dict[str, Any]], row: dict[str, Any]) -> None:
        if not 0 < index < len(rows):
            last = len(rows) - 1
            message = f"a waypoint goes between the park pose, row 0, and the home pose, row {last}, not at {index}"
            raise ApiError(status_code=422, code="refused", message=message)
        rows.insert(index, row)

    return _taught(workcell=workcell, q=q, change=change)


def remove_row(workcell: anvil.workcell.WorkcellConfig, index: int) -> anvil.workcell.WorkcellConfig:
    """`workcell` with the waypoint at row `index` taken out of every arm's run; the park and home poses stay."""
    for arm in workcell.robot.arms:
        rows = _rows(arm=arm)
        if not 0 < _existing(rows=rows, index=index) < len(rows) - 1:
            message = f"row {index} is the {'park' if index == 0 else 'home'} pose; set it again rather than remove it"
            raise ApiError(status_code=422, code="refused", message=message)
        del rows[index]
    return workcell


def restore(workcell: anvil.workcell.WorkcellConfig) -> anvil.workcell.WorkcellConfig:
    """`workcell` with every arm running the homing run it ships with."""
    for arm in workcell.robot.arms:
        arm.description.home = arm.description.shipped_home()
    return workcell


def _taught(
    workcell: anvil.workcell.WorkcellConfig,
    q: list[float],
    change: Callable[[list[dict[str, Any]], dict[str, Any]], None],
) -> anvil.workcell.WorkcellConfig:
    """`workcell` with `change` made to each arm's rows, given the row `q` stands that arm in."""
    robot_config = workcell.robot
    for arm, row in zip(robot_config.arms, robot_config.home_rows_at(q=q), strict=True):
        change(_rows(arm=arm), row)
    return workcell


def _rows(arm: anvil.workcell.ArmConfig) -> list[dict[str, Any]]:
    home = arm.description.home
    if home is None:
        message = f"{arm.name} ({arm.description.variant}) has no homing run to teach; its variant ships none"
        raise ApiError(status_code=422, code="refused", message=message)
    return home["rows"]


def _existing(rows: list[dict[str, Any]], index: int) -> int:
    if not 0 <= index < len(rows):
        message = f"the homing run has rows 0 to {len(rows) - 1}; there is no row {index}"
        raise ApiError(status_code=404, code="not_found", message=message)
    return index
