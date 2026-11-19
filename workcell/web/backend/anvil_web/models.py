"""The backend's own shapes: its request bodies, its status objects and its errors. What the SDK already shapes —
settings, the workcell, a readiness report — crosses as the SDK gives it, never as a copy written here."""

import base64
import binascii
from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any, Literal

import anvil.apps
import anvil.control
import anvil.hw
import anvil.recorder
import anvil.workcell
from pydantic import BaseModel, Field, PlainSerializer, PlainValidator, StringConstraints, WithJsonSchema

from . import config
from .config import ArmPreset, GripperPreset, TuningProfile

# What a profile or a preset is called: how the operator tells them apart, so never blank.
type Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]


def _from_base64(value: object) -> bytes:
    """Bytes a client sent as base64, refused unless every character is base64's, where pydantic's own drops them; bytes
    the backend hands a model are taken as they are."""
    if isinstance(value, bytes):
        return value
    if not isinstance(value, str):
        message = "give the bytes as base64 text"
        raise TypeError(message)
    try:
        return base64.b64decode(value, validate=True)
    except binascii.Error as error:
        message = f"not base64: {error}; encode the bytes, as base64.b64encode(data).decode() does in Python"
        raise ValueError(message) from None


# Bytes in JSON, which carries none: base64, strictly.
type Base64 = Annotated[
    bytes,
    PlainValidator(_from_base64),
    PlainSerializer(lambda data: base64.b64encode(data).decode(), return_type=str),
    WithJsonSchema({"type": "string", "format": "base64"}),
]


class Phase(StrEnum):
    """Where the robot is in its life: `down` holds no hardware, `up` has the loop ticking and the drives enabled,
    `burning_in` has a burn-in driving it, which `DELETE /burn-in` stops. `estopped` has the e-stop holding the arms
    frozen, torque on, which `POST /robot/release` undoes; `failed` stopped on a fault, which only bringing the robot
    down recovers."""

    DOWN = "down"
    STARTING = "starting"
    UP = "up"
    HOMING = "homing"
    BURNING_IN = "burning_in"
    STOPPING = "stopping"
    ESTOPPED = "estopped"
    FAILED = "failed"


class PresetShape(BaseModel):
    """One shipped workcell: its name, as `GET /workcell/presets/{name}` takes it, and the shape it is."""

    name: str
    variant: str
    arms: anvil.workcell.ArmCount
    leaders: bool


class RobotDown(BaseModel, extra="forbid"):
    """`DELETE /robot`. `dehome` plays the homing run backwards to rest first, when the robot is homed."""

    dehome: bool = True


class ZeroInPlace(BaseModel, extra="forbid"):
    """`POST /zeroing/zero`: every joint of the workcell's arm `arm` zeroed and saved, `kind` being `working`, zeroed
    where it stands, or `restore`, its working zero put back to the factory zero; the factory zero itself is never
    written. `interface` is the link, else the one the arm is found on."""

    arm: str
    interface: str | None = None
    kind: Literal["working", "restore"] = "working"


class ZeroingStart(BaseModel, extra="forbid"):
    """`POST /zeroing`: a `sweep`, the arm held passive while someone moves each joint through its range by hand, or
    the `auto` run, which drives the arm into its hard stops by itself once started. `motors` limits a sweep to those
    joints, as `["J1", "J2"]`, and the automatic run to `["J1"]`, an OpenYAM's base alone; `allow_missing` lets a sweep
    go on without one that does not answer. `version` zeroes against that version of the arm's family rather than the
    saved workcell's, the build a mount switch makes it."""

    arm: str
    interface: str | None = None
    run: Literal["sweep", "auto"]
    motors: list[str] | None = None
    allow_missing: bool = False
    version: int | None = None


class WorkcellVersion(BaseModel, extra="forbid"):
    """`PUT /workcell/version`: the saved workcell's arms rebuilt as `version` of their family."""

    version: int


class ZeroingCommit(BaseModel, extra="forbid"):
    """`POST /zeroing/commit`: `motor` zeroes that one joint of a sweep, which carries on; without it, the run whole."""

    motor: str | None = None


class ZeroingStatus(BaseModel):
    """`GET /zeroing`: the run under way, if any, on which arm and link, and the library's own reports: `armed`, each
    swept joint and whether arming it passive took; `gripper_left_out`, why an automatic run zeroes the arm without its
    gripper; `progress`, the latest poll; `result`, what the last commit zeroed; `stamped`, each motor's record it
    stamped, for a run zeroing against another version; `error`, why reading the run stopped. `polling` while the run
    is being read."""

    run: Literal["sweep", "auto"] | None
    arm: str | None
    interface: str | None
    armed: list[dict[str, Any]] | None
    gripper_left_out: str | None
    polling: bool
    progress: Any
    result: Any
    stamped: Any
    error: str | None


class EnableLink(BaseModel, extra="forbid"):
    """`PUT /hardware/enabled`: the link whose motors to enable limp."""

    interface: str


class Activate(BaseModel, extra="forbid"):
    """`POST /robot/activate`: the controller to make active, by the name the runtime knows it by."""

    controller: str


class SimChoice(BaseModel, extra="forbid"):
    """`PUT /robot/sim`: whether Activate brings the robot up in the sim, rather than on the drives."""

    sim: bool


class JointFault(BaseModel):
    """A drive reporting a fault: its actuator, its arm and joint, and the status it reports, e.g.
    `CommunicationLoss`."""

    actuator: int
    arm: str
    joint: str
    status: str


class KeepOutBox(BaseModel, extra="forbid"):
    """A box in the workcell the robot is kept out of, as `anvil.workcell.KeepOutBox` states it: square to the robot
    URDF's root frame, `center_m` its middle and `size_m` its length along each of that frame's axes."""

    name: str
    center_m: tuple[float, float, float]
    size_m: tuple[float, float, float]


class CollisionBox(KeepOutBox):
    """A keep-out box with what happens as the arms close on it."""

    rule: config.CollisionRule = config.CollisionRule()


class Collisions(BaseModel, extra="forbid"):
    """What happens as a link of one arm closes on one of another arm or of the torso, `self_collision`, as two links
    of one arm close, `within_arm_collision`, and as the arms close on every keep-out box of the workcell, each with its
    own rule, in the workcell's order. Box names are unique: a rule is kept by its box's name. `default_margins_m` is
    the margin a rule doing each action holds unless it states its own, which a request's is passed over for."""

    self_collision: config.CollisionRule
    within_arm_collision: config.CollisionRule
    boxes: list[CollisionBox]
    default_margins_m: dict[config.CollisionAction, float] = {
        action: config.default_margin_m(action=action) for action in config.CollisionAction
    }


