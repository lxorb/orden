import io
from PIL import Image
import canvas_kit as ck
import kit
from harness import Drive

DRIVE = Drive(__file__)
TOUCH = {**kit.DESK, "has_touch": True}
TAIL = """(points) => {
  const on = [...document.querySelectorAll('.canvas, .pages')].find((one) => one.getClientRects().length)
  points.forEach(([clientX, clientY], at) => {
    const last = at === points.length - 1
    on.dispatchEvent(new PointerEvent(at === 0 ? 'pointerdown' : last ? 'pointerup' : 'pointermove', {
      bubbles: true, cancelable: true, pointerId: 77, pointerType: 'pen', clientX, clientY,
      button: at === 0 || last ? 5 : -1, buttons: last ? 0 : 32, pressure: last ? 0 : 0.5,
    }))
  })
}"""
def both(page):
    for kind in ("canvas", "pages"):
        if kind == "canvas":
            ck.board(DRIVE, page)
        else:
            ck.notebook(DRIVE, page)
        yield kind
def line(page, down: float = 0) -> tuple[ck.Spot, ck.Spot]:
    return ck.middle(page, -100, down - 20), ck.middle(page, 100, down + 20)
def ring(page, wide: float = 160, tall: float = 70) -> list[ck.Spot]:
    corners = ((-1, -0.7), (0, -1), (1, -0.7), (1, 0.7), (0, 1), (-1, 0.7), (-1, -0.6))
    return [ck.middle(page, x * wide, y * tall) for x, y in corners]
def black(page) -> float:
    shades = Image.open(io.BytesIO(ck.surface(page).screenshot())).convert("L").histogram()
    return sum(shades[:20]) / sum(shades)
def first_point(page) -> tuple[float, float]:
    points = ck.saved(page)["orden"]["ink"][0]["points"]
    return points[0], points[1]
def choose(page, setting: str, answer: str) -> None:
    page.evaluate("() => window.ordenApp.settings.show('editor')")
    select = page.get_by_label(setting, exact=True).first
    select.click()
    page.get_by_role("option", name=answer, exact=True).first.click()
    page.keyboard.press("Escape")
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    ck.surface(page).focus()
    DRIVE.settled(page)
@DRIVE.part(**kit.DESK)
def by_mouse(page) -> None:
    for kind in both(page):
        start, end = line(page)
        page.keyboard.press("d")
        ck.drag(page, start, end)
        ck.strokes(DRIVE, page, 1, f"[{kind}] a line drawn")
        DRIVE.check(black(page) < 0.1, f"[{kind}] one line turned the surface black")
        points = ck.saved(page)["orden"]["ink"][0]["points"]
        scale = ck.camera(page)["scale"]
        reach = ((points[-6] - points[0]) * scale, (points[-5] - points[1]) * scale)
        DRIVE.check(abs(reach[0] - 200) < 4 and abs(reach[1] - 40) < 4, f"[{kind}] the line does not end where it was let go: {reach}")
        page.keyboard.press("e")
        across = ck.middle(page, 60, -100), ck.middle(page, -60, 100)
        page.keyboard.down("Shift")
        ck.drag(page, *across, steps=1)
        page.keyboard.up("Shift")
        ck.strokes(DRIVE, page, 2, f"[{kind}] a hole cut by one quick pass with Shift")
        page.locator('.cluster:visible button[aria-label="Undo"]').click()
        ck.strokes(DRIVE, page, 1, f"[{kind}] the line whole again after one undo")
        ck.drag(page, *across, steps=1)
        ck.strokes(DRIVE, page, 0, f"[{kind}] the whole line gone by the eraser as it comes")
        page.keyboard.press("Control+z")
        was = first_point(page)
        page.keyboard.press("q")
        ck.drag(page, *ring(page), steps=4)
        ck.drag(page, ck.middle(page), ck.middle(page, 0, 90))
        ck.keeps(DRIVE, page, f"plane.orden.ink[0].points[1] > {was[1] + 20}", f"[{kind}] what the lasso caught moved")
        page.keyboard.press("Delete")
        ck.strokes(DRIVE, page, 0, f"[{kind}] what the lasso caught deleted")
        page.keyboard.press("d")
        page.mouse.click(*ck.middle(page, 0, -120))
        ck.strokes(DRIVE, page, 1, f"[{kind}] a dot left by a click")
        DRIVE.shot(page, f"dot-{kind}")
@DRIVE.part(**kit.DESK)
def pen_button(page) -> None:
    for kind in both(page):
        across = ck.middle(page, 0, -80), ck.middle(page, 0, 80)
        choose(page, "Pen button", "Eraser")
        page.keyboard.press("d")
        ck.pen(page, *line(page))
        ck.strokes(DRIVE, page, 1, f"[{kind}] a line written by the pen")
        ck.pen(page, *across, held=True)
        ck.strokes(DRIVE, page, 0, f"[{kind}] the line rubbed out with the button held")
        choose(page, "Pen button", "Lasso")
        ck.pen(page, *line(page))
        was = first_point(page)
        ck.pen(page, *ring(page), held=True)
        ck.pen(page, ck.middle(page), ck.middle(page, 0, 90))
        ck.keeps(DRIVE, page, f"plane.orden.ink[0].points[1] > {was[1] + 20}", f"[{kind}] what the held pen caught moved")
        ck.strokes(DRIVE, page, 1, f"[{kind}] nothing drawn while the lasso caught and moved")
        page.evaluate(TAIL, [ck.middle(page, 0, y) for y in range(10, 171, 20)])
        ck.strokes(DRIVE, page, 0, f"[{kind}] the line rubbed out by the pen's other end")
        choose(page, "Pen button", "Pan")
        view = ck.still(DRIVE, page)
        ck.pen(page, ck.middle(page), ck.middle(page, 0, -90), held=True)
        DRIVE.check(ck.still(DRIVE, page) != view, f"[{kind}] the button set to pan did not move the view")
        ck.strokes(DRIVE, page, 0, f"[{kind}] nothing drawn while panning")
        choose(page, "Pen button", "None")
        ck.pen(page, *line(page), held=True)
        ck.strokes(DRIVE, page, 1, f"[{kind}] a line written with the button held, which now does nothing")
