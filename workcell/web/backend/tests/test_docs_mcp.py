import asyncio
from pathlib import Path

from mcp import Client

from anvil_web import docs_mcp


def test_read_page_serves_a_page_and_nothing_outside_the_docs(tmp_path: Path) -> None:
    docs = tmp_path / "docs"
    (docs / "reference" / "control").mkdir(parents=True)
    (docs / docs_mcp.INSTRUCTIONS).write_text("The anvil SDK's docs.")
    (docs / "reference" / "control" / "index.md").write_text("# anvil.control")
    (tmp_path / "secret").mkdir()
    (tmp_path / "secret" / "index.md").write_text("not the docs")

    async def read(path: str) -> tuple[bool, str]:
        async with Client(server=docs_mcp.server(docs=docs)) as client:
            result = await client.call_tool(name="read_page", arguments={"path": path})
        return result.is_error, result.content[0].text

    assert asyncio.run(read(path="reference/control/index.md")) == (False, "# anvil.control")
    is_error, text = asyncio.run(read(path="../secret/index.md"))
    assert is_error
    assert "no page" in text
