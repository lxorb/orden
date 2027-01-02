#!/usr/bin/env python3
"""cures.py <program> [words]: what patch.py cures, tried on the running shell through DevTools.
Ends with 1 if a cure is missing. H.264 is told and never fails: it depends on the machine."""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request

import websocket

PORT = 9333
BOX = "(() => { const r = document.querySelector('embed').getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) })()"
OVERVIEW = "[...document.querySelectorAll('.strip .icon-button[aria-label=\"All tabs\"]')].find((e) => e.offsetWidth).click()"
CROSS = "[...document.querySelectorAll('.tab')].find((e) => e.innerText.includes('Video')).querySelector('.cross').click()"
TAB = "(() => { const one = [...document.querySelectorAll('.tab')].find((e) => e.innerText.includes('Video')); one?.click(); return !!one })()"


class Session:
    def __init__(self, target):
        self.socket = websocket.create_connection(target["webSocketDebuggerUrl"], timeout=30)
        self.count = 0

    def call(self, method, **params):
        self.count += 1
        self.socket.send(json.dumps({"id": self.count, "method": method, "params": params}))
        while True:
            answer = json.loads(self.socket.recv())
            if answer.get("id") == self.count:
                return answer.get("result", answer)

    def js(self, text, gesture=False):
        said = self.call("Runtime.evaluate", expression=text, awaitPromise=True, returnByValue=True, userGesture=gesture)
        return said.get("result", {}).get("value")


def targets():
    return json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5))


def until(ask, seconds=60):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if found := ask():
                return found
        except (OSError, websocket.WebSocketException):
            pass
        time.sleep(0.3)
    raise SystemExit("the shell did not get ready")


def find(part):
    return Session(until(lambda: next((one for one in targets() if part in one["url"]), None)))


missing = []


def told(name, right, *what):
    print("right  " if right else "MISSING", name, *what, flush=True)
    if not right:
        missing.append(name)


flags = [f"--remote-debugging-port={PORT}", "--remote-allow-origins=*"]
app = subprocess.Popen([*sys.argv[1:], *flags], env={**os.environ, "LAB_DATA": tempfile.mkdtemp()})
try:
    ui, page = find("lab://ui"), find("video.html")
    until(lambda: "this computer. " in (page.js("document.querySelector('#h264')?.textContent") or ""))
    print("H.264:", page.js("document.querySelector('#h264').textContent"))
    print("formats:", page.js("[...document.querySelectorAll('tbody tr')].map((e) => e.innerText.replaceAll('\\t', ' | ')).join('\\n')"), flush=True)

    layout, card = page.js("[innerWidth, innerHeight]"), ui.js(BOX)
    ui.js(OVERVIEW)
    time.sleep(1.5)
    small = ui.js(BOX)
    told("a small page keeps its layout", small[2] < card[2] and page.js("[innerWidth, innerHeight]") == layout, card[2:], "to", small[2:], "layout", layout)
    ui.js("document.querySelector('.overview-ground').click()")
    time.sleep(1.5)
    told("all tabs close again", ui.js(BOX) == card)

    x, y, wide, high = ui.js(BOX)
    x, y = x + wide / 2, y + high / 2
    ui.js("document.querySelector('embed').focus()")
    time.sleep(0.5)
    held = page.js("document.hasFocus()")
    ui.js("document.activeElement.blur()")
    time.sleep(0.5)
    if held:
        told("the interface gets the focus back", not page.js("document.hasFocus()"))
    else:
        print("not measured: the interface gets the focus back, as the page never had it")

    def fingers(kind, gap=None):
        points = [] if gap is None else [{"x": x - gap, "y": y, "id": 1}, {"x": x + gap, "y": y, "id": 2}]
        ui.call("Input.dispatchTouchEvent", type=kind, touchPoints=points)

    fingers("touchStart", 30)
    for gap in range(34, 110, 4):
        fingers("touchMove", gap)
        time.sleep(0.03)
    fingers("touchEnd")
    time.sleep(1)
    scales = [round(one.js("visualViewport.scale"), 2) for one in (page, ui)]
    told("a pinch enlarges the page alone", scales[0] > 1.2 and scales[1] == 1, "page", scales[0], "interface", scales[1])

    said = page.js("document.documentElement.requestFullscreen().then(() => 'given', (fault) => String(fault))", gesture=True)
    time.sleep(2)
    told("full screen without the focus", app.poll() is None and said == "given", said)
    page.js("void document.exitFullscreen().catch(() => {})")
    time.sleep(3)
    seen = [one.js("document.visibilityState") for one in (page, ui)]
    now = page.js("[innerWidth, innerHeight]")
    told("the full screen ends and nothing covers the window", seen == ["visible", "visible"] and now == layout, seen, now)

    page.js("globalThis.presses = 0; addEventListener('pointerdown', () => { presses++ }, true)")

    def pressed():
        had, (left, top, width, height) = page.js("presses"), ui.js(BOX)
        for kind in ("mousePressed", "mouseReleased"):
            ui.call("Input.dispatchMouseEvent", type=kind, x=left + width / 2, y=top + height / 2, button="left", clickCount=1)
        time.sleep(0.5)
        return page.js("presses") > had

    def keys():
        return ui.js("document.activeElement.tagName") == "EMBED" and page.js("document.hasFocus()")

    told("a press reaches the page", pressed())
    told("a press gives the page the keys", keys())
    ELEMENT = "globalThis.element ??= document.querySelector('embed'); "
    for how, away, again in (
        ("not displayed", "element.style.display = 'none'", "element.style.display = ''"),
        ("not visible", "element.style.visibility = 'hidden'", "element.style.visibility = ''"),
        ("taken out", "globalThis.around = element.parentElement; element.remove()", "around.append(element)"),
    ):
        ui.js(ELEMENT + away)
        time.sleep(1)
        ui.js(ELEMENT + again)
        time.sleep(1)
        told(f"the first press after the element was {how} gives the page the keys", pressed() and keys(), ui.js("document.activeElement.tagName"), page.js("document.hasFocus()"))
    ui.js("location.reload()")
    time.sleep(3)
    until(lambda: ui.js(TAB))
    time.sleep(2)
    now, again = page.js("[innerWidth, innerHeight]"), pressed()
    told("the id of a page asked for again gives the same page", now == layout and again, "layout", now, "press", again)

    ui.js(CROSS)
    time.sleep(3)
    told("closing a page", app.poll() is None and not any("video.html" in one["url"] for one in targets()))

    if ui.js("!!document.querySelector('embed')"):
        ui.socket.send(json.dumps({"id": 0, "method": "Page.crash"}))
        time.sleep(4)
        told("the process of the interface ends and the program goes on", app.poll() is None, "exit", app.poll())
        ui = find("lab://ui")
        ui.call("Page.reload")
        time.sleep(4)
        told("the interface shows a page again", ui.js("!!document.querySelector('embed')") and app.poll() is None)
    else:
        print("not measured: the process of the interface ends, as no page is open")
except (OSError, websocket.WebSocketException) as fault:
    told("the shell stays alive", False, repr(fault), "exit", app.poll())
finally:
    app.kill()
sys.exit(bool(missing))
