import json
from playwright.sync_api import Browser, Page
from settling import HIDE_CARET, quiet
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
WORDS = "The field was quiet that morning, and the wind came from the west over the hedges.\n\n"
LONG = (
    "# Field guide to the birds of the lower valley\n\n"
    + WORDS
    + "## Before you go\n\n"
    + WORDS * 3
    + "### What to bring on a long walk along the river when the weather turns\n\n"
    + WORDS * 3
    + "### Maps\n\n"
    + WORDS * 3
    + "## Birds of prey\n\n"
    + WORDS * 3
    + "### Kestrel\n\n"
    + WORDS * 3
    + "#### Where it hovers\n\n"
    + WORDS * 3
    + "#### How it calls[^call]\n\n"
    + WORDS * 3
    + "### Buzzard\n\n"
    + WORDS * 3
    + "## Water birds\n\n"
    + WORDS * 3
    + "### Grey heron\n\n"
    + WORDS * 3
    + "### Kingfisher, seen mostly at dawn between the old mill and the bridge\n\n"
    + WORDS * 3
    + "## Notes\n\n"
    + WORDS * 14
    + "[^call]: A sharp kee-kee-kee.\n"
)
SHORT = "# Groceries\n\n## Market\n\nApples.\n\n## Bakery\n\nBread.\n\n## Later\n\nTea.\n"
PLAIN = "Plain thoughts\n\nNo headings in here at all.\n"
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
ROWS = f"{SIDE} .row.heading"
SEEN = f"""() => [...document.querySelectorAll('{ROWS}')].map((one) => ({{
  text: one.querySelector('.orden-row-label').textContent,
  level: Number(one.getAttribute('aria-level')),
  open: one.getAttribute('aria-expanded'),
  on: one.classList.contains('is-on'),
}}))"""
LINE = "() => { const view = window.orden; return view.state.doc.lineAt(view.state.selection.main.head).text }"
def rows(page: Page) -> list[dict]:
    return page.evaluate(SEEN)  # type: ignore[no-any-return]
def texts(page: Page) -> list[str]:
    return [one["text"] for one in rows(page)]
def is_true(claim: bool, what: str) -> None:
    if not claim:
        wrong(what)
def outline(page: Page, starts: str) -> None:
    DRIVE.open_note(page, starts)
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    quiet(page)
def row(page: Page, text: str):  # noqa: ANN201
    return page.locator(ROWS, has_text=text).first
def checks(page: Page) -> None:
    outline(page, "Field guide")
    wait_for(page, f"document.querySelectorAll('{ROWS}').length >= 12", "the outline rows")
    levels = [one["level"] for one in rows(page)]
    say(f"[levels] {levels}")
    is_true(levels[:7] == [1, 2, 2, 1, 2, 3, 3], f"the rows nest as {levels}")
    row(page, "Birds of prey").locator(".twist").click()
    quiet(page)
    is_true("Kestrel" not in texts(page), "a folded heading hides what it holds")
    is_true(row(page, "Birds of prey").get_attribute("aria-expanded") == "false", "the folded row says so")
    kept = page.evaluate("() => localStorage.getItem('orden:outline-folds') || ''")
    is_true("Birds of prey" in kept, f"the fold is kept: {kept!r}")
    row(page, "Water birds").focus()
    page.keyboard.press("ArrowLeft")
    quiet(page)
    is_true("Grey heron" not in texts(page), "ArrowLeft folds the row")
    page.keyboard.press("ArrowRight")
    quiet(page)
    is_true("Grey heron" in texts(page), "ArrowRight unfolds it")
    page.keyboard.press("ArrowRight")
    quiet(page)
    focused = page.evaluate("() => document.activeElement?.textContent ?? ''")
    is_true("Grey heron" in focused, f"ArrowRight on an open row steps into it, not {focused!r}")
    page.keyboard.press("Enter")
    quiet(page)
    said = page.evaluate(LINE)
    is_true(said.startswith("### Grey heron"), f"Enter went to {said!r}")
    page.evaluate("() => { const view = window.orden; view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight }")
    quiet(page, 300)
    on = [one["text"] for one in rows(page) if one["on"]]
    is_true(on == ["Notes"], f"the place follows the scroll: {on}")
    page.evaluate("() => { const view = window.orden; view.scrollDOM.scrollTop = 0 }")
    quiet(page, 300)
    on = [one["text"] for one in rows(page) if one["on"]]
    is_true(on == [], f"above the first heading no row is the place: {on}")
    long = row(page, "Kingfisher")
    long.hover()
    title = long.get_attribute("title") or ""
    is_true(title.startswith("Kingfisher, seen mostly"), f"a cut heading shows its words on hover: {title!r}")
    page.locator(f"{SIDE} [data-tool=fold-all]").click()
    quiet(page)
    tops = [one["text"] for one in rows(page)]
    is_true(tops == ["Before you go", "Birds of prey", "Water birds", "Notes"], f"Collapse all leaves the top: {tops}")
    page.locator(f"{SIDE} [data-tool=fold-all]").click()
    quiet(page)
    is_true(len(rows(page)) >= 12, "Expand all opens them again")
    row(page, "Birds of prey").locator(".twist").click()
    quiet(page)
    outline(page, "Groceries")
    outline(page, "Field guide")
    is_true("Kestrel" not in texts(page), "the fold is kept when the note comes back")
    row(page, "Birds of prey").locator(".twist").click()
    quiet(page)
    is_true("Kestrel" in texts(page), "and it unfolds again")
