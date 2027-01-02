from typing import Any
import kit
from harness import Drive, experimental_on
from tree_kit import SHEET, SPACES, about, choose, files, go, holds, menu, row, spaces, unfold, write

DRIVE = Drive(__file__)
NOTES = {
    "Plan.md": "the plan\n",
    "Keep.md": "Back to work.\n\nSee [[Plan]].\n",
    "Old/Notes.md": "old notes\n",
    "Old/2019/Taxes.md": "the receipts\n",
    "Old/2019/Trip.md": "the mountains, and a lighthouse\n",
}
KINDS = {
    "Plan.md": "the plan\n",
    "Keep.md": "stays\n",
    "Map.canvas": '{"nodes":[],"edges":[]}',
    "Book.pages": '{"nodes":[],"edges":[],"orden":{"version":1,"pages":[]}}',
    "Site.url": "[InternetShortcut]\nURL=https://example.com/\n",
    "Paper.pdf": "x",
    "Full/one.md": "one\n",
    "Full/two.md": "two\n",
    "Jobs/Hut.md": "---\nstatus: Doing\n---\nthe hut\n",
    "Jobs/Lift.md": "---\nstatus: Doing\n---\nthe lift\n",
    "Board.base": "filters: 'file.inFolder(\"Jobs\")'\nviews:\n  - type: kanban\n    name: Board\n    groupBy:\n      property: note.status\n      direction: ASC\n",
}
SHELF = {**{name: [name] for name in ("Plan.md", "Map.canvas", "Book.pages", "Site.url", "Paper.pdf")}, "Full": ["Full/one.md", "Full/two.md"]}
SHOWN = {name: name.split(".")[0] for name in SHELF}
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
def words(page: Any) -> list[str]:
    page.locator(".menu [role=menuitem]").first.wait_for()
    return [one.strip() for one in page.locator(".menu [role=menuitem] .orden-row-label").all_inner_texts()]
def ends(page: Any, opened: Any, want: list[str], where: str) -> list[str]:
    opened.click(button="right")
    said = words(page)
    DRIVE.check(said[-2:] == want and not {*want} & {*said[:-2]}, f"the menu {where} ends with {said}")
    return said
def undo(page: Any, start: list[str], what: str) -> None:
    page.locator(".toast", has_text="Deleted").locator(".undo").click()
    holds(DRIVE, page, start, f"{what}, then undone")
def shelf(page: Any, name: str) -> Any:
    return page.locator(".archive-head + ul .row").filter(has_text=name).first
def sure(page: Any, title: str) -> None:
    sheet = page.locator(f'{SHEET}[aria-label="{title}"]')
    sheet.wait_for()
    sheet.locator("button[type=submit]").click()
@DRIVE.part(**kit.DESK)
def deleted(page) -> None:
    write(page, KINDS)
    start = files(page)
    for name in SHELF:
        menu(page, name, "Archive")
        if name == "Full":
            sure(page, "Archive Full with 2 files?")
        row(page, name).wait_for(state="detached")
    page.locator(".archive-head").click()
    for name, going in SHELF.items():
        left = [one for one in start if one not in going]
        def by_menu(name: str = name) -> None:
            said = ends(page, shelf(page, SHOWN[name]), ["Unarchive", "Delete"], f"of {name} in the archive")
            DRIVE.check(said == ["Open", "Open in new tab", "Unarchive", "Delete"], f"the archive offers {said} for {name}")
            choose(page, "Delete")
        def by_key(name: str = name) -> None:
            shelf(page, SHOWN[name]).focus()
            page.keyboard.press("Delete")
        for how, act in (("its menu", by_menu), ("the Delete key", by_key)):
            act()
            if name == "Full":
                sure(page, "Delete Full with 2 files?")
            holds(DRIVE, page, left, f"{name} deleted by {how}")
            shelf(page, SHOWN[name]).wait_for(state="detached")
            undo(page, start, f"{name} deleted by {how}")
            shelf(page, SHOWN[name]).wait_for()
            DRIVE.check(not row(page, name).count(), f"{name} came back out of the archive")
    shelf(page, "Plan").focus()
    page.keyboard.press("Delete")
    holds(DRIVE, page, [one for one in start if one != "Plan.md"], "Plan deleted for good")
    page.evaluate("() => window.ordenApp.settings.show('trash')")
    page.locator('[role="region"][aria-label="Settings"]', has_text="Plan").wait_for()
