from datetime import datetime

from playwright.sync_api import Browser, Page
import harness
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
def open_after(opener, what: str) -> bool:
    if opener.get_attribute("aria-expanded") == "true":
        return True
    wrong(what)
    return False
def edits(page: Page, locale: str, scheme: str, says: str) -> None:
    add(page, "Send the slides")
    page.locator(f"{PANEL} [data-todo] .body", has_text="Send the slides").click()
    box = page.locator("[data-todo-editor] .date", has=page.locator("input[aria-label='Deadline']"))
    opener = box.locator("[aria-label='Choose a date']")
    opener.click()
    dialog = page.locator("[role=dialog][aria-label='Deadline']")
    time = dialog.locator("input[aria-label='Time']")
    time.wait_for(state="visible")
    page.wait_for_timeout(500)
    shot(page, f"picker-empty-{locale}-{scheme}")
    dialog.locator("[data-day='2026-12-08']").click()
    DRIVE.steady(page, f"day-picked-{locale}-{scheme}")
    if not open_after(opener, f"{locale}: picking a day closes the picker before a time can be set"):
        page.locator("[data-todo-editor] [aria-label='Close']").click()
        return
    time.fill("13:00")
    DRIVE.steady(page, f"time-typed-{locale}-{scheme}")
    dialog.get_by_role("button", name="Done", exact=True).click()
    dialog.wait_for(state="detached")
    if due(page, "Send the slides") != f"Tomorrow {says}":
        wrong(f"{locale}: the row says {due(page, 'Send the slides')!r}, not Tomorrow {says}")
    opener.click()
    time.wait_for(state="visible")
    page.wait_for_timeout(500)
    shot(page, f"picker-{locale}-{scheme}")
    dialog.locator("[data-day='2026-12-07']").click()
    if open_after(opener, f"{locale}: picking another day closes the picker"):
        time.press("Enter")
    dialog.wait_for(state="detached")
    if due(page, "Send the slides") != f"Today {says}":
        wrong(f"{locale}: another day lost the time: {due(page, 'Send the slides')!r}")
    field = box.locator("input[aria-label='Deadline']")
    clipped = field.evaluate("(one) => one.scrollWidth > one.clientWidth")
    if clipped:
        wrong(f"{locale}: the date and time do not fit their field: {field.input_value()!r}")
    for one in harness.dates_fit(page, "[data-todo-editor] .fields"):
        wrong(f"{locale}: {one}")
    page.locator("[data-todo-editor] [aria-label='Close']").click()
def starts(page: Page, locale: str, scheme: str, noon: str) -> None:
    page.locator(f"{PANEL} [data-todo] .body", has_text="Send the slides").click()
    box = page.locator("[data-todo-editor] .date", has=page.locator("input[aria-label='Start date']"))
    due_box = page.locator("[data-todo-editor] .date", has=page.locator("input[aria-label='Deadline']"))
    page.wait_for_timeout(500)
    apart = [one.evaluate("(one) => one.getBoundingClientRect().top - one.parentElement.getBoundingClientRect().top") for one in (box, due_box)]
    if apart[0] != apart[1]:
        wrong(f"{locale}: the hint pushes the start date lower than the deadline: {apart}")
    field = box.locator("input[aria-label='Start date']")
    field.fill("2026-12-01")
    field.press("Enter")
    field.press("Tab")
    told = box.locator("[role=alert]")
    if told.count() != 1 or told.inner_text() != "Choose today or later" or field.input_value():
        wrong(f"{locale}: a passed start typed is not refused in words: {field.input_value()!r}")
    page.wait_for_timeout(300)
    shot(page, f"start-refused-{locale}-{scheme}")
    opener = box.locator("[aria-label='Choose a date']")
    opener.click()
    dialog = page.locator("[role=dialog][aria-label='Start date']")
    page.wait_for_timeout(500)
    shot(page, f"start-picker-{locale}-{scheme}")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("Enter")
    at = page.evaluate("() => [document.activeElement.dataset.day, document.activeElement.getAttribute('aria-disabled')]")
    if at != ["2026-12-05", "true"] or not dialog.is_visible():
        wrong(f"{locale}: the keys do not stand on a passed day that says it is disabled: {at}")
    dialog.locator("[data-day='2026-12-07']").click()
    if open_after(opener, f"{locale}: picking a start day closes the picker before a time can be set"):
        time = dialog.locator("input[aria-label='Time']")
        time.fill("12:00")
        time.press("Enter")
    dialog.wait_for(state="detached")
    if told.count() or not field.input_value().endswith(noon):
        wrong(f"{locale}: today at {noon} is not taken as a start: {field.input_value()!r}")
    page.locator("[data-todo-editor] .orden-hint button").hover()
    page.wait_for_timeout(700)
    if page.locator(".orden-bubble").count() != 1:
        wrong(f"{locale}: the hint says its sentence {page.locator('.orden-bubble').count()} times")
    shot(page, f"start-hint-{locale}-{scheme}")
    field.fill("")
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
    for locale, scheme, says, noon in [("de-CH", "light", "13:00", "12:00"), ("en-US", "dark", "1:00 PM", "12:00 PM")]:
        page = opened(browser, locale, scheme)
        edits(page, locale, scheme, says)
        starts(page, locale, scheme, noon)
        passes(page, locale, scheme)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "a todo starts and is due at a time, shown as the region writes it, and no passed day can be picked as its start"))
