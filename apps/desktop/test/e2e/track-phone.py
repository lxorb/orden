import json
import re
import sys
import time
from typing import Any
import harness
import phone_kit
from phone_kit import adb

EMAIL = "wren@example.com"
ROWS = 1000
TIME = "window.ordenTime"
FIRST = "[data-sign-in]"
MAIL = f"{FIRST} input[type=email]"
DIGIT = f"{FIRST} .digits input"
NAME = "[data-track-sheet] input"
HOLD = "(async () => { window.ordenTime = await window.ordenApp.time(); return true })()"
KEPT = (
    "(async () => { const held = await window.ordenApp.time();"
    " const running = held.running[0] ? held.activity(held.running[0].activity)?.name ?? null : null;"
    " return JSON.stringify([document.querySelector('[data-track]')?.dataset.track ?? null, running]) })()"
)
LONG = f"""(() => {{
  const reading = {TIME}.activities.find((one) => one.name === 'Reading').id
  const walk = {TIME}.activities.find((one) => one.name === 'Walk').id
  const day = new Date()
  day.setHours(0, 0, 0, 0)
  const from = day.getTime() - 24 * 3600000
  for (let at = 0; at < {ROWS}; at++) {{
    const start = from + at * 60000
    {TIME}.addSpan({{ start, end: start + 60000, activity: at % 2 ? walk : reading, source: 'manual' }})
  }}
  const now = Date.now()
  const base = Math.max(day.getTime(), now - 2 * 3600000)
  const half = base + Math.floor((now - 60000 - base) / 2)
  {TIME}.addSpan({{ start: base, end: half, activity: reading, source: 'manual' }})
  {TIME}.addSpan({{ start: half, end: now - 60000, activity: walk, source: 'manual' }})
  return {TIME}.spans.length
}})()"""
SEEN = f"""(() => {{
  const day = new Date()
  day.setHours(0, 0, 0, 0)
  const H = 3600000
  {TIME}.addSpan({{ start: day.getTime() - 4 * H, end: day.getTime() - 3 * H, activity: null, source: 'manual' }})
  {TIME}.addSpan({{ start: day.getTime() - 3 * H, end: day.getTime() - 2 * H, source: 'site', place: 'example.com', label: 'Example' }})
  return {TIME}.spans.length
}})()"""
RANGES_FIT = "(() => { const one = document.querySelector('[data-track-range]')?.parentElement; return one ? [one.scrollWidth, one.clientWidth] : [0, 0] })()"
LAST_SEEN = """(() => {
  const pane = document.querySelector('[data-track-pane=day]')
  const last = [...(pane?.querySelectorAll('[data-time-block]') ?? [])].filter((one) => !one.closest('[inert]')).at(-1)
  if (!pane || !last) return null
  const block = last.getBoundingClientRect()
  const view = pane.getBoundingClientRect()
  return [block.top, block.bottom, view.top, view.top + pane.clientHeight].map(Math.round)
})()"""
TITLE = "(document.querySelector('[data-track-title]')?.textContent.trim() ?? '')"
SIDES = """(() => {
  const root = getComputedStyle(document.documentElement)
  const left = parseFloat(root.getPropertyValue('--inset-left')) || 0
  const right = innerWidth - (parseFloat(root.getPropertyValue('--inset-right')) || 0)
  const taps = 'button, a[href], input:not([type=hidden]), [role=button], [role=tab], [role=radio], [role=switch]'
  return [...document.querySelectorAll(taps)].flatMap((one) => {
    const box = one.getBoundingClientRect()
    if (!box.width || !box.height || one.closest('[inert], [aria-hidden=true]')) return []
    const middle = box.left + box.width / 2
    if (middle >= left && middle <= right) return []
    return [`${(one.getAttribute('aria-label') || one.textContent || one.tagName).trim().slice(0, 30)} centred at ${Math.round(middle)} of ${innerWidth}, insets ${left} and ${innerWidth - right}`]
  })
})()"""
LOOK = {"theme": "default", "scheme": "system", "values": {"*": {"accent": "red"}}, "css": ""}
RED = ("#c01c28", "#f2555a")
PINK = ("#c4287f", "#e56ba8")
ACCENT = "getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()"
TILE = "so.orden.Orden.TrackTile"
WIDGET = "so.orden.Orden.TrackWidget"
KNOWN: dict[str, str] = {}
PHONE = phone_kit.Phone(__file__, "track", known=KNOWN, ready="!!window.ordenApp && !!window.ordenApp.time")
say, wrong = PHONE.say, PHONE.wrong
SEEDED: dict[str, str] = {}
def typed(words: str, into: str, what: str) -> None:
    page = PHONE.page
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    page.press(into)
    if phone_kit.keys_come(15) is None:
        raise SystemExit(f"{what}: the keyboard never came up")
    adb("shell", "input", "text", words)
    page.wait_for(f"document.querySelector({json.dumps(into)})?.value === {json.dumps(words)}", what, 30)
