from __future__ import annotations
import base64
import json
import re
from collections.abc import Callable, Iterable
from typing import Any
from harness import Drive

WRITE = """
(marked) => {
  const view = window.orden
  const parts = marked.split('§')
  const from = parts[0].length
  const to = parts.length > 2 ? from + parts[1].length : from
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: parts.join('') },
    ...(parts.length > 1 ? { selection: { anchor: from, head: to }, scrollIntoView: true } : {}),
  })
  view.focus()
}
"""
READ = """
(marks) => {
  const view = window.orden
  const text = view.state.doc.toString()
  const { from, to } = view.state.selection.main
  if (!marks) return text.trimEnd()
  const picked = from === to ? '' : text.slice(from, to) + '§'
  return (text.slice(0, from) + '§' + picked + text.slice(to)).trimEnd()
}
"""
SPOT = """
([words, end]) => {
  const view = window.orden
  const at = view.state.doc.toString().indexOf(words) + (end ? words.length : 0)
  const box = view.coordsAtPos(at, end ? -1 : 1)
  return box && [end ? box.right + 1 : box.left + 1, (box.top + box.bottom) / 2]
}
"""
PASTE = """
([text, html, files]) => {
  const data = new DataTransfer()
  if (text) data.setData('text/plain', text)
  if (html) data.setData('text/html', html)
  for (const [name, type, body] of files)
    data.items.add(new File([Uint8Array.from(atob(body), (one) => one.charCodeAt(0))], name, { type }))
  document.activeElement.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
  )
}
"""
CLIPBOARD = {"permissions": ["clipboard-read", "clipboard-write"]}
class Note:
    def __init__(self, drive: Drive, page: Any, text: str = "") -> None:
        self.drive = drive
        self.page = page
        drive.seed(page, "# Page\n\nwords\n")
        drive.open_note(page, "Page")
        if text:
            self.write(text)
    def write(self, marked: str) -> None:
        self.page.evaluate(WRITE, marked)
        self.drive.settled(self.page)
    def read(self, marks: bool = False) -> str:
        return str(self.page.evaluate(READ, marks))
    def reads(self, wanted: str, what: str, patience: float = 5) -> bool:
        marks = "§" in wanted
        script = f"() => ({READ})({json.dumps(marks)}) === {json.dumps(wanted.rstrip())}"
        try:
            self.page.wait_for_function(script, timeout=patience * 1000, polling=50)
            return True
        except Exception as error:
            if "Timeout" not in str(error):
                raise
        self.drive.wrong(f"{what}: {self.read(marks)!r}, not {wanted.rstrip()!r}")
        return False
    def holds(self, part: str, what: str) -> bool:
        words = f"window.orden.state.doc.toString().includes({json.dumps(part)})"
        came = self.drive.waited(self.page, words, f"{what}: {part!r}", 5)
        if not came:
            self.drive.say(f"the note is {self.read()!r}")
        return came
    def case(self, what: str, before: str, act: str | Callable[[], object], after: str) -> bool:
        self.write(before)
        self.keys(act) if isinstance(act, str) else act()
        return self.reads(after, what)
    def cases(self, rows: Iterable[tuple[str, str, str, str]]) -> None:
        for row in rows:
            self.case(*row)
    def keys(self, names: str) -> None:
        for one in names.split():
            self.page.keyboard.press(one)
    def type(self, words: str) -> None:
        self.page.keyboard.type(words)
    def row(self, label: str) -> None:
        self.page.keyboard.press("Control+Shift+P")
        self.page.wait_for_selector(".palette input")
        self.page.keyboard.type(label)
        self.page.locator(".palette [role=option]", has_text=label).first.click()
        self.page.wait_for_selector(".palette input", state="detached")
    def menu(self, label: str) -> None:
        shown = re.compile(rf"^\s*{re.escape(label)}")
        self.page.locator("[role=menu] [role=menuitem]", has_text=shown).first.click()
    def paste(self, text: str = "", html: str = "", files: Iterable[tuple[str, str, bytes]] = ()) -> None:
        held = [[name, kind, base64.b64encode(body).decode()] for name, kind, body in files]
        self.page.evaluate(PASTE, [text, html, held])
    def spot(self, words: str, end: bool = False) -> tuple[float, float]:
        x, y = self.page.evaluate(SPOT, [words, end])
        return x, y
    def right_click(self, words: str) -> None:
        x, y = self.spot(words)
        self.page.mouse.click(x + 4, y, button="right")
        self.page.wait_for_selector("[role=menu] [role=menuitem]")
    def drag(self, start: tuple[float, float], stop: tuple[float, float]) -> None:
        self.page.mouse.move(*start)
        self.page.mouse.down()
        self.page.mouse.move(*stop, steps=12)
        self.page.mouse.up()
    def copied(self) -> str:
        return str(self.page.evaluate("() => navigator.clipboard.readText()"))
