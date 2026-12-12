from __future__ import annotations
import argparse
import asyncio
import json
import os
import pathlib
import queue
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any, Callable
from fresh_app import ended, fresh
from native_app import config_of, endpoint, keyed

HEAR = """
window.__said = []
const note = () => {
  for (const one of document.querySelectorAll('[aria-live]')) {
    const text = one.textContent.trim()
    if (text && window.__said.at(-1) !== text) window.__said.push(text)
  }
}
new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true })
return true
"""
PAUSE = threading.Event()
def polled(look: Callable[[], Any], seconds: float) -> Any:
    stop = time.monotonic() + seconds
    while time.monotonic() < stop:
        if found := look():
            return found
        PAUSE.wait(0.25)
    return None
class Portal:
    def __init__(self) -> None:
        self.asked: queue.Queue[str] = queue.Queue()
        self.answers: queue.Queue[str | None] = queue.Queue()
        self.ready = threading.Event()
        threading.Thread(target=lambda: asyncio.run(self.serve()), daemon=True).start()
        if not self.ready.wait(60):
            raise SystemExit("::error::the stand-in file chooser portal never came up")
    async def serve(self) -> None:
        from dbus_next import BusType, Message, MessageType, Variant
        from dbus_next.aio import MessageBus
        bus = await MessageBus(bus_type=BusType.SESSION).connect()
        def heard(message: Any) -> Any:
            if message.message_type != MessageType.METHOD_CALL:
                return None
            if message.path.startswith("/org/freedesktop/portal/desktop/request/"):
                return Message.new_method_return(message)
            if message.path != "/org/freedesktop/portal/desktop":
                return None
            if message.interface == "org.freedesktop.DBus.Properties" and message.member == "Get":
                return Message.new_method_return(message, "v", [Variant("u", 4)])
            if message.interface == "org.freedesktop.DBus.Properties" and message.member == "GetAll":
                return Message.new_method_return(message, "a{sv}", [{"version": Variant("u", 4)}])
            if message.interface != "org.freedesktop.portal.FileChooser":
                return None
            options = message.body[2]
            token = options["handle_token"].value if "handle_token" in options else secrets.token_hex(4)
            path = f"/org/freedesktop/portal/desktop/request/{message.sender.lstrip(':').replace('.', '_')}/{token}"
            self.asked.put(options["current_name"].value if "current_name" in options else "")
            chosen = self.answers.get(timeout=60)
            bus.send(Message.new_method_return(message, "o", [path]))
            results = {} if chosen is None else {"uris": Variant("as", [pathlib.Path(chosen).as_uri()])}
            bus.send(Message.new_signal(path, "org.freedesktop.portal.Request", "Response", "ua{sv}", [1 if chosen is None else 0, results]))
            return True
        bus.add_message_handler(heard)
        await bus.request_name("org.freedesktop.portal.Desktop")
        self.ready.set()
        await asyncio.Event().wait()
def mac_panel(pid: int, seconds: float) -> dict[str, Any] | None:
    from ApplicationServices import AXUIElementCopyAttributeValue, AXUIElementCreateApplication
    def ax(element: Any, name: str) -> Any:
        error, value = AXUIElementCopyAttributeValue(element, name, None)
        return value if error == 0 else None
    def walk(element: Any, depth: int = 0) -> list[Any]:
        return [element] + ([one for child in ax(element, "AXChildren") or [] for one in walk(child, depth + 1)] if depth < 14 else [])
    own = AXUIElementCreateApplication(pid)
    def look() -> dict[str, Any] | None:
        windows = ax(own, "AXWindows") or []
        panels = [one for one in windows if ax(one, "AXSubrole") == "AXDialog"]
        panels += [one for window in windows for one in ax(window, "AXChildren") or [] if ax(one, "AXRole") == "AXSheet"]
        for panel in panels:
            parts = walk(panel)
            buttons = {str(ax(one, "AXTitle") or ""): one for one in parts if ax(one, "AXRole") == "AXButton"}
            fields = [one for one in parts if ax(one, "AXRole") == "AXTextField"]
            named = [one for one in fields if ax(one, "AXIdentifier") == "saveAsNameTextField"] or fields
            if "Save" in buttons and "Cancel" in buttons and named:
                about = f"{ax(panel, 'AXRole')}/{ax(panel, 'AXSubrole')} {ax(panel, 'AXTitle')!r} name {ax(named[0], 'AXValue')!r}"
                return {"save": buttons["Save"], "cancel": buttons["Cancel"], "name": named[0], "about": about}
        return None
    return polled(look, seconds)
