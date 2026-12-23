import json
from playwright.sync_api import Page
import harness
from harness import Drive
from kit import DESK
from tabs_kit import WS, front_is, holds, opened, tab, tabs_are, tree

NEEDS = ("tab-stops",)
DRIVE = Drive(__file__)
NOTES = ("Alder", "Birch", "Cedar", "Damson")
AT = "document.activeElement"
REGION = f"({AT}?.closest('[data-region]')?.dataset.region ?? ({AT}?.closest('[data-note-head]') ? 'editor' : ''))"
ON = f"({AT}?.getAttribute('aria-label') ?? {AT}?.textContent ?? '').trim()"
IN_NOTE = f"!!{AT}?.closest('.cm-content')"
PALETTE = "!!document.querySelector('.palette[role=dialog] input')"
SEARCH = "button[aria-label='Search notes and commands']"
AXE = harness.APP / "node_modules" / "axe-core" / "axe.min.js"
RULES = """
async () => (await window.axe.run(document, { resultTypes: ['violations'], runOnly: ['landmark-unique', 'aria-required-children',
  'aria-required-parent', 'aria-required-attr', 'aria-valid-attr-value', 'aria-allowed-role', 'aria-prohibited-attr', 'nested-interactive'],
})).violations.map((one) => `${one.id}: ${one.nodes.slice(0, 4).map((node) => node.target.join(' ')).join(', ')}`)
"""
def to_region(page: Page, region: str, key: str = "F6") -> None:
    for _ in range(12):
        if page.evaluate(f"() => {REGION}") == region:
            return
        page.keyboard.press(key)
        DRIVE.settled(page)
    raise SystemExit(f"{key} never reached {region}, it stands on {page.evaluate(f'() => {REGION} + {ON}')}")
def on(page: Page, starts: str, what: str) -> None:
    DRIVE.wait_for(page, f"{ON}.startsWith({json.dumps(starts)})", what, 5)
def row(page: Page, name: str) -> None:
    to_region(page, "list")
    page.keyboard.press("Home")
    for _ in range(14):
        DRIVE.settled(page)
        if page.evaluate(f"() => {ON}").startswith(name):
            return
        page.keyboard.press("ArrowDown")
    raise SystemExit(f"the arrows never reached the row {name}")
def by_menu(page: Page, label: str) -> None:
    page.keyboard.press("Shift+F10")
    page.locator("[role=menu] [role=menuitem]", has_text=label).first.wait_for()
    for _ in range(40):
        DRIVE.settled(page)
        if page.evaluate(f"() => ({AT}.closest('[role=menu]') ? {AT}.textContent : '').trim()").startswith(label):
            page.keyboard.press("Enter")
            return
        page.keyboard.press("ArrowDown")
    raise SystemExit(f"the arrows never reached {label} in the menu")
def delete(page: Page, name: str) -> None:
    row(page, name)
    by_menu(page, "Delete")
    page.locator(".toast .undo").wait_for()
    page.locator(f"aside .row[data-path$='/{name}.md']").wait_for(state="detached")
def back(page: Page, name: str) -> None:
    page.locator(f"aside .row[data-path$='/{name}.md']").wait_for()
@DRIVE.part(**DESK)
def regions_and_the_list(page: Page) -> None:
    DRIVE.seed(page, "# Ledger\n\nWhat the wind cost.\n", folder="Field notes")
    opened(DRIVE, page, *NOTES)
    tree(page)
    page.locator(".cm-content").first.click()
    seen = set()
    for _ in range(10):
        page.keyboard.press("F6")
        DRIVE.settled(page)
        seen.add(page.evaluate(f"() => {REGION}"))
    DRIVE.check({"list", "tabs", "editor", "foot"} <= seen, f"F6 walks only {sorted(seen)}")
    row(page, "Field notes")
    page.keyboard.press("ArrowRight")
    ledger = page.locator("aside .row[data-path$='/Ledger.md']")
    ledger.wait_for()
    page.keyboard.press("ArrowRight")
    on(page, "Ledger", "a step into the open folder")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("ArrowLeft")
    ledger.wait_for(state="detached")
    page.keyboard.type("bi")
    on(page, "Birch", "a name spelled in the list")
    page.keyboard.press("Enter")
    front_is(DRIVE, page, "Birch", "Enter on its row")
    DRIVE.waited(page, IN_NOTE, "Enter on a row to put the caret in the note")
    for chord, panel in (("O", "outline"), ("F", "search"), ("B", "links"), ("E", "tree")):
        page.keyboard.press(f"Control+Shift+{chord}")
        DRIVE.waited(
            page, f"{WS}.openOn({WS}.sideOf('{panel}')) === '{panel}'", f"Ctrl+Shift+{chord} to show the {panel}"
        )
@DRIVE.part(**DESK)
def a_deleted_row_and_its_undo(page: Page) -> None:
    opened(DRIVE, page, *NOTES[:3])
    DRIVE.seed(page, "# Damson\n\nWords.\n")
    tree(page)
    delete(page, "Damson")
    DRIVE.check(page.evaluate(f"() => {REGION}") == "list", "the keyboard went with the deleted row")
    said = page.locator("p.orden-said[role=status]").first.inner_text()
    DRIVE.check("Deleted" in said and "Undo" in said, f"a screen reader heard only {said!r}")
    for _ in range(30):
        page.keyboard.press("Tab")
        if page.evaluate(f"() => {ON} === 'Undo' || {IN_NOTE}"):
            break
    on(page, "Undo", "Tab to reach Undo before the note")
    page.keyboard.press("Enter")
    back(page, "Damson")
    DRIVE.check(page.evaluate(f"() => {AT} !== document.body"), "the keyboard went with the toast")
    delete(page, "Damson")
    page.locator(".cm-content").first.focus()
    page.keyboard.press("Shift+F6")
    on(page, "Undo", "Shift+F6 from the note to reach Undo")
    page.keyboard.press("Enter")
    back(page, "Damson")
    DRIVE.waited(page, IN_NOTE, "Undo to hand the keyboard back to the note")
