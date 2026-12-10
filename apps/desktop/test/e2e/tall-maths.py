import io
from PIL import Image
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
DFRAC = r"\dfrac{f(x+\delta x)-f(x)}{\delta x}"
SUM = r"\displaystyle\sum_{i=1}^{n} x_i^2"
MATRIX = r"\begin{pmatrix} a & b \\ c & d \end{pmatrix}"
BRACKETS = r"\left(\dfrac{a}{b}\right)"
NOTE = rf"""# Tall maths

- [ ] **o.** plain
- [ ] **a.** $\frac{{f(x+\delta x)-f(x)}}{{\delta x}}$
- [ ] **b.** $\frac{{f(x+\delta x)-f(x-\delta x)}}{{2\delta x}}$
- [ ] **c.** $\operatorname{{Im}}\left(\frac{{f(x+i\delta x)}}{{\delta x}}\right)$
- [ ] **d.** ${DFRAC}$

Plain line

Ordinary $f(x) = \sin(x)$ and $x^2 + y_i$

Ordinary $\hat{{A}} \sqrt{{x}} \left(\frac{{a}}{{b}}\right)$

PA ${DFRAC}$ and ${SUM}$\
PB ${MATRIX}$ and ${BRACKETS}$

- BO plain
- BA ${DFRAC}$
- BB ${SUM}$

Loose

- LO plain

- LA ${MATRIX}$

1. NO plain
2. NA ${BRACKETS}$
3. NB ${DFRAC}$

> QA ${DFRAC}$\
> QB ${SUM}$

> [!note]
> CA ${MATRIX}$\
> CB ${DFRAC}$

| TO plain |
| --- |
| TA ${DFRAC}$ |
| TB ${SUM}$ |

## HA ${DFRAC}$
HB ${BRACKETS}$
"""
LISTS = {
    "checklist": ("o.", ["a.", "b.", "c.", "d."]),
    "bullets": ("BO", ["BA", "BB"]),
    "loose bullets": ("LO", ["LA"]),
    "numbers": ("NO", ["NA", "NB"]),
}
ORDINARY = ["Ordinary"]
BOXES = """
(root) => {
  const scope = document.querySelector(root)
  const inMath = (node) => node.parentElement?.closest('.katex')
  const fragments = []
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (inMath(node) || !node.data.trim()) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) fragments.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right, text: node.data.trim().slice(0, 12) })
  }
  const maths = []
  for (const katex of scope.querySelectorAll('.katex')) {
    if (katex.closest('.katex-display')) continue
    const struts = [...katex.querySelectorAll('.katex-strut')]
    if (!struts.length) continue
    const first = struts[0]
    const depth = -parseFloat(first.style.verticalAlign || '0') * parseFloat(getComputedStyle(first).fontSize)
    const box = { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity }
    for (const strut of struts) {
      const r = strut.getBoundingClientRect()
      box.top = Math.min(box.top, r.top)
      box.bottom = Math.max(box.bottom, r.bottom)
    }
    const k = katex.getBoundingClientRect()
    box.left = k.left
    box.right = k.right
    const host = katex.parentElement
    const look = getComputedStyle(host)
    const room = (parseFloat(look.lineHeight) - parseFloat(look.fontSize)) / 2
    const line = katex.closest('.cm-line, li, p, td, th, h1, h2, h3')
    maths.push({ ...box, baseline: first.getBoundingClientRect().bottom - depth, room, text: (line?.textContent ?? '').trim().slice(0, 12), ordinary: !!line?.textContent.includes('Ordinary') })
  }
  return { fragments, maths }
}
"""
WORD = """
([root, word]) => {
  const walker = document.createTreeWalker(document.querySelector(root), NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.data.indexOf(word)
    if (at < 0 || node.parentElement.closest('.katex')) continue
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + word.length)
    const r = range.getBoundingClientRect()
    const line = node.parentElement.closest('.cm-line') ?? node.parentElement.closest('li')
    const lr = line.getBoundingClientRect()
    const box = line.querySelector('input[type="checkbox"], .orden-bullet, .orden-ordered-mark')
    const marker = box?.getBoundingClientRect()
    const em = parseFloat(getComputedStyle(line).fontSize)
    return {
      word: (r.top + r.bottom) / 2,
      marker: marker ? (marker.top + marker.bottom) / 2 : null,
      strip: { x: lr.left - 1.6 * em, y: lr.top, width: 1.6 * em - 1, height: lr.height },
      height: lr.height,
    }
  }
  return null
}
"""
LINE_HEIGHTS = """
(words) => {
  const out = {}
  for (const line of document.querySelectorAll('.cm-content > .cm-line, article.orden-write :is(li, p)')) {
    const text = line.textContent.trim()
    for (const word of words) if (text.startsWith(word)) out[text.slice(0, 40)] = line.getBoundingClientRect().height
  }
  return out
}
"""
def ink_middle(page: Page, strip: dict) -> float | None:
    grey = Image.open(io.BytesIO(page.screenshot(clip=strip))).convert("L")
    width, height = grey.size
    ground = grey.getpixel((0, 0))
    rows = [y for y in range(height) if any(abs(grey.getpixel((x, y)) - ground) > 40 for x in range(width))]
    if not rows:
        return None
    return strip["y"] + (rows[0] + rows[-1] + 1) / 2 * strip["height"] / height
