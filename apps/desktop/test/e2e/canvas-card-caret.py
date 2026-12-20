import json
from playwright.sync_api import Browser
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
WORDS = "**Migrationen** and the plan for them"
BOARD = {"nodes": [{"id": "t", "type": "text", "text": WORDS, "x": 0, "y": 0, "width": 320, "height": 80}], "edges": []}
CARET = """() => {
  const box = document.querySelector('.node[data-id="t"] .cm-content')
  if (!box) return null
  const chosen = getSelection()
  let before = null
  if (chosen && chosen.focusNode && box.contains(chosen.focusNode)) {
    const range = document.createRange()
    range.setStart(box, 0)
    range.setEnd(chosen.focusNode, chosen.focusOffset)
    before = range.toString().length
  }
  return { before, text: box.textContent }
}"""
def by_finger(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, has_touch=True)
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    path = f"{root}/Tapped.canvas"
    page.evaluate(
        "async ([path, text]) => { const ws = window.ordenApp.workspace;"
        " await window.ordenApp.tasks().then((t) => t.writeFile(path, text));"
        " await ws.loadTree(); await ws.openEntry(path, { activate: true }) }",
        [path, json.dumps(BOARD)],
    )
    wait_for(page, "!!document.querySelector('.node[data-id=\"t\"]')", "the card")
    box = page.locator('.node[data-id="t"]').first.bounding_box()
    assert box
    middle = box["y"] + box["height"] / 2
    page.touchscreen.tap(box["x"] + box["width"] * 0.2, middle)
    if DRIVE.waited(page, "!!document.querySelector('.node.picked[data-id=\"t\"]')", "[finger] a tap to pick the card", 5):
        if page.evaluate("() => !!document.querySelector('.node[data-id=\"t\"] .cm-content')"):
            wrong("[finger] a tap on a card that was not picked opened it")
        page.touchscreen.tap(box["x"] + box["width"] * 0.8, middle)
        if DRIVE.waited(page, f"!!document.querySelector('{OPEN}')", "[finger] a tap on the picked card to open it", 5):
            say("ok   [finger] a tap picks the card and a tap on the picked card opens it")
            quickly(page, box)
    page.close()
OPEN = '.node[data-id="t"] .cm-content'
def quickly(page, box: dict) -> None:
    was = page.evaluate(f"() => document.querySelector('{OPEN}').textContent")
    page.touchscreen.tap(box["x"] + box["width"] / 2, box["y"] + box["height"] + 160)
    if not DRIVE.waited(page, f"!document.querySelector('{OPEN}') && !document.querySelector('.node.picked[data-id=\"t\"]')", "[finger] a tap away to let the card go", 5):
        return
    page.evaluate("() => { window.__presses = 0; addEventListener('mousedown', () => window.__presses++, true) }")
    word = page.evaluate(
        "() => { const walk = document.createTreeWalker(document.querySelector('.node[data-id=\"t\"]'), NodeFilter.SHOW_TEXT);"
        " let text = walk.nextNode(); while (text && text.textContent.trim().length < 2) text = walk.nextNode(); const range = document.createRange(); const at = text.textContent.search(/\\S/) + 1; range.setStart(text, at); range.setEnd(text, at + 1);"
        " const b = range.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] }"
    )
    page.touchscreen.tap(*word)
    page.touchscreen.tap(*word)
    if not DRIVE.waited(page, f"!!document.querySelector('{OPEN}') && window.__presses >= 2", "[finger] two quick taps to open the card, and the mouse presses they bring", 5):
        return
    page.keyboard.type("!", delay=20)
    if not DRIVE.waited(page, f"document.querySelector('{OPEN}').textContent.includes('!')", "[finger] the key to land", 5):
        return
    now = page.evaluate(f"() => document.querySelector('{OPEN}').textContent")
    say(f"[finger] two quick taps and a key: {now!r}, was {was!r}")
    if now.replace("!", "", 1).replace("**", "") != was.replace("**", ""):
        wrong(f"[finger] two quick taps on a card and a key wrote over its words: {now!r}, was {was!r}")
def drive(browser: Browser) -> None:
    by_finger(browser)
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820})
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    path = f"{root}/Caret.canvas"
    page.evaluate(
        "async ([path, text]) => { const ws = window.ordenApp.workspace;"
        " await window.ordenApp.tasks().then((t) => t.writeFile(path, text));"
        " await ws.loadTree(); await ws.openEntry(path, { activate: true }) }",
        [path, json.dumps(BOARD)],
    )
    wait_for(page, "!!document.querySelector('.node[data-id=\"t\"]')", "the card")
    page.evaluate("() => { const tab = window.ordenApp.workspace.active; tab.camera = { x: 160, y: 40, scale: 1.5 } }")
    page.wait_for_timeout(600)
    card = page.locator('.node[data-id="t"]').first
    box = card.bounding_box()
    assert box
    card.click(position={"x": box["width"] - 12, "y": 12})
    page.wait_for_timeout(200)
    page.keyboard.press("Enter")
    wait_for(page, "!!document.querySelector('.node[data-id=\"t\"] .cm-content')", "the card to open by Enter")
    page.wait_for_timeout(300)
    seen = page.evaluate(CARET)
    say(f"[enter] {seen}")
    if not seen or "**" in seen["text"]:
        wrong(f"[enter] opening the card shows the bold marks of its first word: {seen}")
    else:
        say("ok   [enter] the card opens with its bold start shown bold, not as marks")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    word = page.locator('.node[data-id="t"] strong').first
    bold = word.bounding_box()
    tail = page.locator('.node[data-id="t"] .orden-rendered').first.bounding_box()
    assert bold and tail
    page.mouse.dblclick(bold["x"] + bold["width"] + 60, bold["y"] + bold["height"] / 2)
    wait_for(page, "!!document.querySelector('.node[data-id=\"t\"] .cm-content')", "the card to open by a double click")
    page.wait_for_timeout(300)
    seen = page.evaluate(CARET)
    say(f"[double click] {seen}")
    if not seen or "**" in seen["text"]:
        wrong(f"[double click] a double click after the bold word shows its marks: {seen}")
    elif seen["before"] is None or not (len("Migrationen") < seen["before"] < len(WORDS) - 4):
        wrong(f"[double click] the caret is not where the card was clicked: {seen}")
    else:
        say("ok   [double click] the caret lands where the card was clicked")
    page.close()
raise SystemExit(DRIVE.run(drive, "a canvas card opens with the caret at its end, or where it was double clicked"))
