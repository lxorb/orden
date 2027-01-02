from __future__ import annotations
import collections
import importlib
import json
import sys
import time
from typing import Any
from native_app import Driven, box, middle, run, to_screen, waited

switch = importlib.import_module("web-switch-drive")
poses = importlib.import_module("poses-drive")
CORNER = "document.head.append(Object.assign(document.createElement('style'), { textContent: `body > [aria-hidden='true'] > embed { position: absolute; left: 0; top: 0 }` })); return true"


def walk(app: Driven, _: Any) -> None:
    site = app.site(switch.page)
    app.start()
    app.space("One")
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
    at = to_screen(app)(*middle(box(app, tabs["cyan"])))
    time.sleep(1)
    app.eval(poses.LOOKS)
    counts: collections.Counter[str] = collections.Counter()
    for turn in range(28):
        if turn == 8:
            app.eval(CORNER)
        way = "one after another on the shelf" if turn < 8 else "all in the corner"
        places = app.eval("return [...document.querySelectorAll(`body > [aria-hidden='true'] > embed`)].map((one) => [Math.round(one.getBoundingClientRect().x), Math.round(one.getBoundingClientRect().y)])")
        with switch.Watch(at) as watch:
            waited(lambda: len(watch.seen) > 0, 5)
            start = time.perf_counter()
            began = app.eval(f"looks.length = 0; const at = Date.now(); void orden.workspace.showSpace({json.dumps((one, two)[turn % 2])}); return at")
            time.sleep(2.6)
        shown = [(name, round((when - start) * 1000)) for when, name in switch.runs(watch.seen, start)]
        every = [(when - began, what) for when, _name, what in app.eval("return looks")]
        posed = [when for when, what in every if "POSES" in what]
        ended = [when for when, what in every if posed and when > posed[0] and "shelf hidden" in what]
        answered = bool(ended) and ended[0] - posed[0] < 1500
        print("WENT", way, shown[:5], "answered" if answered else "UNANSWERED", "the shelf had", places, flush=True)
        counts[f"{way}: {'well' if len(shown) == 2 else 'ground'}, picture {'answered' if answered else 'UNANSWERED'}"] += 1
    for case, count in sorted(counts.items()):
        print("COUNT", count, case, flush=True)


if __name__ == "__main__":
    sys.exit(run(walk))
