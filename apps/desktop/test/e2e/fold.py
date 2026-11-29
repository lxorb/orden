import json
from playwright.sync_api import Browser, Page
import phone_kit
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
NOTE = """# Chapter one

The first words of the chapter, long enough to see.

## Under one

Something nested here.

- a list item
  - a child of it
  - another child

> [!note]
> A callout with something in it.

```js
const answer = 41 + 1
```

| Kind | Size |
| --- | ---: |
| Image | 288 |

```mermaid
graph TD
  A --> B
```

# Chapter two

The second chapter, so there is more than one to fold.
"""
RIGHT_TO_LEFT = """The last words of the chapter in English run long enough to reach the far edge of a phone.
## פרק בעברית
שורה בעברית מתחת לכותרת, ארוכה מספיק כדי לגלוש לשורה נוספת בטלפון.

- פריט ברשימה
  - ילד של הפריט
- פריט שני

"""
TOUCH = (
    NOTE.replace("in it.\n", "in it.\n\n> [!tip]+ A tip that folds\n> Inside the tip.\n")
    .replace("  - another child\n", "    - a grandchild of it\n  - another child\n")
    .replace("# Chapter two", RIGHT_TO_LEFT + "# Chapter two")
)
OTHER = "# Elsewhere\n\nA second note, to come back from.\n"
SEED = """
async ([first, second]) => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  const path = await ws.noteFrom(first, root)
  await ws.writeNoteText(path, (await ws.noteText(path)) ?? '', first)
  await ws.noteFrom(second, root)
  await ws.loadTree()
  return ws.notes.map((one) => one.path)
}
"""
STATE = """
() => ({
  hinges: document.querySelectorAll('.orden-fold-hinge').length,
  marks: document.querySelectorAll('.orden-folded').length,
  lines: document.querySelectorAll('.cm-content .cm-line').length,
  shown: [...document.querySelectorAll('.cm-content .cm-line')]
    .map((line) => line.textContent.trim())
    .filter((text) => text.length),
})
"""
PLACEMENT = """
() => [...document.querySelectorAll('.orden-fold-hinge')].filter((hinge) => hinge.getClientRects().length).map((hinge) => {
  const line = hinge.closest('.cm-line')
  const box = line.getBoundingClientRect()
  const mark = hinge.getBoundingClientRect()
  const row = Number.parseFloat(getComputedStyle(line).lineHeight) || box.height
  const rtl = getComputedStyle(line).direction === 'rtl'

  return {
    kind: [...line.classList].filter((one) => one.startsWith('orden-')).join(' ') || 'plain',
    text: line.textContent.trim().slice(0, 22),
    rtl,
    gap: Math.round(rtl ? mark.left - box.right : box.left - mark.right),
    left: Math.round(rtl ? box.right : box.left),
    into: Math.round(mark.top + mark.height / 2 - box.top),
    row: Math.round(row),
  }
})
"""
THUMBS = """
() => {
  const edges = (rect) => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom })
  const shown = [...document.querySelectorAll('.orden-fold-hinge')].filter((hinge) => hinge.getClientRects().length)
  const hinges = shown.map((hinge) => {
    const line = hinge.closest('.cm-line')
    const box = line.getBoundingClientRect()
    const rect = hinge.getBoundingClientRect()
    return {
      ...edges(rect),
      text: line.textContent.trim().slice(0, 22),
      boxed: line.classList.contains('orden-box-foldable'),
      rtl: getComputedStyle(line).direction === 'rtl',
      opacity: getComputedStyle(hinge).opacity,
      width: rect.width,
      height: rect.height,
      row: Number.parseFloat(getComputedStyle(line).lineHeight) || box.height,
      line: [box.left, box.right],
    }
  })
  const words = []
  for (const line of document.querySelectorAll('.cm-content .cm-line')) {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || node.parentElement.closest('.orden-fold')) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) {
        if (rect.width && rect.height) words.push({ ...edges(rect), text: node.textContent.trim().slice(0, 22) })
      }
    }
  }
  return { hinges, words }
}
"""
REVEAL = """
(() => {
  const [words, step] = %s
  const line = [...document.querySelectorAll('.cm-content .cm-line')].find((one) => one.textContent.includes(words))
  if (!line) {
    document.querySelector('.cm-scroller').scrollTop += step
    return false
  }
  line.scrollIntoView({ block: 'center' })
  return true
})()
"""
MOTION = """
(selector) => {
  const lines = [...document.querySelectorAll('.cm-content .cm-line')]
  const moving = document.getAnimations().filter((one) => {
    const target = one.effect?.target
    return target instanceof Element && target.classList.contains('cm-line')
  })

  return {
    moving: moving.length,
    marks: document.querySelectorAll('.orden-folded').length,
    folded: document.querySelector(selector)?.querySelector('.orden-fold-hinge')?.dataset.folded
      ?? null,
    tall: Math.round(document.querySelector('.cm-content').getBoundingClientRect().height),
    lines: lines.length,
  }
}
"""
PRESS = """
(selector) => {
  const hinge = document.querySelector(selector).querySelector('.orden-fold-hinge')
  const box = hinge.getBoundingClientRect()
  const where = {
    bubbles: true,
    button: 0,
    buttons: 1,
    detail: 1,
    clientX: box.left + box.width / 2,
    clientY: box.top + box.height / 2,
  }
  hinge.dispatchEvent(new MouseEvent('mousedown', where))
  hinge.dispatchEvent(new MouseEvent('mouseup', { ...where, buttons: 0 }))
  return (%s)(selector)
}
""" % MOTION.strip()
def state(page: Page) -> dict:
    return page.evaluate(STATE)
