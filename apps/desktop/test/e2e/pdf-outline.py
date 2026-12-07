import base64
from pathlib import Path
from PIL import Image
from playwright.sync_api import Browser, Page
from settling import quiet
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
TREE = [
    ("Introduction", 0, 1),
    ("Why the valley matters to anyone who walks along the river in spring", 1, 1),
    ("How to read this guide", 1, 2),
    ("Birds of prey", 0, 3),
    ("Kestrel", 1, 3),
    ("Where it hovers", 2, 4),
    ("Buzzard", 1, 5),
    ("Water birds", 0, 6),
    ("Grey heron", 1, 6),
    ("Kingfisher", 1, 7),
    ("Index", 0, 8),
]
COUNT = 8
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
def paper(tree: list[tuple[str, int, int]] = TREE, count: int = COUNT) -> bytes:
    w, h = 595, 842
    objects: dict[int, bytes] = {3: b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"}
    first = 100 + len(tree)
    pages = [first + at * 2 for at in range(count)]
    for at, number in enumerate(pages):
        stream = f"BT /F1 28 Tf 56 {h - 60} Td (Page {at + 1}) Tj ET".encode("latin-1")
        objects[number] = (
            f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 {w} {h}]/Resources<</Font<</F1 3 0 R>>>>"
            f"/Contents {number + 1} 0 R>>"
        ).encode("latin-1")
        objects[number + 1] = b"<</Length %d>>stream\n" % len(stream) + stream + b"\nendstream"
    ids = [10 + at for at in range(len(tree))]
    parent: dict[int, int] = {}
    kids: dict[int, list[int]] = {4: []}
    above: list[tuple[int, int]] = []
    for at, (_, level, _) in enumerate(tree):
        while above and above[-1][0] >= level:
            above.pop()
        holder = above[-1][1] if above else 4
        parent[ids[at]] = holder
        kids.setdefault(holder, []).append(ids[at])
        kids.setdefault(ids[at], [])
        above.append((level, ids[at]))
    for at, (title, _, page) in enumerate(tree):
        me = ids[at]
        siblings = kids[parent[me]]
        place = siblings.index(me)
        parts = [f"/Title({title})/Parent {parent[me]} 0 R/Dest[{pages[page - 1]} 0 R/Fit]"]
        if place > 0:
            parts.append(f"/Prev {siblings[place - 1]} 0 R")
        if place < len(siblings) - 1:
            parts.append(f"/Next {siblings[place + 1]} 0 R")
        if kids[me]:
            parts.append(f"/First {kids[me][0]} 0 R/Last {kids[me][-1]} 0 R/Count {len(kids[me])}")
        objects[me] = ("<<" + "".join(parts) + ">>").encode("latin-1")
    objects[4] = f"<</Type/Outlines/First {kids[4][0]} 0 R/Last {kids[4][-1]} 0 R/Count {len(kids[4])}>>".encode("latin-1")
    objects[1] = b"<</Type/Catalog/Pages 2 0 R/Outlines 4 0 R>>"
    objects[2] = f"<</Type/Pages/Kids[{' '.join(f'{one} 0 R' for one in pages)}]/Count {count}>>".encode("latin-1")
    out = bytearray(b"%PDF-1.4\n")
    places: dict[int, int] = {}
    for number in sorted(objects):
        places[number] = len(out)
        out += b"%d 0 obj" % number + objects[number] + b"endobj\n"
    size = max(objects) + 1
    table = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % size
    for number in range(1, size):
        out += (b"%010d 00000 n \n" % places[number]) if number in places else b"0000000000 65535 f \n"
    out += b"trailer<</Root 1 0 R/Size %d>>\nstartxref\n%d\n%%%%EOF\n" % (size, table)
    return bytes(out)
