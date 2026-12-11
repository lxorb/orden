from __future__ import annotations
import argparse
import http.server
import json
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from fresh_app import ended, fresh
from native_app import config_of, endpoint

TITLE = "system page"
WARM = "warm page"
KINDS = ("text/html", "x-scheme-handler/http", "x-scheme-handler/https")
def browser() -> str:
    for one in (shutil.which("chromium"), shutil.which("chromium-browser")):
        if one and os.access(one, os.X_OK):
            return one
    raise SystemExit("no Chromium, which names its windows after CHROME_DESKTOP, to make the system's browser")
def default_browser(share: pathlib.Path, told: pathlib.Path) -> None:
    apps = share / "applications"
    apps.mkdir(parents=True)
    script = share / "probe-browser.sh"
    script.write_text(
        "#!/bin/sh\n"
        f"printf '{{\"CHROME_DESKTOP\": \"%s\", \"GDK_BACKEND\": \"%s\"}}' \"${{CHROME_DESKTOP-}}\" \"${{GDK_BACKEND-}}\" > '{told}'\n"
        f"exec '{browser()}' --no-sandbox --no-first-run --no-default-browser-check --user-data-dir='{share / 'profile'}' \"$@\" >'{share / 'browser.log'}' 2>&1\n",
        encoding="utf-8",
    )
    script.chmod(0o755)
    (apps / "probe-browser.desktop").write_text(
        f"[Desktop Entry]\nType=Application\nName=Probe browser\nExec={script} %U\nMimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;\n",
        encoding="utf-8",
    )
    for name in ("mimeapps.list", "defaults.list"):
        (apps / name).write_text("[Default Applications]\n" + "".join(f"{kind}=probe-browser.desktop\n" for kind in KINDS), encoding="utf-8")
def warmed(share: pathlib.Path, seconds: float = 240) -> float:
    began = time.monotonic()
    started = subprocess.Popen(
        [browser(), "--no-sandbox", "--no-first-run", "--no-default-browser-check", f"--user-data-dir={share / 'warm'}", f"data:text/html,<title>{WARM}</title>"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        while not classes(WARM) and started.poll() is None and time.monotonic() - began < seconds:
            time.sleep(0.5)
        if not classes(WARM):
            raise SystemExit(f"the system's browser showed no window even when started on its own, in {seconds} s")
        return time.monotonic() - began
    finally:
        started.terminate()
        try:
            started.wait(20)
        except subprocess.TimeoutExpired:
            started.kill()
        subprocess.run(["pkill", "-KILL", "-f", str(share / "warm")], check=False)
def classes(title: str) -> list[tuple[str, str]]:
    tree = subprocess.run(["xwininfo", "-root", "-tree"], capture_output=True, text=True, check=False).stdout
    return [
        (found.group(1), found.group(2))
        for line in tree.splitlines()
        if title in line and (found := re.search(r'\("([^"]*)" "([^"]*)"\)', line))
    ]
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
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-system-spaces-"))
    share = pathlib.Path(tempfile.mkdtemp(prefix="orden-system-share-"))
    told = share / "told.json"
    default_browser(share, told)
    data = os.environ.get("XDG_DATA_DIRS") or "/usr/local/share:/usr/share"
    env = {**os.environ, "ORDEN_SPACES_DIR": str(spaces), "XDG_DATA_DIRS": f"{share}:{data}"}
    for kind in KINDS:
        chosen = subprocess.run(["xdg-mime", "query", "default", kind], env=env, capture_output=True, text=True).stdout.strip()
        if chosen != "probe-browser.desktop":
            raise SystemExit(f"the system's program for {kind} is {chosen!r}, not the probe's")
    page = f"<!doctype html><title>{TITLE}</title><p>{TITLE}".encode()
    class Page(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(page)
        def log_message(self, *_: object) -> None:
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{server.server_address[1]}/page"
    print(f"the system's browser, started once on its own so its files are read from the disk, showed its window after {warmed(share):.1f} s", flush=True)
    process = subprocess.Popen([str(args.exe)], env=env)
    wrong: list[str] = []
    try:
        app = endpoint(config, process.pid, secret, 8)
        if app.until("return !!orden.workspace.activeSpace", 90) is not True:
            raise SystemExit("the workspace never came up")
        put = app.eval(
            "return await orden.invoke('open_address', { address: %s }).then(() => true, (e) => 'refused ' + e)"
            % json.dumps(address),
            30,
        )
        if put is not True:
            raise SystemExit(f"Orden did not hand the page to the system: {put}")
        stop = time.monotonic() + 60
        while not told.exists() and time.monotonic() < stop:
            time.sleep(0.5)
        if not told.exists():
            raise SystemExit("the system's browser never started")
        given = json.loads(told.read_text(encoding="utf-8"))
        print(f"the system's browser was started with {given}", flush=True)
        if given["CHROME_DESKTOP"] != os.environ.get("CHROME_DESKTOP", ""):
            wrong.append(f"the browser Orden started was told it is {given['CHROME_DESKTOP']}")
        if given["GDK_BACKEND"] != os.environ.get("GDK_BACKEND", ""):
            wrong.append(f"the browser Orden started was given GDK_BACKEND={given['GDK_BACKEND']}")
        began = time.monotonic()
        stop, named = began + 60, []
        while not named and time.monotonic() < stop:
            named = classes(TITLE)
            time.sleep(1)
        print(f"its window is named {named}, {time.monotonic() - began:.1f} s after it started", flush=True)
        if not named:
            tree = subprocess.run(["xwininfo", "-root", "-tree"], capture_output=True, text=True, check=False).stdout
            alive = subprocess.run(["pgrep", "-af", str(share / "profile")], capture_output=True, text=True, check=False).stdout
            said = (share / "browser.log").read_text(encoding="utf-8", errors="replace") if (share / "browser.log").exists() else ""
            windows = [line.strip() for line in tree.splitlines() if '"' in line]
            print(f"the screen's windows: {windows}", flush=True)
            print(f"the browser's processes: {alive.splitlines()}", flush=True)
            print(f"the browser said: {said[-6000:]}", flush=True)
            wrong.append("the system's browser showed no window for the page")
        elif any("orden" in kind.lower() for _, kind in named):
            wrong.append(f"the system's browser shows its window as Orden's: {named}")
    finally:
        subprocess.run(["pkill", "-f", str(share / "profile")], check=False)
        ended(process)
        server.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
        shutil.rmtree(share, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