class KeepOutGap(BaseModel):
    """How near the robot stands to one keep-out box: the box, by name, its nearest link, and the gap, meters, zero
    where the robot is inside it."""

    name: str
    link: str
    distance_m: float


class CollisionState(StrEnum):
    """What a collision rule does about something near now: the collision stop holds the arms for it, or a rule that
    only warns warns of it."""

    HOLDING = "holding"
    WARNING = "warning"


class NearCollision(BaseModel):
    """One thing a collision rule acts on now: `link` closing on `other_link`, another of the robot's links, or on the
    keep-out box `keep_out`, the other `None`. `distance_m` is the gap as the watch last measured it at the arms'
    measured joints, and `points_m` its two ends, x y z in the world frame, `link`'s first, meters; both `None` where
    it stands farther than the watch measures a hold's gap. `margin_m` and `action` are the rule's, `since` when the
    hold or the warning began, and `why` it as a person reads it. A hold the collision stop took after failing names
    no link."""

    state: CollisionState
    link: str | None
    other_link: str | None
    keep_out: str | None
    distance_m: float | None
    points_m: list[list[float]] | None
    margin_m: float
    action: config.CollisionAction
    since: datetime
    why: str


class NearestPair(BaseModel):
    """The robot's nearest two links that may not touch, and the gap between them, meters, zero where they touch."""

    link_a: str
    link_b: str
    distance_m: float


class PlacedMount(BaseModel):
    """Where one copy of the workcell's unit stands, as `anvil.workcell.Mount` states it — `prefix` names the copy,
    `xyz_m` is its base in the robot URDF's root frame, `yaw_rad` its turn about the vertical and `roll_rad` and
    `pitch_rad` its tilt — and `joint`, the URDF joint that stands it, which the page drags to move it."""

    prefix: str
    xyz_m: tuple[float, float, float]
    yaw_rad: float
    roll_rad: float
    pitch_rad: float
    joint: str


class ArmFingers(BaseModel):
    """One arm's gripper, `family/vN`, the finger set it carries, `None` for a gripper whose fingers are its own, and
    every set it takes."""

    arm: str
    gripper: str
    fingers: str | None
    sets: list[str]


class Placement(BaseModel):
    """`GET /workcell/placement`: where each copy of the saved workcell's unit stands, none for one saved before units
    could be placed, which fingers each arm's gripper carries where the stack drives it, and the nearest two links that
    may not touch with every joint at zero, the pose the URDF draws: a gap of zero there is two placed units
    overlapping."""

    mounts: list[PlacedMount]
    fingers: list[ArmFingers]
    nearest_pair: NearestPair | None


class MountChange(BaseModel, extra="forbid"):
    """Where the copy of the unit `prefix` names now stands, how far it is turned about the vertical, and how far it is
    tilted, as `anvil.workcell.Mount` states each."""

    prefix: str
    xyz_m: tuple[float, float, float]
    yaw_rad: float
    roll_rad: float
    pitch_rad: float


class PlacementChange(BaseModel, extra="forbid"):
    """`PUT /workcell/placement`: each mount moved, by its prefix, and each arm's new finger set, by the arm's name; a
    mount or an arm left out keeps what it had."""

    mounts: list[MountChange] = []
    fingers: dict[str, str] = {}


class ReplayFrame(BaseModel):
    """One sample of the loop in a fault replay: `state` is the `state` topic's data, `t_ns` its hw stamp."""

    t_ns: int
    state: dict[str, Any]


class FaultReplay(BaseModel):
    """`GET /robot/fault-replay`: the loop's last seconds before the robot's latest fault, oldest first, sampled at the
    rate the page plays them back at; `at` is when the fault was seen, on the backend's wall clock, and `why` what
    faulted."""

    at: datetime
    why: str
    frames: list[ReplayFrame]


class ArmHomeRow(BaseModel):
    """Where one row of the homing run stands one arm: its chain joints, degrees, as the left or only arm sees them, and
    its gripper's opening, meters."""

    arm: str
    q_deg: list[float]
    grip_m: float


class HomingRow(BaseModel):
    """One row of the homing run, every arm's."""

    arms: list[ArmHomeRow]


class Homing(BaseModel):
    """`GET /workcell/homing`: the saved workcell's homing run, first row the park pose and last the home pose, none
    for arms that ship none; and whether every arm runs the run it ships with rather than one the workcell taught."""

    rows: list[HomingRow]
    shipped: bool


class TcpPose(BaseModel):
    """One arm's tool frame where its measured joints put it, in the world frame, as an `ee_pose` target is written:
    `position_m` x y z and `orientation` a unit quaternion x y z w. `ik_residual_m` is how far from its target the
    `ee_pose` controller's latest solve for the arm ended, meters, which a target out of reach leaves large: the arm
    goes to the nearest pose it can reach instead. 0 before its first solve, `None` while another controller is
    active. `grip_m` is the jaw opening its gripper's measured angle comes to, as an `ee_pose` target's `grip_m` is
    written, `None` for an arm whose gripper the stack does not drive."""

    position_m: list[float]
    orientation: list[float]
    ik_residual_m: float | None = None
    grip_m: float | None = None


class HotMotor(BaseModel):
    """One motor over a protection level now, as `anvil.control.HotMotor` reports it, with the arm and joint its
    actuator is: `sensor` is which of its temperatures is over, `temp_c` what it read, `trips_at_c` where the level
    trips and `cutoff_c` where its drive lets go of the joint."""

    actuator: int
    arm: str
    joint: str
    sensor: anvil.control.TemperatureSensor
    temp_c: int
    trips_at_c: float
    cutoff_c: float
    action: anvil.control.ProtectionAction


class OverloadedMotor(BaseModel):
    """One motor over a torque level now, as `anvil.control.OverloadedMotor` reports it, with the arm and joint its
    actuator is: `tau_nm` what its drive reported, `trips_at_nm` where the level trips, `full_scale_nm` its model's
    torque full scale and `over_for_s` how long it has been over."""

    actuator: int
    arm: str
    joint: str
    tau_nm: float
    trips_at_nm: float
    full_scale_nm: float
    over_for_s: float
    action: anvil.control.ProtectionAction


