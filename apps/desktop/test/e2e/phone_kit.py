from __future__ import annotations
import contextlib
import json
import os
import re
import shlex
import shutil
import socket
import subprocess
import threading
import time
import urllib.request
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any
from xml.etree import ElementTree
import harness

PORT = 8799
ACTIVITY = "so.orden.Orden.MainActivity"
GRADLE = harness.APP / "src-tauri" / "gen" / "android" / "app" / "build.gradle.kts"
ROW = re.compile(r'"(\w+)" to Triple\("([^"]+)", "([^"]+)", "([^"]+)"\)')
SHOWN = re.compile(
    r"type=ime\s+frame=\[\d+,(\d+)\]\[\d+,(\d+)\](?:\s+visibleFrame=\S+)?\s+visible=true"
    r"|mType=ime\s+mFrame=\[\d+,(\d+)\]\[\d+,(\d+)\]\s+mVisible=true"
)
HEADS = """() => [...document.querySelectorAll('[data-phone-header], [data-chat-pane] header')]
  .filter((one) => one.getBoundingClientRect().height > 0 && !one.closest('[inert]'))
  .map((one) => [one, one.getBoundingClientRect()])
  .filter(([, box]) => box.top < -1 || box.bottom > innerHeight + 1)
  .map(([one, box]) => `${one.textContent.trim().replace(/\\s+/g, ' ').slice(0, 30)} stands from ${Math.round(box.top)} to ${Math.round(box.bottom)} on a screen ${innerHeight} tall`)"""
WHERE = """((selectors) => {
  const root = document.documentElement
  const box = (one) => {
    const found = document.querySelector(one)
    if (!found) return null
    const rect = found.getBoundingClientRect()
    return [Math.round(rect.top), Math.round(rect.bottom)]
  }
  return JSON.stringify({
    boxes: Object.fromEntries(selectors.map((one) => [one, box(one)])),
    keyboard: parseFloat(getComputedStyle(root).getPropertyValue('--keyboard')) || 0,
    inner: innerHeight,
    visual: Math.round(visualViewport.height),
    ratio: devicePixelRatio,
  })
})"""
SHAPES = {
    "tablet-upright": ("1200x1920", "255", "0"),
    "tablet-split": ("1200x1350", "255", "0"),
    "tablet-across": ("1200x1920", "255", "1"),
    "phone-across": ("810x1800", "315", "1"),
}
TABLET = {
    "tablet-upright": ("1200x1920", "255", "0"),
    "tablet-across": ("1200x1920", "255", "1"),
    "tablet-beside": ("960x1200", "255", "0"),
    "tablet-stacked": ("960x1200", "255", "1"),
}
SIDE_BUTTONS = """((side) => {
  const px = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0
  return JSON.stringify([...document.querySelectorAll(`[data-side-toggle="${side}"]`)].flatMap((one) => {
    const box = one.getBoundingClientRect()
    const across = box.left + box.width / 2
    const down = box.top + box.height / 2
    if (one.closest('[inert]') || one.classList.contains('orden-said')) return []
    if (!one.contains(document.elementFromPoint(across, down))) return []
    const edge = side === 'left' ? box.left - px('--inset-left') : innerWidth - px('--inset-right') - box.right
    return [{ across, down, small: Math.min(box.width, box.height), edge, top: box.top - px('--inset-top'),
      said: one.getAttribute('aria-label'), ratio: devicePixelRatio }]
  }))
})"""
OUT_OF_SIGHT = """((selector, edge) => {
  const one = document.querySelector(selector)
  if (!one) return `${selector} is not there`
  const box = one.getBoundingClientRect()
  const said = `${selector} stands from ${Math.round(box.top)} to ${Math.round(box.bottom)}`
  if (box.bottom > edge + 2) return `${said}, under the keyboard that starts at ${Math.round(edge)}`
  const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--inset-top')) || 0
  if (box.top < top - 1) return `${said}, over the top of the screen at ${Math.round(top)}`
  for (const down of [box.top + 4, box.bottom - 4]) {
    const hit = document.elementFromPoint(box.left + box.width / 2, down)
    if (!hit || !(one.contains(hit) || hit.contains(one) && hit.closest('label, .digits, form'))) return `${said}, and at ${Math.round(down)} something else is drawn`
  }
  return ''
})"""
FIELDS = """((edge) => {
  const all = [...document.querySelectorAll('input, textarea, [contenteditable=true]')].filter((one) =>
    !one.matches('[type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=hidden], :disabled, [readonly]') &&
    !one.closest('[inert]') && one.checkVisibility() && one.getBoundingClientRect().height > 0)
  const frames = () => new Promise((done) => setTimeout(done, 700))
  return (async () => {
    const found = []
    for (const one of all) {
      one.focus()
      await frames()
      if (document.activeElement !== one) continue
      const box = one.getBoundingClientRect()
      const name = one.getAttribute('aria-label') || one.placeholder || one.tagName.toLowerCase()
      const end = Math.min(box.bottom, box.top + 24)
      if (box.top < -1 || end > edge + 1) found.push(`${name} stands from ${Math.round(box.top)} to ${Math.round(box.bottom)}, and the keyboard starts at ${Math.round(edge)}`)
    }
    return JSON.stringify([all.length, found])
  })()
})"""
PROBE = """(() => {
  const TAPS = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=link],' +
    ' [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=checkbox],' +
    ' [role=radio], [role=switch], [role=treeitem], [onclick], [tabindex]:not([tabindex="-1"])'
  const style = (el) => getComputedStyle(el)
  const shownPart = (el, rect = el.getBoundingClientRect()) => {
    let [left, top, right, bottom] = [rect.left, rect.top, rect.right, rect.bottom]
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      const flow = style(up)
      if (flow.overflowX === 'visible' && flow.overflowY === 'visible') continue
      const box = up.getBoundingClientRect()
      left = Math.max(left, box.left)
      top = Math.max(top, box.top)
      right = Math.min(right, box.right)
      bottom = Math.min(bottom, box.bottom)
    }
    return { left, top, right, bottom }
  }
  const clippedAway = (el, rect) => {
    const part = shownPart(el, rect)
    return part.right <= part.left || part.bottom <= part.top
  }
  const seen = (el) => {
    const rect = el.getBoundingClientRect()
    const drawn = style(el)
    return rect.width > 0 && rect.height > 0 && drawn.visibility !== 'hidden' && rect.bottom > 0 &&
      rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth && !clippedAway(el, rect)
  }
  const onTop = (el, rect = el.getBoundingClientRect()) => {
    const x = Math.min(innerWidth - 1, Math.max(0, (rect.left + rect.right) / 2))
    const y = Math.min(innerHeight - 1, Math.max(0, (rect.top + rect.bottom) / 2))
    const hit = document.elementFromPoint(x, y)
    return !!hit && (el === hit || el.contains(hit) || hit.contains(el))
  }
  const named = (el) => {
    const kinds = typeof el.className === 'string'
      ? el.className.trim().split(/\\s+/).filter((one) => one && !one.startsWith('svelte-')) : []
    const kind = kinds.length ? '.' + kinds.slice(0, 2).join('.') : ''
    const words = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30)
    return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${kind} "${words}"`
  }
  const all = [...document.querySelectorAll('body *')].filter(seen)
  const small = all
    .filter((el) => el.matches(TAPS) && !el.matches(':disabled, [aria-disabled=true]') && onTop(el))
    .filter((el) => !(el.tagName === 'A' && style(el).display.startsWith('inline')))
    .map((el) => [el, el.getBoundingClientRect()])
    .filter(([, rect]) => rect.width < 47.5 || rect.height < 47.5)
    .map(([el, rect]) => `${named(el)} is ${Math.round(rect.width)} by ${Math.round(rect.height)}`)
  const taps = all
    .filter((el) => el.matches(TAPS) && !el.matches(':disabled, [aria-disabled=true]') && onTop(el))
    .map((el) => [el, shownPart(el)])
  const crowded = []
  for (let a = 0; a < taps.length; a++) {
    for (let b = a + 1; b < taps.length; b++) {
      const [one, first] = taps[a]
      const [other, second] = taps[b]
      if (one.contains(other) || other.contains(one)) continue
      const wide = Math.min(first.right, second.right) - Math.max(first.left, second.left)
      const tall = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top)
      if (wide > 1 && tall > 1) crowded.push(`${named(one)} over ${named(other)}`)
    }
  }
  const texts = all
    .filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim()))
    .map((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return [el, range.getBoundingClientRect()]
    })
    .filter(([el, rect]) => rect.width > 0 && rect.height > 0 && onTop(el, rect))
  const meant = (drawn) => drawn.textOverflow === 'ellipsis' || (drawn.webkitLineClamp || 'none') !== 'none'
  const rolls = (value) => value === 'auto' || value === 'scroll'
  const clipped = texts.filter(([el, rect]) => {
    if (meant(style(el))) return false
    for (let up = el; up && up !== document.documentElement; up = up.parentElement) {
      const drawn = style(up)
      if (up !== el && meant(drawn)) return false
      if (rolls(drawn.overflowX) || rolls(drawn.overflowY)) return false
      if (drawn.overflowX === 'visible' && drawn.overflowY === 'visible') continue
      const box = up.getBoundingClientRect()
      if (drawn.overflowX !== 'visible' && (rect.right > box.right + 1 || rect.left < box.left - 1)) return true
      if (drawn.overflowY !== 'visible' && (rect.bottom > box.bottom + 1 || rect.top < box.top - 1)) return true
    }
    return rect.right > innerWidth + 1 || rect.left < -1
  }).map(([el]) => named(el))
  const cut = all
    .filter((el) => el.matches(TAPS) && !el.matches(':disabled, [aria-disabled=true]'))
    .flatMap((el) => {
      let up = el.parentElement
      while (up && up !== document.body && !rolls(style(up).overflowX)) up = up.parentElement
      if (!up || up === document.body || up.scrollWidth <= up.clientWidth + 1) return []
      const rect = el.getBoundingClientRect()
      const part = shownPart(el, rect)
      if (!onTop(el, part)) return []
      const box = up.getBoundingClientRect()
      const hidden = up.scrollWidth - up.clientWidth
      return hidden < rect.width && (rect.left < box.left - 1 || rect.right > box.right + 1)
        ? [`${named(el)} is cut to ${Math.round(part.right - part.left)} of ${Math.round(rect.width)} by a sideways scroller`]
        : []
    })
  const lines = (el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const shown = shownPart(el, { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity })
    return [...range.getClientRects()]
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => ({
        left: Math.max(rect.left, shown.left),
        top: Math.max(rect.top, shown.top),
        right: Math.min(rect.right, shown.right),
        bottom: Math.min(rect.bottom, shown.bottom),
      }))
      .filter((rect) => rect.right > rect.left && rect.bottom > rect.top)
  }
  const crossing = (one, other) =>
    lines(one).some((first) =>
      lines(other).some(
        (second) =>
          Math.min(first.right, second.right) - Math.max(first.left, second.left) > 2 &&
          Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 2,
      ),
    )
  const overlapping = []
  for (let a = 0; a < texts.length; a++) {
    for (let b = a + 1; b < texts.length; b++) {
      const [one, first] = texts[a]
      const [other, second] = texts[b]
      if (one.contains(other) || other.contains(one)) continue
      const wide = Math.min(first.right, second.right) - Math.max(first.left, second.left)
      const tall = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top)
      if (wide > 2 && tall > 2 && crossing(one, other)) overlapping.push(`${named(one)} over ${named(other)}`)
    }
  }
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
    .getContext('2d', { willReadFrequently: true })
  const laid = (colors, last, alpha) => {
    context.globalAlpha = 1
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 1, 1)
    for (const color of colors) {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
    }
    if (last) {
      context.globalAlpha = alpha
      context.fillStyle = last
      context.fillRect(0, 0, 1, 1)
    }
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }
  const light = (rgb) => {
    const [r, g, b] = rgb.map((one) => {
      const part = one / 255
      return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const faint = new Map()
  let unknown = 0
  for (const [el] of texts) {
    if (el.closest(':disabled, [aria-disabled=true]')) continue
    const grounds = []
    let alpha = 1
    let pictured = false
    for (let up = el; up; up = up.parentElement) {
      const drawn = style(up)
      if (drawn.backgroundImage !== 'none') pictured = true
      grounds.unshift(drawn.backgroundColor)
      alpha *= Number(drawn.opacity)
    }
    if (pictured) {
      unknown++
      continue
    }
    const drawn = style(el)
    const ground = light(laid(grounds))
    const ink = light(laid(grounds, drawn.color, alpha))
    const ratio = (Math.max(ground, ink) + 0.05) / (Math.min(ground, ink) + 0.05)
    const size = parseFloat(drawn.fontSize)
    const large = size >= 24 || (size >= 18.66 && Number(drawn.fontWeight) >= 700)
    const under = grounds.filter((one) => one !== 'rgba(0, 0, 0, 0)').at(-1)
    if (ratio < (large ? 3 : 4.5)) faint.set(`${drawn.color} on ${under}`, `${named(el)} at ${ratio.toFixed(2)}`)
  }
  return JSON.stringify({
    small,
    crowded,
    clipped,
    cut,
    overlapping,
    faint: [...faint.values()],
    unknown,
    wide: document.documentElement.scrollWidth > innerWidth + 1,
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    ratio: devicePixelRatio,
    inner: [innerWidth, innerHeight],
    text: (() => {
      const probe = document.body.appendChild(document.createElement('span'))
      probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;font:16px/1 sans-serif'
      probe.textContent = 'Orden'
      const tall = probe.getBoundingClientRect().height
      probe.remove()
      return tall
    })(),
  })
})()"""
CONTROLS = {
    "button",
    "link",
    "textbox",
    "searchbox",
    "checkbox",
    "radio",
    "switch",
    "tab",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "combobox",
    "slider",
    "spinbutton",
}
PAINTED = """(() => {
  const shell = performance.getEntriesByName('orden: shell painted')[0]
  const frame = performance.getEntriesByName('orden: first frame painted')[0]
  const at = (mark) => (mark ? performance.timeOrigin + mark.startTime : null)
  return frame ? JSON.stringify([at(shell), at(frame)]) : null
})()"""
HEARD = """(() => {
  if (window.__ordenDriveLinks) return Promise.resolve(window.__ordenDriveLinks.listening)
  const heard = (window.__ordenDriveLinks = { links: [], popped: [], listening: 'not yet' })
  addEventListener('popstate', (event) => heard.popped.push(JSON.stringify(event.state)))
  const tauri = window.__TAURI_INTERNALS__
  if (!tauri) return Promise.resolve((heard.listening = 'no Tauri on the page'))
  const handler = tauri.transformCallback((event) => heard.links.push(event.payload))
  return tauri.invoke('plugin:event|listen', { event: 'orden://open-url', target: { kind: 'Any' }, handler }).then(
    () => (heard.listening = 'listening'),
    (refused) => (heard.listening = `refused: ${refused}`),
  )
})()"""
TOLD = """JSON.stringify({ ...window.__ordenDriveLinks, seen: document.visibilityState, depth: history.length,
  state: history.state })"""
