import json
import struct
import zlib
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
CLOSE = 4
def picture(width: int, height: int) -> bytes:
    rows = b"".join(b"\x00" + b"\xe0\x8a\x3c" * width for _ in range(height))
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
def section(n: int) -> str:
    return (
        f"## Part kw{n}a\n\n"
        f"Words of kw{n}b run on for a while so the line wraps in a narrow pane, with $x_{n}$ inline and more words.\n\n"
        f"$$\n\\text{{kw{n}c}} = \\sum_{{i=1}}^{{n}} \\frac{{i^2}}{{2}}\n$$\n\n"
        f"![a picture]({{origin}}/mode-{n}.png)\n\n"
        f"> [!note] Callout kw{n}d\n> inside the callout\n\n"
        f"- item kw{n}e\n- another item\n\n"
        f"![[Inner]]\n\n"
    )
NOTE = "---\nicon: \U0001f680\n---\n\n# Switching\n\n" + "".join(section(n) for n in range(1, 9))
INNER = "# Inner\n\nInner words.\n"
BOX = "(document.querySelector('article.orden-write')?.closest('.scroller') ?? window.orden.scrollDOM)"
PAGE = "(document.querySelector('article.orden-write') ?? window.orden.contentDOM)"
ANCHOR = f"""
() => {{
  const box = {BOX}
  const page = {PAGE}
  const edge = box.getBoundingClientRect().top
  if (box.scrollTop <= 0) return {{ word: 'top', at: 0 }}
  for (const one of page.children) {{
    const r = one.getBoundingClientRect()
    if (r.height === 0 || r.bottom <= edge + 1) continue
    const word = /kw\\d+[a-e]/.exec(one.textContent || '')
    if (word) return {{ word: word[0], at: Math.round((r.top - edge) * 10) / 10 }}
  }}
  return null
}}
"""
WHERE = f"""
(word) => {{
  const box = {BOX}
  const page = {PAGE}
  if (word === 'top') return box.scrollTop
  const edge = box.getBoundingClientRect().top
  for (const one of page.children) {{
    if (!(one.textContent || '').includes(word) || one.getBoundingClientRect().height === 0) continue
    return Math.round((one.getBoundingClientRect().top - edge) * 10) / 10
  }}
  return null
}}
"""
FRAMES = f"""
([word, ms]) => new Promise((done) => {{
  const seen = []
  const start = performance.now()
  const look = () => {{
    const shown = document.querySelector('article.orden-write')?.childElementCount || window.orden?.contentDOM.isConnected
    if (shown) seen.push(({WHERE})(word))
    if (performance.now() - start < ms) requestAnimationFrame(() => setTimeout(look, 0))
    else done(seen)
  }}
  look()
}})
"""
TO = f"""
([word, lift]) => {{
  const box = {BOX}
  const page = {PAGE}
  const edge = box.getBoundingClientRect().top
  for (const one of page.children) {{
    if (!(one.textContent || '').includes(word)) continue
    box.scrollTop += one.getBoundingClientRect().top - edge + lift
    return true
  }}
  return false
}}
"""
def reading(page: Page) -> bool:
    return bool(page.evaluate("() => !!document.querySelector('article.orden-write')"))
def settled(page: Page) -> None:
    page.wait_for_timeout(300)
    DRIVE.settled(page)
def place(page: Page, word: str, lift: int) -> None:
    for _ in range(3):
        if not page.evaluate(TO, [word, lift]):
            page.evaluate(f"() => {{ {BOX}.scrollTop += 400 }}")
        settled(page)
def switch(page: Page, where: str) -> None:
    before = page.evaluate(ANCHOR)
    if before is None:
        wrong(f"[{where}] no block at the top to keep")
        return
    was = "reading" if reading(page) else "editing"
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    wait_for(
        page,
        "!!document.querySelector('article.orden-write')?.childElementCount"
        if was == "editing"
        else "!document.querySelector('article.orden-write') && window.orden?.scrollDOM.clientHeight > 0",
        f"[{where}] the other mode",
    )
    frames = [one for one in page.evaluate(FRAMES, [before["word"], 700]) if one is not None]
    after = page.evaluate(WHERE, before["word"])
    now = "reading" if reading(page) else "editing"
    say(f"[{where}] {was} to {now}: {before['word']} at {before['at']}, then {after}; frames {frames}")
    if after is None or abs(after - before["at"]) > CLOSE:
        wrong(f"[{where}] {was} to {now}: {before['word']} was {before['at']} px from the top, then {after}")
    elif any(abs(one - before["at"]) > CLOSE for one in frames[1:]):
        wrong(f"[{where}] {was} to {now}: {before['word']} jumped on the way: {json.dumps(frames)}")
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 900}, service_workers="block")
    DRIVE.open(page)
    page.route("**/mode-*.png", lambda route: route.fulfill(body=picture(800, 300), content_type="image/png"))
    DRIVE.seed(page, INNER, NOTE.replace("{origin}", DRIVE.origin))
    DRIVE.open_note(page, "Switching")
    wait_for(page, "document.querySelector('.orden-note-head [data-title]')", "the head")
    settled(page)
    spots = [("top", 0), ("kw1a", 0), ("kw1b", 30), ("kw2c", 10), ("kw3d", 0), ("kw4e", 5), ("kw6b", -12), ("kw8a", 40)]
    for start in ("editing", "reading"):
        if (start == "reading") != reading(page):
            page.evaluate("() => window.ordenApp.workspace.toggleReading()")
            settled(page)
        for word, lift in spots:
            where = f"from {start}, {word} {lift}"
            if word == "top":
                page.evaluate(f"() => {{ {BOX}.scrollTop = 0 }}")
                settled(page)
            else:
                place(page, word, lift)
            switch(page, where)
            settled(page)
            switch(page, where + ", back")
            settled(page)
        DRIVE.shot(page, f"from-{start}")
raise SystemExit(DRIVE.run(drive, "switching between reading and editing keeps the block at the top where it was"))
