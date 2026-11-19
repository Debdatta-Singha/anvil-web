"""Who is looking at the page: the box's own screen, which opens it at localhost, or anyone else, on the LAN or over
remote support. Remote support's Tailscale runs in userspace and reaches the page from the box's own loopback, so the
address the page was opened at is what tells it apart, beside where the request came from."""

from urllib.parse import urlsplit

# The names the box's own screen opens the page at, and where its requests come from.
LOOPBACK = frozenset({"localhost", "127.0.0.1", "::1"})
# What anyone else is told while the box keeps its cameras to its own screen.
CAMERAS_PRIVATE = (
    "the robot's computer shows its cameras only on its own screen; to see them here, turn off Settings › Cameras › "
    "Privacy on the robot's computer itself"
)


def on_the_box(client_host: str | None, host_header: str | None) -> bool:
    """Whether a request from `client_host` to the page at `host_header` is the box's own screen."""
    opened_at = None if host_header is None else urlsplit(f"//{host_header}").hostname
    return client_host in LOOPBACK and opened_at in LOOPBACK
