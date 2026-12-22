import json
import os
from typing import Any

os.environ["ORDEN_APP"] = "todo"
os.environ["TAURI_ENV_PLATFORM"] = "android"
import harness  # noqa: E402
from harness import Drive  # noqa: E402
from playwright.sync_api import Browser  # noqa: E402
OWN_MARK = json.loads((harness.APP / "src" / "lib" / "sign-in" / "src" / "tiles.json").read_text(encoding="utf-8"))["todo"]["path"]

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
def fits(page: Any, scope: str, where: str) -> None:
    for one in harness.dates_fit(page, scope):
        wrong(f"{where}: {one}")
def filled(page: Any, fields: str, where: str) -> None:
    for one in harness.fields_fill(page, fields):
        wrong(f"{where}: {one}")
def clear(page: Any, where: str) -> None:
    for end in (False, True):
        for one in harness.floats_clear(page, end):
            wrong(f"{where}: {one}")
def looked(page: Any, where: str) -> None:
    clear(page, where)
    nameless = page.evaluate(NAMELESS)
    if nameless:
        wrong(f"{where}: no name for TalkBack: {nameless}")
    wide = page.evaluate("() => [document.documentElement.scrollWidth, innerWidth]")
    if wide[0] > wide[1]:
        wrong(f"{where}: wider than the screen: {wide}")
    small = page.evaluate(SMALL)
    if small:
        wrong(f"{where}: under 48 by 48: {small}")
def signed_in(page: Any) -> None:
    wait_for(page, "window.ordenApp && document.querySelector('[data-sign-in] input[type=email]')", "the first screen")
    if page.locator("[data-sign-in]").get_attribute("aria-label") != "Orden Todo":
        wrong("the first screen does not say which app it is")
    drawn = page.locator("[data-sign-in] svg[data-app-mark=todo] path").evaluate_all("(all) => all.map((one) => one.getAttribute('d'))")
    if drawn != [OWN_MARK]:
        wrong(f"the first screen is not headed by the app's own icon: {drawn}")
    page.locator("[data-sign-in] input[type=email]").fill(USER["email"])
    page.keyboard.press("Enter")
    code = page.locator("[data-sign-in] .digits input").first
    code.wait_for(state="visible")
    code.focus()
    page.keyboard.type("246810")
    wait_for(page, "document.querySelector('[data-todo-app=list] [data-todos-phone]')", "the list after signing in")
    page.evaluate("async () => { window.ordenTodos = await window.ordenApp.todos() }")
    wait_for(page, "window.ordenApp.account.syncable", "the account settled, with no notes of this phone to wait for")
def titled(page: Any) -> list[str]:
    return page.evaluate(f"{TODOS}.todos.filter((one) => !one.done).map((one) => one.title).sort()")
def add(page: Any, words: str, refused: str = "") -> None:
    page.locator("[data-phone-add]").tap()
    wait_for(page, "document.activeElement?.matches('[data-todos-add]')", "the quick add field, focused")
    if refused:
        for one in harness.refused_todo(page, "[data-todos-add]"):
            wrong(f"{refused} quick add: {one}")
        DRIVE.shot(page, f"{refused}-refused")
        page.locator("[data-todos-add]").fill("")
    page.keyboard.type(words)
    page.keyboard.press("Enter")
    wait_for(page, "!document.querySelector('[data-todos-quick-sheet]')", "quick add closing once the todo is added")
BRIDGE = """
(share) => {
  const held = { shared: share, word: 'the frame', done: 0 }
  window.__android = held
  window.__ORDEN_SYSTEM__ = {
    insets: () => '{"top":24,"right":0,"bottom":24,"left":0}',
    askForTheFrame: () => window.__ordenFrame?.(held.word),
    bars: () => undefined,
    handed: () => '{}',
    shared: (said) => (said === held.word ? held.shared : ''),
    sharedBytes: () => '',
    sharedDone: () => {
      held.shared = ''
      held.done++
    },
  }
}
"""
SHARED = {"action": "android.intent.action.SEND", "subject": "Huts in the Alps", "items": [{"text": "https://huts.example/list"}]}
def phone(browser: Browser, server: Server, wide: int, dark: bool = False, share: bool = False, tall: int = 844) -> Any:
    context = DRIVE.context(
        browser,
        viewport={"width": wide, "height": tall},
        color_scheme="dark" if dark else "light",
        user_agent=PHONE_AGENT,
        has_touch=True,
        is_mobile=True,
        reduced_motion="reduce",
    )
    context.add_init_script(PHONE)
    context.route("https://orden.so/**", server.answer)
    if share:
        context.add_init_script(f"({BRIDGE})({json.dumps(json.dumps(SHARED))})")
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    page.on("requestfailed", lambda request: "/assets/" in request.url and wrong(f"not loaded: {request.url}"))
    page.goto(f"{DRIVE.origin}/", wait_until="domcontentloaded")
    return page
