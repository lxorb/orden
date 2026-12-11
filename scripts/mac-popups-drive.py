from __future__ import annotations
import argparse
import ctypes
import http.server
import json
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any
import objc
import Quartz
from ApplicationServices import (
    AXUIElementCopyAttributeValue,
    AXUIElementCopyParameterizedAttributeValue,
    AXUIElementCreateApplication,
    AXUIElementSetAttributeValue,
    AXValueCreate,
    kAXValueCFRangeType,
)
from Foundation import NSDictionary
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, forward

PAGE = b"""<!doctype html><title>pops</title>
<style>
html,body{margin:0;height:100%;background:#fff;font:16px sans-serif}
#field{position:absolute;left:40px;top:40px;width:260px;height:30px;font-size:16px}
#pick{position:absolute;left:40px;top:100px;width:160px;height:30px}
#day{position:absolute;left:40px;top:160px;width:180px;height:30px}
#tip{position:absolute;left:40px;top:220px;width:160px;height:40px;background:#cde}
</style>
<input id=field value=placed aria-label="the field"><select id=pick><option>one<option>two<option>three</select>
<input id=day type=date aria-label="the day"><div id=tip title="a tooltip of the page">hover here</div>
<script>
const field = document.getElementById('field')
const day = document.getElementById('day')
let last = null, composing = '', moved = 0, moves = []
const box = (one) => { const b = one.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height } }
const say = () => fetch('/said', { method: 'POST', body: JSON.stringify({
  last, moves, composing, value: field.value, focus: document.activeElement && document.activeElement.id,
  boxes: Object.fromEntries(['field', 'pick', 'day', 'tip'].map((id) => [id, box(document.getElementById(id))])),
}) }).catch(() => {})
for (const kind of ['mousemove', 'mousedown']) addEventListener(kind, (e) => { last = [e.type, e.clientX, e.clientY]; say() }, true)
addEventListener('mousemove', (e) => { moves = [...moves.slice(-7), [++moved, e.clientX, e.clientY, e.screenX, e.screenY]] }, true)
field.addEventListener('focus', () => { field.value = 'placed'; setTimeout(() => field.setSelectionRange(6, 6)) })
field.addEventListener('compositionupdate', (e) => { composing = e.data; say() })
field.addEventListener('compositionend', () => { composing = ''; say() })
day.addEventListener('click', () => { try { day.showPicker() } catch {} })
addEventListener('contextmenu', () => say())
setInterval(say, 250)
</script>"""
SAID: dict[str, Any] = {}
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
    def do_POST(self) -> None:  # noqa: N802 - the standard library's name
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        try:
            SAID.update(json.loads(body))
        except ValueError:
            pass
        self.send_response(204)
        self.end_headers()
PLACE = """
const one = orden.pages.each().find(([id]) => id === %s)?.[1]
const i = window.__TAURI_INTERNALS__
const at = await i.invoke('plugin:window|inner_position', { label: 'main' })
const scale = await i.invoke('plugin:window|scale_factor', { label: 'main' })
if (!one || !one.shown || !one.sent || !one.sent.visible || one.sent.away) return null
const p = one.sent.pane
return { x: at.x / scale + p.x, y: at.y / scale + p.y, width: p.width, height: p.height }
"""
LAYER = """
const one = [...document.querySelectorAll(%s)].find((each) => each.getBoundingClientRect().width > 0)
if (!one) return null
const i = window.__TAURI_INTERNALS__
const at = await i.invoke('plugin:window|inner_position', { label: 'main' })
const scale = await i.invoke('plugin:window|scale_factor', { label: 'main' })
const b = one.getBoundingClientRect()
return { x: at.x / scale + b.x, y: at.y / scale + b.y, width: b.width, height: b.height }
"""
MENU, LIST = "[role=menu]", ".orden-layer.list[role=listbox]"
ESCAPE, SPACE = 53, 49
LETTERS = {"a": 0, "n": 45, "i": 34, "k": 40, "j": 38}
INPUTS = ("com.apple.inputmethod.SCIM.ITABC", "com.apple.inputmethod.Kotoeri.RomajiTyping.Japanese")
TYPED = {"com.apple.inputmethod.SCIM.ITABC": "ni", "com.apple.inputmethod.Kotoeri.RomajiTyping.Japanese": "kanji"}
Rect = dict[str, float]
def rect(x: float, y: float, width: float, height: float) -> Rect:
    return {"x": x, "y": y, "width": width, "height": height}
