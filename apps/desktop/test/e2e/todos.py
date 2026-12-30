from datetime import datetime, timezone
from typing import Any
import harness
import kit
from harness import Drive, day
from touch_kit import swipe

DRIVE = Drive(__file__)
check, wait_for, waited = DRIVE.check, DRIVE.wait_for, DRIVE.waited
PANEL, BOARD, SHEET = "[data-todos-panel]", "[data-todos-board]", "[data-todo-editor]"
QUICK = ".sheet .quick"
NOON = datetime(2026, 12, 7, 12, 58, 30, tzinfo=timezone.utc)
MORNING = datetime(2026, 12, 4, 8, 57, tzinfo=timezone.utc)
HEARD = """() => {
  window.__rung = []
  window.Notification = class {
    static permission = 'granted'
    static requestPermission() { return Promise.resolve('granted') }
    constructor(title) { window.__rung.push(title) }
    close() {}
  }
}"""
def titles(scope: str) -> str:
    return f"[...document.querySelectorAll(\"{scope} [data-todo] .title\")].map((one) => one.textContent.trim())"
def listed(page: Any, scope: str, *wanted: str) -> None:
    try:
        wait_for(page, f"JSON.stringify({titles(scope)}) === JSON.stringify({list(wanted)})", "the todos", 10)
    except SystemExit:
        DRIVE.wrong(f"{scope} lists {page.evaluate(titles(scope))}, not {list(wanted)}")
def row(page: Any, scope: str, title: str) -> Any:
    return page.locator(f"{scope} [data-todo]", has=page.locator(".title", has_text=title)).first
def add(page: Any, *words: str, scope: str = PANEL) -> None:
    for one in words:
        page.locator(f"{scope} [data-todos-add]").fill(one)
        page.locator(f"{scope} [data-todos-add]").press("Enter")
        wait_for(page, f"document.querySelector('{scope} [data-todos-add]').value === ''", f"{one} added")
def panel(page: Any, *words: str) -> None:
    page.evaluate("() => window.ordenApp.workspace.showPanel('tasks')")
    page.locator(f"{PANEL} [data-todos-add]").wait_for()
    add(page, *words)
def choose(page: Any, opener: str, option: str) -> None:
    page.locator(opener).click()
    page.locator("[role=listbox] [role=option]", has_text=option).first.click()
def drag(page: Any, moving: Any, onto: Any, low: float = 0.8) -> None:
    moving.scroll_into_view_if_needed()
    start, end = moving.bounding_box(), onto.bounding_box()
    page.mouse.move(start["x"] + 30, start["y"] + start["height"] / 2)
    page.mouse.down()
    page.mouse.move(start["x"] + 34, start["y"] + start["height"] / 2 + 6, steps=3)
    page.mouse.move(end["x"] + min(40, end["width"] / 2), end["y"] + end["height"] * low, steps=12)
    DRIVE.settled(page)
    page.mouse.up()
def column(key: str) -> str:
    return f"{BOARD} [data-todos-column][data-key='{key}']"
