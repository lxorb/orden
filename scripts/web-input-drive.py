from __future__ import annotations
import argparse
import ctypes
import http.server
import importlib
import json
import os
import pathlib
import secrets
import shutil
import statistics
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from typing import Any
from fresh_app import ended, fresh
from native_app import INNER, App, config_of, endpoint, forward, waited
PANES = importlib.import_module("web-alone-drive").PANES

LIMIT = 300
DRIFT = 50
WALL, STEADY = time.time(), time.monotonic()
def clock() -> float:
    return WALL + time.monotonic() - STEADY
TELL = (
    "<script>let failed = 0; let n = 0; const sent = (body, left = 3) => fetch('/said', { method: 'POST', body })"
    ".catch(() => { failed++; if (left) setTimeout(() => sent(body, left - 1), 50) });"
    "const said = (kind, e) => sent(JSON.stringify({ kind: (window.top === window ? '' : 'frame ') + kind, n: ++n, failed,"
    " at: performance.timeOrigin + performance.now(), key: e.key || '', where: location.pathname + location.search }));"
    "for (const kind of ['pointerdown', 'keydown', 'wheel', 'pointermove']) addEventListener(kind, (e) => said(kind, e), { capture: true, passive: true });"
    "new PerformanceObserver((list) => { for (const one of list.getEntries()) if (['pointerdown', 'keydown'].includes(one.name))"
    " fetch('/said', { method: 'POST', body: JSON.stringify({ kind: 'shown ' + one.name, at: performance.timeOrigin + one.startTime + one.duration,"
    " from: performance.timeOrigin + one.startTime, where: location.pathname + location.search }) }) }).observe({ type: 'event', durationThreshold: 16, buffered: true });"
    "if (window.top === window) said('ready', {})</script>"
)
FILLER = "".join(
    f"<h2>Part {n}</h2><p>{'Words of a long page that a reader scrolls through. ' * 12}</p>"
    f"<form><label>Name {n} <input name=n{n}></label> <select><option>one<option>two</select> <button type=button>Go {n}</button></form>"
    for n in range(160)
)
PAGES = {
    "/input": "<!doctype html><title>input</title><style>body{margin:0;font:15px sans-serif}"
    "#field{position:fixed;left:10vw;top:6vh;width:80vw;height:24vh;font-size:18px;z-index:1}"
    "#login{position:fixed;right:4vw;bottom:4vh;width:36vw;height:22vh;z-index:1;background:#eef;display:flex;flex-direction:column;justify-content:center;gap:8px;padding:0 2vw;box-sizing:border-box}"
    "iframe{position:fixed;left:4vw;bottom:4vh;width:36vw;height:22vh;z-index:1;border:1px solid #888;background:#fff}"
    "main{padding:34vh 6vw 30vh}</style><textarea id=field></textarea>"
    "<form id=login action=/signed method=post><input name=user autocomplete=username placeholder=User style='height:30%'>"
    "<input type=password name=pass autocomplete=current-password placeholder=Password style='height:30%'></form>"
    "<iframe src=/frame></iframe><main>" + FILLER + "</main>" + TELL,
    "/frame": "<!doctype html><style>body{margin:0}textarea{width:100vw;height:100vh;box-sizing:border-box}</style><textarea></textarea>" + TELL,
    "/words": "<!doctype html><title>words</title><style>#own,iframe{position:fixed;left:0;width:100vw;height:50vh;border:0;background:#fff}#own{top:0}iframe{top:50vh}</style>"
    "<div id=own contenteditable></div><iframe></iframe><script>document.querySelector('iframe').src = `http://localhost:${location.port}/frame`;"
    "const own = document.getElementById('own'), how = location.search.slice(1);"
    "const takes = (kind, words) => own.addEventListener(kind, (e) => { e.preventDefault(); own.append(words(e) ?? '') });"
    "if (how === 'beforeinput') takes('beforeinput', (e) => e.data);"
    "if (how === 'keydown') takes('keydown', (e) => e.key);"
    "if (how === 'paste') { takes('paste', (e) => e.clipboardData.getData('text/plain'));"
    " addEventListener('copy', (e) => { e.preventDefault(); e.clipboardData.setData('text/plain', 'pasted') });"
    " addEventListener('click', () => document.execCommand('copy')) }"
    "if (how === 'editcontext') { own.removeAttribute('contenteditable'); own.tabIndex = 0; const text = own.editContext = new EditContext();"
    " text.addEventListener('textupdate', () => { own.textContent = text.text }) }"
    "const told = (kind, more) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind, where: how, holds: own.textContent, ...more }) });"
    "new MutationObserver(() => told('words written')).observe(own, { childList: true, characterData: true, subtree: true });"
    "addEventListener('pageshow', (e) => told('words shown', { cached: e.persisted }))</script>",
    "/heavy": "<!doctype html><title>heavy</title><body style=margin:0><canvas width=1200 height=800></canvas>"
    + "".join(f"<div>{'item ' * 20}{n}</div>" for n in range(3000))
    + "<script>const c = document.querySelector('canvas').getContext('2d'); let t = 0;"
    "const draw = () => { t++; for (let i = 0; i < 4000; i++) { c.fillStyle = `hsl(${(i + t) % 360} 70% 50%)`; c.fillRect((i * 37 + t) % 1200, (i * 91) % 800, 9, 9) } requestAnimationFrame(draw) };"
    "for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, (e) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind: 'stray ' + kind,"
    " key: e.key || '', where: location.pathname + location.search }) }), { capture: true });"
    "requestAnimationFrame(draw); setInterval(() => { const end = performance.now() + 25; while (performance.now() < end); }, 150);"
    "const me = Math.random(); let drawn = t; setInterval(() => { fetch('/said', { method: 'POST', body: JSON.stringify({ kind: 'heavy', me, shown: document.visibilityState,"
    " frames: t - drawn, at: performance.timeOrigin + performance.now() }) }); drawn = t }, 2000)</script>",
}
BEAT = """
if (!window.__beat) {
  const beat = (window.__beat = { last: performance.now(), worst: 0, at: 0, long: 0 })
  setInterval(() => { const now = performance.now(); if (now - beat.last > beat.worst) { beat.worst = now - beat.last; beat.at = now } beat.last = now }, 16)
  try { new PerformanceObserver((list) => { for (const one of list.getEntries()) beat.long = Math.max(beat.long, one.duration) }).observe({ type: 'long-animation-frame' }) } catch {}
}
const said = { worst: Math.round(window.__beat.worst), long: Math.round(window.__beat.long) }
window.__beat.worst = 0
window.__beat.long = 0
return said
"""
class Pulse:
    def __init__(self, app: App) -> None:
        self.app, self.worst, self.on = app, 0.0, True
        threading.Thread(target=self.run, daemon=True).start()
    def run(self) -> None:
        while self.on:
            began = time.monotonic()
            self.app.eval("1", 30)
            self.worst = max(self.worst, (time.monotonic() - began) * 1000)
            time.sleep(0.25)