def folds(page: Page) -> list[list[int]]:
    return page.evaluate("() => window.ordenApp.workspace.active?.folds ?? []")
def audit_placement(page: Page, label: str, what: str) -> None:
    rows = page.evaluate(PLACEMENT)
    say(f"[{label}] the chevrons {what}:")
    for one in rows:
        say(
            f"    {one['kind']:<30} {one['text']!r:<26}"
            f" gap {one['gap']}px, {one['into']}px into a {one['row']}px row"
        )
    if len(rows) < 4:
        wrong(f"[{label}] too few chevrons {what} to compare: {len(rows)}")
        return
    for rtl in sorted({one["rtl"] for one in rows}):
        side = "right" if rtl else "left"
        column = [one for one in rows if one["rtl"] == rtl]
        gaps = sorted({one["gap"] for one in column})
        if len(gaps) != 1:
            wrong(f"[{label}] the chevrons {what} on the {side} do not stand in one column: gaps {gaps}")
        if gaps[0] < 4:
            wrong(f"[{label}] a chevron {what} on the {side} is on its block, not beside it: gaps {gaps}")
        edges = sorted({one["left"] for one in column})
        if len(edges) != 1:
            wrong(f"[{label}] the lines {what} do not share a {side} edge: {edges}")
    for one in rows:
        if not 0 <= one["into"] <= one["row"] + 24:
            wrong(
                f"[{label}] the chevron of {one['kind']} is not on the block's"
                f" first row: {one['into']}px into a {one['row']}px row"
            )
def drive_motion(page: Page, label: str, selector: str, at: int) -> None:
    say(f"[{label}] folding {selector} as a movement")
    page.locator(selector).first.hover()
    page.wait_for_timeout(250)
    start = page.evaluate(MOTION, selector)
    pressed = page.evaluate(PRESS, selector)
    say(f"[{label}] pressed: {json.dumps(pressed)}")
    if pressed["moving"] < 1:
        wrong("nothing moved when a fold was asked for")
    if pressed["marks"]:
        wrong("the fold landed before the lines it hides had gone")
    if pressed["folded"] != "true":
        wrong("the chevron did not turn as the movement started")
    if pressed["tall"] < start["tall"] - 2:
        wrong(f"the words below jumped up: {start['tall']}px became {pressed['tall']}px at once")
    shrunk = f"() => ({MOTION})({json.dumps(selector)}).tall < {start['tall']}"
    DRIVE.waited(page, shrunk, "the block to shrink while it was shutting", 5)
    midway = page.evaluate(MOTION, selector)
    say(f"[{label}] midway: {json.dumps(midway)}")
    shot(page, f"{at}-folding-midway")
    page.wait_for_timeout(600)
    landed = page.evaluate(MOTION, selector)
    say(f"[{label}] landed: {json.dumps(landed)}")
    if landed["moving"]:
        wrong("the movement never ended")
    if landed["marks"] != 1:
        wrong("the fold never landed")
    opened = page.evaluate(PRESS, selector)
    say(f"[{label}] opening: {json.dumps(opened)}")
    if opened["marks"]:
        wrong("the fold was still on while the lines grew back")
    if opened["moving"] < 1:
        wrong("the lines did not move on the way back")
    if opened["tall"] > landed["tall"] + 4:
        wrong(f"the note jumped open: {landed['tall']}px became {opened['tall']}px at once")
    page.wait_for_timeout(70)
    shot(page, f"{at + 1}-unfolding-midway")
    page.wait_for_timeout(600)
    back = page.evaluate(MOTION, selector)
    say(f"[{label}] open again: {json.dumps(back)}")
    if back["moving"]:
        wrong("the movement never ended on the way back")
    if back["tall"] < start["tall"] - 2:
        wrong(f"the lines did not grow all the way back: {back['tall']} of {start['tall']}px")
    shot(page, f"{at + 2}-open-after-moving")
