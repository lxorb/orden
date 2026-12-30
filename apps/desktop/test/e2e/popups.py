from typing import Any
import kit
from harness import Drive
from look_kit import SETTINGS, sides, still

DRIVE = Drive(__file__)
FLOATING = (
    ".orden-layer, .orden-screen, .orden-bubble, .orden-scrim, [role=menu], [role=dialog], [role=listbox],"
    " .graph .corner .card, .guest-corner .pop"
)
UP = f"[...document.querySelectorAll('{FLOATING}')].filter((one) => one.checkVisibility({{ visibilityProperty: true }})).length"
MARKED = """
(more) => {
  const seen = new Set()
  const found = [...document.querySelectorAll('button[aria-haspopup]:not([aria-haspopup=false], :disabled)' + more)].filter((one) => {
    if (one.closest('.orden-layer, [role=menu], [role=dialog], [inert]')) return false
    const box = one.getBoundingClientRect()
    if (!one.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))) return false
    const kind = one.getAttribute('aria-label') || [...one.classList].join('.')
    return !seen.has(kind) && seen.add(kind)
  })
  return found.map((one, at) => {
    one.dataset.driven = String(at)
    return (one.getAttribute('aria-label') || one.textContent).trim().slice(0, 40)
  })
}
"""
CLEAR = """
([area, floating]) => {
  const box = [...document.querySelectorAll(area)].find((one) => one.checkVisibility()).getBoundingClientRect()
  const over = [...document.querySelectorAll(floating)].filter((one) => !one.matches('.orden-scrim'))
    .map((one) => one.getBoundingClientRect())
  for (const [dx, dy] of [[0.5, 0.5], [0.2, 0.3], [0.8, 0.3], [0.2, 0.75], [0.8, 0.75], [0.5, 0.95], [0.5, 0.02]]) {
    const [x, y] = [box.left + box.width * dx, box.top + box.height * dy]
    if (!over.some((r) => x > r.left - 16 && x < r.right + 16 && y > r.top - 16 && y < r.bottom + 16)) return [x, y]
  }
  return null
}
"""
CUT = """
(floating) => [...document.querySelectorAll(floating)].filter((one) => {
  if (one.matches('.orden-scrim') || !one.checkVisibility({ visibilityProperty: true }) || one.querySelector(floating)) return false
  const r = one.getBoundingClientRect()
  return [[r.left + 8, r.top + 8], [r.right - 8, r.top + 8], [r.left + 8, r.bottom - 8], [r.right - 8, r.bottom - 8]]
    .some(([x, y]) => !one.contains(document.elementFromPoint(x, y)))
}).map((one) => one.className)
"""
OVER = """
([button, floating]) => {
  const key = document.querySelector(button)
  if (!key) return []
  const at = (key.closest('.orden-field') ?? key).getBoundingClientRect()
  return [...document.querySelectorAll(floating)].filter((one) => {
    if (one.matches('.orden-scrim') || one.contains(key) || !one.checkVisibility({ visibilityProperty: true })) return false
    const box = one.getBoundingClientRect()
    return Math.min(at.right, box.right) - Math.max(at.left, box.left) > 1 && Math.min(at.bottom, box.bottom) - Math.max(at.top, box.top) > 1
  }).map((one) => one.className)
}
"""
MODAL ="() => [...document.querySelectorAll('[aria-modal=true]')].some((one) => one.checkVisibility())"
def became(page: Any, test: str) -> bool:
    try:
        page.wait_for_function(f"() => {UP} {test}", timeout=4000)
        return True
    except Exception:  # noqa: BLE001
        return False
def closes(page: Any, name: str, opening: Any, area: str, button: str = "") -> None:
    for way in ("a press past it", "Escape", "the window losing the focus", "a second press"):
        still(page)
        before = page.evaluate(f"() => {UP}")
        opening()
        if not became(page, f"> {before}"):
            DRIVE.wrong(f"{name} opened nothing")
            return
        still(page)
        if way == "a press past it":
            cut = page.evaluate(CUT, FLOATING)
            DRIVE.check(not cut, f"{name} opens cut off or covered: {cut}")
            over = page.evaluate(OVER, [button, FLOATING]) if button and not page.evaluate(MODAL) else []
            DRIVE.check(not over, f"{name} covers the key that opened it: {over}")
            spot = page.evaluate(CLEAR, [area, FLOATING])
            if not spot:
                continue
            page.mouse.click(*spot)
        elif way == "Escape":
            page.keyboard.press("Escape")
        elif way == "a second press":
            if not button or not page.evaluate(
                "(button) => { const one = document.querySelector(button); const box = one.getBoundingClientRect();"
                " return one.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) }",
                button,
            ):
                page.keyboard.press("Escape")
                continue
            page.locator(button).click()
        elif page.evaluate(MODAL) or page.locator("[data-note-head] .orden-layer").count():
            page.keyboard.press("Escape")
        else:
            page.evaluate("() => window.dispatchEvent(new FocusEvent('blur'))")
        if not became(page, f"<= {before}"):
            DRIVE.wrong(f"{name} stays open after {way}")
            page.keyboard.press("Escape")
            became(page, f"<= {before}")