@DRIVE.part(**kit.DESK)
def quick_add_reads_the_words(page: Any) -> None:
    page.keyboard.press("Control+Shift+KeyP")
    page.locator(".palette input").fill("add task")
    page.locator(".palette [role=option]", has_text="Add task").first.wait_for()
    page.keyboard.press("Enter")
    field = page.locator(f"{QUICK} input.field")
    field.fill("Call mum tomorrow #family p1")
    chips = page.locator(f"{QUICK} [data-chip]")
    chips.nth(2).wait_for()
    check(chips.all_inner_texts() == ["tomorrow", "#family", "p1"], f"the words light up as {chips.all_inner_texts()}")
    chips.first.click(force=True)
    waited(page, f"document.querySelectorAll('{QUICK} [data-chip]').length === 2", "a pressed chip being plain words again")
    field.press("Enter")
    wait_for(page, f"document.querySelector('{QUICK} input.field').value === ''", "the first todo added")
    page.keyboard.type("Water the plants #fa")
    page.locator(f"{QUICK} .offers [role=option]", has_text="family").wait_for()
    page.keyboard.press("Tab")
    waited(page, f"document.querySelector('{QUICK} input.field').value === 'Water the plants #family '", "Tab taking the label offered")
    page.keyboard.press("Enter")
    page.locator(f"{QUICK} .control").first.click()
    page.locator(".picker").wait_for()
    for key in ("Escape", "Enter", "ArrowDown"):
        page.keyboard.press(key)
    waited(page, "document.activeElement.matches('.picker')", "the days, shut and opened again at once, to have the keyboard")
    page.locator(".picker [role=menuitemradio]", has_text="Pick a date").click()
    page.locator("[role=dialog][aria-label='Choose a date']").wait_for()
    page.keyboard.press("Escape")
    waited(page, f"document.activeElement.matches('{QUICK} input.field')", "Escape in the calendar to give the keyboard back")
    page.locator(f"{QUICK} .control").first.click()
    page.locator(".picker [role=menuitemradio], .picker [role=menuitem]", has_text="Set a time").click()
    time = "[role=dialog][aria-label='Choose a time']"
    page.locator(time).wait_for()
    for _ in range(3):
        page.keyboard.press("Tab")
        check(page.evaluate("(time) => !!document.activeElement.closest(time)", time), "Tab left the time while it was open")
    page.keyboard.press("Escape")
    waited(page, f"document.activeElement.matches('{QUICK} input.field')", "Escape in the time to give the keyboard back")
    page.keyboard.press("Escape")
    page.locator(QUICK).wait_for(state="detached")
    page.evaluate("() => window.ordenApp.tasks().then(({ openTodos }) => openTodos())")
    row(page, column("family"), "Water the plants").wait_for()
    row(page, column("family"), "Call mum tomorrow").wait_for()
@DRIVE.part(**kit.DESK)
def the_panel_lists_filters_and_takes_back(page: Any) -> None:
    panel(page, "Call the bank #admin", "Read a book", "Plant the tulips", "Pay the rent")
    row(page, PANEL, "Plant the tulips").locator(".body").click()
    start = page.locator(f"{PANEL} {SHEET} input[aria-label='Start date']")
    start.fill(day(30))
    start.press("Enter")
    listed(page, PANEL, "Call the bank", "Read a book", "Pay the rent")
    row(page, PANEL, "Read a book").locator(".body").click()
    subtask = page.locator(f"{PANEL} {SHEET} input[aria-label='Add subtask']")
    subtask.fill("Chapter one")
    subtask.press("Enter")
    page.locator(f"{PANEL} {SHEET} li.subtask input").click()
    page.locator(f"{PANEL} {SHEET} li.subtask.done", has_text="Chapter one").wait_for()
    page.locator(f"{PANEL} {SHEET} [aria-label=Close]").click()
    row(page, PANEL, "Read a book").locator(".tick").click()
    listed(page, PANEL, "Call the bank", "Pay the rent")
    page.locator("[data-notices] button", has_text="Undo").click()
    listed(page, PANEL, "Call the bank", "Read a book", "Pay the rent")
    row(page, PANEL, "Read a book").locator(".body").click(modifiers=["Control"])
    row(page, PANEL, "Pay the rent").locator(".body").click(modifiers=["Control"])
    page.keyboard.press("Delete")
    page.locator("[role=dialog] button[type=submit]", has_text="Delete").click()
    listed(page, PANEL, "Call the bank")
    page.locator("[data-notices] button", has_text="Undo").click()
    listed(page, PANEL, "Call the bank", "Read a book", "Pay the rent")
    choose(page, f"{PANEL} [data-todos-label]", "admin")
    listed(page, PANEL, "Call the bank")
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    page.locator(PANEL).wait_for(state="hidden")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tasks')")
    listed(page, PANEL, "Call the bank")
