from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
WINDOWS = {"narrowest": (520, 400), "common": (1280, 800)}
ZOOMS = (1, 2)
SEED = """
async (name) => {
  const ws = window.ordenApp.workspace
  await ws.noteFrom(`# ${name}\\n\\nApples, bread.\\n`, ws.activeSpace.root)
  await ws.loadTree()
  return ws.notes.find((one) => one.name === `${name}.md`).path
}
"""
MISSING_PIECE = """
() => dispatchEvent(Object.assign(new Event('vite:preloadError', { cancelable: true }), {
  payload: new TypeError('Failed to fetch dynamically imported module: /assets/Gone-0.js'),
}))
"""
UPDATE = """
([managed, system]) => {
  const updates = window.ordenApp.updates
  updates.ready = null
  updates.managed = managed
  updates.system = system
  updates.ready = '0.23.4'
}
"""
CARDS = """
() => [...document.querySelectorAll('[data-notices] > *')]
  .filter((card) => card.checkVisibility())
  .map((card) => {
    const box = card.getBoundingClientRect()
    const name = card.textContent.trim().replace(/\\s+/g, ' ').slice(0, 40)
    const out = []
    for (const part of card.querySelectorAll('p, button, a, code, input')) {
      const one = part.getBoundingClientRect()
      if (!one.width || !one.height) continue
      const past = Math.max(box.left - one.left, one.right - box.right, box.top - one.top, one.bottom - box.bottom)
      if (past > 0.5) out.push(`${part.textContent.trim() || part.getAttribute('aria-label') || part.tagName} by ${past.toFixed(1)}px`)
    }
    const cramped = []
    for (const words of card.querySelectorAll('p')) {
      const count = words.textContent.trim().split(/\\s+/).length
      const range = document.createRange()
      range.selectNodeContents(words)
      const lines = new Set([...range.getClientRects()].map((one) => Math.round(one.top))).size
      if (lines > count || (count >= 3 && lines * 2 > count)) cramped.push(`${count} words on ${lines} lines`)
    }
    return { name, left: box.left, top: box.top, right: box.right, bottom: box.bottom, out, cramped }
  })
"""
def overlap(one: dict[str, Any], other: dict[str, Any]) -> bool:
    across = min(one["right"], other["right"]) - max(one["left"], other["left"])
    down = min(one["bottom"], other["bottom"]) - max(one["top"], other["top"])
    return across > 1 and down > 1
def fits(page: Page, tag: str, least: int, upright: bool) -> None:
    page.wait_for_timeout(400)
    cards = page.evaluate(CARDS)
    wide, tall = page.evaluate("() => [innerWidth, innerHeight]")
    say(f"{tag} {[one['name'] for one in cards]}")
    if len(cards) < least:
        wrong(f"{tag} {least} notices asked for, {len(cards)} up")
    for one in cards:
        if one["left"] < -0.5 or one["right"] > wide + 0.5 or (upright and one["top"] < -0.5):
            wrong(f"{tag} {one['name']!r} reaches past the window: {one['left']:.0f} to {one['right']:.0f} of {wide}, top {one['top']:.0f}")
        for part in one["out"]:
            wrong(f"{tag} {one['name']!r} spills {part}")
        for words in one["cramped"]:
            wrong(f"{tag} {one['name']!r} is cramped: {words}")
    for at, one in enumerate(cards):
        for other in cards[at + 1 :]:
            if overlap(one, other):
                wrong(f"{tag} {one['name']!r} and {other['name']!r} are drawn over each other")
def one(browser: Browser, window: str, zoom: int) -> None:
    width, height = WINDOWS[window]
    tag = f"[{window} {zoom * 100}%]"
    page = DRIVE.page(
        browser,
        viewport={"width": width // zoom, "height": height // zoom},
        device_scale_factor=zoom,
        reduced_motion="reduce",
    )
    DRIVE.open(page)
    wait_for(page, "window.ordenApp.workspace.active", "the app to open its own note")
    for managed, system, kind in [(True, True, "system"), (True, False, "news"), (False, False, "ready")]:
        page.evaluate(UPDATE, [managed, system])
        wait_for(page, "document.querySelector('[data-notices] .notice')", f"the {kind} update notice")
        fits(page, f"{tag} {kind}", 1, True)
        shot(page, f"{window}-{zoom * 100}-{kind}")
    page.evaluate(MISSING_PIECE)
    wait_for(page, "document.querySelector('[data-notices] .reload button')", "Reload on offer")
    path = page.evaluate(SEED, "Groceries")
    page.evaluate("(path) => window.ordenApp.workspace.remove(path, false)", path)
    wait_for(page, "[...document.querySelectorAll('.toast button')].some((one) => one.textContent === 'Undo')", "the undo toast")
    fits(page, f"{tag} together", 3, False)
    shot(page, f"{window}-{zoom * 100}-together")
    page.context.close()
def drive(browser: Browser) -> None:
    for window in WINDOWS:
        for zoom in ZOOMS:
            one(browser, window, zoom)
raise SystemExit(DRIVE.run(drive, "every notice keeps its words and buttons inside its card at 100% and 200%, narrowest and common windows"))
