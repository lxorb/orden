import kit
from editor_kit import CLIPBOARD, Note
from harness import Drive

DRIVE = Drive(__file__)
check = DRIVE.check
NOTE = """## A heading here

The first paragraph, which has seven words here.

The second paragraph, shorter.

- one item
- another item

> A quote to move.

The last paragraph."""
KINDS = """## heading to reach

paragraph to reach

- bullet to reach
- [ ] task to reach

> quote to reach

1. number to reach

שורה בעברית"""
LIST = "clean the account\nauditor:\n- [ ] clean up\n- [ ] payments\n- [ ] billing"
CARRIED = [
    ("payments", "billing", 0.75, ["clean the account", "auditor:", "- [ ] clean up", "- [ ] billing", "- [ ] payments"]),
    ("payments", "billing", 5, ["clean the account", "auditor:", "- [ ] clean up", "- [ ] billing", "- [ ] payments"]),
    ("payments", "auditor:", 0.8, ["clean the account", "auditor:", "- [ ] payments", "- [ ] clean up", "- [ ] billing"]),
    ("billing", "clean the", 0.2, ["- [ ] billing", "clean the account", "auditor:", "- [ ] clean up", "- [ ] payments"]),
    ("billing", "clean up", 0.75, ["clean the account", "auditor:", "- [ ] clean up", "- [ ] billing", "- [ ] payments"]),
]
SECTION = "# §Head\n\npara\n\n- item a\n- [ ] task b\n\n```py\n# comment\n```\n\n## Sub\n\nunder"
NEAREST = """
(y) => {
  const middle = (one) => { const box = one.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2] }
  const all = [...document.querySelectorAll('.orden-block-handle')].filter((one) => one.getClientRects().length).map(middle)
  return all.sort((a, b) => Math.abs(a[1] - y) - Math.abs(b[1] - y))[0]
}
"""
def line(page, words: str):
    return page.locator(".cm-line", has_text=words).first
def grab(note: Note, words: str) -> None:
    page = note.page
    row = line(page, words)
    page.mouse.move(*note.spot(words))
    mark = row.locator(".orden-block-handle").bounding_box()
    page.mouse.move(mark["x"] + mark["width"] / 2, mark["y"] + mark["height"] / 2, steps=12)
    reached = """(words) => {
      const line = [...document.querySelectorAll('.cm-line')].find((one) => one.textContent.includes(words))
      const mark = line.querySelector('.orden-block-handle')
      return line.matches(':hover') && mark.matches(':hover') && getComputedStyle(mark).opacity === '1'
    }"""
    try:
        page.wait_for_function(reached, arg=words, timeout=3000)
    except Exception:
        DRIVE.wrong(f"the handle of {words!r} went away on the way to it")
def opened(note: Note, words: str) -> None:
    grab(note, words)
    note.page.mouse.down()
    note.page.mouse.up()
    note.page.wait_for_selector("[role=menu] [role=menuitem]")
@DRIVE.part(**kit.DESK, **CLIPBOARD)
def menu(page) -> None:
    note = Note(DRIVE, page, NOTE)
    opened(note, "The first")
    check("Paragraph, 8 words" in page.locator("[role=menu]").first.inner_text(), "the menu does not say what the block is")
    note.menu("Duplicate")
    twice = NOTE.replace("The second", "The first paragraph, which has seven words here.\n\nThe second")
    note.reads(twice, "Duplicate")
    opened(note, "The first")
    note.menu("Delete")
    note.reads(NOTE, "Delete takes one of the two")
    note.write(NOTE.replace("The first", "§The first").replace("shorter.", "shor§ter."))
    opened(note, "The second")
    check("2 blocks, 12 words" in page.locator("[role=menu]").first.inner_text(), "the menu does not count two picked blocks")
    note.menu("Delete")
    note.holds("## A heading here\n\n- one item", "deleting two picked blocks")
    note.write("§one\n\ntwo\n\nthree§\n\nfour")
    note.right_click("two")
    note.menu("Turn into")
    page.locator(".orden-screen.sheet .found-row", has_text="Bulleted list").wait_for()
    note.type("numbered")
    page.wait_for_function("() => document.querySelectorAll('.orden-screen.sheet .found-row').length === 1")
    note.keys("Enter")
    note.reads("1. one\n\n2. two\n\n3. three\n\nfour", "three blocks turned into a numbered list")
    for shape, words in (("Heading 2", "## Head"), ("Bulleted list", "- Head")):
        note.write(SECTION)
        note.right_click("Head")
        note.menu("Turn into")
        page.locator(".orden-screen.sheet .found-row", has_text=shape).click()
        note.reads(SECTION.replace("# §Head", words), f"a heading turned into {shape}")
