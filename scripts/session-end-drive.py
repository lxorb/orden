from __future__ import annotations
import argparse
import ctypes
import importlib
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from ctypes import wintypes
from typing import Any, NamedTuple
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, waited
said = importlib.import_module("said-invariants")
ASKED = ["nl-NL"]
WITHIN = 5
OWED = "Typed just before the session ended"
SAID = "lifecycle: asked to end by the system, quitting"
WM_QUERYENDSESSION = 0x0011
WM_ENDSESSION = 0x0016
ENDSESSION_LOGOFF = 0x80000000
SMTO_ABORTIFHUNG = 0x0002
SW_HIDE = 0
user32 = ctypes.WinDLL("user32", use_last_error=True)
user32.SendMessageTimeoutW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM, wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_size_t)]
user32.SendMessageTimeoutW.restype = ctypes.c_size_t
class Way(NamedTuple):
    name: str
    backwards: bool = False
    tucked: bool = False
    two: bool = False
    called_off: bool = False
WAYS = [Way("in order"), Way("backwards", backwards=True), Way("tucked in the tray", backwards=True, tucked=True), Way("with two windows", backwards=True, two=True), Way("after a sign-out that was called off", called_off=True)]
def windows_of(pid: int) -> list[int]:
    found: list[int] = []
    def each(hwnd: int, _lparam: int) -> bool:
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid:
            found.append(hwnd)
        return True
    user32.EnumWindows(ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(each), 0)
    return found
def documents_of(pid: int) -> list[int]:
    def named(hwnd: int) -> str:
        name = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, name, 256)
        return name.value
    return [hwnd for hwnd in windows_of(pid) if user32.IsWindowVisible(hwnd) and named(hwnd) == "Tauri Window"]
def sent(hwnd: int, message: int, wparam: int, seconds: float) -> int | None:
    answer = ctypes.c_size_t()
    done = user32.SendMessageTimeoutW(hwnd, message, wparam, ENDSESSION_LOGOFF, SMTO_ABORTIFHUNG, int(seconds * 1000), ctypes.byref(answer))
    return answer.value if done else None
def dictionaries(config: pathlib.Path) -> list[Any]:
    found = []
    for path in sorted(config.rglob("Preferences")):
        try:
            kept = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        found.append(kept.get("spellcheck", {}).get("dictionaries"))
    return found
def launched(exe: pathlib.Path, config: pathlib.Path, spaces: pathlib.Path) -> tuple[subprocess.Popen[bytes], App]:
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    process = subprocess.Popen([str(exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)})
    try:
        return process, endpoint(config, process.pid, secret, 8)
    except SystemExit:
        ended(process)
        raise
def started(exe: pathlib.Path, config: pathlib.Path, spaces: pathlib.Path) -> tuple[subprocess.Popen[bytes], App]:
    fresh(config)
    process, app = launched(exe, config, spaces)
    app.eval("if (!orden.workspace.spaces.length) await orden.workspace.addSpace('Ending'); return true", 60)
    root = app.until("const ws = orden.workspace, root = ws.activeSpace?.root; return root && ws.tree && ws.tree.path === root ? root : null", 60)
    if not isinstance(root, str):
        raise SystemExit(f"the app showed no space: {root}")
    return process, app
def owing(app: App) -> str:
    path = app.eval("const ws = orden.workspace, path = await ws.noteFrom('Before'); if (!path) return null; await ws.open(path); return ws.active?.path ? path : null", 30)
    if not isinstance(path, str):
        raise SystemExit(f"the note to owe a write to did not open: {path}")
    return path
def kept_words(exe: pathlib.Path, config: pathlib.Path, spaces: pathlib.Path, note: str) -> Any:
    process, app = launched(exe, config, spaces)
    try:
        return app.until(f"const ws = orden.workspace; if (!ws?.activeSpace) return null; await ws.open({json.dumps(note)}); return ws.active?.doc ?? null", 60)
    finally:
        ended(process)
