from playwright.sync_api import Page
from harness import Drive, experimental_on, floats_clear
from kit import DESK
from tabs_kit import WS, front_is, opened, tab, tree

DRIVE = Drive(__file__)
FILLED = f"{WS}.panes.fills === {WS}.panes.focusedId && !document.querySelector('aside')"
BACK = f"{WS}.panes.fills === null && !!document.querySelector('aside')"
WHOLE = """
(() => {
  const panes = [...document.querySelectorAll('[data-pane]')].filter((one) => one.checkVisibility())
  const box = panes[0]?.getBoundingClientRect()
  return panes.length === 1 && Math.round(box.x + box.y) === 0 && Math.round(box.width) === innerWidth && Math.round(box.height) === innerHeight
})()
"""
LAYOUT = f"JSON.stringify([{WS}.panes.frame, {WS}.panel, [...document.querySelectorAll('.tab .label')].map((one) => one.textContent.trim())])"
BAR = "document.querySelector('.bar')?.classList.contains('shown')"
SCREEN = "window.ordenApp.fullscreen.on"
UNSAVED = "window.ordenApp.workspace.openUnsaved"
KINDS = {
    "a note with its find bar": f"{WS}.activate({WS}.tabs[0].id)",
    "the questions to the AI": f"{WS}.openChat()",
    "the settings": f"{WS}.openSettings()",
    "the time": f"{UNSAVED}('time', JSON.stringify({{ view: 'day' }}), 'Time')",
    "the todos": f"{UNSAVED}('view', JSON.stringify({{ builtin: 'todos' }}), 'Todos')",
}
def fills(page: Page, what: str) -> None:
    page.keyboard.press("Shift+F11")
    DRIVE.wait_for(page, f"{FILLED} && {WHOLE}", what)
@DRIVE.part(**DESK)
def the_tab_fills_the_window(page: Page) -> None:
    opened(DRIVE, page, "Plan", "Other")
    tree(page)
    page.evaluate(f"() => {WS}.split('row')")
    page.evaluate(
        f"() => {{ const [left] = {WS}.panes.all; {WS}.focusPane(left.id); {WS}.activate({WS}.tabsIn(left.id)[0].id) }}"
    )
    front = page.evaluate(f"() => {WS}.active.shown")
    page.locator("[data-pane] .cm-content:visible").first.click()
    before = page.evaluate(f"() => {LAYOUT}")
    fills(page, "Shift+F11 to give one pane the whole window")
    DRIVE.check(page.evaluate("() => !!document.activeElement?.closest('.cm-content')"), "the keyboard left the note")
    page.mouse.move(640, 300)
    page.mouse.move(640, 2)
    DRIVE.wait_for(page, BAR, "the bar at the window's top edge")
    page.locator(".bar .tab", has_text=front).first.wait_for()
    page.mouse.move(640, 500)
    DRIVE.wait_for(page, f"!{BAR}", "the bar to go again")
    page.locator("[data-pane] .cm-content:visible").first.click()
    page.keyboard.press("Escape")
    DRIVE.settled(page)
    DRIVE.check(page.evaluate(f"() => {FILLED}"), "Escape in the note gave the window back")
    page.evaluate("() => document.activeElement?.blur()")
    page.keyboard.press("Escape")
    DRIVE.wait_for(page, BACK, "Escape with nothing else to leave to give the window back")
    after = page.evaluate(f"() => {LAYOUT}")
    DRIVE.check(after == before, f"the window came back different: {before} then {after}")
    page.evaluate(f"() => {WS}.openWebsite()")
    page.locator(".web .webbar").first.wait_for()
    fills(page, "Shift+F11 over a web page")
    page.keyboard.press("Shift+F11")
    DRIVE.wait_for(page, BACK, "Shift+F11 to give the window back")
@DRIVE.part(**DESK)
def full_screen_from_a_tab(page: Page) -> None:
    opened(DRIVE, page, "Plan", "Other")
    tree(page)
    for how in ("the menu", "F11"):
        page.locator(tab("Plan")).click()
        if how == "F11":
            page.locator(tab("Other")).click()
            page.locator(".cm-content:visible").first.click()
            page.keyboard.press("F11")
        else:
            page.locator(tab("Other")).click(button="right")
            row = page.locator(".rows .orden-row", has_text="Fullscreen")
            row.wait_for()
            DRIVE.check("F11" in row.inner_text(), "the tab menu's Fullscreen does not name its key")
            row.click()
        DRIVE.wait_for(page, f"{SCREEN} && {FILLED} && {WHOLE}", f"full screen by {how}")
        front_is(DRIVE, page, "Other", f"full screen by {how}")
        page.locator('button.leave[aria-label="Leave fullscreen"]').wait_for(state="attached")
        page.keyboard.press("F11")
        DRIVE.wait_for(page, f"!{SCREEN} && {BACK}", "F11 to leave full screen")
@DRIVE.part(viewport={"width": 480, "height": 700})
def every_head_leaves_the_corner_free(page: Page) -> None:
    opened(DRIVE, page, "Plan")
    experimental_on(page)
    for kind, opens in KINDS.items():
        page.evaluate(f"async () => void (await {opens})")
        page.evaluate(f"() => window.ordenApp.fullscreen.enter({WS}.panes)")
        page.locator('button.leave[aria-label="Leave fullscreen"]').wait_for()
        if kind.endswith("find bar"):
            page.locator(".cm-content:visible").first.click()
            page.keyboard.press("Control+f")
            page.locator(".findbar").wait_for()
        DRIVE.settled(page)
        covered = floats_clear(page)
        DRIVE.check(not covered, f"{kind}: {'; '.join(covered)}")
        page.evaluate("() => window.ordenApp.fullscreen.leave()")
        DRIVE.wait_for(page, f"!{SCREEN}", f"{kind} to give the screen back")
raise SystemExit(DRIVE.play("the tab fills the window and gives it back"))
