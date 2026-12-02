from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
PHONE_AGENT = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15"
    " (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
)
BAR_SEEN = """
() => {
  const bar = document.querySelector('[data-phone-tabs]')
  if (!bar) return false
  const box = bar.getBoundingClientRect()
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  return !!hit && bar.contains(hit)
}
"""
COVERED = """
() => {
  const bar = document.querySelector('[data-phone-tabs]').getBoundingClientRect()
  return [...document.querySelectorAll('[data-notices] > *')].some((one) => {
    const box = one.getBoundingClientRect()
    return box.height > 0 && box.bottom > bar.top
  })
}
"""
PRESSED = """(name) => {
  const one = document.querySelector(`[data-phone-tabs] [data-tab=${name}]`)
  return one.hasAttribute('data-opened') || getComputedStyle(one).backgroundColor !== 'rgba(0, 0, 0, 0)'
}"""
SWIPE = """(selector) => {
  const row = document.querySelector(selector)
  const box = row.getBoundingClientRect()
  const y = box.top + box.height / 2
  const finger = (type, x) => row.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', pointerId: 9, clientX: x, clientY: y }))
  finger('pointerdown', box.right - 20)
  for (const step of [0.2, 0.4, 0.6, 0.8]) finger('pointermove', box.right - 20 - box.width * step)
  finger('pointerup', box.right - 20 - box.width * 0.8)
}"""
def bar_seen(page: Page) -> bool:
    return bool(page.evaluate(BAR_SEEN))
def tab(page: Page, name: str) -> None:
    page.locator(f"[data-phone-tabs] [data-tab={name}]").tap()
    wait_for(page, f"window.ordenApp.workspace.panel === {name!r}", f"the {name} tab")
    page.wait_for_timeout(400)
    if page.evaluate(PRESSED, name):
        wrong(f"[phone] the {name} tab is still drawn pressed after the tap")
def laptop(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820})
    DRIVE.open(page)
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    page.wait_for_timeout(300)
    if page.locator("[data-phone-tabs]").count():
        wrong("[laptop] a phone's tab bar on a laptop")
    if not page.locator('[role="tablist"][aria-label="Panels"]').count():
        wrong("[laptop] the panel strip went")
    page.context.close()
