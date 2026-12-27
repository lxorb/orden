from __future__ import annotations
import argparse
import base64
import io
import json
import pathlib
import sys
import tempfile
import time
from typing import Any
from devtools import Session, targets
from heavy_paper import BENCH_BODY, REFERENCE, heavy_paper
from native_app import Driven, free_port, run, taken, waited

OPEN_LIMIT = 8000
BLOCK_LIMIT = 500
WATCH = """
const probe = { beats: [], frames: [] }
window.__steady = probe
let last = performance.now()
setInterval(() => {
  const now = performance.now()
  probe.beats.push([now, now - last])
  last = now
}, 16)
const look = (at) => {
  const sheets = [...document.querySelectorAll('.pages .sheet')].filter((one) => {
    const box = one.getBoundingClientRect()
    return box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth
  })
  const bare = sheets.filter((one) => {
    const canvas = one.querySelector('canvas:not(.close)')
    return canvas && (!canvas.classList.contains('there') || canvas.width <= 1)
  }).length
  probe.frames.push([at, sheets.length, bare])
  requestAnimationFrame(look)
}
requestAnimationFrame(look)
return true
"""
SINCE = """
const from = %s
const probe = window.__steady
const beats = probe.beats.filter(([at]) => at >= from)
const frames = probe.frames.filter(([at]) => at >= from)
let gap = 0
for (let i = 1; i < frames.length; i++) gap = Math.max(gap, frames[i][0] - frames[i - 1][0])
let blocked = 0
for (const [, between] of beats) blocked = Math.max(blocked, between)
return { blocked, gap, frames: frames.length, bare: frames.filter(([, , bare]) => bare > 0).length }
"""
DRAWN = """
const sheets = [...document.querySelectorAll('.pages .sheet')]
return sheets.length === 2 && sheets.every((one) => one.querySelector('canvas.there')?.width > 1)
"""
DARK = """
const out = []
for (const sheet of document.querySelectorAll('.pages .sheet')) {
  for (const canvas of sheet.querySelectorAll('canvas.there')) {
    const pen = canvas.getContext('2d')
    if (!pen || canvas.width < 4 || canvas.height < 4) continue
    const data = pen.getImageData(0, 0, canvas.width, canvas.height, { colorSpace: 'srgb' }).data
    let dark = 0, seen = 0
    for (let at = 0; at < data.length; at += 4 * 97) {
      seen++
      if (data[at] < 24 && data[at + 1] < 24 && data[at + 2] < 24) dark++
    }
    out.push(Math.round((dark / Math.max(1, seen)) * 100))
  }
}
return out
"""
INKED = """
await new Promise((go) => setTimeout(go, 1500))
const path = orden.workspace.active?.note?.path ?? orden.workspace.active?.path
if (!path) return -1
try { return JSON.parse(await orden.invoke('read_note', { path })).orden?.ink?.length ?? 0 } catch { return -2 }
"""
EDITS = """
const path = orden.workspace.active?.note?.path ?? orden.workspace.active?.path
if (!path) return false
for (let n = 0; n < 12; n++) {
  const was = await orden.invoke('look_note', { path })
  const doc = JSON.parse(was.text)
  doc.orden ??= { version: 1 }
  doc.orden.ink ??= []
  const x = 60 + (n % 4) * 60, y = 80 + Math.floor(n / 4) * 50
  const points = []
  for (let at = 0; at < 16; at++) points.push(x + at * 8, y + (at % 5) * 4, 0.6, 0, 0, at * 8)
  doc.orden.ink.push({ id: 'steady-' + n, tool: 'pen', color: 'ink', size: 3, points })
  await """ + taken("write_note", "{ path, content: JSON.stringify(doc, null, '\\t'), was }") + """
  await new Promise((go) => setTimeout(go, 350))
}
return true
"""
MARKS = """
const from = %s
const marks = performance.getEntriesByType('mark').filter((one) => one.name.startsWith('orden: paper')).map((one) => [one.name, Math.round(one.startTime - from)])
const held = window.__steady.beats.filter(([at]) => at >= from).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([at, between]) => [Math.round(at - between - from), Math.round(between)])
return { marks, held }
"""
SHEET = """
const box = document.querySelector('.pages .sheet').getBoundingClientRect()
const host = document.querySelector('.pages').getBoundingClientRect()
return { x: box.x, y: box.y, width: box.width, height: box.height, hx: host.x, hy: host.y, hw: host.width, hh: host.height }
"""
def page_session(port: int) -> Session:
    def found() -> Session | None:
        try:
            pages = [one for one in targets(port) if one.get("type") == "page"]
        except OSError:
            return None
        for one in pages:
            tools = Session(one)
            if tools.value("!!window.__steady") is True:
                return tools
            tools.close()
        return None
    if (tools := waited(found, 60, 0.5)) is None:
        raise SystemExit(f"the probe's DevTools on port {port} never showed the app's page")
    return tools
