from __future__ import annotations
import json
from native_app import Driven, Hand, Point, run, to_screen, waited

TITLES = ["Pick one", "Pick two", "Pick three", "Pick four"]
KEYS = {"Control": "Control_L", "Shift": "Shift_L"}
HEARD = """
window.__heard = []
const named = (at) => at instanceof Element ? [at.tagName, ...at.classList].join('.') : ''
for (const kind of ['pointerdown', 'click', 'contextmenu', 'keydown'])
  addEventListener(kind, (e) => __heard.push([kind, e.key ?? '', named(e.target), e.ctrlKey, e.shiftKey]), true)
return true
"""
PLACE = """
const row = [...document.querySelectorAll(%s)].find((one) => one.textContent.trim() === %s)
if (!row) return null
row.scrollIntoView({ block: 'nearest', behavior: 'instant' })
const was = row.getBoundingClientRect()
await new Promise((done) => setTimeout(done, 120))
const b = row.getBoundingClientRect()
return b.x === was.x && b.y === was.y && b.width ? { x: b.x + Math.min(40, b.width / 2), y: b.y + b.height / 2 } : null
"""
MENU = "[...document.querySelectorAll('.menu [role=menuitem]')].map((one) => one.textContent.trim())"
class Todos:
    def __init__(self, app: Driven, scope: str) -> None:
        self.app, self.scope, self.hand = app, scope, Hand()
        self.screen = to_screen(app)
    def rows(self, which: str = "") -> list[str]:
        said = self.app.eval(f"return [...document.querySelectorAll({json.dumps(f'{self.scope} [data-todo]{which} .title')})].map((one) => one.textContent.trim())")
        return said if isinstance(said, list) else []
    def at(self, title: str) -> Point:
        found = self.app.until(PLACE % (json.dumps(f"{self.scope} [data-todo] .title"), json.dumps(title)), 10)
        if not isinstance(found, dict):
            raise SystemExit(f"no row {title} stands still in {self.scope}: {self.rows()}")
        return self.screen(found["x"], found["y"])
    def cleared(self) -> None:
        self.hand.tap("Escape")
        if waited(lambda: not self.rows(".is-picked"), 5) is not True:
            raise SystemExit(f"Escape left {self.rows('.is-picked')} picked in {self.scope}")
        self.app.eval("window.__heard = []; return true")
    def opened_and_closed(self, title: str) -> None:
        for wanted in (True, False):
            self.hand.click(*self.at(title))
            shown = (
                f"const row = [...document.querySelectorAll({json.dumps(f'{self.scope} [data-todo]')})].find((one) => one.querySelector('.title').textContent.trim() === {json.dumps(title)});"
                f" return row?.querySelector('.body').ariaExpanded === {json.dumps(str(wanted).lower())}"
            )
            if self.app.until(shown, 5) is not True:
                raise SystemExit(f"a click on {title} in {self.scope} did not {'open' if wanted else 'close'} it")
    def heard(self) -> str:
        return json.dumps(self.app.eval("return window.__heard"))
    def picked(self, mod: str, first: str, last: str) -> None:
        self.app.eval("document.activeElement?.blur(); return true")
        self.cleared()
        self.opened_and_closed(first)
        at = self.at(last)
        self.hand.key(KEYS[mod], True)
        self.hand.click(*at)
        self.hand.key(KEYS[mod], False)
        order = self.rows()
        ends = sorted((order.index(first), order.index(last)))
        wanted = sorted([first, last] if mod == "Control" else order[ends[0] : ends[1] + 1])
        landed = waited(lambda: sorted(self.rows(".is-picked")) == wanted, 5)
        now = self.rows(".is-picked")
        print(f"{self.scope}: {mod} clicks on {first} and {last} pick {now}; heard {self.heard()}", flush=True)
        if not landed:
            self.app.wrong.append(f"{mod} clicks in {self.scope} picked {now}, not {wanted}")
    def acted(self) -> None:
        self.cleared()
        self.hand.click(*self.at("Pick four"), right=True)
        whole = self.app.until(f"const menu = {MENU}; return menu.includes('Open') && menu.some((one) => one.startsWith('Delete'))", 5)
        menu = self.app.eval(f"return {MENU}")
        print(f"{self.scope}: a right click shows the menu {menu}; heard {self.heard()}", flush=True)
        if whole is not True:
            self.app.wrong.append(f"a right click on a todo in {self.scope} showed {menu}")
        self.hand.tap("Escape")
        if self.app.until(f"return !{MENU}.length", 5) is not True:
            raise SystemExit(f"Escape left the menu of a todo in {self.scope} open")
        self.opened_and_closed("Pick three")
        self.hand.tap("Delete")
        gone = waited(lambda: "Pick three" not in self.rows(), 5)
        print(f"{self.scope}: Delete leaves {self.rows()}; heard {self.heard()}", flush=True)
        if not gone:
            self.app.wrong.append(f"the Delete key on a focused todo in {self.scope} kept it: {self.rows()}")
    def tried(self) -> None:
        self.picked("Control", "Pick one", "Pick three")
        self.picked("Shift", "Pick two", "Pick four")
        self.acted()
def walk(app: Driven, _: object) -> None:
    app.start()
    app.space("Picks")
    app.eval(HEARD)
    app.eval("orden.workspace.showPanel('tasks'); return true")
    if app.until("return !!document.querySelector('[data-todos-panel] [data-todos-add]') || null", 60) is not True:
        raise SystemExit("the todos panel never came up")
    panel = Todos(app, "[data-todos-panel]")
    def made(title: str) -> None:
        app.eval(
            "const field = document.querySelector('[data-todos-panel] [data-todos-add]');"
            f"field.value = {json.dumps(title)}; field.dispatchEvent(new Event('input', {{ bubbles: true }})); field.form.requestSubmit(); return true"
        )
        if not waited(lambda: title in panel.rows(), 10):
            raise SystemExit(f"the todo {title} was not made: {panel.rows()}")
    for title in TITLES:
        made(title)
    panel.tried()
    made("Pick three")
    app.front()
    app.eval("document.activeElement?.blur(); return true")
    panel.hand.tap("Control_L", "Shift_L", "y")
    if app.until("return !!document.querySelector('[data-todos-board] [data-todo]') || null") is not True:
        raise SystemExit("Ctrl+Shift+Y opened no board of todos")
    Todos(app, "[data-todos-board]").tried()
if __name__ == "__main__":
    run(walk)
