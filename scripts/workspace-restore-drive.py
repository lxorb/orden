from __future__ import annotations
import argparse
import contextlib
import json
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import time
import urllib.request
from typing import Any, Callable
from devtools import WINDOW, Session, crash
from fresh_app import ended, fresh
from native_app import Driven, free_port, press, run, waited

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
def restored(app: Driven) -> None:
    app.launched()
    if app.until("return orden.workspace?.restored ? true : null", 60) is not True:
        raise SystemExit("the window never came back")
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
def typing(app: Driven) -> None:
    app.eval(
        f"const t = ({DRAFT}); clearInterval(window.__typing);"
        " window.__typing = setInterval(() => t.note.replace(t.doc + ' word'), 100); return true"
    )
def arranged(app: Driven, url: str) -> None:
    app.eval(f"const ws = orden.workspace; ws.openBlank(); ws.active.note.replace({json.dumps(MARK)}); return true")
    if app.until(f"return ({DRAFT}) ? true : null", 10) is not True:
        raise SystemExit(f"no draft to type into: {app.eval('return orden.workspace.tabs.map((t) => [t.kind, t.path, t.doc.slice(0, 40)])')}")
    first = app.opened(f"{url}first")
    second = app.opened(f"{url}second")
    app.eval(f"orden.workspace.split('row', {json.dumps(second)}); return true")
    app.eval(
        f"const ws = orden.workspace; const pane = ws.panes.all.at(-1).id; ws.moveTab({json.dumps(first)}, pane);"
        f" ws.activate(({DRAFT}).id); return true"
    )
