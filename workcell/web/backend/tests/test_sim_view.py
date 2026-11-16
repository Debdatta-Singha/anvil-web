"""`WS /sim/view`: the sim's world through its free camera, moved as the page asks."""

import json

from fastapi.testclient import TestClient

VIEW = "/api/v1/sim/view?width_px=320&height_px=200"
JPEG_START = b"\xff\xd8"


def test_the_view_streams_the_world_from_where_the_page_moved_it_saying_so_and_not_on_the_hardware(
    client: TestClient,
) -> None:
    with client.websocket_connect(VIEW) as socket:
        greeting = json.loads(socket.receive_text())
        free_camera = greeting["free_camera"]
        assert len(greeting["robot_pose"]["orientation"]) == 4
        assert json.loads(socket.receive_text()) == {"shows": free_camera}
        before = socket.receive_bytes()
        assert before.startswith(JPEG_START)
        moved = {**free_camera, "azimuth_deg": free_camera["azimuth_deg"] + 90}
        socket.send_text(json.dumps({"free_camera": moved}))
        # Frames rendered before the move may still be on their way; the first from where it was moved to says so.
        said = {"shows": moved}
        next(message for message in iter(socket.receive, None) if json.loads(message.get("text", "null")) == said)
        assert socket.receive_bytes() != before
        # The bottom of the picture is the ground under the robot, past whatever frames are on their way.
        socket.send_text(json.dumps({"pick": {"x": 0.05, "y": 0.98}}))
        said = next(message["text"] for message in iter(socket.receive, None) if "text" in message)
        assert json.loads(said)["picked"]["body"] == "world"
    with client.websocket_connect(VIEW) as socket:
        assert json.loads(socket.receive_text())["free_camera"] == moved

    assert client.put("/api/v1/robot/sim", json={"sim": False}).status_code == 200
    with client.websocket_connect(VIEW) as socket:
        assert "hardware is chosen" in json.loads(socket.receive_text())["error"]