def opens_and_closes() -> None:
    page = PHONE.page
    page.press("[data-tab=day]")
    page.wait_for("!!document.querySelector('[data-track=day]')", "Day")
    page.press("[data-time-block] .body")
    page.wait_for("!!document.querySelector('[data-track-sheet] [data-time-editor]')", "the block editor")
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    for _ in range(3):
        PHONE.back()
        try:
            page.wait_for("!document.querySelector('[data-track-sheet]')", "Back closing the block editor", 6)
            return
        except SystemExit:
            continue
    raise SystemExit("three presses of Back did not close the block editor")
def kept() -> str:
    return str(PHONE.page.evaluate(KEPT))
def running(name: str | None, what: str) -> None:
    held = "null" if name is None else json.dumps(name)
    PHONE.page.wait_for(
        f"({TIME}.running[0] ? {TIME}.activity({TIME}.running[0].activity)?.name ?? null : null) === {held}", what
    )
def asks_code(worker: harness.Worker) -> str:
    page = PHONE.page
    already = len(worker.written())
    typed(EMAIL, MAIL, "the email address typed on the first screen")
    PHONE.above_keys("2-email", MAIL, [])
    PHONE.in_every_shape("2-email", MAIL, [f"{FIRST} .go"], tight=True)
    adb("shell", "input", "keyevent", "66")
    code = worker.waits_for_mail(EMAIL, r"(\d{6}) is your Orden code", "the sign-in code", already).group(1)
    page.wait_for(f"!!document.querySelector({json.dumps(DIGIT)})", "the code boxes")
    time.sleep(1)
    PHONE.look("code")
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    page.press(DIGIT)
    if phone_kit.keys_come(15) is None:
        raise SystemExit("the keyboard never came up over the code boxes")
    PHONE.above_keys("3-code", DIGIT, [])
    PHONE.in_every_shape("3-code", DIGIT, [])
    return code
def signs_in(worker: harness.Worker) -> None:
    page = PHONE.page
    page.wait_for(f"!!window.ordenApp && !!document.querySelector({json.dumps(MAIL)})", "the first screen", 120)
    say(f"the web view: {page.evaluate('navigator.userAgent')}")
    time.sleep(2)
    PHONE.shot("1-first")
    if page.evaluate(f"document.querySelector({json.dumps(FIRST)}).getAttribute('aria-label')") != "Orden Track":
        wrong("the first screen does not say which app it is")
    carried = page.evaluate("['workspace', 'terminals', 'chats', 'search'].filter((one) => one in window.ordenApp)")
    if carried:
        wrong(f"this is not the Orden Track build: it carries {carried}")
    PHONE.look("first screen")
    code = asks_code(worker)
    adb("shell", "input", "text", code)
    page.wait_for("!!document.querySelector('[data-track=now]')", "Now after six digits typed at once", 90)
    page.evaluate(HOLD)
    page.wait_for(f"{TIME}.ready", "the time store")
    page.wait_for("window.ordenApp.account.syncable", "the account settled")
def adds(name: str) -> None:
    page = PHONE.page
    page.press("[data-track-add]")
    page.wait_for(f"!!document.querySelector({json.dumps(NAME)})", "the sheet that names a new activity")
    time.sleep(1)
    typed(name, NAME, f"{name} typed as a new activity")
    PHONE.above_keys(f"sheet-{name.lower()}", NAME, ["[data-track-sheet]"])
    adb("shell", "input", "keyevent", "66")
    running(name, f"{name} running")
    PHONE.keys_down(f"after naming {name}")
def times() -> None:
    page = PHONE.page
    page.press("[data-track-add]")
    page.wait_for(f"!!document.querySelector({json.dumps(NAME)})", "the sheet that names an activity, to turn")
    PHONE.in_every_shape("4-name", NAME, [])
    PHONE.keys_down("after turning the sheet")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-track-sheet]')", "Back closing the sheet")
    adds("Reading")
    adds("Walk")
    if page.evaluate(f"{TIME}.running.length") != 1:
        wrong("switching left two timers running")
    page.press('[data-track-tile="Reading"]')
    running("Reading", "a touch on a tile switching the timer")
    time.sleep(1)
    PHONE.shot("4-now")
    PHONE.look("now")
    shown()
    page.press('[data-track-tile="Reading"]')
    running("Reading", "a timer running again")
    page.press("[data-track-stop]")
    running(None, "stopped on the page")
    time.sleep(3)
    if phone_kit.notified(PHONE.package, "Reading"):
        wrong("the timer stopped on the page and its notification stayed")
