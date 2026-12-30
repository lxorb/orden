import json
import kit
from editor_kit import Note
from harness import Drive

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
BLOCKS = """Words with **bold** before.

| Task | Owner |
| --- | --- |
| Draft | Ana |

```ts src/main.ts
let total = 1
```

```mermaid
graph LR
A-->B
```

$$
x^2 + y^2 = z^2
$$

- one
- two

![[Agenda]]

Words after."""
DRAWN = {
    "a table": (".orden-table-wrap table", "table"),
    "code": (".cm-line.orden-code", "figure.code figcaption"),
    "a diagram": (".orden-diagram svg", "figure.diagram svg"),
    "maths": (".orden-math-block .katex", ".math-block .katex"),
    "a list": (".orden-bullet", "li"),
    "an embedded note": (".orden-embed", "figure.embed"),
}
MEDIA = """![[take.mp3]]

![[demo.mp4]]

![[paper.pdf#page=3]]

![[Board.canvas]]

![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)

```chart
type: bar
labels: [Jan, Feb, Mar]
series:
  - title: Sales
    data: [3, 5, 2]
```

```chart
type: donut
labels: [Bern, Zug]
series:
  - data: [4, 2]
```

```chart
not a chart at all
```

"""
COUNTED = {
    "audio.orden-embed-media, audio.embed-media": 1,
    "video.orden-embed-media, video.embed-media": 1,
    ".orden-embed-file, figure.embed-file": 2,
    ".embed-web": 1,
    ".chart-svg": 2,
    "rect.chart-bar": 3,
    "path.chart-slice": 2,
    "iframe": 0,
}
FOLDING = "# Folding\n\nTop\n\n> [!warning]- Shut at first\n> Behind the sign.\n\n> [!recipe] Of my own\n> In front of it.\n\nend\n"
RED = "\U0001f534"
PREVIEW = "document.querySelector('.orden-maths-preview:not([hidden])')"
BOARD = {"nodes": [{"id": "t", "type": "text", "text": "plain words", "x": 0, "y": 0, "width": 320, "height": 90}], "edges": []}
def boxed(lead: str) -> str:
    return "\n".join(f"{lead}{one}".rstrip() for one in BLOCKS.split("\n"))
def shows(page, selector: str, count: int | None, what: str) -> None:
    found = f"[...document.querySelectorAll({json.dumps(selector)})].filter((one) => one.getClientRects().length).length"
    DRIVE.waited(page, f"{found} {'> 0' if count is None else f'=== {count}'}", what, 10)
def read_and_back(page, look) -> None:
    DRIVE.reading(page)
    look()
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_selector(".cm-content")
@DRIVE.part(viewport={"width": 1180, "height": 1700})
def every_block(page) -> None:
    DRIVE.seed(page, "# Agenda\n\nStand-up at nine.\n")
    note = Note(DRIVE, page)
    for where, lead, box, read_box in (
        ("in a note", "", "", ""),
        ("in a quote", "> ", ".cm-line.orden-quote", "blockquote "),
        ("in a callout in a callout", "> > ", ".cm-line.orden-quote", ".callout .callout "),
    ):
        head = "> [!note] Outer\n>\n> > [!tip] Inner\n" if lead == "> > " else ""
        note.write(f"{head}{boxed(lead)}\n\nAfter the box.§")
        for what, (written, _) in DRAWN.items():
            at = f"{box}{written.removeprefix('.cm-line')}" if written.startswith(".cm-line") else f"{box} {written}".strip()
            shows(page, at, None, f"{what} {where}")
        def read() -> None:
            for what, (_, drawn) in DRAWN.items():
                shows(page, f"article#write {read_box}{drawn}", None, f"{what} {where}, read")
        read_and_back(page, read)
    note.write(f"{boxed('> ')}\n\nAfter the box.§")
    page.locator(".cm-content td", has_text="Ana").click()
    note.keys("End")
    note.type(" Lee")
    page.locator(".cm-line", has_text="After the box.").click()
    DRIVE.waited(page, "/^> \\| Draft +\\| Ana Lee +\\|$/m.test(window.orden.state.doc.toString())", "a quoted cell to keep its quote", 5)
