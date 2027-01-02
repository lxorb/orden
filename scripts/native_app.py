from __future__ import annotations
import argparse
import base64
import contextlib
import ctypes
import http.server
import io
import json
import os
import pathlib
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.error
import urllib.request
from collections.abc import Callable, Iterator
from typing import IO, Any
from fresh_app import ended, fresh, places, reports_of
import crash_told

def config_of(identifier: str) -> pathlib.Path:
    return places(identifier)["config"]
def failed(said: Any) -> bool:
    return said in (None, False) or (isinstance(said, dict) and "error" in said)
def waited(look: Callable[[], Any], seconds: float = 30, every: float = 0.25) -> Any:
    last: Any = None
    stop = time.monotonic() + seconds
    while time.monotonic() < stop:
        last = look()
        if not failed(last):
            return last
        time.sleep(every)
    return None if isinstance(last, dict) else last
def paced(steps: int, every: float = 0.04) -> Iterator[int]:
    for one in range(steps):
        yield one
        time.sleep(every)
class App:
    def __init__(self, port: int, secret: str, patience: float = 20, pid: int = 0, config: pathlib.Path | None = None) -> None:
        self.port, self.secret, self.patience, self.pid, self.config = port, secret, patience, pid, config
    def answer(self, code: str, seconds: float | None = None, verb: str = "eval", args: dict[str, Any] | None = None) -> dict[str, Any]:
        body = json.dumps({"verb": verb, "args": {"code": code, "yes": True} if args is None else args, "rest": []}).encode()
        asked = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/",
            data=body,
            headers={"authorization": f"Bearer {self.secret}", "content-type": "application/json"},
        )
        try:
            with urllib.request.urlopen(asked, timeout=seconds or self.patience) as said:
                return json.loads(said.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as error:
            return {"error": f"{error.code} {error.read().decode('utf-8', 'replace')[:400]}"}
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as error:
            return {"error": str(error)}
    def eval(self, code: str, seconds: float | None = None) -> Any:
        said = self.answer(code, seconds)
        return said.get("value") if said.get("ok", said.get("status") == "ok") else said
    def until(self, code: str, seconds: float = 30, every: float = 0.25) -> Any:
        return waited(lambda: self.eval(code), seconds, every)
    def up(self, seconds: float = 90) -> None:
        if self.until("orden.workspace ? true : null", seconds) is not True:
            raise SystemExit(f"the app never answered in {seconds:g} s: {unanswered(self)}")
PRESS = """((what, words) => {
  const named = (it) => it ? it.tagName.toLowerCase() + String(it.className?.baseVal ?? it.className ?? '').replace(/svelte-\\S+/g, '').trim().split(/\\s+/).filter(Boolean).map((part) => '.' + part).join('') : 'nothing'
  const why = (one) => {
    const box = one.getBoundingClientRect()
    if (!box.width || !box.height || !one.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return 'it is not drawn'
    if (one.matches(':disabled, [aria-disabled="true"]') || one.closest('[inert]')) return 'it is disabled'
    one.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    const at = one.getBoundingClientRect()
    const top = document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)
    return top === one || one.contains(top) ? '' : `its middle shows ${named(top)}`
  }
  const all = [...document.querySelectorAll(what)].filter((one) => !words || one.textContent.trim() === words)
  let first = ''
  for (const one of all) {
    const not = why(one)
    if (!not) {
      one.click()
      return true
    }
    first ||= not
  }
  return all.length ? `the first of the ${all.length} it names cannot be pressed: ${first}` : 'nothing on the screen is it'
})"""
def press(app: App, what: str, then: str, seconds: float = 10, words: str = "") -> None:
    if not failed(app.eval(then)):
        raise SystemExit(f"{what}: what pressing it should do ({then}) holds before it is pressed, so the press would show nothing")
    code = f"return {PRESS}({json.dumps(what)}, {json.dumps(words)})"
    what = f"{what} {words}".strip()
    said: list[Any] = [None]
    def pressed() -> bool | None:
        said[0] = app.eval(code)
        return said[0] is True or None
    if not waited(pressed, seconds):
        why = said[0].get("error") if isinstance(said[0], dict) else said[0]
        raise SystemExit(f"{what} could not be pressed within {seconds:g} s: {why}")
    if failed(app.until(then, seconds)):
        raise SystemExit(f"{what} was pressed, but what that should do ({then}) did not hold within {seconds:g} s")
def endpoint(
    config: pathlib.Path,
    pid: int = 0,
    secret: str = "",
    patience: float = 20,
    seconds: float = 120,
    tell: bool = True,
    key: bool = True,
    every: float = 0.25,
) -> App:
    path = config / "automation.json"
    stop = time.monotonic() + seconds
    while time.monotonic() < stop:
        try:
            said = json.loads(path.read_text(encoding="utf-8-sig"))
            written = int(said.get("pid") or 0)
            if said.get("port") and said.get("secret") and (not pid or started_by(written, pid)):
                app = App(int(said["port"]), secret or str(said["secret"]), patience, written, config)
                if tell and said.get("eval"):
                    app.up()
                    crash_told.told(app.port, app.secret)
                if pid and key:
                    keyed(pid, app)
                return app
        except (OSError, ValueError):
            pass
        if pid and gone(pid):
            break
        time.sleep(every)
    raise SystemExit(f"the app never wrote {path}: {state(config, pid)}")
def started_by(written: int, pid: int) -> bool:
    while written > 1 and written != pid and sys.platform == "linux":
        try:
            written = int(pathlib.Path(f"/proc/{written}/stat").read_text().rsplit(") ", 1)[-1].split()[1])
        except (OSError, ValueError, IndexError):
            return False
    return written == pid
def gone(pid: int) -> str:
    if sys.platform == "win32":
        from ctypes import wintypes
        from probe_app import kernel32
        assert kernel32 is not None
        kernel32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        handle = kernel32.OpenProcess(0x1000, False, pid)
        if not handle:
            return "it is gone"
        code = wintypes.DWORD()
        try:
            asked = kernel32.GetExitCodeProcess(handle, ctypes.byref(code))
        finally:
            kernel32.CloseHandle(handle)
        return "" if not asked or code.value == 259 else f"it ended with code {code.value}"
    try:
        os.kill(pid, 0)
        if sys.platform == "linux":
            stat = pathlib.Path(f"/proc/{pid}/stat").read_text().rsplit(") ", 1)[-1]
        else:
            stat = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True, check=False).stdout
    except ProcessLookupError:
        return "it is gone"
    except OSError:
        return ""
    return "it ended" if stat.strip().startswith("Z") else ""
