import json
from typing import Any
from playwright.sync_api import Page
import harness
from harness import Drive
from kit import DESK, Model, pdf, put
from look_kit import command, furnished
from tabs_kit import WS, front_is, holds, opened, tab, tabs_are, tree

NEEDS = ("tab-stops",)
DRIVE = Drive(__file__)
NOTES = ("Alder", "Birch", "Cedar", "Damson")
AT = "document.activeElement"
REGION = f"({AT}?.closest('[data-region]')?.dataset.region ?? '')"
ON = f"({AT}?.getAttribute('aria-label') ?? {AT}?.textContent ?? '').trim()"
IN_NOTE = f"!!{AT}?.closest('.cm-content')"
PALETTE = "!!document.querySelector('.palette[role=dialog] input')"
SEARCH = "button[aria-label='Search notes and commands']"
TABLE = "\n| what | cost |\n| --- | --- |\n| sails | nine |\n\nend\n"
AXE = harness.APP / "node_modules" / "axe-core" / "axe.min.js"
RULES = """
async () => (await window.axe.run(document, { resultTypes: ['violations'], runOnly: ['landmark-unique', 'aria-required-children',
  'aria-required-parent', 'aria-required-attr', 'aria-valid-attr-value', 'aria-allowed-role', 'aria-prohibited-attr', 'nested-interactive'],
})).violations.map((one) => `${one.id}: ${one.nodes.slice(0, 4).map((node) => node.target.join(' ')).join(', ')}`)
"""
def to_region(page: Page, region: str, key: str = "F6") -> None:
    for _ in range(12):
        if page.evaluate(f"() => {REGION}") == region:
            return
        page.keyboard.press(key)
        DRIVE.settled(page)
    raise SystemExit(f"{key} never reached {region}, it stands on {page.evaluate(f'() => {REGION} + {ON}')}")
def on(page: Page, starts: str, what: str) -> None:
    DRIVE.wait_for(page, f"{ON}.startsWith({json.dumps(starts)})", what, 5)
def row(page: Page, name: str) -> None:
    to_region(page, "list")
    page.keyboard.press("Home")
    for _ in range(14):
        DRIVE.settled(page)
        if page.evaluate(f"() => {ON}").startswith(name):
            return
        page.keyboard.press("ArrowDown")
    raise SystemExit(f"the arrows never reached the row {name}")
def by_menu(page: Page, label: str) -> None:
    page.keyboard.press("Shift+F10")
    page.locator("[role=menu] [role=menuitem]", has_text=label).first.wait_for()
    for _ in range(40):
        DRIVE.settled(page)
        if page.evaluate(f"() => ({AT}.closest('[role=menu]') ? {AT}.textContent : '').trim()").startswith(label):
            page.keyboard.press("Enter")
            return
        page.keyboard.press("ArrowDown")
    raise SystemExit(f"the arrows never reached {label} in the menu")
def delete(page: Page, name: str) -> None:
    row(page, name)
    by_menu(page, "Delete")
    page.locator(".toast .undo").wait_for()
    page.locator(f"aside .row[data-path$='/{name}.md']").wait_for(state="detached")
def back(page: Page, name: str) -> None:
    page.locator(f"aside .row[data-path$='/{name}.md']").wait_for()
@DRIVE.part(**DESK)
def regions_and_the_list(page: Page) -> None:
    DRIVE.seed(page, "# Ledger\n\nWhat the wind cost.\n", folder="Field notes")
    opened(DRIVE, page, *NOTES)
    tree(page)
    page.locator(".cm-content").first.click()
    seen = set()
    for _ in range(10):
        page.keyboard.press("F6")
        DRIVE.settled(page)
        seen.add(page.evaluate(f"() => {REGION}"))
    DRIVE.check({"list", "tabs", "editor", "foot"} <= seen, f"F6 walks only {sorted(seen)}")
    row(page, "Field notes")
    page.keyboard.press("ArrowRight")
    ledger = page.locator("aside .row[data-path$='/Ledger.md']")
    ledger.wait_for()
    page.keyboard.press("ArrowRight")
    on(page, "Ledger", "a step into the open folder")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("ArrowLeft")
    ledger.wait_for(state="detached")
    page.keyboard.type("bi")
    on(page, "Birch", "a name spelled in the list")
    page.keyboard.press("Enter")
    front_is(DRIVE, page, "Birch", "Enter on its row")
    DRIVE.waited(page, IN_NOTE, "Enter on a row to put the caret in the note")
    for chord, panel in (("O", "outline"), ("F", "search"), ("B", "links"), ("E", "tree")):
        page.keyboard.press(f"Control+Shift+{chord}")
        DRIVE.waited(
            page, f"{WS}.openOn({WS}.sideOf('{panel}')) === '{panel}'", f"Ctrl+Shift+{chord} to show the {panel}"
        )