class MotorProtection(BaseModel):
    """What motor protection makes of the robot now: `action` the most severe any motor is over a level for, `None`
    while none is, since `since`; `hot` each motor over a temperature level, the nearest its cutoff first, and
    `overloaded` each over a torque level, the nearest its full scale first; and `why` the one that asks for `action`,
    as a person reads it. While `action` is `hold`, `park` or `disable`, nothing new may drive the arms."""

    action: anvil.control.ProtectionAction | None = None
    hot: list[HotMotor] = []
    overloaded: list[OverloadedMotor] = []
    since: datetime | None = None
    why: str | None = None


class TemperatureLevel(BaseModel, extra="forbid"):
    """One temperature level, as `anvil.control.TemperatureLevel` states it."""

    below_cutoff_c: float
    action: anvil.control.ProtectionAction


class TemperatureLimits(BaseModel, extra="forbid"):
    """The temperature levels, as `anvil.control.TemperatureLimits` states them."""

    levels: list[TemperatureLevel]
    clear_c: float


class TorqueLevel(BaseModel, extra="forbid"):
    """One torque level, as `anvil.control.TorqueLevel` states it."""

    share: float
    for_s: float
    action: anvil.control.ProtectionAction


class TorqueLimits(BaseModel, extra="forbid"):
    """The torque levels, as `anvil.control.TorqueLimits` states them."""

    levels: list[TorqueLevel]
    clear_share: float


class ProtectionLimits(BaseModel, extra="forbid"):
    """The limits motor protection holds the robot to, as `anvil.control.ProtectionLimits` states them."""

    temperature: TemperatureLimits
    torque: TorqueLimits


class ProtectionView(BaseModel):
    """`GET /protection`: the limits motor protection holds the robot to, and the ones the SDK ships, which a field
    patched to `null` goes back to."""

    limits: ProtectionLimits
    shipped: ProtectionLimits


class Driving(StrEnum):
    """Who has the arms while the robot is up: the teleop driver, or the policy."""

    TELEOP = "teleop"
    POLICY = "policy"


class PolicyState(BaseModel):
    """`GET /policy`: who has the arms, the teleop driver or the policy, and the policy's side since the robot came up:
    the client it was last named as, the controller the last command it took named, `None` before the first, how many
    commands it took and how many it refused while teleop drove or a motion had the arms, how long ago the client last
    sent one, either way, `None` before the first, and whether a motion has it paused."""

    driving: Driving
    client: str | None
    controller: str | None
    commands: int
    blocked: int
    since_last_sent_s: float | None
    paused: bool


class DrivingChange(BaseModel, extra="forbid"):
    """`PUT /driving`: who the arms go to."""

    by: Driving


class RobotStatus(BaseModel):
    """The robot as `GET /robot` reports it. The loop's numbers are `None` while there is no loop to read. `faults`
    is every drive reporting a fault right now: the robot stays `up` through one, and the page says what to do.
    `estoppable` is whether `POST /robot/estop` has something moving the arms to stop. `started_despite` is each part
    that did not answer when the robot came up with strict start off, which it would otherwise have refused on.
    `position_limits` is whether the controllers hold the arms to their travel, `None` while the robot is down.
    `keep_out` is how near the arms stand to each of the workcell's keep-out boxes, as the collision stop last
    looked. `collisions` is what the collision stop holds the arms for and each warning a rule gives now, the hold
    first, then nearest first; empty while nothing is that near or the robot is not up. `tcp` is each arm's tool frame,
    in the workcell's arm order, empty while there is no loop to read. `sim` is whether the robot is in the sim: up,
    what it came up on; down, what Activate brings it up on, as `PUT /robot/sim` chose. `protection` is what motor
    protection makes of the motors' temperatures and torques, nothing over any level while the robot is down.
    `policy` is who has the arms and what the policy has sent, `None` until the policy is first handed them since the
    robot came up."""

    phase: Phase
    homed: bool
    sim: bool
    estoppable: bool = False
    up_since: datetime | None = None
    active: str | None = None
    controllers: list[str]
    rate_hz: int | None = None
    achieved_hz: float | None = None
    late_us: int | None = None
    total_us: int | None = None
    most_late_us: int | None = None
    guards_fired_since_activation: int | None = None
    faults: list[JointFault] = []
    error: str | None = None
    started_despite: list[str] = []
    position_limits: bool | None = None
    keep_out: list[KeepOutGap] = []
    collisions: list[NearCollision] = []
    protection: MotorProtection = MotorProtection()
    tcp: list[TcpPose] = []
    policy: PolicyState | None = None


class ControllerStatus(BaseModel):
    """One controller the runtime holds."""

    name: str
    active: bool


class DriverInfo(BaseModel):
    """One driver the backend has, as `GET /drivers` lists it: whether it can drive the saved workcell and why not,
    what it waits on before it attaches, and the JSON schema of the options it takes."""

    name: str
    title: str
    fits: bool
    reasons: list[str]
    preconditions: list[str]
    options_schema: dict[str, Any]


class DriverAttach(BaseModel, extra="forbid"):
    """`PUT /driver`: the driver to attach, by name, and its options; those left out take its defaults."""

    name: str
    options: dict[str, Any] = {}


class ReplayCheck(BaseModel):
    """`POST /driver/replay-check`: what replaying an episode on the robot would do, before anything moves. `plan` is a
    line for the operator, `duration_s` how long the episode plays at the speed asked, `warnings` what is worth a look
    but holds nothing up, a different physical robot say, and `refusals` every reason attaching the driver would be
    refused."""

    plan: str
    duration_s: float
    warnings: list[str]
    refusals: list[str]


class DriverState(BaseModel):
    """The attached driver: its name, the options it was attached with, and its own status."""

    name: str
    options: dict[str, Any]
    status: dict[str, Any]


class HeadsetStatus(BaseModel):
    """`GET /quest`: whether a page is watching the headset and the Quest driver driving with it, whether it is
    provisioned and streaming, what each of its checks last reported, in the order provisioning runs them, each
    battery's charge, and what the headset says it is. No checks, batteries or about while neither holds its manager."""

    watched: bool
    driving: bool
    ready: bool
    checks: list[anvil.apps.QuestCheckStatus]
    batteries: anvil.apps.QuestBatteries | None
    about: anvil.apps.QuestAbout | None


