from __future__ import annotations
import base64
import http.server
import json
from typing import Any
from native_app import Driven, run

USER, PASSWORD = "ada", "lovelace"
RIGHT = "Basic " + base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()
HEARD: list[str] = []
def answer(asked: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
    said = asked.headers.get("authorization") or ""
    HEARD.append(said)
    if said == RIGHT:
        return 200, {"cache-control": "no-store"}, b"<!doctype html><title>signed in</title><p>signed in"
    return 401, {"cache-control": "no-store", "www-authenticate": 'Basic realm="drive"'}, b"<!doctype html><title>refused</title><p>refused"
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
        if app.eval(press(label)) is not True:
            app.wrong.append(f"{path}: the prompt has no {label} button")
        named = f"orden.pages.of({json.dumps(tab)})?.title"
        if app.until(f"return {named} === {json.dumps(title)}", 15) is not True:
            app.wrong.append(f"{path}: after {label} the page is titled {app.eval(f'return {named} ?? null')!r}, not {title!r}")
        if app.until(f"return !{ASK}", 3) is not True:
            app.wrong.append(f"{path}: the prompt stayed after {label}")
    signed("signed", USER, PASSWORD, "Sign in", "signed in")
    if RIGHT not in HEARD:
        app.wrong.append(f"the site never heard the user name and password: {HEARD}")
    signed("cancelled", USER, "wrong", "Cancel", "refused")
if __name__ == "__main__":
    run(walk)
