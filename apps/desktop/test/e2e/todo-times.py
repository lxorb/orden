from datetime import datetime

from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
PANEL = "[data-todos-panel]"
NOON = datetime(2026, 12, 7, 12, 58, 30)
def opened(browser: Browser, locale: str, scheme: str) -> Page:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 900}, locale=locale, color_scheme=scheme)
    DRIVE.open(page)
    page.clock.install(time=NOON)
    page.evaluate("() => window.ordenApp.workspace.showPanel('tasks')")
    return page
def add(page: Page, words: str) -> None:
    field = page.locator(f"{PANEL} [data-todos-add]")
    field.fill(words)
    field.press("Enter")
def titles(page: Page) -> list[str]:
    return page.locator(f"{PANEL} [data-todo] .title").all_inner_texts()
def due(page: Page, title: str) -> str:
    row = page.locator(f"{PANEL} [data-todo]", has=page.locator(".title", has_text=title))
    return " ".join(row.locator(".deadline").inner_text().split())
def edits(page: Page, locale: str, scheme: str, says: str) -> None:
    add(page, "Send the slides")
    page.locator(f"{PANEL} [data-todo] .body", has_text="Send the slides").click()
    box = page.locator("[data-todo-editor] .date", has=page.locator("input[aria-label='Deadline']"))
    box.locator("[aria-label='Choose a date']").click()
    dialog = page.locator("[role=dialog][aria-label='Deadline']")
    time = dialog.locator("input[aria-label='Time']")
    time.wait_for(state="visible")
    page.wait_for_timeout(500)
    shot(page, f"picker-empty-{locale}-{scheme}")
    time.fill("13:00")
    time.press("Enter")
    dialog.wait_for(state="detached")
    if due(page, "Send the slides") != f"Today {says}":
        wrong(f"{locale}: the row says {due(page, 'Send the slides')!r}, not Today {says}")
    box.locator("[aria-label='Choose a date']").click()
    time.wait_for(state="visible")
    page.wait_for_timeout(500)
    shot(page, f"picker-{locale}-{scheme}")
    dialog.locator("[data-day='2026-12-08']").click()
    dialog.wait_for(state="detached")
    if due(page, "Send the slides") != f"Tomorrow {says}":
        wrong(f"{locale}: another day lost the time: {due(page, 'Send the slides')!r}")
    field = box.locator("input[aria-label='Deadline']")
    clipped = field.evaluate("(one) => one.scrollWidth > one.clientWidth")
    if clipped:
        wrong(f"{locale}: the date and time do not fit their field: {field.input_value()!r}")
    field.fill("2026-12-07 13:00")
    field.press("Enter")
    page.locator("[data-todo-editor] [aria-label='Close']").click()
def passes(page: Page, locale: str, scheme: str) -> None:
    add(page, "Join the call today at 12:59")
    add(page, "Water the plants by today")
    page.locator(f"{PANEL} [data-todo] .title", has_text="Water the plants").wait_for(state="visible")
    if titles(page) != ["Send the slides", "Water the plants"]:
        wrong(f"a deadline with a time does not come first on its day: {titles(page)}")
    page.clock.run_for(60_000)
    if "Join the call" not in titles(page):
        wrong(f"a todo did not come into the list at its start time: {titles(page)}")
    late = page.locator(f"{PANEL} .deadline.late")
    if late.count():
        wrong("a deadline is overdue before its time")
    page.clock.run_for(120_000)
    if late.count() != 1 or "Today" not in late.inner_text():
        wrong(f"{late.count()} deadlines are overdue once the time is past, not 1")
    page.wait_for_timeout(500)
    shot(page, f"list-{locale}-{scheme}")
def drive(browser: Browser) -> None:
    for locale, scheme, says in [("de-CH", "light", "13:00"), ("en-US", "dark", "1:00 PM")]:
        page = opened(browser, locale, scheme)
        edits(page, locale, scheme, says)
        passes(page, locale, scheme)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "a todo starts and is due at a time, shown as the region writes it"))
