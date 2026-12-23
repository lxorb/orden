from playwright.sync_api import Browser
from harness import Drive
from tabs_kit import WS

ALONE = True
DRIVE = Drive(__file__)
TABS, LONGEST = 250, 1500
WATCH = """
window.__long = []
new PerformanceObserver((list) => { for (const one of list.getEntries()) window.__long.push(Math.round(one.duration)) }).observe({ type: 'longtask' })
"""
QUIET = "() => new Promise((go) => { let last = 0; const look = () => requestIdleCallback(() => ++last === 20 ? go() : setTimeout(look, 50)); look() })"
UP = "document.documentElement.hasAttribute('data-overview')"
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1400, "height": 850})
    page.add_init_script(WATCH)
    DRIVE.open(page)
    page.evaluate(
        f"(count) => {{ for (let at = 0; at < count; at++) {WS}.openBlank('T' + at, '# T' + at + '\\n\\nwords') }}", TABS
    )
    DRIVE.wait_for(page, f"{WS}.tabs.length >= {TABS}", "every tab")
    page.evaluate(f"() => {{ {WS}.split('row'); {WS}.split('column') }}")
    for turn in ("first", "second"):
        page.evaluate(QUIET)
        page.evaluate("() => { window.__long = [] }")
        page.keyboard.press("Alt")
        page.keyboard.press("Alt")
        DRIVE.wait_for(page, UP, "the overview")
        page.evaluate(QUIET)
        longest = page.evaluate("() => Math.max(0, ...window.__long)")
        DRIVE.say(f"the {turn} time, the longest task was {longest} ms")
        DRIVE.check(longest <= LONGEST, f"with {TABS} tabs the overview held the window for {longest} ms")
        page.keyboard.press("Escape")
        DRIVE.wait_for(page, f"!{UP}", "the overview to close")
raise SystemExit(DRIVE.run(drive, f"the overview of {TABS} tabs never holds the window long"))
