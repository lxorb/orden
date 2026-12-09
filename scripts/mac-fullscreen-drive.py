from __future__ import annotations
import argparse
import http.server
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from typing import Any
import Quartz
from AppKit import NSScreen
from ApplicationServices import AXUIElementCopyAttributeValue, AXUIElementCreateApplication, AXUIElementPerformAction
from PIL import ImageGrab
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint

PAGE = b"<!doctype html><title>full</title><style>html,body{margin:0;height:100%;background:#ff00ff}</style>"
COLOUR = (255, 0, 255)
F, EQUAL, ZERO = 3, 24, 29
LOOK = """
const top = document.querySelector("header[data-chrome='top']")
const box = top ? top.getBoundingClientRect() : null
const toggles = [...document.querySelectorAll('[data-side-toggle]')].filter((one) => one.getBoundingClientRect().width > 0)
const sent = orden.pages.each().map(([, one]) => one.sent).filter((one) => one && one.visible)
const full = await window.__TAURI_INTERNALS__.invoke('window_is_fullscreen')
return {
  full,
  header: box && box.height > 0 ? { x: box.x, y: box.y, width: box.width, height: box.height, lead: getComputedStyle(top).paddingLeft } : null,
  tabs: !!document.querySelector("header[data-chrome='top'] [data-region='tabs']"),
  toggles: toggles.length,
  lights: 'lights' in document.documentElement.dataset,
  pane: sent[0] ? sent[0].pane : null,
  inner: [innerWidth, innerHeight],
}
"""
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        self.send_response(200)
        self.send_header("content-type", "text/html")
        self.send_header("content-length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
def point(at: tuple[float, float]) -> None:
    Quartz.CGEventPost(Quartz.kCGHIDEventTap, Quartz.CGEventCreateMouseEvent(None, Quartz.kCGEventMouseMoved, at, 0))
def key(code: int, flags: int) -> None:
    for down in (True, False):
        event = Quartz.CGEventCreateKeyboardEvent(None, code, down)
        Quartz.CGEventSetFlags(event, flags)
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, event)
        time.sleep(0.05)
def windows() -> list[dict[str, Any]]:
    listed = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID) or []
    return [
        {
            "pid": int(one.get("kCGWindowOwnerPID", 0)),
            "owner": str(one.get("kCGWindowOwnerName", "")),
            "name": str(one.get("kCGWindowName", "")),
            "layer": int(one.get("kCGWindowLayer", 0)),
            "alpha": float(one.get("kCGWindowAlpha", 1)),
            "at": [round(one["kCGWindowBounds"][k]) for k in ("X", "Y", "Width", "Height")],
        }
        for one in listed
    ]
def crosses(a: list[float], b: list[float]) -> bool:
    return a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]
def pixel(image: Any, at: tuple[float, float], ratio: float) -> tuple[int, int, int]:
    return image.getpixel((round(at[0] * ratio), round(at[1] * ratio)))[:3]
def near(one: tuple[int, int, int], other: tuple[int, int, int]) -> bool:
    return all(abs(one[k] - other[k]) < 40 for k in range(3))
