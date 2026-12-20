"""Does every terminal Orden opens show its shell? Linux, macOS and Windows.

#2129. Each round:

1. a terminal opened right after a reload sits at its prompt;
2. a shell started at the size of its tab for a page that never read a word of it, as when the page
   reloads while the shell starts, sits at its prompt once a terminal takes it up;
3. terminals opened one right after another each sit at their prompt.

Then, for each shell, #2326: a kept terminal runs a program that prints a line every half second,
and Orden is restarted --restarts times, quit as a person quits it and ended by force in turn (on
Windows also with its process tree, as taskkill /T and Task Manager end it). Each time the tab
comes back to the same shell: the holder lists the same shell process, the program's output goes
on in the tab, and no history is restored in its place.

    python scripts/terminal-start-drive.py --exe <probe orden> --identifier <probe id> --out <folder> [--rounds N] [--restarts N] [--shell powershell|cmd|zsh|<path>|every]

--shell every drives each shell the app offers, but terminal multiplexers such as tmux.
"""
from __future__ import annotations
import argparse
import json
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fresh_app import ended, fresh  # noqa: E402
from native_app import SHELL_ROWS, App, at_prompt, config_of, endpoint, quit_as_a_person, shells_ended  # noqa: E402

WINDOWS = sys.platform == "win32"
ENDS = ("quit", "killed", "tree") if WINDOWS else ("quit", "killed")
TICK = (
    "import os, pathlib, sys, time\n"
    "out = pathlib.Path(sys.argv[1])\n"
    "n = 0\n"
    "while True:\n"
    "    n += 1\n"
    "    print(f'tick-{n}', flush=True)\n"
    "    out.with_suffix('.part').write_text(f'{os.getpid()} {n}')\n"
    "    os.replace(out.with_suffix('.part'), out)\n"
    "    time.sleep(0.5)\n"
)
SHELLS = {"posix": os.environ.get("SHELL") or "/bin/bash", "powershell": "powershell", "cmd": "cmd"}
AT_ONCE = 6
MULTIPLEXERS = {"tmux", "screen", "byobu", "zellij"}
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
    check(prompted(app, tab) is not None, f"{lap}.1 {shell}: a terminal opened right after a reload sits at its prompt ({rows(app)})")
def tab_size(app: App, key: str) -> dict[str, int]:
    said = app.eval(
        f"const one = (await orden.invoke('terminal_sessions')).find((held) => held.key === {json.dumps(key)});"
        " return one ? { cols: one.cols, rows: one.rows } : null"
    )
    if not isinstance(said, dict):
        raise SystemExit(f"no size for the terminal {key}: {said}")
    return said
def unread(app: App, shell: str, folder: pathlib.Path, lap: int) -> None:
    key = f"start-unread-{lap}"
    size = tab_size(app, f"start-reload-{lap}")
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
class Run:
    def __init__(self, exe: pathlib.Path, config: pathlib.Path, spaces: pathlib.Path, log: Any) -> None:
        self.exe, self.config, self.spaces, self.log = exe, config, spaces, log
        self.running: list[subprocess.Popen[bytes]] = []
        self.app = self.launch()
    def launch(self) -> App:
        secret = secrets.token_hex(32)
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
        process = subprocess.Popen(
            [str(self.exe)],
            env={**os.environ, "ORDEN_SPACES_DIR": str(self.spaces)},
            cwd=str(self.exe.parent),
            stdout=self.log,
            stderr=subprocess.STDOUT,
        )
        self.running.append(process)
        app = endpoint(self.config, process.pid, secret, 30)
        if not app.until("return !!orden.workspace?.activeSpace", 90):
            raise SystemExit("the app never opened a space")
        return app
    def restart(self, how: str) -> None:
        process = self.running.pop()
        if how == "quit":
            told = quit_as_a_person(process)
            check(told is None, f"the app quits as a person quits it ({told or 'it did'})")
        elif how == "killed" and WINDOWS:
            subprocess.run(["taskkill", "/F", "/PID", str(process.pid)], capture_output=True, check=False)
            process.wait(20)
        ended(process)
        time.sleep(3)
        self.app = self.launch()
    def ended(self) -> None:
        if self.running and self.running[-1].poll() is None:
            shells_ended(self.app.eval, 5)
        for process in self.running:
            ended(process, gentle=True)
def typed(app: App, words: str) -> None:
    app.eval(
        "const field = [...document.querySelectorAll('.xterm-helper-textarea')].find((one) => one.closest('.xterm')?.offsetParent !== null);"
        " if (!field) return false;"
        f" field.dispatchEvent(new InputEvent('input', {{ data: {json.dumps(words)}, inputType: 'insertText', bubbles: true }}));"
        " return true"
    )
def ticked(path: pathlib.Path) -> int:
    try:
        return int(path.read_text(encoding="utf-8").split()[1])
    except (OSError, ValueError, IndexError):
        return 0
def shown(app: App) -> list[str]:
    said = app.eval(SHELL_ROWS)
    return [one for one in said if isinstance(one, str)] if isinstance(said, list) else []