FRONTS = {
    "nothing": f"() => {WS}.panes.focused.activeTabId && {WS}.close({WS}.activeTabId)",
    "a note": f"async () => {{ await {WS}.openEntry(await {WS}.noteFrom('# Kestrel\\n\\nWords.\\n', {WS}.activeSpace.root), {{ activate: true }}) }}",
    "a note in reading": f"() => {WS}.toggleReading()",
    "a canvas": f"async () => {WS}.createCanvas({WS}.activeSpace.root, 'Board')",
    "a notebook": f"async () => {WS}.createPages({WS}.activeSpace.root, 'Front.pages')",
    "a PDF": f"async () => {WS}.openPdf({WS}.activeSpace.root + '/Paper.pdf')",
    "the graph": f"() => {WS}.openGraph()",
    "a chat": f"() => {WS}.activate({WS}.openChat())",
    "the todos": "async () => (await window.ordenApp.tasks()).openTodos()",
    "the settings": "() => window.ordenApp.settings.show('general')",
    "a website": f"() => {WS}.openPage('http://127.0.0.1:9/')",
}
TERMINAL = f"() => {WS}.openUnsaved('terminal', JSON.stringify({{ shell: 'ssh:pi', folder: null, key: 'keys' }}), 'pi', null, true)"
MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"


@DRIVE.part(**DESK)
def into_whatever_is_in_front(page: Page) -> None:
    page.route("http://127.0.0.1:9/**", lambda route: route.fulfill(body="<p>page</p>", content_type="text/html"))
    root = page.evaluate(f"() => {WS}.activeSpace.root")
    put(page, f"{root}/Paper.pdf", pdf([["one"]]), "application/pdf")
    for name, opens in FRONTS.items():
        page.evaluate(opens)
        painted(page)
        page.evaluate(f"() => {AT}?.blur()")
        to_region(page, "tabs", "Shift+F6")
        to_region(page, "editor")
        inside = page.evaluate(f"() => !{AT}.closest('[data-note-head]')")
        DRIVE.check(inside, f"F6 stops at the head of {name}")
        page.keyboard.press("Shift+F6")
        DRIVE.waited(page, f"{REGION} !== 'editor'", f"Shift+F6 to leave {name}")


LATE = "requestIdleCallback = (go, how) => (how?.timeout ? go() : 0)"
TYPED = {
    "the quick question": (lambda page: [page.keyboard.press("Control") for _ in range(2)], ".quick textarea"),
    "the search": (lambda page: page.keyboard.press("Control+Shift+P"), ".palette input"),
    "a task": (lambda page: page.keyboard.press("Control+Alt+Space"), "[aria-modal=true] .field"),
}


@DRIVE.part(bare=True)
def what_is_typed_before_it_is_loaded(browser: Any) -> None:
    model = Model(DRIVE)
    for name, (asks, field) in TYPED.items():
        page = DRIVE.page(browser, **DESK)
        page.add_init_script(LATE)
        DRIVE.open(page)
        model.ready(page)
        page.locator(".cm-content:visible").first.click()
        was = page.evaluate(f"() => (window.stood = {AT}, window.orden.state.doc.toString())")
        asks(page)
        page.keyboard.type("at once")
        page.locator(field).first.wait_for()
        page.keyboard.type(", and on")
        DRIVE.waited(page, f"document.querySelector({json.dumps(field)}).value.endsWith('at once, and on')", f"{name} to have what was typed at once", 5)
        now = page.evaluate("() => window.orden.state.doc.toString()")
        DRIVE.check(now == was, f"what was typed into {name} is in the note: {now[:80]!r}")
        page.keyboard.press("Escape")
        page.locator(field).first.wait_for(state="detached")
        DRIVE.waited(page, f"{AT} === window.stood", f"the note to have the keyboard after {name}")
        page.close()


