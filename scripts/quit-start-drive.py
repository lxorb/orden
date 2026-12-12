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
import time
from fresh_app import ended, fresh
from native_app import App, ask_to_quit, config_of, endpoint
said = importlib.import_module("said-invariants")
GAPS = (0.0, 0.05, 0.2, 1.0)
TRIES = 3
PATIENCE = 60.0
TABS = (
    "return orden.workspace.tabs.filter((t) => t.kind === 'web')"
    ".map((t) => { const p = orden.pages.of(t.id); return [p.url ?? '', p.title ?? ''] })"
)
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
def holds(app: App | None, title: str) -> str:
    if app is None:
        return "no endpoint"
    try:
        tabs = app.eval(TABS, 5)
    except BaseException as error:
        return f"no answer ({str(error)[:80]})"
    if not isinstance(tabs, list):
        return f"no tabs ({str(tabs)[:80]})"
    return "holds the file" if any(said == title for _, said in tabs) else f"no such tab among {len(tabs)} web tabs"
def tail(path: pathlib.Path, lines: int = 12) -> list[str]:
    try:
        text = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    return [said.unnamed(one)[:240] for one in text[-lines:] if one.strip()]
class Launched:
    def __init__(self, pid: int) -> None:
        self.pid = pid
        self.returncode: int | None = None
    def poll(self) -> int | None:
        try:
            os.kill(self.pid, 0)
        except OSError:
            self.returncode = -1
        return self.returncode
    def kill(self) -> None:
        if self.poll() is None:
            os.kill(self.pid, 9)
def others_of(exe: pathlib.Path, known: set[int]) -> list[int]:
    listed = subprocess.run(["ps", "-axo", "pid=,args="], capture_output=True, text=True, check=False, timeout=10).stdout
    found = []
    for line in listed.splitlines():
        pid, _, args = line.strip().partition(" ")
        if args.strip().startswith(str(exe)) and int(pid) not in known:
            found.append(int(pid))
    return found
