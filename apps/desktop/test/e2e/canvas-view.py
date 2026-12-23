import canvas_kit as ck
import kit
from harness import Drive

DRIVE = Drive(__file__)
PAD = """async ([x, y]) => {
  const at = document.elementFromPoint(x, y)
  for (let step = 0; step < 30; step += 1) {
    const deltaY = step === 12 ? 100 : 4.25 + step * 0.5
    at.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaX: 0.5, deltaY }))
    await new Promise((done) => setTimeout(done, 16))
  }
}"""
SHARP = """(() => {
  const shown = [...document.querySelectorAll('.node[data-id="p"] .pdf canvas')]
    .filter((one) => !one.classList.contains('close') || one.classList.contains('there')).at(-1)
  return !!shown && shown.width / (shown.getBoundingClientRect().width * devicePixelRatio) > 0.95
})()"""
MENU = "[role=menu] [role=menuitem]"
def center(box) -> ck.Spot:
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
def notches(page, count: int, way: int = -100) -> None:
    for _ in range(count):
        page.mouse.wheel(0, way)
        DRIVE.settled(page)
def zoomed(page, was: float, bigger: bool, what: str) -> float:
    now = ck.still(DRIVE, page)["scale"]
    DRIVE.check(now > was * 1.15 if bigger else now < was / 1.15, f"{what} went from {was} to {now}")
    return now
def moved(was: dict, now: dict) -> float:
    return abs(now["x"] - was["x"]) + abs(now["y"] - was["y"])
@DRIVE.part(**kit.DESK)
def wheel(page) -> None:
    ck.board(DRIVE, page, ck.card("c", "Under the pointer", -300, 100))
    start = center(ck.node(page, "c"))
    page.mouse.move(*start)
    before = ck.camera(page)
    notches(page, 2)
    zoomed(page, before["scale"], True, "two notches of a wheel turned up")
    now = center(ck.node(page, "c"))
    DRIVE.check(abs(now[0] - start[0]) + abs(now[1] - start[1]) < 4, f"the wheel's zoom left the pointer: {start} to {now}")
    page.locator('.cluster:visible button[aria-label="Actual size"]').click()
    DRIVE.wait_for(page, "!document.querySelector('.cluster button.actual')", "the zoom back at 100%")
    page.mouse.move(*start)
    before = ck.still(DRIVE, page)
    page.evaluate(PAD, list(start))
    after = ck.still(DRIVE, page)
    DRIVE.check(after["scale"] == before["scale"], "a touchpad's scroll with two fingers zoomed the canvas")
    DRIVE.check(after["y"] < before["y"] - 200, "a touchpad's scroll with two fingers did not move the canvas")
    page.mouse.wheel(120, 0)
    DRIVE.check(ck.still(DRIVE, page)["x"] < after["x"] - 50, "a sideways wheel did not move the canvas sideways")
    page.mouse.click(*ck.middle(page))
    page.keyboard.press("Control+Alt+0")
    ck.still(DRIVE, page)
    page.mouse.move(*center(ck.node(page, "c")))
    notches(page, 14, 100)
    zoomed(page, 1, False, "a wheel turned down")
    DRIVE.shot(page, "far")
@DRIVE.part(**kit.DESK)
def right_button(page) -> None:
    for kind, tools in (("canvas", "vde"), ("pages", "vde")):
        if kind == "canvas":
            ck.board(DRIVE, page, ck.card("c", "A card", 100, 0))
        else:
            ck.notebook(DRIVE, page)
        start = ck.middle(page, -100, -50)
        page.mouse.move(*start)
        page.keyboard.down("Control")
        notches(page, 4)
        page.keyboard.up("Control")
        for key in tools:
            page.keyboard.press(key)
            before = ck.still(DRIVE, page)
            ck.drag(page, start, (start[0] - 140, start[1] - 90), button="right")
            after = ck.still(DRIVE, page)
            DRIVE.check(moved(before, after) > 100, f"[{kind} {key}] a drag with the right button did not move the view")
            DRIVE.check(not page.locator(MENU).count(), f"[{kind} {key}] a drag with the right button left a menu open")
            page.mouse.click(*start, button="right")
            page.locator(MENU).first.wait_for()
            DRIVE.check(ck.still(DRIVE, page) == after, f"[{kind} {key}] a right click moved the view")
            page.keyboard.press("Escape")
            page.locator(MENU).first.wait_for(state="detached")
            ck.drag(page, start, (start[0] + 140, start[1] + 90), button="right")
        page.keyboard.press("v")
