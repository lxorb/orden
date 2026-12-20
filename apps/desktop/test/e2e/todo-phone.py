import json
import re
import sys
import time
from collections.abc import Callable
import harness
import phone_kit
from phone_kit import adb

EMAIL = "wren@example.com"
ROWS = 1000
TODOS = "window.ordenTodos"
FIRST = "[data-sign-in]"
MAIL = f"{FIRST} input[type=email]"
DIGIT = f"{FIRST} .digits input"
FIELD = "[data-todos-quick-sheet] [data-todos-add]"
HOLD = "(async () => { window.ordenTodos = await window.ordenApp.todos(); return true })()"
KEPT = (
    "JSON.stringify([document.querySelector('[data-todo-app]')?.dataset.todoApp ?? null,"
    " document.querySelector('[data-todos-phone]')?.dataset.todosPhone ?? null,"
    " !!document.querySelector('[data-todo-page]')])"
)
LONG = f"""(async () => {{
  for (let at = 0; at < {ROWS}; at++) await {TODOS}.add({{ title: `Row ${{at}} of the long list`, labels: ['long'] }})
  return {TODOS}.todos.length
}})()"""
DAY = """((ahead) => { const at = new Date(); at.setDate(at.getDate() + ahead);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}` })"""
RECEIVER = "so.orden.Orden.ReminderReceiver"
TILE = "so.orden.Orden.AddTodoTile"
CLEAR = """(() => { const add = document.querySelector('[data-phone-add]'); const toast = document.querySelector('[data-own-undo]')
  if (!add || !toast) return 'no add button or no Undo toast'
  const one = add.getBoundingClientRect(), two = toast.getBoundingClientRect()
  return one.bottom <= two.top || two.bottom <= one.top || one.right <= two.left || two.right <= one.left ? '' : 'the Undo toast covers the add button' })()"""
PHONE = phone_kit.Phone(__file__, "todo", ready="!!window.ordenApp && !!window.ordenApp.todos")
say, wrong = PHONE.say, PHONE.wrong
SEEDED: dict[str, str] = {}
def kept() -> str:
    return str(PHONE.page.evaluate(KEPT))
def typed(words: str, into: str, what: str) -> None:
    page = PHONE.page
    page.calm()
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    page.press(into)
    if phone_kit.keys_come(15) is None:
        raise SystemExit(f"{what}: the keyboard never came up")
    adb("shell", "input", "text", words.replace(" ", "%s"))
    page.wait_for(f"document.querySelector({json.dumps(into)})?.value === {json.dumps(words)}", what, 30)
def held(title: str) -> str:
    return f"{TODOS}.todos.find((one) => one.title === {json.dumps(title)})"
def asks_code(worker: harness.Worker) -> str:
    page = PHONE.page
    already = len(worker.written())
    typed(EMAIL, MAIL, "the email address typed on the first screen")
    PHONE.above_keys("2-email", MAIL, [])
    adb("shell", "input", "keyevent", "66")
    code = worker.waits_for_mail(EMAIL, r"(\d{6}) is your Orden code", "the sign-in code", already).group(1)
    page.wait_for(f"!!document.querySelector({json.dumps(DIGIT)})", "the code boxes")
    time.sleep(1)
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    page.press(DIGIT)
    if phone_kit.keys_come(15) is None:
        raise SystemExit("the keyboard never came up over the code boxes")
    PHONE.above_keys("3-code", DIGIT, [])
    return code
def signs_in(worker: harness.Worker) -> None:
    page = PHONE.page
    page.wait_for(f"!!window.ordenApp && !!document.querySelector({json.dumps(MAIL)})", "the first screen", 120)
    say(f"the web view: {page.evaluate('navigator.userAgent')}")
    time.sleep(2)
    PHONE.shot("1-first")
    if page.evaluate(f"document.querySelector({json.dumps(FIRST)}).getAttribute('aria-label')") != "Orden Todo":
        wrong("the first screen does not say which app it is")
    carried = page.evaluate("['workspace', 'terminals', 'chats', 'search', 'time'].filter((one) => one in window.ordenApp)")
    if carried:
        wrong(f"this is not the Orden Todo build: it carries {carried}")
    PHONE.look("first screen")
    code = asks_code(worker)
    adb("shell", "input", "text", code)
    page.wait_for("!!document.querySelector('[data-todo-app=list] [data-todos-phone]')", "the list after six digits", 90)
    page.evaluate(HOLD)
    page.wait_for("window.ordenApp.account.syncable", "the account settled")
