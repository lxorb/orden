import json
import math
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
KINDS = {"canvas": (".canvas", "createCanvas"), "pages": (".pages", "createPages")}
Spot = tuple[float, float]
HOOK: list[Spot] = [(75, -85), (54, -71), (29, -42), (10, -3), (0, 37), (4, 74), (24, 88), (46, 86), (76, 76)]
LOOP: list[Spot] = [(38 + 40 * math.cos(math.radians(72 * at - 90)), 40 * math.sin(math.radians(72 * at - 90))) for at in range(6)]
LINE: list[Spot] = [(0, 0), (25, 6), (50, 0), (75, -6), (100, 0)]
WRITE = """async ([strokes, together]) => {
  const host = [...document.querySelectorAll('.pages, .canvas')].find((one) => one.getClientRects().length > 0)
  const made = (type, id, [x, y], over = {}) => new PointerEvent(type, {
    pointerId: id, pointerType: 'pen', isPrimary: true, bubbles: true, cancelable: true, composed: true,
    button: -1, buttons: 1, pressure: 0.5, clientX: x, clientY: y, ...over,
  })
  const frame = () => new Promise((done) => requestAnimationFrame(done))
  let id = 70
  for (const { spots, end } of strokes) {
    id += 1
    host.dispatchEvent(made('pointerdown', id, spots[0], { button: 0 }))
    const moved = spots.slice(1, end === 'pointerup' ? -1 : undefined)
    for (let at = 0; at < moved.length; at += together) {
      const part = moved.slice(at, at + together)
      const coalescedEvents = part.map((one) => made('pointermove', id, one))
      host.dispatchEvent(made('pointermove', id, part.at(-1), { coalescedEvents }))
      await frame()
    }
    host.dispatchEvent(made(end, id, end === 'pointerup' ? spots.at(-1) : [0, 0], { button: 0, buttons: 0, pressure: 0 }))
  }
}"""
INK = "(JSON.parse(window.ordenApp.workspace.active.note.text).orden?.ink ?? JSON.parse(window.ordenApp.workspace.active.note.text).ink ?? [])"
def points(stroke: dict) -> list[Spot]:
    flat = stroke["points"]
    return [(flat[at], flat[at + 1]) for at in range(0, len(flat), 6)]
def sharpest(line: list[Spot]) -> float:
    ways = [math.atan2(b[1] - a[1], b[0] - a[0]) for a, b in zip(line, line[1:], strict=False)]
    return max((abs(math.degrees(math.remainder(b - a, math.tau))) for a, b in zip(ways, ways[1:], strict=False)), default=0)
def check(good: bool, what: str) -> None:
    if good:
        say(f"ok   {what}")
    else:
        wrong(what)
def tried(page: Page, kind: str, together: int) -> None:
    selector, make = KINDS[kind]
    page.evaluate(f"() => window.ordenApp.workspace.{make}()")
    page.wait_for_selector(f"{selector}:visible", timeout=15000)
    pen = page.locator(".cluster:visible button.pen").first
    if pen.get_attribute("aria-pressed") != "true":
        pen.click()
    box = page.locator(f"{selector}:visible").first.bounding_box()
    assert box
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    meant = [
        ("a hook", HOOK, -180, 0, "pointerup"),
        ("a loop", LOOP, -60, 0, "pointerup"),
        ("a line the browser breaks off", LINE, 60, -40, "pointercancel"),
        ("the line after it", LINE, 60, 40, "pointerup"),
    ]
    strokes = [{"spots": [[cx + left + x, cy + top + y] for x, y in spots], "end": end} for _, spots, left, top, end in meant]
    page.evaluate(WRITE, [strokes, together])
    name = f"{kind}-{'held-back' if together > 1 else 'one-by-one'}"
    here = f"window.ordenApp.workspace.active.kind === '{kind}' && {INK}.length"
    DRIVE.waited(page, f"{here} === {len(meant)}", f"{name}: the {len(meant)} strokes", 6)
    shot(page, name, clip={"x": cx - 220, "y": cy - 120, "width": 440, "height": 240})
    kept = [points(one) for one in page.evaluate(f"() => {INK}")]
    scale = page.evaluate("() => window.ordenApp.workspace.active.camera?.scale ?? 1")
    if len(kept) != len(meant):
        return
    for (what, spots, _, _, _), line in zip(meant, kept, strict=True):
        across = [spots[-1][0] - spots[0][0], spots[-1][1] - spots[0][1]]
        seen = [(line[-1][0] - line[0][0]) * scale, (line[-1][1] - line[0][1]) * scale]
        check(math.dist(across, seen) < 1, f"{name}: {what} ends where the pen left the glass ({math.dist(across, seen):.1f} px off)")
        check(sharpest(line) < 40, f"{name}: {what} is round ({sharpest(line):.0f} degrees at its sharpest, {len(line)} points)")
def drive(browser: Browser) -> None:
    pens = json.dumps({"pens": [{"tool": "pen", "size": 2, "opacity": 1, "colour": "ink"}]})
    page = DRIVE.page(browser, viewport={"width": 1200, "height": 800}, device_scale_factor=2, color_scheme="dark")
    page.context.add_init_script(f"localStorage.setItem('orden:pens', {json.dumps(pens)})")
    DRIVE.open(page)
    wait_for(page, "window.ordenApp.workspace.spaces.length > 0", "a space")
    for kind in KINDS:
        for together in (1, 2):
            tried(page, kind, together)
raise SystemExit(DRIVE.run(drive, "ink written fast stays round and ends where the pen does"))