def shown() -> None:
    until = time.monotonic() + 30
    while time.monotonic() < until and not phone_kit.notified(PHONE.package, "Reading"):
        time.sleep(1)
    if not phone_kit.notified(PHONE.package, "Reading"):
        wrong("a running timer shows no notification with the activity's name")
        return
    if not phone_kit.notified(PHONE.package, "Reading", "Stop"):
        wrong("the running timer's notification offers no Stop")
        return
    if phone_kit.shade_press("Stop", PHONE.shots):
        say("Stop pressed in the notification shade")
    elif phone_kit.broadcast(PHONE.package, "TrackReceiver", "so.orden.Orden.track.STOP"):
        say("the shade could not be read, so Stop was sent as the notification's own broadcast")
    else:
        wrong("Stop could neither be pressed in the shade nor sent as its broadcast")
        return
    try:
        running(None, "Stop in the notification stopping the timer on the page")
    except SystemExit as gave:
        wrong(str(gave))
        return
    time.sleep(2)
    if phone_kit.notified(PHONE.package, "Reading"):
        wrong("Stop in the notification left the notification up")
drawn = PHONE.drawn
centre = phone_kit.centre
def part(nodes: list[dict[str, str]], name: str) -> dict[str, str] | None:
    return next((one for one in nodes if one.get("resource-id", "").endswith(f":id/{name}")), None)
def said(nodes: list[dict[str, str]], words: str) -> dict[str, str] | None:
    return next((one for one in nodes if words in (one.get("text", ""), one.get("content-desc", ""))), None)
def front() -> None:
    adb("shell", "am", "start", "-W", "-n", f"{PHONE.package}/{phone_kit.ACTIVITY}")
    time.sleep(2)
def tile() -> None:
    component = f"{PHONE.package}/{TILE}"
    adb("shell", "cmd", "statusbar", "add-tile", component, check=False)
    time.sleep(3)
    adb("shell", "cmd", "statusbar", "click-tile", component, check=False)
    try:
        running("Reading", "a touch on the Track tile starting the activity that ran last")
    except SystemExit as gave:
        wrong(str(gave))
        return
    adb("shell", "cmd", "statusbar", "collapse")
    shown = time.monotonic() + 20
    while time.monotonic() < shown and not phone_kit.notified(PHONE.package, "Reading"):
        time.sleep(1)
    if not phone_kit.notified(PHONE.package, "Reading"):
        wrong("the timer the tile started shows no notification")
    tiled("Reading", "2", "1-running")
    adb("shell", "cmd", "statusbar", "click-tile", component, check=False)
    try:
        running(None, "a second touch on the Track tile stopping the timer")
    except SystemExit as gave:
        wrong(str(gave))
    adb("shell", "cmd", "statusbar", "collapse")
    tiled("Track", "1", "2-stopped")
    front()
def tiled(label: str, state: str, name: str) -> None:
    adb("shell", "cmd", "statusbar", "expand-settings")
    time.sleep(4)
    told = adb("shell", "dumpsys", "activity", "service", "com.android.systemui/.SystemUIService", check=False)
    adb("shell", "cmd", "statusbar", "collapse")
    (PHONE.shots / f"tile-{name}.txt").write_text(told, encoding="utf-8")
    ours = re.findall(rf"QSTile\$State\[spec=custom\({re.escape(PHONE.package)}/{re.escape(TILE)}\),[^\n]*", told)
    seen = [(re.search(r",label=([^,]*),", one), re.search(r",state=(\d+),", one)) for one in ours]
    held = {(said.group(1), at.group(1)) for said, at in seen if said and at}
    say(f"the Track tile in the opened quick settings: {sorted(held)}")
    if (label, state) not in held:
        wrong(f"the opened quick settings show the Track tile as {sorted(held)}, not {label!r} in state {state}")