def adds(words: str, title: str) -> None:
    page = PHONE.page
    page.press("[data-phone-add]")
    page.wait_for(f"!!document.querySelector({json.dumps(FIELD)})", "the quick add sheet")
    time.sleep(1)
    typed(words, FIELD, f"{words!r} typed into quick add")
    PHONE.above_keys(f"add-{title.split()[0].lower()}", FIELD, ["[data-todos-add-go]"])
    adb("shell", "input", "keyevent", "66")
    page.wait_for(f"!!{held(title)}", f"{title!r} added from quick add")
    page.wait_for("!document.querySelector('[data-todos-quick-sheet]')", "quick add closing once the todo is added")
    PHONE.keys_down(f"after adding {title}")
KEYS_HEARD = """(() => { if (window.__ordenKeysHeard) return window.__ordenKeysHeard.splice(0).length >= 0
  const heard = (window.__ordenKeysHeard = [])
  const name = (one) => one instanceof Element ? one.tagName.toLowerCase() + (one.getAttribute('data-todos-add') !== null ? '[add]' : '')
    + (one.closest('[data-todos-quick-sheet]') ? '(sheet)' : '') : String(one)
  const at = () => Math.round(performance.now())
  for (const type of ['focusin', 'focusout']) addEventListener(type, (event) => heard.push([at(), type, name(event.target), name(event.relatedTarget)]), true)
  for (const type of ['blur', 'focus']) addEventListener(type, (event) => { if (!(event.target instanceof Node)) heard.push([at(), 'window ' + type]) }, true)
  for (const type of ['pointerdown', 'click']) addEventListener(type, (event) => heard.push([at(), type, name(event.target), Math.round(event.clientX), Math.round(event.clientY)]), true)
  visualViewport?.addEventListener('resize', () => heard.push([at(), 'resize', innerHeight, Math.round(visualViewport.height)]))
  document.addEventListener('visibilitychange', () => heard.push([at(), document.visibilityState]))
  return true })()"""
QUICK_ADDS = 20
COLD_ADDS = 10
def counted(word: str, times: int, ready: Callable[[], None]) -> None:
    failed: list[str] = []
    for turn in range(times):
        ready()
        page = PHONE.page
        page.evaluate(KEYS_HEARD)
        title = f"{word} {turn}"
        try:
            adds(title, title)
        except SystemExit as gave:
            failed.append(f"{turn}: {gave}")
            told = {
                "why": str(gave),
                "heard": page.evaluate("window.__ordenKeysHeard"),
                "active": page.evaluate("document.activeElement?.outerHTML.slice(0, 160) ?? null"),
                "keys": phone_kit.keys_top(),
                "ime": [line for line in adb("logcat", "-d", "-v", "time", check=False).splitlines()
                        if re.search(r"ImeTracker|InputMethodManager|IInputMethod|InputConnection", line)][-120:],
            }
            (PHONE.shots / f"{word.lower()}-{turn}.json").write_text(json.dumps(told, indent=1), encoding="utf-8")
            for _ in range(3):
                if not page.evaluate("!!document.querySelector('[data-todos-quick-sheet]')"):
                    break
                PHONE.back()
                time.sleep(1)
            page.evaluate("document.activeElement?.blur()")
            phone_kit.keys_gone(8)
    say(f"quick add {word.lower()}: {times - len(failed)} of {times} went through")
    PHONE.notes[f"quickAdds{word}Failed"] = len(failed)
    for one in failed:
        wrong(f"quick add {word.lower()} {one}")
    for turn in range(times):
        PHONE.page.evaluate(f"(() => {{ const one = {held(f'{word} {turn}')}; return one ? {TODOS}.remove(one.id).then(() => true) : false }})()")
def cold() -> None:
    adb("shell", "am", "force-stop", PHONE.package)
    time.sleep(2)
    PHONE.again()
    today()
def into_view(selector: str) -> None:
    PHONE.page.evaluate(f"document.querySelector({json.dumps(selector)})?.scrollIntoView({{ block: 'center' }})")
    time.sleep(0.5)
