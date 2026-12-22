import base64
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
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
LINK = """
(kind) => {
  const link = [...document.querySelectorAll('.pages .sheet .link')]
    .filter((one) => one.getClientRects().length > 0)
    .find((one) => (kind === 'web' ? !!one.dataset.url : !!one.dataset.paper))
  if (!link) return null
  const box = link.getBoundingClientRect()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height }
}
"""
TOP = "() => window.ordenApp.pages.current.store.top"
SHOWING = "() => window.ordenApp.pages.current.store.showing"
W, H = 595, 842
def page_text(lines: list[tuple[int, str]]) -> bytes:
    return "\n".join(f"BT /F1 14 Tf 60 {y} Td ({text}) Tj ET" for y, text in lines).encode("latin-1")
def paper() -> bytes:
    contents = [
        page_text([(705, "Go to page three"), (665, "Visit example.com")]),
        page_text([(760, "The second page")]),
        page_text([(760, "The third page")]),
    ]
    box = f"/MediaBox[0 0 {W} {H}]/Resources<</Font<</F1 3 0 R>>>>"
    objects: dict[int, bytes] = {
        1: b"<</Type/Catalog/Pages 2 0 R>>",
        2: b"<</Type/Pages/Kids[4 0 R 6 0 R 8 0 R]/Count 3>>",
        3: b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
        4: f"<</Type/Page/Parent 2 0 R{box}/Contents 5 0 R/Annots[10 0 R 11 0 R]>>".encode("latin-1"),
        6: f"<</Type/Page/Parent 2 0 R{box}/Contents 7 0 R>>".encode("latin-1"),
        8: f"<</Type/Page/Parent 2 0 R{box}/Contents 9 0 R>>".encode("latin-1"),
        10: f"<</Type/Annot/Subtype/Link/Rect[56 698 220 722]/Border[0 0 0]/Dest[8 0 R/XYZ 0 {H} null]>>".encode("latin-1"),
        11: b"<</Type/Annot/Subtype/Link/Rect[56 658 220 682]/Border[0 0 0]/A<</S/URI/URI(https://example.com/)>>>>",
    }
    for number, stream in zip((5, 7, 9), contents):
        objects[number] = b"<</Length %d>>stream\n" % len(stream) + stream + b"\nendstream"
    out = bytearray(b"%PDF-1.4\n")
    places: dict[int, int] = {}
    for number in sorted(objects):
        places[number] = len(out)
        out += b"%d 0 obj" % number + objects[number] + b"endobj\n"
    table = len(out)
    size = max(objects) + 1
    out += b"xref\n0 %d\n0000000000 65535 f \n" % size
    for number in range(1, size):
        out += b"%010d 00000 n \n" % places[number]
    out += b"trailer<</Root 1 0 R/Size %d>>\nstartxref\n%d\n%%%%EOF\n" % (size, table)
    return bytes(out)
def opened(context) -> Page | None:
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    pdf = f"{root}/Linked.pdf"
    if not page.evaluate(SEED, {"path": pdf, "data": base64.b64encode(paper()).decode("ascii")}):
        wrong("the PDF never reached the space")
        return None
    page.evaluate("(path) => window.ordenApp.workspace.openPdf(path, 1)", pdf)
    wait_for(page, "window.ordenApp.pages.current?.store.count === 3", "the PDF")
    return page
def links(page: Page) -> None:
    wait_for(page, "[...document.querySelectorAll('.pages .sheet .link')].filter((one) => one.getClientRects().length > 0).length >= 2", "the page's links", 20)
    inner = page.evaluate(LINK, "page")
    say(f"the link to page three sits at {inner}")
    if not inner or inner["width"] < 50:
        wrong(f"the link to page three is not where its words are: {inner}")
        return
    page.mouse.move(inner["x"], inner["y"])
    cursor = page.evaluate("([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor", [inner["x"], inner["y"]])
    if cursor != "pointer":
        wrong(f"a link shows the {cursor!r} pointer, not a hand")
    shot(page, "link-hovered")
    page.mouse.click(inner["x"], inner["y"])
    wait_for(page, f"({SHOWING})() === 3", "page three after the link was clicked", 10)
    say("a click on the link turned to page three")
    page.evaluate("() => window.ordenApp.pages.current.store.turnTo(1)")
    page.wait_for_timeout(600)
    web = page.evaluate(LINK, "web")
    if not web:
        wrong("the link to example.com is not on the page")
        return
    page.mouse.click(web["x"], web["y"])
    wait_for(page, "window.ordenApp.workspace.tabs.some((one) => one.address === 'https://example.com/')", "a tab on example.com", 10)
    say("a click on the web link opened example.com")
def snapping(page: Page, tab: str) -> None:
    page.evaluate("(id) => window.ordenApp.workspace.activate(id)", tab)
    wait_for(page, "!!window.ordenApp.pages.current", "the PDF again")
    page.evaluate("() => window.ordenApp.pages.current.store.turnTo(2)")
    page.wait_for_timeout(400)
    aligned = page.evaluate(TOP)
    scale = page.evaluate("() => window.ordenApp.pages.current.store.camera.scale")
    box = page.locator(".pages:visible").first.bounding_box()
    if not box:
        wrong("the PDF has no box")
        return
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    for _ in range(3):
        page.mouse.wheel(0, 8)
        page.wait_for_timeout(16)
    moved = page.evaluate(TOP)
    page.wait_for_timeout(800)
    rested = page.evaluate(TOP)
    say(f"a short scroll past page two's top: {(moved - aligned) * scale:.0f}px, then {(rested - aligned) * scale:.1f}px at rest")
    if moved <= aligned:
        wrong("the scroll did not move the PDF")
    if abs(rested - aligned) * scale > 1:
        wrong(f"a scroll that rests {(moved - aligned) * scale:.0f}px past a page's top should settle on it, it rests {(rested - aligned) * scale:.1f}px away")
    page.mouse.wheel(0, 300)
    wait_for(page, f"Math.abs((({TOP})() - {aligned}) * {scale} - 300) < 1", "the wheel to scroll as far as it was turned", 5)
    far = page.evaluate(TOP)
    page.wait_for_timeout(800)
    still = page.evaluate(TOP)
    say(f"a long scroll rests {(still - aligned) * scale:.0f}px into page two and moved {(still - far) * scale:.1f}px after")
    if abs(still - far) * scale > 1:
        wrong(f"a scroll that rests far from a page edge moved {(still - far) * scale:.1f}px after it stopped")
def drive(browser: Browser) -> None:
    context = browser.new_context(viewport={"width": 1100, "height": 800}, device_scale_factor=1)
    page = opened(context)
    if not page:
        return
    tab = page.evaluate("() => window.ordenApp.workspace.panelTab.id")
    links(page)
    snapping(page, tab)
    context.close()
raise SystemExit(DRIVE.run(drive, "a PDF's links are followed when clicked, and a scroll that rests near a page's top settles on it"))