def state(config: pathlib.Path, pid: int) -> str:
    told = [gone(pid) or "it still runs"] if pid else []
    if pid and sys.platform == "win32":
        from probe_app import family, image_of, main_window, parents
        told.append("its window is up" if main_window(pid) else "it shows no window")
        image = image_of(pid)
        others = sorted(one for one in set(parents()) - family(pid) if image != "?" and image_of(one) == image)
        if others:
            told.append(f"other {image} processes run: {others}")
    try:
        kept = json.loads((config / "automation.json").read_text(encoding="utf-8-sig"))
        if not kept.get("port"):
            told.append("automation.json is still the one written before the launch")
        else:
            told.append(f"automation.json names pid {kept.get('pid')} on port {kept.get('port')}")
    except FileNotFoundError:
        told.append("there is no automation.json")
    except (OSError, ValueError) as error:
        told.append(f"automation.json does not read: {error}")
    steps = config / "startup-steps.log"
    if steps.exists():
        last = [one for one in steps.read_text(encoding="utf-8", errors="replace").splitlines() if one.strip()]
        told.append(f"its last startup step: {last[-1] if last else 'none'}")
    else:
        told.append("it wrote no startup steps")
    return "; ".join(told)
def left(identifier: str) -> str:
    log = places(identifier)["logs"] / "orden.log"
    told = log.read_text(encoding="utf-8", errors="replace").splitlines()[-60:] if log.exists() else [f"there is no {log}"]
    return "\n".join(told + [one.read_text(encoding="utf-8", errors="replace") for one in reports_of(identifier).glob("*.json")])
def unanswered(app: App) -> str:
    said = app.answer("return true", 40)
    if app.config is None:
        return f"asked with 40 s of patience it said {said}"
    still("the app never answered", app.config.name, app.pid)
    return f"asked with 40 s of patience it said {said}; {state(app.config, app.pid)}"
def still(why: str, identifier: str, pid: int) -> None:
    print(f"::group::{why}: what it left, and where its threads are", flush=True)
    print(left(identifier), flush=True)
    print(stacks(pid), flush=True)
    print("::endgroup::", flush=True)
def children(pid: int) -> list[tuple[int, str]]:
    said = subprocess.run(
        ["powershell", "-NoProfile", "-Command",
         f"Get-CimInstance Win32_Process -Filter 'ParentProcessId={pid}' | ForEach-Object {{ \"$($_.ProcessId)`t$($_.CommandLine)\" }}"],
        capture_output=True, text=True, check=False, timeout=60,
    ).stdout
    from probe_app import family
    found, ours = [], family(pid)
    for line in said.splitlines():
        child, _, line_said = line.partition("\t")
        kind = next((part.split("=", 1)[1] for part in line_said.split() if part.startswith("--type=")), "")
        if child.strip().isdigit() and int(child) in ours:
            found.append((int(child), kind or "?"))
    return found
def stacks(pid: int, symbols: str = "", seconds: float = 60) -> str:
    if sys.platform == "darwin":
        try:
            return subprocess.run(["/usr/bin/sample", str(pid), "2", "-mayDie"], capture_output=True, text=True, errors="replace", check=False, timeout=seconds).stdout[:200_000]
        except subprocess.TimeoutExpired:
            return "sample took too long"
    if sys.platform == "linux":
        group = subprocess.run(["pgrep", "-g", str(pid)], capture_output=True, text=True, check=False).stdout.split()
        told = []
        for one in group:
            try:
                ran = subprocess.run(["sudo", "-n", "gdb", "-p", one, "-batch", "-ex", "info inferiors", "-ex", "thread apply all bt 48"], capture_output=True, text=True, errors="replace", check=False, timeout=seconds)
                said = ran.stdout[-200_000:] or ran.stderr[-2_000:]
            except (FileNotFoundError, subprocess.TimeoutExpired) as why:
                said = f"no stacks: {why}"
            told.append(f"==== {one}\n{said}")
        return "\n".join(told)
    kits = [pathlib.Path(root) / "Windows Kits" / "10" / "Debuggers" for root in (r"C:\Program Files (x86)", r"C:\Program Files")]
    arch = "arm64" if os.environ.get("PROCESSOR_ARCHITECTURE", "").upper() == "ARM64" else "x64"
    debugger = next((one for one in (kit / arch / "cdb.exe" for kit in kits) if one.is_file()), None)
    if debugger is None:
        return "no cdb on this machine"
    told = []
    for one, kind in [(pid, "orden"), *children(pid)]:
        try:
            said = subprocess.run(
                [str(debugger), "-pv", "-p", str(one), *(["-y", symbols] if symbols else []), "-c", ".reload /f orden.exe; ~*kn 48; q"],
                capture_output=True, text=True, errors="replace", check=False, timeout=seconds,
            ).stdout[-200_000:]
        except subprocess.TimeoutExpired:
            said = "cdb took too long"
        told.append(f"==== {one} {kind}\n{said}")
    return "\n".join(told)
