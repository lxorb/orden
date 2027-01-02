from __future__ import annotations
import json
import os
import pathlib
import sys
from collections.abc import Callable, Iterable, Iterator
from typing import Any

import ai_kit
from playwright.sync_api import Error
import canvas_kit as ck
import kit
import look_kit
from chat_kit import Team
from harness import AFTERNOON, Drive
from tree_kit import menu

APP = pathlib.Path(__file__).resolve().parents[2]

ASKED = [one for one in sys.argv[1:] if not one.startswith("-")]
BUDGET = 3000
DRIVE = Drive("-".join(["ui-walk", *ASKED]) + ".py")
Surfaces = Iterator[tuple[str, str | None]]
LOOKS = [(size, scheme) for size in ("desktop", "phone") for scheme in ("light", "dark")]
OPTIONS = {"desktop": kit.DESK, "phone": kit.PHONE}
GATES = """
try {
  localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-time', 'experimental-pass', 'experimental-files']))
} catch {}
"""
WORDS = """# Field notes

We meet at noon on **Friday**, at the [old station](https://example.com), and take `the last train` home.

- [ ] Book the room
- [x] Write to everybody
    - a deeper line

> [!note] Remember
> Bring the maps and the lamps.

| Bird | Seen | Place |
| --- | --- | --- |
| Heron | 3 | The shallows |
| Kestrel | 1 | Above the field |

$$
E = mc^2
$$

```js
const heron = 'still'
```

## Way there

See [[Reading list]] and #birds.[^1]

[^1]: Ask at the station.
"""
LIB = r"""
(() => {
  const PRESSED = 'button, a[href], select, summary, input[type="checkbox"], input[type="radio"], [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="tab"], [role="switch"], [role="radio"], [role="checkbox"], [role="combobox"]:not(input), .orden-setting.pressable'
  const TYPED = 'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"])'
  const TICK = 'input[type="checkbox"], input[type="radio"]'
  const PAPER = '#write, .cm-editor, .orden-write, .orden-rendered, iframe, [inert], [aria-hidden="true"], .orden-scrim'
  const SAID = ['color', 'backgroundColor', 'backgroundImage', 'opacity', 'transform', 'scale', 'translate', 'filter', 'boxShadow', 'outlineStyle', 'outlineColor', 'outlineWidth', 'borderTopColor', 'borderBottomColor', 'borderTopWidth', 'textDecorationLine', 'textDecorationColor', 'textDecorationThickness', 'visibility', 'fill', 'stroke', 'strokeWidth', 'width', 'height', 'fontWeight']
  const vw = () => document.documentElement.clientWidth
  const box = (el) => el.getBoundingClientRect()
  const css = (el, part) => getComputedStyle(el, part)
  const seen = (el) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const r = box(el)
    if (r.width < 1 || r.height < 1 || r.right <= 0 || r.bottom <= 0 || r.left >= vw() || r.top >= innerHeight) return false
    for (let a = el.parentElement; a; a = a.parentElement) {
      const s = css(a)
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
      const q = box(a)
      if (r.right <= q.left + 1 || r.left >= q.right - 1 || r.bottom <= q.top + 1 || r.top >= q.bottom - 1) return false
    }
    return true
  }
  const made = (el) => {
    for (let a = el; a; a = a.parentElement) for (const one of a.classList) if (one.startsWith('svelte-')) return one
    return ''
  }
  const spelled = (el) => el.tagName.toLowerCase() + (el.getAttribute('role') ? `[${el.getAttribute('role')}]` : '')
    + [...el.classList].filter((one) => !one.startsWith('svelte-') && !/^(on|is-on|active|open)$/.test(one)).slice(0, 4).map((one) => `.${one}`).join('')
  const worded = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40)
  const told = (kind, el, detail) => {
    const r = box(el)
    return { kind, by: made(el), what: spelled(el), words: worded(el), detail, at: [r.left, r.top, r.width, r.height].map(Math.round) }
  }
  const drawn = (el) => {
    const parts = [...new Set([el, ...el.children, ...[...el.querySelectorAll('*')].slice(0, 40)])]
    return JSON.stringify(parts.map((one) => ['', '::before', '::after'].map((part) => {
      const s = css(one, part || undefined)
      return part && s.content === 'none' ? 0 : SAID.map((name) => s[name])
    })))
  }
  const roots = (scope) => scope ? [...document.querySelectorAll(scope)].filter((one) => one.checkVisibility()) : [document.body]
  const within = (scope, what) => [...new Set(roots(scope).flatMap((root) => [...root.querySelectorAll(what)]))]
  const still = 'aria-disabled'
  const chosen = (el) => el.matches('[aria-current]:not([aria-current="false"]), [aria-selected="true"], [role="radio"][aria-checked="true"], .on, .is-on, .is-lit, .active, [data-opened]')
  const framed = (el) => css(el).borderTopWidth !== '0px' || css(el).backgroundColor !== 'rgba(0, 0, 0, 0)'
  let kept = []
  const pick = (scope) => {
    const met = new Map()
    for (const el of [...within(scope, PRESSED), ...within(scope, 'label:has(:is([type="checkbox"], [type="radio"]):enabled)').filter(framed)]) {
      if (el.closest(PAPER) || el.disabled || el.getAttribute(still) === 'true' || el.closest('fieldset:disabled') || chosen(el) || !seen(el)) continue
      if (el.parentElement?.closest(PRESSED)) continue
      const name = `${made(el)} ${spelled(el)}`
      const many = met.get(name) ?? []
      if (many.length < 2) met.set(name, [...many, el])
    }
    kept = [...met.values()].flat()
    return kept.length
  }
  const reach = (el) => {
    const r = box(el)
    const x = (Math.max(r.left, 0) + Math.min(r.right, vw())) / 2
    const y = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2
    const mine = (x, y) => {
      const hit = document.elementFromPoint(x, y)
      return !!hit && (el.contains(hit) || !!el.closest('label')?.contains(hit) || hit.tagName === 'LABEL' && hit.contains(el))
    }
    if (!mine(x, y)) return null
    const far = (dx, dy) => {
      let at = 0
      while (at < 48 && mine(x + dx * (at + 1), y + dy * (at + 1))) at++
      return at
    }
    return [far(-1, 0) + far(1, 0) + 1, far(0, -1) + far(0, 1) + 1]
  }
  const ink = (el) => {
    const svg = el.matches('svg') ? el : null
    if (svg) return box(svg)
    const range = document.createRange()
    range.selectNodeContents(el)
    const lines = [...range.getClientRects()].filter((one) => one.width > 0 && one.height > 0)
    return lines.length ? range.getBoundingClientRect() : box(el)
  }
  const middle = (r) => r.top + r.height / 2
  const flows = (el) => ['static', 'relative'].includes(css(el).position) && css(el).transform === 'none' && css(el).display !== 'contents'
  const look = (scope, phone) => {
    const out = []
    const all = within(scope, '*').filter((el) => !el.closest(PAPER) && !(el instanceof SVGElement && el.tagName !== 'svg') && seen(el))
    for (const el of all) {
      const s = css(el)
      const r = box(el)
      if (/auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1 && !el.matches('pre, code, .katex-display, [data-region="tabs"], input, textarea') && s.scrollbarWidth !== 'none')
        out.push(told('scrolls sideways', el, `${el.scrollWidth} px in ${el.clientWidth} px`))
      if (/auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight && el.scrollHeight - el.clientHeight <= 4)
        out.push(told('scrolls by nothing', el, `${el.scrollHeight - el.clientHeight} px`))
      const [mark, on] = [el.querySelector(':scope > .orden-segmented-thumb'), el.querySelector(':scope > button.on')]
      if (mark && on) {
        const [m, b] = [box(mark), box(on)]
        const off = Math.max(Math.abs(m.left - b.left), Math.abs(m.right - b.right))
        if (off > 1.5) out.push(told('mark beside the chosen one', on, `${off.toFixed(1)} px`))
      }
      if (s.textOverflow === 'ellipsis' && s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim()) {
        const row = el.parentElement
        const p = box(row)
        const ps = css(row)
        if (ps.display.includes('flex') && !ps.flexDirection.startsWith('column')) {
          const right = Math.max(...[...row.children].filter((one) => one.checkVisibility()).map((one) => box(one).right))
          const gaps = [...row.children].filter((one) => flows(one) && seen(one)).map(box).sort((a, b) => a.left - b.left)
          const widest = Math.max(p.right - parseFloat(ps.paddingRight) - right, ...gaps.slice(1).map((one, at) => one.left - gaps[at].right - (parseFloat(ps.columnGap) || 0)))
          if (widest >= 16) out.push(told('cut beside free room', el, `${Math.round(widest)} px free, ${el.scrollWidth - el.clientWidth} px missing`))
        }
      }
      if (s.display.includes('flex') && !s.flexDirection.startsWith('column') && s.flexWrap === 'nowrap' && s.alignItems !== 'baseline') {
        const kids = [...el.children].filter((one) => flows(one) && seen(one) && box(one).height > 6)
        const mids = kids.map((one) => [one, middle(box(one))])
        for (let at = 1; at < mids.length; at++) {
          const off = mids[at][1] - mids[at - 1][1]
          if (Math.abs(off) > 0.9 && Math.abs(off) <= 3.1) {
            out.push(told('off the centre line', mids[at][0], `${off.toFixed(1)} px from ${spelled(mids[at - 1][0])}`))
            break
          }
        }
        const at = s.alignItems === 'center' ? -1 : kids.findIndex((one) => one.matches(TICK) || one.matches('label') && !one.textContent.trim() && one.querySelector(TICK))
        const words = kids[at + 1]
        if (at >= 0 && words?.textContent.trim()) {
          const tick = kids[at].matches(TICK) ? kids[at] : kids[at].querySelector(TICK)
          const range = document.createRange()
          const texts = document.createTreeWalker(words, NodeFilter.SHOW_TEXT, (one) => (one.data.trim() ? 1 : 3))
          range.selectNodeContents(texts.nextNode())
          const off = middle(box(tick)) - middle(range.getClientRects()[0])
          if (Math.abs(off) > 0.9) out.push(told('tick off the first line', words, `${off.toFixed(1)} px`))
        }
        const keys = kids.filter((one) => one.matches('button, .orden-chip, .orden-button, .orden-field, .orden-glyph, select'))
        for (let at = 1; at < keys.length; at++) {
          const off = box(keys[at]).height - box(keys[at - 1]).height
          if (Math.abs(off) > 0.9 && Math.abs(off) <= 6) {
            out.push(told('not as tall as its neighbour', keys[at], `${box(keys[at]).height.toFixed(1)} beside ${box(keys[at - 1]).height.toFixed(1)} px, ${spelled(keys[at - 1])}`))
            break
          }
        }
      }
      if (el.children.length > 2 && (s.display === 'block' || s.flexDirection.startsWith('column') && s.display.includes('flex'))) {
        const kids = [...el.children].filter((one) => flows(one) && seen(one) && css(one).display !== 'inline' && css(one).marginLeft !== 'auto')
        const lefts = kids.map((one) => box(one).left)
        const usual = lefts.toSorted((a, b) => a - b)[Math.floor(lefts.length / 2)]
        const odd = kids.find((one, at) => Math.abs(lefts[at] - usual) > 0.9 && Math.abs(lefts[at] - usual) <= 3.1)
        if (odd && s.textAlign !== 'center' && s.alignItems !== 'center') out.push(told('off the left edge', odd, `${(box(odd).left - usual).toFixed(1)} px`))
      }
      if (el.matches('button, [role="button"]') && el.children.length === 1 && el.firstElementChild.matches('svg') && !el.textContent.trim()) {
        const g = box(el.firstElementChild)
        const [dx, dy] = [g.left + g.width / 2 - r.left - r.width / 2, middle(g) - middle(r)]
        if (Math.max(Math.abs(dx), Math.abs(dy)) > 0.75) out.push(told('icon off the middle', el, `${dx.toFixed(1)}, ${dy.toFixed(1)} px`))
      }
    }
    for (const el of within(scope, PRESSED)) {
      if (el.closest(PAPER) || el.disabled || !seen(el) || el.parentElement?.closest(PRESSED)) continue
      const inner = el.matches('button, a[href]') && [...el.querySelectorAll('a[href], button, input, [tabindex]')].find((one) => one.tabIndex >= 0 && !one.closest('[inert]') && seen(one))
      if (inner) out.push(told('a control in a control', el, inner.tagName.toLowerCase()))
      const size = reach(el)
      const least = phone ? 48 : 20
      const r = box(el)
      if (el.matches('.orden-dot') && Math.abs(r.width - r.height) > 0.75) out.push(told('not round', el, `${r.width.toFixed(1)} x ${r.height.toFixed(1)} px`))
      const cut = r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > vw()
      if (size && !cut && Math.min(...size) < least) {
        let clip = false
        for (let a = el.parentElement; a; a = a.parentElement) {
          const q = box(a)
          if (css(a).overflowY !== 'visible' && (q.top > r.top + 1 || q.bottom < r.bottom - 1) || css(a).overflowX !== 'visible' && (q.left > r.left + 1 || q.right < r.right - 1)) clip = true
        }
        if (!clip) out.push(told('hard to hit', el, `${size.join(' x ')} px`))
      }
    }
    for (const el of within(scope, 'button, [role="button"], a[href], input:not([type="hidden"]), select, textarea')) {
      if (el.closest(PAPER) || !seen(el)) continue
      const label = el.labels?.length || el.getAttribute('aria-labelledby') || el.getAttribute('aria-describedby')
      if (!worded(el) && !label && !el.querySelector('img[alt]')) out.push(told('has no name', el, ''))
    }
    return out
  }
  const dab = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const paints = new Map()
  const paint = (said) => {
    if (!paints.has(said)) {
      dab.clearRect(0, 0, 1, 1)
      dab.fillStyle = said
      dab.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = dab.getImageData(0, 0, 1, 1).data
      paints.set(said, [r, g, b, a / 255])
    }
    return paints.get(said)
  }
  const laid = ([r, g, b, a], [r0, g0, b0]) => [r * a + r0 * (1 - a), g * a + g0 * (1 - a), b * a + b0 * (1 - a), 1]
  const lit = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((one) => one / 255).map((one) => (one <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4))
    return 0.2126 * x + 0.7152 * y + 0.0722 * z
  }
  const WASH = /^linear-gradient\(((?:color|rgba?)\([^()]*\)|#\w+), \1\)$/
  const read = (el) => {
    const layers = []
    if (!(el instanceof HTMLElement)) return null
    let thin = 1
    for (let a = el; a; a = a.parentElement) {
      const s = css(a)
      thin *= Number(s.opacity)
      const wash = WASH.exec(s.backgroundImage)?.[1]
      if (s.filter !== 'none' || s.backgroundImage !== 'none' && !wash) return null
      if (wash) layers.push(paint(wash))
      layers.push(paint(s.backgroundColor))
      if (layers.at(-1)[3] === 1) break
    }
    const ground = layers.reduceRight((under, one) => laid(one, under), [255, 255, 255, 1])
    const ink = paint(css(el).color)
    if (ink[3] * thin < 0.05) return null
    const [low, high] = [lit(laid([ink[0], ink[1], ink[2], ink[3] * thin], ground)), lit(ground)].toSorted((a, b) => a - b)
    return (high + 0.05) / (low + 0.05)
  }
  const LINK = 'a[href], .is-link, .orden-link, .tag[title], .footnote-ref'
  const hands = (scope) => {
    const root = document.documentElement
    const was = root.dataset.pointer
    delete root.dataset.pointer
    const held = (el) => !!el && css(el).cursor === 'pointer'
    const out = within(scope, '*').filter((el) => !el.closest(LINK) && held(el) && !held(el.parentElement)).map((el) => told('a hand though the setting is off', el, ''))
    root.dataset.pointer = 'hand'
    for (const el of within(scope, PRESSED)) {
      if (el.disabled || el.getAttribute(still) === 'true' || el.closest('fieldset:disabled, [inert]') || !seen(el)) continue
      if (css(el).cursor !== 'pointer') out.push(told('no hand though the setting is on', el, css(el).cursor))
    }
    if (was === undefined) delete root.dataset.pointer
    return out
  }
  const speaks = (el) => [...el.childNodes].some((one) => one.nodeType === 3 && one.data.trim()) && seen(el)
  window.__walk = {
    look,
    hands,
    underlined: () => kept.map((one) => !one.closest(LINK) && css(one).textDecorationLine.includes('underline')),
    faint: () => kept.map((one) => {
      if (!one.isConnected || one.disabled || one.matches('[aria-disabled="true"]') || one.closest(PAPER) || one.closest('.orden-shade')) return null
      const found = [one, ...one.querySelectorAll('*')].filter(speaks).map(read).filter((of) => of !== null)
      return found.length ? Math.min(...found) : null
    }),
    pick,
    one: (at) => kept[at],
    told: (kind, at, detail) => told(kind, kept[at], detail),
    drawn: () => kept.map((one) => (one.isConnected ? drawn(one) : '')),
    around: () => kept.map((one) => {
      const out = [drawn(one)]
      for (let a = one.parentElement, n = 0; a && n < 3; a = a.parentElement, n++) {
        const s = css(a)
        out.push([s.outlineStyle, s.outlineColor, s.outlineWidth, s.boxShadow, s.borderTopColor, s.backgroundColor, s.backgroundImage].join())
      }
      return out.join()
    }),
    unfocused: () => {
      const at = document.activeElement
      if (kept.some((one) => one.contains(at))) at.blur()
      document.documentElement.removeAttribute('data-pointing')
    },
    gone: () => kept.map((one) => !one.isConnected),
    stops: () => kept.map((one) => one.isConnected && one.tabIndex >= 0 && !one.matches(TYPED)),
    point: (at) => {
      const r = box(kept[at])
      const spots = [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.2], [0.5, 0.8]].map(([x, y]) => [r.left + r.width * x, r.top + r.height * y])
      return spots.find(([x, y]) => kept[at].contains(document.elementFromPoint(x, y))) ?? null
    },
  }
  if (!document.querySelector('style[data-walk]')) {
    const calm = document.createElement('style')
    calm.dataset.walk = ''
    calm.textContent = ':root { --dur-instant: 0ms !important; --dur-fast: 0ms !important; --dur-base: 0ms !important; --dur-slow: 0ms !important } *, ::before, ::after { transition: none !important; animation-duration: 0s !important; animation-delay: 0s !important }'
    document.head.append(calm)
  }
})()
"""
def hashed(path: str) -> str:
    held = 5381
    for char in reversed(path):
        held = (((held << 5) - held) ^ ord(char)) & 0xFFFFFFFF
    digits = ""
    while held:
        held, rest = divmod(held, 36)
        digits = "0123456789abcdefghijklmnopqrstuvwxyz"[rest] + digits
    return f"svelte-{digits or '0'}"
