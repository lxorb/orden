from __future__ import annotations
import argparse
import contextlib
import json
import os
import pathlib
import signal
import sys
from fresh_app import emptied, reports_of
from native_app import Driven, at_prompt, gone, quit_as_a_person, run, shells_ended, waited
WINDOWS = sys.platform == "win32"
WORDS = "words typed just before the quit"
LEFT = "words an earlier version left at a hidden name"
SPACE = "Quitting"
KEY = "quit-drive"
HIDDEN, SHOWN = ".orden-moving-1abc-", "Shown again.md"
COMMAND = "import os, pathlib, time\npathlib.Path(__file__).with_name('pid').write_text(str(os.getpid()))\ntime.sleep(7200)\n"
SHELL = f"return (await orden.invoke('terminal_sessions')).find((one) => one.key === {json.dumps(KEY)})?.shell ?? null"
def started(app: Driven, reports: pathlib.Path) -> str:
    app.start()
    root = app.space(SPACE)
    if not (reports / "running.json").is_file():
        raise SystemExit(f"the running app has no running.json in {reports}, so its going cannot be seen")
    return root
def quits(app: Driven, reports: pathlib.Path) -> None:
    if why := quit_as_a_person(app.process):
        raise SystemExit(why)
    if left := sorted(one.name for one in reports.iterdir()):
        app.wrong.append(f"the app ended but left {left} in its crash report folder, as if it had not quit well")
def busy_terminal(app: Driven) -> list[int]:
    shell = "powershell" if WINDOWS else os.environ.get("SHELL") or "/bin/bash"
    (app.cwd / "command.py").write_text(COMMAND, encoding="utf-8")
    line = f'{"& " if WINDOWS else ""}"{sys.executable}" "{app.cwd / "command.py"}"\r'
    spec = json.dumps(json.dumps({"shell": shell, "folder": str(app.cwd), "key": KEY}))
    app.eval(f"orden.workspace.openUnsaved('terminal', {spec}, {json.dumps(KEY)}); return true")
    if at_prompt(app.eval) is None:
        raise SystemExit(f"no {shell} terminal came to its prompt")
    typed = f"new InputEvent('input', {{ data: {json.dumps(line)}, inputType: 'insertText', bubbles: true }})"
    app.eval(f"document.querySelector('.xterm-helper-textarea').dispatchEvent({typed}); return true")
    command = waited(lambda: ((app.cwd / "pid").is_file() and (app.cwd / "pid").read_text()) or None)
    held = app.eval(SHELL)
    if not command or not isinstance(held, int):
        raise SystemExit(f"the terminal runs no command: shell {held}, command {command!r}")
    return [held, int(command)]
def typed(app: Driven, root: str) -> None:
    app.eval(f"await orden.workspace.createNote({json.dumps(root)}, 'Quit.md'); return true", 30)
    field = "const field = document.querySelector('.cm-content[contenteditable=true]'); if (!field) return null; field.focus();"
    if app.until(f"{field} return document.execCommand('insertText', false, {json.dumps(WORDS)}) || null", 30) is not True:
        raise SystemExit("the words could not be typed into a new note")
def on_disk(root: str) -> bool:
    for one in pathlib.Path(root).rglob("*.md"):
        with contextlib.suppress(FileNotFoundError):
            if one.is_file() and WORDS in one.read_text(encoding="utf-8"):
                return True
    return False
def shown_again(app: Driven, root: str) -> None:
    read = f"return await orden.invoke('read_note', {{ path: {json.dumps(os.path.join(root, SHOWN))} }}).catch(() => null)"
    if (said := app.until(read, 30)) != LEFT:
        app.wrong.append(f"a note an earlier version left at a hidden name was not shown again: {said!r}")
def reaped(ran: list[int]) -> None:
    for one in ran:
        if not gone(one):
            os.kill(one, signal.SIGTERM if WINDOWS else signal.SIGKILL)
def walk(app: Driven, args: argparse.Namespace) -> None:
    app.cwd = app.folder("quit")
    reports = reports_of(args.identifier)
    emptied(reports)
    space = pathlib.Path(app.env["ORDEN_SPACES_DIR"]) / SPACE
    space.mkdir()
    (space / (HIDDEN + SHOWN)).write_text(LEFT, encoding="utf-8")
    root = started(app, reports)
    ran = busy_terminal(app)
    app.ends.append(lambda: reaped(ran))
    typed(app, root)
    before = on_disk(root)
    quits(app, reports)
    if not on_disk(root):
        app.wrong.append("the words typed just before the quit are in no file of the space after it")
    print(f"the words were {'already' if before else 'not yet'} in the file when the quit was asked for", flush=True)
    if lost := [one for one in ran if gone(one)]:
        app.wrong.append(f"a kept terminal did not outlive the quit: of shell and command {ran}, {lost} ended")
    started(app, reports)
    shown_again(app, root)
    if (again := app.eval(SHELL)) != ran[0]:
        app.wrong.append(f"started again, the app does not find the terminal's shell {ran[0]}: {again}")
    if left := shells_ended(app.eval):
        app.wrong.append(f"the terminal sessions {left} did not end when asked")
    if not waited(lambda: all(gone(one) for one in ran), 20):
        app.wrong.append(f"of shell and command {ran} not all ended with their terminal")
    quits(app, reports)
if __name__ == "__main__":
    run(walk)
