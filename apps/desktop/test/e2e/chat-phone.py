import json
import os
import sys
import threading
import time
from typing import Any
import harness
import phone_kit
from phone_kit import adb

OWNER, MEMBER, OTHER = "wren@example.com", "lucile@example.com", "sam@example.com"
NAMES = {OWNER: "Wren", MEMBER: "Lucile", OTHER: "Sam"}
ROWS = 1000
WRITERS = [f"reader{at}@example.com" for at in range(6)]
BURST = 10
LIVE = 15
FIRST = "[data-sign-in]"
MAIL = f"{FIRST} input[type=email]"
DIGIT = f"{FIRST} .digits input"
APP = "window.ordenApp"
SCREEN = "(document.querySelector('[data-chat-app]')?.dataset.chatApp ?? null)"
COMPOSER = "[data-chat-pane=chat] .composer .cm-content"
SEND = "[data-chat-pane=chat] .composer .send"
SHEET = "[data-message-sheet]"
BODIES = "[...document.querySelectorAll('[data-chat-pane=chat] .message .body')].map((one) => one.textContent.trim())"
KEPT = f"JSON.stringify([{SCREEN}, {APP}.nav.chat])"
MARK = """(([selector, words]) => {
  for (const one of document.querySelectorAll('[data-drive]')) one.removeAttribute('data-drive')
  const found = [...document.querySelectorAll(selector)].find((one) => one.textContent.trim().includes(words))
  if (!found) return false
  found.setAttribute('data-drive', '')
  found.scrollIntoView({ block: 'center' })
  return true
})"""
CENTRE = """(([words]) => {
  const body = [...document.querySelectorAll('[data-chat-pane=chat] .message .body')].find((one) => one.textContent.includes(words))
  if (!body) return null
  const box = body.getBoundingClientRect()
  return JSON.stringify([box.left, box.top + Math.min(box.height / 2, 12), box.width, devicePixelRatio])
})"""
LEVEL = """JSON.stringify((() => {
  const box = document.querySelector('[data-chat-pane=chat] .composer .box')
  const tool = box?.querySelector(".tool[aria-label='Add']")
  const words = box?.querySelector('.placeholder') ?? [...(box?.querySelectorAll('.cm-line') ?? [])].findLast((one) => one.textContent)
  if (!tool || !words) return null
  const range = document.createRange()
  range.selectNodeContents(words)
  const rect = [...range.getClientRects()].filter((one) => one.height > 0).at(-1)
  const middle = (one) => one.top + one.height / 2
  return rect ? middle(rect) - middle(tool.getBoundingClientRect()) : null
})())"""
KNOWN: dict[str, str] = {}
PHONE = phone_kit.Phone(__file__, "chat", known=KNOWN, ready=f"!!{APP} && !!{APP}.chats")
say, wrong = PHONE.say, PHONE.wrong
SEEDED: dict[str, Any] = {}
COUNT = 0
def post(body: str) -> dict[str, Any]:
    global COUNT  # noqa: PLW0603 - ids of this run
    COUNT += 2
    return {"kind": "post", "id": f"01PHON{COUNT:020d}", "message": f"01PHON{COUNT + 1:020d}", "body": body}
def typed(words: str, into: str, what: str) -> None:
    page = PHONE.page
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    page.press(into)
    if phone_kit.keys_come(15) is None:
        raise SystemExit(f"{what}: the keyboard never came up")
    adb("shell", "input", "text", words.replace(" ", "%s"))
    shown = words.replace("'", "\\'")
    page.wait_for(f"(document.querySelector({json.dumps(into)})?.textContent ?? '').includes('{shown}')"
                  f" || document.querySelector({json.dumps(into)})?.value === {json.dumps(words)}", what, 30)
def press_text(selector: str, words: str, what: str) -> None:
    page = PHONE.page
    page.wait_for(f"{MARK}({json.dumps([selector, words])})", what, 30)
    time.sleep(0.5)
    page.press("[data-drive]")
