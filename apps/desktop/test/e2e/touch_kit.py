from __future__ import annotations
import json
from typing import Any

FRAME = "() => new Promise((done) => requestAnimationFrame(() => done()))"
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
def small(page: Any, scope: str, least: int = 48) -> list[str]:
    return page.evaluate(
        """([scope, least]) => [...document.querySelectorAll(`${scope} button`)].flatMap((one) => {
          if (!one.checkVisibility() || one.closest('[inert]')) return []
          const box = one.getBoundingClientRect()
          const name = (one.getAttribute('aria-label') || one.textContent || '').trim()
          const told = Math.min(box.width, box.height) < least - 0.5 ? [`${name} is ${Math.round(box.width)}x${Math.round(box.height)}`] : []
          return name ? told : [...told, `a button of ${scope} has no name`]
        })""",
        [scope, least],
    )
def shown(words: str) -> str:
    return f"window.ordenApp.workspace.active?.shown === {json.dumps(words)}"
