import io
import json
import math
from PIL import Image, ImageChops, ImageDraw
from playwright.sync_api import Browser, Page
from harness import Drive

ALONE = True
DRIVE = Drive(__file__)
say, wrong, shot = DRIVE.say, DRIVE.wrong, DRIVE.shot
KINDS = {"canvas": (".canvas", "createCanvas", 0, (1, 2, 4)), "pages": (".pages", "createPages", 560, (1, 4, 8, 16))}
PEN = 2
ROOM = 40
FINE = 4
ASTRAY = 2
SHARE = 0.16
LONG = 10_000
GESTURE = """async ([strokes, frames]) => {
  const host = [...document.querySelectorAll('.pages, .canvas')].find((one) => one.getClientRects().length > 0)
  const made = (type, [x, y], over = {}) => new PointerEvent(type, {
    pointerId: 71, pointerType: 'pen', isPrimary: true, bubbles: true, cancelable: true, composed: true,
    button: -1, buttons: 1, pressure: 0.5, clientX: x, clientY: y, ...over,
  })
  const frame = () => new Promise((done) => requestAnimationFrame(done))
  const port = new MessageChannel()
  const painted = () => new Promise((done) => { port.port1.onmessage = done; port.port2.postMessage(0) })
  const works = []
  let lifted = 0
  for (const spots of strokes) {
    host.dispatchEvent(made('pointerdown', spots[0], { button: 0 }))
    const each = Math.max(1, Math.ceil(spots.length / frames))
    for (let at = 1; at < spots.length; at += each) {
      const part = spots.slice(at, at + each)
      const began = performance.now()
      host.dispatchEvent(made('pointermove', part.at(-1), { coalescedEvents: part.map((one) => made('pointermove', one)) }))
      await frame()
      await painted()
      works.push(performance.now() - began)
    }
    const began = performance.now()
    host.dispatchEvent(made('pointerup', spots.at(-1), { button: 0, buttons: 0, pressure: 0 }))
    await frame()
    await painted()
    lifted = performance.now() - began
  }
  works.sort((a, b) => a - b)
  return { p50: works[works.length >> 1], p95: works[Math.floor(works.length * 0.95)], max: works.at(-1), lifted }
}"""
Spot = tuple[float, float]
def curve(knots: list[Spot]) -> list[Spot]:
    out: list[Spot] = []
    for at in range(len(knots) - 1):
        a, b = knots[max(0, at - 1)], knots[at]
        c, d = knots[at + 1], knots[min(len(knots) - 1, at + 2)]
        many = max(2, math.ceil(math.dist(b, c) / 1.3))
        for one in range(many):
            t = one / many
            out.append(tuple(0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t**3) for p, q, r, s in zip(a, b, c, d, strict=True)))
    return [*out, knots[-1]]
WORD = [
    [*curve([(0, 0), (18, 0)]), *curve([(18, 0), (1, 22)]), *curve([(1, 22), (20, 22)])],
    curve([(34, 14), (44, 13), (52, 8), (46, 1), (37, 4), (33, 14), (38, 24), (48, 25), (56, 19)]),
    curve([(70, -8), (71, 10), (74, 19), (81, 22), (85, 17), (83, 13)]),
    curve([(98, 18), (99, 21), (96, 27)]),
]
def check(good: bool, what: str) -> None:
    if good:
        say(f"ok   {what}")
    else:
        wrong(what)
def meant(strokes: list[list[Spot]], width: float, clip: dict[str, float]) -> Image.Image:
    size = (round(clip["width"] * FINE), round(clip["height"] * FINE))
    image = Image.new("L", size, 0)
    draw = ImageDraw.Draw(image)
    half = width * FINE / 2
    for spots in strokes:
        for one, other in zip(spots, spots[1:], strict=False):
            steps = max(1, math.ceil(math.dist(one, other) * FINE))
            for step in range(steps + 1):
                x = (one[0] + (other[0] - one[0]) * step / steps - clip["x"]) * FINE
                y = (one[1] + (other[1] - one[1]) * step / steps - clip["y"]) * FINE
                draw.ellipse((x - half, y - half, x + half, y + half), fill=255)
    return image
def inked(page: Page, clip: dict[str, float]) -> Image.Image:
    return Image.open(io.BytesIO(page.screenshot(clip=clip))).convert("L").point(lambda tone: 255 if tone < 128 else 0)