def lists() -> None:
    page = PHONE.page
    page.wait_for("!!document.querySelector('[data-todos-empty]')", "the empty list")
    time.sleep(1)
    PHONE.shot("4-empty")
    PHONE.look("empty list")
    adds("Buy milk", "Buy milk")
    if page.evaluate(f"{held('Buy milk')}.start") != page.evaluate(f"{DAY}(0)"):
        wrong("a todo added on Today with no day does not start today")
    adds("Call the dentist tomorrow", "Call the dentist")
    if page.evaluate(f"{held('Call the dentist')}.start") != page.evaluate(f"{DAY}(1)"):
        wrong("tomorrow written in words was not read as the start day")
    milk = page.evaluate(f"{held('Buy milk')}.id")
    page.press(f'[data-todo="{milk}"] input[aria-label="Done"]')
    page.wait_for(f"{TODOS}.todo({json.dumps(milk)}).done", "a tap on the box ticking the todo")
    page.wait_for("!!document.querySelector('[data-own-undo]')", "the Undo toast")
    page.calm(2)
    PHONE.look("undo")
    if clash := page.evaluate(CLEAR):
        wrong(clash)
    PHONE.shot("5-undo")
    page.press("[data-own-undo] button")
    page.wait_for(f"!{TODOS}.todo({json.dumps(milk)}).done", "Undo unticking it")
    page.press("[data-todos-view=upcoming]")
    page.wait_for("!!document.querySelector('[data-todos-phone=upcoming] [data-todo]')", "Upcoming with tomorrow's todo")
    time.sleep(1)
    PHONE.shot("5-upcoming")
    PHONE.look("upcoming")
    PHONE.back()
    page.wait_for("!!document.querySelector('[data-todos-phone=today]')", "Back from Upcoming going to Today")
    page.press(f'[data-todo="{milk}"] .body')
    page.wait_for("!!document.querySelector('[data-todo-page] [data-todo-editor]')", "the todo page")
    time.sleep(1)
    PHONE.shot("6-page")
    PHONE.look("todo page")
    if page.evaluate("document.activeElement !== document.body && !!document.activeElement?.matches('input, textarea')"):
        wrong("the todo page opens with the keyboard up")
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    PHONE.back()
    page.wait_for("!document.querySelector('[data-todo-page]')", "Back closing the todo page")
    if page.evaluate("document.querySelector('[data-todo-app]')?.dataset.todoApp") != "list":
        wrong("Back from the todo page left the list")
    page.press(f'[data-todo="{milk}"] .body')
    page.wait_for("!!document.querySelector('[data-pushed=todo] [data-todo-page]')", "the todo page pushed again")
    time.sleep(1)
    PHONE.swipes_back("[data-todo-page]", "a swipe to the right closing the todo page")
    if page.evaluate("document.querySelector('[data-todo-app]')?.dataset.todoApp") != "list":
        wrong("a swipe back from the todo page left the list")
def typed_in_every_shape() -> None:
    page = PHONE.page
    page.evaluate(f"{TODOS}.add({{ title: 'Ring after turning', deadline: {DAY}(9) }})")
    time.sleep(3)
    before = rings_set()
    if not any(one.startswith(page.evaluate(f"{DAY}(9)")) and "within" not in one for one in before):
        wrong(f"no exact alarm is set for the todo added before turning: {before}")
    page.press("[data-phone-add]")
    page.wait_for(f"!!document.querySelector({json.dumps(FIELD)})", "the quick add sheet to turn")
    PHONE.in_every_shape("13-add", FIELD, ["[data-todos-add-go]"])
    PHONE.keys_down("after turning quick add")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-todos-quick-sheet]')", "Back closing quick add")
    page.press("[data-todo] .body")
    page.wait_for("!!document.querySelector('[data-todo-page] [data-todo-editor]')", "the todo page to turn")
    time.sleep(1)
    PHONE.in_every_shape("14-page", "[data-todo-editor] textarea[aria-label=Description]", [], every=True)
    PHONE.keys_down("after turning the todo page")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-todo-page]')", "Back closing the turned todo page")
    if (after := rings_set()) != before:
        wrong(f"turning and splitting the screen changed Orden's alarms: {before} became {after}")
    say(f"Orden's alarms after every shape: {after}")
