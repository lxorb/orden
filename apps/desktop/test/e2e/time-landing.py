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
        " return !!aim && seen.at > 0 && aim[0] >= seen.top && aim[1] <= seen.bottom && aim[1] >= (seen.top + seen.bottom) / 2 - 1 })()"
    )
HOLD = "() => { const style = document.createElement('style'); style.id = 'landing-hold'; style.textContent = '[data-time-panel] [data-time-blocks] { height: 0 !important; padding: 0 !important }'; document.head.append(style) }"
KEPT = """() => {
  const list = document.querySelector('[data-time-panel] [data-time-blocks]')
  let scroller = list.parentElement
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
  const frame = document.querySelector('[data-time-panel]').parentElement.getBoundingClientRect()
  const gone = ['[data-time-open]', '[data-time-current], [data-time-start]', '[data-time-panel] section > .orden-section'].filter((one) => {
    const box = document.querySelector(one)?.getBoundingClientRect()
    return !box || box.top < frame.top || box.bottom > frame.bottom
  })
  return scroller === list.parentElement ? gone : ['the blocks scrolling with more than themselves', ...gone]
}"""
MADE = """async (count) => {
  const time = await window.ordenApp.time()
  const M = 60000
  const kinds = Array.from({ length: count }, (_, at) => time.addActivity(`Kind ${at + 1}`, 'blue', null, 'briefcase').id)
  const end = Math.floor(Date.now() / M) * M - 20 * M
  for (let at = 0; at < 40; at += 1) {
    const start = end - (40 - at) * 6 * M
    time.addSpan({ start, end: start + 6 * M, activity: kinds.length ? kinds[at % kinds.length] : null, source: 'manual' })
  }
}"""
ROOM = """() => {
  const body = document.querySelector('[data-time-panel]').parentElement
  const day = document.querySelector('[data-time-panel] [data-time-blocks]').parentElement
  return { sidebar: body.clientHeight, blocks: day.clientHeight, sidebar_scrolls: body.scrollHeight > body.clientHeight + 1 }
}"""
ROWS = 3 * 48
def kept(page: Page, what: str) -> None:
    gone = page.evaluate(KEPT)
    if gone:
        wrong(f"{', '.join(gone)} out of view once {what}")
def opened(browser: Browser, kinds: int = -1) -> Page:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme="light", timezone_id=AFTERNOON)
    page.add_init_script(GATE)
    DRIVE.open(page)
    DRIVE.wait_for(page, "async () => (await window.ordenApp.time()).ready", "the time records")
    if kinds < 0:
        page.evaluate(SEED)
    else:
        page.evaluate(MADE, kinds)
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
    kept(page, "the panel landed")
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
    kept(page, "the panel landed on the running block")
    DRIVE.shot(page, "panel-running")
    page.context.close()
def waits_for_room(browser: Browser, scrolled: bool) -> None:
    page = opened(browser)
    page.evaluate(HOLD)
    panel(page)
    held = seen(page, "[data-time-panel]", "the panel with too little room yet")
    if scrolled:
        page.locator("[data-time-panel]").hover()
        page.mouse.wheel(0, 150)
        DRIVE.wait_for(page, f"({SEEN})('[data-time-panel]').at > {held.get('at', 0)}", "the wheel scrolling the panel")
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
def room(browser: Browser, kinds: int) -> None:
    page = opened(browser, kinds)
    page.evaluate("() => window.ordenApp.workspace.showRight('time')")
    DRIVE.wait_for(page, "document.querySelectorAll('[data-time-panel] [data-time-block]').length > 0", "the panel's day")
    above = 820 - page.evaluate(ROOM)["sidebar"]
    for tall in (300, 215):
        page.set_viewport_size({"width": 1280, "height": tall + above})
        for _ in range(3):
            DRIVE.settled(page)
        got = page.evaluate(ROOM)
        say(f"{kinds} activities, a sidebar {tall} tall: {json.dumps(got)}")
        if got["blocks"] < ROWS:
            wrong(f"the blocks get {got['blocks']} of a sidebar {got['sidebar']} tall with {kinds} activities")
        DRIVE.shot(page, f"room-{kinds}-{tall}")
    page.context.close()
def drive(browser: Browser) -> None:
    for kinds in (0, 2, 5):
        room(browser, kinds)
    lands_once(browser)
    running_first(browser)
    waits_for_room(browser, False)
    waits_for_room(browser, True)
raise SystemExit(DRIVE.run(drive, "a day's schedule opens at its latest block, once"))