@DRIVE.part(**kit.DESK)
def room_of_formulas(page) -> None:
    note = Note(DRIVE, page)
    gaps = """(rows) => {
      for (const one of document.getAnimations()) if (one.animationName === 'settle-in') one.finish()
      const boxes = [...document.querySelectorAll(rows)].map((one) => (one.querySelector('.katex-display > .katex') ?? one).getBoundingClientRect())
      return boxes.slice(1).map((box, at) => Math.round(box.top - boxes[at].bottom))
    }"""
    for lead, head in (("", ""), ("> ", ""), ("> ", "> [!note] Box\n"), ("  ", "- one\n"), (">   ", "> - one\n")):
        lines = ("above", "$$", "a", "$$", "$$", "\\frac{b}{c}", "$$", "below")
        note.write(f"top§\n\n{head}" + "\n".join(lead + one for one in lines))
        page.wait_for_function("() => document.querySelectorAll('.orden-math-block .katex').length === 2")
        token = page.evaluate("() => 1.15 * parseFloat(getComputedStyle(document.querySelector('.cm-content')).fontSize)")
        got = page.evaluate(gaps, ".cm-content > *")[-3:]
        check(all(abs(one - token) <= 1.5 for one in got), f"formulas after {head + lead!r} stand {got} apart, not {token} each")
    note.write("top\n\n> above\n> §\n> $$\n> a\n> $$\n>\n> below")
    page.wait_for_selector(".orden-math-block .katex")
    got = page.evaluate(gaps, ".cm-content > *")[-4:]
    check(max(got) <= 3, f"empty lines beside a formula are {got} apart from it")
    note.type("x")
    got = page.evaluate(gaps, ".cm-content > *")[-3]
    check(abs(got - token) <= 1.5, f"a line that is no longer empty stands {got} above its formula, not {token}")
    for lead, head in (("", ""), ("> ", "")):
        note.write(f"{head}" + "\n".join(lead + one for one in ("$$", "a", "$$", "$$", "b§", "$$")))
        page.wait_for_selector(".orden-math-source")
        got = page.evaluate("() => parseFloat(getComputedStyle(document.querySelector('.orden-math-source')).paddingTop)")
        check(got > 10, f"an open formula after {lead!r} stands {got} below the one above it")
    for way in ("click", "ArrowDown"):
        note.write("- item§\n\n  $$\n  e\n  $$\n\nend")
        page.wait_for_selector(".orden-math-block .katex")
        if way == "click":
            page.locator(".orden-math-block .katex").click()
        else:
            note.keys("ArrowDown ArrowDown")
        note.type("z")
        written = note.read()
        check("\n  z$$\n" in written or "\n  $$z\n" in written or "\n  ez\n" in written or "\n  ze\n" in written, f"what is typed after {way} leaves the item: {written!r}")
    note.write("above\n\n$$\na\n$$\n\n$$\nb\n$$\n\nbelow§")
    def read() -> None:
        page.wait_for_selector("article#write .katex")
        got = page.evaluate(gaps, "article#write > *")[-3:]
        check(all(abs(one - token) <= 1.5 for one in got), f"formulas that are read stand {got} apart, not {token} each")
    read_and_back(page, read)
