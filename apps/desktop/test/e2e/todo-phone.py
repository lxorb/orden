import json
import re
import sys
import time
from typing import Any
import harness
import phone_kit
from phone_kit import adb, keys_top, notified, there, until

EMAIL = "wren@example.com"
ROWS = 1000
TODOS = "window.ordenTodos"
QUICK, PAGE = "[data-todos-quick-sheet]", "[data-todo-page]"
FIELD = f"{QUICK} [data-todos-add]"
TODAY = "[data-todos-phone=today]"
SCREEN = "document.querySelector('[data-todo-app]')?.dataset.todoApp"
LONG = f"""(async () => {{
  for (let at = 0; at < {ROWS}; at++) await {TODOS}.add(null, {{ title: `Row ${{at}} of the long list`, labels: ['long'] }})
}})()"""
DAY = """((ahead) => { const at = new Date(); at.setDate(at.getDate() + ahead);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}` })"""
RING = """((ahead) => { const at = new Date(); at.setDate(at.getDate() + ahead); at.setHours(9, 0, 0, 0);
  const lead = new Date(at.getTime() - 45000); const two = (n) => String(n).padStart(2, '0');
  return `${two(lead.getMonth() + 1)}${two(lead.getDate())}${two(lead.getHours())}${two(lead.getMinutes())}${lead.getFullYear()}.${two(lead.getSeconds())}` })"""
PHONE = phone_kit.Phone(__file__, "todo", ready="!!window.ordenApp && !!window.ordenApp.todos")
check, wrong = PHONE.check, PHONE.wrong
SEEDED: dict[str, str] = {}
def kept() -> Any:
    return PHONE.page.evaluate(f"[{SCREEN} ?? null, document.querySelector('[data-todos-phone]')?.dataset.todosPhone ?? null, {there(PAGE)}]")
def held(title: str) -> str:
    return f"{TODOS}.todos.find((one) => one.title === {json.dumps(title)})"
def today() -> None:
    page = PHONE.page
    page.shows("[data-todo-app]", "the app", 120)
    page.evaluate("window.ordenApp.todos().then((held) => { window.ordenTodos = held })")
    if page.evaluate(SCREEN) != "list":
        page.press("[data-tab=list]")
    page.press("[data-todos-view=today]")
    page.shows(TODAY)
def adds(words: str, title: str) -> None:
    page = PHONE.page
    page.press("[data-phone-add]")
    page.shows(FIELD, "the quick add sheet")
    PHONE.types(words, FIELD, f"{words!r} typed into quick add")
    adb("shell", "input", "keyevent", "66")
    page.wait_for(f"!!{held(title)}", f"{title!r} added")
    page.leaves(QUICK, "quick add once the todo is added")
    PHONE.keys_down(f"after adding {title}")
def opened(title: str) -> None:
    PHONE.page.press(f"[data-todo='{PHONE.page.evaluate(f'{held(title)}.id')}'] .body")
    PHONE.page.shows(f"{PAGE} [data-todo-editor]", f"the page of {title}")
def signs_in(worker: harness.Worker) -> None:
    page = PHONE.page
    PHONE.stands("first screen", "[data-sign-in] input[type=email]")
    check(page.evaluate("document.querySelector('[data-sign-in]').getAttribute('aria-label')") == "Orden Todo", "the first screen names another app")
    PHONE.signs_in(worker, EMAIL, ["[data-sign-in] .go"])
    page.wait_for("window.ordenApp.account.syncable", "the account settled")
    page.shows("[data-todos-empty]", "the empty list")
    PHONE.look("empty list")
