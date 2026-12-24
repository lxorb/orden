from __future__ import annotations
import collections, json, statistics, threading, time
import mss
from native_app import Driven, box, middle, run, to_screen, waited

COLOURS = {"red": (200, 0, 0), "green": (0, 140, 0), "blue": (0, 0, 200)}
ROUNDS = 6
HEAR = """
if (!window.__puts) {
  const send = window.fetch
  window.fetch = function (to, asked) {
    const verb = /[/](web_place|web_watch_drawing|web_freeze|web_thaw)$/.exec(String(to))
    if (verb) { const a = JSON.parse(asked.body); window.__puts.push([performance.now(), verb[1], a.tab, a.visible ?? a.on ?? null, a.pane ? a.pane.x < -10000 : null]) }
    return send.call(this, to, asked)
  }
  const i = window.__TAURI_INTERNALS__
  for (const event of ['orden://web-drew', 'orden://web-painted'])
    await i.invoke('plugin:event|listen', { event, target: { kind: 'Any' }, handler: i.transformCallback((e) => window.__puts.push([performance.now(), event.slice(8), e.payload?.tab ?? null, null, null])) })
}
window.__puts = []
return true
"""
def page(handler):
    name = handler.path.strip("/")
    r, g, b = COLOURS.get(name, (255, 255, 255))
    rows = "".join(f"<i style='display:inline-block;width:9px;height:9px;background:rgb({r},{g},{b})'></i>" for _ in range(6000))
    return 200, {"cache-control": "no-store"}, f"<!doctype html><title>{name}</title><body style='margin:0;min-height:100vh;background:rgb({r},{g},{b})'>{rows}".encode()
def named(p):
    for name, colour in COLOURS.items():
        if all(abs(a - b) <= 45 for a, b in zip(p, colour)):
            return name
    return "white" if min(p) > 245 else "rgb(%d,%d,%d)" % p
class Watch:
    def __init__(self, at):
        self.box = {"left": round(at[0]) - 2, "top": round(at[1]) - 2, "width": 4, "height": 4}
        self.seen, self.going = [], True
        self.thread = threading.Thread(target=self.run, daemon=True)
    def run(self):
        with mss.mss() as grab:
            while self.going:
                shot = grab.grab(self.box)
                self.seen.append((time.monotonic(), named(shot.pixel(shot.width // 2, shot.height // 2))))
                time.sleep(0.001)
    def __enter__(self):
        self.thread.start()
        waited(lambda: len(self.seen) > 3, 5, 0.02)
        return self
    def __exit__(self, *_):
        self.going = False
        self.thread.join(5)
def runs(seen, since):
    out = []
    for at, name in seen:
        if at >= since and (not out or out[-1][1] != name):
            out.append((at, name))
    return out + [(seen[-1][0], "end")]
def walk(app: Driven, _):
    site = app.site(page)
    app.start()
    app.eval("localStorage.setItem('orden:icon-tabs', 'no'); localStorage.setItem('orden:theme-scheme', 'dark'); return true")
    app.reload()
    app.eval("orden.workspace.openBlank('Beside', '# Beside'); return true")
    note = app.until("return orden.workspace.tabs.find((one) => one.kind !== 'web')?.id ?? null", 20)
    tabs = {name: app.opened(site.url + name) for name in COLOURS}
    pane = box(app, tabs["blue"])
    app.front()
    at = to_screen(app)(*middle(pane))
    app.eval(HEAR)
    time.sleep(3)
    print("== theme", app.eval("return [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor, getComputedStyle(document.documentElement).getPropertyValue('--bg')]"), flush=True)
    ids = {tab: name for name, tab in tabs.items()} | {note: "note"}
    def go(name):
        app.eval(f"orden.workspace.activate({json.dumps(note if name == 'note' else tabs[name])}); return true")
    def told(since_ms):
        return [(round(t - since_ms), verb, ids.get(tab, tab), on, away) for t, verb, tab, on, away in app.eval("return window.__puts") if t >= since_ms]
    whites = collections.defaultdict(list)
    arrivals = collections.defaultdict(list)
    names = list(COLOURS)
    for case, asleep, frozen, beside in (("web to web, hidden 0.5 s", 0.5, False, False), ("web to web, hidden 4 s", 4, False, False), ("web to web, hidden 40 s", 40, False, False), ("web to web, frozen", 2, True, False), ("note to web, hidden 4 s", 4, False, True), ("note to web, frozen", 2, True, True)):
        for turn in range(ROUNDS if asleep < 10 else 2):
            to, start = names[turn % 3], "note" if beside else names[(turn + 1) % 3]
            go(to)
            time.sleep(1.2)
            go(start)
            time.sleep(asleep)
            if frozen:
                app.eval(f"orden.pages.freeze({json.dumps(tabs[to])}); return true")
                time.sleep(1)
            app.eval("window.__puts = []; return true")
            with Watch(at) as watch:
                pressed = time.monotonic()
                started = app.eval(f"const t = performance.now(); orden.workspace.activate({json.dumps(tabs[to])}); return t")
                time.sleep(1.5)
            line = runs(watch.seen, pressed)
            spans = [(name, round((line[i + 1][0] - when) * 1000)) for i, (when, name) in enumerate(line[:-1])]
            came = next((when for when, name in line if name == to), None)
            arrivals[case].append(None if came is None else round((came - pressed) * 1000))
            whites[case].append(sum(ms for name, ms in spans if name == "white"))
            print(f"{case}: {start} to {to}: {spans}; samples {len([1 for t, _ in watch.seen if t >= pressed])}; {told(started)}", flush=True)
        print(f"== {case}: white ms {whites[case]}, came at ms {arrivals[case]}", flush=True)
    for asleep, frozen in ((0.5, False), (4, False), (40, False), (2, True)):
        for to in names[: 3 if asleep < 10 else 1]:
            go(to)
            time.sleep(1)
            go("note")
            time.sleep(asleep)
            if frozen:
                app.eval(f"orden.pages.freeze({json.dumps(tabs[to])}); return true")
                time.sleep(1)
            app.eval("window.__puts = []; return true")
            tab = json.dumps(tabs[to])
            lit = app.eval(f"const t = performance.now(); orden.pages.rouse({tab}); const p = orden.pages.peek({tab}); const was = p.light; while (performance.now() - t < 6000) {{ await new Promise((r) => setTimeout(r, 4)); if (p.light === 'lit') break }} return [t, was, p.light, Math.round(performance.now() - t)]", 15)
            print(f"== woken out of the way, hidden {asleep} s, frozen {frozen}, {to}: {lit[1:]} {told(lit[0])}", flush=True)
            app.eval(f"orden.pages.hide({tab}); return true")
            time.sleep(2)
            if asleep < 10:
                shot = app.eval(f"const {{ invoke }} = window.__TAURI_INTERNALS__; const t = performance.now(); orden.pages.rouse({tab}); const p = orden.pages.peek({tab}); while (p.sent?.visible !== true && performance.now() - t < 3000) await new Promise((r) => setTimeout(r, 2)); const asked = performance.now(); const got = await invoke('web_shot', {{ tab: {tab}, quick: true }}); return [Math.round(asked - t), Math.round(performance.now() - asked), got ? got.length : null]", 15)
                print(f"== a picture asked of it there: placed after, answered after, length {shot}", flush=True)
                app.eval(f"orden.pages.hide({tab}); return true")
                time.sleep(0.5)
if __name__ == "__main__":
    run(walk)
