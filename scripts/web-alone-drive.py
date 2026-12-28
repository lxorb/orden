from __future__ import annotations
import argparse
import ctypes
import http.server
import importlib
import json
import random
import sys
import time
from typing import Any
from native_app import App, Driven, box, run, to_screen, waited
import tab_press

switch = importlib.import_module("web-switch-drive")
front_drive = importlib.import_module("pane-front-drive")
COLOURS = {"red": (255, 0, 0), "green": (0, 160, 0), "blue": (0, 0, 255), "yellow": (255, 255, 0), "cyan": (0, 255, 255)}
HEAVY = ("red", "blue", "cyan")
LEFT = ("red", "green", "blue")
RIGHT = ("yellow", "cyan")
ARRIVES = 3.0
STAYS = 0.3
class Heard(list[tuple[float, str, dict[str, Any]]]):
    def append(self, said: Any) -> None:
        super().append((time.perf_counter(), said["name"], said))
HEARD = Heard()
TELL = (
    "<script>const count = {}; let failed = 0; let n = 0;"
    "const say = (kind, more) => { count[kind] = (count[kind] || 0) + 1;"
    " const one = { name: NAME, life: performance.timeOrigin, kind, n: ++n, count, failed, seen: document.visibilityState, focus: document.hasFocus(), ...more };"
    " const go = (left, why) => fetch('/said', { method: 'POST', body: JSON.stringify({ ...one, why }) }).catch((error) => { failed++;"
    " if (left) setTimeout(() => go(left - 1, `${String(error)} ${document.visibilityState} ${Math.round(performance.now() - at)} ms`), 50) });"
    " const at = performance.now(); go(3) };"
    "addEventListener('pointerdown', () => say('press'), { capture: true });"
    "for (const kind of ['mousedown', 'mouseup', 'pointerup', 'pointercancel', 'lostpointercapture']) addEventListener(kind, (event) => say(kind, { buttons: event.buttons }), { capture: true });"
    "addEventListener('keydown', (event) => say('key', { key: event.key }), { capture: true });"
    "addEventListener('focus', () => say('focus')); addEventListener('blur', () => say('blur'));"
    "const drawn = () => { if (document.visibilityState === 'visible') requestAnimationFrame(() => requestAnimationFrame(() => say('painted'))) };"
    "document.addEventListener('visibilitychange', () => { say('seen'); drawn() }); say('seen'); drawn();"
    "document.addEventListener('freeze', () => say('freeze')); document.addEventListener('resume', () => say('resume'))</script>"
)
BUSY = (
    "<canvas width=40 height=40 style='position:fixed;right:0;bottom:0'></canvas><script>"
    "const c = document.querySelector('canvas').getContext('2d'); let t = 0;"
    "const draw = () => { t++; for (let i = 0; i < 3000; i++) { c.fillStyle = `hsl(${(i + t) % 360} 70% 50%)`; c.fillRect(i % 40, (i * 7) % 40, 2, 2) } requestAnimationFrame(draw) };"
    "requestAnimationFrame(draw); setInterval(() => { const end = performance.now() + 25; while (performance.now() < end); }, 150)</script>"
)
STUCK = 1.5
STICKS = (
    "<script>addEventListener('keydown', (event) => { if (event.key !== 'b') return;"
    f" const end = performance.now() + {STUCK * 1000}; while (performance.now() < end); }}, {{ capture: true }})</script>"
)
PARTS = (
    "<script>let next = ''; addEventListener('keydown', (event) => { if ('oca'.includes(event.key)) next = event.key }, { capture: true });"
    "addEventListener('mousedown', () => { const now = next; next = ''; if (now === 'o') open('/green?opened'); if (now === 'a') open('/brief'); if (now === 'c') close() }, { capture: true })</script>"
)
BRIEF: list[str] = []
def page(handler: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
    name = handler.path.strip("/").split("?")[0]
    if name == "brief":
        BRIEF.append(name)
        return 200, {"cache-control": "no-store"}, b"<!doctype html><script>close()</script>"
    r, g, b = COLOURS.get(name, (255, 255, 255))
    start = f"<!doctype html><title>{name}</title><body style='margin:0;height:100vh;background:rgb({r},{g},{b})'>"
    return 200, {"cache-control": "no-store"}, (start + TELL.replace("NAME", json.dumps(name)) + STICKS + PARTS + (BUSY if name in HEAVY else "")).encode()
def named(pixel: tuple[int, int, int]) -> str:
    for name, colour in COLOURS.items():
        if all(abs(one - other) <= 40 for one, other in zip(pixel, colour)):
            return name
    return "other"
PANES = """
const ws = orden.workspace
return [...document.querySelectorAll('[data-pane]')].flatMap((node) => {
  const card = node.querySelector(':scope > .card')
  const pane = ws.panes.at(node.getAttribute('data-pane'))
  if (!card || !pane) return []
  const box = card.getBoundingClientRect()
  const front = ws.tabs.find((one) => one.id === pane.activeTabId)
  const inside = (at) => at.x + at.width / 2 > box.x && at.x + at.width / 2 < box.right && at.y + at.height / 2 > box.y && at.y + at.height / 2 < box.bottom
  const shown = orden.pages.each().filter(([, one]) => one.shown && one.sent && one.sent.visible && !one.sent.away && inside(one.sent.pane)).map(([id]) => id)
  const tabs = ws.tabs.filter((one) => one.paneId === pane.id).map((one) => one.id)
  return [{ id: pane.id, front: front ? front.id : null, kind: front ? front.kind : null, shown, tabs,
    box: { x: box.x, y: box.y, width: box.width, height: box.height } }]
})
"""
ADDRESS = """
const box = [...document.querySelectorAll(`[data-pane="${%s}"] input[aria-label="Address"]`)].map((one) => one.getBoundingClientRect()).find((one) => one.width > 8)
return [box.x + box.width / 2, box.y + box.height / 2]
"""
WRITTEN = """
const at = document.activeElement
return at?.closest('[data-pane]')?.dataset.pane === %s && at.getAttribute('aria-label') === 'Address' && at.value === 'kkk' ? 'kkk' : null
"""
FIELD = "const at = document.activeElement; return at?.getAttribute('aria-label') === 'Address' ? at.value : null"
HELD = "return { overview: !!document.documentElement.dataset.overview || !!document.querySelector('.canvas .window'), still: orden.pages.still }"
STATE = """
const ws = orden.workspace
return { focus: document.hasFocus(), active: document.activeElement?.tagName, pane: ws.panes.focusedId, still: orden.pages.still,
  heard: (window.__driveHeard || []).slice(-30).map(([at, ...rest]) => [at - Date.now(), ...rest]),
  pages: orden.pages.each().map(([id, one]) => [id, one.live, one.frozen, one.onScreen, one.shown, one.place.veil === 'dozes', one.lent, one.sent && [one.sent.visible, one.sent.away, one.sent.cut, Math.round(one.sent.pane.x), Math.round(one.sent.pane.width)]]),
  covers: [...document.querySelectorAll('.orden-layer, .orden-bubble, .orden-screen, .orden-swipe, .cm-tooltip, .orden-scrim, [data-covers], [data-notices] > *')].map((one) => {
    const box = one.getBoundingClientRect()
    return [String(one.className).slice(0, 40), one.getAttribute('data-covers'), Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height), getComputedStyle(one).display, getComputedStyle(one).visibility]
  }) }
"""
LISTEN = (
    "window.__driveHeard = []; const note = (...one) => { __driveHeard.push([Date.now(), ...one]); __driveHeard.splice(0, __driveHeard.length - 80) };"
    "addEventListener('pointerdown', (event) => note('press', event.clientX, event.clientY, String(event.target?.className).slice(0, 40)), { capture: true });"
    "addEventListener('keydown', (event) => note('key', event.key), { capture: true });"
    "addEventListener('focus', () => note('focus')); addEventListener('blur', () => note('blur'));"
    "const inner = window.__TAURI_INTERNALS__; const invoke = inner.invoke.bind(inner);"
    "inner.invoke = (command, ...rest) => { if (!/^plugin:|^web_look|^web_shot/.test(command)) note('asked', command, JSON.stringify(rest[0] || {}).slice(0, 60)); return invoke(command, ...rest) }; return true"
)
def native_said(pid: int, at: tuple[int, int] | None) -> str:
    if sys.platform != "win32":
        return ""
    from ctypes import wintypes
    from probe_app import main_window
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.WindowFromPoint.restype = wintypes.HWND
    user32.WindowFromPoint.argtypes = [wintypes.POINT]
    user32.GetAncestor.restype = wintypes.HWND
    user32.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.GetDesktopWindow.restype = wintypes.HWND
    class Thread(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("flags", wintypes.DWORD), ("active", wintypes.HWND), ("focus", wintypes.HWND), ("capture", wintypes.HWND),
                    ("menu", wintypes.HWND), ("moving", wintypes.HWND), ("caret", wintypes.HWND), ("box", wintypes.RECT)]
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.c_void_p]
    user32.GetClassNameW.argtypes = [wintypes.HWND, ctypes.c_wchar_p, ctypes.c_int]
    user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    user32.IsWindowVisible.argtypes = [wintypes.HWND]
    user32.GetGUIThreadInfo.argtypes = [wintypes.DWORD, ctypes.POINTER(Thread)]
    def who(window: Any) -> str:
        if not window:
            return "none"
        name = ctypes.create_unicode_buffer(64)
        user32.GetClassNameW(window, name, 64)
        box = wintypes.RECT()
        user32.GetWindowRect(window, ctypes.byref(box))
        shown = "" if user32.IsWindowVisible(window) else " hidden"
        return f"{name.value}#{int(window) & 0xFFFFFF:x}({box.left},{box.top},{box.right},{box.bottom}){shown}"
    def chain(window: Any) -> str:
        found = []
        while window and len(found) < 6:
            found.append(who(window))
            window = user32.GetAncestor(window, 1)
            if window and window == user32.GetDesktopWindow():
                break
        return " < ".join(found)
    def thread(window: Any) -> str:
        info = Thread(size=ctypes.sizeof(Thread))
        if not window or not user32.GetGUIThreadInfo(user32.GetWindowThreadProcessId(window, None), ctypes.byref(info)):
            return "unknown"
        return f"flags {info.flags:x} active {who(info.active)} focus {chain(info.focus)} capture {who(info.capture)}"
    main = main_window(pid)
    under = user32.WindowFromPoint(wintypes.POINT(*at)) if at else None
    keys = "".join(name for code, name in ((0x11, "ctrl"), (0x10, "shift"), (0x12, "alt"), (0x01, "button")) if user32.GetAsyncKeyState(code) & 0x8000)
    return (
        f"under {chain(under)}; app thread {thread(main)}; under thread {thread(under) if under else 'none'};"
        f" front {who(user32.GetForegroundWindow())}; held [{keys}]"
    )
