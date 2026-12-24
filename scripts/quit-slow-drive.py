from __future__ import annotations
import argparse
import json
import pathlib
import subprocess
import time
from fresh_app import ended, places
from native_app import Driven, quit_as_a_person, run

AFTER = ("loaded", "0", "0.5", "1", "2", "5")
LIMIT = 10.0
LINES = 80
PAGE = b"<!doctype html><title>a page</title><p>a page held open while Orden quits"
SHOWN = "return (await window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'main' })) || null"
LOAD = """
const ws = orden.workspace, kinds = new Set(ws.tabs.map((one) => one.kind))
if (!kinds.has('note')) await ws.noteFrom('A note open while Orden quits', ws.activeSpace.root)
if (!kinds.has('web')) ws.openPage(%s)
if (!kinds.has('terminal')) {
  const shells = await orden.invoke('terminal_shells')
  ws.openUnsaved('terminal', JSON.stringify({ shell: shells[0].id, folder: ws.activeSpace.root, key: 'quit-slow' }), 'Shell')
}
if (!kinds.has('chat')) ws.openChat()
ws.activeTabId = ws.tabs.find((one) => one.kind === 'terminal').id
return ws.tabs.map((one) => one.kind).sort()
"""
LOADED = "return ['chat', 'note', 'terminal', 'web'].every((kind) => orden.workspace.tabs.some((one) => one.kind === kind)) && (await orden.invoke('terminal_sessions')).length > 0 || null"
def tail(path: pathlib.Path) -> str:
    if not path.is_file():
        return f"{path.name}: none"
    return "\n".join([f"{path.name}:", *path.read_text(encoding="utf-8", errors="replace").splitlines()[-LINES:]])
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--rounds", type=int, default=1)
def walk(app: Driven, args: argparse.Namespace) -> None:
    log, url = places(args.identifier)["logs"] / "orden.log", app.site(PAGE).url
    for after in AFTER:
        times: list[str] = []
        for _ in range(args.rounds):
            app.arm()
            app.process = app.spawn()
            app.reach(app.process.pid)
            if app.until(SHOWN, 60) is not True:
                raise SystemExit("the window was never shown")
            if after == "loaded":
                app.launched()
                app.space("Quitting")
                kinds = app.eval(LOAD % json.dumps(url), 60)
                if app.until(LOADED, 60) is not True:
                    raise SystemExit(f"the tabs did not all open: {kinds}")
            else:
                try:
                    app.process.wait(float(after))
                except subprocess.TimeoutExpired:
                    pass
            at = time.monotonic()
            if why := quit_as_a_person(app.process, LIMIT):
                app.wrong.append(f"{after}: {why}")
                print(tail(log), flush=True)
            times.append(f"{time.monotonic() - at:.1f}")
            ended(app.process)
        print(f"{after}: asked to quit, the app ended in {', '.join(times)} s", flush=True)
    print(f"{len(app.wrong)} of {len(AFTER) * args.rounds} quits did not end well within {LIMIT:.0f} s", flush=True)
if __name__ == "__main__":
    run(walk, asked)