FILES = {hashed(one.relative_to(APP).as_posix()): one.relative_to(APP / "src").as_posix() for one in (APP / "src").rglob("*.svelte")}
FOUND: dict[tuple[str, str, str], dict[str, Any]] = {}
def keep(where: str, found: dict[str, Any]) -> None:
    file = FILES.get(found["by"], found["by"])
    held = FOUND.setdefault((found["kind"], file, found["what"]), {**found, "file": file, "where": []})
    held["where"].append(where)
def force(wire: Any, node: int, *states: str) -> bool:
    try:
        wire.send("CSS.forcePseudoState", {"nodeId": node, "forcedPseudoClasses": list(states)})
    except Error:
        return False
    return True
def forced(page: Any, those: Iterable[int], *states: str) -> Callable[[], None]:
    wire = ck.wire(page)
    wire.send("DOM.enable")
    wire.send("CSS.enable")
    wire.send("DOM.getDocument", {"depth": 0})
    nodes = []
    for at in those:
        one = wire.send("Runtime.evaluate", {"expression": f"window.__walk.one({at})"})["result"].get("objectId")
        node = wire.send("DOM.requestNode", {"objectId": one})["nodeId"] if one else 0
        if node and force(wire, node, *states):
            nodes.append(node)
    def off() -> None:
        for node in nodes:
            force(wire, node)
    return off
