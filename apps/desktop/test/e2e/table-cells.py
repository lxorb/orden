import io
import tempfile
import wave
import zipfile
from pathlib import Path
from playwright.sync_api import Browser, Locator, Page
from playwright.sync_api import TimeoutError as PlaywrightTimeout
from harness import complete_import, Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
FORMS = [
    "![](https://youtu.be/dQw4w9WgXcQ)",
    "[[Plan]] and [[Plan\\|the plan]]",
    "[w](Plan.md)",
    "![[Plan]]",
    "![[tone.wav]]",
    "#work/now",
    "words[^1]",
    "a %%hidden%% b <!-- gone --> c",
    "<u>under</u> <kbd>Ctrl</kbd> a<br>b",
    "AT&amp;T &copy;",
    "==kept== ~~gone~~ `code` H~2~O $x^2$ :smile:",
    "[web](https://example.com) [ref] HTML",
    '<b onclick="window.hurt = 1">b</b><img src="none.png" onerror="window.hurt = 1">',
    "<script>window.hurt = 1</script>",
]
LINKS, AUDIO, TAG, NOTE, HANDLER = 1, 4, 5, 6, 12
CELLS = "Top\n\n| Drawn | Words |\n| --- | --- |\n" + "".join(f"| {one} | row {at} |\n" for at, one in enumerate(FORMS))
CELLS += "\n[^1]: Said below.\n\n[ref]: https://ref.example\n\n*[HTML]: Markup\n\n[[Plan]]\n"
WRITE = "Top\n\n| Name | Note |\n| --- | --- |\n| a | bold |\n\nEnd words\n"
PASTE = """() => {
  const carried = new DataTransfer()
  carried.items.add(new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' }))
  document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: carried, bubbles: true, cancelable: true }))
}"""
MANY = 600
BIG = "Top\n\n| Link | Tag | More |\n| --- | --- | --- |\n" + "".join(
    f"| [[Plan]] {at} | #tag{at} **b** | [w](https://example.com/{at}) `c` |\n" for at in range(MANY)
) + "\nBelow\n"
def tone() -> bytes:
    held = io.BytesIO()
    with wave.open(held, "wb") as sound:
        sound.setnchannels(1)
        sound.setsampwidth(2)
        sound.setframerate(8000)
        sound.writeframes(b"\0\0" * 80000)
    return held.getvalue()
def vault(into: Path) -> Path:
    path = into / "Notes.zip"
    with zipfile.ZipFile(path, "w") as zip_file:
        zip_file.writestr(".obsidian/app.json", "{}")
        zip_file.writestr("Trip/Cells.md", CELLS)
        zip_file.writestr("Trip/Big.md", BIG)
        zip_file.writestr("Trip/Write.md", WRITE)
        zip_file.writestr("Trip/Plan.md", "# Plan\n\nPlan words.\n")
        zip_file.writestr("Trip/tone.wav", tone())
    return path
DOC = "() => window.ordenApp.workspace.active.doc"
BOXES = """
() => [...document.querySelectorAll('td')].filter((one) => one.getClientRects().length > 0).map((one) => {
  const box = one.getBoundingClientRect()
  return [one.innerText.trim(), Math.round(box.height)]
})
"""
def open_note(page: Page, name: str) -> None:
    DRIVE.open_note(page, name)
    page.wait_for_selector(".cm-content .orden-table-grip", state="attached")
def drawn(page: Page, row: int) -> Locator:
    return page.locator(f".cm-content tr[data-row='{row}'] td").first
def looks_as_read(page: Page) -> None:
    page.wait_for_timeout(1500)
    edited = page.evaluate(BOXES)
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_selector(".reading-table")
    page.wait_for_timeout(1500)
    read = page.evaluate(BOXES)
    for scheme in ("dark", "light"):
        page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
        page.wait_for_timeout(400)
        shot(page, f"reading-{scheme}")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_selector(".cm-content td a")
    for scheme in ("dark", "light"):
        page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
        page.wait_for_timeout(900)
        shot(page, f"editor-{scheme}")
    if len(edited) != len(read):
        wrong(f"{len(edited)} cells in the editor, {len(read)} in the reading view")
    for at, (one, other) in enumerate(zip(edited, read, strict=False)):
        room = 8 if at < 2 else 2
        if at // 2 != HANDLER and (one[0] != other[0] or abs(one[1] - other[1]) > room):
            wrong(f"a cell is {one} in the editor and {other} in the reading view")
    if page.evaluate("() => window.hurt"):
        wrong("markup in a cell ran")
