import json
import os
import threading
import time
from collections.abc import Callable
from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive

NEEDS = ("chromium",)
BUDGET = 900
ALONE = True
DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
THROTTLE = float(os.environ.get("ORDEN_INK_THROTTLE", "4"))
PROFILE = os.environ.get("ORDEN_INK_PROFILE", "") == "1"
SHEETS = 8
LINES = 40
LETTERS = 30
POINTS = 24
TABLET = {"viewport": {"width": 1180, "height": 820}, "device_scale_factor": 2, "has_touch": True, "is_mobile": True}
COUNTING = """
(() => {
  const counted = (window.__counted = { curves: 0, cleared: 0, pasted: 0, fills: 0, boxes: 0 })
  const wrap = (proto, name, note) => {
    const was = proto[name]
    proto[name] = function (...args) {
      note(this, args)
      return was.apply(this, args)
    }
  }
  window.__count = () => {
    if (window.__counting) return
    window.__counting = true
    wrap(Path2D.prototype, 'quadraticCurveTo', () => (counted.curves += 1))
    const plane = CanvasRenderingContext2D.prototype
    wrap(plane, 'clearRect', (_, args) => (counted.cleared += Math.abs(args[2] * args[3])))
    wrap(plane, 'drawImage', (ctx, args) => (counted.pasted += args[0].width * args[0].height))
    wrap(plane, 'fill', () => (counted.fills += 1))
    wrap(Element.prototype, 'getBoundingClientRect', () => (counted.boxes += 1))
  }
  window.__zero = () => Object.keys(counted).forEach((key) => (counted[key] = 0))
})()
"""
GESTURES = r"""
(() => {
  const ready = () => [...document.querySelectorAll('.pages, .canvas')].find((one) => one.getClientRects().length > 0)
  const init = (kind, x, y, over = {}) => ({
    pointerId: 71, pointerType: kind, isPrimary: true, bubbles: true, cancelable: true, composed: true,
    button: -1, buttons: 1, pressure: 0.5, width: 1, height: 1, clientX: x, clientY: y, ...over,
  })
  const fire = (host, type, kind, x, y, over = {}) => host.dispatchEvent(new PointerEvent(type, init(kind, x, y, over)))
  const move = (host, kind, spots, over = {}) => {
    const last = spots[spots.length - 1]
    const before = spots[spots.length - 2] ?? last
    const coalescedEvents = spots.map(([x, y]) => new PointerEvent('pointermove', init(kind, x, y, over)))
    const predictedEvents = [1, 2].map((n) => new PointerEvent('pointermove', init(kind, last[0] + (last[0] - before[0]) * n, last[1] + (last[1] - before[1]) * n, over)))
    host.dispatchEvent(new PointerEvent('pointermove', init(kind, last[0], last[1], { ...over, coalescedEvents, predictedEvents })))
  }
  const pct = (list, at) => {
    const sorted = [...list].sort((a, b) => a - b)
    return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * at))] : 0
  }
  window.__frames = async (frames, each) => {
    const gaps = []
    const works = []
    const syncs = []
    const longs = []
    const watch = new PerformanceObserver((list) => {
      for (const one of list.getEntries()) longs.push(one.duration)
    })
    watch.observe({ type: 'longtask' })
    const port = new MessageChannel()
    const after = () => new Promise((done) => {
      port.port1.onmessage = () => done(performance.now())
      port.port2.postMessage(0)
    })
    let last = 0
    let pending = null
    await new Promise((done) => {
      let count = 0
      const frame = (now) => {
        if (last) gaps.push(now - last)
        last = now
        if (count >= frames) {
          done()
          return
        }
        const began = performance.now()
        each(count)
        syncs.push(performance.now() - began)
        void after().then((ended) => works.push(ended - began))
        count += 1
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    watch.disconnect()
    return {
      frames: gaps.length,
      sync: pct(syncs, 0.5), sync95: pct(syncs, 0.95),
      work: pct(works, 0.5), work95: pct(works, 0.95), workMax: Math.max(...works),
      gap: gaps.reduce((a, b) => a + b, 0) / gaps.length, gap95: pct(gaps, 0.95), gapMax: Math.max(...gaps),
      late: gaps.filter((one) => one > 34).length, longs: longs.length, longest: longs.length ? Math.max(...longs) : 0,
    }
  }
  const curl = (x, y, at) => [x + at * 0.55 + Math.cos(at * 0.35) * 14, y + Math.sin(at * 0.35) * 18]
  const middle = (host) => {
    const box = host.getBoundingClientRect()
    return [box.left + box.width / 2, box.top + box.height / 2, box]
  }
  window.__write = async (strokes, frames) => {
    const host = ready()
    const [cx, cy] = middle(host)
    let at = 0
    return window.__frames(strokes * (frames + 2), (count) => {
      const stroke = Math.floor(count / (frames + 2))
      const step = count % (frames + 2)
      const x = cx - 260
      const y = cy - 220 + (stroke % 8) * 56
      if (step === 0) {
        at = 0
        const [px, py] = curl(x, y, 0)
        fire(host, 'pointerdown', 'pen', px, py, { button: 0 })
      } else if (step === frames + 1) {
        const [px, py] = curl(x, y, at)
        fire(host, 'pointerup', 'pen', px, py, { button: 0, buttons: 0, pressure: 0 })
      } else {
        const spots = []
        for (let one = 0; one < 4; one++) spots.push(curl(x, y, ++at))
        move(host, 'pen', spots, { pressure: 0.4 + 0.2 * Math.sin(at * 0.05) })
      }
    })
  }
  window.__rub = async (passes, frames, shiftKey) => {
    const host = ready()
    const [cx, cy] = middle(host)
    let at = 0
    const spot = (pass, n) => [cx - 240 + (pass % 2 ? 1 - n / (frames * 4) : n / (frames * 4)) * 480, cy - 160 + pass * 34 + Math.sin(n * 0.15) * 12]
    return window.__frames(passes * (frames + 2), (count) => {
      const pass = Math.floor(count / (frames + 2))
      const step = count % (frames + 2)
      if (step === 0) {
        at = 0
        fire(host, 'pointerdown', 'pen', ...spot(pass, 0), { button: 0, shiftKey })
      } else if (step === frames + 1) {
        fire(host, 'pointerup', 'pen', ...spot(pass, at), { button: 0, buttons: 0, pressure: 0, shiftKey })
      } else {
        const spots = []
        for (let one = 0; one < 4; one++) spots.push(spot(pass, ++at))
        move(host, 'pen', spots, { shiftKey })
      }
    })
  }
  const finger = { pointerId: 81, pressure: 1 }
  const other = { pointerId: 82, pressure: 1, isPrimary: false }
  window.__pinch = async (frames) => {
    const host = ready()
    const [cx, cy] = middle(host)
    const apart = (n) => 120 + 110 * (1 - Math.cos((n / frames) * Math.PI * 4))
    return window.__frames(frames + 2, (count) => {
      const d = apart(count)
      if (count === 0) {
        fire(host, 'pointerdown', 'touch', cx - d, cy, { ...finger, button: 0 })
        fire(host, 'pointerdown', 'touch', cx + d, cy, { ...other, button: 0 })
      } else if (count === frames + 1) {
        fire(host, 'pointerup', 'touch', cx - d, cy, { ...finger, button: 0, buttons: 0 })
        fire(host, 'pointerup', 'touch', cx + d, cy, { ...other, button: 0, buttons: 0 })
      } else {
        move(host, 'touch', [[cx - d, cy]], finger)
        move(host, 'touch', [[cx + d, cy]], other)
      }
    })
  }
  window.__pan = async (frames, step) => {
    const host = ready()
    const [cx, cy, box] = middle(host)
    let y = 0
    const reach = box.height * 0.7
    const top = cy + reach / 2
    return window.__frames(frames, (count) => {
      const turn = Math.floor(reach / step)
      const at = count % (turn + 1)
      if (at === 0) fire(host, 'pointerdown', 'touch', cx, top, { ...finger, button: 0 })
      else if (at === turn) fire(host, 'pointerup', 'touch', cx, top - y, { ...finger, button: 0, buttons: 0 })
      else {
        y = at * step
        move(host, 'touch', [[cx, top - y]], finger)
      }
    })
  }
  window.__fling = async () => {
    const host = ready()
    const [cx, cy] = middle(host)
    const at = () => window.ordenApp.workspace.active.camera
    const seen = []
    const began = { ...at() }
    for (let n = 0; n <= 10; n++) {
      await new Promise((done) => requestAnimationFrame(done))
      if (n === 0) fire(host, 'pointerdown', 'touch', cx, cy + 150, { ...finger, button: 0 })
      else if (n === 10) fire(host, 'pointerup', 'touch', cx, cy + 150 - 9 * 26, { ...finger, button: 0, buttons: 0 })
      else move(host, 'touch', [[cx, cy + 150 - n * 26]], finger)
    }
    const lifted = at().y
    let still = 0
    let last = lifted
    const t0 = performance.now()
    while (still < 12 && performance.now() - t0 < 6000) {
      await new Promise((done) => requestAnimationFrame(done))
      const now = at().y
      seen.push(now - last)
      still = now === last ? still + 1 : 0
      last = now
    }
    return { dragged: (lifted - began.y) * at().scale, coasted: (last - lifted) * at().scale, ms: performance.now() - t0, steps: seen.length }
  }
})()
"""
LETTER = """
(page, sheet, line, letter, points) => {
  const x = page.x + 50 + letter * ((page.width - 100) / 30)
  const y = page.y + 60 + line * ((page.height - 120) / 40)
  const out = []
  for (let at = 0; at < points; at++) {
    out.push({
      x: x + at * 0.5 + Math.cos(at * 0.7 + letter) * 4, y: y + Math.sin(at * 0.55 + line) * 7,
      pressure: 0.4 + 0.2 * Math.sin(at * 0.3), tiltX: 0, tiltY: 0, t: at * 6,
    })
  }
  return { id: `s${sheet}-${line}-${letter}`, tool: 'pen', color: 'ink', size: 2, points: out }
}
"""
NOTEBOOK = (
    "async ([sheets, lines, letters, points]) => {"
    f"  const letterOf = {LETTER};"
    "  const ws = window.ordenApp.workspace;"
    "  await ws.createPages(ws.activeSpace.root, 'Dense');"
    "  await new Promise((done) => setTimeout(done, 1200));"
    "  const store = window.ordenApp.pages.current.store;"
    "  for (let one = 1; one < sheets; one++) store.addPage();"
    "  const ink = [];"
    "  store.pages.forEach((page, sheet) => {"
    "    for (let line = 0; line < lines; line++) for (let letter = 0; letter < letters; letter++)"
    "      ink.push(letterOf(page, sheet, line, letter, points))"
    "  });"
    "  store.edit({ ...store.canvas, ink });"
    "  return ink.length"
    "}"
)
BOARD = (
    "async ([lines, letters, points]) => {"
    f"  const letterOf = {LETTER};"
    "  const flat = (stroke) => ({ ...stroke, points: stroke.points.flatMap((p) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round(p.pressure * 100) / 100, 0, 0, p.t]) });"
    "  const ws = window.ordenApp.workspace;"
    "  const root = ws.activeSpace.root.replace(/\\/+$/, '');"
    "  const ink = [];"
    "  for (let sheet = 0; sheet < 8; sheet++) for (let line = 0; line < lines; line++) for (let letter = 0; letter < letters; letter++)"
    "    ink.push(flat(letterOf({ x: sheet * 900 - 400, y: -600, width: 820, height: 1160 }, sheet, line, letter, points)));"
    "  const path = `${root}/Board.canvas`;"
    "  await window.ordenApp.tasks().then((t) => t.writeFile(path, JSON.stringify({ nodes: [], edges: [], orden: { version: 1, ink } })));"
    "  await ws.loadTree(); await ws.openEntry(path, { activate: true });"
    "  return ink.length"
    "}"
)
RESULTS: dict[str, dict[str, float]] = {}
TRIES = 3
STALL = 25
class Stalls:
    def __init__(self) -> None:
        self.seen: list[tuple[float, float]] = []
        threading.Thread(target=self.watch, daemon=True).start()
    def watch(self) -> None:
        last = time.time() * 1000
        while True:
            time.sleep(0.002)
            now = time.time() * 1000
            if now - last > STALL:
                self.seen.append((last, now))
            last = now
    def within(self, start: float, end: float) -> float:
        return sum(min(b, end) - max(a, start) for a, b in self.seen if a < end and b > start)
