"""Tuning profiles: named tunings of a controller, switched to with a click or a headset button, each the pair of an
arm preset and a gripper preset, saved from what the controller runs and shared by every profile that names them. Kept
in the preferences and judged against the workcell's arms: an arm preset holds gains per kind of arm, a variant in a
role, and a gripper preset one gripper's settings, so either fits a robot made of the arms it was saved on, however many
and whichever way round."""

import json
from typing import Any

import anvil.control
import anvil.workcell

from . import config
from .config import ArmKindGains, ArmPreset, Gains, GripperPreset, TuningProfile, TuningStore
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


def save(store: TuningStore) -> None:
    config.update_preferences(change=lambda preferences: preferences.model_copy(update={"tuning": store}))


def profile(store: TuningStore, profile_id: int) -> TuningProfile:
    """The profile numbered `profile_id`; a 404 for a number no profile has."""
    found = next((one for one in store.profiles if one.id == profile_id), None)
    if found is None:
        message = f"no tuning profile {profile_id}; GET /tuning/profiles lists them"
        raise ApiError(status_code=404, code="no_profile", message=message)
    return found


def arm_preset(store: TuningStore, preset_id: int) -> ArmPreset:
    """The arm preset numbered `preset_id`; a 404 for a number no arm preset has."""
    found = next((one for one in store.arm_presets if one.id == preset_id), None)
    if found is None:
        message = f"no arm preset {preset_id}; GET /tuning/profiles lists them"
        raise ApiError(status_code=404, code="no_arm_preset", message=message)
    return found


def gripper_preset(store: TuningStore, preset_id: int) -> GripperPreset:
    """The gripper preset numbered `preset_id`; a 404 for a number no gripper preset has."""
    found = next((one for one in store.gripper_presets if one.id == preset_id), None)
    if found is None:
        message = f"no gripper preset {preset_id}; GET /tuning/profiles lists them"
        raise ApiError(status_code=404, code="no_gripper_preset", message=message)
    return found


def unfit(preset: ArmPreset, workcell: anvil.workcell.WorkcellConfig) -> str | None:
    """Why `preset` cannot be applied to `workcell`'s arms, `None` when it can: an arm of a kind it holds no gains
    for, or of another number of joints than it holds gains for."""
    held = {(gains.variant, gains.role): gains for gains in preset.arms}
    for arm in workcell.robot.arms:
        kind = arm_kind(arm)
        gains = held.get(kind)
        if gains is None:
            return f"{arm.name} is a {_kind_label(kind)} arm, which the {preset.name} arm preset holds no gains for"
        if len(gains.joints) != len(arm.description.joints):
            return (
                f"{arm.name} has {len(arm.description.joints)} joints and the {preset.name} arm preset's "
                f"{_kind_label(kind)} gains cover {len(gains.joints)}"
            )
    return None


def gripper_fits(preset: GripperPreset, workcell: anvil.workcell.WorkcellConfig) -> bool:
    return any(gripper_of(arm) == preset.gripper for arm in workcell.robot.arms)


def view(store: TuningStore, workcell: anvil.workcell.WorkcellConfig) -> TuningProfiles:
    """Every profile and preset, judged against `workcell`'s arms, each preset with the profiles made with it."""
    return TuningProfiles(
        profiles=[
            TuningProfileView(
                **one.model_dump(),
                unfit=unfit(preset=arm_preset(store=store, preset_id=one.arm_preset), workcell=workcell),
                active=store.active.get(one.controller) == one.id,
            )
            for one in store.profiles
        ],
        arm_presets=[
            ArmPresetView(
                **one.model_dump(),
                unfit=unfit(preset=one, workcell=workcell),
                profiles=[profile.id for profile in with_arm_preset(store=store, preset_id=one.id)],
            )
            for one in store.arm_presets
        ],
        gripper_presets=[
            GripperPresetView(
                **one.model_dump(),
                fits=gripper_fits(preset=one, workcell=workcell),
                profiles=[profile.id for profile in with_gripper_preset(store=store, preset_id=one.id)],
            )
            for one in store.gripper_presets
        ],
    )


def applied(
    store: TuningStore, profile: TuningProfile, settings: Json, workcell: anvil.workcell.WorkcellConfig
) -> Json:
    """`settings`, a controller's as the SDK writes them, with `profile`'s arm preset's gains and speeds written over
    each arm's and its gripper preset's settings over each gripper the preset is for; refused for a profile whose arm
    preset does not fit."""
    arms = arm_preset(store=store, preset_id=profile.arm_preset)
    reason = unfit(preset=arms, workcell=workcell)
    if reason is not None:
        message = f"the {profile.name} profile does not fit this robot: {reason}"
        raise ApiError(status_code=422, code="profile_doesnt_fit", message=message)
    grip = None if profile.gripper_preset is None else gripper_preset(store=store, preset_id=profile.gripper_preset)
    held = {(gains.variant, gains.role): gains for gains in arms.arms}
    # The settings carry one tuning per arm, null past the arms the controller drives.
    for arm, arm_tuning in zip(workcell.robot.arms, settings["tuning"], strict=False):
        if arm_tuning is None:
            continue
        kind_gains = held[arm_kind(arm)]
        for joint, gains in zip(arm_tuning["joints"], kind_gains.joints, strict=True):
            joint["kp"], joint["kd"] = gains.kp, gains.kd
        max_dps = [gains.max_dps for gains in kind_gains.joints]
        if None not in max_dps:
            arm_tuning["speed"]["max_dps"] = max_dps
        if kind_gains.tcp_max_mps is not None:
            arm_tuning["speed"]["tcp_max_mps"] = kind_gains.tcp_max_mps
        gripper = arm_tuning["gripper"]
        if grip is not None and gripper is not None and gripper_of(arm) == grip.gripper:
            gripper["kp"], gripper["kd"] = grip.kp, grip.kd
            gripper["assist"] = dict(grip.assist)
    return settings


