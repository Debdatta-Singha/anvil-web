"""Records the real episode every reader of a recording is held to: the web app's own recording of a lone OpenYAM in
the sim, its camera rendered small, labeled and annotated, as a customer's episode is. Run when the recorder's format
version moves, writing the new version's file beside the ones before, which stay:

    uv run python tests/record_golden_episode.py --out ../../core/recorder/tests/golden/recorded-v2.mcap
"""

import argparse
import os
import shutil
import tempfile
import time
from pathlib import Path

# A home of the run's own, set before anything reads it, so nothing here touches the machine's saved workcell.
os.environ["HOME"] = tempfile.mkdtemp(prefix="anvil-golden-home-")
os.environ["ANVIL_TELEMETRY"] = "0"

# Imported once the home above is in place.
import anvil.workcell
from anvil.camera import Mode
from fastapi.testclient import TestClient

from anvil_web import app, config

# Constants
WORKCELL = "OPENYAM_V1_SINGLE"
CAMERA = "wrist_cam"
MODE = Mode(width_px=160, height_px=120, fps=30)
RECORD_S = 0.5
POLL_S = 0.05
DEFAULT_OUT = Path(__file__).resolve().parents[3] / "core" / "recorder" / "tests" / "golden" / "recorded-v1.mcap"


def record(out: Path) -> None:
    """Records, labels and annotates one episode, and copies its file to `out`."""
    workcell = anvil.workcell.WorkcellConfig.presets()[WORKCELL]
    workcell.cameras = [
        anvil.workcell.CameraConfig(name=CAMERA, device=f"/dev/v4l/by-id/{CAMERA}", mode=MODE, link=CAMERA)
    ]
    workcell.save(path=config.WORKCELL_PATH)
    episodes_root = Path(os.environ["HOME"]) / "episodes"
    episodes_root.mkdir()
    config.update_preferences(change=lambda _: config.Preferences(episodes_root=episodes_root, sim=True))
    with TestClient(app=app.app) as client:
        assert client.post("/api/v1/robot").status_code == 200
        assert client.post("/api/v1/cameras").status_code == 200
        assert client.post("/api/v1/recording").status_code == 202
        while not client.get("/api/v1/recording").json()["recording"]:
            time.sleep(POLL_S)
        time.sleep(RECORD_S)
        assert client.request("DELETE", "/api/v1/recording", json={"discard": False}).status_code == 200
        [session] = client.get("/api/v1/sessions").json()
        episode = f"/api/v1/episodes/{session['name']}/1"
        labeled = client.put(f"{episode}/outcome", json={"outcome": "success", "note": "the golden episode"})
        assert labeled.status_code == 200, labeled.text
        annotated = client.put(f"{episode}/annotations", json=[{"key": "phase", "value": "grasp"}])
        assert annotated.status_code == 200, annotated.text
    shutil.copyfile(episodes_root / session["name"] / "0001.mcap", out)
    print(f"recorded {out}, {out.stat().st_size} bytes")  # noqa: T201  a script's one line of output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="where the episode is written")
    record(out=parser.parse_args().out)
