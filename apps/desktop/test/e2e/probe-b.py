from typing import Any

from editor_kit import Note
from harness import Drive
from kit import DESK, Model

DRIVE = Drive(__file__)
LATE = "requestIdleCallback = (go, how) => (how?.timeout ? go() : 0)"
SHEETS = {
    "search": (["Control+Shift+P"], ".palette input"),
    "quick": (["Control", "Control"], ".quick textarea"),
    "task": (["Control+Alt+Space"], "[aria-modal=true] .field"),
}
TEXT = "First line.\n\nMiddle line§ here.\n\nLast line."
BACK = "First line.\n\nMiddle §line§ here.\n\nLast line."
WATCH = """
() => {
  if (window.told) { window.told.length = 0; return }
  window.told = []
  const name = (one) => !one ? 'none' : one === document.body ? 'body' : `${one.tagName?.toLowerCase()}.${String(one.className).split(' ').slice(0, 1).join('.')}`
  const where = () => { const at = getSelection(); return at.anchorNode ? `${name(at.anchorNode.nodeType === 3 ? at.anchorNode.parentElement : at.anchorNode)}:${at.anchorOffset}` : 'nothing' }
  for (const kind of ['keydown', 'beforeinput', 'focusin', 'focusout'])
    document.addEventListener(kind, (event) => window.told.push(`${performance.now().toFixed(1)} ${kind}${event.key ? ' ' + event.key : ''} ${name(event.target)} sel ${where()}`), true)
}
"""


def sent(hand: Any, letter: str) -> None:
    for kind in ("keyDown", "keyUp"):
        hand.send("Input.dispatchKeyEvent", {"type": kind, "key": "Escape", "code": "Escape", "windowsVirtualKeyCode": 27})
    hand.send("Input.dispatchKeyEvent", {"type": "keyDown", "key": letter, "code": f"Key{letter}", "text": letter, "windowsVirtualKeyCode": ord(letter)})
    hand.send("Input.dispatchKeyEvent", {"type": "keyUp", "key": letter, "code": f"Key{letter}", "windowsVirtualKeyCode": ord(letter)})


@DRIVE.part(bare=True)
def loaded(browser: Any) -> None:
    page = DRIVE.page(browser, **DESK)
    DRIVE.open(page)
    Model(DRIVE).ready(page)
    note = Note(DRIVE, page, TEXT)
    hand = page.context.new_cdp_session(page)
    for name, (keys, field) in SHEETS.items():
        for wait in (0, 5, 10, 50):
            kept, lost = 0, []
            for _ in range(10):
                note.write(TEXT)
                page.evaluate(WATCH)
                for key in keys:
                    page.keyboard.press(key)
                page.locator(field).first.wait_for()
                page.wait_for_timeout(60)
                if wait:
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(wait)
                    page.keyboard.type("N")
                else:
                    sent(hand, "N")
                page.wait_for_timeout(250)
                now = note.read()
                if "Middle lineN here." in now:
                    kept += 1
                else:
                    lost = [now, *page.evaluate("() => window.told.slice(-9)")]
            DRIVE.say(f"P loaded {name} {wait} ms: kept {kept} of 10")
            for one in lost:
                DRIVE.say(f"P      {one!r}")
    page.close()


@DRIVE.part(bare=True)
def late(browser: Any) -> None:
    for name, (keys, _) in SHEETS.items():
        for count in range(3):
            page = DRIVE.page(browser, **DESK)
            page.add_init_script(LATE)
            DRIVE.open(page)
            Model(DRIVE).ready(page)
            note = Note(DRIVE, page, TEXT)
            held: list[Any] = []
            page.route("**/*.js", held.append)
            hand = page.context.new_cdp_session(page)
            for key in keys:
                page.keyboard.press(key)
            sent(hand, "N")
            page.wait_for_timeout(250)
            DRIVE.say(f"P late {name} {count} held {len(held)}: {'kept' if 'Middle lineN here.' in note.read() else 'LOST ' + repr(note.read())}")
            page.close()


@DRIVE.part(**DESK)
def others(page: Any) -> None:
    note = Note(DRIVE, page, TEXT)
    hand = page.context.new_cdp_session(page)
    note.write(BACK)
    page.evaluate("() => { const view = window.orden, { from, to } = view.state.selection.main; view.dispatch({ selection: { anchor: to, head: from } }) }")
    page.keyboard.press("Control+Shift+P")
    page.locator(".palette input").first.wait_for()
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    DRIVE.say(f"P backward: {page.evaluate('() => { const { anchor, head } = window.orden.state.selection.main; return [anchor, head] }')}")
    page.locator(".cm-line", has_text="First line").first.click()
    page.evaluate("() => document.activeElement.blur()")
    page.locator(".cm-line", has_text="Last line").first.click(position={"x": 30, "y": 8})
    page.wait_for_timeout(200)
    DRIVE.say(f"P click while away: {note.read(True)!r}")
    note.write("| a | b |\n| --- | --- |\n| one | two |\n\nend§")
    page.locator("td", has_text="two").first.click()
    page.keyboard.press("End")
    page.keyboard.press("Control+Shift+P")
    page.locator(".palette input").first.wait_for()
    page.wait_for_timeout(60)
    sent(hand, "N")
    page.wait_for_timeout(300)
    DRIVE.say(f"P in a cell: {note.read()!r}")


raise SystemExit(DRIVE.play("the first letter after Escape"))