def ending(exe: pathlib.Path, config: pathlib.Path, folder: pathlib.Path, spaces: pathlib.Path, way: Way) -> list[str]:
    shutil.rmtree(folder, ignore_errors=True)
    process, app = started(exe, config, spaces)
    wrong: list[str] = []
    try:
        if not (folder / "running.json").is_file():
            wrong.append("the running app has no running.json, so whether it ended well cannot be seen")
        if way.two:
            app.eval("await window.__TAURI_INTERNALS__.invoke('new_window'); return true", 30)
            if waited(lambda: len(documents_of(process.pid)) >= 2, 30) is not True:
                raise SystemExit(f"a second window did not open: {documents_of(process.pid)}")
        log = app.eval("return await window.__TAURI_INTERNALS__.invoke('log_dir')", 20)
        if not isinstance(log, str):
            raise SystemExit(f"the app named no log: {log}")
        since = pathlib.Path(log).stat().st_size if pathlib.Path(log).is_file() else 0
        note = owing(app)
        changed = app.eval(f"await window.__TAURI_INTERNALS__.invoke('spell_languages', {{ languages: {json.dumps(ASKED)} }}); return true", 30)
        if changed is not True:
            raise SystemExit(f"the engine was not asked for other dictionaries: {changed}")
        if way.tucked:
            for hwnd in documents_of(process.pid):
                user32.ShowWindow(hwnd, SW_HIDE)
        owed = app.eval(f"const ws = orden.workspace; ws.replace({json.dumps(OWED)}, ws.active); return ws.active?.doc === {json.dumps(OWED)}", 10)
        if owed is not True:
            raise SystemExit(f"the note did not take the words to owe: {owed}")
        windows = windows_of(process.pid)
        if way.backwards:
            windows.reverse()
        if not windows:
            raise SystemExit("the app has no top-level window to tell that the session ends")
        if way.called_off:
            for message in (WM_QUERYENDSESSION, WM_ENDSESSION):
                for hwnd in windows:
                    sent(hwnd, message, 0, WITHIN)
            held = app.eval("return orden.workspace.active?.doc", 10)
            if held != OWED or leaving(folder) is not False:
                raise SystemExit(f"a sign-out that was called off did not leave the app as it was: it holds {held} and its marker says leaving {leaving(folder)}")
        asked = [sent(hwnd, WM_QUERYENDSESSION, 0, WITHIN) for hwnd in windows]
        if any(answer == 0 for answer in asked):
            wrong.append(f"a window answered WM_QUERYENDSESSION with FALSE, which holds the logout: {asked}")
        start = time.monotonic()
        told = [sent(hwnd, WM_ENDSESSION, 1, 2 * WITHIN) for hwnd in windows]
        took = time.monotonic() - start
        try:
            code: int | None = process.wait(1)
        except subprocess.TimeoutExpired:
            code = None
        print(f"{way.name}: WM_QUERYENDSESSION to {len(windows)} windows answered {asked}, WM_ENDSESSION {told} in {took:.1f} s; the app {'ended with ' + str(code) if code is not None else 'still ran and was ended as Windows ends it'}", flush=True)
        if code is None:
            ended(process)
        elif code != 0:
            wrong.append(f"the app ended with {code} as the session ended")
        if took > WITHIN:
            wrong.append(f"the app took {took:.1f} s over WM_ENDSESSION, past the {WITHIN} s Windows gives")
        if (folder / "running.json").exists():
            wrong.append("the app left its running.json behind as the session ended, so its quit did not run to the end")
        if SAID not in pathlib.Path(log).read_bytes()[since:].decode("utf-8", "replace"):
            wrong.append("the log does not say the system asked the quit, so it may have started an update the session cuts off")
        if ASKED not in (found := dictionaries(config)):
            wrong.append(f"the dictionaries the engine was given just before the session ended are not in its preferences: {found}")
        if (text := str(kept_words(exe, config, spaces, note)).strip()) != OWED:
            wrong.append(f"the words typed just before the session ended are not in the note: {text!r}")
    except (SystemExit, OSError) as error:
        wrong.append(str(error))
    finally:
        if process.poll() is None:
            ended(process)
    return [f"{way.name}: {one}" for one in wrong]
def leaving(folder: pathlib.Path) -> Any:
    try:
        return json.loads((folder / "running.json").read_text(encoding="utf-8")).get("leaving")
    except (OSError, ValueError) as error:
        return str(error)
def cut_short(exe: pathlib.Path, config: pathlib.Path, folder: pathlib.Path, spaces: pathlib.Path) -> list[str]:
    how = "with a page that hangs"
    shutil.rmtree(folder, ignore_errors=True)
    process, app = started(exe, config, spaces)
    wrong: list[str] = []
    try:
        threading.Thread(target=lambda: app.eval("const until = Date.now() + 120000; while (Date.now() < until); return true", 150), daemon=True).start()
        if not waited(lambda: app.answer("return true", 2).get("error"), 30):
            return [f"{how}: the page still answered"]
        if (before := leaving(folder)) is not False:
            wrong.append(f"{how}: before the session ended the marker said leaving {before}, not false")
        sent(windows_of(process.pid)[0], WM_ENDSESSION, 1, 2 * WITHIN)
        if process.poll() is not None:
            wrong.append(f"{how}: the app ended by itself with {process.returncode}, so nothing cut its quit short")
        ended(process)
        if (cut := leaving(folder)) is not True:
            wrong.append(f"{how}: the marker of the quit Windows cut short says leaving {cut}, not true")
        if not wrong:
            print(f"{how}: the quit Windows cut short had marked itself leaving", flush=True)
    finally:
        if process.poll() is None:
            ended(process)
    return wrong
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    config = config_of(args.identifier)
    folder = said.logs_of(args.identifier) / "crash-reports"
    aside = pathlib.Path(tempfile.mkdtemp(prefix="orden-session-end-reports-"))
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-session-end-spaces-"))
    if folder.is_dir():
        shutil.copytree(folder, aside, dirs_exist_ok=True)
    wrong: list[str] = []
    try:
        for way in WAYS:
            wrong += ending(args.exe, config, folder, pathlib.Path(tempfile.mkdtemp(prefix="space-", dir=spaces)), way)
        wrong += cut_short(args.exe, config, folder, pathlib.Path(tempfile.mkdtemp(prefix="space-", dir=spaces)))
    finally:
        shutil.rmtree(spaces, ignore_errors=True)
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True, exist_ok=True)
        shutil.copytree(aside, folder, dirs_exist_ok=True)
        shutil.rmtree(aside, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    if not wrong:
        print("whatever window heard it first, tucked in the tray or with two windows, the session's end ran the app's quit, wrote what it held and kept what its engine was just given", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
