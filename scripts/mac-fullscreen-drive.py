from __future__ import annotations
import argparse
import json
import pathlib
import time
from typing import Any
import Quartz
from AppKit import NSScreen
from ApplicationServices import AXUIElementCopyAttributeValue, AXUIElementCreateApplication, AXUIElementPerformAction
from PIL import ImageGrab
from native_app import Driven, Hand, box, run, waited

PAGE = b"<!doctype html><title>full</title><style>html,body{margin:0;height:100%;background:#ff00ff}</style>"
COLOUR = (255, 0, 255)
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
    def __init__(self, app: Driven, out: pathlib.Path) -> None:
        self.app, self.out, self.hand = app, out, Hand()
        self.seen: dict[str, Any] = {}
        screen = NSScreen.screens()[0].frame().size
        self.screen = (screen.width, screen.height)
    def main_window(self) -> list[int] | None:
        own = self.windows()
        return max(own, key=lambda one: one["at"][2] * one["at"][3])["at"] if own else None
    def green(self) -> str:
        app = AXUIElementCreateApplication(self.app.pid)
        error, window = AXUIElementCopyAttributeValue(app, "AXMainWindow", None)
        if error == 0 and window is not None:
            error, button = AXUIElementCopyAttributeValue(window, "AXFullScreenButton", None)
            if error == 0 and button is not None and AXUIElementPerformAction(button, "AXPress") == 0:
                return "the green button"
        self.app.eval("const i = window.__TAURI_INTERNALS__; const on = await i.invoke('window_is_fullscreen'); await i.invoke('window_fullscreen', { on: !on }); return true")
        return "the window's own full screen, the green button not being reachable"
    def look(self, case: str, full: bool, menu: bool = False) -> dict[str, Any]:
        looks: list[Any] = []
        def still() -> bool:
            looks.append((self.app.eval(LOOK), self.main_window()))
            said = looks[-1][0]
            return looks[-3:] == [looks[-1]] * 3 and isinstance(said, dict) and said["full"] == full and said["lights"] != full
        waited(still, 10, 0.5)
        said, frame = looks[-1]
        image = ImageGrab.grab().convert("RGB")
        image.save(self.out / f"{case}.png")
        ratio = image.width / self.screen[0]
        listed = windows()
        seen = {"said": said, "frame": frame, "own": [one for one in listed if one["pid"] == self.app.pid]}
        print(f"{case}: {json.dumps(seen)}", flush=True)
        self.seen[case] = seen
        if not isinstance(said, dict) or frame is None:
            self.app.wrong.append(f"{case}: the app or its window was not read: {said} {frame}")
            return seen
        if said["full"] != full:
            self.app.wrong.append(f"{case}: the window is {'' if said['full'] else 'not '}full screen")
        header = said["header"]
        if not header or not said["tabs"] or said["toggles"] < 1:
            self.app.wrong.append(f"{case}: the tab bar or its sidebar buttons are hidden: {header} tabs {said['tabs']} toggles {said['toggles']}")
        if said["lights"] == full:
            self.app.wrong.append(f"{case}: the bar {'keeps' if full else 'lacks'} the room for the window's buttons")
        if header:
            strip = [frame[0] + header["x"], frame[1] + header["y"], header["width"], header["height"]]
            over = [
                one
                for one in listed
                if (one["layer"] > 0 or one["pid"] == self.app.pid)
                and one["alpha"] > 0
                and one["owner"] != "Dock"
                and one["name"] != "StatusIndicator"
                and one["at"] != frame
                and crosses(one["at"], strip)
            ]
            seen["over"] = over
            if menu and not over and not any(one["layer"] > 0 and one["at"][1] <= 0 and one["at"][3] > 0 and one["at"][1] + one["at"][3] > 2 for one in listed if one["owner"] in ("Window Server", "SystemUIServer", "Control Center")):
                print(f"::warning::{case}: the menu bar did not come down on this machine", flush=True)
            if over:
                self.app.wrong.append(f"{case}: the tab bar at {strip} is covered by {[(one['owner'], one['name'], one['at']) for one in over]}")
        pane = said["pane"]
        if pane:
            hole = (frame[0] + pane["x"], frame[1] + pane["y"], frame[0] + pane["x"] + pane["width"], frame[1] + pane["y"] + pane["height"])
            inside = [(hole[0] + 4, hole[1] + 4), (hole[2] - 4, hole[1] + 4), (hole[0] + 4, hole[3] - 4)]
            outside = [(hole[0] + 40, hole[1] - 3), (hole[0] - 3, hole[1] + 40)]
            colours = [pixel(image, at, ratio) for at in inside + outside]
            seen["edges"] = colours
            if not all(near(one, COLOUR) for one in colours[:3]) or any(near(one, COLOUR) for one in colours[3:]):
                self.app.wrong.append(f"{case}: the page is not drawn exactly in its place {hole}: {colours}")
        else:
            self.app.wrong.append(f"{case}: the page is not shown")
        return seen
    def menu_down(self) -> None:
        for y in (40, 10, 0, 0):
            self.hand.move(self.screen[0] / 2, y)
            time.sleep(0.4)
    def menu_up(self) -> None:
        self.hand.move(self.screen[0] / 2, self.screen[1] / 2)
    def key(self, letter: str, flags: int) -> None:
        for down in (True, False):
            self.hand.key(letter, down, flags)
            time.sleep(0.05)
    def windows(self) -> list[dict[str, Any]]:
        return [one for one in windows() if one["pid"] == self.app.pid and one["layer"] == 0 and one["alpha"] > 0]
def walk(app: Driven, args: argparse.Namespace) -> None:
    out: pathlib.Path = args.out
    out.mkdir(parents=True, exist_ok=True)
    app.output, app.gentle = open(out / "app.log", "wb"), True
    app.start()
    box(app, app.opened(app.site(PAGE).url))
    drive = Drive(app, out)
    cmd, ctrl = Quartz.kCGEventFlagMaskCommand, Quartz.kCGEventFlagMaskControl
    drive.look("window", False)
    print(f"entered by {drive.green()}", flush=True)
    drive.look("green", True)
    drive.menu_down()
    drive.look("green-menu", True, menu=True)
    drive.menu_up()
    print(f"left by {drive.green()}", flush=True)
    drive.look("green-left", False)
    app.front()
    drive.key("f", cmd | ctrl)
    drive.look("keys", True)
    drive.menu_down()
    drive.look("keys-menu", True, menu=True)
    drive.menu_up()
    drive.key("=", cmd)
    drive.key("=", cmd)
    drive.look("keys-zoomed", True)
    drive.key("0", cmd)
    before = len(drive.windows())
    app.eval("await window.__TAURI_INTERNALS__.invoke('new_window'); return true")
    if waited(lambda: len(drive.windows()) > before, 20) is not True:
        app.wrong.append(f"no new window came in full screen: {drive.windows()}")
    ImageGrab.grab().save(out / "keys-new-window.png")
    app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'orden-2' }); return true")
    waited(lambda: len(drive.windows()) <= before, 20)
    app.front()
    drive.key("f", cmd | ctrl)
    drive.look("keys-left", False)
    app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|toggle_maximize', { label: 'main' }); return true")
    drive.look("zoomed", False)
    (out / "seen.json").write_text(json.dumps({"wrong": app.wrong, "seen": drive.seen}, indent=1))
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
