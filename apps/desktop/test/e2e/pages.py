import time
import canvas_kit as ck
import kit
from harness import Drive

DRIVE = Drive(__file__)
OUTLINE = "() => window.ordenApp.workspace.showPanel('outline')"
THUMB = ".navigator .page"
def counter(page, says: str) -> None:
    DRIVE.waited(page, f"document.querySelector('footer .page')?.textContent.trim() === '{says}'", f"the counter to say {says}")
def pages_on(page, count: int) -> None:
    page.evaluate(OUTLINE)
    page.locator(".navigator .add").wait_for()
    for at in range(count - page.locator(THUMB).count()):
        page.locator(".navigator .add").click()
    DRIVE.wait_for(page, f"document.querySelectorAll('{THUMB}').length === {count}", f"{count} pages in the list")
    ck.still(DRIVE, page)
def flick_up(page) -> None:
    began = time.time()
    x, y = ck.middle(page, 0, 100)
    for step in range(12):
        kind = "touchStart" if not step else "touchEnd" if step == 11 else "touchMove"
        points = [] if step == 11 else [{"x": x, "y": y - 20 * step, "id": 0}]
        ck.wire(page).send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points, "timestamp": began + step / 100})
def chosen(page, tool: str) -> None:
    page.locator(f'.cluster:visible button[aria-label="{tool}"]').tap()
    page.locator(f'.cluster:visible button[aria-label="{tool}"][aria-pressed="true"]').wait_for()
@DRIVE.part(**kit.DESK)
def book(page) -> None:
    ck.notebook(DRIVE, page)
    DRIVE.check(page.locator(".pages:visible .sheet").count() == 1, "a new notebook does not open with one page")
    page.locator('.cluster:visible button[aria-label="Page"]').click()
    page.locator('.template button[aria-label="Grid"]').click()
    page.locator(".template [role=radio]", has_text="Large").click()
    page.keyboard.press("Escape")
    pages_on(page, 2)
    ck.keeps(
        DRIVE, page,
        "plane.orden.pages.length === 2 && plane.orden.pages.every((one) => one.pattern === 'grid' && one.spacing === 'large')",
        "a second page ruled as the first one was chosen to be",
    )
    counter(page, "2 / 2")
    ck.surface(page).focus()
    page.keyboard.press("d")
    ck.pen(page, ck.middle(page, -80, 0), ck.middle(page, 80, 0))
    ck.keeps(DRIVE, page, "plane.orden.ink[0].points[1] > 1123", "a line on the second page")
    page.locator(THUMB).nth(1).drag_to(page.locator(THUMB).nth(0), target_position={"x": 20, "y": 4})
    ck.keeps(DRIVE, page, "plane.orden.ink[0].points[1] < 1123", "the line gone along with its page to the front")
    page.locator(THUMB).first.click()
    counter(page, "1 / 2")
    ck.still(DRIVE, page)
    ck.surface(page).focus()
    start = ck.middle(page, -100, -100)
    ck.nib(page, "mouseMoved", start)
    ck.nib(page, "mousePressed", start, 1)
    ck.nib(page, "mouseMoved", (start[0] + 60, start[1]), 1)
    page.keyboard.press("PageDown")
    counter(page, "2 / 2")
    ck.nib(page, "mouseMoved", (start[0] + 120, start[1] + 30), 1)
    ck.nib(page, "mouseReleased", (start[0] + 160, start[1] + 30), 1)
    ck.keeps(
        DRIVE, page,
        "plane.orden.ink.length > 1 && plane.orden.ink.every((one) => one.points.every((at, n) => n % 6 !== 1 || at < 1123))",
        "a page turned with the pen down to leave every line on the page it was begun on",
    )
    sheets = ck.printed(DRIVE, page).count("<img ")
    DRIVE.check(sheets == 2, f"printing two pages hands over {sheets} sheets")
    page.reload()
    DRIVE.ready(page)
    ck.ready(DRIVE, page, "pages")
    counter(page, "2 / 2")
    page.locator(THUMB).first.wait_for()
    DRIVE.shot(page, "book")
