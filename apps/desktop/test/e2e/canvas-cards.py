import base64
import itertools
import canvas_kit as ck
import kit
from harness import Drive

DRIVE = Drive(__file__)
WRITING = ".canvas:visible .node .cm-content"
PASTE = """(pictures) => {
  const carried = new DataTransfer()
  pictures.forEach((data, at) => {
    const bytes = Uint8Array.from(atob(data), (one) => one.charCodeAt(0))
    carried.items.add(new File([bytes], `picture ${at}.png`, { type: 'image/png' }))
  })
  const plane = [...document.querySelectorAll('.canvas')].find((one) => one.getClientRects().length)
  plane.dispatchEvent(new ClipboardEvent('paste', { clipboardData: carried, bubbles: true, cancelable: true }))
}"""
LOADED = """(() => [...document.querySelectorAll('.canvas img.picture')]
  .filter((one) => one.getClientRects().length && one.complete && one.naturalWidth).length)()"""
def writes(page, words: str) -> None:
    page.locator(WRITING).wait_for()
    page.keyboard.type(words)
    page.keyboard.press("Escape")
    page.locator(WRITING).wait_for(state="detached")
def center(box) -> ck.Spot:
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
def node_of(page, words: str):
    found = page.locator(".canvas:visible .node", has_text=words).first
    found.wait_for()
    return found.bounding_box()
@DRIVE.part(**kit.DESK)
def cards(page) -> None:
    ck.board(DRIVE, page)
    page.keyboard.press("c")
    ck.drag(page, ck.middle(page, -300, -100), ck.middle(page, -100, 0))
    writes(page, "First")
    page.mouse.dblclick(*ck.middle(page, 200, -50))
    writes(page, "Second")
    page.keyboard.press("w")
    page.mouse.click(*ck.middle(page, -250, 150))
    writes(page, "Bare words")
    page.keyboard.press("r")
    ck.drag(page, ck.middle(page, 100, 120), ck.middle(page, 260, 220))
    ck.keeps(DRIVE, page, "plane.nodes.length === 3 && plane.orden.shapes.length === 1", "three cards and a box kept")
    page.keyboard.press("Escape")
    first, second = node_of(page, "First"), node_of(page, "Second")
    port = (first["x"] + first["width"] + 8, center(first)[1])
    page.mouse.move(port[0] + 40, port[1])
    ck.drag(page, port, center(second))
    ck.keeps(DRIVE, page, "plane.edges.length === 1", "an arrow drawn from one card's edge to the other card")
    ck.drag(page, (first["x"] + 12, first["y"] + 12), (first["x"] + 12, first["y"] - 88))
    DRIVE.check(node_of(page, "First")["y"] < first["y"] - 60, "a press inside a card did not move the card")
    ck.keeps(DRIVE, page, "plane.edges.length === 1", "no second arrow from a press inside a card")
    page.mouse.click(*ck.middle(page, -20, 260))
    page.keyboard.press("Control+a")
    page.locator('.over:visible button[aria-label="Group"]').click()
    ck.keeps(DRIVE, page, "plane.nodes.some((one) => one.type === 'group')", "a frame round what was picked")
    frame = ck.node(page, next(one["id"] for one in ck.saved(page)["nodes"] if one["type"] == "group"))
    edge = (frame["x"] + frame["width"] / 4, frame["y"] + 2)
    page.keyboard.down("Alt")
    ck.drag(page, edge, (edge[0], edge[1] - 60))
    page.keyboard.up("Alt")
    places = "new Set(plane.nodes.filter((one) => one.text === 'First').map((one) => one.y)).size"
    ck.keeps(DRIVE, page, f"plane.nodes.length === 8 && {places} === 2", "a frame dragged with Alt left with its cards")
    page.keyboard.press("Control+z")
    ck.keeps(DRIVE, page, "plane.nodes.length === 4", "the copied frame taken back by undo")
    page.locator('.over:visible button[aria-label="Ungroup"]').click()
    ck.keeps(DRIVE, page, "plane.nodes.length === 3 && plane.edges.length === 1", "everything left when the frame goes")
    page.keyboard.press("Escape")
    page.mouse.click(*center(node_of(page, "Second")))
    page.locator('.over:visible button[aria-label="Duplicate"]').click()
    ck.keeps(DRIVE, page, "plane.nodes.filter((one) => one.text === 'Second').length === 2", "a copy of the card")
    page.keyboard.press("Control+z")
    ck.keeps(DRIVE, page, "plane.nodes.length === 3", "the copy taken back by undo")
    page.reload()
    DRIVE.ready(page)
    for words in ("First", "Second", "Bare words"):
        DRIVE.check(page.locator(".canvas:visible .node", has_text=words).count() == 1, f"{words!r} is gone after a restart")
    DRIVE.shot(page, "cards")
