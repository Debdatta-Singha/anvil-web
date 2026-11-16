import anvil
import anvil.hw
import pytest
from anvil.apps import GloveHandPoll, GloveMode, GloveSlot
from anvil.workcell import Side

from anvil_web.gloves import REOPEN_S, Gloves


class _Receiver:
    """A receiver whose left glove went quiet with its hand following it, and whose right glove went quiet with its hand
    off."""

    def __init__(self) -> None:
        self.modes: dict[Side, GloveMode] = {}

    def slots(self) -> list[GloveSlot]:
        return [GloveSlot(side=Side.LEFT, glove="UDCAPE1L0042"), GloveSlot(side=Side.RIGHT, glove="UDCAPE1R0017")]

    def poll(self) -> list[GloveHandPoll]:
        def hand(side: Side, calibrated: bool, mode: GloveMode) -> GloveHandPoll:
            return GloveHandPoll(
                side=side, readings=0, sensors=[], calibrated=calibrated, angles=None, mode=mode, a_pressed=False
            )

        return [
            hand(side=Side.LEFT, calibrated=True, mode=GloveMode.FOLLOW),
            hand(side=Side.RIGHT, calibrated=True, mode=GloveMode.OFF),
        ]

    def set_mode(self, side: Side, mode: GloveMode) -> None:
        self.modes[side] = mode


class _Hand:
    def __init__(self) -> None:
        self.sent: list[list[float]] = []

    def send(self, angles: list[float]) -> None:
        self.sent.append(angles)


def test_a_hand_whose_glove_goes_quiet_is_switched_off_with_its_quest_controller() -> None:
    receiver, hands, switched = _Receiver(), {Side.LEFT: _Hand(), Side.RIGHT: _Hand()}, []
    gloves = Gloves(switch_quest=lambda side, on: switched.append((side, on)))
    gloves._teleop = receiver  # noqa: SLF001
    gloves._driven = hands  # noqa: SLF001
    gloves._tick()  # noqa: SLF001
    assert receiver.modes == {Side.LEFT: GloveMode.OFF}
    assert switched == [(Side.LEFT, False)]
    assert not any(hand.sent for hand in hands.values())


def test_a_hand_that_does_not_open_is_opened_again_after_a_wait(monkeypatch: pytest.MonkeyPatch) -> None:
    opened: list[str] = []

    class _RealHand:
        def __init__(self, link: str, **_: object) -> None:
            opened.append(link)
            if len(opened) == 1:
                down = f"{link} is down, as Activate leaves it for a moment"
                raise anvil.OperationError(down)

        def set_speed(self, speed: float) -> None:
            pass

    monkeypatch.setattr(anvil.hw, "RealHand", _RealHand)
    gloves = Gloves(switch_quest=lambda **_: None)
    gloves._found = [anvil.hw.FoundRealHand(side=Side.LEFT, link="can0")]  # noqa: SLF001
    gloves._connect()  # noqa: SLF001
    gloves._connect()  # noqa: SLF001
    assert opened == ["can0"], "a hand is tried again only after REOPEN_S"
    assert gloves._hand_errors == {Side.LEFT: "can0 is down, as Activate leaves it for a moment"}  # noqa: SLF001
    gloves._hand_tried[Side.LEFT] -= REOPEN_S  # noqa: SLF001
    gloves._connect()  # noqa: SLF001
    assert opened == ["can0", "can0"]
    assert (list(gloves._driven), gloves._hand_errors) == ([Side.LEFT], {})  # noqa: SLF001
