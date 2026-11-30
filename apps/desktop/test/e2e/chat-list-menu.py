from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__, dev=True, chats=True)
say, wrong, shot = DRIVE.say, DRIVE.wrong, DRIVE.shot
START = """
async () => {
  await import('/src/lib/chats-client/src/view/host-here.ts')
  const { seeded } = await import('/src/lib/chats-client/src/view/seed.ts')
  const { useStore } = await import('/src/lib/chats-client/src/view/source.svelte.ts')
  const made = seeded()
  const root = window.ordenApp.workspace.activeSpace?.root
  if (root) {
    for (const one of made.store.list) made.store.must(one.id).entry = { ...made.store.must(one.id).entry, root }
    made.store.list = made.store.list.map((one) => ({ ...one, root }))
  }
  useStore(made.store)
}
"""
MENU = "() => [...document.querySelectorAll('[role=menuitem]')].map((one) => one.textContent.trim())"
BELOW = """(panel) => {
  const body = document.querySelector(`[data-panel='${panel}']`)
  const rows = [...body.querySelectorAll(panel === 'chats' ? '.entry' : '.orden-row')].filter((one) => one.offsetParent)
  const last = rows.at(-1).getBoundingClientRect()
  const box = body.getBoundingClientRect()
  const x = box.left + box.width / 2
  let low = box.bottom - 4
  while (low > last.bottom && !body.contains(document.elementFromPoint(x, low))) low -= 2
  return { x, last: last.bottom, middle: (last.bottom + low) / 2, bottom: low - 12 }
}"""
def menu_at(page: Page, x: float, y: float, touch: bool) -> list[str]:
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    if touch:
        page.evaluate(
            """([x, y]) => {
              const target = document.elementFromPoint(x, y)
              const touch = new Touch({ identifier: 1, target, clientX: x, clientY: y })
              target.dispatchEvent(new TouchEvent('touchstart', { touches: [touch], targetTouches: [touch], changedTouches: [touch], bubbles: true, cancelable: true }))
            }""",
            [x, y],
        )
        page.wait_for_timeout(900)
        page.evaluate(
            """([x, y]) => {
              const target = document.elementFromPoint(x, y)
              const touch = new Touch({ identifier: 1, target, clientX: x, clientY: y })
              target.dispatchEvent(new TouchEvent('touchend', { touches: [], targetTouches: [], changedTouches: [touch], bubbles: true, cancelable: true }))
            }""",
            [x, y],
        )
    else:
        page.mouse.click(x, y, button="right")
    page.wait_for_timeout(300)
    return page.evaluate(MENU)
def check(page: Page, name: str, panel: str, want: str, touch: bool) -> None:
    place = page.evaluate(BELOW, panel)
    say(f"[{name}] {panel}: {place}")
    for where in ("middle", "bottom"):
        if place[where] <= place["last"] + 2:
            wrong(f"[{name}] {panel}: no empty area below the last row to press")
            continue
        items = menu_at(page, place["x"], place[where], touch)
        say(f"[{name}] {panel} {where}: {items}")
        if not any(want in one for one in items):
            wrong(f"[{name}] {panel}: pressing the empty area {where} below the last row opens {items}, not a menu with {want}")
    shot(page, f"{name}-{panel}")
    page.keyboard.press("Escape")
def run(page: Page, name: str, touch: bool) -> None:
    DRIVE.open(page)
    DRIVE.sign_in(page)
    if touch:
        page.evaluate("() => document.documentElement.toggleAttribute('data-touch', true)")
    page.evaluate(START)
    page.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
    if not DRIVE.waited(page, "document.querySelectorAll('.chats .entry').length >= 3", "the chats", 30):
        return
    DRIVE.settled(page)
    check(page, name, "chats", "New category", touch)
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    if not DRIVE.waited(page, "document.querySelectorAll(\"[data-panel='tree'] .orden-row\").length >= 1", "the notes", 30):
        return
    DRIVE.settled(page)
    check(page, name, "tree", "New", touch)
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 760})
    run(page, "desk", False)
    page.context.close()
    page = DRIVE.page(browser, viewport={"width": 1024, "height": 760}, has_touch=True, device_scale_factor=2)
    run(page, "touch", True)
    page.context.close()
raise SystemExit(DRIVE.run(drive, "a right-click or long press anywhere in the empty area below the last chat or note opens the list's menu"))
