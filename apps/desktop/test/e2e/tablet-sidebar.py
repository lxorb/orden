import json
from typing import Any
from harness import Drive

NEEDS = ("chromium",)
DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
WS = "window.ordenApp.workspace"
ANDROID = (
    "Mozilla/5.0 (Linux; Android 14; SM-T733) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Safari/537.36"
)
IPAD = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15"
    " (KHTML, like Gecko) Version/18.0 Safari/605.1.15"
)
SHAPES = {
    "upright": (ANDROID, 800, 1280),
    "across": (ANDROID, 1280, 800),
    "split-beside": (ANDROID, 636, 800),
    "split-stacked": (ANDROID, 800, 636),
    "ipad-upright": (IPAD, 820, 1180),
    "ipad-across": (IPAD, 1180, 820),
}
KINDS = {
    "note": f"() => {WS}.openEntry({WS}.notes.find((one) => one.name.startsWith('Plan')).path)",
    "canvas": f"() => {WS}.createCanvas({WS}.activeSpace.root, 'Board.canvas')",
    "pages": f"() => {WS}.createPages({WS}.activeSpace.root, 'Book.pages')",
    "settings": "() => window.ordenApp.settings.show('general')",
    "empty": f"() => {{ for (const tab of [...{WS}.tabs]) {WS}.close(tab.id) }}",
}
SEEN = """(side) => {
  const target = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--touch-target'))
  const all = [...document.querySelectorAll(`[data-side-toggle="${side}"]`)].flatMap((one) => {
    const box = one.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    const hit = document.elementFromPoint(x, y)
    if (one.closest('[inert]') || one.classList.contains('orden-said') || !one.contains(hit)) return []
    return [{ x, y, w: box.width, h: box.height, said: one.getAttribute('aria-label') }]
  })
  return { target, wide: innerWidth, all }
}"""
PLACED = """() => JSON.stringify([...document.querySelectorAll('.panels:not(.right), .document, .document > .body')].map((one) => {
  const box = one.getBoundingClientRect()
  return [box.left, box.top, box.width, box.height].map(Math.round)
}))"""
def spot(page: Any, side: str, opened: bool, what: str) -> tuple[float, float] | None:
    seen = page.evaluate(SEEN, side)
    if len(seen["all"]) != 1:
        wrong(f"[{what}] {len(seen['all'])} buttons of the {side} sidebar can be pressed, not one")
        return None
    one = seen["all"][0]
    if min(one["w"], one["h"]) < seen["target"]:
        wrong(f"[{what}] the {side} sidebar's button is {one['w']} by {one['h']}, under {seen['target']}")
    if one["said"] != f"{'Hide' if opened else 'Show'} {side} sidebar":
        wrong(f"[{what}] the {side} sidebar's button says {one['said']!r}")
    from_edge = one["x"] if side == "left" else seen["wide"] - one["x"]
    if from_edge > seen["target"] or one["y"] > seen["target"]:
        wrong(f"[{what}] the {side} sidebar's button is not in its corner: {one}")
    return one["x"], one["y"]
def opens_and_closes(page: Any, side: str, what: str) -> None:
    shuts = f"() => {WS}.openOn({json.dumps(side)}) === null"
    page.evaluate(f"() => {{ {WS}.closePanel(); {WS}.closeRight() }}")
    page.wait_for_timeout(500)
    at = spot(page, side, False, f"{what} shut")
    shot(page, f"{what}-{side}-shut")
    if not at:
        return
    page.touchscreen.tap(*at)
    wait_for(page, f"() => {WS}.openOn({json.dumps(side)}) !== null", f"[{what}] the press opening the {side} sidebar")
    page.wait_for_timeout(500)
    there = spot(page, side, True, f"{what} open")
    shot(page, f"{what}-{side}-open")
    if not there:
        return
    if max(abs(there[0] - at[0]), abs(there[1] - at[1])) > 1:
        wrong(f"[{what}] the {side} sidebar's button moved from {at} to {there} when it opened")
    page.touchscreen.tap(*there)
    wait_for(page, shuts, f"[{what}] the second press closing the {side} sidebar")
def as_swiped(page: Any, what: str) -> None:
    page.evaluate(f"() => {WS}.toggleSidebar()")
    page.wait_for_timeout(600)
    pressed = page.evaluate(PLACED)
    page.evaluate(f"() => {WS}.closePanel()")
    page.wait_for_timeout(600)
    touch = page.context.new_cdp_session(page)
    send = lambda kind, points: touch.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
    send("touchStart", [{"x": 6, "y": 400}])
    for step in range(1, 13):
        send("touchMove", [{"x": 6 + step * 25, "y": 400}])
        page.wait_for_timeout(16)
    send("touchEnd", [])
    wait_for(page, f"() => {WS}.panel !== null", f"[{what}] the swipe opening the sidebar")
    page.wait_for_timeout(800)
    swiped = page.evaluate(PLACED)
    if swiped != pressed:
        wrong(f"[{what}] the button leaves the page at {pressed}, the swipe at {swiped}")
    page.evaluate(f"() => {WS}.closePanel()")
def fullscreen(page: Any, what: str) -> None:
    page.evaluate("() => { window.ordenApp.fullscreen.on = true }")
    page.wait_for_timeout(500)
    shot(page, f"{what}-fullscreen")
    page.evaluate("() => { window.ordenApp.fullscreen.on = false }")
    page.wait_for_timeout(500)
    spot(page, "left", False, f"{what} after the full screen")
def shape(browser: Any, name: str) -> None:
    agent, width, height = SHAPES[name]
    page = DRIVE.page(
        browser, viewport={"width": width, "height": height}, user_agent=agent, has_touch=True, is_mobile=True
    )
    DRIVE.open(page)
    DRIVE.seed(page, "# Plan\n\nWhat we are doing.\n\n## Then\n\nMore.\n")
    device = page.evaluate("() => document.documentElement.dataset.device")
    if device != "tablet":
        wrong(f"[{name}] taken for a {device}")
    for kind, show in KINDS.items():
        page.evaluate(show)
        page.wait_for_timeout(700)
        opens_and_closes(page, "left", f"{name}-{kind}")
        if kind == "note":
            opens_and_closes(page, "right", f"{name}-{kind}")
            fullscreen(page, name)
            if height > width:
                as_swiped(page, name)
    page.context.close()
def drive(browser: Any) -> None:
    for name in SHAPES:
        shape(browser, name)
raise SystemExit(DRIVE.run(drive, "a tablet's sidebars open and close by a button that stays in its corner"))