def shown(one: Rect | None) -> str:
    return "nothing" if one is None else f"[{one['x']:.0f}, {one['y']:.0f}, {one['width']:.0f}x{one['height']:.0f}]"
def near(one: Rect, around: Rect, slack: float) -> bool:
    return (
        one["x"] < around["x"] + around["width"] + slack
        and one["x"] + one["width"] > around["x"] - slack
        and one["y"] < around["y"] + around["height"] + slack
        and one["y"] + one["height"] > around["y"] - slack
    )
def post(kind: int, at: tuple[float, float], button: int = Quartz.kCGMouseButtonLeft) -> None:
    Quartz.CGEventPost(Quartz.kCGHIDEventTap, Quartz.CGEventCreateMouseEvent(None, kind, at, button))
def point(at: tuple[float, float]) -> None:
    post(Quartz.kCGEventMouseMoved, at)
    time.sleep(0.15)
def press(at: tuple[float, float], right: bool = False) -> None:
    point(at)
    if right:
        post(Quartz.kCGEventRightMouseDown, at, Quartz.kCGMouseButtonRight)
        post(Quartz.kCGEventRightMouseUp, at, Quartz.kCGMouseButtonRight)
    else:
        post(Quartz.kCGEventLeftMouseDown, at)
        post(Quartz.kCGEventLeftMouseUp, at)
    time.sleep(0.3)
def key(code: int) -> None:
    for down in (True, False):
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, Quartz.CGEventCreateKeyboardEvent(None, code, down))
        time.sleep(0.04)
    time.sleep(0.1)
def windows() -> dict[int, dict[str, Any]]:
    listed = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID) or []
    found = {}
    for one in listed:
        b = one.get("kCGWindowBounds") or {}
        found[int(one["kCGWindowNumber"])] = {
            "pid": int(one.get("kCGWindowOwnerPID") or 0),
            "owner": str(one.get("kCGWindowOwnerName") or ""),
            "layer": int(one.get("kCGWindowLayer") or 0),
            "box": rect(float(b.get("X", 0)), float(b.get("Y", 0)), float(b.get("Width", 0)), float(b.get("Height", 0))),
        }
    return found
def arrived(before: dict[int, dict[str, Any]], wanted: Any, seconds: float) -> dict[str, Any] | None:
    stop = time.monotonic() + seconds
    while time.monotonic() < stop:
        for number, one in windows().items():
            if number not in before and one["box"]["width"] > 4 and one["box"]["height"] > 4 and wanted(one):
                return one
        time.sleep(0.15)
    return None
def ax(one: Any, name: str) -> Any:
    error, value = AXUIElementCopyAttributeValue(one, name, None)
    return value if error == 0 else None
def ax_rect(one: Any) -> Rect | None:
    found = re.findall(r"[xywh]:(-?[\d.]+)", f"{ax(one, 'AXPosition')} {ax(one, 'AXSize')}")
    return rect(*(float(n) for n in found[:4])) if len(found) >= 4 else None
