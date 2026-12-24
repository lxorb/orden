from __future__ import annotations
import argparse
import ctypes
import json
import pathlib
import threading
import time
from collections.abc import Callable
from ctypes import wintypes
from typing import Any
from PIL import Image, ImageChops, ImageGrab, ImageStat
from carry_page import PAGE as CARRY_PAGE, carried
from fresh_app import ended
from native_app import Driven, Hand, box, paced, run, stacks, to_screen, waited
from probe_app import main_window, refuse_updating
user32 = ctypes.WinDLL("user32", use_last_error=True)
user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
COLOUR = (255, 0, 255)
LAYER = (0, 160, 0)
WIDTH, HEIGHT = 1280, 800
FILMED = 1.8
IDC_IBEAM = 32513
Spot = tuple[int, int]
PAGE = b"""<!doctype html><title>under</title>
<style>
html,body{margin:0;background:#ff00ff;height:400vh;font:20px sans-serif}
#field{position:fixed;left:40px;top:40px;width:320px;height:40px;font-size:20px}
#press{position:fixed;left:40px;top:120px;width:220px;height:60px}
#drag{position:fixed;left:40px;top:220px;width:80px;height:80px;background:#0000ff}
#drop{position:fixed;left:320px;top:220px;width:160px;height:160px;background:#00ffff}
</style>
<input id=field aria-label="the field"><button id=press>Pressable</button>
<div id=drag draggable=true></div><div id=drop></div>
<script>
window.__log = []
const said = () => { document.title = 'under ' + JSON.stringify({ v: document.getElementById('field').value, y: Math.round(scrollY), n: __log.length, log: __log.slice(-24) }) }
const log = (e) => { __log.push([e.type, (e.target && e.target.id) || '', e.pointerType || '']); said() }
addEventListener('scroll', said)
addEventListener('input', said, true)
for (const kind of ['pointerdown', 'pointerup', 'click', 'contextmenu', 'keydown', 'wheel',
  'compositionstart', 'compositionend', 'dragstart', 'drop']) addEventListener(kind, log, true)
addEventListener('contextmenu', (e) => e.preventDefault())
document.getElementById('drop').addEventListener('dragover', (e) => e.preventDefault())
document.getElementById('drop').addEventListener('drop', (e) => e.preventDefault())
</script>"""
def client_box(hwnd: int) -> tuple[int, int, int, int]:
    rect = wintypes.RECT()
    user32.GetClientRect(hwnd, ctypes.byref(rect))
    origin = wintypes.POINT(0, 0)
    user32.ClientToScreen(hwnd, ctypes.byref(origin))
    return origin.x, origin.y, origin.x + rect.right, origin.y + rect.bottom
def placed(app: Driven, shorter: int = 0) -> int:
    hwnd, desk = main_window(app.pid), wintypes.RECT()
    user32.SystemParametersInfoW(0x30, 0, ctypes.byref(desk), 0)
    user32.SetWindowPos(hwnd, None, desk.left, desk.top, min(WIDTH, desk.right - desk.left), min(HEIGHT, desk.bottom - desk.top) - shorter, 0x0004)
    app.front()
    return hwnd
def still(seconds: float = 5) -> Image.Image:
    shots = [ImageGrab.grab().convert("RGB")]
    def rests() -> bool:
        shots.append(ImageGrab.grab().convert("RGB"))
        if ImageChops.difference(shots[-2], shots[-1]).getbbox():
            del shots[:-1]
        return len(shots) > 4
    waited(rests, seconds, 0.1)
    return shots[-1]
def drawn(spot: Spot, colour: tuple[int, int, int]) -> Image.Image:
    waited(lambda: near(colour_at(ImageGrab.grab(), *spot), colour), 5, 0.1)
    return still()
class POINTER_INFO(ctypes.Structure):
    _fields_ = [
        ("pointerType", wintypes.DWORD), ("pointerId", wintypes.UINT), ("frameId", wintypes.UINT),
        ("pointerFlags", wintypes.DWORD), ("sourceDevice", wintypes.HANDLE), ("hwndTarget", wintypes.HWND),
        ("ptPixelLocation", wintypes.POINT), ("ptHimetricLocation", wintypes.POINT),
        ("ptPixelLocationRaw", wintypes.POINT), ("ptHimetricLocationRaw", wintypes.POINT),
        ("dwTime", wintypes.DWORD), ("historyCount", wintypes.UINT), ("InputData", ctypes.c_int32),
        ("dwKeyStates", wintypes.DWORD), ("PerformanceCount", ctypes.c_uint64), ("ButtonChangeType", ctypes.c_int),
    ]
