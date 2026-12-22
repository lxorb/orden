import json
import os
from pathlib import Path
from typing import Any

os.environ["ORDEN_APP"] = "track"
os.environ["TAURI_ENV_PLATFORM"] = "android"
import harness  # noqa: E402
from harness import Drive  # noqa: E402
from playwright.sync_api import Browser  # noqa: E402
OWN_MARK = json.loads((harness.APP / "src" / "lib" / "sign-in" / "src" / "tiles.json").read_text(encoding="utf-8"))["track"]["path"]

FOLDER = harness.APP / "dist-track"
harness.build(FOLDER)
DRIVE = Drive(__file__, folder=FOLDER)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
PHONE_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Mobile Safari/537.36"
)
USER = {"id": "u1", "email": "wren@example.com", "name": "Wren", "syncVersion": 2}
TIME = "window.ordenTime"
SMALL = """() => [...document.querySelectorAll('button, a[href], input, [role=tab], [role=switch], [role=radio]')]
  .filter((one) => one.offsetParent !== null && !one.closest('[aria-hidden=true]') && one.tabIndex !== -1)
  .map((one) => [one.getAttribute('aria-label') || one.textContent.trim().slice(0, 24) || one.tagName,
    Math.round(one.getBoundingClientRect().width), Math.round(one.getBoundingClientRect().height)])
  .filter(([, wide, tall]) => wide < 48 || tall < 48)"""
NAMELESS = """() => [...document.querySelectorAll('button, [role=tab], [role=switch], [role=radio], input')]
  .filter((one) => one.offsetParent !== null && !one.closest('[aria-hidden=true]'))
  .filter((one) => !(one.getAttribute('aria-label') || one.textContent.trim() || one.getAttribute('placeholder')))
  .map((one) => one.outerHTML.slice(0, 80))"""
SWIPE = """([from, to]) => {
  const node = document.querySelector('[data-track-day]')
  const at = (x, y) => new Touch({ identifier: 1, target: node, clientX: x, clientY: y })
  node.dispatchEvent(new TouchEvent('touchstart', { touches: [at(from, 400)], changedTouches: [at(from, 400)], bubbles: true }))
  for (const step of [0.25, 0.5, 0.75, 1]) {
    const x = from + (to - from) * step
    node.dispatchEvent(new TouchEvent('touchmove', { touches: [at(x, 403)], changedTouches: [at(x, 403)], bubbles: true, cancelable: true }))
  }
  node.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [at(to, 406)], bubbles: true }))
}"""
TYPING = "!!document.activeElement?.matches('input, textarea')"
PULL = """() => {
  const node = document.querySelector('[data-track-pane]')
  const at = (y) => new Touch({ identifier: 2, target: node, clientX: 180, clientY: y })
  node.dispatchEvent(new TouchEvent('touchstart', { touches: [at(120)], changedTouches: [at(120)], bubbles: true }))
  node.dispatchEvent(new TouchEvent('touchmove', { touches: [at(320)], changedTouches: [at(320)], bubbles: true }))
  node.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [at(320)], bubbles: true }))
}"""
PHONE = """
window.ordenPhone = { states: [], asked: '[]', link: '' }
window.__ORDEN_SYSTEM__ = {
  askForTheFrame() { setTimeout(() => window.__ordenFrame && window.__ordenFrame('word'), 0) },
  trackState(said, json) { if (said === 'word') window.ordenPhone.states.push(JSON.parse(json)) },
  trackTaken(said) { const held = window.ordenPhone.asked; window.ordenPhone.asked = '[]'; return said === 'word' ? held : '[]' },
  handed(said) { const link = window.ordenPhone.link; window.ordenPhone.link = ''; return JSON.stringify({ command: '', open: '', tick: '', link }) },
  handOut(said, name, mime, base64) { window.ordenPhone.out = { name, mime, text: new TextDecoder().decode(Uint8Array.from(atob(base64), (one) => one.charCodeAt(0))) }; setTimeout(() => window.__ordenHandedOut && window.__ordenHandedOut(true), 0); return said === 'word' },
}
"""
LAST = "window.ordenPhone.states[window.ordenPhone.states.length - 1]"
class Server:
    def __init__(self) -> None:
        self.entries: dict[str, dict[str, Any]] = {}
        self.next = 1
        self.asked: list[str] = []
    def answer(self, route: Any) -> None:
        request = route.request
        path = request.url.split("orden.so", 1)[1]
        self.asked.append(f"{request.method} {path.split('?')[0]}")
        body = json.loads(request.post_data or "{}") if request.method == "POST" else {}
        if request.method == "OPTIONS":
            self.reply(route, {}, 204)
        elif path == "/v1/auth/code":
            self.reply(route, {"ok": True, "resendIn": 30})
        elif path == "/v1/auth/verify":
            right = body.get("code") == "246810" and body.get("email") == USER["email"]
            self.reply(route, {"token": "drive", "user": USER} if right else {"error": "that code is not right"}, 200 if right else 400)
        elif path == "/v1/me":
            self.reply(route, {"user": USER})
        elif path == "/v1/spaces":
            self.reply(route, {"spaces": [], "deleted": []})
        elif path.startswith("/v2/time") and request.method == "POST":
            for change in body.get("changes", []):
                self.entries[f"{change['kind']}:{change['id']}"] = {**change, "seq": self.next, "at": self.next}
                self.next += 1
            self.reply(route, {"cursor": self.next - 1})
        elif path.startswith("/v2/time"):
            since = int(path.split("since=")[1]) if "since=" in path else 0
            page = sorted((one for one in self.entries.values() if one["seq"] > since), key=lambda one: one["seq"])
            self.reply(route, {"entries": page, "cursor": page[-1]["seq"] if page else since, "more": False})
        else:
            self.reply(route, {}, 404)
    def reply(self, route: Any, body: object, status: int = 200) -> None:
        route.fulfill(
            status=status,
            content_type="application/json",
            headers={
                "access-control-allow-origin": "*",
                "access-control-allow-headers": "*",
                "access-control-allow-methods": "*",
            },
            body="" if status == 204 else json.dumps(body),
        )
    def held(self, kind: str) -> list[dict[str, Any]]:
        return [one for one in self.entries.values() if one["kind"] == kind and one["value"] is not None]