@DRIVE.part(**kit.DESK)
def menus(page) -> None:
    ck.board(DRIVE, page, ck.card("a", "one", -300, -60), ck.card("b", "two", 120, 0), ck.card("c", "three", -60, 200))
    rows = page.locator("[role=menu] [role=menuitem]")
    page.keyboard.press("Control+a")
    page.locator('.over:visible button[aria-label="More"]').click()
    rows.filter(has_text="Arrange").first.click()
    rows.filter(has_text="Align left").first.click()
    ck.keeps(DRIVE, page, "new Set(plane.nodes.map((one) => one.x)).size === 1", "the cards lined up on their left")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.mouse.click(*ck.middle(page, 400, -300), button="right")
    for name in ("Card", "Frame", "Fit the canvas", "Export as PDF"):
        DRIVE.check(rows.filter(has_text=name).count(), f"the menu of the bare canvas has no {name}")
    page.keyboard.press("Escape")
    printed = ck.printed(DRIVE, page)
    DRIVE.check("<svg" in printed and "three" in printed, "the printed canvas does not hold its cards")
@DRIVE.part(**{**kit.DESK, "has_touch": True})
def caret(page) -> None:
    words = "**Migration** and the plan for them"
    ck.board(DRIVE, page, ck.card("t", words, -200, -40, 320, 80))
    bold = page.locator('.node[data-id="t"] strong').first.bounding_box()
    page.mouse.dblclick(bold["x"] + bold["width"] + 60, center(bold)[1])
    page.locator(WRITING).wait_for()
    page.keyboard.type("!")
    page.keyboard.press("Escape")
    ck.keeps(DRIVE, page, "plane.nodes[0].text.includes('!')", "the key typed into the card")
    text = ck.saved(page)["nodes"][0]["text"]
    at = text.index("!")
    DRIVE.check(text.replace("!", "") == words, f"a key typed into a card just opened wrote over its words: {text!r}")
    DRIVE.check(len("**Migration**") <= at < len(words) - 4, f"the caret is not where the card was double clicked: {text!r}")
    page.keyboard.press("Escape")
    box = ck.node(page, "t")
    for _ in range(2):
        page.touchscreen.tap(box["x"] + 40, center(box)[1])
    page.locator(WRITING).wait_for()
    page.keyboard.type("?")
    page.keyboard.press("Escape")
    ck.keeps(DRIVE, page, "plane.nodes[0].text.includes('?')", "the key typed after two taps")
    text = ck.saved(page)["nodes"][0]["text"]
    DRIVE.check(text.replace("!", "").replace("?", "") == words, f"two quick taps and a key wrote over a word: {text!r}")
@DRIVE.part(**kit.DESK)
def words_from_outside(page) -> None:
    ck.board(DRIVE, page, ck.card("t", "The plan", -200, -40), ck.card("s", "Beside it", 200, -40))
    page.locator('.node[data-id="t"]').dblclick()
    page.locator(WRITING).wait_for()
    page.keyboard.press("Control+End")
    page.keyboard.type(" mistyped")
    ck.keeps(DRIVE, page, "plane.nodes[0].text === 'The plan mistyped'", "the words typed into the card")
    page.locator('.cluster:visible button[aria-label="Undo"]').click()
    page.locator(WRITING, has_not_text="mistyped").click()
    page.keyboard.press("Control+End")
    page.keyboard.type("!")
    ck.keeps(DRIVE, page, "plane.nodes[0].text === 'The plan!'", "a key after an undo beside the open card")
