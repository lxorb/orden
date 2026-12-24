import json
import os
from typing import Any

os.environ["ORDEN_APP"] = "track"
os.environ["TAURI_ENV_PLATFORM"] = "android"
import harness  # noqa: E402
from apps_kit import Server, back, fits  # noqa: E402
from touch_kit import swipe  # noqa: E402

FOLDER = harness.APP / "dist-track"
harness.build(FOLDER)
DRIVE = harness.Drive(__file__, folder=FOLDER)
check, wait_for, waited = DRIVE.check, DRIVE.wait_for, DRIVE.waited
TIME = "window.ordenTime"
SHEET, SETTINGS, BLOCK = "[data-track-sheet]", "[data-track-settings]", "[data-track=day] [data-time-block]"
TYPING = "!!document.activeElement?.matches('input, textarea')"
RUNS = f"{TIME}.activity({TIME}.running[0]?.activity)?.name"
BRIDGE = """
window.ordenPhone = { states: [], asked: '[]', link: '' }
window.__ORDEN_SYSTEM__ = {
    askForTheFrame: () => setTimeout(() => window.__ordenFrame?.('word'), 0),
    trackState: (said, json) => { if (said === 'word') window.ordenPhone.states.push(JSON.parse(json)) },
    trackAsked: (said) => (said === 'word' ? window.ordenPhone.asked : '[]'),
    trackTaken: (said) => { if (said === 'word') window.ordenPhone.asked = '[]' },
    handed: () => {
      const link = window.ordenPhone.link
      window.ordenPhone.link = ''
      return JSON.stringify({ command: '', open: '', tick: '', link })
    },
}
"""
SEED = """() => {
  const time = window.ordenTime
  const reading = time.addActivity('Reading', 'blue', null, 'book').id
  const walk = time.addActivity('Walk', 'green', null, 'footprints').id
  const day = new Date().setHours(0, 0, 0, 0)
  const H = 3600000
  const add = (from, to, activity) => time.addSpan({ start: day + from * H, end: day + to * H, activity, source: 'manual' })
  add(-15, -14, walk)
  add(1, 2, reading)
  add(2, 2.5, walk)
}"""
LONG = """() => {
  const time = window.ordenTime
  const work = time.addActivity('Work', 'blue', null, 'briefcase').id
  const M = 60000
  const end = Math.floor(Date.now() / M) * M - 20 * M
  for (let at = 1; at <= 40; at += 1) time.addSpan({ start: end - at * 6 * M, end: end - (at - 1) * 6 * M, activity: work, source: 'manual' })
}"""
def opened(browser: Any, server: Server, *scripts: str, seed: str = "", **options: Any) -> Any:
    page = server.page(browser, *scripts, timezone_id=harness.AFTERNOON, **options)
    page.locator("[data-track=now]").wait_for()
    page.evaluate("async () => { window.ordenTime = await window.ordenApp.time() }")
    wait_for(page, f"{TIME}.ready", "the time records")
    if seed:
        page.evaluate(seed)
    return page
def blocks(page: Any, count: int, what: str) -> None:
    wait_for(page, f"document.querySelectorAll('{BLOCK}').length === {count}", what)
def total(page: Any, hours: float, what: str) -> None:
    waited(page, f"document.querySelector('[data-track-total]')?.dataset.trackTotal === '{round(hours * 3600000)}'", what)
@DRIVE.part(bare=True)
def a_timer_starts_switches_and_stops(browser: Any) -> None:
    server = Server(DRIVE, "track")
    page = opened(browser, server)
    more = page.evaluate("() => ['workspace', 'terminals', 'chats', 'search'].filter((one) => one in window.ordenApp)")
    check(not more, f"the Orden Track build carries {more}")
    for name in ("Reading", "Walk"):
        page.locator("[data-track-add]").tap()
        page.locator(f"{SHEET} input").fill(name)
        page.keyboard.press("Enter")
        wait_for(page, f"{RUNS} === '{name}'", f"{name} running")
    page.locator("[data-track-add]").tap()
    page.locator(SHEET).wait_for()
    check(not page.evaluate(TYPING), "the sheet for another activity raises the keyboard on its own")
    back(DRIVE, page, SHEET)
    check(page.evaluate(f"{TIME}.running.length") == 1, "switching left two timers running")
    fits(DRIVE, page, "Now")
    page.evaluate(
        "() => { const put = IDBObjectStore.prototype.put; window.ordenDiskBack = () => { IDBObjectStore.prototype.put = put };"
        " const full = new WeakSet(); IDBObjectStore.prototype.put = function (...given) { const tx = this.transaction;"
        " if (!full.has(tx)) { full.add(tx); queueMicrotask(() => tx.abort()) } return put.apply(this, given) } }"
    )
    page.locator("[data-track-stop]").tap()
    page.locator("[data-own-notice]", has_text="Time records were not kept.").wait_for()
    waited(page, f"{RUNS} === 'Walk' && document.querySelector('[data-track-stop]')", "the timer still running when a full disk refused its Stop")
    page.evaluate("window.ordenDiskBack()")
    page.locator("[data-track-stop]").tap()
    waited(page, f"{TIME}.running.length === 0", "Stop ending the timer")
    server.down = True
    page.locator("[data-track-tile=Reading]").tap()
    wait_for(page, f"{RUNS} === 'Reading'", "a tile starting its activity offline")
    server.down = False
    page.evaluate("() => window.dispatchEvent(new Event('online'))")
    server.reached(
        page,
        lambda rows: sum(one["kind"] == "span" and bool(one["value"]) and one["value"].get("end") is None for one in rows) == 1,
        "the timer started offline",
    )
    other = opened(browser, server, viewport={"width": 360, "height": 800})
    waited(other, f"{RUNS} === 'Reading' && {TIME}.activities.length === 2", "a second phone showing the timer of the first")
    fits(DRIVE, other, "Now on a small phone")
