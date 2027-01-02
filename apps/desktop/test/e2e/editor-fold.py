import json
import kit
from editor_kit import Note
from harness import Drive

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
CHAPTERS = """# Chapter one

First words.

## Under one

Nested here.

### Deeper

- an item
  - a child

> [!note]+ Aside
> its body

```mermaid
graph TD
  A --> B
```

# Chapter two

| a | b |
| --- | --- |
| 1 | 2 |

Last words."""
FOLDED = "document.querySelectorAll('.orden-folded').length"
SHOWN = "[...document.querySelectorAll('.cm-content .cm-line')].map((one) => one.textContent.trim()).filter(Boolean).join('|')"
SIDE = "aside[data-region=right]"
HEADINGS = f"[...document.querySelectorAll('{SIDE} .row.heading .orden-row-label')].map((one) => one.textContent).join('|')"
LINE = "window.orden.state.doc.lineAt(window.orden.state.selection.main.head).text"
def folds(page, count: int, after: str) -> None:
    DRIVE.waited(page, f"{FOLDED} === {count}", f"{count} folds after {after}", 8)
def hinge(page, words: str):
    return page.locator(".cm-line", has_text=words).first.locator(".orden-fold-hinge")
def heading(page, words: str):
    return page.locator(f"{SIDE} .row.heading", has_text=words).first
def outline(page, wanted: str, after: str) -> None:
    if not DRIVE.waited(page, f"{HEADINGS} === {json.dumps(wanted)}", f"the outline {wanted} after {after}", 8):
        DRIVE.say(f"the outline is {page.evaluate(HEADINGS)!r}")
def at(page, starts: str, after: str) -> None:
    if not DRIVE.waited(page, f"{LINE}.startsWith({json.dumps(starts)})", f"the caret on {starts!r} after {after}", 8):
        DRIVE.say(f"the caret is on {page.evaluate(LINE)!r}")
def read_at(page, words: str, after: str) -> None:
    top = f"""(() => {{
      const one = [...document.querySelectorAll('article.orden-write :is(h1, h2, h3)')].find((one) => one.textContent.includes({json.dumps(words)}))
      return one.getBoundingClientRect().top - one.closest('.scroller').getBoundingClientRect().top
    }})()"""
    if not DRIVE.waited(page, f"Math.abs({top}) < 160", f"{words!r} at the top of the reading view after {after}", 8):
        DRIVE.say(f"{words!r} is {page.evaluate(top)} px down")
@DRIVE.part(**kit.DESK)
def folding(page) -> None:
    DRIVE.seed(page, "# Elsewhere\n\nwords\n")
    note = Note(DRIVE, page, CHAPTERS.replace("Last", "§Last"))
    page.locator(".cm-line", has_text="Chapter one").first.hover()
    hinge(page, "Chapter one").click()
    folds(page, 1, "a press on the chevron")
    check("First words" not in page.evaluate(SHOWN), "the folded chapter is still on the page")
    hinge(page, "Chapter one").click()
    folds(page, 0, "a second press")
    for words in ("an item", "Aside"):
        page.locator(".cm-line", has_text=words).first.hover()
        hinge(page, words).click()
        folds(page, 1, f"a press beside {words!r}")
        hinge(page, words).click()
        folds(page, 0, f"a second press beside {words!r}")
    note.write(CHAPTERS.replace("Nested", "§Nested"))
    note.keys("Control+Alt+BracketLeft")
    folds(page, 1, "the fold key")
    at(page, "## Under one", "the fold key")
    note.keys("Control+Alt+BracketRight")
    folds(page, 0, "the unfold key")
    note.row("Fold everything")
    folds(page, 2, "Fold everything")
    DRIVE.open_note(page, "Elsewhere")
    folds(page, 0, "leaving the note")
    DRIVE.open_note(page, "Page")
    folds(page, 2, "coming back to the note")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    folds(page, 2, "a reload")
    page.locator(".cm-content").click()
    note.keys("Control+Alt+BracketRight")
    folds(page, 0, "unfolding everything")
    note.reads(CHAPTERS, "folding leaves the words")
    note.write("# A\n\na\n\n## B\n\nb\n\n### C\n\nc§\n\n# D\n\nd")
    for label, left in (("Fold more", "A|a|B|b|C|D|d"), ("Fold more", "A|a|B|D|d"), ("Fold more", "A|D"), ("Fold less", "A|a|B|D|d")):
        note.row(label)
        page.wait_for_timeout(300)
        shown = page.evaluate(SHOWN).replace("#", "").replace(" ", "").replace("⋯", "")
        check(shown == left, f"{label} leaves {shown!r} on the page, not {left!r}")
