"""Each real episode a release recorded, `recorded-v*.mcap` beside the recorder's goldens, as every reader of a
recording in this release makes of it: listed with what was said of it, inspected, checked for replay on the robot it
was recorded on, and exported beside one this release records. Each is read as it would be once a release had changed
its arms' descriptions since, so that building its workcell again would be refused: no reader builds it again."""

import json
import time
from collections.abc import Callable
from pathlib import Path

import anvil.workcell
import pytest
from anvil.camera import Mode
from conftest import HOMING_TIMEOUT_S, POLL_S, ROBOT, wait_for_phase
from fastapi.testclient import TestClient
from mcap.reader import make_reader
from mcap.writer import Writer

from anvil_web import config

# Constants
GOLDEN = Path(__file__).resolve().parents[3] / "core" / "recorder" / "tests" / "golden"
SESSION = "recorded"
# What the golden episodes record: a lone OpenYAM, its wrist camera rendered small.
WORKCELL = "OPENYAM_V1_SINGLE"
CAMERA = "wrist_cam"
MODE = Mode(width_px=160, height_px=120, fps=30)
RECORD_S = 0.5
DATASETS = "/api/v1/lerobot/datasets"


@pytest.fixture(params=sorted(GOLDEN.glob("recorded-v*.mcap")), ids=lambda path: path.name)
def recorded(request: pytest.FixtureRequest, client: TestClient) -> str:  # noqa: ARG001  the app up for its routes
    """A golden episode as session `recorded`'s first, its workcell one this release would refuse to build."""
    folder = config.load_preferences().episodes_root / SESSION
    folder.mkdir(parents=True)
    _rewritten(source=request.param, target=folder / "0001.mcap", workcell=_unbuildable)
    return SESSION


def _unbuildable(workcell: str) -> str:
    """`workcell` with every motor a model this release does not know, which building it again refuses in any build,
    as a customer's build refuses one whose joints a release has changed since."""
    wire = json.loads(workcell)
    for arm in wire["robot"]["arms"]:
        for joint in arm["description"]["joints"]:
            joint["model"] = "DM9999"
    return json.dumps(wire)


def _rewritten(source: Path, target: Path, workcell: Callable[[str], str]) -> None:
    """Writes `source` to `target` record for record, its `anvil.episode` workcell what `workcell` makes of it."""
    with source.open("rb") as stream, target.open("wb") as out:
        reader = make_reader(stream)
        summary = reader.get_summary()
        assert summary is not None, f"{source} is not a finished episode"
        writer = Writer(output=out)
        writer.start()
        schemas = {
            schema_id: writer.register_schema(name=schema.name, encoding=schema.encoding, data=schema.data)
            for schema_id, schema in summary.schemas.items()
        }
        channels = {
            channel_id: writer.register_channel(
                topic=channel.topic,
                message_encoding=channel.message_encoding,
                schema_id=schemas.get(channel.schema_id, 0),
                metadata=channel.metadata,
            )
            for channel_id, channel in summary.channels.items()
        }
        for _schema, channel, message in reader.iter_messages(log_time_order=False):
            writer.add_message(
                channel_id=channels[channel.id],
                log_time=message.log_time,
                data=message.data,
                publish_time=message.publish_time,
                sequence=message.sequence,
            )
        for record in reader.iter_metadata():
            data = dict(record.metadata)
            if record.name == "anvil.episode":
                data["workcell"] = workcell(data["workcell"])
            writer.add_metadata(name=record.name, data=data)
        writer.finish()


def test_a_recorded_episode_lists_and_inspects_with_what_was_said_of_it(client: TestClient, recorded: str) -> None:
    [listed] = client.get("/api/v1/episodes").json()
    assert (listed["finished"], listed["outcome"], listed["cameras"]) == (True, "success", [CAMERA]), listed

    inspected = client.get(f"/api/v1/episodes/{recorded}/1/inspect")
    assert inspected.status_code == 200, inspected.text
    actuators = inspected.json()["actuators"]
    assert {len(sample) for sample in inspected.json()["q_rad"]} == {len(actuators)}
    assert [actuator["gripper"] for actuator in actuators] == [False] * (len(actuators) - 1) + [True], actuators
    assert all(actuator["arm"] for actuator in actuators), "named as the episode names them, not by index"

    said = client.get(f"/api/v1/episodes/{recorded}/1/annotations").json()
    assert [(one["key"], one["value"]) for one in said] == [("phase", "grasp")]


def test_a_recorded_episode_checks_for_replay_on_the_robot_it_was_recorded_on(
    client: TestClient, recorded: str
) -> None:
    anvil.workcell.WorkcellConfig.presets()[WORKCELL].save(path=config.WORKCELL_PATH)
    assert client.post(ROBOT).status_code == 200
    assert client.post(f"{ROBOT}/home").status_code == 202
    wait_for_phase(client=client, phase="up")
    checked = client.post("/api/v1/driver/replay-check", json={"mode": "joint_angles", "session": recorded, "index": 1})
    assert checked.json()["refusals"] == [], checked.text
    assert client.request("DELETE", ROBOT, json={"dehome": False}).status_code == 202
    wait_for_phase(client=client, phase="down")


def test_a_recorded_episode_exports_with_one_this_release_records(client: TestClient, recorded: str) -> None:
    workcell = anvil.workcell.WorkcellConfig.presets()[WORKCELL]
    workcell.cameras = [
        anvil.workcell.CameraConfig(name=CAMERA, device=f"/dev/v4l/by-id/{CAMERA}", mode=MODE, link=CAMERA)
    ]
    workcell.save(path=config.WORKCELL_PATH)
    assert client.post(ROBOT).status_code == 200
    assert client.post("/api/v1/cameras").status_code == 200
    assert client.post("/api/v1/recording").status_code == 202
    _until(lambda: client.get("/api/v1/recording").json()["recording"], "recording")
    time.sleep(RECORD_S)
    assert client.request("DELETE", "/api/v1/recording", json={"discard": False}).status_code == 200
    sessions = [one["name"] for one in client.get("/api/v1/sessions").json()]
    assert client.request("DELETE", ROBOT, json={"dehome": False}).status_code == 202
    wait_for_phase(client=client, phase="down")

    started = client.post(DATASETS, json={"sessions": sessions})
    assert started.status_code == 202, started.text
    name = started.json()["name"]
    [exported] = _until(lambda: [one for one in client.get(DATASETS).json() if not one["exporting"]], "exported")
    said = [event["message"] for event in client.get("/api/v1/events").json() if name in event["message"]]
    assert (exported["name"], exported["episodes"]) == (name, 2), (recorded, said)


def _until[T](condition: Callable[[], T], what: str) -> T:
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while not (met := condition()):
        assert time.monotonic() < deadline_s, f"never {what}"
        time.sleep(POLL_S)
    return met


def test_the_golden_episodes_are_there_to_read() -> None:
    assert sorted(GOLDEN.glob("recorded-v*.mcap")), f"no recorded-v*.mcap in {GOLDEN}, so nothing above ran"
