import json
from playwright.sync_api import Browser, Page
from harness import AFTERNOON, Drive, fields_fill

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
GATE = "try { localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-time'])) } catch {}"
CONTRAST = """(selector) => {
  const mark = document.querySelector(selector)
  if (!mark) return null
  const rgb = (text) => (text.match(/[\\d.]+/g) || []).slice(0, 3).map(Number)
  const lit = ([r, g, b]) => {
    const one = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * one(r) + 0.7152 * one(g) + 0.0722 * one(b)
  }
  let ground = mark.parentElement
  while (ground && getComputedStyle(ground).backgroundColor.replace(/\\s/g, '').endsWith(',0)')) ground = ground.parentElement
  const [a, b] = [lit(rgb(getComputedStyle(mark).stroke)), lit(rgb(getComputedStyle(ground).backgroundColor))]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}"""
def came(page: Page, expression: str) -> bool:
    try:
        page.wait_for_function(expression, timeout=5000)
    except Exception:
        return False
    return True
def opened(browser: Browser, scheme: str) -> Page:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme, timezone_id=AFTERNOON)
    page.add_init_script(GATE)
    DRIVE.open(page)
    page.evaluate(
        "async () => { const time = await window.ordenApp.time();"
        " for (let tries = 0; !time.ready && tries < 100; tries += 1) await new Promise((go) => setTimeout(go, 50)) }"
    )
    return page
def tab(page: Page) -> None:
    page.evaluate(
        f"() => window.ordenApp.workspace.openUnsaved('time', {json.dumps(json.dumps({'view': 'day'}))}, 'Time tracker')"
    )
    page.wait_for_selector("[data-time-tab] [data-time-now]", timeout=30000)
    DRIVE.settled(page)
def start_mark(page: Page, scheme: str) -> None:
    tab(page)
    ratio = page.evaluate(CONTRAST, "[data-time-now] [data-time-pick] .chevron")
    if ratio is None:
        wrong(f"{scheme}: no chevron on Start")
    elif ratio < 3:
        wrong(f"{scheme}: the chevron on Start stands {ratio:.2f}:1 from its button, under 3:1")
    else:
        say(f"{scheme}: the chevron on Start stands {ratio:.1f}:1 from its button")
    DRIVE.shot(page, f"start-{scheme}", clip={"x": 0, "y": 0, "width": 1280, "height": 260})
SEED = """async () => {
  const time = await window.ordenApp.time()
  const H = 3600000, M = 60000
  const now = Date.now()
  const work = time.addActivity('Work', 'blue', null, 'briefcase')
  time.addActivity('Rest', 'green', null, 'coffee')
  time.addSpan({ start: now - 5 * H, end: now - 4 * H, activity: work.id, source: 'manual' })
  time.addSpan({ start: now - 3 * H, end: now - 2 * H, activity: null, source: 'manual' })
  time.keepMinutes(Array.from({ length: 90 }, (_, index) => ({
    at: Math.floor((now - 2 * H) / M) * M + index * M, active: 30, samples: 12, lid: true, locked: false,
    cpu: index % 2 ? 0.2 : 0.6, memory: 0.5, battery: 0.8, ac: true, online: true, boot: now - 9 * H,
  })))
}"""
def panel(page: Page, scheme: str) -> None:
    page.evaluate("() => window.ordenApp.workspace.showRight('time')")
    side = page.locator("[data-time-panel]")
    side.locator("[data-time-block]").first.wait_for()
    DRIVE.settled(page)
    if side.get_by_text("Add block").count():
        wrong(f"{scheme}: the panel still has an Add block button")
    if not side.locator("[data-time-blocks] .end [data-time-add]").count():
        wrong(f"{scheme}: the panel ends in no dashed block to add one")
    DRIVE.shot(page, f"panel-{scheme}")
    side.locator("[data-time-block] .body").first.click()
    if not came(page, "!!document.querySelector('[data-time-panel] [data-time-editor]')"):
        wrong(f"{scheme}: a click on a block in the panel did nothing")
    else:
        say(f"{scheme}: a click on a block in the panel opens it")
    side.locator("[data-time-block] [data-time-chip]").last.click()
    page.locator("[data-time-activities] input").wait_for()
    for one in fields_fill(page, "[data-time-activities] input"):
        wrong(f"{scheme}: {one}")
    page.locator("[data-time-activities] [role=option]", has_text="Rest").click()
    if not came(page, "[...document.querySelectorAll('[data-time-panel] [data-time-chip]')].some((one) => one.textContent.includes('Rest'))"):
        wrong(f"{scheme}: a click on Rest in the panel's list closed it without picking it")
    else:
        say(f"{scheme}: a click on an activity in the panel's list picks it")
    side.locator("[data-time-add]").click()
    page.locator("[data-time-activities] [role=option]", has_text="Work").click()
    if not came(page, "document.querySelectorAll('[data-time-panel] [data-time-block]').length === 3"):
        wrong(f"{scheme}: the dashed block added nothing")
def device(page: Page, scheme: str) -> None:
    card = page.locator("[data-time-device-card]")
    card.wait_for()
    said = card.inner_text()
    if "peak" in said.lower():
        wrong(f"{scheme}: the device card still shows a peak: {said!r}")
    else:
        say(f"{scheme}: CPU and memory show the mean alone")
    card.scroll_into_view_if_needed()
    DRIVE.shot(page, f"tab-{scheme}")
STARTED = """async () => {
  const time = await window.ordenApp.time()
  const work = time.activities.find((one) => one.name === 'Work')
  window.timed = time.start(work.id, Date.now() - 1800000).id
}"""
TIMED = """async () => {
  const time = await window.ordenApp.time()
  const span = time.span(window.timed)
  return [span && time.activity(span.activity).name, span && span.end, time.running.length]
}"""
def timer(page: Page, scheme: str) -> None:
    page.evaluate(STARTED)
    now = page.locator("[data-time-tab] [data-time-now]")
    chip = page.locator("[data-time-tab] [data-time-block]", has=page.locator("[data-time-chip]", has_text="Work")).last
    chip.locator("[data-time-chip]").click()
    page.locator("[data-time-activities] [role=option]", has_text="Rest").click()
    now.locator("[data-time-pick]", has_text="Rest").wait_for()
    now.locator("[aria-label='Stop timer']").click()
    now.locator("[data-time-pick]", has_text="Start").wait_for()
    _, end, _ = page.evaluate(TIMED)
    for key, name, stopped in (
        ("Control+z", "Rest", False),
        ("Control+z", "Work", False),
        ("Control+Shift+z", "Rest", False),
        ("Control+Shift+z", "Rest", True),
    ):
        now.locator("[data-time-pick]").press(key)
        want = [name, end if stopped else None, 0 if stopped else 1]
        got = page.evaluate(TIMED)
        if end is None or got != want:
            wrong(f"{scheme}: {key} left the stopped timer as {got}, not {want}")
        else:
            say(f"{scheme}: {key} leaves the timer on {name}, {'stopped at its end' if stopped else 'the only one running'}")
def drive(browser: Browser) -> None:
    for scheme in ("light", "dark"):
        page = opened(browser, scheme)
        page.evaluate(SEED)
        start_mark(page, scheme)
        device(page, scheme)
        panel(page, scheme)
        timer(page, scheme)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "the time tracker's controls read and answer a click"))