class ForceFeedback(BaseModel):
    """`GET /force-feedback`: how hard each leader is pulled toward where its follower stands, the controller's own
    `ForceFeedback`. `stiffness_share` is each leader joint's kp as a share of its follower's, 0 to 0.4."""

    enabled: bool
    stiffness_share: float


class Engagement(BaseModel, extra="forbid"):
    """`GET /engagement`: whether the followers mirror their leaders. Off, they hold still and the leaders float, so
    the leaders can be repositioned; turned on, each follower is moved to its leader before mirroring resumes."""

    engaged: bool


class TuningProfileView(TuningProfile):
    """One profile as `GET /tuning/profiles` lists it: why its arm preset cannot be applied to the workcell's arms,
    `null` when it can, and whether its controller is on it, which the next robot up starts the controller on."""

    unfit: str | None
    active: bool


class ArmPresetView(ArmPreset):
    """One arm preset as `GET /tuning/profiles` lists it: why it cannot be applied to the workcell's arms, `null` when
    it can, and the profiles made with it, by number."""

    unfit: str | None
    profiles: list[int]


class GripperPresetView(GripperPreset):
    """One gripper preset as `GET /tuning/profiles` lists it: whether an arm of the workcell carries its gripper, and
    the profiles made with it, by number."""

    fits: bool
    profiles: list[int]


class TuningProfiles(BaseModel):
    """`GET /tuning/profiles`: every tuning profile and the arm and gripper presets they are made of, judged against the
    workcell the robot is up with, else the saved one."""

    profiles: list[TuningProfileView]
    arm_presets: list[ArmPresetView]
    gripper_presets: list[GripperPresetView]


class TuningProfileCreate(BaseModel, extra="forbid"):
    """`POST /tuning/profiles`: a profile of `controller` made of the arm preset `arm_preset` numbers, one of that
    controller's, and the gripper preset `gripper_preset` numbers, or none."""

    name: Name
    controller: str
    arm_preset: int
    gripper_preset: int | None = None


class TuningProfilePatch(BaseModel, extra="forbid"):
    """`PATCH /tuning/profiles/{id}`: a new name, another arm preset, another gripper preset (`null` for none). A
    profile its controller is on is applied again once edited."""

    name: Name | None = None
    arm_preset: int | None = None
    gripper_preset: int | None = None


class ArmPresetCreate(BaseModel, extra="forbid"):
    """`POST /tuning/arm-presets`: a preset saved from the arm gains and speeds `controller` runs now."""

    name: Name
    controller: str


class ArmPresetPatch(BaseModel, extra="forbid"):
    """`PATCH /tuning/arm-presets/{id}`: a new name, and `capture` takes the arm gains and speeds its controller runs
    now. Every profile made with it that its controller is on is applied again once edited."""

    name: Name | None = None
    capture: bool = False


class GripperPresetCreate(BaseModel, extra="forbid"):
    """`POST /tuning/gripper-presets`: a preset saved from the settings `controller` runs `gripper` (`family/vN`)
    with now, the first arm's gripper when none is named."""

    name: Name
    controller: str
    gripper: str | None = None


class GripperPresetPatch(BaseModel, extra="forbid"):
    """`PATCH /tuning/gripper-presets/{id}`: a new name, and `capture_from` names the controller whose gripper settings
    the preset takes as it runs them now. Every profile made with it that its controller is on is applied again once
    edited."""

    name: Name | None = None
    capture_from: str | None = None


class QuestConfigView(BaseModel):
    """`GET /quest/config`: the Quest's configuration as the attached Quest driver runs it, else as the next attach
    will, for the saved workcell's arm family; every button its `bindings` may bind and every action it may bind one
    to, `scale:<factor>`, `set_scale:<scale>`, `recenter:<left|right>`, `set_motion_frame:<gripper|world>`,
    `switch_profile:<number>`, `annotate:<number>`, the controller switches' `<left|right>` and the axis lock switches'
    `<left|right|both>` taking an argument, and `record_stop` and `toggle_recording` an optional
    `<unlabeled|success|failure>`, the outcome the episode is stopped with."""

    family: str
    attached: bool
    config: dict[str, Any]
    buttons: list[str]
    actions: list[str]


class AnnotationPresetEdit(BaseModel, extra="forbid"):
    """One annotation of `PUT /annotation-presets`: `id` as `GET` gave it, or `None` for a new one."""

    id: int | None = None
    key: str = Field(min_length=1)
    value: str = ""


class QuestFeel(BaseModel, extra="forbid"):
    """`POST /quest/feel`: play one cue on one controller as its haptic is set, as the Settings page lets it be felt."""

    cue: anvil.apps.QuestCue
    hand: anvil.apps.QuestHand


class GloveSlotView(BaseModel):
    """One slot of the glove receiver in `GET /gloves`: the glove paired into it, whether that glove has a calibration,
    whether it is streaming, and what it last made of its hand."""

    side: anvil.workcell.Side
    glove: str | None
    calibrated: bool
    streaming: bool
    angles: list[float] | None
    mode: anvil.apps.GloveMode


class FoundHandView(BaseModel):
    """A RealHand found on a CAN link in `GET /gloves`: whether it is open and sent its glove's angles, or why it could
    not be opened, tried again every few seconds; and whether the arm on its side is set up as carrying it: `mount` is
    `ok`, `differs` naming what in `differs`, `unsupported` for an arm its description has no mass on, or `no_arm` for a
    side with no follower."""

    side: anvil.workcell.Side
    link: str
    driven: bool
    error: str | None
    arm: str | None
    mount: Literal["ok", "differs", "unsupported", "no_arm"]
    differs: list[str]


class GloveJobView(BaseModel):
    """A pairing or calibration under way in `GET /gloves`, or the last one's outcome once `done`."""

    kind: Literal["pairing", "calibrating"]
    side: anvil.workcell.Side | None
    pose: anvil.apps.GlovePose | None
    seconds_left: float | None
    error: str | None
    done: bool


class GloveProcedureView(BaseModel):
    """How the gloves are paired and calibrated: the poses in order, how long each is held, and the pairing wait."""

    poses: list[anvil.apps.GlovePose]
    hold_s: float
    pairing_s: float


class GlovesStatus(BaseModel):
    """`GET /gloves`: the glove receiver's slots, or why it is not open; the RealHands found on the CAN links, and
    whether each is driven; and the pairing or calibration under way."""

    receiver_error: str | None
    slots: list[GloveSlotView]
    scanned: bool
    hands: list[FoundHandView]
    job: GloveJobView | None
    procedure: GloveProcedureView