@DRIVE.part(bare=True)
def what_is_asked_again_or_over_a_field_before_it_is_loaded(browser: Any) -> None:
    page = DRIVE.page(browser, **DESK)
    page.add_init_script(LATE)
    DRIVE.open(page)
    Model(DRIVE).ready(page)
    late: list[Any] = []

    def comes() -> None:
        while late:
            late.pop().continue_()
        page.unroute("**/*.js")

    name = page.locator(".naming input").first
    opened(DRIVE, page, "Alder")
    tree(page)
    row(page, "Alder")
    page.keyboard.press("F2")
    name.fill("Half")
    page.route("**/*.js", late.append)
    name.click(button="right")
    DRIVE.settled(page)
    DRIVE.check(len(late) > 0, "the menu was there before it was asked for")
    comes()
    page.locator("[role=menu]").first.wait_for()
    DRIVE.check(name.count() == 1 and name.input_value() == "Half", "a menu over the field of a new name ended the renaming")
    page.keyboard.press("Escape")
    name.press("Escape")
    page.route("**/*.js", late.append)
    page.locator(".cm-content:visible").first.click()
    for key in ("Control+Shift+P", "Escape", "Control+Shift+P"):
        page.keyboard.press(key)
    page.keyboard.type("again")
    DRIVE.check(len(late) > 0, "the search was there before it was asked for")
    comes()
    DRIVE.waited(page, "document.querySelector('.palette input')?.value === '>again'", "the search asked for again to have what was typed", 5)
    page.close()


@DRIVE.part(**DESK)
def what_is_typed_right_after_a_layer_closes(page: Page) -> None:
    Model(DRIVE).ready(page)
    opened(DRIVE, page, "Alder")
    written = "window.orden.state.doc.toString()"
    page.evaluate("(more) => window.orden.dispatch({ changes: { from: window.orden.state.doc.length, insert: more } })", TABLE)
    places = {
        "the note": (page.locator(".cm-line", has_text="Words about").first, "Alder{}."),
        "a cell": (page.locator("td", has_text="nine").first, "nin{}e"),
        "the title": (page.locator("[data-title]").first, "Alde{}r"),
    }
    for name, (place, holds_now) in places.items():
        typed = ""
        for asks, field in ((("Control+Shift+P",), ".palette input"), (("Control", "Control"), ".quick textarea"), (("Control+Alt+Space",), "[aria-modal=true] .field")):
            place.click()
            page.keyboard.press("End")
            page.keyboard.press("ArrowLeft")
            for key in asks:
                page.keyboard.press(key)
            page.locator(field).first.wait_for()
            page.keyboard.press("Escape")
            page.keyboard.type("N")
            typed += "N"
            said = f"{AT}.textContent" if name == "the title" else written
            DRIVE.wait_for(page, f"{said}.includes({json.dumps(holds_now.format(typed))})", f"what is typed in {name} right after {asks[-1]} and Escape", 5)
            page.locator(field).first.wait_for(state="detached")


@DRIVE.part(user_agent=MAC, **DESK)
def a_question_over_whatever_is_in_front(page: Page) -> None:
    page.route("http://127.0.0.1:9/**", lambda route: route.fulfill(body="<p>page</p>", content_type="text/html"))
    Model(DRIVE).ready(page)
    root = page.evaluate(f"() => {WS}.activeSpace.root")
    put(page, f"{root}/Paper.pdf", pdf([["one"]]), "application/pdf")
    def asks() -> None:
        page.keyboard.press("Meta")
        page.keyboard.press("Meta")
    def leaves() -> None:
        page.keyboard.press("Escape")
        page.locator(".quick").wait_for(state="detached")
    asks()
    page.locator(".quick textarea").wait_for()
    leaves()
    for name, opens in {"a terminal": TERMINAL, **FRONTS}.items():
        page.evaluate(opens)
        painted(page)
        if name == "a terminal":
            page.locator(".xterm-helper-textarea").focus()
        else:
            to_region(page, "editor")
        for lap in ("first", "second"):
            page.evaluate(f"() => {{ window.had = {AT} }}")
            asks()
            page.keyboard.type("q")
            page.locator(".quick textarea").wait_for()
            said = page.evaluate("() => document.querySelector('.quick textarea').value")
            DRIVE.check(said == "q", f"the {lap} question over {name} heard {said!r} of the q typed at once")
            painted(page)
            DRIVE.check(page.evaluate(f"() => {AT}.matches('.quick textarea')"), f"the {lap} question over {name} lost the keyboard")
            page.evaluate("() => window.had.focus()")
            DRIVE.check(page.evaluate(f"() => {AT}.matches('.quick textarea')"), f"{name} took the keyboard from the {lap} question over it")
            leaves()
            DRIVE.waited(page, f"{AT} === window.had", f"{name} to have the keyboard after the {lap} question")


