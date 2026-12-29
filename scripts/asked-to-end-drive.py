from __future__ import annotations
import argparse
import http.server
import json
import os
import pathlib
import secrets
import signal
import subprocess
import sys
import threading
import time
from fresh_app import emptied, ended, fresh, reports_of
from native_app import Driven, Hand, box, middle, quit_as_a_person, run, stacks, to_screen, waited
ASKED = ["nl-NL"]
WITHIN = 10
SAID = "lifecycle: asked to end by the system, quitting"
CUT = "so Orden ended waiting for a window to close"
AGAIN = 20
SLOW = 2
WATCHED = 40
class Drive:
    def __init__(self, app: Driven, identifier: str) -> None:
        self.app, self.reports = app, reports_of(identifier)
    def start(self) -> int:
        assert self.app.config is not None
        fresh(self.app.config)
        emptied(self.reports)
        self.app.start()
        self.app.space("Ending")
        self.log, self.since = self.app.log()
        return self.app.process.pid
    def end(self) -> int | None:
        code = waited(self.over, WITHIN + 25, 0.05)
        ended(self.app.process)
        return None if code is None else self.app.process.returncode
    def over(self) -> str | None:
        return None if self.app.process.poll() is None else "ended"
    def logged(self) -> str:
        return self.log.read_bytes()[self.since :].decode("utf-8", "replace")
def group(pgid: int) -> list[str]:
    listed = subprocess.run(["ps", "-eo", "pid=,pgid=,stat=,args="], capture_output=True, text=True, check=False).stdout
    return [line.strip()[:200] for line in listed.splitlines() if len(line.split()) > 1 and line.split()[1] == str(pgid) and "Z" not in line.split()[2]]
def left(pgid: int, seconds: float) -> list[str]:
    since = time.monotonic()
    there, stayed = list[str](), list[str]()
    seen: dict[str, tuple[float, str]] = {}
    asked: list[threading.Thread] = []
    def told(one: str) -> None:
        said = stacks(int(one.split()[0]))
        print(f"::group::{one}\n{said}\n::endgroup::", flush=True)
    def gone() -> str | None:
        there[:], at = group(pgid), time.monotonic() - since
        seen.update({one.split()[0]: (at, one) for one in there})
        if at >= SLOW and not asked:
            asked.extend(threading.Thread(target=told, args=(one,), daemon=True) for one in there)
            for each in asked:
                each.start()
        if at >= seconds and not stayed:
            stayed.extend(there)
        return None if there else "ended"
    waited(gone, WATCHED)
    for each in asked:
        each.join(65)
    for pid, (at, one) in seen.items():
        if at >= SLOW:
            still = any(line.split()[0] == pid for line in there)
            print(f"{one}: {'still there' if still else 'last seen'} {at:.1f} s after the end", flush=True)
    return stayed
def names() -> list[str]:
    if not sys.platform.startswith("linux"):
        return []
    out = subprocess.run(
        ["dbus-send", "--session", "--dest=org.freedesktop.DBus", "--print-reply", "/org/freedesktop/DBus", "org.freedesktop.DBus.ListNames"],
        capture_output=True, text=True, check=False,
    ).stdout
    return [line.split('"')[1] for line in out.splitlines() if '"' in line and "orden" in line.lower()]
def ended_by(it: Drive, how: str, sig: signal.Signals | None, then: signal.Signals | None = None) -> list[str]:
    pid = it.start()
    it.app.spells(ASKED)
    at = time.monotonic()
    if sig is None:
        why = quit_as_a_person(it.app.process, 60)
        ended(it.app.process)
    else:
        if how.startswith("the group"):
            os.killpg(pid, sig)
            if then is not None:
                os.killpg(pid, then)
        else:
            it.app.process.send_signal(sig)
        code = it.end()
        why = None if code == 0 else f"ended with {code}"
    took = time.monotonic() - at
    wrong = [f"{how}: {why}"] if why else []
    if sig is not None and took > WITHIN:
        wrong.append(f"{how}: took {took:.2f} s, more than its {WITHIN} s")
    if ASKED not in (kept := it.app.dictionaries()):
        wrong.append(f"{how}: the dictionaries the engine was given just before the end are not in its preferences: {kept}")
    if sig is not None and SAID not in it.logged():
        wrong.append(f"{how}: the log does not say the app took the quit's road")
    if sig is None and SAID in it.logged():
        wrong.append(f"{how}: the log says a signal asked a person's quit")
    if found := sorted(one.name for one in it.reports.iterdir()):
        wrong.append(f"{how}: the crash report folder holds {found} after the end")
    if sys.platform != "win32" and (stayed := left(pid, 15)):
        wrong.append(f"{how}: processes of the app stayed 15 s after its end: {stayed}")
    if not wrong:
        print(f"{how}: ended with 0 after {took:.2f} s, the engine kept its change, no report, no process left", flush=True)
    return wrong
