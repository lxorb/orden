from __future__ import annotations
import time
from native_app import Driven, Hand, box, middle, run, to_screen

PAGE = b"""<!doctype html><title>edges</title>
<body style="margin:0;height:100vh;font:24px sans-serif">a page from edge to edge</body>"""
PEEKS = "!!document.querySelector('.column.peek')"
BAR = "!!document.querySelector('.bar.shown[data-covers]')"
FILLED = "!!document.querySelector('.bar[data-covers]') && Math.abs(orden.pages.each().find(([, one]) => one.shown)[1].stance.hole.getBoundingClientRect().width - innerWidth) < 2"
STAYS = 1.0
def walk(app: Driven, _: object) -> None:
    app.start()
    tab = app.opened(app.site(PAGE).url)
    box(app, tab)
    app.eval("if (orden.workspace.panel) orden.workspace.toggleSidebar('left'); return true")
    if app.until("return orden.pages.each().find(([, one]) => one.shown)[1].stance.hole.getBoundingClientRect().x < 1") is not True:
        raise SystemExit(f"the page never reached the window's left edge: {box(app, tab)}")
    hand = Hand()
    def reached(edge: str, x: float | None, y: float | None, shown: str, what: str) -> None:
        app.front()
        at = to_screen(app)
        inside = middle(box(app, tab))
        there = (inside[0] if x is None else x, inside[1] if y is None else y)
        hand.move(*at(*inside))
        time.sleep(STAYS)
        if app.eval(shown) is True:
            app.wrong.append(f"{what} came out with the pointer in the middle of the page")
        hand.glide(at(*inside), at(*there), 8)
        came = app.until(shown, 4) is True
        print(f"{edge} edge: {what} came out: {came}", flush=True)
        if not came:
            app.wrong.append(f"the pointer at the {edge} edge over a web page did not bring out {what}")
        hand.glide(at(*there), at(*inside), 8)
        if app.until(f"return !({shown})", 10) is not True:
            app.wrong.append(f"{what} stayed when the pointer went back into the page")
    reached("left", 1, None, PEEKS, "the shut sidebar")
    app.eval("orden.workspace.panes.fills = orden.workspace.panes.focusedId; return true")
    if app.until(FILLED) is not True:
        raise SystemExit("the page never filled the window")
    reached("top", None, 1, BAR, "the full window's bar")
if __name__ == "__main__":
    run(walk)
