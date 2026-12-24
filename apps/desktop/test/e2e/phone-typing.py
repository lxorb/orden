import time
from typing import Any
import kit
from harness import Drive
from touch_kit import middle, small, swallows, swipe

DRIVE = Drive(__file__)
check, wait_for, waited = DRIVE.check, DRIVE.wait_for, DRIVE.waited
WORDS = "window.ordenApp.workspace.active?.note?.text"
HEARD = "document.querySelector('.cm-content')?.editContext?.text"
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
DOCKED = ".orden-bar.docked"
TEN = ["Undo", "Redo", "Task list", "Bulleted list", "Heading 2", "Bold", "Italic", "Outdent", "Indent", "Handwriting"]
PICTURE = "![Cable pushdown](pushdown.png)"
ROWS = "".join(f"reeds by the water {n}\n\n" for n in range(15))
FILLER = "".join(f"A line of words to scroll past, number {n}.\n\n" for n in range(12))
GYM = f"# Gym\n\n{FILLER}{PICTURE}\n\n| Load | Reps |\n| --- | --- |\n| 17 | 12 / 12 |\n\n- [ ] stretch after\n\n{FILLER}"
STATE = """() => {
  const { doc, selection } = window.orden.state
  const at = document.activeElement
  return [doc.toString(), selection.main.from, selection.main.to, !!at?.closest('.orden-table-cell, .orden-image-frame')]
}"""
def agree(page: Any, holds: str, what: str) -> None:
    try:
        wait_for(page, f"{WORDS}?.includes({holds!r}) && {HEARD} === {WORDS}", what, 5)
    except SystemExit:
        DRIVE.wrong(f"{what}: the note holds {page.evaluate(WORDS)!r}, the keyboard reads {page.evaluate(HEARD)!r}")
def typed(page: Any, words: str, what: str) -> None:
    page.locator(".cm-content").first.focus()
    page.keyboard.type(words)
    agree(page, words, what)
def composing(typing: Any, words: str) -> None:
    typing.send("Input.imeSetComposition", {"text": words, "selectionStart": len(words), "selectionEnd": len(words)})
@DRIVE.part(**kit.PHONE)
def the_keyboard_reads_the_note_in_front(page: Any) -> None:
    check(page.evaluate("() => !!document.querySelector('.cm-content')?.editContext"), "no EditContext here, so this proves nothing")
    DRIVE.seed(page, "# Longer note\n\nthe quick brown fox jumps over the lazy dog\n", "# Brief\n\nshort\n")
    DRIVE.open_note(page, "Longer")
    typed(page, "XAX", "typing in a note")
    page.evaluate("() => window.ordenApp.workspace.openBlank()")
    wait_for(page, f"{WORDS} === ''", "a new note")
    typed(page, "one", "typing in a new note after another")
    page.evaluate("() => window.ordenApp.workspace.openBlank()")
    wait_for(page, f"{WORDS} === ''", "a second new note")
    typed(page, "two", "typing in a new note after a new note")
    DRIVE.open_note(page, "Brief")
    typed(page, "YBY", "typing in a short note after a new one")
    DRIVE.open_note(page, "Longer")
    typed(page, "ZZ", "typing in the first note again")
    check("XAX" in page.evaluate(WORDS), "the first note lost what was typed before")
@DRIVE.part(**kit.PHONE)
def a_half_written_word_stays_in_its_own_note(page: Any) -> None:
    DRIVE.seed(page, "# First\n\nfirst\n", "# Brief\n\nshort\n")
    DRIVE.open_note(page, "First")
    page.locator(".cm-content").first.tap()
    typing = page.context.new_cdp_session(page)
    composing(typing, "wor")
    agree(page, "wor", "a word being composed")
    DRIVE.open_note(page, "Brief")
    composing(typing, "word")
    typing.send("Input.insertText", {"text": "word"})
    agree(page, "word", "a composition across a swap")
    check(page.evaluate(WORDS) == "wordshort\n", f"the composition reached into the note swapped in: {page.evaluate(WORDS)!r}")
    DRIVE.open_note(page, "First")
    first = page.evaluate(WORDS)
    check("wor" in first and "word" not in first, f"the composition did not stay in its own note: {first!r}")
