from typing import Any
import kit
import look_kit
from harness import Drive, floats_clear
from look_kit import SETTINGS

DRIVE = Drive(__file__)
CALM = {"reduced_motion": "reduce", "color_scheme": "light"}
WINDOWS = ((1280, 800), (960, 800), (720, 800), (520, 800), (640, 400))
CHECK = r"""
(scope) => {
  const said = new Set()
  const say = (words) => said.add(words)
  const vw = document.documentElement.clientWidth
  const vh = innerHeight
  const px = (n) => `${Math.round(n)}px`
  const styles = new Map()
  const css = (el) => styles.get(el) ?? (styles.set(el, getComputedStyle(el)), styles.get(el))
  const OWN = '.cm-editor, #write, .orden-write, canvas, svg, iframe, video, img, [aria-hidden="true"], [inert], .orden-scrim'
  const CONTROL = 'input:not([type="hidden"]), select, textarea, button, a[href], [role="switch"], [role="slider"], [role="checkbox"], [role="radio"], [role="combobox"], [role="tab"], [role="menuitem"], [role="option"]'
  const clipped = (el, inWindow = true) => {
    const r = el.getBoundingClientRect()
    const box = inWindow
      ? { l: Math.max(r.left, 0), t: Math.max(r.top, 0), r: Math.min(r.right, vw), b: Math.min(r.bottom, vh) }
      : { l: r.left, t: r.top, r: r.right, b: r.bottom }
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = css(a)
      const q = a.getBoundingClientRect()
      if (s.overflowX !== 'visible') { box.l = Math.max(box.l, q.left); box.r = Math.min(box.r, q.right) }
      if (s.overflowY !== 'visible') { box.t = Math.max(box.t, q.top); box.b = Math.min(box.b, q.bottom) }
      if (s.position === 'fixed') break
    }
    return box
  }
  const unseen = (el) => !!el && (css(el).clipPath === 'inset(50%)' || unseen(el.parentElement))
  const shown = (el) => {
    if (el.closest(OWN) || unseen(el) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const box = clipped(el)
    return box.r - box.l > 0 && box.b - box.t > 0
  }
  const one = (el) => el.tagName.toLowerCase()
    + [...el.classList].filter((c) => !c.startsWith('svelte-')).slice(0, 3).map((c) => `.${c}`).join('')
  const named = (el) => {
    const words = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 32)
    return `${one(el)} in ${el.parentElement ? one(el.parentElement) : '-'} "${words}"`
  }
  const flows = (el) => ['static', 'relative'].includes(css(el).position) && css(el).transform === 'none' && css(el).display !== 'contents'
  const pulled = (el) => parseFloat(css(el).marginLeft) < 0 || parseFloat(css(el).marginRight) < 0
  const overlap = (a, b) => [
    Math.min(a.right, b.right) - Math.max(a.left, b.left),
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
  ]
  const roots = scope ? [...document.querySelectorAll(scope)].filter((el) => el.checkVisibility()) : [document.body]
  if (!roots.length) return [`nothing on screen is ${scope}`]
  const visible = roots.flatMap((root) => [root, ...root.querySelectorAll('*')]).filter(shown)
  const there = new Set(visible)
  const page = document.scrollingElement
  if (page.scrollWidth > page.clientWidth + 1) say(`the page scrolls sideways by ${px(page.scrollWidth - page.clientWidth)}`)

  const past = new Set()
  for (const el of visible) {
    if (el === document.body) continue
    const s = css(el)
    const r = el.getBoundingClientRect()
    const box = clipped(el, false)
    const texts = [...el.childNodes].filter((node) => node.nodeType === 3 && node.textContent.trim())
    for (const node of texts) {
      const range = document.createRange()
      for (const word of node.textContent.matchAll(/[\p{L}\p{N}]{2,24}/gu)) {
        range.setStart(node, word.index)
        range.setEnd(node, word.index + word[0].length)
        const lines = [...range.getClientRects()].filter((rect) => rect.width >= 0.5 && rect.height >= 1)
        if (lines.some((line) => Math.abs(line.top - lines[0].top) >= line.height / 2)) {
          say(`"${word[0]}" is broken over lines in ${named(el)}, ${px(r.width)} wide`)
          break
        }
      }
    }
    let faded = false
    let known = false
    for (let a = el, n = 0; a; a = a.parentElement, n++) {
      if (n < 3 && css(a).maskImage !== 'none') faded = true
      if (past.has(a)) known = true
    }
    if (texts.length && !faded && s.overflowX !== 'visible' && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1 && !el.matches('input, textarea, select'))
      say(`the words of ${named(el)} are cut off, ${el.scrollWidth}px in ${el.clientWidth}px`)
    if (known || box.r - box.l < 1 || box.b - box.t < 1) continue
    if ((box.r > vw + 1 && box.l < vw - 1) || (box.l < -1 && box.r > 1)) {
      past.add(el)
      say(`${named(el)} reaches past the window's side, ${px(box.l)} to ${px(box.r)} of ${px(vw)}`)
      continue
    }
    const parent = el.parentElement
    if (!there.has(parent) || parent === document.body || !flows(el) || pulled(el)) continue
    const p = parent.getBoundingClientRect()
    const ps = css(parent)
    if (ps.overflowX === 'visible' && ps.display !== 'inline' && (r.right > p.right + 2 || r.left < p.left - 2)) {
      past.add(el)
      say(`${named(el)} spills out of what holds it by ${px(Math.max(r.right - p.right, p.left - r.left))}`)
    }
  }

  for (const el of visible) {
    const aside = el.matches('[data-notices]')
    if (!aside && (!css(el).display.includes('flex') || css(el).flexDirection.startsWith('column'))) continue
    const kids = [...el.children].filter((kid) => there.has(kid) && flows(kid) && !pulled(kid))
    kids.forEach((a, at) => {
      for (const b of kids.slice(at + 1)) {
        const [across, down] = overlap(a.getBoundingClientRect(), b.getBoundingClientRect())
        if (across > 2 && down > 2) say(`${named(a)} and ${named(b)} are drawn over each other`)
      }
    })
  }

  for (const el of visible.filter((el) => el.matches('.orden-layer, .orden-screen, [role="dialog"], [role="menu"], [data-notices] > *'))) {
    const r = el.getBoundingClientRect()
    if (r.top < -1 || r.bottom > vh + 1) say(`${named(el)} reaches past the window, ${px(r.top)} to ${px(r.bottom)} of ${px(vh)}`)
    for (const control of el.querySelectorAll(CONTROL)) {
      if (there.has(control) || !control.checkVisibility({ visibilityProperty: true }) || control.closest(OWN)) continue
      let scrolls = false
      for (let a = control.parentElement; a && el.contains(a); a = a.parentElement)
        if (a.scrollHeight > a.clientHeight + 1 || a.scrollWidth > a.clientWidth + 1)
          scrolls ||= /auto|scroll/.test(css(a).overflowY + css(a).overflowX)
      if (!scrolls && control.getBoundingClientRect().height > 1) say(`${named(control)} is out of reach`)
    }
  }

  for (const el of visible.filter((el) => el.matches(CONTROL))) {
    const r = el.getBoundingClientRect()
    if (r.width <= 1 || r.height <= 1) continue
    if (r.width < 6 || r.height < 6) say(`${named(el)} is drawn at ${px(r.width)} by ${px(r.height)}`)
    const box = clipped(el)
    if (box.r - box.l < 4 || box.b - box.t < 4 || css(el).pointerEvents === 'none') continue
    const over = [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.15], [0.5, 0.85]].map(([x, y]) => {
      const hit = document.elementFromPoint(box.l + (box.r - box.l) * x, box.t + (box.b - box.t) * y)
      if (!hit || el.contains(hit) || hit.contains(el) || el.closest('label')?.contains(hit)) return null
      for (let a = hit; a && !a.contains(el); a = a.parentElement) if (a.matches('.scrim, .panels') || css(a).position === 'sticky') return null
      return hit
    })
    if (over.every(Boolean)) say(`${named(el)} is covered by ${named(over[0])}`)
  }

  const bars = visible.filter((el) => /auto|scroll/.test(css(el).overflowY) && el.scrollHeight > el.clientHeight + 1)
  for (const inner of bars) {
    const outer = bars.findLast((el) => el !== inner && el.contains(inner))
    if (!outer) continue
    const [a, b] = [inner.getBoundingClientRect(), outer.getBoundingClientRect()]
    if (Math.abs(a.right - b.right) < 24 && a.height > b.height / 2) say(`${named(inner)} and ${named(outer)} show two bars at one edge`)
  }
  for (const lane of visible.filter((el) => el.matches('[data-region="tabs"]'))) {
    const front = lane.querySelector('.tab.active')
    if (!front) continue
    const box = clipped(front)
    if (box.r - box.l < Math.min(front.getBoundingClientRect().width, 38) - 1) say(`the tab in front is left ${px(Math.max(0, box.r - box.l))}`)
  }
  for (const name of visible.filter((el) => el.matches('.orden-setting > .name'))) {
    const pen = document.createElement('canvas').getContext('2d')
    pen.font = css(name).font
    const words = name.textContent.trim()
    if (name.getBoundingClientRect().width < Math.min(4 * parseFloat(css(name).fontSize), pen.measureText(words).width) - 1) say(`the setting "${words.slice(0, 32)}" has no room for its name`)
  }
  return [...said]
}
"""
SCROLLED = """
(scope) => {
  const box = [...document.querySelectorAll(scope)].find((one) => one.checkVisibility())
  if (!box || box.scrollTop + box.clientHeight >= box.scrollHeight - 1) return false
  box.scrollTop += Math.max(100, box.clientHeight * 0.85)
  return true
}
"""
def look(page: Any, where: str, scope: str | None) -> None:
    look_kit.still(page)
    found = page.evaluate(CHECK, scope) + ([] if scope else floats_clear(page, True))
    for one in found:
        DRIVE.wrong(f"{where}: {one}")
    if found:
        DRIVE.shot(page, where.replace(" ", "-"))
