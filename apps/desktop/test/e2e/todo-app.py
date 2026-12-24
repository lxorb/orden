import json
import os
from typing import Any

os.environ["ORDEN_APP"] = "todo"
os.environ["TAURI_ENV_PLATFORM"] = "android"
import harness  # noqa: E402
from apps_kit import Server, back, fits  # noqa: E402

FOLDER = harness.APP / "dist-todo"
harness.build(FOLDER)
DRIVE = harness.Drive(__file__, folder=FOLDER)
check, wait_for, waited = DRIVE.check, DRIVE.wait_for, DRIVE.waited
PAGE, SORTING, QUICK = "[data-todo-page]", "[data-todo-sorting-page]", "[data-todos-quick-sheet]"
OPENED = "window.ordenOpened = []; window.open = (url) => { window.ordenOpened.push(String(url)); return null }"
SHARED = {"action": "android.intent.action.SEND", "subject": "Huts in the Alps", "items": [{"text": "https://huts.example/list"}]}
BRIDGE = """
(() => {
  const held = { shared: SHARED, word: 'the frame', done: 0 }
  window.__android = held
  window.__ORDEN_SYSTEM__ = {
    insets: () => '{"top":24,"right":0,"bottom":24,"left":0}',
    askForTheFrame: () => window.__ordenFrame?.(held.word),
    bars: () => undefined,
    handed: () => '{}',
    shared: (said) => (said === held.word ? held.shared : ''),
    sharedBytes: () => '',
    sharedDone: () => { Object.assign(held, { shared: '', done: held.done + 1 }) },
  }
})()
"""
def row(page: Any, title: str) -> Any:
    return page.locator("[data-todo]", has=page.locator(".title", has_text=title)).first
def add(page: Any, words: str) -> None:
    page.locator("[data-phone-add]").tap()
    page.locator("[data-todos-add]:focus").wait_for()
    page.keyboard.type(words)
    page.keyboard.press("Enter")
    page.locator(QUICK).wait_for(state="detached")
def view(page: Any, which: str) -> None:
    page.locator(f"[data-todos-view={which}]").tap()
    page.locator(f"[data-todos-phone={which}]").wait_for()
def held(title: str, gone: bool = False) -> Any:
    return lambda rows: any(one["fields"].get("title") == title and bool(one["fields"].get("gone")) == gone for one in rows)
@DRIVE.part(bare=True)
def todos_are_added_ticked_opened_and_deleted(browser: Any) -> None:
    server = Server(DRIVE, "todo")
    page = server.page(browser, OPENED)
    more = page.evaluate("() => ['workspace', 'terminals', 'chats', 'search', 'time'].filter((one) => one in window.ordenApp)")
    check(not more, f"the Orden Todo build carries {more}")
    page.locator("[data-todos-empty]").wait_for()
    fits(DRIVE, page, "the empty list")
    add(page, "Buy milk")
    add(page, "Call the dentist tomorrow")
    row(page, "Buy milk").wait_for()
    check(row(page, "Call the dentist").count() == 0, "Today shows a todo that starts tomorrow")
    fits(DRIVE, page, "the list")
    view(page, "upcoming")
    row(page, "Call the dentist").wait_for()
    page.go_back()
    page.locator("[data-todos-phone=today]").wait_for()
    row(page, "Buy milk").locator("input[aria-label=Done]").tap()
    row(page, "Buy milk").wait_for(state="detached")
    page.locator("[data-own-undo] button").tap()
    row(page, "Buy milk").locator(".body").tap()
    page.locator(f"{PAGE} [data-todo-editor]").wait_for()
    fits(DRIVE, page, "the page of a todo")
    page.locator(f"{PAGE} .date", has=page.locator("input[aria-label=Deadline]")).locator("[aria-label='Choose a date']").tap()
    page.locator("[role=dialog][aria-label=Deadline] button.clock").tap()
    page.locator("[data-clock-sheet] [aria-label=Hour] [role=option]").nth(13).evaluate("(one) => one.click()")
    page.locator("[data-clock-done]").tap()
    waited(page, f"document.querySelector('{PAGE} input[aria-label=Deadline]').value.includes(':00')", "the time picked on the wheels")
    back(DRIVE, page, "[role=dialog][aria-label=Deadline]")
    check(page.locator(PAGE).count() == 1, "Back from the calendar closed the page of the todo too")
    back(DRIVE, page, PAGE)
    page.evaluate(
        "() => window.ordenApp.todos().then((all) => all.update(all.todos.find((one) => one.title === 'Buy milk').id, { description: 'See [[Shopping list]]' }))"
    )
    row(page, "Buy milk").locator("button.note").tap()
    waited(page, "window.ordenOpened[0] === 'orden://open?path=Shopping%20list'", "a linked note opening in Orden Notes")
    row(page, "Buy milk").locator(".body").tap()
    page.locator(f"{PAGE} [data-phone-more]").tap()
    page.locator("[role=menuitem]", has_text="Delete").tap()
    row(page, "Buy milk").wait_for(state="detached")
    server.reached(page, held("Buy milk", gone=True), "a deleted todo")