@DRIVE.part(bare=True)
def a_day_is_corrected_block_by_block(browser: Any) -> None:
    page = opened(browser, Server(DRIVE, "track"), seed=SEED)
    page.locator("[data-track-today]").tap()
    blocks(page, 2, "today's two blocks")
    fits(DRIVE, page, "Day")
    page.locator(f"{BLOCK} .body").first.tap()
    page.locator(f"{SHEET} [data-time-editor] button.clock").first.tap()
    page.locator("[data-clock-sheet] [aria-label=Minute] [role=option]").nth(15).tap()
    fits(DRIVE, page, "the time wheels")
    check(not page.evaluate(TYPING), "choosing a time raises the keyboard")
    page.locator("[data-clock-done]").tap()
    start = f"Math.min(...{TIME}.spans.map((one) => one.start).filter((one) => one > new Date().setHours(0, 0, 0, 0)))"
    waited(page, f"new Date({start}).getMinutes() === 15", "the block starting at the minute picked")
    page.locator("[data-own-undo] button").tap()
    waited(page, f"new Date({start}).getMinutes() === 0", "Undo putting the start back")
    page.locator(f"{SHEET} button", has_text="Split").tap()
    blocks(page, 3, "the block split in two")
    back(DRIVE, page, SHEET)
    swipe(page, BLOCK, steps=1, held=700)
    page.locator("[data-time-picked]").wait_for()
    page.locator(f"{BLOCK} .body").nth(1).tap()
    page.locator("[data-time-picked-delete]").tap()
    blocks(page, 1, "the two blocks picked deleted")
    page.locator("[data-own-undo] button").tap()
    blocks(page, 3, "Undo bringing both back")
    swipe(page, "[data-track-day]", across=240)
    blocks(page, 1, "a swipe to the right showing yesterday")
    page.locator("[data-track-after]").tap()
    blocks(page, 3, "the arrow going back to today")
    page.locator("[data-track-timeline-open]").tap()
    page.locator("[data-track-timeline] [data-time-schedule] .block").nth(1).wait_for()
    back(DRIVE, page, "[data-track-timeline]")
@DRIVE.part(bare=True)
def a_long_day_opens_at_its_last_block(browser: Any) -> None:
    page = opened(browser, Server(DRIVE, "track"), seed=LONG)
    page.locator("[data-track-today]").tap()
    blocks(page, 40, "today's forty blocks")
    waited(
        page,
        "(() => { const pane = document.querySelector('[data-track-pane=day]'); const box = pane.getBoundingClientRect();"
        f" const last = [...document.querySelectorAll('{BLOCK}')].at(-1).getBoundingClientRect();"
        " return pane.scrollTop > 0 && last.bottom <= box.bottom + 1 && last.bottom >= (box.top + box.bottom) / 2 })()",
        "the day opened at its last block",
    )
@DRIVE.part(bare=True)
def the_stats_add_up(browser: Any) -> None:
    page = opened(browser, Server(DRIVE, "track"), seed=SEED)
    page.locator("[data-tab=stats]").tap()
    total(page, 1.5, "today's hour and a half")
    page.locator("[data-track-range=week]").tap()
    page.locator("[data-track-range=custom]").tap()
    page.locator("[data-track-bounds]").wait_for()
    total(page, 2.5, "the last seven days in a range of one's own")
    fits(DRIVE, page, "Stats")
    page.locator("[data-track-row=Reading]").tap()
    page.locator("[data-track-spent] [data-time-block]").wait_for()
    check(page.locator("[data-track-spent] .head .total").first.inner_text().strip() == "1h", "the time of Reading is not its own hour")
    back(DRIVE, page, "[data-track-spent]")
    page.locator("[data-track-range=year]").tap()
    page.locator("[data-track-step-before]").tap()
    waited(page, "document.querySelector('[data-track-title]').textContent.trim() === String(new Date().getFullYear() - 1)", "last year")
    page.locator("[data-track-step-today]").tap()
    page.locator("[data-track-range=day]").tap()
    page.evaluate(
        f"() => {{ const day = new Date().setHours(3, 0, 0, 0); {TIME}.addSpan({{ start: day, end: day + 3600000, source: 'site', place: 'example.com', label: 'Example' }}) }}"
    )
    page.locator("[data-track-places] button").tap()
    page.locator("[data-track-place='example.com']").tap()
    page.locator("[data-sheet-menu] button", has_text="Reading").tap()
    page.locator("[data-track-place='example.com']").tap()
    page.locator("[data-sheet-menu] [aria-checked=true]", has_text="Reading").wait_for()
