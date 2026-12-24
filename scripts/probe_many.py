from __future__ import annotations
import json, time
from native_app import Driven, box, middle, run, to_screen
from probe_white import HEAR, Watch, runs
import probe_white

SHADES = [(200, 0, 0), (0, 140, 0), (0, 0, 200), (150, 0, 150), (0, 130, 130), (140, 90, 0), (90, 0, 200), (200, 0, 90), (0, 90, 200), (90, 140, 0), (120, 40, 40), (40, 120, 40), (40, 40, 120), (170, 70, 170)]
COLOURS = {f"p{at}": one for at, one in enumerate(SHADES)}
def page(handler):
    name = handler.path.strip("/")
    r, g, b = COLOURS.get(name, (255, 255, 255))
    heavy = "".join(f"<p style='margin:0;color:rgba(255,255,255,.02);font:9px serif;text-shadow:0 0 3px rgba(255,255,255,.02)'>{'words of a heavy page ' * 60}</p>" for _ in range(900))
    return 200, {"cache-control": "no-store"}, f"<!doctype html><title>{name}</title><body style='margin:0;min-height:100vh;background:rgb({r},{g},{b})'>{heavy}".encode()
def walk(app: Driven, _):
    probe_white.COLOURS.clear()
    probe_white.COLOURS.update(COLOURS)
    probe_white.named.__globals__["COLOURS"] = COLOURS
    def named(p):
        near = min(COLOURS, key=lambda name: sum(abs(a - b) for a, b in zip(p, COLOURS[name])))
        if all(abs(a - b) <= 14 for a, b in zip(p, COLOURS[near])):
            return near
        return "white" if min(p) > 245 else "rgb(%d,%d,%d)" % tuple(p)
    probe_white.named = named
    site = app.site(page)
    app.start()
    app.eval("localStorage.setItem('orden:theme-scheme', 'dark'); return true")
    app.reload()
    tabs = {}
    for name in COLOURS:
        tabs[name] = app.opened(site.url + name)
        pane = box(app, tabs[name])
        time.sleep(1)
    app.front()
    at = to_screen(app)(*middle(pane))
    app.eval(HEAR)
    time.sleep(3)
    names = list(COLOURS)
    for case, asleep, frozen, rounds in (("14 tabs, the longest hidden", 0.6, False, 2), ("14 tabs, the longest hidden and frozen", 0.6, True, 1), ("14 tabs, 6 minutes hidden", 360, False, 1)):
        whites, came, odd = [], [], []
        if asleep > 10:
            time.sleep(asleep)
        for name in names * rounds:
            tab = json.dumps(tabs[name])
            if frozen:
                app.eval(f"orden.pages.freeze({tab}); return true")
                time.sleep(0.5)
            with Watch(at) as watch:
                pressed = time.monotonic()
                app.eval(f"orden.workspace.activate({tab}); return true")
                time.sleep(1)
            line = runs(watch.seen, pressed)
            spans = [(one, round((line[i + 1][0] - when) * 1000)) for i, (when, one) in enumerate(line[:-1])]
            whites.append(sum(ms for one, ms in spans if one == "white"))
            when = next((when for when, one in line if one == name), None)
            came.append(None if when is None else round((when - pressed) * 1000))
            if len(spans) != 2:
                odd.append((name, spans))
            if asleep < 10:
                time.sleep(asleep)
        print(f"== {case}: white ms {whites}, came at ms {came}, more than two colours {odd}", flush=True)
if __name__ == "__main__":
    run(walk)