def placed() -> bool:
    adb("shell", "input", "keyevent", "3")
    time.sleep(3)
    wide, tall = phone_kit.screen()
    middle = [str(wide // 2), str(tall // 2)]
    adb("shell", "input", "swipe", *middle, *middle, "1500")
    time.sleep(2)
    menu = said(drawn("widget-0-menu"), "Widgets")
    if menu is None:
        say("the home screen offers no Widgets to long press")
        return False
    adb("shell", "input", "tap", *centre(menu))
    time.sleep(3)
    nodes = drawn("widget-1-picker")
    search = next((one for one in nodes if "search" in one.get("resource-id", "").lower() and one.get("clickable") == "true"), None) or said(nodes, "Search")
    if search is not None:
        adb("shell", "input", "tap", *centre(search))
        time.sleep(2)
        adb("shell", "input", "text", "Track")
        time.sleep(3)
        nodes = drawn("widget-2-found")
    preview = part(nodes, "orden_track_title") or part(nodes, "widget_preview")
    if preview is None:
        header = said(nodes, "Orden Track")
        if header is None:
            say("the widget picker does not list Orden Track")
            return False
        adb("shell", "input", "tap", *centre(header))
        time.sleep(3)
        nodes = drawn("widget-3-opened")
        preview = part(nodes, "orden_track_title") or part(nodes, "widget_preview")
    if preview is None:
        say("the widget picker shows no preview of the Track widget to drag")
        return False
    adb("shell", "input", "draganddrop", *centre(preview), str(wide // 2), str(tall // 3), "1500")
    time.sleep(4)
    bound = f"{PHONE.package}/{WIDGET}" in adb("shell", "dumpsys", "appwidget", check=False).split("Widgets:", 1)[-1]
    if not bound:
        say("the Track widget dragged to the home screen was not bound there")
    return bound
def widget(what: str) -> tuple[str, list[str], dict[str, str] | None, dict[str, str] | None]:
    adb("shell", "input", "keyevent", "3")
    time.sleep(3)
    nodes = drawn(f"widget-{what}")
    title = part(nodes, "orden_track_title")
    cells = [one.get("text", "") for at in range(8) if (one := part(nodes, f"orden_track_cell_{at}"))]
    return (title or {}).get("text", ""), cells, part(nodes, "orden_track_stop"), next(
        (one for one in nodes if one.get("text") == "Walk" and "orden_track_cell_" in one.get("resource-id", "")), None
    )
def looks() -> None:
    for light in ("light", "dark"):
        PHONE.night(light == "dark")
        adb("shell", "input", "keyevent", "3")
        time.sleep(3)
        PHONE.shot(f"widget-{light}")
        adb("shell", "cmd", "statusbar", "expand-notifications")
        time.sleep(3)
        PHONE.shot(f"notice-{light}")
        adb("shell", "cmd", "statusbar", "collapse")
        time.sleep(2)
    PHONE.night(False)
    adb("shell", "input", "keyevent", "3")
    time.sleep(3)
def widgets() -> None:
    if not placed():
        wrong("the Track widget could not be put on the home screen")
        front()
        return
    title, cells, stop, walk = widget("4-idle")
    say(f"the widget, nothing running: {title!r}, {cells}")
    if "Reading" not in cells or "Walk" not in cells:
        wrong(f"the widget does not show the activities: {cells}")
    if stop is not None:
        wrong("the widget offers Stop with nothing running")
    if walk is None:
        wrong("the widget has no Walk to touch")
        front()
        return
    adb("shell", "input", "tap", *centre(walk))
    try:
        running("Walk", "a touch on Walk in the widget starting its timer on the page")
    except SystemExit as gave:
        wrong(str(gave))
        front()
        return
    title, cells, stop, walk = widget("5-running")
    say(f"the widget, Walk running: {title!r}, {cells}")
    if title != "Walk":
        wrong(f"the widget does not name the running activity: {title!r}")
    if stop is None:
        wrong("the widget offers no Stop while a timer runs")
        front()
        return
    looks()
    stop = part(drawn("widget-5-shot"), "orden_track_stop") or stop
    adb("shell", "input", "tap", *centre(stop))
    try:
        running(None, "Stop in the widget stopping the timer on the page")
    except SystemExit as gave:
        wrong(str(gave))
    title, cells, stop, walk = widget("6-stopped")
    if stop is not None or title == "Walk":
        wrong(f"the widget still shows a timer after Stop: {title!r}")
    front()
def held(selector: str) -> None:
    said = PHONE.page.evaluate(
        f"(() => {{ const one = document.querySelector({json.dumps(selector)}); if (!one) return null;"
        " const rect = one.getBoundingClientRect();"
        " return JSON.stringify([rect.left + rect.width / 2, rect.top + rect.height / 2, devicePixelRatio]) })()"
    )
    if not said:
        raise SystemExit(f"nothing to hold at {selector}")
    across, down, ratio = json.loads(said)
    at = [str(int(across * ratio)), str(int(down * ratio))]
    adb("shell", "input", "swipe", *at, *at, "900")
def no_keys(what: str) -> None:
    time.sleep(1)
    if phone_kit.keys_top() is not None:
        wrong(f"{what} raised the keyboard on its own")
        PHONE.keys_down(what)
def screens() -> None:
    page = PHONE.page
    held('[data-track-tile="Walk"]')
    page.wait_for("!!document.querySelector('[data-sheet-menu]')", "the menu of a held activity")
    time.sleep(1)
    PHONE.shot("4b-tile-menu")
    PHONE.look("tile menu")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-sheet-menu]')", "Back closing the menu of an activity")
    say(f"the day before holds {page.evaluate(LONG)} spans")
    page.evaluate("document.querySelector('[data-track-today]').scrollIntoView({ block: 'center' })")
    time.sleep(1)
    page.press("[data-track-today]")
    page.wait_for("!!document.querySelector('[data-track=day] [data-time-block]')", "Day with today's blocks")
    time.sleep(1)
    PHONE.shot("5-day")
    PHONE.look("day")
    page.press("[data-time-block] .body")
    page.wait_for("!!document.querySelector('[data-track-sheet] [data-time-editor]')", "the block editor")
    time.sleep(1)
    PHONE.shot("6-editor")
    PHONE.look("block editor")
    no_keys("the block editor")
    page.press("[data-time-editor] button.clock")
    page.wait_for("!!document.querySelector('[data-clock-sheet]')", "the time wheels")
    time.sleep(1)
    PHONE.shot("6b-time")
    PHONE.look("time wheels")
    no_keys("choosing a time")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-clock-sheet]')", "Back closing the time wheels")
    PHONE.keys_down("over the block editor")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-track-sheet]')", "Back closing the block editor")
    if page.evaluate("document.querySelector('[data-track]').dataset.track") != "day":
        wrong("Back from a sheet left the Day screen")
    page.press("[data-tab=stats]")
    page.wait_for("!!document.querySelector('[data-track-total]')", "Stats")
    time.sleep(1)
    PHONE.shot("7-stats")
    PHONE.look("stats")
    page.press("[data-phone-you]")
    page.wait_for("!!document.querySelector('[data-track-settings]')", "Settings")
    time.sleep(1)
    PHONE.shot("8-settings")
    PHONE.look("settings")
    page.evaluate("document.querySelector('[data-track-activities] button').scrollIntoView({ block: 'center' })")
    time.sleep(1)
    page.press("[data-track-activities] button")
    page.wait_for("!!document.querySelector('[data-track-activities-page]')", "Activities and goals")
    time.sleep(1)
    PHONE.shot("8b-activities")
    PHONE.look("activities")
    no_keys("Activities and goals")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-track-activities-page]')", "Back closing Activities and goals")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-track-settings]')", "Back closing Settings")