def reaches() -> None:
    until = time.monotonic() + 90
    titles: list[str] = []
    while time.monotonic() < until and "Call the dentist" not in titles:
        time.sleep(3)
        said = harness.request("/v2/inbox?since=0", SEEDED["token"])
        titles = [str(one.get("fields", {}).get("title")) for one in said.get("items", [])]
    say(f"the server's todos: {sorted(set(titles))}")
    if "Call the dentist" not in titles or "Buy milk" not in titles:
        wrong("the todos added on the phone never reached the server")
def front() -> None:
    adb("shell", "am", "start", "-W", "-n", f"{PHONE.package}/{phone_kit.ACTIVITY}")
    time.sleep(2)
def tile() -> None:
    page = PHONE.page
    component = f"{PHONE.package}/{TILE}"
    adb("shell", "cmd", "statusbar", "add-tile", component, check=False)
    time.sleep(3)
    adb("shell", "cmd", "statusbar", "click-tile", component, check=False)
    try:
        page.wait_for("!!document.querySelector('[data-todos-quick-sheet]')", "the Add todo tile opening quick add", 30)
    except SystemExit as gave:
        wrong(str(gave))
        adb("shell", "cmd", "statusbar", "collapse")
        front()
        return
    adb("shell", "cmd", "statusbar", "collapse")
    time.sleep(1)
    PHONE.shot("7-tile")
    PHONE.keys_down("after the tile")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-todos-quick-sheet]')", "Back closing quick add")
def shares() -> None:
    page = PHONE.page
    words = "Read the article on alpine huts"
    adb(
        "shell",
        "am",
        "start",
        "-W",
        "-a",
        "android.intent.action.SEND",
        "-t",
        "text/plain",
        "--es",
        "android.intent.extra.TEXT",
        f"'{words}'",
        "-n",
        f"{PHONE.package}/{phone_kit.ACTIVITY}",
    )
    try:
        page.wait_for(
            f"document.querySelector('[data-share-title]')?.value === {json.dumps(words)}",
            "text shared into Orden Todo opening the share sheet with it as the title",
            30,
        )
    except SystemExit as gave:
        wrong(str(gave))
        return
    PHONE.shot("8-shared")
    page.press("[data-share-save]")
    page.wait_for(f"!!{held(words)}", "the shared text added as a todo")
    page.wait_for("!!document.querySelector('[data-share-told]')", "a toast saying the todo was added")
    PHONE.keys_down("after adding the shared text")
def alarms() -> list[str]:
    said = adb("shell", "dumpsys", "alarm", check=False)
    ours = re.compile(rf"Alarm\{{[^}}]*\b{re.escape(PHONE.package)}\b")
    return [one.strip() for one in said.splitlines() if ours.search(one)]
def rings_set() -> list[str]:
    said = adb("shell", "dumpsys", "alarm", check=False)
    held = re.findall(
        rf"RTC_WAKEUP #\d+: Alarm\{{[^}}]*\b{re.escape(PHONE.package)}\}}\s+tag=\*walarm\*:so\.orden\.Orden\.reminder\.RING"
        r"\s+type=RTC_WAKEUP origWhen=(\S+ \S+) window=(\S+)",
        said,
    )
    return sorted(f"{at}{'' if window == '0' else f' within {window}'}" for at, window in held)
def reminders() -> None:
    page = PHONE.page
    page.evaluate(f"{TODOS}.update({held('Call the dentist')}.id, {{ deadline: {DAY}(2) }})")
    until = time.monotonic() + 30
    while time.monotonic() < until and not alarms():
        time.sleep(2)
    first = alarms()
    (PHONE.shots / "alarms-1.txt").write_text("\n".join(first), encoding="utf-8")
    if not first:
        wrong("a todo due in two days set no reminder on the phone")
        return
    say(f"reminders set on the phone: {len(first)}")
    adb("shell", "am", "force-stop", PHONE.package)
    time.sleep(2)
    adb(
        "shell",
        "am",
        "broadcast",
        "-a",
        "android.intent.action.BOOT_COMPLETED",
        "-f",
        "32",
        "-n",
        f"{PHONE.package}/{RECEIVER}",
        check=False,
    )
    until = time.monotonic() + 20
    while time.monotonic() < until and not alarms():
        time.sleep(2)
    if not alarms():
        wrong("the reminders were not set again after the phone started")
    PHONE.again()
    page = PHONE.page
    page.evaluate(HOLD)
    page.wait_for(f"!!{held('Call the dentist')}", "the todos after the app started again")
