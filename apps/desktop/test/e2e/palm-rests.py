from playwright.sync_api import Browser, Page
from harness import Drive

NEEDS = ("chromium",)
DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
KINDS = {"canvas": ("createCanvas", "d"), "pages": ("createPages", "d")}
Spot = tuple[float, float]
SEEN = """() => {
  const { camera, note } = window.ordenApp.workspace.active
  const kept = JSON.parse(note.text)
  return [camera?.x ?? 0, camera?.y ?? 0, camera?.scale ?? 1, camera?.turn ?? 0, (kept.orden?.ink ?? kept.ink ?? []).length]
}"""
FRAME = "() => new Promise((done) => requestAnimationFrame(() => done(true)))"
HEARS = "addEventListener('pointerup', (event) => event.pointerType === 'pen' && (window.penAt = performance.now()), true)"
def check(good: bool, what: str) -> None:
    if good:
        say(f"ok   {what}")
    else:
        wrong(what)
class Glass:
    def __init__(self, page: Page, cdp) -> None:
        self.page, self.cdp = page, cdp
        self.touches: dict[int, Spot] = {}
    def touch(self, kind: str, **moved: Spot | None) -> None:
        for name, at in moved.items():
            number = int(name[1:])
            if at is None:
                self.touches.pop(number)
            else:
                self.touches[number] = at
        points = [{"x": x, "y": y, "id": number, "radiusX": 20, "radiusY": 24} for number, (x, y) in self.touches.items()]
        self.cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
        self.page.evaluate(FRAME)
    def pen(self, kind: str, at: Spot, held: int) -> None:
        button = "left" if held or kind == "mouseReleased" else "none"
        self.cdp.send(
            "Input.dispatchMouseEvent",
            {"type": kind, "x": at[0], "y": at[1], "button": button, "buttons": held, "pointerType": "pen", "force": 0.5 * held, "clickCount": 1},
        )
        self.page.evaluate(FRAME)
    def writes(self, x: float, y: float) -> None:
        self.pen("mousePressed", (x, y), 1)
        for step in range(1, 12):
            self.pen("mouseMoved", (x + step * 8, y + (step % 3) * 6), 1)
        self.pen("mouseReleased", (x + 88, y), 0)
    def pen_away(self, kind: str, strokes: int) -> None:
        said = f"{kind}: {strokes} strokes kept and the pen away"
        DRIVE.waited(self.page, f"({SEEN})()[4] === {strokes} && performance.now() - window.penAt > 600", said, 8)
def tried(page: Page, kind: str) -> None:
    make, key = KINDS[kind]
    page.evaluate(f"() => window.ordenApp.workspace.{make}()")
    page.wait_for_selector(f".{kind}:visible", timeout=15000)
    surface = page.locator(f".{kind}:visible").first
    wait_for(page, f"window.ordenApp.workspace.active.kind === '{kind}'", f"the {kind}")
    surface.focus()
    page.keyboard.press(key)
    box = surface.bounding_box()
    assert box
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    glass = Glass(page, page.context.new_cdp_session(page))
    glass.writes(cx - 200, cy - 160)
    glass.pen_away(kind, 1)
    before = page.evaluate(SEEN)
    glass.touch("touchStart", t1=(cx + 60, cy + 60))
    glass.touch("touchStart", t2=(cx + 130, cy + 70))
    for step in range(1, 8):
        glass.touch("touchMove", t1=(cx + 60 - step * 3, cy + 60 + step), t2=(cx + 130 + step * 4, cy + 70 + step * 5))
    resting = page.evaluate(SEEN)
    check(resting[2] != before[2], f"{kind}: the resting hand, taken for two fingers, had zoomed to {resting[2]:.2f}")
    glass.writes(cx - 200, cy - 80)
    wrote = page.evaluate(SEEN)
    check(wrote[:4] == before[:4], f"{kind}: the view is where it was once the pen writes ({before[:4]} and {wrote[:4]})")
    for step in range(1, 8):
        glass.touch("touchMove", t1=(cx + 40 + step * 9, cy + 60 - step * 12), t2=(cx + 160 - step * 8, cy + 110 + step * 6))
    glass.touch("touchEnd", t2=None)
    glass.touch("touchStart", t3=(cx + 150, cy + 80))
    glass.touch("touchMove", t3=(cx + 90, cy + 160))
    glass.writes(cx - 200, cy)
    glass.touch("touchEnd", t1=None, t3=None)
    glass.pen_away(kind, 3)
    after = page.evaluate(SEEN)
    check(after[:4] == before[:4], f"{kind}: and stays there as the hand shifts between two strokes ({after[:4]})")
    shot(page, kind)
    glass.touch("touchStart", t4=(cx - 60, cy))
    glass.touch("touchStart", t5=(cx + 60, cy))
    for step in range(1, 11):
        glass.touch("touchMove", t4=(cx - 60 - step * 3, cy), t5=(cx + 60 + step * 3, cy))
    glass.touch("touchEnd", t4=None, t5=None)
    zoomed = page.evaluate(SEEN)
    check(zoomed[2] > after[2] * 1.3, f"{kind}: two fingers zoom once the pen is away ({after[2]:.2f} to {zoomed[2]:.2f})")
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1100, "height": 820}, has_touch=True, color_scheme="dark")
    page.context.add_init_script(HEARS)
    DRIVE.open(page)
    wait_for(page, "window.ordenApp.workspace.spaces.length > 0", "a space")
    for kind in KINDS:
        tried(page, kind)
raise SystemExit(DRIVE.run(drive, "a hand may rest on the glass while the pen writes"))