@DRIVE.part(**{**kit.DESK, "has_touch": True})
def scrolling(page) -> None:
    ck.notebook(DRIVE, page)
    pages_on(page, 6)
    page.locator(THUMB).first.click()
    counter(page, "1 / 6")
    ck.still(DRIVE, page)
    page.mouse.move(*ck.middle(page))
    thumb = page.locator(".pages:visible > .orden-scrollbar .orden-scrollbar-thumb")
    top = thumb.bounding_box()["y"]
    for _ in range(12):
        page.mouse.wheel(0, 300)
        DRIVE.settled(page)
    ck.still(DRIVE, page)
    held = thumb.bounding_box()
    DRIVE.check(held["y"] > top + 40, "the scroll bar did not follow the wheel")
    counter(page, "4 / 6")
    grip = (held["x"] + held["width"] / 2, held["y"] + held["height"] / 2)
    ck.drag(page, grip, (grip[0], grip[1] + 400))
    counter(page, "6 / 6")
    was = ck.still(DRIVE, page)
    page.keyboard.press("v")
    ck.fingers(page, (ck.middle(page, 0, -150), ck.middle(page, 0, 150)))
    now = ck.still(DRIVE, page)
    DRIVE.check(now["y"] > was["y"] + 200, f"a finger did not scroll the notebook back up: {was} to {now}")
    page.locator(THUMB).nth(2).click()
    ck.still(DRIVE, page)
    page.mouse.move(*ck.middle(page))
    for by in (30, -45, 12):
        was = ck.camera(page)
        page.mouse.wheel(0, by)
        now = ck.still(DRIVE, page)
        DRIVE.check(abs(was["y"] - now["y"] - by) < 1, f"{by} px of wheel by the top of a page moved it from {was} to {now}")
    page.locator(THUMB).first.click()
    was = ck.still(DRIVE, page)
    ck.fingers(page, (ck.middle(page, 0, 50), ck.middle(page)), rest=10)
    now = ck.still(DRIVE, page)
    DRIVE.check(was["y"] - now["y"] > 20, f"pages moved a little by a finger did not stay there: {was} to {now}")
    ways = []
    for flicks in (1, 2):
        page.locator(THUMB).first.click()
        was = ck.still(DRIVE, page)
        for _ in range(flicks):
            flick_up(page)
        ways.append(was["y"] - ck.still(DRIVE, page)["y"])
    DRIVE.check(ways[1] > ways[0] * 2, f"a second flick did not add to the speed of the first: {ways} px")
    page.locator(THUMB).first.click()
    ck.still(DRIVE, page)
    ck.surface(page).focus()
    flick_up(page)
    page.keyboard.press("d")
    ck.pen(page, ck.middle(page, -80, 0), ck.middle(page, 80, 0))
    ck.keeps(
        DRIVE, page,
        "((at) => at.at(-6) - at[0] > 100 && Math.abs(at.at(-5) - at[1]) < 2)(plane.orden.ink[0].points)",
        "a straight line under a pen that lands while the pages glide",
    )
    ck.nib(page, "mouseMoved", (4, 4))
    page.set_viewport_size({"width": 900, "height": 620})
    ck.still(DRIVE, page)
    sheet, whole = page.locator(".pages:visible .sheet").first.bounding_box(), ck.surface(page).bounding_box()
    DRIVE.check(
        whole["x"] <= sheet["x"] and sheet["x"] + sheet["width"] <= whole["x"] + whole["width"],
        "a page nobody zoomed does not fit a smaller window",
    )
    was = ck.still(DRIVE, page)
    ck.fingers(page, *((ck.middle(page, side, 75), ck.middle(page, side, -75)) for side in (-60, 60)))
    now = ck.still(DRIVE, page)
    DRIVE.check(abs(was["y"] - now["y"] - 150) < 3, f"two fingers together did not take the pages along: {was} to {now}")
