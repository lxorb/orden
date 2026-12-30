import canvas_kit as ck
import kit
from harness import Drive

DRIVE = Drive(__file__)
BAR = ".cluster:visible .bar"
PANEL = ".orden-layer.panel:visible"
PENS = "JSON.parse(localStorage.getItem('orden:pens') ?? '{}')"
UNDER = """() => {
  const shown = (one) => one.getClientRects().length > 0 && getComputedStyle(one).opacity !== '0'
  const bar = [...document.querySelectorAll('.cluster > .bar')].find(shown).getBoundingClientRect()
  return [...document.querySelectorAll('[data-region="status"] > *, [data-region="status"] footer > *, .fab')]
    .filter(shown)
    .filter((one) => {
      const box = one.getBoundingClientRect()
      return box.left < bar.right && box.right > bar.left && box.top < bar.bottom && box.bottom > bar.top
    })
    .map((one) => one.textContent.trim().slice(0, 30))
}"""
SHARE = """() => {
  const share = [...document.querySelectorAll('[data-note-head] button')].find((one) => one.textContent.trim() === 'Share')
  const box = share.getBoundingClientRect()
  return share.contains(document.elementFromPoint(box.left + 2, box.top + box.height / 2))
}"""
SETTLED = "() => document.getAnimations().every((one) => one.playState !== 'running')"
LANDS = """() => addEventListener('pointerup', ({ target }) => {
  const spots = (window.__spots = [])
  const look = () => {
    const box = target.closest('.bar').getBoundingClientRect()
    if (spots.push([box.x, box.y]) < 60) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}, { once: true, capture: true })"""
STRAYED = """() => {
  const [endX, endY] = window.__spots.at(-1)
  return window.__spots.length === 60 && [Math.max(...window.__spots.map(([x, y]) => Math.hypot(x - endX, y - endY)))]
}"""
def pen(page, index: int = 0):
    return page.locator(".cluster:visible button.pen").nth(index)
def carry(page, dock: str) -> None:
    box = ck.surface(page).bounding_box()
    edges = {"left": (30, box["height"] / 2), "right": (box["width"] - 30, box["height"] / 2),
             "top": (box["width"] / 2, 20), "bottom": (box["width"] / 2, box["height"] - 20)}
    grip = page.locator('.cluster:visible [aria-label="Move the bar"]').bounding_box()
    x, y = edges[dock]
    ck.drag(page, (grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2), (box["x"] + x, box["y"] + y))
    docked(page, dock)
def docked(page, dock: str) -> None:
    page.locator(f".cluster.{dock}:visible .bar").wait_for()
    ck.surface(page).focus()
    page.wait_for_function(SETTLED)
def beside(page, of: dict, along: bool) -> ck.Spot:
    whole = ck.surface(page).bounding_box()
    x, y = of["x"] + of["width"] / 2, of["y"] + of["height"] / 2
    if along:
        right = of["x"] + of["width"] + 90
        return (right if right < whole["x"] + whole["width"] - 90 else of["x"] - 150), y
    below = of["y"] + of["height"] + 90
    return x, (below if below < whole["y"] + whole["height"] - 40 else of["y"] - 90)
@DRIVE.part(**kit.TABLET)
def settings_kept(page) -> None:
    ck.board(DRIVE, page)
    pen(page).tap()
    pen(page).tap()
    page.locator(f'{PANEL} [aria-label="Colour 4"]').tap()
    page.locator('input[aria-label="Opacity"]').fill("0.2")
    page.locator('input[aria-label="Width"]').first.fill("9")
    page.keyboard.press("Escape")
    page.locator(PANEL).wait_for(state="detached")
    ck.pen(page, ck.middle(page, -150, 0), ck.middle(page, 150, 40))
    ck.keeps(DRIVE, page, "plane.orden?.ink?.[0]?.opacity === 0.2", "a stroke as faint as the pen was set")
    page.locator('[aria-label="Move the bar"]').tap()
    page.locator('button[aria-label="The pens"]').tap()
    pen(page).wait_for()
    page.reload()
    DRIVE.ready(page)
    pen(page).wait_for()
    DRIVE.check(page.locator(".cluster:visible button.pen").count() == 3, "the bar does not hold three pens")
    pen(page).tap()
    pen(page).tap()
    page.locator(PANEL).wait_for()
    left = page.locator('input[aria-label="Opacity"]').input_value(), page.locator('input[aria-label="Width"]').first.input_value()
    DRIVE.check(left == ("0.2", "9"), f"the pen came back as {left}, not as it was set")
    DRIVE.shot(page, "settings")
@DRIVE.part(**kit.DESK)
def docks(page) -> None:
    for kind in ("canvas", "pages"):
        if kind == "canvas":
            ck.board(DRIVE, page)
        else:
            ck.notebook(DRIVE, page)
        docked(page, "bottom")
        under = page.evaluate(UNDER)
        DRIVE.check(not under, f"[{kind}] these sit under the pen bar: {under}")
        for dock in ("left", "right", "top", "bottom"):
            page.evaluate(LANDS)
            carry(page, dock)
            [far] = DRIVE.wait_for(page, f"({STRAYED})()", "the bar to land")
            DRIVE.check(far < 11, f"[{kind}] let go at the {dock} the bar was {far:.0f} px away from its place there")
        ck.strokes(DRIVE, page, 0, f"[{kind}] nothing drawn while the bar was carried")
    page.set_viewport_size({"width": 560, "height": 860})
    ck.board(DRIVE, page, name="Narrow")
    carry(page, "top")
    DRIVE.check(page.evaluate(SHARE), "the bar on the top edge of a narrow window covers Share")
    page.reload()
    DRIVE.ready(page)
    docked(page, "top")
