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
import threading
import time
from typing import Any
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, quit_as_a_person, waited
said = importlib.import_module("said-invariants")
ASKED = ["nl-NL"]
WITHIN = 10
SAID = "lifecycle: asked to end by the system, quitting"
CUT = "so Orden ended waiting for a window to close"
AGAIN = 20
class Stop(Exception):
    pass
class Drive:
    def __init__(self, exe: pathlib.Path, identifier: str) -> None:
        self.exe, self.config = exe, config_of(identifier)
        self.reports = said.logs_of(identifier) / "crash-reports"
        self.spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-asked-to-end-spaces-"))
        self.process: subprocess.Popen[bytes] | None = None
        self.log: pathlib.Path | None = None
        self.since = 0
    def start(self, under: list[str] | None = None) -> App:
        self.stop()
        fresh(self.config)
        shutil.rmtree(self.reports, ignore_errors=True)
        self.reports.mkdir(parents=True, exist_ok=True)
        secret = secrets.token_hex(32)
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
        self.process = subprocess.Popen(
            [*(under or []), str(self.exe)],
            env={**os.environ, "ORDEN_SPACES_DIR": str(self.spaces)},
            start_new_session=sys.platform != "win32",
        )
        app = endpoint(self.config, self.process.pid, secret, 8)
        app.eval("if (!orden.workspace.spaces.length) await orden.workspace.addSpace('Ending'); return true", 60)
        root = app.until("const ws = orden.workspace, root = ws.activeSpace?.root; return root && ws.tree && ws.tree.path === root ? root : null", 60)
        if not isinstance(root, str):
            raise Stop(f"the app showed no space: {root}")
        log = app.eval("return await window.__TAURI_INTERNALS__.invoke('log_dir')", 20)
        self.log = pathlib.Path(log) if isinstance(log, str) else None
        self.since = self.log.stat().st_size if self.log and self.log.is_file() else 0
        return app
    def end(self, seconds: float) -> int | None:
        assert self.process is not None
        try:
            return self.process.wait(seconds)
        except subprocess.TimeoutExpired:
            return None
    def stop(self) -> None:
        if self.process is not None and self.process.poll() is None:
            ended(self.process)
        self.process = None
    def logged(self) -> str:
        try:
            return self.log.read_bytes()[self.since :].decode("utf-8", "replace") if self.log else ""
        except OSError:
            return ""
def group(pgid: int) -> list[str]:
    listed = subprocess.run(["ps", "-eo", "pid=,pgid=,stat=,args="], capture_output=True, text=True, check=False).stdout
    return [line.strip()[:200] for line in listed.splitlines() if len(line.split()) > 1 and line.split()[1] == str(pgid) and "Z" not in line.split()[2]]
def left(pgid: int, seconds: float) -> list[str]:
    return [] if waited(lambda: True if not group(pgid) else None, seconds) else group(pgid)
def names() -> list[str]:
    if not sys.platform.startswith("linux"):
        return []
    out = subprocess.run(
        ["dbus-send", "--session", "--dest=org.freedesktop.DBus", "--print-reply", "/org/freedesktop/DBus", "org.freedesktop.DBus.ListNames"],
        capture_output=True, text=True, check=False,
    ).stdout
    return [line.split('"')[1] for line in out.splitlines() if '"' in line and "orden" in line.lower()]
def dictionaries(config: pathlib.Path) -> list[Any]:
    found = []
    for path in sorted(config.rglob("Preferences")):
        try:
            kept = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        found.append(kept.get("spellcheck", {}).get("dictionaries"))
    return found