@DRIVE.part(**kit.DESK)
def a_todo_is_carried_like_a_file(page: Any) -> None:
    DRIVE.seed(page, "# Groceries\n\nmilk\n")
    page.evaluate("() => { const ws = window.ordenApp.workspace; ws.movePanel('tasks', 'right'); if (ws.panel !== 'tree') ws.showPanel('tree') }")
    panel(page, "Call the bank by tomorrow", "Water the plants {in 2 days}", "Read a book {in 3 days}")
    before = ("Call the bank", "Water the plants", "Read a book")
    listed(page, PANEL, *before)
    ask = page.locator("[role=dialog].sheet", has_text="Switch to manual order?")
    drag(page, row(page, PANEL, before[0]), row(page, PANEL, before[2]))
    ask.wait_for()
    page.keyboard.press("Escape")
    ask.wait_for(state="detached")
    listed(page, PANEL, *before)
    drag(page, row(page, PANEL, before[0]), row(page, PANEL, before[2]))
    ask.locator("button", has_text="Switch").last.click()
    listed(page, PANEL, "Water the plants", "Read a book", "Call the bank")
    drag(page, page.locator("aside:not(.right) .row", has_text="Groceries").first, row(page, PANEL, "Water the plants"), 0.5)
    row(page, PANEL, "Water the plants").locator(".act.note").wait_for()
    DRIVE.open_note(page, "Groceries")
    drag(page, row(page, PANEL, "Read a book"), page.locator(".cm-content .cm-line").last, 0.5)
    waited(page, "/Read a book/.test(window.ordenApp.workspace.active?.doc)", "a todo let go in a note leaving its words")
@DRIVE.part(**kit.DESK)
def the_board_sorts_todos_into_columns(page: Any) -> None:
    panel(page, "Call the bank #admin", "Water the #home plants", "Read a #home book", "Fix the #home bike in 3 days")
    page.locator(f"{PANEL} [data-todos-open]").click()
    names = f"[...document.querySelectorAll('{BOARD} [data-todos-column] h2 .name')].map((one) => one.textContent.trim()).join()"
    waited(page, f"{names} === 'admin,home,No label'", "a column for each label")
    drag(page, row(page, BOARD, "Call the bank"), row(page, column("home"), "Read a book"))
    row(page, column("home"), "Call the bank").wait_for()
    page.locator(f"{column('home')} h2").hover()
    page.locator(f"{column('home')} [data-todos-column-add]").click()
    page.locator(f"{BOARD} [data-todos-column-field]").fill("Buy soil")
    page.locator(f"{BOARD} [data-todos-column-field]").press("Enter")
    row(page, column("home"), "Buy soil").wait_for()
    page.keyboard.press("Escape")
    choose(page, f"{BOARD} [data-todos-group]", "Priority")
    high = page.locator(f"{column('3')} ul")
    high.wait_for()
    drag(page, row(page, BOARD, "Read a book"), high, 0.2)
    row(page, column("3"), "Read a book").wait_for()
    check("Fix the bike" not in page.evaluate(titles(BOARD)), "a todo that starts later is on the board today")
    page.locator(f"{BOARD} [data-todos-travel] [aria-haspopup=dialog]").click()
    page.locator(f"[role=dialog][aria-label='Travel in time'] [data-day='{day(3)}']").click()
    row(page, BOARD, "Fix the bike").wait_for()
    page.locator(f"{BOARD} [data-todos-back-to-today]").click()
    row(page, BOARD, "Fix the bike").wait_for(state="detached")