@DRIVE.part(**DESK)
def the_strip(page: Page) -> None:
    opened(DRIVE, page, *NOTES)
    page.locator(tab("Cedar")).click()
    to_region(page, "tabs")
    page.keyboard.press("Delete")
    tabs_are(DRIVE, page, [["Alder", "Birch", "Damson"]], "Delete on the strip to close the tab in front")
    DRIVE.waited(page, f"{REGION} === 'tabs'", "the keyboard to stay on the strip after a close")
    page.keyboard.press("Enter")
    DRIVE.waited(page, IN_NOTE, "Enter on the tab in front to go into its note")
    page.keyboard.press("Control+Tab")
    page.keyboard.press("Control+w")
    DRIVE.wait_for(page, "document.querySelectorAll('[data-strip] .pick').length === 2", "Ctrl+W to close a tab")
@DRIVE.part(**DESK)
def the_notes_own_menu(page: Page) -> None:
    DRIVE.seed(page, "# Menu key\n\nfirst para here\n\nlast words here\n")
    DRIVE.open_note(page, "Menu key")
    page.locator(".cm-line", has_text="first para").click()
    by_menu(page, "Duplicate")
    DRIVE.wait_for(
        page, f"{WS}.active.note.latest.split('first para here').length === 3", "Duplicate of the caret's block"
    )
    DRIVE.check(
        page.evaluate(f"() => {WS}.active.note.latest.split('last words').length") == 2, "another block was duplicated"
    )
@DRIVE.part(**DESK)
def the_palette_and_the_spaces(page: Page) -> None:
    opened(DRIVE, page, "Plan")
    tree(page)
    page.locator(".cm-content").first.click()
    page.keyboard.press("Control+End")
    page.keyboard.type("orden")
    page.keyboard.press("Control+Shift+ArrowLeft")
    page.keyboard.press("Control+k")
    holds(DRIVE, page, "[orden]()", "Ctrl+K to link the chosen word")
    DRIVE.check(not page.evaluate(f"() => {PALETTE}"), "Ctrl+K on a chosen word opened the palette as well")
    page.keyboard.press("ArrowRight")
    for chord, away in (("Control+k", "Control+k"), ("Control+o", "Escape"), ("Control+Shift+p", "Escape")):
        page.keyboard.press(chord)
        DRIVE.wait_for(page, f"{PALETTE} && {AT}.matches('.palette input')", f"the palette on {chord}")
        value = page.locator(".palette input").input_value()
        DRIVE.check(value == (">" if chord.endswith("p") else ""), f"{chord} opened the palette on {value!r}")
        for _ in range(4):
            page.keyboard.press("Tab")
        DRIVE.check(page.evaluate(f"() => !!{AT}.closest('.palette')"), f"Tab left the palette opened by {chord}")
        page.keyboard.press(away)
        DRIVE.wait_for(page, f"!({PALETTE}) && {IN_NOTE}", f"the note to have the keyboard after {chord} and {away}")
    page.locator(f"aside {SEARCH}").click()
    DRIVE.wait_for(page, PALETTE, "the palette from the sidebar's Search")
    page.keyboard.press("Escape")
    DRIVE.wait_for(page, f"!({PALETTE})", "the palette gone")
    page.keyboard.press("Control+Space")
    page.locator("[data-spaces-open][role=menu]").wait_for()
    page.keyboard.press("Escape")
    page.locator("[data-spaces-open]").wait_for(state="detached")
    DRIVE.waited(page, IN_NOTE, "the note to have the keyboard after the spaces")
@DRIVE.part(**DESK)
def two_panes_and_what_a_screen_reader_hears(page: Page) -> None:
    opened(DRIVE, page, *NOTES)
    tree(page)
    DRIVE.inject(page, AXE)
    faults = {"the window": page.evaluate(RULES)}
    page.evaluate(f"() => {{ {WS}.movePanel('search', 'right'); {WS}.split('row') }}")
    divider = page.locator(".divider[role=separator][aria-label]")
    divider.focus()
    faults["two panes"] = page.evaluate(RULES)
    now = "Number(document.querySelector('.divider').getAttribute('aria-value{}'))".format
    was = page.evaluate(f"() => {now('now')}")
    page.keyboard.press("ArrowRight")
    DRIVE.waited(page, f"{now('now')} > {was}", "an arrow to move the divider")
    for key, end in (("Home", "min"), ("End", "max")):
        page.keyboard.press(key)
        DRIVE.waited(page, f"{now('now')} === {now(end)}", f"{key} to take the divider to its end")
    page.keyboard.press("Control+Comma")
    page.locator('[role="region"][aria-label="Settings"] nav').wait_for()
    faults["the settings"] = page.evaluate(RULES)
    for place, found in faults.items():
        DRIVE.check(not found, f"axe, {place}: {found}")
raise SystemExit(DRIVE.play("the keyboard reaches everything and is never lost"))
