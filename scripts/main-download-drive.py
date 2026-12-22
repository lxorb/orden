from __future__ import annotations
import argparse
import asyncio
import http.server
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
from typing import Any
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, keyed, press, waited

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
LECTURE = "# Lecture\n\nOn sorting.\n"
HELD = b"x" * 65536
DRAG = """
const from = document.querySelector(%s), onto = document.querySelector(%s)
if (!from || !onto) return `no ${from ? 'place to drop' : 'row'}`
const dataTransfer = new DataTransfer()
const box = onto.getBoundingClientRect()
const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }
const fire = (type, on) => on.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, ...at }))
fire('dragstart', from)
fire('dragenter', onto)
if (!fire('dragover', onto)) fire('drop', onto)
fire('dragend', from)
return true
"""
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
    return waited(look, seconds)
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
    if waited(lambda: mac_panel(pid, 0.01) is None, 10):
        print(f"{name}: the panel closed after AXPress on {button} gave {pressed}", flush=True)
        return ""
    key = 53 if chosen is None else 36
    subprocess.run(["osascript", "-e", f'tell application "System Events" to key code {key}'], check=False, timeout=30)
    if waited(lambda: mac_panel(pid, 0.01) is None, 10):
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
    shown = waited(dialog, seconds)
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
    if waited(lambda: dialog() is None, 10):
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
class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        lecture = self.path == "/lecture"
        body = LECTURE.encode() if lecture else b"<!doctype html><title>Lectures</title><p>a page with a file"
        self.send_response(200)
        self.send_header("content-type", "application/octet-stream" if lecture else "text/html")
        self.send_header("content-length", str(len(body)))
        if lecture:
            self.send_header("content-disposition", 'attachment; filename="Lecture.md"')
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *_: Any) -> None:
        pass
def from_the_web(app: App, downloads: pathlib.Path) -> list[str]:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f"http://127.0.0.1:{server.server_port}"
    tab = app.eval(f"return orden.workspace.openPage({json.dumps(site + '/')})", 30)
    if not app.until(f"return orden.pages.of({json.dumps(tab)}).title === 'Lectures' ? true : null", 60):
        return ["the page with a file never loaded"]
    app.eval(f"await orden.invoke('web_navigate', {{ tab: {json.dumps(tab)}, url: {json.dumps(site + '/lecture')} }}); return true", 30)
    done = "return (await orden.invoke('web_downloads')).some((one) => one.name === 'Lecture.md' && one.state === 'done') ? true : null"
    if not app.until(done, 60):
        return ["Lecture.md was never downloaded"]
    button, row = '[data-opens="downloads"]', '.downloads .file[title="Lecture.md"]'
    ready = f"return document.querySelector({json.dumps(row + ':enabled')})?.draggable ? true : null"
    words = "orden.workspace.tabs.filter((one) => one.doc.includes('sorting')).map((one) => [one.path, one.name])"
    listed = "await orden.workspace.loadTree(); const held = orden.workspace.tree.children.filter((one) => one.name.startsWith('Lecture'))"
    wrong: list[str] = []
    def dragged(onto: str) -> None:
        if app.eval(ready) is not True:
            press(app, button, ready)
        if (said := app.eval(DRAG % (json.dumps(row), json.dumps(onto)), 30)) is not True:
            wrong.append(f"Lecture.md could not be dragged to {onto}: {said}")
    dragged("[data-space-rest]")
    copied = app.until(f"{listed}; return held.length ? await Promise.all(held.map(async (one) => [one.name, await orden.invoke('read_note', {{ path: one.path }})])) : null", 30, 1)
    print(f"Lecture.md dropped on the file list is in the space as {copied}", flush=True)
    if copied != [["Lecture.md", LECTURE]]:
        wrong.append(f"Lecture.md dropped on the file list is in the space as {copied}")
    if tabs := app.eval(f"return {words}"):
        wrong.append(f"Lecture.md dropped on the file list opened as {tabs}")
    dragged("[data-strip]")
    opened = app.until(f"const tabs = {words}; return tabs.length ? tabs : null", 30)
    print(f"Lecture.md dropped on the tab bar opened as {opened}", flush=True)
    if opened != [[None, "Lecture"]]:
        wrong.append(f"Lecture.md dropped on the tab bar opened as {opened}")
    if (held := app.eval(f"{listed}; return held.map((one) => one.name)", 30)) != ["Lecture.md"]:
        wrong.append(f"after the drop on the tab bar the space holds {held}")
    if (downloads / "Lecture.md").read_text(encoding="utf-8") != LECTURE:
        wrong.append("the downloaded Lecture.md changed")
    (downloads / "Lecture.md").unlink()
    app.eval(f"orden.workspace.activate({json.dumps(tab)}); return true", 30)
    if app.eval(ready) is not True:
        press(app, button, ready)
    press(app, row, "return document.body.innerText.includes('That file could not be read') ? true : null")
    server.shutdown()
    return wrong
