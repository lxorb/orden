from __future__ import annotations
import ctypes
import http.server
import json
import sys
import time
from typing import Any
from fresh_app import places
from native_app import Driven, Hand, box, middle, paced, run, to_screen, waited

PAGE = b"<!doctype html><title>a page</title><p>a page"
STORM = (
    b"<!doctype html><title>a storm</title><script>let n = 0; const every = setInterval(() => {"
    b" for (let i = 0; i < 20; i++) window.open(location.origin + '/opened' + n++);"
    b" if (n >= 400) { clearInterval(every); document.title = 'over' } }, 1)</script><p>a storm"
)
STEP = (
    "<!doctype html><title>%s</title><body style='margin:0;height:100vh'><p>%s<script>addEventListener('pageshow', () => requestAnimationFrame(() =>"
    " fetch('/said', { method: 'POST', body: JSON.stringify({ kind: document.title }) })))</script>"
)
TABS = 3
WATCHED = 10
SWIPES_APART = 0.6
WAYS = ("the bar's arrows", "Alt+Left and Alt+Right", "the mouse's back and forward buttons", "a sideways swipe")
ARROW = "[...document.querySelectorAll('.webbar button[aria-label=%s]')].find((one) => one.checkVisibility({ visibilityProperty: true }))"
def window_answers(pid: int) -> str | None:
    if sys.platform != "win32":
        return None
    from ctypes import wintypes
    from probe_app import main_window
    hwnd = main_window(pid)
    if not hwnd:
        return "the app has no window"
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    result = wintypes.DWORD()
    return None if user32.SendMessageTimeoutW(hwnd, 0, 0, 0, 0x0002, 3000, ctypes.byref(result)) else "the window does not answer Windows"
def watched(app: Driven, count: int) -> str:
    live = False
    for beat in paced(WATCHED * 2, 0.5):
        said = app.answer(f"orden.pages.each().filter(([, page]) => page.live).length >= {count}")
        live = live or said.get("value") is True
        if why := said.get("error") or window_answers(app.pid):
            return f"web tab {count}, look {beat} after it opened: {why}"
    print(f"web tab {count}: answered for {WATCHED} s, its page up: {live}", flush=True)
    return "" if live else f"web tab {count}: its page never came up in {WATCHED} s"
class Sides(Hand):
    def back_key(self, back: bool) -> None:
        key, scan = (0x25, 0x4B) if back else (0x27, 0x4D)
        for one in ((0x12, 0x38, 0), (key, scan, 0x1), (key, scan, 0x3), (0x12, 0x38, 0x2)):
            self.u.keybd_event(*one, 0)
    def side(self, back: bool) -> None:
        for flags in (0x0080, 0x0100):
            self._send(0, dx=0, dy=0, data=1 if back else 2, flags=flags, time=0, extra=0)
    def sideways(self, back: bool) -> None:
        time.sleep(SWIPES_APART)
        for _ in paced(30, 0.012):
            self._send(0, dx=0, dy=0, data=(-40 if back else 40) & 0xFFFFFFFF, flags=0x01000, time=0, extra=0)
def stepped(app: Driven, tab: str, want: str, arrows: tuple[bool, bool] | None = None) -> str:
    said: list[Any] = [None]
    def there() -> bool:
        said[0] = app.eval(
            f"const p = orden.pages.of({json.dumps(tab)});"
            f" const look = await window.__TAURI_INTERNALS__.invoke('web_look', {{ tab: {json.dumps(tab)} }}).then((l) => l.url, (e) => 'no look: ' + e);"
            " return { url: p.url, look, arrows: [p.back, p.forward] }"
        )
        at = said[0] if isinstance(said[0], dict) else {}
        return all(str(at.get(one)).endswith(want) for one in ("url", "look")) and arrows in (None, tuple(at["arrows"]))
    if waited(there, 8):
        return ""
    return f"the tab shows {said[0]}" + ("" if arrows is None else f", its arrows should be lit {arrows}")