@DRIVE.part(**kit.DESK)
def elsewhere(page) -> None:
    write(page, KINDS, "Jobs")
    start = files(page)
    left = [one for one in start if one != "Plan.md"]
    strip = page.locator("[data-strip] .tab:not(.leaving)", has_text="Plan")
    def back(what: str, archived: bool) -> None:
        holds(DRIVE, page, left, what)
        strip.wait_for(state="detached")
        undo(page, start, what)
        strip.wait_for()
        DRIVE.waited(page, f"window.ordenApp.workspace.archive.has(window.ordenApp.workspace.activeSpace.root + '/Plan.md') === {str(archived).lower()}", f"{what}, and as it was")
    DRIVE.open_note(page, "Plan")
    ends(page, strip, ["Archive", "Delete"], "of a tab")
    choose(page, "Delete")
    back("Plan deleted from its tab", False)
    menu(page, "Plan.md", "Archive")
    row(page, "Plan.md").wait_for(state="detached")
    page.locator(".archive-head").click()
    shelf(page, "Plan").click()
    ends(page, strip, ["Unarchive", "Delete"], "of an archived tab")
    choose(page, "Delete")
    back("Plan deleted from its archived tab", True)
    strip.click()
    more = page.locator('[data-note-head] button[aria-label="More"]')
    more.click()
    head = page.locator("[data-note-head] [role=menu] > [role=menuitem] .orden-row-label")
    head.last.wait_for()
    DRIVE.check(head.all_inner_texts()[-2:] == ["Unarchive", "Delete"], f"the menu of the note's head ends with {head.all_inner_texts()}")
    page.locator("[data-note-head] [role=menu] > hr + [role=menuitem]", has_text="Unarchive").wait_for()
    page.locator("[data-note-head] [role=menuitem]", has_text="Delete").click()
    back("Plan deleted from its head", True)
    page.evaluate("() => { const ws = window.ordenApp.workspace; ws.bookmarks.toggle(ws.bookmarks.forEntry({ path: `${ws.activeSpace.root}/Keep.md`, is_dir: false })) }")
    tile = page.locator('.tiles .tile[aria-label="Keep"]')
    ends(page, tile, ["Archive", "Delete"], "in Essentials")
    choose(page, "Delete")
    tile.wait_for(state="detached")
    undo(page, start, "Keep deleted from Essentials")
    tile.wait_for()
    page.evaluate("() => { const ws = window.ordenApp.workspace; for (const name of ['Hut', 'Lift']) ws.picked.toggle(`${ws.activeSpace.root}/Jobs/${name}.md`) }")
    ends(page, row(page, "Jobs/Lift.md"), ["Archive", "Delete 2 items"], "of two rows")
    page.keyboard.press("Escape")
    experimental_on(page)
    page.locator('[role=switch][aria-label="Databases"]').click()
    page.locator('[role=switch][aria-label="Databases"][aria-checked="true"]').wait_for()
    page.keyboard.press("Escape")
    page.evaluate("async () => (await window.ordenApp.tasks()).openBaseFile(`${window.ordenApp.workspace.activeSpace.root}/Board.base`, {}, 'Board')")
    card = page.locator("[data-card]", has_text="Hut")
    ends(page, card, ["Archive", "Delete"], "of a card on a board")
    choose(page, "Delete")
    holds(DRIVE, page, [one for one in start if one != "Jobs/Hut.md"], "Hut deleted from the board")
    undo(page, start, "Hut deleted from the board")
@DRIVE.part(**kit.PHONE)
def phone(page) -> None:
    write(page, KINDS)
    DRIVE.open_note(page, "Plan")
    page.locator("[data-phone-more]").tap()
    said = words(page)
    DRIVE.check(said[-1] == "Delete" and "Archive" in said, f"More on a phone ends with {said}")
    DRIVE.check(len(said) == len(set(said)), f"More on a phone says something twice: {said}")
    page.locator("[role=menu] hr + [role=menuitem]", has_text="Archive").wait_for()
def put_away(page: Any) -> None:
    about(page, "Old")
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
    page.keyboard.press("Control+Shift+S")
    page.locator(".picker .orden-row").first.wait_for()
    DRIVE.check(not page.locator(".picker .orden-row", has_text="Old").count(), "Ctrl+Shift+S still offers Old")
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