class Slow(http.server.BaseHTTPRequestHandler):
    homes: list[str | None] = []
    release = threading.Event()
    def do_GET(self) -> None:
        if self.path not in ("/", "/held"):
            self.send_error(404)
            return
        self.send_response(200)
        if self.path == "/":
            self.homes.append(self.headers.get("cookie"))
            self.send_header("content-type", "text/html")
            self.send_header("cache-control", "no-store")
            self.send_header("set-cookie", f"seen={len(self.homes)}")
            self.end_headers()
            self.wfile.write(b"<!doctype html><title>Held</title><p>a page with a slow file")
            return
        self.send_header("content-type", "application/octet-stream")
        self.send_header("content-disposition", 'attachment; filename="held.bin"')
        self.send_header("content-length", str(2 * len(HELD)))
        self.end_headers()
        self.wfile.write(HELD)
        self.wfile.flush()
        self.release.wait(240)
        self.wfile.write(HELD)
    def log_message(self, *_: Any) -> None:
        pass
def moved_while_saving(app: App, downloads: pathlib.Path) -> list[str]:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Slow)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f"http://127.0.0.1:{server.server_port}"
    tab = json.dumps(app.eval(f"return orden.workspace.openPage({json.dumps(site + '/')})", 30))
    if not app.until(f"const page = orden.pages.of({tab}); return page.title === 'Held' && page.live && page.sent?.visible ? true : null", 60):
        return ["the page with a slow file never loaded"]
    app.eval(f"await orden.invoke('web_navigate', {{ tab: {tab}, url: {json.dumps(site + '/held')} }}); return true", 30)
    state = "((await orden.invoke('web_downloads')).find((one) => one.name === 'held.bin')?.state ?? null)"
    if app.until(f"return {state}", 60) != "going":
        return ["held.bin never started"]
    def moved(own: str | None) -> Any:
        app.eval(f"orden.workspace.tabs.find((one) => one.id === {tab}).apart = {json.dumps(own)}; await orden.pages.rehouse({tab}, {json.dumps(own)}); return true", 60)
        at = f"const at = (await orden.invoke('web_look', {{ tab: {tab} }})).url"
        return app.until(f"const page = orden.pages.of({tab}); if (!page.live) return null; {at}; return at.startsWith({json.dumps(site)}) ? [page.store ?? null, at] : null", 60)
    there = moved("d2448d2448d2448d")
    waited(lambda: len(Slow.homes) > 1 or None, 30)
    print(f"moved to its own web data while held.bin was {app.eval(f'return {state}')}: {there}, the cookies sent {Slow.homes}", flush=True)
    wrong: list[str] = []
    if Slow.homes != [None, None]:
        wrong.append(f"a page moved to its own web data was opened with the cookies {Slow.homes}, not twice with none")
    if (still := app.eval(f"return {state}")) != "going":
        wrong.append(f"held.bin was {still} after its page moved")
    back = moved(None)
    print(f"moved back while held.bin was {app.eval(f'return {state}')}: {back}, the cookies sent {Slow.homes}", flush=True)
    if len(Slow.homes) != 2:
        wrong.append(f"the page kept for held.bin did not come back to its own web data: {Slow.homes}")
    again = moved("d2448d2448d2448d")
    if again != there:
        wrong.append(f"moved a second time the tab is at {again}, not {there}")
    Slow.release.set()
    if app.until(f"const now = {state}; return now === 'going' ? null : now", 60) != "done":
        wrong.append(f"held.bin ended as {app.eval(f'return {state}')}")
    elif (downloads / "held.bin").read_bytes() != HELD * 2:
        wrong.append("held.bin is not whole")
    look = app.until(f"return (await orden.invoke('web_look', {{ tab: {tab} }})).url", 30)
    if not there or look != there[1]:
        wrong.append(f"after held.bin was done the tab's page is at {look}, not {there}")
    server.shutdown()
    return wrong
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
    downloads = pathlib.Path(tempfile.mkdtemp(prefix="orden-web-download-"))
    env = {**os.environ, "ORDEN_SPACES_DIR": str(spaces), "ORDEN_DOWNLOADS_DIR": str(downloads)}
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
        where = waited(lambda: landed(f"{kept}.md", places) or None, 30) or []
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
        wrong += from_the_web(app, downloads)
        wrong += moved_while_saving(app, downloads)
    finally:
        ended(process)
        shutil.rmtree(downloads, ignore_errors=True)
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
