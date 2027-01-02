from __future__ import annotations
import collections
import importlib
import json
import sys
import time
from typing import Any
from native_app import Driven, box, run

leaving = importlib.import_module("leaving-drive")
LOOKS = """
window.looks = []
window.forced = ''
const last = {}
const turn = () => {
  if (window.forced === 'off') { requestAnimationFrame(turn); return }
  for (const [id, one] of orden.pages.each()) {
    const name = one.url?.split('/').pop()
    const at = document.querySelector(`embed[data-content-id='${one.stance.surface}']`)
    if (at && window.forced) getComputedStyle(at)[window.forced]
    const now = `${one.onScreen ? 'on' : 'off'} ${one.stance.posing ? 'POSES' : ''} ${one.shooting ? 'asked' : ''} shot ${one.shot?.length ?? null} ${at?.parentElement?.className.slice(0, 4) || 'shelf'} ${at?.style.visibility} ${at?.width}x${at?.height}`
    if (now !== last[id]) looks.push([Date.now(), name, now])
    last[id] = now
  }
  requestAnimationFrame(turn)
}
turn()
return true
"""
WAYS = ("", "visibility", "transform", "width")


def walk(app: Driven, _: Any) -> None:
    def page(asked: Any) -> Any:
        name = asked.path.strip("/") or "a"
        return 200, {}, leaving.PAGE.replace("NAME", name).replace("GROUND", "#00c800").encode()
    site = app.site(page)
    app.start()
    app.space("One")
    spaces = []
    for name in "ab":
        if spaces:
            app.eval("await orden.workspace.addSpace('Two'); return true", 60)
            time.sleep(2)
            app.eval("[...document.querySelectorAll('button')].find((each) => each.textContent.trim() === 'Keep running')?.click(); return true")
            time.sleep(1)
        tab = app.opened(site.url + name)
        box(app, tab)
        time.sleep(1.5)
        spaces.append(app.eval("return orden.workspace.activeSpaceId"))
    app.front()
    app.eval(LOOKS)
    counts: collections.Counter[str] = collections.Counter()
    for turn in range(24):
        way = WAYS[turn // 2 % len(WAYS)]
        since = len(site.said)
        began = app.eval(f"for (const [, one] of orden.pages.each()) one.shotAt = -Infinity; window.forced = {json.dumps(way)}; looks.length = 0; const at = Date.now(); void orden.workspace.showSpace({json.dumps(spaces[turn % 2])}); return at")
        time.sleep(3)
        looks = app.eval("return looks")
        every = [(when - began, name, what) for when, name, what in looks] + [(one["at"] - began, "page", one["kind"]) for one in site.said[since:]]
        posed = [when for when, name, what in every if "POSES" in what]
        ended = [when for when, name, what in every if posed and when > posed[0] and "shelf hidden" in what]
        answered = bool(ended) and ended[0] - posed[0] < 1500
        counts[f"{way or 'nothing'} read each frame: {'answered' if answered else 'UNANSWERED'}"] += 1
        if turn < 8:
            print("TO", turn % 2, way, flush=True)
            for one in sorted(every):
                print("   ", *one, flush=True)
    for case, count in sorted(counts.items()):
        print("COUNT", count, case, flush=True)


if __name__ == "__main__":
    sys.exit(run(walk))
