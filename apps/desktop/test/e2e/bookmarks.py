import json
from typing import Any
import kit
from harness import Drive
from tree_kit import STILL, row, write

DRIVE = Drive(__file__)
FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16'/%3E%3C/svg%3E"
NOTES = {
    "Plan.md": "What we are doing.\n\nThe paragraph that gets a place of its own.\n\n## Later\n\nSomething.\n",
    "Rocket.md": "---\nicon: 🚀\n---\nLaunch day.\n",
    "Inbox.md": "Loose ends.\n",
    "Loose.md": "Not kept yet.\n",
    "Docs.url": f"[InternetShortcut]\nURL=https://svelte.dev/\nOrden-Icon={FAVICON}\n",
}
KEEP = """(names) => {
  const { activeSpace, bookmarks } = window.ordenApp.workspace
  for (const name of names) bookmarks.toggle(bookmarks.forEntry({ path: `${activeSpace.root}/${name}`, is_dir: false }))
}"""
TILES = "[...document.querySelectorAll('.tiles .tile')].map((one) => one.getAttribute('aria-label')).join()"
FRONT = "window.ordenApp.workspace.active"
def tile(page: Any, name: str) -> Any:
    return page.locator(f'.tiles .tile[aria-label="{name}"]')
def tiles(page: Any, want: str, what: str) -> None:
    if not DRIVE.waited(page, f"{TILES} === {json.dumps(want)}", what):
        DRIVE.wrong(f"{what}: the tiles are {page.evaluate(TILES)}")
    DRIVE.wait_for(page, STILL, "the tiles to stand")
def kept(page: Any) -> None:
    write(page, NOTES)
    page.evaluate(KEEP, ["Plan.md", "Rocket.md", "Docs.url", "Inbox.md"])
    tiles(page, "Plan,Rocket,Docs,Inbox", "the files kept, in their order")
@DRIVE.part(**kit.DESK)
def opens(page) -> None:
    kept(page)
    for name, face in (("Plan", ".orden-tile-letter"), ("Rocket", ".emoji"), ("Docs", "img")):
        DRIVE.check(tile(page, name).locator(face).count() == 1, f"the tile of {name} does not wear its {face}")
    tile(page, "Inbox").click()
    DRIVE.wait_for(page, f"{FRONT}?.name === 'Inbox.md' && document.querySelector('.tiles .is-on')?.ariaLabel === 'Inbox'", "Inbox open")
    DRIVE.check(not page.locator("[data-strip] .tab", has_text="Inbox").count(), "a tile put a tab in the strip")
    shown = page.evaluate(f"() => {FRONT}.id")
    row(page, "Loose.md").dblclick()
    DRIVE.wait_for(page, f"{FRONT}?.name === 'Loose.md'", "Loose open")
    tile(page, "Inbox").click()
    DRIVE.wait_for(page, f"{FRONT}?.id === {json.dumps(shown)}", "the same view of Inbox again")
    tile(page, "Plan").click(modifiers=["Control"])
    page.locator("[data-strip] .tab", has_text="Plan").wait_for()
    tile(page, "Rocket").click(button="right")
    page.locator(".menu [role=menuitem]", has_text="Remove from Essentials").click()
    tiles(page, "Plan,Docs,Inbox", "one taken out")
    DRIVE.wait_for(page, "document.activeElement.ariaLabel === 'Docs'", "the keyboard on the next tile")
    tile(page, "Plan").focus()
    page.keyboard.press("ArrowRight")
    DRIVE.check(page.evaluate("() => document.activeElement.ariaLabel") == "Docs", "the arrow did not walk to the next tile")
    page.keyboard.press("Delete")
    tiles(page, "Plan,Inbox", "one taken out by key")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    tiles(page, "Plan,Inbox", "the tiles after a restart")
@DRIVE.part(**kit.DESK)
def words(page) -> None:
    write(page, NOTES)
    DRIVE.open_note(page, "Plan")
    line = page.locator(".cm-line", has_text="The paragraph that gets")
    line.hover()
    line.locator(".orden-block-handle").click()
    page.locator(".menu [role=menuitem]", has_text="Add block to Essentials").click()
    listed = page.locator(".bookmarks .list .row")
    listed.filter(has_text="The paragraph that gets").wait_for()
    page.evaluate("() => window.ordenApp.workspace.showPanel('search')")
    page.locator("aside input.query").fill("loose ends")
    page.get_by_role("button", name="Add to Essentials").click()
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    DRIVE.open_note(page, "Inbox")
    listed.filter(has_text="The paragraph that gets").click()
    landed = "document.querySelector('.cm-line.orden-landed')?.textContent.includes('The paragraph that gets')"
    DRIVE.wait_for(page, f"{FRONT}?.name === 'Plan.md' && {landed}", "the block it points at, marked")
    listed.filter(has_text="loose ends").click()
    DRIVE.wait_for(page, "document.querySelector('aside .hit')?.textContent.includes('Loose ends')", "the kept search asked again")
raise SystemExit(DRIVE.play("Essentials keep notes, pages, blocks and searches, and open them in place"))