STALLS = Stalls()
def overrun(key: str) -> float:
    got = RESULTS.get(key, {})
    name = key.split(" ", 1)[1]
    over = 0.0
    for metric, limit in BUDGETS.get(name, {}).items():
        past = got.get(metric, 0) - limit
        if past <= 0:
            continue
        if metric in ("busy", "script"):
            over = max(over, past * max(1, got.get("frames", 1)))
        elif metric == "p50":
            over = max(over, past * max(1, got.get("count", 1)) / 2)
        else:
            over = max(over, past)
    return over
def steady(key: str, measure: Callable[[], object]) -> None:
    for tried in range(1, TRIES + 1):
        start = time.time() * 1000
        measure()
        over = overrun(key)
        if not over:
            return
        frozen = STALLS.within(start, time.time() * 1000)
        if frozen < over or tried == TRIES:
            return
        say(f"::notice::[{key}] the runner itself stood still {frozen:.0f} ms, more than the {over:.0f} ms it is over budget by, so it is measured again")
BUDGETS: dict[str, dict[str, float]] = {
    "write short": {"busy": 30, "script": 6, "gapMax": 250},
    "write long": {"busy": 30, "script": 6, "gapMax": 250},
    "rub area": {"busy": 40, "script": 14, "gapMax": 250},
    "rub stroke": {"busy": 40, "script": 14, "gapMax": 250},
    "pan": {"script": 15, "gapMax": 250},
    "pinch": {"script": 10, "gapMax": 300},
    "latency": {"p50": 50},
    "save": {"longest": 300},
    "rubbed save": {"longest": 300},
    "write long counted": {"curves": 400, "cleared": 50_000, "pasted": 50_000},
    "rub area counted": {"cleared": 200_000, "pasted": 50_000},
    "pan counted": {"cleared": 300_000, "pasted": 50_000},
    "pinch counted": {"cleared": 1_000_000, "pasted": 50_000},
}
def over_budget() -> None:
    for surface in ("notebook", "canvas"):
        for name, most in BUDGETS.items():
            got = RESULTS.get(f"{surface} {name}")
            if got is None:
                wrong(f"[{surface} {name}] was never measured")
                continue
            for key, limit in most.items():
                if got.get(key, 0) > limit:
                    wrong(f"[{surface} {name}] {key} {got[key]:,.1f} is over its budget of {limit:,}")