@DRIVE.part(**{**kit.DESK, "viewport": {"width": 1400, "height": 820}})
def beside_a_note(page) -> None:
    DRIVE.seed(page, "# Alpha\n\ntext\n\n## Beta\n")
    ck.notebook(DRIVE, page)
    pages_on(page, 2)
    page.evaluate("() => window.ordenApp.workspace.split('row')")
    DRIVE.open_note(page, "Alpha")
    page.locator(".heading .orden-row-label", has_text="Beta").wait_for()
    page.locator(".navigator").wait_for(state="detached")
    DRIVE.check(not page.locator("footer .page").count(), "the page counter stays while a note is in front")
    ck.surface(page).click(position={"x": 20, "y": 300})
    page.locator(THUMB).first.wait_for()
    counter(page, "2 / 2")
@DRIVE.part(**kit.DESK)
def locked(page) -> None:
    DRIVE.seed(page, "# Long\n\n" + "\n\n".join(f"Line {at} of the note." for at in range(120)))
    DRIVE.open_note(page, "Long")
    page.evaluate("() => { document.querySelector('.editor .cm-scroller').scrollTop = 300 }")
    line = page.locator(".editor .cm-line", has_text="Line 10 of the note.")
    stood = line.bounding_box()["y"]
    page.click('[data-note-head] button[aria-label="More"]')
    for label, other, writable in (("Lock page", "Unlock page", "false"), ("Unlock page", "Lock page", "true")):
        page.get_by_role("menuitem", name=label, exact=True).click()
        page.get_by_role("menuitem", name=other, exact=True).wait_for()
        page.locator(f'.editor .cm-content[contenteditable="{writable}"]').wait_for()
        DRIVE.check(abs(line.bounding_box()["y"] - stood) <= 2, f"{label} scrolled the note")
    page.keyboard.press("Escape")
    ck.notebook(DRIVE, page)
    page.click('[data-note-head] button[aria-label="More"]')
    page.get_by_role("menuitem", name="Lock page", exact=True).click()
    page.locator(".pages:visible .cluster").wait_for(state="detached")
    page.keyboard.press("Escape")
    ck.surface(page).focus()
    page.keyboard.press("d")
    ck.drag(page, ck.middle(page, -80, 0), ck.middle(page, 80, 0))
    ck.strokes(DRIVE, page, 0, "nothing drawn on a locked notebook")
@DRIVE.part(**kit.PHONE)
def phone(page) -> None:
    ck.notebook(DRIVE, page)
    sheet = page.locator(".pages:visible .sheet").first.bounding_box()
    DRIVE.check(300 < sheet["width"] <= 390, f"a page is {sheet['width']:.0f} px wide on a phone of 390")
    pen = page.locator(".cluster:visible button.pen").first
    if pen.get_attribute("aria-pressed") != "true":
        pen.tap()
    page.locator('.cluster:visible button.pen[aria-pressed="true"]').wait_for()
    ck.fingers(page, (ck.middle(page, -80, -100), ck.middle(page, 80, -80)), rest=6)
    ck.strokes(DRIVE, page, 1, "a line written by finger")
    chosen(page, "Select")
    held = ck.middle(page, 100, 100)
    ck.touch(page, "touchStart", held)
    page.locator("[role=menu] [role=menuitem]", has_text="Fit width").wait_for()
    ck.touch(page, "touchEnd")
    page.keyboard.press("Escape")
    page.locator("[role=menu]").wait_for(state="detached")
    chosen(page, "Text")
    page.touchscreen.tap(*ck.middle(page, -60, 200))
    page.locator(".pages:visible .node .cm-content").wait_for()
    page.keyboard.type("Low words")
    page.evaluate(kit.KEYBOARD, 330)
    DRIVE.waited(
        page,
        "document.querySelector('.pages .node .cm-content').getBoundingClientRect().bottom < innerHeight - 330",
        "the words being written to stand clear of the keyboard",
    )
    last = "((at) => at.top > 0 && at.bottom < innerHeight - 330)(document.querySelector('.pages .node .cm-line:last-child').getBoundingClientRect())"
    page.keyboard.type("\n" * 25)
    DRIVE.waited(page, last, "a line written past the end of the paper to be in sight")
    page.keyboard.press("Control+Home")
    page.keyboard.type("x")
    page.keyboard.press("Control+End")
    DRIVE.waited(page, last, "the caret to be in sight after a key took it to the end")
raise SystemExit(DRIVE.play("a notebook's pages are added, ruled, moved, written on, scrolled, printed and kept"))
