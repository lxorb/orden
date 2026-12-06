import json
from playwright.sync_api import Browser, Page
from harness import Drive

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
def opened(browser: Browser, scheme: str) -> Page:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme)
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
def drive(browser: Browser) -> None:
    for scheme in ("light", "dark"):
        page = opened(browser, scheme)
        start_mark(page, scheme)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "the time tracker's controls read and answer a click"))
