from __future__ import annotations
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
from typing import Any
from fresh_app import ended
from native_app import Driven, run, waited

TABS = (
    "return orden.workspace.tabs.filter((t) => t.kind === 'web')"
    ".map((t) => { const p = orden.pages.of(t.id); return [t.id, p.url ?? '', p.title ?? ''] })"
)
def page(at: pathlib.Path, title: str) -> pathlib.Path:
    at.parent.mkdir(parents=True, exist_ok=True)
    at.write_text(f"<!doctype html><title>{title}</title><p>{title}", encoding="utf-8")
    return at
def shown(app: Driven, title: str, seconds: float = 30, named: str | None = None) -> str:
    tabs: list[Any] = []
    def there() -> str | None:
        found = app.eval(TABS)
        tabs[:] = found if isinstance(found, list) else []
        for tab, url, said in tabs:
            if named and url.startswith("file:") and urllib.parse.unquote(url).endswith(f"/{named}"):
                return f"{named}: a web tab opens {url}"
            if not named and said == title and url.startswith("file:"):
                look = app.eval(
                    f"return await window.__TAURI_INTERNALS__.invoke('web_look', {{ tab: {json.dumps(tab)} }}).then((l) => l.url, (e) => 'no look: ' + e)"
                )
                if str(look).startswith("file:"):
                    return f"{title}: a web tab shows {look}"
        return None
    if said := waited(there, seconds):
        print(said, flush=True)
        return ""
    return f"no web tab showed {title} in {seconds:.0f} s, the web tabs are {tabs}"
def tab_of(app: Driven, named: str) -> str | None:
    return app.eval(
        "return orden.workspace.tabs.find((t) => t.kind === 'web'"
        " && decodeURIComponent(orden.pages.of(t.id).url ?? '').endsWith(%s))?.id ?? null" % json.dumps(f"/{named}")
    )
def drawn(app: Driven, tab: str, title: str, seconds: float = 30) -> str:
    said = (
        f"const tab = {json.dumps(tab)};"
        " const look = String(await window.__TAURI_INTERNALS__.invoke('web_look', { tab }).then((l) => l.url, (e) => 'no look: ' + e));"
    )
    look = app.until(f"{said} return orden.pages.of(tab).title === {json.dumps(title)} && look.startsWith('file:') ? look : false", seconds)
    if isinstance(look, str):
        print(f"{title}: its tab shows {look}", flush=True)
        return ""
    return f"its tab {tab} did not draw {title} in {seconds:.0f} s: {app.eval(f'{said} return [orden.pages.of(tab).title, look]')}"
def apart(app: Driven) -> list[str]:
    alone = tempfile.mkdtemp(prefix="orden-html-config-")
    other = {name: value for name, value in app.env.items() if name != "DBUS_SESSION_BUS_ADDRESS"}
    other.update(XDG_CONFIG_HOME=alone, XDG_RUNTIME_DIR=alone)
    try:
        ran = subprocess.run(
            [str(app.exe)], env=other, cwd=str(app.cwd), timeout=60, check=False, capture_output=True, text=True
        )
        said = f"exit {ran.returncode}, {ran.stderr.strip()[-300:]}"
        kept_off = ran.returncode == 0
    except subprocess.TimeoutExpired as late:
        said, kept_off = f"still running after 60 s, {str(late.stderr or '')[-300:]}", False
    finally:
        shutil.rmtree(alone, ignore_errors=True)
    if kept_off:
        return []
    return [f"a second Orden with its own config folder and no bus was let onto the first one's data folder: {said}"]