INNER = (
    "const i = window.__TAURI_INTERNALS__;"
    "const at = await i.invoke('plugin:window|inner_position', { label: 'main' });"
    "const scale = await i.invoke('plugin:window|scale_factor', { label: 'main' });"
    "return { x: at.x, y: at.y, scale, ratio: devicePixelRatio }"
)
def forward(app: App, pid: int) -> None:
    app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|set_focus', { label: 'main' }); return true")
    keyed(pid, app)
    if sys.platform != "win32":
        return
    from probe_app import main_window
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    hwnd = main_window(pid)
    theirs = user32.GetWindowThreadProcessId(user32.GetForegroundWindow(), None)
    ours = ctypes.windll.kernel32.GetCurrentThreadId()
    user32.AttachThreadInput(ours, theirs, True)
    user32.ShowWindow(hwnd, 9)
    user32.SetForegroundWindow(hwnd)
    user32.BringWindowToTop(hwnd)
    user32.AttachThreadInput(ours, theirs, False)
def _ax(element: Any, name: str) -> Any:
    from ApplicationServices import AXUIElementCopyAttributeValue
    error, value = AXUIElementCopyAttributeValue(element, name, None)
    return value if error == 0 else None
def _within(element: Any, depth: int = 0) -> list[Any]:
    return [element] + ([one for child in _ax(element, "AXChildren") or [] for one in _within(child, depth + 1)] if depth < 6 else [])
def _prompts() -> list[tuple[str, Any]]:
    import Quartz
    from ApplicationServices import AXUIElementCreateApplication
    listed = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID) or []
    found = []
    for pid in {int(one["kCGWindowOwnerPID"]) for one in listed if one.get("kCGWindowOwnerName") == "UserNotificationCenter"}:
        for window in _ax(AXUIElementCreateApplication(pid), "AXWindows") or []:
            parts = _within(window)
            text = " ".join(str(_ax(one, "AXValue") or "") for one in parts if _ax(one, "AXRole") == "AXStaticText").strip()
            found.append((text, next((one for one in parts if _ax(one, "AXRole") == "AXButton" and str(_ax(one, "AXTitle") or "").startswith("Don")), None)))
    return found
def refuse_prompts() -> list[str]:
    from ApplicationServices import AXUIElementPerformAction
    refused = [text for text, no in _prompts() if no is not None and AXUIElementPerformAction(no, "AXPress") == 0]
    for one in refused:
        print(f"refused a macOS prompt over the app: {one}", flush=True)
    return refused
_refusing: list[Any] = []
def _refuse_always() -> None:
    if _refusing:
        return
    import ApplicationServices
    import Quartz
    for one in ("CGWindowListCopyWindowInfo", "kCGWindowListOptionOnScreenOnly", "kCGNullWindowID"):
        getattr(Quartz, one)
    for one in ("AXUIElementCopyAttributeValue", "AXUIElementCreateApplication", "AXUIElementPerformAction"):
        getattr(ApplicationServices, one)
    def run() -> None:
        while True:
            refuse_prompts()
            time.sleep(0.5)
    _refusing.append(threading.Thread(target=run, daemon=True))
    _refusing[0].start()
def pulled_until(start: tuple[float, float], look: Callable[[], Any], seconds: float = 3) -> Any:
    import Quartz
    at = start
    def post(kind: int) -> None:
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, Quartz.CGEventCreateMouseEvent(None, kind, at, Quartz.kCGMouseButtonLeft))
    def pull() -> Any:
        nonlocal at
        at = (at[0] + 2, at[1] + 2)
        post(Quartz.kCGEventLeftMouseDragged)
        return look()
    post(Quartz.kCGEventMouseMoved)
    post(Quartz.kCGEventLeftMouseDown)
    said = waited(pull, seconds, 0.05)
    post(Quartz.kCGEventLeftMouseUp)
    return said
def in_front() -> str:
    import Quartz
    listed = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements, Quartz.kCGNullWindowID) or []
    shown = [f"{one.get('kCGWindowOwnerName')} ({one.get('kCGWindowOwnerPID')})" for one in listed if one.get("kCGWindowLayer") == 0]
    return ", ".join(shown[:3]) or "no window"
