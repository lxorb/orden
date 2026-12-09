import json
import struct
import tempfile
import zipfile
import zlib
from pathlib import Path
from playwright.sync_api import Browser, Page
from harness import complete_import, Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
def png(width: int, height: int, tone: int = 90) -> bytes:
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    rows = b"".join(
        b"\0" + b"".join(bytes((40 + 150 * x // width, 90 + 120 * y // height, tone)) for x in range(width))
        for y in range(height)
    )
    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", head)
        + chunk(b"IDAT", zlib.compress(rows, 6))
        + chunk(b"IEND", b"")
    )
FORMS = [
    ("![[name.png]]", (141, 90)),
    ("![[sized.png\\|80]]", (142, 90)),
    ("![[said.png\\|a hill\\|100]]", (143, 90)),
    ("![](../Bilder/path.png)", (144, 90)),
    ("![](50%25%20x.png)", (145, 90)),
    ("![[100%25.png]]", (146, 90)),
    ("before ![](sun%20🌞.png) after", (147, 90)),
    ("![[wide.png]]", (1400, 300)),
]
NAMES = ["name.png", "sized.png", "said.png", "path.png", "50% x.png", "100%25.png", "sun 🌞.png", "wide.png"]
SMALL = "Top\n\n| Picture | Words |\n| --- | --- |\n" + "".join(f"| {one} | row {at} |\n" for at, (one, _) in enumerate(FORMS)) + "\nBelow\n"
TALL = 90
LONG = "Top\n\n| Words | Picture |\n| --- | --- |\n" + "".join(f"| row {at} | ![[long {at}.png]] |\n" for at in range(TALL)) + "\nBelow\n"
MANY = 600
BIG = "Top\n\n| Words | Picture | More |\n| --- | --- | --- |\n" + "".join(
    f"| row {at} | ![[long {at % TALL}.png]] | ![[name.png\\|40]] |\n" for at in range(MANY)
) + "\nBelow\n"
def vault(into: Path) -> Path:
    path = into / "Notizen.zip"
    with zipfile.ZipFile(path, "w") as zip_file:
        zip_file.writestr(".obsidian/app.json", json.dumps({"attachmentFolderPath": "Bilder"}))
        zip_file.writestr("Reise/Small.md", SMALL)
        zip_file.writestr("Reise/Long.md", LONG)
        zip_file.writestr("Reise/Big.md", BIG)
        for name, (_, size) in zip(NAMES, FORMS, strict=True):
            zip_file.writestr(f"Bilder/{name}", png(*size))
        for at in range(TALL):
            zip_file.writestr(f"Bilder/long {at}.png", png(160, 60 + at % 7 * 30, at * 2))
    return path
OPEN = """
async (name) => {
  const ws = window.ordenApp.workspace
  await ws.openEntry(ws.notes.find((one) => one.path.endsWith(name)).path, { activate: true })
}
"""
BOXES = """
() => [...document.querySelectorAll('td img')]
  .filter((one) => one.getClientRects().length > 0 && one.naturalHeight > 1)
  .map((one) => {
    const box = one.getBoundingClientRect()
    const cell = one.closest('td').getBoundingClientRect()
    const middle = box.left + box.width / 2 - cell.left - cell.width / 2
    const wide = one.naturalWidth > 1000
    return [one.naturalWidth, ...(wide ? [middle] : [box.width, box.height, middle, box.top - cell.top, cell.height]).map(Math.round)]
  })
"""
HEIGHT = "document.querySelector('.cm-content table').getBoundingClientRect().height"
DOC = "() => window.ordenApp.workspace.active.doc"
def open_note(page: Page, name: str) -> None:
    page.evaluate(OPEN, name)
    wait_for(page, f"window.ordenApp.workspace.active?.path?.endsWith('{name}')", name)
def drawn(page: Page, count: int, where: str) -> list[list[int]]:
    DRIVE.waited(page, f"({BOXES})().length === {count}", f"[{where}] {count} pictures in cells", 10)
    page.wait_for_timeout(500)
    return page.evaluate(BOXES)
def looks_as_read(page: Page) -> None:
    open_note(page, "Small.md")
    edited = drawn(page, len(FORMS), "editor")
    shot(page, "editor")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    read = drawn(page, len(FORMS), "read")
    shot(page, "reading")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    drawn(page, len(FORMS), "editor again")
    for one, other in zip(edited, read, strict=False):
        say(f"editor {one} reading {other}")
        if any(abs(a - b) > 2 for a, b in zip(one, other, strict=True)):
            wrong(f"a picture in a cell is drawn {one} in the editor and {other} in the reading view")
    if [one[0] for one in edited] != [size[0] for _, size in FORMS]:
        wrong(f"the editor drew {edited}")
def edits_its_source(page: Page) -> None:
    before = page.evaluate(DOC)
    tall = page.evaluate(HEIGHT)
    cell = page.locator(".cm-content td").nth(6)
    cell.locator("img").click()
    if cell.inner_text() != "![](../Bilder/path.png)":
        wrong(f"a pressed picture shows {cell.inner_text()!r}")
    if abs(page.evaluate(HEIGHT) - tall) > 1:
        wrong(f"editing a picture moved the table from {tall} to {page.evaluate(HEIGHT)}")
    shot(page, "editing")
    page.keyboard.press("End")
    page.keyboard.type(" new")
    page.keyboard.press("Escape")
    drawn(page, len(FORMS), "after typing")
    if "![](../Bilder/path.png) new" not in page.evaluate(DOC):
        wrong("the words typed after a picture are not in the note")
    page.keyboard.press("Control+z")
    drawn(page, len(FORMS), "after undo")
    if page.evaluate(DOC) != before:
        wrong("undo did not bring the note back")
def reshaped(page: Page) -> None:
    before = page.evaluate(DOC)
    page.locator(".cm-content td").nth(1).click()
    page.keyboard.press("Alt+ArrowDown")
    drawn(page, len(FORMS), "a row moved by keys")
    if page.evaluate(DOC).index("sized.png") > page.evaluate(DOC).index("name.png"):
        wrong("the row did not move")
    page.keyboard.press("Control+z")
    page.keyboard.press("Escape")
    page.locator(".cm-content td").nth(1).hover()
    grip = page.locator(".orden-table-grip-row").bounding_box()
    over = page.locator(".cm-content td").nth(5).bounding_box()
    page.mouse.move(grip["x"] + 4, grip["y"] + 4)
    page.mouse.down()
    page.mouse.move(grip["x"] + 4, over["y"] + over["height"] - 4, steps=6)
    page.mouse.up()
    drawn(page, len(FORMS), "a row dragged")
    doc = page.evaluate(DOC)
    if not doc.index("said.png") < doc.index("name.png") < doc.index("path.png"):
        wrong("the dragged row did not land")
    page.locator(".cm-content td").nth(1).click()
    page.keyboard.press("Control+z")
    page.locator(".cm-content table").hover()
    page.locator(".orden-table-add-row").click()
    page.locator(".cm-content table").hover()
    page.locator(".orden-table-add-column").click()
    drawn(page, len(FORMS), "a row and a column added")
    shot(page, "grown")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")
    page.keyboard.press("Escape")
    drawn(page, len(FORMS), "all undone")
    if page.evaluate(DOC) != before:
        wrong("undo did not bring the table back")
ANCHOR = """
() => {
  const edge = document.querySelector('.cm-scroller').getBoundingClientRect()
  const rows = [...document.querySelectorAll('.cm-content tr[data-row]')]
  const row = rows.find((one) => one.getBoundingClientRect().bottom > edge.top + 200)
  window.heldRow = row
  return row.getBoundingClientRect().top
}
"""
TOP_OF = "() => window.heldRow.isConnected ? window.heldRow.getBoundingClientRect().top : null"
def steady(page: Page, name: str) -> None:
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    open_note(page, name)
    page.wait_for_selector(".cm-content img.orden-image")
    page.evaluate("() => { const one = document.querySelector('.cm-scroller'); one.scrollTop = one.scrollHeight * 0.6 }")
    page.wait_for_timeout(1500)
    box = page.locator(".cm-scroller").bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    worst = 0.0
    for step in (-240,) * 24 + (240,) * 12:
        top: float = page.evaluate(ANCHOR)
        page.mouse.wheel(0, step)
        page.wait_for_timeout(260)
        now = page.evaluate(TOP_OF)
        if now is not None:
            worst = max(worst, abs(now - top + step))
    say(f"[{name}] scrolling by the wheel was off by at most {worst:.1f} px")
    if worst > 4:
        wrong(f"{name}: pictures arriving in a table moved what was on screen by {worst:.0f} px")
    shot(page, f"scrolled-{name[:-3]}")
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
  while (!document.querySelector('.cm-content td img')?.naturalWidth) await new Promise((done) => requestAnimationFrame(done))
  const shown = performance.now() - at
  await new Promise((done) => setTimeout(done, 1500))
  seen.disconnect()
  return { shown: Math.round(shown), longest: Math.round(longest), drawn: document.querySelectorAll('.cm-content td img').length }
}
"""
def big(page: Page) -> None:
    open_note(page, "Small.md")
    said = page.evaluate(TIMED, "Big.md")
    say(f"[Big.md] {MANY} rows: {said}")
    if said["drawn"] > 200:
        wrong(f"{said['drawn']} pictures were loaded for one screen of a table")
    page.locator(".cm-content td").nth(0).click()
    page.keyboard.press("End")
    at = page.evaluate("performance.now()")
    page.keyboard.type("twenty letters typed")
    say(f"[Big.md] 20 letters took {page.evaluate('performance.now()') - at:.0f} ms")
    for _ in range(20):
        page.keyboard.press("Backspace")
    page.keyboard.press("Escape")
def drive(browser: Browser, path: Path) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 1500})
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
    looks_as_read(page)
    edits_its_source(page)
    reshaped(page)
    page.set_viewport_size({"width": 1180, "height": 800})
    steady(page, "Long.md")
    steady(page, "Big.md")
    big(page)
    page.context.close()
def main() -> int:
    with tempfile.TemporaryDirectory() as made, DRIVE.session() as browser:
        drive(browser, vault(Path(made)))
    return DRIVE.verdict("pictures in table cells are drawn, edited and scrolled past")
raise SystemExit(main())
