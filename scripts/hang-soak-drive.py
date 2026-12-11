"""Does Orden keep answering through a long day of work? Windows only. #2005

A probe works for --minutes: notes written, web pages opened and closed, tabs switched by
key and by click, terminals flooded, the window reloaded, minimised, resized, and told the
machine slept and woke. The window is watched the whole time as Explorer does (WM_NULL with
SendMessageTimeout, IsHungAppWindow) and its page by a cheap automation verb a second.

The probe sends its crash reports to a local stand-in for the service, so what it would have
sent is kept. When the window or the page stops answering for --most seconds, the stacks of
Orden and its pages are written by cdb, then the app is
ended as Task Manager would and started again, and its report of the hang is read back.

It starts with three drills: the window's thread held, the page held, and a hold ended by a kill.
Each must come back as a report with stacks, or the watch itself is broken.

With --work switching it does nothing but switch, as fast as a person can and faster, between
the tabs of pane-front-drive.py: two notes, a busy terminal and two web tabs, by the strip, by
Ctrl+Tab and through the overview. Ten seconds unanswered is a hang there. #1745

    python scripts/hang-soak-drive.py --exe <probe orden.exe> --identifier <probe id> --out <folder> [--minutes 40] [--seed 1] [--work switching]
"""
from __future__ import annotations
import argparse
import ctypes
import http.server
import importlib
import json
import os
import pathlib
import random
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from ctypes import wintypes
from typing import Any, Callable

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fresh_app import ended, fresh  # noqa: E402
from native_app import App, at_prompt, config_of, endpoint, shells_ended  # noqa: E402
from probe_app import main_window  # noqa: E402
import tab_press  # noqa: E402