def on_screen(pid: int) -> list[str]:
    if sys.platform != "darwin":
        return ["not read here"]
    import Quartz
    listed = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements, Quartz.kCGNullWindowID) or []
    own = [dict(one["kCGWindowBounds"]) for one in listed if one.get("kCGWindowOwnerPID") == pid and one.get("kCGWindowLayer") == 0]
    return [f"{one['Width']:.0f} x {one['Height']:.0f}" for one in own if one["Height"] > 100]
def keyed(pid: int, app: App | None = None, seconds: float = 90) -> None:
    if sys.platform != "darwin":
        return
    from ApplicationServices import AXUIElementCreateApplication
    _refuse_always()
    own = AXUIElementCreateApplication(pid)
    stop = time.monotonic() + seconds
    while True:
        refuse_prompts()
        if _ax(own, "AXFrontmost") and _ax(own, "AXFocusedWindow") is not None:
            return
        if time.monotonic() > stop:
            break
        if _ax(own, "AXWindows"):
            if app is not None:
                app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|set_focus', { label: 'main' }); return true", 10)
            subprocess.run(["osascript", "-e", f'tell application "System Events" to set frontmost of (first process whose unix id is {pid}) to true'], check=False, timeout=30)
        time.sleep(1)
    left = [text or "(no words)" for text, no in _prompts() if no is None]
    raise SystemExit(
        f"the app's window ({pid}) never became the key window in {seconds:.0f} s, and macOS sends a window that is not key no pointer moves:"
        f" in front {in_front()}" + ("; its window is minimised" if any(_ax(one, "AXMinimized") for one in _ax(own, "AXWindows") or []) else "") + (f"; a prompt with no Don't Allow: {'; '.join(left)}" if left else "")
    )
def known(issue: int, what: str) -> None:
    print(f"::warning::known (#{issue}): {what}", flush=True)
SHELL_ROWS = (
    "const shown = [...document.querySelectorAll('.xterm')].find((one) => one.offsetParent !== null);"
    " return shown ? [...shown.querySelectorAll('.xterm-rows > div')].map((row) => row.textContent.replace(/\\u00a0/g, ' ').trimEnd()) : null"
)
def at_prompt(ask: Callable[[str], Any], seconds: float = 60, quiet: float = 1.0) -> list[str] | None:
    rows: Any = None
    since = time.monotonic()
    stop = since + seconds
    while time.monotonic() < stop:
        now = ask(SHELL_ROWS)
        if now != rows:
            rows, since = now, time.monotonic()
        written = [one for one in rows if isinstance(one, str) and one.strip()] if isinstance(rows, list) else []
        if written and written[-1].endswith((">", "$", "#", "%")) and time.monotonic() - since >= quiet:
            return rows
        time.sleep(0.2)
    return None
HELD_SHELLS = "return (await orden.invoke('terminal_sessions')).map((one) => one.key)"
def shells_ended(ask: Callable[[str], Any], seconds: float = 20) -> list[str]:
    held = ask(HELD_SHELLS)
    for key in held if isinstance(held, list) else []:
        ask(f"await orden.invoke('pty_end', {{ key: {json.dumps(key)} }}); return true")
    if waited(lambda: ask(HELD_SHELLS) == [], seconds):
        return []
    held = ask(HELD_SHELLS)
    return held if isinstance(held, list) else [str(held)]
def _close_on_windows(pid: int) -> int:
    from ctypes import wintypes
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    found: list[int] = []
    def each(hwnd: int, _lparam: int) -> bool:
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        name = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, name, 256)
        if owner.value == pid and user32.IsWindowVisible(hwnd) and name.value == "Tauri Window":
            found.append(hwnd)
        return True
    user32.EnumWindows(ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(each), 0)
    for hwnd in found:
        user32.PostMessageW(hwnd, 0x0010, 0, 0)
    return len(found)
def _close_on_linux(pid: int) -> int:
    from Xlib import X, display, error, protocol
    shown = display.Display()
    deleting = shown.intern_atom("WM_DELETE_WINDOW")
    protocols = shown.intern_atom("WM_PROTOCOLS")
    owner = shown.intern_atom("_NET_WM_PID")
    closed = 0
    root = shown.screen().root
    managed = root.get_full_property(shown.intern_atom("_NET_CLIENT_LIST"), X.AnyPropertyType)
    for window in (
        [shown.create_resource_object("window", one) for one in managed.value] if managed else root.query_tree().children
    ):
        try:
            said = window.get_full_property(owner, X.AnyPropertyType)
            if not said or pid not in said.value or window.get_attributes().map_state != X.IsViewable:
                continue
            if deleting not in (window.get_wm_protocols() or []):
                continue
        except error.BadWindow:
            continue
        window.send_event(protocol.event.ClientMessage(window=window, client_type=protocols, data=(32, [deleting, X.CurrentTime, 0, 0, 0])))
        closed += 1
    shown.sync()
    shown.close()
    return closed
def quit_as_a_person(process: subprocess.Popen[bytes], seconds: float = 60) -> str | None:
    if sys.platform == "darwin":
        from AppKit import NSRunningApplication
        running = NSRunningApplication.runningApplicationWithProcessIdentifier_(process.pid)
        how = f"was sent the Quit Apple Event ({'taken' if running is not None and running.terminate() else 'not taken'})"
    elif sys.platform == "win32":
        how = f"had {_close_on_windows(process.pid)} of its windows closed with WM_CLOSE"
    else:
        how = f"had {_close_on_linux(process.pid)} of its windows closed with WM_DELETE_WINDOW"
    try:
        process.wait(seconds)
    except subprocess.TimeoutExpired:
        return f"the app {how} and did not end within {seconds:.0f} s"
    print(f"the app {how} and ended with {process.returncode}", flush=True)
    return None if process.returncode == 0 else f"the app {how} and ended with {process.returncode}"