def captured_arms(settings: Json, workcell: anvil.workcell.WorkcellConfig) -> list[ArmKindGains]:
    """What a controller runs now, as an arm preset holds it: one tuning per kind of arm. Two arms of a kind tuned apart
    are refused, since a preset holds one tuning for both."""
    by_kind: dict[tuple[str, str], tuple[str, ArmKindGains]] = {}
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
        kind_gains = ArmKindGains(variant=kind[0], role=kind[1], joints=joints, tcp_max_mps=speed["tcp_max_mps"])
        seen = by_kind.get(kind)
        if seen is None:
            by_kind[kind] = (arm.name, kind_gains)
        elif seen[1] != kind_gains:
            message = (
                f"{seen[0]} and {arm.name} are both {_kind_label(kind)} arms tuned differently; an arm preset holds "
                "one tuning for every arm of a kind, so give them the same gains and speeds first"
            )
            raise ApiError(status_code=422, code="refused", message=message)
    return [gains for _, gains in by_kind.values()]


def captured_gripper(settings: Json, workcell: anvil.workcell.WorkcellConfig, gripper: str | None) -> dict[str, Any]:
    """The settings a controller runs `gripper` with now, the first arm's gripper when none is named, as a preset
    holds them. Two arms carrying it with different settings are refused, since a preset holds one for both."""
    arms = workcell.robot.arms
    if gripper is None:
        gripper = gripper_of(arms[0])
    found: tuple[str, dict[str, Any]] | None = None
    for arm, arm_tuning in zip(arms, settings["tuning"], strict=False):
        if arm_tuning is None or arm_tuning["gripper"] is None or gripper_of(arm) != gripper:
            continue
        running = {"kp": arm_tuning["gripper"]["kp"], "kd": arm_tuning["gripper"]["kd"]}
        running["assist"] = dict(arm_tuning["gripper"]["assist"])
        if found is None:
            found = (arm.name, running)
        elif found[1] != running:
            message = (
                f"{found[0]} and {arm.name} both carry a {gripper} with different settings; a preset holds one "
                "setting for every arm carrying it, so give them the same first"
            )
            raise ApiError(status_code=422, code="refused", message=message)
    if found is None:
        carried = ", ".join(sorted({gripper_of(arm) for arm in arms}))
        message = f"no arm of this robot carries a {gripper} the controller tunes; the grippers are {carried}"
        raise ApiError(status_code=422, code="refused", message=message)
    return {"gripper": gripper, **found[1]}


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
    store = load()
    store.active[controller] = profile_id
    save(store)


def forget_active(controller: str) -> None:
    """A retune by hand leaves `controller` on no profile, so the next robot up starts it on the workcell's tuning."""
    store = load()
    if store.active.pop(controller, None) is not None:
        save(store)


def apply_kept(
    handles: dict[str, anvil.control.ControllerHandle], workcell: anvil.workcell.WorkcellConfig, hub: Hub
) -> None:
    """Retunes each controller of `handles` to the profile it was last switched to, as the robot comes up on
    `workcell`. One that was deleted, no longer fits or the controller refuses is forgotten, the controller left on the
    workcell's tuning, so a stale profile never keeps the robot down."""
    store = load()
    for controller, profile_id in list(store.active.items()):
        handle = handles.get(controller)
        if handle is None:
            continue
        found = next((one for one in store.profiles if one.id == profile_id), None)
        gone = _kept_gone(store=store, found=found, profile_id=profile_id, handle=handle, workcell=workcell)
        if gone is None:
            hub.event(kind="settings", message=f"the {controller} controller starts on the {found.name} profile")
            continue
        del store.active[controller]
        save(store)
        hub.event(kind="settings", message=f"the {controller} controller starts on the workcell's tuning: its {gone}")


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
    reason = unfit(preset=found_arms, workcell=workcell)
    if reason is not None:
        return f"{found.name} profile no longer fits: {reason}"
    settings = applied(store=store, profile=found, settings=json.loads(handle.settings_json()), workcell=workcell)
    try:
        handle.configure_json(settings=json.dumps(settings))
    except (ValueError, RuntimeError) as refused:
        return f"{found.name} profile was refused: {refused}"
    return None