OWN = f"JSON.stringify({TIME}.spans.map((one) => one.id))"
OPTION = """((name) => {
  const one = [...document.querySelectorAll('[data-track-sheet] [role=option]')].find((row) => row.textContent.trim() === name)
  if (!one) return null
  const box = one.getBoundingClientRect()
  return JSON.stringify([box.left + box.width / 2, box.top + box.height / 2, devicePixelRatio])
})"""
def adds_from_the_day() -> None:
    page = PHONE.page
    page.press("[data-tab=day]")
    page.wait_for("!!document.querySelector('[data-track=day] [data-time-add]')", "Day ending in its +")
    walk = page.evaluate(f"{TIME}.activities.find((one) => one.name === 'Walk').id")
    for button, what in (("[data-time-add]", "the + that ends the day"), ("[data-time-gap]", "+ Add in a gap")):
        if not page.evaluate(f"!!document.querySelector({json.dumps(button)})"):
            say(f"Day shows no {what}")
            continue
        before = json.loads(page.evaluate(OWN))
        page.evaluate(
            f"document.querySelector({json.dumps(button)}).scrollIntoView({{ block: 'center', behavior: 'instant' }})"
        )
        page.press(button)
        page.wait_for(f"!!({OPTION})('Walk')", f"the activities sheet from {what}")
        page.wait_for(
            "!document.querySelector('[data-track-sheet]').getAnimations().length", f"the sheet from {what} at rest"
        )
        across, down, ratio = json.loads(page.evaluate(f"({OPTION})('Walk')"))
        adb("shell", "input", "tap", str(int(across * ratio)), str(int(down * ratio)))
        try:
            made = page.wait_for(
                f"{TIME}.spans.find((one) => !{json.dumps(before)}.includes(one.id) && one.activity === {json.dumps(walk)})?.id",
                f"a Walk block made from {what}",
                15,
            )
            page.wait_for(f"!!document.querySelector('[data-time-block=\"{made}\"]')", f"the block from {what} on the day")
            page.wait_for("!document.querySelector('[data-track-sheet]')", f"the sheet from {what} closed", 10)
        except SystemExit as gave:
            wrong(str(gave))
            PHONE.shot(f"5c-not-added-{'end' if button == '[data-time-add]' else 'gap'}")
            PHONE.back()
            page.wait_for("!document.querySelector('[data-track-sheet]')", f"Back closing the sheet from {what}", 10)
            continue
        PHONE.shot(f"5c-added-{'end' if button == '[data-time-add]' else 'gap'}")
