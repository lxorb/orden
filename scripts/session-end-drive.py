from __future__ import annotations
import argparse
import ctypes
import json
import pathlib
import subprocess
import threading
import time
import winreg
from ctypes import wintypes
from typing import Any, NamedTuple
from fresh_app import emptied, ended, fresh, reports_of
from native_app import Driven, Hand, run, waited
from native_app import press as press_on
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
def leaving(folder: pathlib.Path) -> Any:
    try:
        return json.loads((folder / "running.json").read_text(encoding="utf-8")).get("leaving")
    except (OSError, ValueError) as error:
        return str(error)
def started(app: Driven, folder: pathlib.Path) -> None:
    assert app.config is not None
    emptied(folder)
    fresh(app.config)
    app.env["ORDEN_SPACES_DIR"] = str(app.folder("spaces"))
    app.start()
    app.space("Ending")
def kept_words(app: Driven, note: str) -> Any:
    app.start()
    try:
        return app.until(f"const ws = orden.workspace; if (!ws?.activeSpace) return null; await ws.open({json.dumps(note)}); return ws.active?.doc ?? null", 60)
    finally:
        ended(app.process)
def ending(app: Driven, folder: pathlib.Path, way: Way) -> list[str]:
    started(app, folder)
    pid, wrong = app.process.pid, list[str]()
    if not (folder / "running.json").is_file():
        wrong.append("the running app has no running.json, so whether it ended well cannot be seen")
    if way.two:
        app.eval("await window.__TAURI_INTERNALS__.invoke('new_window'); return true", 30)
        if waited(lambda: len(documents_of(pid)) >= 2, 30) is not True:
            raise SystemExit(f"a second window did not open: {documents_of(pid)}")
    log, since = app.log()
    note = app.eval("const ws = orden.workspace, path = await ws.noteFrom('Before', ws.activeSpace.root); if (!path) return null; await ws.open(path); return ws.active?.path ? path : null", 30)
    if not isinstance(note, str):
        raise SystemExit(f"the note to owe a write to did not open: {note}")
    app.spells(ASKED)
    if way.tucked:
        for hwnd in documents_of(pid):
            user32.ShowWindow(hwnd, SW_HIDE)
    owed = app.eval(f"const ws = orden.workspace; ws.active.note.replace({json.dumps(OWED)}); return ws.active?.doc === {json.dumps(OWED)}", 10)
    if owed is not True:
        raise SystemExit(f"the note did not take the words to owe: {owed}")
    windows = windows_of(pid)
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
        code: int | None = app.process.wait(1)
    except subprocess.TimeoutExpired:
        code = None
    print(f"{way.name}: WM_QUERYENDSESSION to {len(windows)} windows answered {asked}, WM_ENDSESSION {told} in {took:.1f} s; the app {'still ran 1 s later' if code is None else f'ended with {code}'}", flush=True)
    ended(app.process)
    if code:
        wrong.append(f"the app ended with {code} as the session ended")
    if took > WITHIN:
        wrong.append(f"the app took {took:.1f} s over WM_ENDSESSION, past the {WITHIN} s Windows gives")
    if (folder / "running.json").exists():
        wrong.append("the app left its running.json behind as the session ended, so its quit did not run to the end")
    if SAID not in log.read_bytes()[since:].decode("utf-8", "replace"):
        wrong.append("the log does not say the system asked the quit, so it may have started an update the session cuts off")
    if ASKED not in (found := app.dictionaries()):
        wrong.append(f"the dictionaries the engine was given just before the session ended are not in its preferences: {found}")
    if (text := str(kept_words(app, note)).strip()) != OWED:
        wrong.append(f"the words typed just before the session ended are not in the note: {text!r}")
    return wrong
def cut_short(app: Driven, folder: pathlib.Path) -> list[str]:
    started(app, folder)
    threading.Thread(target=lambda: app.eval("const until = Date.now() + 120000; while (Date.now() < until); return true", 150), daemon=True).start()
    if not waited(lambda: bool(app.answer("return true", 2).get("error")), 30):
        return ["the page still answered"]
    wrong: list[str] = []
    if (before := leaving(folder)) is not False:
        wrong.append(f"before the session ended the marker said leaving {before}, not false")
    sent(windows_of(app.process.pid)[0], WM_ENDSESSION, 1, 2 * WITHIN)
    if app.process.poll() is not None:
        wrong.append(f"the app ended by itself with {app.process.returncode}, so nothing cut its quit short")
    ended(app.process)
    if (cut := leaving(folder)) is not True:
        wrong.append(f"the marker of the quit Windows cut short says leaving {cut}, not true")
    return wrong
def named_to_the_system(app: Driven, identifier: str) -> None:
    place = rf"Software\Classes\AppUserModelId\{identifier}"
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, place) as key:
        winreg.SetValueEx(key, "DisplayName", 0, winreg.REG_SZ, "Orden")
    app.ends.append(lambda: winreg.DeleteKey(winreg.HKEY_CURRENT_USER, place))
