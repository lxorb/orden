import json
import math
import random
from typing import Any
import canvas_kit as ck
import kit
from harness import Drive

NEEDS = ("chromium",)
ALONE = True
DRIVE = Drive(__file__)
SLOWED = 4
TRIES = 3
STEPS = 120
BUDGETS = {
    "write": {"busy": 30, "script": 6, "curves": 400, "cleared": 50_000, "pasted": 50_000},
    "rub": {"busy": 40, "script": 14, "cleared": 200_000, "pasted": 50_000},
    "pan": {"script": 15, "cleared": 300_000, "pasted": 50_000},
    "pinch": {"script": 10, "cleared": 1_000_000, "pasted": 50_000},
}
SAVE = 200
TYPED = "kestrels"
COUNTING = """() => {
  const drawn = (window.__drawn = { curves: 0, cleared: 0, pasted: 0, longest: 0 })
  const wrap = (proto, name, note) => {
    const was = proto[name]
    proto[name] = function (...args) {
      note(args)
      return was.apply(this, args)
    }
  }
  wrap(Path2D.prototype, 'quadraticCurveTo', () => (drawn.curves += 1))
  wrap(CanvasRenderingContext2D.prototype, 'clearRect', (args) => (drawn.cleared += Math.abs(args[2] * args[3])))
  wrap(CanvasRenderingContext2D.prototype, 'drawImage', (args) => (drawn.pasted += args[0].width * args[0].height))
  new PerformanceObserver((list) => {
    for (const one of list.getEntries()) drawn.longest = Math.max(drawn.longest, one.duration)
  }).observe({ type: 'longtask' })
}"""
TAKEN = "() => { const was = { ...window.__drawn }; for (const key in was) window.__drawn[key] = 0; return was }"
CHANGES = """() => {
  window.__changed = 0
  new MutationObserver((list) => (window.__changed += list.length)).observe(document.querySelector('.canvas'), {
    subtree: true, childList: true, attributes: true, characterData: true,
  })
}"""
ROLL = """async ([count, step, zoom]) => {
  const host = [...document.querySelectorAll('.pages')].find((one) => one.getClientRects().length)
  const box = host.getBoundingClientRect()
  const seen = { words: 0, sheets: 0 }
  const watching = new MutationObserver((changes) => {
    for (const one of changes) if (one.target.closest?.('.words')) seen.words += one.addedNodes.length
  })
  watching.observe(host, { childList: true, subtree: true })
  for (let at = 0; at < count; at += 1) {
    await new Promise(requestAnimationFrame)
    if (!zoom) host.querySelector('.glass').scrollBy(0, step)
    else host.dispatchEvent(new WheelEvent('wheel', {
      deltaY: at % 20 < 10 ? -step : step, ctrlKey: true, bubbles: true, cancelable: true,
      clientX: box.x + box.width / 2, clientY: box.y + box.height / 2,
    }))
    seen.sheets = Math.max(seen.sheets, host.querySelectorAll('.sheet').length)
  }
  watching.disconnect()
  performance.mark('rolled')
  return seen
}"""
WORDED = """(() => {
  const sheets = [...document.querySelectorAll('.pages .sheet')].filter((one) => {
    const { top, bottom } = one.getBoundingClientRect()
    return top < innerHeight && bottom > 0
  })
  return sheets.length > 0 && sheets.every((one) => one.querySelector('.words span'))
})()"""
def handwriting(width: float, height: float) -> list[dict[str, Any]]:
    ink = []
    for sheet in range(8):
        for at in range(1200):
            x, y = 50 + at % 30 * (width - 100) / 30, sheet * height + 60 + at // 30 * (height - 120) / 40
            points: list[float] = []
            for step in range(24):
                along, over = x + step / 2 + math.cos(step * 0.7) * 4, y + math.sin(step * 0.55) * 7
                points += [round(along, 1), round(over, 1), 0.5, 0, 0, step * 6]
            ink.append({"id": f"s{sheet}-{at}", "tool": "pen", "color": "ink", "size": 2, "points": points})
    return ink
def spent(page) -> dict[str, float]:
    found = ck.wire(page).send("Performance.getMetrics")["metrics"]
    kept = {one["name"]: one["value"] * 1000 for one in found}
    return {"busy": kept["TaskDuration"], "script": kept["ScriptDuration"]}
def cost(page, act, frames: int) -> dict[str, float]:
    page.evaluate(TAKEN)
    before = spent(page)
    act()
    after = spent(page)
    return {key: value / frames for key, value in {
        **{key: after[key] - before[key] for key in before},
        **page.evaluate(TAKEN),
    }.items()}
def within(page, kind: str, name: str, act, frames: int) -> None:
    ck.wire(page).send("Emulation.setCPUThrottlingRate", {"rate": SLOWED})
    for _ in range(TRIES):
        got = cost(page, act, frames)
        over = {key: round(got[key], 1) for key, most in BUDGETS[name].items() if got[key] > most}
        if not over:
            break
    ck.wire(page).send("Emulation.setCPUThrottlingRate", {"rate": 1})
    DRIVE.check(not over, f"[{kind}] to {name} costs {over} a frame, over {BUDGETS[name]}")
