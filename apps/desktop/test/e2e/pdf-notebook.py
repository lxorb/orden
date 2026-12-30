import json
import canvas_kit as ck
import kit
from harness import Drive

DRIVE = Drive(__file__)
WORDS = [f"Line {at}: the kestrel hangs above the field." for at in range(1, 41)]
MARKS = {"version": 1, "highlights": [
    {"id": "m", "page": 1, "text": "Go to", "quads": [[40, 794, 240, 794, 240, 778, 40, 778]], "colour": 0, "created": 1},
]}
SPAN = """(words) => {
  const line = [...document.querySelectorAll('.pages .sheet .words > div')]
    .find((one) => one.getClientRects().length && one.textContent.startsWith(words))
  if (!line) return null
  const box = line.getBoundingClientRect()
  return { x: box.x, y: box.y, width: box.width, height: box.height }
}"""
CLEAR = """(() => {
  const [hit, panel] = ['.pages .sheet .hit.current', '.pages .find'].map((one) => document.querySelector(one)?.getBoundingClientRect())
  return !!hit && hit.top >= panel.bottom && hit.bottom <= innerHeight
})()"""
CHOSEN = "() => String(getSelection())"
LISTED = "() => window.ordenApp.workspace.files.map((one) => one.name)"
COPY = "[role=menu] [role=menuitem]"
CLOSE = """(() => {
  const close = [...document.querySelectorAll('.pages .sheet canvas.close.there')].find((one) => one.getClientRects().length)
  const box = close?.getBoundingClientRect()
  return !!box && box.width * devicePixelRatio / close.width < 1.15 && box.width < innerWidth * 1.5
})()"""
def guide() -> bytes:
    box = "/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>"
    texts = (["Go to page three", "Visit example.com"], ["The second page"], ["The third page"])
    parts = [
        "<</Type/Catalog/Pages 2 0 R/Outlines 12 0 R>>",
        "<</Type/Pages/Kids[4 0 R 6 0 R 8 0 R]/Count 3>>",
        "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ]
    for at, lines in enumerate(texts):
        drawn = " ".join(f"BT /F1 12 Tf 40 {782 - row * 40} Td ({line}) Tj ET" for row, line in enumerate(lines))
        parts.append(f"<</Type/Page/Parent 2 0 R{box}/Contents {5 + at * 2} 0 R{'/Annots[10 0 R 11 0 R]' if not at else ''}>>")
        parts.append(f"<</Length {len(drawn)}>>stream\n{drawn}\nendstream")
    parts += [
        "<</Type/Annot/Subtype/Link/Rect[36 776 200 796]/Border[0 0 0]/Dest[8 0 R/XYZ 0 842 null]>>",
        "<</Type/Annot/Subtype/Link/Rect[36 736 200 756]/Border[0 0 0]/A<</S/URI/URI(https://example.com/)>>>>",
        "<</Type/Outlines/First 13 0 R/Last 14 0 R/Count 3>>",
        "<</Title(Intro)/Parent 12 0 R/Next 14 0 R/Dest[4 0 R/Fit]>>",
        "<</Title(Methods)/Parent 12 0 R/Prev 13 0 R/First 15 0 R/Last 15 0 R/Count 1/Dest[6 0 R/Fit]>>",
        "<</Title(Data)/Parent 14 0 R/Dest[8 0 R/Fit]>>",
    ]
    body = "\n".join(f"{at} 0 obj{part}endobj" for at, part in enumerate(parts, 1))
    return f"%PDF-1.4\n{body}\ntrailer<</Root 1 0 R/Size {len(parts) + 1}>>\n%%EOF".encode()
def span(page, words: str) -> dict[str, float]:
    return DRIVE.wait_for(page, f"({SPAN})({json.dumps(words)})", f"the words {words!r} on the page")
def counter(page, says: str) -> None:
    DRIVE.waited(page, f"document.querySelector('footer .page')?.textContent.trim() === '{says}'", f"the counter to say {says}")
def along(box: dict[str, float], start: float = 0, end: float = 1) -> tuple[ck.Spot, ck.Spot]:
    y = box["y"] + box["height"] / 2
    return (box["x"] + 1 + (box["width"] - 2) * start, y), (box["x"] - 1 + box["width"] * end, y)
@DRIVE.part(**kit.DESK)
def one_notebook(page) -> None:
    kit.put(page, "/Notes/Optics.pdf", kit.pdf([["First page of optics"], ["Second page of optics"]]), "application/pdf")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    page.locator("[data-panel=tree]").get_by_text("Optics").first.click()
    ck.ready(DRIVE, page, "pages")
    span(page, "First page")
    names = page.evaluate(LISTED)
    DRIVE.check("Optics.pages" in names and "Optics.pdf" not in names, f"the list shows {names}, not the notebook alone")
    page.keyboard.press("d")
    ck.pen(page, ck.middle(page, -100, 0), ck.middle(page, 100, 40))
    ck.strokes(DRIVE, page, 1, "a line written on the PDF")
    page.reload()
    DRIVE.ready(page)
    ck.ready(DRIVE, page, "pages")
    span(page, "First page")
    ck.strokes(DRIVE, page, 1, "the line after a restart")
    go = DRIVE.pick_export(page, "pdf")
    with page.expect_download() as caught:
        go.click()
    kit.put(page, "/Notes/Again.pdf", caught.value.path().read_bytes(), "application/pdf")
    page.evaluate("() => window.ordenApp.workspace.openEntry('/Notes/Again.pdf', { activate: true })")
    counter(page, "1 / 2")
    span(page, "First page")
    ck.ready(DRIVE, page, "pages")
    page.keyboard.press("PageDown")
    counter(page, "2 / 2")
    span(page, "Second page")
    lost = {"id": "p", "type": "file", "file": "Nowhere.pdf", "subpath": "#page=1", "x": -397, "y": 0, "width": 794, "height": 1123}
    root = {"nodes": [lost], "edges": [], "orden": {"version": 1, "pages": [{"id": "p", "paper": "a4"}]}}
    page.evaluate(ck.WRITE, ["Lost.pages", json.dumps(root)])
    page.locator(".pages:visible .sheet .missing").wait_for()
@DRIVE.part(**kit.DESK)
def imported(page) -> None:
    page.evaluate("() => window.ordenApp.importing.show()")
    with page.expect_file_chooser() as asked:
        page.locator("button.drop").click()
    asked.value.set_files({"name": "Lecture.pdf", "mimeType": "application/pdf", "buffer": kit.pdf([["One"], ["Two"]])})
    DRIVE.wait_for(page, f"({LISTED})().includes('Lecture.pages')", "the notebook in the list")
    names = page.evaluate(LISTED)
    DRIVE.check(not any(one.endswith(".pdf") for one in names), f"the import left a PDF beside its notebook: {names}")
def beyond(page) -> None:
    box = span(page, "Line 7:")
    y, left, right = box["y"] + box["height"] / 2, box["x"], box["x"] + box["width"]
    word, middle = left + box["width"] * 0.38, left + box["width"] / 2
    ways = {
        "a finger": lambda _, end: (ck.touch(page, "touchStart", (word, y)), DRIVE.waited(page, f"({CHOSEN})() === 'kestrel'", "a finger held"), ck.touch(page, "touchMove", end), ck.touch(page, "touchEnd")),
        "a mouse": lambda start, end: (ck.click(page, "mousePressed", start), ck.click(page, "mouseMoved", (middle, y)), ck.click(page, "mouseReleased", end)),
        "a pen": lambda start, end: (ck.nib(page, "mousePressed", start, 1), ck.nib(page, "mouseMoved", (middle, y), 1), ck.nib(page, "mouseReleased", end, 1)),
    }
    for hand, way in ways.items():
        for start, end, side in ((left + 1, right + 4, "end"), (right - 1, left - 4, "start")):
            way((start, y), (end, y))
            whole = WORDS[6] if hand != "a finger" else "kestrel hangs above the field." if side == "end" else "Line 7: the kestrel"
            DRIVE.waited(page, f"({CHOSEN})().trim() === {json.dumps(whole)}", f"{hand} let go past the {side} of line 7 to choose up to it")
            page.keyboard.press("Escape")
            page.locator(COPY).first.wait_for(state="detached")
            page.keyboard.press("Escape")
            DRIVE.waited(page, f"!({CHOSEN})()", "Escape to let go of the words")
def presses(page) -> None:
    box = span(page, "Line 7:")
    y, last = box["y"] + box["height"] / 2, box["x"] + box["width"] * 0.94
    for times, chosen in ((2, "field"), (3, WORDS[6])):
        page.mouse.click(last, y, click_count=times)
        said = page.evaluate(CHOSEN)
        DRIVE.check(said.strip() == chosen, f"{times} presses on the last word of line 7 chose {said!r}")
        page.keyboard.press("Escape")
def aslant(page) -> None:
    draft = "x) Tj ET BT /F1 88 Tf 0.7071 0.7071 -0.7071 0.7071 110 190 Tm (CONFIDENTIAL) Tj ET BT /F1 18 Tf 0 1 -1 0 30 600 Tm (stamp of the side) Tj ET BT /F1 12 Tf 1 1 Td ("
    ck.paper(DRIVE, page, kit.pdf([[draft, *WORDS]]), "aslant")
    ck.ready(DRIVE, page, "pages")
    for words in (WORDS[4], WORDS[11], WORDS[19]):
        ck.drag(page, *along(span(page, words[:8])), steps=12)
        said = page.evaluate(CHOSEN)
        DRIVE.check(said.strip() == words, f"a drag over {words[:7]!r} on a page with words aslant chose {said!r}")
        page.keyboard.press("Escape")
    side = span(page, "stamp")
    middle = side["x"] + side["width"] / 2
    ck.drag(page, (middle, side["y"] + side["height"] - 1), (middle, side["y"] - 20), steps=12)
    said = page.evaluate(CHOSEN)
    DRIVE.check(said.strip() == "stamp of the side", f"a drag along words that run up the page chose {said!r}")
@DRIVE.part(**{**kit.DESK, "has_touch": True, "permissions": ["clipboard-read", "clipboard-write"]})
def words(page) -> None:
    ck.paper(DRIVE, page, kit.pdf([WORDS]))
    ck.ready(DRIVE, page, "pages")
    ck.drag(page, *along(span(page, "Line 3:")), steps=12)
    page.keyboard.press("Control+c")
    copied = page.evaluate("() => navigator.clipboard.readText()")
    DRIVE.check(copied.strip() == WORDS[2], f"a drag over line 3 copied {copied!r}")
    beyond(page)
    presses(page)
    sheet = page.locator(".pages:visible .sheet").first.bounding_box()
    beside = sheet["x"] + sheet["width"] - 40, along(span(page, "Line 3:"))[0][1]
    page.mouse.click(*beside)
    DRIVE.check(not page.evaluate(CHOSEN).strip(), "a click beside the words kept the line chosen by a drag")
    for tool in ("v", "e"):
        page.keyboard.press("Control+a")
        whole = page.evaluate(CHOSEN).strip()
        DRIVE.check(whole.startswith(WORDS[0]) and whole.endswith(WORDS[39]), "Ctrl+A did not choose the page's words")
        page.keyboard.press(tool)
        page.mouse.click(*beside)
        page.keyboard.press("v")
        DRIVE.check(not page.evaluate(CHOSEN).strip(), f"with {tool} in hand a click beside the words kept the page chosen")
    ck.pen(page, *along(span(page, "Line 5:")))
    page.locator(COPY, has_text="Copy").first.wait_for()
    chosen = page.evaluate(CHOSEN)
    DRIVE.check(chosen.strip() == WORDS[4], f"a pen drawn over line 5 in Select chose {chosen!r}")
    page.keyboard.press("Escape")
    page.locator(COPY).first.wait_for(state="detached")
    page.wait_for_timeout(700)
    held, end = along(span(page, "Line 10:"), 0.38)
    was = ck.still(DRIVE, page)
    ck.fingers(page, (held, (held[0], held[1] - 100)))
    DRIVE.check(ck.still(DRIVE, page) != was, "a finger swept over words did not move the page")
    DRIVE.check(not page.evaluate(CHOSEN).strip(), "a finger swept over words chose some")
    held, end = along(span(page, "Line 10:"), 0.38)
    ck.touch(page, "touchStart", held)
    DRIVE.waited(page, f"({CHOSEN})() === 'kestrel'", "a finger held on a word to choose it")
    for step in range(1, 11):
        ck.touch(page, "touchMove", (held[0] + (end[0] - held[0]) * step / 10, held[1]))
    ck.touch(page, "touchEnd")
    page.locator(COPY, has_text="Copy").first.click()
    copied = page.evaluate("() => navigator.clipboard.readText()")
    DRIVE.check(copied.strip() == "kestrel hangs above the field.", f"a finger held and dragged copied {copied!r}")
    ck.strokes(DRIVE, page, 0, "no ink from choosing words")
    aslant(page)
    ck.surface(page).focus()
    page.keyboard.press("d")
    ck.drag(page, *along(span(page, "Line 14:")))
    ck.strokes(DRIVE, page, 1, "a line drawn over words by the pen")
@DRIVE.part(**kit.DESK)
def found(page) -> None:
    lines = ["The first worked exam-", "ple shows the method.", "Plain words.", "Here the example sits whole."]
    ck.paper(DRIVE, page, kit.pdf([lines, *([] for _ in range(3)), ["An example far down"]]))
    ck.ready(DRIVE, page, "pages")
    span(page, "The first")
    page.keyboard.press("w")
    page.mouse.click(*ck.middle(page))
    writing = page.locator(".pages:visible .node .cm-content")
    writing.wait_for()
    page.keyboard.type("My own example")
    page.keyboard.press("Escape")
    writing.wait_for(state="detached")
    page.keyboard.press("Escape")
    page.locator(".pages:visible .node.picked").wait_for(state="detached")
    page.keyboard.press("Control+f")
    page.locator(".pages:visible .find input").fill("My own")
    page.locator(".pages:visible .node.picked", has_text="My own example").wait_for()
    page.locator(".pages:visible .find input").fill("example")
    DRIVE.waited(page, "document.querySelector('.pages .find .tally')?.textContent === '1 of 4'", "four found, one broken over two lines")
    DRIVE.waited(page, "document.querySelectorAll('.pages .sheet .hit').length === 3", "the broken word marked on both its lines")
    DRIVE.waited(page, "document.querySelectorAll('.pages .sheet .hit.current').length === 2", "the word the bar counts as the first to stand out")
    for _ in range(2):
        page.keyboard.press("Enter")
    DRIVE.waited(page, "document.querySelector('.pages .find .tally')?.textContent === '3 of 4'", "Enter to walk to the last one of the PDF")
    counter(page, "5 / 5")
    page.locator(".pages:visible .sheet .hit.current").first.wait_for()
    for at, what in ((4, "Enter to walk on to the words written on a page"), (1, "Enter to come round to the first one")):
        page.keyboard.press("Enter")
        DRIVE.waited(page, f"document.querySelector('.pages .find .tally')?.textContent === '{at} of 4'", what)
    page.locator(".pages:visible .find button[aria-label='Highlight all']").click()
    DRIVE.waited(page, "document.querySelectorAll('.pages .sheet .hit:not(.current)').length === 0", "only the found word marked")
    page.locator(".pages:visible .find input").press("Escape")
    page.locator(".pages:visible .sheet .hit").first.wait_for(state="detached")
@DRIVE.part(**kit.PHONE)
def found_on_phone(page) -> None:
    ck.paper(DRIVE, page, kit.pdf([WORDS[:33]] * 2))
    ck.ready(DRIVE, page, "pages")
    page.keyboard.press("Control+f")
    page.locator(".pages:visible .find input").fill("kestrel")
    for at in (1, 2, 3):
        DRIVE.waited(page, f"document.querySelector('.pages .find .tally')?.textContent === '{at} of 66'", f"word {at} of 66")
        DRIVE.waited(page, CLEAR, f"word {at} below the find panel and on the screen")
        page.keyboard.press("Enter")
@DRIVE.part(**kit.DESK)
def contents(page) -> None:
    DRIVE.wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    page.evaluate(
        "async (text) => (await window.ordenApp.tasks()).writeFile('/Notes/Guide.pdf.highlights.json', text)", json.dumps(MARKS)
    )
    ck.paper(DRIVE, page, guide(), "Guide", 2)
    counter(page, "2 / 3")
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    rows = page.locator(".navigator .contents .row")
    rows.filter(has_text="Data").wait_for()
    page.locator(".navigator .contents .row[aria-expanded=true] .twist").first.click()
    rows.filter(has_text="Data").wait_for(state="detached")
    rows.filter(has_text="Methods").focus()
    page.keyboard.press("ArrowRight")
    rows.filter(has_text="Data").click()
    counter(page, "3 / 3")
    rows.filter(has_text="Intro").click()
    counter(page, "1 / 3")
    ck.still(DRIVE, page)
    page.locator(".pages:visible .sheet .mark").first.wait_for()
    link = page.locator(".pages:visible .sheet .link")
    link.first.wait_for()
    link.first.click()
    counter(page, "3 / 3")
    rows.filter(has_text="Intro").click()
    counter(page, "1 / 3")
    ck.still(DRIVE, page)
    DRIVE.shot(page, "contents")
    link.nth(1).click()
    DRIVE.waited(
        page, "window.ordenApp.workspace.tabs.some((one) => one.address === 'https://example.com/')", "the web link in a tab"
    )
@DRIVE.part(**{**kit.PHONE, "device_scale_factor": 3})
def close_up(page) -> None:
    ck.paper(DRIVE, page, kit.pdf([WORDS]))
    ck.ready(DRIVE, page, "pages")
    for _ in range(2):
        ck.fingers(page, (ck.middle(page, -20), ck.middle(page, -80)), (ck.middle(page, 20), ck.middle(page, 80)))
    DRIVE.check(ck.still(DRIVE, page)["scale"] > 2, "two fingers did not bring the page close")
    DRIVE.waited(page, CLOSE, "the words sharp close up")
    DRIVE.shot(page, "close-up")
raise SystemExit(DRIVE.play("a PDF is one notebook: read, found in, followed, written on, kept and exported"))