def todos_are_added_ticked_and_opened() -> None:
    today()
    page = PHONE.page
    page.press("[data-phone-add]")
    page.shows(FIELD, "the quick add sheet")
    PHONE.above_keys("quick-add", FIELD, ["[data-todos-add-go]"])
    PHONE.closes(QUICK)
    adds("Buy milk", "Buy milk")
    adds("Call the dentist tomorrow", "Call the dentist")
    for title, ahead in (("Buy milk", 0), ("Call the dentist", 1)):
        check(page.evaluate(f"{held(title)}.start === {DAY}({ahead})"), f"{title} does not start {ahead} days from today")
    for turn in range(5):
        adds(f"Quick {turn}", f"Quick {turn}")
    page.press(f"[data-todo='{page.evaluate(held('Buy milk') + '.id')}'] input[aria-label=Done]")
    page.shows("[data-own-undo]", "the Undo toast")
    PHONE.stands("undo", "[data-own-undo]")
    page.press("[data-own-undo] button")
    page.wait_for(f"{held('Buy milk')}.done === false", "Undo unticking it")
    opened("Buy milk")
    PHONE.stands("todo page", PAGE)
    check(keys_top() is None, "the page of a todo opens with the keyboard up")
    PHONE.closes(PAGE)
    opened("Buy milk")
    PHONE.swipes_back(PAGE, "a swipe to the right closing the page")
    check(page.evaluate(SCREEN) == "list", "leaving the page of a todo left the list")
def todos_reach_the_server() -> None:
    def titles() -> set[str]:
        said = harness.request("/v2/inbox?since=0", SEEDED["token"])
        return {str(one.get("fields", {}).get("title")) for one in said.get("items", [])}
    check(until(90, lambda: {"Buy milk", "Call the dentist"} <= titles(), 3), f"the server holds {titles()}")
def the_tile_adds_a_todo() -> None:
    today()
    tile = f"{PHONE.package}/so.orden.Orden.AddTodoTile"
    adb("shell", "cmd", "statusbar", "add-tile", tile, check=False)
    time.sleep(3)
    adb("shell", "cmd", "statusbar", "click-tile", tile, check=False)
    PHONE.page.shows(QUICK, "the Add todo tile opening quick add", 30)
    adb("shell", "cmd", "statusbar", "collapse")
    PHONE.keys_down("after the tile")
    PHONE.closes(QUICK)
def a_share_becomes_a_todo() -> None:
    today()
    words = "Read the article on alpine huts"
    PHONE.share(words)
    PHONE.sees(f"document.querySelector('[data-share-title]')?.value === {json.dumps(words)}", "the shared text as the title")
    PHONE.page.press("[data-share-save]")
    PHONE.page.wait_for(f"!!{held(words)}", "the shared text added as a todo")
    PHONE.page.shows("[data-share-told]", "a toast saying the todo was added")
def the_widget_lists_today() -> None:
    told = lambda: adb("shell", "run-as", PHONE.package, "cat", "shared_prefs/orden.widgets.xml", check=False)
    check(until(20, lambda: "Buy milk" in told(), 2), "the Todos widget was not told what is due today")
def rings() -> list[str]:
    ours = rf"RTC_WAKEUP #\d+: Alarm\{{[^}}]*\b{re.escape(PHONE.package)}\}}\s+tag=\*walarm\*:so\.orden\.Orden\.reminder\.RING"
    said = adb("shell", "dumpsys", "alarm", check=False)
    return sorted(at for at, window in re.findall(rf"{ours}\s+type=RTC_WAKEUP origWhen=(\S+) \S+ window=(\S+)", said) if window == "0")
def stops() -> None:
    adb("shell", "am", "force-stop", PHONE.package)
    check(until(20, lambda: not rings(), 2), "an app closed by force still has an alarm")
def boots() -> None:
    booted = ("android.intent.action.BOOT_COMPLETED", "-f", "32", "-n", f"{PHONE.package}/so.orden.Orden.ReminderReceiver")
    adb("shell", "am", "broadcast", "-a", *booted, check=False)
def a_reminder_outlives_a_restart() -> None:
    today()
    page = PHONE.page
    page.evaluate(f"void {TODOS}.change('by hand', {held('Call the dentist')}.id, {{ deadline: {DAY}(2) }})")
    due = page.evaluate(f"{DAY}(new Date().getHours() < 9 ? 0 : 2)")
    check(until(30, lambda: rings() == [due], 2), f"the next reminder is on {due}, and the exact alarms are {rings()}")
    stops()
    boots()
    check(until(20, lambda: rings() == [due], 2), "the reminders were not set again after the phone started")
    PHONE.again()
