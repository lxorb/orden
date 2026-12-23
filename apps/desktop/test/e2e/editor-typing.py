import kit
from editor_kit import CLIPBOARD, Note
from harness import Drive

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
TABLE = "| x |\n| - |\n| 1 |"
FENCED = "First line.\n§Second line.§\n\nthird"
KEYS = [
    ("Ctrl+Enter makes a task of a line", "§milk\ncheese", "Control+Enter", "- [ ] §milk\ncheese"),
    ("Ctrl+Enter ticks a task", "- [ ] §milk", "Control+Enter", "- [x] §milk"),
    ("Ctrl+Shift+Enter opens a line above", "cheese\n  §two", "Control+Shift+Enter", "cheese\n  §\n  two"),
    ("Ctrl+J joins the next line on", "§first\nsecond", "Control+j", "first§ second"),
    ("Shift+Alt+Right picks the word", "Some **b§old words** here.", "Shift+Alt+ArrowRight", "Some **§bold§ words** here."),
    (
        "and then what is inside the marks and the marks",
        "Some **b§old words** here.",
        "Shift+Alt+ArrowRight Shift+Alt+ArrowRight Shift+Alt+ArrowRight",
        "Some §**bold words**§ here.",
    ),
    (
        "Shift+Alt+Left goes back a step",
        "Some **b§old words** here.",
        "Shift+Alt+ArrowRight Shift+Alt+ArrowRight Shift+Alt+ArrowLeft",
        "Some **§bold§ words** here.",
    ),
    ("Enter goes on with a list", "- milk§", "Enter", "- milk\n- §"),
    ("Enter on an empty item ends the list", "- milk\n- §", "Enter", "- milk\n\n§"),
    ("Tab nests a numbered item", "1. x\n2. §y\n3. z", "Tab", "1. x\n   1. §y\n2. z"),
    ("Tab and Shift+Tab come back", "1. x\n2. §y\n3. z", "Tab Shift+Tab", "1. x\n2. §y\n3. z"),
    ("Ctrl+B makes the words bold", "a §word§ here", "Control+b", "a **§word§** here"),
    ("Ctrl+I over bold adds to it", "**§word§** tail", "Control+i", "***word*** tail"),
    ("and comes off again", "**§word§** tail", "Control+i Control+i", "**word** tail"),
    (
        "bold over a whole note leaves its table, its properties and a block's name",
        f"---\ntitle: x\n---\n\n§para\n\n{TABLE}\n\nlast ^abc123",
        "Control+a Control+b",
        f"---\ntitle: x\n---\n\n**para**\n\n{TABLE}\n\n**last** ^abc123",
    ),
    ("Alt+Down carries a line over a table", f"§start\n\n{TABLE}\n\nb", "Alt+ArrowDown", f"{TABLE}\n\nstart\n\nb"),
    ("Ctrl+1 makes a heading", "Head§ line", "Control+1", "# Head§ line"),
    ("and takes it back", "# Head§ line", "Control+1", "Head§ line"),
    ("Ctrl+Z takes a step back", "a §word§ here", "Control+b Control+z", "a §word§ here"),
    ("End in a right-to-left line", "مرحبا §بالعالم", "End", "مرحبا بالعالم§"),
    ("Home in a right-to-left line", "مرحبا §بالعالم", "Home", "§مرحبا بالعالم"),
    ("Left goes on in a right-to-left line", "مرحبا §بالعالم", "ArrowLeft", "مرحبا ب§العالم"),
    ("Left goes on in a right-to-left item", "- عنصر §واحد", "ArrowLeft", "- عنصر و§احد"),
    ("Left goes back in a left-to-right line", "plain §words", "ArrowLeft", "plain§ words"),
]
CELLS = "| a | b |\n| --- | --- |\n| c | d |"
PASTED = [
    ("an address over words links them", "Read §the docs§ first", {"text": "https://example.com/d"}, "Read [the docs](https://example.com/d)§ first"),
    ("an address in code stays plain", "run `§npm test§` too", {"text": "https://example.com/n"}, "run `https://example.com/n§` too"),
    ("cells in a line are a table", "abc §def", {"text": "a\tb\nc\td"}, f"abc\n\n{CELLS}\n\ndef"),
    ("a heading after words is a heading", "abc def§", {"text": "Head", "html": "<h2>Head</h2>"}, "abc def\n\n## Head"),
    ("a list on an empty item", "start\n- §", {"text": "x\ny", "html": "<ul><li>x</li><li>y</li></ul>"}, "start\n- x\n- y"),
    ("a plain list on an empty item", "start\n- §", {"text": "- p\n- q"}, "start\n- p\n- q"),
    (
        "cells that come with a picture of them",
        "here: §",
        {"text": "a\tb\nc\td", "html": "<table><tr><td>a</td><td>b</td></tr></table>", "files": [("i.png", "image/png", b"\x89")]},
        f"here:\n\n{CELLS}",
    ),
]
ROWS = [
    ("Sort the lines", "- pear\n- §apple\n- fig\n\nend", "§- apple\n- fig\n- pear§\n\nend"),
    ("Upper case", "§shout§ this", "§SHOUT§ this"),
    ("Delete the line", "---\nicon: list\n---\n§gone\nstays", "---\nicon: list\n---\n§stays"),
    ("Code block", "Second §line.\n\nthird", "Second \n```\n\n```\nline.\n\nthird"),
    ("Code block", FENCED, "First line.\n```\nSecond line.\n```\n\nthird"),
    ("Math block", "§First line.\nSecond line.§\n\nthird", "$$\nFirst line.\nSecond line.\n$$\n\nthird"),
    ("Callout", "Second §line.\n\nthird", "Second \n> [!NOTE]\n> \n\nline.\n\nthird"),
    ("Callout", "§First line.\nSecond line.§\n\nthird", "> [!NOTE]\n> First line.\n> Second line.\n\nthird"),
]
COMPOSED = [
    "`code`§ span",
    "`co§de` span",
    "§`code` span",
    "Inline $x+1$§ math",
    "A [[Wiki]]§ link",
    "**bold**§ after",
    "- item one§",
    "- [ ] §a task",
    "## §Heading two",
    "> [!note] Callout\n> §body here",
    "1. §numbered",
]
MODE = "window.ordenApp.modes.vimModeOf(window.orden)"
FOLDED = "document.querySelectorAll('.orden-folded').length"
@DRIVE.part(**kit.DESK, **CLIPBOARD)
def keys(page) -> None:
    note = Note(DRIVE, page)
    note.cases(KEYS)
    for how, start in (("keys", "- §milk\n- eggs\n- tea\n\nend"), ("mouse", "- milk\n- eggs\n- tea\n\nend§")):
        def cut() -> None:
            if how == "keys":
                note.keys("Shift+ArrowDown Shift+End")
            else:
                note.drag(note.spot("milk"), note.spot("eggs", end=True))
            note.keys("Control+x")
        if note.case(f"items picked by {how} are cut whole", start, cut, "- tea\n\nend"):
            check(note.copied() == "- milk\n- eggs", f"items cut by {how} were copied as {note.copied()!r}")
    page.evaluate("() => window.ordenApp.modes.set('punctuation', true)")
    note.case("three hyphens typed stay a rule", "one\n\n§", lambda: note.type("---\n\ntwo"), "one\n\n---\n\ntwo§")
    page.wait_for_selector(".cm-line .orden-rule")