def presses(page: Page) -> None:
    before = page.evaluate(DOC)
    cell = drawn(page, LINKS)
    link = cell.locator("a").first
    link.click()
    if cell.inner_text() != FORMS[LINKS]:
        wrong(f"a pressed link shows {cell.inner_text()!r}, not its source")
    shot(page, "editing")
    page.keyboard.press("Escape")
    link.hover()
    page.keyboard.down("Control")
    page.mouse.move(*middle(link, 2))
    page.wait_for_selector(".orden-note-preview", timeout=5000)
    card = page.locator(".orden-note-preview").bounding_box()
    box = link.bounding_box()
    gap = min(abs(card["y"] - box["y"] - box["height"]), abs(box["y"] - card["y"] - card["height"]))
    say(f"the card stands {gap:.0f} px from its link")
    if gap > 24:
        wrong(f"the card stands {gap:.0f} px from its link")
    shot(page, "card")
    page.mouse.move(*middle(drawn(page, 7)))
    page.wait_for_selector(".orden-note-preview", state="detached", timeout=5000)
    page.keyboard.up("Control")
    link.click(button="right")
    page.wait_for_selector(".menu [role=menuitem]")
    page.wait_for_timeout(300)
    shot(page, "menu")
    said = page.locator(".menu [role=menuitem]").all_inner_texts()
    for wanted in ("Open in new tab", "Copy link", "Edit link", "Remove link", "Paste"):
        if not any(one.startswith(wanted) for one in said):
            wrong(f"the menu of a link in a cell has no {wanted}: {said}")
    page.keyboard.press("Escape")
    drawn(page, NOTE).locator("a").click()
    page.wait_for_timeout(300)
    if not page.evaluate("() => document.activeElement?.classList.contains('cm-content')"):
        wrong("a footnote in a cell did not lead below")
    card_of = drawn(page, 0).locator(".embed-web")
    if page.locator(".cm-content iframe").count():
        wrong("a video was loaded before it was pressed")
    page.route("**/*youtube*/**", lambda route: route.fulfill(body="<p>video", content_type="text/html"))
    card_of.click()
    page.wait_for_selector(".cm-content td iframe", state="attached", timeout=5000)
    if drawn(page, 0).inner_text().startswith("!["):
        wrong("pressing a video began to edit its cell")
    player = drawn(page, AUDIO).locator("audio")
    box = player.bounding_box()
    page.mouse.click(box["x"] + 20, box["y"] + box["height"] / 2)
    page.wait_for_timeout(600)
    playing = page.evaluate("() => { const one = document.querySelector('.cm-content td audio'); return one && !one.paused }")
    say(f"the recording in a cell plays: {playing}")
    if not playing:
        wrong("the recording in a cell does not play when pressed")
    if page.evaluate(DOC) != before:
        wrong("pressing what cells draw changed the note")
    link.click(modifiers=["Control"])
    wait_for(page, "window.ordenApp.workspace.tabs.some((one) => one.path?.endsWith('Plan.md'))", "the linked note")
    open_note(page, "Cells")
def middle(of: Locator, aside: int = 0) -> tuple[float, float]:
    box = of.bounding_box()
    return box["x"] + box["width"] / 2 + aside, box["y"] + box["height"] / 2
def reshaped(page: Page) -> None:
    before = page.evaluate(DOC)
    page.locator(".cm-content td").nth(3).click()
    page.keyboard.press("End")
    page.keyboard.type(" new [[Plan]]")
    page.keyboard.press("Alt+ArrowDown")
    page.keyboard.press("Escape")
    page.wait_for_timeout(600)
    rows = page.evaluate(DOC).split("\n")[4:8]
    moved = page.locator(f".cm-content tr[data-row='{LINKS + 1}']")
    if "row 1 new [[Plan]]" not in rows[2 if "row 0" in rows[0] else 3] or moved.locator("a").count() != 3:
        wrong(f"a typed and moved row is not drawn: {rows} {moved.inner_html()}")
    page.locator(".cm-content td").nth(5).click()
    for _ in range(30):
        if page.evaluate(DOC) == before:
            break
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)
    else:
        wrong("undo did not bring the note back")
    page.keyboard.press("Escape")
TIMED = """
async (name) => {
  const ws = window.ordenApp.workspace
  let longest = 0
  const seen = new PerformanceObserver((list) => {
    for (const one of list.getEntries()) longest = Math.max(longest, one.duration)
  })
  seen.observe({ entryTypes: ['longtask'] })
  const at = performance.now()
  await ws.openEntry(ws.notes.find((one) => one.path.endsWith(name)).path, { activate: true })
  while (document.querySelectorAll('.cm-content td').length < 100) await new Promise((done) => requestAnimationFrame(done))
  const shown = performance.now() - at
  await new Promise((done) => setTimeout(done, 1000))
  seen.disconnect()
  return { shown: Math.round(shown), longest: Math.round(longest) }
}
"""
TOP_OF = """
(step) => {
  if (!step) {
    const edge = document.querySelector('.cm-scroller').getBoundingClientRect()
    const rows = [...document.querySelectorAll('.cm-content tr[data-row]')]
    window.heldRow = rows.find((one) => one.getBoundingClientRect().bottom > edge.top + 300)
  }
  return window.heldRow?.isConnected ? window.heldRow.getBoundingClientRect().top : null
}
"""
def big(page: Page) -> None:
    say(f"{MANY} rows: {page.evaluate(TIMED, 'Big.md')}")
    page.locator(".cm-content td").nth(0).click()
    page.keyboard.press("End")
    at = page.evaluate("performance.now()")
    page.keyboard.type("twenty letters typed")
    took = page.evaluate("performance.now()") - at
    say(f"20 letters took {took:.0f} ms")
    if took > 2500:
        wrong(f"20 letters took {took:.0f} ms")
    page.keyboard.press("Escape")
    page.evaluate("() => { const one = document.querySelector('.cm-scroller'); one.scrollTop = one.scrollHeight / 2 }")
    page.wait_for_timeout(800)
    page.mouse.move(*middle(page.locator(".cm-scroller")))
    worst = 0.0
    for step in (-240,) * 20 + (240,) * 10:
        top = page.evaluate(TOP_OF, 0)
        page.mouse.wheel(0, step)
        page.wait_for_timeout(200)
        now = page.evaluate(TOP_OF, step)
        if top is not None and now is not None:
            worst = max(worst, abs(now - top + step))
    say(f"scrolling was off by at most {worst:.1f} px")
    if worst > 4:
        wrong(f"scrolling jumped by {worst:.0f} px")
