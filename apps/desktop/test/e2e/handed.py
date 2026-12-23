import base64
import json
from typing import Any
import kit
from harness import Drive

DRIVE = Drive(__file__)
check, wait_for, waited = DRIVE.check, DRIVE.wait_for, DRIVE.waited
WS = "window.ordenApp.workspace"
SHEET, TOLD = "[data-share-sheet]", "[data-share-told]"
SHOT = kit.png(240, 160, (250, 120, 60))
ACTIVITY = """
(() => {
  const held = { shared: '', handed: '', bytes: {}, word: 'the word of this launch', widgets: [], done: 0, listen: [] }
  window.__android = held
  window.__ORDEN_SYSTEM__ = {
    insets: () => '{"top":24,"right":0,"bottom":48,"left":0}',
    askForTheFrame: () => window.__ordenFrame?.(held.word),
    bars: () => undefined,
    handed: (said) => {
      const answer = said === held.word ? held.handed : ''
      if (answer) held.handed = ''
      return answer || '{"command":"","open":""}'
    },
    shared: (said) => (said === held.word ? held.shared : ''),
    sharedBytes: (said, at, offset, length) => {
      const cut = said === held.word ? atob(held.bytes[at] ?? '').slice(offset, offset + length) : ''
      return cut ? btoa(cut) : ''
    },
    sharedDone: (said) => {
      if (said === held.word) Object.assign(held, { shared: '', done: held.done + 1 })
    },
    widgets: (said, json) => {
      if (said === held.word) held.widgets.push(json)
    },
    dictates: () => true,
    listen: (said, on) => {
      if (said === held.word) held.listen.push(on)
      return on
    },
  }
})()
"""
SPEECH = """
(() => {
  window.SpeechRecognition = class {
    constructor() { window.__speech = this }
    start() { this.on = true }
    stop() { this.on = false }
    hear(words, isFinal) { this.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript: words } }] }) }
  }
  delete window.webkitSpeechRecognition
})()
"""
CAPTURE = """
(() => {
  const clicked = HTMLInputElement.prototype.click
  HTMLInputElement.prototype.click = function () {
    if (this.type === 'file') window.__picker = [this.accept, this.capture]
    return clicked.call(this)
  }
})()
"""
def share(words: str, subject: str = "", picture: bool = False) -> dict[str, Any]:
    items = [{"name": "", "mime": "text/plain", "size": 0, "text": words}]
    if picture:
        items.append({"name": "shot.png", "mime": "image/png", "size": len(SHOT)})
    return {
        "shared": json.dumps({"action": "android.intent.action.SEND", "subject": subject, "items": items}),
        "bytes": {"1": base64.b64encode(SHOT).decode()},
    }
def started(browser: Any, waiting: dict[str, Any] | None = None) -> Any:
    page = DRIVE.page(browser, **kit.PHONE, service_workers="block")
    for script in (ACTIVITY, CAPTURE, f"sessionStorage.once ??= Object.assign(window.__android, {json.dumps(waiting or {})}) && 1"):
        page.context.add_init_script(script)
    DRIVE.choosers(page)
    DRIVE.open(page)
    return page
def hand(page: Any, what: dict[str, Any]) -> None:
    wait_for(page, "!!window.__ordenHanded","the app listening to the phone")
    page.evaluate("(what) => { Object.assign(window.__android, what); window.__ordenHanded() }", what)
def chosen(page: Any) -> str:
    page.locator("[data-share-place].is-on").wait_for()
    return page.locator("[data-share-place].is-on .orden-row-label").inner_text().strip()
def there(name: str) -> str:
    return f"{WS}.files.some((one) => one.path.endsWith('/{name}.md'))"
def run_row(page: Any, words: str) -> None:
    page.evaluate("() => { const view = window.orden; view.dispatch({ selection: { anchor: view.state.doc.length } }); view.focus() }")
    page.keyboard.press("Control+Shift+KeyP")
    page.locator(".palette input").fill(words)
    page.locator(".palette [role=option]", has_text=words).first.wait_for()
    page.keyboard.press("Enter")
    page.locator(".palette").wait_for(state="detached")
@DRIVE.part(bare=True)
def a_share_that_starts_the_app_becomes_a_note(browser: Any) -> None:
    page = started(browser, share("https://example.test/a/plan", "A page worth keeping", picture=True))
    page.locator(SHEET).wait_for()
    title = page.locator("[data-share-title]").input_value()
    check(title == "A page worth keeping", f"the sheet offers {title!r} as the title")
    check(page.locator("[data-share-count]").inner_text() == "1 text, 1 picture", "the sheet does not count what came")
    check(page.locator("[data-share-thumb]").count(), "the sheet does not draw the picture")
    check(chosen(page) == "Top of space", f"the first share would go to {chosen(page)}")
    page.locator("[data-share-save]").tap()
    page.locator(f"{TOLD} button", has_text="Open").tap()
    wait_for(page, f"{WS}.active?.note?.name?.startsWith('A page worth keeping')", "Open on the toast opening the note")
    doc = page.evaluate(f"{WS}.active.doc")
    for wanted in ("source: https://example.test/a/plan", "date: 20", "![](assets/"):
        check(wanted in doc, f"the shared note does not hold {wanted!r}: {doc!r}")
    check(page.evaluate("window.__android.done") == 1, "the phone was not told once that its copies may go")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    DRIVE.open_note(page, "A page worth keeping")
    waited(page, "document.querySelector('.cm-content img.orden-image')?.naturalWidth === 240", "the shared picture drawn after a restart")
