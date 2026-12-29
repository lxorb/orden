import json
import re
import time
from collections.abc import Iterator
from typing import Any
import kit
from harness import Drive

SETTINGS = '[role="region"][aria-label="Settings"]'
PALETTE = ".palette"
THEMES = '[role="dialog"][aria-label="Themes"]'
SESSION = "try { localStorage.setItem('orden:session', 'stand-in') } catch {}"
STILL = """
(quiet) => new Promise((done) => {
  const end = performance.now() + 4000
  let last = performance.now()
  const watch = new MutationObserver(() => (last = performance.now()))
  watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  const moving = () => document.getAnimations().some(
    (one) => one.playState === 'running' && Number.isFinite(one.effect?.getComputedTiming().endTime),
  )
  const look = () => {
    const now = performance.now()
    if (now < end && (now - last < quiet || moving())) return void setTimeout(look, 20)
    watch.disconnect()
    requestAnimationFrame(() => requestAnimationFrame(() => done()))
  }
  look()
})
"""
NOTES = (
    "# Plan\n\nWe meet at noon on Friday, at the old station.\n\n- [ ] Book the room\n- [ ] Write to everybody\n\n## Way there\n\nSee [[Reading list]].\n",
    "# A note with a name long enough to be cut somewhere in a narrow list\n\nWords.\n",
    "# Reading list\n\nA paper about ink.\n",
)
PANES = (
    "account", "sync", "space", "general", "editor", "kinds", "shortcuts", "appearance",
    "ai", "experimental", "trash", "archived", "import",
)
HOLD = """
(path) => {
  const side = (device, text) => ({ device, at: Date.now() - 3600000, excerpt: { text, marks: [] } })
  window.__held = window.ordenApp.sync2.connectFake([{
    id: 'held', path, name: 'Plan.md',
    mine: side('Laptop', 'We meet at noon on Friday, at the old station.'),
    theirs: side('Pixel 9', 'We meet at one on Saturday, at the new station by the river.'),
  }])
}
"""
ASKED = """
() => void window.ordenApp.prompt.chooseTicking('app', {
  title: 'Ctrl+N in a terminal',
  options: [{ id: 'shell', label: 'Terminal' }, { id: 'app', label: 'Scratchpad', primary: true }],
  tick: 'Always ask',
})
"""
NOTICES = """
async () => {
  const ws = window.ordenApp.workspace
  const made = await ws.noteFrom('# Soon gone\\n', ws.activeSpace.root)
  await ws.loadTree()
  await ws.remove(made, false)
  window.ordenApp.updates.ready = '9.9.9'
  dispatchEvent(Object.assign(new Event('vite:preloadError', { cancelable: true }), {
    payload: new TypeError('Failed to fetch dynamically imported module: /assets/Gone-0.js'),
  }))
}
"""
LAYERS = (
    ("theme picker", "Switch theme", THEMES),
    ("question", "Convert syntax", '[role="dialog"]:has(form)'),
    ("quick question", "Quick question", '[role="dialog"][aria-label="Quick question"]'),
    ("feedback", "Send feedback", '[role="dialog"][aria-label="Send feedback"]'),
    ("import", "Import files", '[role="dialog"][aria-label="Import files"]'),
    ("export", "Export…", '[role="dialog"]:has(.tile[data-format])'),
    ("icons", "(path) => window.ordenApp.iconChoice.file(path)", '[role="dialog"][aria-label="Choose an icon"]'),
    ("tick question", ASKED, '[role="dialog"]:has(.tick)'),
    ("sync question", HOLD, '[role="dialog"][aria-label="Plan.md"]'),
)
SIGN_IN = ("sign in", "() => (window.ordenApp.account.form.open = true)", '[role="dialog"]:has(input[type="email"])')
MENUS = (("file menu", '.row[data-path$="/Plan.md"]'), ("tab menu", '[data-region="tabs"] .tab'))
def still(page: Any, quiet: int = 100) -> None:
    page.evaluate(STILL, quiet)
