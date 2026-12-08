from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
KINDS = {"canvas": (".canvas", "createCanvas"), "pages": (".pages", "createPages")}
TAIL = """([selector, points]) => {
  const on = document.querySelector(selector)
  points.forEach(([clientX, clientY], at) => {
    const last = at === points.length - 1
    const type = at === 0 ? 'pointerdown' : last ? 'pointerup' : 'pointermove'
    on.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 77, pointerType: 'pen', clientX, clientY,
      button: at === 0 || last ? 5 : -1, buttons: last ? 0 : 32, pressure: last ? 0 : 0.5,
    }))
  })
}"""
class Pen:
    def __init__(self, page: Page, selector: str) -> None:
        self.page = page
        self.selector = selector
        self.wire = page.context.new_cdp_session(page)
        box = page.locator(selector).first.bounding_box()
        assert box
        self.x = box["x"] + box["width"] / 2
        self.y = box["y"] + box["height"] / 2 - 60
    def at(self, points: list[tuple[int, int]]) -> list[list[float]]:
        return [[self.x + x, self.y + y] for x, y in points]
    def send(self, kind: str, at: list[float], button: str, buttons: int) -> None:
        self.wire.send(
            "Input.dispatchMouseEvent",
            {
                "type": kind, "x": at[0], "y": at[1], "button": button, "buttons": buttons,
                "pointerType": "pen", "force": 0.5 if buttons else 0, "clickCount": 1,
            },
        )
        self.page.wait_for_timeout(16)
    def draw(self, points: list[tuple[int, int]], held: bool = False, shown: str = "") -> None:
        button, buttons = ("right", 2) if held else ("left", 1)
        way = self.at(points)
        self.send("mouseMoved", way[0], "none", 0)
        self.send("mousePressed", way[0], button, buttons)
        for one in way[1:]:
            self.send("mouseMoved", one, button, buttons)
        if shown:
            shot(self.page, shown)
        self.send("mouseReleased", way[-1], button, 0)
        self.page.wait_for_timeout(250)
    def tail(self, points: list[tuple[int, int]]) -> None:
        self.page.evaluate(TAIL, [self.selector, self.at(points)])
        self.page.wait_for_timeout(250)
