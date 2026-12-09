import io
import json
from PIL import Image
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot = DRIVE.say, DRIVE.wrong, DRIVE.shot
KINDS = {"canvas": (".canvas", "createCanvas", 0), "pages": (".pages", "createPages", 560)}
SCALES = (0.25, 1, 4)
PEN = 8
INK = """() => {
  const all = []
  const walk = (one) => {
    if (!one || typeof one !== 'object') return
    if (Array.isArray(one.ink)) all.push(...one.ink)
    else Object.values(one).forEach(walk)
  }
  walk(JSON.parse(window.ordenApp.workspace.active.note.text))
  return all.map((one) => one.size)
}"""
def check(good: bool, what: str) -> None:
    if good:
        say(f"ok   {what}")
    else:
        wrong(what)
def choose(page: Page, label: str, shown: str) -> None:
    page.evaluate("() => window.ordenApp.settings.show('editor')")
    select = page.get_by_label("Pen width", exact=True).first
    select.scroll_into_view_if_needed()
    select.click()
    shot(page, f"{shown}-open")
    page.get_by_role("option", name=label, exact=True).first.click()
    page.wait_for_timeout(300)
    shot(page, shown)
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    page.wait_for_timeout(500)
def zoom(page: Page, y: int, scale: float) -> None:
    page.evaluate("(camera) => { window.ordenApp.workspace.active.camera = camera }", {"x": 0, "y": y, "scale": scale})
    page.wait_for_timeout(400)
def across(page: Page, x: float, y: float) -> int:
    strip = {"x": round(x), "y": round(y) - 30, "width": 1, "height": 60}
    column = Image.open(io.BytesIO(page.screenshot(clip=strip))).convert("L")
    tones = [column.getpixel((0, row)) for row in range(column.height)]
    return sum(tone < 128 for tone in tones)
def spot(page: Page, selector: str, down: float) -> tuple[float, float]:
    pane = page.locator(f"{selector}:visible").first.bounding_box()
    assert pane
    sheets = page.locator(f"{selector}:visible .sheet")
    on = (sheets.first.bounding_box() if sheets.count() else None) or pane
    top = max(pane["y"], on["y"])
    foot = min(pane["y"] + pane["height"], on["y"] + on["height"])
    left = max(pane["x"], on["x"])
    right = min(pane["x"] + pane["width"], on["x"] + on["width"])
    return (left + right) / 2, round(top + (foot - top) * down)
def tried(page: Page, kind: str, label: str) -> None:
    selector, make, middle = KINDS[kind]
    page.evaluate(f"() => window.ordenApp.workspace.{make}()")
    page.wait_for_selector(f"{selector}:visible", timeout=15000)
    page.wait_for_timeout(900)
    pen = page.locator(".cluster:visible button.pen").first
    if pen.get_attribute("aria-pressed") != "true":
        pen.click()
    live: list[int] = []
    seen: list[int] = []
    for at, scale in enumerate(SCALES):
        zoom(page, middle, scale)
        x, y = spot(page, selector, 0.3 + at * 0.15)
        page.mouse.move(x - 60, y)
        page.mouse.down()
        page.mouse.move(x + 60, y, steps=20)
        page.wait_for_timeout(150)
        live.append(across(page, x, y))
        page.mouse.up()
        page.mouse.move(x - 200, y + 150)
        page.wait_for_timeout(1500)
        seen.append(across(page, x, y))
        shot(page, f"pen-width-{kind}-{label}-{scale}")
    kept = page.evaluate(INK)
    say(f"{kind}, {label}: stored {kept}, on screen {live} while drawing and {seen} after, at {list(SCALES)}x")
    check(all(one and abs(one - two) <= 1 for one, two in zip(live, seen, strict=True)), f"{kind}, {label}: a line is seen and keeps its width when the pen lifts")
    if label == "screen":
        check(kept == [PEN / scale for scale in SCALES], f"{kind}: stored for the width it shows")
        check(max(seen) - min(seen) <= 1, f"{kind}: as wide on screen at every zoom")
    else:
        check(kept == [PEN] * len(SCALES), f"{kind}: stored at the pen's own width")
        check(seen[0] < seen[1] < seen[2], f"{kind}: wider on screen the closer the zoom")
    zoom(page, middle, 0.5)
    shot(page, f"pen-width-{kind}-{label}-together")
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1200, "height": 800}, color_scheme="light")
    pens = json.dumps({"pens": [{"tool": "pen", "size": PEN, "opacity": 1, "colour": "#000000"}]})
    page.context.add_init_script(f"localStorage.setItem('orden:pens', {json.dumps(pens)})")
    DRIVE.open(page)
    for kind in KINDS:
        tried(page, kind, "page")
    choose(page, "Same on screen", "pen-width-setting")
    for kind in KINDS:
        tried(page, kind, "screen")
    page.context.close()
raise SystemExit(DRIVE.run(drive, "a pen writes as wide on the page or as wide on screen at every zoom"))
