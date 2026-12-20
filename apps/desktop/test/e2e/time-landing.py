import json
from playwright.sync_api import Browser, Page
from harness import AFTERNOON, Drive

DRIVE = Drive(__file__)
say, wrong = DRIVE.say, DRIVE.wrong
GATE = "try { localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-time'])) } catch {}"
SEED = """async () => {
  const time = await window.ordenApp.time()
  const M = 60000
  const work = time.addActivity('Work', 'blue', null, 'briefcase')
  const rest = time.addActivity('Rest', 'green', null, 'coffee')
  const end = Math.floor(Date.now() / M) * M - 20 * M
  for (let at = 0; at < 40; at += 1) {
    const start = end - (40 - at) * 6 * M
    time.addSpan({ start, end: start + 6 * M, activity: at % 2 ? work.id : rest.id, source: 'manual' })
  }
  window.landingSeed = { work: work.id, rest: rest.id, end }
}"""
LATER = """async () => {
  const time = await window.ordenApp.time()
  const { work, rest, end } = window.landingSeed
  const M = 60000
  time.addSpan({ start: end, end: null, activity: work, source: 'timer' })
  for (let at = 0; at < 15; at += 1) {
    const start = end + 60 * M + at * 6 * M
    time.addSpan({ start, end: start + 6 * M, activity: rest, source: 'manual' })
  }
}"""
SEEN = """(scope) => {
  const list = document.querySelector(`${scope} [data-time-blocks]`)
  let scroller = list?.parentElement
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
  const blocks = [...(list?.querySelectorAll('[data-time-block]') ?? [])]
  if (!scroller || !blocks.length) return null
  const top = scroller.getBoundingClientRect().top + scroller.clientTop
  const edges = (one) => one ? [Math.round(one.getBoundingClientRect().top), Math.round(one.getBoundingClientRect().bottom)] : null
  return { at: Math.round(scroller.scrollTop), top: Math.round(top), bottom: Math.round(top + scroller.clientHeight),
    last: edges(blocks.at(-1)), running: edges(blocks.find((one) => one.classList.contains('running'))), count: blocks.length }
}"""
def low(key: str) -> str:
    return (
        f"(() => {{ const seen = ({SEEN})('[data-time-panel]'); const aim = seen?.{key};"
        " return !!aim && seen.at > 0 && aim[0] >= seen.top && aim[1] <= seen.bottom && aim[1] >= (seen.top + seen.bottom) / 2 })()"
    )
HOLD = "() => { const style = document.createElement('style'); style.id = 'landing-hold'; style.textContent = '[data-time-panel] { max-height: 1000px; overflow: clip }'; document.head.append(style) }"
def opened(browser: Browser) -> Page:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme="light", timezone_id=AFTERNOON)
    page.add_init_script(GATE)
    DRIVE.open(page)
    DRIVE.wait_for(page, "async () => (await window.ordenApp.time()).ready", "the time records")
    page.evaluate(SEED)
    return page
def seen(page: Page, scope: str, what: str) -> dict:
    for _ in range(3):
        DRIVE.settled(page)
    got = page.evaluate(SEEN, scope) or {}
    say(f"{what}: {json.dumps(got)}")
    return got
def panel(page: Page, count: int = 40) -> None:
    page.evaluate("() => window.ordenApp.workspace.showRight('time')")
    DRIVE.wait_for(page, f"document.querySelectorAll('[data-time-panel] [data-time-block]').length === {count}", "the panel's day")
def lands_once(browser: Browser) -> None:
    page = opened(browser)
    page.evaluate(
        f"() => window.ordenApp.workspace.openUnsaved('time', {json.dumps(json.dumps({'view': 'day'}))}, 'Time tracker')"
    )
    DRIVE.wait_for(page, "document.querySelectorAll('[data-time-tab] [data-time-block]').length === 40", "the tab's day")
    if seen(page, "[data-time-tab]", "the tab opened").get("at") != 0:
        wrong("the time tab did not open at its top")
    DRIVE.shot(page, "tab-top")
    panel(page)
    DRIVE.waited(page, low("last"), "the panel's last block low in view", 5)
    before = seen(page, "[data-time-panel]", "the panel opened")
    DRIVE.shot(page, "panel-landed")
    page.evaluate(
        "async () => { const { work, end } = window.landingSeed; (await window.ordenApp.time()).addSpan({ start: end, end: end + 5 * 60000, activity: work, source: 'manual' }) }"
    )
    DRIVE.wait_for(page, "document.querySelectorAll('[data-time-panel] [data-time-block]').length === 41", "the added block")
    after = seen(page, "[data-time-panel]", "a block added")
    if after.get("at") != before.get("at"):
        wrong(f"a block added after the panel opened moved it from {before.get('at')} to {after.get('at')}")
    page.context.close()
def running_first(browser: Browser) -> None:
    page = opened(browser)
    page.evaluate(LATER)
    panel(page, 56)
    DRIVE.waited(page, low("running"), "the running block low in view, with blocks after it", 5)
    seen(page, "[data-time-panel]", "the panel with blocks after the running one")
    DRIVE.shot(page, "panel-running")
    page.context.close()
def waits_for_room(browser: Browser, scrolled: bool) -> None:
    page = opened(browser)
    page.evaluate(HOLD)
    panel(page)
    held = seen(page, "[data-time-panel]", "the panel with too little room yet")
    if scrolled:
        page.locator("[data-time-panel]").hover()
        page.mouse.wheel(0, -150)
        DRIVE.wait_for(page, f"({SEEN})('[data-time-panel]').at < {held.get('at', 0)}", "the wheel scrolling the panel")
        held = seen(page, "[data-time-panel]", "the panel scrolled by the wheel while waiting")
    page.evaluate("() => document.getElementById('landing-hold').remove()")
    if scrolled:
        got = seen(page, "[data-time-panel]", "the panel with room, after the user scrolled")
        if got.get("at") != held.get("at"):
            wrong(f"the panel landed after the user scrolled it: {held.get('at')} to {got.get('at')}")
    else:
        DRIVE.waited(page, low("last"), "the panel's last block low in view once it has room", 5)
        seen(page, "[data-time-panel]", "the panel with room")
        DRIVE.shot(page, "panel-late-room")
    page.context.close()
def drive(browser: Browser) -> None:
    lands_once(browser)
    running_first(browser)
    waits_for_room(browser, False)
    waits_for_room(browser, True)
raise SystemExit(DRIVE.run(drive, "a day's schedule opens at its latest block, once"))
