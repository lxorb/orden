import json
import os
from typing import Any
from playwright.sync_api import Browser
import harness
from harness import AFTERNOON, Drive

os.environ["ORDEN_APP"] = "track"
os.environ["TAURI_ENV_PLATFORM"] = "android"
FOLDER = harness.APP / "dist-track"
harness.build(FOLDER)
DRIVE = Drive(__file__, folder=FOLDER)
say, wrong = DRIVE.say, DRIVE.wrong
SEED = """async () => {
  const time = await window.ordenApp.time()
  const M = 60000
  const midnight = new Date()
  midnight.setHours(0, 0, 0, 0)
  const yesterday = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - 1).getTime()
  const work = time.addActivity('Work', 'blue', null, 'briefcase')
  const rest = time.addActivity('Rest', 'green', null, 'coffee')
  const end = Math.floor(Date.now() / M) * M - 20 * M
  for (let at = 0; at < 40; at += 1) {
    const start = end - (40 - at) * 6 * M
    time.addSpan({ start, end: start + 6 * M, activity: at % 2 ? work.id : rest.id, source: 'manual' })
  }
  for (let at = 0; at < 60; at += 1) {
    const start = yesterday + 6 * 60 * M + at * 10 * M
    time.addSpan({ start, end: start + 10 * M, activity: at % 2 ? work.id : rest.id, source: 'manual' })
  }
  window.landingDays = { today: midnight.getTime(), yesterday, before: new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - 2).getTime() }
}"""
SEEN = """() => {
  const pane = document.querySelector('[data-track-pane=day]')
  if (!pane || document.querySelector('[data-track-pane=day] .beside')) return null
  const blocks = [...pane.querySelectorAll('[data-time-block]')]
  const top = pane.getBoundingClientRect().top + pane.clientTop
  const last = blocks.at(-1)?.getBoundingClientRect()
  return { at: Math.round(pane.scrollTop), top: Math.round(top), bottom: Math.round(top + pane.clientHeight), count: blocks.length,
    last: last ? [Math.round(last.top), Math.round(last.bottom)] : null }
}"""
LOW = (
    f"(() => {{ const seen = ({SEEN})(); const aim = seen?.last;"
    " return !!aim && seen.at > 0 && aim[0] >= seen.top && aim[1] <= seen.bottom && aim[1] >= (seen.top + seen.bottom) / 2 })()"
)
def seen(page: Any, what: str) -> dict:
    for _ in range(3):
        DRIVE.settled(page)
    got = page.evaluate(SEEN) or {}
    say(f"{what}: {json.dumps(got)}")
    return got
def turned(page: Any, day: str, count: int, what: str) -> None:
    page.evaluate(f"() => {{ window.ordenApp.nav.day = window.landingDays.{day} }}")
    DRIVE.wait_for(page, f"({SEEN})()?.count === {count}", what)
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, timezone_id=AFTERNOON)
    page.goto(f"{DRIVE.origin}/", wait_until="domcontentloaded")
    DRIVE.wait_for(page, "!!window.ordenApp", "the app")
    page.evaluate(
        "() => { const account = window.ordenApp.account; account.user = { id: 'u1', email: 'wren@example.com', name: 'Wren' }; account.token = 'drive' }"
    )
    DRIVE.wait_for(page, "async () => (await window.ordenApp.time()).ready", "the time records")
    page.evaluate(SEED)
    page.evaluate("() => window.ordenApp.nav.show('day')")
    DRIVE.wait_for(page, f"({SEEN})()?.count === 40", "today's day")
    DRIVE.waited(page, LOW, "today's last block low in view", 5)
    seen(page, "today")
    DRIVE.shot(page, "today")
    turned(page, "yesterday", 60, "yesterday")
    DRIVE.waited(page, LOW, "yesterday's last block low in view", 5)
    seen(page, "yesterday")
    DRIVE.shot(page, "yesterday")
    turned(page, "before", 0, "a day with no blocks")
    seen(page, "a day with no blocks")
    DRIVE.shot(page, "empty")
    turned(page, "yesterday", 60, "yesterday again, from a day with no blocks")
    DRIVE.waited(page, LOW, "yesterday's last block low in view again", 5)
    turned(page, "today", 40, "today again")
    DRIVE.waited(page, LOW, "today's last block low in view again", 5)
    seen(page, "today again")
raise SystemExit(DRIVE.run(drive, "Orden Track's day opens at its latest block, on every day turned to"))