@DRIVE.part(**kit.DESK, locale="en-US", timezone_id="UTC")
def a_todo_starts_and_is_due_at_a_time(page: Any) -> None:
    page.clock.install(time=NOON)
    panel(page, "Send the slides")
    row(page, PANEL, "Send the slides").locator(".body").click()
    def box(name: str) -> Any:
        return page.locator(f"{SHEET} .date", has=page.locator(f"input[aria-label='{name}']"))
    box("Deadline").locator("[aria-label='Choose a date']").click()
    picker = page.locator("[role=dialog][aria-label=Deadline]")
    picker.locator("[data-day='2026-12-07']").click()
    picker.locator("input[aria-label=Time]").fill("13:00")
    picker.get_by_role("button", name="Done", exact=True).click()
    due = f"document.querySelector('{PANEL} [data-todo] .deadline')?.textContent.replace(/\\s+/g, ' ').trim()"
    waited(page, f"{due} === 'Today 1:00 PM'", "a deadline picked for today at 13:00 on its row")
    start = box("Start date").locator("input[aria-label='Start date']")
    start.fill("2026-12-01")
    start.press("Enter")
    box("Start date").locator("[role=alert]", has_text="Choose today or later").wait_for()
    page.locator(f"{SHEET} [aria-label=Close]").click()
    add(page, "Join the call today at 12:59")
    listed(page, PANEL, "Send the slides")
    page.clock.run_for(60_000)
    waited(page, f"{titles(PANEL)}.includes('Join the call')", "a todo coming into the list at its start time")
    late = f"document.querySelectorAll('{PANEL} .deadline.late').length"
    check(page.evaluate(late) == 0, "a deadline is overdue before its time")
    page.clock.run_for(120_000)
    waited(page, f"{late} === 1", "a deadline overdue once its time is past")
@DRIVE.part(**kit.DESK, timezone_id="UTC")
def a_reminder_rings_once_at_its_time(page: Any) -> None:
    page.evaluate(HEARD)
    page.clock.install(time=MORNING)
    page.clock.resume()
    def at(when: datetime, rung: list[str], what: str) -> None:
        page.clock.fast_forward(int(when.timestamp() * 1000) - page.evaluate("Date.now()"))
        DRIVE.settled(page)
        waited(page, f"JSON.stringify(window.__rung) === JSON.stringify({rung})", what, 5)
    def laid(when: datetime) -> None:
        set_ = "Object.values(JSON.parse(localStorage.getItem('orden:todo-reminders-set') ?? '{}'))"
        waited(page, f"{set_}.includes({int(when.timestamp() * 1000)})", f"a reminder laid out for {when}", 5)
    page.evaluate("() => window.ordenApp.modes.set('remindBefore', 0)")
    panel(page, "Water the plants by today", "Call the bank by tomorrow")
    laid(MORNING.replace(day=5, hour=9, minute=0))
    at(MORNING.replace(minute=59), [], "nothing ringing before nine")
    at(MORNING.replace(hour=9, minute=0, second=10), ["Water the plants"], "the todo due today ringing at nine")
    page.evaluate("() => window.ordenApp.modes.set('remindBefore', 15)")
    laid(MORNING.replace(day=5, minute=45))
    at(MORNING.replace(day=5, minute=44), ["Water the plants"], "nothing more before 8:45 the next day")
    at(MORNING.replace(day=5, minute=45, second=10), ["Water the plants", "Call the bank"], "the next one 15 minutes before nine")
@DRIVE.part(**kit.PHONE)
def a_finger_carries_ticks_and_deletes(page: Any) -> None:
    panel(page, "Milk", "Eggs", "Bread")
    page.locator(f"{PANEL} [data-todos-add]").blur()
    first, last = (row(page, PANEL, one).bounding_box() for one in ("Milk", "Bread"))
    swipe(page, f"{PANEL} [data-todo]:has-text('Milk')", down=last["y"] - first["y"] + last["height"] * 0.4, until=".carried")
    listed(page, PANEL, "Eggs", "Bread", "Milk")
    swipe(page, f"{PANEL} [data-todo]:has-text('Milk')", across=30)
    listed(page, PANEL, "Eggs", "Bread", "Milk")
    swipe(page, f"{PANEL} [data-todo]:has-text('Milk')", across=180)
    listed(page, PANEL, "Eggs", "Bread")
    swipe(page, f"{PANEL} [data-todo]:has-text('Eggs')", across=-180)
    listed(page, PANEL, "Bread")
    page.locator(f"{PANEL} [data-todos-show-done]").tap()
    waited(page, f"{titles(PANEL)}.sort().join() === 'Bread,Milk'", "the todo swiped right done, the one swiped left deleted")
    told = harness.refused_todo(page, f"{PANEL} [data-todos-add]")
    check(not told, f"a todo with too many labels: {'; '.join(told)}")
raise SystemExit(DRIVE.play("todos are typed, listed, carried, sorted into columns, and ring at their time"))