def steps(app: Driven, url: str, said: list[Any], asked: list[str]) -> None:
    hand = Sides() if sys.platform == "win32" else None
    tab = app.opened(url + "step")
    mine = json.dumps(tab)
    if why := stepped(app, tab, "step", (False, False)):
        raise SystemExit(f"the page to step along did not load: {why}")
    app.eval(f"orden.workspace.goBack({mine}); return true")
    time.sleep(2)
    if why := stepped(app, tab, "step", (False, False)):
        app.wrong.append(f"back on a tab's first page leaves it: {why}")
    for step, past in (("reload", False), ("fresh", True)):
        asked.clear()
        app.eval(f"orden.pages.step({mine}, {json.dumps(step)}); return true")
        rule = waited(lambda: asked[:1] or None, 10)
        if not rule or ("no-cache" in rule[0]) != past:
            app.wrong.append(f"the step '{step}' asked with the cache rule {rule}, past the cache wanted: {past}")
    def ready(page: str, since: int) -> None:
        if not waited(lambda: {"kind": page} in said[since:], 10):
            raise SystemExit(f"{page} was shown and never said it was drawn")
    for number, way in enumerate(WAYS if hand else WAYS[:1]):
        here, there = f"step{number}a", f"step{number}b"
        since = len(said)
        app.eval(f"orden.pages.go({mine}, {json.dumps(url + here)}); return true")
        if why := stepped(app, tab, here):
            app.wrong.append(f"{way}: the first page did not load: {why}")
            continue
        app.eval(f"orden.pages.go({mine}, {json.dumps(url + f'hop{number}')}); return true")
        if why := stepped(app, tab, there, (True, False)):
            app.wrong.append(f"{way}: the second page did not load: {why}")
            continue
        ready(there, since)
        at, on = middle(box(app, tab)), to_screen(app)
        for back, want, arrows in ((True, here, (True, True)), (False, there, (True, False))):
            since = len(said)
            if hand is None:
                app.eval(f"{ARROW % ('Back' if back else 'Forward')}.click(); return true")
            elif way == WAYS[0]:
                arrow = app.eval(f"const b = {ARROW % ('Back' if back else 'Forward')}.getBoundingClientRect(); return {{ x: b.x, y: b.y, width: b.width, height: b.height }}")
                hand.click(*on(*middle(arrow)))
            elif way == WAYS[1]:
                hand.click(*on(*at))
                hand.back_key(back)
            else:
                hand.move(*on(*at))
                (hand.side if way == WAYS[2] else hand.sideways)(back)
            if why := stepped(app, tab, want, arrows):
                app.wrong.append(f"{way}, {'back' if back else 'forward'}: {why}")
                break
            print(f"{way}: {'back' if back else 'forward'} went to {want}", flush=True)
            ready(want, since)
def reopened(app: Driven, url: str) -> None:
    for number, wait in enumerate((0, 5, 15, 30, 45, 60, 90, 120) * 2):
        said = app.eval(
            f"const tab = 'again{number}'; const invoke = window.__TAURI_INTERNALS__.invoke; const since = performance.now();"
            " const open = (url) => invoke('web_open', { tab, url, pane: { x: -5000, y: 0, width: 600, height: 400 }, revived: { place: null, trail: [], at: 0 }, profile: {}, ground: null }).then(() => true, () => false);"
            f" const first = open({json.dumps(url + 'first')});"
            f" while (performance.now() - since < {wait}) await new Promise(requestAnimationFrame);"
            f" do await invoke('web_close', {{ tab, keep: false }}); while (!await open({json.dumps(url + 'second')}) && performance.now() - since < 20000);"
            " await first; const took = Math.round(performance.now() - since); let at = ''; while (performance.now() - since < took + 1500) at = await invoke('web_look', { tab }).then((one) => one.url, String);"
            " await invoke('web_close', { tab, keep: false }); return [took, at]",
            40,
        )
        print(f"closed {wait} ms after it was asked for and opened again: {said}", flush=True)
        if not isinstance(said, list) or said[0] > 5000 or not str(said[1]).endswith("/second"):
            app.wrong.append(f"a tab closed {wait} ms after its page was asked for and opened again at another address: {said}")
def walk(app: Driven, args: Any) -> None:
    asked: list[str] = []
    def page(handler: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
        name = handler.path[1:]
        if name == "step":
            asked.append(handler.headers.get("cache-control", ""))
        body = STORM if name == "storm" else PAGE
        if name.startswith("step"):
            body = (STEP % (name, name)).encode()
        if name.startswith("hop"):
            body = f"<!doctype html><script>location.replace('/step{name[3:]}b')</script>".encode()
        return 200, {"cache-control": "no-store"}, body
    site = app.site(page)
    app.start()
    said = app.answer("orden.workspace.openBlank('One', '# One\\n\\nSome words.'); return true", 20)
    if said.get("value") is not True:
        raise SystemExit(f"no note was opened: {said}")
    if why := window_answers(app.pid):
        raise SystemExit(f"before any web tab: {why}")
    try:
        for count in range(1, TABS + 1):
            app.front()
            app.opened(f"{site.url}{count}")
            if why := watched(app, count):
                raise SystemExit(why)
        steps(app, site.url, site.said, asked)
        reopened(app, site.url)
        before = app.eval("return orden.workspace.tabs.length", 20)
        tab = app.opened(f"{site.url}storm")
        if app.until(f"return orden.pages.of({json.dumps(tab)}).title === 'over' || null", 30) is not True:
            raise SystemExit("the page that opens 400 windows never got through them")
        time.sleep(2)
        after = app.eval("return orden.workspace.tabs.length", 20)
        if not isinstance(before, int) or after != before + 1:
            app.wrong.append(f"400 window.open calls without a gesture: {before} tabs became {after}, not {before} + the storm's own")
        if why := window_answers(app.pid):
            app.wrong.append(f"after the window.open storm: {why}")
    finally:
        log = places(args.identifier)["logs"] / "orden.log"
        stalls = [line for line in log.read_text(encoding="utf-8", errors="replace").splitlines() if "stall" in line] if log.is_file() else []
        print("\n".join(stalls[-20:]), flush=True)
if __name__ == "__main__":
    run(walk)
