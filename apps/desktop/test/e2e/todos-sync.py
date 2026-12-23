from typing import Any
import harness
import kit
from harness import Drive, day

DRIVE = Drive(__file__, served=False)
WORKER = harness.Worker(DRIVE)
check, wait_for = DRIVE.check, DRIVE.wait_for
PANEL = "[data-todos-panel]"
MADE = "async () => (await window.ordenApp.tasks()).todos.todos"
EXCHANGE = "() => window.ordenApp.tasks().then(({ todos }) => todos.exchange())"
def listed(page: Any) -> Any:
    page.evaluate("() => window.ordenApp.workspace.panel === 'tasks' || window.ordenApp.workspace.showPanel('tasks')")
    page.locator(f"{PANEL} [data-todos-add]").wait_for()
    return page
def add(page: Any, words: str) -> None:
    page.locator(f"{PANEL} [data-todos-add]").fill(words)
    page.locator(f"{PANEL} [data-todos-add]").press("Enter")
    wait_for(page, f"document.querySelector('{PANEL} [data-todos-add]').value === ''", f"{words} added")
def comes(page: Any, holds: str, what: str) -> None:
    held = f"async () => {{ const {{ todos }} = await window.ordenApp.tasks(); await todos.exchange(); return ({holds})(todos.todos) }}"
    DRIVE.waited(page, held, what)
def two_devices(browser: Any, email: str) -> tuple[Any, Any]:
    token = WORKER.account(email)
    user = WORKER.request("/v1/me", token)["user"]["id"]
    pages = [WORKER.page(browser, one, **kit.DESK) for one in (token, WORKER.session(user))]
    return listed(pages[0]), listed(pages[1])
@DRIVE.part(bare=True)
def todos_made_before_the_account_go_into_it(browser: Any) -> None:
    desk = listed(WORKER.page(browser, **kit.DESK))
    add(desk, "Call the bank #admin")
    add(desk, "Read a book")
    token = WORKER.account("todos@example.com")
    desk.evaluate("(token) => localStorage.setItem('orden:session', token)", token)
    desk.reload(wait_until="domcontentloaded")
    DRIVE.ready(desk)
    wait_for(desk, "window.ordenApp.account.signedIn", "the account")
    listed(desk).locator(f"{PANEL} [data-todo]", has_text="Read a book").wait_for()
    other = listed(WORKER.page(browser, WORKER.session(WORKER.request("/v1/me", token)["user"]["id"]), **kit.DESK))
    comes(other, "(all) => all.some((one) => one.title === 'Call the bank' && one.labels[0] === 'admin') && all.length === 2",
          "a second device with both todos and the label")
    add(other, "From the other")
    comes(desk, "(all) => all.some((one) => one.title === 'From the other')", "a todo made on the second device")
    other.locator(f"{PANEL} [data-todo] .body", has_text="Read a book").click()
    other.locator(f"{PANEL} [data-todo-editor] button", has_text="Delete todo").click()
    comes(desk, "(all) => !all.some((one) => one.title === 'Read a book')", "a todo deleted there gone here")
@DRIVE.part(bare=True)
def one_week_ticked_on_two_offline_devices_moves_on_once(browser: Any) -> None:
    one, other = two_devices(browser, "two-devices@example.com")
    one.evaluate("(start) => window.ordenApp.tasks().then(({ todos }) => todos.add({ title: 'Pay rent', start, repeat: 'every week' }))", day(-1))
    for page in (one, other):
        comes(page, "(all) => all.length === 1", "the repeating todo on both devices")
        DRIVE.preload(page, harness.WORKER_DIST)
        page.context.set_offline(True)
    for page in (one, other):
        page.locator(f"{PANEL} [data-todo]", has_text="Pay rent").locator(".tick").click()
        wait_for(page, f"async () => (await ({MADE})()).some((one) => one.start === '{day(6)}')", "the todo a week on, offline")
    for page in (one, other):
        page.context.set_offline(False)
    for _ in range(3):
        for page in (one, other):
            page.evaluate(EXCHANGE)
    for page in (one, other):
        comes(page, "(all) => all.filter((one) => one.done).length <= 1 && all.filter((one) => !one.done).length === 1",
              "the week done once and one todo still to come")
        held = page.evaluate(MADE)
        check([one["start"] for one in held if not one["done"]] == [day(6)], f"the todo did not move on by one week: {held}")
raise SystemExit(DRIVE.play("todos follow the account, and one week ticked twice offline is done once", start=WORKER.start))
