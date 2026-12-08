from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
PATIENCE = 10
OPEN = {
    "Alpha.md": "async () => { const ws = window.ordenApp.workspace; await ws.openEntry(ws.activeSpace.root + '/Alpha.md', {}) }",
    "Draft.md": "() => { window.ordenApp.workspace.openUnsaved('note', '# Draft\\n\\nwords') }",
    "New tab.url": "() => { const ws = window.ordenApp.workspace; ws.openWebsite(); ws.active.address = 'https://example.com/a' }",
    "Server.term": "() => { window.ordenApp.workspace.openUnsaved('terminal', JSON.stringify({ v: 1, machine: 'm1', session: 's1' }), 'Server') }",
    "Untitled.canvas": "() => window.ordenApp.workspace.newCanvas()",
}
SEED = """
async (kept) => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  if (ws.panel !== 'tree') ws.showPanel('tree')
  for (const name of ['Alpha', 'Beta', 'Gamma']) await ws.noteFrom(`# ${name}\\n\\nwords\\n`, root)
  await ws.noteFrom('# Deep\\n\\nwords\\n', root + '/Work')
  await ws.loadTree()
  for (const path of kept) ws.bookmarks.toggle({ kind: 'note', path, text: '' })
}
"""
KEPT = "window.ordenApp.workspace.bookmarks.list.map((one) => one.path)"
NEEDED = ("/carrying-", "/essentials.svelte-")
DRAWN = "document.querySelectorAll('.tiles .tile').length"
Spot = tuple[float, float]
def middle(page: Page, selector: str) -> Spot:
    one = page.locator(selector).first
    one.wait_for(state="visible", timeout=PATIENCE * 1000)
    box = one.bounding_box()
    assert box
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
def fresh(browser: Browser, kept: list[str]) -> Page:
    page = browser.new_context(viewport={"width": 1180, "height": 800}).new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    came: list[str] = []
    page.on("requestfinished", lambda one: came.append(one.url))
    DRIVE.open(page)
    page.evaluate(SEED, kept)
    page.locator("aside .row[data-path$='/Work']").first.wait_for(state="visible")
    wait_for(page, f"() => {DRAWN} === {len(kept)}", "the tiles", PATIENCE)
    for _ in range(PATIENCE * 10):
        if all(any(chunk in url for url in came) for chunk in NEEDED):
            break
        page.wait_for_timeout(100)
    else:
        wrong("what a drag needs was not fetched before any drag")
    page.wait_for_timeout(200)
    return page
def lift(page: Page, name: str) -> None:
    before = page.evaluate("() => window.ordenApp.workspace.activeTabId")
    page.evaluate(OPEN[name])
    wait_for(page, f"() => window.ordenApp.workspace.activeTabId !== {before!r}", f"the tab of {name}", PATIENCE)
    page.wait_for_timeout(400)
    x, y = middle(page, f"[data-tab='{page.evaluate('() => window.ordenApp.workspace.activeTabId')}']")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 10, y + 60, steps=8)
def drop(page: Page, at: Spot) -> None:
    page.mouse.move(*at, steps=12)
    page.wait_for_timeout(100)
    page.mouse.up()
def keeps(page: Page, want: list[str], what: str) -> None:
    check = f"() => JSON.stringify({KEPT}) === JSON.stringify({want!r}) && {DRAWN} === {len(want)}"
    if DRIVE.waited(page, check, f"{what}: {want}", PATIENCE):
        say(f"{what}: {want}")
    else:
        say(f"{what}: kept {page.evaluate(f'() => {KEPT}')}")
        DRIVE.shot(page, what.replace(" ", "-"))
def survives(page: Page, want: list[str], what: str) -> None:
    page.reload()
    wait_for(page, "() => !!window.ordenApp?.workspace?.activeSpace", "the app again")
    keeps(page, want, f"{what} after a reload")
def into_empty(browser: Browser, name: str) -> None:
    page = fresh(browser, [])
    lift(page, name)
    over = middle(page, ".tiles")
    page.mouse.move(*over, steps=12)
    page.wait_for_timeout(200)
    DRIVE.shot(page, f"over-empty-{name}")
    drop(page, over)
    keeps(page, [name], f"{name} into the empty Essentials")
    survives(page, [name], name)
    page.context.close()
def into_held(browser: Browser, name: str) -> None:
    page = fresh(browser, ["Beta.md", "Gamma.md"])
    lift(page, name)
    x, y = middle(page, ".tiles .tile[data-at='1']")
    drop(page, (x - 12, y))
    keeps(page, ["Beta.md", name, "Gamma.md"], f"{name} between two tiles")
    survives(page, ["Beta.md", name, "Gamma.md"], name)
    page.context.close()
def through_list(browser: Browser) -> None:
    page = fresh(browser, [])
    lift(page, "Alpha.md")
    page.mouse.move(*middle(page, "aside .row[data-path$='/Gamma.md']"), steps=12)
    drop(page, middle(page, ".tiles"))
    keeps(page, ["Alpha.md"], "a saved tab up through the list")
    page.context.close()
    page = fresh(browser, [])
    lift(page, "Draft.md")
    page.mouse.move(*middle(page, "aside .row[data-path$='/Gamma.md']"), steps=12)
    drop(page, middle(page, "aside .row[data-path$='/Work']"))
    saved = "() => window.ordenApp.workspace.files.some((one) => one.path.endsWith('/Work/Draft.md'))"
    if DRIVE.waited(page, saved, "an unsaved tab saved in the first folder of the list", PATIENCE):
        say("an unsaved tab up through the list is saved in its first folder")
    keeps(page, [], "nothing kept by a drop on the first folder")
    page.context.close()
def tiles_move(browser: Browser) -> None:
    page = fresh(browser, ["Alpha.md", "Beta.md", "Gamma.md"])
    x, y = middle(page, ".tiles .tile[data-at='0']")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 8, y, steps=3)
    x, y = middle(page, ".tiles .tile[data-at='2']")
    drop(page, (x + 12, y))
    keeps(page, ["Beta.md", "Gamma.md", "Alpha.md"], "the first tile after the last")
    survives(page, ["Beta.md", "Gamma.md", "Alpha.md"], "the new order")
    page.locator(".tiles .tile[data-at='0']").drag_to(page.locator("[data-strip]").first)
    in_strip = "() => window.ordenApp.workspace.tabs.some((one) => one.essential === null && one.path?.endsWith('/Beta.md'))"
    DRIVE.waited(page, in_strip, "a tile dragged to the tab bar as a tab", PATIENCE)
    page.locator(".tiles .tile[data-at='0']").drag_to(page.locator("aside .row[data-path$='/Work']").first)
    keeps(page, ["Gamma.md", "Alpha.md"], "a tile dragged back out to the list")
    survives(page, ["Gamma.md", "Alpha.md"], "what is left")
    page.context.close()
def drive(browser: Browser) -> None:
    for name in OPEN:
        into_empty(browser, name)
        into_held(browser, name)
    through_list(browser)
    tiles_move(browser)
raise SystemExit(DRIVE.run(drive, "every kind of tab dragged into the Essentials, empty or not, and tiles moved and taken out"))
