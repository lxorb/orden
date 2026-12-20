import json
import os
import random
import sys
import time
from typing import Any
import harness
import phone_kit
from phone_kit import Page, adb

EMAIL = "ada@example.com"
SPACE = "Field notes"
LONG = "Thousand"
ROWS = 1000
HERON = "A heron stands in the reeds.\n\n" + "\n\n".join(f"Reed {at} bends over the water." for at in range(1, 90))
WS = "window.ordenApp.workspace"
CARET = """(() => {
  const picked = getSelection()
  const range = picked && picked.rangeCount ? picked.getRangeAt(0) : null
  const drawn = range ? [...range.getClientRects()].at(-1) ?? range.getBoundingClientRect() : null
  const rect = drawn && drawn.height ? drawn : document.querySelector('.cm-cursor-primary, .cm-cursor')?.getBoundingClientRect()
  return rect && rect.height ? JSON.stringify([Math.round(rect.top), Math.round(rect.bottom)]) : null
})()"""
KNOWN: dict[str, str] = {}
PHONE = phone_kit.Phone(__file__, "notes", known=KNOWN)
say, wrong = PHONE.say, PHONE.wrong
SEEDED: dict[str, str] = {}
def typed(page: Page, words: str, mark: str, what: str) -> None:
    for round in range(4):
        page.evaluate("document.querySelector('.cm-content')?.focus()")
        page.press(".cm-content .cm-line")
        time.sleep(2)
        adb("shell", "input", "text", words)
        time.sleep(3)
        if page.evaluate(f"!!{WS}.active?.doc?.includes({json.dumps(mark)})"):
            say(f"{what}: typed on try {round + 1}")
            return
    raise SystemExit(f"gave up typing {what}")
def new_note(page: Page, what: str) -> None:
    page.evaluate(f"{WS}.showPanel('tree')")
    time.sleep(1)
    before = page.evaluate(f"{WS}.active?.id ?? null")
    page.evaluate("document.querySelector(\".panels:not(.right) button[aria-label='New note']\")?.click()")
    page.wait_for(f"{WS}.panel === null && {WS}.active?.id !== {json.dumps(before)}", what)
    time.sleep(1)
def without_an_account(page: Page) -> None:
    page.wait_for("!!window.ordenApp && !!window.ordenApp.workspace", "the app", 120)
    say(f"the web view: {page.evaluate('navigator.userAgent')}")
    time.sleep(3)
    PHONE.shot("1-first")
    PHONE.look("first screen")
    PHONE.in_every_shape("1-first", "input[type=email]", [".screen .go"], tight=True)
    PHONE.keys_down("after turning the first screen")
    phone_kit.alone(page)
    page.wait_for(f"!!{WS}.activeSpace", "a space")
    new_note(page, "a new note")
    typed(page, "kestrel%shovers", "kestrel", "the first note")
    if not page.evaluate(f"{WS}.save({WS}.active)"):
        wrong("the note written without an account was not saved")
    PHONE.shot("2-written")
    PHONE.look("note")
def signs_in(page: Page, worker: harness.Worker) -> None:
    already = len(worker.written())
    page.evaluate("window.ordenApp.account.open = true")
    page.wait_for("!!document.querySelector('input[type=email]')", "the sign-in sheet")
    PHONE.above_keys("3-sign-in-email", "input[type=email]", [".panel button[type=submit]", ".panel[role=dialog]"])
    PHONE.in_every_shape("3-sign-in-email", "input[type=email]", [".panel button[type=submit]"])
    PHONE.look("sign in")
    page.evaluate(
        "(() => { const field = document.querySelector('input[type=email]'); field.focus();"
        f" field.value = {json.dumps(EMAIL)}; field.dispatchEvent(new Event('input', {{ bubbles: true }})) }})()"
    )
    time.sleep(1)
    page.evaluate("document.querySelector('.panel button[type=submit]')?.click()")
    code = worker.waits_for_mail(EMAIL, r"(\d{6}) is your Orden code", "the sign-in code", already).group(1)
    page.wait_for("!!document.querySelector('.digits input')", "the code boxes")
    PHONE.above_keys("4-sign-in-code", ".digits input", [".panel[role=dialog]"])
    PHONE.in_every_shape("4-sign-in-code", ".digits input", [])
    page.evaluate(
        "(() => { const box = document.querySelector('.digits input'); box.focus();"
        f" box.value = {json.dumps(code)}; box.dispatchEvent(new Event('input', {{ bubbles: true }})) }})()"
    )
    page.wait_for("!!window.ordenApp.account.accountToken", "the session")
    for _ in range(10):
        kept = page.evaluate(
            "(() => { const keep = [...document.querySelectorAll('button')].find((one) =>"
            " one.innerText.trim() === 'Keep them'); keep?.click(); return !!keep })()"
        )
        if kept or not page.evaluate("window.ordenApp.account.settling"):
            break
        time.sleep(1)
    PHONE.shot("5-signed-in")
def other_sheets(page: Page) -> None:
    PHONE.keys_down("after signing in")
    page.evaluate("void window.ordenApp.prompt.ask({ title: 'Name this', value: 'wren' })")
    page.wait_for("!!document.querySelector('.sheet[role=dialog] form input')", "the prompt sheet")
    PHONE.above_keys("6-prompt", ".sheet[role=dialog] form input", [".sheet[role=dialog]"])
    PHONE.in_every_shape("6-prompt", ".sheet[role=dialog] form input", [".sheet[role=dialog] form .orden-button:not(.is-quiet)"])
    PHONE.look("prompt")
    page.evaluate("window.ordenApp.prompt.dismiss()")
    page.wait_for("!document.querySelector('.sheet[role=dialog] form input')", "the prompt sheet to leave")
    PHONE.keys_down("after the prompt sheet")
    page.evaluate(f"{WS}.showPanel('search')")
    page.wait_for("!!document.querySelector('.panels:not(.right) input')", "the search panel")
    time.sleep(1)
    PHONE.above_keys("7-search", ".panels:not(.right) input", [".panels:not(.right)"])
    PHONE.look("search")
    PHONE.keys_down("after searching")
    page.evaluate(f"{WS}.closePanel()")
