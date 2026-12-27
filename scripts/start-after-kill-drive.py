from __future__ import annotations
import argparse
import contextlib
import json
import os
import pathlib
import signal
import subprocess
import sys
import threading
import time
from fresh_app import places
from native_app import App, Driven, _close_on_linux, _close_on_windows, endpoint, quit_as_a_person, run, still, waited

ROUNDS = 10
SPACE = "Kept through ends"
LOCKS = ("app.lock",)
ENDS = ("tree", "main", "unwaited", "quit") if sys.platform == "win32" else ("main", "group", "unwaited", "quit")
GONE = 90
STAYS = 20
QUITS = ("just asked to quit", "ending") * 10
class Drive:
    def __init__(self, app: Driven, identifier: str, out: pathlib.Path) -> None:
        self.app, self.identifier, self.out, self.count, self.quits, self.ends = app, identifier, out, 0, [], {}
        self.data, self.logs, self.begun = places(identifier)["local data"], {}, []
    def started(self, *args: str, armed: bool = True) -> subprocess.Popen[bytes]:
        if armed:
            self.app.arm()
        self.count += 1
        path = self.out / f"app-{self.count}.log"
        with open(path, "wb") as self.app.output:
            process = self.app.spawn(*args)
        self.logs[process.pid] = path
        self.begun.append(process)
        return process
    def cleared(self) -> None:
        for process in self.begun:
            if process.poll() is None:
                try:
                    still(f"Orden {process.pid} still ran", self.identifier, process.pid)
                finally:
                    end(process, "tree" if sys.platform == "win32" else "group")
    def found(self, pid: int, seconds: float = 120) -> App:
        assert self.app.config is not None
        return endpoint(self.app.config, pid, self.app.secret, 20, seconds, key=False)
    def gone(self, process: subprocess.Popen[bytes]) -> str:
        since = time.monotonic()
        try:
            process.wait(GONE)
        except subprocess.TimeoutExpired:
            running = self.others(0)
            last = self.logs[process.pid].read_text(encoding="utf-8", errors="replace").splitlines()[-15:]
            end(process, "tree" if sys.platform == "win32" else "group")
            return f"the Orden asked to quit still ran after {GONE} s, so it was killed (lxorb/orden-issues#2327); running then: {running}; its log ended: {' | '.join(last)}"
        self.quits.append(time.monotonic() - since)
        return "" if process.returncode == 0 else f"the Orden asked to quit ended with {process.returncode}"
    def said(self) -> str:
        lines = (self.out / f"app-{self.count}.log").read_text(encoding="utf-8", errors="replace").splitlines()
        return " | ".join(one for one in lines if one.startswith("orden:"))[-600:]
    def up(self, process: subprocess.Popen[bytes]) -> tuple[App | None, str]:
        try:
            app = self.found(process.pid)
        except SystemExit as why:
            return None, f"{why}; it said: {self.said() or 'nothing'}"
        shown = app.until("return (await window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'main' })) || null", 60)
        if shown is not True:
            return None, f"its window is not shown: {shown}"
        kept = app.until(f"return orden.workspace?.restored && orden.workspace.spaces.some((one) => one.name === {json.dumps(SPACE)}) || null", 60)
        if kept is not True:
            return None, f"the space made before is gone: {kept}"
        return app, ""
    def held(self) -> list[str]:
        return [name for name in LOCKS if (self.data / name).exists() and locked(self.data / name)]
    def up_now(self) -> bool:
        with contextlib.suppress(FileNotFoundError, PermissionError):
            return (self.data / "starts" / "holder").read_text(encoding="utf-8").endswith("up")
        return False
    def others(self, pid: int) -> list[str]:
        if sys.platform == "win32":
            from probe_app import image_of, parents
            return [f"{one} (of {parent})" for one, parent in parents().items() if one != pid and image_of(one).lower() == self.app.exe.name.lower()]
        listed = subprocess.run(["ps", "-eo", "pid=,ppid=,stat=,args="], capture_output=True, text=True, check=False).stdout.splitlines()
        return [" ".join(one.split()[:3]) for one in listed if str(self.app.exe) in one and one.split()[0] != str(pid)]
    def stale(self) -> str:
        return f"held once the start had ended: {self.held() or 'nothing'}"
    def handed(self, when: str) -> str:
        first = self.started()
        app, why = self.up(first)
        if app is None:
            return f"no Orden came up to be quit: {why}"
        title = f"Handed {self.count}"
        page = pathlib.Path(self.app.env["ORDEN_SPACES_DIR"]) / f"{title}.html"
        page.write_text(f"<!doctype html><title>{title}</title><p>{title}", encoding="utf-8")
        if failed := asked_to_quit(first.pid):
            return failed
        if when == "ending" and not waited(lambda: not self.up_now(), GONE, 0.01):
            return f"the Orden asked to quit was not ending after {GONE} s"
        self.started(str(page))
        try:
            first.wait(STAYS)
            later = self.found(0, 60)
        except subprocess.TimeoutExpired:
            later = app
        except SystemExit:
            print("the file came before the quit, so the next start has it", flush=True)
            later, why = self.up(self.started())
            if later is None:
                return f"no Orden came up after the quit: {why}"
        print(f"the Orden asked to quit {'stayed, with a new window' if later is app else 'ended'}", flush=True)
        shown = later.until(f"return orden.workspace?.tabs.some((tab) => tab.kind === 'web' && orden.pages.of(tab.id).title === {json.dumps(title)}) || null", 60)
        failed = asked_to_quit(later.pid)
        if not waited(lambda: not self.held(), GONE):
            return f"the Orden that came up did not end: {failed or self.held()}"
        return "" if shown is True else f"the Orden that came up does not show the file: {shown}"
