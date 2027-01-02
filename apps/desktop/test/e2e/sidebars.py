import json
from typing import Any
import kit
from canvas_kit import paper
from harness import Drive
from tree_kit import STILL, write

DRIVE = Drive(__file__)
FRAMES = """(side) => {
  const open = () => window.ordenApp.workspace.openOn(side) !== null
  const boxes = () => Object.fromEntries(
    ['[data-panes]', '[data-pane]', 'header .heads', '[data-strip]', '[data-sidebar]', '.stack > .body:not([hidden])', '.cm-content', '.canvas', '.orden-terminal', '.xterm-screen', '.pages .sheet']
      .map((one) => [one, [...document.querySelectorAll(one)].filter((node) => node.checkVisibility({ visibilityProperty: true })).map((node) => {
        const { x, y, width } = node.getBoundingClientRect()
        return [x, y, width].map(Math.round).join()
      }).join(' ')]).concat([['the top line', topLine()]]))
  const scroller = [...document.querySelectorAll('.cm-scroller')].find((one) => one.checkVisibility({ visibilityProperty: true }))
  const edge = scroller?.getBoundingClientRect().top
  const lines = () => [...(scroller?.querySelectorAll('.cm-line') ?? [])]
  const words = lines().find((one) => one.textContent && one.getBoundingClientRect().top > edge)?.textContent
  const topLine = () => Math.round(lines().find((one) => one.textContent === words)?.getBoundingClientRect().top ?? -1)
  const was = open()
  const seen = []
  const look = () => {
    if (open() !== was) seen.push(boxes())
    if (seen.length < 20) next()
    else window.frames20 = seen
  }
  const painted = new MessageChannel()
  painted.port1.onmessage = look
  const next = () => requestAnimationFrame(() => painted.port2.postMessage(null))
  window.frames20 = null
  next()
}"""
HOLD = """() => document.querySelector('[data-sidebar]:not(.right)').addEventListener('transitionrun', ({ target, currentTarget }) => {
  if (target !== currentTarget || window.slide !== null) return
  window.slide = target.getAnimations()
  for (const one of window.slide) {
    one.pause()
    one.currentTime = 10
  }
})"""
PEEKING = """() => {
  const aside = document.querySelector('[data-sidebar]:not(.right)')
  const { x, width } = document.querySelector('[data-pane]').getBoundingClientRect()
  return { x: aside.getBoundingClientRect().x, seen: aside.checkVisibility({ visibilityProperty: true }), covers: aside.matches('[data-covers]'), notes: [x, width] }
}"""
MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"
SPLIT = {"viewport": {"width": 636, "height": 800}}
OPEN = "window.ordenApp.workspace.openOn({0}) !== null"
SEARCH = "!!document.querySelector('.palette input')"
TERMINAL = """async () => {
  const ws = window.ordenApp.workspace
  await ws.openUnsaved('terminal', JSON.stringify({ shell: 'ssh:pi', folder: null, key: 'keys' }), 'pi', null, true)
  const { sessionOf } = await window.ordenApp.terminals()
  window.session = sessionOf(ws.active)
}"""
FITS = "window.session.term.cols === window.session.fitting.proposeDimensions()?.cols"
PRESSED = """(side) => [...document.querySelectorAll(`[data-side-toggle="${side}"]`)].flatMap((one) => {
  const box = one.getBoundingClientRect()
  const at = [box.left + box.width / 2, box.top + box.height / 2]
  return !one.closest('[inert]') && one.contains(document.elementFromPoint(...at)) ? [at] : []
})"""
def turns(page: Any, side: str, key: str, at: str) -> None:
    is_open = OPEN.format(json.dumps(side))
    for _ in range(2):
        was = page.evaluate(is_open)
        page.keyboard.press(key)
        DRIVE.waited(page, f"{is_open} !== {json.dumps(was)}", f"{key} on {at} to turn the {side} sidebar", 5)
