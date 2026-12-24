from __future__ import annotations
import argparse
import json
import pathlib
import socket
from fresh_app import ended, places
from native_app import Driven, failed, left_ended, run, waited

INVOKE = "const i = window.__TAURI_INTERNALS__;"
START = INVOKE + "return await i.invoke('opencode_start', { config: { enabled_providers: [] }, preset: 'approve' })"
STATUS = INVOKE + "const s = await i.invoke('opencode_status'); return s.state === 'ready' ? s : null"
HEALTH = INVOKE + "return await i.invoke('opencode_call', { method: 'GET', path: '/global/health' })"
MCP = INVOKE + "return await i.invoke('opencode_call', { method: 'GET', path: '/mcp' })"
ENGINE = INVOKE + "return await i.invoke('opencode_engine')"
CONSENT = INVOKE + "await i.invoke('opencode_background', { on: true }); return true"
KICK = INVOKE + "try { await i.invoke('opencode_start', { config: { enabled_providers: [] }, preset: 'approve' }); return 'started' } catch (why) { return why }"
LANDED = INVOKE + "const e = await i.invoke('opencode_engine'); return e.installed ? e : null"
TAIL = 80
UNPACKED = "--appimage-extract-and-run"
def tail(log: pathlib.Path) -> str:
    try:
        lines = log.read_bytes().decode("utf-8", "replace").splitlines()
    except OSError as why:
        return f"(no output: {why})"
    return "\n".join(lines[-TAIL:]) or "(no output)"
def walk(app: Driven, args: argparse.Namespace) -> None:
    app.env.pop("ORDEN_OPENCODE_BIN", None)
    log = app.folder("opencode-app") / "app.log"
    app.output = log.open("wb")
    app.arm()
    process = app.spawn(*[UNPACKED] * args.unpacked)
    ready: object = None
    try:
        app.reach(process.pid, key=False)
        ready = opened(app, args.identifier)
    except SystemExit as why:
        app.wrong.append(str(why))
    code = process.poll()
    ended(process)
    left_ended(process.pid)
    if isinstance(ready, dict) and "port" in ready and not waited(lambda: closed(ready["port"]), 20):
        app.wrong.append("the engine is still running after the app was killed")
    if app.wrong:
        print(f"::group::the app ({'still running' if code is None else f'ended with {code}'}), its last {TAIL} lines", flush=True)
        print(tail(log), flush=True)
        print("::endgroup::", flush=True)
def closed(port: int) -> bool:
    with socket.socket() as line:
        return line.connect_ex(("127.0.0.1", port)) != 0
def opened(app: Driven, identifier: str) -> object:
    engine = app.until(ENGINE, 90, 1)
    print(f"opencode_engine said {json.dumps(engine)}", flush=True)
    if isinstance(engine, dict) and not engine.get("installed"):
        app.eval(CONSENT, 30)
        print(f"opencode_start before the download said {json.dumps(app.eval(KICK, 30))}", flush=True)
        landed = app.until(LANDED, 900, 2)
        print(f"after the download opencode_engine said {json.dumps(landed)}", flush=True)
        if failed(landed):
            app.wrong.append(f"the app did not download OpenCode {engine.get('version')} from {engine.get('source')}")
    started = app.until(START, 90, 1)
    print(f"opencode_start said {json.dumps(started)}", flush=True)
    ready = app.until(STATUS, 60, 0.5)
    if failed(ready):
        app.wrong.append(f"the app's engine did not get ready: {json.dumps(started)}")
        return None
    health = app.eval(HEALTH, 30)
    print(f"the engine's health: {json.dumps(health)}", flush=True)
    if not (isinstance(health, dict) and health.get("status") == 200 and (health.get("body") or {}).get("healthy") is True):
        app.wrong.append(f"the app's engine is not healthy: {json.dumps(health)}")
    mcp = app.eval(MCP, 30)
    print(f"the engine's MCP servers: {json.dumps(mcp)}", flush=True)
    if not (isinstance(mcp, dict) and ((mcp.get("body") or {}).get("orden") or {}).get("status") == "connected"):
        app.wrong.append(f"Orden's own tools did not reach the engine: {json.dumps(mcp)}")
    second = [str(one) for one in places(identifier)["local data"].glob(f"opencode/*/{identifier}")]
    if second:
        app.wrong.append(f"the engine's tools started an Orden of their own, in {', '.join(second)}")
    return ready
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument(UNPACKED, dest="unpacked", action="store_true"), real=lambda _: True)
