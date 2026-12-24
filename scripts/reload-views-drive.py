from __future__ import annotations
import argparse
import http.server
import importlib
import json
import pathlib
import sys
import time
from typing import Any

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
keys = importlib.import_module("parity-keys-drive")
from native_app import Driven, run  # noqa: E402

COLOURS = {"red": (220, 30, 30), "green": (30, 200, 60), "blue": (40, 60, 220)}
CLAIMS_WITHIN = 10
def answer(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str | list[str]], bytes]:
    name = asked.path.strip("/").split("?")[0]
    r, g, b = COLOURS.get(name, (255, 255, 255))
    return 200, {}, f"<!doctype html><title>{name}</title><style>html,body{{margin:0;height:100%;background:rgb({r},{g},{b})}}</style>".encode()
SHOWN = "orden.pages.each().filter(([, one]) => one.live && one.sent && one.sent.visible).length >= 2 || null"
BUILD = """
const ws = orden.workspace
const made = (name) => { ws.openBlank(name, '# ' + name + '\\n\\nWords'); return ws.activeTabId }
const left = ws.panes.focusedId
const noteLeft = made('Left')
const red = ws.openPage(BASE + '/red')
const right = ws.panes.split('row', left)
if (!right) return null
const noteRight = made('Right')
const green = ws.openPage(BASE + '/green')
const blue = ws.openPage(BASE + '/blue')
for (const id of [noteRight, green, blue]) ws.moveTab(id, right.id)
ws.activate(blue)
ws.activate(red)
ws.activate(green)
return { left, right: right.id, noteLeft, noteRight, red, green, blue }
"""
FIND = """
const ws = orden.workspace
const note = (name) => ws.tabs.find((one) => one.shown === name)?.id ?? null
const urlOf = (one) => one.address || (orden.pages.each().find(([id]) => id === one.id) || [null, {}])[1].url || ''
const page = (colour) => ws.tabs.find((one) => urlOf(one).split('?')[0].endsWith('/' + colour))?.id ?? null
return { noteLeft: note('Left'), noteRight: note('Right'), red: page('red'), green: page('green'), blue: page('blue') }
"""
def seen(screen: Any, app: Any) -> dict[str, int]:
    left, top, scale = screen.origin()
    size = app.eval("({ w: innerWidth, h: innerHeight })")
    if not isinstance(size, dict):
        return {}
    image = screen.shot()
    counts = {name: 0 for name in COLOURS}
    step = 16
    for y in range(8, int(size["h"]) - 8, step):
        for x in range(8, int(size["w"]) - 8, step):
            colour = screen.colour(image, left + x * scale, top + y * scale)
            for name, want in COLOURS.items():
                if keys.near(colour, want, 30):
                    counts[name] += 1
    return counts
def walk(app: Driven, args: argparse.Namespace) -> None:
    keys.prepared(app, args.out)
    keys.begun(app)
    rows: list[dict[str, Any]] = []
    def row(check: str, said: Any, ok: bool) -> None:
        rows.append({"check": check, "said": said, "ok": ok})
        print(f"{check}: ok {ok}; {json.dumps(said)[:600]}", flush=True)
        (args.out / "results.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
        if not ok:
            app.wrong.append(f"{check}: {json.dumps(said)}")
    ids = app.eval(BUILD.replace("BASE", json.dumps(app.site(answer).url.rstrip("/"))))
    if not isinstance(ids, dict):
        raise SystemExit(f"the panes were not built: {ids}")
    if app.until(SHOWN, 40) is None:
        raise SystemExit("the two pages were never shown")
    time.sleep(2)
    screen = keys.Screen(app.pid, app)
    before = seen(screen, app)
    screen.shot().save(args.out / "before.png")
    row("before the reload the two front pages are on the screen and the one behind is not", before, before.get("red", 0) > 0 and before.get("green", 0) > 0 and before.get("blue", 0) == 0)
    app.reload()
    if app.until("orden.workspace.tabs.length > 0 || null", 90) is None:
        raise SystemExit("the app never came back from its reload")
    time.sleep(2)
    app.front()
    ids = app.eval(FIND)
    print(f"after the reload the tabs are {ids}", flush=True)
    if not isinstance(ids, dict) or not all(ids.values()):
        raise SystemExit(f"the tabs were not all found after the reload: {ids}")
    fronts = app.eval(f"const ws = orden.workspace; ws.activate({json.dumps(ids['noteLeft'])}); ws.activate({json.dumps(ids['noteRight'])}); return ws.panes.all.map((one) => one.activeTabId)")
    print(f"after the reload the panes have {fronts} in front", flush=True)
    time.sleep(1.5)
    notes = seen(screen, app)
    screen.shot().save(args.out / "notes.png")
    row("right after the reload, with a note in front of each pane, no page is drawn anywhere", notes, bool(notes) and not any(notes.values()))
    time.sleep(CLAIMS_WITHIN + 3)
    later = seen(screen, app)
    row("once the time to claim them has passed, still no page is drawn", later, bool(later) and not any(later.values()))
    app.eval(f"orden.workspace.activate({json.dumps(ids['red'])}); orden.workspace.activate({json.dumps(ids['green'])}); return true")
    app.until(SHOWN, 40)
    time.sleep(3)
    again = seen(screen, app)
    screen.shot().save(args.out / "again.png")
    row("the two pages come back in their panes when their tabs are in front again", again, again.get("red", 0) > 0 and again.get("green", 0) > 0 and again.get("blue", 0) == 0)
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
