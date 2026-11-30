"""Which release the page offers, a newer one the installed web app runs on and never one it would refuse, a beta only
to a machine on one or checking for one; and that nothing holding the arms starts while one installs, since the restart
it ends in would drop it."""

import time

import pytest
from fastapi.testclient import TestClient

from anvil_web import app, software
from anvil_web.models import SoftwareStatus
from anvil_web.software import newest

RELEASED = ["2.0.0a9", "2.0.0", "2.0.1", "2.0.2.dev1", "2.1.0", "2.2.0b1", "not-a-version"]


def test_the_newest_release_within_the_range_the_web_app_runs_on() -> None:
    assert newest(versions=RELEASED, specifier=">=2.0.0a10,<2.1") == "2.0.1"
    assert newest(versions=RELEASED) == "2.1.0"
    # A pre-release only for a machine already running one, which a release never is.
    assert newest(versions=RELEASED, prereleases=True) == "2.2.0b1"
    assert newest(versions=RELEASED, specifier=">=3") is None


def test_nothing_that_holds_the_arms_starts_while_an_update_installs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(app.releases, "updating", lambda: True)
    assert client.post("/api/v1/robot").json()["code"] == "updating"
    assert client.post("/api/v1/zeroing", json={"arm": "left", "run": "sweep"}).json()["code"] == "updating"


def test_a_machine_on_a_final_release_is_offered_a_beta_only_when_it_checks_for_one(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(software, "_released", lambda package: RELEASED)  # noqa: ARG005  every package the same
    monkeypatch.setattr(software, "_sdk_range", lambda: "")
    monkeypatch.setattr(software, "WEB_VERSION", "2.0.0")
    monkeypatch.setattr(software, "SDK_VERSION", "2.0.0")
    releases = software.Software()
    monkeypatch.setattr(app, "releases", releases)
    releases.start()
    try:
        assert _checked(releases=releases).latest == "2.1.0"
        assert client.get("/api/v1/system/software/beta").json()["latest"] == "2.2.0b1"
    finally:
        releases.stop()


def _checked(releases: software.Software) -> SoftwareStatus:
    """The status once PyPI has answered the check."""
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        status = releases.status()
        if status.latest is not None:
            return status
        time.sleep(0.01)
    msg = "PyPI not asked within 5 s"
    raise AssertionError(msg)
