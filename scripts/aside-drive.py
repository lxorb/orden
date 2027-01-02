from __future__ import annotations
import importlib
import json
import sys
import threading
import time
from typing import Any
from devtools import Session, targets
from native_app import Driven, Hand, box, free_port, middle, run, to_screen

GROUNDS = importlib.import_module("lent-drive").GROUNDS
PAGE = """<!doctype html><title>NAME</title><style>html,body{margin:0;height:100%;background:GROUND}</style>
<textarea style='position:fixed;inset:10%;width:80%;height:80%'></textarea>
<script>
window.keys = 0
window.presses = 0
addEventListener('keydown', () => keys++, true)
addEventListener('pointerdown', () => presses++, true)
fetch('/said', { method: 'POST', body: JSON.stringify({ kind: 'NAME ready' }) })
</script>"""
DRAWS = "new Promise((done) => { let n = 0; const turn = () => ++n < 30 ? requestAnimationFrame(turn) : done(n); requestAnimationFrame(turn); setTimeout(() => done(n), 1500) })"
CURE = (
    "window.handed = 0; addEventListener('focusin', (event) => { const at = event.target; if (at.localName !== 'embed' || !at.style.transform) return;"
    " handed++; const was = event.relatedTarget; if (was) was.focus({ preventScroll: true }); else at.blur() }, true); return true"
)


def walk(app: Driven, _: Any) -> None:
    debug = free_port()
    app.env["ORDEN_CEF_DEBUG_PORT"] = str(debug)

    def page(asked: Any) -> tuple[int, dict[str, Any], bytes]:
        name = asked.path.strip("/") or "red"
        return 200, {}, PAGE.replace("NAME", name).replace("GROUND", GROUNDS.get(name, "#888")).encode()

    site = app.site(page)
    app.start()
    app.space("One")
    tabs = {}

    def opened(name: str) -> None:
        since = len(site.said)
        tabs[name] = app.opened(site.url + name)
        site.heard(f"{name} ready", since, 40)
        box(app, tabs[name])
        time.sleep(0.5)

    for name in ("red", "green", "blue"):
        opened(name)
    app.front()
    one = app.eval("return orden.workspace.activeSpaceId")
    app.eval("await orden.workspace.addSpace('Two'); return true", 60)
    time.sleep(2)
    app.eval("[...document.querySelectorAll('button')].find((each) => each.textContent.trim() === 'Keep running')?.click(); return true")
    time.sleep(1)
    two = app.eval("return orden.workspace.activeSpaceId")
    opened("cyan")
    hand = Hand()

    def session(name: str) -> Session:
        return Session(next(each for each in targets(debug) if each.get("type") == "page" and str(each.get("url")).startswith(site.url + name)))

    def lends(names: tuple[str, ...], to: bool) -> None:
        for name in names:
            app.eval(f"orden.pages.of({json.dumps(tabs[name])}).put({{ lent: {json.dumps(to)} }}); return true")

    def pictures(when: str, names: tuple[str, ...]) -> None:
        for name in names:
            began = time.perf_counter()
            said = app.eval(
                f"return await Promise.race([window.__TAURI_INTERNALS__.invoke('web_shot', {{ tab: {json.dumps(tabs[name])}, quick: true }}).then((one) => String(one).length, String), new Promise((done) => setTimeout(() => done('no answer'), 5000))])",
                20,
            )
            took = round((time.perf_counter() - began) * 1000)
            tools = session(name)
            try:
                frames = tools.call("Runtime.evaluate", {"expression": DRAWS, "awaitPromise": True, "returnByValue": True}, 10).get("result", {}).get("value")
                began = time.perf_counter()
                try:
                    shot = len(tools.call("Page.captureScreenshot", {"format": "png"}, 4).get("data", ""))
                except Exception as why:
                    shot = type(why).__name__
                print("PICTURE", when, name, "web_shot", said, took, "ms; frames", frames, "; captured", shot, round((time.perf_counter() - began) * 1000), "ms", flush=True)
            finally:
                tools.close()

    def space(at: str) -> None:
        app.eval(f"await orden.workspace.showSpace({json.dumps(at)}); return true", 30)
        time.sleep(1)

    lends(("blue",), True)
    time.sleep(0.5)
    pictures("blue alone", ("blue",))
    lends(("blue",), False)
    time.sleep(0.5)
    lends(("blue", "green", "red"), True)
    time.sleep(0.5)
    pictures("lent in the other order", ("blue", "green", "red"))
    lends(("red", "green", "blue"), False)
    space(one)
    app.eval(f"orden.workspace.activate({json.dumps(tabs['green'])}); return true")
    time.sleep(1)
    space(two)
    lends(("red", "green", "blue"), True)
    time.sleep(0.5)
    pictures("green was in front", ("red", "green", "blue"))
    space(one)
    pictures("their own space is shown", ("red", "green", "blue"))
    space(two)
    pictures("and left again", ("red", "green", "blue"))

    app.eval("window.mine = 0; addEventListener('keydown', () => mine++, true); return true")

    def typing(when: str, many: int = 600) -> None:
        names = ("cyan", "red", "green", "blue")
        tools = {name: session(name) for name in names}
        for each in tools.values():
            each.value("keys = 0, presses = 0")
        app.eval("mine = 0; return true")
        hand.click(*to_screen(app)(*middle(box(app, tabs["cyan"]))))
        time.sleep(0.3)
        over = threading.Event()

        def presses() -> None:
            turn = 0
            while not over.is_set():
                name = names[1 + turn % 3]
                turn += 1
                for kind in ("mousePressed", "mouseReleased"):
                    tools[name].call("Input.dispatchMouseEvent", {"type": kind, "x": 200, "y": 200, "button": "left", "clickCount": 1})
                time.sleep(0.3)

        agent = threading.Thread(target=presses)
        agent.start()
        began = time.perf_counter()
        for turn in range(many):
            hand.tap("w")
            time.sleep(max(0, began + (turn + 1) * 0.02 - time.perf_counter()))
        took = time.perf_counter() - began
        over.set()
        agent.join()
        time.sleep(0.5)
        found = {name: each.value("[keys, presses]") for name, each in tools.items()}
        print("TYPED", when, many, "keys in", round(took, 1), "s; keys and presses", found, "interface", app.eval("return mine"), "handed back", app.eval("return window.handed ?? 0"), flush=True)
        for each in tools.values():
            each.close()
        astray = sum(found[name][0] for name in names[1:])
        if astray:
            app.wrong.append(f"{when}: {astray} of {many} keys of the person went into lent pages")

    typing("as it is")
    app.eval(CURE)
    typing("handed back")
    typing("handed back, once more")


if __name__ == "__main__":
    sys.exit(run(walk))