LINE = [(x, (x // 10) % 2 * 6) for x in range(-40, 41, 10)]
LOOP = [(-70, -40), (0, -50), (70, -40), (80, 0), (70, 50), (0, 55), (-70, 50), (-80, 0), (-72, -36)]
THROUGH = [(0, -30), (0, -10), (0, 0), (0, 10), (0, 30)]
def ink(page: Page) -> list[dict]:
    return page.evaluate(
        "() => { const all = []; const seen = JSON.parse(window.ordenApp.workspace.active.note.text);"
        " const walk = (one) => { if (!one || typeof one !== 'object') return;"
        " if (Array.isArray(one.ink)) all.push(...one.ink); else Object.values(one).forEach(walk) }; walk(seen);"
        " return all.map((one) => ({ id: one.id, at: JSON.stringify(one.points).slice(0, 60) })) }"
    )
def expect(page: Page, count: int, what: str) -> list[dict]:
    page.wait_for_timeout(1500)
    held = ink(page)
    if len(held) != count:
        wrong(f"{what}: {len(held)} strokes rather than {count}")
    else:
        say(f"ok   {what}")
    return held
def choose(page: Page, label: str, shown: str = "") -> None:
    page.evaluate("() => window.ordenApp.settings.show('editor')")
    select = page.get_by_label("Pen button", exact=True).first
    select.scroll_into_view_if_needed()
    select.click()
    page.wait_for_timeout(300)
    if shown:
        shot(page, shown)
    page.get_by_role("option", name=label, exact=True).first.click()
    page.wait_for_timeout(200)
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    page.wait_for_timeout(500)
def camera(page: Page) -> dict:
    return page.evaluate("() => ({ ...window.ordenApp.workspace.active.camera })")
def tried(page: Page, kind: str) -> None:
    selector, make = KINDS[kind]
    wait_for(page, "window.ordenApp.workspace.spaces.length > 0", "a space")
    page.evaluate(f"() => window.ordenApp.workspace.{make}()")
    page.wait_for_selector(selector, timeout=15000)
    page.wait_for_timeout(900)
    page.locator(".cluster button.pen").first.click()
    pen = Pen(page, selector)
    pen.draw(LINE)
    expect(page, 1, f"{kind}: the tip writes")
    pen.draw(THROUGH, held=True)
    expect(page, 0, f"{kind}: the button is the eraser to begin with")
    choose(page, "Lasso", f"pen-button-{kind}-setting")
    pen.draw(LINE)
    before = expect(page, 1, f"{kind}: the tip writes with the button set to the lasso")
    pen.draw(LOOP, held=True, shown=f"pen-button-{kind}-lasso")
    expect(page, 1, f"{kind}: going round with the button held draws and rubs out nothing")
    shot(page, f"pen-button-{kind}-caught")
    for turn in (1, 2):
        away = 60 * (turn - 1)
        pen.draw([(0, away), (0, away + 20), (0, away + 40), (0, away + 60)])
        after = expect(page, 1, f"{kind}: the tip alone on what was caught writes nothing, time {turn}")
        if after and before and (after[0]["id"] != before[0]["id"] or after[0]["at"] == before[0]["at"]):
            wrong(f"{kind}: what was caught did not move, time {turn}")
        before = after
    shot(page, f"pen-button-{kind}-moved")
    pen.draw([(150, -60), (150, -60)])
    expect(page, 1, f"{kind}: a tap outside lets go and leaves no dot")
    pen.draw([(x, y + 120) for x, y in LINE])
    expect(page, 2, f"{kind}: the tip writes over it again")
    pen.tail([(0, 80), (0, 100), (0, 120), (0, 140), (0, 160)])
    expect(page, 0, f"{kind}: the eraser end still rubs out")
    choose(page, "Pan")
    was = camera(page)
    pen.draw([(0, 0), (0, -20), (0, -40), (0, -60)], held=True)
    expect(page, 0, f"{kind}: set to pan, the button writes nothing")
    if camera(page) == was:
        wrong(f"{kind}: set to pan, the button did not move the view")
    choose(page, "None")
    pen.draw(LINE, held=True)
    expect(page, 1, f"{kind}: set to none, the tip writes with the button held")
def cards(page: Page) -> list[int]:
    page.wait_for_timeout(1500)
    return page.evaluate("() => JSON.parse(window.ordenApp.workspace.active.note.text).nodes.map((one) => one.y)")
def card_carried(page: Page) -> None:
    choose(page, "Lasso")
    pen = Pen(page, ".canvas")
    page.locator(".cluster button[aria-label=Select]").click()
    page.mouse.dblclick(pen.x - 250, pen.y)
    page.keyboard.type("Card")
    page.keyboard.press("Escape")
    page.locator(".cluster button.pen").first.click()
    before = cards(page)
    held = len(ink(page))
    pen.draw([(-450, -150), (-50, -150), (-50, 150), (-450, 150), (-450, -140)], held=True)
    pen.draw([(-250, 0), (-250, 40), (-250, 80), (-250, 100)])
    after = cards(page)
    shot(page, "pen-button-canvas-card")
    if len(before) != 1 or len(after) != 1 or after[0] - before[0] < 60 or len(ink(page)) != held:
        wrong(f"canvas: a card gone round with the button held was not moved by the tip: {before} to {after}")
    else:
        say("ok   canvas: a card gone round with the button held is moved by the tip")
def drive(browser: Browser) -> None:
    for kind in KINDS:
        page = DRIVE.page(browser, viewport={"width": 1200, "height": 800}, color_scheme="dark")
        DRIVE.open(page)
        tried(page, kind)
        if kind == "canvas":
            card_carried(page)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "a pen's button does what Settings says, on a canvas and in a notebook"))
