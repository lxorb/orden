import sys
import harness
from harness import Drive

DRIVE = Drive(__file__)
say = DRIVE.say
ORIGIN = DRIVE.origin
SHOTS = DRIVE.shots
APP = harness.APP
PHONE_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Mobile Safari/537.36"
)
SEED = """
async () => {
  const ws = window.ordenApp.workspace
  await ws.noteFrom('# Kestrel notes\\n\\nA kestrel hangs on the wind above the field.', undefined)
  const first = ws.notes.find((one) => one.name.startsWith('Kestrel'))
  if (first) await ws.openEntry(first.path, { activate: true })
  return ws.files.length
}
"""
KEYS = """
(pixels) => {
  const seen = window.ordenApp.viewport
  seen.keyboard = pixels
  seen.typing = pixels > 0
  return { keyboard: seen.keyboard, typing: seen.typing }
}
"""
BAR = """
() => {
  const bar = document.querySelector('.orden-bar.docked')
  const row = bar?.querySelector('[data-fades]')
  if (!bar || !row) return { none: true }
  const buttons = [...bar.querySelectorAll('button')]
  const boxes = buttons.map((one) => one.getBoundingClientRect())
  const overlaps = boxes.slice(1).filter((box, at) => box.left < boxes[at].right - 0.5).length
  return {
    none: false,
    names: buttons.map((one) => one.getAttribute('aria-label')),
    narrowest: Math.min(...boxes.map((box) => box.width)),
    lowest: Math.min(...boxes.map((box) => box.height)),
    overlaps,
    scrolls: getComputedStyle(row).overflowX,
    wider: row.scrollWidth - row.clientWidth,
    width: row.clientWidth,
    start: row.hasAttribute('data-fade-start'),
    end: row.hasAttribute('data-fade-end'),
    masked: getComputedStyle(row).maskImage.startsWith('linear-gradient'),
  }
}
"""
REACH = """
async () => {
  const row = document.querySelector('.orden-bar.docked [data-fades]')
  row.scrollLeft = row.scrollWidth
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  const last = [...row.querySelectorAll('button')].at(-1).getBoundingClientRect()
  const right = row.getBoundingClientRect().right
  return {
    left: row.scrollLeft,
    inside: last.right <= right + 0.5,
    last: Math.round(last.right),
    right: Math.round(right),
    start: row.hasAttribute('data-fade-start'),
    end: row.hasAttribute('data-fade-end'),
    masked: getComputedStyle(row).maskImage.startsWith('linear-gradient'),
  }
}
"""
TEN = ["Undo", "Redo", "Task list", "Bulleted list", "Heading 2", "Bold", "Italic", "Outdent", "Indent", "Handwriting"]
TOUCH = 48
PHONES = [
    ("iphone", 393, 852),
    ("android", 412, 915),
    ("wide", 430, 932),
    ("small", 360, 780),
    ("narrow", 320, 640),
]
CARET = """
() => {
  const view = window.orden
  if (!view) return null
  const line = view.state.doc.line(1)
  view.dispatch({ selection: { anchor: line.to } })
  view.focus()
  return view.state.doc.line(1).text
}
"""
LAST = """
() => {
  const view = window.orden
  view.dispatch({ selection: { anchor: view.state.doc.line(view.state.doc.lines).to } })
  view.focus()
}
"""
LINES = """
() => window.orden.state.doc.toString().split('\\n').slice(0, 4)
"""
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
def pulling(page, down: int, across: int = 0, hold: bool = False):
    return page.evaluate(PULL, {"down": down, "across": across, "hold": hold})
def checked(page, tag: str, shot: str) -> None:
    held = page.evaluate(BAR)
    say(f"[{tag}] the strip: {held}")
    DRIVE.shot(page, shot)
    if held["none"]:
        DRIVE.wrong(f"[{tag}] no bar over the keyboard")
        return
    if held["names"] != TEN:
        DRIVE.wrong(f"[{tag}] the bar is not the fixed ten: {held['names']}")
    if held["narrowest"] < TOUCH - 0.5 or held["lowest"] < TOUCH - 0.5:
        DRIVE.wrong(f"[{tag}] a button is smaller than {TOUCH}x{TOUCH}: {held}")
    if held["overlaps"]:
        DRIVE.wrong(f"[{tag}] {held['overlaps']} buttons overlap the one before")
    if held["scrolls"] != "auto":
        DRIVE.wrong(f"[{tag}] the bar does not scroll across: {held['scrolls']}")
    if held["width"] < TOUCH * len(TEN) and held["wider"] <= 0:
        DRIVE.wrong(f"[{tag}] the ten do not fit, yet the bar is no wider than the screen: {held}")
    if held["wider"] <= 0:
        if held["start"] or held["end"] or held["masked"]:
            DRIVE.wrong(f"[{tag}] the bar holds all ten, yet an edge fades: {held}")
        return
    if held["start"] or not held["end"] or not held["masked"]:
        DRIVE.wrong(f"[{tag}] unscrolled, the bar should fade at its end only: {held}")
    reach = page.evaluate(REACH)
    say(f"[{tag}] scrolled to the end: {reach}")
    DRIVE.shot(page, f"{shot}-end")
    if reach["left"] <= 0 or not reach["inside"]:
        DRIVE.wrong(f"[{tag}] the last button cannot be scrolled into reach: {reach}")
    if not reach["start"] or reach["end"] or not reach["masked"]:
        DRIVE.wrong(f"[{tag}] scrolled to the end, the bar should fade at its start only: {reach}")