def engines(pid: int) -> list[tuple[int, int, int, int]]:
    if sys.platform != "win32":
        return []
    from ctypes import wintypes
    from probe_app import main_window
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    window = main_window(pid)
    if not window:
        return []
    found: list[int] = []
    def each(child: int, _lparam: int) -> bool:
        found.append(child)
        return True
    kind = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user32.EnumChildWindows(wintypes.HWND(window), kind(each), 0)
    client = wintypes.RECT()
    user32.GetClientRect(wintypes.HWND(window), ctypes.byref(client))
    whole = (client.right - client.left) * (client.bottom - client.top)
    shown: list[tuple[int, int, int, int]] = []
    for one in found:
        if (user32.GetParent(wintypes.HWND(one)) or 0) != window or not user32.IsWindowVisible(wintypes.HWND(one)):
            continue
        name = ctypes.create_unicode_buffer(128)
        user32.GetClassNameW(wintypes.HWND(one), name, 128)
        if name.value not in ("CefBrowserWindow", "Chrome_WidgetWin_1"):
            continue
        box = wintypes.RECT()
        user32.GetWindowRect(wintypes.HWND(one), ctypes.byref(box))
        if (box.right - box.left) * (box.bottom - box.top) >= whole * 0.9:
            continue
        shown.append((box.left, box.top, box.right, box.bottom))
    return shown
