from __future__ import annotations
import sys
import time
from collections.abc import Callable
from typing import Any
from native_app import Driven, Site, box, middle, run, to_screen, waited

PAGE = b"""<!doctype html><meta name="viewport" content="width=device-width"><title>pinch</title>
<body style="margin:0;font:16px sans-serif">
<div style="height:3000px;background:linear-gradient(#fff,#88f)">two fingers</div>
<script>
const heard = { wheels: 0 }
addEventListener('wheel', (event) => { if (event.ctrlKey) heard.wheels++ }, { passive: true })
const tell = () => fetch('/said', {
  method: 'POST',
  body: JSON.stringify({
    scale: visualViewport.scale, seen: visualViewport.width, ratio: devicePixelRatio,
    wheels: heard.wheels,
  }),
}).catch(() => {})
setInterval(tell, 150)
</script>"""
class Windows:
    def __init__(self) -> None:
        import ctypes
        from ctypes import wintypes
        self.ctypes, self.wintypes = ctypes, wintypes
        self.user32 = ctypes.WinDLL("user32", use_last_error=True)
        self.user32.WindowFromPoint.argtypes = [wintypes.POINT]
        self.user32.WindowFromPoint.restype = wintypes.HWND
        self.user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    def pinch(self, at: tuple[float, float]) -> None:
        x, y = round(at[0]), round(at[1])
        self.user32.SetCursorPos(x, y)
        time.sleep(0.3)
        under = self.user32.WindowFromPoint(self.wintypes.POINT(x, y))
        name = self.ctypes.create_unicode_buffer(128)
        self.user32.GetClassNameW(under, name, 128)
        print(f"under the fingers: {name.value}", flush=True)
        point = ((y & 0xFFFF) << 16) | (x & 0xFFFF)
        for _ in range(6):
            self.user32.PostMessageW(under, 0x020A, (120 << 16) | 0x0008, point)
            time.sleep(0.05)
    def ctrl_wheel(self, at: tuple[float, float]) -> None:
        self.user32.SetCursorPos(round(at[0]), round(at[1]))
        time.sleep(0.3)
        self.user32.keybd_event(0x11, 0, 0, 0)
        time.sleep(0.1)
        self.user32.mouse_event(0x0800, 0, 0, 120, 0)
        time.sleep(0.3)
        self.user32.keybd_event(0x11, 0, 0x0002, 0)
class Linux:
    def __init__(self) -> None:
        from evdev import AbsInfo, UInput, ecodes
        self.e = ecodes
        wide, tall = AbsInfo(0, 0, 4000, 0, 0, 40), AbsInfo(0, 0, 2500, 0, 0, 40)
        self.pad = UInput(
            {
                ecodes.EV_KEY: [
                    ecodes.BTN_LEFT, ecodes.BTN_TOOL_FINGER, ecodes.BTN_TOOL_DOUBLETAP,
                    ecodes.BTN_TOOL_TRIPLETAP, ecodes.BTN_TOUCH,
                ],
                ecodes.EV_ABS: [
                    (ecodes.ABS_X, wide), (ecodes.ABS_Y, tall),
                    (ecodes.ABS_MT_SLOT, AbsInfo(0, 0, 4, 0, 0, 0)),
                    (ecodes.ABS_MT_TRACKING_ID, AbsInfo(0, 0, 65535, 0, 0, 0)),
                    (ecodes.ABS_MT_POSITION_X, wide), (ecodes.ABS_MT_POSITION_Y, tall),
                ],
            },
            name="Orden drive touchpad",
            bustype=0x18,
            input_props=[ecodes.INPUT_PROP_POINTER, ecodes.INPUT_PROP_BUTTONPAD],
        )
        time.sleep(2)
    def fingers(self, at: list[tuple[int, int] | None]) -> None:
        e, pad = self.e, self.pad
        for slot, where in enumerate(at):
            pad.write(e.EV_ABS, e.ABS_MT_SLOT, slot)
            if where is None:
                pad.write(e.EV_ABS, e.ABS_MT_TRACKING_ID, -1)
                continue
            pad.write(e.EV_ABS, e.ABS_MT_TRACKING_ID, 100 + slot)
            pad.write(e.EV_ABS, e.ABS_MT_POSITION_X, where[0])
            pad.write(e.EV_ABS, e.ABS_MT_POSITION_Y, where[1])
        down = sum(1 for where in at if where)
        pad.write(e.EV_KEY, e.BTN_TOUCH, int(down > 0))
        pad.write(e.EV_KEY, e.BTN_TOOL_DOUBLETAP, int(down == 2))
        first = next((where for where in at if where), None)
        if first:
            pad.write(e.EV_ABS, e.ABS_X, first[0])
            pad.write(e.EV_ABS, e.ABS_Y, first[1])
        pad.syn()
        time.sleep(0.012)
    def pinch(self, at: tuple[float, float]) -> None:
        from Xlib import display
        shown = display.Display()
        shown.screen().root.warp_pointer(round(at[0]), round(at[1]))
        shown.sync()
        time.sleep(0.3)
        for step in range(60):
            apart = 300 + step * 15
            self.fingers([(2000 - apart, 1250), (2000 + apart, 1250)])
        self.fingers([None, None])
def still(site: Site, test: Callable[[dict[str, Any]], bool] = lambda _: True, seconds: float = 10) -> dict[str, Any]:
    alike = lambda: site.said[-1] if len(site.said) > 4 and all(one == site.said[-1] for one in site.said[-5:]) and test(site.said[-1]) else None  # noqa: E731
    return waited(alike, seconds, 0.05) or (site.said[-1] if site.said else {})
def walk(app: Driven, _: object) -> None:
    if sys.platform == "darwin":
        print("a Mac's trackpad magnify cannot be made from outside the app on this machine; not driven")
        return
    engine: Any = Windows() if sys.platform == "win32" else Linux()
    app.start()
    site = app.site(PAGE)
    pane = box(app, app.opened(site.url))
    before = still(site, seconds=40)
    if not before:
        raise SystemExit("the page never said how it is drawn")
    at = to_screen(app)(*middle(pane))
    print(f"before: {before}; the fingers at {at}", flush=True)
    engine.pinch(at)
    after = still(site, lambda now: now["scale"] > 1.05 or now["seen"] < before["seen"] * 0.95)
    kept = app.eval("localStorage.getItem('orden:web-zooms')")
    print(f"after a pinch: {after}; zooms kept: {kept!r}", flush=True)
    if after["scale"] <= 1.05 and after["seen"] >= before["seen"] * 0.95:
        app.wrong.append(f"a pinch did not magnify the page: {before} -> {after}")
    if abs(after["ratio"] - before["ratio"]) > 0.001:
        app.wrong.append(f"a pinch changed the page's zoom: {before['ratio']} -> {after['ratio']}")
    if kept not in (None, "{}"):
        app.wrong.append(f"a pinch was kept as the site's zoom: {kept!r}")
    if after["wheels"] <= before["wheels"]:
        app.wrong.append(f"the page never heard the pinch as Ctrl and the wheel: {after}")
    if isinstance(engine, Windows):
        engine.ctrl_wheel(at)
        zoomed = still(site, lambda now: now["ratio"] > before["ratio"] * 1.05)
        print(f"after Ctrl and the wheel: {zoomed}", flush=True)
        if zoomed["ratio"] <= before["ratio"] * 1.05:
            app.wrong.append(f"Ctrl and the wheel no longer zoom the page: {zoomed}")
if __name__ == "__main__":
    run(walk)
