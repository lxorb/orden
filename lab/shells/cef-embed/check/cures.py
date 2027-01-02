#!/usr/bin/env python3
"""cures.py <check-shell> <folder for pictures>: what patch.py adds and cures, tried through DevTools on a page
that stands in another page. Ends with 1 if anything is missing."""
import base64
import ctypes
import http.server
import json
import pathlib
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

import websocket

PORT = 9333
UI = b"""<!doctype html><title>ui</title><body style="margin:0;height:100vh;overflow:hidden;background:#223">
<div id="card" style="position:fixed;left:40px;top:40px;width:800px;height:560px;transform-origin:0 0"></div><script>
const element = document.createElement('embed')
element.type = 'application/x-chromium-surface-embed'
element.dataset.contentId = prompt('id')
element.dataset.allowPinchZoom = ''
element.style.cssText = 'display:block;width:100%;height:100%;border:0'
card.append(element)
</script>"""
PAGE = b"""<!doctype html><title>page</title><body style="margin:0;height:100vh;background:#00c800"><script>
let presses = 0, sizes = 0
addEventListener('pointerdown', () => presses++, true)
addEventListener('resize', () => sizes++)
</script>"""
SIZE = "[innerWidth, innerHeight]"
MIDDLE = "(() => { const r = card.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()"


class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("content-type", "text/html")
        self.end_headers()
        self.wfile.write({"/ui": UI, "/page": PAGE}.get(self.path, b""))

    def log_message(self, *_):
        pass


class Session:
    def __init__(self, target):
        self.socket = websocket.create_connection(target["webSocketDebuggerUrl"], timeout=30)
        self.count = 0

    def send(self, method, **params):
        self.count += 1
        self.socket.send(json.dumps({"id": self.count, "method": method, "params": params}))

    def call(self, method, **params):
        self.send(method, **params)
        while True:
            answer = json.loads(self.socket.recv())
            if answer.get("id") == self.count:
                return answer.get("result", answer)

    def js(self, text, gesture=False):
        said = self.call("Runtime.evaluate", expression=text, awaitPromise=True, returnByValue=True, userGesture=gesture)
        return said.get("result", {}).get("value")


def targets():
    return json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5))


def soon(ask, seconds=10):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if found := ask():
                return found
        except (OSError, websocket.WebSocketException):
            pass
        time.sleep(0.2)
    return None


def find(path):
    found = soon(lambda: next((one for one in targets() if one["url"] == address + path), None), 60)
    if not found:
        raise SystemExit(f"{path} did not open, exit {app.poll()}")
    return Session(found)


def seen():
    """How many windows of the program the system shows. A dialog itself says it is visible in either case."""
    count = 0
    if sys.platform == "win32":
        from ctypes import wintypes

        user = ctypes.windll.user32

        def each(window, _):
            nonlocal count
            owner = wintypes.DWORD()
            user.GetWindowThreadProcessId(wintypes.HWND(window), ctypes.byref(owner))
            count += owner.value == app.pid and bool(user.IsWindowVisible(wintypes.HWND(window)))
            return True

        user.EnumWindows(ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)(each), 0)
        return count
    x11 = ctypes.CDLL("libX11.so.6")
    x11.XOpenDisplay.restype = ctypes.c_void_p
    display = ctypes.c_void_p(x11.XOpenDisplay(None))
    root, parent, windows, number = ctypes.c_ulong(), ctypes.c_ulong(), ctypes.POINTER(ctypes.c_ulong)(), ctypes.c_uint()
    x11.XDefaultRootWindow.restype = ctypes.c_ulong
    top = ctypes.c_ulong(x11.XDefaultRootWindow(display))
    x11.XQueryTree(display, top, ctypes.byref(root), ctypes.byref(parent), ctypes.byref(windows), ctypes.byref(number))
    for at in range(number.value):
        # XWindowAttributes: 136 bytes, map_state at 92, 2 is IsViewable.
        said = ctypes.create_string_buffer(256)
        x11.XGetWindowAttributes(display, ctypes.c_ulong(windows[at]), said)
        count += int.from_bytes(said[92:96], sys.byteorder) == 2
    x11.XCloseDisplay(display)
    return count


missing = []


def told(name, right, *what):
    print("right  " if right else "MISSING", name, *what, flush=True)
    if not right:
        missing.append(name)


