from __future__ import annotations
import json
import time
from typing import Any
from devtools import WINDOW, crash
from native_app import Driven, Hand, box, free_port, middle, run, to_screen, waited

ID = "pdpohffpigmmcalppcomfihphbdjlckg"
KEY = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAm4E3EbEEMas0rGBZRWZoOyGu3Z/1Y22lP3fgQOsPwbaq9e8ON7honIRq3ElbT+VLAQOIGJbY4RjdYeUUW28wp4E7rqpINGjPbGX413t7tlgq9+ePjxIGJofzLkXwooA1c2daTlX/Gz1IZYJYhi59i4UWOfhc245xMs/XoUzBJOAzGK91qKKSjWSMxQAqZpxCxeMDsFGWJLKR1d6rWoGSO9/LjyigCaFTTB6OTWu8jalQ+z0LtbnIK20vHPmXe6LMsRX4Jz+pkQR8SdOQZ7R1JuhHmLrsqzGzgJTn7040vU1WjCDP5TpVeHP7PyWHbxrrjijUx8HxxVKF5jKPazGoCQIDAQAB"
SAYS = (
    "const say = (kind, more) => fetch(%s, { method: 'POST', body: JSON.stringify({ kind: %s + ' ' + kind, ...more }) });"
    "addEventListener('keydown', (e) => say('key', { key: e.key }), true);"
    "addEventListener('pointerdown', () => say('pressed'), true);"
    "addEventListener('resize', () => say('resized', { width: innerWidth, height: innerHeight }));"
    "say('ready', { width: innerWidth, height: innerHeight })"
)
WIDE, HIGH = 300, 160
BUTTON = f"button[data-extension='{ID}']"
BUBBLE = "const at = document.querySelector('.popup.sized embed')?.getBoundingClientRect(); return at && at.width > 30 ? { x: at.x, y: at.y, width: at.width, height: at.height } : null"
GONE = "return !document.querySelector('.popup') || null"
def walk(app: Driven, args: Any) -> None:
    debug = free_port()
    app.env["ORDEN_CEF_DEBUG_PORT"] = str(debug)
    page = "<!doctype html><title>page</title><body style='margin:0;height:100vh;background:#00c800'><textarea style='width:90vw;height:90vh'></textarea><script>%s</script>"
    site = app.site(lambda _: (200, {}, (page % (SAYS % ("'/said'", "'page'"))).encode()))
    kept(app, site.url)
    app.start()
    hand = Hand()
    tab = app.opened(site.url)
    if not site.heard("page ready", 0, 40):
        raise SystemExit("the page never said it was ready")
    def place(at: dict[str, float]) -> tuple[float, float]:
        return to_screen(app)(*middle(at))
    def typed(into: str, key: str, other: str) -> None:
        since = len(site.said)
        hand.tap(key)
        heard = waited(lambda: [one["kind"] for one in site.said[since:] if one["kind"].endswith(" key")] or None, 5)
        if heard != [f"{into} key"]:
            app.wrong.append(f"{key} typed {other} was heard by {heard}, not by the {into}")
    def popped() -> dict[str, float]:
        button = app.until(f"const at = document.querySelector({json.dumps(BUTTON)})?.getBoundingClientRect(); return at?.width ? {{ x: at.x, y: at.y, width: at.width, height: at.height }} : null", 30)
        if not isinstance(button, dict):
            raise SystemExit(f"the extension has no button: {button}")
        since = len(site.said)
        began = time.monotonic()
        hand.click(*place(button))
        if not site.heard("popup ready", since, 30):
            raise SystemExit(f"the popup never said it was ready: {app.eval('return document.querySelector(`.popup`)?.outerHTML ?? null')}")
        at = app.until(BUBBLE, 15)
        if not isinstance(at, dict):
            raise SystemExit(f"the popup was never shown: {app.eval('return document.querySelector(`.popup`)?.outerHTML ?? null')}")
        print(f"the popup stood {time.monotonic() - began:.2f} s after the press: {at}", flush=True)
        return at
    app.front()
    hand.click(*place(box(app, tab)))
    typed("page", "a", "before any popup")
    for turn in ("the first time", "the second time"):
        at = popped()
        if abs(at["width"] - WIDE) > 2 or abs(at["height"] - HIGH) > 2:
            app.wrong.append(f"the popup is {at['width']:g} by {at['height']:g}, not {WIDE} by {HIGH}, {turn}")
        typed("popup", "b", f"as soon as the popup stood, {turn}")
        since = len(site.said)
        hand.click(*place(at))
        if not site.heard("popup pressed", since):
            app.wrong.append(f"the popup never heard a press at its middle, {turn}")
        if app.eval(GONE):
            app.wrong.append(f"a press in the popup closed it, {turn}")
            continue
        typed("popup", "c", f"after a press in the popup, {turn}")
        hand.click(*place(box(app, tab)))
        if app.until(GONE, 5) is not True:
            app.wrong.append(f"a press in the page left the popup open, {turn}")
        typed("page", "d", f"after a press in the page, {turn}")
    at = popped()
    app.eval("window.__before = true; return true")
    crash(debug, *WINDOW)
    if app.until("return orden.workspace && !window.__before ? true : null", 60) is not True:
        raise SystemExit("the interface never came back after its renderer ended under an open popup")
    app.launched()
    app.front()
    box(app, tab)
    at = popped()
    typed("popup", "e", "in a popup opened after the interface came back")
def kept(app: Driven, url: str) -> None:
    assert app.config is not None
    library = app.config / "extensions"
    folder = library / ID / "1.0"
    folder.mkdir(parents=True)
    manifest = {"manifest_version": 3, "name": "Popup drive", "version": "1.0", "key": KEY, "host_permissions": ["http://127.0.0.1/*"], "action": {"default_popup": "popup.html"}}
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (folder / "popup.html").write_text(
        f"<!doctype html><title>popup</title><body style='margin:0;width:{WIDE}px;height:{HIGH}px;background:#0000c8'><textarea autofocus style='width:90%;height:80%'></textarea><script src='popup.js'></script>",
        encoding="utf-8",
    )
    (folder / "popup.js").write_text(SAYS % (json.dumps(url + "said"), "'popup'"), encoding="utf-8")
    (library / "library.json").write_text(json.dumps([{"id": ID, "store": "chrome", "version": "1.0", "enabled": True, "pinned": True}]), encoding="utf-8")
    (library / ".preinstalled").write_text("none", encoding="utf-8")
if __name__ == "__main__":
    run(walk)
