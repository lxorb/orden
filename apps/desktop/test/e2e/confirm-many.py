import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
PATIENCE = 20
SEED = """
async () => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root.replace(/\\/$/, '')
  if (ws.panel !== 'tree') ws.showPanel('tree')
  for (const name of ['Alder', 'Birch', 'Cedar']) await ws.noteFrom(`# ${name}\\n\\na tree\\n`, root)
  await ws.noteFrom('# Goal\\n\\nthe goal\\n', root + '/Work')
  await ws.noteFrom('# Ideas\\n\\nsome ideas\\n', root + '/Work')
  await ws.loadTree()
  return root
}
"""
FILES = """
() => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root.replace(/\\/$/, '')
  return ws.files.map((one) => one.path.slice(root.length + 1)).filter((one) => /Alder|Birch|Cedar|Goal|Ideas/.test(one)).sort()
}
"""
START = ["Alder.md", "Birch.md", "Cedar.md", "Work/Goal.md", "Work/Ideas.md"]
DELETED = ["Cedar.md", "Work/Goal.md", "Work/Ideas.md"]
MOVED = ["Cedar.md", "Work/Alder.md", "Work/Birch.md", "Work/Goal.md", "Work/Ideas.md"]
ASKED = "document.querySelector('.sheet[role=dialog]')"
def files(page: Page) -> list[str]:
    return page.evaluate(FILES)
def until(page: Page, want: list[str], what: str) -> None:
    said = json.dumps(json.dumps(want, separators=(",", ":")))
    if not DRIVE.waited(page, f"JSON.stringify(({FILES})()) === {said}", what, PATIENCE):
        wrong(f"{what}: the space holds {files(page)}, not {want}")
    else:
        say(f"ok   {what}")
def row(page: Page, at: str):
    return page.locator(f"aside .row[data-path$='/{at}']").first
def pick(page: Page) -> None:
    page.evaluate(
        """() => {
          const ws = window.ordenApp.workspace
          const at = (name) => ws.files.find((one) => one.path.endsWith('/' + name)).path
          ws.select(at('Alder.md'))
          ws.toggleSelect(at('Birch.md'))
        }"""
    )
def asked(page: Page, title: str, danger: bool = False) -> None:
    sheet = page.locator(f'.sheet[role=dialog][aria-label="{title}"]')
    sheet.wait_for(state="visible", timeout=PATIENCE * 1000)
    confirm = sheet.locator("button[type=submit]")
    if page.evaluate("() => document.activeElement?.getAttribute('type')") != "submit":
        wrong(f"{title} does not start on its confirm button")
    if ("is-danger" in (confirm.get_attribute("class") or "")) != danger:
        wrong(f"{title} has the wrong colour of button")
    if page.locator(".sheet[role=dialog]").count() != 1:
        wrong(f"{title} is not the only question")
def closed(page: Page) -> None:
    wait_for(page, f"!{ASKED}", "the question to close", PATIENCE)
def undone(page: Page, what: str) -> None:
    page.evaluate("async () => { await window.ordenApp.workspace.undoFileAction() }")
    until(page, START, f"{what}, undone")
def drag(page: Page) -> None:
    DRIVE.settled(page)
    page.wait_for_timeout(800)
    pick(page)
    start, end = row(page, "Alder.md").bounding_box(), row(page, "Work").bounding_box()
    if not start or not end:
        raise SystemExit("the rows are not on screen")
    page.mouse.move(start["x"] + 40, start["y"] + start["height"] / 2)
    page.mouse.down()
    page.mouse.move(start["x"] + 50, start["y"] + start["height"] / 2 + 4, steps=4)
    for _ in range(3):
        page.mouse.move(end["x"] + 40, end["y"] + end["height"] / 2, steps=8)
        page.wait_for_timeout(80)
    page.mouse.up()
def menu(page: Page, label: str, at: str = "Alder.md") -> None:
    wait_for(page, "!document.querySelector('.menu .orden-row')", "the menu before to be gone", PATIENCE)
    row(page, at).click(button="right")
    want = page.locator(".menu .orden-row", has_text=label).first
    try:
        want.wait_for(state="visible", timeout=10_000)
    except Exception:
        rows = page.evaluate("() => [...document.querySelectorAll('.menu .orden-row')].map((one) => one.textContent.trim())")
        picked = page.evaluate("() => window.ordenApp.workspace.selection")
        DRIVE.shot(page, f"no-{label.replace(' ', '-').lower()}")
        raise SystemExit(f"the menu of {at} has no {label!r}: it holds {rows}, with {picked} picked") from None
    want.click()
def opened(browser: Browser, scheme: str) -> Page:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 760}, color_scheme=scheme)
    DRIVE.open(page)
    page.evaluate(SEED)
    until(page, START, "the seeded space")
    row(page, "Alder.md").wait_for(state="visible", timeout=PATIENCE * 1000)
    return page
def by_drag(page: Page) -> None:
    space = page.evaluate("() => window.ordenApp.workspace.activeSpace.name")
    title = f"Move 2 files from {space} to Work?"
    drag(page)
    asked(page, title)
    until(page, START, "dragged, nothing moved while asked")
    page.wait_for_timeout(600)
    DRIVE.shot(page, "confirm-move-light")
    page.keyboard.press("Escape")
    closed(page)
    until(page, START, "dragged and cancelled with Escape")
    drag(page)
    asked(page, title)
    page.keyboard.press("Enter")
    until(page, MOVED, "dragged and confirmed with Enter")
    undone(page, "dragged and confirmed")