def top_functions(profile: dict[str, Any], most: int = 18) -> list[str]:
    nodes = {one["id"]: one for one in profile["nodes"]}
    own: dict[str, float] = {}
    total = 0.0
    for node, delta in zip(profile.get("samples", []), profile.get("timeDeltas", []), strict=False):
        frame = nodes[node]["callFrame"]
        name = f"{frame['functionName'] or '(anonymous)'} {frame['url'].rsplit('/', 1)[-1]}:{frame['lineNumber'] + 1}"
        if frame["functionName"] in ("(idle)", "(root)"):
            continue
        own[name] = own.get(name, 0) + delta / 1000
        total += delta / 1000
    ranked = sorted(own.items(), key=lambda one: -one[1])[:most]
    return [f"{ms / max(total, 1) * 100:5.1f}%  {ms:7.0f} ms  {name}" for name, ms in ranked]
def inclusive(profile: dict[str, Any], most: int = 24) -> list[str]:
    nodes = {one["id"]: one for one in profile["nodes"]}
    parent = {child: one["id"] for one in profile["nodes"] for child in one.get("children", [])}
    spent: dict[int, float] = {}
    for node, delta in zip(profile.get("samples", []), profile.get("timeDeltas", []), strict=False):
        spent[node] = spent.get(node, 0) + delta / 1000
    whole: dict[str, float] = {}
    for node, ms in spent.items():
        seen: set[str] = set()
        at: int | None = node
        while at is not None:
            frame = nodes[at]["callFrame"]
            name = f"{frame['functionName'] or '(anonymous)'} {frame['url'].rsplit('/', 1)[-1]}:{frame['lineNumber'] + 1}"
            if name not in seen and not frame["functionName"].startswith("("):
                seen.add(name)
                whole[name] = whole.get(name, 0) + ms
            at = parent.get(at)
    ranked = sorted(whole.items(), key=lambda one: -one[1])[:most]
    return [f"{ms:7.0f} ms  {name}" for name, ms in ranked]
