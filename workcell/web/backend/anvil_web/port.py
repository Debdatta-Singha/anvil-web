"""Where the web app serves without a `--port`: the port saved in a user's preferences. On its own, without the SDK, so
the box's desktop shortcut and its check read it without loading the libraries.

Those two are written once, as the box is provisioned, and import `saved_port` from whichever release is installed
since, so its name and what it takes stay as they are; and it reads the file raw, past the preferences' version steps,
so `port` keeps its name and meaning in every version of the file."""

import json
from pathlib import Path

# The preferences file under a user's home, and the port the web app serves on until Settings saves another: off the
# 8000 that uvicorn, `http.server`, Django and mkdocs default to, which a customer's own server on the box would take.
PREFERENCES = Path(".anvil") / "web.json"
DEFAULT_PORT = 8026
# The ports the web app may be moved to: not one a user cannot bind, as one under 1024 is.
MIN_PORT = 1024
MAX_PORT = 65535


def saved_port(home: Path) -> int:
    """The port saved in `home`'s preferences, else `DEFAULT_PORT`, also for one a hand edit left out of range. Read on
    its own, so `anvil-web setup`, as root, reads the one the service runs as."""
    try:
        port = json.loads((home / PREFERENCES).read_text()).get("port", DEFAULT_PORT)
    except (OSError, ValueError, AttributeError):
        return DEFAULT_PORT
    return port if type(port) is int and MIN_PORT <= port <= MAX_PORT else DEFAULT_PORT
