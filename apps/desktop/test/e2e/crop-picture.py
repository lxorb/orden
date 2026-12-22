import json
from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
PHONE = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36"
    " (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
)
PASTE = """
async ([width, height, type, turned, selector]) => {
  const [across, down] = turned ? [height, width] : [width, height]
  const canvas = new OffscreenCanvas(across, down)
  const context = canvas.getContext('2d')
  const strip = 500
  for (let top = 0; top < down; top += strip) {
    const tall = Math.min(strip, down - top)
    const part = context.createImageData(across, tall)
    for (let at = 0; at < across * tall; at++) {
      const [rawX, rawY] = [at % across, top + Math.floor(at / across)]
      const [x, y] = turned ? [width - 1 - rawY, rawX] : [rawX, rawY]
      const clear = type === 'image/png' && x < 40 && y < 40
      part.data.set([(x / width) * 255, (y / height) * 255, 90, clear ? 0 : 255], at * 4)
    }
    context.putImageData(part, 0, top)
  }
  let bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.95 })).arrayBuffer())
  if (turned) {
    const exif = [0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]
    bytes = new Uint8Array([...bytes.subarray(0, 2), ...exif, ...bytes.subarray(2)])
  }
  const data = new DataTransfer()
  data.items.add(new File([bytes], type === 'image/png' ? 'shot.png' : 'photo.jpg', { type }))
  const target = [...document.querySelectorAll(selector)].find((one) => one.getClientRects().length > 0)
  target.focus()
  target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
}
"""
READ = """
async ([selector, points]) => {
  const image = [...document.querySelectorAll(selector)].find((one) => one.getClientRects().length > 0)
  const blob = await (await fetch(image.src)).blob()
  const drawn = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(1, 1)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const seen = points.map(([x, y]) => {
    context.clearRect(0, 0, 1, 1)
    context.drawImage(drawn, Math.floor(x * (drawn.width - 1)), Math.floor(y * (drawn.height - 1)), 1, 1, 0, 0, 1, 1)
    return [...context.getImageData(0, 0, 1, 1).data]
  })
  const head = [...new Uint8Array(await blob.slice(0, 2).arrayBuffer())]
  return { width: drawn.width, height: drawn.height, jpeg: head[0] === 0xff && head[1] === 0xd8, seen }
}
"""
LAID = """
() => {
  const sheet = document.querySelector('[role=dialog][aria-label=Crop]')
  const box = (selector) => {
    const { left, top, width, height } = sheet.querySelector(selector).getBoundingClientRect()
    return { left, top, width, height }
  }
  const { left, top, width, height } = sheet.getBoundingClientRect()
  return { sheet: { left, top, width, height }, window: box('.window'), frame: box('.frame'), shapes: box('.orden-segmented') }
}
"""
STILL = (
    "[...document.querySelectorAll('[role=dialog][aria-label=Crop]')].some((sheet) => sheet.querySelector('img')?.complete"
    " && sheet.getAnimations({ subtree: true }).every((one) => one.playState !== 'running'))"
    " && document.querySelectorAll('.orden-scrim').length === 1"
)
CLOSED = "!document.querySelector('[role=dialog][aria-label=Crop]')"
DOC = "() => window.orden.state.doc.toString()"
NOTE = """
async (name) => {
  const ws = window.ordenApp.workspace
  await ws.noteFrom(name + '\\n\\n', ws.activeSpace.root)
  await ws.loadTree()
  await ws.openEntry(ws.notes.find((one) => one.name.startsWith(name.replace('# ', ''))).path, { activate: true })
}
"""
IN_NOTE = ".cm-content img.orden-image"
ON_CANVAS = ".canvas img.picture"
CORNERS = [[0, 0], [1, 1]]
def near(what: str, seen: float, wanted: float, most: float = 0.5) -> None:
    if abs(seen - wanted) > most:
        wrong(f"{what}: {seen:.2f}, not {wanted:.2f}")
