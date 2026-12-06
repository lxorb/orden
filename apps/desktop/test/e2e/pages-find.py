import base64
import os
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
MOD = "Control"
SEED = """
async ({ path, data }) => {
  const open = indexedDB.open('orden')
  const db = await new Promise((resolve, reject) => {
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  const made = Date.now()
  await new Promise((resolve, reject) => {
    const write = db.transaction(['assets', 'stats'], 'readwrite')
    write.objectStore('assets').put({ path, type: 'application/pdf', data, modified: made })
    write.objectStore('stats').put({ path, modified: made, created: made })
    write.oncomplete = () => resolve()
    write.onerror = () => reject(write.error)
  })
  await window.ordenApp.workspace.loadTree()
  return window.ordenApp.workspace.files.some((one) => one.path === path)
}
"""
HITS = """
() => [...document.querySelectorAll('.pages .sheet .hit')].filter((one) => one.getClientRects().length > 0).map((one) => {
  const box = one.getBoundingClientRect()
  return { current: one.classList.contains('current'), x: box.x, y: box.y, width: box.width, height: box.height }
})
"""
LINES = [
    "The first worked exam-",
    "ple shows the method.",
    "A second line of plain words.",
    "Here the example sits whole.",
]
def paper() -> bytes:
    w, h = 595, 842
    rows = [f"BT /F1 14 Tf 60 {h - 80 - row * 22} Td ({text}) Tj ET" for row, text in enumerate(LINES)]
    stream = "\n".join(rows).encode("latin-1")
    objects = {
        1: b"<</Type/Catalog/Pages 2 0 R>>",
        2: b"<</Type/Pages/Kids[4 0 R]/Count 1>>",
        3: b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
        4: f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 {w} {h}]/Resources<</Font<</F1 3 0 R>>>>/Contents 5 0 R>>".encode("latin-1"),
        5: b"<</Length %d>>stream\n" % len(stream) + stream + b"\nendstream",
    }
    out = bytearray(b"%PDF-1.4\n")
    places: dict[int, int] = {}
    for number in sorted(objects):
        places[number] = len(out)
        out += b"%d 0 obj" % number + objects[number] + b"endobj\n"
    table = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n"
    for number in range(1, 6):
        out += b"%010d 00000 n \n" % places[number]
    out += b"trailer<</Root 1 0 R/Size 6>>\nstartxref\n%d\n%%%%EOF\n" % table
    return bytes(out)
def opened(context) -> Page | None:
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    pdf = f"{root}/Worked.pdf"
    if not page.evaluate(SEED, {"path": pdf, "data": base64.b64encode(paper()).decode("ascii")}):
        wrong("the PDF never reached the space")
        return None
    page.evaluate("(path) => window.ordenApp.workspace.openPdf(path, 1)", pdf)
    wait_for(page, "window.ordenApp.pages.current?.store.count === 1", "the notebook")
    wait_for(page, "[...document.querySelectorAll('.pages .sheet .words span')].filter((one) => one.getClientRects().length > 0).length >= 4", "the page's words", 20)
    return page
def typed(page: Page, term: str) -> None:
    field = page.locator(".pages:visible .find input")
    field.fill(term)
    page.wait_for_timeout(400)
def drive(browser: Browser) -> None:
    context = browser.new_context(viewport={"width": 1100, "height": 800}, device_scale_factor=1)
    page = opened(context)
    if not page:
        return
    page.locator(".pages:visible").first.click(position={"x": 20, "y": 20})
    page.keyboard.press(f"{MOD}+f")
    page.wait_for_selector(".pages:visible .find input", timeout=5000)
    typed(page, "example")
    count = page.locator(".pages:visible .find .tally").inner_text()
    hits = page.evaluate(HITS)
    say(f"'example': the bar counts {count!r}, the page shows {len(hits)} marks")
    if count != "1 of 2":
        wrong(f"'example' broken over two lines as 'exam-' / 'ple' and once whole should count 1 of 2, the bar says {count!r}")
    tops = sorted({round(one["y"]) for one in hits})
    if len(tops) < 3:
        wrong(f"the broken 'exam-' / 'ple' and the whole 'example' should mark three lines, marks sit on {tops}")
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    current = [one for one in page.evaluate(HITS) if one["current"]]
    say(f"after Enter: {len(current)} marks shown as the current one")
    if len(current) != 2:
        wrong(f"the current hit 'exam-' / 'ple' should mark two pieces, {len(current)} are marked")
    shot(page, "broken-word-found")
    typed(page, "exam")
    count = page.locator(".pages:visible .find .tally").inner_text()
    left = [one for one in page.evaluate(HITS) if one["current"]]
    say(f"'exam' after picking a hit: the bar counts {count!r}, {len(left)} marks shown as current")
    if left:
        wrong(f"a changed word left {len(left)} marks shown as the current one, though nothing was picked since")
    if not count.startswith("1 of"):
        wrong(f"a changed word should start the count over, the bar says {count!r}")
    shot(page, "changed-word")
    marking(page)
    letting_go(page)
    context.close()
    for scheme in ("light", "dark"):
        for width in (1100, 420):
            looks(browser, scheme, width)
