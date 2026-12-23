from __future__ import annotations
import argparse
import importlib
import json
import os
import pathlib
import random
import secrets
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fresh_app import ended, fresh  # noqa: E402
from native_app import INNER, config_of, endpoint, forward, waited  # noqa: E402

alone = importlib.import_module("web-alone-drive")

def trimmed() -> None:
    with alone.LOCK:
        if len(alone.HEARD) > 6000:
            del alone.HEARD[:3000]

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--minutes", type=float, default=75)
    parser.add_argument("--seed", type=int, default=1)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit("not a probe")
    site = alone.http.server.ThreadingHTTPServer(("127.0.0.1", 0), alone.Handler)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{site.server_address[1]}/"
    config = config_of(args.identifier)
    fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-press-soak-"))
    kept = pathlib.Path("soak").resolve()
    kept.mkdir(exist_ok=True)
    trace = kept / "press-trace.txt"
    process = subprocess.Popen([str(args.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces), "ORDEN_PRESS_TRACE": str(trace)}, cwd=str(args.exe.parent))
    switches = presses = lost = slow = 0
    luck = random.Random(args.seed)
    try:
        app = endpoint(config, process.pid, secret, 8)
        if app.until("orden.workspace && orden.workspace.activeSpace ? true : null", 90) is not True:
            raise SystemExit("the app never answered")
        time.sleep(2)
        tabs = alone.opened(app, url)
        app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|maximize', { label: 'main' }); return true")
        time.sleep(2)
        forward(app, process.pid)
        time.sleep(1)
        drive = alone.Drive(app, process.pid, tabs, luck, url)
        drive.inner = app.eval(INNER)
        app.eval(alone.LISTEN)
        end = time.monotonic() + args.minutes * 60
        while time.monotonic() < end and lost < 12 and process.poll() is None:
            switches += 1
            if switches % 40 == 0:
                forward(app, process.pid)
            how = luck.choice(["told", "pressed", "pressed", "keyed", "froze"])
            to = luck.choice(list(tabs))
            if how == "froze":
                for name in alone.COLOURS:
                    if luck.random() < 0.5:
                        app.eval(f"orden.pages.freeze({json.dumps(tabs[name])}); return true")
                how = drive.told(to) + " with pages frozen"
            elif how == "told":
                how = drive.told(to)
            elif how == "pressed":
                how = drive.pressed(to)
            else:
                drive.pointer.next_tab()
                how = "Ctrl+Tab"
            pane = waited(lambda: (lambda one: one if one and drive.unsaid(one) is None else None)(drive.focused()), 5, 0.02)
            if not pane:
                slow += 1
                focused = drive.focused()
                print(f"SLOW {switches} {how}: {drive.unsaid(focused) if focused else 'no pane'}", flush=True)
                continue
            for number, one in enumerate(luck.sample(drive.panes(), 2) * 2):
                if one["kind"] != "web":
                    continue
                at = drive.middle(one, True)
                before, after, got = drive.press(at)
                want = drive.name_of(one["front"])
                presses += 1
                if got[:1] == [want]:
                    if luck.random() < 0.3:
                        drive.pointer.keys([("control", True), ("control", False)])
                    time.sleep(luck.choice([0, 0, 0.01, 0.05]))
                    continue
                if before != after or before != want:
                    print(f"MOVING {switches} {how}: {before} then {after}, wanted {want}, got {got}", flush=True)
                    continue
                lost += 1
                wall = time.time() - (time.monotonic() - drive.pressed_at)
                why = drive.why(drive.pressed_at, at, "press")
                with alone.LOCK:
                    counts = [(round(when - drive.pressed_at, 3), said.get("kind"), said.get("n"), said.get("count"), said.get("failed")) for when, name, said in alone.HEARD if name == want][-6:]
                lines = trace.read_text(encoding="utf-8", errors="replace").splitlines()[-4000:] if trace.exists() else []
                near = [f"{float(line.split(' ', 1)[0]) - wall:+.4f} {line.split(' ', 1)[1]}" for line in lines if line and abs(float(line.split(" ", 1)[0]) - wall) < 0.6]
                print(f"LOST {switches} press {number} {how}, wanted {want}, got {got}: {why}", flush=True)
                print(f"COUNTS {counts}", flush=True)
                for line in near:
                    print(f"TRACE {line}", flush=True)
                print("TRACE END", flush=True)
            trimmed()
            if switches % 200 == 0:
                print(f"{switches} switches, {presses} presses, {lost} lost, {slow} slow", flush=True)
        print(f"SOAK {switches} switches, {presses} presses, {lost} lost, {slow} slow, app {process.poll()}", flush=True)
    finally:
        ended(process)
        site.shutdown()
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
