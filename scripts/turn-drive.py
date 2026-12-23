from __future__ import annotations
import argparse
import json
import os
import pathlib
import sys
import time
from typing import Any
from fresh_app import ended
from native_app import SHELL_ROWS, Driven, Hand, at_prompt, paced, press, run, shells_ended, to_screen, waited

MAC = sys.platform == "darwin"
WINDOWS = sys.platform == "win32"
class Posix:
    id = os.environ.get("SHELL") or "/bin/bash"
    @staticmethod
    def into(folder: pathlib.Path) -> str:
        return f"mkdir -p '{folder}' && cd '{folder}' && export TURNMARK=42 && echo SCROLLBACK-TURN-7"
    @staticmethod
    def mark(path: pathlib.Path) -> str:
        return f"echo $TURNMARK > '{path}'"
    @staticmethod
    def go(folder: pathlib.Path) -> str:
        return f"cd '{folder}'"
    @staticmethod
    def busy(seconds: int) -> str:
        return f"sleep {seconds}"
    @staticmethod
    def asking() -> str:
        return "read TURNREAD"
    @staticmethod
    def answered(path: pathlib.Path) -> str:
        return f"echo \"$TURNREAD\" > '{path}'"
    @staticmethod
    def where(path: pathlib.Path) -> str:
        return f"pwd > '{path}'"
class PowerShell:
    id = "powershell"
    @staticmethod
    def into(folder: pathlib.Path) -> str:
        return f"New-Item -ItemType Directory -Force -Path '{folder}' | Out-Null; Set-Location '{folder}'; $env:TURNMARK=42; echo SCROLLBACK-TURN-7"
    @staticmethod
    def mark(path: pathlib.Path) -> str:
        return f"$env:TURNMARK | Out-File -Encoding ascii '{path}'"
    @staticmethod
    def go(folder: pathlib.Path) -> str:
        return f"Set-Location '{folder}'"
    @staticmethod
    def busy(seconds: int) -> str:
        return f"Start-Sleep {seconds}"
    @staticmethod
    def where(path: pathlib.Path) -> str:
        return f"(Get-Location).Path | Out-File -Encoding ascii '{path}'"
class Cmd:
    id = "cmd"
    @staticmethod
    def into(folder: pathlib.Path) -> str:
        return f'mkdir "{folder}" & cd /d "{folder}" & set "TURNMARK=42" & echo SCROLLBACK-TURN-7'
    @staticmethod
    def mark(path: pathlib.Path) -> str:
        return f'(echo %TURNMARK%)> "{path}"'
    @staticmethod
    def go(folder: pathlib.Path) -> str:
        return f'cd /d "{folder}"'
    @staticmethod
    def busy(seconds: int) -> str:
        return f"timeout /t {seconds} /nobreak"
    @staticmethod
    def where(path: pathlib.Path) -> str:
        return f'(cd)> "{path}"'
SHELLS = {"posix": Posix, "powershell": PowerShell, "cmd": Cmd}
def program(shell: str) -> str:
    name = pathlib.PureWindowsPath(shell).name if WINDOWS else pathlib.PurePosixPath(shell).name
    return name.lower().removesuffix(".exe")
def kind_of(shell: str) -> Any:
    name = program(shell)
    if "cmd" in name:
        return Cmd
    if "pwsh" in name or "powershell" in name:
        return PowerShell
    return Posix
ON = ["experimental", "experimental-explorer"]
BUSY = 15
DRAWN_AT_ONCE = 0.5
TERMINAL_TURN = 'button[aria-label^="Show in file explorer"], button[aria-label^="Back to the file explorer"]'
EXPLORER_TURN = 'button[aria-label^="Terminal here"], button[aria-label^="Back to the terminal"]'
UP = 'button[aria-label="Folder above"]'
SHOWS_EXPLORER = "orden.workspace.active?.kind === 'explorer'"
SHOWS_TERMINAL = "orden.workspace.active?.kind === 'terminal'"
failures: list[str] = []
def say(words: str) -> None:
    print(words, flush=True)
