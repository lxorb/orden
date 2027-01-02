from __future__ import annotations
import ctypes
import http.server
import json
import sys
import threading
import time
from typing import Any, Callable
from colour import near
from native_app import App, Driven, Hand, Point, box, middle, run, to_screen, waited
import tab_press

COLOURS = {"red": (255, 0, 0), "green": (0, 160, 0), "yellow": (255, 255, 0), "cyan": (0, 255, 255), "blue": (0, 0, 255)}
SWITCHES = 10
WITHIN = 1.0
ARRIVES = 1.0
WATCHED = 2.5
STILL = ("orden:icon-tabs", "no")
SCHEME = "orden:theme-scheme"
GROUND = (
    "const one = document.body.appendChild(document.createElement('i')); one.style.background = 'var(--bg)';"
    " const said = getComputedStyle(one).backgroundColor.match(/[0-9]+/g).slice(0, 3).map(Number); one.remove(); return said"
)
MANY = 12
def named(pixel: tuple[int, int, int]) -> str:
    for name, colour in COLOURS.items():
        if near(pixel, colour):
            return name
    return "#%02x%02x%02x" % pixel
def reader() -> Callable[[int, int], tuple[int, int, int]]:
    if sys.platform == "win32":
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
        user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        user32.GetDC.restype = ctypes.c_void_p
        gdi32.GetPixel.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
        gdi32.GetPixel.restype = ctypes.c_uint32
        screen_dc = user32.GetDC(None)
        def windows(x: int, y: int) -> tuple[int, int, int]:
            said = gdi32.GetPixel(screen_dc, x, y)
            return said & 0xFF, (said >> 8) & 0xFF, (said >> 16) & 0xFF
        return windows
    if sys.platform == "darwin":
        import mss
        screen = mss.mss()
        def mac(x: int, y: int) -> tuple[int, int, int]:
            return screen.grab({"left": x, "top": y, "width": 1, "height": 1}).pixel(0, 0)
        return mac
    from Xlib import X, display
    root = display.Display().screen().root
    def x11(x: int, y: int) -> tuple[int, int, int]:
        data = root.get_image(x, y, 1, 1, X.ZPixmap, 0xFFFFFFFF).data
        return data[2], data[1], data[0]
    return x11
class Watch:
    def __init__(self, at: Point) -> None:
        self.at = at
        self.seen: list[tuple[float, str]] = []
        self.going = True
        self.thread = threading.Thread(target=self.run, daemon=True)
    def run(self) -> None:
        read = reader()
        while self.going:
            name = named(read(round(self.at[0]), round(self.at[1])))
            self.seen.append((time.perf_counter(), name))
            time.sleep(0.002)
    def __enter__(self) -> Watch:
        self.thread.start()
        return self
    def __exit__(self, *_: Any) -> None:
        time.sleep(WATCHED)
        self.going = False
        self.thread.join(5)
def runs(seen: list[tuple[float, str]], since: float) -> list[tuple[float, str]]:
    out: list[tuple[float, str]] = []
    for at, name in seen:
        if at >= since and (not out or out[-1][1] != name):
            out.append((at, name))
    return out
def between(seen: list[tuple[float, str]], since: float, may: tuple[int, int, int] | None = None) -> list[str]:
    shown = runs(seen, since)
    ends = [when for when, _ in shown[1:]] + [seen[-1][0] if seen else since]
    return [f"{name} for {round((end - when) * 1000)} ms" for (when, name), end in zip(shown, ends) if name not in COLOURS and not (may and near(tuple(bytes.fromhex(name[1:])), may, 10))]
STANDS = """
const began = performance.now()
await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)))
const frames = Math.round(performance.now() - began)
const page = orden.pages.each().find(([id]) => id === orden.workspace.activeTabId)?.[1]
const seen = [...document.querySelectorAll('embed')].filter((one) => one.checkVisibility({ visibilityProperty: true }))
return { frames, active: page?.url, shown: page?.shown, life: page?.life.at, frozen: page?.frozen, surface: page?.stance.surface, embeds: seen.map((one) => [one.dataset.contentId, one.parentElement.className, one.getBoundingClientRect().toJSON()]) }
"""
BURST = """
const ids = %s
const pane = document.querySelector('.sidebar') || document.body
const at = []
for (let i = 0; i < ids.length; i++) {
  if (i) await new Promise((go) => setTimeout(go, %d))
  pane.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  at.push(Date.now() / 1000)
  orden.workspace.activate(ids[i])
}
return at
"""
HEARD = """
window.__heard = []
if (!window.__hearing) {
  window.__hearing = true
  addEventListener('pointerdown', (event) => {
    const on = event.target instanceof Element ? event.target : null
    window.__heard.push({
      x: Math.round(event.clientX),
      y: Math.round(event.clientY),
      tab: on?.closest('[data-box]')?.getAttribute('data-box') ?? null,
      shut: !!on?.closest('.shut'),
      button: event.button,
      at: Date.now() / 1000,
    })
  }, true)
}
return true
"""
def spot_of(app: App, tab: str, on: Callable[[float, float], Point]) -> Point | str:
    try:
        x, y = tab_press.tab_at(app.eval, tab_press.pick(tab))
    except tab_press.Unpressable as error:
        print(f"::error::{error}", flush=True)
        return str(error)
    return on(x, y)