def fresh(browser: Browser, label: str, finger: bool, still: bool = False, note: str = NOTE) -> Page:
    context = browser.new_context(
        viewport={"width": 1180, "height": 820} if not finger else {"width": 390, "height": 844},
        color_scheme="light",
        has_touch=finger,
        is_mobile=finger,
        reduced_motion="reduce" if still else "no-preference",
        **(
            {}
            if not finger
            else {
                "user_agent": "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36"
                " (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
            }
        ),
    )
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"[{label}] page error: {error}"))
    page.on(
        "console",
        lambda message: wrong(f"[{label}] console error: {message.text}")
        if message.type == "error"
        else None,
    )
    DRIVE.open(page)
    say(f"[{label}] the space holds {page.evaluate(SEED, [note, OTHER])}")
    page.wait_for_timeout(400)
    return page
def open_chapter(page: Page, label: str) -> None:
    page.evaluate(
        """async () => {
          const ws = window.ordenApp.workspace
          const note = ws.notes.find((one) => one.name.startsWith('Chapter'))
          await ws.openEntry(note.path, { activate: true })
        }"""
    )
    wait_for(page, "window.orden && document.querySelector('.cm-content')", f"[{label}] the editor")
    page.wait_for_timeout(600)
def drive_pointer(browser: Browser) -> None:
    page = fresh(browser, "desktop", finger=False)
    open_chapter(page, "desktop")
    before = state(page)
    say(f"[desktop] open: {json.dumps({k: before[k] for k in ('hinges', 'marks', 'lines')})}")
    shot(page, "01-open")
    if before["hinges"] < 4:
        wrong(f"too few chevrons for a note this shape: {before['hinges']}")
    if before["marks"]:
        wrong("something is folded in a note nobody has folded")
    heading = page.locator(".cm-line.orden-h1").first
    hidden = page.evaluate(
        "() => getComputedStyle(document.querySelector('.orden-fold-hinge')).opacity"
    )
    say(f"[desktop] a chevron nobody is pointing at: opacity {hidden}")
    if hidden != "0":
        wrong(f"the chevron is not calm: opacity {hidden}")
    heading.hover()
    page.wait_for_timeout(400)
    shown = page.evaluate(
        "() => getComputedStyle(document.querySelector('.orden-fold-hinge')).opacity"
    )
    say(f"[desktop] under the pointer: opacity {shown}")
    if shown != "1":
        wrong(f"the chevron does not come when the pointer is on the line: opacity {shown}")
    shot(page, "02-hover")
    page.locator(".orden-fold-hinge").first.click()
    page.wait_for_timeout(600)
    after = state(page)
    say(f"[desktop] folded by pointer: {json.dumps({k: after[k] for k in ('marks', 'lines')})}")
    shot(page, "03-folded-by-pointer")
    if after["marks"] != 1:
        wrong(f"a fold left no mark behind: {after['marks']} marks")
    if any("first words" in one.lower() for one in after["shown"]):
        wrong("the folded section is still on the page")
    page.evaluate(
        """() => {
          window.orden.dispatch({ selection: { anchor: 2 } })
          window.orden.focus()
        }"""
    )
    page.wait_for_timeout(500)
    revealed = state(page)
    say(f"[desktop] with the caret on the heading: {revealed['marks']} marks")
    shot(page, "04-folded-with-source-revealed")
    if revealed["marks"] != 1:
        wrong("the fold let go when the heading showed its source")
    if not any(one.startswith("# Chapter one") for one in revealed["shown"]):
        wrong("the heading did not show its own source with the caret on it")
    page.locator(".orden-fold-hinge").first.click()
    page.wait_for_timeout(500)
    if state(page)["marks"]:
        wrong("a second click did not open the fold")
    shot(page, "05-open-again")
    page.evaluate(
        """() => {
          const at = window.orden.state.doc.toString().indexOf('Something nested here')
          window.orden.dispatch({ selection: { anchor: at + 4 } })
          window.orden.focus()
        }"""
    )
    page.wait_for_timeout(300)
    page.keyboard.press("Control+Alt+BracketLeft")
    try:
        page.wait_for_function("document.querySelectorAll('.orden-folded').length > 0", timeout=5000, polling=50)
    except Exception:  # noqa: BLE001 - nothing folded, which the check below says
        pass
    caret = page.evaluate(
        """() => {
          const head = window.orden.state.selection.main.head
          const line = window.orden.state.doc.lineAt(head)
          return { line: line.number, text: line.text, marks: document.querySelectorAll('.orden-folded').length }
        }"""
    )
    say(f"[desktop] folded by keyboard: {json.dumps(caret)}")
    shot(page, "06-folded-by-keyboard")
    if caret["marks"] != 1:
        wrong("the chord folded nothing")
    if caret["text"].strip() not in ("## Under one", "Under one"):
        wrong(f"the caret was not brought up to the line that owns the fold: {caret['text']!r}")
    page.keyboard.press("Control+o")
    page.wait_for_timeout(400)
    page.keyboard.type("> Fold everything")
    page.wait_for_timeout(600)
    shot(page, "07-palette")
    page.keyboard.press("Enter")
    together = page.evaluate(MOTION, ".cm-line.orden-h1")
    say(f"[desktop] folding everything: {json.dumps(together)}")
    if together["moving"] < 1:
        wrong("folding everything moved nothing")
    wait_for(page, "() => document.querySelectorAll('.orden-folded').length >= 2", "the marks of everything folded", 15)
    page.wait_for_timeout(300)
    outline = state(page)
    say(f"[desktop] the outline: {json.dumps(outline['shown'])}")
    shot(page, "08-outline")
    if outline["marks"] != 2:
        wrong(f"fold everything did not leave one mark per chapter: {outline['marks']}")
    if any("nested" in one for one in outline["shown"]):
        wrong("something inside a folded chapter is still on the page")
    written = folds(page)
    say(f"[desktop] written down: {json.dumps(written)}")
    if len(written) < 2:
        wrong(f"the folds were not written down: {written}")
    if written != sorted(written):
        wrong(f"the folds were written down out of document order: {written}")
    page.evaluate(
        """async () => {
          const ws = window.ordenApp.workspace
          const other = ws.notes.find((one) => one.name.startsWith('Elsewhere'))
          await ws.openEntry(other.path, { activate: true })
        }"""
    )
    page.wait_for_timeout(700)
    shot(page, "09-elsewhere")
    open_chapter(page, "desktop")
    back = state(page)
    say(f"[desktop] back on the chapter: {back['marks']} marks")
    shot(page, "10-back-still-folded")
    if back["marks"] != 2:
        wrong(f"the folds did not come back with the note: {back['marks']} marks")
    page.reload(wait_until="domcontentloaded")
    wait_for(page, "window.orden && document.querySelector('.cm-content')", "[desktop] the reload")
    page.wait_for_timeout(1200)
    restarted = state(page)
    say(f"[desktop] after a reload: {restarted['marks']} marks")
    shot(page, "11-after-reload")
    if restarted["marks"] != 2:
        wrong(f"the folds did not survive a reload: {restarted['marks']} marks")
    page.locator(".cm-content").click()
    page.keyboard.press("Control+Alt+BracketRight")
    apart = page.evaluate(MOTION, ".cm-line.orden-h1")
    say(f"[desktop] unfolding everything: {json.dumps(apart)}")
    if apart["moving"] < 1:
        wrong("unfolding everything moved nothing")
    page.wait_for_timeout(600)
    opened = state(page)
    say(f"[desktop] unfolded: {opened['marks']} marks, {opened['lines']} lines")
    shot(page, "12-unfolded-everything")
    if opened["marks"]:
        wrong("unfold everything left something folded")
    page.evaluate(
        """() => {
          window.orden.dispatch({ selection: { anchor: 2 } })
          window.orden.focus()
        }"""
    )
    page.keyboard.press("Control+Alt+BracketLeft")
    page.wait_for_timeout(900)
    over = state(page)
    say(f"[desktop] a chapter holding a diagram and a table, folded: {over['marks']} marks")
    shot(page, "13-folded-over-a-diagram")
    if over["marks"] != 1:
        wrong("folding over a rendered diagram did not hold")
    page.keyboard.press("Control+Alt+BracketRight")
    page.wait_for_timeout(700)
    audit_placement(page, "desktop", "beside their blocks")
    page.locator(".cm-line.orden-code-open").first.hover()
    page.wait_for_timeout(300)
    shot(page, "14-chevron-beside-a-fence")
    page.evaluate("() => window.ordenApp.modes.toggleLineNumbers(window.orden)")
    page.wait_for_timeout(500)
    audit_placement(page, "desktop", "with line numbers on")
    shot(page, "15-chevron-with-line-numbers")
    page.evaluate("() => window.ordenApp.modes.toggleLineNumbers(window.orden)")
    page.wait_for_timeout(400)
    drive_motion(page, "desktop", ".cm-line.orden-code-open", 16)
    drive_motion(page, "desktop", ".cm-line.orden-h1", 19)
    page.context.close()
