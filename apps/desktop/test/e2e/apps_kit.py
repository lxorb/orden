from __future__ import annotations
import json
from collections.abc import Callable
from typing import Any
import harness
import kit

USER = {"id": "u1", "email": "wren@example.com", "name": "Wren", "syncVersion": 2}
OPEN = {f"access-control-allow-{one}": "*" for one in ("origin", "headers", "methods")}
FIRST = "[data-sign-in]"
UNFIT = """() => {
  const seen = [...document.querySelectorAll('button, a[href], input, [role=tab], [role=switch], [role=radio]')]
    .filter((one) => one.offsetParent !== null && !one.closest('[aria-hidden=true]') && one.tabIndex !== -1)
  const told = document.documentElement.scrollWidth > innerWidth ? ['the page is wider than the screen'] : []
  for (const one of seen) {
    const box = one.getBoundingClientRect()
    const name = one.getAttribute('aria-label') || one.textContent.trim() || one.getAttribute('placeholder')
    if (!name) told.push(`no name for TalkBack: ${one.outerHTML.slice(0, 80)}`)
    if (Math.min(box.width, box.height) < 47.5) told.push(`${name || one.tagName} is ${Math.round(box.width)}x${Math.round(box.height)}`)
  }
  return told
}"""
class Server:
    def __init__(self, drive: harness.Drive, app: str) -> None:
        self.drive, self.app = drive, app
        self.rows: dict[str, dict[str, Any]] = {}
        self.next = 1
        self.asked: list[str] = []
        self.down = False
    def answer(self, route: Any) -> None:
        if self.down:
            route.abort("internetdisconnected")
            return
        method, path = route.request.method, route.request.url.split("orden.so", 1)[1]
        self.asked.append(f"{method} {path.split('?')[0]}")
        body = json.loads(route.request.post_data or "{}") if method == "POST" else {}
        fixed = {
            "/v1/auth/code": {"ok": True, "resendIn": 30},
            "/v1/me": {"user": USER},
            "/v1/spaces": {"spaces": [], "deleted": []},
        }
        said: Any = fixed.get(path.split("?")[0])
        if path == "/v1/auth/verify" and (body.get("code"), body.get("email")) == ("246810", USER["email"]):
            said = {"token": "drive", "user": USER}
        elif path.startswith(("/v2/inbox", "/v2/time")):
            said = self.take(body["changes"]) if method == "POST" else self.give(path)
        status = 204 if method == "OPTIONS" else 404 if said is None else 200
        route.fulfill(status=status, content_type="application/json", headers=OPEN, body="" if status == 204 else json.dumps(said or {}))
    def take(self, changes: list[dict[str, Any]]) -> dict[str, Any]:
        for one in changes:
            held = self.rows.setdefault(f"{one.get('kind', 'todo')}:{one['id']}", {"fields": {}, "stamps": {}})
            newer = [key for key in one.get("fields", {}) if one["stamps"][key] > held["stamps"].get(key, "")]
            held["fields"].update({key: one["fields"][key] for key in newer})
            held["stamps"].update({key: one["stamps"][key] for key in newer})
            held.update({key: one[key] for key in one if key not in ("fields", "stamps")}, seq=self.next, at=self.next)
            self.next += 1
        return {"cursor": self.next - 1}
    def give(self, path: str) -> dict[str, Any]:
        since = int(path.split("since=")[1].split("&")[0]) if "since=" in path else 0
        page = sorted((one for one in self.rows.values() if one["seq"] > since), key=lambda one: one["seq"])
        return {"items": page, "entries": page, "cursor": page[-1]["seq"] if page else since, "more": False}
    def page(self, browser: Any, *scripts: str, **options: Any) -> Any:
        page = self.drive.page(browser, **{**kit.PHONE, **options}, reduced_motion="reduce")
        page.context.route("https://orden.so/**", self.answer)
        for script in scripts:
            page.context.add_init_script(script)
        page.on("requestfailed", lambda request: "/assets/" in request.url and self.drive.wrong(f"not loaded: {request.url}"))
        page.goto(f"{self.drive.origin}/", wait_until="domcontentloaded")
        self.drive.wait_for(page, f"window.ordenApp && document.querySelector('{FIRST} input[type=email]')", "the first screen")
        named = page.locator(FIRST).get_attribute("aria-label")
        self.drive.check(named == f"Orden {self.app.capitalize()}", f"the first screen says {named!r}")
        page.locator(f"{FIRST} input[type=email]").fill(USER["email"])
        page.keyboard.press("Enter")
        page.locator(f"{FIRST} .digits input").first.wait_for()
        page.locator(f"{FIRST} .digits input").first.focus()
        page.keyboard.type("246810")
        self.drive.wait_for(page, "window.ordenApp.account.syncable", "the account settled")
        return page
    def reached(self, page: Any, holds: Callable[[list[dict[str, Any]]], bool], what: str) -> None:
        for _ in range(100):
            if holds(list(self.rows.values())):
                return
            page.wait_for_timeout(100)
        self.drive.wrong(f"{what} never reached the server, which holds {list(self.rows)}")
def fits(drive: harness.Drive, page: Any, where: str) -> None:
    drive.settled(page)
    for told in [*page.evaluate(UNFIT), *harness.floats_clear(page), *harness.floats_clear(page, True)]:
        drive.wrong(f"{where}: {told}")
def back(drive: harness.Drive, page: Any, gone: str) -> None:
    page.go_back()
    drive.wait_for(page, f"!document.querySelector('{gone}')", f"Back closing {gone}")
