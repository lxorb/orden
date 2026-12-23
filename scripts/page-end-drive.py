from __future__ import annotations
import argparse
import http.server
import json
import os
import pathlib
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any
from devtools import Session, targets
from fresh_app import ended, fresh
from native_app import INNER, App, children, config_of, endpoint, forward

PAGE = (
    "<!doctype html><title>page</title><body style='margin:0;height:100vh'><textarea style='width:90vw;height:90vh'></textarea>"
    "<script>const said = (kind, e) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind, key: e.key || '' }) });"
    "for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, (e) => said(kind, e), { capture: true });"
    "said('ready', {})</script>"
).encode()
EARS = (
    "window.__heard = []; if (!window.__hearing) { window.__hearing = true;"
    " for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, (e) => window.__heard.push(kind), true) } return true"
)
KILLS = 3
HEARD: list[tuple[float, str]] = []
LOCK = threading.Lock()
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("cache-control", "no-store")
        self.send_header("content-length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
    def do_POST(self) -> None:  # noqa: N802 - the standard library's name
        said = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"{}")
        with LOCK:
            HEARD.append((time.monotonic(), str(said.get("kind"))))
        self.send_response(204)
        self.end_headers()
def page_heard(kind: str, since: float, seconds: float = 5) -> bool:
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        with LOCK:
            if any(at >= since and one == kind for at, one in HEARD):
                return True
        time.sleep(0.05)
    return False
class Hand:
    def __init__(self) -> None:
        import ctypes
        if sys.platform == "win32":
            self.u = ctypes.WinDLL("user32", use_last_error=True)
            self.u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
            self.u.mouse_event.argtypes = [ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_long, ctypes.c_size_t]
            self.u.keybd_event.argtypes = [ctypes.c_ubyte, ctypes.c_ubyte, ctypes.c_ulong, ctypes.c_size_t]
            return
        self.x = ctypes.CDLL("libX11.so.6")
        self.t = ctypes.CDLL("libXtst.so.6")
        self.x.XOpenDisplay.restype = ctypes.c_void_p
        self.x.XOpenDisplay.argtypes = [ctypes.c_char_p]
        self.x.XFlush.argtypes = [ctypes.c_void_p]
        self.x.XStringToKeysym.argtypes = [ctypes.c_char_p]
        self.x.XStringToKeysym.restype = ctypes.c_ulong
        self.x.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
        self.t.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
        self.t.XTestFakeButtonEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
        self.t.XTestFakeKeyEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
        self.d = self.x.XOpenDisplay(os.environ.get("DISPLAY", ":0").encode())
    def click(self, x: int, y: int) -> None:
        if sys.platform == "win32":
            self.u.SetCursorPos(x, y)
            time.sleep(0.05)
            self.u.mouse_event(0x0002, 0, 0, 0, 0)
            time.sleep(0.03)
            self.u.mouse_event(0x0004, 0, 0, 0, 0)
            return
        self.t.XTestFakeMotionEvent(self.d, -1, x, y, 0)
        self.x.XFlush(self.d)
        time.sleep(0.05)
        for down in (1, 0):
            self.t.XTestFakeButtonEvent(self.d, 1, down, 0)
            self.x.XFlush(self.d)
            time.sleep(0.03)
    def key(self) -> None:
        if sys.platform == "win32":
            for flags in (0, 0x2):
                self.u.keybd_event(0x4B, 0, flags, 0)
                time.sleep(0.03)
            return
        code = self.x.XKeysymToKeycode(self.d, self.x.XStringToKeysym(b"k"))
        for down in (1, 0):
            self.t.XTestFakeKeyEvent(self.d, code, down, 0)
            self.x.XFlush(self.d)
            time.sleep(0.03)
def free_port() -> int:
    with socket.socket() as one:
        one.bind(("127.0.0.1", 0))
        return int(one.getsockname()[1])