@DRIVE.part(**kit.PHONE)
def a_key_counts_once_when_the_note_changes_with_it(page: Any) -> None:
    DRIVE.seed(page, "# Keys\n\nheron")
    DRIVE.open_note(page, "Keys")
    page.locator(".cm-content").first.focus()
    for key, wanted in (("Backspace", "hero"), ("Enter", "heron\n")):
        for updated in (False, True):
            page.evaluate("""(updated) => {
              const view = window.orden
              view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'heron' }, selection: { anchor: 5 } })
              if (updated) view.contentDOM.addEventListener('beforeinput', () => view.dispatch({}), { once: true })
            }""", updated)
            time.sleep(0.2)
            page.keyboard.press(key)
            time.sleep(0.2)
            words = page.evaluate("window.orden.state.doc.toString()")
            check(words == wanted, f"{key} {'with an update beside it ' if updated else ''}made {words!r} of the word")
    page.evaluate("window.requestAnimationFrame = (run) => setTimeout(run, 400)")
    for key in "herx\bon\n" + ROWS:
        page.keyboard.press({"\n": "Enter", "\b": "Backspace", " ": "Space"}.get(key, key))
    time.sleep(1)
    words = page.evaluate("window.orden.state.doc.toString()")
    check(words == wanted + "heron\n" + ROWS, f"keys typed faster than the page draws made {words!r}")
LISTED = """() => {
  const list = document.querySelector('.cm-tooltip-autocomplete > ul'), rows = [...list.querySelectorAll('li')]
  const box = list.getBoundingClientRect(), first = rows[0].getBoundingClientRect()
  return {
    rows: rows.length,
    cut: list.scrollHeight > list.clientHeight + 1,
    empty: Math.round(box.bottom - Math.max(...rows.map((row) => row.getBoundingClientRect().bottom))),
    seen: rows[0].contains(document.elementFromPoint((first.left + first.right) / 2, (first.top + first.bottom) / 2)),
    within: box.top >= 0 && box.bottom <= innerHeight,
    over: getComputedStyle(list.parentElement).position === 'fixed',
  }
}"""
@DRIVE.part(**{**kit.PHONE, "viewport": {"width": 400, "height": 360}, "user_agent": IPHONE})
def a_list_stands_over_the_page_only_as_high_as_its_rows(page: Any) -> None:
    page.add_init_script("Object.defineProperty(navigator, 'vendor', { value: 'Apple Computer, Inc.' })")
    page.reload()
    DRIVE.ready(page)
    DRIVE.seed(page, "# Pond\n\nsee ", *(f"# Heron {one}\n\nwords" for one in "abcdefghi"))
    DRIVE.open_note(page, "Pond")
    page.locator(".cm-content").first.focus()
    page.evaluate("window.orden.dispatch({ selection: { anchor: window.orden.state.doc.length } })")
    for words, rows in (("[[Heron", 9), (" c", 1), ("\b\b", 9)):
        for letter in words:
            page.keyboard.press("Backspace" if letter == "\b" else letter if letter != " " else "Space")
        wait_for(page, f"document.querySelectorAll('.cm-tooltip-autocomplete li').length === {rows}", f"{rows} rows after {words!r}")
        time.sleep(0.3)
        listed = page.evaluate(LISTED)
        check(listed["cut"] == (rows > 1) and listed["empty"] < 2 and listed["seen"] and listed["within"] and listed["over"], f"after {words!r} the list is {listed}")
