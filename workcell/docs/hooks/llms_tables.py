"""Escapes every `|` in a table cell before the llmstxt plugin turns a page into Markdown, so `int | None` stays in its
cell instead of splitting the row."""

from bs4 import BeautifulSoup, NavigableString


def preprocess(soup: BeautifulSoup, output: str) -> None:  # noqa: ARG001  the plugin passes both
    """Escapes the pipes in the text of every table cell of `soup`."""
    for cell in soup.find_all(["td", "th"]):
        for text in cell.find_all(string=True):
            if "|" in text:
                text.replace_with(NavigableString(text.replace("|", r"\|")))