def screen_is(name: str, what: str) -> None:
    PHONE.page.wait_for(f"{SCREEN} === {json.dumps(name)}", what)
def said_in(chat: str) -> list[dict[str, Any]]:
    return harness.request(f"/v2/chats/{chat}/state", SEEDED["tokens"][MEMBER]).get("messages", [])
def kept() -> str:
    return str(PHONE.page.evaluate(KEPT))
def hold(words: str) -> None:
    page = PHONE.page
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(5)
    said = page.wait_for(f"{CENTRE}({json.dumps([words])})", f"the message {words!r} on screen")
    left, top, _, ratio = json.loads(said)
    at = [str(int((left + 30) * ratio)), str(int(top * ratio))]
    adb("shell", "input", "swipe", *at, *at, "900")
    page.wait_for(f"!!document.querySelector({json.dumps(SHEET)})", f"the sheet of the message held ({words!r})", 15)
    time.sleep(1)
def sheet_closed(what: str) -> None:
    PHONE.page.wait_for(f"!document.querySelector({json.dumps(SHEET)})", what, 15)
def asks_code(worker: harness.Worker) -> str:
    page = PHONE.page
    already = len(worker.written())
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    page.press(MAIL)
    if phone_kit.keys_come(15) is None:
        raise SystemExit("the keyboard never came up over the email field")
    adb("shell", "input", "text", OWNER)
    page.wait_for(f"document.querySelector({json.dumps(MAIL)})?.value === {json.dumps(OWNER)}", "the email typed")
    PHONE.above_keys("2-email", MAIL, [])
    PHONE.in_every_shape("2-email", MAIL, [f"{FIRST} .go"], tight=True)
    adb("shell", "input", "keyevent", "66")
    code = worker.waits_for_mail(OWNER, r"(\d{6}) is your Orden code", "the sign-in code", already).group(1)
    page.wait_for(f"!!document.querySelector({json.dumps(DIGIT)})", "the code boxes")
    time.sleep(1)
    PHONE.look("code")
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    page.press(DIGIT)
    if phone_kit.keys_come(15) is None:
        raise SystemExit("the keyboard never came up over the code boxes")
    PHONE.above_keys("3-code", DIGIT, [])
    PHONE.in_every_shape("3-code", DIGIT, [])
    return code
def signs_in(worker: harness.Worker) -> None:
    page = PHONE.page
    page.wait_for(f"!!{APP} && !!document.querySelector({json.dumps(MAIL)})", "the first screen", 120)
    say(f"the web view: {page.evaluate('navigator.userAgent')}")
    time.sleep(2)
    PHONE.shot("1-first")
    if page.evaluate(f"document.querySelector({json.dumps(FIRST)}).getAttribute('aria-label')") != "Orden Chat":
        wrong("the first screen does not say which app it is")
    carried = page.evaluate(f"JSON.stringify(Object.keys({APP}).sort())")
    if carried != '["account","chats","nav"]':
        wrong(f"this is not the Orden Chat build: its hooks are {carried}")
    PHONE.look("first screen")
    adb("shell", "input", "text", asks_code(worker))
    screen_is("list", "the chat list after six digits typed at once")
    page.wait_for(f"{APP}.chats.ready", "the chats' store", 90)
def registers_push(worker: harness.Worker) -> None:
    if not os.environ.get("ORDEN_PHONE_FIREBASE"):
        say("this build carries no Firebase project, so it asks Firebase for no push token")
        return
    user = SEEDED["ids"][OWNER]
    began = time.monotonic()
    while time.monotonic() - began < 120:
        rows = worker.query(f"select kind, app, length(token) as long from push_targets where user_id = '{user}'")
        if any(row["kind"] == "fcm" and row["app"] == "chat" and row["long"] > 0 for row in rows):
            say(f"Firebase gave the phone a push token, registered for Orden Chat after {time.monotonic() - began:.0f} s: {rows}")
            return
        time.sleep(5)
    wrong("Firebase gave the phone no push token, or it was never registered for Orden Chat at /v2/push/targets")
