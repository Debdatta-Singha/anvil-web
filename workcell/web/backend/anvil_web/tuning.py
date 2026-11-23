"""Tuning profiles: named tunings of a controller, switched to with a click or a headset button, each the pair of an
arm preset and a gripper preset, saved from what the controller runs and shared by every profile that names them. Kept
in the preferences and judged against the workcell's arms: an arm preset holds gains per kind of arm, a variant in a
role, and a gripper preset one gripper's settings, so either fits a robot made of the arms it was saved on, however many
and whichever way round. Where arms of a kind, or arms carrying a gripper, are tuned apart, each arm past the first
holds its own, by name, over the preset's."""

import json
from collections.abc import Callable
from typing import Any

import anvil.control
import anvil.workcell

from . import config
from .config import ArmKindGains, ArmPreset, Gains, GripperPreset, GripperSettings, TuningProfile, TuningStore
from .models import ApiError, ArmPresetView, GripperPresetView, TuningProfiles, TuningProfileView
from .stream import Hub

type Json = Any


def arm_kind(arm: anvil.workcell.ArmConfig) -> tuple[str, str]:
    """What kind of arm it is to a profile: its variant, `family/vN`, in its role."""
    return arm.description.variant, str(arm.role)


def gripper_of(arm: anvil.workcell.ArmConfig) -> str:
    """The gripper the arm carries, `family/vN`, which a preset is for; `external` for one its own code drives, which
    no controller tunes."""
    gripper = arm.description.gripper
    if isinstance(gripper, anvil.workcell.ExternalGripper):
        return "external"
    return f"{gripper.family}/v{gripper.version}"


def _kind_label(kind: tuple[str, str]) -> str:
    variant, role = kind
    return f"{role} {variant}"


def load() -> TuningStore:
    return config.load_preferences().tuning


def edit[T](change: Callable[[TuningStore], T]) -> tuple[TuningStore, T]:
    """Makes `change` to the store as saved now, read and saved as one change to the preferences, so of two edits at
    once each keeps the other's; a refusal `change` raises saves nothing. The store saved, and what `change` gave."""
    returned: list[T] = []

    def changed(preferences: config.Preferences) -> config.Preferences:
        store = preferences.tuning.model_copy(deep=True)
        returned.append(change(store))
        return preferences.model_copy(update={"tuning": store})

    return config.update_preferences(change=changed).tuning, returned[0]


def profile(store: TuningStore, profile_id: int) -> TuningProfile:
    """The profile numbered `profile_id`; a 404 for a number no profile has."""
    found = next((one for one in store.profiles if one.id == profile_id), None)
    if found is None:
        message = f"no tuning profile {profile_id}; Settings > Gains & speeds lists the ones there are"
        raise ApiError(status_code=404, code="not_found", message=message)
    return found


def arm_preset(store: TuningStore, preset_id: int) -> ArmPreset:
    """The arm preset numbered `preset_id`; a 404 for a number no arm preset has."""
    found = next((one for one in store.arm_presets if one.id == preset_id), None)
    if found is None:
        message = f"no arm preset {preset_id}; Settings > Gains & speeds lists the ones there are"
        raise ApiError(status_code=404, code="not_found", message=message)
    return found


def gripper_preset(store: TuningStore, preset_id: int) -> GripperPreset:
    """The gripper preset numbered `preset_id`; a 404 for a number no gripper preset has."""
    found = next((one for one in store.gripper_presets if one.id == preset_id), None)
    if found is None:
        message = f"no gripper preset {preset_id}; Settings > Gains & speeds lists the ones there are"
        raise ApiError(status_code=404, code="not_found", message=message)
    return found


def gains_for(preset: ArmPreset, arm: anvil.workcell.ArmConfig) -> ArmKindGains | None:
    """The gains `preset` holds for `arm`: its own, by name, else its kind's; `None` when it holds neither."""
    variant, role = arm_kind(arm)
    held = {(gains.variant, gains.role, gains.arm): gains for gains in preset.arms}
    return held.get((variant, role, arm.name)) or held.get((variant, role, None))


def unfit(preset: ArmPreset, workcell: anvil.workcell.WorkcellConfig, controllers: list[str]) -> str | None:
    """Why `preset` cannot be applied to `workcell`'s robot, which holds `controllers`, `None` when it can: its
    controller is not among them, or an arm is of a kind it holds no gains for, or of another number of joints than it
    holds gains for."""
    if preset.controller not in controllers:
        return f"this robot holds no {preset.controller} controller; it holds {', '.join(controllers)}"
    for arm in workcell.robot.arms:
        kind = arm_kind(arm)
        gains = gains_for(preset=preset, arm=arm)
        if gains is None:
            return f"{arm.name} is a {_kind_label(kind)} arm, which the {preset.name} arm preset holds no gains for"
        if len(gains.joints) != len(arm.description.joints):
            return (
                f"{arm.name} has {len(arm.description.joints)} joints and the {preset.name} arm preset's "
                f"{_kind_label(kind)} gains cover {len(gains.joints)}"
            )
    return None