def fresh(browser: Browser, scheme: str, finger: bool = False) -> Page:
    page = DRIVE.page(
        browser,
        viewport={"width": 412, "height": 880} if finger else {"width": 1180, "height": 900},
        color_scheme=scheme,
        has_touch=finger,
        is_mobile=finger,
        **({"user_agent": PHONE} if finger else {}),
    )
    DRIVE.open(page)
    return page
def note(page: Page, name: str) -> None:
    page.evaluate(NOTE, f"# {name}")
    wait_for(page, f"window.ordenApp.workspace.active?.path?.endsWith('{name}.md')", "the note")
    wait_for(page, "[...document.querySelectorAll('.cm-content')].some((one) => one.getClientRects().length > 0)", "the editor")
def paste(page: Page, width: int, height: int, kind: str, turned: bool = False, into: str = ".cm-content") -> None:
    page.evaluate(PASTE, [width, height, kind, turned, into])
    drawn = IN_NOTE if into == ".cm-content" else ON_CANVAS
    wait_for(page, f"[...document.querySelectorAll('{drawn}')].some((one) => one.naturalWidth === {width})", "the pasted picture", 90)
def visible(page: Page, selector: str) -> Any:
    return page.locator(selector).locator("visible=true").first
def cropping(page: Page, selector: str) -> dict:
    visible(page, selector).click(button="right")
    page.get_by_role("menuitem", name="Crop", exact=True).click()
    return settled(page)
def settled(page: Page) -> dict:
    wait_for(page, STILL, "the crop sheet", 90)
    laid = page.evaluate(LAID)
    sheet, window, frame, shapes = laid["sheet"], laid["window"], laid["frame"], laid["shapes"]
    for name, one in (("the picture", window), ("the shapes", shapes)):
        near(f"{name} off the middle of the sheet", one["left"] + one["width"] / 2, sheet["left"] + sheet["width"] / 2)
    for side in ("left", "top", "width", "height"):
        near(f"the first frame's {side}", frame[side], window[side])
    return laid
def drag(page: Page, start: tuple[float, float], by: tuple[float, float]) -> None:
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(start[0] + by[0] / 2, start[1] + by[1] / 2)
    page.mouse.move(start[0] + by[0], start[1] + by[1])
    page.mouse.up()
def expected(page: Page, width: int, height: int) -> tuple[int, int, int, int]:
    laid = page.evaluate(LAID)
    window, frame = laid["window"], laid["frame"]
    scale = window["width"] / width
    near("the picture's height in the sheet", window["height"], height * scale)
    left, top = (frame["left"] - window["left"]) / scale, (frame["top"] - window["top"]) / scale
    return round(left), round(top), round(left + frame["width"] / scale), round(top + frame["height"] / scale)
def cut_right(page: Page, selector: str, size: tuple[int, int], box: tuple[int, int, int, int], most: float) -> dict:
    left, top, right, bottom = box
    wait_for(page, f"[...document.querySelectorAll('{selector}')].some((one) => Math.abs(one.naturalWidth - {right - left}) <= 1)", "the cropped picture", 90)
    seen = page.evaluate(READ, [selector, CORNERS])
    say(f"cut {box} of {size}: {json.dumps(seen)}")
    near("the cut's width", seen["width"], right - left, 1)
    near("the cut's height", seen["height"], bottom - top, 1)
    for pixel, (x, y) in zip(seen["seen"], [(left, top), (right - 1, bottom - 1)], strict=True):
        if pixel[3] == 0:
            continue
        near(f"the colour across at {x}", pixel[0], x / size[0] * 255, most)
        near(f"the colour down at {y}", pixel[1], y / size[1] * 255, most)
    return seen