@DRIVE.part(**kit.DESK)
def numbers_of_formulas(page) -> None:
    note = Note(DRIVE, page)
    page.evaluate("() => window.ordenApp.modes.set('equationNumbers', true)")
    terms = " + ".join(f"x_{{{at}}}" for at in range(1, 41))
    note.write(f"top§\n\n$$\n{terms} \\tag{{7}}\n$$\n\n$$\n{terms}\n$$\n\n$$\na \\tag{{8}}\n$$\n\nend")
    apart = """(end) => [...document.querySelectorAll('.katex-display')].map((shown) => {
      shown.scrollLeft = end ? shown.scrollWidth : 0
      const box = shown.getBoundingClientRect()
      const terms = [...shown.querySelectorAll('.katex-base')].map((one) => one.getBoundingClientRect())
      const number = shown.closest('.orden-math-block')?.querySelector('.orden-math-number')
      const tag = number ?? shown.querySelector('.katex-tag .text')
      if (!tag) return null
      const range = document.createRange()
      range.selectNodeContents(tag)
      const right = Math.max(...terms.map((one) => one.right))
      return Math.round(range.getBoundingClientRect().left - (number ? Math.min(right, box.right) : right))
    })"""
    def alone(where: str, count: int) -> None:
        page.wait_for_function("(count) => document.querySelectorAll('.katex-display').length === count", arg=count)
        for end in (False, True):
            got = [one for one in page.evaluate(apart, end) if one is not None]
            check(len(got) >= 2 and all(one > 4 for one in got), f"numbers {where} stand {got} px after their formulas, scrolled {end}")
    alone("in the editor", 3)
    read_and_back(page, lambda: alone("while reading", 3))
@DRIVE.part(**kit.DESK)
def marks_alone(page) -> None:
    note = Note(DRIVE, page)
    page.evaluate("() => window.ordenApp.modes.set('quietMarks', true)")
    tall = "() => [...document.querySelectorAll('.cm-content > .cm-line')].map((one) => one.offsetHeight)"
    note.write("# w\n\n## w\n\n> w\n\n> w\n> w\n> w\n\n> ```js\n> w\n> w\n> ```\n\nend§")
    wanted = page.evaluate(tall)
    note.write("# \n\n## \n\n> \n\n> w\n>\n> w\n\n> ```js\n> w\n>\n> ```\n\nend§")
    got = page.evaluate(tall)
    check(got == wanted, f"lines of marks alone are {got} tall, not {wanted}")
    for lead in ("# ", "## ", "> "):
        note.write(f"{lead}§\n\nend")
        caret = page.evaluate("() => { const box = window.orden.coordsAtPos(window.orden.state.selection.main.head); return box ? box.bottom - box.top : 0 }")
        check(caret > 10, f"the caret after {lead!r} is {caret} tall")
    word = "W" * 200
    for line in (word, f"# {word}", f"**{word}**", f"# **{word}**", f"> **{word}**"):
        note.write("w".join(line.split(word)) + "\n\nend§")
        top = "() => { const at = window.orden.state.doc.toString().toLowerCase().indexOf('w'); return window.orden.coordsAtPos(at + 1, -1).top - document.querySelector('.cm-content > .cm-line').getBoundingClientRect().top }"
        wanted = page.evaluate(top)
        note.write(f"{line}\n\nend§")
        got = page.evaluate(top)
        check(abs(got - wanted) < 2, f"the wide first word of {line[:6]!r} stands {got} below the top of its line, not {wanted}")
@DRIVE.part(**kit.DESK)
def arrows_open_blocks(page) -> None:
    note = Note(DRIVE, page)
    for block, drawn in (("$$\nE = mc^2\n$$", ".orden-math-block"), ("```mermaid\ngraph TD\n  A --> B\n```", ".orden-diagram"), ("[toc]", ".orden-toc")):
        for before, after, key in (("§", "", "ArrowDown"), ("", "§", "ArrowUp"), ("§", "", "ArrowRight"), ("", "§", "ArrowLeft")):
            note.write(f"## One\n{before}\n{block}\n{after}\n## Two")
            page.wait_for_selector(drawn)
            note.keys(key)
            inside = f"(() => {{ const {{ state }} = window.orden; const at = state.doc.toString().indexOf({json.dumps(block)}); const head = state.selection.main.head; return head >= at && head <= at + {len(block)} }})()"
            DRIVE.waited(page, f"{inside} && !document.querySelector('{drawn}')", f"{key} to open {block!r}", 5)
            note.keys("Control+Home")
            page.wait_for_selector(drawn)