@DRIVE.part(**kit.DESK)
def pictures(page) -> None:
    ck.board(DRIVE, page, {"id": "gone", "type": "file", "file": "gone.png", "x": -500, "y": -300, "width": 160, "height": 120})
    page.locator(".canvas .node .missing").wait_for()
    drawn = [base64.b64encode(kit.png(40 + at, 30, (60 * at, 120, 200))).decode() for at in range(3)]
    page.evaluate(PASTE, drawn)
    DRIVE.wait_for(page, f"{LOADED} === 3", "three pasted pictures")
    boxes = [one.bounding_box() for one in page.locator(".canvas:visible img.picture").all()]
    tops = sorted(boxes, key=lambda one: one["y"])
    DRIVE.check(
        all(above["y"] + above["height"] <= below["y"] + 1 for above, below in zip(tops, tops[1:])),
        "pictures pasted together lie over one another",
    )
    ck.keeps(DRIVE, page, "plane.nodes.length === 4", "the pictures in the file")
    page.reload()
    DRIVE.ready(page)
    DRIVE.wait_for(page, f"{LOADED} === 3", "the pictures after a restart")
@DRIVE.part(**kit.DESK)
def windows(page) -> None:
    ck.board(DRIVE, page, *(ck.card(f"c{at}", f"Card {at}", -400 + at * 260, 0) for at in range(3)))
    other = page.context.new_page()
    DRIVE.open(other)
    other.evaluate("(path) => window.ordenApp.workspace.openEntry(path, { activate: true })", "/Notes/Board.canvas")
    ck.ready(DRIVE, other, "canvas")
    page.mouse.dblclick(*center(ck.node(page, "c0")))
    page.locator(WRITING).wait_for()
    page.keyboard.press("End")
    page.keyboard.type(" here", delay=20)
    held = ck.node(other, "c2")
    ck.drag(other, (held["x"] + 12, held["y"] + 12), (held["x"] + 12, held["y"] + 212), steps=20)
    page.keyboard.type(" and more", delay=20)
    page.keyboard.press("Escape")
    for name, one in (("first", page), ("second", other)):
        ck.keeps(
            DRIVE, one,
            "plane.nodes[0].text === 'Card 0 here and more' && plane.nodes[2].y > 100",
            f"both windows' edits in the {name} window",
        )
        one.locator(".canvas:visible .node", has_text="Card 0 here and more").wait_for()
        DRIVE.check(ck.node(one, "c2")["y"] > held["y"] + 100, f"the {name} window does not show the card moved")
BESIDE = """() => {
  const at = (one) => { const { x, y, width, height } = one.getBoundingClientRect(); return { x, y, end: x + width, foot: y + height, middle: x + width / 2, line: y + height / 2 } }
  const near = (name) => [...document.querySelectorAll(name)].filter((one) => one.getClientRects().length).map(at)
  const keys = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--keyboard')) || 0
  return { bar: near('.over .bar')[0], keys: near('.over .bar button'), text: near('.node')[0], foot: Math.min(innerHeight - keys, ...near('.orden-bar.docked').map((one) => one.y)) }
}"""
def beside(page, where: str) -> None:
    page.wait_for_timeout(350)
    seen = page.evaluate(BESIDE)
    bar, keys, text = seen["bar"], seen["keys"], seen["text"]
    off = max(abs(one["line"] - bar["line"]) for one in keys)
    DRIVE.check(off < 0.6, f"{where}: a key stands {off}px off the middle of the bar")
    ends = keys[0]["x"] - bar["x"], bar["end"] - keys[-1]["end"]
    DRIVE.check(abs(ends[0] - ends[1]) < 0.6, f"{where}: the bar leaves {ends} at its ends")
    DRIVE.check(abs(bar["x"] - text["x"]) < 1 or min(bar["x"], page.viewport_size["width"] - bar["end"]) < 8.6, f"{where}: the bar begins at {bar['x']}, the text at {text['x']}")
    DRIVE.check(abs(text["y"] - bar["foot"] - 8) < 1.6, f"{where}: {text['y'] - bar['foot']}px between the bar and the text")
    DRIVE.check(0 <= bar["y"] and bar["foot"] <= seen["foot"] and text["foot"] <= seen["foot"], f"{where}: the keyboard at {seen['foot']} covers {seen}")
WORDS = "Photosynthesis turns light into sugar inside the green parts of a leaf"
def key(page, name: str) -> None:
    page.locator(f':is(.over, .orden-layer.panel) button[aria-label="{name}"]:visible').click()
