import json
import re
import time
from collections.abc import Iterator
from typing import Any
import kit
from harness import Drive

SETTINGS = '[role="region"][aria-label="Settings"]'
PALETTE = ".palette"
THEMES = '[role="dialog"][aria-label="Themes"]'
SESSION = "try { localStorage.setItem('orden:session', 'stand-in') } catch {}"
STILL = """
(quiet) => new Promise((done) => {
  const end = performance.now() + 4000
  let last = performance.now()
  const watch = new MutationObserver(() => (last = performance.now()))
  watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  const moving = () => document.getAnimations().some(
    (one) => one.playState === 'running' && Number.isFinite(one.effect?.getComputedTiming().endTime),
  )
  const look = () => {
    const now = performance.now()
    if (now < end && (now - last < quiet || moving())) return void setTimeout(look, 20)
    watch.disconnect()
    requestAnimationFrame(() => requestAnimationFrame(() => done()))
  }
  look()
})
"""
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
    if (texts.length && !faded && s.overflowX !== 'visible' && (s.textOverflow !== 'ellipsis' || /flex|grid/.test(s.display)) && el.scrollWidth > el.clientWidth + 1 && !el.matches('input, textarea, select'))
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
  for (const row of visible.filter((el) => el.matches('.orden-setting') && !pulled(el) && css(el.parentElement).display !== 'contents')) {
    const [r, s] = [row.getBoundingClientRect(), css(row.parentElement)]
    const p = row.parentElement.getBoundingClientRect()
    const past = Math.max(r.right + parseFloat(css(row).marginRight) - p.right + parseFloat(s.paddingRight), p.left + parseFloat(s.paddingLeft) - r.left)
    if (past > 2) say(`${named(row)} is wider than what holds it by ${px(past)}`)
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
NOTES = (
    "# Plan\n\nWe meet at noon on Friday, at the old station.\n\n- [ ] Book the room\n- [ ] Write to everybody\n\n## Way there\n\nSee [[Reading list]].\n",
    "# A note with a name long enough to be cut somewhere in a narrow list\n\nWords.\n",
    "# Reading list\n\nA paper about ink.\n",
)
PANES = (
    "account", "sync", "space", "general", "editor", "kinds", "shortcuts", "appearance",
    "ai", "experimental", "trash", "archived", "import",
)
OVER = """() => [...document.querySelectorAll('.orden-setting')].filter((row) => {
  const { left, right, width } = row.getBoundingClientRect()
  const sides = [...row.children].map((one) => one.getBoundingClientRect()).filter((one) => one.width > 0)
  const name = row.querySelector(':scope > .name:has(+ .orden-acts)')
  const group = [...row.querySelectorAll(':scope > .name + .orden-acts > *')]
  const lines = group.map((one) => one.getBoundingClientRect()).filter((one) => one.width > 0).map((one) => one.top + one.height / 2)
  const cut = group.some((one) => {
    const { paddingLeft, paddingRight, borderLeftWidth, borderRightWidth } = getComputedStyle(one)
    const round = [paddingLeft, paddingRight, borderLeftWidth, borderRightWidth].reduce((sum, side) => sum + parseFloat(side), 0)
    const words = document.createRange()
    words.selectNodeContents(one)
    return one.matches('.orden-chip') && words.getBoundingClientRect().width > one.getBoundingClientRect().width - round + 0.02
  })
  const thin = name && name.getBoundingClientRect().width < 88
  return width > 0 && (sides.some((one) => one.right > right + 8 || one.left < left - 8) || Math.max(...lines) - Math.min(...lines) > 8 || cut || thin)
}).map((row) => row.textContent.trim().slice(0, 60))"""
HOLD = """
(path) => {
  const side = (device, text) => ({ device, at: Date.now() - 3600000, excerpt: { text, marks: [] } })
  window.__held = window.ordenApp.sync2.connectFake([{
    id: 'held', path, name: 'Plan.md',
    mine: side('Laptop', 'We meet at noon on Friday, at the old station.'),
    theirs: side('Pixel 9', 'We meet at one on Saturday, at the new station by the river.'),
  }])
}
"""
ASKED = """
() => void window.ordenApp.prompt.chooseTicking('app', {
  title: 'Ctrl+N in a terminal',
  options: [{ id: 'shell', label: 'Terminal' }, { id: 'app', label: 'Scratchpad', primary: true }],
  tick: 'Always ask',
})
"""
NOTICES = """
async () => {
  const ws = window.ordenApp.workspace
  const made = await ws.noteFrom('# Soon gone\\n', ws.activeSpace.root)
  await ws.loadTree()
  await ws.remove(made, false)
  window.ordenApp.updates.card = { kind: 'ready', version: '9.9.9' }
  dispatchEvent(Object.assign(new Event('vite:preloadError', { cancelable: true }), {
    payload: new TypeError('Failed to fetch dynamically imported module: /assets/Gone-0.js'),
  }))
}
"""
LAYERS = (
    ("theme picker", "Switch theme", THEMES),
    ("question", "Convert syntax", '[role="dialog"]:has(form)'),
    ("quick question", "Quick question", '[role="dialog"][aria-label="Quick question"]'),
    ("feedback", "Send feedback", '[role="dialog"][aria-label="Send feedback"]'),
    ("import", "Import files", '[role="dialog"][aria-label="Import files"]'),
    ("export", "Export…", '[role="dialog"]:has(.tile[data-format])'),
    ("icons", "(path) => window.ordenApp.iconChoice.file(path)", '[role="dialog"][aria-label="Choose an icon"]'),
    ("tick question", ASKED, '[role="dialog"]:has(.tick)'),
    ("sync question", HOLD, '[role="dialog"][aria-label="Plan.md"]'),
)
SIGN_IN = ("sign in", "() => (window.ordenApp.account.form.open = true)", '[role="dialog"]:has(input[type="email"])')
MENUS = (("file menu", '.row[data-path$="/Plan.md"]'), ("tab menu", '[data-region="tabs"] .tab'))
def still(page: Any, quiet: int = 100) -> None:
    page.evaluate(STILL, quiet)
def account(context: Any) -> None:
    now = int(time.time() * 1000)
    user = {
        "id": "stand-in", "email": "someone.with.a.longer.address@example.com", "name": "Someone", "bio": None,
        "status": None, "accent": None, "avatar": None, "hidden": False, "nicks": {},
    }
    here = {"id": "a", "name": "Chrome on Windows", "createdAt": now, "lastUsedAt": now, "current": True}
    answers: dict[str, Any] = {
        "me": {"user": user},
        "spaces": {"spaces": [], "deleted": []},
        "usage": {"used": 3_400_000, "limit": 1_000_000_000},
        "sessions": {"sessions": [here, {**here, "id": "b", "name": "Orden on an Android phone", "current": False}]},
        "settings": {"settings": {}, "key": {"set": False, "tail": None}},
        "trash": {"spaces": [], "notes": []},
        "shared": {"shared": []},
    }
    def answer(route: Any) -> None:
        name = re.sub(r"^https?://[^/]+/v1/", "", route.request.url).split("?")[0]
        body = answers.get(name, {"error": "not in a drive"})
        route.fulfill(status=200 if name in answers else 503, content_type="application/json", body=json.dumps(body))
    context.route(re.compile(r"^https?://([^/]+\.)?orden\.so/v1/"), answer)
    context.add_init_script(SESSION)
def furnished(drive: Drive, page: Any, signed_in: bool) -> str:
    if signed_in:
        account(page.context)
    drive.open(page)
    drive.preload(page)
    drive.wait_for(page, "window.ordenApp.themeStore && window.ordenApp.ai", "every part of the app")
    if signed_in:
        drive.wait_for(page, "window.ordenApp.account.signedIn", "the account")
    page.evaluate(kit.PROVIDER, "http://nobody.localhost:9")
    drive.seed(page, *NOTES)
    drive.open_note(page, "Plan")
    return page.evaluate("() => window.ordenApp.workspace.active.path")  # type: ignore[no-any-return]
def command(page: Any, words: str) -> None:
    page.keyboard.press("Control+Shift+P")
    page.locator(f"{PALETTE} input").fill(words)
    page.locator(f"{PALETTE} [role=option]", has_text=words).first.click()
    page.wait_for_selector(PALETTE, state="detached")
def shut(page: Any, selector: str) -> None:
    page.keyboard.press("Escape")
    page.wait_for_selector(selector, state="detached", timeout=8000)
def sides(page: Any, *panels: str) -> None:
    page.evaluate(
        """(panels) => {
          const ws = window.ordenApp.workspace
          for (const side of ['left', 'right']) if (ws.openOn(side)) ws.toggleSidebar(side)
          for (const one of panels) ws.showPanel(one)
        }""",
        list(panels),
    )
def walk(page: Any, path: str, phone: bool, layers: tuple[tuple[str, str, str], ...] = LAYERS) -> Iterator[tuple[str, str | None]]:
    sides(page)
    yield "the window", None
    for panel in ("tree", "outline", "search", "tasks", "links", "ask"):
        sides(page, panel)
        yield f"panel {panel}", None
    if not phone:
        sides(page, "tree", "outline")
        yield "both sidebars", None
    sides(page, "tree")
    for name, selector in MENUS[: 1 if phone else 2]:
        page.locator(selector).first.click(button="right")
        page.wait_for_selector("[role=menu]")
        yield name, "[role=menu]"
        shut(page, "[role=menu]")
    sides(page)
    page.keyboard.press("Control+Shift+P")
    page.wait_for_selector(PALETTE)
    yield "palette", PALETTE
    page.locator(f"{PALETTE} input").fill("theme")
    yield "palette with words", PALETTE
    shut(page, PALETTE)
    for name, opened, selector in layers:
        if "=>" in opened:
            page.evaluate(opened, path)
        else:
            command(page, opened)
        page.wait_for_selector(selector)
        yield name, selector
        if name == "export":
            page.locator(f"{selector} [data-format=html]").click()
            yield "export with an option", selector
        shut(page, selector)
    page.evaluate("() => window.__held?.stop()")
    window = "[data-pushed=you]" if phone else SETTINGS
    page.evaluate("() => window.ordenApp.settings.show()")
    page.wait_for_selector(window)
    yield "settings", window
    for pane in PANES:
        page.evaluate("(pane) => window.ordenApp.settings.show(pane)", pane)
        page.wait_for_selector(f"{SETTINGS} .body")
        yield f"settings {pane}", window
        if pane == "appearance":
            page.locator(f"{SETTINGS} .orden-chip", has_text="Browse").click()
            page.wait_for_selector(THEMES)
            yield "theme store", THEMES
            shut(page, THEMES)
    page.evaluate("() => (window.ordenApp.settings.open = false)")
    page.wait_for_selector(window, state="detached")
    page.evaluate("() => window.ordenApp.workspace.newTab()")
    yield "new tab", None
    page.evaluate("(path) => window.ordenApp.workspace.openEntry(path, { activate: true })", path)
    page.evaluate(NOTICES)
    page.wait_for_selector("[data-notices] .reload button")
    page.wait_for_selector("[data-notices] .toast button")
    page.wait_for_selector("[data-notices] .notice")
    yield "three notices", None
