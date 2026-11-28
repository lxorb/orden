import json
import os
from typing import Any

os.environ["ORDEN_APP"] = "todo"
os.environ["TAURI_ENV_PLATFORM"] = "android"
import harness  # noqa: E402
from harness import Drive  # noqa: E402
from playwright.sync_api import Browser  # noqa: E402

FOLDER = harness.APP / "dist-todo"
harness.build(FOLDER)
DRIVE = Drive(__file__, folder=FOLDER)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
PHONE_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Mobile Safari/537.36"
)
USER = {"id": "u1", "email": "wren@example.com", "name": "Wren", "syncVersion": 2}
TODOS = "window.ordenTodos"
SMALL = """() => [...document.querySelectorAll('button, a[href], input, [role=tab], [role=switch], [role=radio]')]
  .filter((one) => one.offsetParent !== null && !one.closest('[aria-hidden=true]') && one.tabIndex !== -1)
  .map((one) => [one.getAttribute('aria-label') || one.textContent.trim().slice(0, 24) || one.tagName,
    Math.round(one.getBoundingClientRect().width), Math.round(one.getBoundingClientRect().height)])
  .filter(([, wide, tall]) => wide < 48 || tall < 48)"""
NAMELESS = """() => [...document.querySelectorAll('button, [role=tab], [role=switch], [role=radio], input')]
  .filter((one) => one.offsetParent !== null && !one.closest('[aria-hidden=true]'))
  .filter((one) => !(one.getAttribute('aria-label') || one.textContent.trim() || one.getAttribute('placeholder')))
  .map((one) => one.outerHTML.slice(0, 80))"""
PHONE = """
window.ordenOpened = []
window.open = (url) => { window.ordenOpened.push(String(url)); return null }
"""
class Server:
    def __init__(self) -> None:
        self.items: dict[str, dict[str, Any]] = {}
        self.next = 1
        self.asked: list[str] = []
    def answer(self, route: Any) -> None:
        request = route.request
        path = request.url.split("orden.so", 1)[1]
        self.asked.append(f"{request.method} {path.split('?')[0]}")
        body = json.loads(request.post_data or "{}") if request.method == "POST" else {}
        if request.method == "OPTIONS":
            self.reply(route, {}, 204)
        elif path == "/v1/auth/code":
            self.reply(route, {"ok": True, "resendIn": 30})
        elif path == "/v1/auth/verify":
            right = body.get("code") == "246810" and body.get("email") == USER["email"]
            self.reply(route, {"token": "drive", "user": USER} if right else {"error": "that code is not right"}, 200 if right else 400)
        elif path == "/v1/me":
            self.reply(route, {"user": USER})
        elif path == "/v1/spaces":
            self.reply(route, {"spaces": [], "deleted": []})
        elif path.startswith("/v2/inbox") and request.method == "POST":
            for change in body.get("changes", []):
                held = self.items.setdefault(change["id"], {"id": change["id"], "fields": {}, "stamps": {}})
                for key, value in change["fields"].items():
                    if change["stamps"][key] > held["stamps"].get(key, ""):
                        held["fields"][key] = value
                        held["stamps"][key] = change["stamps"][key]
                held["seq"] = self.next
                held["at"] = self.next
                self.next += 1
            self.reply(route, {"cursor": self.next - 1})
        elif path.startswith("/v2/inbox"):
            since = int(path.split("since=")[1]) if "since=" in path else 0
            page = sorted((one for one in self.items.values() if one["seq"] > since), key=lambda one: one["seq"])
            self.reply(route, {"items": page, "cursor": page[-1]["seq"] if page else since, "more": False})
        else:
            self.reply(route, {}, 404)
    def reply(self, route: Any, body: object, status: int = 200) -> None:
        route.fulfill(
            status=status,
            content_type="application/json",
            headers={
                "access-control-allow-origin": "*",
                "access-control-allow-headers": "*",
                "access-control-allow-methods": "*",
            },
            body="" if status == 204 else json.dumps(body),
        )
    def titles(self) -> list[str]:
        return sorted(str(one["fields"].get("title")) for one in self.items.values() if not one["fields"].get("gone"))
def looked(page: Any, where: str) -> None:
    nameless = page.evaluate(NAMELESS)
    if nameless:
        wrong(f"{where}: no name for TalkBack: {nameless}")
    wide = page.evaluate("() => [document.documentElement.scrollWidth, innerWidth]")
    if wide[0] > wide[1]:
        wrong(f"{where}: wider than the screen: {wide}")
    small = page.evaluate(SMALL)
    if small:
        say(f"{where}: under 48 by 48 in the list as it is today, for the new screens to put right: {len(small)} controls")