def told(page: Page, command: str, in_note: bool = False) -> None:
    places = [page.locator(".cm-line", has_text="End words"), page.locator(".cm-content td").nth(1)]
    for place in reversed(places) if in_note else places:
        place.click()
    if not in_note:
        page.keyboard.press("Control+a")
    page.keyboard.press("Control+Shift+P")
    page.wait_for_selector(".palette input")
    page.keyboard.type(command)
    row = page.locator(".palette [role=option]", has_text=command).first
    row.wait_for()
    if row.get_attribute("aria-disabled") == "true":
        page.keyboard.press("Enter")
        page.keyboard.press("Escape")
    else:
        row.click()
    page.wait_for_selector(".palette input", state="detached")
def reaches(page: Page, wanted: str) -> bool:
    try:
        page.wait_for_function("(wanted) => new RegExp(wanted).test(window.ordenApp.workspace.active.doc)", arg=wanted, timeout=8000)
    except PlaywrightTimeout:
        return False
    return True
def written(page: Page) -> None:
    open_note(page, "Write")
    for command in ("Heading 1", "Quote", "Bulleted list"):
        told(page, command)
    told(page, "Link")
    if not reaches(page, r"^Top\n\n\| Name \| Note \|\n\| --- \| --- \|\n\| a \| \[bold\]\(\) \|\n\nEnd words\n$"):
        wrong(f"Link from a cell, after commands that have no place there, wrote {page.evaluate(DOC)!r}")
    page.keyboard.type("Plan.md")
    if not reaches(page, r"\[bold\]\(Plan\.md\) +\|"):
        wrong(f"the caret did not go on in the cell: {page.evaluate(DOC)!r}")
    page.evaluate(PASTE)
    if not reaches(page, r"\| a +\| \[bold\]\(Plan\.md!\[\]\([^)]+\)\) +\|\n\nEnd words\n$"):
        wrong(f"a picture pasted in a cell wrote {page.evaluate(DOC)!r}")
    told(page, "Heading 1", in_note=True)
    if not reaches(page, r"\) +\|\n\n# End words\n$"):
        wrong(f"a heading asked for in the note, after a cell, wrote {page.evaluate(DOC)!r}")
    page.locator(".cm-content td").nth(0).click()
    page.keyboard.press("End")
    keys = page.context.new_cdp_session(page)
    keys.send("Input.imeSetComposition", {"text": "zhong", "selectionStart": 5, "selectionEnd": 5})
    page.evaluate(PASTE)
    page.wait_for_function("() => window.ordenApp.workspace.active.note.live.waiting.length === 1")
    keys.send("Input.insertText", {"text": "中文"})
    if not reaches(page, r"\n\| a(中文)?!\[\]\([^)]+\)(中文)? +\|") or "中文" not in page.evaluate(DOC):
        wrong(f"a picture stored while a word was composed in a cell wrote {page.evaluate(DOC)!r}")
def drive(browser: Browser, path: Path) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 1300})
    DRIVE.choosers(page)
    DRIVE.open(page)
    page.wait_for_function("() => !!window.ordenApp.importing", timeout=20000)
    page.evaluate("() => window.ordenApp.importing.show()")
    page.wait_for_selector("button.drop")
    page.wait_for_timeout(450)
    with page.expect_file_chooser() as chooser:
        page.click("button.drop")
    chooser.value.set_files(str(path))
    page.wait_for_function("() => window.ordenApp.importing.stage === 'ready'", timeout=30000)
    page.click("button.orden-button")
    complete_import(page)
    wait_for(page, "window.ordenApp.workspace.notes.some((one) => one.path.endsWith('Big.md'))", "the notes")
    open_note(page, "Cells")
    looks_as_read(page)
    presses(page)
    reshaped(page)
    written(page)
    big(page)
    page.context.close()
def main() -> int:
    with tempfile.TemporaryDirectory() as made, DRIVE.session() as browser:
        drive(browser, vault(Path(made)))
    return DRIVE.verdict("table cells are drawn and pressed as in the reading view and the note")
raise SystemExit(main())