def ended_by(it: Drive, how: str, sig: signal.Signals | None, then: signal.Signals | None = None) -> list[str]:
    app = it.start()
    changed = app.eval(f"await window.__TAURI_INTERNALS__.invoke('spell_languages', {{ languages: {json.dumps(ASKED)} }}); return true", 30)
    if changed is not True:
        return [f"{how}: the engine was not asked for other dictionaries: {changed}"]
    assert it.process is not None
    pid = it.process.pid
    at = time.monotonic()
    if sig is None:
        why = quit_as_a_person(it.process, 60)
        code: int | None = it.process.returncode
    else:
        if how.startswith("the group"):
            os.killpg(pid, sig)
            if then is not None:
                os.killpg(pid, then)
        else:
            it.process.send_signal(sig)
        code = it.end(WITHIN + 25)
        why = None if code == 0 else f"ended with {code}"
    took = time.monotonic() - at
    it.stop()
    wrong = [f"{how}: {why}"] if why else []
    if sig is not None and took > WITHIN:
        wrong.append(f"{how}: took {took:.2f} s, more than its {WITHIN} s")
    if ASKED not in dictionaries(it.config):
        wrong.append(f"{how}: the dictionaries the engine was given just before the end are not in its preferences: {dictionaries(it.config)}")
    if sys.platform == "darwin" and sig is not None:
        if not wrong:
            print(f"{how}: ended with {code} after {took:.2f} s by the engine's own handler, and the engine kept its change", flush=True)
        return wrong
    if sig is not None and SAID not in it.logged():
        wrong.append(f"{how}: the log does not say the app took the quit's road")
    if sig is None and SAID in it.logged():
        wrong.append(f"{how}: the log says a signal asked a person's quit")
    found = sorted(one.name for one in it.reports.iterdir())
    if found:
        wrong.append(f"{how}: the crash report folder holds {found} after the end")
    if sys.platform != "win32" and (stayed := left(pid, 15)):
        wrong.append(f"{how}: processes of the app stayed 15 s after its end: {stayed}")
    if not wrong:
        print(f"{how}: ended with {code} after {took:.2f} s, the engine kept its change, no report, no process left", flush=True)
    return wrong
def killed(it: Drive) -> list[str]:
    it.start()
    assert it.process is not None
    pid = it.process.pid
    before = group(pid)
    os.kill(pid, signal.SIGKILL)
    it.end(30)
    it.stop()
    if stayed := left(pid, 15):
        return [f"a kill of the app alone: of its {len(before)} processes these stayed 15 s: {stayed}"]
    print(f"a kill of the app alone: its {len(before)} processes all ended", flush=True)
    return []
def scoped(it: Drive) -> list[str]:
    how = "a session scope stopped with SendSIGHUP"
    unit = f"orden-asked-to-end-{secrets.token_hex(4)}"
    under = ["sudo", "-E", "systemd-run", "--scope", "--quiet", f"--unit={unit}", "-p", "SendSIGHUP=yes", f"--uid={os.getuid()}", f"--gid={os.getgid()}", "--"]
    app = it.start(under)
    changed = app.eval(f"await window.__TAURI_INTERNALS__.invoke('spell_languages', {{ languages: {json.dumps(ASKED)} }}); return true", 30)
    if changed is not True:
        return [f"{how}: the engine was not asked for other dictionaries: {changed}"]
    at = time.monotonic()
    stopped = subprocess.run(["sudo", "systemctl", "stop", f"{unit}.scope"], capture_output=True, text=True, check=False, timeout=60)
    code = it.end(WITHIN + 25)
    took = time.monotonic() - at
    it.stop()
    wrong = [] if code == 0 and stopped.returncode == 0 else [f"{how}: the stop said {stopped.returncode} {stopped.stderr.strip()[:200]} and the app ended with {code}"]
    if ASKED not in dictionaries(it.config):
        wrong.append(f"{how}: the dictionaries the engine was given just before the end are not in its preferences: {dictionaries(it.config)}")
    if SAID not in it.logged():
        wrong.append(f"{how}: the log does not say the app took the quit's road")
    if not wrong:
        print(f"{how}: ended with 0 after {took:.2f} s and the engine kept its change", flush=True)
    return wrong
def helpers(pgid: int) -> list[int]:
    return [int(line.split()[0]) for line in group(pgid) if "--type=" in line]
def ticks(pid: int) -> int:
    try:
        fields = pathlib.Path(f"/proc/{pid}/stat").read_text(encoding="utf-8").rsplit(")", 1)[1].split()
    except (OSError, IndexError):
        return 0
    return int(fields[11]) + int(fields[12])