perf = importlib.import_module("overview-perf-drive")
switch = importlib.import_module("tab-switch-drive")
front = importlib.import_module("pane-front-drive")
API_PORT = 47290
u32 = ctypes.WinDLL("user32", use_last_error=True) if sys.platform == "win32" else None
TOLD = """
const was = localStorage.getItem('orden:crash-reports')
localStorage.setItem('orden:crash-reports-told', 'true')
localStorage.setItem('orden:crash-reports', 'true')
for (const sheet of document.querySelectorAll('.orden-screen.sheet[role="dialog"]')) sheet.querySelector('button[data-lands]')?.click()
return was === 'true' ? 'kept' : 'changed'
"""
def service(out: pathlib.Path) -> http.server.ThreadingHTTPServer:
    kept = out / "sent"
    kept.mkdir(parents=True, exist_ok=True)
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_: Any) -> None:
            pass
        def answer(self, code: int, body: dict[str, Any]) -> None:
            said = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("content-type", "application/json")
            self.send_header("access-control-allow-origin", "*")
            self.send_header("access-control-allow-headers", "*")
            self.send_header("content-length", str(len(said)))
            self.end_headers()
            self.wfile.write(said)
        def do_OPTIONS(self) -> None:  # noqa: N802 - the standard library's name
            self.answer(204, {})
        def do_GET(self) -> None:  # noqa: N802 - the standard library's name
            self.answer(404, {"error": "not here"})
        def do_POST(self) -> None:  # noqa: N802 - the standard library's name
            body = self.rfile.read(int(self.headers.get("content-length") or 0))
            if self.path.rstrip("/") == "/v1/crashes":
                try:
                    report = json.loads(body)
                    (kept / f"{report.get('kind', 'x')}-{report.get('id', secrets.token_hex(4))}.json").write_bytes(body)
                    print(f"sent: {report.get('kind')}: {report.get('summary')}", flush=True)
                    self.answer(200, {"ok": True, "id": report.get("id")})
                except ValueError:
                    self.answer(400, {"error": "not json"})
                return
            self.answer(404, {"error": "not here"})
    server = http.server.ThreadingHTTPServer(("127.0.0.1", API_PORT), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server
class Watch(threading.Thread):
    def __init__(self, pid: int, app: App) -> None:
        super().__init__(daemon=True)
        self.pid, self.app = pid, app
        self.hwnd = 0
        self.stopped = False
        self.pump_since: float | None = None
        self.page_since: float | None = None
        self.asked: float | None = None
        self.worst = {"pump": 0.0, "page": 0.0, "hung_flag": 0.0}
        self.flag_since: float | None = None
        self.paused = False
        threading.Thread(target=self.pages, daemon=True).start()
    def run(self) -> None:
        assert u32 is not None
        while not self.stopped:
            time.sleep(0.25)
            if self.paused:
                self.pump_since = self.flag_since = None
                continue
            if not self.hwnd or not u32.IsWindow(self.hwnd):
                self.hwnd = main_window(self.pid)
                continue
            result = ctypes.c_size_t()
            started = time.monotonic()
            sent = u32.SendMessageTimeoutW(self.hwnd, 0, 0, 0, 0, 2000, ctypes.byref(result))
            now = time.monotonic()
            if sent:
                self.pump_since = None
            elif self.pump_since is None:
                self.pump_since = started
            if self.pump_since is not None:
                self.worst["pump"] = max(self.worst["pump"], now - self.pump_since)
            if u32.IsHungAppWindow(self.hwnd):
                self.flag_since = self.flag_since or now
                self.worst["hung_flag"] = max(self.worst["hung_flag"], now - self.flag_since)
            else:
                self.flag_since = None
    def pages(self) -> None:
        while not self.stopped:
            if self.paused:
                self.page_since = None
                time.sleep(0.5)
                continue
            self.asked = asked = time.monotonic()
            said = self.app.answer("return 1", 60)
            self.asked = None
            took = time.monotonic() - asked
            if said.get("value") == 1:
                self.page_since = None
            else:
                self.page_since = self.page_since or asked
                self.worst["page"] = max(self.worst["page"], time.monotonic() - self.page_since)
            self.worst["page"] = max(self.worst["page"], took)
            time.sleep(max(0.0, 1.0 - took))
    def late(self) -> tuple[str, float]:
        now = time.monotonic()
        pump = now - self.pump_since if self.pump_since else 0.0
        since = self.page_since or self.asked
        page = now - since if since and not self.paused else 0.0
        return ("window", pump) if pump >= page else ("page", page)
def forward(pid: int) -> None:
    assert u32 is not None
    hwnd = main_window(pid)
    if hwnd:
        u32.keybd_event(0x12, 0, 0, 0)
        u32.SetForegroundWindow(hwnd)
        u32.keybd_event(0x12, 0, 2, 0)
def cdb() -> pathlib.Path | None:
    roots = [os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), os.environ.get("ProgramFiles", r"C:\Program Files")]
    arch = "arm64" if os.environ.get("PROCESSOR_ARCHITECTURE", "").upper() == "ARM64" else "x64"
    for root in roots:
        found = pathlib.Path(root) / "Windows Kits" / "10" / "Debuggers" / arch / "cdb.exe"
        if found.is_file():
            return found
    return None
def renderers(pid: int) -> list[tuple[int, str]]:
    said = subprocess.run(
        ["powershell", "-NoProfile", "-Command",
         f"Get-CimInstance Win32_Process -Filter 'ParentProcessId={pid}' | ForEach-Object {{ \"$($_.ProcessId)`t$($_.CommandLine)\" }}"],
        capture_output=True, text=True, check=False, timeout=60,
    ).stdout
    found = []
    for line in said.splitlines():
        child, _, line_said = line.partition("\t")
        kind = next((part.split("=", 1)[1] for part in line_said.split() if part.startswith("--type=")), "")
        if child.strip().isdigit():
            found.append((int(child), kind or "?"))
    return found
def stacks(pid: int, exe: pathlib.Path, into: pathlib.Path) -> None:
    debugger = cdb()
    if debugger is None:
        into.write_text("no cdb on this machine\n", encoding="utf-8")
        return
    symbols = f"srv*{tempfile.gettempdir()}\\symbols*https://msdl.microsoft.com/download/symbols;{exe.parent}"
    with open(into, "w", encoding="utf-8") as kept:
        for one, kind in [(pid, "orden"), *renderers(pid)]:
            kept.write(f"==== {one} {kind}\n")
            kept.flush()
            try:
                said = subprocess.run(
                    [str(debugger), "-pv", "-p", str(one), "-y", symbols, "-c", ".reload /f orden.exe; ~*kn 48; q"],
                    capture_output=True, text=True, check=False, timeout=900,
                )
                kept.write(said.stdout[-200_000:])
            except subprocess.TimeoutExpired:
                kept.write("cdb took too long\n")