def check(ok: bool, words: str) -> bool:
    say(f"{'ok  ' if ok else 'FAIL'} {words}")
    if not ok:
        failures.append(words)
    return ok
def until(ask: Any, seconds: float = 20) -> Any:
    return waited(lambda: ask() or None, seconds)
class Drive:
    def __init__(self, app: Driven, out: pathlib.Path) -> None:
        self.app, self.out = app, out
        self.hand = None if MAC else Hand()
    def run(self, code: str) -> Any:
        return self.app.eval(code)
    def active(self) -> dict[str, Any]:
        said = self.run(
            "const ws = orden.workspace; const tab = ws.active;"
            " return tab ? { id: tab.id, kind: tab.kind, doc: tab.doc, tabs: ws.tabs.length,"
            " twin: ws.twinOf(tab.id)?.id ?? null } : {}"
        )
        return said if isinstance(said, dict) and "error" not in said else {}
    def folder(self) -> str | None:
        try:
            return json.loads(self.active().get("doc") or "{}").get("folder")
        except ValueError:
            return None
    def twin_folder(self) -> str | None:
        said = self.run("const ws = orden.workspace; const twin = ws.twinOf(ws.active?.id ?? ''); return twin ? JSON.parse(twin.doc || '{}').folder ?? null : null")
        return said if isinstance(said, str) else None
    def typed(self, words: str) -> None:
        self.run(
            "const field = [...document.querySelectorAll('.xterm-helper-textarea')].find((one) => one.closest('.xterm')?.offsetParent !== null);"
            " if (!field) return false;"
            f" field.dispatchEvent(new InputEvent('input', {{ data: {json.dumps(words)}, inputType: 'insertText', bubbles: true }}));"
            " return true"
        )
    def rows(self) -> list[str]:
        said = self.run(
            "const shown = [...document.querySelectorAll('.xterm')].find((one) => one.offsetParent !== null);"
            " return [...(shown ? shown.querySelectorAll('.xterm-rows > div') : [])]"
            ".map((row) => row.textContent.replace(/\\u00a0/g, ' ').trimEnd())"
        )
        return said if isinstance(said, list) else []
    def button(self, which: str) -> str | None:
        said = self.run(f"return [...document.querySelectorAll({json.dumps(which)})].find((one) => one.offsetParent !== null)?.getAttribute('aria-label') ?? null")
        return said if isinstance(said, str) else None
    def drawn(self, which: str, seconds: float = 10) -> str | None:
        said = self.app.until(f"return [...document.querySelectorAll({json.dumps(which)})].find((one) => one.offsetParent !== null)?.getAttribute('aria-label') ?? null", seconds)
        return said if isinstance(said, str) else None
    def moved(self) -> str:
        return f"JSON.parse(orden.workspace.active?.doc || '{{}}').folder !== {json.dumps(self.folder())}"
    def chord(self, letter: str) -> None:
        self.app.front()
        if self.hand is None:
            self.run(
                f"const press = new KeyboardEvent('keydown', {{ key: {json.dumps(letter)}, code: {json.dumps(f'Key{letter.upper()}')}, metaKey: true, altKey: true, bubbles: true, cancelable: true }});"
                " (document.activeElement ?? document.body).dispatchEvent(press); return true"
            )
            return
        if WINDOWS:
            spot = self.run(
                "const pane = [...document.querySelectorAll('.xterm-screen, [data-pane]')].find((one) => one.offsetParent !== null);"
                " if (!pane) return null; const r = pane.getBoundingClientRect();"
                " return { x: r.x + r.width / 2, y: r.y + Math.min(r.height - 8, 60) }"
            )
            if isinstance(spot, dict):
                self.hand.click(*to_screen(self.app)(spot["x"], spot["y"]))
        keys = ("Control_L", "Alt_L", letter)
        for n in paced(6, 0.05):
            self.hand.key(keys[min(n, 5 - n)], n < 3)
    def shot(self, name: str) -> None:
        try:
            import mss
            import mss.tools
            with getattr(mss, "MSS", mss.mss)() as grab:
                picture = grab.grab(grab.monitors[1])
                mss.tools.to_png(picture.rgb, picture.size, output=str(self.out / f"{name}.png"))
        except Exception as error:
            say(f"     no picture {name}: {error}")
    def wrote(self, path: pathlib.Path, seconds: float = 10) -> str:
        found = until(lambda: path.exists() and path.read_text(encoding="utf-8", errors="replace").strip(), seconds)
        return found or ""
