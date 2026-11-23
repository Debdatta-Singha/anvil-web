"""A page from another site is kept off the robot; the page at any address of the box, and a script, are not."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

FOREIGN = {"Origin": "http://evil.example"}
# The page as a browser on the LAN opens it, by the box's name.
ON_THE_LAN = {"Host": "anvil-box.local:8026", "Origin": "http://anvil-box.local:8026"}


def test_a_page_from_another_site_is_refused(client: TestClient) -> None:
    refused = client.post("/api/v1/cameras", headers=FOREIGN)
    assert refused.status_code == 403
    assert "http://evil.example" in refused.json()["message"]
    with pytest.raises(WebSocketDisconnect), client.websocket_connect("/api/v1/stream", headers=FOREIGN):
        pass


def test_the_page_at_any_address_of_the_box_and_a_script_are_let_through(client: TestClient) -> None:
    assert client.post("/api/v1/cameras", headers=ON_THE_LAN).status_code == 200
    assert client.post("/api/v1/cameras").status_code == 200
    with client.websocket_connect("/api/v1/stream", headers=ON_THE_LAN):
        pass
