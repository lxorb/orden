from __future__ import annotations
import collections
import importlib
import json
import time
from typing import Any
from native_app import Driven, Hand, box, middle, run, to_screen

panes = importlib.import_module("panes-drive")
PAGE = panes.PAGE.replace("say('ready')", "addEventListener('dblclick', () => document.documentElement.requestFullscreen(), true); document.addEventListener('fullscreenchange', () => say(document.fullscreenElement ? 'fills' : 'shrinks')); document.addEventListener('visibilitychange', () => say('is ' + document.visibilityState)); say('ready')")
STYLES = """
let last = ''
const turn = () => {
  const now = [...document.querySelectorAll('embed')].map((one) => one.dataset.contentId.slice(0, 4) + ' ' + getComputedStyle(one).visibility).join(', ')
  if (now !== last) log.push([Date.now(), 'embeds', now])
  last = now
  requestAnimationFrame(turn)
}
turn()
return true
"""


def walk(app: Driven, _: Any) -> None:
    def page(asked: Any) -> Any:
        name = asked.path.strip("/") or "a"
        return 200, {}, PAGE.replace("NAME", name).replace("GROUND", {"a": "#00c800", "b": "#0000c8"}.get(name, "#888")).encode()
    site = app.site(page)
    app.start()
    hand = Hand()
    tab = app.opened(site.url + "a")
    at = to_screen(app)(*middle(box(app, tab)))
    time.sleep(2)
    app.front()
    app.eval(panes.LOG)
    app.eval(STYLES)
    counts: collections.Counter[str] = collections.Counter()
    for turn in range(24):
        fills = turn % 2 == 1
        app.eval("log.length = 0; return true")
        began = time.time() * 1000
        since = len(site.said)
        if fills:
            hand.twice(*at)
            if not site.heard("a fills", since, 10):
                counts["never filled"] += 1
                continue
        over = app.opened(site.url + "b")
        if fills:
            site.heard("a shrinks", since, 10)
        slow = turn % 4 > 1
        if slow:
            time.sleep(1.5)
        app.eval(f"log.push([Date.now(), 'back', null]); orden.workspace.close({json.dumps(over)}); orden.workspace.activate({json.dumps(tab)}); return true")
        app.until("return document.fullscreenElement === null && !document.querySelector('.hole.filling') || null", 10)
        box(app, tab)
        time.sleep((0, 0.05, 0.3)[turn // 2 % 3])
        typed = time.time() * 1000
        hand.tap("j")
        quick = site.heard("a key j", since, 1)
        time.sleep(1)
        hand.tap("k")
        late = site.heard("a key k", since, 1)
        case = f"{'left in full screen' if fills else 'left plainly'}{' for 1.5 s' if slow else ''}:{'heard' if quick else 'LOST'}, later {'heard' if late else 'LOST'}"
        counts[case] += 1
        if "LOST" in case or turn < 4:
            print("BACK", turn, case, "typed at", round(typed - began), flush=True)
            print("  page     ", [(round(one["at"] - began), one["kind"], one["focus"]) for one in site.said[since:]], flush=True)
            print("  interface", [(round(when - began), *rest) for when, *rest in app.eval("return log")], flush=True)
    for case, count in sorted(counts.items()):
        print("COUNT", count, case, flush=True)
    if any("LOST" in case for case in counts):
        app.wrong.append("a page that came back to the front heard no key")


if __name__ == "__main__":
    run(walk)