@DRIVE.part(**kit.DESK)
def outlined(page) -> None:
    words = "The field was quiet that morning and the wind came from the west.\n\n" * 12
    parts = ("# Birds", "## Prey", "### Kestrel[^1]", "## Water", "### Heron", "# Notes")
    DRIVE.seed(page, "# Other\n\nNo headings.\n")
    note = Note(DRIVE, page, "§" + "\n\n".join(f"{one}\n\n{words.strip()}" for one in parts) + "\n\n[^1]: A sharp call.")
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    every = "Birds|Prey|Kestrel|Water|Heron|Notes"
    outline(page, every, "opening")
    heading(page, "Prey").locator(".twist").click()
    outline(page, "Birds|Prey|Water|Heron|Notes", "folding a row")
    DRIVE.open_note(page, "Other")
    page.locator(f"{SIDE} .none", has_text="No headings").wait_for()
    DRIVE.open_note(page, "Page")
    outline(page, "Birds|Prey|Water|Heron|Notes", "coming back")
    heading(page, "Prey").focus()
    note.keys("ArrowRight")
    outline(page, every, "the right arrow")
    note.keys("ArrowRight Enter")
    at(page, "### Kestrel", "Enter on its row")
    page.locator(f"{SIDE} .row.note").first.click()
    at(page, "### Kestrel", "a press on the footnote's row")
    heading(page, "Heron").click()
    at(page, "### Heron", "a press on its row")
    page.evaluate("() => { window.orden.scrollDOM.scrollTop = window.orden.scrollDOM.scrollHeight }")
    page.locator(f"{SIDE} .row.heading.is-on", has_text="Notes").wait_for()
    page.locator(f"{SIDE} [data-tool=fold-all]").click()
    outline(page, "Birds|Notes", "Collapse all")
    page.locator(f"{SIDE} [data-tool=fold-all]").click()
    outline(page, every, "Expand all")
    whole = sorted(note.read().split("\n"))
    heading(page, "Water").drag_to(heading(page, "Prey"))
    outline(page, "Birds|Water|Heron|Prey|Kestrel|Notes", "dragging a section")
    check(sorted(note.read().split("\n")) == whole, "a dragged section lost or doubled lines")
    DRIVE.reading(page)
    heading(page, "Heron").click()
    read_at(page, "Heron", "a press on its row")
    for typed, words in (("#Prey", "Prey"), (":1", "Birds")):
        page.keyboard.press("Control+k")
        page.locator(".palette input").fill(typed)
        page.locator(".palette [role=option]", has_text=words).wait_for()
        page.keyboard.press("Enter")
        read_at(page, words, f"{typed} in the palette")
@DRIVE.part(**kit.DESK)
def footnotes(page) -> None:
    note = Note(DRIVE, page, "The first[^one] part.\n\nThe second[^two], and again[^one].\n\nplain§\n\n[^one]: what the **first** says\n\n[^two]: what the second says")
    numbers = page.locator("#write .cm-line .orden-footnote-number")
    page.locator("#write .orden-note-head").wait_for()
    page.mouse.move(5, 5)
    numbers.first.hover(position={"x": numbers.first.bounding_box()["width"] - 2, "y": 9})
    card = page.locator(".orden-footnote-preview")
    card.locator("strong", has_text="first").wait_for()
    check("what the first says" in card.inner_text(), f"the footnote's card says {card.inner_text()!r}")
    page.mouse.move(5, 5)
    card.wait_for(state="detached")
    numbers.nth(2).click()
    at(page, "[^one]:", "a press on the mark")
    page.locator("#write .cm-line", has_text="plain").click()
    page.locator("#write .cm-line", has_text="what the first").locator(".orden-footnote-number").click()
    at(page, "The second", "a press on the definition's number")
    note.write("Three§ words here§ and more")
    note.write("§Three words here§ and more")
    page.locator("footer").last.hover()
    DRIVE.waited(page, "[...document.querySelectorAll('footer')].at(-1).innerText.startsWith('3/')", "the bar to count the picked words", 8)
@DRIVE.part(viewport={"width": 1400, "height": 820})
def source(page) -> None:
    Note(DRIVE, page, "Some **bold** words.\n\n§end")
    raw = "[...document.querySelectorAll('.pane .cm-content')].map((one) => one.innerText.includes('**bold**')).join()"
    page.evaluate("() => window.ordenApp.workspace.split('row')")
    wait_for(page, "document.querySelectorAll('.pane .cm-content').length === 2", "two editors")
    page.locator(".pane .cm-content").nth(1).click()
    page.keyboard.press("Control+/")
    DRIVE.waited(page, f"{raw} === 'false,true'", "source mode in the right pane alone", 8)
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    DRIVE.waited(page, f"{raw} === 'false,true'", "each pane's own mode after a reload")
    page.evaluate("() => window.ordenApp.settings.show('editor')")
    page.get_by_role("switch", name="Open notes in source mode").click()
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    DRIVE.waited(page, f"{raw} === 'false,true'", "open tabs as they were after the setting", 8)
    DRIVE.seed(page, "# Fresh\n\nA **bold** note.\n")
    page.locator(".pane .cm-content").first.click()
    DRIVE.open_note(page, "Fresh")
    DRIVE.waited(page, f"{raw} === 'true,true'", "a new tab in source mode", 8)
@DRIVE.part(**kit.PHONE)
def finger(page) -> None:
    Note(DRIVE, page, CHAPTERS.replace("Last", "§Last"))
    page.evaluate("() => { window.orden.scrollDOM.scrollTop = 0 }")
    hinge(page, "Chapter one").tap()
    folds(page, 1, "a tap on the chevron")
    hinge(page, "Chapter one").tap()
    folds(page, 0, "a second tap")
    hinge(page, "Under one").tap()
    folds(page, 1, "a tap on the lower chevron")
    check("First words" in page.evaluate(SHOWN), "a tap on the lower chevron folded the chapter above")
raise SystemExit(DRIVE.play("a note folds, stays folded, and its outline, footnotes and source mode lead where they say"))