def marking(page: Page) -> None:
    toggle = page.locator(".pages:visible .find button[aria-label='Highlight all']")
    if toggle.get_attribute("aria-pressed") != "true":
        wrong("all hits should be highlighted when the find bar opens")
    typed(page, "example")
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    every = page.evaluate(HITS)
    toggle.click()
    page.wait_for_timeout(300)
    left = page.evaluate(HITS)
    say(f"highlight all off: {len(every)} marks became {len(left)}, all of them the current hit: {all(one['current'] for one in left)}")
    if toggle.get_attribute("aria-pressed") != "false" or not left or not all(one["current"] for one in left) or len(left) >= len(every):
        wrong(f"with highlight all off only the current hit should be marked, {len(left)} of {len(every)} marks are left")
    toggle.click()
    page.wait_for_timeout(300)
    if len(page.evaluate(HITS)) != len(every):
        wrong("turning highlight all back on did not mark every hit again")
    page.locator(".pages:visible .find input").first.press("Escape")
    page.wait_for_timeout(300)
    if page.evaluate(HITS):
        wrong("the marks of a closed find stay on the page")
WORD = """
(text) => {
  const span = [...document.querySelectorAll('.pages .sheet .words span')].filter((one) => one.getClientRects().length > 0).find((one) => one.textContent.startsWith(text))
  if (!span) return null
  const box = span.getBoundingClientRect()
  return { left: box.left, right: box.right, y: box.top + box.height / 2 }
}
"""
def letting_go(page: Page) -> None:
    first = page.evaluate(WORD, "The first")
    second = page.evaluate(WORD, "A second")
    sheet = page.locator(".pages:visible .sheet").first.bounding_box()
    if not first or not second or not sheet:
        wrong("the page's words are not there to choose")
        return
    page.mouse.move(first["left"] + 2, first["y"])
    page.mouse.down()
    page.mouse.move(second["right"] - 2, second["y"], steps=8)
    page.mouse.up()
    chosen = page.evaluate("() => String(getSelection())")
    say(f"words chosen by a drag: {chosen[:40]!r}")
    if not chosen.strip():
        wrong("a drag over the words chose nothing")
        return
    page.mouse.click(sheet["x"] + sheet["width"] - 30, sheet["y"] + sheet["height"] - 60)
    page.wait_for_timeout(200)
    left = page.evaluate("() => String(getSelection())")
    say(f"after a click on an empty spot of the page the choice is {left!r}")
    if left.strip():
        wrong(f"a click on an empty spot of the page kept {left!r} chosen")
def looks(browser: Browser, scheme: str, width: int) -> None:
    context = browser.new_context(viewport={"width": width, "height": 800}, device_scale_factor=2, color_scheme=scheme)
    page = opened(context)
    if not page:
        return
    page.locator(".pages:visible").first.click(position={"x": 12, "y": 12})
    page.keyboard.press(f"{MOD}+f")
    page.wait_for_selector(".pages:visible .find input", timeout=5000)
    typed(page, "example")
    page.keyboard.press("Enter")
    page.wait_for_timeout(600)
    bar = page.locator(".pages:visible .find .findbar").bounding_box()
    say(f"[{scheme} {width}px] the find bar sits at {bar}")
    if not bar or bar["x"] < 0 or bar["x"] + bar["width"] > width + 0.5:
        wrong(f"[{scheme} {width}px] the find bar does not fit the pane: {bar}")
    shot(page, f"find-{scheme}-{width}")
    context.close()
raise SystemExit(DRIVE.run(drive, "a notebook's find meets a PDF word broken over a line end, a changed word marks nothing as current, highlight all can be turned off, and a click on an empty spot lets go of chosen words"))