def mac_answer(pid: int, name: str, chosen: str | None, seconds: float) -> str:
    from ApplicationServices import AXUIElementPerformAction, AXUIElementSetAttributeValue
    panel = mac_panel(pid, seconds)
    if panel is None:
        return "Orden showed no save panel"
    print(f"{name}: a save panel came: {panel['about']}", flush=True)
    button = "cancel" if chosen is None else "save"
    if chosen is not None:
        set_to = AXUIElementSetAttributeValue(panel["name"], "AXValue", pathlib.Path(chosen).name)
        print(f"{name}: setting the name gave {set_to}", flush=True)
    pressed = AXUIElementPerformAction(panel[button], "AXPress")
    if polled(lambda: mac_panel(pid, 0.01) is None, 10):
        print(f"{name}: the panel closed after AXPress on {button} gave {pressed}", flush=True)
        return ""
    key = 53 if chosen is None else 36
    subprocess.run(["osascript", "-e", f'tell application "System Events" to key code {key}'], check=False, timeout=30)
    if polled(lambda: mac_panel(pid, 0.01) is None, 10):
        print(f"{name}: the panel stayed after AXPress on {button} gave {pressed}, and closed on key {key}", flush=True)
        return ""
    return f"the save panel stayed after AXPress on {button} gave {pressed} and after key {key}"
def windows_answer(pid: int, name: str, chosen: str | None, seconds: float) -> str:
    import ctypes
    from ctypes import wintypes
    user32 = ctypes.windll.user32
    each = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def kind(window: int) -> str:
        text = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(window, text, 256)
        return text.value
    def dialog() -> int | None:
        found: list[int] = []
        def one(window: int, _: int) -> bool:
            owner = wintypes.DWORD()
            user32.GetWindowThreadProcessId(window, ctypes.byref(owner))
            if owner.value == pid and kind(window) == "#32770" and user32.IsWindowVisible(window):
                found.append(window)
            return True
        user32.EnumWindows(each(one), 0)
        return found[0] if found else None
    shown = polled(dialog, seconds)
    if shown is None:
        return "Orden showed no save dialog"
    print(f"{name}: a save dialog came", flush=True)
    if chosen is not None:
        edits: list[int] = []
        def child(window: int, _: int) -> bool:
            if kind(window) == "Edit" and user32.IsWindowVisible(window):
                edits.append(window)
            return True
        named = user32.GetDlgItem(shown, 0x47C)
        user32.EnumChildWindows(named or shown, each(child), 0)
        print(f"{name}: the name field is {'inside the file name box' if named else 'the first edit'}", flush=True)
        if not edits:
            return "the save dialog has no name field"
        user32.SendMessageW(edits[0], 0x000C, 0, ctypes.c_wchar_p(chosen))
        held = ctypes.create_unicode_buffer(1024)
        user32.SendMessageW(edits[0], 0x000D, 1024, held)
        print(f"{name}: the name field holds {hidden(held.value)!r} of {len(edits)} edits", flush=True)
    user32.PostMessageW(shown, 0x0111, 2 if chosen is None else 1, 0)
    if polled(lambda: dialog() is None, 10):
        print(f"{name}: the dialog closed on {'cancel' if chosen is None else 'save'}", flush=True)
        return ""
    return "the save dialog stayed after it was answered"
def hidden(text: str) -> str:
    return text.replace(str(pathlib.Path.home()), "~")