def refuse_unfit(
    profile: TuningProfile, preset: ArmPreset, workcell: anvil.workcell.WorkcellConfig, controllers: list[str]
) -> None:
    """Refuses `profile`, made of `preset`, for `workcell` when `preset` does not fit its robot, which holds
    `controllers`."""
    reason = unfit(preset=preset, workcell=workcell, controllers=controllers)
    if reason is not None:
        message = f"the {profile.name} profile does not fit this robot: {reason}"
        raise ApiError(status_code=422, code="profile_doesnt_fit", message=message)


def gripper_fits(preset: GripperPreset, workcell: anvil.workcell.WorkcellConfig) -> bool:
    return any(gripper_of(arm) == preset.gripper for arm in workcell.robot.arms)


def view(store: TuningStore, workcell: anvil.workcell.WorkcellConfig | None, controllers: list[str]) -> TuningProfiles:
    """Every profile and preset, judged against `workcell`'s robot, which holds `controllers`, each preset with the
    profiles made with it; judged against nothing with no workcell."""
    return TuningProfiles(
        judged=workcell is not None,
        profiles=[
            profile_view(store=store, profile=one, workcell=workcell, controllers=controllers) for one in store.profiles
        ],
        arm_presets=[
            arm_preset_view(store=store, preset=one, workcell=workcell, controllers=controllers)
            for one in store.arm_presets
        ],
        gripper_presets=[
            gripper_preset_view(store=store, preset=one, workcell=workcell) for one in store.gripper_presets
        ],
    )


def profile_view(
    store: TuningStore,
    profile: TuningProfile,
    workcell: anvil.workcell.WorkcellConfig | None,
    controllers: list[str],
) -> TuningProfileView:
    """`profile` judged against `workcell`'s robot, which holds `controllers`, and whether its controller is on it."""
    arms = arm_preset(store=store, preset_id=profile.arm_preset)
    return TuningProfileView(
        **profile.model_dump(),
        unfit=None if workcell is None else unfit(preset=arms, workcell=workcell, controllers=controllers),
        active=store.active.get(profile.controller) == profile.id,
    )


def arm_preset_view(
    store: TuningStore, preset: ArmPreset, workcell: anvil.workcell.WorkcellConfig | None, controllers: list[str]
) -> ArmPresetView:
    """`preset` judged against `workcell`'s robot, which holds `controllers`, with the profiles made with it."""
    return ArmPresetView(
        **preset.model_dump(),
        unfit=None if workcell is None else unfit(preset=preset, workcell=workcell, controllers=controllers),
        profiles=[profile.id for profile in with_arm_preset(store=store, preset_id=preset.id)],
    )


def gripper_preset_view(
    store: TuningStore, preset: GripperPreset, workcell: anvil.workcell.WorkcellConfig | None
) -> GripperPresetView:
    """`preset` judged against `workcell`'s arms, with the profiles made with it."""
    return GripperPresetView(
        **preset.model_dump(),
        fits=None if workcell is None else gripper_fits(preset=preset, workcell=workcell),
        profiles=[profile.id for profile in with_gripper_preset(store=store, preset_id=preset.id)],
    )


def applied(
    store: TuningStore,
    profile: TuningProfile,
    settings: Json,
    workcell: anvil.workcell.WorkcellConfig,
    controllers: list[str],
) -> Json:
    """`settings`, a controller's as the SDK writes them, with `profile`'s arm preset's gains and speeds written over
    each arm's and its gripper preset's settings over each gripper the preset is for; refused for a profile whose arm
    preset does not fit the robot, which holds `controllers`."""
    arms = arm_preset(store=store, preset_id=profile.arm_preset)
    refuse_unfit(profile=profile, preset=arms, workcell=workcell, controllers=controllers)
    grip = None if profile.gripper_preset is None else gripper_preset(store=store, preset_id=profile.gripper_preset)
    # The settings carry one tuning per arm the controller drives.
    for arm, arm_tuning in zip(workcell.robot.arms, settings["tuning"], strict=False):
        if arm_tuning is None:
            continue
        arm_gains = gains_for(preset=arms, arm=arm)
        for joint, gains in zip(arm_tuning["joints"], arm_gains.joints, strict=True):
            joint["kp"], joint["kd"] = gains.kp, gains.kd
        max_dps = [gains.max_dps for gains in arm_gains.joints]
        if None not in max_dps:
            arm_tuning["speed"]["max_dps"] = max_dps
        if arm_gains.tcp_max_mps is not None:
            arm_tuning["speed"]["tcp_max_mps"] = arm_gains.tcp_max_mps
        gripper = arm_tuning["gripper"]
        if grip is not None and gripper is not None and gripper_of(arm) == grip.gripper:
            own = grip.arms.get(arm.name, grip)
            gripper["kp"], gripper["kd"] = own.kp, own.kd
            gripper["assist"] = dict(own.assist)
    return settings