def widget() -> None:
    told = ""
    for _ in range(10):
        told = adb("shell", "run-as", PHONE.package, "cat", "shared_prefs/orden.widgets.xml", check=False)
        if "Buy milk" in told:
            break
        time.sleep(2)
    (PHONE.shots / "widget.xml").write_text(told, encoding="utf-8")
    if "Buy milk" not in told:
        wrong("the Todos widget was not told what is due today")
def screens() -> None:
    page = PHONE.page
    page.press("[data-todos-sorting]")
    page.wait_for("!!document.querySelector('[data-todo-sorting-page]')", "the sort and filter page")
    time.sleep(1)
    PHONE.shot("9-sort")
    PHONE.look("sort and filter")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-todo-sorting-page]')", "Back closing the sort page")
    page.press("[data-tab=board]")
    page.wait_for("!!document.querySelector('[data-todo-app=board]')", "the board")
    time.sleep(1)
    PHONE.shot("10-board")
    PHONE.look("board")
    if page.evaluate("document.querySelectorAll('[data-todos-board] [data-todos-show-done], [data-todos-board] [data-todos-group], [data-todos-board] [data-todos-add]').length"):
        wrong("the phone board still carries the desktop board's filter bar")
    page.press("[data-todos-column] [data-todo] .body")
    page.wait_for("!!document.querySelector('[data-pushed=todo] [data-todo-page]')", "a card on the board pushing its todo page")
    time.sleep(1)
    PHONE.shot("10-board-card")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-todo-page]')", "Back closing the board's todo page")
    page.press("[data-todos-sorting]")
    page.wait_for("!!document.querySelector('[data-todo-sorting-page] [data-todo-group]')", "the board view page")
    time.sleep(1)
    PHONE.shot("10-board-view")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-todo-sorting-page]')", "Back closing the board view page")
    PHONE.back()
    page.wait_for("!!document.querySelector('[data-todo-app=list]')", "Back from the board going to the list")
    page.press("[data-phone-you]")
    page.wait_for("!!document.querySelector('[data-todo-settings]')", "Settings")
    time.sleep(1)
    PHONE.shot("11-settings")
    PHONE.look("settings")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-todo-settings]')", "Back closing Settings")
    page.press("[data-phone-you]")
    page.wait_for("!!document.querySelector('[data-pushed=you] [data-todo-settings]')", "Settings pushed again")
    time.sleep(1)
    into_view("[data-todo-reminders] button")
    page.press("[data-todo-reminders] button")
    page.wait_for("!!document.querySelector('[data-pushed=reminders] [data-todo-reminders-page]')", "Reminders pushed over Settings")
    time.sleep(1)
    PHONE.shot("11-reminders")
    PHONE.look("reminders")
    page.press("[data-todo-remind-at='30']")
    page.wait_for("document.querySelector(`[data-todo-remind-at='30']`).getAttribute('aria-checked') === 'true'", "a reminder time picked")
    until = time.monotonic() + 30
    said = None
    while time.monotonic() < until and said != 30:
        time.sleep(1)
        said = harness.request("/v1/settings", SEEDED["token"]).get("settings", {}).get("remindBefore")
    if said != 30:
        wrong(f"a reminder time picked on the phone reached the account as {said}")
    PHONE.swipes_back("[data-todo-reminders-page]", "a swipe to the right closing Reminders")
    if not page.evaluate("!!document.querySelector('[data-todo-settings]')"):
        wrong("a swipe back from Reminders took Settings with it")
    into_view("[data-phone-leave]")
    page.press("[data-phone-leave]")
    page.wait_for("!!document.querySelector('[data-sheet-prompt=confirm]')", "Log out asking first")
    time.sleep(1)
    PHONE.shot("11-log-out")
    PHONE.look("log out")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-sheet-prompt=confirm]')", "Back leaving the account signed in")
    if not page.evaluate("window.ordenApp.account.token !== null && !!document.querySelector('[data-todo-settings]')"):
        wrong("Back from the Log out question left the account or Settings")
    PHONE.swipes_back("[data-todo-settings]", "a swipe to the right closing Settings")
