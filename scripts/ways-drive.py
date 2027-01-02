from __future__ import annotations
import importlib
import json
import sys
import time
from typing import Any
from native_app import Driven, box, middle, run, to_screen, waited

switch = importlib.import_module("web-switch-drive")


def walk(app: Driven, _: Any) -> None:
    site = app.site(switch.page)
    app.start()
    app.space("One")

    def film(what: str, tab: str, code: str, expected: str) -> None:
        at = to_screen(app)(*middle(box(app, tab)))
        with switch.Watch(at) as watch:
            waited(lambda: len(watch.seen) > 0, 5)
            began = time.perf_counter()
            app.eval(code + "; return true", 20)
            time.sleep(0.2)
        shown = switch.runs(watch.seen, began)
        bare = switch.between(watch.seen, began)
        print("FILM", what, [(name, round((when - began) * 1000)) for when, name in shown][:9], "BARE" if bare else "well", flush=True)
        if bare:
            app.wrong.append(f"{what}: the pane showed {', '.join(bare)} on the way to {expected}")
        if shown and shown[-1][1] != expected:
            app.wrong.append(f"{what}: the pane ended on {shown[-1][1]}, not {expected}")

    tabs = {}
    for name in ("red", "green", "blue"):
        tabs[name] = app.opened(site.url + name)
        box(app, tabs[name])
        time.sleep(1)
    app.front()
    one = app.eval("return orden.workspace.activeSpaceId")
    app.eval("await orden.workspace.addSpace('Two'); return true", 60)
    time.sleep(2)
    app.eval("[...document.querySelectorAll('button')].find((each) => each.textContent.trim() === 'Keep running')?.click(); return true")
    time.sleep(1)
    two = app.eval("return orden.workspace.activeSpaceId")
    tabs["cyan"] = app.opened(site.url + "cyan")
    box(app, tabs["cyan"])
    time.sleep(1)
    import mss
    import mss.tools
    with mss.mss() as screen:
        seen = screen.grab(screen.monitors[0])
        mss.tools.to_png(seen.rgb, seen.size, output="embed-out/ways.png")
    for _turn in range(5):
        film("to the other space", tabs["cyan"], f"await orden.workspace.showSpace({json.dumps(one)})", "blue")
        film("back to this space", tabs["blue"], f"await orden.workspace.showSpace({json.dumps(two)})", "cyan")
    app.eval(f"await orden.workspace.showSpace({json.dumps(one)}); return true")
    time.sleep(1)
    right = app.eval(
        "const ws = orden.workspace; const one = ws.panes.split('row', ws.panes.focusedId);"
        f" ws.moveTab({json.dumps(tabs['blue'])}, one.id); ws.activate({json.dumps(tabs['blue'])}); return one.id"
    )
    left = app.eval(f"return orden.workspace.tabs.find((one) => one.id === {json.dumps(tabs['red'])}).paneId")
    time.sleep(1)
    app.eval(f"orden.workspace.activate({json.dumps(tabs['red'])}); return true")
    time.sleep(1)
    green = json.dumps(tabs["green"])
    for _turn in range(5):
        film("a tab to the right pane", tabs["blue"], f"orden.workspace.moveTab({green}, {json.dumps(right)}); orden.workspace.activate({green})", "green")
        app.eval(f"orden.workspace.activate({json.dumps(tabs['red'])}); return true")
        time.sleep(0.6)
        film("a tab back to the left pane", tabs["red"], f"orden.workspace.moveTab({green}, {json.dumps(left)}); orden.workspace.activate({green})", "green")
        app.eval(f"orden.workspace.activate({json.dumps(tabs['blue'])}); return true")
        time.sleep(0.6)
        app.eval(f"orden.workspace.activate({green}); return true")
        time.sleep(0.6)
        film("the tab in front to the right pane", tabs["blue"], f"orden.workspace.moveTab({green}, {json.dumps(right)}); orden.workspace.activate({green})", "green")
        app.eval(f"orden.workspace.moveTab({green}, {json.dumps(left)}); orden.workspace.activate({json.dumps(tabs['red'])}); return true")
        time.sleep(0.6)


if __name__ == "__main__":
    sys.exit(run(walk))