HEARD: list[dict[str, Any]] = []
LOCK = threading.Lock()
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        body = PAGES.get(self.path.split("?")[0], PAGES["/input"]).encode()
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_POST(self) -> None:  # noqa: N802 - the standard library's name
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        try:
            one = json.loads(body)
            one["got"] = clock() * 1000
            with LOCK:
                HEARD.append(one)
        except ValueError:
            pass
        self.send_response(204)
        self.end_headers()
class Hand:
    def __init__(self) -> None:
        if sys.platform == "win32":
            from ctypes import wintypes as W
            self.u = ctypes.WinDLL("user32", use_last_error=True)
            self.u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
            class Key(ctypes.Structure):
                _fields_ = [("vk", W.WORD), ("scan", W.WORD), ("flags", W.DWORD), ("time", W.DWORD), ("extra", ctypes.c_size_t)]
            class Mouse(ctypes.Structure):
                _fields_ = [("dx", W.LONG), ("dy", W.LONG), ("data", W.DWORD), ("flags", W.DWORD), ("time", W.DWORD), ("extra", ctypes.c_size_t)]
            class Either(ctypes.Union):
                _fields_ = [("ki", Key), ("mi", Mouse), ("pad", ctypes.c_byte * 32)]
            class Input(ctypes.Structure):
                _fields_ = [("type", W.DWORD), ("u", Either)]
            self.Key, self.Mouse, self.Input = Key, Mouse, Input
        elif sys.platform == "darwin":
            import Quartz
            self.Q = Quartz
            self.at = (0.0, 0.0)
        else:
            self.x = ctypes.CDLL("libX11.so.6")
            self.t = ctypes.CDLL("libXtst.so.6")
            self.x.XOpenDisplay.restype = ctypes.c_void_p
            self.x.XOpenDisplay.argtypes = [ctypes.c_char_p]
            self.x.XFlush.argtypes = [ctypes.c_void_p]
            self.x.XStringToKeysym.restype = ctypes.c_ulong
            self.x.XStringToKeysym.argtypes = [ctypes.c_char_p]
            self.x.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
            self.t.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
            self.t.XTestFakeButtonEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
            self.t.XTestFakeKeyEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
            self.d = self.x.XOpenDisplay(os.environ.get("DISPLAY", ":0").encode())
    def _send(self, kind: int, **fields: Any) -> None:
        one = self.Input(type=kind)
        if kind:
            one.u.ki = self.Key(**fields)
        else:
            one.u.mi = self.Mouse(**fields)
        self.u.SendInput(1, ctypes.byref(one), ctypes.sizeof(self.Input))
    def move(self, x: float, y: float) -> None:
        if sys.platform == "win32":
            self.u.SetCursorPos(round(x), round(y))
        elif sys.platform == "darwin":
            self.at = (x, y)
            self.Q.CGEventPost(self.Q.kCGHIDEventTap, self.Q.CGEventCreateMouseEvent(None, self.Q.kCGEventMouseMoved, (x, y), self.Q.kCGMouseButtonLeft))
        else:
            self.t.XTestFakeMotionEvent(self.d, -1, round(x), round(y), 0)
            self.x.XFlush(self.d)
    def press(self, down: bool) -> None:
        if sys.platform == "win32":
            self._send(0, dx=0, dy=0, data=0, flags=0x2 if down else 0x4, time=0, extra=0)
        elif sys.platform == "darwin":
            Q = self.Q
            Q.CGEventPost(Q.kCGHIDEventTap, Q.CGEventCreateMouseEvent(None, Q.kCGEventLeftMouseDown if down else Q.kCGEventLeftMouseUp, self.at, Q.kCGMouseButtonLeft))
        else:
            self.t.XTestFakeButtonEvent(self.d, 1, down, 0)
            self.x.XFlush(self.d)
    def wheel(self) -> None:
        if sys.platform == "win32":
            self._send(0, dx=0, dy=0, data=(-120) & 0xFFFFFFFF, flags=0x800, time=0, extra=0)
        elif sys.platform == "darwin":
            self.Q.CGEventPost(self.Q.kCGHIDEventTap, self.Q.CGEventCreateScrollWheelEvent(None, self.Q.kCGScrollEventUnitLine, 1, -3))
        else:
            for down in (True, False):
                self.t.XTestFakeButtonEvent(self.d, 5, down, 0)
            self.x.XFlush(self.d)
    def key(self, letter: str, down: bool, held: int = 0) -> None:
        if sys.platform == "win32":
            vk = ord(letter.upper())
            self._send(1, vk=vk, scan=self.u.MapVirtualKeyW(vk, 0), flags=0 if down else 0x2, time=0, extra=0)
        elif sys.platform == "darwin":
            code = "asdfhgzxcv bqweryt123465=97-80]ou[ip lj'k;\\,/nm.".index(letter)
            one = self.Q.CGEventCreateKeyboardEvent(None, code, down)
            self.Q.CGEventSetFlags(one, held)
            self.Q.CGEventPost(self.Q.kCGHIDEventTap, one)
        else:
            code = self.x.XKeysymToKeycode(self.d, self.x.XStringToKeysym(letter.encode()))
            self.t.XTestFakeKeyEvent(self.d, code, down, 0)
            self.x.XFlush(self.d)
    def paste(self) -> None:
        if sys.platform == "win32":
            for vk, flags in ((0x11, 0), (0x56, 0), (0x56, 0x2), (0x11, 0x2)):
                self._send(1, vk=vk, scan=self.u.MapVirtualKeyW(vk, 0), flags=flags, time=0, extra=0)
        elif sys.platform == "darwin":
            for down in (True, False):
                self.key("v", down, self.Q.kCGEventFlagMaskCommand)
        else:
            for name, down in (("Control_L", True), ("v", True), ("v", False), ("Control_L", False)):
                self.key(name, down)
