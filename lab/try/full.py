"""full.py <program>: a page enters and leaves the full screen on Windows; who answers, and which windows show."""
import ctypes
import json
import subprocess
import sys
import time
import urllib.request
from ctypes import wintypes

import mss
import mss.tools
import websocket

PORT = 9333
user = ctypes.windll.user32


def targets():
    return json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5))


def find(part):
    for _ in range(120):
        try:
            for one in targets():
                if part in one["url"]:
                    return one
        except OSError:
            pass
        time.sleep(0.5)
    raise SystemExit("no " + part)


def ask(target, text, gesture=False, wait=6):
    try:
        socket = websocket.create_connection(target["webSocketDebuggerUrl"], timeout=wait)
        socket.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": {"expression": text, "returnByValue": True, "userGesture": gesture}}))
        answer = json.loads(socket.recv())
        socket.close()
        return answer["result"]["result"].get("value")
    except Exception as fault:
        return f"NO ANSWER {type(fault).__name__}"


def windows(pid):
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(window, _):
        owner = wintypes.DWORD()
        user.GetWindowThreadProcessId(window, ctypes.byref(owner))
        if owner.value == pid:
            name, title, box = ctypes.create_unicode_buffer(80), ctypes.create_unicode_buffer(80), wintypes.RECT()
            user.GetClassNameW(window, name, 80)
            user.GetWindowTextW(window, title, 80)
            user.GetWindowRect(window, ctypes.byref(box))
            if name.value.startswith("Chrome_WidgetWin") and box.right - box.left > 100:
                hung = user.IsHungAppWindow(window)
                found.append((bool(user.IsWindowVisible(window)), title.value[:30], box.left, box.top, box.right - box.left, box.bottom - box.top, "hung" if hung else ""))
        return True

    user.EnumWindows(each, 0)
    return sorted(found, reverse=True)


STATE = "JSON.stringify([!!document.fullscreenElement, innerWidth, innerHeight, document.visibilityState, document.hasFocus()])"
app = subprocess.Popen([sys.argv[1], f"--remote-debugging-port={PORT}", "--remote-allow-origins=*", "--disable-features=LocalNetworkAccessChecks"])
shots = 0


def look(name):
    global shots
    shots += 1
    print(f"== {name}")
    print("   page", ask(page, STATE))
    print("   ui  ", ask(ui, STATE + " + document.body.dataset.full"))
    for one in windows(app.pid):
        print("   window", one, flush=True)
    with mss.mss() as screen:
        picture = screen.grab(screen.monitors[0])
        mss.tools.to_png(picture.rgb, picture.size, output=f"shot-{shots}-{name.replace(' ', '-')}.png")


try:
    ui, page = find("lab://ui"), find("video.html")
    time.sleep(12)
    for how in ("focus", "no focus"):
        ask(ui, "document.querySelector('embed').focus()" if how == "focus" else "document.activeElement.blur()")
        time.sleep(1)
        look(how + " before")
        ask(page, "document.documentElement.requestFullscreen().then(() => (window.said = 'given'), (fault) => (window.said = String(fault)))", gesture=True)
        time.sleep(3)
        look(how + " full")
        print("   said", ask(page, "window.said"))
        ask(page, "document.exitFullscreen().then(() => (window.left = 'left'), (fault) => (window.left = String(fault)))")
        time.sleep(3)
        look(how + " after")
        print("   left", ask(page, "window.left"))
finally:
    app.kill()