class Drive:
    def __init__(self, exe: pathlib.Path, identifier: str, out: pathlib.Path, url: str) -> None:
        self.exe, self.config, self.out, self.url = exe, config_of(identifier), out, url
        self.wrong: list[str] = []
        self.unverified: list[str] = []
        self.seen: dict[str, Any] = {}
        self.process: subprocess.Popen[bytes]
        self.app: App
    def start(self, env: dict[str, str]) -> None:
        secret = secrets.token_hex(32)
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}))
        self.process = subprocess.Popen([str(self.exe)], env=env, stdout=open(self.out / "app.log", "wb"), stderr=subprocess.STDOUT)
        self.app = endpoint(self.config, self.process.pid, secret, 30)
        until = time.monotonic() + 90
        while time.monotonic() < until and self.app.eval("return !!orden.workspace") is not True:
            time.sleep(1)
        self.front()
        self.app.eval(f"orden.workspace.openPage({json.dumps(self.url)}); return true")
        until = time.monotonic() + 40
        while time.monotonic() < until and self.app.eval("return orden.pages.each().some(([, one]) => one.live && one.sent && one.sent.visible)") is not True:
            time.sleep(0.5)
        time.sleep(3)
    def front(self) -> None:
        self.app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|set_focus', { label: 'main' }); return true")
        subprocess.run(["osascript", "-e", f'tell application "System Events" to set frontmost of (first process whose unix id is {self.process.pid}) to true'], check=False, timeout=30)
        time.sleep(1)
    def main_window(self) -> list[int] | None:
        own = [one for one in windows() if one["pid"] == self.process.pid and one["layer"] == 0 and one["alpha"] > 0]
        return max(own, key=lambda one: one["at"][2] * one["at"][3])["at"] if own else None
    def green(self) -> str:
        app = AXUIElementCreateApplication(self.process.pid)
        error, window = AXUIElementCopyAttributeValue(app, "AXMainWindow", None)
        if error == 0 and window is not None:
            error, button = AXUIElementCopyAttributeValue(window, "AXFullScreenButton", None)
            if error == 0 and button is not None and AXUIElementPerformAction(button, "AXPress") == 0:
                return "the green button"
        self.app.eval("const i = window.__TAURI_INTERNALS__; const on = await i.invoke('window_is_fullscreen'); await i.invoke('window_fullscreen', { on: !on }); return true")
        return "the window's own full screen, the green button not being reachable"
    def look(self, case: str, full: bool, menu: bool = False) -> dict[str, Any]:
        time.sleep(3.5)
        said = self.app.eval(LOOK)
        frame = self.main_window()
        image = ImageGrab.grab().convert("RGB")
        image.save(self.out / f"{case}.png")
        screen = NSScreen.screens()[0].frame()
        ratio = image.width / screen.size.width
        listed = windows()
        seen = {"said": said, "frame": frame, "own": [one for one in listed if one["pid"] == self.process.pid]}
        print(f"{case}: {json.dumps(seen)}", flush=True)
        self.seen[case] = seen
        if not isinstance(said, dict) or frame is None:
            self.wrong.append(f"{case}: the app or its window was not read: {said} {frame}")
            return seen
        if said["full"] != full:
            self.wrong.append(f"{case}: the window is {'' if said['full'] else 'not '}full screen")
        header = said["header"]
        if not header or not said["tabs"] or said["toggles"] < 1:
            self.wrong.append(f"{case}: the tab bar or its sidebar buttons are hidden: {header} tabs {said['tabs']} toggles {said['toggles']}")
        if said["lights"] == full:
            self.wrong.append(f"{case}: the bar {'keeps' if full else 'lacks'} the room for the window's buttons")
        if header:
            strip = [frame[0] + header["x"], frame[1] + header["y"], header["width"], header["height"]]
            over = [
                one
                for one in listed
                if (one["layer"] > 0 or one["pid"] == self.process.pid)
                and one["alpha"] > 0
                and one["owner"] != "Dock"
                and one["name"] != "StatusIndicator"
                and one["at"] != frame
                and crosses(one["at"], strip)
            ]
            seen["over"] = over
            if menu and not over and not any(one["layer"] > 0 and one["at"][1] <= 0 and one["at"][3] > 0 and one["at"][1] + one["at"][3] > 2 for one in listed if one["owner"] in ("Window Server", "SystemUIServer", "Control Center")):
                self.unverified.append(f"{case}: the menu bar did not come down on this machine")
            if over:
                self.wrong.append(f"{case}: the tab bar at {strip} is covered by {[(one['owner'], one['name'], one['at']) for one in over]}")
        pane = said["pane"]
        if pane:
            hole = (frame[0] + pane["x"], frame[1] + pane["y"], frame[0] + pane["x"] + pane["width"], frame[1] + pane["y"] + pane["height"])
            inside = [(hole[0] + 4, hole[1] + 4), (hole[2] - 4, hole[1] + 4), (hole[0] + 4, hole[3] - 4)]
            outside = [(hole[0] + 40, hole[1] - 3), (hole[0] - 3, hole[1] + 40)]
            colours = [pixel(image, at, ratio) for at in inside + outside]
            seen["edges"] = colours
            if not all(near(one, COLOUR) for one in colours[:3]) or any(near(one, COLOUR) for one in colours[3:]):
                self.wrong.append(f"{case}: the page is not drawn exactly in its place {hole}: {colours}")
        else:
            self.wrong.append(f"{case}: the page is not shown")
        return seen
    def menu_down(self) -> None:
        screen = NSScreen.screens()[0].frame()
        for y in (40, 10, 0, 0):
            point((screen.size.width / 2, y))
            time.sleep(0.4)
    def menu_up(self) -> None:
        screen = NSScreen.screens()[0].frame()
        point((screen.size.width / 2, screen.size.height / 2))
def driven(drive: Drive) -> None:
    cmd, ctrl = Quartz.kCGEventFlagMaskCommand, Quartz.kCGEventFlagMaskControl
    drive.look("window", False)
    print(f"entered by {drive.green()}", flush=True)
    drive.look("green", True)
    drive.menu_down()
    drive.look("green-menu", True, menu=True)
    drive.menu_up()
    print(f"left by {drive.green()}", flush=True)
    drive.look("green-left", False)
    drive.front()
    key(F, cmd | ctrl)
    drive.look("keys", True)
    drive.menu_down()
    drive.look("keys-menu", True, menu=True)
    drive.menu_up()
    key(EQUAL, cmd)
    key(EQUAL, cmd)
    drive.look("keys-zoomed", True)
    key(ZERO, cmd)
    drive.app.eval("await window.__TAURI_INTERNALS__.invoke('new_window'); return true")
    time.sleep(4)
    shown = [one for one in windows() if one["pid"] == drive.process.pid and one["layer"] == 0]
    ImageGrab.grab().save(drive.out / "keys-new-window.png")
    print(f"a new window in full screen: {shown}", flush=True)
    drive.app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'orden-2' }); return true")
    time.sleep(3)
    drive.front()
    key(F, cmd | ctrl)
    drive.look("keys-left", False)
    drive.app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|toggle_maximize', { label: 'main' }); return true")
    drive.look("zoomed", False)
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", required=True, type=pathlib.Path)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    drive = Drive(args.exe.resolve(), args.identifier, args.out, f"http://127.0.0.1:{site.server_address[1]}/full")
    fresh(drive.config)
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-full-spaces-"))
    try:
        drive.start({**os.environ, "ORDEN_SPACES_DIR": str(spaces)})
        driven(drive)
    finally:
        if hasattr(drive, "process"):
            ended(drive.process, gentle=True)
        site.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
    for one in drive.unverified:
        print(f"::warning::{one}", flush=True)
    for one in drive.wrong:
        print(f"::error::{one}", flush=True)
    (args.out / "seen.json").write_text(json.dumps({"wrong": drive.wrong, "unverified": drive.unverified, "seen": drive.seen}, indent=1))
    print(f"{len(drive.wrong)} wrong", flush=True)
    return 1 if drive.wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
