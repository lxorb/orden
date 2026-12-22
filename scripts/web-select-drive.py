from __future__ import annotations
import argparse
import http.server
import importlib
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
from typing import Any
from fresh_app import ended, fresh
from native_app import INNER, App, config_of, endpoint, forward, waited

Hand = importlib.import_module("web-input-drive").Hand
PAGE = (
    "<!doctype html><title>choices</title><style>body{margin:0;font:16px sans-serif}"
    "#pick{position:fixed;left:40px;top:40px;width:240px;height:32px;font-size:16px}"
    "#trap{position:fixed;left:0;top:90px;width:100%;height:600px;border:0;background:#eef}</style>"
    "<select id=pick>" + "".join(f"<option>Choice {n}" for n in range(1, 41)) + "</select><button id=trap>under the list</button>"
    "<script>const said = (body) => fetch('/said', { method: 'POST', body: JSON.stringify(body) }).catch(() => {});"
    "const pick = document.getElementById('pick');"
    "pick.addEventListener('change', () => { said({ kind: 'change', index: pick.selectedIndex }); requestAnimationFrame(() => { pick.selectedIndex = 0 }) });"
    "document.getElementById('trap').addEventListener('pointerdown', () => said({ kind: 'trap' }));"
    "addEventListener('blur', () => said({ kind: 'blur' }));"
    "const size = () => said({ kind: 'size', at: performance.now(), width: innerWidth }); addEventListener('resize', size); size();"
    "let was = false; const look = () => { let now = false; try { now = pick.matches(':open') } catch {}"
    " if (now !== was) { was = now; said({ kind: now ? 'open' : 'shut' }) } requestAnimationFrame(look) }; requestAnimationFrame(look);"
    "const b = pick.getBoundingClientRect(); said({ kind: 'ready', waited: document.visibilityState, box: { x: b.x, y: b.y, width: b.width, height: b.height } })</script>"
).encode()
HEARD: list[dict[str, Any]] = []
LOCK = threading.Lock()
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        try:
            with LOCK:
                HEARD.append(json.loads(body))
        except ValueError:
            pass
        self.send_response(204)
        self.end_headers()
WATCH = (
    "if (!window.__ownLists) { const seen = (window.__ownLists = []);"
    " new MutationObserver((all) => { for (const one of all) for (const node of one.addedNodes)"
    " if (node instanceof Element && (node.matches('[role=listbox]') || node.querySelector('[role=listbox]'))) seen.push(node.className || node.tagName) })"
    ".observe(document.body, { childList: true, subtree: true }) } return true"
)
PANE = "const one = orden.pages.each().find(([id, one]) => id === %s && one.shown && one.sent && one.sent.visible && !one.sent.away && one.sent.pane.x + one.sent.pane.width <= innerWidth + 1); return one ? one[1].sent.pane : null"
SPLIT = (
    "const ws = orden.workspace; const web = %s; const left = ws.panes.focusedId;"
    " ws.openBlank('Note', '# Note' + String.fromCharCode(10, 10) + 'Words beside the page');"
    " const right = ws.panes.split('row', left); if (!right) return null; ws.moveTab(web, right.id); ws.activate(web); return right.id"
)
def heard(kind: str, since: int, seconds: float) -> dict[str, Any] | None:
    def look() -> dict[str, Any] | None:
        with LOCK:
            return next((one for one in HEARD[since:] if one.get("kind") == kind), None)
    return waited(look, seconds, 0.05)
def screen(inner: dict[str, float], pane: dict[str, float], x: float, y: float) -> tuple[float, float]:
    if sys.platform == "darwin":
        return inner["x"] / inner["scale"] + pane["x"] + x, inner["y"] / inner["scale"] + pane["y"] + y
    return inner["x"] + (pane["x"] + x) * inner["ratio"], inner["y"] + (pane["y"] + y) * inner["ratio"]