def card_pressed(hand: Hand) -> None:
    def over() -> str:
        return hand.under().split(", in front")[0]
    def pressed_away() -> bool:
        if over() != centre:
            return True
        hand.press(True)
        hand.press(False)
        return False
    hand.move(user32.GetSystemMetrics(0) - 180, 265)
    before = over()
    hand.tap("Super_L", "n")
    if not waited(lambda: over() != before, 15):
        raise SystemExit(f"the notification centre did not open: {before}")
    centre = over()
    if not waited(pressed_away, 15, 1):
        raise SystemExit(f"no card of the notification centre took the press {centre}")
def pressed(app: Driven, folder: pathlib.Path) -> list[str]:
    started(app, folder)
    pid, hand, wrong = app.process.pid, Hand(), list[str]()
    notes = app.eval("const ws = orden.workspace, root = ws.activeSpace.root; return [await ws.noteFrom('Pressed', root), await ws.noteFrom('Beside', root)]", 30)
    if not isinstance(notes, list) or not all(notes):
        raise SystemExit(f"the notes to lead to were not made: {notes}")
    app.spawn("--quick-add")
    if not waited(lambda: len(documents_of(pid)) > 1, 60):
        raise SystemExit("the quick add, which keeps the app up without a window, did not open")
    notice = {"tag": "drive", "title": "Pressed by the drive", "body": "", "from": "", "silent": True, "lead": json.dumps({"to": "note", "path": notes[0]}), "reply": None}
    link = "orden://reminder?act=%s&id=00ff&n=00ff"
    shown = app.eval(f"await orden.invoke('notice_show', {{ notice: {json.dumps(notice)} }}); return true", 30)
    if shown is not True:
        raise SystemExit(f"the notification was not shown: {shown}")
    def paired() -> None:
        said = app.answer("", 30, "agent_pair", {"client": "Driver"})
        if said.get("status") != "needs_approval":
            raise SystemExit(f"a client that asks to connect was told {said}")
        card_pressed(hand)
    for name, press, leads in [("a notification", lambda: card_pressed(hand), notes[0]), ("a reminder", lambda: app.spawn(link % "open"), notes[1]), ("Done", lambda: app.spawn(link % "done"), None), ("a notice about an agent", paired, notes[1])]:
        kept = app.eval(f"const ws = orden.workspace; await ws.open({json.dumps(notes[1])}); ws.persist(); return await ws.persisted", 30)
        if kept is not True:
            raise SystemExit(f"the open tabs were not written down before the window went: {kept}")
        app.eval("await orden.invoke('tray_keep', { on: true }); await orden.invoke('quick_add_hide', { raise: false }); requestAnimationFrame(() => orden.invoke('plugin:window|destroy', { label: 'main' })); return true", 30)
        if waited(lambda: not documents_of(pid), 20) is not True or app.process.poll() is not None:
            raise SystemExit(f"the app is not in the tray without a window: windows {documents_of(pid)}, ended {app.process.poll()}")
        press()
        if leads is None:
            app.launched()
            if documents_of(pid):
                wrong.append(f"a press on {name} brought a window up: {hand.under()}")
            app.spawn()
        if not waited(lambda: bool(documents_of(pid)), 30):
            raise SystemExit(f"a press on {name} opened no window; the pointer {hand.under()}")
        if not waited(lambda: user32.GetForegroundWindow() in documents_of(pid), 10):
            wrong.append(f"the window a press on {name} opened is not in front: {hand.under()}")
        app.launched()
        if leads and app.until(f"return orden.workspace.active?.path === {json.dumps(leads)} || null", 30) is not True:
            wrong.append(f"the window a press on {name} opened shows {app.eval('return orden.workspace.active?.path')}, not {leads}")
        if app.until("return (await orden.invoke('notices_pressed')).length === 0 || null", 10) is not True:
            wrong.append(f"a press on {name} was still held after its window had it")
        print(f"a press on {name} without a window {'brought one up' if leads else 'loaded one that stayed hidden until Orden was opened'}", flush=True)
    stands = "(await orden.invoke('notices_up')).some((one) => one.lead === 'null')"
    if app.until(f"return {stands} || null", 10) is not True:
        wrong.append("the notice of a client that waits for its answer does not stand")
    press_on(app, ".pairing button", f"return !{stands}", words="Don’t allow")
    return wrong
def walk(app: Driven, args: argparse.Namespace) -> None:
    folder = reports_of(args.identifier)
    app.ends.append(lambda: emptied(folder))
    named_to_the_system(app, args.identifier)
    ways = [(way.name, lambda way=way: ending(app, folder, way)) for way in WAYS]
    for name, told in [("pressed from the tray", lambda: pressed(app, folder)), *ways, ("with a page that hangs", lambda: cut_short(app, folder))]:
        try:
            wrong = told()
        except (SystemExit, OSError) as error:
            wrong = [str(error)]
        ended(app.process)
        app.wrong += [f"{name}: {one}" for one in wrong]
    if not app.wrong:
        print("whatever window heard it first, tucked in the tray or with two windows, the session's end ran the app's quit, wrote what it held and kept what its engine was just given", flush=True)
if __name__ == "__main__":
    run(walk)