def every_button(page: Any, where: str, area: str, more: str = "") -> None:
    still(page)
    names = page.evaluate(MARKED, more)
    DRIVE.check(names, f"{where} has no button that opens anything")
    for at, name in enumerate(names):
        button = f"[data-driven='{at}']"
        if page.locator(button).count():
            closes(page, f"{where}: {name!r}", page.locator(button).click, area, button)
    page.evaluate("() => document.querySelectorAll('[data-driven]').forEach((one) => delete one.dataset.driven)")
@DRIVE.part(**kit.DESK)
def notes_and_settings(page: Any) -> None:
    DRIVE.seed(page, "# Plan\n\nWhat we are doing.\n", "# Other\n\nSomething else.\n")
    DRIVE.open_note(page, "Plan")
    sides(page, "tree")
    row = page.locator('.row[data-path$="/Other.md"]').first
    closes(page, "a file's menu", lambda: row.click(button="right"), ".cm-content")
    every_button(page, "a note", ".cm-content")
    page.evaluate("() => window.ordenApp.settings.show('general')")
    page.wait_for_selector(f"{SETTINGS} .body")
    every_button(page, "the settings", f"{SETTINGS} .body")
    DRIVE.check(page.locator(SETTINGS).count(), "closing a list of choices closed the settings too")
@DRIVE.part(**kit.DESK)
def other_tabs(page: Any) -> None:
    page.evaluate("() => { const ws = window.ordenApp.workspace; return ws.createCanvas(ws.activeSpace.root, 'Board.canvas') }")
    page.wait_for_selector(".cluster button.swatch")
    every_button(page, "a canvas", ".canvas", ", .cluster button.swatch, .cluster button[aria-label=Add]")
    page.evaluate("() => window.ordenApp.workspace.openGraph()")
    page.wait_for_selector(".graph .corner > button")
    every_button(page, "the graph", ".graph", ", .graph .corner > button:last-of-type")
    page.evaluate("() => window.ordenApp.workspace.openWebsite()")
    page.wait_for_selector(".web")
    every_button(page, "a web page", ".web")
@DRIVE.part(**kit.PHONE)
def a_press_past_it_on_a_phone(page: Any) -> None:
    DRIVE.seed(page, "# Plan\n\nWhat we are doing.\n")
    DRIVE.open_note(page, "Plan")
    page.evaluate("""() => {
      window.reached = []
      for (const kind of ['mousedown', 'click'])
        document.addEventListener(kind, ({ target }) => target.closest('.orden-scrim') || window.reached.push(`${kind} ${target.className}`), true)
    }""")
    under = page.locator("header button[aria-label='Back']:visible").bounding_box()
    near = """() => {
      const line = document.querySelector('.cm-content .cm-line')
      const { left, top } = line.getBoundingClientRect()
      const at = { clientX: left + 60, clientY: top + 10 }
      line.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'touch', ...at }))
    }"""
    more = page.locator("header button[aria-label='More']:visible")
    for name, opening in (("beside the finger", lambda: page.evaluate(near)), ("at the foot", more.tap)):
        opening()
        page.locator("[role=menu]").first.wait_for()
        still(page)
        page.evaluate("() => (window.reached = [])")
        page.touchscreen.tap(under["x"] + under["width"] / 2, under["y"] + under["height"] / 2)
        page.locator("[role=menu]").first.wait_for(state="detached")
        still(page)
        reached = page.evaluate("() => window.reached")
        DRIVE.check(not reached, f"a tap past the menu {name} reached {reached}")
@DRIVE.part(**kit.PHONE)
def back_on_a_phone(page: Any) -> None:
    DRIVE.seed(page, "# Plan\n\nWhat we are doing.\n")
    DRIVE.open_note(page, "Plan")
    for name in ("More", "Share", "Tabs"):
        button = page.locator(f"header button[aria-label='{name}']:visible")
        if not button.count():
            continue
        for back in (lambda: page.go_back(), lambda: page.keyboard.press("Escape")):
            button.first.tap()
            if not DRIVE.check(became(page, "> 0"), f"{name} opened nothing"):
                break
            still(page)
            back()
            DRIVE.check(became(page, "=== 0"), f"{name} stays open after Back")
            still(page)
raise SystemExit(DRIVE.play("every popup closes on a press past it, on Escape, on Back, when the window loses the focus, and on a second press"))
