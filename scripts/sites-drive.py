from __future__ import annotations
import argparse
import json
import os
import pathlib
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, forward

SITES = ("https://www.google.com/", "https://www.youtube.com/", "https://mail.google.com/")
PATIENCE = 45.0
STATE = (
    "const p = orden.pages.of({tab}); return p && {{ url: p.url, title: p.title, live: p.live,"
    " loading: p.loading, failure: p.failure && p.failure.failure }}"
)
LOOK = "return await window.__TAURI_INTERNALS__.invoke('web_look', {{ tab: {tab} }}).then((l) => l.url, (e) => 'no look: ' + e)"
def opened(app: App, url: str) -> str | None:
    tab = app.eval(f"orden.workspace.openPage({json.dumps(url)}); return orden.workspace.activeTabId")
    return tab if isinstance(tab, str) else None
def arrives(app: App, url: str) -> str:
    tab = opened(app, url)
    if tab is None:
        return f"{url}: no tab opened"
    site = ".".join(url.split("/")[2].split(".")[-2:])
    until, said, seen = time.monotonic() + PATIENCE, None, None
    while time.monotonic() < until:
        said = app.eval(STATE.format(tab=json.dumps(tab)))
        if isinstance(said, dict) and said.get("failure"):
            break
        if isinstance(said, dict) and said.get("live") and not said.get("loading") and said.get("title"):
            seen = app.eval(LOOK.format(tab=json.dumps(tab)))
            if isinstance(seen, str) and seen.startswith("https://") and site in seen.split("/")[2]:
                print(f"{url}: arrived at {seen}, titled {said.get('title')!r}", flush=True)
                return ""
        time.sleep(0.5)
    return f"{url} did not arrive in {PATIENCE:.0f} s: the tab says {said}, the page is at {seen}"
def refused(app: App) -> str:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{probe.getsockname()[1]}/"
    tab = opened(app, url)
    if tab is None:
        return f"{url}: no tab opened"
    said = app.until(f"const p = orden.pages.of({json.dumps(tab)}); return (p && p.failure && p.failure.failure) || null", PATIENCE)
    print(f"{url}, where nothing listens: {said}", flush=True)
    return "" if said == "unreachable" else f"a refused page shows Chromium's error page, not Orden's card: {said}"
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
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-sites-spaces-"))
    process = subprocess.Popen([str(args.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)}, cwd=str(args.exe.parent))
    wrong: list[str] = []
    try:
        app = endpoint(config, process.pid, secret, 30)
        until = time.monotonic() + 90
        while time.monotonic() < until and app.answer("!!orden.workspace").get("value") is not True:
            time.sleep(1)
        time.sleep(3)
        forward(app, process.pid)
        wrong = [why for why in [*(arrives(app, site) for site in SITES), refused(app)] if why]
    finally:
        ended(process)
        shutil.rmtree(spaces, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
