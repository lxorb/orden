import json
from playwright.sync_api import Page
from harness import Drive
from kit import DESK, PHONE
from tabs_kit import WS, front_is, middle, opened, tree

DRIVE = Drive(__file__)
LEFT = "# Kestrel\n\n## First part\n\nWords in the first part.\n\n## Second part\n\nWords in the second.\n"
RIGHT = "# Merlin\n\n## Something else\n\nWords nobody is looking for.\n"
RIGHT_SIDE, LEFT_SIDE = "aside.right", "aside[data-sidebar]:not(.right)"
HOLD, FOLLOW = '.tools .tool[aria-label="Stay on this note"]', '.tools .tool[aria-label="Follow the open note"]'
ROWS = "[...document.querySelectorAll('aside.right .body .row.heading .orden-row-label')].map((one) => one.textContent).join()"
SWITCHER = '[data-space-drop="switcher"]'
def outline(page: Page, wanted: str, what: str) -> None:
    DRIVE.waited(page, f"{ROWS} === {json.dumps(wanted)}", f"the outline of {wanted}: {what}", 10)
def sides(page: Page, left: str | None, right: str | None, what: str) -> None:
    said = f"{WS}.panel === {json.dumps(left)} && {WS}.rightPanel === {json.dumps(right)}"
    if not DRIVE.waited(page, said, f"{left} left and {right} right: {what}", 10):
        DRIVE.say(str(page.evaluate(f"() => [{WS}.panel, {WS}.rightPanel]")))
@DRIVE.part(**DESK)
def held_on_one_note(page: Page) -> None:
    DRIVE.seed(page, LEFT, RIGHT)
    DRIVE.open_note(page, "Kestrel")
    page.evaluate(f"() => {WS}.showPanel('outline')")
    outline(page, "First part,Second part", "the note in front")
    page.locator(HOLD).click()
    page.evaluate(f"() => {WS}.split('row')")
    DRIVE.open_note(page, "Merlin")
    page.locator(f"{RIGHT_SIDE} .body .holding", has_text="Kestrel").wait_for()
    outline(page, "First part,Second part", "held while another note is in front")
    page.locator(f"{RIGHT_SIDE} .body .row.heading", has_text="Second part").click()
    front_is(DRIVE, page, "Kestrel", "a heading of the held panel pressed")
    page.locator(FOLLOW).click()
    page.evaluate(f"() => {WS}.panes.focusNext()")
    front_is(DRIVE, page, "Merlin", "the other pane")
    outline(page, "Something else", "following again")
@DRIVE.part(**DESK)
def moved_between_the_sides(page: Page) -> None:
    opened(DRIVE, page, "Plan")
    tree(page)
    DRIVE.check(page.locator(f"{LEFT_SIDE} [role=tablist]").count() == 0, "a side with one panel draws tabs for it")
    page.evaluate(
        f"() => {{ {WS}.movePanel('outline', 'left'); {WS}.movePanel('search', 'right'); {WS}.showPanel('search') }}"
    )
    files = page.locator(f"{LEFT_SIDE} [role=tab][aria-label=Files]")
    for _ in range(2):
        files.click()
        sides(page, "tree", "search", "the panel tab in front pressed")
    page.locator(f"{LEFT_SIDE} [role=tab]:not([aria-label=Files])").first.click()
    sides(page, "outline", "search", "another panel's tab pressed")
    page.evaluate(f"() => {WS}.persist()")
    page.reload()
    DRIVE.ready(page)
    sides(page, "outline", "search", "after a reload")
    for side in ("left", "right"):
        page.locator(f'[data-side-toggle="{side}"]').click()
    sides(page, None, None, "both sides shut by their buttons")
    page.locator('[data-side-toggle="left"]').click()
    sides(page, "tree", None, "the left side opened again")
@DRIVE.part(**DESK)
def more_at_the_narrowest(page: Page) -> None:
    page.evaluate(
        f"() => {{ for (const one of ['tree', 'tasks']) {WS}.movePanel(one, 'right'); {WS}.showPanel('ask') }}"
    )
    page.locator(f"{RIGHT_SIDE} [data-tool=new-chat]").wait_for(state="hidden")
    edge = page.locator(f"{RIGHT_SIDE} [role=separator].edge")
    edge.press("End")
    more = page.locator(f"{RIGHT_SIDE} [role=tab][aria-label=More]")
    more.wait_for(state="detached")
    tabs = page.locator(f"{RIGHT_SIDE} [role=tab]")
    every = tabs.count()
    edge.press("Home")
    more.click()
    rows = page.locator("[role=menu] [role=menuitem]")
    rows.first.wait_for()
    DRIVE.check(
        rows.count() + tabs.count() - 1 == every, f"{rows.count()} panels behind More and {tabs.count() - 1} beside it, not {every}"
    )
    name = rows.first.inner_text().strip().splitlines()[0]
    rows.first.click()
    page.locator(f'{RIGHT_SIDE} [role=tab][aria-selected=true][aria-label="{name}"]').wait_for()