class GloveSide(BaseModel, extra="forbid"):
    """`POST /gloves/pair`: the slot to pair a glove into."""

    side: anvil.workcell.Side


class GloveModeChange(BaseModel, extra="forbid"):
    """`PUT /gloves/mode`: the hand to switch, and the mode to put it in, as its glove's B would."""

    side: anvil.workcell.Side
    mode: anvil.apps.GloveMode


class QuestEnabled(BaseModel):
    """`GET /quest/enabled`: which controllers may drive. A disabled one's side trigger reads as released however far
    it is squeezed, as a controller strapped to a glove needs, its mount holding the trigger down; enabled again with
    the trigger squeezed, it clutches in from where the arm stands."""

    left: bool
    right: bool


class KeyboardConfigView(BaseModel):
    """`GET /keyboard/config`: the keyboard's configuration as the attached keyboard driver runs it, else as the next
    attach will; every key its `bindings` may bind and every action it may bind one to."""

    attached: bool
    config: dict[str, Any]
    keys: list[str]
    actions: list[str]


class CameraControlSet(BaseModel, extra="forbid"):
    """`PUT /cameras/devices/controls`: one of a device's settings, by the key `GET /cameras/devices/controls` gives it,
    and the value to set it to."""

    device: str
    key: str
    value: int


class CameraStatus(BaseModel):
    """One open camera: its name in the workcell, what it looks at, its device (`None` in the sim), the mode it streams,
    the lens fitted to it, the frames a second it delivered over the last two seconds (`None` before its first), the
    frames its driver dropped since it opened, and why it stopped delivering, once it has: unplugged, or its device
    failed, which `POST /cameras` opens again."""

    name: str
    role: anvil.workcell.CameraRole
    link: str | None
    device: str | None
    width_px: int
    height_px: int
    fps: int
    lens: anvil.workcell.Lens
    achieved_fps: float | None
    frames_dropped: int
    error: str | None


class LensFov(BaseModel):
    """A lens a camera may have fitted, and its horizontal and vertical field of view in degrees."""

    lens: anvil.workcell.Lens
    fov_h_deg: float
    fov_v_deg: float


class RecordingStart(BaseModel, extra="forbid"):
    """`POST /recording`: the session the episode goes in, the pinned one when `None`, and what its episodes are of
    and who records them, each `None` keeping what the session last said."""

    name: str | None = None
    task: str | None = None
    operator: str | None = None


class SessionCreate(BaseModel, extra="forbid"):
    """`POST /sessions`: a session by name, a generated one when `None`, what its episodes are of and who records
    them, and whether recording goes into it from now on, the headset's record buttons included."""

    name: str | None = None
    task: str | None = None
    operator: str | None = None
    pin: bool = True


class SessionInfo(BaseModel):
    """One session under the episodes root: its episode count, when its newest episode was written, and whether it is
    the pinned one, where a recording goes when it names no session."""

    name: str
    task: str | None
    operator: str | None
    episodes: int
    modified_at: datetime
    pinned: bool


class SessionRename(BaseModel, extra="forbid"):
    """`POST /sessions/{name}/rename`: the session's new name, its directory's under the episodes root."""

    name: str


class Discarded(BaseModel):
    """What `DELETE /sessions/{name}/episodes/last` deleted: the episode, e.g. `0003`, or `None` for an empty one."""

    episode: str | None


class RecordingStop(BaseModel, extra="forbid"):
    """`DELETE /recording`. `outcome` is how the episode went, `success` or `failure`, and `note` why, both written into
    the file; left out, it is `unlabeled`. `discard` deletes the episode's file once it is finished."""

    discard: bool = False
    outcome: anvil.recorder.Outcome = anvil.recorder.Outcome.UNLABELED
    note: str | None = None


class ChannelSchema(BaseModel, extra="forbid"):
    """The schema a channel's messages follow, as `anvil.recorder.Schema` states it: the type it describes, e.g.
    `acme.WristForce`, how it is encoded, e.g. `protobuf` or `jsonschema`, and the schema itself, as base64."""

    name: str
    encoding: str
    data: Base64


class RecordingChannel(BaseModel, extra="forbid"):
    """`PUT /recording/channels`: a channel of a client's own, a sensor's say, as `anvil.recorder.Channel` states it:
    its topic, e.g. `/wrist/force`, how its messages are encoded, `json`, `protobuf`, `cdr`, `ros1`, `flatbuffer`,
    `cbor` or `msgpack`, and the schema they follow, required for all but JSON, CBOR and msgpack."""

    topic: str
    message_encoding: str
    channel_schema: ChannelSchema | None = Field(default=None, alias="schema")

    def channel(self) -> anvil.recorder.Channel:
        """As the SDK states it, refused as it refuses one."""
        schema = self.channel_schema
        return anvil.recorder.Channel(
            topic=self.topic,
            message_encoding=self.message_encoding,
            schema=None
            if schema is None
            else anvil.recorder.Schema(name=schema.name, encoding=schema.encoding, data=schema.data),
        )

    @classmethod
    def of(cls, channel: anvil.recorder.Channel) -> "RecordingChannel":
        schema = channel.schema
        return cls(
            topic=channel.topic,
            message_encoding=channel.message_encoding,
            schema=None
            if schema is None
            else ChannelSchema(name=schema.name, encoding=schema.encoding, data=schema.data),
        )


class LoggedMessage(BaseModel, extra="forbid"):
    """One message on a declared channel, encoded as it says, as base64, and `t_ns`, when its source took it on the
    box's `CLOCK_MONOTONIC`; `None` stamps it when the web app received it, all a program off the box can give."""

    topic: str
    data: Base64
    t_ns: int | None = None


class LoggedMessages(BaseModel, extra="forbid"):
    """`POST /recording/messages`: messages, written in order into the episode being recorded."""

    messages: list[LoggedMessage]


class LiveStatus(BaseModel):
    """The live view to Foxglove: the port it serves on, `None` while it does not, which is while the preferences'
    `foxglove_live` is off or the robot is down; and why its last start failed, until it is turned off or starts."""

    port: int | None
    error: str | None