def both_lights() -> None:
    page = PHONE.page
    PHONE.night(True)
    try:
        page.press("[data-tab=now]")
        page.wait_for("!!document.querySelector('[data-track=now]')", "Now")
        time.sleep(1)
        if not PHONE.look("now")["dark"]:
            wrong("the page does not hear that the phone went dark")
        PHONE.shot("9-dark-now")
        page.press("[data-tab=day]")
        page.wait_for("!!document.querySelector('[data-track=day]')", "Day")
        time.sleep(1)
        PHONE.look("day")
        PHONE.shot("10-dark-day")
    finally:
        PHONE.night(False)
def long_day() -> None:
    page = PHONE.page
    page.press("[data-tab=day]")
    page.wait_for("!!document.querySelector('[data-track=day]')", "Day")
    page.press("[data-track-before]")
    page.wait_for("document.querySelectorAll('[data-time-block]').length > 20", "the day before, full of blocks", 60)
    time.sleep(2)
    PHONE.shot("11-long-day")
    seen = PHONE.page.evaluate(LAST_SEEN)
    say(f"the last block of the day before, and the pane: {seen}")
    if not seen or seen[0] < seen[2] or seen[1] > seen[3]:
        wrong(f"the day before opened without its last block in view: {seen}")
    PHONE.page.evaluate("document.querySelector('[data-track-pane=day]').scrollTop = 0")
    PHONE.flung("a day of a thousand blocks")
def titled(was: str, what: str) -> str:
    PHONE.page.wait_for(f"{TITLE} !== {json.dumps(was)} && {TITLE} !== ''", what)
    return str(PHONE.page.evaluate(TITLE))
def stats_kinds() -> None:
    page = PHONE.page
    say(f"spans with an untracked hour and a website: {page.evaluate(SEEN)}")
    page.press("[data-tab=stats]")
    page.wait_for("!!document.querySelector('[data-track-total]')", "Stats")
    keep("[data-track-range=day]")
    title = titled("", "the day's title")
    keep("[data-track-step-before]")
    title = titled(title, "a touch on Before stepping to yesterday")
    if title != "Yesterday":
        wrong(f"one step back from today is titled {title!r}")
    keep("[data-track-untracked]")
    page.wait_for(
        "Number(document.querySelector('[data-track-total]')?.dataset.trackUntrackedMs) >= 3600000"
        " && !!document.querySelector('[data-track-row=Untracked]')",
        "yesterday's hour with no activity shown as untracked",
    )
    time.sleep(1)
    PHONE.shot("7b-untracked")
    PHONE.look("stats untracked")
    keep("[data-track-places] button")
    page.wait_for("!!document.querySelector('[data-track-places-page] [data-track-place]')", "where time went")
    time.sleep(1)
    PHONE.shot("7c-places")
    PHONE.look("where time went")
    page.press('[data-track-place="example.com"]')
    page.wait_for("!!document.querySelector('[data-sheet-menu]')", "Count as for a website")
    time.sleep(1)
    PHONE.shot("7d-count-as")
    PHONE.look("count as")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-sheet-menu]')", "Back closing Count as")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-track-places-page]')", "Back closing where time went")
    keep("[data-track-range=year]")
    title = titled("Yesterday", "a touch on Year")
    if not re.fullmatch(r"\d{4}", title):
        wrong(f"Year is titled {title!r}")
    time.sleep(1)
    wide, room = page.evaluate(RANGES_FIT)
    if wide > room + 1:
        wrong(f"the five ranges need {wide}px and have {room}px, so Custom is cut off")
    PHONE.shot("7e-year")
    PHONE.look("stats year")
    page.press("[data-tab=day]")
    page.wait_for("!!document.querySelector('[data-track=day]')", "Day")
    page.press("[data-track-timeline-open]")
    page.wait_for("!!document.querySelector('[data-track-timeline] [data-time-schedule]')", "the timeline of the day")
    time.sleep(1)
    PHONE.shot("7f-timeline")
    PHONE.look("timeline")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-track-timeline]')", "Back closing the timeline")
    PHONE.night(True)
    try:
        page.press("[data-tab=stats]")
        page.wait_for("!!document.querySelector('[data-track-total]')", "Stats")
        time.sleep(1)
        PHONE.shot("7g-year-dark")
        PHONE.look("stats year")
        keep("[data-track-places] button")
        page.wait_for("!!document.querySelector('[data-track-places-page] [data-track-place]')", "where time went")
        time.sleep(1)
        PHONE.shot("7h-places-dark")
        PHONE.back()
        page.wait_for("!document.querySelector('[data-track-places-page]')", "Back closing where time went")
        page.press("[data-tab=day]")
        page.wait_for("!!document.querySelector('[data-track=day]')", "Day")
        page.press("[data-track-timeline-open]")
        page.wait_for("!!document.querySelector('[data-track-timeline] [data-time-schedule]')", "the timeline")
        time.sleep(1)
        PHONE.shot("7i-timeline-dark")
        PHONE.look("timeline")
        PHONE.back()
        page.wait_for("!document.querySelector('[data-track-timeline]')", "Back closing the timeline")
    finally:
        PHONE.night(False)
