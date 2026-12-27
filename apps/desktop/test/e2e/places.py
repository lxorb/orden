import json
from playwright.sync_api import Browser, Page
from harness import Drive
from kit import DESK, png
from tabs_kit import WS, asset, front_is, opened, tab

DRIVE = Drive(__file__)
CLOSE = 4
BOX = "(document.querySelector('article.orden-write')?.closest('.scroller') ?? window.orden.scrollDOM)"
PAGE = "(document.querySelector('article.orden-write') ?? window.orden.contentDOM)"
PART = (
    "## Part kw{n}a\n\nWords of kw{n}b run on for a while, with $x_{n}$ inline and more words to wrap the line, "
    "so that the last of them stand under the first and kw{n}f is where they end.\n\n"
    "$$\n\\text{{kw{n}c}} = \\frac{{i^2}}{{2}}\n$$\n\n![a picture](wide.png)\n\n> [!note] Callout kw{n}d\n> inside\n\n"
    "- item kw{n}e\n- another\n- a third\n- last kw{n}g\n\n```\nkw{n}h\n```\n\n![[Inner]]\n\n"
)
TOP = """(() => {
  const edge = window.orden.scrollDOM.getBoundingClientRect().top
  const line = [...window.orden.contentDOM.querySelectorAll('.cm-line')].find((one) => one.textContent && one.getBoundingClientRect().bottom > edge)
  return [line?.textContent, line ? Math.round(line.getBoundingClientRect().top - edge) : 0]
})()"""
AT = f"""
(word) => {{
  const edge = {BOX}.getBoundingClientRect().top
  const texts = document.createTreeWalker({PAGE}, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {{
    const from = texts.currentNode.data.indexOf(word)
    if (from < 0) continue
    const range = document.createRange()
    range.setStart(texts.currentNode, from)
    range.setEnd(texts.currentNode, from + word.length)
    const box = range.getBoundingClientRect()
    if (box.height) return {{ top: box.top - edge, seen: box.bottom > edge }}
  }}
  return null
}}
"""
STEADY = f"""
([word, lift]) => new Promise((done) => {{
  let same = 0, frames = 0
  const look = () => {{
    const at = ({AT})(word)
    if (at === null) {BOX}.scrollTop += 400
    else if (Math.abs(at.top + lift) > 1) {{ {BOX}.scrollTop += at.top + lift; same = 0 }}
    else same += 1
    if (same > 12 || ++frames > 300) done(at)
    else requestAnimationFrame(look)
  }}
  look()
}})
"""
AT_REST = f"""
(word) => new Promise((done) => {{
  let same = 0, frames = 0, was = null
  const look = () => {{
    const at = ({AT})(word)
    same = at && was && Math.abs(at.top - was.top) <= 0.5 ? same + 1 : 0
    was = at
    if (same > 12 || ++frames > 300) done(at)
    else requestAnimationFrame(look)
  }}
  look()
}})
"""
def turned(page: Page, word: str, was: float, read: bool, what: str) -> None:
    page.evaluate(f"() => {WS}.toggleReading()")
    page.locator("article.orden-write").first.wait_for(state="visible" if read else "detached")
    at = page.evaluate(AT_REST, word)
    kept = at and at["seen"] and abs(at["top"] - was) <= CLOSE
    DRIVE.check(kept, f"{word} was to stand {was} px from the top, {what} {at}")
@DRIVE.part(**DESK)
def reading_and_editing(page: Page) -> None:
    asset(page, "wide.png", png(800, 300), "image/png")
    parts = "".join(PART.format(n=n) for n in range(1, 9))
    tops = (
        "# Switching\n\n",
        "---\ntags: [one]\n---\n\n# Matter\n\nMatter words come first.\n\n",
        "# Picture\n\n![a picture](wide.png)\n\nPicture words come next.\n\n",
        "# Formula\n\n$$\n\\text{sum} = \\frac{i^2}{2}\n$$\n\n",
    )
    items = "".join(f"- item li{n:03}\n" for n in range(200))
    long = f"# Long\n\n{items}\n- one\n-\n- three\n\n" + "Words after it.\n\n" * 40
    DRIVE.seed(page, "# Inner\n\nInner words.\n", long, *(top + parts for top in tops))
    for name, word, lift in (
        ("Matter", "Matter words", 10),
        ("Picture", "Picture words", -12),
        ("Formula", "sum", 10),
        ("Switching", "Switching", 10),
        ("Switching", "kw1b", -25),
        ("Switching", "kw1f", 0),
        ("Switching", "Inner words", 10),
        ("Switching", "kw2a", 6),
        ("Switching", "kw2g", 6),
        ("Switching", "kw2h", 6),
        ("Switching", "kw3d", 0),
        ("Switching", "kw6b", -12),
        ("Long", "li150", 6),
        ("Long", "three", -4),
    ):
        DRIVE.open_note(page, name)
        DRIVE.settled(page)
        at = page.evaluate(STEADY, [word, lift])
        if DRIVE.check(at and at["seen"], f"{word} of {name} is not in sight to begin with"):
            for time in ("once", "twice"):
                turned(page, word, at["top"], True, f"turned to reading {time}")
                turned(page, word, at["top"], False, f"turned back to editing {time}")
