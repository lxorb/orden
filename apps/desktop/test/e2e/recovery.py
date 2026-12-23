import re
from playwright.sync_api import Page, Route
from harness import Drive, lose
from kit import DESK

DRIVE = Drive(__file__)
PALETTE = "**/assets/Palette-*.js"
ENTRY = re.compile(r'(<script type="module"[^>]*src="[^"]+\.js)"')
ROOT = re.compile(r"^[^?#]+://[^/]+/(\?.*)?$")
OFFER = ".notices .reload button"
LAUNCHED = "performance.getEntriesByName('orden: launch order finished').length > 0"
NEWER = "document.querySelector('script[type=module][src]')?.getAttribute('src').includes('deploy=2')"
def palette(page: Page) -> None:
    page.mouse.click(600, 400)
    page.keyboard.press("Control+o")
def opens(page: Page) -> None:
    DRIVE.ready(page)
    palette(page)
    page.locator(".palette[role=dialog]").wait_for()
def offered(page: Page, word: str) -> None:
    page.locator(OFFER, has_text=word).wait_for()
@DRIVE.part(bare=True)
def a_piece_the_network_lost(browser) -> None:
    page = DRIVE.page(browser, **DESK)
    asked = lose(page, PALETTE)
    DRIVE.open(page)
    page.evaluate("() => { window.__same = true }")
    DRIVE.wait_for(page, LAUNCHED, "the end of the launch")
    DRIVE.check(asked.asked > 0, "the palette was never asked for, so nothing was lost")
    DRIVE.check(page.locator(OFFER).count() == 0, "a piece nobody asked for put up a notice")
    palette(page)
    offered(page, "Retry")
    page.click(OFFER)
    offered(page, "Reload")
    DRIVE.check(page.evaluate("() => window.__same === true"), "the page reloaded by itself under the same build")
    asked.found()
    with page.expect_navigation():
        page.click(OFFER)
    opens(page)
@DRIVE.part(bare=True)
def a_newer_build(browser) -> None:
    page = DRIVE.page(browser, **DESK)
    asked = lose(page, PALETTE)
    served = []
    def deployed(route: Route) -> None:
        answer = route.fetch()
        served.append(answer.url)
        body = answer.text()
        route.fulfill(response=answer, body=ENTRY.sub(r'\1?deploy=2"', body, count=1) if len(served) > 1 else body)
    page.context.route(ROOT, deployed)
    DRIVE.open(page)
    DRIVE.wait_for(page, LAUNCHED, "the end of the launch")
    palette(page)
    offered(page, "Reload")
    asked.found()
    DRIVE.wait_for(page, NEWER, "the page to take the newer build by itself")
    opens(page)
raise SystemExit(DRIVE.play("a lost piece of the app comes back"))