def reveal(page: Page, words: str, step: int = 200) -> None:
    DRIVE.waited(page, REVEAL % json.dumps([words, step]), f"the line {words!r} on screen", 10)
    page.wait_for_timeout(400)
def thumbs(page: Page, where: str) -> list[dict]:
    seen = page.evaluate(THUMBS)
    boxes = seen["hinges"]
    say(f"[phone] the chevrons {where}: {json.dumps(boxes)}")
    for one in boxes:
        if one["opacity"] != "1":
            wrong(f"a screen with no pointer has no chevron to tap at {one['text']!r}")
        if one["width"] < 47.5:
            wrong(f"the tap target at {one['text']!r} is narrower than a thumb: {one['width']}px")
        if one["height"] < min(47.5, one["row"] - 3):
            wrong(f"the tap target at {one['text']!r} is lower than its row: {one['height']} of {one['row']}px")
        if one["rtl"] and one["left"] < one["line"][1] + 3:
            wrong(f"the chevron of {one['text']!r}, written right to left, is not beside its right edge")
    for at, one in enumerate(boxes):
        for other in boxes[at + 1 :]:
            if meet(one, other, 1):
                wrong(f"the touch targets of {one['text']!r} and {other['text']!r} overlap")
        for words in seen["words"]:
            if meet(one, words, 1):
                wrong(f"the chevron of {one['text']!r} covers the words {words['text']!r}")
    probed = json.loads(page.evaluate(phone_kit.PROBE))
    for found in probed["crowded"]:
        if "orden-fold" in found:
            wrong(f"touch targets on each other {where}: {found}")
    for found in probed["overlapping"]:
        if "cm-line" in found:
            wrong(f"overlapping text {where}: {found}")
    return boxes