def killed(it: Drive) -> list[str]:
    pid = it.start()
    before = group(pid)
    os.kill(pid, signal.SIGKILL)
    it.end()
    if stayed := left(pid, 15):
        return [f"a kill of the app alone: of its {len(before)} processes these stayed 15 s: {stayed}"]
    print(f"a kill of the app alone: its {len(before)} processes all ended", flush=True)
    return []
def scoped(it: Drive) -> list[str]:
    how = "a session scope stopped with SendSIGHUP"
    unit = f"orden-asked-to-end-{secrets.token_hex(4)}"
    it.app.under = ["sudo", "-E", "systemd-run", "--scope", "--quiet", f"--unit={unit}", "-p", "SendSIGHUP=yes", f"--uid={os.getuid()}", f"--gid={os.getgid()}", "--"]
    it.start()
    it.app.under = []
    it.app.spells(ASKED)
    at = time.monotonic()
    stopped = subprocess.run(["sudo", "systemctl", "stop", f"{unit}.scope"], capture_output=True, text=True, check=False, timeout=60)
    code = it.end()
    took = time.monotonic() - at
    wrong = [] if code == 0 and stopped.returncode == 0 else [f"{how}: the stop said {stopped.returncode} {stopped.stderr.strip()[:200]} and the app ended with {code}"]
    if ASKED not in (kept := it.app.dictionaries()):
        wrong.append(f"{how}: the dictionaries the engine was given just before the end are not in its preferences: {kept}")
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
    pid = it.start()
    before = {one: ticks(one) for one in helpers(pid)}
    threading.Thread(target=lambda: it.app.eval("const until = Date.now() + 120000; while (Date.now() < until); return true", 150), daemon=True).start()
    if not waited(lambda: any(ticks(one) - was >= 100 for one, was in before.items()), 20):
        ended(it.app.process)
        return [f"{how}: no engine process of the app spun a second"]
    at = time.monotonic()
    os.killpg(pid, signal.SIGTERM)
    os.killpg(pid, signal.SIGHUP)
    code = it.end()
    took = time.monotonic() - at
    wrong = [] if code == 0 and WITHIN - 0.5 <= took <= WITHIN + 3 else [f"{how}: ended with {code} after {took:.2f} s, not with 0 after {WITHIN} s"]
    if CUT not in it.logged():
        wrong.append(f"{how}: the log does not say what the quit was still waiting for")
    try:
        leaving = json.loads((it.reports / "running.json").read_text(encoding="utf-8")).get("leaving")
    except (OSError, ValueError) as error:
        leaving = error
    if leaving is not True:
        wrong.append(f"{how}: the marker the cut quit left says leaving {leaving}, not true")
    if stayed := left(pid, 15):
        wrong.append(f"{how}: processes of the app stayed 15 s after its end: {stayed}")
    if not wrong:
        print(f"{how}: the app was ended after {took:.2f} s, said so in its log and had marked itself leaving", flush=True)
    return wrong
def once_asked(it: Drive, does: str) -> None:
    heard = f"const own = window.__TAURI_INTERNALS__; await own.invoke('plugin:event|listen', {{ event: 'orden://quit', target: {{ kind: 'Any' }}, handler: own.transformCallback(() => {{ {does} }}) }}); return true"
    if it.app.eval(heard, 20) is not True:
        raise SystemExit("the page could not listen for the quit")
