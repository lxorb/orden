from __future__ import annotations
import argparse
import http.server
import json
import pathlib
import time
import urllib.parse
from fresh_app import ended
from native_app import Driven, run, waited

KEPT = 35
SAID: list[tuple[float, str]] = []
PAGE = b"""<!doctype html><title>session</title><body>
<script>
const say = (what) => fetch('/said?' + encodeURIComponent(what)).catch(() => undefined)
const stored = () => new Promise((done) => {
  const asked = indexedDB.open('session', 1)
  asked.onupgradeneeded = () => asked.result.createObjectStore('kept')
  asked.onerror = () => done(null)
  asked.onsuccess = () => {
    const db = asked.result
    if (location.pathname === '/login') {
      const writing = db.transaction('kept', 'readwrite')
      writing.objectStore('kept').put('signed-in', 'token')
      writing.oncomplete = () => done('signed-in')
      writing.onerror = () => done(null)
      return
    }
    const reading = db.transaction('kept').objectStore('kept').get('token')
    reading.onsuccess = () => done(reading.result ?? null)
    reading.onerror = () => done(null)
  }
})
if (location.pathname === '/login') localStorage.setItem('token', 'signed-in')
stored().then((kept) => say(JSON.stringify({ page: location.pathname, local: localStorage.getItem('token'), indexed: kept, webdriver: navigator.webdriver })))
</script>"""
def answer(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str | list[str]], bytes]:
    if asked.path.startswith("/said"):
        SAID.append((time.monotonic(), asked.path + "|cookie=" + (asked.headers.get("Cookie") or "")))
        return 204, {}, b""
    kept = ["session=signed-in; Path=/; HttpOnly; SameSite=Lax", "kept=signed-in; Path=/; Max-Age=31536000; SameSite=Lax"]
    return 200, {"set-cookie": kept} if asked.path.startswith("/login") else {}, PAGE
def found(since: float, page: str) -> dict[str, object] | None:
    for at, path in SAID:
        body, _, cookie = path.partition("|cookie=")
        said = json.loads(urllib.parse.unquote(body.split("?", 1)[1]))
        if at >= since and said["page"] == page:
            return {**said, "cookies": sorted(one.strip() for one in cookie.split(";") if one.strip())}
    return None
def kept(said: dict[str, object] | None) -> bool:
    return bool(
        said
        and said.get("local") == "signed-in"
        and said.get("indexed") == "signed-in"
        and "session=signed-in" in said.get("cookies", [])
        and "kept=signed-in" in said.get("cookies", [])
    )
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    base = app.site(answer).url
    app.output = open(args.out / "app.log", "wb")
    rows: list[dict[str, object]] = []
    def told(what: str, path: str) -> str:
        since = time.monotonic()
        tab = app.opened(base + path)
        said = waited(lambda: found(since, f"/{path}"), 60)
        rows.append({"what": what, "said": said, "ok": kept(said)})
        print(f"a signed-in site stays signed in {what}: {json.dumps(rows[-1])}", flush=True)
        (args.out / "results.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
        if not kept(said):
            app.wrong.append(f"a signed-in site did not stay signed in: {json.dumps(rows[-1])}")
        return tab
    app.start()
    tab = told("as it signs in", "login")
    told("in another tab", "check")
    app.eval(f"await orden.pages.park({json.dumps(tab)}); return true")
    if app.until(f"return orden.pages.of({json.dumps(tab)})?.live ? null : true") is not True:
        raise SystemExit("the tab was never put to sleep")
    app.eval(f"orden.workspace.activate({json.dumps(tab)}); return true")
    told("after its tab is put to sleep and woken", "check")
    time.sleep(KEPT)
    ended(app.process, gentle=True)
    app.start()
    told("after Orden is started again", "check")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