def in_a_note(page: Page, scheme: str) -> None:
    note(page, "Photo")
    paste(page, 400, 600, "image/jpeg", turned=True)
    before = page.evaluate(DOC)
    first = cropping(page, IN_NOTE)["frame"]
    shot(page, f"note-{scheme}-1-opened")
    right, low = first["left"] + first["width"], first["top"] + first["height"]
    drag(page, (right - 2, low - 2), (-80, -120))
    drag(page, (first["left"] + 60, first["top"] + 90), (50, 70))
    moved = page.evaluate(LAID)["frame"]
    for side, wanted in (("left", 50), ("top", 70)):
        near(f"the frame dragged from its {side}", moved[side] - first[side], wanted)
    near("the frame pulled narrower", first["width"] - moved["width"], 80)
    near("the frame pulled shorter", first["height"] - moved["height"], 120)
    shot(page, f"note-{scheme}-2-framed")
    box = expected(page, 400, 600)
    page.get_by_role("button", name="Crop", exact=True).click()
    wait_for(page, CLOSED, "the sheet to close")
    if not cut_right(page, IN_NOTE, (400, 600), box, 5)["jpeg"]:
        wrong("a photo did not stay a JPEG")
    shot(page, f"note-{scheme}-3-cropped")
    after = page.evaluate(DOC)
    if after == before or after.count("![") != 1:
        wrong(f"the note says {after!r}")
    page.keyboard.press("ControlOrMeta+z")
    if page.evaluate(DOC) != before:
        wrong(f"one undo left {page.evaluate(DOC)!r}, not {before!r}")
    wait_for(page, f"[...document.querySelectorAll('{IN_NOTE}')].some((one) => one.naturalWidth === 400 && one.naturalHeight === 600)", "the first picture, untouched")
    page.keyboard.press("ControlOrMeta+Shift+Z")
    if page.evaluate(DOC) != after:
        wrong(f"redo left {page.evaluate(DOC)!r}, not {after!r}")
def closed_by_escape(page: Page) -> None:
    before = page.evaluate(DOC)
    cropping(page, IN_NOTE)
    page.get_by_role("radio", name="1:1", exact=True).click()
    page.keyboard.press("Escape")
    wait_for(page, CLOSED, "the sheet to close")
    if page.evaluate(DOC) != before:
        wrong("Escape changed the note")
def on_a_canvas(page: Page, scheme: str) -> None:
    page.evaluate("() => window.ordenApp.workspace.createCanvas(window.ordenApp.workspace.activeSpace.root, 'Board.canvas')")
    wait_for(page, "[...document.querySelectorAll('.canvas')].some((one) => one.getClientRects().length > 0)", "the canvas")
    paste(page, 480, 300, "image/png", into=".canvas")
    was = visible(page, ON_CANVAS).bounding_box()
    cropping(page, ON_CANVAS)
    page.get_by_role("radio", name="1:1", exact=True).click()
    page.keyboard.press("Tab")
    visible(page, "[role=group][aria-label=Crop]").focus()
    for _ in range(100):
        page.keyboard.press("ArrowLeft")
    wait_for(page, STILL, "the shape's thumb to land")
    shot(page, f"canvas-{scheme}-1-square")
    page.keyboard.press("Enter")
    wait_for(page, CLOSED, "the sheet to close")
    seen = cut_right(page, ON_CANVAS, (480, 300), (0, 0, 300, 300), 1)
    if seen["seen"][0][3] != 0:
        wrong("a picture's clear corner was filled in")
    now = visible(page, ON_CANVAS).bounding_box()
    near("the card's width", now["width"], was["width"], 1)
    near("the card's height", now["height"], was["width"], 1)
    shot(page, f"canvas-{scheme}-2-cropped")
    page.keyboard.press("ControlOrMeta+z")
    wait_for(page, f"[...document.querySelectorAll('{ON_CANVAS}')].some((one) => one.naturalWidth === 480)", "one undo on the canvas")
    near("the card's height again", visible(page, ON_CANVAS).bounding_box()["height"], was["height"], 1)
