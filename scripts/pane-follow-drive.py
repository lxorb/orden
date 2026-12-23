from __future__ import annotations
import json
import time
from native_app import Driven, Hand, box, middle, run, to_screen

PAGE = b"<!doctype html><title>followed</title><body style='margin:0;height:100vh;background:#ffe'>a page in the right pane"
STAGE = """
const ws = orden.workspace
ws.openBlank('Note', '# Note' + String.fromCharCode(10, 10) + 'Words in the left pane')
const left = ws.panes.focusedId
const web = ws.openPage(%s)
const right = ws.panes.split('row', left)
if (!right) return null
ws.moveTab(web, right.id)
ws.activate(web)
ws.focusPane(left)
return { left, right: right.id, web }
"""
PANE = "const b = document.querySelector('[data-pane=\"%s\"]')?.getBoundingClientRect(); return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null"
def walk(app: Driven, _: object) -> None:
    app.start()
    stage = app.eval(STAGE % json.dumps(app.site(PAGE).url))
    if not isinstance(stage, dict):
        raise SystemExit(f"no note beside a page: {stage}")
    box(app, stage["web"])
    app.eval("if (!orden.workspace.device.paneFollowsPointer) orden.workspace.device.followPointer(true); return true")
    hand = Hand()
    at = to_screen(app)
    left, right = (at(*middle(app.eval(PANE % stage[side]))) for side in ("left", "right"))
    def went(start: tuple[float, float], end: tuple[float, float], pane: str, what: str) -> None:
        hand.glide(start, end)
        began = time.monotonic()
        followed = app.until(f"return orden.workspace.panes.focusedId === {json.dumps(pane)}", 2, 0.05) is True
        print(f"{what}: its pane active: {followed}, after {(time.monotonic() - began) * 1000:.0f} ms", flush=True)
        if not followed:
            app.wrong.append(f"{what} did not make its pane active")
    for turn in range(1, 4):
        app.front()
        went(left, left, stage["left"], f"turn {turn}: the pointer on the note")
        went(left, right, stage["right"], f"turn {turn}: the pointer from the note onto the page")
        went(right, left, stage["left"], f"turn {turn}: the pointer from the page back onto the note")
if __name__ == "__main__":
    run(walk)
