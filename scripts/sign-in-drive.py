from __future__ import annotations
import base64
import http.server
import json
import sys
import threading
from typing import Any
from native_app import Driven, Hand, box, middle, press, quit_as_a_person, run, to_screen

USER, PASSWORD = "ada", "lovelace"
RIGHT = "Basic " + base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()
HEARD: list[str] = []
PARTS = b"".join(b"<img src='/picture-%d' onload='held()' onerror='held()'>" % one for one in range(3)) + b"<iframe src='/frame' onload='held()'></iframe>"
OPEN = b"<!doctype html><title>asking</title><body><script>let kept = 0; const held = () => (document.title = ++kept + ' held')</script>" + PARTS
REFUSED = b"<!doctype html><title>its picture asks</title><img src='/picture' onerror=\"document.title = 'refused'\">"
DOT = b"<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'></svg>"
def answer(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
    if asked.path == "/open":
        return 200, {}, OPEN
    said = asked.headers.get("authorization") or ""
    HEARD.append(said)
    if said != RIGHT:
        return 401, {"cache-control": "no-store", "www-authenticate": 'Basic realm="drive"'}, REFUSED
    if asked.path.startswith("/picture"):
        return 200, {"cache-control": "no-store", "content-type": "image/svg+xml"}, DOT
    return 200, {"cache-control": "no-store"}, b"<!doctype html><title>signed in</title><p>signed in"
OPENED, BEHIND, ASKS = threading.Event(), threading.Event(), threading.Event()
def opens(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
    if asked.path == "/opens":
        return 200, {}, b"<!doctype html><title>opens</title><script>onclick = () => open('/window', 'one', 'width=480,height=400'); onmessage = (said) => (document.title = said.data)</script>"
    if asked.path == "/favicon.ico":
        return 404, {}, b""
    if asked.path == "/window":
        OPENED.set()
        return 200, {}, b"<title>window</title><script>fetch('/behind').then(() => (location.href = '/asks'))</script>"
    if asked.path == "/behind":
        BEHIND.wait(60)
        return 200, {}, b""
    ASKS.set()
    if asked.headers.get("authorization") != RIGHT:
        return 401, {"cache-control": "no-store", "www-authenticate": 'Basic realm="drive"'}, b"<title>refused</title><script>opener.postMessage('its window is refused', '*')</script>"
    return 200, {}, b"<title>signed in</title><script>opener.postMessage('its window signed in', '*')</script>"
COOKIES = 60
def session(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, Any], bytes]:
    if asked.path == "/sign":
        return 200, {"set-cookie": [f"kept{at}=yes; Path=/" for at in range(COOKIES)]}, b"signed"
    if asked.path == "/asked":
        return 200, {}, f"<title>{(asked.headers.get('cookie') or '').count('=yes')} kept</title>".encode()
    return 200, {}, b"<title>in</title><script>onload = () => fetch('/sign').then(() => (document.title = 'signed'))</script>"
ASK = "[...document.querySelectorAll('.orden-screen.ask:not([inert])')].find((one) => one.checkVisibility({ visibilityProperty: true }))"
SHOWN = f"(() => {{ const one = {ASK}; return one ? {{ title: one.querySelector('.title')?.innerText ?? '', fields: [...one.querySelectorAll('input')].map((f) => f.type), buttons: [...one.querySelectorAll('button')].map((b) => b.innerText) }} : null }})()"
TAKEN = f"const one = {ASK}; return !one || [...one.querySelectorAll('input')].every((field) => !field.value)"
def fill(user: str, password: str) -> str:
    return (
        f"const [user, password] = {ASK}.querySelectorAll('input');"
        f"for (const [field, value] of [[user, {json.dumps(user)}], [password, {json.dumps(password)}]]) {{ field.value = value; field.dispatchEvent(new Event('input', {{ bubbles: true }})) }}"
        "return true"
    )
def asked(app: Driven, what: str) -> None:
    shown: Any = app.until(SHOWN, 20)
    print(f"{what}: the sign-in asked {shown}", flush=True)
    if not isinstance(shown, dict):
        raise SystemExit(f"{what}: the page's sign-in showed no Orden prompt; the site heard {HEARD}")
    if not shown["title"].startswith("Sign in to") or shown["fields"] != ["text", "password"] or shown["buttons"] != ["Cancel", "Sign in"]:
        app.wrong.append(f"{what}: the prompt is not a user name, a password, Cancel and Sign in: {shown}")
    if app.until(f"document.activeElement === {ASK}?.querySelector('input')", 5) is not True:
        app.wrong.append(f"{what}: the user name does not have the keys")
def answered(app: Driven, what: str, password: str, label: str) -> None:
    asked(app, what)
    app.eval(fill(USER, password))
    press(app, ".orden-screen.ask button", TAKEN, words=label)
def titled(app: Driven, what: str, tab: str, title: str) -> None:
    named = f"orden.pages.of({json.dumps(tab)})?.title"
    if app.until(f"return {named} === {json.dumps(title)}", 15) is not True:
        app.wrong.append(f"{what}: the page is titled {app.eval(f'return {named} ?? null')!r}, not {title!r}")
    if app.eval(SHOWN) is not None:
        app.wrong.append(f"{what}: a sign-in is asked again after it was answered")
def walk(app: Driven, _: object) -> None:
    app.start()
    tab = app.opened(app.site(answer).url + "signed")
    answered(app, "a wrong password", "wrong", "Sign in")
    answered(app, "the right one after it", PASSWORD, "Sign in")
    titled(app, "signed in", tab, "signed in")
    if RIGHT not in HEARD:
        app.wrong.append(f"the site never heard the user name and password: {HEARD}")
    tab = app.opened(app.site(answer).url + "cancelled")
    answered(app, "a page that is cancelled", "wrong", "Cancel")
    titled(app, "cancelled, and its picture refused with it", tab, "refused")
    tab = app.opened(app.site(answer).url + "open")
    answered(app, "three pictures and a frame", PASSWORD, "Sign in")
    titled(app, "three pictures and a frame signed in with one answer", tab, "4 held")
    tab = app.opened(app.site(opens).url + "opens")
    titled(app, "a page that opens a window", tab, "opens")
    app.front()
    Hand().click(*to_screen(app)(*middle(box(app, tab))))
    if not OPENED.wait(20):
        app.wrong.append("a click on the page opened no window")
    before = app.opened(app.site(b"<title>before</title>").url)
    titled(app, "a tab before the one that opened it", before, "before")
    BEHIND.set()
    if not ASKS.wait(20):
        app.wrong.append("a window of the page's own never went to the page that asks")
    if app.until(f"return !!document.querySelector(`[data-tab='{tab}'] .unread`) || null", 10) is not True:
        app.wrong.append("a window of the page's own asks, and the tab that opened it bears no mark")
    if app.eval("return orden.workspace.activeTabId") != before:
        app.wrong.append("a window of the page's own asks: the tab in front did not stay")
    if app.eval(SHOWN) is not None:
        app.wrong.append("a window of the page's own asks: its question is seen over another tab")
    app.eval(f"orden.workspace.activate({json.dumps(tab)}); return true")
    answered(app, "a window of the page's own", "wrong", "Sign in")
    answered(app, "a window of the page's own, after a wrong password", PASSWORD, "Sign in")
    titled(app, "a window of the page's own", tab, "its window signed in")
    app.opened(app.site(answer).url + "open")
    asked(app, "a page closed while it asks")
    for one in app.eval("return orden.workspace.tabs.filter((one) => one.kind === 'web').map((one) => one.id)"):
        app.eval(f"await orden.workspace.close({json.dumps(one)}); return true", 20)
    titled(app, "a page opened after all that asked were closed", app.opened(app.site(b"<title>after</title>").url), "after")
    site = app.site(session).url
    tab = app.opened(site + "in")
    titled(app, "a page that signs in once it has loaded", tab, "signed")
    app.eval(f"await orden.workspace.close({json.dumps(tab)}); return true", 20)
    if sys.platform == "darwin":
        app.wrong += filter(None, [quit_as_a_person(app.process)])
    else:
        app.eval("requestAnimationFrame(() => orden.invoke('plugin:window|close', { label: 'main' })); return true", 5)
        app.process.wait(60)
    app.start()
    titled(app, "its sign-in, after its tab and the app were closed at once", app.opened(site + "asked"), f"{COOKIES} kept")
if __name__ == "__main__":
    run(walk)
