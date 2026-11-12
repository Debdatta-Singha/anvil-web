"""The SDK's docs for a coding agent, over MCP at `/mcp`: the index, a page and a search across them, read from the
build the web app serves at `/sdk-docs/`, so an agent writes against the release installed here. Read-only, and as open
as that site."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from starlette.types import Receive, Scope, Send

# The index linking every page, and what the server tells an agent on connecting, both in the docs build.
INDEX = "llms.txt"
INSTRUCTIONS = "instructions.md"
# A reference page runs to thousands of lines, more than an agent takes in one result, so it is read a part at a time,
# and a search answers with short lines, so one common word does not fill the agent's context.
PAGE_LINES = 500
MAX_SEARCH_LINES = 50
MAX_SEARCH_CHARS = 200
# The box is reached at whatever address it has, and nothing here is more private than `/sdk-docs/`.
OPEN = TransportSecuritySettings(enable_dns_rebinding_protection=False)


def server(docs: Path) -> MCPServer:
    """The `anvil` server over the docs build at `docs`."""
    docs = docs.resolve()
    mcp = MCPServer(name="anvil", instructions=(docs / INSTRUCTIONS).read_text())

    @mcp.tool()
    def read_page(path: str = INDEX, offset: int = 1, limit: int = PAGE_LINES) -> str:
        """A page of the anvil SDK's docs as Markdown, by its path as the index links it, such as
        `reference/control/index.md`, from line `offset` for `limit` lines. With no path, the index of every page."""
        file = (docs / path.partition("#")[0]).resolve()
        if not (file.is_file() and file.is_relative_to(docs) and file.name in (INDEX, "index.md")):
            message = f"the docs have no page {path!r}; read_page with no path lists every page"
            raise ToolError(message)
        lines = file.read_text().splitlines()
        start = max(offset, 1) - 1
        end = start + max(limit, 1)
        part = "\n".join(lines[start:end])
        if end >= len(lines):
            return part
        return f"{part}\n\n[lines {start + 1} to {end} of {len(lines)}; read on with offset={end + 1}]"

    @mcp.tool()
    def search_docs(query: str) -> str:
        """The lines of the anvil SDK's docs holding every word of `query`, ignoring case, each as
        `<page path>:<line>: <text>`."""
        words = query.lower().split()
        if not words:
            message = "the query is empty; give a name or a few words to look for"
            raise ToolError(message)
        hits = [
            f"{page.relative_to(docs).as_posix()}:{number}: {line.strip()[:MAX_SEARCH_CHARS]}"
            for page in sorted(docs.rglob("index.md"))
            for number, line in enumerate(page.read_text().splitlines(), start=1)
            if all(word in line.lower() for word in words)
        ]
        if not hits:
            return f"no line of the docs holds every word of {query!r}; try fewer words, or read the index"
        if len(hits) > MAX_SEARCH_LINES:
            more = f"... and {len(hits) - MAX_SEARCH_LINES} more lines; narrow the query"
            hits = [*hits[:MAX_SEARCH_LINES], more]
        return "\n".join(hits)

    return mcp


@asynccontextmanager
async def serving(mcp: MCPServer) -> AsyncIterator[None]:
    """Answers `/mcp` while the backend runs. A session manager runs only once, so each start of the app makes its
    own."""
    mcp.streamable_http_app(stateless_http=True, json_response=True, transport_security=OPEN)
    async with mcp.session_manager.run():
        yield


class Endpoint:
    """`/mcp`, through the session manager the backend's current start made."""

    def __init__(self, mcp: MCPServer) -> None:
        self.mcp = mcp

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        await self.mcp.session_manager.asgi_app(scope, receive, send)