def sweep(page: Any, path: str, size: str, phone: bool) -> None:
    for surface, scope in look_kit.walk(page, path, phone):
        look(page, f"{size} {surface}", scope)
        for _ in range(12):
            if not surface.startswith("settings") or not page.evaluate(SCROLLED, f"{SETTINGS} .body"):
                break
            look(page, f"{size} {surface}", scope)
def windows(browser: Any, sizes: tuple[tuple[int, int], ...]) -> None:
    for width, height in sizes:
        page = DRIVE.page(browser, viewport={"width": width, "height": height}, **CALM)
        sweep(page, look_kit.furnished(DRIVE, page, signed_in=True), f"{width}x{height}", phone=False)
        page.context.close()
@DRIVE.part(bare=True)
def wide(browser: Any) -> None:
    windows(browser, WINDOWS[:2])
@DRIVE.part(bare=True)
def narrow(browser: Any) -> None:
    windows(browser, WINDOWS[2:])
@DRIVE.part(bare=True)
def phone(browser: Any) -> None:
    page = DRIVE.page(browser, **kit.PHONE, **CALM)
    sweep(page, look_kit.furnished(DRIVE, page, signed_in=True), "phone", phone=True)
@DRIVE.part(bare=True)
def signed_out(browser: Any) -> None:
    for name, options in (("desktop", kit.DESK), ("phone", kit.PHONE)):
        page = DRIVE.page(browser, **options, **CALM)
        path = look_kit.furnished(DRIVE, page, signed_in=False)
        wanted = ("the window", "panel tree", "sign in", "settings", "settings account", "three notices")
        for surface, scope in look_kit.walk(page, path, name == "phone", (look_kit.SIGN_IN,)):
            if surface in wanted:
                look(page, f"signed out {name} {surface}", scope)
        page.context.close()
raise SystemExit(DRIVE.play("on every width and screen no control is covered, cut off, out of the window or out of reach"))