def shares(browser: Browser, server: Server, wide: int, dark: bool, tag: str) -> None:
    look = phone(browser, server, wide, dark, share=True)
    signed_in(look)
    wait_for(look, "document.querySelector('[data-share-sheet]')", "a share to open the share sheet")
    wait_for(look, "document.querySelectorAll('[data-share-place]').length > 1", "the labels in the sheet")
    look.wait_for_timeout(500)
    shots(look, f"{tag}-9-share")
    looked(look, f"the share sheet {tag}")
    if look.evaluate("() => document.activeElement?.matches('input')"):
        wrong(f"{tag}: the share sheet opens with its title focused, so the keyboard covers it")
    if tag != "iphone-light":
        look.locator("[data-share-cancel]").tap()
        wait_for(look, "window.__android.done === 1", "Cancel to let the share go")
        look.context.close()
        return
    label = look.locator("[data-share-place]").nth(1).get_attribute("data-share-place")
    look.locator("[data-share-place]").nth(1).tap()
    look.locator("[data-share-save]").tap()
    wait_for(look, "document.querySelector('[data-share-told]')", "a toast saying the todo was added")
    made = look.evaluate("() => window.ordenTodos.todos.find((one) => one.title.startsWith('Huts in the Alps'))")
    if not made or made["labels"] != [label]:
        wrong(f"the share did not become a todo with the label {label}: {made}")
    look.locator("[data-share-told] button").tap()
    wait_for(look, "document.querySelector('[data-todo-page] [data-todo-editor]')", "Open on the toast to open the todo")
    look.context.close()
def back(page: Any, what: str, until: str) -> None:
    page.go_back()
    wait_for(page, until, what)
def view(page: Any, which: str) -> None:
    page.locator(f"[data-todos-view={which}]").tap()
    wait_for(page, f"document.querySelector('[data-todos-phone={which}]')", f"the {which} view")
def shots(page: Any, name: str) -> None:
    page.wait_for_timeout(400)
    DRIVE.shot(page, name)
def seeded(page: Any) -> None:
    page.evaluate(
        f"""async () => {{
        const day = (ahead) => {{ const at = new Date(); at.setDate(at.getDate() + ahead);
          return `${{at.getFullYear()}}-${{String(at.getMonth() + 1).padStart(2, '0')}}-${{String(at.getDate()).padStart(2, '0')}}` }}
        const rows = [
          {{ title: 'Send the rent', deadline: day(-1), priority: 3 }},
          {{ title: 'Call the dentist', deadline: day(0), priority: 2, labels: ['health'] }},
          {{ title: 'Buy milk and bread', start: day(0), labels: ['errands'] }},
          {{ title: 'Read chapter 4', deadline: day(0), labels: ['uni'], description: 'See [[Reading list]]' }},
          {{ title: 'Book the train to Basel', deadline: day(2), labels: ['travel'] }},
          {{ title: 'Water the plants', start: day(3), repeat: 'every week' }},
          {{ title: 'Renew the passport', deadline: day(20), priority: 1 }},
          {{ title: 'Sort the photos' }},
        ]
        for (const one of rows) await {TODOS}.add(one)
      }}"""
    )