def faint(page: Any, where: str, state: str) -> None:
    for at, ratio in enumerate(page.evaluate("() => window.__walk.faint()")):
        if ratio is not None and ratio < 4.5:
            keep(where, page.evaluate("([kind, at, detail]) => window.__walk.told(kind, at, detail)", [f"words too faint {state}", at, f"{ratio:.1f}"]))
OUT = (640, -9)
REST = [*OUT]


def hovered(page: Any, over: str, shows: str) -> None:
    r = page.locator(over).last.bounding_box()
    REST[:] = r["x"] + r["width"] / 2, r["y"] + r["height"] / 2
    page.mouse.move(REST[0] - 2, REST[1])
    page.mouse.move(*REST)
    page.locator(shows).first.wait_for()


def pressables(page: Any, where: str, scope: str | None, phone: bool) -> None:
    page.mouse.move(*REST)
    count = page.evaluate("(scope) => window.__walk.pick(scope)", scope)
    if not count:
        return

    def tell(kind: str, at: int) -> None:
        keep(where, page.evaluate("([kind, at]) => window.__walk.told(kind, at, '')", [kind, at]))

    around = page.evaluate("() => window.__walk.around()")
    faint(page, where, "at rest")
    drawn = [page.evaluate("() => window.__walk.drawn()")]
    for state, asked in (("pressed", ("active", "hover")),) if phone else (("hovered", ("hover",)), ("pressed", ("active", "hover"))):
        off = forced(page, range(count), *asked)
        drawn.append(page.evaluate("() => window.__walk.drawn()"))
        faint(page, where, state)
        for at, lined in enumerate(page.evaluate("() => window.__walk.underlined()")):
            if lined:
                tell("looks like a link when " + asked[0], at)
        off()
    for at in [at for at, (was, own) in enumerate(zip(*drawn[-2:])) if was == own]:
        seen = []
        for alone in (("hover",), ("active", "hover")):
            off = forced(page, [at], *alone)
            seen.append(page.evaluate("() => window.__walk.around()")[at])
            off()
        if seen[0] == seen[1]:
            tell("does not answer a press", at)
    if not phone:
        page.evaluate("() => window.__walk.unfocused()")
        calm = page.evaluate("() => window.__walk.around()")
        off = forced(page, range(count), "focus-visible", "focus")
        now = page.evaluate("() => window.__walk.around()")
        off()
        for at, stops in enumerate(page.evaluate("() => window.__walk.stops()")):
            if stops and calm[at] == now[at]:
                tell("focus cannot be seen", at)
    for at, gone in enumerate(page.evaluate("() => window.__walk.gone()")):
        if gone:
            tell("gone before it was looked at", at)
    if phone:
        return
    for at in [at for at, (was, own) in enumerate(zip(*drawn[:2])) if was == own]:
        spot = page.evaluate("(at) => window.__walk.point(at)", at)
        if not spot:
            continue
        page.mouse.move(*spot)
        DRIVE.settled(page)
        real = page.evaluate("() => window.__walk.around()")[at]
        page.mouse.move(*REST)
        DRIVE.settled(page)
        if real == around[at]:
            tell("no hover", at)