def sides(where: str) -> None:
    PHONE.count("target under a side inset", where, PHONE.page.evaluate(SIDES))
def turned() -> None:
    page = PHONE.page
    page.press("[data-tab=stats]")
    page.wait_for("!!document.querySelector('[data-track-total]')", "Stats")
    for rotation in ("1", "3"):
        try:
            adb("shell", "settings", "put", "system", "accelerometer_rotation", "0")
            adb("shell", "settings", "put", "system", "user_rotation", rotation)
            PHONE.settles(lambda across, down: across > down, f"the page did not turn to rotation {rotation}")
            where = f"stats turned to {rotation}"
            PHONE.look(where)
            sides(where)
            PHONE.shot(f"12-stats-turned-{rotation}")
            title = str(page.evaluate(TITLE))
            keep("[data-track-range=month]")
            title = titled(title, f"a touch on Month, turned to {rotation}")
            keep("[data-track-step-before]")
            titled(title, f"a touch on Before, turned to {rotation}")
            keep("[data-track-range=year]")
            page.wait_for(f"/^\\d{{4}}$/.test({TITLE})", f"a touch on Year, turned to {rotation}")
            keep("[data-track-places] button")
            page.wait_for("!!document.querySelector('[data-track-places-page] [data-track-place]')", f"where time went, turned to {rotation}")
            time.sleep(1)
            PHONE.look(f"where time went turned to {rotation}")
            sides(f"where time went turned to {rotation}")
            PHONE.shot(f"12-places-turned-{rotation}")
            PHONE.back()
            page.wait_for("!document.querySelector('[data-track-places-page]')", "Back closing where time went")
            page.press("[data-track-timeline-open]")
            page.wait_for("!!document.querySelector('[data-track-timeline] [data-time-schedule]')", f"the timeline, turned to {rotation}")
            time.sleep(1)
            PHONE.look(f"timeline turned to {rotation}")
            sides(f"timeline turned to {rotation}")
            PHONE.shot(f"12-timeline-turned-{rotation}")
            PHONE.back()
            page.wait_for("!document.querySelector('[data-track-timeline]')", "Back closing the timeline")
        finally:
            adb("shell", "settings", "put", "system", "user_rotation", "0")
        PHONE.settles(lambda across, down: across < down, f"the page did not turn back from rotation {rotation}")
def told(start: str, what: str) -> str:
    said = PHONE.page.wait_for(
        f"(() => {{ const one = document.querySelector('[data-track-told]')?.textContent.trim() ?? ''; return one.startsWith({json.dumps(start)}) ? one : '' }})()",
        what,
        40,
    )
    return str(said)
def exported(node: dict[str, str]) -> bool:
    return node.get("text", "").startswith("Time") and node.get("text", "").endswith(".json")
def keep(selector: str) -> None:
    page = PHONE.page
    page.evaluate(f"document.querySelector({json.dumps(selector)}).scrollIntoView({{ block: 'center' }})")
    time.sleep(1)
    page.press(selector)
def keeps() -> None:
    page = PHONE.page
    page.press("[data-phone-you]")
    page.wait_for("!!document.querySelector('[data-track-settings]')", "Settings")
    keep("[data-track-keep=json]")
    PHONE.saves_out(
        "Export as JSON",
        "13-save",
        lambda one: one.startswith("Time") and one.endswith(".json"),
        '"orden-time"',
        lambda: told("Saved", "the export saved where the phone asked"),
    )
    keep("[data-track-keep=import]")
    if PHONE.picker("Import"):
        PHONE.shot("13-open")
        if PHONE.pressed_on_screen("13-open", exported):
            say(told("Imported", "the export picked again to import"))
        else:
            say("the file screen did not show the saved export to pick, so Import was only opened and closed")
            PHONE.back()
    until = time.monotonic() + 20
    while time.monotonic() < until and not PHONE.resumed():
        time.sleep(1)
    if not PHONE.resumed():
        wrong("Back from the file screen did not come back to Track")
        front()
    time.sleep(1)
    PHONE.look("settings data")
    PHONE.shot("13-data")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-track-settings]')", "Back closing Settings")
def reaches(worker: harness.Worker) -> None:
    until = time.monotonic() + 90
    names: list[str] = []
    while time.monotonic() < until and "Walk" not in names:
        time.sleep(3)
        said = harness.request("/v2/time?since=0", SEEDED["token"])
        names = [one["value"].get("name", "") for one in said.get("entries", []) if one.get("kind") == "activity"]
    say(f"the server's activities: {sorted(set(names))}")
    if "Walk" not in names or "Reading" not in names:
        wrong("the activities made on the phone never reached the server")