LAUNCHED = crash_told.ENDS_SETUP + (
    "return !window.__leaving && performance.getEntriesByName('orden: launch order finished').length > 0 && !!orden.workspace"
    " && !document.querySelector('[data-covers=all][aria-label=Orden]')"
)
BOX = (
    "const one = orden.pages.each().find(([id]) => id === %s)?.[1];"
    " const at = one?.shown && one.stance.hole?.getBoundingClientRect().toJSON();"
    " return at && at.x + at.width <= innerWidth + 1 ? at : null"
)
Point = tuple[float, float]
Answer = Callable[[http.server.BaseHTTPRequestHandler], tuple[int, dict[str, str | list[str]], bytes | Iterator[bytes]]]
def free_port() -> int:
    with socket.socket() as one:
        one.bind(("127.0.0.1", 0))
        return int(one.getsockname()[1])
class Site:
    def __init__(self, page: bytes | Answer, said: list[Any] | None = None) -> None:
        self.said = said = [] if said is None else said
        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *_: Any) -> None:
                pass
            def do_GET(self) -> None:
                status, headers, body = (200, {}, page) if isinstance(page, bytes) else page(self)
                self.send_response(status)
                for name, value in {"content-type": "text/html; charset=utf-8", **({"content-length": str(len(body))} if isinstance(body, bytes) else {}), **headers}.items():
                    for one in value if isinstance(value, list) else [value]:
                        self.send_header(name, one)
                self.end_headers()
                for part in [body] if isinstance(body, bytes) else body:
                    self.wfile.write(part)
                    self.wfile.flush()
            def do_POST(self) -> None:
                said.append(json.loads(self.rfile.read(int(self.headers["content-length"]))))
                self.send_response(204)
                self.end_headers()
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
    def heard(self, kind: str, since: int = 0, seconds: float = 5) -> bool:
        return bool(waited(lambda: any(one["kind"] == kind for one in self.said[since:]), seconds, 0.05))
def pictured(pid: int, out: pathlib.Path) -> str:
    out.parent.mkdir(parents=True, exist_ok=True)
    took = subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(pathlib.Path(__file__).resolve().parent / "capture-window.ps1"), "-ProcessId", str(pid), "-Out", str(out)],
        capture_output=True,
        text=True,
        timeout=120,
    )
    if took.returncode or not out.exists():
        raise SystemExit(f"the capture of {pid} failed: {took.stderr.strip()}")
    return took.stdout.strip()