def captured_arms(settings: Json, workcell: anvil.workcell.WorkcellConfig) -> list[ArmKindGains]:
    """What a controller runs now, as an arm preset holds it: one tuning per kind of arm, the first arm's of that kind,
    and each later arm's own, by name, where it is tuned apart from that."""
    by_kind: dict[tuple[str, str], ArmKindGains] = {}
    captured: list[ArmKindGains] = []
    for arm, arm_tuning in zip(workcell.robot.arms, settings["tuning"], strict=False):
        if arm_tuning is None:
            continue
        kind = arm_kind(arm)
        speed = arm_tuning["speed"]
        max_dps = speed["max_dps"] or [None] * len(arm_tuning["joints"])
        joints = [
            Gains(kp=joint["kp"], kd=joint["kd"], max_dps=joint_max_dps)
            for joint, joint_max_dps in zip(arm_tuning["joints"], max_dps, strict=True)
        ]
        arm_gains = ArmKindGains(variant=kind[0], role=kind[1], joints=joints, tcp_max_mps=speed["tcp_max_mps"])
        kind_gains = by_kind.setdefault(kind, arm_gains)
        if kind_gains is arm_gains:
            captured.append(arm_gains)
        elif kind_gains != arm_gains:
            captured.append(arm_gains.model_copy(update={"arm": arm.name}))
    return captured


def captured_gripper(settings: Json, workcell: anvil.workcell.WorkcellConfig, gripper: str | None) -> dict[str, Any]:
    """The settings a controller runs `gripper` with now, the first arm's gripper when none is named, as a preset
    holds them: the first arm's to carry it, and each later arm's own, by name, where it is tuned apart from that."""
    arms = workcell.robot.arms
    if gripper is None:
        gripper = gripper_of(arms[0])
    found: GripperSettings | None = None
    apart: dict[str, GripperSettings] = {}
    for arm, arm_tuning in zip(arms, settings["tuning"], strict=False):
        if arm_tuning is None or arm_tuning["gripper"] is None or gripper_of(arm) != gripper:
            continue
        running = GripperSettings(**{field: arm_tuning["gripper"][field] for field in ("kp", "kd", "assist")})
        if found is None:
            found = running
        elif found != running:
            apart[arm.name] = running
    if found is None:
        carried = ", ".join(sorted({gripper_of(arm) for arm in arms}))
        message = f"no arm of this robot carries {gripper} the controller tunes; the grippers are {carried}"
        raise ApiError(status_code=422, code="refused", message=message)
    return {"gripper": gripper, **found.model_dump(), "arms": apart}


def add_profile(
    store: TuningStore, name: str, controller: str, arm_preset_id: int, gripper_preset_id: int | None
) -> TuningProfile:
    """Adds a profile of `controller` made of the two presets to `store`; refused for an arm preset of another
    controller, whose gains are tuned for how that one drives."""
    arms = arm_preset(store=store, preset_id=arm_preset_id)
    if arms.controller != controller:
        message = f"the {arms.name} arm preset is the {arms.controller} controller's, not the {controller} controller's"
        raise ApiError(status_code=422, code="refused", message=message)
    if gripper_preset_id is not None:
        gripper_preset(store=store, preset_id=gripper_preset_id)
    unique_name(taken=[one.name for one in store.profiles if one.controller == controller], name=name)
    added = TuningProfile(
        id=store.next_id,
        name=name,
        controller=controller,
        arm_preset=arm_preset_id,
        gripper_preset=gripper_preset_id,
    )
    store.next_id += 1
    store.profiles.append(added)
    return added


def add_arm_preset(
    store: TuningStore, name: str, controller: str, settings: Json, workcell: anvil.workcell.WorkcellConfig
) -> ArmPreset:
    """Adds a preset of the arm gains and speeds `controller` runs now to `store`."""
    unique_name(taken=[one.name for one in store.arm_presets if one.controller == controller], name=name)
    added = ArmPreset(
        id=store.next_id, name=name, controller=controller, arms=captured_arms(settings=settings, workcell=workcell)
    )
    store.next_id += 1
    store.arm_presets.append(added)
    return added


