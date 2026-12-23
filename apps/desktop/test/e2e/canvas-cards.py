import base64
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
raise SystemExit(DRIVE.play("cards are made, joined, grouped, written in and kept on a canvas"))
