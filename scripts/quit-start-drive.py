from __future__ import annotations
import argparse
import importlib
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from fresh_app import ended, fresh
from native_app import ask_to_quit, config_of, endpoint
said = importlib.import_module("said-invariants")
GAPS = (0.0, 0.05, 0.2, 1.0)
TRIES = 2
PATIENCE = 30.0
def windows_of(pids: dict[str, int]) -> list[str]:
    owners = {pid: name for name, pid in pids.items()}
    found: list[str] = []
    try:
        if sys.platform == "win32":
            import ctypes
            from ctypes import wintypes
            user32 = ctypes.WinDLL("user32", use_last_error=True)
            def each(hwnd: int, _lparam: int) -> bool:
                owner = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
                if owner.value in owners:
                    kind, title = ctypes.create_unicode_buffer(256), ctypes.create_unicode_buffer(256)
                    user32.GetClassNameW(hwnd, kind, 256)
                    user32.GetWindowTextW(hwnd, title, 256)
                    if user32.IsWindowVisible(hwnd) or kind.value in ("Tauri Window",) or title.value:
                        found.append(f"{owners[owner.value]}: [{kind.value}] {title.value!r} {'shown' if user32.IsWindowVisible(hwnd) else 'hidden'}")
                return True
            user32.EnumWindows(ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(each), 0)
        elif sys.platform == "darwin":
            import Quartz
            for one in Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionAll, Quartz.kCGNullWindowID) or []:
                pid = int(one.get("kCGWindowOwnerPID") or 0)
                if pid in owners and one.get("kCGWindowLayer") == 0:
                    found.append(f"{owners[pid]}: {one.get('kCGWindowName')!r} {'shown' if one.get('kCGWindowIsOnscreen') else 'hidden'}")
        else:
            from Xlib import X, display
            shown = display.Display()
            owner = shown.intern_atom("_NET_WM_PID")
            for window in shown.screen().root.query_tree().children:
                got = window.get_full_property(owner, X.AnyPropertyType)
                pid = int(got.value[0]) if got else 0
                if pid in owners:
                    viewable = window.get_attributes().map_state == X.IsViewable
                    found.append(f"{owners[pid]}: [{(window.get_wm_class() or ('', ''))[1]}] {window.get_wm_name()!r} {'shown' if viewable else 'hidden'}")
            shown.close()
    except Exception as error:
        found.append(f"windows not read: {error!r}")
    return found or ["no window"]
def tail(path: pathlib.Path, lines: int = 12) -> list[str]:
    try:
        text = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    return [said.unnamed(one)[:240] for one in text[-lines:] if one.strip()]
def told(path: pathlib.Path) -> list[str]:
    try:
        text = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    return [said.unnamed(one)[:240] for one in text if one.startswith("orden: 2")]
def data_of(identifier: str) -> pathlib.Path:
    home = pathlib.Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Application Support" / identifier
    if os.name == "nt":
        return pathlib.Path(os.environ.get("LOCALAPPDATA") or home / "AppData" / "Local") / identifier
    return pathlib.Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share") / identifier