def opened_late(it: Drive) -> list[str]:
    how = "a quit in which a window opens"
    it.start()
    once_asked(it, "void own.invoke('new_window')")
    at = time.monotonic()
    it.app.process.send_signal(signal.SIGTERM)
    code = it.end()
    took = time.monotonic() - at
    if code != 0 or took > WITHIN - 2 or CUT in it.logged():
        return [f"{how}: ended with {code} after {took:.2f} s, waiting for the window it did not know"]
    print(f"{how}: ended with 0 after {took:.2f} s", flush=True)
    return []
def tab_opened(it: Drive) -> list[str]:
    how = "a quit after a page opened a tab"
    it.start()
    heard: list[str] = []
    def answer(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
        heard.append(asked.path)
        return 200, {}, b"<!doctype html><title>a button</title><button onclick='window.open(\"/next\")' style='position:fixed;inset:0'>next</button>"
    tab = it.app.opened(it.app.site(answer).url)
    at, hand = to_screen(it.app)(*middle(box(it.app, tab))), Hand()
    def followed() -> bool | None:
        hand.click(*at)
        return waited(lambda: "/next" in heard or None, 2)
    if not waited(followed, 30):
        ended(it.app.process)
        return [f"{how}: a click on its button opened nothing, only {heard} was asked for"]
    at_end = time.monotonic()
    it.app.process.send_signal(signal.SIGTERM)
    code = it.end()
    took = time.monotonic() - at_end
    if code != 0 or took > WITHIN - 2:
        return [f"{how}: ended with {code} after {took:.2f} s"]
    print(f"{how}: ended with 0 after {took:.2f} s", flush=True)
    return []
def restart_cut(it: Drive) -> list[str]:
    how = "a restart whose page hangs"
    pid = it.start()
    once_asked(it, "const until = Date.now() + 120000; while (Date.now() < until);")
    at = time.monotonic()
    it.app.eval("void window.__TAURI_INTERNALS__.invoke('restart'); return true", 5)
    waited(it.over, WITHIN + 25, 0.05)
    took = time.monotonic() - at
    up = waited(lambda: it.app.after(pid), 60)
    code = it.end()
    if up:
        os.kill(up, signal.SIGTERM)
    stayed = left(pid, WITHIN + 5)
    if code != 0 or CUT not in it.logged() or not up or stayed:
        return [f"{how}: ended with {code} after {took:.2f} s, the next Orden is {up}, stayed {stayed}"]
    print(f"{how}: cut after {took:.2f} s, and Orden started again", flush=True)
    return []
def again(it: Drive) -> list[str]:
    for one in range(1, AGAIN + 1):
        try:
            pid = it.start()
        except (SystemExit, OSError) as error:
            listed = subprocess.run(["ps", "-eo", "pid,ppid,pgid,stat,args"], capture_output=True, text=True, check=False).stdout
            mine = [line for line in listed.splitlines() if "orden" in line.lower()]
            return [f"start {one} of {AGAIN} right after a SIGTERM to the group failed ({error}), exit {it.app.process.poll()}, names {names()}, processes {mine}"]
        held = names()
        os.killpg(pid, signal.SIGTERM)
        if (code := it.end()) != 0:
            return [f"start {one} of {AGAIN}: the group's SIGTERM ended the app with {code}"]
        if one == 1:
            print(f"again: while running the app held the bus names {held}; after its end {names()}", flush=True)
    print(f"again: {AGAIN} starts each right after a SIGTERM to the group all came up and ended with 0", flush=True)
    return []
def walk(app: Driven, args: argparse.Namespace) -> None:
    it = Drive(app, args.identifier)
    app.ends.append(lambda: emptied(it.reports))
    if sys.platform != "win32":
        for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
            app.wrong += ended_by(it, f"the group by {sig.name}", sig)
        app.wrong += ended_by(it, "the group by SIGTERM and SIGHUP at once", signal.SIGTERM, signal.SIGHUP)
        app.wrong += ended_by(it, "the app alone by SIGTERM", signal.SIGTERM)
    app.wrong += ended_by(it, "a person", None)
    if sys.platform != "win32":
        app.wrong += killed(it)
    if sys.platform.startswith("linux"):
        app.wrong += scoped(it) + hung(it) + opened_late(it) + tab_opened(it) + restart_cut(it) + again(it)
if __name__ == "__main__":
    run(walk)
