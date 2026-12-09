import base64
import contextlib
import faulthandler
import http.server
import importlib.util
import json
import os
import pathlib
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import zlib
from typing import Any, Callable
from playwright.sync_api import Page
import harness
from harness import Drive

DRIVE = Drive(__file__)
say, wrong = DRIVE.say, DRIVE.wrong
BUDGET = 1500
STUCK = 90
WINDOWS = sys.platform == "win32"
SCREEN = (1024, 768) if WINDOWS else (1400, 1000)
VIEW = {"width": 1000, "height": 640}
WS = "window.ordenApp.workspace"
DOC = f"({WS}.active?.doc ?? '')"
CARDS = "document.querySelectorAll('.canvas .node').length"
QUEUE = "window.__chat.queue.map((one) => one.text)"
SEED = """async () => {
  const ws = window.ordenApp.workspace, root = ws.activeSpace.root
  if (ws.panel !== 'tree') ws.showPanel('tree')
  const notes = [
    ['# Alpha\\n\\nwords\\n', root],
    ['# Beta\\n\\nfirst block here\\n\\nsecond block here\\n\\nthird block here\\n', root],
    ['# Gamma\\n\\nwords\\n', root],
    ['# Grid\\n\\n| a | b |\\n| --- | --- |\\n| r1 | x |\\n| r2 | y |\\n| r3 | z |\\n', root],
    ['# Deep\\n\\nwords\\n', root + '/Work'],
    ['# Far\\n\\nwords\\n', root + '/Plans'],
  ]
  for (const [text, into] of notes) await ws.noteFrom(text, into)
  await ws.loadTree()
}"""
TODOS = """async (titles) => {
  const { todos } = await window.ordenApp.tasks()
  const ws = window.ordenApp.workspace
  ws.movePanel('tasks', 'right')
  ws.showPanel('tasks')
  for (let tries = 0; todos.openedFor === undefined && tries < 200; tries += 1) await new Promise((go) => setTimeout(go, 50))
  for (const title of titles) {
    const made = await todos.add({ title })
    if (!made.ok) throw new Error(`the todo ${title} was not added: ${JSON.stringify(made)}`)
  }
}"""
STILL = """([one, token]) => {
  const now = token + JSON.stringify(one.getBoundingClientRect())
  const was = window.__still
  window.__still = now
  return one.isConnected && was === now
}"""
CANVAS = json.dumps({"nodes": [{"id": "aa", "type": "text", "text": "card", "x": 0, "y": 0, "width": 200, "height": 100}], "edges": []})
CALM = "try { localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-time'])) } catch {}"
Spot = tuple[float, float]
STEP = [""]
def step(words: str) -> None:
    STEP[0] = words
def picture() -> bytes:
    row = b"\0" + b"\x20\x80\xc0" * 40
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)
    head = struct.pack(">IIBBBBB", 40, 30, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(row * 30)) + chunk(b"IEND", b"")