class Drive:
    def __init__(self, app: App, hand: Hand) -> None:
        self.app, self.hand = app, hand
        self.rows: list[tuple[str, str, float | None]] = []
        self.lost: list[tuple[str, str, float, Any]] = []
        self.sends: list[tuple[str, float]] = []
        self.pid = 0
        self.web = ""
        self.wrong: list[str] = []
        self.began = clock()
        self.scene_now = ""
    def place(self) -> None:
        inner = self.app.eval(INNER)
        box = self.app.until(
            f"const one = orden.pages.each().find(([id, one]) => id === {json.dumps(self.web)} && one.shown && one.sent && one.sent.visible && !one.sent.away);"
            " return one ? one[1].sent.pane : null",
            10,
            0.05,
        )
        if not isinstance(inner, dict) or not isinstance(box, dict):
            raise SystemExit(f"the page has no place: {inner} {box}")
        self.inner, self.box = inner, box
    def at(self, fx: float, fy: float, box: dict[str, float] | None = None) -> tuple[float, float]:
        box = box or self.box
        x, y = box["x"] + box["width"] * fx, box["y"] + box["height"] * fy
        if sys.platform == "darwin":
            return self.inner["x"] / self.inner["scale"] + x, self.inner["y"] / self.inner["scale"] + y
        return self.inner["x"] + x * self.inner["ratio"], self.inner["y"] + y * self.inner["ratio"]
    def shown(self, kind: str, sent: float, took: float, seconds: float = 1.5) -> float:
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            with LOCK:
                found = [one["at"] - one["from"] for one in HEARD if one["kind"] == f"shown {kind}" and ours(one) and one["got"] >= sent * 1000]
            if found:
                return round(took + min(found))
            time.sleep(0.02)
        return 0
    def heard(self, kind: str, sent: float, test: Any = None, seconds: float = 6) -> float | None:
        self.sends.append((kind, sent))
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            with LOCK:
                found = [one["at"] for one in HEARD if one["kind"] == kind and ours(one) and one["got"] >= sent * 1000 and one["at"] >= sent * 1000 - DRIFT and (test is None or test(one))]
            if found:
                return max(0, round(min(found) - sent * 1000))
            time.sleep(0.01)
        self.lost.append((self.scene_now, kind, sent, test))
        if len(self.lost) <= 3:
            state = self.app.eval(
                "return { focus: document.hasFocus(), active: document.activeElement?.tagName, pane: orden.workspace.panes.focusedId,"
                " tab: orden.workspace.active?.kind, pages: orden.pages.each().filter(([, one]) => one.sent && one.sent.visible).map(([id, one]) => [id, one.sent.cut, one.sent.away]) }",
                5,
            )
            print(f"{self.scene_now}: a {kind} sent at +{sent - self.began:.1f} s was not heard in 6 s; the app {json.dumps(state)[:400]}; {fronts(self.pid)}", flush=True)
        return None
    def late(self) -> list[str]:
        said = []
        for scene, kind, sent, test in self.lost:
            after = min((at for one, at in self.sends if one == kind and at > sent), default=float("inf")) * 1000
            with LOCK:
                found = sorted(one["got"] for one in HEARD if one["kind"] == kind and ours(one) and sent * 1000 <= one["got"] < after and (test is None or test(one)))
                elsewhere = [f"{one['kind']} {one.get('key', '')} in {one.get('where')}" for one in HEARD if one["kind"].endswith(kind.split()[-1]) and not (one["kind"] == kind and ours(one)) and sent * 1000 <= one["got"] < sent * 1000 + 6000]
            came = f"came {round(found[0] - sent * 1000)} ms late" if found else "never came"
            said.append(f"{scene}: {kind} at +{sent - self.began:.1f} s {came}" + (f", meanwhile {', '.join(elsewhere[:6])}" if elsewhere else ""))
        return said
    def note(self, scene: str, what: str, took: float | None) -> None:
        self.rows.append((scene, what, took))
    def glide(self, scene: str, start: tuple[float, float], end: tuple[float, float], steps: int = 24, inside: bool = True) -> None:
        for one in range(1, steps + 1):
            fx = start[0] + (end[0] - start[0]) * one / steps
            fy = start[1] + (end[1] - start[1]) * one / steps
            sent = clock()
            self.hand.move(*self.at(fx, fy))
            if inside and one % 6 == 0:
                self.note(scene, "move", self.heard("pointermove", sent))
            time.sleep(0.025)
    def click(self, scene: str, fx: float, fy: float, frame: str = "") -> None:
        self.hand.move(*self.at(fx, fy))
        time.sleep(0.05)
        sent = clock()
        self.hand.press(True)
        took = self.heard(frame + "pointerdown", sent)
        self.hand.press(False)
        self.note(scene, frame + "click", took)
        if not frame:
            self.note(scene, "click drawn", self.shown("pointerdown", sent, took) if took is not None else None)
        time.sleep(0.15)
    def typed(self, scene: str, word: str, frame: str = "") -> None:
        for letter in word:
            sent = clock()
            self.hand.key(letter, True)
            self.hand.key(letter, False)
            took = self.heard(frame + "keydown", sent, lambda one, letter=letter: one["key"] == letter)
            self.note(scene, frame + "key", took)
            if not frame:
                self.note(scene, "key drawn", self.shown("keydown", sent, took, 0.3) if took is not None else None)
            time.sleep(0.06)
    def scrolled(self, scene: str, notches: int) -> None:
        for _ in range(notches):
            sent = clock()
            self.hand.wheel()
            self.note(scene, "wheel", self.heard("wheel", sent))
            time.sleep(0.08)
    def scene(self, scene: str) -> None:
        self.scene_now = scene
        now = clock() * 1000
        with LOCK:
            drawing = {one["me"] for one in HEARD if one["kind"] == "heavy" and one["at"] > now - 3000 and one["frames"] > 0}
        print(f"{scene}: {len(drawing)} pages in other tabs drew in the last 3 s", flush=True)
        self.place()
        self.glide(scene, (0.5, 0.6), (0.5, 0.15))
        self.click(scene, 0.5, 0.15)
        self.typed(scene, "orden")
        self.glide(scene, (0.5, 0.15), (0.01, 0.5))
        self.glide(scene, (0.01, 0.5), (0.01, 0.7))
        self.click(scene, 0.5, 0.15)
        self.typed(scene, "lag")
        self.glide(scene, (0.5, 0.15), (0.5, 0.5))
        self.scrolled(scene, 6)
        self.click(scene, 0.78, 0.89)
        self.typed(scene, "secret")
        self.click(scene, 0.22, 0.85, "frame ")
        self.typed(scene, "framed", "frame ")
        self.glide(scene, (0.5, 0.5), (0.5, -0.04), inside=False)
        self.glide(scene, (0.5, -0.04), (-0.05, 0.4), inside=False)
        self.glide(scene, (-0.05, 0.4), (0.4, 0.4))
        self.click(scene, 0.5, 0.15)
        self.typed(scene, "back")
    def switched(self, scene: str, away: str, web: str) -> None:
        self.scene_now = scene + " after a switch"
        for turn in range(3):
            self.app.eval(f"orden.workspace.activate({json.dumps(away)}); return true")
            time.sleep(0.6)
            self.app.eval(f"orden.workspace.activate({json.dumps(web)}); return true")
            began = time.monotonic()
            alone = self.app.until(
                f"const pane = (() => {{ {PANES} }})().find((one) => one.front === {json.dumps(web)});"
                f" return pane && pane.shown.length === 1 && pane.shown[0] === {json.dumps(web)} ? true : null",
                10,
                0.02,
            )
            if not alone:
                seen = self.app.eval(PANES, 5)
                self.wrong.append(f"{scene}: switch {turn + 1}, the page's pane did not show it alone 10 s after the switch: {json.dumps(seen)[:600]}")
                continue
            print(f"{scene}: the page alone was shown {round((time.monotonic() - began) * 1000)} ms after the switch", flush=True)
            self.place()
            self.click(scene, 0.4 + turn * 0.1, 0.12)
            self.typed(scene, "ab")
    def words(self, url: str) -> None:
        look = f"return [(await orden.invoke('web_look', {{ tab: {json.dumps(self.web)} }})).edited]"
        def edited(what: str, *right: bool | None) -> None:
            waited(lambda: True if self.app.eval(look) in [[one] for one in right] else None, 5)
            said = self.app.eval(look)
            print(f"typed text: {what}: edited {said}", flush=True)
            if said not in [[one] for one in right]:
                self.wrong.append(f"typed text: {what}: the app was told edited {said}, not {' or '.join(map(str, right))}")
        def after(act: Callable[[], Any], kind: str, where: str) -> dict[str, Any]:
            began = len(HEARD)
            act()
            said = waited(lambda: next((one for one in HEARD[began:] if one["kind"] == kind and one["where"] == where), None), 20)
            if said is None:
                raise SystemExit(f"typed text: {kind} never came from {where}")
            return dict(said)
        def went(how: str) -> None:
            after(lambda: self.app.eval(f"orden.pages.go({json.dumps(self.web)}, {json.dumps(f'{url}/words?{how}')}); return true"), "words shown", how)
        for how in ("beforeinput", "keydown", "paste", "editcontext", "contenteditable", "frame"):
            went(how)
            self.place()
            self.hand.move(*self.at(0.5, 0.75 if how == "frame" else 0.25))
            self.hand.press(True)
            self.hand.press(False)
            self.hand.wheel()
            edited(f"{how}, only clicked and scrolled", False)
            write = self.hand.paste if how == "paste" else lambda: [self.hand.key("a", down) for down in (True, False)]
            after(write, *(("frame keydown", "/frame") if how == "frame" else ("words written", how)))
            edited(f"{how}, written into", True)
        went("left")
        edited("the page gone to next", False)
        for how in ("frame", "contenteditable"):
            back = after(lambda: self.app.eval(f"orden.pages.step({json.dumps(self.web)}, 'back'); return true"), "words shown", how)
            print(f"typed text: back to {how}: {json.dumps(back)}", flush=True)
            if back["cached"]:
                edited(f"{how}, taken back from the engine's cache", True, None)
            else:
                self.wrong.append(f"typed text: back to {how}: the engine loaded the page anew, so no kept page was asked")