def phone(browser, name: str, width: int, height: int, scheme: str):
    context = browser.new_context(
        viewport={"width": width, "height": height},
        user_agent=PHONE_AGENT,
        has_touch=True,
        is_mobile=True,
        color_scheme=scheme,
        device_scale_factor=2,
    )
    page = context.new_page()
    page.set_default_timeout(8000)
    page.on("pageerror", lambda error: DRIVE.wrong(f"page error: {error}"))
    DRIVE.open(page)
    say(f"[{name}] the space holds {page.evaluate(SEED)} files")
    page.wait_for_timeout(700)
    page.evaluate(CARET)
    page.evaluate(KEYS, 320)
    page.wait_for_timeout(400)
    return context, page
def drive(browser) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    for name, width, height in PHONES:
        for scheme in ("light", "dark"):
            tag = f"{name} {width} {scheme}"
            context, page = phone(browser, name, width, height, scheme)
            checked(page, tag, f"{name}-{scheme}")
            context.close()
    context, page = phone(browser, "android", 412, 915, "light")
    say("--- a button presses the command its key presses ---")
    page.evaluate(CARET)
    page.click('.orden-bar.docked button[aria-label="Bold"]')
    page.wait_for_timeout(300)
    say(f"after Bold: {page.evaluate(LINES)}")
    page.evaluate(LAST)
    page.click('.orden-bar.docked button[aria-label="Task list"]')
    page.wait_for_timeout(300)
    lines = page.evaluate(LINES)
    say(f"after Task list: {lines}")
    if not any(line.startswith("- [ ]") for line in lines):
        DRIVE.wrong(f"Task list from the bar did not make a task: {lines!r}")
    say("--- pulling the note down past its top ---")
    page.evaluate(KEYS, 0)
    page.wait_for_timeout(500)
    say(f"a short pull: {pulling(page, 40)}")
    say(f"a long pull:  {pulling(page, 200, hold=True)}")
    page.wait_for_timeout(200)
    page.screenshot(path=str(SHOTS / "pulling.png"))
    say("shot pulling.png, with the finger still down")
    say(f"and on the lift the panel holds: {page.evaluate(LIFT)}")
    page.wait_for_timeout(600)
    page.screenshot(path=str(SHOTS / "pulled.png"))
    say(f"shot pulled.png; the panel is {page.evaluate(PANEL)}")
    say(f"a sideways drag: {pulling(page, 30, across=90)}")
    say(f"a scroll upwards: {pulling(page, -60)}")
    say(f"nothing is left held: {page.evaluate('() => window.ordenApp.pull.at === 0')}")
    context.close()
PANEL = """
() => window.ordenApp.workspace.panel
"""
PULL = """
async ({ down, across, hold }) => {
  const view = window.orden
  const scroller = view.scrollDOM
  scroller.scrollTop = 0

  const box = scroller.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + 20

  const finger = (clientX, clientY) =>
    new Touch({ identifier: 1, target: scroller, clientX, clientY })

  const send = (kind, touch) =>
    scroller.dispatchEvent(
      new TouchEvent(kind, {
        bubbles: true,
        cancelable: true,
        touches: touch ? [touch] : [],
        targetTouches: touch ? [touch] : [],
        changedTouches: touch ? [touch] : [],
      }),
    )

  send('touchstart', finger(x, y))
  for (const part of [0.3, 0.6, 1]) {
    send('touchmove', finger(x + across * part, y + down * part))
    await new Promise((done) => requestAnimationFrame(done))
  }

  const at = window.ordenApp.pull.at
  const ready = window.ordenApp.pull.ready
  if (!hold) send('touchend', null)
  window.__pullFinger = () => send('touchend', null)

  return { at, ready }
}
"""
LIFT = """
() => {
  window.__pullFinger?.()
  return window.ordenApp.workspace.panel
}
"""
def main() -> int:
    with DRIVE.session() as browser:
        drive(browser)
    return DRIVE.verdict(f"shots in {SHOTS}")
raise SystemExit(main())
