from playwright.sync_api import Browser, Page, Route
import harness
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
UP = "!!document.querySelector('.palette input')"
WHERE = """
() => {
  const at = document.activeElement
  if (at?.closest('.cm-content')) return 'note'
  if (at?.closest('.palette')) return 'palette'
  return at?.tagName ?? null
}
"""
def shift_twice(page: Page) -> None:
    for _ in range(2):
        page.keyboard.down("Shift")
        page.keyboard.up("Shift")
        page.wait_for_timeout(60)
def linked(page: Page) -> None:
    text = "() => window.ordenApp.workspace.active.doc"
    page.keyboard.press("Control+End")
    page.keyboard.type("orden")
    page.keyboard.press("Control+Shift+ArrowLeft")
    page.keyboard.press("Control+k")
    wait_for(page, f"({text})().includes('[orden]()')", "Ctrl+K to link the chosen word")
    if page.evaluate(f"() => {UP}"):
        wrong("Ctrl+K on a chosen word opened the palette as well")
    page.keyboard.press("Control+z")
    shift_twice(page)
    page.wait_for_timeout(300)
    if page.evaluate(f"() => {UP}"):
        wrong("Shift twice still opens the palette")
    page.keyboard.press("ArrowRight")
def toggling(page: Page, scheme: str) -> None:
    page.emulate_media(color_scheme=scheme)
    DRIVE.seed(page, "# Plan\n\nWhat we are doing.\n")
    DRIVE.open_note(page, "Plan")
    page.locator(".cm-content").first.click()
    wait_for(page, f"({WHERE})() === 'note'", f"[{scheme}] the keyboard in the note")
    linked(page)
    page.keyboard.press("Control+k")
    wait_for(page, UP, f"[{scheme}] the palette on Ctrl+K")
    if page.evaluate(WHERE) != "palette":
        wrong(f"[{scheme}] the palette's field did not take the keyboard")
    page.keyboard.type("deselect all")
    page.wait_for_timeout(200)
    hint = page.evaluate(
        "() => [...([...document.querySelectorAll('.palette .orden-row')].find((one) => one.textContent.includes('Deselect all tabs'))?.querySelectorAll('kbd') ?? [])].map((one) => one.textContent).join('+') || null"
    )
    say(f"[{scheme}] the Deselect all tabs row wears {hint!r}")
    key = "Ctrl+Shift+D"
    if hint != key:
        wrong(f"[{scheme}] the Deselect all tabs row wears {hint!r}, not its key {key!r}")
    DRIVE.shot(page, f"{scheme}-01-open")
    page.keyboard.press("Control+k")
    wait_for(page, f"!({UP})", f"[{scheme}] the palette gone on Ctrl+K again")
    page.wait_for_timeout(250)
    where = page.evaluate(WHERE)
    say(f"[{scheme}] put away; the keyboard is in the {where}")
    if where != "note":
        wrong(f"[{scheme}] the keyboard went to {where}, not back to the note")
    DRIVE.shot(page, f"{scheme}-02-closed")
    page.keyboard.press("Control+k")
    wait_for(page, UP, f"[{scheme}] the palette again")
    typed = page.evaluate("() => document.querySelector('.palette input').value")
    if typed:
        wrong(f"[{scheme}] the palette came back on {typed!r}, not an empty field")
    page.keyboard.press("Escape")
    wait_for(page, f"!({UP})", f"[{scheme}] Escape to close it")
