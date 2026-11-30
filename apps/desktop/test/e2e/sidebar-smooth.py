import json
import statistics
import sys
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
ROUNDS = 2
RATES = (1, 4)
RESIZES = 3
PARAGRAPH = (
    "Words that wrap across the whole width of the note, so that every change of width lays out"
    " every line again: layout, paint, measure, and the long tail of a sentence that keeps going."
)
LONG = "# Long\n\n" + "\n\n".join(f"{n}. {PARAGRAPH}" for n in range(1, 260)) + "\n"
SHORT = "# Short\n\n" + "\n\n".join(PARAGRAPH for _ in range(40)) + "\n"
SPLIT = """
async () => {
  const ws = window.ordenApp.workspace
  ws.split('row')
  const note = ws.notes.find((one) => one.name.startsWith('Short'))
  await ws.openEntry(note.path, { activate: true })
  return document.querySelectorAll('[data-pane]').length
}
"""
OPEN = "(side) => window.ordenApp.workspace.openOn(side) !== null"
START = """
async () => {
  const nodes = [...document.querySelectorAll('[data-pane], .cm-content, [data-top-strip]')]
  const probe = { calls: -1, stamps: [], going: true, nodes: nodes.length }
  probe.watch = new ResizeObserver(() => probe.calls++)
  for (const one of nodes) probe.watch.observe(one)
  await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)))
  probe.calls = 0
  const tick = (at) => {
    probe.stamps.push(at)
    if (probe.going) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  window.__slide = probe
  return nodes.length
}
"""
END = """
async () => {
  const probe = window.__slide
  const began = performance.now()
  const frame = () => new Promise((go) => requestAnimationFrame(go))
  while (document.querySelector('.column.moving') || performance.now() - began < 400) await frame()
  for (let n = 0; n < 6; n++) await frame()
  probe.going = false
  probe.watch.disconnect()
  const gaps = probe.stamps.slice(1).map((at, n) => at - probe.stamps[n])
  const pane = document.querySelector('[data-pane]')
  const room = document.querySelector('[data-panes]')
  const pads = room ? parseFloat(getComputedStyle(room).paddingLeft) + parseFloat(getComputedStyle(room).paddingRight) : 0
  const kept = [...document.querySelectorAll('[data-panes] > [data-pane], [data-panes] > .split')]
  return {
    calls: probe.calls,
    gaps,
    steady: window.ordenApp.workspace.panes.steady,
    natural: room ? Math.round(room.clientWidth - pads) : null,
    laid: kept.length ? Math.round(kept[0].getBoundingClientRect().width) : null,
    pane: pane ? Math.round(pane.getBoundingClientRect().width) : null,
  }
}
"""
def metrics(cdp) -> dict[str, float]:
    return {one["name"]: one["value"] for one in cdp.send("Performance.getMetrics")["metrics"]}
def toggled(page: Page, side: str, how: str) -> None:
    if how == "key":
        page.evaluate("() => document.activeElement instanceof HTMLElement && document.activeElement.blur()")
        page.keyboard.press("Control+Shift+L" if side == "left" else "Control+Alt+B")
    elif how == "button":
        page.locator(f'[data-side-toggle="{side}"]:visible').first.click()
    else:
        page.evaluate("(side) => window.ordenApp.workspace.toggleSidebar(side)", side)
def slide(page: Page, cdp, side: str, how: str, rate: int, results: dict[str, list[dict]], beside: str = "") -> None:
    was = page.evaluate(OPEN, side)
    page.evaluate(START)
    before = metrics(cdp)
    toggled(page, side, how)
    label = f"{side} {'open' if not was else 'close'} by {how}{beside and ' ' + beside}, CPU {rate}x slower"
    if rate == 1 and label not in results:
        page.wait_for_timeout(90)
        DRIVE.shot(page, f"mid-{side}-{'open' if not was else 'close'}-{how}{'-beside' if beside else ''}")
    try:
        wait_for(page, f"() => ({OPEN})({json.dumps(side)}) === {json.dumps(not was)}", f"the {side} sidebar to toggle by {how}", 5)
    except SystemExit as gave_up:
        wrong(str(gave_up))
        page.evaluate("() => { window.__slide.going = false; window.__slide.watch.disconnect() }")
        return
    seen = page.evaluate(END)
    after = metrics(cdp)
    gaps = seen["gaps"]
    usual = statistics.median(gaps) if gaps else 16.7
    dropped = sum(max(0, round(one / usual) - 1) for one in gaps)
    row = {
        "frames": len(gaps),
        "dropped": dropped,
        "longest": round(max(gaps, default=0), 1),
        "resizes": seen["calls"],
        "layouts": int(after["LayoutCount"] - before["LayoutCount"]),
        "layout_ms": round((after["LayoutDuration"] - before["LayoutDuration"]) * 1000, 1),
        "style_ms": round((after["RecalcStyleDuration"] - before["RecalcStyleDuration"]) * 1000, 1),
        "script_ms": round((after["ScriptDuration"] - before["ScriptDuration"]) * 1000, 1),
    }
    results.setdefault(label, []).append(row)
    say(f"{label}: {json.dumps(row)}")
    if seen["calls"] > RESIZES:
        wrong(f"{label}: the panes resized on {seen['calls']} frames, not once at an end")
    if seen["steady"] is not None:
        wrong(f"{label}: the panes are still held at {seen['steady']} px after the slide")
    if seen["laid"] is not None and seen["natural"] is not None and abs(seen["laid"] - seen["natural"]) > 1:
        wrong(f"{label}: the panes ended {seen['laid']} px wide in a room of {seen['natural']} px")
def drive(browser: Browser) -> dict[str, list[dict]]:
    page = DRIVE.page(browser, viewport={"width": 1440, "height": 900}, color_scheme="light")
    DRIVE.open(page)
    DRIVE.seed(page, LONG, SHORT)
    DRIVE.open_note(page, "Long")
    say(f"panes: {page.evaluate(SPLIT)}")
    page.wait_for_timeout(600)
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")
    results: dict[str, list[dict]] = {}
    for side in ("left", "right"):
        if page.evaluate(OPEN, side):
            page.evaluate("(side) => window.ordenApp.workspace.toggleSidebar(side)", side)
            page.wait_for_timeout(600)
    for rate in RATES:
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": rate})
        for _ in range(ROUNDS):
            for side, how in (("left", "key"), ("left", "button"), ("right", "key"), ("right", "api")):
                for _ in range(2):
                    slide(page, cdp, side, how, rate, results)
                    page.wait_for_timeout(250)
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    page.evaluate("() => window.ordenApp.workspace.toggleSidebar('right')")
    wait_for(page, f"() => ({OPEN})('right')", "the right sidebar to open")
    page.wait_for_timeout(600)
    for _ in range(2):
        slide(page, cdp, "left", "key", 1, results, "with the right one open")
        page.wait_for_timeout(250)
    page.context.close()
    return results
def main() -> int:
    with DRIVE.session() as browser:
        results = drive(browser)
    say(f"--- per toggle, medians over {ROUNDS} rounds ---")
    for label, rows in results.items():
        middle = {key: statistics.median(one[key] for one in rows) for key in rows[0]}
        say(f"{label}: {json.dumps(middle)}")
    return DRIVE.verdict("both sidebars slide without laying the panes out on every frame")
raise SystemExit(main())