class Model(http.server.BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        return
    def open(self) -> None:
        for name in ("Origin", "Headers", "Methods"):
            self.send_header(f"Access-Control-Allow-{name}", "*")
    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.open()
        self.end_headers()
    def do_GET(self) -> None:  # noqa: N802
        body = b'{"data":[{"id":"fake","name":"Fake","context_length":32000}]}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.open()
        self.end_headers()
        self.wfile.write(body)
    def do_POST(self) -> None:  # noqa: N802
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.open()
        self.end_headers()
        with contextlib.suppress(OSError):
            self.wfile.write(b'data: {"model":"fake","choices":[{"delta":{"content":"Thinking "}}]}\n\n')
            self.wfile.flush()
            time.sleep(20)
class Screen:
    def __init__(self) -> None:
        self.server: subprocess.Popen[bytes] | None = None
        self.name = ""
        if WINDOWS:
            import ctypes
            self.user32 = ctypes.WinDLL("user32", use_last_error=True)
            self.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
            return
        read, write = os.pipe()
        self.server = subprocess.Popen(
            ["Xvfb", "-displayfd", str(write), "-screen", "0", f"{SCREEN[0]}x{SCREEN[1]}x24", "-nolisten", "tcp"],
            pass_fds=(write,),
            stderr=subprocess.DEVNULL,
        )
        os.close(write)
        with os.fdopen(read) as said:
            self.name = f":{said.readline().strip()}"
        from Xlib import display
        self.display = display.Display(self.name)
        self.root = self.display.screen().root
    def env(self) -> dict[str, str]:
        return {} if WINDOWS else {**os.environ, "DISPLAY": self.name}
    def move(self, x: float, y: float) -> None:
        if WINDOWS:
            self.user32.SetCursorPos(round(x), round(y))
            return
        from Xlib import X
        from Xlib.ext import xtest
        xtest.fake_input(self.display, X.MotionNotify, x=round(x), y=round(y))
        self.display.sync()
    def button(self, down: bool) -> None:
        if WINDOWS:
            self.user32.mouse_event(0x0002 if down else 0x0004, 0, 0, 0, 0)
            return
        from Xlib import X
        from Xlib.ext import xtest
        xtest.fake_input(self.display, X.ButtonPress if down else X.ButtonRelease, 1)
        self.display.sync()
    def close(self) -> None:
        if self.server:
            self.server.kill()
            self.server.wait(10)
class Hand:
    def __init__(self, page: Page, screen: Screen | None) -> None:
        self.page = page
        self.screen = screen
        self.at = (0.0, 0.0)
        self.offset = (0.0, 0.0)
        if screen:
            self.offset = self.found()
    def found(self) -> Spot:
        assert self.screen
        page = self.page
        page.evaluate("() => { window.__met = null; addEventListener('mousemove', (e) => { window.__met = [e.screenX - e.clientX, e.screenY - e.clientY] }, { capture: true }) }")
        x, y = page.evaluate("() => [window.mozInnerScreenX ?? screenX, window.mozInnerScreenY ?? screenY + outerHeight - innerHeight]")
        for nudge in range(6):
            self.screen.move(x + VIEW["width"] / 2 + nudge, y + VIEW["height"] / 2)
            page.wait_for_timeout(80)
            met = page.evaluate("window.__met")
            if met:
                return float(met[0]), float(met[1])
        raise SystemExit("the window never heard the pointer, so where it lies on the screen is unknown")
    def move(self, x: float, y: float, steps: int = 1) -> None:
        if not self.screen:
            self.page.mouse.move(x, y, steps=steps)
            self.at = (x, y)
            return
        fx, fy = self.at
        for step in range(1, steps + 1):
            self.screen.move(fx + (x - fx) * step / steps + self.offset[0], fy + (y - fy) * step / steps + self.offset[1])
            time.sleep(0.02)
        self.at = (x, y)
    def press(self, down: bool) -> None:
        if self.screen:
            self.screen.button(down)
        elif down:
            self.page.mouse.down()
        else:
            self.page.mouse.up()
    def drag(self, start: Spot, end: Spot, via: Spot | None = None) -> None:
        step("dragging")
        self.move(*start)
        self.page.wait_for_timeout(150)
        self.press(True)
        self.move(start[0] + 6, start[1] + 6, 4)
        if via:
            self.move(*via, 10)
            self.page.wait_for_timeout(100)
        self.move(*end, 14)
        self.move(end[0] + 1, end[1])
        self.page.wait_for_timeout(300)
        self.press(False)
        self.page.wait_for_timeout(400)
class Files:
    def __init__(self, screen: Screen) -> None:
        self.screen = screen
        self.folder = pathlib.Path(tempfile.mkdtemp(prefix="orden-drags-"))
        (self.folder / "Outside.md").write_text("# Outside\n\nfrom the computer\n", encoding="utf-8")
        (self.folder / "picture.png").write_bytes(picture())
        (self.folder / "Trip" / "Deep").mkdir(parents=True)
        (self.folder / "Trip" / "One.md").write_text("# One\n", encoding="utf-8")
        (self.folder / "Trip" / "Deep" / "Two.md").write_text("# Two\n", encoding="utf-8")
        DRIVE.later(lambda: shutil.rmtree(self.folder, ignore_errors=True))
    def drop(self, name: str, end: Spot) -> str:
        path = self.folder / name
        if WINDOWS:
            return self.shell(path, end)
        return self.xdnd(path, end)
    def shell(self, path: pathlib.Path, end: Spot) -> str:
        scripts = harness.ROOT / "scripts"
        sys.path.insert(0, str(scripts))
        spec = importlib.util.spec_from_file_location("outside_drop_drive", scripts / "outside-drop-drive.py")
        assert spec and spec.loader
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        import ctypes
        from ctypes import wintypes
        windows = module.Windows.__new__(module.Windows)
        windows.ctypes, windows.wintypes, windows.user32 = ctypes, wintypes, self.screen.user32
        start = (SCREEN[0] - 60, SCREEN[1] - 120)
        return str(windows.drop(path, start, (round(end[0]), round(end[1]))))
    def xdnd(self, path: pathlib.Path, end: Spot) -> str:
        from Xlib import X, Xatom, display
        from Xlib.protocol import event
        own = display.Display(self.screen.name)
        root = own.screen().root
        atom = own.intern_atom
        source = root.create_window(0, 0, 1, 1, 0, X.CopyFromParent)
        listed = atom("text/uri-list")
        state: dict[str, Any] = {"status": None, "done": None}
        def aware() -> Any:
            found: list[tuple[int, Any]] = []
            def walk(window: Any) -> None:
                for child in window.query_tree().children:
                    with contextlib.suppress(Exception):
                        if child.get_attributes().map_state == X.IsViewable and child.get_full_property(atom("XdndAware"), X.AnyPropertyType):
                            shape = child.get_geometry()
                            found.append((shape.width * shape.height, child))
                        walk(child)
            walk(root)
            return max(found, key=lambda one: one[0])[1] if found else None
        target = aware()
        if target is None:
            return "no window takes drops"
        def tell(kind: str, *data: int) -> None:
            target.send_event(event.ClientMessage(window=target, client_type=atom(kind), data=(32, [*data, *[0] * (5 - len(data))])), event_mask=0)
            own.flush()
        def answer(asked: Any) -> None:
            if asked.target == atom("TARGETS"):
                asked.requestor.change_property(asked.property, Xatom.ATOM, 32, [listed, atom("TARGETS")])
            elif asked.target == listed:
                asked.requestor.change_property(asked.property, listed, 8, (path.as_uri() + "\r\n").encode())
            given = asked.property if asked.target in (listed, atom("TARGETS")) else X.NONE
            asked.requestor.send_event(
                event.SelectionNotify(time=asked.time, requestor=asked.requestor, selection=asked.selection, target=asked.target, property=given),
                event_mask=0,
            )
            own.flush()
        def heard(seconds: float, until: Callable[[], bool]) -> None:
            ends = time.monotonic() + seconds
            while time.monotonic() < ends and not until():
                while own.pending_events():
                    one = own.next_event()
                    if one.type == X.SelectionRequest:
                        answer(one)
                    elif one.type == X.ClientMessage and one.client_type == atom("XdndStatus"):
                        state["status"] = one.data[1][1] & 1
                    elif one.type == X.ClientMessage and one.client_type == atom("XdndFinished"):
                        state["done"] = one.data[1][1] & 1
                time.sleep(0.005)
        source.set_selection_owner(atom("XdndSelection"), X.CurrentTime)
        tell("XdndEnter", source.id, 5 << 24, listed)
        for nudge in (6, 3, 0, 1, 0):
            state["status"] = None
            tell("XdndPosition", source.id, 0, (round(end[0] + nudge) << 16) | round(end[1]), X.CurrentTime, atom("XdndActionCopy"))
            heard(2, lambda: state["status"] is not None)
            heard(0.1, lambda: False)
        if not state["status"]:
            tell("XdndLeave", source.id)
            heard(0.3, lambda: False)
            own.close()
            return "refused"
        tell("XdndDrop", source.id, 0, X.CurrentTime)
        heard(5, lambda: state["done"] is not None)
        own.close()
        return "taken" if state["done"] else "dropped, not finished"
def middle(page: Page, selector: str, fx: float = 0.5, fy: float = 0.5, nth: int = 0) -> Spot:
    one = page.locator(selector).nth(nth)
    one.wait_for(state="visible", timeout=8000)
    step(f"waiting for {selector} to stand still")
    page.wait_for_function(STILL, arg=[one.element_handle(timeout=8000), str(time.monotonic())], polling=200, timeout=8000)
    box = one.bounding_box()
    assert box
    return box["x"] + box["width"] * fx, box["y"] + box["height"] * fy
def row(name: str) -> str:
    return f"aside:not(.right) .row[data-path$='/{name}']"
def came(page: Page, expression: str, seconds: float = 5) -> bool:
    step(f"waiting for {expression}")
    try:
        page.wait_for_function(expression, timeout=seconds * 1000, polling=50)
    except Exception:
        return False
    return True
def holds(path: str) -> str:
    return f"{WS}.files.some((one) => one.path.endsWith({json.dumps(path)}))"
def note(page: Page, name: str = "Beta") -> None:
    DRIVE.open_note(page, name)
def canvas(page: Page) -> None:
    page.evaluate(
        """async (text) => {
          const ws = window.ordenApp.workspace
          const path = `${ws.activeSpace.root.replace(/\\/+$/, '')}/Board.canvas`
          await window.ordenApp.tasks().then((tasks) => tasks.writeFile(path, text))
          await ws.loadTree()
          await ws.openEntry(path, { activate: true })
        }""",
        CANVAS,
    )
    page.locator(".canvas:visible .node[data-id='aa']").wait_for(timeout=8000)
    page.wait_for_timeout(500)
def new_canvas(page: Page) -> None:
    page.evaluate("() => window.ordenApp.workspace.newCanvas()")
    page.locator(".canvas:visible").wait_for(timeout=8000)
    page.wait_for_timeout(500)
def new_note(page: Page) -> None:
    page.evaluate("() => window.ordenApp.workspace.openBlank()")
    page.locator("[data-pane] .cm-content").wait_for(timeout=8000)
    page.wait_for_timeout(500)
SAVED = f"!!{WS}.active?.path"
PASTE = """([selector, data]) => {
  const bytes = Uint8Array.from(atob(data), (one) => one.charCodeAt(0))
  const held = new DataTransfer()
  held.items.add(new File([bytes], 'picture.png', { type: 'image/png' }))
  const target = document.querySelector(selector)
  target.focus()
  const paste = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(paste, 'clipboardData', { value: held })
  target.dispatchEvent(paste)
}"""
def pasted(selector: str, check: str, ready: Callable[[Page], None]) -> Callable[[Page, Hand], bool]:
    def run(page: Page, hand: Hand) -> bool:
        ready(page)
        page.evaluate(PASTE, [selector, base64.b64encode(picture()).decode()])
        return came(page, check)
    return run
def tabs(page: Page) -> list[str]:
    for name in ("Alpha", "Beta", "Gamma"):
        page.evaluate("(name) => window.ordenApp.workspace.openEntry(window.ordenApp.workspace.activeSpace.root + `/${name}.md`, { newTab: true })", name)
    page.wait_for_timeout(600)
    return page.evaluate("() => [...document.querySelectorAll('[data-strip] [data-tab]')].map((one) => one.dataset.tab)")  # type: ignore[no-any-return]
def essentials(page: Page) -> None:
    page.evaluate(f"() => {{ for (const path of ['Alpha.md', 'Beta.md']) {WS}.bookmarks.toggle({{ kind: 'note', path, text: '' }}) }}")
    page.locator(".tiles .tile").nth(1).wait_for(timeout=8000)
    page.wait_for_timeout(700)
def chat(page: Page, origin: str) -> None:
    page.evaluate(
        """async (base) => {
          const ai = window.ordenApp.ai
          for (const one of [...ai.providers]) ai.remove(one.id)
          const made = ai.add('compatible')
          ai.update(made.id, { name: 'Fake', baseUrl: base, model: 'fake' })
          ai.setDefault(made.id)
          window.__chat = await window.ordenApp.aiChats()
          window.__chat.newThread()
        }""",
        origin,
    )
    page.keyboard.press("Meta+Shift+A" if page.evaluate("/Mac/.test(navigator.userAgent)") else "Control+Shift+A")
    page.locator(".ask textarea").wait_for(timeout=8000)
    page.wait_for_timeout(400)
def pane_split(page: Page, hand: Hand, start: Spot) -> bool:
    box = page.locator("[data-pane]").first.bounding_box()
    assert box
    hand.drag(start, (box["x"] + box["width"] - 30, box["y"] + box["height"] / 2))
    return came(page, "document.querySelectorAll('[data-pane]').length === 2")
def tree_note(page: Page, hand: Hand) -> bool:
    hand.drag(middle(page, row("Alpha.md")), middle(page, row("Work")))
    return came(page, holds("/Work/Alpha.md"))
def tree_folder(page: Page, hand: Hand) -> bool:
    hand.drag(middle(page, row("Plans")), middle(page, row("Work")))
    return came(page, holds("/Work/Plans/Far.md"))
def tree_order(page: Page, hand: Hand) -> bool:
    rows = "[...document.querySelectorAll('aside:not(.right) .row[data-path$=\".md\"]')].map((one) => one.dataset.path.split('/').pop())"
    before = page.evaluate(rows)
    hand.drag(middle(page, row(before[-1])), middle(page, row(before[0]), 0.5, 0.06))
    return came(page, f"({rows})[0] === {json.dumps(before[-1])}")
def into_note(page: Page, hand: Hand) -> bool:
    note(page)
    hand.drag(middle(page, row("Alpha.md")), middle(page, "[data-pane]"))
    return came(page, f"{DOC}.includes('[[Alpha')")
def onto_strip(page: Page, hand: Hand) -> bool:
    note(page)
    hand.drag(middle(page, row("Alpha.md")), middle(page, "[data-strip]", 0.6))
    return came(page, f"{WS}.tabs.some((one) => one.path?.endsWith('/Alpha.md'))")
def row_split(page: Page, hand: Hand) -> bool:
    note(page)
    return pane_split(page, hand, middle(page, row("Alpha.md")))
def row_kept(page: Page, hand: Hand) -> bool:
    essentials(page)
    hand.drag(middle(page, row("Gamma.md")), middle(page, ".tiles .tile"))
    return came(page, f"{WS}.bookmarks.list.length === 3")
def tiles(page: Page, hand: Hand) -> bool:
    essentials(page)
    x, y = middle(page, ".tiles .tile[data-at='1']")
    hand.drag(middle(page, ".tiles .tile[data-at='0']"), (x + 12, y))
    return came(page, f"{WS}.bookmarks.list[1]?.path === 'Alpha.md'")
def tab_order(page: Page, hand: Hand) -> bool:
    ids = tabs(page)
    hand.drag(middle(page, "[data-strip] [data-tab]", 0.3), middle(page, "[data-strip] [data-tab]", 0.8, 0.5, len(ids) - 1))
    return came(page, f"[...document.querySelectorAll('[data-strip] [data-tab]')].findIndex((one) => one.dataset.tab === {json.dumps(ids[0])}) > 0")
def tab_split(page: Page, hand: Hand) -> bool:
    tabs(page)
    return pane_split(page, hand, middle(page, "[data-strip] [data-tab]", 0.4))
def tab_kept(page: Page, hand: Hand) -> bool:
    essentials(page)
    note(page, "Gamma")
    hand.drag(middle(page, "[data-strip] [data-tab]", 0.4, 0.5, page.locator("[data-strip] [data-tab]").count() - 1), middle(page, ".tiles .tile"))
    return came(page, f"{WS}.bookmarks.list.some((one) => one.path === 'Gamma.md')")
def todos(page: Page, hand: Hand) -> bool:
    page.evaluate("localStorage.setItem('orden:todos-shown', JSON.stringify({ sort: 'manual' }))")
    page.evaluate(TODOS, ["One", "Two", "Three"])
    card = "[data-todos-panel] [data-todo-card]"
    page.locator(card).nth(2).wait_for(timeout=8000)
    titles = "[...document.querySelectorAll('[data-todos-panel] [data-todo] .title')].map((one) => one.textContent.trim())"
    first = page.evaluate(titles)[0]
    hand.drag(middle(page, card, 0.3), middle(page, card, 0.3, 0.85, 2))
    switch = page.locator("[role=dialog].sheet .row button.orden-button:not(.is-quiet)", has_text="Switch")
    if came(page, "!!document.querySelector('[role=dialog].sheet')", 1):
        switch.click()
    return came(page, f"({titles})[2] === {json.dumps(first)}")
def todo_into_note(page: Page, hand: Hand) -> bool:
    note(page)
    page.evaluate(TODOS, ["Call the bank"])
    hand.drag(middle(page, "[data-todos-panel] [data-todo-card]", 0.3), middle(page, "[data-pane] .cm-line:has-text('third')", 0.3))
    return came(page, f"{DOC}.includes('Call the bank')")
def card(page: Page, hand: Hand) -> bool:
    canvas(page)
    left = "document.querySelector('.canvas .node[data-id=aa]').getBoundingClientRect().left"
    before = page.evaluate(left)
    x, y = middle(page, ".canvas:visible .node[data-id='aa']")
    hand.drag((x, y), (x + 120, y + 90))
    return came(page, f"Math.abs({left} - {before} - 120) < 30")
def row_on_canvas(page: Page, hand: Hand) -> bool:
    canvas(page)
    hand.drag(middle(page, row("Alpha.md")), middle(page, ".canvas:visible", 0.55, 0.65))
    return came(page, f"{CARDS} === 2")
def block(page: Page, hand: Hand) -> bool:
    note(page)
    line = page.locator(".cm-content .cm-line", has_text="third")
    hand.move(*middle(page, ".cm-content .cm-line:has-text('third')", 0.1))
    page.wait_for_timeout(200)
    grip = line.locator(".orden-block-handle").bounding_box()
    top = page.locator(".cm-content .cm-line", has_text="first").bounding_box()
    assert grip and top
    hand.drag((grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2), (top["x"] + 40, top["y"] + 2))
    return came(page, f"{DOC}.indexOf('third') < {DOC}.indexOf('first')")
def table(page: Page, hand: Hand) -> bool:
    note(page, "Grid")
    page.wait_for_selector(".cm-content .orden-table-grip", state="attached")
    hand.move(*middle(page, ".cm-content tr[data-row='2'] td", 0.2))
    page.wait_for_timeout(300)
    x, y = middle(page, ".orden-table-grip-row")
    _, above = middle(page, ".cm-content tr[data-row='1'] td", 0.2, 0.1)
    hand.drag((x, y), (x, above - 2))
    return came(page, f"{DOC}.indexOf('r3') < {DOC}.indexOf('r2')")
def text(page: Page, hand: Hand) -> bool:
    note(page)
    page.locator(".cm-content .cm-line", has_text="third").dblclick(position={"x": 60, "y": 8})
    page.wait_for_timeout(600)
    word = page.evaluate("() => { const box = getSelection().getRangeAt(0).getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2, String(getSelection())] }")
    hand.drag((word[0], word[1]), middle(page, ".cm-content .cm-line:has-text('first')", 0.95))
    return came(page, f"/first block here {word[2]}|{word[2]}\\s*first/.test(document.querySelector('.cm-content').textContent)")
def activities(page: Page, hand: Hand) -> bool:
    page.evaluate(
        """async () => {
          const time = await window.ordenApp.time()
          for (let tries = 0; !time.ready && tries < 100; tries += 1) await new Promise((go) => setTimeout(go, 50))
          for (const name of ['Work', 'Rest', 'Play']) time.addActivity(name, 'blue', null, 'coffee')
          window.ordenApp.workspace.openUnsaved('time', JSON.stringify({ view: 'day' }), 'Time')
        }"""
    )
    page.locator("[data-time-tab] [data-time-pick]").first.click()
    page.locator("[data-time-activities]").get_by_text("Manage").first.click(timeout=5000)
    page.locator("[data-activity]").nth(2).wait_for(timeout=5000)
    order = "[...document.querySelectorAll('[data-activity]')].map((one) => one.dataset.activity)"
    first = page.evaluate(order)[0]
    hand.drag(middle(page, "[data-activity] .grip"), middle(page, "[data-activity]", 0.5, 0.6, 2))
    return came(page, f"({order})[2] === {json.dumps(first)}")
def row_to_chat(page: Page, hand: Hand) -> bool:
    chat(page, MODEL)
    hand.drag(middle(page, row("Alpha.md")), middle(page, ".ask textarea"))
    return came(page, "window.__chat.chips.length === 1")
def queue(page: Page, hand: Hand) -> bool:
    chat(page, MODEL)
    field = page.locator(".ask textarea")
    field.fill("Go on")
    field.press("Enter")
    page.wait_for_function("window.__chat.busy")
    for words in ("one", "two", "three"):
        field.fill(words)
        field.press("Enter")
    page.locator(".queued .bubble").nth(2).wait_for(timeout=5000)
    hand.drag(middle(page, ".queued .bubble"), middle(page, ".queued .bubble", 0.5, 0.6, 2))
    return came(page, f"{QUEUE}[2] === 'one'")
def taken(name: str, selector: str, check: str, ready: Callable[[Page], None] | None = None, fx: float = 0.5, fy: float = 0.5) -> Callable[[Page, Hand], bool | str]:
    def run(page: Page, hand: Hand) -> bool | str:
        if ready:
            ready(page)
        x, y = middle(page, selector, fx, fy)
        assert FILES
        said = FILES.drop(name, (x + hand.offset[0], y + hand.offset[1]))
        asked = page.locator("[role=dialog] button", has_text="Copy")
        if came(page, "!!document.querySelector('[role=dialog]')", 1) and asked.count():
            asked.first.click()
        return came(page, check) or said
    return run
MOVES: dict[str, Callable[[Page, Hand], bool | str]] = {
    "a note into a folder": tree_note,
    "a folder into a folder": tree_folder,
    "a note to the top of the list": tree_order,
    "a note into a note": into_note,
    "a note onto the tab strip": onto_strip,
    "a note to the side of a pane": row_split,
    "a note into the Essentials": row_kept,
    "an Essential to another place": tiles,
    "a tab to another place": tab_order,
    "a tab to the side of a pane": tab_split,
    "a tab into the Essentials": tab_kept,
    "a todo to another place": todos,
    "a todo into a note": todo_into_note,
    "a card on a canvas": card,
    "a note onto a canvas": row_on_canvas,
    "a block by its handle": block,
    "a table row by its grip": table,
    "words in a note": text,
    "an activity to another place": activities,
    "a note into the AI chat": row_to_chat,
    "a queued AI message to another place": queue,
    "a picture pasted onto a new canvas": pasted(".canvas", f"{CARDS} === 1 && {SAVED}", new_canvas),
    "a picture pasted into a new note": pasted("[data-pane] .cm-content", f"{DOC}.includes('![') && {SAVED}", new_note),
}
OUTSIDE: dict[str, Callable[[Page, Hand], bool | str]] = {
    "a file into a folder": taken("Outside.md", row("Work"), holds("/Work/Outside.md")),
    "a folder into a folder": taken("Trip", row("Work"), holds("/Work/Trip/Deep/Two.md")),
    "a picture into a note": taken("picture.png", ".cm-content .cm-line", f"{DOC}.includes('![')", note, 0.3),
    "a picture onto a canvas": taken("picture.png", ".canvas:visible", f"{CARDS} === 2", canvas, 0.6, 0.65),
    "a picture onto a new canvas": taken("picture.png", ".canvas:visible", f"{CARDS} === 1 && {SAVED}", new_canvas, 0.6, 0.65),
    "a picture into a new note": taken("picture.png", "[data-pane] .cm-content", f"{DOC}.includes('![') && {SAVED}", new_note, 0.3, 0.2),
    "a picture into the AI chat": taken("picture.png", ".ask textarea", "window.__chat.chips.length === 1", lambda page: chat(page, MODEL)),
    "a note file into the AI chat": taken("Outside.md", ".ask", "window.__chat.chips.length === 1", lambda page: chat(page, MODEL), 0.5, 0.4),
}
MODEL = DRIVE.side(Model)
FILES: Files | None = None
def fresh(browser: Any) -> Page:
    page: Page = DRIVE.page(browser, viewport=VIEW)
    page.context.add_init_script(CALM)
    DRIVE.open(page)
    page.evaluate(SEED)
    page.locator(row("Work")).wait_for(timeout=10_000)
    page.wait_for_timeout(500)
    return page
def engine(play: Any, kind: str, screen: Screen | None) -> None:
    headed = screen is not None
    launch: dict[str, Any] = {"headless": not headed}
    if screen and not WINDOWS:
        launch["env"] = screen.env()
    browser = harness.answering(getattr(play, kind).launch(**launch))
    cases = {**MOVES, **({f"from the computer: {name}": run for name, run in OUTSIDE.items()} if headed else {})}
    passed = 0
    stuck: list[str] = []
    def hung(name: str) -> None:
        stuck.append(f"{kind}: {name}: no answer in {STUCK}s while {STEP[0]}")
        say(f"FAILED: {stuck[0]}; ending the browsers")
        if driver := harness._driver(play):
            harness._kill(driver)
    try:
        for name, run in cases.items():
            watch = threading.Timer(STUCK, hung, (name,))
            watch.start()
            faulthandler.dump_traceback_later(STUCK + 30, exit=True)
            page = None
            try:
                step("opening the app")
                page = fresh(browser)
                said = run(page, Hand(page, screen))
            except Exception as error:
                said = f"{type(error).__name__}: {str(error).splitlines()[0]}"
            if said is True:
                passed += 1
            elif not stuck:
                wrong(f"{kind}: {name}: {said or 'nothing changed'}")
                step("taking a shot")
                with contextlib.suppress(Exception):
                    DRIVE.shot(page, f"{kind}-{name.replace(' ', '-').replace(':', '')}")
            step("closing the page")
            with contextlib.suppress(Exception):
                if page:
                    page.context.close()
            watch.cancel()
            faulthandler.cancel_dump_traceback_later()
            if stuck:
                raise SystemExit(stuck[0])
    finally:
        with contextlib.suppress(Exception):
            browser.close()
    say(f"{kind}{' with a real pointer and real files' if headed else ''}: {passed} of {len(cases)} drags landed")
def drive(play: Any) -> None:
    global FILES
    screen = Screen()
    DRIVE.later(screen.close)
    FILES = Files(screen)
    engine(play, "firefox", screen)
    engine(play, "chromium", screen)
    if not WINDOWS:
        engine(play, "webkit", None)
raise SystemExit(DRIVE.run(drive, "every drag lands in Firefox, Chromium and WebKit, the computer's files too", playwright=True))