COVER = {
    "win32": """
import sys, tkinter
root = tkinter.Tk()
root.overrideredirect(True)
root.geometry(f"{root.winfo_screenwidth()}x{root.winfo_screenheight()}+0+0")
root.attributes("-topmost", True)
root.configure(background="#336")
root.after(int(float(sys.argv[1]) * 1000), root.destroy)
root.mainloop()
""",
    "darwin": """
import sys, AppKit
app = AppKit.NSApplication.sharedApplication()
app.setActivationPolicy_(AppKit.NSApplicationActivationPolicyAccessory)
cover = AppKit.NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(AppKit.NSScreen.mainScreen().frame(), AppKit.NSWindowStyleMaskBorderless, AppKit.NSBackingStoreBuffered, False)
cover.setBackgroundColor_(AppKit.NSColor.colorWithSRGBRed_green_blue_alpha_(0.2, 0.2, 0.4, 1))
cover.setLevel_(AppKit.NSStatusWindowLevel)
cover.orderFrontRegardless()
AppKit.NSRunLoop.currentRunLoop().runUntilDate_(AppKit.NSDate.dateWithTimeIntervalSinceNow_(float(sys.argv[1])))
""",
    "linux": """
import ctypes, sys, time
x = ctypes.CDLL("libX11.so.6")
x.XOpenDisplay.restype = ctypes.c_void_p
x.XOpenDisplay.argtypes = [ctypes.c_char_p]
x.XDefaultRootWindow.restype = ctypes.c_ulong
x.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
x.XDisplayWidth.argtypes = x.XDisplayHeight.argtypes = [ctypes.c_void_p, ctypes.c_int]
x.XCreateSimpleWindow.restype = ctypes.c_ulong
x.XCreateSimpleWindow.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_int, ctypes.c_uint, ctypes.c_uint, ctypes.c_uint, ctypes.c_ulong, ctypes.c_ulong]
x.XMapRaised.argtypes = x.XDestroyWindow.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
x.XFlush.argtypes = [ctypes.c_void_p]
d = x.XOpenDisplay(None)
if not d:
    raise SystemExit("no display to cover")
cover = x.XCreateSimpleWindow(d, x.XDefaultRootWindow(d), 0, 0, x.XDisplayWidth(d, 0), x.XDisplayHeight(d, 0), 0, 0, 0x333366)
x.XMapRaised(d, cover)
x.XFlush(d)
time.sleep(float(sys.argv[1]))
x.XDestroyWindow(d, cover)
x.XFlush(d)
""",
}
def window(app: App, command: str) -> Any:
    said = app.eval(f"return await window.__TAURI_INTERNALS__.invoke('plugin:window|{command}', {{ label: 'main' }}) ?? true", 30)
    if isinstance(said, dict):
        raise SystemExit(f"the window refused {command}: {said.get('error', said)}")
    return said