def walked_as_it_opens(app: Driven, url: str, turn: int) -> str | None:
    want = f"{url}walked-{turn}"
    tab = app.eval(
        "const ws = orden.workspace; const pane = ws.panes.all.at(-1);"
        f" const id = ws.openPage({json.dumps(f'{url}fresh-{turn}')}, 'front', ws.tabsIn(pane.id)[0].id);"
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
def changed(app: Driven, url: str, turn: int) -> None:
    typing(app)
    if app.until(f"return ({DRAFT}).doc.endsWith(' word') || null", 10) is not True:
        raise SystemExit("nothing was typed into the draft")
    app.eval(f"orden.workspace.openPage({json.dumps(f'{url}opened-{turn}')}, 'behind'); return true")
    lost = walked_as_it_opens(app, url, turn)
    if lost:
        raise SystemExit(lost)
    walked = app.eval(
        "const ws = orden.workspace; const pane = ws.panes.all.at(-1);"
        " const tab = ws.tabsIn(pane.id).find((t) => t.id === pane.activeTabId && t.kind === 'web');"
        f" if (!tab) return 'no web tab in front in the last pane'; void orden.pages.go(tab.id, {json.dumps(f'{url}again-{turn}')}); return tab.id"
    )
    if app.until(f"return orden.workspace.tabs.find((t) => t.id === {json.dumps(walked)})?.address?.endsWith('/again-{turn}') || null", 30) is not True:
        raise SystemExit(f"the web tab never went to /again-{turn}: {walked}")
    app.eval(
        "const ws = orden.workspace; const frame = ws.panes.frame;"
        f" ws.panes.resize(frame.id, {0.3 + 0.1 * turn}, 2000); ws.panes.settle(); return true"
    )
def draft(app: Driven) -> str:
    said = app.eval(f"return ({DRAFT})?.doc ?? ''")
    return said if isinstance(said, str) else ""
def compared(app: Driven, how: str, shape: str, words: str) -> list[str]:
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
def of_a_folder(app: Driven) -> None:
    assert app.config is not None
    fresh(app.config)
    drawer = app.folder("restore-drawer")
    app.start()
    def again(meanwhile: Callable[[], Any] = lambda: None) -> None:
        restored(app)
        time.sleep(SETTLED)
        killed(app.process)
        meanwhile()
        app.start()
    def compare(how: str, want: str) -> None:
        now = app.until(f"const said = (() => {{ {TABS} }})(); return said === {json.dumps(want)} ? said : null", 20)
        print(f"{how}: {app.eval(TABS)}", flush=True)
        if now != want:
            app.wrong.append(f"{how}: the tabs are {app.eval(TABS)}, not {want}")
    for name in ("Home", "Trip"):
        said = app.eval(f"await orden.workspace.addSpace({json.dumps(name)}); return true", 60)
        shown = f"const ws = orden.workspace, space = ws.activeSpace; return space?.name === {json.dumps(name)} && ws.tree?.path === space.root ? space.root : null"
        root = app.until(shown, 30)
        if not isinstance(root, str):
            raise SystemExit(f"no space {name}: {said}, {root}, {app.eval('return orden.workspace.spaces')}, {[one.name for one in pathlib.Path(app.env['ORDEN_SPACES_DIR']).iterdir()]}")
    trip = pathlib.Path(root) if pathlib.Path(root).is_dir() else pathlib.Path(root).parent
    write = "orden.invoke('write_note', { path: `${root}/${name}.md`, content: `# ${name}\\n${name.toLowerCase()} words\\n`, was: 'none' })"
    said = app.eval(
        "const ws = orden.workspace; const root = ws.activeSpace.root;"
        f" for (const name of ['Plain', 'Kept']) await {write};"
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
    in_pane = "[...document.querySelectorAll('[data-pane]')].some((pane) => pane.textContent.includes('Could not load.'))"
    if app.until(f"return {in_pane} || null", 10) is not True:
        app.wrong.append("the tab in front does not say that it could not load")
    if app.until("return document.body.textContent.includes('Folder not found') || null", 10) is not True:
        app.wrong.append("the sidebar does not say that the folder was not found")
    if app.eval("return document.body.textContent.includes('Could not move')"):
        app.wrong.append("a space whose folder is not there is said to have failed to move")
    if trip.exists():
        raise SystemExit(f"{trip} was made again while it was away: {[one.name for one in trip.iterdir()]}")
    app.eval("addEventListener('focus', (event) => event.stopImmediatePropagation(), true); return true")
    shutil.move(str(drawer / "Trip"), str(trip))
    press(app, ".unloaded button", "return orden.workspace.active?.doc ? true : null", 20)
    compare("the folder is back, and Retry was pressed", told(True))
    again()
    compare("the app was killed after the folder came back", told(True))
    chosen(app, trip, again)
def chosen(app: Driven, trip: pathlib.Path, again: Callable[..., None]) -> None:
    spaces = pathlib.Path(app.env["ORDEN_SPACES_DIR"])
    empty, mine = spaces / ".picked" / "Empty", spaces / ".picked" / "Mine"
    words = {"Plain.md": "chosen plain\n", "Kept.md": "chosen kept\n", "In/Deep.md": "chosen deep\n"}
    empty.mkdir(parents=True)
    for name, said in words.items():
        (mine / name).parent.mkdir(parents=True, exist_ok=True)
        (mine / name).write_text(said, encoding="utf-8", newline="")
    held = "const ws = orden.workspace, space = ws.activeSpace;"
    was = app.eval(f"{held} return [space.id, space.name, ws.spaces.length]")
    gone = "document.querySelector('[data-folder-gone]')"
    def choose(folder: pathlib.Path, done: str) -> None:
        app.eval(
            f"const own = (window.ownFetch ??= window.fetch.bind(window)), said = JSON.stringify({json.dumps(str(folder))});"
            " const headers = { 'content-type': 'application/json', 'Tauri-Response': 'ok' };"
            " window.fetch = (at, ...rest) => decodeURIComponent(String(at)).endsWith('plugin:dialog|open')"
            " ? Promise.resolve(new Response(said, { headers })) : own(at, ...rest); return true"
        )
        if app.until(f"return !!{gone} || null", 20) is not True:
            raise SystemExit(f"the folder went and the sidebar does not say so, before {folder.name} is chosen")
        press(app, "[data-folder-gone] button", done, 20)
    def compare(how: str, kept: bool, want: list[str | None]) -> None:
        look = (
            f"{held} const words = []; for (const name of {json.dumps(list(words))})"
            " words.push(await orden.invoke('read_note', { path: `${space.root}/${name}` }).catch(() => null));"
            " return JSON.stringify([[space.id, space.name, ws.spaces.length], ws.tree?.path === space.root, space.root.includes('.orden'), words])"
        )
        wanted = json.dumps([was, True, kept, want], separators=(",", ":"))
        now = app.until(f"const said = await (async () => {{ {look} }})(); return said === {json.dumps(wanted)} ? said : null", 30)
        print(f"{how}: {app.eval(look)}", flush=True)
        if now != wanted:
            app.wrong.append(f"{how}: the space is {app.eval(look)}, not {wanted}")
    again(lambda: shutil.rmtree(trip))
    choose(spaces / ".orden" / "Home", "return document.body.textContent.includes('own files, so it cannot be chosen') || null")
    if app.eval(f"return !!{gone}") is not True:
        app.wrong.append("a folder of Orden itself was taken for a space")
    choose(empty, f"return !{gone} || null")
    compare("an empty folder was chosen, and the notes come back into it", False, ["# Plain\nplain words\n", "# Kept\nkept words\n", None])
    again(lambda: shutil.rmtree(spaces / "Trip"))
    choose(mine, f"return !{gone} || null")
    compare("a folder with notes was chosen", False, list(words.values()))
    again()
    compare("the app was started again after a folder was chosen", True, list(words.values()))
    there = {one.relative_to(mine).as_posix(): one.read_text(encoding="utf-8") for one in mine.rglob("*") if one.is_file()}
    if there != words:
        app.wrong.append(f"the chosen folder itself was changed: {there}")
def walk(app: Driven, args: argparse.Namespace) -> None:
    url, debug = app.site(PAGE).url, free_port()
    app.env["ORDEN_CEF_DEBUG_PORT"] = str(debug)
    app.start()
    arranged(app, url)
    for turn in range(WALKS):
        lost = walked_as_it_opens(app, url, 10 + turn)
        if lost:
            app.wrong.append(lost)
    ends = ["the page reloaded", "the window's page crashed", "the app was killed"]
    if sys.platform != "win32":
        ends += ["every graphics mode failed", "Orden restarted itself"]
    for turn, how in enumerate(ends):
        changed(app, url, turn)
        if how == "the page reloaded":
            shape, words = app.eval(SHAPE), draft(app)
            app.reload()
        else:
            time.sleep(1)
            shape, words = app.eval(SHAPE), draft(app)
            time.sleep(SETTLED - 1)
        if how == "the window's page crashed":
            crash(debug, *WINDOW)
        if how == "every graphics mode failed":
            undrawn(app.process, debug)
        if how == "Orden restarted itself":
            shape = app.eval(SHAPE)
            words = str(app.eval(f"const said = ({DRAFT}).doc; void orden.invoke('restart'); return said"))
            started_again(app.process, args.exe)
        if how in ("the app was killed", "every graphics mode failed", "Orden restarted itself"):
            killed(app.process)
            app.start()
        restored(app)
        print(f"{how}: {shape} with {len(words)} letters typed", flush=True)
        app.wrong += compared(app, how, shape, words)
    killed(app.process)
    of_a_folder(app)
    print("what was opened, split, moved and typed comes back after a reload, a crash, a kill, the end of every graphics mode and a restart: " + ("no" if app.wrong else "yes"), flush=True)
if __name__ == "__main__":
    run(walk)