def lists() -> None:
    page = PHONE.page
    page.evaluate(f"{APP}.nav.show({json.dumps(SEEDED['space'])})")
    page.wait_for(
        "(document.querySelector('[data-chat-pane=list]')?.textContent ?? '').includes('Team talk')", "Team's chats"
    )
    time.sleep(1)
    PHONE.shot("4-list")
    PHONE.look("list")
    page.press("[data-phone-you]")
    page.wait_for("!!document.querySelector('[data-chat-settings]')", "Settings from the account button")
    time.sleep(1)
    PHONE.shot("5-settings")
    PHONE.look("settings")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-chat-settings]')", "Back closing Settings")
    if page.evaluate(SCREEN) != "list":
        wrong("Back from Settings left the list")
def hold_row(name: str) -> None:
    page = PHONE.page
    page.wait_for(f"{MARK}({json.dumps(['[data-chat-pane=list] .orden-row.entry', name])})", f"{name} in the list", 30)
    time.sleep(0.6)
    said = page.evaluate(
        "(() => { const box = document.querySelector('[data-drive]').getBoundingClientRect();"
        " return JSON.stringify([box.left + box.width / 2, box.top + box.height / 2, devicePixelRatio]) })()"
    )
    left, top, ratio = json.loads(said)
    at = [str(int(left * ratio)), str(int(top * ratio))]
    adb("shell", "input", "swipe", *at, *at, "900")
    page.wait_for("!!document.querySelector('[data-sheet-menu]')", f"the menu of {name} held", 15)
    time.sleep(1)
def named(name: str) -> None:
    page = PHONE.page
    field = "[data-sheet-prompt=text] input"
    page.wait_for(f"!!document.querySelector({json.dumps(field)})", "the sheet asking for a name")
    if phone_kit.keys_come(15) is None:
        page.press(field)
        if phone_kit.keys_come(15) is None:
            raise SystemExit("the keyboard never came up over the name")
    page.evaluate(
        f"(() => {{ const one = document.querySelector({json.dumps(field)}); one.value = '';"
        " one.dispatchEvent(new Event('input', { bubbles: true })); return true })()"
    )
    adb("shell", "input", "text", name.replace(" ", "%s"))
    page.wait_for(f"document.querySelector({json.dumps(field)})?.value === {json.dumps(name)}", "the name typed")
    page.press("[data-sheet-confirm]")
def listed_names() -> list[str]:
    said = harness.request(f"/v2/chats?space={SEEDED['space']}", SEEDED["tokens"][MEMBER])
    return sorted(one.get("name") or "" for one in said.get("chats", []))
def until_listed(want: Any, what: str) -> None:
    until = time.monotonic() + 30
    while time.monotonic() < until and not want(listed_names()):
        time.sleep(1)
    if not want(listed_names()):
        wrong(f"{what}: the account lists {listed_names()}")
