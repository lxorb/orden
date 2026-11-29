from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__, dev=True)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
SEED = """() => {
  const ws = window.ordenApp.workspace
  for (const name of ['North', 'South', 'East']) ws.openBlank(name, `# ${name}`)
}"""
WHERE = """(name) => {
  const window = [...document.querySelectorAll('.canvas .window')].find((one) => one.getAttribute('aria-label') === name)
  const closer = window?.nextElementSibling
  if (!window || !closer?.classList.contains('closer')) return null
  const w = window.getBoundingClientRect()
  const c = closer.getBoundingClientRect()
  return { right: w.right, top: w.top, x: c.x + c.width / 2, y: c.y + c.height / 2, outside: c.right > w.right && c.top < w.top }
}"""
SHOWN = """(name) => {
  const window = [...document.querySelectorAll('.canvas .window')].find((one) => one.getAttribute('aria-label') === name)
  const closer = window?.nextElementSibling
  if (!closer) return null
  const c = closer.getBoundingClientRect()
  return { opacity: Number(getComputedStyle(closer).opacity), hit: document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2)?.closest('.closer') === closer }
}"""
def open_overview(page: Page) -> None:
    page.evaluate("async () => { const { toggleTabOverview } = await import('/src/lib/workspace/src/api.ts'); toggleTabOverview() }")
    page.wait_for_selector(".canvas .window", timeout=8000)
    page.wait_for_timeout(1500)
def glide(page: Page, start: tuple[float, float], end: tuple[float, float]) -> None:
    page.mouse.move(*start)
    page.wait_for_timeout(300)
    for step in range(1, 13):
        page.mouse.move(start[0] + (end[0] - start[0]) * step / 12, start[1] + (end[1] - start[1]) * step / 12)
        page.wait_for_timeout(20)
    page.wait_for_timeout(400)
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1400, "height": 900})
    DRIVE.open(page)
    page.evaluate(SEED)
    page.wait_for_timeout(600)
    open_overview(page)
    for name, way, start in (
        ("North", "from outside, above and right of the corner", lambda at: (at["x"] + 40, at["y"] - 40)),
        ("South", "from outside, straight above the corner", lambda at: (at["x"], at["y"] - 60)),
        ("East", "from inside the window", lambda at: (at["x"] - 60, at["y"] + 60)),
    ):
        at = page.evaluate(WHERE, name)
        if not at:
            wrong(f"no window and cross for {name}")
            continue
        glide(page, start(at), (at["x"], at["y"]))
        seen = page.evaluate(SHOWN, name)
        say(f"{name} {way}: {seen}, cross half outside the window: {at['outside']}")
        if not seen or seen["opacity"] < 0.5 or not seen["hit"]:
            wrong(f"the cross of {name} did not show and take the pointer when reached {way}")
        shot(page, f"cross-{name.lower()}")
    before = page.evaluate("() => window.ordenApp.workspace.tabs.length")
    at = page.evaluate(WHERE, "North")
    if at:
        glide(page, (at["x"] + 40, at["y"] - 40), (at["x"], at["y"]))
        page.mouse.click(at["x"], at["y"])
        page.wait_for_timeout(800)
        after = page.evaluate("() => window.ordenApp.workspace.tabs.length")
        say(f"tabs {before} then {after} after a click on the cross reached from outside")
        if after != before - 1:
            wrong("a click on the cross reached from outside did not close its tab")
    page.mouse.move(5, 5)
    page.wait_for_timeout(400)
    left = page.evaluate(SHOWN, "South")
    say(f"with the pointer away: {left}")
    if left and left["opacity"] > 0.05:
        wrong("a cross stays shown with the pointer away from its window")
raise SystemExit(DRIVE.run(drive, "a window's cross shows from any side and takes the pointer"))