def contrast(one: str, other: str) -> float:
    def lit(hex: str) -> float:
        parts = [int(hex[at : at + 2], 16) / 255 for at in (1, 3, 5)]
        r, g, b = (part / 12.92 if part <= 0.03928 else ((part + 0.055) / 1.055) ** 2.4 for part in parts)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    high, low = sorted((lit(one), lit(other)), reverse=True)
    return (high + 0.05) / (low + 0.05)
def checked(page: Any, where: str) -> None:
    small = page.evaluate(SMALL)
    if small:
        wrong(f"{where}: under 48 by 48: {small}")
    nameless = page.evaluate(NAMELESS)
    if nameless:
        wrong(f"{where}: no name for TalkBack: {nameless}")
    wide = page.evaluate("() => [document.documentElement.scrollWidth, innerWidth]")
    if wide[0] > wide[1]:
        wrong(f"{where}: wider than the screen: {wide}")
def held(page: Any, context: Any, selector: str) -> None:
    box = page.locator(selector).first.bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    client = context.new_cdp_session(page)
    at = {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}
    client.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [at]})
    page.wait_for_timeout(700)
    client.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
def lifted(page: Any, context: Any, rows: str, start: int, end: int) -> None:
    box = page.locator(rows).nth(start).bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    top = page.locator(rows).nth(end).bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    client = context.new_cdp_session(page)
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    client.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    page.wait_for_timeout(300)
    for step in range(1, 5):
        at = y + (top["y"] + top["height"] / 4 - y) * step / 4
        client.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": at}]})
        page.wait_for_timeout(30)
    client.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
def no_keys(page: Any, what: str) -> None:
    if page.evaluate(TYPING):
        wrong(f"{what} puts the caret in a text field on its own, which raises the keyboard")
def started(page: Any, name: str) -> None:
    page.locator(f'[data-track-tile="{name}"]').tap()
    wait_for(page, f"{TIME}.running[0] && {TIME}.activity({TIME}.running[0].activity)?.name === {name!r}", f"{name} running")
def above_keys(page: Any, field: str, keys: int, where: str) -> None:
    page.set_viewport_size({"width": 320, "height": 640})
    page.wait_for_timeout(300)
    page.evaluate(f"document.documentElement.style.setProperty('--keyboard', '{keys}px')")
    page.evaluate("document.activeElement?.blur()")
    page.locator(field).focus()
    page.wait_for_timeout(100)
    box = page.locator(field).bounding_box()
    if not box or box["y"] < 0 or box["y"] + box["height"] > 640 - keys:
        wrong(f"{where}: the field is not in sight above a keyboard {keys} high: {box}")
    checked(page, f"{where}, small phone with the keyboard up")
    page.evaluate("document.documentElement.style.removeProperty('--keyboard')")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(300)
