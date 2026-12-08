from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
GRID = "[role=dialog][aria-label='Start date'] [role=grid]"
def opened(browser: Browser, locale: str, system: str | None = None) -> Page:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 860}, locale=locale)
    if system:
        page.add_init_script(f"window.__ORDEN_REGION__ = '{system}'")
    DRIVE.open(page)
    page.evaluate("() => window.ordenApp.workspace.showPanel('tasks')")
    field = page.locator("[data-todos-panel] [data-todos-add]")
    field.fill("Water the plants")
    field.press("Enter")
    page.locator("[data-todos-panel] [data-todo] .body", has_text="Water the plants").first.click()
    page.locator("[data-todos-panel] [data-todo-editor]").wait_for(state="visible")
    return page
def starts(page: Page, day: str, when: str) -> None:
    page.locator("[data-todo-editor] .date", has=page.locator("[aria-label='Start date']")).locator("[aria-label='Choose a date']").click()
    page.locator(GRID).wait_for(state="visible")
    read = page.locator(f"{GRID} th").first.get_attribute("abbr")
    if read != day:
        wrong(f"{when}: the week starts on {read}, not {day}")
    page.wait_for_timeout(300)
    shot(page, when.replace(" ", "-"))
    page.keyboard.press("Escape")
    page.locator(GRID).wait_for(state="detached")
def choose(page: Page, day: str) -> None:
    page.evaluate("() => { const { settings } = window.ordenApp; settings.section = 'general'; settings.open = true }")
    select = page.locator("[aria-haspopup=listbox][aria-label^='First day of the week']")
    select.wait_for(state="visible")
    select.scroll_into_view_if_needed()
    shot(page, f"setting before {day}".replace(" ", "-"))
    select.click()
    page.locator("[role=option]", has_text=day).click()
def drive(browser: Browser) -> None:
    for locale, system, day, when in [
        ("de-CH", None, "Monday", "a Swiss browser"),
        ("en-US", "de-CH", "Monday", "an American engine on a Swiss system"),
    ]:
        page = opened(browser, locale, system)
        starts(page, day, when)
        page.context.close()
    page = opened(browser, "en-US")
    starts(page, "Sunday", "an American browser")
    for day in ["Monday", "Saturday", "Sunday"]:
        choose(page, day)
        starts(page, day, f"{day} chosen")
    choose(page, "Monday")
    page.reload()
    DRIVE.ready(page)
    page.evaluate("() => window.ordenApp.workspace.showPanel('tasks')")
    page.locator("[data-todos-panel] [data-todo] .body").first.click()
    starts(page, "Monday", "Monday after a reload")
    page.context.close()
raise SystemExit(DRIVE.run(drive, "a week starts where the system starts it, or on the day chosen in Settings"))
