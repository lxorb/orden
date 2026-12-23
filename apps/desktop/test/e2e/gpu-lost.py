import base64
import io
import json
import os
import signal
import sys
from collections.abc import Callable
from PIL import Image, ImageChops
from playwright.sync_api import Browser, Page
from harness import ROOT, Drive

sys.path.insert(0, str(ROOT / "scripts"))
from heavy_paper import heavy_paper  # noqa: E402
NEEDS = ("chromium",)
DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
CARD = (
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-gpu-rasterization",
)
BACK = 3000
MOST_OFF = 0.02
LEAST_DRAWN = 0.0003
SEED = """
async ({ path, data }) => {
  const open = indexedDB.open('orden')
  const db = await new Promise((resolve, reject) => {
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  const made = Date.now()
  await new Promise((resolve, reject) => {
    const write = db.transaction(['assets', 'stats'], 'readwrite')
    write.objectStore('assets').put({ path, type: 'application/pdf', data, modified: made })
    write.objectStore('stats').put({ path, modified: made, created: made })
    write.oncomplete = () => resolve()
    write.onerror = () => reject(write.error)
  })
  await window.ordenApp.workspace.loadTree()
  return window.ordenApp.workspace.files.some((one) => one.path === path)
}
"""
WRITE = (
    "async ([path, text]) => { const ws = window.ordenApp.workspace;"
    " await window.ordenApp.tasks().then((t) => t.writeFile(path, text));"
    " await ws.loadTree(); await ws.openEntry(path, { activate: true }) }"
)
THUMBS = """
() => {
  const thumbs = [...document.querySelectorAll('li[data-id] canvas')]
  return thumbs.length === 2 && thumbs.every((one) => one.getContext('2d').getImageData(one.width / 2, one.height / 2, 1, 1).data[3] > 0)
}
""".strip()
def stroke(name: str, tool: str, y: int) -> dict:
    points = [value for at in range(40) for value in (at * 8 - 160, y + (at % 8) * 4, 0.6, 0, 0, at * 8)]
    return {"id": name, "tool": tool, "color": "1", "size": 8, "points": points}
def inked() -> dict:
    return {"nodes": [], "edges": [], "orden": {"ink": [stroke("a", "pen", -120), stroke("b", "pencil", 0), stroke("c", "highlighter", 120)]}}