ZOOMS = """
const host = document.querySelector('.pages'), box = host.getBoundingClientRect()
for (let step = 0; step < 24; step++) {
  host.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: step < 16 ? -120 : 120, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, bubbles: true, cancelable: true }))
  await new Promise((go) => setTimeout(go, 60))
}
return true
"""
GRAPHICS = "const gl = document.createElement('canvas').getContext('webgl'), info = gl?.getExtension('WEBGL_debug_renderer_info'); return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : String(!!gl)"
class Recording:
    def __init__(self, tools: Any) -> None:
        self.tools = tools
    def start(self) -> None:
        self.tools.events.clear()
        self.tools.call("Page.startScreencast", {"format": "png", "everyNthFrame": 1})
    def stop(self) -> list[bytes]:
        frames: list[bytes] = []
        self.tools.listen(0.3)
        self.tools.call("Page.stopScreencast")
        for one in self.tools.events:
            if one.get("method") != "Page.screencastFrame":
                continue
            params = one["params"]
            frames.append(base64.b64decode(params["data"]))
            self.tools.call("Page.screencastFrameAck", {"sessionId": params["sessionId"]}, seconds=5)
        self.tools.events.clear()
        return frames
    def pump(self, seconds: float) -> None:
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            self.tools.listen(0.05)
            for one in self.tools.events:
                if one.get("method") == "Page.screencastFrame" and not one.get("acked"):
                    one["acked"] = True
                    self.tools.call("Page.screencastFrameAck", {"sessionId": one["params"]["sessionId"]}, seconds=5)
