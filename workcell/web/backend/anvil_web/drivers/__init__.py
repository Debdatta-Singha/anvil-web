"""The drivers: what feeds the active controller while the robot is up, one module each.

A driver module states its `NAME`, its `TITLE`, its `Options`, why it cannot run on a workcell (`fits`), what it
waits on before it is attached (`preconditions`), and `attach`, which hands back the running `Driver`, given the
headset to take the Quest's manager from. Attaching moves nothing; detaching stops it driving, and the robot
hands the arms on.

What the operator asks of the robot through a driver, a headset button asking for a rehome or a recording, goes on
the requests queue as the action's name. The backend does those on the routes' own path; a driver never does.
"""

from typing import Any, Protocol

from . import episode_replay, floating, keyboard, leader_follower, quest

DRIVERS = {module.NAME: module for module in (quest, leader_follower, episode_replay, keyboard, floating)}


class Driver(Protocol):
    """A driver attached to the robot."""

    kind: type
    """The controller class it drives through, made active again after a motion pauses it."""

    def detach(self) -> None:
        """Stops driving; returns once no command of its own will reach the loop."""

    def pause(self) -> None:
        """Stops sending commands until `resume`, while something else moves the arms, a motion or the policy
        handed them; returns once none will go. A driver reading a device goes on reading it."""

    def resume(self) -> None: ...

    def reset(self) -> None:
        """Takes in that something else moved the arms since the driver last drove them."""

    def status(self) -> dict[str, Any] | None:
        """`None` once detached, which a route holding the driver may find."""