def check_room(page: Page, root: str, where: str) -> None:
    seen = page.evaluate(BOXES, root)
    tall = [one for one in seen["maths"] if not one["ordinary"]]
    if len(tall) < 20:
        wrong(f"[{where}] only {len(tall)} formulas were drawn")
    for math in tall:
        near = 2 * math["room"]
        least = math["room"] / 2
        for other in seen["fragments"] + [one for one in seen["maths"] if one is not math]:
            if other["right"] < math["left"] - near or other["left"] > math["right"] + near:
                continue
            if other["top"] < math["baseline"] < other["bottom"] or other["top"] == math["top"]:
                continue
            if other["bottom"] <= math["baseline"]:
                gap = math["top"] - other["bottom"]
            else:
                gap = other["top"] - math["bottom"]
            if gap < least:
                wrong(
                    f"[{where}] the formula in {math['text']!r} comes {gap:.1f}px from {other['text']!r} on the next line,"
                    f" under the {least:.1f}px a line keeps"
                )
def check_markers(page: Page, root: str, where: str) -> None:
    for kind, (plain, tall) in LISTS.items():
        def offset(word: str) -> float | None:
            seen = page.evaluate(WORD, [root, word])
            if seen is None:
                wrong(f"[{where}] {word!r} is not drawn")
                return None
            marker = seen["marker"]
            if marker is None and kind != "checklist":
                marker = ink_middle(page, seen["strip"])
            if marker is None:
                wrong(f"[{where}] the {kind} marker of {word!r} is not drawn")
                return None
            return marker - seen["word"]
        base = offset(plain)
        if base is None:
            continue
        for word in tall:
            off = offset(word)
            if off is not None and abs(off - base) > 1.5:
                wrong(f"[{where}] the {kind} marker of {word!r} sits {off - base:+.1f}px off its first line's words")
def check_ordinary(page: Page, where: str, plain: str, words: list[str]) -> None:
    heights = page.evaluate(LINE_HEIGHTS, [plain, *words])
    base = next((height for text, height in heights.items() if text.startswith(plain)), None)
    if base is None:
        wrong(f"[{where}] no {plain!r} line to measure against")
        return
    for text, height in heights.items():
        if abs(height - base) > 0.5:
            wrong(f"[{where}] {text!r} is {height:.1f}px tall, not the {base:.1f}px of a plain line")
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 2200}, color_scheme="dark", reduced_motion="reduce")
    DRIVE.open(page)
    DRIVE.seed(page, NOTE)
    DRIVE.open_note(page, "Tall maths")
    page.evaluate("() => window.orden.dispatch({ selection: { anchor: 0 } })")
    wait_for(page, "document.querySelectorAll('.cm-content .katex').length >= 24", "the formulas in the editor")
    DRIVE.settled(page)
    shot(page, "editor")
    check_room(page, ".cm-content", "editor")
    check_markers(page, ".cm-content", "editor")
    check_ordinary(page, "editor", "Plain line", ORDINARY)
    DRIVE.reading(page)
    wait_for(page, "document.querySelectorAll('article.orden-write .katex').length >= 24", "the formulas in the reading view")
    DRIVE.settled(page)
    shot(page, "reading")
    check_room(page, "article.orden-write", "reading view")
    check_markers(page, "article.orden-write", "reading view")
    check_ordinary(page, "reading view", "Plain line", ORDINARY)
raise SystemExit(DRIVE.run(drive, "tall inline formulas keep a line's room from their neighbours, and markers stay on the first line"))