def reminds_before(minutes: int) -> None:
    page = PHONE.page
    page.press("[data-phone-you]")
    PHONE.stands("settings", "[data-todo-settings]")
    page.press("[data-todo-reminders] button")
    PHONE.stands("reminders", "[data-todo-reminders-page]")
    page.press(f"[data-todo-remind-at='{minutes}']")
    asked = lambda: harness.request("/v1/settings", SEEDED["token"]).get("settings", {}).get("remindBefore")
    check(until(30, lambda: asked() == minutes, 1), f"a reminder {minutes} minutes before, picked on the phone, reached the account as {asked()}")
    PHONE.swipes_back("[data-todo-reminders-page]", "a swipe to the right closing Reminders")
    check(page.evaluate(there("[data-todo-settings]")), "a swipe back from Reminders took Settings with it")
def reminders_ring_open_closed_and_late() -> None:
    today()
    page = PHONE.page
    adb("shell", "settings", "put", "global", "auto_time", "0", check=False)
    reminds_before(0)
    PHONE.closes("[data-todo-settings]")
    cases = [("open", 5, 5), ("in the background", 6, 6), ("closed", 7, 7), ("told a day late", 8, 9), ("off until the phone started", 10, 11), ("closed by force", 12, 21)]
    stamps = [page.evaluate(f"{RING}({when})") for _, _, when in cases]
    for what, ahead, _ in [*cases, ("last", 30, 30)]:
        page.evaluate(f"void {TODOS}.add(null, {{ title: 'Ring {what}', deadline: {DAY}({ahead}) }})")
    told = lambda: adb("shell", "run-as", PHONE.package, "cat", "shared_prefs/orden.reminders.xml", check=False)
    check(until(30, lambda: all(f"Ring {what}" in told() for what, _, _ in cases), 2), "the phone was not told of every reminder")
    try:
        for (what, ahead, when), stamp in zip(cases, stamps):
            title, body = f"Ring {what}", "Overdue" if when > ahead else "Due today"
            check(until(30, rings, 2), f"no alarm was set before the reminder with the app {what}")
            check(not notified(PHONE.package, title), f"{title!r} is shown before its time")
            if what in ("in the background", "closed"):
                PHONE.home()
            if what == "closed":
                adb("shell", "am", "kill", PHONE.package, check=False)
                time.sleep(2)
            if what in ("off until the phone started", "closed by force"):
                stops()
            adb("shell", "date", stamp, check=False)
            if what == "off until the phone started":
                boots()
            if what == "closed by force":
                PHONE.again()
            check(until(150, lambda title=title: notified(PHONE.package, title), 3), f"the reminder never rang with the app {what}")
            check(notified(PHONE.package, title, body=body), f"{title!r} does not say {body!r}")
            PHONE.shot(f"ring-{what.replace(' ', '-')}")
            PHONE.again()
            check(until(30, rings, 2), f"no alarm was set after the reminder with the app {what}")
            check(not notified(PHONE.package, title), f"{title!r} rang again when the app started")
    finally:
        adb("shell", "date", time.strftime("%m%d%H%M%Y.%S"), check=False)
        adb("shell", "settings", "put", "global", "auto_time", "1", check=False)
def a_note_that_cannot_open_is_told() -> None:
    today()
    page = PHONE.page
    page.evaluate(f"void {TODOS}.add(null, {{ title: 'Pack', description: '[[Trip plans]]', start: {DAY}(0) }})")
    page.wait_for(f"!!{held('Pack')}", "the todo with a note")
    page.press(f"[data-todo='{page.evaluate(held('Pack') + '.id')}'] .act.note")
    if PHONE.sees(there("[data-own-notice]"), "a press on a note with no Orden on the phone saying so"):
        PHONE.stands("note that cannot open", "[data-own-notice]")
