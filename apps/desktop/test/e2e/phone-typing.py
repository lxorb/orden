import time
from typing import Any
import kit
from harness import Drive
from touch_kit import middle, small, swallows, swipe

DRIVE = Drive(__file__)
check, wait_for, waited = DRIVE.check, DRIVE.wait_for, DRIVE.waited
WORDS = "window.ordenApp.workspace.active?.note?.text"
HEARD = "document.querySelector('.cm-content')?.editContext?.text"
DOCKED = ".orden-bar.docked"
TEN = ["Undo", "Redo", "Task list", "Bulleted list", "Heading 2", "Bold", "Italic", "Outdent", "Indent", "Handwriting"]
PICTURE = "![Cable pushdown](pushdown.png)"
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
raise SystemExit(DRIVE.play("typing on a phone lands in the note in front, and a finger only scrolls what it only passes"))