def left_ended(group: int) -> None:
    if sys.platform != "win32":
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(group, signal.SIGKILL)
class Driven(App):
    def __init__(self, exe: pathlib.Path, identifier: str, real: bool = False) -> None:
        real = real and os.environ.get("GITHUB_ACTIONS") == "true"
        if "probe" not in identifier and not real:
            raise SystemExit(f"{identifier} is not a probe identifier")
        super().__init__(0, secrets.token_hex(32), config=config_of(identifier))
        fresh(config_of(identifier), real=real)
        self.logged = places(identifier)["logs"] / "orden.log"
        self.before = self.logged.stat().st_size if self.logged.is_file() else 0
        self.exe, self.cwd, self.wrong, self.known = exe, exe.parent, list[str](), [identifier]
        self.under: list[str] = []
        self.output: IO[bytes] | None = None
        self.gentle = False
        self.ends: list[Callable[[], object]] = []
        self.env = {**os.environ, "ORDEN_SPACES_DIR": str(self.folder("spaces"))}
    def folder(self, name: str) -> pathlib.Path:
        made = pathlib.Path(tempfile.mkdtemp(prefix=f"orden-{name}-"))
        self.ends.append(lambda: shutil.rmtree(made, ignore_errors=True))
        return made
    def site(self, page: bytes | Answer, said: list[Any] | None = None) -> Site:
        made = Site(page, said)
        self.ends.append(made.server.shutdown)
        return made
    def moving(self) -> None:
        if sys.platform != "win32":
            return
        user32, was = ctypes.WinDLL("user32", use_last_error=True), ctypes.c_int(0)
        user32.SystemParametersInfoW(0x1042, 0, ctypes.byref(was), 0)
        user32.SystemParametersInfoW(0x1043, 0, ctypes.c_void_p(1), 0x3)
        self.ends.append(lambda: user32.SystemParametersInfoW(0x1043, 0, ctypes.c_void_p(was.value), 0x3))
    def beside(self, exe: pathlib.Path, identifier: str) -> Driven:
        other = Driven(exe, identifier)
        self.ends += other.ends
        self.known += other.known
        other.ends, other.wrong, other.known = self.ends, self.wrong, self.known
        return other
    def arm(self) -> None:
        assert self.config is not None
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": self.secret, "eval": True}), encoding="utf-8")
    def spawn(self, *args: str) -> subprocess.Popen[bytes]:
        process = subprocess.Popen([*self.under, str(self.exe), *args], env=self.env, cwd=str(self.cwd), stdout=self.output, stderr=self.output, start_new_session=sys.platform != "win32")
        self.ends += [lambda: left_ended(process.pid), lambda: ended(process, gentle=self.gentle)]
        return process
    def reach(self, pid: int, key: bool = True) -> None:
        assert self.config is not None
        up = endpoint(self.config, pid, self.secret, self.patience, key=key)
        self.port, self.pid = up.port, up.pid
    def after(self, pid: int) -> int | None:
        assert self.config is not None
        try:
            up = int(json.loads((self.config / "automation.json").read_text(encoding="utf-8")).get("pid") or 0)
        except (OSError, ValueError):
            return None
        return up if up not in (0, pid) else None
    def start(self, *args: str, born: Callable[[int], object] = lambda _: None) -> None:
        self.arm()
        self.process = self.spawn(*args)
        born(self.process.pid)
        self.reach(self.process.pid)
        self.front()
        self.launched()
        mine = self.process
        self.ends.append(lambda: shells_ended(lambda code: self.eval(code, 3), 5) if mine.poll() is None else None)
    def space(self, name: str) -> str:
        self.eval(f"if (!orden.workspace.spaces.length) await orden.workspace.addSpace({json.dumps(name)}); return true", 60)
        root = self.until("const ws = orden.workspace, root = ws.activeSpace?.root; return root && ws.tree && ws.tree.path === root ? root : null", 60)
        if not isinstance(root, str):
            raise SystemExit(f"the app showed no space: {root}")
        return root
    def put(self, path: pathlib.Path, words: str | bytes) -> None:
        if isinstance(words, str):
            verb, content = "write_note", f"content: {json.dumps(words)}"
        else:
            verb, content = "write_bytes", f"bytes: Uint8Array.from(atob({json.dumps(base64.b64encode(words).decode())}), (one) => one.charCodeAt(0))"
        folder = f"await orden.invoke('create_folder', {{ path: {json.dumps(str(path.parent))} }})"
        write = f"orden.invoke('{verb}', {{ path: {json.dumps(str(path))}, {content}, was: 'none' }})"
        said = self.eval(f"{folder}; await {write}; return true", 30)
        if said is not True:
            raise SystemExit(f"the app wrote no {path} into the space: {said}")
    def written(self, path: pathlib.Path, words: str | bytes) -> str:
        self.put(path, words)
        return self.listed(path)
    def listed(self, path: pathlib.Path) -> str:
        if self.until(f"void orden.workspace.loadTree(); return orden.workspace.entryAt({json.dumps(str(path))}) ? true : null", 30, 1) is not True:
            raise SystemExit(f"the space's tree does not list {path}")
        return str(path)
    def log(self) -> tuple[pathlib.Path, int]:
        folder = self.eval("return await window.__TAURI_INTERNALS__.invoke('own_place', { which: 'log' })", 20)
        if not isinstance(folder, str):
            raise SystemExit(f"the app named no log: {folder}")
        return pathlib.Path(folder), pathlib.Path(folder).stat().st_size if pathlib.Path(folder).is_file() else 0
    def unloaded(self) -> list[str]:
        said = self.logged.read_bytes()[self.before :].decode("utf-8", "replace") if self.logged.is_file() else ""
        return [line for line in said.splitlines() if "a part of the app did not load" in line]
    def spells(self, asked: list[str]) -> None:
        if (said := self.eval(f"await window.__TAURI_INTERNALS__.invoke('spell_languages', {{ languages: {json.dumps(asked)} }}); return true", 30)) is not True:
            raise SystemExit(f"the engine was not asked for other dictionaries: {said}")
    def dictionaries(self) -> list[Any]:
        assert self.config is not None
        found = []
        for path in sorted(self.config.rglob("Preferences")):
            try:
                found.append(json.loads(path.read_text(encoding="utf-8")).get("spellcheck", {}).get("dictionaries"))
            except (OSError, ValueError):
                continue
        return found
    def launched(self) -> None:
        if self.until(LAUNCHED, 90) is not True:
            raise SystemExit("the app never finished its launch")
    def brought_in(self, seconds: float = 120) -> None:
        assert self.config is not None
        said = self.config / "extensions" / ".preinstalled"
        if not waited(said.exists, seconds):
            raise SystemExit(f"the first start is not over after {seconds:g} s: the app has not written {said}, so the ad blocker it brings in is not in place")
    def reload(self) -> None:
        self.eval("window.__leaving = true; requestAnimationFrame(() => location.reload()); return true", 5)
        self.launched()
    def front(self) -> None:
        forward(self, self.pid)
    def opened(self, url: str) -> str:
        tab = self.eval(f"orden.workspace.openPage({json.dumps(url)}); return orden.workspace.activeTabId")
        if not isinstance(tab, str):
            raise SystemExit(f"no tab opened for {url}: {tab}")
        return tab
def box(app: App, tab: str) -> dict[str, float]:
    found = app.until(BOX % json.dumps(tab), 40)
    if not isinstance(found, dict):
        raise SystemExit(f"the page of {tab} was never shown, {found}: {app.eval('return orden.pages.each().map(([tab, one]) => ({ tab, url: one.url, live: one.live, shown: one.shown, stands: one.stance.surface !== null, hole: one.stance.hole?.getBoundingClientRect().toJSON() ?? null }))')} in {app.eval('return [innerWidth, innerHeight]')}")
    return found