class RecordingStatus(BaseModel):
    """The episode being recorded, if one is, and what went wrong, if anything did: why it stopped being written, or
    why the last start failed. `starting` while a start is under way, before the episode's file is open. `elapsed_s`
    is how long it has been recording on the box's monotonic clock, which neither a page's clock nor a step in the
    box's wall clock moves. `can_good_pct` and `frames_good_pct` are the episode's so far, as `Episode` has them, `None`
    while nothing is being recorded or nothing has been counted. An episode is stopped before the disk under it fills,
    and `error` says so."""

    recording: bool
    starting: bool
    path: str | None
    session: str | None
    started_at: datetime | None
    elapsed_s: float | None
    error: str | None
    can_good_pct: float | None
    frames_good_pct: float | None


class GoodShares(BaseModel):
    """The `shares` topic: of the frames the loop sent the drives, the share they answered, and of the frames the worst
    camera sent, the share that arrived, as percentages over `window`, what the header judges the CAN and the cameras
    by. Under `episode`, the episode being recorded's, as `RecordingStatus` has them, `None` between episodes; over the
    last few seconds, `None` while nothing was sent over them."""

    window: config.HealthWindow
    can_good_pct: float | None
    frames_good_pct: float | None


class Viewer(BaseModel):
    """`GET /viewer`: whether the page asking is the box's own screen, which sees the cameras however they are set and
    alone changes who else does."""

    on_the_box: bool


class Disk(BaseModel):
    """The disk the episodes root is on: what is free and how big it is, and `low` while it has less free than a
    recording needs to start."""

    free_bytes: int
    total_bytes: int
    low: bool


class Episode(BaseModel):
    """One episode on disk, `<episodes root>/<session>/<index>.mcap`. `recorded_at` is when its first message was
    logged, by the wall clock, and `modified_at` when its file was last written, which a relabel, an annotation or a
    compression moves. `duration_s` is its first message to its last;
    `can_good_pct` the share of the frames the drives were sent that they answered, and `frames_good_pct` the share of
    its worst camera's frames the recorder got. Each `None` for a file not finished, or one older than the count.
    `message_count` and `topic_count` are what the file holds, `None` for one not finished; `cameras` the cameras it
    recorded, by name; `outcome` how whoever stopped it, or relabeled it since, said it went, `None` for one never
    stopped, `note` why, where they said, and `relabeled` whether it was relabeled after it was stopped; `annotations`
    each thing said about it since, as `key: value`. `compressed` once its cameras are H.264 rather than the JPEGs
    recorded, `compressing` while that is being done, and `queued` while it waits to be, for a Compress or for
    auto-compress. `finished` once its file is whole: not while it is being recorded, and never for one cut off by a
    crash or a power cut, which can be downloaded or deleted and nothing more.
    """

    session: str
    index: int
    size_bytes: int
    modified_at: datetime
    recorded_at: datetime | None
    duration_s: float | None
    can_good_pct: float | None
    frames_good_pct: float | None
    message_count: int | None
    topic_count: int | None
    cameras: list[str]
    outcome: anvil.recorder.Outcome | None
    note: str | None
    annotations: list[str]
    relabeled: bool
    compressed: bool
    finished: bool
    compressing: bool
    queued: bool


class DatasetExportStart(BaseModel, extra="forbid"):
    """`POST /lerobot/datasets`: every episode of each of `sessions` and each of `episodes`, `<session>/<index>`, into
    one new LeRobot dataset, its videos encoded with `codec`."""

    sessions: list[str] = []
    episodes: list[str] = []
    codec: anvil.recorder.VideoCodec = anvil.recorder.VideoCodec.H264


class Dataset(BaseModel):
    """A LeRobot dataset on the box, `exporting` while it is being written, when it has nothing else to say yet: its
    episodes and frames at `fps`, and its size on disk."""

    name: str
    exporting: bool
    episodes: int | None = None
    frames: int | None = None
    fps: int | None = None
    size_bytes: int | None = None
    modified_at: datetime | None = None


class EpisodeOutcome(BaseModel, extra="forbid"):
    """`PUT /episodes/{session}/{index}/outcome`: how the episode went, and the note saying why, `None` for none."""

    outcome: anvil.recorder.Outcome
    note: str | None = None


class BurnInStart(BaseModel, extra="forbid"):
    """`POST /burn-in`: the mount a yam is bolted to, `None` for the default, `table`, and for a robot with one
    sequence; the pose to start from; when to stop, at the end of a pose, after `cycles` passes or `duration_s` of
    running, whichever comes first, or never with neither; the average speed of each pose's largest joint move; how
    far off its target a joint is said to be off target; and whether a drive down, or a joint off target, freezes the
    run where the arms are rather than being said as it goes on."""

    mount: Literal["table", "stand"] | None = None
    start_pose: int = Field(default=0, ge=0)
    cycles: int | None = Field(default=None, ge=1)
    duration_s: float | None = Field(default=None, gt=0)
    # Up to where a run in the sim stays on the lines the clearance check holds clear: an openarm at 90 °/s lags off
    # them into its pedestal.
    joint_speed_dps: float = Field(default=30.0, gt=0, le=60.0)
    max_error_deg: float = Field(default=10.0, gt=0)
    freeze_on_fault: bool = False
    freeze_on_error: bool = False


class BurnInActuator(BaseModel):
    """One actuator of a burn-in's account: its worst tracking error, the range it reached and the range it was asked
    for in degrees (`None` before any, and the gripper's asked one always), and the hottest its drive and winding
    ran."""

    name: str
    peak_error_deg: float
    reached_deg: tuple[float, float] | None
    asked_deg: tuple[float, float] | None
    peak_mos_c: int
    peak_rotor_c: int


class BurnInStatus(BaseModel):
    """`GET /burn-in`: the run under way, or the last one's account. `mounts` are the ones this workcell has a
    sequence for, empty for one with a single sequence; `mode` is running, paused or frozen while one runs; `lines`
    are its last 200 lines, newest last."""

    running: bool
    mode: str | None
    mounts: list[str]
    mount: str | None
    sequence: str | None
    pose: int | None
    poses: int | None
    cycle: int | None
    run_s: float
    poses_done: int
    faults: int
    freezes: int
    first_fault: str | None
    started_at: datetime | None
    error: str | None
    lines: list[str]
    actuators: list[BurnInActuator]


class InspectionActuator(BaseModel):
    """One actuator of a recorded episode: the arm and the motor in it, as the episode's own workcell names them."""

    arm: str
    joint: str
    gripper: bool


