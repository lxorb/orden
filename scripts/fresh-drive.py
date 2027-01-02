from __future__ import annotations
import collections
import json
import time
from typing import Any
from native_app import Driven, Hand, box, middle, run, to_screen

PAGE = b"""<!doctype html><title>a</title><body style='margin:0;height:100vh;background:#00c800'><script>
const say = (kind) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind, at: Date.now() }) }).catch(() => {})
addEventListener('pointerdown', () => say('pressed'), true)
addEventListener('resize', () => say('resized ' + innerWidth + ' x ' + innerHeight))
document.addEventListener('visibilitychange', () => say('is ' + document.visibilityState))
say('ready')
requestAnimationFrame(() => requestAnimationFrame(() => say('drawn')))
</script>"""
WAITS = (0.0, 0.1, 0.5, 1.5)


def walk(app: Driven, _: Any) -> None:
    site = app.site(PAGE)
    app.start()
    hand = Hand()
    counts: collections.Counter[str] = collections.Counter()
    for turn in range(64):
        wait = WAITS[turn % len(WAITS)]
        since = len(site.said)
        app.front()
        tab = app.opened(site.url)
        if not site.heard("ready", since, 30):
            counts["never ready"] += 1
            continue
        spot = to_screen(app)(*middle(box(app, tab)))
        time.sleep(wait)
        began = time.time() * 1000
        tries = []
        for more in (0.0, 1.0, 2.0, 4.0):
            time.sleep(more and 1.0)
            at = len(site.said)
            sent = time.time() * 1000
            hand.click(*spot)
            tries.append((round(sent - began), bool(site.heard("pressed", at, 1))))
            if tries[-1][1]:
                break
        well = [one for one in tries if one[1]]
        case = "at once" if tries[0][1] else f"only the press {len(tries)}" if well else "never"
        again = None
        if not well:
            app.eval(f"const at = orden.workspace.tabs.find((one) => one.id !== {json.dumps(tab)}); orden.workspace.activate(at.id); return true")
            time.sleep(1)
            app.eval(f"orden.workspace.activate({json.dumps(tab)}); return true")
            box(app, tab)
            time.sleep(1)
            at = len(site.said)
            hand.click(*spot)
            again = bool(site.heard("pressed", at, 1))
        counts[f"pressed {wait * 1000:.0f} ms after it was ready: heard {case}{'' if again is None else ', after a change of tab ' + str(again)}"] += 1
        if case != "at once" or turn < 4:
            print("FRESH", turn, wait, case, tries, again, [(round(one["at"] - began), one["kind"]) for one in site.said[since:]], flush=True)
        app.eval(f"void orden.workspace.close({json.dumps(tab)}); return true", 10)
        app.until(f"return !orden.workspace.tabs.some((one) => one.id === {json.dumps(tab)}) || null", 10)
    for case, count in sorted(counts.items()):
        print("COUNT", count, case, flush=True)


if __name__ == "__main__":
    run(walk)
