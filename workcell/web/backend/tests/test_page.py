"""The page beside the API: the frontend's build, its client routes, and the API alone when there is no build."""

import gzip
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from anvil_web import app


@pytest.fixture
def frontend(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A build of two files and one's .gz, standing in for `pnpm build`'s."""
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<!doctype html><div id=root></div>")
    (tmp_path / "assets" / "index-abc123.js").write_text("console.log('page')")
    (tmp_path / "assets" / "index-abc123.js.gz").write_bytes(gzip.compress(b"console.log('page')"))
    monkeypatch.setattr(app, "FRONTEND", tmp_path)
    return tmp_path


def test_a_client_route_gets_the_index_and_a_built_file_itself(client: TestClient, frontend: Path) -> None:
    for path in ("/", "/teleop", "/info"):
        reply = client.get(path)
        assert reply.status_code == 200
        assert reply.text == (frontend / "index.html").read_text()
        assert reply.headers["cache-control"] == "no-cache"
        assert client.get(path, headers={"If-None-Match": reply.headers["etag"]}).status_code == 304
    for accept_encoding, content_encoding in (("gzip, deflate", "gzip"), ("identity", None)):
        asset = client.get("/assets/index-abc123.js", headers={"Accept-Encoding": accept_encoding})
        assert asset.text == "console.log('page')"
        assert asset.headers.get("content-encoding") == content_encoding
        assert asset.headers["content-type"].startswith("text/javascript")
        assert "immutable" in asset.headers["cache-control"]


@pytest.mark.usefixtures("frontend")
def test_what_the_build_lacks_is_not_found_rather_than_the_index(client: TestClient) -> None:
    assert client.get("/assets/gone.js").status_code == 404
    assert client.get("/assets/..%2F..%2F..%2Fetc%2Fpasswd").status_code == 404
    unknown = client.get("/api/v1/nothing")
    assert unknown.status_code == 404
    assert unknown.json()["code"] == "not_found"


def test_without_a_build_the_page_says_so_and_the_api_still_answers(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(app, "FRONTEND", None)
    assert "pnpm build" in client.get("/").text
    assert client.get("/api/v1/system").status_code == 200