def long_notes(page: Page, *names: str) -> None:
    DRIVE.seed(
        page, *(f"# {name}\n\n" + "\n\n".join(f"{name} line {at} runs on." for at in range(1, 200)) for name in names)
    )
def stands(page: Page, at: list, what: str) -> None:
    words, off = at
    there = f"(([words, off]) => words === {json.dumps(words)} && Math.abs(off - {off}) <= {CLOSE})({TOP})"
    if not DRIVE.waited(page, there, what, 10):
        DRIVE.say(f"left at {at}, now at {page.evaluate(f'() => {TOP}')}")
@DRIVE.part(**DESK)
def two_notes_in_one_tab(page: Page) -> None:
    long_notes(page, "Alder", "Birch")
    look = f"(name) => {WS}.openEntry({WS}.files.find((one) => one.name === name + '.md').path, {{ preview: true }})"
    shows = "window.orden?.state.doc.toString().includes('{} line 1 ')"
    page.evaluate(look, "Alder")
    DRIVE.wait_for(page, shows.format("Alder"), "Alder in the editor")
    DRIVE.settled(page)
    page.evaluate("() => { window.orden.scrollDOM.scrollTop = 1800 }")
    DRIVE.settled(page)
    left = page.evaluate(f"() => {TOP}")
    page.evaluate(look, "Birch")
    DRIVE.wait_for(page, shows.format("Birch"), "Birch in the same tab")
    DRIVE.settled(page)
    DRIVE.check(page.evaluate("() => window.orden.scrollDOM.scrollTop") == 0, "a note never read opened further down")
    page.evaluate(f"() => {WS}.goBack()")
    DRIVE.waited(page, f"({TOP})[0] === {json.dumps(left[0])}", "Alder gone back to, at the line it was left at", 10)
    page.evaluate("() => { window.orden.scrollDOM.scrollTop = 900 }")
    DRIVE.settled(page)
    left = page.evaluate(f"() => {TOP}")
    page.evaluate(f"() => {{ {WS}.keep({WS}.activeTabId); {WS}.openBlank() }}")
    page.evaluate(f"() => {WS}.split('row')")
    page.evaluate(f"() => {WS}.moveTab({WS}.tabs.find((one) => one.shown === 'Alder').id, {WS}.panes.focusedId)")
    DRIVE.wait_for(page, shows.format("Alder"), "Alder in the other pane")
    stands(page, left, "Alder moved to the other pane, where it was left")
@DRIVE.part(**DESK)
def switching_tabs(page: Page) -> None:
    names = ("Alder", "Birch")
    long_notes(page, *names)
    left = {}
    for name, top in (("Alder", 1800), ("Birch", 900)):
        DRIVE.open_note(page, name)
        DRIVE.wait_for(page, f"window.orden?.state.doc.toString().includes('{name} line 1 ')", f"{name} in the editor")
        page.evaluate(f"() => {{ window.orden.scrollDOM.scrollTop = {top} }}")
        DRIVE.wait_for(page, "window.orden.scrollDOM.scrollTop > 500", f"{name} scrolled")
        DRIVE.settled(page)
        left[name] = page.evaluate(f"() => {TOP}")
    for how in ("its tab", "the list", "its tab"):
        for name in names:
            if how == "its tab":
                page.locator(tab(name)).click()
            else:
                DRIVE.open_note(page, name)
            front_is(DRIVE, page, name, how)
            stands(page, left[name], f"{name} by {how} where it was left")
STATE = """
JSON.stringify([
  document.querySelector('[data-time-range] [role=radio][aria-checked=true]')?.textContent.trim(),
  document.querySelector('[data-time-range]')?.textContent.replace(/\\s+/g, ' ').trim(),
])
"""
@DRIVE.part(bare=True)
def a_view_as_it_was_left(browser: Browser) -> None:
    page = DRIVE.page(browser, **DESK)
    page.add_init_script(
        "localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-time']))"
    )
    DRIVE.open(page)
    opened(DRIVE, page, "Plan")
    page.evaluate(f"() => {WS}.openUnsaved('time', '{{\"view\":\"day\"}}', 'Time tracker')")
    page.locator("[data-time-range] [role=radio]", has_text="Week").first.click()
    page.locator('[data-time-range] button[aria-label*="revious"]').first.click()
    DRIVE.settled(page)
    before = page.evaluate(f"() => {STATE}")
    DRIVE.check(json.loads(before)[0] == "Week", f"the week was not chosen: {before}")
    page.locator(tab("Plan")).click()
    page.locator("[data-time-tab]").wait_for(state="hidden")
    page.locator(tab("Time tracker")).click()
    DRIVE.waited(page, f"{STATE} === {json.dumps(before)}", "the week looked at before", 10)
raise SystemExit(DRIVE.play("what was looked at stands where it was left"))