class Intervention(BaseModel):
    """A span of an episode teleop drove after taking the arms from the policy, DAgger's correction: from `start_s`
    until it handed them back, or the episode ended, at `end_s`, both counted as `EpisodeInspection.t_s` is."""

    start_s: float
    end_s: float


class EpisodeInspection(BaseModel):
    """`GET /episodes/{session}/{index}/inspect`: what the page's Inspect draws of an episode. `t_s` is each
    `/robot/state` sample's log time from the first, as an annotation's `t_s` counts too, and `q_rad` that sample's
    position per actuator, at most 600 of them, evenly spread. `cameras` are the cameras recorded, each frame fetched
    by its own time from its first with `GET .../inspect/frame`. `interventions` are read from the episode's `driving`
    events, in order."""

    duration_s: float
    actuators: list[InspectionActuator]
    t_s: list[float]
    q_rad: list[list[float]]
    cameras: list[str]
    interventions: list[Intervention]


class EpisodeAnnotation(BaseModel, extra="forbid"):
    """One thing said about an episode, a `key` and its `value`: on the whole episode where `t_s` is `None`, else pinned
    `t_s` seconds after its first tick, as `EpisodeInspection.t_s` counts. The file holds it as a log time, to the
    nanosecond, which a page's numbers could not carry."""

    key: str = Field(min_length=1)
    value: str
    t_s: float | None = None


class CanCard(BaseModel):
    """The PCIe CAN card the box has, the SUNIX SDC a devbox carries, by its PCI address, and why it is lost where it
    is. A card knocked off the PCIe bus stays enumerated, but its config space reads all ones, or its links' error
    counters pin at 511 while they still report themselves active, and nothing short of a reboot brings it back."""

    address: str
    lost: str | None


class SystemInfo(BaseModel):
    """`GET /system`: what is running, and where. `page_build` names the build of the page the box serves, `None`
    while it serves none: a page that finds it changed since it loaded is out of date, and reloads. `can_card` is the
    box's PCIe CAN card, `None` on a box without one."""

    anvil_version: str
    backend_version: str
    hostname: str
    page_build: str | None
    can_card: CanCard | None


class SoftwareStatus(BaseModel):
    """`GET /system/software`: the anvil-web and anvil-robotics releases this machine runs; the newest anvil-web on
    PyPI, and the newest anvil-robotics the installed anvil-web runs on, each `None` until PyPI answers; whether this
    machine runs a beta, which makes those and the update take betas in; whether an update is running now; what to run
    instead of the Update button, for a web app installed some other way than `uv tool`; whether the update takes the
    user's password, which it does where the web app is a service; and the last lines of the last update's output."""

    installed: str
    sdk: str
    latest: str | None
    sdk_latest: str | None
    update_available: bool
    betas: bool
    updating: bool
    command: str | None
    needs_password: bool
    log: list[str]


class SoftwareUpdate(BaseModel, extra="forbid"):
    """`POST /system/software/update`: the password of the user the web app runs as, which sudo asks for where the web
    app is a service, never stored and never logged; and whether to install the newest beta, where it is newer than the
    newest final release, as `anvil-web update --betas` does."""

    password: str | None = None
    betas: bool = False


class BetaRelease(BaseModel):
    """`GET /system/software/beta`: the newest anvil-web on PyPI and the newest anvil-robotics the installed anvil-web
    runs on, betas among them, and whether either is newer than what this machine runs."""

    latest: str | None
    sdk_latest: str | None
    update_available: bool


class WebPort(BaseModel):
    """`GET /system/port`: the port the web app serves on now, the one saved for it to serve on, which it takes at its
    next start, and whether the page can restart it, as it can where the web app runs as a service systemd restarts."""

    port: int
    saved: int
    restartable: bool


class PortChange(BaseModel, extra="forbid"):
    """`PUT /system/port`: the port to restart the web app onto; the one it serves on now just restarts it."""

    port: int = Field(ge=1024, le=65535)


class HostSetup(BaseModel):
    """`GET /system/setup`: whether this computer has what a Quest needs from it, adb and on Linux the headset's USB
    rule, and what compressing an episode needs, ffmpeg; and whether setting either up takes the user's password, which
    it does on Linux, where it runs as root."""

    quest: bool
    ffmpeg: bool
    needs_password: bool


class HostSetupRequest(BaseModel, extra="forbid"):
    """`POST /system/setup/<what>`: the password of the user the web app runs as, which sudo asks for on Linux; never
    stored, and never logged."""

    password: str | None = None


class RemoteSupport(BaseModel):
    """`GET /system/remote-support`: whether remote support is installed on this box, starts with it, and runs now. It
    is how Anvil reaches the box to help."""

    installed: bool
    enabled: bool
    active: bool


class RemoteSupportChange(BaseModel, extra="forbid"):
    """`PUT /system/remote-support`: on or off, now and at every boot, and the password of the user the web app runs
    as, which switching it as root takes; never stored, and never logged."""

    enabled: bool
    password: str | None = None


class PageEvent(BaseModel, extra="forbid"):
    """`POST /telemetry/events`: something only the page knows happened, named as Amplitude names events, with what it
    carries, in the session the page keeps: the start of this browser's run of events, milliseconds since the Unix
    epoch."""

    event: str = Field(min_length=1)
    properties: dict[str, Any] = {}
    session_id: int = Field(gt=0)


class NetworkInterface(BaseModel):
    """One network interface of the box: `kind` one of wifi, ethernet, can, virtual; its addresses bar link-local
    ones; the Wi-Fi network it is on, where it is one and says; whether it carries the default route."""

    name: str
    kind: Literal["wifi", "ethernet", "can", "virtual"]
    up: bool
    addresses: list[str]
    ssid: str | None
    default_route: bool


class NetworkStatus(BaseModel):
    """`GET /system/network`: the box's interfaces, the one carrying the default route, whether the internet answered
    a connection just now, and where another machine on the box's network opens the page."""

    interfaces: list[NetworkInterface]
    default_route: str | None
    internet: bool
    page_urls: list[str]


class ProjectCreate(BaseModel):
    """`POST /projects`: the new project's name, its directory under the `projects_root` preference and its package's
    name."""

    name: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{0,63}$")]


class Project(BaseModel):
    """A project `POST /projects` made: where it is on the box."""

    path: str


class ErrorBody(BaseModel):
    """Every error the API replies with. `findings` is the readiness report's, for a robot that would not come up."""

    code: str
    message: str
    findings: list[anvil.hw.Finding] | None = None