def signed_in(page: Any) -> None:
    wait_for(page, "window.ordenApp && document.querySelector('[data-sign-in] input[type=email]')", "the first screen")
    page.locator("[data-sign-in] input[type=email]").fill(USER["email"])
    page.keyboard.press("Enter")
    page.locator("[data-sign-in] .digits input").wait_for(state="visible")
    checked(page, "code screen")
    above_keys(page, "[data-sign-in] .digits input", 197, "code screen")
    page.locator("[data-sign-in] .digits input").focus()
    page.keyboard.insert_text("246810")
    wait_for(page, "document.querySelector('[data-track=now]')", "Now after signing in")
    page.evaluate("async () => { window.ordenTime = await window.ordenApp.time() }")
    wait_for(page, f"{TIME}.ready", "the time store")
    wait_for(page, "window.ordenApp.account.syncable", "the account settled, with no notes of this phone to wait for")
def shots(page: Any, name: str) -> None:
    for scheme in ("light", "dark"):
        page.emulate_media(color_scheme=scheme)
        page.wait_for_timeout(300)
        DRIVE.shot(page, f"{name}-{scheme}")
    page.emulate_media(color_scheme="light")
def titled(page: Any, year: str, what: str) -> None:
    wait_for(page, f"document.querySelector('[data-track-title]')?.textContent.trim() === {year}", what)
def stats_more(page: Any) -> None:
    year = "String(new Date().getFullYear())"
    page.locator("[data-track-range=year]").tap()
    titled(page, year, "this year in the stats")
    wait_for(page, "Number(document.querySelector('[data-track-total]')?.dataset.trackTotal) >= 5400000", "this year's time")
    if not page.locator("[data-track-step-after]").is_disabled():
        wrong("Stats offers to step past this year")
    checked(page, "Stats over a year")
    page.locator("[data-track-step-before]").tap()
    titled(page, "String(new Date().getFullYear() - 1)", "last year after a step back")
    page.locator("[data-track-step-today]").tap()
    titled(page, year, "Today coming back to this year")
    page.locator("[data-track-range=day]").tap()
    wait_for(page, "Number(document.querySelector('[data-track-total]')?.dataset.trackTotal) === 5400000", "today again")
    page.evaluate(
        f"""() => {{
          const day = new Date(); day.setHours(0, 0, 0, 0)
          const H = 3600000
          {TIME}.addSpan({{ start: day.getTime() + 3 * H, end: day.getTime() + 3.5 * H, activity: null, source: 'manual' }})
          {TIME}.addSpan({{ start: day.getTime() + 4 * H, end: day.getTime() + 5 * H, source: 'site', place: 'example.com', label: 'Example' }})
        }}"""
    )
    page.locator("[data-track-untracked]").tap()
    wait_for(
        page,
        "Number(document.querySelector('[data-track-total]')?.dataset.trackUntrackedMs) === 1800000"
        " && !!document.querySelector('[data-track-row=Untracked]')",
        "half an hour with no activity shown as untracked",
    )
    if "tracked" not in page.locator("[data-track-total] figcaption").inner_text():
        wrong("the pie does not say how much of the time was tracked")
    checked(page, "Stats with untracked time")
    shots(page, "6c-untracked")
    page.locator("[data-track-places] button").tap()
    page.locator("[data-track-places-page]").wait_for(state="visible")
    wait_for(page, "!!document.querySelector('[data-track-place=\"example.com\"]')", "the website in where time went")
    checked(page, "where time went")
    shots(page, "6d-places")
    page.locator('[data-track-place="example.com"]').tap()
    page.locator("[data-sheet-menu]").wait_for(state="visible")
    page.locator("[data-sheet-menu] button", has_text="Reading").tap()
    wait_for(
        page,
        f"{TIME}.ruleFor('site', 'example.com')?.activity === {TIME}.activities.find((one) => one.name === 'Reading').id",
        "the website counted as Reading",
    )
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-places-page]')", "Back closing where time went")
    page.locator("[data-track-untracked]").tap()
    page.evaluate(
        f"""() => {{
          {TIME}.countAs('site', 'example.com', null)
          for (const span of {TIME}.spans.filter((one) => one.place === 'example.com' || (!one.activity && one.end))) {TIME}.removeSpan(span.id)
        }}"""
    )
    wait_for(page, "!document.querySelector('[data-track-places]')", "where time went hidden with nothing seen")
def told(page: Any, words: str, what: str) -> None:
    wait_for(page, f"document.querySelector('[data-track-told]')?.textContent.trim() === {json.dumps(words)}", what)
