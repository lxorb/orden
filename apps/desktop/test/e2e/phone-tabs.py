from typing import Any
import kit
from harness import Drive
from touch_kit import shown, swallows, swipe

DRIVE = Drive(__file__)
check, wait_for, waited = DRIVE.check, DRIVE.wait_for, DRIVE.waited
UPRIGHT = {**kit.TABLET, "viewport": {"width": 820, "height": 1180}}
BAR, TREE, TASKS = "[data-phone-tabs]", "[data-panel=tree]", "[data-panel=tasks]"
GRID, CARD = "[data-tab-grid]", "[data-tab-grid] [data-tab-card]"
PANEL = "window.ordenApp.workspace.panel"
SIDES = """(() => {
  const { workspace } = window.ordenApp
  const card = document.querySelector('[data-scratchpad-card]')
  const pad = workspace.rightShows === 'scratchpad' && !!card && !card.closest('.shut')
  return pad && workspace.openOn('right') ? 'both' : pad ? 'scratchpad' : workspace.openOn('right')
})()"""
def tab(page: Any, name: str) -> None:
    page.locator(f"{BAR} [data-tab={name}]").tap()
    wait_for(page, f"{PANEL} === {name!r}", f"the {name} tab")
def back(page: Any, panel: str) -> None:
    page.locator("[data-phone-back]").first.tap()
    wait_for(page, f"{PANEL} === {panel!r}", f"Back showing {panel}")
@DRIVE.part(**kit.PHONE)
def tabs_take_you_to_notes_todos_and_search(page: Any) -> None:
    DRIVE.seed(page, "# Groceries\n\nmilk and eggs", "# Ideas\n\nA thought")
    back(page, "tree")
    page.locator(TREE).get_by_text("Groceries").first.tap()
    wait_for(page, f"{shown('Groceries')} && {PANEL} === null", "the note on its own")
    page.locator(BAR).wait_for(state="hidden")
    page.locator(".cm-content").tap()
    page.keyboard.press("Control+End")
    page.keyboard.type("\nbread")
    wait_for(page, "window.ordenApp.workspace.active?.doc?.trimEnd() === 'milk and eggs\\nbread'", "the line written")
    page.locator("[data-phone-more]").tap()
    page.locator("[role=menuitem]", has_text="Outline").tap()
    wait_for(page, f"{SIDES} === 'outline'", "the outline from the note's menu")
    page.evaluate("() => window.ordenApp.workspace.closeRight()")
    back(page, "tree")
    page.locator(BAR).wait_for(state="visible")
    tab(page, "tasks")
    for words in ("milk", "eggs"):
        page.locator(f"{TASKS} [data-todos-add]").fill(words)
        page.locator(f"{TASKS} [data-todos-add]").press("Enter")
        page.locator(f"{TASKS} [data-todo]", has_text=words).wait_for()
    page.locator(f"{TASKS} [data-todo]", has_text="milk").locator(".tick").tap()
    page.locator(f"{TASKS} [data-todo]", has_text="milk").wait_for(state="detached")
    check(not swallows(page, f"{BAR} [data-tab=search]"), "the notice of a done todo covers the tab bar")
    tab(page, "search")
    page.locator("[data-panel=search] input").first.fill("thought")
    page.locator("[data-panel=search] .hit").first.tap()
    wait_for(page, shown("Ideas"), "the note found")
    back(page, "search")
@DRIVE.part(**kit.PHONE)
def a_new_note_and_the_settings_come_back_to_the_list(page: Any) -> None:
    DRIVE.seed(page, "# Groceries\n\nmilk")
    DRIVE.phone_add(page).tap()
    wait_for(page, f"{PANEL} === null && window.ordenApp.workspace.active?.doc === ''", "a new note")
    page.locator(".cm-content:focus").wait_for()
    page.keyboard.type("Kestrel")
    wait_for(page, "window.ordenApp.workspace.active?.doc === 'Kestrel'", "the new note written")
    back(page, "tree")
    page.locator("[data-phone-you]").tap()
    page.locator("[data-pushed=you] [aria-label=Mode] button", has_text="Dark").wait_for()
    page.locator("[data-pushed=you] button.orden-row", has_text="Editor").tap()
    page.locator("[data-pushed=settings] [role=region][aria-label=Settings]").wait_for()
    page.locator("[data-pushed=settings] [data-phone-back]").tap()
    page.locator("[data-pushed=settings]").wait_for(state="detached")
    page.locator("[data-pushed=you] [data-phone-back]").first.tap()
    page.locator("[data-pushed=you]").wait_for(state="detached")
    page.locator(BAR).wait_for(state="visible")
def three_tabs(page: Any) -> None:
    DRIVE.seed(page, "# Groceries\n\nmilk", "# Ideas\n\nA thought", "# Trip\n\n## Bags\n\n**passport** for [[Ideas]]")
    for name in ("Groceries", "Ideas", "Trip"):
        page.evaluate(
            "(name) => { const { workspace } = window.ordenApp; return workspace.openEntry(workspace.notes.find((one) => one.name.startsWith(name)).path, { beside: true }) }",
            name,
        )
        wait_for(page, shown(name), name)
