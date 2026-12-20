from __future__ import annotations
import argparse
import importlib
import json
import os
import pathlib
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
from typing import Any, Callable
from fresh_app import ended, fresh
import native_app
from native_app import App, at_prompt, config_of, endpoint, gone, known, quit_as_a_person, shells_ended, waited
said = importlib.import_module("said-invariants")
TRAY = sys.platform in ("win32", "darwin")
PHASES = ("unsaved", "terminal", "twice", "tray")
READY = "const ws = orden.workspace, root = ws.activeSpace?.root; return root && ws.tree && ws.tree.path === root ? root : null"
class Known(Exception):
    pass
class Drive:
    def __init__(self, exe: pathlib.Path, identifier: str) -> None:
        self.exe, self.config = exe, config_of(identifier)
        self.reports = said.logs_of(identifier) / "crash-reports"
        self.spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-ask-spaces-"))
        self.process: subprocess.Popen[bytes] | None = None
        self.left: set[int] = set()
    def start(self, kept: bool = False, args: list[str] | None = None) -> tuple[App, str]:
        if not kept:
            fresh(self.config)
            shutil.rmtree(self.spaces, ignore_errors=True)
            self.spaces.mkdir(parents=True)
        shutil.rmtree(self.reports, ignore_errors=True)
        self.reports.mkdir(parents=True, exist_ok=True)
        secret = secrets.token_hex(32)
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
        self.process = subprocess.Popen([str(self.exe), *(args or [])], env={**os.environ, "ORDEN_SPACES_DIR": str(self.spaces)})
        app = endpoint(self.config, self.process.pid, secret, 20)
        app.eval("if (!orden.workspace.spaces.length) await orden.workspace.addSpace('Quitting'); return true", 60)
        root = app.until(READY, 60)
        if not isinstance(root, str):
            raise SystemExit(f"the app showed no space: {root}")
        if not (self.reports / "running.json").is_file():
            raise SystemExit("the running app wrote no running.json, so its going cannot be seen")
        return app, root
    def quit(self, phase: str) -> list[str]:
        assert self.process is not None
        why = quit_as_a_person(self.process, 60)
        if why and sys.platform == "linux" and self.process.poll() is None:
            ended(self.process)
            known(2327, f"{phase}: {why}; the close was not taken, the shape #2327 knows (a second close ends it); not closed again")
            raise Known(phase)
        return [f"{phase}: {why}"] if why else self.after(phase)
    def after(self, phase: str) -> list[str]:
        wrong = []
        if (self.reports / "running.json").exists():
            wrong.append(f"{phase}: the app ended but left its running.json marker behind, as if it had not quit")
        reports, others = said.kept(self.reports) if self.reports.is_dir() else ([], [])
        wrong += [f"{phase}: the app wrote a {one.get('kind')} report while it ran or quit: {said.plain(one.get('summary'))}" for one in reports]
        wrong += [f"{phase}: {name} in the crash report folder is neither a report nor the running marker" for name in others if name != "running.json"]
        return wrong
    def stop(self) -> None:
        if self.process is not None and self.process.poll() is None:
            ended(self.process)
        self.process = None
def asked_to_quit(pid: int) -> None:
    if sys.platform == "darwin":
        from AppKit import NSRunningApplication
        running = NSRunningApplication.runningApplicationWithProcessIdentifier_(pid)
        if running is not None:
            running.terminate()
    elif sys.platform == "win32":
        native_app._close_on_windows(pid)
    else:
        native_app._close_on_linux(pid)
def on_disk(app: App, path: str) -> Any:
    return app.eval(f"return await orden.invoke('read_note', {{ path: {json.dumps(path)} }})", 20)
def note(app: App, root: str, name: str) -> tuple[str, str]:
    words = f"Words not yet saved {secrets.token_hex(6)}"
    made = app.eval(f"await orden.workspace.createNote({json.dumps(root)}, {json.dumps(name)}); return orden.workspace.active?.path ?? null", 30)
    if not isinstance(made, str) or not made.endswith(name) or not isinstance(on_disk(app, made), str):
        raise SystemExit(f"no note {name} was made in {root}: {made}")
    field = "const field = document.querySelector('.cm-content[contenteditable=true]'); if (!field) return null; field.focus();"
    if app.until(f"{field} return document.execCommand('insertText', false, {json.dumps(words)}) || null", 30) is not True:
        raise SystemExit(f"the words could not be typed into {made}")
    return made, words
