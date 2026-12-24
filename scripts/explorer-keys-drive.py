"""Does the file explorer keep the keyboard when the focused row goes? Linux, macOS and Windows.

#2359. A folder with alpha.txt, beta.txt, gamma.txt and a folder docs, the explorer on it:

1. beta.txt picked from the keyboard and put in the trash with Delete (Cmd+Backspace on a Mac): the keyboard stays
   in the list, on gamma.txt, and Ctrl+Z right after brings beta.txt back;
2. the arrows still walk the list from there;
3. the focused file moved away by another program: the keyboard stays on the next row;
4. everything picked with Ctrl+A and put in the trash, after the one question that many files
   ask: the keyboard stays on the empty list, and Ctrl+Z brings it all back.

Keys are real (xdotool) where the page holds the system's keyboard, and otherwise go to the
focused element as the page's own key events.

    python scripts/explorer-keys-drive.py --exe <probe orden> --identifier <probe id> --out <folder>
"""
from __future__ import annotations
import argparse
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from native_app import Driven, run, waited  # noqa: E402
import crash_told  # noqa: E402

MAC = sys.platform == "darwin"
XDOTOOL = sys.platform.startswith("linux") and shutil.which("xdotool") is not None
failures: list[str] = []
def say(words: str) -> None:
    print(words, flush=True)
def check(ok: bool, words: str) -> bool:
    say(f"{'ok  ' if ok else 'FAIL'} {words}")
    if not ok:
        failures.append(words)
    return ok
class Drive:
    def __init__(self, app: Driven, folder: pathlib.Path) -> None:
        self.app, self.folder = app, folder
        self.real = False
        self.since = time.monotonic()
    def run(self, code: str) -> Any:
        return self.app.eval(code)
    def on_disk(self) -> list[str]:
        return sorted(one.name for one in self.folder.iterdir())
    def focused(self) -> str | None:
        said = self.run(
            "const now = document.activeElement; const list = now?.closest('.explorer .rows');"
            " if (!list) return now ? `outside: ${now.tagName}` : 'nothing';"
            " if (now === list) return 'the list';"
            " return now.querySelector('.orden-row-label')?.textContent ?? `in the list: ${now.tagName}`"
        )
        return said if isinstance(said, str) else None
    def key(self, name: str, ctrl: bool = False) -> None:
        if MAC and name == "Delete":
            name, ctrl = "Backspace", True
        if self.real:
            subprocess.run(["xdotool", "key", "--clearmodifiers", f"ctrl+{name}" if ctrl else name], check=False)
        else:
            key = {"Up": "ArrowUp", "Down": "ArrowDown"}.get(name, name)
            mods = ("metaKey: true, " if MAC else "ctrlKey: true, ") if ctrl else ""
            self.run(
                f"const press = new KeyboardEvent('keydown', {{ key: {json.dumps(key)}, {mods}bubbles: true, cancelable: true }});"
                " (document.activeElement ?? document.body).dispatchEvent(press); return true"
            )
        time.sleep(0.6)
def settled(drive: Drive) -> None:
    time.sleep(max(0.0, drive.since + crash_told.WATCH + 1 - time.monotonic()))
    told = 0
    stop = time.monotonic() + 30
    while told < 3 and time.monotonic() < stop:
        said = crash_told.ask(drive.app.port, drive.app.secret, crash_told.CODE)
        told = told + 1 if said == "told" else 0
        time.sleep(0.5)
def answered(drive: Drive) -> str | None:
    return waited(
        lambda: drive.run(
            "const go = document.querySelector('.orden-screen.sheet button[data-lands]');"
            " if (!go) return null; const title = go.closest('.sheet').querySelector('.title')?.textContent ?? ''; go.click(); return title"
        ),
        5,
    )
def gate(drive: Drive) -> None:
    drive.run("localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-explorer'])); return true")
    drive.app.reload()
def steps(drive: Drive) -> None:
    gate(drive)
    settled(drive)
    words = json.dumps({"folder": str(drive.folder), "back": [], "ahead": []})
    drive.run(f"orden.workspace.openUnsaved('explorer', {json.dumps(words)}, 'keys'); return true")
    if not waited(lambda: drive.run("return document.querySelectorAll('.explorer .rows [data-index]').length") == 4, 20):
        raise SystemExit("the explorer never listed its folder")
    drive.app.front()
    drive.run("document.querySelector('.explorer .rows [data-entry]')?.focus(); return true")
    drive.real = XDOTOOL and drive.run("return document.hasFocus()") is True
    say(f"keys: {'real, through xdotool' if drive.real else 'the page’s own key events, the page not holding the system’s keyboard' if XDOTOOL else 'the page’s own key events'}")
    drive.key("b")
    check(drive.focused() == "beta.txt", f"1. b reaches beta.txt ({drive.focused()})")
    drive.key("Delete")
    check(waited(lambda: "beta.txt" not in drive.on_disk()), f"1. Delete puts beta.txt in the trash ({drive.on_disk()})")
    check(waited(lambda: drive.focused() == "gamma.txt"), f"1. the keyboard stays on the next row, gamma.txt ({drive.focused()})")
    drive.key("z", ctrl=True)
    check(waited(lambda: "beta.txt" in drive.on_disk()), f"1. Ctrl+Z right after brings beta.txt back ({drive.on_disk()})")
    waited(lambda: drive.run("return document.querySelectorAll('.explorer .rows [data-index]').length") == 4)
    focused = drive.focused()
    drive.key("Up")
    walked = waited(lambda: drive.focused() in ("alpha.txt", "beta.txt", "docs") and drive.focused() != focused)
    check(bool(walked), f"2. the arrows still walk the list ({focused} then {drive.focused()})")
    drive.key("g")
    check(drive.focused() == "gamma.txt", f"3. g reaches gamma.txt ({drive.focused()})")
    away = pathlib.Path(tempfile.mkdtemp(prefix="orden-keys-away-"))
    shutil.move(str(drive.folder / "gamma.txt"), str(away / "gamma.txt"))
    check(waited(lambda: drive.run("return document.querySelectorAll('.explorer .rows [data-index]').length") == 3, 15), "3. the explorer hears gamma.txt go")
    check(waited(lambda: drive.focused() == "beta.txt"), f"3. the keyboard stays on the row before, beta.txt ({drive.focused()})")
    shutil.move(str(away / "gamma.txt"), str(drive.folder / "gamma.txt"))
    shutil.rmtree(away, ignore_errors=True)
    waited(lambda: drive.run("return document.querySelectorAll('.explorer .rows [data-index]').length") == 4, 15)
    drive.key("a", ctrl=True)
    drive.key("Delete")
    asked = answered(drive)
    check(asked is not None and asked.startswith("Delete"), f"4. deleting four at once asks once ({asked!r})")
    check(waited(lambda: drive.on_disk() == []), f"4. Ctrl+A and Delete put everything in the trash ({drive.on_disk()})")
    check(waited(lambda: drive.focused() == "the list"), f"4. the keyboard stays on the empty list ({drive.focused()})")
    drive.key("z", ctrl=True)
    check(waited(lambda: len(drive.on_disk()) == 4), f"4. Ctrl+Z brings it all back ({drive.on_disk()})")
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    folder = app.folder("keys").resolve()
    for name in ("alpha.txt", "beta.txt", "gamma.txt"):
        (folder / name).write_text(name, encoding="utf-8")
    (folder / "docs").mkdir()
    app.output = open(args.out / "app.log", "wb")
    app.gentle = True
    app.start()
    steps(Drive(app, folder))
    app.wrong += failures
    say("" if failures else "the keyboard stayed in the list each time its row went")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
