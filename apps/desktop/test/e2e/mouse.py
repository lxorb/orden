import json
from playwright.sync_api import Page
from harness import Drive
from kit import DESK
from tabs_kit import WS, middle, opened, tree

DRIVE = Drive(__file__)
MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
MENU = ".orden-layer.menu[role=menu]"
SURFACES = {"canvas": (".canvas", "createCanvas"), "pages": (".pages", "createPages")}
CAMERA = {
    "canvas": f"(() => {{ const c = {WS}.active.camera ?? {{ x: 0, y: 0, scale: 1 }}; return JSON.stringify([c.x, c.y, c.scale]) }})()",
    "pages": "(() => { const c = window.ordenApp.pages.current.store.camera ?? { x: 0, y: 0, scale: 1 }; return JSON.stringify([c.x, c.y, c.scale]) })()",
}
INK = """(() => {
  const all = []
  const walk = (one) => {
    if (!one || typeof one !== 'object') return
    if (Array.isArray(one.ink)) all.push(...one.ink)
    else Object.values(one).forEach(walk)
  }
  walk(JSON.parse(window.ordenApp.workspace.active.note.text))
  return JSON.stringify(all.map((one) => one.points.slice(0, 12)))
})()"""
LINE = [(x, x // 10 % 2 * 6) for x in range(-40, 41, 10)]
LOOP = [(-70, -40), (0, -50), (70, -40), (80, 0), (70, 50), (0, 55), (-70, 50), (-80, 0), (-72, -36)]
Spot = tuple[float, float]
def right_click(page: Page, at: Spot) -> None:
    page.mouse.click(*at, button="right")
    page.locator(f"{MENU} [role=menuitem]").first.wait_for()
    page.mouse.move(at[0] + 3, at[1] + 3)
    DRIVE.settled(page)
    DRIVE.check(page.locator(MENU).count(), "the menu went away after a right click")
    page.keyboard.press("Escape")
    page.locator(MENU).wait_for(state="detached")
def held(page: Page, at: Spot, label: str = "") -> None:
    page.mouse.move(*at)
    page.mouse.down(button="right")
    page.locator(f"{MENU} [role=menuitem]").first.wait_for()
    where = middle(page, f'{MENU} [role=menuitem]:has-text("{label}")') if label else (at[0] + 420, at[1] + 10)
    page.mouse.move(*where, steps=8)
    page.mouse.up(button="right")
    page.locator(MENU).wait_for(state="detached")
@DRIVE.part(**DESK)
def a_menu_stays_or_is_slid_onto(page: Page) -> None:
    opened(DRIVE, page, "Plan")
    tree(page)
    row = middle(page, "aside .row[data-path$='/Plan.md']")
    right_click(page, row)
    held(page, row)
    held(page, row, "Rename")
    DRIVE.wait_for(page, f"!!{WS}.naming", "the row to be renamed by letting go on Rename")
    page.keyboard.press("Escape")
    words = middle(page, ".cm-line:has-text('Words about')")
    right_click(page, words)
    held(page, words, "Duplicate")
    DRIVE.wait_for(page, f"{WS}.active.note.text.split('Words about').length === 3", "Duplicate by letting go on it")
def surface(page: Page, kind: str) -> Spot:
    selector, make = SURFACES[kind]
    page.evaluate(f"() => {WS}.{make}({WS}.activeSpace.root)")
    page.locator(f"{selector}:visible").first.wait_for()
    page.locator(".cluster:visible button.pen").first.wait_for()
    x, y = middle(page, f"{selector}:visible")
    return x, y - 60
def drag(page: Page, at: Spot, points: list[tuple[int, int]], button: str = "left") -> None:
    page.mouse.move(at[0] + points[0][0], at[1] + points[0][1])
    page.mouse.down(button=button)
    for x, y in points[1:]:
        page.mouse.move(at[0] + x, at[1] + y, steps=3)
        DRIVE.settled(page)
    page.mouse.up(button=button)
@DRIVE.part(**DESK)
def the_middle_button(page: Page) -> None:
    for kind in SURFACES:
        at = surface(page, kind)
        page.locator(".cluster:visible button.pen").first.click()
        was = page.evaluate(f"() => {CAMERA[kind]}")
        drag(page, at, [(0, 0), (0, -30), (0, -60)], "middle")
        DRIVE.wait_for(page, f"{CAMERA[kind]} !== {json.dumps(was)}", f"{kind}: the middle button to pan")
        page.evaluate("() => window.ordenApp.settings.show('editor')")
        page.get_by_label("Middle mouse button", exact=True).first.click()
        page.get_by_role("option", name="Lasso", exact=True).first.click()
        page.evaluate("() => { window.ordenApp.settings.open = false }")
        page.locator(".cluster:visible button.pen").first.wait_for()
        drag(page, at, LINE)
        DRIVE.wait_for(page, f"JSON.parse({INK}).length === 1", f"{kind}: a line drawn")
        was = page.evaluate(f"() => {CAMERA[kind]}")
        ink = page.evaluate(f"() => {INK}")
        drag(page, at, LOOP, "middle")
        drag(page, at, [(0, 0), (0, 20), (0, 60)])
        DRIVE.wait_for(
            page, f"JSON.parse({INK}).length === 1 && {INK} !== {json.dumps(ink)}", f"{kind}: what was caught to move"
        )
        DRIVE.check(page.evaluate(f"() => {CAMERA[kind]}") == was, f"{kind}: the middle button's lasso moved the view")
        page.keyboard.press("Delete")
        DRIVE.wait_for(page, f"{INK} === '[]'", f"{kind}: Delete to take what was caught")
        page.evaluate("() => window.ordenApp.settings.show('editor')")
        page.get_by_label("Middle mouse button", exact=True).first.click()
        page.get_by_role("option", name="Pan", exact=False).first.click()
        page.evaluate("() => { window.ordenApp.settings.open = false }")
@DRIVE.part(user_agent=MAC, **DESK)
def zoom_keys_on_a_mac(page: Page) -> None:
    text = "getComputedStyle(document.documentElement).getPropertyValue('--zoom')"
    for kind, key in (("canvas", "c"), ("pages", "w")):
        at = surface(page, kind)
        page.mouse.click(at[0] - 300, at[1])
        page.keyboard.press("Escape")
        page.keyboard.press(key)
        page.mouse.click(at[0], at[1] - 60)
        DRIVE.wait_for(
            page, "document.activeElement?.isContentEditable || document.activeElement?.matches('textarea')", f"{kind}: a card to write in"
        )
        was, size = page.evaluate(f"() => [{CAMERA[kind]}, {text}]")
        page.keyboard.type("hi")
        page.keyboard.press("Shift+Digit1")
        page.keyboard.press("Shift+Digit2")
        DRIVE.wait_for(
            page, "(document.activeElement.innerText ?? document.activeElement.value).includes('hi!@')", f"{kind}: Shift+1 and Shift+2 typed"
        )
        DRIVE.check(page.evaluate(f"() => {CAMERA[kind]}") == was, f"{kind}: a digit typed in a card moved the view")
        page.keyboard.press("Escape")
        page.mouse.click(at[0] - 300, at[1] + 200)
        page.keyboard.press("Escape")
        scale = f"JSON.parse({CAMERA[kind]})[2]"
        for chord, way in (("Meta+Equal", ">"), ("Meta+Minus", "<")):
            before = page.evaluate(f"() => {scale}")
            page.keyboard.press(chord)
            DRIVE.wait_for(page, f"{scale} {way} {before}", f"{kind}: {chord} to zoom it")
        page.keyboard.press("Meta+Equal")
        DRIVE.check(page.evaluate(f"() => {text}") == size, f"{kind}: zooming it changed the app's text size too")
@DRIVE.part(bare=True)
def several_cursors(browser) -> None:
    page = DRIVE.page(browser, **DESK)
    own = json.dumps(json.dumps({"edit.select-word": "Mod-d", "app.deselect-tab": None}))
    page.add_init_script(f"localStorage.setItem('orden:shortcuts', {own})")
    DRIVE.open(page)
    DRIVE.seed(page, "# Cursors\n\nalpha one alpha\nbeta one beta\ngamma one gamma\ndelta one delta\n")
    DRIVE.open_note(page, "Cursors")
    picked = "window.orden.state.selection.ranges.map((one) => window.orden.state.sliceDoc(one.from, one.to)).join('|')"
    def at(words: str) -> Spot:
        box = page.evaluate(
            "(words) => window.orden.coordsAtPos(window.orden.state.doc.toString().indexOf(words) + 1)", words
        )
        return box["left"] + 1, (box["top"] + box["bottom"]) / 2
    page.mouse.click(*at("alpha one"))
    page.keyboard.down("Alt")
    page.mouse.click(*at("gamma one"))
    page.keyboard.up("Alt")
    page.keyboard.type("X")
    DRIVE.wait_for(page, f"{WS}.active.note.text.split('X').length === 3", "a letter at both cursors")
    page.keyboard.press("Escape")
    page.mouse.click(*at("one alpha"))
    for _ in range(3):
        page.keyboard.press("Control+d")
    DRIVE.wait_for(page, f"{picked} === 'one|one|one'", "Ctrl+D to take the word and the next ones")
    page.keyboard.press("Escape")
    page.keyboard.down("Alt")
    page.keyboard.down("Shift")
    page.mouse.move(*at("one alpha"))
    page.mouse.down()
    x, y = at("one delta")
    page.mouse.move(x + 24, y, steps=8)
    page.mouse.up()
    page.keyboard.up("Shift")
    page.keyboard.up("Alt")
    DRIVE.wait_for(page, "window.orden.state.selection.ranges.length === 4", "a column over four lines")
raise SystemExit(DRIVE.play("the mouse and its buttons do what they say"))