@DRIVE.part(**kit.DESK)
def callouts(page) -> None:
    note = Note(DRIVE, page)
    DRIVE.seed(page, FOLDING)
    DRIVE.open_note(page, "Folding")
    body = page.locator(".cm-line:visible", has_text="Behind the sign")
    head = page.locator(".cm-line[data-callout=warning]")
    page.locator(".cm-line[data-callout=recipe]", has_text="Of my own").wait_for()
    body.first.wait_for(state="hidden")
    head.locator(".orden-fold-hinge").click()
    body.wait_for()
    def read() -> None:
        shut = page.locator("details.callout[data-callout=warning]")
        check(shut.get_attribute("open") is None, "a callout marked shut is read open")
        shut.locator("summary").click()
        page.locator("article#write .callout", has_text="Behind the sign").locator("p").first.wait_for()
        check(shut.get_attribute("open") is not None, "a press on its title does not open a callout")
    read_and_back(page, read)
    note.write("> [!important] Read this§\n> the body.\n\nend")
    note.right_click("Read this")
    note.menu("Starts folded")
    note.holds("> [!important]- Read this", "Starts folded")
@DRIVE.part(**kit.DESK)
def captions_and_maths(page) -> None:
    note = Note(DRIVE, page, "```ts src/main.ts\nconst a = 1\n```\n\nend§")
    page.locator(".orden-fence-caption", has_text="src/main.ts").wait_for()
    page.locator(".orden-fence-language").first.click()
    note.type("tsx")
    note.keys("Enter")
    note.holds("```tsx src/main.ts\n", "a retyped language keeps the caption")
    for where, text in (
        ("in a line", "words\n\nmore words\n\nwith $\\sqrt{x§}$ in it"),
        ("in a callout", "words\n\nmore words\n\n> [!note]\n> with $\\sqrt{x§}$ in it"),
        ("in a block", "words\n\nmore words\n\n$$\n\\sqrt{x§}\n$$"),
    ):
        note.write(text)
        note.type("+y")
        DRIVE.waited(page, f"{PREVIEW}?.querySelector('.katex') && {PREVIEW}.textContent.includes('y')", f"the formula {where} to be drawn", 8)
        note.type("\\frac{")
        DRIVE.waited(page, f"{PREVIEW}?.querySelector('.orden-maths-preview-error:not([hidden])')", f"the fault of a half-typed formula {where}", 8)
        check(page.evaluate(f"() => !!{PREVIEW}?.querySelector('.katex')"), f"the last good picture went {where}")
        note.type("1}{2}")
        DRIVE.waited(page, f"!{PREVIEW}?.querySelector('.orden-maths-preview-error:not([hidden])')", f"the fault to go {where}", 8)
        box, line = page.locator(".orden-maths-preview").bounding_box(), note.spot("+y")
        check(not box["y"] < line[1] < box["y"] + box["height"], f"the preview {where} covers the line being typed")
        note.keys("Escape")
        DRIVE.waited(page, f"!{PREVIEW}", f"Escape to hide the preview {where}", 5)
