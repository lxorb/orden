import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for, shot = DRIVE.say, DRIVE.wrong, DRIVE.wait_for, DRIVE.shot
BOARD = {
    "nodes": [{"id": "t", "type": "text", "text": "plain words here", "x": 0, "y": 0, "width": 320, "height": 90}],
    "edges": [],
}
SELECT_WORD = """(word) => {
  const content = document.activeElement?.closest('.cm-editor')?.querySelector('.cm-content') ?? document.querySelector('.cm-content')
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT)
  let node
  while ((node = walker.nextNode())) {
    const at = node.textContent.indexOf(word)
    if (at < 0) continue
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + word.length)
    const chosen = getSelection()
    chosen.removeAllRanges()
    chosen.addRange(range)
    return true
  }
  return false
}"""


def write(page: Page, path: str, text: str) -> None:
    page.evaluate(
        "async ([path, text]) => { const ws = window.ordenApp.workspace;"
        " await window.ordenApp.tasks().then((t) => t.writeFile(path, text));"
        " await ws.loadTree(); await ws.openEntry(path, { activate: true }) }",
        [path, text],
    )


def menu_rows(page: Page) -> list[str]:
    return page.locator('[role="menu"] [role="menuitem"] .orden-row-label').all_inner_texts()


def note(page: Page, root: str) -> None:
    write(page, f"{root}/Marked.md", "Some plain words here.\n")
    wait_for(page, "!!document.querySelector('.cm-content')", "the note")
    page.locator(".cm-content").first.click()
    page.evaluate(SELECT_WORD, "plain")
    page.wait_for_timeout(400)
    bar = page.locator('.orden-bar-at[role="toolbar"]')
    if not bar.count():
        wrong("[note] no format bar over the selection")
        return
    button = bar.locator('button[aria-label="Highlight"]')
    if not button.count() or not button.locator("svg").count():
        wrong("[note] the bar's Highlight is not drawn as an icon")
    else:
        say("ok   [note] the bar shows Highlight as the marker icon")
    shot(page, "note-bar")
    page.evaluate(SELECT_WORD, "plain")
    box = page.evaluate(
        "() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }"
    )
    page.mouse.click(box["x"], box["y"], button="right")
    page.wait_for_timeout(400)
    rows = menu_rows(page)
    if "Highlight" not in rows or "Strikethrough" not in rows:
        wrong(f"[note] the right-click menu lacks Highlight or Strikethrough: {rows}")
        return
    say("ok   [note] the right-click menu offers Highlight and Strikethrough")
    page.locator('[role="menuitem"]', has_text="Highlight").first.hover()
    page.wait_for_timeout(500)
    shot(page, "note-colours")
    red = page.locator('[role="menu"] [role="menuitem"]').filter(has=page.get_by_text("Red", exact=True))
    if not red.count():
        wrong(f"[note] the Highlight row shows no colours: {menu_rows(page)}")
        return
    red.first.click()
    page.wait_for_timeout(400)
    text = page.evaluate("() => document.querySelector('.cm-content').textContent")
    marked = page.locator('.cm-content span.orden-highlight.tone-1').count()
    if not marked:
        wrong(f"[note] picking Red did not highlight the word in red: {text!r}")
    else:
        say("ok   [note] picking Red highlights the selected word in red")


