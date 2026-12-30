from __future__ import annotations
import functools
import json
import math
from collections.abc import Sequence
from typing import Any
from harness import Drive
import kit

Spot = tuple[float, float]
WRITE = """async ([name, text]) => {
  const ws = window.ordenApp.workspace
  const path = `${ws.activeSpace.root.replace(/\\/+$/, '')}/${name}`
  await (await window.ordenApp.tasks()).writeFile(path, text)
  await ws.loadTree()
  await ws.openEntry(path, { activate: true })
}"""
MAKE = """async (name) => {
  const ws = window.ordenApp.workspace
  await ws.createPages(ws.activeSpace.root, name)
}"""
SAVED = """async () => {
  const ws = window.ordenApp.workspace
  await ws.writeNow()
  return JSON.parse(await ws.noteText(ws.active.path))
}"""
PRINTS = """() => {
  const own = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc')
  window.__printed = ''
  Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
    configurable: true,
    set(text) { window.__printed = String(text); own.set.call(this, '<p>') },
  })
}"""
def card(id: str, text: str, x: float, y: float, width: float = 200, height: float = 100) -> dict[str, Any]:  # noqa: A002
    return {"id": id, "type": "text", "text": text, "x": x, "y": y, "width": width, "height": height}
def surface(page: Any) -> Any:
    return page.locator(".canvas:visible, .pages:visible").first
def middle(page: Any, dx: float = 0, dy: float = 0) -> Spot:
    box = surface(page).bounding_box()
    return box["x"] + box["width"] / 2 + dx, box["y"] + box["height"] / 2 + dy
def ready(drive: Drive, page: Any, kind: str) -> None:
    drive.wait_for(page, f"window.ordenApp.workspace.active?.kind === '{kind}'", f"the {kind} tab")
    page.locator(f".{kind}:visible .cluster").first.wait_for()
    surface(page).focus()
    page.keyboard.press("v")
    drive.settled(page)
def board(drive: Drive, page: Any, *nodes: dict[str, Any], name: str = "Board", edges: Sequence[Any] = (), **more: Any) -> None:
    drive.wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    page.evaluate(WRITE, [f"{name}.canvas", json.dumps({"nodes": nodes, "edges": list(edges), **more})])
    ready(drive, page, "canvas")
def notebook(drive: Drive, page: Any, name: str = "Book") -> None:
    page.evaluate(MAKE, f"{name}.pages")
    ready(drive, page, "pages")
def paper(drive: Drive, page: Any, data: bytes, name: str = "paper", at: int | None = None) -> None:
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    kit.put(page, f"{root}/{name}.pdf", data, "application/pdf")
    page.evaluate("([path, at]) => window.ordenApp.workspace.openPdf(path, at)", [f"{root}/{name}.pdf", at])
    page.locator(".pages:visible .sheet canvas.there").first.wait_for(timeout=60000)
def saved(page: Any) -> Any:
    return page.evaluate(SAVED)
def keeps(drive: Drive, page: Any, holds: str, what: str, patience: float = 10) -> bool:
    return drive.waited(page, f"async () => {{ const plane = await ({SAVED})(); return {holds} }}", what, patience)
def strokes(drive: Drive, page: Any, count: int, what: str) -> bool:
    return keeps(drive, page, f"(plane.orden?.ink ?? []).length === {count}", what)
def camera(page: Any) -> dict[str, float]:
    drawn = page.evaluate(
        """() => {
          const plane = [...document.querySelectorAll('.canvas .plane, .pages .column')]
            .find((one) => one.getClientRects().length)
          const turned = new DOMMatrix(getComputedStyle(plane).transform)
          const { scrollLeft = 0, scrollTop = 0 } = plane.closest('.glass') ?? {}
          return { x: turned.e - scrollLeft, y: turned.f - scrollTop, scale: turned.a }
        }"""
    )
    return {name: round(value, 4) for name, value in drawn.items()}
def still(drive: Drive, page: Any) -> dict[str, float]:
    drive.wait_for(
        page,
        """async () => {
          const look = () => [...document.querySelectorAll('.canvas .plane, .pages .column')]
            .filter((one) => one.getClientRects().length)
            .map((one) => one.style.transform + one.closest('.glass')?.scrollTop).join()
          const was = look()
          await new Promise((done) => setTimeout(done, 300))
          return look() === was
        }""",
        "the view to come to rest",
    )
    return camera(page)
def node(page: Any, id: str) -> dict[str, float]:  # noqa: A002
    found = page.locator(f'.node[data-id="{id}"]:visible').first
    found.wait_for()
    return found.bounding_box()
def drag(page: Any, *way: Spot, button: str = "left", steps: int = 10) -> None:
    page.mouse.move(*way[0])
    page.mouse.down(button=button)
    for one in way[1:]:
        page.mouse.move(*one, steps=steps)
    page.mouse.up(button=button)
@functools.cache
def wire(page: Any) -> Any:
    return page.context.new_cdp_session(page)
def nib(page: Any, kind: str, at: Spot, held: int = 0) -> None:
    button = "none" if kind == "mouseMoved" and not held else "right" if held & 2 else "left"
    wire(page).send(
        "Input.dispatchMouseEvent",
        {"type": kind, "x": at[0], "y": at[1], "button": button, "buttons": 0 if kind == "mouseReleased" else held,
         "clickCount": 1, "pointerType": "pen", "force": 0.5 if held else 0},
    )
def pen(page: Any, *way: Spot, held: bool = False) -> None:
    buttons = 2 if held else 1
    nib(page, "mouseMoved", way[0])
    nib(page, "mousePressed", way[0], buttons)
    for was, now in zip(way, way[1:]):
        far = max(1, math.ceil(math.dist(was, now) / 8))
        for step in range(1, far + 1):
            nib(page, "mouseMoved", (was[0] + (now[0] - was[0]) * step / far, was[1] + (now[1] - was[1]) * step / far), buttons)
    nib(page, "mouseReleased", way[-1], buttons)
def click(page: Any, kind: str, at: Spot) -> None:
    held = {"type": kind, "x": at[0], "y": at[1], "button": "left", "buttons": 0 if kind == "mouseReleased" else 1, "clickCount": 1}
    wire(page).send("Input.dispatchMouseEvent", held)
def touch(page: Any, kind: str, *fingers: Spot) -> None:
    points = [{"x": x, "y": y, "id": at, "radiusX": 8, "radiusY": 8} for at, (x, y) in enumerate(fingers)]
    wire(page).send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
def fingers(page: Any, *ways: tuple[Spot, Spot], steps: int = 12, rest: int = 0) -> None:
    for down in range(1, len(ways) + 1):
        touch(page, "touchStart", *(start for start, _ in ways[:down]))
    for step in range(1, steps + rest + 1):
        far = min(step / steps, 1)
        touch(page, "touchMove", *((a[0] + (b[0] - a[0]) * far, a[1] + (b[1] - a[1]) * far) for a, b in ways))
        page.evaluate("() => new Promise((done) => requestAnimationFrame(() => done()))")
    touch(page, "touchEnd")
def printed(drive: Drive, page: Any) -> str:
    page.evaluate(PRINTS)
    surface(page).focus()
    page.keyboard.press("Control+p")
    return str(drive.wait_for(page, "window.__printed", "the sheets to reach the printer"))
