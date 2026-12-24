from __future__ import annotations
import argparse
import ctypes
import json
import threading
from ctypes import wintypes
from typing import Any
from native_app import Driven, paced, run, waited
from probe_app import main_window, sized, user32

Box = tuple[int, int, int, int]
HOLE = """
  const hole = document.querySelector('.hole')?.getBoundingClientRect()
  return hole ? { hole: [hole.x, hole.y, hole.width, hole.height], scale: devicePixelRatio, fills: orden.workspace.panes.fills } : null
"""
def rect_of(hwnd: int) -> Box:
    box = wintypes.RECT()
    user32.GetWindowRect(wintypes.HWND(hwnd), ctypes.byref(box))
    return box.left, box.top, box.right, box.bottom
def content_of(hwnd: int) -> Box:
    box, corner = wintypes.RECT(), wintypes.POINT(0, 0)
    user32.GetClientRect(wintypes.HWND(hwnd), ctypes.byref(box))
    user32.ClientToScreen(wintypes.HWND(hwnd), ctypes.byref(corner))
    return corner.x, corner.y, corner.x + box.right, corner.y + box.bottom
def shown_in(window: int) -> list[int]:
    found: list[int] = []
    def each(child: int, _lparam: int) -> bool:
        name = ctypes.create_unicode_buffer(128)
        user32.GetClassNameW(wintypes.HWND(child), name, 128)
        if (user32.GetParent(wintypes.HWND(child)) or 0) == window and name.value in ("Chrome_WidgetWin_1", "CefBrowserWindow") and user32.IsWindowVisible(wintypes.HWND(child)):
            found.append(child)
        return True
    user32.EnumChildWindows(wintypes.HWND(window), ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(each), 0)
    return found
def area(hwnd: int) -> int:
    left, top, right, bottom = rect_of(hwnd)
    return (right - left) * (bottom - top)
def near(one: Box, other: Box) -> bool:
    return all(abs(a - b) <= 2 for a, b in zip(one, other, strict=True))
def walk(app: Driven, _args: argparse.Namespace) -> None:
    user32.GetParent.restype, user32.GetParent.argtypes = wintypes.HWND, [wintypes.HWND]
    app.start()
    app.space("Full window")
    window = main_window(app.pid)
    sized(window, 1280, 860)
    app.opened(app.site(b"<!doctype html><title>A page</title><body style='margin:0;height:3000px'>page").url)
    both = waited(lambda: found if len(found := shown_in(window)) == 2 else None, 60)
    if not both:
        raise SystemExit(f"the page never came up beside the app's own: {app.eval(HOLE)}, {shown_in(window)}")
    site = min(both, key=area)
    def hole() -> tuple[Box, dict[str, Any]]:
        said, content = app.eval(HOLE), content_of(window)
        if not isinstance(said, dict) or "hole" not in said:
            raise SystemExit(f"the app showed no place for the page: {said}")
        x, y, width, height = said["hole"]
        scale, left, top = said["scale"], content[0], content[1]
        return (left + round(x * scale), top + round(y * scale), left + round((x + width) * scale), top + round((y + height) * scale)), said
    if not waited(lambda: near(rect_of(site), hole()[0]), 20):
        app.wrong.append(f"before filling, the page {rect_of(site)} is not over its hole {hole()[0]}")
    before = rect_of(site)
    def fill() -> None:
        print(f"full-window: {json.dumps(app.answer('', verb='commands.run', args={'id': 'full-window'}))}", flush=True)
    asking = threading.Thread(target=fill)
    asking.start()
    seen = [before]
    for _ in paced(1000, 0.002):
        if (now := rect_of(site)) != seen[-1]:
            seen.append(now)
    asking.join()
    content, (filled, said) = content_of(window), hole()
    print(f"content {content}, the page's window on the way in: {seen}, {json.dumps(said)}", flush=True)
    if not said["fills"]:
        app.wrong.append("the palette's row did not fill the window")
    if not near(seen[-1], (content[0], filled[1], content[2], content[3])):
        app.wrong.append(f"filled, the page is {seen[-1]} rather than the content area under its bar, {content} from {filled[1]}")
    if len(seen) != 2:
        app.wrong.append(f"the page went through {len(seen) - 1} sizes on the way in, not one: {seen}")
    fill()
    if not waited(lambda: near(rect_of(site), before), 10):
        app.wrong.append(f"back, the page is {rect_of(site)} rather than where it was, {before}")
if __name__ == "__main__":
    run(walk)
