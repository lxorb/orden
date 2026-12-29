from __future__ import annotations
import base64
import http.server
import json
import threading
from typing import Any
from native_app import Driven, press, run

USER, PASSWORD = "ada", "lovelace"
RIGHT = "Basic " + base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()
HEARD: list[str] = []
def answer(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
    said = asked.headers.get("authorization") or ""
    HEARD.append(said)
    if said == RIGHT:
        return 200, {"cache-control": "no-store"}, b"<!doctype html><title>signed in</title><p>signed in"
    return 401, {"cache-control": "no-store", "www-authenticate": 'Basic realm="drive"'}, b"<!doctype html><title>refused</title><p>refused"
COOKIES = 60
LOADED = threading.Event()
def session(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, Any], bytes]:
    path, _, way = asked.path.partition("?")
    if path == "/sign":
        LOADED.wait(30)
        return 200, {"set-cookie": [f"kept{at}={way}; Path=/" for at in range(COOKIES)]}, b"signed"
    if path == "/asked":
        return 200, {}, f"<title>{(asked.headers.get('cookie') or '').count('=' + way)} kept</title>".encode()
    signs = f"onload = () => fetch('/sign?{way}').then(() => (document.title = 'signed'))"
    return 200, {}, f"<title>in</title><script>{signs}</script>".encode()
ASK = "document.querySelector('.orden-screen.ask')"
SHOWN = f"(() => {{ const one = {ASK}; return one ? {{ title: one.querySelector('.title')?.innerText ?? '', fields: [...one.querySelectorAll('input')].map((f) => f.type), buttons: [...one.querySelectorAll('button')].map((b) => b.innerText) }} : null }})()"
def fill(user: str, password: str) -> str:
    return (
        f"const [user, password] = {ASK}.querySelectorAll('input');"
        f"for (const [field, value] of [[user, {json.dumps(user)}], [password, {json.dumps(password)}]]) {{ field.value = value; field.dispatchEvent(new Event('input', {{ bubbles: true }})) }}"
        "return true"
    )
def walk(app: Driven, _: object) -> None:
    app.start()
    def signed(path: str, user: str, password: str, label: str, title: str) -> None:
        tab = app.opened(app.site(answer).url + path)
        shown: Any = app.until(SHOWN, 20)
        print(f"{path}: the sign-in asked {shown}", flush=True)
        if not isinstance(shown, dict):
            raise SystemExit(f"{path}: the page's sign-in showed no Orden prompt; the site heard {HEARD}")
        if not shown["title"].startswith("Sign in to") or shown["fields"] != ["text", "password"] or shown["buttons"] != ["Cancel", "Sign in"]:
            app.wrong.append(f"{path}: the prompt is not a user name, a password, Cancel and Sign in: {shown}")
        app.eval(fill(user, password))
        press(app, ".orden-screen.ask button", f"return !{ASK}", words=label)
        named = f"orden.pages.of({json.dumps(tab)})?.title"
        if app.until(f"return {named} === {json.dumps(title)}", 15) is not True:
            app.wrong.append(f"{path}: after {label} the page is titled {app.eval(f'return {named} ?? null')!r}, not {title!r}")
    signed("signed", USER, PASSWORD, "Sign in", "signed in")
    if RIGHT not in HEARD:
        app.wrong.append(f"the site never heard the user name and password: {HEARD}")
    signed("cancelled", USER, "wrong", "Cancel", "refused")
    session_kept(app)
def session_kept(app: Driven) -> None:
    site = app.site(session).url
    def titled(tab: str, title: str) -> bool:
        return app.until(f"return orden.pages.of({json.dumps(tab)})?.title === {json.dumps(title)}", 30) is True
    def closed(way: str, close: str) -> None:
        LOADED.clear()
        tab = app.opened(f"{site}in?{way}")
        loaded = titled(tab, "in")
        LOADED.set()
        if not loaded or not titled(tab, "signed"):
            raise SystemExit("the page that signs in after it has loaded did not")
        app.eval(f"const tab = {json.dumps(tab)}; {close}; return true")
        if app.until(f"return (await orden.invoke('plugin:webview|get_all_webviews')).every((one) => !one.label.includes({json.dumps(tab)}))", 30) is not True:
            raise SystemExit(f"the {way} did not close")
        app.launched()
        if not titled(app.opened(f"{site}asked?{way}"), f"{COOKIES} kept"):
            app.wrong.append(f"the {way} closed and the sign-in of its page went with it: {app.eval('return orden.pages.each().map(([, one]) => one.title)')}, not {COOKIES} kept")
    for tab in app.eval("return orden.workspace.tabs.filter((one) => one.kind === 'web').map((one) => one.id)"):
        app.eval(f"await orden.workspace.close({json.dumps(tab)}); return true", 20)
    closed("tab", "await orden.workspace.close(tab)")
    app.eval("await orden.invoke('new_window'); return true", 30)
    closed("window", "requestAnimationFrame(() => orden.invoke('plugin:window|close', { label: 'main' }))")
if __name__ == "__main__":
    run(walk)