class Drive:
    def __init__(self, app: App, pid: int, tabs: dict[str, str], luck: random.Random, url: str) -> None:
        self.app, self.pid, self.tabs, self.luck, self.url = app, pid, tabs, luck, url
        self.read = switch.reader()
        self.pointer = front_drive.Pointer()
        self.native = ""
        self.pressed_at = 0.0
        self.on = to_screen(app)
        self.wrong: list[str] = []
        self.dead: dict[str, set[float]] = {}
        self.shut: dict[str, str] = {}
    def screen(self, x: float, y: float) -> tuple[int, int]:
        there = self.on(x, y)
        return round(there[0]), round(there[1])
    def name_of(self, tab: str | None) -> str | None:
        return next((name for name, one in self.tabs.items() if one == tab), self.shut.get(tab or "", tab))
    def panes(self) -> list[dict[str, Any]]:
        said = self.app.eval(PANES)
        return said if isinstance(said, list) else []
    def middle(self, pane: dict[str, Any], low: bool = False) -> tuple[int, int]:
        box = pane["box"]
        return self.screen(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * (0.7 if low else 0.5))
    def heard(self, since: float, wait: float, kind: str = "press", key: str | None = None) -> list[str]:
        return waited(lambda: [name for at, name, said in HEARD if at >= since and said.get("kind") == kind and said.get("key") == key] or None, wait, 0.02) or []
    def press(self, at: tuple[int, int]) -> tuple[str, str, list[str]]:
        self.pointer.move(*at)
        time.sleep(0.01)
        beside = (at[0] - 8, at[1] - 8)
        before = named(self.read(*beside))
        since = self.pressed_at = time.perf_counter()
        self.native = native_said(self.pid, at)
        self.pointer.press(True)
        time.sleep(0.02)
        self.pointer.press(False)
        after = named(self.read(*beside))
        return before, after, self.heard(since, 1.5 if before in COLOURS else 0.6)
    def why(self, since: float, at: tuple[int, int] | None, kind: str) -> str:
        late = self.heard(since, 5.0, kind)
        around = [
            f"{round((when - since) * 1000)} ms {name} {said.get('kind')}{' ' + str(said.get('key')) if said.get('key') else ''}{' buttons ' + str(said.get('buttons')) if 'buttons' in said else ''} {said.get('seen')}{' focused' if said.get('focus') else ''} #{said.get('n')}{' sent again' if said.get('why') else ''}"
            for when, name, said in HEARD
            if since - 3 <= when
        ]
        state = self.app.eval(STATE, 5)
        if isinstance(state, dict):
            state["heard"] = [one for one in state.get("heard", []) if isinstance(one, list) and one and one[0] > -((time.perf_counter() - since) * 1000 + 1500)]
        now = native_said(self.pid, at)
        again = ""
        if at is not None:
            _, _, got = self.press(at)
            again = f"; pressed again it reached {got or 'no page'}"
        return (
            f" [{kind} {'came late from ' + str(late) if late else 'never came'}; before it the system said {self.native};"
            f" after it {now}; the pages said {around[-24:]}; the app {json.dumps(state)[:4000]}{again}]"
        )
    def focused(self) -> dict[str, Any] | None:
        focus = self.app.eval("return orden.workspace.panes.focusedId")
        return next((one for one in self.panes() if one["id"] == focus), None)
    def told(self, name: str) -> str:
        self.app.eval(f"orden.workspace.activate({json.dumps(self.tabs[name])}); return true")
        return f"told to {name}"
    def click(self, at: tuple[int, int], held: float = 0.02) -> None:
        self.pointer.move(*at)
        time.sleep(0.03)
        self.pointer.press(True)
        time.sleep(held)
        self.pointer.press(False)
    def type_after(self, wait: float, *keys: str) -> None:
        time.sleep(wait)
        for key in keys:
            self.pointer.tap(key)
    def pressed(self, name: str) -> str:
        try:
            x, y = self.screen(*tab_press.tab_at(self.app.eval, tab_press.pick(self.tabs[name]), name, 2.0))
        except tab_press.Unpressable:
            return self.told(name)
        self.click((x, y))
        return f"pressed {name}"
    def overview(self) -> str:
        self.pointer.alt_alt()
        time.sleep(self.luck.choice([0.2, 0.5]))
        windows = self.app.eval(front_drive.WINDOWS)
        if not isinstance(windows, list) or not windows:
            self.pointer.escape()
            return "the overview, which never opened"
        one = self.luck.choice(windows)
        self.click(self.screen(one["x"], one["y"]))
        time.sleep(0.3)
        if self.app.eval("return !!document.querySelector('.canvas .window') || null") is True:
            self.pointer.escape()
        return "the overview"
    def closed(self) -> str:
        pane = self.focused()
        name = self.name_of(pane["front"]) if pane else None
        if name not in COLOURS:
            return self.told(self.luck.choice(list(COLOURS)))
        self.shut[self.tabs[name]] = name
        self.app.eval(f"orden.workspace.close({json.dumps(self.tabs[name])}, false); return true")
        self.dead.setdefault(name, set()).update(one.get("life") or 0 for _, who, one in HEARD if who == name)
        again = self.app.eval(f"return orden.workspace.openPage({json.dumps(self.url + name)}, 'behind')")
        if isinstance(again, str):
            self.tabs[name] = again
        return f"closed {name}"
    def step(self, number: int) -> str:
        how = self.luck.choice(["told", "pressed", "pressed", "keyed", "overview", "stepped", "closed", "froze"])
        to = self.luck.choice(list(self.tabs))
        if how == "froze":
            for name in COLOURS:
                if self.luck.random() < 0.5:
                    self.app.eval(f"orden.pages.freeze({json.dumps(self.tabs[name])}); return true")
            return self.told(to) + " with pages frozen"
        if how == "told":
            return self.told(to)
        if how == "pressed":
            return self.pressed(to)
        if how == "keyed":
            self.pointer.next_tab()
            return "Ctrl+Tab"
        if how == "overview":
            return self.overview()
        if how == "stepped":
            way = self.luck.choice(["goBack", "goForward"])
            self.app.eval(f"orden.workspace.{way}(); return true")
            return way
        return self.closed()
    def unsaid(self, pane: dict[str, Any]) -> str | None:
        front = self.name_of(pane["front"])
        heard = list(HEARD)
        for tab in pane.get("tabs", []):
            name = self.name_of(tab)
            if name not in COLOURS:
                continue
            dead = self.dead.get(name, set())
            lives = [one for _, who, one in heard if who == name and isinstance(one.get("n"), int) and (one.get("life") or 0) not in dead]
            if not lives and name != front:
                continue
            life = max((one.get("life") or 0 for one in lives), default=0)
            said = sorted({int(one["n"]): one for one in lives if (one.get("life") or 0) == life}.items())
            told = [one for _, one in said if one.get("kind") in ("seen", "painted")]
            last = max((at for at, one in enumerate(told) if one.get("kind") == "seen"), default=None)
            missing = sorted(set(range(1, said[-1][0] + 1)) - {n for n, _ in said}) if said else []
            story = f"{name} said {[(n, one.get('kind'), one.get('seen')) for n, one in said[-4:]]}, missing {missing[:8]}"
            if last is None:
                return f"{story}, never what it shows"
            if name != front and told[last].get("seen") != "hidden":
                return f"{story}, not hidden though {front} is in front"
            if name == front and told[last].get("seen") != "visible":
                return f"{story}, not visible though it is in front"
            if name == front and not any(one.get("kind") == "painted" for one in told[last:]):
                return f"{story}, not painted since it showed"
        return None
    def typed(self) -> list[str]:
        until = time.perf_counter() + ARRIVES
        got: list[str] = []
        while not got and time.perf_counter() < until:
            since = time.perf_counter()
            self.pointer.tap("j")
            got = self.heard(since, 0.3, "key", "j")
        return got
    def at_once(self, how: str, number: int) -> None:
        time.sleep(self.luck.choice([0.0, 0.02, 0.06, 0.12, 0.25]))
        pane = self.focused()
        if not pane:
            return
        held = self.app.eval(HELD)
        front = self.name_of(pane["front"])
        _, _, early = self.press(self.middle(pane, True))
        quiet = isinstance(held, dict) and not held.get("overview") and not held.get("still")
        if quiet and early and early[0] != front:
            self.wrong.append(f"switch {number}, {how}: right after it the pane had {front} in front and a press reached {early}" + self.why(self.pressed_at, self.middle(pane, True), "press"))
            return
        told = waited(lambda: (lambda one: one if one and self.unsaid(one) is None else None)(self.focused()), ARRIVES, 0.02)
        if not told:
            pane = self.focused()
            why = self.unsaid(pane) if pane else None
            if why is not None:
                self.wrong.append(f"switch {number}, {how}: the pane's pages did not say what they show: {why}")
            return
        pane = told
        front = self.name_of(pane["front"])
        if quiet and how.startswith("pressed") and front in COLOURS:
            keys = self.typed()
            if keys[:1] != [front]:
                self.wrong.append(f"switch {number}, {how}: once {front} stood in the pane a key typed reached {keys or 'no page'}")
        held = self.app.eval(HELD)
        before, after, got = self.press(self.middle(pane, True))
        if before != after or not isinstance(held, dict) or held.get("overview"):
            return
        if held.get("still"):
            self.wrong.append(f"switch {number}, {how}: the overview was gone but its pictures held the pages still, the pane showed {before} and a press reached {got or 'no page'}")
            return
        want = [before] if before in COLOURS else []
        if got[:1] != want:
            self.wrong.append(f"switch {number}, {how}: once its pages said what they show the pane showed {before} and a press reached {got or 'no page'}" + self.why(self.pressed_at, self.middle(pane, True), "press"))
    def settled(self, how: str, number: int) -> None:
        stop = time.perf_counter() + ARRIVES
        agreed: float | None = None
        seen: list[dict[str, Any]] = []
        native: list[tuple[int, int, int, int]] = []
        bad: list[str] = []
        while time.perf_counter() < stop:
            seen = self.panes()
            native = engines(self.pid)
            bad = []
            for pane in seen:
                want = [pane["front"]] if pane["kind"] == "web" else []
                if pane["shown"] != want:
                    bad.append(f"the app places {[self.name_of(one) for one in pane['shown']]} in the pane of {self.name_of(pane['front'])}")
                colour = named(self.read(*self.middle(pane)))
                if colour != (self.name_of(pane["front"]) if pane["kind"] == "web" else "other"):
                    bad.append(f"the pane of {self.name_of(pane['front'])} shows {colour}")
                if sys.platform == "win32":
                    left, top = self.screen(pane["box"]["x"], pane["box"]["y"])
                    right, bottom = self.screen(pane["box"]["x"] + pane["box"]["width"], pane["box"]["y"] + pane["box"]["height"])
                    inside = [one for one in native if left < (one[0] + one[2]) / 2 < right and top < (one[1] + one[3]) / 2 < bottom]
                    if len(inside) != len(want):
                        bad.append(f"the engine shows {len(inside)} pages in the pane of {self.name_of(pane['front'])}: {inside}")
            if bad:
                agreed = None
            elif agreed is None:
                agreed = time.perf_counter()
            elif time.perf_counter() - agreed >= STAYS:
                break
            time.sleep(0.05)
        if bad:
            self.wrong.append(f"switch {number}, {how}: {'; '.join(bad)}; panes {json.dumps(seen)}; engine windows {native}")
            return
        for pane in seen:
            before, after, got = self.press(self.middle(pane, True))
            want = [self.name_of(pane["front"])] if pane["kind"] == "web" else []
            if got[:1] != want:
                self.wrong.append(f"switch {number}, {how}: a press in the pane of {self.name_of(pane['front'])}, showing {before}, reached {got or 'no page'}" + self.why(self.pressed_at, self.middle(pane, True), "press"))
    def bars(self) -> None:
        for start, side in ((LEFT[0], RIGHT[0]), (RIGHT[0], LEFT[0]), (LEFT[0], LEFT[0]), (RIGHT[0], RIGHT[0])) * 2:
            what = f"the address over {side} pressed while {start} was in use"
            for name in (LEFT[0], RIGHT[0], start):
                self.told(name)
            since = time.perf_counter()
            if not waited(lambda: self.typed()[:1] == [start], ARRIVES, 0.05):
                self.wrong.append(f"{what}: before it no key typed reached {start}" + self.why(since, None, "focus"))
                continue
            pane = next(one for one in self.panes() if one["front"] == self.tabs[side])
            since = time.perf_counter()
            self.click(self.screen(*self.app.eval(ADDRESS % json.dumps(pane["id"]))), self.luck.choice([0.02, 0.1, 0.4]))
            self.type_after(self.luck.choice([0.1, 0.3]), "k", "k", "k")
            words = waited(lambda: self.app.eval(WRITTEN % json.dumps(pane["id"])) or None, 1.0, 0.05)
            if (got := self.heard(since, 0.3, "key", "k")) or words != "kkk":
                self.wrong.append(f"{what}: 3 keys typed reached {got or 'no page'}, and the field has {words}")
            self.pointer.escape()
            self.pointer.escape()
            if (keys := self.typed())[:1] != [side]:
                self.wrong.append(f"{what}: once it was left a key typed reached {keys or 'no page'}")
    def soon(self, rounds: int) -> None:
        lost: list[str] = []
        for name in (LEFT[0], RIGHT[0]):
            self.told(name)
            waited(lambda name=name: self.typed()[:1] == [name], ARRIVES, 0.05)
        for _ in range(rounds):
            used, other = self.luck.sample([LEFT[0], RIGHT[0]], 2)
            place = {self.name_of(one["front"]): one for one in self.panes()}
            field = self.screen(*self.app.eval(ADDRESS % json.dumps(place[used]["id"])))
            for what, at, to in (
                (f"{used} pressed", self.middle(place[used], True), used),
                (f"{other} pressed after {used}", self.middle(place[other], True), other),
                (f"the address over {used} pressed after {other}", field, "the app"),
                (f"{used} pressed after its address", self.middle(place[used], True), used),
            ):
                self.app.eval("window.__driveHeard.length = 0; return true")
                since = time.perf_counter()
                self.click(at, self.luck.choice([0.004, 0.02]))
                wait = self.luck.uniform(0.02, 0.06)
                self.type_after(wait, "Left")
                own = "return __driveHeard.some((one) => one[1] === 'key' && one[2] === 'ArrowLeft') || null"
                got = waited(lambda: (self.heard(since, 0.02, "key", "ArrowLeft") or [None])[0] or ("the app" if self.app.eval(own) is True else None), 1.0, 0.05)
                if got != to:
                    lost.append(f"{what}: a key typed {round(wait * 1000)} ms later reached {got or 'nobody'}")
        print(f"{len(lost)} of {rounds * 4} keys typed right after a press were lost", flush=True)
        self.wrong += lost
    def late(self, rounds: int) -> None:
        lost: list[str] = []
        side = RIGHT[0]
        for number in range(1, rounds + 1):
            pane = next(one for one in self.panes() if one["front"] == self.tabs[side])
            field = self.screen(*self.app.eval(ADDRESS % json.dumps(pane["id"])))
            self.told(side)
            waited(lambda: self.typed()[:1] == [side], ARRIVES, 0.05)
            since = time.perf_counter()
            self.pointer.tap("b")
            if not self.heard(since, ARRIVES, "key", "b"):
                self.wrong.append(f"busy page {number}: no key typed reached {side}" + self.why(since, None, "focus"))
                return
            since = time.perf_counter()
            self.click(self.middle(pane, True), 0.02)
            self.click(field, 0.02)
            typed = after = 0
            while after < 8 and time.perf_counter() - since < STUCK + ARRIVES:
                self.type_after(self.luck.uniform(0.04, 0.08), "k")
                typed += 1
                after += any(at >= since and name == side and said["kind"] == "press" for at, name, said in list(HEARD))
            words = waited(lambda typed=typed: self.app.eval(FIELD) == "k" * typed or None, 1.0, 0.05)
            astray = [name for at, name, said in list(HEARD) if at >= since and said["kind"] == "key" and said.get("key") == "k"]
            if after < 8:
                self.wrong.append(f"busy page {number}: {side} never told of the press on it")
            elif astray or not words:
                lost.append(f"busy page {number}: {typed} keys typed into the address over {side}, {len(astray)} reached a page, and the field has {self.app.eval(FIELD)}")
            self.pointer.escape()
            self.pointer.escape()
        print(f"in {len(lost)} of {rounds} rounds a busy page took the keys typed after another press", flush=True)
        self.wrong += lost
    def count(self) -> int:
        return self.app.eval("return orden.workspace.tabs.length")
    def itself(self, rounds: int) -> None:
        side = RIGHT[0]
        for number in range(1, rounds + 1):
            self.told(side)
            pane = waited(lambda: self.typed()[:1] == [side] and self.focused(), ARRIVES, 0.05)
            if not pane:
                self.wrong.append(f"page closing itself {number}: no key typed reached {side}")
                return
            at, tabs = self.middle(pane, True), self.count()
            self.pointer.tap("o")
            self.click(at, STAYS)
            if not waited(lambda: self.typed()[:1] == ["green"], ARRIVES, 0.05):
                self.wrong.append(f"page closing itself {number}: a page opened by a press on {side} did not get the keyboard, the keys reached {self.typed() or 'no page'}")
                return
            self.pointer.tap("c")
            self.click(at, STAYS)
            if not waited(lambda: len((self.focused() or {}).get("tabs", [])) == len(pane["tabs"]), ARRIVES, 0.05):
                self.wrong.append(f"page closing itself {number}: its tab stayed")
            elif not waited(lambda: self.typed()[:1] == [side], ARRIVES, 0.05):
                self.wrong.append(f"page closing itself {number}: its opener {side} did not get the keyboard, the keys reached {self.typed() or 'no page'}")
            BRIEF.clear()
            self.pointer.tap("a")
            self.click(at, STAYS)
            if not waited(lambda: BRIEF or None, ARRIVES, 0.05):
                self.wrong.append(f"page closing itself {number}: a page that closes at once was never asked for")
            elif not waited(lambda: self.count() == tabs, ARRIVES, 0.05):
                self.wrong.append(f"page closing itself {number}: the tab of a page that closes at once stayed")
            elif not waited(lambda: self.typed()[:1] == [side], ARRIVES, 0.05):
                self.wrong.append(f"page closing itself {number}: after a page that closed at once the keys reached {self.typed() or 'no page'}, not {side}")
        print(f"a page opened by a page closed itself {rounds} times after a press and {rounds} times at once, its tab with it", flush=True)