def enormous(page: Page) -> None:
    note(page, "Enormous")
    paste(page, 8064, 6048, "image/jpeg")
    frame = cropping(page, IN_NOTE)["frame"]
    drag(page, (frame["left"] + 2, frame["top"] + frame["height"] / 2), (frame["width"] / 4, 0))
    box = expected(page, 8064, 6048)
    page.keyboard.press("Enter")
    wait_for(page, CLOSED, "the sheet to close", 90)
    cut_right(page, IN_NOTE, (8064, 6048), box, 5)
def not_offered(page: Page) -> None:
    note(page, "Moving")
    page.evaluate(
        """() => {
          const view = window.orden
          view.dispatch({ changes: { from: view.state.doc.length, insert: '![](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==)\\n\\n![](https://example.com/cat.png)' } })
        }"""
    )
    for at in range(2):
        page.locator(".cm-content .orden-image-frame").nth(at).click(button="right", force=True)
        page.get_by_role("menuitem", name="Copy picture", exact=True).wait_for()
        if page.get_by_role("menuitem", name="Crop", exact=True).count():
            wrong(f"picture {at}, which cannot be cropped, offers it")
        page.keyboard.press("Escape")
        page.get_by_role("menuitem", name="Copy picture", exact=True).wait_for(state="hidden")
def by_finger(browser: Browser, scheme: str) -> None:
    page = fresh(browser, scheme, finger=True)
    note(page, "Phone")
    paste(page, 400, 600, "image/jpeg", turned=True)
    cdp = page.context.new_cdp_session(page)
    def touch(kind: str, *points: tuple[float, float]) -> None:
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y} for x, y in points]})
    first = cropping(page, IN_NOTE)["frame"]
    edge = (first["left"] + first["width"] + 8, first["top"] + first["height"] / 2)
    touch("touchStart", edge)
    touch("touchMove", (edge[0] - 40, edge[1]))
    touch("touchMove", (edge[0] - 90, edge[1]))
    touch("touchEnd")
    near("the frame pulled by a finger", first["width"] - page.evaluate(LAID)["frame"]["width"], 90)
    shot(page, f"phone-{scheme}")
    box = expected(page, 400, 600)
    page.get_by_role("button", name="Crop", exact=True).click()
    wait_for(page, CLOSED, "the sheet to close")
    cut_right(page, IN_NOTE, (400, 600), box, 5)
    page.context.close()
def face(page: Page) -> None:
    DRIVE.sign_in(page)
    page.evaluate("() => window.ordenApp.settings.show('account')")
    page.get_by_role("button", name="Change picture", exact=True).click()
    with page.expect_file_chooser() as chosen:
        page.get_by_role("menuitem", name="Upload picture").click()
    chosen.value.set_files({"name": "me.png", "mimeType": "image/png", "buffer": page.screenshot()})
    page.wait_for_selector(".window canvas")
    window = page.locator(".window").bounding_box()
    middle = (window["x"] + window["width"] / 2, window["y"] + window["height"] / 2)
    drawn = "() => { const { left, width } = document.querySelector('.window canvas').getBoundingClientRect(); return { left, width } }"
    was = page.evaluate(drawn)
    drag(page, middle, (30, 0))
    near("the face dragged", page.evaluate(drawn)["left"] - was["left"], 30)
    page.mouse.move(*middle)
    page.mouse.wheel(0, -120)
    wait_for(page, f"document.querySelector('.window canvas').getBoundingClientRect().width > {was['width']} + 20", "the wheel to zoom")
    shot(page, "face")
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            page = fresh(browser, scheme)
            in_a_note(page, scheme)
            closed_by_escape(page)
            on_a_canvas(page, scheme)
            if scheme == "light":
                not_offered(page)
                enormous(page)
                face(page)
            page.context.close()
            by_finger(browser, scheme)
    return DRIVE.verdict("a picture is cropped in a note and on a canvas, and nothing else changes")
raise SystemExit(main())
