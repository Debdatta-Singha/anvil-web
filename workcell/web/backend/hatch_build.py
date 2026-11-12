"""Puts the frontend's build in the wheel as `anvil_web/frontend`, and the SDK's docs site as `anvil_web/docs`, where
the app looks for each first.

A wheel built before `pnpm build` carries no frontend and serves the API alone; one built before `mkdocs build` serves
no docs. A release builds both first and checks its wheel has them. An editable install reads them from the checkout
instead.
"""

from pathlib import Path
from typing import Any

from hatchling.builders.hooks.plugin.interface import BuildHookInterface

WORKCELL = Path(__file__).resolve().parents[2]
FRONTEND_DIST = WORKCELL / "web" / "frontend" / "dist"
DOCS_SITE = WORKCELL / "docs" / "site"


class FrontendHook(BuildHookInterface):
    """Hatch's custom build hook, which it finds by this file's name."""

    def initialize(self, version: str, build_data: dict[str, Any]) -> None:
        if version == "editable":
            return
        if (FRONTEND_DIST / "index.html").is_file():
            build_data["force_include"][str(FRONTEND_DIST)] = "anvil_web/frontend"
        if (DOCS_SITE / "index.html").is_file():
            build_data["force_include"][str(DOCS_SITE)] = "anvil_web/docs"
