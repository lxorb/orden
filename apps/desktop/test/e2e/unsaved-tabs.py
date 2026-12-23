import json
from playwright.sync_api import Page
from harness import Drive
from kit import DESK
from tabs_kit import WS, carry, file, front_is, spot, tab, tree

DRIVE = Drive(__file__)
PLACE = '[role="dialog"] form input'
SHEET = '[role="dialog"][aria-label^="Save changes to"]'
DOT = f"!!document.querySelector(`[data-tab=\"${{{WS}.activeTabId}}\"] .orden-unsaved`)"
def typed(page: Page, words: str) -> None:
    page.evaluate(f"() => {WS}.openBlank()")
    DRIVE.wait_for(
        page, f"{WS}.active?.path === null && document.activeElement?.closest('.cm-content')", "the caret in a new note"
    )
    page.keyboard.type(words)
    DRIVE.wait_for(page, f"{WS}.active.note.latest === {json.dumps(words)}", f"{words!r} in the new note")
    DRIVE.waited(page, DOT, f"the dot on the tab of {words!r}", 10)
def saved(page: Page, name: str, what: str) -> None:
    DRIVE.wait_for(page, f"{WS}.files.some((one) => one.path.endsWith('/{name}'))", what, 10)
def none(page: Page, name: str, what: str) -> None:
    DRIVE.check(
        not page.evaluate(f"() => {WS}.files.some((one) => one.name.startsWith('{name}'))"), f"{what} made {name} a file"
    )
@DRIVE.part(**DESK)
def saved_where_it_is_told(page: Page) -> None:
    DRIVE.seed(page, "# Trips\n\nWhere we went.\n")
    tree(page)
    typed(page, "Groceries\nmilk and bread")
    none(page, "Groceries", "typing")
    page.keyboard.press("Control+s")
    page.locator(PLACE).first.wait_for()
    DRIVE.check(page.locator(PLACE).first.input_value() == "Groceries", "the name offered is not the note's first line")
    page.locator('[role="dialog"] .where').click()
    page.keyboard.type("Trips")
    page.locator('[role="dialog"] .orden-row', has_text="Trips").first.wait_for()
    page.keyboard.press("Enter")
    page.keyboard.press("Enter")
    saved(page, "Trips/Groceries.md", "Ctrl+S and a folder to save the note there")
    DRIVE.waited(page, f"!({DOT})", "the dot gone once saved", 10)
    typed(page, "Dropped here")
    name = page.evaluate(f"() => {WS}.active.shown")
    rest = page.locator("[data-space-rest]").bounding_box()
    assert rest
    carry(page, spot(page, name), (rest["x"] + 60, rest["y"] + 40))
    saved(page, "Dropped here.md", "a tab dropped under the list to be saved")
    DRIVE.check("Dropped here" in file(page, "Dropped here.md"), "the dropped tab's words are not in its file")
@DRIVE.part(**DESK)
def asked_before_it_closes(page: Page) -> None:
    typed(page, "Scratch thought")
    page.keyboard.press("Control+w")
    page.locator(SHEET).wait_for()
    answers = [one.strip() for one in page.locator(f"{SHEET} button").all_inner_texts()]
    DRIVE.check(answers == ["Cancel", "Don\u2019t save", "Save"], f"the answers offered are {answers}")
    page.keyboard.press("Escape")
    page.locator(SHEET).wait_for(state="detached")
    front_is(DRIVE, page, "Scratch thought", "Escape at the question")
    page.locator(".cm-content:visible").first.click()
    page.keyboard.press("Control+w")
    page.locator(f"{SHEET} button", has_text="Don\u2019t save").click()
    DRIVE.wait_for(page, f"!{WS}.tabs.some((one) => one.shown.startsWith('Scratch'))", "the tab closed")
    none(page, "Scratch", "closing without saving")
    page.evaluate("() => window.ordenApp.settings.show('trash')")
    page.locator('[role="region"][aria-label="Settings"]', has_text="Scratch thought").wait_for()
    page.keyboard.press("Control+w")
    page.keyboard.press("Control+Shift+t")
    page.keyboard.press("Control+Shift+t")
    back = f"{WS}.tabs.some((one) => one.path === null && one.note?.latest === 'Scratch thought')"
    DRIVE.waited(page, back, "Ctrl+Shift+T to bring the words back", 10)
    typed(page, "Kept thought")
    page.keyboard.press("Control+w")
    page.locator(f"{SHEET} button", has_text="Save").last.click()
    page.locator(PLACE).first.wait_for()
    page.keyboard.press("Enter")
    saved(page, "Kept thought.md", "Save at the question")
    DRIVE.waited(page, f"!{WS}.tabs.some((one) => one.shown.startsWith('Kept'))", "its tab closed once saved", 10)
@DRIVE.part(**DESK)
def back_after_a_restart(page: Page) -> None:
    typed(page, "Not yet a file")
    name = page.evaluate(f"() => {WS}.active.shown")
    page.reload()
    DRIVE.ready(page)
    DRIVE.wait_for(
        page, f"{WS}.tabs.some((one) => one.path === null && one.note?.latest === 'Not yet a file')", "the unsaved note after a reload"
    )
    page.locator(tab(name)).first.click()
    DRIVE.waited(page, DOT, "its dot after a reload", 10)
    page.evaluate(f"async () => {WS}.createWebsite({WS}.activeSpace.root, 'Svelte.url')")
    DRIVE.wait_for(page, f"({WS}.active?.path ?? '').endsWith('Svelte.url')", "a saved web page")
    page.evaluate(f"() => {WS}.split('row')")
    once = f"{WS}.tabs.filter((one) => one.path?.endsWith('Svelte.url')).length === 1"
    DRIVE.waited(
        page, f"{once} && {WS}.tabs.some((one) => one.kind === 'web' && one.path === null)", "a split web page: its file once, and a copy", 10
    )
raise SystemExit(DRIVE.play("words with no file yet are never lost"))
