import json
from typing import Any

from editor_kit import Note
from harness import Drive
from kit import DESK, Model

DRIVE = Drive(__file__)
LATE = "requestIdleCallback = (go, how) => (how?.timeout ? go() : 0)"
WATCH = """
() => {
  window.told = []
  const name = (one) => !one ? 'none' : one === document.body ? 'body' : `${one.tagName?.toLowerCase()}.${String(one.className).split(' ').slice(0, 1).join('.')}`
  const where = () => { const at = getSelection(); return at.anchorNode ? `${name(at.anchorNode.nodeType === 3 ? at.anchorNode.parentElement : at.anchorNode)}:${(at.anchorNode.textContent ?? '').slice(0, 12)}:${at.anchorOffset}` : 'nothing' }
  for (const kind of ['keydown', 'beforeinput', 'input', 'focusin', 'focusout'])
    document.addEventListener(kind, (event) => window.told.push(`${kind}${event.key ? ' ' + event.key : ''}${event.data ? ' ' + event.data : ''} ${name(event.target)} sel ${where()}${event.defaultPrevented ? ' stopped' : ''}`), true)
}
"""


@DRIVE.part(bare=True)
def after_escape(browser: Any) -> None:
    for asks, wait in (("Control+Shift+P", 0), ("Control+Shift+P", 400), ("Control Control", 0), ("Control Control", 400), ("", 0)):
        page = DRIVE.page(browser, **DESK)
        page.add_init_script(LATE)
        DRIVE.open(page)
        Model(DRIVE).ready(page)
        note = Note(DRIVE, page, "First line.\n\nMiddle line§ here.\n\nLast line.")
        page.evaluate(WATCH)
        late: list[Any] = []
        page.route("**/*.js", late.append)
        for key in asks.split(" ") if asks else []:
            page.keyboard.press(key)
        if asks:
            page.keyboard.press("Escape")
        if wait:
            page.wait_for_timeout(wait)
        page.keyboard.type("N")
        page.wait_for_timeout(500)
        DRIVE.say(f"P {asks} {wait} held {len(late)}: {note.read(True)!r}")
        for one in page.evaluate("() => window.told"):
            DRIVE.say(f"P      {one}")
        while late:
            late.pop().continue_()
        page.unroute("**/*.js")
        page.close()


raise SystemExit(DRIVE.play("the first letter after Escape"))