@DRIVE.part(**kit.DESK)
def panels(page) -> None:
    ck.board(DRIVE, page)
    pen(page, 1).click()
    for dock in ("bottom", "left"):
        carry(page, dock)
        for name, opener in (("pen", pen(page, 1)), ("colour", page.locator(".cluster:visible button.swatch").first)):
            opener.click()
            page.locator(PANEL).wait_for()
            box = page.locator(PANEL).bounding_box()
            page.mouse.click(box["x"] + 12, box["y"] + 12)
            DRIVE.check(page.locator(PANEL).count(), f"[{dock}] a press on the {name} panel closed it")
            page.mouse.click(*beside(page, box, dock == "bottom"))
            page.locator(PANEL).wait_for(state="detached")
        had = len(ck.saved(page).get("orden", {}).get("ink", []))
        start = beside(page, page.locator(BAR).bounding_box(), dock == "bottom")
        ck.drag(page, start, (start[0] + 48, start[1] + 8))
        ck.strokes(DRIVE, page, had + 1, f"[{dock}] a stroke drawn beside the bar")
@DRIVE.part(**kit.DESK)
def colours(page) -> None:
    ck.board(DRIVE, page)
    page.locator('.cluster:visible button[aria-label="Colour"]').click()
    page.locator(f'{PANEL} [aria-label="Another colour"]').click()
    hue, field = (page.locator(f"{PANEL} .picker {part}") for part in (".hue", ".area"))
    hue.hover()
    across = hue.bounding_box()
    page.mouse.click(across["x"] + across["width"] / 3, across["y"] + across["height"] / 2)
    area = field.bounding_box()
    ck.drag(page, (area["x"] + 4, area["y"] + 4), (area["x"] + area["width"] - 2, area["y"] + 2))
    picked = page.evaluate(f"() => {{ const kept = {PENS}; return kept.pens[kept.at ?? 0].colour }}")
    red, green, blue = (int(picked[at : at + 2], 16) for at in (1, 3, 5))
    DRIVE.check(green > 220 and red < 40 and blue < 40, f"the pen took {picked}, not the green picked for it")
    page.locator(f'{PANEL} input[aria-label="Hex"]').fill("#e0895c")
    page.keyboard.press("Enter")
    page.keyboard.press("Escape")
    ck.surface(page).focus()
    page.keyboard.press("d")
    ck.drag(page, ck.middle(page, -100, 0), ck.middle(page, 100, 0))
    ck.keeps(DRIVE, page, "plane.orden?.ink?.[0]?.color === '#e0895c'", "a stroke in the colour typed for the pen")
AT = """() => {
  const at = document.activeElement
  return [at.closest('.orden-layer.panel') !== null, at.getAttribute('aria-label') ?? at.className]
}"""
@DRIVE.part(**kit.DESK)
def by_keys(page) -> None:
    ck.board(DRIVE, page)
    ck.surface(page).focus()
    page.keyboard.press("d")
    ck.drag(page, ck.middle(page, -100, 0), ck.middle(page, 100, 0))
    page.locator('.cluster:visible button[aria-label="Undo"]:enabled').wait_for()
    opener = page.locator('.cluster:visible button[aria-label="Colour"]')
    for dock in ("bottom", "left"):
        carry(page, dock)
        opener.focus()
        page.keyboard.press("Enter")
        page.locator(PANEL).wait_for()
        page.keyboard.press("Tab")
        DRIVE.check(page.evaluate(AT) == [True, "Colour 1"], f"[{dock}] Tab from the key went to {page.evaluate(AT)}")
        page.keyboard.press("Shift+Tab")
        DRIVE.check(page.evaluate(AT) == [False, "Colour"], f"[{dock}] Shift+Tab from the panel went to {page.evaluate(AT)}")
        wheel = page.locator(f'{PANEL} [aria-label="Another colour"]')
        page.wait_for_function(SETTLED)
        was = wheel.bounding_box()
        wheel.click()
        page.locator(f"{PANEL} .picker").wait_for()
        page.wait_for_function(SETTLED)
        now = wheel.bounding_box()
        DRIVE.check(abs(now["y"] + now["height"] / 2 - was["y"] - was["height"] / 2) < 1, f"[{dock}] the dot that was pressed went from {was['y']} to {now['y']}")
        page.locator(f'{PANEL} input[aria-label="Hex"]').focus()
        page.keyboard.press("Tab")
        DRIVE.check(page.evaluate(AT) == [False, "Undo"], f"[{dock}] Tab from the end of the panel went to {page.evaluate(AT)}")
        page.keyboard.press("Escape")
        page.locator(PANEL).wait_for(state="detached")
raise SystemExit(DRIVE.play("the pens stay as they are set, and their bar docks anywhere without covering anything"))