def two_at_once(app: Driven) -> list[str]:
    ended(app.process)
    app.arm()
    files = [page(app.cwd / f"{name}.html", f"{name} page") for name in ("third", "fourth")]
    starts = [app.spawn(str(one)) for one in files]
    wrong: list[str] = []
    app.reach(0)
    holder = next((one for one in starts if one.pid == app.pid), None)
    if holder is None:
        return [f"neither of two Ordens started at once wrote the endpoint (pid {app.pid})"]
    guest = next(one for one in starts if one is not holder)
    try:
        left = guest.wait(60)
    except subprocess.TimeoutExpired:
        left = None
    if left != 0:
        wrong.append(f"of two Ordens started at once, the second did not hand its file over and leave: exit {left}")
    for one in files:
        if why := shown(app, one.name, 90, one.name):
            wrong.append(f"an HTML file of one of two Ordens started at once was not opened: {why}")
    if wrong:
        return wrong
    tabs = {tab_of(app, one.name): one for one in files}
    front = app.eval("return orden.workspace.activeTabId")
    if front not in tabs:
        return [f"of two HTML files handed to a starting Orden at once, neither is in front: {front}, {tabs}"]
    for tab in sorted(tabs, key=lambda one: one != front):
        if tab != front:
            app.eval(f"orden.workspace.activate({json.dumps(tab)}); return true")
        if why := drawn(app, tab, f"{tabs[tab].stem} page"):
            where = "in front" if tab == front else "shown after it"
            wrong.append(f"of two HTML files handed to a starting Orden at once, the one {where} is not drawn: {why}")
    return wrong
def walk(app: Driven, _: object) -> None:
    app.cwd = app.folder("html-outside")
    first = page(app.cwd / "First page.html", "first page")
    page(app.cwd / "second.htm", "second page")
    app.start(str(first))
    if why := shown(app, "first page", 90):
        app.wrong.append(f"an HTML file handed to Orden at launch: {why}")
    site = pathlib.Path(app.space("Pages")) / "Site"
    inside = str(site / "index.html")
    files = {
        inside: (
            "<!doctype html><title>inside page</title><link rel=stylesheet href=look/style.css>"
            "<img src=pic.svg><a id=next href=other.html>next</a><script>"
            "addEventListener('load', () => {"
            " const look = getComputedStyle(document.body).color === 'rgb(1, 2, 3)';"
            " const pic = document.images[0].naturalWidth === 7;"
            " document.title = look && pic ? 'inside page whole' : `inside page look=${look} pic=${pic}`;"
            " setTimeout(() => document.getElementById('next').click(), 3000) })</script>"
        ),
        str(site / "look" / "style.css"): "body { color: rgb(1, 2, 3) }",
        str(site / "pic.svg"): "<svg xmlns='http://www.w3.org/2000/svg' width='7' height='5'/>",
        str(site / "other.html"): "<!doctype html><title>other page</title><p>other page",
    }
    for path, content in files.items():
        written = app.eval(
            "await orden.invoke('write_bytes', { path: %s, bytes: new TextEncoder().encode(%s) }); return true"
            % (json.dumps(path), json.dumps(content)),
            30,
        )
        if written is not True:
            raise SystemExit(f"the app wrote no {path} into the space: {written}")
    listed = app.until(
        f"void orden.workspace.loadTree(); return orden.workspace.entryAt({json.dumps(inside)}) ? true : null", 30, 1
    )
    if listed is not True:
        app.wrong.append("the space's tree does not list its HTML file")
    else:
        app.eval(f"await orden.workspace.openRow({json.dumps(inside)}); return true")
        if why := shown(app, "inside page whole"):
            app.wrong.append(f"an HTML file opened from the tree, with the style and picture beside it: {why}")
        elif why := shown(app, "other page"):
            app.wrong.append(f"a link in it to another HTML file: {why}")
    handing = ["open", "-a", str(app.exe.parents[2]), "second.htm"] if sys.platform == "darwin" else [str(app.exe), "second.htm"]
    try:
        subprocess.run(handing, env=app.env, cwd=str(app.cwd), timeout=60, check=False)
    except subprocess.TimeoutExpired:
        app.wrong.append("a second start with an HTML file was still running after 60 s instead of handing it over")
    if why := shown(app, "second page"):
        app.wrong.append(f"an HTML file handed to the running Orden: {why}")
    if sys.platform.startswith("linux"):
        app.wrong.extend(apart(app))
    if sys.platform != "darwin":
        app.wrong.extend(two_at_once(app))
if __name__ == "__main__":
    run(walk)