def written(page, kind: str) -> None:
    (ck.board if kind == "canvas" else ck.notebook)(DRIVE, page)
    ck.still(DRIVE, page)
    page.keyboard.press("w")
    page.mouse.click(*ck.middle(page, -420, -150))
    page.keyboard.type(f"{WORDS}, ")
    beside(page, f"writing on a {kind}")
    DRIVE.shot(page, kind)
    key(page, "Size")
    for size in ("XL", "S", "L"):
        key(page, size)
    key(page, "Size")
    key(page, "Bold")
    page.keyboard.type("every day")
    page.keyboard.press("Escape")
    ck.keeps(DRIVE, page, "plane.nodes.some((one) => one.text === '%s, **every day**')" % WORDS, "bold words after the key of the bar")
    beside(page, f"a picked text on a {kind}")
    words = "plane.nodes.find((one) => one.text)"
    tall = next(one["height"] for one in ck.saved(page)["nodes"] if one.get("text"))
    box = page.locator(".node:visible").first.bounding_box()
    side = box["x"] + box["width"], box["y"] + box["height"] / 2
    ck.drag(page, side, (side[0] - box["width"] / 2, side[1]))
    ck.keeps(DRIVE, page, f"!plane.orden.hug && {words}.height > {tall} && Object.values(plane.orden.sizes).join() === '24'", "the text broken into more lines by its side, as large as before")
    page.keyboard.press("Control+z")
    ck.keeps(DRIVE, page, f"plane.orden.hug[{words}.id] >= {words}.width", "a text as wide as its words again")
    key(page, "Colour")
    for tint in (1, 4, 5):
        key(page, f"Colour {tint}")
    page.keyboard.press("Escape")
    ck.keeps(DRIVE, page, f"{words}.color === '5'", "the last colour tried")
    page.keyboard.press("Control+z")
    ck.keeps(DRIVE, page, f"!{words}.color", "the colour before the picker was opened")
    key(page, "Italic")
    page.keyboard.press("Escape")
    ck.keeps(DRIVE, page, "plane.nodes.some((one) => one.text?.startsWith('*Photo'))", "a picked text slanted whole")
    DRIVE.shot(page, f"{kind}-picked")
SPOTS = """() => {
  const node = [...document.querySelectorAll('.node')].find((one) => one.getClientRects().length)
  const { left, top, width } = node.getBoundingClientRect()
  const scale = width / parseFloat(getComputedStyle(node).width)
  const walk = document.createTreeWalker(node.querySelector('.cm-content, .card'), NodeFilter.SHOW_TEXT)
  const spots = []
  for (let one = walk.nextNode(); one; one = walk.nextNode())
    if (!one.parentElement.closest('.orden-fence-controls')) for (const { 0: word, index } of one.data.matchAll(/[\\w,.]+/g)) {
      const range = document.createRange()
      range.setStart(one, index)
      range.setEnd(one, index + word.length)
      const at = range.getClientRects()[0]
      if (at?.width) spots.push([word, Math.round((at.left - left) / scale), Math.round((at.top + at.height / 2 - top) / scale)])
    }
  return spots
}"""
ROWS = f"# Head\n\nTwo  gaps \n  {WORDS}\n\n\n- one\n\n- {WORDS}\n  - `code` and **bold**\n\n1. first\n\n- [x] done\n\n> said\n\n| a | b |\n| - | - |\n| c | d |\n\n```\nword\n```\n\nend"
MARKS = "x ==y== H~2~O z^2^ v\n\n---\n\n- - in\n\nw\n\n    far\n\nend"
def one_layout(page, kind: str, rows: str) -> None:
    (ck.board if kind == "canvas" else ck.notebook)(DRIVE, page, name=f"{kind} {len(rows)}")
    page.locator('.cluster:visible button[aria-label="Text"]').first.click()
    page.mouse.click(*ck.middle(page, -60, -100))
    page.locator(".node:visible .cm-content").wait_for()
    page.keyboard.insert_text(rows)
    for name in ("Left", "Centre"):
        key(page, name)
    ck.still(DRIVE, page)
    writing = page.evaluate(SPOTS)
    page.keyboard.press("Escape")
    page.locator(".node:visible .cm-content").wait_for(state="detached")
    done = page.evaluate(SPOTS)
    moved = [(one, two) for one, two in zip(writing, done) if one[0] != two[0] or abs(one[1] - two[1]) > 1 or abs(one[2] - two[2]) > 1]
    DRIVE.check(len(writing) == len(done) and not moved, f"{kind}: {len(writing)} words while writing and {len(done)} after, moved: {moved[:6]}")
    box = page.locator(".node:visible").first.bounding_box()
    DRIVE.check(box["x"] >= 0 and box["x"] + box["width"] <= page.viewport_size["width"], f"{kind}: the text stands at {box}")