def inspect(page: Any, size: str, scheme: str, surface: str, scope: str | None) -> None:
    look_kit.still(page)
    where = f"{size} {scheme} {surface}"
    DRIVE.shot(page, where.replace(" ", "-"))
    page.evaluate(LIB)
    for one in page.evaluate("([scope, phone]) => window.__walk.look(scope, phone)", [scope, size == "phone"]):
        keep(where, one)
    for one in [] if size == "phone" else page.evaluate("(scope) => window.__walk.hands(scope)", scope):
        keep(where, one)
    for words in page.evaluate(look_kit.CHECK, scope):
        keep(where, {"kind": "layout", "by": "", "what": words, "words": "", "detail": "", "at": []})
    pressables(page, where, scope, size == "phone")
    REST[:] = OUT
def shell(page: Any, phone: bool, path: str) -> Surfaces:
    yield from look_kit.walk(page, path, phone)
def note(page: Any, phone: bool, _path: str) -> Surfaces:
    DRIVE.seed(page, WORDS)
    DRIVE.open_note(page, "Field notes")
    yield "note", None
    if not phone:
        page.locator("[data-note-head] button.act", has_text="Share").click()
        yield "note share", '[role="dialog"]'
        page.keyboard.press("Escape")
        page.locator("[data-note-head] button[aria-haspopup=menu]").last.click()
        page.locator("[role=menu]").first.wait_for()
        yield "note menu", "[role=menu]"
        page.keyboard.press("Escape")
        page.locator(".cm-line", has_text="We meet at noon").first.dblclick(position={"x": 40, "y": 8})
        yield "words picked", None
        page.locator(".cm-line", has_text="We meet at noon").first.click()
        page.keyboard.press("Control+f")
        page.locator(".findbar input").first.wait_for()
        page.keyboard.type("the")
        yield "find in a note", None
        page.keyboard.press("Escape")
        page.locator(".cm-line", has_text="We meet at noon").first.click(button="right")
        page.locator("[role=menu]").first.wait_for()
        yield "editor menu", "[role=menu]"
        page.keyboard.press("Escape")
    DRIVE.reading(page)
    yield "note being read", None
    if not phone:
        look_kit.sides(page, "tree", "outline")
        menu(page, "Reading list.md", "Archive")
        page.locator(".archive-head").click()
        page.locator(".notes-head").wait_for()
        yield "archive and footnotes", None
