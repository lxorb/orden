from __future__ import annotations
import argparse
import http.server
import json
import os
import pathlib
import secrets
import shutil
import socket
import subprocess
import tempfile
import threading
import sys
import time
import traceback
from typing import Any
from devtools import Session, targets
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, forward

KEY = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwdo9/Kh8CEYCi0o8S9p3h8xS0iUJLIGLTqGEgqlR1/fvCT2+3+E43pV1DEN5FegPtcQCLOcsxu2NxGndyfSos1iC+zAJ0ZMGRzA+p0sb8IXArLoF7NqwoACB9YL2WgRBI5TIHkhmCumCKhMDPu95EMbP9fIh6a+beOSvOlf5l/XHe389VT3du2Ye/jePST83N8kvsaO1ZXDSeEqRkUDO9+ZbK6xtSeNYP3Wq6fUoJR/nKrXGIsrjvFwVL7y1dl95l755DojljjaJggd4C5Zebp37Wu97f8IXWKosHW6SuqmAD4C5SQgRc0MzEVirC4aETcrMb+pZpWayKecbd71dNQIDAQAB"
ID = "kjoieacefidgoibopehdfpkabkpahcma"
POPUP = f"chrome-extension://{ID}/popup.html"
OWN = "51a7b9bd351a7b9b"
MANIFEST = {
    "manifest_version": 3,
    "name": "Sign-in drive",
    "version": "1.0",
    "key": KEY,
    "permissions": ["storage"],
    "host_permissions": ["<all_urls>"],
    "background": {"service_worker": "background.js"},
    "externally_connectable": {"matches": ["http://localhost/*"]},
    "action": {"default_popup": "popup.html"},
}
BACKGROUND = (
    "chrome.runtime.onMessageExternal.addListener((said, sender, answer) => {"
    " if (!said || !said.fork) return false;"
    " chrome.storage.local.set({ signed: said.fork }).then(() => answer('signed')); return true })"
)
POPUP_JS = """Promise.all([chrome.tabs.query({ active: true, currentWindow: true }), chrome.storage.local.get('signed')]).then(([tabs, said]) => {
  document.title = JSON.stringify({ tab: (tabs[0] && tabs[0].url) || null, id: (tabs[0] && tabs[0].id) ?? null, signed: said.signed || null, closes: typeof globalThis.__ordenPopupCloses })
})
document.getElementById('signin').onclick = () => chrome.tabs.create({ url: AUTHORIZE }).finally(() => window.close())
document.getElementById('done').onclick = () => window.close()
document.getElementById('gone').onclick = () => chrome.tabs.getCurrent().then((own) => chrome.tabs.remove(own.id))"""
PAGE = b"<!doctype html><title>a page</title><p style='font:20px sans-serif;margin:40px'>a page"
AUTHORIZE = f"""<!doctype html><title>authorize</title>
<body style="font:20px sans-serif;margin:40px;background:#fff;color:#123">
<h1>Sign in to the drive</h1><p>The account page an extension opened to sign in.</p>
<script>chrome.runtime.sendMessage({json.dumps(ID)}, {{ fork: 'from-' + location.host }}, (said) => {{ document.title = 'forked ' + said }})</script>""".encode()
DRAWN = """(() => {
  const words = (document.body?.innerText ?? '').replace(/\\s+/g, ' ').trim()
  const drawn = [...document.querySelectorAll('body *')].filter((one) => { const box = one.getBoundingClientRect(); return box.width > 0 && box.height > 0 }).length
  return { href: location.href, title: document.title, words: words.slice(0, 160), code: (words.match(/\\bERR_[A-Z_]+/) ?? [null])[0], drawn }
})()"""
PANEL = "document.querySelectorAll('.popup.orden-bubble').length"
SHOWN = "(() => { const all = orden.pages.each().filter(([, one]) => one.sent && one.sent.visible); return all[0] ? { tab: all[0][0], url: all[0][1].url, store: all[0][1].store ?? null, private: all[0][1].inPrivate ?? false } : null })()"
PASS = "ghmbeldphafepmbegfdlkpapadhbakde"
PASS_LINK = f"https://chromewebstore.google.com/detail/proton-pass-free-password/{PASS}"
ONBOARDING = "https://account.proton.me/pass/extension-onboarding"
UBLOCK = "ddkjiahejlhfcafbddmgiahcphecmpfh"
UBLOCK_LINK = f"https://chromewebstore.google.com/detail/ublock-origin-lite/{UBLOCK}"
class Site(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        body = AUTHORIZE if self.path.startswith("/authorize") else PAGE
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
class Stop(Exception):
    pass
class Away(Exception):
    pass
WORKERS = ("service_worker", "shared_worker", "worker", "background_page", "browser")
UNREACHED = ("the store could not be reached", "the store did not hand out that extension")
ALLOY_ONLY = sys.platform == "darwin"
CHALLENGED = ("captcha", "verify you are human", "human verification")
OFFLINE = ("ERR_NAME_NOT_RESOLVED", "ERR_CONNECTION_", "ERR_INTERNET_DISCONNECTED", "ERR_TIMED_OUT", "ERR_NETWORK_CHANGED", "ERR_ADDRESS_UNREACHABLE")
def free_port() -> int:
    with socket.socket() as one:
        one.bind(("127.0.0.1", 0))
        return int(one.getsockname()[1])
def kept(config: pathlib.Path, authorize: str) -> None:
    library = config / "extensions"
    folder = library / ID / "1.0"
    folder.mkdir(parents=True)
    (folder / "manifest.json").write_text(json.dumps(MANIFEST), encoding="utf-8")
    (folder / "background.js").write_text(BACKGROUND, encoding="utf-8")
    (folder / "popup.html").write_text("<!doctype html><title>popup</title><body style='width:240px;height:90px'><button id='signin'>Sign in</button><button id='done'>Done</button><button id='gone'>Gone</button><script src='popup.js'></script>", encoding="utf-8")
    (folder / "popup.js").write_text(POPUP_JS.replace("AUTHORIZE", json.dumps(authorize)), encoding="utf-8")
    entry = {"id": ID, "store": "chrome", "version": "1.0", "enabled": True, "pinned": True}
    (library / "library.json").write_text(json.dumps([entry]), encoding="utf-8")
    (library / ".preinstalled").write_text("none", encoding="utf-8")
class Drive:
    def __init__(self, exe: pathlib.Path, identifier: str, out: pathlib.Path, base: str) -> None:
        self.exe, self.out, self.base = exe, out, base
        self.config = config_of(identifier)
        self.secret = secrets.token_hex(32)
        self.debug = free_port()
        self.spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-signin-spaces-"))
        self.process: subprocess.Popen[bytes] | None = None
        self.app: App | None = None
        self.after = "it started"
        self.shots = 0
        self.skipped: list[str] = []
    def outside(self, what: str, run: Any) -> bool:
        try:
            run()
            return True
        except Away as away:
            self.skipped.append(f"{what}: {away}")
            print(f"::warning::SKIPPED, not passed: {what}, for a reason outside Orden: {away}", flush=True)
            return False
    def step(self, what: str) -> None:
        self.after = what
        print(f"step: {what}", flush=True)
    def fail(self, what: str) -> None:
        self.shot("failed")
        raise Stop(what)
    def shot(self, name: str) -> None:
        self.shots += 1
        try:
            import mss
            import mss.tools
            with mss.mss() as screen:
                grabbed = screen.grab(screen.monitors[0])
                mss.tools.to_png(grabbed.rgb, grabbed.size, output=str(self.out / f"{self.shots:02d}-{name}.png"))
        except Exception as error:  # noqa: BLE001 - a screenshot never decides the drive
            print(f"::warning::no screenshot {name}: {error}", flush=True)
    def alive(self) -> None:
        code = self.process.poll() if self.process else None
        if code is not None:
            self.process = None
            raise Stop(f"the app died after {self.after} (exit code {code})")
    def start(self) -> None:
        fresh(self.config)
        kept(self.config, self.base.replace("127.0.0.1", "localhost", 1) + "/authorize")
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": self.secret, "eval": True}), encoding="utf-8")
        env = {**os.environ, "ORDEN_SPACES_DIR": str(self.spaces), "ORDEN_CEF_DEBUG_PORT": str(self.debug)}
        self.process = subprocess.Popen([str(self.exe)], env=env, cwd=str(self.exe.parent))
        self.app = endpoint(self.config, self.process.pid, self.secret)
        self.waited("!!orden.workspace", 90, "the app never showed its workspace")
        forward(self.app, self.process.pid)
        time.sleep(2)
    def stopped(self) -> None:
        if self.process:
            ended(self.process, gentle=True)
            self.process = None
    def eval(self, code: str, seconds: float | None = None) -> Any:
        self.alive()
        assert self.app is not None
        return self.app.eval(code, seconds)
    def waited(self, code: str, seconds: float, why: str) -> Any:
        until = time.monotonic() + seconds
        last: Any = None
        while time.monotonic() < until:
            last = self.eval(code)
            if last not in (None, False, "", [], 0) and not (isinstance(last, dict) and "error" in last):
                return last
            time.sleep(0.5)
        self.fail(f"{why}: {last!r}")
    def every(self) -> list[dict[str, Any]]:
        self.alive()
        try:
            return list(targets(self.debug))
        except (OSError, ValueError):
            return []
    def until(self, found: Any, seconds: float, why: Any) -> Any:
        ends = time.monotonic() + seconds
        while time.monotonic() < ends:
            if said := found():
                return said
            time.sleep(0.5)
        self.fail(why())
        raise AssertionError
    def target(self, wanted: str, seconds: float = 30, old: frozenset[str] = frozenset()) -> dict[str, Any]:
        return self.until(
            lambda: next((one for one in self.every() if one.get("type") not in WORKERS and one.get("id") not in old and str(one.get("url", "")).startswith(wanted)), None),
            seconds,
            lambda: f"no page at {wanted}: {[one.get('url') for one in self.every()]}",
        )
    def opened(self, url: str) -> str:
        self.eval(f"orden.workspace.openPage({json.dumps(url)}, 'front'); return true")
        return str(self.waited(f"orden.workspace.tabs.find((tab) => tab.address === {json.dumps(url)})?.id ?? null", 40, f"no tab opened {url}"))
    def shown(self, tab: str) -> dict[str, Any]:
        shown = f"(() => {{ const one = {SHOWN}; if (one && one.tab === {json.dumps(tab)}) return one; orden.workspace.activate({json.dumps(tab)}); return null }})()"
        said = self.waited(shown, 40, f"tab {tab} never showed")
        time.sleep(1)
        return said
    def separate(self, tab: str, own: str = OWN) -> None:
        self.shown(tab)
        moved = (
            f"const tab = orden.workspace.tabs.find((one) => one.id === {json.dumps(tab)}); tab.apart = {json.dumps(own)};"
            f" await orden.pages.rehouse({json.dumps(tab)}, {json.dumps(own)}); return orden.pages.of({json.dumps(tab)}).store ?? null"
        )
        print(f"tab {tab} has separate web data: {self.waited(moved, 60, 'the tab never moved to separate web data')}", flush=True)
    def popup(self, tab: str, ext: str) -> Session:
        self.shown(tab)
        self.eval("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true")
        old = frozenset(str(one.get("id")) for one in self.every())
        self.waited(
            f"(() => {{ const button = [...document.querySelectorAll('button[data-extension=\"{ext}\"]')].find((one) => one.offsetParent);"
            " if (!button) return null; button.click(); return 'pressed' })()",
            30,
            f"{ext} has no button in this tab's web bar",
        )
        return Session(self.target(f"chrome-extension://{ext}/", old=old))
    def told(self, page: Session) -> dict[str, Any]:
        until = time.monotonic() + 20
        said: Any = None
        while time.monotonic() < until:
            said = page.value("document.title")
            if isinstance(said, str) and said.startswith("{"):
                return json.loads(said)
            time.sleep(0.3)
        self.fail(f"the popup never said what it read: {said!r}")
        raise AssertionError
    def closed_panel(self, what: str) -> None:
        until = time.monotonic() + 10
        while time.monotonic() < until:
            if self.eval(PANEL) == 0:
                return
            time.sleep(0.3)
        self.fail(f"{what}: its panel stayed open, empty and dark, after the popup closed itself")
    def front(self, wanted: str) -> dict[str, Any]:
        front = f"(() => {{ const one = {SHOWN}; return one && one.url.startsWith({json.dumps(wanted)}) ? one : null }})()"
        return self.waited(front, 30, f"no tab at {wanted} came to the front")
def drawn(drive: Drive, page: Session, what: str, ready: Any) -> dict[str, Any]:
    said: Any = None
    until = time.monotonic() + 40
    while time.monotonic() < until:
        drive.alive()
        said = page.value(DRAWN)
        if isinstance(said, dict) and ready(said):
            return said
        time.sleep(1)
    drive.fail(f"{what} shows nothing: {said}")
    raise AssertionError
def shown_at(drive: Drive, url: str, what: str, ready: Any) -> dict[str, Any]:
    until = time.monotonic() + 40
    while True:
        page: Session | None = None
        try:
            page = Session(drive.target(url))
            return drawn(drive, page, what, ready)
        except ConnectionError:
            if time.monotonic() > until:
                raise
            time.sleep(0.5)
        finally:
            if page:
                page.close()
def signed_in(drive: Drive, which: str, tab: str, url: str) -> None:
    drive.step(f"the popup over the tab in the {which} web data reads that tab and opens a sign-in tab in that web data")
    shown = drive.shown(tab)
    store, private = shown["store"], shown["private"]
    page = drive.popup(tab, ID)
    drive.told(page)
    closer = "gone" if which == "separate" and not ALLOY_ONLY else "done"
    page.value(f"setTimeout(() => document.getElementById({json.dumps(closer)}).click(), 0)")
    page.close()
    drive.closed_panel(f"the {which} popup closed itself through its {closer} button")
    page = drive.popup(tab, ID)
    said = drive.told(page)
    if said.get("tab") != url:
        page.close()
        drive.fail(f"the popup over the {which} tab reads {said.get('tab')!r} as its tab, not {url!r}")
    if not ALLOY_ONLY and not isinstance(said.get("id"), int):
        page.close()
        drive.fail(f"the popup over the {which} tab was not given Chromium's own tab for it: {said}")
    if said.get("closes") != "undefined":
        page.close()
        drive.fail(f"the popup's page can reach the panel's close itself: {said}")
    if said.get("signed"):
        page.close()
        drive.fail(f"the popup in the {which} web data is signed in before it signed in: {said}")
    page.value("setTimeout(() => document.getElementById('signin').click(), 0)")
    page.close()
    drive.closed_panel(f"the {which} popup closed itself as it opened its sign-in tab")
    authorize = drive.base.replace("127.0.0.1", "localhost", 1) + "/authorize"
    shown = drive.front(authorize)
    if (shown.get("store"), shown.get("private")) != (store, private):
        drive.fail(f"the sign-in tab opened in the web data {shown.get('store')!r} (private {shown.get('private')!r}), not in {store!r} (private {private!r}), where the extension that opened it runs")
    seen = shown_at(drive, authorize, "the sign-in tab", lambda one: one.get("drawn", 0) >= 2 and str(one.get("title", "")).startswith("forked"))
    drive.shot(f"{which}-signin-tab")
    print(f"the sign-in tab in the {which} web data: {seen}", flush=True)
    page = drive.popup(tab, ID)
    said = drive.told(page)
    page.close()
    drive.eval("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true")
    if not str(said.get("signed") or "").startswith("from-localhost"):
        drive.fail(f"the extension in the {which} web data is not signed in after its sign-in tab answered: {said}")
    print(f"the extension in the {which} web data is signed in: {said}", flush=True)
def installed(drive: Drive, link: str, ext: str) -> None:
    said = drive.eval(f"return await window.__TAURI_INTERNALS__.invoke('extensions_install', {{ link: {json.dumps(link)} }}).then((one) => JSON.stringify(one), (error) => 'ERR ' + error)", 180)
    print(f"installed: {str(said)[:200]}", flush=True)
    if isinstance(said, str) and said.startswith("ERR") and any(why in said for why in UNREACHED):
        raise Away(f"{link} could not be downloaded: {said}")
    if not isinstance(said, str) or said.startswith("ERR") or ext not in said or '"pending":true' in said:
        drive.fail(f"{link} did not install and run: {said!r}")
def ublock(drive: Drive, tab: str) -> None:
    drive.step("uBlock Origin Lite's popup names the site of the tab it opened over")
    page = drive.popup(tab, UBLOCK)
    said = drawn(drive, page, "uBlock Origin Lite's popup", lambda one: one.get("drawn", 0) >= 10 and "127.0.0.1" in str(one.get("words")))
    page.close()
    drive.shot("ublock-popup")
    if "not a website" in str(said.get("words")):
        drive.fail(f"uBlock Origin Lite's popup says the tab it opened over is not a website: {said}")
    print(f"uBlock Origin Lite's popup: {said}", flush=True)
    drive.eval("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true")
HOLDING = 2
def onboarded(drive: Drive) -> None:
    drive.step("Proton Pass runs in the global web data and in the note's own, and opens its page about its install once in each")
    def workers() -> list[dict[str, Any]]:
        return [one for one in drive.every() if one.get("type") == "service_worker" and str(one.get("url", "")).startswith(f"chrome-extension://{PASS}/")]
    drive.until(lambda: len(workers()) >= HOLDING, 60, lambda: f"Proton Pass never ran in {HOLDING} web data: {workers()}")
    pages = (
        f"orden.workspace.tabs.filter((tab) => (tab.address ?? '').startsWith({json.dumps(ONBOARDING)}))"
        ".map((tab) => ({ tab: tab.id, store: tab.apart ?? null }))"
    )
    seen = drive.waited(f"(() => {{ const all = {pages}; return all.length >= {HOLDING} ? all : null }})()", 40, "Proton Pass did not open its page about its install in each web data")
    print(f"Proton Pass's pages about its install: {seen} with {len(workers())} workers", flush=True)
    if len(seen) != HOLDING or len({one["store"] for one in seen}) != HOLDING:
        drive.fail(f"Proton Pass's page about its install did not open once in each of the {HOLDING} web data: {seen}")
    for one in seen:
        drive.eval(f"orden.workspace.close({json.dumps(one['tab'])}); return true")
    drive.waited(f"{pages}.length === 0 || null", 20, "Proton Pass's pages about its install never closed")
def proton(drive: Drive, tab: str) -> None:
    onboarded(drive)
    drive.step("Proton Pass's Sign in with Proton opens Proton's sign-in page in a tab, and its popup's panel goes")
    page = drive.popup(tab, PASS)
    drawn(drive, page, "Proton Pass's popup", lambda one: "Sign in with" in str(one.get("words")))
    pressed = page.value("(() => { const one = [...document.querySelectorAll('button')].find((each) => /Sign in with/.test(each.innerText)); if (!one) return null; one.click(); return 'pressed' })()")
    page.close()
    if pressed != "pressed":
        drive.fail("Proton Pass's popup has no Sign in with Proton button")
    drive.closed_panel("Proton Pass's popup closed itself as it opened Proton's sign-in")
    drive.front("https://account.proton.me/")
    said = shown_at(drive, "https://account.proton.me/", "Proton's sign-in tab", lambda one: str(one.get("href", "")).startswith("chrome-error") or (one.get("drawn", 0) >= 10 and one.get("words")))
    words = str(said.get("words", "")).lower()
    failed = str(said.get("href", "")).startswith("chrome-error")
    if (failed and str(said.get("code") or "").startswith(OFFLINE)) or any(one in words for one in CHALLENGED):
        drive.shot("proton-away")
        raise Away(f"Proton's sign-in page did not come up as itself: {said}")
    if failed:
        drive.shot("proton-error")
        drive.fail(f"Proton's sign-in page failed in Orden itself: {said}")
    drive.shot("proton-signin-tab")
    print(f"Proton's sign-in tab: {said}", flush=True)
def drive(it: Drive) -> None:
    it.start()
    it.step("a tab in the global web data and a tab in a note's own web data are opened")
    one_url, two_url, three_url = f"{it.base}/one", f"{it.base}/two", f"{it.base}/three"
    one, two = it.opened(one_url), it.opened(two_url)
    it.separate(two)
    signed_in(it, "global", one, one_url)
    signed_in(it, "separate", two, two_url)
    it.shown(two)
    it.step("uBlock Origin Lite is installed from the Chrome Web Store while the tab in the note's own web data was the last one used")
    three: str | None = None
    if it.outside("uBlock Origin Lite's install", lambda: installed(it, UBLOCK_LINK, UBLOCK)):
        three = it.opened(three_url)
        print(f"the tab it runs over: {it.shown(three)}", flush=True)
        ublock(it, three)
    it.step("Proton Pass is installed from the Chrome Web Store")
    if it.outside("Proton Pass's install", lambda: installed(it, PASS_LINK, PASS)):
        three = three or it.opened(three_url)
        it.outside("Proton's sign-in page", lambda: proton(it, three))
        later(it)
LATER = "1a7e51559a7e5155"
def held_by(it: Drive, ext: str) -> list[str]:
    held = []
    for file in sorted((it.config / "chromium").glob("**/*Preferences")):
        try:
            kept = json.loads(file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if ext in kept.get("extensions", {}).get("settings", {}):
            held.append(str(file.parent.relative_to(it.config / "chromium")))
    return sorted(set(held))
def later(it: Drive) -> None:
    it.step("a note's web data first opened after Proton Pass was installed gets it, and opens its page about its install once there")
    tab = it.opened(f"{it.base}/later")
    it.separate(tab, LATER)
    pages = f"orden.workspace.tabs.filter((tab) => (tab.address ?? '').startsWith({json.dumps(ONBOARDING)})).map((tab) => tab.apart ?? null)"
    seen = it.waited(f"(() => {{ const all = {pages}; return all.length ? all : null }})()", 60, "Proton Pass never ran in a web data opened after its install")
    print(f"Proton Pass's pages about its install after a note's web data opened: {seen}", flush=True)
    if seen != [LATER]:
        it.fail(f"Proton Pass's page about its install opened in {seen}, not once in the web data opened after its install")
    held = it.until(lambda: (one := held_by(it, PASS)) and len(one) >= HOLDING + 1 and one, 60, lambda: f"Proton Pass is not kept by all {HOLDING + 1} web data: {held_by(it, PASS)}")
    print(f"the web data that keep Proton Pass: {held}", flush=True)
    it.step("Proton Pass is removed: no web data keeps it")
    said = it.eval(f"return await window.__TAURI_INTERNALS__.invoke('extensions_remove', {{ id: {json.dumps(PASS)} }}).then(() => 'done', (error) => 'ERR ' + error)", 120)
    if said != "done":
        it.fail(f"Proton Pass could not be removed: {said}")
    def why() -> str:
        log = pathlib.Path(str(it.eval("return await window.__TAURI_INTERNALS__.invoke('log_dir')", 20)))
        said = [line[:400] for line in log.read_text(encoding="utf-8", errors="replace").splitlines() if "extensions:" in line][-30:]
        entries = {}
        for file in sorted((it.config / "chromium").glob("**/*Preferences")):
            one = json.loads(file.read_text(encoding="utf-8")).get("extensions", {}).get("settings", {}).get(PASS)
            if one:
                entries[str(file.relative_to(it.config / "chromium"))] = {key: one.get(key) for key in ("location", "path", "state", "disable_reasons")}
        folder = it.config / "extensions" / PASS
        return f"Proton Pass is still kept after its removal: {json.dumps(entries)}, its folder {'stays' if folder.exists() else 'is gone'}, the log says {json.dumps(said)}"
    it.until(lambda: not held_by(it, PASS) and "gone", 60, why)
    live = [one.get("url") for one in it.every() if str(one.get("url", "")).startswith(f"chrome-extension://{PASS}/")]
    if live:
        it.fail(f"Proton Pass still runs after its removal: {live}")
    print("Proton Pass is gone from every web data", flush=True)
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", default="extensions-signin", type=pathlib.Path)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    it = Drive(args.exe, args.identifier, args.out, f"http://127.0.0.1:{site.server_address[1]}")
    wrong = None
    try:
        drive(it)
    except Stop as stop:
        wrong = str(stop)
    except (OSError, ConnectionError) as error:
        wrong = f"the drive lost the app after {it.after}: {error} at {traceback.format_exc()!r}"
    finally:
        it.stopped()
        site.shutdown()
        shutil.rmtree(it.spaces, ignore_errors=True)
    if wrong:
        print(f"::error::{wrong}", flush=True)
        return 1
    print("an extension's sign-in opens a tab with its page in the extension's own web data, signs it in there, and its popup's panel goes", flush=True)
    if it.skipped:
        for one in it.skipped:
            print(f"::warning::SKIPPED, not passed: {one}", flush=True)
        return 0
    print("uBlock Origin Lite's popup names its site, and Proton Pass's Sign in with Proton opens Proton's sign-in page", flush=True)
    return 0
if __name__ == "__main__":
    raise SystemExit(main())