def account(context: Any) -> None:
    now = int(time.time() * 1000)
    user = {
        "id": "stand-in", "email": "someone.with.a.longer.address@example.com", "name": "Someone", "bio": None,
        "status": None, "accent": None, "avatar": None, "hidden": False, "nicks": {},
    }
    here = {"id": "a", "name": "Chrome on Windows", "createdAt": now, "lastUsedAt": now, "current": True}
    answers: dict[str, Any] = {
        "me": {"user": user},
        "spaces": {"spaces": [], "deleted": []},
        "usage": {"used": 3_400_000, "limit": 1_000_000_000},
        "sessions": {"sessions": [here, {**here, "id": "b", "name": "Orden on an Android phone", "current": False}]},
        "settings": {"settings": {}, "key": {"set": False, "tail": None}},
        "trash": {"spaces": [], "notes": []},
        "shared": {"shared": []},
    }
    def answer(route: Any) -> None:
        name = re.sub(r"^https?://[^/]+/v1/", "", route.request.url).split("?")[0]
        body = answers.get(name, {"error": "not in a drive"})
        route.fulfill(status=200 if name in answers else 503, content_type="application/json", body=json.dumps(body))
    context.route(re.compile(r"^https?://([^/]+\.)?orden\.so/v1/"), answer)
    context.add_init_script(SESSION)
def furnished(drive: Drive, page: Any, signed_in: bool) -> str:
    if signed_in:
        account(page.context)
    drive.open(page)
    drive.preload(page)
    drive.wait_for(page, "window.ordenApp.themeStore && window.ordenApp.ai", "every part of the app")
    if signed_in:
        drive.wait_for(page, "window.ordenApp.account.signedIn", "the account")
    page.evaluate(kit.PROVIDER, "http://nobody.localhost:9")
    drive.seed(page, *NOTES)
    drive.open_note(page, "Plan")
    return page.evaluate("() => window.ordenApp.workspace.active.path")  # type: ignore[no-any-return]
def command(page: Any, words: str) -> None:
    page.keyboard.press("Control+Shift+P")
    page.locator(f"{PALETTE} input").fill(words)
    page.locator(f"{PALETTE} [role=option]", has_text=words).first.click()
    page.wait_for_selector(PALETTE, state="detached")
def shut(page: Any, selector: str) -> None:
    page.keyboard.press("Escape")
    page.wait_for_selector(selector, state="detached", timeout=8000)
def sides(page: Any, *panels: str) -> None:
    page.evaluate(
        """(panels) => {
          const ws = window.ordenApp.workspace
          for (const side of ['left', 'right']) if (ws.openOn(side)) ws.toggleSidebar(side)
          for (const one of panels) ws.showPanel(one)
        }""",
        list(panels),
    )
def walk(page: Any, path: str, phone: bool, layers: tuple[tuple[str, str, str], ...] = LAYERS) -> Iterator[tuple[str, str | None]]:
    sides(page)
    yield "the window", None
    for panel in ("tree", "outline", "search", "tasks", "links", "ask"):
        sides(page, panel)
        yield f"panel {panel}", None
    if not phone:
        sides(page, "tree", "outline")
        yield "both sidebars", None
    sides(page, "tree")
    for name, selector in MENUS[: 1 if phone else 2]:
        page.locator(selector).first.click(button="right")
        page.wait_for_selector("[role=menu]")
        yield name, "[role=menu]"
        shut(page, "[role=menu]")
    sides(page)
    page.keyboard.press("Control+Shift+P")
    page.wait_for_selector(PALETTE)
    yield "palette", PALETTE
    page.locator(f"{PALETTE} input").fill("theme")
    yield "palette with words", PALETTE
    shut(page, PALETTE)
    for name, opened, selector in layers:
        if "=>" in opened:
            page.evaluate(opened, path)
        else:
            command(page, opened)
        page.wait_for_selector(selector)
        yield name, selector
        shut(page, selector)
    page.evaluate("() => window.__held?.stop()")
    window = "[data-pushed=you]" if phone else SETTINGS
    page.evaluate("() => window.ordenApp.settings.show()")
    page.wait_for_selector(window)
    yield "settings", window
    for pane in PANES:
        page.evaluate("(pane) => window.ordenApp.settings.show(pane)", pane)
        page.wait_for_selector(f"{SETTINGS} .body")
        yield f"settings {pane}", window
        if pane == "appearance":
            page.locator(f"{SETTINGS} .orden-chip", has_text="Browse").click()
            page.wait_for_selector(THEMES)
            yield "theme store", THEMES
            shut(page, THEMES)
    page.evaluate("() => (window.ordenApp.settings.open = false)")
    page.wait_for_selector(window, state="detached")
    page.evaluate("() => window.ordenApp.workspace.newTab()")
    yield "new tab", None
    page.evaluate("(path) => window.ordenApp.workspace.openEntry(path, { activate: true })", path)
    page.evaluate(NOTICES)
    page.wait_for_selector("[data-notices] .reload button")
    page.wait_for_selector("[data-notices] .toast button")
    page.wait_for_selector("[data-notices] .notice")
    yield "three notices", None
