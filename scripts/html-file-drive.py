from __future__ import annotations
import argparse
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from fresh_app import ended, fresh
from native_app import config_of, endpoint

TABS = (
    "return orden.workspace.tabs.filter((t) => t.kind === 'web')"
    ".map((t) => { const p = orden.pages.of(t.id); return [t.id, p.url ?? '', p.title ?? ''] })"
)
def page(at: pathlib.Path, title: str) -> pathlib.Path:
    at.parent.mkdir(parents=True, exist_ok=True)
    at.write_text(f"<!doctype html><title>{title}</title><p>{title}", encoding="utf-8")
    return at
def shown(app, title: str, seconds: float = 30) -> str:
    stop, tabs = time.monotonic() + seconds, None
    while time.monotonic() < stop:
        tabs = app.eval(TABS)
        for tab, url, said in tabs if isinstance(tabs, list) else []:
            if said == title and url.startswith("file:"):
                look = app.eval(
                    f"return await window.__TAURI_INTERNALS__.invoke('web_look', {{ tab: {json.dumps(tab)} }}).then((l) => l.url, (e) => 'no look: ' + e)"
                )
                if str(look).startswith("file:"):
                    print(f"{title}: a web tab shows {look}", flush=True)
                    return ""
        time.sleep(0.5)
    return f"no web tab showed {title} in {seconds:.0f} s, the web tabs are {tabs}"
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    config = config_of(args.identifier)
    fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-html-spaces-"))
    outside = pathlib.Path(tempfile.mkdtemp(prefix="orden-html-outside-"))
    first = page(outside / "First page.html", "first page")
    second = page(outside / "second.htm", "second page")
    env = {**os.environ, "ORDEN_SPACES_DIR": str(spaces)}
    together = sys.platform != "darwin"
    beside = page(outside / "beside.html", "beside page")
    starts = [subprocess.Popen([str(args.exe), str(one)], env=env, cwd=str(outside)) for one in (first, beside)[: 1 + together]]
    wrong: list[str] = []
    try:
        app = endpoint(config, 0 if together else starts[0].pid, secret, 8)
        if together:
            holder = next((one for one in starts if one.pid == app.pid), None)
            if holder is None:
                raise SystemExit(f"neither of two Ordens started at once wrote the endpoint (pid {app.pid})")
            guest = next(one for one in starts if one is not holder)
            try:
                left = guest.wait(60)
            except subprocess.TimeoutExpired:
                left = None
            if left != 0:
                wrong.append(f"of two Ordens started at once, the second did not hand its file over and leave: exit {left}")
            if why := shown(app, "beside page", 90):
                wrong.append(f"an HTML file of the second of two Ordens started at once: {why}")
        if why := shown(app, "first page", 90):
            wrong.append(f"an HTML file handed to Orden at launch: {why}")
        app.eval("if (!orden.workspace.spaces.length) await orden.workspace.addSpace('Pages'); return true", 60)
        root = app.until(
            "const ws = orden.workspace, root = ws.activeSpace?.root;"
            " return root && ws.tree && ws.tree.path === root ? root : null",
            60,
        )
        if not isinstance(root, str):
            raise SystemExit(f"no space was made: {root}")
        site = pathlib.Path(root) / "Site"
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
                "await orden.invoke('write_note', { path: %s, content: %s }); return true"
                % (json.dumps(path), json.dumps(content)),
                30,
            )
            if written is not True:
                raise SystemExit(f"the app wrote no {path} into the space: {written}")
        listed = app.until(
            f"void orden.workspace.loadTree(); return orden.workspace.entryAt({json.dumps(inside)}) ? true : null", 30, 1
        )
        if listed is not True:
            wrong.append("the space's tree does not list its HTML file")
        else:
            app.eval(f"await orden.workspace.openRow({json.dumps(inside)}); return true")
            if why := shown(app, "inside page whole"):
                wrong.append(f"an HTML file opened from the tree, with the style and picture beside it: {why}")
            elif why := shown(app, "other page"):
                wrong.append(f"a link in it to another HTML file: {why}")
        handing = ["open", "-a", str(args.exe.parents[2]), "second.htm"] if sys.platform == "darwin" else [str(args.exe), "second.htm"]
        try:
            subprocess.run(handing, env=env, cwd=str(outside), timeout=60, check=False)
        except subprocess.TimeoutExpired:
            wrong.append("a second start with an HTML file was still running after 60 s instead of handing it over")
        if why := shown(app, "second page"):
            wrong.append(f"an HTML file handed to the running Orden: {why}")
        if sys.platform.startswith("linux"):
            alone = tempfile.mkdtemp(prefix="orden-html-config-")
            apart = {name: value for name, value in env.items() if name != "DBUS_SESSION_BUS_ADDRESS"}
            apart.update(XDG_CONFIG_HOME=alone, XDG_RUNTIME_DIR=alone)
            try:
                other = subprocess.run(
                    [str(args.exe)], env=apart, cwd=str(outside), timeout=60, check=False, capture_output=True, text=True
                )
                said = f"exit {other.returncode}, {other.stderr.strip()[-300:]}"
                kept_off = other.returncode == 2 and "another Orden runs on" in other.stderr
            except subprocess.TimeoutExpired as late:
                said = f"still running after 60 s, {str(late.stderr or '')[-300:]}"
                kept_off = False
            if not kept_off:
                wrong.append(
                    f"a second Orden with its own config folder and no bus was let onto the first one's data folder: {said}"
                )
            shutil.rmtree(alone, ignore_errors=True)
    finally:
        for one in starts:
            if one.poll() is None:
                ended(one)
        shutil.rmtree(spaces, ignore_errors=True)
        shutil.rmtree(outside, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