def card(page: Page, root: str) -> None:
    path = f"{root}/Styled.canvas"
    write(page, path, json.dumps(BOARD))
    wait_for(page, "!!document.querySelector('.node[data-id=\"t\"]')", "the card")
    page.wait_for_timeout(500)
    node = page.locator('.node[data-id="t"]').first
    node.dblclick()
    wait_for(page, "!!document.querySelector('.node[data-id=\"t\"] .cm-content')", "the card editor")
    page.wait_for_timeout(300)
    page.evaluate(SELECT_WORD, "words")
    page.wait_for_timeout(400)
    bar = page.locator('.orden-bar-at[role="toolbar"]')
    if not bar.count():
        wrong("[card] no format bar over a selection in a card")
    else:
        say("ok   [card] the format bar comes up over a card's selection")
        shot(page, "card-bar")
        bar.locator('button[aria-label="Highlight"]').first.click()
        page.wait_for_timeout(300)
        inside = page.evaluate("() => document.querySelector('.node[data-id=\"t\"] .cm-content').textContent")
        if "==" not in inside and not page.locator('.node[data-id="t"] .cm-content mark, .node[data-id="t"] [class*="highlight"]').count():
            wrong(f"[card] the bar's Highlight did nothing in the card: {inside!r}")
        else:
            say(f"ok   [card] the bar highlights in the card: {inside!r}")
    page.evaluate(SELECT_WORD, "plain")
    spot = page.evaluate(
        "() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }"
    )
    page.mouse.click(spot["x"], spot["y"], button="right")
    page.wait_for_timeout(500)
    rows = menu_rows(page)
    if "Highlight" not in rows:
        wrong(f"[card] right-click in a card is not the text menu: {rows}")
    else:
        say("ok   [card] right-click in a card shows the text menu with Highlight")
    shot(page, "card-menu")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    node.click()
    page.wait_for_timeout(400)
    text_button = page.locator('button[aria-label="Text style"]')
    if not text_button.count():
        wrong("[card] no Text style button on the selection bar")
        return
    text_button.first.click()
    page.wait_for_timeout(300)
    shot(page, "card-styles")
    page.locator('[aria-label="Text size"] button', has_text="L").filter(has_not_text="XL").first.click()
    page.wait_for_timeout(200)
    page.locator('button[aria-label="Centre"]').first.click()
    page.wait_for_timeout(1200)
    look = page.evaluate(
        "() => { const card = document.querySelector('.node[data-id=\"t\"] .card');"
        " const style = card && getComputedStyle(card); return style && [style.fontSize, style.textAlign] }"
    )
    say(f"[card] looks {look}")
    if look != ["24px", "center"]:
        wrong(f"[card] size L and centre did not show: {look}")
    else:
        say("ok   [card] L and centre show on the card")
    shot(page, "card-styled")
    page.wait_for_timeout(1500)
    written = page.evaluate(
        "() => { const note = window.ordenApp.workspace.active.note;"
        " return typeof note.text === 'string' ? note.text : String(note.live?.text ?? note.live?.getText?.() ?? '') }"
    )
    say(f"[card] written: {written[:400]!r}")
    held = json.loads(written).get("orden", {})
    if held.get("sizes", {}).get("t") != 24 or held.get("align", {}).get("t") != "center":
        wrong(f"[card] the file does not keep size and alignment: {held}")
    else:
        say(f"ok   [card] the file keeps them: sizes {held['sizes']} align {held['align']}")


def left_open(page: Page, root: str) -> None:
    node = page.locator('.node[data-id="t"]').first
    node.dblclick()
    wait_for(page, "!!document.querySelector('.node[data-id=\"t\"] .cm-content')", "the card editor again")
    page.wait_for_timeout(300)
    before = page.evaluate("() => document.querySelector('.node[data-id=\"t\"] .cm-content').textContent")
    page.evaluate("async (path) => window.ordenApp.workspace.openEntry(path, { activate: true })", f"{root}/Marked.md")
    wait_for(page, "!!document.querySelector('.cm-content')", "the note again")
    page.wait_for_timeout(500)
    note = page.locator('.cm-content:visible').first
    note.click()
    page.evaluate(SELECT_WORD, "words")
    page.wait_for_timeout(400)
    page.locator('.orden-bar-at[role="toolbar"] button[aria-label="Bold"]').first.click()
    page.wait_for_timeout(400)
    after = page.evaluate("() => document.querySelector('.node[data-id=\"t\"] .cm-content')?.textContent ?? null")
    bolded = page.locator('.cm-content:visible').first.inner_text()
    say(f"[left open] card {before!r} -> {after!r}, note {bolded!r}")
    if after not in (None, before):
        wrong("[left open] Bold in the note changed a card left open in a hidden tab")
    elif "**words**" not in page.evaluate("() => window.ordenApp.workspace.active.note.text ?? ''") and not page.locator('.cm-content:visible strong, .cm-content:visible .cm-strong, .cm-content:visible [class*="strong"]').count():
        wrong("[left open] Bold did not reach the note")
    else:
        say("ok   [left open] the bar formats the note, not the card left open")


def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820})
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    note(page, root)
    page.keyboard.press("Escape")
    card(page, root)
    left_open(page, root)
    page.close()


raise SystemExit(DRIVE.run(drive, "highlight is easy to find, in notes and in canvas cards, and cards take a size and alignment"))