def to_screen(app: App) -> Callable[[float, float], Point]:
    inner = app.eval(INNER)
    if not isinstance(inner, dict) or "ratio" not in inner:
        raise SystemExit(f"the window has no place: {inner}")
    if sys.platform == "darwin":
        return lambda x, y: (inner["x"] / inner["scale"] + x, inner["y"] / inner["scale"] + y)
    return lambda x, y: (inner["x"] + x * inner["ratio"], inner["y"] + y * inner["ratio"])
def middle(box: dict[str, float]) -> Point:
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
WINDOWS_KEYS = {"Control_L": 0x11, "Shift_L": 0x10, "Tab": 0x09, "Alt_L": 0x12, "Escape": 0x1B, "Delete": 0x2E, "apostrophe": 0xDE, "Left": 0x25, "Right": 0x27, "F6": 0x75, "Super_L": 0x5B}
MAC_KEYS = {"Tab": 48, "Control_L": 59, "Escape": 53, "Alt_L": 58, "Meta_L": 55, "Left": 123, "Right": 124, "F6": 97}
def agent_press(tools: Any, x: float, y: float) -> None:
    for kind in ("mousePressed", "mouseReleased"):
        tools.call("Input.dispatchMouseEvent", {"type": kind, "x": x, "y": y, "button": "left", "clickCount": 1})
