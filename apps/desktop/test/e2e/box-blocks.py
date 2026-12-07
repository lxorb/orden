import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot = DRIVE.say, DRIVE.wrong, DRIVE.shot
BLOCKS = (
    "Words before.\n\n"
    "| Task | Owner |\n| --- | --- |\n| Draft | Ana |\n| Review | Ben |\n\n"
    "```js\nlet total = 1\n```\n\n"
    "```mermaid\ngraph LR\nA-->B\n```\n\n"
    "$$\nx^2 + y^2 = z^2\n$$\n\n"
    "- one\n- two\n  - deeper\n\n"
    "![[Agenda]]\n\n"
    "Words after."
)
def boxed(lead: str, text: str) -> str:
    return "\n".join(f"{lead} {line}".rstrip() for line in text.split("\n"))
AGENDA = "# Agenda\n\nStand-up at nine.\n"
NOTES = {
    "Quote box": boxed(">", BLOCKS),
    "Callout box": "> [!note] Every block\n" + boxed(">", BLOCKS) + "\n\n> [!tip] Ends in a table\n> | a | b |\n> | - | - |\n> | 1 | 2 |",
    "Nested box": "> [!warning] Outer\n> Outer words.\n>\n> > [!tip] Inner\n" + boxed("> >", BLOCKS),
}
WRITTEN = """
() => {
  const content = [...document.querySelectorAll('.cm-content')].find((one) => one.getClientRects().length > 0)
  const lineOf = (one) => one.closest('.cm-line')
  const inBox = (selector) => [...content.querySelectorAll(selector)].filter((one) => lineOf(one)?.classList.contains('orden-quote'))
  const fits = (one) => {
    const inner = one.getBoundingClientRect()
    const outer = lineOf(one).getBoundingClientRect()
    return inner.width > 0 && inner.left >= outer.left - 1 && inner.right <= outer.right + 1
  }
  const found = {}
  for (const [name, selector] of Object.entries({
    table: '.orden-table-wrap table',
    diagram: '.orden-diagram',
    maths: '.orden-math-block',
    embed: '.orden-embed',
  })) {
    const all = inBox(selector)
    found[name] = { count: all.length, fits: all.every(fits) }
  }
  found.source = [...content.querySelectorAll('.cm-line.orden-table')].length
  found.code = [...content.querySelectorAll('.cm-line.orden-code.orden-quote')].length
  found.bullets = inBox('.orden-bullet, .cm-bullet, [class*="bullet"]').length
  const tableLine = inBox('.orden-table-wrap').map(lineOf).at(-1)
  found.edges = [...new Set([...content.querySelectorAll('.cm-line.orden-box-inner')].map((one) => Math.round(one.getBoundingClientRect().left)))]
  found.lastTableFoot = tableLine ? tableLine.classList.contains('orden-box-foot') : null
  return found
}
"""
READ = """
() => {
  const visible = (one) => one.getClientRects().length > 0
  const boxOf = (one) => one.parentElement?.closest('.callout, blockquote')
  const inBox = (selector) => [...document.querySelectorAll(`article.orden-write ${selector}`)].filter((one) => visible(one) && boxOf(one))
  const fits = (one) => {
    const inner = one.getBoundingClientRect()
    const outer = boxOf(one).getBoundingClientRect()
    return inner.width > 0 && inner.left >= outer.left - 1 && inner.right <= outer.right + 1
  }
  const found = {}
  for (const [name, selector] of Object.entries({
    table: 'table',
    diagram: 'figure.diagram',
    maths: '.math-block',
    embed: 'figure.embed',
    code: 'pre',
    list: 'li',
  })) {
    const all = inBox(selector)
    found[name] = { count: all.length, fits: all.every(fits) }
  }
  return found
}
"""
EDIT = """
() => {
  const cell = [...document.querySelectorAll('.cm-content td')].find((one) => one.textContent.trim() === 'Ana')
  if (!cell) return false
  cell.focus()
  const range = document.createRange()
  range.selectNodeContents(cell)
  range.collapse(false)
  const picked = getSelection()
  picked.removeAllRanges()
  picked.addRange(range)
  return true
}
"""
def written(page: Page, name: str, scheme: str) -> None:
    DRIVE.open_note(page, name)
    page.locator(".cm-content:visible").first.focus()
    page.keyboard.press("Control+End")
    page.wait_for_timeout(1500)
    shot(page, f"{name.split()[0].lower()}-written-{scheme}", full_page=True)
    found = page.evaluate(WRITTEN)
    say(f"[{scheme}] {name}, written: {json.dumps(found)}")
    for kind in ("table", "diagram", "maths", "embed"):
        if not found[kind]["count"]:
            wrong(f"[{scheme}] {name}: the {kind} is not drawn inside the box in the editor")
        elif not found[kind]["fits"]:
            wrong(f"[{scheme}] {name}: the {kind} spills out of the box in the editor")
    if found["source"]:
        wrong(f"[{scheme}] {name}: {found['source']} table lines are left as source in the editor")
    if not found["code"]:
        wrong(f"[{scheme}] {name}: the code block is not dressed as code inside the box")
    if len(found["edges"]) > 1:
        wrong(f"[{scheme}] {name}: the inner box's lines do not line up: {found['edges']}")
    if name == "Callout box" and found["lastTableFoot"] is not True:
        wrong(f"[{scheme}] a callout that ends in a table leaves its box open: {found['lastTableFoot']}")
def read(page: Page, name: str, scheme: str) -> None:
    DRIVE.open_note(page, name)
    DRIVE.reading(page)
    page.wait_for_timeout(1500)
    shot(page, f"{name.split()[0].lower()}-reading-{scheme}", full_page=True)
    found = page.evaluate(READ)
    say(f"[{scheme}] {name}, read: {json.dumps(found)}")
    for kind, one in found.items():
        if not one["count"]:
            wrong(f"[{scheme}] {name}: the {kind} is not drawn inside the box in the reading view")
        elif not one["fits"]:
            wrong(f"[{scheme}] {name}: the {kind} spills out of the box in the reading view")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_timeout(600)
def edit(page: Page) -> None:
    DRIVE.open_note(page, "Quote box")
    page.locator(".cm-content:visible").first.focus()
    page.keyboard.press("Control+End")
    page.wait_for_timeout(800)
    if not page.evaluate(EDIT):
        wrong("no cell of the quoted table to type in")
        return
    page.keyboard.type(" Lee", delay=20)
    page.wait_for_timeout(300)
    page.locator(".cm-content .cm-line:visible", has_text="After the box.").first.click()
    page.wait_for_timeout(600)
    text = page.evaluate("() => window.orden.state.doc.toString()")
    rows = [line for line in text.split("\n") if "|" in line]
    say(f"the quoted table after typing: {json.dumps(rows)}")
    if not any("Ana Lee" in line for line in rows):
        wrong(f"typing in a quoted table cell did not reach the note: {rows}")
    if any(not line.startswith("> ") for line in rows):
        wrong(f"typing in a quoted table cell lost the quote marks: {rows}")
def drive(browser: Browser) -> None:
    for scheme in ("light", "dark"):
        page = DRIVE.page(browser, viewport={"width": 1180, "height": 2200}, color_scheme=scheme)
        DRIVE.open(page)
        DRIVE.seed(page, AGENDA, *(f"# {name}\n\n{body}\n\nAfter the box.\n" for name, body in NOTES.items()))
        for name in NOTES:
            written(page, name, scheme)
            read(page, name, scheme)
        if scheme == "light":
            edit(page)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "every block is drawn inside a quote, a callout and a nested callout"))