out = pathlib.Path(sys.argv[2])
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
threading.Thread(target=server.serve_forever, daemon=True).start()
address = f"http://127.0.0.1:{server.server_port}"
app = subprocess.Popen(
    [sys.argv[1], f"--check={address}", f"--remote-debugging-port={PORT}", "--remote-allow-origins=*"],
    env={**os.environ, "CHECK_DATA": tempfile.mkdtemp()},
)
try:
    page, ui = find("/page"), find("/ui")

    def picture(name):
        (out / f"{name}.png").write_bytes(base64.b64decode(ui.call("Page.captureScreenshot", format="png").get("data", "")))

    def press():
        had, (x, y) = page.js("presses"), ui.js(MIDDLE)
        for kind in ("mousePressed", "mouseReleased"):
            ui.call("Input.dispatchMouseEvent", type=kind, x=x, y=y, button="left", clickCount=1)
        return bool(soon(lambda: page.js("presses") > had, 3))

    def keys():
        return bool(soon(lambda: ui.js("document.activeElement === element") and page.js("document.hasFocus()"), 3))

    told("the page is seen in the other one and has its size", soon(lambda: page.js(SIZE) == [800, 560]), page.js(SIZE))
    picture("start")
    told("a press reaches the page", press())
    told("a press gives the page the keys", keys())

    ui.js("document.activeElement.blur()")
    told("the page around gets the keys back", soon(lambda: not page.js("document.hasFocus()"), 3))

    for how, away, again in (
        ("not displayed", "element.style.display = 'none'", "element.style.display = 'block'"),
        ("not visible", "element.style.visibility = 'hidden'", "element.style.visibility = ''"),
        ("taken out", "element.remove()", "card.append(element)"),
    ):
        press()
        keys()
        sizes = page.js("sizes")
        ui.js(away)
        gone = soon(lambda: page.js("document.hidden"), 5)
        ui.js(again)
        back = soon(lambda: not page.js("document.hidden") and page.js(SIZE) == [800, 560], 5)
        told(f"a page whose element was {how} knows it and comes back", gone and back)
        if how == "not visible":
            told("a page whose element was not visible kept its size", page.js("sizes") == sizes)
        told(f"the first press after the element was {how} gives the page the keys", press() and keys(), ui.js("document.activeElement.tagName"), page.js("document.hasFocus()"))

    ui.js("card.style.transform = 'scale(0.25)'")
    time.sleep(1)
    told("a page shown small keeps its layout", page.js(SIZE) == [800, 560], page.js(SIZE))
    ui.js("card.style.transform = 'scale(0.0001)'")
    time.sleep(1)
    page.socket.settimeout(5)
    try:
        taken = base64.b64decode(page.call("Page.captureScreenshot", format="png").get("data", ""))
        size = [int.from_bytes(taken[at : at + 4], "big") for at in (16, 20)]
    except websocket.WebSocketTimeoutException:
        size = None
        page = find("/page")
    page.socket.settimeout(30)
    ratio = page.js("devicePixelRatio")
    told("a page too small to be seen gives a whole picture", size == [round(800 * ratio), round(560 * ratio)], size)
    ui.js("card.style.transform = ''")
    time.sleep(1)

    def fingers(kind, gap=None):
        points = [] if gap is None else [{"x": x - gap, "y": y, "id": 1}, {"x": x + gap, "y": y, "id": 2}]
        ui.call("Input.dispatchTouchEvent", type=kind, touchPoints=points)

    x, y = ui.js(MIDDLE)
    fingers("touchStart", 30)
    for gap in range(34, 110, 4):
        fingers("touchMove", gap)
        time.sleep(0.03)
    fingers("touchEnd")
    larger = soon(lambda: page.js("visualViewport.scale") > 1.2, 3)
    scales = [round(one.js("visualViewport.scale"), 2) for one in (page, ui)]
    told("a pinch enlarges the page alone", larger and scales[1] == 1, "page", scales[0], "around it", scales[1])

    ui.js("document.activeElement.blur()")
    said = page.js("document.documentElement.requestFullscreen().then(() => 'given', (fault) => String(fault))", gesture=True)
    time.sleep(2)
    told("full screen without the focus", app.poll() is None and said == "given", said)
    page.js("void document.exitFullscreen().catch(() => {})")
    told("the full screen ends", soon(lambda: page.js("!document.fullscreenElement") and page.js(SIZE) == [800, 560], 5), page.js(SIZE))
    told("nothing covers the window afterwards", [one.js("document.visibilityState") for one in (page, ui)] == ["visible", "visible"])

    ui.call("Page.reload")
    time.sleep(2)
    ui = find("/ui")
    told("the id of a page asked for again gives the same page", soon(lambda: page.js(SIZE) == [800, 560]) and press() and keys())

    ui.send("Page.crash")
    time.sleep(4)
    told("the process of the interface ends and the program goes on", app.poll() is None, "exit", app.poll())
    if app.poll() is None:
        find("/ui").call("Page.reload")
        time.sleep(2)
        ui = find("/ui")
        told("the page is seen again after that", soon(lambda: page.js("!document.hidden") and page.js(SIZE) == [800, 560]) and press() and keys())
        picture("end")
        if sys.platform != "darwin":
            before = seen()
            page.js("void setTimeout(print)", gesture=True)
            dialog = soon(lambda: next((one for one in targets() if one["url"].startswith("chrome://print")), None), 20)
            told("a dialog of the page stands in the window where the page is seen", dialog and soon(lambda: seen() > before, 5), before, seen())
            if dialog:
                shown = Session(dialog)
                for kind in ("rawKeyDown", "keyUp"):
                    shown.send("Input.dispatchKeyEvent", type=kind, key="Escape", code="Escape", windowsVirtualKeyCode=27)
            page.socket.settimeout(10)
            try:
                lives = page.js("1") == 1
            except websocket.WebSocketTimeoutException:
                lives = False
            told("the page goes on after the dialog", lives)
        ui.js("prompt('close')")
        told("closing a page", soon(lambda: not any(one["url"].endswith("/page") for one in targets())) and app.poll() is None)
except (OSError, websocket.WebSocketException) as fault:
    told("the shell stays alive", False, repr(fault), "exit", app.poll())
finally:
    app.kill()
sys.exit(bool(missing))
