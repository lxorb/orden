from playwright.sync_api import Page
from harness import Drive, choose_kind
from kit import DESK, PHONE
from tabs_kit import WS, shut_all, tree

DRIVE = Drive(__file__)
WHEEL = "[data-new-here]"
ADDRESS = "document.activeElement?.getAttribute('aria-label') === 'Address'"
KINDS = f"[...document.querySelectorAll('{WHEEL} [data-kind]')].map((one) => one.dataset.kind)"
KEPT_OPENS = "window.left = []; window.open = (url) => { window.left.push(String(url)); return null }"
SHORTCUT = "[InternetShortcut]\nURL={}\n"
def front_kind(page: Page, kind: str, what: str) -> None:
    DRIVE.wait_for(page, f"{WS}.active?.kind === '{kind}' && !{WS}.isNewTab({WS}.active)", what)
def new_tab(page: Page) -> None:
    page.keyboard.press("Control+t")
    DRIVE.wait_for(page, f"{WS}.isNewTab({WS}.active) && ({KINDS}).length", "a new tab with its kinds")
    DRIVE.wait_for(page, ADDRESS, "the new tab's address to have the keyboard")
def files(page: Page) -> list[str]:
    return list(page.evaluate(f"() => {WS}.files.map((one) => one.path)"))
@DRIVE.part(**DESK)
def every_kind_in_place(page: Page) -> None:
    tree(page)
    before = files(page)
    page.keyboard.press("Control+t")
    DRIVE.wait_for(page, ADDRESS, "the new tab's address to have the keyboard")
    for kind in ("canvas", "pages", "web", "note"):
        if kind != "canvas":
            page.locator("[data-strip] button.new").first.click()
            DRIVE.wait_for(page, f"{WS}.isNewTab({WS}.active)", "a new tab from the plus")
        tabs = page.locator("[data-strip] .pick").count()
        choose_kind(page, kind)
        front_kind(page, kind, f"a {kind} chosen on the new tab")
        DRIVE.waited(
            page, f"document.querySelectorAll('[data-strip] .pick').length === {tabs}", f"the {kind} in the new tab's place", 5
        )
    DRIVE.check(files(page) == before, f"tabs nobody saved were written into the space: {files(page)}")
@DRIVE.part(viewport={"width": 820, "height": 520})
def by_keyboard_in_an_empty_pane(page: Page) -> None:
    shut_all(page)
    DRIVE.wait_for(page, f"document.activeElement?.matches('{WHEEL}')", "the wheel to take the keyboard")
    page.keyboard.press("ArrowUp")
    for _ in range(3):
        page.keyboard.press("ArrowRight")
    DRIVE.wait_for(
        page, f"document.querySelector('{WHEEL} .option.picked')?.dataset.kind === 'pages'", "the notebook picked"
    )
    page.keyboard.press("Enter")
    front_kind(page, "pages", "a notebook from Enter")
    shut_all(page)
    DRIVE.wait_for(page, f"document.activeElement?.matches('{WHEEL}')", "the wheel again")
    page.keyboard.press("c")
    front_kind(page, "canvas", "a canvas from its letter")
@DRIVE.part(**DESK)
def nothing_is_a_file_until_saved(page: Page) -> None:
    tree(page)
    new_tab(page)
    choose_kind(page, "canvas")
    front_kind(page, "canvas", "a canvas")
    before = files(page)
    field = page.locator('[role="dialog"] input').first
    page.keyboard.press("Control+s")
    field.wait_for()
    page.keyboard.press("Escape")
    field.wait_for(state="detached")
    DRIVE.check(files(page) == before, "Ctrl+S wrote a file before anybody said where")
    new_tab(page)
    choose_kind(page, "note")
    front_kind(page, "note", "a note")
    page.locator(".cm-content:visible").first.click()
    page.keyboard.type("Plan for Monday")
    page.locator("[data-strip] .tab.active .orden-unsaved").wait_for()
    DRIVE.check(files(page) == before, "typing in a new note made a file nobody asked for")
    page.keyboard.press("Control+s")
    field.wait_for()
    page.keyboard.press("Enter")
    page.locator("aside .row[data-path$='/Plan for Monday.md']").wait_for()
    page.locator("[data-strip] .tab.active .orden-unsaved").wait_for(state="detached")
    new_tab(page)
    choose_kind(page, "web")
    front_kind(page, "web", "a web page")
    page.keyboard.press("Control+s")
    field.wait_for()
    page.keyboard.press("Enter")
    page.locator("aside .row[data-path$='.url']").wait_for()
