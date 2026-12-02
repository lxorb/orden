import json
import time
from playwright.sync_api import Browser, Page
import harness
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
LONG = "# Long\n\n" + "\n\n".join(f"Line {n} of the long note." for n in range(1, 120)) + "\n"
BOARD = {
    "nodes": [{"id": "a", "type": "text", "text": "A card", "x": -100, "y": -50, "width": 200, "height": 100}],
    "edges": [],
}
STATE = """
(path) => {
  const ws = window.ordenApp.workspace
  const tab = ws.tabs.find((one) => one.path === path)
  const host = tab && document.querySelector(`[data-kept="${tab.id}"]`)
  const scroller = host?.querySelector('.cm-scroller') ?? null
  const content = host?.querySelector('.cm-content') ?? null
  const menu = document.querySelector('[data-note-head] [role=menu]')
  const rows = menu ? [...menu.querySelectorAll(':scope > [role=menuitem], :scope > .sub > [role=menuitem]')] : []
  return {
    tab: tab?.id ?? null,
    tabs: ws.tabs.map((one) => one.id),
    active: ws.active?.id ?? null,
    locked: ws.itemMeta.valueOf(path, 'locked'),
    editable: content ? content.getAttribute('contenteditable') : null,
    top: scroller ? Math.round(scroller.scrollTop) : null,
    inside: !!content && content.contains(document.activeElement),
    menu: !!menu,
    rows: rows.map((one) => one.textContent.trim()),
    height: menu ? Math.round(menu.getBoundingClientRect().height) : null,
  }
}
"""
ON = ["chrome"]
def check(what: str, held: bool) -> None:
    what = f"{ON[0]} {what}"
    if held:
        say(f"ok   {what}")
    else:
        wrong(what)
def state(page: Page, path: str) -> dict:
    return page.evaluate(STATE, path)
def opened(page: Page) -> None:
    page.click('[data-note-head] button[aria-label="More"]')
    wait_for(page, "!!document.querySelector('[data-note-head] [role=menu]')", "the note menu")
    page.wait_for_timeout(300)
def turn(page: Page, path: str, was: dict, label: str, locked: bool, tag: str, editor: bool) -> dict:
    before = state(page, path)
    page.get_by_role("menuitem", name=label, exact=True).click()
    page.wait_for_timeout(700)
    now = state(page, path)
    other = "Unlock page" if locked else "Lock page"
    what = f"[{tag}] {label}"
    say(f"{what}: {now}")
    check(f"{what}: the menu stays open", now["menu"])
    check(f"{what}: the row now says {other} in the same place", before["rows"].index(label) == now["rows"].index(other) if label in before["rows"] and other in now["rows"] else False)
    check(f"{what}: no row came or went", len(now["rows"]) == len(before["rows"]))
    check(f"{what}: the menu keeps its height ({before['height']} -> {now['height']})", now["height"] == before["height"])
    check(f"{what}: the page is {'locked' if locked else 'unlocked'}", (now["locked"] == "true") == locked)
    check(f"{what}: the tab stays open and in front", now["tab"] == was["tab"] and now["active"] == was["tab"])
    check(f"{what}: no tab came or went", now["tabs"] == was["tabs"])
    if editor:
        check(f"{what}: the editor is {'read-only' if locked else 'writable'}", now["editable"] == ("false" if locked else "true"))
        check(f"{what}: the scroll stays ({was['top']} -> {now['top']})", now["top"] is not None and abs(now["top"] - was["top"]) <= 2)
    return now
def both(page: Page, path: str, tag: str, editor: bool) -> None:
    was = state(page, path)
    say(f"[{tag}] before: {was}")
    opened(page)
    turn(page, path, was, "Lock page", True, tag, editor)
    shot(page, f"{ON[0]}-{tag.replace(' ', '-')}-locked")
    turn(page, path, was, "Unlock page", False, tag, editor)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    now = state(page, path)
    check(f"[{tag}] Escape closes the menu", not now["menu"])
    if editor and was["inside"]:
        check(f"[{tag}] and the caret is back in the note", now["inside"])
def note(page: Page, path: str, tag: str) -> None:
    page.evaluate("(path) => window.ordenApp.workspace.openEntry(path, { activate: true })", path)
    wait_for(page, f"window.ordenApp.workspace.active?.path === {json.dumps(path)} && document.querySelector('[data-region=editor] .cm-content')", f"the {tag} note")
    page.wait_for_timeout(600)
    page.evaluate("() => { const s = document.querySelector('[data-region=editor] .cm-scroller'); if (s) s.scrollTop = 300 }")
    page.wait_for_timeout(300)
    page.locator("[data-region=editor] .cm-line").first.click()
    page.wait_for_timeout(300)
    check(f"[{tag}] the editor holds the caret before", state(page, path)["inside"])
    both(page, path, tag, True)
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820})
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    made = page.evaluate(
        "async ([texts, root]) => { const ws = window.ordenApp.workspace; const out = [];"
        " for (const text of texts) out.push(await ws.noteFrom(text, root)); await ws.loadTree(); return out }",
        [[LONG, ""], root],
    )
    note(page, made[0], "long")
    note(page, made[1], "empty")
    board = f"{root}/Board.canvas"
    page.evaluate(
        "async ([path, text]) => { const ws = window.ordenApp.workspace;"
        " await window.ordenApp.tasks().then((t) => t.writeFile(path, text));"
        " await ws.loadTree(); await ws.openEntry(path, { activate: true }) }",
        [board, json.dumps(BOARD)],
    )
    wait_for(page, "[...document.querySelectorAll('.canvas .node')].some((one) => one.getClientRects().length > 0)", "the card")
    page.wait_for_timeout(600)
    both(page, board, "canvas", False)
    page.context.close()
def synced(browser: Browser, token: str) -> None:
    context = browser.new_context(viewport={"width": 1280, "height": 820})
    context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"[synced] page error: {error}"))
    page.goto(harness.worker_origin(), wait_until="domcontentloaded")
    until = time.monotonic() + 60
    while time.monotonic() < until and not page.evaluate("() => !!window.ordenApp?.workspace?.spaces?.some((s) => s.name === 'Home')"):
        page.wait_for_timeout(250)
    root = page.evaluate(
        "async () => { const ws = window.ordenApp.workspace; const s = ws.spaces.find((o) => o.name === 'Home');"
        " if (ws.activeSpace?.id !== s.id) await ws.showSpace(s.id); await ws.loadTree(); return s.root.replace(/\\/+$/, '') }"
    )
    wait_for(page, f"window.ordenApp.workspace.notes.some((one) => one.path === {json.dumps(root + '/Long.md')})", "[synced] the long note")
    note(page, f"{root}/Long.md", "synced")
    context.close()
def main() -> int:
    worker = harness.Worker(DRIVE)
    with DRIVE.session(playwright=True) as play:
        worker.start()
        token = worker.account("lock@example.com")
        space = worker.request("/v1/spaces", token=token, body={"name": "Home"})["space"]["id"]
        worker.request(f"/v1/spaces/{space}/notes", token=token, body={"path": "Long.md", "content": LONG})
        for engine in ("chrome", "webkit"):
            ON[0] = engine
            browser = DRIVE.browser(play) if engine == "chrome" else harness.answering(play.webkit.launch())
            drive(browser)
            if engine == "chrome":
                synced(browser, token)
            browser.close()
    return DRIVE.verdict("Lock page and Unlock page turn their row in the open menu and leave the page where it was")
raise SystemExit(main())