def locked(path: pathlib.Path) -> bool:
    with open(path, "r+b") as one:
        if sys.platform == "win32":
            import ctypes
            import msvcrt
            from ctypes import wintypes
            class Overlapped(ctypes.Structure):
                _fields_ = [("Internal", ctypes.c_void_p), ("InternalHigh", ctypes.c_void_p), ("Offset", wintypes.DWORD), ("OffsetHigh", wintypes.DWORD), ("hEvent", wintypes.HANDLE)]
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            handle = wintypes.HANDLE(msvcrt.get_osfhandle(one.fileno()))
            place = Overlapped()
            if kernel32.LockFileEx(handle, 0x3, 0, 1, 0, ctypes.byref(place)):
                kernel32.UnlockFileEx(handle, 0, 1, 0, ctypes.byref(place))
                return False
            return True
        import fcntl
        try:
            fcntl.flock(one, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
        fcntl.flock(one, fcntl.LOCK_UN)
        return False
def asked_to_quit(pid: int) -> str:
    if sys.platform == "darwin":
        from AppKit import NSRunningApplication
        running = NSRunningApplication.runningApplicationWithProcessIdentifier_(pid)
        asked = running is not None and running.terminate()
    else:
        asked = (_close_on_windows if sys.platform == "win32" else _close_on_linux)(pid) > 0
    return "" if asked else "the Orden could not be asked to quit"
def end(process: subprocess.Popen[bytes], how: str) -> str:
    if how == "quit":
        return asked_to_quit(process.pid)
    if how == "unwaited":
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, check=False)
        else:
            os.kill(process.pid, signal.SIGKILL)
        return ""
    if how == "tree":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, check=False)
    elif how == "group":
        os.killpg(process.pid, signal.SIGKILL)
    elif sys.platform == "win32":
        subprocess.run(["taskkill", "/F", "/PID", str(process.pid)], capture_output=True, check=False)
    else:
        os.kill(process.pid, signal.SIGKILL)
    process.wait(30)
    return ""
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--rounds", type=int, default=ROUNDS)
    parser.add_argument("--phases", default=",".join(one for one in ENDS if one != "quit"))
