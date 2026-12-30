from __future__ import annotations
import re
from typing import Any
import kit
from ai_kit import ask, panel
from harness import Drive

DRIVE = Drive(__file__)
MODEL = kit.Model(DRIVE)
HERONS = "# Herons\n\nA heron stands still in the shallows.\n\n```ai\nSummarise @note\n```\n\nAfter the block.\n"
PLAN = "# Plan\n\nThe first line.\n\nThe heron line we ask about.\n\nThe last line.\n"
TEXT = "window.ordenApp.workspace.active.note.text"
RUN = ".orden-fence-run"
CARD = "[data-scratchpad-card] .cm-content"
def text(page: Any) -> str:
    return str(page.evaluate(TEXT))
def holds(page: Any, words: str, what: str) -> None:
    DRIVE.wait_for(page, f"{TEXT}.includes({words!r})", what)
def answers(page: Any) -> list[str]:
    return re.findall(r"<!--orden:ai-->\n(.*?)\n<!--/orden:ai-->", text(page), re.S)
def told(*words: str) -> None:
    MODEL.words = list(words)
    MODEL.pause = 0
    MODEL.seen.clear()
@DRIVE.part(**kit.DESK)
def block(page: Any) -> None:
    DRIVE.seed(page, HERONS)
    DRIVE.open_note(page, "Herons")
    page.locator(RUN).click()
    page.get_by_text("Add an AI provider in Settings first.").first.wait_for()
    MODEL.ready(page)
    told("Herons ", "stand ", "still.")
    page.locator(RUN).click()
    holds(page, "Herons stand still.\n<!--/orden:ai-->", "the answer under its block")
    DRIVE.check("answered by fake-small" in answers(page)[0], f"the answer does not say who gave it: {answers(page)}")
    DRIVE.check("in the shallows" in MODEL.heard(), "the prompt said @note and the note was not sent")
    told("Quite ", "different.")
    page.locator(RUN).click()
    holds(page, "Quite different.\n<!--/orden:ai-->", "the second answer")
    DRIVE.check(len(answers(page)) == 1 and "Herons stand" not in text(page), f"the first answer stayed: {text(page)!r}")
    told("One. ", "Two. ", "Three. ", "Four. ", "Five. ", "Six.")
    MODEL.pause = 0.5
    page.locator(RUN).click()
    holds(page, "One.", "the first words")
    page.locator(RUN).click()
    page.locator(f'{RUN}[title="Stop"]').wait_for(state="detached")
    DRIVE.check("One." in answers(page)[0] and "Six." not in text(page), f"a stop did not keep what had come: {text(page)!r}")
    DRIVE.check(text(page).endswith("After the block.\n"), f"the answer ate the words under it: {text(page)!r}")
    told()
    before = text(page)
    MODEL.refuse = "this key cannot use that model"
    page.locator(RUN).click()
    page.get_by_text(MODEL.refuse).first.wait_for()
    MODEL.refuse = ""
    DRIVE.check(text(page).count("orden:ai") == before.count("orden:ai"), f"a refusal broke the note: {text(page)!r}")
@DRIVE.part(**kit.DESK)
def rewrite(page: Any) -> None:
    DRIVE.seed(page, HERONS)
    MODEL.ready(page)
    DRIVE.open_note(page, "Herons")
    before = text(page)
    line = page.locator(".cm-line", has_text="A heron stands")
    for answer, button in (("Something else.", "Discard"), ("A heron waits.", "Replace")):
        told(answer)
        line.click()
        page.keyboard.press("Home")
        page.keyboard.press("Shift+End")
        line.click(button="right", position={"x": 60, "y": 8})
        page.locator(".menu [role=menuitem]", has_text="Rewrite").click()
        page.locator(".verbs button").first.click()
        page.locator(".diff .change.added", has_text=answer).wait_for()
        DRIVE.check("in the shallows" in MODEL.heard() and "After the block" not in MODEL.heard(), "more than the selection was sent")
        DRIVE.check(text(page) == before, "the rewrite was written before it was taken")
        page.locator(".answers .orden-button", has_text=button).click()
        page.locator(".answers").wait_for(state="detached")
        if button == "Discard":
            DRIVE.check(text(page) == before, f"a discarded rewrite changed the note: {text(page)!r}")
    holds(page, "A heron waits.", "the rewrite taken")
    DRIVE.check(text(page) == before.replace("A heron stands still in the shallows.", "A heron waits."), f"more changed: {text(page)!r}")