def shown_tick(app: App) -> int:
    return max((int(found) for row in shown(app) for found in re.findall(r"tick-(\d+)", row)), default=0)
def held_shell(app: App, key: str) -> int | None:
    said = app.eval(f"const one = (await orden.invoke('terminal_sessions')).find((held) => held.key === {json.dumps(key)}); return one?.shell ?? null")
    return said if isinstance(said, int) else None
def ticking(app: App, key: str, tick: pathlib.Path, marks: pathlib.Path) -> int | None:
    typed(app, f"{sys.executable} {tick} {marks}\r")
    began = ticked(marks)
    if not until(lambda: ticked(marks) >= began + 2, 20):
        return None
    return held_shell(app, key)
def until(ask: Any, seconds: float) -> Any:
    stop = time.monotonic() + seconds
    got = ask()
    while not got and time.monotonic() < stop:
        time.sleep(0.25)
        got = ask()
    return got
def kept(run: Run, shell: str, folder: pathlib.Path, lap: int, restarts: int, tally: dict[str, list[int]]) -> None:
    key = f"start-kept-{lap}"
    tick = folder / f"{key}.py"
    marks = folder / f"{key}.tick"
    tick.write_text(TICK, encoding="utf-8")
    tab = opened(run.app, shell, folder, key)
    if not check(prompted(run.app, tab) is not None, f"{lap}.4 {shell}: the kept terminal sits at its prompt ({rows(run.app)})"):
        return
    was = ticking(run.app, key, tick, marks)
    if not check(was is not None, f"{lap}.4 {shell}: a program runs in the kept terminal, its shell {was} ({rows(run.app)})"):
        return
    for one in range(restarts):
        how = ENDS[one % len(ENDS)]
        run.app.eval("await orden.workspace.writesSettled?.(); return true")
        run.restart(how)
        app = run.app
        found = app.until(
            "const ws = orden.workspace; const tab = ws.tabs.find((one) => one.kind === 'terminal' && JSON.parse(one.doc || '{}').key === "
            + json.dumps(key)
            + "); if (tab) ws.activeTabId = tab.id; return tab ? [...document.querySelectorAll('.xterm')].some((one) => one.offsetParent !== null) || null : null",
            30,
        )
        now = ticked(marks)
        went_on = until(lambda: shown_tick(app) >= now + 2, 20)
        again = held_shell(app, key)
        restored = any(row.lstrip().startswith("Restored ") for row in shown(app))
        same = bool(found) and again == was and bool(went_on) and not restored
        tally.setdefault(how, [0, 0])[1] += 1
        if again != was:
            tally[how][0] += 1
        check(
            same,
            f"{lap}.4.{one + 1} {shell}: {how}, Orden comes back to the same shell (shell {again}, was {was};"
            f" the tab shows tick-{shown_tick(app)}, the program wrote {ticked(marks)}; {'history restored' if restored else 'no history restored'})",
        )
        if again != was:
            was = ticking(app, key, tick, marks)
            if was is None:
                check(False, f"{lap}.4.{one + 1} {shell}: the program runs again in the new shell ({rows(app)})")
                return
def program(shell: str) -> str:
    name =pathlib.PureWindowsPath(shell).name if WINDOWS else pathlib.PurePosixPath(shell).name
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
    parser.add_argument("--restarts", type=int, default=2 * len(ENDS))
    parser.add_argument("--shell", default="powershell" if WINDOWS else "posix")
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    config = config_of(args.identifier)
    fresh(config)
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-start-spaces-"))
    folder = pathlib.Path(tempfile.mkdtemp(prefix="orden-start-"))
    log = open(args.out / "app.log", "wb")
    run: Run | None = None
    tally: dict[str, list[int]] = {}
    try:
        run = Run(args.exe, config, spaces, log)
        left = shells_ended(run.app.eval)
        if left:
            raise SystemExit(f"the shells {left} left by an earlier drive did not end")
        for one, shell in enumerate(chosen(run.app, args.shell)):
            print(f"\n{shell}", flush=True)
            last = (one + 1) * args.rounds
            for lap in range(one * args.rounds + 1, last + 1):
                after_reload(run.app, shell, folder, lap)
                unread(run.app, shell, folder, lap)
                at_once(run.app, shell, folder, lap)
                closed(run.app)
            kept(run, shell, folder, last, args.restarts, tally)
            closed(run.app)
    finally:
        if run is not None:
            run.ended()
        log.close()
        shutil.rmtree(folder, ignore_errors=True)
        shutil.rmtree(spaces, ignore_errors=True)
    print("\nnew shells after a restart: " + (", ".join(f"{how} {new} of {made}" for how, (new, made) in tally.items()) or "no restart was made"), flush=True)
    (args.out / "results.json").write_text(json.dumps({"failures": failures, "new_shells": tally}, indent=2), encoding="utf-8")
    print(f"\n{'FAILED ' + str(len(failures)) if failures else 'every terminal showed its shell'}", flush=True)
    return 1 if failures else 0
if __name__ == "__main__":
    sys.exit(main())
