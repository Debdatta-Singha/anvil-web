"""The sessions under the episodes root over HTTP: made, listed with their counts, pinned, their last episode discarded,
renamed and deleted with their episodes, and an episode's compression held to one at a time and stopped for its
deletion, and episodes moved between sessions. None needs the robot; an episode here is a file where the recorder would
write one."""

import io
import tarfile
import time
from pathlib import Path

import pytest
from conftest import HOMING_TIMEOUT_S, POLL_S, HeldCompression
from fastapi.testclient import TestClient
from mcap.writer import Writer

from anvil_web import config

SESSIONS = "/api/v1/sessions"


def _episode(session: str, index: int) -> Path:
    """A file where the recorder writes episode `index` of `session`, and its layout beside it."""
    path = config.load_preferences().episodes_root / session / f"{index:04d}.mcap"
    path.write_bytes(b"")
    path.with_name(f"{index:04d}.foxglove-layout.json").write_text("{}")
    return path


def _jpeg_episode(session: str, index: int) -> Path:
    """A finished file where the recorder writes episode `index` of `session`, holding one camera frame as a JPEG: what
    a compression is asked of."""
    path = config.load_preferences().episodes_root / session / f"{index:04d}.mcap"
    with path.open("wb") as stream:
        writer = Writer(output=stream)
        writer.start()
        writer.add_metadata(name="anvil.episode", data={"workcell": "{}"})
        schema_id = writer.register_schema(name="foxglove.CompressedImage", encoding="", data=b"")
        channel_id = writer.register_channel(
            topic="/camera/wrist/image", message_encoding="protobuf", schema_id=schema_id
        )
        writer.add_message(channel_id=channel_id, log_time=1, data=b"", publish_time=1)
        writer.finish()
    return path


def test_a_session_is_made_pinned_listed_and_its_last_episode_discarded(client: TestClient) -> None:
    made = client.post(SESSIONS, json={"name": "folds", "task": "fold the shirt", "operator": "ada"})
    assert made.status_code == 200, made.text
    assert made.json() | {"modified_at": None} == {
        "name": "folds",
        "task": "fold the shirt",
        "operator": "ada",
        "episodes": 0,
        "modified_at": None,
        "pinned": True,
    }
    assert config.load_preferences().pinned_session == "folds"
    unpinned = client.post(SESSIONS, json={"name": "stacks", "pin": False}).json()
    assert (unpinned["pinned"], unpinned["task"]) == (False, None)

    _episode(session="folds", index=1)
    second = _episode(session="folds", index=2)
    listed = {session["name"]: session for session in client.get(SESSIONS).json()}
    assert {name: (one["episodes"], one["pinned"]) for name, one in listed.items()} == {
        "folds": (2, True),
        "stacks": (0, False),
    }
    # A file the recorder never finished, as a killed run leaves one, is listed with nothing it counted.
    assert {
        (one["index"], one["duration_s"], one["can_good_pct"]) for one in client.get("/api/v1/episodes").json()
    } == {
        (1, None, None),
        (2, None, None),
    }

    assert client.delete(f"{SESSIONS}/folds/episodes/last").json() == {"index": 2}
    assert not second.exists()
    assert not second.with_name("0002.foxglove-layout.json").exists()
    assert client.delete(f"{SESSIONS}/stacks/episodes/last").status_code == 204

    pinned = client.post(f"{SESSIONS}/stacks/pin")
    assert pinned.json()["pinned"], pinned.text
    assert [one["name"] for one in client.get(SESSIONS).json() if one["pinned"]] == ["stacks"]

    misspelled = client.post(SESSIONS, json={"name": "other", "select": False})
    assert misspelled.status_code == 422, "a field the request does not have is refused, not dropped"
    assert misspelled.json()["message"] == "select is not a field of this request", "said plainly, not as a repr"
    renamed = client.post(f"{SESSIONS}/stacks/rename", json={"name": "stacks 2"})
    assert (renamed.json()["name"], renamed.json()["pinned"]) == ("stacks 2", True), renamed.text
    assert config.load_preferences().pinned_session == "stacks 2", "the pin follows the session"
    taken = client.post(f"{SESSIONS}/stacks 2/rename", json={"name": "folds"})
    assert taken.status_code == 422, taken.text
    assert "has that name already" in taken.json()["message"]
    assert client.delete(f"{SESSIONS}/stacks 2").status_code == 204
    assert config.load_preferences().pinned_session is None
    assert client.delete(f"{SESSIONS}/folds").status_code == 204, "its episode and the layout beside it go with it"
    assert client.get(SESSIONS).json() == []
    assert not (config.load_preferences().episodes_root / "folds").exists()


def test_sessions_and_episodes_picked_download_as_one_tar_laid_out_as_the_root(client: TestClient) -> None:
    """A whole session and one episode of another come back as one tar that unpacks to a data root: each episode, its
    layout and its session's file, whole; and a pick of nothing is refused."""
    for name in ("folds", "stacks"):
        client.post(SESSIONS, json={"name": name, "task": f"do {name}"})
    # Sizes off the tar's block, so a member's padding is what a reader trips on if it is wrong.
    contents = {(session, index): bytes([index]) * (700 * index) for session in ("folds", "stacks") for index in (1, 2)}
    for (session, index), content in contents.items():
        _episode(session=session, index=index).write_bytes(content)

    downloaded = client.get("/api/v1/episodes/archive", params={"session": "folds", "episode": "stacks/2"})
    assert downloaded.status_code == 200, downloaded.text
    with tarfile.open(fileobj=io.BytesIO(downloaded.content)) as tar:
        assert tar.getnames() == [
            "folds/session.json",
            "folds/0001.mcap",
            "folds/0001.foxglove-layout.json",
            "folds/0002.mcap",
            "folds/0002.foxglove-layout.json",
            "stacks/session.json",
            "stacks/0002.mcap",
            "stacks/0002.foxglove-layout.json",
        ]
        for session, index in (("folds", 1), ("folds", 2), ("stacks", 2)):
            assert tar.extractfile(f"{session}/{index:04d}.mcap").read() == contents[session, index]

    nothing = client.get("/api/v1/episodes/archive")
    assert (nothing.status_code, nothing.json()["code"]) == (422, "nothing_picked"), nothing.text


