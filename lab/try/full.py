"""full.py <program>: what a page opens outside itself on Windows, and which window has the keyboard."""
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
            if user.IsWindowVisible(window):
                found.append((name.value, title.value[:30], box.left, box.top, box.right - box.left, box.bottom - box.top, "in front" if user.GetForegroundWindow() == window else ""))
        return True

    user.EnumWindows(each, 0)
    return sorted(found, reverse=True)


app = subprocess.Popen([sys.argv[1], f"--remote-debugging-port={PORT}", "--remote-allow-origins=*", "--disable-features=LocalNetworkAccessChecks"])


class Threads(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("flags", wintypes.DWORD), ("active", wintypes.HWND), ("focus", wintypes.HWND), ("capture", wintypes.HWND),
                ("menu", wintypes.HWND), ("move", wintypes.HWND), ("caret", wintypes.HWND), ("box", wintypes.RECT)]


def named(window):
    if not window:
        return None
    kind, title, box = ctypes.create_unicode_buffer(80), ctypes.create_unicode_buffer(80), wintypes.RECT()
    user.GetClassNameW(window, kind, 80)
    user.GetWindowTextW(window, title, 80)
    user.GetWindowRect(window, ctypes.byref(box))
    return kind.value, title.value, box.left, box.top, box.right, box.bottom


def look(name):
    print(f"== {name}")
    for one in windows(app.pid):
        print("   window", one, flush=True)
    front = user.GetForegroundWindow()
    print("   window in front", named(front))
    about = Threads(size=ctypes.sizeof(Threads))
    main = max(windows(app.pid), key=lambda one: one[4])
    thread = user.GetWindowThreadProcessId(user.FindWindowW(main[0], main[1]), None)
    user.GetGUIThreadInfo(thread, ctypes.byref(about))
    print("   window active", named(about.active))
    print("   window with focus", named(about.focus), flush=True)


try:
    ui, page = find("lab://ui"), find("video.html")
    time.sleep(12)
    ask(ui, "document.querySelector('embed').focus()")
    time.sleep(1)
    look("before")
    ask(page, "document.documentElement.requestFullscreen()", gesture=True)
    time.sleep(1)
    look("full after 1 s")
    time.sleep(8)
    look("full after 9 s")
    print("   page", ask(page, "document.hasFocus()"), "ui", ask(ui, "[document.hasFocus(), document.activeElement.tagName].join()"))
finally:
    app.kill()