class Run:
    def __init__(self, args: argparse.Namespace, url: str) -> None:
        self.args, self.url = args, url
        self.config = config_of(args.identifier)
        self.spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-soak-"))
        self.log = open(args.out / "app.log", "ab")
        self.process: subprocess.Popen[bytes] | None = None
        self.app: App | None = None
        self.watch: Watch | None = None
        self.hangs: list[dict[str, Any]] = []
        self.starts = 0
    def reports(self) -> pathlib.Path:
        return self.config / "logs" if (self.config / "logs").exists() else pathlib.Path(os.environ["LOCALAPPDATA"]) / self.args.identifier / "logs"
    def stuck(self, why: str) -> SystemExit:
        assert self.process is not None
        stacks(self.process.pid, self.args.exe, self.args.out / "start-stacks.txt")
        return SystemExit(why)
    def start(self) -> App:
        secret = secrets.token_hex(32)
        self.config.mkdir(parents=True, exist_ok=True)
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True, "pid": 0}), encoding="utf-8")
        environment = {
            **os.environ,
            "ORDEN_SPACES_DIR": str(self.spaces),
            "ORDEN_CRASH_DRILL": "1",
        }
        self.process = subprocess.Popen([str(self.args.exe)], env=environment, cwd=str(self.args.exe.parent), stdout=self.log, stderr=subprocess.STDOUT)
        self.app = endpoint(self.config, self.process.pid, secret, 30)
        self.starts += 1
        if self.app.until("return orden.workspace ? true : null", 120) is not True:
            raise self.stuck("the app's interface never came up")
        if self.app.eval(TOLD) == "changed":
            self.app.eval("setTimeout(() => location.reload(), 50); return true")
            time.sleep(3)
            if self.app.until("return orden.workspace ? true : null", 120) is not True:
                raise self.stuck("the app's interface never came back after a reload")
        self.app.eval(TOLD)
        self.watch = Watch(self.process.pid, self.app)
        self.watch.start()
        return self.app
    def kill(self) -> None:
        if self.watch:
            self.watch.stopped = True
        if self.process is not None:
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(self.process.pid)], capture_output=True, check=False)
            try:
                self.process.wait(30)
            except subprocess.TimeoutExpired:
                pass
        self.process = None
    def stop(self) -> None:
        if self.watch:
            self.watch.stopped = True
        if self.process is not None:
            ended(self.process, gentle=True)
        self.process = None
    def keep_reports(self, into: pathlib.Path) -> None:
        logs = self.reports()
        into.mkdir(parents=True, exist_ok=True)
        if (logs / "crash-reports").exists():
            shutil.copytree(logs / "crash-reports", into / "crash-reports", dirs_exist_ok=True)
        for name in ("orden.log", "orden.log.1"):
            if (logs / name).exists():
                shutil.copy2(logs / name, into / name)
    def hung(self, what: str, held: float, doing: str) -> None:
        assert self.process is not None
        number = len(self.hangs) + 1
        into = self.args.out / f"hang-{number}"
        into.mkdir(parents=True, exist_ok=True)
        print(f"::error::hang {number}: the {what} did not answer for {held:.0f} s, while {doing}", flush=True)
        stacks(self.process.pid, self.args.exe, into / "stacks.txt")
        self.keep_reports(into / "before")
        self.hangs.append({"what": what, "held": round(held), "doing": doing})
        self.kill()
        time.sleep(3)
        self.start()
        time.sleep(20)
        self.keep_reports(into / "after")
        sent = sorted((self.args.out / "sent").glob("*.json"))
        print(f"hang {number}: {len(sent)} reports sent so far", flush=True)
    def checked(self, doing: str) -> bool:
        if not self.watch:
            return True
        what, held = self.watch.late()
        if held >= self.args.most:
            self.hung(what, held, doing)
            return False
        return True