def curl(page, down: float) -> list[ck.Spot]:
    return [ck.middle(page, -260 + at * 4, down + math.sin(at * 0.35) * 18) for at in range(120)]
@DRIVE.part(**kit.TABLET)
def ink(page) -> None:
    page.evaluate(COUNTING)
    ck.wire(page).send("Performance.enable")
    dense = handwriting(794, 1123 + 24)
    sheets = [
        {"id": f"p{at}", "type": "group", "label": f"Page {at + 1}", "x": 0, "y": at * 1147, "width": 794, "height": 1123}
        for at in range(8)
    ]
    for kind in ("pages", "canvas"):
        own = {"pages": [{"id": one["id"], "paper": "a4", "pattern": "blank"} for one in sheets]} if kind == "pages" else {}
        plane = {"nodes": sheets if kind == "pages" else [], "edges": [], "orden": {"version": 1, "ink": dense, **own}}
        page.evaluate(ck.WRITE, [f"Dense.{kind}", json.dumps(plane)])
        ck.ready(DRIVE, page, kind)
        if kind == "canvas":
            page.locator('.cluster:visible button[aria-label="Actual size"]').tap()
            page.locator('.cluster:visible button[aria-label="Actual size"]').wait_for(state="detached")
            ck.surface(page).focus()
        ck.still(DRIVE, page)
        page.keyboard.press("d")
        saved(page, kind, "first", curl(page, 120))
        for down in (-120, 0):
            line = curl(page, down)
            within(page, kind, "write", lambda line=line: ck.pen(page, *line), len(line))
        ck.keeps(DRIVE, page, f"plane.orden.ink.length >= {len(dense) + 3}", f"[{kind}] every stroke, the new ones with them")
        page.keyboard.press("e")
        row = [ck.middle(page, x, -200) for x in range(-240, 240, 8)]
        within(page, kind, "rub", lambda row=row: ck.pen(page, *row), len(row))
        saved(page, kind, "next", row)
        page.keyboard.press("v")
        up, low = ck.middle(page, 0, 200), ck.middle(page, 0, -200)
        within(page, kind, "pan", lambda up=up, low=low: ck.fingers(page, (up, low), steps=STEPS), STEPS)
        near, far = (ck.middle(page, -60), ck.middle(page, -260)), (ck.middle(page, 60), ck.middle(page, 260))
        within(page, kind, "pinch", lambda near=near, far=far: ck.fingers(page, near, far, steps=STEPS), STEPS)
def saved(page, kind: str, which: str, line: list[ck.Spot]) -> None:
    ck.wire(page).send("Emulation.setCPUThrottlingRate", {"rate": SLOWED})
    page.evaluate(TAKEN)
    ck.pen(page, *line)
    DRIVE.wait_for(page, "!window.ordenApp.workspace.active.dirty", f"[{kind}] the notebook saved by itself", 30)
    longest = page.evaluate(TAKEN)["longest"]
    ck.wire(page).send("Emulation.setCPUThrottlingRate", {"rate": 1})
    print(f"  [{kind}] the {which} save held the pen up for {longest:.0f} ms")
    DRIVE.check(longest <= SAVE, f"[{kind}] the {which} save held the pen up for {longest:.0f} ms")