def restored(pid: int) -> None:
    if sys.platform == "darwin":
        from ApplicationServices import AXUIElementCreateApplication, AXUIElementSetAttributeValue
        from native_app import _ax
        for one in _ax(AXUIElementCreateApplication(pid), "AXWindows") or []:
            if _ax(one, "AXMinimized"):
                AXUIElementSetAttributeValue(one, "AXMinimized", False)
def away(app: App, pid: int, how: str, seconds: float) -> None:
    if how == "minimised":
        window(app, "minimize")
        time.sleep(seconds)
        restored(pid)
    else:
        subprocess.run([sys.executable, "-c", COVER[sys.platform], str(seconds)], check=True, timeout=seconds + 60)
    forward(app, pid)
    if window(app, "is_minimized") is not False:
        raise SystemExit(f"the window is still minimised after {how}")
    time.sleep(0.3)
def hangs(identifier: str) -> dict[str, tuple[float, str]]:
    home = pathlib.Path.home()
    folders = [
        pathlib.Path(os.environ.get("LOCALAPPDATA") or home) / identifier,
        home / "Library" / "Logs" / identifier,
        pathlib.Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share") / identifier,
    ]
    said: dict[str, tuple[float, str]] = {}
    for one in (one for folder in folders for one in folder.glob("**/crash-reports/*.json")):
        try:
            report = json.loads(one.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if report.get("kind") in ("engine", "freeze"):
            said[one.name] = (float(report.get("at") or 0), f"{report.get('kind')}: {report.get('summary')} {str(report.get('stack') or '')[:200]}")
    return said
def fronts(pid: int) -> str:
    if sys.platform != "win32":
        return ""
    from ctypes import wintypes as W
    u = ctypes.WinDLL("user32", use_last_error=True)
    u.GetForegroundWindow.restype = W.HWND
    u.WindowFromPoint.restype = W.HWND
    u.WindowFromPoint.argtypes = [W.POINT]
    def who(window: Any) -> str:
        owner = W.DWORD()
        u.GetWindowThreadProcessId(window, ctypes.byref(owner))
        name = ctypes.create_unicode_buffer(64)
        u.GetClassNameW(window, name, 64)
        return f"{name.value} of {'Orden' if owner.value == pid else owner.value}"
    at = W.POINT()
    u.GetCursorPos(ctypes.byref(at))
    return f"in front {who(u.GetForegroundWindow())}, under the pointer {who(u.WindowFromPoint(at))}"
def ours(one: dict[str, Any]) -> bool:
    return one.get("where") == ("/frame" if one["kind"].startswith("frame ") else "/input")
def stalls(identifier: str) -> list[str]:
    home = pathlib.Path.home()
    folders = [
        pathlib.Path(os.environ.get("LOCALAPPDATA") or home) / identifier,
        home / "Library" / "Logs" / identifier,
        pathlib.Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share") / identifier,
    ]
    return [line for folder in folders for log in folder.glob("**/orden.log") for line in log.read_text(encoding="utf-8", errors="replace").splitlines() if "stall" in line]
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--limit", type=float, default=LIMIT)
    parser.add_argument("--tabs", type=int, default=12)
    parser.add_argument("--minutes", type=float, default=0)
    parser.add_argument("--away", type=float, default=60)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{site.server_address[1]}"
    config = config_of(args.identifier)
    fresh(config)
    stalled = len(stalls(args.identifier))
    hung = set(hangs(args.identifier))
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-web-input-spaces-"))
    process = subprocess.Popen([str(args.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)}, cwd=str(args.exe.parent))
    wrong: list[str] = []
    drive: Drive | None = None
    pulse: Pulse | None = None
    app_said: dict[str, Any] = {}
    shown = "orden.pages.each().some(([id, one]) => id === %s && one.shown && one.sent && one.sent.visible) || null"
    try:
        app = endpoint(config, process.pid, secret)
        app.up()
        forward(app, process.pid)
        time.sleep(2)
        web = app.eval(f"const ws = orden.workspace; const web = ws.openPage({json.dumps(url + '/input')}); ws.activate(web); return web")
        if not isinstance(web, str) or app.until(shown % json.dumps(web), 40) is not True:
            raise SystemExit(f"the page was never shown: {web}")
        stop = time.monotonic() + 30
        while time.monotonic() < stop and not any(one["kind"] == "ready" for one in HEARD):
            time.sleep(0.2)
        if not any(one["kind"] == "ready" for one in HEARD):
            raise SystemExit("the page never said it was ready")
        time.sleep(1.5)
        forward(app, process.pid)
        time.sleep(0.5)
        app.eval(BEAT)
        stalled = len(stalls(args.identifier))
        pulse = Pulse(app)
        drive = Drive(app, Hand())
        drive.pid = process.pid
        drive.web = web
        drive.scene("alone")
        drive.web = app.eval(f"const ws = orden.workspace; const one = ws.openPage({json.dumps(url + '/words')}); ws.activate(one); return one")
        if app.until(shown % json.dumps(drive.web), 20) is not True:
            raise SystemExit("the page of words was never shown")
        drive.words(url)
        app.eval(f"orden.workspace.closeEach([{json.dumps(drive.web)}], false); orden.workspace.activate({json.dumps(web)}); return true")
        drive.web = web
        others: list[str] = []
        for n in range(args.tabs - 1):
            address = f"{url}/{'heavy' if n % 2 else 'frame'}?{n}"
            one = app.eval(f"const ws = orden.workspace; const one = ws.openPage({json.dumps(address)}); ws.activate(one); return one")
            if isinstance(one, str):
                others.append(one)
                app.until(shown % json.dumps(one), 20)
        heavy = others[1] if len(others) > 1 else web
        app.eval(f"orden.workspace.activate({json.dumps(web)}); return true")
        if app.until(shown % json.dumps(web), 20) is not True:
            raise SystemExit("the page was never shown again among the other tabs")
        time.sleep(1)
        scene = f"among {len(others) + 1} tabs"
        drive.scene(scene)
        drive.switched(scene, heavy, web)
        if window(app, "is_maximized") is not True:
            window(app, "toggle_maximize")
        time.sleep(2)
        forward(app, process.pid)
        time.sleep(0.5)
        drive.scene("maximised")
        drive.switched("maximised", heavy, web)
        split = app.eval(
            f"const ws = orden.workspace; const web = {json.dumps(web)}; const left = ws.panes.focusedId;"
            " const note = ws.openBlank('Note', '# Note' + String.fromCharCode(10, 10) + 'Words beside the page');"
            " const right = ws.panes.split('row', left); if (!right) return null; ws.moveTab(web, right.id); ws.activate(web);"
            " if (!ws.panel) ws.toggleSidebar('left'); return { left, note: ws.tabs.find((one) => one.kind !== 'web' && one.title === 'Note')?.id ?? null }"
        )
        if not isinstance(split, dict):
            raise SystemExit(f"no note beside the page: {split}")
        time.sleep(2)
        if app.until(shown % json.dumps(web), 20) is not True:
            raise SystemExit("the page beside the note was never shown")
        time.sleep(1)
        drive.place()
        left = app.eval(f"const b = document.querySelector('[data-pane=\"{split['left']}\"]')?.getBoundingClientRect(); return b ? {{ x: b.x, y: b.y, width: b.width, height: b.height }} : null")
        scene = "beside a note"
        drive.scene_now = scene
        for turn in range(2):
            if isinstance(left, dict):
                drive.hand.move(*drive.at(0.5, 0.4, left))
                drive.hand.press(True)
                drive.hand.press(False)
                time.sleep(0.2)
                for letter in "words":
                    drive.hand.key(letter, True)
                    drive.hand.key(letter, False)
                    time.sleep(0.06)
            drive.click(scene, 0.5, 0.15)
            drive.typed(scene, "page")
        drive.scene(scene)
        for how in ("minimised", "covered"):
            if args.away > 0:
                away(app, process.pid, how, args.away)
                drive.scene(f"after {args.away:.0f} s {how}")
        stop = time.monotonic() + args.minutes * 60
        while time.monotonic() < stop:
            drive.scene("held open")
            drive.switched("held open", heavy, web)
        app_said = app.eval(BEAT) or {}
    except (SystemExit, Exception) as error:
        wrong.append(f"{type(error).__name__}: {error}")
    finally:
        if pulse:
            pulse.on = False
        ending = time.time() * 1000
        moved = round(ending - clock() * 1000)
        ended(process)
        site.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
    if drive:
        for scene in dict.fromkeys(one[0] for one in drive.rows):
            for what in dict.fromkeys(one[1] for one in drive.rows if one[0] == scene):
                took = [one[2] for one in drive.rows if one[0] == scene and one[1] == what]
                seen = [one for one in took if one is not None]
                lost = len(took) - len(seen)
                worst = max(seen) if seen else None
                middle = statistics.median(seen) if seen else None
                print(f"{scene}: {what} x{len(took)}: median {middle} ms, worst {worst} ms, never reached the page {lost}", flush=True)
                if lost:
                    wrong.append(f"{scene}: {lost} of {len(took)} {what} inputs never reached the page")
                if worst is not None and worst > args.limit:
                    wrong.append(f"{scene}: a {what} reached the page after {worst} ms, over {args.limit:.0f} ms: {took}")
    if drive:
        wrong.extend(drive.wrong)
        for line in drive.late()[:30]:
            print(f"  lost {line}", flush=True)
        with LOCK:
            failed = {}
            for one in HEARD:
                failed[one.get("where")] = max(failed.get(one.get("where"), 0), one.get("failed") or 0)
        print(f"reports the pages sent again after a failed send: {sum(failed.values())} {failed}", flush=True)
        for kind in ("keydown", "pointerdown", "wheel"):
            sent = [at for one, at in drive.sends if one == kind]
            came = sorted(one["at"] / 1000 for one in HEARD if one["kind"] == kind and ours(one))
            bursts = [round(at - drive.began, 1) for at, before in zip(came[1:], came) if at - before < 0.01]
            print(f"{kind}: {len(sent)} sent, {len(came)} reached the page; at once at +{sorted(set(bursts))[:10]} s", flush=True)
    drawn = sorted(round(one["at"] - one["from"]) for one in HEARD if one["kind"].startswith("shown "))
    print(f"the runner's wall clock moved {moved} ms against its steady clock while the drive ran", flush=True)
    print(f"inputs drawn 16 ms or more after they came: {len(drawn)}, the slowest {drawn[-5:]} ms", flush=True)
    if drawn and drawn[-1] > args.limit:
        wrong.append(f"an input was drawn {drawn[-1]} ms after it came, over {args.limit:.0f} ms")
    if pulse:
        print(f"the app's window: its script held {app_said.get('worst')} ms at most, its longest frame {app_said.get('long')} ms, an asked answer took {round(pulse.worst)} ms at most", flush=True)
        if pulse.worst > 2000:
            wrong.append(f"the app took {round(pulse.worst)} ms to answer once")
    hanging = [f"{(at - ending) / 1000:+.1f} s before the end: {line}" for name, (at, line) in hangs(args.identifier).items() if name not in hung and at < ending]
    print(f"hang reports: {len(hanging)}", flush=True)
    for line in hanging[:10]:
        print(f"  {line}", flush=True)
    if hanging:
        wrong.append(f"the app kept {len(hanging)} hang reports")
    stuck = stalls(args.identifier)[stalled:]
    print(f"the app's own stall lines: {len(stuck)}", flush=True)
    for line in stuck[:20]:
        print(f"  {line[:300]}", flush=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    print("every input reached the page in time: " + ("no" if wrong else "yes"), flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
