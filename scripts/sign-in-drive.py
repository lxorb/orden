from __future__ import annotations
import argparse
import base64
import http.server
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, forward

USER, PASSWORD = "ada", "lovelace"
SIGNED = b"<!doctype html><title>signed in</title><p>signed in"
REFUSED = b"<!doctype html><title>refused</title><p>refused"
HEARD: list[str] = []
class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_: Any) -> None:
        pass
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        said = self.headers.get("authorization") or ""
        HEARD.append(said)
        ok = said == "Basic " + base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()
        body = SIGNED if ok else REFUSED
        self.send_response(200 if ok else 401)
        if not ok:
            self.send_header("www-authenticate", 'Basic realm="drive"')
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("cache-control", "no-store")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
ASK = "document.querySelector('.orden-screen.ask')"
SHOWN = f"(() => {{ const one = {ASK}; return one ? {{ title: one.querySelector('.title')?.innerText ?? '', fields: [...one.querySelectorAll('input')].map((f) => f.type), buttons: [...one.querySelectorAll('button')].map((b) => b.innerText) }} : null }})()"
def fill(user: str, password: str) -> str:
    return (
        f"const [user, password] = {ASK}.querySelectorAll('input');"
        f"for (const [field, value] of [[user, {json.dumps(user)}], [password, {json.dumps(password)}]]) {{ field.value = value; field.dispatchEvent(new Event('input', {{ bubbles: true }})) }}"
        "return true"
    )
def press(label: str) -> str:
    return f"const one = [...{ASK}.querySelectorAll('button')].find((b) => b.innerText === {json.dumps(label)}); one?.click(); return !!one"
def titled(app: App, tab: str, want: str) -> str | None:
    until = time.monotonic() + 15
    said: Any = None
    while time.monotonic() < until:
        said = app.eval(f"return orden.pages.of({json.dumps(tab)})?.title ?? null")
        if said == want:
            return None
        time.sleep(0.25)
    return f"the page is titled {said!r}, not {want!r}"
def left(app: App) -> bool:
    until = time.monotonic() + 3
    while time.monotonic() < until:
        if app.eval(f"return !!{ASK}") is False:
            return True
        time.sleep(0.1)
    return False
def asked(app: App, url: str) -> tuple[str, dict[str, Any] | None]:
    tab = app.eval(f"orden.workspace.openPage({json.dumps(url)}); return orden.workspace.activeTabId")
    shown = app.until(SHOWN, 20)
    return str(tab), shown if isinstance(shown, dict) else None
def drive(app: App, url: str, other: str) -> list[str]:
    wrong: list[str] = []
    tab, shown = asked(app, url + "signed")
    print(f"the sign-in asked: {shown}", flush=True)
    if not shown:
        print(f"the site heard {HEARD}; the page {app.eval(f'const p = orden.pages.of({json.dumps(tab)}); return p ? {{ url: p.url, title: p.title, live: p.live }} : null')}", flush=True)
        return ["the page's sign-in showed no Orden prompt"]
    if not shown["title"].startswith("Sign in to") or shown["fields"] != ["text", "password"] or shown["buttons"] != ["Cancel", "Sign in"]:
        wrong.append(f"the prompt is not a user name, a password, Cancel and Sign in: {shown}")
    app.eval(fill(USER, PASSWORD))
    if app.eval(press("Sign in")) is not True:
        wrong.append("the prompt has no Sign in button")
    if why := titled(app, tab, "signed in"):
        wrong.append(f"after Sign in: {why}")
    if not any(one.startswith("Basic ") and one != "Basic " for one in HEARD):
        wrong.append(f"the site never heard a user name and password: {HEARD}")
    if not left(app):
        wrong.append("the prompt stayed after Sign in")
    tab, shown = asked(app, other + "cancelled")
    if not shown:
        return [*wrong, "a second sign-in showed no Orden prompt"]
    app.eval(fill(USER, "wrong"))
    if app.eval(press("Cancel")) is not True:
        wrong.append("the prompt has no Cancel button")
    if why := titled(app, tab, "refused"):
        wrong.append(f"after Cancel the page does not show the site's refusal: {why}")
    if not left(app):
        wrong.append("the prompt stayed after Cancel")
    return wrong
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    sites = [http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler) for _ in range(2)]
    for site in sites:
        threading.Thread(target=site.serve_forever, daemon=True).start()
    url, other = (f"http://127.0.0.1:{site.server_address[1]}/" for site in sites)
    config = config_of(args.identifier)
    fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-sign-in-spaces-"))
    process = subprocess.Popen([str(args.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)}, cwd=str(args.exe.parent))
    try:
        app = endpoint(config, process.pid, secret, 20)
        if app.until("orden.workspace ? true : null", 90) is not True:
            raise SystemExit("the app never came up")
        time.sleep(2)
        forward(app, process.pid)
        wrong = drive(app, url, other)
    finally:
        ended(process)
        for site in sites:
            site.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    print("a page's sign-in: " + ("wrong" if wrong else "asked in Orden, signed in, and cancelled"), flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    sys.exit(main())
