import json
import re
import sys
import time
from typing import Any
import harness
import phone_kit
from phone_kit import adb, centre, keys_top, notified, there, until

EMAIL = "wren@example.com"
ROWS = 1000
TIME = "window.ordenTime"
SHEET, PLACES, TIMELINE, SETTINGS = "[data-track-sheet]", "[data-track-places-page]", "[data-track-timeline]", "[data-track-settings]"
TILE, WIDGET = "so.orden.Orden.TrackTile", "so.orden.Orden.TrackWidget"
RUNS = f"({TIME}.running[0] ? {TIME}.activity({TIME}.running[0].activity)?.name : null)"
KEPT = """window.ordenApp.time().then((held) =>
  [document.querySelector('[data-track]')?.dataset.track ?? null, held.running[0] ? held.activity(held.running[0].activity)?.name : null])"""
LONG = f"""(() => {{
  const [reading, walk] = ['Reading', 'Walk'].map((name) => {TIME}.activities.find((one) => one.name === name).id)
  const day = new Date().setHours(0, 0, 0, 0)
  const from = day - 24 * 3600000
  for (let at = 0; at < {ROWS}; at++) {TIME}.addSpan({{ start: from + at * 60000, end: from + (at + 1) * 60000, activity: at % 2 ? walk : reading, source: 'manual' }})
  {TIME}.addSpan({{ start: day - 4 * 3600000, end: day - 3 * 3600000, activity: null, source: 'manual' }})
  {TIME}.addSpan({{ start: day - 3 * 3600000, end: day - 2 * 3600000, source: 'site', place: 'example.com', label: 'Example' }})
  const start = Math.max(day, Date.now() - 2 * 3600000)
  const half = start + Math.floor((Date.now() - 60000 - start) / 2)
  {TIME}.addSpan({{ start, end: half, activity: reading, source: 'manual' }})
}})()"""
LAST_SEEN = """(() => {
  const pane = document.querySelector('[data-track-pane=day]')
  const last = [...pane.querySelectorAll('[data-time-block]')].filter((one) => !one.closest('[inert]')).at(-1)?.getBoundingClientRect()
  const view = pane.getBoundingClientRect()
  return !!last && last.top >= view.top - 1 && last.bottom <= view.top + pane.clientHeight + 1
})()"""
SIDES = """(() => {
  const inset = (side) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--inset-${side}`)) || 0
  return [...document.querySelectorAll('button, a[href], input:not([type=hidden]), [role=button], [role=tab], [role=radio], [role=switch]')].flatMap((one) => {
    const box = one.getBoundingClientRect()
    const middle = box.left + box.width / 2
    if (!box.width || !box.height || one.closest('[inert], [aria-hidden=true]')) return []
    return middle >= inset('left') && middle <= innerWidth - inset('right') ? [] : [(one.getAttribute('aria-label') || one.textContent).trim()]
  })
})()"""
TITLE = "document.querySelector('[data-track-title]')?.textContent.trim()"
LOOK = {"theme": "default", "scheme": "system", "values": {"*": {"accent": "red"}}, "css": ""}
PHONE = phone_kit.Phone(__file__, "track", ready="!!window.ordenApp && !!window.ordenApp.time")
check, wrong = PHONE.check, PHONE.wrong
SEEDED: dict[str, str] = {}
def kept() -> Any:
    return PHONE.page.evaluate(KEPT)
def running(name: str | None, what: str) -> None:
    PHONE.page.wait_for(f"{RUNS} === {json.dumps(name)}", what)
def tab(name: str) -> None:
    PHONE.page.press(f"[data-tab={name}]")
    PHONE.page.shows(f"[data-track={name}]", name)
def now() -> None:
    PHONE.page.shows("[data-track]", "the app", 120)
    PHONE.page.evaluate("window.ordenApp.time().then((held) => { window.ordenTime = held })")
    PHONE.page.wait_for(f"{TIME}.ready", "the time store")
    tab("now")
def signs_in(worker: harness.Worker) -> None:
    page = PHONE.page
    PHONE.stands("first screen", "[data-sign-in] input[type=email]")
    check(page.evaluate("document.querySelector('[data-sign-in]').getAttribute('aria-label')") == "Orden Track", "the first screen names another app")
    PHONE.signs_in(worker, EMAIL, ["[data-sign-in] .go"])
    page.wait_for("window.ordenApp.account.syncable", "the account settled")
    accent = "getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()"
    PHONE.sees(f"['#c01c28', '#f2555a'].includes({accent})", "the account's red accent after signing in", 60)
