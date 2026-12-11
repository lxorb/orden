"""Does every terminal Orden opens show its shell? Linux, macOS and Windows.

#2129. Each round:

1. a terminal opened right after a reload sits at its prompt;
2. a shell started for a page that never read a word of it, as when the page reloads while the
   shell starts, sits at its prompt once a terminal takes it up;
3. terminals opened one right after another each sit at their prompt.

    python scripts/terminal-start-drive.py --exe <probe orden> --identifier <probe id> --out <folder> [--rounds N] [--shell powershell|cmd]
"""
from __future__ import annotations
import argparse
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fresh_app import ended, fresh  # noqa: E402
from native_app import SHELL_ROWS, App, at_prompt, config_of, endpoint, shells_ended  # noqa: E402

WINDOWS = sys.platform == "win32"
SHELLS = {"posix": os.environ.get("SHELL") or "/bin/bash", "powershell": "powershell", "cmd": "cmd"}
AT_ONCE = 6
failures: list[str] = []
def check(ok: bool, words: str) -> bool:
    print(f"{'ok  ' if ok else 'FAIL'} {words}", flush=True)
    if not ok:
        failures.append(words)
    return ok
def reloaded(app: App) -> None:
    app.eval("setTimeout(() => location.reload(), 50); return true")
    time.sleep(1.5)
    if not app.until("return !!orden.workspace?.activeSpace || null", 60):
        raise SystemExit("the app never came back after a reload")
    time.sleep(1)
def opened(app: App, shell: str, folder: pathlib.Path, key: str) -> str:
    said = app.eval(
        "const ws = orden.workspace;"
        f" ws.openUnsaved('terminal', JSON.stringify({{ shell: {json.dumps(shell)}, folder: {json.dumps(str(folder))}, key: {json.dumps(key)} }}), {json.dumps(key)});"
        " return ws.activeTabId"
    )
    if not isinstance(said, str):
        raise SystemExit(f"no terminal {key} opened: {said}")
    return said
def prompted(app: App, tab: str) -> list[str] | None:
    app.eval(f"orden.workspace.activeTabId = {json.dumps(tab)}; return true")
    shown = app.until(
        "const ws = orden.workspace; return ws.activeTabId === " + json.dumps(tab)
        + " && [...document.querySelectorAll('.xterm')].some((one) => one.offsetParent !== null) || null",
        30,
    )
    return at_prompt(app.eval, 30) if shown else None
def rows(app: App) -> str:
    said = app.eval(SHELL_ROWS)
    return json.dumps([one for one in said if isinstance(one, str) and one.strip()] if isinstance(said, list) else said)
def closed(app: App) -> None:
    app.eval("const ws = orden.workspace; for (const tab of ws.tabs.filter((one) => one.kind === 'terminal')) ws.close(tab.id, false); return true")
    left = shells_ended(app.eval)
    check(not left, f"the round's shells end ({left})")
def after_reload(app: App, shell: str, folder: pathlib.Path, lap: int) -> None:
    reloaded(app)
    tab = opened(app, shell, folder, f"start-reload-{lap}")
    check(prompted(app, tab) is not None, f"{lap}.1 a terminal opened right after a reload sits at its prompt ({rows(app)})")
def unread(app: App, shell: str, folder: pathlib.Path, lap: int) -> None:
    key = f"start-unread-{lap}"
    started = app.eval(
        "const heard = window.__TAURI_INTERNALS__.transformCallback(() => {});"
        f" await orden.invoke('pty_spawn', {{ id: {json.dumps(key)}, shell: {json.dumps(shell)}, folder: {json.dumps(str(folder))},"
        f" cols: 100, rows: 30, key: {json.dumps(key)}, output: '__CHANNEL__:' + heard }});"
        " return true"
    )
    if started is not True:
        raise SystemExit(f"no shell {key} started: {started}")
    time.sleep(2.5)
    app.eval(f"await orden.invoke('pty_detach', {{ id: {json.dumps(key)} }}); return true")
    time.sleep(0.5)
    tab = opened(app, shell, folder, key)
    check(prompted(app, tab) is not None, f"{lap}.2 a shell no page read sits at its prompt once a terminal takes it up ({rows(app)})")
def at_once(app: App, shell: str, folder: pathlib.Path, lap: int) -> None:
    tabs = []
    for one in range(AT_ONCE):
        tabs.append(opened(app, shell, folder, f"start-once-{lap}-{one}"))
        time.sleep(0.2)
    for one, tab in enumerate(tabs):
        check(prompted(app, tab) is not None, f"{lap}.3 terminal {one + 1} of {AT_ONCE} opened one after another sits at its prompt ({rows(app)})")
def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--shell", choices=sorted(SHELLS), default="powershell" if WINDOWS else "posix")
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    config = config_of(args.identifier)
    fresh(config)
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-start-spaces-"))
    folder = pathlib.Path(tempfile.mkdtemp(prefix="orden-start-"))
    log = open(args.out / "app.log", "wb")
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    process = subprocess.Popen(
        [str(args.exe)],
        env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)},
        cwd=str(args.exe.parent),
        stdout=log,
        stderr=subprocess.STDOUT,
    )
    app: App | None = None
    shell = SHELLS[args.shell]
    try:
        app = endpoint(config, process.pid, secret, 30)
        if not app.until("return !!orden.workspace?.activeSpace", 90):
            raise SystemExit("the app never opened a space")
        left = shells_ended(app.eval)
        if left:
            raise SystemExit(f"the shells {left} left by an earlier drive did not end")
        for lap in range(1, args.rounds + 1):
            after_reload(app, shell, folder, lap)
            unread(app, shell, folder, lap)
            at_once(app, shell, folder, lap)
            closed(app)
    finally:
        if app is not None and process.poll() is None:
            shells_ended(app.eval, 5)
        ended(process, gentle=True)
        log.close()
        shutil.rmtree(folder, ignore_errors=True)
        shutil.rmtree(spaces, ignore_errors=True)
    (args.out / "results.json").write_text(json.dumps({"failures": failures}, indent=2), encoding="utf-8")
    print(f"\n{'FAILED ' + str(len(failures)) if failures else 'every terminal showed its shell'}", flush=True)
    return 1 if failures else 0
if __name__ == "__main__":
    sys.exit(main())
