"""What the box's network interfaces say about themselves. `GET /system/network`: the connectivity the backend can see,
each interface and its addresses, which carries the default route, and whether a well-known address on the internet
answers. A CAN link's counters and controller state, for the hardware report. Read with `ip`, `iwgetid` and `/sys`,
which every supported platform has; joining a network is not done here."""

import json
import shutil
import socket
import subprocess
from pathlib import Path

from .models import CanCard, CanLink, NetworkInterface, NetworkStatus

# Where an interface's kind is read from.
SYS_NET = Path("/sys/class/net")
# Where the PCI devices the box has are read from, and the one CAN card known, the SUNIX SDC a devbox carries, by
# vendor and device id.
PCI_DEVICES = Path("/sys/bus/pci/devices")
CAN_CARD_ID = ("0x1fd4", "0x2000")
# What a PCI device's config space reads, its vendor id first, once it has dropped off the bus: all ones.
VENDOR_GONE = 0xFFFF
# What a CAN controller's error counters read, all ones of a 9-bit register, once the device behind them has dropped
# off the PCIe bus while the kernel still has the link up; a counter counting never reaches it.
COUNTER_GONE = 511
# A TCP port on the internet nearly every network lets through, and how long it may take to answer.
INTERNET_PROBE = ("1.1.1.1", 443)
INTERNET_TIMEOUT_S = 1.5
COMMAND_TIMEOUT_S = 2.0
# The kernel's counters a CAN link is read for.
COUNTERS = ("rx_packets", "tx_packets", "rx_errors", "tx_errors", "rx_dropped", "tx_dropped")


def status(port: int) -> NetworkStatus:
    interfaces = _interfaces()
    default = next((interface.name for interface in interfaces if interface.default_route), None)
    return NetworkStatus(
        interfaces=interfaces, default_route=default, internet=_internet(), page_urls=page_urls(port=port)
    )


def page_urls(port: int) -> list[str]:
    """Where another machine on the box's network opens the page served on `port`: each IPv4 address of a Wi-Fi or
    Ethernet interface that is up, Wi-Fi first, the default route's first of each."""
    lan = [interface for interface in _interfaces() if interface.up and interface.kind in {"wifi", "ethernet"}]
    lan.sort(key=lambda interface: (interface.kind != "wifi", not interface.default_route))
    return [f"http://{address}:{port}" for interface in lan for address in interface.addresses if ":" not in address]


def _interfaces() -> list[NetworkInterface]:
    routes = _ip(args=["route", "show", "default"])
    default = next((route["dev"] for route in routes if "dev" in route), None)
    return [
        _interface(link=link, default=default)
        for link in _ip(args=["address", "show"])
        if link.get("link_type") != "loopback"
    ]


def ifindex(interface: str) -> int | None:
    """The kernel's index of `interface`, new each time its adapter is plugged in; `None` while it has none."""
    try:
        return int((SYS_NET / interface / "ifindex").read_text())
    except (OSError, ValueError):
        return None


def can_card() -> CanCard | None:
    """The PCIe CAN card the box has, `None` on a box without one, and why it is lost where it is: its config space
    reading all ones, or a CAN link's error counters doing so. Read fresh each time, since a card knocked off the bus
    stays enumerated, and said whole, so the page and a refused start say the same thing."""
    address = _can_card_address()
    if address is None:
        return None
    lost = f"The CAN card at {address} has dropped off the PCIe bus"
    reboot = "Nothing restores CAN but a reboot of the robot's computer."
    try:
        vendor = int.from_bytes((PCI_DEVICES / address / "config").read_bytes()[:2], "little")
    except OSError as error:
        return CanCard(address=address, lost=f"{lost}: its config space would not read ({error}). {reboot}")
    if vendor == VENDOR_GONE:
        return CanCard(address=address, lost=f"{lost}: its config space reads all ones. {reboot}")
    for link in _ip(args=["-details", "link", "show", "type", "can"]):
        info = (link.get("linkinfo") or {}).get("info_data") or {}
        errors = info.get("berr_counter") or {}
        if COUNTER_GONE in (errors.get("rx"), errors.get("tx")):
            sign = f"{link['ifname']}'s error counters read {errors.get('rx')} rx / {errors.get('tx')} tx, all ones"
            return CanCard(
                address=address, lost=f"{lost}: {sign}, while the link reports {info.get('state')}. {reboot}"
            )
    return CanCard(address=address, lost=None)


