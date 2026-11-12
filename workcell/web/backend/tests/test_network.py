"""The box's PCIe CAN card, read off a sysfs tree and a link listing of the test's own."""

from pathlib import Path

import pytest
from conftest import ROBOT
from fastapi.testclient import TestClient

from anvil_web import network

CARD = "0000:03:00.0"
# A healthy card's config space begins with its vendor id, little-endian; a lost one's reads all ones.
ANSWERING = b"\xd4\x1f\x00\x20" + b"\x00" * 60
GONE = b"\xff" * 64


def _pci(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, config: bytes = ANSWERING, with_card: bool = True) -> None:
    devices = tmp_path / "pci"
    cards = {"0000:00:1f.0": ("0x8086", "0xa348"), **({CARD: ("0x1fd4", "0x2000")} if with_card else {})}
    for address, (vendor, device) in cards.items():
        (devices / address).mkdir(parents=True)
        (devices / address / "vendor").write_text(f"{vendor}\n")
        (devices / address / "device").write_text(f"{device}\n")
        (devices / address / "config").write_bytes(config)
    monkeypatch.setattr(network, "PCI_DEVICES", devices)


def _links(monkeypatch: pytest.MonkeyPatch, counters: dict[str, tuple[int, int]]) -> None:
    """What `ip -json -details link show type can` says of each link, its berr counters rx then tx."""
    links = [
        {"ifname": name, "linkinfo": {"info_data": {"state": "ERROR-ACTIVE", "berr_counter": {"rx": rx, "tx": tx}}}}
        for name, (rx, tx) in counters.items()
    ]
    monkeypatch.setattr(network, "_ip", lambda **_: links)


def test_a_box_without_the_card_has_none_and_one_whose_card_answers_has_it_whole(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _pci(tmp_path, monkeypatch, with_card=False)
    assert network.can_card() is None
    _pci(tmp_path / "again", monkeypatch)
    _links(monkeypatch, {"anvil_can0": (0, 0), "anvil_can1": (3, 0)})
    assert network.can_card() == network.CanCard(address=CARD, lost=None)


def test_a_card_off_the_bus_is_lost_by_its_config_space_or_by_a_links_counters(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _pci(tmp_path, monkeypatch, config=GONE)
    _links(monkeypatch, {"anvil_can0": (0, 0)})
    card = network.can_card()
    assert card is not None
    assert card.lost is not None
    assert "0000:03:00.0" in card.lost, card.lost
    assert "all ones" in card.lost, card.lost
    assert "reboot" in card.lost, card.lost

    _pci(tmp_path / "again", monkeypatch)
    _links(monkeypatch, {"anvil_can0": (0, 0), "anvil_can1": (511, 0)})
    card = network.can_card()
    assert card is not None
    assert card.lost is not None
    assert "anvil_can1" in card.lost, card.lost
    assert "511 rx" in card.lost, card.lost
    assert "ERROR-ACTIVE" in card.lost, card.lost


def test_a_lost_card_is_on_system_and_refuses_a_start_in_its_own_words(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _pci(tmp_path, monkeypatch, config=GONE)
    _links(monkeypatch, {})
    # A start on metal is what the card refuses; the sim has no card to lose.
    assert client.put("/api/v1/robot/sim", json={"sim": False}).status_code == 200
    card = client.get("/api/v1/system").json()["can_card"]
    assert card["address"] == CARD, card
    assert "all ones" in card["lost"], card
    refused = client.post(ROBOT)
    assert refused.status_code == 422, refused.text
    assert refused.json() == {"code": "can_card_lost", "message": card["lost"]}, refused.text
    assert client.get(ROBOT).json()["phase"] == "down"
