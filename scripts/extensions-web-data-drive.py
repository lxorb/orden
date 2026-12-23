from __future__ import annotations
import argparse
import http.server
import importlib
import json
import os
import pathlib
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any
from devtools import Session, targets
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, forward, known, quit_as_a_person

KEY = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAm4E3EbEEMas0rGBZRWZoOyGu3Z/1Y22lP3fgQOsPwbaq9e8ON7honIRq3ElbT+VLAQOIGJbY4RjdYeUUW28wp4E7rqpINGjPbGX413t7tlgq9+ePjxIGJofzLkXwooA1c2daTlX/Gz1IZYJYhi59i4UWOfhc245xMs/XoUzBJOAzGK91qKKSjWSMxQAqZpxCxeMDsFGWJLKR1d6rWoGSO9/LjyigCaFTTB6OTWu8jalQ+z0LtbnIK20vHPmXe6LMsRX4Jz+pkQR8SdOQZ7R1JuhHmLrsqzGzgJTn7040vU1WjCDP5TpVeHP7PyWHbxrrjijUx8HxxVKF5jKPazGoCQIDAQAB"
ID = "pdpohffpigmmcalppcomfihphbdjlckg"
POPUP = f"chrome-extension://{ID}/popup.html"
OFF = "o" * 32
OWN = "d2504d2504d2504d"
MARK = "data-web-data-drive"
PAGE = b"<!doctype html><title>a page</title><p style='font:20px sans-serif;margin:40px'>a page"
MANIFEST = {
    "manifest_version": 3,
    "name": "Web data drive",
    "version": "1.0",
    "key": KEY,
    "permissions": ["storage", "tabs", "alarms", "scripting", "contextMenus"],
    "host_permissions": ["http://127.0.0.1/*"],
    "commands": {"act": {"suggested_key": {"default": "Ctrl+Shift+K"}, "description": "Act"}},
    "action": {"default_popup": "popup.html"},
    "background": {"service_worker": "background.js"},
    "content_scripts": [{"matches": ["<all_urls>"], "js": ["mark.js"], "run_at": "document_start"}],
}
MARKS = f"document.documentElement.getAttribute({json.dumps(MARK)})"
SEEN = "document.title.startsWith('{') ? document.title : null"
ROW = "Act on this page"
PICKED = (
    "(() => { const rows = [...document.querySelectorAll('[role=menu] [role=menuitem]')].filter((one) => one.getClientRects().length);"
    f" const names = rows.map((one) => one.textContent.trim()); rows[names.indexOf({json.dumps(ROW)})]?.click(); return names }})()"
)
class Site(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
class Stop(Exception):
    pass
def free_port() -> int:
    with socket.socket() as one:
        one.bind(("127.0.0.1", 0))
        return int(one.getsockname()[1])
def kept(config: pathlib.Path) -> None:
    library = config / "extensions"
    folder = library / ID / "1.0"
    folder.mkdir(parents=True)
    (folder / "manifest.json").write_text(json.dumps(MANIFEST), encoding="utf-8")
    (folder / "mark.js").write_text(
        f"document.documentElement.setAttribute({json.dumps(MARK)}, 'runs');"
        "chrome.storage.local.set({ last: location.href });"
        "const carry = new URLSearchParams(location.search).get('carry'); if (carry) chrome.runtime.sendMessage({ open: carry })",
        encoding="utf-8",
    )
    (folder / "background.js").write_text(
        "chrome.runtime.onMessage.addListener((said) => { if (said && said.open) chrome.tabs.create({ url: said.open }) });"
        "chrome.runtime.onInstalled.addListener((why) => chrome.storage.local.get('installs', (said) =>"
        " chrome.storage.local.set({ installs: [...(said.installs || []), why.reason] })));"
        "chrome.runtime.onInstalled.addListener(async () => { chrome.alarms.create('kept', { delayInMinutes: 600 });"
        " if (!(await chrome.scripting.getRegisteredContentScripts()).length) await chrome.scripting.registerContentScripts("
        "[{ id: 'kept', js: ['mark.js'], matches: ['http://127.0.0.1/never-opened'], persistAcrossSessions: true }]) });"
        "const act = (how) => chrome.storage.local.get('acts', (said) => chrome.storage.local.set({ acts: [...(said.acts || []), how] }));"
        "chrome.commands.onCommand.addListener(() => act('key')); chrome.contextMenus.onClicked.addListener(() => act('row'));"
        f"chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.create({{ id: 'act', title: {json.dumps(ROW)}, contexts: ['page'] }}))",
        encoding="utf-8",
    )
    (folder / "popup.html").write_text("<!doctype html><title>popup</title><body style='width:200px;height:80px'>popup<script src='popup.js'></script>", encoding="utf-8")
    (folder / "popup.js").write_text(
        "(async () => { const tabs = await chrome.tabs.query({ active: true, currentWindow: true });"
        " const said = await chrome.storage.local.get(['last', 'installs', 'acts']);"
        " const alarms = (await chrome.alarms.getAll()).length; const scripts = (await chrome.scripting.getRegisteredContentScripts()).length;"
        " document.title = JSON.stringify({ tabs: (tabs || []).map((one) => one.url || ''), last: said.last || null, installs: said.installs || [], acts: said.acts || [], alarms, scripts }) })()",
        encoding="utf-8",
    )
    entry = {"id": ID, "store": "chrome", "version": "1.0", "enabled": True, "pinned": True}
    (library / "library.json").write_text(json.dumps([entry]), encoding="utf-8")
    (library / ".preinstalled").write_text("none", encoding="utf-8")
class Drive:
    def __init__(self, exe: pathlib.Path, identifier: str, out: pathlib.Path) -> None:
        self.exe, self.out = exe, out
        self.config = config_of(identifier)
        self.secret = secrets.token_hex(32)
        self.debug = free_port()
        self.spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-web-data-spaces-"))
        self.process: subprocess.Popen[bytes] | None = None
        self.app: App | None = None
        self.after = "it started"
        self.read = 0
        self.args = ""
    def step(self, what: str) -> None:
        self.after = what
        print(f"step: {what}", flush=True)
    def fail(self, what: str) -> None:
        raise Stop(what)
    def alive(self) -> None:
        code = self.process.poll() if self.process else None
        if code is not None:
            self.process = None
            self.fail(f"the app died after {self.after} (exit code {code})")
    def start(self, again: bool = False) -> None:
        if not again:
            fresh(self.config)
            kept(self.config)
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": self.secret, "eval": True}), encoding="utf-8")
        env = {**os.environ, "ORDEN_SPACES_DIR": str(self.spaces), "ORDEN_CEF_DEBUG_PORT": str(self.debug), "ORDEN_CEF_ARGS": self.args}
        self.process = subprocess.Popen([str(self.exe)], env=env, cwd=str(self.exe.parent))
        self.app = endpoint(self.config, self.process.pid, self.secret)
        self.waited("!!orden.workspace", 90, "the app never showed its workspace")
        forward(self.app, self.process.pid)
        time.sleep(2)
    def stopped(self) -> None:
        if self.process:
            self.logged()
            if why := quit_as_a_person(self.process, 30):
                print(f"::warning::{why}", flush=True)
                ended(self.process, gentle=True)
            self.process = None
    def logged(self) -> None:
        try:
            log = pathlib.Path(str(self.eval("return await window.__TAURI_INTERNALS__.invoke('log_dir')", 20)))
            lines = log.read_text(encoding="utf-8", errors="replace").splitlines()
            shutil.copy(log, self.out / "orden.log")
        except (Stop, OSError, ConnectionError, ValueError, TypeError) as error:
            print(f"the app's log could not be read: {error}", flush=True)
            return
        for line in lines[self.read :]:
            if "extensions:" in line:
                print(f"log: {line[:600]}", flush=True)
        self.read = len(lines)
    def eval(self, code: str, seconds: float | None = None) -> Any:
        self.alive()
        assert self.app is not None
        return self.app.eval(code, seconds)
    def waited(self, code: str, seconds: float, why: str) -> Any:
        until = time.monotonic() + seconds
        last: Any = None
        while time.monotonic() < until:
            last = self.eval(code)
            if last not in (None, False, "", []) and not (isinstance(last, dict) and "error" in last):
                return last
            time.sleep(0.5)
        self.fail(f"{why}: {last!r}")
    def every(self) -> list[dict[str, Any]]:
        self.alive()
        try:
            return list(targets(self.debug))
        except (OSError, ValueError):
            return []
    def opened(self, url: str) -> str:
        self.eval(f"orden.workspace.openPage({json.dumps(url)}, 'front'); return true")
        return str(self.waited(f"orden.workspace.tabs.find((tab) => (tab.address ?? '').startsWith({json.dumps(url)}))?.id ?? null", 40, f"no tab opened {url}"))
    def separate(self, tab: str, own: str = OWN) -> None:
        self.shown(tab)
        moved = (
            f"const tab = orden.workspace.tabs.find((one) => one.id === {json.dumps(tab)}); tab.apart = {json.dumps(own)};"
            f" await orden.pages.rehouse({json.dumps(tab)}, {json.dumps(own)}); return orden.pages.of({json.dumps(tab)}).life.store"
        )
        print(f"tab {tab} has separate web data: {self.waited(moved, 60, 'the tab never moved to separate web data')}", flush=True)
    def shown(self, tab: str) -> None:
        shown = (
            f"(() => {{ const page = orden.pages.of({json.dumps(tab)}); if (page.live && page.sent?.visible) return true;"
            f" orden.workspace.activate({json.dumps(tab)}); return null }})()"
        )
        self.waited(shown, 40, f"tab {tab} never showed")
        time.sleep(1)
    def page(self, path: str) -> Session:
        until = time.monotonic() + 30
        while time.monotonic() < until:
            found = next((one for one in self.every() if one.get("type") == "page" and str(one.get("url", "")).split("?")[0].endswith(path)), None)
            if found:
                return Session(found)
            time.sleep(0.5)
        self.fail(f"no page at {path}: {[one.get('url') for one in self.every()]}")
        raise AssertionError
    def runs(self, tab: str, path: str, again: str) -> bool:
        self.shown(tab)
        page = self.page(path)
        try:
            page.call("Page.navigate", {"url": str(page.value("location.origin")) + path + "?" + again})
            until = time.monotonic() + 20
            while time.monotonic() < until:
                if page.value("location.search") == "?" + again and page.value("document.readyState") == "complete":
                    break
                time.sleep(0.3)
            time.sleep(1.5)
            return page.value(MARKS) == "runs"
        finally:
            page.close()
    def marked(self, tab: str, path: str) -> bool:
        self.shown(tab)
        page = self.page(path)
        try:
            return page.value(MARKS) == "runs"
        finally:
            page.close()
    def popup(self, tab: str) -> dict[str, Any]:
        self.shown(tab)
        self.waited(
            f"(() => {{ const button = [...document.querySelectorAll('button[data-extension=\"{ID}\"]')].find((one) => one.offsetParent);"
            " if (!button) return null; button.click(); return 'pressed' })()",
            30,
            "the extension has no button in this tab's web bar",
        )
        said: Any = None
        until = time.monotonic() + 30
        while time.monotonic() < until:
            target = next((one for one in self.every() if str(one.get("url", "")).startswith((POPUP, "chrome-error"))), None)
            if target:
                page = Session(target)
                said = page.value(f"location.href.startsWith('chrome-error') ? 'refused: ' + (document.querySelector('.error-code')?.textContent ?? '') : ({SEEN})")
                page.close()
                if said:
                    break
            time.sleep(0.5)
        self.eval("await window.__TAURI_INTERNALS__.invoke('extension_popup_close', {}); return true")
        time.sleep(1)
        if not isinstance(said, str) or not said.startswith("{"):
            problem = self.eval(f"return JSON.stringify((await window.__TAURI_INTERNALS__.invoke('extensions_list')).find((one) => one.id === {json.dumps(ID)}) ?? null)", 40)
            self.fail(f"the popup did not show what it read: {said!r} (listed: {problem})")
        return json.loads(said)
    def acted(self, tab: str) -> None:
        select = importlib.import_module("web-select-drive")
        hand = importlib.import_module("parity-keys-drive").Input()
        self.shown(tab)
        assert self.app is not None and self.process is not None
        forward(self.app, self.process.pid)
        pane = self.waited(f"(() => {{ {select.PANE % json.dumps(tab)} }})()", 20, "the page never filled its pane")
        at = select.screen(self.eval(select.INNER), pane, pane["width"] / 2, pane["height"] / 2)
        hand.click(*at)
        hand.chord("Mod-Shift-k")
        hand.click(*at, right=True)
        rows = self.waited(PICKED, 10, "the page shows no menu")
        print(f"the page's menu: {rows}", flush=True)
        if ROW not in rows:
            hand.chord("Escape")
    def turned(self, verb: str, args: dict[str, Any]) -> None:
        said = self.eval(f"return await window.__TAURI_INTERNALS__.invoke({json.dumps(verb)}, {json.dumps(args)}).then(() => 'done', (error) => 'ERR ' + error)", 120)
        print(f"{verb} {args}: {said}", flush=True)
        if said != "done":
            self.fail(f"{verb} failed: {said}")
ALLOY_ONLY = sys.platform == "darwin"
OTHER = "e3615e3615e3615e"
def front() -> int:
    asn = subprocess.run(["lsappinfo", "front"], capture_output=True, text=True, check=False).stdout.strip()
    said = subprocess.run(["lsappinfo", "info", "-only", "pid", asn], capture_output=True, text=True, check=False).stdout
    digits = "".join(one for one in said.split("=")[-1] if one.isdigit())
    return int(digits or 0)
def on_screen(pid: int) -> list[dict[str, Any]]:
    import Quartz
    listed = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID) or []
    return [
        {"layer": int(one.get("kCGWindowLayer", 0)), "alpha": float(one.get("kCGWindowAlpha", 1)), "bounds": dict(one.get("kCGWindowBounds", {})), "name": str(one.get("kCGWindowName") or "")}
        for one in listed
        if int(one.get("kCGWindowOwnerPID", 0)) == pid
    ]