def same(one: str | None, two: pathlib.Path) -> bool:
    return bool(one) and os.path.normcase(os.path.realpath(str(one))) == os.path.normcase(os.path.realpath(str(two)))
def gate(drive: Drive, on: bool) -> None:
    drive.run(f"localStorage.setItem('orden:hidden-kinds', {json.dumps(json.dumps(ON if on else ['experimental']))}); return true")
    drive.app.reload()
def terminal(drive: Drive, folder: pathlib.Path, key: str, shell: str) -> str:
    tab = drive.run(
        "const ws = orden.workspace;"
        f" ws.openUnsaved('terminal', JSON.stringify({{ shell: {json.dumps(shell)}, folder: {json.dumps(str(folder))}, key: {json.dumps(key)} }}), 'Turn');"
        " return ws.activeTabId"
    )
    if not until(lambda: drive.run("return !!document.querySelector('.xterm-helper-textarea')") is True, 30):
        raise SystemExit("the terminal never drew")
    if at_prompt(drive.run) is None:
        raise SystemExit(f"the shell never sat at its prompt: {json.dumps(drive.run(SHELL_ROWS))}")
    return str(tab)
def steps(drive: Drive, tmp: pathlib.Path, shell: Any) -> None:
    deep = tmp / "a" / "b"
    marks = tmp / "marks"
    marks.mkdir()
    gate(drive, True)
    terminal(drive, tmp, "turn-one", shell.id)
    drive.typed(shell.into(deep) + "\r")
    check(until(lambda: same(drive.folder(), deep), 20), f"1. the terminal reports its folder {deep} (it said {drive.folder()})")
    before = drive.active()
    tabs = before.get("tabs")
    label = drive.button(TERMINAL_TURN)
    check(label is not None and label.startswith("Show in file explorer"), f"2. the terminal offers its turn button ({label!r})")
    press(drive.app, TERMINAL_TURN, SHOWS_EXPLORER)
    shown = until(lambda: drive.active().get("kind") == "explorer" and drive.active(), 10) or {}
    check(shown.get("kind") == "explorer", f"2. the button shows a file explorer in its place ({shown.get('kind')})")
    check(same(drive.folder(), deep), f"2. the explorer is on {deep} ({drive.folder()})")
    check(shown.get("tabs") == tabs, f"2. the strip keeps {tabs} tabs ({shown.get('tabs')})")
    asked = time.monotonic()
    label = drive.drawn(EXPLORER_TURN)
    took = time.monotonic() - asked
    check(label is not None and label.startswith("Back to the terminal"), f"2. the explorer offers Back to the terminal ({label!r}, drawn {took:.2f} s after the tab showed an explorer)")
    check(took < DRAWN_AT_ONCE, f"2. its code was loaded ahead, so the explorer is drawn within {DRAWN_AT_ONCE} s ({took:.2f} s)")
    drive.shot("2-explorer")
    press(drive.app, UP, drive.moved())
    check(until(lambda: same(drive.folder(), tmp / "a"), 10), f"3. the explorer goes up to {tmp / 'a'} ({drive.folder()})")
    left = drive.twin_folder()
    drive.chord("u")
    back = until(lambda: drive.active().get("kind") == "terminal" and drive.active(), 10) or {}
    check(back.get("kind") == "terminal", f"3. Ctrl+Alt+U turns back to the terminal ({back.get('kind')})")
    check(back.get("id") == before.get("id"), f"3. it is the same terminal tab ({back.get('id')} was {before.get('id')})")
    check(back.get("tabs") == tabs, f"3. the strip keeps {tabs} tabs ({back.get('tabs')})")
    check(until(lambda: same(drive.folder(), tmp / "a"), 20), f"3. the shell, idle at its prompt, reports the explorer's folder {tmp / 'a'} ({drive.folder()})")
    time.sleep(1)
    drive.typed(shell.mark(marks / "mark") + "\r")
    check(drive.wrote(marks / "mark") == "42", f"3. the shell still holds its mark ({drive.wrote(marks / 'mark', 1)!r})")
    rows = drive.rows()
    check(any("SCROLLBACK-TURN-7" in row for row in rows), f"3. the scrollback is still there ({len(rows)} rows drawn)")
    drive.typed(shell.where(marks / "followed") + "\r")
    followed = drive.wrote(marks / "followed")
    check(same(followed, tmp / "a"), f"3. the shell itself is in {tmp / 'a'} ({followed!r})")
    drive.shot("3-terminal")
    press(drive.app, TERMINAL_TURN, SHOWS_EXPLORER)
    check(until(lambda: drive.active().get("kind") == "explorer", 10), "4. turned again, the explorer shows")
    time.sleep(1)
    check(same(drive.folder(), tmp / "a"), f"4. the shell followed it, so the explorer stays on {tmp / 'a'} ({drive.folder()}; the shell says {drive.twin_folder()}, it said {left!r} when turned away)")
    press(drive.app, EXPLORER_TURN, SHOWS_TERMINAL)
    check(until(lambda: drive.active().get("kind") == "terminal", 10), "4. and back to the terminal")
    time.sleep(1)
    drive.typed(shell.go(tmp) + "\r")
    check(until(lambda: same(drive.folder(), tmp), 20), f"4. the shell reports {tmp} ({drive.folder()})")
    press(drive.app, TERMINAL_TURN, SHOWS_EXPLORER)
    check(until(lambda: drive.active().get("kind") == "explorer" and same(drive.folder(), tmp), 10), f"4. the explorer follows the shell to {tmp} ({drive.folder()})")
    drive.shot("4-followed")
    press(drive.app, EXPLORER_TURN, SHOWS_TERMINAL)
    check(until(lambda: drive.active().get("kind") == "terminal", 10), "4. back to the terminal, to start a program")
    time.sleep(1)
    drive.typed(shell.busy(BUSY) + "\r")
    started = time.monotonic()
    time.sleep(2)
    press(drive.app, TERMINAL_TURN, SHOWS_EXPLORER)
    check(until(lambda: drive.active().get("kind") == "explorer" and same(drive.folder(), tmp), 10), f"4. with the program running, the explorer shows {tmp} ({drive.folder()})")
    press(drive.app, UP, drive.moved())
    check(until(lambda: same(drive.folder(), tmp.parent), 10), f"4. the explorer goes up to {tmp.parent} ({drive.folder()})")
    press(drive.app, EXPLORER_TURN, SHOWS_TERMINAL)
    check(until(lambda: drive.active().get("kind") == "terminal", 10), "4. and turns back to the busy terminal")
    time.sleep(2)
    check(same(drive.folder(), tmp), f"4. the busy terminal still reports {tmp} ({drive.folder()})")
    drive.shot("4-busy")
    time.sleep(max(0.0, started + BUSY + 2 - time.monotonic()))
    drive.typed(shell.where(marks / "busy") + "\r")
    stayed = drive.wrote(marks / "busy", 20)
    check(same(stayed, tmp), f"4. nothing was typed into the program: once it ended the shell is still in {tmp} ({stayed!r})")
    press(drive.app, TERMINAL_TURN, SHOWS_EXPLORER)
    check(until(lambda: drive.active().get("kind") == "explorer" and same(drive.folder(), tmp), 10), f"4. turned again, the explorer comes back to the shell's folder {tmp} ({drive.folder()})")
    if issubclass(shell, Posix):
        press(drive.app, EXPLORER_TURN, SHOWS_TERMINAL)
        check(until(lambda: drive.active().get("kind") == "terminal", 10), "4. back to the terminal, to wait in read")
        time.sleep(1)
        drive.typed(shell.asking() + "\r")
        time.sleep(1.5)
        press(drive.app, TERMINAL_TURN, SHOWS_EXPLORER)
        check(until(lambda: drive.active().get("kind") == "explorer", 10), "4. with read waiting, the explorer shows")
        press(drive.app, UP, drive.moved())
        check(until(lambda: same(drive.folder(), tmp.parent), 10), f"4. the explorer goes up to {tmp.parent} ({drive.folder()})")
        press(drive.app, EXPLORER_TURN, SHOWS_TERMINAL)
        check(until(lambda: drive.active().get("kind") == "terminal", 10), "4. and turns back to the shell waiting in read")
        time.sleep(2)
        drive.typed("ENDREAD\r")
        time.sleep(1)
        drive.typed(shell.answered(marks / "read") + "\r")
        heard = drive.wrote(marks / "read")
        check(heard == "ENDREAD", f"4. nothing was typed into read: it got only the drive's line ({heard!r})")
        drive.typed(shell.where(marks / "after-read") + "\r")
        stayed = drive.wrote(marks / "after-read")
        check(same(stayed, tmp), f"4. the shell is still in {tmp} after read ({stayed!r})")
        press(drive.app, TERMINAL_TURN, SHOWS_EXPLORER)
        check(until(lambda: drive.active().get("kind") == "explorer" and same(drive.folder(), tmp), 10), f"4. turned again, the explorer comes back to {tmp} ({drive.folder()})")
    drive.chord("e")
    made = until(lambda: drive.active().get("kind") == "explorer" and drive.active().get("id") != shown.get("id") and drive.active(), 10) or {}
    check(bool(made), "5. Ctrl+Alt+E opens a new file explorer")
    start = drive.folder()
    label = drive.drawn(EXPLORER_TURN)
    check(label is not None and label.startswith("Terminal here"), f"5. it offers Terminal here ({label!r})")
    press(drive.app, EXPLORER_TURN, SHOWS_TERMINAL)
    check(until(lambda: drive.active().get("kind") == "terminal" and drive.run("return !!document.querySelector('.xterm-helper-textarea')") is True, 30), "5. it turns into a terminal")
    check(at_prompt(drive.run) is not None, f"5. its shell sits at its prompt ({drive.run(SHELL_ROWS)})")
    here = kind_of(drive.run("return JSON.parse(orden.workspace.active?.doc || '{}').shell ?? ''") or "")
    drive.typed(here.where(marks / "pwd") + "\r")
    where = drive.wrote(marks / "pwd")
    check(bool(start) and same(where, pathlib.Path(start or "/nowhere")), f"5. the terminal starts in the explorer's folder {start} ({where!r})")
    drive.shot("5-terminal-here")
    drive.run(f"orden.workspace.activeTabId = {json.dumps(shown.get('id'))}; return true")
    check(until(lambda: drive.active().get("kind") == "explorer", 10), "6. the first tab shows its explorer, the shell tucked behind it")
    gate(drive, False)
    first = drive.run(
        "const ws = orden.workspace; const tab = ws.tabs.find((one) => one.kind === 'terminal' && JSON.parse(one.doc || '{}').key === 'turn-one');"
        " if (tab) ws.activeTabId = tab.id; return { found: !!tab, tucked: ws.tucked.length, explorers: ws.tabs.filter((one) => one.kind === 'explorer').length }"
    )
    check(isinstance(first, dict) and first.get("found") is True, f"6. off, the first tab is its terminal again ({first})")
    check(isinstance(first, dict) and first.get("tucked") == 0, f"6. off, nothing is tucked behind a tab ({first})")
    until(lambda: drive.run("return !!document.querySelector('.xterm-helper-textarea')") is True, 30)
    check(at_prompt(drive.run) is not None, f"6. off, its shell sits at its prompt ({drive.run(SHELL_ROWS)})")
    drive.typed(shell.mark(marks / "after-off") + "\r")
    check(drive.wrote(marks / "after-off") == "42", f"6. off, it is the same shell, still holding its mark ({drive.wrote(marks / 'after-off', 1)!r})")
    check(drive.button(TERMINAL_TURN) is None, f"6. off, a terminal offers no turn button ({drive.button(TERMINAL_TURN)!r})")
    opened = drive.run(
        "return orden.workspace.openUnsaved('explorer', JSON.stringify({ folder: "
        + json.dumps(str(tmp))
        + ", back: [], ahead: [] }), 'Off').id"
    )
    gone = drive.app.until(f"return !orden.workspace.tabs.some((one) => one.id === {json.dumps(opened)}) || null", 10)
    check(isinstance(opened, str) and gone is True, f"6. off, an explorer asked for is closed at once ({opened!r})")
    check(drive.button(EXPLORER_TURN) is None, f"6. off, no explorer turn button is drawn ({drive.button(EXPLORER_TURN)!r})")
    drive.shot("6-off")
    gate(drive, True)
    terminal(drive, tmp, "turn-again", shell.id)
    offered = until(lambda: drive.button(TERMINAL_TURN), 20)
    check(bool(offered), f"7. on again, a new terminal offers its turn button ({offered!r})")
    press(drive.app, TERMINAL_TURN, SHOWS_EXPLORER)
    tucked = until(lambda: drive.active().get("kind") == "explorer" and drive.active(), 10) or {}
    check(bool(tucked), "7. a terminal turns into its explorer")
    drive.run("await orden.workspace.writesSettled?.(); return true")
    time.sleep(1)
    ended(drive.app.process, gentle=True)
    drive.app.start()
    again = until(lambda: drive.active().get("kind") and drive.active(), 30) or {}
    check(again.get("kind") == "explorer", f"7. after a restart the tab still shows the explorer ({again.get('kind')})")
    label = drive.drawn(EXPLORER_TURN, 30)
    check(label is not None and label.startswith("Back to the terminal"), f"7. and offers Back to the terminal ({label!r})")
    press(drive.app, EXPLORER_TURN, SHOWS_TERMINAL)
    check(until(lambda: drive.active().get("kind") == "terminal" and drive.run("return !!document.querySelector('.xterm-helper-textarea')") is True, 30), "7. which turns it into its terminal")
    check(at_prompt(drive.run) is not None, f"7. its shell sits at its prompt ({drive.run(SHELL_ROWS)})")
    drive.shot("7-restarted")
def chosen(drive: Drive, asked: str) -> Any:
    if asked in SHELLS:
        return SHELLS[asked]
    said = drive.run("return (await orden.invoke('terminal_shells')).map((one) => one.id)")
    ids = [one for one in said if isinstance(one, str)] if isinstance(said, list) else []
    say(f"the app offers {json.dumps(ids)}")
    named = [one for one in ids if one == asked] or [one for one in ids if program(one) == program(asked)]
    if not named:
        raise SystemExit(f"the app offers no shell {asked}")
    return type(program(named[0]), (kind_of(named[0]),), {"id": named[0]})
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--shell", default="powershell" if WINDOWS else "posix")
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    folder = app.folder("turn")
    app.output = open(args.out / "app.log", "wb")
    app.start()
    if left := shells_ended(app.eval):
        raise SystemExit(f"the shells {left} left by an earlier drive did not end")
    drive = Drive(app, args.out)
    steps(drive, folder, chosen(drive, args.shell))
    left = shells_ended(app.eval)
    check(not left, f"the drive's shells end when it is done ({left})")
    app.wrong += failures
    say(f"\n{f'FAILED {len(failures)}' if failures else 'every turn kept its place, its folder and its shell'}")
if __name__ == "__main__":
    run(walk, asked)