@DRIVE.part(**kit.DESK, **CLIPBOARD)
def links(page) -> None:
    note = Note(DRIVE, page)
    def link(words: str) -> str:
        page.evaluate("() => navigator.clipboard.writeText('')")
        x, y = note.spot(words)
        page.mouse.move(x, y)
        page.mouse.click(*page.evaluate(NEAREST, y))
        page.wait_for_selector("[role=menu] [role=menuitem]")
        note.menu("Copy link")
        page.wait_for_function("async () => (await navigator.clipboard.readText()) !== ''")
        return note.copied()
    note.write(NOTE)
    check(link("A heading") == "[[Page#A heading here]]", f"a heading is linked as {note.copied()!r}")
    note.reads(NOTE, "a link to a heading writes nothing into the note")
    name = link("The second").removeprefix("[[Page#^").rstrip("]")
    note.reads(NOTE.replace("shorter.", f"shorter. ^{name}"), "the block carries the name its link points at")
    for what, words, block in (("a fence", "```py", "```py\ncode\n```"), ("a table", "| cell", "| cell |\n| --- |\n| 1 |")):
        note.write(f"before\n\n{block.replace(words, words + '§')}\n\nafter")
        name = link(words).removeprefix("[[Page#^").rstrip("]")
        note.reads(f"before\n\n{block}\n\n^{name}\n\nafter", f"the name of {what} stands under it")
    note.write("before\n\n```\ncode\n``` ^old\n\nafter")
    check(link("```").endswith("#^old]]"), f"a fence that has a name got another: {note.copied()!r}")
@DRIVE.part(**kit.DESK)
def carried(page) -> None:
    note = Note(DRIVE, page)
    note.write(NOTE)
    grab(note, "A quote")
    page.mouse.down()
    x, y = note.spot("The first")
    page.mouse.move(x + 40, y - 8, steps=12)
    page.wait_for_function("() => document.querySelectorAll('.cm-line.orden-block-over').length === 1")
    page.mouse.up()
    note.holds("> A quote to move.\n\nThe first paragraph", "a quote dropped above a paragraph")
    for words, onto, part, wanted in CARRIED:
        note.write(LIST)
        box = line(page, onto).bounding_box()
        grab(note, words)
        page.mouse.down()
        page.mouse.move(box["x"] + 40, box["y"] + box["height"] * part, steps=12)
        page.wait_for_selector(".cm-line.orden-block-over, .cm-line.orden-block-under")
        page.mouse.up()
        page.wait_for_function("(was) => window.orden.state.doc.toString() !== was", arg=LIST)
        rows = [one for one in note.read().split("\n") if one.strip()]
        check(rows == wanted, f"{words!r} dropped at {part} of {onto!r} gave {rows}")
def reached(page) -> None:
    note = Note(DRIVE, page, KINDS)
    for words in ("heading to", "paragraph to", "bullet to", "task to", "quote to", "number to", "שורה"):
        opened(note, words)
        note.keys("Escape")
        page.wait_for_selector("[role=menu]", state="detached")
@DRIVE.part(**kit.DESK)
def every_kind(page) -> None:
    reached(page)
@DRIVE.part(viewport={"width": 480, "height": 820})
def narrow(page) -> None:
    reached(page)
@DRIVE.part(**kit.PHONE)
def finger(page) -> None:
    Note(DRIVE, page, NOTE)
    check(not page.locator(".orden-block-handle:visible").count(), "a phone draws a handle nobody can hover")
raise SystemExit(DRIVE.play("a block can be taken hold of, moved, turned, copied, linked and deleted"))