@DRIVE.part(**DESK)
def comes_out_at_the_edge(page: Page) -> None:
    opened(DRIVE, page, "Plan")
    page.evaluate(f"() => {{ {WS}.panel = null }}")
    page.mouse.move(640, 400)
    DRIVE.settled(page)
    pane = page.locator("[data-pane]").first
    before = pane.bounding_box()
    page.mouse.move(0, 400)
    over = "document.elementFromPoint(60, 400)?.closest('.panels aside')"
    DRIVE.waited(page, f"!!{over}", "the shut list to come out over the note at the window's edge", 10)
    DRIVE.check(pane.bounding_box() == before, "the note moved under the list that came out")
    page.mouse.move(900, 400, steps=4)
    DRIVE.waited(page, f"!{over}", "the list to go again", 10)
ROOM = "Math.round(document.querySelector('[data-panes]').getBoundingClientRect().width)"
SHOWN = "(side) => { const at = document.querySelector(side); return !!at && getComputedStyle(at).visibility === 'visible' }"
def stands(page: Page, left: bool, right: bool, what: str) -> None:
    for side, wanted in ((LEFT_SIDE, left), (RIGHT_SIDE, right)):
        DRIVE.waited(page, f"({SHOWN})({json.dumps(side)}) === {json.dumps(wanted)}", f"{side} to be {'shown' if wanted else 'gone'}: {what}", 10)
@DRIVE.part(**DESK)
def never_too_wide_for_the_note(page: Page) -> None:
    opened(DRIVE, page, "Plan")
    page.evaluate(f"() => {{ {WS}.showPanel('tree'); {WS}.showPanel('outline') }}")
    for width, left, right in ((1280, True, True), (900, True, True), (680, True, True), (600, True, False), (520, True, False), (390, False, False)):
        page.set_viewport_size({"width": width, "height": 800})
        stands(page, left, right, f"both open, {width} px wide")
        room = page.evaluate(f"() => {ROOM}")
        DRIVE.check(room >= 320, f"the note has {room} px in a window {width} px wide")
        for side, box in (("right", RIGHT_SIDE), ("left", LEFT_SIDE)):
            if left if side == "left" else right:
                continue
            page.keyboard.press("Control+." if side == "right" else "Control+Shift+l")
            stands(page, left or side == "left", side == "right", f"the {side} one asked for, {width} px wide")
            at = page.evaluate(f"() => {{ const {{ left, right }} = document.querySelector({json.dumps(box)}).getBoundingClientRect(); return [left, right] }}")
            DRIVE.check(at[1] > width - 60 if side == "right" else at[0] < 60, f"the {side} sidebar comes in from the wrong side: {at} of {width} px")
            DRIVE.check(page.evaluate(f"() => {ROOM}") == room, f"the {side} sidebar pushes the note at {width} px")
            if side == "right":
                page.mouse.click(width - 340 if width > 390 else 40, 500)
            else:
                page.locator(f'{box} [data-side-toggle="{side}"]').click()
            stands(page, left, right, f"the {side} one put away, {width} px wide")
            page.keyboard.press("Control+." if side == "right" else "Control+Shift+l")
            stands(page, left or side == "left", side == "right", f"the {side} one asked for again, {width} px wide")
            page.keyboard.press("Escape")
            stands(page, left, right, f"Escape, {width} px wide")
    page.set_viewport_size({"width": 1280, "height": 800})
    stands(page, True, True, "the wide window again")
    sides(page, "tree", "outline", "the wide window again")
    page.locator(f"{LEFT_SIDE} [role=separator].edge").press("End")
    for width in (1280, 1000, 900, 760, 680, 600, 500):
        page.set_viewport_size({"width": width, "height": 800})
        DRIVE.settled(page)
        room = page.evaluate(f"() => {ROOM}")
        DRIVE.check(room >= 320, f"beside a left sidebar drawn as wide as it goes the note has {room} px of {width}")
def switcher(page: Page) -> None:
    page.evaluate(
        f"async () => {{ const first = {WS}.activeSpaceId; await {WS}.addSpace('Second'); await {WS}.showSpace(first) }}"
    )
    DRIVE.seed(page, *(f"# Row {at}\n\nA note.\n" for at in range(1, 13)))
    tree(page)
    touch = page.evaluate("() => navigator.maxTouchPoints > 0")
    press = page.touchscreen.tap if touch else page.mouse.click
    at = middle(page, SWITCHER)
    shown = page.locator("[data-spaces-open]")
    press(*at)
    shown.locator("[data-space-drop]").nth(1).wait_for()
    press(*at)
    shown.wait_for(state="detached")
    press(*at)
    shown.wait_for()
    before = page.evaluate(f"() => {WS}.active?.path ?? null")
    beside = middle(page, "aside .row[data-path] >> nth=5")
    over = page.evaluate("([x, y]) => document.elementFromPoint(x, y).className", list(beside))
    DRIVE.check(over.startswith("catch "), f"the press beside the spaces is on {over!r}")
    press(*beside)
    shown.wait_for(state="detached")
    DRIVE.settled(page)
    DRIVE.check(
        page.evaluate(f"() => {WS}.active?.path ?? null") == before, "the press that put the spaces away opened the row under it"
    )
@DRIVE.part(**DESK)
def the_spaces_by_mouse(page: Page) -> None:
    switcher(page)
@DRIVE.part(**PHONE)
def the_spaces_by_finger(page: Page) -> None:
    switcher(page)
raise SystemExit(DRIVE.play("a panel stays where it is put, on the note it is held on"))