def kept(page: Any) -> None:
    page.locator("[data-phone-you]").tap()
    page.locator("[data-track-settings]").wait_for(state="visible")
    page.locator("[data-track-keep=json]").tap()
    told(page, "Saved Time.json", "Export as JSON handed to the phone to save")
    out = page.evaluate("window.ordenPhone.out")
    if out["mime"] != "application/json" or '"orden-time"' not in out["text"]:
        wrong(f"the phone was handed {out['name']} as {out['mime']}, not the time as JSON")
    gone = page.evaluate(f"(() => {{ const one = {TIME}.spans.find((span) => span.end); {TIME}.removeSpan(one.id); return one.id }})()")
    with page.expect_file_chooser() as chosen:
        page.locator("[data-track-keep=import]").tap()
    chosen.value.set_files(files=[{"name": out["name"], "mimeType": out["mime"], "buffer": out["text"].encode()}])
    told(page, "Imported 1 entry", "the export imported again, bringing back the one block removed")
    if not page.evaluate(f"{TIME}.spans.some((span) => span.id === {json.dumps(gone)})"):
        wrong("Import did not bring back the removed block")
    if page.locator("[data-track-keep=watch]").count() or "watch data" in page.locator("[data-track-data]").inner_text():
        wrong("Settings still offers to import watch data")
    checked(page, "Settings at 360 after an import")
    shots(page, "10b-data-360")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-settings]')", "Back closing Settings at 360")
def refused_stop(page: Any) -> None:
    page.evaluate(
        """() => {
          const put = IDBObjectStore.prototype.put
          window.ordenDiskBack = () => { IDBObjectStore.prototype.put = put }
          IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') }
        }"""
    )
    page.locator("[data-track-stop]").tap()
    notice = page.locator("[data-own-notice]")
    notice.wait_for(state="visible")
    if "Time records were not kept." not in notice.inner_text():
        wrong(f"a Stop the disk refused says {notice.inner_text()!r}")
    wait_for(page, f"{TIME}.running.length === 1 && document.querySelector('[data-track-stop]')", "the timer still running after a refused Stop")
    shots(page, "2d-refused")
    page.evaluate("window.ordenDiskBack()")
def timeline(page: Any) -> None:
    page.locator("[data-track-timeline-open]").tap()
    page.locator("[data-track-timeline] [data-time-schedule]").wait_for(state="visible")
    wait_for(page, "document.querySelectorAll('[data-track-timeline] [data-time-schedule] .block').length >= 2", "today's blocks on the timeline")
    checked(page, "Timeline")
    shots(page, "5c-timeline")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-timeline]')", "Back closing the timeline")