def timed(page: Page, cdp: Any, label: str, script: str, args: Any = None) -> dict[str, float]:
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": THROTTLE})
    page.wait_for_timeout(400)
    def spent() -> dict[str, float]:
        found = cdp.send("Performance.getMetrics")["metrics"]
        return {one["name"]: one["value"] * 1000 for one in found}
    if PROFILE:
        cdp.send("Profiler.enable")
        cdp.send("Profiler.setSamplingInterval", {"interval": 250})
        cdp.send("Profiler.start")
    before = spent()
    got = page.evaluate(script, args)
    after = spent()
    if PROFILE:
        profile = cdp.send("Profiler.stop")["profile"]
        say(f"[{label}] own time:")
        for line in top_functions(profile):
            say("    " + line)
        say(f"[{label}] with what it calls:")
        for line in inclusive(profile):
            say("    " + line)
    frames = max(1, got["frames"])
    got["busy"] = (after["TaskDuration"] - before["TaskDuration"]) / frames
    got["script"] = (after["ScriptDuration"] - before["ScriptDuration"]) / frames
    got["layout"] = (after["LayoutDuration"] + after["RecalcStyleDuration"] - before["LayoutDuration"] - before["RecalcStyleDuration"]) / frames
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    RESULTS[label] = got
    say(
        f"[{label}] busy {got['busy']:.1f} ms a frame (script {got['script']:.1f}, style+layout {got['layout']:.1f}); "
        f"work p50 {got['work']:.1f} p95 {got['work95']:.1f} max {got['workMax']:.0f}; "
        f"gap mean {got['gap']:.1f} p95 {got['gap95']:.1f} max {got['gapMax']:.0f}; {got['late']:.0f}/{frames} late, {got['longs']:.0f} long tasks, longest {got['longest']:.0f}"
    )
    return got