def shots(page: Page, scheme: str, width: str) -> None:
    outline(page, "Field guide")
    wait_for(page, f"document.querySelectorAll('{ROWS}').length >= 12", "the outline rows")
    row(page, "Water birds").locator(".twist").click()
    page.evaluate(
        """() => {
          const view = window.orden
          const at = view.state.doc.toString().indexOf('#### Where it hovers')
          view.dispatch({ selection: { anchor: at } })
          view.scrollDOM.scrollTop = view.lineBlockAt(at).top - 40
        }"""
    )
    quiet(page, 300)
    row(page, "What to bring").hover()
    quiet(page)
    name = page.evaluate(TAB_NAME)
    say(f"[tab] {width}: {name}")
    if name.startswith("cut"):
        wrong(f"the Outline tab's name is cut: {name}")
    shot(page, f"long-{width}-{scheme}")
    page.mouse.move(5, 400)
    page.locator(f"{SIDE} [data-tool=fold-all]").click()
    quiet(page)
    shot(page, f"collapsed-{width}-{scheme}")
    page.locator(f"{SIDE} [data-tool=fold-all]").click()
    row(page, "Water birds").locator(".twist").click()
    quiet(page)
    outline(page, "Groceries")
    page.locator(".cm-line", has_text="Bakery").click()
    quiet(page)
    shot(page, f"short-{width}-{scheme}")
    outline(page, "Plain thoughts")
    quiet(page)
    is_true(
        page.locator(f"{SIDE} [role=tab][aria-label=Outline]").count() == 1,
        "a note with no headings keeps the Outline tab",
    )
    is_true(page.locator(f"{SIDE} .none", has_text="No headings").count() == 1, "and says it has none")
    shot(page, f"empty-{width}-{scheme}")
def run(browser: Browser, scheme: str, width: str, check: bool) -> None:
    context = DRIVE.context(browser, viewport={"width": 1240, "height": 820}, color_scheme=scheme)
    context.add_init_script(HIDE_CARET)
    pixels = 360 if width == "wide" else 200
    context.add_init_script(f"try {{ localStorage.setItem('orden:sidebar-width-right', {json.dumps(pixels)}) }} catch {{}}")
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    wait_for(page, "window.ordenApp.workspace.active", "the app to open its own note")
    say(f"the space holds {DRIVE.seed(page, LONG, SHORT, PLAIN)}")
    if check:
        checks(page)
    shots(page, scheme, width)
    context.close()
def drive(browser: Browser) -> None:
    run(browser, "light", "wide", True)
    for scheme, width in (("dark", "wide"), ("light", "narrow"), ("dark", "narrow")):
        run(browser, scheme, width, False)
def main() -> int:
    return DRIVE.run(drive, "the outline folds, follows the place and is walked with the keys")
raise SystemExit(main())