def timed(page: Any, where: str, tag: str) -> None:
    page.locator("[data-todo-page] .date", has=page.locator("input[aria-label='Deadline']")).locator("[aria-label='Choose a date']").tap()
    sheet = page.locator("[role=dialog][aria-label='Deadline']")
    time = sheet.locator("button.clock")
    time.wait_for(state="visible")
    shots(page, f"{tag}-4b-picker")
    time.tap()
    page.locator("[data-clock-sheet]").wait_for(state="visible")
    page.locator("[data-clock-sheet] [aria-label=Hour] [role=option]").nth(13).evaluate("(one) => one.click()")
    page.wait_for_timeout(500)
    shots(page, f"{tag}-4c-clock")
    page.locator("[data-clock-done]").tap()
    wait_for(page, f"{TODOS}.todos.some((one) => one.title === 'Call the dentist' && one.deadlineTime === '13:00')", f"{where}: the time picked on the wheels")
    if not sheet.is_visible():
        wrong(f"{where}: picking a time closed the calendar under it")
    shots(page, f"{tag}-4d-timed")
    back(page, "Back closing the calendar, not the page", "!document.querySelector('[role=dialog][aria-label=Deadline]') && document.querySelector('[data-todo-page]')")
    cut = page.evaluate("() => [...document.querySelectorAll('[data-todo-page] .date input')].filter((one) => one.scrollWidth > one.clientWidth + 1).length")
    if cut:
        wrong(f"{where}: a date and time in the todo page is cut short")
    fits(page, "[data-todo-page] .fields", f"a timed todo {where}")
    looked(page, f"a timed todo {where}")
    page.evaluate(f"() => {TODOS}.update({TODOS}.todos.find((one) => one.title === 'Call the dentist').id, {{ deadlineTime: null }})")
def starting(page: Any, where: str, tag: str) -> None:
    hint = page.locator("[data-todo-page] .orden-hint button")
    rows = page.evaluate("() => [...document.querySelectorAll('[data-todo-page] .field > .name')].map((one) => one.getBoundingClientRect().height)")
    if len(set(rows)) != 1:
        wrong(f"{where}: the hint makes the row of its name taller than the others: {rows}")
    box = hint.bounding_box()
    under = hint.evaluate("""(hint) => {
      const box = hint.getBoundingClientRect()
      return [...document.querySelectorAll('[data-todo-page] :is(button, input, textarea)')].filter((one) => {
        const other = one.getBoundingClientRect()
        return one !== hint && Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1
          && Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1
      }).map((one) => one.getAttribute('aria-label'))
    }""")
    if under or min(box["width"], box["height"]) < 47.5:
        wrong(f"{where}: the hint is {box['width']} by {box['height']} and lies on {under}")
    page.touchscreen.tap(box["x"] + box["width"] / 2 + 20, box["y"] + box["height"] / 2)
    bubble = page.locator(".orden-bubble")
    bubble.wait_for(state="visible")
    shots(page, f"{tag}-4e-hint")
    hint.tap()
    bubble.wait_for(state="detached")
    page.locator("[data-todo-page] .date", has=page.locator("input[aria-label='Start date']")).locator("[aria-label='Choose a date']").tap()
    sheet = page.locator("[role=dialog][aria-label='Start date']")
    sheet.wait_for(state="visible")
    shots(page, f"{tag}-4f-start")
    sheet.locator("[aria-label='Previous month']").tap()
    sheet.locator("[data-day]").nth(10).tap(force=True)
    if not sheet.is_visible():
        wrong(f"{where}: a passed day is taken as a start")
    back(page, "Back closing the start calendar", "!document.querySelector('[role=dialog]') && document.querySelector('[data-todo-page]')")
