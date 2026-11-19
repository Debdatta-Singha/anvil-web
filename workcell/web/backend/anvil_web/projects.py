"""A new uv project for a customer's own code, `POST /projects`: the anvil-robotics release the web app runs, the sim
with it, as its dependency, an `AGENTS.md` saying how to work on the box, and the web app's `anvil` docs server in
`.mcp.json`. What a developer gets from `uv init` and `uv add 'anvil-robotics[sim]==<it>'` by hand, plus what points an
agent at the docs of that release."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

from . import config, service
from .models import ApiError, Project

# Resolving and installing anvil's dependencies the first time, from PyPI.
COMMAND_TIMEOUT_S = 300

AGENTS_MD = """# {name}

Python on an Anvil workcell, through the `anvil` SDK.

- The `anvil` MCP server, {url}, serves the SDK's documentation for the version installed on this machine, and
  tools that drive the web app's robot. `.mcp.json` names it; an agent that does not read that file adds it by that
  address.
- `uv run python main.py` runs a script; `uv add <package>` adds a dependency. `anvil` is the `anvil-robotics`
  release the web app here runs, with the sim.
- The web app, http://localhost:{port}, holds the arms while its robot is up: bring the robot down there before a
  script brings it up.

{instructions}"""


def create(name: str, instructions: Path) -> Project:
    """Makes `<projects_root>/<name>`; refused when it exists, or when uv fails, saying why."""
    projects_root = config.load_preferences().projects_root
    root = projects_root / name
    if root.exists():
        raise ApiError(status_code=409, code="exists", message=f"{root} already exists; pick another name")

    projects_root.mkdir(parents=True, exist_ok=True)
    try:
        _uv(
            args=["init", "--app", "--no-package", "--name", name, "--python", sys.executable, str(root)],
            cwd=projects_root,
        )
        sdk = f"anvil-robotics[sim]=={service.installed(service.SDK)}"
        _uv(args=["add", "--python", sys.executable, sdk], cwd=root)
    except ApiError:
        # Half a project would only take the name a retry wants.
        shutil.rmtree(root, ignore_errors=True)
        raise

    url = f"http://localhost:{config.PORT}/mcp"
    agents_md = AGENTS_MD.format(name=name, url=url, port=config.PORT, instructions=instructions.read_text())
    (root / "AGENTS.md").write_text(agents_md)
    mcp_json = {"mcpServers": {"anvil": {"type": "http", "url": url}}}
    (root / ".mcp.json").write_text(json.dumps(mcp_json, indent=2) + "\n")
    (root / "CLAUDE.md").write_text("@AGENTS.md\n")
    return Project(path=str(root))


def _uv(args: list[str], cwd: Path) -> None:
    uv = service.uv()
    if uv is None:
        raise ApiError(status_code=409, code="no_uv", message=service.NO_UV)
    done = subprocess.run(  # noqa: S603
        [uv, *args], cwd=cwd, capture_output=True, text=True, timeout=COMMAND_TIMEOUT_S, check=False
    )
    if done.returncode != 0:
        message = f"`uv {' '.join(args)}` in {cwd} failed with {done.returncode}: {done.stderr.strip()}"
        raise ApiError(status_code=500, code="uv_failed", message=message)