@DRIVE.part(**kit.DESK)
def highlights(page) -> None:
    note = Note(DRIVE, page, "§A last§ word")
    swatches = page.locator(".orden-bar-at button.swatch")
    swatches.first.click()
    DRIVE.waited(page, "document.querySelectorAll('.orden-bar-at button.swatch').length === 6", "the six colours", 5)
    swatches.nth(1).click()
    note.reads(f"=={RED} A last== word", "red from the bar")
    swatches.nth(3).click()
    swatches.nth(1).click()
    note.reads(f"=={RED} A last== word", "red again, the colours still open")
    page.locator('.orden-bar-at button[aria-label="Highlight colour"]').click()
    note.write("§A plain§ word")
    page.locator('.orden-bar-at[role="toolbar"] button[aria-label="Highlight"]').click()
    note.reads(f"=={RED} A plain== word", "the button keeps the last colour")
    page.evaluate("() => window.ordenApp.modes.set('highlightTone', null)")
    note.write("§By keys§ alone")
    swatches.first.focus()
    note.keys("Enter")
    DRIVE.waited(page, "document.querySelectorAll('.orden-bar-at button.swatch').length === 6", "the six colours by key", 5)
    note.keys("ArrowRight Enter")
    note.reads(f"=={RED} By keys== alone", "red by keys")
    note.write("§By menu§ too")
    note.right_click("By menu")
    page.locator("[role=menu] [role=menuitem]", has_text="Highlight").first.hover()
    page.locator("[role=menu] [role=menuitem]").filter(has=page.get_by_text("Red", exact=True)).first.click()
    note.reads(f"=={RED} By menu== too", "red from the right-click menu")
    note.write(f"a =={RED} marked== and ==plain== word\nin a new line\n\n§end")
    mark = page.locator(".cm-content .orden-highlight.tone-1")
    mark.wait_for()
    check(RED not in mark.inner_text(), "the colour is shown as an emoji")
    note.write("a §word§ here")
    page.wait_for_selector(".orden-bar-at")
    note.write(f"a =={RED} marked== word\nin a new line\n\n§end§")
    note.keys("Control+e")
    page.locator("article#write mark.tone-1", has_text="marked").wait_for()
    check(RED not in page.locator("article#write").inner_text(), "the reading view shows the colour as an emoji")
    check(page.locator("article#write p br").count() == 1, "a new line is not a new line when read")
    check(not page.locator(".orden-bar-at").count(), "the format bar stays over the reading view")
@DRIVE.part(**kit.DESK)
def card_text(page) -> None:
    note = Note(DRIVE, page, "some words§")
    page.evaluate(
        """async (text) => {
          const ws = window.ordenApp.workspace
          const path = ws.activeSpace.root.replace(/\\/+$/, '') + '/Board.canvas'
          await (await window.ordenApp.tasks()).writeFile(path, text)
          await ws.loadTree()
          await ws.openEntry(path, { activate: true })
        }""",
        json.dumps(BOARD),
    )
    node = page.locator('.node[data-id="t"]')
    node.dblclick()
    line = node.locator(".cm-content .cm-line").first
    line.dblclick(position={"x": 12, "y": 10})
    page.locator('.orden-bar-at button[aria-label="Highlight"]').click()
    DRIVE.waited(page, "document.querySelector('.node .cm-content .orden-highlight')?.textContent.includes('plain')", "the bar to mark words in a card", 5)
    note.keys("Escape")
    node.click()
    page.locator('.over button[aria-label="Size"]').click()
    page.locator('.orden-layer.panel button[aria-label="L"]').click()
    note.keys("Escape")
    page.locator('.over button[aria-label="Left"]').click()
    look = "(() => { const one = getComputedStyle(document.querySelector('.node .card')); return one.fontSize + ' ' + one.textAlign })()"
    DRIVE.waited(page, f"{look} === '24px center'", "a large centred card", 5)
    node.dblclick()
    held = line.inner_text()
    DRIVE.open_note(page, "Page")
    note.write("some §words§")
    page.locator('.orden-bar-at button[aria-label="Bold"]').first.click()
    note.reads("some **words**", "the bar formats the note in front")
    page.evaluate("() => { const ws = window.ordenApp.workspace; ws.openEntry(ws.files.find((one) => one.name === 'Board.canvas').path, { activate: true }) }")
    node.wait_for()
    now = node.inner_text().strip()
    check(now.replace("=", "") == held.replace("=", "").strip(), f"the card left open went from {held!r} to {now!r}")
    wait_for(page, "async () => ((await window.ordenApp.workspace.noteText(window.ordenApp.workspace.active.path)) ?? '').includes('center')", "the card's look to be written")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    node.wait_for()
    DRIVE.waited(page, f"{look} === '24px center'", "the card's look after a reload", 8)