def every_screen_opens_and_closes() -> None:
    today()
    page = PHONE.page
    page.press("[data-todos-sorting]")
    PHONE.stands("sort and filter", "[data-todo-sorting-page]")
    PHONE.closes("[data-todo-sorting-page]")
    page.press("[data-tab=board]")
    PHONE.stands("board", "[data-todos-column] [data-todo]")
    PHONE.back()
    page.wait_for(f"{SCREEN} === 'list'", "Back from the board going to the list")
    reminds_before(30)
    page.press("[data-phone-leave]")
    PHONE.stands("log out", "[data-sheet-prompt=confirm]")
    PHONE.closes("[data-sheet-prompt=confirm]")
    check(page.evaluate("window.ordenApp.account.signedIn"), "Back from the Log out question logged out")
    PHONE.swipes_back("[data-todo-settings]", "a swipe to the right closing Settings")
def fields_stand_above_the_keyboard() -> None:
    today()
    page = PHONE.page
    before = rings()
    page.press("[data-phone-add]")
    page.shows(FIELD, "the quick add sheet to turn")
    PHONE.in_every_shape("quick-add", FIELD, ["[data-todos-add-go]"])
    PHONE.closes(QUICK)
    opened("Buy milk")
    PHONE.in_every_shape("todo-page", "[data-todo-editor] textarea[aria-label=Description]", [], every=True)
    PHONE.closes(PAGE)
    check(rings() == before, f"turning the screen changed the alarms: {before} became {rings()}")
def a_link_and_the_dark() -> None:
    today()
    PHONE.linked("orden-todo://board", f"{SCREEN} === 'board'", "the board")
    PHONE.night(True)
    try:
        PHONE.stands("dark board", "[data-todos-column]")
        today()
        PHONE.stands("dark today", TODAY)
    finally:
        PHONE.night(False)
def a_thousand_todos_are_flung() -> None:
    today()
    PHONE.page.evaluate(LONG)
    PHONE.page.press("[data-todos-view=all]")
    PHONE.page.wait_for("document.querySelectorAll('[data-todos-phone=all] [data-todo]').length > 100", "All, full of todos")
    PHONE.flung("a list of a thousand todos")
def lives_on() -> None:
    today()
    PHONE.outlives_its_page()
    today()
    PHONE.steps_out(kept)
def adds_right_after_a_cold_start() -> None:
    for turn in range(3):
        PHONE.again()
        today()
        adds(f"Cold {turn}", f"Cold {turn}")
def opens_and_closes() -> None:
    PHONE.page.press("[data-todos-phone] [data-todo] .body")
    PHONE.page.shows(f"{PAGE} [data-todo-editor]")
    PHONE.back()
    PHONE.page.leaves(PAGE, "Back closing the page of a todo")
def seed(worker: harness.Worker) -> None:
    SEEDED["token"] = worker.account(EMAIL)
def steps(worker: harness.Worker) -> None:
    adb("shell", "appops", "set", PHONE.package, "SCHEDULE_EXACT_ALARM", "allow", check=False)
    signs_in(worker)
    PHONE.step(PHONE.follows_look, SEEDED["token"], 75, True)
    for step in (
        todos_are_added_ticked_and_opened,
        todos_reach_the_server,
        the_tile_adds_a_todo,
        a_share_becomes_a_todo,
        the_widget_lists_today,
        a_reminder_outlives_a_restart,
        a_note_that_cannot_open_is_told,
        every_screen_opens_and_closes,
        fields_stand_above_the_keyboard,
        a_link_and_the_dark,
        lives_on,
        a_thousand_todos_are_flung,
        PHONE.starts,
    ):
        PHONE.step(step)
    PHONE.step(PHONE.shaped, "today", kept, today)
    if phone_kit.NIGHT:
        PHONE.again()
        today()
        PHONE.step(PHONE.memory, opens_and_closes)
        PHONE.step(PHONE.background, PHONE.asked)
    PHONE.step(reminders_ring_open_closed_and_late)
    PHONE.step(adds_right_after_a_cold_start)
    PHONE.step(PHONE.released)
if __name__ == "__main__":
    sys.exit(PHONE.run(steps, seed, "Orden Todo on a phone: todos added, ticked, shared, ringing and kept on every screen"))