class Inputs:
    def __init__(self) -> None:
        self.carbon = ctypes.CDLL("/System/Library/Frameworks/Carbon.framework/Carbon")
        for name in ("TISCreateInputSourceList", "TISCopyCurrentKeyboardInputSource", "TISGetInputSourceProperty"):
            getattr(self.carbon, name).restype = ctypes.c_void_p
        self.carbon.TISCreateInputSourceList.argtypes = [ctypes.c_void_p, ctypes.c_bool]
        self.carbon.TISGetInputSourceProperty.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        for name in ("TISEnableInputSource", "TISSelectInputSource"):
            getattr(self.carbon, name).argtypes = [ctypes.c_void_p]
            getattr(self.carbon, name).restype = ctypes.c_int32
        self.key = ctypes.c_void_p.in_dll(self.carbon, "kTISPropertyInputSourceID").value
        self.kept: list[Any] = []
    def current(self) -> str:
        said = self.carbon.TISGetInputSourceProperty(self.carbon.TISCopyCurrentKeyboardInputSource(), self.key)
        return str(objc.objc_object(c_void_p=said)) if said else ""
    def sources(self, name: str, every: bool) -> list[int]:
        asked = NSDictionary.dictionaryWithObject_forKey_(name, objc.objc_object(c_void_p=self.key))
        listed = self.carbon.TISCreateInputSourceList(objc.pyobjc_id(asked), every)
        found = objc.objc_object(c_void_p=listed) if listed else []
        self.kept.append(found)
        return [objc.pyobjc_id(one) for one in found]
    def pick(self, name: str) -> bool:
        told = []
        for one in [name.rsplit(".", 1)[0], name]:
            told += [self.carbon.TISEnableInputSource(source) for source in self.sources(one, True)]
        time.sleep(1)
        for source in self.sources(name, False) or self.sources(name, True):
            told.append(self.carbon.TISSelectInputSource(source))
            time.sleep(0.6)
            if self.current() == name:
                return True
        print(f"{name}: enabled and selected {told}, now {self.current()}", flush=True)
        return False