def opened(exe: pathlib.Path, page: pathlib.Path, spaces: pathlib.Path, room: pathlib.Path, first: int, start: float) -> Launched | None:
    bundle = exe.parents[2]
    asked = subprocess.Popen(["open", "--env", f"ORDEN_SPACES_DIR={spaces}", "--stderr", str(room / "second.err"), "-a", str(bundle), str(page)], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    print(f"{stamp(start)} open -a {bundle.name} handed.html asked", flush=True)
    try:
        out, err = asked.communicate(timeout=20)
        print(f"{stamp(start)} open ended with {asked.returncode} {(out + err).decode(errors='replace').strip()[:200]}", flush=True)
    except subprocess.TimeoutExpired:
        asked.kill()
        print(f"{stamp(start)} open did not end in 20 s", flush=True)
    stop = time.monotonic() + 5
    while time.monotonic() < stop:
        found = others_of(exe, {first})
        if found:
            print(f"{stamp(start)} a second Orden process runs: pid {found[0]}", flush=True)
            return Launched(found[0])
        time.sleep(0.1)
    print(f"{stamp(start)} no second Orden process within 5 s after open", flush=True)
    return None
def stamp(start: float) -> str:
    return f"{time.monotonic() - start:7.3f} s"
def once(exe: pathlib.Path, identifier: str, gap: float, attempt: int, logs: pathlib.Path, how: str) -> str:
    config = config_of(identifier)
    fresh(config)
    shutil.rmtree(logs, ignore_errors=True)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    room = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-start-"))
    spaces, outside = room / "spaces", room / "outside"
    spaces.mkdir()
    outside.mkdir()
    title = f"handed page {int(gap * 1000)} ms {attempt}"
    page = outside / "handed.html"
    page.write_text(f"<!doctype html><title>{title}</title><p>{title}", encoding="utf-8")
    env = {**os.environ, "ORDEN_SPACES_DIR": str(spaces)}
    err = {"first": room / "first.err", "second": room / "second.err"}
    first = subprocess.Popen([str(exe)], env=env, cwd=str(outside), stdout=subprocess.DEVNULL, stderr=err["first"].open("wb"))
    second: subprocess.Popen[bytes] | Launched | None = None
    print(f"\n== gap {int(gap * 1000)} ms, try {attempt}", flush=True)
    try:
        app = endpoint(config, first.pid, secret, 8)
        ready = app.until("return orden.workspace && orden.workspace.tabs ? true : null", 60)
        print(f"first ready ({ready}) pid {first.pid}: {'; '.join(windows_of({'first': first.pid}))}", flush=True)
        start = time.monotonic()
        asked = ask_to_quit(first)
        print(f"{stamp(start)} first {asked}", flush=True)
        if gap:
            time.sleep(gap)
        if how == "open":
            second = opened(exe, page, spaces, room, first.pid, start)
        else:
            second = subprocess.Popen([str(exe), str(page)], env=env, cwd=str(outside), stdout=subprocess.DEVNULL, stderr=err["second"].open("wb"))
            print(f"{stamp(start)} second started pid {second.pid}", flush=True)
        if second is None:
            second = Launched(-1)
            second.returncode = -1
        pids = {"first": first.pid, "second": second.pid}
        ends: dict[str, str] = {}
        looks = (0.5, 2.0, 5.0, 15.0, 30.0)
        while time.monotonic() - start < PATIENCE:
            for name, process in (("first", first), ("second", second)):
                if name not in ends and process.poll() is not None:
                    ends[name] = f"ended {process.returncode} at {stamp(start)}"
                    print(f"{stamp(start)} {name} ended with {process.returncode}", flush=True)
            if looks and time.monotonic() - start >= looks[0]:
                looks = looks[1:]
                print(f"{stamp(start)} windows: {'; '.join(windows_of(pids))}", flush=True)
            if len(ends) == 2 or ("first" in ends and holds(endpoint_of(config, second.pid, secret), title) == "holds the file"):
                break
            time.sleep(0.1)
        for name in ("first", "second"):
            ends.setdefault(name, f"still running at {stamp(start)}")
        print(f"{stamp(start)} windows: {'; '.join(windows_of(pids))}", flush=True)
        where = {
            "first": holds(app, title) if first.poll() is None else "ended",
            "second": holds(endpoint_of(config, second.pid, secret), title) if second.poll() is None else "ended",
        }
        print(f"{stamp(start)} the file: first {where['first']}, second {where['second']}", flush=True)
    finally:
        for process in (first, second):
            if isinstance(process, Launched):
                process.kill()
            elif process is not None and process.poll() is None:
                ended(process)
    for name, path in err.items():
        for line in tail(path):
            print(f"  {name} stderr: {line}", flush=True)
    for path in sorted(logs.glob("*.log")) if logs.is_dir() else []:
        for line in tail(path, 25):
            print(f"  log {path.name}: {line}", flush=True)
    for path in sorted((logs / "crash-reports").glob("*.json")) if (logs / "crash-reports").is_dir() else []:
        print(f"  crash folder: {path.name}", flush=True)
    shutil.rmtree(room, ignore_errors=True)
    return verdict(ends, where)
def endpoint_of(config: pathlib.Path, pid: int, secret: str) -> App | None:
    try:
        return endpoint(config, pid, secret, 5, seconds=1, tell=False, key=False)
    except BaseException:
        return None
def verdict(ends: dict[str, str], where: dict[str, str]) -> str:
    first = "first ended" if ends["first"].startswith("ended") else "first stays"
    second = "second ended" if ends["second"].startswith("ended") else "second stays"
    if where["first"] == "holds the file":
        return f"{first} with the file; {second}"
    if where["second"] == "holds the file":
        return f"{first}; {second} with the file"
    return f"{first} ({where['first']}); {second} ({where['second']}); the file is nowhere"
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--how", choices=("exec", "open"), default="exec")
    args = parser.parse_args()
    if args.how == "open":
        import plistlib
        info = plistlib.loads((args.exe.parents[1] / "Info.plist").read_bytes())
        print(f"the bundle {args.exe.parents[2]} has the id {info.get('CFBundleIdentifier')}", flush=True)
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    logs = said.logs_of(args.identifier)
    table: list[tuple[float, int, str]] = []
    for gap in GAPS:
        for attempt in range(1, TRIES + 1):
            try:
                table.append((gap, attempt, once(args.exe, args.identifier, gap, attempt, logs, args.how)))
            except BaseException as error:
                table.append((gap, attempt, f"drive failed: {str(error)[:200]}"))
    print("\nTABLE", flush=True)
    for gap, attempt, result in table:
        print(f"TABLE {sys.platform} {args.how} gap {int(gap * 1000):5d} ms try {attempt}: {result}", flush=True)
    return 0
if __name__ == "__main__":
    raise SystemExit(main())