def drive_finger(browser: Browser) -> None:
    page = fresh(browser, "phone", finger=True, note=TOUCH)
    open_chapter(page, "phone")
    top = thumbs(page, "at the top")
    shot(page, "20-phone-open")
    audit_placement(page, "phone", "at a thumb's size")
    reveal(page, "a child of it")
    shot(page, "22-phone-nested")
    reveal(page, "פרק בעברית")
    low = thumbs(page, "by the lines written right to left")
    shot(page, "23-phone-right-to-left")
    audit_placement(page, "phone", "beside lines written both ways")
    boxes = top + low
    if not any(one["boxed"] for one in boxes):
        wrong("the folding callout has no chevron")
    if not any(one["rtl"] for one in boxes):
        wrong("the lines written right to left have no chevron")
    if not any(stacked(one, other) for one in top for other in top if one is not other):
        wrong("no two chevrons stand closer than a thumb, so their touch targets were never tried")
    reveal(page, "Chapter one", -200)
    page.locator(".orden-fold-hinge").first.tap()
    page.wait_for_timeout(700)
    tapped = state(page)
    say(f"[phone] tapped: {tapped['marks']} marks")
    shot(page, "21-phone-folded")
    if tapped["marks"] != 1:
        wrong("a tap folded nothing")
    page.context.close()
def stacked(one: dict, other: dict) -> bool:
    apart = abs(one["top"] + one["bottom"] - other["top"] - other["bottom"]) / 2
    return meet({**one, "top": 0, "bottom": 1}, {**other, "top": 0, "bottom": 1}, 0) and apart < 47.5
def meet(one: dict, other: dict, by: float) -> bool:
    wide = min(one["right"], other["right"]) - max(one["left"], other["left"])
    tall = min(one["bottom"], other["bottom"]) - max(one["top"], other["top"])
    return wide > by and tall > by
def drive_still(browser: Browser) -> None:
    page = fresh(browser, "still", finger=False, still=True)
    open_chapter(page, "still")
    pressed = page.evaluate(PRESS, ".cm-line.orden-h1")
    say(f"[still] pressed: {json.dumps(pressed)}")
    shot(page, "30-still-folded")
    if pressed["moving"]:
        wrong("a fold moved for somebody who asked for no movement")
    if pressed["marks"] != 1:
        wrong("the fold did not simply happen")
    page.context.close()
def main() -> int:
    with DRIVE.session() as browser:
        say("--- a pointer ---")
        drive_pointer(browser)
        say("--- a finger ---")
        drive_finger(browser)
        say("--- as little movement as possible ---")
        drive_still(browser)
    return DRIVE.verdict("a note folds, stays folded, and comes back folded")
raise SystemExit(main())
