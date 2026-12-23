import kit
from harness import Drive

DRIVE = Drive(__file__)
NOTE = "# Long walk\n\n" + "\n\n".join(f"## Stage {at}\n\nThe path climbs past the {at}th cairn." for at in range(200))
FIRST = ".panes > .first"
LINES = """(root) => {
  const box = (root.querySelector('.cm-scroller') ?? root).getBoundingClientRect()
  return [...root.querySelectorAll('.cm-line')]
    .map((one) => [one.textContent, Math.round(one.getBoundingClientRect().top), one.getBoundingClientRect().bottom])
    .filter(([, top, bottom]) => bottom > box.top + 1 && top < box.bottom)
    .map(([text, top]) => [text, top])
}"""
TOP = f"() => ({LINES})(document.querySelector('[data-pane]')).find(([text]) => text.trim())[0]"
KEPT = """() => {
  const now = localStorage.getItem('orden:first-screen')
  if (now !== window.kept) [window.kept, window.keptAt] = [now, performance.now()]
  return !!now && performance.now() - window.keptAt > 3000
}"""
WATCH = f"""
window.firstLines = null
window.rawSeen = 0
const lines = {LINES}
new MutationObserver(() => {{
  const first = document.querySelector('{FIRST}')
  if (first && !window.firstLines) window.firstLines = lines(first)
}}).observe(document, {{ childList: true, subtree: true }})
const look = () => {{
  const pane = document.querySelector('[data-pane]')
  if (pane && !document.querySelector('{FIRST}') && lines(pane).some(([text]) => text.startsWith('## '))) window.rawSeen++
  requestAnimationFrame(look)
}}
requestAnimationFrame(look)
"""
@DRIVE.part(reduced_motion="reduce", **kit.DESK)
def reopened(page) -> None:
    page.add_init_script(WATCH)
    DRIVE.seed(page, NOTE)
    DRIVE.open_note(page, "Long walk")
    page.evaluate("() => { const one = document.querySelector('.cm-scroller'); one.scrollTop = one.scrollHeight / 2 }")
    DRIVE.wait_for(page, KEPT, "the screen kept where it was left")
    left = page.evaluate(TOP)
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    DRIVE.wait_for(page, f"!document.querySelector('{FIRST}') && document.querySelector('[data-pane] .cm-content')", "the editor to take over")
    DRIVE.settled(page)
    drawn, now = page.evaluate(f"() => [window.firstLines, ({LINES})(document.querySelector('[data-pane]'))]")
    if not drawn:
        raise SystemExit("the note was not drawn before its editor")
    top = page.evaluate(TOP)
    DRIVE.check(top == left, f"the note was left at {left!r} and came back at {top!r}")
    moved = [(one, other) for one, other in zip(drawn, now) if one[0] != other[0] or abs(one[1] - other[1]) > 1]
    DRIVE.check(not moved and len(drawn) == len(now), f"lines moved when the editor took over: {moved[:3]}")
    DRIVE.check(page.evaluate("() => window.rawSeen") == 0, "the note showed its marks while it opened")
raise SystemExit(DRIVE.play("a note is on screen before its editor, where it was left, and nothing moves"))