def timers_start_switch_and_stop() -> None:
    now()
    page = PHONE.page
    for name in ("Reading", "Walk"):
        page.press("[data-track-add]")
        page.shows(f"{SHEET} input", "the sheet that names a new activity")
        PHONE.types(name, f"{SHEET} input", f"{name} typed as a new activity")
        PHONE.above_keys("name", f"{SHEET} input", [SHEET])
        adb("shell", "input", "keyevent", "66")
        running(name, f"{name} running")
        PHONE.keys_down(f"after naming {name}")
    check(page.evaluate(f"{TIME}.running.length") == 1, "switching left two timers running")
    page.press("[data-track-tile=Reading]")
    running("Reading", "a touch on a tile switching the timer")
    PHONE.stands("now", "[data-track-stop]")
    check(until(30, lambda: notified(PHONE.package, "Reading", "Stop")), "a running timer has no notification with its name and Stop")
    adb("shell", "am", "broadcast", "-n", f"{PHONE.package}/so.orden.Orden.TrackReceiver", "-a", "so.orden.Orden.track.STOP")
    running(None, "Stop in the notification stopping the timer")
    page.press("[data-track-tile=Reading]")
    running("Reading", "a timer running again")
    page.press("[data-track-stop]")
    running(None, "Stop on the page")
    check(until(20, lambda: not notified(PHONE.package, "Reading")), "the timer stopped on the page and its notification stayed")
def activities_reach_the_server() -> None:
    def names() -> set[str]:
        said = harness.request("/v2/time?since=0", SEEDED["token"])
        return {one["value"].get("name", "") for one in said.get("entries", []) if one.get("kind") == "activity" and one.get("value")}
    check(until(90, lambda: {"Reading", "Walk"} <= names(), 3), f"the server holds {names()}")
def the_quick_settings_tile_starts_and_stops() -> None:
    now()
    tile = f"{PHONE.package}/{TILE}"
    def shown() -> list[tuple[str, str]]:
        adb("shell", "cmd", "statusbar", "expand-settings")
        time.sleep(4)
        told = adb("shell", "dumpsys", "activity", "service", "com.android.systemui/.SystemUIService", check=False)
        adb("shell", "cmd", "statusbar", "collapse")
        ours = re.findall(rf"QSTile\$State\[spec=custom\({re.escape(tile)}\),[^\n]*", told)
        return [(re.search(r",label=([^,]*),", one).group(1), re.search(r",state=(\d+),", one).group(1)) for one in ours]
    adb("shell", "cmd", "statusbar", "add-tile", tile, check=False)
    time.sleep(3)
    for name, label, state in (("Reading", "Reading", "2"), (None, "Track", "1")):
        adb("shell", "cmd", "statusbar", "click-tile", tile, check=False)
        running(name, f"a touch on the Track tile, after which {name} runs")
        check(until(20, lambda label=label, state=state: (label, state) in shown(), 1), f"the tile stands as {shown()}, not {label} in state {state}")
    PHONE.front()
def widget(name: str) -> dict[str, dict[str, str]]:
    PHONE.home()
    return {one["resource-id"].split("/")[-1]: one for one in PHONE.drawn(name) if ":id/orden_track_" in one.get("resource-id", "")}
