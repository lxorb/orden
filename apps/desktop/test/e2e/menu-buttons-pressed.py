import sys
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
TRIGGERS = """
() => [...document.querySelectorAll('[aria-haspopup="menu"]')].filter((one) => {
  const box = one.getBoundingClientRect()
  return box.width > 0 && box.height > 0 && !one.closest('[inert], [role=menu]') && !one.disabled
}).map((one, at) => {
  ;(window.menuButtons ??= [])[at] = one
  return one.getAttribute('aria-label') || one.textContent.trim() || one.className
})
"""
LOOK = """
(at) => {
  const one = window.menuButtons?.[at]
  if (!one) return null
  return {
    open: !!document.querySelector('.menu[role=menu]'),
    expanded: one.getAttribute('aria-expanded'),
    marked: one.hasAttribute('data-opened'),
    ground: getComputedStyle(one).backgroundColor,
  }
}
"""
CENTRE = """
(at) => {
  const box = window.menuButtons[at].getBoundingClientRect()
  return [box.x + box.width / 2, box.y + box.height / 2]
}
"""
SHOTS = {
    "Order of the files": ("order", {"x": 0, "y": 0, "width": 460, "height": 200}),
    "Wren": ("account", {"x": 0, "y": 360, "width": 460, "height": 340}),
}
def away(page: Page) -> None:
    page.mouse.move(700, 620)
    page.wait_for_timeout(250)
def check(page: Page, at: int, name: str, scheme: str) -> bool:
    box = page.evaluate(CENTRE, at)
    page.mouse.click(box[0], box[1])
    page.wait_for_timeout(500)
    away(page)
    held = page.evaluate(LOOK, at)
    if not held or not held["open"]:
        say(f"[{scheme}] {name!r} opened no shared menu, passed by")
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        return False
    if name in SHOTS:
        shot(page, f"{scheme}-{SHOTS[name][0]}", clip=SHOTS[name][1])
    page.keyboard.press("Escape")
    wait_for(page, "() => !document.querySelector('.menu[role=menu]')", f"[{scheme}] the menu of {name!r} to close")
    away(page)
    let_go = page.evaluate(LOOK, at)
    if held["expanded"] != "true" or not held["marked"]:
        wrong(f"[{scheme}] {name!r} does not look pressed while its menu is open: {held}")
    elif held["ground"] == let_go["ground"]:
        wrong(f"[{scheme}] {name!r} has the same background open and closed: {held['ground']}")
    elif let_go["expanded"] == "true" or let_go["marked"]:
        wrong(f"[{scheme}] {name!r} still looks pressed after its menu closed: {let_go}")
    else:
        say(f"[{scheme}] {name!r}: pressed while open ({held['ground']}), let go after")
    return True
def drive(browser: Browser, scheme: str) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 700}, color_scheme=scheme, device_scale_factor=2)
    DRIVE.open(page)
    DRIVE.sign_in(page)
    DRIVE.seed(page, "# Plan\n\nWhat we are doing.\n")
    DRIVE.open_note(page, "Plan")
    page.evaluate("() => { const ws = window.ordenApp.workspace; if (ws.panel !== 'tree') ws.showPanel('tree') }")
    away(page)
    names = page.evaluate(TRIGGERS)
    say(f"[{scheme}] menu buttons: {names}")
    checked = sum(check(page, at, name, scheme) for at, name in enumerate(names))
    if checked < 3:
        wrong(f"[{scheme}] only {checked} menu buttons opened a menu, too few to say anything")
    page.context.close()
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            drive(browser, scheme)
    return DRIVE.verdict("every menu button looks pressed while its menu is open")
raise SystemExit(main())
