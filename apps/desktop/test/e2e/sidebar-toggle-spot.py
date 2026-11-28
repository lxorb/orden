import json
import sys
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
NEAR = 0.5
SPOT = """
() => {
  const shown = [...document.querySelectorAll('[data-side-toggle="left"]')].filter((one) => {
    const box = one.getBoundingClientRect()
    return one.isConnected && !one.closest('[inert]') && box.width > 0 && box.height > 0
  })
  if (shown.length !== 1) return { count: shown.length }
  const one = shown[0]
  const box = one.getBoundingClientRect()
  const probe = (color) => {
    const made = document.createElement('span')
    made.style.color = color
    one.parentElement.append(made)
    const seen = getComputedStyle(made).color
    made.remove()
    return seen
  }
  return {
    count: 1,
    x: box.x,
    y: box.y,
    w: box.width,
    h: box.height,
    color: getComputedStyle(one).color,
    accent: probe('var(--accent)'),
    plain: probe('var(--muted)'),
    inSidebar: !!one.closest('aside'),
  }
}
"""
OPEN = "() => !!window.ordenApp.workspace.openOn('left')"
STILL = "() => !document.querySelector('.column.moving')"
MAC = """
(closed) => {
  document.documentElement.dataset.lights = ''
  document.querySelector('header[data-chrome="top"]')?.classList.toggle('lights', closed)
}
"""
def settled(page: Page, what: str) -> dict:
    wait_for(page, STILL, f"{what}: the sidebar to stop moving")
    seen = None
    for _ in range(40):
        page.wait_for_timeout(120)
        now = page.evaluate(SPOT)
        if now == seen:
            break
        seen = now
    if not seen or seen.get("count") != 1:
        wrong(f"{what}: {seen and seen.get('count')} left sidebar toggles are showing, not one")
        return {}
    return seen
def same(one: dict, other: dict, what: str) -> None:
    if not one or not other:
        return
    off = {key: round(other[key] - one[key], 2) for key in ("x", "y", "w", "h") if abs(other[key] - one[key]) > NEAR}
    if off:
        wrong(f"{what}: the toggle moved by {json.dumps(off)} ({one} -> {other})")
    else:
        say(f"{what}: the toggle stays at {one['x']:.1f},{one['y']:.1f}")
def plain(page: Page, spot: dict, what: str) -> None:
    if not spot:
        return
    if spot["color"] == spot["accent"] or spot["color"] != spot["plain"]:
        wrong(f"{what}: the toggle is {spot['color']}, not the plain icon colour {spot['plain']}")
def press(page: Page, at: tuple[float, float], opening: bool, what: str) -> None:
    page.mouse.click(*at)
    wait_for(page, OPEN if opening else f"() => !({OPEN})()", what)
def round_trip(page: Page, scheme: str, mac: bool) -> None:
    label = f"[{scheme}{' mac' if mac else ''}]"
    if not page.evaluate(OPEN):
        page.evaluate("() => window.ordenApp.workspace.toggleSidebar('left')")
        wait_for(page, OPEN, f"{label} the sidebar to open")
    if mac:
        page.evaluate(MAC, False)
    page.mouse.move(700, 500)
    opened = settled(page, f"{label} open")
    if opened and not opened["inSidebar"]:
        wrong(f"{label} with the sidebar open the toggle is not in the sidebar's head")
    plain(page, opened, f"{label} open")
    if not mac:
        shot(page, f"{scheme}-open", clip={"x": 0, "y": 0, "width": 460, "height": 48})
    if not opened:
        return
    at = (opened["x"] + opened["w"] / 2, opened["y"] + opened["h"] / 2)
    press(page, at, False, f"{label} the press to close it")
    if mac:
        page.evaluate(MAC, True)
    closed = settled(page, f"{label} closed")
    same(opened, closed, f"{label} closing")
    if closed and closed["inSidebar"]:
        wrong(f"{label} with the sidebar closed the toggle is still in the sidebar")
    page.mouse.move(700, 500)
    plain(page, settled(page, f"{label} closed"), f"{label} closed")
    if not mac:
        shot(page, f"{scheme}-closed", clip={"x": 0, "y": 0, "width": 460, "height": 48})
    press(page, at, True, f"{label} a second press at the same spot to open it")
    if mac:
        page.evaluate(MAC, False)
    page.mouse.move(700, 500)
    same(opened, settled(page, f"{label} open again"), f"{label} opening again")
def drive(browser: Browser, scheme: str) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 700}, color_scheme=scheme, device_scale_factor=2)
    DRIVE.open(page)
    round_trip(page, scheme, False)
    round_trip(page, scheme, True)
    page.context.close()
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            drive(browser, scheme)
    return DRIVE.verdict("the left sidebar toggle stays put, open and closed, plain coloured")
raise SystemExit(main())
