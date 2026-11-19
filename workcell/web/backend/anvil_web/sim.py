"""The sim a robot comes up in when the sim is chosen: a world per robot, each set up as the robot is first wanted in
it, by Activate or by its cameras, which watch it before anything drives it, in the scene the operator chose, and
closed as the hardware is chosen."""

import threading
from collections.abc import Callable

import anvil.sim
import anvil.workcell

# The scenes the page offers, the ones setting out things to play with on the workbench. The rest the sim ships are the
# bare ground and the gate tests' blocks on tables, rigs for a run rather than worlds to play in, and a stand's own,
# which choosing none already stands the robot on.
OFFERED_SCENES = ("workbench", "fruit_bowl")


def offered_scenes() -> list[str]:
    """The scenes the page offers to stand the robot in, those of `OFFERED_SCENES` the sim ships."""
    return [scene for scene in OFFERED_SCENES if scene in anvil.sim.scenes()]


class Sim:
    """The world each robot the page brings up stands in, on the server at an address or on one of its own."""

    def __init__(self, address: str | None, scene: Callable[[], str | None]) -> None:
        self.address = address
        """The server every world is set up on, `"host:port"`, or `None` for one each world starts for itself."""
        self._scene = scene
        self._lock = threading.Lock()
        self._world: anvil.sim.World | None = None
        self._world_scene: str | None = None

    def world(self, robot: anvil.workcell.RobotConfig) -> anvil.sim.World:
        """The world `robot` stands in: the one already set up for it while it still answers, or a new one in place of
        another robot's, or of one its server lost by stopping, in the scene chosen now."""
        with self._lock:
            if self._world is None or self._world.robot.to_json() != robot.to_json() or not _answers(world=self._world):
                self._set_up(robot=robot)
            return self._world

    def follow(self, robot: anvil.workcell.RobotConfig) -> bool:
        """Sets up a world standing `robot` in the scene chosen now, in place of one that stands another robot, its
        lift at another height among them, or another scene, so whatever watches the sim sees it at once; whether it
        did. Sets none up where none stands."""
        with self._lock:
            if self._world is None or (
                self._world_scene == self._scene() and self._world.robot.to_json() == robot.to_json()
            ):
                return False
            self._set_up(robot=robot)
            return True

    def _set_up(self, robot: anvil.workcell.RobotConfig) -> None:
        """Sets up a world standing `robot` in the scene chosen now, in place of the one there was, holding the lock."""
        if self._world is not None:
            self._world.close()
            # Dropped before the new one is built, so a build that fails leaves none rather than a closed one cached.
            self._world = None
        self._world_scene = self._scene()
        self._world = anvil.sim.World(robot=robot, address=self.address, scene=self._world_scene)

    def close(self) -> None:
        """Closes the world, and with it a server it started once nothing drives it."""
        with self._lock:
            if self._world is not None:
                self._world.close()
                self._world = None


def _answers(world: anvil.sim.World) -> bool:
    """Whether `world` still answers a round trip: a server that stopped, even one started again since, has lost it."""
    try:
        world.free_camera()
    except anvil.OperationError:
        return False
    return True