class POINTER_TOUCH_INFO(ctypes.Structure):
    _fields_ = [
        ("pointerInfo", POINTER_INFO), ("touchFlags", wintypes.DWORD), ("touchMask", wintypes.DWORD),
        ("rcContact", wintypes.RECT), ("rcContactRaw", wintypes.RECT), ("orientation", wintypes.UINT), ("pressure", wintypes.UINT),
    ]
def tapped(x: int, y: int) -> bool:
    if not user32.InitializeTouchInjection(1, 3):
        print(f"no touch to inject here: {ctypes.get_last_error()}", flush=True)
        return False
    touch = POINTER_TOUCH_INFO()
    touch.pointerInfo.pointerType = 2
    touch.pointerInfo.pointerId = 0
    touch.pointerInfo.ptPixelLocation = wintypes.POINT(x, y)
    touch.touchFlags = 0
    touch.touchMask = 1 | 2 | 4
    touch.rcContact = wintypes.RECT(x - 2, y - 2, x + 2, y + 2)
    touch.orientation = 90
    touch.pressure = 32000
    for one in paced(3, 0.05):
        touch.pointerInfo.pointerFlags = (0x10000 | 0x2 | 0x4, 0x20000 | 0x2 | 0x4, 0x40000)[one]
        if not user32.InjectTouchInput(1, ctypes.byref(touch)):
            print(f"a touch was not injected: {ctypes.get_last_error()}", flush=True)
            return False
    return True
class CURSORINFO(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("flags", wintypes.DWORD), ("hCursor", wintypes.HANDLE), ("ptScreenPos", wintypes.POINT)]
def cursor_now() -> int:
    info = CURSORINFO()
    info.cbSize = ctypes.sizeof(CURSORINFO)
    user32.GetCursorInfo(ctypes.byref(info))
    return int(info.hCursor or 0)
def window_at(x: int, y: int) -> str:
    hwnd = user32.WindowFromPoint(wintypes.POINT(x, y))
    name = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(hwnd, name, 256)
    owner = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
    parent = user32.GetParent(hwnd)
    above = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(parent, above, 256)
    return f"{name.value} of {owner.value} in {above.value}"
def cursor_shown() -> bool:
    info = CURSORINFO()
    info.cbSize = ctypes.sizeof(CURSORINFO)
    user32.GetCursorInfo(ctypes.byref(info))
    return bool(info.flags & 1)
def colour_at(image: Image.Image, x: int, y: int) -> tuple[int, int, int]:
    patch = ImageStat.Stat(image.convert("RGB").crop((x - 3, y - 3, x + 3, y + 3))).mean
    return (round(patch[0]), round(patch[1]), round(patch[2]))
def near(one: tuple[int, int, int], other: tuple[int, int, int], by: int = 40) -> bool:
    return all(abs(one[k] - other[k]) < by for k in range(3))
def named_at(x: int, y: int) -> str | None:
    import comtypes.client
    comtypes.client.GetModule("UIAutomationCore.dll")
    from comtypes.gen import UIAutomationClient as uia
    client = comtypes.client.CreateObject(uia.CUIAutomation, interface=uia.IUIAutomation)
    def found() -> str | None:
        at = client.ElementFromPoint(wintypes.POINT(x, y))
        if at and at.CurrentName == "Pressable":
            return f"at the point: {at.CurrentControlType}:{at.CurrentName}"
        top = client.ElementFromHandle(user32.GetAncestor(user32.WindowFromPoint(wintypes.POINT(x, y)), 2))
        button = top.FindFirst(uia.TreeScope_Descendants, client.CreatePropertyCondition(uia.UIA_NamePropertyId, "Pressable")) if top else None
        return f"under the window: {button.CurrentControlType}:{button.CurrentName}" if button else None
    return waited(found, 16, 1)
class Film:
    def __init__(self, box: tuple[int, int, int, int]) -> None:
        self.box, self.frames, self.going = box, [], True
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()
    def run(self) -> None:
        while self.going:
            self.frames.append((time.time() * 1000, ImageGrab.grab(bbox=self.box, include_layered_windows=True)))
    def stop(self) -> list[tuple[float, Image.Image]]:
        self.going = False
        self.thread.join()
        return self.frames
OPENING = """
(() => {
  window.__ov = []
  const look = () => {
    if (!window.__ov) return
    const holder = document.querySelector('[style*="--overview-open"]')
    const open = holder ? holder.style.getPropertyValue('--overview-open') : ''
    window.__ov.push([Date.now(), open === '' ? null : Number(open)])
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
  return true
})()
"""
OPENED = "(() => { const got = window.__ov; window.__ov = null; return got })()"
def opened_at(log: list[list[Any]], at: float) -> float | None:
    best = None
    for when, open in log:
        if when <= at:
            best = open
        else:
            break
    return best