class Drive:
    def __init__(self, app: App, pid: int, web: str) -> None:
        self.app, self.pid, self.web = app, pid, web
        self.wrong: list[str] = []
        self.unverified: list[str] = []
        self.measured: list[dict[str, Any]] = []
        self.ax_app = AXUIElementCreateApplication(pid)
        self.inputs = Inputs()
        self.typing = self.inputs.current()
    def place(self) -> Rect:
        last, same, stop = None, 0, time.monotonic() + 30
        while time.monotonic() < stop:
            now = self.app.eval(PLACE % json.dumps(self.web))
            same = same + 1 if isinstance(now, dict) and now == last else 0
            last = now if isinstance(now, dict) else None
            if same >= 3:
                return now
            time.sleep(0.3)
        raise SystemExit(f"the page never settled in its pane: {last}")
    def said(self, wanted: Any, seconds: float = 3) -> dict[str, Any]:
        stop = time.monotonic() + seconds
        while time.monotonic() < stop:
            if wanted(SAID):
                break
            time.sleep(0.1)
        return dict(SAID)
    def layer(self, selector: str, seconds: float = 3) -> Rect | None:
        stop = time.monotonic() + seconds
        while time.monotonic() < stop:
            found = self.app.eval(LAYER % json.dumps(selector))
            if isinstance(found, dict) and "x" in found:
                return found
            time.sleep(0.15)
        return None
    def note(self, case: str, what: str, ok: bool | None, told: str) -> None:
        self.measured.append({"case": case, "what": what, "ok": ok, "told": told})
        print(f"{case}: {what}: {'right' if ok else 'WRONG' if ok is False else 'not measured'} ({told})", flush=True)
        if ok is False:
            self.wrong.append(f"{case}: {what}: {told}")
        elif ok is None:
            self.unverified.append(f"{case}: {what}: {told}")
    def closed(self, origin: tuple[float, float], page: Rect) -> None:
        key(ESCAPE)
        time.sleep(0.3)
        if self.app.eval(f"return !!document.querySelector({json.dumps(MENU)}) || !!document.querySelector({json.dumps(LIST)})") is True:
            press((origin[0] + page["width"] * 0.75, origin[1] + page["height"] * 0.6))
            time.sleep(0.3)
    def measure(self, case: str) -> None:
        forward(self.app, self.pid)
        time.sleep(0.5)
        page = self.place()
        spot = (page["x"] + page["width"] * 0.75, page["y"] + 14)
        before = max((one[0] for one in SAID.get("moves") or []), default=0)
        point((spot[0] - 3, spot[1]))
        point(spot)
        at = lambda one: one[0] > before and abs(one[3] - spot[0]) <= 1.5 and abs(one[4] - spot[1]) <= 1.5  # noqa: E731
        heard = self.said(lambda s: "boxes" in s and any(at(one) for one in s.get("moves") or []))
        there = [one for one in heard.get("moves") or [] if at(one)]
        if not there or "boxes" not in heard:
            told = ", ".join(f"client [{m[1]}, {m[2]}] screen [{m[3]}, {m[4]}]" for m in heard.get("moves") or [] if m[0] > before)
            self.wrong.append(f"{case}: the page heard no pointer at [{spot[0]:.0f}, {spot[1]:.0f}] over {shown(page)}, only moves at {told or 'nothing'}")
            return
        origin = (spot[0] - there[-1][1], spot[1] - there[-1][2])
        self.note(case, "the page under the pointer", abs(origin[0] - page["x"]) <= 2 and abs(origin[1] - page["y"]) <= 2, f"its pane at {shown(page)}, the page at [{origin[0]:.0f}, {origin[1]:.0f}]")
        boxes = {name: rect(origin[0] + b["x"], origin[1] + b["y"], b["width"], b["height"]) for name, b in heard["boxes"].items()}
        field = boxes["field"]
        self.caret(case, field)
        self.ime(case, field, origin, page)
        self.date(case, boxes["day"], origin, page)
        self.select(case, boxes["pick"], origin, page)
        self.menu(case, origin, page)
        self.tooltip(case, boxes["tip"], origin, page)
    def caret(self, case: str, field: Rect) -> None:
        press((field["x"] + field["width"] - 12, field["y"] + field["height"] / 2))
        self.said(lambda s: s.get("focus") == "field")
        found, area, stop = None, None, time.monotonic() + 10
        while time.monotonic() < stop:
            found = ax(self.ax_app, "AXFocusedUIElement")
            if found is not None and ax(found, "AXRole") == "AXTextField":
                break
            time.sleep(0.3)
        if found is None or ax(found, "AXRole") != "AXTextField":
            self.note(case, "the field to a screen reader", None, f"the focused element is {ax(found, 'AXRole') if found is not None else 'nothing'}")
            return
        at = ax_rect(found)
        self.note(case, "the field to a screen reader", at is not None and near(at, field, 3) and abs(at["x"] - field["x"]) <= 3 and abs(at["y"] - field["y"]) <= 3, f"the field at {shown(field)}, told at {shown(at)}")
        up = found
        for _ in range(30):
            up = ax(up, "AXParent")
            if up is None or ax(up, "AXRole") == "AXWebArea":
                area = up
                break
        error, bounds = AXUIElementCopyParameterizedAttributeValue(found, "AXBoundsForRange", AXValueCreate(kAXValueCFRangeType, (5, 1)), None)
        told = re.findall(r"[xywh]:(-?[\d.]+)", str(bounds)) if error == 0 else []
        letter = rect(*(float(n) for n in told[:4])) if len(told) >= 4 else None
        self.note(case, "the caret's letter to the system", letter is not None and near(letter, field, 2), f"the field at {shown(field)}, its last letter told at {shown(letter)}" + ("" if area is not None else "; no web area above it"))
    def ime(self, case: str, field: Rect, origin: tuple[float, float], page: Rect) -> None:
        tried = []
        for name in INPUTS:
            if not self.inputs.pick(name):
                tried.append(f"{name.rsplit('.', 1)[-1]} not chosen")
                continue
            press((origin[0] + page["width"] * 0.75, origin[1] + page["height"] * 0.6))
            forward(self.app, self.pid)
            press((field["x"] + field["width"] - 12, field["y"] + field["height"] / 2))
            time.sleep(2)
            before = windows()
            came = lambda one: one["owner"] != "TextInputSwitcher"  # noqa: E731
            try:
                for letter in TYPED[name]:
                    key(LETTERS[letter])
                got = arrived(before, came, 3)
                for _ in range(2):
                    if got is None:
                        key(SPACE)
                        got = arrived(before, came, 3)
                heard = self.said(lambda s: bool(s.get("composing")), 1)
                told = f"{name.rsplit('.', 1)[-1]} composing {heard.get('composing')!r} in {heard.get('value')!r}, the field at {shown(field)}, "
                if got is not None:
                    self.note(case, "the input method's window", near(got["box"], field, 60), told + f"{got['owner']}'s window at {shown(got['box'])}")
                    return
                running = subprocess.run(["pgrep", "-fl", "inputmethod|InputMethod|SCIM|Kotoeri|JapaneseIM"], capture_output=True, text=True, check=False).stdout
                tried.append(told + f"no window, running {running.split()[1::2]}")
            finally:
                key(ESCAPE)
                key(ESCAPE)
                self.inputs.pick(self.typing)
                time.sleep(0.5)
        self.note(case, "the input method's window", None, "; ".join(tried))
    def date(self, case: str, day: Rect, origin: tuple[float, float], page: Rect) -> None:
        before = windows()
        press((day["x"] + day["width"] - 14, day["y"] + day["height"] / 2))
        got = arrived(before, lambda one: one["pid"] == self.pid and one["box"]["height"] > 60, 4)
        self.note(case, "the date picker", None if got is None else near(got["box"], day, 12) and abs(got["box"]["x"] - day["x"]) <= 30, f"the date field at {shown(day)}, the picker at {shown(got['box']) if got else 'nowhere'}")
        key(ESCAPE)
        time.sleep(0.3)
    def select(self, case: str, pick: Rect, origin: tuple[float, float], page: Rect) -> None:
        before = windows()
        press((pick["x"] + pick["width"] / 2, pick["y"] + pick["height"] / 2))
        listed = self.layer(LIST)
        if listed is None:
            got = arrived(before, lambda one: one["pid"] == self.pid, 2)
            listed = got["box"] if got else None
        self.note(case, "the select's list", None if listed is None else near(listed, pick, 12) and abs(listed["x"] - pick["x"]) <= 30, f"the select at {shown(pick)}, its list at {shown(listed)}")
        self.closed(origin, page)
    def menu(self, case: str, origin: tuple[float, float], page: Rect) -> None:
        at = (origin[0] + 240, origin[1] + 300)
        before = windows()
        press(at, right=True)
        shownat = self.layer(MENU)
        if shownat is None:
            got = arrived(before, lambda one: one["pid"] == self.pid, 2)
            shownat = got["box"] if got else None
        ok = shownat is not None and near(shownat, rect(at[0], at[1], 0, 0), 12) and (abs(shownat["y"] - at[1]) <= 12 or abs(shownat["y"] + shownat["height"] - at[1]) <= 12)
        self.note(case, "the page's menu", None if shownat is None else ok, f"right click at [{at[0]:.0f}, {at[1]:.0f}], the menu at {shown(shownat)}")
        self.closed(origin, page)
    def tooltip(self, case: str, tip: Rect, origin: tuple[float, float], page: Rect) -> None:
        before = windows()
        at = (tip["x"] + tip["width"] / 2, tip["y"] + tip["height"] / 2)
        point((at[0] - 4, at[1]))
        point(at)
        got = arrived(before, lambda one: one["pid"] == self.pid and one["box"]["height"] < 80, 6)
        mouse = rect(at[0] - 1, at[1] - 1, 2, 2)
        self.note(case, "the tooltip", None if got is None else near(got["box"], mouse, 60), f"the pointer at [{at[0]:.0f}, {at[1]:.0f}], the tooltip at {shown(got['box']) if got else 'nowhere'}")
        point((origin[0] + page["width"] * 0.75, origin[1] + page["height"] * 0.6))
        time.sleep(0.3)