def drill(run: Run) -> list[str]:
    app = run.app
    assert app is not None and run.watch is not None
    failed = []
    sent = run.args.out / "sent"
    def wait_for(kinds: str, words: str, seconds: float) -> dict[str, Any] | None:
        stop = time.monotonic() + seconds
        while time.monotonic() < stop:
            if run.app is not None:
                run.app.answer(TOLD, 5)
            for one in sorted(one for kind in kinds.split() for one in sent.glob(f"{kind}-*.json")):
                report = json.loads(one.read_text(encoding="utf-8"))
                if words in json.dumps(report) and one.name not in seen:
                    seen.add(one.name)
                    return report
            time.sleep(1)
        return None
    seen: set[str] = set()
    run.watch.paused = True
    app.eval("window.__TAURI_INTERNALS__.invoke('crash_drill', { what: 'freeze' }); return true")
    report = wait_for("freeze", "did not answer", 90)
    if not report or not any(one.get("main") and len(one.get("frames", [])) >= 3 for one in report.get("threads", [])):
        failed.append(f"a held window thread came back as {json.dumps(report)[:400] if report else 'no report'}")
    else:
        print(f"drill freeze: {report['summary']}; main thread {len(next(one for one in report['threads'] if one.get('main'))['frames'])} frames", flush=True)
    time.sleep(3)
    app.eval("window.__TAURI_INTERNALS__.invoke('crash_drill', { what: 'hang' }); return true")
    report = wait_for("freeze engine", "page", 90)
    if not report:
        failed.append("a held page came back with no report")
    else:
        print(f"drill page: {report['kind']}: {report['summary']}; script: {(report.get('stack') or 'none')[:300]}", flush=True)
    time.sleep(3)
    app.answer("window.__TAURI_INTERNALS__.invoke('crash_drill', { what: 'freeze' }); return true", 2)
    time.sleep(9)
    run.kill()
    time.sleep(2)
    run.start()
    report = wait_for("freeze", "did not answer", 90)
    if not report or report.get("killed") is not True:
        failed.append(f"a hold ended by a kill came back as {json.dumps(report)[:400] if report else 'no report'}")
    else:
        print(f"drill kill: {report['summary']}, killed", flush=True)
    for one in failed:
        print(f"::error::drill: {one}", flush=True)
    return failed
FAIL_ONCE = """
const was = window.fetch
let failed = false
window.fetch = function (input, ...rest) {
  const url = String(typeof input === 'string' ? input : input && input.url)
  if (!failed && url.includes('ipc.localhost')) {
    failed = true
    window.fetch = was
    return Promise.reject(new TypeError('Failed to fetch'))
  }
  return was.call(this, input, ...rest)
}
window.__TAURI_INTERNALS__.invoke('crash_reports_waiting').catch(() => undefined)
return true
"""
def fallback(run: Run) -> list[str]:
    app = run.app
    assert app is not None and run.watch is not None
    print("fallback: one IPC fetch fails, so the page sends every later call by postMessage", flush=True)
    app.eval(FAIL_ONCE, 30)
    time.sleep(2)
    tabs = app.eval("return orden.workspace.tabs.map((one) => ({ id: one.id, kind: one.kind }))", 30) or []
    for tab in (tabs if isinstance(tabs, list) else [])[:6]:
        app.eval(f"orden.workspace.activate({json.dumps(tab['id'])}); return true", 30)
        stop = time.monotonic() + 3
        while time.monotonic() < stop:
            time.sleep(0.5)
            what, held = run.watch.late()
            if held >= run.args.most:
                run.hung(what, held, "calls sent by postMessage")
                return [f"the {what} stopped answering once calls went by postMessage"]
    print("fallback: the window answered every switch", flush=True)
    return []