def taken(pid: int, seconds: float) -> list[dict[str, Any]] | None:
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        if front() == pid:
            return on_screen(pid)
        time.sleep(0.1)
    return None
def stays_behind(it: Drive, pid: int, seconds: float, what: str) -> None:
    windows = taken(pid, seconds)
    if windows is not None:
        it.fail(f"Orden took the front from Finder when {what}, with on the screen: {windows}")
def behind_finder(it: Drive, pid: int) -> None:
    subprocess.run(["open", "-a", "Finder"], check=False)
    until = time.monotonic() + 20
    while front() == pid and time.monotonic() < until:
        time.sleep(0.25)
    if front() == pid:
        it.fail("Finder never came to the front")
def moved(it: Drive, tab: str, own: str) -> None:
    it.eval(
        f"const tab = orden.workspace.tabs.find((one) => one.id === {json.dumps(tab)}); tab.apart = {json.dumps(own)};"
        f" void orden.pages.rehouse({json.dumps(tab)}, {json.dumps(own)}); return true"
    )
def carried(it: Drive, base: str) -> None:
    assert it.process is not None
    pid = it.process.pid
    tab = it.opened(f"{base}/four")
    it.shown(tab)
    it.step("Finder is in front while a tab moves to a separate web data opened before")
    behind_finder(it, pid)
    moved(it, tab, OWN)
    known = taken(pid, 10)
    print(f"Orden {'took' if known is not None else 'left'} the front moving a tab to a web data opened before: {known}", flush=True)
    it.step("Finder is in front while a tab moves to a second separate web data")
    behind_finder(it, pid)
    moved(it, tab, OTHER)
    stays_behind(it, pid, 10, "a web data opened the first time")
    it.step("Finder is in front while the extension's worker opens a tab")
    page = it.page("/four")
    try:
        page.call("Page.navigate", {"url": f"{base}/four?carry={base}/carried"})
    finally:
        page.close()
    found = time.monotonic() + 40
    while time.monotonic() < found:
        if it.eval(f"return orden.workspace.tabs.some((one) => (one.address ?? '').startsWith({json.dumps(base + '/carried')}))"):
            break
        if front() == pid:
            it.fail("Orden took the front from Finder when an extension opened a tab")
        time.sleep(0.1)
    else:
        it.fail("the tab the extension's worker opened never reached Orden")
    stays_behind(it, pid, 5, "an extension opened a tab")
    it.step("no window Chrome made for a web data is on the screen")
    shown = [one for one in on_screen(pid) if one["layer"] == 0 and one["alpha"] > 0]
    print(f"Orden's windows on the screen: {shown}", flush=True)
    if len(shown) != 1:
        it.fail(f"Orden has {len(shown)} windows on the screen, not its one: {shown}")
    it.step("Orden quits")
    from AppKit import NSRunningApplication
    running = NSRunningApplication.runningApplicationWithProcessIdentifier_(pid)
    if running is None or not running.terminate():
        it.fail("Orden could not be asked to quit")
    try:
        code = it.process.wait(60)
    except subprocess.TimeoutExpired:
        it.fail("Orden did not quit within 60 seconds of being asked")
        raise
    it.process = None
    if code != 0:
        it.fail(f"Orden quit with exit code {code}")
