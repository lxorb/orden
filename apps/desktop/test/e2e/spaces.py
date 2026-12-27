import json
from typing import Any
import kit
from harness import Drive
from tree_kit import SPACES, about, choose, go, write

DRIVE = Drive(__file__)
HERE = "window.ordenApp.workspace.activeSpace?.name"
TABS = "[...document.querySelectorAll('[data-strip]')].map((one) => [...one.querySelectorAll('.tab .pick')].map((tab) => tab.ariaLabel).join())"
SEEN = """[['chat', '.ask.wide'], ['canvas', '.canvas.orden-host'], ['note', '.editor[data-region="editor"]']]
  .filter(([, one]) => [...document.querySelectorAll(`[data-pane] .card ${one}`)].some((found) => found.checkVisibility()))
  .map(([kind]) => kind).join()"""
SIDEWAYS = """() => [...document.querySelectorAll('.orden-layer, .orden-layer *')]
  .filter((one) => /auto|scroll/.test(getComputedStyle(one).overflowX) && one.scrollWidth > one.clientWidth)
  .map((one) => `${one.className} ${one.scrollWidth} > ${one.clientWidth}`)"""
SHORT = f"""() => {{
  const box = document.querySelector('{SPACES}').getBoundingClientRect()
  return [...document.querySelectorAll('{SPACES} :is(.orden-row, hr)')]
    .filter((one) => !one.matches('.orden-row-line:hover > *'))
    .map((one) => [one.textContent.trim() || 'line', one.getBoundingClientRect()])
    .filter(([, one]) => Math.abs(one.left - box.left - (box.right - one.right)) > 1)
    .map(([name, one]) => `${{name}} ${{one.left - box.left}} ${{box.right - one.right}}`)
}}"""
def add(page: Any, *names: str) -> None:
    page.evaluate("async (names) => { for (const name of names) await window.ordenApp.workspace.addSpace(name) }", list(names))
def tabs(page: Any, want: list[str], what: str) -> None:
    if not DRIVE.waited(page, f"JSON.stringify({TABS}) === {json.dumps(json.dumps(want, separators=(',', ':')))}", what):
        DRIVE.wrong(f"{what}: {page.evaluate(TABS)}")
@DRIVE.part(**kit.DESK)
def picked(page) -> None:
    add(page, "Journal", "Reading", "Recipes")
    for keys, name in ((["r", "e", "c", "Enter"], "Recipes"), (["2"], "Journal"), (["ArrowDown", "Enter"], "Reading"), (["Alt+1"], "Notes")):
        page.keyboard.press("Control+Space")
        page.locator(".picker[data-spaces-open]").wait_for()
        for key in keys:
            page.keyboard.press(key)
        DRIVE.wait_for(page, f"{HERE} === '{name}' && !document.querySelector('.picker')", f"{name} on {keys}")
    page.keyboard.press("Control+Space")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Escape")
    page.locator(".picker").wait_for(state="detached")
    DRIVE.check(page.evaluate(HERE) == "Notes", "Escape switched the space")
@DRIVE.part(**kit.DESK)
def apart(page) -> None:
    write(page, {"Plan.md": "plan\n", "Ideas.md": "ideas\n"})
    page.evaluate("() => { const ws = window.ordenApp.workspace; for (const tab of [...ws.tabs]) ws.close(tab.id) }")
    page.locator("aside .row[data-path$='/Plan.md']").dblclick()
    page.locator("aside .row[data-path$='/Ideas.md']").dblclick()
    tabs(page, ["Plan,Ideas"], "both notes open in Notes")
    page.evaluate("() => window.ordenApp.workspace.split('row')")
    here = ["Plan,Ideas", "Ideas"]
    tabs(page, here, "the two panes of Notes")
    add(page, "Home")
    write(page, {"Food.md": "food\n"})
    page.locator("aside .row[data-path$='/Food.md']").dblclick()
    tabs(page, ["Food"], "only Home's own tab in Home")
    go(DRIVE, page, "Notes")
    tabs(page, here, "Notes as it was left")
    go(DRIVE, page, "Home")
    tabs(page, ["Food"], "Home as it was left")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    DRIVE.wait_for(page, f"{HERE} === 'Home'", "Home after a restart")
    tabs(page, ["Food"], "Home after a restart")
    go(DRIVE, page, "Notes")
    tabs(page, here, "Notes after a restart")
    about(page, "Home")
    page.locator(".menu [role=menuitem]").first.wait_for()
    DRIVE.check(page.evaluate(SIDEWAYS) == [], f"a menu scrolls sideways: {page.evaluate(SIDEWAYS)}")
    DRIVE.check(page.evaluate(SHORT) == [], f"rows end before the menu does: {page.evaluate(SHORT)}")
    page.mouse.move(900, 500)
    page.keyboard.press("Escape")
    page.locator(".menu").wait_for(state="detached")
    DRIVE.wait_for(page, "document.activeElement?.matches('.orden-row-line > .more')", "the focus back on the button the menu came from")
    page.keyboard.press("ArrowDown")
    DRIVE.wait_for(page, "document.activeElement?.matches('.orden-row-line > .orden-row:focus-visible')", "the keyboard on a space")
    DRIVE.check(page.evaluate(SHORT) == [], f"the row the keyboard stands on ends early: {page.evaluate(SHORT)}")
    about(page, "Home")
    choose(page, "Delete space")
    page.get_by_role("dialog").get_by_role("button", name="Delete", exact=True).click()
    DRIVE.wait_for(page, "window.ordenApp.workspace.spaces.length === 1", "Home deleted")
    tabs(page, here, "Notes once Home was deleted")
    DRIVE.check(page.evaluate("() => window.ordenApp.workspace.tabs.every((one) => !one.path?.startsWith('/Home/'))"), "a deleted space kept a tab")
@DRIVE.part(**kit.DESK)
def front(page) -> None:
    write(page, {"Plan.md": "plan\n"})
    tab = page.evaluate(
        """async () => {
          const ws = window.ordenApp.workspace
          for (const one of [...ws.tabs]) ws.close(one.id, false)
          await ws.openEntry('/Notes/Plan.md', { activate: true })
          const note = ws.active.id
          await ws.newCanvas()
          return { note, canvas: ws.active.id, chat: ws.openChat() }
        }"""
    )
    add(page, "Other")
    for _ in range(3):
        for name in ("Notes", "Other", "Notes"):
            go(DRIVE, page, name)
        for kind in ("canvas", "note", "chat"):
            page.locator(f'button.pick[data-tab="{tab[kind]}"]').click()
            DRIVE.waited(page, f"{SEEN} === '{kind}'", f"the {kind} whose tab was pressed after the space was left", 5)
raise SystemExit(DRIVE.play("spaces are picked by name, number and arrows, and each keeps its own tabs"))