def black_frames(frames: list[bytes], sheet: dict, css_width: float) -> tuple[int, float, list[bytes]]:
    from PIL import Image
    black, worst, kept = 0, 0.0, []
    for png in frames:
        picture = Image.open(io.BytesIO(png)).convert("RGB")
        scale = picture.width / css_width
        left = max(0, int(max(sheet["x"], sheet["hx"]) * scale) + 4)
        top = max(0, int(max(sheet["y"], sheet["hy"]) * scale) + 4)
        right = min(picture.width, int(min(sheet["x"] + sheet["width"], sheet["hx"] + sheet["hw"]) * scale) - 4)
        bottom = min(picture.height, int(min(sheet["y"] + sheet["height"], sheet["hy"] + sheet["hh"]) * scale) - 4)
        if right - left < 8 or bottom - top < 8:
            continue
        part = picture.crop((left, top, right, bottom)).resize((max(1, (right - left) // 4), max(1, (bottom - top) // 4)))
        pixels = part.tobytes()
        count = len(pixels) // 3
        dark = sum(1 for at in range(0, len(pixels), 3) if pixels[at] < 24 and pixels[at + 1] < 24 and pixels[at + 2] < 24)
        share = dark / max(1, count)
        worst = max(worst, share)
        if share > 0.25:
            black += 1
            if len(kept) < 3:
                kept.append(png)
    return black, worst, kept
def heaviest(profile: dict, count: int = 12) -> list[str]:
    nodes = {node["id"]: node for node in profile.get("nodes", [])}
    self_time: dict[int, int] = {}
    for sample in profile.get("samples", []):
        self_time[sample] = self_time.get(sample, 0) + 1
    deltas = profile.get("timeDeltas", [])
    every = (sum(deltas) / max(1, len(deltas))) / 1000 if deltas else 0.5
    named: dict[str, float] = {}
    for node_id, hits in self_time.items():
        frame = nodes.get(node_id, {}).get("callFrame", {})
        name = f"{frame.get('functionName') or '(anonymous)'} {pathlib.PurePosixPath(frame.get('url', '')).name}:{frame.get('lineNumber', 0)}"
        named[name] = named.get(name, 0) + hits * every
    return [f"{ms:.0f} ms {name}" for name, ms in sorted(named.items(), key=lambda one: -one[1])[:count]]
def judged(app: Driven, what: str, said: Any, block_limit: float) -> None:
    if not isinstance(said, dict):
        app.wrong.append(f"{what} was not measured: {said}")
        return
    if said["bare"]:
        app.wrong.append(f"{what}, {said['bare']} frames showed a page without its paper")
    if said["blocked"] > block_limit:
        app.wrong.append(f"{what}, the window was held {said['blocked']:.0f} ms")
def walk(app: Driven, args: argparse.Namespace) -> None:
    if sys.platform not in ("win32", "darwin"):
        raise SystemExit("this drive is for the Windows and macOS builds; the Linux engines are driven by test/e2e/pages-pdf-steady.py")
    shots: pathlib.Path = args.shots
    shots.mkdir(parents=True, exist_ok=True)
    debug = free_port()
    if sys.platform == "win32":
        app.env["ORDEN_CEF_DEBUG_PORT"] = str(debug)
    app.start()
    print(f"engine: {app.eval('navigator.userAgent')}; graphics: {app.eval(GRAPHICS)}", flush=True)
    pdf = app.written(pathlib.Path(app.space("Notes")) / "Heavy.pdf", heavy_paper())
    bench = min(app.eval(BENCH_BODY) for _ in range(5))
    slower = max(1, bench / REFERENCE)
    open_limit, block_limit = OPEN_LIMIT * slower, BLOCK_LIMIT * slower
    print(f"the fixed work took {bench:.1f} ms against {REFERENCE:.1f}: opening may take {open_limit:.0f} ms, the window may be held {block_limit:.0f} ms", flush=True)
    app.eval(WATCH)
    tools = page_session(debug) if sys.platform == "win32" else None
    recording = Recording(tools) if tools else None
    def rest(seconds: float) -> None:
        recording.pump(seconds) if recording else time.sleep(seconds)
    def profiled(name: str) -> None:
        if tools and (profile := tools.call("Profiler.stop", seconds=60).get("profile")):
            (shots / f"{name}.cpuprofile").write_text(json.dumps(profile), encoding="utf-8")
            print(f"{name} profile: {heaviest(profile)}", flush=True)
    def seen_black(name: str) -> None:
        if not recording:
            return
        frames = recording.stop()
        black, worst, kept = black_frames(frames, sheet, css)
        for at, png in enumerate(kept):
            (shots / f"black-{name}-{at}.png").write_bytes(png)
        print(f"{name} frames: {len(frames)}, {black} mostly black (worst {worst:.0%})", flush=True)
        if black:
            app.wrong.append(f"{name}: {black} of {len(frames)} frames showed the notebook black")
    if tools:
        app.ends.append(tools.close)
        tools.call("Profiler.enable")
        tools.call("Profiler.setSamplingInterval", {"interval": 500})
        tools.call("Profiler.start")
    started = app.eval("performance.now()")
    app.eval(f"void orden.workspace.openPdf({json.dumps(pdf)}, 1); return true")
    drawn_ok = app.until(DRAWN, 180) is True
    drawn = app.eval("performance.now()")
    time.sleep(1.5)
    opening = app.eval(SINCE % started)
    profiled("open")
    print(f"paper marks: {app.eval(MARKS % started)}", flush=True)
    print(f"open: both pages drawn {drawn_ok} after {drawn - started:.0f} ms; {opening}", flush=True)
    if not drawn_ok:
        raise SystemExit("the notebook never drew both pages")
    if drawn - started > open_limit:
        app.wrong.append(f"opening the notebook took {drawn - started:.0f} ms to draw its pages")
    judged(app, "opening the notebook", {**opening, "bare": 0}, block_limit)
    app.eval("document.querySelector('.pages').focus(); return true")
    sheet, css, before = app.eval(SHEET), app.eval("innerWidth"), app.eval(INKED)
    from_edit = app.eval("performance.now()")
    if tools and recording:
        recording.start()
        for kind in ("keyDown", "keyUp"):
            tools.call("Input.dispatchKeyEvent", {"type": kind, "key": "d", "code": "KeyD", "windowsVirtualKeyCode": 68, **({"text": "d"} if kind == "keyDown" else {})})
        def pen(kind: str, x: float, y: float, **more: Any) -> None:
            tools.call("Input.dispatchMouseEvent", {"type": kind, "x": x, "y": y, "button": "left", "pointerType": "pen", **more})
        for n in range(12):
            x0 = sheet["x"] + 60 + (n % 4) * 60
            y0 = max(sheet["hy"] + 80, sheet["y"] + 80) + (n // 4) * 50
            pen("mousePressed", x0, y0, buttons=1, clickCount=1, force=0.6)
            for step in range(1, 16):
                pen("mouseMoved", x0 + step * 8, y0 + (step % 5) * 4, buttons=1, force=0.6)
                rest(0.008)
            pen("mouseReleased", x0 + 120, y0 + 8, buttons=0, clickCount=1)
            rest(0.35)
    else:
        if (wrote := app.eval(EDITS, 60)) is not True:
            raise SystemExit(f"the twelve strokes were not written to the notebook: {wrote}")
    rest(1.2)
    after = app.eval(INKED)
    editing, dark = app.eval(SINCE % from_edit), app.eval(DARK)
    print(f"edit: the notebook's strokes went from {before} to {after}; {editing}; dark share of drawn canvases {dark}", flush=True)
    if after - before != 12:
        print(f"::warning::the twelve strokes written to the notebook were not all read back: {before} -> {after}", flush=True)
    judged(app, "while editing", editing, block_limit)
    if any(one > 25 for one in dark):
        app.wrong.append(f"a page's paper canvas is mostly black after edits: {dark}")
    seen_black("edit")
    from_zoom = app.eval("performance.now()")
    if tools and recording:
        recording.start()
        tools.call("Profiler.start")
        for step in range(24):
            tools.call("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": sheet["hx"] + sheet["hw"] / 2, "y": sheet["hy"] + sheet["hh"] / 2, "deltaX": 0, "deltaY": -120 if step < 16 else 120, "modifiers": 2})
            rest(0.06)
    else:
        app.eval(ZOOMS)
    rest(1.5)
    zooming = app.eval(SINCE % from_zoom)
    print(f"zoom: the first page is {app.eval(SHEET)['width']} wide; {zooming}", flush=True)
    profiled("zoom")
    judged(app, "while zooming", zooming, block_limit)
    seen_black("zoom")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--shots", type=pathlib.Path, default=pathlib.Path(tempfile.gettempdir()) / "pages-steady"))
