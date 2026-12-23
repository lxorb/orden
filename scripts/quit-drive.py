from __future__ import annotations
import argparse
import contextlib
import json
import os
import pathlib
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
from fresh_app import emptied, ended, fresh, reports_of
from native_app import App, at_prompt, config_of, endpoint, gone, quit_as_a_person, shells_ended, waited
WINDOWS = sys.platform == "win32"
WORDS = "words typed just before the quit"
KEY = "quit-drive"
COMMAND = "import os, pathlib, time\npathlib.Path(__file__).with_name('pid').write_text(str(os.getpid()))\ntime.sleep(7200)\n"
READY = "const ws = orden.workspace, root = ws.activeSpace?.root; return root && ws.tree && ws.tree.path === root ? root : null"
SHELL = f"return (await orden.invoke('terminal_sessions')).find((one) => one.key === {json.dumps(KEY)})?.shell ?? null"
class Quit:
    def __init__(self, exe: pathlib.Path, identifier: str) -> None:
        self.exe, self.config, self.reports = exe, config_of(identifier), reports_of(identifier)
        self.scratch = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-"))
        self.process: subprocess.Popen[bytes] | None = None
        self.ran: list[int] = []
        self.wrong: list[str] = []
    def started(self) -> tuple[App, pathlib.Path]:
        secret = secrets.token_hex(32)
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
        spaces = self.scratch / "spaces"
        spaces.mkdir(exist_ok=True)
        self.process = subprocess.Popen([str(self.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)})
        app = endpoint(self.config, self.process.pid, secret, 8)
        app.eval("if (!orden.workspace.spaces.length) await orden.workspace.addSpace('Quitting'); return true", 60)
        root = app.until(READY, 60)
        if not isinstance(root, str):
            raise SystemExit(f"the app showed no space: {root}")
        if not (self.reports / "running.json").is_file():
            raise SystemExit(f"the running app has no running.json in {self.reports}, so its going cannot be seen")
        return app, pathlib.Path(root)
    def quit(self) -> None:
        assert self.process is not None
        if why := quit_as_a_person(self.process):
            raise SystemExit(why)
        if left := sorted(one.name for one in self.reports.iterdir()):
            self.wrong.append(f"the app ended but left {left} in its crash report folder, as if it had not quit well")
    def busy_terminal(self, app: App) -> None:
        shell = "powershell" if WINDOWS else os.environ.get("SHELL") or "/bin/bash"
        (self.scratch / "command.py").write_text(COMMAND, encoding="utf-8")
        line = f'{"& " if WINDOWS else ""}"{sys.executable}" "{self.scratch / "command.py"}"\r'
        spec = json.dumps(json.dumps({"shell": shell, "folder": str(self.scratch), "key": KEY}))
        app.eval(f"orden.workspace.openUnsaved('terminal', {spec}, {json.dumps(KEY)}); return true")
        if at_prompt(app.eval) is None:
            raise SystemExit(f"no {shell} terminal came to its prompt")
        typed = f"new InputEvent('input', {{ data: {json.dumps(line)}, inputType: 'insertText', bubbles: true }})"
        app.eval(f"document.querySelector('.xterm-helper-textarea').dispatchEvent({typed}); return true")
        command = waited(lambda: (self.scratch / "pid").is_file() and (self.scratch / "pid").read_text())
        held = app.eval(SHELL)
        if not command or not isinstance(held, int):
            raise SystemExit(f"the terminal runs no command: shell {held}, command {command!r}")
        self.ran = [held, int(command)]
    def typed(self, app: App, root: pathlib.Path) -> None:
        app.eval(f"await orden.workspace.createNote({json.dumps(str(root))}, 'Quit.md'); return true", 30)
        field = "const field = document.querySelector('.cm-content[contenteditable=true]'); if (!field) return null; field.focus();"
        if app.until(f"{field} return document.execCommand('insertText', false, {json.dumps(WORDS)}) || null", 30) is not True:
            raise SystemExit("the words could not be typed into a new note")
    def on_disk(self) -> bool:
        for one in (self.scratch / "spaces" / ".orden").rglob("*.md"):
            with contextlib.suppress(FileNotFoundError):
                if one.is_file() and WORDS in one.read_text(encoding="utf-8"):
                    return True
        return False
    def run(self) -> None:
        fresh(self.config)
        emptied(self.reports)
        app, root = self.started()
        self.busy_terminal(app)
        self.typed(app, root)
        before = self.on_disk()
        self.quit()
        if not self.on_disk():
            self.wrong.append("the words typed just before the quit are in no file of the space after it")
        print(f"the words were {'already' if before else 'not yet'} in the file when the quit was asked for", flush=True)
        if lost := [one for one in self.ran if gone(one)]:
            self.wrong.append(f"a kept terminal did not outlive the quit: of shell and command {self.ran}, {lost} ended")
        app, _ = self.started()
        if (again := app.eval(SHELL)) != self.ran[0]:
            self.wrong.append(f"started again, the app does not find the terminal's shell {self.ran[0]}: {again}")
        if left := shells_ended(app.eval):
            self.wrong.append(f"the terminal sessions {left} did not end when asked")
        if not waited(lambda: all(gone(one) for one in self.ran), 20):
            self.wrong.append(f"of shell and command {self.ran} not all ended with their terminal")
        self.quit()
    def close(self) -> None:
        if self.process is not None and self.process.poll() is None:
            ended(self.process)
        for one in self.ran:
            if not gone(one):
                os.kill(one, signal.SIGTERM if WINDOWS else signal.SIGKILL)
        shutil.rmtree(self.scratch, ignore_errors=True)
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    it = Quit(args.exe, args.identifier)
    try:
        it.run()
    except SystemExit as stop:
        it.wrong.append(str(stop))
    finally:
        it.close()
    for one in it.wrong:
        print(f"::error::{one}", flush=True)
    if not it.wrong:
        print("the app quit twice with 0 and left no report: the words are in the file, and the terminal outlived the quit and ended with its command when asked", flush=True)
    return 1 if it.wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
