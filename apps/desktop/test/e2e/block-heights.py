import json
import struct
import zlib
from playwright.sync_api import Browser, Page, Route
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
PICTURE_AT = "/head-cover.png"
def picture(width: int, height: int) -> bytes:
    rows = b"".join(b"\x00" + b"\x2a\x6f\xb0" * width for _ in range(height))
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
BODY = (
    "First words under the head.\n\n"
    "$$\nx = \\frac{a}{b}\n$$\n\n"
    "Between the math and the table.\n\n"
    "| one | two |\n| --- | --- |\n| a | b |\n\n"
    "Between the table and the embed.\n\n"
    "![[Inner]]\n\n"
    "Between the embed and the contents.\n\n"
    "[toc]\n\n"
    "## A heading\n\n"
    "> [!note]- Folded\n> hidden\n\n"
    "Last words of the note.\n"
)
INNER = "# Inner\n\nInner words.\n"
NOTES = {
    "Bare": "# Bare\n\n" + BODY,
    "Iconed": "---\nicon: \U0001f680\n---\n\n# Iconed\n\n" + BODY,
    "Covered": "---\ncover: {origin}" + PICTURE_AT + "\nicon: \U0001f680\n---\n\n# Covered\n\n" + BODY,
    "Plain cover": "---\ncover: {origin}" + PICTURE_AT + "\n---\n\n# Plain cover\n\n" + BODY,
}
TILES = """
() => {
  const view = window.orden
  const content = view.contentDOM
  const look = getComputedStyle(content)
  let edge = content.getBoundingClientRect().top + parseFloat(look.paddingTop) + parseFloat(look.borderTopWidth)
  const off = []
  for (const one of content.children) {
    const own = getComputedStyle(one)
    if (own.position === 'absolute' || own.position === 'fixed' || own.display === 'none') continue
    const box = one.getBoundingClientRect()
    const by = Math.round((box.top - edge) * 10) / 10
    if (Math.abs(by) > 0.5) off.push(`${one.className || one.tagName} ${by}`)
    edge = box.bottom
  }
  return off
}
"""
LINES = """
() => {
  const view = window.orden
  const off = []
  for (const line of view.contentDOM.querySelectorAll(':scope > .cm-line')) {
    const at = view.posAtDOM(line, 0)
    const whole = view.lineBlockAt(at)
    const block = Array.isArray(whole.type)
      ? whole.type.find((one) => one.type === 0 && one.from <= at && at <= one.to) ?? whole
      : whole
    const by = Math.round((line.getBoundingClientRect().top - (block.top + view.documentTop)) * 10) / 10
    if (Math.abs(by) > 1) off.push(`${JSON.stringify(view.state.doc.lineAt(at).text.slice(0, 30))} ${by}`)
  }
  return off
}
"""
WORD = """
(word) => {
  const walker = document.createTreeWalker(window.orden.contentDOM, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.data.indexOf(word)
    if (at < 0) continue
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + word.length)
    const box = range.getBoundingClientRect()
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }
  }
  return null
}
"""
CARET_LINE = "() => { const v = window.orden; return v.state.doc.lineAt(v.state.selection.main.head).text }"
LINE_OF = f"(word) => ({CARET_LINE})().includes(word)"
def measured(page: Page) -> None:
    page.evaluate("() => window.orden.requestMeasure()")
    DRIVE.settled(page)
    DRIVE.settled(page)
def check(page: Page, where: str) -> None:
    measured(page)
    off = page.evaluate(TILES)
    if off:
        wrong(f"[{where}] the editor's blocks leave gaps or overlap, so its heights are off: {off}")
    lines = page.evaluate(LINES)
    if lines:
        wrong(f"[{where}] the editor places these lines away from where they are drawn: {lines}")
    for word in ("First", "Between", "Last"):
        box = page.evaluate(WORD, word)
        if box is None:
            wrong(f"[{where}] {word} is not drawn")
            continue
        page.evaluate("() => window.orden.dispatch({ selection: { anchor: window.orden.state.doc.length } })")
        page.mouse.click(box["left"] + 4, box["top"] + (box["bottom"] - box["top"]) * 0.85)
        DRIVE.settled(page)
        if not page.evaluate(LINE_OF, word):
            caret = page.evaluate(CARET_LINE)
            wrong(f"[{where}] a click low on {word!r} put the caret on {caret!r}")
def drive(browser: Browser) -> None:
    page = DRIVE.page(
        browser, viewport={"width": 1180, "height": 1600}, reduced_motion="reduce", service_workers="block"
    )
    DRIVE.open(page)
    page.route(f"**{PICTURE_AT}", lambda route: route.fulfill(body=picture(1200, 400), content_type="image/png"))
    DRIVE.seed(page, INNER, *(text.replace("{origin}", DRIVE.origin) for text in NOTES.values()))
    for name in NOTES:
        say(name)
        DRIVE.open_note(page, name)
        wait_for(page, "document.querySelector('.orden-note-head [data-title]')", f"{name}'s head")
        wait_for(page, "document.querySelector('.orden-embed')", f"the embed in {name}")
        if "cover" in NOTES[name]:
            wait_for(
                page,
                "(() => { const one = document.querySelector('.cm-content .orden-cover img');"
                " return !!one && one.complete && one.naturalWidth > 0 })()",
                f"{name}'s cover",
            )
        check(page, name)
        head = page.evaluate("() => document.querySelector('.orden-note-head').getBoundingClientRect().toJSON()")
        say(f"{name}: head {json.dumps({key: round(value) for key, value in head.items()})}")
        DRIVE.shot(page, name.lower().replace(" ", "-"))
        page.hover(".orden-note-head [data-title]")
        check(page, f"{name}, head hovered")
raise SystemExit(DRIVE.run(drive, "every block in the note is as tall to the editor as it is drawn"))