@DRIVE.part(**kit.DESK)
def accounts(page: Any) -> None:
    def add(maker: str, *values: str) -> None:
        page.locator("[data-add-account]").click()
        page.locator(f"[data-maker={maker}]").click()
        form = page.locator('[data-step="connect"]')
        form.wait_for()
        for at, value in enumerate(values):
            form.locator("input").nth(at).fill(value)
        form.locator('button[type="submit"]').click()
        form.wait_for(state="detached")
    page.evaluate("() => window.ordenApp.settings.show('ai')")
    page.locator("[data-add-account]").wait_for()
    add("anthropic", "sk-ant-secret")
    page.locator(".orden-box[data-account]", has_text="Set").wait_for()
    DRIVE.check("sk-ant-secret" not in page.content(), "the key is on the screen after it was given")
    add("compatible", "Fake", MODEL.origin)
    page.locator(".orden-box[data-account]").nth(1).get_by_role("button", name="Make default").click()
    page.locator(".orden-box[data-account]").nth(1).get_by_text("Default", exact=True).wait_for()
    DRIVE.check(page.locator("[data-account]").get_by_text("Default", exact=True).count() == 1, "two accounts are the default")
    page.reload()
    DRIVE.ready(page)
    told("Herons ", "wait.")
    panel(page)
    ask(page, "What does a heron do?", "Herons wait.")
@DRIVE.part(**kit.DESK)
def quick(page: Any) -> None:
    def asks(question: str, answer: str) -> None:
        told(answer)
        page.keyboard.type(question)
        page.keyboard.press("Enter")
        page.locator(".quick .talk", has_text=answer).wait_for()
        page.locator('.quick button[aria-label="Add to note"]').wait_for()
    def opens() -> None:
        page.keyboard.press("Control")
        page.keyboard.press("Control")
        page.locator(".quick textarea").wait_for()
        DRIVE.wait_for(page, "document.activeElement?.closest('.quick')", "the keyboard in the question")
    DRIVE.seed(page, PLAN)
    MODEL.ready(page)
    DRIVE.open_note(page, "Plan")
    page.locator(".cm-line", has_text="The heron line").click()
    page.keyboard.press("Home")
    page.keyboard.press("Shift+End")
    opens()
    page.locator(".quick .chip", has_text="The heron line").wait_for()
    asks("What is this?", "A heron waits.")
    DRIVE.check("The heron line" in MODEL.heard(), "the question did not carry the selection")
    asks("And then?", "Then it strikes.")
    DRIVE.check("What is this?" in MODEL.heard() and "A heron waits." in MODEL.heard(), "the follow-up forgot the first question")
    page.locator('.quick button[aria-label="Add to note"]').click()
    holds(page, "The heron line we ask about.\n\nThen it strikes.\n\nThe last line.", "the answer under the line it was asked of")
    page.locator(".quick").wait_for(state="detached")
    page.locator(".cm-line", has_text="The first line").click()
    opens()
    page.locator('.quick .chip button[aria-label="Remove"]').click()
    asks("Hello?", "Plain.")
    DRIVE.check("The first line" not in MODEL.heard(), "a note taken off the question was sent")
    page.keyboard.press("Escape")
    page.locator(".quick").wait_for(state="detached")
@DRIVE.part(**kit.DESK)
def scratchpad(page: Any) -> None:
    DRIVE.seed(page, PLAN)
    DRIVE.open_note(page, "Plan")
    page.locator(".cm-content").first.click()
    page.keyboard.press("Control+Shift+X")
    page.locator(CARD).wait_for()
    page.keyboard.type("call Anna about the heron count")
    page.locator(CARD, has_text="heron count").wait_for()
    DRIVE.wait_for(page, "async () => (await window.ordenApp.workspace.noteText('/.orden/Scratchpad.md'))?.includes('heron count')", "it kept")
    page.reload()
    DRIVE.ready(page)
    page.locator(CARD, has_text="heron count").wait_for()
    page.keyboard.press("Control+Shift+F")
    page.locator(".find input").fill("heron count")
    page.locator("[data-panel=search]", has_text="Scratchpad").wait_for()
raise SystemExit(DRIVE.play("AI in a note, its accounts, the quick question and the scratchpad"))