def media(page, finger: bool) -> None:
    asked: list[str] = []
    page.on("request", lambda one: asked.append(one.url) if one.url.startswith("http") and not one.url.startswith((DRIVE.origin, "https://orden.so/")) else None)
    DRIVE.seed(page, f"# Media\n\n{MEDIA}", verbatim=True)
    DRIVE.open_note(page, "Media")
    seen = "[...document.querySelectorAll('.pane audio, .pane video, .pane .embed-web, .pane .chart-svg')]"
    def looks(where: str) -> None:
        for selector, count in COUNTED.items():
            check(page.locator(selector).count() == count, f"{where} draws {page.locator(selector).count()} {selector}, not {count}")
        check(page.evaluate(f"() => {seen}.every((one) => one.getBoundingClientRect().right <= innerWidth + 1)"), f"{where} runs off the screen")
    page.locator(".chart-svg").nth(1).wait_for(state="attached")
    looks("the editor")
    DRIVE.reading(page)
    page.locator(".chart-svg").nth(1).wait_for(state="attached")
    looks("the reading view")
    check(not asked, f"reading the note asked others for {asked[:3]}")
    card = page.locator(".embed-web")
    card.tap() if finger else card.click()
    frame = page.locator(".embed-web iframe")
    frame.wait_for()
    held = {one: frame.get_attribute(one) for one in ("sandbox", "referrerpolicy")}
    check("youtube-nocookie.com/embed/dQw4w9WgXcQ" in frame.get_attribute("src"), f"the frame shows {frame.get_attribute('src')}")
    check(held == {"sandbox": "allow-scripts allow-same-origin allow-presentation", "referrerpolicy": "origin"}, f"the frame is held as {held}")
@DRIVE.part(viewport={"width": 1180, "height": 3000})
def media_desk(page) -> None:
    media(page, False)
@DRIVE.part(**{**kit.PHONE, "viewport": {"width": 390, "height": 3000}})
def media_phone(page) -> None:
    media(page, True)
@DRIVE.part(**kit.PHONE)
def words_alike(page) -> None:
    DRIVE.seed(page, "# Alike\n\nPlain words\n\n- [x] Done words\n  - Under words\n\nThen\n\n1. First words\n   - Inner words\n     - Deep words\n", verbatim=True)
    DRIVE.open_note(page, "Alike")
    page.get_by_text("Under words").first.wait_for()
    looks = """() => ['Plain words', 'Done words', 'Under words', 'First words', 'Inner words', 'Deep words'].map((words) => {
      const texts = document.createTreeWalker(document.querySelector('article.orden-write, .cm-content'), NodeFilter.SHOW_TEXT)
      while (texts.nextNode()) if (texts.currentNode.data.includes(words)) break
      const range = document.createRange()
      range.selectNode(texts.currentNode)
      const left = words === 'Plain words' ? Math.round(range.getBoundingClientRect().left) : 0
      const line = texts.currentNode.parentElement.closest('.cm-line, li, p')
      const number = line.querySelector('.orden-ordered-mark')
      const mark = words !== 'First words' ? null : number ? getComputedStyle(number.querySelector('*') ?? number) : getComputedStyle(line, '::marker')
      const dot = /Inner|Deep/.test(words) ? getComputedStyle(line.querySelector('.orden-bullet') ?? line, '::before') : null
      return [words, left, getComputedStyle(texts.currentNode.parentElement).color, mark?.color, dot && [dot.backgroundColor, dot.boxShadow, dot.borderRadius]]
    })"""
    written = page.evaluate(looks)
    check(written[0][2] == written[2][2] != written[1][2], f"only a done task is muted: {written}")
    read_and_back(page, lambda: check(page.evaluate(looks) == written, f"read as {page.evaluate(looks)}, written as {written}"))
raise SystemExit(DRIVE.play("every block is drawn where it is written, in both views, and nothing outside loads unasked"))
