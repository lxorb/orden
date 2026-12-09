import re
from typing import Any
from playwright.sync_api import Browser, Page, Route
from harness import Drive, lose

NEEDS = ("chromium",)
DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
PALETTE = "**/assets/Palette-*.js"
ENTRY = re.compile(r'(<script type="module"[^>]*src="[^"]+\.js)"')
PALETTE_OPEN = "() => !!document.querySelector('.palette[role=dialog]')"
OFFER = ".notices .reload button"
def offers(word: str) -> str:
    return f"() => document.querySelector('{OFFER}')?.textContent.trim() === '{word}'"
MARK = "() => { window.__beforeReload = true }"
SAME_PAGE = "() => window.__beforeReload === true"
LAUNCHED = "() => performance.getEntriesByName('orden: launch order finished').length > 0"
RELOADED = "() => document.querySelector('script[type=module][src]')?.getAttribute('src').includes('deploy=2')"
def press_for_palette(page: Page) -> bool:
    page.mouse.click(600, 400)
    page.keyboard.press("Control+O")
    try:
        page.wait_for_function(PALETTE_OPEN, timeout=4000, polling=50)
    except Exception:  # noqa: BLE001 - a timeout is the answer "it did not open"
        return False
    page.keyboard.press("Escape")
    page.wait_for_function(f"() => !({PALETTE_OPEN})()", timeout=4000, polling=50)
    return True
def same_build(browser: Browser) -> None:
    say("--- the same build: the network lost the piece ---")
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 820})
    asked = lose(page, PALETTE)
    DRIVE.open(page)
    page.evaluate(MARK)
    if not DRIVE.waited(page, LAUNCHED, "the end of the launch, parts loaded ahead and all"):
        return
    say(f"    the palette's chunk was asked for {asked.asked} time(s) and refused")
    if not asked.asked:
        wrong("the palette's chunk was never asked for, so nothing was lost")
    page.wait_for_timeout(1000)
    if page.locator(OFFER).count():
        wrong("a part nobody opened put up a notice")
    if press_for_palette(page):
        wrong("Ctrl+O opened a palette whose chunk never arrived")
    if not DRIVE.waited(page, offers("Retry"), "Retry once the palette is asked for"):
        return
    shot(page, "same-build-retry")
    page.click(OFFER)
    if not DRIVE.waited(page, offers("Reload"), "Reload after a Retry that failed"):
        return
    shot(page, "same-build-reload")
    if not page.evaluate(SAME_PAGE):
        wrong("the page reloaded by itself under the same build")
    asked.found()
    with page.expect_navigation():
        page.click(OFFER)
    DRIVE.ready(page)
    if press_for_palette(page):
        say("    after Reload, Ctrl+O opens the palette")
    else:
        wrong("the palette does not open after Reload")
    page.context.close()
def newer_build(browser: Browser) -> None:
    say("--- a newer build: the site moved on under the tab ---")
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 820})
    asked = lose(page, PALETTE)
    served = {"root": 0}
    def deployed(route: Route) -> None:
        served["root"] += 1
        response = route.fetch()
        body = response.text()
        if served["root"] > 1:
            body = ENTRY.sub(r'\1?deploy=2"', body, count=1)
        route.fulfill(response=response, body=body)
    page.context.route(re.compile(r"^[^?#]+://[^/]+/(\?.*)?$"), deployed)
    DRIVE.open(page)
    page.wait_for_function(LAUNCHED)
    page.mouse.click(600, 400)
    page.keyboard.press("Control+O")
    DRIVE.waited(page, offers("Reload"), "Reload for a palette the newer build no longer has")
    say(f"    the palette's chunk was asked for {asked.asked} time(s) and refused")
    shot(page, "newer-build-reload")
    asked.found()
    if not DRIVE.waited(page, RELOADED, "the page to reload by itself", patience=30):
        shot(page, "newer-build-stuck")
        return
    DRIVE.ready(page)
    entry: Any = page.evaluate(
        "() => document.querySelector('script[type=module][src]')?.getAttribute('src')"
    )
    say(f"    reloaded by itself, now running {entry}")
    if "deploy=2" not in str(entry):
        wrong("the reload did not pick up the newer build")
    if page.evaluate("() => !!document.querySelector('.notices .reload')"):
        wrong("Reload was offered for a newer build rather than done")
    if press_for_palette(page):
        say("    and Ctrl+O opens the palette")
        shot(page, "newer-build-reloaded")
    else:
        wrong("the palette does not open after the reload")
    page.context.close()
def drive(browser: Browser) -> None:
    same_build(browser)
    newer_build(browser)
raise SystemExit(DRIVE.run(drive, "a lost chunk comes back, by Reload or by itself"))
