from __future__ import annotations
import json
import pathlib
import sys
import time
from typing import Any
from heavy_paper import typed
from native_app import Driven, Hand, Point, run, to_screen

SPAN = """
(() => {
  const line = [...document.querySelectorAll('.pages .sheet .words > div')].find((one) => one.textContent.startsWith(%s))
  if (!line) return null
  const box = line.getBoundingClientRect()
  return { x: box.x, y: box.y, width: box.width, height: box.height }
})()
"""
CLOSE = """
(() => {
  const close = document.querySelector('.pages .sheet canvas.close.there')
  const box = close?.getBoundingClientRect()
  const sheet = document.querySelector('.pages .sheet')?.getBoundingClientRect()
  return { pixels: close ? close.width : 0, shown: box ? box.width * devicePixelRatio : 0, wide: sheet ? sheet.width : 0 }
})()
"""
ZOOM_IN = """
(() => {
  const host = document.querySelector('.pages')
  const box = host.getBoundingClientRect()
  for (let step = 0; step < %d; step++) {
    host.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -100, clientX: box.x + 120, clientY: box.y + 120, bubbles: true, cancelable: true }))
  }
  return true
})()
"""
UNDER = """
(() => {
  const host = document.querySelector('.pages').getBoundingClientRect()
  const lines = [...document.querySelectorAll('.pages .sheet .words > div')]
  for (const line of lines) {
    const box = line.getBoundingClientRect()
    const top = Math.max(box.top, host.top + 40)
    const bottom = Math.min(box.bottom, host.bottom - 40)
    const left = Math.max(box.left + 1, host.left + 40)
    const right = Math.min(box.right - 1, host.right - 40)
    if (line.textContent.length > 10 && bottom - top > 4 && right - left > 80) {
      return { text: line.textContent, y: (top + bottom) / 2, left, right }
    }
  }
  return null
})()
"""
HEAR = """
(() => {
  window.__heard = []
  const note = (event) => window.__heard.push([event.type, event.pointerType ?? '', String(event.target?.className ?? '').slice(0, 24), Math.round(event.clientX ?? 0), Math.round(event.clientY ?? 0)].join(' '))
  for (const kind of ['pointerdown', 'pointerup', 'pointercancel', 'contextmenu', 'touchstart', 'touchcancel', 'mousedown', 'mouseup', 'selectstart']) addEventListener(kind, note, true)
  return true
})()
"""
HEARD = "(() => { const said = window.__heard.splice(0); return said.length > 24 ? [...said.slice(0, 12), '…', ...said.slice(-12)] : said })()"
STILL, STRETCH = 250, 1.15
SCROLL = """
const [frames, step, hide] = %s
document.getElementById('no-words')?.remove()
if (hide) { const style = document.createElement('style'); style.id = 'no-words'; style.textContent = '.pages .sheet .words { display: none !important }'; document.head.append(style) }
const laid = () => document.querySelectorAll('.pages .sheet .words span').length
for (let count = laid(), calm = 0, turns = 0; calm < 1000 && turns < 100; turns++) {
  await new Promise((done) => setTimeout(done, 100))
  calm = laid() === count ? calm + 100 : 0
  count = laid()
}
const host = document.querySelector('.pages')
const box = host.getBoundingClientRect()
const column = host.querySelector('.column')
const rise = () => new DOMMatrix(getComputedStyle(column).transform).f
const from = rise()
const gaps = []
let built = 0
const watching = new MutationObserver((changes) => { for (const change of changes) if (change.target.classList?.contains('words')) built += change.addedNodes.length })
watching.observe(host, { childList: true, subtree: true })
await new Promise((done) => {
  let last = 0
  let count = 0
  const frame = (now) => {
    if (last) gaps.push(now - last)
    last = now
    host.dispatchEvent(new WheelEvent('wheel', { deltaY: step, deltaMode: 0, bubbles: true, cancelable: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }))
    if (++count < frames) requestAnimationFrame(frame)
    else done()
  }
  requestAnimationFrame(frame)
})
watching.disconnect()
document.getElementById('no-words')?.remove()
const sorted = [...gaps].sort((a, b) => a - b)
return { mean: gaps.reduce((sum, one) => sum + one, 0) / gaps.length, p95: sorted[Math.floor(sorted.length * 0.95)], long: gaps.filter((one) => one > 50).length, most: sorted.at(-1), moved: from - rise(), built }
"""
class Pointers:
    def __init__(self) -> None:
        import ctypes
        from ctypes import wintypes
        self.ctypes = ctypes
        self.user32 = ctypes.WinDLL("user32", use_last_error=True)
        class PointerInfo(ctypes.Structure):
            _fields_ = [
                ("pointerType", wintypes.DWORD),
                ("pointerId", ctypes.c_uint32),
                ("frameId", ctypes.c_uint32),
                ("pointerFlags", ctypes.c_uint32),
                ("sourceDevice", wintypes.HANDLE),
                ("hwndTarget", wintypes.HWND),
                ("ptPixelLocation", wintypes.POINT),
                ("ptHimetricLocation", wintypes.POINT),
                ("ptPixelLocationRaw", wintypes.POINT),
                ("ptHimetricLocationRaw", wintypes.POINT),
                ("dwTime", wintypes.DWORD),
                ("historyCount", ctypes.c_uint32),
                ("InputData", ctypes.c_int32),
                ("dwKeyStates", wintypes.DWORD),
                ("PerformanceCount", ctypes.c_uint64),
                ("ButtonChangeType", ctypes.c_int),
            ]
        class PenInfo(ctypes.Structure):
            _fields_ = [
                ("pointerInfo", PointerInfo),
                ("penFlags", ctypes.c_uint32),
                ("penMask", ctypes.c_uint32),
                ("pressure", ctypes.c_uint32),
                ("rotation", ctypes.c_uint32),
                ("tiltX", ctypes.c_int32),
                ("tiltY", ctypes.c_int32),
            ]
        class TouchInfo(ctypes.Structure):
            _fields_ = [
                ("pointerInfo", PointerInfo),
                ("touchFlags", ctypes.c_uint32),
                ("touchMask", ctypes.c_uint32),
                ("rcContact", wintypes.RECT),
                ("rcContactRaw", wintypes.RECT),
                ("orientation", ctypes.c_uint32),
                ("pressure", ctypes.c_uint32),
            ]
        class Either(ctypes.Union):
            _fields_ = [("touchInfo", TouchInfo), ("penInfo", PenInfo)]
        class TypeInfo(ctypes.Structure):
            _fields_ = [("type", wintypes.DWORD), ("u", Either)]
        self.TypeInfo = TypeInfo
        self.user32.CreateSyntheticPointerDevice.restype = wintypes.HANDLE
        self.user32.CreateSyntheticPointerDevice.argtypes = [wintypes.DWORD, wintypes.ULONG, wintypes.DWORD]
        self.user32.InjectSyntheticPointerInput.argtypes = [wintypes.HANDLE, ctypes.POINTER(TypeInfo), ctypes.c_uint32]
        self.devices: dict[int, Any] = {}
    def _device(self, kind: int) -> Any:
        if kind not in self.devices:
            made = self.user32.CreateSyntheticPointerDevice(kind, 1, 1)
            if not made:
                raise OSError(f"CreateSyntheticPointerDevice({kind}) failed: {self.ctypes.get_last_error()}")
            self.devices[kind] = made
        return self.devices[kind]
    def _send(self, kind: int, at: Point, flags: int) -> None:
        one = self.TypeInfo()
        one.type = kind
        info = one.u.penInfo.pointerInfo if kind == 3 else one.u.touchInfo.pointerInfo
        info.pointerType = kind
        info.pointerId = 0
        info.pointerFlags = flags
        info.ptPixelLocation.x = round(at[0])
        info.ptPixelLocation.y = round(at[1])
        if kind == 3:
            one.u.penInfo.penMask = 0x1
            one.u.penInfo.pressure = 512 if flags & 0x4 else 0
        else:
            one.u.touchInfo.touchMask = 0x4
            one.u.touchInfo.pressure = 512
            box = one.u.touchInfo.rcContact
            box.left, box.top, box.right, box.bottom = round(at[0]) - 2, round(at[1]) - 2, round(at[0]) + 2, round(at[1]) + 2
        if not self.user32.InjectSyntheticPointerInput(self._device(kind), self.ctypes.byref(one), 1):
            raise OSError(f"InjectSyntheticPointerInput failed: {self.ctypes.get_last_error()}")
    def stroke(self, kind: int, start: Point, end: Point, hold: float = 0) -> None:
        down = 0x2 | 0x4 | 0x2000
        if kind == 3:
            self._send(kind, start, 0x2 | 0x20000)
            time.sleep(0.05)
        self._send(kind, start, down | 0x10000)
        waited = 0.0
        while waited < hold:
            time.sleep(0.05)
            waited += 0.05
            self._send(kind, start, down | 0x20000)
        for step in range(1, 13):
            at = (start[0] + (end[0] - start[0]) * step / 12, start[1] + (end[1] - start[1]) * step / 12)
            self._send(kind, at, down | 0x20000)
            time.sleep(0.03)
        self._send(kind, end, (0x2 if kind == 3 else 0) | 0x2000 | 0x40000)
        if kind == 3:
            time.sleep(0.05)
            self._send(kind, end, 0x20000)
        time.sleep(0.5)