DARK = "matchMedia('(prefers-color-scheme: dark)').matches"
WORN = """JSON.stringify([document.documentElement.dataset.theme,
  document.documentElement.style.getPropertyValue('--accent').trim()])"""
def wearing(scheme: str, accent: str) -> str:
    return json.dumps([scheme, accent], separators=(",", ":"))
SEEN_SINCE = """(() => { window.__ordenSeenSince = 0
  if (!window.__ordenSeenHeard) { window.__ordenSeenHeard = true
    document.addEventListener('visibilitychange', () => window.__ordenSeenSince++) }
  return true })()"""
REFERENCE = "com.android.settings/.Settings"
FLINGS = 5
NIGHT = os.environ.get("ORDEN_PHONE_NIGHT") == "true"
OPENS = 50
WARM = 10
ROUNDS = 3
AWAY = 120
WATCHED = 60
WAKES = """(() => {
  if (window.__ordenWakes) return
  const wakes = (window.__ordenWakes = { from: Date.now(), asked: [], fired: [], real: {} })
  const site = () => (new Error().stack ?? '').split('\\n').slice(1)
    .filter((line) => !line.includes('<anonymous>'))
    .slice(0, 3).map((line) => line.trim().replace(/^at /, '').replace(/[?#][^:)\\s]*/g, '')).join(' < ')
  const at = () => Date.now() - wakes.from
  wakes.real.fetch = window.fetch
  window.fetch = function (input, init) {
    wakes.asked.push([at(), String(input instanceof Request ? input.url : input).replace(/[?#].*/, ''), site()])
    return wakes.real.fetch.call(this, input, init)
  }
  wakes.real.WebSocket = window.WebSocket
  window.WebSocket = new Proxy(wakes.real.WebSocket, {
    construct: (made, args) => (wakes.asked.push([at(), String(args[0]).replace(/[?#].*/, ''), site()]), Reflect.construct(made, args)),
  })
  for (const name of ['setTimeout', 'setInterval', 'requestAnimationFrame']) {
    const real = (wakes.real[name] = window[name])
    window[name] = function (run, ...rest) {
      if (typeof run !== 'function') return real.call(this, run, ...rest)
      const from = `${name} ${site()}`
      return real.call(this, function (...args) {
        if (!wakes.done) wakes.fired.push([at(), from])
        return run.apply(this, args)
      }, ...rest)
    }
  }
})()"""
WOKEN = """((from, to) => {
  const wakes = window.__ordenWakes
  if (!wakes) return null
  wakes.done = true
  Object.assign(window, wakes.real)
  delete window.__ordenWakes
  const inside = ([at]) => at >= from && at < to
  const fired = {}
  for (const [, where] of wakes.fired.filter(inside)) fired[where] = (fired[where] ?? 0) + 1
  return { asked: wakes.asked.filter(inside).map(([at, url, where]) => `${Math.round(at / 1000)} s ${url} from ${where}`), fired }
})"""
STARTS = 20
say = harness.say
def over(tops: list[float], bottoms: list[float]) -> list[float]:
    return [top / bottom for top, bottom in zip(tops, bottoms, strict=True)]