def signed_in(page: Any) -> None:
    wait_for(page, "window.ordenApp && document.querySelector('[data-sign-in] input[type=email]')", "the first screen")
    if page.locator("[data-sign-in]").get_attribute("aria-label") != "Orden Todo":
        wrong("the first screen does not say which app it is")
    page.locator("[data-sign-in] input[type=email]").fill(USER["email"])
    page.keyboard.press("Enter")
    code = page.locator("[data-sign-in] .digits input").first
    code.wait_for(state="visible")
    code.focus()
    page.keyboard.type("246810")
    wait_for(page, "document.querySelector('[data-todo-app=list] [data-todos-panel]')", "the list after signing in")
    page.evaluate("async () => { window.ordenTodos = await window.ordenApp.todos() }")
    wait_for(page, "window.ordenApp.account.syncable", "the account settled, with no notes of this phone to wait for")
def titled(page: Any) -> list[str]:
    return page.evaluate(f"{TODOS}.todos.filter((one) => !one.done).map((one) => one.title).sort()")
def add(page: Any, words: str) -> None:
    page.locator("[data-todos-add]").click()
    page.keyboard.type(words)
    page.keyboard.press("Enter")
def phone(browser: Browser, server: Server, wide: int) -> Any:
    context = DRIVE.context(
        browser,
        viewport={"width": wide, "height": 844},
        user_agent=PHONE_AGENT,
        has_touch=True,
        is_mobile=True,
        reduced_motion="reduce",
    )
    context.add_init_script(PHONE)
    context.route("https://orden.so/**", server.answer)
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    page.on("requestfailed", lambda request: "/assets/" in request.url and wrong(f"not loaded: {request.url}"))
    page.goto(f"{DRIVE.origin}/", wait_until="domcontentloaded")
    return page
def drive(browser: Browser) -> None:
    server = Server()
    page = phone(browser, server, 390)
    signed_in(page)
    carried = page.evaluate("() => ['workspace', 'terminals', 'chats', 'search', 'time'].filter((one) => one in window.ordenApp)")
    if carried:
        wrong(f"this is not the Orden Todo build: it carries {carried}")
    looked(page, "empty list")
    DRIVE.shot(page, "1-empty")
    add(page, "Buy milk")
    wait_for(page, f"{TODOS}.todos.some((one) => one.title === 'Buy milk')", "a todo added")
    add(page, "Call the dentist tomorrow")
    wait_for(page, f"{TODOS}.todos.some((one) => one.title === 'Call the dentist' && one.start)", "a todo with a day read from its words")
    looked(page, "list")
    DRIVE.shot(page, "2-list")
    milk = page.evaluate(f"{TODOS}.todos.find((one) => one.title === 'Buy milk').id")
    page.locator(f'[data-todo="{milk}"] input[aria-label="Done"]').tap()
    wait_for(page, f"{TODOS}.todo({milk!r}).done", "a todo ticked")
    page.locator("[data-undo-run]").tap()
    wait_for(page, f"!{TODOS}.todo({milk!r}).done", "Undo unticking it")
    page.locator(f'[data-todo="{milk}"] .body').tap()
    wait_for(page, f"document.querySelector('[data-todo=\"{milk}\"] .body').getAttribute('aria-expanded') === 'true'", "the todo opened")
    DRIVE.shot(page, "3-open")
    page.evaluate(f"() => {TODOS}.update({milk!r}, {{ description: 'See [[Shopping list]]' }})")
    note = page.locator(f'[data-todo="{milk}"] button.note')
    note.wait_for(state="visible")
    note.tap()
    wait_for(page, "window.ordenOpened.length === 1", "the linked note handed on")
    if page.evaluate("window.ordenOpened[0]") != "orden://open?path=Shopping%20list":
        wrong(f"a linked note opened {page.evaluate('window.ordenOpened')}")
    page.evaluate(f"() => {TODOS}.remove({milk!r})")
    wait_for(page, f"!{TODOS}.todos.some((one) => one.id === {milk!r})", "a todo deleted")
    page.context.set_offline(True)
    add(page, "Written with no network")
    wait_for(page, f"{TODOS}.todos.some((one) => one.title === 'Written with no network')", "a todo added offline")
    page.context.set_offline(False)
    page.evaluate("() => window.dispatchEvent(new Event('online'))")
    page.wait_for_timeout(4000)
    if "Written with no network" not in server.titles():
        wrong(f"a todo written offline never reached the server, which holds {server.titles()}")
    page.locator("[data-todos-open]").tap()
    wait_for(page, "document.querySelector('[data-todo-app=board]')", "the board")
    looked(page, "board")
    DRIVE.shot(page, "4-board")
    page.go_back()
    wait_for(page, "document.querySelector('[data-todo-app=list]')", "Back reaching the list")
    page.context.close()
    other = phone(browser, server, 360)
    signed_in(other)
    wait_for(other, f"{TODOS}.todos.some((one) => one.title === 'Written with no network')", "a second phone taking the todos")
    if "Buy milk" in titled(other):
        wrong("a deleted todo came back on a second phone")
    looked(other, "list at 360")
    other.context.close()
raise SystemExit(
    DRIVE.run(
        drive,
        "Orden Todo signs in, adds, ticks, undoes, opens and deletes a todo, hands a linked note to Orden Notes,"
        " works offline, shows the board and reaches a second phone, with no part of the workspace",
    )
)
