import json
import kit
from editor_kit import Note
from harness import Drive

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
ROWS = "[...document.querySelectorAll('.cm-tooltip-autocomplete:not(.cm-tooltip-autocomplete-disabled) li')].map((one) => one.textContent.replace(/\\s+/g, ' ').trim())"
TODAY = "---\ntags: [work/orden]\n---\n\n# Today\n\nThe first thing.\n\n## The plan for Monday\n\nA line with a name ^a1b2c3\n"
SPARKS = "# Sparks\n\nA spark about the deepest kind of idea. #reading\n\n## Later\n\nFor later. #work\n"
PLAN = "---\naliases:\n  - Roadmap\n  - The way\ntags: work\n---\n\n# Plan\n\nWhat we are doing.\n"
def ready(page) -> Note:
    DRIVE.seed(page, TODAY, SPARKS, PLAN)
    page.evaluate("() => window.ordenApp.links.scanned()")
    return Note(DRIVE, page)
def offered(page, words: str) -> list[str]:
    DRIVE.waited(page, f"{ROWS}.some((one) => one.includes({json.dumps(words)}))", f"{words!r} to be offered", 12)
    return page.evaluate(ROWS)
def nothing(page, what: str) -> None:
    page.wait_for_timeout(400)
    rows = page.evaluate(ROWS)
    check(not rows, f"{what} offers {rows[:4]}")
def pick(note: Note, words: str) -> None:
    offered(note.page, words)
    note.page.wait_for_timeout(120)
    on = f"document.querySelector('.cm-tooltip-autocomplete li[aria-selected=true]')?.textContent.includes({json.dumps(words)})"
    for _ in range(12):
        if note.page.evaluate(on):
            break
        note.keys("ArrowDown")
    note.keys("Enter")
@DRIVE.part(**kit.DESK)
def blocks(page) -> None:
    note = Note(DRIVE, page, "written\n\n§")
    note.type("/")
    rows = offered(page, "Table")
    check(len(rows) >= 15 and rows[0].startswith("Paragraph"), f"the slash offers {len(rows)} blocks, {rows[:3]} first")
    menu, caret = page.locator(".cm-tooltip-autocomplete").bounding_box(), note.spot("/")
    check(menu["y"] >= caret[1], "the menu covers the line it was opened on")
    note.type("tab")
    DRIVE.waited(page, f"{ROWS}.length < 10", "the menu to narrow", 5)
    pick(note, "Table")
    note.holds("written\n\n|", "a table from the slash menu")
    check("/tab" not in note.read(), "what was typed after the slash stays in the note")
    note.write("§")
    note.type("/quo")
    offered(page, "Quote")
    note.keys("Escape")
    page.wait_for_selector(".cm-tooltip-autocomplete", state="detached")
    note.reads("/quo§", "Escape leaves what was typed")
    note.write("§")
    note.type("and/or 24/7")
    nothing(page, "a slash inside a word")
@DRIVE.part(**kit.DESK)
def names(page) -> None:
    note = ready(page)
    for typed, row, wanted in (
        ("[[Spar", "Sparks", "[[Sparks]]"),
        ("[[Road", "Roadmap", "[[Roadmap]]"),
        ("[[##pln", "The plan for Monday", "[[Today#The plan for Monday]]"),
        ("[[^^a1b", "a1b2c3", "[[Today#^a1b2c3]]"),
    ):
        note.write("§")
        note.type(typed)
        rows = offered(page, row)
        if row == "Roadmap":
            check(any("Roadmap" in one and "Plan" in one for one in rows), f"the alias does not say whose it is: {rows}")
        pick(note, row)
        note.reads(wanted, f"picking {row!r} after {typed!r}")
    note.write("§")
    note.type("[[^^deepest")
    pick(note, "deepest kind of idea")
    note.holds("[[Sparks#^", "a link to a block without a name")
    name = note.read().split("#^")[1].rstrip("]")
    note.write("[[Roadmap]] [[The way]] [[Nobody]]\n\n§")
    missing = "[...document.querySelectorAll('.cm-content .orden-link-missing')].map((one) => one.textContent).join()"
    DRIVE.waited(page, f"{missing} === 'Nobody'", "only the unknown name to be drawn as missing", 8)
    DRIVE.open_note(page, "Sparks")
    note.holds(f"deepest kind of idea. #reading ^{name}", "the name written into the other note")
    DRIVE.open_note(page, "Plan")
    page.evaluate("() => window.ordenApp.workspace.showPanel('links')")
    page.locator("aside .hit .orden-row-label", has_text="Page").first.wait_for()