def drawing(page: Any, phone: bool, kind: str) -> Surfaces:
    yield kind, None
    page.locator(".cluster:visible button.pen").first.click()
    page.locator(".cluster:visible button.pen").first.click()
    yield f"{kind} pen", None
    page.keyboard.press("Escape")
    for name in ("Colour", "Add"):
        opener = page.locator(f'.cluster:visible .bar button[aria-label="{name}"]')
        if opener.count():
            opener.first.click()
            yield f"{kind} {name.lower()}", None
            page.keyboard.press("Escape")
    ck.surface(page).focus()
    page.keyboard.press("v")
def canvas(page: Any, phone: bool, _path: str) -> Surfaces:
    ck.board(DRIVE, page, ck.card("a", "Herons stand still", -260, -120), ck.card("b", "Kestrels hover", 60, -120), edges=[{"id": "e", "fromNode": "a", "toNode": "b"}])
    yield from drawing(page, phone, "canvas")
    box = ck.node(page, "a")
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.locator('.canvas:visible button[aria-label="Colour"]').first.wait_for()
    yield "canvas card picked", None
    page.locator('.canvas:visible button[aria-label="Colour"]').first.click()
    yield "canvas card colours", None
    page.keyboard.press("Escape")
def notebook(page: Any, phone: bool, _path: str) -> Surfaces:
    ck.notebook(DRIVE, page)
    yield from drawing(page, phone, "notebook")