BEHIND = """() => {
  const field = Object.assign(document.createElement('textarea'), { id: 'behind' })
  const frame = Object.assign(document.createElement('iframe'), { id: 'frame', srcdoc: '<input>' })
  document.body.prepend(field, frame)
  return new Promise((done) => frame.addEventListener('load', () => done(), { once: true }))
}"""
ASK = {"a field": "() => document.getElementById('behind').focus()", "a page in a frame": "() => document.getElementById('frame').contentDocument.querySelector('input').focus()"}


@DRIVE.part(**DESK)
def what_lies_over_a_dialog(page: Page) -> None:
    furnished(DRIVE, page, True)
    page.evaluate(BEHIND)
    def keeps(where: str, what: str, asking: tuple[str, ...] = tuple(ASK)) -> None:
        DRIVE.waited(page, f"{AT}?.matches({json.dumps(where)})", f"{what} to have the keyboard")
        for name in asking:
            page.evaluate(ASK[name])
            DRIVE.waited(page, f"{AT}?.matches({json.dumps(where)})", f"{what} to keep the keyboard from {name} behind the dialog", 5)
            page.keyboard.type("z")
        words = page.evaluate("() => document.getElementById('behind').value + document.getElementById('frame').contentDocument.querySelector('input').value")
        DRIVE.check(words == "", f"{words!r} typed in {what} went behind the dialog")
    page.evaluate("() => window.ordenApp.settings.show('account')")
    page.locator("button[aria-label*='tatus'], button:has-text('Status')").first.click()
    page.locator("[role=dialog] button[aria-label=Emoji]").click()
    page.locator(".float input").wait_for()
    page.keyboard.type("smile")
    said = page.locator(".float input").input_value()
    DRIVE.check(said == "smile", f"the search of the emoji over a dialog heard {said!r}")
    keeps(".float input", "the emoji", ("a field",))
    page.keyboard.press("Escape")
    page.locator(".float").wait_for(state="detached")
    DRIVE.waited(page, f"!!{AT}?.closest('[aria-modal=true]')", "the dialog to have the keyboard after the emoji")
    keeps("[aria-modal=true] input", "the dialog")
    page.keyboard.press("Escape")
    page.locator("[aria-modal=true]").wait_for(state="detached")
    page.evaluate(ASK["a field"])
    command(page, "Add task")
    page.locator("[aria-modal=true] .field").first.wait_for()
    for name in ("Start date", "Deadline", "Priority", "Labels"):
        opener = page.locator("[aria-modal=true] button").filter(has_text=name).or_(page.locator(f"[aria-modal=true] button[aria-label='{name}']")).first
        opener.click()
        page.locator(".picker[role=menu]").wait_for()
        keeps(".picker[role=menu]", f"the menu of {name}")
        page.keyboard.press("Escape")
        page.locator(".picker[role=menu]").wait_for(state="detached")
        DRIVE.waited(page, f"!!{AT}?.closest('[aria-modal=true]')", f"the dialog to have the keyboard after the menu of {name}")
    page.evaluate("() => void window.ordenApp.prompt.confirm('app', { title: 'Sure?', confirmLabel: 'Yes' })")
    page.locator("[aria-modal=true][aria-label='Sure?']").wait_for()
    page.evaluate("() => document.querySelector('[aria-modal=true] .field').focus()")
    keeps("[aria-label='Sure?'] *", "a question over a dialog")
    page.keyboard.press("Escape")
    page.locator("[aria-label='Sure?']").wait_for(state="detached")
    DRIVE.waited(page, f"!!{AT}?.closest('[aria-modal=true]')", "the dialog to have the keyboard after the question over it")


