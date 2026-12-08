from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
KINDS = {"canvas": (".canvas", "createCanvas"), "pages": (".pages", "createPages")}
LINE = [(x, (x // 10) % 2 * 6) for x in range(-40, 41, 10)]
LOOP = [(-70, -40), (0, -50), (70, -40), (80, 0), (70, 50), (0, 55), (-70, 50), (-80, 0), (-72, -36)]
INK = """() => {
  const all = []
  const walk = (one) => {
    if (!one || typeof one !== 'object') return
    if (Array.isArray(one.ink)) all.push(...one.ink)
    else Object.values(one).forEach(walk)
  }
  walk(JSON.parse(window.ordenApp.workspace.active.note.text))
  return all.map((one) => JSON.stringify(one.points).slice(0, 60))
}"""
CAMERA = "() => ({ ...window.ordenApp.workspace.active.camera })"
class Mouse:
    def __init__(self, page: Page, selector: str) -> None:
        self.page = page
        box = page.locator(selector).first.bounding_box()
        assert box
        self.x = box["x"] + box["width"] / 2
        self.y = box["y"] + box["height"] / 2 - 60
    def drag(self, points: list[tuple[int, int]], button: str = "left", shown: str = "") -> None:
        mouse = self.page.mouse
        mouse.move(self.x + points[0][0], self.y + points[0][1])
        mouse.down(button=button)
        for x, y in points[1:]:
            mouse.move(self.x + x, self.y + y, steps=3)
            self.page.wait_for_timeout(16)
        if shown:
            shot(self.page, shown)
        mouse.up(button=button)
        self.page.wait_for_timeout(1500)
def check(good: bool, what: str) -> None:
    if good:
        say(f"ok   {what}")
    else:
        wrong(what)
def choose(page: Page, label: str, shown: str) -> None:
    page.evaluate("() => window.ordenApp.settings.show('editor')")
    select = page.get_by_label("Middle mouse button", exact=True).first
    select.scroll_into_view_if_needed()
    shot(page, shown)
    select.click()
    page.get_by_role("option", name=label, exact=True).first.click()
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    page.wait_for_timeout(500)
def tried(page: Page, kind: str) -> None:
    selector, make = KINDS[kind]
    wait_for(page, "window.ordenApp.workspace.spaces.length > 0", "a space")
    page.evaluate(f"() => window.ordenApp.workspace.{make}()")
    page.wait_for_selector(selector, timeout=15000)
    page.wait_for_timeout(900)
    page.locator(".cluster button.pen").first.click()
    mouse = Mouse(page, selector)
    was = page.evaluate(CAMERA)
    up = [(0, 0), (0, -20), (0, -40), (0, -60)]
    mouse.drag(up, "middle")
    check(page.evaluate(CAMERA) != was and not page.evaluate(INK), f"{kind}: the middle button pans to begin with")
    choose(page, "Lasso", f"middle-button-{kind}-setting")
    mouse.drag(LINE)
    was = page.evaluate(CAMERA)
    before = page.evaluate(INK)
    mouse.drag(LOOP, "middle", f"middle-button-{kind}-lasso")
    check(len(before) == 1 and page.evaluate(INK) == before, f"{kind}: going round draws and rubs out nothing")
    check(page.evaluate(CAMERA) == was, f"{kind}: going round leaves the view where it was")
    shot(page, f"middle-button-{kind}-caught")
    for turn in (1, 2):
        away = 60 * (turn - 1)
        mouse.drag([(0, away), (0, away + 20), (0, away + 40), (0, away + 60)])
        after = page.evaluate(INK)
        check(len(after) == 1 and after != before, f"{kind}: the left button moves what was caught, time {turn}")
        before = after
    shot(page, f"middle-button-{kind}-moved")
    mouse.drag([(150, -60), (150, -60)], "middle")
    mouse.drag([(x, y + 120) for x, y in LINE])
    check(len(page.evaluate(INK)) == 2, f"{kind}: a middle click lets go, and the pen writes over it again")
    if kind == "canvas":
        was = page.evaluate(CAMERA)
        page.keyboard.down(" ")
        mouse.drag(up)
        page.keyboard.up(" ")
        check(page.evaluate(CAMERA) != was and len(page.evaluate(INK)) == 2, f"{kind}: Space still pans")
        mouse.drag([(x, y + 60) for x, y in LOOP], "middle")
    else:
        mouse.drag([(x, y + 120) for x, y in LOOP], "middle")
    page.keyboard.press("Delete")
    page.wait_for_timeout(1500)
    check(not page.evaluate(INK), f"{kind}: Delete takes what the middle button caught")
def drive(browser: Browser) -> None:
    for kind in KINDS:
        page = DRIVE.page(browser, viewport={"width": 1200, "height": 800}, color_scheme="dark")
        DRIVE.open(page)
        tried(page, kind)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "the middle mouse button pans or goes round, on a canvas and in a notebook"))