STEPS = ("note", "web", "web", "close", "switch", "switch", "keys", "terminal", "reload", "size", "sleep", "canvas", "explorer")
def step(run: Run, rng: random.Random, name: str) -> None:
    app = run.app
    assert app is not None and run.process is not None
    tabs = app.eval("return orden.workspace.tabs.map((one) => ({ id: one.id, kind: one.kind }))", 30)
    tabs = tabs if isinstance(tabs, list) else []
    if name == "note":
        app.eval(perf.NOTE + f"orden.workspace.openBlank('Soak {rng.randint(1, 10**6)}', note('Soak', {rng.randint(1, 999)})); return true", 30)
    elif name == "web":
        url = rng.choice([f"{run.url}page/{rng.randint(1, 6)}", "https://en.wikipedia.org/wiki/Special:Random", "https://example.com/", "about:blank"])
        app.eval(f"orden.workspace.openPage({json.dumps(url)}); return true", 30)
    elif name == "close" and len(tabs) > 3:
        app.eval(f"orden.workspace.close({json.dumps(rng.choice(tabs)['id'])}, false); return true", 30)
    elif name == "switch" and tabs:
        if rng.random() < 0.5:
            app.eval(f"orden.workspace.activate({json.dumps(rng.choice(tabs)['id'])}); return true", 30)
        else:
            forward(run.process.pid)
            for _ in range(rng.randint(1, 6)):
                switch.press(["ctrl", "tab"])
                time.sleep(rng.choice([0.05, 0.2, 0.6]))
    elif name == "keys":
        app.eval(
            "const field = document.querySelector('.cm-content[contenteditable=true]'); if (!field) return false;"
            f" field.focus(); document.execCommand('insertText', false, {json.dumps(' soak words ' * rng.randint(1, 40))}); return true",
            30,
        )
    elif name == "terminal":
        if sum(1 for one in tabs if one["kind"] == "terminal") < 3:
            app.eval(
                "const ws = orden.workspace; const root = ws.activeSpace ? ws.activeSpace.root : null;"
                " ws.openUnsaved('terminal', JSON.stringify({ shell: 'powershell', folder: root, key: 'soak-' + Date.now() }), 'Terminal'); return true",
                30,
            )
            at_prompt(app.eval, 30)
        lines = rng.choice(["1..4000 | % { \"soak line $_\" }", "Get-ChildItem C:\\Windows\\System32 | Select-Object -First 400", "ping -n 3 127.0.0.1"])
        app.eval(
            "const field = [...document.querySelectorAll('.xterm-helper-textarea')].find((one) => one.closest('.xterm')?.offsetParent !== null);"
            f" field && field.dispatchEvent(new InputEvent('input', {{ data: {json.dumps(lines + chr(13))}, inputType: 'insertText', bubbles: true }})); return !!field",
            30,
        )
    elif name == "reload" and rng.random() < 0.3:
        app.eval("setTimeout(() => location.reload(), 50); return true", 30)
        time.sleep(4)
        app.until("return orden.workspace ? true : null", 60)
    elif name == "size" and u32 is not None:
        hwnd = main_window(run.process.pid)
        if hwnd:
            how = rng.choice(["min", "max", "narrow", "wide"])
            if how == "min":
                u32.ShowWindow(hwnd, 6)
                time.sleep(rng.choice([0.5, 3, 10]))
                u32.ShowWindow(hwnd, 9)
            elif how == "max":
                u32.ShowWindow(hwnd, 3)
                time.sleep(1)
                u32.ShowWindow(hwnd, 9)
            else:
                u32.SetWindowPos(hwnd, 0, 40, 40, 520 if how == "narrow" else 1500, 700, 0x0004)
    elif name == "sleep" and u32 is not None and rng.random() < 0.3:
        hwnd = main_window(run.process.pid)
        if hwnd:
            u32.SendMessageTimeoutW(hwnd, 0x0218, 4, 0, 0, 5000, None)
            time.sleep(rng.choice([2, 10, 30]))
            u32.SendMessageTimeoutW(hwnd, 0x0218, 0x12, 0, 0, 5000, None)
            u32.SendMessageTimeoutW(hwnd, 0x0218, 7, 0, 0, 5000, None)
    elif name == "canvas" and rng.random() < 0.3:
        app.eval("orden.workspace.openUnsaved('canvas', '', 'Canvas'); return true", 30)
    elif name == "explorer" and rng.random() < 0.2:
        app.eval(
            "orden.workspace.openUnsaved('explorer', JSON.stringify({ folder: 'C:\\\\Windows\\\\System32' }), 'Explorer'); return true",
            30,
        )
