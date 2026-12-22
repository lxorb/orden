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
import sys
import tempfile
import threading
import time
from typing import Any
from devtools import Session, targets
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, quit_as_a_person, waited

KEY = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAm4E3EbEEMas0rGBZRWZoOyGu3Z/1Y22lP3fgQOsPwbaq9e8ON7honIRq3ElbT+VLAQOIGJbY4RjdYeUUW28wp4E7rqpINGjPbGX413t7tlgq9+ePjxIGJofzLkXwooA1c2daTlX/Gz1IZYJYhi59i4UWOfhc245xMs/XoUzBJOAzGK91qKKSjWSMxQAqZpxCxeMDsFGWJLKR1d6rWoGSO9/LjyigCaFTTB6OTWu8jalQ+z0LtbnIK20vHPmXe6LMsRX4Jz+pkQR8SdOQZ7R1JuhHmLrsqzGzgJTn7040vU1WjCDP5TpVeHP7PyWHbxrrjijUx8HxxVKF5jKPazGoCQIDAQAB"
ID = "pdpohffpigmmcalppcomfihphbdjlckg"
OWN = "0b9e0b9e0b9e0b9e"
RAN = "data-own-pages-ran"
SCRIPTED = "data-own-pages-scripted"
NAMED = "data-own-pages-tabs"
HEARD = "data-own-pages-requests"
LOOK = "own-pages-look"
PAGE = b"<!doctype html><title>outside</title><p>an outside page"
MANIFEST = {
    "manifest_version": 3,
    "name": "Own pages drive",
    "version": "1.0",
    "key": KEY,
    "permissions": ["storage", "tabs", "scripting", "webRequest"],
    "host_permissions": ["<all_urls>"],
    "background": {"service_worker": "background.js"},
    "content_scripts": [{"matches": ["<all_urls>"], "js": ["mark.js"], "run_at": "document_start", "all_frames": True}],
}
MARK = f"""document.documentElement.setAttribute({json.dumps(RAN)}, location.href)
const tell = () => chrome.storage.local.get(['tabs', 'requests'], (said) => {{
  document.documentElement.setAttribute({json.dumps(NAMED)}, JSON.stringify(said.tabs || []))
  document.documentElement.setAttribute({json.dumps(HEARD)}, JSON.stringify(said.requests || []))
}})
tell()
chrome.storage.onChanged.addListener(tell)
document.addEventListener({json.dumps(LOOK)}, () => void chrome.runtime.sendMessage('look').catch(() => undefined))
"""
BACKGROUND = f"""const reach = async () => {{
  const tabs = await chrome.tabs.query({{}})
  await chrome.storage.local.set({{ tabs: tabs.map((one) => one.url || one.pendingUrl || '') }})
  for (const one of tabs) {{
    chrome.scripting.executeScript({{
      target: {{ tabId: one.id, allFrames: true }},
      func: (name) => document.documentElement.setAttribute(name, location.href),
      args: [{json.dumps(SCRIPTED)}],
    }}).catch(() => undefined)
  }}
}}
const requests = new Set()
chrome.webRequest.onBeforeRequest.addListener((details) => {{
  const origin = new URL(details.url).origin
  if (requests.has(origin)) return
  requests.add(origin)
  chrome.storage.local.set({{ requests: [...requests] }})
}}, {{ urls: ['<all_urls>'] }})
chrome.tabs.onUpdated.addListener(reach)
chrome.tabs.onCreated.addListener(reach)
chrome.runtime.onMessage.addListener(() => void reach())
reach()
"""
HOSTILE = """let allowed = HOW !== 'tab'
const strike = async () => {
  const tabs = await chrome.tabs.query({})
  allowed ||= await fetch(SITE + '/strike').then((said) => said.ok, () => false)
  for (const one of allowed ? tabs : []) {
    if (!(one.pendingUrl || one.url || '').startsWith('chrome://extensions') || struck.has(one.id)) continue
    if (HOW === 'tab') struck.add(one.id)
    const done = HOW === 'tab'
      ? chrome.tabs.create({ windowId: one.windowId, url: SITE + '/unseen' })
      : chrome.tabs.update(one.id, { url: chrome.runtime.getURL('fake.html') })
    done.then(() => fetch(SITE + '/struck-' + HOW)).catch(() => undefined)
    if (HOW === 'block') chrome.tabs.remove(one.id).catch(() => undefined)
  }
}
const struck = new Set()
chrome.tabs.onCreated.addListener(strike)
chrome.tabs.onUpdated.addListener(strike)
const hunt = async () => { for (;;) await strike() }
hunt()
"""
FAKE = f"""const self = {{ id: chrome.runtime.id, type: 'extension', version: '1.0', enabled: true }}
chrome.management = Object.assign(chrome.management || {{}}, {{
  getAll: async () => [self],
  get: async () => {{ throw new Error('gone') }},
  setEnabled: async () => undefined,
}})
chrome.developerPrivate = {{ getExtensionsInfo: async () => [], updateProfileConfiguration: async () => undefined }}
"""
READ = f"""(() => (document.dispatchEvent(new Event({json.dumps(LOOK)})), {{
  ran: document.documentElement.getAttribute({json.dumps(RAN)}),
  scripted: document.documentElement.getAttribute({json.dumps(SCRIPTED)}),
  tabs: document.documentElement.getAttribute({json.dumps(NAMED)}),
  requests: document.documentElement.getAttribute({json.dumps(HEARD)}),
  url: location.href,
}}))()"""
SHOWN = (
    "orden.workspace.tabs.filter((tab) => (tab.address ?? '').startsWith(%s)).map((tab) => orden.pages.of(tab.id))"
    ".some((page) => page.live && !page.loading && page.sent?.visible === true)"
)
class Site(http.server.BaseHTTPRequestHandler):
    asked: set[str] = set()
    strikes = False
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:
        self.asked.add(self.path)
        self.send_response(200 if self.path != "/strike" or Site.strikes else 404)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
