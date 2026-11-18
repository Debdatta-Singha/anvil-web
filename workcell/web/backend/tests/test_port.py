"""The port Settings restarts the web app onto: never one it could not serve on, which would leave the page unreachable
until someone fixed it over SSH."""

import socket
from pathlib import Path

import anvil.apps
import pytest
from fastapi.testclient import TestClient

from anvil_web import config, service
from anvil_web.port import DEFAULT_PORT, saved_port

PORT = "/api/v1/system/port"


def test_a_port_the_web_app_could_not_serve_on_is_refused_and_not_saved(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "running_as_service", lambda: True)
    headset = int(anvil.apps.QuestConfig().address.rpartition(":")[2])
    with socket.socket() as taken:
        taken.bind((config.HOST, 0))
        taken.listen()
        for port in (headset, taken.getsockname()[1], 80):
            assert client.put(PORT, json={"port": port}).status_code == 422, port
    assert saved_port(home=Path.home()) == DEFAULT_PORT
    assert client.patch("/api/v1/preferences", json={"port": 8123}).status_code == 422, "only the restart moves it"


def test_a_port_set_by_hand_started_web_app_is_saved_for_its_next_start(client: TestClient) -> None:
    """Started by hand, nothing restarts it: the port is kept for the next `anvil-web serve` without `--port`."""
    moved = client.put(PORT, json={"port": 8123}).json()
    assert (moved["saved"], moved["restartable"]) == (8123, False)
    assert saved_port(home=Path.home()) == 8123