def drive(it: Drive, base: str) -> None:
    it.start()
    count = iter(range(1, 100))
    def pair(what: str) -> dict[str, tuple[str, str]]:
        it.step(f"a tab in the global web data and a tab in separate web data are opened {what}")
        at = next(count)
        one, two = it.opened(f"{base}/one{at}"), it.opened(f"{base}/two{at}")
        it.separate(two)
        return {"global": (one, f"/one{at}"), "separate": (two, f"/two{at}")}
    def everywhere(tabs: dict[str, tuple[str, str]], running: bool, what: str) -> None:
        for name, (tab, path) in tabs.items():
            until = time.monotonic() + (20 if running else 0)
            while True:
                runs = it.runs(tab, path, f"{what.replace(' ', '-')}{int(time.monotonic() * 1000)}")
                if runs == running or time.monotonic() >= until:
                    break
            if runs != running:
                it.fail(f"{what}, it {'does not run' if running else 'still runs'} in the tab with the {name} web data")
    def restarted() -> None:
        it.stopped()
        it.start(again=True)
    tabs = pair("at the start")
    it.step("the extension runs in both web data")
    everywhere(tabs, True, "installed")
    it.step("each tab's popup reads its own tab and its own web data's storage")
    for name, (tab, path) in tabs.items():
        said = it.popup(tab)
        print(f"the popup over the {name} tab: {said}", flush=True)
        if not str(said.get("last") or "").split("?")[0].endswith(path):
            it.fail(f"the popup over the {name} tab read another web data's storage: {said}")
        seen = [str(url).split("?")[0][-len(path):] for url in said.get("tabs") or []]
        if ALLOY_ONLY and not seen:
            print(f"::warning::on macOS every page is an Alloy view with no tab Chromium can name, so the popup over the {name} tab sees none", flush=True)
        elif seen != [path]:
            it.fail(f"the popup over the {name} tab sees another tab as its tab: {said}")
    it.step("the extension's shortcut and its row in the page's menu act in both web data")
    for name, (tab, _) in tabs.items():
        it.acted(tab)
        until = time.monotonic() + (0 if ALLOY_ONLY else 10)
        while (acts := it.popup(tab).get("acts")) != ["key", "row"] and time.monotonic() < until:
            time.sleep(0.5)
        if acts == ["key", "row"]:
            if ALLOY_ONLY:
                print(f"::warning::on macOS the extension's shortcut and its row now act in the {name} web data: #2591 is gone, take its note out of this drive", flush=True)
            continue
        said = f"in the {name} web data the extension heard {acts}, not its shortcut and then its row"
        if not ALLOY_ONLY:
            it.fail(said)
        known(2591, f"{said}; on macOS every page is an Alloy view")
    it.step("turned off, it stops in both web data")
    it.turned("extensions_set", {"id": ID, "enabled": False})
    everywhere(tabs, False, "turned off")
    it.step("turned on, it runs again in both web data")
    it.turned("extensions_set", {"id": ID, "enabled": True})
    everywhere(tabs, True, "turned back on")
    it.step("turned off with the separate tab closed, Orden restarts and it is turned on: it runs at once")
    it.turned("extensions_set", {"id": ID, "enabled": False})
    it.eval(f"orden.workspace.close({json.dumps(tabs['separate'][0])}); return true")
    time.sleep(2)
    if (it.config / "extensions" / ID).exists():
        it.fail("an extension that is off still has its folder where the engine looks for it")
    restarted()
    three = it.opened(f"{base}/three")
    everywhere({"global": (three, "/three")}, False, "turned off and restarted")
    it.turned("extensions_set", {"id": ID, "enabled": True})
    everywhere({"global": (three, "/three")}, True, "turned off, restarted and turned on")
    it.step("Orden restarts and a tab in that separate web data opens: it runs there too")
    restarted()
    tabs = pair("after the restart")
    it.step("the first page after the restart already had the extension when it loaded")
    if not it.marked(*tabs["global"]):
        it.fail("the first page after the restart loaded before the extension was there")
    everywhere(tabs, True, "turned on while no tab used that web data")
    it.step("after three restarts each web data has seen the extension installed once, its storage kept")
    for name, (tab, _) in tabs.items():
        said = it.popup(tab)
        if said.get("installs", []).count("install") != 1:
            it.fail(f"in the {name} web data the extension was told it was installed {said.get('installs')!r}, not once")
        if (said.get("alarms"), said.get("scripts")) != (1, 1):
            it.fail(f"in the {name} web data the extension lost its alarm or its registered script over the restarts: {said}")
    if ALLOY_ONLY:
        carried(it, base)
        it.start(again=True)
        tabs = pair("after Orden quit")
    it.step("removed while it is off, it is gone from both web data and from what they keep")
    it.turned("extensions_set", {"id": ID, "enabled": False})
    it.turned("extensions_remove", {"id": ID})
    everywhere(tabs, False, "removed")
    restarted()
    if kept_still := entry(it):
        it.fail(f"a removed extension is still in {kept_still}")
    everywhere(pair("after the restart"), False, "removed and restarted")
    migrated(it, base)
