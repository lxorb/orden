from __future__ import annotations
import argparse
import http.server
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from typing import Any
from fresh_app import ended, fresh, places
from native_app import App, config_of, endpoint, quit_as_a_person

AFTER = ("loaded", "0", "0.5", "1", "2", "5")
LIMIT = 10.0
LINES = 80
PAGE = b"<!doctype html><title>a page</title><p>a page held open while Orden quits"
SHOWN = "return (await window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'main' })) || null"
ROOT = "const ws = orden.workspace, root = ws.activeSpace?.root; return root && ws.tree && ws.tree.path === root ? root : null"
LOAD = """
const ws = orden.workspace, kinds = new Set(ws.tabs.map((one) => one.kind))
if (!kinds.has('note')) await ws.noteFrom('A note open while Orden quits')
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
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
def tail(path: pathlib.Path) -> str:
    if not path.is_file():
        return f"{path.name}: none"
    return "\n".join([f"{path.name}:", *path.read_text(encoding="utf-8", errors="replace").splitlines()[-LINES:]])
def loaded(app: App, url: str) -> None:
    app.eval("if (!orden.workspace.spaces.length) await orden.workspace.addSpace('Quitting'); return true", 60)
    root = app.until(ROOT, 60)
    kinds = app.eval(LOAD % json.dumps(url), 60) if isinstance(root, str) else root
    if app.until(LOADED, 60) is not True:
        raise SystemExit(f"::error::the tabs did not all open: {kinds}")
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--rounds", type=int, default=1)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    config, log = config_of(args.identifier), places(args.identifier)["logs"] / "orden.log"
    fresh(config)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-slow-"))
    env = {**os.environ, "ORDEN_SPACES_DIR": str(spaces)}
    slow: list[str] = []
    process: subprocess.Popen[bytes] | None = None
    try:
        for after in AFTER:
            times: list[str] = []
            for _ in range(args.rounds):
                secret = secrets.token_hex(32)
                (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
                process = subprocess.Popen([str(args.exe)], env=env)
                app = endpoint(config, process.pid, secret, 20, 120)
                if app.until(SHOWN, 60) is not True:
                    raise SystemExit("::error::the window was never shown")
                if after == "loaded":
                    loaded(app, url)
                else:
                    try:
                        process.wait(float(after))
                    except subprocess.TimeoutExpired:
                        pass
                at = time.monotonic()
                if why := quit_as_a_person(process, LIMIT):
                    slow.append(f"{after}: {why}")
                    print(tail(log), flush=True)
                times.append(f"{time.monotonic() - at:.1f}")
                ended(process)
            print(f"{after}: asked to quit, the app ended in {', '.join(times)} s", flush=True)
    finally:
        if process is not None:
            ended(process)
        server.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
    for one in slow:
        print(f"::error::{one}", flush=True)
    print(f"{len(slow)} of {len(AFTER) * args.rounds} quits did not end well within {LIMIT:.0f} s", flush=True)
    return 1 if slow else 0
if __name__ == "__main__":
    raise SystemExit(main())