class Hand:
    def __init__(self) -> None:
        if sys.platform == "win32":
            from ctypes import wintypes as W
            self.u = ctypes.WinDLL("user32", use_last_error=True)
            self.u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
            class Key(ctypes.Structure):
                _fields_ = [("vk", W.WORD), ("scan", W.WORD), ("flags", W.DWORD), ("time", W.DWORD), ("extra", ctypes.c_size_t)]
            class Mouse(ctypes.Structure):
                _fields_ = [("dx", W.LONG), ("dy", W.LONG), ("data", W.DWORD), ("flags", W.DWORD), ("time", W.DWORD), ("extra", ctypes.c_size_t)]
            class Either(ctypes.Union):
                _fields_ = [("ki", Key), ("mi", Mouse), ("pad", ctypes.c_byte * 32)]
            class Input(ctypes.Structure):
                _fields_ = [("type", W.DWORD), ("u", Either)]
            self.Key, self.Mouse, self.Input = Key, Mouse, Input
        elif sys.platform == "darwin":
            import Quartz
            self.Q = Quartz
            self.at, self.held, self.flags = (0.0, 0.0), False, 0
        else:
            self.x = ctypes.CDLL("libX11.so.6")
            self.t = ctypes.CDLL("libXtst.so.6")
            self.x.XOpenDisplay.restype = ctypes.c_void_p
            self.x.XOpenDisplay.argtypes = [ctypes.c_char_p]
            self.x.XFlush.argtypes = [ctypes.c_void_p]
            self.x.XStringToKeysym.restype = ctypes.c_ulong
            self.x.XStringToKeysym.argtypes = [ctypes.c_char_p]
            self.x.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
            self.t.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
            self.t.XTestFakeButtonEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
            self.t.XTestFakeKeyEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
            self.d = self.x.XOpenDisplay(os.environ.get("DISPLAY", ":0").encode())
    def _send(self, kind: int, **fields: Any) -> None:
        one = self.Input(type=kind)
        if kind:
            one.u.ki = self.Key(**fields)
        else:
            one.u.mi = self.Mouse(**fields)
        self.u.SendInput(1, ctypes.byref(one), ctypes.sizeof(self.Input))
    def move(self, x: float, y: float) -> None:
        if sys.platform == "win32":
            self.u.SetCursorPos(round(x), round(y))
        elif sys.platform == "darwin":
            self.at = (x, y)
            self.Q.CGEventPost(self.Q.kCGHIDEventTap, self.Q.CGEventCreateMouseEvent(None, self.Q.kCGEventLeftMouseDragged if self.held else self.Q.kCGEventMouseMoved, (x, y), self.Q.kCGMouseButtonLeft))
        else:
            self.t.XTestFakeMotionEvent(self.d, -1, round(x), round(y), 0)
            self.x.XFlush(self.d)
    def press(self, down: bool, right: bool = False, count: int = 1) -> None:
        if sys.platform == "win32":
            self._send(0, dx=0, dy=0, data=0, flags=(0x2 if down else 0x4) << (2 if right else 0), time=0, extra=0)
        elif sys.platform == "darwin":
            Q, self.held = self.Q, down and not right
            kinds = (Q.kCGEventRightMouseUp, Q.kCGEventRightMouseDown) if right else (Q.kCGEventLeftMouseUp, Q.kCGEventLeftMouseDown)
            made = Q.CGEventCreateMouseEvent(None, kinds[down], self.at, Q.kCGMouseButtonRight if right else Q.kCGMouseButtonLeft)
            Q.CGEventSetIntegerValueField(made, Q.kCGMouseEventClickState, count)
            Q.CGEventPost(Q.kCGHIDEventTap, made)
        else:
            self.t.XTestFakeButtonEvent(self.d, 3 if right else 1, down, 0)
            self.x.XFlush(self.d)
    def wheel(self, notches: int = -1) -> None:
        if sys.platform == "win32":
            self._send(0, dx=0, dy=0, data=(120 * notches) & 0xFFFFFFFF, flags=0x800, time=0, extra=0)
        elif sys.platform == "darwin":
            self.Q.CGEventPost(self.Q.kCGHIDEventTap, self.Q.CGEventCreateScrollWheelEvent(None, self.Q.kCGScrollEventUnitLine, 1, 3 * notches))
        else:
            for down in (True, False) * abs(notches):
                self.t.XTestFakeButtonEvent(self.d, 4 if notches > 0 else 5, down, 0)
            self.x.XFlush(self.d)
    def key(self, letter: str, down: bool, held: int = 0) -> None:
        if sys.platform == "win32":
            vk = WINDOWS_KEYS.get(letter) or ord(letter.upper())
            self._send(1, vk=vk, scan=self.u.MapVirtualKeyW(vk, 0), flags=0 if down else 0x2, time=0, extra=0)
        elif sys.platform == "darwin":
            code = MAC_KEYS[letter] if letter in MAC_KEYS else "asdfhgzxcv bqweryt123465=97-80]ou[ip lj'k;\\,/nm.".index(letter)
            one = self.Q.CGEventCreateKeyboardEvent(None, code, down)
            mask = {"Alt_L": self.Q.kCGEventFlagMaskAlternate, "Control_L": self.Q.kCGEventFlagMaskControl, "Meta_L": self.Q.kCGEventFlagMaskCommand}.get(letter)
            if mask:
                self.Q.CGEventSetType(one, self.Q.kCGEventFlagsChanged)
                self.flags = mask if down else 0
            self.Q.CGEventSetFlags(one, held | self.flags)
            self.Q.CGEventPost(self.Q.kCGHIDEventTap, one)
        else:
            code = self.x.XKeysymToKeycode(self.d, self.x.XStringToKeysym(letter.encode()))
            self.t.XTestFakeKeyEvent(self.d, code, down, 0)
            self.x.XFlush(self.d)
    def paste(self) -> None:
        if sys.platform == "win32":
            for vk, flags in ((0x11, 0), (0x56, 0), (0x56, 0x2), (0x11, 0x2)):
                self._send(1, vk=vk, scan=self.u.MapVirtualKeyW(vk, 0), flags=flags, time=0, extra=0)
        elif sys.platform == "darwin":
            for down in (True, False):
                self.key("v", down, self.Q.kCGEventFlagMaskCommand)
        else:
            for name, down in (("Control_L", True), ("v", True), ("v", False), ("Control_L", False)):
                self.key(name, down)
    def tap(self, *keys: str) -> None:
        for one in keys:
            self.key(one, True)
        for one in reversed(keys):
            self.key(one, False)
    def click(self, x: float, y: float, right: bool = False) -> None:
        self.move(x, y)
        self.press(True, right)
        self.press(False, right)
    def twice(self, x: float, y: float) -> None:
        self.move(x, y)
        for count in (1, 2):
            self.press(True, count=count)
            self.press(False, count=count)
    def under(self) -> str:
        if sys.platform != "win32":
            return "not read here"
        from ctypes import wintypes as W
        def named(hwnd: int | None) -> str:
            kind, title, pid = ctypes.create_unicode_buffer(256), ctypes.create_unicode_buffer(256), W.DWORD()
            self.u.GetClassNameW(W.HWND(hwnd), kind, 256)
            self.u.GetWindowTextW(W.HWND(hwnd), title, 256)
            self.u.GetWindowThreadProcessId(W.HWND(hwnd), ctypes.byref(pid))
            return f"{kind.value} {title.value!r} of process {pid.value}"
        self.u.WindowFromPoint.argtypes, self.u.WindowFromPoint.restype, self.u.GetForegroundWindow.restype = [W.POINT], W.HWND, W.HWND
        at = W.POINT()
        self.u.GetCursorPos(ctypes.byref(at))
        return f"at ({at.x}, {at.y}) is {named(self.u.WindowFromPoint(at))}, in front is {named(self.u.GetForegroundWindow())}"
    def glide(self, start: Point, end: Point, steps: int = 12) -> None:
        for one in paced(steps + 1):
            self.move(start[0] + (end[0] - start[0]) * one / steps, start[1] + (end[1] - start[1]) * one / steps)
def run(walk: Callable[[Driven, argparse.Namespace], object], more: Callable[[argparse.ArgumentParser], object] = lambda _: None, real: Callable[[argparse.Namespace], bool] = lambda _: False) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    more(parser)
    args = parser.parse_args()
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    app = Driven(args.exe, args.identifier, real(args))
    try:
        walk(app, args)
    except SystemExit as why:
        app.wrong.append(str(why))
    except Exception as why:
        traceback.print_exc()
        app.wrong.append(f"the drive broke off: {type(why).__name__}: {why}")
    finally:
        for end in reversed(app.ends):
            try:
                end()
            except Exception as why:
                app.wrong.append(f"the drive did not end cleanly: {type(why).__name__}: {why}")
        app.wrong += app.unloaded()
        for one in app.wrong:
            print(f"::error::{one}", flush=True)
        if app.wrong:
            for one in app.known:
                print(f"::group::what {one} left\n{left(one)}\n::endgroup::", flush=True)
    print("wrong" if app.wrong else "nothing was wrong", flush=True)
    raise SystemExit(1 if app.wrong else 0)
