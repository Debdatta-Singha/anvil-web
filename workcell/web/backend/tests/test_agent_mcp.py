import asyncio
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from mcp import Client

from anvil_web import agent_mcp

# A stand-in for the backend: a workcell with no camera, and a route refusing as the backend's routes refuse.
API = FastAPI()


@API.post("/api/v1/cameras")
def _no_cameras() -> list[str]:
    return []


@API.get("/api/v1/workcell/camera-links")
def _camera_links() -> list[str]:
    return ["wrist_cam"]


@API.put("/api/v1/driving")
def _refused() -> JSONResponse:
    refusal = {"code": "no_robot", "message": "the robot is not up; POST /robot (Activate) first"}
    return JSONResponse(status_code=409, content=refusal)


def test_read_page_serves_a_page_and_nothing_outside_the_docs(tmp_path: Path) -> None:
    docs = tmp_path / "docs"
    (docs / "reference" / "control").mkdir(parents=True)
    (docs / agent_mcp.INSTRUCTIONS).write_text("The anvil SDK's docs.")
    (docs / "reference" / "control" / "index.md").write_text("# anvil.control")
    (tmp_path / "secret").mkdir()
    (tmp_path / "secret" / "index.md").write_text("not the docs")

    async def read(path: str) -> tuple[bool, str]:
        async with Client(server=agent_mcp.server(docs=docs, app=API)) as client:
            result = await client.call_tool(name="read_page", arguments={"path": path})
        return result.is_error, result.content[0].text

    assert asyncio.run(read(path="reference/control/index.md")) == (False, "# anvil.control")
    is_error, text = asyncio.run(read(path="../secret/index.md"))
    assert is_error
    assert "no page" in text


def test_a_robot_tool_says_what_its_route_answered_and_what_to_do() -> None:
    async def call(name: str, arguments: dict[str, str]) -> tuple[bool, str]:
        async with Client(server=agent_mcp.server(docs=None, app=API)) as client:
            result = await client.call_tool(name=name, arguments=arguments)
        return result.is_error, result.content[0].text

    is_error, text = asyncio.run(call(name="open_cameras", arguments={}))
    assert not is_error
    assert '"link": "wrist_cam"' in text
    is_error, text = asyncio.run(call(name="drive", arguments={"by": "policy"}))
    assert is_error
    assert "PUT /api/v1/driving answered 409 Conflict" in text
    assert "the robot is not up; POST /robot (Activate) first" in text