@DRIVE.part(bare=True)
def the_address_finds_web_pages(browser) -> None:
    page = DRIVE.page(browser, **DESK)
    page.add_init_script(KEPT_OPENS)
    DRIVE.open(page)
    page.evaluate(
        "async (files) => { const root = window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '');"
        " const tasks = await window.ordenApp.tasks();"
        " for (const [name, text] of files) await tasks.writeFile(`${root}/${name}`, text);"
        " await window.ordenApp.workspace.loadTree() }",
        [["Svelte docs.url", SHORTCUT.format("https://svelte.dev/docs/kit")], ["Moodle.url", SHORTCUT.format(
            "https://moodle-app2.let.ethz.ch/my/"
        )]],
    )
    page.reload()
    DRIVE.ready(page)
    new_tab(page)
    first = page.locator('[role="option"]').first
    for typed, wanted in (("svel", "Svelte docs"), ("ethz modle", "Moodle")):
        page.keyboard.press("Control+a")
        page.keyboard.type(typed)
        first.filter(has_text=wanted).wait_for()
        DRIVE.check("Saved" in first.inner_text(), f"{wanted} is not marked as a saved page: {first.inner_text()!r}")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    DRIVE.wait_for(
        page, "window.left.some((one) => one.startsWith('https://moodle-app2.let.ethz.ch/'))", "the saved page to open"
    )
def offered(page: Page) -> list[str]:
    page.evaluate("() => window.ordenApp.workspace.newTab()")
    DRIVE.wait_for(page, f"({KINDS}).length", "the kinds of a new tab")
    kinds = page.evaluate(f"() => {KINDS}")
    page.evaluate("() => window.ordenApp.workspace.closeActive()")
    return kinds
def switched(page: Page, *names: str) -> None:
    page.evaluate("() => window.ordenApp.settings.show('kinds')")
    for name in names:
        page.get_by_role("switch", name=name, exact=True).hover()
        page.get_by_role("switch", name=name, exact=True).click(force=True)
def a_kind_switched_off(page: Page) -> None:
    DRIVE.check("canvas" in offered(page), "a new tab offers no canvas to begin with")
    switched(page, "Canvas")
    DRIVE.wait_for(
        page, "document.querySelector('[role=switch][aria-label=\"Canvas\"]').ariaChecked === 'false'", "the canvas off"
    )
    kinds = offered(page)
    DRIVE.check("canvas" not in kinds and "note" in kinds, f"with the canvas off a new tab offers {kinds}")
    page.evaluate("() => window.ordenApp.settings.show('kinds')")
    page.get_by_role("switch", name="Note", exact=True).wait_for()
    on = [one.get_attribute("aria-label") or "" for one in page.locator('[role=switch][aria-checked="true"]').all()]
    switched(page, *(one for one in on if one != "Note"), "Note")
    kinds = offered(page)
    DRIVE.check(kinds == ["note"], f"the last kind left is not held on: a new tab offers {kinds}")
@DRIVE.part(**DESK)
def a_kind_switched_off_is_offered_nowhere(page: Page) -> None:
    a_kind_switched_off(page)
@DRIVE.part(**PHONE)
def on_a_phone(page: Page) -> None:
    a_kind_switched_off(page)
raise SystemExit(DRIVE.play("a new tab offers every kind, and nothing is a file until it is saved"))
