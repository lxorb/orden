from __future__ import annotations
import argparse
import http.server
import json
import os
import pathlib
import time
from native_app import Driven, box, run, waited

BOUND = 1.0
SAID: list[tuple[float, str]] = []
PAGE = b"""<!doctype html><title>call</title><body style="margin:0;height:100vh;background:#def">
<video id="me" autoplay muted playsinline style="width:320px;height:240px;background:#000"></video>
<script>
const say = (what) => fetch('/said?' + encodeURIComponent(what)).catch(() => undefined)
say('webdriver ' + navigator.webdriver)
navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then((got) => {
  document.getElementById('me').srcObject = got
  say('camera ' + got.getTracks().map((one) => one.kind + ':' + one.readyState).join(','))
  setInterval(() => fetch('/tick?' + got.getTracks().map((one) => one.kind + ':' + one.readyState).join(',')).catch(() => undefined), 100)
}, (error) => say('refused ' + error.name))
</script>"""
def answer(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
    if asked.path.startswith(("/said", "/tick")):
        SAID.append((time.monotonic(), asked.path))
        return 204, {}, b""
    return 200, {}, PAGE if asked.path.startswith("/call") else b"<!doctype html><title>other</title><p>other"
def last(prefix: str) -> str:
    found = [path for _, path in SAID if path.startswith(prefix)]
    return found[-1] if found else ""
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    base = app.site(answer).url
    app.env["ORDEN_CEF_ARGS"] = ",".join(filter(None, ["use-fake-device-for-media-stream", os.environ.get("ORDEN_CEF_ARGS")]))
    app.output = open(args.out / "app.log", "wb")
    app.start()
    rows: list[dict[str, object]] = []
    for way in ("shown", "behind another tab"):
        SAID.clear()
        tab = app.opened(base + "call")
        asked = app.until(
            "const one = [...document.querySelectorAll('[role=alertdialog] button')].find((it) => it.textContent.trim() === 'Allow'); if (!one) return null; one.click(); return true",
            30,
        )
        live = waited(lambda: "video%3Alive" in last("/said"), 20) is True
        marked = last("/said?webdriver")
        if way != "shown":
            box(app, app.opened(base + "other"))
        ticks = len(SAID)
        ticking = waited(lambda: any(path.startswith("/tick") for _, path in SAID[ticks:]), 5) is True
        app.eval(f"orden.workspace.close({json.dumps(tab)}); return true")
        closed = time.monotonic()
        time.sleep(BOUND + 3)
        late = [round(at - closed, 2) for at, path in SAID if at > closed + BOUND and path.startswith("/tick")]
        row = {"way": way, "asked": asked is True, "automation mark": marked, "live": live, "ticking": ticking, "ticks after the bound": len(late), "last tick after close s": late[-1] if late else None}
        unmarked = marked == "/said?webdriver%20false"
        deviceless = not live and "refused%20NotFoundError" in last("/said")
        row["ok"] = unmarked if deviceless else bool(unmarked and live and ticking and not late)
        if deviceless:
            row["camera"] = "not measured: this machine has no camera and a release build takes no fake one"
        print(f"a call page sees no automation mark and its capture ends within {BOUND} s of its tab closing ({way}): {json.dumps(row)}", flush=True)
        rows.append(row)
        (args.out / "results.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
        if not row["ok"]:
            app.wrong.append(f"a call page saw an automation mark or its capture did not end within {BOUND} s of its tab closing: {json.dumps(row)}")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
