from __future__ import annotations
import collections
import json
import time
from typing import Any
from native_app import Driven, Hand, box, middle, run, to_screen

PAGE = """<!doctype html><title>NAME</title><body style='margin:0;height:100vh;background:GROUND'><script>
const say = (kind) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind: 'NAME ' + kind, at: Date.now(), focus: document.hasFocus() }) }).catch(() => {})
addEventListener('pointerdown', () => say('pressed'), true)
addEventListener('keydown', (event) => say('key ' + event.key), true)
addEventListener('focus', () => say('focus'))
addEventListener('blur', () => say('blur'))
say('ready')
</script>"""
LOG = """
window.log = []
const name = (one) => one?.tagName === 'EMBED' ? 'embed ' + one.dataset.contentId.slice(0, 4) : one?.tagName ?? null
for (const kind of ['focusin', 'focusout', 'pointerdown', 'keydown'])
  addEventListener(kind, (event) => log.push([Date.now(), kind, name(event.target), event.key]), true)
for (const kind of ['focus', 'blur']) {
  const was = HTMLElement.prototype[kind]
  HTMLElement.prototype[kind] = function (...how) {
    if (this.tagName === 'EMBED') log.push([Date.now(), kind + '()', name(this), name(document.activeElement)])
    return was.apply(this, how)
  }
}
return true
"""
STANDS = "return [...document.querySelectorAll('embed')].map((one) => { const box = one.getBoundingClientRect(); const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2); return [one.dataset.contentId.slice(0, 4), box.x, box.y, box.width, box.height, getComputedStyle(one).visibility, getComputedStyle(one).pointerEvents, at === one, at?.className, one.parentElement.className] })"
WAITS = (0.0, 0.01, 0.03, 0.08, 0.2)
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
    app.eval(LOG)
    app.eval(f"const ws = orden.workspace; ws.dropTab({json.dumps(tabs['b'])}, {{ kind: 'pane', paneId: ws.tabById({json.dumps(tabs['a'])}).paneId, zone: 'right' }}); return true")
    time.sleep(2)
    print("SURFACES", app.eval("return orden.pages.each().map(([id, one]) => [id, one.stance.surface?.slice(0, 4)])"), tabs, flush=True)
    counts: collections.Counter[str] = collections.Counter()
    dead = 0
    for turn in range(ROUNDS * len(WAITS)):
        wait = WAITS[turn // 2 % len(WAITS)]
        to = "ab"[turn % 2]
        app.eval("log.length = 0; return true")
        since = len(site.said)
        hand.click(*to_screen(app)(*middle(box(app, tabs[to]))))
        if not site.heard(f"{to} pressed", since):
            counts[f"{wait * 1000:.0f} ms: the press was not heard"] += 1
            print("NO PRESS", turn, to, site.said[since:], flush=True)
            if dead < 2:
                print("  interface", app.eval("return log"), flush=True)
                print("  stands", app.eval(STANDS), flush=True)
                from PIL import ImageGrab
                ImageGrab.grab().save(f"embed-out/dead-{turn}.png")
            dead += 1
            if dead == 4:
                print("CURE a second's rest", flush=True)
                time.sleep(3)
            if dead == 8:
                print("CURE another tab and back", app.eval(f"const ws = orden.workspace; const made = ws.openPage('about:blank'); await new Promise((go) => setTimeout(go, 1500)); ws.close(ws.activeTabId); return ws.activeTabId"), flush=True)
                time.sleep(1)
            if dead == 12:
                print("CURE the window gets another size", app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|set_size', { label: 'main', value: { Logical: { width: 1180, height: 760 } } }); return [innerWidth, innerHeight]"), flush=True)
                time.sleep(1)
            continue
        time.sleep(wait)
        sent = time.time() * 1000
        hand.tap("j")
        quick = site.heard(f"{to} key j", since, 1)
        hand.tap("k")
        late = site.heard(f"{to} key k", since, 1)
        counts[f"{wait * 1000:.0f} ms: {'heard' if quick else 'LOST'}, a second later {'heard' if late else 'LOST'}"] += 1
        if not quick or not late or turn < 2:
            first = min((one["at"] for one in site.said[since:]), default=sent)
            print("TURN", turn, to, "key", round(sent - first), "quick", quick, "late", late, flush=True)
            print("  page     ", [(one["at"] - first, one["kind"], one["focus"]) for one in site.said[since:]], flush=True)
            print("  interface", [(at - first, *rest) for at, *rest in app.eval("return log")], flush=True)
    for case, count in sorted(counts.items()):
        print("COUNT", count, case, flush=True)
    if any("LOST" in case or "not" in case for case in counts):
        app.wrong.append("a page pressed in its pane heard no key")


if __name__ == "__main__":
    run(walk)
