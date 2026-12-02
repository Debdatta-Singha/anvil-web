"""The workcell's web API: an SDK program that builds the robot stack from `anvil` calls and serves it over HTTP."""

import importlib.metadata
import json
import os
import time

# As the first of the web app is imported, which the startup it reports is timed from.
IMPORTED_S = time.monotonic()
# Where this installation came from, the receipt pip and uv leave of a direct install (PEP 610): `None` for one from an
# index, a `dir_info` for one from a checkout, and a `vcs_info` or an `archive_info` for one from a git URL or a file.
DIRECT_URL = importlib.metadata.distribution("anvil-web").read_text("direct_url.json")


def _source() -> str:
    """Where this installation came from, as telemetry files it: `pypi` for the package as Anvil published it,
    `checkout` for one built from source, which may carry its builder's changes, and `other` for anything else."""
    if DIRECT_URL is None:
        return "pypi"
    return "checkout" if "dir_info" in json.loads(DIRECT_URL) else "other"


# Before any module here loads an `anvil` library, so everything the stack records names the web app as its app, and
# which one: anyone may change and run their own, which sends with the same keys.
os.environ["ANVIL_TELEMETRY_APP"] = "anvil-web"
os.environ["ANVIL_TELEMETRY_APP_VERSION"] = importlib.metadata.version("anvil-web")
os.environ["ANVIL_TELEMETRY_APP_SOURCE"] = _source()