WAYS = ("told", "pressed", "pressed", "rested", "slipped", "keyed", "overview", "overview", "burst", "burst", "burst")
def switched(drive: Any, rng: random.Random, way: str) -> None:
    names = list(drive.tabs)
    if way == "told":
        drive.told(rng.choice(names))
    elif way == "keyed":
        drive.keyed()
    elif way == "overview":
        drive.overview()
    elif way == "burst":
        for _ in range(rng.randint(4, 16)):
            if rng.random() < 0.4:
                drive.pointer.next_tab()
            else:
                drive.strip_back()
                try:
                    spot = tab_press.tab_at(drive.app.eval, tab_press.pick(drive.tabs[rng.choice(names)]))
                except tab_press.Unpressable as error:
                    drive.wrong.append(str(error))
                    print(f"::error::{error}", flush=True)
                    continue
                drive.pointer.move(*drive.on_screen(*spot))
                time.sleep(0.01)
                drive.pointer.button(True)
                time.sleep(0.01)
                drive.pointer.button(False)
            time.sleep(rng.choice([0.0, 0.02, 0.06, 0.15]))
    else:
        drive.pressed(rng.choice(names), way)
STILL = """
const name = (one) => one ? `${one.tagName.toLowerCase()}.${String(one.className?.baseVal ?? one.className ?? '').replace(/svelte-\\S+/g, '').trim().replace(/\\s+/g, '.')}` : null
return {
  focused: document.hasFocus(),
  active: name(document.activeElement),
  over: OVER.at,
  overview: document.documentElement.dataset.overview ?? null,
  windows: document.querySelectorAll('.canvas .window').length,
  dialogs: [...document.querySelectorAll('[role=dialog], [role=menu]')].map((one) => `${name(one)}: ${one.textContent.trim().slice(0, 80)}`),
  tabs: orden.workspace.tabs.map((one) => `${one.kind} ${one.name}`),
}
""".replace("OVER", tab_press.spot("document.querySelector('[data-strip] .pick')", scroll=False))
def still(run: Run, drive: Any, way: str, turns: int) -> None:
    assert u32 is not None
    title = ctypes.create_unicode_buffer(200)
    before = u32.GetForegroundWindow()
    u32.GetWindowTextW(before, title, 200)
    print(f"nothing moves after turn {turns} ({way}); in front is the window {title.value!r}; {json.dumps(drive.app.eval(STILL))}", flush=True)
    with importlib.import_module("mss").mss() as screen:
        screen.shot(mon=1, output=str(run.args.out / f"still-{turns}.png"))
    if os.environ.get("CI") and before != main_window(drive.pid):
        u32.PostMessageW(before, 0x0010, 0, 0)
def switching(run: Run, rng: random.Random, url: str) -> list[str]:
    stop = time.monotonic() + run.args.minutes * 60
    turns = asked = moved = 0
    missed: list[str] = []
    def watched(way: str, work: Callable[[], None]) -> bool:
        one = threading.Thread(target=work, daemon=True)
        one.start()
        while one.is_alive():
            one.join(0.25)
            if not run.checked(way):
                return False
        return True
    while time.monotonic() < stop:
        assert run.app is not None and run.process is not None and run.watch is not None
        app, pid, made = run.app, run.process.pid, []
        def ready() -> None:
            name, value = front.switch.STILL
            if app.eval(f"return localStorage.getItem({name!r})") != value:
                app.eval(f"localStorage.setItem({name!r}, {value!r}); setTimeout(() => location.reload(), 50); return true")
                time.sleep(3)
                app.until("return orden.workspace ? true : null", 60)
                app.eval(TOLD)
            drive = front.Drive(app, pid, front.opened(app, url), rng)
            front.forward(app, pid)
            time.sleep(1)
            drive.placed()
            made.append(drive)
        if not watched("opening tabs", ready):
            continue
        if not made:
            raise run.stuck("the tabs to switch between never came up")
        was = None
        quiet = 0
        for turn in range(1, 301):
            way = rng.choice(WAYS)
            if not watched(way, lambda: switched(made[0], rng, way)):
                break
            turns += 1
            now = made[0].front()
            if way != "told":
                asked += 1
                moved += now != was
                quiet = 0 if now != was else quiet + 1
            was = now
            if quiet == 15:
                still(run, made[0], way, turns)
                break
            if now is None or time.monotonic() > stop:
                break
            if turn % 20 == 0:
                watched("focus", lambda: front.forward(app, pid))
            time.sleep(rng.choice([0.0, 0.05, 0.2]))
        missed += made[0].wrong
        print(f"{turns} turns, {moved} of {asked} by hand left another tab in front; worst so far {json.dumps({k: round(v, 1) for k, v in run.watch.worst.items()})}", flush=True)
    if moved < asked / 3:
        raise SystemExit(f"only {moved} of {asked} turns by hand switched a tab")
    return missed
