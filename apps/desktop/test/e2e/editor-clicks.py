import kit
from editor_kit import Note
from harness import Drive

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
BODY = """firstword under the head.

$$
x = \\frac{a}{b}
$$

mathword under the maths.

| one | two |
| --- | --- |
| a | b |

tableword under the table.

![[Inner]]

embedword under the embed.

> [!note]- Folded
> hidden

lastword of the blocks."""
WORDS = ("firstword", "mathword", "tableword", "embedword", "lastword")
PLACE = """
(word) => {
  const walker = document.createTreeWalker(window.orden.contentDOM, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.data.indexOf(word)
    if (at < 0) continue
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + word.length)
    const box = range.getBoundingClientRect()
    return box.top > 60 && box.bottom < innerHeight - 40 ? [(box.left + box.right) / 2, box.top, box.height] : null
  }
  return null
}
"""
PICTURE = "(() => { const one = document.querySelector('#write .orden-cover img'); return !!one && one.complete && one.naturalWidth > 0 })()"
BOX = "(document.querySelector('article.orden-write')?.closest('.scroller') ?? window.orden.scrollDOM)"
def lands(page, words, when: str) -> None:
    tried = 0
    for word in words:
        for share in (0.2, 0.8):
            page.evaluate("() => window.orden.dispatch({ selection: { anchor: window.orden.state.doc.length } })")
            DRIVE.settled(page)
            box = page.evaluate(PLACE, word)
            if not box:
                continue
            tried += 1
            page.mouse.click(box[0], box[1] + box[2] * share)
            DRIVE.settled(page)
            near = page.evaluate("() => { const { doc, selection } = window.orden.state; const at = selection.main.head; return doc.sliceString(at - 12, at + 12) }")
            check(word in near, f"{when}: a click on {word} put the caret at {near!r}")
    check(tried >= 2, f"{when}: only {tried} words were on the screen to click")
@DRIVE.part(viewport={"width": 1180, "height": 1300}, service_workers="block")
def on_the_word(page) -> None:
    held = []
    page.route("**/late.png", held.append)
    many = [f"farword{at:02d}" for at in range(40)]
    text = "\n\n".join([BODY, *(f"line with {one} in it" for one in many)])
    DRIVE.seed(page, "# Inner\n\nInner words.\n", f"---\ncover: {DRIVE.origin}/late.png\nicon: \U0001f680\n---\n\n# Covered\n\n{text}\n", f"# Bare\n\n{text}\n")
    DRIVE.open_note(page, "Bare")
    page.locator(".orden-embed").wait_for()
    lands(page, WORDS, "with no cover")
    DRIVE.open_note(page, "Covered")
    page.locator(".orden-embed").wait_for()
    lands(page, WORDS, "before the cover came")
    wait_for(page, "document.querySelector('#write .orden-cover img')", "the cover")
    for route in held:
        route.fulfill(body=kit.png(1200, 500), content_type="image/png")
    page.unroute("**/late.png")
    page.route("**/late.png", lambda route: route.fulfill(body=kit.png(1200, 500), content_type="image/png"))
    wait_for(page, PICTURE, "the cover's picture")
    lands(page, WORDS, "after the cover came")
    page.evaluate("() => { window.orden.scrollDOM.scrollTop = 900 }")
    page.wait_for_timeout(200)
    shown = [one for one in many if page.evaluate(PLACE, one)]
    page.evaluate("(word) => { const at = window.orden.state.doc.toString().indexOf(word); window.orden.dispatch({ selection: { anchor: at } }) }", shown[0])
    for word in (shown[0], shown[-1]):
        box = page.evaluate(PLACE, word)
        page.mouse.click(box[0], box[1] + box[2] / 2)
        near = page.evaluate("() => { const { doc, selection } = window.orden.state; const at = selection.main.head; return doc.sliceString(at - 12, at + 12) }")
        check(word in near, f"scrolled: a click on {word} put the caret at {near!r}")
    page.evaluate("() => { window.orden.scrollDOM.scrollTop = 0; window.ordenApp.modes.setZoom(1.5) }")
    DRIVE.settled(page)
    lands(page, WORDS[:3], "with larger words")
    page.evaluate("() => window.ordenApp.modes.setZoom(1)")
    page.set_viewport_size({"width": 560, "height": 1300})
    DRIVE.settled(page)
    lands(page, WORDS, "in a narrow window")
@DRIVE.part(**kit.DESK)
def cover(page) -> None:
    note = Note(DRIVE, page)
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    kit.put(page, f"{root}/assets/tall.png", kit.png(40, 80), "image/png")
    before = "---\ncover: assets/tall.png\n---\n\nWords under the band."
    note.write(before + "§")
    wait_for(page, PICTURE, "the cover from the space")
    box = page.locator("#write .orden-cover-drag").first.bounding_box()
    middle = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    note.drag(middle, (middle[0], middle[1] - box["height"] / 3))
    DRIVE.waited(page, "/^cover-position: (?!50$)\\d+$/m.test(window.orden.state.doc.toString())", "the dragged cover's place in the note", 5)
    note.keys("Control+z")
    note.reads(before, "one undo takes the cover back")
    DRIVE.reading(page)
    wait_for(page, PICTURE, "the cover in the reading view")
    check(not page.locator("#write .orden-cover-drag").count(), "the reading view offers to move the cover")