def now() -> None:
    page = PHONE.page
    page.wait_for("!!window.ordenApp && !!document.querySelector('[data-track]')", "the app", 120)
    page.evaluate(HOLD)
    page.wait_for(f"{TIME}.ready", "the time store")
    page.press("[data-tab=now]")
    page.wait_for("!!document.querySelector('[data-track=now]')", "Now")
    time.sleep(1)
def seed(worker: harness.Worker) -> None:
    SEEDED["token"] = worker.account(EMAIL)
    harness.request("/v1/settings", SEEDED["token"], {"look": LOOK}, "PATCH")
def held_look(field: str, want: str, what: str) -> None:
    until = time.monotonic() + 60
    look: dict[str, Any] = {}
    while time.monotonic() < until:
        look = harness.request("/v1/settings", SEEDED["token"]).get("settings", {}).get("look") or {}
        said = look.get("values", {}).get("*", {}).get("accent") if field == "accent" else look.get(field)
        if said == want:
            say(f"the account holds {field} {want} {what}")
            return
        time.sleep(2)
    wrong(f"{what}, the account still holds {look}")
def worn_again(look: dict[str, Any], worn: str, what: str) -> None:
    adb("shell", "input", "keyevent", "3")
    time.sleep(2)
    harness.request("/v1/settings", SEEDED["token"], {"look": look}, "PATCH")
    front()
    try:
        PHONE.page.wait_for(worn, what, 30)
    except SystemExit as gave:
        wrong(f"Track came back to the front without the account's new look: {gave}")
def follows_the_account() -> None:
    page = PHONE.page
    try:
        page.wait_for(f"{json.dumps(RED)}.includes({ACCENT})", "the account's red accent after signing in", 60)
    except SystemExit as gave:
        wrong(f"Track does not wear the account's accent: {gave}")
    PHONE.shot("3-account-look")
    page.press("[data-phone-you]")
    page.wait_for("!!document.querySelector('[data-phone-scheme=dark]')", "the appearance choices in Settings")
    time.sleep(1)
    page.press('[data-phone-you-page] [aria-label="Blue"]')
    held_look("accent", "blue", "once Blue was pressed in Track's Settings")
    page.press("[data-phone-scheme=dark]")
    held_look("scheme", "dark", "once Dark was pressed in Track's Settings")
    page.press("[data-phone-scheme=system]")
    held_look("scheme", "system", "once System was pressed again")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-track-settings]')", "Back closing Settings")
    tinted = "document.documentElement.hasAttribute('data-tinted')"
    glass = {"theme": "glass", "scheme": "system", "values": {"*": {"accent": "pink"}, "glass": {"tint": 40}}, "css": ""}
    worn_again(glass, f"{tinted} && {json.dumps(PINK)}.includes({ACCENT})", "Glass with pink, picked elsewhere")
    time.sleep(1)
    PHONE.shot("3-account-glass")
    PHONE.look("now in Glass")
    worn_again(LOOK, f"!{tinted} && {json.dumps(RED)}.includes({ACCENT})", "Classic with red, picked elsewhere")
    page.press("[data-tab=now]")
def steps(worker: harness.Worker) -> None:
    signs_in(worker)
    follows_the_account()
    PHONE.follows_look(SEEDED["token"])
    times()
    reaches(worker)
    tile()
    widgets()
    now()
    screens()
    adds_from_the_day()
    stats_kinds()
    turned()
    keeps()
    PHONE.linked("orden-track://day", "document.querySelector('[data-track]')?.dataset.track === 'day'", "Day")
    both_lights()
    PHONE.page.press("[data-tab=now]")
    PHONE.page.wait_for("!!document.querySelector('[data-track=now]')", "Now")
    PHONE.page.press('[data-track-tile="Walk"]')
    running("Walk", "a timer running before Back")
    PHONE.outlives_its_page()
    now()
    running("Walk", "the timer still running once the page was drawn again")
    PHONE.steps_out(kept)
    long_day()
    PHONE.starts()
    now()
    PHONE.shaped("now", kept, now)
    if phone_kit.NIGHT:
        PHONE.page.press("[data-track-stop]")
        running(None, "stopped before the night's measures")
        PHONE.memory(opens_and_closes)
        PHONE.background(PHONE.asked)
    PHONE.released()
def main() -> int:
    return PHONE.run(
        steps,
        seed,
        "Orden Track on a phone: signed in, a timer started, switched and stopped, every screen held to the gates",
    )
if __name__ == "__main__":
    sys.exit(main())