@DRIVE.part(bare=True)
def what_is_written_offline_reaches_another_phone(browser: Any) -> None:
    server = Server(DRIVE, "todo")
    page = server.page(browser)
    server.down = True
    add(page, "Written with no network")
    row(page, "Written with no network").wait_for()
    server.down = False
    page.evaluate("() => window.dispatchEvent(new Event('online'))")
    server.reached(page, held("Written with no network"), "a todo written offline")
    other = server.page(browser, viewport={"width": 360, "height": 800})
    row(other, "Written with no network").wait_for()
    check(row(other, "Buy milk").count() == 0, "a deleted todo came back on another phone")
@DRIVE.part(bare=True)
def back_closes_one_layer_at_a_time(browser: Any) -> None:
    server = Server(DRIVE, "todo")
    page = server.page(browser)
    add(page, "Sort the photos tomorrow")
    page.locator("[data-todos-sorting]").tap()
    page.locator("[data-todo-sort=priority]").tap()
    page.locator("[data-todo-sort=priority][aria-checked=true]").wait_for()
    page.locator(f"{SORTING} [aria-label='Choose a date']").tap()
    page.locator(f"[role=dialog][aria-label='Travel in time'] [data-day='{harness.day(1)}']").tap()
    page.locator("[role=dialog]").wait_for(state="detached")
    fits(DRIVE, page, "the sort page")
    back(DRIVE, page, SORTING)
    row(page, "Sort the photos").wait_for()
    page.locator("[data-todos-back-to-today]").tap()
    row(page, "Sort the photos").wait_for(state="detached")
    page.locator("[data-tab=board]").tap()
    page.locator("[data-todo-app=board]").wait_for()
    back(DRIVE, page, "[data-todo-app=board]")
    page.locator("[data-phone-you]").tap()
    page.locator("[data-todo-settings]").wait_for()
    fits(DRIVE, page, "Settings")
    page.locator("[data-todo-settings] .orden-row", has_text="First day of the week").tap()
    page.locator("[role=menuitemcheckbox], [role=menuitemradio], [role=menuitem]").filter(has_text="Sunday").first.tap()
    page.locator("[data-todo-settings] .orden-row", has_text="First day of the week").filter(has_text="Sunday").wait_for()
    back(DRIVE, page, "[data-todo-settings]")
@DRIVE.part(bare=True)
def a_share_becomes_a_todo_with_a_label(browser: Any) -> None:
    server = Server(DRIVE, "todo")
    page = server.page(browser)
    add(page, "Pack the tent #travel")
    server.reached(page, held("Pack the tent"), "a todo with a label")
    look = server.page(browser, BRIDGE.replace("SHARED", json.dumps(json.dumps(SHARED))))
    look.locator("[data-share-place]", has_text="travel").tap()
    check(not look.evaluate("document.activeElement.matches('input')"), "the share sheet raises the keyboard on its own")
    fits(DRIVE, look, "the share sheet")
    look.locator("[data-share-save]").tap()
    look.locator("[data-share-told] button").tap()
    look.locator(f"{PAGE} [data-todo-editor]", has_text="travel").wait_for()
    check("Huts in the Alps" in look.locator(f"{PAGE} [aria-label=Title]").input_value(), "Open on the toast shows another todo")
    check(look.evaluate("window.__android.done") == 1, "the phone was not told that the share may go")
@DRIVE.part(bare=True)
def a_tablet_shows_the_todo_beside_the_list(browser: Any) -> None:
    server = Server(DRIVE, "todo")
    for wide, tall in ((800, 1280), (1280, 800), (844, 390)):
        page = server.page(browser, viewport={"width": wide, "height": tall})
        title = f"Book the train {wide}"
        add(page, title)
        row(page, title).locator(".body").tap()
        page.locator("[data-todos-side] [data-todo-editor]").wait_for()
        check(row(page, title).is_visible(), f"at {wide}x{tall} the todo opened hides the list")
        fits(DRIVE, page, f"a screen of {wide}x{tall}")
        for told in harness.dates_fit(page, "[data-todos-side] .fields"):
            DRIVE.wrong(f"at {wide}x{tall}: {told}")
raise SystemExit(DRIVE.play("Orden Todo adds, ticks, opens, shares and deletes todos on a phone and a tablet, with and without a network"))