def places() -> None:
    page = PHONE.page
    for place, title in (("activity", "Activity"), ("saved", "Saved")):
        page.press(f"[data-chat-place={place}]")
        page.wait_for(f"!!document.querySelector('[data-pushed=kept] [data-phone-page={place}]')", f"{title} pushed")
        time.sleep(1)
        PHONE.shot(f"4-{place}")
        PHONE.look(title)
        if page.evaluate("document.querySelector('[data-pushed=kept] [data-phone-header] h1')?.textContent.trim()") != title:
            wrong(f"{title} is not pushed under a header of its own")
        PHONE.back()
        page.wait_for("!document.querySelector('[data-pushed=kept]')", f"Back closing {title}")
    if page.evaluate(SCREEN) != "list":
        wrong("Back from Activity or Saved left the list")
    find = "[data-chat-pane=list] input[type=search]"
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    page.press(find)
    if phone_kit.keys_come(15) is None:
        wrong("the keyboard never came up over the list's search")
    else:
        adb("shell", "input", "text", "draft")
        page.wait_for("!![...document.querySelectorAll('[data-chat-pane=list] .orden-row')].find((one) => one.textContent.includes('The draft is up'))", "a message found from the list")
        PHONE.shot("4-search")
    page.evaluate(
        f"(() => {{ const one = document.querySelector({json.dumps(find)}); one.value = '';"
        " one.dispatchEvent(new Event('input', { bubbles: true })); one.blur(); return true })()"
    )
    phone_kit.keys_gone(8)
    hold_row("Team talk")
    PHONE.shot("4-row-menu")
    PHONE.look("row menu")
    rows = json.loads(page.evaluate("JSON.stringify([...document.querySelectorAll('[data-sheet-menu] button')].map((one) => one.textContent.trim()))"))
    if rows != ["Rename", "Notifications", "Copy link", "Delete"]:
        wrong(f"holding a chat in the list offered {rows}")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-sheet-menu]')", "Back closing the row's menu")
    if page.evaluate(SCREEN) != "list":
        wrong("Back from a row's menu left the list")
    hold_row("Long talk")
    press_text("[data-sheet-menu] button", "Rename", "Rename in the row's menu")
    named("Long talk renamed")
    page.wait_for("(document.querySelector('[data-chat-pane=list]')?.textContent ?? '').includes('Long talk renamed')", "the chat renamed in the list", 30)
    until_listed(lambda names: "Long talk renamed" in names, "a chat renamed from its menu")
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    page.press("[data-chat-pane=list] .orden-glyph.is-add")
    named("Planning")
    screen_is("chat", "the new chat to open")
    until_listed(lambda names: "Planning" in names, "a chat made on the phone")
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    PHONE.back()
    screen_is("list", "Back from the new chat")
    hold_row("Planning")
    press_text("[data-sheet-menu] button", "Delete", "Delete in the row's menu")
    page.wait_for("!(document.querySelector('[data-chat-pane=list]')?.textContent ?? '').includes('Planning')", "the chat deleted from the list", 30)
    until_listed(lambda names: "Planning" not in names, "a chat deleted from its menu")
    say("Activity and Saved are pushed pages, the list's search raises the keyboard, a held chat renames and deletes, and + makes a chat")
def inside() -> None:
    page = PHONE.page
    page.press("[data-chat-members]")
    page.wait_for("!!document.querySelector('[data-pushed=deeper] aside.members')", "Members pushed")
    time.sleep(1)
    PHONE.shot("6-members")
    PHONE.look("members")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-pushed=deeper]')", "Back closing Members")
    page.press("[data-chat-pane=chat] [data-phone-more]")
    page.wait_for("!!document.querySelector('[data-sheet-menu]')", "the chat's More")
    time.sleep(1)
    PHONE.shot("6-more")
    PHONE.look("chat more")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-sheet-menu]')", "Back closing More")
    page.press("[data-chat-pane=chat] .composer button[aria-label=Emoji]")
    page.wait_for("!!document.querySelector('[role=dialog][aria-label=Emoji] .cell')", "the emoji sheet")
    time.sleep(1)
    if phone_kit.keys_top() is not None:
        wrong("the emoji sheet raised the keyboard")
    PHONE.shot("6-emoji")
    PHONE.look("emoji")
    PHONE.back()
    page.wait_for("!document.querySelector('[role=dialog][aria-label=Emoji]')", "Back closing the emoji sheet")
    if page.evaluate(SCREEN) != "chat":
        wrong("Back from the chat's sheets left the chat")
def opens(name: str = "Team talk") -> None:
    press_text("[data-chat-pane=list] .orden-row", name, f"{name} in the list")
    screen_is("chat", f"{name} to open")
    PHONE.page.wait_for(f"{BODIES}.length > 0", f"the messages of {name}")
    time.sleep(1)
def level(what: str) -> None:
    off = json.loads(str(PHONE.page.evaluate(LEVEL)))
    say(f"{what}: {off}px from the middle of the composer's buttons")
    if off is None or abs(off) > 1.5:
        wrong(f"{what} sits {off}px off the middle of the composer's + and emoji buttons")