def opened(app: App, url: str) -> dict[str, str]:
    tabs: dict[str, str] = {}
    def page(name: str) -> None:
        tab = app.eval(f"return orden.workspace.openPage({json.dumps(url + name)})", 20)
        if not isinstance(tab, str):
            raise SystemExit(f"the {name} tab was not opened: {tab}")
        tabs[name] = tab
        box(app, tab)
    def note(name: str) -> None:
        tab = app.eval(f"orden.workspace.openBlank({json.dumps(name)}, {json.dumps('# ' + name + chr(10) + chr(10) + 'Words.' + chr(10))}); return orden.workspace.activeTabId")
        if not isinstance(tab, str):
            raise SystemExit(f"{name} was not opened: {tab}")
        tabs[name] = tab
    note("left note")
    for name in LEFT:
        page(name)
    note("right note")
    for name in RIGHT:
        page(name)
    moved = [tabs[name] for name in ("right note", *RIGHT)]
    right = app.eval(
        "const ws = orden.workspace; const one = ws.panes.split('row', ws.panes.focusedId); if (!one) return null;"
        f" for (const id of {json.dumps(moved)}) ws.moveTab(id, one.id); ws.activate({json.dumps(tabs[RIGHT[0]])}); return one.id"
    )
    if not isinstance(right, str):
        raise SystemExit(f"the pane was not split: {right}")
    placed = app.eval(f"const ws = orden.workspace; return Object.fromEntries(Object.entries({json.dumps(tabs)}).map(([name, id]) => [name, ws.tabs.find((one) => one.id === id)?.paneId]))")
    if not isinstance(placed, dict) or placed.get("yellow") != right or placed.get("red") == right:
        raise SystemExit(f"the tabs are not in the panes asked: {placed}")
    return tabs
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--switches", type=int, default=80)
    parser.add_argument("--seed", type=int, default=2124)
    parser.add_argument("--wrongs", type=int, default=3)
    parser.add_argument("--presses", type=int, default=30)
    parser.add_argument("--late", type=int, default=5)
    parser.add_argument("--itself", type=int, default=3)