def searches(page: Any, key: str, at: str) -> None:
    page.keyboard.press(key)
    DRIVE.wait_for(page, SEARCH, f"search on {key}, on {at}", 5)
    page.keyboard.press(key)
    DRIVE.wait_for(page, f"!{SEARCH}", f"search gone on {key}, on {at}", 5)
def everywhere(page: Any, mod: str, left: list[str], right: list[str], tree: str) -> None:
    page.evaluate("() => document.activeElement?.blur()")
    for key in left:
        turns(page, "left", key, "nothing")
    for key in right:
        turns(page, "right", key, "nothing")
    page.evaluate("() => window.ordenApp.workspace.showPanel('search')")
    page.evaluate("() => document.activeElement?.blur()")
    page.keyboard.press(tree)
    DRIVE.wait_for(page, "window.ordenApp.workspace.openOn('left') === 'tree'", "the file list on its key")
    page.evaluate("() => window.ordenApp.workspace.createCanvas(window.ordenApp.workspace.activeSpace.root, 'Board.canvas')")
    page.locator(".canvas:visible").first.click(position={"x": 60, "y": 200})
    searches(page, f"{mod}+k", "a canvas")
    turns(page, "left", f"{mod}+b", "a canvas")
    page.evaluate(TERMINAL)
    DRIVE.wait_for(page, "window.session?.term.element?.getBoundingClientRect().width", "a terminal")
    page.evaluate("() => window.session.term.focus()")
    turns(page, "right", f"{mod}+.", "a terminal")
@DRIVE.part(**kit.DESK)
def keys(page) -> None:
    write(page, {"Keys.md": "plain\n"})
    everywhere(page, "Control", ["Control+Shift+L", "Control+b"], ["Control+.", "Control+Alt+B"], "Control+Shift+E")
    for key in ("b", "k"):
        page.evaluate("() => window.session.term.focus()")
        page.keyboard.press(f"Control+{key}")
        DRIVE.wait_for(page, "window.session.acting.asking", f"Ctrl+{key} in a terminal to ask whose it is")
        DRIVE.check(page.evaluate("() => window.session.acting.asking.initial") == "shell", f"Ctrl+{key} is not the shell's to begin with")
        DRIVE.check(not page.evaluate(SEARCH), f"Ctrl+{key} in a terminal opened search unasked")
        page.evaluate("() => window.session.acting.answer(null)")
    DRIVE.open_note(page, "Keys")
    page.locator(".cm-line", has_text="plain").dblclick()
    was = page.evaluate(OPEN.format("'left'"))
    page.keyboard.press("Control+b")
    DRIVE.wait_for(page, "window.ordenApp.workspace.active.doc.includes('**plain**')", "bold words in a note on Ctrl+B")
    DRIVE.check(page.evaluate(OPEN.format("'left'")) == was, "Ctrl+B in a note turned the sidebar")
    page.keyboard.press("End")
    searches(page, "Control+k", "a note")
@DRIVE.part(user_agent=MAC, **kit.DESK)
def mac(page) -> None:
    everywhere(page, "Meta", ["Control+Meta+S", "Meta+b"], ["Meta+.", "Control+Meta+I"], "Meta+Alt+ArrowLeft")
def pressed(page: Any, side: str, press: Any) -> None:
    is_open = OPEN.format(json.dumps(side))
    spots = []
    for _ in range(3):
        DRIVE.wait_for(page, STILL, "the sidebar to stand")
        DRIVE.wait_for(page, f"({PRESSED})({json.dumps(side)}).length === 1", f"one button of the {side} sidebar")
        spots.append(page.evaluate(PRESSED, side)[0])
        was = page.evaluate(is_open)
        press(*spots[0])
        DRIVE.wait_for(page, f"{is_open} !== {json.dumps(was)}", f"a press where the {side} sidebar's button was")
    off = max(abs(one[at] - spots[0][at]) for one in spots for at in (0, 1))
    DRIVE.check(off <= 1, f"the {side} sidebar's button moved: {spots}")
