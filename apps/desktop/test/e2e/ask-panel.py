import kit
from harness import Drive

DRIVE = Drive(__file__)
MODEL = kit.Model(DRIVE)
check, wait_for = DRIVE.check, DRIVE.wait_for
HERONS = "# Herons\n\nA heron stands still in the shallows for a long time.\n"
HOVERING = "# Hovering\n\n" + "".join(f"Filler line {at}.\n\n" for at in range(6)) + "A kestrel hovers facing the wind over the verge.\n"
ARCHIVED = "# Old kestrels\n\nThe secret kestrel roost is behind the mill.\n"
FIELD = ".ask textarea"
WS = "window.ordenApp.workspace"
PANEL = "document.activeElement?.closest('[data-panel]')?.dataset.panel"
REGION = "document.activeElement?.closest('[data-region]')?.dataset.region"
RIGHT = "window.ordenApp.workspace.rightPanel"
TWICE = """(reached) => new Promise((done) => {
  const keys = { key: 'O', code: 'KeyO', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }
  const press = () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', keys))
  const again = () => { press(); done() }
  if (reached) addEventListener('focusin', () => queueMicrotask(again), { once: true })
  press()
  if (!reached) again()
})"""


def ready(page) -> None:
    DRIVE.seed(page, HERONS, HOVERING, ARCHIVED)
    page.evaluate(
        """async () => {
          const ws = window.ordenApp.workspace
          const { root } = ws.activeSpace
          const old = ws.notes.find((one) => one.name.startsWith('Old kestrels'))
          await ws.archive.change(root, [old.path.slice(root.length + 1)], [])
        }"""
    )
    DRIVE.open_note(page, "Herons")
    page.evaluate("() => window.orden.focus()")


@DRIVE.part(**kit.DESK)
def keys(page) -> None:
    ready(page)
    check(not page.evaluate(RIGHT), "the right side starts open")
    page.keyboard.press("Control+Alt+b")
    DRIVE.waited(page, f"{RIGHT} === 'outline'", "Ctrl+Alt+B opening the right side", 5)
    page.keyboard.press("Control+Alt+b")
    DRIVE.waited(page, f"!{RIGHT}", "Ctrl+Alt+B shutting it", 5)
    page.keyboard.press("Control+Shift+O")
    DRIVE.waited(page, f"{PANEL} === 'outline'", "Ctrl+Shift+O reaching the outline", 5)
    page.keyboard.press("Control+Shift+O")
    DRIVE.waited(page, f"{REGION} === 'editor'", "Ctrl+Shift+O going back to the note", 5)
    for reached in (False, True):
        page.evaluate(TWICE, reached)
        DRIVE.settled(page)
        check(page.evaluate(REGION) == "editor", f"Ctrl+Shift+O twice at once ends outside the note, the outline reached between: {reached}")
    page.evaluate("() => { const { ai } = window.ordenApp; for (const one of [...ai.providers]) ai.remove(one.id) }")
    page.keyboard.press("Control+Shift+A")
    empty = page.locator(".ask .empty-text")
    empty.wait_for()
    check("Settings" in empty.inner_text() and not page.locator(FIELD).count(), f"with no provider the panel says {empty.inner_text()!r}")
    page.locator(".ask .empty-text button").click()
    wait_for(page, "window.ordenApp.settings.open && window.ordenApp.settings.section === 'ai'", "the way to Settings > AI")


@DRIVE.part(**kit.DESK)
def cited(page) -> None:
    ready(page)
    MODEL.ready(page)
    MODEL.words = ["It ", "faces ", "the ", "wind ", "[2]", "."]
    page.keyboard.press("Control+Shift+A")
    wait_for(page, f"document.activeElement?.matches('{FIELD}')", "the keyboard in the field")
    page.keyboard.type("Which way does a kestrel face?")
    page.keyboard.press("Enter")
    cite = page.locator('.ask .answer a[href="#cite-2"]')
    cite.wait_for()
    heard = MODEL.heard()
    check("still in the shallows" in heard, "the note in front did not go with the question")
    check("facing the wind" in heard, "the passage that answers was not sent")
    check("Filler line 0." not in heard, "a whole other note was sent, not its passage")
    check("secret kestrel roost" not in heard, "an archived note was sent to the model")
    sources = page.locator(".ask .source").all_inner_texts()
    check([one.strip() for one in sources] == ["Hovering"], f"the sources are {sources}")
    cite.click()
    wait_for(page, "window.ordenApp.workspace.active?.path?.endsWith('/Hovering.md')", "the cited note")
    line = "window.orden.state.doc.lineAt(window.orden.state.selection.main.head).number"
    DRIVE.waited(page, f"{line} > 6", "the caret at the cited passage", 5)
    DRIVE.open_note(page, "Herons")
    page.evaluate("() => { const view = window.orden; view.dispatch({ selection: { anchor: view.state.doc.length } }); view.focus() }")
    page.locator(".ask .answer").first.hover()
    page.locator('.ask .answer button[aria-label="Insert at the caret"]').first.click()
    wait_for(page, "window.orden.state.doc.toString().includes('It faces the wind [[Hovering]].')", "the answer with its citation as a link")
    page.locator("[data-tool='new-chat']").click()
    page.wait_for_selector(".ask .answer", state="detached")


@DRIVE.part(**kit.DESK)
def undo_across_fields(page) -> None:
    ready(page)
    MODEL.ready(page)
    page.keyboard.press("Control+Shift+A")
    page.evaluate("() => window.ordenApp.tasks().then(({ openTodos }) => openTodos())")
    page.locator(FIELD).click()
    page.keyboard.type("a draft")
    page.locator("[data-todos-add]:visible").first.click()
    page.keyboard.type("buy milk")
    page.keyboard.press("Enter")
    DRIVE.waited(page, "document.activeElement.matches('[data-todos-add]') && !document.activeElement.value", "the todo to be added", 5)
    page.locator(FIELD).click()
    draft = f"document.querySelector('{FIELD}').value"
    for key, left in (("Control+z", ""), ("Control+Shift+z", "a draft")):
        for _ in range(8):
            page.keyboard.press(key)
            DRIVE.settled(page)
            if page.evaluate(draft) == left:
                break
        said = page.evaluate(draft)
        check(said == left, f"{key} with another field's edit on top left the draft at {said!r}")
    DRIVE.open_note(page, "Herons")
    page.evaluate(f"() => {WS}.showPanel('tasks')")
    page.locator(".cm-content").first.click()
    page.keyboard.type("grey ")
    text = page.evaluate("() => window.orden.state.doc.toString()")
    todo = page.locator("[data-todos-panel] [data-todos-add]")
    todo.click()
    page.keyboard.type("milk")
    for _ in range(6):
        page.keyboard.press("Control+z")
        DRIVE.settled(page)
    now = page.evaluate("() => window.orden.state.doc.toString()")
    check(now == text and not todo.input_value(), f"six undos in the todo field left {todo.input_value()!r} in it and made the note {now!r}")


@DRIVE.part(**kit.PHONE)
def phone(page) -> None:
    ready(page)
    MODEL.ready(page)
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    tabs = page.locator('aside[data-region="right"] [role="tab"]')
    tabs.first.wait_for()
    names = [one.get_attribute("aria-label") for one in tabs.all()]
    check("Ask" not in names, f"the drawer of a phone offers the AI panel: {names}")
    page.evaluate("() => window.ordenApp.workspace.showPanel('ask')")
    DRIVE.settled(page)
    check(not page.locator(FIELD).count(), "a phone drew the AI panel")


raise SystemExit(DRIVE.play("the right side opens by its keys, and Ask sends what it may, cites and inserts"))
