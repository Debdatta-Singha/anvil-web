"""The workcell's web API: an SDK program that builds the robot stack from `anvil` calls and serves it over HTTP."""

import os
import time

# As the first of the web app is imported, which the startup it reports is timed from.
IMPORTED_S = time.monotonic()
# Before any module here loads an `anvil` library, so every event the stack records names the web app as its app.
os.environ["ANVIL_TELEMETRY_APP"] = "anvil-web"