def unwritten(app: App, path: str, words: str, phase: str) -> None:
    if words in str(on_disk(app, path)):
        print(f"::warning::{phase}: the words were on disk before the quit, so this run does not show the quit writing them", flush=True)
    else:
        print(f"{phase}: the words are typed and not on disk yet", flush=True)
def read_back(it: Drive, path: str, words: str, phase: str) -> list[str]:
    app, _ = it.start(kept=True)
    kept = on_disk(app, path)
    if words not in str(kept):
        wrong = [f"{phase}: the words typed just before the quit are not on disk after it: {str(kept)[:200]!r}"]
    else:
        shown = f"const tab = orden.workspace.tabs.find((one) => one.path === {json.dumps(path)}); return tab?.doc?.includes({json.dumps(words)}) || null"
        app.eval(f"await orden.workspace.openEntry({json.dumps(path)}); return true", 30)
        wrong = [] if app.until(shown, 30) else [f"{phase}: started again, the app does not show the words it holds on disk"]
    wrong += it.quit(f"{phase}, started again")
    if not wrong:
        print(f"{phase}: the words are on disk and the app started again shows them", flush=True)
    return wrong
def unsaved(it: Drive) -> list[str]:
    app, root = it.start()
    path, words = note(app, root, "Quit unsaved.md")
    unwritten(app, path, words, "unsaved")
    return it.quit("unsaved") or read_back(it, path, words, "unsaved")
def twice(it: Drive) -> list[str]:
    app, root = it.start()
    path, words = note(app, root, "Quit twice.md")
    unwritten(app, path, words, "twice")
    assert it.process is not None
    asked_to_quit(it.process.pid)
    wrong = it.quit("twice")
    return wrong or read_back(it, path, words, "twice")
def children() -> dict[int, int]:
    if sys.platform == "win32":
        from probe_app import parents
        return parents()
    listed = subprocess.run(["ps", "-eo", "pid=,ppid="], capture_output=True, text=True, check=False).stdout
    return {int(one.split()[0]): int(one.split()[1]) for one in listed.splitlines() if len(one.split()) == 2}
def under(pid: int) -> set[int]:
    if sys.platform == "win32":
        from probe_app import family
        return family(pid) - {pid}
    from probe_app import descendants
    return descendants(pid, children(), lambda _: 0) - {pid}
def alive(pids: set[int]) -> set[int]:
    return {one for one in pids if not gone(one)}