@DRIVE.part(**DESK)
def a_deleted_row_and_its_undo(page: Page) -> None:
    opened(DRIVE, page, *NOTES[:3])
    DRIVE.seed(page, "# Damson\n\nWords.\n")
    tree(page)
    delete(page, "Damson")
    DRIVE.check(page.evaluate(f"() => {REGION}") == "list", "the keyboard went with the deleted row")
    said = page.locator("p.orden-said[role=status]").first.inner_text()
    DRIVE.check("Deleted" in said and "Undo" in said, f"a screen reader heard only {said!r}")
    for _ in range(30):
        page.keyboard.press("Tab")
        if page.evaluate(f"() => {ON} === 'Undo' || {IN_NOTE}"):
            break
    on(page, "Undo", "Tab to reach Undo before the note")
    page.keyboard.press("Enter")
    back(page, "Damson")
    DRIVE.check(page.evaluate(f"() => {AT} !== document.body"), "the keyboard went with the toast")
    delete(page, "Damson")
    page.locator(".cm-content").first.focus()
    page.keyboard.press("Shift+F6")
    on(page, "Undo", "Shift+F6 from the note to reach Undo")
    page.keyboard.press("Enter")
    back(page, "Damson")
    DRIVE.waited(page, IN_NOTE, "Undo to hand the keyboard back to the note")
@DRIVE.part(**DESK)
def the_strip(page: Page) -> None:
    opened(DRIVE, page, *NOTES)
    page.locator(tab("Cedar")).click()
    page.evaluate(f"() => {WS}.showPanel('tasks')")
    page.locator("[data-todos-panel] [data-todos-add]").click()
    page.keyboard.type("Buy milk")
    page.locator(tab("Cedar")).click()
    DRIVE.waited(page, IN_NOTE, "a click on the tab in front to take the keyboard from the todo field to its note")
    to_region(page, "tabs")
    page.keyboard.press("Delete")
    tabs_are(DRIVE, page, [["Alder", "Birch", "Damson"]], "Delete on the strip to close the tab in front")
    DRIVE.waited(page, f"{REGION} === 'tabs'", "the keyboard to stay on the strip after a close")
    page.keyboard.press("Enter")
    DRIVE.waited(page, IN_NOTE, "Enter on the tab in front to go into its note")
    page.keyboard.press("Control+Tab")
    page.keyboard.press("Control+w")
    DRIVE.wait_for(page, "document.querySelectorAll('[data-strip] .pick').length === 2", "Ctrl+W to close a tab")
def painted(page: Page) -> None:
    for _ in range(3):
        DRIVE.settled(page)
@DRIVE.part(**DESK)
def a_field_in_use(page: Page) -> None:
    opened(DRIVE, page, *NOTES)
    field, pad = "[data-todos-panel] [data-todos-add]", "[data-scratchpad-card] .cm-content"
    keys = ("Shift", "ArrowLeft", "Home", "Control+a", "Enter")
    def kept(field: str, *pressed: str) -> None:
        page.locator(field).click()
        for key in pressed:
            page.keyboard.type("Buy ")
            page.keyboard.press(key)
            for way in ("ws.activate(other.id)", "ws.goto = { path: ws.active.path, line: 2 }"):
                page.evaluate(f"() => {{ const ws = {WS}, other = ws.tabs.find((one) => one.id !== ws.activeTabId); {way} }}")
                painted(page)
                here = page.evaluate(f"() => {AT}?.matches({json.dumps(field)})")
                DRIVE.check(here, f"{key} in {field}, then {way} by the program, took the keyboard from the field")
    page.evaluate(f"() => {WS}.showPanel('tasks')")
    kept(field, *keys, "Escape")
    for name, choose in (
        ("Birch", lambda: page.keyboard.press("Enter")),
        ("Cedar", page.locator(".palette .orden-row").first.click),
    ):
        page.locator(field).click()
        page.keyboard.press("Control+k")
        DRIVE.wait_for(page, PALETTE, "the palette from the todo field")
        page.keyboard.type(name)
        page.locator(".palette .orden-row", has_text=name).first.wait_for()
        choose()
        front_is(DRIVE, page, name, "chosen in the palette from the todo field")
        DRIVE.waited(page, IN_NOTE, f"{name}, chosen in the palette from the todo field, to have the keyboard")
    page.locator(field).click()
    page.keyboard.press("Control+Tab")
    DRIVE.waited(page, IN_NOTE, "the next tab, asked for from the todo field, to have the keyboard")
    page.keyboard.press("Control+Shift+X")
    kept(pad, *keys, "Backspace", "Control+b")
    page.keyboard.press("Control+End")
    page.keyboard.type(" [[Alder]] and")
    page.locator("[data-scratchpad-card] .orden-link").last.click(modifiers=["Control", "Shift"])
    front_is(DRIVE, page, "Alder", "a link followed in the scratchpad")
    DRIVE.waited(page, f"{IN_NOTE} && !{AT}.closest('[data-scratchpad-card]')", "its note to have the keyboard")
