import contextlib
import io
import json
import os
import signal
import sys
import time
from collections.abc import Callable
from typing import Any
from PIL import Image, ImageChops
from playwright.sync_api import Browser, Error, Page
from harness import ROOT, Drive
from tabs_kit import WS, asset, write

sys.path.insert(0, str(ROOT / "scripts"))
from heavy_paper import heavy_paper  # noqa: E402
NEEDS = ("chromium",)
DRIVE = Drive(__file__)
CARD = [
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-gpu-rasterization",
]
MOST_OFF, LEAST_DRAWN = 0.02, 0.0003
Look = Callable[[], Image.Image]
def off(one: Image.Image, other: Image.Image) -> float:
    changed = ImageChops.difference(one, other).convert("L").point(lambda value: 255 if value > 24 else 0)
    return changed.histogram()[255] / (one.width * one.height)
def drawn_on(one: Image.Image) -> float:
    return off(one, Image.new("RGB", one.size, one.getpixel((one.width - 3, one.height // 2))))
def cards(browser: Browser) -> set[int]:
    cdp = browser.new_browser_cdp_session()
    found = {one["id"] for one in cdp.send("SystemInfo.getProcessInfo")["processInfo"] if one["type"] == "GPU"}
    cdp.detach()
    return found
def killed(page: Page) -> None:
    browser = page.context.browser
    old = cards(browser)
    for one in old:
        os.kill(one, signal.SIGKILL)
    until = time.monotonic() + 30
    while time.monotonic() < until:
        if cards(browser) - old:
            with contextlib.suppress(Error):
                page.screenshot()
                return
    raise SystemExit("no new GPU process drew the page after the old one was killed")
def view(page: Page, selector: str) -> Look:
    box = page.locator(f"{selector}:visible").first.bounding_box()
    assert box
    return lambda: Image.open(io.BytesIO(page.screenshot(clip=box))).convert("RGB")
def still(page: Page, look: Look) -> Image.Image:
    was, same = look(), 0
    for _ in range(60):
        page.evaluate("() => new Promise((go) => setTimeout(go, 200))")
        now = look()
        same = same + 1 if off(was, now) == 0 and drawn_on(now) > LEAST_DRAWN else 0
        was = now
        if same == 3:
            break
    return was
def drawn_again(page: Page, name: str, look: Look, before: Image.Image) -> None:
    drawn = drawn_on(before)
    if not DRIVE.check(drawn > LEAST_DRAWN, f"{name}: nothing was drawn to lose"):
        return
    killed(page)
    gone = 1.0
    for _ in range(5):
        gone = off(before, still(page, look)) / drawn
        if gone <= MOST_OFF:
            return
    DRIVE.wrong(f"{name}: {gone:.1%} of what was drawn is not as it was before the GPU process died")
    DRIVE.shot(page, f"{name}-after")
def board(page: Page, made: dict[str, Any]) -> None:
    write(page, {"Board.canvas": json.dumps(made)})
    page.evaluate(
        f"async () => {WS}.openEntry({WS}.files.find((one) => one.name === 'Board.canvas').path, {{ activate: true }})"
    )
    page.locator(".canvas:visible").first.wait_for()
def ink() -> dict[str, Any]:
    def stroke(name: str, tool: str, y: int) -> dict[str, Any]:
        points = [value for at in range(40) for value in (at * 8 - 160, y + at % 8 * 4, 0.6, 0, 0, at * 8)]
        return {"id": name, "tool": tool, "color": "1", "size": 8, "points": points}
    return {"nodes": [], "edges": [], "orden": {"ink": [stroke("a", "pen", -120), stroke("b", "highlighter", 120)]}}
def many_cards(page: Page) -> str:
    board(page, {"nodes": [
        {"id": f"n{at}", "type": "text", "text": f"Card {at}", "x": at % 25 * 40, "y": at // 25 * 40, "width": 30, "height": 30}
        for at in range(500)
    ], "edges": []})
    page.locator("canvas[data-far]").first.wait_for()
    return ".canvas"
def notebook(page: Page) -> str:
    page.evaluate(f"() => {{ void {WS}.openPdf({WS}.files.find((one) => one.name === 'Heavy.pdf').path, 1) }}")
    DRIVE.wait_for(page, "document.querySelector('.pages .sheet canvas.there')?.width > 1", "the notebook", 60)
    return ".pages"
def embedded(page: Page) -> str:
    DRIVE.seed(page, "# Embeds\n\nThe paper:\n\n![[Heavy.pdf]]\n")
    DRIVE.open_note(page, "Embeds")
    page.reload()
    DRIVE.ready(page)
    page.locator(".embed-sheet canvas").first.wait_for()
    return ".embed-sheet canvas"
def graph(page: Page) -> str:
    DRIVE.seed(page, *(f"# Bird {at}\n\n[[Bird {(at + 1) % 12}]] [[Bird {(at + 5) % 12}]]" for at in range(12)))
    page.evaluate(f"() => {WS}.openGraph()")
    page.locator(".graph canvas").first.wait_for()
    return ".graph canvas"
def under_the_pen(page: Page) -> None:
    board(page, ink())
    look = view(page, ".canvas")
    page.locator(".cluster:visible button.pen").first.click()
    box = page.locator(".canvas:visible").first.bounding_box()
    assert box
    x, y = box["x"] + box["width"] / 2 - 150, box["y"] + box["height"] / 2 + 60
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 80, y, steps=10)
    drawn_again(page, "a stroke under the pen", look, still(page, look))
    page.mouse.move(x + 160, y, steps=10)
    page.mouse.up()
    strokes = f"JSON.parse({WS}.active.note.latest).orden.ink"
    DRIVE.wait_for(page, f"{strokes}.length === 3", "the stroke to be written")
    across = page.evaluate(f"() => {strokes}.at(-1).points.filter((_, at) => at % 6 === 0)")
    DRIVE.check(max(across) - min(across) > 150, f"the stroke was cut to {max(across) - min(across):.0f}")
def drive(play: Any) -> None:
    for step in (many_cards, notebook, embedded, graph, under_the_pen):
        DRIVE.say(f"-- {step.__name__}")
        browser = DRIVE.browser(play, args=CARD)
        page = DRIVE.page(browser, viewport={"width": 1440, "height": 960})
        page.add_init_script("localStorage.setItem('orden:pens', '{\"straighten\":false}')")
        DRIVE.open(page)
        asset(page, "Heavy.pdf", heavy_paper(), "application/pdf")
        selector = step(page)
        if selector:
            look = view(page, selector)
            drawn_again(page, step.__name__, look, still(page, look))
        browser.close()
raise SystemExit(DRIVE.run(drive, "what canvases showed is drawn again after the GPU process dies", playwright=True))