def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--minutes", type=float, default=40)
    parser.add_argument("--work", choices=("day", "switching"), default="day")
    parser.add_argument("--most", type=float, help="seconds unanswered that count as a hang; 20, or 10 with --work switching")
    parser.add_argument("--seed", type=int, default=1)
    args = parser.parse_args()
    args.most = args.most or (10 if args.work == "switching" else 20)
    if sys.platform != "win32":
        raise SystemExit("this soaks a Windows build")
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    service(args.out)
    site = perf.site_of()
    url = f"http://127.0.0.1:{site.server_address[1]}/"
    fresh(config_of(args.identifier))
    run = Run(args, url)
    rng = random.Random(args.seed)
    failed: list[str] = []
    drilled = float("inf")
    try:
        left = shells_ended(run.start().eval)
        if left:
            raise SystemExit(f"the shells {left} left by an earlier drive did not end")
        if args.work == "switching":
            drilled = time.time() * 1000
            site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), front.switch.Handler)
            threading.Thread(target=site.serve_forever, daemon=True).start()
            failed += switching(run, rng, f"http://127.0.0.1:{site.server_address[1]}/")
        else:
            failed += drill(run)
            drilled = time.time() * 1000
            assert run.watch is not None
            run.watch.paused = False
            switch.content(run.app, url)
            failed += fallback(run)
            stop = time.monotonic() + args.minutes * 60
            done = 0
            while time.monotonic() < stop:
                name = rng.choice(STEPS)
                started = threading.Thread(target=lambda: step(run, rng, name), daemon=True)
                started.start()
                while started.is_alive():
                    started.join(1)
                    if not run.checked(name):
                        break
                done += 1
                time.sleep(rng.choice([0.1, 0.5, 1.5]))
                if done % 25 == 0 and run.watch:
                    print(f"{done} steps; worst so far {json.dumps({k: round(v, 1) for k, v in run.watch.worst.items()})}", flush=True)
        left = shells_ended(run.app.eval) if run.app is not None and run.process is not None else []
        if left:
            failed.append(f"the shells {left} did not end, so they would run on after the soak")
    finally:
        worst = run.watch.worst if run.watch else {}
        run.keep_reports(args.out / "end")
        run.stop()
        shutil.rmtree(run.spaces, ignore_errors=True)
    sent = [json.loads(one.read_text(encoding="utf-8")) for one in sorted((args.out / "sent").glob("*.json"))]
    stalls = [one for one in sent if one.get("kind") in ("freeze", "engine") and one.get("at", 0) > drilled]
    summary = {"starts": run.starts, "hangs": run.hangs, "worst": worst, "reports": [[one.get("kind"), one.get("summary"), one.get("doing")] for one in sent]}
    (args.out / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2), flush=True)
    if run.hangs:
        failed.append(f"{len(run.hangs)} hangs")
    if len(stalls) > 3:
        failed.append(f"{len(stalls)} reports of a window or page that did not answer")
    return 1 if failed else 0
if __name__ == "__main__":
    raise SystemExit(main())
