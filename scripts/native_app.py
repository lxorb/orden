from __future__ import annotations
import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.error
import urllib.request
from typing import Any, Callable
from fresh_app import places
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
class App:
    def __init__(self, port: int, secret: str, patience: float = 20, pid: int = 0, config: pathlib.Path | None = None) -> None:
        self.port, self.secret, self.patience, self.pid, self.config = port, secret, patience, pid, config
    def answer(self, code: str, seconds: float | None = None, verb: str = "eval", args: dict[str, Any] | None = None) -> dict[str, Any]:
        body = json.dumps({"verb": verb, "args": args or {"code": code, "yes": True}, "rest": []}).encode()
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
PRESS = """((what) => {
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
  const all = [...document.querySelectorAll(what)]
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
def press(app: App, what: str, then: str, seconds: float = 10) -> None:
    if not failed(app.eval(then)):
        raise SystemExit(f"{what}: what pressing it should do ({then}) holds before it is pressed, so the press would show nothing")
    code = f"return {PRESS}({json.dumps(what)})"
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
        import ctypes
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
def unanswered(app: App) -> str:
    said = app.answer("return true", 40)
    if app.config is None:
        return f"asked with 40 s of patience it said {said}"
    log = places(app.config.name)["logs"] / "orden.log"
    print("::group::the app never answered: the end of its log, and where its threads are", flush=True)
    print("\n".join(log.read_text(encoding="utf-8", errors="replace").splitlines()[-60:]) if log.exists() else f"there is no {log}", flush=True)
    if sys.platform == "win32":
        print(stacks(app.pid), flush=True)
    print("::endgroup::", flush=True)
    return f"asked with 40 s of patience it said {said}; {state(app.config, app.pid)}"
def children(pid: int) -> list[tuple[int, str]]:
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
def stacks(pid: int, symbols: str = "", seconds: float = 60) -> str:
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
    import ctypes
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
    import threading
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
def keyed(pid: int, app: App | None = None, seconds: float = 90) -> None:
    if sys.platform != "darwin":
        return
    import subprocess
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
    stop = time.monotonic() + seconds
    while True:
        held = ask(HELD_SHELLS)
        if held == []:
            return []
        if time.monotonic() > stop:
            return held if isinstance(held, list) else [str(held)]
        time.sleep(0.25)
def _close_on_windows(pid: int) -> int:
    import ctypes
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
    from Xlib import X, display, protocol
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
        said = window.get_full_property(owner, X.AnyPropertyType)
        if not said or pid not in said.value or window.get_attributes().map_state != X.IsViewable:
            continue
        if deleting not in (window.get_wm_protocols() or []):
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