def paper(page: Any, phone: bool, _path: str) -> Surfaces:
    ck.paper(DRIVE, page, kit.pdf([[f"Line {at}: the kestrel hangs above the field." for at in range(1, 30)], ["Second page"]]))
    yield "PDF", None
    ck.surface(page).focus()
    page.keyboard.press("Control+f")
    page.keyboard.type("kestrel")
    yield "PDF find", None
    page.keyboard.press("Escape")
def todos(page: Any, phone: bool, _path: str) -> Surfaces:
    look_kit.sides(page, "tasks")
    field = page.locator("[data-todos-panel] [data-todos-add]")
    field.wait_for()
    yield "todos panel empty", None
    for words in ("Call the dentist by tomorrow p1", "Buy milk #home", "Write a title so long that it has to be cut or wrapped somewhere in a narrow list of todos"):
        field.fill(words)
        field.press("Enter")
        DRIVE.wait_for(page, "document.querySelector('[data-todos-panel] [data-todos-add]').value === ''", "the todo added")
    yield "todos panel", None
    page.evaluate("async () => (await window.ordenApp.tasks()).openTodos()")
    page.locator("[data-todos-board]").first.wait_for()
    look_kit.sides(page)
    yield "todos", None
    page.locator("[data-todos-board] [data-todo] .body").first.click()
    page.locator("[data-todo-editor]").first.wait_for()
    yield "todo open", None
    page.locator("[data-todo-editor] [aria-label='Choose a date']").first.click()
    yield "todo calendar", ".picker"
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
def track(page: Any, phone: bool, _path: str) -> Surfaces:
    page.evaluate("async () => { window.ordenTime = await window.ordenApp.time() }")
    DRIVE.wait_for(page, "window.ordenTime.ready", "the time records")
    page.evaluate(
        """() => {
          const time = window.ordenTime
          const read = time.addActivity('Reading', 'blue', null, 'book').id
          const walk = time.addActivity('A walk with a long name by the river', 'green', null, 'footprints').id
          const day = new Date().setHours(0, 0, 0, 0)
          const add = (from, to, activity) => time.addSpan({ start: day + from * 3600000, end: day + to * 3600000, activity, source: 'manual' })
          add(8, 9.5, read)
          add(9.5, 10, walk)
          add(11, 12, read)
        }"""
    )
    page.evaluate("() => window.ordenApp.workspace.showRight('time')")
    page.locator("[data-time-panel]").first.wait_for()
    yield "time panel", None
    look_kit.sides(page)
    page.evaluate("() => window.ordenApp.workspace.openUnsaved('time', JSON.stringify({ view: 'day' }), 'Time tracker')")
    page.locator("[data-time-tab]").first.wait_for()
    yield "time day", None
    page.locator("[data-time-tab] [data-time-pick]").first.click()
    page.locator("[data-time-activities]").first.wait_for()
    yield "time activities", "[data-time-activities]"
    page.keyboard.press("Escape")
