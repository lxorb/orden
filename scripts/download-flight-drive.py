from __future__ import annotations
import argparse
import importlib
import json
import pathlib
import sys
import time
import mss
from PIL import Image

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
keys = importlib.import_module("parity-keys-drive")
from native_app import Driven, box, run  # noqa: E402

WATCH = """
window.__flights = 0
window.__flightWatch?.disconnect()
window.__flightWatch = new MutationObserver((records) => {
  for (const one of records) for (const node of one.addedNodes) if (node.dataset && 'flight' in node.dataset) window.__flights += 1
})
window.__flightWatch.observe(document.body, { childList: true })
window.__cutMost = 0
const until = performance.now() + 2000
const look = () => {
  for (const [, page] of orden.pages.each()) {
    const cut = page.sent && page.sent.cut
    for (const one of (cut && cut.hollows) || []) window.__cutMost = Math.max(window.__cutMost, Math.round(one.width * one.height))
  }
  if (performance.now() < until) requestAnimationFrame(look)
}
requestAnimationFrame(look)
return true
"""
LOOKS = 1.6
STEP = 12
CONTROLS = (12, 12, 352, 476)
ICON_AREA = 2 * (28 + 2 * 26) ** 2
def region(drive: keys.Drive) -> dict[str, int] | None:
    pane = drive.pane()
    if not isinstance(pane, dict):
        return None
    left, top = drive.in_page(4, 4)
    right, bottom = drive.screen.at(pane["x"] + pane["width"] - 4, pane["y"] + pane["height"] - 4)
    if right - left < STEP or bottom - top < STEP:
        return None
    controls = [*drive.in_page(*CONTROLS[:2]), *drive.in_page(*CONTROLS[2:])]
    return {"left": round(left), "top": round(top), "width": round(right - left), "height": round(bottom - top), "controls": [round(one) for one in controls]}
def holes(grab, area: dict[str, object]) -> list[list[int]]:
    box = {key: area[key] for key in ("left", "top", "width", "height")}
    shot = grab.grab(box)
    image = Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")
    x0, y0, x1, y1 = area["controls"]
    found = []
    for y in range(0, image.height, STEP):
        for x in range(0, image.width, STEP):
            at = [box["left"] + x, box["top"] + y]
            if x0 <= at[0] <= x1 and y0 <= at[1] <= y1:
                continue
            if not keys.near(image.getpixel((x, y)), keys.MAGENTA, 60):
                found.append(at)
    return found
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--times", type=int, default=5)
def walk(app: Driven, args: argparse.Namespace) -> None:
    keys.prepared(app, args.out)
    app.moving()
    keys.begun(app)
    url = app.site(keys.answer, keys.HEARD).url + "keys"
    rows: list[dict[str, object]] = []
    grab = mss.mss()
    drive = keys.Drive(app, app.pid, url, args.out)
    tab = app.opened(url + "?main")
    drive.ids = {"web": tab}
    box(app, tab)
    time.sleep(2)
    app.front()
    for time_ in range(args.times):
        drive.js(f"orden.workspace.activate({json.dumps(tab)}); return true")
        time.sleep(0.8)
        drive.page_box()
        if not drive.focus_page():
            rows.append({"time": time_, "ok": None, "why": "the page could not be given the keyboard by a click"})
            continue
        area = region(drive)
        if area is None:
            rows.append({"time": time_, "ok": None, "why": "the page has no place"})
            continue
        before = holes(grab, area)
        drive.js(WATCH)
        drive.keys.click(*drive.in_page(99, 384))
        frames, worst = 0, []
        stop = time.monotonic() + LOOKS
        while time.monotonic() < stop:
            found = holes(grab, area)
            frames += 1
            if len(found) > len(worst):
                worst = found
                drive.screen.shot().save(args.out / f"worst-{time_}.png")
        flights = drive.js("return window.__flights")
        cut_most = drive.js("return window.__cutMost")
        one = {"time": time_, "flights": flights, "largest hollow cut for it": cut_most, "frames": frames, "page off before": len(before), "page off at worst": len(worst), "first off": worst[:6]}
        small = isinstance(cut_most, (int, float)) and cut_most <= ICON_AREA
        ok = None if not flights else (len(worst) == 0 and len(before) == 0 and small)
        why = "" if flights else "no flight was seen, so nothing was measured"
        rows.append({**one, "ok": ok, "why": why})
        print(f"a download's flight over a live page leaves the page whole: {json.dumps(rows[-1])}", flush=True)
        time.sleep(1.0)
    (args.out / "results.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    app.wrong += [f"a download's flight cut the page: {json.dumps(one)}" for one in rows if one["ok"] is False]
    if all(one["ok"] is None for one in rows):
        app.wrong.append("no flight was ever seen over the page")
if __name__ == "__main__":
    run(walk, asked)
