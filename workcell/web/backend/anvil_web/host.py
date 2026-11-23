"""What the stack needs from this computer that a Python package cannot install, and the page setting it up: adb and,
on Linux, the headset's USB rule for a Quest; ffmpeg for compression. `GET /system/setup`, `POST /system/setup/<what>`,
which run `anvil-robotics setup-quest` or `setup-ffmpeg`: through sudo, given the user's password, on Linux; as the user
on macOS, where Homebrew installs both.
"""

import shutil
import subprocess
import sys
from pathlib import Path

from .models import ApiError, HostSetup
from .service import sudo

# What quest.sh writes, beside adb, for adb to open the headset on Linux; macOS needs none.
QUEST_RULE = Path("/etc/udev/rules.d/99-meta-quest.rules")
# apt or Homebrew fetching and installing a package, which takes minutes on a slow link.
SETUP_TIMEOUT_S = 900


def status() -> HostSetup:
    linux = sys.platform == "linux"
    return HostSetup(
        quest=shutil.which("adb") is not None and (not linux or QUEST_RULE.exists()),
        ffmpeg=shutil.which("ffmpeg") is not None,
        needs_password=linux,
    )


def set_up(what: str, password: str | None) -> HostSetup:
    """Runs `anvil-robotics setup-<what>`; refused with what it said when it fails."""
    command = [sys.executable, "-m", "anvil", f"setup-{what}"]
    if sys.platform == "linux":
        doing = f"set the robot's computer up for {what}"
        sudo(args=command, password=password, doing=doing, timeout_s=SETUP_TIMEOUT_S)
        return status()
    done = subprocess.run(  # noqa: S603
        command, capture_output=True, text=True, timeout=SETUP_TIMEOUT_S, check=False
    )
    if done.returncode != 0:
        said = (done.stdout + done.stderr).strip().splitlines()[-3:]
        raise ApiError(status_code=500, code="command_failed", message=f"could not set up {what}: {' '.join(said)}")
    return status()