def told(script: str) -> str:
    return subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=30, check=False).stdout.strip()
def took_front(seconds: float) -> bool | str:
    told('tell application "Finder"\nactivate\nmake new Finder window\nend tell')
    stop = time.monotonic() + 10
    while (front := told('tell application "System Events" to get name of first process whose frontmost is true')) != "Finder" and time.monotonic() < stop:
        time.sleep(0.3)
    if front != "Finder":
        return f"Finder did not take the front: {front or 'nothing'} is in front"
    print(f"Finder took the front for {seconds:.0f} s", flush=True)
    time.sleep(seconds)
    told('tell application "Finder" to close every window')
    return True
STAGES: dict[str, str | None] = {
    "another app took the front": None,
    "split": """
const ws = orden.workspace
ws.openBlank('Note', '# Note')
const right = ws.panes.split('row', ws.panes.focusedId)
if (!right) return null
ws.moveTab(%(web)s, right.id)
ws.activate(%(web)s)
return true
""",
    "resized": """
const ws = orden.workspace
const frame = ws.panes.frame
if (frame.kind !== 'split') return null
ws.panes.resize(frame.id, 0.3, innerWidth)
ws.panes.settle()
return true
""",
    "sidebar toggled": "orden.workspace.toggleSidebar('left'); return true",
    "moved while hidden": """
const ws = orden.workspace
ws.openBlank('Hider', '# Hider')
await new Promise((done) => setTimeout(done, 800))
ws.toggleSidebar('left')
await new Promise((done) => setTimeout(done, 800))
ws.activate(%(web)s)
return true
""",
    "full screen": "await window.__TAURI_INTERNALS__.invoke('window_fullscreen', { on: true }); return true",
    "windowed again": "await window.__TAURI_INTERNALS__.invoke('window_fullscreen', { on: false }); return true",
    "moved to the other pane at its size": """
const ws = orden.workspace
const frame = ws.panes.frame
if (frame.kind !== 'split') return null
ws.panes.equalise(frame.id)
await new Promise((done) => setTimeout(done, 1200))
const at = orden.pages.each().find(([id]) => id === %(web)s)?.[1]?.sent?.pane
const other = ws.panes.all.find((one) => one.activeTabId !== %(web)s)
if (!other) return null
ws.moveTab(%(web)s, other.id)
ws.activate(%(web)s)
await new Promise((done) => setTimeout(done, 1200))
const now = orden.pages.each().find(([id]) => id === %(web)s)?.[1]?.sent?.pane
return at && now && at.width === now.width && at.height === now.height && at.x !== now.x ? true : { at, now }
""",
}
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
    url = f"http://127.0.0.1:{site.server_address[1]}/pops"
    config = config_of(args.identifier)
    fresh(config)
    front = took_front(6)
    if front is not True:
        raise SystemExit(front)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-popups-spaces-"))
    process = subprocess.Popen(
        [str(args.exe.resolve())],
        env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)},
        stdout=open(args.out / "app.log", "wb"),
        stderr=subprocess.STDOUT,
    )
    drive: Drive | None = None
    try:
        app = endpoint(config, process.pid, secret)
        if app.until("orden.workspace ? true : null", 90) is not True:
            raise SystemExit("the app never answered")
        web = app.eval(f"return orden.workspace.openPage({json.dumps(url)})")
        if not isinstance(web, str):
            raise SystemExit(f"no page opened: {web}")
        drive = Drive(app, process.pid, web)
        print(f"typing with {drive.typing}", flush=True)
        AXUIElementSetAttributeValue(drive.ax_app, "AXManualAccessibility", True)
        drive.measure("placed after another app took the front")
        for case, code in STAGES.items():
            said = took_front(6) if code is None else app.eval(code % {"web": json.dumps(web)})
            if said is not True:
                drive.wrong.append(f"{case}: the app could not be brought there: {said}")
                continue
            time.sleep(2.5 if "full" in case or "windowed" in case else 1)
            drive.measure(case)
    finally:
        if drive is not None:
            drive.inputs.pick(drive.typing)
        ended(process, gentle=True)
        site.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
    for one in drive.unverified:
        print(f"::warning::{one}", flush=True)
    for one in drive.wrong:
        print(f"::error::{one}", flush=True)
    (args.out / "measured.json").write_text(json.dumps({"wrong": drive.wrong, "unverified": drive.unverified, "measured": drive.measured}, indent=1), encoding="utf-8")
    print(f"{len(drive.wrong)} wrong, {len(drive.unverified)} not measured", flush=True)
    return 1 if drive.wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