def add_gripper_preset(
    store: TuningStore, name: str, settings: Json, workcell: anvil.workcell.WorkcellConfig, gripper: str | None
) -> GripperPreset:
    """Adds a preset of the settings a controller runs `gripper` with now to `store`."""
    captured = captured_gripper(settings=settings, workcell=workcell, gripper=gripper)
    unique_name(taken=[one.name for one in store.gripper_presets if one.gripper == captured["gripper"]], name=name)
    added = GripperPreset(id=store.next_id, name=name, **captured)
    store.next_id += 1
    store.gripper_presets.append(added)
    return added


def unique_name(taken: list[str], name: str) -> None:
    """Refuses `name` when it is among `taken`, the names of its kind beside it: a name is how the operator tells them
    apart."""
    if name in taken:
        raise ApiError(status_code=422, code="refused", message=f"{name} is taken; pick another name")


def with_arm_preset(store: TuningStore, preset_id: int) -> list[TuningProfile]:
    return [one for one in store.profiles if one.arm_preset == preset_id]


def with_gripper_preset(store: TuningStore, preset_id: int) -> list[TuningProfile]:
    return [one for one in store.profiles if one.gripper_preset == preset_id]


def unused(made_with: list[TuningProfile], what: str) -> None:
    """Refuses deleting the preset `what` while a profile is made with it, which would then run something else."""
    names = [one.name for one in made_with]
    if names:
        profiles = f"the {', '.join(names)} profile{'s' if len(names) > 1 else ''}"
        message = f"{what} is in {profiles}; change or delete {'those' if len(names) > 1 else 'it'} first"
        raise ApiError(status_code=422, code="refused", message=message)


def remember_active(controller: str, profile_id: int) -> None:
    """Keeps `profile_id` as the profile `controller` is on, which the next robot up starts it on."""
    edit(change=lambda store: store.active.update({controller: profile_id}))


def forget_active(controller: str) -> None:
    """A retune by hand leaves `controller` on no profile, so the next robot up starts it on the workcell's tuning."""
    if controller in load().active:
        edit(change=lambda store: store.active.pop(controller, None))


def apply_kept(
    handles: dict[str, anvil.control.ControllerHandle], workcell: anvil.workcell.WorkcellConfig, hub: Hub
) -> None:
    """Retunes each controller of `handles` to the profile it was last switched to, as the robot comes up on
    `workcell`. One that was deleted, no longer fits or the controller refuses is forgotten, the controller left on the
    workcell's tuning, so a stale profile never keeps the robot down."""
    store = load()
    forgotten: dict[str, int] = {}
    for controller, profile_id in store.active.items():
        handle = handles.get(controller)
        if handle is None:
            continue
        found = next((one for one in store.profiles if one.id == profile_id), None)
        gone = _kept_gone(store=store, found=found, profile_id=profile_id, handle=handle, workcell=workcell)
        if gone is None:
            hub.event(kind="settings", message=f"the {controller} controller starts on the {found.name} profile")
            continue
        forgotten[controller] = profile_id
        hub.event(kind="settings", message=f"the {controller} controller starts on the workcell's tuning: its {gone}")

    def forget(saved: TuningStore) -> None:
        for controller, profile_id in forgotten.items():
            if saved.active.get(controller) == profile_id:
                del saved.active[controller]

    if forgotten:
        edit(change=forget)


def _kept_gone(
    store: TuningStore,
    found: TuningProfile | None,
    profile_id: int,
    handle: anvil.control.ControllerHandle,
    workcell: anvil.workcell.WorkcellConfig,
) -> str | None:
    """Retunes `handle` to `found`, and says why it could not when it could not: `None` once the controller runs it."""
    if found is None:
        return f"profile {profile_id} was deleted"
    found_arms = next((one for one in store.arm_presets if one.id == found.arm_preset), None)
    if found_arms is None:
        return f"{found.name} profile's arm preset was deleted"
    # The robot holds the controller `handle` is, the one the profile is for.
    controllers = [found.controller]
    reason = unfit(preset=found_arms, workcell=workcell, controllers=controllers)
    if reason is not None:
        return f"{found.name} profile no longer fits: {reason}"
    settings = applied(
        store=store,
        profile=found,
        settings=json.loads(handle.settings_json()),
        workcell=workcell,
        controllers=controllers,
    )
    try:
        handle.configure_json(settings=json.dumps(settings))
    except (ValueError, RuntimeError) as refused:
        return f"{found.name} profile was refused: {refused}"
    return None