def walk(app: Driven, args: argparse.Namespace) -> None:
    url = app.site(page, HEARD).url
    app.start()
    tabs = opened(app, url)
    app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|maximize', { label: 'main' }); return true")
    app.until("return (await window.__TAURI_INTERNALS__.invoke('plugin:window|is_maximized', { label: 'main' })) || null", 5)
    app.front()
    box(app, app.eval("return orden.workspace.activeTabId"))
    drive = Drive(app, app.pid, tabs, random.Random(args.seed), url)
    app.eval(LISTEN)
    drive.settled("at the start", 0)
    if drive.wrong:
        raise SystemExit(f"the drive cannot judge the panes: {drive.wrong[0]}")
    for number in range(1, args.switches + 1):
        if number % 20 == 0:
            app.front()
        before = len(drive.wrong)
        how = drive.step(number)
        drive.at_once(how, number)
        drive.settled(how, number)
        for one in drive.wrong[before:]:
            print(f"::error::{one}", flush=True)
        if len(drive.wrong) >= args.wrongs:
            break
        if number % 20 == 0:
            print(f"switch {number}: {how}, {len(drive.wrong)} wrong so far", flush=True)
    if not drive.wrong:
        drive.bars()
    if not drive.wrong:
        drive.soon(args.presses)
    if not drive.wrong:
        drive.late(args.late)
    if not drive.wrong:
        drive.itself(args.itself)
    app.wrong.extend(drive.wrong)
    failed = {name: said.get("failed") for _, name, said in HEARD if said.get("failed")}
    gaps = {}
    for _, name, said in HEARD:
        gaps.setdefault(name, set()).add(said.get("n"))
    missing = {name: sorted(set(range(1, max(ns) + 1)) - ns)[:10] for name, ns in gaps.items() if ns and max(ns) != len(ns)}
    again: dict[str, int] = {}
    for _, name, said in HEARD:
        if said.get("why"):
            key = f"{said.get('kind')} {said.get('seen')}: {said.get('why').rsplit(' ', 2)[0]}"
            again[key] = again.get(key, 0) + 1
    if app.wrong:
        print(f"the pages' reports that failed and were sent again: {failed or 'none'}; reports never heard: {missing or 'none'}", flush=True)
        print(f"reports sent again, by kind and why: {again or 'none'}", flush=True)
    else:
        print(f"each pane showed its front tab alone and took the press after each of {args.switches} switches", flush=True)
if __name__ == "__main__":
    run(walk, asked)