def test_episodes_moved_into_a_session_made_for_them_take_its_next_indices_with_their_layouts(
    client: TestClient,
) -> None:
    for name in ("folds", "keepers"):
        client.post(SESSIONS, json={"name": name, "pin": False})
    for index in (1, 2, 3):
        _episode(session="folds", index=index)
    _episode(session="keepers", index=1)

    moved = client.post("/api/v1/episodes/move", json={"episodes": ["folds/1", "folds/3"], "session": "keepers"})
    assert moved.json()["episodes"] == 3, moved.text
    root = config.load_preferences().episodes_root
    assert sorted(path.name for path in (root / "keepers").glob("000*")) == [
        f"{index:04d}{suffix}" for index in (1, 2, 3) for suffix in (".foxglove-layout.json", ".mcap")
    ]
    assert [path.name for path in (root / "folds").glob("*.mcap")] == ["0002.mcap"]
    made = client.post("/api/v1/episodes/move", json={"episodes": ["folds/2"], "session": "new picks"})
    assert (made.json()["name"], made.json()["episodes"]) == ("new picks", 1), made.text


def test_a_session_that_is_not_there_is_refused_naming_those_that_are(client: TestClient) -> None:
    client.post(SESSIONS, json={"name": "folds", "pin": False})
    for refused in (client.post(f"{SESSIONS}/nope/pin"), client.delete(f"{SESSIONS}/nope/episodes/last")):
        assert refused.status_code == 404, refused.text
        assert refused.json()["code"] == "not_found"
        assert "folds" in refused.json()["message"]
    bad = client.post(SESSIONS, json={"name": "a/b"})
    assert bad.status_code == 422, bad.text
    assert "is not a session name" in bad.json()["message"]


def test_an_episode_being_compressed_is_not_compressed_again_and_its_deletion_stops_the_compression(
    client: TestClient, held_compressions: list[HeldCompression]
) -> None:
    """A compression held open: a second is refused, the list says which is being compressed, and deleting the episode
    cancels it first, which the `recording` event saying it stopped follows."""
    client.post(SESSIONS, json={"name": "folds"})
    path = _jpeg_episode(session="folds", index=1)
    url = "/api/v1/episodes/folds/1"
    assert client.post(f"{url}/compress").status_code == 202
    deadline_s = time.monotonic() + HOMING_TIMEOUT_S
    while not client.get("/api/v1/episodes").json()[0]["compressing"]:
        assert time.monotonic() < deadline_s, "the compression never started"
        time.sleep(POLL_S)
    refused = client.post(f"{url}/compress")
    assert (refused.status_code, refused.json()["code"]) == (409, "compressing"), refused.text

    assert client.delete(url).status_code == 200

    [held] = held_compressions
    assert held.canceled.is_set()
    assert not path.exists()
    assert client.get("/api/v1/episodes").json() == []
    while not any(f"compressing {path} stopped" in event["message"] for event in client.get("/api/v1/events").json()):
        assert time.monotonic() < deadline_s, "the stop was never said"
        time.sleep(POLL_S)


# What a recording killed part way leaves: the file's start without its summary, or not even its magic.
@pytest.mark.parametrize("cut_off", [b"\x89MCAP0\r\n" + bytes(64), b"\x89MCAP0\r"])
def test_an_episode_cut_off_is_listed_as_not_finished_and_reading_it_says_why(
    client: TestClient, cut_off: bytes
) -> None:
    client.post("/api/v1/sessions", json={"name": "power-cut"})
    session = config.load_preferences().episodes_root / "power-cut"
    (session / "0001.mcap").write_bytes(cut_off)
    [listed] = client.get("/api/v1/episodes").json()
    assert (listed["index"], listed["finished"]) == (1, False)
    for route in ("inspect", "annotations"):
        refused = client.get(f"/api/v1/episodes/power-cut/1/{route}")
        assert (refused.status_code, refused.json()["code"]) == (422, "unfinished"), refused.text


def test_an_episode_labeled_with_an_outcome_this_release_does_not_know_is_listed_as_unlabeled(
    client: TestClient,
) -> None:
    """What a newer release that labels outcomes this one lacks leaves: one such episode keeps the list."""
    client.post("/api/v1/sessions", json={"name": "newer"})
    path = config.load_preferences().episodes_root / "newer" / "0001.mcap"
    with path.open("wb") as stream:
        writer = Writer(output=stream)
        writer.start()
        writer.add_metadata(name="anvil.episode", data={"workcell": "{}"})
        writer.add_metadata(name="anvil.outcome", data={"outcome": "partial"})
        writer.finish()
    [listed] = client.get("/api/v1/episodes").json()
    assert (listed["finished"], listed["outcome"]) == (True, None), listed
