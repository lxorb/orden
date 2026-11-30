import io
import json
from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for, waited = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for, DRIVE.waited
SCALE = "() => window.ordenApp.workspace.active?.camera?.scale ?? null"
BOARD = {
    "nodes": [
        {"id": "t", "type": "text", "text": "**Migrationen** and the fine print under them", "x": 0, "y": 0, "width": 240, "height": 70},
        {"id": "u", "type": "text", "text": "Second card", "x": 0, "y": 140, "width": 240, "height": 60},
    ],
    "edges": [{"id": "e", "fromNode": "t", "fromSide": "bottom", "toNode": "u", "toSide": "top"}],
}
REDRAWN = """async () => {
  const plane = [...document.querySelectorAll('.plane')].find((one) => one.getClientRects().length > 0)
  const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  plane.style.display = 'none'
  await frames()
  plane.style.display = ''
  await frames()
}"""
MOVING = "() => [...document.querySelectorAll('.plane')].some((one) => one.getClientRects().length > 0 && one.classList.contains('moving'))"
def picture(page: Page, clip: dict) -> Image.Image:
    return Image.open(io.BytesIO(page.screenshot(clip=clip))).convert("L")
def edges(image: Image.Image) -> float:
    pixels = image.load()
    width, height = image.size
    total = 0
    for y in range(height - 1):
        for x in range(width - 1):
            total += abs(pixels[x + 1, y] - pixels[x, y]) + abs(pixels[x, y + 1] - pixels[x, y])
    return total / max(1, width * height)
def zoomed(page: Page, ratio: float, how: str) -> None:
    page.evaluate("() => { const tab = window.ordenApp.workspace.active; tab.camera = { x: 120, y: 35, scale: 1 } }")
    page.wait_for_timeout(700)
    box = page.locator(".canvas:visible").first.bounding_box()
    assert box
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    if how == "wheel":
        page.keyboard.down("Control")
        for _ in range(9):
            page.mouse.wheel(0, -100)
            page.wait_for_timeout(40)
        page.keyboard.up("Control")
    else:
        page.locator(".canvas:visible").first.focus()
        for _ in range(9):
            page.keyboard.press("Control+Alt+Equal")
            page.wait_for_timeout(40)
    last = None
    for _ in range(40):
        page.wait_for_timeout(150)
        now = page.evaluate(SCALE)
        if now == last:
            break
        last = now
    page.wait_for_timeout(600)
    tag = f"[{how} x{ratio}]"
    if (page.evaluate(SCALE) or 1) < 2:
        wrong(f"{tag} the zoom did not go past 200%: {page.evaluate(SCALE)}")
    if page.evaluate(MOVING):
        wrong(f"{tag} at rest the plane still holds its own layer (will-change), drawn at the scale it started from")
    else:
        say(f"ok   {tag} at rest the plane has no layer of its own")
    clip = {"x": x - 220, "y": y - 140, "width": 440, "height": 280}
    rest = picture(page, clip)
    page.evaluate(REDRAWN)
    page.wait_for_timeout(200)
    fresh = picture(page, clip)
    apart = ImageStat.Stat(ImageChops.difference(rest, fresh)).mean[0]
    sharp, sharpest = edges(rest), edges(fresh)
    say(f"{tag} scale {page.evaluate(SCALE):.2f}, differs from a fresh draw by {apart:.2f}, edge {sharp:.2f} of {sharpest:.2f}")
    if apart > 1.5 or sharp < sharpest * 0.9:
        shot(page, f"blurry-{how}-{ratio}")
        wrong(f"{tag} at rest the canvas is softer than the same view drawn fresh (#1921)")
    else:
        say(f"ok   {tag} at rest the canvas is as sharp as a fresh draw")
def drive(browser: Browser) -> None:
    for ratio in (1, 2):
        page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, device_scale_factor=ratio)
        DRIVE.open(page)
        wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
        root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
        path = f"{root}/Sharp.canvas"
        page.evaluate(
            "async ([path, text]) => { const ws = window.ordenApp.workspace;"
            " await window.ordenApp.tasks().then((t) => t.writeFile(path, text));"
            " await ws.loadTree(); await ws.openEntry(path, { activate: true }) }",
            [path, json.dumps(BOARD)],
        )
        wait_for(page, "!!document.querySelector('.node[data-id=\"t\"]')", "the card")
        page.wait_for_timeout(600)
        zoomed(page, ratio, "wheel")
        zoomed(page, ratio, "keys")
        page.close()
raise SystemExit(DRIVE.run(drive, "after a zoom by wheel or keys the canvas rests as sharp as a fresh draw, at 1x and 2x"))
