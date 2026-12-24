from __future__ import annotations
import argparse
import importlib
import json
import pathlib
import random
import sys
import threading
import time

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from native_app import Driven, run  # noqa: E402

MOST_GAP = 80
TRIES = 3
STALL = 25
MOST_CHANGES = 16
SIDES = ["top", "right", "bottom", "left"]
WATCH = (
    "(() => { const host = [...document.querySelectorAll('.canvas')].find((one) => one.getClientRects().length);"
    " const probe = { frames: [], changed: 0 }; window.__pan = probe;"
    " new MutationObserver((list) => { probe.changed += list.length }).observe(host, { subtree: true, childList: true, attributes: true, characterData: true });"
    " const tick = (at) => { probe.frames.push([at, probe.changed]); probe.changed = 0; requestAnimationFrame(tick) };"
    " requestAnimationFrame(tick); return true })()"
)
SINCE = (
    "((from) => { const frames = window.__pan.frames.filter(([at]) => at >= from); let gap = 0;"
    " for (let i = 1; i < frames.length; i++) gap = Math.max(gap, frames[i][0] - frames[i - 1][0]);"
    " let at = 0; for (let i = 1; i < frames.length; i++) if (frames[i][0] - frames[i - 1][0] >= gap) at = frames[i - 1][0];"
    " return { frames: frames.length, gap: Math.round(gap), most: Math.max(0, ...frames.map(([, c]) => c)), from: performance.timeOrigin + at } })(%s)"
)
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
def board() -> str:
    pick = random.Random(7)
    nodes, cards = [], []
    for group in range(3):
        gx, gy = group * 900 - 1100, (group % 2) * 200 - 400
        nodes.append({"id": f"g{group}", "type": "group", "label": f"Group {group}", "x": gx - 40, "y": gy - 60, "width": 760, "height": 860})
        for at in range(7 if group < 2 else 6):
            one = f"c{group}-{at}"
            cards.append(one)
            nodes.append({"id": one, "type": "text", "text": f"Card {group}.{at}", "x": gx + (at % 2) * 360, "y": gy + (at // 2) * 200, "width": 300, "height": 90})
    edges = []
    for at in range(40):
        a, b = pick.sample(cards, 2)
        edges.append({"id": f"e{at}", "fromNode": a, "toNode": b, "fromSide": pick.choice(SIDES), "toSide": pick.choice(SIDES), "toEnd": "arrow"})
    return json.dumps({"nodes": nodes, "edges": edges})
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    ink = importlib.import_module("ink-black-drive")
    app.start()
    board_at = app.written(pathlib.Path(app.space("Pan")) / "Pan board.canvas", board())
    app.eval(f"await orden.workspace.openEntry({json.dumps(board_at)}, {{ activate: true }}); return true", 60)
    drive = ink.Drive(app, args.out)
    hand = drive.hand
    box = app.until(
        "return (() => { const r = [...document.querySelectorAll('.canvas')].find((one) => one.getClientRects().length)?.getBoundingClientRect();"
        " return r && document.querySelector('.canvas .node') ? { x: r.x, y: r.y, width: r.width, height: r.height } : null })()"
    )
    if not isinstance(box, dict):
        raise SystemExit(f"the canvas never showed: {box}")
    cards = app.eval("document.querySelectorAll('.canvas .node').length")
    app.eval("[...document.querySelectorAll('.canvas')].find((one) => one.getClientRects().length).dispatchEvent(new KeyboardEvent('keydown', { key: 'h', code: 'KeyH', bubbles: true }))")
    time.sleep(0.3)
    app.eval(WATCH)
    app.eval("(() => { window.__moves = 0; addEventListener('pointermove', () => { window.__moves += 1 }, { capture: true, passive: true }); return true })()")
    start = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    stalls = Stalls()
    for tried in range(1, TRIES + 1):
        sign = 1 if tried % 2 else -1
        hand.move(*drive.screen(*start))
        time.sleep(0.2)
        hand.press(True)
        time.sleep(0.1)
        began = app.eval("performance.now()")
        for step in range(1, 61):
            hand.move(*drive.screen(start[0] - sign * step * 10, start[1] - sign * step * 3))
            time.sleep(0.016)
        seen = app.eval(SINCE % began)
        hand.press(False)
        print(f"panning {cards} nodes and 40 arrows: {seen}", flush=True)
        if not isinstance(seen, dict) or seen.get("gap", 0) <= MOST_GAP or not seen.get("from"):
            break
        frozen = stalls.within(seen["from"], seen["from"] + seen["gap"])
        if frozen < seen["gap"] - MOST_GAP:
            break
        print(f"::notice::the runner itself stood still {frozen:.0f} ms of the {seen['gap']} ms gap, so the pan is tried again", flush=True)
        time.sleep(1)
    if app.eval("window.__moves") == 0:
        print("::notice::no pointer move reached the app on this machine, so the pan was not measured", flush=True)
    elif not isinstance(seen, dict) or seen.get("frames", 0) < 20:
        app.wrong.append(f"the pan was not measured: {seen}")
    else:
        if seen["gap"] > MOST_GAP:
            app.wrong.append(f"panning left a {seen['gap']} ms gap between frames")
        if seen["most"] > MOST_CHANGES:
            app.wrong.append(f"panning changed {seen['most']} things in one frame")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
