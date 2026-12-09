from __future__ import annotations
import json
import time
from typing import Any, Callable

SPOT = """(() => {
  const got = FIND
  const one = got && !got.matches('.pick') ? got.querySelector('.pick') || got : got
  if (!one) return { missing: true }
  const tab = one.closest('.tab') || one
  const own = (it) => !!it && (one.contains(it) || tab.contains(it)) && !it.closest('.shut')
  const spot = () => {
    const r = one.getBoundingClientRect(), y = r.y + r.height / 2
    const x = r.width > 0 ? [0.5, 0.3, 0.7, 0.15, 0.85].map((part) => r.x + r.width * part).find((there) => own(document.elementFromPoint(there, y))) : undefined
    return { x: x ?? r.x + r.width / 2, y, hit: x !== undefined }
  }
  const first = spot()
  if (first.hit || !SCROLL) return { ...first, moved: false, at: seen(first), tab: name(tab) }
  try { tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }) }
  catch { tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
  const then = spot()
  return { ...then, moved: then.x !== first.x || then.y !== first.y, at: seen(then), tab: name(tab) }
  function name(it) { return it ? it.tagName.toLowerCase() + String(it.className?.baseVal ?? it.className ?? '').replace(/svelte-\\S+/g, '').trim().split(/\\s+/).filter(Boolean).map((part) => '.' + part).join('') : 'nothing' }
  function seen(at) { return [...document.elementsFromPoint(at.x, at.y)].slice(0, 4).map(name).join(' > ') || 'nothing' }
})()"""

class Unpressable(RuntimeError):
    pass

def pick(tab: str) -> str:
    return f"[...document.querySelectorAll('[data-strip] .pick[data-tab]')].find((one) => one.dataset.tab === {json.dumps(tab)} && one.getBoundingClientRect().width > 0)"

def spot(find: str, scroll: bool = True) -> str:
    return SPOT.replace("FIND", find).replace("SCROLL", "true" if scroll else "false")

def tab_at(run: Callable[[str], Any], find: str, name: str = "", seconds: float = 3.0) -> tuple[float, float]:
    code, last, said, first = spot(find), None, None, True
    stop = time.monotonic() + seconds
    while True:
        said = run(code)
        if isinstance(said, dict) and said.get("hit"):
            here = (said["x"], said["y"])
            if (first and not said.get("moved")) or here == last:
                return here
            last = here
        else:
            last = None
        first = False
        if time.monotonic() > stop:
            break
        time.sleep(0.1)
    what = name or find
    if not isinstance(said, dict) or "missing" in said or "x" not in said:
        raise Unpressable(f"the tab {what} is not on the strip: {said}")
    raise Unpressable(f"the tab {what} cannot be pressed: its middle ({said['x']:.0f}, {said['y']:.0f}) shows {said['at']}, the tab is {said.get('tab')}")