def phone(browser: Browser, dark: bool) -> None:
    tag = "dark-" if dark else ""
    context = DRIVE.context(
        browser,
        viewport={"width": 390, "height": 844},
        user_agent=PHONE_AGENT,
        has_touch=True,
        is_mobile=True,
        color_scheme="dark" if dark else "light",
    )
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    DRIVE.seed(page, "# Groceries\n\nmilk and eggs")
    DRIVE.seed(page, "# Ideas\n\nA thought")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    page.wait_for_timeout(500)
    if page.locator('.panels:not(.right) [role="tablist"][aria-label="Panels"]').count():
        wrong("[phone] the desktop's panel strip is still drawn")
    tabs = page.locator("[data-phone-tabs] [data-tab]").evaluate_all("(all) => all.map((one) => one.dataset.tab)")
    say(f"[phone] tabs: {tabs}")
    if tabs[:2] != ["tree", "tasks"] or "search" not in tabs:
        wrong(f"[phone] the tab bar holds {tabs}")
    if not bar_seen(page):
        wrong("[phone] the tab bar is not seen over the notes")
    DRIVE.shot(page, f"{tag}notes")
    page.locator("[data-panel=tree]").get_by_text("Groceries").first.tap()
    wait_for(page, "window.ordenApp.workspace.active?.note?.name?.startsWith('Groceries')", "the note")
    wait_for(page, "window.ordenApp.workspace.panel === null", "the note on its own")
    page.wait_for_timeout(500)
    if bar_seen(page):
        wrong("[phone] the tab bar is over the note")
    if not page.locator("[data-phone-back]").is_visible():
        wrong("[phone] no back button in the note's bar")
    page.locator(".cm-content").tap()
    page.keyboard.press("Control+End")
    page.keyboard.type("\nbread")
    wait_for(page, "window.ordenApp.workspace.active?.doc?.includes('bread')", "the line written")
    DRIVE.shot(page, f"{tag}note")
    if page.locator("header .search").is_visible():
        wrong("[phone] the note's bar still has the search glyph, which is a tab now")
    page.locator("[data-phone-more]").tap()
    page.locator('[role="menuitem"]:has-text("Outline")').wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(300)
    DRIVE.shot(page, f"{tag}note-more")
    page.locator('[role="menuitem"]:has-text("Outline")').tap()
    wait_for(page, "window.ordenApp.workspace.openOn('right') === 'outline'", "the outline")
    page.wait_for_timeout(400)
    DRIVE.shot(page, f"{tag}note-outline")
    page.evaluate("() => window.ordenApp.workspace.closeRight()")
    page.wait_for_timeout(400)
    page.locator("[data-phone-back]").tap()
    wait_for(page, "window.ordenApp.workspace.panel === 'tree'", "back on the notes")
    page.wait_for_timeout(400)
    if not bar_seen(page):
        wrong("[phone] back did not bring the tab bar")
    tab(page, "tasks")
    wait_for(page, "document.querySelector('[data-panel=tasks] [data-todos-add]')", "the todos panel")
    page.locator("[data-panel=tasks] [data-todos-add]").fill("milk")
    page.keyboard.press("Enter")
    wait_for(page, "document.querySelector('[data-panel=tasks]')?.innerText.includes('milk')", "the todo listed")
    page.locator("[data-panel=tasks] [data-todo] .tick").first.tap()
    wait_for(page, "document.querySelector('[data-panel=tasks] [data-todo].done')", "a todo ticked off")
    wait_for(page, "!document.querySelector('[data-panel=tasks] [data-todo]')", "the done todo leaving the list")
    page.locator("[data-panel=tasks] [data-todos-show-done]").tap()
    wait_for(page, "document.querySelector('[data-panel=tasks] [data-todo].done')", "Show done bringing it back")
    page.locator("[data-panel=tasks] [data-todos-show-done]").tap()
    wait_for(page, "!document.querySelector('[data-panel=tasks] [data-todo]')", "Show done off again")
    page.locator("[data-panel=tasks] [data-todos-add]").fill("butter")
    page.keyboard.press("Enter")
    wait_for(page, "document.querySelector('[data-panel=tasks]')?.innerText.includes('butter')", "a todo to delete")
    page.locator("[data-panel=tasks] [data-todo] .body").first.tap()
    page.locator("[data-panel=tasks] [data-todo-editor] button", has_text="Delete todo").tap()
    wait_for(page, "!document.querySelector('[data-panel=tasks] [data-todo]')", "the todo deleted")
    page.locator("[data-panel=tasks] [data-todos-add]").fill("eggs")
    page.locator("[data-panel=tasks] [data-todos-add]").press("Enter")
    wait_for(page, "document.querySelector('[data-panel=tasks]')?.innerText.includes('eggs')", "the next todo listed")
    page.evaluate(SWIPE, "[data-panel=tasks] [data-todo]")
    wait_for(page, "!document.querySelector('[data-panel=tasks] [data-todo]')", "the todo swiped away")
    page.wait_for_timeout(300)
    if page.evaluate(COVERED):
        wrong("[phone] a notice covers the tab bar")
    DRIVE.shot(page, f"{tag}tasks")
    tab(page, "search")
    field = page.locator("[data-panel=search] input").first
    field.tap()
    field.fill("thought")
    wait_for(page, "document.querySelector('[data-panel=search] .hit')", "a hit")
    page.wait_for_timeout(300)
    DRIVE.shot(page, f"{tag}search")
    page.locator("[data-panel=search] .hit").first.tap()
    wait_for(page, "window.ordenApp.workspace.active?.note?.name?.startsWith('Ideas')", "the note found")
    page.locator("[data-phone-back]").tap()
    wait_for(page, "window.ordenApp.workspace.panel === 'search'", "back on the search")
    tab(page, "tree")
    if page.locator('[data-region="foot"]').count():
        wrong("[phone] the desktop's sidebar foot is still drawn")
    before = page.evaluate("window.ordenApp.workspace.active?.id")
    page.locator(".panels:not(.right) button[aria-label='New note']").tap()
    wait_for(
        page,
        f"window.ordenApp.workspace.panel === null && window.ordenApp.workspace.active?.id !== {before!r}"
        " && window.ordenApp.workspace.active?.doc === ''",
        "a new note",
    )
    page.wait_for_timeout(500)
    page.keyboard.type("Kestrel")
    wait_for(page, "window.ordenApp.workspace.active?.doc?.includes('Kestrel')", "the new note written")
    DRIVE.shot(page, f"{tag}new-note")
    page.locator("[data-phone-back]").tap()
    wait_for(page, "window.ordenApp.workspace.panel === 'tree'", "back on the notes")
    page.wait_for_timeout(300)
    page.locator("[data-phone-you]").tap()
    page.locator("[data-pushed=you] [data-phone-you-page]").wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(400)
    if page.locator('[role="menu"]').count():
        wrong("[phone] the avatar opened a menu, not the Settings page")
    if not page.locator("[data-pushed=you] [data-phone-scheme=dark]").count():
        wrong("[phone] the Settings page has no Mode")
    DRIVE.shot(page, f"{tag}you")
    page.locator("[data-pushed=you] button.orden-row", has_text="Editor").tap()
    wait_for(page, """document.querySelector('[data-pushed=settings] [role="region"][aria-label="Settings"]')""", "the Editor page")
    page.wait_for_timeout(400)
    if page.locator("[data-pushed=settings] header").count() != 1:
        wrong("[phone] a settings page has more than one header")
    if page.locator("main button.fab").count():
        wrong("[phone] the + button is over a settings page")
    DRIVE.shot(page, f"{tag}settings-editor")
    page.locator("[data-pushed=settings] [data-phone-back]").tap()
    wait_for(page, "!document.querySelector('[data-pushed=settings]')", "back on the Settings page")
    page.locator("[data-pushed=you] [data-phone-back]").first.tap()
    wait_for(page, "!document.querySelector('[data-pushed=you]')", "back on the notes")
    if not bar_seen(page):
        wrong("[phone] back from Settings did not bring the tab bar")
    context.close()
def drive(browser: Browser) -> None:
    laptop(browser)
    phone(browser, False)
    phone(browser, True)
raise SystemExit(
    DRIVE.run(drive, "a phone gets around by a tab bar, and a note pushed over it comes back by a back button")
)