@DRIVE.part(**kit.DESK)
def buttons(page) -> None:
    write(page, {"Plan.md": "plan\n"})
    DRIVE.open_note(page, "Plan")
    pressed(page, "left", page.mouse.click)
    pressed(page, "right", page.mouse.click)
def at_once(page: Any, over: str, sides: tuple[str, ...] = ("left", "right")) -> None:
    for side in sides:
        key = "Control+Shift+L" if side == "left" else "Control+."
        for way in (lambda: page.keyboard.press(key), lambda: page.mouse.click(*page.evaluate(PRESSED, side)[0])):
            for _ in range(2):
                page.evaluate(FRAMES, side)
                way()
                DRIVE.wait_for(page, "window.frames20 !== null", f"the {side} sidebar to turn beside {over}", 10)
                first, *rest = page.evaluate("() => window.frames20")
                last = rest[-1]
                grids = {first.pop(".xterm-screen"), *(one[".xterm-screen"] for one in rest)}
                DRIVE.check(len(grids) <= 2, f"the {side} sidebar gave {over} more than one new grid: {sorted(grids)}")
                if any(grids):
                    DRIVE.wait_for(page, FITS, f"the grid of {over} to fill its box")
                late = {part: [first[part], last[part]] for part in first if first[part] != last[part]}
                DRIVE.check(not late, f"the {side} sidebar beside {over} was not there or gone in one frame: {late}")
def halfway(page: Any, x: int) -> Any:
    page.evaluate("() => { window.slide = null }")
    page.mouse.move(x, 400, steps=4)
    DRIVE.wait_for(page, "window.slide", f"the sidebar at the edge to slide with the mouse at {x}")
    return page.evaluate(PEEKING)
def ended(page: Any) -> Any:
    page.evaluate("() => { for (const one of window.slide) one.finish() }")
    return page.evaluate(PEEKING)
@DRIVE.part(**kit.DESK)
def edge(page) -> None:
    write(page, {"Plan.md": "plan " * 400})
    DRIVE.open_note(page, "Plan")
    page.evaluate("() => window.ordenApp.workspace.closePanel()")
    DRIVE.wait_for(page, STILL, "the sidebar to go")
    page.evaluate(HOLD)
    page.mouse.move(400, 400)
    away = page.evaluate(PEEKING)
    came = halfway(page, 0)
    DRIVE.shot(page, "edge-halfway")
    out = ended(page)
    page.locator(".column.peek .row[data-path$='/Plan.md']").wait_for()
    went = halfway(page, 640)
    gone = ended(page)
    DRIVE.check(out["seen"] and out["x"] >= 0 and not gone["seen"], f"the sidebar at the edge ends at {out} and {gone}")
    for way, half in (("in", came), ("out", went)):
        DRIVE.check(half["seen"] and half["covers"] and gone["x"] < half["x"] < 0, f"the sidebar at the edge does not slide {way}: {half}")
    DRIVE.check(away["notes"] == came["notes"] == out["notes"] == went["notes"], "the notes moved with the sidebar at the edge")
    for spots in ((0,), (0, 640)):
        for x in spots:
            halfway(page, x)
        at_once(page, f"a page it slides over to {spots[-1]}", ("left",))
@DRIVE.part(**kit.DESK)
def instant(page) -> None:
    write(page, {"Plan.md": "plan " * 400, "Long.md": "\n\n".join(f"P{at} " + "words that wrap when it gets narrow " * (4 + at % 5) for at in range(160))})
    DRIVE.open_note(page, "Long")
    for width, sides in ((900, ("left", "right")), (680, ("left", "right")), (640, ("left",)), (1280, ("left", "right"))):
        page.set_viewport_size({"width": width, "height": 800})
        page.locator(".cm-scroller:visible").hover()
        page.mouse.wheel(0, 3000)
        DRIVE.wait_for(page, STILL, "the note to stand")
        at_once(page, f"the middle of a long note in a window of {width}", sides)
    DRIVE.open_note(page, "Plan")
    page.evaluate("() => window.ordenApp.workspace.split('row')")
    at_once(page, "two notes")
    page.evaluate("() => window.ordenApp.workspace.createCanvas(window.ordenApp.workspace.activeSpace.root, 'Board.canvas')")
    page.locator(".canvas:visible").first.wait_for()
    at_once(page, "a canvas")
    page.evaluate(TERMINAL)
    DRIVE.wait_for(page, "window.session?.term.element?.getBoundingClientRect().width", "a terminal")
    at_once(page, "a terminal")
    paper(DRIVE, page, kit.pdf([["words"], ["more"]]))
    at_once(page, "a PDF")
