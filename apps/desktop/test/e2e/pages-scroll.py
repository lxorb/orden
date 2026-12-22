import base64
import json
import zlib
from playwright.sync_api import Browser
from harness import Drive

ALONE = True
DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
SHORT, LONG = 10, 200
THIN, DENSE = 4, 26
LINES = 60
FRAMES = 120
STYLED = 100
RASTERED = 2
HELD = 1.5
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
TURN = """
async ([frames, step, zoom]) => {
  const host = [...document.querySelectorAll('.pages')].find((one) => one.getClientRects().length > 0)
  const box = host.getBoundingClientRect()
  const store = window.ordenApp.pages.current.store
  const from = { ...store.camera }
  let built = 0
  let most = 0
  const watching = new MutationObserver((changes) => {
    for (const change of changes) if (change.target.closest?.('.words')) built += change.addedNodes.length
  })
  watching.observe(host, { childList: true, subtree: true })
  for (let at = 0; at < frames; at++) {
    await new Promise(requestAnimationFrame)
    host.dispatchEvent(new WheelEvent('wheel', {
      deltaY: zoom && at % 20 < 10 ? -step : step, ctrlKey: zoom, bubbles: true, cancelable: true,
      clientX: box.x + box.width / 2, clientY: box.y + box.height / 2,
    }))
    most = Math.max(most, host.querySelectorAll('.sheet').length)
  }
  watching.disconnect()
  performance.mark('turned')
  return { moved: Math.abs(store.camera.y - from.y) + Math.abs(store.camera.scale - from.scale), built, most }
}
"""
WORDS = "[...document.querySelectorAll('.pages .sheet .words span')].filter((one) => one.getClientRects().length > 0).length"
READY = """
(() => {
  const host = [...document.querySelectorAll('.pages')].find((one) => one.getClientRects().length > 0)
  const box = host.getBoundingClientRect()
  const inSight = [...host.querySelectorAll('.sheet')].filter((one) => {
    const { top, bottom } = one.getBoundingClientRect()
    return top < box.bottom && bottom > box.top
  })
  return inSight.length > 0 && inSight.every((one) => one.querySelector('.words span'))
})()
"""
def paper(pages: int, words: int) -> bytes:
    w, h = 595, 842
    said = "the kestrel hangs above the field while the river turns slowly under a grey and patient sky at noon".split()
    objects: dict[int, bytes] = {
        1: b"<</Type/Catalog/Pages 2 0 R>>",
        3: b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
        4: b"<</Type/Font/Subtype/Type1/BaseFont/Times-Roman>>",
    }
    kids = []
    for at in range(pages):
        page, content = 5 + at * 2, 6 + at * 2
        kids.append(f"{page} 0 R")
        runs = [
            f"BT /F{1 + word % 2} 6 Tf {36 + word * 520 // words} {h - 40 - row * 12} Td ({said[(at + row + word) % len(said)]}) Tj ET"
            for row in range(LINES)
            for word in range(words)
        ]
        stream = zlib.compress("\n".join(runs).encode("latin-1"))
        objects[page] = f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 {w} {h}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents {content} 0 R>>".encode("latin-1")
        objects[content] = b"<</Filter/FlateDecode/Length %d>>stream\n" % len(stream) + stream + b"\nendstream"
    objects[2] = f"<</Type/Pages/Kids[{' '.join(kids)}]/Count {pages}>>".encode("latin-1")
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
def work(raw: bytes) -> dict:
    data = json.loads(raw)
    traced = data["traceEvents"] if isinstance(data, dict) else data
    end = next(e["ts"] for e in traced if e["name"] == "turned")
    events = [e for e in traced if e.get("ph") == "X" and e["ts"] < end]
    return {
        "styled": sum(e["args"].get("elementCount", 0) for e in events if e["name"] == "UpdateLayoutTree") / FRAMES,
        "rastered": sum(e["name"] == "RasterTask" for e in events) / FRAMES,
    }
def measured(browser: Browser, pages: int, words: int) -> dict:
    context = browser.new_context(viewport={"width": 1100, "height": 800}, device_scale_factor=1)
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    pdf = f"{root}/Long.pdf"
    if not page.evaluate(SEED, {"path": pdf, "data": base64.b64encode(paper(pages, words)).decode("ascii")}):
        raise SystemExit("the PDF never reached the space")
    page.evaluate("(path) => window.ordenApp.workspace.openPdf(path, 1)", pdf)
    wait_for(page, f"window.ordenApp.pages.current?.store.count === {pages}", "the notebook", 60)
    wait_for(page, f"{WORDS} >= {LINES * words}", "the first page's words", 30)
    got = {"spans": page.evaluate(WORDS)}
    for label, step, zoom in (("scroll", 40, False), ("zoom", 30, True)):
        wait_for(page, READY, "the words of every page in sight", 30)
        browser.start_tracing(page=page, categories=["devtools.timeline", "disabled-by-default-devtools.timeline", "blink.user_timing"])
        turned = page.evaluate(TURN, [FRAMES, step, zoom])
        got[label] = {**turned, **work(browser.stop_tracing())}
        say(f"{pages} pages of {words * LINES} words, {label}: {got[label]}")
        if not turned["moved"]:
            wrong(f"the wheel did not {label} the notebook")
        if turned["built"]:
            wrong(f"{turned['built']} words were laid out while the pages went past")
        if got[label]["styled"] > STYLED:
            wrong(f"to {label}, {got[label]['styled']:.0f} elements a frame were styled again; the words of a page should not be touched")
    if got["scroll"]["rastered"] > RASTERED:
        wrong(f"to scroll, {got['scroll']['rastered']:.1f} tiles a frame were painted again; the pages should move as they are")
    context.close()
    return got
def drive(browser: Browser) -> None:
    thin, short, long = measured(browser, SHORT, THIN), measured(browser, SHORT, DENSE), measured(browser, LONG, DENSE)
    for what, less, more in (("pages", short, long), ("words", thin, short)):
        for label in ("scroll", "zoom"):
            for count in ("most", "styled"):
                if more[label][count] > max(4, less[label][count] * HELD):
                    wrong(f"with more {what} a {label} costs more: {count} went from {less[label][count]:.1f} to {more[label][count]:.1f}")
    if long["spans"] > short["spans"] * HELD:
        wrong(f"with more pages more words stand on the screen: {short['spans']} became {long['spans']}")
raise SystemExit(DRIVE.run(drive, "scrolling and zooming a PDF costs the same however many words and pages it has"))