@DRIVE.part(**kit.DESK, **CLIPBOARD)
def pasted_and_picked(page) -> None:
    note = Note(DRIVE, page)
    for what, before, held, after in PASTED:
        note.case(what, before, lambda held=held: note.paste(**held), after)
        if what == "cells in a line are a table":
            note.keys("Control+End")
            page.locator("table.orden-table").wait_for()
    for label, before, after in ROWS:
        note.case(f"{label} on {before!r}", before, lambda label=label: note.row(label), after)
    note.keys("Control+z")
    note.reads("First line.\nSecond line.\n\nthird", "Ctrl+Z after a callout from the palette")
@DRIVE.part(**kit.DESK)
def composed(page) -> None:
    note = Note(DRIVE, page)
    cdp = page.context.new_cdp_session(page)
    def compose(*texts: str) -> None:
        for one in texts:
            cdp.send("Input.imeSetComposition", {"text": one, "selectionStart": len(one), "selectionEnd": len(one)})
            DRIVE.settled(page)
    def whole() -> None:
        compose("n", "に", "にほ", "日本")
        cdp.send("Input.insertText", {"text": "日本"})
    for spot in COMPOSED:
        note.case(f"composing in {spot!r}", spot, whole, spot.replace("§", "日本§"))
    for at, words, after in ((11, "ZZ", "hello worldZZ日本"), (7, "Q", "hello wQorld日本")):
        def arriving() -> None:
            compose("に", "にほ")
            page.evaluate(
                """([at, insert]) => {
                  const ws = window.ordenApp.workspace
                  ws.documentAt(ws.active.path).live.arrived([{ from: at, to: at, insert }])
                }""",
                [at, words],
            )
            DRIVE.settled(page)
            cdp.send("Input.insertText", {"text": "日本"})
        note.case("words from elsewhere while one composes", "hello world§", arriving, after)
        shown = page.locator(".cm-content .cm-line").first.inner_text()
        check(shown == after, f"the page shows {shown!r} after words from elsewhere, not {after!r}")