def touched(page: Any) -> None:
    write(page, {"Plan.md": "plan\n"})
    DRIVE.check(page.evaluate("() => document.documentElement.dataset.device") == "tablet", "a tablet is not taken for one")
    DRIVE.open_note(page, "Plan")
    page.evaluate("() => window.ordenApp.workspace.closePanel()")
    pressed(page, "left", page.touchscreen.tap)
    page.evaluate("() => window.ordenApp.workspace.closePanel()")
    pressed(page, "right", page.touchscreen.tap)
@DRIVE.part(**kit.TABLET)
def across(page) -> None:
    touched(page)
@DRIVE.part(**{**kit.TABLET, "user_agent": IPAD})
def ipad(page) -> None:
    touched(page)
@DRIVE.part(**{**kit.TABLET, **SPLIT})
def split(page) -> None:
    touched(page)
    page.evaluate("() => { const ws = window.ordenApp.workspace; ws.closePanel(); ws.closeRight() }")
    DRIVE.wait_for(page, STILL, "the sidebars to go")
    finger = page.context.new_cdp_session(page)
    for step in range(13):
        kind = "touchMove" if step else "touchStart"
        finger.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": 6 + step * 25, "y": 400}]})
        page.wait_for_timeout(16)
    finger.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    DRIVE.wait_for(page, OPEN.format("'left'"), "the sidebar on a swipe from the edge")
@DRIVE.part(**{**kit.TABLET, "viewport": {"width": 820, "height": 1180}})
def caught(page) -> None:
    write(page, {"Plan.md": "plan\n"})
    DRIVE.open_note(page, "Plan")
    finger = page.context.new_cdp_session(page)
    finger.send("Animation.enable")
    edge = "document.querySelector('.panels:not(.right)').getBoundingClientRect().right"
    def touch(kind: str, *xs: float) -> None:
        for x in xs or (None,):
            points = [] if x is None else [{"x": x, "y": 600}]
            finger.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
            page.evaluate(f"() => new Promise((done) => requestAnimationFrame(() => done({edge})))")
    for opens, way in ((False, 1), (True, -1)):
        page.evaluate("(opens) => window.ordenApp.workspace[opens ? 'showPanel' : 'closePanel']('tree')", not opens)
        DRIVE.wait_for(page, STILL, "the sidebar to rest")
        finger.send("Animation.setPlaybackRate", {"playbackRate": 0})
        start = 10 if opens else 200
        touch("touchStart", start)
        touch("touchMove", *(start - way * far for far in (20, 100, 180)))
        touch("touchEnd")
        DRIVE.wait_for(page, f"!({STILL}) && {edge} > 60 && {edge} < 200", "the sidebar on its way")
        was = page.evaluate(edge)
        touch("touchStart", 50)
        touch("touchMove", 50 + way * 20, 50 + way * 40)
        moved = page.evaluate(edge) - was
        DRIVE.check(abs(moved - way * 40) < 12, f"the sidebar {'opening' if opens else 'closing'} moved {moved:.0f} px with a finger that moved {way * 40}")
        finger.send("Animation.setPlaybackRate", {"playbackRate": 1})
        touch("touchEnd")
raise SystemExit(DRIVE.play("the sidebars turn by key, button, edge and finger, and what has the keyboard keeps its own keys"))