@DRIVE.part(**kit.DESK)
def layout(page) -> None:
    for kind, rows in itertools.product(("canvas", "notebook"), (ROWS, MARKS)):
        one_layout(page, kind, rows)
@DRIVE.part(**kit.PHONE)
def layout_on_phone(page) -> None:
    for kind, rows in itertools.product(("canvas", "notebook"), (ROWS, MARKS)):
        one_layout(page, kind, rows)
@DRIVE.part(**kit.DESK)
def text_on_canvas(page) -> None:
    written(page, "canvas")
    page.keyboard.press("Escape")
    page.keyboard.press("w")
    page.mouse.click(*ck.middle(page, 200, 0))
    page.locator(WRITING).wait_for()
    page.keyboard.type("top" + "\n" * 200 + "end")
    ck.keeps(DRIVE, page, "plane.nodes.some((one) => /^top\\s+end$/.test(one.text))", "the words after many blank lines")
@DRIVE.part(**kit.DESK)
def text_in_notebook(page) -> None:
    written(page, "notebook")
@DRIVE.part(**kit.PHONE)
def text_on_phone(page) -> None:
    ck.notebook(DRIVE, page)
    was = ck.still(DRIVE, page)
    page.locator('.cluster:visible button[aria-label="Text"]').first.tap()
    page.touchscreen.tap(*ck.middle(page, -100, 120))
    page.locator(".pages:visible .node .cm-content").wait_for()
    page.evaluate(kit.KEYBOARD, 320)
    page.keyboard.type(WORDS)
    beside(page, "writing on a phone")
    DRIVE.check(ck.camera(page)["scale"] > was["scale"] * 1.2, f"the page is at {ck.camera(page)} while writing, and was at {was}")
    DRIVE.shot(page, "phone")
    page.keyboard.press("Escape")
    page.evaluate(kit.KEYBOARD, 0)
    DRIVE.check(ck.still(DRIVE, page) == was, f"after writing the page is at {ck.camera(page)}, and was at {was}")
    beside(page, "a picked text on a phone")
    DRIVE.shot(page, "phone-picked")
CARET = """() => {
  const caret = [...document.querySelectorAll('.node .cm-cursor-primary')].at(-1).getBoundingClientRect()
  const range = document.createRange()
  range.selectNodeContents([...document.querySelectorAll('.node .cm-line')].at(-1))
  return Math.abs(caret.left - range.getBoundingClientRect().right)
}"""
PANEL = """() => {
  const panel = document.querySelector('.orden-layer.panel')
  const { left, top, right, bottom } = panel.getBoundingClientRect()
  const seen = (x, y) => panel.contains(document.elementFromPoint(x, y))
  const bars = [...document.querySelectorAll('.orden-bar.docked')].filter((one) => one.checkVisibility()).map((one) => one.getBoundingClientRect().bottom)
  return bottom <= Math.min(innerHeight, ...bars) && [left + 9, (left + right) / 2, right - 9].every((x) => seen(x, top + 9) && seen(x, bottom - 9))
}"""
def whole(page, where: str) -> None:
    page.locator(".orden-layer.panel").wait_for()
    DRIVE.wait_for(page, f"({PANEL})()", f"{where}: what the key opened whole and above the page")
