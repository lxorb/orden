from __future__ import annotations
import json
import socket
from typing import Any
from native_app import Driven, run, waited

SITES = ("https://www.google.com/", "https://www.youtube.com/", "https://mail.google.com/")
PATIENCE = 45.0
STATE = "const p = orden.pages.of(%s); return p && { url: p.url, title: p.title, live: p.live, loading: p.loading, failure: p.life.failure?.failure }"
LOOK = "return await window.__TAURI_INTERNALS__.invoke('web_look', { tab: %s }).then((l) => l.url, (e) => 'no look: ' + e)"
def arrives(app: Driven, url: str) -> None:
    tab = json.dumps(app.opened(url))
    site = ".".join(url.split("/")[2].split(".")[-2:])
    said: Any = None
    def there() -> str | None:
        nonlocal said
        said = app.eval(STATE % tab)
        if not isinstance(said, dict) or not said.get("live") or said.get("loading") or not said.get("title"):
            return "failed" if isinstance(said, dict) and said.get("failure") else None
        seen = app.eval(LOOK % tab)
        return seen if isinstance(seen, str) and seen.startswith("https://") and site in seen.split("/")[2] else None
    seen = waited(there, PATIENCE)
    print(f"{url}: at {seen}, the tab says {said}", flush=True)
    if seen in (None, "failed"):
        app.wrong.append(f"{url} did not arrive in {PATIENCE:.0f} s: the tab says {said}, the page is at {app.eval(LOOK % tab)}")
def refused(app: Driven) -> None:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{probe.getsockname()[1]}/"
    tab = json.dumps(app.opened(url))
    said = app.until(f"const p = orden.pages.of({tab}); return p?.life.failure?.failure || null", PATIENCE)
    print(f"{url}, where nothing listens: {said}", flush=True)
    if said != "unreachable":
        app.wrong.append(f"a refused page shows Chromium's error page, not Orden's card: {said}")
def walk(app: Driven, _: object) -> None:
    app.start()
    for site in SITES:
        arrives(app, site)
    refused(app)
if __name__ == "__main__":
    run(walk)