def sends() -> None:
    page = PHONE.page
    page.wait_for(f"{BODIES}.includes('The draft is up')", "Lucile's message")
    PHONE.shot("6-chat")
    PHONE.look("chat")
    level("the composer's placeholder")
    typed("Hello from the phone", COMPOSER, "a message typed in the composer")
    level("the line typed in the composer")
    PHONE.above_keys("7-composer", COMPOSER, [SEND])
    PHONE.in_every_shape("7-composer", COMPOSER, [SEND])
    page.press(SEND)
    page.wait_for(f"{BODIES}.includes('Hello from the phone')", "the message sent to show")
    until = time.monotonic() + 30
    while time.monotonic() < until and not any(one["body"] == "Hello from the phone" for one in said_in(SEEDED["chat"])):
        time.sleep(1)
    if not any(one["body"] == "Hello from the phone" for one in said_in(SEEDED["chat"])):
        wrong("the message sent on the phone never reached the account")
    PHONE.keys_down("after sending")
def hears() -> None:
    page = PHONE.page
    before = kept()
    words = "Heard while open"
    began = time.monotonic()
    harness.request(f"/v2/chats/{SEEDED['chat']}/events", SEEDED["tokens"][MEMBER], {"events": [post(words)]})
    try:
        page.wait_for(f"{BODIES}.includes({json.dumps(words)})", "a message from another phone to show in the open chat", LIVE)
        say(f"a message sent from another phone showed in the open chat after {time.monotonic() - began:.1f} s")
    except SystemExit as gave:
        wrong(str(gave))
    if kept() != before:
        wrong(f"the chat was left or opened again while a message came in: {before} became {kept()}")
    PHONE.shot("7-heard")
def holds() -> None:
    page = PHONE.page
    hold("The draft is up")
    PHONE.shot("8-held")
    PHONE.look("message sheet")
    rows = page.evaluate(f"JSON.stringify([...document.querySelectorAll('{SHEET} button')].map((one) => one.textContent.trim()))")
    held = json.loads(rows)
    if not {"Reply", "Copy text", "Report", "Block Lucile"} <= set(held) or held[-2:] != ["Report", "Block Lucile"]:
        wrong(f"holding a message offered {held}")
    quick = json.loads(page.evaluate("JSON.stringify([...document.querySelectorAll('[data-message-reactions] button')].map((one) => one.getAttribute('aria-label')))"))
    if len(quick) < 4 or quick[-1] != "More reactions":
        wrong(f"the held message offers no quick reactions that fit one row and a way to all: {quick}")
    PHONE.back()
    sheet_closed("Back closing the message sheet")
    if page.evaluate(SCREEN) != "chat":
        wrong("Back from the message sheet left the chat")
    hold("The draft is up")
    page.press("[data-message-reactions] button")
    sheet_closed("a quick reaction closing the sheet")
    until = time.monotonic() + 30
    reacted = False
    while time.monotonic() < until and not reacted:
        reacted = any(one["body"] == "The draft is up" and one.get("reactions") for one in said_in(SEEDED["chat"]))
        time.sleep(1)
    if not reacted:
        wrong("a quick reaction from the held message never reached the account")
def replies() -> None:
    page = PHONE.page
    for turn in range(1, 4):
        said = page.wait_for(f"{CENTRE}({json.dumps(['The draft is up'])})", "the message to swipe")
        left, top, _, ratio = json.loads(said)
        start, down = int((left + 20) * ratio), int(top * ratio)
        adb("shell", "input", "swipe", str(start), str(down), str(phone_kit.screen()[0] - 12), str(down), "500")
        try:
            page.wait_for("!!document.querySelector('[aria-label=Replies]')", "a swipe to the right opening the replies", 8)
            break
        except SystemExit:
            say(f"swipe {turn} to the right opened no replies")
    else:
        raise SystemExit("three swipes to the right opened no replies")
    time.sleep(1)
    if page.evaluate(SCREEN) != "chat":
        wrong("a swipe to the right on a message took the chat away with it")
    PHONE.shot("9-replies")
    PHONE.keys_down("over the replies")
    PHONE.look("replies")
    PHONE.back()
    page.wait_for("!document.querySelector('[aria-label=Replies]')", "Back closing the replies")
    if page.evaluate(SCREEN) != "chat":
        wrong("Back from the replies left the chat")