def chosen(app: App, pid: int, hand: Any, web: str, box: dict[str, float], scene: str) -> list[str]:
    forward(app, pid)
    inner = app.eval(INNER)
    def filled() -> dict[str, float] | None:
        pane = app.eval(PANE % json.dumps(web))
        with LOCK:
            width = max((one["at"], one["width"]) for one in [{"kind": "size", "at": 0, "width": 0}, *HEARD] if one.get("kind") == "size")[1]
        return pane if isinstance(pane, dict) and "width" in pane and abs(pane["width"] - width) <= 1 else None
    pane = waited(filled, 20, 0.05)
    if not isinstance(inner, dict) or not isinstance(pane, dict):
        return [f"{scene}: the page never filled its pane: {inner} {pane}"]
    with LOCK:
        since = len(HEARD)
    hand.move(*screen(inner, pane, box["x"] + box["width"] / 2, box["y"] + box["height"] / 2))
    hand.press(True)
    hand.press(False)
    opened = heard("open", since, 4)
    below = (box["x"] + 60, box["y"] + box["height"] + 70)
    hand.move(*screen(inner, pane, *below))
    hand.press(True)
    hand.press(False)
    change = heard("change", since, 4)
    shut = heard("shut", since, 2) if opened else None
    with LOCK:
        trapped = any(one.get("kind") == "trap" for one in HEARD[since:])
    print(f"{scene}: the select at {box} in the pane at {pane}; the page {'saw the select :open' if opened else 'never saw the select :open (a Mac menu tracks outside the page)'}, "
          f"a press {below[1] - box['y'] - box['height']:.0f} px under the select {'picked choice ' + str(change['index'] + 1) if change else 'picked nothing'}"
          f"{', and reached the page under the list' if trapped else ''}{', and the list shut' if shut else ''}", flush=True)
    wrong = []
    if trapped or not change or change.get("index", 0) < 1:
        wrong.append(f"{scene}: a press in the engine's list under the select picked no choice: {'it reached the page under it' if trapped else change}")
    if opened and not shut:
        wrong.append(f"{scene}: the engine's list stayed open after a choice was picked")
    return wrong
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{site.server_address[1]}/choices"
    config = config_of(args.identifier)
    fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-web-select-spaces-"))
    process = subprocess.Popen([str(args.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)}, cwd=str(args.exe.parent))
    wrong: list[str] = []
    try:
        app = endpoint(config, process.pid, secret)
        app.up()
        app.eval(WATCH)
        web = app.eval(f"const ws = orden.workspace; const web = ws.openPage({json.dumps(url)}); ws.activate(web); return web")
        if not isinstance(web, str) or not isinstance(app.until(PANE % json.dumps(web), 40), dict):
            raise SystemExit(f"the page was never shown: {web}")
        ready = heard("ready", 0, 30)
        if not ready:
            raise SystemExit("the page never said where its select is")
        if ready["waited"] != "visible":
            wrong.append(f"alone: the page was {ready['waited']} while it waited out of the way for its first paint, so it was put in the pane unpainted and drops the first press")
        hand = Hand()
        wrong += chosen(app, process.pid, hand, web, ready["box"], "alone")
        with LOCK:
            since = len(HEARD)
        listed = [app.eval("return (await window.__TAURI_INTERNALS__.invoke('extensions_list')).length", 60) for _ in range(3)]
        lost = heard("blur", since, 1)
        print(f"alone: the page {'lost' if lost else 'kept'} the keyboard while Orden asked its hidden page for the extensions, which are {listed}", flush=True)
        if lost or not all(isinstance(one, int) for one in listed):
            wrong.append(f"alone: a hidden page of Orden's own took the keyboard from the page, or never answered: {lost} {listed}")
        whole = app.eval(PANE % json.dumps(web))
        if not isinstance(app.eval(SPLIT % json.dumps(web)), str):
            raise SystemExit("no note beside the page")
        moved = waited(lambda: (lambda pane: pane if isinstance(pane, dict) and pane["x"] > whole["x"] + 1 else None)(app.eval(PANE % json.dumps(web))), 20)
        if not isinstance(moved, dict):
            raise SystemExit("the page beside the note was never shown")
        wrong += chosen(app, process.pid, hand, web, ready["box"], "beside a note")
        own = app.eval("return window.__ownLists")
        print(f"lists Orden drew of its own: {own}", flush=True)
        if own != []:
            wrong.append(f"Orden drew a list of its own for the page's select: {own}")
    except (SystemExit, Exception) as error:
        wrong.append(f"{type(error).__name__}: {error}")
    finally:
        ended(process)
        site.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    print("a page's select opens the engine's own list by the select, and a press in it picks: " + ("no" if wrong else "yes"), flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
