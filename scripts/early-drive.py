from __future__ import annotations
import collections
import json
import time
from typing import Any
from native_app import Driven, Hand, box, middle, run, to_screen

PAGE = """<!doctype html><title>NAME</title><body style='margin:0;height:100vh;background:GROUND'><script>
const say = (kind) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind: 'NAME ' + kind, focus: document.hasFocus() }) }).catch(() => {})
addEventListener('pointerdown', () => say('pressed'), true)
addEventListener('keydown', () => say('key'), true)
say('ready')
</script>"""
CURE = """
window.fell = 0
if (!window.hears) {
  window.hears = true
  addEventListener('pointerdown', (event) => {
    if (event.target?.tagName !== 'EMBED') return
    window.fell++
    if (!window.cured) return
    event.target.blur()
    event.target.focus({ preventScroll: true })
  }, true)
}
window.cured = %s
return true
"""
WAITS = (-0.02, -0.01, 0.0, 0.004, 0.008, 0.012, 0.016, 0.02, 0.03, 0.05)
ROUNDS = 8


def walk(app: Driven, _: Any) -> None:
    def page(asked: Any) -> Any:
        name = asked.path.strip("/") or "a"
        return 200, {}, PAGE.replace("NAME", name).replace("GROUND", {"a": "#00c800", "b": "#0000c8"}.get(name, "#888")).encode()
    site = app.site(page)
    app.start()
    hand = Hand()
    tabs = {}
    for name in "ab":
        since = len(site.said)
        tabs[name] = app.opened(site.url + name)
        site.heard(f"{name} ready", since, 40)
        time.sleep(1.5)
    app.front()
    at = to_screen(app)(*middle(box(app, tabs["b"])))
    hand.move(*at)
    counts: collections.Counter[str] = collections.Counter()
    turn = 0
    for cured in (False, True) * (ROUNDS // 2):
        for wait in WAITS:
            turn += 1
            to = "ab"[turn % 2]
            app.eval(CURE % json.dumps(cured))
            since = len(site.said)
            app.eval(f"setTimeout(() => orden.workspace.activate({json.dumps(tabs[to])}), 60); return true")
            time.sleep(0.06 + wait)
            hand.press(True)
            time.sleep(0.02)
            hand.press(False)
            time.sleep(0.8)
            pressed = [one["kind"] for one in site.said[since:] if "pressed" in one["kind"]]
            fell = app.eval("return window.fell")
            keys = len(site.said)
            hand.tap("j")
            typed = site.heard(f"{to} key", keys, 0.6)
            active = app.eval("return document.activeElement?.tagName")
            case = f"{'cured' if cured else 'as it is'}, {'the press fell on the element' if fell else 'the press went to ' + ('the page' if pressed else 'nobody')}: {'typed' if typed else 'NO KEY'}"
            counts[case] += 1
            if not typed:
                print("NO KEY", turn, to, f"{wait * 1000:.0f} ms", "cured" if cured else "as it is", "fell", fell, pressed, active, [one["kind"] for one in site.said[keys:]], flush=True)
                hand.click(*at)
                time.sleep(0.3)
    for case, count in sorted(counts.items()):
        print("COUNT", count, case, flush=True)
    if any("NO KEY" in case for case in counts):
        app.wrong.append("a page came to the front and heard no key")


if __name__ == "__main__":
    run(walk)