def wall() -> float:
    until = time.perf_counter() + 0.04
    ahead = time.time() - time.perf_counter()
    while time.perf_counter() < until:
        ahead = max(ahead, time.time() - time.perf_counter())
    return ahead
def went_back(shown: list[tuple[float, str]], picks: list[tuple[float, str]]) -> str | None:
    at = 0
    for when, name in shown:
        if name not in COLOURS or name == picks[at][1]:
            continue
        now = max(one for one, (picked, _) in enumerate(picks) if one == 0 or picked <= when)
        to = next((one for one in range(now, at, -1) if picks[one][1] == name), None)
        if to is None:
            return f"{name} came into the pane after {picks[at][1]}, {round((when - picks[now][0]) * 1000)} ms after switch {now} had picked {picks[now][1]}"
        at = to
    return None
def pressed(app: App, tabs: dict[str, str], on: Callable[[float, float], Point], order: list[str], wrong: list[str], picks: list[tuple[float, str]], clock: float) -> float | str:
    hand = Hand()
    app.eval(HEARD)
    aimed: list[tuple[str, Point]] = []
    started = time.perf_counter()
    for at, name in enumerate(order):
        if at:
            time.sleep(max(0.0, started + at * WITHIN / SWITCHES - time.perf_counter()))
        spot = spot_of(app, tabs[name], on)
        if isinstance(spot, str):
            return spot
        aimed.append((name, spot))
        hand.click(*spot)
    took = (time.perf_counter() - started) * 1000
    waited(lambda: app.eval("return window.__heard.length") == len(aimed), 2)
    heard = app.eval("return window.__heard") or []
    names = {tab: name for name, tab in tabs.items()}
    if len(heard) != len(aimed):
        wrong.append(f"{len(aimed)} presses were made and the app heard {len(heard)}: {heard}")
    for number, ((name, spot), one) in enumerate(zip(aimed, heard), 1):
        landed = "its cross" if one.get("shut") else names.get(one.get("tab"), one.get("tab"))
        if landed != name:
            wrong.append(f"press {number} was aimed at the {name} tab at {spot} and landed on {landed} at ({one.get('x')}, {one.get('y')})")
    picks += [(one["at"] - clock, name) for name, one in zip(order, heard)]
    return took
def burst(app: App, at: Point, tabs: dict[str, str], front: str, order: list[str], on: Callable[[float, float], Point] | None) -> list[str]:
    last = order[-1]
    gap = round(WITHIN * 1000 / SWITCHES)
    code = BURST % (json.dumps([tabs[name] for name in order]), gap)
    with Watch(at) as watch:
        waited(lambda: len(watch.seen) > 0, 5)
        missed: list[str] = []
        began = time.perf_counter()
        clock = wall()
        picks = [(began, front)]
        if on:
            took = pressed(app, tabs, on, order, missed, picks, clock)
        else:
            took = app.eval(code, 20)
            if isinstance(took, list):
                picks += [(at - clock, name) for at, name in zip(took, order)]
                took = (took[-1] - took[0]) * 1000
        stopped = time.perf_counter()
    if isinstance(took, str) and on:
        return [took]
    if not isinstance(took, (int, float)) or took > WITHIN * 1000 + 400:
        return [f"the {SWITCHES} switches did not run within a second: {took}"]
    after = runs(watch.seen, stopped)
    line = ", ".join(f"{name} at {round((when - stopped) * 1000)} ms" for when, name in after)
    print(f"{'pressed' if on else 'told'}: {SWITCHES} switches in {round(took)} ms ending on {last}, then: {line}", flush=True)
    wrong: list[str] = list(missed)
    came = next((when for when, name in after if name == last), None)
    if came is None or came - stopped > ARRIVES:
        return [*wrong, f"{last} was not in the pane within {ARRIVES} s of the last switch: {line}; the interface {app.eval(STANDS, 20)}"]
    strays = [name for when, name in after if when >= came and name != last]
    back = went_back(runs(watch.seen, began), picks)
    if strays:
        wrong.append(f"after {last} came, the pane showed {', '.join(strays)} again: {line}")
    if back:
        wrong.append(f"{back}: {line}")
    if bare := between(watch.seen, began):
        wrong.append(f"between two pages the pane showed {', '.join(bare)}")
    return wrong