def reports(worker: harness.Worker) -> None:
    page = PHONE.page
    hold("Buy followers now")
    press_text(f"{SHEET} button", "Report", "Report in the message sheet")
    page.wait_for("!!document.querySelector('[data-sheet-prompt=choose]')", "the reasons to report")
    time.sleep(1)
    PHONE.shot("10-report")
    PHONE.look("report")
    page.press("[data-sheet-option=spam]")
    page.wait_for("!!document.querySelector('[data-chat-told]')", "the thanks for a report")
    PHONE.shot("11-reported")
    told = page.evaluate("document.querySelector('[data-chat-told]').textContent.trim()")
    if told != "Reported. Thank you.":
        wrong(f"a report sent says {told!r}")
    rows = worker.query("select reason, reported from chat_reports")
    if [(one["reason"], one["reported"]) for one in rows] != [("spam", f"user:{SEEDED['ids'][OTHER]}")]:
        wrong(f"the account holds the reports {rows}")
def blocks(worker: harness.Worker) -> None:
    page = PHONE.page
    hold("Buy followers now")
    press_text(f"{SHEET} button", "Block Sam", "Block in the message sheet")
    page.wait_for("!!document.querySelector('[data-sheet-prompt=confirm]')", "the question whether to block")
    time.sleep(1)
    PHONE.shot("12-block")
    PHONE.look("block")
    page.press("[data-sheet-confirm]")
    page.wait_for(f"!{BODIES}.includes('Buy followers now')", "Sam's message hidden once blocked")
    if [one["blocked"] for one in worker.query("select blocked from chat_blocks")] != [f"user:{SEEDED['ids'][OTHER]}"]:
        wrong("the block never reached the account")
    page.press("[data-chat-pane=chat] [data-phone-back]")
    screen_is("list", "the Back arrow of the chat to show the list")
    page.press("[data-phone-you]")
    page.wait_for("!!document.querySelector('[data-chat-settings]')", "Settings from the account button")
    time.sleep(1)
    press_text("[data-chat-settings] .orden-row", "Blocked people", "Blocked people in Settings")
    page.wait_for("!!document.querySelector('[data-chat-blocked] [data-blocked]')", "Sam among the blocked people")
    time.sleep(1)
    PHONE.shot("13-blocked")
    PHONE.look("blocked people")
    press_text("[data-chat-blocked] button", "Unblock", "Unblock")
    page.wait_for("!document.querySelector('[data-chat-blocked] [data-blocked]')", "Sam unblocked")
    until = time.monotonic() + 20
    while time.monotonic() < until and worker.query("select blocked from chat_blocks"):
        time.sleep(1)
    if worker.query("select blocked from chat_blocks"):
        wrong("Unblock never reached the account")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-pushed=blocked]')", "Back closing Blocked people")
    press_text("[data-chat-settings] .orden-row", "Blocked people", "Blocked people once more")
    page.wait_for("!!document.querySelector('[data-pushed=blocked] [data-chat-blocked], [data-pushed=blocked] [data-phone-page]')", "Blocked people pushed again")
    time.sleep(1)
    PHONE.swipes_back("[data-pushed=blocked]", "a swipe to the right closing Blocked people")
    time.sleep(1)
    if not page.evaluate("!!document.querySelector('[data-pushed=you] [data-chat-settings]')"):
        wrong("a swipe back from Blocked people took Settings with it")
    PHONE.back()
    page.wait_for("!document.querySelector('[data-chat-settings]')", "Back closing Settings")
    opens()
    page.wait_for(f"{BODIES}.includes('Buy followers now')", "Sam's message back once unblocked")
    PHONE.back()
    screen_is("list", "Back from a chat to show the list")
