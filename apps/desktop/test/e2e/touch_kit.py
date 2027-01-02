from __future__ import annotations
import json
from typing import Any

FRAME = "() => new Promise((done) => requestAnimationFrame(() => done()))"
REACH = """(el) => {
  const r = el.getBoundingClientRect()
  const x = (Math.max(r.left, 0) + Math.min(r.right, document.documentElement.clientWidth)) / 2
  const y = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2
  const mine = (x, y) => {
    const hit = document.elementFromPoint(x, y)
    return !!hit && (el.contains(hit) || hit.closest('a, button, input, select, textarea, label')?.control === el)
  }
  if (!mine(x, y)) return null
  const far = (dx, dy) => {
    let at = 0
    while (at < 48 && mine(x + dx * (at + 1), y + dy * (at + 1))) at++
    return at
  }
  return [far(-1, 0) + far(1, 0) + 1, far(0, -1) + far(0, 1) + 1]
}"""
SMALL = """(el) => {
  const box = el.getBoundingClientRect()
  if (Math.min(box.width, box.height) >= 47.5) return ''
  const size = (""" + REACH + """)(el) ?? [box.width, box.height]
  return Math.min(...size) < 47.5 ? size.map(Math.round).join('x') : ''
}"""
def middle(page: Any, selector: str) -> tuple[float, float]:
    found = page.locator(selector).first
    found.scroll_into_view_if_needed()
    box = found.bounding_box()
    if not box:
        raise SystemExit(f"nothing at {selector} for a finger")
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
def swipe(page: Any, selector: str, across: float = 0, down: float = 0, steps: int = 12, held: int = 0, until: str = "") -> None:
    x, y = middle(page, selector)
    finger = page.context.new_cdp_session(page)
    def send(kind: str, part: float) -> None:
        points = [] if kind == "touchEnd" else [{"x": x + across * part, "y": y + down * part}]
        finger.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
        page.evaluate(FRAME)
    send("touchStart", 0)
    if held:
        page.wait_for_timeout(held)
    if until:
        page.locator(until).wait_for()
    for step in range(1, steps + 1):
        send("touchMove", step / steps)
    send("touchEnd", 1)
    finger.detach()
def swallows(page: Any, selector: str) -> str:
    return page.evaluate(
        """(selector) => {
          const one = document.querySelector(selector)
          if (!one) return 'nothing is there'
          const box = one.getBoundingClientRect()
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          return !hit ? 'it is out of sight' : one.contains(hit) ? '' : `${hit.tagName} ${hit.className} lies over it`
        }""",
        selector,
    )
def small(page: Any, scope: str) -> list[str]:
    return page.evaluate(
        """(scope) => [...document.querySelectorAll(`${scope} button`)].flatMap((one) => {
          if (!one.checkVisibility() || one.closest('[inert]')) return []
          const size = (""" + SMALL + """)(one)
          const name = (one.getAttribute('aria-label') || one.textContent || '').trim()
          const told = size ? [`${name} is ${size}`] : []
          return name ? told : [...told, `a button of ${scope} has no name`]
        })""",
        scope,
    )
def shown(words: str) -> str:
    return f"window.ordenApp.workspace.active?.shown === {json.dumps(words)}"
