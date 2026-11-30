# docs

The `anvil` SDK's documentation: the guides under `pages/`, each code example a script under `examples/` that a page
pulls in, and the reference, generated from the package's docstrings at build time, so it is never written here.

| what | command, from this directory |
|---|---|
| browse it while editing | `uv run mkdocs serve`, then open http://127.0.0.1:8100 (off the 8000 the system design is viewed on) |
| build it | `uv run mkdocs build`: the site in `site/`, with `site/llms.txt`, `site/llms-full.txt` and a Markdown copy of every page for agents, and `site/instructions.md`, a copy of `instructions.md`: what the web app's MCP server tells a coding agent it serves those pages to |
| check it | `./check.sh`: builds strictly, then runs every example against the sim |

`ANVIL_DOCS_URL` sets the address the site will be served from; it is the local server's unless set. The links in
`llms.txt` are made relative after the build, so it reads the same whichever address the box is reached at. Each
anvil-web release also publishes the site at https://developer.anvil.bot/sdk/.

The site wears the web app's look: `pages/assets/anvil.css` maps its tokens onto Material's, and inside the web app
`pages/assets/embed.js` drops the header's title, which the page's own bar already says.

`uv sync` installs `anvil` as `pyproject.toml` says: built from the SDK's source beside it where there is one, so the
reference and the examples follow the tree, and run again after a Rust change; from PyPI where there is not.