def landed(name: str, places: list[pathlib.Path]) -> list[pathlib.Path]:
    found = [place / name for place in places if (place / name).is_file()]
    if found or sys.platform.startswith("linux"):
        return found
    home = pathlib.Path.home()
    for folder, inside, files in os.walk(home):
        if name in files:
            return [pathlib.Path(folder) / name]
        if len(pathlib.Path(folder).relative_to(home).parts) >= 4:
            inside.clear()
    return []
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    portal = Portal() if sys.platform.startswith("linux") else None
    config = config_of(args.identifier)
    fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-main-download-"))
    out = pathlib.Path(tempfile.mkdtemp(prefix="orden-main-download-out-"))
    home = pathlib.Path.home()
    places = [out, home / "Downloads", home / "Desktop", home / "Documents", home]
    env = {**os.environ, "ORDEN_SPACES_DIR": str(spaces)}
    process = subprocess.Popen([str(args.exe)], env=env)
    dropped, kept = f"dropped-{secrets.token_hex(4)}", f"kept-{secrets.token_hex(4)}"
    wrong: list[str] = []
    try:
        app = endpoint(config, process.pid, secret, 8)
        def answered(name: str, chosen: str | None) -> str:
            if sys.platform == "darwin":
                return mac_answer(process.pid, name, chosen, 30)
            if sys.platform == "win32":
                return windows_answer(process.pid, name, chosen, 30)
            assert portal is not None
            try:
                asked = portal.asked.get(timeout=30)
            except queue.Empty:
                return "Orden asked the file chooser portal for no place"
            portal.answers.put(chosen)
            return "" if asked == name else f"Orden offered the name {asked!r}"
        app.until("return document.readyState === 'complete' && typeof orden === 'object' && document.querySelector('[aria-live]') ? true : null", 90)
        app.eval(HEAR, 30)
        keyed(process.pid, app)
        app.eval("if (!orden.workspace.spaces.length) await orden.workspace.addSpace('Saves'); return true", 60)
        root = app.until("const ws = orden.workspace, root = ws.activeSpace?.root; return root && ws.tree && ws.tree.path === root ? root : null", 60)
        def exported(stem: str, chosen: str | None) -> str:
            note = str(pathlib.Path(str(root)) / f"{stem}.md")
            app.eval("await orden.invoke('write_note', { path: %s, content: %s }); return true" % (json.dumps(note), json.dumps(f"the note {stem}")), 30)
            app.until(f"void orden.workspace.loadTree(); return orden.workspace.entryAt({json.dumps(note)}) ? true : null", 30, 1)
            app.eval(f"await orden.workspace.openRow({json.dumps(note)}); return true", 30)
            app.until(f"return orden.workspace.active?.path === {json.dumps(note)} ? true : null", 30)
            ran = app.answer("", verb="commands.run", args={"id": "export-md"})
            if not ran.get("ok"):
                return f"export-md did not run: {ran}"
            return answered(f"{stem}.md", chosen)
        if why := exported(dropped, None):
            wrong.append(f"a note exported, then cancelled: {why}")
        if why := exported(kept, str(out / f"{kept}.md")):
            wrong.append(f"a note exported, then saved: {why}")
        folder = app.until("return localStorage.getItem('orden:export-folder')", 30)
        if isinstance(folder, str):
            there = pathlib.Path(folder)
            listed = sorted(one.name for one in there.iterdir())[:10] if there.is_dir() else []
            print(f"Orden keeps {hidden(folder)} as the last save folder; {kept}.md there: {(there / f'{kept}.md').exists()}; it holds {listed}", flush=True)
            places.append(there)
        else:
            print(f"Orden keeps no last save folder: {folder}", flush=True)
        where = polled(lambda: landed(f"{kept}.md", places), 30) or []
        said = app.until(f"return window.__said.includes({json.dumps(f'Downloading {kept}.md')}) ? window.__said : null", 30) or app.eval("return window.__said", 30)
        print(f"{kept}.md: written at {[str(one) for one in where]}; the app said {said}", flush=True)
        if not where:
            wrong.append(f"{kept}.md was saved, yet no file was written in {[str(one) for one in places]}")
        elif f"the note {kept}" not in where[0].read_text(encoding="utf-8"):
            wrong.append(f"{where[0]} holds {where[0].read_text(encoding='utf-8')!r}")
        if f"Downloading {kept}.md" not in (said or []):
            wrong.append(f"Orden did not say it saves {kept}.md: it said {said}")
        if spilled := landed(f"{dropped}.md", places):
            wrong.append(f"{dropped}.md was cancelled, yet written at {[str(one) for one in spilled]}")
        if f"Downloading {dropped}.md" in (said or []):
            wrong.append(f"{dropped}.md was cancelled, yet Orden said it downloads it")
    finally:
        ended(process)
        shutil.rmtree(spaces, ignore_errors=True)
        shutil.rmtree(out, ignore_errors=True)
        for place in places[1:]:
            for name in (dropped, kept):
                (place / f"{name}.md").unlink(missing_ok=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