def hung(it: Drive) -> list[str]:
    how = "a quit whose page hangs"
    app = it.start()
    assert it.process is not None
    pid = it.process.pid
    before = {one: ticks(one) for one in helpers(pid)}
    threading.Thread(target=lambda: app.eval("const until = Date.now() + 120000; while (Date.now() < until); return true", 150), daemon=True).start()
    if not waited(lambda: True if any(ticks(one) - was >= 100 for one, was in before.items()) else None, 20):
        return [f"{how}: no engine process of the app spun a second"]
    at = time.monotonic()
    os.killpg(pid, signal.SIGTERM)
    os.killpg(pid, signal.SIGHUP)
    code = it.end(WITHIN + 25)
    took = time.monotonic() - at
    it.stop()
    wrong = [] if code == 0 and WITHIN - 0.5 <= took <= WITHIN + 3 else [f"{how}: ended with {code} after {took:.2f} s, not with 0 after {WITHIN} s"]
    if CUT not in it.logged():
        wrong.append(f"{how}: the log does not say what the quit was still waiting for")
    marker = it.reports / "running.json"
    try:
        leaving = json.loads(marker.read_text(encoding="utf-8")).get("leaving")
    except (OSError, ValueError):
        leaving = None
    if leaving is not True:
        wrong.append(f"{how}: the marker the cut quit left says leaving {leaving}, not true")
    if stayed := left(pid, 15):
        wrong.append(f"{how}: processes of the app stayed 15 s after its end: {stayed}")
    if not wrong:
        print(f"{how}: the app was ended after {took:.2f} s, said so in its log and had marked itself leaving", flush=True)
    return wrong
def again(it: Drive) -> list[str]:
    for one in range(AGAIN):
        try:
            it.start()
        except (Stop, SystemExit, ConnectionError, OSError) as error:
            code = it.process.poll() if it.process else None
            it.stop()
            return [f"start {one + 1} of {AGAIN} right after a SIGTERM to the group failed ({error}), exit {code}, names {names()}, processes {subprocess.run(['ps', '-eo', 'pid,ppid,pgid,stat,args'], capture_output=True, text=True, check=False).stdout[-3000:]}"]
        assert it.process is not None
        held = names()
        os.killpg(it.process.pid, signal.SIGTERM)
        code = it.end(WITHIN + 25)
        it.stop()
        if code != 0:
            return [f"start {one + 1} of {AGAIN}: the group's SIGTERM ended the app with {code}"]
        if one == 0:
            print(f"again: while running the app held the bus names {held}; after its end {names()}", flush=True)
    print(f"again: {AGAIN} starts each right after a SIGTERM to the group all came up and ended with 0", flush=True)
    return []
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    it = Drive(args.exe, args.identifier)
    aside = pathlib.Path(tempfile.mkdtemp(prefix="orden-asked-to-end-reports-"))
    if it.reports.is_dir():
        shutil.copytree(it.reports, aside, dirs_exist_ok=True)
    wrong: list[str] = []
    try:
        if sys.platform == "win32":
            wrong += ended_by(it, "a person", None)
        else:
            ending = (signal.SIGTERM,) if sys.platform == "darwin" else (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)
            for sig in ending:
                wrong += ended_by(it, f"the group by {sig.name}", sig)
            if sys.platform.startswith("linux"):
                wrong += ended_by(it, "the group by SIGTERM and SIGHUP at once", signal.SIGTERM, signal.SIGHUP)
            wrong += ended_by(it, "the app alone by SIGTERM", signal.SIGTERM)
            wrong += ended_by(it, "a person", None)
            wrong += killed(it)
            if sys.platform.startswith("linux"):
                wrong += scoped(it)
                wrong += hung(it)
                wrong += again(it)
    except Stop as stop:
        wrong.append(str(stop))
    finally:
        it.stop()
        shutil.rmtree(it.spaces, ignore_errors=True)
        shutil.rmtree(it.reports, ignore_errors=True)
        it.reports.mkdir(parents=True, exist_ok=True)
        shutil.copytree(aside, it.reports, dirs_exist_ok=True)
        shutil.rmtree(aside, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
