import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
NOTE = "# Slash\n\nSomething already written.\n"
SEED = """
async (note) => {
  const ws = window.ordenApp.workspace
  await ws.noteFrom(note, ws.activeSpace.root)
  await ws.loadTree()
  const found = ws.notes.find((one) => one.name.startsWith('Slash'))
  await ws.openEntry(found.path, { activate: true })
  return found.name
}
"""
ROWS = """
() => [...document.querySelectorAll('.cm-tooltip-autocomplete li')].map(
  (one) => one.textContent,
)
"""
LOOK = """
() => {
  const menu = document.querySelector('.cm-tooltip-autocomplete')
  const list = menu?.querySelector('ul')
  const rows = [...(list?.querySelectorAll('li') ?? [])]
  return {
    hint: (() => {
      const marked = document.querySelector('.cm-content .orden-slash-hint')
      return marked ? getComputedStyle(marked, '::after').content.replace(/^"|"$/g, '') : null
    })(),
    under: (() => {
      const view = window.orden
      const caret = view.coordsAtPos(view.state.selection.main.head)
      return !!menu && !!caret && menu.getBoundingClientRect().top >= caret.bottom - 1
    })(),
    sections: list ? list.querySelectorAll('completion-section').length : 0,
    bare: rows.filter((one) => !one.querySelector('svg.orden-slash-icon')).map((one) => one.textContent),
    bar: !!menu?.querySelector('.orden-scrollbar'),
    native: list ? list.offsetWidth - list.clientWidth : -1,
    first: rows[0]?.textContent ?? null,
  }
}
"""
def keys_down(page: Page, times: int) -> None:
    for _ in range(times):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(40)
    page.wait_for_timeout(300)
def fresh(browser: Browser, finger: bool) -> Page:
    context = browser.new_context(
        viewport={"width": 420, "height": 880} if finger else {"width": 1180, "height": 820},
        color_scheme="light",
        has_touch=finger,
        is_mobile=finger,
        **(
            {
                "user_agent": "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36"
                " (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
            }
            if finger
            else {}
        ),
    )
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    say(f"the space holds {page.evaluate(SEED, NOTE)}")
    wait_for(page, "window.orden && document.querySelector('.cm-content')", "the editor")
    page.wait_for_timeout(700)
    return page
def caret_at_end(page: Page) -> None:
    page.evaluate(
        """() => {
          const doc = window.orden.state.doc
          window.orden.dispatch({
            changes: { from: doc.length, insert: '\\n\\n' },
            selection: { anchor: doc.length + 2 },
          })
          window.orden.focus()
        }"""
    )
    page.wait_for_timeout(300)
def drive(browser: Browser) -> None:
    page = fresh(browser, finger=False)
    caret_at_end(page)
    page.keyboard.type("/", delay=30)
    page.wait_for_timeout(600)
    rows = page.evaluate(ROWS)
    say(f"[slash] {len(rows)} rows, first: {json.dumps(rows[:4])}")
    shot(page, "01-open")
    look = page.evaluate(LOOK)
    say(f"[look] {json.dumps(look)}")
    if look["hint"] != "Type to search":
        wrong(f"the line after the slash does not say Type to search: {look['hint']}")
    if not look["under"]:
        wrong("the menu covers the line it was opened on")
    if look["sections"] < 3:
        wrong(f"the rows are not in groups: {look['sections']} group names")
    if look["bare"]:
        wrong(f"rows without an icon: {look['bare']}")
    if not look["bar"] or look["native"] != 0:
        wrong(f"the list does not scroll with Orden's own scrollbar: {look}")
    if not (look["first"] or "").startswith("Paragraph"):
        wrong(f"the menu does not start with Paragraph: {look['first']}")
    keys_down(page, 15)
    shot(page, "01b-keys")
    if len(rows) < 15:
        wrong(f"the slash offered {len(rows)} blocks")
    if not any("Table" in one for one in rows):
        wrong("the blocks the Paragraph menu offers are not all here")
    page.keyboard.type("tab", delay=40)
    page.wait_for_timeout(600)
    narrowed = page.evaluate(ROWS)
    say(f"[/tab] {json.dumps(narrowed)}")
    shot(page, "02-narrowed")
    if page.evaluate(LOOK)["hint"] is not None:
        wrong("Type to search stays on the line once something is typed")
    if not narrowed or not any("Table" in one for one in narrowed):
        wrong(f"typing did not narrow to the table: {narrowed}")
    page.keyboard.press("Enter")
    page.wait_for_timeout(700)
    doc = page.evaluate("() => window.orden.state.doc.toString()")
    say(f"[after] {json.dumps(doc[-60:])}")
    shot(page, "03-inserted")
    if "/tab" in doc:
        wrong("the slash and what was typed after it are still in the note")
    if "|" not in doc:
        wrong(f"no table was written: {json.dumps(doc[-60:])}")
    page.evaluate("() => window.orden.focus()")
    caret_at_end(page)
    page.keyboard.type("/quo", delay=40)
    page.wait_for_timeout(500)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    shut = page.evaluate(ROWS)
    kept = page.evaluate("() => window.orden.state.doc.toString()")
    shot(page, "04-escaped")
    if shut:
        wrong("Escape left the menu open")
    if not kept.endswith("/quo"):
        wrong(f"Escape took the slash with it: {json.dumps(kept[-20:])}")
    page.keyboard.type("xyz", delay=30)
    page.wait_for_timeout(500)
    nothing = page.evaluate(ROWS)
    if nothing:
        wrong(f"a slash that names nothing still offered rows: {nothing}")
    caret_at_end(page)
    page.keyboard.type("and/or and 24/7", delay=20)
    page.wait_for_timeout(500)
    inside = page.evaluate(ROWS)
    shot(page, "05-a-slash-in-a-word")
    if inside:
        wrong(f"a slash in the middle of a word opened the menu: {inside}")
    page.context.close()
def dark(browser: Browser) -> None:
    page = fresh(browser, finger=False)
    page.emulate_media(color_scheme="dark")
    page.wait_for_timeout(400)
    caret_at_end(page)
    page.keyboard.type("/", delay=30)
    page.wait_for_timeout(600)
    shot(page, "20-dark-open")
    keys_down(page, 15)
    shot(page, "21-dark-keys")
    page.keyboard.type("ta", delay=40)
    page.wait_for_timeout(600)
    shot(page, "22-dark-search")
    page.context.close()
def finger(browser: Browser) -> None:
    page = fresh(browser, finger=True)
    caret_at_end(page)
    page.keyboard.type("/", delay=30)
    page.wait_for_timeout(700)
    rows = page.evaluate(ROWS)
    say(f"[phone] {len(rows)} rows")
    shot(page, "10-phone")
    if not rows:
        wrong("the slash menu does not open on a phone")
    box = page.evaluate(
        """() => {
          const menu = document.querySelector('.cm-tooltip-autocomplete')
          if (!menu) return null
          const rect = menu.getBoundingClientRect()
          return { left: rect.left, top: rect.top, width: rect.width }
        }"""
    )
    say(f"[phone] the menu sits at {json.dumps(box)}")
    if not box or box["left"] < 0 or box["width"] < 80:
        wrong(f"the menu is not where a thumb can reach it: {box}")
    page.context.close()
def main() -> int:
    with DRIVE.session() as browser:
        say("--- a pointer ---")
        drive(browser)
        say("--- dark ---")
        dark(browser)
        say("--- a finger ---")
        finger(browser)
    return DRIVE.verdict("a slash offers the blocks, and a slash in a word is a slash")
raise SystemExit(main())