@DRIVE.part(**kit.PHONE)
def a_swipe_across_the_title_turns_to_the_next_tab(page: Any) -> None:
    three_tabs(page)
    swipe(page, "header h1.title", across=120)
    wait_for(page, shown("Ideas"), "a swipe to the right across the title showing the tab before")
    swipe(page, "header h1.title", across=-120)
    wait_for(page, shown("Trip"), "a swipe to the left showing the next tab")
def walks_the_grid(page: Any, phone: bool) -> None:
    def grid() -> None:
        if phone:
            page.locator("[data-phone-more]").tap()
            page.locator("[role=menuitem]").first.tap()
        else:
            page.locator("[data-tabs-button]").tap()
        page.locator(GRID).wait_for()
    three_tabs(page)
    held = page.evaluate("window.ordenApp.workspace.tabs.length")
    grid()
    check(page.locator(CARD).count() == held, f"the grid shows {page.locator(CARD).count()} of {held} tabs")
    said = page.locator(CARD).filter(has_text="passport").locator(".words").inner_text()
    check(said.split() == ["Bags", "passport", "for", "Ideas"], f"the card of a note reads {said!r}")
    swipe(page, f"{CARD}:has-text('A thought')", across=-220)
    wait_for(page, "!window.ordenApp.workspace.tabs.some((one) => one.shown === 'Ideas')", "a card swiped away closing its tab")
    page.locator(CARD).filter(has_text="A thought").wait_for(state="detached")
    DRIVE.settled(page)
    page.locator(CARD).filter(has_text="Groceries").locator(".page").tap()
    wait_for(page, shown("Groceries"), "the card tapped opening its tab")
    page.locator(GRID).wait_for(state="detached")
    grid()
    page.locator(f"{GRID} .bar .plus").tap()
    wait_for(page, "window.ordenApp.workspace.active?.doc === ''", "a new note from the grid")
    names = page.evaluate("window.ordenApp.workspace.tabs.map((one) => one.shown)")
    check({"Groceries", "Trip"} <= set(names), f"a new note from the grid left only {names}")
@DRIVE.part(**kit.PHONE)
def tabs_are_cards_on_a_phone(page: Any) -> None:
    walks_the_grid(page, True)
@DRIVE.part(**UPRIGHT)
def tabs_are_cards_on_a_tablet(page: Any) -> None:
    walks_the_grid(page, False)
def asks(page: Any) -> tuple[bool, bool]:
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    page.locator("aside[data-region=right] [role=tab]").first.wait_for()
    tab_there = page.locator("aside[data-region=right] [role=tab][aria-label=Ask]").count() > 0
    page.keyboard.press("Control+Shift+KeyP")
    page.locator(".palette input").fill("scratchpad")
    page.locator(".palette [role=option]").first.wait_for()
    page.locator(".palette input").fill("ask")
    DRIVE.settled(page)
    rows = page.locator(".palette [role=option]").all_inner_texts()
    return tab_there, any(one.split("\n")[0].strip() == "Ask" for one in rows)
@DRIVE.part(**kit.TABLET)
def a_tablet_offers_no_ai_panel(page: Any) -> None:
    check(asks(page) == (False, False), "a tablet offers the AI panel")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+Shift+KeyA")
    DRIVE.settled(page)
    check(page.locator("[data-panel=ask]").count() == 0, "its key draws the AI panel on a tablet")
@DRIVE.part(**kit.DESK)
def the_outline_and_the_scratchpad_take_turns(page: Any) -> None:
    check(asks(page) == (True, True), "a desktop lost the AI panel")
    page.keyboard.press("Escape")
    waited(page, f"{SIDES} === 'outline'", "the outline on the right side")
    page.locator("[data-tab=scratchpad]").last.click()
    waited(page, f"{SIDES} === 'scratchpad'", "the scratchpad in the outline's place")
    page.locator("[data-tab=outline]").last.click()
    waited(page, f"{SIDES} === 'outline'", "the outline back in the scratchpad's place")
    page.locator("[data-tab=scratchpad]").last.click()
    waited(page, f"{SIDES} === 'scratchpad'", "the scratchpad again")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    waited(page, f"{SIDES} === 'scratchpad'", "the scratchpad still there after a restart")
@DRIVE.part(**kit.PHONE)
def the_scratchpad_takes_the_drawers_place(page: Any) -> None:
    DRIVE.seed(page, "# Kestrel notes\n\n## Wind\n\nSteady.")
    DRIVE.open_note(page, "Kestrel")
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    waited(page, f"{SIDES} === 'outline'", "the outline")
    DRIVE.phone_scratchpad(page)
    waited(page, f"{SIDES} === 'scratchpad'", "the scratchpad alone")
raise SystemExit(DRIVE.play("a phone gets around by its tab bar, its tabs are cards, and one thing at a time stands on its right"))