@DRIVE.part(viewport={"width": 1600, "height": 1040})
def top(page) -> None:
    section = "### Part {0}\n\nWords of a **section** that wrap over more than one line when the window is not as wide as this.\n\n$$\nv = \\begin{{pmatrix}} x_1 \\\\ x_2 \\\\ x_3 \\end{{pmatrix}}\n$$\n\n> [!note]- Folded\n> $a^2$\n\n"
    DRIVE.seed(page, "# Long\n\nfirst words here\n\n" + "".join(section.format(at) for at in range(14)))
    DRIVE.open_note(page, "Long")
    stays = f"""(ms) => new Promise((done) => {{
      const box = {BOX}
      const place = () => [...box.querySelectorAll('p, .cm-line')].find((one) => one.textContent.includes('first words here'))?.getBoundingClientRect().top
      const first = place()
      const start = performance.now()
      const look = () => {{
        if (box.scrollTop > 0.5 || Math.abs(place() - first) > 1) done(`${{box.scrollTop}} ${{first}} ${{place()}}`)
        else if (performance.now() - start > ms) done('')
        else requestAnimationFrame(look)
      }}
      look()
    }})"""
    def rests(how: str) -> None:
        DRIVE.waited(page, f"{BOX}.scrollTop <= 0.5", f"the top after {how}", 5)
        moved = page.evaluate(stays, 900)
        check(not moved, f"the note left its top after {how}: {moved}")
    def wheel(how: str) -> None:
        page.mouse.move(800, 600)
        for depth in (600, 3000):
            page.mouse.wheel(0, depth)
            wait_for(page, f"{BOX}.scrollTop > 100", "the note to scroll")
            for _ in range(80):
                page.mouse.wheel(0, -100)
                page.wait_for_function("() => new Promise((go) => requestAnimationFrame(() => go(true)))")
            rests(f"{how} back from {depth}")
    wheel("the wheel")
    for name, keys in (("Ctrl+Home", "Control+End Control+Home"), ("PageUp", "PageDown PageDown PageUp PageUp PageUp PageUp")):
        page.mouse.click(800, 900)
        for one in keys.split():
            page.keyboard.press(one)
            DRIVE.settled(page)
        rests(name)
    for down, below in ((500, "40"), (46, "box.clientHeight + 12")):
        page.evaluate(f"""async () => {{
          const [view, box] = [window.orden, {BOX}]
          box.scrollTop = {down}
          await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)))
          const x = view.contentDOM.querySelector('.cm-line').getBoundingClientRect().left + 40
          const at = view.posAtCoords({{ x, y: box.getBoundingClientRect().top + {below} }}, false)
          view.dispatch({{ selection: {{ anchor: at }} }})
        }}""")
        for _ in range(2):
            page.keyboard.press("PageUp")
            DRIVE.settled(page)
        rests(f"PageUp from {down} px down with the caret {below} px under the edge")
    page.locator(".orden-note-head [data-title]", has_text="Long").wait_for()
    DRIVE.reading(page)
    wheel("the wheel while reading")
@DRIVE.part()
def beside_the_text(page) -> None:
    note = Note(DRIVE, page)
    edge = "() => { const box = window.orden.contentDOM.querySelector('.cm-line').getBoundingClientRect(); return [box.left, box.right] }"
    def beside(words: str) -> tuple[float, float]:
        return page.evaluate(edge)[1] + 12, note.spot(words)[1]
    def pressed(words: str, typed: str) -> None:
        page.mouse.click(*beside(words))
        note.type(typed)
    def twice() -> None:
        pressed("third", "a")
        pressed("third", "b")
    def reached() -> None:
        page.keyboard.down("Shift")
        page.mouse.click(*beside("second"))
        page.keyboard.up("Shift")
        note.type("x")
    def dragged() -> None:
        note.drag(beside("first"), note.spot("second line", end=True))
        note.type("x")
    def left() -> None:
        page.mouse.click(page.evaluate(edge)[0] - 12, note.spot("second")[1])
        note.type("x")
    def slid() -> None:
        x, y = beside("second")
        note.drag((x, y), (x + 6, y))
        note.type("x")
    def let_go_elsewhere() -> None:
        note.drag(beside("second"), (4, 4))
        note.type("x")
    def right() -> None:
        note.write("first line\nsecond line§\nthird line")
        page.mouse.click(*beside("second"), button="right")
        DRIVE.settled(page)
        page.keyboard.press("Escape")
        note.type("x")
    note.case("a press beside another line, and again", "fir§st line\nsecond line\nthird line", twice, "first line\nsecond line\nthird lineab§")
    note.case("a press beside a line drops the selection", "§first line§\nsecond line\nthird line", lambda: pressed("second", "x"), "first line\nsecond linex§\nthird line")
    note.case("a Shift press beside a line selects up to its end", "first §line\nsecond line\nthird line", reached, "first x§\nthird line")
    note.case("a drag that starts beside a line selects", "first line\nsecond line\nthird§ line", dragged, "first linex§\nthird line")
    note.case("a press left of a line", "first line\nsecond line\nthird§ line", left, "first line\nx§second line\nthird line")
    note.case("a press beside the selected words that slides a little", "first line\n§second line§\nthird line", slid, "first line\nsecond linex§\nthird line")
    note.case("a drag that starts beside a line and ends outside the note selects", "first line\nsecond line§\nthird line", let_go_elsewhere, "x§\nthird line")
    note.case("a right press beside a line", "§first line\nsecond line\nthird line", right, "first line\nsecond linex§\nthird line")
raise SystemExit(DRIVE.play("a click lands on the word under it, a cover moves, and the top of a note stays the top"))