@DRIVE.part(bare=True)
def settings_goals_and_a_copy_of_the_time(browser: Any) -> None:
    page = opened(browser, Server(DRIVE, "track"), seed=SEED)
    page.locator("[data-phone-you]").tap()
    page.locator(SETTINGS).wait_for()
    with page.expect_download() as csv:
        page.locator("[data-track-keep=csv]").tap()
    check("Reading" in csv.value.path().read_text(encoding="utf-8"), "Export as CSV leaves the activities out")
    with page.expect_download() as copy:
        page.locator("[data-track-keep=json]").tap()
    kept = copy.value.path().read_bytes()
    page.evaluate(f"() => {TIME}.schedule([{{ kind: 'remove', id: {TIME}.spans[0].id }}])")
    wait_for(page, f"{TIME}.spans.length === 2", "one block removed")
    with page.expect_file_chooser() as chosen:
        page.locator("[data-track-keep=import]").tap()
    chosen.value.set_files({"name": "Time.json", "mimeType": "application/json", "buffer": kept})
    waited(page, f"{TIME}.spans.length === 3", "Import bringing back the block removed")
    page.locator("[aria-label=Mode] button", has_text="Dark").tap()
    waited(page, "document.documentElement.dataset.theme === 'dark'", "the dark scheme")
    fits(DRIVE, page, "Settings")
    page.locator("[data-track-activities] button").tap()
    page.locator("[data-activity-open]").first.tap()
    fits(DRIVE, page, "an activity")
    page.locator("[data-activity-goal=day]").tap()
    page.locator("[data-track-goal] [aria-label=Hours] [role=option]").nth(1).tap()
    page.locator("[data-track-goal-save]").tap()
    waited(page, f"{TIME}.goals[0]?.ms >= 3600000", "a daily goal kept")
    for gone in ("[data-track-goal]", "[data-track-activity-page]", "[data-track-activities-page]", SETTINGS):
        if page.locator(gone).count():
            back(DRIVE, page, gone)
    page.set_viewport_size({"width": 844, "height": 390})
    waited(page, "document.querySelectorAll('[data-track-pane]').length === 2", "Now and Day side by side on a phone held wide")
    fits(DRIVE, page, "a phone held wide")
@DRIVE.part(bare=True)
def the_home_screen_and_the_notification_reach_the_timer(browser: Any) -> None:
    server = Server(DRIVE, "track")
    page = opened(browser, server, BRIDGE, seed=SEED)
    last = "window.ordenPhone.states.at(-1)"
    page.locator("[data-track-tile=Walk]").tap()
    waited(page, f"{last}?.running?.name === 'Walk'", "the phone hearing what runs")
    page.evaluate(f"{TIME}.changeSpan({TIME}.running[0].id, {{ start: Date.now() - 180000 }})")
    pressed = page.evaluate("Date.now() - 90000")
    asked = {"do": "start", "id": page.evaluate(f"{TIME}.activities.find((one) => one.name === 'Reading').id"), "at": pressed}
    page.evaluate("(asked) => { window.ordenPhone.asked = JSON.stringify([asked]); window.__ordenTrack() }", asked)
    waited(page, f"{RUNS} === 'Reading' && {last}?.running?.name === 'Reading'", "a start pressed on the widget")
    check(page.evaluate(f"{TIME}.running[0].start") == pressed, "a start pressed on the widget counts from when the app heard of it")
    page.evaluate("() => { window.ordenPhone.asked = JSON.stringify([{ do: 'stop', at: Date.now() }]); window.__ordenTrack() }")
    waited(page, f"{TIME}.running.length === 0 && {last}?.running === null", "Stop pressed on the notification")
    page.evaluate(f"() => {{ window.ordenPhone.link = {json.dumps('orden-track://stats')}; window.__ordenHanded() }}")
    page.locator("[data-track=stats]").wait_for()
    page.locator("[data-tab=now]").tap()
    before = server.asked.count("GET /v2/time")
    swipe(page, "[data-track-pane=now]", down=260)
    for _ in range(50):
        if server.asked.count("GET /v2/time") > before:
            return
        DRIVE.settled(page)
    DRIVE.wrong("pulling Now down asked the server for nothing")
raise SystemExit(DRIVE.play("Orden Track times, corrects, sums and keeps what was done on a phone, with and without a network"))