@DRIVE.part(**kit.DESK)
def tags(page) -> None:
    note = ready(page)
    note.write("§")
    note.type("Filed under #")
    rows = offered(page, "reading")
    check(any("work" in one and one.endswith("3") for one in rows), f"the tags do not say how many notes carry them: {rows}")
    note.type("work/")
    DRIVE.waited(page, f"{ROWS}.length && {ROWS}.every((one) => one.includes('work/orden'))", "only the tags under work/", 8)
    pick(note, "work/orden")
    note.reads("Filed under #work/orden", "picking a tag")
    note.write("---\ntags: work§\n---\n\nwords")
    note.type(", rea")
    pick(note, "reading")
    note.reads("---\ntags: work, reading\n---\n\nwords", "picking a tag in the properties")
    for what, before, typed in (
        ("a hash opening a line", "§", "#"),
        ("a hash in a fence", "```py\n§\n```", "# work"),
        ("a hash in a word", "§", "written in C#"),
    ):
        note.write(before)
        note.type(typed)
        nothing(page, what)
    note.write("See #work/orden and `#code` and [a #link](https://example.com)\n\n- #item\n\n§end")
    drawn = "[...document.querySelectorAll('%s .tag')].map((one) => one.dataset.tag).join()"
    asked = "window.ordenApp.search.text === 'tag:%s'"
    DRIVE.waited(page, f"{drawn % '.cm-content'} === 'work/orden,item'", "the tags of the editor", 8)
    page.locator(".cm-content .tag[data-tag='work/orden']").click(modifiers=["Control"])
    wait_for(page, asked % "work/orden", "the search of a tag pressed with Ctrl")
    DRIVE.reading(page)
    DRIVE.waited(page, f"{drawn % 'article#write'} === 'work/orden,item'", "the tags of the reading view", 8)
    page.locator("article#write a.tag[data-tag='item']").click()
    wait_for(page, asked % "item", "the search of a tag pressed while reading")
    page.locator("article#write a.tag[data-tag='work/orden']").focus()
    page.keyboard.press("Enter")
    wait_for(page, asked % "work/orden", "the search of a tag chosen with Enter")
@DRIVE.part(**kit.DESK)
def another_space(page) -> None:
    ready(page)
    page.evaluate("() => window.ordenApp.workspace.addSpace('Elsewhere')")
    wait_for(page, "window.ordenApp.workspace.activeSpace.name === 'Elsewhere'", "the other space")
    DRIVE.seed(page, "# Over here\n\n## Next door\n\nwords\n")
    note = Note(DRIVE, page, "§")
    note.type("[[##")
    rows = offered(page, "Next door")
    check(not any("Monday" in one or "Later" in one for one in rows), f"the headings of another space are offered: {rows}")
@DRIVE.part(**kit.PHONE)
def finger(page) -> None:
    note = ready(page)
    for typed, row, wanted in (("[[##", "Later", "[[Sparks#Later]]"), ("/", "Quote", "> ")):
        note.write("§")
        note.type(typed)
        offered(page, row)
        page.locator(".cm-tooltip-autocomplete li", has_text=row).first.tap()
        note.reads(wanted, f"tapping {row!r} after {typed!r}")
raise SystemExit(DRIVE.play("names, headings, blocks and tags finish themselves"))