def pushed() -> None:
    page = PHONE.page
    link = f"orden-chat://chat/{SEEDED['chat']}?message={SEEDED['first']}"
    if not page.evaluate(f"{APP}.nav.follow({json.dumps(link)}, {APP}.chats.list)"):
        wrong("the link a pressed push hands the page names no chat it knows")
    try:
        page.wait_for(
            f"{SCREEN} === 'chat' && {APP}.nav.chat === {json.dumps(SEEDED['chat'])}"
            f" && {APP}.nav.message === {json.dumps(SEEDED['first'])}",
            "the link a push carries opening its chat at its message",
        )
        say("the link a pressed push opens shows its chat at its message")
    except SystemExit as gave:
        wrong(str(gave))
    PHONE.back()
    screen_is("list", "Back from the pushed chat to show the list")
def linked() -> None:
    link = f"orden-chat://chat/{SEEDED['chat']}?message={SEEDED['first']}"
    PHONE.linked(
        link,
        f"{SCREEN} === 'chat' && {APP}.nav.chat === {json.dumps(SEEDED['chat'])}",
        "its chat",
    )
    PHONE.back()
    screen_is("list", "Back from the linked chat to show the list")
def shares() -> None:
    page = PHONE.page
    words = "The route of the alpine huts"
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
    page.wait_for("!!document.querySelector('[data-share-sheet]')", "a share opening the share sheet", 30)
    time.sleep(1)
    PHONE.keys_down("when a share opens its sheet")
    PHONE.shot("share-sheet")
    page.press(f"[data-share-space='{SEEDED['space']}']")
    page.press(f"[data-share-place='{SEEDED['chat']}']")
    page.press("[data-share-save]")
    page.wait_for("!!document.querySelector('[data-share-told]')", "a toast saying where the share went")
    PHONE.shot("share-sent")
    page.press("[data-share-told] button")
    page.wait_for(f"{APP}.nav.chat === {json.dumps(SEEDED['chat'])}", "Open on the toast opening the chat")
    until = time.monotonic() + 30
    while time.monotonic() < until and not any(one["body"] == words for one in said_in(SEEDED["chat"])):
        time.sleep(1)
    if sum(one["body"] == words for one in said_in(SEEDED["chat"])) != 1:
        wrong("the shared words did not reach the chat once")
def both_lights() -> None:
    page = PHONE.page
    PHONE.night(True)
    try:
        if not PHONE.look("list")["dark"]:
            wrong("the page does not hear that the phone went dark")
        PHONE.shot("14-dark-list")
        opens()
        PHONE.look("chat")
        PHONE.shot("15-dark-chat")
        hold("The draft is up")
        PHONE.look("message sheet")
        PHONE.shot("16-dark-held")
        PHONE.back()
        sheet_closed("Back closing the message sheet")
    finally:
        PHONE.night(False)
    PHONE.back()
    screen_is("list", "Back to the list")
def long_chat() -> None:
    SEEDED["feeding"].join(300)
    if SEEDED["feeding"].is_alive():
        raise SystemExit("the long chat was still being written after five minutes")
    opens("Long talk")
    PHONE.page.wait_for(f"{BODIES}.filter((one) => one.startsWith('Line ')).length > 8", "a long chat", 60)
    time.sleep(2)
    PHONE.shot("17-long-chat")
    PHONE.flung("a chat of a thousand messages")
def again() -> None:
    page = PHONE.page
    page.wait_for(f"!!{APP} && !!document.querySelector('[data-chat-app]')", "the app", 120)
    page.wait_for(f"{APP}.chats.ready", "the chats' store")
def opens_and_closes() -> None:
    page = PHONE.page
    page.evaluate(f"{APP}.nav.open({json.dumps(SEEDED['chat'])}, {json.dumps(SEEDED['space'])})")
    page.wait_for(f"{BODIES}.length > 0", "the chat's messages")
    PHONE.back()
    screen_is("list", "Back to the list")
