from __future__ import annotations
import argparse
import json
import os
import pathlib
import subprocess
import sys
import time
from collections.abc import Callable
from typing import Any
from fresh_app import ended, places
from native_app import SHELL_ROWS, App, Driven, Hand, at_prompt, box, keyed, middle, quit_as_a_person, run, shells_ended, to_screen, waited

WINDOWS = sys.platform == "win32"
SHELLS = {"posix": os.environ.get("SHELL") or "/bin/bash", "powershell": "powershell", "cmd": "cmd"}
AT_ONCE = 6
COLD = 120
ACCOUNT = {
    "accounts": [{"id": "probe", "kind": "compatible", "name": "Probe", "baseUrl": "http://127.0.0.1:9", "model": "probe"}],
    "active": {"probe": "probe"},
    "defaultVendor": "probe",
    "uses": {},
}
FIELD = b"""<!doctype html><title>field</title><style>textarea { position: fixed; inset: 0; width: 100%; height: 100% }</style>
<textarea onfocus="say('focused')" oninput="say('typed')"></textarea>
<script>const say = (kind) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind }) })</script>"""
ON = "const at = document.activeElement; const field = document.querySelector('.quick textarea');"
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
    sat = at_prompt(app.eval, COLD)
    if sat is None:
        said = app.eval("return await orden.invoke('terminal_sessions')")
        print(f"     the shells and when each last printed: {json.dumps(said)}", flush=True)
    return sat
def rows(app: App) -> str:
    said = app.eval(SHELL_ROWS)
    return json.dumps([one for one in said if isinstance(one, str) and one.strip()] if isinstance(said, list) else said)
def closed(app: App) -> None:
    app.eval("const ws = orden.workspace; for (const tab of ws.tabs.filter((one) => one.kind === 'terminal')) ws.close(tab.id, false); return true")
    left = shells_ended(app.eval)
    check(not left, f"the round's shells end ({left})")
def after_reload(app: Driven, shell: str, folder: pathlib.Path, lap: int) -> None:
    app.reload()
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
def asked_over(app: Driven, shell: str, folder: pathlib.Path) -> None:
    app.eval(
        "const { stamp } = await orden.invoke('ai_accounts_read');"
        f" await orden.invoke('ai_accounts_write', {{ text: {json.dumps(json.dumps(ACCOUNT))}, stamp }}); return true"
    )
    site = app.site(FIELD)
    keyed(app.process.pid, app)
    hand, twice = Hand(), "Meta_L" if sys.platform == "darwin" else "Control_L"
    def asks(what: str, place: dict[str, float], clicked: Callable[[], object], returned: Callable[[], object]) -> None:
        hand.click(*to_screen(app)(*middle(place)))
        check(bool(clicked()), f"{what} has the keyboard once it is clicked")
        for lap in ("first", "second"):
            hand.tap(twice)
            hand.tap(twice)
            app.until(f"{ON} return field !== null || null", 15)
            hand.tap("q")
            heard = app.until(f"{ON} return (field?.value === 'q' && at === field) || null", 5)
            said = app.eval(f"{ON} return [field?.value, at?.className]")
            check(bool(heard), f"{twice} twice over {what}, the {lap} time, opens the question with the caret in it ({said})")
            hand.tap("Escape")
            app.until(f"{ON} return field === null || null", 5)
            check(bool(returned()), f"{what} has the keyboard once the {lap} question is closed")
    def page_hears() -> bool:
        since = len(site.said)
        hand.tap("z")
        return site.heard("typed", since)
    prompted(app, opened(app, shell, folder, "start-asked"))
    shown = app.eval(
        "const box = [...document.querySelectorAll('.xterm')].find((one) => one.offsetParent !== null).getBoundingClientRect();"
        " return { x: box.x, y: box.y, width: box.width, height: box.height }"
    )
    def terminal_has() -> object:
        return app.until(f"{ON} return at?.matches('.xterm-helper-textarea') || null", 5)
    asks("a terminal", shown, terminal_has, terminal_has)
    page = app.opened(site.url)
    asks("a page", box(app, page), lambda: site.heard("focused"), page_hears)
    app.eval(f"orden.workspace.close({json.dumps(page)}, false); return true")
    closed(app)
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
def updated(app: Driven, setup: pathlib.Path) -> None:
    update = subprocess.Popen([str(setup), "/P", "/UPDATE"])
    ended(app.process)
    code = update.wait(240)
    check(code == 0, f"4. update: the setup finishes with 0 ({code})")