def opened(page, kind: str, touch: bool) -> None:
    (ck.board if kind == "canvas" else ck.notebook)(DRIVE, page)
    page.locator('.cluster:visible button[aria-label="Text"]').first.click()
    page.mouse.click(*ck.middle(page, -60, 60))
    page.locator(".node:visible .cm-content").wait_for()
    if touch:
        page.evaluate(kit.KEYBOARD, 320)
    page.keyboard.type("Herons stand\nstill")
    for name in ("Left", "Centre", "Right"):
        key(page, name)
        DRIVE.wait_for(page, f"({CARET})() < 2", f"{kind}: the caret at the end of the words after a press on {name}")
    key(page, "Colour")
    whole(page, f"{kind}, the colours")
    for tint in ("Colour 4", "The ink of the page"):
        key(page, tint)
        real = page.locator(f'.orden-layer.panel button[aria-label="{tint}"]').evaluate("(one) => getComputedStyle(one, '::after').backgroundColor")
        if tint == "Colour 4":
            key(page, "Another colour")
            whole(page, f"{kind}, another colour")
        DRIVE.wait_for(page, f"getComputedStyle(document.querySelector('.picker .chosen')).backgroundColor === '{real}'", f"{kind}: the picker at {tint}, {real}")
        marked = page.locator(".orden-layer.panel .dot.on").evaluate_all("(dots) => dots.map((one) => one.title)")
        DRIVE.check(marked == [tint], f"{kind}: marked as chosen are {marked}, not {tint}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    if touch:
        page.evaluate(kit.KEYBOARD, 0)
    more = page.locator('.over button[aria-label="More"]:visible')
    more.click()
    page.locator("[role=menu]").first.hover()
    menu, at = page.locator("[role=menu]").first.bounding_box(), more.bounding_box()
    if not touch:
        DRIVE.check(abs(menu["x"] - at["x"]) < 9, f"{kind}: the menu of More opens at {menu['x']}, its key is at {at['x']}")
    page.keyboard.press("Escape")
    ck.surface(page).focus()
    pen = page.locator(".cluster:visible button.pen").first
    pen.click()
    pen.click()
    whole(page, f"{kind}, the pen")
@DRIVE.part(**kit.DESK)
def long_text(page) -> None:
    seen = "((at) => at?.top > 40 && at.bottom < innerHeight - 100)([...document.querySelectorAll('.node .cm-cursor-primary')].at(-1)?.getBoundingClientRect())"
    for kind in ("canvas", "notebook"):
        (ck.board if kind == "canvas" else ck.notebook)(DRIVE, page, name=f"Long {kind}")
        ck.still(DRIVE, page)
        page.locator('.cluster:visible button[aria-label="Text"]').first.click()
        page.mouse.click(*ck.middle(page, -300, -120))
        writing = page.locator(".node .cm-content:visible")
        writing.wait_for()
        page.keyboard.insert_text("\n".join(f"{'#' * (at % 4)} row {at} birds stand in the shallow water of the evening and wait for fish" for at in range(80)))
        for name in ("Control+Home", "Control+End", "PageUp", "Control+Home", "Control+z", "Control+Shift+z"):
            page.keyboard.press(name)
            DRIVE.waited(page, seen, f"{kind}: the caret in sight after {name}")
        page.keyboard.press("Control+End")
        key(page, "Size")
        for size in ("XL", "M"):
            key(page, size)
            ck.still(DRIVE, page)
            DRIVE.waited(page, seen, f"{kind}: the caret in sight at the size {size}")
        key(page, "Size")
        page.keyboard.press("Control+Home")
        view = ck.still(DRIVE, page)
        words, pane = writing.bounding_box(), ck.surface(page).bounding_box()
        for low in (60, pane["height"] / 2, pane["height"] - 20):
            page.mouse.click(words["x"] + 20, pane["y"] + low)
            DRIVE.check(ck.still(DRIVE, page) == view, f"{kind}: a press on words in sight moves the view")
        page.keyboard.press("Control+a")
        page.keyboard.insert_text("\n".join([*(f"row {at} birds stand in the shallow water" for at in range(30)), "", "| a | b |", "| - | - |", *(f"| c{at} | d |" for at in range(60)), "", "end"]))
        for _ in range(53):
            page.keyboard.press("ArrowUp")
        page.keyboard.type("typed ")
        cell = "((cell, at) => cell?.textContent === 'c8typed ' && at.top > 40 && at.bottom < innerHeight - 100)(document.activeElement.closest('td'), document.activeElement.getBoundingClientRect())"
        DRIVE.waited(page, cell, f"{kind}: the cell of a long table in sight, with the words typed in it")
@DRIVE.part(**kit.DESK)
def openings(page) -> None:
    for kind in ("canvas", "notebook"):
        opened(page, kind, False)
@DRIVE.part(**kit.PHONE)
def openings_on_phone(page) -> None:
    for kind in ("canvas", "notebook"):
        opened(page, kind, True)
raise SystemExit(DRIVE.play("cards are made, joined, grouped, written in and kept on a canvas"))