SESSION = "return (await orden.invoke('terminal_sessions')).find((one) => one.key === @K@) ?? null"
def terminal(it: Drive) -> list[str]:
    app, root = it.start()
    key = f"quit-ask-{secrets.token_hex(4)}"
    shell, running = ("powershell", "ping -n 7200 127.0.0.1\r") if sys.platform == "win32" else (os.environ.get("SHELL") or "/bin/bash", "sleep 7200\r")
    tab = app.eval(
        f"const ws = orden.workspace; ws.openUnsaved('terminal', JSON.stringify({{ shell: {json.dumps(shell)}, folder: {json.dumps(root)}, key: {json.dumps(key)} }}), {json.dumps(key)}); return ws.activeTabId"
    )
    if not isinstance(tab, str) or at_prompt(app.eval, 60) is None:
        return [f"terminal: no {shell} terminal came to its prompt: {tab}"]
    held = app.eval(SESSION.replace("@K@", json.dumps(key)))
    pid = held.get("shell") if isinstance(held, dict) else None
    if not isinstance(pid, int):
        return [f"terminal: the app lists no session {key} with a shell: {held}"]
    it.left.add(pid)
    app.eval(f"document.querySelector('.xterm-helper-textarea').dispatchEvent(new InputEvent('input', {{ data: {json.dumps(running)}, inputType: 'insertText', bubbles: true }})); return true")
    busy = waited(lambda: under(pid) or None, 30)
    if not busy:
        return [f"terminal: the shell {pid} started no command from {running.strip()!r}"]
    it.left |= busy
    print(f"terminal: the shell {pid} runs {sorted(busy)}; quitting with no question asked, as Warn before quitting is gone (#1865)", flush=True)
    wrong = it.quit("terminal")
    if wrong:
        return wrong
    ran = {pid} | busy
    if (stayed := alive(ran)) != ran:
        return [f"terminal: a kept terminal's shell and its command did not outlive the quit (#2091): of {sorted(ran)} only {sorted(stayed)} run"]
    print(f"terminal: the shell {pid} and its command outlived the quit in their holder, as a kept terminal does (#2091)", flush=True)
    app, _ = it.start(kept=True)
    again = app.until(SESSION.replace("@K@", json.dumps(key)), 30)
    if not isinstance(again, dict) or again.get("shell") != pid:
        wrong.append(f"terminal: started again, the app does not find the session {key} of shell {pid}: {again}")
    if left := shells_ended(app.eval):
        wrong.append(f"terminal: the sessions {left} did not end when asked")
    waited(lambda: None if alive(ran) else True, 20)
    if still := alive(ran):
        wrong.append(f"terminal: the shell and its command {sorted(still)} ran on after their session was ended")
    wrong += it.quit("terminal, started again")
    if not wrong:
        print("terminal: started again the app found the same shell, ended it with its command, and quit with nothing left", flush=True)
    return wrong
def mac_app(pid: int) -> Any:
    from ApplicationServices import AXUIElementCreateApplication
    return AXUIElementCreateApplication(pid)
def mac_press(element: Any) -> bool:
    from ApplicationServices import AXUIElementPerformAction
    return AXUIElementPerformAction(element, "AXPress") == 0
def mac_close(pid: int) -> int:
    windows = native_app._ax(mac_app(pid), "AXWindows") or []
    return sum(1 for one in windows if (button := native_app._ax(one, "AXCloseButton")) is not None and mac_press(button))
def mac_tray_quit(pid: int) -> str | None:
    bar = native_app._ax(mac_app(pid), "AXExtrasMenuBar")
    item = next(iter(native_app._ax(bar, "AXChildren") or []), None) if bar is not None else None
    if item is None or not mac_press(item):
        return "the app shows no item in the menu bar to press"
    def entry() -> Any:
        return next((one for one in native_app._within(item) if native_app._ax(one, "AXRole") == "AXMenuItem" and native_app._ax(one, "AXTitle") == "Quit"), None)
    found = waited(entry, 10)
    return None if found is not None and mac_press(found) else "the menu bar item's menu has no Quit to press"
def hidden(pid: int) -> bool | None:
    if sys.platform == "win32":
        from probe_app import main_window
        return not main_window(pid) or None
    return not any(not native_app._ax(one, "AXMinimized") for one in native_app._ax(mac_app(pid), "AXWindows") or []) or None
def tray(it: Drive) -> list[str]:
    if not TRAY:
        print("tray: Linux has no tray, so closing the last window quits, as the other phases show", flush=True)
        return []
    app, _ = it.start()
    app.eval("localStorage.setItem('orden.tray', 'on'); return true")
    if wrong := it.quit("tray, turned on"):
        return wrong
    app, _ = it.start(kept=True)
    if app.eval("return localStorage.getItem('orden.tray')") != "on":
        return ["tray: started again, the app does not keep the tray turned on"]
    if app.eval("await orden.invoke('tray_keep', { on: true, words: { show: 'Open', quit: 'Quit' } }); return true", 20) is not True:
        return ["tray: the tray could not be kept"]
    assert it.process is not None
    pid = it.process.pid
    closed = mac_close(pid) if sys.platform == "darwin" else native_app._close_on_windows(pid)
    if not closed or not waited(lambda: hidden(pid), 30):
        return [f"tray: closing the last window ({closed} closed) did not hide it"]
    wrong = []
    if it.process.poll() is not None:
        wrong.append(f"tray: closing the last window with the tray on ended the app with {it.process.returncode}")
    elif app.eval("return 1 + 1", 20) != 2 or not (it.reports / "running.json").is_file():
        wrong.append("tray: with its last window closed the app runs but no longer answers or lost its running marker")
    else:
        print("tray: closing the last window hid it and the app stays in the tray", flush=True)
    if sys.platform == "win32":
        print("::notice::tray: Quit from the Windows notification area's menu is not driven; the app is ended by the drive (#2232)", flush=True)
        it.stop()
        return wrong
    if why := mac_tray_quit(pid):
        return wrong + [f"tray: {why}"]
    try:
        it.process.wait(60)
    except subprocess.TimeoutExpired:
        return wrong + ["tray: Quit in the menu bar's menu did not end the app within 60 s"]
    if it.process.returncode != 0:
        return wrong + [f"tray: Quit in the menu bar's menu ended the app with {it.process.returncode}"]
    print("tray: Quit in the menu bar's menu ended the app with 0", flush=True)
    return wrong + it.after("tray")
