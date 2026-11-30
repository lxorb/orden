import json
import sys
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
STEP = 3
NOTES = [f"# Row {n:02d}\n\nWords.\n" for n in range(1, 19)]
BOXES = """
(rows) => [...document.querySelectorAll(rows)]
  .filter((one) => !one.classList.contains('is-on'))
  .map((one) => one.getBoundingClientRect())
  .filter((box) => box.height > 0 && box.bottom > 0 && box.top < innerHeight)
  .map((box) => ({ x: box.x, y: box.y, w: box.width, h: box.height }))
"""
WATCH = """
(rows) => {
  const alpha = (colour) => {
    if (colour === 'transparent') return 0
    const slash = /\\/\\s*([\\d.]+)\\s*\\)$/.exec(colour)
    if (slash) return Number(slash[1])
    const four = /rgba\\([^,]*,[^,]*,[^,]*,\\s*([\\d.]+)\\)$/.exec(colour)
    return four ? Number(four[1]) : 1
  }
  const clear = (colour) => alpha(colour) === 0
  const probe = { frames: [], at: null, going: true }
  const heard = (event) => (probe.at = [event.clientX, event.clientY])
  addEventListener('pointermove', heard, { passive: true, capture: true })
  const tick = () => {
    if (probe.at) {
      const all = [...document.querySelectorAll(rows)].filter((one) => one.getBoundingClientRect().height > 0)
      const found = document.elementFromPoint(probe.at[0], probe.at[1])?.closest(rows) ?? null
      const under = found && all.includes(found) ? found : null
      const [x, y] = probe.at
      const near = (box, out) => x >= box.left && x <= box.right && Math.abs(out) <= 3
      const above = all.some((one) => { const box = one.getBoundingClientRect(); return near(box, y - box.bottom) && y >= box.bottom })
      const below = all.some((one) => { const box = one.getBoundingClientRect(); return near(box, box.top - y) && y <= box.top })
      const lit = all.filter(
        (one) =>
          !one.classList.contains('is-on') &&
          one !== under &&
          one.getAttribute('aria-expanded') !== 'true' &&
          !clear(getComputedStyle(one).backgroundColor),
      )
      probe.frames.push({
        y: Math.round(y),
        under: under ? (under.textContent ?? '').trim().slice(0, 16) : null,
        ground: under && !under.classList.contains('is-on') ? alpha(getComputedStyle(under).backgroundColor) : null,
        gap: !under && above && below,
        stray: lit.map((one) => (one.textContent ?? '').trim().slice(0, 16)),
      })
    }
    if (probe.going) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  probe.stop = () => {
    probe.going = false
    removeEventListener('pointermove', heard, { capture: true })
  }
  window.__hover = probe
  return true
}
"""
ALPHA = """
(colour) => {
  if (colour === 'transparent') return 0
  const slash = /\\/\\s*([\\d.]+)\\s*\\)$/.exec(colour)
  if (slash) return Number(slash[1])
  const four = /rgba\\([^,]*,[^,]*,[^,]*,\\s*([\\d.]+)\\)$/.exec(colour)
  return four ? Number(four[1]) : 1
}
"""
STOP = "() => { window.__hover.stop(); return window.__hover.frames }"
def sweep(page: Page, rows: str, what: str, scheme: str) -> None:
    boxes = page.evaluate(BOXES, rows)
    if len(boxes) < 4:
        wrong(f"[{scheme}] {what}: only {len(boxes)} rows to move over")
        return
    x = boxes[0]["x"] + min(60, boxes[0]["w"] / 2)
    top = boxes[0]["y"] + boxes[0]["h"] / 2
    bottom = boxes[-1]["y"] + boxes[-1]["h"] / 2
    page.mouse.move(x, top)
    page.wait_for_timeout(500)
    page.evaluate(WATCH, rows)
    rest = page.evaluate(
        "([x, y]) => getComputedStyle(document.elementFromPoint(x, y).closest('.orden-row')).backgroundColor", [x, top]
    )
    for direction in (1, -1):
        y = top if direction == 1 else bottom
        end = bottom if direction == 1 else top
        while (end - y) * direction > 0:
            y += STEP * direction
            page.mouse.move(x, y)
            page.wait_for_timeout(10)
    page.wait_for_timeout(300)
    frames = page.evaluate(STOP)
    full = page.evaluate(f"() => ({ALPHA})({json.dumps(rest)})")
    faint = [one for one in frames if one["ground"] is not None and one["ground"] < full - 0.005]
    gaps = [one for one in frames if one["gap"]]
    strays = [one for one in frames if one["stray"]]
    rows_seen = len({one["under"] for one in frames if one["under"]})
    say(
        f"[{scheme}] {what}: {len(frames)} frames over {rows_seen} rows, rest {rest}:"
        f" {len(faint)} half lit, {len(gaps)} in a gap, {len(strays)} with another row still lit"
    )
    for name, bad in (("half lit", faint), ("in a gap", gaps), ("with another row still lit", strays)):
        if bad:
            wrong(f"[{scheme}] {what}: {len(bad)} of {len(frames)} frames {name}, e.g. {json.dumps(bad[:3])}")
def drive(browser: Browser, scheme: str) -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 900}, color_scheme=scheme)
    DRIVE.open(page)
    DRIVE.seed(page, *NOTES)
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    wait_for(page, "() => document.querySelectorAll('aside .row.orden-row').length >= 10", "the tree rows")
    page.wait_for_timeout(500)
    sweep(page, "aside .row.orden-row", "the sidebar tree", scheme)
    first = page.evaluate(BOXES, "aside .row.orden-row")[1]
    page.mouse.click(first["x"] + 40, first["y"] + first["h"] / 2, button="right")
    wait_for(page, "() => document.querySelectorAll('[role=menuitem].orden-row').length >= 4", "the row menu")
    page.wait_for_timeout(400)
    sweep(page, "[role=menuitem].orden-row", "the row menu", scheme)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    page.evaluate("() => window.ordenApp.settings.show('account')")
    wait_for(page, "() => document.querySelectorAll('.item.orden-row').length >= 6", "the settings list")
    page.wait_for_timeout(500)
    sweep(page, ".item.orden-row", "the settings list", scheme)
    page.context.close()
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("dark", "light"):
            drive(browser, scheme)
    return DRIVE.verdict("moving straight over a list lights one row at a time, fully, with no gaps")
raise SystemExit(main())