@DRIVE.part(**kit.DESK)
def vim(page) -> None:
    note = Note(DRIVE, page)
    page.evaluate("() => window.ordenApp.modes.set('vim', true)")
    page.wait_for_selector(".cm-editor.orden-vim")
    tasks = "- [ ] §Wash up\n- [ ] Water\n- [ ] Post\n\nplain\nunder"
    note.case("Enter ticks a task", tasks, "Escape Enter", tasks.replace("[ ] §", "[x] "))
    note.case("Enter clears it again", tasks, "Escape Enter Enter", tasks.replace("§", ""))
    note.case("Enter on a plain line goes down", "pl§ain\nunder", "Escape Enter", "plain\n§under")
    note.case("a counted Enter goes down and ticks nothing", tasks, "Escape 2 Enter", tasks.replace("§", ""))
    check(page.evaluate("() => window.orden.state.doc.lineAt(window.orden.state.selection.main.head).number") == 3, "2 Enter is not two lines down")
    text = "# One\n\nwords\n\n- it§em\n  - child\n- last\n\n# Two\n\nmore"
    note.write(text)
    for keys, count in (("Escape Tab", 1), ("Tab", 0), ("Shift+Tab", 2), ("Shift+Tab", 0)):
        note.keys(keys)
        DRIVE.waited(page, f"{FOLDED} === {count}", f"{count} folds after {keys}", 10)
    note.reads(text.replace("§", ""), "Tab in normal mode changed the note")
    note.write("- item\n- la§st")
    note.keys("Escape A")
    wait_for(page, f"{MODE} === 'insert'", "insert mode")
    note.keys("Tab")
    note.reads("- item\n  - last§", "Tab in insert mode indents")
@DRIVE.part(**kit.DESK)
def size(page) -> None:
    note = Note(DRIVE, page, "one line§ of words")
    line = page.locator(".cm-content .cm-line").first
    tall = "document.querySelector('.cm-content .cm-line').getBoundingClientRect().height"
    rest = line.bounding_box()["height"]
    def turned() -> None:
        line.hover()
        page.keyboard.down("Control")
        page.mouse.wheel(0, -120)
        page.keyboard.up("Control")
    for act in (lambda: note.keys("Control+Equal"), turned):
        act()
        DRIVE.waited(page, f"{tall} > {rest} + 0.5", "larger words", 5)
        note.keys("Control+0")
        DRIVE.waited(page, f"Math.abs({tall} - {rest}) < 0.5", "Ctrl+0 to give the usual size back", 5)
    note.keys("Control+Minus")
    DRIVE.waited(page, f"{tall} < {rest} - 0.5", "smaller words", 5)
    note.reads("one line§ of words", "a change of size leaves the words")
@DRIVE.part(**kit.PHONE)
def phone_drafts(page) -> None:
    def kept(words: str) -> None:
        named = f"window.ordenApp.workspace.notes.some((one) => one.name.includes('{words}'))"
        wait_for(page, named, f"the draft {words} to be a note")
    DRIVE.phone_add(page).tap()
    page.wait_for_function("() => document.activeElement?.closest('.cm-content')")
    for words in ("Shopping list", "milk and eggs"):
        page.keyboard.type(words)
        DRIVE.settled(page)
        page.keyboard.press("Enter")
        DRIVE.settled(page)
    page.go_back()
    page.locator("[data-phone-add]").wait_for()
    DRIVE.phone_add(page).tap()
    kept("Shopping list")
    page.wait_for_function("() => window.orden && !window.orden.state.doc.length")
    page.locator(".cm-content").tap()
    page.keyboard.type("Second thought")
    DRIVE.open_note(page, "Shopping")
    kept("Second thought")
    check("milk and eggs" in page.locator(".cm-content").inner_text(), "the first draft lost its second line")
raise SystemExit(DRIVE.play("what is typed, pasted, composed and picked by key is what the note then says"))