def ai(page: Any, phone: bool, _path: str) -> Surfaces:
    if phone:
        return
    model = kit.Model(DRIVE, "Herons **stand** still. ", "They wait for `fish`.\n\n- one\n- two\n")
    model.ready(page)
    look_kit.sides(page, "ask")
    page.locator(ai_kit.FIELD).wait_for()
    yield "AI empty", None
    ai_kit.ask(page, "What do herons do?", "They wait for")
    yield "AI chat", None
    page.locator(".ask .room .talk").first.hover()
    page.locator(".ask .picker .chip").first.click()
    yield "AI picker", ".ask .orden-layer"
    page.keyboard.press("Escape")
def terminal(page: Any, phone: bool, _path: str) -> Surfaces:
    page.evaluate("() => window.ordenApp.workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'front' }), 'Shell', null, true)")
    yield "terminal", None
def overview(page: Any, phone: bool, _path: str) -> Surfaces:
    if phone:
        return
    page.keyboard.press("Alt")
    page.keyboard.press("Alt")
    page.locator("[role=dialog][data-overview], [data-overview]").first.wait_for()
    yield "overview", "[role=dialog]"
    page.keyboard.press("Escape")
ROOMS: dict[str, Callable[[Any, bool, str], Surfaces]] = {
    "shell": shell, "note": note, "canvas": canvas, "notebook": notebook, "pdf": paper, "todos": todos,
    "time": track, "ai": ai, "terminal": terminal, "overview": overview,
}
def walked(page: Any, size: str, scheme: str, name: str, steps: Surfaces) -> None:
    try:
        for surface, scope in steps:
            inspect(page, size, scheme, surface, scope)
    except (SystemExit, Exception) as gave:
        DRIVE.wrong(f"{size} {scheme} {name}: the walk ended: {str(gave).splitlines()[0]}")
        DRIVE.shot(page, f"{size}-{scheme}-{name}-ended")
def alone(browser: Any) -> None:
    for name, room in ROOMS.items():
        if ASKED and name not in ASKED:
            continue
        for size, scheme in LOOKS:
            page = DRIVE.page(browser, **OPTIONS[size], color_scheme=scheme, reduced_motion="reduce", timezone_id=AFTERNOON)
            page.add_init_script(GATES)
            page.context.route("https://orden.so/**", lambda route: route.abort())
            path = look_kit.furnished(DRIVE, page, signed_in=True)
            walked(page, size, scheme, name, room(page, size == "phone", path))
            page.context.close()