def uninstalled(app: Driven, holders: pathlib.Path, counted: Callable[[], int]) -> None:
    there = [one.name for one in holders.glob("*.exe")]
    check(len(there) == 1, f"5. one program holds the terminals ({there})")
    ended(app.process)
    subprocess.run([str(app.exe.parent / "uninstall.exe"), "/S"], check=True)
    check(bool(waited(lambda: not app.exe.exists() and not holders.exists(), 120)), "5. uninstalled, the app and the programs that held its terminals are gone")
    at, later = over_a_while(counted)
    check(later == at, f"5. uninstalled, no shell runs on ({at}, then {later})")
def kept(app: Driven, shell: str, folder: pathlib.Path, how: str, setup: pathlib.Path | None = None) -> None:
    app.start()
    key, counted = f"kept-{how}", counting(app, shell, folder, how)
    before = listed(app, key)["shell"]
    app.eval("await orden.workspace.writesSettled?.(); return true")
    time.sleep(1)
    if setup is not None:
        updated(app, setup)
    if how == "quit":
        why = quit_as_a_person(app.process)
        check(why is None, f"4. {how}: the app ends ({why})")
    ended(app.process)
    at, later = over_a_while(counted)
    check(later > at, f"4. {how}: the count goes on while the app is closed ({at}, then {later})")
    app.start()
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
    ended(app.process, gentle=True)
def made_space(app: App) -> tuple[str, pathlib.Path]:
    said = app.eval("const made = await orden.workspace.addSpace('Held'); return [made.id, await orden.working(made.root)]", 60)
    if not isinstance(said, list) or not isinstance(said[1], str):
        raise SystemExit(f"6. no space with a working folder was made: {said}")
    return said[0], pathlib.Path(said[1])
def at_home(app: App) -> None:
    app.eval("orden.workspace.newTab(); return true")
    app.until("return document.querySelector('[data-new-here]') !== null || null")
    app.eval(
        "const wheel = document.querySelector('[data-new-here]'); wheel.focus();"
        " wheel.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR', bubbles: true, cancelable: true })); return true"
    )
    front = "const ws = orden.workspace; const tab = ws.tabs.find((one) => one.id === ws.activeTabId && one.kind === 'terminal');"
    tab = app.until(f"{front} return tab?.id ?? null")
    sat = isinstance(tab, str) and prompted(app, tab) is not None
    said = app.until(f"{front} return JSON.parse(tab?.doc || '{{}}').folder ?? null")
    there = isinstance(said, str) and pathlib.Path(said).resolve() == pathlib.Path.home().resolve()
    check(sat and there, f"6. a new terminal starts at home with a space in front ({said}, {rows(app)})")
def held_space(app: Driven, shell: str) -> None:
    app.start()
    space, was = made_space(app)
    at_home(app)
    (was / "Old.md").write_text("old", encoding="utf-8")
    tab = opened(app, shell, was, "start-held")
    check(prompted(app, tab) is not None, f"6. {shell}: a terminal sits in the space's folder ({rows(app)})")
    gone = app.eval(f"return await orden.workspace.deleteSpace({json.dumps(space)})", 60)
    check(gone is True, f"6. the space is deleted with the terminal in its folder ({gone})")
    now = made_space(app)[1]
    there = sorted(one.name for one in now.iterdir())
    check(not there, f"6. a new space of its name starts with an empty folder ({now}: {there})")
    closed(app)
    ended(app.process, gentle=True)
    app.start()
    check(bool(waited(lambda: not was.exists(), 90)), f"6. started again, the deleted space's folder is gone ({was})")
    ended(app.process, gentle=True)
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
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--shell", default="powershell" if WINDOWS else "posix")
    parser.add_argument("--setup", type=pathlib.Path)
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    folder = app.folder("start")
    app.output = open(args.out / "app.log", "wb")
    app.start()
    if left := shells_ended(app.eval):
        raise SystemExit(f"the shells {left} left by an earlier drive did not end")
    shells = chosen(app, args.shell)
    for one, shell in enumerate(shells if args.setup is None else []):
        print(f"\n{shell}", flush=True)
        for lap in range(one * args.rounds + 1, (one + 1) * args.rounds + 1):
            after_reload(app, shell, folder, lap)
            unread(app, shell, folder, lap)
            at_once(app, shell, folder, lap)
            closed(app)
    if args.setup is None:
        asked_over(app, shells[0], folder)
    ended(app.process, gentle=True)
    for how in ("quit", "forced") if args.setup is None else ("update",):
        kept(app, shells[0], folder, how, args.setup)
    if args.setup is None:
        held_space(app, shells[0])
    else:
        app.start()
        uninstalled(app, places(args.identifier)["local data"] / "holder", counting(app, shells[0], folder, "uninstall"))
    app.wrong += failures
    print(f"\n{f'FAILED {len(failures)}' if failures else 'every terminal showed its shell'}", flush=True)
if __name__ == "__main__":
    run(walk, asked, lambda args: args.setup is not None)