class ApiError(Exception):
    """A refusal the backend states itself, with the HTTP status and the code a client branches on."""

    def __init__(
        self, status_code: int, code: str, message: str, findings: list[anvil.hw.Finding] | None = None
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.body = ErrorBody(code=code, message=message, findings=findings)


class Event(BaseModel):
    """What happened: `kind` one of phase, fault, driver, settings, recording, lerobot, refused, and headset for what a
    headset button did, to an episode or to how the headset drives; `t_ns` on the backend host's CLOCK_MONOTONIC and
    `at` on its wall clock."""

    kind: str
    message: str
    t_ns: int
    at: datetime


class LogLine(BaseModel):
    """One line the backend logged, at INFO or above."""

    at: datetime
    level: str
    logger: str
    message: str


class StreamTopic(BaseModel):
    """One topic of `WS /api/v1/stream`, as `GET /api/v1/stream/topics` lists it."""

    name: str
    description: str


class CanLink(BaseModel):
    """One CAN link as the kernel counts it since it came up, and its controller's state (`ERROR-ACTIVE`, `BUS-OFF`)
    and error counters; `None` where the host does not say, as in a sim. `arm` is the arm the robot drives on it,
    while it is up; then `present` says whether its adapter is still plugged in, and `replugged` whether it was
    unplugged and plugged back in since, which leaves the robot's drives on it unreached until it comes up again; each
    `None` where nothing is known of it, as in a sim."""

    interface: str
    arm: str | None = None
    present: bool | None = None
    replugged: bool | None = None
    state: str | None
    rx_packets: int | None
    tx_packets: int | None
    rx_errors: int | None
    tx_errors: int | None
    rx_dropped: int | None
    tx_dropped: int | None
    rx_error_counter: int | None
    tx_error_counter: int | None


class SurveyedMotor(BaseModel):
    """A motor that answered at a joint address, and what it says about itself; any read that failed is `None`.
    `record` is its identity record, as text."""

    slave: int
    master: int
    firmware: str | None
    record: str | None
    mode: str | None
    timeout_ms: int | None
    status: str | None
    position_deg: float | None
    temp_mos_c: int | None
    temp_rotor_c: int | None


class Candidate(BaseModel):
    """A shipped arm the motors on one interface could be, and its motors that did not answer."""

    variant: str
    family: str
    missing: list[str]


class Identified(BaseModel):
    """Which shipped arm one interface carries, as the SDK judges it: every candidate, those missing fewest motors
    first, the family those share where it is one, and the side and role the motors' records name."""

    candidates: list[Candidate]
    family: str | None
    side: anvil.workcell.Side | None
    role: anvil.workcell.Role | None


class SurveyedInterface(BaseModel):
    """One CAN link the host has, the motors that answered on it and which arm they are. `named_for` is the bus a
    workcell declares that the link's name stands for, as `follower_l` for `can0`; `error` is why it could not be read,
    or why the read ended early, as on a link that is up but unplugged."""

    interface: str
    named_for: str | None
    error: str | None
    can_state: str | None
    bit_rate_bps: int | None
    rx_errors: int
    tx_errors: int
    motors: list[SurveyedMotor]
    identified: Identified | None


class DetectedArm(BaseModel):
    """One arm of a detected workcell, the link it is on and what put it there: its drives' identity `records`, being
    the `only` link, the link's name (`link_name`), or a `guess` that someone should confirm."""

    arm: str
    interface: str
    placed_by: Literal["records", "only", "link_name", "guess"]


class DetectedPreset(BaseModel):
    """A shipped workcell the links could be, by preset name, with its arms placed. `records_ignored` where the
    drives' records made no workcell and the motors alone did."""

    name: str
    records_ignored: bool
    arms: list[DetectedArm]


class ReachArm(BaseModel):
    """One follower's reach envelope: `joint` is its first chain joint in `GET /workcell/urdf`, below the unit the
    voxels stand in, the link that unit hangs off `world` by; `voxels` are little-endian int16 index triplets, base64,
    each voxel's center `(index + 0.5) * voxel_m` in that unit's frame."""

    joint: str
    voxels: str


class ReachEnvelope(BaseModel):
    """Where each follower of the saved workcell can reach, as committed for its variant: the voxels' side, meters,
    and one envelope per follower."""

    voxel_m: float
    arms: list[ReachArm]


class UrdfJoint(BaseModel):
    """One moving joint of the robot's URDF and the actuator it follows: `scale * q[actuator] + offset`, of the `state`
    topic's `q`; `arm` and `joint` name that actuator's motor, as `GET /hardware`'s joints do, `tau_max_nm` its model's
    torque full scale, what its `tau` is a share of, and `travel_rad` the actuator's `[lower, upper]` travel, of its
    `q`. All five are `None` for a joint nothing drives."""

    name: str
    actuator: int | None
    scale: float
    offset: float
    arm: str | None
    joint: str | None
    tau_max_nm: float | None
    travel_rad: list[float] | None


class LiveJoint(BaseModel):
    """One actuator of the running robot, as its drive last reported it."""

    actuator: int
    arm: str
    name: str
    status: str
    fault: bool
    temp_mos_c: int
    temp_rotor_c: int


class HardwareReport(BaseModel):
    """`GET /hardware`. `probe` while the robot is down, whether the sim or the hardware is chosen: every link
    surveyed, every shipped workcell they could be, and the saved workcell's readiness report. `live` or `sim` while it
    is up: its joints off the loop, `None` once a fault stopped the loop reporting, and the link each arm is on with its
    counters."""

    source: Literal["probe", "live", "sim"]
    interfaces: list[SurveyedInterface] | None = None
    presets: list[DetectedPreset] | None = None
    report: anvil.hw.Report | None = None
    joints: list[LiveJoint] | None = None
    links: list[CanLink] | None = None
    aliased: list[str] | None = None
    error: str | None = None


class MotorDetails(BaseModel):
    """`GET /motors/{arm}/{joint}`: what one motor says about itself, `identity` and `registers` as the library reads
    them. `kept` when it was read before the robot came up rather than just now: the robot running has the bus, and
    nothing here changes but by commissioning the motor, which needs the robot down."""

    arm: str
    joint: str
    interface: str
    slave_id: int
    master_id: int
    read_at: datetime
    kept: bool
    identity: Any
    registers: list[dict[str, Any]]
