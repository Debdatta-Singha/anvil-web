"""Burn-in: every joint driven to its limits and through combined poses, over and over, so a cable that snags or a
connector that drops out shows itself, and the run says exactly where.

The workcell picks the sequence: one per openarm version, and for a yam where it is bolted down. The `table` mount, the
default, keeps every link above the table top; `stand` also reaches below the base, which only an arm on a stand has
room for. Two yams share a frame with a pole between them, so on either mount they never reach inward across it.
`tests/test_burn_in.py` holds every pose, and every way between them, clear of the robot itself and of the keep-outs
each mount draws. Every pose is one trajectory to rest, timed by its largest joint travel at the joint speed, and the
grippers open and close on alternate poses. A duration and a cycle count stop the run at the end of a pose, whichever
comes first; with neither it runs until it is stopped.

Nothing homes: rest — every joint at zero, where the limp arms sit — is where every run starts and ends. A robot that is
homed is dehomed to rest first; the first leg goes from there straight to the start pose, and however the run ends the
arms stop where they are and go straight back to rest.

Nothing stops a run on its own: a drive that stops reporting Enabled, or a joint further than the error limit off its
target, is said with the pose, the cycle, the joint and what it saw, and the run goes on. A gripper is judged against
a limit of its own, since a grip assist can hold it off its target by design. Freezing on a fault or on an error makes
either one freeze the run instead: the arms stop where they actually are, drives on, rather than pushing on toward the
target, and resume goes on with the pose, once every drive is Enabled again. A line per pose says how it went, and the
account says the first fault and the pose it came on, the worst tracking error per joint, the range each joint reached
against what the sequence asked for, and the hottest each drive ran.
"""

import logging
import math
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum

import anvil.control
import anvil.workcell

from .models import ApiError, BurnInActuator, BurnInStart, BurnInStatus

# --- what a run is paced by ---
# The shortest a pose is timed: the gripper's whole stroke rides every pose, and a small joint move would otherwise
# slam it.
MIN_POSE_S = 2.0
# A pause stops every joint from wherever it is, at constant deceleration, over this long.
BRAKE_S = 0.25
# How often the run is polled: the loop's latest read, the faults judged, the next pose sent.
POLL_HZ = 50.0
# The way back to rest is one trajectory; its ceiling, past the longest leg at the slowest speed a run takes.
LEAVE_TIMEOUT_S = 120.0
ENABLED = "Enabled"
# The run's lines a page is shown, newest last.
RECENT_LINES = 200

logger = logging.getLogger(__name__)

# --- the sequences ---
# A pose is one tuple per arm in actuator order, each chain joint in that arm's own frame, degrees: the right arm's
# column is already the mirror image where a joint is reflected. Grippers are not in the tables; they cycle.