def reports(identifier: str) -> dict[str, dict[str, Any]]:
    home = pathlib.Path.home()
    folders = [
        pathlib.Path(os.environ.get("LOCALAPPDATA") or home) / identifier,
        home / "Library" / "Logs" / identifier,
        pathlib.Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share") / identifier,
    ]
    said: dict[str, dict[str, Any]] = {}
    for one in (one for folder in folders for one in folder.glob("**/crash-reports/*.json")):
        try:
            report = json.loads(one.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if "page ended" in str(report.get("summary")):
            said[one.name] = report
    return said
def crash(debug: int, url: str) -> str:
    for target in targets(debug):
        address = target.get("url") or ""
        mine = address.startswith(url) if url else address.startswith(("http://tauri.localhost/", "tauri://localhost/"))
        if target.get("type") == "page" and mine:
            tools = Session(target)
            try:
                tools._socket.send(json.dumps({"id": 1, "method": "Page.crash", "params": {}}))
                time.sleep(0.5)
            finally:
                tools.close()
            return ""
    return f"no page at {url or 'the window'} among {[one.get('url') for one in targets(debug)]}"
def let_go(pid: int) -> int:
    import ctypes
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
def moved(app: App, tab: str, debug: int, port: int) -> str:
    over = f"return orden.pages.of({json.dumps(tab)}).life.at === 'over'"
    hosts = ["127.0.0.1", "localhost"]
    for turn in range(1, 7):
        here, there = (f"http://{hosts[one % 2]}:{port}/page" for one in (turn - 1, turn))
        page = next((one for one in targets(debug) if one.get("type") == "page" and str(one.get("url")).startswith(here)), None)
        if page is None:
            return f"no page at {here} among {[one.get('url') for one in targets(debug)]}"
        since = time.monotonic()
        tools = Session(page)
        try:
            tools._socket.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": {"expression": f"location.href = {json.dumps(there)}"}}))
            if not page_heard("ready", since, 30):
                return f"the page never arrived at {there}"
        finally:
            tools.close()
        time.sleep(1.5)
        if app.eval(over):
            return f"a page that went on to another site was taken for one that ended, at move {turn}"
    time.sleep(5)
    return "a page that went on to another site was taken for one that ended" if app.eval(over) else ""
def launch(exe: pathlib.Path, config: pathlib.Path, spaces: pathlib.Path, debug: int) -> tuple[subprocess.Popen[bytes], App]:
    fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    env = {**os.environ, "ORDEN_SPACES_DIR": str(spaces), "ORDEN_CEF_DEBUG_PORT": str(debug)}
    process = subprocess.Popen([str(exe)], env=env, cwd=str(exe.parent))
    app = endpoint(config, process.pid, secret)
    app.up()
    forward(app, process.pid)
    time.sleep(2)
    return process, app
def opened(app: App, address: str) -> str:
    tab = app.eval(f"const ws = orden.workspace; const one = ws.openPage({json.dumps(address)}); ws.activate(one); return one")
    if not isinstance(tab, str):
        raise SystemExit(f"no web tab: {tab}")
    if app.until(f"const p = orden.pages.of({json.dumps(tab)}); return p.live && p.shown && p.sent && p.sent.visible ? true : null", 40) is not True:
        raise SystemExit("the page was never shown")
    return tab
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{site.server_address[1]}"
    config = config_of(args.identifier)
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-page-end-spaces-"))
    debug = free_port()
    hand = Hand() if sys.platform in ("win32", "linux") else None
    wrong: list[str] = []
    before = set(reports(args.identifier))
    process, app = launch(args.exe, config, spaces, debug)
    try:
        started = time.monotonic()
        tab = opened(app, f"{url}/page")
        if not page_heard("ready", started, 30):
            raise SystemExit("the page never said it was ready")
        strayed = moved(app, tab, debug, site.server_address[1])
        if strayed:
            wrong.append(strayed)
        closing = opened(app, f"http://localhost:{site.server_address[1]}/page")
        time.sleep(2)
        app.eval(f"orden.workspace.close({json.dumps(closing)}); return true")
        time.sleep(5)
        said = [one for name, one in reports(args.identifier).items() if name not in before]
        if said:
            wrong.append(f"a page that went on to another site or a tab that was closed left reports of pages that ended: {[(one.get('summary'), one.get('reason')) for one in said]}")
        app.eval(f"orden.workspace.activate({json.dumps(tab)}); return true")
        if app.until(f"const p = orden.pages.of({json.dumps(tab)}); return p.live && p.shown && p.sent && p.sent.visible ? true : null", 20) is not True:
            raise SystemExit("the first tab was never shown again")
        box = app.eval(f"return orden.pages.of({json.dumps(tab)}).sent.pane")
        inner = app.eval(INNER)
        if not isinstance(box, dict) or not isinstance(inner, dict):
            raise SystemExit(f"the page has no place: {box} {inner}")
        spot = (round(inner["x"] + (box["x"] + box["width"] / 2) * inner["ratio"]), round(inner["y"] + (box["y"] + box["height"] / 2) * inner["ratio"]))
        forward(app, process.pid)
        time.sleep(0.5)
        if hand:
            sent = time.monotonic()
            hand.click(*spot)
            if not page_heard("pointerdown", sent):
                raise SystemExit(f"the page never heard a click at {spot}, before its renderer ended")
        app.eval(EARS)
        ending = time.monotonic()
        missing = crash(debug, f"{url}/page")
        if missing:
            raise SystemExit(missing)
        if app.until(f"return orden.pages.of({json.dumps(tab)}).life.at === 'over' || null", 15) is not True:
            wrong.append("the tab never said its page crashed")
        card = "return [...document.querySelectorAll('.card .name')].some((one) => one.textContent.includes('This page crashed')) || null"
        if app.until(card, 10) is not True:
            wrong.append("the tab never showed that its page crashed")
        if hand:
            time.sleep(0.5)
            hand.key()
            if app.until("return window.__heard.includes('keydown') || null", 3) is not True:
                wrong.append("a key pressed once the page had ended reached neither the page nor the app")
            hand.click(*spot)
            if app.until("return window.__heard.includes('pointerdown') || null", 3) is not True:
                wrong.append(f"a click at {spot}, where the page had been, reached neither the page nor the app")
            with LOCK:
                late = [one for at, one in HEARD if at > ending + 1]
            if late:
                wrong.append(f"the ended page heard {late}")
        again = time.monotonic()
        app.eval(f"[...document.querySelectorAll('.card button')].find((one) => one.textContent.trim() === 'Reload')?.click(); return true")
        back = f"const p = orden.pages.of({json.dumps(tab)}); return p.live && p.shown ? true : null"
        if app.until(back, 30) is not True or not page_heard("ready", again, 30):
            wrong.append("the page never came back after Reload")
        elif hand:
            time.sleep(1)
            sent = time.monotonic()
            hand.click(*spot)
            if not page_heard("pointerdown", sent):
                wrong.append("the page that came back never heard a click")
        missing = crash(debug, "")
        if missing:
            raise SystemExit(missing)
        time.sleep(2)
        if app.until("return orden.workspace ? true : null", 60) is not True:
            wrong.append("the window's own page never came back after its renderer ended")
        print(f"the window came back with the web tab: {app.eval(f'return orden.workspace.tabs.some((one) => one.id === {json.dumps(tab)})')}", flush=True)
        if sys.platform == "win32":
            time.sleep(10)
            app.eval("window.__before = true; return true")
            if not let_go(process.pid):
                raise SystemExit("no page's process could be ended")
            if app.until("return orden.workspace && !window.__before ? true : null", 60) is not True:
                wrong.append("the window's own page never came back after the engine let its process go")
            time.sleep(4)
        before = set(reports(args.identifier))
        if sys.platform == "win32":
            for turn in range(KILLS):
                if turn:
                    process, app = launch(args.exe, config, spaces, debug)
                    opened(app, f"{url}/page")
                    time.sleep(2)
                ended(process)
                time.sleep(4)
                said = [one for name, one in reports(args.identifier).items() if name not in before]
                if said:
                    wrong.append(f"ending the whole app from outside, {turn + 1} of {KILLS}, left reports of pages that ended: {[(one.get('summary'), one.get('reason')) for one in said]}")
                before |= set(reports(args.identifier))
    except SystemExit as error:
        wrong.append(str(error))
    finally:
        ended(process)
        site.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    print("a page whose renderer ends shows so, gives its input to the app and comes back: " + ("no" if wrong else "yes"), flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