@DRIVE.part(**DESK)
def what_comes_in_front_of_a_field(page: Page) -> None:
    opened(DRIVE, page, *NOTES[:3])
    fronts = {"Alder": "a note after one with an open find bar", "Cedar": "a note being read"}
    page.evaluate(f"() => {WS}.toggleReading({WS}.tabs.find((one) => one.shown === 'Cedar').id)")
    root = page.evaluate(f"() => {WS}.activeSpace.root")
    put(page, f"{root}/Paper.pdf", pdf([["one"]]), "application/pdf")
    for name, make in (("Board", "createCanvas(root, 'Board')"), ("Paper", "openPdf(root + '/Paper.pdf')")):
        page.evaluate(f"async (root) => {{ await {WS}.{make}; {WS}.keep({WS}.activeTabId) }}", root)
        fronts[name] = f"the surface of {name}"
    page.locator(tab("Birch")).click()
    DRIVE.waited(page, IN_NOTE, "a click on Birch to give it the keyboard")
    page.keyboard.press("Control+f")
    page.locator(".findbar input").first.wait_for()
    field = "[data-todos-panel] [data-todos-add]"
    page.evaluate(f"() => {WS}.showPanel('tasks')")
    page.locator(field).click()
    for name, what in fronts.items():
        page.keyboard.type("Buy ")
        page.evaluate(f"(name) => {WS}.activate({WS}.tabs.find((one) => one.shown === name).id)", name)
        front_is(DRIVE, page, name, "put there by the program")
        painted(page)
        DRIVE.check(page.evaluate(f"() => {AT}?.matches({json.dumps(field)})"), f"{what} took the keyboard from the field")
        page.locator(field).focus()
    there = f"{AT}.matches('.cm-content, .scroller, .canvas, .pages')"
    for name, what in fronts.items():
        for when in ("chosen by a click", "clicked while it is in front"):
            page.locator(field).click()
            page.locator(tab(name)).click()
            DRIVE.waited(page, there, f"{what}, {when}, to have the keyboard")
        page.keyboard.press("Control+f")
        DRIVE.waited(page, f"{AT}.matches('.findbar input')", f"Ctrl+F to open the find bar of {name}")
        page.keyboard.type("Wo")
        page.evaluate(f"() => {WS}.activate({WS}.activeTabId)")
        painted(page)
        page.keyboard.type("rd")
        said = page.evaluate(f"() => {AT}.value")
        DRIVE.check(said == "Word", f"the find bar of {name}, chosen again by the program, was left with {said!r}")
        page.keyboard.press("Escape")
        DRIVE.waited(page, there, f"{name} to have the keyboard once its find bar is closed")
        page.locator(".findbar:visible").wait_for(state="detached")
        page.keyboard.press("Control+f")
        DRIVE.waited(page, f"{AT}.matches('.findbar input')", f"the find bar of {name} to open again")
        page.keyboard.press("Escape")
        page.keyboard.press("Control+f")
        page.keyboard.type("Quokka")
        said = page.evaluate(f"() => {AT}.value")
        DRIVE.check(said == "Quokka", f"Escape and Ctrl+F at once leave the find bar of {name} with {said!r}")
        page.keyboard.press("Escape")
        page.locator(".findbar:visible").wait_for(state="detached")
        words = page.evaluate(f"() => {WS}.active.note?.text ?? ''")
        DRIVE.check("Quokka" not in words, f"what was looked for in {name} was written into it")
        page.keyboard.press("Control+f")
        DRIVE.waited(page, f"{AT}.matches('.findbar input')", f"the find bar of {name} once more")
        page.locator(tab("Birch")).click()
        DRIVE.waited(page, IN_NOTE, "Birch to have the keyboard")
        page.locator(tab(name)).click()
        DRIVE.waited(page, there, f"{name}, left with its find bar open and chosen again, to have the keyboard")
