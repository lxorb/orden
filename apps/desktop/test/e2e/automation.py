from __future__ import annotations
from typing import Any
from urllib.parse import quote
from harness import Drive

DRIVE = Drive(__file__)
PLAN = "# The plan\n\nA first paragraph.\n\n## Later\n\nWhat happens later.\n"
OTHER = "# Other\n\nA second note, which nothing links to.\n"
def follow(page: Any, link: str) -> None:
    DRIVE.open(page, f"/?orden={quote(link, safe='')}")
    DRIVE.wait_for(page, "!location.search.includes('orden=')", f"{link} to be read")
def holds(page: Any, tab: str, *words: str) -> None:
    page.locator(".tab.active", has_text=tab).wait_for()
    for one in words:
        page.locator(".cm-content", has_text=one).wait_for()
def notes(page: Any) -> dict[str, str]:
    return page.evaluate(  # type: ignore[no-any-return]
        """async () => {
          const ws = window.ordenApp.workspace
          return Object.fromEntries(await Promise.all(ws.notes.map(async (one) => [one.name, await ws.noteText(one.path)])))
        }"""
    )
@DRIVE.part()
def followed(page: Any) -> None:
    before = set(DRIVE.seed(page, PLAN, OTHER))
    follow(page, "orden://open?path=The plan.md&heading=Later")
    holds(page, "The plan", "What happens later.")
    caret = "(({ doc, selection }) => doc.lineAt(selection.main.head).text)(window.orden.state)"
    DRIVE.wait_for(page, f"{caret} === '## Later'", "the caret on the heading the link names")
    follow(page, "orden://new?name=From a link&content=# From a link%0A%0AWords.")
    holds(page, "From a link", "Words.")
    follow(page, "orden://append?path=From a link.md&content=A line from a link.")
    holds(page, "From a link", "Words.", "A line from a link.")
    follow(page, "orden://append?path=inbox/Not there yet.md&content=The first line.")
    holds(page, "Not there yet", "The first line.")
    follow(page, "orden://search?query=happens")
    page.locator(".hit", has_text="happens").first.wait_for()
    made = sorted(set(notes(page)) - before)
    DRIVE.check(made == ["From a link.md", "Not there yet.md"], f"the links made {made}")
@DRIVE.part()
def refused(page: Any) -> None:
    DRIVE.seed(page, PLAN, OTHER)
    before = notes(page)
    for link in (
        "orden://open?path=../../secrets.md",
        "orden://files.delete?path=Other.md&yes=true",
        "orden://files.write?path=Other.md&content=gone&yes=true",
        "orden://new?path=Other.md&content=gone",
    ):
        follow(page, link)
        page.locator(".said").first.wait_for()
        DRIVE.check(notes(page) == before, f"{link} changed the notes, which no link may")
raise SystemExit(DRIVE.play("an orden:// link opens, makes, adds to and searches notes, and never deletes or overwrites one"))