def crowded() -> dict:
    return {"nodes": [{"id": f"n{at}", "type": "text", "text": f"Card {at}", "x": at % 25 * 40, "y": at // 25 * 40, "width": 30, "height": 30} for at in range(500)], "edges": []}
def held() -> dict:
    return {"nodes": [{"id": "p", "type": "file", "file": "Heavy.pdf", "x": 0, "y": 0, "width": 420, "height": 594}], "edges": []}
def off(one: Image.Image, other: Image.Image) -> float:
    changed = ImageChops.difference(one, other).convert("L").point(lambda value: 255 if value > 24 else 0)
    return changed.histogram()[255] / (one.width * one.height)
def killed(browser: Browser) -> None:
    cdp = browser.new_browser_cdp_session()
    for one in cdp.send("SystemInfo.getProcessInfo")["processInfo"]:
        if one["type"] == "GPU":
            os.kill(one["id"], signal.SIGKILL)
    cdp.detach()
def view_of(page: Page, selector: str) -> Callable[[], Image.Image]:
    box = page.locator(f"{selector}:visible").first.bounding_box()
    assert box
    return lambda: Image.open(io.BytesIO(page.screenshot(clip=box))).convert("RGB")
def still(page: Page, look: Callable[[], Image.Image]) -> Image.Image:
    was = look()
    for _ in range(30):
        page.wait_for_timeout(400)
        now = look()
        if off(was, now) == 0:
            return now
        was = now
    return was
def kept(page: Page, name: str, selector: str) -> None:
    look = view_of(page, selector)
    before = still(page, look)
    ground = Image.new("RGB", before.size, before.getpixel((before.width - 3, before.height // 2)))
    drawn = off(before, ground)
    if drawn < LEAST_DRAWN:
        wrong(f"[{name}] nothing was drawn to lose")
        return
    killed(page.context.browser)
    page.wait_for_timeout(BACK)
    after = still(page, look)
    gone = off(before, after) / drawn
    if gone > MOST_OFF:
        before.save(DRIVE.shots / f"{name}-before.png")
        after.save(DRIVE.shots / f"{name}-after.png")
        wrong(f"[{name}] {gone:.1%} of what was drawn is not as it was before the GPU process died")
    else:
        say(f"ok   [{name}] drawn again after the GPU process died")
def board(page: Page, root: str, made: dict) -> None:
    page.evaluate(WRITE, [f"{root}/Board.canvas", json.dumps(made)])
    page.locator(".canvas:visible").first.wait_for()
    page.wait_for_timeout(600)
def ink(page: Page, root: str) -> None:
    board(page, root, inked())
    kept(page, "ink", ".canvas")
def crowd(page: Page, root: str) -> None:
    board(page, root, crowded())
    page.locator("canvas[data-far]").first.wait_for()
    kept(page, "far", ".canvas")
def card(page: Page, root: str) -> None:
    board(page, root, held())
    wait_for(page, "document.querySelector('.canvas .pdf canvas')?.width > 1", "the PDF card")
    kept(page, "card", ".canvas")
def notebook(page: Page, root: str) -> None:
    page.evaluate("(path) => { void window.ordenApp.workspace.openPdf(path, 1) }", f"{root}/Heavy.pdf")
    wait_for(page, "document.querySelector('.pages .sheet canvas.there')?.width > 1", "the notebook", 60)
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    wait_for(page, f"({THUMBS})()", "the pages in the sidebar")
    kept(page, "notebook", "body")
def embedded(page: Page, root: str) -> None:
    page.evaluate(WRITE, [f"{root}/Embeds.md", "# Embeds\n\n![[Heavy.pdf]]\n"])
    page.reload()
    DRIVE.ready(page)
    page.locator(".embed-sheet canvas").first.wait_for()
    kept(page, "embed", ".embed-sheet canvas")
def graph(page: Page, root: str) -> None:
    DRIVE.seed(page, *(f"# Bird {at}\n\n[[Bird {(at + 1) % 12}]] [[Bird {(at + 5) % 12}]]" for at in range(12)))
    page.evaluate("() => window.ordenApp.workspace.openGraph()")
    page.locator(".graph canvas").first.wait_for()
    page.wait_for_timeout(1500)
    kept(page, "graph", ".graph canvas")
def midstroke(page: Page, root: str) -> None:
    board(page, root, inked())
    box = page.locator(".canvas:visible").first.bounding_box()
    assert box
    page.locator(".cluster:visible button.pen").first.click()
    x, y = box["x"] + box["width"] / 2 - 150, box["y"] + box["height"] / 2 + 60
    look = view_of(page, ".canvas")
    page.mouse.move(x, y)
    page.mouse.down()
    for step in range(1, 11):
        page.mouse.move(x + step * 8, y)
        page.wait_for_timeout(15)
    before = still(page, look)
    killed(page.context.browser)
    page.wait_for_timeout(BACK)
    if (gone := off(before, look())) > LEAST_DRAWN:
        look().save(DRIVE.shots / "midstroke-after.png")
        wrong(f"[midstroke] with the pen still down {gone:.1%} is not what it was before the GPU process died")
    for step in range(11, 21):
        page.mouse.move(x + step * 8, y)
        page.wait_for_timeout(15)
    page.mouse.up()
    page.wait_for_timeout(1500)
    strokes = page.evaluate("() => JSON.parse(window.ordenApp.workspace.active.doc).orden.ink")
    last = strokes[-1]["points"][0::6]
    if len(strokes) != 4 or max(last) - min(last) < 150:
        wrong(f"[midstroke] {len(strokes)} strokes are written, the last {max(last) - min(last):.0f} long")
    else:
        say("ok   [midstroke] the stroke under the pen went on and was written whole")
def drive(play) -> None:
    DRIVE.shots.mkdir(parents=True, exist_ok=True)
    pdf = base64.b64encode(heavy_paper()).decode("ascii")
    for view in (ink, crowd, card, notebook, embedded, graph, midstroke):
        browser = DRIVE.browser(play, args=list(CARD))
        page = DRIVE.page(browser, viewport={"width": 1440, "height": 960}, device_scale_factor=2)
        page.add_init_script("localStorage.setItem('orden:pens', '{\"straighten\":false}')")
        DRIVE.open(page)
        wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
        root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
        if not page.evaluate(SEED, {"path": f"{root}/Heavy.pdf", "data": pdf}):
            raise SystemExit("the PDF never reached the space")
        view(page, root)
        browser.close()
raise SystemExit(DRIVE.run(drive, "what canvases showed is drawn again after the GPU process dies, and the stroke under the pen goes on", playwright=True))