def ranked(values: list[float], percent: float) -> float:
    held = sorted(values)
    return held[min(len(held) - 1, max(0, -(-len(held) * percent // 100) - 1))] if held else float("nan")
VSYNC = 1e9 / 60
def frames(stats: str) -> list[tuple[float, bool]]:
    found = []
    names: list[str] = []
    for line in stats.splitlines():
        cells = [one for one in line.strip().split(",") if one]
        if cells[:1] == ["Flags"] and "IntendedVsync" in cells and "FrameCompleted" in cells:
            names = cells
        elif names and len(cells) >= len(names) and cells[0].isdigit():
            row = dict(zip(names, (int(one) for one in cells), strict=False))
            if row["Flags"] != 0 or row["FrameCompleted"] <= 0:
                continue
            due = row.get("FrameDeadline") or row["IntendedVsync"] + VSYNC
            lasted = (row["FrameCompleted"] - row["IntendedVsync"]) / 1e6
            found.append((lasted, row["FrameCompleted"] <= due))
        elif line.startswith("---PROFILEDATA---"):
            names = []
    return found
def refresh() -> float:
    found = re.search(r"fps=([\d.]+)", adb("shell", "dumpsys", "display", check=False))
    return float(found.group(1)) if found else 0.0
def fully_drawn(log: str, package: str) -> list[float]:
    found = []
    for line in log.splitlines():
        said = re.search(rf"Fully drawn {re.escape(package)}/\S+: \+(?:(\d+)m)?(?:(\d+)s)?(\d+)ms", line)
        if said:
            minutes, seconds, millis = (int(one or 0) for one in said.groups())
            found.append(float(minutes * 60000 + seconds * 1000 + millis))
    return found
def pss(said: str, pids: list[str]) -> float:
    by_process = said.split("Total PSS by process:", 1)[-1].split("Total PSS by OOM adjustment:", 1)[0]
    held = re.findall(r"^\s*([\d,]+)K: \S+ \(pid (\d+)", by_process, re.MULTILINE)
    return sum(int(size.replace(",", "")) for size, pid in held if pid in pids) / 1024
def ticks(stat: str) -> int | None:
    cells = stat.rsplit(")", 1)[-1].split()
    return int(cells[11]) + int(cells[12]) if len(cells) > 12 and cells[11].isdigit() and cells[12].isdigit() else None
def held_awake(power: str, package: str, uid: str) -> list[str]:
    found = []
    inside = False
    for line in power.splitlines():
        if line.startswith("Wake Locks:"):
            inside = True
        elif inside and not line.strip():
            inside = False
        elif inside and (package in line or (uid and re.search(rf"\buid={uid}\b", line))):
            found.append(line.strip())
    return found
def janky(stats: str) -> float | None:
    found = re.search(r"Janky frames: \d+ \(([\d.]+)%\)", stats)
    return float(found.group(1)) if found else None
def timed(said: str) -> float | None:
    found = re.search(r"TotalTime:\s*(\d+)", said)
    return float(found.group(1)) if found else None
def launched(said: str) -> float:
    took = timed(said)
    if took is None:
        raise SystemExit(f"am start did not say how long it took:\n{said}")
    return took
def runner() -> str:
    held = Path("/proc/cpuinfo").read_text(encoding="utf-8") if Path("/proc/cpuinfo").is_file() else ""
    model = re.search(r"^model name\s*:\s*(.+)$", held, re.MULTILINE)
    return f"{model.group(1).strip() if model else 'an unknown processor'}, {os.cpu_count()} processors"
def packages() -> dict[str, str]:
    return {app: package for app, package, _, _ in ROW.findall(GRADLE.read_text(encoding="utf-8"))}
def crashes(log: str, package: str) -> list[str]:
    lines = log.splitlines()
    ours = re.compile(rf"\b{re.escape(package)}(?![\w.])")
    found = []
    for at, line in enumerate(lines):
        if "FATAL EXCEPTION" in line:
            if any(f"Process: {package}," in one for one in lines[at : at + 4]):
                found.append(f"crash: {' / '.join(one.split(': ', 1)[-1].strip() for one in lines[at : at + 4])}")
        elif "Fatal signal" in line:
            if line.rstrip().endswith((f"({package})", f"({package[-15:]})", f"({package[:15]})")):
                found.append(f"signal: {line.split(': ', 1)[-1].strip()}")
        elif re.search(r"\bANR in ", line):
            if ours.search(line.split("ANR in ", 1)[1]):
                found.append(f"ANR: {line.split(': ', 1)[-1].strip()}")
        elif "panicked at" in line:
            found.append(f"panic: {line.split(': ', 1)[-1].strip()}")
    return found
def adb(*args: str, check: bool = True) -> str:
    done = subprocess.run(["adb", *args], capture_output=True, text=True, errors="replace", timeout=180, check=False)
    if check and done.returncode != 0:
        raise SystemExit(f"adb {' '.join(args)} failed:\n{done.stdout}\n{done.stderr}")
    return done.stdout
def screen() -> tuple[int, int]:
    across, down = adb("shell", "wm", "size").strip().split()[-1].split("x")
    return int(across), int(down)
def swipe(across: int, start: int, end: int) -> None:
    adb("shell", "input", "swipe", str(across), str(start), str(across), str(end), "120")
def keys_top() -> int | None:
    for found in SHOWN.finditer(adb("shell", "dumpsys", "window", check=False)):
        top, bottom = (int(one) for one in found.groups() if one is not None)
        if bottom > top:
            return top
    return None
def keys_come(patience: float) -> int | None:
    until = time.monotonic() + patience
    while time.monotonic() < until:
        top = keys_top()
        if top is not None:
            time.sleep(1.5)
            return keys_top() or top
        time.sleep(0.5)
    return None
def keys_gone(patience: float) -> bool:
    until = time.monotonic() + patience
    while time.monotonic() < until:
        if keys_top() is None:
            return True
        time.sleep(0.5)
    return False
FELT = "window.__driveFelt"
FEELS = (
    f"{FELT} = 'none'; for (const kind of ['pointerup', 'pointercancel'])"
    f" addEventListener(kind, () => ({FELT} = kind), {{ capture: true, once: true }})"
)
class Page:
    def __init__(self) -> None:
        self.socket: Any = None
        self.count = 0
    def connect(self) -> None:
        import websocket
        until = time.monotonic() + 120
        name = None
        while time.monotonic() < until and not name:
            found = re.search(r"webview_devtools_remote_\d+", adb("shell", "cat", "/proc/net/unix", check=False))
            name = found.group(0) if found else None
            if not name:
                time.sleep(1)
        if not name:
            raise SystemExit("the web view offers no devtools socket")
        adb("forward", "tcp:9222", f"localabstract:{name}")
        until = time.monotonic() + 60
        target = None
        while time.monotonic() < until and not target:
            try:
                pages = json.loads(harness.opened(urllib.request.Request("http://127.0.0.1:9222/json"), timeout=5))
            except OSError:
                pages = []
            for one in pages:
                if one.get("type") != "page" or "localhost" not in one.get("url", ""):
                    continue
                self.socket = websocket.create_connection(
                    one["webSocketDebuggerUrl"], timeout=60, suppress_origin=True
                )
                try:
                    seen = self.evaluate("document.visibilityState === 'visible'")
                except RuntimeError:
                    seen = False
                if seen:
                    target = one
                    break
                self.socket.close()
            if not target:
                time.sleep(1)
        if not target:
            raise SystemExit("the app's page is not among the web view's targets")
    def send(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        self.count += 1
        mine = self.count
        self.socket.send(json.dumps({"id": mine, "method": method, "params": params or {}}))
        while True:
            answer = json.loads(self.socket.recv())
            if answer.get("id") != mine:
                continue
            if "error" in answer:
                raise RuntimeError(json.dumps(answer["error"])[:600])
            return answer.get("result", {})
    def tree(self) -> list[dict[str, Any]]:
        self.send("Accessibility.enable")
        try:
            return list(self.send("Accessibility.getFullAXTree").get("nodes", []))
        finally:
            self.send("Accessibility.disable")
    def evaluate(self, expression: str) -> Any:
        result = self.send(
            "Runtime.evaluate", {"expression": expression, "awaitPromise": True, "returnByValue": True}
        )
        if "exceptionDetails" in result:
            raise RuntimeError(json.dumps(result["exceptionDetails"])[:600])
        return result.get("result", {}).get("value")
    def wait_for(self, expression: str, what: str, patience: float = 60) -> Any:
        until = time.monotonic() + patience
        last = None
        while time.monotonic() < until:
            try:
                last = self.evaluate(expression)
            except RuntimeError as error:
                last = f"threw {error}"
            else:
                if last:
                    return last
            time.sleep(0.5)
        raise SystemExit(f"gave up waiting for {what}; last: {last!r}")
    def where(self, selectors: list[str]) -> dict[str, Any]:
        return json.loads(self.evaluate(f"{WHERE}({json.dumps(selectors)})"))
    def calm(self, patience: float = 10) -> None:
        said = self.evaluate(
            f"new Promise((done) => {{ const until = performance.now() + {int(patience * 1000)}; let last = performance.now(), calm = 0;"
            " const step = (now) => { calm = now - last < 100 ? calm + 1 : 0; last = now;"
            " if (calm >= 3 || now > until) done(calm >= 3); else requestAnimationFrame(step) }; requestAnimationFrame(step) })"
        )
        if not said:
            say(f"the page drew no steady frames for {patience:.0f} s before a press")
    def press(self, selector: str) -> None:
        self.calm()
        said = self.evaluate(
            f"(() => {{ const found = document.querySelector({json.dumps(selector)}); if (!found) return null;"
            " const rect = found.getBoundingClientRect();"
            " return JSON.stringify([rect.left + rect.width / 2, rect.top + rect.height / 2, devicePixelRatio]) })()"
        )
        if not said:
            raise SystemExit(f"nothing to press at {selector}")
        across, down, ratio = json.loads(said)
        self.touch(int(across * ratio), int(down * ratio), selector)
    def tap(self, selector: str) -> None:
        self.calm()
        said = self.where([selector])
        box = said["boxes"][selector]
        if not box:
            raise SystemExit(f"nothing to tap at {selector}")
        self.touch(screen()[0] // 2, int((box[0] + box[1]) / 2 * said["ratio"]), selector)
    def touch(self, across: int, down: int, what: str) -> None:
        seen = ""
        for attempt in range(3):
            if attempt:
                say(f"{seen}; it is given again")
            self.evaluate(FEELS)
            adb("shell", "input", "tap", str(across), str(down))
            try:
                felt = self.wait_for(f"{FELT} === 'none' ? '' : String({FELT})", f"the page to feel a touch at {what}", 5)
            except SystemExit:
                seen = f"the page felt no touch at {what}"
                continue
            except OSError:
                return
            if felt != "pointercancel":
                return
            seen = f"the touch at {what} was cancelled before it lifted"
        raise SystemExit(f"{seen}, three times")
DOWNLOADS = "/storage/emulated/0/Download"
def on_top(part: str) -> bool:
    said = adb("shell", "dumpsys", "activity", "activities", check=False)
    top = re.findall(r"(?:topResumedActivity|mResumedActivity|ResumedActivity)[=:].*", said)
    return any(part in one for one in top)
def documents() -> bool:
    return on_top("documentsui")
def printing() -> bool:
    return on_top("printspooler")
def centre(node: dict[str, str]) -> tuple[str, str]:
    left, top, right, bottom = (int(one) for one in re.findall(r"\d+", node.get("bounds", "")))
    return str((left + right) // 2), str((top + bottom) // 2)
FIRST = ".setup, [data-sign-in]"
def alone(page: Page) -> None:
    page.wait_for(f"!!document.querySelector({json.dumps(FIRST)})", "the first screen")
    pressed = page.evaluate(
        f"(() => {{ const first = document.querySelector({json.dumps(FIRST)});"
        " const go = [...first.querySelectorAll('button')].find((one) =>"
        " one.innerText.trim() === 'Use without an account'); go?.click(); return !!go })()"
    )
    if not pressed:
        raise SystemExit("the first screen offers no way on without an account")
    page.wait_for(f"!document.querySelector({json.dumps(FIRST)})", "the first screen to leave")
def notified(package: str, title: str, action: str = "") -> bool:
    said = adb("shell", "dumpsys", "notification", "--noredact", check=False)
    records = said.split("NotificationRecord(")[1:]
    return any(
        f"pkg={package} " in one and f"android.title=String ({title})" in one and (not action or f'"{action}"' in one)
        for one in records
    )
def broadcast(package: str, receiver: str, action: str) -> bool:
    said = adb("shell", "am", "broadcast", "-n", f"{package}/so.orden.Orden.{receiver}", "-a", action, check=False)
    return "Broadcast completed" in said
def shade_press(words: str, shots: Path) -> bool:
    adb("shell", "cmd", "statusbar", "expand-notifications")
    time.sleep(3)
    drawn = adb("exec-out", "uiautomator", "dump", "/dev/tty", check=False)
    if "<node" not in drawn:
        said = adb("shell", "uiautomator", "dump", "/data/local/tmp/shade.xml", check=False)
        say(f"the phone would not describe the notification shade: {drawn[:160]!r} {said[:160]!r}")
        drawn = adb("shell", "cat", "/data/local/tmp/shade.xml", check=False)
    (shots / "shade.xml").write_text(drawn, encoding="utf-8")
    found = re.search(rf'text="{re.escape(words)}"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', drawn, re.IGNORECASE)
    if found:
        left, top, right, bottom = (int(one) for one in found.groups())
        adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))
        time.sleep(2)
    adb("shell", "cmd", "statusbar", "collapse")
    time.sleep(1)
    return found is not None
GEIST = """Promise.race([document.fonts.ready, new Promise((done) => setTimeout(done, 5000))]).then(() => {
  const face = getComputedStyle(document.body).fontFamily.split(',')[0].trim().replace(/["']/g, '')
  const states = [...document.fonts].filter((one) => one.family.replace(/["']/g, '') === 'Geist').map((one) => one.status)
  const drawn = states.includes('loaded') || states.includes('loading')
  return face === 'Geist' && drawn ? [] : [`the interface face is ${face}, Geist ${states.join(' ') || 'not added'}`]
})"""
GESTURE_STRIP = 32
EDGE_FLOOR = 8
IN_THE_STRIP = """((strip, floor) => {
  const told = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--inset-bottom')) || 0
  const taps = 'button, a[href], input:not([type=hidden]), textarea, select, [role=button], [role=menuitem], [role=option], [role=tab], [role=switch]'
  return [...document.querySelectorAll(taps)].flatMap((one) => {
    const box = one.getBoundingClientRect()
    if (!box.width || !box.height || box.bottom > innerHeight + 0.5) return []
    const barred = !!one.closest('[data-phone-bar]')
    const edge = innerHeight - Math.max(told, barred ? strip : floor)
    const middle = box.top + box.height / 2
    if (middle < edge) return []
    const x = Math.min(innerWidth - 1, Math.max(0, box.left + box.width / 2))
    const hit = document.elementFromPoint(x, middle)
    if (!hit || !(one === hit || one.contains(hit))) return []
    return [`${(one.getAttribute('aria-label') || one.textContent || one.tagName).trim().slice(0, 40)} centred ${Math.round(innerHeight - middle)}px from the bottom`]
  })
})"""
COUNTED = (
    "small target",
    "target in the gesture strip",
    "touch targets on each other",
    "clipped text",
    "overlapping text",
    "faint text",
    "unnamed control",
)
def broad(known: Mapping[str, str]) -> list[str]:
    return [words for words in known if words.startswith(COUNTED) and not re.search(r' at [^:]+: .*"', words)]
class Phone:
    def __init__(
        self,
        file: str,
        app: str,
        known: Mapping[str, str] | None = None,
        ready: str = "!!window.ordenApp && !!window.ordenApp.workspace",
    ) -> None:
        if broad(known or {}):
            raise SystemExit(f"a known fault names no control, so it forgives every one: {broad(known or {})}")
        self.app = app
        self.ready = ready
        self.package = packages()[app]
        self.drive = harness.Drive(file, served=False, known=known)
        self.shots = self.drive.shots
        self.say, self.wrong = self.drive.say, self.drive.wrong
        self.apk = Path(os.environ.get(f"ORDEN_{app.upper()}_APK", harness.ROOT / "out" / f"{app}.apk"))
        self.page = Page()
        self.gates: dict[str, float] = {}
        self.notes: dict[str, float] = {}
        self.logs: list[str] = []
        self.asked: Callable[[], int] = lambda: 0
        self.heard: Callable[[], list[str]] = lambda: []
        self.found: set[str] = set()
        self.looks: dict[str, Any] = {}
        self.rotation = "0"
    def count(self, kind: str, where: str, found: list[str]) -> None:
        for one in found:
            what = f"{kind} at {where}: {one}"
            if what not in self.found:
                self.found.add(what)
                self.wrong(what)
    def unnamed(self) -> list[str]:
        page = self.page
        found = []
        for node in page.tree():
            role = node.get("role", {}).get("value", "")
            if node.get("ignored") or role not in CONTROLS or node.get("name", {}).get("value", "").strip():
                continue
            what = role
            if "backendDOMNodeId" in node:
                try:
                    held = page.send("DOM.resolveNode", {"backendNodeId": node["backendDOMNodeId"]})["object"]
                    drawn = page.send(
                        "Runtime.callFunctionOn",
                        {
                            "objectId": held["objectId"],
                            "functionDeclaration": "function () { return this.outerHTML.slice(0, 120) }",
                            "returnByValue": True,
                        },
                    )
                    what = f"{role} {drawn.get('result', {}).get('value', '')}"
                except (RuntimeError, KeyError):
                    pass
            found.append(what)
        return found
    def look(self, name: str, shape: str = "") -> dict[str, Any]:
        said = json.loads(self.page.evaluate(PROBE))
        where = f"{name}{' ' + shape if shape else ''}{' dark' if said['dark'] else ''}"
        self.looks[where] = said
        wide = ["the page is wider than the screen"] if said["wide"] else []
        self.count("clipped text", where, [*said["clipped"], *said["cut"], *wide])
        self.count("overlapping text", where, said["overlapping"])
        self.count("header off the screen", where, self.page.evaluate(f"({HEADS})()"))
        self.count("target in the gesture strip", where, self.page.evaluate(f"{IN_THE_STRIP}({GESTURE_STRIP}, {EDGE_FLOOR})"))
        self.count("not in Geist", where, self.page.evaluate(GEIST))
        if not shape:
            self.count("small target", where, said["small"])
            self.count("touch targets on each other", where, said["crowded"])
            self.count("faint text", where, said["faint"])
            self.count("unnamed control", where, self.unnamed())
        return said
    def night(self, on: bool) -> None:
        adb("shell", "cmd", "uimode", "night", "yes" if on else "no")
        time.sleep(1)
        if not self.resumed():
            time.sleep(2)
            return
        until = time.monotonic() + 20
        while time.monotonic() < until:
            try:
                if self.page.evaluate(DARK) == on:
                    return
            except (RuntimeError, OSError, AttributeError):
                time.sleep(2)
                return
            time.sleep(0.5)
        say(f"the page still says dark is {not on} 20 s after the phone was set to {'night' if on else 'day'}")
    def resumed(self) -> bool:
        said = adb("shell", "dumpsys", "activity", "activities", check=False)
        top = re.findall(r"(?:topResumedActivity|mResumedActivity|ResumedActivity)[=:].*", said)
        return any(f"{self.package}/" in one for one in top)
    def back(self) -> None:
        adb("shell", "input", "keyevent", "4")
    def drawn(self, name: str) -> list[dict[str, str]]:
        for _ in range(4):
            said = adb("exec-out", "uiautomator", "dump", "/dev/tty", check=False)
            if "<node" in said:
                self.shots.mkdir(parents=True, exist_ok=True)
                (self.shots / f"{name}.xml").write_text(said, encoding="utf-8")
                root = ElementTree.fromstring(said[said.index("<") : said.rindex(">") + 1])
                return [dict(one.attrib) for one in root.iter("node")]
            time.sleep(2)
        self.say(f"{name}: the phone would not describe its screen")
        return []
    def picker(self, what: str) -> bool:
        until = time.monotonic() + 20
        while time.monotonic() < until:
            if documents():
                time.sleep(2)
                return True
            time.sleep(1)
        self.wrong(f"{what} opened no system file screen")
        return False
    def pressed_on_screen(self, name: str, match: Callable[[dict[str, str]], bool]) -> bool:
        for _ in range(2):
            found = next((one for one in self.drawn(name) if match(one)), None)
            if found is not None:
                adb("shell", "input", "tap", *centre(found))
                return True
            if keys_top() is not None:
                adb("shell", "input", "keyevent", "4")
                time.sleep(2)
        return False
    def saves_out(self, what: str, shot: str, named: Callable[[str], bool], holds: str, told: Callable[[], str] | None = None) -> str | None:
        if not self.picker(what):
            return None
        self.shot(shot)
        if not self.pressed_on_screen(shot, lambda one: one.get("text", "").lower() == "save" and one.get("enabled") == "true"):
            self.wrong(f"the screen to save {what} offers no Save")
            self.back()
            return None
        if told is not None:
            self.say(told())
        until = time.monotonic() + 30
        found: list[str] = []
        while time.monotonic() < until and not found:
            listed = adb("shell", "ls", DOWNLOADS, check=False).splitlines()
            found = [one.strip() for one in listed if named(one.strip())]
            if not found:
                time.sleep(1)
        self.say(f"{what}: saved in Download as {found}")
        if not found:
            self.wrong(f"{what} went through the save screen, and nothing of it is in Download")
            return None
        def read() -> str:
            return adb("shell", "head", "-c", "400", shlex.quote(f"{DOWNLOADS}/{found[0]}"), check=False)
        until = time.monotonic() + 30
        while time.monotonic() < until and holds not in read():
            time.sleep(1)
        if holds not in read():
            self.wrong(f"the saved {found[0]} does not hold {holds!r}: {read()[:120]!r}")
        return found[0]
    def print_screen(self, what: str, shot: str) -> list[dict[str, str]]:
        until = time.monotonic() + 30
        while time.monotonic() < until and not printing():
            time.sleep(1)
        if not printing():
            self.wrong(f"{what} opened no system print screen")
            return []
        until = time.monotonic() + 30
        drawn: list[dict[str, str]] = []
        while time.monotonic() < until:
            drawn = self.drawn(shot)
            if any(one.get("resource-id", "").endswith(":id/print_button") and one.get("enabled") == "true" for one in drawn):
                break
            time.sleep(2)
        self.shot(shot)
        return drawn
    def prints_out(self, what: str, shot: str, named: Callable[[str], bool], paper: str = "") -> str | None:
        drawn = self.print_screen(what, shot)
        if not drawn:
            return None
        if not any(one.get("text", "") == "Save as PDF" for one in drawn):
            self.pressed_on_screen(shot, lambda one: one.get("resource-id", "").endswith(":id/destination_spinner") or one.get("text", "") == "Select a printer")
            time.sleep(2)
            if not self.pressed_on_screen(f"{shot}-to", lambda one: one.get("text", "") == "Save as PDF"):
                self.wrong(f"the print screen for {what} does not offer Save as PDF")
                self.back()
                return None
            time.sleep(2)
            drawn = self.print_screen(what, f"{shot}-pdf")
        shown = next((one.get("text", "") for one in drawn if one.get("resource-id", "").endswith(":id/paper_size_summary")), "")
        self.say(f"{what}: the print screen opens on {shown or 'no paper'}")
        if paper and paper not in shown:
            self.wrong(f"the print screen for {what} opens on {shown or 'no paper'}, not the {paper} chosen")
        if not self.pressed_on_screen(shot, lambda one: one.get("resource-id", "").endswith(":id/print_button") and one.get("enabled") == "true"):
            self.wrong(f"the print screen for {what} offers no button to save the PDF")
            self.back()
            return None
        return self.saves_out(what, f"{shot}-save", named, "%PDF")
    def swipes_back(self, gone: str, what: str) -> None:
        page = self.page
        said = page.evaluate(
            "(() => { const head = [...document.querySelectorAll('[data-push-over] [data-phone-header]')].at(-1); if (!head) return null;"
            " const box = head.getBoundingClientRect();"
            " return JSON.stringify([innerWidth, box.top + box.height / 2, devicePixelRatio]) })()"
        )
        if not said:
            raise SystemExit(f"{what}: no pushed page to swipe")
        wide, down, ratio = json.loads(said)
        adb(
            "shell",
            "input",
            "swipe",
            str(int(wide * 0.3 * ratio)),
            str(int(down * ratio)),
            str(int(wide * 0.95 * ratio)),
            str(int(down * ratio)),
            "260",
        )
        page.wait_for(f"!document.querySelector({json.dumps(gone)})", what)
    def linked(self, link: str, shown: str, what: str) -> bool:
        listening = self.page.evaluate(HEARD)
        self.page.evaluate("window.__ordenDriveLinks.links.length = 0; window.__ordenDriveLinks.popped.length = 0")
        said = adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", shlex.quote(link), check=False)
        if "Error" in said or f"{self.package}/" not in said:
            self.wrong(f"Android handed {link} to no app of ours: {said.strip()[-300:]}")
            return False
        try:
            self.page.wait_for(shown, what)
        except SystemExit as gave:
            told = self.page.evaluate(TOLD)
            front = "in front" if self.resumed() else "not in front"
            self.wrong(f"{gave}; the app is {listening} for links and {front}, its page says {told}")
            return False
        say(f"{link} from outside the app opened {what}; the page heard {self.page.evaluate(TOLD)}")
        return True
    def steps_out(self, kept: Callable[[], Any]) -> None:
        pid = adb("shell", "pidof", self.package, check=False).strip()
        for press in range(1, 9):
            self.back()
            time.sleep(2)
            if not self.resumed():
                say(f"with nothing left to close, Back put the app in the background on press {press}")
                break
        else:
            self.wrong("Back never leaves the app")
            return
        if adb("shell", "pidof", self.package, check=False).strip() != pid:
            self.wrong("Back on the first screen ended the app instead of keeping it in the background")
        before = kept() if self.lives_hidden() else None
        adb("shell", "am", "start", "-W", "-n", f"{self.package}/{ACTIVITY}")
        time.sleep(3)
        if not self.resumed():
            self.wrong("the app did not come back to the front")
        if not self.lives():
            self.wrong("coming back after Back started the page again")
            self.page = Page()
            self.page.connect()
            self.page.wait_for(self.ready, "the app to come back", 120)
        elif before is not None and kept() != before:
            self.wrong(f"coming back after Back lost state: {before!r} became {kept()!r}")
    def again(self) -> None:
        adb("shell", "am", "start", "-W", "-n", f"{self.package}/{ACTIVITY}")
        time.sleep(5)
        self.page = Page()
        self.page.connect()
        self.page.wait_for(self.ready, "the app to come back", 120)
    def outlives_its_page(self) -> None:
        own = adb("shell", "pidof", self.package, check=False).split()
        drawing = self.drawing()
        if not own or not drawing:
            raise SystemExit("there was no app or no render process of its page to kill")
        adb("shell", "kill", "-9", *drawing)
        time.sleep(5)
        if adb("shell", "pidof", self.package, check=False).split() != own:
            raise SystemExit("the app ended when the render process of its page was killed")
        if not self.resumed():
            self.wrong("the app left the front when the render process of its page was killed")
        self.page = Page()
        self.page.connect()
        self.page.wait_for(self.ready, "the page drawn again after its render process was killed", 120)
        if set(self.drawing()) & set(drawing):
            self.wrong("the render process that was killed still runs")
        say(f"the render process {' '.join(drawing)} was killed; the app {own[0]} stayed and drew its page again")
    def lives_hidden(self) -> bool:
        try:
            return self.page.evaluate("document.visibilityState") in ("hidden", "visible")
        except (RuntimeError, OSError):
            return False
    def lives(self) -> bool:
        try:
            return bool(self.page.evaluate("document.visibilityState === 'visible'"))
        except (RuntimeError, OSError):
            return False
    def turn(self, rotation: str) -> None:
        self.rotation = rotation
        adb("shell", "settings", "put", "system", "accelerometer_rotation", "0")
        adb("shell", "settings", "put", "system", "user_rotation", rotation)
    def settles(self, wide: Callable[[int, int], bool], what: str) -> None:
        until = time.monotonic() + 40
        size = [0, 0]
        while time.monotonic() < until:
            if self.lives():
                size = self.page.evaluate("[innerWidth, innerHeight]")
                if wide(size[0], size[1]):
                    time.sleep(2)
                    return
            held = adb("shell", "settings", "get", "system", "user_rotation").strip()
            if held != self.rotation:
                self.say(f"the phone set its rotation back to {held}, so {self.rotation} is asked again")
                adb("shell", "settings", "put", "system", "user_rotation", self.rotation)
            time.sleep(1)
        self.wrong(f"{what} ({size})")
    def still(self, name: str, what: str, before: Any, kept: Callable[[], Any]) -> None:
        if not self.lives():
            self.wrong(f"{name}: {what} started the page again")
            self.page = Page()
            self.page.connect()
            self.page.wait_for(self.ready, "the app to come back", 120)
            time.sleep(3)
        after = kept()
        if after != before:
            self.wrong(f"{name}: {what} lost state: {before!r} became {after!r}")
    def shaped(self, name: str, kept: Callable[[], Any], again: Callable[[], None]) -> None:
        before = kept()
        normal = json.loads(self.page.evaluate(PROBE))["text"]
        try:
            adb("shell", "settings", "put", "system", "font_scale", "2.0")
            time.sleep(8)
            self.still(name, "a larger system font", before, kept)
            large = self.look(name, "large text")
            self.shot(f"{name}-large-text")
            self.gates["textScaleFollowed"] = float(large["text"] >= normal * 1.5)
        finally:
            adb("shell", "settings", "put", "system", "font_scale", "1.0")
            time.sleep(8)
        if not self.lives() or kept() != before:
            self.page = Page()
            self.page.connect()
            again()
            before = kept()
        try:
            self.turn("1")
            self.settles(lambda across, down: across > down, f"{name}: the page did not turn with the phone")
            self.still(name, "turning the phone", before, kept)
            self.look(name, "turned")
            self.shot(f"{name}-turned")
        finally:
            self.turn("0")
        self.settles(lambda across, down: across < down, f"{name}: the page did not turn back with the phone")
        self.still(name, "turning the phone back", before, kept)
        try:
            adb("shell", "wm", "density", "320")
            adb("shell", "wm", "size", "1200x1920")
            self.settles(lambda across, down: across >= 600, f"{name}: at 600dp the page is narrower than the screen")
            self.still(name, "a 600dp screen", before, kept)
            self.look(name, "tablet")
            self.shot(f"{name}-tablet")
        finally:
            adb("shell", "wm", "density", "reset")
            adb("shell", "wm", "size", "reset")
            time.sleep(6)
    def wears(self, worn: str, what: str, patience: float) -> float | None:
        start = time.monotonic()
        try:
            self.page.wait_for(f"{WORN} === {json.dumps(worn)}", what, patience)
        except SystemExit as gave:
            self.wrong(f"{gave}; the page wears {self.page.evaluate(WORN)}")
            return None
        return time.monotonic() - start
    def to_front(self) -> None:
        adb("shell", "am", "start", "-W", "-n", f"{self.package}/{ACTIVITY}")
        if not self.lives():
            self.wrong("the app started its page again when it came back to the front")
            self.page = Page()
            self.page.connect()
            self.page.wait_for(self.ready, "the app back at the front", 120)
    def picks_look(self, token: str) -> None:
        page = self.page
        page.press("[data-phone-you]")
        page.wait_for("!!document.querySelector('[data-phone-you-page] [data-phone-scheme=dark]')", "the appearance choices in Settings")
        for scheme in ("dark", "system"):
            button = f"[data-phone-you-page] [data-phone-scheme={scheme}]"
            page.evaluate(f"document.querySelector({json.dumps(button)}).scrollIntoView({{ block: 'center', behavior: 'instant' }})")
            page.press(button)
            look: dict[str, Any] = {}
            until = time.monotonic() + 30
            while time.monotonic() < until and look.get("scheme") != scheme:
                look = harness.request("/v1/settings", token).get("settings", {}).get("look") or {}
                if look.get("scheme") != scheme:
                    time.sleep(2)
            if look.get("scheme") != scheme:
                self.wrong(f"the app never gave the account the {scheme} mode picked in Settings; it holds {json.dumps(look)[:300]}")
        self.back()
        page.wait_for("!document.querySelector('[data-phone-you-page]')", "Back closing Settings")
    def follows_look(self, token: str, open_within: float = 75, unpicked: bool = False) -> None:
        held = harness.request("/v1/settings", token).get("settings", {}).get("look")
        if unpicked:
            if held:
                self.wrong(f"the account holds a look before one was picked: {json.dumps(held)[:300]}")
            self.picks_look(token)
            held = harness.request("/v1/settings", token).get("settings", {}).get("look")
        if not held:
            self.wrong("the account holds no look to follow")
            return
        own = held.get("values", {})
        before = self.page.evaluate(WORN)
        def told(scheme: str, accent: str) -> None:
            look = {**held, "scheme": scheme, "values": {**own, "*": {**own.get("*", {}), "accent": accent}}}
            harness.request("/v1/settings", token, {"look": look}, "PATCH")
        def kept(scheme: str, accent: str, what: str) -> None:
            now = harness.request("/v1/settings", token).get("settings", {}).get("look", {})
            if now.get("scheme") != scheme or now.get("values", {}).get("*", {}).get("accent") != accent:
                self.wrong(f"{what}: the app sent the account another look: {json.dumps(now)[:300]}")
        self.page.evaluate(SEEN_SINCE)
        told("dark", "pink")
        took = self.wears(wearing("dark", "#e56ba8"), "a look changed elsewhere, worn with the app open", open_within)
        if took is not None:
            self.notes["lookFollowedOpen"] = round(took, 1)
            say(f"a look changed elsewhere was worn {took:.1f} s later with the app open")
            if self.page.evaluate("window.__ordenSeenSince") != 0:
                self.wrong("the app left the front while it should follow the look open")
            time.sleep(1)
            self.shot("look-open-dark")
            self.look("look followed open")
        kept("dark", "pink", "open")
        adb("shell", "input", "keyevent", "3")
        time.sleep(3)
        told("light", "teal")
        time.sleep(2)
        self.to_front()
        took = self.wears(wearing("light", "#0d7d73"), "a look changed in the background, worn once back", 15)
        if took is not None:
            say(f"a look changed in the background was worn {took:.1f} s after the app came back")
            time.sleep(1)
            self.shot("look-back-light")
        kept("light", "teal", "back at the front")
        harness.request("/v1/settings", token, {"look": held}, "PATCH")
        adb("shell", "input", "keyevent", "3")
        time.sleep(3)
        self.to_front()
        self.wears(before, "the account's own look, worn again", 15)
    def flung(self, name: str) -> None:
        across, down = screen()
        within, longest, slow, summed = [], [], [], []
        for turn in range(FLINGS):
            adb("shell", "dumpsys", "gfxinfo", self.package, "reset", check=False)
            for _ in range(3):
                swipe(across // 2, down * 3 // 4, down // 4)
                time.sleep(0.6)
            stats = adb("shell", "dumpsys", "gfxinfo", self.package, "framestats", check=False)
            (self.shots / f"frames-{turn + 1}.txt").write_text(stats, encoding="utf-8")
            drawn = frames(stats)
            for _ in range(3):
                swipe(across // 2, down // 4, down * 3 // 4)
            time.sleep(1)
            if not drawn:
                continue
            within.append(100 * sum(1 for one in drawn if one[1]) / len(drawn))
            longest.append(max(one[0] for one in drawn))
            slow.append(ranked([one[0] for one in drawn], 90))
            said = janky(stats)
            if said is not None:
                summed.append(100 - said)
            told = f"{len(drawn)} frames, {within[-1]:.1f}% by their deadline, {longest[-1]:.0f} ms longest"
            say(f"{name}: fling {turn + 1}: {told}; the phone's own count: {said}% janky")
        if len(within) < 3:
            raise SystemExit(f"{name}: the phone drew no frames to measure")
        rate = refresh()
        say(f"{name}: the screen draws {rate:.0f} times a second")
        self.gates["framesInTime"] = round(ranked(within, 50), 1)
        self.gates["flingsWithLongFrame"] = float(sum(1 for one in longest if one > 700))
        self.notes["frameP90"] = round(ranked(slow, 50), 1)
        self.notes["refreshRate"] = rate
        if summed:
            self.notes["framesInTimeByThePhone"] = round(ranked(summed, 50), 1)
            if abs(ranked(summed, 50) - ranked(within, 50)) > 10:
                self.wrong(
                    f"{name}: {ranked(within, 50):.1f}% of frames met their deadline,"
                    f" and the phone's own count says {ranked(summed, 50):.1f}%"
                )
    def starts(self) -> None:
        component = f"{self.package}/{ACTIVITY}"
        shown, shell, painted, warm = [], [], [], []
        for turn in range(STARTS):
            adb("shell", "am", "force-stop", self.package)
            time.sleep(1)
            said = adb("shell", f"date +%s%N; am start -W -n {component}")
            began = int(said.split()[0]) / 1e6
            shown.append(launched(said))
            self.page = Page()
            self.page.connect()
            marks = json.loads(self.page.wait_for(PAINTED, "the mark of a painted first frame", 120))
            if marks[0] is not None:
                shell.append(marks[0] - began)
            painted.append(marks[1] - began)
            self.page.socket.close()
            told = f"shown in {shown[-1]:.0f} ms, shell painted in {shell[-1] if shell else float('nan'):.0f} ms"
            say(f"cold start {turn + 1}: {told}, first frame in {painted[-1]:.0f} ms")
        for _ in range(STARTS):
            warm.append(self.warm_start(component))
        say(f"warm starts: {sorted(warm)}")
        self.notes["coldShownDebugP50"] = ranked(shown, 50)
        self.notes["coldShownDebugP95"] = ranked(shown, 95)
        if shell:
            self.notes["coldShellDebugP50"] = round(ranked(shell, 50), 0)
            self.notes["coldShellDebugP95"] = round(ranked(shell, 95), 0)
        else:
            self.wrong("the app never marks its shell as painted, so a release build cannot say when it can be used")
        self.notes["coldFirstFrameP50"] = round(ranked(painted, 50), 0)
        self.notes["coldFirstFrameP95"] = round(ranked(painted, 95), 0)
        self.gates["warmP95"] = ranked(warm, 95)
        self.page = Page()
        self.page.connect()
    def warm_start(self, component: str) -> float:
        for round in range(1, 4):
            adb("shell", "input", "keyevent", "3")
            until = time.monotonic() + 10
            while self.resumed() and time.monotonic() < until:
                time.sleep(0.5)
            time.sleep(1)
            said = adb("shell", "am", "start", "-W", "-n", component)
            took = timed(said)
            if took is not None:
                return took
            say(f"warm start not timed on try {round}, the app had not left the front: {said.strip()[-160:]!r}")
        return launched(said)
    def drawing(self) -> list[str]:
        listed = adb("shell", "ps", "-A", "-o", "PID,NAME", check=False).splitlines()
        return [one.split()[0] for one in listed if "sandboxed_process" in one and one.split()[0].isdigit()]
    def processes(self) -> list[str]:
        return [*adb("shell", "pidof", self.package, check=False).split(), *self.drawing()]
    def collect(self) -> None:
        for _ in range(3):
            try:
                self.page.send("HeapProfiler.collectGarbage")
            except (RuntimeError, OSError) as refused:
                raise SystemExit(f"the page would not collect its garbage before it is weighed: {refused}") from None
        for pid in adb("shell", "pidof", self.package, check=False).split():
            for _ in range(2):
                adb("shell", "run-as", self.package, "kill", "-10", pid, check=False)
                time.sleep(1)
        time.sleep(2)
    def weighs(self) -> tuple[float, float]:
        own, page = [], []
        for _ in range(ROUNDS):
            self.collect()
            said = adb("shell", "dumpsys", "meminfo", check=False)
            own.append(pss(said, adb("shell", "pidof", self.package, check=False).split()))
            page.append(pss(said, self.drawing()))
        listed = lambda values: ", ".join(f"{one:.1f}" for one in values)
        say(f"weighed {ROUNDS} times: the app {listed(own)}, its page {listed(page)} MB")
        return ranked(own, 50), ranked(page, 50)
    def memory(self, cycle: Callable[[], None]) -> None:
        time.sleep(5)
        held = self.weighs()
        for _ in range(WARM):
            cycle()
        time.sleep(5)
        before = self.weighs()
        for _ in range(OPENS):
            cycle()
        time.sleep(10)
        after = self.weighs()
        told = f"the app {held[0]:.0f}, {before[0]:.0f} then {after[0]:.0f} MB"
        told += f", its page {held[1]:.0f}, {before[1]:.0f} then {after[1]:.0f} MB"
        say(f"memory, garbage collected, after the main path, after {WARM} opens and closes and after {OPENS} more: {told}")
        if held[0] <= 0 or held[1] <= 0:
            raise SystemExit("the phone would not say how much memory the app and its page hold")
        self.gates["memoryPss"] = round(sum(held), 0)
        self.gates["memoryGrowth"] = round(max(0.0, sum(after) - sum(before)), 0)
        self.notes["memoryAppPss"] = round(held[0], 0)
        self.notes["memoryPagePss"] = round(held[1], 0)
        self.notes["memoryAppWarming"] = round(before[0] - held[0], 0)
        self.notes["memoryPageWarming"] = round(before[1] - held[1], 0)
        self.notes["memoryAppGrowth"] = round(after[0] - before[0], 0)
        self.notes["memoryPageGrowth"] = round(after[1] - before[1], 0)
    def background(self, requests: Callable[[], int]) -> None:
        uid = re.search(r"userId=(\d+)", adb("shell", "dumpsys", "package", self.package, check=False))
        self.page.evaluate(WAKES)
        adb("shell", "input", "keyevent", "3")
        time.sleep(AWAY)
        watched = self.processes()
        spent = lambda: [ticks(adb("shell", "cat", f"/proc/{one}/stat", check=False)) for one in watched]
        heard, asked, began = len(self.heard()), requests(), spent()
        time.sleep(WATCHED)
        ended = spent()
        heard_then = self.heard()[heard:]
        awake = held_awake(adb("shell", "dumpsys", "power", check=False), self.package, uid.group(1) if uid else "")
        if any(one is None for one in [*began, *ended]):
            raise SystemExit("the phone would not say how much processor time the app took")
        spent_ticks = sum(last - first for first, last in zip(began, ended, strict=True) if last and first)
        busy = 100 * spent_ticks / 100 / WATCHED
        said = f"{requests() - asked} requests, {busy:.2f}% of a processor, {len(awake)} wake locks {awake}"
        say(f"in the background, from {AWAY} s on, over {WATCHED} s: {said}")
        for one in heard_then:
            say(f"the server was asked in the background: {re.sub(r'[?#][^ ]*', '', one)}")
        self.gates["backgroundRequests"] = float(requests() - asked)
        self.gates["backgroundCpu"] = round(busy, 2)
        self.gates["backgroundWakeLocks"] = float(len(awake))
        adb("shell", "am", "start", "-W", "-n", f"{self.package}/{ACTIVITY}")
        time.sleep(3)
        woken = self.page.evaluate(f"{WOKEN}({AWAY * 1000}, {(AWAY + WATCHED) * 1000})") or {}
        for one in woken.get("asked", []):
            say(f"the page asked in the background, {one}")
        for where, times in sorted(woken.get("fired", {}).items(), key=lambda one: -one[1])[:12]:
            say(f"ran in the background {times} times: {where}")
    def released(self) -> None:
        at = harness.ROOT / "out" / f"{self.app}-release.apk"
        apk = Path(os.environ.get(f"ORDEN_{self.app.upper()}_RELEASE_APK", at))
        if not apk.is_file():
            say(f"no release APK at {apk}: the cold start of a release build is not measured")
            return
        component = f"{self.package}/{ACTIVITY}"
        self.logs.append(adb("logcat", "-d", check=False))
        adb("logcat", "-c")
        adb("uninstall", self.package, check=False)
        adb("install", str(apk))
        for _ in range(3):
            adb("shell", "am", "start", "-W", "-n", REFERENCE)
            adb("shell", "am", "start", "-W", "-n", component)
            time.sleep(20)
        say(f"the runner: {runner()}")
        shown, drawn, beside = [], [], []
        for turn in range(STARTS):
            adb("shell", "am", "force-stop", self.package)
            adb("shell", "am", "force-stop", REFERENCE.split("/")[0])
            self.logs.append(adb("logcat", "-d", check=False))
            adb("logcat", "-c")
            time.sleep(1)
            beside.append(launched(adb("shell", "am", "start", "-W", "-n", REFERENCE)))
            time.sleep(1)
            shown.append(launched(adb("shell", "am", "start", "-W", "-n", component)))
            until = time.monotonic() + 60
            took: list[float] = []
            while time.monotonic() < until and not took:
                time.sleep(1)
                took = fully_drawn(adb("logcat", "-d", "-s", "ActivityTaskManager:I", check=False), self.package)
            if not took:
                raise SystemExit(f"cold start {turn + 1} of the release build never said it was fully drawn")
            drawn.append(took[0])
            told = f"shown in {shown[-1]:.0f} ms, usable in {drawn[-1]:.0f} ms, the phone's Settings in {beside[-1]:.0f} ms"
            say(f"release cold start {turn + 1}: {told}")
        self.gates["coldStartOverShownP50"] = round(ranked(over(drawn, shown), 50), 2)
        self.notes["coldStartOverShownP95"] = round(ranked(over(drawn, shown), 95), 2)
        self.notes["coldStartP50"] = ranked(drawn, 50)
        self.notes["coldStartP95"] = ranked(drawn, 95)
        self.notes["coldShownReleaseP50"] = ranked(shown, 50)
        self.notes["coldShownReleaseP95"] = ranked(shown, 95)
        self.notes["coldReferenceP50"] = ranked(beside, 50)
        self.notes["coldShownOverReferenceP50"] = round(ranked(over(shown, beside), 50), 2)
        self.notes["coldStartOverReferenceP50"] = round(ranked(over(drawn, beside), 50), 2)
    def shot(self, name: str) -> None:
        self.shots.mkdir(parents=True, exist_ok=True)
        taken = subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=60, check=False)
        (self.shots / f"{name}.png").write_bytes(taken.stdout)
        say(f"shot {name}.png")
    def above_keys(self, name: str, field: str, others: list[str]) -> None:
        page = self.page
        page.evaluate(f"document.querySelector({json.dumps(field)})?.focus()")
        top = keys_come(8)
        if top is None:
            page.press(field)
            top = keys_come(15)
        if top is None:
            raise SystemExit(f"{name}: the keyboard never came up")
        time.sleep(1)
        said = page.where([field, *others])
        edge = top / said["ratio"]
        self.shot(name)
        say(f"{name}: the keyboard's top is at {edge:.0f} of {said['inner']}; {json.dumps(said)}")
        for selector, box in said["boxes"].items():
            if not box:
                self.wrong(f"{name}: {selector} is not there")
            elif box[1] > edge + 1:
                self.wrong(f"{name}: {selector} ends at {box[1]}, under the keyboard that starts at {edge:.0f}")
        covered = said["inner"] - edge
        if abs(said["keyboard"] - covered) > 2:
            told = said["keyboard"]
            self.wrong(f"{name}: the page was told of {told}px of keyboard, and {covered:.0f}px are covered")
    def in_sight(self, name: str, field: str, others: list[str], every: bool) -> None:
        self.above_keys(name, field, others)
        top = keys_top()
        if top is None:
            self.wrong(f"{name}: the keyboard left again")
            return
        edge = top / self.page.evaluate("devicePixelRatio")
        for selector in [field, *others]:
            if out := self.page.evaluate(f"{OUT_OF_SIGHT}({json.dumps(selector)}, {edge})"):
                self.wrong(f"{name}: {out}")
        if not every:
            return
        count, found = json.loads(self.page.evaluate(f"{FIELDS}({edge})"))
        say(f"{name}: {count} fields focused in turn")
        for one in found:
            self.wrong(f"{name}: {one}")
    def in_every_shape(self, name: str, field: str, others: list[str], every: bool = False, tight: bool = False) -> None:
        self.in_shapes(
            name,
            SHAPES,
            lambda shape: self.in_sight(f"{name}-{shape}", field, others if tight or shape != "phone-across" else [], every),
        )
    def side_button(self, what: str, side: str, opened: bool) -> dict[str, Any] | None:
        found = json.loads(self.page.evaluate(f"{SIDE_BUTTONS}({json.dumps(side)})"))
        if len(found) != 1:
            self.wrong(f"{what}: {len(found)} buttons of the {side} sidebar can be pressed, not one")
            return None
        one: dict[str, Any] = found[0]
        if one["small"] < 48 or max(abs(one["edge"]), abs(one["top"])) > 4:
            self.wrong(f"{what}: the {side} sidebar's button is small or not in its corner: {one}")
        if one["said"] != f"{'Hide' if opened else 'Show'} {side} sidebar":
            self.wrong(f"{what}: the {side} sidebar's button says {one['said']!r}")
        return one
    def side_turns(self, what: str, side: str, is_open: str) -> None:
        spots = []
        for opened in (False, True):
            one = self.side_button(what, side, opened)
            self.shot(f"{what}-{side}-{'open' if opened else 'shut'}")
            if one is None:
                return
            spots.append((one["across"], one["down"]))
            self.page.touch(*(int(at * one["ratio"]) for at in spots[-1]), f"{what}: the {side} sidebar's button")
            try:
                self.page.wait_for(f"({is_open}) === {json.dumps(not opened)}", f"{what}: a press on the {side} sidebar's button", 15)
            except SystemExit as gave:
                self.wrong(str(gave))
                return
            time.sleep(1)
        if max(abs(one - other) for one, other in zip(*spots)) > 1:
            self.wrong(f"{what}: the {side} sidebar's button moved as it opened: {spots}")
    def in_shapes(self, name: str, shapes: dict[str, tuple[str, str, str]], each: Callable[[str], None]) -> None:
        try:
            for shape, (size, density, rotation) in shapes.items():
                across = rotation == "1"
                adb("shell", "wm", "density", density)
                time.sleep(2)
                adb("shell", "wm", "size", size)
                self.turn(rotation)
                wide, tall = (int(one) * 160 // int(density) for one in size.split("x")[:: -1 if across else 1])
                self.settles(
                    lambda x, y, wide=wide, tall=tall: abs(x - wide) < 3 and abs(y - tall) < 3,
                    f"{name}: the page is not {wide} by {tall} on {shape}",
                )
                each(shape)
        finally:
            self.turn("0")
            adb("shell", "wm", "density", "reset")
            time.sleep(2)
            adb("shell", "wm", "size", "reset")
            time.sleep(6)
    def keys_down(self, name: str) -> None:
        page = self.page
        page.evaluate("document.activeElement?.blur()")
        if not keys_gone(8):
            adb("shell", "input", "keyevent", "4")
            if not keys_gone(15):
                raise SystemExit(f"{name}: the keyboard would not go down")
        try:
            page.wait_for(f"{WHERE}([]).includes('\"keyboard\":0,')", "the page to hear the keyboard went", 15)
        except SystemExit:
            self.wrong(f"{name}: the keyboard is down and the page still says {page.where([])['keyboard']}px")
    def uncovered(self) -> None:
        adb("shell", "settings", "put", "global", "hide_error_dialogs", "1")
        for night in ("yes", "no"):
            adb("shell", "cmd", "uimode", "night", night)
        adb("shell", "am", "broadcast", "-a", "android.intent.action.CLOSE_SYSTEM_DIALOGS")
    def started(self) -> None:
        adb("install", "-r", str(self.apk))
        adb("shell", "pm", "grant", self.package, "android.permission.POST_NOTIFICATIONS", check=False)
        for round in range(4):
            adb("shell", "am", "start", "-W", "-n", f"{self.package}/{ACTIVITY}")
            time.sleep(45)
            if adb("shell", "pidof", self.package, check=False).strip():
                say(f"the app stayed up on start {round + 1}")
                return
            say(f"the app was gone after start {round + 1}; starting it again")
        raise SystemExit("the app never stayed up")
    def missing(self) -> str:
        if not shutil.which("adb") or adb("get-state", check=False).strip() != "device":
            return "no Android device or emulator answers adb; phone drives run in .github/workflows/phone.yml, dispatched with app=<app>"
        if not self.apk.is_file():
            return f"no debug APK of {self.app} at {self.apk} (ORDEN_{self.app.upper()}_APK)"
        return ""
    def run(self, steps: Callable[[harness.Worker], None], seed: Callable[[harness.Worker], None], passed: str) -> int:
        why = self.missing()
        if why:
            say(f"SKIPPED: {why}")
            return 0
        harness.worker_port = lambda: PORT
        worker = harness.Worker(self.drive)
        self.asked = lambda: worker.log.read_text(encoding="utf-8", errors="replace").count("[wrangler:info]")
        self.heard = lambda: re.findall(r"\[wrangler:info\] (.*)", worker.log.read_text(encoding="utf-8", errors="replace"))
        self.shots.mkdir(parents=True, exist_ok=True)
        try:
            worker.start()
            seed(worker)
            if "already running as root" not in adb("root", check=False):
                time.sleep(4)
                adb("wait-for-device", check=False)
            adb("reverse", f"tcp:{PORT}", f"tcp:{PORT}")
            adb("logcat", "-c")
            self.uncovered()
            self.started()
            self.page.connect()
            steps(worker)
        except SystemExit as gave:
            self.wrong(str(gave.code))
        finally:
            log = "".join([*self.logs, adb("logcat", "-d", check=False)])
            (self.shots / "logcat.log").write_text(log, encoding="utf-8", errors="replace")
            (self.shots / "windows.txt").write_text(adb("shell", "dumpsys", "window", check=False), encoding="utf-8")
            for one in crashes(log, self.package):
                self.wrong(one)
            (self.shots / "gates.json").write_text(json.dumps(self.gates, indent=2), encoding="utf-8")
            (self.shots / "looks.json").write_text(json.dumps(self.looks, indent=2), encoding="utf-8")
            (self.shots / "measured.json").write_text(json.dumps(self.notes, indent=2), encoding="utf-8")
            say(f"gates: {json.dumps(self.gates)}; also measured: {json.dumps(self.notes)}")
            worker.close()
        return self.drive.verdict(passed)
MARK = re.compile(r"mk\d+z")
def holders(files: Mapping[str, str]) -> dict[str, list[str]]:
    held: dict[str, list[str]] = {}
    for path, text in sorted(files.items()):
        for marker in MARK.findall(text):
            held.setdefault(marker, []).append(path)
    return held
def exactness(
    phone: Mapping[str, str], server: Mapping[str, str], typed: Mapping[str, list[str]], retired: set[str]
) -> dict[str, list[str]]:
    sides = {"the phone": holders(phone), "the server": holders(server)}
    lost, doubled, differing = [], [], []
    for marker, (note, who) in sorted(typed.items()):
        missing = [side for side, held in sides.items() if marker not in held]
        if missing and note not in retired:
            lost.append(f"{marker}, typed into {note} on {who}, is not on {' nor '.join(missing)}")
    for marker in sorted({*sides["the phone"], *sides["the server"]}):
        twice = [f"{side} in {', '.join(held[marker])}" for side, held in sides.items() if held.get(marker, [0])[1:]]
        if twice:
            doubled.append(f"{marker} is more than once on {' and '.join(twice)}")
    for path in sorted({*phone, *server}):
        if path not in server:
            differing.append(f"{path} is only on the phone")
        elif path not in phone:
            differing.append(f"{path} is only on the server")
        elif phone[path].encode() != server[path].encode():
            told = f"{len(phone[path].encode())} bytes on the phone, {len(server[path].encode())} on the server"
            differing.append(f"{path} differs: {told}")
    return {"lost": lost, "doubled": doubled, "differing": differing}
class Gap:
    def __init__(self, to: int) -> None:
        self.to = to
        self.down = False
        self.cuts = 0
        self.turn = 0
        self.held: set[socket.socket] = set()
        self.lock = threading.Lock()
        self.listener = socket.create_server(("127.0.0.1", 0))
        self.port = self.listener.getsockname()[1]
        threading.Thread(target=self.accept, daemon=True).start()
    def accept(self) -> None:
        while True:
            try:
                near, _ = self.listener.accept()
            except OSError:
                return
            if self.down:
                near.close()
                continue
            try:
                far = socket.create_connection(("127.0.0.1", self.to), timeout=10)
            except OSError:
                near.close()
                continue
            far.settimeout(None)
            ends = [0]
            with self.lock:
                self.held |= {near, far}
            for one, other in ((near, far), (far, near)):
                threading.Thread(target=self.pump, args=(one, other, ends), daemon=True).start()
    def pump(self, one: socket.socket, other: socket.socket, ends: list[int]) -> None:
        try:
            while chunk := one.recv(65536):
                other.sendall(chunk)
            other.shutdown(socket.SHUT_WR)
        except OSError:
            ends[0] = 1
        with self.lock:
            ends[0] += 1
            done = ends[0] >= 2
        if done:
            self.drop(one, other)
    def drop(self, *sockets: socket.socket) -> None:
        for one in sockets:
            with self.lock:
                self.held.discard(one)
            with contextlib.suppress(OSError):
                one.shutdown(socket.SHUT_RDWR)
            one.close()
    def cut(self, turn: int | None = None) -> None:
        with self.lock:
            if turn is not None and turn != self.turn:
                return
            self.down = True
            self.cuts += 1
            held = list(self.held)
        self.drop(*held)
    def cut_soon(self, after: float) -> None:
        turn = self.turn
        threading.Timer(after, lambda: self.cut(turn)).start()
    def mend(self) -> None:
        with self.lock:
            self.turn += 1
            self.down = False
    def close(self) -> None:
        self.listener.close()
        self.down = True
        with self.lock:
            held = list(self.held)
        self.drop(*held)
