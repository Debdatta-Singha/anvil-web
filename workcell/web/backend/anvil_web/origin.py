"""Keeps pages from other sites off the robot: a browser names the page that sent a request in its Origin header, and
the page this backend serves is at the address the request went to, whichever name or address of the box it was opened
at. A socket, or a request that may change something, from any other page is refused. One with no Origin, from a script
or the agent's MCP, is let through: this stops a website a browser on the LAN visits, not the LAN itself."""

from urllib.parse import urlsplit

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from .models import ErrorBody

# What a page from anywhere may send: reads, which a browser keeps from the page that sent them anyway.
READS = frozenset({"GET", "HEAD", "OPTIONS"})
# A WebSocket closed during its handshake is refused with 403; the code is the protocol's for a policy refusal.
POLICY_VIOLATION = 1008


class SameOrigin:
    """Refuses what a page served from anywhere but this backend asks of it."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        foreign = _foreign_origin(scope=scope)
        if foreign is None:
            await self.app(scope, receive, send)
        elif scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": POLICY_VIOLATION})
        else:
            message = (
                f"a page at {foreign} may not {scope['method']} {scope['path']}; open the page this robot's computer "
                f"serves and use it there"
            )
            body = ErrorBody(code="foreign_origin", message=message).model_dump(mode="json", exclude_none=True)
            await JSONResponse(status_code=403, content=body)(scope, receive, send)


def _foreign_origin(scope: Scope) -> str | None:
    """The Origin of a socket or a change asked by a page other than this backend's, else `None`."""
    if scope["type"] == "lifespan" or (scope["type"] == "http" and scope["method"] in READS):
        return None
    headers = dict(scope["headers"])
    origin = headers.get(b"origin")
    if origin is None:
        return None
    said = origin.decode(errors="replace")
    host = headers.get(b"host", b"").decode(errors="replace").lower()
    return None if urlsplit(said).netloc.lower() == host else said