def second(it: Drive) -> list[str]:
    it.start()
    handed = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-ask-handed-")) / "Handed.md"
    handed.write_text("# Handed\n", encoding="utf-8")
    assert it.process is not None
    first = it.process
    asked_to_quit(first.pid)
    later = subprocess.Popen([str(it.exe), str(handed)], env={**os.environ, "ORDEN_SPACES_DIR": str(it.spaces)})
    try:
        first.wait(60)
        code: int | None = first.returncode
    except subprocess.TimeoutExpired:
        code = None
    try:
        later.wait(15)
        print(f"second: the start right after the quit ended by itself with {later.returncode}", flush=True)
        shown = None
    except subprocess.TimeoutExpired:
        try:
            other = endpoint(it.config, later.pid, "", 20, 60, key=False)
            shown = other.until(f"return orden.workspace.tabs.some((one) => String(one.path ?? '').endsWith({json.dumps(handed.name)})) || null", 30)
        except SystemExit as error:
            shown = f"it never answered: {error}"
    print(f"second: the quitting app ended with {code}; the start right after it {'opened' if shown is True else 'did not open'} {handed.name} ({shown})", flush=True)
    it.process = first if code is None else later
    it.stop()
    if later.poll() is None:
        ended(later)
    shutil.rmtree(handed.parent, ignore_errors=True)
    wrong = [] if code == 0 else [f"second: the app asked to quit with a start right behind it ended with {code} (#2227)"]
    return wrong + ([] if shown is True else [f"second: the file handed to a start while the app quit was not opened: {shown} (#2227)"])
DRIVES: dict[str, Callable[[Drive], list[str]]] = {"unsaved": unsaved, "terminal": terminal, "twice": twice, "tray": tray, "second": second}
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--phases", default=" ".join(PHASES))
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    phases = args.phases.replace(",", " ").split()
    if unknown := [one for one in phases if one not in DRIVES]:
        raise SystemExit(f"no phase {unknown}; the phases are {' '.join(DRIVES)}")
    it = Drive(args.exe, args.identifier)
    aside = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-ask-reports-"))
    if it.reports.is_dir():
        shutil.copytree(it.reports, aside, dirs_exist_ok=True)
    wrong: list[str] = []
    try:
        for phase in phases:
            try:
                wrong += DRIVES[phase](it)
            except Known:
                pass
            except SystemExit as stop:
                wrong.append(f"{phase}: {stop}")
            finally:
                it.stop()
    finally:
        it.stop()
        for pid in alive(it.left):
            try:
                os.kill(pid, signal.SIGKILL if sys.platform != "win32" else signal.SIGTERM)
            except OSError:
                pass
        shutil.rmtree(it.spaces, ignore_errors=True)
        shutil.rmtree(it.reports, ignore_errors=True)
        it.reports.mkdir(parents=True, exist_ok=True)
        shutil.copytree(aside, it.reports, dirs_exist_ok=True)
        shutil.rmtree(aside, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    if not wrong:
        print(f"quitting held in {' '.join(phases)}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