def both_lights() -> None:
    page = PHONE.page
    PHONE.night(True)
    try:
        time.sleep(1)
        if not PHONE.look("today")["dark"]:
            wrong("the page does not hear that the phone went dark")
        PHONE.shot("12-dark-today")
        first = page.evaluate("document.querySelector('[data-todos-phone] [data-todo]')?.dataset.todo ?? null")
        page.press(f'[data-todo="{first}"] input[aria-label="Done"]')
        page.wait_for("!!document.querySelector('[data-own-undo]')", "the Undo toast in the dark")
        page.calm(2)
        PHONE.look("undo")
        if clash := page.evaluate(CLEAR):
            wrong(clash)
        PHONE.shot("12-dark-undo")
        page.press("[data-own-undo] button")
        page.wait_for(f"!{TODOS}.todo({json.dumps(first)}).done", "Undo in the dark unticking it")
        page.press("[data-todos-phone] [data-todo] .body")
        page.wait_for("!!document.querySelector('[data-todo-page] [data-todo-editor]')", "the todo page")
        page.evaluate("document.activeElement?.blur()")
        phone_kit.keys_gone(8)
        time.sleep(1)
        PHONE.look("todo page")
        PHONE.shot("13-dark-page")
        PHONE.back()
        page.wait_for("!document.querySelector('[data-todo-page]')", "Back closing the todo page")
    finally:
        PHONE.night(False)
def long_list() -> None:
    page = PHONE.page
    say(f"the account holds {page.evaluate(LONG)} todos")
    page.press("[data-todos-view=all]")
    page.wait_for("document.querySelectorAll('[data-todos-phone=all] [data-todo]').length > 100", "All, full of todos", 60)
    time.sleep(2)
    PHONE.shot("14-long-list")
    PHONE.flung("a list of a thousand todos")
    page.press("[data-todos-view=today]")
    page.wait_for("!!document.querySelector('[data-todos-phone=today]')", "Today")
def opens_and_closes() -> None:
    page = PHONE.page
    page.press("[data-todos-phone] [data-todo] .body")
    page.wait_for("!!document.querySelector('[data-todo-page] [data-todo-editor]')", "the todo page")
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    for _ in range(3):
        PHONE.back()
        try:
            page.wait_for("!document.querySelector('[data-todo-page]')", "Back closing the todo page", 6)
            return
        except SystemExit:
            continue
    raise SystemExit("three presses of Back did not close the todo page")
RING = """((ahead, before) => { const at = new Date(); at.setDate(at.getDate() + ahead); at.setHours(9, -before, 0, 0);
  const lead = new Date(at.getTime() - 45000); const two = (n) => String(n).padStart(2, '0');
  return `${two(lead.getMonth() + 1)}${two(lead.getDate())}${two(lead.getHours())}${two(lead.getMinutes())}${lead.getFullYear()}.${two(lead.getSeconds())}` })"""
def clock_to(stamp: str) -> None:
    said = adb("shell", "date", stamp, check=False)
    say(f"the phone's clock set to {stamp}: {said.strip()[:80]}")
def false_wakeups() -> int:
    return adb("logcat", "-d", "-s", "AlarmManager:E", check=False).count("false wakeups")