EDGES = """
() => {
  const side = document.querySelector('aside[data-sidebar]:not(.right)')
  const edges = (one, words) => {
    const box = one.getBoundingClientRect()
    const mark = one.querySelector('svg').getBoundingClientRect()
    const said = document.createRange()
    said.selectNodeContents(words)
    return { left: box.left, right: box.right, height: box.height, mark: mark.left, icon: mark.width, words: said.getBoundingClientRect().left }
  }
  const search = side.querySelector('.find button.orden-field')
  const row = side.querySelector('.row')
  return [edges(search, [...search.childNodes].find((one) => one.textContent.trim())), edges(row, row.querySelector('.orden-row-label'))]
}
"""
SEARCH = "button[aria-label='Search notes and commands']"
def in_line(page: Page, at: str) -> None:
    search, row = page.evaluate(EDGES)
    say(f"[{at}] Search {search}, a row {row}")
    off = {key: search[key] - row[key] for key in row if abs(search[key] - row[key]) > 0.1}
    if off:
        wrong(f"[{at}] Search is out of line with the rows under it: {off}")
def pressing(page: Page, scheme: str, where: str) -> None:
    page.locator(".cm-content").first.click()
    page.locator(f"{where} {SEARCH}").click()
    wait_for(page, UP, f"[{scheme}] the palette on Search in {where}")
    if page.evaluate(WHERE) != "palette":
        wrong(f"[{scheme}] the palette's field did not take the keyboard from Search in {where}")
    DRIVE.shot(page, f"{scheme}-03-{where}")
    page.keyboard.press("Control+k")
    wait_for(page, f"!({UP})", f"[{scheme}] what Search in {where} opened gone on Ctrl+K")
    wait_for(page, f"({WHERE})() === 'note'", f"[{scheme}] the keyboard back in the note after Search in {where}")
def searching(page: Page, scheme: str) -> None:
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    wait_for(page, "!document.querySelector('.column.shut:not(.right), .column.moving')", f"[{scheme}] the sidebar open")
    in_line(page, scheme)
    pressing(page, scheme, "aside")
    if page.locator(f"header {SEARCH}").count():
        wrong(f"[{scheme}] the title bar has a second Search while the sidebar shows one")
    page.locator("aside [role=separator]").first.focus()
    page.keyboard.press("Home")
    wait_for(page, "document.querySelector('aside [role=separator]').getAttribute('aria-valuenow') === document.querySelector('aside [role=separator]').getAttribute('aria-valuemin')", f"[{scheme}] the narrowest sidebar")
    in_line(page, f"{scheme} narrowest")
    page.evaluate("() => window.ordenApp.workspace.toggleSidebar('left')")
    pressing(page, scheme, "header")
def before_it_loads(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 800})
    owed: list[Route] = []
    page.context.route("**/assets/Palette-*.js", owed.append)
    DRIVE.open(page)
    DRIVE.seed(page, "# Plan\n\nWhat we are doing.\n")
    DRIVE.open_note(page, "Plan")
    page.locator(".cm-content").first.click()
    wait_for(page, f"({WHERE})() === 'note'", "the keyboard in the note")
    note = "() => window.ordenApp.workspace.active.doc"
    before = page.evaluate(note)
    page.keyboard.press("Control+k")
    page.keyboard.type("deselect")
    if page.evaluate(f"() => {UP}"):
        wrong("the palette was there before its code")
    for route in owed:
        route.continue_()
    wait_for(page, "document.querySelector('.palette input')?.value === 'deselect'", "what was typed before the palette was there in its field")
    page.keyboard.type(" all")
    wait_for(page, "document.querySelector('.palette input')?.value === 'deselect all'", "the rest typed after it")
    page.keyboard.press("Escape")
    wait_for(page, f"({WHERE})() === 'note'", "the keyboard back in the note")
    after = page.evaluate(note)
    if after != before:
        wrong(f"typing for the palette changed the note to {after!r}")
    page.context.close()
def drive(browser: Browser) -> None:
    before_it_loads(browser)
    for scheme in ("light", "dark"):
        page = DRIVE.page(browser, viewport={"width": 1180, "height": 800})
        DRIVE.open(page)
        toggling(page, scheme)
        searching(page, scheme)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "Ctrl+K and Search open the palette, Ctrl+K puts it away and links chosen words, what is typed before it has loaded goes into it, and Shift twice does nothing"))