OPENARM_V1 = [
    # Safe start.
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # J1 shoulder yaw to ±135°, one arm at a time.
    ((135, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((-135, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (135, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (-135, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # J1 both arms at once, to load the base asymmetrically: the four sign pairs cover every front/back combination.
    ((135, 0, 0, 0, 0, 0, 0), (135, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((-135, 0, 0, 0, 0, 0, 0), (-135, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((135, 0, 0, 0, 0, 0, 0), (-135, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((-135, 0, 0, 0, 0, 0, 0), (135, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # J2 shoulder pitch, one arm at a time. Inward, toward the pedestal, is the small end: +10° left, -10° right, and
    # only ever with J1 yawed 28.6° clear first. The big outward swing to 190° points away from it, so J1 stays at 0.
    ((0, -190, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((28.6, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((28.6, 10, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 190, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (-28.6, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (-28.6, -10, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # J2 both arms at once, one in front and one behind.
    ((28.6, -190, 0, 0, 0, 0, 0), (28.6, 190, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # Both inward, J1 the same sign on both: one front, one behind, both yawed clear of the pedestal.
    ((-28.6, 0, 0, 0, 0, 0, 0), (-28.6, 0, 0, 0, 0, 0, 0)),
    ((-28.6, 10, 0, 0, 0, 0, 0), (-28.6, -10, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # Left outward, right inward: the right yawed clear, the pair, back, reset.
    ((0, 0, 0, 0, 0, 0, 0), (28.6, 0, 0, 0, 0, 0, 0)),
    ((0, -190, 0, 0, 0, 0, 0), (28.6, -10, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (28.6, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # Left inward, right outward.
    ((-28.6, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((-28.6, 10, 0, 0, 0, 0, 0), (0, 190, 0, 0, 0, 0, 0)),
    ((-28.6, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # J3 upper-arm roll to ±90°, mirrored, elbow straight.
    ((0, 0, 90, 0, 0, 0, 0), (0, 0, -90, 0, 0, 0, 0)),
    ((0, 0, -90, 0, 0, 0, 0), (0, 0, 90, 0, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # J3 rolled under mid-range shoulder, elbow and wrist. J2 pitched 68.8° outward keeps the rolled grippers off the
    # centerline, the pedestal and each other; the same goes for every combined pose below.
    ((22.9, -68.8, 80.2, 57.3, 22.9, 11.5, 22.9), (-22.9, 68.8, -80.2, 57.3, -22.9, -11.5, -22.9)),
    ((-22.9, -68.8, -80.2, 68.8, -22.9, 11.5, -22.9), (22.9, 68.8, 80.2, 68.8, 22.9, -11.5, 22.9)),
    # J4 elbow to 140°, both arms.
    ((0, 0, 0, 140, 0, 0, 0), (0, 0, 0, 140, 0, 0, 0)),
    # J4 bent under mid-range motion of the others.
    ((22.9, -68.8, 28.6, 114.6, 28.6, 17.2, 28.6), (-22.9, 68.8, -28.6, 114.6, -28.6, -17.2, -28.6)),
    ((-22.9, -68.8, -28.6, 103.1, -28.6, 17.2, -28.6), (22.9, 68.8, 28.6, 103.1, 28.6, -17.2, 28.6)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # J3 and J4 together with the wrist neutral, and a little J1.
    ((28.6, -68.8, 74.5, 114.6, 0, 0, 0), (-28.6, 68.8, -74.5, 114.6, 0, 0, 0)),
    ((-28.6, -68.8, -74.5, 85.9, 0, 0, 0), (28.6, 68.8, 74.5, 85.9, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # J5, J6 and J7 to ±90°, ±45° and ±90° together, mirrored: distal, so little to hit. With J5 and J7 both at 90°,
    # J6 past about 40° folds link7 into link5, so that side stops at 35°.
    ((0, 0, 0, 0, 90, 35, 90), (0, 0, 0, 0, -90, -35, -90)),
    # J7 stops at 60° on the wrist turned this way: at 90° the gripper's body and wrist camera come within a few tenths
    # of a millimeter of link5.
    ((0, 0, 0, 0, -90, -45, -60), (0, 0, 0, 0, 90, 45, 60)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # The wrist both ways with the elbow held at 90°.
    ((0, -57.3, 0, 90, 57.3, 34.4, 57.3), (0, 57.3, 0, 90, -57.3, -34.4, -57.3)),
    ((0, -57.3, 0, 90, -57.3, -34.4, -57.3), (0, 57.3, 0, 90, 57.3, 34.4, 57.3)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # Whole-body poses, many joints at once, to wring out the cable routing; elbows bent.
    ((40.1, -68.8, 68.8, 114.6, 90, 35, 90), (-40.1, 68.8, -68.8, 114.6, -90, -35, -90)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((57.3, -80.2, -57.3, 126.1, -90, 34.4, -60), (-57.3, 80.2, 57.3, 126.1, 90, -34.4, 60)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((-34.4, -68.8, 74.5, 108.9, 90, -45, 90), (34.4, 68.8, -74.5, 108.9, -90, 45, -90)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
]

# v1's sequence but where joint_6 is engaged: v2's J6 flexes laterally over a handed range, -45° to 70° on the left
# and its mirror on the right, so its poses take each end; and the whole-body poses keep the elbows near straight.
OPENARM_V2 = [
    *OPENARM_V1[:33],
    # J2 eased 5.7° outward before the roll, so the rolled arm clears the pedestal.
    ((0, -5.7, 0, 0, 0, 0, 0), (0, 5.7, 0, 0, 0, 0, 0)),
    ((0, -5.7, 90, 0, 0, 0, 0), (0, 5.7, -90, 0, 0, 0, 0)),
    ((0, 0, -90, 0, 0, 0, 0), (0, 0, 90, 0, 0, 0, 0)),
    *OPENARM_V1[36:43],
    ((28.6, -74.5, 74.5, 114.6, 0, 0, 0), (-28.6, 74.5, -74.5, 114.6, 0, 0, 0)),
    ((-28.6, -74.5, -74.5, 85.9, 0, 0, 0), (28.6, 74.5, 74.5, 85.9, 0, 0, 0)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    # The wrist with J2 28.6° outward, lifting the deflected grippers clear of the pedestal: J6 to its 45° end, and the
    # other way only to 35°, where link7 still clears link5 with J5 and J7 at 90°.
    # J6 stops at 25° here: at 35° the gripper's collision pieces read as touching link5, 4 mm clear in the meshes.
    ((0, -28.6, 0, 0, 90, 25, 90), (0, 28.6, 0, 0, -90, -25, -90)),
    ((0, -28.6, 0, 0, -90, -45, -90), (0, 28.6, 0, 0, 90, 45, 90)),
    *OPENARM_V1[48:52],
    ((40.1, -68.8, 68.8, 22.9, 90, 28.6, 90), (-40.1, 68.8, -68.8, 22.9, -90, -28.6, -90)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((57.3, -80.2, -57.3, 28.6, -90, 22.9, -90), (-57.3, 80.2, 57.3, 28.6, 90, -22.9, 90)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
    ((-34.4, -68.8, 74.5, 17.2, 90, -28.6, 90), (34.4, 68.8, -74.5, 17.2, -90, 28.6, -90)),
    ((0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 0, 0, 0)),
]

# The yam's neutral, arm out and up, which every single-joint move starts from and returns to, so one joint moves at
# a time. The column under the base is round: reaching out and down past it is fine, curling back into it is not.
YAM_NEUTRAL = (0, 57.3, 68.8, 0, 0, 0)

# One yam at a table: nothing goes below the table top.
OPENYAM_TABLE = [
    (YAM_NEUTRAL,),
    # J1 base yaw to -225° and 90°, the arm held out so it swings clear of the column.
    ((-225, 57.3, 68.8, 0, 0, 0),),
    ((90, 57.3, 68.8, 0, 0, 0),),
    (YAM_NEUTRAL,),
    # J2 shoulder pitch to 0° and 190°: 210° is its limit, but that end goes below the table, and J3 and J4 bent to
    # 229.2° and 57.3° keep the gripper above it.
    ((0, 0, 68.8, 0, 0, 0),),
    (YAM_NEUTRAL,),
    ((0, 190, 229.2, 57.3, 0, 0),),
    (YAM_NEUTRAL,),
    # J3 elbow to 0°, J2 at 17.2° and J4 bent to 57.3° keeping the gripper above the table; then to 230°, J2 at 85.9°
    # so the forearm folds high and behind, clear of the upper arm and the column.
    ((0, 17.2, 68.8, 0, 0, 0),),
    ((0, 17.2, 0, 57.3, 0, 0),),
    ((0, 85.9, 230, 0, 0, 0),),
    (YAM_NEUTRAL,),
    # J4, J5 and J6 to both ends from neutral: distal, so little to hit.
    ((0, 57.3, 68.8, -95, 0, 0),),
    ((0, 57.3, 68.8, 95, 0, 0),),
    ((0, 57.3, 68.8, 0, -90, 0),),
    ((0, 57.3, 68.8, 0, 90, 0),),
    ((0, 57.3, 68.8, 0, 0, -135),),
    ((0, 57.3, 68.8, 0, 0, 105),),
    (YAM_NEUTRAL,),
    # Whole-arm poses for the cable routing: many joints at once, J1 varied, still reaching outward.
    ((57.3, 85.9, 114.6, 57.3, 57.3, 57.3),),
    (YAM_NEUTRAL,),
    ((-171.9, 51.6, 137.5, 80.2, 45.8, 57.3),),
    (YAM_NEUTRAL,),
    ((45.8, 126.1, 149, -68.8, 68.8, -114.6),),
    (YAM_NEUTRAL,),
    ((-85.9, 91.7, 57.3, 85.9, -80.2, 85.9),),
    (YAM_NEUTRAL,),
]

# The wrist worked while the arm hangs below its base, one way round. J5 stops at 75°: at 90° the wrist camera comes
# within a few tenths of a millimeter of link_4, and the gripper body within one.
WRIST_HUNG = (0, 180, 90, 60, 75, 105)

# One yam on a stand, with room below its base: J2 and J3 to their full travel, then reaching down below the base
# every way round, the wrist worked while it hangs there.
OPENYAM_STAND = [
    *OPENYAM_TABLE[:6],
    # J2 to its 210° end folds the arm right over; J3 bent to 126.1° keeps the gripper reaching outward, below the
    # base but clear of the column.
    ((0, 210, 126.1, 0, 0, 0),),
    (YAM_NEUTRAL,),
    ((0, 57.3, 0, 0, 0, 0),),
    *OPENYAM_TABLE[10:],
    ((0, 180, 90, 0, 0, 0),),
    ((0, 210, 120, 0, 0, 0),),
    (WRIST_HUNG,),
    ((0, 180, 90, -60, -90, -135),),
    (YAM_NEUTRAL,),
    ((90, 180, 90, 0, 0, 0),),
    ((-90, 180, 90, 0, 0, 0),),
    ((-180, 180, 90, 0, 0, 0),),
    (YAM_NEUTRAL,),
]

# OpenYAM v2 is v1's arm with joint_1's travel -150° to 180° rather than -225° to 90°, so its sequences are v1's with
# joint_1's ends moved to v2's and the two poses past -150° brought inside it: the whole-arm reach at -114.6°, and the
# reach below the base at 180°, the same yaw as -180° the other way round.
OPENYAM_V2_TABLE = [
    (YAM_NEUTRAL,),
    ((-150, 57.3, 68.8, 0, 0, 0),),
    ((180, 57.3, 68.8, 0, 0, 0),),
    *OPENYAM_TABLE[3:21],
    ((-114.6, 51.6, 137.5, 80.2, 45.8, 57.3),),
    *OPENYAM_TABLE[22:],
]
# v2's base plate, turned a quarter turn under the arm, meets link_2 with joint_2 at its 210° end, so a v2 on a stand
# folds over to 200°, clear by 6 mm.
V2_FOLD_DEG = 200


def _folded_short(poses: list[tuple[tuple[float, ...], ...]]) -> list[tuple[tuple[float, ...], ...]]:
    """`poses` with every arm's joint_2 at most `V2_FOLD_DEG`."""
    return [tuple((j1, min(j2, V2_FOLD_DEG), *rest) for j1, j2, *rest in pose) for pose in poses]


OPENYAM_V2_STAND = _folded_short(
    poses=[
        *OPENYAM_V2_TABLE[:3],
        *OPENYAM_STAND[3:20],
        OPENYAM_V2_TABLE[21],
        *OPENYAM_STAND[21:33],
        ((180, 180, 90, 0, 0, 0),),
        *OPENYAM_STAND[34:],
    ]
)

# Two yams on the frame at a table, the pole standing between them. J1 only goes a quarter turn either way, so an arm
# stopped anywhere comes home without sweeping through the other or the pole; the arms held up swinging it.
OPENYAM_BIMANUAL_TABLE = [
    (YAM_NEUTRAL, YAM_NEUTRAL),
    ((0, 90, 180, 0, 0, 0), (0, 90, 180, 0, 0, 0)),
    ((-90, 90, 180, 0, 0, 0), (-45, 90, 180, 0, 0, 0)),
    ((45, 90, 180, 0, 0, 0), (90, 90, 180, 0, 0, 0)),
    ((0, 90, 180, 0, 0, 0), (0, 90, 180, 0, 0, 0)),
    *[(pose, pose) for (pose,) in OPENYAM_TABLE[3:19]],
    # The whole-arm poses with J1 mirrored, each arm yawed away from the other.
    ((57.3, 85.9, 114.6, 57.3, 57.3, 57.3), (-57.3, 85.9, 114.6, 57.3, 57.3, 57.3)),
    (YAM_NEUTRAL, YAM_NEUTRAL),
    ((0, 51.6, 137.5, 80.2, 45.8, 57.3), (0, 51.6, 137.5, 80.2, 45.8, 57.3)),
    (YAM_NEUTRAL, YAM_NEUTRAL),
    ((57.3, 126.1, 149, -68.8, 68.8, -114.6), (-57.3, 126.1, 149, -68.8, 68.8, -114.6)),
    (YAM_NEUTRAL, YAM_NEUTRAL),
    ((57.3, 91.7, 57.3, 85.9, -80.2, 85.9), (-57.3, 91.7, 57.3, 85.9, -80.2, 85.9)),
    (YAM_NEUTRAL, YAM_NEUTRAL),
]

# Two yams on the frame on a stand: the table's sequence, then reaching down below the bases, forward and outward,
# never inward, where the pole and the crossbar are. +J1 turns either arm toward the left, so outward is +J1 on the
# left arm and -J1 on the right.
OPENYAM_BIMANUAL_STAND = [
    *OPENYAM_BIMANUAL_TABLE,
    ((0, 180, 90, 0, 0, 0), (0, 180, 90, 0, 0, 0)),
    ((0, 210, 120, 0, 0, 0), (0, 210, 120, 0, 0, 0)),
    (WRIST_HUNG, (0, 180, 90, -60, -90, -135)),
    ((0, 180, 90, -60, -90, -135), WRIST_HUNG),
    (YAM_NEUTRAL, YAM_NEUTRAL),
    ((90, 180, 90, 0, 0, 0), (-90, 180, 90, 0, 0, 0)),
    ((90, 210, 120, 0, 0, 0), (-90, 210, 120, 0, 0, 0)),
    (YAM_NEUTRAL, YAM_NEUTRAL),
]
OPENYAM_V2_BIMANUAL_STAND = _folded_short(poses=OPENYAM_BIMANUAL_STAND)


@dataclass(frozen=True)
class Sequence:
    """A burn-in sequence: its poses, and which alternate poses each arm's gripper opens on."""

    name: str
    poses_deg: list[tuple[tuple[float, ...], ...]]
    # Per arm, the parity of the poses its gripper opens on; it closes on the rest.
    opens_on: tuple[int, ...]


# By the arms' variant, how many there are, and the mount; a robot whose sequence does not depend on the mount is
# keyed `None`.
SEQUENCES = {
    # The openarm's hands in opposite phase, one opening as the other closes.
    ("openarm/v1", 2, None): Sequence(name="openarm v1", poses_deg=OPENARM_V1, opens_on=(1, 0)),
    ("openarm/v2", 2, None): Sequence(name="openarm v2", poses_deg=OPENARM_V2, opens_on=(1, 0)),
    ("openyam/v1", 2, "table"): Sequence(name="two yams at a table", poses_deg=OPENYAM_BIMANUAL_TABLE, opens_on=(1, 1)),
    ("openyam/v1", 2, "stand"): Sequence(name="two yams on a stand", poses_deg=OPENYAM_BIMANUAL_STAND, opens_on=(1, 1)),
    ("openyam/v1", 1, "table"): Sequence(name="a yam at a table", poses_deg=OPENYAM_TABLE, opens_on=(1,)),
    ("openyam/v1", 1, "stand"): Sequence(name="a yam on a stand", poses_deg=OPENYAM_STAND, opens_on=(1,)),
    # A pair never takes joint_1 past a quarter turn, inside both versions' travel, so v2 pairs run v1's, folded short
    # on a stand.
    ("openyam/v2", 2, "table"): Sequence(name="two yams at a table", poses_deg=OPENYAM_BIMANUAL_TABLE, opens_on=(1, 1)),
    ("openyam/v2", 2, "stand"): Sequence(
        name="two v2 yams on a stand", poses_deg=OPENYAM_V2_BIMANUAL_STAND, opens_on=(1, 1)
    ),
    ("openyam/v2", 1, "table"): Sequence(name="a v2 yam at a table", poses_deg=OPENYAM_V2_TABLE, opens_on=(1,)),
    ("openyam/v2", 1, "stand"): Sequence(name="a v2 yam on a stand", poses_deg=OPENYAM_V2_STAND, opens_on=(1,)),
}
DEFAULT_MOUNT = "table"


def robot_key(robot_config: anvil.workcell.RobotConfig) -> tuple[str, int]:
    """What picks a robot's sequences: its arms' variant and how many there are. Refused for a robot with leader
    arms, whose sequences are not written, or with arms of more than one variant."""
    if any(arm.role == anvil.workcell.Role.LEADER for arm in robot_config.arms):
        message = (
            "burn-in runs on follower arms only; save the workcell without leader arms with PUT /workcell (Quest "
            "control in Robot & control) first"
        )
        raise ApiError(status_code=422, code="no_sequence", message=message)
    variants = {arm.description.variant for arm in robot_config.arms}
    if len(variants) != 1:
        message = f"burn-in runs on arms of one variant; this robot has {', '.join(sorted(variants))}"
        raise ApiError(status_code=422, code="no_sequence", message=message)
    return variants.pop(), len(robot_config.arms)


def mounts_for(robot_config: anvil.workcell.RobotConfig) -> list[str | None]:
    """The mounts there is a sequence for on this robot: `[None]` for one with a single sequence, none for one with
    no sequence at all."""
    variant, arms = robot_key(robot_config=robot_config)
    return [mount for (known, count, mount) in SEQUENCES if (known, count) == (variant, arms)]


def sequence_for(robot_config: anvil.workcell.RobotConfig, mount: str | None) -> Sequence:
    """The sequence for this robot bolted down on `mount`, `None` for the default; refused, naming the ones there are,
    for a robot or a mount that has none."""
    variant, arms = robot_key(robot_config=robot_config)
    mounts = mounts_for(robot_config=robot_config)
    if not mounts:
        shipped = ", ".join(sorted({f"{count} x {known}" for known, count, _ in SEQUENCES}))
        message = f"no burn-in sequence for {arms} x {variant}; there is one for {shipped}"
        raise ApiError(status_code=422, code="no_sequence", message=message)
    if mounts == [None]:
        if mount is not None:
            message = f"the mount is for a yam; {variant} has one sequence, so leave it out"
            raise ApiError(status_code=422, code="no_sequence", message=message)
        return SEQUENCES[variant, arms, None]
    mount = mount or DEFAULT_MOUNT
    if mount not in mounts:
        message = f"{arms} x {variant} has no sequence for the {mount} mount; it has one for {' or '.join(mounts)}"
        raise ApiError(status_code=422, code="no_sequence", message=message)
    return SEQUENCES[variant, arms, mount]


def pose_targets(sequence: Sequence, robot_config: anvil.workcell.RobotConfig) -> list[list[float]]:
    """Every pose as the wire takes it, radians per actuator, the grippers at their open or closed angle.

    Refuses a pose that does not fit the robot, or that asks a joint past the limits its description states, naming
    the pose, the joint and both numbers: a limit the controller would clamp is a sequence that no longer matches the
    arm.
    """
    # Each read of the robot's facts crosses into the SDK, so each is read once rather than once a pose.
    arms = [_ArmFacts.of(arm=arm) for arm in robot_config.arms]
    num_actuators = robot_config.num_actuators
    targets = []
    for index, pose_deg in enumerate(sequence.poses_deg):
        if len(pose_deg) != len(arms):
            message = f"{sequence.name} pose {index} states {len(pose_deg)} arms; the robot has {len(arms)}"
            raise ApiError(status_code=422, code="no_sequence", message=message)
        q = [0.0] * num_actuators
        for arm, joints_deg, opens_on in zip(arms, pose_deg, sequence.opens_on, strict=True):
            if len(joints_deg) != len(arm.joints):
                message = (
                    f"{sequence.name} pose {index} states {len(joints_deg)} joints; {arm.name} has {len(arm.joints)}"
                )
                raise ApiError(status_code=422, code="no_sequence", message=message)
            for actuator, (joint, low_deg, high_deg), deg in zip(
                arm.chain_actuators, arm.joints, joints_deg, strict=True
            ):
                if not low_deg <= deg <= high_deg:
                    message = (
                        f"{sequence.name} pose {index} asks {arm.name} {joint} for {deg}°, outside its "
                        f"[{low_deg}°, {high_deg}°]; this sequence is not written for {arm.variant}"
                    )
                    raise ApiError(status_code=422, code="no_sequence", message=message)
                q[actuator] = math.radians(deg)
            if arm.gripper is not None:
                actuator, open_rad, closed_rad = arm.gripper
                q[actuator] = open_rad if index % 2 == opens_on else closed_rad
        targets.append(q)
    return targets


@dataclass(frozen=True)
class _ArmFacts:
    """What `pose_targets` reads of one arm: each chain joint's name and travel, and its gripper's actuator with the
    open and closed angles, if it has one."""

    name: str
    variant: str
    chain_actuators: list[int]
    joints: list[tuple[str, float, float]]
    gripper: tuple[int, float, float] | None

    @classmethod
    def of(cls, arm: anvil.workcell.ArmConfig) -> "_ArmFacts":
        description = arm.description
        gripper_map, gripper_actuator = description.gripper_map, arm.gripper_actuator
        return cls(
            name=arm.name,
            variant=description.variant,
            chain_actuators=arm.chain_actuators,
            joints=[(joint.name, *arm_limits_deg(joint=joint, side=arm.side)) for joint in description.joints],
            gripper=None
            if gripper_map is None or gripper_actuator is None
            else (gripper_actuator, gripper_map.open_rad, gripper_map.closed_rad),
        )


def arm_limits_deg(joint: anvil.workcell.JointDescription, side: anvil.workcell.Side | None) -> tuple[float, float]:
    """A joint's travel as the arm on `side` sees it: a reflected joint's negates on the right."""
    low_deg, high_deg = joint.limits_deg
    if joint.reflected and side == anvil.workcell.Side.RIGHT:
        return -high_deg, -low_deg
    return low_deg, high_deg


# --- the run ---


@dataclass(frozen=True)
class Fault:
    """Something gone wrong on one actuator: its drive not Enabled, or tracking further off than allowed."""

    actuator: int
    status: str
    error_rad: float


def new_faults(
    status_names: list[str], q_error_rad: list[float], max_error_rad: list[float], down: set[int], over: set[int]
) -> list[Fault]:
    """Each actuator whose drive has stopped reporting Enabled, then each Enabled one further than its `max_error_rad`
    off its target, leaving out the actuators in `down` and `over`, which were said already."""
    faults = [
        Fault(actuator=actuator, status=status, error_rad=q_error_rad[actuator])
        for actuator, status in enumerate(status_names)
        if status != ENABLED and actuator not in down
    ]
    faults += [
        Fault(actuator=actuator, status=ENABLED, error_rad=error_rad)
        for actuator, error_rad in enumerate(q_error_rad)
        if status_names[actuator] == ENABLED and abs(error_rad) > max_error_rad[actuator] and actuator not in over
    ]
    return faults


def brake_target(q_rad: list[float], qd_radps: list[float]) -> list[float]:
    """Where each actuator comes to rest decelerating constantly from `qd_radps` over BRAKE_S: half the distance that
    speed would cover. From the wire's target and velocity, the trajectory controller's cubic to here at rest is
    exactly that ramp down, for a chain joint; a gripper's wire velocity is always zero, so it is stopped where it is
    and settles back to there. From the measured state it is where the arm itself stops, so an arm held up by
    something is held where it is rather than pushed on toward its target."""
    return [q + qd * BRAKE_S / 2 for q, qd in zip(q_rad, qd_radps, strict=True)]


class Mode(StrEnum):
    RUN = "running"
    PAUSE = "paused"
    FREEZE = "frozen"


class BurnIn:
    """The sequence played over the robot's joint_trajectory controller, one pass of `poll` at a time.

    Every command is one waypoint at rest from wherever the controller is: a pose, or a brake. A pose finishing while
    running is the next one's cue; while paused or frozen nothing follows it.
    """

    def __init__(  # noqa: PLR0913, PLR0917  what it runs, on what, and the two ways it says how it goes
        self,
        runtime: anvil.control.Runtime,
        robot_config: anvil.workcell.RobotConfig,
        sequence: Sequence,
        start: BurnInStart,
        report: Callable[[str], None],
        show: Callable[[str], None],
    ) -> None:
        self.runtime = runtime
        self.robot_config = robot_config
        self.sequence = sequence
        # What a run says: `report` what the journal keeps too, `show` its progress, for the page alone.
        self.report = report
        self.show = show
        self.targets = pose_targets(sequence=sequence, robot_config=robot_config)
        self.num_actuators = robot_config.num_actuators
        # A drive the robot came up without is never driven: nothing it reads is a fault, and no joint is judged by it.
        driven = runtime.latest().driven
        self.undriven = {actuator for actuator in range(self.num_actuators) if not driven[actuator]}
        self.chain_actuators = [
            actuator for arm in robot_config.arms for actuator in arm.chain_actuators if actuator not in self.undriven
        ]
        self.actuator_names = robot_config.layout().actuator_names
        self.joint_speed_radps = math.radians(start.joint_speed_dps)
        grippers = {arm.gripper_actuator for arm in robot_config.arms if arm.gripper_actuator is not None}
        self.max_error_rad = [
            math.radians(start.gripper_max_error_deg if actuator in grippers else start.max_error_deg)
            for actuator in range(self.num_actuators)
        ]
        self.freeze_on_fault = start.freeze_on_fault
        self.freeze_on_error = start.freeze_on_error
        self.cycles = start.cycles
        self.duration_s = start.duration_s

        self.pose_count = start.start_pose
        self.mode = Mode.RUN
        self.in_flight = False
        # Whether what is in flight is a pose, rather than a brake, which arrives nowhere.
        self.leg_is_pose = False
        self.sent_after_seq = 0
        # Time spent running, which is what the duration counts; paused and frozen time is not.
        self.run_s = 0.0
        self.last_poll_s = time.monotonic()
        self.poses_done = 0
        self.first_fault = ""
        self.faults = 0
        self.freezes = 0
        # The actuators already said: drives down until they report Enabled again, joints off target until the next
        # pose.
        self.down: set[int] = set()
        self.over: set[int] = set()
        self.q_min_rad = [math.inf] * self.num_actuators
        self.q_max_rad = [-math.inf] * self.num_actuators
        self.asked_min_rad = [math.inf] * self.num_actuators
        self.asked_max_rad = [-math.inf] * self.num_actuators
        self.peak_error_rad = [0.0] * self.num_actuators
        self.pose_error_rad = [0.0] * self.num_actuators
        self.peak_mos_c = [0] * self.num_actuators
        self.peak_rotor_c = [0] * self.num_actuators
        self.snapshot = self.runtime.latest()
        self.send_pose()

    @property
    def pose(self) -> int:
        return self.pose_count % len(self.targets)

    @property
    def cycle(self) -> int:
        return self.pose_count // len(self.targets) + 1

    def where(self) -> str:
        return f"pose {self.pose + 1} of {len(self.targets)} cycle {self.cycle}"

    def poll(self) -> bool:
        """One pass: the snapshot read, the faults judged, the next pose sent. False once the run is over."""
        now_s = time.monotonic()
        if self.mode == Mode.RUN:
            self.run_s += now_s - self.last_poll_s
        self.last_poll_s = now_s
        snapshot = self.runtime.latest()
        self.snapshot = snapshot
        trace = snapshot.trace
        q_error_rad = trace.q_error[: self.num_actuators]
        # The range is sampled here rather than read off the runtime's since-activation one, which the dehome before
        # the first pose may be part of; a joint at the end of its travel is at rest, so a poll lands on it.
        for actuator in range(self.num_actuators):
            self.pose_error_rad[actuator] = max(self.pose_error_rad[actuator], abs(q_error_rad[actuator]))
            self.peak_error_rad[actuator] = max(self.peak_error_rad[actuator], abs(q_error_rad[actuator]))
            self.peak_mos_c[actuator] = max(self.peak_mos_c[actuator], snapshot.temp_mos_c[actuator])
            self.peak_rotor_c[actuator] = max(self.peak_rotor_c[actuator], snapshot.temp_rotor_c[actuator])
            self.q_min_rad[actuator] = min(self.q_min_rad[actuator], snapshot.q[actuator])
            self.q_max_rad[actuator] = max(self.q_max_rad[actuator], snapshot.q[actuator])

        status_names = snapshot.status_names[: self.num_actuators]
        for actuator in sorted(self.down):
            if status_names[actuator] == ENABLED:
                self.down.discard(actuator)
                self.report(f"{self.actuator_names[actuator]} Enabled again at {self.where()}")
        faults = new_faults(
            status_names=status_names,
            q_error_rad=q_error_rad,
            max_error_rad=self.max_error_rad,
            down=self.down | self.undriven,
            over=self.over | self.undriven,
        )
        for fault in faults:
            self.say(fault=fault)
        if self.mode == Mode.FREEZE and faults:
            return True
        if not (self.in_flight and trace.command_seq > self.sent_after_seq and trace.done):
            return True
        self.in_flight = False
        if self.mode != Mode.RUN:
            self.show(f"holding at {self.where()}")
            return True
        return self.advance()

    def advance(self) -> bool:
        """A pose reached while running: counted, and the next one sent. False once the run is over."""
        self.pose_done()
        # Counted on only once another pose is sent, so a finished run reports the last pose it reached.
        if self.cycles is not None and self.pose_count + 1 >= self.cycles * len(self.targets):
            self.report(f"{self.cycles} cycles done")
            return False
        if self.duration_s is not None and self.run_s >= self.duration_s:
            self.report(f"{self.duration_s:g} s done")
            return False
        self.pose_count += 1
        self.send_pose()
        return True

    def pause(self) -> None:
        """Brakes to rest within BRAKE_S and holds there; refused unless running."""
        if self.mode != Mode.RUN:
            raise ApiError(status_code=409, code="not_running", message=f"the burn-in is {self.mode}, not running")
        self.brake()
        self.mode = Mode.PAUSE
        self.report(f"paused at {self.where()}")

    def resume(self) -> None:
        """Goes on with the pose it stopped on; a frozen run only once every drive it drives is Enabled again."""
        if self.mode == Mode.RUN:
            raise ApiError(status_code=409, code="running", message="the burn-in is running already")
        if self.mode == Mode.FREEZE:
            names = self.snapshot.status_names
            down = [
                f"{self.actuator_names[actuator]} {status}"
                for actuator, status in enumerate(names)
                if status != ENABLED and actuator not in self.undriven
            ]
            if down:
                message = f"still frozen, not every drive is Enabled: {', '.join(down)}"
                raise ApiError(status_code=409, code="drives_down", message=message)
        self.mode = Mode.RUN
        self.report(f"resumed at {self.where()}")
        self.send_pose()

    def send(self, q_rad: list[float], duration_s: float, snapshot: anvil.control.Snapshot) -> None:
        """One waypoint at rest, `duration_s` from wherever the controller is; `snapshot` is the one it was planned
        from, so a pickup after it is this command's."""
        point = anvil.control.Waypoint(time_from_start_s=duration_s, q=q_rad)
        self.sent_after_seq = snapshot.trace.command_seq
        self.runtime.send_command(
            command=anvil.control.JointTrajectoryCommand(num_actuators=self.num_actuators, points=[point])
        )
        self.in_flight = True

    def send_pose(self) -> None:
        """The current pose, timed by the largest chain-joint travel from the controller's target to it."""
        snapshot = self.runtime.latest()
        target_rad = self.targets[self.pose]
        self.leg_is_pose = True
        for actuator in self.chain_actuators:
            self.asked_min_rad[actuator] = min(self.asked_min_rad[actuator], target_rad[actuator])
            self.asked_max_rad[actuator] = max(self.asked_max_rad[actuator], target_rad[actuator])
        self.pose_error_rad = [0.0] * self.num_actuators
        self.over = set()
        wire_rad = snapshot.q_commanded
        duration_s = self.leg_s(from_rad=wire_rad, to_rad=target_rad)
        self.send(q_rad=target_rad, duration_s=duration_s, snapshot=snapshot)

    def brake(self) -> None:
        """Every chain joint to rest from the wire's latest target and how fast it moves, over BRAKE_S; every gripper
        where it is."""
        snapshot = self.runtime.latest()
        motor_cmds = snapshot.robot_command.actuators[: self.num_actuators]
        target_rad = brake_target(
            q_rad=[motor_cmd.position for motor_cmd in motor_cmds],
            qd_radps=[motor_cmd.velocity for motor_cmd in motor_cmds],
        )
        self.send(q_rad=target_rad, duration_s=BRAKE_S, snapshot=snapshot)
        self.leg_is_pose = False

    def hold_measured(self) -> None:
        """Every actuator to rest from where the drives measure it and how fast, over BRAKE_S."""
        snapshot = self.runtime.latest()
        target_rad = brake_target(q_rad=snapshot.q[: self.num_actuators], qd_radps=snapshot.qd[: self.num_actuators])
        self.send(q_rad=target_rad, duration_s=BRAKE_S, snapshot=snapshot)
        self.leg_is_pose = False

    def leave(self) -> None:
        """Out of the sequence the way in, from wherever the run ended: stopped, then straight back to rest, the
        description's first home row."""
        snapshot = self.runtime.latest()
        motor_cmds = snapshot.robot_command.actuators[: self.num_actuators]
        stopped_rad = brake_target(
            q_rad=[motor_cmd.position for motor_cmd in motor_cmds],
            qd_radps=[motor_cmd.velocity for motor_cmd in motor_cmds],
        )
        rest_rad = self.robot_config.dehome_trajectory(from_q=snapshot.q).points[-1].q[: self.num_actuators]
        self.report("stopping, then back to rest")
        for target_rad, duration_s in (
            (stopped_rad, BRAKE_S),
            (rest_rad, self.leg_s(from_rad=stopped_rad, to_rad=rest_rad)),
        ):
            point = anvil.control.Waypoint(time_from_start_s=duration_s, q=target_rad)
            command = anvil.control.JointTrajectoryCommand(num_actuators=self.num_actuators, points=[point])
            self.runtime.controller(kind=anvil.control.JointTrajectoryController).play(
                trajectory=command, timeout_s=LEAVE_TIMEOUT_S
            )
        self.report("at rest")

    def leg_s(self, from_rad: list[float], to_rad: list[float]) -> float:
        """How long a leg takes: its largest chain-joint travel at the joint speed, never under MIN_POSE_S."""
        travel_rad = max(abs(to_rad[actuator] - from_rad[actuator]) for actuator in self.chain_actuators)
        return max(travel_rad / self.joint_speed_radps, MIN_POSE_S)

    def pose_done(self) -> None:
        self.poses_done += 1
        # A chain joint's: a gripper's grip assist can hold it off its target, so it would always be the worst.
        worst = max(self.chain_actuators, key=lambda actuator: self.pose_error_rad[actuator])
        self.show(
            f"{self.where()} · {self.run_s:.0f} s · worst {self.actuator_names[worst]} "
            f"{math.degrees(self.pose_error_rad[worst]):.2f}° off · hottest drive {max(self.peak_mos_c)} °C, "
            f"winding {max(self.peak_rotor_c)} °C"
        )

    def say(self, fault: Fault) -> None:
        """One fault, said once, and the run frozen on it where freezing on its kind was asked for."""
        drive_down = fault.status != ENABLED
        (self.down if drive_down else self.over).add(fault.actuator)
        said = (
            f"{self.where()} · {self.actuator_names[fault.actuator]} {fault.status}, "
            f"{math.degrees(fault.error_rad):+.2f}° off · {self.run_s:.0f} s into the run"
        )
        self.faults += 1
        self.first_fault = self.first_fault or said
        if self.mode != Mode.FREEZE and (self.freeze_on_fault if drive_down else self.freeze_on_error):
            self.hold_measured()
            self.mode = Mode.FREEZE
            self.freezes += 1
            waits_on = "once every drive is Enabled" if drive_down else "at once"
            self.report(f"FROZEN at {said} — resume goes on with the pose {waits_on}")
            return
        self.report(f"{'DRIVE DOWN' if drive_down else 'OFF TARGET'} at {said}")

    def summary(self) -> str:
        """The run's account in one line."""
        worst = max(self.chain_actuators, key=lambda actuator: self.peak_error_rad[actuator])
        return (
            f"{self.sequence.name} ended after {self.run_s:.0f} s: {self.poses_done} poses, {self.faults} faults, "
            f"{self.freezes} freezes, worst {self.actuator_names[worst]} "
            f"{math.degrees(self.peak_error_rad[worst]):.2f}° "
            f"off, hottest drive {max(self.peak_mos_c)} °C, winding {max(self.peak_rotor_c)} °C"
        )

    def actuators(self) -> list[BurnInActuator]:
        """The account, a row per actuator: its peak error, the range it reached against the one asked, its peak
        heat."""
        return [
            BurnInActuator(
                name=self.actuator_names[actuator],
                peak_error_deg=math.degrees(self.peak_error_rad[actuator]),
                reached_deg=_span(low_rad=self.q_min_rad[actuator], high_rad=self.q_max_rad[actuator]),
                asked_deg=(
                    _span(low_rad=self.asked_min_rad[actuator], high_rad=self.asked_max_rad[actuator])
                    if actuator in self.chain_actuators
                    else None
                ),
                peak_mos_c=self.peak_mos_c[actuator],
                peak_rotor_c=self.peak_rotor_c[actuator],
            )
            for actuator in range(self.num_actuators)
        ]


def _span(low_rad: float, high_rad: float) -> tuple[float, float] | None:
    """A range in degrees, `None` where nothing was measured or asked."""
    if not math.isfinite(low_rad) or not math.isfinite(high_rad):
        return None
    return math.degrees(low_rad), math.degrees(high_rad)


class BurnIns:
    """The burn-in resource: the run under way, or the last one's account, and what a page asks of it.

    The run itself is the robot's: `Robot.burn_in` holds the robot for it, under joint_trajectory, and calls `play`
    on its worker. Pause, resume and stop are asked of the run from the routes and done on that worker, which owns the
    runtime's command stream for the run.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.run: BurnIn | None = None
        self.running = False
        self.started_at: datetime | None = None
        self.mount: str | None = None
        self.error: str | None = None
        self.lines: deque[str] = deque(maxlen=RECENT_LINES)
        self._asks: deque[str] = deque()
        self._stop = threading.Event()

    def begin(self, mount: str | None) -> None:
        """A new run's account, before the robot is taken for it, so a start that fails says so here too."""
        with self._lock:
            if self.running:
                raise ApiError(
                    status_code=409, code="busy", message="a burn-in is running; stop it with DELETE /burn-in first"
                )
            self.running, self.run, self.error, self.mount = True, None, None, mount
            self.started_at = datetime.now(tz=UTC)
            self.lines.clear()
            self._asks.clear()
            self._stop.clear()

    def abandon(self, error: str) -> None:
        """A start the robot refused, or stopped before the run began: nothing ran."""
        self.running, self.error = False, error

    def play(
        self,
        runtime: anvil.control.Runtime,
        robot_config: anvil.workcell.RobotConfig,
        sequence: Sequence,
        start: BurnInStart,
        stopped_by: Callable[[], str | None],
    ) -> None:
        """The run, on the robot's worker, until it ends or is stopped; then back to rest, unless the robot stopped it,
        e-stopped or failed, which leaves it nothing to move. `stopped_by` says why the robot stopped it, `None` while
        it has not; the account keeps that as its error."""
        run = None
        try:
            resuming = f", resuming at pose {start.start_pose + 1}" if start.start_pose else ""
            self.say(f"{sequence.name}: {len(sequence.poses_deg)} poses at {start.joint_speed_dps:g} °/s{resuming}")
            run = BurnIn(
                runtime=runtime,
                robot_config=robot_config,
                sequence=sequence,
                start=start,
                report=self.say,
                show=self.show,
            )
            self.run = run
            period_s = 1.0 / POLL_HZ
            going = True
            while going and not self._stop.is_set() and stopped_by() is None:
                self._answer(run=run)
                going = run.poll()
                time.sleep(period_s)
            if self._stop.is_set():
                self.say(f"stopped at {run.where()}")
            if (why := stopped_by()) is not None:
                self.error = why
                self.say(f"ended at {run.where()}: {why}")
            else:
                run.leave()
        except Exception as error:
            self.error = str(error)
            self.say(f"the burn-in stopped: {error}")
            raise
        finally:
            # Said before the run reads as over, so whoever waits on that finds the account there.
            if run is not None:
                self.say(run.summary())
            self.running = False

    def ask(self, what: str) -> bool:
        """`pause`, `resume` or `stop`, done on the run's worker at its next pass; refused with no run under way, but
        for a stop, which is `False` then, and a pause unless it is running or a resume while it is."""
        run = self.run
        if not self.running:
            if what == "stop":
                return False
            raise ApiError(status_code=409, code="no_burn_in", message="no burn-in is running; start one first")
        # Taken however far the start has got: the run checks for it before its first pose.
        if what == "stop":
            self._stop.set()
            return True
        if self._stop.is_set():
            message = "the burn-in is stopping, then going back to rest; wait for it to end"
            raise ApiError(status_code=409, code="stopping", message=message)
        if run is None:
            raise ApiError(status_code=409, code="busy", message="the burn-in is still starting; ask again")
        if (what == "pause") != (run.mode == Mode.RUN):
            message = f"the burn-in is {run.mode}; {'resume' if what == 'pause' else 'pause'} it instead"
            raise ApiError(status_code=409, code=f"burn_in_{run.mode}", message=message)
        self._asks.append(what)
        return True

    def say(self, line: str) -> None:
        """Shows `line` on the page and logs it."""
        logger.info("burn-in: %s", line)
        self.show(line=line)

    def show(self, line: str) -> None:
        """Shows `line` on the page alone."""
        self.lines.append(f"{datetime.now(tz=UTC).astimezone().strftime('%H:%M:%S')}  {line}")

    def status(self, mounts: list[str | None]) -> BurnInStatus:
        run = self.run
        return BurnInStatus(
            running=self.running,
            mode=None if run is None or not self.running else str(run.mode),
            mounts=[mount for mount in mounts if mount is not None],
            mount=self.mount,
            sequence=None if run is None else run.sequence.name,
            pose=None if run is None else run.pose,
            poses=None if run is None else len(run.targets),
            cycle=None if run is None else run.cycle,
            run_s=0.0 if run is None else run.run_s,
            poses_done=0 if run is None else run.poses_done,
            faults=0 if run is None else run.faults,
            freezes=0 if run is None else run.freezes,
            first_fault=None if run is None or not run.first_fault else run.first_fault,
            started_at=self.started_at,
            error=self.error,
            lines=list(self.lines),
            actuators=[] if run is None else run.actuators(),
        )

    def _answer(self, run: BurnIn) -> None:
        """What the routes asked since the last pass; one refused is said, and the run goes on."""
        while self._asks:
            what = self._asks.popleft()
            try:
                run.pause() if what == "pause" else run.resume()
            except ApiError as refused:
                self.say(refused.body.message)