def counted(page: Page, label: str, script: str, args: Any = None) -> dict[str, float]:
    page.evaluate("() => { window.__count(); window.__zero() }")
    got = page.evaluate(script, args)
    held = page.evaluate("() => ({ ...window.__counted })")
    frames = max(1, got["frames"])
    each = {key: value / frames for key, value in held.items()}
    RESULTS[f"{label} counted"] = each
    say(f"[{label}] a frame: " + ", ".join(f"{key} {value:,.0f}" for key, value in each.items()))
    return each
def saved(page: Page, cdp: Any, label: str) -> None:
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": THROTTLE})
    if PROFILE:
        cdp.send("Profiler.enable")
        cdp.send("Profiler.start")
    got = page.evaluate(
        """async () => {
          const longs = []
          const watch = new PerformanceObserver((list) =>
            longs.push(...list.getEntries().map((one) => [performance.timeOrigin + one.startTime, one.duration])),
          )
          watch.observe({ type: 'longtask' })
          await new Promise((done) => setTimeout(done, 5000))
          watch.disconnect()
          return longs
        }"""
    )
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    if PROFILE:
        profile = cdp.send("Profiler.stop")["profile"]
        say(f"[{label} save] with what it calls:")
        for line in inclusive(profile, 30):
            say("    " + line)
    raw = [ms for _, ms in got]
    net = [max(0.0, ms - STALLS.within(at, at + ms)) for at, ms in got]
    RESULTS[f"{label} save"] = {"longest": max(net, default=0), "sum": sum(net), "raw": max(raw, default=0)}
    told = "" if net == raw else f", {[round(one) for one in net]} once the runner's own stalls are taken out"
    say(f"[{label}] saving after the last stroke: long tasks {[round(one) for one in raw]}{told}")
