"""Does every terminal Orden opens show its shell? Linux, macOS and Windows.

#2129. Each round:

1. a terminal opened right after a reload sits at its prompt;
2. a shell started at the size of its tab for a page that never read a word of it, as when the page
   reloads while the shell starts, sits at its prompt once a terminal takes it up;
3. terminals opened one right after another each sit at their prompt.

Then, in the first shell, a command counts on in a terminal while Orden is quit as a person quits it,
and again while Orden and every process under it are ended by force (lxorb/orden-issues#2326):

4. the count goes on while Orden is closed, and Orden opened again shows it going on in the same shell.

    python scripts/terminal-start-drive.py --exe <probe orden> --identifier <probe id> --out <folder> [--rounds N] [--shell powershell|cmd|zsh|<path>|every]

--shell every drives each shell the app offers, but terminal multiplexers such as tmux.

With --setup, on Windows, --exe is the installed program and only the counting is driven: the count goes
on in the same shell while that setup updates the app it runs from, and an uninstall ends the shell and
takes away the programs that held it (lxorb/orden-issues#2152).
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
from collections.abc import Callable
from typing import Any

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fresh_app import ended, fresh, places  # noqa: E402
from native_app import SHELL_ROWS, App, at_prompt, config_of, endpoint, quit_as_a_person, shells_ended, waited  # noqa: E402

WINDOWS = sys.platform == "win32"
SHELLS = {"posix": os.environ.get("SHELL") or "/bin/bash", "powershell": "powershell", "cmd": "cmd"}
AT_ONCE = 6
MULTIPLEXERS = {"tmux", "screen", "byobu", "zellij"}
COUNTS = """import itertools, sys, time
for at in itertools.count(1):
    print(at, flush=True)
    with open(sys.argv[1], 'ab') as count:
        count.write(b'.')
    time.sleep(0.25)