def entry(it: Drive) -> dict[str, Any]:
    found: dict[str, Any] = {}
    for file in sorted((it.config / "chromium").glob("**/*Preferences")):
        try:
            kept = json.loads(file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        one = kept.get("extensions", {}).get("settings", {}).get(ID)
        if one:
            where = str(file.relative_to(it.config / "chromium"))
            found[where] = {key: one.get(key) for key in ("location", "path", "state", "disable_reasons", "creation_flags")}
    return found
def left(it: Drive) -> None:
    it.stopped()
    print(f"the extension's entry in the global web data once Orden quit: {json.dumps(entry(it))}", flush=True)
def migrated(it: Drive, base: str) -> None:
    it.step("an older Orden handed the extension on the command line; this Orden starts three times: installed once more, then never again")
    it.stopped()
    it.args = f"load-extension={it.config / 'extensions' / ID / '1.0'}"
    it.start()
    tab = it.opened(f"{base}/old")
    if not it.runs(tab, "/old", "old"):
        it.fail("the extension did not run when handed on the command line")
    it.args = ""
    library = it.config / "extensions"
    (library / OFF / "1.0").mkdir(parents=True)
    (library / OFF / "1.0" / "manifest.json").write_text(json.dumps({"manifest_version": 3, "name": "Turned off", "version": "1.0"}), encoding="utf-8")
    entries = json.loads((library / "library.json").read_text(encoding="utf-8"))
    (library / "library.json").write_text(json.dumps([*entries, {**entries[0], "id": OFF, "enabled": False}]), encoding="utf-8")
    seen = []
    for at in range(3):
        left(it)
        it.start(again=True)
        said = it.popup(it.opened(f"{base}/new{at}"))
        print(f"the popup after start {at + 1} of this Orden: {said}", flush=True)
        seen.append(said.get("installs"))
        listed = it.eval("return (await window.__TAURI_INTERNALS__.invoke('extensions_list')).map((one) => [one.id, one.enabled])", 40)
        if sorted(listed) != sorted([[OFF, False], [ID, True]]):
            it.fail(f"moving from the command line changed what is installed or what is on: {listed}")
    left(it)
    if seen != [["install", "install"]] * 3:
        it.fail(f"moving from the command line told the extension it was installed, start by start: {seen!r}, not once more")
    updated(it, base)
def both(it: Drive, base: str, at: str) -> dict[str, list[str]]:
    one, two = it.opened(f"{base}/global-{at}"), it.opened(f"{base}/note-{at}")
    it.separate(two)
    said = {name: it.popup(tab).get("installs") or [] for name, tab in (("global", one), ("note", two))}
    print(f"installs {at}: {said}", flush=True)
    return said
def updated(it: Drive, base: str) -> None:
    it.step("a note's own web data gets the extension, then Orden quits")
    it.start(again=True)
    before = both(it, base, "before")
    left(it)
    it.step("the extension is updated while no web data runs: each web data is told of an update once, never of an install")
    library = it.config / "extensions"
    old, new = library / ID / "1.0", library / ID / "1.1"
    shutil.copytree(old, new)
    (new / "manifest.json").write_text(json.dumps({**MANIFEST, "version": "1.1"}), encoding="utf-8")
    entry = {"id": ID, "store": "chrome", "version": "1.1", "enabled": True, "pinned": True}
    (library / "library.json").write_text(json.dumps([entry]), encoding="utf-8")
    it.start(again=True)
    after = both(it, base, "after the update")
    left(it)
    it.start(again=True)
    again = both(it, base, "after one more start")
    left(it)
    wanted = {name: [*said, "update"] for name, said in before.items()}
    if after != wanted or again != wanted:
        it.fail(f"an update was told as {after} and then {again}, not as one update each: {wanted}")
    if old.exists():
        it.fail(f"the older version's folder stayed once no web data loaded from it: {sorted(one.name for one in old.parent.iterdir())}")
    removed_unopened(it, base)
def removed_unopened(it: Drive, base: str) -> None:
    it.step("removed while a note's own web data is not open: its folder goes at once, so that web data has nothing to load once it opens")
    it.start(again=True)
    for tab in it.eval("return orden.workspace.tabs.filter((tab) => tab.apart).map((tab) => tab.id)"):
        it.eval(f"orden.workspace.close({json.dumps(tab)}); return true")
    it.waited("!orden.workspace.tabs.some((tab) => tab.apart)", 20, "a tab with a note's own web data stayed open")
    left(it)
    it.start(again=True)
    it.turned("extensions_remove", {"id": ID})
    folder = it.config / "extensions" / ID
    if folder.exists():
        it.fail(f"the removed extension's folder stayed: {sorted(one.name for one in folder.iterdir())}")
    for start in ("the same start", "one more start"):
        tab = it.opened(f"{base}/apart")
        it.separate(tab)
        if it.runs(tab, "/apart", f"apart{int(time.monotonic() * 1000)}"):
            it.fail(f"removed while a note's own web data was not open, it runs there once that web data opens, in {start}")
        left(it)
        print(f"after {start} the web data still name the removed extension in {json.dumps(entry(it))}", flush=True)
        if start == "the same start":
            it.start(again=True)
    if folder.exists():
        it.fail("the removed extension's folder came back")
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", default="extensions-web-data", type=pathlib.Path)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    it = Drive(args.exe, args.identifier, args.out)
    wrong = None
    try:
        drive(it, f"http://127.0.0.1:{site.server_address[1]}")
    except Stop as stop:
        wrong = str(stop)
    except (OSError, ConnectionError) as error:
        wrong = f"the drive lost the app after {it.after}: {error}"
    finally:
        it.stopped()
        site.shutdown()
        shutil.rmtree(it.spaces, ignore_errors=True)
    if wrong:
        print(f"::error::{wrong}", flush=True)
        return 1
    print("an extension's popup, storage, on and off and removal follow each tab's own web data", flush=True)
    return 0
if __name__ == "__main__":
    raise SystemExit(main())
