"""The volume each shipped arm's gripper can reach, computed once and committed: `python -m anvil_web.reach` samples
each arm's joints within its limits and keeps the surface of the 1.5 cm voxels its tool point lands in, in the frame of
the unit the arm comes in, one file per variant under `reach/`. The page draws it. Poses in self-collision are kept: a
clearance check costs fifty times the forward kinematics, too dear for the millions of poses a surface this fine takes.

python -m anvil_web.reach                       # every variant a preset stands
python -m anvil_web.reach --variant openyam/v2  # one
"""

import argparse
import base64
import functools
import hashlib
import json
import random
import struct
import time
from pathlib import Path
from typing import Any

import anvil.recorder
import anvil.workcell

# Generation
REACH_DIR = Path(__file__).resolve().parent / "reach"
VOXEL_M = 0.015
DEFAULT_SAMPLES = 2_000_000
# Fixed, so a run on the same inputs writes the same file.
SEED = 0
# What a voxel's six neighbors are, in voxels.
NEIGHBORS = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))


def path_of(variant: str) -> Path:
    """The committed envelope of `variant`, e.g. `reach/openyam-v2.json`."""
    return REACH_DIR / f"{variant.replace('/', '-')}.json"


def variants() -> list[str]:
    """Every variant a shipped workcell stands, in the library's order."""
    return list(dict.fromkeys(preset.variant for preset in anvil.workcell.WorkcellConfig.preset_shapes()))


def unit(variant: str) -> anvil.workcell.RobotConfig:
    """One unit of `variant` standing at the origin with its followers alone: a lone yam, or an openarm torso, which
    stands only as a pair."""
    shapes = {preset.arms for preset in anvil.workcell.WorkcellConfig.preset_shapes() if preset.variant == variant}
    arms = (
        anvil.workcell.ArmCount.SINGLE if anvil.workcell.ArmCount.SINGLE in shapes else anvil.workcell.ArmCount.BIMANUAL
    )
    return anvil.workcell.WorkcellConfig.shipped(variant=variant, arms=arms, leaders=False).robot


def inputs_sha256(robot: anvil.workcell.RobotConfig, samples: int) -> str:
    """What an envelope follows from: the unit's composed URDF, its gripper and limits among it, and each arm's limits,
    as the library states them, and how it was sampled."""
    digest = hashlib.sha256()
    digest.update(robot.composed_urdf().encode())
    for chain in robot.chains():
        digest.update(json.dumps(chain.limits).encode())
    digest.update(json.dumps([VOXEL_M, samples, SEED]).encode())
    return digest.hexdigest()


def first_joints(robot: anvil.workcell.RobotConfig) -> list[str]:
    """Each arm's first chain joint, by its name in the composed URDF, in actuator order."""
    return [arm.chain_joints[0] for arm in robot.layout().arms]


def generate(variant: str, samples: int) -> dict[str, Any]:
    """The envelope of each of `variant`'s arms in one unit: the surface of the voxels its tool point reaches, as
    integer voxel indices `i` whose center is `(i + 0.5) * voxel_m`."""
    robot = unit(variant=variant)
    chains = robot.chains()
    limits = [chain.limits for chain in chains]
    rng = random.Random(SEED)
    reached: list[set[tuple[int, int, int]]] = [set() for _ in chains]
    for _ in range(samples):
        for chain, (lower, upper), seen in zip(chains, limits, reached, strict=True):
            q_rad = [rng.uniform(low, high) for low, high in zip(lower, upper, strict=True)]
            seen.add(tuple(int(coordinate // VOXEL_M) for coordinate in chain.fk(q=q_rad).position))
    return {
        "variant": variant,
        "inputs_sha256": inputs_sha256(robot=robot, samples=samples),
        "samples": samples,
        "voxel_m": VOXEL_M,
        "arms": [
            {"joint": joint, "voxels": _encode(voxels=_shell(voxels=seen)), "reached": len(seen)}
            for joint, seen in zip(first_joints(robot=robot), reached, strict=True)
        ],
    }


def _shell(voxels: set[tuple[int, int, int]]) -> list[tuple[int, int, int]]:
    """The voxels the outside meets: the envelope's surface, what shows, at a fraction of its volume. Closed by a voxel
    first, grown and shrunk again, so a gap the sampling left in the surface does not open its inside to view."""
    grown = voxels | {_step(voxel=voxel, by=by) for voxel in voxels for by in NEIGHBORS}
    closed = {voxel for voxel in grown if all(_step(voxel=voxel, by=by) in grown for by in NEIGHBORS)}
    low = tuple(min(voxel[axis] for voxel in closed) - 1 for axis in range(3))
    high = tuple(max(voxel[axis] for voxel in closed) + 1 for axis in range(3))
    outside: set[tuple[int, int, int]] = set()
    unvisited = [low]
    while unvisited:
        voxel = unvisited.pop()
        if voxel in outside or voxel in closed or not all(low[i] <= voxel[i] <= high[i] for i in range(3)):
            continue
        outside.add(voxel)
        unvisited.extend(_step(voxel=voxel, by=by) for by in NEIGHBORS)
    return sorted(voxel for voxel in closed if any(_step(voxel=voxel, by=by) in outside for by in NEIGHBORS))


def _step(voxel: tuple[int, int, int], by: tuple[int, int, int]) -> tuple[int, int, int]:
    return (voxel[0] + by[0], voxel[1] + by[1], voxel[2] + by[2])


def _encode(voxels: list[tuple[int, int, int]]) -> str:
    """Little-endian int16 triplets, base64: six bytes a voxel."""
    indices = [index for voxel in voxels for index in voxel]
    return base64.b64encode(struct.pack(f"<{len(indices)}h", *indices)).decode()


@functools.cache
def read(variant: str) -> dict[str, Any] | None:
    """The committed envelope of `variant`, or `None` for one with none; read once, since it changes only with an
    update."""
    path = path_of(variant=variant)
    return json.loads(path.read_text()) if path.is_file() else None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--variant", action="append", help="a variant to compute, e.g. openyam/v2 (default: every one)")
    parser.add_argument(
        "--samples", type=int, default=DEFAULT_SAMPLES, help=f"poses sampled per arm (default: {DEFAULT_SAMPLES})"
    )
    args = parser.parse_args()
    REACH_DIR.mkdir(exist_ok=True)
    for variant in args.variant or variants():
        print(f"sampling {args.samples} poses of {variant}")
        start_s = time.monotonic()
        envelope = generate(variant=variant, samples=args.samples)
        path = path_of(variant=variant)
        path.write_text(json.dumps(envelope, indent=1) + "\n")
        # Six bytes a voxel, base64 four characters to three bytes.
        points = ", ".join(f"{arm['joint']} {len(arm['voxels']) // 8} of {arm['reached']}" for arm in envelope["arms"])
        print(f"wrote {path.name} in {time.monotonic() - start_s:.0f} s, {path.stat().st_size // 1024} KiB: {points}")


if __name__ == "__main__":
    main()