def by_key(page: Page) -> None:
    pick(page)
    row(page, "Birch.md").focus()
    page.keyboard.press("Delete")
    asked(page, "Delete 2 files?", danger=True)
    page.wait_for_timeout(600)
    DRIVE.shot(page, "confirm-delete-light")
    page.locator(".sheet[role=dialog] button", has_text="Cancel").click()
    closed(page)
    until(page, START, "deleted by key and cancelled")
    row(page, "Birch.md").focus()
    page.keyboard.press("Delete")
    asked(page, "Delete 2 files?", danger=True)
    page.keyboard.press("Enter")
    until(page, DELETED, "deleted by key and confirmed")
    wait_for(page, "window.ordenApp.workspace.undone.last?.kind === 'many'", "one step to undo", PATIENCE)
    page.keyboard.press("Control+z")
    until(page, START, "deleted by key, undone with Ctrl+Z in the list")
    page.evaluate("() => window.ordenApp.workspace.clearSelection()")
    row(page, "Work").click(button="right")
    page.locator(".menu .orden-row", has_text="Delete").first.click()
    asked(page, "Delete Work with 2 files?", danger=True)
    page.keyboard.press("Escape")
    closed(page)
    until(page, START, "a folder of two kept")
def by_menu(page: Page) -> None:
    pick(page)
    menu(page, "Delete 2 items")
    asked(page, "Delete 2 files?", danger=True)
    page.locator(".sheet[role=dialog] input[type=checkbox]").check()
    page.locator(".sheet[role=dialog] button[type=submit]").click()
    until(page, DELETED, "deleted by menu, with Don't ask again")
    undone(page, "deleted by menu")
    pick(page)
    menu(page, "Delete 2 items")
    until(page, DELETED, "deleted by menu, not asked again")
    if page.evaluate(f"() => !!{ASKED}"):
        wrong("a ticked question came up again")
    undone(page, "deleted unasked")
    drag(page)
    page.wait_for_timeout(600)
    DRIVE.shot(page, "confirm-move-again")
    say(f"picked {page.evaluate('() => window.ordenApp.workspace.selection')}, holding {files(page)}")
    page.locator(".sheet[role=dialog]").wait_for(state="visible", timeout=PATIENCE * 1000)
    page.keyboard.press("Escape")
    closed(page)
    say("ok   a move is still asked about")
    page.evaluate("() => { const { settings } = window.ordenApp; settings.section = 'general'; settings.open = true }")
    switch = page.locator('[role=switch][aria-label="Ask before deleting"]')
    switch.wait_for(state="visible", timeout=PATIENCE * 1000)
    switch.scroll_into_view_if_needed()
    if switch.get_attribute("aria-checked") != "false":
        wrong("Settings does not show deleting as not asked about")
    page.wait_for_timeout(600)
    DRIVE.shot(page, "confirm-settings-light")
    switch.click()
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    page.wait_for_timeout(400)
    pick(page)
    menu(page, "Delete 2 items")
    asked(page, "Delete 2 files?", danger=True)
    page.keyboard.press("Escape")
    closed(page)
    menu(page, "Delete", "Cedar.md")
    until(page, [one for one in START if one != "Cedar.md"], "one file deleted without a question")
    if page.evaluate(f"() => !!{ASKED}"):
        DRIVE.shot(page, "one-file-asked")
        wrong(f"one file was asked about: {page.locator('.sheet[role=dialog]').first.get_attribute('aria-label')}")
def phone(browser: Browser, scheme: str) -> None:
    context = browser.new_context(
        viewport={"width": 390, "height": 844},
        user_agent="Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
        has_touch=True,
        is_mobile=True,
        color_scheme=scheme,
    )
    page = context.new_page()
    DRIVE.open(page)
    page.evaluate(SEED)
    until(page, START, f"the phone's space, {scheme}")
    pick(page)
    page.evaluate(
        """() => {
          const ws = window.ordenApp.workspace
          void ws.removeMany([...ws.selection])
        }"""
    )
    sheet = page.locator('.sheet[role=dialog][aria-label="Delete 2 files?"]')
    sheet.wait_for(state="visible", timeout=PATIENCE * 1000)
    page.wait_for_timeout(400)
    page.wait_for_timeout(600)
    DRIVE.shot(page, f"confirm-delete-phone-{scheme}")
    sheet.locator("button[type=submit]").tap()
    until(page, DELETED, f"deleted on a phone, {scheme}")
    context.close()
def drive(browser: Browser) -> None:
    page = opened(browser, "light")
    by_drag(page)
    by_key(page)
    by_menu(page)
    page.context.close()
    dark = opened(browser, "dark")
    pick(dark)
    row(dark, "Birch.md").focus()
    dark.keyboard.press("Delete")
    asked(dark, "Delete 2 files?", danger=True)
    dark.wait_for_timeout(600)
    DRIVE.shot(dark, "confirm-delete-dark")
    dark.keyboard.press("Escape")
    closed(dark)
    drag(dark)
    dark.locator(".sheet[role=dialog]").wait_for(state="visible", timeout=PATIENCE * 1000)
    dark.wait_for_timeout(600)
    DRIVE.shot(dark, "confirm-move-dark")
    dark.keyboard.press("Escape")
    closed(dark)
    dark.evaluate("() => { const { settings } = window.ordenApp; settings.section = 'general'; settings.open = true }")
    switch = dark.locator('[role=switch][aria-label="Ask before deleting"]')
    switch.wait_for(state="visible", timeout=PATIENCE * 1000)
    switch.scroll_into_view_if_needed()
    dark.wait_for_timeout(600)
    DRIVE.shot(dark, "confirm-settings-dark")
    dark.context.close()
    phone(browser, "light")
    phone(browser, "dark")
raise SystemExit(DRIVE.run(drive, "more than one file at once is asked about, by drag, key and menu"))