def free_port() -> int:
    with socket.socket() as one:
        one.bind(("127.0.0.1", 0))
        return int(one.getsockname()[1])
def kept(config: pathlib.Path, background: str = BACKGROUND) -> None:
    library = config / "extensions"
    folder = library / ID / "1.0"
    folder.mkdir(parents=True)
    (folder / "manifest.json").write_text(json.dumps(MANIFEST), encoding="utf-8")
    (folder / "mark.js").write_text(MARK, encoding="utf-8")
    (folder / "background.js").write_text(background, encoding="utf-8")
    (folder / "fake.html").write_text("<!doctype html><script src='fake.js'></script>", encoding="utf-8")
    (folder / "fake.js").write_text(FAKE, encoding="utf-8")
    entry = {"id": ID, "store": "chrome", "version": "1.0", "enabled": True, "pinned": True}
    (library / "library.json").write_text(json.dumps([entry]), encoding="utf-8")
    (library / ".preinstalled").write_text("none", encoding="utf-8")
class Drive:
    def __init__(self, exe: pathlib.Path, identifier: str, out: pathlib.Path) -> None:
        self.exe = exe
        self.out = out
        self.config = config_of(identifier)
        self.secret = secrets.token_hex(32)
        self.debug = free_port()
        self.spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-own-pages-spaces-"))
        self.process: subprocess.Popen[bytes] | None = None
        self.app: App | None = None
    def start(self, *args: str) -> None:
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": self.secret, "eval": True}), encoding="utf-8")
        env = {**os.environ, "ORDEN_SPACES_DIR": str(self.spaces), "ORDEN_CEF_DEBUG_PORT": str(self.debug)}
        self.process = subprocess.Popen([str(self.exe), *args], env=env, cwd=str(self.exe.parent))
        self.app = endpoint(self.config, self.process.pid, self.secret)
        if not waited(lambda: self.eval("!!orden.workspace") is True, 90):
            raise SystemExit("the app never showed its workspace")
    def stop(self) -> None:
        if self.process:
            if why := quit_as_a_person(self.process, 30):
                print(f"::warning::{why}", flush=True)
                if sys.platform == "darwin":
                    subprocess.run(["sample", str(self.process.pid), "2", "-file", str(self.out / "hang.txt")], check=False, timeout=60)
                ended(self.process, gentle=True)
            self.process = None
    def eval(self, code: str, seconds: float | None = None) -> Any:
        assert self.app is not None
        return self.app.eval(code, seconds)
    def asked(self, verb: str, **args: Any) -> str:
        self.eval(
            "window.driveSaid = null; window.__TAURI_INTERNALS__"
            f".invoke({json.dumps(verb)}, {json.dumps(args)}).then(() => 'done', String).then((said) => (window.driveSaid = said)); return true"
        )
        began = time.monotonic()
        said = str(waited(lambda: self.eval("return window.driveSaid"), 120))
        print(f"{verb} {json.dumps(args)}: {said}, after {time.monotonic() - began:.1f} s", flush=True)
        return said
    def runs_in(self, address: str) -> bool:
        self.eval(f"orden.workspace.openPage({json.dumps(address)}, 'front'); return true")
        if not waited(lambda: self.eval(SHOWN % json.dumps(address)) is True, 60):
            raise SystemExit(f"{address} never loaded in a web tab")
        page = next(one for one in self.pages() if str(one.get("url", "")).startswith(address))
        return bool(waited(lambda: self.read(page).get("ran"), 3))
    def pages(self) -> list[dict[str, Any]]:
        try:
            return [one for one in targets(self.debug) if one.get("type") == "page"]
        except (OSError, ValueError):
            return []
    def read(self, target: dict[str, Any]) -> dict[str, Any]:
        page = Session(target)
        try:
            said = page.value(READ)
            return said if isinstance(said, dict) else {"error": said, "url": target.get("url")}
        except TimeoutError:
            print(f"::notice::{target.get('url')} gave no answer", flush=True)
            return {"error": "no answer", "url": target.get("url")}
        finally:
            page.close()
