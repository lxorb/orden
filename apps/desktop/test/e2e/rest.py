from playwright.sync_api import Page
from harness import Drive
from kit import DESK
from tabs_kit import WS, opened

DRIVE = Drive(__file__)
MOVING = """
document.getAnimations().filter((one) => one.playState === 'running').map((one) =>
  `${one.animationName || one.transitionProperty || 'an animation'} on ${one.effect?.target?.className ?? 'nothing'}`)
"""
FRAMES = """
() => new Promise((done) => {
  const was = window.requestAnimationFrame
  let asked = 0
  window.requestAnimationFrame = (draw) => { asked += 1; return was.call(window, draw) }
  setTimeout(() => { window.requestAnimationFrame = was; done(asked) }, 1500)
})
"""
def still(page: Page, where: str) -> None:
    if not DRIVE.waited(page, f"({MOVING}).length === 0", f"{where} to stand still", 20):
        DRIVE.say(str(page.evaluate(f"() => {MOVING}")))
    asked = [page.evaluate(FRAMES)]
    while asked[-1] and len(asked) < 8:
        asked.append(page.evaluate(FRAMES))
    DRIVE.check(asked[-1] == 0, f"{where} never stops asking for frames while it waits: {asked}")
@DRIVE.part(**DESK)
def a_window_that_waits(page: Page) -> None:
    opened(DRIVE, page, "Resting")
    page.evaluate("() => document.activeElement?.blur()")
    page.locator(".cm-focused").wait_for(state="detached")
    still(page, "a note")
    page.evaluate(f"() => {WS}.showPanel('tasks')")
    page.locator(".mascot").first.wait_for()
    still(page, "the empty todo list")
    page.evaluate("() => { window.ordenApp.setup.showing = true }")
    page.locator('.setup[data-step="account"] .stage').wait_for()
    still(page, "the setup screen")
raise SystemExit(DRIVE.play("nothing moves on a screen that waits"))