def amount(image: Image.Image) -> int:
    return image.histogram()[255]
def compared(page: Page, strokes: list[list[Spot]], width: float, clip: dict[str, float]) -> tuple[float, int]:
    ideal = meant(strokes, width, clip)
    seen = inked(page, clip).resize(ideal.size, Image.Resampling.NEAREST)
    share = amount(ImageChops.difference(ideal, seen)) / amount(ideal)
    reach = round(ASTRAY * FINE)
    wide = meant(strokes, width + 2 * ASTRAY, clip)
    stray = amount(ImageChops.subtract(seen, wide))
    path = meant(strokes, 0.5, clip)
    grown = seen.reduce(2)
    for _ in range(reach // 2):
        grown = ImageChops.lighter(grown, ImageChops.lighter(ImageChops.lighter(ImageChops.offset(grown, 1, 0), ImageChops.offset(grown, -1, 0)), ImageChops.lighter(ImageChops.offset(grown, 0, 1), ImageChops.offset(grown, 0, -1))))
    missed = amount(ImageChops.subtract(path, grown.resize(path.size, Image.Resampling.NEAREST).point(lambda tone: 255 if tone else 0)))
    return share, stray + missed
def zoom(page: Page, y: int, scale: float) -> None:
    page.evaluate("(camera) => { window.ordenApp.workspace.active.camera = camera }", {"x": 3.37, "y": y, "scale": scale})
    page.wait_for_timeout(500)
def fresh(page: Page, kind: str) -> tuple[float, float]:
    selector, make, _, _ = KINDS[kind]
    page.evaluate(f"() => window.ordenApp.workspace.{make}()")
    page.wait_for_selector(f"{selector}:visible", timeout=15000)
    page.wait_for_timeout(900)
    pen = page.locator(".cluster:visible button.pen").first
    if pen.get_attribute("aria-pressed") != "true":
        pen.click()
    box = page.locator(f"{selector}:visible").first.bounding_box()
    assert box
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
def written(page: Page, kind: str, mode: str) -> None:
    _, _, middle, scales = KINDS[kind]
    for scale in scales:
        cx, cy = fresh(page, kind)
        zoom(page, middle, scale)
        left, top = round(cx - 50), round(cy - 10)
        strokes = [[(x + left, y + top) for x, y in spots] for spots in WORD]
        width = PEN if mode == "screen" else PEN * scale
        clip = {"x": left - ROOM, "y": top - ROOM, "width": 100 + 2 * ROOM, "height": 30 + 2 * ROOM}
        page.evaluate(GESTURE, [strokes, 20])
        page.mouse.move(cx - 300, cy + 250)
        page.wait_for_timeout(1500)
        name = f"{kind}-{mode}-{scale}x"
        shot(page, f"ink-zoomed-{name}", clip=clip)
        share, astray = compared(page, strokes, width, clip)
        said = f"{name}: {share:.2f} of the area differs from the hand, {astray} sixteenths of a pixel more than {ASTRAY} px off"
        check(share < SHARE if mode == "page" and scale > 1 else astray < 20, said)
def long(page: Page, kind: str, mode: str) -> None:
    _, _, middle, scales = KINDS[kind]
    for scale in (1, scales[-1]):
        cx, cy = fresh(page, kind)
        zoom(page, middle, scale)
        spots = [(cx + math.cos(at / 40) * (40 + at / 80), cy + math.sin(at / 40) * (40 + at / 80)) for at in range(LONG)]
        took = page.evaluate(GESTURE, [[spots], 400])
        say(f"{kind}, {mode}, a stroke of {LONG} points at {scale}x: a frame p50 {took['p50']:.1f} p95 {took['p95']:.1f} max {took['max']:.0f} ms, lifted in {took['lifted']:.0f} ms")
def drive(browser: Browser) -> None:
    pens = json.dumps({"pens": [{"tool": "pen", "size": PEN, "opacity": 1, "colour": "#000000"}]})
    for mode in ("screen", "page"):
        page = DRIVE.page(browser, viewport={"width": 1200, "height": 800}, color_scheme="light")
        page.context.add_init_script(f"localStorage.setItem('orden:pens', {json.dumps(pens)}); localStorage.setItem('orden:pen-width', '{mode}')")
        DRIVE.open(page)
        for kind in KINDS:
            written(page, kind, mode)
            long(page, kind, mode)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "small handwriting keeps its shape however far the view is zoomed in"))
