import time
from playwright.sync_api import Browser
from harness import Drive, tab_press

DRIVE = Drive(__file__)
say, wrong = DRIVE.say, DRIVE.wrong
NAMES = ("Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliett", "Kilo", "Lima", "Mike", "November")
FIRST = "document.querySelector('[data-strip] .pick[data-tab]')"
SEEN = f"""(() => {{
  const one = {FIRST}, strip = one.closest('[data-strip]')
  const r = one.getBoundingClientRect(), s = strip.getBoundingClientRect()
  return r.right > s.left && r.left < s.right
}})()"""
ACTIVE = "document.querySelector('[data-strip] .tab.active .pick')?.dataset.tab"
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 640, "height": 600})
    DRIVE.open(page)
    DRIVE.seed(page, *(f"# {name}\n\nWords.\n" for name in NAMES))
    for name in NAMES:
        DRIVE.open_note(page, name)
    page.wait_for_timeout(800)
    first = page.evaluate(f"{FIRST}.dataset.tab")
    if page.evaluate(SEEN):
        wrong("the strip does not overflow, so its first tab is not scrolled out of sight")
    page.mouse.click(*tab_press.tab_at(page.evaluate, tab_press.pick(first), "Alpha"))
    page.wait_for_timeout(400)
    if page.evaluate(ACTIVE) != first:
        wrong("a press on a tab scrolled out of the strip did not choose it")
    else:
        say("a tab scrolled out of the strip is scrolled into sight, then pressed and chosen")
    DRIVE.open_note(page, NAMES[-1])
    page.wait_for_timeout(400)
    page.evaluate("Element.prototype.scrollIntoView = () => {}")
    started = time.monotonic()
    try:
        tab_press.tab_at(page.evaluate, tab_press.pick(first), "Alpha", seconds=1)
        wrong("a tab that cannot be scrolled into sight was pressed anyway")
    except tab_press.Unpressable as error:
        took = time.monotonic() - started
        say(f"a tab out of sight fails in {took:.1f} s: {error}")
        if took > 3 or "cannot be pressed" not in str(error):
            wrong(f"a tab out of sight did not fail fast and plainly: {took:.1f} s, {error}")
raise SystemExit(DRIVE.run(drive, "a tab is pressed only where it can be seen, and a tab that cannot be is a plain failure"))
