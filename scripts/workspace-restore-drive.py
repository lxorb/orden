from __future__ import annotations
import argparse
import contextlib
import http.server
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
import urllib.request
from typing import Any, Callable
from devtools import Session, targets
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, forward, press, waited

PAGE = b"<!doctype html><title>page</title><body>a page</body>"
SETTLED = 3
WALKS = 6
SHAPE = (
    "const ws = orden.workspace; const origin = /^https?:\\/\\/127\\.0\\.0\\.1:\\d+/;"
    "const one = (t) => t.kind === 'web' ? 'web ' + String(t.address ?? '').replace(origin, '') : t.kind;"
    "const walk = (f) => f.kind === 'pane'"
    " ? { tabs: ws.tabsIn(f.id).map(one), shown: ws.tabsIn(f.id).filter((t) => t.id === f.activeTabId).map(one)[0] ?? null }"
    " : { along: f.along, parts: f.parts.map((one) => [Math.round(one.share * 100), walk(one.frame)]) };"
    "return JSON.stringify(walk(ws.panes.frame))"
)
MARK = "Typed before the end"
DRAFT = f"orden.workspace.tabs.find((t) => t.kind === 'note' && t.path === null && t.doc.startsWith({json.dumps(MARK)}))"
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("cache-control", "no-store")
        self.send_header("content-length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)
def free_port() -> int:
    with socket.socket() as one:
        one.bind(("127.0.0.1", 0))
        return int(one.getsockname()[1])
def launch(exe: pathlib.Path, config: pathlib.Path, spaces: pathlib.Path, debug: int, again: bool) -> tuple[subprocess.Popen[bytes], App]:
    if not again:
        fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    env = {**os.environ, "ORDEN_SPACES_DIR": str(spaces), "ORDEN_CEF_DEBUG_PORT": str(debug)}
    process = subprocess.Popen([str(exe)], env=env, cwd=str(exe.parent), start_new_session=sys.platform != "win32")
    app = endpoint(config, process.pid, secret)
    if app.until("return orden.workspace?.restored ? true : null", 90) is not True:
        raise SystemExit("the app never answered")
    forward(app, process.pid)
    time.sleep(2)
    return process, app
def killed(process: subprocess.Popen[bytes]) -> None:
    if sys.platform != "win32" and process.poll() is None:
        os.killpg(process.pid, signal.SIGKILL)
    ended(process)
    time.sleep(2)
def undrawn(process: subprocess.Popen[bytes], debug: int) -> None:
    with urllib.request.urlopen(f"http://127.0.0.1:{debug}/json/version", timeout=10) as said:
        tools = Session(json.loads(said.read()))
    until, killed = time.monotonic() + 60, set[int]()
    with contextlib.suppress(ConnectionError):
        while time.monotonic() < until:
            for one in tools.call("SystemInfo.getProcessInfo").get("processInfo", []):
                if one["type"] == "GPU" and one["id"] not in killed:
                    killed.add(one["id"])
                    with contextlib.suppress(ProcessLookupError):
                        os.kill(one["id"], signal.SIGKILL)
    tools.close()
    try:
        process.wait(10)
    except subprocess.TimeoutExpired:
        raise SystemExit(f"the app outlived the end of {len(killed)} graphics processes") from None
    print(f"after {len(killed)} graphics processes were killed the engine ended the app with {process.returncode}", flush=True)
def started_again(process: subprocess.Popen[bytes], exe: pathlib.Path) -> None:
    process.wait(20)
    def again() -> int | None:
        for line in subprocess.run(["ps", "-axww", "-o", "pid=,args="], capture_output=True, text=True, check=True).stdout.splitlines():
            pid, ran = line.strip().split(" ", 1)
            if ran.strip().startswith(str(exe)) and "--type=" not in ran:
                return int(pid)
        return None
    pid = waited(again, 20, 0.05)
    if pid is None:
        raise SystemExit(f"Orden ended with {process.returncode} and did not start again")
    os.kill(pid, signal.SIGKILL)
def crash(debug: int) -> None:
    for target in targets(debug):
        if target.get("type") == "page" and (target.get("url") or "").startswith(("http://tauri.localhost/", "tauri://localhost/")):
            tools = Session(target)
            try:
                tools._socket.send(json.dumps({"id": 1, "method": "Page.crash", "params": {}}))
                time.sleep(0.5)
            finally:
                tools.close()
            return
    raise SystemExit(f"no page of the window among {[one.get('url') for one in targets(debug)]}")
def came_back(app: App) -> None:
    time.sleep(2)
    if app.until("return orden.workspace?.restored ? true : null", 60) is not True:
        raise SystemExit("the window never came back")
    time.sleep(2)
def typing(app: App) -> None:
    app.eval(
        f"const t = ({DRAFT}); clearInterval(window.__typing);"
        " window.__typing = setInterval(() => orden.workspace.replace(t.doc + ' word', t), 100); return true"
    )
def opened(app: App, address: str, ask: str = "front") -> str:
    tab = app.eval(f"return orden.workspace.openPage({json.dumps(address)}, {json.dumps(ask)})")
    if not isinstance(tab, str):
        raise SystemExit(f"no web tab: {tab}")
    return tab
def arranged(app: App, url: str) -> None:
    app.eval(f"const ws = orden.workspace; ws.openBlank(); ws.replace({json.dumps(MARK)}, ws.active); return true")
    if app.until(f"return ({DRAFT}) ? true : null", 10) is not True:
        raise SystemExit(f"no draft to type into: {app.eval('return orden.workspace.tabs.map((t) => [t.kind, t.path, t.doc.slice(0, 40)])')}")
    first = opened(app, f"{url}/first")
    second = opened(app, f"{url}/second")
    app.eval(f"orden.workspace.split('row', {json.dumps(second)}); return true")
    app.eval(
        f"const ws = orden.workspace; const pane = ws.panes.all.at(-1).id; ws.moveTab({json.dumps(first)}, pane);"
        f" ws.activate(({DRAFT}).id); return true"
    )
def walked_as_it_opens(app: App, url: str, turn: int) -> str | None:
    want = f"{url}/walked-{turn}"
    tab = app.eval(
        "const ws = orden.workspace; const pane = ws.panes.all.at(-1);"
        f" const id = ws.openPage({json.dumps(f'{url}/fresh-{turn}')}, 'front', ws.tabsIn(pane.id)[0].id);"
        " const since = performance.now(); const tick = () => { const page = orden.pages.of(id);"
        f" if (page.live && !page.opening) return void orden.pages.go(id, {json.dumps(want)});"
        " if (performance.now() - since < 30000) setTimeout(tick, 1) }; tick(); return id"
    )
    if not isinstance(tab, str):
        return f"no web tab to walk: {tab}"
    page = f"orden.pages.of({json.dumps(tab)})"
    if app.until(f"return {page}.at && !{page}.loading && orden.workspace.tabs.find((t) => t.id === {json.dumps(tab)})?.address === {page}.at || null", 30) is not True:
        return f"the web tab walked as its page opened never landed: {app.eval(f'return [{page}.at, {page}.loading]')}"
    time.sleep(1.5)
    at = app.eval(f"return {page}.at")
    return None if at == want else f"the web tab walked to /walked-{turn} as its page opened went on to {str(at).replace(url, '')}"
def changed(app: App, url: str, turn: int) -> None:
    typing(app)
    time.sleep(1)
    opened(app, f"{url}/opened-{turn}", "behind")
    lost = walked_as_it_opens(app, url, turn)
    if lost:
        raise SystemExit(lost)
    walked = app.eval(
        "const ws = orden.workspace; const pane = ws.panes.all.at(-1);"
        " const tab = ws.tabsIn(pane.id).find((t) => t.id === pane.activeTabId && t.kind === 'web');"
        f" if (!tab) return 'no web tab in front in the last pane'; void orden.pages.go(tab.id, {json.dumps(f'{url}/again-{turn}')}); return tab.id"
    )
    if app.until(f"return orden.workspace.tabs.find((t) => t.id === {json.dumps(walked)})?.address?.endsWith('/again-{turn}') || null", 30) is not True:
        raise SystemExit(f"the web tab never went to /again-{turn}: {walked}")
    app.eval(
        "const ws = orden.workspace; const frame = ws.panes.frame;"
        f" ws.panes.resize(frame.id, {0.3 + 0.1 * turn}, 2000); ws.panes.settle(); return true"
    )
def draft(app: App) -> str:
    said = app.eval(f"return ({DRAFT})?.doc ?? ''")
    return said if isinstance(said, str) else ""
def compared(app: App, how: str, shape: str, words: str) -> list[str]:
    wrong: list[str] = []
    now = app.eval(SHAPE)
    if now != shape:
        wrong.append(f"{how}: the workspace came back as {now}, not {shape}")
    back = draft(app)
    if not back.startswith(words):
        wrong.append(f"{how}: the draft came back with {len(back)} letters, not the {len(words)} typed {SETTLED - 1} s before")
    return wrong
TABS = (
    "const ws = orden.workspace; const name = (p) => (p ?? '').split(/[\\\\/]/).at(-1);"
    "return JSON.stringify({ tabs: ws.tabs.map((t) => [name(t.path), name(t.essential), t.doc]), front: name(ws.active?.path) })"
)
def told(words: bool) -> str:
    notes = [["Plain.md", "", "# Plain\nplain words\n"], ["Kept.md", "Kept.md", "# Kept\nkept words\n"]]
    return json.dumps({"tabs": [[name, kept, doc if words else ""] for name, kept, doc in notes], "front": "Kept.md"}, separators=(",", ":"))
def of_a_folder(exe: pathlib.Path, config: pathlib.Path, spaces: pathlib.Path, debug: int) -> list[str]:
    wrong: list[str] = []
    drawer = pathlib.Path(tempfile.mkdtemp(prefix="orden-restore-drawer-"))
    process, app = launch(exe, config, spaces, debug, again=False)
    def again(meanwhile: Callable[[], Any] = lambda: None) -> None:
        nonlocal process, app
        came_back(app)
        killed(process)
        meanwhile()
        process, app = launch(exe, config, spaces, debug, again=True)
    def compare(how: str, want: str) -> None:
        now = app.until(f"const said = (() => {{ {TABS} }})(); return said === {json.dumps(want)} ? said : null", 20)
        print(f"{how}: {app.eval(TABS)}", flush=True)
        if now != want:
            wrong.append(f"{how}: the tabs are {app.eval(TABS)}, not {want}")
    try:
        for name in ("Home", "Trip"):
            said = app.eval(f"await orden.workspace.addSpace({json.dumps(name)}); return true", 60)
            shown = f"const ws = orden.workspace, space = ws.activeSpace; return space?.name === {json.dumps(name)} && ws.tree?.path === space.root ? space.root : null"
            root = app.until(shown, 30)
            if not isinstance(root, str):
                raise SystemExit(f"no space {name}: {said}, {root}, {app.eval('return orden.workspace.spaces')}, {[one.name for one in spaces.iterdir()]}")
        trip = pathlib.Path(root) if pathlib.Path(root).is_dir() else pathlib.Path(root).parent
        said = app.eval(
            "const ws = orden.workspace; const root = ws.activeSpace.root;"
            " for (const name of ['Plain', 'Kept'])"
            " await orden.invoke('write_note', { path: `${root}/${name}.md`, content: `# ${name}\\n${name.toLowerCase()} words\\n` });"
            " await ws.loadTree(); for (const tab of [...ws.tabs]) ws.close(tab.id); await ws.open(`${root}/Plain.md`);"
            " ws.showPanel('tree');"
            " ws.bookmarks.put(root, [{ kind: 'note', path: 'Kept.md', text: '' }]); return ws.active?.path ?? null",
            60,
        )
        if not isinstance(said, str):
            raise SystemExit(f"no note open in {root}: {said}")
        press(app, "ul[aria-label='Essentials'] .tile", "return orden.workspace.active?.essential ? true : null")
        compare("an Essential opened", told(True))
        again()
        compare("the app was killed with an Essential in front", told(True))
        again(lambda: shutil.move(str(trip), str(drawer / "Trip")))
        compare("the folder is not there", told(False))
        again()
        compare("the folder is not there at a second start", told(False))
        if app.until("return document.querySelector('.unloaded')?.textContent.includes('Could not load.') || null", 10) is not True:
            wrong.append("the tab in front does not say that it could not load")
        if trip.exists():
            raise SystemExit(f"{trip} was made again while it was away: {[one.name for one in trip.iterdir()]}")
        shutil.move(str(drawer / "Trip"), str(trip))
        press(app, ".unloaded button", "return orden.workspace.active?.doc ? true : null", 20)
        compare("the folder is back, and Retry was pressed", told(True))
        again()
        compare("the app was killed after the folder came back", told(True))
    except SystemExit as error:
        wrong.append(str(error))
    finally:
        killed(process)
        shutil.rmtree(drawer, ignore_errors=True)
    return wrong
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{site.server_address[1]}"
    config = config_of(args.identifier)
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-restore-spaces-"))
    debug = free_port()
    wrong: list[str] = []
    process, app = launch(args.exe, config, spaces, debug, again=False)
    try:
        arranged(app, url)
        for turn in range(WALKS):
            lost = walked_as_it_opens(app, url, 10 + turn)
            if lost:
                wrong.append(lost)
        ends = ["the page reloaded", "the window's page crashed", "the app was killed"]
        if sys.platform != "win32":
            ends += ["every graphics mode failed", "Orden restarted itself"]
        for turn, how in enumerate(ends):
            changed(app, url, turn)
            if how == "the page reloaded":
                shape, words = app.eval(SHAPE), draft(app)
                app.eval("setTimeout(() => location.reload(), 0); return true")
            else:
                time.sleep(1)
                shape, words = app.eval(SHAPE), draft(app)
                time.sleep(SETTLED - 1)
            if how == "the window's page crashed":
                crash(debug)
            if how == "every graphics mode failed":
                undrawn(process, debug)
            if how == "Orden restarted itself":
                shape = app.eval(SHAPE)
                words = str(app.eval(f"const said = ({DRAFT}).doc; void orden.invoke('plugin:process|restart'); return said"))
                started_again(process, args.exe)
            if how in ("the app was killed", "every graphics mode failed", "Orden restarted itself"):
                killed(process)
                process, app = launch(args.exe, config, spaces, debug, again=True)
            came_back(app)
            print(f"{how}: {shape} with {len(words)} letters typed", flush=True)
            wrong += compared(app, how, shape, words)
    except SystemExit as error:
        wrong.append(str(error))
    finally:
        killed(process)
        site.shutdown()
    try:
        wrong += of_a_folder(args.exe, config, spaces, debug)
    finally:
        shutil.rmtree(spaces, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    print("what was opened, split, moved and typed comes back after a reload, a crash, a kill, the end of every graphics mode and a restart: " + ("no" if wrong else "yes"), flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
