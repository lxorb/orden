from __future__ import annotations
import base64
import json
import sys
import time
from typing import Any
from devtools import Session, targets
from native_app import Driven, Hand, box, free_port, middle, run, to_screen, waited

PAGE = """<!doctype html><title>NAME</title><style>html,body{margin:0;height:100%;background:GROUND}</style>
<textarea style='position:fixed;inset:10%;width:80%;height:80%'></textarea>
<script>
const say = (kind) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind: 'NAME ' + kind }) })
addEventListener('keydown', (e) => say('key ' + e.key), true)
addEventListener('pointerdown', () => say('pressed'), true)
addEventListener('wheel', () => say('wheel'), true)
say('ready')
</script>"""
GROUNDS = {"red": "#c80000", "green": "#00c800", "blue": "#0000c8", "cyan": "#00c8c8"}
DRAWS = "new Promise((done) => { let n = 0; const turn = () => ++n < 5 ? requestAnimationFrame(turn) : done(n); requestAnimationFrame(turn); setTimeout(() => done(n), 2000) })"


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
    app.eval("await orden.workspace.addSpace('Two'); return true", 60)
    time.sleep(2)
    app.eval("[...document.querySelectorAll('button')].find((each) => each.textContent.trim() === 'Keep running')?.click(); return true")
    time.sleep(1)
    opened("cyan")
    hand = Hand()
    hand.click(*to_screen(app)(*middle(box(app, tabs["cyan"]))))
    time.sleep(0.5)

    def asked(name: str, when: str, lent: bool) -> None:
        found = next(one for one in targets(debug) if one.get("type") == "page" and str(one.get("url")).startswith(site.url + name))
        tools = Session(found)
        try:
            seen = tools.value("document.visibilityState + ' ' + innerWidth + ' x ' + innerHeight")
            drew = tools.call("Runtime.evaluate", {"expression": DRAWS, "awaitPromise": True, "returnByValue": True}, 10)
            frames = drew.get("result", {}).get("value", drew)
            print("LENT", when, name, seen, "frames", frames, flush=True)
            if not lent:
                if not str(seen).startswith("hidden"):
                    app.wrong.append(f"{when}: {name} is given back and is {seen}")
                return
            if not str(seen).startswith("visible"):
                app.wrong.append(f"{when}: {name} is lent and is {seen}")
            began = time.perf_counter()
            try:
                shot = tools.call("Page.captureScreenshot", {"format": "png"}, 6)
                data = shot.get("data") or shot.get("result", {}).get("data")
                size = len(base64.b64decode(data)) if data else 0
            except Exception as why:
                size = 0
                print("  no picture:", type(why).__name__, flush=True)
            print("  picture", size, "bytes after", round((time.perf_counter() - began) * 1000), "ms", flush=True)
            if not size:
                app.wrong.append(f"{when}: {name} is lent and gives no picture")
            since = len(site.said)
            for kind in ("mousePressed", "mouseReleased"):
                tools.call("Input.dispatchMouseEvent", {"type": kind, "x": 200, "y": 200, "button": "left", "clickCount": 1})
            tools.call("Input.dispatchKeyEvent", {"type": "keyDown", "key": "q", "text": "q"})
            tools.call("Input.dispatchKeyEvent", {"type": "keyUp", "key": "q"})
            if not site.heard(f"{name} pressed", since, 5):
                app.wrong.append(f"{when}: {name} is lent and heard no press")
            if not site.heard(f"{name} key q", since, 5):
                app.wrong.append(f"{when}: {name} is lent and heard no key")
        finally:
            tools.close()

    def person(when: str) -> None:
        since = len(site.said)
        hand.tap("w")
        waited(lambda: any("key w" in str(one["kind"]) for one in site.said[since:]) or None, 4)
        heard = [str(one["kind"]) for one in site.said[since:]]
        print("PERSON", when, heard, app.eval("return document.activeElement?.tagName"), flush=True)
        if heard != ["cyan key w"]:
            app.wrong.append(f"{when}: the person's key w was heard by {heard}, not by cyan alone")

    def lends(names: tuple[str, ...], to: bool) -> None:
        for name in names:
            app.eval(f"orden.pages.of({json.dumps(tabs[name])}).put({{ lent: {json.dumps(to)} }}); return true")
        time.sleep(1)

    places = (
        "return [...document.querySelectorAll('embed')].map((one) => { const at = one.getBoundingClientRect();"
        " return [one.dataset.contentId.slice(0, 4), one.parentElement.className || 'shelf', one.offsetWidth, one.offsetHeight, Math.round(at.x), Math.round(at.y), getComputedStyle(one).visibility] })"
    )
    person("nothing lent")
    for turn in range(3):
        lends(("red", "green", "blue"), True)
        print("PLACES", app.eval(places), flush=True)
        person(f"{turn}: three lent")
        for name in ("red", "green", "blue"):
            asked(name, f"{turn}: three lent", True)
        person(f"{turn}: three lent and used")
        lends(("green",), False)
        asked("green", f"{turn}: one given back", False)
        asked("blue", f"{turn}: one given back", True)
        lends(("red", "blue"), False)
        person(f"{turn}: all given back")


if __name__ == "__main__":
    sys.exit(run(walk))
