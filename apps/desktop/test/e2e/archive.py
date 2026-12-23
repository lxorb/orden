from typing import Any
import kit
from harness import Drive
from tree_kit import SHEET, SPACES, choose, files, go, menu, row, spaces, unfold, write

DRIVE = Drive(__file__)
NOTES = {
    "Plan.md": "the plan\n",
    "Keep.md": "Back to work.\n\nSee [[Plan]].\n",
    "Old/Notes.md": "old notes\n",
    "Old/2019/Taxes.md": "the receipts\n",
    "Old/2019/Trip.md": "the mountains, and a lighthouse\n",
}
CHIP = "[data-note-head] .chip"
PUT_AWAY = "[role=region][aria-label=Settings] [data-archived-spaces]"
def archived(page: Any) -> Any:
    return page.locator(".archive-head + ul .line")
def hits(page: Any, words: str, some: bool, what: str) -> None:
    page.evaluate("() => window.ordenApp.workspace.showPanel('search')")
    page.locator("aside input.query").fill(words)
    DRIVE.wait_for(page, f"!window.ordenApp.search.running && window.ordenApp.search.text === '{words}'", "the search to end")
    DRIVE.waited(page, f"(document.querySelectorAll('aside .hit').length > 0) === {str(some).lower()}", what)
@DRIVE.part(**kit.DESK)
def notes(page) -> None:
    write(page, NOTES, "Old", "Old/2019")
    start = files(page)
    DRIVE.open_note(page, "Keep")
    menu(page, "Plan.md", "Archive")
    row(page, "Plan.md").wait_for(state="detached")
    page.locator(".cm-content .orden-link-archived", has_text="Plan").wait_for()
    page.locator(".toast", has_text="Archived").locator(".undo").click()
    row(page, "Plan.md").wait_for()
    menu(page, "Plan.md", "Archive")
    row(page, "Plan.md").wait_for(state="detached")
    menu(page, "Old", "Archive")
    page.locator(f"{SHEET} button[type=submit]").click()
    row(page, "Old").wait_for(state="detached")
    page.locator(".archive-head").click()
    archived(page).nth(1).wait_for()
    DRIVE.check(archived(page).locator(".orden-row-label").all_inner_texts() == ["Old", "Plan"], "the archive does not list the newest first")
    for name in ("Old", "2019"):
        archived(page).filter(has_text=name).locator(".twist").click()
    archived(page).locator(".row").filter(has_text="Taxes").click()
    page.locator(CHIP, has_text="Archived").click()
    page.get_by_role("dialog").get_by_role("button", name="Unarchive", exact=True).click()
    page.locator(CHIP, has_text="Archived").wait_for(state="detached")
    unfold(page, "Old", "Old/2019")
    row(page, "Old/2019/Taxes.md").wait_for()
    for at in ("Old/2019/Trip.md", "Old/Notes.md"):
        DRIVE.check(not row(page, at).count(), f"taking one note back brought {at} with it")
    menu(page, "Old", "Delete")
    page.locator(SHEET, has_text="Nothing archived is deleted").wait_for()
    page.keyboard.press("Escape")
    page.locator(SHEET).wait_for(state="detached")
    DRIVE.check(files(page) == start, f"archiving changed the files: {files(page)}")
    hits(page, "lighthouse", False, "an archived note out of the search")
    page.get_by_role("button", name="Archived", exact=True).click()
    hits(page, "lighthouse", True, "an archived note in the search once asked for")
def put_away(page: Any) -> None:
    spaces(page)
    page.locator(f"{SPACES} .line").filter(has_text="Old").locator(".more").click()
    choose(page, "Archive")
    DRIVE.wait_for(page, "window.ordenApp.workspace.activeSpace?.name !== 'Old'", "the window to leave Old")
    shut(page)
def shut(page: Any) -> None:
    page.keyboard.press("Escape")
    page.locator(SPACES).wait_for(state="detached")
def listed(page: Any, want: bool, when: str) -> None:
    DRIVE.check(("Old" in spaces(page)) == want, f"the list of spaces is wrong {when}: {spaces(page)}")
    shut(page)
def in_settings(page: Any, does: str) -> None:
    page.evaluate("() => window.ordenApp.settings.show('archived')")
    page.locator(f"{PUT_AWAY} .row", has_text="Old").get_by_role("button", name=does, exact=True).click()
def closed(page: Any) -> None:
    page.evaluate("() => { window.ordenApp.settings.open = false }")
@DRIVE.part(**kit.DESK)
def space(page) -> None:
    page.evaluate("async () => { for (const name of ['Work', 'Old']) await window.ordenApp.workspace.addSpace(name) }")
    write(page, {"Trip.md": "the mountains, and a lighthouse\n"})
    DRIVE.open_note(page, "Trip")
    put_away(page)
    listed(page, False, "once Old was put away")
    page.keyboard.press("Control+Space")
    page.locator(".picker .orden-row").first.wait_for()
    DRIVE.check(not page.locator(".picker .orden-row", has_text="Old").count(), "Ctrl+Space still offers Old")
    page.keyboard.press("Escape")
    page.locator(".picker").wait_for(state="detached")
    page.keyboard.press("Control+Shift+P")
    page.locator(".palette input").fill("space: ")
    page.locator(".palette [role=option]", has_text="Space: Work").wait_for()
    DRIVE.check(not page.locator(".palette [role=option]", has_text="Space: Old").count(), "the palette still offers Old")
    page.keyboard.press("Escape")
    in_settings(page, "Open")
    DRIVE.wait_for(page, "window.ordenApp.workspace.activeSpace?.name === 'Old'", "Old open from Settings")
    closed(page)
    row(page, "Trip.md").wait_for()
    page.locator("[data-strip] .tab", has_text="Trip").wait_for()
    go(DRIVE, page, "Work")
    listed(page, False, "once Old was left again")
    in_settings(page, "Unarchive")
    page.locator(f"{PUT_AWAY} .row").wait_for(state="detached")
    closed(page)
    listed(page, True, "once Old was taken back")
    go(DRIVE, page, "Old")
    row(page, "Trip.md").wait_for()
    put_away(page)
    in_settings(page, "Delete")
    page.get_by_role("dialog", name="Delete Old?").get_by_role("button", name="Delete").click()
    DRIVE.wait_for(page, "!window.ordenApp.workspace.spaces.some((one) => one.name === 'Old')", "Old deleted")
    closed(page)
    listed(page, False, "once Old was deleted")
raise SystemExit(DRIVE.play("what is archived leaves the lists, is never deleted with its folder, and comes back"))