def rings() -> None:
    page = PHONE.page
    before = harness.request("/v1/settings", SEEDED["token"]).get("settings", {}).get("remindBefore", 0)
    adb("shell", "settings", "put", "global", "auto_time", "0", check=False)
    cases = [("open", 5, 5), ("in the background", 6, 6), ("closed", 7, 7), ("told a day late", 8, 9)]
    stamps = {what: page.evaluate(f"{RING}({when}, {before})") for what, _, when in cases}
    for what, ahead, _ in cases:
        title = f"Ring {what}"
        page.evaluate(f"{TODOS}.add({{ title: {json.dumps(title)}, deadline: {DAY}({ahead}) }})")
    page.wait_for(f"!!{held('Ring told a day late')}", "the todos that should ring")
    time.sleep(3)
    (PHONE.shots / "alarms-ring.txt").write_text("\n".join(alarms()), encoding="utf-8")
    held_now = rings_set()
    say(f"Orden's alarms before the clock moves: {held_now}")
    for what, ahead, _ in cases:
        at = page.evaluate(f"{DAY}({ahead})")
        if not any(one.startswith(at) and "within" not in one for one in held_now):
            wrong(f"no exact alarm is set on {at} for the todo that should ring with the app {what}")
    try:
        for what, ahead, _ in cases:
            title = f"Ring {what}"
            if what == "in the background":
                adb("shell", "input", "keyevent", "3")
                time.sleep(2)
            if what == "closed":
                adb("shell", "input", "keyevent", "3")
                time.sleep(2)
                adb("shell", "am", "kill", PHONE.package, check=False)
                time.sleep(2)
                alive = adb("shell", "pidof", PHONE.package, check=False).strip()
                say(f"the app's process after am kill: {alive or 'gone'}")
            woke = false_wakeups()
            clock_to(stamps[what])
            until = time.monotonic() + 150
            while time.monotonic() < until and not phone_kit.notified(PHONE.package, title):
                time.sleep(3)
            say(f"AlarmManager's false wakeup reports while waiting for the {what} ring: {false_wakeups() - woke}")
            if phone_kit.notified(PHONE.package, title):
                say(f"the reminder rang with the app {what}")
                adb("shell", "screencap", "-p", f"/sdcard/ring-{ahead}.png", check=False)
                adb("pull", f"/sdcard/ring-{ahead}.png", str(PHONE.shots / f"ring-{ahead}.png"), check=False)
            else:
                (PHONE.shots / f"ring-{ahead}-notification.txt").write_text(
                    adb("shell", "dumpsys", "notification", "--noredact", check=False), encoding="utf-8"
                )
                (PHONE.shots / f"ring-{ahead}-alarm.txt").write_text(adb("shell", "dumpsys", "alarm", check=False), encoding="utf-8")
                wrong(f"the reminder for a todo never rang with the app {what}")
            if what == "closed":
                PHONE.again()
            else:
                front()
            page = PHONE.page
    finally:
        adb("shell", "date", time.strftime("%m%d%H%M%Y.%S", time.localtime()), check=False)
        adb("shell", "settings", "put", "global", "auto_time", "1", check=False)
def today() -> None:
    page = PHONE.page
    page.wait_for("!!window.ordenApp && !!document.querySelector('[data-todo-app]')", "the app", 120)
    page.evaluate(HOLD)
    page.wait_for(f"!!{held('Buy milk')}", "the todos")
    if page.evaluate("document.querySelector('[data-todo-app]').dataset.todoApp") != "list":
        page.press("[data-tab=list]")
    page.press("[data-todos-view=today]")
    page.wait_for("!!document.querySelector('[data-todos-phone=today]')", "Today")
    time.sleep(1)
def seed(worker: harness.Worker) -> None:
    SEEDED["token"] = worker.account(EMAIL)
def steps(worker: harness.Worker) -> None:
    adb("shell", "appops", "set", PHONE.package, "SCHEDULE_EXACT_ALARM", "allow", check=False)
    signs_in(worker)
    lists()
    counted("Quick", QUICK_ADDS, lambda: None)
    reaches()
    tile()
    shares()
    widget()
    reminders()
    today()
    PHONE.follows_look(SEEDED["token"], unpicked=True)
    screens()
    if PHONE.linked("orden-todo://board", "!!document.querySelector('[data-todo-app=board]')", "the board"):
        PHONE.back()
        PHONE.page.wait_for("!!document.querySelector('[data-todo-app=list]')", "Back from the linked board")
    both_lights()
    PHONE.outlives_its_page()
    today()
    PHONE.steps_out(kept)
    long_list()
    PHONE.starts()
    today()
    PHONE.shaped("today", kept, today)
    if phone_kit.NIGHT:
        adb("shell", "am", "force-stop", PHONE.package)
        PHONE.again()
        today()
        PHONE.memory(opens_and_closes)
        PHONE.background(PHONE.asked)
    typed_in_every_shape()
    rings()
    counted("Cold", COLD_ADDS, cold)
    PHONE.released()
def main() -> int:
    return PHONE.run(
        steps,
        seed,
        "Orden Todo on a phone: signed in, todos added, ticked and opened, quick add from the tile and the share"
        " sheet, reminders that come back after a restart, every screen held to the gates",
    )
if __name__ == "__main__":
    sys.exit(main())