def drive(browser: Browser) -> None:
    server = Server()
    context = DRIVE.context(
        browser,
        viewport={"width": 390, "height": 844},
        user_agent=PHONE_AGENT,
        has_touch=True,
        is_mobile=True,
        reduced_motion="reduce",
    )
    context.route("https://orden.so/**", server.answer)
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    page.on("requestfailed", lambda request: "/assets/" in request.url and wrong(f"not loaded: {request.url}"))
    page.goto(f"{DRIVE.origin}/", wait_until="domcontentloaded")
    wait_for(page, "window.ordenApp && document.querySelector('[data-sign-in] input[type=email]')", "the first screen")
    if page.locator("[data-sign-in]").get_attribute("aria-label") != "Orden Track":
        wrong("the first screen does not say which app it is")
    drawn = page.locator("[data-sign-in] svg[data-app-mark=track] path").evaluate_all("(all) => all.map((one) => one.getAttribute('d'))")
    if drawn != [OWN_MARK]:
        wrong(f"the first screen is not headed by the app's own icon: {drawn}")
    if page.locator("[data-sign-in] button", has_text="Use without an account").count():
        wrong("Orden Track offers to go on without an account")
    carried = page.evaluate("() => ['workspace', 'terminals', 'chats', 'search'].filter((one) => one in window.ordenApp)")
    if carried:
        wrong(f"this is not the Orden Track build: it carries {carried}")
    checked(page, "first screen")
    DRIVE.shot(page, "1-first")
    above_keys(page, "[data-sign-in] input[type=email]", 235, "first screen")
    signed_in(page)
    page.locator("[data-track-add]").tap()
    sheet = page.locator("[data-track-sheet]")
    sheet.locator("input").fill("Reading")
    page.keyboard.press("Enter")
    wait_for(page, f"{TIME}.running[0] && {TIME}.activities.some((one) => one.name === 'Reading')", "a new activity running")
    page.locator("[data-track-add]").tap()
    sheet.locator("input").fill("Walk")
    page.keyboard.press("Enter")
    wait_for(page, f"{TIME}.activity({TIME}.running[0]?.activity)?.name === 'Walk'", "switched to a second new activity")
    if page.evaluate(f"{TIME}.running.length") != 1:
        wrong("switching left two timers running")
    started(page, "Reading")
    checked(page, "Now")
    DRIVE.shot(page, "2-now")
    page.locator("[data-track-add]").tap()
    sheet.wait_for(state="visible")
    no_keys(page, "the sheet for another activity")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-sheet]')", "Back closing the sheet for another activity")
    held(page, context, '[data-track-tile="Walk"]')
    page.locator("[data-sheet-menu]").wait_for(state="visible")
    rows = page.locator("[data-sheet-menu] button").all_inner_texts()
    if [one.split("\n")[0] for one in rows][:4] != ["Rename", "Colour", "Daily goal", "Weekly goal"]:
        wrong(f"holding an activity offers {rows}")
    DRIVE.shot(page, "2b-tile-menu")
    page.locator("[data-sheet-menu] button", has_text="Colour").tap()
    page.locator("[data-track-colour]").wait_for(state="visible")
    checked(page, "the colours of an activity")
    page.locator('[data-track-colour] [aria-label="Blue"]').tap()
    wait_for(page, f"{TIME}.activities.find((one) => one.name === 'Walk').tint === 'blue'", "Walk turned blue from its menu")
    wait_for(page, "!document.querySelector('[data-track-colour]')", "a colour of the palette closing the sheet")
    held(page, context, '[data-track-tile="Walk"]')
    page.locator("[data-sheet-menu] button", has_text="Colour").tap()
    page.locator('[data-track-colour] [aria-label="Another colour"]').tap()
    page.locator("[data-track-colour] input[aria-label=Hex]").fill("#ff7f2a")
    page.locator("[data-track-colour] input[aria-label=Hex]").press("Enter")
    wait_for(page, f"{TIME}.activities.find((one) => one.name === 'Walk').tint === '#ff7f2a'", "Walk took a colour typed as a hex")
    if not page.locator("[data-track-colour]").is_visible():
        wrong("typing a colour closed the sheet before it could be tried again")
    checked(page, "a colour of its own")
    shots(page, "2c-own-colour")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-colour]')", "Back closing the colours")
    refused_stop(page)
    page.locator("[data-track-stop]").tap()
    wait_for(page, f"{TIME}.running.length === 0", "stopped")
    page.evaluate(
        f"""() => {{
          const reading = {TIME}.activities.find((one) => one.name === 'Reading').id
          const walk = {TIME}.activities.find((one) => one.name === 'Walk').id
          const day = new Date(); day.setHours(0, 0, 0, 0)
          for (const span of [...{TIME}.spans]) {TIME}.removeSpan(span.id)
          const H = 3600000
          {TIME}.addSpan({{ start: day.getTime() - 15 * H, end: day.getTime() - 14 * H, activity: walk, source: 'manual' }})
          {TIME}.addSpan({{ start: day.getTime() + 1 * H, end: day.getTime() + 2 * H, activity: reading, source: 'manual' }})
          {TIME}.addSpan({{ start: day.getTime() + 2 * H, end: day.getTime() + 2.5 * H, activity: walk, source: 'manual' }})
        }}"""
    )
    page.locator("[data-track-today]").tap()
    wait_for(page, "document.querySelector('[data-track=day]') && document.querySelectorAll('[data-time-block]').length === 2", "today's two blocks")
    checked(page, "Day")
    chip = page.evaluate(
        "(() => { const one = document.querySelector('[data-time-block] [data-time-chip]');"
        " return [one.getBoundingClientRect().height, getComputedStyle(one, '::before').height] })()"
    )
    if round(chip[0]) < 48 or chip[1] != "36px":
        wrong(f"a block's chip on Day should be drawn 36 high and take a touch 48 high: {chip}")
    DRIVE.shot(page, "3-day")
    page.locator("[data-time-block] .body").first.tap()
    page.locator("[data-track-sheet] [data-time-editor]").wait_for(state="visible")
    checked(page, "block editor")
    no_keys(page, "the block editor")
    if page.locator("[data-time-editor-activity]").inner_text().strip() != "Reading":
        wrong(f"the block editor names {page.locator('[data-time-editor-activity]').inner_text()!r}, not its activity")
    DRIVE.shot(page, "4-editor")
    page.locator("[data-time-editor] button.clock").first.tap()
    page.locator("[data-clock-sheet]").wait_for(state="visible")
    checked(page, "the time wheels")
    no_keys(page, "choosing a time")
    DRIVE.shot(page, "4b-time")
    page.locator('[data-clock-sheet] [aria-label=Minute] [role=option]').nth(15).tap()
    page.locator("[data-clock-done]").tap()
    wait_for(page, "!document.querySelector('[data-clock-sheet]')", "Done closing the time wheels")
    begun = f"new Date({TIME}.spans.find((one) => one.activity === {TIME}.activities.find((a) => a.name === 'Reading').id && one.end).start).getMinutes()"
    wait_for(page, f"{begun} === 15", "the block starting at the minute picked on the wheel")
    page.locator("[data-own-undo] button").tap()
    wait_for(page, f"{begun} === 0", "Undo putting the start back")
    page.locator("[data-track-sheet] button", has_text="Split").tap()
    wait_for(page, "document.querySelectorAll('[data-time-block]').length === 3", "the block split in two")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-sheet]')", "Back closing the sheet")
    if page.evaluate("document.querySelector('[data-track]').dataset.track") != "day":
        wrong("Back from a sheet left the Day screen")
    first = page.locator("[data-time-block]").first
    box = first.bounding_box() or {"x": 0, "y": 0, "width": 0, "height": 0}
    client = context.new_cdp_session(page)
    at = {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}
    client.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [at]})
    page.wait_for_timeout(700)
    client.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.locator("[data-time-picked]").wait_for(state="visible")
    page.locator("[data-time-block]").nth(1).locator(".body").tap()
    wait_for(page, "document.querySelector('[data-time-picked] .count')?.textContent.trim() === '2'", "two blocks selected")
    checked(page, "selection")
    DRIVE.shot(page, "5-selected")
    page.locator("[data-time-picked-delete]").tap()
    wait_for(page, "document.querySelectorAll('[data-time-block]').length === 1", "the selected blocks deleted")
    page.locator("[data-own-undo] button").tap()
    wait_for(page, "document.querySelectorAll('[data-time-block]').length === 3", "Undo bringing them back")
    day = page.evaluate("Number(document.querySelector('[data-track-day]').dataset.trackDay)")
    page.evaluate(SWIPE, [60, 300])
    wait_for(page, f"Number(document.querySelector('[data-track-day]').dataset.trackDay) < {day}", "a swipe right showing the day before")
    wait_for(page, "document.querySelectorAll('[data-time-block]').length === 1", "yesterday's block")
    page.evaluate(
        f"""() => {{
          const walk = {TIME}.activities.find((one) => one.name === 'Walk').id
          const day = new Date(); day.setHours(0, 0, 0, 0)
          const H = 3600000
          {TIME}.addSpan({{ start: day.getTime() - 13 * H, end: day.getTime() - 12 * H, activity: walk, source: 'manual' }})
        }}"""
    )
    wait_for(page, "document.querySelectorAll('[data-time-gap]').length === 1", "an hour between yesterday's two blocks")
    checked(page, "a gap on Day")
    if page.evaluate("getComputedStyle(document.querySelector('[data-time-gap]')).color") == "rgba(0, 0, 0, 0)":
        wrong("a gap on Day offers + Add in words that cannot be seen")
    for scheme in ("light", "dark"):
        page.emulate_media(color_scheme=scheme)
        page.wait_for_timeout(300)
        DRIVE.shot(page, f"5b-gap-{scheme}")
    page.emulate_media(color_scheme="light")
    page.evaluate(
        f"""() => {{
          const day = new Date(); day.setHours(0, 0, 0, 0)
          {TIME}.removeSpan({TIME}.spans.find((one) => one.start === day.getTime() - 13 * 3600000).id)
        }}"""
    )
    wait_for(page, "document.querySelectorAll('[data-time-block]').length === 1", "yesterday's one block again")
    page.locator("[data-track-after]").tap()
    wait_for(page, f"Number(document.querySelector('[data-track-day]').dataset.trackDay) === {day}", "the arrow going back to today")
    timeline(page)
    page.locator("[data-tab=stats]").tap()
    wait_for(page, "Number(document.querySelector('[data-track-total]')?.dataset.trackTotal) === 5400000", "today's hour and a half in the stats")
    page.locator("[data-track-range=week]").tap()
    page.locator("[data-track-range=custom]").tap()
    page.locator("[data-track-bounds]").wait_for(state="visible")
    wait_for(page, "Number(document.querySelector('[data-track-total]')?.dataset.trackTotal) === 9000000", "the last seven days in a custom range")
    for one in harness.dates_fit(page, "[data-track-bounds]"):
        wrong(f"the custom range: {one}")
    checked(page, "Stats")
    DRIVE.shot(page, "6-stats")
    page.locator('[data-track-row="Reading"]').tap()
    wait_for(page, "document.querySelector('[data-track-spent]') && document.querySelectorAll('[data-track-spent] [data-time-block]').length === 2", "the time of one activity over the week, pushed in")
    checked(page, "the time of one activity")
    told = page.locator("[data-track-spent] .head .total").first.inner_text().strip()
    if told != "1h":
        wrong(f"the time of Reading heads today with {told!r}, the whole day's time, not Reading's hour")
    DRIVE.shot(page, "6b-spent")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-spent]')", "Back closing the time of one activity")
    stats_more(page)
    page.go_back()
    wait_for(page, "document.querySelector('[data-track=now]')", "Back reaching Now")
    context.set_offline(True)
    started(page, "Walk")
    context.set_offline(False)
    page.evaluate("() => window.dispatchEvent(new Event('online'))")
    page.wait_for_timeout(4000)
    running = [one for one in server.held("span") if one["value"].get("end") is None]
    if len(running) != 1:
        wrong(f"a timer started offline reached the server as {len(running)} running spans")
    if not any(one["value"].get("name") == "Walk" for one in server.held("activity")):
        wrong(f"the activities never reached the server: {sorted(server.entries)}")
    page.locator("[data-phone-you]").tap()
    page.locator("[data-track-settings]").wait_for(state="visible")
    checked(page, "Settings")
    DRIVE.shot(page, "7-settings")
    with page.expect_download() as got:
        page.locator("[data-track-keep=csv]").tap()
    sheet = got.value
    if not sheet.suggested_filename.endswith(".csv") or "Reading" not in Path(sheet.path()).read_text(encoding="utf-8"):
        wrong(f"Export as CSV gave {sheet.suggested_filename} without the activities")
    wait_for(page, "document.querySelector('[data-track-told]')?.textContent.includes('Saved')", "Export as CSV saying it saved")
    shots(page, "7a-data")
    page.locator("[data-phone-scheme=dark]").tap()
    wait_for(page, "document.documentElement.dataset.theme === 'dark'", "the dark scheme")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-settings]')", "Back closing Settings")
    DRIVE.shot(page, "8-dark")
    page.locator("[data-phone-you]").tap()
    page.locator("[data-track-activities] button").tap()
    page.locator("[data-track-activities-page]").wait_for(state="visible")
    no_keys(page, "Activities and goals")
    checked(page, "Activities and goals")
    DRIVE.shot(page, "8b-activities")
    ordered = f"{TIME}.activities.filter((one) => !one.archived).map((one) => one.name)"
    listed = page.evaluate(ordered)
    lifted(page, context, "[data-activity-open]", len(listed) - 1, 0)
    wait_for(page, f"{ordered}[0] === {listed[-1]!r}", "the last activity held and dragged to the top")
    wait_for(page, "!document.querySelector('[data-drop], [data-carried], .carried')", "the drag letting go of its marks")
    if page.locator("[role=menu], [data-sheet-menu]").count():
        wrong("holding and dragging an activity opened its menu")
    page.locator("[data-activity-open]").first.tap()
    page.locator("[data-track-activity-page]").wait_for(state="visible")
    checked(page, "an activity")
    DRIVE.shot(page, "8c-activity")
    page.locator("[data-activity-goal=day]").tap()
    page.locator("[data-track-goal=day]").wait_for(state="visible")
    page.locator("[data-track-goal] [aria-label=Hours] [role=option]").nth(1).tap()
    page.locator("[data-track-goal] [aria-label=Minutes] [role=option]").nth(6).tap()
    DRIVE.shot(page, "8d-goal")
    page.locator("[data-track-goal-save]").tap()
    wait_for(page, f"{TIME}.goals.length === 1 && {TIME}.goals[0].ms === 5400000", "a daily goal set on the activity's page")
    wait_for(page, "!document.querySelector('[data-track-goal]')", "the goal sheet closed")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-activity-page]')", "Back closing the activity")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-activities-page]')", "Back closing the activities")
    page.go_back()
    wait_for(page, "!document.querySelector('[data-track-settings]')", "Back closing Settings again")
    tiles = page.locator("[data-track-tile]").evaluate_all("(all) => all.map((one) => one.dataset.trackTile)")
    if tiles != page.evaluate(ordered)[: len(tiles)]:
        wrong(f"Now does not show the activities in the order given: {tiles}")
    page.set_viewport_size({"width": 844, "height": 390})
    wait_for(page, "document.querySelectorAll('[data-track-pane]').length === 2", "Now and Day side by side when wide")
    checked(page, "landscape")
    DRIVE.shot(page, "9-wide")
    if page.evaluate(f"{TIME}.activity({TIME}.running[0]?.activity)?.name") != "Walk":
        wrong("turning the phone lost the running timer")
    page.evaluate(f"() => {TIME}.exchange()")
    context.close()
    phone = DRIVE.context(
        browser,
        viewport={"width": 360, "height": 800},
        user_agent=PHONE_AGENT,
        has_touch=True,
        is_mobile=True,
        reduced_motion="reduce",
    )
    phone.add_init_script(PHONE)
    phone.route("https://orden.so/**", server.answer)
    page = phone.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    page.goto(f"{DRIVE.origin}/", wait_until="domcontentloaded")
    signed_in(page)
    wait_for(page, f"{TIME}.activities.some((one) => one.name === 'Walk')", "the second phone taking what the first one made")
    wait_for(page, f"{LAST}?.running?.name === 'Walk' && /^#[0-9a-f]{{6}}$/.test({LAST}.running.color)", "the phone told what runs, with its colour")
    told = page.evaluate(LAST)
    own = next(one["color"] for one in told["activities"] if one["name"] == "Walk")
    if own == "#ff7f2a" or contrast(own, "#ffffff") < 4.5:
        wrong(f"the phone was told {own} for Walk's #ff7f2a, not darkened to 4.5:1 on white")
    if [one["name"] for one in told["activities"]] != ["Walk", "Reading"] or told["last"] != told["running"]["id"]:
        wrong(f"the phone was told {told}")
    reading = page.evaluate(f"{TIME}.activities.find((one) => one.name === 'Reading').id")
    pressed = page.evaluate("Date.now() - 90000")
    page.evaluate(
        "([id, at]) => { window.ordenPhone.asked = JSON.stringify([{ do: 'start', id, at }]); window.__ordenTrack() }",
        [reading, pressed],
    )
    wait_for(page, f"{TIME}.activity({TIME}.running[0]?.activity)?.name === 'Reading'", "a start pressed on the widget")
    if page.evaluate(f"{TIME}.running[0].start") != pressed:
        wrong("a start pressed on the phone began when the page heard of it, not when it was pressed")
    wait_for(page, f"{LAST}?.running?.name === 'Reading'", "the phone told of the switch")
    page.evaluate("() => { window.ordenPhone.asked = JSON.stringify([{ do: 'stop', at: Date.now() }]); window.__ordenTrack() }")
    wait_for(page, f"{TIME}.running.length === 0 && {LAST}?.running === null", "Stop pressed on the notification")
    page.evaluate("() => { window.ordenPhone.link = 'orden-track://stats'; window.__ordenHanded() }")
    wait_for(page, "document.querySelector('[data-track=stats]')", "a link opening Stats")
    page.evaluate("() => { window.ordenPhone.link = 'orden://stats'; window.__ordenHanded() }")
    page.locator("[data-tab=now]").tap()
    wait_for(page, "document.querySelector('[data-track=now]')", "Now")
    before = len([one for one in server.asked if one == "GET /v2/time"])
    page.evaluate(PULL)
    wait_for(page, "!document.querySelector('[data-track-pane][data-refreshing]')", "the pull to finish")
    if len([one for one in server.asked if one == "GET /v2/time"]) <= before:
        wrong("pulling Now down asked the server for nothing")
    checked(page, "Now at 360")
    page.locator("[data-tab=stats]").tap()
    page.locator("[data-track-range=year]").tap()
    titled(page, "String(new Date().getFullYear())", "this year at 360")
    page.locator("[data-track-untracked]").tap()
    checked(page, "Stats at 360")
    fit = page.evaluate("() => { const one = document.querySelector('[data-track-range]').parentElement; return [one.scrollWidth, one.clientWidth] }")
    if fit[0] > fit[1] + 1:
        wrong(f"the five ranges need {fit[0]}px and have {fit[1]}px at 360")
    shots(page, "10-stats-360")
    kept(page)
    phone.close()
raise SystemExit(
    DRIVE.run(
        drive,
        "Orden Track signs in, starts, switches and stops a timer, edits, selects and undoes blocks, swipes days,"
        " shows stats, works offline and lays out wide, on a phone with no part of the workspace",
    )
)