TAB_NAME = """() => {
  const on = document.querySelector('aside[data-region=right] [role=tab].on')
  if (!on) return 'no tab'
  const tops = new Set([...on.closest('.panels').querySelectorAll('[role=tab]')].map((one) => Math.round(one.getBoundingClientRect().top)))
  if (tops.size > 1) return 'cut: the tabs are stacked'
  if (on.closest('.panels')?.classList.contains('is-marks')) return 'marks only'
  const name = on.querySelector('.orden-segmented-name > span')
  return name && name.scrollWidth <= name.clientWidth + 1 ? 'whole' : `cut ${name?.clientWidth}/${name?.scrollWidth}`
}"""
SIDE = "aside[data-region=right]"
BODY = f"{SIDE} .body[data-panel=outline]:not([hidden])"
ROWS = f"{BODY} .navigator .contents .row"
WATCH = """
() => {
  const s = (window.__flash = { step: 'open', seen: false, early: [], gaps: [], remounts: [], frames: 0, none: 0, nav: null, why: [] })
  const tick = () => {
    const ws = window.ordenApp.workspace
    const tab = ws.panelTab
    const body = document.querySelector('%s')
    if (body && tab && (tab.kind === 'pdf' || tab.kind === 'pages')) {
      s.frames++
      const rows = body.querySelectorAll('.navigator .contents .row').length
      const sheets = body.querySelectorAll('.navigator .page').length
      if (body.textContent.includes('No headings') && !body.querySelector('.navigator')) s.none++
      const nav = body.querySelector('.navigator')
      if (nav && nav !== s.nav) { if (s.nav) s.remounts.push(s.step); s.nav = nav }
      if (rows > 0) s.seen = true
      else if (!s.seen && sheets > 0) s.early.push(s.step)
      else if (s.seen && sheets > 0) {
        s.gaps.push(s.step)
        const store = window.ordenApp.pages.current?.store
        if (s.gaps.length < 4) s.why.push({ tab: tab.id, kind: tab.kind, sheets, rows, outline: store?.outline.length, of: store?.outlineOf, path: store?.path, text: body.textContent.slice(0, 80) })
      }
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
""" % BODY
STEPS = {
    "tree": "async () => { await window.ordenApp.workspace.loadTree() }",
    "spaces": "async () => { const ws = window.ordenApp.workspace; ws.spaces = ws.spaces.map((one) => ({ ...one })) }",
    "away": """async () => {
      const ws = window.ordenApp.workspace
      const pdf = ws.tabs.find((one) => one.kind === 'pdf' || one.kind === 'pages')
      const note = ws.notes.find((one) => one.name.startsWith('Field'))
      await ws.openEntry(note.path, { activate: true })
      await new Promise((go) => setTimeout(go, 400))
      ws.activate(pdf.id)
    }""",
    "big": """async () => {
      const ws = window.ordenApp.workspace
      window.__flash.seen = false
      await ws.openPdf(ws.activeSpace.root.replace(/\\/+$/, '') + '/Big.pdf', 1)
      for (let at = 0; at < 100 && !window.ordenApp.pages.current?.store.outline.length; at++) await new Promise((go) => setTimeout(go, 50))
    }""",
    "turn": """async () => {
      const store = window.ordenApp.pages.current.store
      for (const at of [5, 2, 7, 1]) { store.turnTo(at); await new Promise((go) => setTimeout(go, 150)) }
    }""",
}
def step(page: Page, name: str, frames: Path | None = None) -> None:
    page.evaluate(f"() => {{ window.__flash.step = '{name}' }}")
    if frames is None:
        page.evaluate(STEPS[name])
        quiet(page, 600)
        return
    page.evaluate(f"() => {{ window.__stepping = ({STEPS[name]})() }}")
    box = page.locator(SIDE).bounding_box()
    frames.mkdir(parents=True, exist_ok=True)
    for at in range(14):
        page.screenshot(path=str(frames / f"{name}-{at:02}.png"), clip=box)
    page.evaluate("() => window.__stepping")
    quiet(page, 600)
def bright(path: Path) -> float:
    image = Image.open(path).convert("L")
    width, height = image.size
    area = image.crop((0, 80, width, min(height, 380)))
    light = sum(1 for one in area.get_flattened_data() if one > 235)
    return light / max(1, area.width * area.height)
