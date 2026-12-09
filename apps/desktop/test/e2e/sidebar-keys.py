import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
OPEN = "(side) => window.ordenApp.workspace.openOn(side) !== null"
SYSTEMS = {
    "linux": (None, {"left": "Control+Shift+L", "right": "Control+Alt+B"}, ["Control+Meta+S", "Control+Meta+I"]),
    "mac": (MAC, {"left": "Control+Meta+S", "right": "Control+Meta+I"}, ["Meta+Shift+L", "Meta+Alt+B"]),
}
def is_open(page: Page, side: str) -> bool:
    return page.evaluate(OPEN, side)
def press(page: Page, key: str) -> None:
    page.evaluate("() => document.activeElement instanceof HTMLElement && document.activeElement.blur()")
    page.keyboard.press(key)
def flips(page: Page, system: str, side: str, key: str) -> None:
    for _round in range(2):
        was = is_open(page, side)
        press(page, key)
        try:
            wait_for(page, f"() => ({OPEN})({json.dumps(side)}) === {json.dumps(not was)}", f"{key} to toggle the {side} sidebar", 5)
        except SystemExit as gave_up:
            wrong(f"{system}: {gave_up}")
            return
        say(f"{system}: {key} {'opened' if not was else 'closed'} the {side} sidebar")
def still(page: Page, system: str, key: str) -> None:
    before = {side: is_open(page, side) for side in ("left", "right")}
    press(page, key)
    page.wait_for_timeout(500)
    after = {side: is_open(page, side) for side in ("left", "right")}
    if after != before:
        wrong(f"{system}: {key} still toggles a sidebar ({before} -> {after})")
def hinted(page: Page, system: str, side: str, key: str) -> None:
    toggle = page.locator(f'[data-side-toggle="{side}"]:visible').first
    if not toggle.count():
        say(f"{system}: no {side} toggle on show")
        return
    said = toggle.get_attribute("aria-keyshortcuts") or ""
    if said != key:
        wrong(f"{system}: the {side} toggle says {said!r}, not {key!r}")
def drive(browser: Browser) -> None:
    for system, (agent, keys, gone) in SYSTEMS.items():
        page = DRIVE.page(browser, viewport={"width": 1280, "height": 800}, **({"user_agent": agent} if agent else {}))
        DRIVE.open(page)
        wait_for(page, "window.ordenApp.workspace.spaces.length > 0", "a space")
        page.wait_for_timeout(500)
        for side, key in keys.items():
            flips(page, system, side, key)
            hinted(page, system, side, key)
        for key in gone:
            still(page, system, key)
        DRIVE.shot(page, system)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "the left and right sidebars open and close on their keys: Ctrl+Cmd+S and Ctrl+Cmd+I on a Mac, Ctrl+Shift+L and Ctrl+Alt+B elsewhere"))