@DRIVE.part(bare=True)
def a_share_goes_where_the_sheet_says(browser: Any) -> None:
    page = started(browser)
    DRIVE.seed(page, "# Alps\n\nHigh.", folder="Trips")
    hand(page, share("one more thing"))
    page.locator("[data-share-place]", has_text="Trips").tap()
    page.locator("[data-share-title]").fill("One more thing to try")
    page.locator("[data-share-save]").tap()
    wait_for(page, there("Trips/One more thing to try"), "the share in the folder chosen, under the title typed")
    page.locator(SHEET).wait_for(state="detached")
    hand(page, share("another"))
    page.locator(SHEET).wait_for()
    check(chosen(page) == "Trips", f"the next share starts on {chosen(page)}, not where the last one went")
    held, done = page.evaluate(f"[{WS}.files.length, window.__android.done]")
    page.locator("[data-share-cancel]").tap()
    page.locator(SHEET).wait_for(state="detached")
    waited(page, f"window.__android.done === {done + 1}", "the phone hearing that a cancelled share may go")
    check(page.evaluate(f"{WS}.files.length") == held, "Cancel wrote the share anyway")
@DRIVE.part(bare=True)
def the_home_screen_opens_and_lists_notes(browser: Any) -> None:
    page = started(browser)
    DRIVE.seed(page, "# Handed\n\nWords already here.", "# Kestrel\n\nHovers.")
    hand(page, {"handed": json.dumps({"command": "new", "open": ""})})
    wait_for(page, f"{WS}.active?.doc === '' && {WS}.active.path === null", "the New note tile opening an empty note")
    path = page.evaluate(f"{WS}.notes.find((one) => one.name.startsWith('Handed')).path")
    hand(page, {"handed": json.dumps({"command": "", "open": path})})
    wait_for(page, f"{WS}.active?.path === {json.dumps(path)}", "a row of the widget opening its note")
    page.evaluate(f"(path) => {WS}.bookmarks.toggle({WS}.bookmarks.forEntry({{ path, is_dir: false }}))", path)
    waited(
        page,
        "(() => { const { title, notes } = JSON.parse(window.__android.widgets.at(-1) ?? '{}');"
        " return !!title && notes?.[0]?.name === 'Handed' && notes.some((one) => one.name === 'Kestrel') })()",
        "the widget listing the notes, the one kept open first",
    )
@DRIVE.part(bare=True)
def a_phone_takes_a_photo_and_dictation(browser: Any) -> None:
    page = started(browser)
    DRIVE.seed(page, "# Handed\n\nWords already here.")
    DRIVE.open_note(page, "Handed")
    with page.expect_file_chooser() as chooser:
        run_row(page, "Photo")
    chooser.value.set_files({"name": "photo.png", "mimeType": "image/png", "buffer": SHOT})
    waited(page, f"/!\\[photo\\]\\(.*assets\\//.test({WS}.active.doc)", "the photo in the note")
    asked = page.evaluate("window.__picker")
    check(asked == ["image/*", "environment"], f"Photo asked for {asked}, not the camera")
    run_row(page, "Dictate")
    page.locator(".track[role=status][aria-label=Listening]").wait_for()
    page.evaluate("() => window.__ordenHeard(JSON.stringify({ state: 'listening', text: 'and then we left' }))")
    waited(page, f"{WS}.active.doc.includes('and then we left')", "the words the phone heard in the note")
    run_row(page, "Stop")
    page.locator(".track[role=status][aria-label=Listening]").wait_for(state="detached")
    check(page.evaluate("window.__android.listen") == [True, False], "the phone's own recogniser was not started and stopped")
@DRIVE.part(bare=True)
def a_browser_dictates_and_has_no_camera(browser: Any) -> None:
    page = DRIVE.page(browser, **kit.DESK)
    page.context.add_init_script(SPEECH)
    DRIVE.open(page)
    DRIVE.seed(page, "# Handed\n\nWords already here")
    DRIVE.open_note(page, "Handed")
    run_row(page, "Dictate")
    wait_for(page, "window.__speech?.on", "the browser listening")
    before = page.evaluate(f"{WS}.active.doc")
    page.evaluate("() => window.__speech.hear('and then', false)")
    DRIVE.settled(page)
    check(page.evaluate(f"{WS}.active.doc") == before, "a half heard sentence was written")
    page.evaluate("() => window.__speech.hear('and then we left', true)")
    waited(page, f"{WS}.active.doc.trimEnd().endsWith('already here and then we left')", "the sentence after the last word")
    run_row(page, "Stop")
    wait_for(page, "!window.__speech.on", "Stop ending it")
    page.keyboard.press("Control+Shift+KeyP")
    page.locator(".palette input").fill("> Photo")
    DRIVE.settled(page)
    photo = page.locator(".palette .orden-row:not(.dim) .orden-row-label").all_inner_texts()
    check("Photo" not in photo, "a desktop is offered the camera")
raise SystemExit(DRIVE.play("what a phone hands over becomes a note where the sheet says, a photo or dictated words"))
