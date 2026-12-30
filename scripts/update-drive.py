from __future__ import annotations
import argparse
import http.server
import json
import pathlib
import threading
import time
from typing import Any
from native_app import App, Driven, press, run, waited

TOO_OLD = "This version is too old to update itself. Download the newest one from orden.so."
CARD = "(document.querySelector('.notice .said p')?.textContent ?? '')"
BUTTONS = "[...document.querySelectorAll('.notice .actions button')].map((one) => [one.textContent.trim(), one.disabled])"
VERSION = "return await window.__TAURI_INTERNALS__.invoke('plugin:app|version')"
UNPACKED = "--appimage-extract-and-run"
class Answers(http.server.BaseHTTPRequestHandler):
    said: dict[str, Any] | None = None
    def do_GET(self) -> None:
        body = json.dumps(Answers.said or {}).encode()
        self.send_response(200 if Answers.said else 503)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, format: str, *args: Any) -> None:
        pass
def hears(app: App, words: str, seconds: float = 15) -> float:
    started = time.monotonic()
    if app.until(f"return {CARD} === {json.dumps(words)} || null", seconds, 0.05) is not True:
        raise SystemExit(f"no card said {words!r} within {seconds:g} s, but {app.eval(f'return {CARD}')!r}")
    print(f"ok   {time.monotonic() - started:.2f} s to {words!r}", flush=True)
    return time.monotonic() - started
def checked(app: App) -> None:
    if app.eval("return !!document.querySelector('.notice')"):
        press(app, ".notice button", "return !document.querySelector('.notice') || null")
    said = app.answer("", verb="commands.run", args={"id": "update"})
    if not said.get("ok"):
        raise SystemExit(f"Check for updates could not be run: {said}")
def has(app: Driven, what: str, buttons: list[list[Any]]) -> None:
    said = app.eval(f"return {BUTTONS}")
    print(f"{'ok  ' if said == buttons else 'FAIL'} {what}: {said}", flush=True)
    if said != buttons:
        app.wrong.append(f"{what}: the card has {said}, not {buttons}")
def walk(app: Driven, args: argparse.Namespace) -> None:
    newest = json.loads(args.newest.read_text(encoding="utf-8"))
    version, platforms = newest["version"], newest["platforms"]
    minor = int(version.split(".")[1])
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), Answers)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    app.arm()
    process = app.spawn(*[UNPACKED] * args.unpacked)
    app.reach(process.pid, key=False)
    app.launched()
    mine = app.eval(VERSION)
    checked(app)
    hears(app, "Could not look for a new version.")
    Answers.said = {"version": mine, "oldest": f"0.{minor - 1}.0", "platforms": platforms}
    checked(app)
    hears(app, "Orden is up to date.")
    Answers.said = {**newest, "oldest": f"0.{minor}.0"}
    checked(app)
    hears(app, TOO_OLD)
    has(app, "two versions back", [["Later", False], ["Download", False]])
    refused = app.eval("return await orden.invoke('update_fetch', { channel: 'stable' })")
    if "nothing to fetch" not in json.dumps(refused):
        app.wrong.append(f"two versions back it fetches all the same: {refused}")
    signed = [one["signature"] for one in platforms.values()]
    others = {key: {**one, "signature": next(other for other in signed if other != one["signature"])} for key, one in platforms.items()}
    Answers.said = {**newest, "oldest": f"0.{minor - 1}.0", "platforms": others}
    checked(app)
    hears(app, f"Orden {version} is available.")
    has(app, "while it downloads", [["Later", False], ["Downloading", True]])
    hears(app, f"Could not load Orden {version}.", 300)
    Answers.said = {**newest, "oldest": f"0.{minor - 1}.0"}
    checked(app)
    hears(app, f"Orden {version} is available.")
    hears(app, f"Orden {version} is ready to install.", 300)
    before = app.pid
    press(app, ".notice .actions button", "return document.querySelector('.notice .actions button:last-child')?.disabled || null", words="Restart now")
    again = waited(lambda: app.after(before), 300)
    if not again:
        raise SystemExit("it never came back after Restart now")
    app.reach(again, key=False)
    now = app.until(VERSION)
    print(f"{'ok  ' if now == version else 'FAIL'} {mine} became {now}", flush=True)
    if now != version:
        app.wrong.append(f"after Restart now it is {now}, not {version}")
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--newest", type=pathlib.Path, required=True)
    parser.add_argument(UNPACKED, dest="unpacked", action="store_true")
if __name__ == "__main__":
    run(walk, asked, real=lambda _: True)
