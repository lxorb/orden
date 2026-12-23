from playwright.sync_api import Page
from harness import Drive
from kit import DESK
from tabs_kit import WS, choose

DRIVE = Drive(__file__)
SAVED, AWAY, LATER = "https://example.com/saved", "https://example.org/away", "https://example.net/later"
MENU = "[role=menu] [role=menuitem]"
def stands(page: Page, path: str, address: str, saved: str, dot: bool, what: str) -> None:
    said = (
        f"async () => {{ const tab = {WS}.tabs.find((one) => one.path === '{path}'); const text = await {WS}.noteText('{path}');"
        f" return tab?.address === '{address}' && text.includes('URL={saved}')"
        f" && !!document.querySelector(`[data-tab=\"${{tab.id}}\"] .orden-unsaved`) === {str(dot).lower()} }}"
    )
    DRIVE.wait_for(page, said, f"{what}: the tab on {address}, the file on {saved}, {'a' if dot else 'no'} dot", 15)
def go(page: Page, url: str) -> None:
    field = page.locator(".webbar input.orden-field:visible").first
    field.fill(url)
    field.press("Enter")
def turn(page: Page, label: str, into: str) -> None:
    page.click('.webbar button[aria-label="More"]')
    page.locator(MENU, has_text=label).first.wait_for()
    rows = page.locator(MENU).count()
    choose(page, label)
    page.locator(MENU, has_text=into).first.wait_for()
    DRIVE.check(page.locator(MENU).count() == rows, f"{label} did not turn into {into} in its place")
    page.keyboard.press("Escape")
    page.locator(MENU).first.wait_for(state="detached")
@DRIVE.part(**DESK)
def a_locked_page_keeps_its_address(page: Page) -> None:
    page.evaluate("(url) => window.ordenApp.workspace.openPage(url, 'plain')", SAVED)
    page.locator(".webbar").wait_for()
    path = page.evaluate(f"async () => {WS}.save({WS}.active)")
    stands(page, path, SAVED, SAVED, False, "saved")
    turn(page, "Lock page", "Unlock page")
    go(page, AWAY)
    stands(page, path, AWAY, SAVED, True, "strayed while locked")
    go(page, SAVED)
    stands(page, path, SAVED, SAVED, False, "back on the locked page")
    go(page, AWAY)
    stands(page, path, AWAY, SAVED, True, "strayed again")
    turn(page, "Unlock page", "Lock page")
    stands(page, path, AWAY, AWAY, False, "unlocked")
    go(page, LATER)
    stands(page, path, LATER, LATER, False, "gone on while unlocked")
    turn(page, "Lock page", "Unlock page")
    go(page, AWAY)
    stands(page, path, AWAY, LATER, True, "locked again and strayed")
    page.evaluate(f"() => {WS}.close({WS}.activeTabId)")
    page.evaluate("() => { window.left = []; window.open = (url) => { window.left.push(String(url)); return null } }")
    page.evaluate(f"async (path) => {WS}.openEntry(path, {{ activate: true }})", path)
    DRIVE.wait_for(page, f"window.left[0] === '{LATER}'", "the page it was locked on, opened again")
raise SystemExit(DRIVE.play("a locked web page goes anywhere and keeps the page it was locked on"))