def latency(page: Page, cdp: Any, label: str) -> None:
    box = page.locator(".pages:visible, .canvas:visible").first.bounding_box()
    assert box
    page.evaluate(
        """() => {
          window.__late = []
          const port = new MessageChannel()
          let waiting = []
          port.port1.onmessage = () => { const now = performance.now(); for (const at of waiting) window.__late.push(now - at); waiting = [] }
          window.__heard = (event) => {
            const at = event.timeStamp
            requestAnimationFrame(() => { waiting.push(at); port.port2.postMessage(0) })
          }
          window.addEventListener('pointermove', window.__heard, true)
        }"""
    )
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": THROTTLE})
    x, y = box["x"] + box["width"] / 2 - 200, box["y"] + box["height"] / 2
    pen = {"pointerType": "pen", "button": "left", "buttons": 1, "force": 0.5}
    cdp.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "clickCount": 1, **pen})
    for at in range(160):
        cdp.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x + at * 2.4, "y": y + 30 * ((at // 9) % 2), **pen})
    cdp.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x + 384, "y": y, "clickCount": 1, **{**pen, "buttons": 0}})
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    late = sorted(page.evaluate("() => { window.removeEventListener('pointermove', window.__heard, true); return window.__late }"))
    got = {"p50": late[len(late) // 2], "p95": late[int(len(late) * 0.95)], "max": late[-1], "count": len(late)}
    RESULTS[f"{label} latency"] = got
    say(f"[{label}] a pen move to its frame painted on the main thread: p50 {got['p50']:.1f} p95 {got['p95']:.1f} max {got['max']:.0f} ms over {len(late)}")
def press(page: Page, key: str) -> None:
    page.locator(".pages:visible, .canvas:visible").first.focus()
    page.keyboard.press(key)
    page.wait_for_timeout(200)
HOME = "() => { const tab = window.ordenApp.workspace.active; window.__home ??= { ...tab.camera }; tab.camera = { ...window.__home } }"
def home(page: Page) -> None:
    page.evaluate(HOME)
    page.wait_for_timeout(600)
def surface(page: Page, cdp: Any, label: str) -> None:
    page.evaluate("() => { window.__home = null }")
    home(page)
    press(page, "d")
    steady(f"{label} write short", lambda: timed(page, cdp, f"{label} write short", "() => window.__write(12, 12)"))
    steady(f"{label} write long", lambda: timed(page, cdp, f"{label} write long", "() => window.__write(1, 220)"))
    saved(page, cdp, label)
    steady(f"{label} latency", lambda: latency(page, cdp, label))
    home(page)
    press(page, "e")
    steady(f"{label} rub area", lambda: timed(page, cdp, f"{label} rub area", "() => window.__rub(4, 40, true)"))
    steady(f"{label} rub stroke", lambda: timed(page, cdp, f"{label} rub stroke", "() => window.__rub(4, 40, false)"))
    saved(page, cdp, f"{label} rubbed")
    home(page)
    press(page, "v")
    steady(f"{label} pan", lambda: timed(page, cdp, f"{label} pan", "() => window.__pan(160, 14)"))
    home(page)
    steady(f"{label} pinch", lambda: timed(page, cdp, f"{label} pinch", "() => window.__pinch(160)"))
    home(page)
    fling = page.evaluate("() => window.__fling()")
    RESULTS[f"{label} fling"] = fling
    say(f"[{label}] a fling: dragged {fling['dragged']:.0f} px, coasted {fling['coasted']:.0f} px in {fling['ms']:.0f} ms")
    if fling["coasted"] < fling["dragged"] * 0.5 or fling["ms"] < 400:
        wrong(f"[{label}] a fast scroll stops with the finger: {fling}")
    home(page)
    press(page, "d")
    counted(page, f"{label} write long", "() => window.__write(1, 220)")
    home(page)
    press(page, "e")
    counted(page, f"{label} rub area", "() => window.__rub(2, 40, true)")
    home(page)
    press(page, "v")
    counted(page, f"{label} pan", "() => window.__pan(80, 14)")
    home(page)
    counted(page, f"{label} pinch", "() => window.__pinch(80)")
    home(page)
def drive(browser: Browser) -> None:
    context = browser.new_context(**TABLET)
    context.add_init_script(COUNTING)
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    page.evaluate(GESTURES)
    cdp = context.new_cdp_session(page)
    cdp.send("Performance.enable")
    many = page.evaluate(NOTEBOOK, [SHEETS, LINES, LETTERS, POINTS])
    say(f"a notebook of {SHEETS} pages with {many} strokes of {POINTS} points, at {THROTTLE:g}x CPU throttle")
    page.wait_for_timeout(6000)
    surface(page, cdp, "notebook")
    shot(page, "notebook")
    many = page.evaluate(BOARD, [LINES, LETTERS, POINTS])
    say(f"a canvas with {many} strokes")
    wait_for(page, "!![...document.querySelectorAll('.canvas')].find((one) => one.getClientRects().length > 0)", "the canvas")
    page.evaluate("() => { const tab = window.ordenApp.workspace.active; tab.camera = { x: 0, y: 0, scale: 1 } }")
    page.wait_for_timeout(1500)
    press(page, "d")
    page.evaluate("() => window.__write(1, 4)")
    page.wait_for_timeout(6000)
    surface(page, cdp, "canvas")
    shot(page, "canvas")
    DRIVE.shots.mkdir(parents=True, exist_ok=True)
    (DRIVE.shots / "results.json").write_text(json.dumps(RESULTS, indent=1), encoding="utf-8")
    over_budget()
    context.close()
raise SystemExit(DRIVE.run(drive, "the pen, the eraser, the zoom and the scroll keep to their frame budgets on a tablet"))
