"""What a coding agent reaches the box through, over MCP at `/mcp`: the robot this web app holds, through tools that
call its own HTTP API as the agent's request would, and the SDK's docs, from the build the web app serves at
`/sdk-docs/`, so an agent writes against the release installed here. As open as the API and that site."""

import asyncio
import logging
import time
import urllib.parse
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any, Literal

import anvil.kinematics
import httpx2
from mcp.server.mcpserver import Context, Image, MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations
from pydantic import BaseModel, Field
from starlette.types import ASGIApp, Receive, Scope, Send

from .models import ApiError, Driving
from .policy import ArmPoseTarget, EePoseTarget, JointTarget, PoseFrame, TrajectoryTarget, absolute_pose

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
`GET /api/v1/cameras/devices/modes?device=<device>` the modes each streams. In the sim, `sim_view` sees the whole \
world without a camera."""
# What a tool that only looks says of itself, so a client that asks before a write runs it unasked; a tool that says
# nothing is taken for a write.
READ_ONLY = ToolAnnotations(read_only_hint=True)
# Where the web app's API sits, which the robot tools call as the agent's own request would, and a request's JSON body.
API_ROOT = "/api/v1"
type JsonBody = dict[str, Any] | list[Any] | None
# How long `home` and `bring_down` wait for the motion they start to end, and how often they look: a homing run takes
# seconds, and an answer a fifth of a second late costs an agent nothing.
SETTLE_TIMEOUT_S = 60.0
SETTLE_POLL_S = 0.2
# When `send_command` calls the arms stopped: no actuator moved more than `STILL_RAD` between looks `STILL_POLL_S`
# apart, `STILL_POLLS` times running, a crawl of about a degree a second that a sim at rest and a gripper closed on
# something stay under. A move still going after `MOTION_TIMEOUT_S` is answered as it stands.
STILL_RAD = 0.002
STILL_POLL_S = 0.1
STILL_POLLS = 3
MOTION_TIMEOUT_S = 20.0
# The size `sim_view` renders at: enough to tell a piece of fruit from the bowl, small enough to read back whole.
VIEW_WIDTH_PX = 768
VIEW_HEIGHT_PX = 576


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


class ArmMove(BaseModel, extra="forbid"):
    """One arm's move in `move_by`: how far its tool frame goes, `position_m` x y z, and how it turns, `rotation_rad`
    a rotation vector, about its direction by its length in radians; zeros leave the arm where it is. `grip_m` is the
    opening to end at, absolute, or left out to keep the gripper as it is."""

    position_m: tuple[float, float, float] = (0.0, 0.0, 0.0)
    rotation_rad: tuple[float, float, float] = (0.0, 0.0, 0.0)
    grip_m: float | None = None


class _Robot:
    """The robot tools, each a route of the web app's API, answered and refused as that route answers and refuses the
    agent's own request."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    def add_to(self, mcp: MCPServer) -> None:
        # `sim_view` moves only the sim's free camera, nothing of the robot's or the world's.
        for tool in (
            self.workcell_address,
            self.robot_status,
            self.camera_frame,
            self.sim_view,
            self.sim_pick,
            self.api_routes,
        ):
            mcp.add_tool(fn=tool, structured_output=False, annotations=READ_ONLY)
        for tool in (
            self.bring_up,
            self.home,
            self.drive,
            self.send_command,
            self.move_by,
            self.estop,
            self.release,
            self.bring_down,
            self.open_cameras,
            self.call_api,
        ):
            mcp.add_tool(fn=tool, structured_output=False)

    async def _call(
        self, ctx: Context, method: str, path: str, body: JsonBody = None, root: str = API_ROOT
    ) -> httpx2.Response:
        # The camera privacy check tells the box's own screen by the client and the address it asked at.
        request = ctx.request_context.request
        client = ("127.0.0.1", 0) if request is None or request.client is None else tuple(request.client)
        host = "localhost" if request is None else request.headers.get("host", "localhost")
        transport = httpx2.ASGITransport(app=self.app, raise_app_exceptions=False, client=client)
        async with httpx2.AsyncClient(transport=transport, base_url=f"http://{host}") as http:
            try:
                response = await http.request(method=method, url=f"{root}{path}", json=body)
            except (ValueError, httpx2.InvalidURL) as refused:
                message = f"{method} {root}{path}: {refused}"
                raise ToolError(message) from refused
        if response.is_error:
            status = f"{response.status_code} {response.reason_phrase}"
            message = f"{method} {root}{path} answered {status}: {response.text}"
            raise ToolError(message)
        return response

    async def _answer(self, ctx: Context, method: str, path: str, body: JsonBody = None) -> str:
        return _said(response=await self._call(ctx=ctx, method=method, path=path, body=body))

    async def workcell_address(self, ctx: Context) -> str:
        """Where a script reaches this workcell: its HTTP API and its stream, at the address this server was reached
        at, which is nowhere else in your context."""
        request = ctx.request_context.request
        host = "localhost:8026" if request is None else request.headers.get("host", "localhost:8026")
        return (
            f"API: http://{host}{API_ROOT} (every route: http://{host}/openapi.json)\n"
            f"stream: ws://{host}{API_ROOT}/stream\npage: http://{host}/"
        )

    async def robot_status(self, ctx: Context) -> str:
        """`GET /robot`: the robot's `phase`, whether it is the `sim` or the real arms, `homed`, `faults`, each arm's
        tool frame and gripper opening `grip_m` in `tcp`, as an `ee_pose` command is written, each actuator's measured
        position in `q_rad`, as a `joint` command's is, and in `policy` who drives the arms."""
        return await self._answer(ctx=ctx, method="GET", path="/robot")

    async def bring_up(self, sim: bool, ctx: Context) -> str:
        """`POST /robot`, the page's Activate: brings the robot up, in the sim with `sim` true, else on the real arms,
        which then hold where they are and move as commanded. Nothing moves yet. Chooses between the two first, with
        `PUT /robot/sim`."""
        status = await self._call(ctx=ctx, method="GET", path="/robot")
        if status.json()["sim"] != sim:
            await self._call(ctx=ctx, method="PUT", path="/robot/sim", body={"sim": sim})
        return await self._answer(ctx=ctx, method="POST", path="/robot")

    async def _settled(self, ctx: Context, moving: set[str]) -> str:
        """`GET /robot` once its phase is none of `moving`, which the route says only when asked."""
        deadline = time.monotonic() + SETTLE_TIMEOUT_S
        while True:
            status = await self._call(ctx=ctx, method="GET", path="/robot")
            phase = status.json()["phase"]
            if phase not in moving:
                return status.text
            if time.monotonic() > deadline:
                message = f"the robot is still {phase} after {SETTLE_TIMEOUT_S:.0f} s; robot_status says when it ends"
                raise ToolError(message)
            await asyncio.sleep(SETTLE_POLL_S)

    async def home(self, ctx: Context) -> str:
        """`POST /robot/home`: plays each arm's homing run, the pose a command starts from, and answers what
        `robot_status` says once it has ended."""
        await self._call(ctx=ctx, method="POST", path="/robot/home")
        return await self._settled(ctx=ctx, moving={"homing"})

    async def drive(self, by: Driving, ctx: Context) -> str:
        """`PUT /driving`: hands the arms to `policy`, you, so `send_command` moves them, or back to `teleop`. They
        hold where they are between the two. Refused to the policy before the robot is homed."""
        return await self._answer(ctx=ctx, method="PUT", path="/driving", body={"by": by})

    async def send_command(
        self,
        command: Annotated[JointTarget | EePoseTarget | TrajectoryTarget, Field(discriminator="controller")],
        ctx: Context,
        wait: bool = True,
    ) -> str:
        """`POST /policy/command`: one command to the arms, for the controller it names. A `joint_trajectory` plays
        through to rest. `ee_pose` and `joint` carry the arms all the way to the last command's target and hold there:
        a script sends small steps at 10 Hz or more for a path. A grip is absolute: send the `grip_m` `robot_status`
        reports to keep the gripper as it is. With `wait`, the default, answers what `robot_status` says once the arms
        have stopped, the gripper closed on something included, or after 20 s still moving, saying so; without, at
        once."""
        body = command.model_dump(mode="json", exclude_unset=True)
        said = await self._answer(ctx=ctx, method="POST", path="/policy/command", body=body)
        if not wait:
            return said
        # A trajectory starts from rest, so the arms read as still until it gets going: they are looked at once it ends.
        playing_s = command.points[-1].time_from_start_ns / 1e9 if isinstance(command, TrajectoryTarget) else 0.0
        return await self._stopped(ctx=ctx, playing_s=playing_s)

    async def move_by(self, arms: list[ArmMove], frame: PoseFrame, ctx: Context, wait: bool = True) -> str:
        """`POST /policy/command` with an `ee_pose` moving each arm's tool frame on from the target the last `ee_pose`
        command sent it to, as `GET /policy`'s `ee_targets` says, else from where `robot_status` measures it now, one
        move per arm in the workcell's arm order, in `frame`: `world` along and about the world's axes, `gripper` along
        and about the tool frame's own, z out along the fingers and the jaws closing along y, so `[0, 0, 0.02]` reaches
        2 cm further along the fingers and a `rotation_rad` of `[0, 0.3, 0]` pitches the fingers 0.3 rad about the
        jaws' axis. Steps add up as asked, though each arm settles a little short of its target. Answers as
        `send_command` does."""
        tcps = (await self._call(ctx=ctx, method="GET", path="/robot")).json()["tcp"]
        if not tcps:
            message = "the robot is not up; bring_up, home it, then hand the arms to the policy with drive"
            raise ToolError(message)
        if len(arms) != len(tcps):
            message = f"the robot has {len(tcps)} arms up and {len(arms)} moves were given; give one per arm"
            raise ToolError(message)
        commanded = (await self._call(ctx=ctx, method="GET", path="/policy")).json()["ee_targets"] or [None] * len(tcps)
        starts = [tcp if target is None else target for tcp, target in zip(tcps, commanded, strict=True)]
        if None in starts:
            message = "a drive is not answering, so where the arms are is not known; robot_status names it in `faults`"
            raise ToolError(message)
        start_poses = [anvil.kinematics.Pose(position=at["position_m"], orientation=at["orientation"]) for at in starts]
        deltas = [
            ArmPoseTarget(
                position_m=arm.position_m,
                rotation_rad=arm.rotation_rad,
                grip_m=arm.grip_m if arm.grip_m is not None else at["grip_m"],
            )
            for arm, at in zip(arms, starts, strict=True)
        ]
        # Built without its validator, which asks for the streamed state a delta is from: it is from `start_poses` here.
        try:
            target = absolute_pose(
                target=EePoseTarget.model_construct(controller="ee_pose", arms=deltas, frame=frame),
                observed=start_poses,
            )
        except ApiError as refused:
            raise ToolError(refused.body.message) from refused
        body = target.model_dump(mode="json", exclude_none=True)
        said = await self._answer(ctx=ctx, method="POST", path="/policy/command", body=body)
        return await self._stopped(ctx=ctx) if wait else said

    async def _stopped(self, ctx: Context, playing_s: float = 0.0) -> str:
        """`GET /robot` once no actuator has moved for `STILL_POLLS` looks running, the first after `playing_s`, or
        as it stands after `MOTION_TIMEOUT_S`."""
        deadline = time.monotonic() + MOTION_TIMEOUT_S
        await asyncio.sleep(min(playing_s, MOTION_TIMEOUT_S))
        last_q: list[float] = []
        still = 0
        while True:
            await asyncio.sleep(STILL_POLL_S)
            status = await self._call(ctx=ctx, method="GET", path="/robot")
            q_rad = status.json()["q_rad"] or []
            moved = len(q_rad) != len(last_q) or any(
                abs(q - at) > STILL_RAD for q, at in zip(q_rad, last_q, strict=True) if q is not None and at is not None
            )
            still = 0 if moved else still + 1
            last_q = q_rad
            if still >= STILL_POLLS:
                return status.text
            if time.monotonic() > deadline:
                return f"still moving after {MOTION_TIMEOUT_S:.0f} s: {status.text}"

    async def estop(self, ctx: Context) -> str:
        """`POST /robot/estop`: freezes the arms where they are, whatever is driving them."""
        return await self._answer(ctx=ctx, method="POST", path="/robot/estop")

    async def release(self, ctx: Context) -> str:
        """`POST /robot/release`: after `estop`, the robot active again, holding where the arms froze."""
        return await self._answer(ctx=ctx, method="POST", path="/robot/release")

    async def bring_down(self, ctx: Context) -> str:
        """`DELETE /robot`, the page's Deactivate: plays the homing run backwards to rest, then disables the drives,
        and answers what `robot_status` says once it is down."""
        await self._call(ctx=ctx, method="DELETE", path="/robot")
        return await self._settled(ctx=ctx, moving={"homing", "stopping"})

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
        quoted = urllib.parse.quote(string=name, safe="")
        response = await self._call(ctx=ctx, method="GET", path=f"/cameras/{quoted}/frame")
        return Image(data=response.content, format="jpeg")

    async def sim_view(
        self,
        ctx: Context,
        lookat_m: tuple[float, float, float] | None = None,
        distance_m: float | None = None,
        azimuth_deg: float | None = None,
        elevation_deg: float | None = None,
    ) -> list[Image | str]:
        """`GET /robot/sim/view`: the sim's whole world, the robot and everything around it, through its free camera,
        no camera of the workcell's needed. The camera orbits `lookat_m`, in the sim's world frame, from `distance_m`
        away, facing `azimuth_deg` from +x about +z and looking up `elevation_deg`, negative looking down; any of them
        given moves it there first, with `PUT /robot/sim/free-camera`, the rest left as they are. Answers the
        picture, 768x576, and where the camera looks from; `sim_pick` says where a point of the picture is."""
        camera = await self._call(ctx=ctx, method="GET", path="/robot/sim/free-camera")
        asked = {
            "lookat_m": lookat_m,
            "distance_m": distance_m,
            "azimuth_deg": azimuth_deg,
            "elevation_deg": elevation_deg,
        }
        moved = {name: value for name, value in asked.items() if value is not None}
        if moved:
            body = {**camera.json(), **moved}
            camera = await self._call(ctx=ctx, method="PUT", path="/robot/sim/free-camera", body=body)
        path = f"/robot/sim/view?width_px={VIEW_WIDTH_PX}&height_px={VIEW_HEIGHT_PX}"
        frame = await self._call(ctx=ctx, method="GET", path=path)
        return [Image(data=frame.content, format="jpeg"), f"the free camera: {camera.text}"]

    async def sim_pick(self, x_px: float, y_px: float, ctx: Context) -> str:
        """`POST /robot/sim/pick`: what is at pixel (`x_px`, `y_px`) of the picture `sim_view` last answered,
        from its top left: the body there, by name, and the point on it, in the sim's world frame and, in
        `robot_point_m`, in the robot's own, the frame `tcp` is in and an `ee_pose` target is written in. `null`
        where only sky is. Move the camera between views and pick again to see a body from another side."""
        body = {
            "x_frac": x_px / VIEW_WIDTH_PX,
            "y_frac": y_px / VIEW_HEIGHT_PX,
            "aspect_ratio": VIEW_WIDTH_PX / VIEW_HEIGHT_PX,
        }
        return (await self._call(ctx=ctx, method="POST", path="/robot/sim/pick", body=body)).text

    async def api_routes(self, ctx: Context, prefix: str = "") -> str:
        """Every route of the web app's API whose path, under `/api/v1`, starts with `prefix`, e.g. `/workcell`, each
        as `<method> <path>: <the first sentence of what it does>`, for `call_api`."""
        spec = (await self._call(ctx=ctx, method="GET", path="/openapi.json", root="")).json()
        routes = [
            f"{method.upper()} {path.removeprefix(API_ROOT)}: {_first_sentence(text=route.get('description', ''))}"
            for path, methods in spec["paths"].items()
            if path.removeprefix(API_ROOT).startswith(prefix)
            for method, route in methods.items()
        ]
        return "\n".join(routes) or f"no route of the API starts with {prefix!r}; api_routes with no prefix lists all"

    async def call_api(
        self,
        method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"],
        path: str,
        ctx: Context,
        body: JsonBody = None,
    ) -> str | Image:
        """Any route of the web app's API, `path` under `/api/v1`, e.g. `/workcell` or `/preferences`, with the JSON
        `body` given: what the other tools do not, saving the workcell or choosing the sim's scene say. Answers the
        route's JSON or text, or its picture, or for any other file its type and size, to fetch over HTTP. `api_routes`
        lists the routes; a body the route does not take is refused saying what it does."""
        # The request's URL would resolve a dot segment, reaching a route outside the API, or the MCP itself.
        if any(segment in {".", ".."} for segment in path.partition("?")[0].split("/")):
            message = f"{path} has a `.` or `..` segment, which leaves /api/v1; give a route's own path, e.g. /robot"
            raise ToolError(message)
        response = await self._call(ctx=ctx, method=method, path=path, body=body)
        content_type = response.headers.get("content-type", "")
        if content_type.startswith("image/jpeg"):
            return Image(data=response.content, format="jpeg")
        if content_type and not content_type.startswith(("application/json", "text/")):
            status = f"{response.status_code} {response.reason_phrase}"
            return f"{method} {path}: {status}, {content_type}, {len(response.content)} bytes; fetch it over HTTP"
        return _said(response=response)


def _said(response: httpx2.Response) -> str:
    """A route's JSON as it answered, so an empty list reads as `[]`, or its status when it answers nothing."""
    if response.text in ("", "null"):
        return f"{response.request.method} {response.request.url.path}: {response.status_code} {response.reason_phrase}"
    return response.text


def _first_sentence(text: str) -> str:
    """The first sentence of a route's description, its lines joined."""
    sentence, period, _ = " ".join(text.split()).partition(". ")
    return sentence + period.strip()


def _docs_tools(mcp: MCPServer, docs: Path) -> None:
    """Reading the SDK's docs at `docs`."""

    @mcp.tool(structured_output=False, annotations=READ_ONLY)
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

    @mcp.tool(structured_output=False, annotations=READ_ONLY)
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