def walk(app: Driven, args: argparse.Namespace) -> None:
    phases = [one for one in args.phases.split(",") if one]
    if unknown := [one for one in phases if one not in ENDS]:
        raise SystemExit(f"no phase {unknown} here; the phases are {', '.join(ENDS)}")
    args.out.mkdir(parents=True, exist_ok=True)
    drive = Drive(app, args.identifier, args.out)
    process = drive.started()
    first = drive.found(process.pid)
    made = first.until("return orden.workspace?.restored ? true : null", 90) and first.eval(f"await orden.workspace.addSpace({json.dumps(SPACE)}); return true", 60)
    if made is not True:
        raise SystemExit(f"the first start made no space: {made}")
    if failed := quit_as_a_person(process):
        raise SystemExit(f"the first start did not quit: {failed}")
    process = drive.started()
    up, why = drive.up(process)
    if up is None:
        raise SystemExit(f"the start after a quit did not come up: {why}")
    for how in phases:
        came = 0
        for n in range(1, args.rounds + 1):
            old, since, ended = process, time.monotonic(), []
            ending = end(old, how)
            watch = threading.Thread(target=lambda old=old, since=since, ended=ended: (old.wait(), ended.append(time.monotonic() - since)), daemon=True)
            watch.start()
            if how == "quit" and not ending:
                ending = drive.gone(old)
            held, others = drive.held(), drive.others(old.pid)
            process = drive.started()
            up, why = drive.up(process)
            watch.join(60)
            drive.ends.setdefault(how, []).extend(ended)
            if ending:
                why = f"{ending}; {why}"
            if up is not None and not why:
                came += 1
                continue
            stale = drive.stale() if process.poll() is not None else "the start still runs"
            app.wrong.append(f"{how} {n}: {why}; held as it started: {held or 'nothing'}; other processes of the app: {others or 'none'}; {stale}")
            print(f"::error::{app.wrong[-1]}", flush=True)
            if process.poll() is None:
                end(process, "tree" if sys.platform == "win32" else "group")
            process = drive.started()
            up, why = drive.up(process)
            if up is None:
                raise SystemExit(f"after {how} {n} no start came up: {why}")
        print(f"{how}: {came} of {args.rounds} starts at once after the end came up with their window and their space", flush=True)
        print(f"{how}: the Orden before ended at most {max(drive.ends.get(how) or [0]):.2f} s after it was ended", flush=True)
        if how == "quit" and drive.quits:
            print(f"quit: the Orden asked to quit ended in {', '.join(f'{one:.1f}' for one in drive.quits)} s", flush=True)
    second = drive.started(armed=False)
    try:
        second.wait(60)
    except subprocess.TimeoutExpired:
        app.wrong.append(f"a start beside a running Orden did not end in 60 s: {drive.said()}")
    print(f"a start beside a running Orden ended with {second.poll()}: {drive.said() or 'it said nothing'}", flush=True)
    if second.poll() != 0:
        app.wrong.append(f"a start beside a running Orden ended with {second.poll()}, not 0")
    if process.poll() is not None or up is None or up.eval("return !!orden.workspace") is not True:
        app.wrong.append(f"the running Orden did not keep running beside the second start: {process.poll()}")
    if second.poll() is None:
        end(second, "tree" if sys.platform == "win32" else "group")
    if failed := quit_as_a_person(process):
        raise SystemExit(f"the running Orden did not quit: {failed}")
    for when in QUITS:
        why = drive.handed(when)
        print(f"a file opened beside an Orden {when}: {why or 'it is shown'}", flush=True)
        if why:
            app.wrong.append(f"a file opened beside an Orden {when}: {why}")
            drive.cleared()
    print(f"{len(app.wrong)} wrong", flush=True)
if __name__ == "__main__":
    run(walk, asked)