def syncs_down(page: Page) -> None:
    page.wait_for(f"{WS}.spaces.some((one) => one.name === {json.dumps(SPACE)})", "the account's space to arrive", 150)
    page.evaluate(
        f"(() => {{ const found = {WS}.spaces.find((one) => one.name === {json.dumps(SPACE)});"
        f" {WS}.showSpace(found.id) }})()"
    )
    heron = page.wait_for(
        f"(() => {{ const walk = (e) => (e ? [e.path, ...(e.children ?? []).flatMap(walk)] : []);"
        f" return walk({WS}.tree).find((p) => p.endsWith('Heron.md')) ?? null }})()",
        "the server's note to come down",
        120,
    )
    page.evaluate(f"{WS}.openEntry({json.dumps(heron)})")
    page.wait_for(f"{WS}.active?.doc?.includes('heron')", "the note that came down to open")
    time.sleep(1)
    PHONE.shot("8-synced-down")
def caret_stays_seen(page: Page) -> None:
    PHONE.keys_down("before writing in the long note")
    size = phone_kit.screen()
    page.touch(size[0] // 3, size[1] * 3 // 4, "the long note")
    top = phone_kit.keys_come(15)
    if top is None:
        raise SystemExit("the keyboard never came up over the long note")
    time.sleep(2)
    said = page.where([])
    edge = top / said["ratio"]
    caret = page.evaluate(CARET)
    PHONE.shot("9-caret")
    say(f"the caret is at {caret}; the keyboard's top is at {edge:.0f}")
    if not caret:
        wrong("the caret in the long note could not be found")
    elif json.loads(caret)[1] > edge + 1:
        wrong(f"the caret ends at {json.loads(caret)[1]}, under the keyboard that starts at {edge:.0f}")
LIFTS = (
    "Lifts in the gym.\n\n"
    + "\n\n".join(f"Set {at} went well." for at in range(1, 60))
    + "\n\n| day | lift |\n| --- | --- |\n| mon | 80 |\n| tue | 85 |\n\nend\n"
)
CELL = "document.querySelector('.cm-content td[data-row=\"1\"][data-column=\"0\"]')"
SCROLL = f"Math.round({CELL}.closest('.cm-scroller').scrollTop)"
def table_holds_still(page: Page) -> None:
    PHONE.keys_down("before the table")
    path = page.evaluate(f"{WS}.noteFrom({json.dumps(LIFTS)}, {WS}.activeSpace.root)")
    if not path:
        raise SystemExit("the note with a table was not made")
    page.evaluate(f"{WS}.openEntry({json.dumps(path)})")
    page.wait_for(f"{WS}.active?.doc?.includes('| tue')", "the note with a table to open")
    page.wait_for(
        "(document.querySelectorAll('.cm-scroller').forEach((one) => { one.scrollTop = one.scrollHeight }),"
        f" !!{CELL}?.isContentEditable)",
        "the table under the long note to draw",
    )
    page.evaluate(f"{CELL}.scrollIntoView({{ block: 'center' }})")
    page.press('.cm-content td[data-row="1"][data-column="0"]')
    if phone_kit.keys_come(15) is None:
        raise SystemExit("the keyboard never came up over the table")
    page.wait_for(f"document.activeElement === {CELL}", "the cell to take the focus", 15)
    line = page.evaluate(f"{CELL}.getBoundingClientRect().height")
    before = page.evaluate(SCROLL)
    moves = []
    for typed in range(1, 21):
        adb("shell", "input", "text", "x")
        page.wait_for(f"{CELL}.textContent === 'tue{'x' * typed}'", f"letter {typed} in the cell", 15)
        page.calm(3)
        now = page.evaluate(SCROLL)
        moves.append(now - before)
        before = now
    PHONE.shot("9-table")
    say(f"each letter in the cell moved the note by {moves}; a line is {line:.0f}px (a guard only: the base held still here too)")
    if any(abs(one) > line for one in moves):
        wrong(f"typing in a cell moved the note by more than a line: {moves}")
    PHONE.keys_down("after the table")
    try:
        page.wait_for(f"{WS}.active?.doc?.includes('tue{'x' * 20}')", "the letters typed in the cell to reach the note", 15)
    except SystemExit:
        wrong("the twenty letters typed in the cell did not reach the note")
    page.evaluate(f"{WS}.remove({json.dumps(path)}, false)")
    page.wait_for(f"!{WS}.tabs.some((one) => one.path === {json.dumps(path)})", "the note with a table to go")
def syncs_up(page: Page, worker: harness.Worker, space: str) -> None:
    new_note(page, "a new note in the synced space")
    typed(page, "wren%ssings", "wren", "the second note")
    page.evaluate(f"{WS}.save({WS}.active)")
    seeded = {"Heron.md", "Alpha.md", "Beta.md", "Gamma.md"}
    arrived = lambda rows: any(one["path"] not in seeded and not one["deleted"] and one["size"] > 0 for one in rows)
    until = time.monotonic() + 120
    rows: list[dict[str, Any]] = []
    while time.monotonic() < until and not arrived(rows):
        time.sleep(2)
        rows = worker.query(f"select path, size, deleted from notes where space_id = '{space}'")
    say(f"the server's notes: {[one['path'] for one in rows]}")
    if not arrived(rows):
        wrong("the note written on the phone never reached the server")
    PHONE.shot("10-synced-up")
WORD = "plover"
def bar_button(name: str) -> str:
    return f".orden-bar.docked button[aria-label={json.dumps(name)}]"
def kept_in_note(page: Page, after: str) -> None:
    held = page.evaluate(
        "document.activeElement?.closest('.cm-content') ? null"
        " : document.activeElement?.outerHTML.slice(0, 120) ?? 'nothing'"
    )
    if held is not None:
        wrong(f"after {after} on the bar the note lost the focus to {held}")
def undoes_and_redoes(page: Page) -> None:
    typed(page, WORD, WORD, "a word to take back")
    try:
        page.wait_for(f"!!document.querySelector({json.dumps(bar_button('Undo'))})", "Undo on the bar", 15)
        PHONE.shot("10-bar-typed")
        page.press(bar_button("Undo"))
        page.wait_for(f"!{WS}.active?.doc?.includes({json.dumps(WORD)})", "Undo to take the word back", 15)
        kept_in_note(page, "Undo")
        PHONE.shot("10-bar-undone")
        page.press(bar_button("Redo"))
        page.wait_for(f"!!{WS}.active?.doc?.includes({json.dumps(WORD)})", "Redo to bring the word back", 15)
        kept_in_note(page, "Redo")
        PHONE.shot("10-bar-redone")
        say("Undo and Redo on the bar took the word back and brought it again")
    except SystemExit as failed:
        wrong(f"the bar's Undo and Redo: {failed}")
PROMPT = ".sheet[role=dialog] form input"
def asks(page: Page) -> None:
    page.evaluate("void window.ordenApp.prompt.ask({ title: 'Name this', value: 'wren' })")
    page.wait_for(f"!!document.querySelector({json.dumps(PROMPT)})", "the prompt sheet")
    time.sleep(1)
def still_here(what: str) -> bool:
    time.sleep(2)
    if PHONE.resumed():
        return True
    wrong(f"Back {what} left the app")
    PHONE.again()
    return False
def back_order() -> None:
    page = PHONE.page
    page.evaluate(f"{WS}.showPanel('tree')")
    page.wait_for(f"{WS}.panel === 'tree'", "the notes list")
    time.sleep(1)
    PHONE.look("list")
    page.evaluate(f"{WS}.closePanel()")
    time.sleep(1)
    back_shows(f"{WS}.panel === 'tree'", "Back from a note showing the notes list")
    still_here("from a note to the notes list")
    asks(PHONE.page)
    PHONE.keys_down("over the prompt sheet")
    history = (
        "JSON.stringify({ length: history.length, state: history.state, pops: window.__pops ?? null,"
        " touch: window.ordenApp.viewport?.touch ?? null, coarse: matchMedia('(pointer: coarse)').matches,"
        f" points: navigator.maxTouchPoints, sheet: !!document.querySelector({json.dumps(PROMPT)}),"
        " focus: document.activeElement?.tagName ?? null })"
    )
    PHONE.page.evaluate("window.__pops = 0; addEventListener('popstate', () => window.__pops++)")
    say(f"before Back on a sheet: {PHONE.page.evaluate(history)}")
    adb("logcat", "-G", "8M", check=False)
    PHONE.back()
    time.sleep(1)
    here = still_here("from a sheet")
    pid = adb("shell", "pidof", PHONE.package, check=False).strip() or "gone"
    say(f"after Back on a sheet: {PHONE.page.evaluate(history)}; the app is {pid}")
    if here and PHONE.page.evaluate(f"!!document.querySelector({json.dumps(PROMPT)})"):
        wrong("Back did not close the sheet")
        PHONE.page.evaluate("history.back()")
        time.sleep(1)
        say(f"after history.back() from the page: {PHONE.page.evaluate(history)}")
    PHONE.page.evaluate("window.ordenApp.prompt.dismiss()")
    asks(PHONE.page)
    PHONE.page.tap(PROMPT)
    if phone_kit.keys_come(15) is None:
        raise SystemExit("the keyboard never came up over the prompt sheet")
    PHONE.back()
    if not phone_kit.keys_gone(15):
        wrong("Back did not close the keyboard")
    there = f"!!document.querySelector({json.dumps(PROMPT)})"
    if still_here("with the keyboard up") and not PHONE.page.evaluate(there):
        wrong("Back with the keyboard up closed the sheet under it as well")
    PHONE.page.evaluate("window.ordenApp.prompt.dismiss()")
    asks(PHONE.page)
    PHONE.page.tap(PROMPT)
    if phone_kit.keys_come(15) is None:
        raise SystemExit("the keyboard never came up over the prompt sheet a second time")
    PHONE.back()
    PHONE.back()
    still_here("twice while the keyboard closes (#2574)")
    PHONE.page.evaluate("window.ordenApp.prompt.dismiss()")
    phone_kit.keys_gone(15)
    PHONE.page.evaluate(f"{WS}.closePanel()")
    walks_back()
    PHONE.steps_out(kept)
def heron() -> None:
    page = PHONE.page
    page.wait_for(f"!!window.ordenApp && !!{WS}.activeSpace", "the app", 120)
    page.evaluate(
        f"(() => {{ const found = {WS}.spaces.find((one) => one.name === {json.dumps(SPACE)});"
        f" return {WS}.showSpace(found.id) }})()"
    )
    path = page.wait_for(
        f"(() => {{ const walk = (e) => (e ? [e.path, ...(e.children ?? []).flatMap(walk)] : []);"
        f" return walk({WS}.tree).find((p) => p.endsWith('Heron.md')) ?? null }})()",
        "the long note in the list",
        120,
    )
    page.evaluate(f"{WS}.openEntry({json.dumps(path)})")
    page.wait_for(f"{WS}.active?.doc?.includes('heron')", "the long note to open")
    time.sleep(2)
HEAD = """(() => {
  const head = [...document.querySelectorAll('.orden-note-head')].find((one) => one.getClientRects().length > 0)
  if (!head) return null
  const box = (one) => {
    if (!one) return null
    const rect = one.getBoundingClientRect()
    return [Math.round(rect.left), Math.round(rect.top), Math.round(rect.right), Math.round(rect.bottom)]
  }
  const add = [...head.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Add icon')
  return JSON.stringify({
    touch: document.documentElement.hasAttribute('data-touch'),
    add: box(add),
    shown: add ? Number(getComputedStyle(add.parentElement).opacity) : 0,
    glyph: !!add?.querySelector('svg'),
    title: box(head.querySelector('[data-title]')),
    first: box(head.parentElement.querySelector('.cm-line')),
  })
})()"""
def note_head(page: Page) -> None:
    page.evaluate("document.querySelectorAll('.cm-scroller').forEach((one) => { one.scrollTop = 0 })")
    time.sleep(1)
    said = page.evaluate(HEAD)
    if not said:
        wrong("the open note shows no head")
        return
    head = json.loads(said)
    say(f"the note head: {head}")
    if not head["touch"]:
        wrong("the phone is not taken for a touch screen")
    if not head["add"] or head["shown"] < 1 or not head["glyph"]:
        wrong(f"Add icon is not shown with its glyph on a touch screen: {head}")
    elif head["add"][3] - head["add"][1] < 48:
        wrong(f"Add icon is {head['add'][3] - head['add'][1]} tall, under 48: {head}")
    if head["title"][3] - head["title"][1] < 48:
        wrong(f"the title is {head['title'][3] - head['title'][1]} tall, under 48: {head}")
    PHONE.shot("13-note-head")
    ratio = page.where([])["ratio"]
    middle = (head["title"][0] + head["title"][2]) // 2
    taps = (
        ("above the head", middle, head["add"][1] - 12),
        ("beside Add icon", head["title"][2] - 16, (head["add"][1] + head["add"][3]) // 2),
    )
    for what, across, down in taps:
        page.evaluate("document.activeElement?.blur()")
        page.touch(int(across * ratio), int(down * ratio), what)
        time.sleep(2)
        caret = page.evaluate(CARET)
        say(f"a tap {what} puts the caret at {caret}; the title ends at {head['title'][3]}")
        if not caret:
            wrong(f"a tap {what} put no caret in the note")
        elif json.loads(caret)[0] < head["title"][3]:
            wrong(f"a tap {what} draws the caret at {caret}, above the title's end at {head['title'][3]}")
        PHONE.keys_down(f"after the tap {what}")
def exports(page: Page) -> None:
    page.press("[data-phone-share]")
    page.wait_for("!!document.querySelector('[data-share-tab=export]')", "Share opening its sheet")
    time.sleep(1)
    PHONE.look("share sheet")
    page.press("[data-share-tab=export]")
    page.wait_for("!!document.querySelector('[data-export-out=md]')", "the Export tab")
    time.sleep(1)
    PHONE.shot("16-export")
    PHONE.look("export")
    PHONE.night(True)
    time.sleep(1)
    PHONE.shot("16-export-dark")
    PHONE.look("export")
    PHONE.night(False)
    time.sleep(1)
    page.press("[data-export-out=md]")
    PHONE.saves_out("Export as Markdown", "16-save", lambda one: one.startswith("Heron") and one.endswith(".md"), "heron")
    until = time.monotonic() + 20
    while time.monotonic() < until and not PHONE.resumed():
        time.sleep(1)
    if not PHONE.resumed():
        wrong("saving the export did not come back to Notes")
        adb("shell", "am", "start", "-W", "-n", f"{PHONE.package}/{phone_kit.ACTIVITY}")
    time.sleep(1)
    left = adb("shell", "run-as", PHONE.package, "find", ".", "-path", "*Exports*", check=False).strip()
    if "Heron" in left:
        wrong(f"the export was also kept in the app's own folder, where no one reaches it: {left}")
    page.wait_for("!document.querySelector('[data-share-tab]')", "the Share sheet closing once the export started")
def back_in_notes(what: str) -> None:
    until = time.monotonic() + 20
    while time.monotonic() < until and not PHONE.resumed():
        time.sleep(1)
    if not PHONE.resumed():
        wrong(f"{what} did not come back to Notes")
        adb("shell", "am", "start", "-W", "-n", f"{PHONE.package}/{phone_kit.ACTIVITY}")
    time.sleep(1)
def export_tab(page: Page, row: str) -> None:
    page.press("[data-phone-share]")
    page.wait_for("!!document.querySelector('[data-share-tab=export]')", "Share opening its sheet")
    time.sleep(1)
    page.press("[data-share-tab=export]")
    page.wait_for(f"!!document.querySelector({json.dumps(row)})", "the Export tab")
    page.evaluate(f"document.querySelector({json.dumps(row)}).scrollIntoView({{ block: 'center' }})")
    time.sleep(1)
    page.press(row)
def prints(page: Page) -> None:
    export_tab(page, "[data-export-out=pdf]")
    page.wait_for("!document.querySelector('[data-share-tab]')", "the Share sheet closing once the export started")
    page.wait_for("!!document.querySelector('[data-pdf-go]')?.checkVisibility()", "the PDF sheet")
    time.sleep(2)
    PHONE.shot("17-pdf-sheet")
    PHONE.look("pdf sheet")
    hidden = page.evaluate(
        "(() => { const go = document.querySelector('[data-pdf-go]').getBoundingClientRect();"
        " const hit = document.elementFromPoint((go.left + go.right) / 2, (go.top + go.bottom) / 2);"
        " return hit && hit.closest('[data-pdf-go]') ? '' : String(hit?.outerHTML.slice(0, 120)) })()"
    )
    if hidden:
        wrong(f"the PDF sheet's Export is covered by {hidden}")
    page.press("[data-pdf-go]")
    PHONE.prints_out("Export as PDF", "17-pdf", lambda one: one.startswith("Heron") and one.endswith(".pdf"), "A4")
    back_in_notes("saving the PDF")
    export_tab(page, "[data-export-print]")
    if PHONE.print_screen("Print", "18-print"):
        PHONE.back()
    back_in_notes("leaving the print screen")
    if page.evaluate("!!document.querySelector('[data-share-tab]')"):
        wrong("the Share sheet stayed open under the print screen")
    PHONE.look("note after printing")
def opens_and_closes() -> None:
    page = PHONE.page
    path = page.evaluate(
        f"(() => {{ const walk = (e) => (e ? [e.path, ...(e.children ?? []).flatMap(walk)] : []);"
        f" return walk({WS}.tree).find((p) => p.endsWith('Heron.md')) ?? null }})()"
    )
    page.evaluate(f"{WS}.openEntry({json.dumps(path)})")
    page.wait_for(f"{WS}.active?.doc?.includes('heron')", "the long note to open")
    page.evaluate(f"{WS}.closeActive()")
    page.wait_for(f"!{WS}.active?.doc?.includes('heron')", "the long note to close", 20)
DEPTH = "(history.state?.ordenDepth ?? 0)"
def opens(name: str) -> None:
    page = PHONE.page
    page.evaluate(f"{WS}.showPanel('tree')")
    page.wait_for(f"{WS}.panel === 'tree'", "the notes list")
    item = f'.panels:not(.right) [role=treeitem][data-path$="/{name}.md"]'
    page.wait_for(f"!!document.querySelector({json.dumps(item)})", f"{name} in the notes list", 120)
    time.sleep(1)
    page.press(item)
    page.wait_for(f"{WS}.panel === null && !!{WS}.active?.path?.endsWith('/{name}.md')", f"{name} open")
    PHONE.keys_down(f"after opening {name}")
def back_shows(said: str, what: str) -> None:
    PHONE.back()
    try:
        PHONE.page.wait_for(said, what, 20)
    except SystemExit as gave:
        wrong(str(gave))
def walks_back() -> None:
    page = PHONE.page
    opens("Alpha")
    tabs = page.evaluate(f"{WS}.tabs.length")
    for name in ("Beta", "Gamma"):
        opens(name)
    if page.evaluate(f"{WS}.tabs.length") != tabs:
        wrong("a tap in the list opened a tab beside the one shown")
    if page.evaluate(DEPTH) < 1:
        wrong("a note opened from the list has nothing for Back")
    back_shows(f"{WS}.panel === 'tree'", "Back from a note showing the list")
    if not page.evaluate(f"!!{WS}.active?.path?.endsWith('/Gamma.md')"):
        wrong("Back from a note closed it")
    page.evaluate(f"{WS}.showPanel('search')")
    time.sleep(1)
    back_shows(f"{WS}.panel === 'tree'", "Back from Search showing the notes")
    opens("Beta")
    if not PHONE.resumed():
        wrong("Back through the notes left the app")
        PHONE.again()
def kept() -> str:
    return str(PHONE.page.evaluate(f"JSON.stringify([{WS}.active?.id ?? null, {WS}.active?.doc?.length ?? null])"))
def both_lights() -> None:
    PHONE.page.evaluate(f"{WS}.closePanel()")
    time.sleep(1)
    PHONE.night(True)
    try:
        if not PHONE.look("note")["dark"]:
            wrong("the page does not hear that the phone went dark")
        PHONE.shot("11-dark-note")
        PHONE.page.evaluate(f"{WS}.showPanel('tree')")
        time.sleep(1)
        PHONE.look("list")
        PHONE.shot("12-dark-list")
        PHONE.page.evaluate(f"{WS}.closePanel()")
    finally:
        PHONE.night(False)
def long_list() -> None:
    page = PHONE.page
    page.wait_for(f"{WS}.spaces.some((one) => one.name === {json.dumps(LONG)})", "the long space to arrive", 150)
    page.evaluate(
        f"(() => {{ const found = {WS}.spaces.find((one) => one.name === {json.dumps(LONG)});"
        f" return {WS}.showSpace(found.id) }})()"
    )
    page.wait_for(
        f"(() => {{ const walk = (e) => (e ? 1 + (e.children ?? []).reduce((sum, one) => sum + walk(one), 0) : 0);"
        f" const held = walk({WS}.tree); window.__rows = held; return held > {ROWS} }})()",
        f"{ROWS} notes to come down",
        600,
    )
    say(f"the list holds {page.evaluate('window.__rows')} rows")
    page.evaluate(f"{WS}.showPanel('tree')")
    time.sleep(2)
    PHONE.shot("13-long-list")
    PHONE.flung("the list of a thousand notes")
    page.evaluate(f"{WS}.closePanel()")
EXACT = "Exact"
EDITS = 200
SYNC_SEED = int(os.environ.get("ORDEN_SYNC_SEED", "2286"))
HERE = """(async (root) => {
  const ws = window.ordenApp.workspace
  await ws.writesSettled()
  await ws.loadTree()
  const out = {}
  for (const note of ws.notes) {
    if (note.path.startsWith(root + '/')) out[note.path.slice(root.length + 1)] = (await ws.noteText(note.path)) ?? ''
  }
  return JSON.stringify(out)
})"""
DOES = """(async ([kind, id, marker, name]) => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  await ws.loadTree()
  const note = ws.notes.find((one) => one.path.startsWith(root + '/') &&
    (one.name === id + '.md' || one.name.startsWith(id + ' ')))
  let said = 'done'
  let written = null
  if (kind === 'create') written = await ws.noteFrom(`# ${id}\\n\\n${marker}\\nanchor\\n`, root)
  else if (!note) said = 'missing'
  else if (kind === 'edit') {
    const text = (await ws.noteText(note.path)) ?? ''
    const at = text.indexOf('\\nanchor')
    if (at < 0) said = 'missing'
    else await ws.writeNoteText(note.path, text, text.slice(0, at + 1) + marker + '\\n' + text.slice(at + 1))
    written = note.path
  } else if (kind === 'rename') await ws.rename(note.path, name)
  else await ws.remove(note.path, false)
  if (marker && said === 'done') said = written && (await ws.noteText(written))?.includes(marker) ? 'done' : 'refused'
  for (const tab of [...ws.tabs]) ws.close(tab.id)
  return said
})"""
class Server:
    def __init__(self, token: str, space: str) -> None:
        self.token, self.space = token, space
    def asked(self, path: str, body: Any = None, method: str | None = None) -> Any:
        return harness.request(path, self.token, body, method, refused=True)
    def listed(self) -> dict[str, str]:
        found: dict[str, str] = {}
        since = 0
        while True:
            said = self.asked(f"/v1/spaces/{self.space}/changes?since={since}")
            for one in said["notes"]:
                found.pop(next((path for path, at in found.items() if at == one["id"]), ""), None)
                if not one["deleted"]:
                    found[one["path"]] = one["id"]
            since = said["cursor"]
            if not said["more"]:
                return found
    def files(self) -> dict[str, str]:
        return {path: self.asked(f"/v1/notes/{at}").get("content", "") for path, at in self.listed().items()}
    def does(self, kind: str, note: str, marker: str, name: str) -> str:
        if kind == "create":
            body = {"path": f"{note}.md", "content": f"# {note}\n\nanchor\n{marker}\n"}
            said = self.asked(f"/v1/spaces/{self.space}/notes", body)
            return "done" if "note" in said and "status" not in said else f"refused {said.get('status')}"
        named = [at for path, at in self.listed().items() if path == f"{note}.md" or path.startswith(f"{note} ")]
        at = named[0] if named else None
        if at is None:
            return "missing"
        if kind == "delete":
            return "done" if self.asked(f"/v1/notes/{at}", method="DELETE").get("ok") else "refused"
        for _ in range(8):
            held = self.asked(f"/v1/notes/{at}")
            if held.get("status") == 404:
                return "missing"
            text = held["content"]
            body = {"content": text, "baseVersion": held["note"]["version"]}
            if kind == "edit":
                body["content"] = text + ("" if text.endswith("\n") else "\n") + f"{marker}\n"
            else:
                body["path"] = name
            said = self.asked(f"/v1/notes/{at}", body, "PUT")
            if "status" not in said:
                return "done"
            if said["status"] not in (409, 503):
                return f"refused {said['status']}"
            time.sleep(0.3)
        return "refused 409"
def phone_files(root: str) -> dict[str, str]:
    return json.loads(PHONE.page.evaluate(f"{HERE}({json.dumps(root)})"))
def settled(server: Server, root: str) -> tuple[dict[str, str], dict[str, str]]:
    until = time.monotonic() + 300
    last: tuple[dict[str, str], dict[str, str]] | None = None
    while True:
        PHONE.page.evaluate("window.ordenApp.sync.nudge()")
        time.sleep(5)
        try:
            PHONE.page.wait_for("window.ordenApp.sync.status !== 'syncing'", "the phone to stop syncing", 60)
        except SystemExit as gave:
            say(str(gave))
        both = (phone_files(root), server.files())
        if (both[0] == both[1] and both == last) or time.monotonic() > until:
            return both
        last = both
def exact(worker: harness.Worker) -> None:
    pick = random.Random(SYNC_SEED)
    say(f"sync is exact: {EDITS} edits from the phone and the server, the phone's network cut at random")
    say(f"sync is exact: seed {SYNC_SEED}, run again with ORDEN_SYNC_SEED={SYNC_SEED}")
    space = harness.request("/v1/spaces", SEEDED["token"], {"name": EXACT})["space"]["id"]
    server = Server(SEEDED["token"], space)
    gap = phone_kit.Gap(phone_kit.PORT)
    try:
        adb("reverse", f"tcp:{phone_kit.PORT}", f"tcp:{gap.port}")
        worker.sql(f"update users set sync_version = 2 where email = '{EMAIL}'")
        adb("shell", "am", "force-stop", PHONE.package)
        PHONE.again()
        page = PHONE.page
        page.wait_for(f"{WS}.spaces.some((one) => one.name === {json.dumps(EXACT)})", "the space to sync to", 150)
        page.evaluate(
            f"(() => {{ const found = {WS}.spaces.find((one) => one.name === {json.dumps(EXACT)});"
            f" return {WS}.showSpace(found.id) }})()"
        )
        root = page.wait_for(
            f"{WS}.activeSpace?.name === {json.dumps(EXACT)} && {WS}.activeSpace.root", "the space to show", 60
        )
        page.wait_for("window.ordenApp.sync.version === 2", "the phone to sync as version 2", 60)
        typed: dict[str, list[str]] = {}
        retired: set[str] = set()
        live: list[str] = []
        done: list[list[Any]] = []
        made = marks = away = 0
        while len(done) < EDITS:
            if away:
                away -= 1
                if not away:
                    gap.mend()
            elif pick.random() < 0.1:
                away = pick.randint(1, 8)
                gap.cut_soon(pick.uniform(0, 1.5))
            kind = pick.choices(["create", "edit", "both", "rename", "delete"], [2, 4, 1.5, 1.5, 1])[0]
            if not live:
                kind = "create"
            elif kind == "both" and len(done) == EDITS - 1:
                kind = "edit"
            note = pick.choice(live) if live else ""
            moves = [("phone", "edit"), ("server", "edit")]
            if kind != "both":
                moves = [(pick.choice(["phone", "server"]), kind)]
            for who, how in moves:
                if how == "create" or note not in live:
                    made += 1
                    how, note = "create", f"S{made:03}"
                    live.append(note)
                marks += 1
                marker = f"mk{marks}z" if how in ("create", "edit") else ""
                name = f"{note} r{marks}.md"
                said = (
                    PHONE.page.evaluate(f"{DOES}({json.dumps([how, note, marker, name])})")
                    if who == "phone"
                    else server.does(how, note, marker, name)
                )
                if said == "missing":
                    made += 1
                    how, note, marker = "create", f"S{made:03}", f"mk{marks}z"
                    live.append(note)
                    said = (
                        PHONE.page.evaluate(f"{DOES}({json.dumps([how, note, marker, name])})")
                        if who == "phone"
                        else server.does(how, note, marker, name)
                    )
                if marker and said == "done":
                    typed[marker] = [note, f"the {who}"]
                if how == "delete":
                    retired.add(note)
                    live.remove(note)
                done.append([who, how, note, marker, said, gap.down])
            time.sleep(pick.uniform(0, 0.8))
        gap.mend()
        began = time.monotonic()
        phone, there = settled(server, root)
        PHONE.notes["syncSettled"] = round(time.monotonic() - began, 1)
        PHONE.notes["syncCuts"] = float(gap.cuts)
        found = phone_kit.exactness(phone, there, typed, retired)
        (PHONE.shots / "sync-exact.json").write_text(
            json.dumps({"seed": SYNC_SEED, "edits": done, "phone": phone, "server": there, **found}, indent=2),
            encoding="utf-8",
        )
        PHONE.notes["syncWords"] = float(len(typed))
        for who in ("phone", "server"):
            if not any(one[:2] == [who, "edit"] and one[4] == "done" for one in done):
                wrong(f"sync is exact: the {who} wrote none of its edits, so the gate measured nothing")
        held = page.evaluate("(window.ordenApp.sync.engine?.heldNotes ?? []).map((one) => one.name)")
        say(f"sync is exact: {len(done)} edits, {gap.cuts} cuts, {len(there)} notes; held on the phone: {held}")
        for kind in ("lost", "doubled", "differing"):
            for one in found[kind]:
                say(f"sync is not exact, {kind}: {one}")
        PHONE.gates["syncLost"] = float(len(found["lost"]))
        PHONE.gates["syncDoubled"] = float(len(found["doubled"]))
        PHONE.gates["syncDiffering"] = float(len(found["differing"]))
    finally:
        gap.mend()
        adb("reverse", f"tcp:{phone_kit.PORT}", f"tcp:{phone_kit.PORT}")
        gap.close()
SHARED = "Huts along the alpine route"
def shares(page: Page) -> None:
    adb(
        "shell",
        "am",
        "start",
        "-W",
        "-a",
        "android.intent.action.SEND",
        "-t",
        "text/plain",
        "--es",
        "android.intent.extra.SUBJECT",
        f"'{SHARED}'",
        "--es",
        "android.intent.extra.TEXT",
        "'https://huts.example/route'",
        "-n",
        f"{PHONE.package}/{phone_kit.ACTIVITY}",
    )
    try:
        page.wait_for("!!document.querySelector('[data-share-sheet]')", "a share opening the share sheet", 30)
    except SystemExit as gave:
        wrong(str(gave))
        return
    time.sleep(1)
    PHONE.keys_down("when a share opens its sheet")
    PHONE.shot("14-share-sheet")
    title = page.evaluate("document.querySelector('[data-share-title]')?.value ?? ''")
    if title != SHARED:
        wrong(f"the sheet does not offer the subject as the title: {title!r}")
    space = page.evaluate(
        f"[...document.querySelectorAll('[data-share-space]')].find((one) => one.textContent.includes({json.dumps(SPACE)}))?.dataset.shareSpace ?? ''"
    )
    if not space:
        wrong(f"the sheet does not offer the space {SPACE}")
        return
    page.press(f"[data-share-space='{space}']")
    time.sleep(2)
    rows = page.evaluate(
        "[...document.querySelectorAll('[data-share-place]')].map((one) => [one.querySelector('.orden-row-label').textContent.trim(), one.classList.contains('is-on')])"
    )
    say(f"share: the rows of {SPACE}: {rows}")
    if not rows or rows[0] != ["Top of space", True]:
        wrong(f"the top of {SPACE} is not the first row, chosen: {rows}")
    page.press("[data-share-save]")
    page.wait_for(
        f"{WS}.files.some((one) => one.path.endsWith({json.dumps(f'/{SHARED}.md')}))",
        "the shared note written in the space chosen",
        30,
    )
    page.wait_for("!!document.querySelector('[data-share-told]')", "a toast saying where the share went")
    PHONE.shot("15-share-saved")
    page.press("[data-share-told] button")
    page.wait_for(f"({WS}.active?.name ?? '').startsWith({json.dumps(SHARED)})", "Open on the toast opening the note")
def seed(worker: harness.Worker) -> None:
    token = worker.account(EMAIL)
    SEEDED["token"] = token
    SEEDED["space"] = harness.request("/v1/spaces", token, {"name": SPACE})["space"]["id"]
    harness.request(f"/v1/spaces/{SEEDED['space']}/notes", token, {"path": "Heron.md", "content": HERON})
    for name in ("Alpha", "Beta", "Gamma"):
        harness.request(f"/v1/spaces/{SEEDED['space']}/notes", token, {"path": f"{name}.md", "content": f"# {name}"})
    long = harness.request("/v1/spaces", token, {"name": LONG})["space"]["id"]
    for at in range(ROWS + 1):
        harness.request(f"/v1/spaces/{long}/notes", token, {"path": f"Reed {at:04}.md", "content": f"Reed {at}"})
KINDS = {
    "note": "",
    "canvas": f"{WS}.createCanvas({WS}.activeSpace.root, 'Board.canvas')",
    "pages": f"{WS}.createPages({WS}.activeSpace.root, 'Book.pages')",
    "settings": "window.ordenApp.settings.show('general')",
    "empty": f"[...{WS}.tabs].forEach((tab) => {WS}.close(tab.id))",
}
def tablet_sides() -> None:
    def each(shape: str) -> None:
        for kind, show in KINDS.items():
            if kind == "note":
                heron()
            else:
                PHONE.page.evaluate(f"void ({show})")
            PHONE.page.evaluate(f"{WS}.closePanel(); {WS}.closeRight()")
            time.sleep(2)
            PHONE.side_turns(f"19-{shape}-{kind}", "left", f"{WS}.openOn('left') !== null")
            if kind == "note":
                PHONE.page.evaluate(f"{WS}.closePanel()")
                time.sleep(1)
                PHONE.side_turns(f"19-{shape}-{kind}", "right", f"{WS}.openOn('right') !== null")
    PHONE.in_shapes("19-sides", phone_kit.TABLET, each)
    heron()
STILL = "matchMedia('(prefers-reduced-motion: reduce)').matches"
SETTLED = """new Promise((done) => {
  const store = window.ordenApp.pages.current.store
  let last = null, same = 0
  const step = () => {
    const now = store.camera.y
    same = now === last ? same + 1 : 0
    last = now
    if (same >= 10) done(true)
    else requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
})"""
FLICK = """(() => {
  const store = () => window.ordenApp.pages.current.store
  const top = () => store().camera.y * store().camera.scale
  const seen = { moves: [], up: null, cancel: null, touch: null, from: top(), lifted: null, later: null }
  const kinds = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']
  const heard = (event) => {
    if (event.pointerType !== 'touch') return
    if (event.type === 'pointerdown') seen.touch = getComputedStyle(event.target.closest('.pages') ?? event.target).touchAction
    else if (event.type === 'pointermove') seen.moves.push(event.timeStamp)
    else {
      seen[event.type === 'pointerup' ? 'up' : 'cancel'] = event.timeStamp
      seen.lifted = top()
      const look = (now) => (now - event.timeStamp >= 500 ? (seen.later = top()) : requestAnimationFrame(look))
      requestAnimationFrame(look)
      for (const kind of kinds) removeEventListener(kind, heard, true)
    }
  }
  for (const kind of kinds) addEventListener(kind, heard, true)
  window.flickSeen = seen
})()"""
def flicks(what: str) -> None:
    page = PHONE.page
    across, down = phone_kit.screen()
    finger = down * 0.45 / page.evaluate("devicePixelRatio")
    went = []
    for turn in range(3):
        page.evaluate("window.ordenApp.pages.current.store.turnTo(1)")
        page.wait_for(SETTLED, f"{what}: the pages to stand still at the top", 10)
        page.evaluate(FLICK)
        adb("shell", "input", "swipe", str(across // 2), str(int(down * 0.75)), str(across // 2), str(int(down * 0.3)), "60")
        seen = json.loads(page.wait_for("window.flickSeen.later !== null && JSON.stringify(window.flickSeen)", f"{what}: the flick", 10))
        moves = seen["moves"]
        gaps = [round(later - one, 1) for one, later in zip(moves, moves[1:])]
        lift = round(seen["up"] - moves[-1], 1) if seen["up"] is not None and moves else None
        say(
            f"{what}: flick {turn + 1}: {len(moves)} moves {gaps} ms apart, the lift {lift} ms after the last,"
            f" cancelled: {seen['cancel'] is not None}, touch-action {seen['touch']}; the page went"
            f" {seen['lifted'] - seen['from']:.0f} with the finger and {seen['later'] - seen['lifted']:.0f} in the 500 ms after"
        )
        went.append(seen["later"] - seen["lifted"])
    on = sorted(went)[1]
    if on < finger / 4:
        wrong(f"{what}: flicked pages went on {on:.0f} after the finger of {finger:.0f} lifted, they did not coast")
def pages_coast() -> None:
    page = PHONE.page
    def each(shape: str) -> None:
        page.evaluate(f"void {WS}.createPages({WS}.activeSpace.root, 'Kestrel.pages')")
        page.wait_for(
            f"!!{WS}.active?.path?.endsWith('/Kestrel.pages') && !!window.ordenApp.pages.current?.store.canAdd", "the new notebook"
        )
        page.evaluate("(() => { const store = window.ordenApp.pages.current.store; while (store.count < 30 && store.addPage()); })()")
        page.wait_for("window.ordenApp.pages.current.store.count === 30", "a notebook of 30 pages")
        page.evaluate(f"{WS}.closePanel(); {WS}.closeRight()")
        was = adb("shell", "settings", "get", "global", "animator_duration_scale").strip().replace("null", "1")
        adb("shell", "settings", "put", "global", "animator_duration_scale", "0")
        try:
            try:
                page.wait_for(STILL, f"{shape}: the page to hear animator_duration_scale 0", 10)
            except SystemExit as gave:
                wrong(str(gave))
            flicks(f"{shape} with reduced motion")
        finally:
            adb("shell", "settings", "put", "global", "animator_duration_scale", was)
    PHONE.in_shapes("21-pages", {"tablet-upright": phone_kit.TABLET["tablet-upright"]}, each)
    heron()
PLOVER = 3
def paper(pages: int) -> bytes:
    kids = " ".join(f"{3 + at} 0 R" for at in range(pages))
    objects = [b"<</Type/Catalog/Pages 2 0 R>>", f"<</Type/Pages/Kids[{kids}]/Count {pages}>>".encode("latin-1")]
    objects += [b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>"] * pages
    out = bytearray(b"%PDF-1.4\n")
    places = []
    for number, body in enumerate(objects, 1):
        places.append(len(out))
        out += b"%d 0 obj" % number + body + b"endobj\n"
    table = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % one for one in places)
    out += b"trailer<</Root 1 0 R/Size %d>>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, table)
    return bytes(out)
def opens_a_pdf() -> None:
    page = PHONE.page
    root = page.evaluate(f"{WS}.activeSpace.root.replace(/\\/+$/, '')")
    held = PHONE.shots / "Plover.pdf"
    held.write_bytes(paper(PLOVER))
    adb("push", str(held), f"{root}/Plover.pdf")
    engine = page.evaluate("navigator.userAgent.match(/Chrome\\/[0-9]+/)?.[0] ?? navigator.userAgent")
    if not engine.startswith("Chrome/") or int(engine[len("Chrome/"):]) >= 119:
        wrong(f"this step must run on an engine without Promise.withResolvers, before Chrome 119, and ran on {engine}")
    page.evaluate(f"void {WS}.openPdf({json.dumps(root + '/Plover.pdf')}, 1)")
    try:
        page.wait_for(
            f"({WS}.active?.path ?? '').includes('/Plover') && window.ordenApp.pages.current?.store.count === {PLOVER}",
            f"Plover.pdf to open as a notebook of {PLOVER} pages on {engine}",
        )
        say(f"Plover.pdf opened as a notebook of {PLOVER} pages on {engine}")
    except SystemExit as gave:
        wrong(str(gave))
WORKERS_ENDED = """(() => {
  const seen = (step) => performance.getEntriesByName(`orden: ${step}`).length
  return seen('pdf worker started') === seen('pdf worker ended') && seen('paper drawn away') === seen('paper worker ended')
})()"""
def steps(worker: harness.Worker) -> None:
    page = PHONE.page
    without_an_account(page)
    signs_in(page, worker)
    other_sheets(page)
    syncs_down(page)
    caret_stays_seen(page)
    table_holds_still(page)
    syncs_up(page, worker, SEEDED["space"])
    undoes_and_redoes(page)
    PHONE.keys_down("after the last note")
    shares(page)
    back_order()
    both_lights()
    long_list()
    PHONE.starts()
    heron()
    note_head(PHONE.page)
    exports(PHONE.page)
    prints(PHONE.page)
    PHONE.shaped("note", kept, heron)
    tablet_sides()
    pages_coast()
    opens_a_pdf()
    if phone_kit.NIGHT:
        PHONE.page.evaluate(f"[...{WS}.tabs].forEach((tab) => {WS}.close(tab.id))")
        heron()
        PHONE.page.wait_for(WORKERS_ENDED, "the PDF workers to end with the last PDF closed")
        PHONE.memory(opens_and_closes)
        PHONE.background(PHONE.asked)
        exact(worker)
    PHONE.released()
def main() -> int:
    return PHONE.run(
        steps, seed, "Orden Notes on a phone: written, signed in, synced both ways, every field above the keyboard"
    )
if __name__ == "__main__":
    sys.exit(main())