def feed(chat: str, writers: list[str]) -> None:
    at = 0
    while at < ROWS:
        began = time.monotonic()
        for token in writers:
            made = [post(f"Line {one + 1} of a long talk") for one in range(at, min(ROWS, at + BURST))]
            if made:
                harness.request(f"/v2/chats/{chat}/events", token, {"events": made})
            at += len(made)
        time.sleep(max(0.0, BURST + 0.5 - (time.monotonic() - began)))
def seed(worker: harness.Worker) -> None:
    tokens = {email: worker.account(email) for email in NAMES}
    ids = {}
    for email, name in NAMES.items():
        worker.request("/v1/me", tokens[email], {"name": name}, method="PATCH")
        ids[email] = worker.request("/v1/me", tokens[email])["user"]["id"]
    space = worker.request("/v1/spaces", tokens[OWNER], {"name": "Team"})["space"]["id"]
    for email in (MEMBER, OTHER):
        worker.request(f"/v1/spaces/{space}/share/invite", tokens[OWNER], {"email": email, "role": "write"})
        link = worker.waits_for_mail(email, r"/join/([a-f0-9]+)", f"{email}'s invitation").group(1)
        worker.request(f"/v1/join/{link}", tokens[email], {})
    chats = {}
    for name in ("Team talk", "Long talk"):
        worker.chats_on(tokens[OWNER], space)
        chat = worker.request("/v2/chats", tokens[OWNER], {"space": space})["chat"]
        worker.request(
            f"/v1/spaces/{space}/notes",
            tokens[OWNER],
            {"path": f"{name}.chat", "content": json.dumps({"v": 1, "chat": chat}) + "\n"},
        )
        chats[name] = chat
    first = post("The draft is up")
    worker.request(f"/v2/chats/{chats['Team talk']}/events", tokens[MEMBER], {"events": [first]})
    worker.request(f"/v2/chats/{chats['Team talk']}/events", tokens[OTHER], {"events": [post("Buy followers now")]})
    writers = [tokens[MEMBER], tokens[OTHER]]
    for email in WRITERS:
        token = worker.account(email)
        worker.request("/v1/me", token, {"name": email.split("@")[0].capitalize()}, method="PATCH")
        worker.request(f"/v1/spaces/{space}/share/invite", tokens[OWNER], {"email": email, "role": "write"})
        link = worker.waits_for_mail(email, r"/join/([a-f0-9]+)", f"{email}'s invitation").group(1)
        worker.request(f"/v1/join/{link}", token, {})
        writers.append(token)
    feeding = threading.Thread(target=feed, args=(chats["Long talk"], writers), daemon=True)
    feeding.start()
    SEEDED.update(
        tokens=tokens, ids=ids, space=space, chat=chats["Team talk"], first=first["message"], feeding=feeding
    )
    say(f"Team holds {chats}")
def steps(worker: harness.Worker) -> None:
    signs_in(worker)
    registers_push(worker)
    lists()
    places()
    opens()
    inside()
    sends()
    hears()
    holds()
    replies()
    reports(worker)
    blocks(worker)
    pushed()
    linked()
    PHONE.follows_look(SEEDED["tokens"][OWNER], open_within=10, unpicked=True)
    shares()
    both_lights()
    opens()
    PHONE.outlives_its_page()
    again()
    PHONE.steps_out(kept)
    long_chat()
    PHONE.back()
    screen_is("list", "Back from the long chat")
    PHONE.starts()
    again()
    opens()
    PHONE.shaped("chat", kept, again)
    adb("shell", "am", "start", "-W", "-n", f"{PHONE.package}/{phone_kit.ACTIVITY}")
    again()
    if PHONE.page.evaluate(SCREEN) == "chat":
        PHONE.back()
    screen_is("list", "the list before the night's measures")
    if phone_kit.NIGHT:
        PHONE.memory(opens_and_closes)
        PHONE.background(PHONE.asked)
    PHONE.released()
def main() -> int:
    return PHONE.run(
        steps,
        seed,
        "Orden Chat on a phone: signed in, a chat opened, sent, held, replied, reported, blocked and unblocked, every screen held to the gates",
    )
if __name__ == "__main__":
    sys.exit(main())