@DRIVE.part(**DESK)
def the_notes_own_menu(page: Page) -> None:
    DRIVE.seed(page, "# Menu key\n\nfirst para here\n\nlast words here\n")
    DRIVE.open_note(page, "Menu key")
    page.locator(".cm-line", has_text="first para").click()
    by_menu(page, "Duplicate")
    DRIVE.wait_for(
        page, f"{WS}.active.note.text.split('first para here').length === 3", "Duplicate of the caret's block"
    )
    DRIVE.check(
        page.evaluate(f"() => {WS}.active.note.text.split('last words').length") == 2, "another block was duplicated"
    )
@DRIVE.part(**DESK)
def the_palette_and_the_spaces(page: Page) -> None:
    opened(DRIVE, page, "Plan")
    tree(page)
    page.locator(".cm-content").first.click()
    page.keyboard.press("Control+End")
    page.keyboard.type("orden")
    page.keyboard.press("Control+Shift+ArrowLeft")
    page.keyboard.press("Control+k")
    holds(DRIVE, page, "[orden]()", "Ctrl+K to link the chosen word")
    DRIVE.check(not page.evaluate(f"() => {PALETTE}"), "Ctrl+K on a chosen word opened the palette as well")
    page.keyboard.press("ArrowRight")
    for chord, away in (("Control+k", "Control+k"), ("Control+o", "Escape"), ("Control+Shift+p", "Escape")):
        page.keyboard.press(chord)
        DRIVE.wait_for(page, f"{PALETTE} && {AT}.matches('.palette input')", f"the palette on {chord}")
        value = page.locator(".palette input").input_value()
        DRIVE.check(value == (">" if chord.endswith("p") else ""), f"{chord} opened the palette on {value!r}")
        for _ in range(4):
            page.keyboard.press("Tab")
        DRIVE.check(page.evaluate(f"() => !!{AT}.closest('.palette')"), f"Tab left the palette opened by {chord}")
        page.keyboard.press(away)
        DRIVE.wait_for(page, f"!({PALETTE}) && {IN_NOTE}", f"the note to have the keyboard after {chord} and {away}")
    page.locator(f"aside {SEARCH}").click()
    DRIVE.wait_for(page, PALETTE, "the palette from the sidebar's Search")
    page.keyboard.press("Escape")
    DRIVE.wait_for(page, f"!({PALETTE})", "the palette gone")
    page.keyboard.press("Control+Shift+S")
    page.locator("[data-spaces-open][role=menu]").wait_for()
    page.keyboard.press("Escape")
    page.locator("[data-spaces-open]").wait_for(state="detached")
    DRIVE.waited(page, IN_NOTE, "the note to have the keyboard after the spaces")
@DRIVE.part(**DESK)
def two_panes_and_what_a_screen_reader_hears(page: Page) -> None:
    opened(DRIVE, page, *NOTES)
    tree(page)
    DRIVE.inject(page, AXE)
    faults = {"the window": page.evaluate(RULES)}
    page.evaluate(f"() => {{ {WS}.movePanel('search', 'right'); {WS}.split('row') }}")
    divider = page.locator(".divider[role=separator][aria-label]")
    divider.focus()
    faults["two panes"] = page.evaluate(RULES)
    now = "Number(document.querySelector('.divider').getAttribute('aria-value{}'))".format
    was = page.evaluate(f"() => {now('now')}")
    page.keyboard.press("ArrowRight")
    DRIVE.waited(page, f"{now('now')} > {was}", "an arrow to move the divider")
    for key, end in (("Home", "min"), ("End", "max")):
        page.keyboard.press(key)
        DRIVE.waited(page, f"{now('now')} === {now(end)}", f"{key} to take the divider to its end")
    page.keyboard.press("Control+Comma")
    page.locator('[role="region"][aria-label="Settings"] nav').wait_for()
    faults["the settings"] = page.evaluate(RULES)
    for place, found in faults.items():
        DRIVE.check(not found, f"axe, {place}: {found}")
raise SystemExit(DRIVE.play("the keyboard reaches everything and is never lost"))