"""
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
    if not shown:
        there = app.eval("const ws = orden.workspace; return [ws.activeTabId, ws.tabs.map((one) => [one.id, one.kind, one.name])]")
        print(f"     the tab {tab} is not the one shown: {json.dumps(there)}", flush=True)
        return None
    return at_prompt(app.eval, 30)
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
    check(prompted(app, tab) is not None, f"{lap}.1 {shell}: a terminal opened right after a reload sits at its prompt ({rows(app)})")
def listed(app: App, key: str) -> dict[str, Any]:
    said = app.eval(
        f"return (await orden.invoke('terminal_sessions')).find((held) => held.key === {json.dumps(key)}) ?? null"
    )
    if not isinstance(said, dict):
        raise SystemExit(f"no session for the terminal {key}: {said}")
    return said
def unread(app: App, shell: str, folder: pathlib.Path, lap: int) -> None:
    key = f"start-unread-{lap}"
    size = listed(app, f"start-reload-{lap}")
    started = app.eval(
        "const heard = window.__TAURI_INTERNALS__.transformCallback(() => {});"
        f" await orden.invoke('pty_spawn', {{ id: {json.dumps(key)}, shell: {json.dumps(shell)}, folder: {json.dumps(str(folder))},"
        f" cols: {size['cols']}, rows: {size['rows']}, key: {json.dumps(key)}, output: '__CHANNEL__:' + heard }});"
        " return true"
    )
    if started is not True:
        raise SystemExit(f"no shell {key} started: {started}")
    time.sleep(2.5)
    app.eval(f"await orden.invoke('pty_detach', {{ id: {json.dumps(key)} }}); return true")
    time.sleep(0.5)
    tab = opened(app, shell, folder, key)
    check(prompted(app, tab) is not None, f"{lap}.2 {shell}: a shell no page read sits at its prompt once a terminal takes it up ({rows(app)})")
def at_once(app: App, shell: str, folder: pathlib.Path, lap: int) -> None:
    tabs = []
    for one in range(AT_ONCE):
        tabs.append(opened(app, shell, folder, f"start-once-{lap}-{one}"))
        time.sleep(0.2)
    for one, tab in enumerate(tabs):
        check(prompted(app, tab) is not None, f"{lap}.3 {shell}: terminal {one + 1} of {AT_ONCE} opened one after another sits at its prompt ({rows(app)})")
def last_count(app: App) -> int | None:
    said = app.eval(SHELL_ROWS)
    if not isinstance(said, list) or any(str(one).startswith("Restored ") for one in said):
        return None
    counts = [int(one) for one in said if isinstance(one, str) and one.strip().isdigit()]
    return counts[-1] if counts else None
def counting(app: App, shell: str, folder: pathlib.Path, how: str) -> Callable[[], int]:
    key, written = f"kept-{how}", folder / f"{how}.txt"
    written.touch()
    counted = lambda: written.stat().st_size
    counter = folder / "counts.py"
    counter.write_text(COUNTS, encoding="utf-8")
    tab = opened(app, shell, folder, key)
    if prompted(app, tab) is None:
        raise SystemExit(f"4. {how}: the terminal never sat at its prompt ({rows(app)})")
    line = f"{sys.executable} {counter} {written}\r"
    app.eval(f"await orden.invoke('pty_write', {{ id: {json.dumps(f'{tab}-1')}, data: {json.dumps(line)}, binary: false }}); return true")
    if not waited(lambda: counted() > 3):
        raise SystemExit(f"4. {how}: no command counts in the terminal ({rows(app)})")
    return counted
def over_a_while(counted: Callable[[], int]) -> tuple[int, int]:
    at = counted()
    time.sleep(3)
    return at, counted()
def updated(setup: pathlib.Path, process: subprocess.Popen[bytes]) -> None:
    update = subprocess.Popen([str(setup), "/P", "/UPDATE"])
    ended(process)
    code = update.wait(240)
    check(code == 0, f"4. update: the setup finishes with 0 ({code})")
def uninstalled(exe: pathlib.Path, holders: pathlib.Path, counted: Callable[[], int], process: subprocess.Popen[bytes]) -> None:
    there = [one.name for one in holders.glob("*.exe")]
    check(len(there) == 1, f"5. one program holds the terminals ({there})")
    ended(process)
    subprocess.run([str(exe.parent / "uninstall.exe"), "/S"], check=True)
    check(bool(waited(lambda: not exe.exists() and not holders.exists(), 120)), "5. uninstalled, the app and the programs that held its terminals are gone")
    at, later = over_a_while(counted)
    check(later == at, f"5. uninstalled, no shell runs on ({at}, then {later})")
def kept(launch: Callable[[], App], running: list[subprocess.Popen[bytes]], shell: str, folder: pathlib.Path, how: str, setup: pathlib.Path | None = None) -> None:
    app = launch()
    key = f"kept-{how}"
    counted = counting(app, shell, folder, how)
    before = listed(app, key)["shell"]
    app.eval("await orden.workspace.writesSettled?.(); return true")
    time.sleep(1)
    process = running.pop()
    if setup is not None:
        updated(setup, process)
    if how == "quit":
        why = quit_as_a_person(process)
        check(why is None, f"4. {how}: the app ends ({why})")
    ended(process)
    at, later = over_a_while(counted)
    check(later > at, f"4. {how}: the count goes on while the app is closed ({at}, then {later})")
    app = launch()
    again = app.until(
        "const ws = orden.workspace; const tab = ws.tabs.find((one) => one.kind === 'terminal' && JSON.parse(one.doc || '{}').key === "
        + json.dumps(key)
        + "); if (!tab) return null; ws.activeTabId = tab.id; return true",
        30,
    )
    check(again is True, f"4. {how}: the tab is back")
    going = waited(lambda: (last_count(app) or 0) > later)
    check(bool(going), f"4. {how}: the terminal shows the count going on ({rows(app)})")
    after = listed(app, key)["shell"]
    check(before == after, f"4. {how}: it is the same shell ({before}, then {after})")
    closed(app)
    ended(running.pop(), gentle=True)
def program(shell: str) -> str:
    name = pathlib.PureWindowsPath(shell).name if WINDOWS else pathlib.PurePosixPath(shell).name
    return name.lower().removesuffix(".exe")
def offered(app: App) -> list[str]:
    said = app.eval("return (await orden.invoke('terminal_shells')).map((one) => one.id)")
    if not isinstance(said, list) or not said:
        raise SystemExit(f"the app offers no shells: {said}")
    return [one for one in said if isinstance(one, str)]
def chosen(app: App, asked: str) -> list[str]:
    ids = offered(app)
    print(f"the app offers {json.dumps(ids)}", flush=True)
    if asked == "every":
        return [one for one in ids if program(one) not in MULTIPLEXERS]
    if asked in SHELLS:
        return [SHELLS[asked]]
    named = [one for one in ids if one == asked] or [one for one in ids if program(one) == program(asked)]
    if not named:
        raise SystemExit(f"the app offers no shell {asked}")
    return named[:1]
def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--shell", default="powershell" if WINDOWS else "posix")
    parser.add_argument("--setup", type=pathlib.Path)
    args = parser.parse_args()
    real = args.setup is not None and os.environ.get("GITHUB_ACTIONS") == "true"
    if "probe" not in args.identifier and not real:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    config = config_of(args.identifier)
    fresh(config, real=real)
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-start-spaces-"))
    folder = pathlib.Path(tempfile.mkdtemp(prefix="orden-start-"))
    log = open(args.out / "app.log", "wb")
    running: list[subprocess.Popen[bytes]] = []
    app: App | None = None
    def launch() -> App:
        nonlocal app
        secret = secrets.token_hex(32)
        (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
        process = subprocess.Popen(
            [str(args.exe)],
            env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)},
            cwd=str(args.exe.parent),
            stdout=log,
            stderr=subprocess.STDOUT,
        )
        running.append(process)
        app = endpoint(config, process.pid, secret, 30)
        if not app.until("return !!orden.workspace?.activeSpace", 90):
            raise SystemExit("the app never opened a space")
        return app
    try:
        app = launch()
        left = shells_ended(app.eval)
        if left:
            raise SystemExit(f"the shells {left} left by an earlier drive did not end")
        shells = chosen(app, args.shell)
        for one, shell in enumerate(shells if args.setup is None else []):
            print(f"\n{shell}", flush=True)
            for lap in range(one * args.rounds + 1, (one + 1) * args.rounds + 1):
                after_reload(app, shell, folder, lap)
                unread(app, shell, folder, lap)
                at_once(app, shell, folder, lap)
                closed(app)
        ended(running.pop(), gentle=True)
        for how in ("quit", "forced") if args.setup is None else ("update",):
            kept(launch, running, shells[0], folder, how, args.setup)
        if args.setup is not None:
            counted = counting(launch(), shells[0], folder, "uninstall")
            uninstalled(args.exe, places(args.identifier)["local data"] / "holder", counted, running.pop())
    finally:
        for process in running:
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
