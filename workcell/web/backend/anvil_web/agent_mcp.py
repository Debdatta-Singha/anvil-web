"""What a coding agent reaches the box through, over MCP at `/mcp`: the robot this web app holds, through tools that
call its own HTTP API as the agent's request would, and the SDK's docs, from the build the web app serves at
`/sdk-docs/`, so an agent writes against the release installed here. As open as the API and that site."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any

import httpx2
from mcp.server.mcpserver import Context, Image, MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import Field
from starlette.types import ASGIApp, Receive, Scope, Send

from .models import Driving
from .policy import EePoseTarget, JointTarget, TrajectoryTarget

# What the server tells an agent on connecting about the robot, here, and about the SDK, in the docs build beside the
# index linking every page.
ROBOT_INSTRUCTIONS = Path(__file__).with_name("agent_instructions.md")
INDEX = "llms.txt"
INSTRUCTIONS = "instructions.md"
# A reference page runs to thousands of lines, more than an agent takes in one result, so it is read a part at a time,
# and a search answers with short lines, so one common word does not fill the agent's context.
PAGE_LINES = 500
MAX_SEARCH_LINES = 50
MAX_SEARCH_CHARS = 200
# The box is reached at whatever address it has, and nothing here is more private than the API and `/sdk-docs/`.
OPEN = TransportSecuritySettings(enable_dns_rebinding_protection=False)
# What `open_cameras` says when the workcell states no camera to open: how to add one.
NO_CAMERAS = """The workcell states no camera, so none opened. Add one to the `cameras` list of the workcell \
`GET /api/v1/workcell` returns and save it with `PUT /api/v1/workcell`, then open_cameras again. A camera is
{{"name": "wrist", "device": "/dev/video0", "mode": {{"width_px": 640, "height_px": 480, "fps": 30}}, "role": "wrist", \
"link": "{link}"}}
`role` is `scene` or `wrist`; `link` is the robot link it rides on, one of {links}, or left out for a camera on \
nothing of the robot's. In the sim a camera renders the view from its `link` and opens no device, but `device` and \
`mode` are still required. On the real arms, `GET /api/v1/cameras/devices` lists the video devices and \
`GET /api/v1/cameras/devices/modes?device=<device>` the modes each streams."""


def server(docs: Path | None, app: ASGIApp) -> MCPServer:
    """The `anvil` server: the robot `app` holds, and the docs build at `docs` while there is one."""
    instructions = [ROBOT_INSTRUCTIONS.read_text()]
    if docs is not None:
        instructions.append((docs / INSTRUCTIONS).read_text())
    # MCPServer sets the root logger up to print every library's INFO lines, a second copy of each of ours among them;
    # the web app's console is `logs.keep`'s, so what it set up is undone.
    root = logging.getLogger()
    root_handlers, root_level = list(root.handlers), root.level
    mcp = MCPServer(name="anvil", instructions="\n\n".join(instructions))
    root.handlers = root_handlers
    root.setLevel(root_level)
    _Robot(app=app).add_to(mcp=mcp)
    if docs is not None:
        _docs_tools(mcp=mcp, docs=docs.resolve())
    return mcp


