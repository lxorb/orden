import io
import json
from PIL import Image, ImageChops
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
KINDS = {"canvas": (".canvas", "createCanvas"), "pages": (".pages", "createPages")}
PENS = [
    {"tool": "pen", "size": 3, "opacity": 1, "colour": "ink"},
    {"tool": "fountain", "size": 3, "opacity": 1, "colour": "ink"},
    {"tool": "brush", "size": 3, "opacity": 1, "colour": "ink"},
]
CLICKS = {"still": [], "nudged": [(0, 0)], "wobbled": [(1, 0), (1, 1)]}
SCALES = (1, 4, 8)
APART = 90
UNEVEN = 2
def opened(page: Page, kind: str) -> dict:
    selector, make = KINDS[kind]
    wait_for(page, "window.ordenApp.workspace.spaces.length > 0", "a space")
    for _try in range(4):
        page.evaluate(f"() => window.ordenApp.workspace.{make}()")
        page.wait_for_timeout(700)
        if page.evaluate(f"() => !!window.ordenApp.workspace.active?.path?.endsWith('.{kind}')"):
            break
    page.wait_for_selector(selector, timeout=15000)
    page.wait_for_timeout(600)
    box = page.locator(selector).first.bounding_box()
    assert box
    return box
def seen(page: Page, box: dict) -> Image.Image:
    page.mouse.move(box["x"] + 6, box["y"] + 6)
    page.wait_for_timeout(700)
    return Image.open(io.BytesIO(page.screenshot(clip=box))).convert("L")
def clicked(page: Page, x: float, y: float, moves: list[tuple[int, int]]) -> None:
    page.mouse.move(x, y)
    page.mouse.down()
    for dx, dy in moves:
        page.mouse.move(x + dx, y + dy)
        page.wait_for_timeout(30)
    page.mouse.up()
def dots(page: Page, kind: str, box: dict, scale: int) -> None:
    page.evaluate("(scale) => { const tab = window.ordenApp.workspace.active; tab.camera = { x: 0, y: 0, ...tab.camera, scale } }", scale)
    page.wait_for_timeout(500)
    left = box["x"] + box["width"] / 2 - APART
    top = box["y"] + box["height"] / 2 - APART
    page.locator(".cluster button.pen").first.click()
    clicked(page, left - APART, top, [])
    before = seen(page, box)
    for row in range(len(PENS)):
        page.locator(".cluster button.pen").nth(row).click()
        page.wait_for_timeout(200)
        for column, moves in enumerate(CLICKS.values()):
            clicked(page, left + column * APART, top + row * APART, moves)
            page.wait_for_timeout(100)
    changed = ImageChops.difference(before, seen(page, box)).point(lambda value: 255 if value > 60 else 0)
    shot(page, f"dots-{kind}-{scale}")
    for row, pen in enumerate(PENS):
        for column, name in enumerate(CLICKS):
            said = f"{kind} at {scale}x, {pen['tool']}, {name}"
            x = round(left - box["x"]) + column * APART
            y = round(top - box["y"]) + row * APART
            half = APART // 2
            ink = changed.crop((x - half, y - half, x + half, y + half)).getbbox()
            if ink is None:
                wrong(f"{said}: the click left nothing")
                continue
            wide, tall = ink[2] - ink[0], ink[3] - ink[1]
            off = max(abs((ink[0] + ink[2]) / 2 - half), abs((ink[1] + ink[3]) / 2 - half))
            if abs(wide - tall) > 1 or off > UNEVEN or abs(wide - 3 * scale) > UNEVEN:
                wrong(f"{said}: {wide}x{tall} px, {off} px off, rather than a dot of {3 * scale} px")
            else:
                say(f"ok   {said}: {wide}x{tall} px")
def drive(browser: Browser) -> None:
    for kind in KINDS:
        for scale in SCALES:
            page = DRIVE.page(browser, viewport={"width": 1200, "height": 800}, color_scheme="dark")
            page.add_init_script(f"localStorage.setItem('orden:pens', {json.dumps(json.dumps({'pens': PENS}))})")
            DRIVE.open(page)
            dots(page, kind, opened(page, kind), scale)
            page.context.close()
raise SystemExit(DRIVE.run(drive, "a click with any pen leaves a round dot where it was, at every zoom"))
