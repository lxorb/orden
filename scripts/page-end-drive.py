from __future__ import annotations
import ctypes
import json
import sys
from collections.abc import Callable
from typing import Any
from devtools import WINDOW, Session, crash, targets
from fresh_app import ended, fresh, reports_of
from native_app import Driven, Hand, box, children, free_port, middle, press, run, to_screen, waited

PAGE = (
    "<!doctype html><title>page</title><body style='margin:0;height:100vh'><textarea style='width:90vw;height:90vh'></textarea>"
    "<script>const said = (kind) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind }) });"
    "for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, () => said(kind), { capture: true });"
    "said('ready')</script>"
).encode()
EARS = (
    "window.__heard = []; if (!window.__hearing) { window.__hearing = true;"
    " for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, (e) => window.__heard.push(kind), true) } return true"
)
KILLS = 3
def reports(identifier: str) -> dict[str, dict[str, Any]]:
    said: dict[str, dict[str, Any]] = {}
    for one in reports_of(identifier).glob("*.json"):
        try:
            report = json.loads(one.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if "page ended" in str(report.get("summary")):
            said[one.name] = report
    return said
def let_go(pid: int) -> int:
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.TerminateProcess.argtypes = [wintypes.HANDLE, wintypes.UINT]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    ended_well = 0
    for one in (child for child, kind in children(pid) if kind == "renderer"):
        handle = kernel.OpenProcess(0x1, False, one)
        if handle:
            ended_well += bool(kernel.TerminateProcess(handle, 0))
            kernel.CloseHandle(handle)
    return ended_well
def walk(app: Driven, args: Any) -> None:
    debug = free_port()
    app.env["ORDEN_CEF_DEBUG_PORT"] = str(debug)
    site = app.site(PAGE)
    other = site.url.replace("127.0.0.1", "localhost")
    before = set(reports(args.identifier))
    def told() -> list[Any] | None:
        return [(one.get("summary"), one.get("reason")) for name, one in reports(args.identifier).items() if name not in before] or None
    def arrived(url: str) -> str:
        since = len(site.said)
        tab = app.opened(url)
        if not site.heard("ready", since, 30):
            raise SystemExit("the page never said it was ready")
        return tab
    app.start()
    tab = arrived(site.url)
    over = f"return orden.pages.of({json.dumps(tab)}).life.at === 'over' || null"
    for here, there in [(site.url, other), (other, site.url)] * 3:
        page = next((one for one in targets(debug) if one.get("type") == "page" and str(one.get("url")).startswith(here)), None)
        if page is None:
            raise SystemExit(f"no page at {here} among {[one.get('url') for one in targets(debug)]}")
        since = len(site.said)
        tools = Session(page)
        tools.call("Runtime.evaluate", {"expression": f"location.href = {json.dumps(there)}"})
        tools.close()
        if not site.heard("ready", since, 30):
            raise SystemExit(f"the page never arrived at {there}")
    closing = arrived(other)
    box(app, closing)
    app.eval(f"orden.workspace.close({json.dumps(closing)}); orden.workspace.activate({json.dumps(tab)}); return true")
    if said := waited(lambda: told() or app.eval(over), 5):
        app.wrong.append(f"a page that went on to another site or a tab that was closed was taken for a page that ended: {said}")
    at = to_screen(app)(*middle(box(app, tab)))
    hand = Hand() if sys.platform != "darwin" else None
    app.front()
    def clicked(when: str) -> None:
        since = len(site.said)
        if hand:
            hand.click(*at)
            print("UNDER", hand.under(), app.pid, flush=True)
            if not site.heard("pointerdown", since):
                raise SystemExit(f"the page never heard a click at {at}, {when}; {hand.under()}, and the app is process {app.pid}")
    clicked("before its renderer ended")
    app.eval(EARS)
    crash(debug, site.url)
    if app.until(over, 15) is not True:
        app.wrong.append("the tab never said its page crashed")
    card = "return [...document.querySelectorAll('.card .name')].some((one) => one.textContent.includes('This page crashed')) || null"
    if app.until(card, 10) is not True:
        app.wrong.append("the tab never showed that its page crashed")
    since = len(site.said)
    if hand:
        if app.until("return document.hasFocus() || null", 5) is not True:
            app.wrong.append("the app never took the keyboard from the page that had ended")
        for down in (True, False):
            hand.key("k", down)
        if app.until("return window.__heard.includes('keydown') || null", 3) is not True:
            app.wrong.append("a key pressed once the page had ended reached neither the page nor the app")
        hand.click(*at)
        if app.until("return window.__heard.includes('pointerdown') || null", 3) is not True:
            app.wrong.append(f"a click at {at}, where the page had been, reached neither the page nor the app")
        if late := site.said[since:]:
            app.wrong.append(f"the ended page heard {late}")
    press(app, ".card .orden-button:not(.is-quiet)", f"const p = orden.pages.of({json.dumps(tab)}); return p.life.at !== 'over' && p.live && p.shown", 30)
    if not site.heard("ready", since, 30):
        raise SystemExit("the page never came back after Reload")
    box(app, tab)
    clicked("after it came back")
    def window_ended(how: str, end: Callable[[], object]) -> None:
        app.eval("window.__before = true; return true")
        end()
        if app.until("return orden.workspace && !window.__before ? true : null", 60) is not True:
            app.wrong.append(f"the window's own page never came back after {how}")
    for when in ("ended", "ended again once it was back"):
        window_ended(f"its renderer {when}", lambda: crash(debug, *WINDOW))
    print(f"the window came back with the web tab: {app.eval(f'return orden.workspace.tabs.some((one) => one.id === {json.dumps(tab)})')}", flush=True)
    if sys.platform != "win32":
        return
    def engine_lets_go() -> None:
        if not let_go(app.pid):
            raise SystemExit("no page's process could be ended")
    window_ended("the engine let its process go", engine_lets_go)
    ended(app.process)
    for turn in range(KILLS):
        assert app.config is not None
        fresh(app.config)
        app.start()
        box(app, arrived(site.url))
        before |= set(reports(args.identifier))
        ended(app.process)
        if said := waited(told, 4):
            app.wrong.append(f"ending the whole app from outside, {turn + 1} of {KILLS}, left reports of pages that ended: {said}")
if __name__ == "__main__":
    run(walk)