def open_pdf(page: Page, pdf: str) -> None:
    page.evaluate(
        """async (path) => {
          const ws = window.ordenApp.workspace
          const kept = (window.__opened ??= {})
          const open = ws.tabs.find((one) => one.id === kept[path])
          if (open) ws.activate(open.id)
          else {
            await ws.openPdf(path, 1)
            kept[path] = ws.activeTabId
          }
        }""",
        pdf,
    )
    wait_for(page, f"window.ordenApp.pages.current?.store.count === {COUNT}", "the PDF")
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
def run(browser: Browser, scheme: str, check: bool) -> None:
    context = DRIVE.context(browser, viewport={"width": 1240, "height": 820}, color_scheme=scheme)
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    DRIVE.seed(page, "# Field notes\n\n## One\n\nWords.\n")
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    pdf = f"{root}/Guide.pdf"
    if not page.evaluate(SEED, {"path": pdf, "data": base64.b64encode(paper()).decode("ascii")}):
        wrong("the PDF never reached the space")
        return
    big = [(f"Part {at + 1}", at % 3, at // 10 + 1) for at in range(1200)]
    page.evaluate(SEED, {"path": f"{root}/Big.pdf", "data": base64.b64encode(paper(big, 120)).decode("ascii")})
    page.evaluate(WATCH)
    open_pdf(page, pdf)
    wait_for(page, f"document.querySelectorAll('{ROWS}').length > 0", "the PDF's contents", 20)
    quiet(page, 800)
    if check:
        frames = DRIVE.shots / "frames"
        for name in STEPS:
            step(page, name, frames if name in ("tree", "spaces") else None)
        flash = page.evaluate("() => window.__flash")
        say(f"[frames] {flash['frames']} sampled, early {len(flash['early'])}, gaps {len(flash['gaps'])}, none {flash['none']}, remounts {flash['remounts']}")
        gaps: dict[str, int] = {}
        for one in flash["gaps"]:
            gaps[one] = gaps.get(one, 0) + 1
        if gaps:
            say(f"[why] {flash['why']}")
            wrong(f"the contents left the panel for {gaps} frames, so the pages showed in their place")
        if flash["early"]:
            wrong(f"the pages showed for {len(flash['early'])} frames before the contents came ({sorted(set(flash['early']))})")
        if flash["none"]:
            wrong(f"a PDF's outline said No headings for {flash['none']} frames")
        seen = sorted((bright(one), one.name) for one in frames.glob("*.png"))
        say(f"[shots] brightest frames {seen[-3:]}")
        open_pdf(page, pdf)
        quiet(page, 800)
    shots(page, scheme, check)
    context.close()
def shots(page: Page, scheme: str, check: bool) -> None:
    page.evaluate("() => window.ordenApp.pages.current.store.turnTo(4)")
    quiet(page, 800)
    name = page.evaluate(TAB_NAME)
    if name.startswith("cut"):
        wrong(f"the Outline tab's name is cut: {name}")
    lift = page.evaluate(
        f"() => {{ const row = document.querySelector('{ROWS}'); const body = document.querySelector('{BODY}');"
        " return row && body ? row.getBoundingClientRect().top - body.getBoundingClientRect().top : null }"
    )
    if lift is None or lift < 0:
        wrong(f"the first contents row is pushed out of the panel ({lift})")
    shot(page, f"pdf-{scheme}")
    twist = page.locator(f"{ROWS}[aria-expanded=true] .twist")
    if twist.count():
        twist.nth(1).click()
        quiet(page)
        shot(page, f"pdf-folded-{scheme}")
        if check:
            rows = page.evaluate(f"() => [...document.querySelectorAll('{ROWS}')].map((one) => one.textContent.trim())")
            if any("Kestrel" in one for one in rows):
                wrong(f"a folded PDF heading still shows what it holds: {rows}")
            page.locator(ROWS, has_text="Water birds").focus()
            page.keyboard.press("ArrowLeft")
            quiet(page)
            rows = page.evaluate(f"() => [...document.querySelectorAll('{ROWS}')].map((one) => one.textContent.trim())")
            if any("Grey heron" in one for one in rows):
                wrong("ArrowLeft folds a PDF heading")
            page.keyboard.press("ArrowRight")
            page.keyboard.press("ArrowRight")
            page.keyboard.press("Enter")
            quiet(page, 600)
            on = page.evaluate("() => window.ordenApp.pages.current.store.showing")
            if on != 6:
                wrong(f"Enter on Grey heron turned to page {on}")
        twist.nth(1).click()
    elif check:
        wrong("the PDF's contents have no chevrons")
    page.evaluate("() => window.ordenApp.workspace.newPages()")
    wait_for(page, "window.ordenApp.pages.current && !window.ordenApp.pages.current.store.outline.length", "the notebook")
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    quiet(page, 800)
    if check and not page.locator(BODY, has_text="No headings").count():
        wrong("a notebook's outline does not say it has no headings")
    shot(page, f"notebook-{scheme}")
def drive(browser: Browser) -> None:
    run(browser, "dark", True)
    run(browser, "light", False)
def main() -> int:
    return DRIVE.run(drive, "a PDF's outline stays put, folds, and is walked with the keys")
raise SystemExit(main())