@DRIVE.part(**{**kit.DESK, "has_touch": True})
def fingers(page) -> None:
    for kind in ("canvas", "pages"):
        if kind == "canvas":
            ck.board(DRIVE, page, ck.card("c", "A card", -100, -50))
        else:
            ck.notebook(DRIVE, page)
        left, right = ck.middle(page, -60, 100), ck.middle(page, 60, 100)
        was = ck.still(DRIVE, page)["scale"]
        ck.fingers(page, (left, (left[0] - 80, left[1])), (right, (right[0] + 80, right[1])))
        now = zoomed(page, was, True, f"[{kind}] two fingers going apart")
        ck.wire(page).send(
            "Input.synthesizePinchGesture",
            {"x": left[0], "y": left[1], "scaleFactor": 0.5, "gestureSourceType": "mouse"},
        )
        zoomed(page, now, False, f"[{kind}] a trackpad's pinch")
        DRIVE.check(page.evaluate("() => visualViewport.scale") == 1, f"[{kind}] the pinch zoomed the window itself")
    page.evaluate("() => window.ordenApp.workspace.openEntry('/Notes/Board.canvas', { activate: true })")
    ck.ready(DRIVE, page, "canvas")
    page.keyboard.press("Control+Alt+0")
    ck.still(DRIVE, page)
    left, right = ck.middle(page, -80, 0), ck.middle(page, 80, 0)
    ck.fingers(page, (left, (left[0] + 30, left[1] - 70)), (right, (right[0] - 30, right[1] + 70)))
    turned = "document.querySelector('.canvas .turned').style.transform"
    DRIVE.waited(page, f"{turned}.includes('rotate')", "two fingers to turn the canvas")
    page.keyboard.press("Control+Alt+r")
    DRIVE.waited(page, f"!{turned}", "the canvas to stand upright again")
    ck.board(DRIVE, page, ck.card("a", "one", -300, -50), ck.card("b", "two", 100, -50), name="Taps")
    for id in ("a", "b"):  # noqa: A001
        page.mouse.click(*center(ck.node(page, id)))
        page.keyboard.press("Delete")
    page.locator(".canvas:visible .node").first.wait_for(state="detached")
    for _ in range(3):
        page.touchscreen.tap(*ck.middle(page, 0, 200))
    ck.keeps(DRIVE, page, "plane.nodes.length === 1", "three quick taps to undo once")
@DRIVE.part(**kit.DESK)
def view_kept(page) -> None:
    ck.board(DRIVE, page, ck.card("c", "A card", -100, -50))
    page.mouse.move(*ck.middle(page))
    notches(page, 3)
    zoomed(page, 1, True, "three notches")
    page.mouse.wheel(120, 0)
    board = ck.still(DRIVE, page)
    ck.notebook(DRIVE, page)
    page.mouse.move(*ck.middle(page))
    page.keyboard.down("Control")
    notches(page, 3)
    page.keyboard.up("Control")
    page.mouse.wheel(0, 200)
    book = ck.still(DRIVE, page)
    for when in ("after another tab", "after a restart"):
        for kind, name, was in (("canvas", "Board.canvas", board), ("pages", "Book.pages", book)):
            page.evaluate("(path) => window.ordenApp.workspace.openEntry(path, { activate: true })", f"/Notes/{name}")
            ck.ready(DRIVE, page, kind)
            now = ck.still(DRIVE, page)
            DRIVE.check(moved(was, now) < 3 and abs(was["scale"] - now["scale"]) < 0.01, f"{name} {when}: {was} is now {now}")
        if when == "after another tab":
            page.reload()
            DRIVE.ready(page)
@DRIVE.part(**{**kit.DESK, "device_scale_factor": 2})
def sharp(page) -> None:
    kit.put(page, "/Notes/Paper.pdf", kit.pdf([["Sharp words"]]), "application/pdf")
    ck.board(DRIVE, page, {"id": "p", "type": "file", "file": "Paper.pdf", "x": -150, "y": -210, "width": 300, "height": 420})
    DRIVE.waited(page, SHARP, "the PDF card as sharp as the screen")
    page.mouse.move(*center(ck.node(page, "p")))
    notches(page, 9)
    zoomed(page, 1, True, "nine notches")
    DRIVE.waited(page, SHARP, "the PDF card sharp close up")
    DRIVE.shot(page, "sharp")
raise SystemExit(DRIVE.play("a wheel, a touchpad, the right button and fingers move a canvas and a notebook, and the view is kept"))