def opening(app: Driven, at: Point, url: str, name: str) -> tuple[str, list[str]]:
    ground = tuple(app.eval(GROUND))
    bare = "#%02x%02x%02x" % ground
    with Watch(at) as watch:
        waited(lambda: len(watch.seen) > 0, 5)
        began = time.perf_counter()
        tab = app.opened(url + name)
        box(app, tab)
        came = waited(lambda: watch.seen[-1][1] == name, 10)
    line = ", ".join(f"{one} at {round((when - began) * 1000)} ms" for when, one in runs(watch.seen, began))
    print(f"opened {name} on the ground {bare}: {line}", flush=True)
    wrong = [] if came else [f"{name} was opened and never came: {line}"]
    if other := between(watch.seen, began, ground):
        wrong.append(f"{name} was opened and the pane showed {', '.join(other)} on the ground {bare}")
    return tab, wrong
def page(handler: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
    name = handler.path.strip("/")
    r, g, b = COLOURS.get(name, (255, 255, 255))
    return 200, {"cache-control": "no-store"}, f"<!doctype html><title>{name}</title><body style='margin:0;height:100vh;background:rgb({r},{g},{b})'>".encode()
def walk(app: Driven, _: object) -> None:
    site = app.site(page)
    app.start()
    app.eval(f"localStorage.setItem({json.dumps(STILL[0])}, {json.dumps(STILL[1])}); return true")
    app.reload()
    tabs: dict[str, str] = {}
    for name in COLOURS:
        tabs[name] = app.opened(site.url + name)
        pane = box(app, tabs[name])
    app.front()
    on = to_screen(app)
    at = middle(pane)
    def themed(scheme: str) -> None:
        app.eval(f"localStorage.setItem({json.dumps(SCHEME)}, {json.dumps(scheme)}); dispatchEvent(new StorageEvent('storage', {{ key: {json.dumps(SCHEME)}, newValue: {json.dumps(scheme)} }})); return true")
        if app.until(f"return document.documentElement.dataset.theme === {json.dumps(scheme)} || null") is not True:
            raise SystemExit(f"the app never went {scheme}")
        app.front()
    read = reader()
    def shown() -> str:
        return named(read(*(round(one) for one in on(*at))))
    if not waited(lambda: shown() == "blue", 10):
        raise SystemExit(f"the pane shows {shown()} at {on(*at)}, not the blue page in front")
    spots = {name: spot_of(app, tab, on) for name, tab in tabs.items()}
    placed = all(isinstance(one, tuple) for one in spots.values())
    if not placed:
        app.wrong.append(f"the tabs cannot all be pressed: {spots}")
    names = list(COLOURS)
    front = "blue"
    for scheme in ("light", "dark"):
        themed(scheme)
        for name in names:
            new, said = opening(app, on(*at), site.url, name)
            app.wrong += [f"{scheme}: {one}" for one in said]
            app.eval(f"orden.workspace.close({json.dumps(new)}); orden.workspace.activate({json.dumps(tabs[front])}); return true")
            waited(lambda: shown() == front, 10)
        many = [app.opened(f"{site.url}{n}") for n in range(MANY)]
        box(app, many[-1])
        app.eval(f"orden.workspace.activate({json.dumps(tabs[front])}); return true")
        waited(lambda: shown() == front, 10)
        order = [names[(names.index(front) + 1 + one) % len(names)] for one in range(SWITCHES)]
        app.wrong += [f"{scheme}, {MANY} other pages open: {one}" for one in burst(app, on(*at), tabs, front, order, None)]
        front = order[-1]
        app.eval(f"for (const one of {json.dumps(many)}) orden.workspace.close(one); return true")
    for frozen in (False, True):
        for way in (None, on if placed else None):
            start = names.index(front) + 1
            order = [names[(start + one) % len(names)] for one in range(SWITCHES)]
            if frozen:
                for name, tab in tabs.items():
                    if name != front:
                        app.eval(f"orden.pages.freeze({json.dumps(tab)}); return true")
                time.sleep(1)
            app.front()
            said = burst(app, on(*at), tabs, front, order, way)
            app.wrong += [f"{'frozen' if frozen else 'running'} pages, {'pressed' if way else 'told'}: {one}" for one in said]
            gone = app.eval(f"const open = new Set(orden.workspace.tabs.map((t) => t.id)); return {json.dumps(list(tabs.values()))}.filter((id) => !open.has(id))")
            if gone:
                raise SystemExit(f"{'pressed' if way else 'told'} switches closed tabs {gone}, so the rest cannot be judged")
            front = order[-1]
if __name__ == "__main__":
    run(walk)
