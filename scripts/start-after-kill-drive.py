from __future__ import annotations
import argparse
import json
import os
import pathlib
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from fresh_app import fresh, places
from native_app import App, _close_on_linux, _close_on_windows, config_of, endpoint, quit_as_a_person, waited

ROUNDS = 10
SPACE = "Kept through ends"
LOCKS = ("app.lock",)
ENDS = ("tree", "main", "unwaited", "quit") if sys.platform == "win32" else ("main", "group", "unwaited", "quit")
GONE = 90
STAYS = 20
QUITS = ("just asked to quit", "ending") * 10
class Drive:
    def __init__(self, exe: pathlib.Path, identifier: str, out: pathlib.Path) -> None:
        self.exe, self.out, self.count, self.quits, self.ends = exe, out, 0, [], {}
        self.config, self.data, self.logs = config_of(identifier), places(identifier)["local data"], {}
        self.spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-start-after-kill-"))
        self.env = {**os.environ, "ORDEN_SPACES_DIR": str(self.spaces)}
    def started(self, *args: str, fresh_secret: bool = True) -> tuple[subprocess.Popen[bytes], str]:
        secret = secrets.token_hex(32)
        if fresh_secret:
            (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
        self.count += 1
        log = open(self.out / f"app-{self.count}.log", "wb")
        process = subprocess.Popen([str(self.exe), *args], env=self.env, cwd=str(self.exe.parent), stdout=log, stderr=subprocess.STDOUT, start_new_session=sys.platform != "win32")
        self.logs[process.pid] = self.out / f"app-{self.count}.log"
        return process, secret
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
    def up(self, process: subprocess.Popen[bytes], secret: str) -> tuple[App | None, str]:
        try:
            app = endpoint(self.config, process.pid, secret, 20, 120, key=False)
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
        holder = self.data / "starts" / "holder"
        return holder.exists() and holder.read_text(encoding="utf-8").endswith("up")
    def others(self, pid: int) -> list[str]:
        if sys.platform == "win32":
            from probe_app import image_of, parents
            return [f"{one} (of {parent})" for one, parent in parents().items() if one != pid and image_of(one).lower() == self.exe.name.lower()]
        listed = subprocess.run(["ps", "-eo", "pid=,ppid=,stat=,args="], capture_output=True, text=True, check=False).stdout.splitlines()
        return [" ".join(one.split()[:3]) for one in listed if str(self.exe) in one and one.split()[0] != str(pid)]
    def stale(self) -> str:
        return f"held once the start had ended: {self.held() or 'nothing'}"
    def handed(self, when: str) -> str:
        first, secret = self.started()
        app, why = self.up(first, secret)
        if app is None:
            return f"no Orden came up to be quit: {why}"
        title = f"Handed {self.count}"
        page = self.spaces / f"{title}.html"
        page.write_text(f"<!doctype html><title>{title}</title><p>{title}", encoding="utf-8")
        if failed := asked_to_quit(first.pid):
            return failed
        if when == "ending" and not waited(lambda: not self.up_now(), GONE, 0.01):
            return f"the Orden asked to quit was not ending after {GONE} s"
        _, secret = self.started(str(page))
        try:
            first.wait(STAYS)
            later = endpoint(self.config, 0, secret, 20, 60, key=False)
        except subprocess.TimeoutExpired:
            later = app
        except SystemExit:
            print("the file came before the quit, so the next start has it", flush=True)
            next_one, secret = self.started()
            later, why = self.up(next_one, secret)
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
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--rounds", type=int, default=ROUNDS)
    parser.add_argument("--phases", default=",".join(one for one in ENDS if one != "quit"))
    args = parser.parse_args()
    phases = [one for one in args.phases.split(",") if one]
    if unknown := [one for one in phases if one not in ENDS]:
        raise SystemExit(f"no phase {unknown} here; the phases are {', '.join(ENDS)}")
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    drive = Drive(args.exe, args.identifier, args.out)
    fresh(drive.config)
    wrong: list[str] = []
    process, secret = drive.started()
    try:
        app, why = None, ""
        try:
            app = endpoint(drive.config, process.pid, secret, 20, 120, key=False)
        except SystemExit as error:
            why = str(error)
        made = app and app.until("return orden.workspace?.restored ? true : null", 90) and app.eval(f"await orden.workspace.addSpace({json.dumps(SPACE)}); return true", 60)
        if made is not True:
            raise SystemExit(f"::error::the first start made no space: {why or made}")
        if failed := quit_as_a_person(process):
            raise SystemExit(f"::error::the first start did not quit: {failed}")
        process, secret = drive.started()
        app, why = drive.up(process, secret)
        if app is None:
            raise SystemExit(f"::error::the start after a quit did not come up: {why}")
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
                process, secret = drive.started()
                app, why = drive.up(process, secret)
                watch.join(60)
                drive.ends.setdefault(how, []).extend(ended)
                if ending:
                    why = f"{ending}; {why}"
                if app is not None and not why:
                    came += 1
                    continue
                stale = drive.stale() if process.poll() is not None else "the start still runs"
                wrong.append(f"{how} {n}: {why}; held as it started: {held or 'nothing'}; other processes of the app: {others or 'none'}; {stale}")
                print(f"::error::{wrong[-1]}", flush=True)
                if process.poll() is None:
                    end(process, "tree" if sys.platform == "win32" else "group")
                process, secret = drive.started()
                app, why = drive.up(process, secret)
                if app is None:
                    raise SystemExit(f"::error::after {how} {n} no start came up: {why}")
            print(f"{how}: {came} of {args.rounds} starts at once after the end came up with their window and their space", flush=True)
            print(f"{how}: the Orden before ended at most {max(drive.ends.get(how) or [0]):.2f} s after it was ended", flush=True)
            if how == "quit" and drive.quits:
                print(f"quit: the Orden asked to quit ended in {', '.join(f'{one:.1f}' for one in drive.quits)} s", flush=True)
        second, _ = drive.started(fresh_secret=False)
        try:
            second.wait(60)
        except subprocess.TimeoutExpired:
            wrong.append(f"a start beside a running Orden did not end in 60 s: {drive.said()}")
        print(f"a start beside a running Orden ended with {second.poll()}: {drive.said() or 'it said nothing'}", flush=True)
        if second.poll() != 0:
            wrong.append(f"a start beside a running Orden ended with {second.poll()}, not 0")
        if process.poll() is not None or app is None or app.eval("return !!orden.workspace") is not True:
            wrong.append(f"the running Orden did not keep running beside the second start: {process.poll()}")
        if second.poll() is None:
            end(second, "tree" if sys.platform == "win32" else "group")
        if failed := quit_as_a_person(process):
            raise SystemExit(f"::error::the running Orden did not quit: {failed}")
        for when in QUITS:
            why = drive.handed(when)
            print(f"a file opened beside an Orden {when}: {why or 'it is shown'}", flush=True)
            if why:
                wrong.append(f"a file opened beside an Orden {when}: {why}")
    finally:
        if process.poll() is None:
            end(process, "tree" if sys.platform == "win32" else "group")
        shutil.rmtree(drive.spaces, ignore_errors=True)
    (args.out / "wrong.json").write_text(json.dumps(wrong, indent=1), encoding="utf-8")
    print(f"{len(wrong)} wrong", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