def placed() -> None:
    PHONE.home()
    wide, tall = phone_kit.screen()
    adb("shell", "input", "swipe", *[str(wide // 2), str(tall // 2)] * 2, "1500")
    time.sleep(2)
    says = lambda words: lambda one: words in (one.get("text"), one.get("content-desc"))
    if not PHONE.pressed_on_screen("widget-menu", says("Widgets")):
        raise SystemExit("the home screen offers no Widgets")
    if PHONE.pressed_on_screen("widget-search", lambda one: "search" in one.get("resource-id", "").lower() and one.get("clickable") == "true"):
        adb("shell", "input", "text", "Track")
        time.sleep(3)
    preview = lambda: next((one for one in PHONE.drawn("widget-picker") if one.get("resource-id", "").endswith(("/orden_track_title", "/widget_preview"))), None)
    found = preview()
    if found is None and PHONE.pressed_on_screen("widget-app", says("Orden Track")):
        found = preview()
    if found is None:
        raise SystemExit("the widget picker shows no Track widget")
    adb("shell", "input", "draganddrop", *centre(found), str(wide // 2), str(tall // 3), "1500")
    time.sleep(4)
    check(f"{PHONE.package}/{WIDGET}" in adb("shell", "dumpsys", "appwidget").split("Widgets:", 1)[-1], "the Track widget was not bound to the home screen")
def the_home_screen_widget_starts_and_stops() -> None:
    now()
    placed()
    idle = widget("widget-idle")
    cells = {one.get("text"): one for name, one in idle.items() if "_cell_" in name}
    check({"Reading", "Walk"} <= set(cells) and "orden_track_stop" not in idle, f"the widget with nothing running shows {sorted(idle)}, {sorted(cells)}")
    adb("shell", "input", "tap", *centre(cells["Walk"]))
    running("Walk", "a touch on Walk in the widget starting its timer")
    runs = widget("widget-running")
    PHONE.shot("widget-running")
    check(runs["orden_track_title"].get("text") == "Walk", f"the widget names {runs['orden_track_title'].get('text')} as running")
    adb("shell", "input", "tap", *centre(runs["orden_track_stop"]))
    running(None, "Stop in the widget stopping the timer")
    check("orden_track_stop" not in widget("widget-stopped"), "the widget still offers Stop once stopped")
    PHONE.front()
def every_screen_opens_and_closes() -> None:
    now()
    page = PHONE.page
    page.press("[data-track-tile=Walk]", hold=True)
    PHONE.stands("tile menu", "[data-sheet-menu]")
    PHONE.closes("[data-sheet-menu]")
    page.evaluate(LONG)
    tab("day")
    PHONE.stands("day", "[data-time-block]")
    page.press("[data-time-block] .body")
    PHONE.stands("block editor", f"{SHEET} [data-time-editor]")
    page.press("[data-time-editor] button.clock")
    PHONE.stands("time wheels", "[data-clock-sheet]")
    check(keys_top() is None, "correcting a block raised the keyboard on its own")
    PHONE.closes("[data-clock-sheet]")
    PHONE.closes(SHEET)
    check(page.evaluate(there("[data-track=day]")), "Back from a sheet left the Day screen")
    page.press("[data-phone-you]")
    PHONE.stands("settings", SETTINGS)
    page.press("[data-track-activities] button")
    PHONE.stands("activities", "[data-track-activities-page]")
    check(keys_top() is None, "Activities and goals raised the keyboard on its own")
    PHONE.closes("[data-track-activities-page]")
    PHONE.closes(SETTINGS)
def a_block_is_added_from_the_day() -> None:
    now()
    tab("day")
    page = PHONE.page
    before = page.evaluate(f"{TIME}.spans.length")
    page.press("[data-time-add]")
    page.shows(f"{SHEET} [role=option]", "the activities to add")
    page.wait_for(f"!document.querySelector('{SHEET}').getAnimations().length", "the sheet at rest")
    page.press(f"{SHEET} [role=option]")
    page.wait_for(f"{TIME}.spans.length === {before + 1}", "a block added from the + that ends the day", 15)
    page.leaves(SHEET, "the sheet once the block is added")
def stats_reach_every_page_whichever_way_the_phone_is_held() -> None:
    now()
    page = PHONE.page
    try:
        for rotation in ("0", "1", "3"):
            wide = "innerWidth < innerHeight" if rotation == "0" else "innerWidth > innerHeight"
            PHONE.settles(wide, f"rotation {rotation}", rotation)
            shape = "" if rotation == "0" else f"turned to {rotation}"
            def screen(name: str, shown: str) -> None:
                page.shows(shown, name)
                time.sleep(1)
                PHONE.look(name, shape)
                for one in page.evaluate(SIDES):
                    wrong(f"{one!r} stands under a side inset at {name} {shape}")
            tab("stats")
            page.press("[data-track-range=day]")
            was = page.evaluate(TITLE)
            page.press("[data-track-step-before]")
            page.wait_for(f"{TITLE} === 'Yesterday'", f"a step back from {was}")
            if not page.evaluate(there("[data-track-untracked][aria-checked=true]")):
                page.press("[data-track-untracked]")
            page.wait_for(
                "Number(document.querySelector('[data-track-total]')?.dataset.trackUntrackedMs) >= 3600000", "yesterday's untracked hour"
            )
            screen("stats", "[data-track-total]")
            page.press("[data-track-places] button")
            screen("where time went", f"{PLACES} [data-track-place]")
            PHONE.closes(PLACES)
            page.press("[data-track-range=year]")
            page.wait_for(f"/^\\d{{4}}$/.test({TITLE})", "Year named by its year")
            if rotation == "0":
                tab("day")
            page.press("[data-track-timeline-open]")
            screen("timeline", f"{TIMELINE} [data-time-schedule]")
            PHONE.closes(TIMELINE)
    finally:
        PHONE.settles("innerWidth < innerHeight", "turned back", "0")
def the_time_is_saved_out_and_read_back() -> None:
    now()
    page = PHONE.page
    page.press("[data-phone-you]")
    page.shows(SETTINGS)
    page.press("[data-track-keep=json]")
    PHONE.saves_out("the time as JSON", "save-json", r"Time.*\.json", '"orden-time"')
    told = lambda words: f"document.querySelector('[data-track-told]')?.textContent.trim().startsWith('{words}')"
    PHONE.sees(told("Saved"), "the page saying that the time was saved")
    page.press("[data-track-keep=import]")
    if check(until(20, lambda: phone_kit.on_top("documentsui"), 1), "Import opened no system file screen"):
        time.sleep(2)
        if check(PHONE.pressed_on_screen("open-json", lambda one: re.fullmatch(r"Time.*\.json", one.get("text", "")) is not None), "the saved time is not offered to import"):
            PHONE.sees(told("Imported"), "the saved time read back", 40)
        else:
            PHONE.back()
    PHONE.returned("the file screen")
    PHONE.closes(SETTINGS)
def a_link_and_the_dark() -> None:
    now()
    PHONE.linked("orden-track://day", there("[data-track=day]"), "Day")
    PHONE.night(True)
    try:
        PHONE.stands("dark day", "[data-track=day]")
        tab("now")
        PHONE.stands("dark now", "[data-track=now]")
    finally:
        PHONE.night(False)
def a_running_timer_lives_on() -> None:
    now()
    PHONE.page.press("[data-track-tile=Walk]")
    running("Walk", "a timer running before its page dies")
    PHONE.outlives_its_page()
    now()
    running("Walk", "the timer still running once the page was drawn again")
    PHONE.steps_out(kept)
def a_long_day_opens_at_its_end_and_is_flung() -> None:
    now()
    tab("day")
    page = PHONE.page
    page.press("[data-track-before]")
    page.wait_for("document.querySelectorAll('[data-time-block]').length > 20", "the day before, full of blocks")
    PHONE.sees(LAST_SEEN, "the day before opening at its last block")
    page.evaluate("document.querySelector('[data-track-pane=day]').scrollTop = 0")
    PHONE.flung("a day of a thousand blocks")
def opens_and_closes() -> None:
    PHONE.page.press("[data-time-block] .body")
    PHONE.page.shows(f"{SHEET} [data-time-editor]")
    PHONE.back()
    PHONE.page.leaves(SHEET, "Back closing the block editor")
def seed(worker: harness.Worker) -> None:
    SEEDED["token"] = worker.account(EMAIL)
    harness.request("/v1/settings", SEEDED["token"], {"look": LOOK}, "PATCH")
def steps(worker: harness.Worker) -> None:
    signs_in(worker)
    PHONE.step(PHONE.follows_look, SEEDED["token"])
    for step in (
        timers_start_switch_and_stop,
        activities_reach_the_server,
        the_quick_settings_tile_starts_and_stops,
        the_home_screen_widget_starts_and_stops,
        every_screen_opens_and_closes,
        a_block_is_added_from_the_day,
        stats_reach_every_page_whichever_way_the_phone_is_held,
        the_time_is_saved_out_and_read_back,
        a_link_and_the_dark,
        a_running_timer_lives_on,
        a_long_day_opens_at_its_end_and_is_flung,
        PHONE.starts,
    ):
        PHONE.step(step)
    PHONE.step(PHONE.shaped, "now", kept, now)
    if phone_kit.NIGHT:
        PHONE.again()
        now()
        PHONE.page.press("[data-track-stop]")
        running(None, "nothing running for the night's measures")
        tab("day")
        PHONE.step(PHONE.memory, opens_and_closes)
        PHONE.step(PHONE.background, PHONE.asked)
    PHONE.step(PHONE.released)
if __name__ == "__main__":
    sys.exit(PHONE.run(steps, seed, "Orden Track on a phone: timers from the page, the notification, the tile and the widget, and every screen"))