@DRIVE.part(**kit.DESK)
def panned(page) -> None:
    pick = random.Random(7)
    cards = [ck.card(f"c{at}", f"**Card {at}** with words", at % 5 * 300 - 700, at // 5 * 180 - 300, 240, 90) for at in range(20)]
    edges = [
        {"id": f"e{at}", "fromNode": a["id"], "toNode": b["id"], "toEnd": "arrow"}
        for at, (a, b) in enumerate(pick.sample(cards, 2) for _ in range(40))
    ]
    ck.board(DRIVE, page, *cards, edges=edges)
    ck.still(DRIVE, page)
    page.keyboard.press("h")
    page.evaluate(CHANGES)
    ck.drag(page, ck.middle(page), ck.middle(page, -400, -120), steps=60)
    changed = page.evaluate("() => window.__changed") / 60
    DRIVE.check(changed <= 16, f"panning changed {changed:.0f} things a frame; only the plane should move")
def restyled(raw: bytes) -> int:
    told = json.loads(raw)
    events = told["traceEvents"] if isinstance(told, dict) else told
    end = next(one["ts"] for one in events if one["name"] == "rolled")
    return sum(
        one["args"].get("elementCount", 0) for one in events
        if one["name"] == "UpdateLayoutTree" and one.get("ph") == "X" and one["ts"] < end
    )
@DRIVE.part(**kit.DESK)
def words(page) -> None:
    line = "the kestrel hangs above the field"
    seen: dict[tuple[int, str], dict[str, Any]] = {}
    for count in (10, 200):
        ck.paper(DRIVE, page, kit.pdf([[f"{line} {at}" for at in range(48)]] * count), f"Words {count}", 1)
        for what, step, zoom in (("scroll", 40, False), ("zoom", 30, True)):
            DRIVE.wait_for(page, WORDED, "the words of every page in sight", 30)
            ck.still(DRIVE, page)
            tracer = page.context.browser
            tracer.start_tracing(page=page, categories=["devtools.timeline", "blink.user_timing"])
            rolled = page.evaluate(ROLL, [120, step, zoom])
            styled = restyled(tracer.stop_tracing()) / 120
            seen[count, what] = rolled
            DRIVE.check(not rolled["words"], f"to {what} {count} pages laid out {rolled['words']} words while they went past")
            DRIVE.check(styled < 100, f"to {what} {count} pages styled {styled:.0f} elements a frame")
    for what in ("scroll", "zoom"):
        few, many = seen[10, what]["sheets"], seen[200, what]["sheets"]
        DRIVE.check(many <= max(4, few * 1.5), f"with 200 pages {many} are drawn at once to {what}, with 10 only {few}")
def filled(kind: str, sheets: int, strokes: int) -> dict[str, Any]:
    nodes, own, bare, ink = [], [], [], []
    for sheet in range(sheets):
        top, under = sheet * 1163, {"x": -397, "y": sheet * 1163, "width": 794, "height": 1123}
        if kind != "canvas":
            shown = {"type": "file", "file": "Thick.pdf", "subpath": f"#page={sheet + 1}"} if kind == "pdf" else {"type": "group", "label": f"Page {sheet + 1}"}
            nodes.append({"id": f"p{sheet}", **shown, **under})
            own.append({"id": f"p{sheet}", "paper": "a4", "pattern": "blank"})
        nodes.append(ck.card(f"b{sheet}", f"A box with **words** {sheet}", -350, top + 1000, 200, 50))
        bare.append(f"b{sheet}")
        for at in range(strokes):
            x, y = -340 + at % 40 * 16, top + 700 + at // 40 * 30
            ink.append({"id": f"s{sheet}-{at}", "tool": "pen", "color": "ink", "size": 2, "points": [x, y, 0.5, 0, 0, 0, x + 9, y + 9, 0.5, 0, 0, 9]})
    return {"nodes": nodes, "edges": [], "orden": {"version": 1, "words": bare, "ink": ink, **({} if kind == "canvas" else {"pages": own})}}
def letter(page, kind: str) -> dict[str, float]:
    painted = "() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(performance.mark('rolled')))))"
    wire, tracer = ck.wire(page), page.context.browser
    DRIVE.wait_for(page, "!window.ordenApp.workspace.active.dirty", f"[{kind}] the words saved", 30)
    wire.send("Profiler.enable")
    wire.send("Profiler.startPreciseCoverage", {"callCount": True, "detailed": False})
    page.keyboard.type(TYPED)
    page.evaluate(painted)
    called = wire.send("Profiler.takePreciseCoverage")["result"]
    wire.send("Profiler.disable")
    tracer.start_tracing(page=page, categories=["devtools.timeline", "blink.user_timing"])
    page.keyboard.type(TYPED)
    page.evaluate(painted)
    return {
        "styled": restyled(tracer.stop_tracing()) / len(TYPED),
        "called": sum(each["ranges"][0]["count"] for one in called for each in one["functions"]) / len(TYPED),
    }
@DRIVE.part(**kit.DESK)
def typed(page) -> None:
    kit.put(page, page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '') + '/Thick.pdf'"), kit.pdf([["the wind"]] * 24), "application/pdf")
    for kind in ("pdf", "pages", "canvas"):
        seen: dict[int, dict[str, float]] = {}
        for sheets, strokes in ((4, 1), (24, 200)):
            tab = "canvas" if kind == "canvas" else "pages"
            page.evaluate(ck.WRITE, [f"Typed {kind} {sheets}.{tab}", json.dumps(filled(kind, sheets, strokes))])
            ck.ready(DRIVE, page, tab)
            ck.still(DRIVE, page)
            page.keyboard.press("w")
            page.mouse.click(*ck.middle(page, -120, -60))
            page.locator(".node.editing .cm-content:visible").wait_for()
            page.keyboard.type("wind ")
            tries = [letter(page, kind) for _ in range(TRIES)]
            seen[sheets] = {what: min(one[what] for one in tries) for what in tries[0]}
        few, many = seen[4], seen[24]
        print(f"  [{kind}] a letter in a box: {few} with little around it, {many} with much")
        DRIVE.check(many["styled"] < 300, f"[{kind}] a letter in a box styled {many['styled']:.0f} elements")
        DRIVE.check(many["called"] - few["called"] < 24 * 200, f"[{kind}] a letter in a box called {many['called'] - few['called']:.0f} more functions beside 4800 strokes")
raise SystemExit(DRIVE.play("the pen, the eraser, the scroll and the zoom keep to their budgets however much is on the page"))
