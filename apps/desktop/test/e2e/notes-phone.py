import json
import os
import random
import sys
import time
from typing import Any
import harness
import kit
import phone_kit
from phone_kit import adb, keys_come, keys_gone, on_top, there, until

EMAIL = "ada@example.com"
SPACE, LONG, EXACT = "Field notes", "Thousand", "Exact"
ROWS, EDITS = 1000, 200
SYNC_SEED = int(os.environ.get("ORDEN_SYNC_SEED", "2286"))
SHARED = "Huts along the alpine route"
TABLE = "\n\n| day | lift |\n| --- | --- |\n| mon | 80 |\n| tue | 85 |\n\nend\n"
HERON = "A heron stands in the reeds.\n\n" + "\n\n".join(f"Reed {at} bends over the water." for at in range(1, 90))
WS = "window.ordenApp.workspace"
CELL = "document.querySelector('.cm-content td[data-row=\"1\"][data-column=\"0\"]')"
PROMPT = ".sheet[role=dialog] form input"
LIST = ".panels:not(.right)"
CARET = """(() => {
  const picked = getSelection()
  const range = picked?.rangeCount ? picked.getRangeAt(0) : null
  const drawn = range && ([...range.getClientRects()].at(-1) ?? range.getBoundingClientRect())
  const rect = drawn?.height ? drawn : document.querySelector('.cm-cursor-primary, .cm-cursor')?.getBoundingClientRect()
  return rect?.height ? rect.bottom : null
})()"""
HERE = """(async (root) => {
  const ws = window.ordenApp.workspace
  await ws.writesSettled()
  await ws.loadTree()
  const out = {}
  for (const note of ws.notes) {
    if (note.path.startsWith(root + '/')) out[note.path.slice(root.length + 1)] = (await ws.noteText(note.path)) ?? ''
  }
  return out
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
PHONE = phone_kit.Phone(__file__, "notes")
check, wrong = PHONE.check, PHONE.wrong
SEEDED: dict[str, str] = {}
def shows(space: str) -> None:
    page = PHONE.page
    page.wait_for(f"{WS}.spaces.some((one) => one.name === {json.dumps(space)})", f"the space {space} to arrive", 150)
    page.evaluate(f"void {WS}.showSpace({WS}.spaces.find((one) => one.name === {json.dumps(space)}).id)")
    page.wait_for(f"{WS}.activeSpace?.name === {json.dumps(space)}", f"{space} to show")
def opens(name: str) -> None:
    page = PHONE.page
    found = f"{WS}.files.find((one) => one.path.endsWith({json.dumps(f'/{name}.md')}))?.path"
    path = page.wait_for(found, f"{name} in the space", 120)
    page.evaluate(f"void {WS}.openEntry({json.dumps(path)})")
    page.wait_for(f"{WS}.active?.path === {json.dumps(path)} && {there('.cm-content')}", f"{name} open")
    page.evaluate(f"{WS}.closePanel()")
def heron() -> None:
    shows(SPACE)
    opens("Heron")
def kept() -> Any:
    return PHONE.page.evaluate(f"[{WS}.active?.path ?? null, {WS}.active?.doc?.length ?? null]")
def asks() -> None:
    PHONE.page.evaluate("void window.ordenApp.prompt.ask('app', { title: 'Name this', value: 'wren' })")
    PHONE.page.wait_for(f"document.activeElement?.matches({json.dumps(PROMPT)})", "the prompt sheet to take the keyboard")
def server_notes() -> dict[str, str]:
    return Server(SEEDED["token"], SEEDED["space"]).files()
def writes_without_an_account() -> None:
    page = PHONE.page
    PHONE.stands("first screen", "input[type=email]")
    button = "[...document.querySelectorAll('button')].find((one) => one.innerText.trim() === 'Use without an account')"
    page.evaluate(f"{button}.click()")
    page.leaves("input[type=email]")
    page.wait_for(f"!!{WS}.activeSpace", "a space")
    page.evaluate(f"{WS}.showPanel('tree')")
    page.press(f"{LIST} button[aria-label='New note']")
    page.wait_for(f"{WS}.panel === null && {WS}.active?.doc === ''", "a new note")
    PHONE.types("kestrel hovers", ".cm-content", "the first note")
    PHONE.stands("note", ".cm-content")
    path = page.evaluate(f"{WS}.save({WS}.active)")
    PHONE.again()
    PHONE.page.wait_for(f"{WS}.files.some((one) => one.path === {json.dumps(path)})", "the note after the app was closed")
    kept_words = PHONE.page.evaluate(f"{WS}.noteText({json.dumps(path)})")
    check("kestrel hovers" in (kept_words or ""), f"the note written without an account holds {kept_words!r} once the app was closed")
def signs_in(worker: harness.Worker) -> None:
    PHONE.page.evaluate("window.ordenApp.account.form.open = true")
    PHONE.signs_in(worker, EMAIL, [".panel button[type=submit]"], turned=True)
    PHONE.page.wait_for("window.ordenApp.account.syncable", "the account settled")
    PHONE.keys_down("after signing in")
def fields_stand_above_the_keyboard() -> None:
    page = PHONE.page
    asks()
    PHONE.in_every_shape("prompt", PROMPT, [".sheet[role=dialog] form .orden-button:not(.is-quiet)"], tight=True)
    page.evaluate("window.ordenApp.prompt.dismiss()")
    page.leaves(PROMPT)
    page.evaluate(f"{WS}.showPanel('search')")
    page.shows(f"{LIST} input", "the search panel")
    PHONE.above_keys("search", f"{LIST} input", [LIST])
    PHONE.keys_down("after searching")
def notes_sync_both_ways() -> None:
    heron()
    page = PHONE.page
    across, down = phone_kit.screen()
    page.touch(across // 3, down * 3 // 4, "the long note")
    top = keys_come(15)
    if top is None:
        raise SystemExit("the keyboard never came up over the long note")
    caret, edge = page.evaluate(CARET), top / page.evaluate("devicePixelRatio")
    check(caret and caret <= edge + 1, f"the caret ends at {caret}, the keyboard starts at {edge:.0f}")
    PHONE.shot("caret")
    adb("shell", "input", "text", "plover")
    held = f"{WS}.active?.doc?.includes('plover')"
    page.wait_for(held, "the word typed")
    for name, has in (("Undo", False), ("Redo", True)):
        page.press(f".orden-bar.docked button[aria-label={name}]")
        page.wait_for(f"{held} === {json.dumps(has)}", f"{name} on the bar", 15)
        check(page.evaluate("!!document.activeElement?.closest('.cm-content')"), f"{name} on the bar took the focus from the note")
    check(until(120, lambda: "plover" in server_notes()["Heron.md"], 3), "the word typed on the phone never reached the server")
def a_suggested_note_is_linked() -> None:
    heron()
    page = PHONE.page
    if keys_come(5) is None:
        across, down = phone_kit.screen()
        page.touch(across // 3, down * 3 // 4, "the long note")
        if keys_come(15) is None:
            raise SystemExit("the keyboard never came up over the long note")
    adb("shell", "input", "text", "%s[[Alph")
    row = ".cm-tooltip-autocomplete li"
    page.shows(row, "a note to link")
    PHONE.shot("link")
    low, bar = page.evaluate("['.cm-tooltip-autocomplete', '.orden-bar.docked'].map((one) => document.querySelector(one).getBoundingClientRect()).map(({ top, bottom }, at) => at ? top : bottom)")
    check(low <= bar + 1, f"the notes to link end at {low}, the bar starts at {bar}")
    page.press(row)
    page.wait_for(f"{WS}.active?.doc?.includes('[[Alpha]]')", "the link written", 15)
def a_table_holds_still_under_the_finger() -> None:
    shows(SPACE)
    page = PHONE.page
    PHONE.keys_down("before the table")
    page.evaluate(f"{WS}.noteFrom({json.dumps('Lifts' + HERON + TABLE)}, {WS}.activeSpace.root).then((path) => {WS}.openEntry(path))")
    drawn = f"(document.querySelectorAll('.cm-scroller').forEach((one) => {{ one.scrollTop = one.scrollHeight }}), !!{CELL}?.isContentEditable)"
    page.wait_for(drawn, "the table under the long note to draw")
    page.evaluate(f"{CELL}.scrollIntoView({{ block: 'center' }})")
    page.press('.cm-content td[data-row="1"][data-column="0"]')
    if keys_come(15) is None:
        raise SystemExit("the keyboard never came up over the table")
    page.wait_for(f"document.activeElement === {CELL}", "the cell to take the focus", 15)
    scrolled = f"{CELL}.closest('.cm-scroller').scrollTop"
    before, line = page.evaluate(scrolled), page.evaluate(f"{CELL}.getBoundingClientRect().height")
    for count in range(1, 11):
        adb("shell", "input", "text", "x")
        page.wait_for(f"{CELL}.textContent === 'tue{'x' * count}'", f"letter {count} in the cell", 15)
    moved = page.evaluate(scrolled) - before
    check(abs(moved) <= line, f"ten letters in a cell moved the note by {moved}")
    PHONE.sees(f"{WS}.active?.doc?.includes('tue{'x' * 10}')", "the letters typed in the cell in the note")
def a_share_becomes_a_note() -> None:
    page = PHONE.page
    shows(SPACE)
    PHONE.share("https://huts.example/route", SHARED)
    title = page.evaluate("document.querySelector('[data-share-title]')?.value")
    check(title == SHARED, f"the sheet offers {title!r} as the title, not the subject")
    space = page.evaluate(
        f"[...document.querySelectorAll('[data-share-space]')].find((one) => one.textContent.includes({json.dumps(SPACE)}))?.dataset.shareSpace"
    )
    page.press(f"[data-share-space='{space}']")
    PHONE.stands("share sheet", "[data-share-place].is-on")
    page.press("[data-share-save]")
    page.shows("[data-share-told]", "a toast saying where the share went")
    page.press("[data-share-told] button")
    page.wait_for(f"({WS}.active?.name ?? '').startsWith({json.dumps(SHARED)})", "Open on the toast opening the note")
def stays(what: str) -> None:
    time.sleep(2)
    if not PHONE.resumed():
        wrong(f"Back {what} left the app")
        PHONE.front()
FRAME = "window.driven"
FRAMED = """(async () => {
  const frame = (window.driven = document.createElement('iframe'))
  frame.srcdoc = '<p>page</p>'
  const there = new Promise((done) => (frame.onload = () => requestAnimationFrame(done)))
  document.body.append(frame)
  await there
  const was = history.length
  frame.contentWindow.location.hash = 'on'
  return was
})()"""
def back_closes_one_layer_at_a_time() -> None:
    heron()
    opens("Alpha")
    page = PHONE.page
    PHONE.back()
    page.wait_for(f"{WS}.panel === null && {WS}.active?.path?.endsWith('/Heron.md')", "Back from a note that another note led to")
    page.evaluate(f"{WS}.showPanel('tree')")
    for turn in range(2):
        page.press(f'{LIST} [role=treeitem][data-path$="/Alpha.md"]')
        page.wait_for(f"{WS}.panel === null && {WS}.active?.path?.endsWith('/Alpha.md')", "Alpha opened from the list")
        if turn == 0:
            PHONE.back()
            page.wait_for(f"{WS}.panel === 'tree'", "Back from a note showing the list")
    asks()
    PHONE.keys_down("over the prompt sheet")
    PHONE.back()
    page.leaves(PROMPT, "Back closing the sheet")
    stays("from a sheet")
    grown = page.evaluate(FRAMED)
    page.wait_for(f"history.length === {grown + 1}", "a page in a frame that went one page on")
    asks()
    PHONE.keys_down("over the prompt sheet with a page in a frame")
    PHONE.back()
    page.leaves(PROMPT, "Back closing the sheet over a page in a frame")
    check(page.evaluate(f"{FRAME}.contentWindow.location.hash") == "#on", "Back over a sheet stepped the page in the frame")
    page.evaluate(f"{FRAME}.remove()")
    asks()
    PHONE.above_keys("prompt", PROMPT, [])
    PHONE.back()
    check(keys_gone(15), "Back did not close the keyboard")
    stays("with the keyboard up")
    check(page.evaluate(there(PROMPT)), "Back with the keyboard up closed the sheet under it as well")
    PHONE.back()
    page.leaves(PROMPT, "Back closing the sheet once the keyboard is gone")
    PHONE.steps_out(kept)
def both_lights() -> None:
    heron()
    PHONE.night(True)
    try:
        PHONE.stands("dark note", ".cm-content")
        PHONE.page.evaluate(f"{WS}.showPanel('tree')")
        PHONE.stands("dark list", f"{LIST} [role=treeitem]")
    finally:
        PHONE.night(False)
def the_note_outlives_its_screen() -> None:
    heron()
    page, held = PHONE.page, kept()
    colours = json.dumps({"android.theme.customization.system_palette": "B52121", "android.theme.customization.color_source": "preset"})
    page.evaluate("void (window.sameScreen = true)")
    for named, change in (
        ("bold text", "settings put secure font_weight_adjustment 300"),
        ("the wallpaper's colours", f"settings put secure theme_customization_overlay_packages '{colours}'"),
        ("a language from right to left", f"cmd locale set-app-locales {PHONE.package} --locales ar"),
    ):
        adb("shell", change)
        time.sleep(4)
        check(PHONE.lives() and page.evaluate("window.sameScreen && document.visibilityState === 'visible'"), f"{named} built the screen anew")
        page.found()
    adb("shell", "settings put secure font_weight_adjustment 0")
    adb("shell", f"cmd locale set-app-locales {PHONE.package} --locales en-US")
    PHONE.outlives_its_page()
    PHONE.page.wait_for(f"{WS}.active?.path === {json.dumps(held[0])}", "the note on a screen built anew")
def a_thousand_notes_are_flung() -> None:
    shows(LONG)
    PHONE.page.wait_for(f"{WS}.files.length > {ROWS}", f"{ROWS} notes to come down", 600)
    PHONE.page.evaluate(f"{WS}.showPanel('tree')")
    tree = f"document.querySelector(\"{LIST} [data-panel='tree']\")"
    PHONE.page.shows(f"{LIST} [role=treeitem]", "the long list")
    PHONE.page.evaluate(f"{tree}.scrollTop = {tree}.scrollHeight")
    PHONE.stands("end of the long list", f'{LIST} [role=treeitem][data-path$="/Reed {ROWS:04}.md"]')
    PHONE.page.evaluate(f"{tree}.scrollTop = 0")
    PHONE.flung("the list of a thousand notes")
def the_screen_ends_without_a_crash() -> None:
    heron()
    before = kept()
    running = lambda: adb("shell", "pidof", PHONE.package, check=False).strip()
    for _ in range(4):
        own = running()
        PHONE.home()
        adb("shell", f"am start -W -f 0x10008000 -n {PHONE.package}/{phone_kit.ACTIVITY}")
        check(until(20, lambda: running() not in ("", own)), "the app did not end with its screen, so nothing is shown")
        PHONE.reconnect()
        check(until(20, lambda: kept() == before), f"the note did not come back: {before!r} became {kept()!r}")
def shares(row: str) -> None:
    page = PHONE.page
    page.press("[data-phone-share]")
    page.shows("[data-share-tab=export]", "Share opening its sheet")
    page.press("[data-share-tab=export]")
    page.shows(row, "the Export tab")
    page.press(row)
def prints(shot: str, shown: str = "destination_spinner") -> bool:
    ready = lambda: any(one.get("resource-id", "").endswith(f":id/{shown}") for one in PHONE.drawn(shot))
    if until(30, lambda: on_top("printspooler"), 1) and until(30, ready, 2):
        return True
    wrong(f"{shot} opened no system print screen")
    return False
def a_note_leaves_as_markdown_pdf_and_print() -> None:
    heron()
    page = PHONE.page
    shares("[data-export-out=md]")
    PHONE.saves_out("the Markdown export", "save-markdown", r"Heron.*\.md", "heron")
    page.leaves("[data-share-tab]", "the Share sheet once the export started")
    shares("[data-export-out=pdf]")
    PHONE.stands("pdf sheet", "[data-pdf-go]")
    PHONE.in_shapes("pdf sheet", {"phone-across": phone_kit.SHAPES["phone-across"]}, lambda shape: PHONE.look("pdf sheet", shape))
    page.press("[data-pdf-go]")
    if prints("print-pdf"):
        pressed = PHONE.pressed_on_screen
        if not any(one.get("text") == "Save as PDF" for one in PHONE.drawn("print-pdf")):
            pressed("print-pdf", lambda one: one.get("resource-id", "").endswith(":id/destination_spinner") or one.get("text") == "Select a printer")
            pressed("print-to", lambda one: one.get("text") == "Save as PDF")
        if prints("print-pdf", "print_button") and pressed("print-pdf", lambda one: one.get("resource-id", "").endswith(":id/print_button") and one.get("enabled") == "true"):
            PHONE.saves_out("the PDF", "save-pdf", r"Heron.*\.pdf", "%PDF")
    shares("[data-export-print]")
    if prints("print"):
        PHONE.back()
    PHONE.returned("the print screen")
def a_tablet_opens_its_sides() -> None:
    heron()
    def each(shape: str) -> None:
        page = PHONE.page
        page.evaluate(f"{WS}.closePanel(); {WS}.closeRight()")
        for side in ("left", "right"):
            opened = f"{WS}.openOn('{side}') !== null"
            before = page.evaluate(opened)
            for turn in (not before, before):
                page.press(f"[data-side-toggle={side}]")
                page.wait_for(f"({opened}) === {json.dumps(turn)}", f"{shape}: a press on the {side} sidebar's button", 15)
    PHONE.in_shapes("sides", {"tablet-across": phone_kit.SHAPES["tablet-across"]}, each)
ENDS = """((shown) => {
  const strip = innerHeight - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--inset-bottom'))
  return [...document.querySelector(shown).querySelectorAll('*')].filter((one) => {
    const { overflowY, paddingBottom } = getComputedStyle(one)
    return /auto|scroll/.test(overflowY) && one.getBoundingClientRect().bottom - parseFloat(paddingBottom) > strip + 1
  }).map((one) => String(one.classList[0]))
})"""
def pages_end_beside_and_above_the_bar() -> None:
    heron()
    def each(shape: str) -> None:
        page = PHONE.page
        for name, opened, shut, shown in (
            ("history", "window.ordenApp.settings.historyOpen = true", "window.ordenApp.settings.historyOpen = false", "[aria-label='Version history']"),
            ("links", f"{WS}.showRight('links')", f"{WS}.closeRight()", ".panels.right.open"),
            ("menu", "document.querySelector('[data-phone-more]').click()", "document.querySelector('[role=menu]').previousElementSibling.click()", "[role=menu]"),
        ):
            page.evaluate(f"void ({opened})")
            page.shows(shown, name)
            page.wait_for(f"!document.querySelector({json.dumps(shown)}).getAnimations().length", f"{name} standing still", 20)
            PHONE.look(name, shape)
            low = page.evaluate(f"{ENDS}({json.dumps(shown)})")
            check(not low, f"{name} {shape} ends under the bar below: {low}")
            PHONE.shot(f"{name}-{shape}")
            page.evaluate(f"void ({shut})")
            page.leaves(shown, name)
    each("upright")
    PHONE.in_shapes("pages", {"phone-across": phone_kit.SHAPES["phone-across"]}, each)
INKED = """(() => {
  const sheet = document.querySelector('.pages .sheet canvas.there')
  if (!sheet) return false
  const copy = new OffscreenCanvas(sheet.width, sheet.height).getContext('2d')
  copy.drawImage(sheet, 0, 0)
  const { data } = copy.getImageData(0, 0, sheet.width, sheet.height)
  return data.some((one, at) => at % 4 === 0 && one < 128 && data[at + 3] > 128)
})()"""
def an_old_engine_opens_a_pdf() -> None:
    shows(SPACE)
    page = PHONE.page
    root = page.evaluate(f"{WS}.activeSpace.root.replace(/\\/+$/, '')")
    paper = PHONE.shots / "Plover.pdf"
    paper.write_bytes(kit.pdf([["one"], ["two"], ["three"]]))
    adb("push", str(paper), f"{root}/Plover.pdf")
    engine = page.evaluate("Number(navigator.userAgent.match(/Chrome\\/(\\d+)/)?.[1] ?? 999)")
    check(engine < 119, f"this step needs an engine without Promise.withResolvers, before Chrome 119, and ran on {engine}")
    page.evaluate(f"void {WS}.openPdf({json.dumps(root + '/Plover.pdf')}, 1)")
    page.wait_for("window.ordenApp.pages.current?.store.pages.length === 3", f"a PDF of three pages open on Chrome {engine}")
    page.wait_for(INKED, f"the words of a PDF drawn on Chrome {engine}")
def opens_and_closes() -> None:
    opens("Heron")
    PHONE.page.evaluate(f"void {WS}.closeActive()")
    PHONE.page.wait_for(f"!{WS}.active?.doc?.includes('heron')", "the long note to close", 20)
class Server:
    def __init__(self, token: str, space: str) -> None:
        self.token, self.space = token, space
    def asked(self, path: str, body: Any = None, method: str | None = None) -> Any:
        return harness.request(path, self.token, body, method, refused=True)
    def listed(self) -> dict[str, str]:
        held: dict[str, str] = {}
        said = {"cursor": 0, "more": True}
        while said["more"]:
            said = self.asked(f"/v1/spaces/{self.space}/changes?since={said['cursor']}")
            for one in said["notes"]:
                held.pop(one["id"], None)
                if not one["deleted"]:
                    held[one["id"]] = one["path"]
        return {path: at for at, path in held.items()}
    def files(self) -> dict[str, str]:
        return {path: self.asked(f"/v1/notes/{at}").get("content", "") for path, at in self.listed().items()}
    def does(self, kind: str, note: str, marker: str, name: str) -> str:
        if kind == "create":
            said = self.asked(f"/v1/spaces/{self.space}/notes", {"path": f"{note}.md", "content": f"# {note}\n\nanchor\n{marker}\n"})
            return "done" if "note" in said else f"refused {said}"
        at = next((at for path, at in self.listed().items() if path == f"{note}.md" or path.startswith(f"{note} ")), None)
        if at is None:
            return "missing"
        if kind == "delete":
            return "done" if self.asked(f"/v1/notes/{at}", method="DELETE").get("ok") else "refused"
        for _ in range(8):
            held = self.asked(f"/v1/notes/{at}")
            if held.get("status") == 404:
                return "missing"
            text = held["content"]
            changed = {"path": name} if kind == "rename" else {"content": text + ("" if text.endswith("\n") else "\n") + f"{marker}\n"}
            said = self.asked(f"/v1/notes/{at}", {"content": text, "baseVersion": held["note"]["version"], **changed}, "PUT")
            if "status" not in said:
                return "done"
            if said["status"] not in (409, 503):
                return f"refused {said['status']}"
            time.sleep(0.3)
        return "refused 409"
class Edits:
    def __init__(self, server: Server) -> None:
        self.server, self.pick = server, random.Random(SYNC_SEED)
        self.live: list[str] = []
        self.retired: set[str] = set()
        self.typed: dict[str, str] = {}
        self.done: list[list[Any]] = []
    def does(self, who: str, kind: str, note: str) -> None:
        at = len(self.done) + 1
        if kind == "create":
            note = f"S{at:03}"
            self.live.append(note)
        marker = f"mk{at}z" if kind in ("create", "edit") else ""
        asked = [kind, note, marker, f"{note} r{at}.md"]
        said = PHONE.page.evaluate(f"{DOES}({json.dumps(asked)})") if who == "phone" else self.server.does(*asked)
        self.done.append([who, *asked, said])
        if marker and said == "done":
            self.typed[marker] = note
        if kind == "delete":
            self.retired.add(note)
            self.live.remove(note)
        if said == "missing":
            self.does(who, "create", "")
    def next(self) -> None:
        kind = self.pick.choices(["create", "edit", "both", "rename", "delete"], [2, 4, 1.5, 1.5, 1])[0] if self.live else "create"
        note = self.pick.choice(self.live) if self.live else ""
        for who in ("phone", "server") if kind == "both" else (self.pick.choice(["phone", "server"]),):
            self.does(who, "edit" if kind == "both" else kind, note)
def sync_is_exact(worker: harness.Worker) -> None:
    phone_kit.say(f"{EDITS} edits, the phone's network cut at random; run again with ORDEN_SYNC_SEED={SYNC_SEED}")
    server = Server(SEEDED["token"], harness.request("/v1/spaces", SEEDED["token"], {"name": EXACT})["space"]["id"])
    edits, gap = Edits(server), phone_kit.Gap(phone_kit.PORT)
    try:
        phone_kit.lead(gap.port)
        PHONE.again()
        shows(EXACT)
        root = PHONE.page.evaluate(f"{WS}.activeSpace.root")
        away = 0
        while len(edits.done) < EDITS:
            if away:
                away -= 1
                if not away:
                    gap.mend()
            elif edits.pick.random() < 0.1:
                away = edits.pick.randint(1, 8)
                gap.cut_soon(edits.pick.uniform(0, 1.5))
            edits.next()
            time.sleep(edits.pick.uniform(0, 0.8))
        gap.mend()
        last: Any = None
        def settled() -> bool:
            nonlocal last
            PHONE.page.evaluate("window.ordenApp.sync.nudge('everywhere')")
            time.sleep(5)
            before, last = last, (PHONE.page.evaluate(f"{HERE}({json.dumps(root)})"), server.files())
            return last[0] == last[1] and last == before
        until(300, settled)
        found = phone_kit.exactness(*last, edits.typed, edits.retired)
        (PHONE.shots / "sync-exact.json").write_text(json.dumps({"edits": edits.done, "sides": last, **found}, indent=2), encoding="utf-8")
        for who in ("phone", "server"):
            check(any(one[0] == who and one[1] == "edit" and one[-1] == "done" for one in edits.done), f"the {who} wrote none of its edits")
        check(gap.cuts, "the network was never cut")
        PHONE.gates["syncLost"] = float(len(found["lost"]))
        PHONE.gates["syncDoubled"] = float(len(found["doubled"]))
        PHONE.gates["syncDiffering"] = float(len(found["differing"]))
        for one in (one for kind in found.values() for one in kind):
            wrong(f"sync is not exact: {one}")
    finally:
        phone_kit.lead(phone_kit.PORT)
        gap.close()
def seed(worker: harness.Worker) -> None:
    token = SEEDED["token"] = worker.account(EMAIL)
    def space(name: str, notes: dict[str, str]) -> str:
        made = harness.request("/v1/spaces", token, {"name": name})["space"]["id"]
        for path, content in notes.items():
            harness.request(f"/v1/spaces/{made}/notes", token, {"path": f"{path}.md", "content": content})
        return str(made)
    SEEDED["space"] = space(SPACE, {"Heron": HERON, "Alpha": "# Alpha"})
    space(LONG, {f"Reed {at:04}": f"Reed {at}" for at in range(ROWS + 1)})
def steps(worker: harness.Worker) -> None:
    PHONE.step(writes_without_an_account)
    signs_in(worker)
    for step in (
        fields_stand_above_the_keyboard,
        notes_sync_both_ways,
        a_suggested_note_is_linked,
        a_table_holds_still_under_the_finger,
        a_share_becomes_a_note,
        back_closes_one_layer_at_a_time,
        both_lights,
        the_note_outlives_its_screen,
        a_thousand_notes_are_flung,
        PHONE.starts,
        the_screen_ends_without_a_crash,
        a_note_leaves_as_markdown_pdf_and_print,
    ):
        PHONE.step(step)
    PHONE.step(PHONE.shaped, "note", kept, heron)
    PHONE.step(pages_end_beside_and_above_the_bar)
    PHONE.step(a_tablet_opens_its_sides)
    PHONE.step(an_old_engine_opens_a_pdf)
    if phone_kit.NIGHT:
        PHONE.again()
        heron()
        PHONE.step(PHONE.memory, opens_and_closes)
        PHONE.step(PHONE.background, PHONE.asked)
        PHONE.step(sync_is_exact, worker)
    PHONE.step(PHONE.released)
def back_alone(worker: harness.Worker) -> None:
    PHONE.step(writes_without_an_account)
    signs_in(worker)
    PHONE.step(back_closes_one_layer_at_a_time)
if __name__ == "__main__":
    if sys.argv[1:] == ["back"]:
        sys.exit(PHONE.run(back_alone, seed, "Back in Orden Notes on a phone: one layer at a time, then out of the app"))
    sys.exit(PHONE.run(steps, seed, "Orden Notes on a phone: written, signed in, synced both ways, shared, printed and kept"))