def _can_card_address() -> str | None:
    if not PCI_DEVICES.is_dir():
        return None
    for device in sorted(PCI_DEVICES.iterdir()):
        if (_text(path=device / "vendor"), _text(path=device / "device")) == CAN_CARD_ID:
            return device.name
    return None


def _text(path: Path) -> str | None:
    try:
        return path.read_text().strip()
    except OSError:
        return None


def can_link(interface: str, ifindex_at_up: int | None = None) -> CanLink:
    """The kernel's packet, error and drop counts for `interface` since it came up, and the CAN controller's state and
    error counters where its driver says; each `None` where the host does not have it, as in a sim. Given the link's
    index as the robot came up on it, whether its adapter is still plugged in, and whether it is the same one: an
    adapter plugged back in comes back under its name, but the robot's drives are no longer reached through it."""
    now = ifindex(interface=interface)
    statistics = SYS_NET / interface / "statistics"
    counts = {counter: _counter(path=statistics / counter) for counter in COUNTERS}
    links = _ip(args=["-details", "link", "show", "dev", interface]) if (SYS_NET / interface).exists() else []
    info = (links[0].get("linkinfo") or {}).get("info_data") or {} if links else {}
    errors = info.get("berr_counter") or {}
    return CanLink(
        interface=interface,
        present=None if ifindex_at_up is None else now is not None,
        replugged=None if ifindex_at_up is None or now is None else now != ifindex_at_up,
        state=info.get("state"),
        rx_error_counter=errors.get("rx"),
        tx_error_counter=errors.get("tx"),
        **counts,
    )


def _counter(path: Path) -> int | None:
    """One of the kernel's counters, `None` where it has none: no such link, or one unplugged as it is read."""
    try:
        return int(path.read_text())
    except (OSError, ValueError):
        return None


def _interface(link: dict, default: str | None) -> NetworkInterface:
    name = link["ifname"]
    sys = SYS_NET / name
    if (sys / "wireless").exists():
        kind = "wifi"
    elif link.get("link_type") == "can":
        kind = "can"
    elif link.get("link_type") == "ether" and (sys / "device").exists():
        kind = "ethernet"
    else:
        kind = "virtual"
    return NetworkInterface(
        name=name,
        kind=kind,
        # The carrier, which a link the kernel cannot say the state of, such as a tunnel, still reports.
        up="LOWER_UP" in link.get("flags", []),
        addresses=[address["local"] for address in link.get("addr_info", []) if address.get("scope") != "link"],
        ssid=_ssid(interface=name) if kind == "wifi" else None,
        default_route=name == default,
    )


def _ip(args: list[str]) -> list[dict]:
    """What `ip -json` says; nothing where the host has no `ip`."""
    ip = shutil.which("ip")
    if ip is None:
        return []
    done = subprocess.run(  # noqa: S603  a fixed command, no shell
        [ip, "-json", *args], capture_output=True, text=True, timeout=COMMAND_TIMEOUT_S, check=False
    )
    return json.loads(done.stdout or "[]") if done.returncode == 0 else []


def _ssid(interface: str) -> str | None:
    iwgetid = shutil.which("iwgetid")
    if iwgetid is None:
        return None
    done = subprocess.run(  # noqa: S603  a fixed command, no shell
        [iwgetid, "--raw", interface], capture_output=True, text=True, timeout=COMMAND_TIMEOUT_S, check=False
    )
    return done.stdout.strip() or None


def _internet() -> bool:
    try:
        with socket.create_connection(address=INTERNET_PROBE, timeout=INTERNET_TIMEOUT_S):
            return True
    except OSError:
        return False