def folder_freed(identifier: str, seconds: float) -> bool:
    path = data_of(identifier) / "app.lock"
    if not path.exists():
        return True
    done = threading.Event()
    def take() -> None:
        with path.open("r+b") as file:
            if sys.platform == "win32":
                import msvcrt
                while True:
                    try:
                        msvcrt.locking(file.fileno(), msvcrt.LK_LOCK, 1)
                        break
                    except OSError:
                        continue
                msvcrt.locking(file.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(file, fcntl.LOCK_EX)
                fcntl.flock(file, fcntl.LOCK_UN)
        done.set()
    threading.Thread(target=take, daemon=True).start()
    return done.wait(seconds)
LINGERED: list[int] = []
class Holder:
    def __init__(self, pid: int) -> None:
        self.pid = pid
def opened_by_the_system(exe: pathlib.Path, page: pathlib.Path, spaces: pathlib.Path) -> str:
    asked = subprocess.run(
        ["open", "--env", f"ORDEN_SPACES_DIR={spaces}", "-a", str(exe.parents[2]), str(page)],
        capture_output=True,
        timeout=20,
        check=False,
    )
    return f"open ended with {asked.returncode} {(asked.stdout + asked.stderr).decode(errors='replace').strip()[:200]}"
def holding(title: str) -> str:
    return (
        "return orden.workspace.tabs.filter((t) => t.kind === 'web')"
        f".some((t) => orden.pages.of(t.id).title === {json.dumps(title)}) ? true : null"
    )
def once(exe: pathlib.Path, identifier: str, attempt: int, logs: pathlib.Path, how: str, gap: float) -> str:
    config = config_of(identifier)
    fresh(config)
    shutil.rmtree(logs, ignore_errors=True)
    secret = secrets.token_hex(32)
    awaiting = json.dumps({"port": 0, "secret": secret, "eval": True})
    (config / "automation.json").write_text(awaiting, encoding="utf-8")
    room = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-start-"))
    spaces, outside = room / "spaces", room / "outside"
    spaces.mkdir()
    outside.mkdir()
    title = f"handed page {attempt}"
    page = outside / "handed.html"
    page.write_text(f"<!doctype html><title>{title}</title><p>{title}", encoding="utf-8")
    env = {**os.environ, "ORDEN_SPACES_DIR": str(spaces)}
    err = {"first": room / "first.err", "second": room / "second.err"}
    first = subprocess.Popen([str(exe)], env=env, cwd=str(outside), stdout=subprocess.DEVNULL, stderr=err["first"].open("wb"))
    second: subprocess.Popen[bytes] | None = None
    holder: Holder | None = None
    print(f"\n== try {attempt}, gap {gap * 1000:.0f} ms", flush=True)
    try:
        app = endpoint(config, first.pid, secret, 8)
        app.until("return orden.workspace && orden.workspace.tabs ? true : null", 60)
        (config / "automation.json").write_text(awaiting, encoding="utf-8")
        start = time.monotonic()
        print(f"{stamp(start)} first {ask_to_quit(first)}", flush=True)
        time.sleep(gap)
        if how == "open":
            print(f"{stamp(start)} {opened_by_the_system(exe, page, spaces)}", flush=True)
        else:
            second = subprocess.Popen([str(exe), str(page)], env=env, cwd=str(outside), stdout=subprocess.DEVNULL, stderr=err["second"].open("wb"))
        try:
            first.wait(PATIENCE)
        except subprocess.TimeoutExpired:
            held = app.until(holding(title), 30)
            print(f"{stamp(start)} first stays: {'; '.join(windows_of({'first': first.pid}))}", flush=True)
            return "first stays with the file" if held is True else "first stays without the file"
        print(f"{stamp(start)} first ended with {first.returncode}", flush=True)
        later = endpoint(config, 0, secret, 8, seconds=PATIENCE)
        holder = Holder(later.pid)
        held = later.until(holding(title), 60)
        print(f"{stamp(start)} pid {later.pid}: {'; '.join(windows_of({'later': later.pid}))}", flush=True)
        return "a later Orden with the file" if held is True else "a later Orden without the file"
    except BaseException as error:
        return f"the file is nowhere: {str(error)[:200]}"
    finally:
        for process in (first, second):
            if process is not None and process.poll() is None:
                ended(process)
        if holder is not None and holder.pid not in (first.pid, second.pid if second else 0):
            ask_to_quit(holder)
        if not folder_freed(identifier, 60):
            print(f"an Orden still holds the data folder 60 s after try {attempt}", flush=True)
            LINGERED.append(attempt)
        for name, path in err.items():
            for line in told(path) + tail(path):
                print(f"  {name} stderr: {line}", flush=True)
        for path in sorted(logs.glob("*.log")) if logs.is_dir() else []:
            for line in tail(path, 25):
                print(f"  log {path.name}: {line}", flush=True)
        shutil.rmtree(room, ignore_errors=True)
def stamp(start: float) -> str:
    return f"{time.monotonic() - start:7.3f} s"
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--how", choices=("exec", "open"), default="exec")
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    logs = said.logs_of(args.identifier)
    runs = [(gap, n) for gap in GAPS for n in range(TRIES)]
    table = [(attempt, gap, once(args.exe, args.identifier, attempt, logs, args.how, gap)) for attempt, (gap, _) in enumerate(runs, 1)]
    wrong = [f"try {attempt} gap {gap * 1000:.0f} ms: {result}" for attempt, gap, result in table if not result.endswith("with the file")]
    wrong += [f"try {attempt}: an Orden did not end after it" for attempt in LINGERED]
    for attempt, gap, result in table:
        print(f"TABLE {sys.platform} {args.how} gap {gap * 1000:.0f} ms try {attempt}: {result}", flush=True)
    for one in wrong:
        print(f"::error::a start made while Orden quits lost its file, {one}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
