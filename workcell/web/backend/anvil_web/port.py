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


def saved_port(home: Path) -> int:
    """The port saved in `home`'s preferences, else `DEFAULT_PORT`. Read on its own, so `anvil-web setup`, as root,
    reads the one the service runs as."""
    try:
        port = json.loads((home / PREFERENCES).read_text()).get("port", DEFAULT_PORT)
    except (OSError, ValueError, AttributeError):
        return DEFAULT_PORT
    return port if isinstance(port, int) else DEFAULT_PORT