def overview(app: Driven, hand: Hand, hwnd: int, hole: tuple[int, int, int, int], out: pathlib.Path, by_keys: bool) -> list[str]:
    name = "keys" if by_keys else "button"
    app.front()
    app.eval(OPENING)
    film = Film(client_box(hwnd))
    waited(lambda: len(film.frames) > 2, 5, 0.05)
    for _ in range(2):
        if by_keys:
            for one in paced(4, 0.04):
                hand.key("Alt_L", one % 2 == 0)
        else:
            app.eval("document.querySelector('button.orden-glyph.overview')?.click()")
        time.sleep(FILMED)
    frames = film.stop()
    log = app.eval(OPENED) or []
    wrong: list[str] = []
    folder = out / f"overview-{name}"
    folder.mkdir(parents=True, exist_ok=True)
    smalls = [one.convert("L").resize((160, 100)) for _, one in frames]
    for index, (_, one) in enumerate(frames):
        one.convert("RGB").resize((one.width // 2, one.height // 2)).save(folder / f"{index:03d}.jpg", quality=80)
    d = lambda a, b: ImageStat.Stat(ImageChops.difference(a, b)).mean[0]
    for i in range(1, len(smalls) - 1):
        a, b, across = d(smalls[i - 1], smalls[i]), d(smalls[i], smalls[i + 1]), d(smalls[i - 1], smalls[i + 1])
        if min(a, b) > 10 and across < min(a, b) / 2:
            wrong.append(f"[overview {name}] frame {i} flashes: {a:.1f}, {b:.1f}, {across:.1f} across")
    opens = [opened_at(log if isinstance(log, list) else [], at) for at, _ in frames]
    if not any(open is not None and open > 0.9 for open in opens):
        wrong.append(f"[overview {name}] never opened: {opens}")
    left, top, right, bottom = hole
    inset, side = 6, 20
    corners = [(left + inset, top + inset), (right - inset - side, top + inset), (left + inset, bottom - inset - side), (right - inset - side, bottom - inset - side)]
    for index, ((_, one), open) in enumerate(zip(frames, opens)):
        if open is None or open < 0.25:
            continue
        if all(near(colour_at(one, x + side // 2, y + side // 2), COLOUR) for x, y in corners):
            wrong.append(f"[overview {name}] frame {index}: the page is drawn over the overview, {open:.2f} out")
    print(f"[overview {name}] {len(frames)} frames, open {[None if o is None else round(o, 2) for o in opens]}", flush=True)
    return wrong
def dragged(hand: Hand, start: tuple[float, float], end: tuple[float, float], midway: Callable[[], object] = lambda: None) -> None:
    hand.move(*start)
    hand.press(True)
    hand.glide(start, end, 20)
    time.sleep(0.3)
    midway()
    hand.press(False)
def walk(app: Driven, args: argparse.Namespace) -> None:
    refuse_updating(args.exe)
    args.out.mkdir(parents=True, exist_ok=True)
    app.moving()
    app.output = open(args.out / "app.log", "wb")
    app.start()
    hwnd, hand = placed(app), Hand()
    url = app.site(lambda asked: (200, {}, CARRY_PAGE if asked.path.startswith("/carry") else PAGE)).url
    tab = app.opened(f"{url}under")
    try:
        pane = box(app, tab)
    except SystemExit:
        if app.eval("return 1 + 1") != 2:
            (args.out / "stacks.txt").write_text(stacks(app.pid), encoding="utf-8")
            app.wrong.append(f"the window stopped answering once the page was built (hung: {user32.IsHungAppWindow(hwnd)})")
        raise
    screen = to_screen(app)
    def at(x: float, y: float) -> Spot:
        across, down = screen(pane["x"] + x, pane["y"] + y)
        return round(across), round(down)
    hole = (*at(0, 0), *at(pane["width"], pane["height"]))
    page = f"orden.pages.of({json.dumps(tab)})"
    def told() -> dict[str, Any]:
        try:
            return json.loads(str(app.eval(f"return {page}.title"))[len("under ") :])
        except ValueError:
            return {"v": None, "y": None, "n": 0, "log": []}
    def heard(look: Callable[[list[Any]], bool]) -> bool:
        return bool(waited(lambda: any(look(one) for one in told()["log"]), 5))
    def in_the_field() -> None:
        before = told()["n"]
        hand.click(*at(120, 60))
        waited(lambda: told()["n"] >= before + 3, 5)
    def lives() -> bool:
        return app.eval(f"return {page}.live && {page}.sent.visible") is True
    middle = at(600, 470)
    shot = drawn(middle, COLOUR)
    shot.save(args.out / "page.png")
    if not near(colour_at(shot, *middle), COLOUR):
        app.wrong.append(f"the page is not drawn in its hole: {colour_at(shot, *middle)} at {middle}")
    def laid(name: str, make: str, on: Spot, around: dict[str, Spot]) -> None:
        app.eval(f"{make}; one.id = 'drive-layer'; document.body.append(one); return true")
        shot = drawn(on, LAYER)
        shot.save(args.out / f"{name}.png")
        if not near(colour_at(shot, *on), LAYER):
            app.wrong.append(f"the {name} is not drawn over the page: {colour_at(shot, *on)}")
        for where, spot in around.items():
            if not near(colour_at(shot, *spot), COLOUR):
                app.wrong.append(f"the page is not drawn {where} the {name}: {colour_at(shot, *spot)}")
        if not lives():
            app.wrong.append(f"the page steps behind its picture for a {name} over part of it")
        app.eval("document.getElementById('drive-layer').remove(); return true")
        drawn(on, COLOUR)
    laid(
        "layer",
        "const one = document.createElement('div'); one.className = 'orden-layer';"
        f"Object.assign(one.style, {{ position: 'fixed', left: '{pane['x'] + 540}px', top: '{pane['y'] + 410}px', width: '120px', height: '120px', background: 'rgb(0,160,0)', zIndex: 9999 }})",
        middle,
        {"beside": at(500, 470)},
    )
    low = pane["height"] - 90
    laid(
        "notice",
        "const one = document.createElement('div'); one.dataset.notices = '';"
        f"Object.assign(one.style, {{ position: 'fixed', left: '{pane['x'] + pane['width'] - 420}px', top: '{pane['y'] + low}px', width: '400px', height: '70px', zIndex: 9999, pointerEvents: 'none' }});"
        "const card = document.createElement('div');"
        "Object.assign(card.style, { width: '400px', height: '70px', background: 'rgb(0,160,0)', borderRadius: '8px', pointerEvents: 'auto' }); one.append(card)",
        at(pane["width"] - 220, low + 35),
        {"beside": at(200, low + 35), "below": at(200, pane["height"] - 10)},
    )
    hand.glide(at(200, 60), at(210, 62), 2)
    beam = user32.LoadCursorW(None, IDC_IBEAM)
    if not cursor_shown():
        print("no cursor is shown on this machine, so which one the page asked for is not seen", flush=True)
    elif not waited(lambda: cursor_now() == beam, 5):
        app.wrong.append(f"the cursor over the page's field is not the I-beam: {cursor_now():#x}, {beam:#x}, under it {window_at(*at(210, 62))}")
    in_the_field()
    if not heard(lambda one: one[:2] == ["click", "field"]):
        app.wrong.append("a click on the page's field was not heard")
    for one in paced(5, 0.05):
        hand.tap("under"[one])
    if not waited(lambda: told()["v"] == "under", 5):
        app.wrong.append(f"what was typed did not arrive in the page's field: {told()}")
    hand.click(*at(150, 150), right=True)
    if not heard(lambda one: one[0] == "contextmenu"):
        app.wrong.append("a right click on the page was not heard")
    hand.move(*at(600, 500))
    hand.wheel()
    if not waited(lambda: (told()["y"] or 0) > 0, 5):
        app.wrong.append(f"the wheel over the page did not scroll it: {told()['y']}")
    named = named_at(*at(150, 150))
    print(f"UI Automation at the button: {named!r}", flush=True)
    if not named:
        app.wrong.append("UI Automation does not find the page's button")
    if tapped(*at(150, 150)) and not heard(lambda one: one[0] == "pointerdown" and one[2] == "touch"):
        app.wrong.append(f"a touch on the page was not heard as one: {told()['log'][-6:]}")
    in_the_field()
    app.wrong += overview(app, hand, hwnd, hole, args.out, True)
    dragged(hand, at(80, 260), at(400, 300))
    if not heard(lambda one: one[:2] == ["drop", "drop"]):
        app.wrong.append(f"a drag inside the page was not dropped: {told()['log'][-8:]}")
    hand.move(*at(600, 500))
    app.wrong += overview(app, hand, hwnd, hole, args.out, False)
    ended(app.process, gentle=True)
    app.start()
    placed(app)
    missed, unsure = carried(app.eval, to_screen(app), lambda start, end, midway=lambda: None: dragged(hand, start, end, midway), f"{url}carry", "under")
    ImageGrab.grab().save(args.out / "carried.png")
    for one in unsure:
        print(f"::warning::{one}", flush=True)
    app.wrong += missed
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
