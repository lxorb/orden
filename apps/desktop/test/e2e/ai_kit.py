from __future__ import annotations
from typing import Any

FIELD = ".ask .composer textarea"
STOP = '.ask .go[aria-label="Stop"]'
def panel(page: Any) -> None:
    page.evaluate("() => window.orden?.focus()")
    page.keyboard.press("Control+Shift+A")
    page.wait_for_selector(FIELD)
def send(page: Any, words: str, key: str = "Enter") -> None:
    page.locator(FIELD).click()
    page.keyboard.type(words)
    page.keyboard.press(key)
def says(page: Any, *words: str) -> None:
    for one in words:
        page.locator(".ask .room .talk", has_text=one).first.wait_for()
def idle(page: Any) -> None:
    page.locator(STOP).wait_for(state="detached")
def ask(page: Any, question: str, answer: str) -> None:
    send(page, question)
    says(page, question, answer)
    idle(page)