def walk(app: Driven, _: object) -> None:
    if sys.platform not in ("win32", "darwin"):
        raise SystemExit("this drive is for the Windows and macOS builds; the Linux engines are driven by test/e2e/pages-words.py")
    app.start()
    hand, root = Hand(), pathlib.Path(app.space("Notes"))
    def warn(words: str) -> None:
        print(f"::warning::{words}", flush=True)
    def opened(name: str, paper: bytes, first: str) -> None:
        pdf = app.written(root / name, paper)
        app.eval(f"await orden.workspace.openPdf({json.dumps(pdf)}, 1); return true")
        if app.until(SPAN % json.dumps(first), 60) is None:
            raise SystemExit(f"the notebook never showed the words of {name}")
    opened("Words.pdf", typed([[f"Line {row}: the kestrel hangs above the field." for row in range(1, 61)]]), "Line 60:")
    screen = to_screen(app)
    print(f"engine: {app.eval('navigator.userAgent')}", flush=True)
    def line(number: int) -> tuple[dict[str, float], float]:
        box = app.eval(SPAN % json.dumps(f"Line {number}:"))
        if not isinstance(box, dict):
            raise SystemExit(f"no words for line {number}: {box}")
        return box, box["y"] + box["height"] / 2
    def drag(start: Point, end: Point) -> str:
        hand.move(*start)
        time.sleep(0.2)
        hand.press(True)
        hand.glide(start, end)
        hand.press(False)
        return chosen()
    def chosen() -> str:
        return str(app.until("String(getSelection()) || null", 2) or "")
    def menu() -> list[str]:
        rows = app.until("const rows = [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((one) => one.innerText.trim()); return rows.length ? rows : null", 2)
        return rows if isinstance(rows, list) else []
    def shut_menu() -> None:
        app.eval("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); getSelection().removeAllRanges(); return true")
        app.until("document.querySelector('[role=menu]') ? null : true", 2)
    app.eval(HEAR)
    box, middle = line(3)
    said = drag(screen(box["x"] + 1, middle), screen(box["x"] + box["width"] + 4, middle))
    print(f"the mouse dragged over line 3: {said!r}; heard {app.eval(HEARD)}", flush=True)
    if "Line 3: the kestrel hangs above the field." not in said:
        app.wrong.append(f"a mouse drag over a line of the PDF chose {said!r}")
    shut_menu()
    if sys.platform == "win32":
        try:
            pointers = Pointers()
            box, middle = line(8)
            pointers.stroke(3, screen(box["x"] + 1, middle), screen(box["x"] + box["width"] - 1, middle))
            said, rows = chosen(), menu()
            print(f"a pen over line 8: {said!r}; menu {rows}; heard {app.eval(HEARD)}", flush=True)
            if "Line 8: the kestrel hangs above the field." not in said:
                app.wrong.append(f"a pen in Select over a line of the PDF chose {said!r}")
            if not any(one.startswith("Copy") for one in rows):
                app.wrong.append(f"after a pen chose words its menu has no Copy: {rows}")
            shut_menu()
            box, middle = line(10)
            pointers.stroke(2, screen(box["x"] + box["width"] * 0.38, middle), screen(box["x"] + box["width"] - 1, middle), hold=0.9)
            said, rows = chosen(), menu()
            print(f"a finger held on 'kestrel' and dragged: {said!r}; menu {rows}; heard {app.eval(HEARD)}", flush=True)
            if "kestrel" not in said or "Line 10" in said:
                app.wrong.append(f"a finger held on a word chose {said!r}")
            elif "hangs above" not in said:
                warn(f"a finger held on a word chose {said!r}; dragging on did not reach further, as this engine hands the touch to its own selection")
            if not any(one.startswith("Copy") for one in rows):
                app.wrong.append(f"after a finger chose words its menu has no Copy: {rows}")
            shut_menu()
        except OSError as error:
            warn(f"pen and touch could not be made on this machine: {error}")
        sheet = "const b = document.querySelector('.pages .sheet').getBoundingClientRect(); return { top: b.top, width: b.width }"
        host = app.eval("const b = document.querySelector('.pages').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }")
        hand.move(*screen(host["x"], host["y"]))
        time.sleep(0.2)
        before = app.eval(sheet)
        hand.wheel(-3)
        after = app.until(f"const was = {json.dumps(before['top'])}; const now = (() => {{ {sheet} }})(); return now.top < was ? now : null", 5)
        print(f"a mouse wheel over the notebook, with two-finger pans heard: {before} -> {after}", flush=True)
        if after is None:
            app.wrong.append(f"a mouse wheel no longer scrolls a notebook: it stayed at {before}")
        before = app.eval(sheet)
        hand.key("Control_L", True)
        time.sleep(0.05)
        hand.wheel(3)
        time.sleep(0.2)
        hand.key("Control_L", False)
        after = app.until(f"const was = {json.dumps(before['width'])}; const now = (() => {{ {sheet} }})(); return now.width > was ? now : null", 5)
        print(f"Ctrl and the wheel, as a touchpad's pinch comes: {before} -> {after}", flush=True)
        if after is None:
            app.wrong.append(f"Ctrl and the wheel no longer zoom a notebook: it stayed at {before}")
    else:
        warn("a Mac has no pen or touch to make from outside the app; only the mouse was driven")
    for wanted in (8, 16, 32):
        first = app.eval(CLOSE)
        for _ in range(40):
            if app.eval(CLOSE)["wide"] >= first["wide"] * wanted / 2:
                break
            app.eval(ZOOM_IN % 3)
            time.sleep(0.05)
        app.until(f"const seen = {CLOSE.strip()}; return seen.pixels && seen.shown / seen.pixels <= {STRETCH} ? true : null", 5)
        seen = app.eval(CLOSE)
        stretch = seen["shown"] / seen["pixels"] if seen["pixels"] else 99
        print(f"zoomed in about {wanted}x: the close-up is {seen['pixels']} pixels for {seen['shown']:.0f} on screen ({stretch:.2f}x)", flush=True)
        if stretch > STRETCH:
            app.wrong.append(f"zoomed in about {wanted}x the words are stretched {stretch:.2f}x")
    under = app.until(UNDER, 5)
    if isinstance(under, dict):
        said = drag(screen(under["left"], under["y"]), screen(under["right"], under["y"]))
        print(f"zoomed in, the mouse dragged over {under['text'][:30]!r}: {said[:40]!r}", flush=True)
        if not said.strip() or said not in under["text"]:
            app.wrong.append(f"zoomed in, a drag over words chose {said!r}")
    else:
        warn("no words under the middle of the page zoomed in")
    words = "the kestrel hangs above the field while the river turns slowly under a grey and patient sky"
    opened("Long.pdf", typed([[f"P{page} L{row}: {words}" for row in range(1, 71)] for page in range(1, 121)], 7, 36, 40, 11), "P1 L1:")
    for step, hide in ((40, False), (40, True), (-40, False), (-40, True)):
        got = app.eval(SCROLL % json.dumps([300, step, hide]), 60)
        print(f"a 120-page PDF scrolled {step:+d}px a frame {'without' if hide else 'with'} its words: mean {got['mean']:.1f} ms, p95 {got['p95']:.1f} ms, {got['long']} frames over 50 ms, the longest {got['most']:.0f} ms, moved {got['moved']:.0f}, {got['built']} word nodes laid out", flush=True)
        if got["built"] and got["most"] < STILL:
            app.wrong.append(f"words were laid out for {got['built']} nodes while a long PDF scrolled")
if __name__ == "__main__":
    run(walk)