def drive(browser: Browser) -> None:
    server = Server()
    page = phone(browser, server, 390)
    signed_in(page)
    carried = page.evaluate("() => ['workspace', 'terminals', 'chats', 'search', 'time'].filter((one) => one in window.ordenApp)")
    if carried:
        wrong(f"this is not the Orden Todo build: it carries {carried}")
    wait_for(page, "document.querySelector('[data-todos-empty]')", "the empty list")
    looked(page, "empty list")
    shots(page, "1-empty")
    add(page, "Buy milk", refused="phone")
    wait_for(page, f"{TODOS}.todos.some((one) => one.title === 'Buy milk' && one.start)", "a todo added on Today, starting today")
    add(page, "Call the dentist tomorrow")
    wait_for(page, f"{TODOS}.todos.some((one) => one.title === 'Call the dentist' && one.start)", "a todo with a day read from its words")
    if page.evaluate("document.querySelector('[data-todos-view=today] .count').textContent") != "1":
        wrong("Today does not count the one todo due today")
    view(page, "upcoming")
    wait_for(page, "[...document.querySelectorAll('[data-todos-phone=upcoming] h2')].some((one) => one.textContent.includes('Tomorrow'))", "Upcoming grouped under Tomorrow")
    back(page, "Back from Upcoming", "document.querySelector('[data-todos-phone=today]')")
    looked(page, "list")
    milk = page.evaluate(f"{TODOS}.todos.find((one) => one.title === 'Buy milk').id")
    page.locator(f'[data-todo="{milk}"] input[aria-label="Done"]').tap()
    wait_for(page, f"{TODOS}.todo({milk!r}).done", "a todo ticked")
    page.locator("[data-own-undo] button").tap()
    wait_for(page, f"!{TODOS}.todo({milk!r}).done", "Undo unticking it")
    page.locator(f'[data-todo="{milk}"] .body').tap()
    wait_for(page, "document.querySelector('[data-todo-page] [data-todo-editor]')", "the todo page")
    looked(page, "todo page")
    back(page, "Back closing the todo page", "!document.querySelector('[data-todo-page]')")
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
    page.locator("[data-todos-sorting]").tap()
    wait_for(page, "document.querySelector('[data-todo-sorting-page]')", "the sort and filter page")
    page.locator("[data-todo-sort=priority]").tap()
    wait_for(page, "document.querySelector('[data-todo-sort=priority]')?.getAttribute('aria-checked') === 'true'", "the list sorted by priority")
    page.locator("[data-todo-sort=deadline]").tap()
    dentist = "[...document.querySelectorAll('[data-todos-phone=today] [data-todo] .title')].some((one) => one.textContent === 'Call the dentist')"
    if page.evaluate(dentist):
        wrong("Today shows a todo that starts tomorrow")
    page.locator("[data-todo-sorting-page] [aria-label='Choose a date']").tap()
    page.locator(f"[role=dialog][aria-label='Travel in time'] [data-day='{harness.day(1)}']").tap()
    wait_for(page, "!document.querySelector('[role=dialog][aria-label=\"Travel in time\"]')", "the calendar closing on the day picked")
    looked(page, "the sort page with a day travelled to")
    shots(page, "2-travel-sort")
    back(page, "Back closing the sort page", "!document.querySelector('[data-todo-sorting-page]')")
    wait_for(page, dentist, "Travel in time showing tomorrow's todo under Today")
    looked(page, "list travelled to tomorrow")
    shots(page, "2-travel-list")
    page.locator("[data-todos-back-to-today]").tap()
    wait_for(page, f"!({dentist}) && !document.querySelector('[data-todos-travel]')", "Back to today")
    page.locator("[data-tab=board]").tap()
    wait_for(page, "document.querySelector('[data-todo-app=board]')", "the board")
    page.locator("[data-todos-sorting]").tap()
    page.locator("[data-todo-sorting-page] [aria-label='Choose a date']").tap()
    page.locator(f"[role=dialog][aria-label='Travel in time'] [data-day='{harness.day(1)}']").tap()
    back(page, "Back closing the board view page", "!document.querySelector('[data-todo-sorting-page]')")
    wait_for(page, "document.querySelector('[data-todo-app=board] [data-todos-travel]')", "the day travelled to over the board")
    looked(page, "board travelled to tomorrow")
    shots(page, "2-travel-board")
    back(page, "Back reaching the list, which is at today", "document.querySelector('[data-todo-app=list]') && !document.querySelector('[data-todos-travel]')")
    page.locator("[data-phone-you]").tap()
    wait_for(page, "document.querySelector('[data-todo-settings]')", "Settings")
    looked(page, "settings")
    for day in ["Monday", "Sunday"]:
        page.locator("[data-todo-settings] .orden-row", has_text="First day of the week").tap()
        page.locator("[role=menuitemcheckbox], [role=menuitemradio], [role=menuitem]").filter(has_text=day).first.tap()
        wait_for(page, f"[...document.querySelectorAll('[data-todo-settings] .orden-row')].some((one) => one.textContent.includes('First day of the week') && one.textContent.includes('{day}'))", f"{day} as the first day of the week")
    back(page, "Back closing Settings", "!document.querySelector('[data-todo-settings]')")
    for one in page.evaluate(f"{TODOS}.todos.map((one) => one.id)"):
        page.evaluate(f"() => {TODOS}.remove({one!r})")
    seeded(page)
    wait_for(page, f"{TODOS}.todos.length === 8", "the seeded todos")
    for _ in range(20):
        if len(server.titles()) == 8:
            break
        page.wait_for_timeout(500)
    page.context.close()
    for wide, name in ((390, "iphone"), (360, "android")):
        for dark in (False, True):
            look = phone(browser, server, wide, dark)
            signed_in(look)
            wait_for(look, f"{TODOS}.todos.length >= 8", "the seeded todos on another phone")
            if "Buy milk" in titled(look):
                wrong("a deleted todo came back on another phone")
            where = f"{name} {'dark' if dark else 'light'}"
            tag = f"{name}-{'dark' if dark else 'light'}"
            shots(look, f"{tag}-2-today")
            looked(look, f"today {where}")
            view(look, "upcoming")
            shots(look, f"{tag}-3-upcoming")
            looked(look, f"upcoming {where}")
            view(look, "today")
            look.locator(".body", has_text="Call the dentist").tap()
            wait_for(look, "document.querySelector('[data-todo-page] [data-todo-editor]')", "the todo page")
            clipped = look.evaluate("() => [...document.querySelectorAll('[data-todo-page] .date input, [data-todo-page] .date .value')].filter((one) => one.scrollWidth > one.clientWidth + 1).length")
            if clipped:
                wrong(f"{where}: a date in the todo page is cut short")
            fits(look, "[data-todo-page] .fields", f"the todo page {where}")
            filled(look, "[data-todo-page] .adding input", f"the todo page {where}")
            shots(look, f"{tag}-4-page")
            timed(look, where, tag)
            starting(look, where, tag)
            back(look, "the todo page closed", "!document.querySelector('[data-todo-page]')")
            look.locator("[data-phone-add]").tap()
            wait_for(look, "document.querySelector('[data-todos-quick-sheet]')", "quick add")
            look.keyboard.type("Pay the bill friday #home !high")
            filled(look, "[data-todos-quick-sheet] input", f"quick add {where}")
            shots(look, f"{tag}-5-add")
            look.keyboard.press("Escape")
            look.locator("[data-todos-sorting]").tap()
            wait_for(look, "document.querySelector('[data-todo-sorting-page]')", "the sort and filter page")
            shots(look, f"{tag}-6-sort")
            back(look, "the sort and filter page closed", "!document.querySelector('[data-todo-sorting-page]')")
            look.locator("[data-phone-you]").tap()
            wait_for(look, "document.querySelector('[data-todo-settings]')", "Settings")
            shots(look, f"{tag}-7-settings")
            back(look, "Settings closed", "!document.querySelector('[data-todo-settings]')")
            look.locator("[data-tab=board]").tap()
            wait_for(look, "document.querySelector('[data-todo-app=board]')", "the board")
            shots(look, f"{tag}-8-board")
            clear(look, f"board {where}")
            look.context.close()
            shares(browser, server, wide, dark, tag)
    for wide, tall, dark in ((800, 844, False), (800, 844, True), (1024, 844, False), (800, 1280, False), (1280, 800, True), (844, 390, False)):
        where = f"tablet {wide}x{tall} {'dark' if dark else 'light'}"
        tablet = phone(browser, server, wide, dark, tall=tall)
        signed_in(tablet)
        wait_for(tablet, f"{TODOS}.todos.length >= 8", "the seeded todos on a tablet")
        tablet.locator(".body", has_text="Call the dentist").tap()
        wait_for(tablet, "document.querySelector('[data-todos-side] [data-todo-editor]')", "the todo beside the list on a tablet")
        if tablet.evaluate("!!document.querySelector('[data-track-sheet]')"):
            wrong("a tablet opens the todo in a sheet, not beside the list")
        fits(tablet, "[data-todos-side] .fields", where)
        tablet.evaluate(f"() => {TODOS}.update({TODOS}.todos.find((one) => one.title === 'Call the dentist').id, {{ deadlineTime: '12:30' }})")
        wait_for(tablet, "document.querySelector('[data-todos-side] input[aria-label=Deadline]').value.includes(':')", f"{where}: the deadline with its time")
        fits(tablet, "[data-todos-side] .fields", f"a timed todo {where}")
        shots(tablet, f"tablet-{wide}x{tall}-{'dark' if dark else 'light'}-1-beside")
        looked(tablet, where)
        tablet.evaluate(f"() => {TODOS}.update({TODOS}.todos.find((one) => one.title === 'Call the dentist').id, {{ deadlineTime: null }})")
        tablet.context.close()
raise SystemExit(
    DRIVE.run(
        drive,
        "Orden Todo signs in, adds from the quick add sheet, ticks, undoes, opens and deletes a todo, hands a linked"
        " note to Orden Notes, works offline, sorts, shows the board and Settings, goes back a layer at a time,"
        " shows the todo beside the list on a tablet and reaches other phones, with no part of the workspace",
    )
)