class _Robot:
    """The robot tools, each a route of the web app's API, answered and refused as that route answers and refuses the
    agent's own request."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    def add_to(self, mcp: MCPServer) -> None:
        for tool in (
            self.robot_status,
            self.bring_up,
            self.home,
            self.drive,
            self.send_command,
            self.estop,
            self.release,
            self.bring_down,
            self.open_cameras,
            self.camera_frame,
        ):
            mcp.add_tool(fn=tool)

    async def _call(self, ctx: Context, method: str, path: str, body: dict[str, Any] | None = None) -> httpx2.Response:
        # The camera privacy check tells the box's own screen by the client and the address it asked at.
        request = ctx.request_context.request
        client = ("127.0.0.1", 0) if request is None or request.client is None else tuple(request.client)
        host = "localhost" if request is None else request.headers.get("host", "localhost")
        transport = httpx2.ASGITransport(app=self.app, raise_app_exceptions=False, client=client)
        async with httpx2.AsyncClient(transport=transport, base_url=f"http://{host}") as http:
            response = await http.request(method=method, url=f"/api/v1{path}", json=body)
        if response.is_error:
            status = f"{response.status_code} {response.reason_phrase}"
            message = f"{method} /api/v1{path} answered {status}: {response.text}"
            raise ToolError(message)
        return response

    async def _answer(self, ctx: Context, method: str, path: str, body: dict[str, Any] | None = None) -> str:
        """The route's JSON as it answered, so an empty list reads as `[]`, or its status when it answers nothing."""
        response = await self._call(ctx=ctx, method=method, path=path, body=body)
        if response.text in ("", "null"):
            return f"{method} /api/v1{path}: {response.status_code} {response.reason_phrase}"
        return response.text

    async def robot_status(self, ctx: Context) -> str:
        """`GET /robot`: the robot's `phase`, whether it is the `sim` or the real arms, `homed`, `faults`, each arm's
        tool frame and gripper opening `grip_m` in `tcp`, as an `ee_pose` command is written, and in `policy` who
        drives the arms."""
        return await self._answer(ctx=ctx, method="GET", path="/robot")

    async def bring_up(self, sim: bool, ctx: Context) -> str:
        """`POST /robot`, the page's Activate: brings the robot up, in the sim with `sim` true, else on the real arms,
        which then hold where they are and move as commanded. Nothing moves yet. Chooses between the two first, with
        `PUT /robot/sim`."""
        status = await self._call(ctx=ctx, method="GET", path="/robot")
        if status.json()["sim"] != sim:
            await self._call(ctx=ctx, method="PUT", path="/robot/sim", body={"sim": sim})
        return await self._answer(ctx=ctx, method="POST", path="/robot")

    async def home(self, ctx: Context) -> str:
        """`POST /robot/home`: plays each arm's homing run, the pose a command starts from. Answered at once;
        `robot_status` says `homing` until it ends."""
        return await self._answer(ctx=ctx, method="POST", path="/robot/home")

    async def drive(self, by: Driving, ctx: Context) -> str:
        """`PUT /driving`: hands the arms to `policy`, you, so `send_command` moves them, or back to `teleop`. They
        hold where they are between the two. Refused to the policy before the robot is homed."""
        return await self._answer(ctx=ctx, method="PUT", path="/driving", body={"by": by})

    async def send_command(
        self,
        command: Annotated[JointTarget | EePoseTarget | TrajectoryTarget, Field(discriminator="controller")],
        ctx: Context,
    ) -> str:
        """`POST /policy/command`: one command to the arms, for the controller it names. A `joint_trajectory` plays
        through to rest. `ee_pose` and `joint` carry the arms all the way to the last command's target and hold there,
        and ignore one that arrives older than 100 ms: a script sends small steps at 10 Hz or more. A grip is absolute:
        send the `grip_m` `robot_status` reports to keep the gripper as it is."""
        return await self._answer(
            ctx=ctx, method="POST", path="/policy/command", body=command.model_dump(mode="json", exclude_unset=True)
        )

    async def estop(self, ctx: Context) -> str:
        """`POST /robot/estop`: freezes the arms where they are, whatever is driving them."""
        return await self._answer(ctx=ctx, method="POST", path="/robot/estop")

    async def release(self, ctx: Context) -> str:
        """`POST /robot/release`: after `estop`, the robot active again, holding where the arms froze."""
        return await self._answer(ctx=ctx, method="POST", path="/robot/release")

    async def bring_down(self, ctx: Context) -> str:
        """`DELETE /robot`, the page's Deactivate: plays the homing run backwards to rest, then disables the drives.
        Answered at once; `robot_status` says `down` once it is."""
        return await self._answer(ctx=ctx, method="DELETE", path="/robot")

    async def open_cameras(self, ctx: Context) -> str:
        """`POST /cameras`: opens every camera the workcell states, listing them by name, with why one did not open.
        In the sim they render it. With none stated, says how to add one."""
        opened = await self._call(ctx=ctx, method="POST", path="/cameras")
        if opened.json():
            return opened.text
        links = (await self._call(ctx=ctx, method="GET", path="/workcell/camera-links")).json()
        return NO_CAMERAS.format(link=links[0] if links else "<link>", links=", ".join(links) or "none in this robot")

    async def camera_frame(self, name: str, ctx: Context) -> Image:
        """`GET /cameras/{name}/frame`: what the camera `name` sees now, once `open_cameras` opened it."""
        response = await self._call(ctx=ctx, method="GET", path=f"/cameras/{name}/frame")
        return Image(data=response.content, format="jpeg")


def _docs_tools(mcp: MCPServer, docs: Path) -> None:
    """Reading the SDK's docs at `docs`."""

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