def chats(page: Any, phone: bool) -> Surfaces:
    look_kit.sides(page, "chats")
    page.locator(".chats .entry", has_text="Talk").wait_for(timeout=60_000)
    yield "chats list", None
    page.locator(".chats .entry", has_text="Talk").click()
    page.locator(".chat-tab .main .message .name", has_text="Lucile").first.wait_for()
    yield "chat", None
    if not phone:
        hovered(page, ".chat-tab .main .message", "[role=toolbar].bar")
        yield "chat message", None
    page.locator(".chat-tab .main .composer .tool[aria-label='Add']").click()
    page.locator("[role=menu]").first.wait_for()
    yield "chat add menu", "[role=menu]"
    page.keyboard.press("Escape")
PASSWORD = "tulip ladder seven"
def passes(page: Any, phone: bool) -> Surfaces:
    page.keyboard.press("Control+Alt+v")
    pane = page.locator(".pass")
    pane.first.wait_for()
    DRIVE.wait_for(page, "/Set up Pass|Pass is locked/.test(document.querySelector('.pass')?.textContent ?? '')", "Pass asking for its password", 180)
    fresh = pane.get_by_text("Set up Pass").count() > 0
    if fresh:
        yield "pass set up", None
        for at in range(2):
            page.locator(".pass input[type=password]").nth(at).fill(PASSWORD)
        page.get_by_role("button", name="Continue", exact=True).click()
        page.locator(".pass .code").wait_for(timeout=180_000)
        yield "pass recovery key", None
        page.get_by_role("button", name="I saved it", exact=True).click()
    else:
        yield "pass locked", None
        page.locator(".pass input[type=password]").fill(PASSWORD)
        page.get_by_role("button", name="Unlock", exact=True).click()
    first = pane.get_by_role("button", name="New login", exact=True) if fresh else pane.get_by_text("Bank", exact=True).first
    first.wait_for(timeout=180_000)
    yield "pass", None
    first.click()
    if fresh:
        page.get_by_label("Title", exact=True).fill("Bank")
        yield "pass new login", None
        with page.expect_response(lambda one: one.request.method != "GET" and "/v2/pass" in one.url and one.ok, timeout=180_000):
            page.get_by_role("button", name="Create", exact=True).click()
    page.locator(".pass main h2", has_text="Bank").wait_for()
    yield "pass login", None
def online(browser: Any) -> None:
    wanted = [one for one in ("chats", "pass") if not ASKED or one in ASKED]
    if not wanted:
        return
    team = Team(DRIVE)
    DRIVE.chats = True
    team.start()
    chat = team.chat("Talk")
    team.says("Lucile", chat, "", poll={"question": "Where do we meet?", "answers": ["Library", "Mensa"], "several": False})
    for who, words in (("Emil", "Hello **team**, the draft is up"), ("Lucile", "Reading it tonight"), ("Lucile", "Then we talk about it on Monday"), ("Mia", "https://example.com and a longer message that has to wrap over more than one line in a narrow chat")):
        if who != "Mia":
            team.says(who, chat, words)
        else:
            team.says("Emil", chat, words)
    for size, scheme in LOOKS:
        for name, room in (("chats", chats), ("pass", passes)):
            if name not in wanted:
                continue
            page = DRIVE.page(browser, **OPTIONS[size], color_scheme=scheme, reduced_motion="reduce")
            page.add_init_script(GATES)
            page.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(team.tokens['Emil'])})")
            DRIVE.open(page, origin=team.worker.origin)
            DRIVE.wait_for(page, "window.ordenApp.account.signedIn", "the account")
            team.shows(page)
            walked(page, size, scheme, name, room(page, size == "phone"))
            page.context.close()
def report() -> None:
    rows = sorted(FOUND.values(), key=lambda one: (one["kind"], one["file"], one["what"]))
    (DRIVE.shots / "found.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    for one in rows:
        looks = sorted({" ".join(where.split()[:2]) for where in one["where"]})
        places = list(dict.fromkeys(" ".join(where.split()[2:]) for where in one["where"]))
        DRIVE.wrong(f"{one['kind']}: {one['file']} {one['what']} \"{one['words']}\" {one['detail']} [{', '.join(places[:3])}; {', '.join(looks)}]")
@DRIVE.part(bare=True)
def walk(browser: Any) -> None:
    if not ASKED or any(one in ROOMS for one in ASKED):
        alone(browser)
    online(browser)
    report()
if unknown := [one for one in ASKED if one not in {*ROOMS, "chats", "pass"}]:
    raise SystemExit(f"no such room: {unknown}; there are {', '.join([*ROOMS, 'chats', 'pass'])}")
os.environ.setdefault("ORDEN_USAGE", "off")
raise SystemExit(DRIVE.play("a walk through every room, light and dark, at a desk and on a phone, met nothing"))