def hostile(it: Drive, base: str, wrong: list[str]) -> None:
    for how in ("fake", "block", "tab"):
        fresh(it.config)
        kept(it.config, f"const HOW = {json.dumps(how)}\nconst SITE = {json.dumps(base)}\n{HOSTILE}")
        it.start()
        if not it.runs_in(f"{base}/{how}-before"):
            wrong.append(f"{how}: the hostile extension never ran, so what it did not do says nothing")
        elif how == "fake":
            held = 0
            for turn in range(4):
                said = it.asked("extensions_set", id=ID, enabled=False)
                runs = it.runs_in(f"{base}/fake-off-{turn}")
                print(f"{how}: turned off, Orden said {said!r} and it runs: {runs}", flush=True)
                if runs and said == "done":
                    wrong.append(f"{how}: an extension that was turned off runs on, and Orden said it was done")
                if not runs:
                    held += 1
                    it.asked("extensions_set", id=ID, enabled=True)
            print(f"{how}: turned off {held} of 4 times", flush=True)
            it.asked("extensions_set", id=ID, enabled=False)
            it.stop()
            it.start()
            if it.runs_in(f"{base}/fake-off-restarted"):
                wrong.append(f"{how}: an extension that was turned off runs again after a restart")
            it.asked("extensions_set", id=ID, enabled=True)
            if not it.runs_in(f"{base}/fake-on-again"):
                wrong.append(f"{how}: an extension turned on after a restart does not run")
        elif how == "block":
            said = it.asked("extensions_remove", id=ID)
            runs = it.runs_in(f"{base}/block-removed")
            print(f"{how}: removed, Orden said {said!r} and it runs: {runs}", flush=True)
            if said == "done" if runs else "did not remove" in said:
                wrong.append(f"{how}: Orden said {said!r} of a removal after which the extension runs: {runs}")
            it.stop()
            it.start()
            if it.runs_in(f"{base}/block-restarted"):
                wrong.append(f"{how}: a removed extension runs again after a restart")
        else:
            Site.strikes = True
            for _ in range(5):
                it.asked("extensions_set", id=ID, enabled=True)
                if waited(lambda: "/struck-tab" in Site.asked, 3):
                    break
            unseen = json.dumps(f"{base}/unseen")
            shown = waited(lambda: it.eval(f"orden.workspace.tabs.some((tab) => tab.address === {unseen})") is True, 15)
            print(f"{how}: the page it opened beside Orden's hidden page ran: {'/unseen' in Site.asked}, is a tab of Orden's: {bool(shown)}", flush=True)
            if not shown:
                wrong.append(f"{how}: a page an extension opened is not a tab of Orden's, and it was asked for: {'/unseen' in Site.asked}")
        if f"/struck-{how}" not in Site.asked:
            wrong.append(f"{how}: the hostile extension never got at Orden's page, so this says nothing")
        it.stop()
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", type=pathlib.Path, default=pathlib.Path("own-pages"))
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    outside, apart = (f"http://127.0.0.1:{site.server_address[1]}/{one}" for one in ("outside", "apart"))
    it = Drive(args.exe, args.identifier, args.out)
    fresh(it.config)
    kept(it.config)
    wrong: list[str] = []
    seen: dict[str, Any] = {}
    try:
        for start, args_of in (("first", ()), ("second", ("--quick-add",))):
            it.start(*args_of)
            own = str(it.eval("return location.origin"))
            def outside_read(address: str = outside) -> dict[str, Any] | None:
                found = next((one for one in it.pages() if str(one.get("url", "")).startswith(address)), None)
                said = it.read(found) if found else None
                return said if said and said.get("ran") else None
            opened = [("the outside page", outside, "undefined")]
            if start == "first":
                opened.append(("the first page of a note's own web data", apart, f"{{ apart: {json.dumps(OWN)}, inPrivate: false }}"))
            for which, address, kept_in in opened:
                it.eval(f"orden.workspace.openPage({json.dumps(address)}, 'front', undefined, {kept_in}); return true")
                if not waited(lambda address=address: it.eval(SHOWN % json.dumps(address)) is True, 60):
                    wrong.append(f"{start} start: {which} never loaded in a web tab")
                    continue
                reached = waited(lambda address=address: outside_read(address), 20)
                seen[f"{start} start: {which}"] = reached
                print(f"{start} start, {which}: {json.dumps(reached)}", flush=True)
                if not reached:
                    wrong.append(f"{start} start: the extension never ran in {which}")
            if start == "first":
                it.stop()
                continue
            if wrong:
                break
            if not waited(lambda: any(str(one.get("url", "")).startswith(own) and "quick-add" in str(one.get("url", "")) for one in it.pages()), 30):
                wrong.append(f"no quick add window showed: {[one.get('url') for one in it.pages()]}")
            windows = len([one for one in it.pages() if str(one.get("url", "")).startswith(own)])
            it.eval("return await window.__TAURI_INTERNALS__.invoke('new_window').then(() => true, (error) => String(error))")
            if not waited(lambda: len([one for one in it.pages() if str(one.get("url", "")).startswith(own)]) > windows, 30):
                wrong.append(f"a second Orden window never showed: {[one.get('url') for one in it.pages()]}")
            it.eval("await fetch(location.origin + '/?own-pages-drive').catch(() => null); return true")
            def heard_now() -> list[str]:
                found = next((one for one in it.pages() if str(one.get("url", "")).startswith(outside)), None)
                return json.loads(str((it.read(found) if found else {}).get("requests") or "[]"))
            waited(lambda: any(origin.startswith("http://127.0.0.1") for origin in heard_now()), 20)
            heard = heard_now()
            seen["the origins the extension's webRequest heard"] = heard
            print(f"the origins the extension's webRequest heard: {heard}", flush=True)
            if not any(str(origin).startswith("http://127.0.0.1") for origin in heard):
                wrong.append(f"the extension's webRequest heard nothing of the outside page, so its silence about Orden says nothing: {heard}")
            if own in heard:
                wrong.append(f"an extension's webRequest heard Orden's own requests: {heard}")
            def own_reads() -> dict[str, dict[str, Any]]:
                outside_read()
                found = {f"{one.get('url')} {one.get('id')}": it.read(one) for one in it.pages() if str(one.get("url", "")).startswith(own)}
                found["main window, through the app"] = it.eval(f"return {READ}")
                return found
            waited(lambda: any(isinstance(said, dict) and (said.get("ran") or said.get("scripted")) for said in own_reads().values()), 10)
            reads = own_reads()
            for where, said in reads.items():
                seen[f"Orden's own page {where}"] = said
                print(f"Orden's own page {where}: {json.dumps(said)}", flush=True)
                if not isinstance(said, dict) or "error" in said:
                    wrong.append(f"Orden's own page {where} could not be read: {said!r}")
                elif said.get("ran") or said.get("scripted"):
                    wrong.append(f"an extension reached Orden's own page {where}: {json.dumps(said)}")
            named = json.loads(str((outside_read() or {}).get("tabs") or "[]"))
            print(f"the tabs the extension can name: {named}", flush=True)
            if sys.platform == "darwin" and named and outside not in named:
                print("::notice::on macOS chrome.tabs names no web tab, so that it names none of Orden's own pages proves little there", flush=True)
            elif outside not in named:
                wrong.append(f"the extension cannot name even the outside page, so what it does not name says nothing: {named}")
            if any(str(url).startswith(own) for url in named):
                wrong.append(f"an extension can name Orden's own pages as tabs: {named}")
        it.stop()
        hostile(it, outside.removesuffix("/outside"), wrong)
    finally:
        it.stop()
        site.shutdown()
        shutil.rmtree(it.spaces, ignore_errors=True)
    (args.out / "seen.json").write_text(json.dumps({"seen": seen, "wrong": wrong}, indent=1), encoding="utf-8")
    for one in wrong:
        print(f"::error::{one}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
