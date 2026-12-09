from __future__ import annotations
import argparse
import ctypes
import http.server
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any
from fresh_app import ended, fresh
from native_app import INNER, App, config_of, endpoint, forward

PAGE = b"<!doctype html><title>followed</title><body style='margin:0;height:100vh;background:#ffe'>a page in the right pane"
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
STAGE = """
const ws = orden.workspace
ws.openBlank('Note', '# Note' + String.fromCharCode(10, 10) + 'Words in the left pane')
const left = ws.panes.focusedId
const web = ws.openPage(%s)
const right = ws.panes.split('row', left)
if (!right) return null
ws.moveTab(web, right.id)
ws.activate(web)
ws.focusPane(left)
return { left, right: right.id, web }
"""
BOX = "const b = document.querySelector('[data-pane=\"%s\"]')?.getBoundingClientRect(); return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null"
SHOWN = "orden.pages.each().some(([id, one]) => id === %s && one.shown && one.sent && one.sent.visible) || null"
def mover() -> Any:
    if sys.platform == "win32":
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        return lambda x, y: user32.SetCursorPos(round(x), round(y))
    if sys.platform == "darwin":
        import Quartz
        def mac(x: float, y: float) -> None:
            Quartz.CGEventPost(Quartz.kCGHIDEventTap, Quartz.CGEventCreateMouseEvent(None, Quartz.kCGEventMouseMoved, (x, y), Quartz.kCGMouseButtonLeft))
        return mac
    x11 = ctypes.CDLL("libX11.so.6")
    test = ctypes.CDLL("libXtst.so.6")
    x11.XOpenDisplay.restype = ctypes.c_void_p
    x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
    x11.XFlush.argtypes = [ctypes.c_void_p]
    test.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
    shown = x11.XOpenDisplay(os.environ.get("DISPLAY", ":0").encode())
    def linux(x: float, y: float) -> None:
        test.XTestFakeMotionEvent(shown, -1, round(x), round(y), 0)
        x11.XFlush(shown)
    return linux
def screen(inner: dict[str, float], x: float, y: float) -> tuple[float, float]:
    if sys.platform == "darwin":
        return inner["x"] / inner["scale"] + x, inner["y"] / inner["scale"] + y
    return inner["x"] + x * inner["ratio"], inner["y"] + y * inner["ratio"]
def middle(box: dict[str, float]) -> tuple[float, float]:
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
def glide(app: App, move: Any, start: tuple[float, float], end: tuple[float, float], steps: int = 12) -> None:
    inner = app.eval(INNER)
    for one in range(steps + 1):
        x = start[0] + (end[0] - start[0]) * one / steps
        y = start[1] + (end[1] - start[1]) * one / steps
        move(*screen(inner, x, y))
        time.sleep(0.04)
KEY = "return (await window.__TAURI_INTERNALS__.invoke('plugin:window|is_focused', { label: 'main' })) || null"
def refuse_prompts() -> list[str]:
    import Quartz
    from ApplicationServices import AXUIElementCopyAttributeValue, AXUIElementCreateApplication, AXUIElementPerformAction
    def ax(element: Any, name: str) -> Any:
        error, value = AXUIElementCopyAttributeValue(element, name, None)
        return value if error == 0 else None
    def within(element: Any, depth: int = 0) -> list[Any]:
        return [element] + ([one for child in ax(element, "AXChildren") or [] for one in within(child, depth + 1)] if depth < 6 else [])
    listed = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID) or []
    refused = []
    for pid in {int(one["kCGWindowOwnerPID"]) for one in listed if one.get("kCGWindowOwnerName") == "UserNotificationCenter"}:
        for window in ax(AXUIElementCreateApplication(pid), "AXWindows") or []:
            parts = within(window)
            no = next((one for one in parts if ax(one, "AXRole") == "AXButton" and str(ax(one, "AXTitle") or "").startswith("Don")), None)
            if no is not None and AXUIElementPerformAction(no, "AXPress") == 0:
                refused.append(" ".join(str(ax(one, "AXValue") or "") for one in parts if ax(one, "AXRole") == "AXStaticText"))
    return refused
def in_front(app: App, pid: int) -> None:
    forward(app, pid)
    if sys.platform != "darwin":
        return
    for prompt in refuse_prompts():
        print(f"refused a system prompt over the window: {prompt}", flush=True)
    subprocess.run(["osascript", "-e", f'tell application "System Events" to set frontmost of (first process whose unix id is {pid}) to true'], check=False, timeout=30)
    forward(app, pid)
    if app.until(KEY, 15) is not True:
        raise SystemExit("the window never became the key window, and macOS gives a window that is not key no pointer moves")
def followed(app: App, pane: str) -> float | None:
    began = time.monotonic()
    while time.monotonic() - began < 2:
        if app.eval("return orden.workspace.panes.focusedId") == pane:
            return round((time.monotonic() - began) * 1000)
        time.sleep(0.05)
    return None
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{site.server_address[1]}/followed"
    config = config_of(args.identifier)
    fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-pane-follow-spaces-"))
    process = subprocess.Popen([str(args.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)}, cwd=str(args.exe.parent))
    wrong: list[str] = []
    try:
        app = endpoint(config, process.pid, secret)
        if app.until("orden.workspace ? true : null", 90) is not True:
            raise SystemExit("the app never answered")
        forward(app, process.pid)
        time.sleep(2)
        stage = app.eval(STAGE % json.dumps(url))
        if not isinstance(stage, dict):
            raise SystemExit(f"no note beside a page: {stage}")
        if app.until(SHOWN % json.dumps(stage["web"]), 40) is not True:
            raise SystemExit("the page in the right pane was never shown")
        if app.eval("return orden.workspace.device.paneFollowsPointer") is not True:
            app.eval("orden.workspace.device.followPointer(true); return true")
        time.sleep(1.5)
        in_front(app, process.pid)
        time.sleep(0.5)
        move = mover()
        left, right = (app.eval(BOX % stage[side]) for side in ("left", "right"))
        if not isinstance(left, dict) or not isinstance(right, dict):
            raise SystemExit(f"the panes have no place: {left} {right}")
        for turn in range(3):
            if turn:
                in_front(app, process.pid)
            glide(app, move, middle(left), middle(left), 2)
            if followed(app, stage["left"]) is None:
                wrong.append(f"turn {turn + 1}: the pointer on the note did not make its pane active")
            glide(app, move, middle(left), middle(right))
            took = followed(app, stage["right"])
            print(f"turn {turn + 1}: pointer from the note onto the page, the page's pane active after {took} ms", flush=True)
            if took is None:
                wrong.append(f"turn {turn + 1}: the pointer moved onto the web page did not make its pane active")
            glide(app, move, middle(right), middle(left))
            back = followed(app, stage["left"])
            print(f"turn {turn + 1}: pointer from the page back onto the note, the note's pane active after {back} ms", flush=True)
            if back is None:
                wrong.append(f"turn {turn + 1}: the pointer moved from the page onto the note did not make the note's pane active")
    finally:
        ended(process)
        site.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    print("the active pane follows the pointer onto a web page and back: " + ("no" if wrong else "yes"), flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