@DRIVE.part(**TOUCH)
def hand_rests(page) -> None:
    for kind in both(page):
        page.keyboard.press("d")
        ck.pen(page, *line(page, -150))
        ck.strokes(DRIVE, page, 1, f"[{kind}] the first line")
        page.wait_for_timeout(700)
        before = ck.still(DRIVE, page)
        palm, heel = ck.middle(page, 60, 100), ck.middle(page, 130, 110)
        ck.touch(page, "touchStart", palm)
        ck.touch(page, "touchStart", palm, heel)
        for step in range(1, 8):
            ck.touch(page, "touchMove", (palm[0] - step * 3, palm[1]), (heel[0] + step * 4, heel[1] + step * 5))
        ck.pen(page, *line(page, -80))
        for step in range(1, 8):
            ck.touch(page, "touchMove", (palm[0] + step * 9, palm[1] - step * 9), (heel[0] - step * 8, heel[1] + step * 6))
        ck.touch(page, "touchEnd")
        DRIVE.check(ck.still(DRIVE, page) == before, f"[{kind}] a hand resting on the glass while the pen writes moved the view")
        ck.strokes(DRIVE, page, 2, f"[{kind}] two lines and nothing drawn by the hand")
        chosen = page.locator(".cluster:visible button.pen").first.bounding_box()
        tip = chosen["x"] + chosen["width"] / 2, chosen["y"] + chosen["height"] / 2
        panel = page.locator(".orden-layer.panel:visible")
        for _ in range(3):
            if not panel.count():
                ck.pen(page, tip)
                page.wait_for_timeout(300)
        panel.wait_for()
        ck.nib(page, "mouseMoved", tip)
        ck.touch(page, "touchStart", ck.middle(page, 0, -150))
        ck.touch(page, "touchEnd")
        page.wait_for_timeout(500)
        DRIVE.check(panel.count() == 1, f"[{kind}] a hand landing beside the pen closed the panel the pen had opened")
        page.keyboard.press("Escape")
        panel.wait_for(state="detached")
        page.wait_for_timeout(700)
        ck.fingers(page, (ck.middle(page, 0, 100), ck.middle(page, 0, 10)))
        DRIVE.check(ck.still(DRIVE, page) != before, f"[{kind}] a finger beside a pen did not move the view")
        ck.strokes(DRIVE, page, 2, f"[{kind}] nothing drawn by the finger")
@DRIVE.part(**TOUCH)
def fingers_rub(page) -> None:
    for kind in both(page):
        page.keyboard.press("d")
        for down in (-60, 0, 60):
            ck.drag(page, *line(page, down))
        ck.strokes(DRIVE, page, 3, f"[{kind}] three lines")
        page.keyboard.press("e")
        was = ck.still(DRIVE, page)["scale"]
        ck.fingers(page, (ck.middle(page), ck.middle(page, -60, -20)), (ck.middle(page, 180, 40), ck.middle(page, 260, 60)))
        DRIVE.check(ck.still(DRIVE, page)["scale"] > was * 1.1, f"[{kind}] two fingers with the eraser in hand did not zoom")
        ck.strokes(DRIVE, page, 3, f"[{kind}] every line left by the two fingers that zoomed")
        ck.fingers(page, (ck.middle(page, 0, -200), ck.middle(page, 0, 200)))
        ck.keeps(DRIVE, page, "(plane.orden?.ink ?? []).length < 3", f"[{kind}] a line rubbed out by one finger")
@DRIVE.part(**kit.PHONE)
def phone_note(page) -> None:
    DRIVE.seed(page, "# Lecture\n\nThe proof goes like this\n\nand then it ends.")
    DRIVE.open_note(page, "Lecture")
    DRIVE.settled(page)
    page.locator(".cm-line", has_text="The proof").tap()
    DRIVE.wait_for(page, "getSelection().anchorOffset > 0 && document.activeElement.matches('.cm-content')", "the caret where the line was tapped")
    page.keyboard.press("End")
    page.evaluate("() => { const seen = window.ordenApp.viewport; seen.keyboard = 300; seen.typing = true }")
    page.locator('.orden-bar.docked button[aria-label="Handwriting"]').click()
    page.evaluate("() => { const seen = window.ordenApp.viewport; seen.keyboard = 0; seen.typing = false }")
    page.locator(".canvas:visible .cluster").wait_for()
    ck.fingers(page, (ck.middle(page, -80, -40), ck.middle(page, 80, 40)))
    ck.strokes(DRIVE, page, 1, "a line written by finger")
    DRIVE.open_note(page, "Lecture")
    note = page.evaluate("() => window.ordenApp.workspace.active.doc")
    DRIVE.check("The proof goes like this\n\n![[handwriting-" in note, f"the drawing is not under the line with the caret: {note!r}")
    DRIVE.check("and then it ends." in note, "the words under the caret are gone")
    page.locator(".orden-embed-file[data-kind=canvas]").first.tap()
    page.locator(".canvas:visible .cluster").wait_for()
    ck.strokes(DRIVE, page, 1, "the same drawing opened again from the note")
raise SystemExit(DRIVE.play("ink is written, rubbed out, caught and moved by mouse, pen and finger, on a canvas and in a notebook"))