@DRIVE.part(**kit.PHONE)
def a_finger_scrolls_over_things_without_touching_them(page: Any) -> None:
    DRIVE.seed(page, GYM)
    DRIVE.open_note(page, "Gym")
    for what in (".orden-image-frame", ".orden-table td", ".orden-checkbox"):
        page.locator(f".cm-content {what}").first.scroll_into_view_if_needed()
        before = page.evaluate(STATE)
        swipe(page, f".cm-content {what}", down=-180)
        DRIVE.settled(page)
        after = page.evaluate(STATE)
        check(after == before, f"scrolling across {what} changed the note, the selection or the focus: {after[1:]}")
    page.locator(".cm-content .orden-image-frame").first.scroll_into_view_if_needed()
    page.touchscreen.tap(*middle(page, ".cm-content .orden-image-frame"))
    waited(
        page,
        f"(() => {{ const {{ doc, selection }} = window.orden.state; return doc.sliceString(selection.main.from, selection.main.to) === {PICTURE!r} }})()",
        "a tap picking the picture",
    )
@DRIVE.part(**{**kit.PHONE, "viewport": {"width": 320, "height": 640}})
def the_bar_over_the_keyboard_writes(page: Any) -> None:
    DRIVE.seed(page, "# Kestrel notes\n\nA kestrel hangs on the wind")
    DRIVE.open_note(page, "Kestrel")
    page.locator(".cm-content").first.tap()
    page.evaluate("() => Object.assign(window.ordenApp.viewport, { keyboard: 320, typing: true })")
    buttons = page.locator(f"{DOCKED} button")
    buttons.first.wait_for()
    names = buttons.evaluate_all("(all) => all.map((one) => one.getAttribute('aria-label'))")
    check(names == TEN, f"the bar over the keyboard holds {names}")
    for told in small(page, DOCKED):
        DRIVE.wrong(f"too small for a finger: {told}")
    buttons.last.scroll_into_view_if_needed()
    check(not swallows(page, f"{DOCKED} button[aria-label=Handwriting]"), "the last button cannot be scrolled to")
    page.keyboard.press("Control+End")
    page.locator(f"{DOCKED} button[aria-label='Task list']").tap()
    waited(page, f"{WORDS}?.includes('- [ ] A kestrel hangs')", "Task list making the line a task")
    page.locator(f"{DOCKED} button[aria-label=Bold]").tap()
    page.keyboard.type("high")
    waited(page, f"{WORDS}?.includes('**high**')", "Bold over the keyboard, with the note still focused")
CARET_TO_BAR = f"""() => {{
  const {{ focusNode, focusOffset }} = getSelection(), range = document.createRange()
  range.setStart(focusNode, focusOffset - 1)
  range.setEnd(focusNode, focusOffset)
  return document.querySelector('{DOCKED}').getBoundingClientRect().top - range.getBoundingClientRect().bottom
}}"""
@DRIVE.part(**kit.PHONE)
def the_caret_stays_over_the_bar_as_the_letters_grow(page: Any) -> None:
    DRIVE.seed(page, f"# Gym\n\n{FILLER}{FILLER}")
    DRIVE.open_note(page, "Gym")
    page.locator(".cm-content").first.tap()
    page.evaluate("() => Object.assign(window.ordenApp.viewport, { keyboard: 320, height: innerHeight - 320, typing: true })")
    page.locator(f"{DOCKED} button").first.wait_for()
    page.evaluate("""() => {
      const view = window.orden, line = view.state.doc.line(7)
      view.dispatch({ selection: { anchor: line.to }, scrollIntoView: true })
    }""")
    wait_for(page, f"({CARET_TO_BAR})() >= 0", "the caret over the bar", 5)
    page.add_style_tag(content=".cm-content { font-size: 150% !important }")
    waited(page, f"({CARET_TO_BAR})() >= 0", "the caret over the bar in larger letters")
raise SystemExit(DRIVE.play("typing on a phone lands in the note in front, and a finger only scrolls what it only passes"))
